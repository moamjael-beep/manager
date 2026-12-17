import {
  state, updateProfile, saveSettings, seedDemo, wipeLocalData, logoutAccount, COLORS
} from '../store.js';
import { icon } from '../icons.js';
import { confirmDialog, toast, setLoading } from '../ui.js';
import { esc, initials, faDigits, formatJalali } from '../utils.js';

let rootEl = null;
let color = COLORS[0];

export async function render(root) {
  rootEl = root;
  color = state.user?.color || COLORS[0];
  paint();
  return () => { rootEl = null; };
}

function paint() {
  if (!rootEl) return;
  const u = state.user;
  const s = state.settings;
  const notifSupported = 'Notification' in window;
  const notifPerm = notifSupported ? Notification.permission : 'unsupported';
  rootEl.innerHTML = `
    <div class="page-head">
      <div class="page-head-text">
        <h2>تنظیمات</h2>
        <p>حساب کاربری، ظاهر داشبورد، اعلان‌ها و مدیریت داده‌ها را شخصی‌سازی کنید.</p>
      </div>
      <div class="page-head-actions">
        <span class="badge muted">${icon('history', 14)} عضویت از ${esc(formatJalali(new Date(u.createdAt), { withYear: true }))}</span>
      </div>
    </div>

    <div class="settings-grid">
      <section class="card settings-card">
        <h3>${icon('user-round', 18)} حساب کاربری</h3>
        <p>نام نمایشی و رنگ حساب شما در داشبورد، چت گروهی و فهرست اعضا نمایش داده می‌شود.</p>
        <div class="profile-row">
          <span class="avatar lg" id="stAvatar" style="background:${esc(color)}">${esc(initials(u.name))}</span>
          <div style="flex:1;min-width:0">
            <div class="field">
              <label class="field-label" for="stName">نام نمایشی</label>
              <input class="input" id="stName" maxlength="40" value="${esc(u.name)}" placeholder="نام شما">
            </div>
          </div>
        </div>
        <div class="field" style="margin-bottom:14px">
          <span class="field-label">رنگ حساب</span>
          <div class="color-swatches" id="stColors">
            ${COLORS.map(c => `<button type="button" class="swatch ${c === color ? 'active' : ''}" data-color="${c}" style="background:${c}" aria-label="رنگ">${c === color ? icon('check', 13) : ''}</button>`).join('')}
          </div>
        </div>
        <button type="button" class="btn btn-primary" id="stSaveProfile">${icon('check', 17)} ذخیرهٔ مشخصات</button>
      </section>

      <section class="card settings-card">
        <h3>${icon('palette', 18)} ظاهر و صدا</h3>
        <p>حالت نمایش را انتخاب کنید؛ تغییر بلافاصله روی کل داشبورد اعمال می‌شود.</p>
        <div class="theme-cards" id="stThemes">
          ${[{ k: 'light', l: 'روشن', ic: 'sun' }, { k: 'dark', l: 'تاریک', ic: 'moon' }, { k: 'system', l: 'خودکار سیستم', ic: 'smartphone' }].map(t => `
            <button type="button" class="theme-card ${s.theme === t.k ? 'active' : ''}" data-theme="${t.k}">
              <div class="theme-preview ${t.k}"></div>
              <span>${icon(t.ic, 14)} ${t.l}</span>
            </button>`).join('')}
        </div>
        <div style="margin-top:14px">
          <div class="setting-row">
            <div><strong>${icon('volume-2', 15)} صدای اعلان پیام‌ها</strong><small>هنگام دریافت پیام جدید در گروه‌های دیگر، صدای کوتاه پخش شود.</small></div>
            <label class="switch"><input type="checkbox" id="stSound" ${s.sound ? 'checked' : ''} aria-label="صدای اعلان"><span></span></label>
          </div>
          <div class="setting-row">
            <div><strong>${icon('bell', 15)} اعلان مرورگر برای یادآورها</strong><small>${notifSupported
              ? (notifPerm === 'granted' ? 'فعال است؛ هنگام رسیدن سررسید، اعلان سیستمی نمایش داده می‌شود.' : notifPerm === 'denied' ? 'مرورگر اجازهٔ اعلان را نداده؛ از تنظیمات سایت آن را فعال کنید.' : 'با فعال‌سازی، اجازهٔ نمایش اعلان از مرورگر خواسته می‌شود.')
              : 'مرورگر شما از اعلان سیستمی پشتیبانی نمی‌کند؛ اعلان‌های درون‌برنامه‌ای فعال هستند.'}</small></div>
            <label class="switch"><input type="checkbox" id="stNotif" ${s.notifications && notifPerm === 'granted' ? 'checked' : ''} ${notifSupported && notifPerm !== 'denied' ? '' : 'disabled'} aria-label="اعلان مرورگر"><span></span></label>
          </div>
        </div>
      </section>

      <section class="card settings-card">
        <h3>${icon('database-backup', 18)} داده‌ها و پشتیبان</h3>
        <p>داده‌های محلی شما روی سرور همین برنامه نگهداری می‌شود؛ می‌توانید نمونه بارگذاری کنید یا داده‌ها را پاک کنید.</p>
        <div class="fin-eq" style="margin-bottom:14px">
          <div class="fin-box"><small>کارها</small><strong>${faDigits(state.tasks.length)}</strong></div>
          <div class="fin-box"><small>اشخاص</small><strong>${faDigits(state.contacts.length)}</strong></div>
          <div class="fin-box"><small>اسناد</small><strong>${faDigits(state.documents.length)}</strong></div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <a href="#/backup" class="btn btn-soft">${icon('shield-check', 17)} پشتیبان و بازیابی</a>
          <button type="button" class="btn btn-outline" id="stDemo" ${state.tasks.length || state.contacts.length || state.documents.length ? 'disabled title="ابتدا داده‌های فعلی را پاک کنید"' : ''}>${icon('sparkles', 17)} بارگذاری داده نمونه</button>
        </div>
        <div class="detail-box" style="margin-top:14px;border-color:rgba(201,75,87,.3);background:var(--danger-soft)">
          <small style="color:var(--danger)">${icon('triangle-alert', 13)} منطقهٔ خطر</small>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:5px">
            <span style="font-size:12px;color:var(--ink-2)">پاک‌سازی همهٔ کارها، گروه‌های کاری، اشخاص و اسناد حسابداری (گروه‌های شبکه و پشتیبان‌ها باقی می‌مانند).</span>
            <button type="button" class="btn btn-danger btn-sm" id="stWipe">${icon('trash-2', 15)} پاک‌سازی داده‌های محلی</button>
          </div>
        </div>
      </section>

      <section class="card settings-card">
        <h3>${icon('shield-check', 18)} امنیت و حساب</h3>
        <p>این برنامه با احراز هویت دستگاهی و کنترل دسترسی سمت سرور کار می‌کند؛ اطلاعات گروه‌ها فقط برای اعضای همان گروه قابل مشاهده است.</p>
        <ul class="steps-list" style="margin-bottom:14px">
          <li><b>${icon('lock', 13)}</b><span>نشست‌ها ۳۰ روزه هستند و با خروج از حساب باطل می‌شوند.</span></li>
          <li><b>${icon('key-round', 13)}</b><span>کد بازیابی فقط به‌صورت هش‌شده روی سرور نگهداری می‌شود.</span></li>
          <li><b>${icon('shield-check', 13)}</b><span>رمزهای گروه‌ها و پیام‌ها سمت سرور اعتبارسنجی می‌شوند؛ حتی با داشتن کد صفحه، دسترسی بدون عضویت ممکن نیست.</span></li>
        </ul>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <button type="button" class="btn btn-outline" id="stLogout">${icon('log-out', 17)} خروج از حساب</button>
          <span class="field-hint">برای ورود دوباره به کد بازیابی نیاز دارید؛ آن را در بخش پشتیبان ببینید.</span>
        </div>
      </section>
    </div>

    <div class="card card-pad" style="margin-top:18px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
      <div style="display:flex;align-items:center;gap:9px">
        <span class="brand-mark" style="width:36px;height:36px;border-radius:11px;background:linear-gradient(145deg,var(--primary-3),var(--primary));display:grid;place-items:center;color:#fff">${icon('sparkles', 18)}</span>
        <div><strong style="font-size:13px">یادآور — داشبورد هوشمند</strong><div class="field-hint">نسخهٔ ۲٫۰ • بازطراحی کامل با معماری جدید فرانت‌اند و بک‌اند</div></div>
      </div>
      <span class="badge primary">${icon('circle-check', 13)} تمام داده‌ها روی سرور شما</span>
    </div>`;

  bind();
}

function bind() {
  const $ = (s) => rootEl.querySelector(s);
  $('#stColors')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-color]'); if (!b) return;
    color = b.dataset.color;
    rootEl.querySelectorAll('#stColors .swatch').forEach(s => { s.classList.toggle('active', s === b); s.innerHTML = s === b ? icon('check', 13) : ''; });
    const av = $('#stAvatar'); if (av) av.style.background = color;
  });
  $('#stName')?.addEventListener('input', () => {
    const av = $('#stAvatar'); if (av) av.textContent = initials($('#stName').value.trim() || '؟');
  });
  $('#stSaveProfile')?.addEventListener('click', async (e) => {
    const name = $('#stName').value.trim();
    if (!name) { $('#stName').classList.add('invalid'); $('#stName').focus(); return; }
    const btn = e.currentTarget; setLoading(btn, true, 'در حال ذخیره…');
    try {
      await updateProfile({ name, color });
      toast('مشخصات حساب به‌روزرسانی شد.', 'success');
      paint();
    } catch (err) { setLoading(btn, false); toast(err.message || 'ذخیره ناموفق بود.', 'error'); }
  });

  $('#stThemes')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-theme]'); if (!b) return;
    saveSettings({ theme: b.dataset.theme });
    paint();
  });
  $('#stSound')?.addEventListener('change', (e) => { saveSettings({ sound: e.target.checked }); toast(e.target.checked ? 'صدای اعلان روشن شد.' : 'صدای اعلان خاموش شد.', 'info', { duration: 1800 }); });
  $('#stNotif')?.addEventListener('change', async (e) => {
    if (!e.target.checked) { saveSettings({ notifications: false }); return; }
    try {
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        saveSettings({ notifications: true });
        toast('اعلان مرورگر فعال شد.', 'success');
        try { new Notification('یادآور', { body: 'اعلان‌ها با موفقیت فعال شدند. 🎉', icon: '/icons/icon-192.png' }); } catch (_) { /* ignore */ }
      } else {
        saveSettings({ notifications: false });
        e.target.checked = false;
        toast('اجازهٔ اعلان داده نشد؛ از تنظیمات مرورگر می‌توانید فعال کنید.', 'warning');
      }
    } catch (_) { saveSettings({ notifications: false }); e.target.checked = false; toast('فعال‌سازی اعلان ممکن نشد.', 'error'); }
    paint();
  });

  $('#stDemo')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget; setLoading(btn, true, 'در حال بارگذاری…');
    try { await seedDemo(); toast('داده‌های نمونه بارگذاری شد.', 'success'); paint(); }
    catch (err) { setLoading(btn, false); toast(err.message || 'بارگذاری داده نمونه ناموفق بود.', 'error'); }
  });
  $('#stWipe')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'پاک‌سازی همهٔ داده‌های محلی؟',
      message: 'همهٔ کارها، گروه‌های کاری، اشخاص و اسناد حسابداری برای همیشه حذف می‌شوند. گروه‌های شبکه و پشتیبان‌های ابری دست‌نخورده می‌مانند. پیشنهاد می‌کنیم اول یک پشتیبان بگیرید.',
      confirmText: 'بله، پاک کن', danger: true, iconName: 'trash-2'
    });
    if (!ok) return;
    try { await wipeLocalData(); toast('داده‌های محلی پاک شد.', 'info'); paint(); }
    catch (err) { toast(err.message || 'پاک‌سازی ناموفق بود.', 'error'); }
  });
  $('#stLogout')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'خروج از حساب؟',
      message: 'برای ورود دوباره به کد بازیابی نیاز دارید. اگر کد را ندارید، ابتدا از بخش پشتیبان آن را کپی کنید.',
      confirmText: 'خروج از حساب', danger: true, iconName: 'log-out'
    });
    if (!ok) return;
    await logoutAccount();
    location.hash = '#/dashboard';
    location.reload();
  });
}
