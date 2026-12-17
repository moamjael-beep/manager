import { state, createDocument, updateDocument, deleteDocument, seedDemo } from '../store.js';
import { summarizeBooks, ACCOUNT_MAP, ACCOUNT_TYPES, ACCOUNT_GROUPS, accountLabel, docTotal, TYPE_MAP, normalSide } from '../accounting.js';
import { icon } from '../icons.js';
import { openModal, confirmDialog, toast, emptyState, setLoading } from '../ui.js';
import { pickDateTime } from '../datepicker.js';
import { openVoiceCapture } from '../voice.js';
import { formatJalali, formatToman, formatNum, esc, faDigits, formatDayKeyJalali, dayKey, parseAmountInput, enDigits } from '../utils.js';
import { dayKey as jDayKey, parseDayKey } from '../jalali.js';

let ui = { tab: 'overview', search: '' };
let rootEl = null;
let paintFn = null;

const TYPE_ICON = { asset: 'landmark', liability: 'receipt', equity: 'scale', income: 'trending-up', expense: 'trending-down' };

const TEMPLATES = [
  { key: 'sale_cash', label: 'فروش نقدی', icon: 'banknote', desc: 'فروش نقدی محصول', lines: [['asset.bank', 'debit', 'دریافت وجه'], ['income.sales', 'credit', 'درآمد فروش']] },
  { key: 'sale_credit', label: 'فروش نسیه', icon: 'credit-card', desc: 'فروش نسیه محصول', lines: [['asset.ar', 'debit', 'مطالبات از مشتری'], ['income.sales', 'credit', 'درآمد فروش']] },
  { key: 'buy_cash', label: 'خرید نقدی کالا', icon: 'coins', desc: 'خرید نقدی موجودی کالا', lines: [['asset.inventory', 'debit', 'خرید کالا'], ['asset.bank', 'credit', 'پرداخت از بانک']] },
  { key: 'buy_credit', label: 'خرید نسیه کالا', icon: 'hand-coins', desc: 'خرید نسیه موجودی کالا', lines: [['asset.inventory', 'debit', 'خرید کالا'], ['liability.ap', 'credit', 'بدهی به تأمین‌کننده']] },
  { key: 'rent', label: 'هزینه اجاره', icon: 'building-2', desc: 'پرداخت اجاره', lines: [['expense.rent', 'debit', 'هزینه اجاره'], ['asset.bank', 'credit', 'پرداخت از بانک']] },
  { key: 'salary', label: 'حقوق و دستمزد', icon: 'users', desc: 'پرداخت حقوق کارکنان', lines: [['expense.salary', 'debit', 'حقوق و دستمزد'], ['asset.bank', 'credit', 'پرداخت از بانک']] },
  { key: 'capital', label: 'سرمایه مالک', icon: 'landmark', desc: 'آورده نقدی مالک', lines: [['asset.bank', 'debit', 'واریز به بانک'], ['equity.capital', 'credit', 'سرمایه مالک']] },
  { key: 'loan', label: 'دریافت وام', icon: 'banknote', desc: 'دریافت تسهیلات بانکی', lines: [['asset.bank', 'debit', 'واریز وام'], ['liability.loan', 'credit', 'تسهیلات بانکی']] },
  { key: 'collect', label: 'وصول مطالبات', icon: 'circle-arrow-down', desc: 'دریافت مطالبات از مشتری', lines: [['asset.bank', 'debit', 'وصول مطالبات'], ['asset.ar', 'credit', 'کاهش مطالبات']] },
  { key: 'pay_ap', label: 'پرداخت بدهی', icon: 'circle-arrow-up', desc: 'پرداخت به تأمین‌کننده', lines: [['liability.ap', 'debit', 'تسویه بدهی'], ['asset.bank', 'credit', 'پرداخت از بانک']] },
  { key: 'drawings', label: 'برداشت مالک', icon: 'arrow-up', desc: 'برداشت شخصی مالک', lines: [['equity.drawings', 'debit', 'برداشت مالک'], ['asset.bank', 'credit', 'پرداخت از بانک']] }
];

/* ─────────────  رندر اصلی  ───────────── */
export async function render(root, params = {}) {
  rootEl = root;
  ui = { tab: 'overview', search: '' };
  paintFn = () => { if (rootEl) paint(); };
  paint();
  if (params.open) {
    const d = state.documents.find(x => x.id === params.open);
    if (d) setTimeout(() => openDocDetail(d.id), 60);
  }
  return () => { rootEl = null; paintFn = null; };
}

function paint() {
  const books = summarizeBooks(state.documents);
  const empty = state.documents.length === 0;
  rootEl.innerHTML = `
    <div class="page-head">
      <div class="page-head-text">
        <h2>حسابداری</h2>
        <p>دفتر کل دوطرفه با معادلهٔ «دارایی = بدهی + سرمایه»؛ هر سند باید متوازن باشد.</p>
      </div>
      <div class="page-head-actions">
        <button type="button" class="btn btn-soft" data-act="voice-doc">${icon('mic', 17)} ثبت با صدا</button>
        <button type="button" class="btn btn-primary" data-act="new-doc">${icon('plus', 18)} سند جدید</button>
      </div>
    </div>

    <div class="acc-eq">
      <div class="acc-eq-box" style="--eq-color:var(--primary)">
        <small>${icon('landmark', 14)} مجموع دارایی‌ها</small>
        <strong title="${esc(formatToman(books.assets))}">${esc(formatToman(books.assets, { short: true }))}</strong>
        <span>${faDigits(books.assetBreakdown.length)} حساب فعال • نقد و بانک: ${esc(formatToman((books.byAccount['asset.bank']?.normalBalance || 0) + (books.byAccount['asset.cash']?.normalBalance || 0), { short: true }))}</span>
      </div>
      <div class="acc-eq-op">=</div>
      <div class="acc-eq-box" style="--eq-color:var(--rose)">
        <small>${icon('receipt', 14)} مجموع بدهی‌ها</small>
        <strong title="${esc(formatToman(books.liabilities))}">${esc(formatToman(books.liabilities, { short: true }))}</strong>
        <span>${faDigits(books.liabilityBreakdown.length)} حساب فعال • نسبت بدهی: ${books.assets > 0 ? faDigits(Math.round((books.liabilities / books.assets) * 100)) + '٪' : '—'}</span>
      </div>
      <div class="acc-eq-op">+</div>
      <div class="acc-eq-box" style="--eq-color:var(--violet)">
        <small>${icon('scale', 14)} مجموع سرمایه</small>
        <strong title="${esc(formatToman(books.equity))}">${esc(formatToman(books.equity, { short: true }))}</strong>
        <span>سرمایهٔ مالک: ${esc(formatToman(books.equityAccounts, { short: true }))} • سود خالص: ${esc(formatToman(books.netProfit, { short: true }))}</span>
      </div>
    </div>
    <div class="eq-status ${books.balanced ? 'ok' : 'bad'}">
      ${icon(books.balanced ? 'shield-check' : 'triangle-alert', 17)}
      ${books.balanced
        ? `معادلهٔ حسابداری متوازن است؛ جمع بدهکار و بستانکار هر دو ${esc(formatToman(books.totalDebit))} است.`
        : `عدم توازن ${esc(formatToman(Math.abs(books.diff)))} میان دارایی و (بدهی + سرمایه) — اسناد را بررسی کنید.`}
    </div>

    <div class="acc-tabs" role="tablist">
      <button type="button" class="acc-tab ${ui.tab === 'overview' ? 'active' : ''}" data-tab="overview">${icon('chart-pie', 16)} نمای کلی</button>
      <button type="button" class="acc-tab ${ui.tab === 'docs' ? 'active' : ''}" data-tab="docs">${icon('receipt-text', 16)} اسناد و دفتر روزنامه <span class="badge" style="height:18px;font-size:9px;padding:0 5px">${faDigits(state.documents.length)}</span></button>
      <button type="button" class="acc-tab ${ui.tab === 'trial' ? 'active' : ''}" data-tab="trial">${icon('scale', 16)} تراز آزمایشی</button>
      <button type="button" class="acc-tab ${ui.tab === 'persons' ? 'active' : ''}" data-tab="persons">${icon('users', 16)} گردش اشخاص</button>
    </div>
    <div id="accTabContent"></div>`;

  rootEl.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { ui.tab = b.dataset.tab; paint(); }));
  rootEl.querySelector('[data-act="new-doc"]').addEventListener('click', () => openDocModal({ onSaved: paint }));
  rootEl.querySelector('[data-act="voice-doc"]').addEventListener('click', () => {
    openVoiceCapture({
      hint: 'مثلاً بگویید: «پرداخت اجاره دفتر پانزده میلیون تومان» تا مبلغ تشخیص داده شود.',
      onApply(res) {
        const p = res.parsed;
        openDocModal({ defaults: { description: p.title, amount: p.amount || null }, onSaved: paint });
      }
    });
  });

  const content = rootEl.querySelector('#accTabContent');
  if (ui.tab === 'overview') content.innerHTML = overviewHtml(books, empty);
  else if (ui.tab === 'docs') content.innerHTML = docsHtml(books);
  else if (ui.tab === 'trial') content.innerHTML = trialHtml(books);
  else content.innerHTML = personsHtml(books);
  bindTab(content, books);
}

/* ─────────────  نمای کلی  ───────────── */
function overviewHtml(books, empty) {
  if (empty) {
    return `<div class="card card-pad">${emptyState({
      iconName: 'wallet', title: 'دفتر حسابداری شما خالی است',
      text: 'با ثبت اولین سند، معادلهٔ حسابداری، نمودار درآمد و هزینه و تراز آزمایشی به‌صورت خودکار ساخته می‌شود. می‌توانید با یک کلیک داده‌های نمونه را هم بارگذاری کنید.',
      action: `<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center">
        <button type="button" class="btn btn-primary" data-act="new-doc-empty">${icon('plus', 17)} ثبت اولین سند</button>
        <button type="button" class="btn btn-gold" data-act="seed-demo">${icon('sparkles', 17)} بارگذاری داده نمونه</button></div>`
    })}</div>`;
  }
  const maxMonth = Math.max(1, ...books.months.map(m => Math.max(m.income, m.expense)));
  const monthBars = books.months.map(m => `
    <div class="month-bar" title="${esc(m.label)}: درآمد ${esc(formatToman(m.income))} • هزینه ${esc(formatToman(m.expense))}">
      <div class="month-bar-bars">
        <i class="inc" style="height:${Math.max(3, (m.income / maxMonth) * 100)}%"></i>
        <i class="exp" style="height:${Math.max(3, (m.expense / maxMonth) * 100)}%"></i>
      </div>
      <small>${esc(m.label)}</small>
    </div>`).join('');
  const maxExp = Math.max(1, ...books.expenseBreakdown.map(x => x.normalBalance));
  const expBars = books.expenseBreakdown.slice(0, 6).map(x => `
    <div class="hbar-item">
      <div class="hbar-top"><span>${icon('arrow-down', 12)} ${esc(x.label)}</span><b>${esc(formatToman(x.normalBalance, { short: true }))} <small style="color:var(--muted);font-weight:400">(${faDigits(Math.round((x.normalBalance / Math.max(1, books.expense)) * 100))}٪)</small></b></div>
      <div class="hbar-track"><div class="hbar-fill" style="width:${Math.max(2, (x.normalBalance / maxExp) * 100)}%;background:linear-gradient(90deg,#f0b45c,#d6952b)"></div></div>
    </div>`).join('');
  const incBars = books.incomeBreakdown.slice(0, 5).map(x => `
    <div class="hbar-item">
      <div class="hbar-top"><span>${icon('arrow-up', 12)} ${esc(x.label)}</span><b>${esc(formatToman(x.normalBalance, { short: true }))}</b></div>
      <div class="hbar-track"><div class="hbar-fill" style="width:${Math.max(2, (x.normalBalance / Math.max(1, books.income)) * 100)}%"></div></div>
    </div>`).join('');
  const assetBars = books.assetBreakdown.slice(0, 6).map(x => `
    <div class="hbar-item">
      <div class="hbar-top"><span>${icon('landmark', 12)} ${esc(x.label)}</span><b>${esc(formatToman(x.normalBalance, { short: true }))}</b></div>
      <div class="hbar-track"><div class="hbar-fill" style="width:${Math.max(2, (x.normalBalance / Math.max(1, books.assets)) * 100)}%"></div></div>
    </div>`).join('');
  const recent = state.documents.slice(0, 6);
  return `
    <div class="acc-grid">
      <div class="acc-col">
        <section class="card card-pad">
          <div class="card-head">
            <div><h3>${icon('chart-column', 18)} درآمد و هزینهٔ ۶ ماه اخیر</h3><div class="sub">مقایسهٔ ماهانه بر اساس تاریخ اسناد (شمسی)</div></div>
            <div class="ac-legend" style="margin:0"><span><i style="background:var(--primary)"></i> درآمد</span><span><i style="background:var(--gold)"></i> هزینه</span></div>
          </div>
          <div class="month-bars">${monthBars}</div>
          <div class="fin-eq" style="margin-top:14px">
            <div class="fin-box"><small>درآمد کل دوره</small><strong>${esc(formatToman(books.income, { short: true }))}</strong></div>
            <span class="fin-op">−</span>
            <div class="fin-box"><small>هزینه کل دوره</small><strong>${esc(formatToman(books.expense, { short: true }))}</strong></div>
            <span class="fin-op">=</span>
            <div class="fin-box"><small>سود خالص</small><strong style="color:${books.netProfit >= 0 ? 'var(--green)' : 'var(--rose)'}">${esc(formatToman(books.netProfit, { short: true }))}</strong></div>
          </div>
        </section>

        <section class="card card-pad">
          <div class="card-head">
            <div><h3>${icon('receipt-text', 18)} آخرین اسناد</h3><div class="sub">برای مشاهدهٔ جزئیات روی هر سند بزنید</div></div>
            <button type="button" class="link-more" data-goto-tab="docs">همهٔ اسناد ${icon('chevron-left', 14)}</button>
          </div>
          <div class="doc-list">${recent.map(docRowHtml).join('')}</div>
        </section>
      </div>

      <div class="acc-col">
        <section class="card card-pad">
          <div class="card-head"><div><h3>${icon('chart-pie', 18)} ترکیب هزینه‌ها</h3><div class="sub">سهم هر حساب از کل هزینه‌ها</div></div></div>
          ${expBars ? `<div class="hbar-list">${expBars}</div>` : '<div class="field-hint">هنوز هزینه‌ای ثبت نشده است.</div>'}
        </section>
        <section class="card card-pad">
          <div class="card-head"><div><h3>${icon('trending-up', 18)} منابع درآمد</h3><div class="sub">درآمدها به تفکیک حساب</div></div></div>
          ${incBars ? `<div class="hbar-list">${incBars}</div>` : '<div class="field-hint">هنوز درآمدی ثبت نشده است.</div>'}
        </section>
        <section class="card card-pad">
          <div class="card-head"><div><h3>${icon('landmark', 18)} ساختار دارایی‌ها</h3><div class="sub">دارایی‌ها به تفکیک حساب</div></div></div>
          ${assetBars ? `<div class="hbar-list">${assetBars}</div>` : '<div class="field-hint">هنوز دارایی‌ای ثبت نشده است.</div>'}
        </section>
      </div>
    </div>`;
}

function docRowHtml(d) {
  const contact = state.contacts.find(c => c.id === d.contactId);
  return `<div class="doc-row" data-doc="${esc(d.id)}" role="button" tabindex="0">
    <span class="doc-num"><span>${faDigits(d.number)}</span><small>سند</small></span>
    <div class="doc-main">
      <strong>${esc(d.description || 'سند بدون شرح')}</strong>
      <small>${icon('calendar', 12)} ${esc(formatJalali(new Date(d.date + 'T00:00:00'), { withYear: false }))}${contact ? ` • ${icon('user-round', 12)} ${esc(contact.name)}` : ''} • ${faDigits(d.entries.length)} ردیف</small>
    </div>
    <div class="doc-amount">${esc(formatToman(docTotal(d), { short: true }))}<small>${d.entries.some(e => e.account.startsWith('income')) ? 'درآمد' : d.entries.some(e => e.account.startsWith('expense')) ? 'هزینه' : 'گردش'}</small></div>
  </div>`;
}

/* ─────────────  اسناد  ───────────── */
function docsHtml(books) {
  const q = ui.search.trim().toLowerCase();
  const list = state.documents.filter(d => {
    if (!q) return true;
    const c = state.contacts.find(x => x.id === d.contactId);
    return `${d.description} ${d.number} ${c ? c.name + ' ' + c.company : ''}`.toLowerCase().includes(q);
  });
  return `
    <div class="card card-pad">
      <div class="toolbar" style="margin-bottom:12px">
        <div class="search-box">${icon('search', 17)}<input type="search" class="input" id="accSearch" placeholder="جستجو در شرح سند، شماره یا شخص…" value="${esc(ui.search)}"></div>
        <div class="toolbar-spacer"></div>
        <span class="badge primary">${icon('receipt', 13)} ${faDigits(list.length)} سند • ${esc(formatToman(books.totalDebit, { short: true }))}</span>
      </div>
      ${list.length ? `<div class="doc-list">${list.map(d => `
        <div style="display:flex;align-items:center;gap:4px">
          <div style="flex:1;min-width:0">${docRowHtml(d)}</div>
          <button type="button" class="icon-btn sm" data-edit-doc="${esc(d.id)}" title="ویرایش">${icon('pencil', 15)}</button>
          <button type="button" class="icon-btn sm danger" data-del-doc="${esc(d.id)}" title="حذف">${icon('trash-2', 15)}</button>
        </div>`).join('')}</div>` : emptyState({ iconName: 'search', title: 'سندی پیدا نشد', text: 'عبارت جستجو را تغییر دهید یا سند جدیدی ثبت کنید.', action: `<button type="button" class="btn btn-primary btn-sm" data-act="new-doc-list">${icon('plus', 15)} سند جدید</button>` })}
    </div>`;
}

/* ─────────────  تراز آزمایشی  ───────────── */
function trialHtml(books) {
  if (!state.documents.length) return `<div class="card card-pad">${emptyState({ iconName: 'scale', title: 'تراز آزمایشی خالی است', text: 'پس از ثبت اسناد، ماندهٔ بدهکار و بستانکار همهٔ حساب‌ها اینجا نمایش داده می‌شود.' })}</div>`;
  const rows = [];
  for (const type of ACCOUNT_TYPES) {
    const accs = books.accountList.filter(a => a.type === type.key && (a.debit > 0 || a.credit > 0));
    if (!accs.length) continue;
    rows.push(`<tr class="type-row"><td colspan="2">${TYPE_ICON[type.key] ? '' : ''}${esc(type.label)}</td><td class="num">${esc(formatToman(accs.reduce((s, a) => s + a.debit, 0)))}</td><td class="num">${esc(formatToman(accs.reduce((s, a) => s + a.credit, 0)))}</td></tr>`);
    for (const a of accs) rows.push(`<tr><td>${esc(a.label)}</td><td><small style="color:var(--muted)">${esc(a.group)}</small></td><td class="num">${a.debit ? esc(formatToman(a.debit)) : '—'}</td><td class="num">${a.credit ? esc(formatToman(a.credit)) : '—'}</td></tr>`);
  }
  return `
    <div class="card card-pad">
      <div class="card-head">
        <div><h3>${icon('scale', 18)} تراز آزمایشی</h3><div class="sub">مجموع گردش بدهکار و بستانکار همهٔ حساب‌ها</div></div>
        <span class="badge ${books.balanced ? 'green' : 'rose'}">${icon(books.balanced ? 'shield-check' : 'triangle-alert', 13)} ${books.balanced ? 'متوازن' : 'نامتوازن'}</span>
      </div>
      <div class="table-wrap" style="margin:0 -22px">
        <table class="data-table trial-table" style="min-width:560px">
          <thead><tr><th>حساب</th><th>گروه</th><th style="text-align:end">بدهکار</th><th style="text-align:end">بستانکار</th></tr></thead>
          <tbody>
            ${rows.join('')}
            <tr class="total-row"><td colspan="2">جمع کل</td><td class="num">${esc(formatToman(books.totalDebit))}</td><td class="num">${esc(formatToman(books.totalCredit))}</td></tr>
          </tbody>
        </table>
      </div>
    </div>`;
}

/* ─────────────  گردش اشخاص  ───────────── */
function personsHtml(books) {
  if (!state.documents.length) return `<div class="card card-pad">${emptyState({ iconName: 'users', title: 'گردش اشخاص خالی است', text: 'اسنادی که به اشخاص متصل باشند، اینجا به تفکیک بدهکار و بستانکار جمع زده می‌شوند.' })}</div>`;
  const withContact = books.contacts.map(c => ({ ...c, contact: state.contacts.find(x => x.id === c.contactId) })).filter(c => c.contact);
  const noContact = books.contacts.filter(c => !state.contacts.find(x => x.id === c.contactId));
  return `
    <div class="acc-grid">
      <div class="acc-col">
        <section class="card card-pad">
          <div class="card-head"><div><h3>${icon('users', 18)} گردش اشخاص</h3><div class="sub">جمع بدهکار، بستانکار و ماندهٔ اسناد هر شخص</div></div></div>
          ${withContact.length ? `<div class="table-wrap" style="margin:0 -22px"><table class="data-table trial-table" style="min-width:560px">
            <thead><tr><th>شخص</th><th>تعداد سند</th><th style="text-align:end">بدهکار</th><th style="text-align:end">بستانکار</th><th style="text-align:end">مانده (بدهکار − بستانکار)</th></tr></thead>
            <tbody>${withContact.map(c => `<tr>
              <td><div class="cell-person"><span class="avatar sm">${esc(c.contact.name.slice(0, 2))}</span><div><strong>${esc(c.contact.name)}</strong><small>${esc(c.contact.company || '')}</small></div></div></td>
              <td>${faDigits(c.docs)}</td>
              <td class="num">${esc(formatToman(c.debit))}</td>
              <td class="num">${esc(formatToman(c.credit))}</td>
              <td class="num" style="font-weight:700;color:${c.net >= 0 ? 'var(--green)' : 'var(--rose)'}">${c.net >= 0 ? 'بدهکار ' : 'بستانکار '}${esc(formatToman(Math.abs(c.net)))}</td>
            </tr>`).join('')}</tbody></table></div>` : emptyState({ iconName: 'users', title: 'هنوز سندی به شخصی متصل نشده', text: 'در فرم سند جدید، شخص مرتبط را انتخاب کنید تا در این گزارش بیاید.' })}
        </section>
      </div>
      <div class="acc-col">
        <section class="card card-pad">
          <div class="card-head"><div><h3>${icon('receipt', 18)} اسناد بدون شخص</h3><div class="sub">${faDigits(noContact.reduce((s, c) => s + c.docs, 0))} سند</div></div></div>
          ${noContact.length ? `<div class="hbar-list">${noContact.map(c => `<div class="hbar-item"><div class="hbar-top"><span>بدون شخص</span><b>${esc(formatToman(c.debit, { short: true }))} • ${faDigits(c.docs)} سند</b></div></div>`).join('')}</div>` : '<div class="field-hint">همهٔ اسناد به شخص متصل هستند. 👌</div>'}
        </section>
        <section class="card card-pad">
          <div class="card-head"><div><h3>${icon('info', 18)} راهنمای سریع</h3></div></div>
          <ul class="steps-list">
            <li><b>۱</b><span>هر سند حداقل یک ردیف <strong>بدهکار</strong> و یک ردیف <strong>بستانکار</strong> با مبلغ برابر دارد.</span></li>
            <li><b>۲</b><span>افزایش دارایی و هزینه = بدهکار؛ افزایش بدهی، سرمایه و درآمد = بستانکار.</span></li>
            <li><b>۳</b><span>سود خالص = درآمدها − هزینه‌ها و به‌طور خودکار به سرمایه اضافه می‌شود.</span></li>
          </ul>
        </section>
      </div>
    </div>`;
}

/* ─────────────  رویدادهای تب‌ها  ───────────── */
function bindTab(content, books) {
  content.querySelectorAll('.doc-row').forEach(row => {
    row.addEventListener('click', () => openDocDetail(row.dataset.doc));
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDocDetail(row.dataset.doc); } });
  });
  content.querySelectorAll('[data-edit-doc]').forEach(btn => btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const d = state.documents.find(x => x.id === btn.dataset.editDoc);
    if (d) openDocModal({ doc: d, onSaved: paint });
  }));
  content.querySelectorAll('[data-del-doc]').forEach(btn => btn.addEventListener('click', async (e) => {
    e.stopPropagation();
    const d = state.documents.find(x => x.id === btn.dataset.delDoc); if (!d) return;
    const ok = await confirmDialog({ title: `حذف سند ${faDigits(d.number)}؟`, message: `«${esc(d.description)}» و همهٔ ردیف‌های آن حذف می‌شود. این عمل قابل بازگشت نیست.`, confirmText: 'حذف سند', danger: true, iconName: 'trash-2' });
    if (!ok) return;
    try { await deleteDocument(d.id); toast('سند حذف شد.', 'info'); paint(); } catch (err) { toast(err.message, 'error'); }
  }));
  content.querySelector('[data-goto-tab]')?.addEventListener('click', () => { ui.tab = 'docs'; paint(); });
  content.querySelector('[data-act="new-doc-empty"]')?.addEventListener('click', () => openDocModal({ onSaved: paint }));
  content.querySelector('[data-act="new-doc-list"]')?.addEventListener('click', () => openDocModal({ onSaved: paint }));
  content.querySelector('[data-act="seed-demo"]')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> در حال بارگذاری…';
    try { await seedDemo(); toast('داده‌های نمونه بارگذاری شد.', 'success'); paint(); }
    catch (err) { toast(err.message || 'بارگذاری داده نمونه ناموفق بود.', 'error'); btn.disabled = false; }
  });
  const search = content.querySelector('#accSearch');
  if (search) search.addEventListener('input', () => { ui.search = search.value; const pos = search.selectionStart; paint(); const el = rootEl.querySelector('#accSearch'); if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (_) { /* ignore */ } } });
  void books;
}

/* ─────────────  جزئیات سند  ───────────── */
function openDocDetail(id) {
  const d = state.documents.find(x => x.id === id);
  if (!d) return;
  const contact = state.contacts.find(c => c.id === d.contactId);
  const total = docTotal(d);
  const modal = openModal({
    title: `سند شمارهٔ ${faDigits(d.number)}`,
    subtitle: `${formatJalali(new Date(d.date + 'T00:00:00'), { weekday: true })}${contact ? ` • ${contact.name}` : ''}`,
    size: 'md',
    body: `
      <div class="detail-box" style="margin-bottom:12px"><small>شرح سند</small><strong>${esc(d.description || 'بدون شرح')}</strong></div>
      <div class="table-wrap" style="margin:0 -22px">
        <table class="data-table trial-table" style="min-width:520px">
          <thead><tr><th>حساب</th><th>نوع</th><th>شرح ردیف</th><th style="text-align:end">مبلغ</th></tr></thead>
          <tbody>
            ${d.entries.map(e => `<tr>
              <td>${esc(accountLabel(e.account))}<small class="cell-sub">${esc(TYPE_MAP[ACCOUNT_MAP[e.account]?.type]?.label || '')}</small></td>
              <td><span class="badge ${e.side === 'debit' ? 'blue' : 'gold'}">${e.side === 'debit' ? 'بدهکار' : 'بستانکار'}</span></td>
              <td>${esc(e.description || '—')}</td>
              <td class="num" style="font-weight:600">${esc(formatToman(e.amount))}</td>
            </tr>`).join('')}
            <tr class="total-row"><td colspan="3">جمع سند (متوازن)</td><td class="num">${esc(formatToman(total))}</td></tr>
          </tbody>
        </table>
      </div>`,
    footer: `
      <button type="button" class="btn btn-ghost btn-danger-ghost" id="ddDelete">${icon('trash-2', 16)} حذف</button>
      <div class="modal-actions">
        <button type="button" class="btn btn-ghost" data-modal-close>بستن</button>
        <button type="button" class="btn btn-primary" id="ddEdit">${icon('pencil', 16)} ویرایش سند</button>
      </div>`
  });
  modal.wrap.querySelector('#ddEdit').addEventListener('click', () => { modal.close(); openDocModal({ doc: d, onSaved: paint }); });
  modal.wrap.querySelector('#ddDelete').addEventListener('click', async () => {
    const ok = await confirmDialog({ title: `حذف سند ${faDigits(d.number)}؟`, message: 'همهٔ ردیف‌های این سند حذف می‌شوند و قابل بازگشت نیست.', confirmText: 'حذف سند', danger: true, iconName: 'trash-2' });
    if (!ok) return;
    try { await deleteDocument(d.id); modal.close(); toast('سند حذف شد.', 'info'); paint(); } catch (err) { toast(err.message, 'error'); }
  });
}

/* ─────────────  فرم سند  ───────────── */
export function openDocModal({ doc = null, defaults = {}, onSaved = null } = {}) {
  const editing = !!doc;
  let date = doc ? doc.date : dayKey(new Date());
  const modal = openModal({
    title: editing ? `ویرایش سند ${faDigits(doc.number)}` : 'سند حسابداری جدید',
    subtitle: 'هر سند باید متوازن باشد: جمع بدهکار = جمع بستانکار',
    size: 'xl',
    className: 'doc-modal',
    body: `
      <form id="docForm" class="form-grid" novalidate>
        <div class="field">
          <span class="field-label">${icon('calendar', 15)} تاریخ سند</span>
          <button type="button" class="input date-btn" id="dmDate"><span class="date-btn-ic">${icon('calendar', 17)}</span><span class="date-btn-text" id="dmDateText"></span>${icon('chevron-down', 16, 'date-btn-chev')}</button>
        </div>
        <div class="field">
          <label class="field-label" for="dmContact">${icon('user-round', 15)} شخص مرتبط <small>(اختیاری)</small></label>
          <select class="input" id="dmContact">
            <option value="">بدون شخص</option>
            ${state.contacts.map(c => `<option value="${esc(c.id)}" ${doc && doc.contactId === c.id ? 'selected' : ''}>${esc(c.name)}${c.company ? ` — ${esc(c.company)}` : ''}</option>`).join('')}
          </select>
        </div>
        <div class="field field-full">
          <label class="field-label" for="dmDesc">شرح سند <span class="req">*</span></label>
          <input class="input" id="dmDesc" maxlength="600" placeholder="مثلاً: پرداخت اجاره دفتر" value="${esc(doc ? doc.description : (defaults.description || ''))}">
        </div>
        <div class="field field-full">
          <span class="field-label">${icon('sparkles', 15)} قالب آماده <small>(حساب‌ها را خودکار پر می‌کند)</small></span>
          <div class="tpl-row" id="dmTemplates">
            ${TEMPLATES.map(t => `<button type="button" class="tpl-btn" data-tpl="${t.key}">${icon(t.icon, 13)} ${t.label}</button>`).join('')}
          </div>
        </div>
        <div class="field field-full">
          <div class="entry-head"><span>حساب</span><span>طرف حساب</span><span>شرح ردیف</span><span>مبلغ (تومان)</span><span></span></div>
          <div class="entry-lines" id="dmLines"></div>
          <button type="button" class="btn btn-soft btn-sm" id="dmAddLine" style="margin-top:8px;align-self:flex-start">${icon('plus', 15)} افزودن ردیف</button>
        </div>
        <div class="field field-full">
          <div class="balance-bar ok" id="dmBalance"></div>
        </div>
      </form>`,
    footer: `<span class="field-hint">${icon('info', 14)} برای ردیف‌های بیشتر از دو تا (مثل مالیات یا تخفیف) از «افزودن ردیف» استفاده کنید.</span>
      <div class="modal-actions">
        <button type="button" class="btn btn-ghost" data-modal-close>انصراف</button>
        <button type="button" class="btn btn-primary" id="dmSave">${icon('check', 18)} ${editing ? 'ذخیره تغییرات' : 'ثبت سند'}</button>
      </div>`
  });
  const $ = (s) => modal.wrap.querySelector(s);
  const linesEl = $('#dmLines');
  let lineSeq = 0;

  const accountOptions = (selected) => ACCOUNT_GROUPS.map(grp => `
    <optgroup label="${esc(grp.label)}">
      ${grp.groups.map(g => `<optgroup label="— ${esc(g.group)}">${g.accounts.map(a => `<option value="${a.code}" ${a.code === selected ? 'selected' : ''}>${esc(a.label)}</option>`).join('')}</optgroup>`).join('')}
    </optgroup>`).join('');
  // optgroup تودرتو در HTML مجاز نیست؛ فهرست تخت با گروه‌بندی در label
  const accountOptionsFlat = (selected) => ACCOUNT_TYPES.map(tp => {
    const accs = ACCOUNT_GROUPS.find(g => g.type === tp.key)?.groups.flatMap(g => g.accounts) || [];
    return `<optgroup label="${esc(tp.label)}">${accs.map(a => `<option value="${a.code}" ${a.code === selected ? 'selected' : ''}>${esc(a.label)}</option>`).join('')}</optgroup>`;
  }).join('');
  void accountOptions;

  function updateBalance() {
    let debit = 0, credit = 0, valid = true;
    linesEl.querySelectorAll('.entry-line').forEach(row => {
      const amt = parseAmountInput(row.querySelector('[data-k="amount"]').value);
      const acc = row.querySelector('[data-k="account"]').value;
      if (!acc || !(amt > 0)) valid = false;
      if (row.querySelector('[data-k="side"]').value === 'debit') debit += amt; else credit += amt;
    });
    const diff = debit - credit;
    const ok = valid && Math.abs(diff) < 0.009 && debit > 0;
    const bar = $('#dmBalance');
    bar.className = `balance-bar ${ok ? 'ok' : 'bad'}`;
    bar.innerHTML = `
      <span>${icon(ok ? 'shield-check' : 'triangle-alert', 16)} ${ok ? 'سند متوازن است؛ آمادهٔ ثبت' : (Math.abs(diff) < 0.009 ? 'مبلغ ردیف‌ها را کامل کنید' : `عدم توازن: ${diff > 0 ? 'بدهکار' : 'بستانکار'} ${esc(formatToman(Math.abs(diff)))} بیشتر است`)}</span>
      <span class="totals"><span>بدهکار: <b>${esc(formatToman(debit))}</b></span><span>بستانکار: <b>${esc(formatToman(credit))}</b></span></span>`;
    const btn = $('#dmSave');
    if (btn) btn.disabled = !ok;
    return { ok, debit, credit };
  }

  function addLine(data = {}, autoMirror = null) {
    const id = ++lineSeq;
    const row = document.createElement('div');
    row.className = 'entry-line';
    row.dataset.line = String(id);
    row.innerHTML = `
      <select class="input" data-k="account" aria-label="حساب"><option value="" ${!data.account ? 'selected' : ''} disabled>انتخاب حساب…</option>${accountOptionsFlat(data.account || '')}</select>
      <select class="input" data-k="side" aria-label="طرف حساب"><option value="debit" ${data.side !== 'credit' ? 'selected' : ''}>بدهکار</option><option value="credit" ${data.side === 'credit' ? 'selected' : ''}>بستانکار</option></select>
      <input class="input" data-k="desc" maxlength="300" placeholder="شرح ردیف" value="${esc(data.description || '')}">
      <input class="input amount-input" data-k="amount" inputmode="numeric" autocomplete="off" placeholder="۰" value="${data.amount ? Number(data.amount).toLocaleString('en-US') : ''}">
      <button type="button" class="icon-btn sm danger" data-remove-line aria-label="حذف ردیف">${icon('x', 15)}</button>`;
    linesEl.appendChild(row);
    const accSel = row.querySelector('[data-k="account"]');
    const sideSel = row.querySelector('[data-k="side"]');
    const amtInput = row.querySelector('[data-k="amount"]');
    // در سند جدید/قالب، مبلغ ردیف دوم به‌صورت خودکار با ردیف اول هم‌تراز می‌شود تا ثبت سریع‌تر باشد
    amtInput.dataset.auto = (autoMirror === null ? !editing : autoMirror) ? '1' : '0';
    // انتخاب حساب → طرف طبیعی حساب به‌صورت پیش‌فرض
    accSel.addEventListener('change', () => {
      if (!accSel.value) return;
      sideSel.value = normalSide(accSel.value);
      updateBalance();
    });
    sideSel.addEventListener('change', updateBalance);
    amtInput.addEventListener('input', () => {
      const n = parseAmountInput(amtInput.value);
      const caretAtEnd = amtInput.selectionStart === amtInput.value.length;
      amtInput.value = n ? n.toLocaleString('en-US') : '';
      amtInput.dataset.auto = '0';
      if (caretAtEnd) { try { amtInput.setSelectionRange(amtInput.value.length, amtInput.value.length); } catch (_) { /* ignore */ } }
      if (linesEl.children.length === 2) {
        const otherRow = [...linesEl.children].find(r => r !== row);
        const otherAmt = otherRow?.querySelector('[data-k="amount"]');
        if (otherAmt && otherAmt.dataset.auto === '1') {
          otherAmt.value = amtInput.value;
          otherAmt.dataset.auto = '1';
        }
      }
      updateBalance();
    });
    row.querySelector('[data-remove-line]').addEventListener('click', () => {
      if (linesEl.children.length <= 2) { toast('سند باید حداقل دو ردیف داشته باشد.', 'warning'); return; }
      row.remove(); updateBalance();
    });
    updateBalance();
    return row;
  }

  function setLines(lines, autoMirror = false) {
    linesEl.innerHTML = '';
    lines.forEach(l => addLine(l, autoMirror));
    updateBalance();
  }

  function renderDate() {
    $('#dmDateText').textContent = formatDayKeyJalali(date, { weekday: true });
  }
  renderDate();
  $('#dmDate').addEventListener('click', async () => {
    const picked = await pickDateTime({ value: parseDayKey(date), withTime: false, title: 'تاریخ سند' });
    if (picked === undefined || picked === null) return;
    date = dayKey(picked); renderDate();
  });

  $('#dmTemplates').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tpl]'); if (!btn) return;
    const tpl = TEMPLATES.find(t => t.key === btn.dataset.tpl); if (!tpl) return;
    if (!$('#dmDesc').value.trim()) $('#dmDesc').value = tpl.desc;
    const current = readLines();
    const amount = current.find(l => l.amount > 0)?.amount || Number(defaults.amount) || 0;
    setLines(tpl.lines.map(([account, side, description]) => ({ account, side, description, amount })), true);
    const firstAmt = linesEl.querySelector('[data-k="amount"]');
    if (firstAmt) firstAmt.focus();
    toast(`قالب «${tpl.label}» اعمال شد؛ مبلغ را وارد کنید.`, 'info', { duration: 2200 });
  });

  $('#dmAddLine').addEventListener('click', () => { const row = addLine({}); row.querySelector('[data-k="account"]').focus(); });

  function readLines() {
    return [...linesEl.querySelectorAll('.entry-line')].map(row => ({
      account: row.querySelector('[data-k="account"]').value,
      side: row.querySelector('[data-k="side"]').value,
      description: row.querySelector('[data-k="desc"]').value.trim(),
      amount: parseAmountInput(row.querySelector('[data-k="amount"]').value)
    }));
  }

  if (editing) {
    setLines(doc.entries.map(e => ({ account: e.account, side: e.side, description: e.description, amount: e.amount })), false);
  } else {
    setLines([{ account: '', side: 'debit', description: '', amount: defaults.amount || 0 }, { account: '', side: 'credit', description: '', amount: defaults.amount || 0 }], true);
  }

  const save = async () => {
    const description = $('#dmDesc').value.trim();
    if (!description) { $('#dmDesc').classList.add('invalid'); $('#dmDesc').focus(); toast('شرح سند را وارد کنید.', 'warning'); return; }
    const entries = readLines();
    const bal = updateBalance();
    if (!bal.ok) { toast('سند متوازن نیست؛ جمع بدهکار و بستانکار باید برابر و همهٔ ردیف‌ها کامل باشند.', 'error'); return; }
    const payload = { date, description, contactId: $('#dmContact').value || null, entries: entries.map(e => ({ ...e, amount: Math.round(e.amount * 100) / 100 })) };
    const btn = $('#dmSave'); setLoading(btn, true, 'در حال ثبت…');
    try {
      if (editing) await updateDocument(doc.id, payload); else await createDocument(payload);
      modal.close(); toast(editing ? 'سند ویرایش شد.' : 'سند با موفقیت ثبت شد.', 'success');
      if (onSaved) onSaved();
    } catch (err) { setLoading(btn, false); updateBalance(); toast(err.message || 'ثبت سند ناموفق بود.', 'error'); }
  };
  $('#dmSave').addEventListener('click', save);
  $('#docForm').addEventListener('submit', (e) => { e.preventDefault(); save(); });
  $('#dmDesc').addEventListener('input', () => $('#dmDesc').classList.remove('invalid'));
  return modal;
}
