const fs = require('fs');
const path = require('path');
const { getPool } = require('../db');
const { reportsDir } = require('./writeReport');
const { csvLine } = require('./csvReportGenerator');

/**
 * Stream every row of a query to reports/generated/<filename> as CSV, without holding the rows in
 * memory. Returns { filename, rows }. A failed export leaves no partial file behind a download link.
 */
async function exportCsv({ filename, sql, params }) {
  const filepath = path.join(reportsDir, filename);
  const out = fs.createWriteStream(filepath);

  const pool = await getPool();
  const request = pool.request();
  request.stream = true;
  for (const [k, v] of Object.entries(params)) request.input(k, v);

  let rows = 0;
  try {
    await new Promise((resolve, reject) => {
      out.on('error', reject);
      out.write('﻿');
      let columns = null;
      request.on('recordset', (cols) => {
        columns = Object.keys(cols);
        out.write(csvLine(columns));
      });
      request.on('row', (row) => {
        rows += 1;
        if (!out.write(csvLine(columns.map((c) => row[c])))) {
          request.pause();
          out.once('drain', () => request.resume());
        }
      });
      request.on('error', reject);
      request.on('done', resolve);
      request.query(sql);
    });
    await new Promise((resolve, reject) => out.end((err) => (err ? reject(err) : resolve())));
  } catch (err) {
    out.destroy();
    await fs.promises.unlink(filepath).catch(() => {});
    throw err;
  }
  return { filename, rows };
}

module.exports = { exportCsv };
