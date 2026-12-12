// بيفتح Claude Code بنافذة عادية عشان تسجّل دخول مرة وحدة (اكتب /login، وكمّل بالمتصفح، وبعدين /exit).
const { spawnSync } = require('child_process'), fs = require('fs'), path = require('path');
const base = path.join(process.env.LOCALAPPDATA || '', 'Claude-Data'), found = [];
try { for (const a of fs.readdirSync(base)) { const cc = path.join(base, a, 'claude-code'); if (!fs.existsSync(cc)) continue;
  for (const v of fs.readdirSync(cc)) for (const h of fs.readdirSync(path.join(cc, v))) { const e = path.join(cc, v, h, 'claude.exe'); if (fs.existsSync(e)) found.push(e); } } } catch (e) {}
found.sort((x, y) => fs.statSync(y).mtimeMs - fs.statSync(x).mtimeMs);
if (!found[0]) { console.log('ما لقيت Claude Code على الجهاز.'); process.exit(1); }
console.log('بيفتح Claude هلأ. اكتب:  /login  واضغط Enter، وكمّل تسجيل الدخول بالمتصفح.\nلما يخلص اكتب  /exit\n');
const ws = path.join(__dirname, '..', 'مساحات العمل', 'عام'); fs.mkdirSync(ws, { recursive: true });
spawnSync(found[0], [], { stdio: 'inherit', cwd: ws });
