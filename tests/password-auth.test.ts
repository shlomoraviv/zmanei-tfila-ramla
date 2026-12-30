import { describe, expect, it } from 'vitest';
import { call, createTestCtx, type TestCtx } from './helpers';

function sessionCookieFrom(res: { headers: Headers }): string {
  const raw = res.headers.get('set-cookie') ?? '';
  const match = /zf_session=[^;]+/.exec(raw);
  if (!match) throw new Error(`missing session cookie in: ${raw}`);
  return match[0];
}

async function passwordLogin(ctx: TestCtx, username: string, password: string) {
  return call(ctx, 'POST', '/api/auth/login', { body: { username, password } });
}

describe('כניסת גבאים עם שם משתמש וסיסמה אקראית', () => {
  it('מנהל ראשי מוקם מסיסמת הסביבה, מנהל סיסמאות, ורק הוא יכול ליצור משתמשים', async () => {
    const ctx = createTestCtx({ ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'Bootstrap-Secret-123' });

    const me0 = await call(ctx, 'GET', '/api/auth/me');
    expect(me0.status).toBe(200);
    expect(me0.json).toMatchObject({ authenticated: false, authorized: false, needs_setup: false });

    const wrong = await passwordLogin(ctx, 'admin', 'wrong-password');
    expect(wrong.status).toBe(401);
    expect(wrong.json.code).toBe('bad_credentials');

    const login = await passwordLogin(ctx, 'ADMIN', 'Bootstrap-Secret-123');
    expect(login.status).toBe(200);
    expect(login.json.user.role).toBe('super_admin');
    const setCookie = login.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    const adminCookie = sessionCookieFrom(login);

    const me1 = await call(ctx, 'GET', '/api/auth/me', { headers: { cookie: adminCookie } });
    expect(me1.json).toMatchObject({ authenticated: true, authorized: true, needs_setup: false });
    expect(me1.json.user.role).toBe('super_admin');

    // Manager (gabai) cannot create other users.
    const created = await call(ctx, 'POST', '/api/admin/users', {
      headers: { cookie: adminCookie },
      body: {
        name: 'גבאי בדיקה',
        username: 'gabai.test',
        role: 'gabai_regional',
        active: true,
        assignments: [{ shul_id: 'mishkan-yaakov', can_edit_details: true, can_edit_times: true, can_manage_announcements: false }],
      },
    });
    expect(created.status).toBe(200);
    expect(created.json.username).toBe('gabai.test');
    const generated: string = created.json.generated_password;
    // 16 unambiguous random chars grouped as 4-4-4-4.
    expect(generated).toMatch(/^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}$/);
    expect(created.json.users.find((u: any) => u.id === created.json.id)).toMatchObject({
      username: 'gabai.test',
      has_password: true,
      role: 'gabai_regional',
    });

    const stored = await ctx.d1
      .prepare('SELECT password_hash FROM users WHERE id = ?')
      .bind(created.json.id)
      .first<{ password_hash: string }>();
    expect(stored?.password_hash).toMatch(/^pbkdf2_sha256\$/);
    expect(stored?.password_hash).not.toContain(generated);

    // The gabai logs in with the generated password and gets access only to assigned shuls.
    const gabaiLogin = await passwordLogin(ctx, 'gabai.test', generated);
    expect(gabaiLogin.status).toBe(200);
    expect(gabaiLogin.json.user.role).toBe('gabai_regional');
    const gabaiCookie = sessionCookieFrom(gabaiLogin);

    const gabaiShuls = await call(ctx, 'GET', '/api/admin/shuls', { headers: { cookie: gabaiCookie } });
    expect(gabaiShuls.status).toBe(200);

    const usersList = await call(ctx, 'GET', '/api/admin/users', { headers: { cookie: gabaiCookie } });
    expect(usersList.status).toBe(403);
    const createAttempt = await call(ctx, 'POST', '/api/admin/users', {
      headers: { cookie: gabaiCookie },
      body: { name: 'ניסיון', role: 'gabai_manager' },
    });
    expect(createAttempt.status).toBe(403);

    // Password reset rotates the password and revokes the gabai's existing sessions.
    const reset = await call(ctx, 'POST', `/api/admin/users/${created.json.id}/password`, {
      headers: { cookie: adminCookie },
      body: {},
    });
    expect(reset.status).toBe(200);
    expect(reset.json.generated_password).not.toBe(generated);
    const newPassword: string = reset.json.generated_password;

    const oldSession = await call(ctx, 'GET', '/api/admin/shuls', { headers: { cookie: gabaiCookie } });
    expect(oldSession.status).toBe(401);
    const oldPassword = await passwordLogin(ctx, 'gabai.test', generated);
    expect(oldPassword.status).toBe(401);
    const newLogin = await passwordLogin(ctx, 'gabai.test', newPassword);
    expect(newLogin.status).toBe(200);
    const freshCookie = sessionCookieFrom(newLogin);

    // Disabling the account blocks login and terminates active sessions.
    const disable = await call(ctx, 'PATCH', `/api/admin/users/${created.json.id}`, {
      headers: { cookie: adminCookie },
      body: { active: false },
    });
    expect(disable.status).toBe(200);
    const disabledSession = await call(ctx, 'GET', '/api/admin/shuls', { headers: { cookie: freshCookie } });
    expect(disabledSession.status).toBe(401);
    const disabledLogin = await passwordLogin(ctx, 'gabai.test', newPassword);
    expect(disabledLogin.status).toBe(401);

    // Logout clears the session server-side.
    const logout = await call(ctx, 'POST', '/api/auth/logout', { headers: { cookie: adminCookie }, body: {} });
    expect(logout.status).toBe(200);
    const afterLogout = await call(ctx, 'GET', '/api/auth/me', { headers: { cookie: adminCookie } });
    expect(afterLogout.json.authorized).toBe(false);
  });

  it('יצירת משתמש בלי שם משתמש מייצרת שם ייחודי, ושם תפוס נדחה', async () => {
    const ctx = createTestCtx();
    const boot = await call(ctx, 'GET', '/api/auth/me');
    expect(boot.json.needs_setup).toBe(true);
    const setup = await call(ctx, 'POST', '/api/auth/setup', { sub: ctx.superSub, name: 'מנהל', body: { code: ctx.env.ADMIN_SETUP_CODE } });
    expect(setup.status).toBe(200);

    const first = await call(ctx, 'POST', '/api/admin/users', {
      sub: ctx.superSub,
      body: { name: 'גבאי א', email: 'gabai@test.invalid', role: 'gabai_manager', active: true },
    });
    expect(first.status).toBe(200);
    expect(first.json.username).toBe('gabai');
    expect(first.json.generated_password).toMatch(/^[A-Za-z0-9]{4}-/);

    const duplicate = await call(ctx, 'POST', '/api/admin/users', {
      sub: ctx.superSub,
      body: { name: 'גבאי ב', username: 'gabai', role: 'gabai_manager', active: true },
    });
    expect(duplicate.status).toBe(409);

    const second = await call(ctx, 'POST', '/api/admin/users', {
      sub: ctx.superSub,
      body: { name: 'גבאי ג', email: 'gabai@test.invalid', role: 'gabai_regional', active: true },
    });
    expect(second.status).toBe(409);
    const auto = await call(ctx, 'POST', '/api/admin/users', {
      sub: ctx.superSub,
      body: { name: 'גבאי ד', role: 'gabai_regional', active: true },
    });
    expect(auto.status).toBe(200);
    expect(auto.json.username).toBe('gabai2');
  });
});
