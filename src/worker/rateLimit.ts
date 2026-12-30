import { tooMany } from './errors';

export async function enforceRateLimit(
  db: D1Database,
  bucket: string,
  limit: number,
  windowSeconds: number,
  message = 'בוצעו יותר מדי בקשות. יש להמתין מספר דקות ולנסות שוב.',
): Promise<void> {
  const nowMs = Date.now();
  const row = await db.prepare('SELECT count, reset_at FROM rate_limits WHERE bucket = ?').bind(bucket).first<{ count: number; reset_at: string }>();
  if (!row || Date.parse(row.reset_at) <= nowMs) {
    const resetAt = new Date(nowMs + windowSeconds * 1000).toISOString();
    await db
      .prepare(
        `INSERT INTO rate_limits (bucket, count, reset_at) VALUES (?, 1, ?)
         ON CONFLICT(bucket) DO UPDATE SET count = 1, reset_at = excluded.reset_at`,
      )
      .bind(bucket, resetAt)
      .run();
    return;
  }
  if (row.count >= limit) throw tooMany(message);
  await db.prepare('UPDATE rate_limits SET count = count + 1 WHERE bucket = ?').bind(bucket).run();
}

export function clientIp(request: Request): string {
  const cf = request.headers.get('cf-connecting-ip');
  if (cf) return cf.trim();
  const xff = request.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim();
  return '0.0.0.0';
}
