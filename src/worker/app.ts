import { isSameOriginRequest } from '@freebuff/auth';
import { Hono } from 'hono';
import type { AppBindings } from './context';
import type { FbUser } from '../shared/types';
import { ensureBootstrapAdmin, getAuth, getBoundUser, getSessionUser, toFbUser } from './auth';
import { AppError } from './errors';
import { ensureDatabase } from './seed';
import { serveImage } from './uploads';
import { registerPublicRoutes } from './routes/public';
import { registerAuthRoutes } from './routes/auth';
import { registerAdminShulsRoutes } from './routes/admin-shuls';
import { registerAdminAnnouncementsRoutes } from './routes/admin-announcements';
import { registerAdminUsersRoutes } from './routes/admin-users';
import { registerAdminSettingsRoutes } from './routes/admin-settings';

export interface CreateAppOptions {
  resolveFbUser?: (request: Request) => Promise<FbUser | null>;
  seed?: (db: D1Database) => Promise<void>;
}

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "media-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

function applySecurityHeaders(headers: Headers, isApi: boolean): void {
  headers.set('x-content-type-options', 'nosniff');
  headers.set('x-frame-options', 'DENY');
  headers.set('referrer-policy', 'strict-origin-when-cross-origin');
  headers.set('permissions-policy', 'geolocation=(self), camera=(), microphone=(), payment=()');
  if (!headers.has('content-security-policy')) headers.set('content-security-policy', CSP);
  headers.set('cross-origin-opener-policy', 'same-origin-allow-popups');
  if (isApi) headers.set('cache-control', 'private, no-store');
}

export function createApp(options: CreateAppOptions = {}): Hono<AppBindings> {
  const app = new Hono<AppBindings>();

  app.use('*', async (c, next) => {
    await next();
    const headers = new Headers(c.res.headers);
    applySecurityHeaders(headers, c.req.path.startsWith('/api/'));
    const hasNoBody = c.res.status === 204 || c.res.status === 304;
    c.res = new Response(hasNoBody ? null : c.res.body, {
      status: c.res.status,
      statusText: c.res.statusText,
      headers,
    });
  });

  app.use('/api/*', async (c, next) => {
    await ensureDatabase(c.env.DB, options.seed);
    const method = c.req.method.toUpperCase();
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      if (!isSameOriginRequest(c.req.raw, c.env.APP_ORIGIN)) {
        throw new AppError(403, 'בקשה ממקור לא מורשה נדחתה', 'bad_origin');
      }
    }
    const path = c.req.path;
    const needsAuth = path.startsWith('/api/auth') || path.startsWith('/api/invite') || path.startsWith('/api/admin');
    c.set('fbUser', null);
    c.set('authUser', null);
    c.set('lookup', null);
    if (needsAuth) {
      await ensureBootstrapAdmin(c.env.DB, c.env);
      const sessionUser = await getSessionUser(c.env.DB, c.req.raw);
      if (sessionUser) {
        c.set('authUser', sessionUser);
      } else {
        const fb = options.resolveFbUser ? await options.resolveFbUser(c.req.raw) : await getAuth(c.env).getUser(c.req.raw);
        const fbUser = fb ? toFbUser(fb) : null;
        c.set('fbUser', fbUser);
        if (fbUser) c.set('authUser', await getBoundUser(c.env.DB, fbUser));
      }
    }
    await next();
  });

  app.get('/files/*', async (c) => {
    const key = c.req.path.replace(/^\/files\//, '');
    return serveImage(c.req.raw, c.env.FILES, key);
  });

  registerPublicRoutes(app);
  registerAuthRoutes(app);
  registerAdminShulsRoutes(app);
  registerAdminAnnouncementsRoutes(app);
  registerAdminUsersRoutes(app);
  registerAdminSettingsRoutes(app);

  app.all('*', async (c) => {
    if (c.req.path.startsWith('/api/')) {
      return c.json({ error: 'הנתיב המבוקש לא נמצא', code: 'not_found' }, 404);
    }
    return c.env.ASSETS.fetch(c.req.raw);
  });

  app.onError((err, c) => {
    if (err instanceof AppError) {
      return c.json({ error: err.message, code: err.code, fields: err.fields }, err.status as 400 | 401 | 403 | 404 | 409 | 413 | 429 | 500 | 503);
    }
    console.error('Unhandled worker error:', err instanceof Error ? err.message : 'unknown error');
    return c.json({ error: 'שגיאת שרת פנימית. נסו שוב מאוחר יותר.', code: 'internal_error' }, 500);
  });

  return app;
}
