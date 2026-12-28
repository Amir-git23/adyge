import { useEffect, useRef, useState } from 'react';

/**
 * Поля состояния игры, по которым считается таймер фазы.
 * Приходят с сервера в game:public (ТВ) и game:private (телефон).
 */
export interface CountdownSource {
  phase?: string | null;
  dayNumber?: number | null;
  phaseEndsAt?: number | null;
  serverNow?: number | null;
  phaseSecondsLeft?: number | null;
}

export interface ServerCountdown {
  /** Остаток в секундах (дробный, ≥0) по часам сервера */
  remaining: number;
  /** Целые секунды для вывода — как на самом сервере: ceil */
  seconds: number;
  /** 0…1 — доля оставшегося времени фазы */
  fraction: number;
  /** Длина фазы в секундах (phaseTotalSeconds) или 0 */
  total: number;
}

interface Sync {
  serverNow: number;
  perf: number;
  phaseEndsAt: number;
}

/**
 * Таймер фазы по часам СЕРВЕРА.
 *
 * Сервер присылает phaseEndsAt (своё время) и serverNow (свои часы в момент
 * отправки). Клиент запоминает смещение своих часов и считает остаток на
 * серверной сетке: ceil((phaseEndsAt - serverNow) / 1000). Поэтому ТВ и телефоны
 * показывают одно и то же число, даже если часы устройств сбиты, вкладка спала
 * в фоне или телефон потерял связь на время.
 *
 * Каждый новый снимок состояния (любое действие игроков) пересинхронизирует часы.
 */
export function useServerCountdown(
  src: CountdownSource | null | undefined,
  phaseTotalSeconds?: number | null,
): ServerCountdown {
  const [, setTick] = useState(0);
  const syncRef = useRef<Sync | null>(null);
  const sigRef = useRef<string>('');

  // Тик нужен только для перерисовки — сам отсчёт идёт от performance.now()
  useEffect(() => {
    const t = setInterval(() => setTick((v) => v + 1), 250);
    return () => clearInterval(t);
  }, []);

  const phaseEndsAt = src?.phaseEndsAt;
  const key = `${src?.phase ?? ''}|${src?.dayNumber ?? ''}|${phaseEndsAt ?? ''}`;
  const sig = `${key}|${src?.serverNow ?? ''}|${src?.phaseSecondsLeft ?? ''}`;

  // Пересинхронизация при новом снимке — синхронно, чтобы не мигать старым значением
  if (sigRef.current !== sig) {
    sigRef.current = sig;
    if (typeof phaseEndsAt !== 'number') {
      syncRef.current = null;
    } else {
      let serverNow: number;
      if (typeof src?.serverNow === 'number') {
        serverNow = src.serverNow;
      } else if (typeof src?.phaseSecondsLeft === 'number') {
        // Старый сервер без serverNow: восстанавливаем время с точностью до секунды
        serverNow = phaseEndsAt - src.phaseSecondsLeft * 1000 + 500;
      } else {
        serverNow = Date.now();
      }
      syncRef.current = { serverNow, perf: performance.now(), phaseEndsAt };
    }
  }

  const sync = syncRef.current;
  const total = typeof phaseTotalSeconds === 'number' && phaseTotalSeconds > 0 ? phaseTotalSeconds : 0;
  if (!sync) return { remaining: 0, seconds: 0, fraction: 0, total };
  const serverNowMs = sync.serverNow + (performance.now() - sync.perf);
  const remaining = Math.max(0, (sync.phaseEndsAt - serverNowMs) / 1000);
  return {
    remaining,
    seconds: Math.ceil(remaining),
    fraction: total > 0 ? Math.min(1, Math.max(0, remaining / total)) : 0,
    total,
  };
}

export function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const min = Math.floor(s / 60);
  const sec = s % 60;
  return min > 0 ? `${min}:${String(sec).padStart(2, '0')}` : `${sec}с`;
}
