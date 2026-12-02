/**
 * One list endpoint per pharma table, on the shared table routes in table-routes.js.
 * The pharma tables carry their own names (rep, doctor, pharmacy, product), so nothing is joined.
 */

require('dotenv').config();
const { createTableRoutes } = require('./table-routes');
const { TABLES } = require('./pharma-table-catalog');

const PHARMA_DB = process.env.DB_NAME_PHARMA || 'pharma_agent_demo';

const routes = createTableRoutes({ db: PHARMA_DB, tables: TABLES, listTool: 'pharma_tables', listPath: '/api/pharma/tables' });

module.exports = { ...routes, PHARMA_DB };
