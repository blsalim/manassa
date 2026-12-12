// ترجمة أحداث Claude Code (stream-json) لسطور عربية بسيطة بسجل الموظف، ونتيجة التشغيل.
// منفصلة عن worker.js عشان تنفحص بالاختبارات بدون ما يشتغل العامل.
'use strict';
const path = require('path');
const base = p => path.basename(String(p || ''));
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
      if (b.type === 'text' && String(b.text || '').trim()) {
        const first = String(b.text).trim().split('\n').find(l => l.trim()) || '';
        if (!/^\s*```/.test(first)) { run.now = first.replace(/[#*`>]/g, '').trim().slice(0, 140); ev(R, 'say', run.now); }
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


// بعد ما يسكّر Claude: فشل؟ ناطر موافقة؟ ولا خلّص؟
function finishRun(R, code, errTxt) {
  const run = R.run, res = R.result || {}, text = String(res.result || '').trim();
  if (R.killedFor === 'timeout') {
    run.state = 'failed'; run.error = 'طوّل أكثر من ساعة فوقّفته. قسّم الطلب لأجزاء أصغر وجرّب مرة ثانية.';
    run.now = 'ما زبط'; ev(R, 'warn', 'فشل: ' + run.error);
    return run;
  }
  if (res.is_error || (code !== 0 && !text)) {
    run.state = 'failed';
    run.error = (text || String(errTxt || '').split('\n').filter(Boolean).slice(-1)[0] || ('رمز ' + code)).slice(0, 300);
    if (/not logged in|\/login/i.test(run.error)) run.error = 'Claude على اللابتوب مش مسجّل دخول. افتح ملف «تسجيل دخول الطاقم» على اللابتوب مرة وحدة.';
    run.now = 'ما زبط'; ev(R, 'warn', 'فشل: ' + run.error);
    return run;
  }
  const m = text.match(/\[\[\s*موافقة\s*:\s*([^\]]+)\]\]/);
  run.result = text.replace(/```json[\s\S]*?```/g, '').replace(/\[\[[^\]]*\]\]/g, '').trim().slice(0, 6000);
  if (m) { run.state = 'waiting_approval'; run.blockReason = 'ناطر موافقتك: ' + m[1].trim(); run.now = run.blockReason; ev(R, 'ask', run.blockReason); }
  else { run.state = 'done'; run.now = 'خلّص ✓'; ev(R, 'done', 'خلّص'); }
  return run;
}

module.exports = { base, ev, describe, handleEvent, finishRun };
