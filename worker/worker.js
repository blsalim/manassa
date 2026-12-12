// عامل «المنصة» على اللابتوب.
// 1) بيسحب أوامر الطاقم من الخادم  2) بيشغّل Claude Code بدون واجهة بمجلد الموظف  3) بيرجّع الحالة لحظياً
// 4) بيرسل إشعارات الصبح والليل والمواسم  5) بيقرأ مراحل حلقات راوي (قراءة فقط).
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), { spawn } = require('child_process');
const webpush = require('web-push');

const ROOT = path.join(__dirname, '..');
const SECRETS = path.join(ROOT, 'secrets');
const WS = path.join(ROOT, 'مساحات العمل');
const STATE_FILE = path.join(__dirname, 'state.json');
const LOG_DIR = path.join(__dirname, 'logs');
const VERSION = '1.0.0';
fs.mkdirSync(LOG_DIR, { recursive: true });

const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
const cfg = readJSON(path.join(SECRETS, 'config.json'), {});
const API = process.env.MANASSA_API || cfg.api;
const TOKEN = fs.readFileSync(path.join(SECRETS, 'token.txt'), 'utf8').trim();
const VAPID = readJSON(path.join(SECRETS, 'vapid.json'), null);
if (VAPID) webpush.setVapidDetails(cfg.subject || 'https://blsalim.github.io/manassa/', VAPID.publicKey, VAPID.privateKey);
const AGENTS = readJSON(path.join(__dirname, 'agents.json'), { agents: [] }).agents.map(a => Object.assign({}, a, {
  cwd: a.cwd.startsWith('ws:') ? path.join(WS, a.cwd.slice(3)) : a.cwd }));

function log(...a) {
  const line = new Date().toISOString() + ' ' + a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ') + '\n';
  const f = path.join(LOG_DIR, 'worker.log');
  try { if (fs.existsSync(f) && fs.statSync(f).size > 1e6) fs.renameSync(f, f + '.1'); fs.appendFileSync(f, line); } catch (e) {}
  process.stdout.write(line);
}
let local = readJSON(STATE_FILE, { sent: {}, runsToday: {}, rev: 0, mirror: {} });
const saveLocal = () => fs.writeFileSync(STATE_FILE, JSON.stringify(local));

async function api(action, body) {
  const r = await fetch(API, { method: 'POST', body: JSON.stringify(Object.assign({}, body || {}, { action, token: TOKEN })), redirect: 'follow' });
  const t = await r.text();
  try { return JSON.parse(t); } catch (e) { throw new Error('رد غير مفهوم من الخادم: ' + t.slice(0, 120)); }
}

// ───────── نسخة محلية من بيانات المنصة (مهام، إعدادات، اشتراكات) ─────────
async function pullState() {
  const r = await api('sync', { sinceRev: local.rev || 0, changes: [] });
  if (!r.ok) throw new Error(r.error);
  r.changes.forEach(c => { (local.mirror[c.col] = local.mirror[c.col] || {})[c.id] = c; });
  local.rev = r.rev; saveLocal();
}
async function pushItems(items) {
  if (!items.length) return;
  const r = await api('sync', { sinceRev: local.rev || 0, changes: items });
  if (r.ok) { r.changes.forEach(c => { (local.mirror[c.col] = local.mirror[c.col] || {})[c.id] = c; }); local.rev = r.rev; saveLocal(); }
}
const M = col => Object.values(local.mirror[col] || {}).filter(x => !x.deleted && !(col === 'tasks' && (x.kind === 'list' || x.kind === 'post')));
const DEF_NOTIF = { morning: { on: true, time: '07:00' }, evening: { on: true, time: '20:00' }, night: { on: true, time: '23:00' }, weekly: { on: true, time: '20:30' }, monthly: { on: true, time: '09:00' }, instant: { on: true } };
function settings() { const s = (local.mirror.settings || {}).main || {}; return Object.assign({ dailyRunCap: 25, workerPaused: false }, s, { notif: Object.assign({}, DEF_NOTIF, s.notif || {}) }); }

// ───────── الإشعارات ─────────
const z = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate());
async function notify(title, body, url, tag) {
  const at = Date.now();
  await pushItems([{ col: 'inbox', id: 'n' + at.toString(36), title, body, url, at, read: false, updatedAt: at, createdAt: at }]).catch(e => log('inbox err', e.message));
  if (!VAPID) return;
  const payload = JSON.stringify({ title, body, url: url || './#/home', tag });
  for (const s of M('subs')) {
    try { await webpush.sendNotification(s.sub, payload, { TTL: 3600 * 6, urgency: 'high' }); }
    catch (e) {
      log('push fail', e.statusCode, e.body || e.message);
      if (e.statusCode === 404 || e.statusCode === 410) await pushItems([Object.assign({}, s, { deleted: true, updatedAt: Date.now() })]);
    }
  }
}
function occasions() {
  try { const src = fs.readFileSync(path.join(ROOT, 'web', 'occasions.js'), 'utf8'); const w = {}; new Function('window', src)(w); return w.OCCASIONS || []; } catch (e) { return []; }
}
const TRACK_NAME = { sweets: 'ركن الحلويات', shai: 'شاي مرعي', rawi: 'راوي', ideas: 'أفكار المحتوى', general: 'عام' };
const LEAD = { L: 42, M: 21, S: 5 };
function addDays(s, n) { const [y, m, d] = s.split('-').map(Number); return ymd(new Date(y, m - 1, d + n, 12)); }
function listsDue() {
  const td = ymd(new Date()), all = Object.values(local.mirror.tasks || {}).filter(x => !x.deleted);
  return all.filter(l => l.kind === 'list' && !l.archivedAt && l.due).map(l => {
    const [y, m, d] = l.due.split('-').map(Number), [a, b, c] = td.split('-').map(Number);
    const days = Math.round((new Date(y, m - 1, d) - new Date(a, b - 1, c)) / 864e5);
    const items = all.filter(t => t.listId === l.id), left = items.filter(t => !t.doneAt);
    return { l, days, left, total: items.length };
  }).filter(x => x.left.length);
}
const listLine = x => `⏳ «${x.l.title}»: ${x.days < 0 ? 'فات الموعد' : x.days === 0 ? 'اليوم آخر يوم' : x.days === 1 ? 'بكرا آخر يوم' : 'باقي ' + x.days + ' أيام'} · ضل ${x.left.length} من ${x.total}` + (x.days <= 2 ? '\n   الجاي: ' + x.left[0].title : '');
function dayMsgs(kind) {
  const td = ymd(new Date()), tasks = M('tasks'), open = tasks.filter(t => !t.doneAt);
  const pri = tasks.filter(t => t.today === td), priOpen = pri.filter(t => !t.doneAt);
  const late = open.filter(t => t.due && t.due < td), doneToday = tasks.filter(t => t.doneAt && ymd(new Date(t.doneAt)) === td);
  const line = t => '• ' + t.title + (t.firstStep ? ' ← ' + t.firstStep : '');
  const allOcc = occasions().concat(M('seasons'));
  const prepToday = allOcc.filter(o => o.d >= td && addDays(o.d, -(LEAD[o.s] || 5)) === td);
  if (kind === 'morning') {
    const top = priOpen.length ? priOpen : open.sort((a, b) => (a.due || '9') < (b.due || '9') ? -1 : 1).slice(0, 3);
    let b = top.length ? (priOpen.length ? 'أولوياتك:\n' : 'اختار 3 أولويات. مقترح:\n') + top.slice(0, 3).map(line).join('\n') : 'ما في مهام. زيد أول مهمة بثانيتين.';
    if (prepToday.length) b += '\n⏰ اليوم بيبدأ تجهيز: ' + prepToday.map(o => o.n).join('، ');
    const ls = listsDue().filter(x => x.days <= 7); if (ls.length) b += '\n' + ls.map(listLine).join('\n');
    return ['☀ بداية اليوم', b, './#/home'];
  }
  if (kind === 'evening') {
    let b = priOpen.length ? `ضل ${priOpen.length} من أولويات اليوم. المهم يخلص اليوم:\n${line(priOpen[0])}` : pri.length ? 'خلصت أولويات اليوم كلها 👏' : 'ما اخترت أولويات اليوم.';
    if (late.length) b += `\nناقص: ${late.length} مهمة فات موعدها.`;
    const ls = listsDue().filter(x => x.days <= 2); if (ls.length) b += '\n' + ls.map(listLine).join('\n');
    b += '\nالرصيد تجدّد: في شغل ثقيل تكلّف فيه الطاقم؟';
    return ['🌙 شو ضل اليوم', b, './#/home'];
  }
  if (kind === 'night') {
    const b = `خلصت اليوم ${doneToday.length} مهمة.` + (priOpen.length ? ` ضل ${priOpen.length} للتأجيل أو بكرا.` : '') + '\nجهّز بكرا: اختار 3 أولويات وأول خطوة لكل وحدة.';
    return ['🎬 إنهاء اليوم', b, './#/home'];
  }
  if (kind === 'listnoon') {
    const ls = listsDue().filter(x => x.days <= 1); if (!ls.length) return null;
    return ['⏳ قرب الموعد', ls.map(listLine).join('\n') + '\nشغلة وحدة هلأ بتفرق.', './#/track/personal'];
  }
  if (kind === 'weekly') {
    const wk = Date.now() - 7 * 864e5, doneW = tasks.filter(t => t.doneAt && t.doneAt >= wk).length;
    return ['🗓 المراجعة الأسبوعية', `خلّصت هالأسبوع ${doneW} مهمة` + (late.length ? `، و${late.length} فات موعدها` : '') + '.\n10 دقايق: فضّي الصندوق واختار 3 أولويات للأسبوع الجاي.', './#/review'];
  }
  if (kind === 'monthly') {
    const ym = td.slice(0, 7), inMonth = allOcc.filter(o => (o.d || '').slice(0, 7) === ym || addDays(o.d || td, -(LEAD[o.s] || 5)).slice(0, 7) === ym && o.d >= td);
    const by = {}; inMonth.forEach(o => (o.t || []).forEach(t => (by[t] = by[t] || []).push(o.n)));
    const b = Object.keys(by).length ? Object.entries(by).map(([t, ns]) => `${TRACK_NAME[t] || t}: ${[...new Set(ns)].slice(0, 4).join('، ')}`).join('\n') : 'ما في مواسم كبيرة هالشهر. وقت مناسب للحفريات ⛏';
    return ['🪐 مواسم الشهر', b, './#/seasons'];
  }
}
async function scheduler() {
  const now = new Date(), td = ymd(now), hm = z(now.getHours()) + ':' + z(now.getMinutes()), n = settings().notif;
  n.listnoon = { on: true, time: '13:00' };
  for (const k of ['morning', 'listnoon', 'evening', 'night', 'weekly', 'monthly']) {
    if (!n[k] || !n[k].on || !n[k].time) continue;
    if (k === 'monthly' && now.getDate() !== 1) continue;
    if (k === 'weekly' && now.getDay() !== 4) continue; // الخميس
    const key = td + ':' + k;
    // بيرسل عند الوقت أو خلال 20 دقيقة بعده (لو اللابتوب كان نايم)
    const [h, m] = n[k].time.split(':').map(Number), t0 = new Date(now); t0.setHours(h, m, 0, 0);
    if (local.sent[key] || now < t0 || now - t0 > 20 * 6e4) continue;
    local.sent[key] = Date.now(); saveLocal();
    const msg = dayMsgs(k); if (!msg) continue; const [title, body, url] = msg; log('notify', k); await notify(title, body, url, k);
  }
  const old = Date.now() - 40 * 864e5; for (const k in local.sent) if (local.sent[k] < old) delete local.sent[k];
  void hm;
}

// ───────── تشغيل الموظفين ─────────
let AUTH = { loggedIn: null, at: 0 };
function checkAuth() {
  const env = Object.assign({}, process.env); delete env.ANTHROPIC_API_KEY; delete env.ANTHROPIC_AUTH_TOKEN;
  let out = '', p;
  try { p = spawn(findClaude(), ['auth', 'status'], { env, windowsHide: true }); } catch (e) { return; }
  const kill = setTimeout(() => { try { p.kill(); } catch (e) {} }, 30000);
  p.stdout.on('data', d => { out += d; });
  p.on('error', () => {});
  p.on('close', () => { clearTimeout(kill); try { const j = JSON.parse(out); const was = AUTH.loggedIn; AUTH = { loggedIn: !!j.loggedIn, method: j.authMethod || '', at: Date.now() }; if (was === false && AUTH.loggedIn) log('Claude صار مسجّل دخول ✓'); } catch (e) { AUTH = { loggedIn: null, at: Date.now() }; } });
}
function findClaude() {
  if (process.env.CLAUDE_PATH) return process.env.CLAUDE_PATH;
  if (cfg.claudePath && fs.existsSync(cfg.claudePath)) return cfg.claudePath;
  const base = path.join(process.env.LOCALAPPDATA || '', 'Claude-Data'), found = [];
  try {
    for (const a of fs.readdirSync(base)) { const cc = path.join(base, a, 'claude-code'); if (!fs.existsSync(cc)) continue;
      for (const v of fs.readdirSync(cc)) for (const h of fs.readdirSync(path.join(cc, v))) { const exe = path.join(cc, v, h, 'claude.exe'); if (fs.existsSync(exe)) found.push(exe); } }
  } catch (e) {}
  found.sort((x, y) => fs.statSync(y).mtimeMs - fs.statSync(x).mtimeMs);
  return found[0] || 'claude';
}
const RULES = `إنت موظف رقمي بـ «المنصة» تبع بلال. التعليمات بتجيك من المنصة، وبلال مش قاعد يتابع لحظة بلحظة.
- اشتغل لحالك وكمّل المراحل بدون أسئلة. اختار الحل المعقول وكمّل.
- ممنوع بدون موافقة: نشر أي إشي برّا، إرسال رسائل أو إيميلات لأي حدا، حذف ملفات (انقل لمجلد «_سلة» بدل الحذف)، أي دفع أو شراء.
- إذا وصلت لخطوة من هدول: وقف، واكتب بآخر ردك سطر بالشكل: [[موافقة: شو بدك تعمل بالضبط]].
- إذا الشغل أكثر من 3 خطوات، اكتب خطتك بأداة المهام (TodoWrite) وحدّثها، عشان بلال يشوف وين وصلت.
- ما تطلع برّا مجلدك إلا للقراءة.
- ردك الأخير: ملخص بعربي بسيط بـ 8 أسطر بالكثير: شو عملت، شو طلع، شو الخطوة الجاية.

عن بلال: مدير قسم إنتاج وتصميم، ومعه دبلوم مهني بالتسويق. ركن الحلويات: إشراف تسويق. شاي مرعي: تصاميم، وبدّه يتوجّه معهم للتسويق أكثر. بدّه يطوّر حاله بالتسويق، فلما يناسب اقترح زاوية تسويقية أو مهارة صغيرة يتعلّمها.`;
const IDEAS_RULE = `\nرجّع الأفكار بآخر ردك ككتلة \`\`\`json فيها مصفوفة: [{"hook":"الهوك بجملة","format":"ريل/بوست/سلسلة…","why":"ليش هلأ","firstStep":"أول خطوة"}]. بس الأفكار، بدون ملفات.`;
// دليل الطاقم (docs/دليل-الطاقم.md): القواعد المشتركة + قسم الموظف. بينقرأ كل تشغيل عشان أي تعديل يسري فوراً.
function guideFor(id) {
  try {
    const g = fs.readFileSync(path.join(__dirname, '..', 'docs', 'دليل-الطاقم.md'), 'utf8').split(/^(?=## )/m);
    const common = g.find(x => /^## 0\./.test(x)) || '', mine = g.find(x => x.startsWith('## ') && x.split('\n')[0].includes('`' + id + '`')) || '';
    return (common + '\n' + mine).slice(0, 12000);
  } catch (e) { return ''; }
}
const DENY = ['Read(**/بيانات نظام ركن الحلويات.txt)', 'Edit(**/بيانات نظام ركن الحلويات.txt)', 'Bash(rm:*)', 'Bash(rmdir:*)', 'Bash(del:*)', 'Bash(rd:*)', 'Bash(git push:*)', 'Bash(gh:*)', 'Bash(curl -X POST:*)', 'Bash(Remove-Item:*)',
  'PowerShell(Remove-Item:*)', 'PowerShell(rm:*)', 'PowerShell(del:*)', 'PowerShell(git push:*)', 'PowerShell(gh:*)', 'PowerShell(Send-MailMessage:*)', 'PowerShell(Invoke-RestMethod:*)', 'PowerShell(Invoke-WebRequest:*)'];

const runs = {};       // runId -> {proc, run, agent, buf, dirty}
const busy = {};       // agentId -> runId
const queue = [];
const uid = () => 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const base = p => path.basename(String(p || ''));
function lessons(agent) { try { return fs.readFileSync(path.join(WS, 'دروس', agent.id + '.md'), 'utf8').slice(-4000); } catch (e) { return ''; } }
function addLesson(agent, why, text) {
  fs.mkdirSync(path.join(WS, 'دروس'), { recursive: true });
  fs.appendFileSync(path.join(WS, 'دروس', agent.id + '.md'), `- (${ymd(new Date())}، ${why || 'ملاحظة'}) ${text}\n`);
}
function ev(R, k, s) { const t = Date.now(); R.pend.push({ t, k, s: String(s).slice(0, 240) }); R.run.lastEventAt = t; R.dirty = true; }
function describe(name, i) {
  i = i || {};
  switch (name) {
    case 'Read': return ['read', `عم يقرأ «${base(i.file_path)}»`];
    case 'Write': return ['write', `كتب «${base(i.file_path)}»`];
    case 'Edit': case 'MultiEdit': return ['write', `عدّل «${base(i.file_path)}»`];
    case 'NotebookEdit': return ['write', 'عدّل دفتر'];
    case 'Glob': case 'Grep': case 'LS': return ['read', 'عم يدوّر بالملفات'];
    case 'Bash': case 'PowerShell': return ['build', 'شغّل أمر: ' + (i.description || String(i.command || '').slice(0, 70))];
    case 'WebSearch': return ['web', 'عم يبحث: ' + (i.query || '')];
    case 'WebFetch': return ['web', 'عم يقرأ صفحة من النت'];
    case 'Task': case 'Agent': return ['build', 'كلّف مساعد: ' + (i.description || '')];
    case 'TodoWrite': return ['check', 'حدّث خطة الشغل'];
    default: return ['build', 'خطوة: ' + name];
  }
}
function handleEvent(R, e) {
  const run = R.run;
  if (e.type === 'system' && e.subtype === 'init') { run.sessionId = e.session_id; R.dirty = true; return; }
  if (e.type === 'assistant' && e.message && Array.isArray(e.message.content)) {
    for (const b of e.message.content) {
      if (b.type === 'text' && b.text.trim()) {
        const first = b.text.trim().split('\n').find(l => l.trim()) || '';
        if (!/^\s*```/.test(first)) { run.now = first.replace(/[#*`>]/g, '').slice(0, 140); ev(R, 'say', run.now); }
      } else if (b.type === 'tool_use') {
        if (b.name === 'TodoWrite' && b.input && Array.isArray(b.input.todos)) {
          const td = b.input.todos; run.stepTotal = td.length; run.stepIndex = td.filter(x => x.status === 'completed').length;
          const cur = td.find(x => x.status === 'in_progress'); if (cur) run.now = cur.activeForm || cur.content;
          ev(R, 'check', `الخطة: ${run.stepIndex} من ${run.stepTotal}` + (cur ? ' · ' + (cur.activeForm || cur.content) : ''));
        } else {
          const [k, s] = describe(b.name, b.input); run.now = s; ev(R, k, s);
          if (b.name === 'Write' && b.input && b.input.file_path) { run.outputs = (run.outputs || []).filter(o => o.path !== b.input.file_path).concat({ path: b.input.file_path, label: base(b.input.file_path) }).slice(-12); }
        }
      }
    }
    return;
  }
  if (e.type === 'user' && e.message && Array.isArray(e.message.content)) {
    const err = e.message.content.find(c => c.type === 'tool_result' && c.is_error);
    if (err && Date.now() - (R.lastWarn || 0) > 15000) { R.lastWarn = Date.now(); ev(R, 'warn', 'خطوة ما زبطت، عم يجرّب طريقة ثانية'); }
    return;
  }
  if (e.type === 'result') { R.result = e; if (e.session_id) run.sessionId = e.session_id; }
}

async function startRun(agent, prompt, opts) {
  opts = opts || {};
  const id = opts.runId || uid();
  const run = Object.assign(opts.prev || {}, { id, agent: agent.id, title: opts.title || prompt.split('\n')[0].slice(0, 90), prompt: opts.prev ? opts.prev.prompt : prompt, kind: opts.kind || 'run',
    state: 'working', now: opts.resumeNote || 'عم يجهّز الشغل', startedAt: opts.prev ? opts.prev.startedAt : Date.now(), lastEventAt: Date.now(), endedAt: null, error: null, blockReason: null, meta: opts.meta || (opts.prev && opts.prev.meta) || null });
  const R = { run, agent, pend: [], dirty: true, buf: '' };
  runs[id] = R; busy[agent.id] = id;
  ev(R, 'start', opts.resumeNote || ('بدأ: ' + run.title));
  fs.mkdirSync(agent.cwd, { recursive: true });
  const sys = RULES + '\n\nعن دورك: ' + (agent.brief || '') + (lessons(agent) ? '\n\nدروس من ملاحظات بلال السابقة (التزم فيها):\n' + lessons(agent) : '') + (run.kind === 'ideas' ? IDEAS_RULE : '') + (guideFor(agent.id) ? '\n\nدليلك (من بلال، التزم فيه):\n' + guideFor(agent.id) : '');
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--permission-mode', 'acceptEdits',
    '--allowedTools', 'Read', 'Write', 'Edit', 'MultiEdit', 'Glob', 'Grep', 'Bash', 'PowerShell', 'WebSearch', 'WebFetch', 'TodoWrite', 'Task',
    '--append-system-prompt', sys, '--model', agent.model || cfg.model || 'opus'];
  if (!opts.approved) args.push('--disallowedTools', ...DENY);
  if (opts.resume && run.sessionId) args.push('--resume', run.sessionId);
  const exe = findClaude();
  log('spawn', agent.id, id, exe);
  // بدون مفتاح API بالبيئة: Claude بيستعمل تسجيل دخول الاشتراك، مش فاتورة API
  const env = Object.assign({}, process.env, { CLAUDE_CODE_ENTRYPOINT: 'manassa-worker' });
  delete env.ANTHROPIC_API_KEY; delete env.ANTHROPIC_AUTH_TOKEN;
  const proc = spawn(exe, args, { cwd: agent.cwd, windowsHide: true, env });
  R.proc = proc;
  proc.stdin.write(prompt); proc.stdin.end();
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', d => { R.buf += d; let i; while ((i = R.buf.indexOf('\n')) >= 0) { const line = R.buf.slice(0, i).trim(); R.buf = R.buf.slice(i + 1); if (!line) continue; try { handleEvent(R, JSON.parse(line)); } catch (e) {} } });
  let errTxt = ''; proc.stderr.on('data', d => { errTxt += d; if (errTxt.length > 4000) errTxt = errTxt.slice(-4000); });
  const timeout = setTimeout(() => { ev(R, 'warn', 'طوّل كثير (ساعة). وقّفته.'); R.killedFor = 'timeout'; killTree(proc.pid); }, 60 * 6e4);
  proc.on('error', e => { errTxt += e.message; });
  proc.on('close', async code => {
    clearTimeout(timeout);
    const res = R.result || {}, text = String(res.result || '').trim();
    run.endedAt = Date.now(); if (res.total_cost_usd) run.cost = (run.cost || 0) + res.total_cost_usd;
    if (res.usage) { const u = res.usage; run.tokens = (run.tokens || 0) + (u.input_tokens || 0) + (u.output_tokens || 0) + (u.cache_creation_input_tokens || 0); }
    if (R.stopped) { run.state = 'stopped'; run.now = 'انوقف. بتقدر تكمّل أو تصحّح.'; }
    else if (R.killedFor === 'restart') { /* تصحيح: تشغيل جديد بيكمّل */ return; }
    else if (res.is_error || (code !== 0 && !text)) { run.state = 'failed'; run.error = (text || errTxt.split('\n').filter(Boolean).slice(-1)[0] || ('رمز ' + code)).slice(0, 300); if (/not logged in|\/login/i.test(run.error)) run.error = 'Claude على اللابتوب مش مسجّل دخول. افتح ملف «تسجيل دخول الطاقم» على اللابتوب مرة وحدة.'; run.now = 'ما زبط'; ev(R, 'warn', 'فشل: ' + run.error); }
    else {
      const m = text.match(/\[\[\s*موافقة\s*:\s*([^\]]+)\]\]/);
      run.result = text.replace(/```json[\s\S]*?```/g, '').replace(/\[\[[^\]]*\]\]/g, '').trim().slice(0, 6000);
      if (m) { run.state = 'waiting_approval'; run.blockReason = 'ناطر موافقتك: ' + m[1].trim(); run.now = run.blockReason; ev(R, 'ask', run.blockReason); }
      else { run.state = 'done'; run.now = 'خلّص ✓'; ev(R, 'done', 'خلّص'); }
      if (run.kind === 'ideas') await saveIdeas(run, text);
    }
    delete busy[agent.id];
    await flush(true);
    delete runs[id];
    const ins = settings().notif.instant;
    if (ins && ins.on && run.state !== 'stopped') {
      const T = { done: `✔ ${agent.name} خلّص`, waiting_approval: `؟ ${agent.name} ناطر موافقتك`, failed: `⚠ ${agent.name}: ما زبط` }[run.state];
      if (T) notify(T, run.state === 'waiting_approval' ? run.blockReason : run.state === 'failed' ? run.title + '\nالسبب: ' + (run.error || 'غير معروف') + '\nافتح السجل وجرّب مرة ثانية.' : run.title + (run.result ? '\n' + run.result.slice(0, 140) : ''), './#/agent/' + agent.id, 'run-' + id).catch(() => {});
    }
    pump();
  });
  return run;
}
async function saveIdeas(run, text) {
  const m = text.match(/```json\s*([\s\S]*?)```/); if (!m) return;
  let arr; try { arr = JSON.parse(m[1]); } catch (e) { return; }
  if (!Array.isArray(arr)) return;
  const track = (run.meta && run.meta.track) || 'ideas', now = Date.now();
  await pushItems(arr.slice(0, 12).map((x, i) => ({ col: 'ideas', id: run.id + '-' + i, hook: String(x.hook || x.title || '').slice(0, 300), format: x.format || '', why: x.why || '', firstStep: x.firstStep || '', track, status: 'new', source: 'ai', runId: run.id, createdAt: now, updatedAt: now })));
  run.result = (run.result ? run.result + '\n\n' : '') + `✨ ${arr.length} أفكار جديدة وصلت لصندوق الأفكار.`;
}
function killTree(pid) { try { spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }); } catch (e) {} }

let flushing = false;
async function flush(force) {
  if (flushing && !force) return; flushing = true;
  try {
    const list = Object.values(runs).filter(R => R.dirty || R.pend.length);
    const agents = {};
    AGENTS.forEach(a => { const rid = busy[a.id]; agents[a.id] = rid && runs[rid] ? { state: runs[rid].run.state, now: runs[rid].run.now, runId: rid, at: Date.now() } : { state: 'idle', at: Date.now() }; });
    list.forEach(R => { if (R.run.state !== 'working') agents[R.agent.id] = { state: R.run.state, now: R.run.now, runId: R.run.id, at: Date.now() }; });
    const upd = list.map(R => { const u = Object.assign({}, R.run, { appendLog: R.pend }); delete u.log; R.pend = []; R.dirty = false; return u; });
    const body = { runs: upd, agents };
    if (pendingDone.length) { body.doneCmds = pendingDone.splice(0); }
    if (!sentCatalog) { body.catalog = AGENTS.map(a => ({ id: a.id, name: a.name, icon: a.icon, track: a.track, role: a.role, hints: a.hints })); }
    if (rawiDirty) { body.rawi = rawiCache; }
    if (upd.length || body.catalog || body.doneCmds || body.rawi || force || Date.now() - lastAgentsPush > 60000) {
      const r = await api('w_update', body);
      if (r.ok) { if (body.catalog) sentCatalog = true; if (body.rawi) rawiDirty = false; lastAgentsPush = Date.now(); }
    }
  } catch (e) { log('flush err', e.message); }
  flushing = false;
}
let sentCatalog = false, lastAgentsPush = 0; const pendingDone = [];
// حالة آخر تشغيل لكل موظف (عشان الاعتماد والتصحيح بعد ما يخلص)
const lastRuns = {};

async function handleCmd(c) {
  pendingDone.push(c.id);
  const agent = AGENTS.find(a => a.id === c.agent);
  log('cmd', c.kind, c.agent, (c.text || '').slice(0, 60));
  if (c.kind === 'test_push') return notify('تجربة ✓', 'الإشعارات واصلة من اللابتوب. كل إشي تمام.', './#/settings', 'test');
  if (c.kind === 'rescan') { scanRawi(true); return; }
  if (!agent) return;
  if (c.kind === 'stop') {
    const R = runs[c.runId] || runs[busy[agent.id]]; if (R && R.proc) { R.stopped = true; killTree(R.proc.pid); }
    else queue.splice(0, queue.length, ...queue.filter(q => q.agent.id !== agent.id));
    return;
  }
  const s = settings();
  if (s.workerPaused) { const id = uid(); runs[id] = { run: { id, agent: agent.id, title: (c.text || '').slice(0, 90), state: 'stopped', now: 'الطاقم موقوف مؤقتاً من الإعدادات', startedAt: Date.now(), endedAt: Date.now() }, agent, pend: [], dirty: true }; await flush(true); delete runs[id]; return; }
  const day = ymd(new Date()); local.runsToday = local.runsToday[day] ? local.runsToday : { [day]: 0 };
  if (['run', 'ideas'].includes(c.kind) && local.runsToday[day] >= s.dailyRunCap) {
    return notify('⛔ وصلت سقف اليوم', `الطاقم شغّل ${s.dailyRunCap} مرة اليوم. غيّر السقف من الإعدادات إذا بدك.`, './#/settings');
  }
  if (c.kind === 'run' || c.kind === 'ideas') {
    local.runsToday[day]++; saveLocal();
    queue.push({ agent, prompt: c.text, opts: { kind: c.kind, meta: c.meta } });
  } else if (c.kind === 'approve' || c.kind === 'correct' || c.kind === 'reject') {
    const prev = await fetchRun(c.runId); if (!prev || !prev.sessionId) return log('no session for', c.runId);
    const live = runs[c.runId];
    if (live && live.proc) { live.killedFor = 'restart'; killTree(live.proc.pid); delete busy[agent.id]; await new Promise(r => setTimeout(r, 1200)); }
    if (c.kind === 'correct' && c.meta && c.meta.lesson) addLesson(agent, c.meta.why, c.text);
    const note = c.kind === 'approve' ? 'موافَق من بلال. نفّذ الخطوة اللي طلبت عليها موافقة بس، وكمّل.' : c.kind === 'reject' ? 'بلال رفض. لا تنفّذ هالخطوة، لخّص شو جاهز ووقف.' : `ملاحظة تصحيح من بلال (${(c.meta && c.meta.why) || 'ملاحظة'}): ${c.text}\nصحّح وكمّل من وين وقفت.`;
    queue.unshift({ agent, prompt: note, opts: { runId: prev.id, prev: Object.assign({}, prev, { log: undefined }), resume: true, approved: c.kind === 'approve', resumeNote: c.kind === 'approve' ? 'اعتمدت ✓ عم يكمّل' : c.kind === 'correct' ? 'وصلته ملاحظتك: ' + c.text.slice(0, 80) : 'رفضت' } });
  }
  pump();
}
async function fetchRun(id) { if (runs[id]) return runs[id].run; const r = await api('run', { runId: id }); return r.ok ? r.run : null; }
function pump() {
  const MAX = 2;
  for (let i = 0; i < queue.length && Object.keys(busy).length < MAX; i++) {
    const q = queue[i]; if (busy[q.agent.id]) continue;
    queue.splice(i, 1); i--;
    startRun(q.agent, q.prompt, q.opts).catch(e => log('start err', e.message));
  }
}

// ───────── خط إنتاج راوي (قراءة فقط) ─────────
let rawiCache = null, rawiDirty = false, rawiAt = 0;
function scanRawi(force) {
  if (!force && Date.now() - rawiAt < 10 * 6e4) return; rawiAt = Date.now();
  const agent = AGENTS.find(a => a.id === 'rawi-producer'); if (!agent) return;
  const root = path.join(agent.cwd, 'الحلقات');
  const ls = p => { try { return fs.readdirSync(p); } catch (e) { return []; } };
  const has = (p, re) => ls(p).some(f => re.test(f));
  try {
    const eps = ls(root).filter(d => /^الحلقة/.test(d)).sort().map(name => {
      const p = path.join(root, name), fin = path.join(p, '1- الفيديو النهائي'), proj = path.join(p, '4- المشروع'), files = path.join(p, '5- ملفات المشروع');
      const st = fs.existsSync(path.join(p, 'status.json')) ? readJSON(path.join(p, 'status.json'), null) : null;
      if (st && Array.isArray(st.stages)) return { name, stages: st.stages, next: st.next || '' };
      const vids = ls(fin).filter(f => /\.mp4$/i.test(f)), preview = vids.some(f => /معاينة/.test(f)), final = vids.some(f => !/معاينة/.test(f));
      const S = [
        ['نص', has(p, /نص/) || has(files, /نص/)],
        ['بحث وتدقيق', has(p, /تدقيق|خطة|بحث/)],
        ['صوت', has(files, /صوت|تسجيل|\.wav$|\.mp3$/i)],
        ['بناء', has(proj, /\.aep$/i)],
        ['معاينة', preview || final],
        ['موافقتك', final],
        ['إخراج نهائي', final],
        ['ترجمة وبيانات', has(fin, /\.srt$/i) && has(fin, /بيانات الرفع/)],
        ['ثمبنيل', has(path.join(p, '2- الثمبنيل'), /للرفع/)],
        ['شورتات', ls(path.join(p, '3- الشورتات')).some(f => /\.mp4$/i.test(f))],
        ['رفع', false]
      ];
      let last = -1; S.forEach((s, i) => { if (s[1] && i < 9) last = Math.max(last, i); });
      const stages = S.map(([n, ok], i) => ({ name: n, state: ok || (i < last && i < 8) ? 'done' : 'todo' }));
      if (preview && !final) { const a = stages.find(s => s.name === 'موافقتك'); a.state = 'blocked'; a.blockReason = 'ناطر موافقتك'; a.waitingOn = 'بلال'; }
      const firstTodo = stages.find(s => s.state === 'todo');
      if (firstTodo && last >= 0 && !stages.some(s => s.state === 'blocked')) firstTodo.state = 'active';
      if (stages.find(s => s.name === 'رفع').state === 'active') { stages.find(s => s.name === 'رفع').state = 'blocked'; stages.find(s => s.name === 'رفع').blockReason = 'رفع يدوي'; stages.find(s => s.name === 'رفع').waitingOn = 'بلال/حسام'; }
      const nx = stages.find(s => s.state !== 'done');
      return { name, stages, next: nx ? 'الجاي: ' + nx.name : 'خلصت كل المراحل' };
    });
    const next = { scannedAt: Date.now(), episodes: eps };
    if (JSON.stringify((rawiCache || {}).episodes) !== JSON.stringify(eps) || force) rawiDirty = true;
    rawiCache = next; if (!rawiDirty && Date.now() - (rawiCache.sentAt || 0) > 30 * 6e4) rawiDirty = true;
  } catch (e) { log('rawi scan err', e.message); }
}

// ───────── الحلقة الرئيسية ─────────
async function ensureClaim() {
  const p = await api('ping');
  if (!p.claimed) { const r = await api('claim', { newToken: TOKEN }); log('claim', r); }
}
async function pollLoop() {
  try {
    const r = await api('w_poll', { info: { host: os.hostname(), v: VERSION, running: Object.keys(busy).length, queued: queue.length, claude: AUTH } });
    if (r.ok) for (const c of r.commands) await handleCmd(c).catch(e => log('cmd err', e.message));
    else log('poll', r.error);
  } catch (e) { log('poll err', e.message); }
  setTimeout(pollLoop, Object.keys(runs).length ? 3000 : 8000);
}
async function main() {
  if (!API) { log('ما في عنوان خادم. حط api بـ secrets/config.json'); process.exit(1); }
  fs.writeFileSync(path.join(__dirname, 'worker.pid'), String(process.pid));
  AGENTS.forEach(a => { if (a.cwd.startsWith(WS)) fs.mkdirSync(a.cwd, { recursive: true }); });
  checkAuth(); setInterval(checkAuth, 10 * 6e4);
  log('بدأ العامل', VERSION, 'API', API.replace(/\/s\/[^/]+/, '/s/…'), 'claude:', findClaude());
  for (;;) { try { await ensureClaim(); break; } catch (e) { log('ما في اتصال، بحاول بعد 30 ث:', e.message); await new Promise(r => setTimeout(r, 30000)); } }
  await pullState().catch(e => log('pull err', e.message));
  scanRawi(true);
  pollLoop();
  setInterval(() => flush(), 2500);
  setInterval(() => pullState().then(scheduler).catch(e => log('sched err', e.message)), 30000);
  setInterval(() => scanRawi(false), 60000);
}
process.on('unhandledRejection', e => log('unhandled', String(e && e.message || e)));
main();
