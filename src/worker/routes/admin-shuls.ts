import type { Hono } from 'hono';
import type { AppBindings } from '../context';
import {
  ANCHOR_ORDER,
  DAY_TYPE_ORDER,
  NUSACH_OPTIONS,
  OVERRIDE_KIND_LABELS,
  TEFILLAH_ORDER,
  type Anchor,
  type DayType,
  type OverrideKind,
  type Tefillah,
  type TimeSource,
} from '../../shared/constants';
import type {
  AdminMinyan,
  AdminOverride,
  AdminOverview,
  AdminShulDetail,
  AnnouncementDto,
  AnnouncementRow,
  AuthUser,
  MinyanRuleInput,
  OverrideRow,
  ShulRow,
  TimeSpec,
} from '../../shared/types';
import { mapAnnouncementDto, canManageAnnouncementScope } from '../announcementAccess';
import { actorOf, logAudit } from '../audit';
import { getPermissionLookup, requireAuth } from '../auth';
import { randomId } from '../crypto';
import { badRequest, conflict, forbidden, notFound } from '../errors';
import { getAssistantUsageStats, hasActiveAiKey } from '../assistant';
import {
  loadShulBundles,
  permissionForShul,
  resolveDayRaw,
  toAdminMinyan,
  toAdminOverride,
  toAdminShulSummary,
  toPublicOccurrence,
  imageUrlForKey,
  type PermissionLookup,
} from '../schedule';
import { getSettings } from '../settings';
import { handleImageUpload } from '../uploads';
import { diffDaysYMD, getHebcalDayInfo, getIsraelDateString, toZmanimDay } from '../zmanim';
import {
  isDateYMD,
  isHHMM,
  isRecord,
  optString,
  pickEnum,
  readJson,
  reqString,
  toBool,
  toInt,
  toNumber,
} from '../validation';

function canAccessAny(lookup: PermissionLookup, shulId: string): boolean {
  const perms = permissionForShul(lookup, shulId);
  return perms.can_edit_details || perms.can_edit_times || perms.can_manage_announcements;
}

function assertShulPermission(lookup: PermissionLookup, shulId: string, key: 'details' | 'times' | 'announcements'): void {
  const perms = permissionForShul(lookup, shulId);
  const ok = key === 'details' ? perms.can_edit_details : key === 'times' ? perms.can_edit_times : perms.can_manage_announcements;
  if (!ok) throw forbidden('אין לך הרשאה מתאימה עבור בית הכנסת הזה');
}

function normalizeTimeSpecInput(raw: Record<string, unknown>, label: string, kindKey = 'kind'): TimeSpec {
  const kind = pickEnum(raw[kindKey], ['fixed', 'halachic'] as const, kindKey, `${label} — סוג זמן`);
  if (kind === 'fixed') {
    if (typeof raw.fixed_time !== 'string' || !isHHMM(raw.fixed_time)) {
      throw badRequest(`יש להזין שעה תקינה עבור ${label}`, { fixed_time: 'שעה בפורמט HH:MM' });
    }
    return { kind: 'fixed', fixed_time: raw.fixed_time, anchor: null, offset_min: 0 };
  }
  const anchor = pickEnum(raw.anchor, ANCHOR_ORDER as readonly Anchor[], 'anchor', `${label} — זמן הלכתי`);
  const offset = raw.offset_min === undefined || raw.offset_min === null || raw.offset_min === '' ? 0 : toInt(raw.offset_min, 'offset_min', `${label} — תוספת דקות`, -180, 180);
  return { kind: 'halachic', fixed_time: null, anchor, offset_min: offset };
}

function validateRules(raw: unknown): MinyanRuleInput[] {
  if (!Array.isArray(raw) || raw.length < 1) throw badRequest('מניין עם הגדרה פרטנית חייב להכיל לפחות כלל זמן אחד', { rules: 'יש להוסיף כלל זמן' });
  if (raw.length > 12) throw badRequest('אפשר להגדיר עד 12 כללי זמן למניין', { rules: 'יותר מדי כללים' });
  const out: MinyanRuleInput[] = [];
  raw.forEach((item, index) => {
    if (!isRecord(item)) throw badRequest(`כלל הזמן ה־${index + 1} אינו תקין`, { rules: 'כלל לא תקין' });
    const day_type = pickEnum(item.day_type, DAY_TYPE_ORDER as readonly DayType[], 'day_type', 'סוג יום');
    if (!Array.isArray(item.weekdays) || item.weekdays.length === 0) throw badRequest('יש לבחור לפחות יום אחד בכלל זמן', { rules: 'יש לבחור ימים' });
    const weekdays = Array.from(new Set(item.weekdays.map((d) => toInt(d, 'weekdays', 'ימי השבוע', 0, 6)))).sort((a, b) => a - b);
    if (day_type === 'weekday' && weekdays.some((d) => d === 6)) throw badRequest('כלל "ימי חול" אינו יכול לכלול שבת. יש להגדיר כלל נפרד לשבת.', { rules: 'ימי חול אינם כוללים שבת' });
    if (day_type === 'shabbat' && weekdays.some((d) => d !== 6)) throw badRequest('כלל "שבת" חייב לחול ביום השבת בלבד.', { rules: 'שבת חלה ביום השבת' });
    const spec = normalizeTimeSpecInput(item, `כלל זמן ${index + 1}`);
    out.push({ day_type, weekdays, ...spec });
  });
  return out;
}

function validateMinyanBase(raw: Record<string, unknown>, isCreate: boolean) {
  const tefillah = pickEnum(raw.tefillah, TEFILLAH_ORDER as readonly Tefillah[], 'tefillah', 'סוג התפילה');
  const label = reqString(raw.label, 'label', 'שם המניין', { min: 2, max: 60 }).replace(/\s+/g, ' ');
  const sort_order = raw.sort_order === undefined || raw.sort_order === '' ? 50 : toInt(raw.sort_order, 'sort_order', 'סדר התצוגה', 0, 999);
  const active = raw.active === undefined ? true : toBool(raw.active);
  if (!isCreate) return { tefillah, label, sort_order, active };
  const time_source = pickEnum(raw.time_source, ['global', 'custom'] as const, 'time_source', 'מקור הזמן');
  const days_mask = raw.days_mask === undefined || raw.days_mask === '' ? 127 : toInt(raw.days_mask, 'days_mask', 'ימים פעילים', 1, 127);
  const rules = time_source === 'custom' ? validateRules(raw.rules) : [];
  return { tefillah, label, sort_order, active, time_source, days_mask, rules };
}

async function loadShulRow(db: D1Database, shulId: string): Promise<ShulRow> {
  const row = await db.prepare('SELECT * FROM shuls WHERE id = ?').bind(shulId).first<ShulRow>();
  if (!row) throw notFound('בית הכנסת לא נמצא');
  return row;
}

async function loadMinyanWithPerm(c: { env: AppBindings['Bindings']; get: <K extends 'authUser'>(key: K) => AppBindings['Variables'][K] }, minyanId: string): Promise<{ minyan: { id: string; shul_id: string }; lookup: PermissionLookup; user: AuthUser }> {
  const user = requireAuth(c.get('authUser'));
  const lookup = await getPermissionLookup(c.env.DB, user);
  const minyan = await c.env.DB.prepare('SELECT id, shul_id FROM minyanim WHERE id = ?').bind(minyanId).first<{ id: string; shul_id: string }>();
  if (!minyan) throw notFound('המניין לא נמצא');
  assertShulPermission(lookup, minyan.shul_id, 'times');
  return { minyan, lookup, user };
}

async function loadOverrideWithPerm(c: { env: AppBindings['Bindings']; get: <K extends 'authUser'>(key: K) => AppBindings['Variables'][K] }, overrideId: string): Promise<{ override: OverrideRow; lookup: PermissionLookup; user: AuthUser }> {
  const user = requireAuth(c.get('authUser'));
  const lookup = await getPermissionLookup(c.env.DB, user);
  const override = await c.env.DB.prepare('SELECT * FROM schedule_overrides WHERE id = ?').bind(overrideId).first<OverrideRow>();
  if (!override) throw notFound('החריגה לא נמצאה');
  assertShulPermission(lookup, override.shul_id, 'times');
  return { override, lookup, user };
}

interface ValidatedOverride {
  kind: OverrideKind;
  target_minyan_id: string | null;
  start_date: string;
  end_date: string;
  tefillah: Tefillah | null;
  label: string | null;
  time_kind: 'fixed' | 'halachic';
  fixed_time: string | null;
  anchor: Anchor | null;
  offset_min: number;
  note: string;
}

async function validateOverride(db: D1Database, shulId: string, raw: Record<string, unknown>, excludeId: string | null = null): Promise<ValidatedOverride> {
  const kind = pickEnum(raw.kind, ['change', 'cancel', 'add'] as const, 'kind', 'סוג החריגה');
  const start_date = typeof raw.start_date === 'string' && isDateYMD(raw.start_date) ? raw.start_date : null;
  const end_date = typeof raw.end_date === 'string' && isDateYMD(raw.end_date) ? raw.end_date : null;
  if (!start_date) throw badRequest('יש לבחור תאריך התחלה תקין', { start_date: 'תאריך לא תקין' });
  if (!end_date) throw badRequest('יש לבחור תאריך סיום תקין', { end_date: 'תאריך לא תקין' });
  if (end_date < start_date) throw badRequest('תאריך הסיום חייב להיות אחרי תאריך ההתחלה', { end_date: 'לאחר תאריך ההתחלה' });
  if (diffDaysYMD(start_date, end_date) > 90) throw badRequest('חריגה יכולה להשתרע על פני 90 ימים לכל היותר', { end_date: 'טווח ארוך מדי' });
  const note = optString(raw.note, 'note', 'הערה', 300);
  const targetRaw = typeof raw.target_minyan_id === 'string' && raw.target_minyan_id.trim() ? raw.target_minyan_id.trim() : null;
  let target_minyan_id: string | null = null;
  let tefillah: Tefillah | null = null;
  let label: string | null = null;

  if (kind === 'add') {
    tefillah = pickEnum(raw.tefillah, TEFILLAH_ORDER as readonly Tefillah[], 'tefillah', 'סוג התפילה');
    label = reqString(raw.label, 'label', 'שם המניין', { min: 2, max: 60 }).replace(/\s+/g, ' ');
  } else {
    if (!targetRaw) throw badRequest('יש לבחור את המניין שעבורו נוצרת החריגה', { target_minyan_id: 'יש לבחור מניין' });
    const target = await db.prepare('SELECT id, shul_id FROM minyanim WHERE id = ?').bind(targetRaw).first<{ id: string; shul_id: string }>();
    if (!target || target.shul_id !== shulId) throw badRequest('המניין שנבחר אינו שייך לבית הכנסת הזה', { target_minyan_id: 'מניין לא תקין' });
    target_minyan_id = target.id;
    if (kind === 'change') {
      const overlap = await db
        .prepare(
          `SELECT id FROM schedule_overrides WHERE shul_id = ? AND target_minyan_id = ? AND kind IN ('change','cancel')
           AND NOT (end_date < ? OR start_date > ?) AND (? IS NULL OR id <> ?) LIMIT 1`,
        )
        .bind(shulId, target.id, start_date, end_date, excludeId, excludeId)
        .first<{ id: string }>();
      if (overlap) throw conflict('קיימת כבר חריגה חופפת למניין זה בטווח התאריכים שנבחר. יש לערוך או למחוק אותה קודם.');
    }
  }

  let spec: TimeSpec;
  if (kind === 'cancel') {
    spec = { kind: 'fixed', fixed_time: '00:00', anchor: null, offset_min: 0 };
  } else {
    spec = normalizeTimeSpecInput({ kind: raw.time_kind, fixed_time: raw.fixed_time, anchor: raw.anchor, offset_min: raw.offset_min }, 'זמן החריגה');
  }
  return {
    kind,
    target_minyan_id,
    start_date,
    end_date,
    tefillah,
    label,
    time_kind: spec.kind,
    fixed_time: spec.fixed_time,
    anchor: spec.anchor,
    offset_min: spec.offset_min,
    note,
  };
}

async function getAdminDetail(db: D1Database, shulId: string, lookup: PermissionLookup, nowMs: number): Promise<AdminShulDetail> {
  const bundles = await loadShulBundles(db, { shulId, activeOnly: false });
  const bundle = bundles[0];
  if (!bundle) throw notFound('בית הכנסת לא נמצא');
  const permissions = permissionForShul(lookup, shulId);
  if (!permissions.can_edit_details && !permissions.can_edit_times && !permissions.can_manage_announcements) throw forbidden('אין לך הרשאה לבית הכנסת הזה');
  const settings = await getSettings(db);
  const today = getIsraelDateString(nowMs);
  const userRows = (await db.prepare('SELECT id, name FROM users').all<{ id: string; name: string }>()).results ?? [];
  const names = new Map(userRows.map((u) => [u.id, u.name]));
  const overrides: AdminOverride[] = bundle.overrides.map((ov) => {
    const mapped = toAdminOverride(ov, bundle, today);
    return { ...mapped, created_by_name: ov.created_by ? names.get(ov.created_by) ?? null : null };
  });
  const shul = bundle.shul;
  return {
    ...shul,
    image_url: imageUrlForKey(shul.image_key),
    permissions,
    minyanim: bundle.minyanim.map(toAdminMinyan) as AdminMinyan[],
    overrides,
    today_zmanim: toZmanimDay(today, settings.halachic),
    today_occurrences: resolveDayRaw(bundle, today, settings).map((raw) => toPublicOccurrence(shul, raw, today, nowMs, null)),
  };
}

function validateShulFields(raw: Record<string, unknown>, partial: boolean) {
  const out: Record<string, unknown> = {};
  if (!partial || raw.name !== undefined) out.name = reqString(raw.name, 'name', 'שם בית הכנסת', { min: 2, max: 80 }).replace(/\s+/g, ' ');
  if (!partial || raw.neighborhood !== undefined) out.neighborhood = reqString(raw.neighborhood, 'neighborhood', 'שכונה', { min: 2, max: 50 }).replace(/\s+/g, ' ');
  if (!partial || raw.address !== undefined) out.address = reqString(raw.address, 'address', 'כתובת', { min: 3, max: 140 }).replace(/\s+/g, ' ');
  if (!partial || raw.description !== undefined) out.description = optString(raw.description, 'description', 'תיאור', 2000);
  if (!partial || raw.nusach !== undefined) out.nusach = pickEnum(raw.nusach, NUSACH_OPTIONS, 'nusach', 'נוסח התפילה');
  if (!partial || raw.phone !== undefined) out.phone = optString(raw.phone, 'phone', 'טלפון', 30);
  if (!partial || raw.contact_name !== undefined) out.contact_name = optString(raw.contact_name, 'contact_name', 'איש קשר', 80);
  if (!partial || raw.image_alt !== undefined) out.image_alt = optString(raw.image_alt, 'image_alt', 'תיאור לתמונה', 160);
  if (!partial || raw.latitude !== undefined) out.latitude = toNumber(raw.latitude ?? 31.929, 'latitude', 'קו רוחב', 31.85, 32.0);
  if (!partial || raw.longitude !== undefined) out.longitude = toNumber(raw.longitude ?? 34.8665, 'longitude', 'קו אורך', 34.78, 34.95);
  return out;
}

export function registerAdminShulsRoutes(app: Hono<AppBindings>): void {
  app.get('/api/admin/overview', async (c) => {
    const user = requireAuth(c.get('authUser'));
    const lookup = await getPermissionLookup(c.env.DB, user);
    const db = c.env.DB;
    const settings = await getSettings(db);
    const nowMs = Date.now();
    const today = getIsraelDateString(nowMs);
    const bundles = await loadShulBundles(db, { activeOnly: false });
    const accessible = bundles.filter((b) => canAccessAny(lookup, b.shul.id));

    const annRows = (await db.prepare('SELECT a.*, s.name AS shul_name FROM announcements a LEFT JOIN shuls s ON s.id = a.shul_id ORDER BY a.updated_at DESC').all<AnnouncementRow>()).results ?? [];
    const visibleRows = annRows.filter((row) => (lookup.isSuper || lookup.isManager ? true : canManageAnnouncementScope(lookup, row.scope, row.shul_id)));
    const dtos: AnnouncementDto[] = visibleRows.map((row) => mapAnnouncementDto(row, user, lookup, settings.publication_policy, nowMs));
    const pendingDtos = dtos.filter((d) => d.status === 'pending');
    const activeCount = dtos.filter((d) => d.effective_status === 'published').length;

    let prayersRemaining = 0;
    const upcomingToday: AdminOverview['upcoming_today'] = [];
    for (const bundle of accessible) {
      for (const raw of resolveDayRaw(bundle, today, settings)) {
        if (raw.ms >= nowMs - 10 * 60000) {
          prayersRemaining += 1;
          if (raw.ms <= nowMs + 24 * 3600000) upcomingToday.push(toPublicOccurrence(bundle.shul, raw, today, nowMs, null));
        }
      }
    }
    upcomingToday.sort((a, b) => a.actual_ms - b.actual_ms);
    const minyanCount = accessible.reduce((sum, b) => sum + b.minyanim.length, 0);

    let usersCount: number | null = null;
    if (user.role === 'super_admin') {
      const row = await db.prepare('SELECT COUNT(*) AS c FROM users').first<{ c: number }>();
      usersCount = Number(row?.c ?? 0);
    }
    const usage = user.role === 'super_admin' ? await getAssistantUsageStats(db, settings.assistant, nowMs) : null;
    const keyRows = user.role === 'super_admin'
      ? await db.prepare('SELECT COUNT(*) AS c, COALESCE(SUM(active), 0) AS a FROM ai_keys').first<{ c: number; a: number }>()
      : null;

    const activitySql = user.role === 'super_admin'
      ? 'SELECT id, user_name, action, entity_type, summary, created_at FROM audit_log ORDER BY created_at DESC LIMIT 8'
      : 'SELECT id, user_name, action, entity_type, summary, created_at FROM audit_log WHERE user_id = ? ORDER BY created_at DESC LIMIT 8';
    const activityRows = user.role === 'super_admin'
      ? (await db.prepare(activitySql).all<{ id: string; user_name: string; action: string; entity_type: string; summary: string; created_at: string }>()).results ?? []
      : (await db.prepare(activitySql).bind(user.id).all<{ id: string; user_name: string; action: string; entity_type: string; summary: string; created_at: string }>()).results ?? [];

    const payload: AdminOverview = {
      server_now: nowMs,
      user: { name: user.name, role: user.role, role_label: (await import('../../shared/constants')).ROLE_LABELS[user.role] },
      stats: {
        shuls: accessible.length,
        minyanim: minyanCount,
        prayers_today_remaining: prayersRemaining,
        active_announcements: activeCount,
        pending_approvals: pendingDtos.length,
        users: usersCount,
        ai_today: usage?.today_requests ?? 0,
        ai_month: usage?.month_requests ?? 0,
      },
      upcoming_today: upcomingToday.slice(0, 8),
      pending_announcements: pendingDtos.slice(0, 5),
      recent_activity: activityRows,
      assistant: {
        enabled: settings.assistant.enabled,
        configured: await hasActiveAiKey(db, c.env),
        model: settings.assistant.model,
        keys: Number(keyRows?.c ?? 0),
        active_keys: Number(keyRows?.a ?? 0),
      },
    };
    return c.json(payload);
  });

  app.get('/api/admin/shuls', async (c) => {
    const user = requireAuth(c.get('authUser'));
    const lookup = await getPermissionLookup(c.env.DB, user);
    const bundles = await loadShulBundles(c.env.DB, { activeOnly: false });
    const pendingRows = (await c.env.DB.prepare("SELECT shul_id, COUNT(*) AS c FROM announcements WHERE status = 'pending' AND scope = 'shul' GROUP BY shul_id").all<{ shul_id: string; c: number }>()).results ?? [];
    const pendingByShul = new Map(pendingRows.map((r) => [r.shul_id, Number(r.c)]));
    const shuls = bundles
      .filter((b) => canAccessAny(lookup, b.shul.id))
      .map((b) => toAdminShulSummary(b, permissionForShul(lookup, b.shul.id), pendingByShul.get(b.shul.id) ?? 0));
    return c.json({ shuls });
  });

  app.post('/api/admin/shuls', async (c) => {
    const user = requireAuth(c.get('authUser'));
    if (user.role !== 'super_admin') throw forbidden('רק מנהל המערכת הראשי רשאי להוסיף בית כנסת חדש');
    const body = await readJson(c.req.raw);
    const fields = validateShulFields(body, false);
    const id = `shul-${randomId().slice(0, 8)}`;
    const nowIso = new Date().toISOString();
    const stats = await c.env.DB.prepare('SELECT COUNT(*) AS c, COALESCE(MAX(sort_order), 0) AS m FROM shuls').first<{ c: number; m: number }>();
    const coverSeed = (Number(stats?.c ?? 0) % 8) + 1;
    await c.env.DB
      .prepare(
        `INSERT INTO shuls (id, name, neighborhood, address, description, nusach, phone, contact_name, image_key, image_alt, latitude, longitude, cover_seed, sort_order, active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .bind(
        id,
        fields.name,
        fields.neighborhood,
        fields.address,
        fields.description,
        fields.nusach,
        fields.phone,
        fields.contact_name,
        fields.image_alt,
        fields.latitude,
        fields.longitude,
        coverSeed,
        Number(stats?.m ?? 0) + 1,
        nowIso,
        nowIso,
      )
      .run();
    await logAudit(c.env.DB, actorOf(user), 'create_shul', 'shul', id, `נוסף בית כנסת "${fields.name as string}"`, null);
    return c.json({ ok: true, id });
  });

  app.get('/api/admin/shuls/:id', async (c) => {
    const user = requireAuth(c.get('authUser'));
    const lookup = await getPermissionLookup(c.env.DB, user);
    const nowMs = Date.now();
    const shul = await getAdminDetail(c.env.DB, c.req.param('id'), lookup, nowMs);
    const settings = await getSettings(c.env.DB);
    const today = getIsraelDateString(nowMs);
    return c.json({
      shul,
      global_defaults: settings.prayer_defaults,
      halachic: settings.halachic,
      today,
      day_info: getHebcalDayInfo(today),
      now_ms: nowMs,
    });
  });

  app.patch('/api/admin/shuls/:id', async (c) => {
    const user = requireAuth(c.get('authUser'));
    const lookup = await getPermissionLookup(c.env.DB, user);
    const id = c.req.param('id');
    assertShulPermission(lookup, id, 'details');
    const current = await loadShulRow(c.env.DB, id);
    const body = await readJson(c.req.raw);
    const fields = validateShulFields(body, true);
    if ((body.active !== undefined || body.sort_order !== undefined) && user.role !== 'super_admin') {
      throw forbidden('רק מנהל המערכת הראשי רשאי להפעיל או להשבית בית כנסת או לשנות את סדר התצוגה');
    }
    const active = body.active !== undefined ? (toBool(body.active) ? 1 : 0) : current.active;
    const sortOrder = body.sort_order !== undefined ? toInt(body.sort_order, 'sort_order', 'סדר תצוגה', 0, 9999) : current.sort_order;
    const merged = { ...current, ...fields, active, sort_order: sortOrder };
    await c.env.DB
      .prepare(
        `UPDATE shuls SET name = ?, neighborhood = ?, address = ?, description = ?, nusach = ?, phone = ?, contact_name = ?, image_alt = ?, latitude = ?, longitude = ?, active = ?, sort_order = ?, updated_at = ? WHERE id = ?`,
      )
      .bind(
        merged.name,
        merged.neighborhood,
        merged.address,
        merged.description,
        merged.nusach,
        merged.phone,
        merged.contact_name,
        merged.image_alt,
        merged.latitude,
        merged.longitude,
        merged.active,
        merged.sort_order,
        new Date().toISOString(),
        id,
      )
      .run();
    await logAudit(c.env.DB, actorOf(user), 'update_shul', 'shul', id, `עודכנו פרטי בית הכנסת "${merged.name}"`, null);
    return c.json({ ok: true });
  });

  app.delete('/api/admin/shuls/:id', async (c) => {
    const user = requireAuth(c.get('authUser'));
    if (user.role !== 'super_admin') throw forbidden('רק מנהל המערכת הראשי רשאי למחוק בית כנסת');
    const id = c.req.param('id');
    const shul = await loadShulRow(c.env.DB, id);
    await c.env.DB.prepare('DELETE FROM shuls WHERE id = ?').bind(id).run();
    if (shul.image_key) {
      try {
        await c.env.FILES.delete(shul.image_key);
      } catch {
        // ignore orphan cleanup failure
      }
    }
    await logAudit(c.env.DB, actorOf(user), 'delete_shul', 'shul', id, `נמחק בית הכנסת "${shul.name}"`, null);
    return c.json({ ok: true });
  });

  app.post('/api/admin/shuls/:id/image', async (c) => {
    const user = requireAuth(c.get('authUser'));
    const lookup = await getPermissionLookup(c.env.DB, user);
    const id = c.req.param('id');
    assertShulPermission(lookup, id, 'details');
    const current = await loadShulRow(c.env.DB, id);
    const uploaded = await handleImageUpload(c.req.raw, c.env.FILES, 'shuls');
    const nowIso = new Date().toISOString();
    const alt = current.image_alt || current.name;
    await c.env.DB.prepare('UPDATE shuls SET image_key = ?, image_alt = ?, updated_at = ? WHERE id = ?').bind(uploaded.key, alt, nowIso, id).run();
    if (current.image_key) {
      try {
        await c.env.FILES.delete(current.image_key);
      } catch {
        // best effort
      }
    }
    await logAudit(c.env.DB, actorOf(user), 'update_shul_image', 'shul', id, `עודכנה התמונה של "${current.name}"`, null);
    return c.json({ ok: true, key: uploaded.key, image_url: uploaded.url });
  });

  app.delete('/api/admin/shuls/:id/image', async (c) => {
    const user = requireAuth(c.get('authUser'));
    const lookup = await getPermissionLookup(c.env.DB, user);
    const id = c.req.param('id');
    assertShulPermission(lookup, id, 'details');
    const current = await loadShulRow(c.env.DB, id);
    await c.env.DB.prepare('UPDATE shuls SET image_key = NULL, updated_at = ? WHERE id = ?').bind(new Date().toISOString(), id).run();
    if (current.image_key) {
      try {
        await c.env.FILES.delete(current.image_key);
      } catch {
        // best effort
      }
    }
    await logAudit(c.env.DB, actorOf(user), 'remove_shul_image', 'shul', id, `הוסרה התמונה של "${current.name}"`, null);
    return c.json({ ok: true });
  });

  // ---- Minyanim ----
  app.post('/api/admin/shuls/:id/minyanim', async (c) => {
    const user = requireAuth(c.get('authUser'));
    const lookup = await getPermissionLookup(c.env.DB, user);
    const shulId = c.req.param('id');
    assertShulPermission(lookup, shulId, 'times');
    await loadShulRow(c.env.DB, shulId);
    const raw = await readJson(c.req.raw);
    const data = validateMinyanBase(raw, true);
    const id = randomId();
    const nowIso = new Date().toISOString();
    const statements: D1PreparedStatement[] = [
      c.env.DB
        .prepare('INSERT INTO minyanim (id, shul_id, tefillah, label, sort_order, active, time_source, days_mask, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, shulId, data.tefillah, data.label, data.sort_order, data.active ? 1 : 0, data.time_source, data.days_mask, nowIso, nowIso),
    ];
    if (data.time_source === 'custom') {
      data.rules.forEach((rule) => {
        statements.push(
          c.env.DB
            .prepare('INSERT INTO minyan_rules (id, minyan_id, day_type, weekdays, kind, fixed_time, anchor, offset_min, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .bind(randomId(), id, rule.day_type, JSON.stringify(rule.weekdays), rule.kind, rule.fixed_time, rule.anchor, rule.offset_min, nowIso, nowIso),
        );
      });
    }
    await c.env.DB.batch(statements);
    await logAudit(c.env.DB, actorOf(user), 'create_minyan', 'minyan', id, `נוסף מניין "${data.label}" (${data.tefillah})`, null);
    return c.json({ ok: true, id });
  });

  app.patch('/api/admin/minyanim/:id', async (c) => {
    const { minyan, user, lookup } = await loadMinyanWithPerm(c, c.req.param('id'));
    void lookup;
    const current = await c.env.DB.prepare('SELECT * FROM minyanim WHERE id = ?').bind(minyan.id).first<{ id: string; tefillah: Tefillah; label: string; sort_order: number; active: number }>();
    if (!current) throw notFound('המניין לא נמצא');
    const raw = await readJson(c.req.raw);
    const mergedRaw = {
      tefillah: raw.tefillah ?? current.tefillah,
      label: raw.label ?? current.label,
      sort_order: raw.sort_order ?? current.sort_order,
      active: raw.active ?? Boolean(current.active),
    };
    const data = validateMinyanBase(mergedRaw, false);
    await c.env.DB
      .prepare('UPDATE minyanim SET tefillah = ?, label = ?, sort_order = ?, active = ?, updated_at = ? WHERE id = ?')
      .bind(data.tefillah, data.label, data.sort_order, data.active ? 1 : 0, new Date().toISOString(), minyan.id)
      .run();
    await logAudit(c.env.DB, actorOf(user), 'update_minyan', 'minyan', minyan.id, `עודכנו פרטי המניין "${data.label}"`, null);
    return c.json({ ok: true });
  });

  app.put('/api/admin/minyanim/:id/schedule', async (c) => {
    const { minyan, user } = await loadMinyanWithPerm(c, c.req.param('id'));
    const raw = await readJson(c.req.raw);
    const time_source = pickEnum(raw.time_source, ['global', 'custom'] as const, 'time_source', 'מקור הזמן') as TimeSource;
    const days_mask = raw.days_mask === undefined || raw.days_mask === '' ? 127 : toInt(raw.days_mask, 'days_mask', 'ימים פעילים', 1, 127);
    const rules = time_source === 'custom' ? validateRules(raw.rules) : [];
    const nowIso = new Date().toISOString();
    const statements: D1PreparedStatement[] = [
      c.env.DB.prepare('UPDATE minyanim SET time_source = ?, days_mask = ?, updated_at = ? WHERE id = ?').bind(time_source, days_mask, nowIso, minyan.id),
    ];
    if (time_source === 'custom') {
      statements.push(c.env.DB.prepare('DELETE FROM minyan_rules WHERE minyan_id = ?').bind(minyan.id));
      rules.forEach((rule) => {
        statements.push(
          c.env.DB
            .prepare('INSERT INTO minyan_rules (id, minyan_id, day_type, weekdays, kind, fixed_time, anchor, offset_min, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
            .bind(randomId(), minyan.id, rule.day_type, JSON.stringify(rule.weekdays), rule.kind, rule.fixed_time, rule.anchor, rule.offset_min, nowIso, nowIso),
        );
      });
    }
    await c.env.DB.batch(statements);
    await logAudit(c.env.DB, actorOf(user), 'update_minyan_schedule', 'minyan', minyan.id, time_source === 'global' ? 'המניין הועבר לשימוש בברירת המחדל הכללית' : 'לוח הזמנים הפרטני של המניין עודכן', null);
    return c.json({ ok: true });
  });

  app.delete('/api/admin/minyanim/:id', async (c) => {
    const { minyan, user } = await loadMinyanWithPerm(c, c.req.param('id'));
    const row = await c.env.DB.prepare('SELECT label FROM minyanim WHERE id = ?').bind(minyan.id).first<{ label: string }>();
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM schedule_overrides WHERE target_minyan_id = ?').bind(minyan.id),
      c.env.DB.prepare('DELETE FROM minyan_rules WHERE minyan_id = ?').bind(minyan.id),
      c.env.DB.prepare('DELETE FROM minyanim WHERE id = ?').bind(minyan.id),
    ]);
    await logAudit(c.env.DB, actorOf(user), 'delete_minyan', 'minyan', minyan.id, `נמחק המניין "${row?.label ?? ''}"`, null);
    return c.json({ ok: true });
  });

  // ---- Overrides ----
  app.post('/api/admin/shuls/:id/overrides', async (c) => {
    const user = requireAuth(c.get('authUser'));
    const lookup = await getPermissionLookup(c.env.DB, user);
    const shulId = c.req.param('id');
    assertShulPermission(lookup, shulId, 'times');
    await loadShulRow(c.env.DB, shulId);
    const data = await validateOverride(c.env.DB, shulId, await readJson(c.req.raw));
    const id = randomId();
    const nowIso = new Date().toISOString();
    await c.env.DB
      .prepare(
        `INSERT INTO schedule_overrides (id, shul_id, target_minyan_id, kind, start_date, end_date, tefillah, label, time_kind, fixed_time, anchor, offset_min, note, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(id, shulId, data.target_minyan_id, data.kind, data.start_date, data.end_date, data.tefillah, data.label, data.time_kind, data.fixed_time, data.anchor, data.offset_min, data.note, user.id, nowIso, nowIso)
      .run();
    await logAudit(c.env.DB, actorOf(user), 'create_override', 'override', id, `נוספה חריגה: ${OVERRIDE_KIND_LABELS[data.kind]} (${data.start_date}–${data.end_date})`, null);
    return c.json({ ok: true, id });
  });

  app.patch('/api/admin/overrides/:id', async (c) => {
    const { override, user } = await loadOverrideWithPerm(c, c.req.param('id'));
    const data = await validateOverride(c.env.DB, override.shul_id, await readJson(c.req.raw), override.id);
    await c.env.DB
      .prepare(
        `UPDATE schedule_overrides SET target_minyan_id = ?, kind = ?, start_date = ?, end_date = ?, tefillah = ?, label = ?, time_kind = ?, fixed_time = ?, anchor = ?, offset_min = ?, note = ?, updated_at = ? WHERE id = ?`,
      )
      .bind(data.target_minyan_id, data.kind, data.start_date, data.end_date, data.tefillah, data.label, data.time_kind, data.fixed_time, data.anchor, data.offset_min, data.note, new Date().toISOString(), override.id)
      .run();
    await logAudit(c.env.DB, actorOf(user), 'update_override', 'override', override.id, `עודכנה חריגה: ${OVERRIDE_KIND_LABELS[data.kind]} (${data.start_date}–${data.end_date})`, null);
    return c.json({ ok: true });
  });

  app.delete('/api/admin/overrides/:id', async (c) => {
    const { override, user } = await loadOverrideWithPerm(c, c.req.param('id'));
    await c.env.DB.prepare('DELETE FROM schedule_overrides WHERE id = ?').bind(override.id).run();
    await logAudit(c.env.DB, actorOf(user), 'delete_override', 'override', override.id, 'נמחקה חריגה חד־פעמית', null);
    return c.json({ ok: true });
  });
}

