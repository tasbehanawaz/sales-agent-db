const test = require('node:test');
const assert = require('node:assert');
const { ANALYSES, readFilters, comparison, where, INVOICE } = require('./pharma-analyses');
const { analyzeQuery, normalizeReportType, REPORT_TYPES, SECTIONS } = require('./pharma-report-routes');

test('periods: explicit dates, month counts and the comparison windows', async () => {
  const f = await readFilters({ from: '2026-01-01', to: '2026-06-30', team: 'Gastro Care' });
  assert.equal(f.months, 6);
  assert.deepEqual(comparison(f, 'year'), { from: '2025-01-01', to: '2025-06-30' });
  assert.deepEqual(comparison(f, 'prior'), { from: '2025-07-01', to: '2025-12-31' });
  assert.match((await readFilters({ from: '2026/01/01', to: '2026-06-30' })).error, /from must be YYYY-MM-DD/);
  assert.match((await readFilters({ from: '2026-07-01', to: '2026-06-30' })).error, /on or before/);

  const w = where(f, INVOICE);
  assert.match(w.sql, /TRY_CONVERT\(date, REPLACE\(InvoiceDate/);
  assert.match(w.sql, /Team = @team/);
  assert.deepEqual(w.params, { from: '2026-01-01', to: '2026-06-30', team: 'Gastro Care' });
});

test('breakdowns and sorts are whitelisted before any query runs', async () => {
  const f = { from: '2026-01-01', to: '2026-06-30', months: 6 };
  assert.match((await ANALYSES.achievement(f, { by: 'nope' })).error, /by must be one of: team/);
  assert.match((await ANALYSES.achievement(f, { sort: 'x' })).error, /sort must be one of/);
  assert.match((await ANALYSES.growth(f, { compare: 'decade' })).error, /compare must be year or prior/);
  assert.match((await ANALYSES.callActivity(f, { by: 'Team; DROP TABLE x' })).error, /by must be one of/);
  assert.match((await ANALYSES.stockCover(f, { by: 'constructor' })).error, /by must be one of/);
  assert.match((await ANALYSES.workforce(f, { by: 'emp_id' })).error, /by must be one of/);
});

test('report requests map to sections that exist', () => {
  for (const spec of Object.values(REPORT_TYPES)) for (const id of spec.sections) assert.ok(SECTIONS[id], id);
  assert.equal(normalizeReportType('stock'), 'supply-chain');
  assert.equal(normalizeReportType('nope'), null);
  assert.equal(analyzeQuery('give me everything').reportType, 'full-report');
  const plan = analyzeQuery('report on territory achievement and doctor call coverage');
  assert.deepEqual(plan.topics, ['achievement', 'calls']);
  assert.ok(plan.sections.includes('calls-rep-low') && plan.sections.includes('achievement-miro-low'));
  assert.deepEqual(analyzeQuery('near expiry stock').topics, ['stock']);
});
