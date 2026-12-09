let authTokens = { token: null, refreshToken: null };
let onSessionExpired = null;

export function setAuthTokens(token, refreshToken) {
  authTokens = { token: token || null, refreshToken: refreshToken || null };
}

export function getAuthToken() {
  return authTokens.token;
}

export function setSessionExpiredHandler(fn) {
  onSessionExpired = fn;
}

export async function api(path, opts = {}) {
  const call = async () => {
    const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    if (authTokens.token) headers.Authorization = 'Bearer ' + authTokens.token;
    if (opts.body instanceof FormData) delete headers['Content-Type'];
    const res = await fetch('/api/v1' + path, { credentials: 'include', ...opts, headers });
    const data = await res.json().catch(() => ({}));
    return { res, data };
  };

  let out = await call();
  if (out.res.status === 401 && path !== '/auth/login' && path !== '/auth/refresh') {
    let refreshed = null;
    try {
      const rr = await fetch('/api/v1/auth/refresh', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: authTokens.refreshToken || undefined }),
      });
      refreshed = { res: rr, data: await rr.json().catch(() => ({})) };
    } catch {
      refreshed = null;
    }
    if (refreshed && refreshed.res.ok && refreshed.data.access_token) {
      authTokens.token = refreshed.data.access_token;
      if (refreshed.data.refresh_token) authTokens.refreshToken = refreshed.data.refresh_token;
      out = await call();
    } else {
      authTokens = { token: null, refreshToken: null };
      onSessionExpired?.();
      throw new Error('Session expired — please sign in again');
    }
  }
  if (!out.res.ok) {
    throw new Error(out.data.detail || `Request failed (${out.res.status})`);
  }
  return out.data;
}

export async function downloadFile(path, fallbackName) {
  const headers = {};
  if (authTokens.token) headers.Authorization = 'Bearer ' + authTokens.token;
  const res = await fetch('/api/v1' + path, { credentials: 'include', headers });
  if (!res.ok) {
    let msg = `Download failed (${res.status})`;
    try {
      const d = await res.json();
      if (d.detail) msg = d.detail;
    } catch {}
    throw new Error(msg);
  }
  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition') || '';
  const m = /filename="?([^";]+)"?/.exec(cd);
  const name = m ? m[1] : fallbackName;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return name;
}
