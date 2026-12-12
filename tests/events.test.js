const test = require('node:test'), assert = require('node:assert/strict');
const { describe: say, handleEvent, finishRun } = require('../worker/events.js');

const mk = () => ({ run: { id: 'r1' }, pend: [], dirty: false });
const asst = (...content) => ({ type: 'assistant', message: { content } });
const tool = (name, input) => ({ type: 'tool_use', name, input });

test('ترجمة الأدوات لعربي', () => {
  assert.deepEqual(say('Read', { file_path: 'C:\\a\\تقرير.md' }), ['read', 'عم يقرأ «تقرير.md»']);
  assert.deepEqual(say('Write', { file_path: '/x/y/بوست.txt' }), ['write', 'كتب «بوست.txt»']);
  assert.deepEqual(say('MultiEdit', { file_path: 'a.js' }), ['write', 'عدّل «a.js»']);
  assert.deepEqual(say('Grep', {}), ['read', 'عم يدوّر بالملفات']);
  assert.deepEqual(say('Bash', { description: 'يجمع الأرقام', command: 'node x' }), ['build', 'شغّل أمر: يجمع الأرقام']);
  assert.equal(say('PowerShell', { command: 'x'.repeat(100) })[1].length, 'شغّل أمر: '.length + 70);
  assert.deepEqual(say('WebSearch', { query: 'رمضان' }), ['web', 'عم يبحث: رمضان']);
  assert.deepEqual(say('WebFetch', {}), ['web', 'عم يقرأ صفحة من النت']);
  assert.deepEqual(say('Task', { description: 'بحث' }), ['build', 'كلّف مساعد: بحث']);
  assert.deepEqual(say('mcp__x__y'), ['build', 'خطوة: mcp__x__y']);
  assert.deepEqual(say('Read'), ['read', 'عم يقرأ «»'], 'بدون مدخلات ما بيوقع');
});

test('أول نبضة: رقم الجلسة', () => {
  const R = mk(); handleEvent(R, { type: 'system', subtype: 'init', session_id: 's-1' });
  assert.equal(R.run.sessionId, 's-1'); assert.equal(R.dirty, true); assert.equal(R.pend.length, 0);
});

test('كلام الموظف: أول سطر بدون رموز ماركداون', () => {
  const R = mk(); handleEvent(R, asst({ type: 'text', text: '\n\n## **بلّشت** بالتقرير\nتفاصيل' }));
  assert.equal(R.run.now, 'بلّشت بالتقرير');
  assert.equal(R.pend[0].k, 'say');
});

test('كلام فاضي أو كود أو بدون نص ما بيطلع بالسجل', () => {
  const R = mk();
  handleEvent(R, asst({ type: 'text', text: '   ' }, { type: 'text', text: '```js\nx\n```' }, { type: 'text' }));
  assert.equal(R.pend.length, 0);
});

test('أداة: السطر والحالة والملفات الناتجة', () => {
  const R = mk();
  handleEvent(R, asst(tool('Write', { file_path: 'C:\\ws\\out\\خطة.md' }), tool('Write', { file_path: 'C:\\ws\\out\\خطة.md' }), tool('Read', { file_path: 'a.txt' })));
  assert.deepEqual(R.pend.map(e => [e.k, e.s]), [['write', 'كتب «خطة.md»'], ['write', 'كتب «خطة.md»'], ['read', 'عم يقرأ «a.txt»']]);
  assert.equal(R.run.now, 'عم يقرأ «a.txt»');
  assert.deepEqual(R.run.outputs, [{ path: 'C:\\ws\\out\\خطة.md', label: 'خطة.md' }], 'نفس الملف مرة وحدة');
});

test('خطة الشغل: الخطوة الحالية والعدّاد', () => {
  const R = mk();
  handleEvent(R, asst(tool('TodoWrite', { todos: [
    { content: 'اجمع', status: 'completed' }, { content: 'حلّل', activeForm: 'عم يحلّل', status: 'in_progress' }, { content: 'اكتب', status: 'pending' }] })));
  assert.equal(R.run.stepIndex, 1); assert.equal(R.run.stepTotal, 3); assert.equal(R.run.now, 'عم يحلّل');
  assert.deepEqual([R.pend[0].k, R.pend[0].s], ['check', 'الخطة: 1 من 3 · عم يحلّل']);
});

test('خطأ أداة: تنبيه وحدة كل 15 ثانية بس', () => {
  const R = mk(), bad = { type: 'user', message: { content: [{ type: 'tool_result', is_error: true }] } };
  handleEvent(R, bad); handleEvent(R, bad);
  assert.equal(R.pend.length, 1); assert.equal(R.pend[0].k, 'warn');
  handleEvent(R, { type: 'user', message: { content: [{ type: 'tool_result' }] } });
  assert.equal(R.pend.length, 1);
});

test('السطر بالسجل ما بيزيد عن 240 حرف', () => {
  const R = mk(); handleEvent(R, asst(tool('WebSearch', { query: 'ك'.repeat(500) })));
  assert.equal(R.pend[0].s.length, 240);
});

test('النتيجة: خلّص', () => {
  const R = mk(); R.result = { result: 'جهّزت التقرير\n```json\n{"a":1}\n```' };
  finishRun(R, 0, '');
  assert.equal(R.run.state, 'done'); assert.equal(R.run.result, 'جهّزت التقرير'); assert.equal(R.pend.at(-1).k, 'done');
});

test('النتيجة: ناطر موافقة', () => {
  const R = mk(); R.result = { result: 'جاهز للنشر [[موافقة: انشر البوست على انستغرام]]' };
  finishRun(R, 0, '');
  assert.equal(R.run.state, 'waiting_approval');
  assert.equal(R.run.blockReason, 'ناطر موافقتك: انشر البوست على انستغرام');
  assert.equal(R.run.result, 'جاهز للنشر');
});

test('النتيجة: مش مسجّل دخول بيترجم لحل واضح', () => {
  const R = mk(); R.result = { is_error: true, result: 'Not logged in · Please run /login' };
  finishRun(R, 1, '');
  assert.equal(R.run.state, 'failed'); assert.match(R.run.error, /تسجيل دخول الطاقم/);
});

test('النتيجة: فشل بدون نص بياخذ آخر سطر من الأخطاء أو رمز الخروج', () => {
  const R = mk(); finishRun(R, 2, 'سطر1\nENOENT: claude مش موجود\n');
  assert.equal(R.run.error, 'ENOENT: claude مش موجود');
  const R2 = mk(); finishRun(R2, 3, '');
  assert.equal(R2.run.error, 'رمز 3');
});

test('النتيجة: لما يطوّل ساعة ويتوقف، السبب بيكون واضح', () => {
  const R = mk(); R.killedFor = 'timeout'; finishRun(R, 1, 'killed');
  assert.equal(R.run.state, 'failed'); assert.match(R.run.error, /ساعة/);
});
