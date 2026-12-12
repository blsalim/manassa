// بيحوّل مهام التحضير من docs/تقويم-رمضان-2027.csv لمهام، وبيبعتها مباشرة لخادم بلال (ورا التوكن).
// ما بتنحط بالواجهة العامة: خطط الجهات بيانات خاصة. الاستعمال: node tools/build-ramadan.js
// عناصر المحتوى (73) بتضل بالملف كمسودات، وما بتنزل كمهام عشان ما تزحم القائمة.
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
const h = rows.shift(), recs = rows.map(r => Object.fromEntries(h.map((k, i) => [k, r[i] || ''])));
const FLAG = { LIC: 'ترخيص عرض/تخفيض', INF: 'مؤثرين (موثوق وإفصاح)', UGC: 'موافقة صور الناس', OFFICIAL: 'شعار وطني', MOON: 'مرتبط برؤية الهلال', PDPL: 'جمع بيانات', CLAIM: 'ادعاءات', CHECK: 'بده تحقق' };
const out = recs.filter(r => r.type === 'تحضير').map(r => ({
  id: 'r27-' + r.id, title: r.idea, due: r.date, track: r.id.startsWith('TEA') ? 'shai' : 'sweets', campaign: 'رمضان 2027', ref: r.id,
  notes: [r.notes, r.flags ? '⚠ ' + r.flags.split(',').map(x => FLAG[x.trim()] || x.trim()).join('، ') : '', 'المصدر: docs/تقويم-رمضان-2027 (' + r.id + ')'].filter(Boolean).join('\n'),
  diff: 2
}));
const api = JSON.parse(fs.readFileSync(path.join(R, 'secrets', 'config.json'), 'utf8')).api, token = fs.readFileSync(path.join(R, 'secrets', 'token.txt'), 'utf8').trim();
const now = Date.now(), changes = out.map(o => Object.assign({ col: 'tasks', createdAt: now, updatedAt: 1 }, o));
fetch(api, { method: 'POST', body: JSON.stringify({ action: 'sync', token, sinceRev: 0, changes }) }).then(r => r.json()).then(j => console.log(j.ok ? '✓ انبعتت ' + out.length + ' مهمة للخادم (rev ' + j.rev + ')' : '✗ ' + JSON.stringify(j).slice(0, 200)));
