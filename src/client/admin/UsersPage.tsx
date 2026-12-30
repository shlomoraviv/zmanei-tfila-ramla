import { useCallback, useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { useOutletContext } from 'react-router-dom';
import {
  Check,
  Clock3,
  Info,
  KeyRound,
  Mail,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  ROLES,
  type Role,
} from '../../shared/constants';
import type { AdminShulSummary, AdminUserDto } from '../../shared/types';
import { api, errorFields, errorMessage } from '../lib/api';
import {
  cx,
  formatDateOnly,
  initials,
  timeAgo,
} from '../lib/format';
import {
  Badge,
  Button,
  ConfirmDialog,
  CopyButton,
  EmptyState,
  ErrorPanel,
  Field,
  Modal,
  Notice,
  PageHeader,
  SkeletonBlock,
  Switch,
  useToast,
} from '../components/ui';
import type { AdminOutletContext } from './AdminLayout';

interface AssignmentDraft {
  details: boolean;
  times: boolean;
  announcements: boolean;
}

type AssignmentMap = Record<string, AssignmentDraft>;

interface PasswordInfo {
  username: string;
  password: string;
  userName: string;
  reset?: boolean;
}

interface UserFormResult {
  users: AdminUserDto[];
  password?: PasswordInfo;
}

const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,31}$/;

const ROLE_TONE: Record<Role, 'brand' | 'info' | 'neutral'> = {
  super_admin: 'brand',
  gabai_manager: 'info',
  gabai_regional: 'neutral',
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function UserFormModal({
  open,
  user,
  shuls,
  selfId,
  onClose,
  onSaved,
}: {
  open: boolean;
  user: AdminUserDto | null;
  shuls: AdminShulSummary[];
  selfId: string;
  onClose: () => void;
  onSaved: (result: UserFormResult) => void;
}) {
  const formId = useId();
  const toast = useToast();
  const isEdit = Boolean(user);
  const isSelf = Boolean(user && user.id === selfId);

  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('gabai_regional');
  const [active, setActive] = useState(true);
  const [assignments, setAssignments] = useState<AssignmentMap>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    setSaving(false);
    if (user) {
      setName(user.name);
      setUsername(user.username);
      setEmail(user.email);
      setRole(user.role);
      setActive(user.active);
      const map: AssignmentMap = {};
      for (const a of user.assignments) {
        map[a.shul_id] = {
          details: a.can_edit_details,
          times: a.can_edit_times,
          announcements: a.can_manage_announcements,
        };
      }
      setAssignments(map);
    } else {
      setName('');
      setUsername('');
      setEmail('');
      setRole('gabai_regional');
      setActive(true);
      setAssignments({});
    }
  }, [open, user]);

  const assignmentFor = (shulId: string): AssignmentDraft | null => assignments[shulId] ?? null;

  const toggleShul = (shulId: string, enabled: boolean) => {
    setAssignments((prev) => {
      const next = { ...prev };
      if (enabled) next[shulId] = { details: true, times: true, announcements: true };
      else delete next[shulId];
      return next;
    });
  };

  const togglePerm = (shulId: string, key: keyof AssignmentDraft) => {
    setAssignments((prev) => {
      const current = prev[shulId];
      if (!current) return prev;
      const updated = { ...current, [key]: !current[key] };
      if (!updated.details && !updated.times && !updated.announcements) {
        const next = { ...prev };
        delete next[shulId];
        return next;
      }
      return { ...prev, [shulId]: updated };
    });
  };

  const selectAllShuls = () => {
    const map: AssignmentMap = {};
    for (const s of shuls) map[s.id] = { details: true, times: true, announcements: true };
    setAssignments(map);
  };

  const clearAllShuls = () => setAssignments({});

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    const cleanName = name.trim().replace(/\s+/g, ' ');
    const cleanUsername = username.trim().toLowerCase();
    const cleanEmail = email.trim().toLowerCase();
    if (cleanName.length < 2) local.name = 'יש להזין שם מלא (לפחות 2 תווים)';
    if (cleanName.length > 80) local.name = 'השם ארוך מדי (עד 80 תווים)';
    if (!cleanUsername) local.username = 'יש להזין שם משתמש';
    else if (!USERNAME_RE.test(cleanUsername)) local.username = 'שם המשתמש חייב להכיל 3–32 תווים באנגלית, ספרות, נקודה, מקף או קו תחתון';
    if (cleanEmail && !EMAIL_RE.test(cleanEmail)) local.email = 'כתובת המייל אינה תקינה';
    setErrors(local);
    setFormError(null);
    if (Object.keys(local).length > 0) {
      setFormError('יש לבדוק את השדות המסומנים');
      return;
    }

    const payloadAssignments = role === 'gabai_regional'
      ? Object.entries(assignments).map(([shul_id, p]) => ({
          shul_id,
          can_edit_details: p.details,
          can_edit_times: p.times,
          can_manage_announcements: p.announcements,
        }))
      : [];

    setSaving(true);
    try {
      if (!user) {
        const res = await api<{
          ok: true;
          id: string;
          username: string;
          generated_password: string;
          users: AdminUserDto[];
        }>('/api/admin/users', {
          method: 'POST',
          body: {
            name: cleanName,
            username: cleanUsername,
            email: cleanEmail,
            role,
            active,
            assignments: payloadAssignments,
          },
        });
        toast.success(`המשתמש ״${cleanName}״ נוצר`);
        onSaved({
          users: res.users,
          password: { username: res.username, password: res.generated_password, userName: cleanName },
        });
        onClose();
        return;
      }

      const patchRes = await api<{ ok: true; users: AdminUserDto[] }>(`/api/admin/users/${user.id}`, {
        method: 'PATCH',
        body: {
          name: cleanName,
          username: cleanUsername,
          email: cleanEmail,
          role: isSelf ? user.role : role,
          active: isSelf ? user.active : active,
        },
      });
      let latestUsers = patchRes.users;
      if (role === 'gabai_regional') {
        const assignRes = await api<{ ok: true; users: AdminUserDto[] }>(`/api/admin/users/${user.id}/assignments`, {
          method: 'PUT',
          body: { assignments: payloadAssignments },
        });
        latestUsers = assignRes.users;
      }
      toast.success('המשתמש עודכן בהצלחה');
      onSaved({ users: latestUsers });
      onClose();
    } catch (err) {
      setErrors(errorFields(err));
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const enabledCount = Object.keys(assignments).length;

  return (
    <Modal
      open={open}
      onClose={() => (!saving ? onClose() : undefined)}
      title={isEdit ? 'עריכת משתמש' : 'משתמש חדש'}
      subtitle={isEdit ? `${user?.name} · ${user?.username || user?.email || 'ללא שם משתמש'}` : 'יצירת משתמש חדש במערכת הניהול'}
      icon={isEdit ? <Pencil size={20} /> : <UserPlus size={20} />}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>ביטול</Button>
          <Button type="submit" form={formId} loading={saving} icon={isEdit ? <Check size={17} /> : <Plus size={17} />}>
            {isEdit ? 'שמירת השינויים' : 'יצירת משתמש'}
          </Button>
        </>
      }
    >
      <form id={formId} className="user-form" onSubmit={submit}>
        {formError ? (
          <Notice tone="danger" icon={<Info size={18} />}>{formError}</Notice>
        ) : null}

        <div className="form-grid">
          <Field label="שם מלא" error={errors.name} required>
            <input
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="לדוגמה: יוסי כהן"
              maxLength={80}
              disabled={saving}
              data-autofocus
            />
          </Field>
          <Field
            label="שם משתמש"
            error={errors.username}
            required
            hint="3–32 תווים באנגלית, ספרות, נקודה, מקף או קו תחתון."
          >
            <input
              className="input"
              dir="ltr"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="username"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={32}
              disabled={saving}
            />
          </Field>
          <Field label="כתובת מייל" error={errors.email} hint="אינה חובה.">
            <input
              type="email"
              className="input"
              dir="ltr"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              maxLength={120}
              disabled={saving}
            />
          </Field>
          <Field
            label="תפקיד במערכת"
            error={errors.role}
            required
            hint={ROLE_DESCRIPTIONS[role]}
          >
            <select
              className="select"
              value={role}
              onChange={(e) => setRole(e.target.value as Role)}
              disabled={saving || isSelf}
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>{ROLE_LABELS[r]}</option>
              ))}
            </select>
          </Field>
          <Field label="סטטוס החשבון">
            <div className="switch-field">
              <Switch
                checked={active}
                onChange={setActive}
                label={active ? 'המשתמש פעיל' : 'המשתמש מושבת'}
                description={active ? 'יכול להתחבר ולפעול לפי הרשאותיו' : 'לא יוכל להתחבר למערכת'}
                disabled={saving || isSelf}
              />
            </div>
          </Field>
        </div>

        {isSelf ? (
          <div className="form-hint-box">
            <Info size={15} />
            <span>אי אפשר לשנות את התפקיד או להשבית את החשבון שאיתו אתה מחובר כרגע.</span>
          </div>
        ) : null}

        {role === 'gabai_regional' ? (
          <div className="assignments-box">
            <div className="assignments-head">
              <div>
                <div className="field-label">שיוך בתי כנסת והרשאות</div>
                <div className="field-hint">
                  גבאי אזורי יכול לנהל רק את בתי הכנסת שמסומנים כאן, ולבצע רק את הפעולות שסומנו עבורו.
                </div>
              </div>
              {shuls.length > 0 ? (
                <div className="assignments-bulk">
                  <button type="button" className="link-btn" onClick={selectAllShuls} disabled={saving}>
                    בחירת כל הבתי כנסת
                  </button>
                  {enabledCount > 0 ? (
                    <>
                      <span className="dot-sep" aria-hidden="true">·</span>
                      <button type="button" className="link-btn" onClick={clearAllShuls} disabled={saving}>
                        ניקוי הכל
                      </button>
                    </>
                  ) : null}
                </div>
              ) : null}
            </div>

            {shuls.length === 0 ? (
              <Notice tone="info" icon={<Info size={18} />}>
                אין בתי כנסת במערכת. אפשר ליצור את המשתמש ולשייך בתי כנסת מאוחר יותר.
              </Notice>
            ) : (
              <>
                <div className="assignments-list">
                  {shuls.map((shul) => {
                    const current = assignmentFor(shul.id);
                    const enabled = Boolean(current);
                    return (
                      <div key={shul.id} className={cx('assign-row', enabled && 'is-enabled')}>
                        <label className="assign-main">
                          <input
                            type="checkbox"
                            checked={enabled}
                            onChange={(e) => toggleShul(shul.id, e.target.checked)}
                            disabled={saving}
                          />
                          <span className="assign-shul">
                            <span className="assign-shul-name">{shul.name}</span>
                            <span className="assign-shul-area">{shul.neighborhood}{shul.active ? '' : ' · מושבת'}</span>
                          </span>
                        </label>
                        {enabled && current ? (
                          <div className="assign-perms">
                            {(
                              [
                                ['details', 'עריכת פרטים'],
                                ['times', 'עריכת זמנים'],
                                ['announcements', 'ניהול הודעות'],
                              ] as Array<[keyof AssignmentDraft, string]>
                            ).map(([key, label]) => (
                              <label key={key} className="perm-check">
                                <input
                                  type="checkbox"
                                  checked={current[key]}
                                  onChange={() => togglePerm(shul.id, key)}
                                  disabled={saving}
                                />
                                <span>{label}</span>
                              </label>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
                <div className="assignments-summary">
                  <ShieldCheck size={14} />
                  {enabledCount === 0
                    ? 'לא נבחרו בתי כנסת — הגבאי לא יוכל לנהל אף בית כנסת.'
                    : `נבחרו ${enabledCount} בתי כנסת. ההרשאות יחולו מיד עם הכניסה הראשונה.`}
                </div>
              </>
            )}
          </div>
        ) : null}

        {!isEdit ? (
          <Notice tone="info" icon={<KeyRound size={18} />}>
            עם יצירת המשתמש תופק אוטומטית סיסמה אקראית. הסיסמה תוצג פעם אחת בלבד — יש להעתיק אותה ולמסור למשתמש.
          </Notice>
        ) : null}
      </form>
    </Modal>
  );
}

function PasswordModal({
  info,
  onClose,
}: {
  info: PasswordInfo | null;
  onClose: () => void;
}) {
  if (!info) return null;
  const details = `שם משתמש: ${info.username}\nסיסמה: ${info.password}`;
  return (
    <Modal
      open={!!info}
      onClose={onClose}
      title={info.reset ? 'סיסמה חדשה הופקה' : 'המשתמש נוצר'}
      subtitle={`עבור ${info.userName}`}
      icon={<KeyRound size={20} />}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>סגירה</Button>
          <CopyButton value={details} label="העתקת הפרטים" />
        </>
      }
    >
      <div className="invite-modal">
        <p className="invite-text">
          מסרו את פרטי הכניסה למשתמש. הסיסמה מוצגת פעם אחת בלבד ואינה נשמרת בטקסט גלוי במערכת.
        </p>
        <div className="invite-link-box">
          <div className="invite-link-label">שם משתמש</div>
          <input
            type="text"
            className="input invite-link-input"
            dir="ltr"
            readOnly
            value={info.username}
            onFocus={(e) => e.currentTarget.select()}
            aria-label="שם משתמש"
          />
          <div className="invite-link-actions">
            <CopyButton value={info.username} label="העתקה" />
          </div>
        </div>
        <div className="invite-link-box">
          <div className="invite-link-label">סיסמה</div>
          <input
            type="text"
            className="input invite-link-input"
            dir="ltr"
            readOnly
            value={info.password}
            onFocus={(e) => e.currentTarget.select()}
            aria-label="סיסמה"
          />
          <div className="invite-link-actions">
            <CopyButton value={info.password} label="העתקה" />
          </div>
        </div>
        <Notice tone="warning" icon={<ShieldCheck size={18} />}>
          אין לשתף את הסיסמה עם אחרים. אם היא נשכחת — אפשר לאפס סיסמה חדשה מכאן.
        </Notice>
      </div>
    </Modal>
  );
}

function UsersSkeleton() {
  return (
    <>
      <div className="users-summary" style={{ marginBottom: 18 }}>
        {[0, 1, 2, 3].map((i) => <SkeletonBlock key={i} height={70} className="sk-rounded-lg" />)}
      </div>
      {[0, 1, 2].map((i) => <SkeletonBlock key={i} height={170} className="sk-rounded-lg" />)}
    </>
  );
}

export default function UsersPage() {
  const { me } = useOutletContext<AdminOutletContext>();
  const toast = useToast();
  const [users, setUsers] = useState<AdminUserDto[] | null>(null);
  const [shuls, setShuls] = useState<AdminShulSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | Role>('all');
  const [formOpen, setFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AdminUserDto | null>(null);
  const [passwordInfo, setPasswordInfo] = useState<PasswordInfo | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminUserDto | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [resetTarget, setResetTarget] = useState<AdminUserDto | null>(null);
  const [resetting, setResetting] = useState(false);

  const selfId = me.user?.id ?? '';

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [usersRes, shulsRes] = await Promise.all([
        api<{ users: AdminUserDto[] }>('/api/admin/users'),
        api<{ shuls: AdminShulSummary[] }>('/api/admin/shuls'),
      ]);
      setUsers(usersRes.users);
      setShuls(shulsRes.shuls);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const openCreate = () => {
    setEditingUser(null);
    setFormOpen(true);
  };

  const openEdit = (u: AdminUserDto) => {
    setEditingUser(u);
    setFormOpen(true);
  };

  const handleSaved = (result: UserFormResult) => {
    setUsers(result.users);
    if (result.password) setPasswordInfo(result.password);
  };

  const confirmReset = async () => {
    if (!resetTarget) return;
    setResetting(true);
    try {
      const res = await api<{
        ok: true;
        username: string;
        generated_password: string;
        users: AdminUserDto[];
      }>(`/api/admin/users/${resetTarget.id}/password`, { method: 'POST', body: {} });
      setUsers(res.users);
      setPasswordInfo({
        username: res.username,
        password: res.generated_password,
        userName: resetTarget.name,
        reset: true,
      });
      toast.success('סיסמה חדשה הופקה');
      setResetTarget(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setResetting(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await api<{ ok: true; users: AdminUserDto[] }>(`/api/admin/users/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      setUsers(res.users);
      toast.success(`המשתמש ״${deleteTarget.name}״ נמחק`);
      setDeleteTarget(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const stats = useMemo(() => {
    const list = users ?? [];
    return {
      total: list.length,
      super: list.filter((u) => u.role === 'super_admin').length,
      manager: list.filter((u) => u.role === 'gabai_manager').length,
      regional: list.filter((u) => u.role === 'gabai_regional').length,
      inactive: list.filter((u) => !u.active).length,
    };
  }, [users]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (users ?? []).filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (q && !`${u.name} ${u.username} ${u.email} ${u.assignments.map((a) => a.shul_name).join(' ')}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [users, query, roleFilter]);

  return (
    <div className="admin-page">
      <PageHeader
        eyebrow={<><ShieldCheck size={14} /> ניהול מערכת</>}
        title="משתמשים והרשאות"
        subtitle="ניהול הגבאים ומנהלי המערכת: יצירת משתמשים עם סיסמה אקראית, קביעת תפקידים, שיוך בתי כנסת והרשאות ואיפוס סיסמאות."
        actions={
          <Button icon={<UserPlus size={18} />} onClick={openCreate}>
            משתמש חדש
          </Button>
        }
      />

      {loading && !users ? (
        <UsersSkeleton />
      ) : error && !users ? (
        <ErrorPanel message={error} onRetry={() => void load()} />
      ) : (
        <>
          <div className="users-summary">
            <div className="users-summary-card">
              <span className="users-summary-icon tone-brand"><Users size={19} /></span>
              <div>
                <div className="users-summary-value">{stats.total}</div>
                <div className="users-summary-label">משתמשים במערכת</div>
              </div>
            </div>
            <div className="users-summary-card">
              <span className="users-summary-icon tone-gold"><ShieldCheck size={19} /></span>
              <div>
                <div className="users-summary-value">{stats.super}</div>
                <div className="users-summary-label">מנהלי מערכת ראשיים</div>
              </div>
            </div>
            <div className="users-summary-card">
              <span className="users-summary-icon tone-info"><Users size={19} /></span>
              <div>
                <div className="users-summary-value">{stats.manager}</div>
                <div className="users-summary-label">גבאים מנהלים</div>
              </div>
            </div>
            <div className="users-summary-card">
              <span className="users-summary-icon tone-neutral"><Users size={19} /></span>
              <div>
                <div className="users-summary-value">{stats.regional}</div>
                <div className="users-summary-label">גבאים אזוריים</div>
              </div>
            </div>
            <div className="users-summary-card">
              <span className="users-summary-icon tone-warning"><Clock3 size={19} /></span>
              <div>
                <div className="users-summary-value">{stats.inactive}</div>
                <div className="users-summary-label">חשבונות מושבתים</div>
              </div>
            </div>
          </div>

          <div className="admin-toolbar">
            <div className="admin-search">
              <Search size={17} aria-hidden="true" />
              <input
                type="search"
                placeholder="חיפוש לפי שם, שם משתמש, מייל או בית כנסת…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="חיפוש משתמשים"
              />
              {query ? (
                <button type="button" onClick={() => setQuery('')} aria-label="ניקוי החיפוש">
                  <X size={15} />
                </button>
              ) : null}
            </div>
            <select
              className="select select-sm"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as 'all' | Role)}
              aria-label="סינון לפי תפקיד"
            >
              <option value="all">כל התפקידים</option>
              {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
            </select>
            <div className="admin-toolbar-count">
              {filtered.length === (users?.length ?? 0) ? `${users?.length ?? 0} משתמשים` : `${filtered.length} מתוך ${users?.length ?? 0}`}
            </div>
          </div>

          {!users || users.length === 0 ? (
            <div className="card card-flat">
              <EmptyState
                icon={<Users size={28} />}
                title="אין משתמשים להצגה"
                text="אפשר להזמין גבאים ואנשי מערכת ולהגדיר את ההרשאות שלהם."
                action={<Button icon={<UserPlus size={17} />} onClick={openCreate}>משתמש חדש</Button>}
              />
            </div>
          ) : filtered.length === 0 ? (
            <div className="card card-flat">
              <EmptyState
                compact
                icon={<Search size={24} />}
                title="לא נמצאו משתמשים"
                text="אפשר לשנות את החיפוש או את סינון התפקיד."
                action={
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setQuery('');
                      setRoleFilter('all');
                    }}
                  >
                    ניקוי הסינון
                  </Button>
                }
              />
            </div>
          ) : (
            <div className="users-list">
              {filtered.map((u) => {
                const isSelf = u.id === selfId;
                return (
                  <article key={u.id} className={cx('user-card', !u.active && 'is-inactive')}>
                    <div className="user-card-head">
                      <span className={cx('user-avatar', `role-${u.role}`)} aria-hidden="true">
                        {initials(u.name)}
                      </span>
                      <div className="user-identity">
                        <div className="user-name-row">
                          <h2 className="user-name">{u.name}</h2>
                          {isSelf ? <Badge tone="brand">אתה</Badge> : null}
                          <Badge tone={ROLE_TONE[u.role]} icon={u.role === 'super_admin' ? <ShieldCheck size={12} /> : undefined}>
                            {ROLE_LABELS[u.role]}
                          </Badge>
                          {u.active ? (
                            <Badge tone="success" dot>פעיל</Badge>
                          ) : (
                            <Badge tone="danger" dot>מושבת</Badge>
                          )}
                        </div>
                        <div className="user-email" dir="ltr">
                          <KeyRound size={14} />
                          {u.username || 'ללא שם משתמש'}
                        </div>
                        <div className="user-email" dir="ltr">
                          <Mail size={14} />
                          {u.email || 'ללא כתובת מייל'}
                        </div>
                      </div>
                      <div className="user-actions">
                        <Button
                          variant="secondary"
                          size="sm"
                          icon={<KeyRound size={15} />}
                          onClick={() => setResetTarget(u)}
                        >
                          איפוס סיסמה
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          icon={<Pencil size={15} />}
                          onClick={() => openEdit(u)}
                        >
                          עריכה
                        </Button>
                        {!isSelf ? (
                          <button
                            type="button"
                            className="icon-btn icon-btn-danger"
                            onClick={() => setDeleteTarget(u)}
                            title="מחיקת משתמש"
                            aria-label={`מחיקת ${u.name}`}
                          >
                            <Trash2 size={17} />
                          </button>
                        ) : null}
                      </div>
                    </div>

                    <div className="user-card-body">
                      {u.role === 'super_admin' ? (
                        <div className="user-scope-text">
                          <ShieldCheck size={15} />
                          שליטה מלאה בכל המערכת: ניהול משתמשים והרשאות, הגדרות מערכת, בתי כנסת, זמני תפילות ותוכן.
                        </div>
                      ) : u.role === 'gabai_manager' ? (
                        <div className="user-scope-text">
                          <ShieldCheck size={15} />
                          ניהול כל בתי הכנסת בעיר: פרטים, זמני תפילות ותמונות, והודעות ופרסומים. אינו מורשה לנהל משתמשים והגדרות מערכת.
                        </div>
                      ) : u.assignments.length === 0 ? (
                        <div className="user-assign-empty">
                          <Info size={15} />
                          לא שויכו לכתובת המשתמש בתי כנסת — אין לו גישה לעריכת תוכן.
                        </div>
                      ) : (
                        <div className="user-assigns">
                          <div className="user-assigns-label">בתי כנסת משויכים ({u.assignments.length}):</div>
                          <div className="user-assign-chips">
                            {u.assignments.map((a) => {
                              const perms = [
                                a.can_edit_details ? 'פרטים' : null,
                                a.can_edit_times ? 'זמנים' : null,
                                a.can_manage_announcements ? 'פרסומים' : null,
                              ].filter(Boolean) as string[];
                              return (
                                <span key={a.shul_id} className="user-assign-chip">
                                  <span className="user-assign-shul">{a.shul_name}</span>
                                  <span className="user-assign-perms">{perms.length > 0 ? perms.join(' · ') : 'ללא הרשאות'}</span>
                                </span>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="user-card-foot">
                      <span>נוצר {formatDateOnly(u.created_at)}</span>
                      <span className="dot-sep" aria-hidden="true" />
                      <span>
                        {u.last_login_at ? `התחברות אחרונה: ${timeAgo(u.last_login_at)}` : 'טרם התחבר'}
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      <div className="tab-foot-note">
        <Info size={15} />
        <span>
          רק מנהל המערכת הראשי יכול ליצור משתמשים, לשנות תפקידים, לשייך גבאים אזוריים לבתי כנסת ולהפעיל או להשבית חשבונות.
          כל משתמש חדש מקבל סיסמה אקראית חד־פעמית, והסיסמאות נשמרות מוצפנות בלבד.
        </span>
      </div>

      <UserFormModal
        open={formOpen}
        user={editingUser}
        shuls={shuls}
        selfId={selfId}
        onClose={() => setFormOpen(false)}
        onSaved={handleSaved}
      />

      <PasswordModal info={passwordInfo} onClose={() => setPasswordInfo(null)} />

      <ConfirmDialog
        open={!!resetTarget}
        title="איפוס סיסמה"
        message={
          <>
            להפיק סיסמה חדשה עבור <strong>״{resetTarget?.name}״</strong> ({resetTarget?.username || 'ללא שם משתמש'})?
            <br />
            הסיסמה הקודמת תפסיק לעבוד וכל ההתחברויות הפעילות שלו ינותקו מיד. הסיסמה החדשה תוצג פעם אחת בלבד.
          </>
        }
        confirmLabel="איפוס סיסמה"
        loading={resetting}
        onConfirm={() => void confirmReset()}
        onCancel={() => (!resetting ? setResetTarget(null) : undefined)}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        title="מחיקת משתמש"
        message={
          <>
            למחוק לצמיתות את המשתמש <strong>״{deleteTarget?.name}״</strong> ({deleteTarget?.username || deleteTarget?.email || 'ללא שם משתמש'})?
            <br />
            המשתמש לא יוכל להתחבר יותר, וכל הסשנים הפעילים שלו ינותקו. פעולה זו אינה ניתנת לביטול.
          </>
        }
        confirmLabel="מחיקת המשתמש"
        loading={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => (!deleting ? setDeleteTarget(null) : undefined)}
      />
    </div>
  );
}
