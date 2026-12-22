const env = (import.meta as any).env || {};

// Адрес сервера. По умолчанию — хост, с которого открыта страница.
// Защита от «запечённого» localhost при сборке — см. clients/tv/src/api.ts.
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
