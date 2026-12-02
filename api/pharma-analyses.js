/**
 * Prepared pharma analyses, computed in SQL from the seven pharma_agent_demo tables.
 * Each one is an endpoint (/api/pharma/<name>, so an MCP tool pharma_<name>) and feeds the
 * pharma report sections, so a report and an agent answer always show the same figures.
 *
 * Every analysis takes a period (from/to, default the latest 12 months of data) and the
 * team, zone and region filters. Ratios are percentages rounded to one decimal; amounts are PKR.
 */

require('dotenv').config();
const { query } = require('./db');
const { intParam, strParam, dateParam } = require('./queryParams');

const PHARMA_DB = process.env.DB_NAME_PHARMA || 'pharma_agent_demo';
const t = (name) => `[${PHARMA_DB}].dbo.[${name}]`;

// InvoiceDate is DD-MON-YY text and FieldForceSales.Month is YYYY-MM text in the client schema.
const INVOICE_DATE = `TRY_CONVERT(date, REPLACE(InvoiceDate, '-', ' '), 6)`;
const FF_MONTH = 'CAST([Month] AS varchar(7))';
const MAX_ROWS = 100;

const round = (x, digits = 1) => (x == null || !Number.isFinite(Number(x)) ? null : Math.round(Number(x) * 10 ** digits) / 10 ** digits);
const ratio = (part, whole) => (whole ? round((Number(part) / Number(whole)) * 100) : null);
const money = (x) => round(x, 2);
const day = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : d);

// ---------- period and filters ----------

const monthOf = (d) => d.slice(0, 7);
const realDate = (d) => {
  const parsed = d && new Date(`${d}T00:00:00Z`);
  return Boolean(parsed) && !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === d;
};
const ym = (d) => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1;
// A date in month n (year * 12 + month index); the day is clamped to the month's length.
const fromYm = (n, day) => {
  const last = new Date(Date.UTC(Math.floor(n / 12), (n % 12) + 1, 0)).getUTCDate();
  return `${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}-${String(Math.min(Number(day), last)).padStart(2, '0')}`;
};
const monthEndOf = (ymValue) => {
  const d = new Date(Date.UTC(Math.floor(ymValue / 12), (ymValue % 12) + 1, 0));
  return d.toISOString().slice(0, 10);
};

const LATEST_TTL_MS = 10 * 60 * 1000;
let latest = { month: null, at: 0 };
/** The latest month with field force data, re-read every 10 minutes so a reload moves the default period. */
async function latestDataMonth() {
  if (!latest.month || Date.now() - latest.at > LATEST_TTL_MS) {
    const [row] = await query(`SELECT MAX(${FF_MONTH}) AS m FROM ${t('FieldForceSales')}`);
    latest = { month: (row && row.m) || new Date().toISOString().slice(0, 7), at: Date.now() };
  }
  return latest.month;
}

/**
 * Request values to filters: { from, to, months, team, zone, region } or { error }.
 * Without from/to the period is the latest 12 months of data.
 */
async function readFilters(q) {
  for (const key of ['from', 'to']) {
    if (strParam(q[key]) && !realDate(dateParam(q[key]))) return { error: `${key} must be a real date, YYYY-MM-DD` };
  }
  let to = dateParam(q.to);
  let from = dateParam(q.from);
  if (!to) {
    const latest = await latestDataMonth();
    to = monthEndOf(ym(`${latest}-01`));
  }
  if (!from) from = fromYm(ym(to) - 11, '01');
  if (from > to) return { error: 'from must be on or before to' };
  return {
    from, to,
    months: ym(to) - ym(from) + 1,
    team: strParam(q.team), zone: strParam(q.zone), region: strParam(q.region),
  };
}

/** The same window a year earlier, or the equal-length window just before. */
function comparison(f, compare) {
  const shift = compare === 'prior' ? f.months : 12;
  return { from: fromYm(ym(f.from) - shift, f.from.slice(8, 10)), to: monthEndOf(ym(f.to) - shift) };
}

/**
 * WHERE clause for one table. cols names the table's date (or month) expression and its team,
 * zone and region columns; a filter the table has no column for is ignored.
 */
function where(f, cols, extra = []) {
  const clauses = [...extra];
  const params = {};
  if (cols.date) {
    clauses.push(`${cols.date} >= @from AND ${cols.date} <= @to`);
    Object.assign(params, { from: f.from, to: f.to });
  }
  if (cols.month) {
    clauses.push(`${cols.month} >= @fromMonth AND ${cols.month} <= @toMonth`);
    Object.assign(params, { fromMonth: monthOf(f.from), toMonth: monthOf(f.to) });
  }
  for (const key of ['team', 'zone', 'region']) {
    if (f[key] && cols[key]) {
      clauses.push(`${cols[key]} = @${key}`);
      params[key] = f[key];
    }
  }
  return { sql: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
}

const INVOICE = { date: INVOICE_DATE, team: 'Team', zone: 'ZoneName', region: 'RegionName' };
const FIELD_FORCE = { month: FF_MONTH, team: 'Team', zone: 'ZoneName', region: 'RegionName' };
const CALLS = { date: 'CAST([Date] AS date)', team: 'Team', zone: 'Zone', region: 'Region' };
const DOCTORS = { team: 'Team', zone: 'Zone', region: 'Region' };
const STOCK = { team: 'TeamName', zone: 'Zone', region: 'District' };

/** Validate a breakdown name against a level list: { level } or { error }. */
function level(levels, value, fallback) {
  const name = strParam(value) || fallback;
  if (!Object.hasOwn(levels, name)) return { error: `by must be one of: ${Object.keys(levels).join(', ')}` };
  return { name, cols: levels[name] };
}

const groupSql = (cols) => cols.map(([expr, as]) => `${expr} AS [${as}]`).join(', ');
const groupBy = (cols) => cols.map(([expr]) => expr).join(', ');

// ---------- analyses ----------

/** Headline KPIs for the period: sales, achievement, growth, returns, discount, calls, coverage. */
async function scorecard(f) {
  const last = comparison(f, 'year');
  const inv = where({ ...f, from: last.from }, INVOICE);
  const ff = where(f, FIELD_FORCE);
  const calls = where(f, CALLS);
  const docs = where(f, DOCTORS);
  // This period and the same period last year in one pass over the invoices.
  const cur = (expr) => `CASE WHEN ${INVOICE_DATE} >= @curFrom THEN ${expr} END`;
  const [[s], [a], [c], [d]] = await Promise.all([
    query(`SELECT SUM(${cur('SaleValue')}) gross, SUM(${cur('ReturnValue')}) returns, SUM(${cur('Discount')}) discount,
        SUM(${cur('SaleUnits')}) units, COUNT(DISTINCT ${cur('CustomerCode')}) pharmacies, COUNT(DISTINCT ${cur('InvoiceNumber')}) invoices,
        SUM(CASE WHEN ${INVOICE_DATE} <= @prevTo THEN SaleValue - ReturnValue END) previous_net
      FROM ${t('InvoiceWiseData')} ${inv.sql}`, { ...inv.params, curFrom: f.from, prevTo: last.to }),
    query(`SELECT SUM(DerivedSaleValues) achieved, SUM(TargetValues) target, COUNT(DISTINCT MIROTCode) territories
      FROM ${t('FieldForceSales')} ${ff.sql}`, ff.params),
    query(`SELECT SUM(CASE WHEN [Event Type] = 'planned' THEN 1 ELSE 0 END) planned,
        SUM(CASE WHEN [Event Type] = 'planned' AND [Event Status] = 'Happened' THEN 1 ELSE 0 END) planned_done,
        SUM(CASE WHEN [Event Status] = 'Happened' THEN 1 ELSE 0 END) happened,
        SUM(CASE WHEN [Event Status] = 'Happened' AND [Meeting Type] = 'Doctor Call' THEN 1 ELSE 0 END) doctor_calls,
        SUM(CASE WHEN [Event Status] = 'Happened' AND [Meeting Type] = 'Chemist Call' THEN 1 ELSE 0 END) chemist_calls,
        COUNT(DISTINCT CASE WHEN [Event Status] = 'Happened' AND [Meeting Type] = 'Doctor Call' THEN [Doctor ID] END) doctors_seen
      FROM ${t('CallData')} ${calls.sql}`, calls.params),
    query(`SELECT COUNT(*) doctors FROM ${t('HCPDatabase')} ${docs.sql}`, docs.params),
  ]);
  const net = Number(s.gross || 0) - Number(s.returns || 0);
  return {
    period: { from: f.from, to: f.to },
    net_sales: money(net),
    target: money(a.target),
    achievement_pct: ratio(a.achieved, a.target),
    growth_vs_last_year_pct: s.previous_net ? round(((net - s.previous_net) / s.previous_net) * 100) : null,
    return_rate_pct: ratio(s.returns, s.gross),
    discount_pct: ratio(s.discount, s.gross),
    units_sold: Number(s.units || 0),
    active_pharmacies: s.pharmacies,
    invoices: s.invoices,
    territories: a.territories,
    calls_happened: c.happened || 0,
    doctor_calls: c.doctor_calls || 0,
    chemist_calls: c.chemist_calls || 0,
    call_completion_pct: ratio(c.planned_done, c.planned),
    doctor_coverage_pct: ratio(c.doctors_seen, d.doctors),
  };
}

const ACHIEVEMENT_LEVELS = {
  team: [['Team', 'team']], zone: [['ZoneName', 'zone']], region: [['RegionName', 'region']],
  dsm: [['DSMName', 'dsm'], ['DSMTCode', 'territory']], miro: [['MIROName', 'miro'], ['MIROTCode', 'territory']],
  brand: [['BrandName', 'brand']], product: [['ProductName', 'product']], customer_type: [['CustomerType', 'customer_type']],
};
// Groups without a ratio (no target, no planned calls) sort last in every ranking.
const nullsLast = (col, dir) => `CASE WHEN ${col} IS NULL THEN 1 ELSE 0 END, ${col} ${dir}`;
const ORDER = { worst: nullsLast('achievement_pct', 'ASC'), best: nullsLast('achievement_pct', 'DESC'), sales: 'sales DESC', gap: 'gap ASC' };

/** Achievement vs target at one level, worst first unless sort says otherwise. */
async function achievement(f, q) {
  const lv = level(ACHIEVEMENT_LEVELS, q.by, 'team');
  if (lv.error) return lv;
  const sort = strParam(q.sort) || 'worst';
  if (!ORDER[sort]) return { error: `sort must be one of: ${Object.keys(ORDER).join(', ')}` };
  const limit = intParam(q.limit, 20, 1, MAX_ROWS);
  const w = where(f, FIELD_FORCE);
  const rows = await query(`SELECT TOP (@limit) * FROM (
      SELECT ${groupSql(lv.cols)}, ROUND(SUM(DerivedSaleValues), 2) sales, ROUND(SUM(TargetValues), 2) target,
        ROUND(SUM(DerivedSaleValues) * 100.0 / NULLIF(SUM(TargetValues), 0), 1) achievement_pct,
        ROUND(SUM(DerivedSaleValues) - SUM(TargetValues), 2) gap
      FROM ${t('FieldForceSales')} ${w.sql} GROUP BY ${groupBy(lv.cols)}) x
    ORDER BY ${ORDER[sort]}`, { ...w.params, limit });
  return { period: { from: f.from, to: f.to }, by: lv.name, data: rows };
}

const SALES_LEVELS = {
  team: [['Team', 'team']], zone: [['ZoneName', 'zone']], region: [['RegionName', 'region']], town: [['BasetownName', 'town']],
  brand: [['BrandName', 'brand']], product: [['ProductName', 'product']], distributor: [['DistributorName', 'distributor']],
  customer_type: [['CustomerType', 'customer_type']], pharmacy: [['ChemistName', 'pharmacy'], ['CustomerCode', 'code']],
  miro: [['MIROName', 'miro'], ['MIROTCode', 'territory']],
};
// New items (no sales in the comparison window) have no growth and sort last.
const GROWTH_ORDER = { worst: nullsLast('growth_pct', 'ASC'), best: nullsLast('growth_pct', 'DESC'), sales: 'net_sales DESC' };

/** Net sales this period against the same period last year (or the period just before). */
async function growth(f, q) {
  const lv = level(SALES_LEVELS, q.by, 'brand');
  if (lv.error) return lv;
  const compare = strParam(q.compare) || 'year';
  if (!['year', 'prior'].includes(compare)) return { error: 'compare must be year or prior' };
  const sort = strParam(q.sort) || 'sales';
  if (!GROWTH_ORDER[sort]) return { error: `sort must be one of: ${Object.keys(GROWTH_ORDER).join(', ')}` };
  const limit = intParam(q.limit, 20, 1, MAX_ROWS);
  const c = comparison(f, compare);
  const w = where({ ...f, from: c.from }, INVOICE);
  const rows = await query(`SELECT TOP (@limit) * FROM (
      SELECT ${groupSql(lv.cols)},
        ROUND(COALESCE(SUM(CASE WHEN ${INVOICE_DATE} >= @curFrom THEN SaleValue - ReturnValue END), 0), 2) net_sales,
        ROUND(SUM(CASE WHEN ${INVOICE_DATE} <= @prevTo THEN SaleValue - ReturnValue END), 2) previous_net_sales
      FROM ${t('InvoiceWiseData')} ${w.sql} AND (${INVOICE_DATE} >= @curFrom OR ${INVOICE_DATE} <= @prevTo)
      GROUP BY ${groupBy(lv.cols)}) x
    CROSS APPLY (SELECT ROUND((net_sales - previous_net_sales) * 100.0 / NULLIF(previous_net_sales, 0), 1) growth_pct) g
    ORDER BY ${GROWTH_ORDER[sort]}`, { ...w.params, curFrom: f.from, prevTo: c.to, limit });
  return { period: { from: f.from, to: f.to }, compared_with: c, by: lv.name, data: rows };
}

const CALL_LEVELS = {
  team: [['Team', 'team']], zone: [['Zone', 'zone']], region: [['Region', 'region']],
  rep: [['[Employee Name]', 'rep'], ['[T# Code]', 'territory'], ['[Designation Name]', 'designation']],
  designation: [['[Designation Name]', 'designation']], grade: [['Grade', 'grade']], specialty: [['Specialty', 'specialty']],
};
// The doctor list grouped the same way, for coverage and visit compliance. rep matches MIROs by territory.
const DOCTOR_LEVELS = { team: 'Team', zone: 'Zone', region: 'Region', rep: '[T# Code]', grade: 'Grade', specialty: 'Specialty' };
const CALL_ORDER = { worst: nullsLast('completion_pct', 'ASC'), best: nullsLast('completion_pct', 'DESC'), calls: 'calls_happened DESC' };

/**
 * Call activity at one level: planned calls completed, doctor and chemist calls, average duration,
 * and against the doctor list: doctors seen (coverage) and doctor calls against each doctor's monthly
 * visit frequency over the period, or for a rep the months they made calls (visit compliance).
 */
async function callActivity(f, q) {
  const lv = level(CALL_LEVELS, q.by, 'team');
  if (lv.error) return lv;
  const sort = strParam(q.sort) || 'worst';
  if (!CALL_ORDER[sort]) return { error: `sort must be one of: ${Object.keys(CALL_ORDER).join(', ')}` };
  const limit = intParam(q.limit, 20, 1, MAX_ROWS);
  const w = where(f, CALLS);
  const rows = await query(`SELECT TOP (@limit) * FROM (
      SELECT ${groupSql(lv.cols)},
        SUM(CASE WHEN [Event Type] = 'planned' THEN 1 ELSE 0 END) planned,
        SUM(CASE WHEN [Event Status] = 'Happened' THEN 1 ELSE 0 END) calls_happened,
        SUM(CASE WHEN [Event Type] = 'Unplanned' THEN 1 ELSE 0 END) unplanned,
        SUM(CASE WHEN [Event Status] = 'Happened' AND [Meeting Type] = 'Doctor Call' THEN 1 ELSE 0 END) doctor_calls,
        SUM(CASE WHEN [Event Status] = 'Happened' AND [Meeting Type] = 'Chemist Call' THEN 1 ELSE 0 END) chemist_calls,
        COUNT(DISTINCT CASE WHEN [Event Status] = 'Happened' AND [Meeting Type] = 'Doctor Call' THEN [Doctor ID] END) doctors_seen,
        ROUND(SUM(CASE WHEN [Event Type] = 'planned' AND [Event Status] = 'Happened' THEN 1 ELSE 0 END) * 100.0
          / NULLIF(SUM(CASE WHEN [Event Type] = 'planned' THEN 1 ELSE 0 END), 0), 1) completion_pct,
        ROUND(AVG(CASE WHEN [Event Status] = 'Happened' THEN DATEDIFF(second, 0, TRY_CONVERT(time, Duration)) / 60.0 END), 1) avg_minutes,
        COUNT(DISTINCT CONVERT(char(7), [Date], 120)) months_active
      FROM ${t('CallData')} ${w.sql} GROUP BY ${groupBy(lv.cols)}) x
    ORDER BY ${CALL_ORDER[sort]}`, { ...w.params, limit });

  const doctorCol = DOCTOR_LEVELS[lv.name];
  if (doctorCol) {
    const d = where(f, DOCTORS);
    const list = await query(`SELECT ${doctorCol} AS k, COUNT(*) doctors, SUM(TRY_CONVERT(int, Frequency)) monthly_visits
      FROM ${t('HCPDatabase')} ${d.sql} GROUP BY ${doctorCol}`, d.params);
    const byKey = new Map(list.map((r) => [r.k, r]));
    const keyOf = lv.name === 'rep' ? (r) => r.territory : (r) => r[lv.cols[0][1]];
    for (const r of rows) {
      const doc = byKey.get(keyOf(r));
      if (!doc || (lv.name === 'rep' && r.designation !== 'MIRO')) continue;
      r.doctors_listed = doc.doctors;
      r.coverage_pct = ratio(r.doctors_seen, doc.doctors);
      r.visit_compliance_pct = ratio(r.doctor_calls, doc.monthly_visits * (lv.name === 'rep' ? r.months_active : f.months));
    }
  }
  for (const r of rows) delete r.months_active;
  return { period: { from: f.from, to: f.to }, by: lv.name, data: rows };
}

/** Warehouse lots expiring within the given days of the stock snapshot, with value at trade price. */
async function stockExpiry(f, q) {
  const days = intParam(q.days, 180, 1, 1095);
  const limit = intParam(q.limit, 30, 1, MAX_ROWS);
  const division = strParam(q.division);
  const clauses = ['remaining_days <= @days'];
  if (division) clauses.push('business_group = @division');
  const params = { days, limit, division };
  const whereSql = `WHERE ${clauses.join(' AND ')}`;
  const [[total], rows] = await Promise.all([
    query(`SELECT COUNT(DISTINCT lot_number) lots, SUM(qty) qty, ROUND(SUM(qty * tp), 2) value
      FROM ${t('FinishedGoods')} ${whereSql}`, params),
    query(`SELECT TOP (@limit) item_name product, lot_number lot, subinventory_code subinventory, country,
        qty, ROUND(qty * tp, 2) value, CAST(expiration_date AS date) expires, remaining_days
      FROM ${t('FinishedGoods')} ${whereSql} ORDER BY remaining_days, value DESC`, params),
  ]);
  return { within_days: days, lots: total.lots, qty: Number(total.qty || 0), value: money(total.value), data: rows.map((r) => ({ ...r, expires: day(r.expires) })) };
}

const COVER_LEVELS = {
  distributor: { stock: [['DistributorName', 'distributor']], sales: 'DistributorName' },
  product: { stock: [['ProductName', 'product']], sales: 'ProductName' },
  team: { stock: [['TeamName', 'team']], sales: 'Team' },
  region: { stock: [['District', 'region']], sales: 'RegionName' },
};
const COVER_ORDER = { highest: 'cover_months DESC', lowest: 'cover_months ASC', value: 'stock_value DESC' };

/**
 * Distributor stock on the last closing date of the period, against average monthly net sales over
 * the three months before it: months of cover. Over 2 months is overstock, under half a month is short.
 */
async function stockCover(f, q) {
  const lv = level(COVER_LEVELS, q.by, 'distributor');
  if (lv.error) return lv;
  const sort = strParam(q.sort) || 'highest';
  if (!COVER_ORDER[sort]) return { error: `sort must be one of: ${Object.keys(COVER_ORDER).join(', ')}` };
  const limit = intParam(q.limit, 20, 1, MAX_ROWS);
  const s = where(f, STOCK, ['ClosingDate = (SELECT MAX(ClosingDate) FROM ' + t('SecondaryStock') + ' WHERE ClosingDate <= @to)']);
  const salesWindow = { ...f, from: fromYm(ym(f.to) - 2, '01') };
  const inv = where(salesWindow, INVOICE);
  const key = lv.cols.stock[0][1];
  const [stock, sales] = await Promise.all([
    query(`SELECT ${groupSql(lv.cols.stock)}, MAX(ClosingDate) closing_date, SUM(StockUnits) stock_units, ROUND(SUM(StockValue), 2) stock_value
      FROM ${t('SecondaryStock')} ${s.sql} GROUP BY ${groupBy(lv.cols.stock)}`, { ...s.params, to: f.to }),
    query(`SELECT ${lv.cols.sales} AS k, SUM(SaleValue - ReturnValue) / 3.0 monthly
      FROM ${t('InvoiceWiseData')} ${inv.sql} GROUP BY ${lv.cols.sales}`, inv.params),
  ]);
  const monthly = new Map(sales.map((r) => [r.k, Number(r.monthly)]));
  const rows = stock.map((r) => {
    const m = monthly.get(r[key]);
    const cover = m > 0 ? round(Number(r.stock_value) / m) : null;
    const { closing_date: closing, ...rest } = r;
    return { ...rest, avg_monthly_sales: money(m), cover_months: cover, status: cover == null ? 'no sales' : cover > 2 ? 'overstock' : cover < 0.5 ? 'short' : 'normal' };
  });
  const [field, dir] = COVER_ORDER[sort].split(' ');
  // Items with no sales have no cover and sort last either way.
  rows.sort((a, b) => (a[field] == null) - (b[field] == null) || (a[field] - b[field]) * (dir === 'DESC' ? -1 : 1));
  return { as_of: stock[0] ? day(stock[0].closing_date) : null, by: lv.name, data: rows.slice(0, limit) };
}

const WORKFORCE_LEVELS = {
  designation: 'emp_designation', department: 'emp_department', division: 'emp_division', unit: 'emp_unit',
  location: 'emp_location', grade: 'emp_grade',
};

/** Headcount by one HR attribute: active, resigned, attrition and average tenure. */
async function workforce(f, q) {
  const name = strParam(q.by) || 'designation';
  if (!Object.hasOwn(WORKFORCE_LEVELS, name)) return { error: `by must be one of: ${Object.keys(WORKFORCE_LEVELS).join(', ')}` };
  const col = WORKFORCE_LEVELS[name];
  const params = { team: f.team };
  const rows = await query(`SELECT ${col} AS [${name}],
      SUM(CASE WHEN employeestatus = 'Active' THEN 1 ELSE 0 END) active,
      SUM(CASE WHEN employeestatus = 'Resigned' THEN 1 ELSE 0 END) resigned,
      ROUND(SUM(CASE WHEN employeestatus = 'Resigned' THEN 1 ELSE 0 END) * 100.0 / COUNT(*), 1) attrition_pct,
      ROUND(AVG(CASE WHEN employeestatus = 'Active' THEN DATEDIFF(day, appt_date, GETDATE()) / 365.25 END), 1) avg_tenure_years
    FROM ${t('HRMS')} ${f.team ? 'WHERE emp_unit = @team' : ''}
    GROUP BY ${col} ORDER BY active DESC`, params);
  return { by: name, data: rows };
}

const ANALYSES = { scorecard, achievement, growth, callActivity, stockExpiry, stockCover, workforce };

/** Express handler for one analysis. */
function route(name) {
  return async (req, res) => {
    try {
      const f = await readFilters(req.query);
      if (f.error) return res.status(400).json({ success: false, error: f.error });
      const out = await ANALYSES[name](f, req.query);
      if (out.error) return res.status(400).json({ success: false, error: out.error });
      res.json({ success: true, ...out });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  };
}

module.exports = {
  ANALYSES, route, readFilters, comparison,
  ACHIEVEMENT_LEVELS, SALES_LEVELS, CALL_LEVELS, COVER_LEVELS, WORKFORCE_LEVELS, PHARMA_DB, INVOICE_DATE, FF_MONTH, t, where, INVOICE, FIELD_FORCE,
};
