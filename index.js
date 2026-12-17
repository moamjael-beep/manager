'use strict';

const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const express = require('express');
const { db, tx, all, get, run, DATA_DIR } = require('./db');
const { ACCOUNT_TYPES, ACCOUNTS, ACCOUNT_MAP, TYPE_MAP, normalSide } = require('./accounts');
const { seedDemo } = require('./seed');

const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '127.0.0.1';
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

/* ─────────────────────────  تنظیمات و رمزها  ───────────────────────── */

function loadSecret() {
  if (process.env.APP_SECRET) return process.env.APP_SECRET;
  const file = path.join(DATA_DIR, '.secret');
  try {
    const s = fs.readFileSync(file, 'utf8').trim();
    if (s.length >= 32) return s;
  } catch (_) { /* ساخته می‌شود */ }
  const s = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(file, s, { mode: 0o600 });
  return s;
}
const SECRET = loadSecret();

const nowISO = () => new Date().toISOString();
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const hmac = (s) => crypto.createHmac('sha256', SECRET).update(s).digest('hex');
const uid = () => crypto.randomUUID();
const newToken = () => crypto.randomBytes(32).toString('base64url');

const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function makeRecoveryCode() {
  const bytes = crypto.randomBytes(16);
  let out = '';
  for (let i = 0; i < 16; i++) out += RECOVERY_ALPHABET[bytes[i] % RECOVERY_ALPHABET.length];
  return out.match(/.{1,4}/g).join('-');
}
function normalizeRecovery(code) {
  return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}
function recoveryHash(code) {
  return hmac('recovery:' + normalizeRecovery(code));
}
function safeEqualHex(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  try { return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b)); } catch (_) { return false; }
}

/* ─────────────────────────  محدودکننده نرخ  ───────────────────────── */

const buckets = new Map();
function rateLimit(name, max, windowMs) {
  return (req, res, next) => {
    const key = name + ':' + (req.ip || 'unknown');
    const now = Date.now();
    let b = buckets.get(key);
    if (!b || b.resetAt <= now) { b = { count: 0, resetAt: now + windowMs }; buckets.set(key, b); }
    b.count += 1;
    if (b.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((b.resetAt - now) / 1000)));
      return res.status(429).json({ error: 'RATE_LIMITED', message: 'تعداد درخواست‌ها زیاد است؛ کمی بعد دوباره تلاش کنید.' });
    }
    next();
  };
}
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
}, 60_000).unref();

/* ─────────────────────────  ابزارهای اعتبارسنجی  ───────────────────────── */

class ApiError extends Error {
  constructor(status, code, message) { super(message || code); this.status = status; this.code = code; }
}
const bad = (code, message) => new ApiError(400, code, message);

function str(v, { min = 0, max = 500, trim = true, fallback = '' } = {}) {
  if (v === undefined || v === null) v = fallback;
  if (typeof v !== 'string') v = String(v);
  if (trim) v = v.trim();
  if (v.length < min) throw bad('VALIDATION', 'طول متن کافی نیست.');
  if (v.length > max) throw bad('VALIDATION', 'طول متن بیش از حد مجاز است.');
  return v;
}
function optStr(v, opts) {
  if (v === undefined || v === null) return null;
  const s = str(v, opts);
  return s === '' ? null : s;
}
function bool(v) { return v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0; }
function num(v, { min = 0, max = 1e15, fallback = 0 } = {}) {
  if (v === undefined || v === null || v === '') return fallback;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw bad('VALIDATION', 'مقدار عددی نامعتبر است.');
  return n;
}
function isoOrNull(v) {
  if (v === undefined || v === null || v === '') return null;
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) throw bad('VALIDATION', 'تاریخ نامعتبر است.');
  return d.toISOString();
}
function dateOnlyOrNull(v) {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw bad('VALIDATION', 'قالب تاریخ نامعتبر است.');
  const d = new Date(s + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) throw bad('VALIDATION', 'تاریخ نامعتبر است.');
  return s;
}
function dateOnly(v) {
  const s = dateOnlyOrNull(v);
  if (!s) throw bad('VALIDATION', 'تاریخ الزامی است.');
  return s;
}
function iconSlug(v, fallback = 'folder') {
  const s = String(v || '').trim().toLowerCase();
  return /^[a-z0-9-]{1,30}$/.test(s) ? s : fallback;
}
function hexColor(v, fallback = '#0f6b57') {
  if (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) return v.toLowerCase();
  return fallback;
}
function strArray(v, { maxItems = 20, maxLen = 120 } = {}) {
  if (!Array.isArray(v)) return [];
  const out = [];
  for (const item of v.slice(0, maxItems)) {
    if (typeof item !== 'string' && typeof item !== 'number') continue;
    const s = String(item).trim().slice(0, maxLen);
    if (s) out.push(s);
  }
  return out;
}
function jsonParse(v, fallback) {
  try { return JSON.parse(v); } catch (_) { return fallback; }
}

/* ─────────────────────────  احراز هویت  ───────────────────────── */

const SESSION_DAYS = 30;
function createSession(userId) {
  const token = newToken();
  const created = new Date();
  const expires = new Date(created.getTime() + SESSION_DAYS * 86400_000);
  run('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?,?,?,?)',
    sha256(token), userId, created.toISOString(), expires.toISOString());
  return token;
}

function publicUser(row) {
  return { id: row.id, name: row.name, color: row.color, createdAt: row.created_at };
}

function authRequired(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return res.status(401).json({ error: 'AUTH_REQUIRED', message: 'برای ادامه وارد شوید.' });
  const row = get(
    `SELECT s.token_hash, s.expires_at, u.id, u.name, u.color, u.created_at, u.last_seen_at
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`, sha256(token));
  if (!row || row.expires_at <= nowISO()) {
    if (row) run('DELETE FROM sessions WHERE token_hash = ?', row.token_hash);
    return res.status(401).json({ error: 'SESSION_EXPIRED', message: 'نشست منقضی شده است؛ دوباره وارد شوید.' });
  }
  const now = Date.now();
  const lastSeen = row.last_seen_at ? new Date(row.last_seen_at).getTime() : 0;
  if (now - lastSeen > 60_000) run('UPDATE users SET last_seen_at = ? WHERE id = ?', nowISO(), row.id);
  // تمدید خودکار نشست فعال (۳۰ روز از آخرین استفاده) تا کاربر فعال هرگز ناگهان خارج نشود
  if (new Date(row.expires_at).getTime() - now < 7 * 86400_000) {
    run('UPDATE sessions SET expires_at = ? WHERE token_hash = ?', new Date(now + SESSION_DAYS * 86400_000).toISOString(), row.token_hash);
  }
  req.user = { id: row.id, name: row.name, color: row.color, createdAt: row.created_at };
  req.tokenHash = row.token_hash;
  next();
}

/* ─────────────────────────  تبدیل ردیف‌ها  ───────────────────────── */

const taskOut = (r) => ({
  id: r.id, groupId: r.group_id, title: r.title, notes: r.notes, deadline: r.deadline,
  priority: r.priority, status: r.status, pinned: !!r.pinned, repeatRule: r.repeat_rule,
  repeatEnd: r.repeat_end, contactId: r.contact_id, reminderMinutes: r.reminder_minutes,
  sortOrder: r.sort_order, createdAt: r.created_at, updatedAt: r.updated_at, completedAt: r.completed_at
});
const groupOut = (r) => ({ id: r.id, name: r.name, color: r.color, icon: r.icon, sortOrder: r.sort_order, createdAt: r.created_at });
const contactOut = (r) => ({
  id: r.id, company: r.company, name: r.name, position: r.position,
  types: jsonParse(r.types, []), keywords: jsonParse(r.keywords, []),
  startDate: r.start_date, birthDate: r.birth_date, commissionPercent: r.commission_percent,
  phones: jsonParse(r.phones, []), addresses: jsonParse(r.addresses, []),
  notes: jsonParse(r.notes, []), commissions: jsonParse(r.commissions, []),
  createdAt: r.created_at, updatedAt: r.updated_at
});
const messageOut = (r) => ({
  id: r.id, groupId: r.group_id, userId: r.user_id, senderName: r.sender_name,
  text: r.deleted ? '' : r.text, kind: r.kind, createdAt: r.created_at,
  editedAt: r.edited_at, deleted: !!r.deleted
});
const netTaskOut = (r) => ({
  id: r.id, groupId: r.group_id, title: r.title, notes: r.notes, deadline: r.deadline,
  ownerId: r.owner_id, ownerName: r.owner_name, assigneeId: r.assignee_id, assigneeName: r.assignee_name,
  status: r.status, urgent: !!r.urgent, pinned: !!r.pinned, createdAt: r.created_at, completedAt: r.completed_at
});

/* ─────────────────────────  کارها  ───────────────────────── */

const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
const REPEATS = ['', 'daily', 'weekly', 'monthly', 'yearly'];

function ownedGroup(userId, groupId) {
  if (!groupId) return null;
  const g = get('SELECT id FROM task_groups WHERE id = ? AND user_id = ?', groupId, userId);
  if (!g) throw bad('GROUP_NOT_FOUND', 'گروه انتخاب‌شده یافت نشد.');
  return g.id;
}
function ownedContact(userId, contactId) {
  if (!contactId) return null;
  const c = get('SELECT id FROM contacts WHERE id = ? AND user_id = ?', contactId, userId);
  if (!c) throw bad('CONTACT_NOT_FOUND', 'شخص انتخاب‌شده یافت نشد.');
  return c.id;
}

function sanitizeTask(body, userId, existing = null) {
  const pick = (key, fallback) => (body[key] === undefined ? fallback : body[key]);
  const title = str(pick('title', existing ? existing.title : ''), { min: 1, max: 300 });
  const notes = str(pick('notes', existing ? existing.notes : ''), { max: 5000, fallback: '' });
  const deadline = pick('deadline', existing ? existing.deadline : null) === null
    ? null : isoOrNull(pick('deadline', existing ? existing.deadline : null));
  const priority = pick('priority', existing ? existing.priority : 'normal');
  if (!PRIORITIES.includes(priority)) throw bad('VALIDATION', 'اولویت نامعتبر است.');
  let status = pick('status', existing ? existing.status : 'open');
  if (!['open', 'done'].includes(status)) throw bad('VALIDATION', 'وضعیت نامعتبر است.');
  const pinned = bool(pick('pinned', existing ? existing.pinned : 0));
  const repeatRule = pick('repeatRule', existing ? existing.repeat_rule : '');
  if (!REPEATS.includes(repeatRule)) throw bad('VALIDATION', 'قانون تکرار نامعتبر است.');
  const repeatEnd = dateOnlyOrNull(pick('repeatEnd', existing ? existing.repeat_end : null));
  const groupId = ownedGroup(userId, pick('groupId', existing ? existing.group_id : null) || null);
  const contactId = ownedContact(userId, pick('contactId', existing ? existing.contact_id : null) || null);
  const reminderMinutes = Math.round(num(pick('reminderMinutes', existing ? existing.reminder_minutes : 30), { min: 0, max: 10080 }));
  return {
    title, notes, deadline, priority, status, pinned, repeatRule, repeatEnd, groupId, contactId, reminderMinutes
  };
}

/* ─────────────────────────  اشخاص  ───────────────────────── */

function sanitizeContact(body, existing = null) {
  const pick = (key, fallback) => (body[key] === undefined ? fallback : body[key]);
  const company = str(pick('company', existing ? existing.company : ''), { max: 160 });
  const name = str(pick('name', existing ? existing.name : ''), { max: 160 });
  if (!name && !company) throw bad('VALIDATION', 'نام شخص یا نام شرکت الزامی است.');
  const position = str(pick('position', existing ? existing.position : ''), { max: 120 });
  const types = strArray(pick('types', existing ? existing.types : []), { maxItems: 20, maxLen: 60 });
  const keywords = strArray(pick('keywords', existing ? existing.keywords : []), { maxItems: 30, maxLen: 60 });
  const startDate = dateOnlyOrNull(pick('startDate', existing ? existing.start_date : null));
  const birthDate = dateOnlyOrNull(pick('birthDate', existing ? existing.birth_date : null));
  const commissionPercent = num(pick('commissionPercent', existing ? existing.commission_percent : 0), { min: 0, max: 100 });
  const phones = strArray(pick('phones', existing ? existing.phones : []), { maxItems: 12, maxLen: 40 });
  const addresses = strArray(pick('addresses', existing ? existing.addresses : []), { maxItems: 12, maxLen: 400 });
  const notes = strArray(pick('notes', existing ? existing.notes : []), { maxItems: 30, maxLen: 600 });
  let commissions = pick('commissions', existing ? existing.commissions : []);
  if (!Array.isArray(commissions)) commissions = [];
  commissions = commissions.slice(0, 100).map(c => ({
    title: String(c && c.title || '').trim().slice(0, 120),
    amount: Math.max(0, Math.min(1e15, Number(c && c.amount) || 0)),
    date: c && c.date ? dateOnlyOrNull(c.date) : null,
    note: String(c && c.note || '').trim().slice(0, 200)
  })).filter(c => c.title || c.amount);
  return {
    company, name: name || company, position, types, keywords, startDate, birthDate,
    commissionPercent, phones, addresses, notes, commissions
  };
}

/* ─────────────────────────  حسابداری  ───────────────────────── */

function sanitizeDocument(body, userId) {
  const date = dateOnly(body.date);
  const description = str(body.description, { max: 600 });
  const contactId = ownedContact(userId, body.contactId || null);
  if (!Array.isArray(body.entries) || body.entries.length < 2) throw bad('VALIDATION', 'سند باید حداقل دو ردیف داشته باشد.');
  if (body.entries.length > 60) throw bad('VALIDATION', 'تعداد ردیف‌های سند بیش از حد مجاز است.');
  let debit = 0, credit = 0, debitCount = 0, creditCount = 0;
  const entries = body.entries.map((e) => {
    const account = String(e && e.account || '');
    if (!ACCOUNT_MAP[account]) throw bad('VALIDATION', 'حساب انتخاب‌شده نامعتبر است.');
    const side = e && e.side;
    if (!['debit', 'credit'].includes(side)) throw bad('VALIDATION', 'طرف حساب (بدهکار/بستانکار) نامعتبر است.');
    const amount = Math.round(num(e.amount, { min: 0, max: 1e15 }) * 100) / 100;
    if (!(amount > 0)) throw bad('VALIDATION', 'مبلغ هر ردیف باید بیشتر از صفر باشد.');
    const d = str(e.description || '', { max: 300 });
    if (side === 'debit') { debit += amount; debitCount++; } else { credit += amount; creditCount++; }
    return { account, side, amount, description: d };
  });
  if (debitCount === 0 || creditCount === 0) throw bad('UNBALANCED', 'سند باید هم ردیف بدهکار و هم ردیف بستانکار داشته باشد.');
  if (Math.abs(debit - credit) > 0.009) throw bad('UNBALANCED', 'جمع بدهکار و بستانکار برابر نیست.');
  return { date, description, contactId, entries };
}

function getDocumentFull(userId, docId) {
  const d = get('SELECT * FROM documents WHERE id = ? AND user_id = ?', docId, userId);
  if (!d) return null;
  const entries = all('SELECT * FROM entries WHERE doc_id = ? AND user_id = ? ORDER BY rowid', docId, userId);
  return {
    id: d.id, number: d.number, date: d.date, description: d.description, contactId: d.contact_id,
    createdAt: d.created_at, updatedAt: d.updated_at,
    entries: entries.map(e => ({ id: e.id, account: e.account, side: e.side, amount: e.amount, description: e.description }))
  };
}
function listDocuments(userId) {
  const docs = all('SELECT * FROM documents WHERE user_id = ? ORDER BY date DESC, number DESC', userId);
  if (!docs.length) return [];
  const entries = all('SELECT * FROM entries WHERE user_id = ? ORDER BY rowid', userId);
  const byDoc = new Map();
  for (const e of entries) {
    if (!byDoc.has(e.doc_id)) byDoc.set(e.doc_id, []);
    byDoc.get(e.doc_id).push({ id: e.id, account: e.account, side: e.side, amount: e.amount, description: e.description });
  }
  return docs.map(d => ({
    id: d.id, number: d.number, date: d.date, description: d.description, contactId: d.contact_id,
    createdAt: d.created_at, updatedAt: d.updated_at, entries: byDoc.get(d.id) || []
  }));
}

/* ─────────────────────────  خروجی / بازیابی داده  ───────────────────────── */

function buildExport(userId) {
  const user = get('SELECT id, name, color, created_at FROM users WHERE id = ?', userId);
  return {
    app: 'yadavar', version: 2, exportedAt: nowISO(),
    user: user ? { name: user.name, color: user.color } : null,
    taskGroups: all('SELECT * FROM task_groups WHERE user_id = ? ORDER BY sort_order, created_at', userId).map(groupOut),
    tasks: all('SELECT * FROM tasks WHERE user_id = ? ORDER BY sort_order, created_at', userId).map(taskOut),
    contacts: all('SELECT * FROM contacts WHERE user_id = ? ORDER BY created_at', userId).map(contactOut),
    documents: listDocuments(userId)
  };
}

function restoreLocalData(userId, payload) {
  if (!payload || typeof payload !== 'object' || payload.app !== 'yadavar' || !Array.isArray(payload.tasks) || !Array.isArray(payload.contacts) || !Array.isArray(payload.documents)) {
    throw bad('INVALID_BACKUP', 'ساختار فایل پشتیبان معتبر نیست.');
  }
  if (payload.tasks.length > 5000 || payload.contacts.length > 5000 || payload.documents.length > 5000) {
    throw bad('INVALID_BACKUP', 'حجم داده‌های پشتیبان بیش از حد مجاز است.');
  }
  const counts = { taskGroups: 0, tasks: 0, contacts: 0, documents: 0 };
  tx(() => {
    run('DELETE FROM tasks WHERE user_id = ?', userId);
    run('DELETE FROM task_groups WHERE user_id = ?', userId);
    run('DELETE FROM contacts WHERE user_id = ?', userId);
    run('DELETE FROM documents WHERE user_id = ?', userId);

    const groupMap = new Map();
    (payload.taskGroups || []).slice(0, 200).forEach((g, i) => {
      if (!g || typeof g !== 'object') return;
      const newId = uid();
      if (g.id) groupMap.set(g.id, newId);
      run('INSERT INTO task_groups (id,user_id,name,color,icon,sort_order,created_at) VALUES (?,?,?,?,?,?,?)',
        newId, userId, str(g.name || 'گروه', { max: 40 }), hexColor(g.color), iconSlug(g.icon || 'folder'),
        Number.isFinite(Number(g.sortOrder)) ? Number(g.sortOrder) : i, nowISO());
      counts.taskGroups++;
    });

    const contactMap = new Map();
    for (const c of payload.contacts.slice(0, 5000)) {
      if (!c || typeof c !== 'object') continue;
      const s = sanitizeContact(c);
      const newId = uid();
      if (c.id) contactMap.set(c.id, newId);
      run(`INSERT INTO contacts (id,user_id,company,name,position,types,keywords,start_date,birth_date,commission_percent,phones,addresses,notes,commissions,created_at,updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        newId, userId, s.company, s.name, s.position, JSON.stringify(s.types), JSON.stringify(s.keywords),
        s.startDate, s.birthDate, s.commissionPercent, JSON.stringify(s.phones), JSON.stringify(s.addresses),
        JSON.stringify(s.notes), JSON.stringify(s.commissions), nowISO(), nowISO());
      counts.contacts++;
    }

    for (const t of payload.tasks.slice(0, 5000)) {
      if (!t || typeof t !== 'object' || !t.title) continue;
      const s = sanitizeTask({
        title: t.title, notes: t.notes || '', deadline: t.deadline || null, priority: t.priority,
        status: t.status, pinned: t.pinned, repeatRule: t.repeatRule || '', repeatEnd: t.repeatEnd || null,
        groupId: t.groupId && groupMap.has(t.groupId) ? groupMap.get(t.groupId) : null,
        contactId: t.contactId && contactMap.has(t.contactId) ? contactMap.get(t.contactId) : null,
        reminderMinutes: t.reminderMinutes
      }, userId);
      const created = isoOrNull(t.createdAt) || nowISO();
      const completed = s.status === 'done' ? (isoOrNull(t.completedAt) || nowISO()) : null;
      run(`INSERT INTO tasks (id,user_id,group_id,title,notes,deadline,priority,status,pinned,repeat_rule,repeat_end,contact_id,reminder_minutes,sort_order,created_at,updated_at,completed_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        uid(), userId, s.groupId, s.title, s.notes, s.deadline, s.priority, s.status, s.pinned, s.repeatRule,
        s.repeatEnd, s.contactId, s.reminderMinutes, Number.isFinite(Number(t.sortOrder)) ? Number(t.sortOrder) : counts.tasks,
        created, nowISO(), completed);
      counts.tasks++;
    }

    let docNumber = 1;
    for (const d of payload.documents.slice(0, 5000)) {
      if (!d || typeof d !== 'object') continue;
      let s;
      try {
        s = sanitizeDocument({
          date: d.date, description: d.description || 'سند بازیابی‌شده',
          contactId: d.contactId && contactMap.has(d.contactId) ? contactMap.get(d.contactId) : null,
          entries: d.entries
        }, userId);
      } catch (_) { continue; }
      const docId = uid();
      const created = isoOrNull(d.createdAt) || nowISO();
      run('INSERT INTO documents (id,user_id,number,date,description,contact_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)',
        docId, userId, docNumber++, s.date, s.description, s.contactId, created, nowISO());
      for (const e of s.entries) {
        run('INSERT INTO entries (id,doc_id,user_id,account,side,amount,description,created_at) VALUES (?,?,?,?,?,?,?,?)',
          uid(), docId, userId, e.account, e.side, e.amount, e.description, nowISO());
      }
      counts.documents++;
    }
  });
  return counts;
}

/* ─────────────────────────  شبکه: ابزارها  ───────────────────────── */

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function makeGroupCode(len = 8) {
  const bytes = crypto.randomBytes(len);
  let s = '';
  for (let i = 0; i < len; i++) s += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return s;
}
function normalizeGroupCode(code) {
  return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}
function uniqueGroupCode(preferred) {
  let code = normalizeGroupCode(preferred);
  if (code && (code.length < 4 || code.length > 12)) throw bad('VALIDATION', 'کد دعوت باید بین ۴ تا ۱۲ نویسه انگلیسی و عدد باشد.');
  if (code) {
    if (get('SELECT id FROM net_groups WHERE code = ?', code)) throw new ApiError(409, 'CODE_TAKEN', 'این کد دعوت قبلاً استفاده شده است.');
    return code;
  }
  for (let i = 0; i < 20; i++) {
    code = makeGroupCode(8);
    if (!get('SELECT id FROM net_groups WHERE code = ?', code)) return code;
  }
  throw new ApiError(500, 'CODE_GENERATION', 'تولید کد دعوت ناموفق بود.');
}
function membership(groupId, userId) {
  return get('SELECT * FROM net_members WHERE group_id = ? AND user_id = ?', groupId, userId);
}
function requireMember(groupId, userId) {
  const m = membership(groupId, userId);
  if (!m) throw new ApiError(403, 'NOT_MEMBER', 'شما عضو این گروه نیستید.');
  return m;
}
function groupMemberIds(groupId) {
  return all('SELECT user_id FROM net_members WHERE group_id = ?', groupId).map(r => r.user_id);
}

/* ─────────────────────────  SSE  ───────────────────────── */

const streams = new Map(); // userId -> Set<res>
const sseHeartbeat = setInterval(() => {
  for (const set of streams.values()) {
    for (const res of set) {
      try { res.write(': ping\n\n'); } catch (_) { /* بسته می‌شود */ }
    }
  }
}, 20_000);
sseHeartbeat.unref();

function sseSend(res, payload) {
  try { res.write('event: net\ndata: ' + JSON.stringify(payload) + '\n\n'); } catch (_) { /* ignore */ }
}
function sseToUser(userId, payload) {
  const set = streams.get(userId);
  if (!set) return;
  for (const res of set) sseSend(res, payload);
}
function sseToGroup(groupId, payload, excludeUserId = null) {
  for (const userId of groupMemberIds(groupId)) {
    if (userId !== excludeUserId) sseToUser(userId, payload);
  }
}
function onlineIdsForGroup(groupId) {
  const ids = [];
  for (const userId of groupMemberIds(groupId)) {
    const set = streams.get(userId);
    if (set && set.size > 0) ids.push(userId);
  }
  return ids;
}
function broadcastPresence(groupId) {
  sseToGroup(groupId, { type: 'presence', groupId, online: onlineIdsForGroup(groupId) });
}
function sseBroadcastAllGroups(userId) {
  const groups = all('SELECT group_id FROM net_members WHERE user_id = ?', userId);
  for (const g of groups) broadcastPresence(g.group_id);
}

/* ─────────────────────────  اپلیکیشن  ───────────────────────── */

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', false);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; media-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
  next();
});
app.use(express.json({ limit: '8mb' }));

/* ---------- سلامت ---------- */
app.get('/api/health', (req, res) => res.json({ ok: true, name: 'yadavar', time: nowISO() }));

/* ---------- متادیتای مشترک ---------- */
app.get('/api/meta', (req, res) => {
  res.json({ accountTypes: ACCOUNT_TYPES, accounts: ACCOUNTS });
});

/* ---------- احراز هویت ---------- */
app.post('/api/auth/register', rateLimit('register', 30, 60_000), (req, res) => {
  const name = str(req.body && req.body.name, { min: 1, max: 40, fallback: 'کاربر' });
  const color = hexColor(req.body && req.body.color, '#0f6b57');
  const id = uid();
  const recoveryCode = makeRecoveryCode();
  const now = nowISO();
  run('INSERT INTO users (id,name,color,recovery_hash,recovery_rotated_at,created_at,last_seen_at) VALUES (?,?,?,?,?,?,?)',
    id, name, color, recoveryHash(recoveryCode), now, now, now);
  const token = createSession(id);
  res.status(201).json({
    token, recoveryCode,
    user: { id, name, color, createdAt: now }
  });
});

app.post('/api/auth/recover', rateLimit('recover', 8, 10 * 60_000), (req, res) => {
  const code = normalizeRecovery(req.body && req.body.code);
  if (code.length !== 16) return res.status(401).json({ error: 'INVALID_CODE', message: 'کد بازیابی نامعتبر است.' });
  const hash = recoveryHash(code);
  // جست‌وجوی مستقیم با هش (ایندکس‌پذیر) — هر کاربر کد بازیابی یکتا دارد
  const found = get('SELECT * FROM users WHERE recovery_hash = ?', hash);
  if (!found || !safeEqualHex(found.recovery_hash, hash)) {
    return res.status(401).json({ error: 'INVALID_CODE', message: 'کد بازیابی نامعتبر است.' });
  }
  const newCode = makeRecoveryCode();
  const token = createSession(found.id);
  run('UPDATE users SET recovery_hash = ?, recovery_rotated_at = ? WHERE id = ?', recoveryHash(newCode), nowISO(), found.id);
  res.json({ token, recoveryCode: newCode, user: publicUser(found) });
});

// همهٔ مسیرهای بعدی /api نیازمند نشست معتبر هستند (به‌جز جریان SSE که توکن را در query می‌گیرد)
app.use('/api', (req, res, next) => {
  if (req.path === '/net/stream') return next();
  return authRequired(req, res, next);
});

app.get('/api/me', (req, res) => res.json({ user: req.user }));

app.patch('/api/me', (req, res) => {
  const name = str(req.body && req.body.name, { min: 1, max: 40, fallback: req.user.name });
  const color = hexColor(req.body && req.body.color, req.user.color);
  run('UPDATE users SET name = ?, color = ? WHERE id = ?', name, color, req.user.id);
  run('UPDATE net_members SET display_name = ? WHERE user_id = ?', name, req.user.id);
  res.json({ user: { ...req.user, name, color } });
});

app.post('/api/auth/recovery/regenerate', rateLimit('regen', 10, 10 * 60_000), (req, res) => {
  const code = makeRecoveryCode();
  run('UPDATE users SET recovery_hash = ?, recovery_rotated_at = ? WHERE id = ?', recoveryHash(code), nowISO(), req.user.id);
  res.json({ recoveryCode: code });
});

app.post('/api/auth/logout', (req, res) => {
  run('DELETE FROM sessions WHERE token_hash = ?', req.tokenHash);
  res.json({ ok: true });
});

/* ---------- بارگذاری یکجای داده‌ها ---------- */
app.get('/api/bootstrap', (req, res) => {
  const userId = req.user.id;
  const tasks = all('SELECT * FROM tasks WHERE user_id = ? ORDER BY sort_order, created_at', userId).map(taskOut);
  const taskGroups = all('SELECT * FROM task_groups WHERE user_id = ? ORDER BY sort_order, created_at', userId).map(groupOut);
  const contacts = all('SELECT * FROM contacts WHERE user_id = ? ORDER BY created_at', userId).map(contactOut);
  const documents = listDocuments(userId);
  res.json({ user: req.user, tasks, taskGroups, contacts, documents });
});

/* ---------- کارها ---------- */
app.get('/api/tasks', (req, res) => {
  res.json({ tasks: all('SELECT * FROM tasks WHERE user_id = ? ORDER BY sort_order, created_at', req.user.id).map(taskOut) });
});

app.post('/api/tasks', (req, res) => {
  const s = sanitizeTask(req.body || {}, req.user.id);
  const id = uid();
  const now = nowISO();
  const minOrder = get('SELECT MIN(sort_order) AS m FROM tasks WHERE user_id = ?', req.user.id);
  const order = (minOrder && minOrder.m !== null ? minOrder.m : 0) - 1;
  run(`INSERT INTO tasks (id,user_id,group_id,title,notes,deadline,priority,status,pinned,repeat_rule,repeat_end,contact_id,reminder_minutes,sort_order,created_at,updated_at,completed_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, req.user.id, s.groupId, s.title, s.notes, s.deadline, s.priority, s.status, s.pinned, s.repeatRule,
    s.repeatEnd, s.contactId, s.reminderMinutes, order, now, now, s.status === 'done' ? now : null);
  res.status(201).json({ task: taskOut(get('SELECT * FROM tasks WHERE id = ?', id)) });
});

app.patch('/api/tasks/:id', (req, res) => {
  const existing = get('SELECT * FROM tasks WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (!existing) return res.status(404).json({ error: 'NOT_FOUND', message: 'کار یافت نشد.' });
  const s = sanitizeTask(req.body || {}, req.user.id, existing);
  const now = nowISO();
  let completedAt = existing.completed_at;
  if (s.status === 'done' && existing.status !== 'done') completedAt = now;
  if (s.status === 'open') completedAt = null;
  run(`UPDATE tasks SET group_id=?, title=?, notes=?, deadline=?, priority=?, status=?, pinned=?, repeat_rule=?, repeat_end=?, contact_id=?, reminder_minutes=?, updated_at=?, completed_at=? WHERE id=? AND user_id=?`,
    s.groupId, s.title, s.notes, s.deadline, s.priority, s.status, s.pinned, s.repeatRule, s.repeatEnd, s.contactId,
    s.reminderMinutes, now, completedAt, existing.id, req.user.id);
  res.json({ task: taskOut(get('SELECT * FROM tasks WHERE id = ?', existing.id)) });
});

app.delete('/api/tasks/:id', (req, res) => {
  const r = run('DELETE FROM tasks WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (!r.changes) return res.status(404).json({ error: 'NOT_FOUND', message: 'کار یافت نشد.' });
  res.json({ ok: true });
});

app.post('/api/tasks/reorder', (req, res) => {
  const ids = Array.isArray(req.body && req.body.ids) ? req.body.ids.slice(0, 5000) : null;
  if (!ids) throw bad('VALIDATION', 'فهرست ترتیب نامعتبر است.');
  tx(() => {
    ids.forEach((id, i) => {
      if (typeof id === 'string') run('UPDATE tasks SET sort_order = ? WHERE id = ? AND user_id = ?', i, id, req.user.id);
    });
  });
  res.json({ ok: true });
});

/* ---------- گروه‌های کار ---------- */
app.get('/api/task-groups', (req, res) => {
  res.json({ groups: all('SELECT * FROM task_groups WHERE user_id = ? ORDER BY sort_order, created_at', req.user.id).map(groupOut) });
});
app.post('/api/task-groups', (req, res) => {
  const b = req.body || {};
  const id = uid();
  const max = get('SELECT MAX(sort_order) AS m FROM task_groups WHERE user_id = ?', req.user.id);
  run('INSERT INTO task_groups (id,user_id,name,color,icon,sort_order,created_at) VALUES (?,?,?,?,?,?,?)',
    id, req.user.id, str(b.name, { min: 1, max: 40 }), hexColor(b.color), iconSlug(b.icon || 'folder'),
    (max && max.m !== null ? max.m : 0) + 1, nowISO());
  res.status(201).json({ group: groupOut(get('SELECT * FROM task_groups WHERE id = ?', id)) });
});
app.patch('/api/task-groups/:id', (req, res) => {
  const g = get('SELECT * FROM task_groups WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (!g) return res.status(404).json({ error: 'NOT_FOUND', message: 'گروه یافت نشد.' });
  const b = req.body || {};
  run('UPDATE task_groups SET name = ?, color = ?, icon = ? WHERE id = ? AND user_id = ?',
    str(b.name === undefined ? g.name : b.name, { min: 1, max: 40 }),
    hexColor(b.color === undefined ? g.color : b.color),
    iconSlug(b.icon === undefined ? g.icon : b.icon), g.id, req.user.id);
  res.json({ group: groupOut(get('SELECT * FROM task_groups WHERE id = ?', g.id)) });
});
app.delete('/api/task-groups/:id', (req, res) => {
  const g = get('SELECT * FROM task_groups WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (!g) return res.status(404).json({ error: 'NOT_FOUND', message: 'گروه یافت نشد.' });
  tx(() => {
    run('UPDATE tasks SET group_id = NULL WHERE group_id = ? AND user_id = ?', g.id, req.user.id);
    run('DELETE FROM task_groups WHERE id = ? AND user_id = ?', g.id, req.user.id);
  });
  res.json({ ok: true });
});

/* ---------- اشخاص ---------- */
app.get('/api/contacts', (req, res) => {
  res.json({ contacts: all('SELECT * FROM contacts WHERE user_id = ? ORDER BY created_at', req.user.id).map(contactOut) });
});
app.post('/api/contacts', (req, res) => {
  const s = sanitizeContact(req.body || {});
  const id = uid(); const now = nowISO();
  run(`INSERT INTO contacts (id,user_id,company,name,position,types,keywords,start_date,birth_date,commission_percent,phones,addresses,notes,commissions,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, req.user.id, s.company, s.name, s.position, JSON.stringify(s.types), JSON.stringify(s.keywords),
    s.startDate, s.birthDate, s.commissionPercent, JSON.stringify(s.phones), JSON.stringify(s.addresses),
    JSON.stringify(s.notes), JSON.stringify(s.commissions), now, now);
  res.status(201).json({ contact: contactOut(get('SELECT * FROM contacts WHERE id = ?', id)) });
});
app.patch('/api/contacts/:id', (req, res) => {
  const existing = get('SELECT * FROM contacts WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (!existing) return res.status(404).json({ error: 'NOT_FOUND', message: 'شخص یافت نشد.' });
  const prev = contactOut(existing);
  const s = sanitizeContact(req.body || {}, {
    company: existing.company, name: existing.name, position: existing.position, types: prev.types,
    keywords: prev.keywords, start_date: existing.start_date, birth_date: existing.birth_date,
    commission_percent: existing.commission_percent, phones: prev.phones, addresses: prev.addresses,
    notes: prev.notes, commissions: prev.commissions
  });
  run(`UPDATE contacts SET company=?, name=?, position=?, types=?, keywords=?, start_date=?, birth_date=?, commission_percent=?, phones=?, addresses=?, notes=?, commissions=?, updated_at=? WHERE id=? AND user_id=?`,
    s.company, s.name, s.position, JSON.stringify(s.types), JSON.stringify(s.keywords), s.startDate, s.birthDate,
    s.commissionPercent, JSON.stringify(s.phones), JSON.stringify(s.addresses), JSON.stringify(s.notes),
    JSON.stringify(s.commissions), nowISO(), existing.id, req.user.id);
  res.json({ contact: contactOut(get('SELECT * FROM contacts WHERE id = ?', existing.id)) });
});
app.delete('/api/contacts/:id', (req, res) => {
  const existing = get('SELECT id FROM contacts WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (!existing) return res.status(404).json({ error: 'NOT_FOUND', message: 'شخص یافت نشد.' });
  tx(() => {
    run('UPDATE tasks SET contact_id = NULL WHERE contact_id = ? AND user_id = ?', existing.id, req.user.id);
    run('UPDATE documents SET contact_id = NULL WHERE contact_id = ? AND user_id = ?', existing.id, req.user.id);
    run('DELETE FROM contacts WHERE id = ? AND user_id = ?', existing.id, req.user.id);
  });
  res.json({ ok: true });
});

/* ---------- حسابداری ---------- */
app.get('/api/accounting', (req, res) => res.json({ documents: listDocuments(req.user.id) }));

app.post('/api/accounting/documents', (req, res) => {
  const s = sanitizeDocument(req.body || {}, req.user.id);
  const id = uid(); const now = nowISO();
  tx(() => {
    const max = get('SELECT MAX(number) AS m FROM documents WHERE user_id = ?', req.user.id);
    const number = (max && max.m ? max.m : 0) + 1;
    run('INSERT INTO documents (id,user_id,number,date,description,contact_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)',
      id, req.user.id, number, s.date, s.description, s.contactId, now, now);
    for (const e of s.entries) {
      run('INSERT INTO entries (id,doc_id,user_id,account,side,amount,description,created_at) VALUES (?,?,?,?,?,?,?,?)',
        uid(), id, req.user.id, e.account, e.side, e.amount, e.description, now);
    }
  });
  res.status(201).json({ document: getDocumentFull(req.user.id, id) });
});

app.put('/api/accounting/documents/:id', (req, res) => {
  const existing = get('SELECT * FROM documents WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (!existing) return res.status(404).json({ error: 'NOT_FOUND', message: 'سند یافت نشد.' });
  const s = sanitizeDocument(req.body || {}, req.user.id);
  const now = nowISO();
  tx(() => {
    run('UPDATE documents SET date=?, description=?, contact_id=?, updated_at=? WHERE id=? AND user_id=?',
      s.date, s.description, s.contactId, now, existing.id, req.user.id);
    run('DELETE FROM entries WHERE doc_id = ? AND user_id = ?', existing.id, req.user.id);
    for (const e of s.entries) {
      run('INSERT INTO entries (id,doc_id,user_id,account,side,amount,description,created_at) VALUES (?,?,?,?,?,?,?,?)',
        uid(), existing.id, req.user.id, e.account, e.side, e.amount, e.description, now);
    }
  });
  res.json({ document: getDocumentFull(req.user.id, existing.id) });
});

app.delete('/api/accounting/documents/:id', (req, res) => {
  const r = run('DELETE FROM documents WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (!r.changes) return res.status(404).json({ error: 'NOT_FOUND', message: 'سند یافت نشد.' });
  res.json({ ok: true });
});

/* ---------- پاک‌سازی داده‌های محلی (کارها، اشخاص، اسناد) ---------- */
app.delete('/api/data', rateLimit('wipe', 6, 10 * 60_000), (req, res) => {
  tx(() => {
    run('DELETE FROM tasks WHERE user_id = ?', req.user.id);
    run('DELETE FROM task_groups WHERE user_id = ?', req.user.id);
    run('DELETE FROM contacts WHERE user_id = ?', req.user.id);
    run('DELETE FROM documents WHERE user_id = ?', req.user.id);
  });
  res.json({ ok: true });
});

/* ---------- پشتیبان و بازیابی ---------- */
app.get('/api/export', (req, res) => {
  res.setHeader('Content-Disposition', 'attachment; filename="yadavar-backup.json"');
  res.json(buildExport(req.user.id));
});

app.post('/api/import', rateLimit('import', 12, 10 * 60_000), (req, res) => {
  const counts = restoreLocalData(req.user.id, req.body && req.body.data);
  res.json({ ok: true, counts });
});

app.get('/api/backups', (req, res) => {
  const rows = all('SELECT id, label, size, created_at FROM backups WHERE user_id = ? ORDER BY created_at DESC', req.user.id);
  res.json({ backups: rows.map(r => ({ id: r.id, label: r.label, size: r.size, createdAt: r.created_at })) });
});
app.post('/api/backups', rateLimit('backup', 30, 10 * 60_000), (req, res) => {
  const label = str(req.body && req.body.label, { max: 80, fallback: '' }) || 'پشتیبان دستی';
  const payload = JSON.stringify(buildExport(req.user.id));
  if (payload.length > 4_500_000) return res.status(413).json({ error: 'TOO_LARGE', message: 'حجم داده‌ها برای پشتیبان ابری بیش از حد مجاز است؛ از خروجی فایل استفاده کنید.' });
  const id = uid();
  run('INSERT INTO backups (id,user_id,label,payload,size,created_at) VALUES (?,?,?,?,?,?)', id, req.user.id, label, payload, payload.length, nowISO());
  res.status(201).json({ backup: { id, label, size: payload.length, createdAt: nowISO() } });
});
app.post('/api/backups/:id/restore', (req, res) => {
  const row = get('SELECT * FROM backups WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (!row) return res.status(404).json({ error: 'NOT_FOUND', message: 'پشتیبان یافت نشد.' });
  const counts = restoreLocalData(req.user.id, jsonParse(row.payload, null));
  res.json({ ok: true, counts });
});
app.delete('/api/backups/:id', (req, res) => {
  const r = run('DELETE FROM backups WHERE id = ? AND user_id = ?', req.params.id, req.user.id);
  if (!r.changes) return res.status(404).json({ error: 'NOT_FOUND', message: 'پشتیبان یافت نشد.' });
  res.json({ ok: true });
});

/* ---------- شبکه: گروه‌ها ---------- */
function netGroupSummary(group, userId) {
  const memberCount = get('SELECT COUNT(*) AS c FROM net_members WHERE group_id = ?', group.id).c;
  const last = get('SELECT * FROM net_messages WHERE group_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1', group.id);
  const read = get('SELECT last_read_at FROM net_reads WHERE group_id = ? AND user_id = ?', group.id, userId);
  const since = read ? read.last_read_at : '1970-01-01T00:00:00.000Z';
  const unread = get('SELECT COUNT(*) AS c FROM net_messages WHERE group_id = ? AND user_id <> ? AND deleted = 0 AND created_at > ?', group.id, userId, since).c;
  const me = membership(group.id, userId);
  return {
    id: group.id, code: group.code, name: group.name, icon: group.icon, color: group.color,
    createdBy: group.created_by, createdAt: group.created_at, memberCount, role: me ? me.role : 'member',
    unread, lastMessage: last ? {
      id: last.id, userId: last.user_id, senderName: last.sender_name, text: last.deleted ? '' : last.text,
      kind: last.kind, createdAt: last.created_at, deleted: !!last.deleted
    } : null
  };
}

app.get('/api/net/groups', (req, res) => {
  const groups = all(
    `SELECT g.* FROM net_groups g JOIN net_members m ON m.group_id = g.id WHERE m.user_id = ? ORDER BY g.created_at DESC`,
    req.user.id);
  res.json({ groups: groups.map(g => netGroupSummary(g, req.user.id)) });
});

app.post('/api/net/groups', rateLimit('group-create', 20, 10 * 60_000), (req, res) => {
  const b = req.body || {};
  const name = str(b.name, { min: 1, max: 40 });
  const code = uniqueGroupCode(b.code || '');
  const icon = iconSlug(b.icon || 'users', 'users');
  const color = hexColor(b.color, '#0f6b57');
  const id = uid(); const now = nowISO();
  tx(() => {
    run('INSERT INTO net_groups (id,code,name,icon,color,created_by,created_at) VALUES (?,?,?,?,?,?,?)',
      id, code, name, icon, color, req.user.id, now);
    run('INSERT INTO net_members (group_id,user_id,display_name,role,joined_at) VALUES (?,?,?,?,?)',
      id, req.user.id, req.user.name, 'owner', now);
    run('INSERT INTO net_reads (group_id,user_id,last_read_at) VALUES (?,?,?)', id, req.user.id, now);
  });
  const group = get('SELECT * FROM net_groups WHERE id = ?', id);
  sseToUser(req.user.id, { type: 'groups' });
  res.status(201).json({ group: netGroupSummary(group, req.user.id) });
});

app.post('/api/net/groups/join', rateLimit('group-join', 40, 10 * 60_000), (req, res) => {
  const code = normalizeGroupCode(req.body && req.body.code);
  if (!code) return res.status(400).json({ error: 'VALIDATION', message: 'کد دعوت را وارد کنید.' });
  const group = get('SELECT * FROM net_groups WHERE code = ?', code);
  if (!group) return res.status(404).json({ error: 'NOT_FOUND', message: 'گروهی با این کد دعوت پیدا نشد.' });
  const existing = membership(group.id, req.user.id);
  if (!existing) {
    const now = nowISO();
    run('INSERT INTO net_members (group_id,user_id,display_name,role,joined_at) VALUES (?,?,?,?,?)',
      group.id, req.user.id, req.user.name, 'member', now);
    run('INSERT OR REPLACE INTO net_reads (group_id,user_id,last_read_at) VALUES (?,?,?)', group.id, req.user.id, now);
    sseToGroup(group.id, {
      type: 'member_join', groupId: group.id,
      member: { userId: req.user.id, displayName: req.user.name, color: req.user.color, role: 'member', joinedAt: now }
    });
    broadcastPresence(group.id);
  }
  sseToUser(req.user.id, { type: 'groups' });
  res.json({ group: netGroupSummary(group, req.user.id), already: !!existing });
});

app.get('/api/net/groups/:id', (req, res) => {
  const me = requireMember(req.params.id, req.user.id);
  const group = get('SELECT * FROM net_groups WHERE id = ?', req.params.id);
  if (!group) return res.status(404).json({ error: 'NOT_FOUND', message: 'گروه یافت نشد.' });
  const members = all(
    `SELECT m.user_id, m.display_name, m.role, m.joined_at, u.color
       FROM net_members m JOIN users u ON u.id = m.user_id WHERE m.group_id = ? ORDER BY m.joined_at`, group.id
  ).map(m => ({
    userId: m.user_id, displayName: m.display_name, role: m.role, joinedAt: m.joined_at, color: m.color,
    online: !!(streams.get(m.user_id) && streams.get(m.user_id).size > 0)
  }));
  const tasks = all('SELECT * FROM net_tasks WHERE group_id = ? ORDER BY pinned DESC, created_at DESC', group.id).map(netTaskOut);
  res.json({
    group: { id: group.id, code: group.code, name: group.name, icon: group.icon, color: group.color, createdBy: group.created_by, createdAt: group.created_at, role: me.role },
    members, tasks, online: onlineIdsForGroup(group.id)
  });
});

app.patch('/api/net/groups/:id', (req, res) => {
  const group = get('SELECT * FROM net_groups WHERE id = ?', req.params.id);
  if (!group) return res.status(404).json({ error: 'NOT_FOUND', message: 'گروه یافت نشد.' });
  requireMember(group.id, req.user.id);
  if (group.created_by !== req.user.id) return res.status(403).json({ error: 'FORBIDDEN', message: 'فقط سازنده گروه می‌تواند مشخصات را تغییر دهد.' });
  const b = req.body || {};
  const name = str(b.name === undefined ? group.name : b.name, { min: 1, max: 40 });
  const icon = iconSlug(b.icon === undefined ? group.icon : b.icon, 'users');
  const color = hexColor(b.color === undefined ? group.color : b.color, group.color);
  run('UPDATE net_groups SET name=?, icon=?, color=? WHERE id=?', name, icon, color, group.id);
  sseToGroup(group.id, { type: 'group_update', groupId: group.id, group: { name, icon, color } });
  sseToGroup(group.id, { type: 'groups' });
  res.json({ group: netGroupSummary(get('SELECT * FROM net_groups WHERE id = ?', group.id), req.user.id) });
});

app.delete('/api/net/groups/:id', (req, res) => {
  const group = get('SELECT * FROM net_groups WHERE id = ?', req.params.id);
  if (!group) return res.status(404).json({ error: 'NOT_FOUND', message: 'گروه یافت نشد.' });
  requireMember(group.id, req.user.id);
  if (group.created_by !== req.user.id) return res.status(403).json({ error: 'FORBIDDEN', message: 'فقط سازنده گروه می‌تواند گروه را حذف کند.' });
  const ids = groupMemberIds(group.id);
  run('DELETE FROM net_groups WHERE id = ?', group.id);
  for (const id of ids) sseToUser(id, { type: 'group_deleted', groupId: group.id });
  res.json({ ok: true });
});

app.post('/api/net/groups/:id/leave', (req, res) => {
  const group = get('SELECT * FROM net_groups WHERE id = ?', req.params.id);
  if (!group) return res.status(404).json({ error: 'NOT_FOUND', message: 'گروه یافت نشد.' });
  requireMember(group.id, req.user.id);
  if (group.created_by === req.user.id) {
    return res.status(400).json({ error: 'CREATOR_CANNOT_LEAVE', message: 'سازنده گروه نمی‌تواند خارج شود؛ می‌توانید گروه را حذف کنید.' });
  }
  run('DELETE FROM net_members WHERE group_id = ? AND user_id = ?', group.id, req.user.id);
  run('DELETE FROM net_reads WHERE group_id = ? AND user_id = ?', group.id, req.user.id);
  sseToGroup(group.id, { type: 'member_leave', groupId: group.id, userId: req.user.id });
  sseToUser(req.user.id, { type: 'group_deleted', groupId: group.id });
  broadcastPresence(group.id);
  res.json({ ok: true });
});

app.post('/api/net/groups/:id/read', (req, res) => {
  requireMember(req.params.id, req.user.id);
  run('INSERT INTO net_reads (group_id,user_id,last_read_at) VALUES (?,?,?) ON CONFLICT(group_id,user_id) DO UPDATE SET last_read_at = excluded.last_read_at',
    req.params.id, req.user.id, nowISO());
  res.json({ ok: true });
});

/* ---------- شبکه: پیام‌ها ---------- */
app.get('/api/net/groups/:id/messages', (req, res) => {
  requireMember(req.params.id, req.user.id);
  const limit = Math.min(300, Math.max(1, Number(req.query.limit) || 200));
  const rows = all(
    `SELECT * FROM (SELECT rowid AS rid, * FROM net_messages WHERE group_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?) ORDER BY created_at ASC, rid ASC`,
    req.params.id, limit);
  res.json({ messages: rows.map(messageOut) });
});

app.post('/api/net/groups/:id/messages', rateLimit('msg', 180, 60_000), (req, res) => {
  const me = requireMember(req.params.id, req.user.id);
  const text = str(req.body && req.body.text, { min: 1, max: 4000 });
  const id = uid(); const now = nowISO();
  run('INSERT INTO net_messages (id,group_id,user_id,sender_name,text,kind,created_at) VALUES (?,?,?,?,?,?,?)',
    id, req.params.id, req.user.id, me.display_name, text, 'text', now);
  run('INSERT INTO net_reads (group_id,user_id,last_read_at) VALUES (?,?,?) ON CONFLICT(group_id,user_id) DO UPDATE SET last_read_at = excluded.last_read_at',
    req.params.id, req.user.id, now);
  const msg = messageOut(get('SELECT * FROM net_messages WHERE id = ?', id));
  sseToGroup(req.params.id, { type: 'message', groupId: req.params.id, message: msg });
  res.status(201).json({ message: msg });
});

app.patch('/api/net/messages/:id', (req, res) => {
  const msg = get('SELECT * FROM net_messages WHERE id = ?', req.params.id);
  if (!msg || msg.deleted) return res.status(404).json({ error: 'NOT_FOUND', message: 'پیام یافت نشد.' });
  requireMember(msg.group_id, req.user.id);
  if (msg.user_id !== req.user.id) return res.status(403).json({ error: 'FORBIDDEN', message: 'فقط فرستنده می‌تواند پیام را ویرایش کند.' });
  const text = str(req.body && req.body.text, { min: 1, max: 4000 });
  const now = nowISO();
  run('UPDATE net_messages SET text = ?, edited_at = ? WHERE id = ?', text, now, msg.id);
  const out = messageOut(get('SELECT * FROM net_messages WHERE id = ?', msg.id));
  sseToGroup(msg.group_id, { type: 'message_edit', groupId: msg.group_id, message: out });
  res.json({ message: out });
});

app.delete('/api/net/messages/:id', (req, res) => {
  const msg = get('SELECT * FROM net_messages WHERE id = ?', req.params.id);
  if (!msg) return res.status(404).json({ error: 'NOT_FOUND', message: 'پیام یافت نشد.' });
  requireMember(msg.group_id, req.user.id);
  const group = get('SELECT created_by FROM net_groups WHERE id = ?', msg.group_id);
  const canDelete = msg.user_id === req.user.id || (group && group.created_by === req.user.id);
  if (!canDelete) return res.status(403).json({ error: 'FORBIDDEN', message: 'اجازه حذف این پیام را ندارید.' });
  run('UPDATE net_messages SET deleted = 1, text = \'\', edited_at = ? WHERE id = ?', nowISO(), msg.id);
  const out = messageOut(get('SELECT * FROM net_messages WHERE id = ?', msg.id));
  sseToGroup(msg.group_id, { type: 'message_delete', groupId: msg.group_id, message: out });
  res.json({ message: out });
});

/* ---------- شبکه: کارهای گروه ---------- */
app.get('/api/net/groups/:id/tasks', (req, res) => {
  requireMember(req.params.id, req.user.id);
  res.json({ tasks: all('SELECT * FROM net_tasks WHERE group_id = ? ORDER BY pinned DESC, created_at DESC', req.params.id).map(netTaskOut) });
});

app.post('/api/net/groups/:id/tasks', (req, res) => {
  const me = requireMember(req.params.id, req.user.id);
  const b = req.body || {};
  const title = str(b.title, { min: 1, max: 300 });
  const deadline = isoOrNull(b.deadline);
  let assigneeId = b.assigneeId || null, assigneeName = null;
  if (assigneeId) {
    const am = membership(req.params.id, assigneeId);
    if (!am) return res.status(400).json({ error: 'VALIDATION', message: 'مسئول انجام باید عضو گروه باشد.' });
    assigneeName = am.display_name;
  }
  const id = uid(); const now = nowISO();
  run(`INSERT INTO net_tasks (id,group_id,title,notes,deadline,owner_id,owner_name,assignee_id,assignee_name,status,urgent,pinned,created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, req.params.id, title, str(b.notes || '', { max: 2000 }), deadline, req.user.id, me.display_name,
    assigneeId, assigneeName, 'open', bool(b.urgent), bool(b.pinned), now);
  const task = netTaskOut(get('SELECT * FROM net_tasks WHERE id = ?', id));
  sseToGroup(req.params.id, { type: 'net_task', action: 'create', groupId: req.params.id, task });
  res.status(201).json({ task });
});

app.patch('/api/net/tasks/:id', (req, res) => {
  const task = get('SELECT * FROM net_tasks WHERE id = ?', req.params.id);
  if (!task) return res.status(404).json({ error: 'NOT_FOUND', message: 'کار یافت نشد.' });
  requireMember(task.group_id, req.user.id);
  const b = req.body || {};
  const status = b.status === undefined ? task.status : b.status;
  if (!['open', 'done'].includes(status)) return res.status(400).json({ error: 'VALIDATION', message: 'وضعیت نامعتبر است.' });
  const title = b.title === undefined ? task.title : str(b.title, { min: 1, max: 300 });
  const deadline = b.deadline === undefined ? task.deadline : isoOrNull(b.deadline);
  const urgent = b.urgent === undefined ? task.urgent : bool(b.urgent);
  const pinned = b.pinned === undefined ? task.pinned : bool(b.pinned);
  const completedAt = status === 'done' ? (task.completed_at || nowISO()) : null;
  run('UPDATE net_tasks SET title=?, deadline=?, status=?, urgent=?, pinned=?, completed_at=? WHERE id=?',
    title, deadline, status, urgent, pinned, completedAt, task.id);
  const out = netTaskOut(get('SELECT * FROM net_tasks WHERE id = ?', task.id));
  sseToGroup(task.group_id, { type: 'net_task', action: 'update', groupId: task.group_id, task: out });
  res.json({ task: out });
});

app.delete('/api/net/tasks/:id', (req, res) => {
  const task = get('SELECT * FROM net_tasks WHERE id = ?', req.params.id);
  if (!task) return res.status(404).json({ error: 'NOT_FOUND', message: 'کار یافت نشد.' });
  requireMember(task.group_id, req.user.id);
  const group = get('SELECT created_by FROM net_groups WHERE id = ?', task.group_id);
  if (task.owner_id !== req.user.id && group.created_by !== req.user.id) {
    return res.status(403).json({ error: 'FORBIDDEN', message: 'فقط ایجادکننده کار یا سازنده گروه می‌تواند آن را حذف کند.' });
  }
  run('DELETE FROM net_tasks WHERE id = ?', task.id);
  sseToGroup(task.group_id, { type: 'net_task', action: 'delete', groupId: task.group_id, taskId: task.id });
  res.json({ ok: true });
});

/* ---------- داده نمونه ---------- */
app.post('/api/demo', rateLimit('demo', 10, 10 * 60_000), (req, res) => {
  const existing = get('SELECT (SELECT COUNT(*) FROM tasks WHERE user_id = ?) + (SELECT COUNT(*) FROM contacts WHERE user_id = ?) + (SELECT COUNT(*) FROM documents WHERE user_id = ?) AS c', req.user.id, req.user.id, req.user.id);
  if (existing.c > 0) return res.status(409).json({ error: 'NOT_EMPTY', message: 'برای بارگذاری داده نمونه، ابتدا داده‌های فعلی باید خالی باشند.' });
  const result = seedDemo(db, req.user, { uid, nowISO, ACCOUNTS, makeGroupCode, uniqueGroupCode });
  res.status(201).json({ ok: true, ...result });
});

/* ---------- SSE ---------- */
app.get('/api/net/stream', (req, res) => {
  const token = String(req.query.token || '');
  const row = token ? get(
    `SELECT s.expires_at, u.id FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`, sha256(token)) : null;
  if (!row || row.expires_at <= nowISO()) return res.status(401).json({ error: 'AUTH_REQUIRED' });
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  res.write('retry: 3000\n\n');
  const userId = row.id;
  if (!streams.has(userId)) streams.set(userId, new Set());
  streams.get(userId).add(res);
  sseSend(res, { type: 'hello', userId, time: nowISO() });
  sseBroadcastAllGroups(userId);
  req.on('close', () => {
    const set = streams.get(userId);
    if (!set) return;
    set.delete(res);
    if (set.size === 0) streams.delete(userId);
    sseBroadcastAllGroups(userId);
  });
});

/* ---------- خطاها ---------- */
app.use('/api', (req, res) => res.status(404).json({ error: 'NOT_FOUND', message: 'مسیر مورد نظر یافت نشد.' }));

app.use('/api', (err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof ApiError) return res.status(err.status).json({ error: err.code, message: err.message });
  if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'TOO_LARGE', message: 'حجم درخواست بیش از حد مجاز است.' });
  if (err && err instanceof SyntaxError && 'body' in err) return res.status(400).json({ error: 'BAD_JSON', message: 'ساختار درخواست نامعتبر است.' });
  console.error('[api-error]', err);
  res.status(500).json({ error: 'SERVER_ERROR', message: 'خطای داخلی سرور؛ لطفاً دوباره تلاش کنید.' });
});

/* ---------- فایل‌های استاتیک ---------- */
app.use(express.static(PUBLIC_DIR, {
  index: 'index.html',
  setHeaders(res, filePath) {
    if (filePath.endsWith('sw.js') || filePath.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
    else if (/\.(woff2|svg|png)$/.test(filePath)) res.setHeader('Cache-Control', 'public, max-age=86400');
    else res.setHeader('Cache-Control', 'no-cache');
  }
}));
app.get('*', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

/* ---------- پاک‌سازی دوره‌ای ---------- */
setInterval(() => {
  try {
    run('DELETE FROM sessions WHERE expires_at <= ?', nowISO());
    run('DELETE FROM users WHERE id NOT IN (SELECT DISTINCT user_id FROM sessions) AND recovery_hash IS NULL AND id NOT IN (SELECT user_id FROM net_members) AND created_at < ?', new Date(Date.now() - 86400_000).toISOString());
  } catch (err) { console.error('[cleanup]', err.message); }
}, 6 * 3600_000).unref();

function start() {
  return new Promise((resolve) => {
    const server = app.listen(PORT, HOST, () => {
      console.log(`Yadavar dashboard running at http://${HOST}:${PORT}`);
      resolve(server);
    });
  });
}

if (require.main === module) {
  start();
}

module.exports = { app, start };
