// خادم تجريبي محلي: بيخدم الواجهة من web/ وبيشغّل نفس core.js على ملفات محلية (dev-data/).
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { coreHandle } = require('./core.js');
const ROOT = path.join(__dirname, '..'), WEB = path.join(ROOT, 'web'), DATA = path.join(ROOT, 'dev-data');
fs.mkdirSync(DATA, { recursive: true });
const propsFile = path.join(DATA, '_props.json');
const props = fs.existsSync(propsFile) ? JSON.parse(fs.readFileSync(propsFile, 'utf8')) : {};
const S = {
  now: () => Date.now(),
  getProp: k => props[k] || null,
  setProp: (k, v) => { props[k] = v; fs.writeFileSync(propsFile, JSON.stringify(props)); },
  hash: s => crypto.createHash('sha256').update(s, 'utf8').digest('hex'),
  random: n => crypto.randomBytes(n).toString('hex').slice(0, n),
  lock: fn => fn(),
  driveUsage: () => { let bytes = 0, files = 0; const walk = d => { for (const x of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, x.name); if (x.isDirectory()) walk(p); else { files++; bytes += fs.statSync(p).size; } } }; try { walk(DATA); } catch (e) {} return { bytes, files, quota: null, at: Date.now() }; },
  read: n => { const f = path.join(DATA, n + '.json'); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; },
  write: (n, o) => fs.writeFileSync(path.join(DATA, n + '.json'), JSON.stringify(o)),
  archive: (n, items) => { const f = path.join(DATA, 'archive-' + n + '.json'); const a = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : []; fs.writeFileSync(f, JSON.stringify(a.concat(items))); },
  upload: (track, name, mime, b64) => { const d = path.join(DATA, 'uploads'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, name), Buffer.from(b64, 'base64')); return { id: name, url: '#', name }; }
};
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const PORT = +process.env.PORT || 5180;
http.createServer((req, res) => {
  if (req.method === 'POST' && req.url.startsWith('/api')) {
    let b = ''; req.on('data', c => b += c); req.on('end', () => {
      let out; try { out = coreHandle(JSON.parse(b || '{}'), S); } catch (e) { out = { ok: false, error: 'server', detail: e.message }; }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }); res.end(JSON.stringify(out));
    }); return;
  }
  let p = decodeURIComponent(req.url.split('?')[0]); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(WEB, p);
  if (!f.startsWith(WEB) || !fs.existsSync(f)) { res.writeHead(404); return res.end('404'); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  fs.createReadStream(f).pipe(res);
}).listen(PORT, () => console.log('المنصة (تجريبي) على http://localhost:' + PORT));
