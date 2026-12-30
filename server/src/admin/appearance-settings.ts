import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../auth/middleware.ts';
import { setSetting, db, now } from '../db/db.ts';
import { resolveGlass, applyGlassPreset, GLASS_DEFAULTS, GLASS_PRESETS, GLASS_QUALITIES, GLASS_RANGES, type LiquidGlassConfig, type GlassPresetId } from '../../../shared/src/liquid-glass/config.ts';

// ─── «Жидкое стекло»: общие настройки оформления ────────────────────────────────
// Хранятся одной JSON-записью в system_settings (ключ appearance.glass) с профилями
// по клиентам: play (телефон), tv (ТВ), admin (админка). Клиенты читают их через
// публичный GET /api/settings/appearance; тема игрока (предмет «тема») может
// перекрыть профиль play своим полем previewConfig.glass.

export const APPEARANCE_KEY = 'appearance.glass';

export interface GlassProfiles { play: LiquidGlassConfig; tv: LiquidGlassConfig; admin: LiquidGlassConfig; }

export function getGlassProfiles(): GlassProfiles {
  const row = db.prepare('SELECT value_json FROM system_settings WHERE key = ?').get(APPEARANCE_KEY) as { value_json: string } | undefined;
  let raw: any = null;
  if (row) { try { raw = JSON.parse(row.value_json); } catch { raw = null; } }
  return {
    play: resolveGlass(raw?.play, GLASS_DEFAULTS),
    tv: resolveGlass(raw?.tv, { ...GLASS_DEFAULTS, refraction: 0.55, sheen: 0.55, blur: 18 }),
    admin: resolveGlass(raw?.admin, { ...GLASS_DEFAULTS, opacity: 0.38, blur: 18, sheen: 0.45, refraction: 0.35 }),
  };
}

export function saveGlassProfiles(patch: Record<string, unknown>, adminId: number): GlassProfiles {
  const cur = getGlassProfiles();
  const next: GlassProfiles = { ...cur };
  for (const k of ['play', 'tv', 'admin'] as const) {
    const part = patch[k];
    if (!part || typeof part !== 'object') continue;
    const p = part as Record<string, unknown>;
    // если в патче есть пресет — сначала применяем его к текущему профилю, затем остальные поля патча;
    // иначе старые значения «перекрыли» бы пресет и он бы не подействовал
    const afterPreset = typeof p.preset === 'string' && GLASS_PRESETS.some(x => x.id === p.preset) ? applyGlassPreset(cur[k], p.preset as GlassPresetId) : cur[k];
    next[k] = resolveGlass({ ...afterPreset, ...p });
  }
  setSetting(APPEARANCE_KEY, next, adminId);
  db.prepare(`
    INSERT INTO admin_audit_log (admin_id, action, target_type, reason, before_json, after_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(adminId, 'appearance_glass_change', 'system', 'settings', JSON.stringify(cur), JSON.stringify(next), now());
  return next;
}

/** Публичные данные для клиентов: профили + справочники (диапазоны, пресеты) — чтобы не дублировать код */
export function appearancePublic() {
  return {
    glass: getGlassProfiles(),
    meta: {
      ranges: GLASS_RANGES,
      presets: GLASS_PRESETS.map(p => ({ id: p.id, name: p.name, description: p.description })),
      qualities: GLASS_QUALITIES,
    },
  };
}

const profile = z.object({}).passthrough();
const patchSchema = z.object({ play: profile.optional(), tv: profile.optional(), admin: profile.optional() });

export const appearanceSettingsRouter = Router();
appearanceSettingsRouter.use(requireAdmin);

appearanceSettingsRouter.get('/', (_req, res) => res.json(appearancePublic()));

appearanceSettingsRouter.patch('/', (req, res) => {
  const body = patchSchema.parse(req.body || {});
  const saved = saveGlassProfiles(body as Record<string, unknown>, req.adminUser!.userId);
  res.json({ ok: true, glass: saved });
});
