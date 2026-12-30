import type { Hono } from 'hono';
import type { AppBindings } from '../context';
import { ANNOUNCEMENT_TYPE_ORDER, ROLE_LABELS, type AnnouncementType } from '../../shared/constants';
import type { AnnouncementDto, AnnouncementRow, AuthUser } from '../../shared/types';
import { announcementVisibilitySql, canManageAnnouncementScope, mapAnnouncementDto } from '../announcementAccess';
import { hasMeaningfulContent, isAnnouncementType, makeExcerpt, policyRequiresApproval, sanitizeRichHtml } from '../announcements';
import { actorOf, logAudit } from '../audit';
import { getPermissionLookup, requireAuth } from '../auth';
import { randomId } from '../crypto';
import { badRequest, conflict, forbidden, notFound } from '../errors';
import type { PermissionLookup } from '../schedule';
import { getSettings } from '../settings';
import { handleImageUpload } from '../uploads';
import { normalizeIsoDateTime, pickEnum, readJson, reqString, toBool } from '../validation';

interface AnnouncementBody {
  title: string;
  body_html: string;
  scope: 'city' | 'shul';
  shul_id: string | null;
  type: AnnouncementType;
  pinned: boolean;
  publish_at: string;
  expires_at: string | null;
}

function validateAnnouncementBody(raw: Record<string, unknown>): AnnouncementBody {
  const title = reqString(raw.title, 'title', 'כותרת', { min: 3, max: 140 }).replace(/\s+/g, ' ');
  if (typeof raw.body_html !== 'string') throw badRequest('תוכן ההודעה חסר', { body_html: 'יש להזין תוכן' });
  if (raw.body_html.length > 120000) throw badRequest('תוכן ההודעה ארוך מדי', { body_html: 'התוכן ארוך מדי' });
  const body_html = sanitizeRichHtml(raw.body_html);
  if (!hasMeaningfulContent(body_html)) throw badRequest('תוכן ההודעה ריק או אינו תקין', { body_html: 'יש להזין תוכן להודעה' });
  const scope = pickEnum(raw.scope, ['city', 'shul'] as const, 'scope', 'היקף ההודעה');
  const shulIdRaw = typeof raw.shul_id === 'string' && raw.shul_id.trim() ? raw.shul_id.trim() : null;
  const shul_id = scope === 'shul' ? shulIdRaw : null;
  if (scope === 'shul' && !shul_id) throw badRequest('יש לבחור בית כנסת להודעה', { shul_id: 'יש לבחור בית כנסת' });
  if (!isAnnouncementType(raw.type)) throw badRequest('סוג ההודעה אינו תקין', { type: 'יש לבחור סוג הודעה' });
  const pinned = toBool(raw.pinned);
  const nowIso = new Date().toISOString();
  const publish_at = raw.publish_at === undefined || raw.publish_at === null || raw.publish_at === '' ? nowIso : normalizeIsoDateTime(raw.publish_at, 'publish_at', 'מועד הפרסום');
  let expires_at: string | null = null;
  if (raw.expires_at !== undefined && raw.expires_at !== null && raw.expires_at !== '') {
    expires_at = normalizeIsoDateTime(raw.expires_at, 'expires_at', 'מועד התפוגה');
  }
  if (expires_at && Date.parse(expires_at) <= Date.parse(publish_at)) {
    throw badRequest('מועד התפוגה חייב להיות אחרי מועד הפרסום', { expires_at: 'התפוגה חייבת להיות אחרי הפרסום' });
  }
  const publishMs = Date.parse(publish_at);
  if (Number.isFinite(publishMs) && publishMs > Date.now() + 2 * 365 * 86400000) {
    throw badRequest('מועד הפרסום רחוק מדי (עד שנתיים מראש)', { publish_at: 'מועד רחוק מדי' });
  }
  return { title, body_html, scope, shul_id, type: raw.type, pinned, publish_at, expires_at };
}

function extractMediaKeys(html: string): string[] {
  const keys = new Set<string>();
  const re = /\/files\/(media\/[A-Za-z0-9][A-Za-z0-9/_.-]{2,180})/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) keys.add(m[1]);
  return Array.from(keys);
}

async function cleanupUnusedMedia(db: D1Database, bucket: R2Bucket, html: string, exceptId: string | null): Promise<void> {
  for (const key of extractMediaKeys(html)) {
    try {
      if (exceptId) {
        const row = await db.prepare('SELECT COUNT(*) AS c FROM announcements WHERE id = ? AND body_html LIKE ?').bind(exceptId, `%${key}%`).first<{ c: number }>();
        if (Number(row?.c ?? 0) > 0) continue;
      }
      const other = await db.prepare('SELECT COUNT(*) AS c FROM announcements WHERE body_html LIKE ?').bind(`%${key}%`).first<{ c: number }>();
      if (Number(other?.c ?? 0) === 0) await bucket.delete(key);
    } catch {
      // best-effort cleanup only
    }
  }
}

async function loadAnnouncementForActor(
  db: D1Database,
  user: AuthUser,
  lookup: PermissionLookup,
  id: string,
): Promise<{ row: AnnouncementRow; dto: AnnouncementDto }> {
  const row = await db
    .prepare('SELECT a.*, s.name AS shul_name FROM announcements a LEFT JOIN shuls s ON s.id = a.shul_id WHERE a.id = ?')
    .bind(id)
    .first<AnnouncementRow>();
  if (!row) throw notFound('ההודעה לא נמצאה');
  if (!canManageAnnouncementScope(lookup, row.scope, row.shul_id)) throw forbidden('אין לך הרשאה לנהל את ההודעה הזאת');
  const settings = await getSettings(db);
  return { row, dto: mapAnnouncementDto(row, user, lookup, settings.publication_policy, Date.now()) };
}

function actorCanUseCityScope(lookup: PermissionLookup): boolean {
  return lookup.isSuper || lookup.isManager;
}

async function ensureScopeAllowed(db: D1Database, lookup: PermissionLookup, body: AnnouncementBody): Promise<void> {
  if (body.scope === 'city') {
    if (!actorCanUseCityScope(lookup)) throw forbidden('גבאי אזורי אינו מורשה לפרסם הודעה לכל העיר');
    return;
  }
  const shul = await db.prepare('SELECT id, name FROM shuls WHERE id = ?').bind(body.shul_id).first<{ id: string; name: string }>();
  if (!shul) throw badRequest('בית הכנסת שנבחר אינו קיים', { shul_id: 'בית כנסת לא נמצא' });
  if (!canManageAnnouncementScope(lookup, 'shul', body.shul_id)) throw forbidden('אין לך הרשאה לפרסם הודעות עבור בית הכנסת הזה');
}

function authorRoleLabel(role: string | null): string {
  if (!role) return '';
  return (ROLE_LABELS as Record<string, string>)[role] ?? role;
}

export function registerAdminAnnouncementsRoutes(app: Hono<AppBindings>): void {
  app.post('/api/admin/uploads', async (c) => {
    const user = requireAuth(c.get('authUser'));
    const lookup = await getPermissionLookup(c.env.DB, user);
    const canUpload = lookup.isSuper || lookup.isManager || Array.from(lookup.assigned.values()).some((p) => p.announcements);
    if (!canUpload) throw forbidden('אין לך הרשאה להעלות תמונות עבור פרסומים');
    const uploaded = await handleImageUpload(c.req.raw, c.env.FILES, 'media');
    return c.json({ ok: true, key: uploaded.key, url: uploaded.url, mime: uploaded.mime, size: uploaded.size });
  });

  app.get('/api/admin/announcements', async (c) => {
    const user = requireAuth(c.get('authUser'));
    const lookup = await getPermissionLookup(c.env.DB, user);
    const settings = await getSettings(c.env.DB);
    const vis = announcementVisibilitySql(lookup, user);
    let sql = `SELECT a.*, s.name AS shul_name FROM announcements a LEFT JOIN shuls s ON s.id = a.shul_id WHERE ${vis.clause}`;
    const binds: unknown[] = [...vis.binds];
    const shulId = c.req.query('shul_id');
    if (shulId) {
      sql += ` AND a.scope = 'shul' AND a.shul_id = ?`;
      binds.push(shulId);
    }
    sql += ` ORDER BY CASE a.status WHEN 'pending' THEN 0 WHEN 'rejected' THEN 2 ELSE 1 END, a.pinned DESC, a.updated_at DESC LIMIT 300`;
    const rows = (await c.env.DB.prepare(sql).bind(...binds).all<AnnouncementRow>()).results ?? [];
    const nowMs = Date.now();
    const announcements = rows.map((row) => mapAnnouncementDto(row, user, lookup, settings.publication_policy, nowMs));
    return c.json({ announcements, policy: settings.publication_policy, types: ANNOUNCEMENT_TYPE_ORDER, author_role_label: authorRoleLabel(user.role) });
  });

  app.get('/api/admin/announcements/:id', async (c) => {
    const user = requireAuth(c.get('authUser'));
    const lookup = await getPermissionLookup(c.env.DB, user);
    const { dto } = await loadAnnouncementForActor(c.env.DB, user, lookup, c.req.param('id'));
    const settings = await getSettings(c.env.DB);
    return c.json({ announcement: dto, policy: settings.publication_policy });
  });

  app.post('/api/admin/announcements', async (c) => {
    const user = requireAuth(c.get('authUser'));
    const lookup = await getPermissionLookup(c.env.DB, user);
    const settings = await getSettings(c.env.DB);
    const body = validateAnnouncementBody(await readJson(c.req.raw));
    await ensureScopeAllowed(c.env.DB, lookup, body);
    const requiresApproval = policyRequiresApproval(settings.publication_policy, user.role, body.type);
    const status: 'pending' | 'published' = requiresApproval ? 'pending' : 'published';
    const id = randomId();
    const nowIso = new Date().toISOString();
    const excerpt = makeExcerpt(body.body_html);
    await c.env.DB
      .prepare(
        `INSERT INTO announcements
         (id, title, body_html, excerpt, scope, shul_id, type, status, rejection_reason, pinned, publish_at, expires_at, author_id, author_name, author_role, approved_by, approved_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        body.title,
        body.body_html,
        excerpt,
        body.scope,
        body.shul_id,
        body.type,
        status,
        body.pinned ? 1 : 0,
        body.publish_at,
        body.expires_at,
        user.id,
        user.name,
        user.role,
        status === 'published' && user.role === 'super_admin' ? user.id : null,
        status === 'published' && user.role === 'super_admin' ? nowIso : null,
        nowIso,
        nowIso,
      )
      .run();
    await logAudit(
      c.env.DB,
      actorOf(user),
      'create_announcement',
      'announcement',
      id,
      `נוצרה הודעה "${body.title}" (${body.scope === 'city' ? 'כל העיר' : 'בית כנסת'}) — ${status === 'pending' ? 'ממתינה לאישור' : 'פורסמה'}`,
      null,
    );
    const row = await c.env.DB.prepare('SELECT a.*, s.name AS shul_name FROM announcements a LEFT JOIN shuls s ON s.id = a.shul_id WHERE a.id = ?').bind(id).first<AnnouncementRow>();
    return c.json({ ok: true, status, announcement: row ? mapAnnouncementDto(row, user, lookup, settings.publication_policy, Date.now()) : null });
  });

  app.patch('/api/admin/announcements/:id', async (c) => {
    const user = requireAuth(c.get('authUser'));
    const lookup = await getPermissionLookup(c.env.DB, user);
    const id = c.req.param('id');
    const { row } = await loadAnnouncementForActor(c.env.DB, user, lookup, id);
    const settings = await getSettings(c.env.DB);
    const body = validateAnnouncementBody(await readJson(c.req.raw));
    await ensureScopeAllowed(c.env.DB, lookup, body);
    const requiresApproval = policyRequiresApproval(settings.publication_policy, user.role, body.type);
    const status: 'pending' | 'published' = requiresApproval ? 'pending' : 'published';
    const nowIso = new Date().toISOString();
    const excerpt = makeExcerpt(body.body_html);
    await c.env.DB
      .prepare(
        `UPDATE announcements SET title = ?, body_html = ?, excerpt = ?, scope = ?, shul_id = ?, type = ?, status = ?, rejection_reason = NULL,
         pinned = ?, publish_at = ?, expires_at = ?, approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ?`,
      )
      .bind(
        body.title,
        body.body_html,
        excerpt,
        body.scope,
        body.shul_id,
        body.type,
        status,
        body.pinned ? 1 : 0,
        body.publish_at,
        body.expires_at,
        status === 'published' && user.role === 'super_admin' ? user.id : null,
        status === 'published' && user.role === 'super_admin' ? nowIso : null,
        nowIso,
        id,
      )
      .run();
    if (row.body_html !== body.body_html) await cleanupUnusedMedia(c.env.DB, c.env.FILES, row.body_html, id);
    await logAudit(c.env.DB, actorOf(user), 'update_announcement', 'announcement', id, `עודכנה הודעה "${body.title}" — ${status === 'pending' ? 'ממתינה לאישור' : 'פורסמה'}`, null);
    const updated = await c.env.DB.prepare('SELECT a.*, s.name AS shul_name FROM announcements a LEFT JOIN shuls s ON s.id = a.shul_id WHERE a.id = ?').bind(id).first<AnnouncementRow>();
    return c.json({ ok: true, status, announcement: updated ? mapAnnouncementDto(updated, user, lookup, settings.publication_policy, Date.now()) : null });
  });

  app.delete('/api/admin/announcements/:id', async (c) => {
    const user = requireAuth(c.get('authUser'));
    const lookup = await getPermissionLookup(c.env.DB, user);
    const id = c.req.param('id');
    const { row } = await loadAnnouncementForActor(c.env.DB, user, lookup, id);
    await c.env.DB.prepare('DELETE FROM announcements WHERE id = ?').bind(id).run();
    await cleanupUnusedMedia(c.env.DB, c.env.FILES, row.body_html, null);
    await logAudit(c.env.DB, actorOf(user), 'delete_announcement', 'announcement', id, `נמחקה הודעה "${row.title}"`, null);
    return c.json({ ok: true });
  });

  app.post('/api/admin/announcements/:id/approve', async (c) => {
    const user = requireAuth(c.get('authUser'));
    if (user.role !== 'super_admin') throw forbidden('רק מנהל המערכת הראשי רשאי לאשר פרסומים');
    const id = c.req.param('id');
    const row = await c.env.DB.prepare('SELECT * FROM announcements WHERE id = ?').bind(id).first<AnnouncementRow>();
    if (!row) throw notFound('ההודעה לא נמצאה');
    if (row.status !== 'pending') throw conflict('רק הודעה שממתינה לאישור ניתנת לאישור');
    const nowIso = new Date().toISOString();
    await c.env.DB
      .prepare("UPDATE announcements SET status = 'published', rejection_reason = NULL, approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ?")
      .bind(user.id, nowIso, nowIso, id)
      .run();
    await logAudit(c.env.DB, actorOf(user), 'approve_announcement', 'announcement', id, `אושר פרסום ההודעה "${row.title}"`, null);
    return c.json({ ok: true });
  });

  app.post('/api/admin/announcements/:id/reject', async (c) => {
    const user = requireAuth(c.get('authUser'));
    if (user.role !== 'super_admin') throw forbidden('רק מנהל המערכת הראשי רשאי לדחות פרסומים');
    const id = c.req.param('id');
    const row = await c.env.DB.prepare('SELECT * FROM announcements WHERE id = ?').bind(id).first<AnnouncementRow>();
    if (!row) throw notFound('ההודעה לא נמצאה');
    if (row.status !== 'pending') throw conflict('רק הודעה שממתינה לאישור ניתנת לדחייה');
    const body = await readJson(c.req.raw);
    const reason = reqString(body.reason, 'reason', 'סיבת הדחייה', { min: 3, max: 300 });
    const nowIso = new Date().toISOString();
    await c.env.DB
      .prepare("UPDATE announcements SET status = 'rejected', rejection_reason = ?, approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ?")
      .bind(reason, user.id, nowIso, nowIso, id)
      .run();
    await logAudit(c.env.DB, actorOf(user), 'reject_announcement', 'announcement', id, `נדחתה ההודעה "${row.title}": ${reason}`, null);
    return c.json({ ok: true });
  });
}
