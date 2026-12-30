import type { Hono } from 'hono';
import type { AppBindings } from '../context';
import { answerAssistantQuestion, hasActiveAiKey } from '../assistant';
import { AppError, badRequest, notFound } from '../errors';
import { buildHomePayload, buildPublicMeta, buildShulPagePayload, buildUpcomingPayload, loadShulBundles, isGeoCoordinate } from '../schedule';
import { getSettings } from '../settings';
import { readJson } from '../validation';

export function registerPublicRoutes(app: Hono<AppBindings>): void {
  app.get('/api/public/home', async (c) => {
    const settings = await getSettings(c.env.DB);
    const nowMs = Date.now();
    const configured = await hasActiveAiKey(c.env.DB, c.env);
    return c.json(await buildHomePayload(c.env.DB, settings, nowMs, configured));
  });

  app.get('/api/public/meta', async (c) => {
    const settings = await getSettings(c.env.DB);
    const bundles = await loadShulBundles(c.env.DB, { activeOnly: true });
    const configured = await hasActiveAiKey(c.env.DB, c.env);
    return c.json(buildPublicMeta(settings, bundles, configured));
  });

  app.get('/api/public/prayers/upcoming', async (c) => {
    const settings = await getSettings(c.env.DB);
    const neighborhood = (c.req.query('neighborhood') ?? '').trim().slice(0, 60) || null;
    const latRaw = c.req.query('lat');
    const lonRaw = c.req.query('lon');
    const lat = latRaw !== undefined && latRaw !== '' ? Number(latRaw) : null;
    const lon = lonRaw !== undefined && lonRaw !== '' ? Number(lonRaw) : null;
    const geoOk = isGeoCoordinate(lat, lon);
    return c.json(
      await buildUpcomingPayload(c.env.DB, settings, Date.now(), {
        neighborhood: geoOk ? null : neighborhood,
        lat: geoOk ? lat : null,
        lon: geoOk ? lon : null,
      }),
    );
  });

  app.get('/api/public/shuls/:id', async (c) => {
    const id = c.req.param('id');
    const settings = await getSettings(c.env.DB);
    const configured = await hasActiveAiKey(c.env.DB, c.env);
    const payload = await buildShulPagePayload(c.env.DB, id, settings, Date.now(), configured);
    if (!payload) throw notFound('בית הכנסת לא נמצא');
    return c.json(payload);
  });

  app.post('/api/public/assistant', async (c) => {
    const body = await readJson(c.req.raw);
    if (typeof body.message !== 'string') throw badRequest('יש להזין שאלה');
    const message = body.message.trim();
    if (message.length < 2) throw badRequest('השאלה קצרה מדי');
    if (message.length > 500) throw badRequest('השאלה ארוכה מדי (עד 500 תווים)');
    const historyRaw = Array.isArray(body.history) ? body.history : [];
    const history = historyRaw
      .slice(-6)
      .filter((h): h is { role: string; text: string } => typeof h === 'object' && h !== null && typeof (h as { text?: unknown }).text === 'string')
      .map((h) => ({ role: h.role === 'assistant' ? 'assistant' : 'user', text: h.text.slice(0, 700) }));
    const neighborhood = typeof body.neighborhood === 'string' && body.neighborhood.trim() ? body.neighborhood.trim().slice(0, 60) : null;
    const lat = typeof body.lat === 'number' && Number.isFinite(body.lat) ? body.lat : null;
    const lon = typeof body.lon === 'number' && Number.isFinite(body.lon) ? body.lon : null;
    const geoOk = isGeoCoordinate(lat, lon);
    const settings = await getSettings(c.env.DB);
    const answer = await answerAssistantQuestion(
      c.env.DB,
      c.env,
      settings,
      c.req.raw,
      { message, history, neighborhood, lat: geoOk ? lat : null, lon: geoOk ? lon : null },
    );
    return c.json(answer);
  });
}

export { AppError };
