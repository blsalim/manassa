const test = require('node:test'), assert = require('node:assert/strict');
const { coreHandle, CORE_VERSION } = require('../server/core.js');
const { fakeS } = require('./helpers.js');

const MASTER = 'm'.repeat(30);
function setup() {
  const S = fakeS(), call = (action, body, token) => coreHandle(Object.assign({ action, token: token === undefined ? MASTER : token }, body || {}), S);
  assert.equal(call('claim', { newToken: MASTER }).ok, true);
  return { S, call };
}
const DAY = 864e5;

test('ping و claim: التوكن بيتثبّت مرة وحدة بس', () => {
  const S = fakeS(), call = (a, b) => coreHandle(Object.assign({ action: a }, b), S);
  assert.deepEqual([call('ping').ok, call('ping').claimed, call('ping').v], [true, false, CORE_VERSION]);
  assert.equal(call('claim', { newToken: 'قصير' }).error, 'bad_token');
  assert.equal(call('claim', { newToken: MASTER }).ok, true);
  assert.equal(call('claim', { newToken: 'x'.repeat(30) }).error, 'claimed');
  assert.equal(call('ping').claimed, true);
  assert.notEqual(S.props.TOKEN, MASTER, 'التوكن بينحفظ كـ hash مش نص');
});

test('الحماية: بدون توكن أو بتوكن غلط مرفوض', () => {
  const { call } = setup();
  assert.equal(call('sync', {}, '').error, 'unauthorized');
  assert.equal(call('sync', {}, 'غلط').error, 'unauthorized');
  assert.equal(call('agents', {}, null).error, 'unauthorized');
  assert.equal(call('شي غريب').error, 'unknown_action');
});

test('المزامنة: إضافة وسحب بالـ rev', () => {
  const { call } = setup();
  const r1 = call('sync', { sinceRev: 0, changes: [{ col: 'tasks', id: 't1', title: 'أ', updatedAt: 10 }, { col: 'ideas', id: 'i1', updatedAt: 10 }] });
  assert.equal(r1.ok, true); assert.equal(r1.rev, 2); assert.equal(r1.changes.length, 2);
  const r2 = call('sync', { sinceRev: 2, changes: [] });
  assert.equal(r2.changes.length, 0, 'ما في جديد بعد rev 2');
  call('sync', { sinceRev: 2, changes: [{ col: 'tasks', id: 't2', updatedAt: 11 }] });
  const r3 = call('sync', { sinceRev: 2, changes: [] });
  assert.deepEqual(r3.changes.map(c => c.id), ['t2']);
});

test('المزامنة: آخر تعديل بيربح، والقديم ما بيمسح الجديد', () => {
  const { call } = setup();
  call('sync', { changes: [{ col: 'tasks', id: 't1', title: 'جديد', updatedAt: 200 }] });
  const r = call('sync', { sinceRev: 0, changes: [{ col: 'tasks', id: 't1', title: 'قديم', updatedAt: 100 }] });
  assert.equal(r.rev, 1, 'التعديل القديم ما زاد الـ rev');
  assert.equal(r.changes[0].title, 'جديد');
  call('sync', { changes: [{ col: 'tasks', id: 't1', title: 'أحدث', updatedAt: 300 }] });
  assert.equal(call('sync', { sinceRev: 0 }).changes[0].title, 'أحدث');
});

test('المزامنة: بتتجاهل المجموعات الغريبة والعناصر بدون id', () => {
  const { call } = setup();
  const r = call('sync', { changes: [{ col: 'hack', id: 'x', updatedAt: 1 }, { col: 'tasks', updatedAt: 1 }, null, { col: 'tasks', id: '__proto__', updatedAt: 1, evil: 1 }, { col: 'tasks', id: 5, updatedAt: 1 }] });
  assert.equal(r.rev, 0);
  assert.equal(r.changes.length, 0);
  assert.equal({}.evil, undefined);
});

test('المزامنة: الحذف بيوصل كعلامة deleted للأجهزة الثانية', () => {
  const { S, call } = setup();
  call('sync', { changes: [{ col: 'tasks', id: 't1', updatedAt: S.now() - 10 }] });
  call('sync', { changes: [{ col: 'tasks', id: 't1', deleted: true, updatedAt: S.now() }] });
  const r = call('sync', { sinceRev: 1 });
  assert.equal(r.changes.length, 1); assert.equal(r.changes[0].deleted, true);
});

test('الأرشفة: المخلّص والمحذوف بعد 45 يوم بيروح للأرشيف، والشغّال بيضل', () => {
  const { S, call } = setup();
  const old = S.now() - 50 * DAY, recent = S.now() - 5 * DAY;
  call('sync', { changes: [
    { col: 'tasks', id: 'done-old', doneAt: old, updatedAt: old },
    { col: 'tasks', id: 'del-old', deleted: true, updatedAt: old },
    { col: 'ideas', id: 'dis-old', status: 'dismissed', updatedAt: old },
    { col: 'tasks', id: 'done-new', doneAt: recent, updatedAt: recent },
    { col: 'tasks', id: 'open-old', updatedAt: old },
    { col: 'numbers', id: 'n-old', deleted: true, updatedAt: old },
  ] });
  const ids = call('sync', { sinceRev: 0 }).changes.map(c => c.id).sort();
  assert.deepEqual(ids, ['done-new', 'n-old', 'open-old']);
  const arch = S.archives['مهام-2026'].map(x => x.id).sort();
  assert.deepEqual(arch, ['del-old', 'dis-old', 'done-old']);
  assert.ok(call('sync', { sinceRev: 0 }).archivedBefore > 0);
});

test('الأرشفة: الصندوق بيضل آخر 120 رسالة بس', () => {
  const { call } = setup();
  const ch = []; for (let i = 0; i < 130; i++) ch.push({ col: 'inbox', id: 'm' + i, at: i, updatedAt: i + 1 });
  call('sync', { changes: ch });
  const left = call('sync', { sinceRev: 0 }).changes.filter(c => c.col === 'inbox').map(c => c.at);
  assert.equal(left.length, 120);
  assert.equal(Math.min(...left), 10, 'الأقدم انشالوا');
});

test('الربط: طلب، موافقة، والجهاز بياخذ توكن خاص فيه', () => {
  const { S, call } = setup();
  const secret = 's'.repeat(20);
  assert.equal(call('pair_req', { code: '12a4', secret }, '').error, 'bad_pair');
  assert.equal(call('pair_req', { code: '1234', secret: 'قصير' }, '').error, 'bad_pair');
  assert.equal(call('pair_req', { code: '1234', secret, device: 'آيفون' }, '').ok, true);
  assert.equal(call('pair_check', { secret }, '').status, 'pending');
  const p = call('pairs'); assert.deepEqual(p.reqs.map(r => [r.code, r.device]), [['1234', 'آيفون']]);
  assert.equal(JSON.stringify(p).includes(secret), false, 'السر ما بيطلع بقائمة الطلبات');
  assert.equal(call('pair_approve', { code: '9999' }).error, 'no_request');
  assert.equal(call('pair_approve', { code: '1234' }).ok, true);
  const c = call('pair_check', { secret }, '');
  assert.equal(c.status, 'approved'); assert.ok(c.token.length >= 20);
  assert.equal(call('pair_check', { secret }, '').error, 'expired', 'التوكن بينعطى مرة وحدة');
  assert.equal(JSON.stringify(S.read('pairs')).includes(c.token), false, 'ما بضل التوكن نص واضح بالملف');
  // الجهاز بيقدر يزامن ويكلّف، بس مش يعمل شغل العامل
  assert.equal(call('sync', {}, c.token).ok, true);
  assert.equal(call('cmd', { kind: 'run', agent: 'general', text: 'هلا' }, c.token).command.by, 'device');
  assert.equal(call('w_poll', {}, c.token).error, 'worker_only');
  // فصل الجهاز
  const dev = call('pairs').devices[0];
  assert.equal(call('device_remove', { id: dev.id }).ok, true);
  assert.equal(call('sync', {}, c.token).error, 'unauthorized');
});

test('الربط: الطلب بينتهي بعد 15 دقيقة', () => {
  const { S, call } = setup();
  const secret = 'q'.repeat(20);
  call('pair_req', { code: '4321', secret }, '');
  S.tick(16 * 6e4);
  assert.equal(call('pair_approve', { code: '4321' }).error, 'no_request');
  assert.equal(call('pairs').reqs.length, 0);
  assert.equal(call('pair_check', { secret }, '').error, 'expired', 'الجوال لازم يعرف إن الرمز انتهى ويطلب رمز جديد');
});

test('الربط: موافقة بعد ما انتهى الطلب ما بتطلّع توكن', () => {
  const { S, call } = setup();
  const secret = 'w'.repeat(20);
  call('pair_req', { code: '5555', secret }, '');
  call('pair_approve', { code: '5555' });
  S.tick(16 * 6e4);
  assert.equal(call('pair_check', { secret }, '').error, 'expired');
});

test('الربط: حد أقصى 6 طلبات معلّقة', () => {
  const { call } = setup();
  for (let i = 0; i < 6; i++) assert.equal(call('pair_req', { code: '100' + i, secret: 'z'.repeat(17) + i }, '').ok, true);
  assert.equal(call('pair_req', { code: '2000', secret: 'y'.repeat(20) }, '').error, 'busy');
});

test('الأوامر: نوع غلط مرفوض، والعامل بياخذ كل أمر مرة وحدة', () => {
  const { call } = setup();
  assert.equal(call('cmd', { kind: 'rm -rf' }).error, 'bad_kind');
  const c = call('cmd', { kind: 'run', agent: 'creative', text: 'ف'.repeat(5000) }).command;
  assert.equal(c.status, 'queued'); assert.equal(c.text.length, 4000); assert.equal(c.by, 'master');
  const p1 = call('w_poll', { info: { v: 1 } });
  assert.deepEqual(p1.commands.map(x => x.id), [c.id]);
  assert.equal(call('w_poll').commands.length, 0, 'ما بيتكرر');
  const a = call('agents');
  assert.ok(a.worker && a.worker.at, 'النبضة انحفظت');
  assert.equal(a.commands[0].status, 'taken');
  call('w_update', { doneCmds: [c.id] });
  assert.equal(call('agents').commands[0].status, 'done');
});

test('الأوامر: الطابور ما بيكبر لأكثر من 80', () => {
  const { call } = setup();
  for (let i = 0; i < 90; i++) call('cmd', { kind: 'test_push' });
  assert.equal(call('w_poll').commands.length, 80);
});

test('تحديثات التشغيل: السجل بيتجمّع، وبعد 40 تشغيل القديم بيتأرشف', () => {
  const { S, call } = setup();
  call('w_update', { runs: [{ id: 'r1', state: 'working', appendLog: [{ s: 'أ' }] }] });
  call('w_update', { runs: [{ id: 'r1', state: 'done', appendLog: [{ s: 'ب' }] }], agents: { general: { name: 'عام' } } });
  const r = call('run', { runId: 'r1' }).run;
  assert.equal(r.state, 'done'); assert.deepEqual(r.log.map(x => x.s), ['أ', 'ب']);
  assert.equal(call('run', { runId: 'مش موجود' }).error, 'not_found');
  for (let i = 2; i <= 45; i++) call('w_update', { runs: [{ id: 'r' + i, state: 'done' }] });
  const a = call('agents');
  assert.equal(a.runs.length, 40); assert.equal(a.agents.general.name, 'عام');
  const arch = Object.values(S.archives).flat();
  assert.equal(arch.length, 5); assert.equal(arch[0].id, 'r1');
});

test('التحديثات: صفحة الموظف بتاخذ آخر 25 سطر بس', () => {
  const { call } = setup();
  const log = []; for (let i = 0; i < 60; i++) log.push({ s: String(i) });
  call('w_update', { runs: [{ id: 'r1', appendLog: log }] });
  assert.equal(call('agents').runs[0].log.length, 25);
  assert.equal(call('run', { runId: 'r1' }).run.log.length, 60);
});

test('الرفع: الاسم بينظّف والحجم إله حد', () => {
  const { call } = setup();
  assert.equal(call('upload', { name: 'x.png' }).error, 'bad_file');
  assert.equal(call('upload', { name: 'x.png', b64: 'a'.repeat(12e6 + 1) }).error, 'too_big');
  assert.equal(call('upload', { name: '../../a:b?.png', b64: 'aGk=' }).file.name, '.._.._a_b_.png');
});

test('صحة النظام: النسخة والدرايف والنبضة', () => {
  const { call } = setup();
  call('w_poll', { info: { claude: { loggedIn: true } } });
  const h = call('health');
  assert.equal(h.v, CORE_VERSION); assert.deepEqual(h.drive, { bytes: 10, files: 1 });
  assert.equal(h.worker.info.claude.loggedIn, true);
});
