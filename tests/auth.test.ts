import { describe, expect, it } from 'vitest';
import { call, createAdminApp, createTestCtx, makeUser } from './helpers';

describe('הקמה, אימות והרשאות', () => {
  it('מסלול ההקמה: רק חשבון מחובר עם קוד נכון הופך למנהל הראשי, ורק פעם אחת', async () => {
    const ctx = createTestCtx();
    const me0 = await call(ctx, 'GET', '/api/auth/me');
    expect(me0.status).toBe(200);
    expect(me0.json).toMatchObject({ authenticated: false, authorized: false, needs_setup: true, setup_configured: true });

    const noAuth = await call(ctx, 'POST', '/api/auth/setup', { body: { code: ctx.env.ADMIN_SETUP_CODE } });
    expect(noAuth.status).toBe(401);

    const wrong = await call(ctx, 'POST', '/api/auth/setup', { sub: 'admin-sub', body: { code: 'WRONG-CODE' } });
    expect(wrong.status).toBe(400);
    expect(wrong.json.code).toBe('bad_setup_code');

    const ok = await call(ctx, 'POST', '/api/auth/setup', { sub: 'admin-sub', name: 'רב העיר', body: { code: ctx.env.ADMIN_SETUP_CODE } });
    expect(ok.status).toBe(200);
    expect(ok.json.user).toMatchObject({ role: 'super_admin' });

    const me1 = await call(ctx, 'GET', '/api/auth/me', { sub: 'admin-sub' });
    expect(me1.json).toMatchObject({ authenticated: true, authorized: true, needs_setup: false });
    expect(me1.json.user.role).toBe('super_admin');

    const againSame = await call(ctx, 'POST', '/api/auth/setup', { sub: 'admin-sub', body: { code: ctx.env.ADMIN_SETUP_CODE } });
    expect(againSame.status).toBe(200);

    const second = await call(ctx, 'POST', '/api/auth/setup', { sub: 'intruder-sub', body: { code: ctx.env.ADMIN_SETUP_CODE } });
    expect(second.status).toBe(409);

    // A bound non-admin account cannot silently become the super admin through setup.
    const bound = await call(ctx, 'GET', '/api/admin/shuls', { sub: 'intruder-sub' });
    expect(bound.status).toBe(401);
  });

  it('הזמנה אישית חד־פעמית משייכת חשבון Freebuff לתפקיד; מייל אינו משמש להתחברות', async () => {
    const ctx = await createAdminApp();

    const created = await call(ctx, 'POST', '/api/admin/users', {
      sub: ctx.superSub,
      body: {
        name: 'גבאי אזורי בדיקה',
        email: 'gabai@test.invalid',
        role: 'gabai_regional',
        active: true,
        assignments: [{ shul_id: 'mishkan-yaakov', can_edit_details: true, can_edit_times: false, can_manage_announcements: false }],
      },
    });
    expect(created.status).toBe(200);
    expect(created.json.invite_path).toMatch(/^\/admin\/invite\/[A-Za-z0-9_-]+$/);
    const token = created.json.invite_path.split('/').pop();
    expect(created.json.users.find((u: any) => u.id === created.json.id)).toMatchObject({
      linked: false,
      invite_pending: true,
      role: 'gabai_regional',
    });

    const withoutAuth = await call(ctx, 'POST', '/api/invite/accept', { body: { token } });
    expect(withoutAuth.status).toBe(401);
    const badToken = await call(ctx, 'POST', '/api/invite/accept', { sub: 'gabai-sub', body: { token: 'not-a-real-token-1234567890' } });
    expect(badToken.status).toBe(400);

    // Note: the login account's e-mail is deliberately different from the profile e-mail.
    const accepted = await call(ctx, 'POST', '/api/invite/accept', { sub: 'gabai-sub', email: 'completely-different@test.invalid', body: { token } });
    expect(accepted.status).toBe(200);
    expect(accepted.json.user.role).toBe('gabai_regional');

    const me = await call(ctx, 'GET', '/api/auth/me', { sub: 'gabai-sub' });
    expect(me.json.user).toMatchObject({ name: 'גבאי אזורי בדיקה', role: 'gabai_regional' });

    const reusedOther = await call(ctx, 'POST', '/api/invite/accept', { sub: 'other-sub', body: { token } });
    expect(reusedOther.status).toBe(400);
    expect(reusedOther.json.code).toBe('invite_used');
    const reusedSame = await call(ctx, 'POST', '/api/invite/accept', { sub: 'gabai-sub', body: { token } });
    expect(reusedSame.status).toBe(200);

    // Issuing a new invite revokes the previous unused link and marks the user as linked after use.
    const created2 = await call(ctx, 'POST', '/api/admin/users', {
      sub: ctx.superSub,
      body: { name: 'גבאי שני', email: 'second@test.invalid', role: 'gabai_manager', active: true },
    });
    const tokenA = created2.json.invite_path.split('/').pop();
    const reissued = await call(ctx, 'POST', `/api/admin/users/${created2.json.id}/invite`, { sub: ctx.superSub });
    expect(reissued.status).toBe(200);
    const tokenB = reissued.json.invite_path.split('/').pop();
    expect(tokenB).not.toBe(tokenA);
    const oldToken = await call(ctx, 'POST', '/api/invite/accept', { sub: 'second-sub', body: { token: tokenA } });
    expect(oldToken.status).toBe(400);
    const newToken = await call(ctx, 'POST', '/api/invite/accept', { sub: 'second-sub', body: { token: tokenB } });
    expect(newToken.status).toBe(200);
    const reissueLinked = await call(ctx, 'POST', `/api/admin/users/${created2.json.id}/invite`, { sub: ctx.superSub });
    expect(reissueLinked.status).toBe(409);

    // Disabled users cannot accept an invitation and cannot access the admin API.
    const disabled = await call(ctx, 'POST', '/api/admin/users', {
      sub: ctx.superSub,
      body: { name: 'משתמש מושבת', email: 'disabled@test.invalid', role: 'gabai_manager', active: false },
    });
    const disabledToken = disabled.json.invite_path.split('/').pop();
    const disabledAccept = await call(ctx, 'POST', '/api/invite/accept', { sub: 'disabled-sub', body: { token: disabledToken } });
    expect(disabledAccept.status).toBe(403);
    expect(disabledAccept.json.code).toBe('user_disabled');
    const disabledMe = await call(ctx, 'GET', '/api/auth/me', { sub: 'second-sub' });
    expect(disabledMe.json.authorized).toBe(true);
  });

  it('רק מנהל המערכת הראשי מנהל משתמשים, תפקידים ושיוכים; מגבלות בטיחות על המנהל האחרון', async () => {
    const ctx = await createAdminApp();
    const manager = await makeUser(ctx, ctx.superSub, { sub: 'manager-sub', name: 'גבאי מנהל', role: 'gabai_manager' });
    const regional = await makeUser(ctx, ctx.superSub, {
      sub: 'regional-sub',
      name: 'גבאי אזורי',
      role: 'gabai_regional',
      assignments: [
        { shul_id: 'mishkan-yaakov', can_edit_details: true, can_edit_times: true, can_manage_announcements: true },
        { shul_id: 'shaarei-shalom', can_edit_details: true, can_edit_times: false, can_manage_announcements: false },
      ],
    });

    for (const sub of ['manager-sub', 'regional-sub']) {
      const list = await call(ctx, 'GET', '/api/admin/users', { sub });
      expect(list.status).toBe(403);
      const create = await call(ctx, 'POST', '/api/admin/users', { sub, body: { name: 'ניסיון', role: 'gabai_manager', active: true } });
      expect(create.status).toBe(403);
      const assignments = await call(ctx, 'PUT', `/api/admin/users/${regional.id}/assignments`, { sub, body: { assignments: [] } });
      expect(assignments.status).toBe(403);
    }

    // Manager cannot mutate system settings, create or delete shuls, approve announcements.
    for (const req of [
      ['GET', '/api/admin/settings', undefined],
      ['PATCH', '/api/admin/settings/publication-policy', { publication_policy: { gabai_manager: {}, gabai_regional: {} } }],
      ['POST', '/api/admin/shuls', { name: 'בדיקה', neighborhood: 'מרכז העיר', address: 'רחוב 1', nusach: 'ספרדי' }],
      ['DELETE', '/api/admin/shuls/or-halevana', undefined],
      ['POST', '/api/admin/announcements/ann-demo-6/approve', {}],
      ['POST', '/api/admin/ai-keys', { label: 'מפתח', key: 'AIza-not-real-key-1234567890' }],
    ] as const) {
      const res = await call(ctx, req[0], req[1], { sub: 'manager-sub', body: req[2] });
      expect([403], `${req[0]} ${req[1]} expected 403, got ${res.status}`).toContain(res.status);
    }

    // Regional user's assignment list is under the manager's? No — only the super admin can update it.
    const list = await call(ctx, 'GET', '/api/admin/users', { sub: ctx.superSub });
    expect(list.status).toBe(200);
    const regionalDto = list.json.users.find((u: any) => u.id === regional.id);
    expect(regionalDto.assignments).toHaveLength(2);
    expect(list.json.users.find((u: any) => u.id === manager.id).role).toBe('gabai_manager');

    // Removing one assignment immediately removes access to that shul.
    const updated = await call(ctx, 'PUT', `/api/admin/users/${regional.id}/assignments`, {
      sub: ctx.superSub,
      body: { assignments: [{ shul_id: 'mishkan-yaakov', can_edit_details: true, can_edit_times: false, can_manage_announcements: false }] },
    });
    expect(updated.status).toBe(200);
    const allowed = await call(ctx, 'GET', '/api/admin/shuls/mishkan-yaakov', { sub: 'regional-sub' });
    expect(allowed.status).toBe(200);
    const removed = await call(ctx, 'GET', '/api/admin/shuls/shaarei-shalom', { sub: 'regional-sub' });
    expect(removed.status).toBe(403);
    const listRegional = await call(ctx, 'GET', '/api/admin/shuls', { sub: 'regional-sub' });
    expect(listRegional.json.shuls.map((s: any) => s.id)).toEqual(['mishkan-yaakov']);

    // Assignments route rejects non-regional users.
    const badTarget = await call(ctx, 'PUT', `/api/admin/users/${manager.id}/assignments`, { sub: ctx.superSub, body: { assignments: [] } });
    expect(badTarget.status).toBe(400);

    // Last super admin cannot demote or delete themselves; the primary admin can be joined by another super admin.
    const selfDemote = await call(ctx, 'PATCH', `/api/admin/users/${list.json.users.find((u: any) => u.role === 'super_admin').id}`, {
      sub: ctx.superSub,
      body: { role: 'gabai_manager' },
    });
    expect(selfDemote.status).toBe(409);
    const extraSuper = await makeUser(ctx, ctx.superSub, { sub: 'super2-sub', name: 'מנהל נוסף', role: 'super_admin' });
    const demoteOther = await call(ctx, 'PATCH', `/api/admin/users/${extraSuper.id}`, { sub: ctx.superSub, body: { role: 'gabai_manager' } });
    expect(demoteOther.status).toBe(200);
    const demotedAccess = await call(ctx, 'GET', '/api/admin/users', { sub: 'super2-sub' });
    expect(demotedAccess.status).toBe(403);
    const deleteSelf = await call(ctx, 'DELETE', `/api/admin/users/${list.json.users.find((u: any) => u.role === 'super_admin').id}`, { sub: ctx.superSub });
    expect(deleteSelf.status).toBe(409);
  });

  it('גבאי אזורי מוגבל לבתי הכנסת ולהרשאות שהוקצו לו; גבאי מנהל מנהל את כל בתי הכנסת', async () => {
    const ctx = await createAdminApp();
    await makeUser(ctx, ctx.superSub, { sub: 'manager-sub', name: 'גבאי מנהל', role: 'gabai_manager' });
    const regional = await makeUser(ctx, ctx.superSub, {
      sub: 'regional-sub',
      name: 'גבאי אזורי',
      role: 'gabai_regional',
      assignments: [
        { shul_id: 'or-halevana', can_edit_details: true, can_edit_times: true, can_manage_announcements: true },
        { shul_id: 'mishkan-yaakov', can_edit_details: true, can_edit_times: false, can_manage_announcements: false },
      ],
    });
    void regional;

    // Signed out cannot reach admin APIs.
    expect((await call(ctx, 'GET', '/api/admin/overview')).status).toBe(401);
    expect((await call(ctx, 'GET', '/api/admin/shuls')).status).toBe(401);

    const list = await call(ctx, 'GET', '/api/admin/shuls', { sub: 'regional-sub' });
    expect(list.status).toBe(200);
    expect(list.json.shuls.map((s: any) => s.id).sort()).toEqual(['mishkan-yaakov', 'or-halevana']);
    expect(list.json.shuls.find((s: any) => s.id === 'mishkan-yaakov').permissions).toMatchObject({
      can_edit_details: true,
      can_edit_times: false,
      can_manage_announcements: false,
    });

    // No access at all to an unassigned shul.
    expect((await call(ctx, 'GET', '/api/admin/shuls/ohel-moshe', { sub: 'regional-sub' })).status).toBe(403);
    expect((await call(ctx, 'PATCH', '/api/admin/shuls/ohel-moshe', { sub: 'regional-sub', body: { phone: '03-555-0000' } })).status).toBe(403);

    // Details allowed on both assigned shuls; enabling/disabling a shul remains super-admin only.
    expect((await call(ctx, 'PATCH', '/api/admin/shuls/mishkan-yaakov', { sub: 'regional-sub', body: { phone: '03-555-0199' } })).status).toBe(200);
    expect((await call(ctx, 'PATCH', '/api/admin/shuls/mishkan-yaakov', { sub: 'regional-sub', body: { active: false } })).status).toBe(403);

    // Times: allowed only where can_edit_times is true.
    const newMinyan = { tefillah: 'mincha', label: 'מניין בדיקה', time_source: 'global', days_mask: 127, sort_order: 20, active: true };
    const forbiddenMinyan = await call(ctx, 'POST', '/api/admin/shuls/mishkan-yaakov/minyanim', { sub: 'regional-sub', body: newMinyan });
    expect(forbiddenMinyan.status).toBe(403);
    const allowedMinyan = await call(ctx, 'POST', '/api/admin/shuls/or-halevana/minyanim', { sub: 'regional-sub', body: newMinyan });
    expect(allowedMinyan.status).toBe(200);
    const minyanId = allowedMinyan.json.id;
    expect((await call(ctx, 'DELETE', `/api/admin/minyanim/${minyanId}`, { sub: 'regional-sub' })).status).toBe(200);

    // Announcements: regional creates for the shul where permitted, and it goes to approval by default.
    const ann = await call(ctx, 'POST', '/api/admin/announcements', {
      sub: 'regional-sub',
      body: {
        title: 'הודעת בדיקה מבית הכנסת',
        body_html: '<p>תוכן בדיקה עם <strong>הדגשה</strong>.</p>',
        scope: 'shul',
        shul_id: 'or-halevana',
        type: 'general',
        pinned: false,
        publish_at: new Date().toISOString(),
        expires_at: null,
      },
    });
    expect(ann.status).toBe(200);
    expect(ann.json.status).toBe('pending');
    const annId = ann.json.announcement.id;
    expect(ann.json.announcement.can_approve).toBe(false);

    const annForbidden = await call(ctx, 'POST', '/api/admin/announcements', {
      sub: 'regional-sub',
      body: { title: 'הודעה אסורה', body_html: '<p>תוכן</p>', scope: 'shul', shul_id: 'mishkan-yaakov', type: 'general', pinned: false, publish_at: new Date().toISOString(), expires_at: null },
    });
    expect(annForbidden.status).toBe(403);
    const cityForbidden = await call(ctx, 'POST', '/api/admin/announcements', {
      sub: 'regional-sub',
      body: { title: 'הודעה לכל העיר', body_html: '<p>תוכן</p>', scope: 'city', shul_id: null, type: 'general', pinned: false, publish_at: new Date().toISOString(), expires_at: null },
    });
    expect(cityForbidden.status).toBe(403);
    const approveForbidden = await call(ctx, 'POST', `/api/admin/announcements/${annId}/approve`, { sub: 'regional-sub', body: {} });
    expect(approveForbidden.status).toBe(403);

    // Manager: all shuls, immediate publication by default, but still cannot approve or manage users/settings.
    expect((await call(ctx, 'PATCH', '/api/admin/shuls/ohel-moshe', { sub: 'manager-sub', body: { phone: '03-555-0188' } })).status).toBe(200);
    const managerMinyan = await call(ctx, 'POST', '/api/admin/shuls/shaarei-shalom/minyanim', { sub: 'manager-sub', body: { ...newMinyan, label: 'מניין של הגבאי המנהל' } });
    expect(managerMinyan.status).toBe(200);
    expect((await call(ctx, 'DELETE', `/api/admin/minyanim/${managerMinyan.json.id}`, { sub: 'manager-sub' })).status).toBe(200);
    const managerCity = await call(ctx, 'POST', '/api/admin/announcements', {
      sub: 'manager-sub',
      body: { title: 'הודעה עירונית מטעם הגבאי המנהל', body_html: '<p>תוכן עירוני</p>', scope: 'city', shul_id: null, type: 'general', pinned: false, publish_at: new Date().toISOString(), expires_at: null },
    });
    expect(managerCity.status).toBe(200);
    expect(managerCity.json.status).toBe('published');
    expect((await call(ctx, 'POST', `/api/admin/announcements/${annId}/approve`, { sub: 'manager-sub', body: {} })).status).toBe(403);
    expect((await call(ctx, 'GET', '/api/admin/users', { sub: 'manager-sub' })).status).toBe(403);
    expect((await call(ctx, 'GET', '/api/admin/settings', { sub: 'manager-sub' })).status).toBe(403);
    expect((await call(ctx, 'POST', '/api/admin/shuls', { sub: 'manager-sub', body: { name: 'בדיקה', neighborhood: 'מרכז העיר', address: 'רחוב 1', nusach: 'ספרדי' } })).status).toBe(403);
    expect((await call(ctx, 'DELETE', '/api/admin/shuls/or-halevana', { sub: 'manager-sub' })).status).toBe(403);

    // Cross-origin state changes are rejected even for the primary admin.
    const evil = await call(ctx, 'PATCH', '/api/admin/shuls/or-halevana', { sub: ctx.superSub, origin: 'https://evil.example', body: { phone: '03-555-0000' } });
    expect(evil.status).toBe(403);
    expect(evil.json.code).toBe('bad_origin');
    const evilSettings = await call(ctx, 'PATCH', '/api/admin/settings/halachic', { sub: ctx.superSub, origin: 'https://evil.example', body: { halachic: {} } });
    expect(evilSettings.status).toBe(403);
    const okDetails = await call(ctx, 'PATCH', '/api/admin/shuls/or-halevana', { sub: ctx.superSub, body: { phone: '03-555-0177' } });
    expect(okDetails.status).toBe(200);
    const noOrigin = await call(ctx, 'PATCH', '/api/admin/shuls/or-halevana', { sub: ctx.superSub, origin: null, body: { phone: '03-555-0177' } });
    expect(noOrigin.status).toBe(403);
  });
});
