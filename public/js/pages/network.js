import { state, fetchGroup, fetchMessages, markGroupRead, reloadNetGroups, COLORS, GROUP_ICONS } from '../store.js';
import { api } from '../api.js';
import { icon } from '../icons.js';
import { openModal, confirmDialog, toast, emptyState, setLoading } from '../ui.js';
import { pickDateTime } from '../datepicker.js';
import {
  formatJalali, formatNum, esc, faDigits, initials, messageTime, timeAgo, relativeDue, dayKey, hhmm
} from '../utils.js';
import { dayKey as jDayKey } from '../jalali.js';

let rootEl = null;
let activeId = null;
let activeDetail = null; // { group, members, tasks }
let messages = [];
let chatLoading = false;
let chatError = null;
let sideTab = 'tasks';
let editingMsgId = null;
let loadSeq = 0;
let listeners = [];
let shellEl = null;

const AVAILABLE_ICONS = GROUP_ICONS;
const GROUP_COLORS = COLORS;

/* ─────────────────────────  رندر اصلی  ───────────────────────── */
export async function render(root, params = {}) {
  rootEl = root;
  activeId = null; activeDetail = null; messages = []; chatLoading = false; chatError = null; sideTab = 'tasks'; editingMsgId = null;

  root.innerHTML = `
    <div class="page-head">
      <div class="page-head-text">
        <h2>شبکهٔ تیمی</h2>
        <p>گروه بسازید، با کد دعوت هم‌تیمی‌ها را اضافه کنید و در چت زنده گفتگو کنید.</p>
      </div>
      <div class="page-head-actions">
        <button type="button" class="btn btn-soft" data-net="join">${icon('log-in', 17)} عضویت با کد</button>
        <button type="button" class="btn btn-primary" data-net="create">${icon('plus', 18)} گروه جدید</button>
      </div>
    </div>
    <div class="net-shell" id="netShell">
      <aside class="net-panel net-groups">
        <div class="net-groups-head">
          <h3>گفتگوها <span class="badge muted" style="height:19px;font-size:10px" id="netGroupCount"></span></h3>
          <div style="display:flex;gap:2px">
            <button type="button" class="icon-btn sm" data-net="join" title="عضویت با کد دعوت" aria-label="عضویت با کد">${icon('user-plus', 16)}</button>
            <button type="button" class="icon-btn sm" data-net="create" title="گروه جدید" aria-label="گروه جدید">${icon('plus', 17)}</button>
          </div>
        </div>
        <div class="net-groups-list" id="netGroupsList"></div>
      </aside>
      <section class="net-panel net-chat" id="netChat"></section>
      <aside class="net-panel net-side" id="netSide"></aside>
    </div>`;

  shellEl = root.querySelector('#netShell');
  root.querySelectorAll('[data-net="create"]').forEach(b => b.addEventListener('click', openCreateGroup));
  root.querySelectorAll('[data-net="join"]').forEach(b => b.addEventListener('click', openJoinGroup));
  root.querySelector('#netGroupsList').addEventListener('click', (e) => {
    const item = e.target.closest('[data-group-id]');
    if (item) selectGroup(item.dataset.groupId);
  });

  const onEvent = (e) => handleNetEvent(e.detail);
  const onPresence = (e) => handlePresence(e.detail);
  const onGroups = () => { renderGroups(); syncActiveGroup(); };
  window.addEventListener('net:event', onEvent);
  window.addEventListener('net:presence', onPresence);
  window.addEventListener('net:groups', onGroups);
  listeners.push(() => window.removeEventListener('net:event', onEvent), () => window.removeEventListener('net:presence', onPresence), () => window.removeEventListener('net:groups', onGroups));

  renderGroups();
  renderChat();
  renderSide();

  // اگر از لینک داشبورد یا جستجو با group آمده‌ایم
  const initial = params.group && state.netGroups.some(g => g.id === params.group) ? params.group : (state.netGroups.length ? null : null);
  if (initial) setTimeout(() => { if (rootEl) selectGroup(initial); }, 30);
  else if (window.matchMedia('(min-width: 761px)').matches && state.netGroups.length) setTimeout(() => { if (rootEl && !activeId) selectGroup(state.netGroups[0].id); }, 30);

  return () => {
    listeners.forEach(fn => { try { fn(); } catch (_) { /* ignore */ } }); listeners = [];
    state.activeGroupId = null;
    rootEl = null; shellEl = null; activeId = null; activeDetail = null; messages = [];
  };
}

function groupAvatar(g, sm = false) {
  return `<span class="g-avatar ${sm ? 'sm' : ''}" style="background:${esc(g.color || '#0f6b57')}">${icon(g.icon || 'users', sm ? 16 : 19)}</span>`;
}

/* ─────────────────────────  فهرست گروه‌ها  ───────────────────────── */
function renderGroups() {
  if (!rootEl) return;
  const listEl = rootEl.querySelector('#netGroupsList');
  const countEl = rootEl.querySelector('#netGroupCount');
  if (!listEl) return;
  const groups = [...state.netGroups].sort((a, b) => {
    const at = a.lastMessage ? new Date(a.lastMessage.createdAt).getTime() : new Date(a.createdAt).getTime();
    const bt = b.lastMessage ? new Date(b.lastMessage.createdAt).getTime() : new Date(b.createdAt).getTime();
    return bt - at;
  });
  if (countEl) countEl.textContent = faDigits(groups.length);
  if (!groups.length) {
    listEl.innerHTML = `<div class="net-empty-list">${icon('messages-square', 30)}<br>هنوز گروهی ندارید.<br>یک گروه بسازید یا با کد دعوت عضو شوید.</div>`;
    return;
  }
  listEl.innerHTML = groups.map(g => {
    const lm = g.lastMessage;
    const preview = lm ? `${lm.userId === state.user.id ? 'شما: ' : ''}${lm.deleted ? 'پیام حذف شد' : lm.text}` : 'هنوز پیامی ارسال نشده';
    return `<button type="button" class="net-group-item ${g.id === activeId ? 'active' : ''}" data-group-id="${esc(g.id)}">
      ${groupAvatar(g)}
      <div class="net-group-main">
        <strong>${esc(g.name)}</strong>
        <small>${esc(preview)}</small>
      </div>
      <div class="net-group-side">
        <time>${lm ? esc(messageTime(lm.createdAt)) : ''}</time>
        ${g.unread ? `<span class="unread-pill">${g.unread > 99 ? '۹۹+' : faDigits(g.unread)}</span>` : ''}
      </div>
    </button>`;
  }).join('');
}

function syncActiveGroup() {
  if (activeId && !state.netGroups.some(g => g.id === activeId)) {
    closeActive();
  } else if (activeId) {
    const g = state.netGroups.find(x => x.id === activeId);
    if (g && activeDetail) {
      activeDetail.group.name = g.name;
      activeDetail.group.icon = g.icon;
      activeDetail.group.color = g.color;
    }
  }
}

function closeActive() {
  activeId = null; activeDetail = null; messages = []; editingMsgId = null; state.activeGroupId = null;
  if (shellEl) shellEl.classList.remove('has-active');
  renderGroups(); renderChat(); renderSide();
}

/* ─────────────────────────  انتخاب گروه  ───────────────────────── */
async function selectGroup(id) {
  if (!id) return;
  activeId = id; state.activeGroupId = id; editingMsgId = null; chatError = null; chatLoading = true; activeDetail = null; messages = [];
  const seq = ++loadSeq;
  if (shellEl) shellEl.classList.add('has-active');
  renderGroups(); renderChat(); renderSide();
  try {
    const [detail, msgs] = await Promise.all([fetchGroup(id), fetchMessages(id)]);
    if (seq !== loadSeq) return;
    activeDetail = detail; messages = msgs; chatLoading = false;
    state.online[id] = detail.online || state.online[id] || [];
    renderChat(); renderSide(); scrollMessagesToBottom();
    markGroupRead(id);
    const g = state.netGroups.find(x => x.id === id);
    if (g) { g.unread = 0; renderGroups(); }
  } catch (err) {
    if (seq !== loadSeq) return;
    chatLoading = false; chatError = err.message || 'بارگذاری گفتگو ناموفق بود.';
    renderChat();
  }
}

/* ─────────────────────────  چت  ───────────────────────── */
function currentMember(userId) { return activeDetail?.members.find(m => m.userId === userId); }
function isOwner() { return activeDetail && activeDetail.group.createdBy === state.user.id; }

function renderChat() {
  if (!rootEl) return;
  const chat = rootEl.querySelector('#netChat');
  if (!chat) return;

  if (!activeId) {
    chat.innerHTML = `
      <div class="net-empty">
        <div class="net-empty-art">${icon('messages-square', 42)}</div>
        <h3>${state.netGroups.length ? 'یک گفتگو را انتخاب کنید' : 'شبکهٔ تیمی خود را بسازید'}</h3>
        <p>${state.netGroups.length ? 'از فهرست کنار، گروهی را انتخاب کنید تا پیام‌ها و کارهای مشترک را ببینید.' : 'یک گروه برای پروژه یا تیم بسازید، کد دعوت را برای هم‌تیمی‌ها بفرستید و گفتگو، کارها و حضور آنلاین را در یک‌جا داشته باشید.'}</p>
        ${!state.netGroups.length ? `<div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center">
          <button type="button" class="btn btn-primary" data-net="create">${icon('plus', 17)} ساخت گروه جدید</button>
          <button type="button" class="btn btn-outline" data-net="join">${icon('log-in', 17)} عضویت با کد دعوت</button></div>` : ''}
      </div>`;
    chat.querySelectorAll('[data-net="create"]').forEach(b => b.addEventListener('click', openCreateGroup));
    chat.querySelectorAll('[data-net="join"]').forEach(b => b.addEventListener('click', openJoinGroup));
    return;
  }

  if (chatLoading) {
    chat.innerHTML = `<div class="net-empty"><span class="spinner lg"></span><p>در حال باز کردن گفتگو…</p></div>`;
    return;
  }
  if (chatError) {
    chat.innerHTML = `<div class="net-empty"><div class="net-empty-art" style="background:var(--rose-soft);color:var(--rose)">${icon('triangle-alert', 34)}</div><h3>گفتگو باز نشد</h3><p>${esc(chatError)}</p><button type="button" class="btn btn-primary btn-sm" id="chatRetry">تلاش دوباره</button></div>`;
    chat.querySelector('#chatRetry').addEventListener('click', () => selectGroup(activeId));
    return;
  }
  if (!activeDetail) return;

  const g = activeDetail.group;
  const onlineSet = new Set(state.online[g.id] || activeDetail.members.filter(m => m.online).map(m => m.userId));
  const onlineCount = activeDetail.members.filter(m => onlineSet.has(m.userId)).length;
  chat.innerHTML = `
    <div class="chat-head">
      <button type="button" class="icon-btn net-mobile-back" data-act="back" aria-label="بازگشت">${icon('arrow-right', 20)}</button>
      ${groupAvatar(g)}
      <div class="chat-head-main">
        <strong>${esc(g.name)}</strong>
        <small><span class="dot" style="background:#2fbf71"></span> <span id="chatOnlineCount">${faDigits(onlineCount)}</span> نفر آنلاین • ${faDigits(activeDetail.members.length)} عضو</small>
      </div>
      <div class="chat-head-actions">
        <button type="button" class="code-chip" id="chatCode" title="کپی کد دعوت">${icon('copy', 13)} ${esc(g.code)}</button>
        <button type="button" class="icon-btn" data-act="tasks-modal" title="کارهای گروه" aria-label="کارهای گروه">${icon('list-checks', 19)}</button>
        <button type="button" class="icon-btn" data-act="settings" title="تنظیمات گروه" aria-label="تنظیمات گروه">${icon('settings', 19)}</button>
      </div>
    </div>
    <div class="chat-messages" id="chatMessages"></div>
    <div class="chat-composer">
      <textarea id="chatInput" rows="1" placeholder="پیام خود را بنویسید… (Enter برای ارسال)" maxlength="4000" aria-label="متن پیام"></textarea>
      <button type="button" class="chat-send" id="chatSend" aria-label="ارسال پیام" disabled>${icon('send-horizontal', 19)}</button>
    </div>`;

  chat.querySelector('[data-act="back"]').addEventListener('click', closeActive);
  chat.querySelector('[data-act="settings"]').addEventListener('click', openGroupSettings);
  chat.querySelector('[data-act="tasks-modal"]').addEventListener('click', openNetTasksModal);
  chat.querySelector('#chatCode').addEventListener('click', () => copyText(g.code, 'کد دعوت کپی شد؛ برای عضویت در گروه ارسالش کنید.'));

  const input = chat.querySelector('#chatInput');
  const sendBtn = chat.querySelector('#chatSend');
  const autoGrow = () => { input.style.height = '42px'; input.style.height = Math.min(130, Math.max(42, input.scrollHeight)) + 'px'; };
  input.addEventListener('input', () => { autoGrow(); sendBtn.disabled = !input.value.trim(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMessage(); }
  });
  sendBtn.addEventListener('click', sendMessage);
  paintMessages();
  setTimeout(scrollMessagesToBottom, 0);
}

function paintMessages(forceBottom = false) {
  const box = rootEl?.querySelector('#chatMessages');
  if (!box) return;
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 140;
  if (!messages.length) {
    box.innerHTML = `<div class="net-empty" style="flex:1"><div class="net-empty-art" style="width:74px;height:74px;border-radius:24px">${icon('message-circle', 32)}</div><h3 style="font-size:15px">شروع گفتگو</h3><p style="margin:0">اولین پیام را بفرستید؛ اعضای گروه پیام شما را همان لحظه می‌بینند.</p></div>`;
    return;
  }
  let lastDay = '';
  const html = [];
  const sorted = [...messages].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  for (const m of sorted) {
    const d = new Date(m.createdAt);
    const k = dayKey(d);
    if (k !== lastDay) {
      lastDay = k;
      html.push(`<div class="chat-day">${esc(formatJalali(d, { weekday: true }))}</div>`);
    }
    const own = m.userId === state.user.id;
    const member = currentMember(m.userId);
    const color = own ? (state.user.color || '#0f6b57') : (member?.color || '#7c5cbf');
    const editing = editingMsgId === m.id;
    const canDelete = own || isOwner();
    html.push(`
      <div class="msg ${own ? 'own' : 'other'}" data-msg="${esc(m.id)}">
        ${!own ? `<span class="msg-avatar" style="background:${esc(color)}">${esc(initials(m.senderName))}</span>` : ''}
        <div class="msg-body">
          ${!own ? `<div class="msg-sender">${esc(m.senderName)}</div>` : ''}
          <div class="bubble ${m.deleted ? 'deleted' : ''}">
            ${editing ? `
              <div class="msg-edit-box">
                <textarea data-edit-text maxlength="4000">${esc(m.text)}</textarea>
                <div class="msg-edit-actions">
                  <button type="button" data-edit-cancel>انصراف</button>
                  <button type="button" class="primary" data-edit-save>ذخیره</button>
                </div>
              </div>` : `
              <div class="bubble-text">${m.deleted ? 'این پیام حذف شد.' : esc(m.text)}</div>
              <div class="bubble-meta">${m.editedAt && !m.deleted ? 'ویرایش‌شده • ' : ''}${esc(faDigits(hhmm(d)))}</div>
              ${!m.deleted ? `<div class="msg-actions">
                ${own ? `<button type="button" data-msg-edit title="ویرایش" aria-label="ویرایش">${icon('pencil', 13)}</button>` : ''}
                ${canDelete ? `<button type="button" class="danger" data-msg-del title="حذف" aria-label="حذف">${icon('trash-2', 13)}</button>` : ''}
              </div>` : ''}`}
          </div>
        </div>
      </div>`);
  }
  box.innerHTML = html.join('');
  if (editingMsgId) {
    const ta = box.querySelector('[data-edit-text]');
    if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
  }
  if (forceBottom || nearBottom) scrollMessagesToBottom();
}

function scrollMessagesToBottom() {
  const box = rootEl?.querySelector('#chatMessages');
  if (box) box.scrollTop = box.scrollHeight;
}

function bindMessagesEvents() {
  // رویدادها به‌صورت delegation روی خود chatMessages در renderChat بسته می‌شوند
}

async function sendMessage() {
  const input = rootEl?.querySelector('#chatInput');
  const sendBtn = rootEl?.querySelector('#chatSend');
  if (!input || !sendBtn || !activeId) return;
  const text = input.value.trim();
  if (!text) return;
  sendBtn.disabled = true;
  try {
    const res = await api(`/api/net/groups/${activeId}/messages`, { method: 'POST', body: { text } });
    input.value = ''; input.style.height = '42px';
    if (!messages.some(m => m.id === res.message.id)) messages.push(res.message);
    const g = state.netGroups.find(x => x.id === activeId);
    if (g) g.lastMessage = { ...res.message };
    paintMessages(true);
    markGroupRead(activeId);
    renderGroups();
    input.focus();
  } catch (err) {
    toast(err.message || 'ارسال پیام ناموفق بود.', 'error');
    sendBtn.disabled = !input.value.trim();
  }
}

// delegation برای دکمه‌های پیام (ویرایش/حذف) — یک‌بار در render ثبت می‌شود
function onChatClick(e) {
  const chat = e.target.closest('#netChat');
  if (!chat) return;
  const editBtn = e.target.closest('[data-msg-edit]');
  const delBtn = e.target.closest('[data-msg-del]');
  const cancelBtn = e.target.closest('[data-edit-cancel]');
  const saveBtn = e.target.closest('[data-edit-save]');
  if (editBtn) {
    editingMsgId = editBtn.closest('[data-msg]').dataset.msg;
    paintMessages();
  } else if (cancelBtn) {
    editingMsgId = null; paintMessages();
  } else if (saveBtn) {
    const msgEl = saveBtn.closest('[data-msg]');
    const ta = msgEl.querySelector('[data-edit-text]');
    const text = ta.value.trim();
    if (!text) { toast('متن پیام نمی‌تواند خالی باشد.', 'warning'); return; }
    saveEditMessage(msgEl.dataset.msg, text);
  } else if (delBtn) {
    const id = delBtn.closest('[data-msg]').dataset.msg;
    deleteMessage(id);
  }
}

async function saveEditMessage(id, text) {
  try {
    const res = await api('/api/net/messages/' + id, { method: 'PATCH', body: { text } });
    const i = messages.findIndex(m => m.id === id);
    if (i >= 0) messages[i] = res.message;
    editingMsgId = null; paintMessages();
    toast('پیام ویرایش شد.', 'success');
  } catch (err) { toast(err.message || 'ویرایش ناموفق بود.', 'error'); }
}

async function deleteMessage(id) {
  const ok = await confirmDialog({ title: 'حذف این پیام؟', message: 'پیام برای همهٔ اعضای گروه به‌صورت «حذف‌شده» نمایش داده می‌شود.', confirmText: 'حذف پیام', danger: true, iconName: 'trash-2' });
  if (!ok) return;
  try {
    const res = await api('/api/net/messages/' + id, { method: 'DELETE' });
    const i = messages.findIndex(m => m.id === id);
    if (i >= 0) messages[i] = res.message;
    if (editingMsgId === id) editingMsgId = null;
    paintMessages();
  } catch (err) { toast(err.message || 'حذف ناموفق بود.', 'error'); }
}

/* ─────────────────────────  ستون کناری  ───────────────────────── */
function renderSide() {
  if (!rootEl) return;
  const side = rootEl.querySelector('#netSide');
  if (!side) return;
  if (!activeDetail) {
    side.innerHTML = `
      <div class="net-side-tabs"><button type="button" class="net-side-tab active">راهنما</button></div>
      <div class="net-side-body">
        <div class="detail-section" style="margin-top:0">
          <h4>${icon('sparkles', 15)} چه کارهایی می‌توانید بکنید؟</h4>
          <ul class="steps-list" style="margin-top:8px">
            <li><b>۱</b><span>گروه بسازید و کد دعوت را برای هم‌تیمی‌ها بفرستید.</span></li>
            <li><b>۲</b><span>در چت زنده گفتگو کنید؛ پیام‌ها همان لحظه می‌رسند.</span></li>
            <li><b>۳</b><span>کارهای مشترک تعریف کنید و مسئول انجام را مشخص کنید.</span></li>
            <li><b>۴</b><span>وضعیت آنلاین اعضا را ببینید و از همه باخبر باشید.</span></li>
          </ul>
        </div>
      </div>`;
    return;
  }
  const g = activeDetail.group;
  const onlineSet = new Set(state.online[g.id] || activeDetail.members.filter(m => m.online).map(m => m.userId));
  const tasks = activeDetail.tasks || [];
  const openTasks = tasks.filter(t => t.status !== 'done').length;
  side.innerHTML = `
    <div class="net-side-tabs">
      <button type="button" class="net-side-tab ${sideTab === 'tasks' ? 'active' : ''}" data-side="tasks">${icon('list-checks', 14)} کارها ${tasks.length ? `<span class="badge" style="height:17px;font-size:9px;padding:0 5px">${faDigits(openTasks)}</span>` : ''}</button>
      <button type="button" class="net-side-tab ${sideTab === 'members' ? 'active' : ''}" data-side="members">${icon('users', 14)} اعضا (${faDigits(activeDetail.members.length)})</button>
    </div>
    <div class="net-side-body" id="netSideBody"></div>`;
  side.querySelectorAll('[data-side]').forEach(b => b.addEventListener('click', () => { sideTab = b.dataset.side; renderSide(); }));
  const body = side.querySelector('#netSideBody');
  if (sideTab === 'tasks') {
    body.innerHTML = `
      <button type="button" class="btn btn-soft btn-sm" style="width:100%;margin-bottom:10px" id="ntAdd">${icon('plus', 15)} کار مشترک جدید</button>
      ${tasks.length ? `<div class="nt-list">${tasks.map(ntHtml).join('')}</div>` : emptyState({ iconName: 'list-checks', title: 'کار مشترکی ندارید', text: 'کارهای گروه را اینجا تعریف کنید تا همه اعضا ببینند.', action: `<button type="button" class="btn btn-soft btn-sm" id="ntAddEmpty">${icon('plus', 15)} افزودن کار</button>` })}`;
    body.querySelector('#ntAdd')?.addEventListener('click', () => openNetTaskModal());
    body.querySelector('#ntAddEmpty')?.addEventListener('click', () => openNetTaskModal());
    bindNetTaskActions(body, renderSide);
  } else {
    body.innerHTML = `
      <div class="code-box" style="margin-bottom:10px">
        <small>کد دعوت گروه</small>
        <div><strong style="direction:ltr;letter-spacing:.08em">${esc(g.code)}</strong><button type="button" class="icon-btn sm" id="sideCopyCode" aria-label="کپی">${icon('copy', 15)}</button></div>
      </div>
      <div>${activeDetail.members.map(m => `
        <div class="member-row">
          <span class="member-avatar"><span class="avatar" style="background:${esc(m.color || '#0f6b57')}">${esc(initials(m.displayName))}</span><span class="online-dot ${onlineSet.has(m.userId) ? 'on' : ''}"></span></span>
          <div class="member-main"><strong>${esc(m.displayName)}${m.userId === state.user.id ? ' <small style="font-weight:400;color:var(--muted)">(شما)</small>' : ''}</strong><small>${onlineSet.has(m.userId) ? 'آنلاین' : 'آفلاین'}</small></div>
          ${m.role === 'owner' ? `<span class="member-role">${icon('crown', 11)} سازنده</span>` : ''}
        </div>`).join('')}</div>
      <div class="field-hint" style="margin-top:10px;text-align:center">${icon('info', 13)} اعضا با کد دعوت می‌توانند به گروه بپیوندند.</div>`;
    body.querySelector('#sideCopyCode')?.addEventListener('click', () => copyText(g.code, 'کد دعوت کپی شد.'));
  }
}

function ntHtml(t) {
  const rel = t.deadline ? relativeDue(t.deadline, { done: t.status === 'done' }) : null;
  const canDel = t.ownerId === state.user.id || isOwner();
  return `<div class="nt-item ${t.status === 'done' ? 'done' : ''}" data-nt="${esc(t.id)}">
    <button type="button" class="nt-check" data-nt-toggle aria-label="تغییر وضعیت">${icon('check', 13)}</button>
    <div class="nt-main">
      <span class="nt-title">${esc(t.title)}</span>
      <div class="nt-meta">
        ${t.pinned ? `<span class="badge gold" style="height:18px;font-size:9px;padding:0 5px">${icon('pin', 10)} سنجاق</span>` : ''}
        ${t.urgent ? `<span class="badge rose" style="height:18px;font-size:9px;padding:0 5px">${icon('zap', 10)} فوری</span>` : ''}
        ${t.assigneeName ? `<span>${icon('user-round', 11)} ${esc(t.assigneeName)}</span>` : ''}
        ${rel ? `<span class="due ${rel.tone}" style="font-size:10px">${icon('clock', 11)} ${esc(rel.text)}</span>` : ''}
      </div>
    </div>
    ${canDel ? `<button type="button" class="icon-btn sm danger" data-nt-del aria-label="حذف">${icon('trash-2', 13)}</button>` : ''}
  </div>`;
}

function bindNetTaskActions(container, onChange) {
  container.querySelectorAll('[data-nt]').forEach(el => {
    const id = el.dataset.nt;
    el.querySelector('[data-nt-toggle]')?.addEventListener('click', async () => {
      const t = (activeDetail?.tasks || []).find(x => x.id === id); if (!t) return;
      try {
        const res = await api('/api/net/tasks/' + id, { method: 'PATCH', body: { status: t.status === 'done' ? 'open' : 'done' } });
        replaceNetTask(res.task);
        if (onChange) onChange();
      } catch (err) { toast(err.message || 'تغییر وضعیت ناموفق بود.', 'error'); }
    });
    el.querySelector('[data-nt-del]')?.addEventListener('click', async () => {
      const t = (activeDetail?.tasks || []).find(x => x.id === id); if (!t) return;
      const ok = await confirmDialog({ title: 'حذف این کار گروهی؟', message: `«${esc(t.title)}» برای همهٔ اعضا حذف می‌شود.`, confirmText: 'حذف کار', danger: true, iconName: 'trash-2' });
      if (!ok) return;
      try {
        await api('/api/net/tasks/' + id, { method: 'DELETE' });
        if (activeDetail) activeDetail.tasks = activeDetail.tasks.filter(x => x.id !== id);
        if (onChange) onChange();
      } catch (err) { toast(err.message || 'حذف ناموفق بود.', 'error'); }
    });
  });
}

function replaceNetTask(task) {
  if (!activeDetail || !task) return;
  const i = activeDetail.tasks.findIndex(t => t.id === task.id);
  if (i >= 0) activeDetail.tasks[i] = task; else activeDetail.tasks.unshift(task);
}

/* ─────────────────────────  کار گروهی: مودال‌ها  ───────────────────────── */
function openNetTaskModal() {
  if (!activeDetail) return;
  const members = activeDetail.members;
  let deadline = null;
  const modal = openModal({
    title: 'کار مشترک جدید', subtitle: `در گروه «${activeDetail.group.name}»`,
    size: 'md',
    body: `
      <form id="ntForm" class="form-grid">
        <div class="field field-full">
          <label class="field-label" for="ntTitle">عنوان کار <span class="req">*</span></label>
          <input class="input" id="ntTitle" maxlength="300" placeholder="مثلاً: آماده‌سازی گزارش هفتگی">
        </div>
        <div class="field">
          <span class="field-label">${icon('calendar-clock', 15)} سررسید <small>(اختیاری)</small></span>
          <button type="button" class="input date-btn" id="ntDeadlineBtn"><span class="date-btn-ic">${icon('calendar', 17)}</span><span class="date-btn-text placeholder" id="ntDeadlineText">بدون سررسید</span>${icon('chevron-down', 16, 'date-btn-chev')}</button>
        </div>
        <div class="field">
          <label class="field-label" for="ntAssignee">${icon('user-round', 15)} مسئول انجام</label>
          <select class="input" id="ntAssignee"><option value="">بدون مسئول</option>${members.map(m => `<option value="${esc(m.userId)}">${esc(m.displayName)}${m.userId === state.user.id ? ' (شما)' : ''}</option>`).join('')}</select>
        </div>
        <div class="field field-full" style="flex-direction:row;gap:16px;flex-wrap:wrap">
          <label class="check-line"><input type="checkbox" id="ntUrgent"><span class="check-box">${icon('check', 13)}</span><span>${icon('zap', 15)} فوری</span></label>
          <label class="check-line"><input type="checkbox" id="ntPinned"><span class="check-box">${icon('check', 13)}</span><span>${icon('pin', 15)} سنجاق‌شده</span></label>
        </div>
      </form>`,
    footer: `<button type="button" class="btn btn-ghost" data-modal-close>انصراف</button>
      <button type="button" class="btn btn-primary" id="ntSave">${icon('check', 17)} افزودن کار</button>`
  });
  const $ = (s) => modal.wrap.querySelector(s);
  $('#ntDeadlineBtn').addEventListener('click', async () => {
    const picked = await pickDateTime({ value: deadline, withTime: true, title: 'سررسید کار گروهی' });
    if (picked === undefined) return;
    deadline = picked;
    $('#ntDeadlineText').textContent = deadline ? formatJalali(deadline, { weekday: true, time: true }) : 'بدون سررسید';
    $('#ntDeadlineText').classList.toggle('placeholder', !deadline);
  });
  $('#ntSave').addEventListener('click', async () => {
    const title = $('#ntTitle').value.trim();
    if (!title) { $('#ntTitle').classList.add('invalid'); $('#ntTitle').focus(); return; }
    const btn = $('#ntSave'); setLoading(btn, true);
    try {
      const res = await api(`/api/net/groups/${activeId}/tasks`, { method: 'POST', body: {
        title, deadline: deadline ? deadline.toISOString() : null,
        assigneeId: $('#ntAssignee').value || null, urgent: $('#ntUrgent').checked, pinned: $('#ntPinned').checked
      } });
      replaceNetTask(res.task);
      modal.close(); toast('کار گروهی اضافه شد.', 'success'); renderSide();
    } catch (err) { setLoading(btn, false); toast(err.message || 'افزودن کار ناموفق بود.', 'error'); }
  });
}

function openNetTasksModal() {
  if (!activeDetail) return;
  const modal = openModal({
    title: 'کارهای گروه', subtitle: `«${activeDetail.group.name}» — ${faDigits(activeDetail.tasks.length)} کار`,
    size: 'md',
    body: `<div id="ntmBody"></div>`,
    footer: `<button type="button" class="btn btn-ghost" data-modal-close>بستن</button><button type="button" class="btn btn-primary" id="ntmAdd">${icon('plus', 17)} کار جدید</button>`
  });
  const body = modal.wrap.querySelector('#ntmBody');
  const paintModal = () => {
    const tasks = activeDetail?.tasks || [];
    body.innerHTML = tasks.length ? `<div class="nt-list">${tasks.map(ntHtml).join('')}</div>` : emptyState({ iconName: 'list-checks', title: 'کار مشترکی ندارید', text: 'اولین کار گروه را تعریف کنید.' });
    bindNetTaskActions(body, () => { paintModal(); renderSide(); });
  };
  paintModal();
  modal.wrap.querySelector('#ntmAdd').addEventListener('click', () => { modal.close(); openNetTaskModal(); });
}

/* ─────────────────────────  ساخت / عضویت / تنظیمات گروه  ───────────────────────── */
function openCreateGroup() {
  let color = GROUP_COLORS[0], iconName = 'users';
  const modal = openModal({
    title: 'گروه جدید', subtitle: 'یک فضای مشترک برای گفتگو و کارهای تیمی بسازید',
    size: 'md',
    body: `
      <div class="form-grid" style="grid-template-columns:1fr">
        <div class="field">
          <label class="field-label" for="cgName">نام گروه <span class="req">*</span></label>
          <input class="input" id="cgName" maxlength="40" placeholder="مثلاً: تیم محصول">
        </div>
        <div class="field">
          <label class="field-label" for="cgCode">کد دعوت <small>(اختیاری — خالی بگذارید تا خودکار ساخته شود)</small></label>
          <input class="input" id="cgCode" maxlength="12" placeholder="مثلاً TEAM1405" style="direction:ltr;text-align:left;letter-spacing:.06em;font-weight:600" autocomplete="off">
          <div class="field-hint">۴ تا ۱۲ نویسهٔ انگلیسی یا عدد؛ فقط اعضای دارای این کد می‌توانند عضو شوند.</div>
        </div>
        <div class="field">
          <span class="field-label">رنگ گروه</span>
          <div class="color-swatches" id="cgColors">${GROUP_COLORS.map(c => `<button type="button" class="swatch ${c === color ? 'active' : ''}" data-color="${c}" style="background:${c}">${c === color ? icon('check', 13) : ''}</button>`).join('')}</div>
        </div>
        <div class="field">
          <span class="field-label">آیکون گروه</span>
          <div class="icon-picker" id="cgIcons">${AVAILABLE_ICONS.map(ic => `<button type="button" class="icon-pick ${ic === iconName ? 'active' : ''}" data-icon="${ic}" title="${ic}">${icon(ic, 19)}</button>`).join('')}</div>
        </div>
      </div>`,
    footer: `<button type="button" class="btn btn-ghost" data-modal-close>انصراف</button>
      <button type="button" class="btn btn-primary" id="cgSave">${icon('check', 17)} ساخت گروه</button>`
  });
  const $ = (s) => modal.wrap.querySelector(s);
  $('#cgColors').addEventListener('click', (e) => {
    const b = e.target.closest('[data-color]'); if (!b) return; color = b.dataset.color;
    modal.wrap.querySelectorAll('#cgColors .swatch').forEach(s => { s.classList.toggle('active', s === b); s.innerHTML = s === b ? icon('check', 13) : ''; });
  });
  $('#cgIcons').addEventListener('click', (e) => {
    const b = e.target.closest('[data-icon]'); if (!b) return; iconName = b.dataset.icon;
    modal.wrap.querySelectorAll('#cgIcons .icon-pick').forEach(s => s.classList.toggle('active', s === b));
  });
  $('#cgSave').addEventListener('click', async () => {
    const name = $('#cgName').value.trim();
    if (!name) { $('#cgName').classList.add('invalid'); $('#cgName').focus(); return; }
    const code = $('#cgCode').value.trim().toUpperCase();
    if (code && !/^[A-Z0-9]{4,12}$/.test(code)) { toast('کد دعوت باید ۴ تا ۱۲ نویسهٔ انگلیسی یا عدد باشد.', 'warning'); $('#cgCode').focus(); return; }
    const btn = $('#cgSave'); setLoading(btn, true, 'در حال ساخت…');
    try {
      const res = await api('/api/net/groups', { method: 'POST', body: { name, code: code || undefined, color, icon: iconName } });
      modal.close();
      await reloadNetGroups();
      toast(`گروه «${res.group.name}» ساخته شد. کد دعوت: ${res.group.code}`, 'success', { duration: 5000 });
      await selectGroup(res.group.id);
    } catch (err) { setLoading(btn, false); toast(err.message || 'ساخت گروه ناموفق بود.', 'error'); }
  });
}

function openJoinGroup() {
  const modal = openModal({
    title: 'عضویت در گروه', subtitle: 'کد دعوت گروه را وارد کنید',
    size: 'sm',
    body: `
      <div class="field">
        <label class="field-label" for="jgCode">کد دعوت</label>
        <input class="input input-lg" id="jgCode" maxlength="12" placeholder="مثلاً A1B2C3D4" style="direction:ltr;text-align:center;letter-spacing:.14em;font-weight:700;text-transform:uppercase" autocomplete="off" spellcheck="false">
        <div class="field-hint">کد دعوت را از سازنده یا یکی از اعضای گروه بگیرید.</div>
      </div>`,
    footer: `<button type="button" class="btn btn-ghost" data-modal-close>انصراف</button>
      <button type="button" class="btn btn-primary" id="jgJoin">${icon('log-in', 17)} عضویت</button>`
  });
  const $ = (s) => modal.wrap.querySelector(s);
  const input = $('#jgCode');
  const join = async () => {
    const code = input.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!code) { input.focus(); return; }
    const btn = $('#jgJoin'); setLoading(btn, true, 'در حال عضویت…');
    try {
      const res = await api('/api/net/groups/join', { method: 'POST', body: { code } });
      modal.close();
      await reloadNetGroups();
      toast(res.already ? 'شما از قبل عضو این گروه بودید.' : `به گروه «${res.group.name}» خوش آمدید!`, 'success');
      await selectGroup(res.group.id);
    } catch (err) { setLoading(btn, false); toast(err.message || 'عضویت ناموفق بود.', 'error'); input.focus(); }
  };
  $('#jgJoin').addEventListener('click', join);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); join(); } });
}

function openGroupSettings() {
  if (!activeDetail) return;
  const g = activeDetail.group;
  const owner = isOwner();
  let color = g.color, iconName = g.icon || 'users';
  const modal = openModal({
    title: 'تنظیمات گروه', subtitle: g.name, size: 'md',
    body: owner ? `
      <div class="form-grid" style="grid-template-columns:1fr">
        <div class="field">
          <label class="field-label" for="gsName">نام گروه</label>
          <input class="input" id="gsName" maxlength="40" value="${esc(g.name)}">
        </div>
        <div class="field">
          <span class="field-label">کد دعوت</span>
          <div class="recovery-box" style="margin:0">
            <span class="recovery-code">${esc(g.code)}</span>
            <button type="button" class="btn btn-soft btn-sm" id="gsCopy">${icon('copy', 15)} کپی</button>
          </div>
        </div>
        <div class="field">
          <span class="field-label">رنگ گروه</span>
          <div class="color-swatches" id="gsColors">${GROUP_COLORS.map(c => `<button type="button" class="swatch ${c === color ? 'active' : ''}" data-color="${c}" style="background:${c}">${c === color ? icon('check', 13) : ''}</button>`).join('')}</div>
        </div>
        <div class="field">
          <span class="field-label">آیکون گروه</span>
          <div class="icon-picker" id="gsIcons">${AVAILABLE_ICONS.map(ic => `<button type="button" class="icon-pick ${ic === iconName ? 'active' : ''}" data-icon="${ic}">${icon(ic, 19)}</button>`).join('')}</div>
        </div>
        <div class="detail-box" style="border-color:rgba(201,75,87,.3);background:var(--danger-soft)">
          <small style="color:var(--danger)">${icon('triangle-alert', 13)} منطقهٔ خطر</small>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:4px">
            <span style="font-size:12px;color:var(--ink-2)">حذف گروه، همهٔ پیام‌ها، کارها و عضویت‌ها را برای همیشه پاک می‌کند.</span>
            <button type="button" class="btn btn-danger btn-sm" id="gsDelete">${icon('trash-2', 15)} حذف گروه</button>
          </div>
        </div>
      </div>` : `
      <div class="detail-box" style="margin-bottom:10px">
        <small>گروه</small><strong>${esc(g.name)}</strong>
        <div class="field-hint" style="margin-top:4px">کد دعوت: <b style="direction:ltr;display:inline-block">${esc(g.code)}</b> • سازنده: ${esc(activeDetail.members.find(m => m.role === 'owner')?.displayName || '—')}</div>
      </div>
      <div class="detail-box" style="border-color:rgba(201,75,87,.3);background:var(--danger-soft)">
        <small style="color:var(--danger)">${icon('log-out', 13)} خروج از گروه</small>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:4px">
          <span style="font-size:12px;color:var(--ink-2)">با خروج، دیگر پیام‌ها و کارهای این گروه را نمی‌بینید. برای بازگشت دوباره به کد دعوت نیاز دارید.</span>
          <button type="button" class="btn btn-danger btn-sm" id="gsLeave">${icon('log-out', 15)} خروج از گروه</button>
        </div>
      </div>`,
    footer: owner
      ? `<button type="button" class="btn btn-ghost" data-modal-close>بستن</button><button type="button" class="btn btn-primary" id="gsSave">${icon('check', 17)} ذخیره تغییرات</button>`
      : `<button type="button" class="btn btn-ghost" data-modal-close>بستن</button>`
  });
  const $ = (s) => modal.wrap.querySelector(s);
  if (owner) {
    $('#gsCopy').addEventListener('click', () => copyText(g.code, 'کد دعوت کپی شد.'));
    $('#gsColors').addEventListener('click', (e) => {
      const b = e.target.closest('[data-color]'); if (!b) return; color = b.dataset.color;
      modal.wrap.querySelectorAll('#gsColors .swatch').forEach(s => { s.classList.toggle('active', s === b); s.innerHTML = s === b ? icon('check', 13) : ''; });
    });
    $('#gsIcons').addEventListener('click', (e) => {
      const b = e.target.closest('[data-icon]'); if (!b) return; iconName = b.dataset.icon;
      modal.wrap.querySelectorAll('#gsIcons .icon-pick').forEach(s => s.classList.toggle('active', s === b));
    });
    $('#gsSave').addEventListener('click', async () => {
      const name = $('#gsName').value.trim();
      if (!name) { $('#gsName').classList.add('invalid'); return; }
      const btn = $('#gsSave'); setLoading(btn, true);
      try {
        await api('/api/net/groups/' + g.id, { method: 'PATCH', body: { name, color, icon: iconName } });
        activeDetail.group.name = name; activeDetail.group.color = color; activeDetail.group.icon = iconName;
        await reloadNetGroups();
        modal.close(); toast('تنظیمات گروه ذخیره شد.', 'success'); renderGroups(); renderChat();
      } catch (err) { setLoading(btn, false); toast(err.message || 'ذخیره ناموفق بود.', 'error'); }
    });
    $('#gsDelete').addEventListener('click', async () => {
      const ok = await confirmDialog({ title: `حذف گروه «${esc(g.name)}»؟`, message: 'همهٔ پیام‌ها، کارها و عضویت‌های این گروه برای همهٔ اعضا حذف می‌شود. این عمل قابل بازگشت نیست.', confirmText: 'حذف کامل گروه', danger: true, iconName: 'trash-2' });
      if (!ok) return;
      try {
        await api('/api/net/groups/' + g.id, { method: 'DELETE' });
        modal.close(); toast('گروه حذف شد.', 'info');
        await reloadNetGroups(); closeActive();
      } catch (err) { toast(err.message || 'حذف ناموفق بود.', 'error'); }
    });
  } else {
    $('#gsLeave').addEventListener('click', async () => {
      const ok = await confirmDialog({ title: `خروج از «${esc(g.name)}»؟`, message: 'برای بازگشت دوباره به کد دعوت نیاز خواهید داشت.', confirmText: 'خروج از گروه', danger: true, iconName: 'log-out' });
      if (!ok) return;
      try {
        await api(`/api/net/groups/${g.id}/leave`, { method: 'POST', body: {} });
        modal.close(); toast('از گروه خارج شدید.', 'info');
        await reloadNetGroups(); closeActive();
      } catch (err) { toast(err.message || 'خروج ناموفق بود.', 'error'); }
    });
  }
}

async function copyText(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg || 'کپی شد.', 'success'); }
  catch (_) {
    try {
      const ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); toast(msg || 'کپی شد.', 'success');
    } catch (__) { toast('کپی خودکار ممکن نشد؛ متن را دستی کپی کنید.', 'warning'); }
  }
}

/* ─────────────────────────  رویدادهای زنده  ───────────────────────── */
function handlePresence(detail) {
  if (!detail || !detail.groupId) return;
  if (activeDetail && activeDetail.group.id === detail.groupId) {
    const set = new Set(detail.online || []);
    activeDetail.members.forEach(m => { m.online = set.has(m.userId); });
    const countEl = rootEl?.querySelector('#chatOnlineCount');
    if (countEl) countEl.textContent = faDigits(activeDetail.members.filter(m => set.has(m.userId)).length);
    if (sideTab === 'members') renderSide();
  }
}

function handleNetEvent(msg) {
  if (!msg || !rootEl) return;
  if (msg.groupId && msg.groupId !== activeId) {
    // رویداد گروه دیگر: فقط فهرست گروه‌ها به‌روز شود
    renderGroups();
    return;
  }
  switch (msg.type) {
    case 'message': {
      if (!msg.message) break;
      if (!messages.some(m => m.id === msg.message.id)) messages.push(msg.message);
      const g = state.netGroups.find(x => x.id === activeId);
      if (g) { g.lastMessage = { ...msg.message }; g.unread = 0; }
      paintMessages(msg.message.userId === state.user.id);
      markGroupRead(activeId);
      renderGroups();
      break;
    }
    case 'message_edit': {
      const i = messages.findIndex(m => m.id === msg.message.id);
      if (i >= 0) { messages[i] = msg.message; paintMessages(); }
      break;
    }
    case 'message_delete': {
      const i = messages.findIndex(m => m.id === msg.message.id);
      if (i >= 0) { messages[i] = msg.message; if (editingMsgId === msg.message.id) editingMsgId = null; paintMessages(); }
      break;
    }
    case 'net_task': {
      if (msg.action === 'delete') { if (activeDetail) activeDetail.tasks = activeDetail.tasks.filter(t => t.id !== msg.taskId); }
      else replaceNetTask(msg.task);
      renderSide();
      break;
    }
    case 'member_join': {
      if (activeDetail && msg.member && !activeDetail.members.some(m => m.userId === msg.member.userId)) {
        activeDetail.members.push({ ...msg.member, online: false });
      }
      renderGroups(); renderChat(); renderSide();
      break;
    }
    case 'member_leave': {
      if (msg.userId === state.user.id) { closeActive(); break; }
      if (activeDetail) activeDetail.members = activeDetail.members.filter(m => m.userId !== msg.userId);
      renderChat(); renderSide(); renderGroups();
      break;
    }
    case 'group_update': {
      if (activeDetail && msg.group) Object.assign(activeDetail.group, msg.group);
      renderGroups(); renderChat();
      break;
    }
    case 'group_deleted': {
      if (msg.groupId === activeId) {
        toast('این گروه حذف شد.', 'info');
        closeActive();
      }
      break;
    }
    default: break;
  }
}

// یک شنوندهٔ سراسری برای کلیک‌های داخل چت (ویرایش/حذف پیام)
document.addEventListener('click', onChatClick);
