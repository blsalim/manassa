// ملف مبني تلقائياً (node server/build.js). لا تعدّله يدوياً.
// قلب خادم «المنصة» — نفس الكود بيشتغل على Google Apps Script وعلى الخادم التجريبي المحلي.
// S = محوّل التخزين (Drive أو ملفات محلية). ما في هون أي سر.
var CORE_VERSION = 5;
var COLS = ['tasks', 'ideas', 'inbox', 'numbers', 'subs', 'settings', 'seasons'];
var KEEP_DAYS = 45;          // المهام المخلّصة/المحذوفة بتنأرشف بعد هالمدة
var MAX_RUNS = 40;           // آخر 40 تشغيل للموظفين، والباقي أرشيف
var MAX_LOG = 300;
var MAX_CMDS = 80;

function coreHealth(S) {
  var hb = S.getProp('HB'), du = null;
  try { du = S.driveUsage ? S.driveUsage() : null; } catch (e) { du = { error: String(e && e.message || e) }; }
  return { ok: true, v: CORE_VERSION, drive: du, worker: hb ? JSON.parse(hb) : null, time: S.now() };
}

function coreErr(m) { return { ok: false, error: m }; }

function coreHandle(req, S) {
  var a = req && req.action;
  if (a === 'ping') return { ok: true, time: S.now(), v: CORE_VERSION, claimed: !!S.getProp('TOKEN') };
  if (a === 'claim') {
    // أول تشغيل: الـ worker على اللابتوب بيثبّت التوكن مرة وحدة، وبعدها بيتقفل
    if (S.getProp('TOKEN')) return coreErr('claimed');
    if (!req.newToken || String(req.newToken).length < 24) return coreErr('bad_token');
    S.setProp('TOKEN', S.hash(String(req.newToken)));
    return { ok: true };
  }
  if (a === 'pair_req') return corePairReq(req, S);
  if (a === 'pair_check') return corePairCheck(req, S);

  var role = coreAuth(req.token, S);
  if (!role) return coreErr('unauthorized');

  switch (a) {
    case 'sync': return coreSync(req, S);
    case 'cmd': return coreCmd(req, S, role);
    case 'agents': return coreAgents(req, S);
    case 'health': return coreHealth(S);
    case 'run': return coreRun(req, S);
    case 'upload': return coreUpload(req, S);
    case 'pairs': return corePairs(req, S);
    case 'pair_approve': return corePairApprove(req, S);
    case 'device_remove': return coreDeviceRemove(req, S);
  }
  if (role !== 'master') return coreErr('worker_only');
  switch (a) {
    case 'w_poll': return coreWPoll(req, S);
    case 'w_update': return coreWUpdate(req, S);
  }
  return coreErr('unknown_action');
}

function coreAuth(token, S) {
  if (!token) return null;
  var h = S.hash(String(token));
  if (h === S.getProp('TOKEN')) return 'master';
  var p = S.read('pairs') || {};
  var ds = p.devices || [];
  for (var i = 0; i < ds.length; i++) if (ds[i].hash === h) return 'device';
  return null;
}

// ───────── المزامنة (آخر تعديل بيربح) ─────────
function coreSync(req, S) {
  var changes = req.changes || [];
  var work = function () {
    var st = S.read('state') || { rev: 0, cols: {} };
    var wrote = false;
    for (var i = 0; i < changes.length; i++) {
      var c = changes[i];
      if (!c || COLS.indexOf(c.col) < 0 || typeof c.id !== 'string' || !c.id || c.id === '__proto__' || c.id.length > 200) continue;
      var col = st.cols[c.col] || (st.cols[c.col] = {});
      var cur = Object.prototype.hasOwnProperty.call(col, c.id) ? col[c.id] : null;
      if (cur && (cur.updatedAt || 0) > (c.updatedAt || 0)) continue;
      st.rev++;
      c._rev = st.rev;
      col[c.id] = c;
      wrote = true;
    }
    if (wrote) { coreArchiveState(st, S); S.write('state', st); }
    return st;
  };
  var st = changes.length ? S.lock(work) : (S.read('state') || { rev: 0, cols: {} });
  var since = req.sinceRev || 0, out = [];
  for (var k in st.cols) {
    var col = st.cols[k];
    for (var id in col) if ((col[id]._rev || 0) > since) out.push(col[id]);
  }
  return { ok: true, rev: st.rev, changes: out, archivedBefore: st.archivedBefore || 0 };
}

function coreArchiveState(st, S) {
  var now = S.now(), cut = now - KEEP_DAYS * 864e5, old = [];
  ['tasks', 'ideas'].forEach(function (k) {
    var col = st.cols[k] || {};
    for (var id in col) {
      var t = col[id];
      var finished = t.deleted || t.doneAt || t.status === 'dismissed';
      if (finished && (t.updatedAt || 0) < cut) { old.push(t); delete col[id]; }
    }
  });
  var inbox = st.cols.inbox || {}, ids = Object.keys(inbox);
  if (ids.length > 120) {
    ids.sort(function (x, y) { return (inbox[x].at || 0) - (inbox[y].at || 0); });
    ids.slice(0, ids.length - 120).forEach(function (id) { delete inbox[id]; });
  }
  if (old.length) {
    S.archive('مهام-' + new Date(now).getFullYear(), old);
    st.archivedBefore = cut;
  }
}

// ───────── الموظفين الرقميين ─────────
function coreAgentsDoc(S) {
  var d = S.read('agents') || {};
  d.agents = d.agents || {}; d.runs = d.runs || []; d.commands = d.commands || [];
  return d;
}

function coreCmd(req, S, role) {
  var kinds = ['run', 'stop', 'correct', 'approve', 'reject', 'ideas', 'test_push', 'rescan'];
  if (kinds.indexOf(req.kind) < 0) return coreErr('bad_kind');
  return S.lock(function () {
    var d = coreAgentsDoc(S);
    var c = { id: 'c' + S.now().toString(36) + S.random(4), agent: String(req.agent || ''), kind: req.kind,
      text: String(req.text || '').slice(0, 4000), runId: req.runId || null, meta: req.meta || null,
      at: S.now(), status: 'queued', by: role };
    d.commands.push(c);
    if (d.commands.length > MAX_CMDS) d.commands = d.commands.slice(-MAX_CMDS);
    S.write('agents', d);
    return { ok: true, command: c };
  });
}

function coreAgents(req, S) {
  var d = coreAgentsDoc(S);
  var runs = d.runs.map(function (r) {
    var x = {}; for (var k in r) x[k] = r[k];
    x.log = (r.log || []).slice(-25);
    return x;
  });
  var hb = S.getProp('HB');
  return { ok: true, agents: d.agents, runs: runs, catalog: d.catalog || [], rawi: d.rawi || null,
    commands: d.commands.slice(-20), worker: hb ? JSON.parse(hb) : null, time: S.now() };
}

function coreRun(req, S) {
  var d = coreAgentsDoc(S);
  for (var i = 0; i < d.runs.length; i++) if (d.runs[i].id === req.runId) return { ok: true, run: d.runs[i] };
  return coreErr('not_found');
}

function coreWPoll(req, S) {
  S.setProp('HB', JSON.stringify({ at: S.now(), info: req.info || {} }));
  var d = coreAgentsDoc(S), q = d.commands.filter(function (c) { return c.status === 'queued'; });
  if (!q.length) return { ok: true, commands: [] };
  return S.lock(function () {
    var d2 = coreAgentsDoc(S), got = [];
    d2.commands.forEach(function (c) { if (c.status === 'queued') { c.status = 'taken'; c.takenAt = S.now(); got.push(c); } });
    S.write('agents', d2);
    return { ok: true, commands: got };
  });
}

function coreWUpdate(req, S) {
  return S.lock(function () {
    var d = coreAgentsDoc(S);
    (req.runs || []).forEach(function (u) {
      var r = null;
      for (var i = 0; i < d.runs.length; i++) if (d.runs[i].id === u.id) { r = d.runs[i]; break; }
      if (!r) { r = { id: u.id, log: [] }; d.runs.push(r); }
      var add = u.appendLog || [];
      for (var k in u) if (k !== 'appendLog' && k !== 'id') r[k] = u[k];
      r.log = (r.log || []).concat(add).slice(-MAX_LOG);
    });
    if (d.runs.length > MAX_RUNS) {
      var old = d.runs.slice(0, d.runs.length - MAX_RUNS);
      d.runs = d.runs.slice(-MAX_RUNS);
      S.archive('تشغيلات-' + new Date(S.now()).toISOString().slice(0, 7), old);
    }
    if (req.agents) for (var id in req.agents) d.agents[id] = req.agents[id];
    if (req.catalog) d.catalog = req.catalog;
    if (req.rawi) d.rawi = req.rawi;
    if (req.doneCmds) d.commands.forEach(function (c) { if (req.doneCmds.indexOf(c.id) >= 0) c.status = 'done'; });
    S.write('agents', d);
    return { ok: true };
  });
}

// ───────── رفع ملف (صورة تقرير مثلاً) ─────────
function coreUpload(req, S) {
  if (!req.b64 || !req.name) return coreErr('bad_file');
  if (req.b64.length > 12e6) return coreErr('too_big');
  var r = S.upload(String(req.track || 'عام'), String(req.name).replace(/[\\/:*?"<>|]/g, '_').slice(0, 120),
    String(req.mime || 'application/octet-stream'), req.b64);
  return { ok: true, file: r };
}

// ───────── ربط الأجهزة (رمز من 4 أرقام بدل كتابة التوكن) ─────────
function corePairReq(req, S) {
  var code = String(req.code || ''), secret = String(req.secret || '');
  if (!/^\d{4}$/.test(code) || secret.length < 16) return coreErr('bad_pair');
  return S.lock(function () {
    var p = S.read('pairs') || {}, now = S.now();
    p.reqs = (p.reqs || []).filter(function (r) { return now - r.at < 15 * 6e4; });
    if (p.reqs.length >= 6) return coreErr('busy');
    p.reqs.push({ code: code, secretHash: S.hash(secret), device: String(req.device || 'جهاز').slice(0, 60), at: now, status: 'pending' });
    S.write('pairs', p);
    return { ok: true };
  });
}

function corePairCheck(req, S) {
  var p = S.read('pairs') || {}, h = S.hash(String(req.secret || ''));
  var r = (p.reqs || []).filter(function (x) { return x.secretHash === h; })[0];
  // بعد 15 دقيقة الرمز بينتهي، حتى لو انوافق عليه، والجوال بيطلب رمز جديد
  if (!r || S.now() - r.at >= 15 * 6e4) return coreErr('expired');
  if (r.status !== 'approved') return { ok: true, status: r.status };
  return S.lock(function () {
    var p2 = S.read('pairs') || {}, tok = r.tokenPlain;
    p2.reqs = (p2.reqs || []).filter(function (x) { return x.secretHash !== h; });
    S.write('pairs', p2);
    return { ok: true, status: 'approved', token: tok };
  });
}

function corePairs(req, S) {
  var p = S.read('pairs') || {}, now = S.now();
  return { ok: true,
    reqs: (p.reqs || []).filter(function (r) { return r.status === 'pending' && now - r.at < 15 * 6e4; })
      .map(function (r) { return { code: r.code, device: r.device, at: r.at }; }),
    devices: (p.devices || []).map(function (d) { return { id: d.id, name: d.name, at: d.at }; }) };
}

function corePairApprove(req, S) {
  return S.lock(function () {
    var p = S.read('pairs') || {}, now = S.now(), hit = null;
    (p.reqs || []).forEach(function (r) { if (r.status === 'pending' && r.code === String(req.code) && now - r.at < 15 * 6e4) hit = r; });
    if (!hit) return coreErr('no_request');
    var tok = S.random(40);
    hit.status = 'approved'; hit.tokenPlain = tok;
    p.devices = p.devices || [];
    p.devices.push({ id: 'd' + now.toString(36), name: hit.device, hash: S.hash(tok), at: now });
    S.write('pairs', p);
    return { ok: true };
  });
}

function coreDeviceRemove(req, S) {
  return S.lock(function () {
    var p = S.read('pairs') || {};
    p.devices = (p.devices || []).filter(function (d) { return d.id !== req.id; });
    S.write('pairs', p);
    return { ok: true };
  });
}


// محوّل Google Apps Script: التخزين بمجلد «المنصة» على Drive، والتوكن مشفّر (hash) بخصائص السكربت.
// الصلاحية drive.file بس (عبر Drive API v3): السكربت بيشوف الملفات اللي أنشأها هو فقط، وما بيلمس ولا ملف قديم.
var FOLDERS = ['بيانات', '00-الصندوق', '01-ركن الحلويات', '02-شاي مرعي', '03-راوي الوثائقي', '04-أفكار المحتوى', '05-عام', '99-أرشيف'];
var TRACK_FOLDER = { sweets: '01-ركن الحلويات', shai: '02-شاي مرعي', rawi: '03-راوي الوثائقي', ideas: '04-أفكار المحتوى', general: '05-عام' };

function doGet() {
  return ContentService.createTextOutput('المنصة شغّالة ✓');
}

function doPost(e) {
  var res;
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    res = coreHandle(req, gasStore_());
  } catch (err) {
    res = { ok: false, error: 'server', detail: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(res)).setMimeType(ContentService.MimeType.JSON);
}

// شغّلها مرة من المحرّر لإنشاء المجلدات وطلب الصلاحية
function setup() {
  var root = gasRoot_();
  FOLDERS.forEach(function (n) { gasSub_(root, n); });
  Logger.log('المجلد جاهز: https://drive.google.com/drive/folders/' + root);
}

function gasProps_() { return PropertiesService.getScriptProperties(); }

// Drive API v3 (خدمة متقدمة) لأنها بتشتغل بصلاحية drive.file. DriveApp بدها صلاحية Drive كاملة.
var FOLDER_MIME = 'application/vnd.google-apps.folder';
function gasAlive_(id) { try { var m = Drive.Files.get(id, { fields: 'id,trashed' }); return m && !m.trashed; } catch (e) { return false; } }
function gasMkdir_(name, parent) { var m = { name: name, mimeType: FOLDER_MIME }; if (parent) m.parents = [parent]; return Drive.Files.create(m, null, { fields: 'id' }).id; }
function gasRoot_() {
  var p = gasProps_(), id = p.getProperty('ROOT');
  if (id && gasAlive_(id)) return id;
  id = gasMkdir_('المنصة'); p.setProperty('ROOT', id); return id;
}
function gasSub_(parent, name) {
  var p = gasProps_(), key = 'FD:' + parent + ':' + name, id = p.getProperty(key);
  if (id && gasAlive_(id)) return id;
  id = gasMkdir_(name, parent); p.setProperty(key, id); return id;
}
function gasFileId_(folderName, fileName, create) {
  var p = gasProps_(), key = 'FL:' + folderName + '/' + fileName, id = p.getProperty(key);
  if (id) return id;
  if (!create) return null;
  id = Drive.Files.create({ name: fileName, parents: [gasSub_(gasRoot_(), folderName)], mimeType: 'application/json' }, Utilities.newBlob('', 'application/json'), { fields: 'id' }).id;
  p.setProperty(key, id); return id;
}
function gasReadText_(id) {
  var r;
  try { r = Drive.Files.get(id, { alt: 'media' }); } catch (e) { return null; }
  if (r == null) return '';
  if (typeof r === 'string') return r;
  if (typeof r.getDataAsString === 'function') return r.getDataAsString('UTF-8');
  if (Array.isArray(r)) return Utilities.newBlob(r).getDataAsString('UTF-8');
  return JSON.stringify(r);
}
function gasWriteText_(id, s) { Drive.Files.update({}, id, Utilities.newBlob(s, 'application/json')); }

function gasStore_() {
  var cache = CacheService.getScriptCache();
  return {
    now: function () { return Date.now(); },
    getProp: function (k) { return gasProps_().getProperty(k); },
    setProp: function (k, v) { gasProps_().setProperty(k, v); },
    hash: function (s) {
      return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
        .map(function (b) { return ('0' + (b & 255).toString(16)).slice(-2); }).join('');
    },
    random: function (n) {
      var s = ''; while (s.length < n) s += Utilities.getUuid().replace(/-/g, '');
      return s.slice(0, n);
    },
    lock: function (fn) {
      var l = LockService.getScriptLock(); l.waitLock(25000);
      try { return fn(); } finally { l.releaseLock(); }
    },
    read: function (name) {
      var c = cache.get('d:' + name);
      if (c) return JSON.parse(c);
      var id = gasFileId_('بيانات', name + '.json', false);
      if (!id) return null;
      var s = gasReadText_(id);
      if (!s) return null;
      if (s.length < 95000) cache.put('d:' + name, s, 21600);
      return JSON.parse(s);
    },
    write: function (name, obj) {
      var s = JSON.stringify(obj);
      gasWriteText_(gasFileId_('بيانات', name + '.json', true), s);
      if (s.length < 95000) cache.put('d:' + name, s, 21600); else cache.remove('d:' + name);
    },
    archive: function (name, items) {
      var id = gasFileId_('99-أرشيف', name + '.json', true), s = gasReadText_(id);
      var arr = s ? JSON.parse(s) : [];
      gasWriteText_(id, JSON.stringify(arr.concat(items)));
    },
    // مجموع حجم الملفات اللي أنشأها السكربت (صلاحية drive.file ما بتشوف غيرها). محفوظ ساعة بالكاش.
    driveUsage: function () {
      var c = cache.get('du'); if (c) return JSON.parse(c);
      var bytes = 0, files = 0, tok = null;
      do {
        var r = Drive.Files.list({ q: 'trashed=false', fields: 'nextPageToken,files(size)', pageSize: 1000, pageToken: tok || undefined });
        (r.files || []).forEach(function (f) { files++; bytes += Number(f.size || 0); });
        tok = r.nextPageToken;
      } while (tok);
      var q = null; try { var ab = Drive.About.get({ fields: 'storageQuota' }); q = ab.storageQuota; } catch (e) {}
      var out = { bytes: bytes, files: files, quota: q ? { used: Number(q.usage || 0), limit: Number(q.limit || 0) } : null, at: Date.now() };
      cache.put('du', JSON.stringify(out), 3600); return out;
    },
    upload: function (track, name, mime, b64) {
      var folder = gasSub_(gasSub_(gasRoot_(), TRACK_FOLDER[track] || '00-الصندوق'), 'مرفوعات');
      var stamp = Utilities.formatDate(new Date(), 'Asia/Amman', 'yyyy-MM-dd');
      var f = Drive.Files.create({ name: stamp + '_' + name, parents: [folder] }, Utilities.newBlob(Utilities.base64Decode(b64), mime), { fields: 'id,name,webViewLink' });
      return { id: f.id, url: f.webViewLink || ('https://drive.google.com/file/d/' + f.id + '/view'), name: f.name };
    }
  };
}
