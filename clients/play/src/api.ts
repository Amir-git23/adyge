const env = (import.meta as any).env || {};

export const SERVER_URL: string = env.VITE_SERVER_URL
  || `${window.location.protocol}//${window.location.hostname}:3000`;
export const WS_URL = SERVER_URL;

export function resolveAssetUrl(url?: string | null): string | null {
  if (!url) return null;
  if (/^(https?:)?\/\//i.test(url) || url.startsWith('data:')) return url;
  return `${SERVER_URL}${url.startsWith('/') ? '' : '/'}${url}`;
}

export function getDeviceId(): string {
  let id = localStorage.getItem('adyge_device_id');
  if (!id) {
    id = (crypto as any).randomUUID ? crypto.randomUUID() : 'dev-' + Math.random().toString(36).slice(2);
    localStorage.setItem('adyge_device_id', id);
  }
  return id;
}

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
    e.details = err.details;
    throw e;
  }
  return data;
}