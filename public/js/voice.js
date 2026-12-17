import { openModal, toast } from './ui.js';
import { icon } from './icons.js';
import { toJalali, toGregorian, addJalaliMonths, jalaliMonthDays, weekdayIndex, addDays, startOfDay } from './jalali.js';
import { enDigits, faDigits, formatJalali, formatToman, esc } from './utils.js';

/* ─────────────────────────  واژه‌نامهٔ اعداد فارسی  ───────────────────────── */
const NUM_WORDS = {
  'صفر': 0, 'یک': 1, 'یه': 1, 'دو': 2, 'سه': 3, 'چهار': 4, 'چار': 4, 'پنج': 5, 'شش': 6, 'شیش': 6,
  'هفت': 7, 'هشت': 8, 'نه': 9, 'ده': 10, 'یازده': 11, 'دوازده': 12, 'سیزده': 13, 'چهارده': 14,
  'پانزده': 15, 'شانزده': 16, 'هفده': 17, 'هجده': 18, 'نوزده': 19, 'بیست': 20, 'سی': 30,
  'چهل': 40, 'پنجاه': 50, 'شصت': 60, 'هفتاد': 70, 'هشتاد': 80, 'نود': 90,
  'صد': 100, 'یکصد': 100, 'دویست': 200, 'سیصد': 300, 'چهارصد': 400, 'پانصد': 500,
  'ششصد': 600, 'هفتصد': 700, 'هشتصد': 800, 'نهصد': 900
};
const SCALES = { 'هزار': 1e3, 'میلیون': 1e6, 'میلیارد': 1e9 };
const CURRENCY = new Set(['تومان', 'تومن', 'تومنی', 'ریال', 'ریالی']);
const PERIODS = new Set(['صبح', 'بامداد', 'ظهر', 'عصر', 'شب', 'بعدازظهر', 'بعدازظهر', 'شبانه']);
const ORDINALS = {
  'اول': 1, 'یکم': 1, 'دوم': 2, 'سوم': 3, 'چهارم': 4, 'پنجم': 5, 'ششم': 6, 'هفتم': 7, 'هشتم': 8,
  'نهم': 9, 'دهم': 10, 'یازدهم': 11, 'دوازدهم': 12, 'سیزدهم': 13, 'چهاردهم': 14, 'پانزدهم': 15,
  'شانزدهم': 16, 'هفدهم': 17, 'هجدهم': 18, 'نوزدهم': 19, 'بیستم': 20, 'بیستویکم': 21, 'بیستودوم': 22,
  'بیستوسوم': 23, 'بیستوچهارم': 24, 'بیستوپنجم': 25, 'بیستوششم': 26, 'بیستوهفتم': 27, 'بیستوهشتم': 28,
  'بیستونهم': 29, 'سیام': 30, 'سیویکم': 31, 'سیویکم': 31
};
const MONTH_NAMES = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند'];
const WEEKDAY_NAMES = { 'شنبه': 0, 'یکشنبه': 1, 'دوشنبه': 2, 'سهشنبه': 3, 'چهارشنبه': 4, 'پنجشنبه': 5, 'جمعه': 6 };

export function normalizeFa(text) {
  return enDigits(String(text || ''))
    .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک').replace(/[أإآ]/g, 'ا').replace(/ؤ/g, 'و').replace(/ئ/g, 'ی').replace(/ة/g, 'ه')
    .replace(/[\u200c\u200f\u200e]/g, '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[،؛]/g, ' ').replace(/\s+/g, ' ').trim();
}

function numWord(tok) {
  if (tok == null) return null;
  if (/^\d+(\.\d+)?$/.test(tok)) return Number(tok);
  return Object.prototype.hasOwnProperty.call(NUM_WORDS, tok) ? NUM_WORDS[tok] : null;
}

/** تبدیل دنبالهٔ واژه‌های عددی به عدد (مثلاً «دو میلیون و پانصد هزار» → ۲۵۰۰۰۰۰) */
export function parseNumberTokens(tokens) {
  let total = 0, current = 0, lastScale = 0, used = false;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === 'و') continue;
    const n = numWord(t);
    if (n !== null) { current += n; used = true; continue; }
    if (SCALES[t]) {
      const sc = SCALES[t];
      total += (current || 1) * sc;
      current = 0; lastScale = sc; used = true; continue;
    }
    if (t === 'نیم') { total += lastScale > 1 ? 0.5 * lastScale : 0.5; current = 0; used = true; continue; }
    if (t === 'ربع') { total += lastScale > 1 ? 0.25 * lastScale : 0.25; current = 0; used = true; continue; }
    break;
  }
  return used ? total + current : null;
}

/** استخراج مبلغ از متن گفتار یا نوشتار */
export function parseAmount(text) {
  const norm = normalizeFa(text);
  if (!norm) return null;
  const tokens = norm.split(' ');
  let best = null;
  for (let i = 0; i < tokens.length; i++) {
    const first = numWord(tokens[i]);
    if (first === null && !SCALES[tokens[i]]) continue;
    // جمع‌آوری دنبالهٔ عددی
    const seq = [];
    let j = i, scaleSeen = false, currencySeen = false;
    while (j < tokens.length) {
      const t = tokens[j];
      if (t === 'و') { seq.push(t); j++; continue; }
      if (numWord(t) !== null || SCALES[t] || t === 'نیم' || t === 'ربع') { if (SCALES[t]) scaleSeen = true; seq.push(t); j++; continue; }
      if (CURRENCY.has(t)) { currencySeen = true; j++; break; }
      break;
    }
    const val = parseNumberTokens(seq);
    if (!(val > 0)) continue;
    const hasCurrencyNear = currencySeen || CURRENCY.has(tokens[j] || '') || CURRENCY.has(tokens[i - 1] || '');
    if (scaleSeen || hasCurrencyNear || val >= 1000) {
      const score = (scaleSeen ? 2 : 0) + (hasCurrencyNear ? 2 : 0) + (val >= 1000 ? 1 : 0);
      if (!best || score > best.score) best = { value: val, score, start: i, end: j };
    }
  }
  return best ? best.value : null;
}

function cleanTitle(text) {
  let t = ` ${text} `;
  const fillers = [
    /(^|\s)یادم باشه(\s+که)?(\s|$)/g, /(^|\s)یادم بیاد(\s+که)?(\s|$)/g,
    /(^|\s)به من یادآوری کن(\s+که)?(\s|$)/g, /(^|\s)یادآوری کن(\s+که)?(\s|$)/g,
    /(^|\s)یادآوری(\s+که)?(\s|$)/g, /(^|\s)لطفا(\s|$)/g, /(^|\s)برای من(\s|$)/g,
    /(^|\s)ثبت کن(\s+که)?(\s|$)/g, /(^|\s)اضافه کن(\s+که)?(\s|$)/g, /(^|\s)یادداشت کن(\s+که)?(\s|$)/g
  ];
  for (const re of fillers) t = t.replace(re, ' ');
  t = t.replace(/^[\s،,.:؛-]+|[\s،,.:؛-]+$/g, '').replace(/\s+/g, ' ').trim();
  t = t.replace(/^که\s+/g, '').trim();
  return t;
}

/**
 * تحلیل کامل یک جملهٔ فارسی: عنوان، سررسید و مبلغ
 * @returns {{title:string, deadline:Date|null, amount:number|null, matchedDate:boolean, matchedTime:boolean, matchedAmount:boolean, defaulted:boolean}}
 */
export function parseUtterance(text, now = new Date()) {
  const norm = normalizeFa(text);
  let work = ' ' + norm + ' ';
  let dateFound = false, timeFound = false, amountFound = false;
  let target = null; // {jy,jm,jd} یا Date
  let explicitDate = false;

  const today = startOfDay(now);
  const todayJ = toJalali(today);

  /* ── ۱) تاریخ: عبارت‌های نسبی ── */
  const relPatterns = [
    { re: /(^|\s)پسفردا(\s|$)/, apply: () => ({ d: addDays(today, 2) }) },
    { re: /(^|\s)پس فردا(\s|$)/, apply: () => ({ d: addDays(today, 2) }) },
    { re: /(^|\s)امروز(\s|$)/, apply: () => ({ d: addDays(today, 0) }) },
    { re: /(^|\s)فردا(\s|$)/, apply: () => ({ d: addDays(today, 1) }) },
    { re: /(^|\s)دیروز(\s|$)/, apply: () => ({ d: addDays(today, -1) }) },
    { re: /(^|\s)(هفتهٔ بعد|هفته بعد|هفته اینده|هفته آینده|هفته دیگر|هفته دیگه)(\s|$)/, apply: () => ({ d: addDays(today, 7) }) },
    { re: /(^|\s)(ماه بعد|ماه اینده|ماه آینده|ماه دیگر|ماه دیگه)(\s|$)/, apply: () => {
      const nm = addJalaliMonths(todayJ.jy, todayJ.jm, 1);
      const g = toGregorian(nm.jy, nm.jm, Math.min(todayJ.jd, jalaliMonthDays(nm.jy, nm.jm)));
      return { d: g };
    } },
    { re: /(^|\s)(آخر هفته|اخر هفته)(\s|$)/, apply: () => {
      const idx = weekdayIndex(today);
      const diff = (5 - idx + 7) % 7; // پنجشنبه
      return { d: addDays(today, diff === 0 && idx !== 5 ? 7 : diff) };
    } }
  ];
  for (const p of relPatterns) {
    const m = work.match(p.re);
    if (m) {
      const r = p.apply();
      target = r.d; dateFound = true; explicitDate = true;
      work = work.replace(p.re, ' ');
      break;
    }
  }

  /* ── ۲) تاریخ: روز + ماه شمسی ── */
  if (!dateFound) {
    const ordKeys = Object.keys(ORDINALS).sort((a, b) => b.length - a.length).join('|');
    const monthKeys = MONTH_NAMES.join('|');
    const re = new RegExp(`(^|\\s)(\\d{1,2}|${ordKeys})\\s+(${monthKeys})(?:\\s+(\\d{4}))?(\\s|$)`);
    const m = work.match(re);
    if (m) {
      const day = /^\d+$/.test(m[2]) ? Number(m[2]) : ORDINALS[m[2]];
      const jm = MONTH_NAMES.indexOf(m[3]) + 1;
      let jy = m[4] ? Number(m[4]) : todayJ.jy;
      if (!m[4] && (jm < todayJ.jm || (jm === todayJ.jm && day < todayJ.jd))) jy += 1;
      if (day >= 1 && day <= jalaliMonthDays(jy, jm)) {
        target = toGregorian(jy, jm, day); dateFound = true; explicitDate = true;
        work = work.replace(re, ' ');
      }
    }
  }

  /* ── ۳) تاریخ: عددی مثل ۱۴۰۵/۱۰/۰۵ ── */
  if (!dateFound) {
    let m = work.match(/(^|\s)(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(\s|$)/);
    if (m) {
      const jy = Number(m[2]), jm = Number(m[3]), jd = Number(m[4]);
      if (jm >= 1 && jm <= 12 && jd >= 1 && jd <= jalaliMonthDays(jy, jm)) {
        target = toGregorian(jy, jm, jd); dateFound = true; explicitDate = true;
        work = work.replace(m[0], ' ');
      }
    } else {
      m = work.match(/(^|\s)(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(\s|$)/);
      if (m) {
        const jy = Number(m[4]), jm = Number(m[2]), jd = Number(m[3]);
        if (jm >= 1 && jm <= 12 && jd >= 1 && jd <= jalaliMonthDays(jy, jm)) {
          target = toGregorian(jy, jm, jd); dateFound = true; explicitDate = true;
          work = work.replace(m[0], ' ');
        }
      }
    }
  }

  /* ── ۴) تاریخ: N روز/هفته/ماه دیگر ── */
  if (!dateFound) {
    const numKeys = Object.keys(NUM_WORDS).sort((a, b) => b.length - a.length).join('|');
    const re = new RegExp(`(^|\\s)(\\d{1,2}|${numKeys})\\s+(روز|هفته|ماه)\\s+(دیگر|دیگه|بعد)(\\s|$)`);
    const m = work.match(re);
    if (m) {
      const n = /^\d+$/.test(m[2]) ? Number(m[2]) : NUM_WORDS[m[2]];
      if (n > 0) {
        if (m[3] === 'روز') target = addDays(today, n);
        else if (m[3] === 'هفته') target = addDays(today, n * 7);
        else {
          const nm = addJalaliMonths(todayJ.jy, todayJ.jm, n);
          target = toGregorian(nm.jy, nm.jm, Math.min(todayJ.jd, jalaliMonthDays(nm.jy, nm.jm)));
        }
        dateFound = true; explicitDate = true;
        work = work.replace(re, ' ');
      }
    }
  }

  /* ── ۵) تاریخ: نام روز هفته ── */
  let weekdayToday = false;
  if (!dateFound) {
    const re = /(^|\s)(یکشنبه|دوشنبه|سهشنبه|چهارشنبه|پنجشنبه|شنبه|جمعه)(\s|$)/;
    const m = work.match(re);
    if (m) {
      const targetIdx = WEEKDAY_NAMES[m[2]];
      const idx = weekdayIndex(today);
      const diff = (targetIdx - idx + 7) % 7;
      weekdayToday = diff === 0;
      target = addDays(today, diff);
      dateFound = true; explicitDate = true;
      work = work.replace(re, ' ');
    }
  }

  /* ── ۶) ساعت: قالب عددی با دونقطه ── */
  let hour = null, minute = 0, period = null;
  let tm = work.match(/(^|\s)(\d{1,2}):(\d{2})(\s|$)/);
  if (tm) {
    const h = Number(tm[2]), mi = Number(tm[3]);
    if (h <= 23 && mi <= 59) { hour = h; minute = mi; timeFound = true; work = work.replace(tm[0], ' '); }
  }

  /* ── ۷) ساعت: «ساعت پنج و نیم» / «ساعت ۱۴:۳۰» ── */
  let tokens = work.trim().split(/\s+/).filter(Boolean);
  if (hour === null) {
    const si = tokens.indexOf('ساعت');
    if (si >= 0 && si + 1 < tokens.length) {
      let h = numWord(tokens[si + 1]);
      if (h !== null && h >= 0 && h <= 24) {
        let j = si + 2, mi = 0, consumed = false;
        // عبارت‌های دقیقه: و نیم / و ربع / و بیست دقیقه / و چهل و پنج دقیقه
        let k = j;
        if (tokens[k] === 'و') k++;
        if (tokens[k] === 'نیم') { mi = 30; j = k + 1; consumed = true; }
        else if (tokens[k] === 'ربع') { mi = 15; j = k + 1; consumed = true; }
        else {
          // جمع‌آوری واژه‌های عددی تا «دقیقه»
          let acc = [], q = k;
          while (q < tokens.length && acc.length < 5 && (numWord(tokens[q]) !== null || tokens[q] === 'و')) {
            if (tokens[q] !== 'و') acc.push(tokens[q]);
            if (tokens[q + 1] === 'دقیقه') { q++; break; }
            if (tokens[q + 1] !== 'و' && tokens[q + 1] !== 'دقیقه') break;
            q++;
          }
          if (acc.length && tokens[q] === 'دقیقه') {
            const mval = parseNumberTokens(acc);
            if (mval !== null && mval >= 0 && mval <= 59) { mi = mval; j = q + 1; consumed = true; }
          }
        }
        // کلمهٔ زمانی بعد از عدد (عصر، شب، صبح...)
        let periodAfter = null;
        if (j < tokens.length && PERIODS.has(tokens[j])) { periodAfter = tokens[j]; j++; }
        let periodBefore = null;
        if (si > 0 && PERIODS.has(tokens[si - 1])) { periodBefore = tokens[si - 1]; }
        hour = h; minute = mi; timeFound = true; period = periodAfter || periodBefore || null;
        tokens.splice(si, j - si);
        void consumed;
      }
    }
  } else if (hour !== null) {
    // کلمهٔ زمانی مجاور را بردار
    const pi = tokens.findIndex(t => PERIODS.has(t));
    if (pi >= 0) { period = tokens[pi]; tokens.splice(pi, 1); }
  }

  /* ── ۸) واژهٔ زمانی تنها (ظهر، صبح، عصر...) ── */
  if (!timeFound) {
    const pi = tokens.findIndex(t => PERIODS.has(t));
    if (pi >= 0) {
      const p = tokens[pi];
      period = p;
      if (p === 'ظهر') { hour = 12; minute = 0; timeFound = true; tokens.splice(pi, 1); }
      else if (p === 'صبح' || p === 'بامداد') { hour = 8; minute = 0; timeFound = true; tokens.splice(pi, 1); }
      else if (p === 'عصر' || p === 'بعدازظهر') { hour = 17; minute = 0; timeFound = true; tokens.splice(pi, 1); }
      else if (p === 'شب') { hour = 20; minute = 0; timeFound = true; tokens.splice(pi, 1); }
    }
  }
  if (timeFound && hour !== null) {
    // واژهٔ «ساعت» اگر هنوز در متن مانده (مثلاً قالب ۱۴:۳۰) حذف شود
    const siLeft = tokens.indexOf('ساعت');
    if (siLeft >= 0) tokens.splice(siLeft, 1);
    if ((period === 'صبح' || period === 'بامداد') && hour === 12) hour = 0;
    else if ((period === 'عصر' || period === 'بعدازظهر' || period === 'شب') && hour > 0 && hour < 12) hour += 12;
    else if (!period && hour >= 1 && hour <= 7) hour += 12; // «ساعت پنج» معمولاً بعدازظهر است
    if (hour === 24) hour = 0;
  }

  /* ── ۹) مبلغ ── */
  const remainderText = tokens.join(' ');
  const amount = parseAmount(remainderText);
  let amountStart = -1, amountEnd = -1;
  if (amount !== null) {
    // حذف دنبالهٔ مبلغ از عنوان (برای خلوت‌شدن عنوان یادآوری)
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (numWord(t) === null && !SCALES[t]) continue;
      let j = i, scaleSeen = false, curr = false;
      while (j < tokens.length) {
        const x = tokens[j];
        if (x === 'و') { j++; continue; }
        if (numWord(x) !== null || SCALES[x] || x === 'نیم' || x === 'ربع') { if (SCALES[x]) scaleSeen = true; j++; continue; }
        if (CURRENCY.has(x)) { curr = true; j++; break; }
        break;
      }
      if (CURRENCY.has(tokens[j] || '')) { curr = true; j++; }
      const v = parseNumberTokens(tokens.slice(i, j).filter(x => !CURRENCY.has(x)));
      if (v !== null && v > 0 && (scaleSeen || curr || v >= 1000)) {
        amountStart = i; amountEnd = j; amountFound = true; break;
      }
    }
    if (amountStart >= 0) tokens.splice(amountStart, amountEnd - amountStart);
  }

  /* ── ۱۰) ساخت سررسید ── */
  let deadline = null, defaulted = false;
  if (dateFound && target) {
    const base = new Date(target.getFullYear(), target.getMonth(), target.getDate(), 0, 0, 0, 0);
    if (timeFound) {
      deadline = new Date(base.getFullYear(), base.getMonth(), base.getDate(), hour, minute, 0, 0);
    } else {
      // تاریخ بدون ساعت → ۹ صبح؛ اگر امروز و گذشته باشد، ساعت بعدی
      let h = 9, mi = 0;
      const nine = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 9, 0, 0, 0);
      if (nine.getTime() < now.getTime() && base.getTime() === today.getTime()) {
        const nxt = new Date(now.getTime() + 60 * 60000);
        nxt.setMinutes(nxt.getMinutes() > 30 ? 60 : 30, 0, 0);
        if (nxt.getDate() !== now.getDate()) { h = 9; mi = 0; }
        else { h = nxt.getHours(); mi = nxt.getMinutes(); }
      }
      deadline = new Date(base.getFullYear(), base.getMonth(), base.getDate(), h, mi, 0, 0);
    }
    // اگر نام امروزِ هفته گفته شده ولی ساعتش گذشته، منظور هفتهٔ بعد است
    if (weekdayToday && deadline.getTime() <= now.getTime()) deadline = addDays(deadline, 7);
  } else if (timeFound) {
    deadline = new Date(today.getFullYear(), today.getMonth(), today.getDate(), hour, minute, 0, 0);
    if (deadline.getTime() <= now.getTime()) deadline = addDays(deadline, 1);
  } else {
    defaulted = true;
    const nxt = new Date(now.getTime() + 60 * 60000);
    nxt.setSeconds(0, 0);
    nxt.setMinutes(nxt.getMinutes() > 30 ? 60 : 30, 0);
    deadline = nxt;
  }

  let title = cleanTitle(tokens.join(' '));
  if (!title) title = 'یادآوری جدید';
  return {
    title, deadline, amount,
    matchedDate: explicitDate, matchedTime: timeFound, matchedAmount: amountFound, defaulted,
    normalized: norm
  };
}

/* ─────────────────────────  تشخیص گفتار مرورگر  ───────────────────────── */
export function speechSupported() {
  return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
}

export function startSpeech({ onInterim, onFinal, onError, onEnd } = {}) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    if (onError) onError({ code: 'UNSUPPORTED', message: 'مرورگر شما از تشخیص گفتار پشتیبانی نمی‌کند؛ می‌توانید متن را تایپ کنید.' });
    return null;
  }
  let rec;
  try { rec = new SR(); } catch (_) {
    if (onError) onError({ code: 'UNSUPPORTED', message: 'تشخیص گفتار در این مرورگر در دسترس نیست.' });
    return null;
  }
  rec.lang = 'fa-IR';
  rec.continuous = true;
  rec.interimResults = true;
  rec.maxAlternatives = 1;
  let finalText = '';
  let stopped = false;
  let errored = false;

  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) finalText += r[0].transcript + ' ';
      else interim += r[0].transcript;
    }
    if (onInterim) onInterim(finalText.trim(), interim.trim());
    if (finalText.trim() && onFinal) onFinal(finalText.trim(), interim.trim());
  };
  rec.onerror = (e) => {
    const code = e && e.error ? e.error : 'unknown';
    const map = {
      'not-allowed': 'دسترسی میکروفون داده نشد. از تنظیمات مرورگر اجازهٔ میکروفون را فعال کنید یا متن را تایپ کنید.',
      'service-not-allowed': 'سرویس تشخیص گفتار در دسترس نیست؛ متن را تایپ کنید.',
      'no-speech': 'صدایی شنیده نشد؛ دوباره تلاش کنید.',
      'audio-capture': 'میکروفونی پیدا نشد.',
      'network': 'سرویس تشخیص گفتار به اینترنت نیاز دارد و در دسترس نیست؛ متن را تایپ کنید.',
      'aborted': ''
    };
    if (code === 'aborted') return;
    if (code === 'no-speech') { if (onError) onError({ code, message: map[code] }); return; }
    errored = true; stopped = true;
    if (onError) onError({ code, message: map[code] || 'خطا در تشخیص گفتار؛ متن را تایپ کنید.' });
  };
  rec.onend = () => {
    if (!stopped && !errored) {
      // ادامهٔ خودکار در حالت continuous (برخی مرورگرها خودشان قطع می‌کنند)
      try { rec.start(); return; } catch (_) { /* ignore */ }
    }
    if (onEnd) onEnd(finalText.trim());
  };
  try { rec.start(); } catch (_) {
    if (onError) onError({ code: 'START_FAILED', message: 'شروع ضبط صدا ناموفق بود؛ متن را تایپ کنید.' });
    return null;
  }
  return {
    stop() { if (stopped) return; stopped = true; try { rec.stop(); } catch (_) { /* ignore */ } },
    abort() { stopped = true; try { rec.abort(); } catch (_) { /* ignore */ } }
  };
}

/**
 * پنجرهٔ ضبط صدا با پیش‌نمایش زندهٔ تحلیل متن (کار می‌کند حتی بدون میکروفون)
 * @param {{onApply:(res:{text:string, parsed:object})=>void, hint?:string}} opts
 */
export function openVoiceCapture({ onApply, hint = '' } = {}) {
  let ctrl = null;
  let text = '';
  let applied = false;
  let parsed = parseUtterance('', new Date());

  const modal = openModal({
    title: 'یادآوری با صدا',
    subtitle: hint || 'صحبت کنید تا متن، تاریخ و مبلغ به‌صورت خودکار تشخیص داده شود.',
    size: 'md',
    className: 'voice-modal',
    body: `
      <div class="voice-wrap">
        <div class="voice-stage">
          <div class="voice-orb" id="voiceOrb">
            <span class="orb-ring r1"></span><span class="orb-ring r2"></span><span class="orb-ring r3"></span>
            <span class="orb-core">${icon('mic', 30)}</span>
          </div>
          <div class="voice-status" id="voiceStatus">در حال آماده‌سازی میکروفون…</div>
          <div class="voice-wave" id="voiceWave" aria-hidden="true">
            ${Array.from({ length: 24 }, (_, i) => `<i style="animation-delay:${(i % 8) * 0.08}s"></i>`).join('')}
          </div>
        </div>
        <div class="voice-live" id="voiceLive" hidden>
          <span class="voice-live-label">${icon('sparkles', 15)} شنیده شد</span>
          <p id="voiceLiveText"></p>
        </div>
        <label class="field">
          <span class="field-label">متن گفتار <small>(قابل ویرایش)</small></span>
          <textarea id="voiceText" class="input" rows="3" placeholder="مثلاً: فردا ساعت ۵ عصر جلسه با تیم محصول، یادم باشه">${''}</textarea>
        </label>
        <div class="voice-preview" id="voicePreview"></div>
      </div>`,
    footer: `
      <button type="button" class="btn btn-ghost" data-modal-close>انصراف</button>
      <div class="voice-actions">
        <button type="button" class="btn btn-outline" id="voiceRetry" hidden>${icon('refresh-cw', 17)} ضبط دوباره</button>
        <button type="button" class="btn btn-primary" id="voiceApply" disabled>${icon('check', 18)} استفاده از این متن</button>
      </div>`,
    onMount(m) {
      m.onClose = () => { if (ctrl) { ctrl.abort(); ctrl = null; } if (!applied) { /* noop */ } };
    }
  });

  const $ = (sel) => modal.wrap.querySelector(sel);
  const orb = $('#voiceOrb'), status = $('#voiceStatus'), live = $('#voiceLive'), liveText = $('#voiceLiveText');
  const textarea = $('#voiceText'), preview = $('#voicePreview'), applyBtn = $('#voiceApply'), retryBtn = $('#voiceRetry');

  function renderPreview() {
    parsed = parseUtterance(text, new Date());
    if (!text.trim()) {
      preview.innerHTML = `<div class="voice-preview-empty">${icon('sparkles', 16)} هرچه می‌خواهید بگویید یا بنویسید؛ تاریخ، ساعت و مبلغ خودکار جدا می‌شوند.</div>`;
      applyBtn.disabled = true;
      return;
    }
    applyBtn.disabled = false;
    const dueText = parsed.deadline ? formatJalali(parsed.deadline, { weekday: true, time: true }) : '—';
    preview.innerHTML = `
      <div class="vp-row">
        <div class="vp-item vp-title">${icon('square-pen', 16)}<div><small>عنوان</small><strong>${esc(parsed.title)}</strong></div></div>
        <div class="vp-item">${icon('calendar-clock', 16)}<div><small>سررسید ${parsed.defaulted ? '(پیشنهادی)' : ''}</small><strong>${esc(dueText)}</strong></div></div>
        ${parsed.matchedAmount ? `<div class="vp-item">${icon('banknote', 16)}<div><small>مبلغ تشخیص‌داده‌شده</small><strong>${esc(formatToman(parsed.amount))}</strong></div></div>` : ''}
      </div>`;
  }

  function setStatus(txt, state = '') {
    status.textContent = txt;
    orb.dataset.state = state;
  }

  function beginListening() {
    if (!speechSupported()) {
      setStatus('مرورگر شما تشخیص گفتار ندارد؛ متن را در کادر زیر بنویسید.', 'idle');
      retryBtn.hidden = true;
      textarea.focus();
      return;
    }
    if (ctrl) { ctrl.abort(); ctrl = null; }
    live.hidden = true;
    retryBtn.hidden = true;
    setStatus('در حال گوش دادن… هر وقت تمام شد دکمهٔ «استفاده از این متن» را بزنید.', 'listening');
    ctrl = startSpeech({
      onInterim(final, interim) {
        const shown = (final + ' ' + interim).trim();
        if (shown) {
          live.hidden = false;
          liveText.textContent = final + (interim ? ` ${interim}` : '');
        }
        if (final) {
          text = final;
          textarea.value = text;
          renderPreview();
        }
      },
      onFinal(final) {
        text = final;
        textarea.value = text;
        renderPreview();
      },
      onError(err) {
        setStatus(err.message || 'خطا در تشخیص گفتار', 'idle');
        live.hidden = true;
        retryBtn.hidden = !speechSupported();
      },
      onEnd() {
        if (ctrl) { ctrl = null; }
        if (orb.dataset.state === 'listening') setStatus('ضبط متوقف شد. می‌توانید متن را ویرایش کنید یا دوباره ضبط کنید.', 'idle');
        retryBtn.hidden = !speechSupported();
      }
    });
    if (!ctrl) { retryBtn.hidden = true; }
  }

  textarea.addEventListener('input', () => {
    text = textarea.value;
    renderPreview();
  });
  retryBtn.addEventListener('click', beginListening);
  applyBtn.addEventListener('click', () => {
    if (!text.trim()) return;
    if (ctrl) { ctrl.stop(); ctrl = null; }
    applied = true;
    const res = { text: text.trim(), parsed: parseUtterance(text, new Date()) };
    modal.close();
    if (typeof onApply === 'function') onApply(res);
  });
  modal.wrap.addEventListener('click', (e) => {
    if (e.target.closest('[data-modal-close]') && ctrl) { ctrl.abort(); ctrl = null; }
  });

  renderPreview();
  setTimeout(beginListening, 350);
  return modal;
}
