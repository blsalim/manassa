// بيستورد عناصر المحتوى من docs/تقويم-رمضان-2027.csv للخادم الخاص (ورا التوكن)، مش للواجهة العامة.
// الاستعمال: node tools/import-content.js   (آمن تعيده: نفس المعرّفات، وأي تعديل منك بيضل لأنه أحدث)
const fs = require('fs'), path = require('path'), R = path.join(__dirname, '..');
const t = fs.readFileSync(path.join(R, 'docs', 'تقويم-رمضان-2027.csv'), 'utf8').replace(/^\uFEFF/, '');
const rows = []; let row = [], f = '', q = false;
for (let i = 0; i < t.length; i++) {
  const c = t[i];
  if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
  else if (c === '"') q = true;
  else if (c === ',') { row.push(f); f = ''; }
  else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); f = ''; if (row.length > 1) rows.push(row); row = []; }
  else f += c;
}
if (f || row.length) { row.push(f); rows.push(row); }
const h = rows.shift(), recs = rows.map(r => Object.fromEntries(h.map((k, i) => [k, (r[i] || '').trim()])));
const now = Date.now();
const changes = recs.filter(r => r.type === 'محتوى').map(r => ({
  col: 'tasks', kind: 'post', id: 'p27-' + r.id, ref: r.id, track: r.id.startsWith('TEA') ? 'shai' : 'sweets', campaign: 'رمضان 2027',
  date: r.date, time: r.post_time, title: r.idea, caption: r.caption_ar, brief: r.design_brief, format: r.format, channel: (r.channel || '').split('+').join(' + '),
  phase: r.phase, ramadanDay: r.ramadan_day, tier: r.tier, flags: r.flags, designDue: r.design_due, status: 'اقتراح', notes: r.notes,
  createdAt: now, updatedAt: 1
}));
const api = JSON.parse(fs.readFileSync(path.join(R, 'secrets', 'config.json'), 'utf8')).api, token = fs.readFileSync(path.join(R, 'secrets', 'token.txt'), 'utf8').trim();
fetch(api, { method: 'POST', body: JSON.stringify({ action: 'sync', token, sinceRev: 0, changes }) }).then(r => r.json())
  .then(j => console.log(j.ok ? '✓ انبعت ' + changes.length + ' بوست للخادم (rev ' + j.rev + ')' : '✗ ' + JSON.stringify(j).slice(0, 200)));
