import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadShulBundles, resolveDayRaw } from '../src/worker/schedule';
import { getSettings } from '../src/worker/settings';
import { formatIsraelTime } from '../src/worker/zmanim';
import { call, createAdminApp, createTestCtx, bootSuper } from './helpers';

let ipCounter = 10;
function nextIp(): string {
  ipCounter += 1;
  return `203.0.113.${ipCounter - 200}`;
}

async function ask(ctx: Awaited<ReturnType<typeof createTestCtx>>, body: Record<string, unknown>, ip?: string) {
  return call(ctx, 'POST', '/api/public/assistant', {
    body,
    headers: { 'x-forwarded-for': ip ?? nextIp() },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('העוזר החכם — מצב ישיר (ללא מפתח AI) והבנת כוונה', () => {
  it('עונה מהנתונים האמיתיים בלבד, מכבד שכונה/נוסח/סוג תפילה, ומצהיר במפורש כאשר אין נתונים', async () => {
    const ctx = await createAdminApp();
    const meta = await call(ctx, 'GET', '/api/public/meta');
    expect(meta.status).toBe(200);
    expect(meta.json.assistant).toMatchObject({ enabled: true, configured: false });
    expect(meta.json.assistant.greeting).toContain('שלום');

    // "מתי המניין הקרוב ביותר למנחה?" in a selected neighborhood.
    const mincha = await ask(ctx, { message: 'מתי המניין הקרוב ביותר למנחה?', neighborhood: 'מרכז העיר' });
    expect(mincha.status).toBe(200);
    expect(mincha.json.mode).toBe('fallback');
    expect(mincha.json.model).toBeNull();
    expect(mincha.json.notice).toContain('אינו מוגדר');
    expect(mincha.json.answer).toContain('מנחה');
    expect(mincha.json.sources.length).toBeGreaterThan(0);
    for (const source of mincha.json.sources) expect(source.neighborhood).toBe('מרכז העיר');
    expect(mincha.json.answer).toMatch(/משכן יעקב|אורחות חיים/);
    expect(mincha.json.suggestions.length).toBeGreaterThan(0);

    // Nusach question within the neighborhood: only Sephardi shuls in that neighborhood.
    const sephardi = await ask(ctx, { message: 'איזה בתי כנסת באזור שלי מתפללים נוסח ספרדי?', neighborhood: 'מרכז העיר' });
    expect(sephardi.status).toBe(200);
    expect(sephardi.json.answer).toContain('אורחות חיים');
    expect(sephardi.json.answer).not.toContain('אור הלבנה');
    expect(sephardi.json.sources.map((s: any) => s.id)).toEqual(['orchot-chaim']);

    // No location given: must ask for a neighborhood instead of pretending to know the area.
    const noArea = await ask(ctx, { message: 'איזה בתי כנסת באזור שלי מתפללים נוסח ספרדי?' });
    expect(noArea.status).toBe(200);
    expect(noArea.json.answer).toMatch(/שכונה|מיקום/);
    expect(noArea.json.answer).toContain('נוסח ספרדי');

    const noAreaMaariv = await ask(ctx, { message: 'מתי יש ערבית באזור שלי?' });
    expect(noAreaMaariv.status).toBe(200);
    expect(noAreaMaariv.json.answer).toMatch(/שכונה|מיקום/);
    expect(noAreaMaariv.json.sources.length).toBeGreaterThan(0);

    // Unknown neighborhood: explicit "no data" and no invented sources.
    const missing = await ask(ctx, { message: 'איזה בתי כנסת יש כאן?', neighborhood: 'שכונת הדמיון' });
    expect(missing.status).toBe(200);
    expect(missing.json.answer).toContain('לא נמצאו');
    expect(missing.json.answer).toContain('שכונת הדמיון');
    expect(missing.json.sources).toEqual([]);

    const missingTimes = await ask(ctx, { message: 'מתי יש מנחה באזור שלי?', neighborhood: 'שכונת הדמיון' });
    expect(missingTimes.json.answer).toContain('לא נמצאו');
    expect(missingTimes.json.sources).toEqual([]);

    // Geo inside Ramla returns real, nearby shuls.
    const geo = await ask(ctx, { message: 'מתי יש שחרית עכשיו?', lat: 31.929, lon: 34.8665 });
    expect(geo.status).toBe(200);
    expect(geo.json.mode).toBe('fallback');
    expect(geo.json.answer).toContain('שחרית');
    expect(geo.json.sources.length).toBeGreaterThan(0);
    const validShuls = ['or-halevana', 'mishkan-yaakov', 'ohel-moshe', 'shaarei-shalom', 'maayan-hachaim', 'beit-midrash-ramot', 'kehilat-yedidya', 'orchot-chaim'];
    for (const s of geo.json.sources) expect(validShuls).toContain(s.id);

    // Geo far away: explicit statement that there are no shuls in the database in this radius.
    const outside = await ask(ctx, { message: 'מתי יש שחרית באזור שלי?', lat: 32.3, lon: 34.6 });
    expect(outside.status).toBe(200);
    expect(outside.json.answer).toContain('לא נמצאו');
    expect(outside.json.answer).toContain('12');
    expect(outside.json.sources).toEqual([]);

    // Invalid coordinates are ignored (treated as no location, not as 0,0).
    const invalidGeo = await ask(ctx, { message: 'מתי יש מנחה?', lat: 999, lon: 999 });
    expect(invalidGeo.status).toBe(200);
    expect(invalidGeo.json.mode).toBe('fallback');
    expect(invalidGeo.json.sources.length).toBeGreaterThan(0);

    // A specific day question includes only genuine occurrences — check a known shul/time appears.
    const shabbat = await ask(ctx, { message: 'מתי יש שחרית בשבת?', neighborhood: 'מרכז העיר' });
    expect(shabbat.status).toBe(200);
    expect(shabbat.json.answer).toContain('שבת');
    expect(shabbat.json.sources.map((s: any) => s.id)).toContain('mishkan-yaakov');

    // Validation of input.
    expect((await ask(ctx, { message: '' })).status).toBe(400);
    expect((await ask(ctx, { message: 'א' })).status).toBe(400);
    expect((await ask(ctx, { message: 'x'.repeat(501) })).status).toBe(400);
    expect((await call(ctx, 'POST', '/api/public/assistant', { body: { message: 123 } })).status).toBe(400);

    // Cross-origin and oversized history are handled gracefully.
    const history = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', text: 'היסטוריה '.repeat(50) }));
    const withHistory = await ask(ctx, { message: 'מתי יש מנחה?', neighborhood: 'מרכז העיר', history });
    expect(withHistory.status).toBe(200);
  });

  it('מכסות ושיעורי קצב: הגבלה יומית אישית, יומית כללית וקצב בקשות', async () => {
    const ctx = await createAdminApp();
    const settingsRes = await call(ctx, 'GET', '/api/admin/settings', { sub: ctx.superSub });
    const assistant = JSON.parse(JSON.stringify(settingsRes.json.settings.assistant));

    // Per-IP daily quota.
    assistant.daily_per_ip = 2;
    assistant.daily_global = 50;
    assistant.monthly_global = 100;
    expect((await call(ctx, 'PATCH', '/api/admin/settings/assistant', { sub: ctx.superSub, body: { assistant } })).status).toBe(200);
    const ip = '192.0.2.77';
    expect((await ask(ctx, { message: 'מתי יש מנחה?', neighborhood: 'מרכז העיר' }, ip)).status).toBe(200);
    expect((await ask(ctx, { message: 'מתי יש ערבית?', neighborhood: 'מרכז העיר' }, ip)).status).toBe(200);
    const blocked = await ask(ctx, { message: 'מתי יש שחרית?', neighborhood: 'מרכז העיר' }, ip);
    expect(blocked.status).toBe(429);
    expect(blocked.json.error).toContain('מכסת השאלות היומית האישית');
    // Another visitor is not affected by this visitor's quota.
    expect((await ask(ctx, { message: 'מתי יש שחרית?', neighborhood: 'מרכז העיר' }, '192.0.2.78')).status).toBe(200);

    // Validation of assistant settings.
    const badModel = { ...assistant, model: 'bad model name!' };
    expect((await call(ctx, 'PATCH', '/api/admin/settings/assistant', { sub: ctx.superSub, body: { assistant: badModel } })).status).toBe(400);
    const badQuota = { ...assistant, daily_global: 200, monthly_global: 100 };
    expect((await call(ctx, 'PATCH', '/api/admin/settings/assistant', { sub: ctx.superSub, body: { assistant: badQuota } })).status).toBe(400);
    const badTemp = { ...assistant, temperature: 5 };
    expect((await call(ctx, 'PATCH', '/api/admin/settings/assistant', { sub: ctx.superSub, body: { assistant: badTemp } })).status).toBe(400);
    const tooManyQuestions = { ...assistant, suggested_questions: ['1', '2', '3', '4', '5', '6', '7'] };
    expect((await call(ctx, 'PATCH', '/api/admin/settings/assistant', { sub: ctx.superSub, body: { assistant: tooManyQuestions } })).status).toBe(400);

    // Global daily quota.
    const ctx2 = await createAdminApp();
    const s2 = await call(ctx2, 'GET', '/api/admin/settings', { sub: ctx2.superSub });
    const a2 = JSON.parse(JSON.stringify(s2.json.settings.assistant));
    a2.daily_per_ip = 20;
    a2.daily_global = 1;
    a2.monthly_global = 10;
    expect((await call(ctx2, 'PATCH', '/api/admin/settings/assistant', { sub: ctx2.superSub, body: { assistant: a2 } })).status).toBe(200);
    expect((await ask(ctx2, { message: 'מתי יש מנחה?', neighborhood: 'מרכז העיר' }, '192.0.2.90')).status).toBe(200);
    const globalBlocked = await ask(ctx2, { message: 'מתי יש מנחה?', neighborhood: 'מרכז העיר' }, '192.0.2.91');
    expect(globalBlocked.status).toBe(429);
    expect(globalBlocked.json.error).toContain('מכסת השימוש היומית');

    // Burst rate limit (8 per minute per IP) — fresh context.
    const ctx3 = await createAdminApp();
    const burstIp = '192.0.2.200';
    const statuses: number[] = [];
    for (let i = 0; i < 9; i += 1) {
      statuses.push((await ask(ctx3, { message: 'מתי יש מנחה?', neighborhood: 'מרכז העיר' }, burstIp)).status);
    }
    expect(statuses.slice(0, 8).every((s) => s === 200)).toBe(true);
    expect(statuses[8]).toBe(429);

    // Disabling the assistant from settings turns the feature off without code changes.
    const s3 = await call(ctx3, 'GET', '/api/admin/settings', { sub: ctx3.superSub });
    const a3 = JSON.parse(JSON.stringify(s3.json.settings.assistant));
    a3.enabled = false;
    expect((await call(ctx3, 'PATCH', '/api/admin/settings/assistant', { sub: ctx3.superSub, body: { assistant: a3 } })).status).toBe(200);
    const disabled = await ask(ctx3, { message: 'מתי יש מנחה?', neighborhood: 'מרכז העיר' });
    expect(disabled.status).toBe(403);
    expect(disabled.json.code).toBe('assistant_disabled');
    const metaDisabled = await call(ctx3, 'GET', '/api/public/meta');
    expect(metaDisabled.json.assistant).toMatchObject({ enabled: false, configured: false });
  });
});

describe('העוזר החכם — חיבור Gemini, ריבוי מפתחות, הצפנה ומכסות', () => {
  it('מצפין מפתחות, שולח את נתוני המערכת האמיתיים ל-Gemini, ומציג תשובה עם מקורות מהמאגר בלבד', async () => {
    const ctx = await createAdminApp();
    const rawKey = 'AIzaTESTKEY-1234567890-abcdef';
    const created = await call(ctx, 'POST', '/api/admin/ai-keys', { sub: ctx.superSub, body: { label: 'מפתח ראשי', key: rawKey } });
    expect(created.status).toBe(200);
    expect(JSON.stringify(created.json)).not.toContain(rawKey);
    expect(created.json.keys[0].masked).toBe('••••••••cdef');
    expect(created.json.keys[0].active).toBe(true);
    const row = await ctx.d1.sqlite.prepare('SELECT ciphertext FROM ai_keys WHERE id = ?').get(created.json.id) as { ciphertext: string };
    expect(row.ciphertext).not.toContain(rawKey);
    expect(row.ciphertext).not.toContain('AIzaTESTKEY');
    const keyId = created.json.id as string;

    // Duplicate keys are rejected; masked list never exposes the key; non-admins cannot manage keys.
    const dup = await call(ctx, 'POST', '/api/admin/ai-keys', { sub: ctx.superSub, body: { label: 'כפול', key: rawKey } });
    expect(dup.status).toBe(409);
    expect((await call(ctx, 'POST', '/api/admin/ai-keys', { sub: ctx.superSub, body: { label: 'קצר', key: 'short' } })).status).toBe(400);
    expect((await call(ctx, 'GET', '/api/admin/ai-keys', { sub: ctx.superSub })).text).not.toContain(rawKey);
    expect((await call(ctx, 'GET', '/api/admin/ai-keys', { sub: null })).status).toBe(401);

    // Configure assistant settings (without code changes).
    const settingsRes = await call(ctx, 'GET', '/api/admin/settings', { sub: ctx.superSub });
    const assistant = JSON.parse(JSON.stringify(settingsRes.json.settings.assistant));
    assistant.model = 'gemini-2.5-flash';
    assistant.instructions = 'MARKER-ADMIN-INSTRUCTION-42 ענה בקצרה ובנועם.';
    assistant.temperature = 0.15;
    assistant.max_output_tokens = 333;
    expect((await call(ctx, 'PATCH', '/api/admin/settings/assistant', { sub: ctx.superSub, body: { assistant } })).status).toBe(200);
    const meta = await call(ctx, 'GET', '/api/public/meta');
    expect(meta.json.assistant.configured).toBe(true);

    const calls: Array<{ url: string; headers: Record<string, string>; body: any }> = [];
    const fetchMock = vi.fn(async (input: any, init: any) => {
      calls.push({ url: String(input), headers: init.headers, body: JSON.parse(init.body) });
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'לפי הנתונים, במשכן יעקב יש מנחה בשעה 13:30. אפשר גם באורחות חיים.' }] } }],
          usageMetadata: { totalTokenCount: 321, promptTokenCount: 200, candidatesTokenCount: 121 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const answer = await ask(ctx, { message: 'מתי יש מנחה במרכז העיר?', neighborhood: 'מרכז העיר' });
    expect(answer.status).toBe(200);
    expect(answer.json.mode).toBe('ai');
    expect(answer.json.model).toBe('gemini-2.5-flash');
    expect(answer.json.notice).toBeNull();
    expect(answer.json.answer).toContain('משכן יעקב');
    expect(answer.json.suggestions.length).toBeGreaterThan(0);
    // Only real shul IDs become sources.
    expect(answer.json.sources.map((s: any) => s.id).sort()).toEqual(['mishkan-yaakov', 'orchot-chaim']);

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
    expect(calls[0].headers['x-goog-api-key']).toBe(rawKey);
    expect(calls[0].headers['content-type']).toBe('application/json');
    const systemText: string = calls[0].body.systemInstruction.parts[0].text;
    expect(systemText).toContain('CONTEXT:');
    expect(systemText).toContain('MARKER-ADMIN-INSTRUCTION-42');
    expect(systemText).toContain('בתי כנסת');
    // Real data is embedded, not invented: a real shul id, real minyan label, and actual resolved time for the mincha minyanim.
    expect(systemText).toContain('mishkan-yaakov');
    expect(systemText).toContain('אורחות חיים');
    const contextJson = JSON.parse(systemText.slice(systemText.indexOf('{"generated_at_israel"')));
    expect(contextJson.location_mode).toBe('neighborhood');
    expect(contextJson.selected_neighborhood).toBe('מרכז העיר');
    expect(contextJson.occurrences.length).toBeGreaterThan(0);
    const mishkanMincha = contextJson.occurrences.find((o: any) => o.shul_id === 'mishkan-yaakov' && o.tefillah === 'mincha');
    expect(mishkanMincha).toBeTruthy();
    expect(mishkanMincha.time).toMatch(/^\d{2}:\d{2}$/);
    expect(mishkanMincha.in_area).toBe(true);
    // Confirm the time sent to the model matches the real engine output for that date.
    const realSettings = await getSettings(ctx.env.DB);
    const mishkanBundle = (await loadShulBundles(ctx.env.DB, { shulId: 'mishkan-yaakov', activeOnly: true }))[0];
    const realMishkanMincha = resolveDayRaw(mishkanBundle, mishkanMincha.date, realSettings).find((r) => r.minyan_id === 'mishkan-yaakov-mincha-1');
    expect(realMishkanMincha).toBeTruthy();
    expect(formatIsraelTime(realMishkanMincha!.ms)).toBe(mishkanMincha.time);
    // The user's question is sent as a user turn, never merged into the system prompt.
    const lastContent = calls[0].body.contents[calls[0].body.contents.length - 1];
    expect(lastContent).toEqual({ role: 'user', parts: [{ text: 'מתי יש מנחה במרכז העיר?' }] });
    expect(systemText).not.toContain('מתי יש מנחה במרכז העיר?');
    expect(calls[0].body.generationConfig).toMatchObject({ temperature: 0.15, maxOutputTokens: 333, candidateCount: 1 });

    // Usage and key stats were recorded.
    const keysAfter = await call(ctx, 'GET', '/api/admin/ai-keys', { sub: ctx.superSub });
    const keyDto = keysAfter.json.keys.find((k: any) => k.id === keyId);
    expect(keyDto).toMatchObject({ usage_count: 1, success_count: 1, failure_count: 0, last_error: null });
    const usageAfter = await call(ctx, 'GET', '/api/admin/settings', { sub: ctx.superSub });
    expect(usageAfter.json.assistant_usage.today_requests).toBe(1);
    expect(usageAfter.json.assistant_usage.today_tokens).toBe(321);

    // Key test endpoint reports success without leaking the key.
    const testKey = await call(ctx, 'POST', `/api/admin/ai-keys/${keyId}/test`, { sub: ctx.superSub, body: {} });
    expect(testKey.status).toBe(200);
    expect(testKey.json.ok).toBe(true);
    expect(testKey.json.detail).toContain('תקין');
    expect(testKey.text).not.toContain(rawKey);

    // ---- Second key and failover ----
    const rawKey2 = 'AIzaSECOND-KEY-9876543210-zzzz';
    const created2 = await call(ctx, 'POST', '/api/admin/ai-keys', { sub: ctx.superSub, body: { label: 'מפתח גיבוי', key: rawKey2 } });
    expect(created2.status).toBe(200);
    const key2Id = created2.json.id as string;

    // Keep only the failing first key active.
    expect((await call(ctx, 'PATCH', `/api/admin/ai-keys/${key2Id}`, { sub: ctx.superSub, body: { active: false } })).status).toBe(200);
    const failingMock = vi.fn(async () => new Response(JSON.stringify({ error: { code: 429, message: 'quota' } }), { status: 429, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', failingMock);
    const fallbackAns = await ask(ctx, { message: 'מתי יש מנחה במרכז העיר?', neighborhood: 'מרכז העיר' });
    expect(fallbackAns.status).toBe(200);
    expect(fallbackAns.json.mode).toBe('fallback');
    expect(fallbackAns.json.notice).toContain('אינו זמין');
    expect(fallbackAns.json.notice).not.toContain('אינו מוגדר');
    expect(fallbackAns.json.answer).toContain('מנחה');
    const keysAfterFail = await call(ctx, 'GET', '/api/admin/ai-keys', { sub: ctx.superSub });
    const failedDto = keysAfterFail.json.keys.find((k: any) => k.id === keyId);
    expect(failedDto.failure_count).toBeGreaterThanOrEqual(1);
    expect(failedDto.last_error).toContain('429');
    // The last active key cannot be disabled while it is the only active one.
    expect((await call(ctx, 'PATCH', `/api/admin/ai-keys/${key2Id}`, { sub: ctx.superSub, body: { active: true } })).status).toBe(200);
    expect((await call(ctx, 'PATCH', `/api/admin/ai-keys/${keyId}`, { sub: ctx.superSub, body: { active: false } })).status).toBe(200);
    expect((await call(ctx, 'PATCH', `/api/admin/ai-keys/${key2Id}`, { sub: ctx.superSub, body: { active: false } })).status).toBe(400);

    // The second key now serves requests.
    const key2Calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_input: any, init: any) => {
        key2Calls.push(init.headers['x-goog-api-key']);
        return new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: 'המניין הקרוב הוא במשכן יעקב.' }] } }], usageMetadata: { totalTokenCount: 50 } }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }),
    );
    const fromSecond = await ask(ctx, { message: 'מה המניין הקרוב?', neighborhood: 'מרכז העיר' });
    expect(fromSecond.json.mode).toBe('ai');
    expect(key2Calls).toEqual([rawKey2]);

    // Model not found (404): falls back to a known stable model automatically.
    const modelAttempts: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: any) => {
        modelAttempts.push(String(input));
        if (String(input).includes('/models/gemini-2.5-flash:')) {
          return new Response(JSON.stringify({ error: { code: 404 } }), { status: 404, headers: { 'content-type': 'application/json' } });
        }
        return new Response(
          JSON.stringify({ candidates: [{ content: { parts: [{ text: 'תשובה ממודל הגיבוי.' }] } }] }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }),
    );
    const viaFallbackModel = await ask(ctx, { message: 'מה המניין הקרוב?', neighborhood: 'מרכז העיר' });
    expect(viaFallbackModel.status).toBe(200);
    expect(viaFallbackModel.json.mode).toBe('ai');
    expect(viaFallbackModel.json.model).toBe('gemini-3.1-flash-lite');
    expect(modelAttempts[0]).toContain('/models/gemini-2.5-flash:');
    expect(modelAttempts[1]).toContain('/models/gemini-3.1-flash-lite:');

    // No AI key available and fallback disabled → 503, not an invented answer.
    const nowSettings = await call(ctx, 'GET', '/api/admin/settings', { sub: ctx.superSub });
    const a3 = JSON.parse(JSON.stringify(nowSettings.json.settings.assistant));
    a3.fallback_enabled = false;
    expect((await call(ctx, 'PATCH', '/api/admin/settings/assistant', { sub: ctx.superSub, body: { assistant: a3 } })).status).toBe(200);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 500 })));
    const noFallback = await ask(ctx, { message: 'מתי יש מנחה?', neighborhood: 'מרכז העיר' });
    expect(noFallback.status).toBe(503);
    expect(noFallback.json.code).toBe('assistant_unavailable');

    // Deleting a key works and removes it from the list.
    const deleted = await call(ctx, 'DELETE', `/api/admin/ai-keys/${keyId}`, { sub: ctx.superSub });
    expect(deleted.status).toBe(200);
    expect(deleted.json.keys.some((k: any) => k.id === keyId)).toBe(false);
  });

  it('כשאין מפתח הצפנה בשרת, לא נשמרים מפתחות AI והעוזר חוזר למענה הישיר', async () => {
    const ctx = createTestCtx({ SETTINGS_ENCRYPTION_KEY: '' });
    await bootSuper(ctx);
    const add = await call(ctx, 'POST', '/api/admin/ai-keys', { sub: ctx.superSub, body: { label: 'מפתח', key: 'AIzaSOMEKEY1234567890' } });
    expect(add.status).toBe(503);
    expect(add.json.code).toBe('encryption_not_configured');
    const meta = await call(ctx, 'GET', '/api/public/meta');
    expect(meta.json.assistant.configured).toBe(false);
    const ans = await ask(ctx, { message: 'מתי יש מנחה במרכז העיר?', neighborhood: 'מרכז העיר' });
    expect(ans.status).toBe(200);
    expect(ans.json.mode).toBe('fallback');
  });
});
