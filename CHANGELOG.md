# Changelog

## Unreleased

### Added
- `POST /mcp/pharma`: a separate MCP endpoint serving only the pharma tools (and a `run_many` limited to them), for a
  pharma agent with its own Vertx tool. `pharma_table` and `pharma_tables` move there from `/mcp`, which now lists no
  pharma tools: its catalog is the sales, manufacturing and Apex tools it had before pharma. They were never deployed
  on `/mcp`, so no live caller changes.
- Pharma prepared analyses (`/api/pharma/scorecard`, `achievement`, `growth`, `call-activity`, `stock-expiry`,
  `stock-cover`, `workforce`), the `pharma_chart` MCP tool, and pharma PPTX, PDF and CSV reports with full-table CSV
  export (`/api/pharma/reports/generate`, `/api/pharma/reports/generate-query`). Report sections are built from the
  analyses, so a report and the tools show the same figures. Apex CSV exports now share one streaming helper
  (`api/reports/exportCsv.js`); their output is unchanged.
- MCP `pharma_table` tool and `/api/pharma/tables/<table>` endpoints for the seven `pharma_agent_demo` tables, with
  the same filters, `from`/`to`, totals (`group_by`, `metrics`, `sort`), `select` and capped `limit` as `apex_table`.
  `pharma_tables` lists each table's columns. Apex and pharma now share one table engine (`api/table-routes.js`);
  Apex replies are unchanged.
- `pharma_agent_demo` database in the client's pharma schema (`init/mssql/07_pharma_schema.sql`): invoices, field force
  achievement vs target, doctors, calls, HRMS, warehouse finished goods and distributor stock. `init/pharma_seed.js`
  fills it with synthetic data for Jan 2025 to Nov 2026 (`stats` offline, `load --on <host>`). No API yet.
- MCP `run_many` tool: up to 10 tool calls in one request, run in parallel, results in call order. Cuts agent round trips.
- MCP server at `POST /mcp`: every sales, manufacturing and Apex `GET` endpoint is a tool, generated from the
  OpenAPI spec, plus `apex_table` for the Apex tables. Uses the same `x-api-key`. See `api/README.md`.
- OpenAPI operations now have `operationId`s, matching the MCP tool names.
- Apex table endpoints (and the MCP `apex_table` tool) compute totals with `group_by`, `metrics` and `sort`, and filter or
  group by `business_unit`, `region`, `entity` and `department` through `dim_organisation`. `apex_tables` lists each
  table's `group_by` columns and numeric `measures`. The `apex_table` tool description maps business topics to tables.
- Sales reports in PDF, built from the sales database: sales by region, trend, product, therapy area and representative;
  pharmacies by channel and top accounts; doctors by specialty and region; call completion. New `full-report` type and
  `from`, `to` and `region` filters on `/api/sales/reports/generate`.
- Manufacturing reports gain plant footprint, monthly production trend, shifts, inspection results, scrap reasons,
  cost components, maintenance, costliest machines and material shortages, plus a `full-report` type and
  `maintenance`, `inventory`, `shifts` and `plants` query topics. Priority issues and recommended actions are now
  calculated from the data.

### Changed
- `/api/stats` adds `total_sales_value`, the summed `value_sold` in PKR. `total_sales` stays the number of sales
  transactions, so a "sales value" figure should read the new field.
- Data is localised for Pakistan by `init/localize_pkr.js`: Apex and manufacturing amounts are in PKR (280 per USD),
  sales amounts are labelled PKR, and customers, vendors, offices, doctors, pharmacies, reps, plants, operators and
  suppliers have local names. Apex columns `*_usd` / `*_usd_m` are now `*_pkr` / `*_pkr_m`. Reports print `PKR 1.82B`.
  Going live: run `node init/localize_pkr.js apply --on <db host>` against the live server and deploy this API in
  the same window, since the renamed columns and the new code depend on each other.
- Apex table rows, `/api/apex/customer-risk` and `/api/apex/finance/receivables` carry `customer_name` (and
  `vendor_name`, `offering_name` where the table has those ids), which can also be filtered and grouped on.
- PDF reports for sales, manufacturing and Apex are now written documents: contents, executive summary, numbered
  sections with written analysis, key figures and full detail tables, recommended actions and an appendix listing
  scope, filters and source tables. Slides keep the short layout.
- PDF and CSV carry more rows than slides (four times the slide length, at least 50, monthly instead of quarterly trends).
- Sales reports use real data instead of fixed demo numbers. Sales file names now start with `sales-`
  (for example `sales-overview_<timestamp>.pdf`).
- Report file names get six random digits after the timestamp, so simultaneous requests get separate files.

### Fixed
- `POST /mcp` no longer answers 406 when `Accept` lacks `text/event-stream` (Swagger UI, Vertx HTTP Call).
- `/api/apex/executive-scorecard` `from`/`to` select months (`month_id`) and return the latest month first. Before, they
  compared the snapshot date, which is the same for every row, so date filters returned everything or nothing.
- Apex tables keyed by `month_id`, `date_id` or `quarter_id` (scorecards, budget, sales, cash, employees, attendance,
  close tasks) now honour `from`/`to`; close tasks filter by close month instead of due date. Table CSV exports follow.
- Apex table endpoints answer 400 for an unknown filter or a malformed `from`/`to` instead of ignoring it.

## 2026-10-20 (PR #1)

### Added
- Apex Group reports in PPTX, PDF and CSV: seven report types, natural-language queries, and full-table CSV export
  (`/api/apex/reports/generate`, `/api/apex/reports/generate-query`).
- `format=csv` on the manufacturing and sales report endpoints.

### Fixed
- PDF continuation pages were Letter instead of A4, and footers overlapped table rows.
- Slide tables were cut off after 8 rows; they now continue on further slides.
- The title-slide date sat below the slide.
