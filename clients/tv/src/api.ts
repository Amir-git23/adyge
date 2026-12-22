export const SERVER_URL = (import.meta as any).env?.VITE_SERVER_URL
  || `${window.location.protocol}//${window.location.hostname}:3000`;
export const WS_URL = SERVER_URL;

export function resolveAssetUrl(url?: string | null): string | null {
  if (!url) return null;
  if (/^(https?:)?\/\//i.test(url) || url.startsWith('data:')) return url;
  return `${SERVER_URL}${url.startsWith('/') ? '' : '/'}${url}`;
}