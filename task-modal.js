import { openModal, confirmDialog, toast, setLoading } from './ui.js';
import { icon } from './icons.js';
import { pickDateTime } from './datepicker.js';
import { openVoiceCapture } from './voice.js';
import { state, createTask, updateTask, deleteTask } from './store.js';
import { formatJalali, formatToman, relativeDue, esc, hhmm, dayKey } from './utils.js';
import { dayKey as dayKeyFn } from './jalali.js';

const PRIORITY_OPTS = [
  { key: 'low', label: 'کم', cls: 'low', icon: 'arrow-down' },
  { key: 'normal', label: 'معمولی', cls: 'normal', icon: 'circle' },
  { key: 'high', label: 'مهم', cls: 'high', icon: 'flag' },
  { key: 'urgent', label: 'فوری', cls: 'urgent', icon: 'zap' }
];
const REPEAT_OPTS = [
  { key: '', label: 'بدون تکرار' }, { key: 'daily', label: 'روزانه' }, { key: 'weekly', label: 'هفتگی' },
  { key: 'monthly', label: 'ماهانه' }, { key: 'yearly', label: 'سالانه' }
];
const REMINDER_OPTS = [
  { v: 0, label: 'سر وقت' }, { v: 10, label: '۱۰ دقیقه قبل' }, { v: 30, label: '۳۰ دقیقه قبل' },
  { v: 60, label: '۱ ساعت قبل' }, { v: 180, label: '۳ ساعت قبل' }, { v: 1440, label: '۱ روز قبل' }
];

export function openTaskModal({ task = null, defaults = {}, onSaved = null } = {}) {
  const editing = !!task;
  let deadline = task && task.deadline ? new Date(task.deadline) : (defaults.deadline ? new Date(defaults.deadline) : null);
  if (deadline && Number.isNaN(deadline.getTime())) deadline = null;
  let repeatEnd = task && task.repeatEnd ? task.repeatEnd : null;
  let priority = task ? task.priority : 'normal';
  let groupId = task ? (task.groupId || '') : (defaults.groupId || '');
  let contactId = task ? (task.contactId || '') : (defaults.contactId || '');
  let pinned = task ? !!task.pinned : false;
  let repeatRule = task ? (task.repeatRule || '') : '';
  let reminderMinutes = task ? task.reminderMinutes : 30;

  const groups = state.taskGroups;
  const contacts = [...state.contacts].sort((a, b) => a.name.localeCompare(b.name, 'fa'));

  const modal = openModal({
    title: editing ? 'ویرایش کار' : 'کار جدید',
    subtitle: editing ? 'جزئیات را به‌روز کنید' : 'یک کار یا یادآور تازه بسازید',
    size: 'lg',
    className: 'task-modal',
    body: `
      <form id="taskForm" class="form-grid" novalidate>
        <div class="field field-full">
          <div class="field-head">
            <label class="field-label" for="tmTitle">عنوان کار <span class="req">*</span></label>
            <button type="button" class="btn btn-soft btn-xs" id="tmVoice">${icon('mic', 15)} گفتن با صدا</button>
          </div>
          <input type="text" class="input input-lg" id="tmTitle" maxlength="300" autocomplete="off"
            placeholder="مثلاً: جلسه با تیم محصول" value="${esc(task ? task.title : (defaults.title || ''))}">
          <div class="field-error" id="tmTitleErr" hidden>عنوان کار را وارد کنید.</div>
        </div>

        <div class="field field-full">
          <label class="field-label" for="tmNotes">توضیحات <small>(اختیاری)</small></label>
          <textarea class="input" id="tmNotes" rows="2" maxlength="5000" placeholder="جزئیات، چک‌لیست یا یادداشت کوتاه…">${esc(task ? task.notes : (defaults.notes || ''))}</textarea>
        </div>

        <div class="field">
          <span class="field-label">${icon('calendar-clock', 15)} سررسید</span>
          <button type="button" class="input date-btn" id="tmDeadline">
            <span class="date-btn-ic">${icon('calendar', 17)}</span>
            <span class="date-btn-text" id="tmDeadlineText"></span>
            ${icon('chevron-down', 16, 'date-btn-chev')}
          </button>
          <div class="quick-row" id="tmQuickDate">
            <button type="button" class="chip-btn" data-quick="today">امروز</button>
            <button type="button" class="chip-btn" data-quick="tomorrow">فردا</button>
            <button type="button" class="chip-btn" data-quick="week">هفته بعد</button>
            <button type="button" class="chip-btn" data-quick="clear">بدون تاریخ</button>
          </div>
        </div>

        <div class="field">
          <label class="field-label" for="tmGroup">${icon('folder', 15)} گروه</label>
          <select class="input" id="tmGroup">
            <option value="">بدون گروه</option>
            ${groups.map(g => `<option value="${esc(g.id)}" ${g.id === groupId ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}
          </select>
          <div class="field-hint">گروه‌ها را از صفحهٔ «کارها» مدیریت کنید.</div>
        </div>

        <div class="field field-full">
          <span class="field-label">${icon('flag', 15)} اولویت</span>
          <div class="segmented priority-seg" id="tmPriority" role="radiogroup" aria-label="اولویت">
            ${PRIORITY_OPTS.map(p => `<button type="button" role="radio" aria-checked="${p.key === priority}" class="seg-btn prio-${p.cls} ${p.key === priority ? 'active' : ''}" data-priority="${p.key}">${icon(p.icon, 15)} ${p.label}</button>`).join('')}
          </div>
        </div>

        <div class="field">
          <label class="field-label" for="tmRepeat">${icon('repeat', 15)} تکرار</label>
          <select class="input" id="tmRepeat">
            ${REPEAT_OPTS.map(r => `<option value="${r.key}" ${r.key === repeatRule ? 'selected' : ''}>${r.label}</option>`).join('')}
          </select>
        </div>

        <div class="field" id="tmRepeatEndField">
          <span class="field-label">${icon('calendar', 15)} پایان تکرار <small>(اختیاری)</small></span>
          <button type="button" class="input date-btn" id="tmRepeatEnd">
            <span class="date-btn-ic">${icon('calendar', 17)}</span>
            <span class="date-btn-text" id="tmRepeatEndText"></span>
            ${icon('chevron-down', 16, 'date-btn-chev')}
          </button>
        </div>

        <div class="field">
          <label class="field-label" for="tmContact">${icon('user-round', 15)} شخص مرتبط</label>
          <select class="input" id="tmContact">
            <option value="">بدون شخص</option>
            ${contacts.map(c => `<option value="${esc(c.id)}" ${c.id === contactId ? 'selected' : ''}>${esc(c.name)}${c.company ? ` — ${esc(c.company)}` : ''}</option>`).join('')}
          </select>
        </div>

        <div class="field">
          <label class="field-label" for="tmReminder">${icon('bell', 15)} یادآوری</label>
          <select class="input" id="tmReminder">
            ${REMINDER_OPTS.map(r => `<option value="${r.v}" ${r.v === reminderMinutes ? 'selected' : ''}>${r.label}</option>`).join('')}
          </select>
        </div>

        <div class="field field-full">
          <label class="check-line">
            <input type="checkbox" id="tmPinned" ${pinned ? 'checked' : ''}>
            <span class="check-box">${icon('check', 13)}</span>
            <span>${icon('pin', 15)} سنجاق‌شده در بالای فهرست</span>
          </label>
        </div>
      </form>`,
    footer: `
      ${editing ? `<button type="button" class="btn btn-ghost btn-danger-ghost" id="tmDelete">${icon('trash-2', 17)} حذف</button>` : '<span></span>'}
      <div class="modal-actions">
        <button type="button" class="btn btn-ghost" data-modal-close>انصراف</button>
        <button type="button" class="btn btn-primary" id="tmSave">${icon('check', 18)} ${editing ? 'ذخیره تغییرات' : 'افزودن کار'}</button>
      </div>`,
    onMount(m) { /* handlers below */ }
  });

  const $ = (s) => modal.wrap.querySelector(s);
  const titleInput = $('#tmTitle'), notesInput = $('#tmNotes'), titleErr = $('#tmTitleErr');
  const deadlineText = $('#tmDeadlineText'), repeatEndText = $('#tmRepeatEndText');
  const repeatSelect = $('#tmRepeat'), repeatEndField = $('#tmRepeatEndField');

  function renderDeadline() {
    if (deadline) {
      deadlineText.textContent = formatJalali(deadline, { weekday: true, time: true });
      deadlineText.classList.remove('placeholder');
    } else {
      deadlineText.textContent = 'بدون سررسید';
      deadlineText.classList.add('placeholder');
    }
  }
  function renderRepeatEnd() {
    repeatEndText.textContent = repeatEnd ? formatJalali(new Date(repeatEnd + 'T00:00:00'), { withYear: false }) : 'بدون پایان';
    repeatEndText.classList.toggle('placeholder', !repeatEnd);
    repeatEndField.style.opacity = repeatRule ? '1' : '.55';
    repeatEndField.style.pointerEvents = repeatRule ? 'auto' : 'none';
  }
  renderDeadline(); renderRepeatEnd();

  $('#tmDeadline').addEventListener('click', async () => {
    const picked = await pickDateTime({ value: deadline, withTime: true, title: 'سررسید کار' });
    if (picked === undefined) return;
    deadline = picked;
    renderDeadline();
  });
  $('#tmRepeatEnd').addEventListener('click', async () => {
    const val = repeatEnd ? new Date(repeatEnd + 'T00:00:00') : null;
    const picked = await pickDateTime({ value: val, withTime: false, title: 'پایان تکرار' });
    if (picked === undefined) return;
    repeatEnd = picked ? dayKeyFn(picked) : null;
    renderRepeatEnd();
  });
  $('#tmQuickDate').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-quick]');
    if (!btn) return;
    const now = new Date();
    const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (btn.dataset.quick === 'clear') deadline = null;
    else {
      const days = btn.dataset.quick === 'today' ? 0 : btn.dataset.quick === 'tomorrow' ? 1 : 7;
      const d = new Date(base.getTime() + days * 86400000);
      let h = 9, mi = 0;
      if (days === 0) {
        const nxt = new Date(now.getTime() + 60 * 60000);
        nxt.setMinutes(nxt.getMinutes() > 30 ? 60 : 30, 0, 0);
        if (nxt.getDate() === now.getDate()) { h = nxt.getHours(); mi = nxt.getMinutes(); }
      }
      d.setHours(h, mi, 0, 0);
      deadline = d;
    }
    renderDeadline();
  });

  $('#tmPriority').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-priority]');
    if (!btn) return;
    priority = btn.dataset.priority;
    modal.wrap.querySelectorAll('#tmPriority .seg-btn').forEach(b => {
      const on = b === btn;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', String(on));
    });
  });
  repeatSelect.addEventListener('change', () => { repeatRule = repeatSelect.value; renderRepeatEnd(); });
  $('#tmPinned').addEventListener('change', (e) => { pinned = e.target.checked; });
  titleInput.addEventListener('input', () => { titleErr.hidden = true; titleInput.classList.remove('invalid'); });

  $('#tmVoice').addEventListener('click', () => {
    openVoiceCapture({
      hint: 'مثلاً بگویید: «فردا ساعت ۵ عصر جلسه با تیم محصول»',
      onApply(res) {
        const p = res.parsed;
        titleInput.value = p.title;
        titleErr.hidden = true;
        if (p.deadline) { deadline = p.deadline; renderDeadline(); }
        if (p.matchedAmount && p.amount) {
          const extra = `مبلغ: ${formatToman(p.amount)}`;
          notesInput.value = notesInput.value.trim() ? `${notesInput.value.trim()}\n${extra}` : extra;
        }
        titleInput.focus();
        toast('متن گفتار تحلیل شد؛ می‌توانید جزئیات را ویرایش کنید.', 'success');
      }
    });
  });

  async function save() {
    const title = titleInput.value.trim();
    if (!title) {
      titleErr.hidden = false;
      titleInput.classList.add('invalid');
      titleInput.focus();
      return;
    }
    const payload = {
      title, notes: notesInput.value.trim(),
      deadline: deadline ? deadline.toISOString() : null,
      priority, groupId: $('#tmGroup').value || null,
      repeatRule: repeatSelect.value, repeatEnd: repeatSelect.value ? repeatEnd : null,
      contactId: $('#tmContact').value || null,
      reminderMinutes: Number($('#tmReminder').value) || 0,
      pinned
    };
    const btn = $('#tmSave');
    setLoading(btn, true, editing ? 'در حال ذخیره…' : 'در حال افزودن…');
    try {
      const saved = editing ? await updateTask(task.id, payload) : await createTask(payload);
      modal.close();
      toast(editing ? 'کار با موفقیت ویرایش شد.' : 'کار جدید اضافه شد.', 'success');
      if (typeof onSaved === 'function') onSaved(saved);
    } catch (err) {
      setLoading(btn, false);
      toast(err.message || 'ذخیرهٔ کار ناموفق بود.', 'error');
    }
  }
  $('#tmSave').addEventListener('click', save);
  $('#taskForm').addEventListener('submit', (e) => { e.preventDefault(); save(); });
  titleInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } });

  const delBtn = $('#tmDelete');
  if (delBtn) delBtn.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'حذف این کار؟', message: `«${esc(task.title)}» برای همیشه حذف می‌شود و قابل بازگشت نیست.`,
      confirmText: 'حذف کار', danger: true, iconName: 'trash-2'
    });
    if (!ok) return;
    try {
      await deleteTask(task.id);
      modal.close();
      toast('کار حذف شد.', 'info');
      if (typeof onSaved === 'function') onSaved(null);
    } catch (err) { toast(err.message || 'حذف ناموفق بود.', 'error'); }
  });

  return modal;
}
