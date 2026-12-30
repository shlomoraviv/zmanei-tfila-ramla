import type { Hono } from 'hono';
import type { AppBindings } from '../context';
import { ROLE_LABELS, ROLES, type Role } from '../../shared/constants';
import type { AdminUserDto, DbUser } from '../../shared/types';
import { actorOf, logAudit } from '../audit';
import {
  assertRole,
  countActiveSuperAdmins,
  createInvite,
  destroyUserSessions,
  isValidUsername,
  normalizeUsername,
  requireAuth,
} from '../auth';
import { hashPassword, randomId, randomPassword } from '../crypto';
import { badRequest, conflict, notFound } from '../errors';
import { isEmail, isRecord, pickEnum, readJson, reqString, toBool } from '../validation';

async function listUsers(db: D1Database): Promise<AdminUserDto[]> {
  const users = (await db.prepare('SELECT * FROM users ORDER BY created_at, name').all<DbUser>()).results ?? [];
  const assignments = (await db
    .prepare(
      `SELECT a.user_id, a.shul_id, s.name AS shul_name, a.can_edit_details, a.can_edit_times, a.can_manage_announcements
       FROM shul_assignments a JOIN shuls s ON s.id = a.shul_id ORDER BY s.sort_order, s.name`,
    )
    .all<{ user_id: string; shul_id: string; shul_name: string; can_edit_details: number; can_edit_times: number; can_manage_announcements: number }>()).results ?? [];
  const invites = (await db.prepare('SELECT user_id, expires_at FROM invites WHERE used_at IS NULL ORDER BY created_at DESC').all<{ user_id: string; expires_at: string }>()).results ?? [];
  const nowMs = Date.now();
  const assignByUser = new Map<string, AdminUserDto['assignments']>();
  for (const a of assignments) {
    const list = assignByUser.get(a.user_id) ?? [];
    list.push({
      shul_id: a.shul_id,
      shul_name: a.shul_name,
      can_edit_details: Boolean(a.can_edit_details),
      can_edit_times: Boolean(a.can_edit_times),
      can_manage_announcements: Boolean(a.can_manage_announcements),
    });
    assignByUser.set(a.user_id, list);
  }
  const inviteByUser = new Map<string, string>();
  for (const inv of invites) {
    if (Date.parse(inv.expires_at) > nowMs && !inviteByUser.has(inv.user_id)) inviteByUser.set(inv.user_id, inv.expires_at);
  }
  return users.map((u) => ({
    id: u.id,
    name: u.name,
    username: u.username ?? '',
    email: u.email ?? '',
    role: u.role,
    active: Boolean(u.active),
    linked: Boolean(u.auth_sub),
    has_password: Boolean(u.password_hash),
    created_at: u.created_at,
    last_login_at: u.last_login_at,
    assignments: assignByUser.get(u.id) ?? [],
    invite_pending: inviteByUser.has(u.id),
    invite_expires_at: inviteByUser.get(u.id) ?? null,
  }));
}

function normalizeEmail(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw badRequest('כתובת המייל אינה תקינה', { email: 'כתובת לא תקינה' });
  const email = value.trim().toLowerCase();
  if (!email) return null;
  if (!isEmail(email)) throw badRequest('כתובת המייל אינה תקינה', { email: 'כתובת לא תקינה' });
  return email;
}

function parseUsernameInput(value: unknown, required: boolean): string | null {
  if (value === undefined || value === null || value === '') {
    if (required) throw badRequest('יש להזין שם משתמש', { username: 'יש להזין שם משתמש' });
    return null;
  }
  const username = normalizeUsername(value);
  if (!isValidUsername(username)) {
    throw badRequest('שם המשתמש חייב להכיל 3–32 תווים באנגלית, ספרות, נקודה, מקף או קו תחתון', { username: 'שם משתמש לא תקין' });
  }
  return username;
}

function deriveUsernameBase(email: string | null): string {
  const source = email ? email.split('@')[0] : '';
  let base = normalizeUsername(source).replace(/[^a-z0-9._-]/g, '');
  if (base.length < 3) base = 'gabai';
  return base.slice(0, 26);
}

async function ensureUniqueUsername(db: D1Database, desired: string, excludeId?: string): Promise<string> {
  let candidate = desired;
  for (let i = 0; i < 50; i += 1) {
    const dup = await db
      .prepare('SELECT id FROM users WHERE lower(username) = lower(?) AND id <> ? LIMIT 1')
      .bind(candidate, excludeId ?? '')
      .first<{ id: string }>();
    if (!dup) return candidate;
    const suffix = i === 0 ? '2' : String(i + 2);
    candidate = `${desired.slice(0, Math.max(3, 30 - suffix.length))}${suffix}`;
  }
  return `${desired.slice(0, 20)}${Math.floor(Math.random() * 9000 + 1000)}`;
}

async function normalizeAssignments(db: D1Database, value: unknown): Promise<Array<{ shul_id: string; details: boolean; times: boolean; announcements: boolean }>> {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw badRequest('רשימת שיוכי בתי הכנסת אינה תקינה');
  const shulRows = (await db.prepare('SELECT id FROM shuls').all<{ id: string }>()).results ?? [];
  const validIds = new Set(shulRows.map((r) => r.id));
  const seen = new Set<string>();
  const out: Array<{ shul_id: string; details: boolean; times: boolean; announcements: boolean }> = [];
  for (const raw of value) {
    if (!isRecord(raw)) throw badRequest('שיוך בית כנסת אינו תקין');
    const shulId = reqString(raw.shul_id, 'shul_id', 'בית כנסת', { max: 80 });
    if (!validIds.has(shulId)) throw badRequest('אחד מבתי הכנסת שנבחרו אינו קיים', { assignments: 'בית כנסת לא נמצא' });
    if (seen.has(shulId)) continue;
    seen.add(shulId);
    out.push({
      shul_id: shulId,
      details: toBool(raw.can_edit_details),
      times: toBool(raw.can_edit_times),
      announcements: toBool(raw.can_manage_announcements),
    });
  }
  return out;
}

async function replaceAssignments(db: D1Database, userId: string, assignments: Array<{ shul_id: string; details: boolean; times: boolean; announcements: boolean }>): Promise<void> {
  const statements: D1PreparedStatement[] = [db.prepare('DELETE FROM shul_assignments WHERE user_id = ?').bind(userId)];
  for (const a of assignments) {
    statements.push(
      db
        .prepare('INSERT INTO shul_assignments (user_id, shul_id, can_edit_details, can_edit_times, can_manage_announcements) VALUES (?, ?, ?, ?, ?)')
        .bind(userId, a.shul_id, a.details ? 1 : 0, a.times ? 1 : 0, a.announcements ? 1 : 0),
    );
  }
  await db.batch(statements);
}

export function registerAdminUsersRoutes(app: Hono<AppBindings>): void {
  app.get('/api/admin/users', async (c) => {
    const user = requireAuth(c.get('authUser'));
    assertRole(user, ['super_admin']);
    return c.json({ users: await listUsers(c.env.DB), roles: ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] })) });
  });

  app.post('/api/admin/users', async (c) => {
    const user = requireAuth(c.get('authUser'));
    assertRole(user, ['super_admin']);
    const body = await readJson(c.req.raw);
    const name = reqString(body.name, 'name', 'שם מלא', { min: 2, max: 80 });
    const email = normalizeEmail(body.email);
    const role = pickEnum(body.role, ROLES as readonly Role[], 'role', 'תפקיד');
    const active = body.active === undefined ? true : toBool(body.active);
    const providedUsername = parseUsernameInput(body.username, false);
    let username: string;
    if (providedUsername) {
      const dup = await c.env.DB.prepare('SELECT id FROM users WHERE lower(username) = lower(?) LIMIT 1').bind(providedUsername).first<{ id: string }>();
      if (dup) throw conflict('שם המשתמש כבר תפוס במערכת');
      username = providedUsername;
    } else {
      username = await ensureUniqueUsername(c.env.DB, deriveUsernameBase(email));
    }
    if (email) {
      const dup = await c.env.DB.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').bind(email).first<{ id: string }>();
      if (dup) throw conflict('כתובת המייל כבר רשומה במערכת');
    }
    const assignments = role === 'gabai_regional' ? await normalizeAssignments(c.env.DB, body.assignments) : [];
    const id = randomId();
    const nowIso = new Date().toISOString();
    const generatedPassword = randomPassword();
    const passwordHash = await hashPassword(generatedPassword);
    await c.env.DB
      .prepare('INSERT INTO users (id, auth_sub, username, password_hash, email, name, role, active, created_at, updated_at) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, username, passwordHash, email, name, role, active ? 1 : 0, nowIso, nowIso)
      .run();
    if (assignments.length) await replaceAssignments(c.env.DB, id, assignments);
    const invite = await createInvite(c.env.DB, id, user.id);
    await logAudit(c.env.DB, actorOf(user), 'create_user', 'user', id, `נוצר משתמש "${name}" (${username}) בתפקיד ${ROLE_LABELS[role]}` + (assignments.length ? ` עם שיוך ל־${assignments.length} בתי כנסת` : ''), null);
    return c.json({
      ok: true,
      id,
      username,
      generated_password: generatedPassword,
      invite_path: invite.path,
      invite_expires_at: invite.expires_at,
      users: await listUsers(c.env.DB),
    });
  });

  app.patch('/api/admin/users/:id', async (c) => {
    const actor = requireAuth(c.get('authUser'));
    assertRole(actor, ['super_admin']);
    const id = c.req.param('id');
    const target = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<DbUser>();
    if (!target) throw notFound('המשתמש לא נמצא');
    const body = await readJson(c.req.raw);
    const name = body.name !== undefined ? reqString(body.name, 'name', 'שם מלא', { min: 2, max: 80 }) : target.name;
    const email = body.email !== undefined ? normalizeEmail(body.email) : target.email;
    const role = body.role !== undefined ? pickEnum(body.role, ROLES as readonly Role[], 'role', 'תפקיד') : target.role;
    const active = body.active !== undefined ? toBool(body.active) : Boolean(target.active);
    const newUsername = body.username !== undefined ? parseUsernameInput(body.username, true) : target.username;
    if (newUsername && newUsername.toLowerCase() !== (target.username ?? '').toLowerCase()) {
      const dup = await c.env.DB.prepare('SELECT id FROM users WHERE lower(username) = lower(?) AND id <> ? LIMIT 1').bind(newUsername, id).first<{ id: string }>();
      if (dup) throw conflict('שם המשתמש כבר תפוס במערכת');
    }
    if (email && email.toLowerCase() !== (target.email ?? '').toLowerCase()) {
      const dup = await c.env.DB.prepare('SELECT id FROM users WHERE lower(email) = lower(?) AND id <> ?').bind(email, id).first<{ id: string }>();
      if (dup) throw conflict('כתובת המייל כבר רשומה במערכת');
    }
    if (id === actor.id && (!active || role !== 'super_admin')) throw conflict('אי אפשר לשנות את התפקיד או להשבית את החשבון שאיתו אתה מחובר.');
    const removingSuper = target.role === 'super_admin' && target.active && (role !== 'super_admin' || !active);
    if (removingSuper && (await countActiveSuperAdmins(c.env.DB)) <= 1) {
      throw conflict('אי אפשר להסיר או להשבית את מנהל המערכת הראשי האחרון.');
    }
    const nowIso = new Date().toISOString();
    await c.env.DB.prepare('UPDATE users SET name = ?, username = ?, email = ?, role = ?, active = ?, updated_at = ? WHERE id = ?').bind(name, newUsername, email, role, active ? 1 : 0, nowIso, id).run();
    const statements: D1PreparedStatement[] = [];
    if (role !== 'gabai_regional') statements.push(c.env.DB.prepare('DELETE FROM shul_assignments WHERE user_id = ?').bind(id));
    if (!active) {
      statements.push(c.env.DB.prepare('UPDATE invites SET used_at = ? WHERE user_id = ? AND used_at IS NULL').bind(nowIso, id));
      statements.push(c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id));
    }
    if (statements.length) await c.env.DB.batch(statements);
    await logAudit(c.env.DB, actorOf(actor), 'update_user', 'user', id, `עודכן משתמש "${name}" (${ROLE_LABELS[role]}, ${active ? 'פעיל' : 'מושבת'})`, null);
    return c.json({ ok: true, users: await listUsers(c.env.DB) });
  });

  app.delete('/api/admin/users/:id', async (c) => {
    const actor = requireAuth(c.get('authUser'));
    assertRole(actor, ['super_admin']);
    const id = c.req.param('id');
    if (id === actor.id) throw conflict('אי אפשר למחוק את החשבון שאיתו אתה מחובר.');
    const target = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<DbUser>();
    if (!target) throw notFound('המשתמש לא נמצא');
    if (target.role === 'super_admin' && target.active && (await countActiveSuperAdmins(c.env.DB)) <= 1) {
      throw conflict('אי אפשר למחוק את מנהל המערכת הראשי האחרון.');
    }
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
      c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(id),
    ]);
    await logAudit(c.env.DB, actorOf(actor), 'delete_user', 'user', id, `נמחק משתמש "${target.name}" (${ROLE_LABELS[target.role]})`, null);
    return c.json({ ok: true, users: await listUsers(c.env.DB) });
  });

  app.post('/api/admin/users/:id/password', async (c) => {
    const actor = requireAuth(c.get('authUser'));
    assertRole(actor, ['super_admin']);
    const id = c.req.param('id');
    const target = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<DbUser>();
    if (!target) throw notFound('המשתמש לא נמצא');
    const username = target.username ?? (await ensureUniqueUsername(c.env.DB, deriveUsernameBase(target.email)));
    const generatedPassword = randomPassword();
    const passwordHash = await hashPassword(generatedPassword);
    const nowIso = new Date().toISOString();
    await c.env.DB
      .prepare('UPDATE users SET username = ?, password_hash = ?, updated_at = ? WHERE id = ?')
      .bind(username, passwordHash, nowIso, id)
      .run();
    await destroyUserSessions(c.env.DB, id, actor.id === id ? c.req.raw : undefined);
    await logAudit(c.env.DB, actorOf(actor), 'reset_password', 'user', id, `אופסה הסיסמה של "${target.name}" (${username}) וכל ההתחברויות הפעילות שלו נותקו`, null);
    return c.json({ ok: true, id, username, generated_password: generatedPassword, users: await listUsers(c.env.DB) });
  });

  app.post('/api/admin/users/:id/invite', async (c) => {
    const actor = requireAuth(c.get('authUser'));
    assertRole(actor, ['super_admin']);
    const id = c.req.param('id');
    const target = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<DbUser>();
    if (!target) throw notFound('המשתמש לא נמצא');
    if (!target.active) throw conflict('המשתמש מושבת. יש להפעיל אותו לפני יצירת קישור הזמנה.');
    if (target.auth_sub) throw conflict('המשתמש כבר מחובר למערכת; אין צורך בקישור הזמנה חדש.');
    const invite = await createInvite(c.env.DB, id, actor.id);
    await logAudit(c.env.DB, actorOf(actor), 'create_invite', 'user', id, `נוצר קישור הזמנה חדש עבור "${target.name}". הקישור הקודם בוטל.`, null);
    return c.json({ ok: true, invite_path: invite.path, invite_expires_at: invite.expires_at, users: await listUsers(c.env.DB) });
  });

  app.put('/api/admin/users/:id/assignments', async (c) => {
    const actor = requireAuth(c.get('authUser'));
    assertRole(actor, ['super_admin']);
    const id = c.req.param('id');
    const target = await c.env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first<DbUser>();
    if (!target) throw notFound('המשתמש לא נמצא');
    if (target.role !== 'gabai_regional') throw badRequest('שיוך בתי כנסת רלוונטי רק למשתמש בתפקיד גבאי אזורי');
    const body = await readJson(c.req.raw);
    const assignments = await normalizeAssignments(c.env.DB, body.assignments);
    await replaceAssignments(c.env.DB, id, assignments);
    await logAudit(c.env.DB, actorOf(actor), 'update_assignments', 'user', id, `עודכנו שיוכי בתי הכנסת של "${target.name}" (${assignments.length} בתי כנסת)`, null);
    return c.json({ ok: true, users: await listUsers(c.env.DB) });
  });
}

