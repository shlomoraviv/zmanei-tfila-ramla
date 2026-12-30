import type { AuthUser } from '../shared/types';
import { randomId } from './crypto';

export async function logAudit(
  db: D1Database,
  actor: { id: string | null; name: string },
  action: string,
  entityType: string,
  entityId: string | null,
  summary: string,
  details?: unknown,
): Promise<void> {
  try {
    await db
      .prepare(
        `INSERT INTO audit_log (id, user_id, user_name, action, entity_type, entity_id, summary, details, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        randomId(),
        actor.id,
        actor.name || 'מערכת',
        action,
        entityType,
        entityId,
        summary.slice(0, 400),
        details === undefined ? null : JSON.stringify(details).slice(0, 2000),
        new Date().toISOString(),
      )
      .run();
  } catch {
    // Audit logging must never break a successful business action.
  }
}

export function actorOf(user: AuthUser): { id: string; name: string } {
  return { id: user.id, name: user.name };
}
