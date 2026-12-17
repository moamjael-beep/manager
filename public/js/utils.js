import { toJalali, MONTHS, WEEKDAYS, weekdayIndex, startOfDay, addDays, sameDay, dayKey } from './jalali.js';

export { dayKey };

export const FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

export function faDigits(input) {
  return String(input ?? '').replace(/[0-9]/g, (d) => FA_DIGITS[+d]).replace(/,/g, '٬');
}
export function enDigits(input) {
  return String(input ?? '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}
export function formatNum(n, digits = 0) {
  const v = Number(n) || 0;
  return v.toLocaleString('fa-IR', { maximumFractionDigits: digits, minimumFractionDigits: 0 });
}
export function formatToman(n, { short = false, unit = true } = {}) {
  const v = Number(n) || 0;
  const sign = v < 0 ? '−' : '';
  const a = Math.abs(v);
  if (short) {
    let out;
    if (a >= 1e9) out = `${formatNum(a / 1e9, 1)} میلیارد`;
    else if (a >= 1e6) out = `${formatNum(a / 1e6, 1)} میلیون`;
    else if (a >= 1e3) out = `${formatNum(a / 1e3, 0)} هزار`;
    else out = formatNum(a);
    return `${sign}${out}${unit ? ' تومان' : ''}`;
  }
  return `${sign}${formatNum(Math.round(a))}${unit ? ' تومان' : ''}`;
}
export function parseAmountInput(v) {
  const s = enDigits(String(v ?? '')).replace(/[^\d.]/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}
export function formatBytes(n) {
  const b = Number(n) || 0;
  if (b < 1024) return `${formatNum(b)} بایت`;
  if (b < 1024 * 1024) return `${formatNum(b / 1024, 1)} کیلوبایت`;
  return `${formatNum(b / 1024 / 1024, 1)} مگابایت`;
}

export function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
export const escAttr = esc;

export function pad2(n) { return String(n).padStart(2, '0'); }
export function hhmm(date) {
  const d = date instanceof Date ? date : new Date(date);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** «۲۶ آذر ۱۴۰۵» یا با گزینه‌ها: weekday, time, short, withYear */
export function formatJalali(input, { weekday = false, time = false, short = false, withYear = true } = {}) {
  if (!input) return '';
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  const j = toJalali(d);
  let out = '';
  if (weekday) out += `${WEEKDAYS[weekdayIndex(d)]} `;
  if (short) out += `${faDigits(j.jd)} ${MONTHS[j.jm - 1]}`;
  else out += `${faDigits(j.jd)} ${MONTHS[j.jm - 1]}${withYear ? ` ${faDigits(j.jy)}` : ''}`;
  if (time) out += `، ساعت ${faDigits(hhmm(d))}`;
  return out;
}
export function formatJalaliNumeric(input) {
  if (!input) return '';
  const d = input instanceof Date ? input : new Date(input);
  const j = toJalali(d);
  return `${faDigits(j.jy)}/${faDigits(pad2(j.jm))}/${faDigits(pad2(j.jd))}`;
}
export function formatDayKeyJalali(key, opts) {
  if (!key) return '';
  const [y, m, d] = String(key).slice(0, 10).split('-').map(Number);
  return formatJalali(new Date(y, (m || 1) - 1, d || 1), opts);
}

/** زمان نسبی سررسید: { text, tone } — tone: danger | warn | ok | muted | done */
export function relativeDue(iso, { done = false } = {}) {
  if (!iso) return { text: 'بدون سررسید', tone: 'muted' };
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return { text: 'بدون سررسید', tone: 'muted' };
  if (done) return { text: formatJalali(d, { short: true, time: true }), tone: 'done' };
  const now = new Date();
  const today = startOfDay(now);
  const target = startOfDay(d);
  const diffDays = Math.round((target - today) / 86400000);
  const t = faDigits(hhmm(d));
  if (diffDays === 0) {
    const passed = d.getTime() < now.getTime();
    return { text: passed ? `امروز، ${t} (گذشته)` : `امروز، ${t}`, tone: passed ? 'danger' : 'warn' };
  }
  if (diffDays === 1) return { text: `فردا، ${t}`, tone: 'ok' };
  if (diffDays === 2) return { text: `پس‌فردا، ${t}`, tone: 'ok' };
  if (diffDays > 0 && diffDays <= 7) return { text: `${faDigits(diffDays)} روز دیگر، ${t}`, tone: 'ok' };
  if (diffDays > 7) return { text: formatJalali(d, { short: true, time: true, withYear: target.getFullYear() !== today.getFullYear() }), tone: 'muted' };
  if (diffDays === -1) return { text: `دیروز، ${t}`, tone: 'danger' };
  return { text: `${faDigits(Math.abs(diffDays))} روز پیش، ${t}`, tone: 'danger' };
}
export function timeAgo(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const sec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
  if (sec < 60) return 'همین حالا';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${faDigits(min)} دقیقه پیش`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${faDigits(hr)} ساعت پیش`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${faDigits(day)} روز پیش`;
  return formatJalali(d, { short: true });
}
export function messageTime(iso) {
  const d = new Date(iso);
  const now = new Date();
  if (sameDay(d, now)) return faDigits(hhmm(d));
  const y = addDays(now, -1);
  if (sameDay(d, y)) return `دیروز ${faDigits(hhmm(d))}`;
  return formatJalali(d, { short: true, time: false });
}

export function greeting() {
  const h = new Date().getHours();
  if (h < 5) return 'شب بخیر';
  if (h < 12) return 'صبح بخیر';
  if (h < 17) return 'وقت بخیر';
  if (h < 20) return 'عصر بخیر';
  return 'شب بخیر';
}

export function initials(name) {
  const parts = String(name || '؟').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '؟';
  if (parts.length === 1) return parts[0].slice(0, 2);
  return (parts[0][0] || '') + (parts[1][0] || '');
}
export function hexToRgba(hex, alpha = 1) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex || '');
  if (!m) return `rgba(15,107,87,${alpha})`;
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${alpha})`;
}
export function debounce(fn, ms = 200) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}
export function uid() {
  if (crypto && crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}
export function clone(obj) { return JSON.parse(JSON.stringify(obj)); }
export function isMobile() { return window.matchMedia('(max-width: 760px)').matches; }
export function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }

export function taskDeadlineDate(task) { return task.deadline ? new Date(task.deadline) : null; }
export function isOverdue(task) {
  return task.status !== 'done' && task.deadline && new Date(task.deadline).getTime() < Date.now();
}
export function sortTasks(tasks) {
  const pr = { urgent: 0, high: 1, normal: 2, low: 3 };
  return [...tasks].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'done' ? 1 : -1;
    if (!!b.pinned !== !!a.pinned) return b.pinned ? 1 : -1;
    const ad = a.deadline ? new Date(a.deadline).getTime() : 8.64e15;
    const bd = b.deadline ? new Date(b.deadline).getTime() : 8.64e15;
    if (ad !== bd) return ad - bd;
    return (pr[a.priority] ?? 2) - (pr[b.priority] ?? 2);
  });
}
export function todayKey() { return dayKey(new Date()); }
