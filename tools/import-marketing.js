// بيستورد خطة «تطوير بالتسويق 90 يوم» (docs/خطة-تطوير-التسويق.csv) كمهام بالمسار العام، قسم «تطوير بالتسويق».
// على الخادم الخاص بس. بيستبدل النسخة القديمة غير المعدّلة، وبيحافظ على اللي عدّله بلال.
// الاستعمال: node tools/import-marketing.js
const fs = require('fs'), path = require('path'), R = path.join(__dirname, '..');
const t = fs.readFileSync(path.join(R, 'docs', 'خطة-تطوير-التسويق.csv'), 'utf8').replace(/^﻿/, '');
const rows = []; let row = [], f = '', q = false;
for (let i = 0; i < t.length; i++) {
  const c = t[i];
  if (q) { if (c === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
  else if (c === '"') q = true; else if (c === ',') { row.push(f); f = ''; }
  else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(f); f = ''; if (row.length > 1) rows.push(row); row = []; }
  else f += c;
}
if (f || row.length) { row.push(f); rows.push(row); }
const h = rows.shift(), recs = rows.map(r => Object.fromEntries(h.map((k, i) => [k, (r[i] || '').trim()])));
const now = Date.now();
const fresh = recs.filter(r => /^rm90-\d+$/.test(r.id)).map(r => ({
  col: 'tasks', id: r.id, track: 'general', section: 'تطوير بالتسويق', campaign: 'تطوير بالتسويق 90 يوم',
  title: r.title, firstStep: r.first_step, due: r.date, est: +r.duration_min || 0, diff: /تعلّم|مشروع/.test(r.type) ? 2 : 1, stage: 'جاهز',
  notes: [r.type + ' · أسبوع ' + r.week + ' · ' + r.phase + (r.duration_min ? ' · ' + r.duration_min + ' دقيقة' : ''), r.output && 'الناتج: ' + r.output, r.kpi && 'المقياس: ' + r.kpi, r.link && 'المصدر: ' + r.link, r.notes, 'المصدر: خطة تطوير التسويق (' + r.id + ')'].filter(Boolean).join('\n'),
  createdAt: now, updatedAt: 1 }));
const api = JSON.parse(fs.readFileSync(path.join(R, 'secrets', 'config.json'), 'utf8')).api, token = fs.readFileSync(path.join(R, 'secrets', 'token.txt'), 'utf8').trim();
const call = body => fetch(api, { method: 'POST', body: JSON.stringify(Object.assign({ token }, body)) }).then(r => r.json());
(async () => {
  const cur = await call({ action: 'sync', sinceRev: 0, changes: [] });
  if (!cur.ok) throw new Error(JSON.stringify(cur).slice(0, 200));
  const ids = new Set(fresh.map(x => x.id)), kept = [], del = [];
  for (const x of cur.changes) {
    if (x.col !== 'tasks' || x.deleted || !/^rm90-/.test(x.id)) continue;
    if ((x.updatedAt || 0) > 1) { if (ids.has(x.id)) kept.push(x.id); continue; }
    if (!ids.has(x.id)) del.push(Object.assign({}, x, { deleted: true, updatedAt: now }));
  }
  const send = fresh.filter(x => !kept.includes(x.id)).concat(del);
  const res = await call({ action: 'sync', sinceRev: cur.rev, changes: send });
  const by = {}; recs.forEach(r => { by[r.type] = (by[r.type] || 0) + 1; });
  console.log(res.ok ? `✓ ${fresh.length} مهمة (${Object.entries(by).map(([k, v]) => k + ' ' + v).join('، ')}) · انمسح قديم ${del.length} · ضلّوا لأنك عدّلتهم ${kept.length} (rev ${res.rev})` : '✗ ' + JSON.stringify(res).slice(0, 200));
})().catch(e => console.log('✗', e.message));
