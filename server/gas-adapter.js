// محوّل Google Apps Script: التخزين بمجلد «المنصة» على Drive، والتوكن مشفّر (hash) بخصائص السكربت.
// الصلاحية drive.file بس: السكربت بيشوف الملفات اللي أنشأها هو فقط، وما بيلمس ولا ملف قديم.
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
  Logger.log('المجلد جاهز: ' + root.getUrl());
}

function gasProps_() { return PropertiesService.getScriptProperties(); }

function gasRoot_() {
  var p = gasProps_(), id = p.getProperty('ROOT');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  var f = DriveApp.getRootFolder().createFolder('المنصة');
  p.setProperty('ROOT', f.getId());
  return f;
}

function gasSub_(root, name) {
  var p = gasProps_(), key = 'FD:' + name, id = p.getProperty(key);
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) {} }
  var f = root.createFolder(name);
  p.setProperty(key, f.getId());
  return f;
}

function gasFile_(folderName, fileName, create) {
  var p = gasProps_(), key = 'FL:' + folderName + '/' + fileName, id = p.getProperty(key);
  if (id) { try { return DriveApp.getFileById(id); } catch (e) {} }
  if (!create) return null;
  var f = gasSub_(gasRoot_(), folderName).createFile(fileName, '', 'application/json');
  p.setProperty(key, f.getId());
  return f;
}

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
      var f = gasFile_('بيانات', name + '.json', false);
      if (!f) return null;
      var s = f.getBlob().getDataAsString('UTF-8');
      if (!s) return null;
      if (s.length < 95000) cache.put('d:' + name, s, 21600);
      return JSON.parse(s);
    },
    write: function (name, obj) {
      var s = JSON.stringify(obj);
      gasFile_('بيانات', name + '.json', true).setContent(s);
      if (s.length < 95000) cache.put('d:' + name, s, 21600); else cache.remove('d:' + name);
    },
    archive: function (name, items) {
      var f = gasFile_('99-أرشيف', name + '.json', true), s = f.getBlob().getDataAsString('UTF-8');
      var arr = s ? JSON.parse(s) : [];
      f.setContent(JSON.stringify(arr.concat(items)));
    },
    upload: function (track, name, mime, b64) {
      var folder = gasSub_(gasSub_(gasRoot_(), TRACK_FOLDER[track] || '00-الصندوق'), 'مرفوعات');
      var stamp = Utilities.formatDate(new Date(), 'Asia/Amman', 'yyyy-MM-dd');
      var f = folder.createFile(Utilities.newBlob(Utilities.base64Decode(b64), mime, stamp + '_' + name));
      return { id: f.getId(), url: f.getUrl(), name: f.getName() };
    }
  };
}
