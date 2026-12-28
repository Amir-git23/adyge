// QA-засев: тестовые предметы/ключи/кейсы/лотерея для скриншотов.
// Всё с префиксом qa_ — удаляется scripts/qa-cleanup-shop.mjs после прогона.
// Запуск: node scripts/qa-seed-shop.mjs  (сервер должен быть запущен на :3000)
const BASE = 'http://localhost:3000';
let ck = '';
async function api(path, opts = {}, asAdmin = true) {
  const res = await fetch(`${BASE}${path}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', Cookie: ck, ...(opts.headers || {}) },
  });
  const raw = res.headers.getSetCookie?.() || [];
  if (raw.length) {
    const jar = {};
    for (const c of ck.split('; ')) { const i = c.indexOf('='); if (i > 0) jar[c.slice(0, i)] = c.slice(i + 1); }
    for (const c of raw) { const [pair] = c.split(';'); const i = pair.indexOf('='); jar[pair.slice(0, i)] = pair.slice(i + 1); }
    ck = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${path}: ${res.status} ${JSON.stringify(data)}`);
  return data;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  // 1) Админ
  await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ nickname: 'admin', pin: '4321' }) });
  const rarities = (await api('/api/admin/items/rarities')).rarities;
  const R = {};
  for (const r of rarities) R[r.code] = r.id;
  if (!R.common || !R.rare || !R.epic || !R.legendary || !R.mythic) {
    throw new Error('Редкости не залиты: ' + JSON.stringify(rarities));
  }

  const items = (await api('/api/admin/items?includeArchived=1')).items;
  const existing = new Map(items.map(i => [i.code, i]));

  async function ensureItem(def) {
    if (existing.has(def.code)) return existing.get(def.code);
    const res = await api('/api/admin/items', { method: 'POST', body: JSON.stringify(def) });
    return res.item;
  }

  // 2) Товары витрины (в магазине)
  const emote = await ensureItem({
    code: 'qa_emote_set', name: 'Горные эмоции', description: 'Набор эмоций для чата аула',
    category: 'cosmetic_emote', rarityId: R.rare, price: 120, sellPrice: 50, inShop: true,
    previewConfig: { emojis: ['😀', '😂', '🔥', '👏', '😮', '🤝'] },
  });
  const avatarA = await ensureItem({
    code: 'qa_avatar_cowboy', name: 'Пастух', description: 'Аватар горного пастуха',
    category: 'avatar', rarityId: R.common, price: 80, sellPrice: 30, inShop: true,
    previewConfig: { emoji: '🤠' },
  });
  const avatarB = await ensureItem({
    code: 'qa_avatar_wolf', name: 'Волк Таманского хребта', description: 'Дух горного волка',
    category: 'avatar', rarityId: R.epic, price: 450, sellPrice: 180, inShop: true,
    previewConfig: { emoji: '🐺' },
  });
  const titleA = await ensureItem({
    code: 'qa_title_khan', name: 'Титул «Хан гор»', description: 'Золотой титул владыки',
    category: 'title', rarityId: R.legendary, price: 900, sellPrice: 350, inShop: true,
    previewConfig: { text: 'Хан гор', color: '#facc15', glow: true },
  });
  const anim = await ensureItem({
    code: 'qa_anim_pulse', name: 'Пульс огня', description: 'Анимация профиля',
    category: 'cosmetic_animation', rarityId: R.common, price: 60, sellPrice: 20, inShop: true,
    previewConfig: { animationName: 'glow', duration: 1400, color: '#f59e0b' },
  });
  const keyGold = await ensureItem({
    code: 'qa_key_gold', name: 'Золотой ключ', description: 'Открывает Аульский кейс',
    category: 'key', rarityId: R.rare, price: 150, sellPrice: 60, inShop: true, soulbound: true,
    color: '#22d3ee',
  });
  const keyLotto = await ensureItem({
    code: 'qa_key_lotto', name: 'Ключ лотереи', description: 'Открывает Лотерею аула',
    category: 'key', rarityId: R.common, price: 90, sellPrice: 30, inShop: true, soulbound: true,
    color: '#f59e0b',
  });

  // 3) Призовые предметы (НЕ в магазине — только из кейсов)
  const prizeHorse = await ensureItem({
    code: 'qa_prize_horse', name: 'Золотой конь', description: 'Легендарный приз аула',
    category: 'avatar', rarityId: R.legendary, sellPrice: 400, inShop: false,
    previewConfig: { emoji: '🐴' },
  });
  const prizeSword = await ensureItem({
    code: 'qa_prize_sword', name: 'Меч аула', category: 'title', rarityId: R.epic,
    sellPrice: 200, inShop: false, previewConfig: { text: 'Меч аула', color: '#a855f7' },
  });
  const prizeCap = await ensureItem({
    code: 'qa_prize_cap', name: 'Папаха', category: 'avatar', rarityId: R.common,
    sellPrice: 25, inShop: false, previewConfig: { emoji: '🎩' },
  });
  const prizeStar = await ensureItem({
    code: 'qa_prize_star', name: 'Звезда гор', category: 'cosmetic_emote', rarityId: R.rare,
    sellPrice: 60, inShop: false, previewConfig: { emoji: '⭐' },
  });
  const prizeShield = await ensureItem({
    code: 'qa_prize_shield', name: 'Щит нартов', category: 'title', rarityId: R.rare,
    sellPrice: 80, inShop: false, previewConfig: { text: 'Щит нартов', color: '#3b82f6' },
  });
  const prizeMyth = await ensureItem({
    code: 'qa_prize_almast', name: 'Лик Альмаста', description: 'Мифический аватар снежного человека',
    category: 'avatar', rarityId: R.mythic, sellPrice: 1200, inShop: false,
    previewConfig: { emoji: '🧌' },
  });

  // 4) Кейс (за ключ) + лотерея (за жьгъэ)
  const cases = (await api('/api/admin/cases')).cases;
  const hasBox = cases.find(c => c.code === 'qa_box');
  const hasLotto = cases.find(c => c.code === 'qa_lotto');
  const tiers = [
    { rarityId: R.common, weight: 55 },
    { rarityId: R.rare, weight: 25 },
    { rarityId: R.epic, weight: 12 },
    { rarityId: R.legendary, weight: 6 },
    { rarityId: R.mythic, weight: 2 },
  ];
  const contents = [
    { itemId: prizeCap.id, rarityId: R.common, weight: 40 },
    { itemId: prizeShield.id, rarityId: R.rare, weight: 30 },
    { itemId: prizeStar.id, rarityId: R.rare, weight: 20 },
    { itemId: prizeSword.id, rarityId: R.epic, weight: 10 },
    { itemId: prizeHorse.id, rarityId: R.legendary, weight: 4 },
    { itemId: prizeMyth.id, rarityId: R.mythic, weight: 1 },
  ];
  if (!hasBox) {
    await api('/api/admin/cases', { method: 'POST', body: JSON.stringify({
      code: 'qa_box', name: 'Аульский кейс', description: 'Классический кейс с реликвиями аула',
      keyItemId: keyGold.id, kind: 'box', color: '#22d3ee',
      tiers, items: contents,
      pity: { minRarityId: R.legendary, thresholdN: 10 }, dailyLimit: 5,
    }) });
  }
  if (!hasLotto) {
    await api('/api/admin/cases', { method: 'POST', body: JSON.stringify({
      code: 'qa_lotto', name: 'Лотерея аула', description: 'Билет за жьгъэ — приз падает сразу',
      keyItemId: keyLotto.id, kind: 'lottery', ticketPrice: 50, color: '#f59e0b',
      tiers, items: contents,
      pity: { minRarityId: R.legendary, thresholdN: 10 }, dailyLimit: 5,
    }) });
  }

  // 5) QA-игрок: регистрация → 5000 жьгъэ → покупка обоих ключей
  ck = '';
  const reg = await api('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ nickname: 'QA_Игрок', pin: '1234', deviceId: 'qa-device-1' }),
  }, false).catch(e => null);
  if (!reg) {
    await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ nickname: 'QA_Игрок', pin: '1234', deviceId: 'qa-device-1' }) }, false);
  }
  const me = await api('/api/me', {}, false);
  const uid = me.user.id;
  ck = '';
  await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ nickname: 'admin', pin: '4321' }) });
  await api(`/api/admin/users/${uid}/currency`, { method: 'POST', body: JSON.stringify({ amount: 5000, reason: 'QA-начисление для скриншотов' }) });
  ck = '';
  await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ nickname: 'QA_Игрок', pin: '1234', deviceId: 'qa-device-1' }) }, false);
  for (const it of [keyGold, keyLotto, emote, avatarA, avatarB, titleA, anim]) {
    try {
      const d = await api('/api/shop');
      const shopItem = d.items.find(x => x.id === it.id);
      if (shopItem) await api('/api/shop/buy', { method: 'POST', body: JSON.stringify({ itemId: it.id, quantity: 1 }) }, false);
    } catch (e) { console.log(`  (покупка ${it.code}: ${e.message})`); }
  }

  console.log('QA-засев готов:');
  const meFinal = await api('/api/me', {}, false);
  console.log(`  игрок QA_Игрок id=${uid}, баланс ${meFinal.user.balance}`);
  const shopNow = await api('/api/shop', {}, false);
  console.log(`  товаров в витрине: ${shopNow.items.length}`);
  ck = '';
  await api('/api/admin/login', { method: 'POST', body: JSON.stringify({ nickname: 'admin', pin: '4321' }) });
  const casesNow = await api('/api/admin/cases', {}, true);
  console.log(`  кейсов: ${casesNow.cases.length}`);
}

main().catch(e => { console.error('SEED FAIL:', e.message); process.exit(1); });
