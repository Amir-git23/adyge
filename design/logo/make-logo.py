#!/usr/bin/env python3
"""Генератор логотипа «Адыгэ»: 12 звёзд дугой + три скрещённые стрелы (флаг Адыгеи).

Единый источник геометрии для всего проекта:
  * SVG-файлы (значок, эмблема одним цветом, локапы с надписью),
  * фавиконы клиентов (clients/*/public),
  * shared/src/brand/logo.ts — геометрия для React-компонентов и заставки.

Стиль — современный: ровная дуга звёзд, одинаковые стрелы с гранёными наконечниками,
двухтоновые грани (свет сверху справа), золотой градиент, зелёный диск с ободком.
Координаты эмблемы: точка пересечения стрел = (0,0), остриё — вверх (отрицательный y).
Значок — круг радиуса 330 в кадре 720×720.

Надпись «АДЫГЭ» — Philosopher Bold, контуры встроены в SVG путями
(шрифт берётся из node_modules/@fontsource/philosopher, поэтому файлы открываются
в любом браузере без установленных шрифтов).

Запуск из корня проекта:
  python3 design/logo/make-logo.py
"""
import math, os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'design', 'logo')

# ── Палитра ───────────────────────────────────────────────────────────────────
GREEN = '#0B6B3A'          # фирменный зелёный (базовый цвет для тем)
GOLD = '#F2C437'           # фирменной золотой (базовый цвет для тем)
# Диск: светлое пятно сверху, темнее к краю
GREEN_STOPS = [(0.00, '#1A9A56'), (0.55, '#0E7A40'), (1.00, '#064F27')]
# Золото: светлое шампанское сверху, насыщенное в середине, янтарное снизу
GOLD_STOPS = [(0.00, '#FFF3B0'), (0.38, '#FFD84A'), (0.72, '#F0B41A'), (1.00, '#D38E08')]

# ── Геометрия эмблемы ─────────────────────────────────────────────────────────
STAR_RO, STAR_RI = 19.5, 8.2          # звезда: внешний и внутренний радиус
ARC_CY = 100.0                          # центр дуг звёзд (чуть ниже пересечения стрел)
OUTER_R, OUTER_A0, OUTER_N = 300.0, 27.0, 9    # внешняя дуга: 9 звёзд, от 24° до 156°
INNER_R, INNER_STEP = 240.0, 24.0              # внутренняя дуга: 3 звезды (90° и 90°±24°)
ARROW_TIP, ARROW_TAIL = -96.0, 142.0   # стрела: остриё и конец древка
ARROW_ANGLES = (40.0, -40.0, 0.0)      # две диагональные и вертикальная
EMBLEM_SHIFT = 40.0                    # сдвиг эмблемы вниз, чтобы она стояла в центре диска
BADGE_R = 330.0                        # радиус диска
RIM_R = 321.0                          # золотой ободок

TIP = (0.0, ARROW_TIP)
BARB = (17.0, -61.0)
BASE = (5.2, -70.0)
SHAFT_HW = 2.9                         # половина ширины древка
FLETCH = [                              # оперение: (y корня, y кончика пера, вылет пера)
    (70.0, 90.5, 14.0),
    (99.0, 122.0, 15.0),
]


def fmt(v: float) -> str:
    s = f'{v:.2f}'.rstrip('0').rstrip('.')
    return '0' if s in ('-0', '') else s


def poly(points) -> str:
    return 'M' + ' L'.join(f'{fmt(x)} {fmt(y)}' for x, y in points) + ' Z'


def rot(x: float, y: float, deg: float):
    a = math.radians(deg)
    c, s = math.cos(a), math.sin(a)
    return x * c - y * s, x * s + y * c


def star_points(cx: float, cy: float, ro=STAR_RO, ri=STAR_RI):
    pts = []
    for k in range(5):
        for r, deg in ((ro, 90 + k * 72), (ri, 90 + k * 72 + 36)):
            a = math.radians(deg)
            pts.append((cx + r * math.cos(a), cy - r * math.sin(a)))
    return pts


def star_half(cx: float, cy: float, side: int, ro=STAR_RO, ri=STAR_RI):
    """Половина звезды по оси симметрии: side = 1 правая, -1 левая (свет справа)."""
    pts = [(cx, cy - ro)]
    for deg in (54, 18, -18, -54):
        r = ri if deg in (54, -18) else ro
        a = math.radians(deg)
        pts.append((cx + side * r * math.cos(a), cy - r * math.sin(a)))
    pts.append((cx, cy))
    return pts


# Положение звёзд: сначала внутренние 3, затем внешние 9 слева направо
STARS = []
for deg in (90 + INNER_STEP, 90, 90 - INNER_STEP):
    a = math.radians(deg)
    STARS.append((INNER_R * math.cos(a), ARC_CY - INNER_R * math.sin(a)))
for i in range(OUTER_N):
    deg = OUTER_A0 + (180 - 2 * OUTER_A0) * i / (OUTER_N - 1)
    a = math.radians(deg)
    STARS.append((OUTER_R * math.cos(a), ARC_CY - OUTER_R * math.sin(a)))

# ── Стрела в локальных координатах (остриё вверх, пересечение в 0,0) ─────────
#_parts: base (вся стрела), dark (левые грани), light (правые грани)
ARROW_BASE = [poly([TIP, BARB, BASE, (-BASE[0], BASE[1]), (-BARB[0], BARB[1])]),
              poly([(-SHAFT_HW, BASE[1]), (SHAFT_HW, BASE[1]), (SHAFT_HW, ARROW_TAIL), (-SHAFT_HW, ARROW_TAIL)])]
ARROW_DARK = [poly([TIP, (-BARB[0], BARB[1]), (-BASE[0], BASE[1]), (0, BASE[1])])]
ARROW_LIGHT = [poly([TIP, BARB, BASE, (0, BASE[1])]),
               poly([(0.7, BASE[1]), (SHAFT_HW, BASE[1]), (SHAFT_HW, ARROW_TAIL), (0.7, ARROW_TAIL)])]
ARROW_DARK.append(poly([(-SHAFT_HW, BASE[1]), (-1.5, BASE[1]), (-1.5, ARROW_TAIL), (-SHAFT_HW, ARROW_TAIL)]))
for y0, y1, out in FLETCH:
    ARROW_BASE.append(poly([(-SHAFT_HW, y0), (-out, y1 - 3.5), (-out * 0.62, y1), (-SHAFT_HW, y1 - 5.5)]))
    ARROW_BASE.append(poly([(SHAFT_HW, y0), (out, y1 - 3.5), (out * 0.62, y1), (SHAFT_HW, y1 - 5.5)]))
    ARROW_DARK.append(poly([(-SHAFT_HW, y0), (-out, y1 - 3.5), (-out * 0.62, y1), (-SHAFT_HW, y1 - 5.5)]))
    ARROW_LIGHT.append(poly([(SHAFT_HW, y0), (out, y1 - 3.5), (out * 0.62, y1), (SHAFT_HW, y1 - 5.5)]))
# Узел на пересечении стрел — маленький ромб
KNOT_D = poly([(0, -8.5), (8.5, 0), (0, 8.5), (-8.5, 0)])
KNOT_DARK = poly([(0, -8.5), (-8.5, 0), (0, 0), (0, 8.5)])
KNOT_LIGHT = poly([(0, -8.5), (8.5, 0), (0, 0)])


def bake(parts, deg: float):
    """Повернуть набор контуров на deg° вокруг (0,0) и слить в один path."""
    out = []
    for d in parts:
        nums = [float(t) for t in d.replace('M', ' ').replace('L', ' ').replace('Z', ' ').split()]
        pts = list(zip(nums[0::2], nums[1::2]))
        out.append(poly([rot(x, y, deg) for x, y in pts]))
    return ''.join(out)


ARROWS_BAKED = {fmt(a): bake(ARROW_BASE, a) for a in ARROW_ANGLES}
ARROWS_DARK = {fmt(a): bake(ARROW_DARK, a) for a in ARROW_ANGLES}
ARROWS_LIGHT = {fmt(a): bake(ARROW_LIGHT, a) for a in ARROW_ANGLES}
STAR_BASE_D = ''.join(poly(star_points(x, y)) for x, y in STARS)
STAR_DARK_D = ''.join(poly(star_half(x, y, -1)) for x, y in STARS)
STAR_LIGHT_D = ''.join(poly(star_half(x, y, 1)) for x, y in STARS)

EMBLEM_TOP = min(y for x, y in STARS) - STAR_RO
EMBLEM_BOTTOM = ARROW_TAIL
GOLD_Y0, GOLD_Y1 = EMBLEM_TOP, EMBLEM_BOTTOM


def grad_stops(stops):
    return ''.join(f'<stop offset="{o * 100:.0f}%" stop-color="{c}"/>' for o, c in stops)


def emblem_group(fill='url(#gold)', shade=True, gid='gold', opacity=None):
    """<g> эмблемы с двухтоновыми гранями. fill — цвет или градиент."""
    g = [f'<g transform="translate(0,{fmt(EMBLEM_SHIFT)})" fill="{fill}"']
    if opacity is not None:
        g.append(f' opacity="{opacity}"')
    g.append('>')
    g.append(f'<path d="{STAR_BASE_D}{"".join(ARROWS_BAKED.values())}{KNOT_D}"/>')
    if shade:
        g.append(f'<g fill="#000" opacity="0.17"><path d="{STAR_DARK_D}{"".join(ARROWS_DARK.values())}{KNOT_DARK}"/></g>')
        g.append(f'<g fill="#fff" opacity="0.30"><path d="{STAR_LIGHT_D}{"".join(ARROWS_LIGHT.values())}{KNOT_LIGHT}"/></g>')
    g.append('</g>')
    return ''.join(g)


DEFS = f'''<defs>
<linearGradient id="gold" x1="0" y1="{fmt(GOLD_Y0 + EMBLEM_SHIFT)}" x2="0" y2="{fmt(GOLD_Y1 + EMBLEM_SHIFT)}" gradientUnits="userSpaceOnUse">{grad_stops(GOLD_STOPS)}</linearGradient>
<radialGradient id="disc" cx="50%" cy="36%" r="72%">{grad_stops(GREEN_STOPS)}</radialGradient>
<linearGradient id="rim" x1="0" y1="-{fmt(RIM_R)}" x2="0" y2="{fmt(RIM_R)}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#FFE98A"/><stop offset="0.5" stop-color="{GOLD}"/><stop offset="1" stop-color="#B57A05"/></linearGradient>
<linearGradient id="sheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.16"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
</defs>'''

VIEWBOX = '-360 -360 720 720'
SVG_OPEN = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{VIEWBOX}" role="img" aria-label="Адыгэ">'


def badge(ring=True):
    inner = f'<circle r="{fmt(BADGE_R)}" fill="url(#disc)"/>'
    if ring:
        inner += f'<circle r="{fmt(RIM_R)}" fill="none" stroke="url(#rim)" stroke-width="6"/>'
        inner += f'<circle r="{fmt(RIM_R - 8)}" fill="none" stroke="#032" stroke-opacity="0.18" stroke-width="2"/>'
    inner += f'<ellipse cx="0" cy="-175" rx="250" ry="165" fill="url(#sheen)" opacity="0.6"/>'
    inner += emblem_group()
    return f'{SVG_OPEN}<title>Адыгэ — 12 звёзд и три стрелы</title>{DEFS}{inner}</svg>\n'


def mono(fill):
    defs = DEFS if fill.startswith('url(') else ''
    return f'{SVG_OPEN}<title>Адыгэ — 12 звёзд и три стрелы</title>{defs}{emblem_group(fill)}</svg>\n'


# ── Надпись «АДЫГЭ» контурами ────────────────────────────────────────────────
def wordmark_paths(cap=100.0, tracking=0.14):
    try:
        from fontTools.ttLib import TTFont
        from fontTools.pens.svgPathPen import SVGPathPen
        from fontTools.pens.transformPen import TransformPen
        from fontTools.pens.boundsPen import BoundsPen
    except ImportError:
        print('! fontTools не установлен — надпись «АДЫГЭ» пропущена (pip install fonttools brotli)')
        return None
    font_path = os.path.join(ROOT, 'clients', 'tv', 'node_modules', '@fontsource', 'philosopher', 'files',
                             'philosopher-cyrillic-700-normal.woff2')
    if not os.path.exists(font_path):
        print(f'! нет шрифта {font_path} — сначала pnpm install')
        return None
    font = TTFont(font_path)
    gs = font.getGlyphSet()
    cmap = font.getBestCmap()
    cap_h = font['OS/2'].sCapHeight or 700
    scale = cap / cap_h
    text = 'АДЫГЭ'
    advances = [gs[cmap[ord(ch)]].width for ch in text]
    gap = tracking * cap
    total = sum(advances) * scale + gap * (len(text) - 1)
    x = -total / 2
    letters = []
    for ch, adv in zip(text, advances):
        gn = cmap[ord(ch)]
        bp = BoundsPen(gs)
        gs[gn].draw(bp)
        xmin = bp.bounds[0] if bp.bounds else 0
        # Каждая буква центрируется в своейadvance-позиции — так межбуквенный свет ровный
        pen = SVGPathPen(gs, ntos=lambda v: fmt(v))
        gs[gn].draw(TransformPen(pen, (scale, 0, 0, -scale, x - xmin * scale, 0)))
        letters.append({'ch': ch, 'd': pen.getCommands(), 'x': x, 'w': adv * scale,
                        'left': (x - xmin * scale)})
        x += adv * scale + gap
    return {'letters': letters, 'width': total, 'cap': cap, 'tracking': tracking}


def tagline_path(cap=100.0, tracking=0.22):
    """Подпись «ГОРНЫЙ АУЛ · ПЛАТФОРМА ИГР» — Golos Text 500 контурами.
    Разделитель рисуется кружком (знака «·» нет в подмножестве шрифта)."""
    try:
        from fontTools.ttLib import TTFont
        from fontTools.pens.svgPathPen import SVGPathPen
        from fontTools.pens.transformPen import TransformPen
    except ImportError:
        return None
    font_path = os.path.join(ROOT, 'clients', 'tv', 'node_modules', '@fontsource', 'golos-text', 'files',
                             'golos-text-cyrillic-500-normal.woff2')
    if not os.path.exists(font_path):
        return None
    font = TTFont(font_path)
    gs = font.getGlyphSet()
    cmap = font.getBestCmap()
    cap_h = font['OS/2'].sCapHeight or 700
    scale = cap / cap_h

    def run(text):
        parts, width = [], 0.0
        for ch in text:
            gn = cmap.get(ord(ch))
            w = (gs[gn].width if gn else 0.35 * cap_h) * scale
            if gn and ch != ' ':
                pen = SVGPathPen(gs, ntos=lambda v: fmt(v))
                gs[gn].draw(TransformPen(pen, (scale, 0, 0, -scale, width, 0)))
                parts.append(pen.getCommands())
            width += w + tracking * cap
        return ''.join(parts), width - tracking * cap

    left, wl = run('ГОРНЫЙ АУЛ')
    right, wr = run('ПЛАТФОРМА ИГР')
    dot_gap = 0.55 * cap
    total = wl + wr + 2 * dot_gap
    x0 = -total / 2
    d = f'<path d="{left}" transform="translate({fmt(x0)} 0)"/>' \
        f'<circle cx="{fmt(x0 + wl + dot_gap)}" cy="{-cap * 0.36}" r="{fmt(cap * 0.11)}"/>' \
        f'<path d="{right}" transform="translate({fmt(x0 + wl + 2 * dot_gap)} 0)"/>'
    return {'d': d, 'width': total, 'cap': cap}


def lockup(dark=True):
    """Значок + «АДЫГЭ» + подпись. dark — для тёмных фонов (золото), иначе зеленью для светлых."""
    wm = wordmark_paths(cap=150)
    if wm is None:
        return badge()
    word_fill = 'url(#gold)' if dark else 'url(#wordGreen)'
    sub_fill = '#D9B24C' if dark else '#5B6B80'
    cap = wm['cap']
    word_y = 862
    badge_inner = badge()[len(SVG_OPEN):badge().index('</svg>')]
    badge_inner = badge_inner.replace('<title>Адыгэ — 12 звёзд и три стрелы</title>', '')
    letters = ''.join(f'<path d="{l["d"]}"/>' for l in wm['letters'])
    sub = tagline_path(cap=30)
    sub_svg = ''
    if sub:
        sub_svg = f'<g transform="translate(600 {word_y + 92})" fill="{sub_fill}">{sub["d"]}</g>'
    word_defs = (f'<linearGradient id="wordGreen" x1="0" y1="{-cap}" x2="0" y2="0" gradientUnits="userSpaceOnUse">'
                 f'<stop offset="0" stop-color="#15924F"/><stop offset="1" stop-color="#0A5E31"/></linearGradient>')
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 1000" role="img" aria-label="Адыгэ">'
            f'<title>Адыгэ — 12 звёзд и три стрелы</title>'
            f'{DEFS}{word_defs}'
            f'<g transform="translate(600 380)">{badge_inner}</g>'
            f'<g transform="translate(600 {word_y})" fill="{word_fill}">{letters}</g>'
            f'{sub_svg}</svg>\n')


# ── shared/src/brand/logo.ts ─────────────────────────────────────────────────
def ts_num(v: float) -> str:
    return fmt(v)


def logo_ts(wm):
    import json
    stars = ',\n'.join(
        '  { x: %s, y: %s, d: %s, dark: %s, light: %s }' % (
            fmt(x), fmt(y), json.dumps(poly(star_points(x, y))),
            json.dumps(poly(star_half(x, y, -1))), json.dumps(poly(star_half(x, y, 1))))
        for x, y in STARS)
    arrows = ', '.join(
        '{ angle: %d, d: %s, dark: %s, light: %s }' % (
            int(a), json.dumps(ARROWS_BAKED[fmt(a)]), json.dumps(ARROWS_DARK[fmt(a)]), json.dumps(ARROWS_LIGHT[fmt(a)]))
        for a in ARROW_ANGLES)
    letters = '[]'
    width = 0
    if wm:
        letters = ',\n'.join(
            '  { ch: %s, d: %s, x: %s, w: %s }' % (
                json.dumps(l['ch']), json.dumps(l['d']), fmt(l['x']), fmt(l['w']))
            for l in wm['letters'])
        width = wm['width']
    cap = int(wm['cap']) if wm else 100
    J = lambda v: json.dumps(v)
    return f"""// Сгенерировано design/logo/make-logo.py — не править руками.
// Геометрия логотипа «Адыгэ»: 12 звёзд дугой и три скрещённые стрелы (флаг Адыгеи).
// Координаты эмблемы: пересечение стрел = (0,0), остриё вверх; значок — круг радиуса
// {int(BADGE_R)} в кадре 720×720. Общие данные для компонентов Brand и заставки.

export const LOGO_GREEN = '{GREEN}';
export const LOGO_GOLD = '{GOLD}';
export const LOGO_VIEWBOX = '{VIEWBOX}';
export const LOGO_BADGE_R = {int(BADGE_R)};
export const LOGO_RIM_R = {int(RIM_R)};
/** Сдвиг эмблемы вниз: её визуальный центр совпадает с центром диска */
export const LOGO_EMBLEM_SHIFT = {int(EMBLEM_SHIFT)};

/** Золото и зелень логотипа: [смещение 0..1, цвет] */
export const LOGO_GOLD_STOPS: Array<[number, string]> = {J([[round(o, 2), c] for o, c in GOLD_STOPS])};
export const LOGO_GREEN_STOPS: Array<[number, string]> = {J([[round(o, 2), c] for o, c in GREEN_STOPS])};

export const STAR_RO = {fmt(STAR_RO)};
export const STAR_RI = {fmt(STAR_RI)};
/** Звезда с центром (0,0), остриём вверх */
export const STAR_LOCAL_D = {J(poly(star_points(0, 0)))};
export const STAR_LOCAL_DARK_D = {J(poly(star_half(0, 0, -1)))};
export const STAR_LOCAL_LIGHT_D = {J(poly(star_half(0, 0, 1)))};

/** 12 звёзд: 3 внутренних и 9 по внешней дуге (слева направо); контуры — в координатах эмблемы */
export const LOGO_STARS: Array<{{ x: number; y: number; d: string; dark: string; light: string }}> = [
{stars}
];

/** Углы стрел в градусах: две диагональные и вертикальная */
export const LOGO_ARROW_ANGLES: number[] = {J([int(a) for a in ARROW_ANGLES])};
/** Остриё и конец древка стрелы по её оси (локальные координаты, остриё вверх) */
export const ARROW_TIP_Y = {int(ARROW_TIP)};
export const ARROW_TAIL_Y = {int(ARROW_TAIL)};
/** Три стрелы в координатах эмблемы — поворот уже «запечён» в контур */
export const LOGO_ARROWS: Array<{{ angle: number; d: string; dark: string; light: string }}> = [{arrows}];
/** Стрела в локальных координатах (пересечение в 0,0) — для полёта в заставке */
export const ARROW_LOCAL_D = {J(''.join(ARROW_BASE))};
/** Узел-ромб на пересечении стрел */
export const KNOT_D = {J(KNOT_D)};
export const KNOT_DARK_D = {J(KNOT_DARK)};
export const KNOT_LIGHT_D = {J(KNOT_LIGHT)};

/** Эмблема целиком (статичный знак): база, тёмные и светлые грани */
export const LOGO_EMBLEM_D = {J(STAR_BASE_D + ''.join(ARROWS_BAKED.values()) + KNOT_D)};
export const LOGO_EMBLEM_DARK_D = {J(STAR_DARK_D + ''.join(ARROWS_DARK.values()) + KNOT_DARK)};
export const LOGO_EMBLEM_LIGHT_D = {J(STAR_LIGHT_D + ''.join(ARROWS_LIGHT.values()) + KNOT_LIGHT)};

/** Границы эмблемы по вертикали (для градиента золота) */
export const EMBLEM_TOP = {fmt(EMBLEM_TOP)};
export const EMBLEM_BOTTOM = {fmt(ARROW_TAIL)};

/** Надпись «АДЫГЭ» контурами (Philosopher Bold): высота заглавных {cap}, центр по x = 0, базовая линия y = 0 */
export const WORDMARK_LETTERS: Array<{{ ch: string; d: string; x: number; w: number }}> = [
{letters}
];
export const WORDMARK_WIDTH = {fmt(width)};
export const WORDMARK_CAP = {cap};
"""

def write(path, content):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(content)
    print('→', os.path.relpath(path, ROOT))


def main():
    wm = wordmark_paths()
    write(os.path.join(OUT, 'adyge-logo.svg'), badge())
    write(os.path.join(OUT, 'adyge-logo-flat.svg'), badge(ring=False))
    write(os.path.join(OUT, 'adyge-emblem-gold.svg'), mono('url(#gold)'))
    write(os.path.join(OUT, 'adyge-emblem-gold-flat.svg'), mono(GOLD))
    write(os.path.join(OUT, 'adyge-emblem-green.svg'), mono(GREEN))
    write(os.path.join(OUT, 'adyge-logo-lockup-dark.svg'), lockup(True))
    write(os.path.join(OUT, 'adyge-logo-lockup-light.svg'), lockup(False))
    write(os.path.join(ROOT, 'shared', 'src', 'brand', 'logo.ts'), logo_ts(wm))
    for c in ('tv', 'play', 'admin'):
        write(os.path.join(ROOT, 'clients', c, 'public', 'adyge-logo.svg'), badge())
        write(os.path.join(ROOT, 'clients', c, 'public', 'favicon.svg'), badge(ring=False))
    print('Готово. Иконки Android: python3 scripts/apk-icons.py')


if __name__ == '__main__':
    main()
