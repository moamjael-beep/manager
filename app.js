import { icon } from './icons.js';
import { openModal, confirmDialog, toast, setLoading } from './ui.js';
import { pickDateTime } from './datepicker.js';
import { openVoiceCapture, parseUtterance } from './voice.js';
import { openTaskModal } from './task-modal.js';
import {
  state, on, emit, loadAll, tryRestoreSession, registerAccount, recoverAccount, loadSettings, saveSettings,
  COLORS, createTask, toggleTask, reloadNetGroups, markGroupRead
} from './store.js';
import { getToken, setToken, setRecovery } from './api.js';
import { formatJalali, formatNum, esc, initials, relativeDue, timeAgo, faDigits } from './utils.js';
import { toJalali } from './jalali.js';
import * as dashboardPage from './pages/dashboard.js';
import * as tasksPage from './pages/tasks.js';
import * as calendarPage from './pages/calendar.js';
import * as contactsPage from './pages/contacts.js';
import * as accountingPage from './pages/accounting.js';
import * as networkPage from './pages/network.js';
import * as backupPage from './pages/backup.js';
import * as settingsPage from './pages/settings.js';

const routes = {
  dashboard: { meta: { title: 'داشبورد', subtitle: 'نمای کلی امروز شما' }, page: dashboardPage },
  tasks: { meta: { title: 'کارها و یادآورها', subtitle: 'همهٔ کارها، اولویت‌ها و تکرارها' }, page: tasksPage },
  calendar: { meta: { title: 'تقویم شمسی', subtitle: 'برنامهٔ ماه را یک‌جا ببینید' }, page: calendarPage },
  contacts: { meta: { title: 'اشخاص و مشتریان', subtitle: 'دفترچهٔ تماس هوشمند و گزارش‌ها' }, page: contactsPage },
  accounting: { meta: { title: 'حسابداری', subtitle: 'دارایی = بدهی + سرمایه' }, page: accountingPage },
  network: { meta: { title: 'شبکهٔ تیمی', subtitle: 'گروه‌ها، گفتگو و کارهای مشترک' }, page: networkPage },
  backup: { meta: { title: 'پشتیبان و بازیابی', subtitle: 'داده‌های شما، همیشه امن' }, page: backupPage },
  settings: { meta: { title: 'تنظیمات', subtitle: 'حساب، نمایش و اعلان‌ها' }, page: settingsPage }
};

let currentCleanup = null;
let currentRoute = null;
let navSeq = 0;
let realtime = null;
let realtimeReloadTimer = null;
let reminderTimer = null;
let searchPopover = null;

/* ─────────────────────────  تم و پوسته  ───────────────────────── */
const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  const pref = state.settings.theme || 'light';
  const effective = pref === 'system' ? (systemDark.matches ? 'dark' : 'light') : pref;
  document.documentElement.dataset.theme = effective;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', effective === 'dark' ? '#0b1110' : '#0f6b57');
}
systemDark.addEventListener('change', () => { if ((state.settings.theme || 'light') === 'system') applyTheme(); });

function updateTopDate() {
  const now = new Date();
  const j = toJalali(now);
  const el = document.getElementById('topDateText');
  if (el) el.textContent = formatJalali(now, { weekday: true, withYear: false });
  const chip = document.getElementById('topDateChip');
  if (chip) chip.title = `امروز، ${formatJalali(now, { weekday: true })}`;
  void j;
}

function updateShell() {
  const u = state.user;
  if (!u) return;
  const ini = initials(u.name);
  for (const id of ['sbAvatar', 'topAvatar']) {
    const el = document.getElementById(id);
    if (el) { el.textContent = ini; el.style.background = u.color || 'var(--primary)'; }
  }
  const nameEl = document.getElementById('sbUserName');
  if (nameEl) nameEl.textContent = u.name;
  updateBadges();
  updateBellDot();
}

function updateBadges() {
  const openTasks = state.tasks.filter(t => t.status !== 'done').length;
  const tb = document.getElementById('sbTaskBadge');
  if (tb) { tb.textContent = faDigits(openTasks); tb.hidden = !openTasks; }
  const unread = state.netGroups.reduce((s, g) => s + (g.unread || 0), 0);
  for (const id of ['sbNetBadge', 'bnNetBadge']) {
    const el = document.getElementById(id);
    if (el) { el.textContent = unread > 99 ? '۹۹+' : faDigits(unread); el.hidden = !unread; }
  }
}

function updateBellDot() {
  const dot = document.getElementById('notifDot');
  if (!dot) return;
  const now = Date.now();
  const dueToday = state.tasks.some(t => t.status !== 'done' && t.deadline && new Date(t.deadline).getTime() <= now + 24 * 3600_000);
  const unread = state.netGroups.some(g => g.unread > 0);
  dot.hidden = !(dueToday || unread);
}

/* ─────────────────────────  مسیریابی  ───────────────────────── */
function parseHash() {
  const raw = (location.hash || '#/dashboard').replace(/^#\/?/, '');
  const [path, query] = raw.split('?');
  const name = (path || 'dashboard').split('/')[0];
  const params = {};
  if (query) for (const part of query.split('&')) {
    const [k, v] = part.split('=');
    if (k) params[decodeURIComponent(k)] = decodeURIComponent(v || '');
  }
  return { name: routes[name] ? name : 'dashboard', params };
}

export function navigate(hash) {
  if (location.hash === hash) renderRoute();
  else location.hash = hash;
}

function setActiveNav(name) {
  document.querySelectorAll('[data-route]').forEach(el => el.classList.toggle('active', el.dataset.route === name));
}

async function renderRoute() {
  if (!state.ready) return;
  const seq = ++navSeq;
  const { name, params } = parseHash();
  const route = routes[name];
  if (currentCleanup) { try { currentCleanup(); } catch (err) { console.warn(err); } currentCleanup = null; }
  state.activeGroupId = null;
  currentRoute = name;
  const view = document.getElementById('view');
  const pt = document.getElementById('pageTitle');
  const ps = document.getElementById('pageSubtitle');
  if (pt) pt.textContent = route.meta.title;
  if (ps) ps.textContent = route.meta.subtitle;
  setActiveNav(name);
  document.title = `${route.meta.title} | یادآور`;
  closeSidebar();
  view.innerHTML = `<div class="page-loading"><span class="spinner lg"></span><p>در حال بارگذاری…</p></div>`;
  try {
    const cleanup = await route.page.render(view, params);
    if (seq !== navSeq) { if (typeof cleanup === 'function') { try { cleanup(); } catch (_) { /* ignore */ } } return; }
    currentCleanup = typeof cleanup === 'function' ? cleanup : null;
    view.classList.remove('page-enter'); void view.offsetWidth; view.classList.add('page-enter');
    view.scrollTop = 0;
    window.scrollTo({ top: 0, behavior: 'instant' });
  } catch (err) {
    console.error(err);
    if (seq !== navSeq) return;
    view.innerHTML = `<div class="card card-pad"><div class="empty-state"><div class="empty-ic">${icon('circle-alert', 30)}</div><h4>بارگذاری صفحه ناموفق بود</h4><p>${esc(err.message || 'خطای ناشناخته')}</p><button type="button" class="btn btn-primary" id="pageRetryBtn">تلاش دوباره</button></div></div>`;
    view.querySelector('#pageRetryBtn')?.addEventListener('click', () => renderRoute());
  }
}

/* ─────────────────────────  منوی موبایل  ───────────────────────── */
function openSidebar() {
  document.getElementById('sidebar')?.classList.add('open');
  document.getElementById('sidebarScrim')?.classList.add('open');
}
function closeSidebar() {
  document.getElementById('sidebar')?.classList.remove('open');
  document.getElementById('sidebarScrim')?.classList.remove('open');
}

/* ─────────────────────────  خوش‌آمدگویی / ورود  ───────────────────────── */
function showOnboarding({ expired = false } = {}) {
  let mode = expired ? 'recover' : 'welcome';
  let color = COLORS[0];
  let modal;

  const welcomeBody = () => `
    <div class="onboard-hero">
      <div class="onboard-logo">${icon('sparkles', 28)}</div>
      <h3>${expired ? 'نشست شما منقضی شد' : 'به یادآور خوش آمدید'}</h3>
      <p>${expired ? 'با کد بازیابی وارد شوید یا یک فضای کاری تازه بسازید.' : 'فضای کاری شخصی‌تان را بسازید؛ کارها، تقویم، اشخاص، حسابداری و شبکهٔ تیمی، یک‌جا و هوشمند.'}</p>
    </div>
    <div class="onboard-features">
      <div class="onboard-feature">${icon('mic', 16)} یادآوری با صدا و تحلیل فارسی</div>
      <div class="onboard-feature">${icon('calendar-days', 16)} تقویم شمسی و تکرار هوشمند</div>
      <div class="onboard-feature">${icon('wallet', 16)} حسابداری دوطرفهٔ متوازن</div>
      <div class="onboard-feature">${icon('messages-square', 16)} شبکهٔ تیمی و چت زنده</div>
    </div>
    <div class="field" style="margin-top:12px">
      <label class="field-label" for="obName">نام نمایشی شما</label>
      <input class="input input-lg" id="obName" maxlength="40" placeholder="مثلاً: رضا رضایی" autocomplete="off">
    </div>
    <div class="field" style="margin-top:12px">
      <span class="field-label">رنگ حساب</span>
      <div class="color-swatches" id="obColors">
        ${COLORS.map((c, i) => `<button type="button" class="swatch ${i === 0 ? 'active' : ''}" data-color="${c}" style="background:${c}" aria-label="رنگ ${i + 1}">${i === 0 ? icon('check', 14) : ''}</button>`).join('')}
      </div>
    </div>
    <label class="onboard-demo">
      <input type="checkbox" id="obDemo" checked>
      <span>داشبورد را با <strong>داده‌های نمونه</strong> ببینم (بعداً از تنظیمات قابل پاک‌سازی است)</span>
    </label>
    <div class="onboard-switch">قبلاً حساب داشته‌اید؟ <button type="button" id="obGoRecover">ورود با کد بازیابی</button></div>`;

  const recoverBody = () => `
    <div class="onboard-hero">
      <div class="onboard-logo">${icon('key-round', 28)}</div>
      <h3>بازیابی حساب</h3>
      <p>کد بازیابی ۱۶ نویسه‌ای خود را وارد کنید. با بازیابی، کد جدیدی ساخته می‌شود و کد قبلی دیگر معتبر نیست.</p>
    </div>
    <div class="field" style="margin-top:10px">
      <label class="field-label" for="obCode">کد بازیابی</label>
      <input class="input input-lg" id="obCode" placeholder="XXXX-XXXX-XXXX-XXXX" autocomplete="off" spellcheck="false" style="direction:ltr;text-align:center;letter-spacing:.08em;font-weight:700">
    </div>
    <div class="onboard-switch">حساب ندارید؟ <button type="button" id="obGoWelcome">ساخت فضای کاری جدید</button></div>`;

  const renderBody = () => {
    modal.wrap.querySelector('.modal-body').innerHTML = mode === 'welcome' ? welcomeBody() : recoverBody();
    modal.wrap.querySelector('.modal-foot').innerHTML = mode === 'welcome'
      ? `<span class="field-hint">${icon('shield-check', 14)} حساب شما فقط روی همین دستگاه و سرور شماست.</span>
         <button type="button" class="btn btn-primary btn-lg" id="obSubmit">${icon('arrow-left', 18)} شروع کنید</button>`
      : `<button type="button" class="btn btn-ghost" id="obBack">بازگشت</button>
         <button type="button" class="btn btn-primary btn-lg" id="obRecover">${icon('log-in', 18)} بازیابی حساب</button>`;
    bind();
  };

  function bind() {
    const body = modal.wrap.querySelector('.modal-body');
    const foot = modal.wrap.querySelector('.modal-foot');
    if (mode === 'welcome') {
      const nameInput = body.querySelector('#obName');
      body.querySelector('#obColors')?.addEventListener('click', (e) => {
        const b = e.target.closest('[data-color]'); if (!b) return;
        color = b.dataset.color;
        body.querySelectorAll('#obColors .swatch').forEach(s => { s.classList.toggle('active', s === b); s.innerHTML = s === b ? icon('check', 14) : ''; });
      });
      body.querySelector('#obGoRecover')?.addEventListener('click', () => { mode = 'recover'; renderBody(); });
      const submit = async () => {
        const name = nameInput.value.trim() || 'کاربر';
        const btn = foot.querySelector('#obSubmit');
        setLoading(btn, true, 'در حال ساخت فضای کاری…');
        try {
          await registerAccount(name, color);
          if (body.querySelector('#obDemo')?.checked) {
            try { await (await import('./store.js')).seedDemo(); } catch (err) { console.warn('demo seed failed', err); }
          }
          modal.close();
          await afterAuth();
          toast(`خوش آمدید، ${name}! فضای کاری شما آماده است.`, 'success');
        } catch (err) {
          setLoading(btn, false);
          toast(err.message || 'ساخت حساب ناموفق بود.', 'error');
        }
      };
      foot.querySelector('#obSubmit')?.addEventListener('click', submit);
      nameInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
      setTimeout(() => nameInput?.focus(), 60);
    } else {
      const codeInput = body.querySelector('#obCode');
      const doRecover = async () => {
        const code = codeInput.value.trim();
        if (code.replace(/[^a-zA-Z0-9]/g, '').length !== 16) { toast('کد بازیابی باید ۱۶ نویسه باشد.', 'warning'); codeInput.focus(); return; }
        const btn = foot.querySelector('#obRecover');
        setLoading(btn, true, 'در حال بازیابی…');
        try {
          await recoverAccount(code);
          modal.close();
          await afterAuth();
          toast('حساب با موفقیت بازیابی شد. کد بازیابی جدید در بخش پشتیبان قابل مشاهده است.', 'success', { duration: 5000 });
        } catch (err) {
          setLoading(btn, false);
          toast(err.message || 'کد بازیابی نامعتبر است.', 'error');
          codeInput.focus();
        }
      };
      foot.querySelector('#obRecover')?.addEventListener('click', doRecover);
      foot.querySelector('#obBack')?.addEventListener('click', () => { mode = 'welcome'; renderBody(); });
      body.querySelector('#obGoWelcome')?.addEventListener('click', () => { mode = 'welcome'; renderBody(); });
      codeInput?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doRecover(); } });
      setTimeout(() => codeInput?.focus(), 60);
    }
  }

  modal = openModal({
    title: '', size: 'md', className: 'onboard-modal', dismissible: false, closeOnBackdrop: false,
    body: '<div></div>', footer: '<span></span>'
  });
  renderBody();
}

async function afterAuth() {
  await loadAll();
  updateShell();
  connectRealtime();
  startReminderLoop();
  await renderRoute();
}

/* ─────────────────────────  رویدادهای پوسته  ───────────────────────── */
function bindShell() {
  document.getElementById('menuBtn')?.addEventListener('click', openSidebar);
  document.getElementById('sbClose')?.addEventListener('click', closeSidebar);
  document.getElementById('sidebarScrim')?.addEventListener('click', closeSidebar);
  document.getElementById('sbNav')?.addEventListener('click', (e) => { if (e.target.closest('a')) closeSidebar(); });
  document.getElementById('globalSearchBtn')?.addEventListener('click', openGlobalSearch);
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openGlobalSearch(); }
  });
  document.getElementById('notifBtn')?.addEventListener('click', (e) => { e.stopPropagation(); toggleNotifications(e.currentTarget); });
  document.addEventListener('click', (e) => {
    if (searchPopover && !e.target.closest('.popover') && !e.target.closest('#notifBtn')) closePopover();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePopover(); });
  document.getElementById('bnFab')?.addEventListener('click', quickAddForRoute);

  on('tasks', () => { updateBadges(); updateBellDot(); });
  on('data', () => { updateShell(); });
  on('net:groups', () => { updateBadges(); updateBellDot(); });
  on('settings', () => { applyTheme(); });
  on('user', () => { updateShell(); });

  window.addEventListener('hashchange', renderRoute);
  window.addEventListener('offline', () => toast('اتصال اینترنت قطع شد؛ داده‌های نمایش‌داده‌شده باقی می‌مانند و پس از اتصال همگام می‌شوند.', 'warning', { duration: 5000 }));
  window.addEventListener('online', () => { toast('اتصال اینترنت برقرار شد.', 'success', { duration: 2200 }); connectRealtime(); checkReminders(); });
  window.addEventListener('auth:expired', async () => {
    if (!state.user) return;
    if (realtime) { try { realtime.close(); } catch (_) { /* ignore */ } realtime = null; }
    setToken(''); state.user = null; state.ready = false;
    closePopover();
    toast('نشست شما منقضی شد؛ لطفاً دوباره وارد شوید.', 'warning');
    showOnboarding({ expired: true });
  });
}

function quickAddForRoute() {
  const name = currentRoute || 'dashboard';
  if (name === 'contacts') { import('./pages/contacts.js').then(m => m.openContactModal({})); return; }
  if (name === 'accounting') { import('./pages/accounting.js').then(m => m.openDocModal({})); return; }
  if (name === 'calendar') {
    pickDateTime({ value: new Date(), withTime: true, title: 'تاریخ و ساعت کار جدید' }).then(d => {
      if (d === undefined) return;
      openTaskModal({ defaults: { deadline: d || new Date() } });
    });
    return;
  }
  openTaskModal({});
}

/* ─────────────────────────  اعلان‌ها  ───────────────────────── */
function closePopover() { if (searchPopover) { searchPopover.remove(); searchPopover = null; } }

function toggleNotifications(anchor) {
  if (searchPopover) { closePopover(); return; }
  const pop = document.createElement('div');
  pop.className = 'popover';
  const now = Date.now();
  const due = state.tasks.filter(t => t.status !== 'done' && t.deadline && new Date(t.deadline).getTime() <= now + 24 * 3600_000)
    .sort((a, b) => new Date(a.deadline) - new Date(b.deadline)).slice(0, 5);
  const unreadGroups = state.netGroups.filter(g => g.unread > 0).slice(0, 4);
  const rows = [];
  for (const g of unreadGroups) {
    rows.push(`<button type="button" class="pop-item" data-nav="#/network?group=${esc(g.id)}">
      <span class="pi-ic" style="background:${esc(g.color)}22;color:${esc(g.color)}">${icon('message-circle', 16)}</span>
      <div><strong>${esc(g.name)} <span class="badge rose" style="height:18px;font-size:9px">${faDigits(g.unread)} پیام نو</span></strong>
      <small>${g.lastMessage ? `${esc(g.lastMessage.senderName)}: ${esc(g.lastMessage.text || 'پیام حذف شد')}` : 'پیام جدید'}</small></div></button>`);
  }
  for (const t of due) {
    const rel = relativeDue(t.deadline);
    rows.push(`<button type="button" class="pop-item" data-nav="#/tasks?open=${esc(t.id)}">
      <span class="pi-ic" style="background:${rel.tone === 'danger' ? 'var(--rose-soft)' : 'var(--gold-soft)'};color:${rel.tone === 'danger' ? 'var(--rose)' : 'var(--gold)'}">${icon(rel.tone === 'danger' ? 'triangle-alert' : 'clock', 16)}</span>
      <div><strong>${esc(t.title)}</strong><small>${esc(rel.text)}</small></div></button>`);
  }
  pop.innerHTML = `
    <div class="pop-head"><strong>اعلان‌ها</strong><a href="#/tasks" class="link-more" data-close-pop>همهٔ کارها ${icon('chevron-left', 14)}</a></div>
    ${rows.length ? rows.join('') : `<div class="pop-empty">${icon('bell', 22)}<br>فعلاً اعلان جدیدی ندارید.</div>`}`;
  document.body.appendChild(pop);
  const r = anchor.getBoundingClientRect();
  pop.style.top = `${Math.min(window.innerHeight - 320, r.bottom + 8)}px`;
  pop.style.left = `${Math.max(10, Math.min(window.innerWidth - 350, r.left - 300))}px`;
  pop.addEventListener('click', (e) => {
    const item = e.target.closest('[data-nav]');
    if (item) { closePopover(); navigate(item.dataset.nav); return; }
    if (e.target.closest('[data-close-pop]')) closePopover();
  });
  searchPopover = pop;
}

/* ─────────────────────────  جستجوی سراسری  ───────────────────────── */
function openGlobalSearch() {
  let query = '';
  const modal = openModal({
    title: '', size: 'md', className: 'cmdk-modal',
    body: `
      <div class="cmdk-input-wrap">${icon('search', 20)}<input id="cmdkInput" placeholder="جستجو در کارها، اشخاص، اسناد، گروه‌ها و صفحه‌ها…" autocomplete="off"></div>
      <div class="cmdk-results" id="cmdkResults"></div>`,
    footer: ''
  });
  const input = modal.wrap.querySelector('#cmdkInput');
  const results = modal.wrap.querySelector('#cmdkResults');

  function render() {
    const q = query.trim().toLowerCase();
    const groups = [];
    const navItems = Object.entries(routes).map(([key, r]) => ({ key, title: r.meta.title, sub: r.meta.subtitle, icon: 'arrow-left', nav: `#/${key}` }));
    const match = (s) => String(s || '').toLowerCase().includes(q);
    if (!q) {
      groups.push({ label: 'صفحه‌ها', items: navItems });
    } else {
      const tasks = state.tasks.filter(t => match(t.title) || match(t.notes)).slice(0, 6).map(t => ({
        title: t.title, sub: t.deadline ? relativeDue(t.deadline, { done: t.status === 'done' }).text : 'بدون سررسید', icon: 'list-checks', nav: `#/tasks?open=${t.id}`
      }));
      const contacts = state.contacts.filter(c => match(c.name) || match(c.company) || match(c.position) || c.phones?.some(match) || c.keywords?.some(match)).slice(0, 6).map(c => ({
        title: c.name, sub: [c.company, c.position].filter(Boolean).join(' • ') || 'شخص', icon: 'user-round', nav: `#/contacts?open=${c.id}`
      }));
      const docs = state.documents.filter(d => match(d.description) || String(d.number) === q).slice(0, 5).map(d => ({
        title: `سند ${faDigits(d.number)} — ${d.description}`, sub: formatJalali(new Date(d.date + 'T00:00:00')), icon: 'receipt', nav: `#/accounting?open=${d.id}`
      }));
      const nets = state.netGroups.filter(g => match(g.name) || match(g.code)).slice(0, 5).map(g => ({
        title: g.name, sub: `گروه شبکه • کد ${g.code}`, icon: 'messages-square', nav: `#/network?group=${g.id}`
      }));
      const pages = navItems.filter(n => match(n.title));
      if (tasks.length) groups.push({ label: 'کارها', items: tasks });
      if (contacts.length) groups.push({ label: 'اشخاص', items: contacts });
      if (docs.length) groups.push({ label: 'اسناد حسابداری', items: docs });
      if (nets.length) groups.push({ label: 'گروه‌های شبکه', items: nets });
      if (pages.length) groups.push({ label: 'صفحه‌ها', items: pages });
    }
    if (!groups.length) {
      results.innerHTML = `<div class="cmdk-empty">${icon('search', 24)}<br>چیزی با «${esc(query)}» پیدا نشد.</div>`;
      return;
    }
    results.innerHTML = groups.map(g => `
      <div class="cmdk-group-label">${esc(g.label)}</div>
      ${g.items.map(it => `<button type="button" class="cmdk-item" data-nav="${esc(it.nav)}">
        <span class="ci">${icon(it.icon, 16)}</span>
        <span class="cmdk-item-main"><strong>${esc(it.title)}</strong><small>${esc(it.sub || '')}</small></span>
        ${icon('chevron-left', 15)}
      </button>`).join('')}`).join('');
  }
  input.addEventListener('input', () => { query = input.value; render(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const first = results.querySelector('.cmdk-item'); if (first) { e.preventDefault(); modal.close(); navigate(first.dataset.nav); } }
    if (e.key === 'ArrowDown') { e.preventDefault(); const items = [...results.querySelectorAll('.cmdk-item')]; const cur = document.activeElement; const i = items.indexOf(cur); items[Math.min(items.length - 1, i + 1)]?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); const items = [...results.querySelectorAll('.cmdk-item')]; const cur = document.activeElement; const i = items.indexOf(cur); if (i <= 0) input.focus(); else items[i - 1].focus(); }
  });
  results.addEventListener('click', (e) => {
    const it = e.target.closest('[data-nav]');
    if (it) { modal.close(); navigate(it.dataset.nav); }
  });
  render();
  setTimeout(() => input.focus(), 50);
}

/* ─────────────────────────  شبکهٔ زنده (SSE)  ───────────────────────── */
function playDing() {
  if (!state.settings.sound) return;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = 880;
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.35);
    o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.38);
    setTimeout(() => ctx.close().catch(() => {}), 600);
  } catch (_) { /* ignore */ }
}

function handleRealtime(msg) {
  if (!msg || !msg.type) return;
  if (msg.type === 'groups') {
    clearTimeout(realtimeReloadTimer);
    realtimeReloadTimer = setTimeout(() => { reloadNetGroups().catch(() => {}); }, 120);
    return;
  }
  if (msg.type === 'presence') {
    state.online[msg.groupId] = msg.online || [];
    window.dispatchEvent(new CustomEvent('net:presence', { detail: msg }));
    return;
  }
  if (msg.type === 'group_deleted') {
    reloadNetGroups().catch(() => {});
    window.dispatchEvent(new CustomEvent('net:event', { detail: msg }));
    return;
  }
  if (msg.type === 'message' || msg.type === 'message_edit' || msg.type === 'message_delete') {
    const g = state.netGroups.find(x => x.id === msg.groupId);
    if (g && msg.message) {
      g.lastMessage = { ...msg.message };
      if (msg.type === 'message') {
        const isOwn = msg.message.userId === state.user.id;
        const activeHere = currentRoute === 'network' && state.activeGroupId === msg.groupId && !document.hidden;
        if (!isOwn && !activeHere) {
          g.unread = (g.unread || 0) + 1;
          toast(`${msg.message.senderName}: ${msg.message.text.slice(0, 70)}${msg.message.text.length > 70 ? '…' : ''}`, 'info', { title: `پیام جدید در «${g.name}»`, duration: 5000 });
          playDing();
        }
      }
      emit('net:groups');
      updateBellDot();
    } else if (msg.type === 'message' && msg.message && msg.message.userId !== state.user.id) {
      reloadNetGroups().catch(() => {});
    }
    window.dispatchEvent(new CustomEvent('net:event', { detail: msg }));
    return;
  }
  if (msg.type === 'member_join' || msg.type === 'member_leave' || msg.type === 'group_update' || msg.type === 'net_task') {
    window.dispatchEvent(new CustomEvent('net:event', { detail: msg }));
    if (msg.type === 'member_join' || msg.type === 'member_leave') reloadNetGroups().catch(() => {});
  }
}

function connectRealtime() {
  if (realtime) { try { realtime.close(); } catch (_) { /* ignore */ } realtime = null; }
  const token = getToken();
  if (!token || typeof EventSource === 'undefined') return;
  realtime = new EventSource('/api/net/stream?token=' + encodeURIComponent(token));
  realtime.addEventListener('net', (ev) => {
    try { handleRealtime(JSON.parse(ev.data)); } catch (err) { console.warn('sse parse', err); }
  });
  realtime.onerror = () => { /* اتصال خودکار توسط مرورگر برقرار می‌شود */ };
}

/* ─────────────────────────  یادآورها  ───────────────────────── */
const NOTIFIED_KEY = 'yadavar_notified_v1';
function readNotified() {
  try { return JSON.parse(localStorage.getItem(NOTIFIED_KEY) || '{}'); } catch (_) { return {}; }
}
function writeNotified(obj) {
  try {
    const keys = Object.keys(obj);
    if (keys.length > 400) { for (const k of keys.slice(0, keys.length - 300)) delete obj[k]; }
    localStorage.setItem(NOTIFIED_KEY, JSON.stringify(obj));
  } catch (_) { /* ignore */ }
}
function checkReminders() {
  if (!state.ready || !state.user) return;
  const now = Date.now();
  const notified = readNotified();
  const dueList = [];
  for (const t of state.tasks) {
    if (t.status === 'done' || !t.deadline) continue;
    const dl = new Date(t.deadline).getTime();
    if (Number.isNaN(dl)) continue;
    const trigger = dl - (Number(t.reminderMinutes) || 0) * 60000;
    const key = `${t.id}:${t.deadline}:${t.reminderMinutes}`;
    if (now >= trigger && now - trigger <= 6 * 3600_000 && !notified[key]) {
      notified[key] = now;
      dueList.push(t);
    }
  }
  if (!dueList.length) return;
  writeNotified(notified);
  const names = dueList.slice(0, 3).map(t => `«${t.title}»`).join('، ');
  const text = dueList.length === 1 ? `${names} — ${relativeDue(dueList[0].deadline).text}` : `${names}${dueList.length > 3 ? ` و ${faDigits(dueList.length - 3)} مورد دیگر` : ''}`;
  toast(text, 'warning', { title: dueList.length === 1 ? 'یادآوری سررسید' : `${faDigits(dueList.length)} یادآور نیاز به توجه دارد`, duration: 8000 });
  if (state.settings.notifications && 'Notification' in window && Notification.permission === 'granted') {
    try {
      const n = new Notification(dueList.length === 1 ? `⏰ ${dueList[0].title}` : `⏰ ${faDigits(dueList.length)} یادآور نیاز به توجه دارد`, { body: text, tag: 'yadavar-reminder', icon: '/icons/icon-192.png' });
      n.onclick = () => { window.focus(); navigate('#/tasks'); };
    } catch (_) { /* ignore */ }
  }
  updateBellDot();
}
function startReminderLoop() {
  if (reminderTimer) clearInterval(reminderTimer);
  setTimeout(checkReminders, 3500);
  reminderTimer = setInterval(checkReminders, 30000);
}

/* ─────────────────────────  راه‌اندازی  ───────────────────────── */
async function init() {
  applyTheme();
  updateTopDate();
  setInterval(updateTopDate, 60000);
  bindShell();
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => { /* آفلاین اختیاری است */ }); });
  }
  const ok = await tryRestoreSession();
  document.getElementById('boot-screen')?.classList.add('hide');
  if (!ok) {
    document.getElementById('view').innerHTML = '';
    showOnboarding({});
    return;
  }
  try {
    await afterAuth();
  } catch (err) {
    console.error(err);
    toast(err.message || 'بارگذاری داده‌ها ناموفق بود.', 'error');
    showOnboarding({ expired: true });
  }
}

document.addEventListener('DOMContentLoaded', init);
