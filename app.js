/* المنصة — تطبيق ويب واحد بدون build. البيانات محلية أولاً، وبتتزامن مع خادم Apps Script. */
(function () {
'use strict';
const CFG = window.MANASSA || {};
const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
const PREVIEW = /[?&]preview=1\b/.test(location.search);
const LS = PREVIEW ? (() => { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; } }; })() : window.localStorage;
const API = PREVIEW ? '' : LOCAL ? '/api' : CFG.API;
const COLS = ['tasks', 'ideas', 'inbox', 'numbers', 'subs', 'settings', 'seasons'];
const DAY = 864e5;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const z = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate());
const today = () => ymd(new Date());
const parseD = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const addDays = (s, n) => ymd(new Date(parseD(s).getTime() + n * DAY));
const diffDays = (a, b) => Math.round((parseD(b) - parseD(a)) / DAY);
const ageDays = ts => Math.floor((Date.now() - ts) / DAY);
const farDate = d => Math.abs(d - Date.now()) > 180 * 864e5;
const fmtDate = s => { const d = parseD(s); return d.toLocaleDateString('ar-JO-u-nu-latn', Object.assign({ weekday: 'short', day: 'numeric', month: 'long' }, farDate(d) ? { year: 'numeric' } : {})); };
const fmtDay = s => { const d = parseD(s); return d.toLocaleDateString('ar-JO-u-nu-latn', Object.assign({ day: 'numeric', month: 'long' }, farDate(d) ? { year: 'numeric' } : {})); };
const hhmm = ts => { const d = new Date(ts); return z(d.getHours()) + ':' + z(d.getMinutes()); };
const ago = ts => { const s = Math.round((Date.now() - ts) / 1000); if (s < 60) return 'قبل ' + s + ' ث'; const m = Math.round(s / 60); if (m < 60) return 'قبل ' + m + ' د'; const h = Math.round(m / 60); if (h < 24) return 'قبل ' + h + ' س'; return 'قبل ' + Math.round(h / 24) + ' يوم'; };
const haptic = { tap: () => !quiet() && navigator.vibrate && navigator.vibrate(8), ok: () => !quiet() && navigator.vibrate && navigator.vibrate([12, 40, 18]) };
const trackOf = id => TRACKS.find(t => t.id === id) || TRACKS[4];
const tintStyle = id => `--tint:${trackOf(id).color}`;

// ───────── التخزين المحلي + المزامنة ─────────
let TOKEN = LS.getItem('m.token') || '';
const DB = { rev: 0, items: {}, pending: {}, lastSync: 0 };
function loadDB() {
  try { Object.assign(DB, JSON.parse(LS.getItem('m.db') || '{}')); } catch (e) {}
  COLS.forEach(c => DB.items[c] = DB.items[c] || {});
  const cut = Date.now() - 45 * DAY;
  ['tasks', 'ideas'].forEach(c => Object.values(DB.items[c]).forEach(t => {
    if ((t.deleted || t.doneAt || t.status === 'dismissed') && (t.updatedAt || 0) < cut && !DB.pending[c + ':' + t.id]) delete DB.items[c][t.id];
  }));
}
let saveT; function saveDB() { clearTimeout(saveT); saveT = setTimeout(() => LS.setItem('m.db', JSON.stringify(DB)), 60); }
const all = col => Object.values(DB.items[col] || {}).filter(x => !x.deleted && !(col === 'tasks' && (x.kind === 'list' || x.kind === 'post')));
const lists = () => Object.values(DB.items.tasks || {}).filter(x => x.kind === 'list' && !x.deleted);
const listItems = id => all('tasks').filter(t => t.listId === id);
const activeLists = () => lists().filter(l => !l.archivedAt).sort((a, b) => (a.due || '9') < (b.due || '9') ? -1 : 1);
function put(col, obj) {
  obj.col = col; obj.id = obj.id || uid(); obj.updatedAt = Date.now(); obj.createdAt = obj.createdAt || obj.updatedAt;
  DB.items[col][obj.id] = obj; DB.pending[col + ':' + obj.id] = obj; saveDB(); queueSync(); return obj;
}
function S() { const s = DB.items.settings.main || {}; return Object.assign({}, DEFAULT_SETTINGS, s, { notif: Object.assign({}, DEFAULT_SETTINGS.notif, s.notif || {}) }); }
function setS(patch) { put('settings', Object.assign({ id: 'main' }, DB.items.settings.main || {}, patch)); applyTheme(); }
const quiet = () => S().quiet;

async function api(action, body) {
  if (PREVIEW) throw { error: 'preview' };
  if (!API) throw { error: 'no_api' };
  const r = await fetch(API, { method: 'POST', body: JSON.stringify(Object.assign({}, body || {}, { action, token: TOKEN })) });
  const j = await r.json();
  if (j && j.error === 'unauthorized' && TOKEN) { netState('auth'); }
  return j;
}
let syncing = false, syncT, NET = 'idle';
function queueSync(ms) { clearTimeout(syncT); syncT = setTimeout(doSync, ms == null ? 1200 : ms); }
async function doSync() {
  if (!TOKEN || syncing) return; syncing = true;
  const sent = Object.values(DB.pending).map(x => Object.assign({}, x));
  try {
    const r = await api('sync', { sinceRev: DB.rev, changes: sent });
    if (!r.ok) throw r;
    sent.forEach(s => { const k = s.col + ':' + s.id, p = DB.pending[k]; if (p && p.updatedAt <= s.updatedAt) delete DB.pending[k]; });
    let changed = false;
    r.changes.forEach(c => {
      const k = c.col + ':' + c.id; if (DB.pending[k] || !DB.items[c.col]) return;
      const cur = DB.items[c.col][c.id];
      if (!cur || (cur.updatedAt || 0) <= (c.updatedAt || 0)) { if (!cur || cur.updatedAt !== c.updatedAt) changed = true; DB.items[c.col][c.id] = c; }
    });
    DB.rev = r.rev; DB.lastSync = Date.now(); saveDB(); netState('ok');
    if (changed) { applyTheme(); softRender(); }
  } catch (e) { netState(e && e.error === 'unauthorized' ? 'auth' : 'off'); }
  syncing = false;
  if (Object.keys(DB.pending).length && NET === 'ok') queueSync(1500);
}
function netState(s) {
  if (NET === s) return; NET = s;
  let el = $('.net');
  const msg = s === 'off' ? 'غير متصل: التعديلات محفوظة وبتنبعت لما يرجع النت' : s === 'auth' ? 'هالجهاز مش مربوط أو انفصل. افتح الإعدادات للربط' : '';
  if (!msg) { el && el.remove(); return; }
  if (!el) { el = document.createElement('div'); el.className = 'net'; document.body.append(el); }
  el.textContent = msg;
}

// ───────── الموظفين (حالة مباشرة) ─────────
let AG_SIG = '';
let AG = { agents: {}, runs: [], catalog: [], worker: null, rawi: null, time: Date.now() };
try { AG = Object.assign(AG, JSON.parse(LS.getItem('m.ag') || '{}')); } catch (e) {}
async function pollAgents() {
  if (!TOKEN || document.hidden) return;
  try { const r = await api('agents'); if (r.ok) { r.skew = Date.now() - r.time; const sig = JSON.stringify([r.agents, r.runs, r.catalog, r.rawi && r.rawi.scannedAt, !!(r.worker && Date.now() - r.skew - r.worker.at < 90e3)]); const changed = sig !== AG_SIG; AG_SIG = sig; AG = r; LS.setItem('m.ag', JSON.stringify(r)); if (changed) softRender(); } } catch (e) { console.warn('poll', e); }
}

// وضع المعاينة: بيانات تجريبية بالذاكرة بس، بدون خادم ولا حفظ
if (PREVIEW) {
  const t = Date.now(), m = 6e4;
  AG = { time: t, skew: 0, worker: { at: t }, catalog: [], rawi: null,
    agents: { general: { state: 'working' }, 'rokn-analyst': { state: 'waiting_approval' }, creative: { state: 'done' }, 'shai-studio': { state: 'failed' } },
    runs: [
      { id: 'demo-3', agent: 'creative', title: '10 أفكار بوستات لشاي مرعي', state: 'done', startedAt: t - 26 * 36e5, endedAt: t - 26 * 36e5 + 11 * m, cost: 0.84, tokens: 61000, result: 'جهّزت 10 أفكار، وانحفظت بالأفكار.', log: [{ t: t - 26 * 36e5, k: 'start', s: 'بلّش' }, { t: t - 26 * 36e5 + 11 * m, k: 'done', s: 'خلّص' }] },
      { id: 'demo-4', agent: 'shai-studio', title: 'تصدير قالب بوست الشهر', state: 'failed', startedAt: t - 5 * 36e5, endedAt: t - 5 * 36e5 + 2 * m, cost: 0.05, error: 'الملف «قالب-ديسمبر.psd» مش موجود بالمجلد', log: [{ t: t - 5 * 36e5, k: 'read', s: 'بيدوّر على القالب' }, { t: t - 5 * 36e5 + 2 * m, k: 'warn', s: 'فشل: الملف مش موجود' }] },
      { id: 'demo-2', agent: 'rokn-analyst', title: 'تحليل أرقام الأسبوع', state: 'waiting_approval', startedAt: t - 40 * m, endedAt: t - 31 * m, cost: 0.42, tokens: 38000, blockReason: 'بدي موافقتك أبعت الملخّص لفريق ركن الحلويات', result: 'الوصول ▲12٪، الطلبات ▼4٪. أقوى بوست: الكنافة الجمعة.', log: [{ t: t - 40 * m, k: 'read', s: 'قرأ أرقام الأسبوع' }, { t: t - 33 * m, k: 'write', s: 'كتب الملخّص' }, { t: t - 31 * m, k: 'ask', s: 'ناطر موافقتك' }] },
      { id: 'demo-1', agent: 'general', title: 'ترتيب ملاحظات البورتفوليو', state: 'working', startedAt: t - 4 * m, lastEventAt: t - 20e3, now: 'بيرتّب الملاحظات حسب الأهمية', stepIndex: 2, stepTotal: 4, log: [{ t: t - 4 * m, k: 'start', s: 'بلّش' }, { t: t - 3 * m, k: 'read', s: 'قرأ ملف الملاحظات' }, { t: t - 20e3, k: 'write', s: 'بيكتب «ترتيب-البورتفوليو.md»' }] }
    ] };
  AG.agents.general.now = 'بيرتّب الملاحظات حسب الأهمية';
  setInterval(() => { AG.worker.at = Date.now(); }, 15e3);
}
function seedPreviewPosts() {
  const d = n => { const x = new Date(); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
  [{ id: 'demo-p1', date: d(3), time: '19:00', title: 'بوست تشويق: «شي جديد جاي»', caption: 'شي حلو جاي… استنونا [التاريخ]', brief: 'خلفية داكنة، صنف واحد بإضاءة جانبية', format: 'صورة', channel: 'انستغرام', phase: 'تشويق', status: 'اقتراح', flags: 'CHECK', designDue: d(1), goal: 'وصول' },
   { id: 'demo-p2', date: d(6), time: '13:30', title: 'كاروسيل: 3 أصناف الأكثر طلباً', caption: 'جرّبتوهم؟ اختاروا المفضل بالتعليقات', brief: '3 شرائح، صنف بكل شريحة', format: 'كاروسيل', channel: 'انستغرام + تيك توك', phase: 'تشويق', status: 'بالتصميم', designDue: d(2), goal: 'تفاعل', moment: 'بعد صلاة الجمعة' },
   { id: 'demo-p3', date: d(10), time: '19:00', postType: 'إعلان', title: 'تعزيز بوست الطلب المسبق', caption: 'اطلب بدري وارتاح', brief: 'نفس تصميم البوست الأصلي بمقاس 9:16', format: 'ستوري', channel: 'انستغرام', phase: 'تشويق', status: 'اقتراح', designDue: d(5), goal: 'طلبات', promo: 'DEMO1', budget: '[الميزانية]', flags: 'GEO' }]
    .forEach(p => { DB.items.tasks = DB.items.tasks || {}; DB.items.tasks[p.id] = Object.assign({ col: 'tasks', kind: 'post', track: 'sweets', updatedAt: 1, createdAt: Date.now() }, p); });
  DB.items.settings = DB.items.settings || {};
  DB.items.settings.outputs = { col: 'settings', id: 'outputs', root: 'C:\\مثال\\مساحات العمل', updatedAt: 1, items: [
    { id: 'demo-o1', track: 'sweets', title: 'داشبورد ركن الحلويات', rel: 'ركن-الحلويات/داشبورد', entry: 'index.html', kind: 'html', files: 1, at: Date.now() - 36e5 },
    { id: 'demo-o2', track: 'shai', title: 'تصاميم شاي مرعي · يناير 2027', rel: 'شاي-مرعي/يناير-2027', entry: 'index.html', kind: 'html', files: 151, at: Date.now() - 2 * 36e5 }] };
}
const crew = () => (AG.catalog && AG.catalog.length ? AG.catalog : DEFAULT_CREW);
const workerOnline = () => AG.worker && (Date.now() - (AG.skew || 0) - AG.worker.at) < 90e3;
function agentState(id) {
  if (!workerOnline()) return 'offline';
  const a = AG.agents[id]; return (a && a.state) || 'idle';
}
const STATE_NAME = { idle: 'فاضي', working: 'شغّال', waiting_approval: 'ناطر موافقتك', blocked: 'معلّق', failed: 'فشل', done: 'خلّص', stopped: 'متوقف', queued: 'بالدور', offline: 'اللابتوب مش متصل' };
const KIND_ICON = { read: '🔍', write: '✎', build: '⚙', check: '✓', ask: '؟', warn: '⚠', start: '▶', say: '💬', done: '✔', web: '🌐' };
async function sendCmd(kind, agent, text, extra) {
  try {
    const r = await api('cmd', Object.assign({ kind, agent, text }, extra || {}));
    if (!r.ok) throw r;
    toast(kind === 'run' || kind === 'ideas' ? 'وصل الأمر للطاقم ✓' : 'تم ✓');
    setTimeout(pollAgents, 1500); return r.command;
  } catch (e) { toast('ما وصل الأمر: ' + (e.error === 'preview' ? 'هاي معاينة، الأوامر معطّلة' : e.error === 'no_api' ? 'الخادم مش مضبوط' : 'تأكد من النت')); }
}

// ───────── الألعاب الذكية ─────────
// المهمة المخططة لقدّام ما بتصير «حفرية» إلا بعد ما يفوت موعدها بـ 21 يوم
const digAge = t => t.due ? Math.max(0, Math.min(ageDays(t.createdAt), diffDays(t.due, today()))) : ageDays(t.createdAt);
const estOf = t => t.est || [0, 30, 60, 120][t.diff || 1] || 30;
const fmtMins = m => m < 60 ? m + ' د' : (Math.round(m / 30) / 2) + ' س';
function isDig(t) { return !t.doneAt && !t.deleted && (digAge(t) >= 21 || (t.postponed || 0) >= 3); }
function digMult(t) { const a = digAge(t); return a >= 180 ? 3 : a >= 90 ? 2 : a >= 30 ? 1.5 : (t.postponed || 0) >= 3 ? 1.5 : 1; }
function baseXP(t) { return (DIFF.find(d => d.v === (t.diff || 1)) || DIFF[0]).xp; }
function taskXP(t) {
  if (t.doneAt) return Math.round(baseXP(t) * (t.mult || 1));
  if (t.startedAt) return Math.round(baseXP(t) / 2);
  return 0;
}
function trackXP(id) { return all('tasks').filter(t => t.track === id).reduce((s, t) => s + taskXP(t), 0); }
function levelOf(xp) { let n = 0, need = 100, acc = 0; while (xp >= acc + need && n < LEVELS.length - 1) { acc += need; n++; need = 100 + n * 100; } return { n, name: LEVELS[n], into: xp - acc, need, f: Math.min(1, (xp - acc) / need) }; }
function activeDays() { const s = new Set(); Object.values(DB.items.tasks).forEach(t => { if (t.doneAt) s.add(ymd(new Date(t.doneAt))); if (t.startedAt) s.add(ymd(new Date(t.startedAt))); }); return s; }
function streak() {
  const days = activeDays(); let n = 0, freeze = 2, rest = -99;
  for (let i = 0; i < 400; i++) {
    const d = addDays(today(), -i);
    if (days.has(d)) n++;
    else if (i === 0) continue;
    else if (i - rest > 6) rest = i;            // يوم راحة أسبوعي مجاني
    else if (freeze > 0) freeze--;               // تجميد (2)
    else break;
  }
  return n;
}
const doneCount = (from) => Object.values(DB.items.tasks).filter(t => t.doneAt && t.doneAt >= from).length;

// ───────── المهام ─────────
const openTasks = () => all('tasks').filter(t => !t.doneAt);
const todayTasks = () => all('tasks').filter(t => t.today === today()).sort((a, b) => (a.order == null ? 9e15 : a.order) - (b.order == null ? 9e15 : b.order) || a.createdAt - b.createdAt);
function suggestions() {
  const td = today();
  return openTasks().filter(t => t.today !== td).map(t => {
    let sc = 0;
    if (t.due) { const d = diffDays(td, t.due); sc += d < 0 ? 100 : d <= 2 ? 60 - d * 10 : Math.max(0, 30 - d); }
    sc += (t.postponed || 0) * 6 + Math.min(20, ageDays(t.createdAt) / 3);
    if (['شغّال', 'مراجعة', 'موافقة'].includes(t.stage)) sc += 15;
    return { t, sc };
  }).sort((a, b) => b.sc - a.sc).slice(0, 4).map(x => x.t);
}
function heavyTask() { return openTasks().filter(t => (t.diff || 1) >= 2 || (t.postponed || 0) > 0).sort((a, b) => ((b.postponed || 0) * 10 + ageDays(b.createdAt)) - ((a.postponed || 0) * 10 + ageDays(a.createdAt)))[0]; }
function completeTask(id, el) {
  const t = DB.items.tasks[id]; if (!t || t.doneAt) return;
  const wasDig = isDig(t);
  t.mult = wasDig ? digMult(t) : 1; t.wasDig = wasDig; t.doneAt = Date.now(); t.stage = 'تسليم';
  const before = levelOf(trackXP(t.track) - taskXP(t));
  put('tasks', t); haptic.ok(); sound('done');
  toastUndo('خلصت «' + (t.title.length > 28 ? t.title.slice(0, 28) + '…' : t.title) + '»', () => { t.doneAt = null; t.stage = 'جاهز'; delete t.mult; delete t.wasDig; put('tasks', t); render(); });
  const xp = taskXP(t);
  if (el) { el.classList.add('doing'); setTimeout(() => el.classList.add('leaving'), 10); }
  const target = $('[data-xp-target="' + t.track + '"]') || $('#tabs a[href="#/tracks"]');
  setTimeout(() => { if (el) flyXP(el, target, '+' + xp); }, 450);
  const after = levelOf(trackXP(t.track));
  setTimeout(() => {
    if (after.n > before.n) titleCard('ترقية · ' + trackOf(t.track).name, 'صرت «' + after.name + '»');
    else if (wasDig && ageDays(t.createdAt) >= 60) titleCard('مشهد ' + doneCount(0) + ': استخراج', '«' + t.title + '» انقفلت بعد ' + ageDays(t.createdAt) + ' يوم');
    else if (t.today === today() && todayTasks().length >= 2 && todayTasks().every(x => x.doneAt)) titleCard('خلّصت أولويات اليوم', 'شغل نظيف. بدك وحدة كمان؟ شوف «مقترح لليوم»');
    else if (doneCount(0) % 7 === 0) titleCard('مشهد ' + doneCount(0), 'إيقاع ثابت. كمّل هيك');
    render();
  }, 950);
}
function flyXP(fromEl, toEl, text) {
  if (!fromEl || !toEl || quiet()) return;
  const a = fromEl.getBoundingClientRect(), b = toEl.getBoundingClientRect();
  const n = Object.assign(document.createElement('div'), { className: 'xp-fly', textContent: text });
  document.body.append(n);
  const an = n.animate([{ transform: `translate(${a.x + a.width / 2}px,${a.y + 10}px) scale(1)`, opacity: 1 }, { transform: `translate(${b.x + b.width / 2}px,${b.y}px) scale(.6)`, opacity: .2 }], { duration: 520, easing: 'cubic-bezier(.2,.8,.2,1)' });
  an.onfinish = () => n.remove();
}
function titleCard(small, big) {
  if (quiet()) return toast(big);
  const d = document.createElement('div'); d.className = 'title-card'; d.innerHTML = `<div><small>${esc(small)}</small><b>${esc(big)}</b></div>`;
  d.onclick = () => d.remove(); document.body.append(d); setTimeout(() => d.remove(), 2700);
}
function clapper(text) {
  if (quiet()) return;
  const d = document.createElement('div'); d.className = 'clapper'; d.innerHTML = `<div class="board">${esc(text)}</div>`;
  document.body.append(d); sound('clap'); setTimeout(() => d.remove(), 760);
}
let actx; function sound(kind) {
  if (!S().sound || quiet()) return;
  try {
    actx = actx || new AudioContext(); const o = actx.createOscillator(), g = actx.createGain();
    const f = { done: [660, 990], clap: [180, 90], tap: [440, 440], alert: [520, 780] }[kind] || [440, 440];
    o.frequency.setValueAtTime(f[0], actx.currentTime); o.frequency.exponentialRampToValueAtTime(f[1], actx.currentTime + .12);
    g.gain.setValueAtTime(.12, actx.currentTime); g.gain.exponentialRampToValueAtTime(.001, actx.currentTime + .22);
    o.connect(g).connect(actx.destination); o.start(); o.stop(actx.currentTime + .25);
  } catch (e) {}
}

// ───────── الثيم ─────────
function W(k) { return (THEMES[S().theme] || THEMES.cinema).w[k] || THEMES.cinema.w[k] || k; }
function applyTheme() {
  const th = THEMES[S().theme] || THEMES.cinema, r = document.documentElement;
  for (const k in th.vars) r.style.setProperty('--' + k, th.vars[k]);
  r.dataset.theme = S().theme; r.dataset.quiet = S().quiet ? '1' : '0';
  const m = $('meta[name=theme-color]'); if (m) m.content = th.vars.bg;
}

// ───────── التوجيه والعرض ─────────

// ───────── أيقونات SVG موحّدة (خط 1.75) بدل الإيموجي ─────────
const IC = {
  warn: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  stop: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
  pick: '<path d="M14.5 6.5 4 17l3 3 10.5-10.5"/><path d="M9 4c4-1.5 8.5-.5 11 2-2.5-1-6-1-8.5.5M20 15c1.5-4 .5-8.5-2-11 1 2.5 1 6-.5 8.5"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  belloff: '<path d="M8.7 3A6 6 0 0 1 18 8c0 2.7.4 4.6 1 6M17 17H3s3-2 3-9c0-.8.1-1.5.4-2.2"/><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0M2 2l20 20"/>',
  film: '<rect x="3.5" y="9.5" width="17" height="10.5" rx="1.5"/><path d="M3.5 9.5 19 5.3l-.9-3.1L3 6.4z"/><path d="m7.6 5.3 2 3M12.6 3.9l2 3"/>',
  spark: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15v4M17 17h4M5 3v3M3.5 4.5h3"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  clock: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2M5 3 2 6M19 3l3 3"/>',
  timer: '<circle cx="12" cy="14" r="7.5"/><path d="M12 10v4M10 2h4"/>',
  hourglass: '<path d="M6 2h12M6 22h12M7 2v4a5 5 0 0 0 10 0V2M7 22v-4a5 5 0 0 1 10 0v4"/>',
  flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.4-.5-2-1-3-1.1-2.1-.2-4 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.2.4-2.3 1-3.2.4 1.3 1.4 2.7 2.5 2.7z"/>',
  bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1 2v.2h5.2v-.2c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>',
  flag: '<path d="M4 22V4M4 4h13l-2 4 2 4H4"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  chart: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
  bars: '<path d="M3 21h18M7 17V9M12 17V5M17 17v-5"/>',
  cal: '<rect x="3" y="4.5" width="18" height="16.5" rx="2"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
  box: '<rect x="4.5" y="4.5" width="15" height="15" rx="2"/>',
  relic: '<path d="M9 3h6M10 3v3.5c-3 1.3-5 4.2-5 7.5 0 3.9 3.1 7 7 7s7-3.1 7-7c0-3.3-2-6.2-5-7.5V3"/><path d="M6 13h12"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M21.5 20a6.5 6.5 0 0 0-4-6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  phone: '<rect x="6.5" y="2" width="11" height="20" rx="2"/><path d="M11 18h2"/>',
  bot: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 8V4M9 13h.01M15 13h.01M9.5 16.5h5"/><circle cx="12" cy="3.5" r="1"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  play: '<path d="M7 4.5v15l12-7.5z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.7 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.5 5.7 3.5 9s-1 6.3-3.5 9c-2.5-2.7-3.5-5.7-3.5-9s1-6.3 3.5-9z"/>',
  archive: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 13h4"/>',
  laptop: '<rect x="4" y="4.5" width="16" height="11" rx="1.5"/><path d="M2 19.5h20"/>',
  radar: '<circle cx="12" cy="12" r="2"/><path d="M16.2 7.8a6 6 0 0 1 0 8.4M7.8 16.2a6 6 0 0 1 0-8.4M19 5a10 10 0 0 1 0 14M5 19A10 10 0 0 1 5 5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  file: '<path d="M14 2.5H6.5a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V8z"/><path d="M14 2.5V8h5.5M8.5 13h7M8.5 17h5"/>',
  landmark: '<path d="M3 21h18M4 10h16M12 3 3.5 8h17zM6 10v8M10 10v8M14 10v8M18 10v8"/>',
  zap: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
  cup: '<path d="M4 9h13v5a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6z"/><path d="M17 11h1.5a2.5 2.5 0 0 1 0 5H17M8 3c0 1.5 1 1.5 1 3M12 3c0 1.5 1 1.5 1 3"/>',
  clip: '<path d="m20.5 11.5-8.3 8.3a5 5 0 0 1-7-7l8.3-8.3a3.3 3.3 0 0 1 4.7 4.7l-8.3 8.3a1.7 1.7 0 0 1-2.4-2.4l7.7-7.7"/>',
  wallet: '<path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4"/><path d="M21 9h-5a3 3 0 0 0 0 6h5z"/>',
  palette: '<path d="M12 21a9 9 0 1 1 9-9c0 2.5-2 3.5-3.5 3.5H16a2 2 0 0 0-1.5 3.3c.6.7.2 2.2-2.5 2.2z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10.5" cy="7" r="1"/><circle cx="15" cy="7.5" r="1"/>',
  planet: '<circle cx="12" cy="12" r="5"/><path d="M7.4 9.9C3.6 11.8 1.6 13.9 2.3 15.2c1 1.8 6.4.6 12-2.6s9.4-7 8.4-8.8c-.6-1.1-3.1-1.1-6.4-.1"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  trend: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  pen: '<path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
  calm: '<path d="M7 20h10M12 20v-6M8 14h8a4 4 0 0 0 0-8 5 5 0 0 0-9.5-1A4 4 0 0 0 8 14z"/>'
};
const EMO = { '⚠': 'warn', '⛔': 'stop', '⛏': 'pick', '🔔': 'bell', '🔕': 'belloff', '🎞': 'film', '🎬': 'film', '✨': 'spark', '✔': 'check', '✅': 'check', '⏰': 'clock', '⏱': 'timer', '⏳': 'hourglass', '🔥': 'flame', '💡': 'bulb', '🏁': 'flag', '⚙': 'gear', '📈': 'trend', '📊': 'bars', '📅': 'cal', '🗓': 'cal', '⬜': 'box', '🏺': 'relic', '👥': 'users', '👤': 'user', '📱': 'phone', '📲': 'phone', '🤖': 'bot', '🔍': 'search', '▶': 'play', '⏸': 'pause', '💬': 'chat', '🌐': 'globe', '🗄': 'archive', '💻': 'laptop', '🛰': 'radar', '➕': 'plus', '📄': 'file', '🏛': 'landmark', '🏃': 'zap', '⚡': 'zap', '🍵': 'cup', '📎': 'clip', '💰': 'wallet', '🎨': 'palette', '🪐': 'planet', '🤔': 'help', '🧭': 'compass', '🗂': 'archive', '🩺': 'gear', '✓': 'check', '✕': 'x', '✎': 'pen', '↻': 'refresh' };
const EMO_SRC = '(' + Object.keys(EMO).join('|') + ')\\uFE0F?';
const EMO_T = new RegExp(EMO_SRC, 'u');
const svgOf = k => '<svg class="i" viewBox="0 0 24 24" aria-hidden="true">' + IC[k] + '</svg>';
function iconify(root) {
  if (!root) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => /^(OPTION|TEXTAREA|SCRIPT|STYLE|TITLE)$/.test(n.parentNode.nodeName) || !EMO_T.test(n.nodeValue) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  const nodes = []; while (w.nextNode()) nodes.push(w.currentNode);
  nodes.forEach(n => { const t = document.createElement('template'); t.innerHTML = esc(n.nodeValue).replace(new RegExp(EMO_SRC, 'gu'), (m, e) => svgOf(EMO[e])); n.replaceWith(t.content); });
}
const TI = {
  home: '<rect x="3.5" y="9.5" width="17" height="10.5" rx="1.5"/><path d="M3.5 9.5 19 5.3l-.9-3.1L3 6.4z"/><path d="m7.6 5.3 2 3M12.6 3.9l2 3"/>',
  tracks: '<path d="M3 7.5A2 2 0 0 1 5 5.5h4l2 2h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  crew: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M21.5 20a6.5 6.5 0 0 0-4-6"/>',
  seasons: '<circle cx="12" cy="12" r="5"/><path d="M7.4 9.9C3.6 11.8 1.6 13.9 2.3 15.2c1 1.8 6.4.6 12-2.6s9.4-7 8.4-8.8c-.6-1.1-3.1-1.1-6.4-.1"/>',
  ideas: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.6 10.8c.6.5 1 1.2 1 2v.2h5.2v-.2c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>',
  more: '<path d="M4 7h16M4 12h16M4 17h16"/>'
};
const svgI = k => '<svg viewBox="0 0 24 24" aria-hidden="true">' + TI[k] + '</svg>';
const TABS = [['home'], ['tracks'], ['crew'], ['seasons'], ['ideas']];
const ALIAS = { week: 'review', weekly: 'review', reports: 'numbers', excavations: 'digs', credit: 'usage', employees: 'crew', settings2: 'settings' };
function route() { const h = (location.hash || '#/home').slice(2).split('/'); const n = h[0] || 'home'; return { name: ALIAS[n] || n, arg: decodeURIComponent(h[1] || '') }; }
function renderTabs() {
  const r = route().name, waiting = crew().filter(a => agentState(a.id) === 'waiting_approval').length;
  const on = n => n === r || (n === 'tracks' && r === 'track') || (n === 'crew' && (r === 'agent' || r === 'run'));
  $('#tabs').innerHTML = TABS.map(([n]) => `<a href="#/${n}" class="${on(n) ? 'on' : ''}"><span class="ic">${svgI(n)}</span>${W(n)}${n === 'crew' && waiting ? `<span class="badge">${waiting}</span>` : ''}</a>`).join('')
    + `<a href="#/more" class="${['more', 'digs', 'stats', 'inbox', 'settings', 'numbers', 'review', 'usage', 'health', 'content'].includes(r) ? 'on' : ''}"><span class="ic">${svgI('more')}</span>${W('more')}</a>`;
}
let lastRoute = '';
function render() {
  if (!TOKEN && !LOCAL_TOKENLESS()) { $('#main').innerHTML = viewPair(); $('#tabs').innerHTML = ''; $('#fab').classList.add('hide'); startPairPoll(); return; }
  $('#fab').classList.remove('hide');
  const r = route(), fn = VIEWS[r.name] || VIEWS.notfound;
  const key = r.name + '/' + r.arg;
  const main = $('#main');
  main.innerHTML = fn(r.arg); main.dataset.view = r.name;
  if (key !== lastRoute) { main.classList.remove('view-enter'); void main.offsetWidth; main.classList.add('view-enter'); window.scrollTo(0, 0); lastRoute = key; }
  document.body.style.setProperty('--tint', r.name === 'track' ? trackOf(r.arg).color : r.name === 'agent' ? trackOf((crew().find(a => a.id === r.arg) || {}).track).color : 'transparent');
  renderTabs(); afterRender(r); iconify(main);
}
function softRender() {
  const ae = document.activeElement, main = $('#main');
  if (ae && main.contains(ae) && /INPUT|TEXTAREA|SELECT/.test(ae.tagName)) {
    const tmp = document.createElement('div'); tmp.innerHTML = (VIEWS[route().name] || VIEWS.home)(route().arg);
    $$('[data-live]', main).forEach(el => { const n = tmp.querySelector('[data-live="' + el.dataset.live + '"]'); if (n && n.innerHTML !== el.innerHTML) el.innerHTML = n.innerHTML; });
    renderTabs(); iconify(main); return;
  }
  const keep = {}; $$('#main input[id],#main textarea[id]').forEach(i => { if (i.type !== 'checkbox' && i.value) keep[i.id] = i.value; });
  const y = window.scrollY, logEl = $('.log'), atEnd = logEl ? logEl.scrollHeight - logEl.scrollTop - logEl.clientHeight < 40 : true, logTop = logEl && logEl.scrollTop;
  render(); window.scrollTo(0, y);
  for (const id in keep) { const i = document.getElementById(id); if (i && !i.value) i.value = keep[id]; }
  const nl = $('.log'); if (nl) nl.scrollTop = atEnd ? nl.scrollHeight : logTop;
}
const LOCAL_TOKENLESS = () => PREVIEW;
function afterRender(r) {
  const tl = $('.tl'); if (tl && !tl.dataset.done) { tl.dataset.done = 1; }
  const lg = $('.log'); if (lg && !lg.dataset.init) { lg.dataset.init = 1; lg.scrollTop = lg.scrollHeight; }
  if (r.name === 'ideas') bindDeck();
  if (r.name === 'digs') bindDust();
  const film = $('.film [data-s="active"],.film [data-s="blocked"]'); if (film) film.scrollIntoView({ block: 'nearest', inline: 'center' });
}

// ───────── قطع مشتركة ─────────
function taskCard(t, opts) {
  opts = opts || {};
  const tr = trackOf(t.track), late = t.due && t.due < today() && !t.doneAt;
  const meta = [];
  if (opts.showTrack) meta.push(`<span class="chip"><i class="dot"></i>${esc(tr.name)}</span>`);
  if (t.due) meta.push(`<span class="chip">⏰ ${late ? 'فات موعدها' : esc(fmtDate(t.due))}</span>`);
  if (t.est) meta.push(`<span class="chip">≈ ${fmtMins(t.est)}</span>`);
  if (t.who) meta.push(`<span class="chip">👤 ${esc(t.who)}</span>`);
  if (t.waitingOn) meta.push(`<span class="chip">⏳ ناطر ${esc(t.waitingOn)}</span>`);
  if (t.postponed) meta.push(`<span class="chip">↷ ${t.postponed}</span>`);
  if (isDig(t)) meta.push(`<span class="chip" style="color:var(--dust)">⛏ ×${digMult(t)}</span>`);
  return `<div class="task" style="${tintStyle(t.track)}" data-task="${t.id}">
    <button class="check" data-act="done" data-id="${t.id}" aria-label="خلصت"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></button>
    <div class="grow" data-act="edit" data-id="${t.id}"><div class="tt">${esc(t.title)}</div>${t.firstStep ? `<div class="fs">أول خطوة: ${esc(t.firstStep)}</div>` : ''}${meta.length ? `<div class="meta">${meta.join('')}</div>` : ''}</div>
  </div>`;
}
function avatar(a, sz) {
  const s = agentState(a.id);
  return `<a class="av" href="#/agent/${a.id}" data-s="${s}" style="${tintStyle(a.track)};--sz:${sz || 40}px" title="${esc(a.name)} · ${STATE_NAME[s]}">${a.icon || '◉'}</a>`;
}
const vu = still => `<span class="vu ${still ? 'still' : ''}">${[0, 1, 2, 3, 4, 5, 6].map(i => `<i style="--i:${i}"></i>`).join('')}</span>`;
function creditInfo() {
  const now = new Date(), next = new Date(now); next.setHours(20, 0, 0, 0); if (next <= now) next.setDate(next.getDate() + 1);
  const left = next - now, p = Math.round((1 - left / DAY) * 100), h = Math.floor(left / 36e5), m = Math.round((left % 36e5) / 6e4);
  return { p, txt: h ? `${h} س و${m} د` : `${m} دقيقة` };
}

// ───────── الشاشات ─────────
const VIEWS = {};
VIEWS.home = function () {
  const td = today(), d = new Date(), doy = Math.floor((d - new Date(d.getFullYear(), 0, 0)) / DAY);
  const tt = todayTasks(), open = tt.filter(t => !t.doneAt), done = tt.filter(t => t.doneAt);
  const hour = d.getHours(), greet = hour < 12 ? 'صباح الخير' : hour < 18 ? 'نهارك سعيد' : 'مساء الخير';
  const cr = creditInfo(), st = streak();
  const planned = LS.getItem('m.plan') === td || tt.length > 0;
  const seg = i => { const t = tt[i]; return t && t.doneAt ? 1 : (planned && i === 0 ? .15 : 0); };
  const waiting = AG.runs.filter(r => r.state === 'waiting_approval');
  const sugg = open.length < 3 ? suggestions() : [];
  const heavy = heavyTask(), digs = openTasks().filter(isDig);
  const season = upcomingSeasons().find(x => x.d >= td && !isRunning(x)) || upcomingSeasons()[0];
  const pushOK = LS.getItem('m.push') === '1' && 'Notification' in window && Notification.permission === 'granted';
  return `
  <div class="slate"><div class="clapmini"><b>${doy}</b></div>
    <div class="grow"><h1>${greet} ${W('you')}</h1><div class="muted small">${esc(fmtDate(td))} · <bdi class="nowrap">${done.length}/${Math.max(3, tt.length)}</bdi></div></div>
    <button class="icon-btn" data-act="search" aria-label="بحث (Ctrl+K)" title="بحث (Ctrl+K)">🔍</button><a class="icon-btn" href="#/inbox" aria-label="الإشعارات">${pushOK ? '🔔' : '🔕'}</a></div>
  <div data-live="crew"><div class="row between">${(() => { const st = crew().map(a => agentState(a.id)), w = st.filter(x => x === 'working').length, q = st.filter(x => x === 'waiting_approval').length, f = st.filter(x => x === 'failed').length, off = st.every(x => x === 'offline');
    const lab = off ? 'اللابتوب مش متصل' : [w && w + ' شغّال', q && q + ' ناطر ردّك', f && f + ' ما زبط'].filter(Boolean).join('، ') || 'كلهم فاضيين';
    return `<a class="crew-pill" href="#/crew" aria-label="${W('crew')}: ${lab}" title="${lab}">${W('crew')}${off ? '<span class="faint small">· مش متصل</span>' : (w || q || f) ? [[w, 'on'], [q, 'ask'], [f, 'bad']].filter(x => x[0]).map(([n, c]) => `<span class="crew-n"><i class="crew-dot ${c}"></i>${n}</span>`).join('') : '<span class="faint small">· فاضيين</span>'}</a>`; })()}
    <div class="credit"><div class="ring-wrap" style="width:28px;height:28px"><div class="ring" style="--p:${cr.p};width:28px;--tint:var(--accent)"></div></div><span>باقي لـ 8: ${cr.txt}</span></div></div></div>
  ${activeLists().filter(l => listUrgency(l).lvl >= 1).slice(0, 2).map(l => `<a href="#/track/personal" style="text-decoration:none;display:block">${listCard(l, true)}</a>`).join('')}
  ${!pushOK && !PREVIEW ? `<div class="banner info"><span>🔔</span><span class="grow">الإشعارات مش مفعّلة على هالجهاز.</span><a class="btn sm" href="#/settings">فعّلها</a></div>` : ''}
  ${weekStrip()}
  <div class="daybar">${[0, 1, 2].map(i => `<i style="--f:${seg(i)}"></i>`).join('')}</div>
  <div class="home-cols"><div class="home-main">
  <div class="section-h"><h2>${W('today')}</h2><span class="faint small">${open.length ? '≈ ' + fmtMins(open.reduce((a, t) => a + estOf(t), 0)) + ' شغل' + (st ? ' · ' : '') : ''}${st ? '🔥 ' + st + ' يوم' : ''}</span></div>
  ${tt.length ? tt.map((t, i) => prioCard(t, i)).join('') : `<div class="empty">ما اخترت أولويات لليوم. اختار من المقترح تحت (3 بالكثير).</div>`}
  ${sugg.length && tt.length < 3 ? `<div class="section-h"><h3 class="muted">مقترح لليوم</h3></div>${sugg.map(t => `<div class="task" style="${tintStyle(t.track)}"><div class="grow" data-act="edit" data-id="${t.id}"><div class="tt">${esc(t.title)}</div><div class="fs">${esc(trackOf(t.track).name)}${t.due ? ' · ' + esc(fmtDate(t.due)) : ''}</div></div><button class="btn sm" data-act="pick" data-id="${t.id}">+ لليوم</button></div>`).join('')}` : ''}
  ${!openTasks().length ? `<div class="empty" style="margin-top:12px">ما في مهام لسا. اضغط <b>+</b> وزيد أول مهمة، أو ابدأ من <a href="#/digs">${W('digs')}</a>.</div>` : ''}
  <div data-live="waiting">${waiting.length ? `<div class="section-h"><h2>ناطر ردّك</h2></div>${waiting.map(r => `<a class="agent" href="#/agent/${r.agent}" style="${tintStyle((crew().find(a => a.id === r.agent) || {}).track)};border-color:var(--accent)"><div class="row"><b class="grow">${esc((crew().find(a => a.id === r.agent) || {}).name || r.agent)}</b><span class="state-chip" data-s="waiting_approval"><i></i>ناطر موافقتك</span></div><div class="now">${esc(r.blockReason || r.now || r.title)}</div></a><div class="row" style="gap:8px;margin:-4px 0 10px"><button class="btn sm primary grow" data-act="approve" data-agent="${r.agent}" data-run="${r.id}">اعتمد</button><a class="btn sm grow" href="#/agent/${r.agent}">ملاحظة</a></div>`).join('')}` : ''}</div>
  </div><aside class="home-side">
  ${timeline()}${aiCard()}
  <div class="grid-2">
  ${heavy ? `<div><div class="section-h"><h2>${W('heavy')}</h2><span class="faint small">5 دقايق بس</span></div>
    <div class="prio" style="${tintStyle(heavy.track)}"><div class="tt">${esc(heavy.title)}</div><div class="fs">${heavy.firstStep ? 'أول خطوة: <b>' + esc(heavy.firstStep) + '</b>' : 'اكتب أول خطوة صغيرة'} · تأجلت ${heavy.postponed || 0} مرة</div>
    <div class="acts"><button class="btn primary" data-act="five" data-id="${heavy.id}">ابدأ 5 دقايق</button><button class="btn" data-act="edit" data-id="${heavy.id}">قسّمها</button></div></div></div>` : ''}
  <div>${season ? `<div class="section-h"><h2>أقرب موسم</h2><a href="#/seasons">الكل</a></div>${seasonCard(season)}` : ''}
  ${digs.length ? `<div class="section-h"><h2>${W('digs')}</h2><a href="#/digs">افتح الموقع</a></div><a class="relic" href="#/digs" style="display:block;text-decoration:none"><span class="age">${digs.length} قطعة مدفونة · أقدمها ${Math.max(...digs.map(t => ageDays(t.createdAt)))} يوم</span><div class="small muted">كل قطعة بتنطلع إلها نقاط مضاعفة</div></a>` : ''}</div>
  </div></aside></div>`;
};
function prioCard(t, i) {
  const done = !!t.doneAt;
  return `<div class="prio ${done ? 'doing' : ''}" style="${tintStyle(t.track)}" data-task="${t.id}">${!done && todayTasks().filter(x => !x.doneAt).length > 1 ? `<button class="num drag-h" data-drag="${t.id}" aria-label="اسحب لترتيب الأولوية (أو الأسهم)" title="اسحب لترتيبها">⠿ ${i + 1}</button>` : `<span class="num">${i + 1}</span>`}
    <div class="tt">${done ? '✓ ' : ''}${esc(t.title)}</div>
    <div class="fs">${t.firstStep ? 'أول خطوة: <b>' + esc(t.firstStep) + '</b>' : '<span class="faint">بدها أول خطوة واضحة</span>'} · <span class="faint">${esc(trackOf(t.track).name)}</span></div>
    ${done ? `<div class="small muted">خلصت ${hhmm(t.doneAt)} · +${taskXP(t)} نقطة</div>` : `<div class="acts"><button class="btn primary" data-act="focus" data-id="${t.id}">🎬 ${W('start')}</button><button class="btn ok" data-act="done-prio" data-id="${t.id}">✓ ${W('done')}</button><button class="btn ghost" data-act="postpone" data-id="${t.id}">${W('postpone')}</button></div>`}</div>`;
}
function timeline() {
  const td = today(), days = Array.from({ length: 14 }, (_, i) => addDays(td, i)), tasks = all('tasks');
  const seasonsBy = {}; allSeasons().forEach(s => seasonsBy[s.d] = s);
  const now = new Date(), frac = (now.getHours() * 60 + now.getMinutes()) / 1440;
  const lane = (tr, d) => {
    const items = tasks.filter(t => t.track === tr.id && ((t.due === d) || (d === td && t.due && t.due < td && !t.doneAt) || (d === td && t.today === td && !t.due)));
    return `<div class="tl-lane" style="--tint:${tr.color}">${items.slice(0, 4).map(t => `<span class="pc ${t.doneAt ? 'done' : (t.due && t.due < td ? 'late' : '')}" title="${esc(t.title)}"></span>`).join('')}</div>`;
  };
  return `<div class="tl" aria-label="تايم لاين أسبوعين"><div class="tl-in">${days.map((d, i) => `<div class="tl-day ${i === 0 ? 'today' : ''}">
    <div class="dh">${i === 0 ? 'اليوم' : esc(parseD(d).toLocaleDateString('ar-JO-u-nu-latn', { weekday: 'short' }))}<b>${parseD(d).getDate()}</b></div>
    <div class="tl-lane">${seasonsBy[d] ? `<span class="ss" title="${esc(seasonsBy[d].n)}"></span>` : ''}</div>
    ${TRACKS.map(tr => lane(tr, d)).join('')}</div>`).join('')}
    <div class="playhead" style="inset-inline-start:${(frac * 76).toFixed(1)}px"></div></div></div>
    <div class="tl-legend">${TRACKS.map(t => `<span class="row" style="gap:4px"><i class="dot" style="--tint:${t.color}"></i>${esc(t.name)}</span>`).join('')}<span class="row" style="gap:4px"><i class="dot" style="background:transparent;border:2px solid var(--accent)"></i>موسم</span></div>`;
}

VIEWS.tracks = function () {
  return `<div class="topbar"><div class="title grow">${W('tracks')}</div></div><div class="tgrid">${TRACKS.map(trackCard).join('')}</div>`;
};
function trackCard(tr) {
  const ts = all('tasks').filter(t => t.track === tr.id), open = ts.filter(t => !t.doneAt), td = today();
  const weekAgo = Date.now() - 7 * DAY, doneW = ts.filter(t => t.doneAt && t.doneAt > weekAgo).length;
  const p = (doneW + open.length) ? Math.round(doneW / (doneW + open.length) * 100) : 0;
  const late = open.filter(t => t.due && t.due < td).length;
  const next = open.filter(t => t.due && t.due >= td).sort((a, b) => a.due < b.due ? -1 : 1)[0];
  const top = open.filter(t => t.stage).sort((a, b) => STAGES.indexOf(b.stage) - STAGES.indexOf(a.stage))[0];
  const lv = levelOf(trackXP(tr.id));
  const waiting = AG.runs.some(r => r.state === 'waiting_approval' && (crew().find(a => a.id === r.agent) || {}).track === tr.id);
  return `<a class="tcard press ${waiting ? 'waiting' : ''}" href="#/track/${tr.id}" style="--tint:${tr.color}">
    <div class="top"><div class="grow"><h2>${esc(tr.name)}</h2><div class="faint small">${esc(tr.region)}</div>
      <div class="lvl" style="margin-top:8px" data-xp-target="${tr.id}">⌁ ${esc(lv.name)} · ${trackXP(tr.id)} نقطة</div><div class="xpbar"><i style="--f:${lv.f}"></i></div></div>
      <div class="ring-wrap"><div class="ring" style="--p:${p}"></div><b>${p}%</b></div></div>
    <div class="small muted" style="margin-top:10px">${open.length ? open.length + ' مهمة مفتوحة' : '<span class="chip" style="min-height:28px">+ أول مهمة</span>'}${top ? ' · ' + esc(top.title) + ' (' + esc(top.stage) + ')' : ''}</div>
    ${top ? `<div class="mini-stages">${STAGES.map((s, i) => `<i class="${i <= STAGES.indexOf(top.stage) ? 'on' : ''}"></i>`).join('')}</div>` : ''}
    <div class="row small faint" style="margin-top:10px;gap:14px">${next ? `<span>⏰ أقرب موعد: ${esc(fmtDate(next.due))}</span>` : ''}${late ? `<span><i class="redot"></i> ${late} فات موعدها</span>` : ''}</div></a>`;
}
VIEWS.track = function (id) {
  if (id === 'personal') return personalView();
  if (!TRACKS.some(t => t.id === id)) return VIEWS.notfound();
  const tr = trackOf(id), sec = sessionStorage.getItem('m.sec.' + id) || '';
  let ts = all('tasks').filter(t => t.track === tr.id && !t.doneAt);
  if (sec) ts = ts.filter(t => t.section === sec);
  const doneN = all('tasks').filter(t => t.track === tr.id && t.doneAt).length;
  const agent = crew().find(a => a.id === tr.agent);
  const extra = { sweets: `<a class="btn sm" href="#/numbers">📈 أرقام الأسبوع</a>`, rawi: `<a class="btn sm" href="#/agent/rawi-producer">🎞 خط الإنتاج</a>`, shai: `<button class="btn sm" data-act="ideas-for" data-track="shai">✨ اطلب أفكار وتطوير</button>`, ideas: `<a class="btn sm" href="#/ideas">💡 صندوق الأفكار</a>` }[tr.id] || '';
  return `<div class="topbar"><a class="icon-btn" href="#/tracks" aria-label="رجوع">→</a><div class="grow"><div class="title">${esc(tr.name)}</div><div class="faint small">${esc(tr.region)}</div></div>${agent ? avatar(agent, 44) : ''}</div>
  <div class="row wrap" style="margin-bottom:12px">${extra}<button class="btn sm" data-act="new-task" data-track="${tr.id}">+ مهمة</button></div>
  <div class="chips" style="margin-bottom:12px"><button class="chip ${!sec ? 'on' : ''}" data-act="sec" data-track="${tr.id}" data-sec="">الكل</button>${tr.sections.map(s => `<button class="chip ${sec === s ? 'on' : ''}" data-act="sec" data-track="${tr.id}" data-sec="${esc(s)}">${esc(s)}</button>`).join('')}</div>
  ${contentStrip(tr.id)}
  ${outputsCard(tr.id)}
  ${boardHTML(ts, tr.id)}
  <div class="faint small" style="margin-top:8px">✓ خلص بهالمسار: ${doneN}</div>`;
};

const outDoc = () => (DB.items.settings || {}).outputs || {};
const outputs = tr => (outDoc().items || []).filter(o => !tr || o.track === tr);
function outputsCard(tr) {
  const os = outputs(tr); if (!os.length) return '';
  return '<div class="section-h"><h2>💻 على اللابتوب</h2><span class="faint small">ما بينرفعوا</span></div><div class="card">' + os.map(o => `<div class="out-row"><div class="grow"><b>${esc(o.title)}</b><div class="faint small">${o.files} ملف · آخر تعديل ${ago(o.at)}${o.entry ? ' · ' + esc(o.entry) : ''}</div></div><button class="btn sm" data-act="out-open" data-id="${o.id}">افتح</button><button class="btn sm ghost" data-act="out-copy" data-id="${o.id}">نسخ المسار</button></div>`).join('') + '</div>';
}
function boardHTML(ts, trId) {
  const byS = STAGES.map(s => [s, ts.filter(t => (t.stage || 'جاهز') === s)]);
  if (!ts.length) return `<div class="empty"><b>ما في مهام مفتوحة هون</b><div class="row" style="justify-content:center;gap:8px;margin-top:12px"><button class="btn primary" data-act="new-task" data-track="${trId || 'general'}">+ أول مهمة</button><a class="btn" href="#/ideas">💡 حوّل فكرة</a></div></div>`;
  if (matchMedia('(max-width:700px)').matches) {
    const full = byS.filter(x => x[1].length), empty = byS.filter(x => !x[1].length).map(x => x[0]);
    return (full.map(([s, c]) => `<div class="stage-h"><span>${s}</span><span class="mono faint">${c.length}</span></div>${c.map(t => taskCard(t)).join('')}`).join('') || '<div class="empty">ما في مهام مفتوحة هون. «+ مهمة» فوق.</div>')
      + (empty.length ? `<div class="faint small" style="margin-top:6px">+ ${empty.length} مراحل فاضية: ${empty.join('، ')}</div>` : '');
  }
  return `<div class="board">${byS.map(([s, c]) => `<div class="col"><h3><span>${s}</span><span class="mono">${c.length}</span></h3>${c.map(t => taskCard(t)).join('') || `<div class="faint tiny" style="padding:6px">فاضي</div>`}</div>`).join('')}</div>`;
}
function listUrgency(l) {
  if (!l.due) return { d: null, txt: 'بدون موعد', lvl: 0 };
  const d = diffDays(today(), l.due);
  return { d, txt: d < 0 ? 'فات الموعد بـ ' + (-d) + ' يوم' : d === 0 ? 'اليوم آخر يوم' : d === 1 ? 'بكرا آخر يوم' : 'باقي ' + d + ' أيام', lvl: d <= 0 ? 3 : d <= 1 ? 3 : d <= 2 ? 2 : d <= 7 ? 1 : 0 };
}
function listCard(l, compact) {
  const items = listItems(l.id), done = items.filter(t => t.doneAt).length, p = items.length ? Math.round(done / items.length * 100) : 0, u = listUrgency(l);
  const col = u.lvl >= 3 ? 'var(--accent)' : u.lvl === 2 ? 'var(--warn)' : 'var(--t-personal,#F59E7A)';
  return `<div class="card list-card ${u.lvl >= 3 ? 'urgent' : ''}" style="--tint:${trackOf('personal').color};margin-bottom:12px;${u.lvl >= 2 ? 'border-color:' + col : ''}">
    <div class="row"><div class="grow"><h2 style="font-size:18px">${esc(l.title)}</h2>
      <div class="small" style="color:${col}">⏳ ${u.txt}${l.due ? ' · ' + esc(fmtDate(l.due)) : ''}</div></div>
      <div class="ring-wrap"><div class="ring" style="--p:${p}"></div><b>${done}/${items.length}</b></div></div>
    ${compact ? '' : `<div style="margin-top:10px">${items.filter(t => !t.doneAt).map(t => taskCard(t)).join('')}${items.filter(t => t.doneAt).map(t => `<div class="small faint" style="padding:6px 4px">✓ ${esc(t.title)}</div>`).join('')}</div>
    <div class="row" style="margin-top:10px"><input class="input grow" id="li-${l.id}" placeholder="+ زيد شغلة للقائمة"><button class="btn" data-act="list-add" data-id="${l.id}">زيد</button></div>
    <div class="row wrap" style="margin-top:10px"><label class="row small">📅 الموعد <input type="date" class="input" style="width:150px;min-height:38px" value="${l.due || ''}" data-act="list-due" data-id="${l.id}"></label>
      <button class="btn sm ghost" data-act="list-archive" data-id="${l.id}">${done === items.length && items.length ? '🏁 خلصت، أرشفها' : 'أرشفة'}</button></div>`}
  </div>`;
}
function personalView() {
  const tr = trackOf('personal'), act = activeLists(), arch = lists().filter(l => l.archivedAt).sort((a, b) => b.archivedAt - a.archivedAt);
  const loose = all('tasks').filter(t => t.track === 'personal' && !t.listId && !t.doneAt);
  return `<div class="topbar"><a class="icon-btn" href="#/tracks" aria-label="رجوع">→</a><div class="grow"><div class="title">${esc(tr.name)}</div><div class="faint small">${esc(tr.region)}</div></div><button class="btn sm primary" data-act="new-list">+ قائمة بموعد</button></div>
  <p class="muted small">لأي حدث مؤقت (سفر، مناسبة، تجديد أوراق): قائمة إلها موعد نهائي، التذكير بيزيد كل ما قرب الموعد، ولما تخلص بتنأرشف.</p>
  ${act.map(l => listCard(l)).join('') || '<div class="empty">ما في قوائم شغّالة. اعمل وحدة لأول حدث جاي.</div>'}
  ${loose.length ? `<div class="section-h"><h2>شغلات شخصية بدون قائمة</h2></div>${loose.map(t => taskCard(t)).join('')}` : ''}
  ${arch.length ? `<div class="section-h"><h2>🗄 الأرشيف</h2></div>${arch.map(l => `<div class="row small faint" style="padding:6px 0"><span class="grow">🏁 ${esc(l.title)} · ${listItems(l.id).filter(t => t.doneAt).length}/${listItems(l.id).length}</span><button class="btn sm ghost" data-act="list-unarchive" data-id="${l.id}">رجّعها</button></div>`).join('')}` : ''}`;
}
VIEWS.crew = function () {
  const on = workerOnline(), w = AG.worker;
  return `<div class="topbar"><div class="title grow">${W('crew')}</div><button class="icon-btn" data-act="refresh-ag" aria-label="تحديث">↻</button></div>
  <div data-live="crew-list">
  ${on ? `<div class="banner info" style="--warn:var(--ok)">💻 اللابتوب متصل · آخر نبضة ${ago(w.at + (AG.skew || 0))}${S().workerPaused ? ' · <b>الطاقم موقوف مؤقتاً</b>' : ''}</div>`
    : `<div class="banner">⚠ اللابتوب مش متصل${w ? ' من ' + ago(w.at + (AG.skew || 0)) : ''}. الأوامر بتستنى بالدور وبتمشي لما يرجع.</div>`}
  ${crew().map(a => { const s = agentState(a.id), info = AG.agents[a.id] || {}, run = AG.runs.filter(r => r.agent === a.id).slice(-1)[0];
    return `<a class="agent press" href="#/agent/${a.id}" style="${tintStyle(a.track)}"><div class="row">${avatar(a).replace('<a ', '<span ').replace('</a>', '</span>')}
      <div class="grow"><b>${esc(a.name)}</b><div class="faint small">${esc(a.role || '')}</div></div>
      <div style="text-align:left">${s === 'offline' ? '' : `<span class="state-chip" data-s="${s}"><i></i>${STATE_NAME[s]}</span>`}${s === 'working' ? `<div style="margin-top:6px">${vu()}</div>` : ''}</div></div>
      <div class="now">${esc(s === 'working' || s === 'waiting_approval' ? (info.now || (run && run.now) || '') : run ? 'آخر شغل: ' + run.title + ' · ' + ago(run.endedAt || run.startedAt || Date.now()) : 'ما اشتغل لسا. كلّفه بشي.')}</div></a>`; }).join('')}
  <div class="agent" style="--tint:var(--accent)"><div class="row"><span class="av" data-s="${on ? 'working' : 'offline'}" style="--tint:var(--accent)">🛰</span><div class="grow"><b>المراقب</b><div class="faint small">إشعارات الصبح والليل والمواسم</div></div></div>
    <div class="now">${nextNotifText()}</div></div></div>`;
};
function nextNotifText() {
  const n = S().notif, now = new Date(), cur = z(now.getHours()) + ':' + z(now.getMinutes());
  const list = [['morning', 'بداية اليوم'], ['evening', 'شو ضل'], ['night', 'إنهاء اليوم']].filter(([k]) => n[k] && n[k].on).map(([k, l]) => ({ t: n[k].time, l }));
  if (!list.length) return 'كل الإشعارات اليومية مطفية.';
  const nx = list.filter(x => x.t > cur).sort((a, b) => a.t < b.t ? -1 : 1)[0] || list.sort((a, b) => a.t < b.t ? -1 : 1)[0];
  return `الإشعار الجاي: «${nx.l}» الساعة <bdi class="mono">${nx.t}</bdi>`;
}
VIEWS.agent = function (id) {
  const a = crew().find(x => x.id === id); if (!a) return `<div class="empty">ما لقيت هالموظف.</div>`;
  const s = agentState(id), runs = AG.runs.filter(r => r.agent === id), run = runs.slice(-1)[0];
  return `<div class="topbar"><a class="icon-btn" href="#/crew" aria-label="رجوع">→</a>${avatar(a, 44)}<div class="grow"><div class="title">${esc(a.name)}</div><div class="faint small">${esc(a.role || '')}</div></div><span class="state-chip" data-s="${s}" data-live="chip"><i></i>${STATE_NAME[s]}</span></div>
  <div data-live="run">${run ? runPanel(run, a) : `<div class="card"><div class="faint">«هلأ»</div><div class="nowline">ما في شغل حالياً. كلّفه بشي من تحت.</div></div>`}</div>
  ${id === 'rawi-producer' ? `<div data-live="rawi">${rawiPipeline()}</div>` : ''}
  <div class="section-h"><h2>➕ كلّفه</h2></div>
  <div class="card"><textarea class="input" id="cmd-text" placeholder="شو بدك منه؟ اكتب بجملة بسيطة…"></textarea>
    <div class="chips" style="margin:10px 0">${(a.hints || []).map(h => `<button class="chip" data-act="hint" data-text="${esc(h)}">${esc(h)}</button>`).join('')}</div>
    <button class="btn primary block" data-act="assign" data-agent="${id}">كلّف ${esc(a.name)}</button>
    <div class="faint tiny" style="margin-top:8px">بيكمّل المراحل لحاله، وبيسألك بس قبل أي نشر أو إرسال لبرّا أو حذف.</div></div>
  ${runs.length > 1 ? `<div class="section-h"><h2>شغل سابق</h2></div><div data-live="hist">${runs.slice(0, -1).reverse().slice(0, 8).map(r => `<a class="agent" href="#/run/${r.id}" style="${tintStyle(a.track)}"><div class="row"><b class="grow ellipsis">${esc(r.title)}</b><span class="state-chip" data-s="${r.state}"><i></i>${STATE_NAME[r.state] || r.state}</span></div><div class="faint small">${ago(r.startedAt || Date.now())}</div></a>`).join('')}</div>` : ''}`;
};
function runPanel(r, a) {
  const s = r.state, live = s === 'working' || s === 'queued', lastEv = r.lastEventAt || r.startedAt || 0;
  const silent = s === 'working' && Date.now() - (AG.skew || 0) - lastEv > 90e3;
  const off = !workerOnline() && live;
  const steps = r.stepTotal ? `<div class="row small between" style="margin-top:12px"><span>الخطوة ${r.stepIndex || 0} من ${r.stepTotal}</span></div><div class="steps">${Array.from({ length: r.stepTotal }, (_, i) => `<i class="${i < (r.stepIndex || 0) ? 'on' : ''}"></i>`).join('')}</div>` : '';
  const dur = r.startedAt ? Math.round(((r.endedAt || (Date.now() - (AG.skew || 0))) - r.startedAt) / 1000) : 0;
  return `${off ? `<div class="banner">⚠ اللابتوب غير متصل. المهمة معلّقة وبتكمل لما يرجع.</div>` : ''}
  ${s === 'failed' ? `<div class="banner" style="--warn:var(--bad)">✕ فشل: ${esc(r.error || 'صار خطأ')}. </div>` : ''}
  <div class="card" style="${s === 'waiting_approval' ? 'border-color:var(--accent);box-shadow:0 0 0 1px var(--accent)' : ''}">
    <div class="row between"><span class="faint small">«هلأ» · ${esc(r.title)}</span>${silent ? '<span class="chip">هدوء من دقيقة ونص</span>' : ''}</div>
    <div class="nowline" key="${esc(r.now)}">${esc(s === 'waiting_approval' ? (r.blockReason || 'ناطر موافقتك') : r.now || STATE_NAME[s])}</div>
    <div class="row between"><span class="mono small muted">⏱ ${z(Math.floor(dur / 60))}:${z(dur % 60)}${r.cost ? ' · $' + Number(r.cost).toFixed(2) : ''}</span>${vu(!live || off || silent)}</div>${steps}</div>
  ${r.result ? `<div class="section-h"><h2>${s === 'waiting_approval' ? 'شو جهّز (للمراجعة)' : 'النتيجة'}</h2></div><div class="card result">${esc(r.result)}</div>` : ''}
  ${(r.outputs || []).length ? `<div class="section-h"><h2>المخرجات</h2></div><div class="chips">${r.outputs.map(o => `<span class="chip">📄 ${esc(o.label || o.path)}</span>`).join('')}</div>` : ''}
  <div class="section-h"><h2>السجل المباشر</h2><a href="#/run/${r.id}">كامل</a></div>
  <div class="card log">${(r.log || []).length ? r.log.map((l, i, arr) => `<div class="ln ${i === arr.length - 1 && live ? 'fresh' : ''}"><span class="t">${hhmm(l.t)}</span><span class="k">${KIND_ICON[l.k] || '·'}</span><span class="grow">${esc(l.s)}</span></div>`).join('') : '<div class="skel"></div><div class="skel" style="width:70%"></div>'}</div>
  <div class="actionbar">${live ? `<button class="btn hold" data-hold="stop" data-run="${r.id}" data-agent="${r.agent}">⏸ وقف (اضغط مطوّل)</button><button class="btn" data-act="correct" data-run="${r.id}" data-agent="${r.agent}">✎ لا هاي غلط</button>`
    : s === 'waiting_approval' ? `<button class="btn primary" data-act="approve" data-run="${r.id}" data-agent="${r.agent}">✔ اعتمد</button><button class="btn" data-act="correct" data-run="${r.id}" data-agent="${r.agent}">✎ ملاحظة</button>`
    : `<button class="btn" data-act="retry" data-run="${r.id}" data-agent="${r.agent}">↻ أعد</button><button class="btn" data-act="correct" data-run="${r.id}" data-agent="${r.agent}">✎ صحّح وكمّل</button>`}</div>`;
}
function rawiPipeline() {
  const R = AG.rawi; if (!R || !R.episodes) return `<div class="section-h"><h2>🎞 خط الإنتاج</h2></div><div class="card"><div class="skel"></div><div class="faint small">بيستنى أول قراءة من اللابتوب…</div></div>`;
  const onlyBlocked = sessionStorage.getItem('m.blocked') === '1';
  const ICON = { done: '✔', active: '⏳', blocked: '⚠', todo: '⬜' };
  return `<div class="section-h"><h2>🎞 خط الإنتاج</h2><button class="chip ${onlyBlocked ? 'on' : ''}" data-act="toggle-blocked">شو معلّق؟</button></div>
  ${R.episodes.map(ep => { const st = onlyBlocked ? ep.stages.filter(x => x.state === 'blocked' || x.state === 'active') : ep.stages;
    if (onlyBlocked && !st.length) return '';
    return `<div class="card" style="margin-bottom:10px;--tint:${trackOf('rawi').color}"><div class="row between"><b>${esc(ep.name)}</b><span class="faint tiny">${esc(ep.next || '')}</span></div>
    ${onlyBlocked ? st.map(x => `<div class="small" style="margin-top:6px">⚠ ${esc(x.name)}: ${esc(x.blockReason || 'شغّالة')} <span class="faint">(${esc(x.waitingOn || 'إنت')})</span></div>`).join('')
    : `<div class="film-wrap" style="margin-top:10px"><div class="film">${st.map(x => `<div class="frame" data-s="${x.state}">${x.state === 'blocked' ? `<span class="why">${esc(x.blockReason || 'معلّق')}</span>` : ''}<span class="fi">${ICON[x.state] || '⬜'}</span><span>${esc(x.name)}</span></div>`).join('')}</div></div>`}</div>`; }).join('')}
  <div class="faint tiny">آخر قراءة ${ago(R.scannedAt + (AG.skew || 0))} · من مجلد المشروع (قراءة فقط)</div>`;
}
VIEWS.run = function (id) {
  const r = AG.runs.find(x => x.id === id);
  if (!FULLRUN[id]) { api('run', { runId: id }).then(j => { if (j.ok) { FULLRUN[id] = j.run; softRender(); } }); }
  const full = FULLRUN[id] || r; if (!full) return `<div class="empty">بحمّل…</div>`;
  const a = crew().find(x => x.id === full.agent) || { name: full.agent };
  return `<div class="topbar"><a class="icon-btn" href="#/agent/${full.agent}" aria-label="رجوع">→</a><div class="grow"><div class="title ellipsis">${esc(full.title)}</div><div class="faint small">${esc(a.name)} · ${STATE_NAME[full.state] || ''}</div></div></div>
  ${full.result ? `<div class="card result">${esc(full.result)}</div>` : ''}
  <div class="section-h"><h2>السجل الكامل</h2></div><div class="card log" style="max-height:none">${(full.log || []).map(l => `<div class="ln"><span class="t">${hhmm(l.t)}</span><span class="k">${KIND_ICON[l.k] || '·'}</span><span class="grow">${esc(l.s)}</span></div>`).join('')}</div>`;
};
const FULLRUN = {};

// المواسم
function allSeasons() {
  const extra = all('seasons').map(s => ({ d: s.d, n: s.n, s: s.s || 'S', t: s.t || [], custom: s.id }));
  const pay = []; const d = new Date(); for (let i = 0; i < 12; i++) { const m = new Date(d.getFullYear(), d.getMonth() + i, 27, 12); pay.push({ d: ymd(m), n: 'رواتب السعودية (حوالي 27)', s: 'S', t: ['sweets', 'shai'], pay: 1 }); }
  return (window.OCCASIONS || SEASONS).concat(extra, pay).sort((a, b) => a.d < b.d ? -1 : 1);
}
const isRunning = s => s.d <= today() && s.end && diffDays(s.d, s.end) > 14;
function upcomingSeasons() { const td = today(); return allSeasons().filter(s => (s.end || s.d) >= td && !s.pay); }
const ST_BADGE = { calculated: ' <span class="chip" style="min-height:22px;font-size:12px" title="هجري حسب أم القرى، ممكن يتغيّر يوم">هجري ±1</span>', estimated: ' <span class="chip" style="min-height:22px;font-size:12px;color:var(--warn)" title="ينتظر تأكيد رسمي">تقريبي ⚠</span>' };
function seasonCard(s) {
  const left = Math.max(0, diffDays(today(), s.d)), L = LEAD[s.s], planIn = left - L[0];
  const hot = planIn <= 0, sz = s.s === 'L' ? Math.max(26, 56 - left / 3) : s.s === 'M' ? Math.max(20, 40 - left / 3) : 18;
  const prog = Math.max(0, Math.min(1, (L[0] - left) / L[0] || 0));
  return `<div class="season ${hot ? 'hot' : ''}"><span class="planet" style="--sz:${Math.round(sz)}px"></span>
    <div class="grow"><b>${esc(s.n)}</b>${s.approx ? ' <span class="faint tiny">(تقديري)</span>' : ''}${ST_BADGE[s.st] || ''}${s.sens === 'high' ? ' <span class="chip" style="min-height:22px;font-size:12px" title="حسّاسة: قرار الجهة">حسّاسة</span>' : ''}
      <div class="when">${esc(fmtDate(s.d))}${s.end ? ' ← ' + esc(fmtDate(s.end)) : ''} · ${left ? 'بعد ' + left + ' يوم' : 'اليوم/شغّال'}</div>
      <div class="small ${hot ? '' : 'muted'}" style="${hot ? 'color:var(--accent)' : ''}">${hot ? '⏰ وقت التجهيز هلأ' : 'ابدأ التجهيز بعد ' + planIn + ' يوم'} · ${SIZE_NAME[s.s]}</div>
      <div class="xpbar" style="--tint:var(--accent)"><i style="--f:${prog}"></i></div>
      <details class="sfold"><summary>التفاصيل</summary>${s.idea ? '<div class="small muted" style="margin:4px 0">💡 ' + esc(s.idea) + '</div>' : ''}${s.note ? '<div class="faint small">' + esc(s.note) + '</div>' : ''}<div class="row wrap" style="margin-top:8px;gap:6px">${s.t.map(t => `<span class="chip" style="--tint:${trackOf(t).color};min-height:26px;font-size:12px"><i class="dot"></i>${esc(trackOf(t).name)}</span>`).join('')}</div></details>
    <div class="row" style="margin-top:10px">${(() => { const L = linkedTo(s.n), k = L.tasks.length + L.ideas.length; return k ? `<button class="btn sm ghost" data-act="season-open" data-n="${esc(s.n)}">مربوط: ${L.ideas.length} فكرة · ${L.tasks.length} مهمة</button>` : ''; })()}<button class="btn sm" data-act="season-ideas" data-n="${esc(s.n)}" data-d="${s.d}" data-t="${s.t.join(',')}">✨ أفكار</button><button class="btn sm ghost" data-act="season-task" data-n="${esc(s.n)}" data-d="${s.d}" data-s="${s.s}" data-t="${s.t[0] || 'general'}">+ مهمة</button></div></div></div>`;
}
VIEWS.seasons = function () {
  const up = upcomingSeasons(), td = today(), isRun = s => s.d <= td && s.end && diffDays(s.d, s.end) > 14, running = up.filter(isRun), near = up.filter(s => !isRun(s) && diffDays(td, s.d) <= 90), later = up.filter(s => !isRun(s) && diffDays(today(), s.d) > 90);
  return `<div class="topbar"><div class="title grow">${W('seasons')}</div><button class="btn sm" data-act="new-season">+ مناسبة</button></div>
  <div class="banner info">📅 أول كل شهر بيوصلك إشعار بمواسم الشهر لكل مسار. التواريخ الهجرية تقديرية.</div>
  <div class="section-h"><h2>الـ 90 يوم الجاية</h2></div>${near.map(seasonCard).join('') || '<div class="empty">ما في مواسم قريبة.</div>'}
  <div class="section-h"><h2>بعدين</h2></div>${later.map(seasonCard).join('')}
  ${running.length ? `<details class="sfold" style="margin-top:16px"><summary><b>شغّالة حالياً (${running.length})</b></summary>${running.map(seasonCard).join('')}</details>` : ''}`;
};

// الأفكار
VIEWS.ideas = function () {
  const tab = sessionStorage.getItem('m.itab') || 'new', ideas = all('ideas');
  const list = ideas.filter(i => (i.status || 'new') === tab).sort((a, b) => b.createdAt - a.createdAt);
  const tr = sessionStorage.getItem('m.itrack') || 'ideas';
  return `<div class="topbar"><div class="title grow">${W('ideas')}</div></div>
  <div class="card"><div class="row"><input class="input grow" id="idea-text" placeholder="فكرة بثانيتين… اكتبها وخلص"><button class="btn primary" data-act="add-idea">احفظ</button></div>
    <div class="chips" style="margin-top:10px">${TRACKS.map(t => `<button class="chip ${tr === t.id ? 'on' : ''}" style="--tint:${t.color}" data-act="itrack" data-track="${t.id}"><i class="dot"></i>${esc(t.name)}</button>`).join('')}</div>
    <button class="btn block" style="margin-top:10px" data-act="ideas-for" data-track="${tr}">✨ خلّي المبدع يولّد أفكار لـ ${esc(trackOf(tr).name)}</button></div>
  <div class="chips" style="margin:16px 0 4px">${[['new', 'جديدة'], ['later', 'لاحقاً'], ['started', 'بدأت']].map(([k, l]) => `<button class="chip ${tab === k ? 'on' : ''}" data-act="itab" data-tab="${k}">${l} <span class="mono">${ideas.filter(i => (i.status || 'new') === k).length}</span></button>`).join('')}</div>
  <div data-live="deck">${tab === 'new' ? (list.length ? `<div class="deck">${list.slice(0, 2).reverse().map((i, n, arr) => ideaCard(i, n === arr.length - 1)).join('')}</div>
    <div class="row" style="justify-content:center;gap:10px"><button class="btn" data-act="idea-swipe" data-dir="left">✕ تجاهل</button><button class="btn" data-act="idea-swipe" data-dir="up">↑ لاحقاً</button><button class="btn primary" data-act="idea-swipe" data-dir="right">ابدأ ←</button></div>
    <div class="faint tiny" style="text-align:center;margin-top:8px">اسحب: يمين = ابدأ · يسار = تجاهل · فوق = لاحقاً</div>`
    : `<div class="empty">ما في أفكار جديدة. اكتب وحدة فوق، أو اطلب من المبدع.</div>`)
    : list.map(i => `<div class="task" style="${tintStyle(i.track)}"><div class="grow"><div class="tt">${esc(i.hook || i.text)}</div><div class="fs">${esc(i.format || '')} ${i.why ? '· ' + esc(i.why) : ''}</div></div>${tab === 'later' ? `<button class="btn sm" data-act="idea-start" data-id="${i.id}">ابدأ</button>` : ''}</div>`).join('') || '<div class="empty">فاضي.</div>'}</div>`;
};
function ideaCard(i, top) {
  return `<div class="icard ${top ? 'top' : 'back'}" data-idea="${i.id}" style="${tintStyle(i.track)}"><div class="edge"></div>
    <div class="row between"><span class="chip"><i class="dot"></i>${esc(trackOf(i.track).name)}</span><span class="faint tiny">${i.source === 'ai' ? '✨ من المبدع' : 'منك'} · ${ago(i.createdAt)}</span></div>
    <div class="hook">${esc(i.hook || i.text)}</div>
    ${i.format ? `<div class="small muted">الصيغة: ${esc(i.format)}</div>` : ''}${i.why ? `<div class="small muted">ليش هلأ: ${esc(i.why)}</div>` : ''}
    ${i.firstStep ? `<div class="small" style="margin-top:auto">أول خطوة: <b>${esc(i.firstStep)}</b></div>` : ''}</div>`;
}

// الحفريات
VIEWS.digs = function () {
  const digs = openTasks().filter(isDig).sort((a, b) => a.createdAt - b.createdAt);
  const L = [[0, 30, 'السطح', '×1'], [30, 90, 'طبقة 1 · 1-3 شهور', '×1.5'], [90, 180, 'طبقة 2 · 3-6 شهور', '×2'], [180, 1e9, 'طبقة 3 · أكثر من 6 شهور', '×3']];
  const museum = Object.values(DB.items.tasks).filter(t => t.wasDig && t.doneAt).sort((a, b) => b.doneAt - a.doneAt).slice(0, 10);
  const week = digs[0];
  return `<div class="topbar"><div class="title grow">⛏ ${W('digs')}</div><button class="btn sm" data-act="bury">+ ادفن قديمة</button></div>
  <p class="muted small">الشغلات المأجّلة من زمان. كل ما كانت أقدم، بتنطلع بنقاط أكثر. امسح الغبار بإصبعك لتنكشف أول خطوة.</p>
  ${week ? `<div class="banner info">🏺 حفرية الأسبوع: <b>${esc(week.title)}</b></div>` : ''}
  ${digs.length ? `<div class="digsite">${L.map(([a, b, n, m]) => { const g = digs.filter(t => { const x = digAge(t); return x >= a && x < b; }); if (!g.length) return ''; return `<div class="stratum"><h3><span>${n}</span><span>${m}</span></h3>${g.map((t, i) => relic(t, a >= 180 ? 3 : a >= 90 ? 2 : 1)).join('')}</div>`; }).join('')}</div>`
    : `<div class="empty">الموقع نظيف. شو أقدم 3 شغلات مأجّلة عندك؟ اضغط «ادفن قديمة» وزيدها بعمرها الحقيقي، وأول ما تطلّعها بتحس بالفرق.<div style="margin-top:14px"><button class="btn primary" data-act="bury">+ ادفن أول وحدة</button></div></div>`}
  ${museum.length ? `<div class="section-h"><h2>🏛 المتحف</h2></div><div class="museum">${museum.map(t => `<div class="relic"><span class="stamp">مستخرَجة</span><b>${esc(t.title)}</b><div class="age">دُفنت ${ageDays(t.createdAt) - ageDays(t.doneAt)} يوم · استُخرجت ${esc(fmtDate(ymd(new Date(t.doneAt))))} · +${taskXP(t)}</div></div>`).join('')}</div>` : ''}`;
};
function relic(t, layer) {
  const opened = sessionStorage.getItem('m.dust.' + t.id) === '1';
  return `<div class="relic l${layer}" style="${tintStyle(t.track)}" data-task="${t.id}"><div class="age">عمرها ${ageDays(t.createdAt)} يوم · ${esc(trackOf(t.track).name)} · ×${digMult(t)}</div>
    <div class="tt" style="font-weight:600;margin:4px 0">${esc(t.title)}</div>
    <div class="small muted">أول خطوة: ${esc(t.firstStep || 'اكتبها بالتعديل')}</div>
    <div class="row wrap" style="margin-top:10px"><button class="btn sm primary" data-act="five" data-id="${t.id}">ابدأ 5 دقايق</button><button class="btn sm ok" data-act="done" data-id="${t.id}">✓ طلّعتها</button><button class="btn sm ghost" data-act="edit" data-id="${t.id}">قسّمها</button></div>
    ${opened || layer < 2 ? '' : `<canvas data-dust="${t.id}" tabindex="0" role="button" aria-label="اكشف أول خطوة"></canvas>`}</div>`;
}
function bindDust() {
  $$('canvas[data-dust]').forEach(cv => {
    const r = cv.getBoundingClientRect(); cv.width = r.width; cv.height = r.height;
    const c = cv.getContext('2d'); c.fillStyle = '#8a7350'; c.globalAlpha = .96; c.fillRect(0, 0, cv.width, cv.height);
    c.globalAlpha = 1; c.fillStyle = '#d9c39b'; c.font = '600 15px Plex, sans-serif'; c.textAlign = 'center'; c.fillText('اضغط لتكشفها ⛏ (أو امسح الغبار)', cv.width / 2, cv.height / 2);
    c.globalCompositeOperation = 'destination-out'; let n = 0, down = false, pressT;
    const reveal = () => { sessionStorage.setItem('m.dust.' + cv.dataset.dust, '1'); cv.style.transition = 'opacity .4s'; cv.style.opacity = 0; setTimeout(() => cv.remove(), 400); haptic.tap(); };
    let moved = 0, t0 = 0;
    cv.addEventListener('pointerdown', e => { down = true; moved = 0; t0 = Date.now(); try { cv.setPointerCapture(e.pointerId); } catch (er) {} pressT = setTimeout(reveal, 700); });
    cv.addEventListener('pointerup', () => { down = false; clearTimeout(pressT); if (moved < 3 && Date.now() - t0 < 400) reveal(); });
    cv.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); reveal(); } });
    cv.addEventListener('pointermove', e => {
      if (!down) return; clearTimeout(pressT); moved++;
      const b = cv.getBoundingClientRect(); c.beginPath(); c.arc(e.clientX - b.left, e.clientY - b.top, 24, 0, 7); c.fill();
      if (++n % 12 === 0) { const d = c.getImageData(0, 0, cv.width, cv.height).data; let cl = 0, tot = 0; for (let i = 3; i < d.length; i += 160) { tot++; if (d[i] < 40) cl++; } if (cl / tot > .5) reveal(); }
    });
  });
}

// الأرقام
VIEWS.stats = function () {
  const st = streak(), weekAgo = Date.now() - 7 * DAY, doneW = doneCount(weekAgo), year = doneCount(new Date(new Date().getFullYear(), 0, 1).getTime());
  const ts = Object.values(DB.items.tasks), maxX = Math.max(1, ...TRACKS.map(t => trackXP(t.id)));
  const reasons = {}; ts.forEach(t => (t.reasons || []).forEach(r => reasons[r] = (reasons[r] || 0) + 1));
  const perDay = {}; ts.forEach(t => { if (t.doneAt) { const d = ymd(new Date(t.doneAt)); perDay[d] = (perDay[d] || 0) + 1; } });
  const B = [
    ['🏺', 'حفّار', 'طلّعت مهمة عمرها 90 يوم أو أكثر', ts.some(t => t.wasDig && t.doneAt && ageDays(t.createdAt) - ageDays(t.doneAt) >= 90)],
    ['🔥', 'أسبوع كامل', 'سلسلة 7 أيام', st >= 7],
    ['🏃', 'ماراثون', '5 مهام بيوم واحد', Object.values(perDay).some(n => n >= 5)],
    ['🎬', 'مدير طاقم', 'أول شغل خلّصه موظف رقمي', AG.runs.some(r => r.state === 'done')],
    ['🍵', 'سابق خطوة', '3 أفكار بدأت لشاي مرعي', all('ideas').filter(i => i.track === 'shai' && i.status === 'started').length >= 3]
  ];
  return `<div class="topbar"><div class="title grow">${W('stats')}</div></div>
  <div class="bento"><div class="card stat"><div class="faint small">هالأسبوع</div><div class="big">${doneW}</div><div class="muted small">مهمة خلصت</div></div>
  <div class="card stat"><div class="faint small">السلسلة</div><div class="big">${st}</div><div class="muted small">يوم (بيوم راحة وتجميد)</div></div>
  <div class="card stat"><div class="faint small">هالسنة</div><div class="big">${year}</div><div class="muted small">إنجاز تراكمي</div></div></div>
  <div class="section-h"><h2>المستويات</h2></div><div class="card bars">${TRACKS.map(t => { const x = trackXP(t.id), l = levelOf(x); return `<div class="b" style="--tint:${t.color}"><span style="width:110px" class="ellipsis">${esc(t.name)}</span><i style="width:${Math.max(4, x / maxX * 100) * .55}%"></i><span class="faint">${esc(l.name)} · ${x}</span></div>`; }).join('')}</div>
  ${Object.keys(reasons).length ? `<div class="section-h"><h2>ليش بأجّل؟</h2></div><div class="card bars">${Object.entries(reasons).sort((a, b) => b[1] - a[1]).map(([r, n]) => `<div class="b" style="--tint:var(--dust)"><span style="width:110px">${esc(r)}</span><i style="width:${n * 12}px"></i><span class="faint">${n}</span></div>`).join('')}</div>` : ''}
  <div class="section-h"><h2>الشارات</h2></div><div class="bento">${B.map(([i, n, d, ok]) => `<div class="badge-c ${ok ? '' : 'locked'}"><span style="font-size:26px">${i}</span><div><b>${n}</b><div class="faint tiny">${d}</div></div></div>`).join('')}</div>
  <div class="section-h"><h2>ملخّص الموسم الأسبوعي</h2><button class="btn sm" data-act="copy-summary">انسخ</button></div>${summaryCard()}
  <div class="section-h"><h2>استهلاك الرصيد</h2><a href="#/usage">التفاصيل</a></div>${usageMini()}`;
};

// التقارير والأرقام (ركن الحلويات)
VIEWS.numbers = function () {
  const ns = all('numbers').sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const F = [['reach', 'الوصول'], ['engagement', 'التفاعل'], ['orders', 'الطلبات'], ['sales', 'المبيعات'], ['followers', 'المتابعين']];
  const prevOf = n => ns.find(x => x !== n && x.period === n.period && (x.date || '') < (n.date || ''));
  const delta = (a, b) => { if (b == null || b === '' || a == null || a === '' || !+b) return ''; const p = Math.round((a - b) / b * 100); return `<span class="tiny" style="color:${p >= 0 ? 'var(--ok)' : 'var(--warn)'}">${p >= 0 ? '▲' : '▼'}${Math.abs(p)}%</span>`; };
  return `<div class="topbar"><a class="icon-btn" href="#/track/sweets" aria-label="رجوع">→</a><div class="title grow">التقارير والأرقام</div><button class="btn sm primary" data-act="new-number">+ أرقام</button></div>
  <p class="muted small">ركن الحلويات: أدخل الأرقام يدوي أو ارفع صورة من لوحة الإحصائيات. المقارنة بتطلع لحالها مع الفترة اللي قبل.</p>
  ${ns.map(n => { const p = prevOf(n); return `<div class="card" style="margin-bottom:10px;--tint:${trackOf('sweets').color}"><div class="row between"><b>${esc(n.label || n.period)}</b><span class="faint small">${esc(n.period)} · ${esc(n.date)}</span></div>
    <div class="bento" style="grid-template-columns:repeat(auto-fill,minmax(100px,1fr));margin-top:10px;gap:8px">${F.filter(([k]) => n[k] !== '' && n[k] != null).map(([k, l]) => `<div><div class="faint tiny">${l}</div><b class="mono">${Number(n[k]).toLocaleString('en')}</b> ${p ? delta(+n[k], p[k]) : ''}</div>`).join('')}</div>
    ${n.note ? `<div class="small muted" style="margin-top:8px">${esc(n.note)}</div>` : ''}${(n.files || []).map(f => `<a class="chip" style="margin-top:8px" href="${esc(f.url)}" target="_blank" rel="noopener">📎 ${esc(f.name)}</a>`).join('')}
    <button class="btn sm" style="margin-top:10px" data-act="analyze" data-id="${n.id}">📊 خلّي المحلّل يلخّصها</button></div>`; }).join('') || '<div class="empty">ما في أرقام لسا. سجّل أرقام آخر أسبوع، والمقارنة بتطلع من ثاني مرة.<div style="margin-top:12px"><button class="btn primary" data-act="new-number">+ سجّل أول أرقام</button></div></div>'}`;
};

VIEWS.inbox = function () {
  const list = all('inbox').sort((a, b) => b.at - a.at);
  setTimeout(() => list.filter(i => !i.read).forEach(i => { i.read = true; put('inbox', i); }), 1500);
  return `<div class="topbar"><div class="title grow">${W('inbox')}</div><a class="btn sm" href="#/settings">الإعدادات</a></div>
  <p class="muted small">كل إشعار بينحفظ هون حتى لو ما ظهر على الجهاز.</p>
  ${list.map(i => `<a class="agent" href="${esc(i.url || '#/home')}" style="${i.read ? '' : 'border-color:var(--accent)'}"><div class="row"><b class="grow">${esc(i.title)}</b><span class="faint tiny">${ago(i.at)}</span></div><div class="now" style="white-space:pre-wrap">${esc(i.body)}</div></a>`).join('') || '<div class="empty">ما في إشعارات لسا.</div>'}`;
};

VIEWS.notfound = function () { return `<div class="empty" style="margin-top:40px"><div style="font-size:32px">🎞</div><b>هالصفحة مش موجودة</b><div class="muted small" style="margin:8px 0 16px">يمكن الرابط قديم.</div><a class="btn primary" href="#/home">ارجع للاستوديو</a> <a class="btn" href="#/more">كل الأقسام</a></div>`; };
VIEWS.more = function () {
  const items = [['review', '🗓', 'المراجعة الأسبوعية'], ['digs', '⛏', W('digs')], ['stats', '📊', W('stats')], ['usage', '⚡', 'استهلاك الرصيد'], ['numbers', '📈', 'تقارير ركن الحلويات'], ['inbox', '🔔', W('inbox')], ['settings', '⚙', W('settings')], ['health', '🩺', 'صحة النظام']];
  return `<div class="topbar"><div class="title grow">${W('more')}</div></div><button class="qs-open" data-act="search">🔍 دوّر على أي شي: مهمة، فكرة، موسم، بوست…</button><div class="tgrid">${items.map(([h, i, n]) => `<a class="tcard press" href="#/${h}" style="--tint:var(--accent)"><h2>${i} ${esc(n)}</h2></a>`).join('')}
  <div class="tcard" style="--tint:var(--line)"><h2>💰 الماليات</h2><span class="soon">جاي قريباً</span></div></div>`;
};

VIEWS.settings = function () {
  const s = S(), n = s.notif, perm = 'Notification' in window ? Notification.permission : 'unsupported';
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent), standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const row = (k, l) => `<div class="row between" style="padding:8px 0;border-bottom:1px solid var(--line-soft)"><label class="row grow"><input type="checkbox" data-act="notif-on" data-k="${k}" ${n[k].on ? 'checked' : ''}> ${l}</label>${n[k].time ? `<input type="time" class="input" style="width:130px;min-height:44px" value="${n[k].time}" data-act="notif-time" data-k="${k}">` : ''}</div>`;
  return `<div class="topbar"><div class="title grow">${W('settings')}</div></div>
  <div class="card stack"><h2>🔔 الإشعارات</h2>
    ${ios && !standalone ? `<div class="banner">على الآيفون: الإشعارات بتشتغل بس بعد ما تضيف المنصة للشاشة الرئيسية (زر المشاركة ← «إضافة إلى الشاشة الرئيسية») وبـ iOS 16.4 أو أحدث.</div>` : ''}
    <div class="row wrap"><span class="grow small">الحالة: ${perm === 'granted' && LS.getItem('m.push') === '1' ? '✅ شغّالة على هالجهاز' : perm === 'denied' ? '⛔ مرفوضة. فعّلها من إعدادات الجهاز للمتصفح' : '⚠ مش مفعّلة'}</span>
      <button class="btn sm primary" data-act="enable-push">فعّل</button><button class="btn sm" data-act="test-push">جرّب إشعار</button></div>
    ${row('morning', 'بداية اليوم')}${row('evening', 'شو ضل وشو المهم')}${row('night', 'إنهاء اليوم وتجهيز بكرا')}${row('weekly', 'كل خميس: المراجعة الأسبوعية')}${row('monthly', 'أول كل شهر: المواسم')}
    <label class="row" style="padding-top:8px"><input type="checkbox" data-act="notif-on" data-k="instant" ${n.instant.on ? 'checked' : ''}> فوري: موظف خلّص أو ناطر موافقتك</label>
    <div class="faint tiny">التوقيتات بتسري فوراً. اللي بيرسل الإشعارات هو المراقب على اللابتوب.</div></div>
  <details class="card stack set-sec" style="margin-top:12px"><summary><h2>🎨 الشكل</h2></summary>
    <div class="chips">${Object.entries(THEMES).map(([k, t]) => `<button class="chip ${s.theme === k ? 'on' : ''}" data-act="theme" data-theme="${k}">${esc(t.name)}</button>`).join('')}</div>
    <label class="row"><input type="checkbox" data-act="toggle" data-k="quiet" ${s.quiet ? 'checked' : ''}> وضع هادئ (بدون حركة وصوت واهتزاز)</label>
    <label class="row"><input type="checkbox" data-act="toggle" data-k="sound" ${s.sound ? 'checked' : ''}> أصوات خفيفة</label></details>
  <details class="card stack set-sec" style="margin-top:12px"><summary><h2>👥 الطاقم</h2></summary>
    <label class="row"><input type="checkbox" data-act="toggle" data-k="workerPaused" ${s.workerPaused ? 'checked' : ''}> وقّف الطاقم مؤقتاً (ما بيستلموا أوامر جديدة)</label>
    <label class="field"><span>سقف التشغيلات باليوم</span><input class="input" type="number" min="1" max="200" value="${s.dailyRunCap}" data-act="cap"></label>
    <label class="field"><span>أسماء فريق ركن الحلويات (مفصولة بفاصلة)</span><input class="input" value="${esc((s.team || []).join('، '))}" data-act="team"></label></details>
  <a class="card row press" href="#/health" style="margin-top:12px;text-decoration:none;color:inherit"><span class="hico">${svgOf('gear')}</span><b class="grow">صحة النظام</b><span class="faint small">العامل، Claude، المزامنة، الدرايف</span></a>
  <details class="card sfold" style="margin-top:12px"><summary><b>📲 كيف تثبّتها على الآيفون</b></summary><ol class="small" style="line-height:1.9;padding-inline-start:20px;margin:8px 0 0"><li>افتح الرابط بـ <b>Safari</b>.</li><li>زر المشاركة (المربع مع السهم) ← «إضافة إلى الشاشة الرئيسية» ← إضافة.</li><li>افتح المنصة <b>من الأيقونة</b> مش من Safari، واربطها بالرمز من جوّا (الأيقونة إلها تخزين منفصل عن Safari).</li><li>الإعدادات ← الإشعارات ← «فعّل» ووافق. بدها iOS 16.4 أو أحدث، وبتشتغل بس من الأيقونة.</li><li>جرّب «جرّب إشعار». إذا ما وصل: إعدادات الآيفون ← الإشعارات ← المنصة ← اسمح.</li></ol></details>
  <details class="card stack set-sec" style="margin-top:12px"><summary><h2>📱 الأجهزة</h2></summary><div data-live="pairs" id="pairs-box"><div class="skel"></div></div>
    <button class="btn sm" data-act="install">📲 ثبّت المنصة على هالجهاز</button>
    <button class="btn sm bad" data-act="unpair">افصل هالجهاز</button></details>
  <div class="card small muted" style="margin-top:12px">${PREVIEW ? 'المزامنة: غير متاحة بالمعاينة' : `المزامنة: ${DB.lastSync ? ago(DB.lastSync) : 'لسا'} · بانتظار الإرسال: ${Object.keys(DB.pending).length}`} · <button class="link" data-act="sync-now">زامن الآن</button><br>النسخة ${CFG.VERSION || ''}</div>`;
};
async function loadPairs() {
  const box = $('#pairs-box'); if (!box) return;
  if (PREVIEW) { box.innerHTML = '<div class="faint small">غير متاح بالمعاينة.</div>'; return; }
  try {
    const r = await api('pairs'); if (!r.ok) throw r;
    box.innerHTML = (r.reqs.length ? r.reqs.map(q => `<div class="banner info">📲 طلب ربط من «${esc(q.device)}» · الرمز <b class="mono">${q.code}</b> <button class="btn sm primary" data-act="approve-pair" data-code="${q.code}">وافق</button></div>`).join('') : '')
      + (r.devices.map(d => `<div class="row between small" style="padding:6px 0"><span>📱 ${esc(d.name)} <span class="faint">${ago(d.at)}</span></span><button class="btn sm ghost" data-act="rm-device" data-id="${d.id}">إلغاء</button></div>`).join('') || '<div class="faint small">ما في أجهزة مربوطة غير اللابتوب.</div>');
    iconify(box);
  } catch (e) { box.innerHTML = '<div class="faint small">ما قدرت أجيب الأجهزة.</div>'; }
}

// ───────── الربط ─────────

// ───────── المراجعة الأسبوعية + الملخّص + الرصيد ─────────
// الأسبوع بيبلّش السبت. من الخميس وطالع المراجعة بتخطط للأسبوع الجاي.
function weekStart(s) { const d = parseD(s); return addDays(s, -((d.getDay() + 1) % 7)); }
const planKey = () => weekStart(addDays(today(), 2));
function weekPlan() { const w = S().week; return w && w.key === planKey() ? w : null; }
function weekStrip() {
  const w = weekPlan(); if (!w || !(w.pri || []).filter(Boolean).length) return '';
  return '<a class="weekstrip" href="#/review"><span class="faint tiny">أولويات الأسبوع</span>' + w.pri.filter(Boolean).map((p, i) => '<span class="chip"><b class="mono">' + (i + 1) + '</b> ' + esc(p) + '</span>').join('') + '</a>';
}
function weekStats(from, to) {
  const ts = Object.values(DB.items.tasks).filter(t => !t.deleted && t.kind !== 'list');
  const done = ts.filter(t => t.doneAt && t.doneAt >= from && t.doneAt < to);
  const runs = (AG.runs || []).filter(r => (r.startedAt || 0) >= from && (r.startedAt || 0) < to);
  return { done, runs };
}
function weekSummary() {
  const now = Date.now(), a = weekStats(now - 7 * DAY, now), b = weekStats(now - 14 * DAY, now - 7 * DAY);
  const n = a.done.length, p = b.done.length, td = today();
  const byDay = {}; a.done.forEach(t => { const k = ymd(new Date(t.doneAt)); byDay[k] = (byDay[k] || 0) + 1; });
  const best = Object.entries(byDay).sort((x, y) => y[1] - x[1])[0];
  const byTr = {}; a.done.forEach(t => byTr[t.track] = (byTr[t.track] || 0) + 1);
  const topTr = Object.entries(byTr).sort((x, y) => y[1] - x[1])[0];
  const digs = a.done.filter(t => t.wasDig).length, late = all('tasks').filter(t => !t.doneAt && t.due && t.due < td).length;
  const rd = a.runs.filter(r => r.state === 'done').length, rf = a.runs.filter(r => r.state === 'failed').length;
  const next = upcomingSeasons().find(s => s.d >= td && !isRunning(s)), running = upcomingSeasons().filter(isRunning);
  const L = ['🎬 ملخّص الأسبوع (' + fmtDate(addDays(td, -6)) + ' ← ' + fmtDate(td) + ')'];
  L.push('خلّصت ' + n + ' مهمة' + (p ? (n >= p ? ' ▲ أكثر من الأسبوع الماضي (' + p + ')' : ' ▼ أقل من الأسبوع الماضي (' + p + ')') : '') + '.');
  if (best) L.push('أقوى يوم: ' + fmtDate(best[0]) + ' (' + best[1] + ').');
  if (topTr) L.push('أكثر مسار اشتغلت عليه: ' + trackOf(topTr[0]).name + ' (' + topTr[1] + ').');
  if (digs) L.push('⛏ طلّعت ' + digs + ' من الحفريات.');
  if (a.runs.length) L.push('👥 الطاقم: ' + rd + ' خلّص' + (rf ? '، ' + rf + ' فشل' : '') + ' من ' + a.runs.length + ' تشغيل.');
  if (late) L.push('⚠ ' + late + ' مهمة فات موعدها.');
  L.push('🔥 السلسلة: ' + streak() + ' يوم.');
  if (next) L.push('🪐 الموسم الجاي: ' + next.n + ' (' + fmtDate(next.d) + ').');
  if (running.length) L.push('شغّال حالياً: ' + running.map(x => x.n).join('، ') + '.');
  return L;
}
function summaryCard() { const L = weekSummary(); return '<div class="card summary"><b>' + esc(L[0]) + '</b>' + L.slice(1).map(l => '<div class="small">' + esc(l) + '</div>').join('') + '</div>'; }

VIEWS.review = function () {
  const td = today(), now = Date.now(), from = now - 7 * DAY, w = weekPlan() || {}, pri = (w.pri || []).concat(['', '', '']).slice(0, 3);
  const key = planKey(), nextWeek = key > weekStart(td);
  const newIdeas = all('ideas').filter(i => !i.status || i.status === 'new').length, unread = all('inbox').filter(i => !i.read).length;
  const ts = all('tasks'), seasons = upcomingSeasons().filter(s => s.d <= addDays(td, 42)).sort((a, b) => isRunning(a) - isRunning(b));
  const bad = (AG.runs || []).filter(r => (r.startedAt || 0) >= from && ['failed', 'stopped', 'waiting_approval', 'blocked'].includes(r.state));
  const digs = openTasks().filter(isDig);
  const S5 = [], step = (n, title, body) => { S5.push('<div class="card rv"><div class="row"><span class="rv-n">' + n + '</span><h2 class="grow">' + title + '</h2></div>' + body + '</div>'); return '\u0001' + (n - 1) + '\u0001'; };
  const trRows = TRACKS.map(tr => { const mine = ts.filter(t => t.track === tr.id), done = mine.filter(t => t.doneAt && t.doneAt >= from).length, lateL = mine.filter(t => !t.doneAt && t.due && t.due < td).sort((a, b) => a.due.localeCompare(b.due)), open = mine.filter(t => !t.doneAt).length;
    if (!done && !open) return ''; const p = done + open ? done / (done + open) : 0, old = lateL[0];
    return '<a class="rv-tr2" href="#/track/' + tr.id + '" style="--tint:' + tr.color + '"><div class="row"><i class="dot"></i><b class="grow ellipsis">' + esc(tr.name) + '</b><span class="faint small">خلص ' + done + ' · مفتوح ' + open + '</span></div><div class="xpbar"><i style="--f:' + p.toFixed(2) + '"></i></div>' + (old ? '<div class="small" style="color:var(--warn)">أقدم متأخرة: ' + esc(old.title) + ' (' + diffDays(old.due, td) + ' يوم)</div>' : '') + '</a>'; }).join('');
  const html = '<div class="topbar"><a class="icon-btn" href="#/more" aria-label="رجوع">→</a><div class="title grow">المراجعة الأسبوعية</div></div>'
  + '<p class="muted small">10 دقايق بس. ' + (nextWeek ? 'بتخطّط للأسبوع الجاي (من ' + esc(fmtDate(key)) + ').' : 'بتخطّط لهالأسبوع.') + (w.reviewedAt ? ' آخر مراجعة ' + ago(w.reviewedAt) + '.' : '') + '</p>'
  + '\u0002' + summaryCard() + '\u0002'
  + step(1, 'فضّي الصندوق', '<div class="row wrap"><a class="btn sm" href="#/ideas">💡 ' + newIdeas + ' فكرة ناطرة فرز</a><a class="btn sm" href="#/inbox">🔔 ' + unread + ' إشعار</a>' + (digs.length ? '<a class="btn sm" href="#/digs">⛏ ' + digs.length + ' مدفونة</a>' : '') + '</div>')
  + step(2, 'كل مسار: شو خلص وشو تأخّر', trRows || '<div class="faint small">ما في مهام لسا.</div>')
  + step(3, 'المواسم بالـ 6 أسابيع الجاية', seasons.length ? seasons.slice(0, 8).map(s => { const days = diffDays(td, s.d), lead = (window.OCC_LEAD || {})[s.s] || 0; return '<div class="rv-se"><span class="grow">' + esc(s.n) + '</span><span class="faint small">' + (days <= 0 ? '' : esc(fmtDate(s.d))) + ' · ' + (days <= 0 ? 'شغّال هلأ' : 'بعد ' + days + ' يوم') + (lead && days <= lead ? ' · <b style="color:var(--accent)">وقت التجهيز</b>' : '') + '</span></div>'; }).join('') + '<a class="small" href="#/seasons">كل المواسم</a>' : '<div class="faint small">ما في مواسم قريبة. وقت حلو للحفريات.</div>')
  + step(4, 'الطاقم: شو علِق هالأسبوع', bad.length ? bad.map(r => '<a class="rv-tr" href="#/run/' + r.id + '"><span class="state-chip" data-s="' + r.state + '"><i></i>' + (STATE_NAME[r.state] || r.state) + '</span><span class="grow ellipsis">' + esc(r.title) + '</span></a>').join('') : '<div class="faint small">ولا تشغيل علِق ✓</div>')
  + step(5, '3 أولويات للأسبوع', pri.map((p, i) => '<input class="input" id="wk-p' + i + '" placeholder="أولوية ' + (i + 1) + '" value="' + esc(p) + '" style="margin-top:8px">').join('') + '<button class="btn primary" style="margin-top:12px;width:100%" data-act="week-save">✓ احفظ وخلّص المراجعة</button>');
  return rvStepper(html, S5);
};
function rvStepper(html, S5) {
  const n = S5.length, cur = Math.min(n - 1, +(sessionStorage.getItem('m.rvstep') || 0));
  const nav = '<div class="rv-nav"><div class="rv-dots" aria-label="خطوة ' + (cur + 1) + ' من ' + n + '">' + S5.map((_, i) => '<button class="' + (i === cur ? 'on' : i < cur ? 'done' : '') + '" data-act="rv-step" data-i="' + i + '" aria-label="خطوة ' + (i + 1) + '"></button>').join('') + '<span class="faint small">' + (cur + 1) + '/' + n + '</span></div>'
    + '<div class="row" style="gap:8px">' + (cur ? '<button class="btn" data-act="rv-step" data-i="' + (cur - 1) + '">السابق</button>' : '') + (cur < n - 1 ? '<button class="btn primary grow" data-act="rv-step" data-i="' + (cur + 1) + '">التالي</button>' : '') + '</div></div>';
  return html.replace(/\u0002([\s\S]*?)\u0002/, (m, x) => cur ? '' : x).replace(/\u0001(\d+)\u0001/g, (m, i) => +i === cur ? S5[+i] + nav : '');
}
function saveWeek() {
  const pri = [0, 1, 2].map(i => ($('#wk-p' + i) || {}).value || '').map(s => s.trim());
  if (!pri.some(Boolean)) { toast('اكتب أولوية وحدة عالأقل'); return; }
  setS({ week: { key: planKey(), pri, reviewedAt: Date.now() } }); sessionStorage.removeItem('m.rvstep');
  haptic.ok(); toast('انحفظت المراجعة ✓ الأولويات بتطلع عالرئيسية'); location.hash = '#/home';
}

function usageData() {
  const now = Date.now(), td = today(), runs = AG.runs || [];
  const isToday = r => r.startedAt && ymd(new Date(r.startedAt)) === td, inWeek = r => (r.startedAt || 0) >= now - 7 * DAY;
  const sum = (rs, f) => rs.reduce((s, r) => s + (+f(r) || 0), 0), mins = r => r.startedAt ? ((r.endedAt || now) - r.startedAt) / 6e4 : 0;
  const t = runs.filter(isToday), w = runs.filter(inWeek);
  return { t, w, cap: S().dailyRunCap, costT: sum(t, r => r.cost), costW: sum(w, r => r.cost), minW: sum(w, mins), tokW: sum(w, r => r.tokens), mins, sum };
}
function usageMini() {
  const u = usageData(), f = Math.min(1, u.t.length / u.cap);
  return '<a class="card row" href="#/usage" style="text-decoration:none;gap:14px"><div class="ring-wrap" style="width:44px;height:44px"><div class="ring" style="--p:' + Math.round(f * 100) + ';width:44px;--tint:' + (f > .8 ? 'var(--warn)' : 'var(--accent)') + '"></div></div><div class="grow"><b>' + u.t.length + ' من ' + u.cap + '</b> <span class="muted small">تشغيل اليوم</span><div class="faint small">هالأسبوع ' + u.w.length + ' تشغيل · ' + Math.round(u.minW) + ' دقيقة شغل</div></div></a>';
}
VIEWS.usage = function () {
  const u = usageData(), cr = creditInfo(), f = Math.min(1, u.t.length / u.cap);
  const rows = crew().map(a => { const rs = u.w.filter(r => r.agent === a.id); if (!rs.length) return ''; const ok = rs.filter(r => r.state === 'done').length, bad = rs.filter(r => r.state === 'failed').length;
    return '<div class="rv-tr" style="' + tintStyle(a.track) + '"><span>' + (a.icon || '◉') + '</span><span class="grow ellipsis">' + esc(a.name) + '</span><span class="chip">' + rs.length + '</span>' + (ok ? '<span class="faint small">✓' + ok + '</span>' : '') + (bad ? '<span class="small" style="color:var(--bad)">✕' + bad + '</span>' : '') + '<span class="mono small muted" dir="ltr">' + Math.round(u.sum(rs, u.mins)) + 'د · ≈$' + u.sum(rs, r => r.cost).toFixed(2) + '</span></div>'; }).join('');
  return '<div class="topbar"><a class="icon-btn" href="#/more" aria-label="رجوع">→</a><div class="title grow">استهلاك الرصيد</div></div>'
  + '<div class="bento"><div class="card stat"><div class="faint small">اليوم</div><div class="big">' + u.t.length + '<span class="faint small"> / ' + u.cap + '</span></div><div class="muted small">تشغيل (السقف من الإعدادات)</div><div class="steps" style="margin-top:8px"><i class="on" style="flex:' + Math.max(.001, f) + '"></i><i style="flex:' + Math.max(.001, 1 - f) + '"></i></div></div>'
  + '<div class="card stat"><div class="faint small">هالأسبوع</div><div class="big">' + u.w.length + '</div><div class="muted small">' + Math.round(u.minW) + ' دقيقة شغل' + (u.tokW ? ' · ' + Math.round(u.tokW / 1000) + 'k توكن' : '') + '</div></div>'
  + '<div class="card stat"><div class="faint small">الرصيد بيتجدّد</div><div class="big" style="font-size:22px">' + cr.txt + '</div><div class="muted small">الساعة 8 المسا</div></div></div>'
  + '<div class="section-h"><h2>كل موظف (آخر 7 أيام)</h2></div><div class="card">' + (rows || '<div class="faint small">ما اشتغل حدا هالأسبوع.</div>') + '</div>'
  + '<details class="sfold" style="margin-top:10px"><summary>؟ شو يعني الدولار</summary><p class="faint small">الدولار هون رقم تقديري بيرجعه Claude (كأنه سعر الـ API)، والاشتراك ما بيخصم منه فلوس. فايدته تعرف مين الموظف الأثقل. اليوم: ≈$' + u.costT.toFixed(2) + ' · الأسبوع: ≈$' + u.costW.toFixed(2) + '.</p></details>';
};


// ───────── تقويم المحتوى (عناصر kind:'post' بالخادم الخاص، مش بالواجهة العامة) ─────────
const PFLAG_S = { LIC: 'ترخيص', INF: 'مؤثرين', UGC: 'موافقة صور', OFFICIAL: 'شعار وطني', MOON: 'الهلال', PDPL: 'بيانات', CLAIM: 'ادعاء', CHECK: 'تحقق', GEO: 'منطقة', ETIQUETTE: 'آداب رمضان' };
const PSTAT = ['اقتراح', 'بالتصميم', 'جاهز', 'منشور'];
const PFLAG = { LIC: 'ترخيص العرض/التخفيض (رقم وتاريخ وسعر قبل وبعد)', INF: 'مؤثرين: موثوق وإفصاح', UGC: 'موافقة أصحاب الصور', OFFICIAL: 'شعار وطني رسمي', MOON: 'مرتبط برؤية الهلال', PDPL: 'جمع بيانات شخصية', CLAIM: 'ادعاءات بدها إثبات', CHECK: 'بدها تحقق', GEO: 'لمنطقة محددة بس (تأكد من الاستهداف)', ETIQUETTE: 'آداب رمضان: لا أكل ولا شرب نهاراً بالتصوير والنشر' };
const posts = tr => Object.values(DB.items.tasks || {}).filter(x => x.kind === 'post' && !x.deleted && (!tr || x.track === tr)).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')));
const postHoles = p => /\[[^\]]*\]/.test((p.caption || '') + ' ' + (p.budget || '') + ' ' + (p.promo || ''));
const postFlags = p => (p.flags || '').split(',').map(x => x.trim()).filter(Boolean);
function postRow(p) {
  const warn = postHoles(p) || postFlags(p).length;
  return '<button class="post-row" data-act="post" data-id="' + p.id + '"><span class="small muted post-d">' + esc(fmtDay(p.date)) + '</span><span class="grow ellipsis">' + (p.postType === 'إعلان' ? '<b style="color:var(--accent)">إعلان · </b>' : '') + esc(p.title) + '</span>' + (warn ? '<span class="pflag" title="' + esc(postFlags(p).map(f => PFLAG[f] || f).join('، ')) + '">' + esc(postHoles(p) ? 'خانات ناقصة' : (PFLAG_S[postFlags(p)[0]] || postFlags(p)[0]) + (postFlags(p).length > 1 ? ' +' + (postFlags(p).length - 1) : '')) + '</span>' : '') + '<span class="chip" data-st="' + esc(p.status || 'اقتراح') + '">' + esc(p.status || 'اقتراح') + '</span></button>';
}
function contentStrip(tr) {
  const ps = posts(tr); if (!ps.length) return '';
  const td = today(), up = ps.filter(p => p.date >= td && p.status !== 'منشور');
  return '<div class="section-h"><h2>تقويم المحتوى</h2><a href="#/content/' + tr + '">الكل (' + ps.length + ')</a></div><div class="card">' + (up.slice(0, 5).map(postRow).join('') || '<div class="faint small">ما في بوستات جاية.</div>') + '</div>';
}
VIEWS.content = function (tr) {
  if (!TRACKS.some(t => t.id === tr)) return VIEWS.notfound();
  const t = trackOf(tr), ps = posts(tr), td = today(), up = ps.filter(p => p.date >= td), past = ps.filter(p => p.date < td);
  const by = {}; up.forEach(p => (by[p.phase || 'بدون مرحلة'] = by[p.phase || 'بدون مرحلة'] || []).push(p));
  const done = ps.filter(p => p.status === 'منشور').length, holes = ps.filter(p => postHoles(p) && p.status !== 'منشور').length;
  return '<div class="topbar"><a class="icon-btn" href="#/track/' + tr + '" aria-label="رجوع">→</a><div class="grow"><div class="title">تقويم المحتوى</div><div class="faint small">' + esc(t.name) + ' · ' + ps.length + ' بوست · منشور ' + done + '</div></div></div>'
    + '<p class="muted small">كلها مسودات. المنصة ما بتنشر إشي لحالها: «منشور» يعني إنت نشرته.' + (holes ? ' <b style="color:var(--warn)">' + holes + ' نص فيه خانات [ ] لازم تنعبّى.</b>' : '') + '</p>'
    + (Object.keys(by).map(ph => '<div class="section-h"><h2>' + esc(ph) + '</h2><span class="faint small">' + by[ph].length + '</span></div><div class="card">' + by[ph].map(postRow).join('') + '</div>').join('') || '<div class="empty">ما في بوستات جاية.</div>')
    + (past.length ? '<details class="sfold" style="margin-top:16px"><summary>اللي فات (' + past.length + ')</summary><div class="card">' + past.map(postRow).join('') + '</div></details>' : '');
};
function postSheet(p) {
  const fl = postFlags(p), holes = postHoles(p);
  sheet('<h2>' + esc(p.title) + '</h2><div class="faint small">' + esc(fmtDate(p.date)) + (p.time ? ' · ' + esc(p.time) : '') + (p.format ? ' · ' + esc(p.format) : '') + (p.channel ? ' · ' + esc(p.channel) : '') + (p.tier ? ' · ' + esc(p.tier) : '') + '</div>'
    + ((p.moment || p.goal || p.promo || p.budget || p.utm || p.postType === 'إعلان') ? '<div class="row wrap" style="margin-top:8px;gap:6px">' + [p.postType === 'إعلان' ? 'إعلان مدفوع' : '', p.moment ? 'اللحظة: ' + p.moment : '', p.goal ? 'الهدف: ' + p.goal : '', p.promo ? 'الرمز: ' + p.promo : '', p.budget ? 'الميزانية: ' + p.budget + ' ر.س' : '', p.utm ? 'UTM: ' + p.utm : ''].filter(Boolean).map(x => '<span class="chip">' + esc(x) + '</span>').join('') + '</div>' : '')
    + (fl.length ? '<div class="banner" style="margin-top:10px">⚠ قبل النشر تأكد: ' + fl.map(f => esc(PFLAG[f] || f)).join('، ') + '</div>' : '')
    + (holes ? '<div class="banner" style="margin-top:10px">⚠ فيه خانات [ ] لازم تنعبّى قبل النشر (بالنص أو الميزانية أو الرمز).</div>' : '')
    + (p.caption ? '<div class="section-h"><h3>النص</h3><button class="btn sm" data-act="post-copy" data-id="' + p.id + '">انسخ</button></div><div class="card result" style="white-space:pre-wrap">' + esc(p.caption) + '</div>' : '')
    + (p.brief ? '<div class="section-h"><h3>بريف التصميم</h3>' + (p.designDue ? '<span class="faint small">التسليم ' + esc(fmtDate(p.designDue)) + '</span>' : '') + '</div><div class="card small" style="white-space:pre-wrap">' + esc(p.brief) + '</div>' : '')
    + (p.notes ? '<div class="faint small" style="margin-top:8px;white-space:pre-wrap">' + esc(p.notes) + '</div>' : '')
    + '<div class="row wrap" style="margin-top:12px;gap:8px"><button class="btn sm" data-act="post-task" data-id="' + p.id + '">' + (Object.values(DB.items.tasks || {}).some(t => t.postId === p.id && !t.deleted) ? 'مهمة التصميم' : '+ مهمة تصميم') + '</button><button class="btn sm" data-act="ai-post" data-id="' + p.id + '">✨ المبدع يجهّز النص والبريف</button></div>'
    + '<div class="section-h"><h3>الحالة</h3></div><div class="chips">' + PSTAT.map(x => '<button class="chip ' + ((p.status || 'اقتراح') === x ? 'on' : '') + '" data-act="post-status" data-id="' + p.id + '" data-v="' + x + '">' + x + '</button>').join('') + '</div>');
}

function viewPair() {
  let code = sessionStorage.getItem('m.pcode'), secret = sessionStorage.getItem('m.psecret');
  if (!code) { code = String(Math.floor(1000 + Math.random() * 9000)); secret = Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join(''); sessionStorage.setItem('m.pcode', code); sessionStorage.setItem('m.psecret', secret); }
  return `<div class="pair"><div class="logo"></div><h1>المنصة</h1><p class="muted">اربط هالجهاز مرة وحدة، وبعدها كل شي بيتزامن.</p>
    <div class="code">${code}</div>
    <ol class="small" style="text-align:right;line-height:1.9;padding-inline-start:18px"><li>على اللابتوب افتح مجلد <b>المنصة</b> على سطح المكتب.</li><li>دبل كلك على <b>«ربط جهاز.cmd»</b>.</li><li>اكتب الرمز اللي فوق واضغط Enter.</li></ol><p class="faint small">أو من جهاز مربوط: الإعدادات ← الأجهزة ← وافق.</p>
    <p class="faint tiny" id="pair-st">بستنى الموافقة…</p>
    <details style="margin-top:20px;text-align:right"><summary class="faint small">عندي رمز دخول كامل</summary><div class="row" style="margin-top:8px"><input class="input grow" id="tok" type="password" placeholder="الصق الرمز هون" autocomplete="off"><button class="btn" data-act="use-token">ادخل</button></div></details></div>`;
}
let pairT;
function startPairPoll() {
  if (pairT) return;
  const code = sessionStorage.getItem('m.pcode'), secret = sessionStorage.getItem('m.psecret');
  const dev = (/android/i.test(navigator.userAgent) ? 'أندرويد' : /iphone|ipad/i.test(navigator.userAgent) ? 'آيفون' : /windows/i.test(navigator.userAgent) ? 'ويندوز' : 'جهاز') + ' · ' + new Date().toLocaleDateString('ar-JO-u-nu-latn');
  api('pair_req', { code, secret, device: dev }).catch(() => {});
  pairT = setInterval(async () => {
    try {
      const r = await api('pair_check', { secret });
      if (r.ok && r.status === 'approved' && r.token) { clearInterval(pairT); pairT = null; setToken(r.token); toast('انربط الجهاز ✓'); }
      else if (r.error === 'expired') { sessionStorage.removeItem('m.pcode'); clearInterval(pairT); pairT = null; render(); }
    } catch (e) { const el = $('#pair-st'); if (el) el.textContent = 'ما في اتصال بالخادم… بحاول كمان'; }
  }, 3000);
}
function setToken(t) { TOKEN = t; LS.setItem('m.token', t); DB.rev = 0; saveDB(); render(); doSync(); pollAgents(); }

// ───────── الورقة السفلية ─────────
function sheet(html) { $('#sheet').innerHTML = '<div class="grab"></div>' + html; iconify($('#sheet')); $('#sheet').classList.add('on'); $('#sheet-bg').classList.add('on'); const f = $('#sheet [autofocus]'); if (f) setTimeout(() => f.focus(), 300); }
function closeSheet() { $('#sheet').classList.remove('on'); $('#sheet-bg').classList.remove('on'); }
function taskSheet(t, preset) {
  const isNew = !t; t = t || Object.assign({ track: 'general', stage: 'جاهز', diff: 1 }, preset || {});
  const tr = trackOf(t.track), team = S().team || [];
  const links = [t.fromIdea && DB.items.ideas[t.fromIdea] ? `<button class="chip" data-act="idea-open" data-id="${t.fromIdea}">💡 الفكرة</button>` : '', t.season ? `<button class="chip" data-act="season-open" data-n="${esc(t.season)}">🪐 ${esc(t.season)}</button>` : '', t.postId && DB.items.tasks[t.postId] ? `<button class="chip" data-act="post" data-id="${t.postId}">📅 البوست</button>` : ''].join('');
  sheet(`<h2>${isNew ? 'مهمة جديدة' : 'تعديل المهمة'}</h2>${links ? `<div class="row wrap" style="gap:6px;margin:-4px 0 10px">${links}</div>` : ''}
  <label class="field"><span>شو المهمة؟</span><input class="input" id="f-title" value="${esc(t.title || '')}" autofocus></label>
  <label class="field"><span>أول خطوة (دقيقتين)</span><input class="input" id="f-first" value="${esc(t.firstStep || '')}" placeholder="مثلاً: افتح الملف واكتب العنوان"></label>
  <div class="field"><span>المسار</span><div class="chips">${TRACKS.map(x => `<button class="chip ${x.id === t.track ? 'on' : ''}" style="--tint:${x.color}" data-pick="track" data-v="${x.id}"><i class="dot"></i>${esc(x.name)}</button>`).join('')}</div></div>
  <div class="field"><span>القسم</span><select class="input" id="f-sec"><option value="">—</option>${tr.sections.map(s => `<option ${t.section === s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></div>
  <div class="row" style="gap:10px"><label class="field grow"><span>المرحلة</span><select class="input" id="f-stage">${STAGES.map(s => `<option ${t.stage === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label>
    <label class="field grow"><span>الموعد</span><input class="input" type="date" id="f-due" value="${t.due || ''}"></label></div>
  <div class="field"><span>كم بدها وقت تقريباً؟</span><div class="chips" style="flex-wrap:wrap">${[15, 30, 60, 120, 180].map(m => `<button class="chip ${(t.est || 0) === m ? 'on' : ''}" data-pick="est" data-v="${m}">${fmtMins(m)}</button>`).join('')}</div></div>
  <div class="field"><span>الصعوبة</span><div class="chips">${DIFF.map(d => `<button class="chip ${d.v === (t.diff || 1) ? 'on' : ''}" data-pick="diff" data-v="${d.v}">${d.n} · ${d.xp}</button>`).join('')}</div></div>
  <div class="row" style="gap:10px"><label class="field grow"><span>مين ماسكها؟</span><input class="input" id="f-who" list="team-l" value="${esc(t.who || '')}" placeholder="إنت"><datalist id="team-l">${team.map(n => `<option>${esc(n)}</option>`).join('')}</datalist></label>
    <label class="field grow"><span>ناطر مين؟</span><input class="input" id="f-wait" value="${esc(t.waitingOn || '')}"></label></div>
  <label class="field"><span>ملاحظات</span><textarea class="input" id="f-notes">${esc(t.notes || '')}</textarea></label>
  <div class="row wrap"><button class="btn primary grow" data-act="save-task" data-id="${t.id || ''}">حفظ</button>
    ${!isNew ? `<button class="btn" data-act="today-toggle" data-id="${t.id}">${t.today === today() ? '− من اليوم' : '+ لليوم'}</button><button class="btn" data-act="delegate" data-id="${t.id}">🤖 لموظف</button><button class="btn ok" data-act="done" data-id="${t.id}">✓</button><button class="btn ghost bad" data-act="del-task" data-id="${t.id}">أرشفة</button>` : ''}</div>`);
  const sh = $('#sheet'); sh.dataset.track = t.track; sh.dataset.diff = t.diff || 1; sh._preset = isNew ? Object.assign({}, preset || {}) : null; sh.dataset.est = t.est || '';
}
function readTaskSheet(t) {
  const sh = $('#sheet');
  t.title = $('#f-title').value.trim(); t.firstStep = $('#f-first').value.trim(); t.track = sh.dataset.track; t.section = $('#f-sec').value;
  t.stage = $('#f-stage').value; t.due = $('#f-due').value; t.diff = +sh.dataset.diff; t.who = $('#f-who').value.trim(); t.waitingOn = $('#f-wait').value.trim(); t.notes = $('#f-notes').value.trim(); if (+sh.dataset.est) t.est = +sh.dataset.est;
  return t;
}
function postponeSheet(t) {
  if ((t.postponed || 0) >= 3) {
    return sheet(`<h2>صارت ${t.postponed} مرات 🤔</h2><p class="muted">«${esc(t.title)}» عم تتأجل كثير. بدل تأجيل رابع، اختار وحدة:</p>
    <div class="stack"><button class="btn primary block" data-act="five" data-id="${t.id}">ابدأها 5 دقايق هلأ</button><button class="btn block" data-act="edit" data-id="${t.id}">قسّمها لخطوة أصغر</button><button class="btn block" data-act="delegate" data-id="${t.id}">🤖 سلّمها لموظف رقمي</button><button class="btn block ghost" data-act="del-task" data-id="${t.id}">أرشفها (مش مهمة)</button></div>`);
  }
  sheet(`<h2>تأجيل «${esc(t.title)}»</h2><div class="field"><span>لإيمتى؟</span><div class="chips">${[['1', 'بكرا'], ['2', 'بعد بكرا'], ['7', 'الأسبوع الجاي']].map(([d, l]) => `<button class="chip ${d === '1' ? 'on' : ''}" data-pick="pdays" data-v="${d}">${l}</button>`).join('')}</div></div>
  <div class="field"><span>ليش؟ (بيساعدك تفهم نفسك)</span><div class="chips">${['تعبان', 'ناطر حدا', 'مش واضحة', 'مش مهمة هلأ'].map((r, i) => `<button class="chip ${i === 0 ? 'on' : ''}" data-pick="preason" data-v="${r}">${r}</button>`).join('')}</div></div>
  <button class="btn primary block" data-act="do-postpone" data-id="${t.id}">أجّل</button>`);
  $('#sheet').dataset.pdays = '1'; $('#sheet').dataset.preason = 'تعبان';
}
function fabSheet() {
  const rt = route(), cur = (['track', 'content'].includes(rt.name) && TRACKS.find(x => x.id === rt.arg)) ? rt.arg : 'general';
  sheet(`<div class="row"><h2 class="grow">التقاط سريع</h2><button class="btn sm ghost" data-act="search">🔍 دوّر</button></div><div class="chips" style="margin-bottom:12px"><button class="chip on" data-pick="cap" data-v="task">مهمة</button><button class="chip" data-pick="cap" data-v="idea">فكرة</button><button class="chip" data-pick="cap" data-v="cmd">أمر لموظف</button></div>
  <textarea class="input" id="cap-text" placeholder="اكتب بسرعة…" autofocus></textarea>
  <div class="chips" style="margin-top:10px;flex-wrap:wrap;overflow:visible" id="cap-tracks">${TRACKS.map(x => `<button class="chip ${x.id === cur ? 'on' : ''}" style="--tint:${x.color}" data-pick="track" data-v="${x.id}"><i class="dot"></i>${esc(x.name)}</button>`).join('')}</div>
  <button class="btn primary block" style="margin-top:12px" data-act="capture">احفظ</button>
  <button class="btn ghost block" style="margin-top:6px" data-act="new-task" data-track="${cur}">نموذج كامل للمهمة</button>`);
  $('#sheet').dataset.cap = 'task'; $('#sheet').dataset.track = cur;
}

// ───────── مؤقت التركيز ─────────
let focusI;
function startFocus(id, mins) {
  const t = DB.items.tasks[id]; if (!t) return;
  LS.setItem('m.timer', JSON.stringify({ id, end: Date.now() + mins * 6e4, mins }));
  if (!t.startedAt) { t.startedAt = Date.now(); put('tasks', t); }
  clapper(mins === 5 ? '5 دقايق' : W('start') + '!'); setTimeout(showFocus, quiet() ? 0 : 600);
}
function showFocus() {
  const tm = JSON.parse(LS.getItem('m.timer') || 'null'); if (!tm) return;
  const t = DB.items.tasks[tm.id]; let el = $('#focus');
  if (!el) { el = document.createElement('div'); el.id = 'focus'; document.body.append(el); }
  el.innerHTML = `<div class="reels"><div class="reel"></div><div class="reel"></div></div><div class="clock" id="fclock">--:--</div><div class="ftask">${esc(t ? t.title : '')}</div>${t && t.firstStep ? `<div class="muted">أول خطوة: ${esc(t.firstStep)}</div>` : ''}
    <div class="row"><button class="btn primary" data-act="focus-done">✓ ${W('done')}</button><button class="btn" data-act="focus-stop">وقف</button></div><div class="faint tiny">البدء لحاله إنجاز. كمّل لحد ما يخلص الوقت أو المهمة.</div>`;
  clearInterval(focusI);
  const tick = () => { const left = Math.max(0, tm.end - Date.now()), c = $('#fclock'); if (c) c.textContent = z(Math.floor(left / 6e4)) + ':' + z(Math.floor(left % 6e4 / 1000)); if (!left) { clearInterval(focusI); sound('alert'); haptic.ok(); if (c) c.textContent = W('cut'); toast('خلص الوقت. ' + (tm.mins === 5 ? 'شفت؟ بلّشت. كمّل إذا بدك' : 'خذ استراحة 5 دقايق')); } };
  tick(); focusI = setInterval(tick, 1000);
}
function endFocus(done) {
  const tm = JSON.parse(LS.getItem('m.timer') || 'null'); clearInterval(focusI); LS.removeItem('m.timer'); const el = $('#focus'); if (el) el.remove();
  if (done && tm) completeTask(tm.id, null); else render();
}

// ───────── الأفكار: سحب ─────────
function bindDeck() {
  const card = $('.icard.top'); if (!card) return;
  let sx, sy, dx = 0, dy = 0, drag = false;
  card.addEventListener('pointerdown', e => { drag = true; sx = e.clientX; sy = e.clientY; card.setPointerCapture(e.pointerId); card.classList.add('dragging'); });
  card.addEventListener('pointermove', e => {
    if (!drag) return; dx = e.clientX - sx; dy = e.clientY - sy;
    card.style.transform = `translate(${dx}px,${Math.min(0, dy)}px) rotate(${dx / 18}deg)`;
    const edge = card.querySelector('.edge'), dir = dy < -70 && Math.abs(dx) < 80 ? 'up' : dx > 0 ? 'right' : 'left';
    edge.style.opacity = Math.min(1, Math.max(Math.abs(dx), -dy) / 110); edge.style.setProperty('--c', dir === 'right' ? 'var(--ok)' : dir === 'up' ? 'var(--info)' : 'var(--bad)');
  });
  const end = () => { if (!drag) return; drag = false; card.classList.remove('dragging');
    if (dx > 100) ideaSwipe('right'); else if (dx < -100) ideaSwipe('left'); else if (dy < -100) ideaSwipe('up'); else card.style.transform = ''; dx = dy = 0; };
  card.addEventListener('pointerup', end); card.addEventListener('pointercancel', end);
}
function ideaSwipe(dir) {
  const card = $('.icard.top'); if (!card) return; const i = DB.items.ideas[card.dataset.idea]; if (!i) return;
  card.style.transition = 'transform .32s var(--ease-out),opacity .32s'; card.style.opacity = 0;
  card.style.transform = dir === 'right' ? 'translateX(130%) rotate(14deg)' : dir === 'left' ? 'translateX(-130%) rotate(-14deg)' : 'translateY(-130%)';
  haptic.tap();
  setTimeout(() => {
    if (dir === 'right') { ideaStart(i); }
    else { i.status = dir === 'left' ? 'dismissed' : 'later'; put('ideas', i); }
    render();
  }, 300);
}
function ideaStart(i) {
  i.status = 'started'; put('ideas', i);
  const nt = put('tasks', { fromIdea: i.id, season: i.season || '', title: i.hook || i.text, track: i.track || 'ideas', stage: 'جاهز', diff: 2, firstStep: i.firstStep || '', notes: [i.format && 'الصيغة: ' + i.format, i.why && 'ليش: ' + i.why].filter(Boolean).join('\n'), section: i.format && /تيك/.test(i.format) ? 'تيك توك' : '' });
  if (nt && nt.id) { whenSheet(nt); toastUndo('صارت مهمة بمسار ' + trackOf(i.track).name, () => { nt.deleted = true; put('tasks', nt); i.status = 'new'; put('ideas', i); closeSheet(); render(); }); }
  else toast('صارت مهمة بمسار ' + trackOf(i.track).name + ' ✓');
}

// ───────── الإشعارات ─────────
function b64u(s) { const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); }
async function enablePush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return toast(/iphone|ipad/i.test(navigator.userAgent) ? 'ثبّت المنصة على الشاشة الرئيسية أول، وافتحها من هناك' : 'هالمتصفح ما بيدعم الإشعارات');
  if (!CFG.VAPID) return toast('مفتاح الإشعارات مش مضبوط');
  const p = await Notification.requestPermission(); if (p !== 'granted') { render(); return toast('ما انعطى الإذن'); }
  try {
    const reg = await navigator.serviceWorker.ready; let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(CFG.VAPID) });
    const j = sub.toJSON(); let h = 0; for (const c of j.endpoint) h = (h * 31 + c.charCodeAt(0)) | 0;
    put('subs', { id: 's' + (h >>> 0).toString(36), sub: j, device: navigator.userAgent.slice(0, 80), at: Date.now() });
    LS.setItem('m.push', '1'); toast('الإشعارات شغّالة ✓'); render(); doSync();
  } catch (e) { toast('صار خطأ بالاشتراك: ' + e.message); }
}
async function testPush() {
  try { const reg = await navigator.serviceWorker.ready; if (Notification.permission === 'granted') reg.showNotification('تجربة من الجهاز ✓', { body: 'هيك بيطلع الإشعار.', icon: 'icons/icon-192.png', badge: 'icons/badge.png', dir: 'rtl', lang: 'ar' }); } catch (e) {}
  sendCmd('test_push', 'watcher', 'تجربة');
}
let deferredInstall; window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredInstall = e; });


// ───────── البحث الشامل (أمر سريع): Ctrl+K أو / ─────────
const norm = s => String(s || '').toLowerCase().replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي');
function quickTargets() {
  return [['home', 'الاستوديو'], ['tracks', 'المسارات'], ['crew', 'الطاقم'], ['seasons', 'المواسم'], ['ideas', 'الأفكار'], ['review', 'المراجعة الأسبوعية'], ['inbox', 'الصندوق'], ['digs', 'الحفريات'], ['stats', 'الإحصاءات'], ['numbers', 'تقارير ركن الحلويات'], ['usage', 'استهلاك الرصيد'], ['health', 'صحة النظام'], ['settings', 'الإعدادات'], ['track/personal', 'قوائم بموعد (السفر…)']]
    .map(([h, n]) => ({ k: 'شاشة', t: n, go: '#/' + h }))
    .concat(TRACKS.map(x => ({ k: 'مسار', t: x.name, go: '#/track/' + x.id })),
      TRACKS.filter(x => posts(x.id).length).map(x => ({ k: 'محتوى', t: 'تقويم المحتوى · ' + x.name, go: '#/content/' + x.id })),
      crew().map(a => ({ k: 'موظف', t: a.name, go: '#/agent/' + a.id })),
      [{ k: 'أمر', t: 'مهمة جديدة', act: 'new-task' }, { k: 'أمر', t: 'اقترح مهمة اليوم (المساعد)', act: 'ai-today' }, { k: 'أمر', t: 'لخّص الصندوق (المساعد)', act: 'ai-inbox' },
        { k: 'أمر', t: 'قائمة بموعد جديدة', act: 'new-list' }, { k: 'أمر', t: 'مناسبة جديدة', act: 'new-season' }]);
}
function searchAll(q) {
  const n = norm(q).trim(), base = quickTargets();
  if (!n) return base.filter(x => x.k === 'أمر' || x.k === 'شاشة');
  const hit = (...xs) => xs.some(s => norm(s).includes(n)), out = base.filter(x => hit(x.t));
  const T = Object.values(DB.items.tasks || {}).filter(t => !t.deleted && !t.archivedAt);
  T.filter(t => !t.kind && hit(t.title, t.notes, t.season)).sort((a, b) => !!a.doneAt - !!b.doneAt).slice(0, 10)
    .forEach(t => out.push({ k: t.doneAt ? 'مهمة خلصت' : 'مهمة', t: t.title, sub: trackOf(t.track).name + (t.due ? ' · ' + fmtDate(t.due) : ''), act: 'edit', id: t.id }));
  T.filter(t => t.kind === 'list' && hit(t.title)).forEach(t => out.push({ k: 'قائمة', t: t.title, go: '#/track/personal' }));
  Object.values(DB.items.ideas || {}).filter(i => !i.deleted && i.status !== 'dismissed' && hit(i.hook, i.text, i.season)).slice(0, 8)
    .forEach(i => out.push({ k: 'فكرة', t: i.hook || i.text, sub: trackOf(i.track || 'ideas').name, act: 'idea-open', id: i.id }));
  allSeasons().filter(s => hit(s.n)).slice(0, 6).forEach(s => out.push({ k: 'موسم', t: s.n, sub: fmtDate(s.d), act: 'season-open', n: s.n }));
  T.filter(t => t.kind === 'post' && hit(t.title, t.caption, t.promo, t.phase)).slice(0, 8)
    .forEach(t => out.push({ k: t.postType === 'إعلان' ? 'إعلان' : 'بوست', t: t.title, sub: fmtDate(t.date) + ' · ' + trackOf(t.track).name, act: 'post', id: t.id }));
  outputs().filter(o => hit(o.title, o.rel)).forEach(o => out.push({ k: 'مخرج', t: o.title, sub: trackOf(o.track).name + ' · على اللابتوب', go: '#/track/' + o.track }));
  all('inbox').filter(i => hit(i.title, i.body)).slice(0, 5).forEach(i => out.push({ k: 'إشعار', t: i.title, go: i.url || '#/inbox' }));
  return out.slice(0, 40);
}
function keysSheet() {
  sheet('<h2>اختصارات الكيبورد</h2><div class="keys">' + [['Ctrl K أو /', 'بحث وتنقّل لأي مكان'], ['N', 'مهمة جديدة'], ['J / K', 'المهمة الجاية / اللي قبل'], ['Enter', 'خلصت (للمهمة المحددة)'], ['X', 'أجّل (للمهمة المحددة)'], ['↑ / ↓', 'رتّب الأولوية (على مقبض السحب)'], ['?', 'هالقائمة']].map(([k, d]) => '<div class="row"><kbd>' + k + '</kbd><span class="grow">' + d + '</span></div>').join('') + '</div>');
}
function openSearch(q) {
  sheet('<h2>دوّر أو روح لأي مكان</h2><input class="input" id="qs-in" type="search" autocomplete="off" enterkeyhint="go" placeholder="مهمة، فكرة، موسم، بوست، موظف، شاشة…" value="' + esc(q || '') + '" autofocus><div id="qs-res" class="qs-res" role="listbox"></div>');
  const i = $('#qs-in'), draw = () => {
    const r = searchAll(i.value);
    $('#qs-res').innerHTML = r.length ? r.map(x => '<button class="qs-row" role="option" data-act="' + (x.act || 'go') + '"' + (x.id ? ' data-id="' + esc(x.id) + '"' : '') + (x.go ? ' data-h="' + esc(x.go) + '"' : '') + (x.n ? ' data-n="' + esc(x.n) + '"' : '') + '><span class="qs-k">' + esc(x.k) + '</span><span class="grow ellipsis">' + esc(x.t) + (x.sub ? '<small class="faint"> · ' + esc(x.sub) + '</small>' : '') + '</span></button>').join('')
      : '<div class="faint small" style="padding:14px 4px">ما لقيت إشي. جرّب كلمة ثانية أو جزء من الاسم.</div>';
  };
  i.oninput = draw; draw();
}

// ───────── الربط: موسم ← فكرة ← مهمة ← بوست ← موظف ─────────
const linkedTo = n => ({ tasks: Object.values(DB.items.tasks || {}).filter(t => !t.deleted && !t.kind && t.season === n), ideas: Object.values(DB.items.ideas || {}).filter(i => !i.deleted && i.season === n && i.status !== 'dismissed') });
function seasonSheet(n) {
  const s = allSeasons().find(x => x.n === n); if (!s) return toast('ما لقيت الموسم');
  const L = linkedTo(n);
  sheet('<div class="seasons">' + seasonCard(s) + '</div>'
    + (L.ideas.length ? '<div class="section-h"><h3>أفكاره</h3></div>' + L.ideas.map(i => '<button class="qs-row" data-act="idea-open" data-id="' + i.id + '"><span class="qs-k">فكرة</span><span class="grow ellipsis">' + esc(i.hook || i.text) + '</span></button>').join('') : '')
    + (L.tasks.length ? '<div class="section-h"><h3>مهامه</h3></div>' + L.tasks.map(t => '<button class="qs-row" data-act="edit" data-id="' + t.id + '"><span class="qs-k">' + (t.doneAt ? 'خلصت' : 'مهمة') + '</span><span class="grow ellipsis">' + esc(t.title) + '</span></button>').join('') : '')
    + (!L.ideas.length && !L.tasks.length ? '<p class="faint small" style="margin-top:10px">لسا ما في أفكار ولا مهام مربوطة. ابدأ بـ «أفكار» أو «+ مهمة» فوق.</p>' : ''));
}
function ideaSheet(i) {
  if (!i) return;
  const task = Object.values(DB.items.tasks || {}).find(t => t.fromIdea === i.id && !t.deleted);
  sheet('<div class="faint small">' + esc(trackOf(i.track || 'ideas').name) + (i.season ? ' · موسم ' + esc(i.season) : '') + (i.source === 'ai' ? ' · من المبدع' : '') + '</div><h2>' + esc(i.hook || i.text) + '</h2>'
    + (i.format ? '<div class="small">الصيغة: ' + esc(i.format) + '</div>' : '') + (i.why ? '<div class="small muted">ليش هلأ: ' + esc(i.why) + '</div>' : '') + (i.firstStep ? '<div class="small muted">أول خطوة: ' + esc(i.firstStep) + '</div>' : '')
    + '<div class="row wrap" style="margin-top:14px;gap:8px">' + (task ? '<button class="btn grow" data-act="edit" data-id="' + task.id + '">افتح المهمة</button>' : '<button class="btn primary grow" data-act="idea-start" data-id="' + i.id + '">حوّلها لمهمة</button>')
    + '<button class="btn" data-act="ai-brief" data-id="' + i.id + '">✨ بريف من المبدع</button>' + (i.season ? '<button class="btn ghost" data-act="season-open" data-n="' + esc(i.season) + '">🪐 الموسم</button>' : '') + '</div>');
}
// بعد «ابدأ» على فكرة: إمتى؟ وأول خطوة، وتراجع
function whenSheet(t) {
  const d1 = addDays(today(), 1), d7 = addDays(today(), (4 - new Date().getDay() + 7) % 7);
  sheet('<h2>صارت مهمة. إمتى؟</h2><div class="faint small ellipsis" style="margin-bottom:10px">' + esc(t.title) + '</div>'
    + '<div class="chips" style="flex-wrap:wrap">' + [['today', 'اليوم'], ['tomorrow', 'بكرا'], ['week', 'هالأسبوع'], ['later', 'بعدين']].map(([v, n], k) => '<button class="chip ' + (k === 3 ? 'on' : '') + '" data-pick="when" data-v="' + v + '">' + n + '</button>').join('') + '</div>'
    + '<label class="field" style="margin-top:12px"><span>أول خطوة (اختياري)</span><input class="input" id="w-first" value="' + esc(t.firstStep || '') + '" placeholder="شغلة دقيقتين تبلّش فيها"></label>'
    + '<button class="btn primary block" style="margin-top:12px" data-act="when-save" data-id="' + t.id + '" data-d1="' + d1 + '" data-d7="' + d7 + '">تمام</button>');
  $('#sheet').dataset.when = 'later';
}

// ───────── المساعد: الطاقم بيوفّر وقتك (بيشتغل أول ما Claude يتسجّل دخول) ─────────
const aiRun = (agent, prompt, meta) => sendCmd('run', agent, prompt.slice(0, 3900), { meta: Object.assign({ ai: true }, meta || {}) }).then(c => { if (c) { closeSheet(); location.hash = '#/agent/' + agent; } });
function aiCard() {
  return '<div class="card stack ai-card"><div class="row"><h3 class="grow">✨ المساعد</h3><span class="faint tiny">' + (workerOnline() ? 'جاهز' : 'بيشتغل لما اللابتوب يتصل') + '</span></div>'
    + '<div class="row wrap" style="gap:8px"><button class="btn sm" data-act="ai-today">اقترح مهمة اليوم</button><button class="btn sm" data-act="ai-inbox">لخّص الصندوق</button><button class="btn sm ghost" data-act="search">🔍 دوّر</button></div></div>';
}

// ───────── الأحداث ─────────
function toast(m) { const t = $('#toast'); clearTimeout(toast.k); t.innerHTML = `<div>${esc(m)}</div>`; }
function toastUndo(m, undo) {
  const t = $('#toast'); clearTimeout(toast.k);
  t.innerHTML = `<div class="undo"><span>${esc(m)}</span><button type="button">تراجع</button></div>`;
  t.querySelector('button').onclick = () => { t.innerHTML = ''; undo(); };
  toast.k = setTimeout(() => { t.innerHTML = ''; }, 5000);
}
const ACT = {
  done: (d, el) => { closeSheet(); completeTask(d.id, el.closest('.task,.relic,.prio')); },
  'done-prio': (d, el) => completeTask(d.id, el.closest('.prio')),
  edit: d => taskSheet(DB.items.tasks[d.id]),
  pick: d => { const t = DB.items.tasks[d.id]; if (todayTasks().length >= 3) return toast('3 أولويات بالكثير. خلّص وحدة أول'); t.today = today(); put('tasks', t); LS.setItem('m.plan', today()); haptic.tap(); render(); },
  'today-toggle': d => { const t = DB.items.tasks[d.id]; if (t.today !== today() && todayTasks().length >= 3) return toast('3 أولويات بالكثير'); t.today = t.today === today() ? '' : today(); put('tasks', t); closeSheet(); render(); },
  focus: d => startFocus(d.id, 25), five: d => { closeSheet(); startFocus(d.id, 5); },
  'focus-done': () => endFocus(true), 'focus-stop': () => endFocus(false),
  postpone: d => postponeSheet(DB.items.tasks[d.id]),
  'do-postpone': d => { const t = DB.items.tasks[d.id], sh = $('#sheet'); t.postponed = (t.postponed || 0) + 1; t.reasons = (t.reasons || []).concat(sh.dataset.preason); if (t.today === today()) t.today = sh.dataset.pdays === '1' ? addDays(today(), 1) : ''; if (t.due && t.due <= today()) t.due = addDays(today(), +sh.dataset.pdays); put('tasks', t); closeSheet(); toast(t.postponed >= 3 ? 'انتقلت للحفريات ⛏' : 'تأجلت. ما في مشكلة'); render(); },
  'new-task': d => taskSheet(null, { track: d.track || 'general', section: sessionStorage.getItem('m.sec.' + d.track) || '' }),
  'save-task': d => { const t = readTaskSheet(d.id ? DB.items.tasks[d.id] : Object.assign({}, $('#sheet')._preset || {})); if (!t.title) return toast('اكتب اسم المهمة'); if (t.title && !t.firstStep) toast('نصيحة: أول خطوة صغيرة بتسهّل البدء'); put('tasks', t); closeSheet(); render(); },
  'del-task': d => { const t = DB.items.tasks[d.id]; t.deleted = true; put('tasks', t); closeSheet(); toast('انأرشفت'); render(); },
  delegate: d => { const t = DB.items.tasks[d.id], a = crew().find(x => x.track === t.track) || crew().find(x => x.id === 'general') || crew()[0]; closeSheet(); sendCmd('run', a.id, `مهمة: ${t.title}\nأول خطوة: ${t.firstStep || '-'}\nملاحظات: ${t.notes || '-'}`, { meta: { taskId: t.id } }).then(c => c && (location.hash = '#/agent/' + a.id)); },
  sec: d => { sessionStorage.setItem('m.sec.' + d.track, d.sec); render(); },
  capture: () => { const sh = $('#sheet'), txt = $('#cap-text').value.trim(); if (!txt) return; const tr = sh.dataset.track;
    if (sh.dataset.cap === 'idea') put('ideas', { text: txt, track: tr, status: 'new' });
    else if (sh.dataset.cap === 'cmd') { const a = crew().find(x => x.track === tr) || crew().find(x => x.id === 'general') || crew()[0]; sendCmd('run', a.id, txt); }
    else put('tasks', { title: txt, track: tr, stage: 'جاهز', diff: 1 });
    closeSheet(); toast('انحفظت ✓'); render(); },
  hint: d => { const t = $('#cmd-text'); if (t) { t.value = d.text; t.focus(); } },
  assign: d => { const t = $('#cmd-text'), txt = t && t.value.trim(); if (!txt) return toast('اكتب شو بدك منه'); sendCmd('run', d.agent, txt).then(c => { if (c && t) t.value = ''; }); },
  approve: d => sendCmd('approve', d.agent, 'موافَق، كمّل.', { runId: d.run }),
  retry: d => { const r = AG.runs.find(x => x.id === d.run); sendCmd('run', d.agent, r ? r.prompt || r.title : ''); },
  correct: d => { sheet(`<h2>✎ لا هاي غلط</h2><div class="chips" style="margin-bottom:10px">${['الاتجاه', 'المعلومة', 'الستايل', 'إشي ثاني'].map((r, i) => `<button class="chip ${i === 0 ? 'on' : ''}" data-pick="why" data-v="${r}">${r}</button>`).join('')}</div>
    <textarea class="input" id="fix-text" placeholder="شو الصح؟ احكيله بجملة…" autofocus></textarea><label class="row small" style="margin:10px 0"><input type="checkbox" id="fix-lesson" checked> احفظها كدرس عشان ما تتكرر</label>
    <button class="btn primary block" data-act="send-fix" data-run="${d.run}" data-agent="${d.agent}">صحّح وكمّل</button>`); $('#sheet').dataset.why = 'الاتجاه'; },
  'send-fix': d => { const txt = $('#fix-text').value.trim(); if (!txt) return; sendCmd('correct', d.agent, txt, { runId: d.run, meta: { why: $('#sheet').dataset.why, lesson: $('#fix-lesson').checked } }); closeSheet(); },
  'refresh-ag': () => { pollAgents(); toast('بحدّث…'); },
  'toggle-blocked': () => { sessionStorage.setItem('m.blocked', sessionStorage.getItem('m.blocked') === '1' ? '0' : '1'); render(); },
  'ideas-for': d => { const tr = trackOf(d.track); sendCmd('ideas', 'creative', `ولّد 6 أفكار محتوى لـ «${tr.name}» (${tr.region}). خليها مناسبة للموسم الحالي والجاي.`, { meta: { track: tr.id } }).then(c => c && (location.hash = '#/agent/creative')); },
  'season-ideas': d => { const t = d.t.split(',')[0] || 'ideas'; sendCmd('ideas', 'creative', `جهّز 6 أفكار لموسم «${d.n}» (${d.d}) للمسارات: ${d.t.split(',').map(x => trackOf(x).name).join('، ')}.`, { meta: { track: t, season: d.n } }).then(c => c && (location.hash = '#/agent/creative')); },
  'season-task': d => { const lead = LEAD[d.s][0]; taskSheet(null, { season: d.n, title: 'تجهيز ' + d.n, track: d.t, due: addDays(d.d, -LEAD[d.s][1]) < today() ? d.d : addDays(d.d, -LEAD[d.s][1]), firstStep: 'اكتب 3 أفكار للموسم', diff: 2, stage: 'فكرة' }); void lead; },
  'new-season': () => { sheet(`<h2>مناسبة جديدة</h2><label class="field"><span>الاسم</span><input class="input" id="s-n" autofocus></label><label class="field"><span>التاريخ</span><input class="input" type="date" id="s-d"></label>
    <div class="field"><span>الحجم</span><select class="input" id="s-s"><option value="S">صغير</option><option value="M">متوسط</option><option value="L">كبير</option></select></div>
    <div class="field"><span>المسار</span><select class="input" id="s-t">${TRACKS.map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join('')}</select></div><button class="btn primary block" data-act="save-season">حفظ</button>`); },
  'save-season': () => { const n = $('#s-n').value.trim(), d = $('#s-d').value; if (!n || !d) return; put('seasons', { n, d, s: $('#s-s').value, t: [$('#s-t').value] }); closeSheet(); render(); },
  'add-idea': () => { const i = $('#idea-text'), v = i.value.trim(); if (!v) return; put('ideas', { text: v, track: sessionStorage.getItem('m.itrack') || 'ideas', status: 'new' }); i.value = ''; sessionStorage.setItem('m.itab', 'new'); toast('انحفظت ✓'); render(); },
  itrack: d => { sessionStorage.setItem('m.itrack', d.track); render(); },
  itab: d => { sessionStorage.setItem('m.itab', d.tab); render(); },
  'idea-swipe': d => ideaSwipe(d.dir),
  'idea-start': d => { ideaStart(DB.items.ideas[d.id]); render(); },
  search: d => openSearch(d.q || ''),
  'rv-step': d => { sessionStorage.setItem('m.rvstep', d.i); render(); window.scrollTo(0, 0); },
  'out-open': async d => { const c = await sendCmd('rescan', 'general', '', { meta: { open: d.id } }); if (c) toast('بينفتح على اللابتوب ✓'); },
  'out-copy': d => { const o = outputs().find(x => x.id === d.id), root = outDoc().root || ''; if (!o) return; const p = (root + '/' + o.rel + (o.entry ? '/' + o.entry : '')).replace(/\//g, '\\'); (navigator.clipboard ? navigator.clipboard.writeText(p) : Promise.reject()).then(() => toast('انسخ المسار ✓ الصقه بمستكشف الملفات'), () => toast(p)); },
  go: d => { closeSheet(); if (location.hash !== d.h) location.hash = d.h; },
  'idea-open': d => ideaSheet(DB.items.ideas[d.id]),
  'season-open': d => seasonSheet(d.n),
  'when-save': d => { const t = DB.items.tasks[d.id]; if (!t) return closeSheet(); const w = $('#sheet').dataset.when; t.firstStep = $('#w-first').value.trim() || t.firstStep;
    if (w === 'today') { t.today = today(); t.due = t.due || today(); } else if (w === 'tomorrow') t.due = d.d1; else if (w === 'week') t.due = d.d7;
    put('tasks', t); closeSheet(); render(); toast(w === 'today' ? 'انضافت لليوم ✓' : w === 'later' ? 'محفوظة بالمسار ✓' : 'موعدها ' + fmtDate(t.due) + ' ✓'); },
  'post-task': d => { const p = DB.items.tasks[d.id]; if (!p) return; const ex = Object.values(DB.items.tasks).find(t => t.postId === p.id && !t.deleted);
    if (ex) return taskSheet(ex);
    taskSheet(null, { title: 'تصميم: ' + p.title, track: p.track, due: p.designDue || p.date, notes: [p.brief, p.format && 'الصيغة: ' + p.format, p.channel && 'القناة: ' + p.channel].filter(Boolean).join('\n'), postId: p.id, firstStep: 'افتح البريف وجهّز الملف بالمقاس', diff: 2, stage: 'جاهز' }); },
  'ai-today': () => { const T = all('tasks').filter(t => !t.doneAt).sort((a, b) => (a.due || '9').localeCompare(b.due || '9')).slice(0, 25).map(t => '- ' + t.title + ' [' + trackOf(t.track).name + (t.due ? ' · ' + t.due : '') + (t.postponed ? ' · تأجلت ' + t.postponed : '') + ']').join('\n');
    const SS = upcomingSeasons().slice(0, 4).map(s => '- ' + s.n + ' (' + s.d + ')').join('\n');
    aiRun('general', 'اقترح مهمة اليوم\n\nاليوم ' + today() + '. مهامي المفتوحة:\n' + (T || '(ولا وحدة)') + '\n\nالمواسم الجاية:\n' + SS + '\n\nاختار مهمة وحدة أبدأ فيها اليوم، وليش بسطر، وأول خطوة بدقيقتين. إذا في مهمة لازم تتقسّم أو تتأجل قول. رد قصير. لا تعدّل ولا تنشئ ملفات.'); },
  'ai-inbox': () => { const I = all('inbox').sort((a, b) => b.at - a.at).slice(0, 30).map(i => '- ' + i.title + ': ' + String(i.body || '').replace(/\n/g, ' ').slice(0, 140)).join('\n');
    const nI = all('ideas').filter(i => i.status === 'new').length, wA = AG.runs.filter(r => r.state === 'waiting_approval').map(r => '- ' + r.title).join('\n');
    aiRun('general', 'لخّص الصندوق\n\nآخر الإشعارات:\n' + (I || '(فاضي)') + '\n\nأفكار ناطرة فرز: ' + nI + '\nناطر موافقتي:\n' + (wA || '(ولا شي)') + '\n\nلخّصلي بـ 5 نقاط بالكثير: شو المهم، وشو لازم أعمل هلأ، وشو بقدر أتجاهله. لا تعدّل ولا تنشئ ملفات.'); },
  'ai-brief': d => { const i = DB.items.ideas[d.id]; if (!i) return;
    aiRun('creative', 'بريف لفكرة: ' + (i.hook || i.text).slice(0, 60) + '\n\nالفكرة: ' + (i.hook || i.text) + '\nالمسار: ' + trackOf(i.track || 'ideas').name + (i.format ? '\nالصيغة: ' + i.format : '') + (i.why ? '\nليش: ' + i.why : '') + (i.season ? '\nالموسم: ' + i.season : '') + '\n\nحوّلها لبريف تنفيذ جاهز: الهدف، الجمهور، الصيغة والمقاس، اللقطات/المشاهد بالترتيب، النص على الشاشة، كابشن مقترح، وقائمة تجهيز قصيرة. احفظه كملف md بمجلدك. لا تنشر إشي.', { ideaId: i.id }); },
  'ai-post': d => { const p = DB.items.tasks[d.id]; if (!p) return;
    aiRun('creative', 'جهّز بوست: ' + p.title.slice(0, 60) + '\n\nالمسار: ' + trackOf(p.track).name + '\nالتاريخ: ' + p.date + (p.time ? ' ' + p.time : '') + '\nالصيغة: ' + (p.format || '-') + ' · القناة: ' + (p.channel || '-') + (p.goal ? '\nالهدف: ' + p.goal : '') + (p.moment ? '\nاللحظة: ' + p.moment : '') + '\nالنص الحالي: ' + (p.caption || '-') + '\nالبريف الحالي: ' + (p.brief || '-') + (postFlags(p).length ? '\nتنبيهات: ' + postFlags(p).map(f => PFLAG[f] || f).join('، ') : '') + '\n\nاكتب نسختين أحسن للنص بنفس اللهجة، وكمّل بريف التصميم (المقاس، العناصر، النص على التصميم)، وعلّم كل خانة [ ] لسا ناقصة. احترم التنبيهات. احفظ الناتج كملف md. لا تنشر ولا ترسل إشي.', { postId: p.id }); },
  bury: () => { const lt = LS.getItem('m.buryTrack') || 'general'; sheet(`<h2>ادفن شغلة قديمة</h2><label class="field"><span>شو هي؟</span><input class="input" id="b-t" autofocus></label><label class="field"><span>أول خطوة صغيرة (اختياري)</span><input class="input" id="b-f"></label>
    <div class="field"><span>من قديش مأجّلة؟</span><div class="chips" style="flex-wrap:wrap">${[[30, 'شهر'], [90, '3 شهور'], [180, '6 شهور'], [365, 'سنة'], [730, 'سنتين']].map(([v, n]) => `<button class="chip ${v === 90 ? 'on' : ''}" data-pick="age" data-v="${v}">${n}</button>`).join('')}</div></div>
    <div class="field"><span>المسار</span><div class="chips" style="flex-wrap:wrap">${TRACKS.map(t => `<button class="chip ${t.id === lt ? 'on' : ''}" style="--tint:${t.color}" data-pick="btrack" data-v="${t.id}"><i class="dot"></i>${esc(t.name)}</button>`).join('')}</div></div><button class="btn primary block" data-act="save-bury">ادفنها بالموقع</button>`); const sh = $('#sheet'); sh.dataset.age = 90; sh.dataset.btrack = lt; },
  'save-bury': () => { const t = $('#b-t').value.trim(); if (!t) { toast('اكتب شو هي أول'); return $('#b-t').focus(); } const sh = $('#sheet'), tr = sh.dataset.btrack || 'general'; LS.setItem('m.buryTrack', tr); const o = put('tasks', { title: t, firstStep: $('#b-f').value.trim(), track: tr, stage: 'جاهز', diff: 2 }); o.createdAt = Date.now() - (+sh.dataset.age || 90) * DAY; put('tasks', o); closeSheet(); render(); haptic.ok(); toast('اندفنت بالموقع ⛏ لما تطلّعها بتاخذ ×' + digMult(o) + ' نقاط'); },
  'new-number': () => { sheet(`<h2>أرقام جديدة · ركن الحلويات</h2><div class="row" style="gap:10px"><label class="field grow"><span>الفترة</span><select class="input" id="n-p"><option>أسبوعي</option><option>شهري</option><option>حملة</option></select></label><label class="field grow"><span>التاريخ</span><input class="input" type="date" id="n-d" value="${today()}"></label></div>
    <label class="field"><span>العنوان</span><input class="input" id="n-l" placeholder="مثلاً: أسبوع 2 ديسمبر / حملة الرواتب"></label>
    <div class="row wrap" style="gap:10px">${[['reach', 'الوصول'], ['engagement', 'التفاعل'], ['orders', 'الطلبات'], ['sales', 'المبيعات (ر.س)'], ['followers', 'المتابعين']].map(([k, l]) => `<label class="field" style="flex:1 1 140px"><span>${l}</span><input class="input" inputmode="decimal" id="n-${k}"></label>`).join('')}</div>
    <label class="field"><span>ملاحظة</span><textarea class="input" id="n-note"></textarea></label>
    <label class="field"><span>صورة أو ملف من لوحة الإحصائيات (اختياري)</span><input class="input" type="file" id="n-file" accept="image/*,.pdf,.xlsx,.csv"></label>
    <button class="btn primary block" data-act="save-number">حفظ</button>`); },
  'save-number': async (d, el) => {
    const o = { period: $('#n-p').value, date: $('#n-d').value, label: $('#n-l').value.trim(), note: $('#n-note').value.trim(), files: [] };
    ['reach', 'engagement', 'orders', 'sales', 'followers'].forEach(k => { const v = $('#n-' + k).value.trim(); o[k] = v === '' ? '' : +v.replace(/,/g, ''); });
    const f = $('#n-file').files[0];
    if (f) { el.disabled = true; el.textContent = 'برفع الملف…'; try { const up = await uploadFile(f, 'sweets'); o.files.push(up); } catch (e) { toast('ما انرفع الملف، انحفظت الأرقام بدونه'); } }
    put('numbers', o); closeSheet(); render(); },
  analyze: d => { const n = DB.items.numbers[d.id], prev = all('numbers').filter(x => x.period === n.period && x.date < n.date).sort((a, b) => b.date.localeCompare(a.date))[0];
    sendCmd('run', 'rokn-analyst', `لخّص هالأرقام لركن الحلويات بـ 6 أسطر للإدارة، وقارن بالفترة اللي قبل، واقترح خطوتين:\nالحالية: ${JSON.stringify(strip(n))}\nاللي قبل: ${prev ? JSON.stringify(strip(prev)) : 'ما في'}`).then(c => c && (location.hash = '#/agent/rokn-analyst')); },
  'enable-push': enablePush, 'test-push': testPush,
  'notif-on': (d, el) => { const n = S().notif; n[d.k] = Object.assign({}, n[d.k], { on: el.checked }); setS({ notif: n }); },
  theme: d => { setS({ theme: d.theme }); render(); },
  toggle: (d, el) => { setS({ [d.k]: el.checked }); render(); },
  install: async () => { if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; } else toast(/iphone|ipad/i.test(navigator.userAgent) ? 'سفاري: زر المشاركة ← «إضافة إلى الشاشة الرئيسية»' : 'من قائمة المتصفح: «تثبيت التطبيق» أو «إضافة للشاشة الرئيسية»'); },
  unpair: () => { if (!confirm('أكيد بدك تفصل هالجهاز؟')) return; LS.removeItem('m.token'); TOKEN = ''; render(); },
  'approve-pair': async d => { const r = await api('pair_approve', { code: d.code }); toast(r.ok ? 'انربط ✓' : 'ما زبط'); loadPairs(); },
  'rm-device': async d => { if (!confirm('إلغاء ربط هالجهاز؟')) return; await api('device_remove', { id: d.id }); loadPairs(); },
  'new-list': () => { sheet(`<h2>قائمة بموعد نهائي</h2><label class="field"><span>اسمها (مثلاً: قبل السفر)</span><input class="input" id="l-t" autofocus></label><label class="field"><span>الموعد النهائي</span><input class="input" type="date" id="l-d" value="${addDays(today(), 7)}"></label><button class="btn primary block" data-act="save-list">اعملها</button>`); },
  'save-list': () => { const t = $('#l-t').value.trim(); if (!t) return; put('tasks', { kind: 'list', title: t, due: $('#l-d').value, track: 'personal' }); closeSheet(); location.hash = '#/track/personal'; render(); },
  'list-add': d => { const i = $('#li-' + d.id), v = i && i.value.trim(); if (!v) return; put('tasks', { title: v, track: 'personal', listId: d.id, stage: 'جاهز', diff: 1, due: (DB.items.tasks[d.id] || {}).due || '' }); render(); const n = $('#li-' + d.id); if (n) n.focus(); },
  'list-due': (d, el) => { const l = DB.items.tasks[d.id]; l.due = el.value; put('tasks', l); listItems(l.id).filter(t => !t.doneAt).forEach(t => { t.due = el.value; put('tasks', t); }); toast('تغيّر الموعد ✓'); render(); },
  'list-archive': d => { const l = DB.items.tasks[d.id]; l.archivedAt = Date.now(); put('tasks', l); const done = listItems(l.id).filter(t => t.doneAt).length; if (done && done === listItems(l.id).length) titleCard('قائمة انقفلت', '«' + l.title + '» خلصت كلها 🏁'); else toast('انأرشفت'); render(); },
  'list-unarchive': d => { const l = DB.items.tasks[d.id]; l.archivedAt = null; put('tasks', l); render(); },
  'sync-now': () => { doSync(); pollAgents(); toast('بزامن…'); },
  'use-token': () => { const v = $('#tok').value.trim(); if (v.length < 20) return toast('الرمز قصير'); setToken(v); }
};
const strip = n => { const o = {}; ['period', 'date', 'label', 'reach', 'engagement', 'orders', 'sales', 'followers', 'note'].forEach(k => { if (n[k] !== '' && n[k] != null) o[k] = n[k]; }); return o; };
async function uploadFile(file, track) {
  let blob = file;
  if (/^image\//.test(file.type)) blob = await shrink(file);
  const b64 = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });
  const r = await api('upload', { name: file.name.replace(/\.\w+$/, '') + (blob !== file ? '.jpg' : (file.name.match(/\.\w+$/) || [''])[0]), mime: blob.type || file.type, b64, track });
  if (!r.ok) throw r; return { name: r.file.name, url: r.file.url };
}
function shrink(file) { return new Promise(res => { const img = new Image(); img.onload = () => { const k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); c.toBlob(b => res(b || file), 'image/jpeg', .82); }; img.onerror = () => res(file); img.src = URL.createObjectURL(file); }); }

// ───────── ترتيب الأولويات بالسحب (لمس/ماوس) أو بالأسهم ─────────
function saveOrder(box) { [...box.querySelectorAll('.prio[data-task]')].forEach((x, k) => { const t = DB.items.tasks[x.dataset.task]; if (t && t.order !== k) { t.order = k; put('tasks', t); } }); }
document.addEventListener('pointerdown', e => {
  const h = e.target.closest('[data-drag]'); if (!h) return;
  const card = h.closest('.prio'), box = card && card.parentElement; if (!box) return;
  e.preventDefault(); try { h.setPointerCapture(e.pointerId); } catch (er) {} card.classList.add('dragging'); haptic.tap();
  const move = ev => {
    const sibs = [...box.querySelectorAll('.prio[data-task]')].filter(x => x !== card);
    const before = sibs.find(x => { const r = x.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; });
    if (before) { if (card.nextElementSibling !== before) box.insertBefore(card, before); } else if (sibs.length && sibs[sibs.length - 1].nextElementSibling !== card) sibs[sibs.length - 1].after(card);
  };
  const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); card.classList.remove('dragging'); saveOrder(box); render(); };
  window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
});
document.addEventListener('keydown', e => {
  const h = e.target.closest && e.target.closest('[data-drag]'); if (!h || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
  e.preventDefault(); const card = h.closest('.prio'), box = card.parentElement, sibs = [...box.querySelectorAll('.prio[data-task]')], i = sibs.indexOf(card), j = e.key === 'ArrowUp' ? i - 1 : i + 1;
  if (j < 0 || j >= sibs.length) return;
  if (j < i) box.insertBefore(card, sibs[j]); else sibs[j].after(card);
  saveOrder(box); render(); const n = $('[data-drag="' + card.dataset.task + '"]'); if (n) n.focus();
});
document.addEventListener('click', e => {
  const p = e.target.closest('[data-pick]');
  if (p) { const sh = $('#sheet'); sh.dataset[p.dataset.pick] = p.dataset.v; $$('[data-pick="' + p.dataset.pick + '"]', sh).forEach(x => x.classList.toggle('on', x === p)); haptic.tap();
    if (p.dataset.pick === 'track' && $('#f-sec')) $('#f-sec').innerHTML = '<option value="">—</option>' + trackOf(p.dataset.v).sections.map(s => `<option>${esc(s)}</option>`).join('');
    return; }
  const a = e.target.closest('[data-act]'); if (!a || a.tagName === 'INPUT') return;
  const fn = ACT[a.dataset.act]; if (fn) { e.preventDefault(); fn(a.dataset, a); }
});
document.addEventListener('change', e => {
  const a = e.target.closest('[data-act]'); if (!a) return; const d = a.dataset;
  if (d.act === 'notif-time') { const n = S().notif; n[d.k] = Object.assign({}, n[d.k], { time: a.value }); setS({ notif: n }); toast('انحفظ التوقيت ✓'); }
  else if (d.act === 'cap') setS({ dailyRunCap: Math.max(1, +a.value || 25) });
  else if (d.act === 'team') setS({ team: a.value.split(/[,،]/).map(x => x.trim()).filter(Boolean) });
  else if (ACT[d.act] && a.tagName === 'INPUT') ACT[d.act](d, a);
});
document.addEventListener('keydown', e => {
  if (!/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && !e.ctrlKey && !e.metaKey && !e.altKey && !$('#sheet.on')) {
    const cards = $$('#main .prio[data-task], #main .task[data-task]'), cur = document.activeElement && document.activeElement.closest && document.activeElement.closest('.prio[data-task], .task[data-task]');
    const idOf = c => c && (c.dataset.task || c.dataset.id);
    if (e.key === 'n' || e.key === 'ى') { e.preventDefault(); const rt = route(); return taskSheet(null, { track: rt.name === 'track' && TRACKS.some(x => x.id === rt.arg) ? rt.arg : 'general' }); }
    if (e.key === '?' || e.key === '؟') { e.preventDefault(); return keysSheet(); }
    if ((e.key === 'j' || e.key === 'k' || e.key === 'ت' || e.key === 'ن') && cards.length) { e.preventDefault(); const i = cards.indexOf(cur), j = (e.key === 'j' || e.key === 'ت') ? Math.min(cards.length - 1, i + 1) : Math.max(0, i - 1); const c = cards[i < 0 ? 0 : j]; c.tabIndex = -1; c.focus(); c.scrollIntoView({ block: 'nearest' }); return; }
    if (cur && e.target === cur && (e.key === 'Enter' || e.key === 'x' || e.key === 'ء')) { e.preventDefault(); const id = idOf(cur); if (e.key === 'Enter') return completeTask(id, cur); const p = cur.querySelector('[data-act=postpone]'); return p ? p.click() : postponeSheet(DB.items.tasks[id]); }
  }
  if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))) { e.preventDefault(); openSearch(); return; }
  if (e.key === 'Enter' && e.target.id === 'qs-in') { const f = $('#qs-res [data-act]'); if (f) f.click(); return; } if (e.key === 'Enter' && e.target.id === 'idea-text') ACT['add-idea'](); if (e.key === 'Enter' && /^li-/.test(e.target.id)) ACT['list-add']({ id: e.target.id.slice(3) }); if (e.key === 'Escape') closeSheet(); });
// ضغط مطوّل للوقف
let holdT;
document.addEventListener('pointerdown', e => { const h = e.target.closest('[data-hold]'); if (!h) return; h.classList.add('holding'); holdT = setTimeout(() => { h.classList.remove('holding'); haptic.ok(); sendCmd('stop', h.dataset.agent, '', { runId: h.dataset.run }); toast('تم الإيقاف، بإمكانك تكمل أو تصحّح'); }, 620); });
['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => document.addEventListener(ev, e => { const h = e.target.closest && e.target.closest('[data-hold]'); if (h) { h.classList.remove('holding'); clearTimeout(holdT); } }, true));
// سحب الورقة للأسفل للإغلاق
(function () { let y0 = null; const sh = () => $('#sheet');
  document.addEventListener('touchstart', e => { if (e.target.closest('#sheet') && sh().scrollTop <= 0) y0 = e.touches[0].clientY; }, { passive: true });
  document.addEventListener('touchmove', e => { if (y0 == null) return; const dy = e.touches[0].clientY - y0; if (dy > 0) sh().style.transform = `translateY(${dy}px)`; }, { passive: true });
  document.addEventListener('touchend', e => { if (y0 == null) return; const dy = (e.changedTouches[0].clientY - y0); sh().style.transform = ''; if (dy > 110) closeSheet(); y0 = null; });
})();
// سحب مهمة: يسار = خلصت، يمين = أجّل
(function () { let el = null, x0 = 0, y0 = 0, dx = 0, lock = null;
  document.addEventListener('touchstart', e => { const t = e.target.closest('#main .task[data-task]'); if (!t || e.target.closest('button')) return; el = t; x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; dx = 0; lock = null; }, { passive: true });
  document.addEventListener('touchmove', e => { if (!el) return; const mx = e.touches[0].clientX - x0, my = e.touches[0].clientY - y0; if (!lock) lock = Math.abs(mx) > 12 ? 'x' : Math.abs(my) > 12 ? 'y' : null; if (lock !== 'x') return; dx = mx; el.style.transform = `translateX(${dx}px)`; el.style.background = dx < 0 ? 'color-mix(in oklab,var(--ok) 18%,var(--bg2))' : 'color-mix(in oklab,var(--warn) 14%,var(--bg2))'; }, { passive: true });
  document.addEventListener('touchend', () => { if (!el) return; const t = el, id = t.dataset.task; el = null; t.style.background = ''; if (dx < -100) { t.style.transform = ''; completeTask(id, t); } else if (dx > 100) { t.style.transform = ''; postponeSheet(DB.items.tasks[id]); } else t.style.transform = ''; });
})();

// ───────── تشغيل ─────────
function seedIdeas() {
  if (LS.getItem('m.seeded') || !window.SEED_IDEAS) return;
  // updatedAt=1: أي تعديل حقيقي من جهاز ثاني بيربح، فما بتتكرر ولا بترجع فكرة انرفضت
  window.SEED_IDEAS.forEach(i => { if (DB.items.ideas[i.id]) return; const o = Object.assign({ status: 'new', source: 'ai', col: 'ideas', createdAt: Date.now(), updatedAt: 1 }, i); DB.items.ideas[i.id] = o; DB.pending['ideas:' + i.id] = o; });
  saveDB();
  LS.setItem('m.seeded', '1');
}
function seedPersonal() {
  if (LS.getItem('m.seeded.p1')) return;
  const add = o => { if (DB.items.tasks[o.id]) return; o = Object.assign({ col: 'tasks', createdAt: Date.now(), updatedAt: 1 }, o); DB.items.tasks[o.id] = o; DB.pending['tasks:' + o.id] = o; };
  add({ id: 'list-travel-sa-2026-12', kind: 'list', title: 'قبل السفر للسعودية', due: '2026-12-15', track: 'personal' });
  add({ id: 'task-portfolio-polish', title: 'إنهاء وصقل موقع البورتفوليو blsalim.github.io', firstStep: 'افتح الموقع على الجوال واكتب 3 ملاحظات', notes: 'الموقع للاستعراض بس، مش لجلب عملاء.', track: 'personal', listId: 'list-travel-sa-2026-12', stage: 'شغّال', diff: 2, due: '2026-12-15' });
  saveDB(); LS.setItem('m.seeded.p1', '1');
}
ACT['week-save'] = () => saveWeek();
ACT['copy-summary'] = () => { const txt = weekSummary().join('\n'); (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => toast('انسخ ✓'), () => toast('ما زبط النسخ')); };
ACT.post = d => { const p = DB.items.tasks[d.id]; if (p) postSheet(p); };
ACT['post-status'] = d => {
  const p = DB.items.tasks[d.id]; if (!p) return;
  if (d.v === 'منشور' && postHoles(p)) { toast('عبّي الخانات [ ] أول (النص أو الميزانية أو الرمز)'); return; }
  const n = put('tasks', Object.assign({}, p, { status: d.v })); haptic.tap(); postSheet(n); softRender();
};
ACT['post-copy'] = d => { const p = DB.items.tasks[d.id]; if (!p) return; (navigator.clipboard ? navigator.clipboard.writeText(p.caption || '') : Promise.reject()).then(() => toast('انسخ ✓'), () => toast('ما زبط النسخ')); };

// ───────── صحة النظام ─────────
let HEALTH = null;
async function loadHealth() {
  if (PREVIEW) { HEALTH = { preview: true }; softRender(); return; }
  try { const r = await api('health'); HEALTH = r.ok ? r : { err: r.error || 'خطأ' }; } catch (e) { HEALTH = { err: 'net' }; }
  softRender();
}
const MB = b => (b / 1048576 < 1 ? Math.max(0.01, b / 1048576).toFixed(2) : (b / 1048576).toFixed(1)) + ' MB';
VIEWS.health = function () {
  if (!HEALTH) setTimeout(loadHealth, 0);
  const w = AG.worker, on = workerOnline(), info = (w && w.info) || {}, cl = info.claude || {};
  const perm = 'Notification' in window ? Notification.permission : 'unsupported', pushOK = LS.getItem('m.push') === '1' && perm === 'granted';
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent), standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  const syncAge = DB.lastSync ? Date.now() - DB.lastSync : Infinity, pend = Object.keys(DB.pending).length;
  const H = HEALTH || {};
  const rows = [
    ['laptop', 'العامل على اللابتوب', on ? 'متصل · آخر نبضة ' + ago(w.at + (AG.skew || 0)) : w ? 'مش متصل من ' + ago(w.at + (AG.skew || 0)) : 'ما وصلت ولا نبضة', on ? 0 : 2,
      'افتح اللابتوب وتأكد إنه مش نايم. إذا ضل هيك: دبل كلك على «تشغيل الطاقم.cmd» بمجلد المنصة.'],
    ['bot', 'تسجيل دخول Claude', cl.loggedIn === true ? 'مسجّل ✓' + (cl.method ? ' (' + cl.method + ')' : '') : cl.loggedIn === false ? 'مش مسجّل' : on ? 'بيفحص…' : 'غير معروف (اللابتوب مش متصل)', cl.loggedIn === true ? 0 : cl.loggedIn === false ? 2 : 1,
      'على اللابتوب: دبل كلك على «تسجيل دخول الطاقم.cmd» واكتب /login، وادخل باشتراكك (مش API key). بدون هيك الموظفين ما بيشتغلوا.'],
    ['chart', 'آخر مزامنة', PREVIEW ? 'غير متاحة بالمعاينة' : NET === 'auth' ? 'الجهاز مش مربوط' : DB.lastSync ? ago(DB.lastSync) + (pend ? ' · ' + pend + ' تعديل ناطر' : '') : 'لسا ما صارت', PREVIEW ? 0 : NET === 'auth' ? 2 : syncAge > 30 * 6e4 ? 1 : 0,
      NET === 'auth' ? 'الإعدادات ← الأجهزة: افصل هالجهاز واربطه من جديد بالرمز.' : 'تأكد من النت. التعديلات محفوظة على الجهاز وبتنبعت لحالها لما يرجع.'],
    ['archive', 'مساحة الدرايف', PREVIEW ? 'غير متاحة بالمعاينة' : H.drive && !H.drive.error ? H.drive.files + ' ملف · ⁦' + MB(H.drive.bytes) + '⁩' + (H.drive.quota && H.drive.quota.limit ? ' · الحساب كله ' + Math.round(H.drive.quota.used / H.drive.quota.limit * 100) + '٪ مستعمل' : '') : H.err === 'unknown_action' ? 'بدها تحديث الخادم' : HEALTH ? 'ما قدرت أعرف' : 'بفحص…',
      H.drive && !H.drive.error ? (H.drive.quota && H.drive.quota.limit && H.drive.quota.used / H.drive.quota.limit > .9 ? 1 : 0) : PREVIEW || !HEALTH ? 0 : 1,
      H.err === 'unknown_action' ? 'الخادم على نسخة قديمة. تحديثه خطوة وحدة على اللابتوب (موجودة بدليل «كيف تشتغل»).' : 'جرّب بعد شوي. إذا ضلت: تأكد إن الخادم شغّال من رابط الـ exec.'],
    ['bell', 'الإشعارات على هالجهاز', pushOK ? 'شغّالة ✓' : perm === 'denied' ? 'مرفوضة' : ios && !standalone ? 'لازم تثبّتها أول' : 'مش مفعّلة', pushOK ? 0 : 1,
      ios && !standalone ? 'على الآيفون: ثبّت المنصة على الشاشة الرئيسية وافتحها من الأيقونة، وبعدين الإعدادات ← فعّل.' : perm === 'denied' ? 'افتح إعدادات المتصفح للموقع واسمح بالإشعارات، وبعدين ارجع اضغط «فعّل».' : 'الإعدادات ← الإشعارات ← فعّل.']
  ];
  const bad = rows.filter(r => r[3] === 2).length, warn = rows.filter(r => r[3] === 1).length;
  return '<div class="topbar"><a class="icon-btn" href="#/settings" aria-label="رجوع">→</a><div class="title grow">صحة النظام</div><button class="icon-btn" data-act="health-refresh" aria-label="إعادة الفحص">↻</button></div>'
    + '<div class="banner ' + (bad ? '' : 'info') + '"' + (bad ? '' : ' style="--warn:var(--ok)"') + '>' + (bad ? '⚠ في ' + bad + ' مشكلة لازم تنحل' : warn ? 'شغّال، مع ' + warn + ' ملاحظة' : '✔ كل شي تمام') + '</div>'
    + '<div data-live="health">' + rows.map(([ic, t, v, lvl, fix]) => '<div class="card hrow" data-l="' + lvl + '"><div class="row"><span class="hico">' + svgOf(ic) + '</span><div class="grow"><b>' + esc(t) + '</b><div class="small ' + (lvl ? '' : 'muted') + '">' + esc(v) + '</div></div><span class="hdot"></span></div>' + (lvl ? '<div class="small hfix">الحل: ' + esc(fix) + '</div>' : '') + '</div>').join('') + '</div>'
    + '<div class="faint small" style="margin-top:10px">نسخة الواجهة ' + esc(CFG.VERSION || '') + (H.v ? ' · الخادم ' + H.v : '') + (info.v ? ' · العامل ' + esc(info.v) : '') + '</div>';
};
ACT['health-refresh'] = () => { HEALTH = null; pollAgents(); loadHealth(); toast('بفحص…'); };

// ───────── آيفون: الكيبورد ─────────
if (window.visualViewport) {
  const kbFix = () => { const kb = Math.max(0, window.innerHeight - visualViewport.height - visualViewport.offsetTop); document.documentElement.style.setProperty('--kb', kb + 'px'); document.body.classList.toggle('kb', kb > 120); };
  visualViewport.addEventListener('resize', kbFix); visualViewport.addEventListener('scroll', kbFix);
}
function boot() {
  loadDB(); applyTheme(); seedIdeas(); seedPersonal(); if (PREVIEW) seedPreviewPosts();
  if (PREVIEW) { document.body.classList.add('is-preview'); document.body.insertAdjacentHTML('afterbegin', '<div class="preview-bar" role="status">معاينة للقراءة فقط: بيانات تجريبية، وما في شي بينحفظ ولا بيتزامن</div>'); }
  document.body.insertAdjacentHTML('beforeend', '<div id="sheet-bg"></div><div id="sheet" role="dialog"></div><div id="toast" aria-live="polite"></div>');
  $('#sheet-bg').onclick = closeSheet; $('#fab').onclick = fabSheet;
  let lastY = 0; window.addEventListener('scroll', () => { const y = window.scrollY; if (Math.abs(y - lastY) < 6) return; document.body.classList.toggle('scroll-down', y > lastY && y > 120); lastY = y; }, { passive: true });
  window.addEventListener('hashchange', () => { closeSheet(); render(); if (route().name === 'settings') loadPairs(); fastPoll(); });
  render(); if (route().name === 'settings') loadPairs();
  if (LS.getItem('m.timer')) showFocus();
  if (TOKEN) { doSync(); pollAgents(); }
  setInterval(() => { if (!document.hidden) doSync(); }, 25000);
  fastPoll();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { doSync(); pollAgents(); } });
  window.addEventListener('online', () => doSync());
  setInterval(() => { if (route().name === 'home' && !document.hidden) softRender(); }, 60000);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.serviceWorker && navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.url) location.hash = e.data.url.replace(/^.*#/, '#'); });
}
let pollI;
function fastPoll() { clearInterval(pollI); const live = ['crew', 'agent', 'run', 'home'].includes(route().name); pollI = setInterval(pollAgents, live ? (route().name === 'home' ? 12000 : 3000) : 30000); }
window.MANASSA_APP = { DB, put, render, api };
boot();
})();
