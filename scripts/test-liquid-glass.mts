// «Жидкое стекло»: конфиг, переменные, карта линзы, качество по устройству и сохранение
// профилей на сервере. Запуск: pnpm test:glass
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, '.test-tmp', 'liquid-glass');
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(TMP, { recursive: true });
process.env.DATA_DIR = TMP;
process.env.DB_PATH = path.join(TMP, 'adyge.db');

const cfg = await import('../shared/src/liquid-glass/config.ts');
const css = await import('../shared/src/liquid-glass/css.ts');
const rt = await import('../shared/src/liquid-glass/runtime.ts');
const srv = await import('../server/src/admin/appearance-settings.ts');

let passed = 0, failed = 0;
function ok(name: string, cond: boolean) {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name); }
}
const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

console.log('== Жидкое стекло: разбор конфигурации ==');
const d = cfg.resolveGlass(null);
ok('по умолчанию включено', d.enabled === true);
ok('по умолчанию пресет default', d.preset === 'default');
ok('мусор не ломает', eq(cfg.resolveGlass({ opacity: 'x', blur: {}, enabled: 'yes', quality: 7 }), { ...d, enabled: true, quality: 'auto' }));
ok('числа ограничены диапазоном', cfg.resolveGlass({ blur: 999, opacity: -5, motion: 99 }).blur === 40 && cfg.resolveGlass({ opacity: -5 }).opacity === 0.05 && cfg.resolveGlass({ motion: 99 }).motion === 2);
ok('строки-числа принимаются (из input)', cfg.resolveGlass({ blur: '22' }).blur === 22);
ok('выключение', cfg.resolveGlass({ enabled: false }, d).enabled === false);
ok('неизвестный пресет игнорируется', cfg.resolveGlass({ preset: 'nope' }).preset === 'default');
const cry = cfg.resolveGlass({ preset: 'crystal' });
ok('пресет применяется', cry.opacity === 0.16 && cry.refraction === 0.75 && cry.preset === 'crystal');
ok('явное поле поверх пресета', cfg.resolveGlass({ preset: 'crystal', blur: 33 }).blur === 33);
ok('пресет не трогает служебные поля', cfg.resolveGlass({ preset: 'crystal', enabled: false, reactive: false, quality: 'low' }).enabled === false);
ok('applyGlassPreset ставит id', cfg.applyGlassPreset({ ...d }, 'smoky').preset === 'smoky');
ok('база: серверный профиль → тема перекрывает', cfg.resolveGlass({ opacity: 0.7 }, cfg.resolveGlass({ blur: 30 })).blur === 30 && cfg.resolveGlass({ opacity: 0.7 }, cfg.resolveGlass({ blur: 30 })).opacity === 0.7);
ok('glassEquals', cfg.glassEquals(d, { ...d }) && !cfg.glassEquals(d, { ...d, blur: 1 }) && cfg.glassEquals(null, null) && !cfg.glassEquals(null, d));

console.log('== Устройство и качество ==');
ok('Chrome на ноутбуке — chromium, не мобильный', rt.detectDevice({ navigator: { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36' } as any, innerWidth: 1920 }).mobile === false);
ok('Android — мобильный', cfg.detectMobile(5, 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/130.0 Mobile Safari/537.36', 412));
ok('iPhone — не Chromium', cfg.detectChromium('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1') === false);
ok('Firefox — не Chromium', cfg.detectChromium('Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0') === false);
ok('Edge через userAgentData — Chromium', cfg.detectChromium('', [{ brand: 'Microsoft Edge' }, { brand: 'Chromium' }]) === true);
ok('auto: ноутбук → high', cfg.resolveQuality('auto', { chromium: true, mobile: false }) === 'high');
ok('auto: телефон → medium', cfg.resolveQuality('auto', { chromium: true, mobile: true }) === 'medium');
ok('auto: не Chromium → medium', cfg.resolveQuality('auto', { chromium: false, mobile: false }) === 'medium');
ok('явное качество не меняется', cfg.resolveQuality('low', { chromium: true, mobile: false }) === 'low');

console.log('== CSS-переменные ==');
const dark = { cardBg: '#12172e', textColor: '#e8ecf5', accent: '#22d3ee' };
const vHigh = css.glassVars(d, dark, 'high');
const vMed = css.glassVars(d, dark, 'medium');
const vLow = css.glassVars(d, dark, 'low');
ok('high: линза + размытие + насыщенность + яркость', vHigh['--lg-backdrop'] === 'url(#lg-refract) blur(16px) saturate(170%) brightness(104%)');
ok('medium: без линзы', vMed['--lg-backdrop'] === 'blur(16px) saturate(170%) brightness(104%)' && vMed['--lg-backdrop-css'] === vMed['--lg-backdrop']);
ok('low: без backdrop-filter', vLow['--lg-backdrop'] === 'none' && vLow['--lg-backdrop-css'] === 'none');
ok('low: подложка плотнее для читаемости', parseFloat(vLow['--lg-tint'].split(',')[3]) > parseFloat(vHigh['--lg-tint'].split(',')[3]));
ok('подложка auto — цвет карточки темы', vHigh['--lg-tint'].startsWith('rgba(18,23,46,'));
ok('свой оттенок подложки', css.glassVars({ ...d, tint: '#ff0000' }, dark, 'high')['--lg-tint'].startsWith('rgba(255,0,0,'));
ok('свой id фильтра', css.glassVars(d, dark, 'high', 'lg-preview-play')['--lg-backdrop'].startsWith('url(#lg-preview-play)'));
ok('без преломления и ряби — линза не подключается', !css.glassVars({ ...d, refraction: 0, ripple: 0 }, dark, 'high')['--lg-backdrop'].includes('url('));
ok('жизнь 0 — длительность 0', css.glassVars({ ...d, motion: 0 }, dark, 'medium')['--lg-dur'] === '0s');
ok('жизнь 2 — вдвое быстрее', css.glassVars({ ...d, motion: 2 }, dark, 'medium')['--lg-dur'] === '8s');
ok('светлая тема — белая подложка', css.glassVars(d, { cardBg: '#ffffff', textColor: '#17233a' }, 'medium')['--lg-tint'].startsWith('rgba(255,255,255,'));
ok('светлая тема — яркая кромка', parseFloat(css.glassVars(d, { textColor: '#17233a' }, 'medium')['--lg-border'].split(',')[3]) > parseFloat(vHigh['--lg-border'].split(',')[3]));
ok('rim: 6 внутренних кромок + 2 внешние тени', (vHigh['--lg-rim'].match(/inset/g) || []).length === 6 && vHigh['--lg-rim'].split(/,(?![^(]*\))/).filter(s => !s.includes('inset')).length === 2);
ok('коэффициенты линзы', eq(css.lensScales({ ...d, refraction: 1, ripple: 1, chromatic: 1 }), { edge: 64, ripple: 14, chromatic: 0.5 }));
ok('зерно — data URI', css.GLASS_GRAIN_DATA_URI.startsWith('url("data:image/svg+xml') && css.GLASS_GRAIN_DATA_URI.includes('feTurbulence'));

const cssText = css.LIQUID_GLASS_CSS;
ok('CSS: скобки сбалансированы', (cssText.match(/{/g) || []).length === (cssText.match(/}/g) || []).length);
ok('CSS: слои .lg, ::before, ::after', /\.lg \{/.test(cssText) && /\.lg::before/.test(cssText) && /\.lg::after/.test(cssText));
ok('CSS: анимации и reduced-motion', /@keyframes lg-sheen/.test(cssText) && /@keyframes lg-breathe/.test(cssText) && /prefers-reduced-motion/.test(cssText));
ok('CSS: правила только при data-lg="on"', !/(^|\n)(?!\s*@)[^@\n]*\.(lg)\b[^{]*\{/.test(cssText.replace(/\[data-lg="on"\][^{]*\{/g, '')));
ok('CSS: мягкий вариант без линзы', /\.lg--soft::before[\s\S]*?backdrop-filter: var\(--lg-backdrop-css/.test(cssText));

console.log('== Карта линзы (feDisplacementMap) ==');
const N = 64;
const map = rt.buildLensMap(N);
ok('размер', map.data.length === N * N * 4);
const px = (x: number, y: number) => Array.from(map.data.slice((y * N + x) * 4, (y * N + x) * 4 + 3));
ok('центр нейтрален', eq(px(N / 2, N / 2), [128, 128, 0]));
ok('глубина от кромки нейтральна', eq(px(N / 2, Math.round(N * 0.3)), [128, 128, 0]) && eq(px(Math.round(N * 0.3), N / 2), [128, 128, 0]));
const left = px(1, N / 2), right = px(N - 2, N / 2), top = px(N / 2, 1), bottom = px(N / 2, N - 2);
ok('левая кромка смотрит вправо (к центру)', left[0] > 128 && left[1] === 128);
ok('правая кромка смотрит влево', right[0] < 128 && right[1] === 128);
ok('верхняя кромка смотрит вниз', top[1] > 128 && top[0] === 128);
ok('нижняя кромка смотрит вверх', bottom[1] < 128 && bottom[0] === 128);
ok('симметрия по горизонтали', left[0] - 128 === 128 - right[0]);
ok('сила падает от кромки внутрь', Math.abs(px(1, N / 2)[0] - 128) > Math.abs(px(6, N / 2)[0] - 128) && Math.abs(px(6, N / 2)[0] - 128) > Math.abs(px(14, N / 2)[0] - 128));
ok('углы скруглены: в самом углу нейтраль (снаружи формы)', eq(px(0, 0), [128, 128, 0]));
ok('непрозрачность 255 везде', map.data.every((v, i) => i % 4 !== 3 || v === 255));

console.log('== Цвета ==');
ok('parseColor: hex/rgb/rgba', eq(cfg.parseColor('#ff8000'), { r: 255, g: 128, b: 0, a: 1 }) && eq(cfg.parseColor('#ff800080'), { r: 255, g: 128, b: 0, a: 128 / 255 }) && eq(cfg.parseColor('rgb(1, 2, 3)'), { r: 1, g: 2, b: 3, a: 1 }) && eq(cfg.parseColor('rgba(1,2,3,0.5)'), { r: 1, g: 2, b: 3, a: 0.5 }));
ok('parseColor: #abc и мусор', eq(cfg.parseColor('#abc'), { r: 170, g: 187, b: 204, a: 1 }) && cfg.parseColor('red') === null && cfg.parseColor('') === null);
ok('luminance: белое светлее тёмного', cfg.luminance(cfg.parseColor('#ffffff')!) === 1 && cfg.luminance(cfg.parseColor('#000000')!) === 0);
ok('glassTint: тёмная тема без карточки — тёмная подложка', cfg.glassTint(d, {}).b === 46);
ok('glassTint: светлая тема без карточки — белая', cfg.glassTint(d, { textColor: '#17233a' }).r === 255);

console.log('== Сервер: профили оформления ==');
const p0 = srv.getGlassProfiles();
ok('профили по умолчанию: play/tv/admin включены', p0.play.enabled && p0.tv.enabled && p0.admin.enabled);
ok('ТВ по умолчанию сильнее преломление', p0.tv.refraction > p0.play.refraction);
const adminId = Number((await import('../server/src/db/db.ts')).db.prepare("INSERT INTO users (nickname, status, created_at) VALUES ('admin_glass', 'active', ?)").run(Date.now()).lastInsertRowid);
const p1 = srv.saveGlassProfiles({ play: { enabled: false, blur: 999 }, tv: { preset: 'crystal' } }, adminId);
ok('сохранение: play выключен, blur ограничен', p1.play.enabled === false && p1.play.blur === 40);
ok('сохранение: tv взял пресет (старые значения не перекрывают)', p1.tv.preset === 'crystal' && p1.tv.refraction === 0.75 && p1.tv.opacity === 0.16);
const p2 = srv.saveGlassProfiles({ tv: { preset: 'crystal', blur: 30 } }, adminId);
ok('сохранение: поле патча поверх пресета', p2.tv.preset === 'crystal' && p2.tv.blur === 30 && p2.tv.refraction === 0.75);
ok('сохранение: admin не тронут', eq(p1.admin, p0.admin));
ok('профили читаются обратно из БД', eq(srv.getGlassProfiles(), p2));
ok('мусор в сохранении не проходит', srv.saveGlassProfiles({ play: 'garbage', admin: { opacity: 'nope' } }, adminId).play.enabled === false);
const pub = srv.appearancePublic();
ok('публичный ответ: glass + meta', pub.glass && pub.meta.ranges.blur.max === 40 && pub.meta.presets.length === 6 && pub.meta.qualities.length === 4);
ok('аудит записан', ((await import('../server/src/db/db.ts')).db.prepare("SELECT COUNT(*) AS n FROM admin_audit_log WHERE action = 'appearance_glass_change'").get() as any).n >= 2);

console.log(`\nИтого: ${passed} пройдено, ${failed} провалено`);
process.exit(failed ? 1 : 0);
