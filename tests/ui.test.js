'use strict';

/**
 * تست‌های رابط کاربری (Playwright + Chrome نصب‌شده روی سیستم)
 * سرور تست جداگانه روی پورت 4400 با دیتابیس موقت اجرا می‌شود.
 * اجرا: npm run test:ui
 */
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright-core');

const PORT = 4400;
const BASE = `http://127.0.0.1:${PORT}`;
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'yadavar-ui-'));
const SHOTS = path.join(__dirname, '..', 'screenshots');
fs.mkdirSync(SHOTS, { recursive: true });

let passed = 0, failed = 0;
const failures = [];
async function step(name, fn) {
  try { await fn(); passed++; console.log('  ✓ ' + name); }
  catch (err) { failed++; failures.push({ name, err }); console.log('  ✗ ' + name + '\n      ' + (err.message || err).split('\n')[0]); }
}
async function api(method, p, { token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;
  const r = await fetch(BASE + p, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => null);
  return { status: r.status, data };
}
async function waitForServer() {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) return; } catch (_) { /* wait */ }
    await new Promise(r => setTimeout(r, 150));
  }
  throw new Error('server did not start');
}
const watchErrors = (page, bag, label) => {
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource.*401/.test(m.text())) bag.push(`[${label} console] ${m.text()}`); });
  page.on('pageerror', e => bag.push(`[${label} pageerror] ${e.message}`));
  page.on('response', r => { if (r.status() >= 500) bag.push(`[${label} http ${r.status()}] ${r.url()}`); });
};
async function newAccount(browser, name, color = '#0f6b57', viewport = { width: 1440, height: 1000 }) {
  const reg = (await api('POST', '/api/auth/register', { body: { name, color } })).data;
  const ctx = await browser.newContext({ viewport, locale: 'fa-IR', acceptDownloads: true });
  const page = await ctx.newPage();
  await page.addInitScript(([token, code]) => {
    localStorage.setItem('yadavar_token_v1', token);
    localStorage.setItem('yadavar_recovery_v1', code);
  }, [reg.token, reg.recoveryCode]);
  return { reg, ctx, page };
}
const wait = (page, ms) => page.waitForTimeout(ms);

(async () => {
  const child = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR, HOST: '127.0.0.1' }, stdio: ['ignore', 'pipe', 'pipe']
  });
  let serverLog = '';
  child.stdout.on('data', d => { serverLog += d; });
  child.stderr.on('data', d => { serverLog += d; });
  const browser = await chromium.launch({ executablePath: CHROME, headless: true });
  const errors = [];

  try {
    await waitForServer();

    /* ─────────────  ۱) خوش‌آمدگویی، داده نمونه و داشبورد  ───────────── */
    console.log('\n▶ داشبورد و خوش‌آمدگویی');
    const ctxA = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'fa-IR', acceptDownloads: true });
    const page = await ctxA.newPage();
    watchErrors(page, errors, 'A');
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForSelector('.onboard-modal', { timeout: 8000 });
    await page.screenshot({ path: path.join(SHOTS, 'ui-01-onboarding.png') });
    await page.fill('#obName', 'رضا رضایی');
    await page.click('#obSubmit');
    await page.waitForSelector('.dash-hero', { timeout: 20000 });
    await wait(page, 1000);
    await step('ثبت‌نام از onboarding و بارگذاری داده نمونه', async () => {
      assert.match(await page.locator('.hero-title').textContent(), /رضا رضایی/);
      assert.equal(await page.locator('.stat-card').count(), 4);
      assert.ok(await page.locator('.up-item').count() >= 3);
      assert.ok(await page.locator('.mini-day').count() >= 28);
      assert.equal(await page.locator('#topDateText').textContent() !== '', true);
      await page.screenshot({ path: path.join(SHOTS, 'ui-02-dashboard.png'), fullPage: true });
    });
    await step('نمودارها و کارت‌های داشبورد بدون خطا رندر می‌شوند', async () => {
      assert.equal(await page.locator('.area-chart svg').count(), 1);
      assert.equal(await page.locator('.donut svg').count(), 1);
      const eq = await page.locator('.fin-eq .fin-box strong').allTextContents();
      assert.equal(eq.length, 3);
    });
    await step('تغییر وضعیت کار از داشبورد و بازتاب در آمار', async () => {
      const before = await page.locator('.stat-card').first().innerText();
      await page.locator('.up-item .up-check').first().click();
      await wait(page, 700);
      const after = await page.locator('.stat-card').first().innerText();
      assert.notEqual(before, after);
    });
    await step('جستجوی سراسری (Ctrl+K) نتایج را نشان می‌دهد', async () => {
      await page.keyboard.press('Control+k');
      await page.waitForSelector('.cmdk-modal');
      await page.fill('#cmdkInput', 'رضا');
      await wait(page, 250);
      assert.ok(await page.locator('.cmdk-item').count() >= 1);
      await page.screenshot({ path: path.join(SHOTS, 'ui-03-search.png') });
      await page.keyboard.press('Escape');
      await wait(page, 250);
    });
    await step('اعلان‌ها با کلیک روی زنگوله باز می‌شود', async () => {
      await page.click('#notifBtn');
      await page.waitForSelector('.popover');
      await page.keyboard.press('Escape');
      await wait(page, 150);
    });

    /* ─────────────  ۲) کارها، صدا، تکرار، ویرایش و حذف  ───────────── */
    console.log('\n▶ کارها و یادآورها');
    await page.goto(BASE + '/#/tasks', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.task-row', { timeout: 8000 });
    await wait(page, 500);
    const initialTasks = await page.locator('.task-row').count();
    await step('ساخت کار جدید با تاریخ، اولویت و گروه', async () => {
      await page.click('[data-act="new"]');
      await page.waitForSelector('.task-modal');
      await page.fill('#tmTitle', 'کار ساخته‌شده در تست');
      await page.click('#tmQuickDate [data-quick="tomorrow"]');
      await page.click('#tmPriority [data-priority="high"]');
      await page.selectOption('#tmGroup', { index: 1 });
      await page.click('#tmSave');
      await wait(page, 800);
      assert.equal(await page.locator('.task-row').count(), initialTasks + 1);
      assert.ok((await page.locator('.task-list-card').innerText()).includes('کار ساخته‌شده در تست'));
    });
    await step('جستجو در کارها فهرست را فیلتر می‌کند', async () => {
      await page.fill('#taskSearch', 'ساخته‌شده در تست');
      await wait(page, 400);
      assert.equal(await page.locator('.task-row').count(), 1);
      await page.fill('#taskSearch', '');
      await wait(page, 400);
    });
    await step('ویرایش کار و ذخیره تغییرات', async () => {
      await page.locator('.task-row', { hasText: 'کار ساخته‌شده در تست' }).locator('[data-act="edit"]').last().click();
      await page.waitForSelector('.task-modal');
      await page.fill('#tmTitle', 'کار ویرایش‌شده در تست');
      await page.click('#tmSave');
      await wait(page, 700);
      assert.ok((await page.locator('.task-list-card').innerText()).includes('کار ویرایش‌شده در تست'));
    });
    await step('گفتن با صدا (حالت متنی) عنوان و سررسید را پر می‌کند', async () => {
      await page.click('[data-act="voice-new"]');
      await page.waitForSelector('.voice-modal');
      await wait(page, 700);
      await page.fill('#voiceText', 'فردا ساعت ۵ عصر جلسه با تیم محصول');
      await page.dispatchEvent('#voiceText', 'input');
      await wait(page, 250);
      const preview = await page.locator('#voicePreview').innerText();
      assert.ok(preview.includes('جلسه با تیم محصول'));
      assert.ok(preview.includes('۱۷:۰۰'));
      await page.click('#voiceApply');
      await page.waitForSelector('.task-modal');
      assert.equal(await page.inputValue('#tmTitle'), 'جلسه با تیم محصول');
      assert.ok((await page.locator('#tmDeadlineText').textContent()).includes('۱۷:۰۰'));
      await page.click('#tmSave');
      await wait(page, 800);
    });
    await step('کار تکرارشونده پس از انجام‌شدن، نسخهٔ بعدی را می‌سازد', async () => {
      // «ورزش صبحگاهی» در داده نمونه روزانه است
      const row = page.locator('.task-row', { hasText: 'ورزش صبحگاهی' }).first();
      const countBefore = await page.locator('.task-row').count();
      await row.locator('[data-act="toggle"]').click();
      await wait(page, 1000);
      const countAfter = await page.locator('.task-row').count();
      assert.ok(countAfter >= countBefore, 'should keep or add next occurrence');
      const repeatRows = await page.locator('.task-row', { hasText: 'ورزش صبحگاهی' }).count();
      assert.ok(repeatRows >= 2, 'next occurrence of daily task should exist');
    });
    await step('گروه جدید و حذف آن از مدیریت گروه‌ها', async () => {
      await page.click('[data-act="new-group"]');
      await page.waitForSelector('#gfName');
      await page.fill('#gfName', 'گروه تست');
      await page.click('#gfSave');
      await wait(page, 700);
      assert.ok((await page.locator('#groupPills').innerText()).includes('گروه تست'));
      await page.click('[data-act="manage-groups"]');
      await page.waitForSelector('#gmList .snapshot-row');
      const row = page.locator('#gmList .snapshot-row', { hasText: 'گروه تست' });
      await row.locator('[data-del]').click();
      await wait(page, 300);
      await page.locator('.confirm-modal [data-confirm]').click();
      await wait(page, 800);
      assert.ok(!(await page.locator('#gmList').innerText()).includes('گروه تست'));
      await page.keyboard.press('Escape');
      await wait(page, 300);
    });
    await step('حذف کار با تأیید', async () => {
      const before = await page.locator('.task-row').count();
      await page.locator('.task-row', { hasText: 'کار ویرایش‌شده در تست' }).locator('[data-act="delete"]').click();
      await wait(page, 300);
      await page.locator('.confirm-modal [data-confirm]').click();
      await wait(page, 800);
      assert.equal(await page.locator('.task-row').count(), before - 1);
    });
    await page.screenshot({ path: path.join(SHOTS, 'ui-04-tasks.png'), fullPage: true });

    /* ─────────────  ۳) تقویم  ───────────── */
    console.log('\n▶ تقویم شمسی');
    await page.goto(BASE + '/#/calendar', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.cal-grid', { timeout: 8000 });
    await wait(page, 500);
    await step('ناوبری ماه و بازگشت به امروز', async () => {
      const titleBefore = await page.locator('.cal-month h3').textContent();
      await page.click('[data-act="next"]'); await wait(page, 300);
      const titleNext = await page.locator('.cal-month h3').textContent();
      assert.notEqual(titleBefore, titleNext);
      await page.click('[data-act="today"]'); await wait(page, 300);
      assert.equal(await page.locator('.cal-month h3').textContent(), titleBefore);
      assert.equal(await page.locator('.cal-cell.selected').count(), 1);
    });
    await step('انتخاب روز و افزودن کار از پنل کنار', async () => {
      const target = page.locator('.cal-cell:not(.muted)').nth(10);
      const dayKey = await target.getAttribute('data-day');
      await target.click(); await wait(page, 300);
      assert.equal(await page.locator('.cal-cell.selected').getAttribute('data-day'), dayKey);
      await page.locator('[data-act="add-selected"]').first().click();
      await page.waitForSelector('.task-modal');
      await page.fill('#tmTitle', 'کار تقویمی تست');
      await page.click('#tmSave');
      await wait(page, 900);
      assert.ok((await page.locator('.cal-side').innerText()).includes('کار تقویمی تست'));
    });
    await page.screenshot({ path: path.join(SHOTS, 'ui-05-calendar.png'), fullPage: true });

    /* ─────────────  ۴) اشخاص  ───────────── */
    console.log('\n▶ اشخاص و مشتریان');
    await page.goto(BASE + '/#/contacts', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('table.data-table', { timeout: 8000 });
    await wait(page, 500);
    const contactsBefore = await page.locator('table.data-table tbody tr').count();
    await step('ساخت شخص با چیپ‌ها، چند شماره و پورسانت', async () => {
      await page.click('.page-head [data-act="new"]');
      await page.waitForSelector('.contact-modal');
      await page.fill('#cfCompany', 'شرکت آزمایشی');
      await page.fill('#cfName', 'مریم تستی');
      await page.fill('#cfPosition', 'مدیر خرید');
      const ti = page.locator('#cfTypes input'); await ti.fill('مشتری'); await ti.press('Enter');
      const ki = page.locator('#cfKeywords input'); await ki.fill('قرارداد'); await ki.press('Enter');
      await page.locator('#cfPhones input').first().fill('09120000000');
      await page.click('[data-add="phones"]');
      await page.locator('#cfPhones input').nth(1).fill('02100000000');
      await page.click('#cfSave');
      await wait(page, 900);
      assert.equal(await page.locator('table.data-table tbody tr').count(), contactsBefore + 1);
      assert.ok((await page.locator('table.data-table').innerText()).includes('مریم تستی'));
    });
    await step('جستجو و فیلتر نوع در اشخاص', async () => {
      await page.fill('#ctSearch', 'مریم تستی'); await wait(page, 400);
      assert.equal(await page.locator('table.data-table tbody tr').count(), 1);
      await page.selectOption('#ctType', { label: 'مشتری' }); await wait(page, 300);
      assert.equal(await page.locator('table.data-table tbody tr').count(), 1);
      await page.fill('#ctSearch', 'هیچ‌کس'); await wait(page, 300);
      assert.equal(await page.locator('.empty-state').count(), 1);
      await page.fill('#ctSearch', ''); await page.selectOption('#ctType', ''); await wait(page, 300);
    });
    await step('مشاهدهٔ پروفایل شخص و پیام گروهی', async () => {
      await page.locator('table.data-table tbody tr', { hasText: 'مریم تستی' }).locator('[data-act="view"]').click();
      await page.waitForSelector('.contact-detail-modal');
      assert.ok((await page.locator('.contact-detail-modal').innerText()).includes('۰۹۱۲۰۰۰۰۰۰۰'));
      await page.screenshot({ path: path.join(SHOTS, 'ui-06-contact-detail.png') });
      await page.keyboard.press('Escape'); await wait(page, 300);
      await page.click('[data-act="bulk-sms"]');
      await page.waitForSelector('#smsRecipients');
      await page.fill('#smsText', 'سلام {نام} عزیز');
      await wait(page, 300);
      assert.ok(await page.locator('.sms-preview-row').count() >= 1);
      await page.keyboard.press('Escape'); await wait(page, 200);
    });

    /* ─────────────  ۵) حسابداری  ───────────── */
    console.log('\n▶ حسابداری');
    await page.goto(BASE + '/#/accounting', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.acc-eq', { timeout: 8000 });
    await wait(page, 500);
    await step('نمایش معادلهٔ متوازن با داده نمونه', async () => {
      assert.ok((await page.locator('.eq-status').innerText()).includes('متوازن'));
      assert.equal(await page.locator('.acc-eq-box').count(), 3);
    });
    await step('ثبت سند با قالب آماده و هم‌ترازی خودکار مبلغ ردیف دوم', async () => {
      const eqBefore = await page.locator('.acc-eq-box strong').first().textContent();
      await page.click('[data-act="new-doc"]');
      await page.waitForSelector('.doc-modal');
      await page.fill('#dmDesc', 'اجاره آزمایشی دفتر');
      await page.click('[data-tpl="rent"]');
      const amt = page.locator('#dmLines .entry-line [data-k="amount"]');
      await amt.nth(0).fill('12000000');
      await wait(page, 250);
      assert.equal(await amt.nth(1).inputValue(), '12,000,000');
      assert.equal(await page.locator('#dmSave').isDisabled(), false);
      await page.screenshot({ path: path.join(SHOTS, 'ui-07-accounting-modal.png') });
      await page.click('#dmSave');
      await wait(page, 900);
      const eqAfter = await page.locator('.acc-eq-box strong').first().textContent();
      assert.notEqual(eqBefore, eqAfter);
      assert.ok((await page.locator('.eq-status').innerText()).includes('متوازن'));
    });
    await step('سند نامتوازن قابل ثبت نیست', async () => {
      await page.click('[data-act="new-doc"]');
      await page.waitForSelector('.doc-modal');
      await page.fill('#dmDesc', 'سند نامتوازن');
      await page.click('[data-tpl="rent"]');
      await page.locator('#dmLines .entry-line [data-k="amount"]').nth(0).fill('5000000');
      await page.locator('#dmLines .entry-line [data-k="amount"]').nth(1).fill('4000000');
      await wait(page, 250);
      assert.equal(await page.locator('#dmSave').isDisabled(), true);
      assert.ok((await page.locator('#dmBalance').innerText()).includes('عدم توازن'));
      await page.keyboard.press('Escape'); await wait(page, 300);
    });
    await step('تب‌های تراز آزمایشی و گردش اشخاص', async () => {
      await page.click('[data-tab="trial"]'); await wait(page, 400);
      assert.ok((await page.locator('#accTabContent').innerText()).includes('جمع کل'));
      assert.ok((await page.locator('#accTabContent').innerText()).includes('متوازن'));
      await page.click('[data-tab="persons"]'); await wait(page, 400);
      assert.ok((await page.locator('#accTabContent').innerText()).includes('گردش اشخاص'));
      await page.click('[data-tab="docs"]'); await wait(page, 400);
      await page.screenshot({ path: path.join(SHOTS, 'ui-08-accounting-docs.png'), fullPage: true });
      await page.click('[data-tab="overview"]'); await wait(page, 300);
    });
    await step('مشاهدهٔ جزئیات و حذف سند آزمایشی', async () => {
      await page.click('[data-tab="docs"]'); await wait(page, 300);
      const row = page.locator('.doc-row', { hasText: 'اجاره آزمایشی دفتر' }).first();
      await row.click();
      await page.waitForSelector('.modal');
      assert.ok((await page.locator('.modal').last().innerText()).includes('اجاره آزمایشی دفتر'));
      await page.locator('#ddDelete').click(); await wait(page, 300);
      await page.locator('.confirm-modal [data-confirm]').click();
      await wait(page, 900);
      assert.equal(await page.locator('.doc-row', { hasText: 'اجاره آزمایشی دفتر' }).count(), 0);
    });

    /* ─────────────  ۶) شبکه: دو کاربر، چت زنده، کار گروهی  ───────────── */
    console.log('\n▶ شبکهٔ تیمی (دو کاربر)');
    const userA = await newAccount(browser, 'سارا تست', '#7c5cbf', { width: 1360, height: 950 });
    const userB = await newAccount(browser, 'امیر تست', '#e08a2e', { width: 1360, height: 950 });
    watchErrors(userA.page, errors, 'netA');
    watchErrors(userB.page, errors, 'netB');
    await userA.page.goto(BASE + '/#/network', { waitUntil: 'domcontentloaded' });
    await userA.page.waitForSelector('.net-shell', { timeout: 8000 });
    await wait(userA.page, 600);
    let groupCode = '';
    await step('ساخت گروه از رابط کاربری', async () => {
      await userA.page.locator('.page-head [data-net="create"]').click();
      await userA.page.waitForSelector('#cgName');
      await userA.page.fill('#cgName', 'تیم رابط کاربری');
      await userA.page.fill('#cgCode', 'UITEST1');
      await userA.page.click('#cgSave');
      await userA.page.waitForSelector('.chat-head-main strong', { timeout: 8000 });
      await wait(userA.page, 500);
      assert.equal(await userA.page.locator('.chat-head-main strong').textContent(), 'تیم رابط کاربری');
      groupCode = await userA.page.locator('#chatCode').innerText();
      assert.ok(groupCode.includes('UITEST1'));
    });
    await step('عضویت کاربر دوم با کد دعوت از رابط کاربری', async () => {
      await userB.page.goto(BASE + '/#/network', { waitUntil: 'domcontentloaded' });
      await userB.page.waitForSelector('.net-shell', { timeout: 8000 });
      await userB.page.locator('.page-head [data-net="join"]').click();
      await userB.page.waitForSelector('#jgCode');
      await userB.page.fill('#jgCode', 'uitest1');
      await userB.page.click('#jgJoin');
      await userB.page.waitForSelector('.chat-head-main strong', { timeout: 8000 });
      await wait(userB.page, 800);
      assert.equal(await userB.page.locator('.chat-head-main strong').textContent(), 'تیم رابط کاربری');
    });
    await step('چت زنده: پیام کاربر اول بلافاصله برای دوم می‌رسد', async () => {
      await userA.page.fill('#chatInput', 'سلام امیر! این پیام زنده است.');
      await userA.page.click('#chatSend');
      await wait(userB.page, 1200);
      assert.ok((await userB.page.locator('#chatMessages').innerText()).includes('سلام امیر! این پیام زنده است.'));
    });
    await step('پاسخ کاربر دوم و شمارش آنلاین اعضا', async () => {
      await userB.page.fill('#chatInput', 'سلام سارا، دریافت شد!');
      await userB.page.click('#chatSend');
      await wait(userA.page, 1200);
      assert.ok((await userA.page.locator('#chatMessages').innerText()).includes('سلام سارا، دریافت شد!'));
      assert.equal(await userA.page.locator('#chatOnlineCount').textContent(), '۲');
    });
    await step('ویرایش پیام توسط فرستنده و بازتاب زنده برای عضو دیگر', async () => {
      const own = userA.page.locator('.msg.own').last();
      await own.hover();
      await own.locator('[data-msg-edit]').click();
      await userA.page.locator('[data-edit-text]').fill('سلام امیر! این پیام ویرایش شد.');
      await userA.page.locator('[data-edit-save]').click();
      await wait(userB.page, 1200);
      assert.ok((await userB.page.locator('#chatMessages').innerText()).includes('این پیام ویرایش شد.'));
    });
    await step('کار گروهی: ساخت توسط سازنده، انجام توسط عضو دیگر', async () => {
      await userA.page.click('#ntAdd');
      await userA.page.waitForSelector('#ntTitle');
      await userA.page.fill('#ntTitle', 'کار تیمی رابط کاربری');
      await userA.page.selectOption('#ntAssignee', { index: 2 });
      await userA.page.click('#ntSave');
      await wait(userB.page, 1200);
      const item = userB.page.locator('.nt-item', { hasText: 'کار تیمی رابط کاربری' }).first();
      assert.equal(await item.count(), 1);
      await item.locator('[data-nt-toggle]').click();
      await wait(userA.page, 1200);
      assert.equal(await userA.page.locator('.nt-item.done', { hasText: 'کار تیمی رابط کاربری' }).count(), 1);
      await userA.page.screenshot({ path: path.join(SHOTS, 'ui-09-network.png') });
    });
    await step('خروج عضو از گروه و حذف گروه توسط سازنده', async () => {
      await userB.page.click('[data-act="settings"]');
      await userB.page.waitForSelector('#gsLeave');
      await userB.page.click('#gsLeave'); await wait(userB.page, 300);
      await userB.page.locator('.confirm-modal [data-confirm]').click();
      await wait(userB.page, 1200);
      assert.equal(await userB.page.locator('.net-group-item').count(), 0);
      await userA.page.click('[data-act="settings"]');
      await userA.page.waitForSelector('#gsDelete');
      await userA.page.click('#gsDelete'); await wait(userA.page, 300);
      await userA.page.locator('.confirm-modal [data-confirm]').click();
      await wait(userA.page, 1200);
      assert.equal(await userA.page.locator('.net-group-item').count(), 0);
    });
    await userA.ctx.close(); await userB.ctx.close();

    /* ─────────────  ۷) پشتیبان‌گیری و بازیابی  ───────────── */
    console.log('\n▶ پشتیبان و بازیابی');
    await page.goto(BASE + '/#/backup', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.backup-grid', { timeout: 8000 });
    await wait(page, 600);
    const dlPath = path.join(DATA_DIR, 'exported.json');
    let countsBefore = '';
    await step('دانلود فایل پشتیبان و ثبت پشتیبان ابری', async () => {
      countsBefore = (await page.locator('.page-head .badge').first().innerText()).trim();
      const [download] = await Promise.all([page.waitForEvent('download'), page.click('#bkExport')]);
      await download.saveAs(dlPath);
      const data = JSON.parse(fs.readFileSync(dlPath, 'utf8'));
      assert.equal(data.app, 'yadavar');
      assert.ok(data.tasks.length > 0 && data.documents.length > 0);
      await page.fill('#bkLabel', 'پشتیبان UI');
      await page.click('#bkCreate');
      await wait(page, 900);
      assert.ok(await page.locator('.snapshot-row').count() >= 1);
    });
    await step('بازیابی از فایل پس از پاک‌سازی داده‌ها', async () => {
      const token = await page.evaluate(() => localStorage.getItem('yadavar_token_v1'));
      assert.equal((await api('DELETE', '/api/data', { token })).status, 200);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('#bkFile', { state: 'attached' });
      await wait(page, 500);
      await page.setInputFiles('#bkFile', dlPath);
      await wait(page, 500);
      assert.ok((await page.locator('#bkFileName').textContent()).includes('exported.json'));
      await page.click('#bkImport'); await wait(page, 300);
      await page.locator('.confirm-modal [data-confirm]').click();
      await wait(page, 1200);
      assert.equal((await page.locator('.page-head .badge').first().innerText()).trim(), countsBefore);
    });
    await step('بازیابی پشتیبان ابری', async () => {
      await page.locator('[data-restore]').first().click(); await wait(page, 300);
      await page.locator('.confirm-modal [data-confirm]').click();
      await wait(page, 1200);
      assert.equal((await page.locator('.page-head .badge').first().innerText()).trim(), countsBefore);
    });
    await step('تولید کد بازیابی جدید و باطل‌شدن کد قبلی', async () => {
      const oldCode = await page.evaluate(() => localStorage.getItem('yadavar_recovery_v1'));
      await page.click('#bkRegen'); await wait(page, 300);
      await page.locator('.confirm-modal [data-confirm]').click();
      await wait(page, 900);
      const newCode = (await page.locator('#bkWrapCode').textContent()).trim();
      assert.notEqual(newCode, oldCode);
      assert.equal((await api('POST', '/api/auth/recover', { body: { code: oldCode } })).status, 401);
      const rec = await api('POST', '/api/auth/recover', { body: { code: newCode } });
      assert.equal(rec.status, 200);
      // کد بازیابی در سرور با هر بازیابی می‌چرخد؛ کد جدید را برای مرحلهٔ ورود نگه می‌داریم
      await page.evaluate((c) => localStorage.setItem('yadavar_recovery_v1', c), rec.data.recoveryCode);
    });

    /* ─────────────  ۸) تنظیمات، تم تاریک، خروج و بازیابی  ───────────── */
    console.log('\n▶ تنظیمات و حساب');
    await page.goto(BASE + '/#/settings', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.settings-grid', { timeout: 8000 });
    await wait(page, 500);
    await step('تغییر نام و تم تاریک', async () => {
      await page.fill('#stName', 'رضا رضایی (تست)');
      await page.click('#stSaveProfile'); await wait(page, 800);
      assert.ok((await page.locator('#sbUserName').textContent()).includes('تست'));
      await page.click('#stThemes [data-theme="dark"]'); await wait(page, 500);
      assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
      await page.screenshot({ path: path.join(SHOTS, 'ui-10-settings-dark.png'), fullPage: true });
      await page.click('#stThemes [data-theme="light"]'); await wait(page, 400);
    });
    await step('خروج از حساب و ورود با کد بازیابی', async () => {
      const code = await page.evaluate(() => localStorage.getItem('yadavar_recovery_v1'));
      await page.click('#stLogout'); await wait(page, 300);
      await page.locator('.confirm-modal [data-confirm]').click();
      await page.waitForSelector('.onboard-modal', { timeout: 8000 });
      await page.click('#obGoRecover');
      await page.waitForSelector('#obCode');
      await page.fill('#obCode', code);
      await page.click('#obRecover');
      await page.waitForSelector('.dash-hero', { timeout: 15000 });
      await wait(page, 700);
      assert.ok((await page.locator('.hero-title').textContent()).includes('رضا رضایی (تست)'));
    });

    /* ─────────────  ۹) امنیت XSS در رابط  ───────────── */
    console.log('\n▶ امنیت رابط کاربری');
    await step('عنوان مخرب به‌صورت متن امن نمایش داده می‌شود و اجرا نمی‌شود', async () => {
      const token = await page.evaluate(() => localStorage.getItem('yadavar_token_v1'));
      const xss = '<img src=x onerror="window.__xss=1">';
      const created = await api('POST', '/api/tasks', { token, body: { title: xss, notes: '<script>window.__xss2=1</script>' } });
      assert.equal(created.status, 201);
      await page.goto(BASE + '/#/tasks', { waitUntil: 'domcontentloaded' });
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForSelector('.task-row', { timeout: 8000 });
      await wait(page, 700);
      assert.equal(await page.evaluate(() => window.__xss || window.__xss2 || 0), 0);
      assert.ok((await page.locator('.task-list-card').innerText()).includes(xss));
      await page.screenshot({ path: path.join(SHOTS, 'ui-11-xss-safe.png'), fullPage: true });
    });

    /* ─────────────  ۱۰) موبایل  ───────────── */
    console.log('\n▶ موبایل');
    const mob = await newAccount(browser, 'کاربر موبایل', '#0f6b57', { width: 390, height: 844 });
    const mctx = mob.ctx;
    await mctx.addInitScript(() => { try { localStorage.setItem('yadavar_settings_v1', JSON.stringify({ theme: 'light', sound: true, notifications: false })); } catch (_) {} });
    const mpage = mob.page;
    await api('POST', '/api/demo', { token: mob.reg.token, body: {} });
    watchErrors(mpage, errors, 'mobile');
    for (const name of ['dashboard', 'tasks', 'calendar', 'contacts', 'accounting', 'network', 'backup', 'settings']) {
      await step(`صفحهٔ ${name} در موبایل بدون سرریز افقی`, async () => {
        await mpage.goto(BASE + '/#/' + name, { waitUntil: 'domcontentloaded' });
        await wait(mpage, 1500);
        const o = await mpage.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth }));
        assert.ok(o.sw <= o.iw + 1, `overflow ${o.sw} > ${o.iw}`);
      });
    }
    await step('منوی موبایل باز و بسته می‌شود و ناوبری پایین کار می‌کند', async () => {
      await mpage.goto(BASE + '/#/dashboard', { waitUntil: 'domcontentloaded' });
      await wait(mpage, 900);
      assert.equal(await mpage.locator('.bottom-nav').isVisible(), true);
      await mpage.click('#menuBtn'); await wait(mpage, 400);
      assert.equal(await mpage.locator('#sidebar').evaluate(el => el.classList.contains('open')), true);
      await mpage.screenshot({ path: path.join(SHOTS, 'ui-12-mobile-menu.png') });
      await mpage.click('#sbClose'); await wait(mpage, 400);
      await mpage.locator('.bottom-nav a[data-route="tasks"]').click(); await wait(mpage, 700);
      assert.equal(await mpage.locator('#pageTitle').textContent(), 'کارها و یادآورها');
      await mpage.screenshot({ path: path.join(SHOTS, 'ui-13-mobile-tasks.png') });
    });
    await mctx.close();

    /* ─────────────  نتیجه  ───────────── */
    await step('هیچ خطای کنسول یا سروری در کل تست رخ ندهد', async () => {
      const serverErrors = serverLog.split('\n').filter(l => l.includes('[api-error]'));
      assert.equal(serverErrors.length, 0, serverErrors.join('\n'));
      assert.deepEqual(errors, []);
    });
    await ctxA.close();
  } catch (err) {
    failed++; failures.push({ name: 'FATAL', err });
    console.error('FATAL', err);
  } finally {
    await browser.close().catch(() => {});
    child.kill();
    try { fs.rmSync(DATA_DIR, { recursive: true, force: true }); } catch (_) { /* ignore */ }
  }

  console.log(`\n────────────\nنتیجه UI: ${passed} موفق، ${failed} ناموفق`);
  if (failed) {
    for (const f of failures) console.error(`\n✗ ${f.name}\n${f.err && f.err.stack || f.err}`);
    process.exitCode = 1;
  }
})();
