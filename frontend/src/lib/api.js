const SESSION_RT_KEY = 'mdcp-rt';
const SESSION_HINT_KEY = 'mdcp-has-session';

let authTokens = {
  token: null,
  refreshToken: (() => {
    try {
      return sessionStorage.getItem(SESSION_RT_KEY) || null;
    } catch {
      return null;
    }
  })(),
};
let onSessionExpired = null;

export function setAuthTokens(token, refreshToken) {
  authTokens = { token: token || null, refreshToken: refreshToken || null };
  try {
    if (token || refreshToken) {
      localStorage.setItem(SESSION_HINT_KEY, '1');
      if (refreshToken) sessionStorage.setItem(SESSION_RT_KEY, refreshToken);
    } else {
      localStorage.removeItem(SESSION_HINT_KEY);
      sessionStorage.removeItem(SESSION_RT_KEY);
    }
  } catch {}
}

export function getStoredRefreshToken() {
  try {
    return authTokens.refreshToken || sessionStorage.getItem(SESSION_RT_KEY) || null;
  } catch {
    return authTokens.refreshToken;
  }
}

export function hasSessionHint() {
  try {
    return Boolean(sessionStorage.getItem(SESSION_RT_KEY) || localStorage.getItem(SESSION_HINT_KEY) === '1');
  } catch {
    return Boolean(authTokens.refreshToken);
  }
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
      setAuthTokens(refreshed.data.access_token, refreshed.data.refresh_token || authTokens.refreshToken);
      out = await call();
    } else {
      setAuthTokens(null, null);
      onSessionExpired?.();
      throw new Error('Session expired — please sign in again');
    }
  }
  if (!out.res.ok) {
    throw new Error(out.data.detail || `Request failed (${out.res.status})`);
  }
  return out.data;
}

export async function uploadWithProgress(path, formData, onProgress) {
  const sendXhr = () =>
    new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/v1' + path, true);
      xhr.withCredentials = true;
      if (authTokens.token) {
        xhr.setRequestHeader('Authorization', 'Bearer ' + authTokens.token);
      }
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && e.total > 0) {
          onProgress?.(Math.min(99, Math.round((e.loaded / e.total) * 100)));
        }
      };
      xhr.onload = () => {
        let data = {};
        try {
          data = JSON.parse(xhr.responseText || '{}');
        } catch {}
        resolve({ status: xhr.status, ok: xhr.status >= 200 && xhr.status < 300, data });
      };
      xhr.onerror = () => reject(new Error('Network error during upload'));
      xhr.send(formData);
    });

  let out = await sendXhr();
  if (out.status === 401) {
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
      setAuthTokens(refreshed.data.access_token, refreshed.data.refresh_token || authTokens.refreshToken);
      out = await sendXhr();
    } else {
      setAuthTokens(null, null);
      onSessionExpired?.();
      throw new Error('Session expired — please sign in again');
    }
  }
  if (!out.ok) {
    throw new Error(out.data.detail || `Upload failed (${out.status})`);
  }
  onProgress?.(100);
  return out.data;
}

export async function downloadFile(path, fallbackName, onProgress) {
  onProgress?.(12);
  const runFetch = () => {
    const headers = {};
    if (authTokens.token) headers.Authorization = 'Bearer ' + authTokens.token;
    return fetch('/api/v1' + path, { credentials: 'include', headers });
  };
  let res = await runFetch();
  if (res.status === 401) {
    try {
      const rr = await fetch('/api/v1/auth/refresh', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: authTokens.refreshToken || undefined }),
      });
      const data = await rr.json().catch(() => ({}));
      if (rr.ok && data.access_token) {
        setAuthTokens(data.access_token, data.refresh_token || authTokens.refreshToken);
        res = await runFetch();
      }
    } catch {}
  }
  if (!res.ok) {
    let msg = `Download failed (${res.status})`;
    try {
      const d = await res.json();
      if (d.detail) msg = d.detail;
    } catch {}
    throw new Error(msg);
  }
  const total = Number(res.headers.get('Content-Length') || 0);
  let blob;
  if (res.body?.getReader) {
    const reader = res.body.getReader();
    const chunks = [];
    let received = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        received += value.length;
        if (total > 0) {
          onProgress?.(Math.min(96, Math.max(18, Math.round((received / total) * 100))));
        } else {
          onProgress?.((p) => Math.min(92, (typeof p === 'number' ? p : 18) + 22));
        }
      }
    }
    blob = new Blob(chunks);
  } else {
    onProgress?.(72);
    blob = await res.blob();
  }
  onProgress?.(100);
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
