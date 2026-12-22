import { Router } from 'express';
import { z } from 'zod';
import { requireAdmin } from '../auth/middleware.ts';
import { db, now, getSetting, setSetting } from '../db/db.ts';
import { consumeConfirmation } from '../confirmation/codes.ts';

export const authSettingsRouter = Router();
authSettingsRouter.use(requireAdmin);

authSettingsRouter.get('/', (_req, res) => {
  res.json({
    mode: getSetting('auth.mode'),
    pinLength: getSetting('auth.pin_length'),
    passwordMin: getSetting('auth.password_min'),
    sessionTtlHours: getSetting('auth.session_ttl_hours'),
    maxFailed: getSetting('auth.max_failed'),
    lockMinutes: getSetting('auth.lock_minutes'),
    maxAccountsPerDevice: getSetting('auth.max_accounts_per_device'),
    requirePinChange: getSetting('auth.require_pin_change'),
  });
});

authSettingsRouter.patch('/', (req, res, next) => {
  try {
    const body = z.object({
      mode: z.enum(['lan_pin', 'strict']).optional(),
      pinLength: z.number().int().min(4).max(8).optional(),
      passwordMin: z.number().int().min(6).max(72).optional(),
      maxFailed: z.number().int().min(1).max(20).optional(),
      lockMinutes: z.number().int().min(1).max(1440).optional(),
      maxAccountsPerDevice: z.number().int().min(1).max(10).optional(),
      confirmationCode: z.string(),
    }).parse(req.body);

    const currentMode = getSetting('auth.mode');
    const payload = { ...body, confirmationCode: undefined };
    consumeConfirmation(req.adminUser!.userId, 'auth_settings_change', payload, body.confirmationCode);

    const ts = now();
    if (body.mode && body.mode !== currentMode) {
      setSetting('auth.mode', body.mode, req.adminUser!.userId);
      if (body.mode === 'strict') {
        db.prepare('UPDATE users SET must_change_pin = 1').run();
      }
    }
    if (body.pinLength !== undefined) setSetting('auth.pin_length', body.pinLength, req.adminUser!.userId);
    if (body.passwordMin !== undefined) setSetting('auth.password_min', body.passwordMin, req.adminUser!.userId);
    if (body.maxFailed !== undefined) setSetting('auth.max_failed', body.maxFailed, req.adminUser!.userId);
    if (body.lockMinutes !== undefined) setSetting('auth.lock_minutes', body.lockMinutes, req.adminUser!.userId);
    if (body.maxAccountsPerDevice !== undefined) setSetting('auth.max_accounts_per_device', body.maxAccountsPerDevice, req.adminUser!.userId);

    db.prepare(`
      INSERT INTO admin_audit_log (admin_id, action, target_type, reason, before_json, after_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      req.adminUser!.userId, 'auth_settings_change', 'system', 'settings',
      JSON.stringify({ mode: currentMode }), JSON.stringify(payload), ts,
    );

    res.json({ ok: true });
  } catch (e) { next(e); }
});