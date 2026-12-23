// ─── Редкости достижений (5 уровней) ─────────────────────────────────────────
// Кавказская шкала: от «Тропы новичка» до «Предания нартов».

export interface AchRarityDef {
  code: string;
  name: string;
  color: string;
  glow: string;
  /** Награда в жьгъе по умолчанию (админка может менять для каждого достижения) */
  defaultReward: number;
  sortOrder: number;
}

export const ACH_RARITIES: AchRarityDef[] = [
  { code: 'common',    name: 'Тропа новичка',    color: '#94a3b8', glow: '#94a3b866', defaultReward: 50,   sortOrder: 1 },
  { code: 'rare',      name: 'Слава аула',       color: '#60a5fa', glow: '#60a5fa66', defaultReward: 150,  sortOrder: 2 },
  { code: 'epic',      name: 'Песня джигита',    color: '#a855f7', glow: '#a855f766', defaultReward: 400,  sortOrder: 3 },
  { code: 'legendary', name: 'Легенда гор',      color: '#f59e0b', glow: '#f59e0b88', defaultReward: 1000, sortOrder: 4 },
  { code: 'mythic',    name: 'Предание нартов',  color: '#f0abfc', glow: '#f0abfc99', defaultReward: 2500, sortOrder: 5 },
];

export function achRarityByCode(code: string): AchRarityDef {
  return ACH_RARITIES.find(r => r.code === code) || ACH_RARITIES[0];
}
