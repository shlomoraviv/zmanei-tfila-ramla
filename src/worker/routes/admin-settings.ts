import type { Hono } from 'hono';
import type { AppBindings } from '../context';
import { MAX_AI_KEYS, TEFILLAH_ORDER, type Tefillah } from '../../shared/constants';
import type { AdminSettingsPayload, AiKeyDto } from '../../shared/types';
import { assertRole, requireAuth } from '../auth';
import { logAudit, actorOf } from '../audit';
import { decryptSecret, encryptSecret, hasEncryptionKey, randomId, timingSafeEqualString } from '../crypto';
import { AppError, badRequest, conflict, notFound } from '../errors';
import { getAssistantUsageStats } from '../assistant';
import { getSettings, normalizeAssistantSettings, normalizeGlobalPrayerDefaults, normalizeHalachicSettings, normalizePublicationPolicy, setSetting } from '../settings';
import { readJson, reqString, toBool } from '../validation';

function keyDto(row: {
  id: string;
  label: string;
  last4: string;
  active: number;
  usage_count: number;
  success_count: number;
  failure_count: number;
  last_used_at: string | null;
  last_error: string | null;
  created_at: string;
}): AiKeyDto {
  return {
    id: row.id,
    label: row.label,
    masked: `••••••••${row.last4}`,
    active: Boolean(row.active),
    usage_count: row.usage_count,
    success_count: row.success_count,
    failure_count: row.failure_count,
    last_used_at: row.last_used_at,
    last_error: row.last_error,
    created_at: row.created_at,
  };
}

async function listKeys(db: D1Database): Promise<AiKeyDto[]> {
  const rows = await db
    .prepare('SELECT id, label, last4, active, usage_count, success_count, failure_count, last_used_at, last_error, created_at FROM ai_keys ORDER BY created_at, id')
    .all<Parameters<typeof keyDto>[0]>();
  return (rows.results ?? []).map(keyDto);
}

export function registerAdminSettingsRoutes(app: Hono<AppBindings>): void {
  app.get('/api/admin/settings', async (c) => {
    const user = requireAuth(c.get('authUser'));
    assertRole(user, ['super_admin']);
    const settings = await getSettings(c.env.DB);
    const counts = await c.env.DB.prepare('SELECT tefillah, time_source, COUNT(*) AS c FROM minyanim GROUP BY tefillah, time_source').all<{ tefillah: Tefillah; time_source: string; c: number }>();
    const inherited = { shacharit: 0, mincha: 0, maariv: 0 } as Record<Tefillah, number>;
    const custom = { shacharit: 0, mincha: 0, maariv: 0 } as Record<Tefillah, number>;
    for (const row of counts.results ?? []) {
      if (!TEFILLAH_ORDER.includes(row.tefillah)) continue;
      if (row.time_source === 'global') inherited[row.tefillah] += Number(row.c);
      else custom[row.tefillah] += Number(row.c);
    }
    const payload: AdminSettingsPayload = {
      settings,
      users: { inherited_by_tefillah: inherited, custom_by_tefillah: custom },
      assistant_usage: await getAssistantUsageStats(c.env.DB, settings.assistant, Date.now()),
    };
    return c.json(payload);
  });

  app.patch('/api/admin/settings/prayer-defaults', async (c) => {
    const user = requireAuth(c.get('authUser'));
    assertRole(user, ['super_admin']);
    const body = await readJson(c.req.raw);
    const normalized = normalizeGlobalPrayerDefaults(body.prayer_defaults);
    await setSetting(c.env.DB, 'prayer_defaults', normalized, user.id);
    await logAudit(c.env.DB, actorOf(user), 'update_prayer_defaults', 'settings', 'prayer_defaults', 'עודכנו ברירות המחדל הכלליות לזמני התפילות. מניינים עם הגדרה פרטנית לא שונו.', null);
    return c.json({ ok: true, prayer_defaults: normalized });
  });

  app.patch('/api/admin/settings/publication-policy', async (c) => {
    const user = requireAuth(c.get('authUser'));
    assertRole(user, ['super_admin']);
    const body = await readJson(c.req.raw);
    const normalized = normalizePublicationPolicy(body.publication_policy);
    await setSetting(c.env.DB, 'publication_policy', normalized, user.id);
    await logAudit(c.env.DB, actorOf(user), 'update_publication_policy', 'settings', 'publication_policy', 'עודכנה מדיניות אישור הפרסומים לפי תפקיד וסוג הודעה.', null);
    return c.json({ ok: true, publication_policy: normalized });
  });

  app.patch('/api/admin/settings/assistant', async (c) => {
    const user = requireAuth(c.get('authUser'));
    assertRole(user, ['super_admin']);
    const body = await readJson(c.req.raw);
    const normalized = normalizeAssistantSettings(body.assistant);
    await setSetting(c.env.DB, 'assistant', normalized, user.id);
    await logAudit(c.env.DB, actorOf(user), 'update_assistant_settings', 'settings', 'assistant', 'עודכנו הגדרות העוזר החכם (הפעלה, מודל, מכסות והתנהגות).', null);
    return c.json({ ok: true, assistant: normalized });
  });

  app.patch('/api/admin/settings/halachic', async (c) => {
    const user = requireAuth(c.get('authUser'));
    assertRole(user, ['super_admin']);
    const body = await readJson(c.req.raw);
    const normalized = normalizeHalachicSettings(body.halachic);
    await setSetting(c.env.DB, 'halachic', normalized, user.id);
    await logAudit(c.env.DB, actorOf(user), 'update_halachic_settings', 'settings', 'halachic', 'עודכנו הגדרות חישוב זמני ההלכה.', null);
    return c.json({ ok: true, halachic: normalized });
  });

  app.get('/api/admin/ai-keys', async (c) => {
    const user = requireAuth(c.get('authUser'));
    assertRole(user, ['super_admin']);
    return c.json({ keys: await listKeys(c.env.DB), encryption_configured: hasEncryptionKey(c.env.SETTINGS_ENCRYPTION_KEY) });
  });

  app.post('/api/admin/ai-keys', async (c) => {
    const user = requireAuth(c.get('authUser'));
    assertRole(user, ['super_admin']);
    if (!hasEncryptionKey(c.env.SETTINGS_ENCRYPTION_KEY)) {
      throw new AppError(503, 'לא הוגדר מפתח הצפנה בשרת (SETTINGS_ENCRYPTION_KEY). יש להגדיר אותו לפני שמירת מפתחות AI.', 'encryption_not_configured');
    }
    const body = await readJson(c.req.raw);
    const label = reqString(body.label, 'label', 'תווית למפתח', { min: 2, max: 40 });
    const key = reqString(body.key, 'key', 'מפתח API', { min: 20, max: 300 });
    if (/\s/.test(key)) throw badRequest('מפתח API אינו יכול להכיל רווחים', { key: 'מפתח לא תקין' });
    const countRow = await c.env.DB.prepare('SELECT COUNT(*) AS c FROM ai_keys').first<{ c: number }>();
    if (Number(countRow?.c ?? 0) >= MAX_AI_KEYS) throw conflict(`אפשר לשמור עד ${MAX_AI_KEYS} מפתחות API. יש למחוק מפתח שאינו בשימוש.`);
    const existing = (await c.env.DB.prepare('SELECT ciphertext FROM ai_keys').all<{ ciphertext: string }>()).results ?? [];
    for (const row of existing) {
      try {
        const decrypted = await decryptSecret(row.ciphertext, c.env.SETTINGS_ENCRYPTION_KEY);
        if (timingSafeEqualString(decrypted, key)) throw conflict('המפתח הזה כבר שמור במערכת');
      } catch (err) {
        if (err instanceof AppError) throw err;
      }
    }
    const ciphertext = await encryptSecret(key, c.env.SETTINGS_ENCRYPTION_KEY);
    const id = randomId();
    const nowIso = new Date().toISOString();
    await c.env.DB
      .prepare('INSERT INTO ai_keys (id, label, ciphertext, last4, active, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)')
      .bind(id, label, ciphertext, key.slice(-4), nowIso, nowIso)
      .run();
    await logAudit(c.env.DB, actorOf(user), 'create_ai_key', 'ai_key', id, `נוסף מפתח AI בשם "${label}". המפתח הוצפן ואינו נשמר כטקסט גלוי.`, null);
    return c.json({ ok: true, id, keys: await listKeys(c.env.DB) });
  });

  app.patch('/api/admin/ai-keys/:id', async (c) => {
    const user = requireAuth(c.get('authUser'));
    assertRole(user, ['super_admin']);
    const id = c.req.param('id');
    const row = await c.env.DB.prepare('SELECT id, label, active FROM ai_keys WHERE id = ?').bind(id).first<{ id: string; label: string; active: number }>();
    if (!row) throw notFound('מפתח ה-AI לא נמצא');
    const body = await readJson(c.req.raw);
    const label = body.label !== undefined ? reqString(body.label, 'label', 'תווית למפתח', { min: 2, max: 40 }) : row.label;
    const active = body.active !== undefined ? (toBool(body.active) ? 1 : 0) : row.active;
    if (row.active && !active) {
      const activeCount = await c.env.DB.prepare('SELECT COUNT(*) AS c FROM ai_keys WHERE active = 1').first<{ c: number }>();
      if (Number(activeCount?.c ?? 0) <= 1) throw badRequest('אי אפשר להשבית את המפתח הפעיל האחרון. אפשר להוסיף מפתח נוסף או להשבית את העוזר בהגדרות.');
    }
    await c.env.DB.prepare('UPDATE ai_keys SET label = ?, active = ?, updated_at = ? WHERE id = ?').bind(label, active, new Date().toISOString(), id).run();
    await logAudit(c.env.DB, actorOf(user), 'update_ai_key', 'ai_key', id, `עודכן מפתח AI "${label}" (${active ? 'פעיל' : 'מושבת'}).`, null);
    return c.json({ ok: true, keys: await listKeys(c.env.DB) });
  });

  app.delete('/api/admin/ai-keys/:id', async (c) => {
    const user = requireAuth(c.get('authUser'));
    assertRole(user, ['super_admin']);
    const id = c.req.param('id');
    const row = await c.env.DB.prepare('SELECT id, label FROM ai_keys WHERE id = ?').bind(id).first<{ id: string; label: string }>();
    if (!row) throw notFound('מפתח ה-AI לא נמצא');
    await c.env.DB.prepare('DELETE FROM ai_keys WHERE id = ?').bind(id).run();
    await logAudit(c.env.DB, actorOf(user), 'delete_ai_key', 'ai_key', id, `נמחק מפתח AI "${row.label}".`, null);
    return c.json({ ok: true, keys: await listKeys(c.env.DB) });
  });

  app.post('/api/admin/ai-keys/:id/test', async (c) => {
    const user = requireAuth(c.get('authUser'));
    assertRole(user, ['super_admin']);
    const id = c.req.param('id');
    if (!hasEncryptionKey(c.env.SETTINGS_ENCRYPTION_KEY)) throw new AppError(503, 'מפתח ההצפנה של השרת אינו מוגדר', 'encryption_not_configured');
    const row = await c.env.DB.prepare('SELECT id, label, ciphertext FROM ai_keys WHERE id = ?').bind(id).first<{ id: string; label: string; ciphertext: string }>();
    if (!row) throw notFound('מפתח ה-AI לא נמצא');
    const settings = await getSettings(c.env.DB);
    const key = await decryptSecret(row.ciphertext, c.env.SETTINGS_ENCRYPTION_KEY);
    const started = Date.now();
    const nowIso = new Date().toISOString();
    let ok = false;
    let detail = '';
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(settings.assistant.model)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: 'השב במילה אחת בלבד: תקין' }] }],
          generationConfig: { maxOutputTokens: 16, temperature: 0 },
        }),
      });
      if (res.ok) {
        ok = true;
        detail = 'החיבור למפתח ולמודל תקין';
      } else if (res.status === 404) {
        detail = 'המודל שהוגדר לא נמצא בחשבון הזה (HTTP 404). יש לבדוק את שם המודל.';
      } else if (res.status === 429) {
        detail = 'המפתח תקין אך מכסת השימוש בו מוצתה כרגע (HTTP 429).';
      } else if (res.status === 400 || res.status === 403) {
        detail = `המפתח נדחה על ידי השירות (HTTP ${res.status}). יש לבדוק שהמפתח תקין ושה-API מופעל בפרויקט.`;
      } else {
        detail = `שירות ה-AI החזיר שגיאה (HTTP ${res.status}).`;
      }
    } catch {
      detail = 'לא ניתן היה להתחבר לשירות ה-AI כרגע.';
    }
    await c.env.DB
      .prepare('UPDATE ai_keys SET usage_count = usage_count + ?, success_count = success_count + ?, failure_count = failure_count + ?, last_used_at = ?, last_error = ?, updated_at = ? WHERE id = ?')
      .bind(ok ? 1 : 0, ok ? 1 : 0, ok ? 0 : 1, nowIso, ok ? null : detail.slice(0, 200), nowIso, id)
      .run();
    return c.json({ ok, detail, latency_ms: Date.now() - started, model: settings.assistant.model });
  });
}
