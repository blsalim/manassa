// خادم وهمي بالذاكرة لـ core.js: نفس واجهة S اللي بيستعملها Apps Script والخادم المحلي.
const crypto = require('crypto');
function fakeS(start) {
  const props = {}, files = {}, archives = {};
  let now = start || Date.UTC(2026, 11, 12, 9), rnd = 0;
  return {
    props, files, archives,
    tick: ms => { now += ms; },
    now: () => now,
    getProp: k => props[k] || null,
    setProp: (k, v) => { props[k] = v; },
    hash: s => crypto.createHash('sha256').update(s, 'utf8').digest('hex'),
    random: n => (String(++rnd).padStart(4, '0') + crypto.randomBytes(n).toString('hex')).slice(0, n),
    lock: fn => fn(),
    read: n => (n in files ? JSON.parse(files[n]) : null),
    write: (n, o) => { files[n] = JSON.stringify(o); },
    archive: (n, items) => { archives[n] = (archives[n] || []).concat(items); },
    upload: (track, name, mime, b64) => ({ track, name, mime, size: b64.length }),
    driveUsage: () => ({ bytes: 10, files: 1 }),
  };
}
module.exports = { fakeS };
