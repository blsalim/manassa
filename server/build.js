// بيجمع core.js + gas-adapter.js بملف Code.gs واحد للصق بمحرّر Apps Script
const fs = require('fs'), path = require('path');
const core = fs.readFileSync(path.join(__dirname, 'core.js'), 'utf8').replace(/\nif \(typeof module[^\n]*\n?/, '\n');
const gas = fs.readFileSync(path.join(__dirname, 'gas-adapter.js'), 'utf8');
fs.writeFileSync(path.join(__dirname, 'Code.gs'), '// ملف مبني تلقائياً (node server/build.js). لا تعدّله يدوياً.\n' + core + '\n' + gas);
console.log('Code.gs ✓', fs.statSync(path.join(__dirname, 'Code.gs')).size, 'bytes');
