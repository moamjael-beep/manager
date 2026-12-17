import { api, setToken, setRecovery, getRecovery, getToken } from './api.js';
import { addDays, toJalali, toGregorian, addJalaliMonths, jalaliMonthDays, dayKey } from './jalali.js';
import { uid } from './utils.js';

const listeners = new Map();
export function on(event, fn) {
  if (!listeners.has(event)) listeners.set(event, new Set());
  listeners.get(event).add(fn);
  return () => listeners.get(event)?.delete(fn);
}
export function emit(event, detail) {
  const set = listeners.get(event);
  if (set) for (const fn of [...set]) { try { fn(detail); } catch (err) { console.error(err); } }
}

const SETTINGS_KEY = 'yadavar_settings_v1';
const defaultSettings = { theme: 'light', sound: true, notifications: false, compact: false };
export function loadSettings() {
  try { return { ...defaultSettings, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') }; } catch (_) { return { ...defaultSettings }; }
}
export function saveSettings(patch) {
  const next = { ...state.settings, ...patch };
  state.settings = next;
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(next)); } catch (_) { /* ignore */ }
  emit('settings', next);
  return next;
}

export const state = {
  user: null,
  tasks: [],
  taskGroups: [],
  contacts: [],
  documents: [],
  netGroups: [],
  backups: [],
  meta: null,
  settings: loadSettings(),
  online: {},       // groupId -> [userIds]
  activeGroupId: null,
  ready: false
};

export const ACCOUNT_TYPES = [
  { key: 'asset', label: 'دارایی', normal: 'debit', color: '#0f6b57' },
  { key: 'liability', label: 'بدهی', normal: 'credit', color: '#d95d6a' },
  { key: 'equity', label: 'سرمایه', normal: 'credit', color: '#7c5cbf' },
  { key: 'income', label: 'درآمد', normal: 'credit', color: '#2f8f6b' },
  { key: 'expense', label: 'هزینه', normal: 'debit', color: '#e08a2e' }
];
export const ACCOUNTS = [
  { code: 'asset.cash', type: 'asset', group: 'دارایی‌های جاری', label: 'صندوق', normal: 'debit' },
  { code: 'asset.bank', type: 'asset', group: 'دارایی‌های جاری', label: 'بانک و حساب‌ها', normal: 'debit' },
  { code: 'asset.ar', type: 'asset', group: 'دارایی‌های جاری', label: 'حساب‌های دریافتنی', normal: 'debit' },
  { code: 'asset.inventory', type: 'asset', group: 'دارایی‌های جاری', label: 'موجودی کالا', normal: 'debit' },
  { code: 'asset.equipment', type: 'asset', group: 'دارایی‌های ثابت', label: 'املاک و تجهیزات', normal: 'debit' },
  { code: 'asset.other', type: 'asset', group: 'سایر دارایی‌ها', label: 'سایر دارایی‌ها', normal: 'debit' },
  { code: 'liability.ap', type: 'liability', group: 'بدهی‌های جاری', label: 'حساب‌های پرداختنی', normal: 'credit' },
  { code: 'liability.loan', type: 'liability', group: 'بدهی‌های بلندمدت', label: 'وام و تسهیلات', normal: 'credit' },
  { code: 'liability.other', type: 'liability', group: 'سایر بدهی‌ها', label: 'سایر بدهی‌ها', normal: 'credit' },
  { code: 'equity.capital', type: 'equity', group: 'سرمایه', label: 'سرمایه مالک', normal: 'credit' },
  { code: 'equity.drawings', type: 'equity', group: 'سرمایه', label: 'برداشت مالک', normal: 'debit' },
  { code: 'income.sales', type: 'income', group: 'درآمدها', label: 'فروش کالا و خدمات', normal: 'credit' },
  { code: 'income.service', type: 'income', group: 'درآمدها', label: 'درآمد پروژه و مشاوره', normal: 'credit' },
  { code: 'income.other', type: 'income', group: 'درآمدها', label: 'سایر درآمدها', normal: 'credit' },
  { code: 'expense.purchase', type: 'expense', group: 'هزینه‌های عملیاتی', label: 'خرید کالا و مواد', normal: 'debit' },
  { code: 'expense.rent', type: 'expense', group: 'هزینه‌های عملیاتی', label: 'اجاره', normal: 'debit' },
  { code: 'expense.salary', type: 'expense', group: 'هزینه‌های عملیاتی', label: 'حقوق و دستمزد', normal: 'debit' },
  { code: 'expense.marketing', type: 'expense', group: 'هزینه‌های عملیاتی', label: 'تبلیغات و بازاریابی', normal: 'debit' },
  { code: 'expense.utilities', type: 'expense', group: 'هزینه‌های عملیاتی', label: 'آب، برق، اینترنت', normal: 'debit' },
  { code: 'expense.transport', type: 'expense', group: 'هزینه‌های عملیاتی', label: 'حمل و نقل', normal: 'debit' },
  { code: 'expense.other', type: 'expense', group: 'سایر هزینه‌ها', label: 'سایر هزینه‌ها', normal: 'debit' }
];
export const ACCOUNT_MAP = Object.fromEntries(ACCOUNTS.map(a => [a.code, a]));
export const TYPE_MAP = Object.fromEntries(ACCOUNT_TYPES.map(t => [t.key, t]));

export const COLORS = ['#0f6b57', '#2f8f6b', '#3f7cac', '#7c5cbf', '#d95d6a', '#e08a2e', '#c9a227', '#5b6b73'];
export const GROUP_ICONS = ['folder', 'briefcase', 'user-round', 'wallet', 'heart', 'book-open', 'lightbulb', 'star', 'coffee', 'layers', 'gift', 'users'];

/* ───────────── احراز هویت ───────────── */
export async function tryRestoreSession() {
  if (!getToken()) return false;
  try {
    const { user } = await api('/api/me');
    state.user = user;
    return true;
  } catch (_) {
    setToken('');
    return false;
  }
}
export async function registerAccount(name, color) {
  const res = await api('/api/auth/register', { method: 'POST', body: { name, color }, auth: false });
  setToken(res.token);
  setRecovery(res.recoveryCode);
  state.user = res.user;
  return res;
}
export async function recoverAccount(code) {
  const res = await api('/api/auth/recover', { method: 'POST', body: { code }, auth: false });
  setToken(res.token);
  setRecovery(res.recoveryCode);
  state.user = res.user;
  return res;
}
export async function logoutAccount() {
  try { await api('/api/auth/logout', { method: 'POST' }); } catch (_) { /* ignore */ }
  setToken('');
  setRecovery('');
  state.user = null;
  state.ready = false;
  state.tasks = []; state.taskGroups = []; state.contacts = []; state.documents = []; state.netGroups = [];
}
export async function regenerateRecovery() {
  const res = await api('/api/auth/recovery/regenerate', { method: 'POST' });
  setRecovery(res.recoveryCode);
  return res.recoveryCode;
}
export function recoveryCode() { return getRecovery(); }

/* ───────────── بارگذاری داده‌ها ───────────── */
export async function loadAll() {
  const [boot, net, backups] = await Promise.all([
    api('/api/bootstrap'),
    api('/api/net/groups').catch(() => ({ groups: [] })),
    api('/api/backups').catch(() => ({ backups: [] }))
  ]);
  state.user = boot.user;
  state.tasks = boot.tasks;
  state.taskGroups = boot.taskGroups;
  state.contacts = boot.contacts;
  state.documents = boot.documents;
  state.netGroups = net.groups;
  state.backups = backups.backups;
  state.ready = true;
  emit('data');
  return state;
}
export async function reloadNetGroups() {
  const net = await api('/api/net/groups');
  state.netGroups = net.groups;
  emit('net:groups');
  return net.groups;
}
export async function updateProfile(patch) {
  const res = await api('/api/me', { method: 'PATCH', body: patch });
  state.user = res.user;
  emit('user');
  return res.user;
}
export async function seedDemo() {
  const res = await api('/api/demo', { method: 'POST', body: {} });
  await loadAll();
  return res;
}

/* ───────────── کارها ───────────── */
export async function createTask(payload) {
  const { task } = await api('/api/tasks', { method: 'POST', body: payload });
  state.tasks.push(task);
  emit('tasks');
  return task;
}
export async function updateTask(id, patch) {
  const { task } = await api('/api/tasks/' + id, { method: 'PATCH', body: patch });
  const i = state.tasks.findIndex(t => t.id === id);
  if (i >= 0) state.tasks[i] = task; else state.tasks.push(task);
  emit('tasks');
  return task;
}
export async function deleteTask(id) {
  await api('/api/tasks/' + id, { method: 'DELETE' });
  state.tasks = state.tasks.filter(t => t.id !== id);
  emit('tasks');
}
export async function reorderTasks(ids) {
  const order = new Map(ids.map((id, i) => [id, i]));
  state.tasks.forEach(t => { if (order.has(t.id)) t.sortOrder = order.get(t.id); });
  await api('/api/tasks/reorder', { method: 'POST', body: { ids } });
  emit('tasks');
}

export function nextOccurrence(task) {
  if (!task.repeatRule || !task.deadline) return null;
  const d = new Date(task.deadline);
  if (Number.isNaN(d.getTime())) return null;
  let next;
  if (task.repeatRule === 'daily') next = addDays(d, 1);
  else if (task.repeatRule === 'weekly') next = addDays(d, 7);
  else if (task.repeatRule === 'monthly') {
    const j = toJalali(d);
    const nm = addJalaliMonths(j.jy, j.jm, 1);
    const day = Math.min(j.jd, jalaliMonthDays(nm.jy, nm.jm));
    const g = toGregorian(nm.jy, nm.jm, day);
    g.setHours(d.getHours(), d.getMinutes(), 0, 0);
    next = g;
  } else if (task.repeatRule === 'yearly') {
    const j = toJalali(d);
    const day = Math.min(j.jd, jalaliMonthDays(j.jy + 1, j.jm));
    const g = toGregorian(j.jy + 1, j.jm, day);
    g.setHours(d.getHours(), d.getMinutes(), 0, 0);
    next = g;
  } else return null;
  if (task.repeatEnd) {
    const end = new Date(task.repeatEnd + 'T23:59:59');
    if (next.getTime() > end.getTime()) return null;
  }
  return next;
}

/** تغییر وضعیت + ساخت خودکار تکرار بعدی */
export async function toggleTask(id) {
  const task = state.tasks.find(t => t.id === id);
  if (!task) return null;
  const nextStatus = task.status === 'done' ? 'open' : 'done';
  const updated = await updateTask(id, { status: nextStatus });
  let created = null;
  if (nextStatus === 'done' && task.repeatRule) {
    const next = nextOccurrence(task);
    if (next) {
      try {
        created = await createTask({
          title: task.title, notes: task.notes, deadline: next.toISOString(), priority: task.priority,
          status: 'open', pinned: 0, repeatRule: task.repeatRule, repeatEnd: task.repeatEnd,
          groupId: task.groupId, contactId: task.contactId, reminderMinutes: task.reminderMinutes
        });
      } catch (err) { console.warn('repeat create failed', err); }
    }
  }
  return { task: updated, created };
}

/* ───────────── گروه‌های کار ───────────── */
export async function createTaskGroup(payload) {
  const { group } = await api('/api/task-groups', { method: 'POST', body: payload });
  state.taskGroups.push(group);
  emit('tasks');
  return group;
}
export async function updateTaskGroup(id, patch) {
  const { group } = await api('/api/task-groups/' + id, { method: 'PATCH', body: patch });
  const i = state.taskGroups.findIndex(g => g.id === id);
  if (i >= 0) state.taskGroups[i] = group;
  emit('tasks');
  return group;
}
export async function deleteTaskGroup(id) {
  await api('/api/task-groups/' + id, { method: 'DELETE' });
  state.taskGroups = state.taskGroups.filter(g => g.id !== id);
  state.tasks.forEach(t => { if (t.groupId === id) t.groupId = null; });
  emit('tasks');
}

/* ───────────── اشخاص ───────────── */
export async function createContact(payload) {
  const { contact } = await api('/api/contacts', { method: 'POST', body: payload });
  state.contacts.push(contact);
  emit('contacts');
  return contact;
}
export async function updateContact(id, patch) {
  const { contact } = await api('/api/contacts/' + id, { method: 'PATCH', body: patch });
  const i = state.contacts.findIndex(c => c.id === id);
  if (i >= 0) state.contacts[i] = contact;
  emit('contacts');
  return contact;
}
export async function deleteContact(id) {
  await api('/api/contacts/' + id, { method: 'DELETE' });
  state.contacts = state.contacts.filter(c => c.id !== id);
  state.tasks.forEach(t => { if (t.contactId === id) t.contactId = null; });
  state.documents.forEach(d => { if (d.contactId === id) d.contactId = null; });
  emit('contacts');
}

/* ───────────── حسابداری ───────────── */
export async function createDocument(payload) {
  const { document: doc } = await api('/api/accounting/documents', { method: 'POST', body: payload });
  state.documents.unshift(doc);
  emit('documents');
  return doc;
}
export async function updateDocument(id, payload) {
  const { document: doc } = await api('/api/accounting/documents/' + id, { method: 'PUT', body: payload });
  const i = state.documents.findIndex(d => d.id === id);
  if (i >= 0) state.documents[i] = doc;
  emit('documents');
  return doc;
}
export async function deleteDocument(id) {
  await api('/api/accounting/documents/' + id, { method: 'DELETE' });
  state.documents = state.documents.filter(d => d.id !== id);
  emit('documents');
}

/* ───────────── پشتیبان ───────────── */
export async function loadBackups() {
  const { backups } = await api('/api/backups');
  state.backups = backups;
  emit('backups');
  return backups;
}
export async function createBackup(label) {
  const { backup } = await api('/api/backups', { method: 'POST', body: { label } });
  state.backups.unshift(backup);
  emit('backups');
  return backup;
}
export async function restoreBackup(id) {
  const res = await api('/api/backups/' + id + '/restore', { method: 'POST', body: {} });
  await loadAll();
  return res;
}
export async function deleteBackup(id) {
  await api('/api/backups/' + id, { method: 'DELETE' });
  state.backups = state.backups.filter(b => b.id !== id);
  emit('backups');
}
export async function importData(data) {
  const res = await api('/api/import', { method: 'POST', body: { data } });
  await loadAll();
  return res;
}
export async function wipeLocalData() {
  await api('/api/data', { method: 'DELETE' });
  state.tasks = []; state.taskGroups = []; state.contacts = []; state.documents = [];
  emit('data');
  return true;
}
export async function fetchExport() {
  return api('/api/export');
}

/* ───────────── شبکه ───────────── */
export async function fetchGroup(groupId) {
  return api('/api/net/groups/' + groupId);
}
export async function fetchMessages(groupId) {
  const { messages } = await api('/api/net/groups/' + groupId + '/messages');
  return messages;
}
export async function markGroupRead(groupId) {
  try { await api('/api/net/groups/' + groupId + '/read', { method: 'POST', body: {} }); } catch (_) { /* ignore */ }
  const g = state.netGroups.find(x => x.id === groupId);
  if (g && g.unread) { g.unread = 0; emit('net:groups'); }
}

/* ───────────── ابزار تاریخ ───────────── */
export function dayKeyOf(iso) { return iso ? dayKey(new Date(iso)) : null; }
export { uid };
