import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useOutletContext, useSearchParams } from 'react-router-dom';
import {
  Check,
  Info,
  Megaphone,
  Pencil,
  Pin,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {
  ANNOUNCEMENT_STATUS_LABELS,
  ANNOUNCEMENT_TYPE_ORDER,
  APPROVAL_LABELS,
  ROLE_LABELS,
  type AnnouncementType,
} from '../../shared/constants';
import type { AdminShulSummary, AnnouncementDto, PublicationPolicy } from '../../shared/types';
import { api, errorMessage } from '../lib/api';
import { cx, formatDateOnly, formatDateTime } from '../lib/format';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorPanel,
  Field,
  Modal,
  Notice,
  PageHeader,
  SkeletonBlock,
  useToast,
} from '../components/ui';
import { AnnouncementTypeBadge } from '../components/AnnouncementViews';
import type { AdminOutletContext } from './AdminLayout';

type StatusFilter = 'all' | 'pending' | 'published' | 'scheduled' | 'expired' | 'rejected';

const STATUS_TONE: Record<string, 'success' | 'warning' | 'info' | 'danger' | 'muted'> = {
  published: 'success',
  pending: 'warning',
  scheduled: 'info',
  expired: 'muted',
  rejected: 'danger',
};

const STATUS_TABS: Array<{ key: StatusFilter; label: string }> = [
  { key: 'all', label: 'הכל' },
  { key: 'pending', label: 'ממתין לאישור' },
  { key: 'published', label: 'פרסום פעיל' },
  { key: 'scheduled', label: 'מתוזמן' },
  { key: 'expired', label: 'פג תוקף' },
  { key: 'rejected', label: 'נדחה' },
];

export default function AnnouncementsPage() {
  const { me } = useOutletContext<AdminOutletContext>();
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();
  const shulIdFilter = searchParams.get('shul_id') ?? '';
  const [items, setItems] = useState<AnnouncementDto[] | null>(null);
  const [shuls, setShuls] = useState<AdminShulSummary[]>([]);
  const [policy, setPolicy] = useState<PublicationPolicy | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<StatusFilter>('all');
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AnnouncementDto | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [rejectTarget, setRejectTarget] = useState<AnnouncementDto | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [rejectBusy, setRejectBusy] = useState(false);

  const role = me.user?.role ?? 'gabai_regional';
  const isSuper = role === 'super_admin';

  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const qs = shulIdFilter ? `?shul_id=${encodeURIComponent(shulIdFilter)}` : '';
      const [listRes, shulsRes] = await Promise.all([
        api<{ announcements: AnnouncementDto[]; policy: PublicationPolicy }>(`/api/admin/announcements${qs}`),
        api<{ shuls: AdminShulSummary[] }>('/api/admin/shuls'),
      ]);
      setItems(listRes.announcements);
      setPolicy(listRes.policy);
      setShuls(shulsRes.shuls);
      setError(null);
    } catch (err) {
      if (!silent) setError(errorMessage(err));
    } finally {
      if (!silent) setLoading(false);
    }
  }, [shulIdFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setStatus('all');
    setQuery('');
  }, [shulIdFilter]);

  const canCreateCity = role === 'super_admin' || role === 'gabai_manager';
  const allowedShuls = useMemo(
    () =>
      role === 'gabai_regional'
        ? shuls.filter((s) => s.permissions.can_manage_announcements)
        : shuls,
    [shuls, role],
  );
  const canCreate = canCreateCity || allowedShuls.length > 0;

  const newHref = shulIdFilter
    ? `/admin/announcements/new?scope=shul&shul_id=${encodeURIComponent(shulIdFilter)}`
    : '/admin/announcements/new';

  const counts = useMemo(() => {
    const base: Record<StatusFilter, number> = {
      all: items?.length ?? 0,
      pending: 0,
      published: 0,
      scheduled: 0,
      expired: 0,
      rejected: 0,
    };
    for (const a of items ?? []) base[a.effective_status] += 1;
    return base;
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (items ?? []).filter((a) => {
      if (status !== 'all' && a.effective_status !== status) return false;
      if (q && !`${a.title} ${a.excerpt} ${a.author_name} ${a.shul_name ?? ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, status, query]);

  const filterShul = shulIdFilter ? shuls.find((s) => s.id === shulIdFilter) : null;

  const clearShulFilter = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('shul_id');
    setSearchParams(next, { replace: true });
  };

  const approve = async (a: AnnouncementDto) => {
    setBusyId(a.id);
    try {
      await api(`/api/admin/announcements/${a.id}/approve`, { method: 'POST', body: {} });
      toast.success(`ההודעה ״${a.title}״ אושרה ופורסמה`);
      await load(true);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const openReject = (a: AnnouncementDto) => {
    setRejectTarget(a);
    setRejectReason('');
    setRejectError(null);
  };

  const submitReject = async () => {
    if (!rejectTarget) return;
    if (rejectReason.trim().length < 3) {
      setRejectError('יש להזין סיבת דחייה (לפחות 3 תווים)');
      return;
    }
    setRejectBusy(true);
    setRejectError(null);
    try {
      await api(`/api/admin/announcements/${rejectTarget.id}/reject`, {
        method: 'POST',
        body: { reason: rejectReason.trim() },
      });
      toast.success('ההודעה נדחתה והסיבה נשמרה');
      setRejectTarget(null);
      await load(true);
    } catch (err) {
      setRejectError(errorMessage(err));
    } finally {
      setRejectBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/api/admin/announcements/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success(`ההודעה ״${deleteTarget.title}״ נמחקה`);
      setDeleteTarget(null);
      await load(true);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const rolePolicy = policy && role !== 'super_admin' ? policy[role] : null;

  return (
    <div className="admin-page">
      <PageHeader
        eyebrow={<><Megaphone size={14} /> ניהול תוכן</>}
        title="הודעות ופרסומים"
        subtitle="ניהול ההודעות שמוצגות בעמוד הבית ובעמודי בתי הכנסת. פרסום יכול להתפרסם מיד או לעבור אישור מנהל ראשי — לפי מדיניות הפרסום."
        actions={
          <>
            {isSuper ? (
              <Link to="/admin/settings?tab=publication" className="btn btn-secondary">
                <Settings size={17} />
                <span className="btn-label">מדיניות פרסום</span>
              </Link>
            ) : null}
            {canCreate ? (
              <Link to={newHref} className="btn btn-primary">
                <Plus size={18} />
                <span className="btn-label">פרסום חדש</span>
              </Link>
            ) : null}
          </>
        }
      />

      {filterShul ? (
        <div className="filter-context">
          <div>
            <span className="filter-context-label">מציג הודעות של בית הכנסת:</span>
            <strong>{filterShul.name}</strong>
          </div>
          <button type="button" className="link-btn" onClick={clearShulFilter}>
            <X size={14} />
            הצג את כל ההודעות
          </button>
        </div>
      ) : null}

      {rolePolicy ? (
        <div className="policy-strip">
          <span className="policy-strip-title">
            <ShieldCheck size={15} />
            מדיניות הפרסום עבור {ROLE_LABELS[role]}:
          </span>
          <div className="policy-strip-chips">
            {ANNOUNCEMENT_TYPE_ORDER.map((type: AnnouncementType) => {
              const mode = rolePolicy[type];
              return (
                <span key={type} className={cx('policy-chip', mode === 'immediate' ? 'is-immediate' : 'is-approval')}>
                  {ANNOUNCEMENT_LABEL_SHORT[type]} — {APPROVAL_LABELS[mode]}
                </span>
              );
            })}
          </div>
        </div>
      ) : policy ? (
        <div className="policy-strip">
          <span className="policy-strip-title">
            <ShieldCheck size={15} />
            כמנהל המערכת הראשי, הפרסומים שלך מתפרסמים מיד ללא צורך באישור.
          </span>
        </div>
      ) : null}

      {!canCreate && !loading ? (
        <Notice tone="info" icon={<Info size={18} />}>
          אין לך הרשאת פרסום בבתי כנסת כלשהם. אפשר לעיין בהודעות הקיימות בלבד.
        </Notice>
      ) : null}

      <div className="announce-admin-toolbar">
        <div className="status-tabs" role="tablist" aria-label="סינון לפי סטטוס">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={status === tab.key}
              className={cx('status-tab', status === tab.key && 'is-active')}
              onClick={() => setStatus(tab.key)}
            >
              {tab.label}
              <span className="status-tab-count">{counts[tab.key]}</span>
            </button>
          ))}
        </div>
        <div className="admin-search admin-search-sm">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            placeholder="חיפוש הודעה לפי כותרת או מחבר…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="חיפוש הודעות"
          />
          {query ? (
            <button type="button" onClick={() => setQuery('')} aria-label="ניקוי החיפוש">
              <X size={14} />
            </button>
          ) : null}
        </div>
      </div>

      {loading && !items ? (
        <div className="announce-admin-list">
          {[0, 1, 2].map((i) => <SkeletonBlock key={i} height={150} className="sk-rounded-lg" />)}
        </div>
      ) : error && !items ? (
        <ErrorPanel message={error} onRetry={() => void load()} />
      ) : filtered.length === 0 ? (
        <div className="card card-flat">
          <EmptyState
            icon={<Megaphone size={27} />}
            title={items && items.length === 0 ? 'אין עדיין הודעות' : 'אין הודעות בסינון הזה'}
            text={
              items && items.length === 0
                ? 'אפשר לפרסם הודעה ראשונה לכל תושבי העיר או לבית כנסת מסוים.'
                : 'אפשר לשנות את הסינון או לחפש לפי מילה אחרת.'
            }
            action={
              items && items.length === 0 && canCreate ? (
                <Link to={newHref} className="btn btn-primary">
                  <Plus size={17} />
                  <span className="btn-label">פרסום חדשה</span>
                </Link>
              ) : items && items.length > 0 ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setStatus('all');
                    setQuery('');
                  }}
                >
                  ניקוי הסינון
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="announce-admin-list">
          {filtered.map((a) => {
            const isPending = a.effective_status === 'pending';
            return (
              <article key={a.id} className={cx('admin-announce-card', isPending && 'is-pending', a.effective_status === 'rejected' && 'is-rejected')}>
                <div className="admin-announce-main">
                  <div className="admin-announce-badges">
                    <AnnouncementTypeBadge type={a.type} />
                    <Badge tone={STATUS_TONE[a.effective_status] ?? 'neutral'} dot>
                      {ANNOUNCEMENT_STATUS_LABELS[a.effective_status] ?? a.effective_status}
                    </Badge>
                    {a.pinned ? (
                      <span className="announce-pin"><Pin size={12} /> מוצמד</span>
                    ) : null}
                    <span className="admin-announce-scope">
                      {a.scope === 'city' ? 'כל העיר' : a.shul_name || 'בית כנסת'}
                    </span>
                  </div>
                  <h2 className="admin-announce-title">
                    <Link to={`/admin/announcements/${a.id}`}>{a.title}</Link>
                  </h2>
                  {a.excerpt ? <p className="admin-announce-excerpt">{a.excerpt}</p> : null}
                  {a.effective_status === 'rejected' && a.rejection_reason ? (
                    <div className="admin-announce-reject">
                      <Info size={14} />
                      <span><strong>סיבת הדחייה:</strong> {a.rejection_reason}</span>
                    </div>
                  ) : null}
                  <div className="admin-announce-meta">
                    <span>מאת {a.author_name}{a.author_role ? ` · ${ROLE_LABELS[a.author_role]}` : ''}</span>
                    <span className="dot-sep" aria-hidden="true" />
                    <span>עודכן {formatDateTime(a.updated_at, true)}</span>
                    <span className="dot-sep" aria-hidden="true" />
                    <span>פרסום: {formatDateTime(a.publish_at, true)}</span>
                    {a.expires_at ? (
                      <>
                        <span className="dot-sep" aria-hidden="true" />
                        <span>בתוקף עד {formatDateOnly(a.expires_at)}</span>
                      </>
                    ) : null}
                  </div>
                </div>

                <div className="admin-announce-actions">
                  {a.can_edit ? (
                    <Link to={`/admin/announcements/${a.id}`} className="btn btn-secondary btn-sm">
                      <Pencil size={14} />
                      <span className="btn-label">עריכה</span>
                    </Link>
                  ) : null}
                  {isSuper && a.can_approve && isPending ? (
                    <>
                      <Button
                        size="sm"
                        variant="primary"
                        icon={<Check size={15} />}
                        loading={busyId === a.id}
                        onClick={() => void approve(a)}
                      >
                        אישור
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={<X size={15} />}
                        onClick={() => openReject(a)}
                        disabled={busyId === a.id}
                      >
                        דחייה
                      </Button>
                    </>
                  ) : null}
                  {a.can_delete ? (
                    <button
                      type="button"
                      className="icon-btn icon-btn-danger"
                      onClick={() => setDeleteTarget(a)}
                      title="מחיקת הודעה"
                      aria-label={`מחיקת ${a.title}`}
                    >
                      <Trash2 size={16} />
                    </button>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <div className="tab-foot-note">
        <Info size={15} />
        <span>
          הודעה שדורשת אישור אינה מוצגת לציבור עד שמנהל המערכת הראשי יאשר אותה. אפשר לתזמן פרסום
          עתידי וההודעה תופיע אוטומטית במועד, עד לתאריך התפוגה.
        </span>
      </div>

      <Modal
        open={!!rejectTarget}
        onClose={() => (!rejectBusy ? setRejectTarget(null) : undefined)}
        title="דחיית פרסום"
        subtitle={rejectTarget ? `״${rejectTarget.title}״` : undefined}
        icon={<X size={20} />}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRejectTarget(null)} disabled={rejectBusy}>ביטול</Button>
            <Button variant="danger" onClick={() => void submitReject()} loading={rejectBusy}>
              דחייה ושמירת סיבה
            </Button>
          </>
        }
      >
        <Field label="סיבת הדחייה" error={rejectError} hint="הסיבה תוצג לכותב ההודעה בלוח הניהול." required>
          <textarea
            className="textarea"
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="לדוגמה: יש להוסיף מקור או לדייק את מועד הפרסום"
            maxLength={300}
            data-autofocus
          />
        </Field>
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        title="מחיקת הודעה"
        message={
          <>
            למחוק את ההודעה <strong>״{deleteTarget?.title}״</strong>?
            <br />
            ההודעה תוסר מהאתר הציבורי לצמיתות. אפשר יהיה לשחזר אותה רק על ידי יצירה מחדש.
          </>
        }
        confirmLabel="מחיקת ההודעה"
        loading={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => (!deleting ? setDeleteTarget(null) : undefined)}
      />
    </div>
  );
}

const ANNOUNCEMENT_LABEL_SHORT: Record<AnnouncementType, string> = {
  general: 'הודעה כללית',
  prayer_change: 'שינוי זמנים',
  event: 'אירוע',
  holiday: 'חגים',
  urgent: 'דחופה',
};
