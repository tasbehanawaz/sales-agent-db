# Sales Agent API

Node + Express API service for Sales Agent Database (MSSQL).

## Quick Start

### 1. Install Dependencies
```bash
cd api
npm install
```

### 2. Configure Environment
```bash
cp .env.example .env
# Edit .env with your database credentials
```

### 3. Start Server
```bash
npm start          # Production mode
npm run dev        # Development with nodemon
```

**Server runs at**: `http://localhost:3000`

## API Endpoints

### Health Check
- `GET /health` — API status

### Core Tables
- `GET /api/doctors` — List doctors
- `GET /api/doctors/:id` — Get specific doctor
- `GET /api/sales-reps` — List sales reps
- `GET /api/products` — List products
- `GET /api/pharmacies` — List pharmacies

### Transactions
- `GET /api/call-planning` — Call records (`region`, `rep_id`, `from`, `to`, `limit`)
- `GET /api/secondary-sales` — Sales transactions (`region`, `sku`, `from`, `to`, `limit`)

### Business Views
- `GET /api/rep-performance` — Monthly rep metrics
- `GET /api/product-trends` — Product sales trends (`region`, `sku`, `months`, `limit`)
- `GET /api/call-effectiveness` — Call success metrics (`region`, `tier`, `months`, `limit`)
- `GET /api/inactive-doctors` — Doctors not called in 30+ days
- `GET /api/at-risk-territories` — At-risk regions/reps
- `GET /api/territory-coverage` — Territory summary

### Stats
- `GET /api/stats` — Total record counts, plus `total_sales_value` (summed sales value in PKR; `total_sales` is the number of sales transactions)

## MCP Server

`POST /mcp` serves the same endpoints as MCP tools (Streamable HTTP, stateless, plain JSON responses).
Send the API key as `x-api-key`.

- One tool per `GET /api/*` endpoint, named by its OpenAPI `operationId`: `/api/mfg/oee-dashboard` is
  `mfg_oee_dashboard`, `/api/doctors/{id}` is `sales_doctors_by_id`. Sales endpoints get a `sales_` prefix.
- The per-table Apex endpoints are one tool, `apex_table`, with a `table` argument. `apex_tables` lists them.
- `apex_table` also returns totals: `group_by` (any column, plus `business_unit`, `region`, `entity`, `department`
  through `dim_organisation`, `customer_name`, `vendor_name`, `offering_name` through their dimension tables, and
  `month`, `quarter`, `year`) and `metrics` (`count`, `distinct:<column>`,
  `sum|avg|min|max:<numeric column>`) are computed in SQL over every matching row, sorted with `sort` (`-` for
  descending). Replies carry `rows_matched`, `groups_total` and `truncated` (more groups than `limit`, default 1000).
  `apex_tables` lists each table's filters, `group_by` columns and numeric `measures`. Unknown filters are rejected
  instead of ignored. On tables keyed by `month_id`, `date_id` or `quarter_id`, `from`/`to` cover whole months, days
  or quarters (`from=2026-03-15` on a monthly table includes all of March). For example, revenue and EBITDA by business unit for a year:
  `{"table":"serving-executive-scorecard-monthly","group_by":"business_unit","metrics":"sum:revenue,sum:ebitda","from":"2025-10-01","to":"2026-09-30"}`.
- Without `group_by` or `metrics`, `apex_table` returns rows with `customer_name`, `vendor_name` and `offering_name`
  next to their ids, so answers can name them. `select` narrows the columns, names included
  (`select=customer_name,net_revenue`). The same names work as filters, for example `customer_name=Indus Power Limited`.
- Pharma has its own MCP endpoint, `POST /mcp/pharma` (same API key and protocol), which lists only the pharma tools
  below and a `run_many` over them. `/mcp` keeps the sales, manufacturing and Apex tools and has no pharma tools.
- The pharma tables (`pharma_agent_demo`, the client's schema) are one tool, `pharma_table`, with the same `table`,
  filter, `from`/`to`, `group_by`, `metrics`, `sort`, `select` and `limit` arguments. `pharma_tables` lists them.
  Columns go by their database names without spaces or symbols: `T# Code` is `TCode`, `Accompnied By DSM` is
  `AccompniedByDSM`. `from`/`to` work on `InvoiceDate` (stored as `DD-MON-YY` text) and `Month` (`YYYY-MM` text) too.
  Rows are capped at 500. The database name can be changed with `DB_NAME_PHARMA`.
  For example, achievement by team for a half year:
  `{"table":"field-force-sales","group_by":"Team","metrics":"sum:DerivedSaleValues,sum:TargetValues","from":"2026-01-01","to":"2026-06-30"}`.
- Pharma also has prepared analyses, each its own tool: `pharma_scorecard` (headline KPIs), `pharma_achievement`
  (achievement vs target by team, region, DSM, MIRO, brand or product), `pharma_growth` (net sales vs last year or the
  prior period), `pharma_call_activity` (call completion, doctor coverage and visit compliance), `pharma_stock_expiry`,
  `pharma_stock_cover` (distributor months of cover) and `pharma_workforce`. They take `from`/`to` (default the latest
  12 months of data) and `team`, `zone`, `region`, and return at most 100 rows.
- `pharma_chart` draws any pharma table's totals, with `apex_chart`'s chart types and arguments.
- `pharma_reports_generate` and `pharma_reports_generate_query` build PPTX, PDF or CSV reports from those analyses
  (executive-summary, sales-performance, field-force, supply-chain, workforce, full-report), and `report_type=table-export`
  streams a whole pharma table to CSV. In Vertx, PPTX and PDF go through the Presentation Generator instead, fed with the
  analyses' figures, as for Apex.
- Every amount is in Pakistani rupees (PKR); Apex columns ending `_pkr_m` are PKR millions. The MCP server tells
  clients so in its `instructions`. Data is localised by `init/localize_pkr.js` (see the header of that script).
- `apex_chart` draws those totals as an image: `bar`, `horizontal_bar`, `stacked_bar`, `line`, `area`, `combo`, `pie`, `donut`, `heatmap`, `scatter`, `bubble`, `radar`, `histogram` or `waterfall`. It takes `apex_table`'s arguments plus `chart_type` and `title`;
  the first `group_by` column is usually the x axis and a second the series (or the heatmap's y axis); the tool description covers scatter, bubble,
  radar and histogram. The reply has `markdown` (the image), `data` (the real figures behind it: bins for a histogram, rows plus Total for a waterfall)
  and `notes` (caveats). A chart that can't be drawn as asked is refused with the change that would fix it.
  Images are drawn by quickchart.io, so the plotted figures are sent there, then saved in `reports/generated` and served at a short public link, `/charts/chart-<id>.png`.
  `{"table":"serving-executive-scorecard-monthly","chart_type":"line","title":"Revenue by quarter and region","group_by":"quarter,region","metrics":"sum:revenue"}`.
- Report tools (`*_reports_generate*`) return a `download_url`. Download endpoints are not tools.
- `run_many` runs up to 10 tools in parallel in one call: `{"calls":[{"tool":"apex_customer_risk","arguments":{"limit":10}},{"tool":"sales_insights"}]}`.
  The reply is `{"results":[{"tool","isError","result"}]}` in call order, each `result` being that tool's normal reply. Each call
  is validated and run on its own (five at a time), so a bad or timed-out call fails only itself. An agent that needs several figures gets them in one
  step instead of one step per tool.
- Tool inputs come from `swagger.js`, so a new or changed endpoint documented there shows up as a tool.

Connect a client such as Claude Code:

```bash
claude mcp add --transport http sales-agent https://<host>/mcp --header "x-api-key: <API_KEY>"
```

A platform without MCP support can call a tool with one HTTP POST:

```bash
curl -s https://<host>/mcp \
  -H "x-api-key: $API_KEY" -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"mfg_oee_dashboard","arguments":{"from":"2025-01-01","to":"2025-03-31"}}}'
```

The endpoint's JSON is in `result.content[0].text`. `result.isError` is true when the endpoint returned an error
or the arguments did not match the tool's schema (unknown keys, wrong types, missing path parameters). Strings such as
`"5"` are accepted for integer arguments. Any `Accept` header works, since responses are always JSON.
`GET` and `DELETE` on `/mcp` return 405.

## Postman Collection

**Import**: `Sales-Agent-API.postman_collection.json` into Postman

**Setup**:
1. Open Postman
2. File → Import → Select `Sales-Agent-API.postman_collection.json`
3. Set `base_url` variable to `http://localhost:3000`
4. Test endpoints

## Environment Variables

```
NODE_ENV=development        # development or production
API_PORT=3000              # Server port
API_HOST=localhost         # Server host
DB_HOST=34.88.207.18       # MSSQL server IP
DB_PORT=1433               # MSSQL port
DB_NAME=sales_agent_demo   # Sales database
DB_NAME_MFG=manufacturing_agent_demo   # Manufacturing database
DB_NAME_APEX=apex_agent_demo   # Apex Group database
DB_NAME_PHARMA=pharma_agent_demo   # Pharma database
DB_USER=sales@dmin         # Database username
DB_PASSWORD=***            # Database password
CORS_ORIGIN=*              # CORS allowed origins
```

## Response Format

All endpoints return JSON:
```json
{
  "success": true,
  "count": 50,
  "data": [...]
}
```

## Error Handling

```json
{
  "success": false,
  "error": "Error message"
}
```

## Next Steps

1. ✅ API running locally
2. ⏭️ Test with Postman collection
3. ⏭️ Deploy to Token Bazaar server
4. ⏭️ Expose via Vertx platform
5. ⏭️ Host on nginx with Vertx domain
