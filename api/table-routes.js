/**
 * One list endpoint per table of a database: filters, columns and sort columns come from a
 * catalog whitelist. With group_by or metrics the endpoint returns totals computed in SQL instead
 * of rows, so an agent never has to add up thousands of rows itself.
 *
 * createTableRoutes({ db, tables, related, named, listTool }) builds the routes for one database.
 *   related(spec)  every column reached through a join: { name, from, expr, join }
 *   named(spec)    the joined columns plain rows carry by default (a subset of related)
 * A table spec may map API column names to differently named database columns in spec.sources,
 * for schemas whose column names hold spaces or symbols.
 */

const { query } = require('./db');
const { intParam, strParam, dateParam, monthId, dateId, quarterId, addFilter, whereSql } = require('./queryParams');

const AGGREGATE_LIMIT = 1000;

// A period on a date: from/to compare range(column), month/quarter/year group on value(column).
function datePeriod(range, value = range) {
  return {
    range,
    bound: (d) => d,
    month: (c) => `CONVERT(char(7), ${value(c)}, 120)`,
    quarter: (c) => `CONCAT(YEAR(${value(c)}), 'Q', DATEPART(quarter, ${value(c)}))`,
    year: (c) => `YEAR(${value(c)})`,
  };
}

// Period columns are a date, a month_id (YYYYMM), a date_id (YYYYMMDD), a quarter_id (2026Q3),
// DD-MON-YY text or YYYY-MM text. from/to are converted to the column's own key.
const PERIODS = {
  date: datePeriod((c) => `CAST(${c} AS date)`, (c) => c),
  // Text dates sort as dates, not alphabetically.
  ddmonyy: { ...datePeriod((c) => `TRY_CONVERT(date, REPLACE(${c}, '-', ' '), 6)`), sortAsDate: true },
  yyyymm: {
    range: (c) => `CAST(${c} AS varchar(7))`,
    bound: (d) => d.slice(0, 7),
    month: (c) => `CAST(${c} AS varchar(7))`,
    quarter: (c) => `CONCAT(LEFT(${c}, 4), 'Q', (CAST(SUBSTRING(${c}, 6, 2) AS int) + 2) / 3)`,
    year: (c) => `CAST(LEFT(${c}, 4) AS int)`,
  },
  month: {
    range: (c) => c,
    bound: monthId,
    month: (c) => `STUFF(CAST(${c} AS char(6)), 5, 0, '-')`,
    quarter: (c) => `CONCAT(${c} / 100, 'Q', (${c} % 100 + 2) / 3)`,
    year: (c) => `${c} / 100`,
  },
  dateId: {
    range: (c) => c,
    bound: dateId,
    month: (c) => `STUFF(CAST(${c} / 100 AS char(6)), 5, 0, '-')`,
    quarter: (c) => `CONCAT(${c} / 10000, 'Q', (${c} / 100 % 100 + 2) / 3)`,
    year: (c) => `${c} / 10000`,
  },
  quarter: {
    range: (c) => c,
    bound: quarterId,
    quarter: (c) => c,
    year: (c) => `LEFT(${c}, 4)`,
  },
};

function period(spec) {
  return spec.dateColumn ? PERIODS[spec.dateKind || 'date'] : null;
}

/** One JOIN per line, each dimension joined once however many filters or columns need it. */
function joins(list) {
  return [...new Set(list.filter(Boolean).flatMap((j) => j.split('\n')))].join('\n');
}

function flagParam(value) {
  const s = strParam(value);
  if (s == null) return null;
  if (s === '1' || s.toLowerCase() === 'true') return 1;
  if (s === '0' || s.toLowerCase() === 'false') return 0;
  return null;
}

function list(value) {
  return [...new Set((strParam(value) || '').split(',').map((s) => s.trim()).filter(Boolean))];
}

// Object.hasOwn, so names such as "constructor" are not mistaken for columns.
function columnKind(spec, name) {
  return Object.hasOwn(spec.columns, name) ? spec.columns[name] : null;
}

/** The table column behind an API column name, qualified with alias t. */
function column(spec, name) {
  const source = spec.sources && Object.hasOwn(spec.sources, name) ? spec.sources[name] : name;
  return `t.[${source}]`;
}

// lean=1 strips diagnostic fields the agent doesn't read (count, table,
// rows_in_database, rows_matched, groups_total, group_by, metrics), keeping
// only success, data and (on aggregate reads) truncated. The loopback REST
// endpoint stays verbose by default so dashboards and curl callers are
// unaffected; the MCP table tools set lean=1 so the agent pays less.
function wantsLean(q) {
  const v = strParam(q.lean);
  return v === '1' || v === 'true';
}

const CONTROL_PARAMS = ['limit', 'group_by', 'metrics', 'sort', 'select', 'lean'];

function createTableRoutes({ db, tables, related = () => [], named = () => [], listTool, listPath }) {
  for (const spec of Object.values(tables)) spec.source = `[${db}].dbo.[${spec.table}]`;

  function relatedColumn(spec, name) {
    return related(spec).find((r) => r.name === name) || null;
  }

  function listTables(req, res) {
    const data = Object.entries(tables).map(([key, table]) => {
      const extra = related(table).map((r) => r.name);
      const columns = Object.entries(table.columns);
      return {
        endpoint: `${listPath}/${key}`,
        table: key,
        rows: table.rows,
        date_filter: table.dateColumn ? Object.keys(table.columns).find((c) => column(table, c) === `t.[${table.dateColumn}]`) || table.dateColumn : null,
        filters: [...table.filters.map((f) => f.param), ...extra],
        group_by: [
          ...columns.filter(([, kind]) => kind !== 'number').map(([name]) => name),
          ...extra,
          ...(table.dateColumn ? Object.keys(period(table)).filter((p) => ['month', 'quarter', 'year'].includes(p)) : []),
        ],
        measures: columns.filter(([, kind]) => kind === 'number').map(([name]) => name),
      };
    });
    res.json({ success: true, count: data.length, data });
  }

  /**
   * Build the WHERE clauses for one table from request query values.
   * Returns { clauses, params, join } or { error } for a value of the wrong type.
   * Table columns are qualified with alias t; joined columns with their table's alias.
   */
  function tableFilters(spec, q, params) {
    const clauses = [];
    const join = [];

    const p = period(spec);
    if (p) {
      for (const [name, op] of [['from', '>='], ['to', '<=']]) {
        const value = dateParam(q[name]);
        if (!value && strParam(q[name])) return { error: name + ' must be YYYY-MM-DD' };
        addFilter(clauses, params, name + '_date', `${p.range(`t.[${spec.dateColumn}]`)} ${op} @${name}_date`, value && p.bound(value));
      }
    }

    for (const filter of spec.filters) {
      const col = `t.[${filter.column}]`;
      if (filter.kind === 'flag') {
        const value = flagParam(q[filter.param]);
        if (value == null && strParam(q[filter.param])) {
          return { error: filter.param + ' must be 0 or 1' };
        }
        if (value != null) addFilter(clauses, params, filter.param, col + ' = @' + filter.param, value);
      } else if (filter.kind === 'int') {
        const raw = strParam(q[filter.param]);
        if (raw == null) continue;
        const value = parseInt(raw, 10);
        if (Number.isNaN(value)) {
          return { error: filter.param + ' must be an integer' };
        }
        addFilter(clauses, params, filter.param, col + ' = @' + filter.param, value);
      } else if (filter.kind === 'date-from' || filter.kind === 'date-to') {
        const value = dateParam(q[filter.param]);
        if (!value && strParam(q[filter.param])) {
          return { error: filter.param + ' must be YYYY-MM-DD' };
        }
        if (!value) continue;
        const op = filter.kind === 'date-from' ? '>=' : '<=';
        addFilter(clauses, params, filter.param, 'CAST(' + col + ' AS date) ' + op + ' @' + filter.param, value);
      } else {
        addFilter(clauses, params, filter.param, col + ' = @' + filter.param, strParam(q[filter.param]));
      }
    }

    for (const r of related(spec)) {
      const value = strParam(q[r.name]);
      if (value == null) continue;
      addFilter(clauses, params, r.name, `${r.expr} = @${r.name}`, value);
      join.push(r.join);
    }

    return { clauses, params, join: joins(join) };
  }

  function unknownParams(spec, q) {
    const known = new Set([...CONTROL_PARAMS, ...(spec.dateColumn ? ['from', 'to'] : []), ...spec.filters.map((f) => f.param), ...related(spec).map((r) => r.name)]);
    return Object.keys(q).filter((name) => !known.has(name));
  }

  // Comma-separated columns to project in the non-aggregate path. Omitted or
  // empty -> every column plus the joined names. Each name is validated against
  // the table's whitelist or its joined names, so bad names (and SQL injection)
  // can't reach the SELECT. Returns { sql, join } or { error }.
  function selectClause(spec, raw) {
    const cols = list(raw);
    const names = named(spec);
    const every = spec.sources ? Object.keys(spec.columns) : ['*'];
    const picked = cols.length ? cols.map((c) => names.find((n) => n.name === c) || c) : [...every, ...names];
    const unknown = cols.filter((c) => !Object.hasOwn(spec.columns, c) && !names.some((n) => n.name === c));
    if (unknown.length) {
      const valid = [...Object.keys(spec.columns), ...names.map((n) => n.name)];
      return { error: `${unknown.join(', ')} is not a column of ${spec.table}. Valid columns: ${valid.join(', ')}` };
    }
    const sql = (p) => {
      if (typeof p !== 'string') return `${p.expr} AS [${p.name}]`;
      if (p === '*') return 't.*';
      const col = column(spec, p);
      return col === `t.[${p}]` ? col : `${col} AS [${p}]`;
    };
    return {
      sql: picked.map(sql).join(', '),
      join: joins(picked.filter((p) => typeof p !== 'string').map((p) => p.join)),
    };
  }

  /**
   * SELECT, GROUP BY and ORDER BY parts for group_by / metrics / sort.
   * Returns null when neither group_by nor metrics is given, or { error }.
   */
  function aggregation(spec, q) {
    const groupBy = list(q.group_by);
    const metrics = list(q.metrics);
    if (!groupBy.length && !metrics.length) return null;

    const p = period(spec);
    const join = [];
    const groups = [];
    for (const name of groupBy) {
      const joined = relatedColumn(spec, name);
      if (columnKind(spec, name)) groups.push({ alias: name, expr: column(spec, name) });
      else if (joined) {
        groups.push({ alias: name, expr: joined.expr });
        join.push(joined.join);
      } else if (p && p[name] && ['month', 'quarter', 'year'].includes(name)) {
        groups.push({ alias: name, expr: p[name](`t.[${spec.dateColumn}]`), period: true });
      } else {
        return { error: `group_by ${name} is not a column of ${spec.table}. Call ${listTool} for its group_by list.` };
      }
    }

    const selects = [];
    for (const metric of metrics.length ? metrics : ['count']) {
      if (metric === 'count') {
        selects.push({ alias: 'count', expr: 'COUNT(*)' });
        continue;
      }
      const [fn, name] = metric.split(':');
      const joined = relatedColumn(spec, name);
      if (fn === 'distinct' && (columnKind(spec, name) || joined)) {
        const expr = columnKind(spec, name) ? column(spec, name) : joined.expr;
        if (!columnKind(spec, name)) join.push(joined.join);
        selects.push({ alias: `distinct_${name}`, expr: `COUNT(DISTINCT ${expr})` });
      } else if (['sum', 'avg', 'min', 'max'].includes(fn) && columnKind(spec, name) === 'number') {
        selects.push({ alias: `${fn}_${name}`, expr: `ROUND(${fn.toUpperCase()}(CAST(${column(spec, name)} AS float)), 4)` });
      } else {
        return {
          error: `metrics ${metric} is not valid for ${spec.table}. Use count, distinct:<column>, or sum|avg|min|max:<measure>; ` +
            `call ${listTool} for the measures.`,
        };
      }
    }

    const aliases = [...groups, ...selects].map((c) => c.alias);
    let order;
    const sort = strParam(q.sort);
    if (sort) {
      const alias = sort.replace(/^-/, '');
      if (!aliases.includes(alias)) return { error: `sort ${alias} must be one of: ${aliases.join(', ')}` };
      order = `[${alias}] ${sort.startsWith('-') ? 'DESC' : 'ASC'}`;
    } else {
      const periodGroup = groups.find((g) => g.period);
      order = periodGroup ? `[${periodGroup.alias}] ASC` : `[${selects[0].alias}] DESC`;
    }

    return {
      join: joins(join),
      select: [...groups, ...selects].map((c) => `${c.expr} AS [${c.alias}]`).join(', '),
      groupBy: groups.length ? 'GROUP BY ' + groups.map((g) => g.expr).join(', ') : '',
      order,
      groups: groupBy,
      metrics: selects.map((s) => s.alias),
    };
  }

  // Rows sort on the table's order column; a text date column sorts by the date it holds.
  function orderBy(spec) {
    const p = period(spec);
    const col = `t.[${spec.orderBy}]`;
    return `${spec.orderBy === spec.dateColumn && p && p.sortAsDate ? p.range(col) : col} ${spec.orderDir}`;
  }

  function handler(key) {
    const spec = tables[key];
    return async function getTable(req, res) {
      try {
        const unknown = unknownParams(spec, req.query);
        if (unknown.length) {
          const valid = [...spec.filters.map((f) => f.param), ...related(spec).map((r) => r.name)];
          return res.status(400).json({
            success: false,
            error: `${unknown.join(', ')} is not a filter of ${key}. Valid filters: ${valid.join(', ') || 'none'}`,
          });
        }
        const agg = aggregation(spec, req.query);
        if (agg && agg.error) return res.status(400).json({ success: false, error: agg.error });

        const limit = agg ? intParam(req.query.limit, AGGREGATE_LIMIT, 1, AGGREGATE_LIMIT) : intParam(req.query.limit, spec.defaultLimit, 1, spec.maxLimit);
        const filters = tableFilters(spec, req.query, { limit });
        if (filters.error) return res.status(400).json({ success: false, error: filters.error });
        const sel = agg ? null : selectClause(spec, req.query.select);
        if (sel && sel.error) return res.status(400).json({ success: false, error: sel.error });
        const from = `${spec.source} t ${joins([filters.join, agg && agg.join, sel && sel.join])} ${whereSql(filters.clauses)}`;

        if (!agg) {
          const data = await query(`SELECT TOP (@limit) ${sel.sql} FROM ${from} ORDER BY ${orderBy(spec)}`, filters.params);
          if (wantsLean(req.query)) return res.json({ success: true, data });
          return res.json({ success: true, count: data.length, table: spec.table, rows_in_database: spec.rows, data });
        }

        const rows = await query(
          `SELECT TOP (@limit) ${agg.select}, SUM(COUNT(*)) OVER () AS [_rows_matched], COUNT(*) OVER () AS [_groups]
           FROM ${from} ${agg.groupBy} ORDER BY ${agg.order}`,
          filters.params
        );
        const rowsMatched = rows.length ? rows[0]._rows_matched : 0;
        const groups = rows.length ? rows[0]._groups : 0;
        const data = rows.map(({ _rows_matched, _groups, ...row }) => row);
        const truncated = groups > data.length;
        if (wantsLean(req.query)) return res.json({ success: true, truncated, data });
        res.json({
          success: true,
          count: data.length,
          table: spec.table,
          rows_in_database: spec.rows,
          rows_matched: rowsMatched,
          groups_total: groups,
          truncated,
          group_by: agg.groups,
          metrics: agg.metrics,
          data,
        });
      } catch (err) {
        res.status(500).json({ success: false, error: err.message });
      }
    };
  }

  return { TABLES: tables, listTables, handler, tableFilters, aggregation, selectClause, related };
}

module.exports = { createTableRoutes, joins, wantsLean, PERIODS };
