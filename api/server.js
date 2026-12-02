require('dotenv').config();
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const compression = require('compression');
const fs = require('fs');
const path = require('path');
const { query, getPool } = require('./db');
const { getForecast, getProductForecast, getActions } = require('./insights');
const { optimizeResponse } = require('./optimize');
const { cacheMiddleware } = require('./cache');
const { intParam, strParam, dateParam, addFilter, whereSql } = require('./queryParams');
const mfgRoutes = require('./mfg-routes');
const apexRoutes = require('./apex-routes');
const apexTableRoutes = require('./apex-table-routes');
const pharmaTableRoutes = require('./pharma-table-routes');
const pharmaAnalyses = require('./pharma-analyses');
const pharmaReportRoutes = require('./pharma-report-routes');
const apexReportRoutes = require('./apex-report-routes');
const mfgReportRoutes = require('./mfg-report-routes');
const salesReportRoutes = require('./sales-report-routes');
const { reportsDir } = require('./reports/writeReport');
const swaggerUi = require('swagger-ui-express');
const { swaggerSpec } = require('./swagger');
const { mcpHandler } = require('./mcp');

const app = express();
// Honor X-Forwarded-Proto/Host from the nginx reverse proxy so req.protocol
// reflects the original https scheme, not the plaintext hop into the container.
app.set('trust proxy', true);
const PORT = process.env.API_PORT || 3000;
const API_KEY = process.env.API_KEY;
if (!API_KEY) {
  console.error('Missing API_KEY. Set it in api/.env');
  process.exit(1);
}

const corsOrigins = (process.env.CORS_ORIGIN || '*')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
app.use(cors({ origin: corsOrigins.includes('*') ? '*' : corsOrigins }));
app.use(compression());
app.use(morgan('short'));
app.use(express.json());

const validateApiKey = (req, res, next) => {
  const key = req.headers['x-api-key'];
  if (!key || key !== API_KEY) {
    return res.status(401).json({ success: false, error: 'Unauthorized: Invalid or missing API key' });
  }
  next();
};

app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date() });
});

const SWAGGER_ENABLED = (process.env.SWAGGER_ENABLED || 'true').toLowerCase() !== 'false';
const SWAGGER_ROUTE = process.env.SWAGGER_ROUTE || '/docs';
const SWAGGER_JSON_ROUTE = process.env.SWAGGER_JSON_ROUTE || `${SWAGGER_ROUTE}.json`;

if (SWAGGER_ENABLED) {
  app.get(SWAGGER_JSON_ROUTE, (req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.send(swaggerSpec);
  });
  app.use(
    SWAGGER_ROUTE,
    swaggerUi.serve,
    swaggerUi.setup(swaggerSpec, {
      explorer: true,
      customSiteTitle: 'Sales & Manufacturing Agent API',
      swaggerOptions: { url: SWAGGER_JSON_ROUTE, persistAuthorization: true },
    })
  );
}

app.use('/api', validateApiKey);
app.use('/api', cacheMiddleware);

// MCP endpoint for agent platforms; same API key as /api. Stateless, so only POST is served.
app.post('/mcp', validateApiKey, mcpHandler({ port: PORT, apiKey: API_KEY }));
// Pharma tools only, for the pharma agent: a separate catalog, not visible on /mcp.
app.post('/mcp/pharma', validateApiKey, mcpHandler({ port: PORT, apiKey: API_KEY, catalog: 'pharma' }));
app.all(['/mcp', '/mcp/pharma'], (req, res) => {
  res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
});

app.get('/api/doctors', async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 100, 1000);
    const data = await query(`SELECT TOP (@limit) * FROM dbo.doctors ORDER BY doctor_id`, { limit });
    res.json({ success: true, count: data.length, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/doctors/:id', async (req, res) => {
  try {
    const data = await query(`SELECT * FROM dbo.doctors WHERE doctor_id = @id`, { id: req.params.id });
    res.json({ success: true, data: data[0] || null });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/sales-reps', async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 100, 1000);
    const data = await query(`SELECT TOP (@limit) * FROM dbo.sales_reps ORDER BY rep_id`, { limit });
    res.json({ success: true, count: data.length, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/products', async (req, res) => {
  try {
    const data = await query(`SELECT * FROM dbo.products ORDER BY product_id`, {});
    res.json({ success: true, count: data.length, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/pharmacies', async (req, res) => {
  try {
    const limit = Math.min(parseInt(req.query.limit) || 100, 1000);
    const data = await query(`SELECT TOP (@limit) * FROM dbo.pharmacies ORDER BY pharmacy_id`, { limit });
    res.json({ success: true, count: data.length, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/call-planning', async (req, res) => {
  try {
    const limit = intParam(req.query.limit, 50, 1, 1000);
    const region = strParam(req.query.region);
    const params = { limit };
    const clauses = [];
    const fromSql = `FROM dbo.call_planning cp
      LEFT JOIN dbo.doctors d ON cp.doctor_id = d.doctor_id
      LEFT JOIN dbo.sales_reps r ON cp.rep_id = r.rep_id
      LEFT JOIN dbo.products p ON cp.product_id = p.product_id`;

    addFilter(clauses, params, 'region', 'd.region = @region', region);
    addFilter(clauses, params, 'rep_id', 'cp.rep_id = @rep_id', strParam(req.query.rep_id));
    addFilter(clauses, params, 'from_date', 'cp.planned_date >= @from_date', dateParam(req.query.from));
    addFilter(clauses, params, 'to_date', 'cp.planned_date <= @to_date', dateParam(req.query.to));

    const data = await query(
      `SELECT TOP (@limit) cp.*, d.doctor_name, r.name AS rep_name, p.sku, p.brand ${fromSql} ${whereSql(clauses)} ORDER BY cp.planned_date DESC`,
      params
    );
    res.json({ success: true, count: data.length, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/secondary-sales', async (req, res) => {
  try {
    const limit = intParam(req.query.limit, 50, 1, 1000);
    const sku = strParam(req.query.sku);
    const params = { limit };
    const clauses = [];
    const fromSql = `FROM dbo.secondary_sales ss
      LEFT JOIN dbo.products p ON ss.product_id = p.product_id
      LEFT JOIN dbo.pharmacies ph ON ss.pharmacy_id = ph.pharmacy_id
      LEFT JOIN dbo.sales_reps r ON ss.rep_id = r.rep_id`;

    addFilter(clauses, params, 'sku', 'p.sku = @sku', sku);
    addFilter(clauses, params, 'region', 'ss.region = @region', strParam(req.query.region));
    addFilter(clauses, params, 'from_date', 'ss.sale_date >= @from_date', dateParam(req.query.from));
    addFilter(clauses, params, 'to_date', 'ss.sale_date <= @to_date', dateParam(req.query.to));

    const data = await query(
      `SELECT TOP (@limit) ss.*, p.sku, p.brand, ph.name AS pharmacy_name, r.name AS rep_name ${fromSql} ${whereSql(clauses)} ORDER BY ss.sale_date DESC`,
      params
    );
    res.json({ success: true, count: data.length, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/rep-performance', async (req, res) => {
  try {
    // Aggregate sales and calls separately to avoid a cartesian join.
    const data = await query(`
      SELECT
        r.[rep_id],
        r.[name],
        r.[territory],
        r.[region],
        ISNULL(s.[total_sales], 0) AS [total_sales],
        ISNULL(s.[unique_pharmacies], 0) AS [unique_pharmacies],
        ISNULL(c.[total_calls], 0) AS [total_calls],
        ISNULL(c.[completed_calls], 0) AS [completed_calls],
        ROUND(
          CAST(ISNULL(c.[completed_calls], 0) AS FLOAT) * 100.0 /
          NULLIF(c.[total_calls], 0),
          2
        ) AS [call_adherence_pct]
      FROM [dbo].[sales_reps] r
      LEFT JOIN (
        SELECT
          [rep_id],
          SUM([value_sold]) AS [total_sales],
          COUNT(DISTINCT [pharmacy_id]) AS [unique_pharmacies]
        FROM [dbo].[secondary_sales]
        GROUP BY [rep_id]
      ) s ON r.[rep_id] = s.[rep_id]
      LEFT JOIN (
        SELECT
          [rep_id],
          COUNT(*) AS [total_calls],
          SUM(CASE WHEN [actual_call_date] IS NOT NULL THEN 1 ELSE 0 END) AS [completed_calls]
        FROM [dbo].[call_planning]
        GROUP BY [rep_id]
      ) c ON r.[rep_id] = c.[rep_id]
      ORDER BY r.[name]
    `);
    res.json({ success: true, count: data.length, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/product-trends', async (req, res) => {
  try {
    const limit = intParam(req.query.limit, 200, 1, 1000);
    const startDate = dateParam(req.query.start_date);
    const endDate = dateParam(req.query.end_date);
    const months = intParam(req.query.months, 12, 1, 24);

    const params = { limit };
    const clauses = [];
    addFilter(clauses, params, 'region', 'm.region = @region', strParam(req.query.region));
    addFilter(clauses, params, 'sku', 'p.sku = @sku', strParam(req.query.sku));

    let dateFilter = '';
    if (startDate || endDate) {
      const effectiveStart = startDate || '1900-01-01';
      const effectiveEnd = endDate || '2099-12-31';
      dateFilter = `AND ss.sale_date >= @start_date AND ss.sale_date <= @end_date`;
      params.start_date = effectiveStart;
      params.end_date = effectiveEnd;
    } else {
      params.months = months;
      dateFilter = `AND ss.sale_date > DATEADD(MONTH, -@months, a.d)`;
    }

    const data = await query(`
      WITH as_of AS (
        SELECT CAST(MAX(sale_date) AS DATE) AS d FROM dbo.secondary_sales
      ),
      monthly AS (
        SELECT
          ss.product_id,
          ss.region,
          DATEFROMPARTS(YEAR(ss.sale_date), MONTH(ss.sale_date), 1) AS month,
          SUM(ss.quantity_sold) AS qty_sold,
          SUM(ss.value_sold) AS value_sold,
          COUNT(DISTINCT ss.pharmacy_id) AS pharmacy_count,
          COUNT(DISTINCT ss.rep_id) AS rep_count
        FROM dbo.secondary_sales ss
        CROSS JOIN as_of a
        WHERE 1=1 ${dateFilter}
        GROUP BY ss.product_id, ss.region, DATEFROMPARTS(YEAR(ss.sale_date), MONTH(ss.sale_date), 1)
      )
      SELECT TOP (@limit)
        p.product_id,
        p.sku,
        p.brand,
        p.therapy_area,
        m.region,
        m.month,
        m.qty_sold,
        m.value_sold,
        m.pharmacy_count,
        m.rep_count
      FROM monthly m
      JOIN dbo.products p ON p.product_id = m.product_id
      ${whereSql(clauses)}
      ORDER BY m.month DESC, p.sku, m.region
    `, params);
    const optimized = optimizeResponse(data, 'financial');
    res.json({ success: true, count: optimized.length, data: optimized });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/call-effectiveness', async (req, res) => {
  try {
    const months = intParam(req.query.months, 12, 1, 24);
    const limit = intParam(req.query.limit, 200, 1, 1000);
    const params = { months, limit };
    const clauses = [];
    addFilter(clauses, params, 'region', 'cs.region = @region', strParam(req.query.region));
    addFilter(clauses, params, 'tier', 'cs.tier = @tier', strParam(req.query.tier));

    // Call stats from calls+doctors only. Post-call sales use same calendar
    // month as the visit (not a 30-day range join against 329k sales rows).
    const data = await query(`
      WITH as_of AS (
        SELECT CAST(MAX(planned_date) AS DATE) AS d FROM dbo.call_planning
      ),
      call_stats AS (
        SELECT
          d.tier,
          d.region,
          d.market,
          DATEFROMPARTS(YEAR(cp.planned_date), MONTH(cp.planned_date), 1) AS month,
          COUNT(*) AS total_calls,
          SUM(CASE WHEN cp.actual_call_date IS NOT NULL THEN 1 ELSE 0 END) AS completed_calls,
          AVG(CAST(cp.feedback_score AS FLOAT)) AS avg_feedback
        FROM dbo.call_planning cp
        JOIN dbo.doctors d ON cp.doctor_id = d.doctor_id
        CROSS JOIN as_of a
        WHERE cp.planned_date > DATEADD(MONTH, -@months, a.d)
        GROUP BY d.tier, d.region, d.market, DATEFROMPARTS(YEAR(cp.planned_date), MONTH(cp.planned_date), 1)
      ),
      sales_m AS (
        SELECT
          ss.rep_id,
          ss.product_id,
          DATEFROMPARTS(YEAR(ss.sale_date), MONTH(ss.sale_date), 1) AS month,
          SUM(ss.value_sold) AS value_sold,
          COUNT(*) AS sales_count
        FROM dbo.secondary_sales ss
        CROSS JOIN as_of a
        WHERE ss.sale_date > DATEADD(MONTH, -@months, a.d)
        GROUP BY ss.rep_id, ss.product_id, DATEFROMPARTS(YEAR(ss.sale_date), MONTH(ss.sale_date), 1)
      ),
      post_sales AS (
        SELECT
          d.tier,
          d.region,
          d.market,
          DATEFROMPARTS(YEAR(cp.planned_date), MONTH(cp.planned_date), 1) AS month,
          SUM(s.value_sold) AS sales_value_post_call,
          SUM(s.sales_count) AS sales_count
        FROM dbo.call_planning cp
        JOIN dbo.doctors d ON cp.doctor_id = d.doctor_id
        JOIN sales_m s
          ON s.rep_id = cp.rep_id
          AND s.product_id = cp.product_id
          AND s.month = DATEFROMPARTS(YEAR(cp.actual_call_date), MONTH(cp.actual_call_date), 1)
        CROSS JOIN as_of a
        WHERE cp.actual_call_date IS NOT NULL
          AND cp.planned_date > DATEADD(MONTH, -@months, a.d)
        GROUP BY d.tier, d.region, d.market, DATEFROMPARTS(YEAR(cp.planned_date), MONTH(cp.planned_date), 1)
      )
      SELECT TOP (@limit)
        cs.tier,
        cs.region,
        cs.market,
        cs.month,
        cs.total_calls,
        cs.completed_calls,
        ROUND(
          CAST(cs.completed_calls AS FLOAT) * 100.0 / NULLIF(cs.total_calls, 0),
          2
        ) AS adherence_pct,
        cs.avg_feedback,
        ISNULL(ps.sales_value_post_call, 0) AS sales_value_post_call,
        ISNULL(ps.sales_count, 0) AS sales_count
      FROM call_stats cs
      LEFT JOIN post_sales ps
        ON cs.tier = ps.tier
        AND cs.region = ps.region
        AND cs.market = ps.market
        AND cs.month = ps.month
      ${whereSql(clauses)}
      ORDER BY cs.month DESC, cs.region, cs.tier
    `, params);
    const optimized = optimizeResponse(data, 'callData');
    res.json({ success: true, count: optimized.length, data: optimized });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/inactive-doctors', async (req, res) => {
  try {
    const days = Math.max(parseInt(req.query.days) || 30, 0);
    const data = await query(`
      WITH as_of AS (
        SELECT CAST(MAX(sale_date) AS DATE) AS d FROM dbo.secondary_sales
      )
      SELECT
        d.doctor_id,
        d.doctor_name,
        d.specialty,
        d.tier,
        d.region,
        d.market,
        MAX(cp.actual_call_date) AS last_call_date,
        DATEDIFF(DAY, MAX(cp.actual_call_date), a.d) AS days_since_last_call,
        COUNT(cp.call_id) AS total_calls_made
      FROM dbo.doctors d
      CROSS JOIN as_of a




      
      LEFT JOIN dbo.call_planning cp
        ON d.doctor_id = cp.doctor_id AND cp.actual_call_date IS NOT NULL
      WHERE d.status = 'active'
      GROUP BY d.doctor_id, d.doctor_name, d.specialty, d.tier, d.region, d.market, a.d
      HAVING MAX(cp.actual_call_date) IS NULL
          OR DATEDIFF(DAY, MAX(cp.actual_call_date), a.d) >= @days
      ORDER BY days_since_last_call DESC
    `, { days });
    res.json({ success: true, count: data.length, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/at-risk-territories', async (req, res) => {
  try {
    // Anchor to the last sale date in the seed, not GETDATE(). The view
    // looks at the last 90 days from today, so 2023–2025 data never matches.
    const data = await query(`
      WITH as_of AS (
        SELECT CAST(MAX(sale_date) AS DATE) AS d FROM dbo.secondary_sales
      ),
      sales AS (
        SELECT
          ss.rep_id,
          SUM(CASE WHEN ss.sale_date > DATEADD(YEAR, -1, a.d) AND ss.sale_date <= a.d THEN ss.value_sold ELSE 0 END) AS recent,
          SUM(CASE WHEN ss.sale_date > DATEADD(YEAR, -2, a.d) AND ss.sale_date <= DATEADD(YEAR, -1, a.d) THEN ss.value_sold ELSE 0 END) AS prior
        FROM dbo.secondary_sales ss
        CROSS JOIN as_of a
        WHERE ss.sale_date > DATEADD(YEAR, -2, a.d)
        GROUP BY ss.rep_id
      ),
      calls AS (
        SELECT
          cp.rep_id,
          COUNT(*) AS planned,
          SUM(CASE WHEN cp.actual_call_date IS NOT NULL THEN 1 ELSE 0 END) AS done
        FROM dbo.call_planning cp
        CROSS JOIN as_of a
        WHERE cp.planned_date > DATEADD(DAY, -90, a.d) AND cp.planned_date <= a.d
        GROUP BY cp.rep_id
      )
      SELECT
        r.rep_id,
        r.name,
        r.territory,
        r.region,
        ROUND((s.recent - s.prior) * 100.0 / NULLIF(s.prior, 0), 2) AS sales_trend_pct,
        ROUND(CAST(c.done AS FLOAT) * 100.0 / NULLIF(c.planned, 0), 2) AS call_adherence_pct
      FROM dbo.sales_reps r
      LEFT JOIN sales s ON r.rep_id = s.rep_id
      LEFT JOIN calls c ON r.rep_id = c.rep_id
      WHERE ROUND((s.recent - s.prior) * 100.0 / NULLIF(s.prior, 0), 2) < -5
         OR ROUND(CAST(c.done AS FLOAT) * 100.0 / NULLIF(c.planned, 0), 2) < 70
      ORDER BY sales_trend_pct ASC
    `);
    res.json({ success: true, count: data.length, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/territory-coverage', async (req, res) => {
  try {
    // Aggregate doctors by territory and calls by rep. The view joins
    // every doctor to every rep (ON r.rep_id IS NOT NULL) then to calls.
    const data = await query(`
      SELECT
        r.[rep_id],
        r.[name],
        r.[territory],
        r.[region],
        ISNULL(d.[total_doctors], 0) AS [total_doctors],
        ISNULL(d.[tier_a_count], 0) AS [tier_a_count],
        ISNULL(d.[tier_b_count], 0) AS [tier_b_count],
        ISNULL(d.[tier_c_count], 0) AS [tier_c_count],
        ISNULL(c.[total_calls], 0) AS [total_calls],
        ISNULL(c.[completed_calls], 0) AS [completed_calls],
        ROUND(
          CAST(ISNULL(c.[completed_calls], 0) AS FLOAT) * 100.0 /
          NULLIF(c.[total_calls], 0),
          2
        ) AS [coverage_pct]
      FROM [dbo].[sales_reps] r
      LEFT JOIN (
        SELECT
          [territory],
          [region],
          COUNT(*) AS [total_doctors],
          SUM(CASE WHEN [tier] = 'A' THEN 1 ELSE 0 END) AS [tier_a_count],
          SUM(CASE WHEN [tier] = 'B' THEN 1 ELSE 0 END) AS [tier_b_count],
          SUM(CASE WHEN [tier] = 'C' THEN 1 ELSE 0 END) AS [tier_c_count]
        FROM [dbo].[doctors]
        GROUP BY [territory], [region]
      ) d ON r.[territory] = d.[territory] AND r.[region] = d.[region]
      LEFT JOIN (
        SELECT
          [rep_id],
          COUNT(*) AS [total_calls],
          SUM(CASE WHEN [actual_call_date] IS NOT NULL THEN 1 ELSE 0 END) AS [completed_calls]
        FROM [dbo].[call_planning]
        GROUP BY [rep_id]
      ) c ON r.[rep_id] = c.[rep_id]
      ORDER BY [coverage_pct] DESC
    `);
    res.json({ success: true, count: data.length, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/insights/forecast', async (req, res) => {
  try {
    const startDate = dateParam(req.query.start_date);
    const endDate = dateParam(req.query.end_date);
    const data = await getForecast(query, startDate, endDate);
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/insights/forecast/product', async (req, res) => {
  try {
    const data = await getProductForecast(query);
    res.json({ success: true, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/insights/actions', async (req, res) => {
  try {
    const data = await getActions(query);
    res.json({ success: true, count: data.actions.length, data });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/insights', async (req, res) => {
  try {
    const [forecast, actions] = await Promise.all([getForecast(query), getActions(query)]);
    res.json({
      success: true,
      data: {
        as_of: forecast.as_of,
        summary: `${forecast.summary} ${actions.summary}`,
        forecast,
        actions: actions.actions,
        chart: forecast.chart
      }
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get('/api/stats', async (req, res) => {
  try {
    const stats = await query(`
      SELECT
        (SELECT COUNT(*) FROM dbo.doctors) as total_doctors,
        (SELECT COUNT(*) FROM dbo.sales_reps) as total_reps,
        (SELECT COUNT(*) FROM dbo.products) as total_products,
        (SELECT COUNT(*) FROM dbo.pharmacies) as total_pharmacies,
        (SELECT COUNT(*) FROM dbo.call_planning) as total_calls,
        (SELECT COUNT(*) FROM dbo.secondary_sales) as total_sales,
        (SELECT ISNULL(SUM(value_sold), 0) FROM dbo.secondary_sales) as total_sales_value
    `);
    res.json({ success: true, data: stats[0] });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ============= MANUFACTURING ENDPOINTS =============

// Dimension endpoints
app.get('/api/mfg/plants', mfgRoutes.getPlants);
app.get('/api/mfg/production-lines', mfgRoutes.getProductionLines);
app.get('/api/mfg/machines', mfgRoutes.getMachines);
app.get('/api/mfg/products', mfgRoutes.getProducts);

// Fact table endpoints
app.get('/api/mfg/production-runs', mfgRoutes.getProductionRuns);
app.get('/api/mfg/downtime-events', mfgRoutes.getDowntimeEvents);
app.get('/api/mfg/quality-tests', mfgRoutes.getQualityTests);
app.get('/api/mfg/maintenance-records', mfgRoutes.getMaintenanceRecords);
app.get('/api/mfg/inventory', mfgRoutes.getInventory);
app.get('/api/mfg/costs', mfgRoutes.getCostRecords);

// KPI endpoints
app.get('/api/mfg/oee-dashboard', mfgRoutes.getOEEDashboard);
app.get('/api/mfg/downtime-analysis', mfgRoutes.getDowntimeAnalysis);
app.get('/api/mfg/downtime-summary', mfgRoutes.getDowntimeSummary);
app.get('/api/mfg/metric-summary', mfgRoutes.getMetricSummary);
app.get('/api/mfg/quality-trends', mfgRoutes.getQualityTrends);

// Summary endpoints
app.get('/api/mfg/production-summary', mfgRoutes.getProductionSummary);
app.get('/api/mfg/cost-summary', mfgRoutes.getCostSummary);
app.get('/api/mfg/inventory-summary', mfgRoutes.getInventorySummary);
app.get('/api/mfg/maintenance-summary', mfgRoutes.getMaintenanceSummary);

// ============= APEX GROUP ENDPOINTS =============

app.get('/api/apex/executive-scorecard', apexRoutes.getExecutiveScorecard);
app.get('/api/apex/performance-drivers', apexRoutes.getPerformanceDrivers);
app.get('/api/apex/customer-risk', apexRoutes.getCustomerRisk);
app.get('/api/apex/financial-forecast', apexRoutes.getFinancialForecast);
app.get('/api/apex/workforce-risk', apexRoutes.getWorkforceRisk);
app.get('/api/apex/control-risk', apexRoutes.getControlRisk);
app.get('/api/apex/recommendations', apexRoutes.getRecommendations);
app.get('/api/apex/scenario-simulation', apexRoutes.getScenarioSimulation);
app.get('/api/apex/finance/gl', apexRoutes.getGeneralLedger);
app.get('/api/apex/finance/receivables', apexRoutes.getReceivables);
app.get('/api/apex/hr/workforce', apexRoutes.getWorkforce);
app.get('/api/apex/audit/exceptions', apexRoutes.getAuditExceptions);
app.get('/api/apex/tables', apexTableRoutes.listTables);
for (const tableKey of Object.keys(apexTableRoutes.TABLES)) {
  app.get('/api/apex/tables/' + tableKey, apexTableRoutes.handler(tableKey));
}

// ============= PHARMA ENDPOINTS =============

app.get('/api/pharma/scorecard', pharmaAnalyses.route('scorecard'));
app.get('/api/pharma/achievement', pharmaAnalyses.route('achievement'));
app.get('/api/pharma/growth', pharmaAnalyses.route('growth'));
app.get('/api/pharma/call-activity', pharmaAnalyses.route('callActivity'));
app.get('/api/pharma/stock-expiry', pharmaAnalyses.route('stockExpiry'));
app.get('/api/pharma/stock-cover', pharmaAnalyses.route('stockCover'));
app.get('/api/pharma/workforce', pharmaAnalyses.route('workforce'));
app.get('/api/pharma/tables', pharmaTableRoutes.listTables);
for (const tableKey of Object.keys(pharmaTableRoutes.TABLES)) {
  app.get('/api/pharma/tables/' + tableKey, pharmaTableRoutes.handler(tableKey));
}

app.get('/api/pharma/reports/generate', pharmaReportRoutes.generateReport);
app.post('/api/pharma/reports/generate-query', pharmaReportRoutes.generateReportQuery);
app.get('/api/pharma/reports/generate-query', pharmaReportRoutes.generateReportQuery);

app.get('/api/apex/reports/generate', apexReportRoutes.generateReport);
app.post('/api/apex/reports/generate-query', apexReportRoutes.generateReportQuery);
app.get('/api/apex/reports/generate-query', apexReportRoutes.generateReportQuery);

// Report generation
app.get('/api/mfg/reports/generate', mfgReportRoutes.generateReport);
// Query-based report generation (format: pptx, pdf or csv)
app.post('/api/mfg/reports/generate-query', mfgReportRoutes.generateReportQuery);
app.get('/api/mfg/reports/generate-query', mfgReportRoutes.generateReportQuery);

// Sales reports
app.get('/api/sales/reports/generate', salesReportRoutes.generateReport);

// Download report file
app.get('/api/sales/reports/download/:filename', (req, res) => {
  try {
    const filename = req.params.filename;

    // Security: validate filename format to prevent directory traversal
    if (!/^[a-z-]+_\d+\.(pptx|pdf|csv)$/.test(filename)) {
      return res.status(400).json({ success: false, error: 'Invalid filename format' });
    }

    const filepath = path.join(reportsDir, filename);

    // Check if file exists
    if (!fs.existsSync(filepath)) {
      return res.status(404).json({ success: false, error: 'Report file not found' });
    }

    res.download(filepath, filename);
  } catch (err) {
    console.error('Download error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Public download endpoint for manufacturing and Apex reports (no API key required)
app.get('/reports/download/:filename', (req, res) => {
  try {
    const filename = req.params.filename;

    // Security: validate filename format to prevent directory traversal
    if (!/^(mfg|apex|pharma)-[a-z0-9-]+_\d+\.(pptx|pdf|csv)$/.test(filename)) {
      return res.status(400).json({ success: false, error: 'Invalid filename format' });
    }

    const filepath = path.join(reportsDir, filename);

    // Check if file exists
    if (!fs.existsSync(filepath)) {
      return res.status(404).json({ success: false, error: 'Report file not found' });
    }

    res.download(filepath, filename);
  } catch (err) {
    console.error('Download error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Public chart images, so they can be shown in chat (no API key required)
app.get('/charts/:filename', (req, res) => {
  const { filename } = req.params;
  if (!/^chart-[a-f0-9]{16}\.png$/.test(filename)) {
    return res.status(400).json({ success: false, error: 'Invalid filename format' });
  }
  const filepath = path.join(reportsDir, filename);
  if (!fs.existsSync(filepath)) {
    return res.status(404).json({ success: false, error: 'Chart not found' });
  }
  res.sendFile(filepath);
});

app.use((req, res) => {
  res.status(404).json({ success: false, error: 'Endpoint not found' });
});

app.listen(PORT, () => {
  console.log(`\n✓ Sales Agent API running on http://localhost:${PORT}`);
  console.log(`✓ Health check: http://localhost:${PORT}/health`);
  if (SWAGGER_ENABLED) {
    console.log(`✓ Swagger UI:   http://localhost:${PORT}${SWAGGER_ROUTE}`);
    console.log(`✓ Swagger JSON: http://localhost:${PORT}${SWAGGER_JSON_ROUTE}`);
  }
  console.log(`✓ Database: ${process.env.DB_HOST}:${process.env.DB_PORT}\n`);
  getPool().catch((err) => console.error('DB warmup failed:', err.message));
});
