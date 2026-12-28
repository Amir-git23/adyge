#!/usr/bin/env python3
"""Генератор логотипа «Адыгэ»: 12 звёзд дугой + 3 скрещённые стрелы (флаг Адыгеи).
Координаты сняты с фотографии: точка пересечения стрел = (0,0), масштаб 3 ед/px.
Результат: SVG-эмблема (значок), компонент Brand для клиентов.
Запуск: python3 make-logo.py <repo>/clients <outDir>
"""
import math, os, sys, json

GOLD = '#F2C437'
GREEN = '#0B6B3A'
S = 3.0  # единиц SVG на пиксель фотографии

# ---- Звёзды: 12 шт., симметрично относительно вертикали (центры относительно пересечения стрел)
STARS = [
    (0, -201),
    (-86.5, -187), (86.5, -187),
    (0, -130), (-85.6, -130), (85.6, -130),
    (-164.4, -146.7), (164.4, -146.7),
    (-223.2, -84.1), (223.2, -84.1),
    (-262.5, -7.8), (262.5, -7.8),
]
R_OUT, R_IN = 6.2 * S, 6.2 * S * 0.46  # звезда «пухлее» стандартной — читается в мелком размере


def star_path(cx, cy, ro=R_OUT, ri=R_IN):
    pts = []
    for k in range(5):
        for r, deg in ((ro, 90 + k * 72), (ri, 90 + k * 72 + 36)):
            a = math.radians(deg)
            pts.append((cx + r * math.cos(a), cy - r * math.sin(a)))
    return 'M' + ' L'.join(f'{x:.1f},{y:.1f}' for x, y in pts) + ' Z'


STARS_D = ''.join(star_path(x, y) for x, y in STARS)

# ---- Стрела: наконечник + древко + оперение, остриём вверх, пересечение в (0,0)
W, HW, HL, FW = 5.2, 16.5, 46.0, 13.5


def arrow_path(tip, tail):
    b = tip + HL
    pts = [
        (0, tip), (HW, b), (W, b),
        (W, tail - 48), (FW * 0.45, tail - 36), (FW, tail - 22),
        (FW, tail - 2), (0, tail - 10), (-FW, tail - 2),
        (-FW, tail - 22), (-FW * 0.45, tail - 36), (-W, tail - 48),
        (-W, b), (-HW, b),
    ]
    return 'M' + ' L'.join(f'{x:.1f},{y:.1f}' for x, y in pts) + ' Z'


# вертикальная (0°) и две диагональные (±40°, чуть длиннее до острия — как на флаге)
ARROWS = [(0, -82, 112), (40, -98, 108), (-40, -98, 108)]
ARROW_D = [arrow_path(tip, tail) for _, tip, tail in ARROWS]

# Описанная рамка эмблемы: x ±280, y −219…+112 → центр (0, −53); значок — круг радиусом 330
EMBLEM_CY = -62  # зрительный центр: снизу оперение узкое, поэтому чуть ниже геометрического
BADGE_R = 330


def emblem(fill):
    """<g> со звёздами и стрелами, центрированный по (0,0)"""
    arrows = ''.join(f'<path d="{d}" transform="rotate({a})"/>' for (a, _, _), d in zip(ARROWS, ARROW_D))
    return f'<g transform="translate(0,{-EMBLEM_CY:g})" fill="{fill}"><path d="{STARS_D}"/>{arrows}</g>'


def svg(inner, extra=''):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-360 -360 720 720" role="img" aria-label="Адыгэ">' \
           f'<title>Адыгэ — 12 звёзд и три стрелы</title>{extra}{inner}</svg>\n'


def badge(green=GREEN, gold=GOLD, ring=True):
    ring_el = f'<circle r="{BADGE_R - 22}" fill="none" stroke="{gold}" stroke-width="6" opacity="0.55"/>' if ring else ''
    return svg(f'<circle r="{BADGE_R}" fill="{green}"/>{ring_el}{emblem(gold)}')


def mono(fill):
    return svg(emblem(fill))


def lockup(dark=True):
    """Значок + название Philosopher Bold (шрифт подключается приложением или встраивается в PNG-рендер)"""
    text_fill = GOLD if dark else GREEN
    sub_fill = GOLD if dark else '#4a5a70'
    inner = badge()[len('<svg xmlns="http://www.w3.org/2000/svg" viewBox="-360 -360 720 720" role="img" aria-label="Адыгэ">'):]
    inner = inner[:inner.index('</svg>')]
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 1000" role="img" aria-label="Адыгэ">
<title>Адыгэ — 12 звёзд и три стрелы</title>
<g transform="translate(600,380)">{inner}</g>
<text x="600" y="840" text-anchor="middle" font-family="Philosopher, 'PT Serif', Georgia, serif" font-weight="700" font-size="150" letter-spacing="34" fill="{text_fill}">АДЫГЭ</text>
<text x="600" y="922" text-anchor="middle" font-family="'Golos Text', 'Segoe UI', system-ui, sans-serif" font-weight="500" font-size="34" letter-spacing="10" fill="{sub_fill}">ГОРНЫЙ АУЛ · ПЛАТФОРМА ИГР</text>
</svg>
'''


COMPONENT = f'''// Сгенерировано scripts/make-logo.py — не править руками.
// Геометрия флага Адыгеи: 12 звёзд дугой и три скрещённые стрелы.
// Точка пересечения стрел = (0,0); значок — круг радиуса 330 в кадре 720×720.
export const LOGO_GREEN = '{GREEN}';
export const LOGO_GOLD = '{GOLD}';
export const LOGO_STARS_D = '{STARS_D}';
export const LOGO_ARROWS: Array<{{ angle: number; d: string }}> = {json.dumps([{'angle': a, 'd': d} for (a, _, _), d in zip(ARROWS, ARROW_D)])};
export const LOGO_EMBLEM_SHIFT = {-EMBLEM_CY};
export const LOGO_BADGE_R = {BADGE_R};

type BrandProps = {{ size?: number; green?: string; gold?: string; ring?: boolean; title?: boolean }};

/** Круглый значок «Адыгэ»: зелёный диск, тонкое кольцо, золотые звёзды и стрелы */
export function BrandMark({{ size = 36, green = LOGO_GREEN, gold = LOGO_GOLD, ring = true, title = false }}: BrandProps) {{
  return (
    <svg width={{size}} height={{size}} viewBox="-360 -360 720 720" role={{title ? 'img' : 'presentation'}} aria-label={{title ? 'Адыгэ' : undefined}}>
      <circle r="360" fill={{green}} />
      {{ring && <circle r={{LOGO_BADGE_R - 22}} fill="none" stroke={{gold}} stroke-width="6" opacity="0.55" />}}
      <g transform={{`translate(0,${{LOGO_EMBLEM_SHIFT}})`}} fill={{gold}}>
        <path d={{LOGO_STARS_D}} />
        {{LOGO_ARROWS.map(({{ angle, d }}, i) => <path key={{i}} d={{d}} transform={{`rotate(${{angle}})`}} />)}}
      </g>
    </svg>
  );
}}

/** Эмблема одним цветом без диска — для шапок и светлых фонов */
export function BrandEmblem({{ size = 28, color = LOGO_GOLD }}: {{ size?: number; color?: string }}) {{
  return (
    <svg width={{size}} height={{size}} viewBox="-360 -360 720 720" aria-hidden="true">
      <g transform={{`translate(0,${{LOGO_EMBLEM_SHIFT}})`}} fill={{color}}>
        <path d={{LOGO_STARS_D}} />
        {{LOGO_ARROWS.map(({{ angle, d }}, i) => <path key={{i}} d={{d}} transform={{`rotate(${{angle}})`}} />)}}
      </g>
    </svg>
  );
}}
'''


def write(path, content):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(content)
    print('→', path)


def main():
    clients = sys.argv[1] if len(sys.argv) > 1 else None
    out = sys.argv[2] if len(sys.argv) > 2 else '/tmp/adyge-run/logo'
    write(f'{out}/adyge-logo.svg', badge())
    write(f'{out}/adyge-logo-flat.svg', badge(ring=False))
    write(f'{out}/adyge-emblem-gold.svg', mono(GOLD))
    write(f'{out}/adyge-emblem-green.svg', mono(GREEN))
    write(f'{out}/adyge-logo-lockup-dark.svg', lockup(True))
    write(f'{out}/adyge-logo-lockup-light.svg', lockup(False))
    write(f'{out}/Brand.tsx', COMPONENT)
    if clients:
        for c in ('tv', 'play', 'admin'):
            write(f'{clients}/{c}/public/adyge-logo.svg', badge())
            write(f'{clients}/{c}/public/favicon.svg', badge())
            write(f'{clients}/{c}/src/components/Brand.tsx', COMPONENT)


if __name__ == '__main__':
    main()
