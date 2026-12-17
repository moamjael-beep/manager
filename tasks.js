import {
  state, createTaskGroup, updateTaskGroup, deleteTaskGroup, updateTask, deleteTask, toggleTask, reorderTasks
} from '../store.js';
import { icon } from '../icons.js';
import { openModal, confirmDialog, toast, emptyState, setLoading } from '../ui.js';
import { openTaskModal } from '../task-modal.js';
import { openVoiceCapture } from '../voice.js';
import { formatToman, relativeDue, esc, faDigits, sortTasks, dayKey } from '../utils.js';
import { startOfDay, addDays, dayKey as jDayKey, toJalali } from '../jalali.js';
import { COLORS, GROUP_ICONS } from '../store.js';

const PR_META = {
  low: { label: 'کم', badge: 'low', stripe: '#b9b2a3' },
  normal: { label: 'معمولی', badge: 'normal', stripe: '#3f7cac' },
  high: { label: 'مهم', badge: 'high', stripe: '#d6952b' },
  urgent: { label: 'فوری', badge: 'urgent', stripe: '#d95d6a' }
};
const REPEAT_LABEL = { daily: 'روزانه', weekly: 'هفتگی', monthly: 'ماهانه', yearly: 'سالانه' };
const BUCKET_ORDER = ['overdue', 'today', 'tomorrow', 'week', 'later', 'none', 'done'];
const BUCKET_LABEL = {
  overdue: ['معوق', 'triangle-alert'], today: ['امروز', 'sun'], tomorrow: ['فردا', 'sunrise'],
  week: ['این هفته', 'calendar-days'], later: ['بعداً', 'calendar-clock'], none: ['بدون سررسید', 'inbox'], done: ['انجام‌شده', 'check-check']
};

let ui = { group: 'all', status: 'all', search: '', sort: 'smart' };
let els = null;
let boundRoot = null;

function countFor(filter) {
  const now = Date.now();
  const todayK = dayKey(new Date());
  const open = state.tasks.filter(t => t.status !== 'done');
  if (filter === 'all') return state.tasks.length;
  if (filter === 'today') return open.filter(t => t.deadline && dayKey(new Date(t.deadline)) === todayK).length;
  if (filter === 'overdue') return open.filter(t => t.deadline && new Date(t.deadline).getTime() < now).length;
  if (filter === 'upcoming') return open.filter(t => t.deadline && new Date(t.deadline).getTime() >= now).length;
  if (filter === 'pinned') return open.filter(t => t.pinned).length;
  if (filter === 'done') return state.tasks.filter(t => t.status === 'done').length;
  if (filter === 'none') return open.filter(t => !t.groupId).length;
  return state.tasks.filter(t => t.groupId === filter).length;
}

function bucketOf(t) {
  if (t.status === 'done') return 'done';
  if (!t.deadline) return 'none';
  const now = new Date();
  const today = startOfDay(now);
  const d = startOfDay(new Date(t.deadline));
  const diff = Math.round((d - today) / 86400000);
  if (diff < 0 || (diff === 0 && new Date(t.deadline).getTime() < now.getTime())) return 'overdue';
  if (diff === 0) return 'today';
  if (diff === 1) return 'tomorrow';
  if (diff <= 7) return 'week';
  return 'later';
}

function filteredTasks() {
  const q = ui.search.trim().toLowerCase();
  let list = state.tasks.filter(t => {
    if (ui.group === 'today') {
      if (t.status === 'done' || !t.deadline) return false;
      if (dayKey(new Date(t.deadline)) !== dayKey(new Date())) return false;
    } else if (ui.group === 'overdue') {
      if (t.status === 'done' || !t.deadline || new Date(t.deadline).getTime() >= Date.now()) return false;
    } else if (ui.group === 'upcoming') {
      if (t.status === 'done' || !t.deadline || new Date(t.deadline).getTime() < Date.now()) return false;
    } else if (ui.group === 'pinned') {
      if (t.status === 'done' || !t.pinned) return false;
    } else if (ui.group === 'done') {
      if (t.status !== 'done') return false;
    } else if (ui.group === 'none') {
      if (t.status === 'done' || t.groupId) return false;
    } else if (ui.group !== 'all') {
      if (t.groupId !== ui.group) return false;
    }
    if (ui.status === 'open' && t.status === 'done') return false;
    if (ui.status === 'done' && t.status !== 'done') return false;
    if (q) {
      const c = state.contacts.find(x => x.id === t.contactId);
      const hay = `${t.title} ${t.notes} ${c ? c.name + ' ' + c.company : ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  if (ui.sort === 'deadline') {
    list.sort((a, b) => (a.deadline ? new Date(a.deadline).getTime() : 8.64e15) - (b.deadline ? new Date(b.deadline).getTime() : 8.64e15));
  } else if (ui.sort === 'priority') {
    const pr = { urgent: 0, high: 1, normal: 2, low: 3 };
    list.sort((a, b) => (pr[a.priority] ?? 2) - (pr[b.priority] ?? 2));
  } else if (ui.sort === 'created') {
    list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  } else {
    list.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || new Date(b.createdAt) - new Date(a.createdAt));
  }
  return list;
}

function taskRowHtml(t, draggable) {
  const g = state.taskGroups.find(x => x.id === t.groupId);
  const c = state.contacts.find(x => x.id === t.contactId);
  const rel = relativeDue(t.deadline, { done: t.status === 'done' });
  const pr = PR_META[t.priority] || PR_META.normal;
  const stripe = g ? g.color : pr.stripe;
  return `
    <div class="task-row prio-${t.priority} ${t.status === 'done' ? 'done' : ''}" data-id="${esc(t.id)}" ${draggable ? 'draggable="true"' : ''}>
      ${draggable ? `<span class="task-drag" title="جابه‌جایی با کشیدن">${icon('grip-vertical', 16)}</span>` : ''}
      <button type="button" class="task-check" data-act="toggle" aria-label="${t.status === 'done' ? 'بازگردانی به انجام‌نشده' : 'علامت انجام‌شده'}">${icon('check', 15)}</button>
      <span class="task-stripe" style="background:${esc(stripe)}"></span>
      <div class="task-main" data-act="edit" role="button" tabindex="0">
        <span class="task-title">${esc(t.title)}</span>
        <div class="task-meta">
          ${g ? `<span class="badge" style="background:${esc(g.color)}1a;color:${esc(g.color)}">${icon(g.icon || 'folder', 11)} ${esc(g.name)}</span>` : ''}
          ${t.priority !== 'normal' ? `<span class="badge prio-badge ${pr.badge}">${icon(t.priority === 'urgent' ? 'zap' : 'flag', 11)} ${pr.label}</span>` : ''}
          <span class="due ${rel.tone}">${icon('clock', 12)} ${esc(rel.text)}</span>
          ${t.repeatRule ? `<span class="badge muted">${icon('repeat', 11)} ${REPEAT_LABEL[t.repeatRule] || 'تکراری'}</span>` : ''}
          ${c ? `<span class="badge muted">${icon('user-round', 11)} ${esc(c.name)}</span>` : ''}
          ${t.notes ? `<span class="task-note-ind" title="${esc(t.notes.slice(0, 120))}">${icon('file-text', 12)}</span>` : ''}
        </div>
      </div>
      <div class="task-actions">
        <button type="button" class="icon-btn sm ${t.pinned ? 'on' : ''}" data-act="pin" title="${t.pinned ? 'برداشتن سنجاق' : 'سنجاق کردن'}" aria-label="سنجاق">${icon('pin', 15)}</button>
        <button type="button" class="icon-btn sm" data-act="edit" title="ویرایش" aria-label="ویرایش">${icon('pencil', 15)}</button>
        <button type="button" class="icon-btn sm danger" data-act="delete" title="حذف" aria-label="حذف">${icon('trash-2', 15)}</button>
      </div>
    </div>`;
}

function listHtml() {
  const list = filteredTasks();
  if (!list.length) {
    if (!state.tasks.length) {
      return emptyState({
        iconName: 'list-checks', title: 'هنوز کاری ندارید',
        text: 'اولین کار یا یادآور خود را بسازید؛ می‌توانید آن را با صدا هم بگویید تا تاریخ و ساعت خودکار تنظیم شود.',
        action: `<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center">
          <button type="button" class="btn btn-primary" data-act="new">${icon('plus', 17)} کار جدید</button>
          <button type="button" class="btn btn-soft" data-act="voice-new">${icon('mic', 17)} گفتن با صدا</button></div>`
      });
    }
    return emptyState({ iconName: 'search', title: 'کاری با این فیلترها پیدا نشد', text: 'فیلترها یا عبارت جستجو را تغییر دهید.', action: `<button type="button" class="btn btn-outline btn-sm" data-act="reset-filters">${icon('rotate-ccw', 15)} پاک‌کردن فیلترها</button>` });
  }
  const draggable = ui.sort === 'smart' && ui.status !== 'done' && !ui.search;
  if (['today', 'overdue', 'upcoming', 'pinned', 'done'].includes(ui.group)) {
    return `<div class="task-group-head"><h4>${icon(BUCKET_LABEL[ui.group === 'done' ? 'done' : ui.group === 'overdue' ? 'overdue' : ui.group === 'today' ? 'today' : ui.group === 'upcoming' ? 'week' : 'today'][1], 14)} ${
      { today: 'امروز', overdue: 'معوق', upcoming: 'پیش رو', pinned: 'سنجاق‌شده‌ها', done: 'انجام‌شده‌ها' }[ui.group]
    }</h4><span class="cnt">${faDigits(list.length)}</span><span class="line"></span></div>
      <div class="task-rows" data-sortable="1">${list.map(t => taskRowHtml(t, draggable)).join('')}</div>`;
  }
  const groups = new Map(BUCKET_ORDER.map(b => [b, []]));
  for (const t of list) groups.get(bucketOf(t)).push(t);
  return BUCKET_ORDER.filter(b => groups.get(b).length).map(b => `
    <div class="task-group-head ${b === 'overdue' ? 'danger' : ''}">
      <h4>${icon(BUCKET_LABEL[b][1], 14)} ${BUCKET_LABEL[b][0]}</h4>
      <span class="cnt">${faDigits(groups.get(b).length)}</span><span class="line"></span>
    </div>
    <div class="task-rows" data-bucket="${b}" data-sortable="1">
      ${groups.get(b).map(t => taskRowHtml(t, draggable && b !== 'done')).join('')}
    </div>`).join('');
}

function pillsHtml() {
  const specials = [
    { key: 'all', label: 'همه', icon: 'layers' },
    { key: 'today', label: 'امروز', icon: 'sun' },
    { key: 'overdue', label: 'معوق', icon: 'triangle-alert' },
    { key: 'upcoming', label: 'پیش رو', icon: 'calendar-clock' },
    { key: 'pinned', label: 'سنجاق‌شده', icon: 'pin' }
  ];
  return `
    ${specials.map(s => `<button type="button" class="gpill ${ui.group === s.key ? 'active' : ''}" data-group="${s.key}">${icon(s.icon, 14)} ${s.label} <span class="cnt">${faDigits(countFor(s.key))}</span></button>`).join('')}
    <span style="width:1px;height:22px;background:var(--line);margin:0 3px"></span>
    ${state.taskGroups.map(g => `<button type="button" class="gpill ${ui.group === g.id ? 'active' : ''}" data-group="${esc(g.id)}"><span class="gdot" style="background:${esc(g.color)}"></span> ${esc(g.name)} <span class="cnt">${faDigits(countFor(g.id))}</span></button>`).join('')}
    <button type="button" class="gpill manage" data-act="new-group">${icon('plus', 14)} گروه جدید</button>`;
}

function pageHtml() {
  return `
    <div class="page-head">
      <div class="page-head-text">
        <h2>کارها و یادآورها</h2>
        <p id="taskSummary"></p>
      </div>
      <div class="page-head-actions">
        <button type="button" class="btn btn-soft" data-act="voice-new">${icon('mic', 17)} گفتن با صدا</button>
        <button type="button" class="btn btn-primary" data-act="new">${icon('plus', 18)} کار جدید</button>
      </div>
    </div>
    <div class="group-pills" id="groupPills">${pillsHtml()}</div>
    <div class="card task-list-card">
      <div class="toolbar" style="padding:12px 10px 4px;margin-bottom:4px">
        <div class="search-box">
          ${icon('search', 17)}
          <input type="search" class="input" id="taskSearch" placeholder="جستجو در عنوان، توضیحات یا اشخاص…" value="${esc(ui.search)}" autocomplete="off">
        </div>
        <div class="segmented" id="taskStatusSeg">
          <button type="button" class="seg-btn ${ui.status === 'all' ? 'active' : ''}" data-status="all">همه</button>
          <button type="button" class="seg-btn ${ui.status === 'open' ? 'active' : ''}" data-status="open">باز</button>
          <button type="button" class="seg-btn ${ui.status === 'done' ? 'active' : ''}" data-status="done">انجام‌شده</button>
        </div>
        <div class="toolbar-spacer"></div>
        <select class="input" id="taskSort" style="width:auto;height:36px;font-size:12px" aria-label="مرتب‌سازی">
          <option value="smart" ${ui.sort === 'smart' ? 'selected' : ''}>ترتیب هوشمند</option>
          <option value="deadline" ${ui.sort === 'deadline' ? 'selected' : ''}>نزدیک‌ترین سررسید</option>
          <option value="priority" ${ui.sort === 'priority' ? 'selected' : ''}>بیشترین اولویت</option>
          <option value="created" ${ui.sort === 'created' ? 'selected' : ''}>جدیدترین</option>
        </select>
        <button type="button" class="btn btn-ghost btn-sm" data-act="manage-groups">${icon('settings', 15)} گروه‌ها</button>
      </div>
      <div id="taskListArea">${listHtml()}</div>
    </div>`;
}

export async function render(root, params = {}) {
  ui = { group: 'all', status: 'all', search: '', sort: 'smart' };
  root.innerHTML = pageHtml();
  boundRoot = root;
  els = {
    list: root.querySelector('#taskListArea'),
    pills: root.querySelector('#groupPills'),
    summary: root.querySelector('#taskSummary'),
    search: root.querySelector('#taskSearch'),
    statusSeg: root.querySelector('#taskStatusSeg'),
    sort: root.querySelector('#taskSort')
  };
  updateSummary();

  function updateSummary() {
    const open = state.tasks.filter(t => t.status !== 'done').length;
    const done = state.tasks.length - open;
    els.summary.textContent = window.matchMedia('(max-width: 760px)').matches ? `${faDigits(open)} کار باز و ${faDigits(done)} کار انجام‌شده` : `${faDigits(open)} کار باز و ${faDigits(done)} کار انجام‌شده • برای جابه‌جایی، ردیف‌ها را بکشید و رها کنید.`;
  }
  function refreshList() {
    els.list.innerHTML = listHtml();
    els.pills.innerHTML = pillsHtml();
    updateSummary();
    bindList();
  }
  function bindList() {
    const area = els.list;
    area.querySelectorAll('[data-act]').forEach(el => {
      const act = el.dataset.act;
      if (act === 'new') el.addEventListener('click', () => openTaskModal({ onSaved: refreshList }));
      if (act === 'voice-new') el.addEventListener('click', () => {
        openVoiceCapture({ onApply(res) { const p = res.parsed; openTaskModal({ defaults: { title: p.title, deadline: p.deadline }, onSaved: refreshList }); } });
      });
      if (act === 'reset-filters') el.addEventListener('click', () => { ui.group = 'all'; ui.status = 'all'; ui.search = ''; els.search.value = ''; syncSeg(); refreshList(); });
    });
    area.querySelectorAll('.task-row').forEach(row => {
      const id = row.dataset.id;
      const task = state.tasks.find(t => t.id === id);
      row.querySelectorAll('button[data-act]').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const act = btn.dataset.act;
          if (act === 'toggle') {
            try {
              const res = await toggleTask(id);
              if (res && res.created) toast('کار انجام شد و نسخهٔ بعدیِ تکرارشونده ساخته شد.', 'success');
              refreshList();
            } catch (err) { toast(err.message || 'خطا در تغییر وضعیت', 'error'); }
          } else if (act === 'pin') {
            try { await updateTask(id, { pinned: !task.pinned }); refreshList(); } catch (err) { toast(err.message, 'error'); }
          } else if (act === 'edit') {
            openTaskModal({ task, onSaved: refreshList });
          } else if (act === 'delete') {
            const ok = await confirmDialog({ title: 'حذف این کار؟', message: `«${esc(task.title)}» حذف می‌شود و قابل بازگشت نیست.`, confirmText: 'حذف کار', danger: true, iconName: 'trash-2' });
            if (!ok) return;
            try { await deleteTask(id); toast('کار حذف شد.', 'info'); refreshList(); } catch (err) { toast(err.message, 'error'); }
          }
        });
      });
      const main = row.querySelector('[data-act="edit"]');
      if (main && !main.closest('button')) {
        main.addEventListener('click', () => openTaskModal({ task, onSaved: refreshList }));
        main.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openTaskModal({ task, onSaved: refreshList }); } });
      }
    });
    bindDrag();
  }

  function bindDrag() {
    let dragId = null;
    els.list.querySelectorAll('.task-row[draggable="true"]').forEach(row => {
      row.addEventListener('dragstart', (e) => {
        dragId = row.dataset.id;
        row.classList.add('dragging');
        try { e.dataTransfer.setData('text/plain', dragId); e.dataTransfer.effectAllowed = 'move'; } catch (_) { /* ignore */ }
      });
      row.addEventListener('dragend', () => { row.classList.remove('dragging'); els.list.querySelectorAll('.drag-over').forEach(x => x.classList.remove('drag-over')); dragId = null; });
      row.addEventListener('dragover', (e) => { if (!dragId || dragId === row.dataset.id) return; e.preventDefault(); row.classList.add('drag-over'); });
      row.addEventListener('dragleave', () => row.classList.remove('drag-over'));
      row.addEventListener('drop', async (e) => {
        e.preventDefault();
        row.classList.remove('drag-over');
        const sourceId = dragId || e.dataTransfer.getData('text/plain');
        if (!sourceId || sourceId === row.dataset.id) return;
        // ترتیب جدید در میان همهٔ ردیف‌های قابل‌کشیدن
        const rows = [...els.list.querySelectorAll('.task-row')];
        const ids = rows.map(r => r.dataset.id);
        const from = ids.indexOf(sourceId), to = ids.indexOf(row.dataset.id);
        if (from < 0 || to < 0) return;
        ids.splice(from, 1); ids.splice(to, 0, sourceId);
        try { await reorderTasks(ids); refreshList(); } catch (err) { toast(err.message || 'جابه‌جایی ناموفق بود.', 'error'); }
      });
    });
  }

  function syncSeg() {
    els.statusSeg.querySelectorAll('.seg-btn').forEach(b => b.classList.toggle('active', b.dataset.status === ui.status));
  }

  root.querySelector('[data-act="new"]').addEventListener('click', () => openTaskModal({ onSaved: refreshList }));
  root.querySelector('[data-act="voice-new"]').addEventListener('click', () => {
    openVoiceCapture({ onApply(res) { const p = res.parsed; openTaskModal({ defaults: { title: p.title, deadline: p.deadline }, onSaved: refreshList }); } });
  });
  root.querySelector('[data-act="manage-groups"]').addEventListener('click', () => openGroupsManager(refreshList));
  els.pills.addEventListener('click', (e) => {
    const g = e.target.closest('[data-group]');
    if (g) {
      ui.group = g.dataset.group;
      if (ui.group === 'done') { ui.status = 'done'; syncSeg(); }
      else if (ui.status === 'done') { ui.status = 'all'; syncSeg(); }
      refreshList();
      return;
    }
    if (e.target.closest('[data-act="new-group"]')) openGroupForm(null, refreshList);
  });
  els.search.addEventListener('input', () => { ui.search = els.search.value; els.list.innerHTML = listHtml(); bindList(); });
  els.statusSeg.addEventListener('click', (e) => {
    const b = e.target.closest('[data-status]'); if (!b) return;
    ui.status = b.dataset.status; syncSeg(); refreshList();
  });
  els.sort.addEventListener('change', () => { ui.sort = els.sort.value; refreshList(); });

  bindList();

  // اگر از جستجوی سراسری یا اعلان‌ها با open آمده‌ایم
  if (params.open) {
    const task = state.tasks.find(t => t.id === params.open);
    if (task) setTimeout(() => openTaskModal({ task, onSaved: refreshList }), 60);
  }

  return () => { boundRoot = null; els = null; };
}

/* ─────────────  مدیریت گروه‌ها  ───────────── */
function openGroupForm(group, onDone) {
  let color = group ? group.color : COLORS[0];
  let iconName = group ? group.icon : GROUP_ICONS[0];
  const modal = openModal({
    title: group ? 'ویرایش گروه' : 'گروه جدید',
    subtitle: 'کارها را با رنگ و آیکون دسته‌بندی کنید',
    size: 'sm',
    body: `
      <div class="form-grid" style="grid-template-columns:1fr">
        <div class="field">
          <label class="field-label" for="gfName">نام گروه</label>
          <input class="input" id="gfName" maxlength="40" placeholder="مثلاً: پروژهٔ آرمان" value="${esc(group ? group.name : '')}">
        </div>
        <div class="field">
          <span class="field-label">رنگ</span>
          <div class="color-swatches" id="gfColors">
            ${COLORS.map(c => `<button type="button" class="swatch ${c === color ? 'active' : ''}" data-color="${c}" style="background:${c}">${c === color ? icon('check', 13) : ''}</button>`).join('')}
          </div>
        </div>
        <div class="field">
          <span class="field-label">آیکون</span>
          <div class="icon-picker" id="gfIcons">
            ${GROUP_ICONS.map(ic => `<button type="button" class="icon-pick ${ic === iconName ? 'active' : ''}" data-icon="${ic}" title="${ic}">${icon(ic, 19)}</button>`).join('')}
          </div>
        </div>
      </div>`,
    footer: `<button type="button" class="btn btn-ghost" data-modal-close>انصراف</button>
      <button type="button" class="btn btn-primary" id="gfSave">${icon('check', 17)} ${group ? 'ذخیره' : 'ساخت گروه'}</button>`
  });
  const $ = (s) => modal.wrap.querySelector(s);
  $('#gfColors').addEventListener('click', (e) => {
    const b = e.target.closest('[data-color]'); if (!b) return;
    color = b.dataset.color;
    modal.wrap.querySelectorAll('#gfColors .swatch').forEach(s => { s.classList.toggle('active', s === b); s.innerHTML = s === b ? icon('check', 13) : ''; });
  });
  $('#gfIcons').addEventListener('click', (e) => {
    const b = e.target.closest('[data-icon]'); if (!b) return;
    iconName = b.dataset.icon;
    modal.wrap.querySelectorAll('#gfIcons .icon-pick').forEach(s => s.classList.toggle('active', s === b));
  });
  const save = async () => {
    const name = $('#gfName').value.trim();
    if (!name) { $('#gfName').classList.add('invalid'); $('#gfName').focus(); return; }
    const btn = $('#gfSave'); setLoading(btn, true);
    try {
      if (group) await updateTaskGroup(group.id, { name, color, icon: iconName });
      else await createTaskGroup({ name, color, icon: iconName });
      modal.close(); toast(group ? 'گروه ویرایش شد.' : 'گروه جدید ساخته شد.', 'success');
      if (onDone) onDone();
    } catch (err) { setLoading(btn, false); toast(err.message || 'ذخیره ناموفق بود.', 'error'); }
  };
  $('#gfSave').addEventListener('click', save);
  $('#gfName').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });
}

function openGroupsManager(onDone) {
  const modal = openModal({
    title: 'مدیریت گروه‌ها', subtitle: 'گروه‌ها را ویرایش، حذف یا اضافه کنید',
    size: 'md',
    body: `<div id="gmList"></div>`,
    footer: `<button type="button" class="btn btn-ghost" data-modal-close>بستن</button>
      <button type="button" class="btn btn-primary" id="gmAdd">${icon('plus', 17)} گروه جدید</button>`
  });
  const list = modal.wrap.querySelector('#gmList');
  function paint() {
    if (!state.taskGroups.length) {
      list.innerHTML = emptyState({ iconName: 'folder', title: 'گروهی ندارید', text: 'با دکمهٔ «گروه جدید» اولین گروه را بسازید.' });
      return;
    }
    list.innerHTML = state.taskGroups.map(g => {
      const count = state.tasks.filter(t => t.groupId === g.id).length;
      return `<div class="snapshot-row" style="margin-bottom:7px">
        <span class="g-avatar sm" style="background:${esc(g.color)}">${icon(g.icon || 'folder', 16)}</span>
        <div class="snap-main"><strong>${esc(g.name)}</strong><small>${faDigits(count)} کار</small></div>
        <button type="button" class="icon-btn sm" data-edit="${esc(g.id)}" aria-label="ویرایش">${icon('pencil', 15)}</button>
        <button type="button" class="icon-btn sm danger" data-del="${esc(g.id)}" aria-label="حذف">${icon('trash-2', 15)}</button>
      </div>`;
    }).join('');
  }
  paint();
  list.addEventListener('click', async (e) => {
    const ed = e.target.closest('[data-edit]'), dl = e.target.closest('[data-del]');
    if (ed) { const g = state.taskGroups.find(x => x.id === ed.dataset.edit); openGroupForm(g, () => { paint(); if (onDone) onDone(); }); }
    if (dl) {
      const g = state.taskGroups.find(x => x.id === dl.dataset.del); if (!g) return;
      const ok = await confirmDialog({ title: `حذف گروه «${esc(g.name)}»؟`, message: 'کارهای این گروه حذف نمی‌شوند و به «بدون گروه» منتقل می‌شوند.', confirmText: 'حذف گروه', danger: true });
      if (!ok) return;
      try { await deleteTaskGroup(g.id); toast('گروه حذف شد.', 'info'); paint(); if (onDone) onDone(); } catch (err) { toast(err.message, 'error'); }
    }
  });
  modal.wrap.querySelector('#gmAdd').addEventListener('click', () => openGroupForm(null, () => { paint(); if (onDone) onDone(); }));
}
