// ربط جهاز جديد: افتح المنصة على الجوال، بيطلع رمز من 4 أرقام، اكتبه هون.
const fs = require('fs'), path = require('path'), readline = require('readline');
const S = path.join(__dirname, '..', 'secrets');
const cfg = JSON.parse(fs.readFileSync(path.join(S, 'config.json'), 'utf8'));
const API = process.env.MANASSA_API || cfg.api, TOKEN = fs.readFileSync(path.join(S, 'token.txt'), 'utf8').trim();
const api = (action, b) => fetch(API, { method: 'POST', body: JSON.stringify(Object.assign({}, b, { action, token: TOKEN })) }).then(r => r.json());
(async () => {
  const code = process.argv[2] || await new Promise(res => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    api('pairs').then(r => { if (r.ok && r.reqs.length) console.log('طلبات الربط الحالية:\n' + r.reqs.map(q => `  ${q.code}  ←  ${q.device}`).join('\n')); else console.log('ما في طلبات لسا. افتح المنصة على الجوال أول.'); rl.question('\nاكتب الرمز اللي ظاهر على الجوال: ', a => { rl.close(); res(a.trim()); }); }); });
  const r = await api('pair_approve', { code });
  console.log(r.ok ? '\n✓ انربط الجهاز. خلال ثواني بيفتح على الجوال.' : '\n✕ ما زبط: ' + r.error + ' (تأكد من الرمز، وإنه ما مر عليه 15 دقيقة)');
  setTimeout(() => process.exit(0), r.ok ? 2500 : 8000);
})();
