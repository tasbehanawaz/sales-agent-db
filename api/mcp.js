// MCP server (Streamable HTTP, stateless, JSON responses) over the REST API.
// Tools are generated from the OpenAPI spec, so every REST endpoint and its parameters
// stay the single source of truth. A tool call is replayed as a loopback HTTP request,
// which keeps auth, caching, validation and report download URLs identical to REST.
const http = require('http');
const Ajv = require('ajv');
const addFormats = require('ajv-formats');
const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { ListToolsRequestSchema, CallToolRequestSchema } = require('@modelcontextprotocol/sdk/types.js');
const { swaggerSpec } = require('./swagger');
const { TABLES: APEX_TABLES } = require('./apex-table-routes');
const { TABLES: PHARMA_TABLES } = require('./pharma-table-catalog');
const { CHART_TYPES, buildChart, publishChart } = require('./apex-chart');
const { name, version } = require('./package.json');

const APEX_TABLE_PREFIX = '/api/apex/tables/';
const PHARMA_TABLE_PREFIX = '/api/pharma/tables/';

// Agents pick tables from this text, so it maps business topics to the table that holds them.
const APEX_TABLE_GUIDE = [
  'Read or total any Apex Group table. Without group_by or metrics it returns rows (capped by limit).',
  'With group_by and/or metrics it returns totals computed over every matching row: use that for any sum, average, rate, ranking or comparison instead of adding rows yourself.',
  'Filters: from/to (YYYY-MM-DD) on the table\'s period column; the column filters listed by apex_tables; business_unit, region, entity, department on tables linked to an org unit or entity; and customer_name, vendor_name, offering_name on tables with that id.',
  'For non-aggregate reads (no group_by, no metrics), select narrows the returned columns, e.g. select=customer_name,net_revenue on fact-sales-transaction.',
  'Name customers, vendors and offerings by customer_name, vendor_name and offering_name, never by their ids: rows already carry the name, and group_by customer_name totals by name.',
  'All amounts are in Pakistani rupees (PKR). Columns ending _pkr_m are PKR millions.',
  'Metrics: count, distinct:<column>, sum|avg|min|max:<numeric column>. avg of a 0/1 flag is a rate (avg:late_flag = share of late tasks).',
  'If the reply has truncated: true, only the first groups (by sort) were returned: narrow the filters or sort by what matters.',
  'Point-in-time values (headcount, balances, outstanding amounts) are per month: filter or group by month instead of summing across months.',
  'Example: {"table":"serving-executive-scorecard-monthly","group_by":"business_unit","metrics":"sum:revenue,sum:ebitda,sum:operating_cash_flow","from":"2025-10-01","to":"2026-09-30"}.',
  'Where to look:',
  'KPIs by region, business unit and month: serving-executive-scorecard-monthly. Control risk by quarter: serving-control-risk-scorecard-quarterly.',
  'Revenue, discount and margin by customer, offering or channel: fact-sales-transaction. Bookings, pipeline, renewals: fact-contract-pipeline.',
  'Customer health, disputes, SLA, credit notes: fact-customer-monthly, fact-customer-service. Discount overrides: fact-discount-approval.',
  'Budget vs actual vs forecast by cost centre and account: fact-budget-forecast. Ledger: fact-gl-transaction. Cash: fact-cash-position.',
  'Receivables, DSO, disputes, billing errors: fact-ar-invoice-payment. Payables: fact-ap-invoice-payment.',
  'Month-end close tasks and reconciliations: fact-reconciliation-close. Manual journals: fact-manual-journal.',
  'Vendor bank and master-data changes: fact-vendor-master-change. Access and segregation-of-duties events: fact-access-sod-event.',
  'Control tests and exceptions: fact-control-test, fact-control-exception. Audit findings and remediation: fact-audit-finding, fact-issue-remediation.',
  'Headcount, pay, workload, critical roles: fact-employee-monthly. Overtime and absence: fact-time-attendance. Hires and exits: fact-hire-exit.',
  'Vacancies: fact-vacancy-recruitment. Engagement and manager scores: fact-engagement-performance. Training, critical skills, pay changes: fact-learning-compensation.',
  'Names and attributes: dim-organisation, dim-customer, dim-product-service, dim-account, dim-cost-center, dim-vendor, dim-risk-control, dim-employee.',
  'KPI definitions: meta-kpi-definition. Prediction models and runs: meta-model-registry. Monthly driver indices: meta-latent-drivers-monthly.',
  'Call apex_tables for each table\'s filters, group_by columns and numeric measures.',
].join(' ');
const PHARMA_TABLE_GUIDE = [
  'Read or total any pharma table (sales, field force, doctors, calls, employees, stock). Without group_by or metrics it returns rows (capped by limit).',
  'With group_by and/or metrics it returns totals over every matching row: use that for any sum, average, ranking, achievement or comparison instead of adding rows yourself.',
  'Columns use the table\'s own names without spaces or symbols (T# Code is TCode, Accompnied By DSM is AccompniedByDSM). Filter on any text column by exact value; from/to (YYYY-MM-DD) filter the table\'s date; group_by also takes month, quarter, year.',
  'All amounts are PKR. If the reply has truncated: true, narrow the filters or sort by what matters.',
  'Where to look: invoice-level sales, returns, discounts by rep, product, distributor, pharmacy: invoice-wise-data. Achievement vs target by MIRO, product, month: field-force-sales (achievement = DerivedSaleValues / TargetValues).',
  'Doctors and their territory: hcp-database. Doctor and chemist visits, missed calls, focus brands: call-data. Employees: hrms. Warehouse stock and expiry by lot: finished-goods. Distributor closing stock: secondary-stock.',
  'Example: {"table":"field-force-sales","group_by":"Team","metrics":"sum:DerivedSaleValues,sum:TargetValues","from":"2026-01-01","to":"2026-06-30"}.',
  'Call pharma_tables for each table\'s columns, filters and measures.',
].join(' ');
const APEX_CHART_GUIDE = [
  'Draw a chart of any Apex Group table, for any measure, breakdown, date range and filter. Use it whenever the user asks to see a chart, graph, trend or visual.',
  'Table, group_by, metrics, filters, from, to, sort and limit work exactly as in apex_table, which also lists where each topic lives. Call apex_tables for a table\'s columns.',
  'The first group_by column is the x axis. A second group_by column is one line or set of bars per value: use quarter,business_unit for a line per business unit.',
  'bar, horizontal_bar, stacked_bar, line and area take 1 group_by with one or more metrics, or 2 group_by with 1 metric. pie and donut take 1 group_by and 1 metric. heatmap takes 2 group_by and 1 metric.',
  'combo takes 1 group_by and 2 metrics (bars, then a line on its own scale), for a total beside a rate. scatter takes 1 group_by and 2 metrics (x, y); bubble takes 3 (x, y, size); use them to compare measures across items.',
  'radar takes 1 or 2 group_by with 1 metric, or 1 group_by with 3 or more metrics. histogram takes 1 metric, and group_by sets what is counted: group_by customer_name counts customers in each range.',
  'waterfall takes 1 group_by and shows how values add up to a total. Set the order with sort, adding min:sequence as a second metric if needed; without sort, time columns run oldest first and other columns largest first.',
  'For a top N bar or line, pass limit and sort, e.g. "limit":5,"sort":"-sum_revenue". pie, donut, stacked_bar, histogram and waterfall need every group, so they refuse a cut-off list. Point-in-time values (headcount, balances) must be grouped or filtered by month, never summed across months.',
  'Example: {"table":"serving-executive-scorecard-monthly","chart_type":"line","title":"Revenue by quarter and region","group_by":"quarter,region","metrics":"sum:revenue","from":"2025-10-01","to":"2026-09-30"}.',
  'Reply: markdown holds the image to show, data holds the real figures behind it (bins for a histogram, rows plus Total for a waterfall), notes holds caveats to pass on.',
].join(' ');
const PHARMA_CHART_GUIDE = [
  'Draw a chart of any pharma table, for any measure, breakdown, date range and filter. Use it whenever the user asks for a chart, graph, trend or visual of pharma data.',
  'Table, group_by, metrics, filters, from, to, sort and limit work exactly as in pharma_table. The first group_by column is the x axis; a second is one line or set of bars per value.',
  'Chart types and how many group_by and metrics each takes are as in apex_chart: bar, horizontal_bar, stacked_bar, line, area, combo, pie, donut, heatmap, scatter, bubble, radar, histogram, waterfall. pie, donut, stacked_bar, histogram and waterfall need every group, so they refuse limit.',
  'Example: {"table":"field-force-sales","chart_type":"combo","title":"Sales and target by month, 2026","group_by":"month","metrics":"sum:DerivedSaleValues,sum:TargetValues","from":"2026-01-01","to":"2026-11-30"}.',
  'Reply: markdown holds the image to show, data holds the real figures behind it, notes holds caveats to pass on.',
].join(' ');
// Sent to every MCP client when it connects.
const INSTRUCTIONS = [
  'All amounts in the sales, manufacturing and Apex data are Pakistani rupees (PKR); write them as PKR, never $ or USD.',
  'Refer to customers, vendors, offerings, doctors, pharmacies, sales reps, plants and lines by name. Rows carry the name next to the id: quote the name, not the id.',
].join(' ');
const PHARMA_INSTRUCTIONS = [
  'Pharma sales, field force, doctors, calls, employees and stock. All amounts are Pakistani rupees (PKR); write them as PKR, never $ or USD.',
  'Use the prepared analyses (pharma_scorecard, pharma_achievement, pharma_growth, pharma_call_activity, pharma_stock_expiry, pharma_stock_cover, pharma_workforce) first, pharma_table for anything else, pharma_chart for any chart.',
  'Refer to reps, doctors, pharmacies, distributors and products by name, not by code.',
].join(' ');
const LOOPBACK_TIMEOUT_MS = 120000;

// Workflow variables often arrive as strings, so "5" is accepted where an integer is declared.
const ajv = addFormats(new Ajv({ strict: false, coerceTypes: true, allErrors: true }));

function inputSchema(parameters = []) {
  const properties = {};
  const required = [];
  for (const p of parameters) {
    properties[p.name] = p.description ? { ...p.schema, description: p.description } : { ...p.schema };
    if (p.required || p.in === 'path') required.push(p.name);
  }
  return { type: 'object', properties, ...(required.length && { required }), additionalProperties: false };
}

// One tool per GET operation under /api. File downloads are skipped (report tools already
// return a download_url), and the per-table Apex and pharma endpoints collapse into apex_table
// and pharma_table.
function buildTools() {
  const tools = new Map();
  const add = (name, route, definition, run = runEndpoint) => {
    if (tools.has(name)) throw new Error(`Duplicate MCP tool name ${name} (${tools.get(name).route} and ${route})`);
    tools.set(name, { route, definition, validate: ajv.compile(definition.inputSchema), run });
  };
  for (const [route, ops] of Object.entries(swaggerSpec.paths)) {
    const op = ops.get;
    if (!op || !route.startsWith('/api/') || route.includes('/download/') || route.startsWith(APEX_TABLE_PREFIX) || route.startsWith(PHARMA_TABLE_PREFIX)) continue;
    add(op.operationId, route, {
      name: op.operationId,
      title: op.summary,
      description: [op.summary, op.description].filter(Boolean).join('. '),
      inputSchema: inputSchema(op.parameters),
      annotations: { readOnlyHint: !route.includes('/reports/'), openWorldHint: false },
    });
  }
  const tableTool = (name, title, prefix, tables, description, example) => add(name, `${prefix}{table}`, {
    name,
    title,
    description,
    inputSchema: {
      type: 'object',
      properties: {
        table: { type: 'string', enum: Object.keys(tables) },
        limit: { type: 'integer', minimum: 1 },
        from: { type: 'string', format: 'date', description: 'Start date (YYYY-MM-DD), for tables with a date column' },
        to: { type: 'string', format: 'date', description: 'End date (YYYY-MM-DD), for tables with a date column' },
        group_by: { type: 'string', description: `Comma-separated columns to total by, e.g. ${example.groupBy}` },
        metrics: { type: 'string', description: 'Comma-separated totals: count, distinct:<column>, sum|avg|min|max:<numeric column>' },
        sort: { type: 'string', description: `Group or metric name to sort by, - prefix for descending, e.g. ${example.sort}` },
        select: { type: 'string', description: 'Comma-separated columns to return. Non-aggregate reads only (ignored when group_by or metrics is set). Omit to return every column. Use when only a few named columns are needed.' },
      },
      required: ['table'],
      additionalProperties: { type: ['string', 'integer', 'number'] },
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  }, runTable);
  tableTool('apex_table', 'Read an Apex table', APEX_TABLE_PREFIX, APEX_TABLES, APEX_TABLE_GUIDE, { groupBy: 'business_unit,month', sort: '-sum_revenue' });
  tableTool('pharma_table', 'Read a pharma table', PHARMA_TABLE_PREFIX, PHARMA_TABLES, PHARMA_TABLE_GUIDE, { groupBy: 'Team,month', sort: '-sum_SaleValue' });
  const chartTool = (name, title, prefix, tables, description, sortExample) => add(name, `${prefix}{table}`, {
    name,
    title,
    description,
    inputSchema: {
      type: 'object',
      properties: {
        table: { type: 'string', enum: Object.keys(tables) },
        chart_type: { type: 'string', enum: CHART_TYPES },
        title: { type: 'string', minLength: 1, description: 'Chart title, naming the measure, breakdown and period' },
        group_by: { type: 'string', description: 'Comma-separated columns. Usually the x axis first, then the optional series or heatmap y axis; see the description for scatter, bubble, radar and histogram' },
        metrics: { type: 'string', description: 'Comma-separated totals: count, distinct:<column>, sum|avg|min|max:<numeric column>' },
        from: { type: 'string', format: 'date', description: 'Start date (YYYY-MM-DD), for tables with a date column' },
        to: { type: 'string', format: 'date', description: 'End date (YYYY-MM-DD), for tables with a date column' },
        sort: { type: 'string', description: `Group or metric name to sort by, - prefix for descending, e.g. ${sortExample}` },
        limit: { type: 'integer', minimum: 1, description: 'Keep only the first groups by sort, for a top N chart' },
      },
      required: ['table', 'chart_type', 'title', 'group_by', 'metrics'],
      additionalProperties: { type: ['string', 'integer', 'number'] },
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  }, runChart);
  chartTool('apex_chart', 'Draw a chart of an Apex table', APEX_TABLE_PREFIX, APEX_TABLES, APEX_CHART_GUIDE, '-sum_revenue');
  chartTool('pharma_chart', 'Draw a chart of a pharma table', PHARMA_TABLE_PREFIX, PHARMA_TABLES, PHARMA_CHART_GUIDE, '-sum_SaleValue');
  return tools;
}

const ALL_TOOLS = buildTools();
const isPharma = (toolName) => toolName.startsWith('pharma_');
const TOOLS = new Map([...ALL_TOOLS].filter(([n]) => !isPharma(n)));
const PHARMA_TOOLS = new Map([...ALL_TOOLS].filter(([n]) => isPharma(n)));

function requestPath(route, args) {
  const query = new URLSearchParams();
  const path = route.replace(/\{(\w+)\}/g, (_, key) => encodeURIComponent(args[key]));
  for (const [key, value] of Object.entries(args)) {
    if (route.includes(`{${key}}`)) continue;
    query.set(key, String(value));
  }
  const qs = query.toString();
  return qs ? `${path}?${qs}` : path;
}

// Host and protocol are forwarded so report download_url points at the public address, not loopback.
function loopback({ port, apiKey, req, signal, path }) {
  return new Promise((resolve, reject) => {
    const outgoing = http.request(
      {
        host: '127.0.0.1',
        port,
        path,
        method: 'GET',
        headers: { 'x-api-key': apiKey, host: req.get('host'), 'x-forwarded-proto': req.protocol },
        timeout: LOOPBACK_TIMEOUT_MS,
        signal,
      },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => (body += chunk));
        res.on('end', () => resolve({ status: res.statusCode, body }));
      }
    );
    outgoing.on('timeout', () => outgoing.destroy(new Error(`Endpoint did not answer within ${LOOPBACK_TIMEOUT_MS / 1000} seconds`)));
    outgoing.on('error', reject);
    outgoing.end();
  });
}

async function callTool(name, rawArgs, ctx) {
  const tool = ctx.tools.get(name);
  if (!tool) return { isError: true, text: `Unknown tool: ${name}` };
  // Workflows send null for empty fields; drop them before coercion turns null into "" or 0.
  const args = Object.fromEntries(Object.entries(rawArgs || {}).filter(([, v]) => v != null));
  if (!tool.validate(args)) {
    const problems = tool.validate.errors.map((e) => `${e.instancePath || 'arguments'} ${e.message}`).join('; ');
    return { isError: true, text: `Invalid arguments for ${name}: ${problems}` };
  }
  return tool.run(tool, args, ctx);
}

async function runEndpoint(tool, args, ctx) {
  const { status, body } = await loopback({ ...ctx, path: requestPath(tool.route, args) });
  return { isError: status >= 400, text: body };
}

// apex_table and pharma_table always ask the REST endpoint for the lean envelope
// (no count, table, rows_in_database, group_by, metrics). The agent never reads
// those fields, and leaving them out shrinks every tool reply the agent carries
// in context on the next round. See TOKEN_COST_OPTIMIZATION.md item 2.
async function runTable(tool, args, ctx) {
  const { status, body } = await loopback({ ...ctx, path: requestPath(tool.route, { ...args, lean: 1 }) });
  return { isError: status >= 400, text: body };
}

async function runChart(tool, { chart_type: chartType, title, ...query }, ctx) {
  const { status, body } = await loopback({ ...ctx, path: requestPath(tool.route, query) });
  if (status >= 400) return { isError: true, text: body };
  const chart = buildChart({ chartType, title, reply: JSON.parse(body), limited: query.limit != null, sorted: Boolean(String(query.sort ?? '').trim()) });
  if (chart.error) return { isError: true, text: chart.error };
  const published = await publishChart(chart, ctx.req);
  return { isError: Boolean(published.error), text: published.error || JSON.stringify(published) };
}

// One model step instead of one per tool: an agent that needs several figures asks for all of them at once,
// and the calls run in parallel. Each call is validated and answered exactly as if it were made on its own.
const RUN_MANY_MAX = 10;
// At most this many at once, so one batch leaves database connections (pool max 10) for other callers.
const RUN_MANY_PARALLEL = 5;

async function inBatches(items, size, fn) {
  const out = [];
  for (let i = 0; i < items.length; i += size) out.push(...(await Promise.all(items.slice(i, i + size).map(fn))));
  return out;
}
function runMany(tools, example) {
  return {
    name: 'run_many',
    title: 'Run several tools at once',
    description:
      `Run up to ${RUN_MANY_MAX} tools from this server in one call, in parallel. Use it whenever an answer needs more than one tool. ` +
      'Returns {"results":[{"tool","isError","result"}]} in the same order as calls; each result is that tool\'s normal reply. ' +
      'Check isError on each result: one failed call does not fail the others, and the reply is an error only if every call failed. ' +
      'Keep each call small (totals, limit) because all results come back together. ' +
      `Example: ${example}`,
    inputSchema: {
      type: 'object',
      properties: {
        calls: {
          type: 'array',
          minItems: 1,
          maxItems: RUN_MANY_MAX,
          items: {
            type: 'object',
            properties: {
              tool: { type: 'string', enum: [...tools.keys()] },
              arguments: { type: ['object', 'null'] },
            },
            required: ['tool'],
            additionalProperties: false,
          },
        },
      },
      required: ['calls'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, openWorldHint: false },
  };
}
const RUN_MANY = runMany(TOOLS, '{"calls":[{"tool":"apex_table","arguments":{"table":"serving-executive-scorecard-monthly","metrics":"sum:revenue","from":"2025-10-01","to":"2026-09-30"}},' +
  '{"tool":"apex_customer_risk","arguments":{"limit":10}}]}');
const PHARMA_RUN_MANY = runMany(PHARMA_TOOLS, '{"calls":[{"tool":"pharma_scorecard","arguments":{"from":"2026-01-01","to":"2026-06-30"}},' +
  '{"tool":"pharma_achievement","arguments":{"by":"miro","sort":"worst","limit":10,"from":"2026-01-01","to":"2026-06-30"}}]}');

// Each MCP endpoint serves one catalog: its tools, its run_many and what clients are told on connect.
const CATALOGS = {
  main: { tools: TOOLS, runMany: RUN_MANY, validateRunMany: ajv.compile(RUN_MANY.inputSchema), instructions: INSTRUCTIONS },
  pharma: { tools: PHARMA_TOOLS, runMany: PHARMA_RUN_MANY, validateRunMany: ajv.compile(PHARMA_RUN_MANY.inputSchema), instructions: PHARMA_INSTRUCTIONS },
};

function createServer(ctx) {
  const { tools, runMany: RUN_MANY, validateRunMany, instructions } = ctx.catalog;
  const server = new Server({ name, version }, { capabilities: { tools: {} }, instructions });

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [...[...tools.values()].map((t) => t.definition), RUN_MANY],
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    if (name === RUN_MANY.name) {
      if (!validateRunMany(args || {})) {
        const problems = validateRunMany.errors.map((e) => `${e.instancePath || 'arguments'} ${e.message}`).join('; ');
        return { isError: true, content: [{ type: 'text', text: `Invalid arguments for ${RUN_MANY.name}: ${problems}` }] };
      }
      const results = await inBatches(args.calls, RUN_MANY_PARALLEL, async (c) => {
        // A timeout or dropped connection fails only its own call, never the whole batch.
        const { isError, text } = await callTool(c.tool, c.arguments, { ...ctx, tools }).catch((err) => ({ isError: true, text: err.message }));
        let result;
        try {
          result = JSON.parse(text);
        } catch {
          result = text;
        }
        return { tool: c.tool, isError, result };
      });
      return { isError: results.every((r) => r.isError), content: [{ type: 'text', text: JSON.stringify({ results }) }] };
    }
    const { isError, text } = await callTool(name, args, { ...ctx, tools });
    return { isError, content: [{ type: 'text', text }] };
  });

  return server;
}

// Responses are always plain JSON (enableJsonResponse), never a stream, so the SDK's rule that clients
// must also accept text/event-stream only rejects plain HTTP callers such as Swagger UI and Vertx.
// The SDK reads req.headers, or rawHeaders as a fallback, so both are rewritten.
const MCP_ACCEPT = 'application/json, text/event-stream';
function acceptJsonAndStream(req) {
  req.headers.accept = MCP_ACCEPT;
  const i = req.rawHeaders.findIndex((h, n) => n % 2 === 0 && h.toLowerCase() === 'accept');
  if (i >= 0) req.rawHeaders[i + 1] = MCP_ACCEPT;
  else req.rawHeaders.push('Accept', MCP_ACCEPT);
}

// Stateless: a fresh server and transport per request, so any instance can answer any call.
// catalog: 'main' for /mcp (sales, manufacturing, Apex), 'pharma' for /mcp/pharma.
function mcpHandler({ port, apiKey, catalog = 'main' }) {
  return async (req, res) => {
    const aborter = new AbortController();
    const server = createServer({ port, apiKey, req, signal: aborter.signal, catalog: CATALOGS[catalog] });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      aborter.abort();
      transport.close();
      server.close();
    });
    try {
      await server.connect(transport);
      acceptJsonAndStream(req);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error('MCP error:', err);
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null });
      }
    }
  };
}

module.exports = { mcpHandler, TOOLS, RUN_MANY, PHARMA_TOOLS, PHARMA_RUN_MANY, requestPath };
