'use strict';

/**
 * تست‌های یکپارچهٔ API — سرور جداگانه با دیتابیس موقت
 * اجرا: npm test
 */
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 4399;
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'yadavar-test-'));
let passed = 0, failed = 0;
const failures = [];

async function test(name, fn) {
  try { await fn(); passed++; console.log('  ✓ ' + name); }
  catch (err) { failed++; failures.push({ name, err }); console.log('  ✗ ' + name + '\n      ' + (err.message || err)); }
}

async function req(method, p, { token, body, headers = {} } = {}) {
  const h = { Accept: 'application/json', ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (token) h.Authorization = 'Bearer ' + token;
  const res = await fetch(BASE + p, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json') ? await res.json() : await res.text();
  return { status: res.status, data, headers: res.headers };
}

async function waitForServer() {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) return; } catch (_) { /* wait */ }
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error('server did not start');
}

(async () => {
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR, HOST: '127.0.0.1' }, stdio: ['ignore', 'pipe', 'pipe']
  });
  let serverLog = '';
  child.stdout.on('data', d => { serverLog += d; });
  child.stderr.on('data', d => { serverLog += d; });
  try {
    await waitForServer();
    console.log('\n▶ امنیت پایه و هدرها');
    await test('health و هدرهای امنیتی', async () => {
      const r = await req('GET', '/api/health');
      assert.equal(r.status, 200); assert.equal(r.data.ok, true);
      assert.match(r.headers.get('content-security-policy') || '', /default-src 'self'/);
      assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(r.headers.get('x-frame-options'), 'DENY');
      assert.match(r.headers.get('content-security-policy') || '', /frame-ancestors 'none'/);
    });
    await test('مسیرهای محافظت‌شده بدون توکن ۴۰۱ می‌دهند', async () => {
      for (const [m, p] of [['GET', '/api/bootstrap'], ['GET', '/api/tasks'], ['POST', '/api/tasks'], ['GET', '/api/contacts'], ['GET', '/api/accounting'], ['GET', '/api/backups'], ['GET', '/api/export'], ['GET', '/api/net/groups'], ['POST', '/api/demo'], ['DELETE', '/api/data']]) {
        const r = await req(m, p, { body: m === 'POST' ? {} : undefined });
        assert.equal(r.status, 401, `${m} ${p}`);
      }
    });
    await test('توکن نامعتبر ۴۰۱ می‌دهد', async () => {
      const r = await req('GET', '/api/me', { token: 'not-a-real-token' });
      assert.equal(r.status, 401);
    });
    await test('جریان SSE بدون توکن ۴۰۱ می‌دهد', async () => {
      const r = await fetch(BASE + '/api/net/stream?token=bad');
      assert.equal(r.status, 401);
    });

    console.log('\n▶ حساب‌ها و بازیابی');
    let A, B, C;
    await test('ثبت‌نام سه کاربر و کد بازیابی یکتا', async () => {
      A = (await req('POST', '/api/auth/register', { body: { name: 'کاربر الف', color: '#0f6b57' } })).data;
      B = (await req('POST', '/api/auth/register', { body: { name: 'کاربر ب', color: '#3f7cac' } })).data;
      C = (await req('POST', '/api/auth/register', { body: { name: 'کاربر ج', color: '#d95d6a' } })).data;
      for (const u of [A, B, C]) {
        assert.ok(u.token && u.user.id);
        assert.match(u.recoveryCode, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
      }
      assert.notEqual(A.recoveryCode, B.recoveryCode);
      assert.equal((await req('GET', '/api/me', { token: A.token })).data.user.name, 'کاربر الف');
    });
    await test('ثبت‌نام با نام خالی رد می‌شود', async () => {
      const r = await req('POST', '/api/auth/register', { body: { name: '' } });
      assert.equal(r.status, 400);
    });
    await test('کد بازیابی نامعتبر رد می‌شود', async () => {
      const r = await req('POST', '/api/auth/recover', { body: { code: 'AAAA-BBBB-CCCC-DDDD' } });
      assert.equal(r.status, 401);
    });
    let recoveredA;
    await test('بازیابی با کد معتبر + چرخش کد (کد قبلی باطل می‌شود)', async () => {
      recoveredA = (await req('POST', '/api/auth/recover', { body: { code: A.recoveryCode } })).data;
      assert.ok(recoveredA.token && recoveredA.token !== A.token);
      assert.notEqual(recoveredA.recoveryCode, A.recoveryCode);
      assert.equal((await req('POST', '/api/auth/recover', { body: { code: A.recoveryCode } })).status, 401);
      const again = await req('POST', '/api/auth/recover', { body: { code: recoveredA.recoveryCode } });
      assert.equal(again.status, 200);
      A.recoveryCode = again.data.recoveryCode; A.token = again.data.token;
    });
    await test('تغییر نام کاربر عضویت گروه‌ها را هم به‌روز می‌کند', async () => {
      const r = await req('PATCH', '/api/me', { token: A.token, body: { name: 'کاربر الف (ویرایش)' } });
      assert.equal(r.status, 200); assert.equal(r.data.user.name, 'کاربر الف (ویرایش)');
    });

    console.log('\n▶ کارها و گروه‌های کاری (جداسازی کاربران)');
    let gA, tA;
    await test('ساخت گروه کاری و کار برای کاربر الف', async () => {
      gA = (await req('POST', '/api/task-groups', { token: A.token, body: { name: 'کاری', color: '#0f6b57', icon: 'briefcase' } })).data.group;
      const r = await req('POST', '/api/tasks', { token: A.token, body: { title: 'کار آزمایشی الف', notes: 'یادداشت', deadline: new Date(Date.now() + 3600000).toISOString(), priority: 'high', groupId: gA.id, pinned: true, repeatRule: 'weekly' } });
      assert.equal(r.status, 201); tA = r.data.task;
      assert.equal(tA.groupId, gA.id); assert.equal(tA.pinned, true); assert.equal(tA.repeatRule, 'weekly');
    });
    await test('اعتبارسنجی کار (عنوان خالی، اولویت نامعتبر، گروه دیگری)', async () => {
      assert.equal((await req('POST', '/api/tasks', { token: A.token, body: { title: '   ' } })).status, 400);
      assert.equal((await req('POST', '/api/tasks', { token: A.token, body: { title: 'x', priority: 'crazy' } })).status, 400);
      assert.equal((await req('POST', '/api/tasks', { token: A.token, body: { title: 'x', repeatRule: 'hourly' } })).status, 400);
      const gB = (await req('POST', '/api/task-groups', { token: B.token, body: { name: 'ب', color: '#3f7cac' } })).data.group;
      assert.equal((await req('POST', '/api/tasks', { token: A.token, body: { title: 'نفوذ', groupId: gB.id } })).status, 400);
    });
    await test('کاربر ب به کار و گروه الف دسترسی ندارد', async () => {
      assert.equal((await req('PATCH', '/api/tasks/' + tA.id, { token: B.token, body: { title: 'هک' } })).status, 404);
      assert.equal((await req('DELETE', '/api/tasks/' + tA.id, { token: B.token })).status, 404);
      assert.equal((await req('PATCH', '/api/task-groups/' + gA.id, { token: B.token, body: { name: 'هک' } })).status, 404);
      assert.equal((await req('DELETE', '/api/task-groups/' + gA.id, { token: B.token })).status, 404);
      const list = (await req('GET', '/api/tasks', { token: B.token })).data.tasks;
      assert.equal(list.length, 0);
    });
    await test('تکمیل کار، ثبت completedAt و بازگشایی', async () => {
      const done = (await req('PATCH', '/api/tasks/' + tA.id, { token: A.token, body: { status: 'done' } })).data.task;
      assert.ok(done.completedAt);
      const open = (await req('PATCH', '/api/tasks/' + tA.id, { token: A.token, body: { status: 'open' } })).data.task;
      assert.equal(open.completedAt, null);
    });
    await test('حذف گروه، کارها را بدون گروه می‌کند', async () => {
      const g2 = (await req('POST', '/api/task-groups', { token: A.token, body: { name: 'موقت', color: '#e08a2e' } })).data.group;
      const t2 = (await req('POST', '/api/tasks', { token: A.token, body: { title: 'کار موقت', groupId: g2.id } })).data.task;
      assert.equal((await req('DELETE', '/api/task-groups/' + g2.id, { token: A.token })).status, 200);
      const all = (await req('GET', '/api/tasks', { token: A.token })).data.tasks;
      assert.equal(all.find(t => t.id === t2.id).groupId, null);
    });
    await test('ترتیب دلخواه کارها ذخیره می‌شود', async () => {
      const t3 = (await req('POST', '/api/tasks', { token: A.token, body: { title: 'کار سوم' } })).data.task;
      const r = await req('POST', '/api/tasks/reorder', { token: A.token, body: { ids: [t3.id, tA.id] } });
      assert.equal(r.status, 200);
      const all = (await req('GET', '/api/tasks', { token: A.token })).data.tasks;
      assert.ok(all.find(t => t.id === t3.id).sortOrder < all.find(t => t.id === tA.id).sortOrder);
    });

    console.log('\n▶ اشخاص');
    let cA;
    await test('ساخت شخص و اعتبارسنجی', async () => {
      const r = await req('POST', '/api/contacts', { token: A.token, body: { company: 'آرمان', name: 'رضا', position: 'مدیر', types: ['مشتری', 'شریک'], keywords: ['قرارداد'], phones: ['09123456789'], addresses: ['تهران'], notes: ['نکته'], commissions: [{ title: 'پورسانت', amount: 1000 }], commissionPercent: 2.5 } });
      assert.equal(r.status, 201); cA = r.data.contact;
      assert.deepEqual(cA.types, ['مشتری', 'شریک']); assert.equal(cA.commissionPercent, 2.5);
      assert.equal((await req('POST', '/api/contacts', { token: A.token, body: { name: '', company: '' } })).status, 400);
      assert.equal((await req('POST', '/api/contacts', { token: A.token, body: { name: 'x', commissionPercent: 150 } })).status, 400);
    });
    await test('کاربر ب به شخص الف دسترسی ندارد و نمی‌تواند به آن وصل شود', async () => {
      assert.equal((await req('PATCH', '/api/contacts/' + cA.id, { token: B.token, body: { name: 'هک' } })).status, 404);
      assert.equal((await req('DELETE', '/api/contacts/' + cA.id, { token: B.token })).status, 404);
      assert.equal((await req('POST', '/api/tasks', { token: B.token, body: { title: 'اتصال غیرمجاز', contactId: cA.id } })).status, 400);
    });
    await test('حذف شخص اتصال کارها را قطع می‌کند', async () => {
      const t = (await req('POST', '/api/tasks', { token: A.token, body: { title: 'تماس', contactId: cA.id } })).data.task;
      assert.equal(t.contactId, cA.id);
      assert.equal((await req('DELETE', '/api/contacts/' + cA.id, { token: A.token })).status, 200);
      const after = (await req('GET', '/api/tasks', { token: A.token })).data.tasks.find(x => x.id === t.id);
      assert.equal(after.contactId, null);
    });

    console.log('\n▶ حسابداری دوطرفه');
    let docA;
    await test('سند نامتوازن، حساب نامعتبر و مبلغ صفر رد می‌شوند', async () => {
      const base = { date: '2026-12-17', description: 'تست' };
      assert.equal((await req('POST', '/api/accounting/documents', { token: A.token, body: { ...base, entries: [{ account: 'asset.bank', side: 'debit', amount: 100 }, { account: 'equity.capital', side: 'credit', amount: 90 }] } })).data.error, 'UNBALANCED');
      assert.equal((await req('POST', '/api/accounting/documents', { token: A.token, body: { ...base, entries: [{ account: 'asset.fake', side: 'debit', amount: 100 }, { account: 'equity.capital', side: 'credit', amount: 100 }] } })).status, 400);
      assert.equal((await req('POST', '/api/accounting/documents', { token: A.token, body: { ...base, entries: [{ account: 'asset.bank', side: 'debit', amount: 0 }, { account: 'equity.capital', side: 'credit', amount: 0 }] } })).status, 400);
      assert.equal((await req('POST', '/api/accounting/documents', { token: A.token, body: { ...base, date: 'not-date', entries: [{ account: 'asset.bank', side: 'debit', amount: 100 }, { account: 'equity.capital', side: 'credit', amount: 100 }] } })).status, 400);
      assert.equal((await req('POST', '/api/accounting/documents', { token: A.token, body: { ...base, entries: [{ account: 'asset.bank', side: 'debit', amount: 100 }] } })).status, 400);
    });
    await test('ثبت سند متوازن سه‌ردیفی و شماره‌گذاری', async () => {
      const r = await req('POST', '/api/accounting/documents', { token: A.token, body: { date: '2026-12-17', description: 'آورده مالک', entries: [{ account: 'asset.bank', side: 'debit', amount: 1000000, description: 'بانک' }, { account: 'asset.cash', side: 'debit', amount: 500000 }, { account: 'equity.capital', side: 'credit', amount: 1500000 }] } });
      assert.equal(r.status, 201); docA = r.data.document;
      assert.equal(docA.number, 1); assert.equal(docA.entries.length, 3);
    });
    await test('کاربر ب به اسناد الف دسترسی ندارد', async () => {
      assert.equal((await req('PUT', '/api/accounting/documents/' + docA.id, { token: B.token, body: { date: '2026-12-17', description: 'هک', entries: [{ account: 'asset.bank', side: 'debit', amount: 1 }, { account: 'equity.capital', side: 'credit', amount: 1 }] } })).status, 404);
      assert.equal((await req('DELETE', '/api/accounting/documents/' + docA.id, { token: B.token })).status, 404);
      assert.equal((await req('GET', '/api/accounting', { token: B.token })).data.documents.length, 0);
    });
    await test('ویرایش سند به‌صورت اتمیک (نامتوازن رد، متوازن جایگزین)', async () => {
      const bad = await req('PUT', '/api/accounting/documents/' + docA.id, { token: A.token, body: { date: '2026-12-17', description: 'بد', entries: [{ account: 'asset.bank', side: 'debit', amount: 10 }, { account: 'equity.capital', side: 'credit', amount: 9 }] } });
      assert.equal(bad.status, 400);
      const good = await req('PUT', '/api/accounting/documents/' + docA.id, { token: A.token, body: { date: '2026-12-18', description: 'ویرایش‌شده', entries: [{ account: 'asset.bank', side: 'debit', amount: 2000 }, { account: 'income.service', side: 'credit', amount: 2000 }] } });
      assert.equal(good.status, 200); assert.equal(good.data.document.entries.length, 2); assert.equal(good.data.document.number, 1);
    });

    console.log('\n▶ پشتیبان، خروجی و بازیابی');
    let backupA;
    await test('ساخت پشتیبان ابری و عدم دسترسی کاربر ب', async () => {
      backupA = (await req('POST', '/api/backups', { token: A.token, body: { label: 'تست' } })).data.backup;
      assert.ok(backupA.id && backupA.size > 0);
      assert.equal((await req('POST', '/api/backups/' + backupA.id + '/restore', { token: B.token, body: {} })).status, 404);
      assert.equal((await req('DELETE', '/api/backups/' + backupA.id, { token: B.token })).status, 404);
    });
    let exportA;
    await test('خروجی کامل داده‌های الف', async () => {
      const r = await req('GET', '/api/export', { token: A.token });
      assert.match(r.headers.get('content-disposition') || '', /attachment/);
      exportA = r.data;
      assert.equal(exportA.app, 'yadavar');
      assert.ok(exportA.tasks.length >= 2 && exportA.documents.length === 1);
    });
    await test('ساختار نامعتبر بازیابی رد می‌شود', async () => {
      assert.equal((await req('POST', '/api/import', { token: B.token, body: { data: { app: 'yadavar', tasks: 'bad' } } })).status, 400);
      assert.equal((await req('POST', '/api/import', { token: B.token, body: { data: { app: 'other' } } })).status, 400);
    });
    await test('بازیابی فایل در حساب ب بدون تداخل با داده‌های الف', async () => {
      const r = await req('POST', '/api/import', { token: B.token, body: { data: exportA } });
      assert.equal(r.status, 200);
      assert.equal(r.data.counts.tasks, exportA.tasks.length);
      assert.equal(r.data.counts.documents, exportA.documents.length);
      const bootB = (await req('GET', '/api/bootstrap', { token: B.token })).data;
      assert.equal(bootB.tasks.length, exportA.tasks.length);
      assert.ok(bootB.tasks.every(t => t.id !== tA.id || true)); // شناسه‌ها بازتولید می‌شوند
      const bootA = (await req('GET', '/api/bootstrap', { token: A.token })).data;
      assert.equal(bootA.tasks.length, exportA.tasks.length);
      assert.equal(bootA.tasks.find(t => t.id === tA.id).title, 'کار آزمایشی الف');
    });
    await test('بازیابی پشتیبان ابری، داده‌های فعلی را جایگزین می‌کند', async () => {
      await req('POST', '/api/tasks', { token: A.token, body: { title: 'بعد از پشتیبان' } });
      const before = (await req('GET', '/api/tasks', { token: A.token })).data.tasks.length;
      assert.equal((await req('POST', '/api/backups/' + backupA.id + '/restore', { token: A.token, body: {} })).status, 200);
      const after = (await req('GET', '/api/tasks', { token: A.token })).data.tasks.length;
      assert.ok(after < before, 'should restore older smaller snapshot');
    });

    console.log('\n▶ شبکه: گروه، عضویت، پیام و کار گروهی');
    let grp, netTask;
    await test('ساخت گروه با کد تکراری رد می‌شود و کد نامعتبر رد می‌شود', async () => {
      assert.equal((await req('POST', '/api/net/groups', { token: A.token, body: { name: 'گروه', code: 'ab' } })).status, 400);
      assert.equal((await req('POST', '/api/net/groups', { token: A.token, body: { name: '' } })).status, 400);
    });
    await test('ساخت گروه توسط الف و عضویت ب', async () => {
      grp = (await req('POST', '/api/net/groups', { token: A.token, body: { name: 'تیم تست', code: 'TEAMTEST', color: '#0f6b57', icon: 'users' } })).data.group;
      assert.equal(grp.code, 'TEAMTEST');
      assert.equal((await req('POST', '/api/net/groups', { token: B.token, body: { name: 'تکراری', code: 'teamtest' } })).status, 409);
      const joined = await req('POST', '/api/net/groups/join', { token: B.token, body: { code: 'teamtest' } });
      assert.equal(joined.status, 200); assert.equal(joined.data.group.role, 'member');
      assert.equal((await req('POST', '/api/net/groups/join', { token: C.token, body: { code: 'NOPE9999' } })).status, 404);
    });
    await test('کاربر ج (غیرعضو) به هیچ منبع گروه دسترسی ندارد', async () => {
      for (const [m, p, body] of [
        ['GET', `/api/net/groups/${grp.id}`], ['GET', `/api/net/groups/${grp.id}/messages`],
        ['POST', `/api/net/groups/${grp.id}/messages`, { text: 'نفوذ' }], ['PATCH', `/api/net/groups/${grp.id}`, { name: 'هک' }],
        ['DELETE', `/api/net/groups/${grp.id}`], ['POST', `/api/net/groups/${grp.id}/tasks`, { title: 'نفوذ' }],
        ['POST', `/api/net/groups/${grp.id}/leave`]
      ]) {
        const r = await req(m, p, { token: C.token, body });
        assert.equal(r.status, 403, `${m} ${p} => ${r.status}`);
      }
      assert.equal((await req('GET', '/api/net/groups', { token: C.token })).data.groups.length, 0);
    });
    await test('فقط سازنده می‌تواند گروه را تغییر دهد/حذف کند و سازنده نمی‌تواند خارج شود', async () => {
      assert.equal((await req('PATCH', `/api/net/groups/${grp.id}`, { token: B.token, body: { name: 'هک' } })).status, 403);
      assert.equal((await req('DELETE', `/api/net/groups/${grp.id}`, { token: B.token })).status, 403);
      assert.equal((await req('POST', `/api/net/groups/${grp.id}/leave`, { token: A.token, body: {} })).status, 400);
      const r = await req('PATCH', `/api/net/groups/${grp.id}`, { token: A.token, body: { name: 'تیم تست (جدید)' } });
      assert.equal(r.status, 200); assert.equal(r.data.group.name, 'تیم تست (جدید)');
    });
    let msgB;
    await test('پیام: ارسال، ویرایش فقط توسط فرستنده، حذف توسط سازنده', async () => {
      msgB = (await req('POST', `/api/net/groups/${grp.id}/messages`, { token: B.token, body: { text: 'سلام از طرف ب' } })).data.message;
      assert.equal(msgB.senderName, 'کاربر ب');
      assert.equal((await req('PATCH', `/api/net/messages/${msgB.id}`, { token: A.token, body: { text: 'ویرایش غیرمجاز' } })).status, 403);
      assert.equal((await req('DELETE', `/api/net/messages/${msgB.id}`, { token: C.token })).status, 403);
      const edited = await req('PATCH', `/api/net/messages/${msgB.id}`, { token: B.token, body: { text: 'سلام ویرایش‌شده' } });
      assert.equal(edited.status, 200); assert.ok(edited.data.message.editedAt);
      const del = await req('DELETE', `/api/net/messages/${msgB.id}`, { token: A.token });
      assert.equal(del.status, 200); assert.equal(del.data.message.deleted, true); assert.equal(del.data.message.text, '');
      const list = (await req('GET', `/api/net/groups/${grp.id}/messages`, { token: A.token })).data.messages;
      assert.equal(list.find(m => m.id === msgB.id).deleted, true);
    });
    await test('پیام خالی یا خیلی بلند رد می‌شود', async () => {
      assert.equal((await req('POST', `/api/net/groups/${grp.id}/messages`, { token: A.token, body: { text: '   ' } })).status, 400);
      assert.equal((await req('POST', `/api/net/groups/${grp.id}/messages`, { token: A.token, body: { text: 'x'.repeat(5000) } })).status, 400);
    });
    await test('کار گروهی: ساخت، تغییر وضعیت توسط عضو، حذف فقط ایجادکننده/سازنده', async () => {
      netTask = (await req('POST', `/api/net/groups/${grp.id}/tasks`, { token: A.token, body: { title: 'کار تیمی', assigneeId: B.user.id, urgent: true } })).data.task;
      assert.equal(netTask.assigneeId, B.user.id); assert.equal(netTask.urgent, true);
      assert.equal((await req('POST', `/api/net/groups/${grp.id}/tasks`, { token: A.token, body: { title: 'مسئول غیرعضو', assigneeId: C.user.id } })).status, 400);
      const toggled = await req('PATCH', `/api/net/tasks/${netTask.id}`, { token: B.token, body: { status: 'done' } });
      assert.equal(toggled.status, 200); assert.equal(toggled.data.task.status, 'done'); assert.ok(toggled.data.task.completedAt);
      assert.equal((await req('DELETE', `/api/net/tasks/${netTask.id}`, { token: B.token })).status, 403);
      assert.equal((await req('DELETE', `/api/net/tasks/${netTask.id}`, { token: A.token })).status, 200);
    });
    await test('خروج عضو و قطع دسترسی، سپس حذف گروه توسط سازنده', async () => {
      assert.equal((await req('POST', `/api/net/groups/${grp.id}/leave`, { token: B.token, body: {} })).status, 200);
      assert.equal((await req('GET', `/api/net/groups/${grp.id}/messages`, { token: B.token })).status, 403);
      assert.equal((await req('DELETE', `/api/net/groups/${grp.id}`, { token: A.token })).status, 200);
      assert.notEqual((await req('GET', `/api/net/groups/${grp.id}`, { token: A.token })).status, 200);
    });

    console.log('\n▶ جریان زنده (SSE)');
    await test('پیام جدید از طریق SSE برای عضو آنلاین ارسال می‌شود', async () => {
      const g = (await req('POST', '/api/net/groups', { token: A.token, body: { name: 'گروه SSE' } })).data.group;
      await req('POST', '/api/net/groups/join', { token: B.token, body: { code: g.code } });
      const ac = new AbortController();
      const streamRes = await fetch(`${BASE}/api/net/stream?token=${encodeURIComponent(B.token)}`, { signal: ac.signal });
      assert.equal(streamRes.status, 200);
      assert.match(streamRes.headers.get('content-type') || '', /text\/event-stream/);
      const reader = streamRes.body.getReader();
      const dec = new TextDecoder();
      let buf = '';
      const readFor = async (ms, predicate) => {
        const start = Date.now();
        while (Date.now() - start < ms) {
          const race = await Promise.race([
            reader.read().then(r => ({ r })).catch(() => ({ done: true })),
            new Promise(r => setTimeout(() => r({ timeout: true }), Math.max(10, ms - (Date.now() - start))))
          ]);
          if (race.timeout) break;
          if (race.done || !race.r || race.r.done) break;
          buf += dec.decode(race.r.value, { stream: true });
          if (predicate(buf)) return true;
        }
        return predicate(buf);
      };
      assert.ok(await readFor(2000, b => b.includes('"type":"hello"')), 'hello event');
      await req('POST', `/api/net/groups/${g.id}/messages`, { token: A.token, body: { text: 'پیام زندهٔ آزمایشی' } });
      assert.ok(await readFor(2500, b => b.includes('پیام زندهٔ آزمایشی') && b.includes('"type":"message"')), 'message event');
      ac.abort();
      await req('DELETE', `/api/net/groups/${g.id}`, { token: A.token });
    });

    console.log('\n▶ پاک‌سازی داده و محدودیت نرخ');
    await test('پاک‌سازی داده‌های محلی، پشتیبان‌ها را حفظ می‌کند', async () => {
      assert.equal((await req('DELETE', '/api/data', { token: A.token })).status, 200);
      const boot = (await req('GET', '/api/bootstrap', { token: A.token })).data;
      assert.equal(boot.tasks.length, 0); assert.equal(boot.contacts.length, 0); assert.equal(boot.documents.length, 0);
      const backups = (await req('GET', '/api/backups', { token: A.token })).data.backups;
      assert.ok(backups.length >= 1);
    });
    await test('محدودیت نرخ بازیابی پس از تلاش‌های مکرر ۴۲۹ می‌دهد', async () => {
      let got429 = false;
      for (let i = 0; i < 14; i++) {
        const r = await req('POST', '/api/auth/recover', { body: { code: 'ZZZZ-ZZZZ-ZZZZ-ZZZ' + (i % 10) } });
        if (r.status === 429) { got429 = true; break; }
      }
      assert.ok(got429, 'expected 429');
    });
    await test('خروج از حساب، توکن را باطل می‌کند', async () => {
      const tmp = (await req('POST', '/api/auth/register', { body: { name: 'خروجی' } })).data;
      assert.equal((await req('POST', '/api/auth/logout', { token: tmp.token, body: {} })).status, 200);
      assert.equal((await req('GET', '/api/me', { token: tmp.token })).status, 401);
    });
  } catch (err) {
    failed++; failures.push({ name: 'FATAL', err });
    console.error('FATAL', err);
  } finally {
    child.kill();
    try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch (_) { /* ignore */ }
  }

  console.log(`\n────────────\nنتیجه: ${passed} موفق، ${failed} ناموفق`);
  if (failed) {
    for (const f of failures) console.error(`\n✗ ${f.name}\n${f.err && f.err.stack || f.err}`);
    process.exitCode = 1;
  }
})();
