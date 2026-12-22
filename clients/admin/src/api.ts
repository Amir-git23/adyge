const env = (import.meta as any).env || {};

export const SERVER_URL: string = env.VITE_SERVER_URL
  || `${window.location.protocol}//${window.location.hostname}:3000`;

export async function api(path: string, opts: RequestInit = {}) {
  const res = await fetch(`${SERVER_URL}${path}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = data?.error || { code: 'HTTP_' + res.status, message: 'Ошибка' };
    const e = new Error(err.message) as any;
    e.code = err.code;
    throw e;
  }
  return data;
}