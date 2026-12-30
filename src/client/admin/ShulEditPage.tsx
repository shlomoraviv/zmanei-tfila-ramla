import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Clock3,
  ExternalLink,
  FileText,
  ImagePlus,
  Info,
  Landmark,
  MapPin,
  Megaphone,
  RefreshCw,
  Save,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import { NUSACH_OPTIONS } from '../../shared/constants';
import type { AdminShulDetail, AnnouncementDto } from '../../shared/types';
import { MAX_IMAGE_BYTES } from '../../shared/constants';
import { api, errorFields, errorMessage, RequestError } from '../lib/api';
import { cx, formatDateOnly, formatDateTime, isKnownNusach, placeLabel } from '../lib/format';
import {
  Badge,
  Button,
  EmptyState,
  ErrorPanel,
  Field,
  Notice,
  PageHeader,
  SkeletonBlock,
  Switch,
  useToast,
} from '../components/ui';
import { CoverArt } from '../components/CoverArt';
import { AnnouncementTypeBadge } from '../components/AnnouncementViews';
import type { AdminOutletContext } from './AdminLayout';
import { ScheduleTab } from './shul/ScheduleTab';
import { OverridesTab } from './shul/OverridesTab';
import type { AdminShulPayload } from './shul/types';

type TabKey = 'details' | 'schedule' | 'overrides' | 'announcements';

const TABS: Array<{ key: TabKey; label: string; icon: ReactNode }> = [
  { key: 'details', label: 'פרטים ותמונה', icon: <FileText size={17} /> },
  { key: 'schedule', label: 'זמנים ומניינים', icon: <Clock3 size={17} /> },
  { key: 'overrides', label: 'שינויים חד־פעמיים', icon: <CalendarDays size={17} /> },
  { key: 'announcements', label: 'הודעות', icon: <Megaphone size={17} /> },
];

function DetailsTab({
  shul,
  isSuper,
  onChanged,
}: {
  shul: AdminShulDetail;
  isSuper: boolean;
  onChanged: () => Promise<void>;
}) {
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const canEdit = shul.permissions.can_edit_details;

  const [name, setName] = useState(shul.name);
  const [neighborhood, setNeighborhood] = useState(shul.neighborhood);
  const [address, setAddress] = useState(shul.address);
  const [nusach, setNusach] = useState(shul.nusach);
  const [phone, setPhone] = useState(shul.phone);
  const [contactName, setContactName] = useState(shul.contact_name);
  const [description, setDescription] = useState(shul.description);
  const [imageAlt, setImageAlt] = useState(shul.image_alt);
  const [lat, setLat] = useState(String(shul.latitude));
  const [lon, setLon] = useState(String(shul.longitude));
  const [active, setActive] = useState(Boolean(shul.active));
  const [sortOrder, setSortOrder] = useState(String(shul.sort_order));
  const [imageUrl, setImageUrl] = useState<string | null>(shul.image_url);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [removingImage, setRemovingImage] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    setName(shul.name);
    setNeighborhood(shul.neighborhood);
    setAddress(shul.address);
    setNusach(shul.nusach);
    setPhone(shul.phone);
    setContactName(shul.contact_name);
    setDescription(shul.description);
    setImageAlt(shul.image_alt);
    setLat(String(shul.latitude));
    setLon(String(shul.longitude));
    setActive(Boolean(shul.active));
    setSortOrder(String(shul.sort_order));
    setImageUrl(shul.image_url);
    // Only re-sync when switching to another shul (not on every parent refresh).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shul.id]);

  const resetFields = () => {
    setName(shul.name);
    setNeighborhood(shul.neighborhood);
    setAddress(shul.address);
    setNusach(shul.nusach);
    setPhone(shul.phone);
    setContactName(shul.contact_name);
    setDescription(shul.description);
    setImageAlt(shul.image_alt);
    setLat(String(shul.latitude));
    setLon(String(shul.longitude));
    setActive(Boolean(shul.active));
    setSortOrder(String(shul.sort_order));
    setImageUrl(shul.image_url);
    setErrors({});
    setFormError(null);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    setErrors({});
    setFormError(null);
    const body: Record<string, unknown> = {
      name: name.trim(),
      neighborhood: neighborhood.trim(),
      address: address.trim(),
      nusach,
      phone: phone.trim(),
      contact_name: contactName.trim(),
      description: description.trim(),
      image_alt: imageAlt.trim(),
      latitude: Number(lat),
      longitude: Number(lon),
    };
    if (isSuper) {
      body.active = active;
      body.sort_order = Number(sortOrder);
    }
    try {
      await api(`/api/admin/shuls/${shul.id}`, { method: 'PATCH', body });
      toast.success('פרטי בית הכנסת עודכנו בהצלחה');
      await onChanged();
    } catch (err) {
      setErrors(errorFields(err));
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleUpload = async (file: File | undefined) => {
    if (!file) return;
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowed.includes(file.type)) {
      toast.error('סוג הקובץ אינו נתמך. אפשר להעלות תמונת JPG, PNG, WEBP או GIF.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      toast.error('התמונה גדולה מדי. הגודל המרבי הוא 5MB.');
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await api<{ ok: true; key: string; image_url: string }>(`/api/admin/shuls/${shul.id}/image`, {
        method: 'POST',
        form,
      });
      setImageUrl(res.image_url);
      toast.success('תמונת בית הכנסת עודכנה');
      await onChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const removeImage = async () => {
    setRemovingImage(true);
    try {
      await api(`/api/admin/shuls/${shul.id}/image`, { method: 'DELETE' });
      setImageUrl(null);
      toast.success('התמונה הוסרה');
      await onChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRemovingImage(false);
    }
  };

  return (
    <div className="tab-panel">
      {!canEdit ? (
        <Notice tone="warning" icon={<ShieldAlert size={19} />} className="tab-notice">
          אין לך הרשאת עריכת פרטים עבור בית הכנסת הזה. אפשר לצפות בפרטים בלבד.
          עדיין ייתכן שיש לך הרשאה לניהול זמנים או הודעות בלשוניות האחרות.
        </Notice>
      ) : null}

      <div className="details-grid">
        <section className="details-card">
          <div className="details-card-head">
            <div>
              <h2 className="tab-title tab-title-sm">תמונת בית הכנסת</h2>
              <p className="tab-sub">תמונה אופקית יפה מוצגת בראש עמוד בית הכנסת ובכרטיס ברשימת בתי הכנסת.</p>
            </div>
          </div>
          <div className="shul-image-preview">
            <CoverArt imageUrl={imageUrl} imageAlt={imageAlt || name} name={name || 'בית כנסת'} seed={shul.cover_seed} />
            {!imageUrl ? <div className="shul-image-placeholder-tag">ללא תמונה מותאמת — מוצג איור נוי</div> : null}
          </div>
          {canEdit ? (
            <div className="shul-image-actions">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="sr-only"
                tabIndex={-1}
                onChange={(e) => void handleUpload(e.target.files?.[0])}
              />
              <Button
                variant="soft"
                icon={<Upload size={16} />}
                loading={uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                {imageUrl ? 'החלפת תמונה' : 'העלאת תמונה'}
              </Button>
              {imageUrl ? (
                <Button
                  variant="ghost"
                  icon={<Trash2 size={16} />}
                  loading={removingImage}
                  onClick={() => void removeImage()}
                >
                  הסרת התמונה
                </Button>
              ) : null}
            </div>
          ) : null}
          <div className="image-hint">
            <ImagePlus size={14} />
            <span>JPG, PNG, WEBP או GIF · עד 5MB · התמונה נשמרת באחסון האתר</span>
          </div>
        </section>

        <form className="details-form" onSubmit={submit}>
          {formError ? (
            <Notice tone="danger" icon={<Info size={18} />}>{formError}</Notice>
          ) : null}

          <section className="details-card">
            <h2 className="tab-title tab-title-sm">פרטים כלליים</h2>
            <div className="form-grid">
              <Field label="שם בית הכנסת" error={errors.name} required>
                <input
                  className="input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={80}
                  disabled={!canEdit || saving}
                />
              </Field>
              <Field label="שכונה" error={errors.neighborhood} required>
                <input
                  className="input"
                  value={neighborhood}
                  onChange={(e) => setNeighborhood(e.target.value)}
                  maxLength={50}
                  disabled={!canEdit || saving}
                />
              </Field>
              <Field label="כתובת" error={errors.address} required className="form-span-2">
                <input
                  className="input"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  maxLength={140}
                  disabled={!canEdit || saving}
                />
              </Field>
              <Field label="נוסח התפילה" error={errors.nusach} required>
                <select
                  className="select"
                  value={nusach}
                  onChange={(e) => setNusach(e.target.value)}
                  disabled={!canEdit || saving}
                >
                  {NUSACH_OPTIONS.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </Field>
              <Field label="טלפון" error={errors.phone}>
                <input
                  className="input"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  dir="ltr"
                  placeholder="לדוגמה: 03-1234567"
                  maxLength={30}
                  disabled={!canEdit || saving}
                />
              </Field>
              <Field label="איש קשר" error={errors.contact_name}>
                <input
                  className="input"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="שם איש הקשר / הגבאי"
                  maxLength={80}
                  disabled={!canEdit || saving}
                />
              </Field>
              <Field label="תיאור בית הכנסת" error={errors.description} className="form-span-2" hint="הטקסט יוצג בעמוד בית הכנסת באתר הציבורי.">
                <textarea
                  className="textarea"
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={2000}
                  disabled={!canEdit || saving}
                />
              </Field>
              <Field
                label="תיאור התמונה (alt)"
                error={errors.image_alt}
                className="form-span-2"
                hint="טקסט נגישות ותצוגה למקרה שהתמונה לא נטענת. אם ריק — יוצג שם בית הכנסת."
              >
                <input
                  className="input"
                  value={imageAlt}
                  onChange={(e) => setImageAlt(e.target.value)}
                  maxLength={160}
                  disabled={!canEdit || saving}
                />
              </Field>
            </div>
          </section>

          <section className="details-card">
            <h2 className="tab-title tab-title-sm">מיקום וניווט</h2>
            <p className="tab-sub">הקואורדינטות משמשות לחישוב מרחק מיקום עבור הגולשים ולקישורי הניווט.</p>
            <div className="form-grid">
              <Field label="קו רוחב (Latitude)" error={errors.latitude} hint="ערכי רמלה: 31.85–32.0">
                <input
                  type="number"
                  step="0.0001"
                  className="input"
                  dir="ltr"
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                  disabled={!canEdit || saving}
                />
              </Field>
              <Field label="קו אורך (Longitude)" error={errors.longitude} hint="ערכי רמלה: 34.78–34.95">
                <input
                  type="number"
                  step="0.0001"
                  className="input"
                  dir="ltr"
                  value={lon}
                  onChange={(e) => setLon(e.target.value)}
                  disabled={!canEdit || saving}
                />
              </Field>
            </div>
          </section>

          {isSuper ? (
            <section className="details-card details-card-super">
              <div className="super-head">
                <h2 className="tab-title tab-title-sm">הגדרות מנהל ראשי</h2>
                <Badge tone="brand" icon={<SlidersHorizontal size={12} />}>גלוי למנהל המערכת בלבד</Badge>
              </div>
              <div className="form-grid">
                <div className="form-span-2">
                  <Switch
                    checked={active}
                    onChange={setActive}
                    label={active ? 'בית הכנסת פעיל ומוצג באתר הציבורי' : 'בית הכנסת מושבת ואינו מוצג לציבור'}
                    description="השבתה מסתירה את בית הכנסת מעמוד הבית, מרשימת בתי הכנסת ומהעוזר החכם, אך שומרת על כל נתוניו."
                    disabled={saving}
                  />
                </div>
                <Field label="סדר תצוגה" hint="מספר קטן מוצג קודם ברשימת בתי הכנסת (0–9999)" error={errors.sort_order}>
                  <input
                    type="number"
                    className="input"
                    dir="ltr"
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value)}
                    min={0}
                    max={9999}
                    disabled={saving}
                  />
                </Field>
              </div>
            </section>
          ) : null}

          {canEdit ? (
            <div className="form-actions">
              <Button variant="ghost" onClick={resetFields} disabled={saving}>
                <RefreshCw size={16} />
                <span className="btn-label">ביטול שינויים</span>
              </Button>
              <Button type="submit" loading={saving} icon={<Save size={17} />}>
                שמירת פרטי בית הכנסת
              </Button>
            </div>
          ) : null}
        </form>
      </div>
    </div>
  );
}

function ShulAnnouncementsTab({ shul }: { shul: AdminShulDetail }) {
  const canManage = shul.permissions.can_manage_announcements;
  const [items, setItems] = useState<AnnouncementDto[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api<{ announcements: AnnouncementDto[] }>(
        `/api/admin/announcements?shul_id=${encodeURIComponent(shul.id)}`,
      );
      setItems(res.announcements);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [shul.id]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="tab-panel">
      <div className="tab-intro">
        <div>
          <h2 className="tab-title">הודעות של בית הכנסת</h2>
          <p className="tab-sub">
            פרסומים שמוצגים בעמוד בית הכנסת ובעמוד הבית. פרסום חדש יישלח לאישור מנהל ראשי לפי מדיניות הפרסום.
          </p>
        </div>
        <div className="tab-intro-actions">
          <Button variant="secondary" icon={<Megaphone size={16} />} onClick={() => void load()} loading={loading && !!items}>
            רענון
          </Button>
          {canManage ? (
            <Link
              to={`/admin/announcements/new?scope=shul&shul_id=${encodeURIComponent(shul.id)}`}
              className="btn btn-primary"
            >
              <Megaphone size={17} />
              <span className="btn-label">הודעה חדשה לבית הכנסת</span>
            </Link>
          ) : null}
        </div>
      </div>

      {!canManage ? (
        <Notice tone="info" icon={<Info size={18} />} className="tab-notice">
          אין לך הרשאת ניהול הודעות עבור בית הכנסת הזה. אפשר לעיין בהודעות הקיימות בלבד.
        </Notice>
      ) : null}

      {loading && !items ? (
        <SkeletonBlock height={160} className="sk-rounded-lg" />
      ) : error && !items ? (
        <ErrorPanel message={error} onRetry={() => void load()} />
      ) : !items || items.length === 0 ? (
        <div className="card card-flat">
          <EmptyState
            icon={<Megaphone size={26} />}
            title="אין עדיין הודעות לבית הכנסת הזה"
            text={canManage ? 'אפשר לפרסם הודעה ראשונה שתעודכן מעל לוח הזמנים בעמוד בית הכנסת.' : 'כאשר יתפרסמו הודעות הן יופיעו כאן.'}
            action={
              canManage ? (
                <Link
                  to={`/admin/announcements/new?scope=shul&shul_id=${encodeURIComponent(shul.id)}`}
                  className="btn btn-primary"
                >
                  <Megaphone size={17} />
                  <span className="btn-label">יצירת הודעה חדשה</span>
                </Link>
              ) : undefined
            }
          />
        </div>
      ) : (
        <div className="shul-announce-admin-list">
          {items.map((a) => (
            <Link key={a.id} to={`/admin/announcements/${a.id}`} className="shul-announce-admin-card">
              <div className="shul-announce-admin-main">
                <div className="shul-announce-admin-badges">
                  <AnnouncementTypeBadge type={a.type} />
                  <Badge
                    tone={
                      a.effective_status === 'published'
                        ? 'success'
                        : a.effective_status === 'pending'
                          ? 'warning'
                          : a.effective_status === 'scheduled'
                            ? 'info'
                            : a.effective_status === 'rejected'
                              ? 'danger'
                              : 'muted'
                    }
                    dot
                  >
                    {
                      {
                        published: 'פרסום פעיל',
                        pending: 'ממתין לאישור',
                        scheduled: 'מתוזמן',
                        expired: 'פג תוקף',
                        rejected: 'נדחה',
                      }[a.effective_status]
                    }
                  </Badge>
                  {a.pinned ? <Badge tone="gold">מוצמד</Badge> : null}
                </div>
                <div className="shul-announce-admin-title">{a.title}</div>
                <div className="shul-announce-admin-meta">
                  מאת {a.author_name} · עודכן {formatDateTime(a.updated_at, true)}
                </div>
                {a.rejection_reason ? (
                  <div className="shul-announce-admin-reject">סיבת הדחייה: {a.rejection_reason}</div>
                ) : null}
              </div>
              <ArrowLeft size={17} />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function ShulEditSkeleton() {
  return (
    <div className="admin-page">
      <SkeletonBlock height={26} className="sk-w25" />
      <SkeletonBlock height={64} className="sk-w60" style={{ marginTop: 16 }} />
      <SkeletonBlock height={48} className="sk-rounded-lg" style={{ marginTop: 24 }} />
      <div className="details-grid" style={{ marginTop: 22 }}>
        <SkeletonBlock height={380} className="sk-rounded-lg" />
        <SkeletonBlock height={440} className="sk-rounded-lg" />
      </div>
    </div>
  );
}

export default function ShulEditPage() {
  const { id } = useParams<{ id: string }>();
  const { me } = useOutletContext<AdminOutletContext>();
  const [searchParams, setSearchParams] = useSearchParams();
  const [payload, setPayload] = useState<AdminShulPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [notFound, setNotFound] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!id) return;
    if (!silent) {
      setLoading(true);
      setError(null);
      setForbidden(false);
      setNotFound(false);
    }
    try {
      const res = await api<AdminShulPayload>(`/api/admin/shuls/${encodeURIComponent(id)}`);
      setPayload(res);
      setError(null);
    } catch (err) {
      if (err instanceof RequestError && err.status === 403) {
        setForbidden(true);
      } else if (err instanceof RequestError && err.status === 404) {
        setNotFound(true);
      } else if (!silent) {
        setError(errorMessage(err));
      } else {
        // Keep old data on silent refresh failure.
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const rawTab = searchParams.get('tab');
  const tab: TabKey = (['details', 'schedule', 'overrides', 'announcements'] as TabKey[]).includes(rawTab as TabKey)
    ? (rawTab as TabKey)
    : 'details';

  const setTab = (next: TabKey) => {
    const nextParams = new URLSearchParams(searchParams);
    if (next === 'details') nextParams.delete('tab');
    else nextParams.set('tab', next);
    setSearchParams(nextParams, { replace: true });
  };

  if (loading && !payload) {
    return <ShulEditSkeleton />;
  }

  if (forbidden) {
    return (
      <div className="admin-page">
        <div className="card">
          <EmptyState
            icon={<ShieldAlert size={28} />}
            title="אין לך הרשאה לבית הכנסת הזה"
            text="בית הכנסת אינו משויך אליך, או שאין לך הרשאה מתאימה לערוך אותו. אם מדובר בטעות — יש לפנות למנהל המערכת הראשי."
            action={
              <Link to="/admin/shuls" className="btn btn-primary">
                <span className="btn-label">חזרה לבתי הכנסת שלי</span>
              </Link>
            }
          />
        </div>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="admin-page">
        <div className="card">
          <EmptyState
            icon={<Landmark size={28} />}
            title="בית הכנסת לא נמצא"
            text="ייתכן שבית הכנסת נמחק או שהקישור אינו תקין."
            action={
              <Link to="/admin/shuls" className="btn btn-primary">
                <span className="btn-label">חזרה לבתי הכנסת</span>
              </Link>
            }
          />
        </div>
      </div>
    );
  }

  if (error || !payload) {
    return (
      <div className="admin-page">
        <ErrorPanel message={error ?? 'לא נמצאו נתונים'} onRetry={() => void load()} />
      </div>
    );
  }

  const { shul, global_defaults, today } = payload;
  const isSuper = me.user?.role === 'super_admin';
  const permSummary = [
    shul.permissions.can_edit_details ? 'פרטים' : null,
    shul.permissions.can_edit_times ? 'זמנים' : null,
    shul.permissions.can_manage_announcements ? 'פרסומים' : null,
  ].filter(Boolean) as string[];

  const tabItems: Array<{ key: TabKey; label: string; icon: ReactNode }> = TABS.map((t) =>
    t.key === 'schedule'
      ? { ...t, label: `זמנים ומניינים (${shul.minyanim.length})` }
      : t.key === 'overrides'
        ? { ...t, label: `חריגים (${shul.overrides.length})` }
        : t,
  );

  return (
    <div className="admin-page shul-edit-page">
      <Link to="/admin/shuls" className="back-link back-link-admin">
        <ArrowRight size={16} />
        כל בתי הכנסת
      </Link>

      <PageHeader
        eyebrow={<><Landmark size={14} /> ניהול בית כנסת</>}
        title={shul.name}
        subtitle={
          <span className="shul-edit-sub">
            <span><MapPin size={14} /> {placeLabel(shul.neighborhood, shul.address)}</span>
            {isKnownNusach(shul.nusach) ? (
              <>
                <span className="dot-sep" aria-hidden="true" />
                <span>נוסח {shul.nusach}</span>
              </>
            ) : null}
          </span>
        }
        actions={
          <>
            {!shul.active ? <Badge tone="danger">בית הכנסת מושבת</Badge> : null}
            <a
              href={`/shul/${shul.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary"
            >
              <ExternalLink size={16} />
              <span className="btn-label">לצפייה בעמוד הציבורי</span>
            </a>
          </>
        }
      />

      <div className="shul-edit-meta">
        <span className="shul-edit-perm">
          <ShieldAlert size={14} />
          ההרשאות שלך: {permSummary.length > 0 ? permSummary.join(' · ') : 'צפייה בלבד'}
        </span>
        <span className="shul-edit-updated">עודכן {formatDateOnly(shul.updated_at)}</span>
      </div>

      <div className="admin-tabs" role="tablist" aria-label="אזורי ניהול בית הכנסת">
        {tabItems.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            className={cx('admin-tab', tab === t.key && 'is-active')}
            onClick={() => setTab(t.key)}
          >
            {t.icon}
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'details' ? (
        <DetailsTab key={shul.id} shul={shul} isSuper={isSuper} onChanged={() => load(true)} />
      ) : null}
      {tab === 'schedule' ? (
        <ScheduleTab shul={shul} defaults={global_defaults} onChanged={() => load(true)} />
      ) : null}
      {tab === 'overrides' ? (
        <OverridesTab shul={shul} today={today} onChanged={() => load(true)} />
      ) : null}
      {tab === 'announcements' ? <ShulAnnouncementsTab shul={shul} /> : null}

    </div>
  );
}
