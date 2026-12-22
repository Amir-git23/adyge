const env = (import.meta as any).env || {};

// Адрес сервера. По умолчанию — хост, с которого открыта страница (работает с телефона в LAN).
// Защита от «запечённого» localhost: если VITE_SERVER_URL = localhost, а страница открыта
// с телефона — localhost игнорируем, иначе телефон не подключится.
function resolveServerUrl(): string {
  const envUrl: string | undefined = env.VITE_SERVER_URL;
  const pageHost = window.location.hostname;
  const isLoopback = (h: string) => h === 'localhost' || h === '127.0.0.1' || h === '::1';

  if (envUrl) {
    try {
      const u = new URL(envUrl);
      if (!isLoopback(u.hostname) || isLoopback(pageHost)) return envUrl;
    } catch {
      if (isLoopback(pageHost)) return envUrl;
    }
  }

  return `${window.location.protocol}//${pageHost}:3000`;
}

export const SERVER_URL: string = resolveServerUrl();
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
