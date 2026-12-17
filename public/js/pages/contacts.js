import { state, createContact, updateContact, deleteContact } from '../store.js';
import { icon } from '../icons.js';
import { openModal, confirmDialog, toast, emptyState, setLoading } from '../ui.js';
import { pickDateTime } from '../datepicker.js';
import { docTotal } from '../accounting.js';
import { formatJalali, formatToman, formatNum, esc, faDigits, initials, relativeDue, formatDayKeyJalali, dayKey, sortTasks } from '../utils.js';
import { dayKey as jDayKey } from '../jalali.js';

let ui = { search: '', type: '', sort: 'recent' };
let rootEl = null;
const AVATAR_COLORS = ['#0f6b57', '#3f7cac', '#7c5cbf', '#d95d6a', '#e08a2e', '#2f8f6b', '#5b6b73'];
function contactColor(c) { let h = 0; for (const ch of String(c.name || '')) h = (h * 31 + ch.codePointAt(0)) >>> 0; return AVATAR_COLORS[h % AVATAR_COLORS.length]; }

function allTypes() {
  const set = new Set();
  for (const c of state.contacts) for (const t of c.types || []) set.add(t);
  return [...set];
}
function contactTasks(id) { return state.tasks.filter(t => t.contactId === id); }
function contactDocs(id) { return state.documents.filter(d => d.contactId === id); }
function commissionTotal(c) { return (c.commissions || []).reduce((s, x) => s + (Number(x.amount) || 0), 0); }

function filtered() {
  const q = ui.search.trim().toLowerCase();
  let list = state.contacts.filter(c => {
    if (ui.type && !(c.types || []).includes(ui.type)) return false;
    if (!q) return true;
    const hay = [c.name, c.company, c.position, ...(c.types || []), ...(c.keywords || []), ...(c.phones || []), ...(c.addresses || []), ...(c.notes || [])].join(' ').toLowerCase();
    return hay.includes(q);
  });
  if (ui.sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name, 'fa'));
  else if (ui.sort === 'company') list.sort((a, b) => (a.company || '').localeCompare(b.company || '', 'fa'));
  else if (ui.sort === 'commission') list.sort((a, b) => commissionTotal(b) - commissionTotal(a));
  else list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return list;
}

function rowHtml(c) {
  const tasks = contactTasks(c.id);
  const openTasks = tasks.filter(t => t.status !== 'done').length;
  const docs = contactDocs(c.id);
  const totalDocs = docs.reduce((s, d) => s + docTotal(d), 0);
  const firstPhone = (c.phones || [])[0] || '';
  return `
    <tr data-id="${esc(c.id)}">
      <td>
        <div class="cell-person">
          <span class="avatar sm" style="background:${esc(contactColor(c))}">${esc(initials(c.name))}</span>
          <div><strong>${esc(c.name)}</strong><small>${esc(c.company || 'بدون شرکت')}</small></div>
        </div>
      </td>
      <td>${esc(c.position || '—')}</td>
      <td>
        <div class="chips">
          ${(c.types || []).slice(0, 2).map(t => `<span class="tag-chip primary">${esc(t)}</span>`).join('')}
          ${(c.keywords || []).slice(0, 2).map(k => `<span class="tag-chip">${esc(k)}</span>`).join('')}
          ${(c.types || []).length + (c.keywords || []).length > 4 ? `<span class="tag-chip">+${faDigits((c.types || []).length + (c.keywords || []).length - 4)}</span>` : ''}
          ${!(c.types || []).length && !(c.keywords || []).length ? '<span class="cell-sub">بدون برچسب</span>' : ''}
        </div>
      </td>
      <td class="num">${firstPhone ? `<span style="direction:ltr;display:inline-block;font-weight:500">${esc(faDigits(firstPhone))}</span>${(c.phones || []).length > 1 ? `<small class="cell-sub">+${faDigits((c.phones || []).length - 1)} شماره</small>` : ''}` : '<span class="cell-sub">—</span>'}</td>
      <td class="num">${c.commissionPercent ? `${faDigits(c.commissionPercent)}٪` : '—'}</td>
      <td>
        <span class="badge ${openTasks ? 'gold' : 'muted'}">${icon('list-checks', 12)} ${faDigits(openTasks)} کار باز</span>
        ${totalDocs ? `<small class="cell-sub">${esc(formatToman(totalDocs, { short: true }))} گردش</small>` : ''}
      </td>
      <td>
        <div class="row-actions">
          <button type="button" class="icon-btn sm" data-act="view" title="جزئیات">${icon('eye', 15)}</button>
          <button type="button" class="icon-btn sm" data-act="edit" title="ویرایش">${icon('pencil', 15)}</button>
          <button type="button" class="icon-btn sm danger" data-act="delete" title="حذف">${icon('trash-2', 15)}</button>
        </div>
      </td>
    </tr>`;
}

function cardHtml(c) {
  const tasks = contactTasks(c.id).filter(t => t.status !== 'done').length;
  const firstPhone = (c.phones || [])[0] || '';
  return `
    <div class="contact-card-m" data-id="${esc(c.id)}">
      <div class="cc-top">
        <span class="avatar sm" style="background:${esc(contactColor(c))}">${esc(initials(c.name))}</span>
        <div class="cc-main"><strong>${esc(c.name)}</strong><small>${esc([c.position, c.company].filter(Boolean).join(' • ') || 'بدون سمت')}</small></div>
        <button type="button" class="icon-btn sm" data-act="view">${icon('eye', 15)}</button>
        <button type="button" class="icon-btn sm" data-act="edit">${icon('pencil', 15)}</button>
      </div>
      <div class="cc-meta">
        ${(c.types || []).map(t => `<span class="tag-chip primary">${esc(t)}</span>`).join('')}
        ${(c.keywords || []).slice(0, 2).map(k => `<span class="tag-chip">${esc(k)}</span>`).join('')}
        ${firstPhone ? `<span class="tag-chip blue" style="direction:ltr">${esc(faDigits(firstPhone))}</span>` : ''}
        ${tasks ? `<span class="tag-chip gold">${faDigits(tasks)} کار باز</span>` : ''}
      </div>
    </div>`;
}

function pageHtml() {
  const list = filtered();
  const types = allTypes();
  const total = state.contacts.length;
  const customers = state.contacts.filter(c => (c.types || []).some(t => t.includes('مشتری'))).length;
  const suppliers = state.contacts.filter(c => (c.types || []).some(t => t.includes('تأمین') || t.includes('فروشنده'))).length;
  const commissionSum = state.contacts.reduce((s, c) => s + commissionTotal(c), 0);
  return `
    <div class="page-head">
      <div class="page-head-text">
        <h2>اشخاص و مشتریان</h2>
        <p>دفترچهٔ تماس هوشمند؛ مشتریان، همکاران و تأمین‌کنندگان را یک‌جا مدیریت کنید.</p>
      </div>
      <div class="page-head-actions">
        <button type="button" class="btn btn-ghost" data-act="bulk-sms">${icon('megaphone', 17)} پیام گروهی</button>
        <button type="button" class="btn btn-outline" data-act="export">${icon('download', 17)} خروجی CSV</button>
        <button type="button" class="btn btn-primary" data-act="new">${icon('plus', 18)} شخص جدید</button>
      </div>
    </div>

    <div class="mini-stats">
      <div class="mini-stat"><span class="stat-ic primary">${icon('users', 18)}</span><div><small>کل اشخاص</small><strong>${faDigits(total)}</strong></div></div>
      <div class="mini-stat"><span class="stat-ic blue">${icon('user-check', 18)}</span><div><small>مشتریان</small><strong>${faDigits(customers)}</strong></div></div>
      <div class="mini-stat"><span class="stat-ic gold">${icon('briefcase', 18)}</span><div><small>تأمین‌کنندگان</small><strong>${faDigits(suppliers)}</strong></div></div>
      <div class="mini-stat"><span class="stat-ic violet">${icon('gift', 18)}</span><div><small>مجموع پورسانت‌ها</small><strong style="font-size:14px">${esc(formatToman(commissionSum, { short: true }))}</strong></div></div>
    </div>

    <div class="card table-card">
      <div class="toolbar" style="padding:14px 16px 4px;margin-bottom:4px">
        <div class="search-box">
          ${icon('search', 17)}
          <input type="search" class="input" id="ctSearch" placeholder="جستجو در نام، شرکت، شماره، کلیدواژه…" value="${esc(ui.search)}" autocomplete="off">
        </div>
        <select class="input" id="ctType" style="width:auto;height:40px;font-size:12.5px" aria-label="فیلتر نوع">
          <option value="">همهٔ نوع‌ها</option>
          ${types.map(t => `<option value="${esc(t)}" ${ui.type === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}
        </select>
        <div class="toolbar-spacer"></div>
        <select class="input" id="ctSort" style="width:auto;height:40px;font-size:12.5px" aria-label="مرتب‌سازی">
          <option value="recent" ${ui.sort === 'recent' ? 'selected' : ''}>جدیدترین</option>
          <option value="name" ${ui.sort === 'name' ? 'selected' : ''}>نام (الفبا)</option>
          <option value="company" ${ui.sort === 'company' ? 'selected' : ''}>شرکت (الفبا)</option>
          <option value="commission" ${ui.sort === 'commission' ? 'selected' : ''}>بیشترین پورسانت</option>
        </select>
        <span class="badge muted" id="ctCount">${faDigits(list.length)} نفر</span>
      </div>
      <div id="ctArea"></div>
    </div>`;
}

function listAreaHtml() {
  const list = filtered();
  if (!list.length) {
    if (!state.contacts.length) {
      return emptyState({
        iconName: 'users', title: 'هنوز شخصی ثبت نکرده‌اید',
        text: 'مشتریان، همکاران و تأمین‌کنندگان را اضافه کنید تا کارها و اسناد حسابداری را به آن‌ها متصل کنید.',
        action: `<button type="button" class="btn btn-primary" data-act="new">${icon('plus', 17)} افزودن اولین شخص</button>`
      });
    }
    return emptyState({ iconName: 'search', title: 'شخصی با این مشخصات پیدا نشد', text: 'عبارت جستجو یا فیلتر نوع را تغییر دهید.', action: `<button type="button" class="btn btn-outline btn-sm" data-act="reset">${icon('rotate-ccw', 15)} پاک‌کردن فیلترها</button>` });
  }
  return `
    <div class="table-wrap">
      <table class="data-table">
        <thead><tr><th>شخص / شرکت</th><th>سمت</th><th>نوع و کلیدواژه</th><th>تماس</th><th>پورسانت</th><th>وضعیت</th><th style="text-align:end">اقدامات</th></tr></thead>
        <tbody>${list.map(rowHtml).join('')}</tbody>
      </table>
    </div>
    <div class="mobile-cards">${list.map(cardHtml).join('')}</div>`;
}

function bindArea() {
  const area = rootEl.querySelector('#ctArea');
  area.innerHTML = listAreaHtml();
  const cnt = rootEl.querySelector('#ctCount');
  if (cnt) cnt.textContent = `${faDigits(filtered().length)} نفر`;
  area.querySelectorAll('[data-act]').forEach(el => {
    const act = el.dataset.act;
    const holder = el.closest('[data-id]');
    const id = holder ? holder.dataset.id : null;
    if (act === 'new') el.addEventListener('click', () => openContactModal({ onSaved: refresh }));
    if (act === 'reset') el.addEventListener('click', () => { ui = { search: '', type: '', sort: 'recent' }; rootEl.querySelector('#ctSearch').value = ''; rootEl.querySelector('#ctType').value = ''; rootEl.querySelector('#ctSort').value = 'recent'; refresh(); });
    if (!id) return;
    const c = state.contacts.find(x => x.id === id);
    if (!c) return;
    if (act === 'view') el.addEventListener('click', () => openContactDetail(c.id, refresh));
    if (act === 'edit') el.addEventListener('click', (e) => { e.stopPropagation(); openContactModal({ contact: c, onSaved: refresh }); });
    if (act === 'delete') el.addEventListener('click', async (e) => {
      e.stopPropagation();
      const ok = await confirmDialog({ title: `حذف «${esc(c.name)}»؟`, message: 'اطلاعات این شخص حذف می‌شود. کارها و اسناد مرتبط حفظ می‌شوند اما اتصال آن‌ها قطع خواهد شد.', confirmText: 'حذف شخص', danger: true, iconName: 'trash-2' });
      if (!ok) return;
      try { await deleteContact(c.id); toast('شخص حذف شد.', 'info'); refresh(); } catch (err) { toast(err.message, 'error'); }
    });
  });
  area.querySelectorAll('tr[data-id], .contact-card-m[data-id]').forEach(row => {
    row.addEventListener('dblclick', () => openContactDetail(row.dataset.id, refresh));
  });
}

function refresh() {
  if (!rootEl) return;
  bindArea();
  const types = allTypes();
  const sel = rootEl.querySelector('#ctType');
  const cur = ui.type;
  sel.innerHTML = `<option value="">همهٔ نوع‌ها</option>${types.map(t => `<option value="${esc(t)}" ${cur === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}`;
}

export async function render(root, params = {}) {
  rootEl = root;
  ui = { search: '', type: '', sort: 'recent' };
  root.innerHTML = pageHtml();
  bindArea();
  root.querySelector('#ctSearch').addEventListener('input', (e) => { ui.search = e.target.value; bindArea(); });
  root.querySelector('#ctType').addEventListener('change', (e) => { ui.type = e.target.value; bindArea(); });
  root.querySelector('#ctSort').addEventListener('change', (e) => { ui.sort = e.target.value; bindArea(); });
  root.querySelector('[data-act="new"]').addEventListener('click', () => openContactModal({ onSaved: refresh }));
  root.querySelector('[data-act="export"]').addEventListener('click', exportCsv);
  root.querySelector('[data-act="bulk-sms"]').addEventListener('click', () => openBulkSms(filtered().length ? filtered() : state.contacts));
  if (params.open) {
    const c = state.contacts.find(x => x.id === params.open);
    if (c) setTimeout(() => openContactDetail(c.id, refresh), 60);
  }
  return () => { rootEl = null; };
}

/* ─────────────  خروجی CSV  ───────────── */
function exportCsv() {
  const list = filtered();
  if (!list.length) { toast('شخصی برای خروجی وجود ندارد.', 'warning'); return; }
  const header = ['نام', 'شرکت', 'سمت', 'نوع‌ها', 'کلیدواژه‌ها', 'شماره‌ها', 'آدرس‌ها', 'درصد پورسانت', 'تاریخ شروع همکاری', 'تاریخ تولد', 'توضیحات', 'پورسانت‌ها'];
  const rows = list.map(c => [
    c.name, c.company, c.position, (c.types || []).join('|'), (c.keywords || []).join('|'), (c.phones || []).join('|'),
    (c.addresses || []).join('|'), c.commissionPercent || '', c.startDate || '', c.birthDate || '',
    (c.notes || []).join('|'), (c.commissions || []).map(x => `${x.title}:${x.amount}`).join('|')
  ]);
  const csv = '\uFEFF' + [header, ...rows].map(r => r.map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `yadavar-contacts-${dayKey(new Date())}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast(`${faDigits(list.length)} شخص در فایل CSV ذخیره شد.`, 'success');
}

/* ─────────────  ورودی‌های چیپ و لیست پویا  ───────────── */
function setupChips(wrap, initial, suggestions = [], cls = 'primary') {
  const values = [...(initial || [])];
  const input = wrap.querySelector('input');
  const paint = () => {
    wrap.querySelectorAll('.tag-chip').forEach(n => n.remove());
    values.forEach((v, i) => {
      const chip = document.createElement('span');
      chip.className = `tag-chip ${cls}`;
      chip.innerHTML = `${esc(v)} <button type="button" class="chip-remove" data-i="${i}" aria-label="حذف">${icon('x', 11)}</button>`;
      wrap.insertBefore(chip, input);
    });
  };
  const add = (raw) => {
    const parts = String(raw).split(/[،,]/).map(s => s.trim()).filter(Boolean);
    for (const p of parts) if (!values.includes(p)) values.push(p.slice(0, 60));
    input.value = ''; paint();
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); if (input.value.trim()) add(input.value); }
    else if (e.key === 'Backspace' && !input.value && values.length) { values.pop(); paint(); }
  });
  input.addEventListener('blur', () => { if (input.value.trim()) add(input.value); });
  wrap.addEventListener('click', (e) => {
    const rm = e.target.closest('.chip-remove');
    if (rm) { values.splice(Number(rm.dataset.i), 1); paint(); input.focus(); }
    else if (e.target === wrap) input.focus();
  });
  paint();
  void suggestions;
  return { get: () => [...values] };
}

function setupDynList(container, values, placeholder, type = 'text') {
  container.innerHTML = '';
  const addRow = (val = '') => {
    const row = document.createElement('div');
    row.className = 'dyn-row';
    row.innerHTML = `<input class="input" type="${type}" placeholder="${esc(placeholder)}" value="${esc(val)}" ${type === 'number' ? 'min="0" step="any"' : ''}><button type="button" class="icon-btn sm danger" data-remove aria-label="حذف">${icon('x', 15)}</button>`;
    row.querySelector('[data-remove]').addEventListener('click', () => {
      if (container.children.length > 1) row.remove(); else row.querySelector('input').value = '';
    });
    container.appendChild(row);
  };
  (values && values.length ? values : ['']).forEach(v => addRow(v));
  return {
    add: () => { addRow(''); container.lastElementChild?.querySelector('input')?.focus(); },
    get: () => [...container.querySelectorAll('input')].map(i => i.value.trim()).filter(Boolean)
  };
}

/* ─────────────  فرم شخص  ───────────── */
export function openContactModal({ contact = null, onSaved = null } = {}) {
  const editing = !!contact;
  let startDate = contact ? contact.startDate : null;
  let birthDate = contact ? contact.birthDate : null;
  const companies = [...new Set(state.contacts.map(c => c.company).filter(Boolean))];
  const positions = [...new Set(state.contacts.map(c => c.position).filter(Boolean))];
  const allTypeVals = allTypes();
  const allKeywords = [...new Set(state.contacts.flatMap(c => c.keywords || []))];

  const modal = openModal({
    title: editing ? 'ویرایش شخص' : 'شخص جدید',
    subtitle: 'اطلاعات تماس، دسته‌بندی و پورسانت‌ها را کامل کنید',
    size: 'lg',
    className: 'contact-modal',
    body: `
      <form id="ctForm" class="form-grid" novalidate>
        <div class="section-title field-full">${icon('user-round', 15)} اطلاعات اصلی</div>
        <div class="field">
          <label class="field-label" for="cfCompany">نام شرکت / مجموعه</label>
          <input class="input" id="cfCompany" list="cfCompanyList" maxlength="160" placeholder="مثلاً: آرمان تجارت" value="${esc(contact ? contact.company : '')}">
          <datalist id="cfCompanyList">${companies.map(c => `<option value="${esc(c)}"></option>`).join('')}</datalist>
        </div>
        <div class="field">
          <label class="field-label" for="cfName">نام شخص <span class="req">*</span></label>
          <input class="input" id="cfName" maxlength="160" placeholder="مثلاً: رضا رضایی" value="${esc(contact ? contact.name : '')}">
          <div class="field-error" id="cfNameErr" hidden>نام شخص یا نام شرکت را وارد کنید.</div>
        </div>
        <div class="field">
          <label class="field-label" for="cfPosition">سمت</label>
          <input class="input" id="cfPosition" list="cfPosList" maxlength="120" placeholder="مثلاً: مدیرعامل" value="${esc(contact ? contact.position : '')}">
          <datalist id="cfPosList">${positions.map(c => `<option value="${esc(c)}"></option>`).join('')}</datalist>
        </div>
        <div class="field">
          <label class="field-label" for="cfPct">درصد پورسانت / کارپردازی</label>
          <input class="input" id="cfPct" type="number" min="0" max="100" step="0.1" placeholder="۰" value="${contact && contact.commissionPercent ? contact.commissionPercent : ''}">
        </div>
        <div class="field field-full">
          <span class="field-label">${icon('tag', 15)} نوع شخص <small>(مثلاً مشتری، تأمین‌کننده، همکار)</small></span>
          <div class="chip-input-wrap" id="cfTypes"><input type="text" placeholder="بنویسید و Enter بزنید…" list="cfTypesList" aria-label="نوع شخص"></div>
          <datalist id="cfTypesList">${allTypeVals.map(t => `<option value="${esc(t)}"></option>`).join('')}</datalist>
        </div>
        <div class="field field-full">
          <span class="field-label">${icon('hash', 15)} کلیدواژه‌ها <small>(برای جستجو و گزارش‌گیری)</small></span>
          <div class="chip-input-wrap" id="cfKeywords"><input type="text" placeholder="مثلاً قرارداد، پروژه…" list="cfKwList" aria-label="کلیدواژه"></div>
          <datalist id="cfKwList">${allKeywords.map(t => `<option value="${esc(t)}"></option>`).join('')}</datalist>
        </div>

        <div class="section-title field-full">${icon('calendar', 15)} تاریخ‌ها</div>
        <div class="field">
          <span class="field-label">تاریخ شروع همکاری</span>
          <button type="button" class="input date-btn" id="cfStartBtn"><span class="date-btn-ic">${icon('calendar', 17)}</span><span class="date-btn-text" id="cfStartText"></span>${icon('chevron-down', 16, 'date-btn-chev')}</button>
        </div>
        <div class="field">
          <span class="field-label">تاریخ تولد</span>
          <button type="button" class="input date-btn" id="cfBirthBtn"><span class="date-btn-ic">${icon('calendar', 17)}</span><span class="date-btn-text" id="cfBirthText"></span>${icon('chevron-down', 16, 'date-btn-chev')}</button>
        </div>

        <div class="section-title field-full">${icon('phone', 15)} شماره تماس‌ها</div>
        <div class="field field-full">
          <div class="dyn-list" id="cfPhones"></div>
          <button type="button" class="btn btn-soft btn-xs dyn-add" data-add="phones">${icon('plus', 14)} افزودن شماره</button>
        </div>

        <div class="section-title field-full">${icon('map-pin', 15)} آدرس‌ها</div>
        <div class="field field-full">
          <div class="dyn-list" id="cfAddresses"></div>
          <button type="button" class="btn btn-soft btn-xs dyn-add" data-add="addresses">${icon('plus', 14)} افزودن آدرس</button>
        </div>

        <div class="section-title field-full">${icon('gift', 15)} اشانتیون و پورسانت‌ها</div>
        <div class="field field-full">
          <div class="dyn-list" id="cfCommissions"></div>
          <button type="button" class="btn btn-soft btn-xs dyn-add" data-add="commissions">${icon('plus', 14)} افزودن مورد</button>
        </div>

        <div class="section-title field-full">${icon('file-text', 15)} توضیحات</div>
        <div class="field field-full">
          <div class="dyn-list" id="cfNotes"></div>
          <button type="button" class="btn btn-soft btn-xs dyn-add" data-add="notes">${icon('plus', 14)} افزودن یادداشت</button>
        </div>
      </form>`,
    footer: `
      <span class="field-hint">${icon('info', 14)} فیلدهای ستاره‌دار الزامی هستند.</span>
      <div class="modal-actions">
        <button type="button" class="btn btn-ghost" data-modal-close>انصراف</button>
        <button type="button" class="btn btn-primary" id="cfSave">${icon('check', 18)} ${editing ? 'ذخیره تغییرات' : 'افزودن شخص'}</button>
      </div>`
  });
  const $ = (s) => modal.wrap.querySelector(s);

  const typesCtl = setupChips($('#cfTypes'), contact ? contact.types : [], allTypeVals);
  const kwCtl = setupChips($('#cfKeywords'), contact ? contact.keywords : [], allKeywords, 'violet');
  const phoneList = setupDynList($('#cfPhones'), contact ? contact.phones : [], 'مثلاً 09123456789', 'tel');
  const addrList = setupDynList($('#cfAddresses'), contact ? contact.addresses : [], 'آدرس کامل…');
  const noteList = setupDynList($('#cfNotes'), contact ? contact.notes : [], 'یادداشت…');
  setupCommissions($('#cfCommissions'), contact ? contact.commissions : []);

  function setupCommissions(container, items) {
    container.innerHTML = '';
    const addRow = (item = {}) => {
      const row = document.createElement('div');
      row.className = 'commission-row';
      row.innerHTML = `
        <input class="input" data-k="title" placeholder="عنوان (مثلاً پورسانت قرارداد)" value="${esc(item.title || '')}">
        <input class="input" data-k="amount" type="number" min="0" step="any" placeholder="مبلغ (تومان)" value="${item.amount || ''}">
        <input class="input" data-k="note" placeholder="توضیح کوتاه" value="${esc(item.note || '')}">
        <button type="button" class="icon-btn sm danger" data-remove aria-label="حذف">${icon('x', 15)}</button>`;
      row.querySelector('[data-remove]').addEventListener('click', () => {
        if (container.children.length > 1) row.remove(); else row.querySelectorAll('input').forEach(i => { i.value = ''; });
      });
      container.appendChild(row);
    };
    (items && items.length ? items : [{}]).forEach(addRow);
    return { add: () => { addRow({}); container.lastElementChild?.querySelector('input')?.focus(); } };
  }

  modal.wrap.querySelectorAll('[data-add]').forEach(btn => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.add;
      if (k === 'phones') phoneList.add();
      else if (k === 'addresses') addrList.add();
      else if (k === 'notes') noteList.add();
      else if (k === 'commissions') { const c = $('#cfCommissions'); const row = document.createElement('div'); row.className = 'commission-row'; row.innerHTML = `<input class="input" data-k="title" placeholder="عنوان (مثلاً پورسانت قرارداد)"><input class="input" data-k="amount" type="number" min="0" step="any" placeholder="مبلغ (تومان)"><input class="input" data-k="note" placeholder="توضیح کوتاه"><button type="button" class="icon-btn sm danger" data-remove aria-label="حذف">${icon('x', 15)}</button>`; row.querySelector('[data-remove]').addEventListener('click', () => { if (c.children.length > 1) row.remove(); else row.querySelectorAll('input').forEach(i => { i.value = ''; }); }); c.appendChild(row); row.querySelector('input').focus(); }
    });
  });

  function renderDates() {
    const st = $('#cfStartText'), bt = $('#cfBirthText');
    st.textContent = startDate ? formatJalali(new Date(startDate + 'T00:00:00'), { withYear: true }) : 'انتخاب تاریخ';
    st.classList.toggle('placeholder', !startDate);
    bt.textContent = birthDate ? formatJalali(new Date(birthDate + 'T00:00:00'), { withYear: true }) : 'انتخاب تاریخ';
    bt.classList.toggle('placeholder', !birthDate);
  }
  renderDates();
  $('#cfStartBtn').addEventListener('click', async () => {
    const picked = await pickDateTime({ value: startDate ? new Date(startDate + 'T00:00:00') : null, withTime: false, title: 'تاریخ شروع همکاری' });
    if (picked === undefined) return;
    startDate = picked ? dayKey(picked) : null; renderDates();
  });
  $('#cfBirthBtn').addEventListener('click', async () => {
    const picked = await pickDateTime({ value: birthDate ? new Date(birthDate + 'T00:00:00') : null, withTime: false, title: 'تاریخ تولد' });
    if (picked === undefined) return;
    birthDate = picked ? dayKey(picked) : null; renderDates();
  });
  $('#cfName').addEventListener('input', () => { $('#cfNameErr').hidden = true; });

  const save = async () => {
    const name = $('#cfName').value.trim(), company = $('#cfCompany').value.trim();
    if (!name && !company) { $('#cfNameErr').hidden = false; $('#cfName').classList.add('invalid'); $('#cfName').focus(); return; }
    const commissions = [...$('#cfCommissions').querySelectorAll('.commission-row')].map(r => ({
      title: r.querySelector('[data-k="title"]').value.trim(),
      amount: Number(r.querySelector('[data-k="amount"]').value) || 0,
      note: r.querySelector('[data-k="note"]').value.trim()
    })).filter(x => x.title || x.amount);
    const payload = {
      company, name: name || company, position: $('#cfPosition').value.trim(),
      types: typesCtl.get(), keywords: kwCtl.get(), startDate, birthDate,
      commissionPercent: Number($('#cfPct').value) || 0,
      phones: phoneList.get(), addresses: addrList.get(), notes: noteList.get(), commissions
    };
    const btn = $('#cfSave'); setLoading(btn, true, 'در حال ذخیره…');
    try {
      const saved = editing ? await updateContact(contact.id, payload) : await createContact(payload);
      modal.close();
      toast(editing ? 'اطلاعات شخص ویرایش شد.' : 'شخص جدید اضافه شد.', 'success');
      if (onSaved) onSaved(saved);
    } catch (err) { setLoading(btn, false); toast(err.message || 'ذخیره ناموفق بود.', 'error'); }
  };
  $('#cfSave').addEventListener('click', save);
  $('#ctForm').addEventListener('submit', (e) => { e.preventDefault(); save(); });
  return modal;
}

/* ─────────────  جزئیات شخص  ───────────── */
export function openContactDetail(id, onChanged) {
  const c = state.contacts.find(x => x.id === id);
  if (!c) return;
  const tasks = sortTasks(contactTasks(c.id));
  const docs = contactDocs(c.id);
  const totalCommission = commissionTotal(c);
  const docDebit = docs.reduce((s, d) => s + docTotal(d), 0);
  const modal = openModal({
    title: 'پروفایل شخص', size: 'md', className: 'contact-detail-modal',
    body: `
      <div class="contact-detail-head">
        <span class="avatar lg" style="background:${esc(contactColor(c))}">${esc(initials(c.name))}</span>
        <div style="flex:1;min-width:0">
          <h3>${esc(c.name)}</h3>
          <p>${esc([c.position, c.company].filter(Boolean).join(' • ') || 'بدون سمت و شرکت')}</p>
          <div class="chips" style="margin-top:6px">
            ${(c.types || []).map(t => `<span class="tag-chip primary">${esc(t)}</span>`).join('')}
            ${(c.keywords || []).map(k => `<span class="tag-chip violet">${esc(k)}</span>`).join('')}
          </div>
        </div>
      </div>
      <div style="display:flex;gap:7px;flex-wrap:wrap;margin-bottom:12px">
        ${(c.phones || [])[0] ? `<a class="btn btn-soft btn-sm" href="tel:${esc((c.phones || [])[0])}">${icon('phone', 15)} تماس</a>` : ''}
        ${(c.phones || [])[0] ? `<button type="button" class="btn btn-soft btn-sm" data-act="sms">${icon('message-square-text', 15)} پیامک</button>` : ''}
        <button type="button" class="btn btn-outline btn-sm" data-act="edit">${icon('pencil', 15)} ویرایش</button>
        <button type="button" class="btn btn-ghost btn-sm btn-danger-ghost" data-act="delete">${icon('trash-2', 15)} حذف</button>
      </div>
      <div class="detail-grid">
        <div class="detail-box"><small>${icon('phone', 13)} شماره تماس</small>${(c.phones || []).length ? c.phones.map(p => `<span style="display:block;direction:ltr;text-align:right;font-weight:600">${esc(faDigits(p))}</span>`).join('') : '<span style="color:var(--muted)">ثبت نشده</span>'}</div>
        <div class="detail-box"><small>${icon('gift', 13)} پورسانت / کارپردازی</small><strong>${c.commissionPercent ? `${faDigits(c.commissionPercent)}٪` : 'ندارد'}</strong></div>
        <div class="detail-box"><small>${icon('calendar', 13)} شروع همکاری</small><strong>${c.startDate ? formatDayKeyJalali(c.startDate) : 'ثبت نشده'}</strong></div>
        <div class="detail-box"><small>${icon('calendar', 13)} تاریخ تولد</small><strong>${c.birthDate ? formatDayKeyJalali(c.birthDate) : 'ثبت نشده'}</strong></div>
      </div>
      ${(c.addresses || []).length ? `<div class="detail-section"><h4>${icon('map-pin', 15)} آدرس‌ها</h4>${c.addresses.map(a => `<div class="detail-line"><span>${esc(a)}</span></div>`).join('')}</div>` : ''}
      ${(c.notes || []).length ? `<div class="detail-section"><h4>${icon('file-text', 15)} توضیحات</h4>${c.notes.map(n => `<div class="detail-line"><span>${esc(n)}</span></div>`).join('')}</div>` : ''}
      <div class="detail-section">
        <h4>${icon('list-checks', 15)} کارهای مرتبط <span class="badge muted" style="height:19px;font-size:10px">${faDigits(tasks.length)}</span></h4>
        ${tasks.length ? tasks.slice(0, 6).map(t => {
          const rel = relativeDue(t.deadline, { done: t.status === 'done' });
          return `<div class="detail-line"><span style="${t.status === 'done' ? 'text-decoration:line-through;color:var(--muted)' : ''}">${esc(t.title)}</span><small style="color:${rel.tone === 'danger' ? 'var(--rose-ink)' : 'var(--muted)'};white-space:nowrap">${esc(rel.text)}</small></div>`;
        }).join('') : '<span class="field-hint">کاری به این شخص متصل نشده است.</span>'}
      </div>
      ${(c.commissions || []).length ? `<div class="detail-section"><h4>${icon('gift', 15)} اشانتیون و پورسانت‌ها <span class="badge gold" style="height:19px;font-size:10px">${esc(formatToman(totalCommission))}</span></h4>${c.commissions.map(x => `<div class="detail-line"><span>${esc(x.title || 'پورسانت')}${x.note ? ` <small style="color:var(--muted)">— ${esc(x.note)}</small>` : ''}</span><b>${esc(formatToman(x.amount))}</b></div>`).join('')}</div>` : ''}
      <div class="detail-section">
        <h4>${icon('receipt', 15)} گردش مالی <span class="badge primary" style="height:19px;font-size:10px">${faDigits(docs.length)} سند • ${esc(formatToman(docDebit, { short: true }))}</span></h4>
        ${docs.length ? docs.slice(0, 5).map(d => `<div class="detail-line"><span>سند ${faDigits(d.number)} — ${esc(d.description)}</span><small style="color:var(--muted);white-space:nowrap">${esc(formatJalali(new Date(d.date + 'T00:00:00')))} • ${esc(formatToman(docTotal(d), { short: true }))}</small></div>`).join('') : '<span class="field-hint">سندی به این شخص متصل نشده است.</span>'}
      </div>`,
    footer: `<button type="button" class="btn btn-ghost" data-modal-close>بستن</button><a href="#/accounting" class="btn btn-soft btn-sm" data-modal-close>${icon('wallet', 15)} رفتن به حسابداری</a>`
  });
  modal.wrap.querySelector('[data-act="edit"]').addEventListener('click', () => { modal.close(); openContactModal({ contact: c, onSaved: () => { if (onChanged) onChanged(); } }); });
  modal.wrap.querySelector('[data-act="delete"]').addEventListener('click', async () => {
    const ok = await confirmDialog({ title: `حذف «${esc(c.name)}»؟`, message: 'اطلاعات این شخص حذف می‌شود؛ کارها و اسناد مرتبط حفظ می‌شوند اما اتصال آن‌ها قطع خواهد شد.', confirmText: 'حذف شخص', danger: true, iconName: 'trash-2' });
    if (!ok) return;
    try { await deleteContact(c.id); modal.close(); toast('شخص حذف شد.', 'info'); if (onChanged) onChanged(); } catch (err) { toast(err.message, 'error'); }
  });
  modal.wrap.querySelector('[data-act="sms"]')?.addEventListener('click', () => openBulkSms([c]));
}

/* ─────────────  پیام گروهی  ───────────── */
function openBulkSms(contacts) {
  const withPhone = contacts.filter(c => (c.phones || []).length);
  let selected = new Set(withPhone.map(c => c.id));
  const modal = openModal({
    title: 'پیام گروهی', subtitle: 'برای مشتریان یا هم‌تیمی‌ها پیام آماده کنید',
    size: 'lg',
    body: `
      <div class="form-grid" style="grid-template-columns:1fr">
        <div class="field">
          <span class="field-label">${icon('users', 15)} گیرندگان <small>(${faDigits(withPhone.length)} نفر دارای شماره)</small></span>
          <div style="display:flex;gap:6px;margin-bottom:4px">
            <button type="button" class="chip-btn" id="smsAll">انتخاب همه</button>
            <button type="button" class="chip-btn" id="smsNone">حذف همه</button>
          </div>
          <div class="sms-recipients" id="smsRecipients">
            ${withPhone.length ? withPhone.map(c => `<label class="sms-person"><input type="checkbox" data-id="${esc(c.id)}" checked><span class="check-box">${icon('check', 12)}</span><span class="sms-person-main"><strong>${esc(c.name)}</strong><small>${esc(faDigits((c.phones || [])[0] || ''))}</small></span></label>`).join('') : '<div class="field-hint">هیچ شخصی شماره تماس ثبت‌شده ندارد.</div>'}
          </div>
        </div>
        <div class="field">
          <label class="field-label" for="smsText">متن پیام <small>از {نام} و {شرکت} استفاده کنید</small></label>
          <textarea class="input" id="smsText" rows="3" maxlength="480" placeholder="سلام {نام} عزیز، …">سلام {نام} عزیز،&#10;</textarea>
        </div>
        <div class="field">
          <span class="field-label">${icon('send', 15)} پیش‌نمایش و ارسال</span>
          <div class="sms-preview" id="smsPreview"></div>
        </div>
      </div>`,
    footer: `<button type="button" class="btn btn-ghost" data-modal-close>بستن</button>
      <button type="button" class="btn btn-primary" id="smsCopy">${icon('copy', 17)} کپی متن‌ها و شماره‌ها</button>`
  });
  const $ = (s) => modal.wrap.querySelector(s);
  const renderPreview = () => {
    const text = $('#smsText').value;
    const ids = [...modal.wrap.querySelectorAll('#smsRecipients input:checked')].map(i => i.dataset.id);
    selected = new Set(ids);
    const list = withPhone.filter(c => selected.has(c.id));
    if (!list.length) { $('#smsPreview').innerHTML = '<div class="field-hint">گیرنده‌ای انتخاب نشده است.</div>'; return; }
    $('#smsPreview').innerHTML = list.map(c => {
      const msg = text.replace(/\{نام\}/g, c.name).replace(/\{شرکت\}/g, c.company || '');
      const phone = (c.phones || [])[0] || '';
      return `<div class="sms-preview-row">
        <div><strong>${esc(c.name)}</strong> <small style="direction:ltr;color:var(--muted)">${esc(faDigits(phone))}</small><p>${esc(msg).replace(/\n/g, '<br>')}</p></div>
        <a class="btn btn-soft btn-xs" href="sms:${esc(phone)}?body=${encodeURIComponent(msg)}">${icon('send', 13)} ارسال</a>
      </div>`;
    }).join('');
  };
  modal.wrap.querySelector('#smsRecipients').addEventListener('change', renderPreview);
  $('#smsText').addEventListener('input', renderPreview);
  $('#smsAll').addEventListener('click', () => { modal.wrap.querySelectorAll('#smsRecipients input').forEach(i => { i.checked = true; }); renderPreview(); });
  $('#smsNone').addEventListener('click', () => { modal.wrap.querySelectorAll('#smsRecipients input').forEach(i => { i.checked = false; }); renderPreview(); });
  $('#smsCopy').addEventListener('click', async () => {
    const text = $('#smsText').value;
    const list = withPhone.filter(c => selected.has(c.id));
    if (!list.length) { toast('گیرنده‌ای انتخاب نشده است.', 'warning'); return; }
    const out = list.map(c => `${c.name} (${(c.phones || [])[0]}):\n${text.replace(/\{نام\}/g, c.name).replace(/\{شرکت\}/g, c.company || '')}`).join('\n\n');
    try { await navigator.clipboard.writeText(out); toast('متن پیام‌ها و شماره‌ها کپی شد.', 'success'); }
    catch (_) { toast('کپی خودکار ممکن نشد؛ متن‌ها را دستی انتخاب کنید.', 'warning'); }
  });
  renderPreview();
}
