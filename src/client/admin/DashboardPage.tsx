import { useCallback, useEffect, useState } from 'react';
import { Link, useOutletContext } from 'react-router-dom';
import {
  ArrowLeft,
  CalendarDays,
  Check,
  Clock3,
  Info,
  Landmark,
  Megaphone,
  MoonStar,
  Plus,
  Settings,
  ShieldCheck,
  Sparkles,
  Sunrise,
  Sunset,
  Users,
  X,
} from 'lucide-react';
import type { AdminOverview, AnnouncementDto } from '../../shared/types';
import type { Tefillah } from '../../shared/constants';
import { api, errorMessage } from '../lib/api';
import {
  TEFILLAH_META,
  cx,
  formatDateTime,
  timeAgo,
} from '../lib/format';
import {
  Badge,
  Button,
  EmptyState,
  ErrorPanel,
  Field,
  Modal,
  PageHeader,
  SkeletonBlock,
  useToast,
} from '../components/ui';
import { AnnouncementTypeBadge } from '../components/AnnouncementViews';
import type { AdminOutletContext } from './AdminLayout';

function TefillahGlyph({ tefillah }: { tefillah: Tefillah }) {
  if (tefillah === 'shacharit') return <Sunrise size={17} />;
  if (tefillah === 'mincha') return <Sunset size={17} />;
  return <MoonStar size={17} />;
}

function DashboardSkeleton() {
  return (
    <div className="admin-page">
      <SkeletonBlock height={58} className="sk-w40" />
      <div className="stat-grid" style={{ marginTop: 24 }}>
        {[0, 1, 2, 3].map((i) => (
          <SkeletonBlock key={i} height={118} className="sk-rounded-lg" />
        ))}
      </div>
      <div className="dash-grid" style={{ marginTop: 22 }}>
        <SkeletonBlock height={360} className="sk-rounded-lg" />
        <SkeletonBlock height={300} className="sk-rounded-lg" />
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const { me } = useOutletContext<AdminOutletContext>();
  const toast = useToast();
  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<AnnouncementDto | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState<string | null>(null);
  const [rejectBusy, setRejectBusy] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const res = await api<AdminOverview>('/api/admin/overview');
      setData(res);
      setError(null);
    } catch (err) {
      if (!silent) setError(errorMessage(err));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const isSuper = me.user?.role === 'super_admin';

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

  if (loading && !data) {
    return <DashboardSkeleton />;
  }

  if (error && !data) {
    return (
      <div className="admin-page">
        <ErrorPanel message={error} onRetry={() => void load()} />
      </div>
    );
  }

  if (!data) return null;

  const { stats, upcoming_today, pending_announcements, recent_activity, assistant } = data;
  const pendingCount = stats.pending_approvals;
  const greeting = me.user?.name ? `שלום, ${me.user.name}` : 'לוח הבקרה';

  const statCards = [
    {
      key: 'shuls',
      icon: <Landmark size={21} />,
      label: 'בתי כנסת בניהול',
      value: stats.shuls,
      hint: 'פעילים בטווח ההרשאה שלך',
      tone: 'brand',
      to: '/admin/shuls',
    },
    {
      key: 'prayers',
      icon: <Clock3 size={21} />,
      label: 'תפילות שנותרו היום',
      value: stats.prayers_today_remaining,
      hint: 'מתוך לוח הזמנים של היום',
      tone: 'gold',
      to: '/admin/shuls',
    },
    {
      key: 'announcements',
      icon: <Megaphone size={21} />,
      label: 'פרסומים פעילים',
      value: stats.active_announcements,
      hint: 'מוצגים כרגע לציבור',
      tone: 'success',
      to: '/admin/announcements',
    },
    {
      key: 'pending',
      icon: <Clock3 size={21} />,
      label: 'ממתינים לאישור',
      value: pendingCount,
      hint: pendingCount > 0 ? 'ממתינים לטיפול מנהל המערכת' : 'אין פרסומים ממתינים',
      tone: pendingCount > 0 ? 'warning' : 'muted',
      to: '/admin/announcements',
    },
  ];

  return (
    <div className="admin-page">
      <PageHeader
        eyebrow={<><CalendarDays size={14} /> לוח בקרה</>}
        title={greeting}
        subtitle={`סקירה מהירה של ${stats.shuls} בתי כנסת, ${stats.minyanim} מניינים וכל מה שקורה היום.`}
        actions={
          <>
            {isSuper ? (
              <Link to="/admin/settings" className="btn btn-secondary">
                <Settings size={17} />
                <span className="btn-label">הגדרות מערכת</span>
              </Link>
            ) : null}
            <Link to="/admin/announcements/new" className="btn btn-primary">
              <Plus size={18} />
              <span className="btn-label">פרסום חדש</span>
            </Link>
          </>
        }
      />

      <div className="stat-grid">
        {statCards.map((card) => (
          <Link key={card.key} to={card.to} className={cx('stat-card', `stat-tone-${card.tone}`)}>
            <span className="stat-icon" aria-hidden="true">{card.icon}</span>
            <span className="stat-body">
              <span className="stat-label">{card.label}</span>
              <span className="stat-value">{card.value}</span>
              <span className="stat-hint">{card.hint}</span>
            </span>
            <ArrowLeft size={16} className="stat-arrow" aria-hidden="true" />
          </Link>
        ))}
        {stats.users !== null ? (
          <Link to="/admin/users" className="stat-card stat-tone-info">
            <span className="stat-icon" aria-hidden="true"><Users size={21} /></span>
            <span className="stat-body">
              <span className="stat-label">משתמשים במערכת</span>
              <span className="stat-value">{stats.users}</span>
              <span className="stat-hint">מנהלים וגבאים</span>
            </span>
            <ArrowLeft size={16} className="stat-arrow" aria-hidden="true" />
          </Link>
        ) : null}
      </div>

      <div className="dash-grid">
        <div className="dash-col-main">
          <section className="card">
            <div className="card-head">
              <div>
                <span className="section-eyebrow">היום</span>
                <h2 className="card-title">התפילות הבאות</h2>
              </div>
              <Link to="/admin/shuls" className="card-head-link">
                כל בתי הכנסת <ArrowLeft size={15} />
              </Link>
            </div>
            {upcoming_today.length === 0 ? (
              <EmptyState
                compact
                icon={<MoonStar size={24} />}
                title="אין תפילות נוספות היום"
                text="לפי לוח הזמנים הנוכחי, כל המניינים של היום כבר הסתיימו."
              />
            ) : (
              <ul className="dash-prayer-list">
                {upcoming_today.map((occ) => {
                  const meta = TEFILLAH_META[occ.tefillah];
                  return (
                    <li key={occ.key} className={cx('dash-prayer-item', `tone-${meta.tone}`)}>
                      <span className="dash-prayer-time" dir="ltr">{occ.time_label}</span>
                      <span className="dash-prayer-icon" aria-hidden="true"><TefillahGlyph tefillah={occ.tefillah} /></span>
                      <span className="dash-prayer-main">
                        <span className="dash-prayer-title">
                          {meta.label} · {occ.minyan_label}
                          {occ.is_override ? <span className="prayer-tag prayer-tag-override">חד־פעמי</span> : null}
                        </span>
                        <span className="dash-prayer-sub">
                          {occ.shul_name} · {occ.neighborhood}
                        </span>
                      </span>
                      <span className="dash-prayer-rel">{occ.relative}</span>
                      <Link to={`/admin/shuls/${occ.shul_id}`} className="icon-link" aria-label={`ניהול ${occ.shul_name}`}>
                        <ArrowLeft size={17} />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="card">
            <div className="card-head">
              <div>
                <span className="section-eyebrow">ניהול תוכן</span>
                <h2 className="card-title">פרסומים הממתינים לאישור</h2>
              </div>
              <Link to="/admin/announcements" className="card-head-link">
                כל הפרסומים <ArrowLeft size={15} />
              </Link>
            </div>

            {pending_announcements.length === 0 ? (
              <EmptyState
                compact
                icon={<ShieldCheck size={24} />}
                title="אין פרסומים הממתינים לאישור"
                text="כל ההודעות בטווח ההרשאה שלך מטופלות."
              />
            ) : (
              <>
                {!isSuper ? (
                  <div className="dash-info-line">
                    <Info size={15} />
                    רק מנהל המערכת הראשי מאשר או דוחה פרסומים הממתינים לאישור.
                  </div>
                ) : null}
                <ul className="pending-list">
                  {pending_announcements.map((a) => (
                    <li key={a.id} className="pending-item">
                      <div className="pending-item-main">
                        <div className="pending-item-top">
                          <AnnouncementTypeBadge type={a.type} />
                          <span className="pending-scope">
                            {a.scope === 'city' ? 'כל העיר' : a.shul_name || 'בית כנסת'}
                          </span>
                        </div>
                        <div className="pending-title">{a.title}</div>
                        <div className="pending-meta">
                          מאת {a.author_name} · עודכן {timeAgo(a.updated_at)}
                        </div>
                      </div>
                      <div className="pending-actions">
                        <Link to={`/admin/announcements/${a.id}`} className="btn btn-ghost btn-sm">
                          <span className="btn-label">צפייה</span>
                        </Link>
                        {isSuper ? (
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
                        ) : (
                          <Badge tone="warning">ממתין לאישור</Badge>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
        </div>

        <div className="dash-col-side">
          {isSuper ? (
            <section className="card assistant-status-card">
              <div className="assistant-status-head">
                <span className="assistant-status-icon" aria-hidden="true"><Sparkles size={19} /></span>
                <div>
                  <div className="card-title card-title-sm">העוזר החכם</div>
                  <div className="assistant-status-model">{assistant.model}</div>
                </div>
                <Badge
                  tone={!assistant.enabled ? 'muted' : assistant.configured ? 'success' : 'warning'}
                  dot
                >
                  {!assistant.enabled ? 'מושבת' : assistant.configured ? 'פעיל' : 'ללא מפתח API'}
                </Badge>
              </div>
              <div className="assistant-status-stats">
                <div className="mini-metric">
                  <span className="mini-metric-value">{stats.ai_today}</span>
                  <span className="mini-metric-label">שאלות היום</span>
                </div>
                <div className="mini-metric">
                  <span className="mini-metric-value">{stats.ai_month}</span>
                  <span className="mini-metric-label">שאלות החודש</span>
                </div>
                <div className="mini-metric">
                  <span className="mini-metric-value">{assistant.active_keys}/{assistant.keys}</span>
                  <span className="mini-metric-label">מפתחות פעילים</span>
                </div>
              </div>
              {!assistant.configured ? (
                <div className="dash-info-line dash-info-line-warn">
                  <Info size={15} />
                  {assistant.keys === 0
                    ? 'לא הוגדר מפתח AI. העוזר עונה במצב ישיר מנתוני האתר.'
                    : 'כל המפתחות מושבתים. העוזר עונה במצב ישיר מנתוני האתר.'}
                </div>
              ) : null}
              <Link to="/admin/settings" className="btn btn-soft btn-block">
                <Settings size={16} />
                <span className="btn-label">ניהול העוזר והגדרות</span>
              </Link>
            </section>
          ) : null}

          <section className="card quick-card">
            <h2 className="card-title card-title-sm">קיצורי דרך</h2>
            <div className="quick-links">
              <Link to="/admin/announcements/new" className="quick-link">
                <span className="quick-link-icon tone-brand"><Megaphone size={17} /></span>
                <span>
                  <span className="quick-link-title">פרסום הודעה חדשה</span>
                  <span className="quick-link-sub">הודעה לכל העיר או לבית כנסת</span>
                </span>
                <ArrowLeft size={16} />
              </Link>
              <Link to="/admin/shuls" className="quick-link">
                <span className="quick-link-icon tone-gold"><Landmark size={17} /></span>
                <span>
                  <span className="quick-link-title">עדכון זמני תפילות</span>
                  <span className="quick-link-sub">מניינים, כללים כלליים וחריגים</span>
                </span>
                <ArrowLeft size={16} />
              </Link>
              {isSuper ? (
                <Link to="/admin/users" className="quick-link">
                  <span className="quick-link-icon tone-info"><Users size={17} /></span>
                  <span>
                    <span className="quick-link-title">ניהול משתמשים והרשאות</span>
                    <span className="quick-link-sub">גבאים, שיוכים והזמנות</span>
                  </span>
                  <ArrowLeft size={16} />
                </Link>
              ) : null}
            </div>
          </section>

          <section className="card activity-card">
            <h2 className="card-title card-title-sm">פעילות אחרונה</h2>
            {recent_activity.length === 0 ? (
              <p className="muted-text">אין פעילות להצגה עדיין.</p>
            ) : (
              <ul className="activity-list">
                {recent_activity.map((item) => (
                  <li key={item.id} className="activity-item">
                    <span className="activity-dot" aria-hidden="true" />
                    <div className="activity-body">
                      <div className="activity-summary">{item.summary}</div>
                      <div className="activity-meta">
                        <span>{item.user_name}</span>
                        <span className="dot-sep" aria-hidden="true" />
                        <span title={formatDateTime(item.created_at)}>{timeAgo(item.created_at)}</span>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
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
            <Button variant="ghost" onClick={() => setRejectTarget(null)} disabled={rejectBusy}>
              ביטול
            </Button>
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
    </div>
  );
}
