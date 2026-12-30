import type { AuthUser, AnnouncementDto, AnnouncementRow, PublicationPolicy } from '../shared/types';
import { effectiveAnnouncementStatus } from './announcements';
import { permissionForShul, type PermissionLookup } from './schedule';

export function canManageAnnouncementScope(lookup: PermissionLookup, scope: 'city' | 'shul', shulId: string | null): boolean {
  if (lookup.isSuper || lookup.isManager) return true;
  if (scope === 'city') return false;
  if (!shulId) return false;
  return permissionForShul(lookup, shulId).can_manage_announcements;
}

export function mapAnnouncementDto(
  row: AnnouncementRow,
  user: AuthUser,
  lookup: PermissionLookup,
  _policy: PublicationPolicy,
  nowMs: number,
): AnnouncementDto {
  const canManage = canManageAnnouncementScope(lookup, row.scope, row.shul_id);
  return {
    ...row,
    pinned: Boolean(row.pinned),
    effective_status: effectiveAnnouncementStatus(row, nowMs),
    can_edit: canManage,
    can_delete: canManage,
    can_approve: user.role === 'super_admin' && row.status === 'pending',
  };
}

export function announcementVisibilitySql(lookup: PermissionLookup, _user: AuthUser): { clause: string; binds: unknown[] } {
  if (lookup.isSuper || lookup.isManager) return { clause: '1=1', binds: [] };
  const shulIds = Array.from(lookup.assigned.entries())
    .filter(([, perms]) => perms.announcements)
    .map(([id]) => id);
  if (!shulIds.length) return { clause: '1=0', binds: [] };
  return {
    clause: `(a.scope = 'shul' AND a.shul_id IN (${shulIds.map(() => '?').join(',')}))`,
    binds: shulIds,
  };
}
