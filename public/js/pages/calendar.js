import { state, updateTask, toggleTask, deleteTask } from '../store.js';
import { icon } from '../icons.js';
import { openTaskModal } from '../task-modal.js';
import { confirmDialog, toast, emptyState } from '../ui.js';
import {
  toJalali, monthGrid, addJalaliMonths, MONTHS, WEEKDAYS, WEEKDAYS_SHORT, holidayOf, startOfDay, addDays,
  dayKey, parseDayKey, sameDay, weekdayIndex
} from '../jalali.js';
import { formatJalali, relativeDue, esc, faDigits, hhmm, sortTasks, formatDayKeyJalali } from '../utils.js';

let view = null;
let selectedKey = null;
let rootEl = null;

const PRIO = { low: 'کم', normal: 'معمولی', high: 'مهم', urgent: 'فوری' };

function tasksByDay() {
  const map = new Map();
  for (const t of state.tasks) {
    if (!t.deadline) continue;
    const k = dayKey(new Date(t.deadline));
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(t);
  }
  for (const arr of map.values()) arr.sort((a, b) => new Date(a.deadline) - new Date(b.deadline));
  return map;
}

function paint() {
  const map = tasksByDay();
  const cells = monthGrid(view.jy, view.jm);
  const today = new Date();
  const todayKey = dayKey(today);
  const monthCount = cells.filter(c => c.inMonth).reduce((s, c) => s + (map.get(dayKey(c.date)) || []).length, 0);
  const openCount = cells.filter(c => c.inMonth).reduce((s, c) => s + (map.get(dayKey(c.date)) || []).filter(t => t.status !== 'done').length, 0);

  const gridHtml = cells.map(c => {
    const jj = toJalali(c.date);
    const k = dayKey(c.date);
    const list = map.get(k) || [];
    const hol = c.inMonth ? holidayOf(jj.jy, jj.jm, jj.jd) : null;
    const wd = weekdayIndex(c.date);
    const isToday = k === todayKey;
    const isSel = k === selectedKey;
    return `<button type="button" class="cal-cell ${c.inMonth ? '' : 'muted'} ${isToday ? 'today' : ''} ${isSel ? 'selected' : ''}" data-day="${k}" ${c.inMonth ? '' : 'tabindex="-1"'}>
      <span class="cal-daynum"><span>${faDigits(jj.jd)}</span>${hol ? `<span class="cal-hol" title="${esc(hol)}">${esc(hol)}</span>` : (wd === 6 && c.inMonth ? '<span class="cal-hol">جمعه</span>' : '')}</span>
      ${list.slice(0, 2).map(t => {
        const g = state.taskGroups.find(x => x.id === t.groupId);
        const color = g ? g.color : (t.priority === 'urgent' ? '#d95d6a' : t.priority === 'high' ? '#d6952b' : '#3f7cac');
        return `<span class="cal-chip ${t.status === 'done' ? 'done' : ''}" draggable="true" data-chip="${esc(t.id)}" title="${esc(t.title)}"><i style="background:${esc(color)}"></i><span>${esc(t.title)}</span></span>`;
      }).join('')}
      ${list.length > 2 ? `<span class="cal-more">+ ${faDigits(list.length - 2)} کار دیگر</span>` : ''}
    </button>`;
  }).join('');

  const selDate = parseDayKey(selectedKey);
  const selJ = toJalali(selDate);
  const selHol = holidayOf(selJ.jy, selJ.jm, selJ.jd);
  const selTasks = sortTasks(map.get(selectedKey) || []);
  const selOpen = selTasks.filter(t => t.status !== 'done').length;

  rootEl.innerHTML = `
    <div class="page-head">
      <div class="page-head-text">
        <h2>تقویم شمسی</h2>
        <p>${faDigits(monthCount)} کار در ${MONTHS[view.jm - 1]} ${faDigits(view.jy)} • ${faDigits(openCount)} کار باز</p>
      </div>
      <div class="page-head-actions">
        <button type="button" class="btn btn-soft" data-act="today">${icon('calendar', 17)} برو به امروز</button>
        <button type="button" class="btn btn-primary" data-act="add">${icon('plus', 18)} کار جدید</button>
      </div>
    </div>
    <div class="cal-layout">
      <section class="card cal-card">
        <div class="cal-head">
          <div class="cal-month">
            <div class="cal-nav">
              <button type="button" class="icon-btn sm" data-act="prev" aria-label="ماه قبل">${icon('chevron-right', 18)}</button>
              <button type="button" class="icon-btn sm" data-act="next" aria-label="ماه بعد">${icon('chevron-left', 18)}</button>
            </div>
            <h3>${MONTHS[view.jm - 1]} ${faDigits(view.jy)}</h3>
          </div>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <span class="badge primary">${icon('calendar-days', 13)} ماه شمسی</span>
            <span class="badge muted drag-hint">${icon('info', 13)} برای جابه‌جایی کار، آن را بکشید</span>
          </div>
        </div>
        <div class="cal-week">${WEEKDAYS_SHORT.map((d, i) => `<span class="${i === 6 ? 'off' : ''}">${WEEKDAYS[i]}</span>`).join('')}</div>
        <div class="cal-grid" id="calGrid">${gridHtml}</div>
      </section>

      <aside class="card cal-side">
        <div class="cal-side-date">
          <span class="big">${faDigits(selJ.jd)}</span>
          <div>
            <strong>${WEEKDAYS[weekdayIndex(selDate)]}، ${faDigits(selJ.jd)} ${MONTHS[selJ.jm - 1]} ${faDigits(selJ.jy)}</strong>
            <small>${selHol ? `مناسبت: ${selHol} • ` : ''}${faDigits(selTasks.length)} کار • ${faDigits(selOpen)} باز</small>
          </div>
        </div>
        <button type="button" class="btn btn-primary" style="width:100%;margin-bottom:12px" data-act="add-selected">${icon('plus', 17)} افزودن کار برای این روز</button>
        ${selTasks.length ? `
          <div class="cal-side-list">
            ${selTasks.map(t => {
              const g = state.taskGroups.find(x => x.id === t.groupId);
              const c = state.contacts.find(x => x.id === t.contactId);
              const rel = relativeDue(t.deadline, { done: t.status === 'done' });
              return `<div class="cal-side-item ${t.status === 'done' ? 'done' : ''}">
                <button type="button" class="up-check" data-toggle="${esc(t.id)}" aria-label="تغییر وضعیت">${icon('check', 14)}</button>
                <div class="csi-main" data-edit="${esc(t.id)}" role="button" tabindex="0">
                  <span class="csi-title">${esc(t.title)}</span>
                  <div class="csi-meta">
                    <span>${icon('clock', 12)} ${esc(faDigits(hhmm(new Date(t.deadline))))}</span>
                    ${g ? `<span class="badge" style="background:${esc(g.color)}1a;color:${esc(g.color)};height:19px;font-size:9.5px;padding:0 6px">${esc(g.name)}</span>` : ''}
                    ${t.priority !== 'normal' ? `<span class="badge prio-badge ${t.priority === 'urgent' ? 'urgent' : t.priority === 'high' ? 'high' : 'low'}" style="height:19px;font-size:9.5px;padding:0 6px">${PRIO[t.priority]}</span>` : ''}
                    ${c ? `<span>${icon('user-round', 11)} ${esc(c.name)}</span>` : ''}
                  </div>
                </div>
                <button type="button" class="icon-btn sm danger" data-del="${esc(t.id)}" aria-label="حذف">${icon('trash-2', 14)}</button>
              </div>`;
            }).join('')}
          </div>` : emptyState({ iconName: 'calendar-plus', title: 'این روز خالی است', text: 'برای این روز کاری ثبت نشده؛ همین حالا اضافه کنید.', action: `<button type="button" class="btn btn-soft btn-sm" data-act="add-selected">${icon('plus', 15)} افزودن کار</button>` })}
      </aside>
    </div>`;
  bind();
}

function addForSelected() {
  const base = parseDayKey(selectedKey);
  const now = new Date();
  let d;
  if (sameDay(base, now)) {
    const nxt = new Date(now.getTime() + 60 * 60000);
    nxt.setMinutes(nxt.getMinutes() > 30 ? 60 : 30, 0, 0);
    d = nxt.getDate() === now.getDate() ? nxt : new Date(base.getFullYear(), base.getMonth(), base.getDate(), 9, 0);
  } else {
    d = new Date(base.getFullYear(), base.getMonth(), base.getDate(), 9, 0, 0, 0);
  }
  openTaskModal({ defaults: { deadline: d }, onSaved: paint });
}

function bind() {
  const grid = rootEl.querySelector('#calGrid');
  rootEl.querySelector('[data-act="prev"]')?.addEventListener('click', () => { view = addJalaliMonths(view.jy, view.jm, -1); paint(); });
  rootEl.querySelector('[data-act="next"]')?.addEventListener('click', () => { view = addJalaliMonths(view.jy, view.jm, 1); paint(); });
  rootEl.querySelector('[data-act="today"]')?.addEventListener('click', () => {
    const now = new Date(); const j = toJalali(now); view = { jy: j.jy, jm: j.jm }; selectedKey = dayKey(now); paint();
  });
  rootEl.querySelector('[data-act="add"]')?.addEventListener('click', () => openTaskModal({ onSaved: paint }));
  rootEl.querySelectorAll('[data-act="add-selected"]').forEach(b => b.addEventListener('click', addForSelected));

  grid.querySelectorAll('.cal-cell').forEach(cell => {
    cell.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-chip]');
      if (chip) {
        const t = state.tasks.find(x => x.id === chip.dataset.chip);
        if (t) { e.stopPropagation(); openTaskModal({ task: t, onSaved: paint }); return; }
      }
      selectedKey = cell.dataset.day;
      const j = toJalali(parseDayKey(selectedKey));
      view = { jy: j.jy, jm: j.jm };
      paint();
    });
    // کشیدن و رها کردن برای تغییر روز
    cell.addEventListener('dragover', (e) => { if (e.dataTransfer.types.includes('text/plain')) { e.preventDefault(); cell.classList.add('drag-over'); } });
    cell.addEventListener('dragleave', () => cell.classList.remove('drag-over'));
    cell.addEventListener('drop', async (e) => {
      e.preventDefault(); cell.classList.remove('drag-over');
      const id = e.dataTransfer.getData('text/plain');
      const t = state.tasks.find(x => x.id === id);
      if (!t) return;
      const target = parseDayKey(cell.dataset.day);
      const old = t.deadline ? new Date(t.deadline) : null;
      const h = old ? old.getHours() : 9, mi = old ? old.getMinutes() : 0;
      const next = new Date(target.getFullYear(), target.getMonth(), target.getDate(), h, mi, 0, 0);
      if (old && dayKey(old) === dayKey(next)) return;
      try {
        await updateTask(id, { deadline: next.toISOString() });
        toast(`«${t.title}» به ${formatJalali(next, { weekday: true })} منتقل شد.`, 'success');
        paint();
      } catch (err) { toast(err.message || 'جابه‌جایی ناموفق بود.', 'error'); }
    });
  });
  grid.querySelectorAll('[data-chip]').forEach(chip => {
    chip.addEventListener('dragstart', (e) => { e.stopPropagation(); try { e.dataTransfer.setData('text/plain', chip.dataset.chip); e.dataTransfer.effectAllowed = 'move'; } catch (_) { /* ignore */ } });
  });

  rootEl.querySelectorAll('[data-toggle]').forEach(btn => btn.addEventListener('click', async () => {
    try { await toggleTask(btn.dataset.toggle); paint(); } catch (err) { toast(err.message, 'error'); }
  }));
  rootEl.querySelectorAll('[data-edit]').forEach(el => {
    const open = () => { const t = state.tasks.find(x => x.id === el.dataset.edit); if (t) openTaskModal({ task: t, onSaved: paint }); };
    el.addEventListener('click', open);
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  });
  rootEl.querySelectorAll('[data-del]').forEach(btn => btn.addEventListener('click', async () => {
    const t = state.tasks.find(x => x.id === btn.dataset.del); if (!t) return;
    const ok = await confirmDialog({ title: 'حذف این کار؟', message: `«${esc(t.title)}» حذف می‌شود و قابل بازگشت نیست.`, confirmText: 'حذف', danger: true, iconName: 'trash-2' });
    if (!ok) return;
    try { await deleteTask(t.id); toast('کار حذف شد.', 'info'); paint(); } catch (err) { toast(err.message, 'error'); }
  }));
}

export async function render(root, params = {}) {
  rootEl = root;
  const now = new Date();
  const j = toJalali(now);
  view = { jy: j.jy, jm: j.jm };
  selectedKey = dayKey(now);
  if (params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date)) {
    const d = parseDayKey(params.date);
    const jj = toJalali(d);
    view = { jy: jj.jy, jm: jj.jm };
    selectedKey = params.date;
  }
  paint();
  return () => { rootEl = null; };
}
