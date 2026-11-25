async function request(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: {
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const message =
      (data && typeof data === 'object' && data.error) ||
      (res.status === 401 ? 'سجّل الدخول للمتابعة' : 'تعذّر الاتصال بالخادم');
    const error = new Error(String(message));
    error.status = res.status;
    throw error;
  }
  return data;
}

export const api = {
  config: () => request('/api/config'),
  health: () => request('/api/health'),
  search: (q, limit = 18) => request('/api/search', { method: 'POST', body: { q, limit } }),
  formats: (url) => request('/api/formats', { method: 'POST', body: { url } }),
  createDownload: (payload) => request('/api/downloads', { method: 'POST', body: payload }),
  jobs: () => request('/api/downloads'),
  job: (id) => request(`/api/downloads/${id}`),
  cancel: (id) => request(`/api/downloads/${id}/cancel`, { method: 'POST' }),
  library: () => request('/api/library'),
  patchSong: (id, patch) => request(`/api/songs/${id}`, { method: 'PATCH', body: patch }),
  deleteSong: (id) => request(`/api/songs/${id}`, { method: 'DELETE' }),
  refetchSong: (id) => request(`/api/songs/${id}/refetch`, { method: 'POST' }),
  settings: () => request('/api/settings'),
  saveSettings: (values) => request('/api/settings', { method: 'PUT', body: values }),
  login: (password) => request('/api/session', { method: 'POST', body: { password } }),
  logout: () => request('/api/session', { method: 'DELETE' }),
};
