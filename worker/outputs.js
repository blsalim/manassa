// مخرجات الشغل بمجلد «مساحات العمل»: قائمة خفيفة (أسماء ومسارات بس، ولا ملف بيترفع)
// بتنحفظ بالمزامنة الخاصة عشان المنصة تعرضها بمسار كل وحدة، وتفتحها على اللابتوب بطلب.
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const TRACK = { 'شاي-مرعي': 'shai', 'شاي مرعي': 'shai', 'ركن-الحلويات': 'sweets', 'ركن الحلويات': 'sweets', 'راوي': 'rawi', 'الهوية': 'general', 'عام': 'general', 'أفكار المحتوى': 'ideas' };
const SINGLE = new Set(['الهوية']);           // مجلد كامل = مخرج واحد
const SKIP = /^(\.|node_modules$|دروس$|الحلقات$)/;
const NICE = { 'الهوية': 'الهوية المهنية', 'داشبورد': 'داشبورد ركن الحلويات', 'يناير-2027': 'تصاميم شاي مرعي · يناير 2027', 'حلقة-جاية': 'حزمة الحلقة الجاية' };

function walk(dir, out, depth) {
  let n = 0, at = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.test(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (depth < 6) { const r = walk(p, out, depth + 1); n += r.n; at = Math.max(at, r.at); } }
    else { n++; try { at = Math.max(at, fs.statSync(p).mtimeMs); } catch (er) {} }
  }
  return { n, at };
}
function entryOf(dir) {
  let files = [];
  try { files = fs.readdirSync(dir, { withFileTypes: true }).filter(e => e.isFile()).map(e => e.name).sort(); } catch (e) { return { entry: '', kind: 'folder' }; }
  const pick = files.find(f => f.toLowerCase() === 'index.html') || files.find(f => /^0-|اقرأني|readme/i.test(f)) || files.find(f => /\.html$/i.test(f)) || files.find(f => /\.md$/i.test(f));
  const kind = !pick ? 'folder' : /\.html$/i.test(pick) ? 'html' : 'doc';
  return { entry: pick || '', kind };
}
function item(ws, rel, track) {
  const abs = path.join(ws, rel), { n, at } = walk(abs, null, 0);
  if (!n) return null;
  const { entry, kind } = entryOf(abs), base = path.basename(rel);
  rel = rel.split(path.sep).join('/');
  return { id: 'o' + crypto.createHash('sha1').update(rel).digest('hex').slice(0, 10), track, rel, entry, kind, files: n, at: Math.round(at),
    title: NICE[base] || base.replace(/[-_]+/g, ' ') };
}
function scanOutputs(ws) {
  const items = [];
  let tops = [];
  try { tops = fs.readdirSync(ws, { withFileTypes: true }).filter(e => e.isDirectory() && !SKIP.test(e.name)); } catch (e) { return items; }
  for (const t of tops) {
    const track = TRACK[t.name]; if (!track) continue;
    if (SINGLE.has(t.name)) { const it = item(ws, t.name, track); if (it) items.push(it); continue; }
    for (const s of fs.readdirSync(path.join(ws, t.name), { withFileTypes: true })) {
      if (!s.isDirectory() || SKIP.test(s.name)) continue;
      const it = item(ws, path.join(t.name, s.name), track); if (it) items.push(it);
    }
  }
  return items.sort((a, b) => b.at - a.at);
}
// فتح مخرج على اللابتوب: بالمعرّف بس، ومن جوّا «مساحات العمل» بس
function resolveOpen(ws, items, id) {
  const it = items.find(x => x.id === id); if (!it) return null;
  const p = path.resolve(ws, it.rel, it.entry || '');
  return p.startsWith(path.resolve(ws) + path.sep) && fs.existsSync(p) ? p : null;
}
module.exports = { scanOutputs, resolveOpen };
