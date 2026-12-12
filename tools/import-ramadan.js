// بيستورد تقويم رمضان 2027 (docs/تقويم-رمضان-2027.csv) للخادم الخاص (ورا التوكن)، مش للواجهة العامة.
//   «تحضير» ← مهام بمسارها.  «محتوى» و«إعلان» ← عناصر بتقويم المحتوى (kind:'post').
// بيمسح النسخ المستوردة قبل (r27-/p27-/rm27-) اللي ما تعدّلت، عشان الترقيم بيتغيّر بين النسخ.
// اللي إنت عدّلته (حالة، نص…) بيضل وبيتبلّغ عنه.  الاستعمال: node tools/import-ramadan.js
const fs = require('fs'), path = require('path'), R = path.join(__dirname, '..');
const t = fs.readFileSync(path.join(R, 'docs', 'تقويم-رمضان-2027.csv'), 'utf8').replace(/^﻿/, '');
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
const v = x => (x && x !== '—' ? x : '');
const FLAG = { LIC: 'ترخيص عرض/تخفيض', INF: 'مؤثرين', UGC: 'موافقة صور الناس', OFFICIAL: 'شعار وطني', MOON: 'رؤية الهلال', PDPL: 'بيانات شخصية', CLAIM: 'ادعاءات', CHECK: 'بده تحقق', GEO: 'منطقة محددة', ETIQUETTE: 'آداب رمضان' };
const now = Date.now(), track = id => (id.startsWith('TEA') ? 'shai' : 'sweets'), fresh = [];
for (const r of recs) {
  const base = { col: 'tasks', ref: r.id, track: track(r.id), campaign: 'رمضان 2027', createdAt: now, updatedAt: 1 };
  if (r.type === 'تحضير') {
    fresh.push(Object.assign(base, { id: 'rm27-' + r.id, title: r.idea, due: r.date, diff: 2,
      notes: [v(r.notes), v(r.goal) ? 'الهدف: ' + r.goal : '', v(r.flags) ? '⚠ ' + r.flags.split(',').map(x => FLAG[x.trim()] || x.trim()).join('، ') : '', 'المصدر: تقويم رمضان 2027 (' + r.id + ')'].filter(Boolean).join('\n') }));
  } else {
    fresh.push(Object.assign(base, { id: 'rm27-' + r.id, kind: 'post', postType: r.type, date: r.date, time: v(r.post_time), moment: v(r.audience_moment),
      title: r.idea, caption: v(r.caption_ar), brief: v(r.design_brief), format: v(r.format), channel: v(r.channel).split('+').join(' + '),
      phase: v(r.phase), ramadanDay: v(r.ramadan_day), tier: v(r.tier), goal: v(r.goal), utm: v(r.utm_campaign), promo: v(r.promo_code), budget: v(r.budget_sar),
      flags: v(r.flags), designDue: v(r.design_due), status: 'اقتراح', notes: v(r.notes) }));
  }
}
const api = JSON.parse(fs.readFileSync(path.join(R, 'secrets', 'config.json'), 'utf8')).api, token = fs.readFileSync(path.join(R, 'secrets', 'token.txt'), 'utf8').trim();
const call = body => fetch(api, { method: 'POST', body: JSON.stringify(Object.assign({ token }, body)) }).then(r => r.json());
(async () => {
  const cur = await call({ action: 'sync', sinceRev: 0, changes: [] });
  if (!cur.ok) throw new Error(JSON.stringify(cur).slice(0, 200));
  const freshIds = new Set(fresh.map(x => x.id)), kept = [], del = [];
  for (const x of cur.changes) {
    if (x.col !== 'tasks' || x.deleted || !/^(r27-|p27-|rm27-)/.test(x.id) || freshIds.has(x.id)) continue;
    if ((x.updatedAt || 0) > 1) kept.push(x.id + ' «' + (x.title || '') + '»'); else del.push(Object.assign({}, x, { deleted: true, updatedAt: now }));
  }
  // الجديد بـ updatedAt:1، فأي عنصر بنفس المعرّف عدّلته إنت بيضل زي ما هو
  const res = await call({ action: 'sync', sinceRev: cur.rev, changes: del.concat(fresh) });
  const n = t => fresh.filter(x => (t === 'تحضير' ? !x.kind : x.postType === t)).length;
  console.log(res.ok ? `✓ تحضير ${n('تحضير')} · محتوى ${n('محتوى')} · إعلان ${n('إعلان')} · انمسح من القديم ${del.length} (rev ${res.rev})` : '✗ ' + JSON.stringify(res).slice(0, 200));
  if (kept.length) console.log('ضلّوا لأنك عدّلتهم:', kept.join('، '));
})().catch(e => console.log('✗', e.message));
