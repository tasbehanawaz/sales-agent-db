/**
 * Pharma table catalog, from the client's schema (init/mssql/07_pharma_schema.sql).
 * Table and column names are a fixed whitelist. Query values are parameters.
 *
 * The API names a column by its database name without spaces or symbols, so "T# Code" is TCode
 * and "Accompnied By DSM" is AccompniedByDSM; the database keeps the client's exact names.
 * Kinds: text and date columns can be filtered and grouped by; number columns are measures.
 * Codes stored as numbers (employee, call and distributor ids) are id: filtered by integer value,
 * grouped and counted, never summed.
 */

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 500;

// [database column, kind]
const SCHEMA = {
  'invoice-wise-data': {
    table: 'InvoiceWiseData', rows: 200068, dateColumn: 'InvoiceDate', dateKind: 'ddmonyy',
    columns: [
      ...['DBU', 'GM', 'BUM', 'PMM', 'RBM', 'FTM', 'SM', 'DSM', 'MIRO'].flatMap((r) => [[`${r}EmpCode`, 'text'], [`${r}Name`, 'text'], [`${r}TCode`, 'text']]),
      ['Team', 'text'], ['ZoneName', 'text'], ['RegionName', 'text'], ['BasetownName', 'text'],
      ['ProductReferenceId', 'text'], ['ProductName', 'text'], ['BrandName', 'text'], ['ELMG', 'text'],
      ['DistributorCode', 'text'], ['DistributorName', 'text'], ['BrickCode', 'text'], ['BrickName', 'text'],
      ['CustomerCode', 'text'], ['ChemistName', 'text'], ['CustomerType', 'text'],
      ['InvoiceNumber', 'text'], ['TransactionType', 'text'], ['BatchNumber', 'text'],
      ['TradePrice', 'number'], ['InvoiceDate', 'text'],
      ['SaleUnits', 'number'], ['SaleValue', 'number'], ['ReturnUnits', 'number'], ['ReturnValue', 'number'],
      ['Bonus', 'number'], ['Discount', 'number'], ['Division', 'text'], ['BrickType', 'text'],
    ],
  },
  'field-force-sales': {
    table: 'FieldForceSales', rows: 127707, dateColumn: 'Month', dateKind: 'yyyymm',
    columns: [
      ['ZoneName', 'text'], ['RegionName', 'text'], ['BasetownName', 'text'],
      ...['SM', 'DSM', 'MIRO'].flatMap((r) => [[`${r}EmpCode`, 'text'], [`${r}Name`, 'text'], [`${r}TCode`, 'text']]),
      ['Division', 'text'], ['DBU', 'text'], ['Team', 'text'], ['BrandName', 'text'], ['ELMG', 'text'],
      ['ProductReferenceId', 'text'], ['ProductName', 'text'], ['CustomerType', 'text'], ['Month', 'text'],
      ['SaleUnits', 'number'], ['SaleValue', 'number'], ['TargetUnits', 'number'], ['TargetValues', 'number'],
      ['DerivedSaleUnits', 'number'], ['DerivedSaleValues', 'number'],
    ],
  },
  'hcp-database': {
    table: 'HCPDatabase', rows: 3468, dateColumn: null,
    columns: [
      ['Emp# ID', 'id'], ['Employee Name', 'text'], ['Team', 'text'], ['Zone', 'text'], ['Region', 'text'], ['City', 'text'],
      ['Distributor Code', 'text'], ['Distributor Name', 'text'], ['Brick Code', 'text'], ['Brick Name', 'text'],
      ['T# Code', 'text'], ['Doctor ID', 'text'], ['Doctor Name', 'text'], ['Qualification', 'text'], ['Specialty', 'text'],
      ['Gender', 'text'], ['Frequency', 'text'], ['Location', 'text'], ['Address', 'text'], ['Grade', 'text'],
    ],
  },
  'call-data': {
    table: 'CallData', rows: 361496, dateColumn: 'Date', dateKind: 'date',
    columns: [
      ['Call ID', 'id'], ['Date', 'date'], ['Start Time', 'text'], ['End Time', 'text'], ['Duration', 'text'],
      ['T# Code', 'text'], ['Emp# ID', 'text'], ['Employee Name', 'text'], ['Designation Name', 'text'],
      ['Zone', 'text'], ['Region', 'text'], ['Employee BaseTown', 'text'], ['Team', 'text'],
      ['Status', 'text'], ['Event Status', 'text'], ['Event Type', 'text'], ['Meeting Type', 'text'],
      ['Doctor ID', 'text'], ['Doctor Name', 'text'], ['Specialty', 'text'], ['Grade', 'text'], ['Hospital / Clinic Name', 'text'],
      ['Brick Code', 'text'], ['Brick Name', 'text'], ['Shift', 'text'], ['Product Name - Focus', 'text'],
      ['Chemist ID', 'text'], ['Chemist Code', 'text'], ['Chemist Name', 'text'], ['Chemist Address', 'text'], ['Chemist Brick Name', 'text'],
      ['Distributor Code', 'id'], ['Distributor Name', 'text'],
      ...['MIRO', 'DSM', 'SM', 'FTM', 'RBM', 'PM', 'BUM', 'GM', 'DBU', 'CCO', 'COO'].map((r) => [`Accompnied By ${r}`, 'text']),
    ],
  },
  hrms: {
    table: 'HRMS', rows: 568, dateColumn: 'appt_date', dateKind: 'date',
    columns: [
      ['emp_id', 'id'], ['emp_name', 'text'], ['appt_date', 'date'], ['confirm_date', 'date'],
      ['emp_grade_code', 'text'], ['emp_grade', 'text'], ['emp_division', 'text'], ['emp_department', 'text'],
      ['emp_subdepartment', 'text'], ['emp_unit', 'text'], ['emp_locationcategory', 'text'], ['emp_locationsubcategory', 'text'],
      ['emp_location', 'text'], ['emp_designation', 'text'], ['emp_officialemailaddress', 'text'], ['emp_personalemailaddress', 'text'],
      ['employeestatus', 'text'],
    ],
  },
  'finished-goods': {
    table: 'FinishedGoods', rows: 1197, dateColumn: 'expiration_date', dateKind: 'date',
    columns: [
      ['organization_name', 'text'], ['country_id', 'text'], ['country', 'text'], ['subinventory_code', 'text'],
      ['concatenated_segments', 'text'], ['item_name', 'text'], ['business_group', 'text'], ['lot_number', 'text'], ['uom', 'text'],
      ['batch_price', 'number'], ['tp', 'number'], ['unit_per_case', 'number'], ['qty', 'number'],
      ['mfg_date', 'date'], ['expiration_date', 'date'],
      ['remaining_shelf_life', 'number'], ['total_product_life_days', 'number'], ['total_qty', 'number'],
      ['total_so_issue', 'number'], ['remaining_days', 'number'], ['remain_per', 'text'],
    ],
  },
  'secondary-stock': {
    table: 'SecondaryStock', rows: 68259, dateColumn: 'ClosingDate', dateKind: 'date',
    columns: [
      ['ClosingDate', 'date'], ['Zone', 'text'], ['District', 'text'], ['City', 'text'],
      ['DistributorCode', 'text'], ['Distributor ERP', 'text'], ['DistributorName', 'text'],
      ['DBU', 'text'], ['TeamName', 'text'], ['BrandName', 'text'], ['ELMG', 'text'], ['ERPID', 'text'],
      ['ProductName', 'text'], ['ProductType', 'text'], ['Division', 'text'], ['Batch', 'text'], ['ExpiryDate', 'date'],
      ['StockUnits', 'number'], ['StockValue', 'number'],
    ],
  },
};

const apiName = (column) => column.replace(/[^A-Za-z0-9_]/g, '');

const TABLES = {};
for (const [key, t] of Object.entries(SCHEMA)) {
  const columns = {};
  const sources = {};
  const filters = [];
  for (const [col, kind] of t.columns) {
    const name = apiName(col);
    columns[name] = kind === 'id' ? 'text' : kind;
    sources[name] = col;
    if (kind === 'text') filters.push({ param: name, column: col, kind: 'string' });
    if (kind === 'id') filters.push({ param: name, column: col, kind: 'int' });
  }
  TABLES[key] = {
    table: t.table,
    rows: t.rows,
    defaultLimit: DEFAULT_LIMIT,
    maxLimit: MAX_LIMIT,
    orderBy: t.dateColumn || t.columns[0][0],
    orderDir: t.dateColumn ? 'DESC' : 'ASC',
    dateColumn: t.dateColumn,
    dateKind: t.dateKind,
    filters,
    columns,
    sources,
  };
}

module.exports = { TABLES, SCHEMA, apiName };
