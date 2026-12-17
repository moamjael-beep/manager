import { icon } from './icons.js';
import { esc } from './utils.js';

const stack = [];

function syncBodyLock() {
  document.body.classList.toggle('modal-open', stack.length > 0);
}

export function openModal({
  title = '', subtitle = '', body = '', footer = '', size = 'md', className = '',
  onMount = null, dismissible = true, closeOnBackdrop = true, initialFocus = null
} = {}) {
  const root = document.getElementById('modal-root');
  const depth = stack.length;
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.style.zIndex = String(1100 + depth * 20);
  wrap.innerHTML = `
    <div class="modal modal-${size} ${className}" role="dialog" aria-modal="true" aria-label="${esc(title || 'پنجره')}">
      <header class="modal-head">
        <div class="modal-head-text">
          ${title ? `<h3>${esc(title)}</h3>` : ''}
          ${subtitle ? `<p>${esc(subtitle)}</p>` : ''}
        </div>
        ${dismissible ? `<button type="button" class="icon-btn modal-x" data-modal-close aria-label="بستن">${icon('x', 20)}</button>` : ''}
      </header>
      <div class="modal-body">${body}</div>
      ${footer ? `<footer class="modal-foot">${footer}</footer>` : ''}
    </div>`;
  const modalEl = wrap.querySelector('.modal');
  const prevFocus = document.activeElement;
  let closed = false;

  function close(result) {
    if (closed) return;
    closed = true;
    const idx = stack.indexOf(entry);
    if (idx >= 0) stack.splice(idx, 1);
    wrap.classList.add('closing');
    setTimeout(() => wrap.remove(), 140);
    document.removeEventListener('keydown', onKey, true);
    syncBodyLock();
    if (prevFocus && typeof prevFocus.focus === 'function' && document.contains(prevFocus)) {
      try { prevFocus.focus({ preventScroll: true }); } catch (_) { /* ignore */ }
    }
    if (typeof entry.onClose === 'function') entry.onClose(result);
  }

  function onKey(e) {
    if (stack[stack.length - 1] !== entry) return;
    if (e.key === 'Escape' && dismissible) { e.preventDefault(); e.stopPropagation(); close(); }
    if (e.key === 'Tab') trapFocus(e, modalEl);
  }

  wrap.addEventListener('mousedown', (e) => {
    if (e.target === wrap && closeOnBackdrop && dismissible) close();
  });
  wrap.addEventListener('click', (e) => {
    if (e.target.closest('[data-modal-close]')) { e.preventDefault(); close(); }
  });

  const entry = { wrap, modalEl, close, onClose: null, setTitle(t) { const h = wrap.querySelector('.modal-head-text h3'); if (h) h.textContent = t; } };
  root.appendChild(wrap);
  stack.push(entry);
  syncBodyLock();
  document.addEventListener('keydown', onKey, true);
  requestAnimationFrame(() => wrap.classList.add('open'));

  if (typeof onMount === 'function') onMount(entry);
  setTimeout(() => {
    if (closed) return;
    let target = initialFocus ? wrap.querySelector(initialFocus) : null;
    if (!target) target = wrap.querySelector('[autofocus], input:not([type=hidden]):not([disabled]), textarea, select, button:not(.modal-x)');
    if (target) { try { target.focus({ preventScroll: true }); } catch (_) { /* ignore */ } }
  }, 40);
  return entry;
}

function trapFocus(e, container) {
  const focusables = [...container.querySelectorAll('a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')]
    .filter(el => el.offsetParent !== null);
  if (!focusables.length) return;
  const first = focusables[0], last = focusables[focusables.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

export function confirmDialog({
  title = 'مطمئن هستید؟', message = '', confirmText = 'تأیید', cancelText = 'انصراف',
  danger = false, iconName = 'circle-alert', onConfirm = null
} = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (val) => { if (done) return; done = true; resolve(val); };
    const m = openModal({
      title: '',
      size: 'sm',
      className: 'confirm-modal',
      body: `
        <div class="confirm-body">
          <div class="confirm-ic ${danger ? 'danger' : 'warn'}">${icon(iconName, 26)}</div>
          <h3>${esc(title)}</h3>
          ${message ? `<p>${message}</p>` : ''}
        </div>`,
      footer: `
        <button type="button" class="btn btn-ghost" data-modal-close>${esc(cancelText)}</button>
        <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm>${esc(confirmText)}</button>`,
      onMount(m) {
        m.onClose = () => finish(false);
        m.wrap.querySelector('[data-confirm]').addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          if (onConfirm) {
            btn.disabled = true; btn.classList.add('loading');
            try { await onConfirm(); } catch (err) {
              btn.disabled = false; btn.classList.remove('loading');
              toast(err.message || 'خطا در انجام عملیات', 'error');
              return;
            }
          }
          finish(true);
          m.close(true);
        });
      }
    });
    void m;
  });
}

export function toast(message, type = 'success', { duration = 3600, title = '' } = {}) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const icons = { success: 'circle-check', error: 'circle-alert', warning: 'triangle-alert', info: 'info' };
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.innerHTML = `
    <span class="toast-ic">${icon(icons[type] || 'info', 20)}</span>
    <div class="toast-text">${title ? `<strong>${esc(title)}</strong>` : ''}<span>${esc(message)}</span></div>
    <button type="button" class="toast-x" aria-label="بستن">${icon('x', 16)}</button>`;
  const remove = () => { el.classList.add('out'); setTimeout(() => el.remove(), 220); };
  el.querySelector('.toast-x').addEventListener('click', remove);
  root.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(remove, duration);
}

export function setLoading(btn, loading, loadingText = null) {
  if (!btn) return;
  if (loading) {
    btn.dataset.prevHtml = btn.innerHTML;
    btn.disabled = true;
    btn.classList.add('is-loading');
    if (loadingText) btn.innerHTML = `<span class="spinner"></span>${esc(loadingText)}`;
    else if (!btn.querySelector('.spinner')) btn.insertAdjacentHTML('afterbegin', '<span class="spinner"></span>');
  } else {
    btn.disabled = false;
    btn.classList.remove('is-loading');
    if (btn.dataset.prevHtml) { btn.innerHTML = btn.dataset.prevHtml; delete btn.dataset.prevHtml; }
  }
}

export function emptyState({ iconName = 'inbox', title = '', text = '', action = '' } = {}) {
  return `
    <div class="empty-state">
      <div class="empty-ic">${icon(iconName, 30)}</div>
      <h4>${esc(title)}</h4>
      ${text ? `<p>${esc(text)}</p>` : ''}
      ${action}
    </div>`;
}

/** نوار پیشرفت دایره‌ای SVG */
export function progressRing(percent, { size = 84, stroke = 8, color = 'var(--primary)', track = 'var(--line)', label = '' } = {}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, percent));
  const off = c * (1 - p / 100);
  return `
    <div class="ring" style="width:${size}px;height:${size}px">
      <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
        <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${track}" stroke-width="${stroke}"/>
        <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}"
          stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${off}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
      </svg>
      <div class="ring-label">${label}</div>
    </div>`;
}
