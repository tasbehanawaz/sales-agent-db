const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { tables } = require('./pharma_seed');

// Column names per table, read from the schema the loader runs.
function schemaColumns() {
  const text = fs.readFileSync(path.join(__dirname, 'mssql/07_pharma_schema.sql'), 'utf8').replace(/--.*$/gm, '');
  const out = {};
  for (const [, name, body] of text.matchAll(/CREATE TABLE dbo\.(\w+) \(([\s\S]*?)\);/g)) {
    out[name] = body.split(',').map((d) => d.trim().match(/^(\[[^\]]+\]|\w+)/)[1].replace(/^\[|\]$/g, ''));
  }
  return out;
}

const t = tables();
const rows = Object.fromEntries(t.list.map(([name, gen]) => [name, [...gen()]]));

test('every table fills exactly the columns of the client schema', () => {
  const schema = schemaColumns();
  assert.deepEqual(Object.keys(rows).sort(), Object.keys(schema).sort());
  for (const [name, list] of Object.entries(rows)) {
    assert.ok(list.length > 0, `${name} has rows`);
    assert.deepEqual(Object.keys(list[0]), schema[name], `${name} columns, in schema order`);
  }
});

test('no column is left empty', () => {
  for (const [name, list] of Object.entries(rows)) {
    for (const row of list) {
      const empty = Object.keys(row).filter((k) => row[k] == null || row[k] === '');
      assert.deepEqual(empty, [], `${name} row has empty ${empty.join(', ')}`);
    }
  }
});

test('codes join across tables', () => {
  for (const key of ['towns', 'bricks', 'positions', 'pharmacies', 'products', 'doctors', 'people']) {
    const codes = t.master[key].map((x) => x.code || x.id);
    assert.equal(new Set(codes).size, codes.length, `${key} codes are unique`);
  }
  const employees = new Set(rows.HRMS.map((h) => String(h.emp_id)));
  for (const r of rows.InvoiceWiseData) {
    for (const role of ['DBU', 'GM', 'BUM', 'PMM', 'RBM', 'FTM', 'SM', 'DSM', 'MIRO']) assert.ok(employees.has(r[`${role}EmpCode`]), `${role} ${r[`${role}EmpCode`]}`);
  }
  for (const c of rows.CallData) assert.ok(employees.has(c['Emp# ID']));
  for (const h of rows.HCPDatabase) assert.ok(employees.has(String(h['Emp# ID'])));
  for (const f of rows.FieldForceSales) for (const role of ['SM', 'DSM', 'MIRO']) assert.ok(employees.has(f[`${role}EmpCode`]));

  const doctors = new Set(rows.HCPDatabase.map((h) => h['Doctor ID']));
  assert.ok(rows.CallData.every((c) => doctors.has(c['Doctor ID'])));
  const pharmacies = new Set(rows.InvoiceWiseData.map((r) => r.CustomerCode));
  assert.ok(rows.CallData.every((c) => pharmacies.has(c['Chemist Code'])));
  const products = new Set(rows.InvoiceWiseData.map((r) => r.ProductReferenceId));
  assert.ok(rows.FinishedGoods.every((f) => products.has(f.concatenated_segments)));
  assert.ok(rows.SecondaryStock.every((s) => products.has(s.ERPID)));
});

test('field force achievement is the invoice data totalled', () => {
  const sum = (list, f) => list.reduce((s, r) => s + f(r), 0);
  const invoiceNet = sum(rows.InvoiceWiseData, (r) => r.SaleValue - r.ReturnValue);
  assert.ok(Math.abs(invoiceNet - sum(rows.FieldForceSales, (r) => r.DerivedSaleValues)) < 1);
  assert.equal(sum(rows.InvoiceWiseData, (r) => r.SaleUnits), sum(rows.FieldForceSales, (r) => r.SaleUnits));
  assert.ok(rows.InvoiceWiseData.every((r) => /^\d\d-[A-Z]{3}-\d\d$/.test(r.InvoiceDate)), 'InvoiceDate fits varchar(9)');
});
