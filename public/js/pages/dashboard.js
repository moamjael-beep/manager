import { state, on, seedDemo, toggleTask } from '../store.js';
import { summarizeBooks } from '../accounting.js';
import { icon } from '../icons.js';
import { toast, emptyState } from '../ui.js';
import { openTaskModal } from '../task-modal.js';
import { openVoiceCapture } from '../voice.js';
import { pickDateTime } from '../datepicker.js';
import {
  formatJalali, formatNum, formatToman, relativeDue, faDigits, esc, greeting, initials,
  sortTasks, timeAgo, formatToman as ft, dayKey, messageTime
} from '../utils.js';
import {
  toJalali, monthGrid, addJalaliMonths, MONTHS, WEEKDAYS_SHORT, weekdayIndex, addDays, startOfDay,
  holidayOf, dayKey as jDayKey
} from '../jalali.js';
const navigate = (hash) => { if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = hash; };

let miniView = null;

function smoothPath(pts) {
  if (pts.length < 2) return '';
  let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1x = p1.x + (p2.x - p0.x) / 6, c1y = p1.y + (p2.y - p0.y) / 6;
    const c2x = p2.x - (p3.x - p1.x) / 6, c2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}

function areaChart(days) {
  const W = 660, H = 236, L = 34, R = 14, T = 16, B = 30;
  const maxVal = Math.max(3, ...days.map(d => Math.max(d.created, d.done))) + 1;
  const stepX = (W - L - R) / (days.length - 1);
  const y = (v) => T + (H - T - B) * (1 - v / maxVal);
  const ptsCreated = days.map((d, i) => ({ x: L + i * stepX, y: y(d.created), v: d.created }));
  const ptsDone = days.map((d, i) => ({ x: L + i * stepX, y: y(d.done), v: d.done }));
  const lineDone = smoothPath(ptsDone);
  const lineCreated = smoothPath(ptsCreated);
  const areaDone = `${lineDone} L${ptsDone[ptsDone.length - 1].x},${H - B} L${ptsDone[0].x},${H - B} Z`;
  const gridLines = [];
  const steps = 4;
  for (let i = 0; i <= steps; i++) {
    const val = Math.round((maxVal / steps) * i);
    const yy = y(val);
    gridLines.push(`<line x1="${L}" y1="${yy}" x2="${W - R}" y2="${yy}"/><text class="ac-axis-label" x="${L - 8}" y="${yy + 3}" text-anchor="end">${faDigits(val)}</text>`);
  }
  const labels = days.map((d, i) => `<text class="ac-axis-label" x="${L + i * stepX}" y="${H - 8}" text-anchor="middle">${esc(d.label)}</text>`).join('');
  const dots = days.map((d, i) => `
    <circle cx="${L + i * stepX}" cy="${y(d.done)}" r="3.4" fill="var(--surface)" stroke="var(--primary)" stroke-width="2"/>
    <circle cx="${L + i * stepX}" cy="${y(d.created)}" r="2.6" fill="var(--gold)"/>`).join('');
  return `
    <div class="area-chart">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="نمودار کارهای ایجادشده و انجام‌شده در ۷ روز گذشته">
        <defs>
          <linearGradient id="acDone" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="var(--primary)" stop-opacity=".28"/>
            <stop offset="100%" stop-color="var(--primary)" stop-opacity="0"/>
          </linearGradient>
        </defs>
        <g class="ac-grid">${gridLines.join('')}</g>
        <path d="${areaDone}" fill="url(#acDone)"/>
        <path d="${lineCreated}" fill="none" stroke="var(--gold)" stroke-width="2.2" stroke-dasharray="5 5" stroke-linecap="round"/>
        <path d="${lineDone}" fill="none" stroke="var(--primary)" stroke-width="2.8" stroke-linecap="round"/>
        ${dots}
        ${labels}
      </svg>
    </div>`;
}

function donutChart(items, total) {
  const size = 148, stroke = 16, r = (size - stroke) / 2, C = 2 * Math.PI * r;
  let acc = 0;
  const segs = items.map(it => {
    const frac = total > 0 ? it.count / total : 0;
    const len = frac * C;
    const seg = `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${it.color}" stroke-width="${stroke}" stroke-dasharray="${Math.max(0, len - 3)} ${C - Math.max(0, len - 3)}" stroke-dashoffset="${-acc}" stroke-linecap="round"/>`;
    acc += len;
    return seg;
  }).join('');
  return `
    <div class="donut" style="width:${size}px;height:${size}px">
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
        <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--surface-3)" stroke-width="${stroke}"/>
        ${segs}
      </svg>
      <div class="donut-center"><strong>${faDigits(total)}</strong><small>کار باز</small></div>
    </div>`;
}

function miniCalendarHtml() {
  const now = new Date();
  const today = startOfDay(now);
  if (!miniView) {
    const j = toJalali(now);
    miniView = { jy: j.jy, jm: j.jm };
  }
  const cells = monthGrid(miniView.jy, miniView.jm);
  const openByDay = new Map();
  for (const t of state.tasks) {
    if (t.status === 'done' || !t.deadline) continue;
    const k = dayKey(new Date(t.deadline));
    openByDay.set(k, (openByDay.get(k) || 0) + 1);
  }
  const overdueDays = new Set();
  for (const t of state.tasks) {
    if (t.status !== 'done' && t.deadline && new Date(t.deadline).getTime() < Date.now()) overdueDays.add(dayKey(new Date(t.deadline)));
  }
  return `
    <div class="mini-cal-head">
      <strong class="mini-cal-title">${MONTHS[miniView.jm - 1]} ${faDigits(miniView.jy)}</strong>
      <div style="display:flex;gap:2px">
        <button type="button" class="icon-btn sm" data-action="mini-prev" aria-label="ماه قبل">${icon('chevron-right', 17)}</button>
        <button type="button" class="icon-btn sm" data-action="mini-next" aria-label="ماه بعد">${icon('chevron-left', 17)}</button>
      </div>
    </div>
    <div class="mini-cal-week">${WEEKDAYS_SHORT.map(d => `<span>${d}</span>`).join('')}</div>
    <div class="mini-cal-grid">
      ${cells.map(c => {
        const jj = toJalali(c.date);
        const k = jDayKey(c.date);
        const has = c.inMonth && openByDay.has(k);
        const overdue = c.inMonth && overdueDays.has(k);
        const isToday = c.inMonth && k === jDayKey(today);
        return `<button type="button" class="mini-day ${c.inMonth ? '' : 'muted'} ${isToday ? 'today' : ''} ${has ? 'has-tasks' : ''} ${overdue ? 'has-overdue' : ''}"
          data-action="mini-day" data-date="${k}" ${c.inMonth ? '' : 'disabled'} title="${c.inMonth ? formatJalali(c.date, { weekday: true }) : ''}">
          ${faDigits(jj.jd)}
        </button>`;
      }).join('')}
    </div>`;
}

export async function render(root) {
  root.innerHTML = '<div class="page-loading"><span class="spinner lg"></span><p>در حال آماده‌سازی داشبورد…</p></div>';
  const paint = () => { root.innerHTML = viewHtml(); bind(root, paint); };
  paint();
  return null;
}

function viewHtml() {
  const now = new Date();
  const today = startOfDay(now);
  const todayKey = dayKey(today);
  const open = state.tasks.filter(t => t.status !== 'done');
  const done = state.tasks.filter(t => t.status === 'done');
  const todayTasks = state.tasks.filter(t => t.deadline && dayKey(new Date(t.deadline)) === todayKey);
  const todayDone = todayTasks.filter(t => t.status === 'done').length;
  const overdue = open.filter(t => t.deadline && new Date(t.deadline).getTime() < now.getTime());
  const openToday = todayTasks.filter(t => t.status !== 'done');
  const upcomingWeek = open.filter(t => {
    if (!t.deadline) return false;
    const d = new Date(t.deadline).getTime();
    return d >= now.getTime() && d <= now.getTime() + 7 * 86400_000;
  });
  const percent = todayTasks.length ? Math.round((todayDone / todayTasks.length) * 100) : 0;
  const books = summarizeBooks(state.documents);

  // نمودار ۷ روز گذشته
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = addDays(today, -i);
    const k = dayKey(d);
    days.push({
      label: WEEKDAYS_SHORT[weekdayIndex(d)], key: k,
      created: state.tasks.filter(t => t.createdAt && dayKey(new Date(t.createdAt)) === k).length,
      done: state.tasks.filter(t => t.status === 'done' && t.completedAt && dayKey(new Date(t.completedAt)) === k).length
    });
  }
  const doneWeek = days.reduce((s, d) => s + d.done, 0);
  const prevWeekDone = state.tasks.filter(t => {
    if (t.status !== 'done' || !t.completedAt) return false;
    const ts = new Date(t.completedAt).getTime();
    return ts < addDays(today, -6).getTime() && ts >= addDays(today, -13).getTime();
  }).length;
  const deltaDone = doneWeek - prevWeekDone;
  const deltaText = deltaDone === 0 ? 'مثل هفتهٔ قبل' : deltaDone > 0 ? `${faDigits(Math.abs(deltaDone))} بیشتر از هفتهٔ قبل` : `${faDigits(Math.abs(deltaDone))} کمتر از هفتهٔ قبل`;

  // دونات گروه‌ها
  const groupCounts = new Map();
  for (const t of open) {
    const gid = t.groupId || '__none';
    groupCounts.set(gid, (groupCounts.get(gid) || 0) + 1);
  }
  const palette = ['#0f6b57', '#d6952b', '#3f7cac', '#7c5cbf', '#d95d6a', '#2f8f6b', '#8a9a93'];
  const donutItems = [...groupCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([gid, count], i) => {
    const g = state.taskGroups.find(x => x.id === gid);
    return { name: g ? g.name : 'بدون گروه', count, color: g ? g.color : '#b9b2a3' };
  }).map((it, i) => ({ ...it, color: it.color || palette[i] }));
  if (donutItems.length === 0) donutItems.push({ name: 'بدون کار', count: 0, color: 'var(--surface-3)' });

  // کارهای پیش رو
  const sortedOpen = sortTasks(open).filter(t => !t.pinned).slice(0, 6);
  const upcoming = [...open].sort((a, b) => {
    const ad = a.deadline ? new Date(a.deadline).getTime() : 8.64e15;
    const bd = b.deadline ? new Date(b.deadline).getTime() : 8.64e15;
    return ad - bd;
  }).slice(0, 5);

  const isEmpty = state.tasks.length === 0 && state.contacts.length === 0 && state.documents.length === 0;
  const u = state.user;
  const customerCount = state.contacts.filter(c => (c.types || []).some(t => t.includes('مشتری'))).length;
  const netProfit = books.netProfit;
  const netWorth = books.assets - books.liabilities;
  const unread = state.netGroups.reduce((s, g) => s + (g.unread || 0), 0);

  const emptyBlock = `
    <div class="card card-pad" style="margin-bottom:18px">
      <div class="empty-state" style="padding:26px 16px">
        <div class="empty-ic">${icon('sparkles', 30)}</div>
        <h4>فضای کاری شما آمادهٔ شروع است</h4>
        <p>اولین کار خود را بسازید یا با یک کلیک داده‌های نمونه را بارگذاری کنید تا داشبورد را زنده ببینید.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center">
          <button type="button" class="btn btn-primary" data-action="new-task">${icon('plus', 18)} اولین کار</button>
          <button type="button" class="btn btn-gold" data-action="seed-demo">${icon('sparkles', 18)} بارگذاری داده نمونه</button>
        </div>
      </div>
    </div>`;

  return `
    <div class="dash-hero">
      <div class="hero-main">
        <span class="hero-eyebrow">${icon('sun', 14)} ${esc(formatJalali(now, { weekday: true }))}</span>
        <h2 class="hero-title">${esc(greeting())}، ${esc(u ? u.name : 'دوست من')} 👋</h2>
        <p class="hero-sub">
          ${openToday.length
            ? `امروز <strong>${faDigits(openToday.length)} کار</strong> در پیش دارید${overdue.length ? ` و <strong>${faDigits(overdue.length)} مورد</strong> از موعد گذشته است` : ''}.`
            : (todayTasks.length ? 'همهٔ کارهای امروز انجام شده‌اند؛ آفرین! 🎉' : 'برای امروز کاری ثبت نشده؛ یک کار جدید اضافه کنید یا با صدا بگویید.')}
        </p>
        <div class="hero-actions">
          <button type="button" class="btn btn-white" data-action="voice-add">${icon('mic', 18)} افزودن با صدا</button>
          <div class="hero-quick">
            <input type="text" id="heroQuickInput" placeholder="سریع بنویسید: فردا ساعت ۵ جلسه…" aria-label="افزودن سریع کار">
            <button type="button" data-action="hero-quick-go" aria-label="تحلیل و افزودن">${icon('arrow-left', 18)}</button>
          </div>
        </div>
      </div>
      <div class="hero-side">
        <div class="hero-progress">
          ${progressRingSvg(percent)}
          <span>${todayTasks.length ? `${faDigits(todayDone)} از ${faDigits(todayTasks.length)} کار امروز` : 'برنامهٔ امروز خالی است'}</span>
        </div>
        <div class="hero-mini">
          <div class="hero-mini-item">${icon('triangle-alert', 18)}<div><strong>${faDigits(overdue.length)} معوق</strong><small>نیازمند پیگیری</small></div></div>
          <div class="hero-mini-item">${icon('calendar-clock', 18)}<div><strong>${faDigits(upcomingWeek.length)} کار پیش رو</strong><small>تا ۷ روز آینده</small></div></div>
          <div class="hero-mini-item">${icon('wallet', 18)}<div><strong>${esc(formatToman(netProfit, { short: true }))}</strong><small>سود خالص دوره</small></div></div>
        </div>
      </div>
    </div>

    ${isEmpty ? emptyBlock : ''}

    <div class="stat-grid">
      <div class="stat-card">
        <span class="stat-ic primary">${icon('list-checks', 21)}</span>
        <div class="stat-body">
          <small>کارهای باز</small>
          <strong>${faDigits(open.length)} <em>مورد</em></strong>
          <span class="stat-foot ${overdue.length ? 'down' : ''}">${overdue.length ? icon('triangle-alert', 12) + ` ${faDigits(overdue.length)} مورد از موعد گذشته` : icon('circle-check', 12) + ' هیچ موردی عقب نیفتاده'}</span>
        </div>
      </div>
      <div class="stat-card">
        <span class="stat-ic gold">${icon('check-check', 21)}</span>
        <div class="stat-body">
          <small>انجام‌شده در ۷ روز</small>
          <strong>${faDigits(doneWeek)} <em>کار</em></strong>
          <span class="stat-foot ${deltaDone >= 0 ? 'up' : 'down'}">${icon(deltaDone >= 0 ? 'trending-up' : 'trending-down', 12)} ${esc(deltaText)}</span>
        </div>
      </div>
      <div class="stat-card">
        <span class="stat-ic blue">${icon('users', 21)}</span>
        <div class="stat-body">
          <small>اشخاص و مشتریان</small>
          <strong>${faDigits(state.contacts.length)} <em>نفر</em></strong>
          <span class="stat-foot">${icon('user-check', 12)} ${faDigits(customerCount)} مشتری • ${faDigits(state.contacts.length - customerCount)} سایر</span>
        </div>
      </div>
      <div class="stat-card">
        <span class="stat-ic violet">${icon('wallet', 21)}</span>
        <div class="stat-body">
          <small>خالص دارایی</small>
          <strong class="networth-num">${esc(formatToman(netWorth, { short: true }))}</strong>
          <span class="stat-foot ${netProfit >= 0 ? 'up' : 'down'}">${icon(netProfit >= 0 ? 'trending-up' : 'trending-down', 12)} سود خالص: ${esc(formatToman(netProfit, { short: true }))}</span>
        </div>
      </div>
    </div>

    <div class="dash-grid">
      <div class="dash-col">
        <section class="card card-pad">
          <div class="card-head">
            <div>
              <h3>${icon('chart-line', 18)} روند فعالیت هفته</h3>
              <div class="sub">کارهای ایجادشده در مقابل کارهای انجام‌شده</div>
            </div>
            <span class="badge primary">${icon('calendar', 13)} ۷ روز گذشته</span>
          </div>
          <div class="chart-summary">
            <strong>${faDigits(doneWeek)}</strong>
            <span class="delta ${deltaDone >= 0 ? 'up' : 'down'}">${deltaDone >= 0 ? '▲' : '▼'} ${faDigits(Math.abs(deltaDone))}</span>
            <small>کار در ۷ روز گذشته انجام شده است</small>
          </div>
          ${areaChart(days)}
          <div class="ac-legend">
            <span><i style="background:var(--primary)"></i> انجام‌شده</span>
            <span><i style="background:var(--gold)"></i> ایجادشده</span>
          </div>
        </section>

        <section class="card card-pad">
          <div class="card-head">
            <div>
              <h3>${icon('list-checks', 18)} کارهای پیش رو</h3>
              <div class="sub">${upcoming.length ? 'نزدیک‌ترین سررسیدها' : 'فهرست شما خالی است'}</div>
            </div>
            <a href="#/tasks" class="link-more">همهٔ کارها ${icon('chevron-left', 14)}</a>
          </div>
          ${upcoming.length ? `
            <div class="up-list">
              ${upcoming.map(t => {
                const rel = relativeDue(t.deadline, { done: t.status === 'done' });
                const g = state.taskGroups.find(x => x.id === t.groupId);
                const pr = { low: ['کم', 'low'], normal: ['معمولی', 'blue'], high: ['مهم', 'gold'], urgent: ['فوری', 'rose'] }[t.priority] || ['معمولی', 'blue'];
                return `<div class="up-item ${t.status === 'done' ? 'done' : ''}">
                  <button type="button" class="up-check" data-action="toggle" data-id="${esc(t.id)}" aria-label="تغییر وضعیت">${icon('check', 14)}</button>
                  <div class="up-main">
                    <strong>${esc(t.title)}</strong>
                    <div class="up-meta">
                      ${g ? `<span class="badge" style="background:${esc(g.color)}1a;color:${esc(g.color)}">${esc(g.name)}</span>` : ''}
                      <span class="badge prio-badge ${pr[1]}">${pr[0]}</span>
                      ${t.pinned ? `<span class="badge gold">${icon('pin', 11)} سنجاق</span>` : ''}
                    </div>
                  </div>
                  <span class="up-due ${rel.tone}">${icon('clock', 13)} ${esc(rel.text)}</span>
                </div>`;
              }).join('')}
            </div>` : emptyState({ iconName: 'coffee', title: 'هیچ کار پیش رویی ندارید', text: 'یک کار جدید بسازید تا اینجا نمایش داده شود.', action: `<button type="button" class="btn btn-primary btn-sm" data-action="new-task">${icon('plus', 16)} کار جدید</button>` })}
        </section>
      </div>

      <div class="dash-col">
        <section class="card card-pad">
          <div class="card-head">
            <div>
              <h3>${icon('chart-pie', 18)} ترکیب کارهای باز</h3>
              <div class="sub">بر اساس گروه‌های کاری</div>
            </div>
            <a href="#/tasks" class="link-more">مدیریت ${icon('chevron-left', 14)}</a>
          </div>
          <div class="donut-wrap">
            ${donutChart(donutItems, open.length)}
            <div class="legend">
              ${donutItems.map(it => `<div class="legend-item"><i style="background:${it.color}"></i><span>${esc(it.name)}</span><b>${faDigits(it.count)}</b><small>${open.length ? faDigits(Math.round((it.count / open.length) * 100)) + '٪' : '—'}</small></div>`).join('')}
            </div>
          </div>
        </section>

        <section class="card card-pad">
          <div class="card-head">
            <div>
              <h3>${icon('calendar-days', 18)} تقویم ماه</h3>
              <div class="sub">روزهای دارای کار را ببینید</div>
            </div>
            <a href="#/calendar" class="link-more">تقویم کامل ${icon('chevron-left', 14)}</a>
          </div>
          ${miniCalendarHtml()}
        </section>

        <section class="card card-pad">
          <div class="card-head">
            <div>
              <h3>${icon('wallet', 18)} خلاصهٔ مالی</h3>
              <div class="sub">معادلهٔ حسابداری: دارایی = بدهی + سرمایه</div>
            </div>
            <a href="#/accounting" class="link-more">جزئیات ${icon('chevron-left', 14)}</a>
          </div>
          <div class="fin-snap">
            <div class="fin-eq">
              <div class="fin-box"><small>${icon('landmark', 12)} دارایی</small><strong>${esc(formatToman(books.assets, { short: true }))}</strong></div>
              <span class="fin-op">=</span>
              <div class="fin-box"><small>${icon('receipt', 12)} بدهی</small><strong>${esc(formatToman(books.liabilities, { short: true }))}</strong></div>
              <span class="fin-op">+</span>
              <div class="fin-box"><small>${icon('scale', 12)} سرمایه</small><strong>${esc(formatToman(books.equity, { short: true }))}</strong></div>
            </div>
            <div class="fin-bar" title="سهم بدهی و سرمایه از دارایی">
              <i style="width:${books.assets > 0 ? Math.max(2, (books.liabilities / books.assets) * 100) : 0}%;background:var(--rose)"></i>
              <i style="width:${books.assets > 0 ? Math.max(2, (books.equity / books.assets) * 100) : 0}%;background:var(--primary)"></i>
            </div>
            <div class="fin-legend">
              <span><i style="background:var(--rose)"></i> بدهی ${books.assets > 0 ? faDigits(Math.round((books.liabilities / books.assets) * 100)) + '٪' : '—'}</span>
              <span><i style="background:var(--primary)"></i> سرمایه ${books.assets > 0 ? faDigits(Math.round((books.equity / books.assets) * 100)) + '٪' : '—'}</span>
              <span style="margin-inline-start:auto">سود خالص: <b style="color:${netProfit >= 0 ? 'var(--green)' : 'var(--rose)'}">${esc(formatToman(netProfit, { short: true }))}</b></span>
            </div>
          </div>
        </section>

        <section class="card card-pad">
          <div class="card-head">
            <div>
              <h3>${icon('messages-square', 18)} شبکهٔ تیمی ${unread ? `<span class="badge rose" style="height:20px;font-size:10px">${faDigits(unread)} پیام نو</span>` : ''}</h3>
              <div class="sub">آخرین گفتگوهای گروه‌ها</div>
            </div>
            <a href="#/network" class="link-more">ورود به شبکه ${icon('chevron-left', 14)}</a>
          </div>
          ${state.netGroups.length ? `
            <div class="net-snippet">
              ${state.netGroups.slice(0, 3).map(g => `
                <a class="net-snip-item" href="#/network?group=${esc(g.id)}">
                  <span class="g-avatar sm" style="background:${esc(g.color)}">${esc(initials(g.name))}</span>
                  <div class="net-snip-main">
                    <strong>${esc(g.name)} ${g.unread ? `<span class="badge rose" style="height:17px;font-size:9px;padding:0 5px">${faDigits(g.unread)}</span>` : ''}</strong>
                    <p>${g.lastMessage ? `${esc(g.lastMessage.senderName)}: ${esc(g.lastMessage.text || 'پیام حذف شد')}` : 'هنوز پیامی ارسال نشده'}</p>
                  </div>
                  <span class="net-snip-time">${g.lastMessage ? esc(messageTime(g.lastMessage.createdAt)) : ''}</span>
                </a>`).join('')}
            </div>` : emptyState({ iconName: 'messages-square', title: 'هنوز گروهی ندارید', text: 'یک گروه بسازید و هم‌تیمی‌ها را با کد دعوت اضافه کنید.', action: `<a href="#/network" class="btn btn-primary btn-sm">${icon('plus', 16)} ساخت گروه</a>` })}
        </section>
      </div>
    </div>`;
}

function progressRingSvg(percent) {
  const size = 104, stroke = 9, r = (size - stroke) / 2, C = 2 * Math.PI * r;
  const off = C * (1 - Math.max(0, Math.min(100, percent)) / 100);
  return `
    <div class="ring" style="width:${size}px;height:${size}px">
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
        <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="rgba(255,255,255,.16)" stroke-width="${stroke}"/>
        <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="#f3c469" stroke-width="${stroke}" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${off}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
      </svg>
      <div class="ring-label"><strong>${faDigits(percent)}٪</strong><small>انجام امروز</small></div>
    </div>`;
}

function bind(root, paint) {
  root.querySelectorAll('[data-action="toggle"]').forEach(btn => {
    btn.addEventListener('click', async () => {
      try { await toggleTask(btn.dataset.id); paint(); }
      catch (err) { toast(err.message || 'تغییر وضعیت ناموفق بود.', 'error'); }
    });
  });
  root.querySelector('[data-action="new-task"]')?.addEventListener('click', () => openTaskModal({ onSaved: paint }));
  root.querySelector('[data-action="seed-demo"]')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget; btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> در حال بارگذاری…';
    try { await seedDemo(); toast('داده‌های نمونه بارگذاری شد.', 'success'); paint(); }
    catch (err) { toast(err.message || 'بارگذاری داده نمونه ناموفق بود.', 'error'); btn.disabled = false; }
  });
  root.querySelector('[data-action="voice-add"]')?.addEventListener('click', () => {
    openVoiceCapture({
      onApply(res) {
        const p = res.parsed;
        openTaskModal({ defaults: { title: p.title, deadline: p.deadline, notes: p.matchedAmount && p.amount ? `مبلغ: ${formatToman(p.amount)}` : '' }, onSaved: paint });
      }
    });
  });
  const quick = root.querySelector('#heroQuickInput');
  const goQuick = () => {
    const val = quick.value.trim();
    if (!val) { quick.focus(); return; }
    import('../voice.js').then(({ parseUtterance }) => {
      const p = parseUtterance(val, new Date());
      openTaskModal({ defaults: { title: p.title, deadline: p.deadline, notes: p.matchedAmount && p.amount ? `مبلغ: ${formatToman(p.amount)}` : '' }, onSaved: paint });
    });
  };
  root.querySelector('[data-action="hero-quick-go"]')?.addEventListener('click', goQuick);
  quick?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); goQuick(); } });

  root.querySelector('[data-action="mini-prev"]')?.addEventListener('click', () => {
    if (!miniView) { const j = toJalali(new Date()); miniView = { jy: j.jy, jm: j.jm }; }
    miniView = addJalaliMonths(miniView.jy, miniView.jm, -1); paint();
  });
  root.querySelector('[data-action="mini-next"]')?.addEventListener('click', () => {
    if (!miniView) { const j = toJalali(new Date()); miniView = { jy: j.jy, jm: j.jm }; }
    miniView = addJalaliMonths(miniView.jy, miniView.jm, 1); paint();
  });
  root.querySelectorAll('[data-action="mini-day"]').forEach(btn => {
    btn.addEventListener('click', () => navigate('#/calendar?date=' + btn.dataset.date));
  });
}
