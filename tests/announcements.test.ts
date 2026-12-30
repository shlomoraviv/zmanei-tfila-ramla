import { File } from 'node:buffer';
import { describe, expect, it } from 'vitest';
import { call, createAdminApp, makeUser } from './helpers';

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01,
  0x00, 0x00, 0x00, 0x01, 0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41,
  0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00, 0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d, 0xb4, 0x00, 0x00, 0x00,
  0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

function pngForm(bytes?: Uint8Array, name = 'test.png', type = 'image/png'): FormData {
  const form = new FormData();
  form.append('file', new File([bytes ?? PNG_BYTES], name, { type }) as unknown as Blob);
  return form;
}

function announcementInput(overrides: Record<string, unknown> = {}) {
  const now = Date.now();
  return {
    title: 'הודעת בדיקה מערכתית',
    body_html: '<p>תוכן בדיקה עם <strong>הדגשה</strong> ו<span style="color:#0f766e">צבע</span>.</p>',
    scope: 'city',
    shul_id: null,
    type: 'general',
    pinned: false,
    publish_at: new Date(now - 60000).toISOString(),
    expires_at: null,
    ...overrides,
  };
}

describe('פרסומים, מדיניות אישור, סניטציה ותמונות', () => {
  it('מדיניות פרסום לפי תפקיד וסוג: מיידי מול אישור מנהל, ואישור/דחייה על ידי המנהל הראשי בלבד', async () => {
    const ctx = await createAdminApp();
    await makeUser(ctx, ctx.superSub, { sub: 'manager-sub', name: 'גבאי מנהל', role: 'gabai_manager' });
    await makeUser(ctx, ctx.superSub, {
      sub: 'regional-sub',
      name: 'גבאי אזורי',
      role: 'gabai_regional',
      assignments: [{ shul_id: 'or-halevana', can_edit_details: true, can_edit_times: true, can_manage_announcements: true }],
    });

    const settingsRes = await call(ctx, 'GET', '/api/admin/settings', { sub: ctx.superSub });
    const policy = JSON.parse(JSON.stringify(settingsRes.json.settings.publication_policy));
    policy.gabai_manager.general = 'approval';
    policy.gabai_manager.urgent = 'immediate';
    policy.gabai_regional.general = 'approval';
    policy.gabai_regional.urgent = 'immediate';
    const policyRes = await call(ctx, 'PATCH', '/api/admin/settings/publication-policy', { sub: ctx.superSub, body: { publication_policy: policy } });
    expect(policyRes.status).toBe(200);
    expect(policyRes.json.publication_policy.gabai_manager.general).toBe('approval');
    expect(policyRes.json.publication_policy.gabai_regional.urgent).toBe('immediate');

    // Manager: general requires approval, urgent is immediate.
    const mgrGeneral = await call(ctx, 'POST', '/api/admin/announcements', {
      sub: 'manager-sub',
      body: announcementInput({ title: 'הודעה כללית של הגבאי המנהל', type: 'general' }),
    });
    expect(mgrGeneral.status).toBe(200);
    expect(mgrGeneral.json.status).toBe('pending');
    const mgrUrgent = await call(ctx, 'POST', '/api/admin/announcements', {
      sub: 'manager-sub',
      body: announcementInput({ title: 'הודעה דחופה של הגבאי המנהל', type: 'urgent' }),
    });
    expect(mgrUrgent.status).toBe(200);
    expect(mgrUrgent.json.status).toBe('published');

    // Regional: urgent immediate for own shul; general pending; city forbidden.
    const regUrgent = await call(ctx, 'POST', '/api/admin/announcements', {
      sub: 'regional-sub',
      body: announcementInput({ title: 'הודעה דחופה מקהילת אור הלבנה', type: 'urgent', scope: 'shul', shul_id: 'or-halevana' }),
    });
    expect(regUrgent.status).toBe(200);
    expect(regUrgent.json.status).toBe('published');
    const regGeneral = await call(ctx, 'POST', '/api/admin/announcements', {
      sub: 'regional-sub',
      body: announcementInput({ title: 'הודעה כללית מקהילת אור הלבנה', type: 'general', scope: 'shul', shul_id: 'or-halevana' }),
    });
    expect(regGeneral.status).toBe(200);
    expect(regGeneral.json.status).toBe('pending');

    const pendingId = mgrGeneral.json.announcement.id as string;
    const publicBefore = await call(ctx, 'GET', '/api/public/shuls/or-halevana');
    expect(publicBefore.json.announcements.some((a: any) => a.id === regGeneral.json.announcement.id)).toBe(false);
    expect(publicBefore.json.announcements.some((a: any) => a.id === regUrgent.json.announcement.id)).toBe(true);
    const homeBefore = await call(ctx, 'GET', '/api/public/home');
    expect(homeBefore.json.announcements.some((a: any) => a.id === pendingId)).toBe(false);
    expect(homeBefore.json.announcements.some((a: any) => a.id === mgrUrgent.json.announcement.id)).toBe(true);
    // City announcements are not attached to individual shul pages.
    expect(publicBefore.json.announcements.some((a: any) => a.id === mgrUrgent.json.announcement.id)).toBe(false);

    // Approve by the primary admin makes it public.
    expect((await call(ctx, 'POST', `/api/admin/announcements/${pendingId}/approve`, { sub: 'manager-sub', body: {} })).status).toBe(403);
    expect((await call(ctx, 'POST', `/api/admin/announcements/${pendingId}/approve`, { sub: 'regional-sub', body: {} })).status).toBe(403);
    const approved = await call(ctx, 'POST', `/api/admin/announcements/${pendingId}/approve`, { sub: ctx.superSub, body: {} });
    expect(approved.status).toBe(200);
    const homeAfter = await call(ctx, 'GET', '/api/public/home');
    expect(homeAfter.json.announcements.some((a: any) => a.id === pendingId)).toBe(true);
    // Approving again conflicts.
    expect((await call(ctx, 'POST', `/api/admin/announcements/${pendingId}/approve`, { sub: ctx.superSub, body: {} })).status).toBe(409);

    // Editing an approved manager announcement returns it to pending (policy still requires approval).
    const edited = await call(ctx, 'PATCH', `/api/admin/announcements/${pendingId}`, {
      sub: 'manager-sub',
      body: announcementInput({ title: 'הודעה כללית של הגבאי המנהל — נוסח מעודכן', type: 'general' }),
    });
    expect(edited.status).toBe(200);
    expect(edited.json.status).toBe('pending');
    const homeAfterEdit = await call(ctx, 'GET', '/api/public/home');
    expect(homeAfterEdit.json.announcements.some((a: any) => a.id === pendingId)).toBe(false);

    // Reject requires a reason, and rejected announcements never appear publicly.
    expect((await call(ctx, 'POST', `/api/admin/announcements/${pendingId}/reject`, { sub: ctx.superSub, body: { reason: '' } })).status).toBe(400);
    const rejected = await call(ctx, 'POST', `/api/admin/announcements/${pendingId}/reject`, { sub: ctx.superSub, body: { reason: 'יש לדייק את הנוסח' } });
    expect(rejected.status).toBe(200);
    expect((await call(ctx, 'POST', `/api/admin/announcements/${pendingId}/approve`, { sub: ctx.superSub, body: {} })).status).toBe(409);
    expect((await call(ctx, 'GET', '/api/public/home')).json.announcements.some((a: any) => a.id === pendingId)).toBe(false);

    // Regional cannot touch announcements of a shul outside their assignment.
    const foreign = await call(ctx, 'POST', '/api/admin/announcements', {
      sub: 'manager-sub',
      body: announcementInput({ title: 'הודעה של משכן יעקב', type: 'general', scope: 'shul', shul_id: 'mishkan-yaakov' }),
    });
    expect(foreign.status).toBe(200);
    expect((await call(ctx, 'GET', `/api/admin/announcements/${foreign.json.announcement.id}`, { sub: 'regional-sub' })).status).toBe(403);
    expect((await call(ctx, 'PATCH', `/api/admin/announcements/${foreign.json.announcement.id}`, { sub: 'regional-sub', body: announcementInput({ title: 'שינוי לא מורשה', scope: 'shul', shul_id: 'mishkan-yaakov' }) })).status).toBe(403);
    expect((await call(ctx, 'DELETE', `/api/admin/announcements/${foreign.json.announcement.id}`, { sub: 'regional-sub' })).status).toBe(403);
    // The regional user's list only exposes announcements within their scope.
    const list = await call(ctx, 'GET', '/api/admin/announcements', { sub: 'regional-sub' });
    expect(list.status).toBe(200);
    const ids = list.json.announcements.map((a: any) => a.id);
    expect(ids).toContain(regGeneral.json.announcement.id);
    expect(ids).not.toContain(foreign.json.announcement.id);

    // Pinned ordering: pinned public announcements come before non-pinned ones.
    const pinned = await call(ctx, 'POST', '/api/admin/announcements', {
      sub: 'manager-sub',
      body: announcementInput({ title: 'הודעה מהודקת בראש הלוח', type: 'urgent', pinned: true }),
    });
    expect(pinned.status).toBe(200);
    const home = await call(ctx, 'GET', '/api/public/home');
    const anns = home.json.announcements as any[];
    const firstUnpinned = anns.findIndex((a) => !a.pinned);
    const lastPinned = anns.map((a) => Boolean(a.pinned)).lastIndexOf(true);
    expect(lastPinned).toBeLessThan(firstUnpinned);
    expect(anns.slice(0, lastPinned + 1).every((a) => a.pinned)).toBe(true);
  });

  it('תאריכי פרסום ותפוגה,Sanitization של HTML עשיר והעלאת תמונות מאובטחת', async () => {
    const ctx = await createAdminApp();
    await makeUser(ctx, ctx.superSub, { sub: 'manager-sub', name: 'גבאי מנהל', role: 'gabai_manager' });

    const now = Date.now();
    const scheduled = await call(ctx, 'POST', '/api/admin/announcements', {
      sub: 'manager-sub',
      body: announcementInput({ title: 'הודעה מתוזמנת לעתיד', publish_at: new Date(now + 2 * 3600000).toISOString(), expires_at: new Date(now + 5 * 3600000).toISOString() }),
    });
    expect(scheduled.status).toBe(200);
    const expired = await call(ctx, 'POST', '/api/admin/announcements', {
      sub: 'manager-sub',
      body: announcementInput({ title: 'הודעה שפג תוקפה', publish_at: new Date(now - 4 * 3600000).toISOString(), expires_at: new Date(now - 2 * 3600000).toISOString() }),
    });
    expect(expired.status).toBe(200);
    const badExpiry = await call(ctx, 'POST', '/api/admin/announcements', {
      sub: 'manager-sub',
      body: announcementInput({ title: 'הודעה עם תפוגה שגויה', publish_at: new Date(now + 3600000).toISOString(), expires_at: new Date(now).toISOString() }),
    });
    expect(badExpiry.status).toBe(400);
    const active = await call(ctx, 'POST', '/api/admin/announcements', {
      sub: 'manager-sub',
      body: announcementInput({ title: 'הודעה פעילה לבדיקת תוקף', publish_at: new Date(now - 60000).toISOString(), expires_at: new Date(now + 3600000).toISOString(), scope: 'shul', shul_id: 'or-halevana' }),
    });
    expect(active.status).toBe(200);

    const home = await call(ctx, 'GET', '/api/public/home');
    const homeIds = home.json.announcements.map((a: any) => a.id);
    expect(homeIds).not.toContain(scheduled.json.announcement.id);
    expect(homeIds).not.toContain(expired.json.announcement.id);
    const shul1 = await call(ctx, 'GET', '/api/public/shuls/or-halevana');
    expect(shul1.json.announcements.some((a: any) => a.id === active.json.announcement.id)).toBe(true);
    // Simulate time passing beyond the expiry by moving the expiry into the past.
    const past = new Date(Date.now() - 1000).toISOString();
    await ctx.d1.sqlite.prepare('UPDATE announcements SET expires_at = ? WHERE id = ?').run(past, active.json.announcement.id);
    const shul2 = await call(ctx, 'GET', '/api/public/shuls/or-halevana');
    expect(shul2.json.announcements.some((a: any) => a.id === active.json.announcement.id)).toBe(false);

    // Rich HTML sanitization.
    const dirty = await call(ctx, 'POST', '/api/admin/announcements', {
      sub: 'manager-sub',
      body: announcementInput({
        title: 'בדיקת סניטציה',
        type: 'urgent',
        body_html:
          '<h2 style="color:#123456;font-size:24px;text-align:center;position:fixed">כותרת מעוצבת</h2>' +
          '<script>alert("xss")</script><style>body{display:none}</style>' +
          '<p onclick="steal()" class="evil">טקסט <strong>מודגש</strong> <em>נטוי</em> <u>קו תחתון</u> ' +
          '<a href="javascript:alert(1)">קישור זדוני</a> <a href="https://example.org/info">קישור תקין</a></p>' +
          '<img src="https://evil.example/track.png" onerror="steal()" alt="מעקב">' +
          '<img src="/files/media/demo-image.png" alt="תמונה פנימית" onerror="steal()">' +
          '<span style="color:#ff0000;background-color:rgba(10,20,30,0.5);font-weight:700;position:absolute;behavior:url(x)">צבעוני</span>' +
          '<iframe src="https://evil.example"></iframe><svg onload="x()"></svg><form action="https://evil.example"><input name="x"></form>',
      }),
    });
    expect(dirty.status).toBe(200);
    const html: string = dirty.json.announcement.body_html;
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/onclick|onerror|onload/i);
    expect(html).not.toMatch(/javascript:/i);
    expect(html).not.toMatch(/evil\.example/);
    expect(html).not.toMatch(/<iframe|<style|<form|<input|<svg/i);
    expect(html).not.toMatch(/position:|behavior:/i);
    expect(html).toContain('color:#123456');
    expect(html).toContain('font-size:24px');
    expect(html).toContain('text-align:center');
    expect(html).toContain('<strong>מודגש</strong>');
    expect(html).toContain('<em>נטוי</em>');
    expect(html).toContain('<u>קו תחתון</u>');
    expect(html).toContain('href="https://example.org/info"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
    expect(html).toContain('src="/files/media/demo-image.png"');
    expect(html).not.toContain('http://evil.example/track.png');
    expect(html).toContain('color:#ff0000');
    expect(html).toContain('background-color:rgba(10,20,30,0.5)');
    expect(html).toContain('font-weight:700');
    // Excerpt strips tags.
    const excerpt: string = dirty.json.announcement.excerpt;
    expect(excerpt).not.toContain('<');
    expect(excerpt).toContain('כותרת מעוצבת');

    // Content made only of scripts is rejected.
    const onlyScript = await call(ctx, 'POST', '/api/admin/announcements', {
      sub: 'manager-sub',
      body: announcementInput({ title: 'תוכן ריק אחרי ניקוי', type: 'urgent', body_html: '<script>alert(1)</script><p>   </p>' }),
    });
    expect(onlyScript.status).toBe(400);

    // ---- Image uploads ----
    const upload = await call(ctx, 'POST', '/api/admin/uploads', { sub: 'manager-sub', form: pngForm() });
    expect(upload.status).toBe(200);
    expect(upload.json.key).toMatch(/^media\/.+\.png$/);
    expect(upload.json.url).toBe(`/files/${upload.json.key}`);
    expect(upload.json.mime).toBe('image/png');
    const uploadKey: string = upload.json.key;

    // The uploaded image is served with safe headers.
    const served = await call(ctx, 'GET', upload.json.url);
    expect(served.status).toBe(200);
    expect(served.headers.get('content-type')).toBe('image/png');
    expect(served.headers.get('x-content-type-options')).toBe('nosniff');
    expect(served.headers.get('content-security-policy')).toContain("default-src 'none'");

    // A fake image (script pretending to be PNG) and SVG are rejected.
    const fake = await call(ctx, 'POST', '/api/admin/uploads', { sub: 'manager-sub', form: pngForm(new TextEncoder().encode('<script>alert(1)</script>'), 'x.png', 'image/png') });
    expect(fake.status).toBe(400);
    const svg = await call(ctx, 'POST', '/api/admin/uploads', { sub: 'manager-sub', form: pngForm(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'x.svg', 'image/svg+xml') });
    expect(svg.status).toBe(400);
    const empty = await call(ctx, 'POST', '/api/admin/uploads', { sub: 'manager-sub', form: pngForm(new Uint8Array(), 'empty.png', 'image/png') });
    expect(empty.status).toBe(400);
    const tooBig = new Uint8Array(5 * 1024 * 1024 + 10);
    tooBig.set(PNG_BYTES);
    const big = await call(ctx, 'POST', '/api/admin/uploads', { sub: 'manager-sub', form: pngForm(tooBig, 'big.png', 'image/png') });
    expect(big.status).toBe(413);

    // An upload-only user with no announcement permission cannot upload; users with announcement permission can.
    await makeUser(ctx, ctx.superSub, {
      sub: 'details-only-sub',
      name: 'גבאי פרטים',
      role: 'gabai_regional',
      assignments: [{ shul_id: 'mishkan-yaakov', can_edit_details: true, can_edit_times: false, can_manage_announcements: false }],
    });
    expect((await call(ctx, 'POST', '/api/admin/uploads', { sub: 'details-only-sub', form: pngForm() })).status).toBe(403);
    expect((await call(ctx, 'POST', '/api/admin/uploads', { sub: null, form: pngForm() })).status).toBe(401);
    await makeUser(ctx, ctx.superSub, {
      sub: 'regional-sub',
      name: 'גבאי אזורי',
      role: 'gabai_regional',
      assignments: [{ shul_id: 'or-halevana', can_edit_details: true, can_edit_times: true, can_manage_announcements: true }],
    });
    const regionalUpload = await call(ctx, 'POST', '/api/admin/uploads', { sub: 'regional-sub', form: pngForm() });
    expect(regionalUpload.status).toBe(200);

    // Combine the uploaded image in an announcement, then delete the announcement — the orphaned file is removed.
    const withImage = await call(ctx, 'POST', '/api/admin/announcements', {
      sub: 'regional-sub',
      body: announcementInput({
        title: 'הודעה עם תמונה שהועלתה',
        type: 'general',
        scope: 'shul',
        shul_id: 'or-halevana',
        body_html: `<p>טקסט עם תמונה</p><img src="${upload.json.url}" alt="תמונה שהועלתה">`,
      }),
    });
    expect(withImage.status).toBe(200);
    expect(withImage.json.announcement.body_html).toContain(upload.json.url);
    expect(ctx.bucket.store.has(uploadKey)).toBe(true);

    // Approve then verify the image is publicly served through the announcement page.
    await call(ctx, 'POST', `/api/admin/announcements/${withImage.json.announcement.id}/approve`, { sub: ctx.superSub, body: {} });
    const publicShul = await call(ctx, 'GET', '/api/public/shuls/or-halevana');
    const published = publicShul.json.announcements.find((a: any) => a.id === withImage.json.announcement.id);
    expect(published.body_html).toContain(upload.json.url);

    const del = await call(ctx, 'DELETE', `/api/admin/announcements/${withImage.json.announcement.id}`, { sub: ctx.superSub });
    expect(del.status).toBe(200);
    expect(ctx.bucket.store.has(uploadKey)).toBe(false);

    // Path traversal attempts against the file route are rejected.
    expect((await call(ctx, 'GET', '/files/..%2F..%2Fsecret.txt')).status).toBe(404);
    expect((await call(ctx, 'GET', '/files/media/does-not-exist.png')).status).toBe(404);

    // Shul cover image: upload, replace, then remove.
    const cover = await call(ctx, 'POST', '/api/admin/shuls/or-halevana/image', { sub: 'manager-sub', form: pngForm() });
    expect(cover.status).toBe(200);
    expect(cover.json.key).toMatch(/^shuls\/.+\.png$/);
    const pubWithCover = await call(ctx, 'GET', '/api/public/shuls/or-halevana');
    expect(pubWithCover.json.shul.image_url).toBe(cover.json.image_url);
    const removedCover = await call(ctx, 'DELETE', '/api/admin/shuls/or-halevana/image', { sub: 'manager-sub' });
    expect(removedCover.status).toBe(200);
    expect(ctx.bucket.store.has(cover.json.key)).toBe(false);
    expect((await call(ctx, 'GET', '/api/public/shuls/or-halevana')).json.shul.image_url).toBeNull();
  });
});
