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
