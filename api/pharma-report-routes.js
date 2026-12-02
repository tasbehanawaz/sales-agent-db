/**
 * Pharma report generation (PPTX, PDF, CSV), on the same renderers as Apex.
 *
 * Every section is built from the prepared analyses in pharma-analyses.js, so a report shows
 * exactly the figures the pharma_* tools return. Reports take a period (from/to, default the
 * latest 12 months of data) and the team, zone and region filters. report_type=table-export
 * streams every matching row of one table to CSV instead.
 */

require('dotenv').config();
const { query } = require('./db');
const { strParam } = require('./queryParams');
const analyses = require('./pharma-analyses');
const { TABLES, tableFilters, selectClause, orderBy } = require('./pharma-table-routes');
const { FORMATS, writeReport, downloadUrl } = require('./reports/writeReport');
const { exportCsv } = require('./reports/exportCsv');
const { money, count, pct, limit } = require('./reports/format');

const BRAND = 'Pharma';
const { t, where, FIELD_FORCE, INVOICE, ANALYSES } = analyses;

const orNa = (v, fmt) => (v == null ? 'n/a' : fmt(v));

// ---- sections ----

const nameOf = (r, by) => (r.territory ? `${r[by]} (${r.territory})` : r[by]);

// Lead sentences from each section's own ranking measure, so the written analysis never ranks
// an achievement or call table by its largest sales figure.
function achievementNarrative(out) {
  const ranked = out.data.filter((r) => r.achievement_pct != null);
  if (!ranked.length) return [];
  const lo = ranked.reduce((a, b) => (b.achievement_pct < a.achievement_pct ? b : a));
  const hi = ranked.reduce((a, b) => (b.achievement_pct > a.achievement_pct ? b : a));
  return [`Achievement ranges from ${pct(lo.achievement_pct)} of target (${nameOf(lo, out.by)}, ${money(lo.gap)} gap) to ${pct(hi.achievement_pct)} (${nameOf(hi, out.by)}).`];
}

function growthNarrative(out) {
  const compared = out.data.filter((r) => r.growth_pct != null);
  const fresh = out.data.length - compared.length;
  const parts = [];
  if (compared.length) {
    const lo = compared.reduce((a, b) => (b.growth_pct < a.growth_pct ? b : a));
    const hi = compared.reduce((a, b) => (b.growth_pct > a.growth_pct ? b : a));
    parts.push(`Against ${out.compared_with.from} to ${out.compared_with.to}, growth ranges from ${pct(lo.growth_pct)} (${nameOf(lo, out.by)}) to ${pct(hi.growth_pct)} (${nameOf(hi, out.by)}).`);
  }
  if (fresh) parts.push(`${fresh} listed ${fresh === 1 ? 'has' : 'have'} no sales in the comparison period (new).`);
  return parts.length ? [parts.join(' ')] : [];
}

function callsNarrative(out) {
  const ranked = out.data.filter((r) => r.completion_pct != null);
  if (!ranked.length) return [];
  const lo = ranked.reduce((a, b) => (b.completion_pct < a.completion_pct ? b : a));
  const hi = ranked.reduce((a, b) => (b.completion_pct > a.completion_pct ? b : a));
  return [`Planned-call completion ranges from ${pct(lo.completion_pct)} (${nameOf(lo, out.by)}) to ${pct(hi.completion_pct)} (${nameOf(hi, out.by)}).`];
}

function achievementTable(title, id, out, label) {
  return {
    id,
    title,
    narrative: achievementNarrative(out),
    table: {
      headers: [label, 'Sales', 'Target', 'Achievement', 'Gap'],
      rows: out.data.map((r) => [r.territory ? `${r[out.by]} (${r.territory})` : r[out.by], money(r.sales), money(r.target), orNa(r.achievement_pct, pct), money(r.gap)]),
      weights: [2.4, 1.2, 1.2, 1, 1.2],
      describe: false,
    },
  };
}

function growthTable(title, id, out, label) {
  return {
    id,
    title,
    narrative: growthNarrative(out),
    table: {
      headers: [label, 'Net Sales', 'Previous', 'Growth'],
      rows: out.data.map((r) => [r.code ? `${r[out.by]} (${r.code})` : r[out.by] || r.territory, money(r.net_sales), orNa(r.previous_net_sales, money), r.growth_pct == null ? 'new' : pct(r.growth_pct)]),
      weights: [2.4, 1.2, 1.2, 1],
    },
  };
}

function callsTable(title, id, out, label) {
  return {
    id,
    title,
    narrative: callsNarrative(out),
    table: {
      headers: [label, 'Planned', 'Completion', 'Doctor Calls', 'Chemist Calls', 'Coverage', 'Visit Compliance', 'Avg Min'],
      rows: out.data.map((r) => [r.territory ? `${r[out.by]} (${r.territory})` : r[out.by], count(r.planned), orNa(r.completion_pct, pct),
        count(r.doctor_calls), count(r.chemist_calls), orNa(r.coverage_pct, pct), orNa(r.visit_compliance_pct, pct), orNa(r.avg_minutes, (v) => v.toFixed(1))]),
      weights: [2.4, 0.9, 1, 1, 1, 0.9, 1.1, 0.8],
      describe: false,
    },
  };
}

// Within one report each analysis runs once: sections, KPIs and top issues share the result.
function run(name, f, q) {
  const key = `${name} ${JSON.stringify(q)}`;
  if (!f.memo) return ANALYSES[name](f, q);
  if (!f.memo.has(key)) f.memo.set(key, ANALYSES[name](f, q));
  return f.memo.get(key);
}

// The database server has one CPU: a few sections at a time keeps each query inside its timeout.
const PARALLEL_SECTIONS = 3;
async function inBatches(items, size, fn) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}

const SECTIONS = {
  async 'scorecard'(f) {
    const s = await run('scorecard', f, {});
    return {
      id: 'scorecard',
      title: 'Pharma Scorecard',
      kpis: [
        { label: 'Net Sales', value: money(s.net_sales), color: 'primary' },
        { label: 'Achievement', value: orNa(s.achievement_pct, pct), color: 'success' },
        { label: 'Growth vs LY', value: orNa(s.growth_vs_last_year_pct, pct), color: 'warning' },
        { label: 'Call Completion', value: orNa(s.call_completion_pct, pct), color: 'neutral' },
        { label: 'Target', value: money(s.target), color: 'neutral' },
        { label: 'Return Rate', value: orNa(s.return_rate_pct, pct), color: 'neutral' },
        { label: 'Discount', value: orNa(s.discount_pct, pct), color: 'neutral' },
        { label: 'Doctor Coverage', value: orNa(s.doctor_coverage_pct, pct), color: 'primary' },
      ],
      // Mixed units (money, rates, counts) read as KPIs and prose, not as one ranked table.
      narrative: [
        `From ${s.period.from} to ${s.period.to}, net sales were ${money(s.net_sales)} against a target of ${money(s.target)} (${orNa(s.achievement_pct, pct)} achievement), ` +
          `${orNa(s.growth_vs_last_year_pct, pct)} against the same period last year. Returns were ${orNa(s.return_rate_pct, pct)} and discounts ${orNa(s.discount_pct, pct)} of gross sales.`,
        `${count(s.active_pharmacies)} pharmacies bought on ${count(s.invoices)} invoices across ${count(s.territories)} territories, ${count(s.units_sold)} units in all. ` +
          `Reps made ${count(s.calls_happened)} calls (${count(s.doctor_calls)} doctor, ${count(s.chemist_calls)} chemist), completing ${orNa(s.call_completion_pct, pct)} of planned calls and seeing ${orNa(s.doctor_coverage_pct, pct)} of listed doctors.`,
      ],
      bullets: [`Period covered: ${s.period.from} to ${s.period.to}`],
    };
  },

  async 'sales-trend'(f) {
    const w = where(f, FIELD_FORCE);
    const rows = await query(`SELECT CAST([Month] AS varchar(7)) month, SUM(DerivedSaleValues) sales, SUM(TargetValues) target
      FROM ${t('FieldForceSales')} ${w.sql} GROUP BY CAST([Month] AS varchar(7)) ORDER BY month`, w.params);
    return {
      id: 'sales-trend',
      title: 'Monthly Sales vs Target',
      table: {
        headers: ['Month', 'Sales', 'Target', 'Achievement'],
        rows: rows.map((r) => [r.month, money(r.sales), money(r.target), orNa(r.target ? (r.sales / r.target) * 100 : null, pct)]),
        weights: [1, 1.3, 1.3, 1],
      },
    };
  },

  async 'achievement-team'(f) {
    return achievementTable('Achievement by Team', 'achievement-team', await run('achievement', f, { by: 'team', sort: 'sales', limit: 100 }), 'Team');
  },
  async 'achievement-region'(f) {
    return achievementTable('Achievement by Region', 'achievement-region', await run('achievement', f, { by: 'region', sort: 'worst', limit: 100 }), 'Region');
  },
  async 'achievement-miro-low'(f) {
    return achievementTable('Territories Furthest Below Target', 'achievement-miro-low', await run('achievement', f, { by: 'miro', sort: 'worst', limit: limit(f, 10) }), 'MIRO (Territory)');
  },
  async 'achievement-miro-high'(f) {
    return achievementTable('Territories Furthest Above Target', 'achievement-miro-high', await run('achievement', f, { by: 'miro', sort: 'best', limit: limit(f, 10) }), 'MIRO (Territory)');
  },
  async 'growth-brand'(f) {
    return growthTable('Brand Growth vs Last Year', 'growth-brand', await run('growth', f, { by: 'brand', sort: 'sales', limit: 100 }), 'Brand');
  },
  async 'growth-product'(f) {
    return growthTable('Products Declining Most vs Last Year', 'growth-product', await run('growth', f, { by: 'product', sort: 'worst', limit: limit(f, 10) }), 'Product');
  },
  async 'customer-types'(f) {
    return growthTable('Sales by Pharmacy Type', 'customer-types', await run('growth', f, { by: 'customer_type', sort: 'sales', limit: 100 }), 'Pharmacy Type');
  },
  async 'top-pharmacies'(f) {
    return growthTable('Top Pharmacies by Net Sales', 'top-pharmacies', await run('growth', f, { by: 'pharmacy', sort: 'sales', limit: limit(f, 15) }), 'Pharmacy');
  },
  async 'distributors'(f) {
    return growthTable('Sales by Distributor', 'distributors', await run('growth', f, { by: 'distributor', sort: 'sales', limit: limit(f, 15) }), 'Distributor');
  },
  async 'calls-team'(f) {
    return callsTable('Call Activity by Team', 'calls-team', await run('callActivity', f, { by: 'team', sort: 'calls', limit: 100 }), 'Team');
  },
  async 'calls-rep-low'(f) {
    return callsTable('Reps with the Lowest Call Completion', 'calls-rep-low', await run('callActivity', f, { by: 'rep', sort: 'worst', limit: limit(f, 10) }), 'Rep (Territory)');
  },
  async 'calls-grade'(f) {
    return callsTable('Call Activity by Doctor Grade', 'calls-grade', await run('callActivity', f, { by: 'grade', sort: 'calls', limit: 100 }), 'Grade');
  },
  async 'calls-specialty'(f) {
    return callsTable('Call Activity by Specialty', 'calls-specialty', await run('callActivity', f, { by: 'specialty', sort: 'calls', limit: 100 }), 'Specialty');
  },
  async 'stock-expiry'(f) {
    const out = await run('stockExpiry', f, { days: 180, limit: limit(f, 15) });
    return {
      id: 'stock-expiry',
      title: 'Warehouse Stock Expiring in 180 Days',
      kpis: [
        { label: 'Lots', value: count(out.lots), color: 'warning' },
        { label: 'Units', value: count(out.qty), color: 'neutral' },
        { label: 'Value at TP', value: money(out.value), color: 'danger' },
      ],
      table: {
        headers: ['Product', 'Lot', 'Subinventory', 'Country', 'Units', 'Value', 'Expires', 'Days Left'],
        rows: out.data.map((r) => [r.product, r.lot, r.subinventory, r.country, count(r.qty), money(r.value), r.expires, count(r.remaining_days)]),
        weights: [2.2, 1.1, 1.1, 1, 0.8, 1, 1, 0.8],
      },
    };
  },
  async 'stock-cover'(f) {
    const out = await run('stockCover', f, { by: 'distributor', sort: 'highest', limit: limit(f, 15) });
    const over = out.data.filter((r) => r.status === 'overstock').length;
    return {
      id: 'stock-cover',
      title: `Distributor Stock Cover (as of ${out.as_of})`,
      table: {
        headers: ['Distributor', 'Stock Value', 'Avg Monthly Sales', 'Months of Cover', 'Status'],
        rows: out.data.map((r) => [r.distributor, money(r.stock_value), orNa(r.avg_monthly_sales, money), orNa(r.cover_months, (v) => v.toFixed(1)), r.status]),
        weights: [2.4, 1.2, 1.3, 1, 1],
      },
      bullets: over ? [`${over} of the distributors listed hold more than two months of stock.`] : [],
    };
  },
  async 'stock-cover-product'(f) {
    const out = await run('stockCover', f, { by: 'product', sort: 'lowest', limit: limit(f, 15) });
    return {
      id: 'stock-cover-product',
      title: 'Products with the Least Distributor Stock Cover',
      table: {
        headers: ['Product', 'Stock Value', 'Avg Monthly Sales', 'Months of Cover', 'Status'],
        rows: out.data.map((r) => [r.product, money(r.stock_value), orNa(r.avg_monthly_sales, money), orNa(r.cover_months, (v) => v.toFixed(1)), r.status]),
        weights: [2.4, 1.2, 1.3, 1, 1],
      },
    };
  },
  ...Object.fromEntries(['designation', 'department', 'location'].map((by) => [`workforce-${by}`, async (f) => {
    const out = await run('workforce', f, { by });
    return {
      id: `workforce-${by}`,
      title: `Workforce by ${by[0].toUpperCase()}${by.slice(1)}`,
      table: {
        headers: [by[0].toUpperCase() + by.slice(1), 'Active', 'Resigned', 'Attrition', 'Avg Tenure (yrs)'],
        rows: out.data.map((r) => [r[by], count(r.active), count(r.resigned), orNa(r.attrition_pct, pct), orNa(r.avg_tenure_years, (v) => v.toFixed(1))]),
        weights: [2, 1, 1, 1, 1.2],
      },
    };
  }])),
  async 'data-coverage'() {
    const rows = await query(`SELECT t.name tbl, SUM(p.rows) n FROM [${analyses.PHARMA_DB}].sys.tables t
      JOIN [${analyses.PHARMA_DB}].sys.partitions p ON p.object_id = t.object_id AND p.index_id IN (0, 1) GROUP BY t.name ORDER BY t.name`);
    return {
      id: 'data-coverage',
      title: 'Data Coverage',
      table: { headers: ['Table', 'Rows'], rows: rows.map((r) => [r.tbl, count(r.n)]), weights: [2, 1] },
    };
  },
};

/** What each section measures, shown under its heading in the PDF. */
const ABOUT = {
  'scorecard': 'Headline figures for the period. Achievement is field force sales over target; growth compares net sales with the same period last year.',
  'sales-trend': 'Field force net sales and target for each month.',
  'achievement-team': 'Net sales against target for each team.',
  'achievement-region': 'Net sales against target for each region, lowest achievement first.',
  'achievement-miro-low': 'MIRO territories with the lowest achievement against target.',
  'achievement-miro-high': 'MIRO territories with the highest achievement against target.',
  'growth-brand': 'Net sales (sales less returns) by brand against the same period last year; new brands have no prior sales.',
  'growth-product': 'Products whose net sales fell most against the same period last year.',
  'customer-types': 'Net sales by pharmacy type against the same period last year.',
  'top-pharmacies': 'The pharmacies buying most in the period.',
  'distributors': 'Net sales through each distributor against the same period last year.',
  'calls-team': 'Calls by team: planned calls completed, doctor and chemist calls, doctors seen out of the doctor list, and doctor calls against each doctor\'s visit frequency.',
  'calls-rep-low': 'Reps who completed the smallest share of their planned calls.',
  'calls-grade': 'Calls by doctor grade (A doctors are visited most often).',
  'calls-specialty': 'Calls by doctor specialty.',
  'stock-expiry': 'Finished goods lots expiring within 180 days of the stock snapshot, soonest first.',
  'stock-cover': 'Distributor closing stock against average monthly net sales over the three months before. Over 2 months is overstock, under half a month is short.',
  'stock-cover-product': 'Products with the least distributor stock relative to their sales.',
  'workforce-designation': 'Employees by designation: active, resigned, attrition and average tenure.',
  'workforce-department': 'Employees by department.',
  'workforce-location': 'Employees by city.',
  'data-coverage': 'Every table in the pharma database and its row count.',
};

/** Sections a team, zone or region filter does not narrow. */
const UNSCOPED = new Set(['stock-expiry', 'workforce-designation', 'workforce-department', 'workforce-location', 'data-coverage']);

const REPORT_TYPES = {
  'executive-summary': {
    title: 'Pharma Executive Summary',
    subtitle: 'Sales, achievement, growth, field force activity and stock',
    sections: ['scorecard', 'achievement-team', 'achievement-region', 'growth-brand', 'calls-team', 'stock-expiry', 'stock-cover'],
    executive: true,
  },
  'sales-performance': {
    title: 'Pharma Sales Performance',
    subtitle: 'Sales against target, growth, pharmacies and distributors',
    sections: ['scorecard', 'sales-trend', 'achievement-team', 'achievement-region', 'achievement-miro-low', 'achievement-miro-high', 'growth-brand', 'growth-product', 'customer-types', 'top-pharmacies', 'distributors'],
  },
  'field-force': {
    title: 'Pharma Field Force',
    subtitle: 'Territory achievement, call activity, coverage and visit compliance',
    sections: ['achievement-miro-low', 'achievement-miro-high', 'calls-team', 'calls-rep-low', 'calls-grade', 'calls-specialty'],
  },
  'supply-chain': {
    title: 'Pharma Stock and Supply',
    subtitle: 'Warehouse expiry and distributor stock cover',
    sections: ['stock-expiry', 'stock-cover', 'stock-cover-product'],
  },
  'workforce': {
    title: 'Pharma Workforce',
    subtitle: 'Headcount, attrition and tenure',
    sections: ['workforce-designation', 'workforce-department', 'workforce-location'],
  },
  'full-report': {
    title: 'Pharma Full Report',
    subtitle: 'Every pharma table: sales, field force, calls, stock and workforce',
    sections: Object.keys(SECTIONS),
    executive: true,
  },
};

/** Free-text topics. Each maps words in the question to sections. */
const QUERY_TOPICS = [
  { topic: 'scorecard', re: /\bscorecard\b|\bkpis?\b|\boverview\b|\bsummary\b|\bperformance\b/, sections: ['scorecard', 'sales-trend'] },
  { topic: 'achievement', re: /\bachiev|\btargets?\b|\bvs target\b|\bterritor/, sections: ['achievement-team', 'achievement-region', 'achievement-miro-low'] },
  { topic: 'growth', re: /\bgrowth\b|\bgrow|\bdeclin|\blast year\b|\byoy\b|\btrend\b/, sections: ['sales-trend', 'growth-brand', 'growth-product'] },
  { topic: 'sales', re: /\bsales\b|\brevenue\b|\bbrands?\b|\bproducts?\b/, sections: ['scorecard', 'growth-brand', 'growth-product'] },
  { topic: 'pharmacies', re: /\bpharmac|\bchemists?\b|\bcustomers?\b|\bretail\b|\bwholesale\b/, sections: ['customer-types', 'top-pharmacies'] },
  { topic: 'distributors', re: /\bdistributors?\b|\bchannel\b/, sections: ['distributors', 'stock-cover'] },
  { topic: 'calls', re: /\bcalls?\b|\bvisits?\b|\bdoctors?\b|\bhcps?\b|\bcoverage\b|\bcompliance\b|\breps?\b|\bmiros?\b|\bfield force\b/, sections: ['calls-team', 'calls-rep-low', 'calls-grade', 'calls-specialty'] },
  { topic: 'stock', re: /\bstock\b|\binventory\b|\bexpir|\bshelf life\b|\bwarehouse\b|\bsupply\b/, sections: ['stock-expiry', 'stock-cover', 'stock-cover-product'] },
  { topic: 'workforce', re: /\bworkforce\b|\bheadcount\b|\bemployees?\b|\bhr\b|\bstaff\b|\battrition\b|\bresign/, sections: ['workforce-designation', 'workforce-department', 'workforce-location'] },
];

function normalizeReportType(raw) {
  const s = String(raw || '').toLowerCase().trim().replace(/[_\s]+/g, '-');
  if (REPORT_TYPES[s]) return s;
  const aliases = {
    executive: 'executive-summary', summary: 'executive-summary', exec: 'executive-summary',
    sales: 'sales-performance', performance: 'sales-performance',
    'field-force': 'field-force', calls: 'field-force', reps: 'field-force',
    stock: 'supply-chain', supply: 'supply-chain', inventory: 'supply-chain',
    hr: 'workforce', people: 'workforce',
    full: 'full-report', all: 'full-report', complete: 'full-report', everything: 'full-report',
  };
  return aliases[s] || null;
}

function analyzeQuery(text) {
  const s = String(text || '').toLowerCase();
  if (/\b(full|complete|entire|whole|all (the )?data|everything|all tables|every table)\b/.test(s)) {
    return { reportType: 'full-report', topics: ['all'], sections: REPORT_TYPES['full-report'].sections };
  }
  if (/\b(executive|exec|board|management)\b/.test(s)) {
    return { reportType: 'executive-summary', topics: ['executive'], sections: REPORT_TYPES['executive-summary'].sections };
  }
  const matched = QUERY_TOPICS.filter((x) => x.re.test(s));
  if (!matched.length) return { reportType: 'executive-summary', topics: ['executive'], sections: REPORT_TYPES['executive-summary'].sections };
  return { reportType: null, topics: matched.map((x) => x.topic), sections: [...new Set(matched.flatMap((x) => x.sections))] };
}

function reportTitleFromQuery(text, topics) {
  const cleaned = String(text || '')
    .replace(/^(create|generate|make|give me|show me|build|prepare)\s+(an?\s+)?/i, '')
    .replace(/\b(as\s+(an?\s+)?)?(pdf|pptx|csv|powerpoint|excel|spreadsheet|report|pharma)\b/gi, '')
    .replace(/^\s*(on|for|about|of)\s+/i, '')
    .replace(/^\s*the\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length >= 3 && cleaned.length <= 70) return `Pharma ${cleaned.replace(/^\w/, (c) => c.toUpperCase())} Report`;
  return `Pharma ${topics.map((x) => x.replace(/^\w/, (c) => c.toUpperCase())).join(' & ')} Report`;
}

// ---- report data ----

/** The largest problem in each area, for the executive Top Issues page. */
async function topIssues(f) {
  const [team, miro, brand, rep, expiry, cover] = await inBatches([
    ['achievement', { by: 'team', sort: 'worst', limit: 1 }],
    ['achievement', { by: 'miro', sort: 'worst', limit: 1 }],
    ['growth', { by: 'brand', sort: 'worst', limit: 1 }],
    ['callActivity', { by: 'rep', sort: 'worst', limit: 1 }],
    ['stockExpiry', { days: 90, limit: 1 }],
    ['stockCover', { by: 'distributor', sort: 'highest', limit: 100 }],
  ], PARALLEL_SECTIONS, ([name, q]) => run(name, f, q));
  const over = cover.data.filter((r) => r.status === 'overstock');
  return [
    team.data[0] && { title: `Lowest team achievement: ${team.data[0].team}`, impact: `${pct(team.data[0].achievement_pct)} of target, ${money(team.data[0].gap)} gap` },
    miro.data[0] && { title: `Territory furthest below target: ${miro.data[0].miro} (${miro.data[0].territory})`, impact: `${pct(miro.data[0].achievement_pct)} of target` },
    brand.data[0] && brand.data[0].growth_pct != null && brand.data[0].growth_pct < 0 && { title: `Brand declining most: ${brand.data[0].brand}`, impact: `${pct(brand.data[0].growth_pct)} vs last year` },
    rep.data[0] && { title: `Lowest call completion: ${rep.data[0].rep} (${rep.data[0].territory})`, impact: `${pct(rep.data[0].completion_pct)} of planned calls made` },
    expiry.lots > 0 && { title: `Stock expiring within 90 days: ${count(expiry.lots)} lots`, impact: `${money(expiry.value)} at trade price` },
    over.length > 0 && { title: `Overstocked distributors: ${over.length}`, impact: `Most cover: ${over[0].distributor}, ${over[0].cover_months.toFixed(1)} months` },
  ].filter(Boolean);
}

/** Actions that follow from the top issues. */
function recommendedActions(issues) {
  const map = [
    [/^Lowest team/, 'Review the team plan: product focus, call frequency on A doctors and distributor fill for the lowest-achieving team.'],
    [/^Territory furthest/, 'Pair the territory MIRO with the DSM for joint calls and check doctor list coverage in that territory.'],
    [/^Brand declining/, 'Check the declining brand for stock-outs, competitor activity and doctor detailing share.'],
    [/^Lowest call completion/, 'Follow up planned-call completion with the rep and DSM; re-plan missed A and B doctor visits.'],
    [/^Stock expiring/, 'Push near-expiry lots through distributors and institutional buyers before expiry, or plan returns.'],
    [/^Overstocked/, 'Slow primary billing to overstocked distributors until their cover is back under two months.'],
  ];
  return issues.map((i) => (map.find(([re]) => re.test(i.title)) || [])[1]).filter(Boolean).map((action) => ({ action }));
}

async function buildReportData({ title, subtitle, sections, topics, executive }, filters) {
  const f = { ...filters, memo: new Map() };
  const built = await inBatches(sections, PARALLEL_SECTIONS, async (id) => {
    const sec = await SECTIONS[id](f);
    sec.about = ABOUT[id];
    if (UNSCOPED.has(id) && (f.team || f.zone || f.region)) sec.bullets = [...(sec.bullets || []), 'Company-level data: not filtered by team, zone or region.'];
    return sec;
  });
  const s = await run('scorecard', f, {});
  const issues = executive ? await topIssues(f) : [];
  return {
    brand: BRAND,
    title,
    subtitle,
    topics,
    kpis: [
      { label: 'Net Sales', value: money(s.net_sales), color: 'primary' },
      { label: 'Achievement', value: orNa(s.achievement_pct, pct), color: 'success' },
      { label: 'Growth vs LY', value: orNa(s.growth_vs_last_year_pct, pct), color: 'warning' },
      { label: 'Return Rate', value: orNa(s.return_rate_pct, pct), color: 'neutral' },
      { label: 'Call Completion', value: orNa(s.call_completion_pct, pct), color: 'primary' },
      { label: 'Active Pharmacies', value: count(s.active_pharmacies), color: 'neutral' },
    ],
    sections: built,
    top_issues: issues,
    recommended_actions: recommendedActions(issues),
    is_executive: Boolean(executive),
    empty_hint: 'No pharma data matched this request. Try a topic such as sales, achievement, growth, calls, stock or workforce.',
  };
}

// ---- full-table CSV export ----

/** Every matching row of one pharma table, under the API column names, to CSV. */
async function exportTable(tableKey, reqQuery) {
  const spec = TABLES[tableKey];
  const filters = tableFilters(spec, reqQuery, {});
  if (filters.error) return { error: filters.error };
  const sql = `SELECT ${selectClause(spec).sql} FROM [${analyses.PHARMA_DB}].dbo.[${spec.table}] t ${filters.join}
    ${filters.clauses.length ? 'WHERE ' + filters.clauses.join(' AND ') : ''} ORDER BY ${orderBy(spec)}`;
  const out = await exportCsv({ filename: `pharma-table-${tableKey}_${Date.now()}.csv`, sql, params: filters.params });
  return { ...out, table: spec.table };
}

// ---- handlers ----

function reportFormat(value) {
  const format = (strParam(value) || 'pptx').toLowerCase();
  return FORMATS.includes(format) ? format : null;
}

async function reportFilters(src, format) {
  const f = await analyses.readFilters(src);
  if (!f.error) f.detail = format !== 'pptx';
  return f;
}

const publicFilters = (f) => ({ from: f.from, to: f.to, team: f.team, zone: f.zone, region: f.region });

async function generateReport(req, res) {
  try {
    const tableKey = strParam(req.query.table);
    const rawType = strParam(req.query.report_type);
    const exporting = rawType === 'table-export' || (tableKey && !rawType);
    if (tableKey && !exporting) return res.status(400).json({ success: false, error: 'table is only used with report_type=table-export' });
    const format = exporting && !strParam(req.query.format) ? 'csv' : reportFormat(req.query.format);
    if (!format) return res.status(400).json({ success: false, error: `format must be one of ${FORMATS.join(', ')}` });

    if (exporting) {
      if (!tableKey || !TABLES[tableKey]) return res.status(400).json({ success: false, error: 'table must be one of: ' + Object.keys(TABLES).join(', ') });
      if (format !== 'csv') return res.status(400).json({ success: false, error: 'table-export only supports format=csv' });
      const { report_type: _type, table: _table, format: _format, ...filters } = req.query;
      const result = await exportTable(tableKey, filters);
      if (result.error) return res.status(400).json({ success: false, error: result.error });
      return res.json({
        success: true, report_type: 'table-export', table: result.table, rows: result.rows, format, filename: result.filename,
        download_url: downloadUrl(req, result.filename),
        message: `Exported all ${result.rows} matching rows of ${result.table} to CSV. Use download_url to download.`,
      });
    }

    const reportType = normalizeReportType(rawType);
    if (!reportType) {
      return res.status(400).json({ success: false, error: `report_type must be one of ${[...Object.keys(REPORT_TYPES), 'table-export'].join(', ')}` });
    }
    const f = await reportFilters(req.query, format);
    if (f.error) return res.status(400).json({ success: false, error: f.error });
    const spec = REPORT_TYPES[reportType];
    const data = await buildReportData({ ...spec, topics: [reportType] }, f);
    const filename = await writeReport({ prefix: 'pharma', format, reportType: 'query-driven', data, filters: publicFilters(f), slug: reportType });
    res.json({
      success: true, report_type: reportType, title: data.title, sections: data.sections.map((s) => s.title), format, filename,
      download_url: downloadUrl(req, filename),
      message: `Pharma report generated with ${data.sections.length} sections. Use download_url to download.`,
    });
  } catch (err) {
    console.error('Pharma report generation error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
}

async function generateReportQuery(req, res) {
  try {
    const src = { ...req.query, ...req.body };
    const userQuery = strParam(src.query);
    const format = reportFormat(src.format);
    if (!userQuery) return res.status(400).json({ success: false, error: 'query parameter required' });
    if (!format) return res.status(400).json({ success: false, error: `format must be one of ${FORMATS.join(', ')}` });
    const f = await reportFilters(src, format);
    if (f.error) return res.status(400).json({ success: false, error: f.error });

    const plan = analyzeQuery(userQuery);
    const fixed = REPORT_TYPES[plan.reportType];
    const title = fixed ? fixed.title : reportTitleFromQuery(userQuery, plan.topics);
    const data = await buildReportData({
      title, subtitle: fixed ? fixed.subtitle : undefined, sections: plan.sections, topics: plan.topics, executive: fixed ? fixed.executive : false,
    }, f);
    const slug = fixed ? plan.reportType : title.toLowerCase().replace(/^pharma /, '').replace(/\breport\b/g, '')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'custom';
    const filename = await writeReport({ prefix: 'pharma', format, reportType: 'query-driven', data, filters: { ...publicFilters(f), query: userQuery }, slug });
    res.json({
      success: true, query: userQuery, title: data.title, report_type: 'query-driven', matched_template: plan.reportType, topics: plan.topics,
      sections: data.sections.map((s) => s.title), format, filename, download_url: downloadUrl(req, filename),
      message: `Pharma report built for topics: ${plan.topics.join(', ')}. Use download_url to download.`,
    });
  } catch (err) {
    console.error('Pharma query report generation error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
}

module.exports = { REPORT_TYPES, SECTIONS, analyzeQuery, normalizeReportType, generateReport, generateReportQuery, exportTable };
