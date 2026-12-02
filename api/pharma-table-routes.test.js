const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { TABLES, tableFilters, aggregation, selectClause } = require('./pharma-table-routes');

// Columns per table, read from the schema that created the database.
function schemaColumns() {
  const text = fs.readFileSync(path.join(__dirname, '../init/mssql/07_pharma_schema.sql'), 'utf8').replace(/--.*$/gm, '');
  const out = {};
  for (const [, name, body] of text.matchAll(/CREATE TABLE dbo\.(\w+) \(([\s\S]*?)\);/g)) {
    out[name] = body.split(',').map((d) => d.trim().match(/^(\[[^\]]+\]|\w+)/)[1].replace(/^\[|\]$/g, ''));
  }
  return out;
}

test('every pharma table exposes exactly the schema columns, in order', () => {
  const schema = schemaColumns();
  assert.deepEqual(Object.values(TABLES).map((t) => t.table).sort(), Object.keys(schema).sort());
  for (const t of Object.values(TABLES)) {
    assert.deepEqual(Object.values(t.sources), schema[t.table], t.table);
    for (const name of Object.keys(t.columns)) assert.match(name, /^[A-Za-z0-9_]+$/, `${t.table}.${name} is a plain API name`);
  }
});

test('from/to and month totals work on text dates', () => {
  const invoices = TABLES['invoice-wise-data'];
  const f = tableFilters(invoices, { from: '2026-01-01', to: '2026-03-31' }, {});
  assert.equal(f.params.from_date, '2026-01-01');
  assert.match(f.clauses[0], /TRY_CONVERT\(date, REPLACE\(t\.\[InvoiceDate\], '-', ' '\), 6\) >= @from_date/);
  assert.match(aggregation(invoices, { group_by: 'month' }).select, /CONVERT\(char\(7\), TRY_CONVERT\(date/);

  const ff = TABLES['field-force-sales'];
  const g = tableFilters(ff, { from: '2025-07-15', to: '2025-09-30' }, {});
  assert.deepEqual([g.params.from_date, g.params.to_date], ['2025-07', '2025-09'], 'Month is YYYY-MM text');
  assert.match(aggregation(ff, { group_by: 'quarter' }).select, /CONCAT\(LEFT\(t\.\[Month\], 4\), 'Q'/);
});

test('columns with spaces or symbols are read and filtered under their plain names', () => {
  const calls = TABLES['call-data'];
  assert.equal(selectClause(calls, 'TCode,AccompniedByDSM,Date').sql, 't.[T# Code] AS [TCode], t.[Accompnied By DSM] AS [AccompniedByDSM], t.[Date]');
  assert.match(selectClause(calls).sql, /^t\.\[Call ID\] AS \[CallID\], t\.\[Date\], /, 'every column, aliased, by default');
  assert.ok(selectClause(calls, 'T# Code').error, 'database names are not API names');

  const f = tableFilters(calls, { TCode: 'CM-LAHE-01', CallID: '5000001' }, {});
  assert.ok(f.clauses.includes('t.[T# Code] = @TCode'));
  assert.ok(f.clauses.includes('t.[Call ID] = @CallID'));
  assert.ok(tableFilters(calls, { CallID: 'abc' }, {}).error, 'ids are integers');

  const agg = aggregation(calls, { group_by: 'EventStatus', metrics: 'distinct:DoctorID' });
  assert.equal(agg.select, 't.[Event Status] AS [EventStatus], COUNT(DISTINCT t.[Doctor ID]) AS [distinct_DoctorID]');
  assert.ok(aggregation(calls, { metrics: 'sum:CallID' }).error, 'ids are not summed');
  assert.match(aggregation(calls, { group_by: 'nope' }).error, /Call pharma_tables/);
});
