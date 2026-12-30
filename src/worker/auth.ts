import { createFreebuffAuth, type FreebuffAuth, type FreebuffUser } from '@freebuff/auth';
import { INVITE_TTL_HOURS, ROLE_LABELS, type Role } from '../shared/constants';
import type { AuthUser, DbUser, FbUser } from '../shared/types';
import { hashPassword, randomId, randomToken, sha256Base64Url, sha256Hex, timingSafeEqualString, verifyPassword } from './crypto';
import type { Env } from './env';
import { AppError, conflict, forbidden, unauthorized } from './errors';
import { enforceRateLimit, clientIp } from './rateLimit';
import { logAudit } from './audit';

const authCache = new Map<string, FreebuffAuth>();

export function getAuth(env: Env): FreebuffAuth {
  const key = `${env.FREEBUFF_CLIENT_ID}|${env.APP_ORIGIN}|${env.FREEBUFF_ISSUER ?? ''}`;
  let auth = authCache.get(key);
  if (!auth) {
    const url = new URL(env.APP_ORIGIN);
    const isLoopback = url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    auth = createFreebuffAuth({
      clientId: env.FREEBUFF_CLIENT_ID,
      baseUrl: env.APP_ORIGIN,
      issuer: env.FREEBUFF_ISSUER,
      allowInsecureLocalhost: isLoopback,
    });
    authCache.set(key, auth);
  }
  return auth;
}

export function toFbUser(user: FreebuffUser): FbUser {
  return {
    sub: user.sub,
    email: user.email,
    email_verified: user.email_verified,
    name: user.name,
    picture: user.picture,
  };
}

export async function getBoundUser(db: D1Database, fbUser: FbUser): Promise<AuthUser | null> {
  if (!fbUser?.sub) return null;
  const row = await db
    .prepare('SELECT id, auth_sub, username, email, name, role, active, last_login_at FROM users WHERE auth_sub = ? AND active = 1')
    .bind(fbUser.sub)
    .first<Pick<DbUser, 'id' | 'auth_sub' | 'username' | 'email' | 'name' | 'role' | 'active' | 'last_login_at'>>();
  if (!row || !row.auth_sub) return null;
  const lastMs = row.last_login_at ? Date.parse(row.last_login_at) : 0;
  if (!lastMs || Date.now() - lastMs > 15 * 60 * 1000) {
    const nowIso = new Date().toISOString();
    await db.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?').bind(nowIso, nowIso, row.id).run();
  }
  return { id: row.id, name: row.name, email: row.email, role: row.role, auth_sub: row.auth_sub, username: row.username };
}

export function roleLabel(role: Role): string {
  return ROLE_LABELS[role] ?? role;
}

export function assertRole(user: AuthUser, roles: Role[]): void {
  if (!roles.includes(user.role)) throw forbidden('אין לך הרשאה לפעולה זו');
}

export function assertPermission(condition: boolean, message = 'אין לך הרשאה לפעולה זו'): void {
  if (!condition) throw forbidden(message);
}

export interface AssignmentPermissions {
  details: boolean;
  times: boolean;
  announcements: boolean;
}

export async function loadAssignedShuls(db: D1Database, userId: string): Promise<Map<string, AssignmentPermissions>> {
  const rows = await db
    .prepare('SELECT shul_id, can_edit_details, can_edit_times, can_manage_announcements FROM shul_assignments WHERE user_id = ?')
    .bind(userId)
    .all<{ shul_id: string; can_edit_details: number; can_edit_times: number; can_manage_announcements: number }>();
  const map = new Map<string, AssignmentPermissions>();
  for (const row of rows.results ?? []) {
    map.set(row.shul_id, {
      details: Boolean(row.can_edit_details),
      times: Boolean(row.can_edit_times),
      announcements: Boolean(row.can_manage_announcements),
    });
  }
  return map;
}

export async function createInvite(
  db: D1Database,
  userId: string,
  createdBy: string,
): Promise<{ token: string; expires_at: string; path: string }> {
  const token = randomToken(32);
  const tokenHash = await sha256Base64Url(token);
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const expiresAt = new Date(now + INVITE_TTL_HOURS * 3600000).toISOString();
  await db.prepare('DELETE FROM invites WHERE user_id = ? AND used_at IS NULL').bind(userId).run();
  await db
    .prepare('INSERT INTO invites (id, user_id, token_hash, expires_at, used_at, created_by, created_at) VALUES (?, ?, ?, ?, NULL, ?, ?)')
    .bind(randomId(), userId, tokenHash, expiresAt, createdBy, nowIso)
    .run();
  return { token, expires_at: expiresAt, path: `/admin/invite/${token}` };
}

export async function acceptInvite(db: D1Database, fbUser: FbUser, token: string): Promise<AuthUser> {
  const tokenHash = await sha256Base64Url(token.trim());
  const nowIso = new Date().toISOString();
  const invite = await db
    .prepare('SELECT id, user_id, expires_at, used_at FROM invites WHERE token_hash = ?')
    .bind(tokenHash)
    .first<{ id: string; user_id: string; expires_at: string; used_at: string | null }>();
  if (!invite) throw new AppError(400, 'קישור ההזמנה אינו תקין או שכבר נוצל', 'invalid_invite');
  const user = await db.prepare('SELECT * FROM users WHERE id = ?').bind(invite.user_id).first<DbUser>();
  if (!user) throw new AppError(400, 'קישור ההזמנה אינו תקין', 'invalid_invite');
  if (invite.used_at) {
    if (user.auth_sub === fbUser.sub && user.active) {
      return { id: user.id, name: user.name, email: user.email, role: user.role, auth_sub: user.auth_sub };
    }
    throw new AppError(400, 'קישור ההזמנה כבר נוצל', 'invite_used');
  }
  if (Date.parse(invite.expires_at) <= Date.now()) throw new AppError(400, 'תוקף קישור ההזמנה פג. יש לבקש קישור חדש ממנהל המערכת.', 'invite_expired');
  if (!user.active) throw new AppError(403, 'המשתמש מושבת. יש לפנות למנהל המערכת.', 'user_disabled');
  if (user.auth_sub && user.auth_sub !== fbUser.sub) {
    throw new AppError(409, 'המשתמש כבר משויך לחשבון התחברות אחר', 'already_linked');
  }
  const existing = await db.prepare('SELECT id FROM users WHERE auth_sub = ? AND id <> ?').bind(fbUser.sub, user.id).first<{ id: string }>();
  if (existing) throw new AppError(409, 'חשבון ההתחברות הזה כבר משויך למשתמש אחר במערכת', 'sub_in_use');
  await db.batch([
    db.prepare('UPDATE users SET auth_sub = ?, last_login_at = ?, updated_at = ? WHERE id = ?').bind(fbUser.sub, nowIso, nowIso, user.id),
    db.prepare('UPDATE invites SET used_at = ? WHERE id = ?').bind(nowIso, invite.id),
    db.prepare('UPDATE invites SET used_at = ? WHERE user_id = ? AND used_at IS NULL').bind(nowIso, user.id),
  ]);
  await logAudit(db, { id: user.id, name: user.name }, 'accept_invite', 'user', user.id, `${user.name} הצטרף/ה למערכת בתפקיד ${roleLabel(user.role)}`, null);
  return { id: user.id, name: user.name, email: user.email, role: user.role, auth_sub: fbUser.sub };
}

export async function countActiveSuperAdmins(db: D1Database): Promise<number> {
  const row = await db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'super_admin' AND active = 1").first<{ c: number }>();
  return Number(row?.c ?? 0);
}

/* ----------------------------- Password sessions --------------------------- */

export const SESSION_COOKIE = 'zf_session';
export const SESSION_TTL_DAYS = 14;

const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;

export function normalizeUsername(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export function isValidUsername(value: string): boolean {
  return USERNAME_RE.test(value);
}

export function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    const name = part.slice(0, idx).trim();
    const raw = part.slice(idx + 1).trim();
    if (!name) continue;
    try {
      out[name] = decodeURIComponent(raw);
    } catch {
      out[name] = raw;
    }
  }
  return out;
}

function sessionCookie(token: string, maxAgeSeconds: number, secure: boolean): string {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure ? '; Secure' : ''}`;
}

export function buildSessionCookie(token: string, secure: boolean): string {
  return sessionCookie(token, SESSION_TTL_DAYS * 86400, secure);
}

export function buildLogoutCookie(secure: boolean): string {
  return sessionCookie('', 0, secure);
}

export async function createSession(db: D1Database, userId: string): Promise<{ token: string; expires_at: string }> {
  const token = randomToken(32);
  const id = await sha256Hex(token);
  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  const expiresAt = new Date(now + SESSION_TTL_DAYS * 86400000).toISOString();
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(nowIso),
    db.prepare('INSERT INTO sessions (id, user_id, created_at, expires_at, last_seen_at) VALUES (?, ?, ?, ?, ?)').bind(id, userId, nowIso, expiresAt, nowIso),
  ]);
  return { token, expires_at: expiresAt };
}

export async function getSessionUser(db: D1Database, request: Request): Promise<AuthUser | null> {
  const token = parseCookies(request.headers.get('cookie'))[SESSION_COOKIE];
  if (!token) return null;
  const id = await sha256Hex(token);
  const row = await db
    .prepare(
      `SELECT u.id, u.name, u.email, u.role, u.auth_sub, u.username, u.active, s.id AS session_id, s.expires_at AS session_expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`,
    )
    .bind(id)
    .first<{
      id: string;
      name: string;
      email: string | null;
      role: Role;
      auth_sub: string | null;
      username: string | null;
      active: number;
      session_id: string;
      session_expires_at: string;
    }>();
  if (!row) return null;
  if (!row.active || Date.parse(row.session_expires_at) <= Date.now()) {
    await db.prepare('DELETE FROM sessions WHERE id = ?').bind(row.session_id).run();
    return null;
  }
  return { id: row.id, name: row.name, email: row.email, role: row.role, auth_sub: row.auth_sub, username: row.username };
}

export async function destroySessionFromRequest(db: D1Database, request: Request): Promise<void> {
  const token = parseCookies(request.headers.get('cookie'))[SESSION_COOKIE];
  if (!token) return;
  const id = await sha256Hex(token);
  await db.prepare('DELETE FROM sessions WHERE id = ?').bind(id).run();
}

export async function destroyUserSessions(db: D1Database, userId: string, keepRequest?: Request): Promise<void> {
  let keepId: string | null = null;
  if (keepRequest) {
    const token = parseCookies(keepRequest.headers.get('cookie'))[SESSION_COOKIE];
    if (token) keepId = await sha256Hex(token);
  }
  if (keepId) {
    await db.prepare('DELETE FROM sessions WHERE user_id = ? AND id <> ?').bind(userId, keepId).run();
  } else {
    await db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId).run();
  }
}

const dummyPasswordHashPromise = hashPassword('invalid-password-placeholder');

export async function authenticatePassword(db: D1Database, usernameRaw: unknown, passwordRaw: unknown): Promise<AuthUser | null> {
  const username = normalizeUsername(usernameRaw);
  const password = typeof passwordRaw === 'string' ? passwordRaw : '';
  if (!username || !password) return null;
  const row = await db
    .prepare('SELECT id, name, email, role, auth_sub, username, password_hash, active FROM users WHERE lower(username) = ? LIMIT 1')
    .bind(username)
    .first<Pick<DbUser, 'id' | 'name' | 'email' | 'role' | 'auth_sub' | 'username' | 'password_hash' | 'active'>>();
  // Always run one PBKDF2 derivation to avoid leaking whether the username exists.
  const stored = row?.password_hash || (await dummyPasswordHashPromise);
  const valid = await verifyPassword(password, stored);
  if (!row || !row.active || !row.password_hash || !valid) return null;
  const nowIso = new Date().toISOString();
  await db.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?').bind(nowIso, nowIso, row.id).run();
  return { id: row.id, name: row.name, email: row.email, role: row.role, auth_sub: row.auth_sub, username: row.username };
}

const bootstrapCache = new WeakMap<object, string>();

/** Creates the initial password-protected super admin from ADMIN_USERNAME/ADMIN_PASSWORD (once). */
export async function ensureBootstrapAdmin(db: D1Database, env: Env): Promise<void> {
  const envPassword = env.ADMIN_PASSWORD?.trim();
  if (!envPassword) return;
  const cacheKey = `${env.ADMIN_USERNAME ?? ''}|${envPassword}`;
  if (bootstrapCache.get(db as object) === cacheKey) return;
  const username = normalizeUsername(env.ADMIN_USERNAME || 'admin');
  if (!isValidUsername(username)) {
    bootstrapCache.set(db as object, cacheKey);
    return;
  }
  const existing = await db.prepare('SELECT id FROM users WHERE lower(username) = ? LIMIT 1').bind(username).first<{ id: string }>();
  if (existing) {
    bootstrapCache.set(db as object, cacheKey);
    return;
  }
  const anyPasswordAdmin = await db
    .prepare("SELECT id FROM users WHERE role = 'super_admin' AND active = 1 AND password_hash IS NOT NULL LIMIT 1")
    .first<{ id: string }>();
  if (anyPasswordAdmin) {
    bootstrapCache.set(db as object, cacheKey);
    return;
  }
  const nowIso = new Date().toISOString();
  const hash = await hashPassword(envPassword);
  const id = randomId();
  await db
    .prepare(
      `INSERT INTO users (id, auth_sub, username, password_hash, email, name, role, active, created_at, updated_at, last_login_at)
       VALUES (?, NULL, ?, ?, NULL, 'מנהל המערכת', 'super_admin', 1, ?, ?, NULL)`,
    )
    .bind(id, username, hash, nowIso, nowIso)
    .run();
  await logAudit(db, { id, name: 'מנהל המערכת' }, 'bootstrap_admin', 'user', id, 'הוקם מנהל מערכת ראשי עם סיסמה ראשונית', null);
  bootstrapCache.set(db as object, cacheKey);
}

export async function claimSetup(db: D1Database, env: Env, fbUser: FbUser, code: string, request: Request): Promise<AuthUser> {
  const configuredCode = env.ADMIN_SETUP_CODE?.trim();
  if (!configuredCode) throw new AppError(503, 'הקמת מנהל ראשוני אינה מוגדרת בשרת (חסר ADMIN_SETUP_CODE)', 'setup_not_configured');
  const ipHash = await sha256Hex(`${clientIp(request)}|${env.SETTINGS_ENCRYPTION_KEY ?? 'setup'}`);
  await enforceRateLimit(db, `setup:${ipHash}`, 8, 15 * 60, 'יותר מדי ניסיונות הקמה. יש להמתין 15 דקות.');

  const existingAdmin = await db
    .prepare("SELECT id, name, email, role, auth_sub FROM users WHERE role = 'super_admin' AND active = 1 AND auth_sub IS NOT NULL LIMIT 1")
    .first<{ id: string; name: string; email: string | null; role: Role; auth_sub: string }>();
  if (existingAdmin) {
    if (existingAdmin.auth_sub === fbUser.sub) {
      return { id: existingAdmin.id, name: existingAdmin.name, email: existingAdmin.email, role: existingAdmin.role, auth_sub: existingAdmin.auth_sub };
    }
    throw conflict('מנהל מערכת ראשי כבר הוגדר במערכת. יש לפנות אליו לקבלת הרשאה.');
  }
  if (!timingSafeEqualString(code.trim(), configuredCode)) {
    throw new AppError(400, 'קוד ההקמה שגוי', 'bad_setup_code');
  }
  const alreadyBound = await db.prepare('SELECT id FROM users WHERE auth_sub = ?').bind(fbUser.sub).first<{ id: string }>();
  if (alreadyBound) throw conflict('חשבון ההתחברות כבר משויך למשתמש אחר. יש להשתמש בחשבון מנהל אחר.');
  const nowIso = new Date().toISOString();
  const id = randomId();
  const name = (fbUser.name || 'מנהל מערכת ראשי').trim() || 'מנהל מערכת ראשי';
  await db
    .prepare(
      `INSERT INTO users (id, auth_sub, email, name, role, active, created_at, updated_at, last_login_at)
       VALUES (?, ?, ?, ?, 'super_admin', 1, ?, ?, ?)`,
    )
    .bind(id, fbUser.sub, fbUser.email ?? null, name, nowIso, nowIso, nowIso)
    .run();
  await logAudit(db, { id, name }, 'setup_admin', 'user', id, 'הוקם מנהל המערכת הראשי הראשון', null);
  return { id, name, email: fbUser.email ?? null, role: 'super_admin', auth_sub: fbUser.sub };
}

export function requireAuth(user: AuthUser | null): AuthUser {
  if (!user) throw unauthorized('נדרשת התחברות למערכת');
  return user;
}

export async function getPermissionLookup(db: D1Database, user: AuthUser): Promise<import('./schedule').PermissionLookup> {
  const isSuper = user.role === 'super_admin';
  const isManager = user.role === 'gabai_manager';
  const assigned = new Map<string, { details: boolean; times: boolean; announcements: boolean }>();
  if (!isSuper && !isManager) {
    const raw = await loadAssignedShuls(db, user.id);
    for (const [shulId, perms] of raw) assigned.set(shulId, perms);
  }
  return { role: user.role, isSuper, isManager, assigned };
}
