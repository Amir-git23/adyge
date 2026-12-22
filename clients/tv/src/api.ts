// Адрес сервера для клиентов.
// 1) VITE_SERVER_URL задаётся при сборке (опционально).
// 2) По умолчанию берём хост, с которого открыта страница (работает и с телефона в LAN).
// Защита: если при сборке был «запечён» localhost, но страницу открыли с другого
// устройства (телефона) — localhost не подставляем, иначе телефон не подключится.
function resolveServerUrl(): string {
  const envUrl: string | undefined = (import.meta as any).env?.VITE_SERVER_URL;
  const pageHost = window.location.hostname;
  const isLoopback = (h: string) => h === 'localhost' || h === '127.0.0.1' || h === '::1';

  if (envUrl) {
    try {
      const u = new URL(envUrl);
      // Используем VITE_SERVER_URL только если он не loopback ИЛИ страница
      // тоже открыта с этого же устройства (loopback).
      if (!isLoopback(u.hostname) || isLoopback(pageHost)) return envUrl;
    } catch {
      if (isLoopback(pageHost)) return envUrl;
    }
  }

  return `${window.location.protocol}//${pageHost}:3000`;
}

export const SERVER_URL = resolveServerUrl();
export const WS_URL = SERVER_URL;

export function resolveAssetUrl(url?: string | null): string | null {
  if (!url) return null;
  if (/^(https?:)?\/\//i.test(url) || url.startsWith('data:')) return url;
  return `${SERVER_URL}${url.startsWith('/') ? '' : '/'}${url}`;
}
