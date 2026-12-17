export const TOKEN_KEY = 'yadavar_token_v1';
export const RECOVERY_KEY = 'yadavar_recovery_v1';

export class ApiErr extends Error {
  constructor(status, code, message) {
    super(message || 'خطای ناشناخته');
    this.status = status;
    this.code = code;
  }
}

export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (_) { return ''; }
}
export function setToken(token) {
  try { if (token) localStorage.setItem(TOKEN_KEY, token); else localStorage.removeItem(TOKEN_KEY); } catch (_) { /* ignore */ }
}
export function getRecovery() {
  try { return localStorage.getItem(RECOVERY_KEY) || ''; } catch (_) { return ''; }
}
export function setRecovery(code) {
  try { if (code) localStorage.setItem(RECOVERY_KEY, code); else localStorage.removeItem(RECOVERY_KEY); } catch (_) { /* ignore */ }
}

export async function api(path, { method = 'GET', body, auth = true, timeout = 20000 } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = getToken();
  if (auth && token) headers.Authorization = 'Bearer ' + token;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  let res;
  try {
    res = await fetch(path, {
      method, headers, body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctrl.signal, cache: 'no-store'
    });
  } catch (err) {
    clearTimeout(timer);
    if (err && err.name === 'AbortError') throw new ApiErr(0, 'TIMEOUT', 'پاسخی از سرور دریافت نشد؛ دوباره تلاش کنید.');
    throw new ApiErr(0, 'NETWORK', 'اتصال به سرور برقرار نشد. اتصال خود را بررسی کنید.');
  }
  clearTimeout(timer);

  const ct = res.headers.get('content-type') || '';
  let data = null;
  if (ct.includes('application/json')) {
    try { data = await res.json(); } catch (_) { data = null; }
  }
  if (!res.ok) {
    const code = (data && data.error) || 'HTTP_' + res.status;
    const message = (data && data.message) || defaultMessage(res.status);
    if (res.status === 401 && auth && path !== '/api/me') {
      window.dispatchEvent(new CustomEvent('auth:expired'));
    }
    throw new ApiErr(res.status, code, message);
  }
  return data;
}

function defaultMessage(status) {
  if (status === 401) return 'نشست شما منقضی شده است.';
  if (status === 403) return 'اجازه دسترسی به این بخش را ندارید.';
  if (status === 404) return 'موردی یافت نشد.';
  if (status === 429) return 'تعداد درخواست‌ها زیاد است؛ کمی صبر کنید.';
  if (status >= 500) return 'خطای سرور؛ لطفاً دوباره تلاش کنید.';
  return 'درخواست ناموفق بود.';
}
