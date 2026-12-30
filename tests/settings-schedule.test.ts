import { describe, expect, it } from 'vitest';
import { TEFILLAH_ORDER } from '../src/shared/constants';
import { getSettings } from '../src/worker/settings';
import { loadShulBundles, resolveDayRaw } from '../src/worker/schedule';
import { addDaysYMD, formatIsraelTime, getHebcalDayInfo, israelWallToMs } from '../src/worker/zmanim';
import { call, createAdminApp } from './helpers';

function findWeekday(start = '2026-03-01'): string {
  for (let i = 0; i < 90; i += 1) {
    const date = addDaysYMD(start, i);
    const info = getHebcalDayInfo(date);
    if (info.day_type === 'weekday' && ![5, 6].includes(info.weekday)) return date;
  }
  throw new Error('no weekday found');
}

async function detail(ctx: Awaited<ReturnType<typeof createAdminApp>>, id: string) {
  const res = await call(ctx, 'GET', `/api/admin/shuls/${id}`, { sub: ctx.superSub });
  expect(res.status).toBe(200);
  return res.json.shul;
}

describe('ברירות מחדל גלובליות, הגדרות פרטניות וחריגים', () => {
  it('שינוי כלל גלובלי משפיע על מניינים תלויים ואינו דורס הגדרה פרטנית של בית כנסת או מניין', async () => {
    const ctx = await createAdminApp();
    const date = findWeekday();
    const settings0 = await getSettings(ctx.env.DB);

    const before = await call(ctx, 'GET', '/api/admin/settings', { sub: ctx.superSub });
    expect(before.status).toBe(200);
    const defaults = before.json.settings.prayer_defaults;
    expect(defaults.maariv.weekday.kind).toBe('halachic');
    expect(defaults.maariv.weekday.anchor).toBe('tzeit');

    // Make a roomier quota for this test and change only the weekday maariv default to a fixed time.
    const modified = JSON.parse(JSON.stringify(defaults));
    modified.maariv.weekday = { kind: 'fixed', fixed_time: '19:05', anchor: null, offset_min: 0 };
    const patched = await call(ctx, 'PATCH', '/api/admin/settings/prayer-defaults', { sub: ctx.superSub, body: { prayer_defaults: modified } });
    expect(patched.status).toBe(200);
    const settings1 = await getSettings(ctx.env.DB);
    expect(settings1.prayer_defaults.maariv.weekday).toMatchObject({ kind: 'fixed', fixed_time: '19:05' });

    const bundles = await loadShulBundles(ctx.env.DB, { activeOnly: true });
    const or = bundles.find((b) => b.shul.id === 'or-halevana')!;
    const globalMinyan = or.minyanim.find((m) => m.id === 'or-halevana-maariv-1')!;
    const customMinyan = or.minyanim.find((m) => m.id === 'or-halevana-maariv-2')!;
    expect(globalMinyan.time_source).toBe('global');
    expect(customMinyan.time_source).toBe('custom');

    const resolved = resolveDayRaw(or, date, settings1);
    const globalOcc = resolved.find((r) => r.minyan_id === globalMinyan.id)!;
    const customOcc = resolved.find((r) => r.minyan_id === customMinyan.id)!;
    // Global minyan now follows the new fixed 19:05; the per-minyan custom 21:00 is untouched.
    expect(globalOcc.ms).toBe(israelWallToMs(date, 19 * 60 + 5));
    expect(customOcc.ms).toBe(israelWallToMs(date, 21 * 60));
    expect(customOcc.time_source).toBe('custom');

    // A different shul's inherited mincha also changes, while its custom mincha stays untouched.
    const mishkan = bundles.find((b) => b.shul.id === 'mishkan-yaakov')!;
    const mishkanGlobalMincha = mishkan.minyanim.find((m) => m.id === 'mishkan-yaakov-mincha-1')!;
    const mishkanBefore = resolveDayRaw(mishkan, date, settings0).find((r) => r.minyan_id === mishkanGlobalMincha.id)!;
    const modified2 = JSON.parse(JSON.stringify(modified));
    modified2.mincha.weekday = { kind: 'fixed', fixed_time: '14:25', anchor: null, offset_min: 0 };
    const patched2 = await call(ctx, 'PATCH', '/api/admin/settings/prayer-defaults', { sub: ctx.superSub, body: { prayer_defaults: modified2 } });
    expect(patched2.status).toBe(200);
    const mishkanAfter = resolveDayRaw(mishkan, date, await getSettings(ctx.env.DB)).find((r) => r.minyan_id === mishkanGlobalMincha.id)!;
    expect(mishkanBefore.ms).not.toBe(mishkanAfter.ms);
    expect(mishkanAfter.ms).toBe(israelWallToMs(date, 14 * 60 + 25));

    // A minyan with a private schedule is unaffected by further global changes, and returns to global when switched back.
    const schedule = await call(ctx, 'PUT', '/api/admin/minyanim/or-halevana-maariv-1/schedule', {
      sub: ctx.superSub,
      body: {
        time_source: 'custom',
        days_mask: 127,
        rules: [
          { day_type: 'weekday', weekdays: [0, 1, 2, 3, 4], kind: 'fixed', fixed_time: '19:20', anchor: null, offset_min: 0 },
          { day_type: 'weekday', weekdays: [5], kind: 'halachic', anchor: 'sunset', offset_min: -12 },
          { day_type: 'shabbat', weekdays: [6], kind: 'fixed', fixed_time: '19:45', anchor: null, offset_min: 0 },
        ],
      },
    });
    expect(schedule.status).toBe(200);
    const settings2 = await getSettings(ctx.env.DB);
    const orAfter = (await loadShulBundles(ctx.env.DB, { shulId: 'or-halevana', activeOnly: true }))[0];
    const privateResolved = resolveDayRaw(orAfter, date, settings2).find((r) => r.minyan_id === globalMinyan.id)!;
    expect(privateResolved.ms).toBe(israelWallToMs(date, 19 * 60 + 20));
    expect(privateResolved.time_source).toBe('custom');

    const modified3 = JSON.parse(JSON.stringify(modified2));
    modified3.maariv.weekday = { kind: 'fixed', fixed_time: '21:30', anchor: null, offset_min: 0 };
    const patched3 = await call(ctx, 'PATCH', '/api/admin/settings/prayer-defaults', { sub: ctx.superSub, body: { prayer_defaults: modified3 } });
    expect(patched3.status).toBe(200);
    const orAfterGlobal = (await loadShulBundles(ctx.env.DB, { shulId: 'or-halevana', activeOnly: true }))[0];
    const stillPrivate = resolveDayRaw(orAfterGlobal, date, await getSettings(ctx.env.DB)).find((r) => r.minyan_id === globalMinyan.id)!;
    expect(stillPrivate.ms).toBe(israelWallToMs(date, 19 * 60 + 20));
    // The other inherited minyan (custom minyan remains 21:00 anyway) — check a different shul's inherited maariv followed the global change.
    const beit = (await loadShulBundles(ctx.env.DB, { activeOnly: true })).find((b) => b.shul.id === 'beit-midrash-ramot')!;
    const beitMaariv = resolveDayRaw(beit, date, await getSettings(ctx.env.DB)).find((r) => r.minyan_id === 'beit-midrash-ramot-maariv-1')!;
    expect(beitMaariv.ms).toBe(israelWallToMs(date, 21 * 60 + 30));

    const back = await call(ctx, 'PUT', '/api/admin/minyanim/or-halevana-maariv-1/schedule', {
      sub: ctx.superSub,
      body: { time_source: 'global', days_mask: 127, rules: [] },
    });
    expect(back.status).toBe(200);
    const orAfterBack = (await loadShulBundles(ctx.env.DB, { shulId: 'or-halevana', activeOnly: true }))[0];
    const backResolved = resolveDayRaw(orAfterBack, date, await getSettings(ctx.env.DB)).find((r) => r.minyan_id === globalMinyan.id)!;
    expect(backResolved.ms).toBe(israelWallToMs(date, 21 * 60 + 30));
    expect(backResolved.time_source).toBe('global');

    // Validation failures for global defaults.
    const bad = JSON.parse(JSON.stringify(modified3));
    bad.shacharit.weekday = { kind: 'fixed', fixed_time: '25:99', anchor: null, offset_min: 0 };
    const badPatch = await call(ctx, 'PATCH', '/api/admin/settings/prayer-defaults', { sub: ctx.superSub, body: { prayer_defaults: bad } });
    expect(badPatch.status).toBe(400);
    const badOffset = await call(ctx, 'PATCH', '/api/admin/settings/prayer-defaults', {
      sub: ctx.superSub,
      body: {
        prayer_defaults: {
          ...modified3,
          maariv: { ...modified3.maariv, weekday: { kind: 'halachic', fixed_time: null, anchor: 'tzeit', offset_min: 400 } },
        },
      },
    });
    expect(badOffset.status).toBe(400);
    expect(TEFILLAH_ORDER).toContain('maariv');
  });

  it('חריגות חד־פעמיות: שינוי, ביטול והוספה משפיעים רק על התאריכים שנבחרו, עם מניעת חפיפה וולידציה', async () => {
    const ctx = await createAdminApp();
    const date = findWeekday();
    const next = addDaysYMD(date, 1);
    const other = addDaysYMD(date, 7);

    // Change
    const change = await call(ctx, 'POST', '/api/admin/shuls/or-halevana/overrides', {
      sub: ctx.superSub,
      body: {
        kind: 'change',
        target_minyan_id: 'or-halevana-maariv-1',
        start_date: date,
        end_date: date,
        time_kind: 'fixed',
        fixed_time: '19:55',
        note: 'אירוע קהילתי חד־פעמי',
      },
    });
    expect(change.status).toBe(200);
    const overrideId = change.json.id;

    let detailRes = await detail(ctx, 'or-halevana');
    expect(detailRes.overrides.some((o: any) => o.id === overrideId)).toBe(true);

    let bundle = (await loadShulBundles(ctx.env.DB, { shulId: 'or-halevana', activeOnly: true }))[0];
    let settings = await getSettings(ctx.env.DB);
    let resolved = resolveDayRaw(bundle, date, settings);
    const changed = resolved.find((r) => r.minyan_id === 'or-halevana-maariv-1')!;
    expect(changed.is_override).toBe(true);
    expect(changed.ms).toBe(israelWallToMs(date, 19 * 60 + 55));
    expect(changed.note).toContain('אירוע קהילתי');
    // Another date is unaffected.
    const elsewhere = resolveDayRaw(bundle, other, settings).find((r) => r.minyan_id === 'or-halevana-maariv-1')!;
    expect(elsewhere.is_override).toBe(false);

    // Overlapping change for the same minyan is rejected.
    const overlap = await call(ctx, 'POST', '/api/admin/shuls/or-halevana/overrides', {
      sub: ctx.superSub,
      body: { kind: 'change', target_minyan_id: 'or-halevana-maariv-1', start_date: date, end_date: date, time_kind: 'fixed', fixed_time: '20:10' },
    });
    expect(overlap.status).toBe(409);

    // Editing the override into an invalid state (end before start) is rejected; valid edit works.
    const badDates = await call(ctx, 'PATCH', `/api/admin/overrides/${overrideId}`, {
      sub: ctx.superSub,
      body: { kind: 'change', target_minyan_id: 'or-halevana-maariv-1', start_date: next, end_date: date, time_kind: 'fixed', fixed_time: '20:10' },
    });
    expect(badDates.status).toBe(400);
    const edited = await call(ctx, 'PATCH', `/api/admin/overrides/${overrideId}`, {
      sub: ctx.superSub,
      body: { kind: 'change', target_minyan_id: 'or-halevana-maariv-1', start_date: date, end_date: date, time_kind: 'halachic', anchor: 'tzeit', offset_min: 12, note: 'לפי צאת הכוכבים בתוספת 12 דקות' },
    });
    expect(edited.status).toBe(200);
    bundle = (await loadShulBundles(ctx.env.DB, { shulId: 'or-halevana', activeOnly: true }))[0];
    resolved = resolveDayRaw(bundle, date, settings);
    const editedOcc = resolved.find((r) => r.minyan_id === 'or-halevana-maariv-1')!;
    expect(editedOcc.spec).toMatchObject({ kind: 'halachic', anchor: 'tzeit', offset_min: 12 });
    expect(editedOcc.is_override).toBe(true);

    // Deleting the override restores the regular schedule.
    expect((await call(ctx, 'DELETE', `/api/admin/overrides/${overrideId}`, { sub: ctx.superSub })).status).toBe(200);
    bundle = (await loadShulBundles(ctx.env.DB, { shulId: 'or-halevana', activeOnly: true }))[0];
    resolved = resolveDayRaw(bundle, date, settings);
    expect(resolved.find((r) => r.minyan_id === 'or-halevana-maariv-1')!.is_override).toBe(false);

    // Cancel (single day) — minyan disappears only on that day.
    const cancel = await call(ctx, 'POST', '/api/admin/shuls/or-halevana/overrides', {
      sub: ctx.superSub,
      body: { kind: 'cancel', target_minyan_id: 'or-halevana-mincha-1', start_date: next, end_date: next, note: 'ביטול חד־פעמי' },
    });
    expect(cancel.status).toBe(200);
    bundle = (await loadShulBundles(ctx.env.DB, { shulId: 'or-halevana', activeOnly: true }))[0];
    expect(resolveDayRaw(bundle, next, settings).some((r) => r.minyan_id === 'or-halevana-mincha-1')).toBe(false);
    expect(resolveDayRaw(bundle, addDaysYMD(next, 1), settings).some((r) => r.minyan_id === 'or-halevana-mincha-1')).toBe(true);
    expect((await call(ctx, 'DELETE', `/api/admin/overrides/${cancel.json.id}`, { sub: ctx.superSub })).status).toBe(200);

    // Add a one-off minyan.
    const add = await call(ctx, 'POST', '/api/admin/shuls/or-halevana/overrides', {
      sub: ctx.superSub,
      body: { kind: 'add', tefillah: 'mincha', label: 'מניין שמחה', start_date: date, end_date: date, time_kind: 'fixed', fixed_time: '14:10', note: 'מניין מיוחד' },
    });
    expect(add.status).toBe(200);
    bundle = (await loadShulBundles(ctx.env.DB, { shulId: 'or-halevana', activeOnly: true }))[0];
    const added = resolveDayRaw(bundle, date, settings).find((r) => r.minyan_label === 'מניין שמחה');
    expect(added).toBeTruthy();
    expect(added!.tefillah).toBe('mincha');
    expect(added!.is_override).toBe(true);
    expect(resolveDayRaw(bundle, other, settings).find((r) => r.minyan_label === 'מניין שמחה')).toBeFalsy();
    expect((await call(ctx, 'DELETE', `/api/admin/overrides/${add.json.id}`, { sub: ctx.superSub })).status).toBe(200);

    // Validation
    const foreignMinyan = await call(ctx, 'POST', '/api/admin/shuls/or-halevana/overrides', {
      sub: ctx.superSub,
      body: { kind: 'change', target_minyan_id: 'mishkan-yaakov-mincha-1', start_date: date, end_date: date, time_kind: 'fixed', fixed_time: '14:00' },
    });
    expect(foreignMinyan.status).toBe(400);
    const tooLong = await call(ctx, 'POST', '/api/admin/shuls/or-halevana/overrides', {
      sub: ctx.superSub,
      body: { kind: 'cancel', target_minyan_id: 'or-halevana-mincha-1', start_date: date, end_date: addDaysYMD(date, 120) },
    });
    expect(tooLong.status).toBe(400);
    const missingTarget = await call(ctx, 'POST', '/api/admin/shuls/or-halevana/overrides', {
      sub: ctx.superSub,
      body: { kind: 'change', start_date: date, end_date: date, time_kind: 'fixed', fixed_time: '14:00' },
    });
    expect(missingTarget.status).toBe(400);
  });

  it('אילוצי לוח זמנים פרטני: שבת אינה נכנסת לכלל ימי חול, וטווח תוספת דקות נאכף', async () => {
    const ctx = await createAdminApp();
    const missingMinyan = await call(ctx, 'PUT', '/api/admin/minyanim/no-such-minyan/schedule', {
      sub: ctx.superSub,
      body: { time_source: 'global', days_mask: 127 },
    });
    expect(missingMinyan.status).toBe(404);

    const weekdayWithShabbat = await call(ctx, 'PUT', '/api/admin/minyanim/or-halevana-maariv-1/schedule', {
      sub: ctx.superSub,
      body: {
        time_source: 'custom',
        days_mask: 127,
        rules: [{ day_type: 'weekday', weekdays: [0, 1, 6], kind: 'fixed', fixed_time: '08:00', anchor: null, offset_min: 0 }],
      },
    });
    expect(weekdayWithShabbat.status).toBe(400);
    const shabbatOnSunday = await call(ctx, 'PUT', '/api/admin/minyanim/or-halevana-maariv-1/schedule', {
      sub: ctx.superSub,
      body: {
        time_source: 'custom',
        days_mask: 127,
        rules: [{ day_type: 'shabbat', weekdays: [0], kind: 'fixed', fixed_time: '08:00', anchor: null, offset_min: 0 }],
      },
    });
    expect(shabbatOnSunday.status).toBe(400);
    const badAnchor = await call(ctx, 'PUT', '/api/admin/minyanim/or-halevana-maariv-1/schedule', {
      sub: ctx.superSub,
      body: {
        time_source: 'custom',
        days_mask: 127,
        rules: [{ day_type: 'weekday', weekdays: [0], kind: 'halachic', fixed_time: null, anchor: 'sunset', offset_min: 200 }],
      },
    });
    expect(badAnchor.status).toBe(400);
    const emptyRules = await call(ctx, 'PUT', '/api/admin/minyanim/or-halevana-maariv-1/schedule', {
      sub: ctx.superSub,
      body: { time_source: 'custom', days_mask: 127, rules: [] },
    });
    expect(emptyRules.status).toBe(400);
    const badMask = await call(ctx, 'PUT', '/api/admin/minyanim/or-halevana-maariv-1/schedule', {
      sub: ctx.superSub,
      body: { time_source: 'global', days_mask: 0 },
    });
    expect(badMask.status).toBe(400);

    // Halachic anchor with an offset resolves relative to tzeit.
    const date = findWeekday();
    await call(ctx, 'PUT', '/api/admin/minyanim/or-halevana-maariv-1/schedule', {
      sub: ctx.superSub,
      body: {
        time_source: 'custom',
        days_mask: 127,
        rules: [
          { day_type: 'weekday', weekdays: [0, 1, 2, 3, 4], kind: 'halachic', anchor: 'tzeit', offset_min: 15 },
          { day_type: 'shabbat', weekdays: [6], kind: 'fixed', fixed_time: '20:00', anchor: null, offset_min: 0 },
        ],
      },
    });
    const bundle = (await loadShulBundles(ctx.env.DB, { shulId: 'or-halevana', activeOnly: true }))[0];
    const settings = await getSettings(ctx.env.DB);
    const baseTzeit = resolveDayRaw(bundle, date, { ...settings, prayer_defaults: { ...settings.prayer_defaults } });
    const occ = baseTzeit.find((r) => r.minyan_id === 'or-halevana-maariv-1')!;
    expect(occ.spec).toMatchObject({ kind: 'halachic', anchor: 'tzeit', offset_min: 15 });
    // Compare with an override that sets tzeit + 0: difference should be exactly 15 minutes.
    const zero = await call(ctx, 'POST', '/api/admin/shuls/or-halevana/overrides', {
      sub: ctx.superSub,
      body: { kind: 'change', target_minyan_id: 'or-halevana-maariv-1', start_date: date, end_date: date, time_kind: 'halachic', anchor: 'tzeit', offset_min: 0 },
    });
    expect(zero.status).toBe(200);
    const bundle2 = (await loadShulBundles(ctx.env.DB, { shulId: 'or-halevana', activeOnly: true }))[0];
    const occOv = resolveDayRaw(bundle2, date, settings).find((r) => r.minyan_id === 'or-halevana-maariv-1')!;
    expect(occ.ms - occOv.ms).toBe(15 * 60000);
    expect(formatIsraelTime(occ.ms)).toMatch(/^\d{2}:\d{2}$/);
  });
});
