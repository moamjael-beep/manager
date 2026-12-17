import { openModal } from './ui.js';
import { icon } from './icons.js';
import {
  toJalali, toGregorian, monthGrid, addJalaliMonths, MONTHS, WEEKDAYS_SHORT,
  addDays, startOfDay, holidayOf
} from './jalali.js';
import { faDigits, esc } from './utils.js';

/**
 * انتخابگر تاریخ و ساعت شمسی
 * @param {{value?: Date|string|null, withTime?: boolean, allowClear?: boolean, title?: string}} opts
 * @returns {Promise<Date|null|undefined>} Date انتخاب‌شده، null برای «بدون تاریخ»، undefined برای انصراف
 */
export function pickDateTime(opts = {}) {
  const { value = null, withTime = true, allowClear = true, title = 'انتخاب تاریخ و ساعت' } = opts;
  const initial = value ? new Date(value) : new Date();
  const valid = !Number.isNaN(initial.getTime());
  let selected = valid ? new Date(initial) : new Date();
  let hasValue = value !== null && value !== undefined && valid;
  let j = toJalali(hasValue ? selected : new Date());
  let view = { jy: j.jy, jm: j.jm };
  let hour = selected.getHours();
  let minute = Math.round(selected.getMinutes() / 5) * 5;
  if (minute === 60) { minute = 0; hour = (hour + 1) % 24; }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => { if (settled) return; settled = true; resolve(val); };

    const modal = openModal({
      title,
      size: 'sm',
      className: 'datepicker-modal',
      body: `<div class="dp" id="dpRoot"></div>`,
      footer: `
        ${allowClear ? `<button type="button" class="btn btn-ghost dp-clear">بدون تاریخ</button>` : '<span></span>'}
        <div class="dp-foot-actions">
          <button type="button" class="btn btn-ghost" data-modal-close>انصراف</button>
          <button type="button" class="btn btn-primary dp-ok">${icon('check', 18)} تأیید</button>
        </div>`,
      onMount(m) { m.onClose = () => finish(undefined); }
    });
    const root = modal.wrap.querySelector('#dpRoot');

    function render() {
      const cells = monthGrid(view.jy, view.jm);
      const selKey = hasValue ? `${selected.getFullYear()}-${selected.getMonth()}-${selected.getDate()}` : '';
      const today = new Date();
      const todayKey = `${today.getFullYear()}-${today.getMonth()}-${today.getDate()}`;
      root.innerHTML = `
        <div class="dp-head">
          <button type="button" class="icon-btn" data-dp="prev" aria-label="ماه قبل">${icon('chevron-right', 20)}</button>
          <div class="dp-title">${icon('calendar-days', 18)} <strong>${MONTHS[view.jm - 1]} ${faDigits(view.jy)}</strong></div>
          <button type="button" class="icon-btn" data-dp="next" aria-label="ماه بعد">${icon('chevron-left', 20)}</button>
        </div>
        <div class="dp-week">${WEEKDAYS_SHORT.map((d, i) => `<span class="${i === 6 ? 'off' : ''}">${d}</span>`).join('')}</div>
        <div class="dp-grid">
          ${cells.map(c => {
            const jj = toJalali(c.date);
            const key = `${c.date.getFullYear()}-${c.date.getMonth()}-${c.date.getDate()}`;
            const isSel = c.inMonth && key === selKey;
            const isToday = key === todayKey;
            const hol = c.inMonth ? holidayOf(jj.jy, jj.jm, jj.jd) : null;
            const wd = (c.date.getDay() + 1) % 7;
            return `<button type="button" class="dp-day ${c.inMonth ? '' : 'muted'} ${isSel ? 'selected' : ''} ${isToday ? 'today' : ''} ${wd === 6 ? 'holiday' : ''}"
              data-dp="day" data-date="${c.date.getFullYear()}-${c.date.getMonth() + 1}-${c.date.getDate()}" ${c.inMonth ? '' : 'disabled'} title="${hol ? esc(hol) : ''}">
              <span>${faDigits(jj.jd)}</span>${hol ? '<i class="dp-dot"></i>' : ''}
            </button>`;
          }).join('')}
        </div>
        <div class="dp-shortcuts">
          <button type="button" class="chip-btn" data-dp="quick" data-days="0">امروز</button>
          <button type="button" class="chip-btn" data-dp="quick" data-days="1">فردا</button>
          <button type="button" class="chip-btn" data-dp="quick" data-days="7">هفته بعد</button>
        </div>
        ${withTime ? `
          <div class="dp-time">
            <span class="dp-time-label">${icon('clock', 17)} ساعت</span>
            <div class="dp-time-selects">
              <select class="input dp-hour" aria-label="ساعت">
                ${Array.from({ length: 24 }, (_, h) => `<option value="${h}" ${h === hour ? 'selected' : ''}>${faDigits(String(h).padStart(2, '0'))}</option>`).join('')}
              </select>
              <span>:</span>
              <select class="input dp-minute" aria-label="دقیقه">
                ${Array.from({ length: 60 }, (_, m) => `<option value="${m}" ${m === minute ? 'selected' : ''}>${faDigits(String(m).padStart(2, '0'))}</option>`).join('')}
              </select>
            </div>
          </div>` : ''}
        <div class="dp-preview">
          ${hasValue
            ? `${icon('calendar', 16)} <span>${faDigits(toJalali(selected).jd)} ${MONTHS[toJalali(selected).jm - 1]} ${faDigits(toJalali(selected).jy)}${withTime ? `، ساعت ${faDigits(String(hour).padStart(2, '0'))}:${faDigits(String(minute).padStart(2, '0'))}` : ''}</span>`
            : `${icon('calendar', 16)} <span>تاریخی انتخاب نشده است</span>`}
        </div>`;
    }

    function applyTime() {
      const hSel = root.querySelector('.dp-hour');
      const mSel = root.querySelector('.dp-minute');
      if (hSel) hour = Number(hSel.value);
      if (mSel) minute = Number(mSel.value);
    }

    root.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-dp]');
      if (!btn) return;
      const act = btn.dataset.dp;
      if (act === 'prev' || act === 'next') {
        view = addJalaliMonths(view.jy, view.jm, act === 'next' ? 1 : -1);
        render();
      } else if (act === 'day') {
        applyTime();
        const [y, m, d] = btn.dataset.date.split('-').map(Number);
        selected = new Date(y, m - 1, d, hour, minute, 0, 0);
        hasValue = true;
        render();
      } else if (act === 'quick') {
        applyTime();
        const days = Number(btn.dataset.days) || 0;
        const base = addDays(startOfDay(new Date()), days);
        selected = new Date(base.getFullYear(), base.getMonth(), base.getDate(), hour, minute, 0, 0);
        hasValue = true;
        view = { jy: toJalali(selected).jy, jm: toJalali(selected).jm };
        render();
      }
    });
    root.addEventListener('change', (e) => {
      if (e.target.classList.contains('dp-hour') || e.target.classList.contains('dp-minute')) {
        applyTime();
        if (hasValue) selected = new Date(selected.getFullYear(), selected.getMonth(), selected.getDate(), hour, minute, 0, 0);
        render();
      }
    });
    const clearBtn = modal.wrap.querySelector('.dp-clear');
    if (clearBtn) clearBtn.addEventListener('click', () => { finish(null); modal.close(); });
    modal.wrap.querySelector('.dp-ok').addEventListener('click', () => {
      applyTime();
      if (!hasValue) { finish(null); modal.close(); return; }
      const out = new Date(selected.getFullYear(), selected.getMonth(), selected.getDate(), withTime ? hour : 0, withTime ? minute : 0, 0, 0);
      finish(out);
      modal.close();
    });
    render();
  });
}
