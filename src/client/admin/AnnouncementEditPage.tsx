import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  CalendarDays,
  Clock3,
  Info,
  Megaphone,
  Pin,
  Save,
  ShieldCheck,
} from 'lucide-react';
import {
  ANNOUNCEMENT_TYPE_LABELS,
  ANNOUNCEMENT_TYPE_ORDER,
  APPROVAL_LABELS,
  ROLE_LABELS,
  type AnnouncementType,
} from '../../shared/constants';
import type { AdminShulSummary, AnnouncementDto, PublicationPolicy } from '../../shared/types';
import { api, errorFields, errorMessage, RequestError } from '../lib/api';
import {
  fromIsraelInput,
  toIsraelInput,
  formatDateTime,
} from '../lib/format';
import {
  Badge,
  Button,
  ErrorPanel,
  Field,
  Notice,
  PageHeader,
  SkeletonBlock,
  Switch,
  useToast,
} from '../components/ui';
import { RichTextEditor } from '../components/RichTextEditor';
import type { AdminOutletContext } from './AdminLayout';

function hasMeaningfulHtml(html: string): boolean {
  const holder = document.createElement('div');
  holder.innerHTML = html;
  const text = (holder.textContent ?? '').replace(/\u00a0/g, ' ').trim();
  return text.length > 0 || Boolean(holder.querySelector('img'));
}

export default function AnnouncementEditPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = !id || id === 'new';
  const { me } = useOutletContext<AdminOutletContext>();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const formId = useId();

  const role = me.user?.role ?? 'gabai_regional';
  const canUseCityScope = role !== 'gabai_regional';

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [notFound, setNotFound] = useState(false);

  const [announcement, setAnnouncement] = useState<AnnouncementDto | null>(null);
  const [policy, setPolicy] = useState<PublicationPolicy | null>(null);
  const [shuls, setShuls] = useState<AdminShulSummary[]>([]);

  const [title, setTitle] = useState('');
  const [scope, setScope] = useState<'city' | 'shul'>(canUseCityScope ? 'city' : 'shul');
  const [shulId, setShulId] = useState('');
  const [type, setType] = useState<AnnouncementType>('general');
  const [pinned, setPinned] = useState(false);
  const [publishAt, setPublishAt] = useState(() => toIsraelInput(new Date().toISOString()));
  const [neverExpires, setNeverExpires] = useState(true);
  const [expiresAt, setExpiresAt] = useState('');
  const [initialHtml, setInitialHtml] = useState('');
  const bodyHtmlRef = useRef('');

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [bodyError, setBodyError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    setForbidden(false);
    setNotFound(false);
    try {
      if (!isNew) {
        const res = await api<{ announcement: AnnouncementDto; policy: PublicationPolicy }>(
          `/api/admin/announcements/${encodeURIComponent(id!)}`,
        );
        const a = res.announcement;
        if (!a.can_edit) {
          setForbidden(true);
          return;
        }
        setAnnouncement(a);
        setPolicy(res.policy);
        setTitle(a.title);
        setScope(a.scope);
        setShulId(a.shul_id ?? '');
        setType(a.type);
        setPinned(a.pinned);
        setPublishAt(toIsraelInput(a.publish_at));
        setNeverExpires(!a.expires_at);
        setExpiresAt(a.expires_at ? toIsraelInput(a.expires_at) : '');
        setInitialHtml(a.body_html);
        bodyHtmlRef.current = a.body_html;
        const shulsRes = await api<{ shuls: AdminShulSummary[] }>('/api/admin/shuls');
        setShuls(shulsRes.shuls);
      } else {
        const [shulsRes, listRes] = await Promise.all([
          api<{ shuls: AdminShulSummary[] }>('/api/admin/shuls'),
          api<{ policy: PublicationPolicy }>('/api/admin/announcements'),
        ]);
        const list = shulsRes.shuls;
        setShuls(list);
        setPolicy(listRes.policy);
        const allowed =
          role === 'gabai_regional' ? list.filter((s) => s.permissions.can_manage_announcements) : list;
        const wantedScope = searchParams.get('scope') === 'shul' || role === 'gabai_regional' ? 'shul' : 'city';
        setScope(wantedScope);
        if (wantedScope === 'shul') {
          const wantedShul = searchParams.get('shul_id') ?? '';
          const chosen = allowed.find((s) => s.id === wantedShul)?.id
            ?? (allowed.length === 1 ? allowed[0].id : '');
          setShulId(chosen);
        }
        const typeParam = searchParams.get('type');
        if (typeParam && (ANNOUNCEMENT_TYPE_ORDER as string[]).includes(typeParam)) {
          setType(typeParam as AnnouncementType);
        }
      }
    } catch (err) {
      if (err instanceof RequestError && err.status === 403) setForbidden(true);
      else if (err instanceof RequestError && err.status === 404) setNotFound(true);
      else setLoadError(errorMessage(err));
    } finally {
      setLoading(false);
    }
    // Initial load only; query params are read once for prefilling a new announcement.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, isNew]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const allowedShuls = role === 'gabai_regional'
    ? shuls.filter((s) => s.permissions.can_manage_announcements)
    : shuls;

  const effectiveScope: 'city' | 'shul' = canUseCityScope ? scope : 'shul';
  const requiresApproval =
    policy && role !== 'super_admin'
      ? policy[role][type] === 'approval'
      : policy
        ? false
        : null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    const cleanTitle = title.trim().replace(/\s+/g, ' ');
    if (cleanTitle.length < 3) local.title = 'הכותרת קצרה מדי (לפחות 3 תווים)';
    if (cleanTitle.length > 140) local.title = 'הכותרת ארוכה מדי (עד 140 תווים)';
    if (!hasMeaningfulHtml(bodyHtmlRef.current)) {
      setBodyError('יש להזין תוכן להודעה');
      local.body_html = 'יש להזין תוכן להודעה';
    } else {
      setBodyError(null);
    }
    if (effectiveScope === 'shul' && !shulId) {
      local.shul_id = 'יש לבחור בית כנסת עבור ההודעה';
    }
    const publishIso = fromIsraelInput(publishAt);
    if (!publishAt || !publishIso) {
      local.publish_at = 'יש לבחור מועד פרסום';
    }
    let expiresIso: string | null = null;
    if (!neverExpires) {
      if (!expiresAt) {
        local.expires_at = 'יש לבחור מועד תפוגה, או לבחור ״ללא תפוגה״';
      } else {
        expiresIso = fromIsraelInput(expiresAt);
        if (!expiresIso) local.expires_at = 'מועד התפוגה אינו תקין';
        else if (publishIso && Date.parse(expiresIso) <= Date.parse(publishIso)) {
          local.expires_at = 'מועד התפוגה חייב להיות אחרי מועד הפרסום';
        }
      }
    }
    setErrors(local);
    setFormError(null);
    if (Object.keys(local).length > 0) {
      setFormError('יש לבדוק את השדות המסומנים');
      return;
    }

    const payload = {
      title: cleanTitle,
      body_html: bodyHtmlRef.current,
      scope: effectiveScope,
      shul_id: effectiveScope === 'shul' ? shulId : null,
      type,
      pinned,
      publish_at: publishIso,
      expires_at: expiresIso,
    };

    setSaving(true);
    try {
      const res = isNew
        ? await api<{ ok: true; status: 'pending' | 'published'; announcement: AnnouncementDto | null }>(
            '/api/admin/announcements',
            { method: 'POST', body: payload },
          )
        : await api<{ ok: true; status: 'pending' | 'published'; announcement: AnnouncementDto | null }>(
            `/api/admin/announcements/${announcement!.id}`,
            { method: 'PATCH', body: payload },
          );
      if (res.status === 'pending') {
        toast.info('ההודעה נשמרה וממתינה לאישור מנהל המערכת הראשי');
      } else {
        toast.success(isNew ? 'ההודעה פורסמה בהצלחה' : 'ההודעה עודכנה ופורסמה');
      }
      navigate('/admin/announcements', { replace: true });
    } catch (err) {
      setErrors(errorFields(err));
      setFormError(errorMessage(err));
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="admin-page">
        <SkeletonBlock height={26} className="sk-w25" />
        <SkeletonBlock height={58} className="sk-w50" style={{ marginTop: 16 }} />
        <div className="announce-edit-grid" style={{ marginTop: 24 }}>
          <SkeletonBlock height={520} className="sk-rounded-lg" />
          <SkeletonBlock height={320} className="sk-rounded-lg" />
        </div>
      </div>
    );
  }

  if (forbidden) {
    return (
      <div className="admin-page">
        <div className="card">
          <div className="empty-state">
            <div className="empty-icon"><ShieldCheck size={27} /></div>
            <h3 className="empty-title">אין לך הרשאה להודעה הזאת</h3>
            <p className="empty-text">
              ההודעה שייכת לבית כנסת או לתחום שאינו בניהול שלך, או שאין לך הרשאת עריכה של הודעות.
            </p>
            <Link to="/admin/announcements" className="btn btn-primary">
              <span className="btn-label">חזרה לכל ההודעות</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="admin-page">
        <div className="card">
          <div className="empty-state">
            <div className="empty-icon"><Megaphone size={27} /></div>
            <h3 className="empty-title">ההודעה לא נמצאה</h3>
            <p className="empty-text">ייתכן שההודעה נמחקה או שהקישור אינו תקין.</p>
            <Link to="/admin/announcements" className="btn btn-primary">
              <span className="btn-label">חזרה לכל ההודעות</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="admin-page">
        <ErrorPanel message={loadError} onRetry={() => void loadAll()} />
      </div>
    );
  }

  if (isNew && role === 'gabai_regional' && allowedShuls.length === 0) {
    return (
      <div className="admin-page">
        <div className="card">
          <div className="empty-state">
            <div className="empty-icon"><ShieldCheck size={27} /></div>
            <h3 className="empty-title">אין לך הרשאת פרסום</h3>
            <p className="empty-text">
              לא שויכו אליך בתי כנסת עם הרשאת ניהול הודעות. יש לפנות למנהל המערכת הראשי.
            </p>
            <Link to="/admin/announcements" className="btn btn-secondary">
              <span className="btn-label">חזרה לכל ההודעות</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const pageTitle = isNew
    ? 'פרסום הודעה חדשה'
    : announcement?.status === 'pending'
      ? 'עריכת הודעה שממתינה לאישור'
      : announcement?.status === 'rejected'
        ? 'עריכת הודעה שנדחתה'
        : 'עריכת הודעה';

  const statusBadge = !isNew && announcement ? (
    <Badge
      tone={
        announcement.effective_status === 'published'
          ? 'success'
          : announcement.effective_status === 'pending'
            ? 'warning'
            : announcement.effective_status === 'rejected'
              ? 'danger'
              : announcement.effective_status === 'scheduled'
                ? 'info'
                : 'muted'
      }
      dot
    >
      {
        {
          published: 'פרסום פעיל',
          pending: 'ממתין לאישור',
          scheduled: 'מתוזמן',
          rejected: 'נדחה',
          expired: 'פג תוקף',
        }[announcement.effective_status]
      }
    </Badge>
  ) : null;

  return (
    <div className="admin-page announce-edit-page">
      <Link to="/admin/announcements" className="back-link back-link-admin">
        <ArrowRight size={16} />
        כל ההודעות
      </Link>

      <PageHeader
        eyebrow={<><Megaphone size={14} /> ניהול תוכן</>}
        title={pageTitle}
        subtitle="כתבו תוכן עשיר, הגדירו למי ההודעה מיועדת, מתי תתפרסם ועד מתי תהיה בתוקף."
        actions={
          <>
            {statusBadge}
            <Link to="/admin/announcements" className="btn btn-ghost">
              <span className="btn-label">ביטול</span>
            </Link>
            <Button type="submit" form={formId} loading={saving} icon={<Save size={17} />}>
              {isNew ? 'שמירת ההודעה' : 'שמירת השינויים'}
            </Button>
          </>
        }
      />

      {announcement?.status === 'pending' ? (
        <Notice tone="warning" icon={<Clock3 size={18} />} className="edit-banner">
          ההודעה הזאת ממתינה לאישור מנהל המערכת הראשי. לאחר השמירה היא תישאר בממתין לאישור לפי מדיניות הפרסום.
        </Notice>
      ) : null}
      {announcement?.status === 'rejected' ? (
        <Notice tone="danger" icon={<Info size={18} />} className="edit-banner">
          <strong>ההודעה נדחתה.</strong>
          {announcement.rejection_reason ? <> סיבת הדחייה: {announcement.rejection_reason}</> : null}
          {' '}אפשר לעדכן אותה ולשלוח מחדש — לאחר השמירה היא תיכנס מחדש לאישור.
        </Notice>
      ) : null}

      <form id={formId} className="announce-edit-grid" onSubmit={submit} noValidate>
        <div className="announce-edit-main">
          {formError ? (
            <Notice tone="danger" icon={<Info size={18} />}>{formError}</Notice>
          ) : null}

          <section className="card">
            <h2 className="card-title card-title-sm">כותרת ותוכן</h2>
            <div className="announce-edit-fields">
              <Field
                label="כותרת ההודעה"
                error={errors.title}
                required
                hint="כותרת קצרה וברורה — עד 140 תווים. היא מוצגת בראש ההודעה ובכרטיס בעמוד הבית."
              >
                <input
                  className="input input-lg"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="לדוגמה: שינוי זמני תפילה בערב ראש השנה"
                  maxLength={140}
                  disabled={saving}
                  data-autofocus
                />
              </Field>

              <div className="field">
                <div className="field-label">תוכן ההודעה <span className="req" aria-hidden="true">*</span></div>
                <RichTextEditor
                  initialHtml={initialHtml}
                  onChange={(html) => {
                    bodyHtmlRef.current = html;
                    if (bodyError) setBodyError(null);
                  }}
                  error={Boolean(bodyError)}
                />
                {bodyError ? <div className="field-error" role="alert">{bodyError}</div> : null}
              </div>
            </div>
          </section>

          <section className="card">
            <h2 className="card-title card-title-sm">הגדרות הפרסום</h2>
            <div className="form-grid">
              <Field label="סוג ההודעה" error={errors.type} required hint="סוג ההודעה קובע אם היא דורשת אישור לפי מדיניות הפרסום.">
                <select
                  className="select"
                  value={type}
                  onChange={(e) => setType(e.target.value as AnnouncementType)}
                  disabled={saving}
                >
                  {ANNOUNCEMENT_TYPE_ORDER.map((t) => (
                    <option key={t} value={t}>{ANNOUNCEMENT_TYPE_LABELS[t]}</option>
                  ))}
                </select>
              </Field>

              {canUseCityScope ? (
                <div className="field">
                  <div className="field-label">למי ההודעה מיועדת?</div>
                  <div className="scope-toggle">
                    <button
                      type="button"
                      className={`scope-option ${scope === 'city' ? 'is-active' : ''}`}
                      onClick={() => setScope('city')}
                      aria-pressed={scope === 'city'}
                      disabled={saving}
                    >
                      <span className="scope-option-title">כל העיר</span>
                      <span className="scope-option-sub">תוצג לכל הגולשים בעמוד הבית ולפי בית כנסת</span>
                    </button>
                    <button
                      type="button"
                      className={`scope-option ${scope === 'shul' ? 'is-active' : ''}`}
                      onClick={() => setScope('shul')}
                      aria-pressed={scope === 'shul'}
                      disabled={saving}
                    >
                      <span className="scope-option-title">בית כנסת מסוים</span>
                      <span className="scope-option-sub">תוצג בעמוד בית הכנסת ובעמוד הבית</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="field">
                  <div className="field-label">היקף ההודעה</div>
                  <div className="form-hint-box">
                    <Info size={15} />
                    <span>גבאי אזורי מפרסם הודעות עבור בתי הכנסת שהופקדו בידיו בלבד.</span>
                  </div>
                </div>
              )}

              {effectiveScope === 'shul' ? (
                <Field label="בית הכנסת" error={errors.shul_id} required className="form-span-2">
                  {allowedShuls.length === 0 ? (
                    <Notice tone="warning" icon={<Info size={18} />}>
                      לא נמצאו בתי כנסת עם הרשאת ניהול הודעות.
                    </Notice>
                  ) : (
                    <select
                      className="select"
                      value={shulId}
                      onChange={(e) => setShulId(e.target.value)}
                      disabled={saving}
                    >
                      <option value="">בחירת בית כנסת…</option>
                      {allowedShuls.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} · {s.neighborhood}{s.active ? '' : ' (מושבת)'}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
              ) : null}

              <div className="form-span-2">
                <Switch
                  checked={pinned}
                  onChange={setPinned}
                  label="הצמדת ההודעה בראש רשימת ההודעות"
                  description="הודעות מוצמדות מוצגות ראשונות בעמוד הבית ובעמוד בית הכנסת, עם סימון מיוחד."
                  disabled={saving}
                />
              </div>

              <Field
                label="מועד הפרסום"
                error={errors.publish_at}
                required
                hint="ההודעה תוצג החל ממועד זה (לפי שעון ישראל). מועד עתידי יוצג כמתוזמן."
              >
                <div className="datetime-row">
                  <input
                    type="datetime-local"
                    className="input"
                    dir="ltr"
                    value={publishAt}
                    onChange={(e) => setPublishAt(e.target.value)}
                    disabled={saving}
                  />
                  <Button
                    variant="soft"
                    size="sm"
                    icon={<Clock3 size={14} />}
                    onClick={() => setPublishAt(toIsraelInput(new Date().toISOString()))}
                    disabled={saving}
                  >
                    עכשיו
                  </Button>
                </div>
              </Field>

              <Field
                label="תאריך תפוגה"
                error={errors.expires_at}
                hint="לאחר מועד זה ההודעה תוסר אוטומטית מהאתר הציבורי."
              >
                <div className="expiry-field">
                  <Switch
                    checked={neverExpires}
                    onChange={(next) => {
                      setNeverExpires(next);
                      if (!next && !expiresAt) {
                        const base = fromIsraelInput(publishAt) || new Date().toISOString();
                        setExpiresAt(toIsraelInput(new Date(Date.parse(base) + 30 * 86400000).toISOString()));
                      }
                    }}
                    label="ללא תאריך תפוגה"
                    disabled={saving}
                  />
                  {!neverExpires ? (
                    <input
                      type="datetime-local"
                      className="input"
                      dir="ltr"
                      value={expiresAt}
                      onChange={(e) => setExpiresAt(e.target.value)}
                      disabled={saving}
                    />
                  ) : null}
                </div>
              </Field>
            </div>
          </section>
        </div>

        <aside className="announce-edit-side">
          <section className="card publish-side-card">
            <h2 className="card-title card-title-sm">סיכום פרסום</h2>
            {policy ? (
              <div className={`policy-hint ${requiresApproval ? 'is-approval' : 'is-immediate'}`}>
                <span className="policy-hint-icon" aria-hidden="true">
                  {requiresApproval ? <Clock3 size={18} /> : <ShieldCheck size={18} />}
                </span>
                <div>
                  <div className="policy-hint-title">
                    {requiresApproval ? 'ההודעה תמתין לאישור' : 'ההודעה תפורסם מיד'}
                  </div>
                  <div className="policy-hint-text">
                    {role === 'super_admin'
                      ? 'כמנהל המערכת הראשי, הפרסומים שלך אינם דורשים אישור.'
                      : `לפי מדיניות הפרסום, הודעה מסוג ״${ANNOUNCEMENT_TYPE_LABELS[type]}״ עבור ${ROLE_LABELS[role]} — ${APPROVAL_LABELS[requiresApproval ? 'approval' : 'immediate']}.`}
                  </div>
                </div>
              </div>
            ) : null}

            <dl className="publish-summary">
              <div>
                <dt>סוג ההודעה</dt>
                <dd>{ANNOUNCEMENT_TYPE_LABELS[type]}</dd>
              </div>
              <div>
                <dt>היקף</dt>
                <dd>
                  {effectiveScope === 'city'
                    ? 'כל העיר רמלה'
                    : allowedShuls.find((s) => s.id === shulId)?.name ?? 'ייבחר בעת השמירה'}
                </dd>
              </div>
              <div>
                <dt>מתפרסם</dt>
                <dd>{publishAt ? formatDateTime(fromIsraelInput(publishAt), true) : '—'}</dd>
              </div>
              <div>
                <dt>תפוגה</dt>
                <dd>
                  {neverExpires
                    ? 'ללא תפוגה'
                    : expiresAt
                      ? formatDateTime(fromIsraelInput(expiresAt), true)
                      : '—'}
                </dd>
              </div>
              <div>
                <dt>הצמדה</dt>
                <dd>{pinned ? 'כן — בראש הרשימה' : 'לא'}</dd>
              </div>
            </dl>

            <div className="side-note">
              <CalendarDays size={15} />
              <span>המועדים מוגדרים לפי שעון ישראל. אפשר לתזמן הודעה מראש והיא תופיע אוטומטית במועד.</span>
            </div>

            <div className="publish-side-actions">
              <Button type="submit" form={formId} loading={saving} icon={<Save size={17} />} fullWidth>
                {isNew ? 'שמירת ההודעה' : 'שמירת השינויים'}
              </Button>
              <Link to="/admin/announcements" className="btn btn-ghost btn-block">
                <span className="btn-label">ביטול וחזרה</span>
              </Link>
            </div>
          </section>

          <section className="card tips-card">
            <h3 className="card-title card-title-sm">טיפים לפרסום טוב</h3>
            <ul className="tips-list">
              <li><Pin size={14} /> כותרת קצרה עם מה שקרה ומי מושפע — למשל ״שינוי זמני מנחה״.</li>
              <li><Clock3 size={14} /> ציינו תאריכים ושעות מדויקים בגוף ההודעה.</li>
              <li><Info size={14} /> אפשר להוסיף קישור, תמונה או כותרת משנית להדגשה.</li>
              <li><ShieldCheck size={14} /> הימנעו מצבעים רבים מדי — עדיף שני צבעים עיקריים.</li>
            </ul>
          </section>
        </aside>
      </form>
    </div>
  );
}

