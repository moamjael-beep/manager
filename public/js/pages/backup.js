import {
  state, fetchExport, importData, createBackup, restoreBackup, deleteBackup, loadBackups, recoveryCode, regenerateRecovery
} from '../store.js';
import { icon } from '../icons.js';
import { confirmDialog, toast, emptyState, setLoading } from '../ui.js';
import { formatJalali, formatBytes, formatNum, esc, faDigits, dayKey } from '../utils.js';

let rootEl = null;
let pendingImport = null;
let pendingName = '';

function counts() {
  return { tasks: state.tasks.length, contacts: state.contacts.length, docs: state.documents.length, groups: state.taskGroups.length, net: state.netGroups.length };
}

export async function render(root) {
  rootEl = root;
  pendingImport = null; pendingName = '';
  try { await loadBackups(); } catch (_) { /* ignore */ }
  paint();
  return () => { rootEl = null; };
}

function paint() {
  if (!rootEl) return;
  const c = counts();
  const code = recoveryCode();
  rootEl.innerHTML = `
    <div class="page-head">
      <div class="page-head-text">
        <h2>پشتیبان و بازیابی</h2>
        <p>از داده‌های خود نسخهٔ پشتیبان بگیرید؛ فایل خروجی یا پشتیبان ابری، هر دو با یک کلیک قابل بازیابی هستند.</p>
      </div>
      <div class="page-head-actions">
        <span class="badge primary">${icon('shield-check', 14)} ${faDigits(c.tasks)} کار • ${faDigits(c.contacts)} شخص • ${faDigits(c.docs)} سند</span>
      </div>
    </div>

    <div class="backup-grid">
      <section class="card backup-card">
        <span class="backup-ic" style="background:var(--primary-soft);color:var(--primary)">${icon('file-down', 23)}</span>
        <h3>خروجی کامل داده‌ها</h3>
        <p>همهٔ کارها، گروه‌ها، اشخاص، اسناد حسابداری و تنظیمات حساب را در یک فایل JSON دانلود کنید. این فایل را می‌توانید روی هر دستگاه دیگری بازیابی کنید.</p>
        <div class="fin-eq" style="margin-bottom:14px">
          <div class="fin-box"><small>کارها</small><strong>${faDigits(c.tasks)}</strong></div>
          <div class="fin-box"><small>اشخاص</small><strong>${faDigits(c.contacts)}</strong></div>
          <div class="fin-box"><small>اسناد</small><strong>${faDigits(c.docs)}</strong></div>
        </div>
        <button type="button" class="btn btn-primary" id="bkExport">${icon('download', 17)} دانلود فایل پشتیبان</button>
      </section>

      <section class="card backup-card">
        <span class="backup-ic" style="background:var(--gold-soft);color:var(--gold)">${icon('file-up', 23)}</span>
        <h3>بازیابی از فایل</h3>
        <p>فایل پشتیبان JSON را انتخاب کنید. داده‌های فعلی کارها، اشخاص و اسناد با محتوای فایل جایگزین می‌شوند؛ گروه‌های شبکه و حساب کاربری دست‌نخورده می‌مانند.</p>
        <div class="upload-zone" id="bkZone" tabindex="0" role="button">
          ${icon('upload', 26)}
          <strong id="bkFileName">${pendingImport ? esc(pendingName) : 'فایل پشتیبان را اینجا رها کنید یا کلیک کنید'}</strong>
          <small>${pendingImport ? `${faDigits(pendingImport.tasks?.length || 0)} کار • ${faDigits(pendingImport.contacts?.length || 0)} شخص • ${faDigits(pendingImport.documents?.length || 0)} سند` : 'فقط فایل‌های JSON پشتیبان یادآور'}</small>
        </div>
        <input type="file" id="bkFile" accept="application/json,.json" hidden>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
          <button type="button" class="btn btn-outline" id="bkImport" ${pendingImport ? '' : 'disabled'}>${icon('rotate-ccw', 17)} بازیابی از فایل</button>
          ${pendingImport ? `<button type="button" class="btn btn-ghost btn-sm" id="bkClear">${icon('x', 15)} حذف انتخاب</button>` : ''}
        </div>
      </section>

      <section class="card backup-card" style="grid-column:1/-1">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap">
          <div style="display:flex;gap:12px;align-items:flex-start">
            <span class="backup-ic" style="background:var(--blue-soft);color:var(--blue);margin:0">${icon('database-backup', 23)}</span>
            <div>
              <h3 style="margin:0">پشتیبان‌های ابری (روی سرور شما)</h3>
              <p style="margin:3px 0 0">یک نسخهٔ کامل از داده‌های محلی روی سرور ذخیره کنید؛ مناسب برای بازگشت سریع قبل از تغییرات بزرگ.</p>
            </div>
          </div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin:14px 0 6px">
          <input class="input" id="bkLabel" maxlength="80" placeholder="برچسب پشتیبان (اختیاری) — مثلاً: قبل از تغییرات آذر" style="flex:1;min-width:220px">
          <button type="button" class="btn btn-primary" id="bkCreate">${icon('cloud-upload', 17)} ثبت پشتیبان ابری</button>
        </div>
        <div class="snapshot-list" id="bkSnapshots">
          ${state.backups.length ? state.backups.map(b => `
            <div class="snapshot-row">
              <span class="backup-ic" style="width:36px;height:36px;border-radius:11px;margin:0;background:var(--surface-3);color:var(--ink-2)">${icon('hard-drive-download', 17)}</span>
              <div class="snap-main"><strong>${esc(b.label || 'پشتیبان دستی')}</strong><small>${esc(formatJalali(new Date(b.createdAt), { weekday: true, time: true }))} • ${esc(formatBytes(b.size))}</small></div>
              <button type="button" class="btn btn-soft btn-sm" data-restore="${esc(b.id)}">${icon('rotate-ccw', 15)} بازیابی</button>
              <button type="button" class="icon-btn sm danger" data-del="${esc(b.id)}" aria-label="حذف پشتیبان">${icon('trash-2', 15)}</button>
            </div>`).join('') : emptyState({ iconName: 'database-backup', title: 'هنوز پشتیبان ابری ندارید', text: 'با دکمهٔ «ثبت پشتیبان ابری» اولین نسخه را ذخیره کنید.' })}
        </div>
      </section>

      <section class="card backup-card" style="grid-column:1/-1">
        <div style="display:flex;gap:12px;align-items:flex-start">
          <span class="backup-ic" style="background:var(--violet-soft);color:var(--violet);margin:0">${icon('key-round', 23)}</span>
          <div style="flex:1;min-width:0">
            <h3 style="margin:0">کد بازیابی حساب</h3>
            <p style="margin:3px 0 0">اگر این دستگاه را عوض کردید یا داده‌های مرورگر پاک شد، با این کد حساب و گروه‌های شبکه‌تان را روی دستگاه جدید بازیابی کنید. کد فقط یک‌بار در سرور ذخیره می‌شود (به‌صورت هش) و پس از هر بازیابی، کد جدیدی ساخته می‌شود.</p>
            <div class="recovery-box">
              <span class="recovery-code" id="bkWrapCode">${code ? esc(code) : 'کد بازیابی روی این دستگاه ذخیره نشده است'}</span>
              <div style="display:flex;gap:6px;flex-wrap:wrap">
                ${code ? `<button type="button" class="btn btn-soft btn-sm" id="bkCopy">${icon('copy', 15)} کپی کد</button>` : ''}
                <button type="button" class="btn btn-outline btn-sm" id="bkRegen">${icon('refresh-cw', 15)} ${code ? 'تولید کد جدید' : 'ساخت کد بازیابی'}</button>
              </div>
            </div>
            <ul class="steps-list">
              <li><b>۱</b><span>کد را در جای امن (مدیر رمز عبور یا کاغذ) نگه دارید؛ دیگر نمایش داده نمی‌شود مگر روی همین دستگاه.</span></li>
              <li><b>۲</b><span>در دستگاه جدید، در صفحهٔ ورود گزینهٔ «ورود با کد بازیابی» را بزنید و کد را وارد کنید.</span></li>
              <li><b>۳</b><span>پس از بازیابی، کد جدید نمایش داده می‌شود؛ کد قبلی دیگر معتبر نیست.</span></li>
            </ul>
          </div>
        </div>
      </section>
    </div>`;

  bind(c);
}

function bind(c) {
  const $ = (s) => rootEl.querySelector(s);
  $('#bkExport')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget; setLoading(btn, true, 'در حال آماده‌سازی…');
    try {
      const data = await fetchExport();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `yadavar-backup-${dayKey(new Date())}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
      toast(`فایل پشتیبان با ${faDigits(c.tasks)} کار، ${faDigits(c.contacts)} شخص و ${faDigits(c.docs)} سند دانلود شد.`, 'success');
    } catch (err) { toast(err.message || 'خروجی گرفتن ناموفق بود.', 'error'); }
    finally { setLoading(btn, false); }
  });

  const fileInput = $('#bkFile'), zone = $('#bkZone');
  zone?.addEventListener('click', () => fileInput.click());
  zone?.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); } });
  zone?.addEventListener('dragover', (e) => { e.preventDefault(); zone.style.borderColor = 'var(--primary)'; });
  zone?.addEventListener('dragleave', () => { zone.style.borderColor = ''; });
  zone?.addEventListener('drop', (e) => { e.preventDefault(); zone.style.borderColor = ''; const f = e.dataTransfer.files?.[0]; if (f) handleFile(f); });
  fileInput?.addEventListener('change', () => { const f = fileInput.files?.[0]; if (f) handleFile(f); });

  async function handleFile(file) {
    if (file.size > 8 * 1024 * 1024) { toast('حجم فایل پشتیبان بیش از حد مجاز (۸ مگابایت) است.', 'error'); return; }
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      if (!data || data.app !== 'yadavar' || !Array.isArray(data.tasks) || !Array.isArray(data.contacts) || !Array.isArray(data.documents)) {
        throw new Error('ساختار فایل با پشتیبان یادآور سازگار نیست.');
      }
      pendingImport = data; pendingName = file.name;
      toast('فایل پشتیبان شناسایی شد؛ برای اعمال، «بازیابی از فایل» را بزنید.', 'success');
      paint();
    } catch (err) { toast(err.message || 'خواندن فایل ناموفق بود.', 'error'); }
  }

  $('#bkImport')?.addEventListener('click', async () => {
    if (!pendingImport) return;
    const ok = await confirmDialog({
      title: 'بازیابی از فایل پشتیبان؟',
      message: `داده‌های فعلی (${faDigits(c.tasks)} کار، ${faDigits(c.contacts)} شخص، ${faDigits(c.docs)} سند) با محتوای فایل «${esc(pendingName)}» جایگزین می‌شوند. این عمل قابل بازگشت نیست؛ پیش از ادامه یک پشتیبان ابری بگیرید.`,
      confirmText: 'بله، بازیابی کن', danger: true, iconName: 'rotate-ccw'
    });
    if (!ok) return;
    try {
      const res = await importData(pendingImport);
      pendingImport = null; pendingName = '';
      toast(`بازیابی انجام شد: ${faDigits(res.counts.tasks)} کار، ${faDigits(res.counts.contacts)} شخص و ${faDigits(res.counts.documents)} سند.`, 'success', { duration: 5000 });
      paint();
    } catch (err) { toast(err.message || 'بازیابی ناموفق بود.', 'error'); }
  });
  $('#bkClear')?.addEventListener('click', () => { pendingImport = null; pendingName = ''; paint(); });

  $('#bkCreate')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget; setLoading(btn, true, 'در حال ذخیره…');
    try {
      const label = $('#bkLabel')?.value.trim() || '';
      const b = await createBackup(label);
      toast(`پشتیبان ابری «${b.label}» ثبت شد.`, 'success');
      paint();
    } catch (err) { setLoading(btn, false); toast(err.message || 'ثبت پشتیبان ناموفق بود.', 'error'); }
  });

  rootEl.querySelectorAll('[data-restore]').forEach(btn => btn.addEventListener('click', async () => {
    const b = state.backups.find(x => x.id === btn.dataset.restore); if (!b) return;
    const ok = await confirmDialog({
      title: 'بازیابی این پشتیبان؟',
      message: `داده‌های فعلی با نسخهٔ «${esc(b.label || 'پشتیبان')}» (${esc(formatJalali(new Date(b.createdAt), { time: true }))}) جایگزین می‌شوند. گروه‌های شبکه و حساب دست‌نخورده می‌مانند.`,
      confirmText: 'بازیابی', danger: true, iconName: 'rotate-ccw'
    });
    if (!ok) return;
    try {
      const res = await restoreBackup(b.id);
      toast(`بازیابی انجام شد: ${faDigits(res.counts.tasks)} کار، ${faDigits(res.counts.contacts)} شخص و ${faDigits(res.counts.documents)} سند.`, 'success', { duration: 5000 });
      paint();
    } catch (err) { toast(err.message || 'بازیابی ناموفق بود.', 'error'); }
  }));

  rootEl.querySelectorAll('[data-del]').forEach(btn => btn.addEventListener('click', async () => {
    const b = state.backups.find(x => x.id === btn.dataset.del); if (!b) return;
    const ok = await confirmDialog({ title: 'حذف پشتیبان ابری؟', message: `نسخهٔ «${esc(b.label || 'پشتیبان')}» برای همیشه حذف می‌شود.`, confirmText: 'حذف', danger: true, iconName: 'trash-2' });
    if (!ok) return;
    try { await deleteBackup(b.id); toast('پشتیبان حذف شد.', 'info'); paint(); } catch (err) { toast(err.message, 'error'); }
  }));

  $('#bkCopy')?.addEventListener('click', async () => {
    const code = recoveryCode(); if (!code) return;
    try { await navigator.clipboard.writeText(code); toast('کد بازیابی کپی شد.', 'success'); }
    catch (_) { toast('کپی خودکار ممکن نشد؛ کد را دستی یادداشت کنید.', 'warning'); }
  });
  $('#bkRegen')?.addEventListener('click', async () => {
    const had = !!recoveryCode();
    const ok = await confirmDialog({
      title: had ? 'تولید کد بازیابی جدید؟' : 'ساخت کد بازیابی؟',
      message: had ? 'کد قبلی دیگر معتبر نخواهد بود. کد جدید را در جای امن نگه دارید.' : 'یک کد ۱۶ نویسه‌ای ساخته می‌شود که با آن می‌توانید در دستگاه دیگر وارد شوید.',
      confirmText: had ? 'تولید کد جدید' : 'ساخت کد', iconName: 'key-round'
    });
    if (!ok) return;
    try { const code = await regenerateRecovery(); toast('کد بازیابی جدید ساخته شد؛ آن را کپی و در جای امن نگه دارید.', 'success', { duration: 5000 }); paint(); void code; }
    catch (err) { toast(err.message || 'تولید کد ناموفق بود.', 'error'); }
  });
}
