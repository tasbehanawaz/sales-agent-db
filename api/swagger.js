const swaggerJSDoc = require('swagger-jsdoc');

const PORT = process.env.API_PORT || 3000;
const HOST = process.env.API_HOST || 'localhost';
const SERVER_URL = process.env.SWAGGER_SERVER_URL || `http://${HOST}:${PORT}`;

const successEnvelope = (dataSchema, withCount = true) => {
  const props = { success: { type: 'boolean', example: true } };
  if (withCount) props.count = { type: 'integer', example: 1 };
  props.data = dataSchema;
  return { type: 'object', properties: props };
};

const errorEnvelope = {
  type: 'object',
  properties: {
    success: { type: 'boolean', example: false },
    error: { type: 'string' },
  },
};

const commonListPath = (summary, description, tag, extraParams = []) => ({
  tags: [tag],
  summary,
  description,
  parameters: [
    { in: 'query', name: 'limit', schema: { type: 'integer', minimum: 1, maximum: 1000, default: 100 } },
    ...extraParams,
  ],
  responses: {
    200: {
      description: 'Success',
      content: {
        'application/json': {
          schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }),
        },
      },
    },
    401: { $ref: '#/components/responses/Unauthorized' },
    500: { $ref: '#/components/responses/ServerError' },
  },
});

const dateRangeParams = [
  { in: 'query', name: 'from', schema: { type: 'string', format: 'date' }, description: 'Start date (YYYY-MM-DD)' },
  { in: 'query', name: 'to', schema: { type: 'string', format: 'date' }, description: 'End date (YYYY-MM-DD)' },
];

const spec = {
  openapi: '3.0.3',
  info: {
    title: 'Sales & Manufacturing Agent API',
    version: '1.0.0',
    description:
      'REST API for the Sales Agent, Manufacturing Agent, and Apex Group databases. All `/api/*` endpoints require an `x-api-key` header. All amounts are in Pakistani rupees (PKR).',
    contact: { name: 'Sales Agent API' },
    license: { name: 'MIT' },
  },
  servers: [{ url: SERVER_URL, description: 'Configured server' }],
  tags: [
    { name: 'Health', description: 'Service health' },
    { name: 'Sales - Core', description: 'Core sales entities' },
    { name: 'Sales - Analytics', description: 'Aggregated sales analytics' },
    { name: 'Sales - Insights', description: 'Forecasts and recommended actions' },
    { name: 'Sales - Reports', description: 'PPTX, PDF and CSV report generation and downloads' },
    { name: 'Manufacturing - Dimensions', description: 'Plants, lines, machines, products' },
    { name: 'Manufacturing - Facts', description: 'Production, downtime, quality, maintenance, inventory, cost' },
    { name: 'Manufacturing - KPIs', description: 'OEE, downtime analysis, quality trends' },
    { name: 'Manufacturing - Reports', description: 'PPTX/PDF report generation and downloads' },
    { name: 'Apex Group', description: 'Apex Group scorecards, predictions, and one list endpoint per database table' },
    { name: 'Pharma', description: 'Pharma invoices, field force achievement, doctors, calls, employees and stock: prepared analyses and one list endpoint per table' },
    { name: 'Pharma - Reports', description: 'Pharma PPTX, PDF and CSV reports and full-table CSV exports' },
    { name: 'MCP', description: 'The endpoints above as Model Context Protocol tools' },
  ],
  components: {
    securitySchemes: {
      ApiKeyAuth: {
        type: 'apiKey',
        in: 'header',
        name: 'x-api-key',
        description: 'API key from the `API_KEY` env variable',
      },
    },
    responses: {
      Unauthorized: {
        description: 'Missing or invalid API key',
        content: { 'application/json': { schema: errorEnvelope } },
      },
      BadRequest: {
        description: 'Invalid request parameters',
        content: { 'application/json': { schema: errorEnvelope } },
      },
      NotFound: {
        description: 'Resource not found',
        content: { 'application/json': { schema: errorEnvelope } },
      },
      ServerError: {
        description: 'Server error',
        content: { 'application/json': { schema: errorEnvelope } },
      },
    },
    schemas: {
      ErrorEnvelope: errorEnvelope,
      HealthResponse: {
        type: 'object',
        properties: {
          status: { type: 'string', example: 'ok' },
          timestamp: { type: 'string', format: 'date-time' },
        },
      },
      ReportGenerateResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          report_type: { type: 'string' },
          format: { type: 'string', enum: ['pptx', 'pdf'], description: 'Output format of the report' },
          filename: { type: 'string' },
          download_url: { type: 'string', format: 'uri' },
          message: { type: 'string' },
        },
      },
      QueryReportResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          query: { type: 'string', description: 'User query that was processed' },
          title: { type: 'string', description: 'Report title derived from the query' },
          report_type: { type: 'string', example: 'query-driven', description: 'Always query-driven for this endpoint' },
          inferred_report_type: { type: 'string', description: 'Same as report_type (query-driven)' },
          topics: { type: 'array', items: { type: 'string' }, description: 'DB topics used to build the report' },
          matched_template: { type: 'string', description: 'Closest legacy template name (for reference only)' },
          format: { type: 'string', enum: ['pptx', 'pdf'], description: 'Output format of the report' },
          filename: { type: 'string' },
          download_url: { type: 'string', format: 'uri' },
          message: { type: 'string' },
        },
      },
    },
  },
  security: [{ ApiKeyAuth: [] }],
  paths: {
    '/health': {
      get: {
        tags: ['Health'],
        summary: 'Health check',
        security: [],
        responses: {
          200: {
            description: 'Service is up',
            content: { 'application/json': { schema: { $ref: '#/components/schemas/HealthResponse' } } },
          },
        },
      },
    },
    '/api/doctors': { get: commonListPath('List doctors', 'Return doctors (up to `limit`).', 'Sales - Core') },
    '/api/doctors/{id}': {
      get: {
        tags: ['Sales - Core'],
        summary: 'Get doctor by id',
        parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
        responses: {
          200: {
            description: 'Success',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    data: { type: 'object', additionalProperties: true, nullable: true },
                  },
                },
              },
            },
          },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/sales-reps': { get: commonListPath('List sales reps', 'Return sales reps.', 'Sales - Core') },
    '/api/products': {
      get: {
        tags: ['Sales - Core'],
        summary: 'List products',
        responses: {
          200: {
            description: 'Success',
            content: {
              'application/json': {
                schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }),
              },
            },
          },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/pharmacies': { get: commonListPath('List pharmacies', 'Return pharmacies.', 'Sales - Core') },
    '/api/call-planning': {
      get: commonListPath('List call planning entries', 'Filterable planned/actual calls, each with doctor_name, rep_name, sku and brand.', 'Sales - Core', [
        { in: 'query', name: 'region', schema: { type: 'string' } },
        { in: 'query', name: 'rep_id', schema: { type: 'string' } },
        ...dateRangeParams,
      ]),
    },
    '/api/secondary-sales': {
      get: commonListPath('List secondary sales', 'Filterable secondary sales rows, each with pharmacy_name, rep_name, sku and brand. value_sold is in PKR.', 'Sales - Core', [
        { in: 'query', name: 'sku', schema: { type: 'string' } },
        { in: 'query', name: 'region', schema: { type: 'string' } },
        ...dateRangeParams,
      ]),
    },
    '/api/rep-performance': {
      get: {
        tags: ['Sales - Analytics'],
        summary: 'Rep performance summary',
        description: 'Sales totals, unique pharmacies, calls and adherence per rep.',
        responses: {
          200: {
            description: 'Success',
            content: {
              'application/json': {
                schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }),
              },
            },
          },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/product-trends': {
      get: {
        tags: ['Sales - Analytics'],
        summary: 'Product monthly trends',
        parameters: [
          { in: 'query', name: 'start_date', schema: { type: 'string', format: 'date' }, description: 'Start date (YYYY-MM-DD)' },
          { in: 'query', name: 'end_date', schema: { type: 'string', format: 'date' }, description: 'End date (YYYY-MM-DD)' },
          { in: 'query', name: 'months', schema: { type: 'integer', minimum: 1, maximum: 24, default: 12 }, description: 'Fallback if start_date/end_date not provided' },
          { in: 'query', name: 'limit', schema: { type: 'integer', minimum: 1, maximum: 1000, default: 200 } },
          { in: 'query', name: 'region', schema: { type: 'string' } },
          { in: 'query', name: 'sku', schema: { type: 'string' } },
        ],
        responses: {
          200: {
            description: 'Success',
            content: {
              'application/json': {
                schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }),
              },
            },
          },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/call-effectiveness': {
      get: {
        tags: ['Sales - Analytics'],
        summary: 'Call effectiveness by tier/region/market',
        parameters: [
          { in: 'query', name: 'months', schema: { type: 'integer', minimum: 1, maximum: 24, default: 12 } },
          { in: 'query', name: 'limit', schema: { type: 'integer', minimum: 1, maximum: 1000, default: 200 } },
          { in: 'query', name: 'region', schema: { type: 'string' } },
          { in: 'query', name: 'tier', schema: { type: 'string' } },
        ],
        responses: {
          200: {
            description: 'Success',
            content: {
              'application/json': {
                schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }),
              },
            },
          },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/inactive-doctors': {
      get: {
        tags: ['Sales - Analytics'],
        summary: 'Doctors inactive beyond N days',
        parameters: [{ in: 'query', name: 'days', schema: { type: 'integer', minimum: 0, default: 30 } }],
        responses: {
          200: {
            description: 'Success',
            content: {
              'application/json': {
                schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }),
              },
            },
          },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/at-risk-territories': {
      get: {
        tags: ['Sales - Analytics'],
        summary: 'Territories at risk (sales/adherence)',
        responses: {
          200: {
            description: 'Success',
            content: {
              'application/json': {
                schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }),
              },
            },
          },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/territory-coverage': {
      get: {
        tags: ['Sales - Analytics'],
        summary: 'Territory coverage by rep',
        responses: {
          200: {
            description: 'Success',
            content: {
              'application/json': {
                schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }),
              },
            },
          },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/insights/forecast': {
      get: {
        tags: ['Sales - Insights'],
        summary: 'Aggregate sales forecast',
        parameters: [
          { in: 'query', name: 'start_date', schema: { type: 'string', format: 'date' }, description: 'Start date (YYYY-MM-DD)' },
          { in: 'query', name: 'end_date', schema: { type: 'string', format: 'date' }, description: 'End date (YYYY-MM-DD)' },
        ],
        responses: {
          200: {
            description: 'Success',
            content: {
              'application/json': {
                schema: successEnvelope({ type: 'object', additionalProperties: true }, false),
              },
            },
          },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/insights/forecast/product': {
      get: {
        tags: ['Sales - Insights'],
        summary: 'Per-product sales forecast',
        responses: {
          200: {
            description: 'Success',
            content: {
              'application/json': {
                schema: successEnvelope({ type: 'object', additionalProperties: true }, false),
              },
            },
          },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/insights/actions': {
      get: {
        tags: ['Sales - Insights'],
        summary: 'Recommended next-best actions',
        responses: {
          200: {
            description: 'Success',
            content: {
              'application/json': {
                schema: successEnvelope({ type: 'object', additionalProperties: true }),
              },
            },
          },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/insights': {
      get: {
        tags: ['Sales - Insights'],
        summary: 'Combined forecast + actions summary',
        responses: {
          200: {
            description: 'Success',
            content: {
              'application/json': {
                schema: successEnvelope({ type: 'object', additionalProperties: true }, false),
              },
            },
          },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/stats': {
      get: {
        tags: ['Sales - Analytics'],
        summary: 'Row counts across core tables, plus total sales value',
        description: 'total_sales is the number of sales transactions. total_sales_value is their summed value_sold in PKR.',
        responses: {
          200: {
            description: 'Success',
            content: {
              'application/json': {
                schema: successEnvelope({ type: 'object', additionalProperties: true }, false),
              },
            },
          },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/sales/reports/generate': {
      get: {
        tags: ['Sales - Reports'],
        summary: 'Generate a sales report (PPTX, PDF or CSV) from the sales database',
        parameters: [
          {
            in: 'query',
            name: 'report_type',
            required: true,
            schema: { type: 'string', enum: ['sales-overview', 'doctor-distribution', 'pharmacy-network', 'full-report'] },
          },
          { in: 'query', name: 'format', schema: { type: 'string', enum: ['pptx', 'pdf', 'csv'], default: 'pptx' } },
          ...dateRangeParams,
          { in: 'query', name: 'region', schema: { type: 'string', enum: ['Central', 'East', 'North', 'South', 'West'] } },
        ],
        responses: {
          200: {
            description: 'Report generated',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ReportGenerateResponse' } },
            },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/sales/reports/download/{filename}': {
      get: {
        tags: ['Sales - Reports'],
        summary: 'Download a generated sales report',
        parameters: [
          {
            in: 'path',
            name: 'filename',
            required: true,
            schema: { type: 'string', pattern: '^[a-z-]+_\\d+\\.(pptx|pdf|csv)$' },
          },
        ],
        responses: {
          200: {
            description: 'PPTX, PDF or CSV file download',
            content: {
              'application/vnd.openxmlformats-officedocument.presentationml.presentation': {
                schema: { type: 'string', format: 'binary' },
              },
              'application/pdf': { schema: { type: 'string', format: 'binary' } },
              'text/csv': { schema: { type: 'string', format: 'binary' } },
            },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          404: { $ref: '#/components/responses/NotFound' },
        },
      },
    },
    '/reports/download/{filename}': {
      get: {
        tags: ['Manufacturing - Reports'],
        summary: 'Download a generated manufacturing or Apex report (PPTX, PDF or CSV, no auth)',
        security: [],
        parameters: [
          {
            in: 'path',
            name: 'filename',
            required: true,
            schema: { type: 'string', pattern: '^(mfg|apex)-[a-z0-9-]+_\\d+\\.(pptx|pdf|csv)$' },
            description: 'Generated report filename ({mfg|apex}-{type}_{timestamp}.pptx, .pdf or .csv)',
          },
        ],
        responses: {
          200: {
            description: 'Report file download (PPTX, PDF or CSV)',
            content: {
              'application/vnd.openxmlformats-officedocument.presentationml.presentation': {
                schema: { type: 'string', format: 'binary' },
              },
              'application/pdf': {
                schema: { type: 'string', format: 'binary' },
              },
              'text/csv': { schema: { type: 'string', format: 'binary' } },
            },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          404: { $ref: '#/components/responses/NotFound' },
        },
      },
    },
    '/api/mfg/plants': {
      get: {
        tags: ['Manufacturing - Dimensions'],
        summary: 'List plants',
        parameters: [
          { in: 'query', name: 'limit', schema: { type: 'integer', minimum: 1, maximum: 1000, default: 100 } },
          { in: 'query', name: 'region', schema: { type: 'string' } },
        ],
        responses: {
          200: {
            description: 'Success',
            content: {
              'application/json': {
                schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }),
              },
            },
          },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/mfg/production-lines': {
      get: {
        tags: ['Manufacturing - Dimensions'],
        summary: 'List production lines',
        parameters: [{ in: 'query', name: 'plant_id', schema: { type: 'string', format: 'uuid' } }],
        responses: {
          200: {
            description: 'Success',
            content: {
              'application/json': {
                schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }),
              },
            },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/mfg/machines': {
      get: {
        tags: ['Manufacturing - Dimensions'],
        summary: 'List machines',
        parameters: [
          { in: 'query', name: 'line_id', schema: { type: 'string', format: 'uuid' } },
          { in: 'query', name: 'criticality', schema: { type: 'string' } },
        ],
        responses: {
          200: {
            description: 'Success',
            content: {
              'application/json': {
                schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }),
              },
            },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/mfg/products': {
      get: {
        tags: ['Manufacturing - Dimensions'],
        summary: 'List manufacturing products',
        parameters: [
          { in: 'query', name: 'limit', schema: { type: 'integer', minimum: 1, maximum: 1000, default: 100 } },
          { in: 'query', name: 'category', schema: { type: 'string' } },
        ],
        responses: {
          200: {
            description: 'Success',
            content: {
              'application/json': {
                schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }),
              },
            },
          },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/mfg/production-runs': {
      get: commonListPath('List production runs', '', 'Manufacturing - Facts', [
        { in: 'query', name: 'plant_id', schema: { type: 'string', format: 'uuid' } },
        { in: 'query', name: 'line_id', schema: { type: 'string', format: 'uuid' } },
        { in: 'query', name: 'product_id', schema: { type: 'string', format: 'uuid' } },
        { in: 'query', name: 'shift', schema: { type: 'string' } },
        ...dateRangeParams,
      ]),
    },
    '/api/mfg/downtime-events': {
      get: commonListPath('List downtime events', '', 'Manufacturing - Facts', [
        { in: 'query', name: 'plant_id', schema: { type: 'string', format: 'uuid' } },
        { in: 'query', name: 'line_id', schema: { type: 'string', format: 'uuid' } },
        { in: 'query', name: 'category', schema: { type: 'string' } },
        ...dateRangeParams,
      ]),
    },
    '/api/mfg/quality-tests': {
      get: commonListPath('List quality tests', '', 'Manufacturing - Facts', [
        { in: 'query', name: 'plant_id', schema: { type: 'string', format: 'uuid' }, description: 'Filter by plant (NEW)' },
        { in: 'query', name: 'line_id', schema: { type: 'string', format: 'uuid' } },
        { in: 'query', name: 'product_id', schema: { type: 'string', format: 'uuid' } },
        ...dateRangeParams,
      ]),
    },
    '/api/mfg/maintenance-records': {
      get: commonListPath('List maintenance records', '', 'Manufacturing - Facts', [
        { in: 'query', name: 'plant_id', schema: { type: 'string', format: 'uuid' }, description: 'Filter by plant (NEW)' },
        { in: 'query', name: 'line_id', schema: { type: 'string', format: 'uuid' }, description: 'Filter by production line (NEW)' },
        { in: 'query', name: 'asset_id', schema: { type: 'string', format: 'uuid' } },
        { in: 'query', name: 'maintenance_type', schema: { type: 'string' } },
        ...dateRangeParams,
      ]),
    },
    '/api/mfg/inventory': {
      get: commonListPath('List inventory transactions', '', 'Manufacturing - Facts', [
        { in: 'query', name: 'plant_id', schema: { type: 'string', format: 'uuid' } },
        { in: 'query', name: 'material_id', schema: { type: 'string', format: 'uuid' } },
        ...dateRangeParams,
      ]),
    },
    '/api/mfg/costs': {
      get: commonListPath('List cost records', '', 'Manufacturing - Facts', [
        { in: 'query', name: 'plant_id', schema: { type: 'string', format: 'uuid' } },
        { in: 'query', name: 'line_id', schema: { type: 'string', format: 'uuid' } },
        { in: 'query', name: 'product_id', schema: { type: 'string', format: 'uuid' } },
        ...dateRangeParams,
      ]),
    },
    '/api/mfg/oee-dashboard': {
      get: {
        tags: ['Manufacturing - KPIs'],
        summary: 'OEE dashboard (availability/performance/quality)',
        parameters: [
          { in: 'query', name: 'plant_id', schema: { type: 'string', format: 'uuid' } },
          { in: 'query', name: 'line_id', schema: { type: 'string', format: 'uuid' } },
          { in: 'query', name: 'shift', schema: { type: 'string' } },
          ...dateRangeParams,
        ],
        responses: {
          200: {
            description: 'Success',
            content: {
              'application/json': {
                schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }),
              },
            },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/mfg/downtime-summary': {
      get: {
        tags: ['Manufacturing - KPIs'],
        summary: 'Downtime totals for the full date range',
        description: 'Sums every downtime event in the range. No row sample. Use group_by to match the chart: plant, failure_mode, line, or a monthly series.',
        parameters: [
          {
            in: 'query',
            name: 'group_by',
            schema: {
              type: 'string',
              enum: ['plant', 'failure_mode', 'line', 'plant_month', 'failure_mode_month'],
              default: 'plant',
            },
            description: 'How to group the totals. plant_month and failure_mode_month add a month field (YYYY-MM).',
          },
          { in: 'query', name: 'plant_id', schema: { type: 'string', format: 'uuid' }, description: 'Limit totals to one plant' },
          ...dateRangeParams,
        ],
        responses: {
          200: {
            description: 'Aggregated downtime totals',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    count: { type: 'integer', example: 11 },
                    group_by: { type: 'string', example: 'plant' },
                    data: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          label: { type: 'string', example: 'Quetta Manufacturing', description: 'Plant, failure mode, or line name' },
                          plant_name: { type: 'string', description: 'Present when group_by is line' },
                          month: { type: 'string', example: '2025-07', description: 'Present for plant_month and failure_mode_month' },
                          event_count: { type: 'integer', example: 173 },
                          duration_minutes: { type: 'integer', example: 30284 },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/mfg/metric-summary': {
      get: {
        tags: ['Manufacturing - KPIs'],
        summary: 'Full-range totals for production, quality, cost, inventory, and maintenance',
        description: 'Sums every row in the date range. No row sample. Use this for plant comparisons. Production returns average good quantity and attainment, not raw totals.',
        parameters: [
          {
            in: 'query',
            name: 'metric',
            required: true,
            schema: { type: 'string', enum: ['production', 'quality', 'cost', 'inventory', 'maintenance'] },
          },
          {
            in: 'query',
            name: 'group_by',
            schema: {
              type: 'string',
              enum: ['plant', 'line', 'product', 'month', 'type'],
              default: 'plant',
            },
            description: 'plant for every metric. line for production. product for quality. month for production, quality, cost, inventory, and maintenance. type for maintenance.',
          },
          { in: 'query', name: 'plant_id', schema: { type: 'string', format: 'uuid' } },
          ...dateRangeParams,
        ],
        responses: {
          200: {
            description: 'Aggregated metric totals',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    count: { type: 'integer', example: 11 },
                    metric: { type: 'string', example: 'production' },
                    group_by: { type: 'string', example: 'plant' },
                    data: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          label: { type: 'string', example: 'Islamabad Manufacturing' },
                          run_count: { type: 'integer' },
                          avg_good: { type: 'number', example: 14891 },
                          attainment_pct: { type: 'number', example: 94.4 },
                          rejection_pct: { type: 'number', example: 1.0 },
                          avg_unit_cost: { type: 'number' },
                          shortages: { type: 'integer' },
                          event_count: { type: 'integer' },
                          maintenance_cost: { type: 'number' },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/mfg/downtime-analysis': {
      get: {
        tags: ['Manufacturing - KPIs'],
        summary: 'Top downtime categories and modes',
        parameters: [
          { in: 'query', name: 'plant_id', schema: { type: 'string', format: 'uuid' } },
          { in: 'query', name: 'line_id', schema: { type: 'string', format: 'uuid' } },
          { in: 'query', name: 'category', schema: { type: 'string' } },
          { in: 'query', name: 'limit', schema: { type: 'integer', minimum: 1, maximum: 100, default: 20 } },
          ...dateRangeParams,
        ],
        responses: {
          200: {
            description: 'Success',
            content: {
              'application/json': {
                schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }),
              },
            },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/mfg/quality-trends': {
      get: {
        tags: ['Manufacturing - KPIs'],
        summary: 'Quality yield and rejection trends',
        parameters: [
          { in: 'query', name: 'plant_id', schema: { type: 'string', format: 'uuid' } },
          { in: 'query', name: 'product_id', schema: { type: 'string', format: 'uuid' } },
          { in: 'query', name: 'line_id', schema: { type: 'string', format: 'uuid' } },
          { in: 'query', name: 'limit', schema: { type: 'integer', minimum: 1, maximum: 1000, default: 200 } },
          ...dateRangeParams,
        ],
        responses: {
          200: {
            description: 'Success',
            content: {
              'application/json': {
                schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }),
              },
            },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/mfg/production-summary': {
      get: commonListPath('Production summary (aggregated)', 'Server-side aggregated production metrics grouped by line', 'Manufacturing - KPIs', [
        { in: 'query', name: 'plant_id', schema: { type: 'string', format: 'uuid' } },
        { in: 'query', name: 'line_id', schema: { type: 'string', format: 'uuid' } },
        ...dateRangeParams,
      ]),
    },
    '/api/mfg/cost-summary': {
      get: commonListPath('Cost summary (aggregated)', 'Server-side aggregated cost analysis grouped by line', 'Manufacturing - KPIs', [
        { in: 'query', name: 'plant_id', schema: { type: 'string', format: 'uuid' } },
        { in: 'query', name: 'line_id', schema: { type: 'string', format: 'uuid' } },
        ...dateRangeParams,
      ]),
    },
    '/api/mfg/inventory-summary': {
      get: commonListPath('Inventory summary (aggregated)', 'Server-side aggregated inventory transactions grouped by material', 'Manufacturing - KPIs', [
        { in: 'query', name: 'plant_id', schema: { type: 'string', format: 'uuid' } },
        ...dateRangeParams,
      ]),
    },
    '/api/mfg/maintenance-summary': {
      get: commonListPath('Maintenance summary (aggregated)', 'Server-side aggregated maintenance records grouped by machine', 'Manufacturing - KPIs', [
        { in: 'query', name: 'plant_id', schema: { type: 'string', format: 'uuid' } },
        { in: 'query', name: 'line_id', schema: { type: 'string', format: 'uuid' } },
        ...dateRangeParams,
      ]),
    },
    '/api/mfg/reports/generate': {
      get: {
        tags: ['Manufacturing - Reports'],
        summary: 'Generate a manufacturing report (PPTX, PDF or CSV)',
        parameters: [
          {
            in: 'query',
            name: 'report_type',
            required: true,
            schema: {
              type: 'string',
              enum: ['oee-dashboard', 'downtime-analysis', 'quality-trends', 'cost-analysis', 'executive-summary', 'full-report'],
            },
            description: 'Type of manufacturing report to generate',
          },
          {
            in: 'query',
            name: 'format',
            schema: { type: 'string', enum: ['pptx', 'pdf', 'csv'], default: 'pptx' },
            description: 'Output format: pptx (PowerPoint), pdf, or csv',
          },
          { in: 'query', name: 'plant_id', schema: { type: 'string', format: 'uuid' }, description: 'Filter by plant UUID' },
          ...dateRangeParams,
        ],
        responses: {
          200: {
            description: 'Report generated',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/ReportGenerateResponse' } },
            },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/mfg/reports/generate-query': {
      get: {
        tags: ['Manufacturing - Reports'],
        summary: 'Generate report from natural language query',
        description: 'Analyzes the query for topics (OEE, downtime, quality, products, costs, production runs, lines), fetches matching DB data, and builds a custom report — not limited to the 5 fixed templates',
        parameters: [
          {
            in: 'query',
            name: 'query',
            required: true,
            schema: { type: 'string' },
            description: 'Natural language query (e.g., "show me OEE trends", "what about downtime")',
          },
          {
            in: 'query',
            name: 'format',
            schema: { type: 'string', enum: ['pptx', 'pdf', 'csv'], default: 'pptx' },
            description: 'Output format: pptx (PowerPoint), pdf, or csv',
          },
          { in: 'query', name: 'plant_id', schema: { type: 'string', format: 'uuid' }, description: 'Filter by plant UUID' },
          ...dateRangeParams,
        ],
        responses: {
          200: {
            description: 'Report generated with inferred type',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/QueryReportResponse' } },
            },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
      post: {
        tags: ['Manufacturing - Reports'],
        summary: 'Generate report from natural language query (POST)',
        description: 'Same as GET: builds a custom DB-backed report from query topics (not limited to the 5 fixed templates)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['query'],
                properties: {
                  query: { type: 'string', description: 'Natural language query' },
                  format: { type: 'string', enum: ['pptx', 'pdf', 'csv'], default: 'pptx', description: 'Output format' },
                  plant_id: { type: 'string', format: 'uuid', description: 'Filter by plant UUID' },
                  from: { type: 'string', format: 'date', description: 'Start date (YYYY-MM-DD)' },
                  to: { type: 'string', format: 'date', description: 'End date (YYYY-MM-DD)' },
                },
              },
            },
          },
        },
        responses: {
          200: {
            description: 'Report generated with inferred type',
            content: {
              'application/json': { schema: { $ref: '#/components/schemas/QueryReportResponse' } },
            },
          },
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/apex/executive-scorecard': {
      get: {
        tags: ['Apex Group'],
        summary: 'Monthly executive scorecard',
        description: 'Revenue, EBITDA, cash, DSO, workforce, and control KPIs from serving_executive_scorecard_monthly, one row per region, business unit and month, latest month first. from and to select months. For totals over a period, use /api/apex/tables/serving-executive-scorecard-monthly with group_by and metrics.',
        parameters: [
          { in: 'query', name: 'region', schema: { type: 'string' } },
          { in: 'query', name: 'business_unit', schema: { type: 'string' } },
          { in: 'query', name: 'scope_id', schema: { type: 'string' } },
          { in: 'query', name: 'limit', schema: { type: 'integer', default: 1000, maximum: 2000 } },
          ...dateRangeParams,
        ],
        responses: {
          200: { description: 'Scorecard rows', content: { 'application/json': { schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }) } } },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/apex/performance-drivers': {
      get: {
        tags: ['Apex Group'],
        summary: 'Margin bridge and monthly performance drivers',
        description: 'Returns the full margin bridge plus latent drivers. Optional filters on drivers: org_unit_id, from, to, limit.',
        parameters: [
          { in: 'query', name: 'org_unit_id', schema: { type: 'string' } },
          { in: 'query', name: 'limit', schema: { type: 'integer', default: 500, maximum: 2000 } },
          ...dateRangeParams,
        ],
        responses: {
          200: { description: 'Bridge and drivers', content: { 'application/json': { schema: successEnvelope({ type: 'object', additionalProperties: true }) } } },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/apex/customer-risk': {
      get: {
        tags: ['Apex Group'],
        summary: 'Customer churn, renewal, and cash exposure',
        description: 'Highest revenue-at-risk customers first, each with its customer_name. Optional filters: risk_band, customer_id, customer_name, from, to, limit. from and to apply to forecast_month.',
        parameters: [
          { in: 'query', name: 'risk_band', schema: { type: 'string' } },
          { in: 'query', name: 'customer_id', schema: { type: 'string' } },
          { in: 'query', name: 'customer_name', schema: { type: 'string' } },
          { in: 'query', name: 'limit', schema: { type: 'integer', default: 100, maximum: 1000 } },
          ...dateRangeParams,
        ],
        responses: {
          200: { description: 'Customer risk rows', content: { 'application/json': { schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }) } } },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/apex/financial-forecast': {
      get: {
        tags: ['Apex Group'],
        summary: 'Revenue, EBITDA, cash, and DSO forecast',
        description: 'Optional filters: scenario_id, region, business_unit, org_unit_id, from, to, limit. from and to apply to forecast_month.',
        parameters: [
          { in: 'query', name: 'scenario_id', schema: { type: 'string' } },
          { in: 'query', name: 'region', schema: { type: 'string' } },
          { in: 'query', name: 'business_unit', schema: { type: 'string' } },
          { in: 'query', name: 'org_unit_id', schema: { type: 'string' } },
          { in: 'query', name: 'limit', schema: { type: 'integer', default: 200, maximum: 1000 } },
          ...dateRangeParams,
        ],
        responses: {
          200: { description: 'Forecast rows', content: { 'application/json': { schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }) } } },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/apex/workforce-risk': {
      get: {
        tags: ['Apex Group'],
        summary: 'Attrition and capacity risk by cohort',
        description: 'Highest attrition probability first. Optional filters: region, business_unit, risk_band, role_cohort, limit.',
        parameters: [
          { in: 'query', name: 'region', schema: { type: 'string' } },
          { in: 'query', name: 'business_unit', schema: { type: 'string' } },
          { in: 'query', name: 'risk_band', schema: { type: 'string' } },
          { in: 'query', name: 'role_cohort', schema: { type: 'string' } },
          { in: 'query', name: 'limit', schema: { type: 'integer', default: 200, maximum: 1000 } },
        ],
        responses: {
          200: { description: 'Workforce risk rows', content: { 'application/json': { schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }) } } },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/apex/control-risk': {
      get: {
        tags: ['Apex Group'],
        summary: 'Control-exception risk by process and entity',
        description: 'Ordered by expected monetary exposure. Optional filters: region, process, risk_band, limit.',
        parameters: [
          { in: 'query', name: 'region', schema: { type: 'string' } },
          { in: 'query', name: 'process', schema: { type: 'string' } },
          { in: 'query', name: 'risk_band', schema: { type: 'string' } },
          { in: 'query', name: 'limit', schema: { type: 'integer', default: 320, maximum: 1000 } },
        ],
        responses: {
          200: { description: 'Control risk rows', content: { 'application/json': { schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }) } } },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/apex/recommendations': {
      get: {
        tags: ['Apex Group'],
        summary: 'Ranked intervention recommendations',
        description: 'Recommendations joined to the action catalog, highest priority first. Optional filters: action_id, scope_id, limit.',
        parameters: [
          { in: 'query', name: 'action_id', schema: { type: 'string' } },
          { in: 'query', name: 'scope_id', schema: { type: 'string' } },
          { in: 'query', name: 'limit', schema: { type: 'integer', default: 100, maximum: 1000 } },
        ],
        responses: {
          200: { description: 'Recommendations', content: { 'application/json': { schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }) } } },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/apex/scenario-simulation': {
      get: {
        tags: ['Apex Group'],
        summary: 'Scenario outcomes and decision constraints',
        description: 'Returns every scenario result and every decision constraint.',
        responses: {
          200: { description: 'Scenarios and constraints', content: { 'application/json': { schema: successEnvelope({ type: 'object', additionalProperties: true }) } } },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/apex/finance/gl': {
      get: {
        tags: ['Apex Group'],
        summary: 'General ledger totals plus recent lines',
        description: 'Summary covers every matching journal line. The row list is capped. Optional filters: org_unit_id, account_id, manual (0 or 1), from, to, limit.',
        parameters: [
          { in: 'query', name: 'org_unit_id', schema: { type: 'string' } },
          { in: 'query', name: 'account_id', schema: { type: 'string' } },
          { in: 'query', name: 'manual', schema: { type: 'integer', enum: [0, 1] } },
          { in: 'query', name: 'limit', schema: { type: 'integer', default: 100, maximum: 1000 } },
          ...dateRangeParams,
        ],
        responses: {
          200: { description: 'GL summary and lines', content: { 'application/json': { schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }) } } },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/apex/finance/receivables': {
      get: {
        tags: ['Apex Group'],
        summary: 'Receivables totals plus the most overdue invoices',
        description: 'Summary covers every matching invoice; each invoice carries its customer_name. Optional filters: customer_id, customer_name, collection_status, dispute (0 or 1), from, to, limit.',
        parameters: [
          { in: 'query', name: 'customer_id', schema: { type: 'string' } },
          { in: 'query', name: 'customer_name', schema: { type: 'string' } },
          { in: 'query', name: 'collection_status', schema: { type: 'string' } },
          { in: 'query', name: 'dispute', schema: { type: 'integer', enum: [0, 1] } },
          { in: 'query', name: 'limit', schema: { type: 'integer', default: 100, maximum: 1000 } },
          ...dateRangeParams,
        ],
        responses: {
          200: { description: 'Receivables summary and invoices', content: { 'application/json': { schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }) } } },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/apex/hr/workforce': {
      get: {
        tags: ['Apex Group'],
        summary: 'Workforce snapshot, movement, vacancies, and attendance',
        description: 'Counts cover the full tables. Lists are capped to the latest employee month plus recent movement and vacancies. Optional filters: org_unit_id, limit.',
        parameters: [
          { in: 'query', name: 'org_unit_id', schema: { type: 'string' } },
          { in: 'query', name: 'limit', schema: { type: 'integer', default: 50, maximum: 500 } },
        ],
        responses: {
          200: { description: 'Workforce summary and lists', content: { 'application/json': { schema: successEnvelope({ type: 'object', additionalProperties: true }) } } },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
    '/api/apex/audit/exceptions': {
      get: {
        tags: ['Apex Group'],
        summary: 'Control tests, exceptions, findings, and remediation',
        description: 'Counts and exposure cover every matching row. Lists are capped. Optional filters: org_unit_id, severity, status, limit. Tests ignore severity and status.',
        parameters: [
          { in: 'query', name: 'org_unit_id', schema: { type: 'string' } },
          { in: 'query', name: 'severity', schema: { type: 'string' } },
          { in: 'query', name: 'status', schema: { type: 'string' } },
          { in: 'query', name: 'limit', schema: { type: 'integer', default: 50, maximum: 500 } },
        ],
        responses: {
          200: { description: 'Audit summary and lists', content: { 'application/json': { schema: successEnvelope({ type: 'object', additionalProperties: true }) } } },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    },
  },
};

const { TABLES: apexTableCatalog } = require('./apex-table-catalog');
const { related: apexRelated } = require('./apex-table-routes');
const { TABLES: pharmaTableCatalog } = require('./pharma-table-catalog');

// group_by, metrics, sort and select, described with the domain's own column names.
function aggregateParams({ groupBy, metrics, sort, select }) {
  return [
    { in: 'query', name: 'group_by', schema: { type: 'string' }, description: groupBy },
    { in: 'query', name: 'metrics', schema: { type: 'string' }, description: `Comma-separated totals: count, distinct:<column>, sum|avg|min|max:<numeric column>, e.g. ${metrics}. Defaults to count when group_by is set.` },
    { in: 'query', name: 'sort', schema: { type: 'string' }, description: `Group or metric name to sort by; prefix with - for descending, e.g. ${sort}.` },
    { in: 'query', name: 'select', schema: { type: 'string' }, description: select },
  ];
}

/** The list endpoint and one endpoint per table of a table catalog. */
function tablePaths({ prefix, tag, label, catalog, related = () => [], names = () => '', aggregate }) {
  spec.paths[prefix] = {
    get: {
      tags: [tag],
      summary: `List every ${label} table endpoint`,
      description: 'Returns the path, row count, date column, filters, group_by columns and numeric measures for each table.',
      responses: {
        200: { description: 'Table index', content: { 'application/json': { schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }) } } },
        401: { $ref: '#/components/responses/Unauthorized' },
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  };

  for (const [key, table] of Object.entries(catalog)) {
    const parameters = [
      { in: 'query', name: 'limit', schema: { type: 'integer', default: table.defaultLimit, maximum: table.maxLimit } },
    ];
    if (table.dateColumn) parameters.push(...dateRangeParams);
    for (const filter of table.filters) {
      const schema = { type: filter.kind === 'int' || filter.kind === 'flag' ? 'integer' : 'string' };
      if (filter.kind === 'flag') schema.enum = [0, 1];
      if (filter.kind === 'date' || filter.kind === 'date-from' || filter.kind === 'date-to') schema.format = 'date';
      parameters.push({ in: 'query', name: filter.param, schema });
    }
    for (const r of related(table)) {
      parameters.push({ in: 'query', name: r.name, schema: { type: 'string' }, description: 'From ' + r.from });
    }
    parameters.push(...aggregate);
    spec.paths[`${prefix}/${key}`] = {
      get: {
        tags: [tag],
        summary: table.table,
        description: table.rows + ' rows in ' + table.table + '.' + (table.dateColumn ? ' from and to filter ' + table.dateColumn + '.' : '') +
          ' With group_by or metrics, returns totals computed over every matching row instead of rows.' +
          names(table),
        parameters,
        responses: {
          200: { description: 'Table rows', content: { 'application/json': { schema: successEnvelope({ type: 'array', items: { type: 'object', additionalProperties: true } }) } } },
          400: { $ref: '#/components/responses/BadRequest' },
          401: { $ref: '#/components/responses/Unauthorized' },
          500: { $ref: '#/components/responses/ServerError' },
        },
      },
    };
  }
}

tablePaths({
  prefix: '/api/apex/tables',
  tag: 'Apex Group',
  label: 'Apex',
  catalog: apexTableCatalog,
  related: apexRelated,
  // "Rows carry customer_name." for tables joined to a name, so readers quote names, not ids.
  names: (table) => {
    const joined = apexRelated(table).filter((r) => r.from !== 'dim_organisation').map((r) => r.name);
    return joined.length ? ` Rows carry ${joined.join(' and ')}.` : '';
  },
  aggregate: aggregateParams({
    groupBy: 'Comma-separated columns to total by, e.g. business_unit,month. Also region, entity, department (from dim_organisation), customer_name, vendor_name, offering_name (on tables with that id) and month, quarter, year (from the date column).',
    metrics: 'sum:revenue,avg:late_flag',
    sort: '-sum_revenue',
    select: 'Comma-separated columns to return when there is no group_by or metrics, including the joined names, e.g. customer_name,net_revenue. Omit for every column.',
  }),
});

tablePaths({
  prefix: '/api/pharma/tables',
  tag: 'Pharma',
  label: 'pharma',
  catalog: pharmaTableCatalog,
  aggregate: aggregateParams({
    groupBy: 'Comma-separated columns to total by, e.g. Team,month. Also month, quarter, year (from the date column).',
    metrics: 'sum:DerivedSaleValues,sum:TargetValues',
    sort: '-sum_DerivedSaleValues',
    select: 'Comma-separated columns to return when there is no group_by or metrics, e.g. ProductName,SaleValue. Omit for every column.',
  }),
});

const pharmaAnalyses = require('./pharma-analyses');

// Prepared pharma analyses. Period defaults to the latest 12 months of data; team, zone and region narrow it.
const pharmaPeriod = [
  { in: 'query', name: 'from', schema: { type: 'string', format: 'date' }, description: 'Start date (YYYY-MM-DD); default the latest 12 months' },
  { in: 'query', name: 'to', schema: { type: 'string', format: 'date' }, description: 'End date (YYYY-MM-DD)' },
  { in: 'query', name: 'team', schema: { type: 'string' }, description: 'e.g. Cardiometabolic' },
  { in: 'query', name: 'zone', schema: { type: 'string', enum: ['North', 'Central', 'South'] } },
  { in: 'query', name: 'region', schema: { type: 'string' }, description: 'e.g. Lahore' },
];
const pharmaBy = (levels, fallback) => ({ in: 'query', name: 'by', schema: { type: 'string', enum: Object.keys(levels), default: fallback } });
const pharmaSort = (values, fallback) => ({ in: 'query', name: 'sort', schema: { type: 'string', enum: values, default: fallback } });
const pharmaLimit = (fallback) => ({ in: 'query', name: 'limit', schema: { type: 'integer', default: fallback, maximum: 100 } });

const PHARMA_ANALYSES = {
  '/api/pharma/scorecard': {
    summary: 'Pharma scorecard: headline KPIs for a period',
    description: 'Net sales, target, achievement %, growth vs last year %, return and discount %, active pharmacies, calls, call completion % and doctor coverage %, for the whole company or one team, zone or region.',
    parameters: pharmaPeriod,
  },
  '/api/pharma/achievement': {
    summary: 'Pharma achievement vs target by team, region, DSM, MIRO, brand or product',
    description: 'Sales, target, achievement % and gap per group, worst achievement first by default. Example: by=miro&sort=worst&limit=10.',
    parameters: [...pharmaPeriod, pharmaBy(pharmaAnalyses.ACHIEVEMENT_LEVELS, 'team'), pharmaSort(['worst', 'best', 'sales', 'gap'], 'worst'), pharmaLimit(20)],
  },
  '/api/pharma/growth': {
    summary: 'Pharma sales growth vs last year (or the prior period) by team, region, brand, product, distributor or pharmacy',
    description: 'Net sales this period and in the comparison period, with growth %. Products with no earlier sales have growth null and sort last. Example: by=brand&sort=worst&compare=year.',
    parameters: [...pharmaPeriod, pharmaBy(pharmaAnalyses.SALES_LEVELS, 'brand'),
      { in: 'query', name: 'compare', schema: { type: 'string', enum: ['year', 'prior'], default: 'year' }, description: 'year: same period last year; prior: the equal-length period just before' },
      pharmaSort(['worst', 'best', 'sales'], 'sales'), pharmaLimit(20)],
  },
  '/api/pharma/call-activity': {
    summary: 'Pharma call activity by team, region, rep, designation, doctor grade or specialty',
    description: 'Planned calls, completion %, doctor and chemist calls, average minutes, and against the doctor list: coverage % (doctors seen) and visit compliance % (doctor calls against each doctor\'s monthly visit frequency). Example: by=rep&sort=worst&limit=10.',
    parameters: [...pharmaPeriod, pharmaBy(pharmaAnalyses.CALL_LEVELS, 'team'), pharmaSort(['worst', 'best', 'calls'], 'worst'), pharmaLimit(20)],
  },
  '/api/pharma/stock-expiry': {
    summary: 'Pharma warehouse stock expiring soon',
    description: 'Lots in the finished goods warehouses expiring within days (default 180), soonest first, with quantity and value at trade price, plus totals.',
    parameters: [
      { in: 'query', name: 'days', schema: { type: 'integer', default: 180, maximum: 1095 } },
      { in: 'query', name: 'division', schema: { type: 'string', enum: ['Pharma', 'Consumer'] } },
      pharmaLimit(30),
    ],
  },
  '/api/pharma/stock-cover': {
    summary: 'Pharma distributor stock cover: months of stock against sales',
    description: 'Closing stock at the period end against average monthly net sales over the three months before, by distributor, product, team or region; status overstock (over 2 months), short (under 0.5) or normal.',
    parameters: [...pharmaPeriod, pharmaBy(pharmaAnalyses.COVER_LEVELS, 'distributor'), pharmaSort(['highest', 'lowest', 'value'], 'highest'), pharmaLimit(20)],
  },
  '/api/pharma/workforce': {
    summary: 'Pharma workforce: headcount, resignations and tenure',
    description: 'Active and resigned employees, attrition % and average tenure by designation, department, division, unit, location or grade. team narrows to that unit.',
    parameters: [{ in: 'query', name: 'team', schema: { type: 'string' } }, pharmaBy(pharmaAnalyses.WORKFORCE_LEVELS, 'designation')],
  },
};
for (const [route, op] of Object.entries(PHARMA_ANALYSES)) {
  spec.paths[route] = {
    get: {
      tags: ['Pharma'],
      ...op,
      responses: {
        200: { description: op.summary, content: { 'application/json': { schema: { type: 'object', additionalProperties: true } } } },
        400: { $ref: '#/components/responses/BadRequest' },
        401: { $ref: '#/components/responses/Unauthorized' },
        500: { $ref: '#/components/responses/ServerError' },
      },
    },
  };
}

const { REPORT_TYPES: apexReportTypes } = require('./apex-report-routes');

const apexReportFilters = [
  { in: 'query', name: 'format', schema: { type: 'string', enum: ['pptx', 'pdf', 'csv'], default: 'pptx' } },
  ...dateRangeParams,
  { in: 'query', name: 'region', schema: { type: 'string', enum: ['North', 'South', 'East', 'West'] } },
  { in: 'query', name: 'business_unit', schema: { type: 'string' }, description: 'e.g. Enterprise Solutions' },
];
const apexReportResponses = {
  200: { description: 'Report generated', content: { 'application/json': { schema: { $ref: '#/components/schemas/ReportGenerateResponse' } } } },
  400: { $ref: '#/components/responses/BadRequest' },
  401: { $ref: '#/components/responses/Unauthorized' },
  500: { $ref: '#/components/responses/ServerError' },
};

spec.paths['/api/apex/reports/generate'] = {
  get: {
    tags: ['Apex Group - Reports'],
    summary: 'Generate an Apex Group report (PPTX, PDF or CSV), or export a full table to CSV',
    description: 'full-report covers every Apex table and ends with a row-count appendix. ' +
      'report_type=table-export with table=<key> streams every matching row of one table to CSV and accepts that table\'s filters. ' +
      'from/to filter historical facts; predictions and scenarios are a forward snapshot and are not date-filtered.',
    parameters: [
      { in: 'query', name: 'report_type', required: true, schema: { type: 'string', enum: [...Object.keys(apexReportTypes), 'table-export'] } },
      { in: 'query', name: 'table', schema: { type: 'string', enum: Object.keys(apexTableCatalog) }, description: 'Table key for table-export' },
      ...apexReportFilters,
    ],
    responses: apexReportResponses,
  },
};

const apexQueryBody = {
  type: 'object',
  required: ['query'],
  properties: {
    query: { type: 'string', description: 'Natural language request, e.g. "report on customer churn and receivables"' },
    format: { type: 'string', enum: ['pptx', 'pdf', 'csv'], default: 'pptx' },
    from: { type: 'string', format: 'date' },
    to: { type: 'string', format: 'date' },
    region: { type: 'string' },
    business_unit: { type: 'string' },
  },
};

spec.paths['/api/apex/reports/generate-query'] = {
  get: {
    tags: ['Apex Group - Reports'],
    summary: 'Generate an Apex Group report from a natural language query',
    description: 'Matches topics (revenue, forecast, budget, cash, ledger, sales, customers, receivables, payables, workforce, attrition, controls, audit, recommendations, scenarios and more) to report sections. "full"/"everything" builds the full report.',
    parameters: [{ in: 'query', name: 'query', required: true, schema: { type: 'string' } }, ...apexReportFilters],
    responses: apexReportResponses,
  },
  post: {
    tags: ['Apex Group - Reports'],
    summary: 'Generate an Apex Group report from a natural language query (POST)',
    requestBody: { required: true, content: { 'application/json': { schema: apexQueryBody } } },
    responses: apexReportResponses,
  },
};

const { REPORT_TYPES: pharmaReportTypes } = require('./pharma-report-routes');
const { TABLES: pharmaTables } = require('./pharma-table-catalog');

const pharmaReportFilters = [
  { in: 'query', name: 'format', schema: { type: 'string', enum: ['pptx', 'pdf', 'csv'], default: 'pptx' } },
  ...pharmaPeriod,
];

spec.paths['/api/pharma/reports/generate'] = {
  get: {
    tags: ['Pharma - Reports'],
    summary: 'Generate a pharma report (PPTX, PDF or CSV), or export a full pharma table to CSV',
    description: 'Report types: executive-summary, sales-performance, field-force, supply-chain, workforce, full-report. ' +
      'report_type=table-export with table=<key> streams every row of one table to CSV (over REST it also takes that table\'s column filters).',
    parameters: [
      { in: 'query', name: 'report_type', required: true, schema: { type: 'string', enum: [...Object.keys(pharmaReportTypes), 'table-export'] } },
      { in: 'query', name: 'table', schema: { type: 'string', enum: Object.keys(pharmaTables) }, description: 'Table key for table-export' },
      ...pharmaReportFilters,
    ],
    responses: apexReportResponses,
  },
};

const pharmaQueryBody = {
  type: 'object',
  required: ['query'],
  properties: {
    query: { type: 'string', description: 'Natural language request, e.g. "report on territory achievement and call coverage"' },
    format: { type: 'string', enum: ['pptx', 'pdf', 'csv'], default: 'pptx' },
    from: { type: 'string', format: 'date' },
    to: { type: 'string', format: 'date' },
    team: { type: 'string' },
    zone: { type: 'string' },
    region: { type: 'string' },
  },
};

spec.paths['/api/pharma/reports/generate-query'] = {
  get: {
    tags: ['Pharma - Reports'],
    summary: 'Generate a pharma report from a natural language query',
    description: 'Matches topics (sales, achievement, growth, pharmacies, distributors, calls, doctors, stock, expiry, workforce) to report sections. "full"/"everything" builds the full report.',
    parameters: [{ in: 'query', name: 'query', required: true, schema: { type: 'string' } }, ...pharmaReportFilters],
    responses: apexReportResponses,
  },
  post: {
    tags: ['Pharma - Reports'],
    summary: 'Generate a pharma report from a natural language query (POST)',
    requestBody: { required: true, content: { 'application/json': { schema: pharmaQueryBody } } },
    responses: apexReportResponses,
  },
};

spec.paths['/mcp'] = {
  post: {
    tags: ['MCP'],
    summary: 'MCP server (Streamable HTTP, stateless, JSON responses)',
    description:
      'JSON-RPC 2.0. Every `GET /api` endpoint is a tool named by its operationId, plus `apex_table` for the Apex tables and `run_many` to run up to 10 tools in parallel in one call. ' +
      'A tool result carries the endpoint\'s JSON in `result.content[0].text`. ' +
      'Any Accept header works; responses are always JSON. Only POST is served; GET and DELETE return 405.',
    requestBody: {
      required: true,
      content: {
        'application/json': {
          schema: {
            type: 'object',
            required: ['jsonrpc', 'method'],
            properties: {
              jsonrpc: { type: 'string', enum: ['2.0'] },
              id: { oneOf: [{ type: 'integer' }, { type: 'string' }] },
              method: { type: 'string', example: 'tools/call', description: 'initialize, tools/list or tools/call' },
              params: { type: 'object', additionalProperties: true },
            },
          },
          examples: {
            list: { summary: 'List tools', value: { jsonrpc: '2.0', id: 1, method: 'tools/list' } },
            call: {
              summary: 'Call a tool',
              value: {
                jsonrpc: '2.0',
                id: 2,
                method: 'tools/call',
                params: { name: 'mfg_oee_dashboard', arguments: { from: '2025-01-01', to: '2025-03-31' } },
              },
            },
          },
        },
      },
    },
    responses: {
      200: { description: 'JSON-RPC response', content: { 'application/json': { schema: { type: 'object', additionalProperties: true } } } },
      401: { $ref: '#/components/responses/Unauthorized' },
    },
  },
};

// The pharma MCP endpoint takes the same JSON-RPC requests as /mcp, with its own tool catalog.
spec.paths['/mcp/pharma'] = {
  post: {
    ...spec.paths['/mcp'].post,
    summary: 'Pharma MCP server: the pharma tools only',
    description:
      'Same protocol as /mcp. Lists only the pharma tools: pharma_scorecard, pharma_achievement, pharma_growth, pharma_call_activity, ' +
      'pharma_stock_expiry, pharma_stock_cover, pharma_workforce, pharma_table, pharma_tables, pharma_chart, pharma_reports_generate, ' +
      'pharma_reports_generate_query, and run_many over them. Pharma tools are not on /mcp.',
  },
};

// operationId doubles as the MCP tool name (see mcp.js), so it carries the domain:
// '/api/mfg/oee-dashboard' -> 'mfg_oee_dashboard', '/api/doctors/{id}' -> 'sales_doctors_by_id'.
const DOMAINS = ['mfg', 'apex', 'pharma', 'sales'];
for (const [route, ops] of Object.entries(spec.paths)) {
  const segments = route
    .replace(/^\/(api\/)?/, '')
    .split('/')
    .map((s) => s.replace(/^\{(.+)\}$/, 'by_$1').replace(/-/g, '_'));
  if (route.startsWith('/api/') && !DOMAINS.includes(segments[0])) segments.unshift('sales');
  const base = segments.join('_');
  for (const [method, op] of Object.entries(ops)) {
    op.operationId = method === 'get' || !ops.get ? base : `${base}_${method}`;
  }
}

const swaggerSpec = swaggerJSDoc({
  definition: spec,
  apis: [],
});

module.exports = { swaggerSpec };
