import type { Hono } from 'hono';
import type { AppBindings } from '../context';
import type { MePayload } from '../../shared/types';
import { ROLE_LABELS } from '../../shared/constants';
import {
  acceptInvite,
  authenticatePassword,
  buildLogoutCookie,
  buildSessionCookie,
  claimSetup,
  countActiveSuperAdmins,
  createSession,
  destroySessionFromRequest,
  getSessionUser,
} from '../auth';
import { logAudit } from '../audit';
import { AppError, badRequest, unauthorized } from '../errors';
import { clientIp, enforceRateLimit } from '../rateLimit';
import { readJson } from '../validation';

function isSecureOrigin(origin: string): boolean {
  try {
    return new URL(origin).protocol === 'https:';
  } catch {
    return false;
  }
}

export function registerAuthRoutes(app: Hono<AppBindings>): void {
  app.get('/api/auth/me', async (c) => {
    const fbUser = c.get('fbUser');
    const authUser = c.get('authUser');
    const activeAdmins = await countActiveSuperAdmins(c.env.DB);
    const payload: MePayload = {
      authenticated: Boolean(authUser) || Boolean(fbUser),
      authorized: Boolean(authUser),
      profile: fbUser
        ? { name: fbUser.name ?? null, email: fbUser.email ?? null }
        : authUser
          ? { name: authUser.name, email: authUser.email }
          : null,
      user: authUser
        ? { id: authUser.id, name: authUser.name, email: authUser.email, role: authUser.role, role_label: ROLE_LABELS[authUser.role] }
        : null,
      needs_setup: activeAdmins === 0,
      setup_configured: Boolean(c.env.ADMIN_SETUP_CODE?.trim()),
    };
    return c.json(payload);
  });

  app.post('/api/auth/login', async (c) => {
    const body = await readJson(c.req.raw);
    const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!username || !password) throw badRequest('יש להזין שם משתמש וסיסמה');
    const ip = clientIp(c.req.raw);
    await enforceRateLimit(c.env.DB, `login:${ip}:${username}`, 10, 15 * 60, 'יותר מדי ניסיונות התחברות. יש להמתין 15 דקות ולנסות שוב.');
    const user = await authenticatePassword(c.env.DB, username, password);
    if (!user) throw new AppError(401, 'שם המשתמש או הסיסמה שגויים', 'bad_credentials');
    const session = await createSession(c.env.DB, user.id);
    c.header('Set-Cookie', buildSessionCookie(session.token, isSecureOrigin(c.env.APP_ORIGIN)));
    await logAudit(c.env.DB, { id: user.id, name: user.name }, 'login', 'user', user.id, `${user.name} התחבר/ה למערכת`, null);
    return c.json({ ok: true, user: { id: user.id, name: user.name, role: user.role, role_label: ROLE_LABELS[user.role] } });
  });

  app.post('/api/auth/logout', async (c) => {
    const user = await getSessionUser(c.env.DB, c.req.raw);
    await destroySessionFromRequest(c.env.DB, c.req.raw);
    c.header('Set-Cookie', buildLogoutCookie(isSecureOrigin(c.env.APP_ORIGIN)));
    if (user) {
      await logAudit(c.env.DB, { id: user.id, name: user.name }, 'logout', 'user', user.id, `${user.name} התנתק/ה מהמערכת`, null);
    }
    return c.json({ ok: true });
  });

  app.post('/api/auth/setup', async (c) => {
    const fbUser = c.get('fbUser');
    if (!fbUser) throw unauthorized('יש להתחבר עם Freebuff לפני הקמת מנהל המערכת');
    const body = await readJson(c.req.raw);
    if (typeof body.code !== 'string' || !body.code.trim()) throw badRequest('יש להזין את קוד ההקמה');
    const user = await claimSetup(c.env.DB, c.env, fbUser, body.code, c.req.raw);
    return c.json({ ok: true, user: { id: user.id, name: user.name, role: user.role, role_label: ROLE_LABELS[user.role] } });
  });

  app.post('/api/invite/accept', async (c) => {
    const fbUser = c.get('fbUser');
    if (!fbUser) throw unauthorized('יש להתחבר עם Freebuff כדי לקבל את ההזמנה');
    const body = await readJson(c.req.raw);
    if (typeof body.token !== 'string' || body.token.trim().length < 20) throw badRequest('קישור הזמנה חסר או אינו תקין');
    const user = await acceptInvite(c.env.DB, fbUser, body.token);
    return c.json({ ok: true, user: { id: user.id, name: user.name, role: user.role, role_label: ROLE_LABELS[user.role] } });
  });
}
