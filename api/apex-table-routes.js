/**
 * One list endpoint per Apex table, built on the shared table routes in table-routes.js.
 * Filters, columns and sort columns come from the whitelist in apex-table-catalog.js.
 * Apex adds its own joins: business unit, region, entity and department from dim_organisation,
 * and customer, vendor and offering names from their dimension tables.
 */

require('dotenv').config();
const { createTableRoutes, joins, wantsLean } = require('./table-routes');
const { TABLES } = require('./apex-table-catalog');

const APEX_DB = process.env.DB_NAME_APEX || 'apex_agent_demo';

function source(name) {
  return `[${APEX_DB}].dbo.[${name}]`;
}

// Business unit, region, entity and department come from dim_organisation, through
// org_unit_id or entity_id. A column the table already has is used directly instead.
function organisation(spec) {
  const own = spec.columns;
  if (spec.table === 'dim_organisation') return { names: [], join: '' };
  if (own.org_unit_id) {
    return {
      names: ['business_unit', 'region', 'entity', 'department'].filter((n) => !own[n]),
      join: `LEFT JOIN ${source('dim_organisation')} o ON o.org_unit_id = t.org_unit_id`,
    };
  }
  if (own.entity_id) {
    return {
      names: ['entity', 'region'].filter((n) => !own[n]),
      join: `LEFT JOIN (SELECT DISTINCT entity_id, entity, region FROM ${source('dim_organisation')}) o ON o.entity_id = t.entity_id`,
    };
  }
  return { names: [], join: '' };
}

// Customer, vendor and offering names come from their dimension table, so an answer can
// name a customer instead of quoting CUST00001. Plain rows carry the name next to the id.
const NAMED = [
  { id: 'customer_id', table: 'dim_customer', alias: 'c', name: 'customer_name' },
  { id: 'vendor_id', table: 'dim_vendor', alias: 'v', name: 'vendor_name' },
  { id: 'offering_id', table: 'dim_product_service', alias: 'ps', name: 'offering_name' },
];

function named(spec) {
  return NAMED.filter((n) => spec.columns[n.id] && !spec.columns[n.name]).map((n) => ({
    name: n.name,
    from: n.table,
    expr: `${n.alias}.[${n.name}]`,
    join: `LEFT JOIN ${source(n.table)} ${n.alias} ON ${n.alias}.[${n.id}] = t.[${n.id}]`,
  }));
}

/** Every column reached through a join: { name, from, expr, join }. */
function related(spec) {
  const org = organisation(spec);
  return [...org.names.map((name) => ({ name, from: 'dim_organisation', expr: `o.[${name}]`, join: org.join })), ...named(spec)];
}

const routes = createTableRoutes({ db: APEX_DB, tables: TABLES, related, named, listTool: 'apex_tables', listPath: '/api/apex/tables' });

module.exports = {
  TABLES,
  APEX_DB,
  listTables: routes.listTables,
  handler: routes.handler,
  tableFilters: routes.tableFilters,
  aggregation: routes.aggregation,
  organisation,
  related,
  selectClause: routes.selectClause,
  joins,
  wantsLean,
};
