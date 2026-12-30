// Заставка «Адыгэ» (движок — shared/src/brand/intro.ts). Одинаковые копии лежат
// в clients/tv, clients/play и clients/admin — править все три.
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { BrandIntro as IntroEngine, type IntroVariant } from '../../../../shared/src/brand/intro';

type Props = {
  variant?: IntroVariant;
  /** Подпись под эмблемой (для 'burst') */
  caption?: string;
  /** Звук (по умолчанию включён) */
  sound?: boolean;
  /** Как долго готовый кадр остаётся перед уходом (мс), по умолчанию: full 150, burst 250 */
  holdMs?: number;
  onDone?: (skipped: boolean) => void;
  /** Стиль контейнера (например, размеры при встроенном размещении) */
  style?: CSSProperties;
};

/**
 * mode="overlay" — во весь экран поверх приложения; после заставки плавно уходит (ТВ).
 * mode="inline"   — внутри блока указанного размера; готовый знак остаётся на месте
 *                   (экран входа телефона и админки).
 */
export function BrandIntro({ variant = 'full', caption, sound = true, holdMs, onDone, style, mode = variant === 'compact' ? 'inline' : 'overlay' }: Props & { mode?: 'overlay' | 'inline' }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [leaving, setLeaving] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const engine = new IntroEngine(host, {
      variant, caption, sound, overlay: mode === 'overlay',
      onDone: () => {
        onDone?.(false);
        if (mode === 'inline') return;
        const hold = holdMs ?? (variant === 'burst' ? 100 : 150);
        window.setTimeout(() => setLeaving(true), hold);
        window.setTimeout(() => setGone(true), hold + 700);
      },
    });
    engine.play();
    return () => engine.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (gone) return null;
  const base: CSSProperties = mode === 'overlay'
    ? { position: 'fixed', inset: 0, zIndex: 100000, transition: 'opacity 0.65s ease', opacity: leaving ? 0 : 1 }
    : { position: 'relative', width: '100%', height: '100%', ...style };
  return <div ref={hostRef} style={base} className="brand-intro-host" />;
}
