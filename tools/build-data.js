// بيحوّل data/مناسبات.json و data/أفكار-محتوى.json لملف web/occasions.js تقراه الواجهة
const fs = require('fs'), path = require('path');
const R = p => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', p), 'utf8'));
const T = t => t === 'marai' ? 'shai' : t;
const SZ = { big: 'L', medium: 'M', small: 'S' };
const occ = R('مناسبات.json'), ideas = R('أفكار-محتوى.json');
const seasons = occ.events.filter(e => e.date).map(e => ({ id: e.id, d: e.date, end: e.endDate || null, n: e.name, s: SZ[e.tier] || 'S',
  t: [...new Set((e.tracks || []).map(T))], st: e.dateStatus, idea: e.idea || '', sens: e.sensitivity || null, note: e.note || '', hijri: e.hijri || null }));
const seed = ideas.ideas.map(i => ({ id: i.id, track: T(i.track), hook: i.hook, text: i.title, format: i.format, why: i.outline, effort: i.effort, occ: i.occasionIds || [], note: i.note || '' }));
const lead = occ.meta.defaultMilestonesDaysBefore;
fs.writeFileSync(path.join(__dirname, '..', 'web', 'occasions.js'),
  '// مبني تلقائياً من data/ (node tools/build-data.js)\nwindow.OCCASIONS=' + JSON.stringify(seasons) + ';\nwindow.SEED_IDEAS=' + JSON.stringify(seed) + ';\n' +
  (lead ? 'window.OCC_LEAD=' + JSON.stringify(lead) + ';\n' : ''));
console.log('occasions.js ✓', seasons.length, 'مناسبة،', seed.length, 'فكرة', lead ? JSON.stringify(lead) : '');
