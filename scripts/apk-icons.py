#!/usr/bin/env python3
"""Иконки Android-приложения из логотипа (design/logo/adyge-logo.svg).
Запуск: python3 scripts/apk-icons.py   (нужны cairosvg и Pillow)
Результат: android/app/src/main/res/mipmap-*/ic_launcher*.png и adaptive-icon foreground."""
import io, os, sys
import cairosvg
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOGO = os.path.join(ROOT, 'design', 'logo', 'adyge-logo.svg')
RES = os.path.join(ROOT, 'android', 'app', 'src', 'main', 'res')
DARK, GREEN = (11, 13, 18, 255), (11, 107, 58, 255)

def logo(size):
    png = cairosvg.svg2png(url=LOGO, output_width=size, output_height=size)
    return Image.open(io.BytesIO(png)).convert('RGBA')

def tile(size, bg, disc_ratio, round_=False):
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    if bg:
        tile_bg = Image.new('RGBA', (size, size), bg)
        img.paste(tile_bg, (0, 0))
    disc = logo(int(size * disc_ratio))
    off = (size - disc.width) // 2
    img.alpha_composite(disc, (off, off))
    if round_:
        mask = Image.new('L', (size, size), 0)
        ImageDraw.Draw(mask).ellipse((0, 0, size, size), fill=255)
        img.putalpha(mask)
    return img

DENSITIES = {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}
for name, px in DENSITIES.items():
    d = os.path.join(RES, f'mipmap-{name}')
    os.makedirs(d, exist_ok=True)
    # обычная иконка: тёмная плитка, знак на 92%
    tile(px, DARK, 0.92).save(os.path.join(d, 'ic_launcher.png'))
    # круглая: зелёная плитка, знак на 70% (вписан в круг)
    tile(px, GREEN, 0.70, round_=True).save(os.path.join(d, 'ic_launcher_round.png'))
    print('✓', name, px)

# adaptive icon: прозрачный foreground 108dp со знаком в безопасной зоне (~62%)
fg_dir = os.path.join(RES, 'mipmap-xxxhdpi')
tile(432, None, 0.60).save(os.path.join(fg_dir, 'ic_launcher_foreground.png'))
print('✓ adaptive foreground 432')
print('Готово:', RES)
