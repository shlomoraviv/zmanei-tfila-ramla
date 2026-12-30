import { DatabaseSync } from 'node:sqlite';
import type { Hono } from 'hono';
import { createApp } from '../src/worker/app';
import { seedDemo } from '../src/worker/seed';
import type { AppBindings } from '../src/worker/context';
import type { Env } from '../src/worker/env';
import type { FbUser } from '../src/shared/types';

const ORIGIN = 'https://example.test';

class SqliteStatement {
  db: DatabaseSync;
  sql: string;
  params: unknown[];

  constructor(db: DatabaseSync, sql: string, params: unknown[] = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }

  bind(...values: unknown[]) {
    return new SqliteStatement(
      this.db,
      this.sql,
      values.map((v) => {
        if (v === undefined) return null;
        if (typeof v === 'boolean') return v ? 1 : 0;
        return v;
      }),
    );
  }

  private stmt() {
    return this.db.prepare(this.sql);
  }

  async first<T = unknown>(col?: string): Promise<T | null> {
    const row = this.stmt().get(...(this.params as never[])) as Record<string, unknown> | undefined;
    if (!row) return null;
    if (col) return (row[col] as T) ?? null;
    return { ...row } as T;
  }

  async all<T = unknown>() {
    const rows = this.stmt().all(...(this.params as never[])) as T[];
    return {
      results: rows.map((r) => ({ ...(r as object) })) as T[],
      success: true,
      meta: { duration: 0, changes: 0, last_row_id: 0, rows_read: rows.length, rows_written: 0, size_after: 0 },
    };
  }

  async run() {
    const info = this.stmt().run(...(this.params as never[]));
    return {
      success: true,
      meta: {
        duration: 0,
        changes: Number(info.changes),
        last_row_id: Number(info.lastInsertRowid),
        rows_read: 0,
        rows_written: Number(info.changes),
        size_after: 0,
      },
    };
  }

  async raw() {
    const rows = this.stmt().all(...(this.params as never[])) as Record<string, unknown>[];
    return rows.map((r) => Object.values(r));
  }
}

export class SqliteD1 {
  sqlite: DatabaseSync;
  constructor() {
    this.sqlite = new DatabaseSync(':memory:');
    this.sqlite.exec('PRAGMA foreign_keys = ON;');
  }
  prepare(sql: string) {
    return new SqliteStatement(this.sqlite, sql);
  }
  async exec(sql: string) {
    this.sqlite.exec(sql);
    return { count: 1, duration: 0 };
  }
  async batch(statements: SqliteStatement[]) {
    this.sqlite.exec('BEGIN;');
    const out = [];
    try {
      for (const s of statements) out.push(await s.run());
      this.sqlite.exec('COMMIT;');
    } catch (err) {
      this.sqlite.exec('ROLLBACK;');
      throw err;
    }
    return out;
  }
  async dump() {
    return [];
  }
}

export class MemoryR2 {
  store = new Map<string, { bytes: Uint8Array; contentType: string }>();
  async put(key: string, value: ArrayBuffer | Uint8Array | string, opts?: { httpMetadata?: { contentType?: string } }) {
    let bytes: Uint8Array;
    if (typeof value === 'string') bytes = new TextEncoder().encode(value);
    else if (value instanceof ArrayBuffer) bytes = new Uint8Array(value);
    else bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    this.store.set(key, { bytes, contentType: opts?.httpMetadata?.contentType ?? 'application/octet-stream' });
    return { key, etag: 'etag-' + key, size: bytes.length };
  }
  async get(key: string) {
    const item = this.store.get(key);
    if (!item) return null;
    return {
      key,
      size: item.bytes.length,
      etag: 'etag-' + key,
      httpEtag: `"etag-${key}"`,
      httpMetadata: { contentType: item.contentType },
      body: new Blob([item.bytes as unknown as never]).stream(),
    };
  }
  async delete(key: string) {
    this.store.delete(key);
  }
  async head(key: string) {
    const item = this.store.get(key);
    if (!item) return null;
    return { key, size: item.bytes.length };
  }
}

export interface TestCtx {
  app: Hono<AppBindings>;
  env: Env;
  d1: SqliteD1;
  bucket: MemoryR2;
  superSub: string;
}

export function createTestCtx(overrides: Partial<Env> = {}): TestCtx {
  const d1 = new SqliteD1();
  const bucket = new MemoryR2();
  const env = {
    DB: d1 as unknown as D1Database,
    FILES: bucket as unknown as R2Bucket,
    ASSETS: { fetch: async () => new Response('<!doctype html><html lang="he"><body>SPA</body></html>', { headers: { 'content-type': 'text/html' } }) } as unknown as Fetcher,
    FREEBUFF_CLIENT_ID: 'test-client-id',
    FREEBUFF_ISSUER: 'https://freebuff.com/oidc',
    APP_ORIGIN: ORIGIN,
    ADMIN_SETUP_CODE: 'TEST-SETUP-CODE-123',
    SETTINGS_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString('base64'),
    ...overrides,
  } satisfies Env;
  const app = createApp({
    seed: seedDemo,
    resolveFbUser: async (request: Request): Promise<FbUser | null> => {
      const sub = request.headers.get('x-test-sub');
      if (!sub) return null;
      return {
        sub,
        name: request.headers.get('x-test-name') ? decodeURIComponent(request.headers.get('x-test-name') as string) : 'משתמש בדיקה',
        email: request.headers.get('x-test-email') ?? undefined,
      };
    },
  });
  return { app, env, d1, bucket, superSub: 'super-sub' };
}

export interface CallOptions {
  sub?: string | null;
  name?: string;
  email?: string;
  body?: unknown;
  form?: FormData;
  origin?: string | null;
  headers?: Record<string, string>;
  rawBody?: string;
}

export async function call(
  ctx: TestCtx,
  method: string,
  path: string,
  opts: CallOptions = {},
): Promise<{ status: number; json: any; text: string; headers: Headers }> {
  const headers: Record<string, string> = { ...(opts.headers ?? {}) };
  let body: BodyInit | undefined;
  if (opts.form) {
    body = opts.form;
  } else if (opts.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(opts.body);
  } else if (opts.rawBody !== undefined) {
    body = opts.rawBody;
  }
  const m = method.toUpperCase();
  if (!['GET', 'HEAD'].includes(m)) {
    if (opts.origin === null) {
      // no Origin header at all
    } else {
      headers.origin = opts.origin ?? ORIGIN;
    }
  }
  if (opts.sub) headers['x-test-sub'] = opts.sub;
  if (opts.name) headers['x-test-name'] = encodeURIComponent(opts.name);
  if (opts.email) headers['x-test-email'] = opts.email;
  const request = new Request(`${ORIGIN}${path}`, { method: m, headers, body });
  const res = await ctx.app.fetch(request, ctx.env, { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext);
  const text = await res.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: res.status, json, text, headers: res.headers };
}

export const SUPER_SUB = 'super-sub';

export async function bootSuper(ctx: TestCtx): Promise<string> {
  const me = await call(ctx, 'GET', '/api/auth/me');
  if (me.status !== 200) throw new Error(`bootstrap me failed: ${me.status} ${me.text}`);
  const setup = await call(ctx, 'POST', '/api/auth/setup', { sub: ctx.superSub, name: 'מנהל ראשי', body: { code: ctx.env.ADMIN_SETUP_CODE } });
  if (setup.status !== 200) throw new Error(`bootstrap setup failed: ${setup.status} ${setup.text}`);
  return ctx.superSub;
}

export async function makeUser(
  ctx: TestCtx,
  actorSub: string,
  data: {
    sub: string;
    name: string;
    role: 'super_admin' | 'gabai_manager' | 'gabai_regional';
    email?: string;
    assignments?: Array<{ shul_id: string; can_edit_details?: boolean; can_edit_times?: boolean; can_manage_announcements?: boolean }>;
  },
): Promise<{ id: string; token: string }> {
  const created = await call(ctx, 'POST', '/api/admin/users', {
    sub: actorSub,
    body: {
      name: data.name,
      email: data.email ?? `${data.sub}@test.invalid`,
      role: data.role,
      active: true,
      assignments: (data.assignments ?? []).map((a) => ({
        shul_id: a.shul_id,
        can_edit_details: a.can_edit_details ?? false,
        can_edit_times: a.can_edit_times ?? false,
        can_manage_announcements: a.can_manage_announcements ?? false,
      })),
    },
  });
  if (created.status !== 200) throw new Error(`create user failed: ${created.status} ${created.text}`);
  const token = String(created.json.invite_path).split('/').pop() as string;
  const accepted = await call(ctx, 'POST', '/api/invite/accept', { sub: data.sub, name: data.name, body: { token } });
  if (accepted.status !== 200) throw new Error(`accept invite failed: ${accepted.status} ${accepted.text}`);
  return { id: created.json.id, token };
}

export async function createAdminApp(): Promise<TestCtx> {
  const ctx = createTestCtx();
  await bootSuper(ctx);
  return ctx;
}

export { ORIGIN };
