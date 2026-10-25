'use strict';

// Turns data/applications.ndjson into a CSV you can open in Excel or Google Sheets.
// Usage: npm run export > applications.csv
// Cells that start with = + - @ are prefixed with ' so spreadsheets never run them as formulas.

const fs = require('fs');
const path = require('path');

const file = path.join(__dirname, '..', 'data', 'applications.ndjson');
if (!fs.existsSync(file)) {
  console.error('No applications yet.');
  process.exit(0);
}

function cell(value) {
  let s = String(value == null ? '' : value).replace(/\r?\n/g, ' ');
  const looksLikePhone = /^\+[0-9()\s-]{6,}$/.test(s);
  if (!looksLikePhone && /^[=+\-@\t]/.test(s)) s = "'" + s;
  return '"' + s.replace(/"/g, '""') + '"';
}

const cols = ['receivedAt', 'name', 'email', 'phone', 'theme', 'about', 'id'];
const lines = [cols.join(',')];
for (const raw of fs.readFileSync(file, 'utf8').split('\n')) {
  if (!raw.trim()) continue;
  try {
    const row = JSON.parse(raw);
    lines.push(cols.map((c) => cell(row[c])).join(','));
  } catch (e) {
    // skip a damaged line rather than stopping
  }
}
console.log(lines.join('\n'));
