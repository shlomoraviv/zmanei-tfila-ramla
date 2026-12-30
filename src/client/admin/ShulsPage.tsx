import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router-dom';
import {
  ArrowLeft,
  Clock3,
  Info,
  Landmark,
  MapPin,
  Megaphone,
  Plus,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { NUSACH_OPTIONS } from '../../shared/constants';
import type { AdminShulSummary } from '../../shared/types';
import { api, errorFields, errorMessage } from '../lib/api';
import { cx, formatDateOnly, isKnownNusach } from '../lib/format';
import {
  Badge,
  Button,
  EmptyState,
  ErrorPanel,
  Field,
  Modal,
  Notice,
  PageHeader,
  SkeletonBlock,
  useToast,
} from '../components/ui';
import { CoverArt } from '../components/CoverArt';
import type { AdminOutletContext } from './AdminLayout';

const EMPTY_FORM = {
  name: '',
  neighborhood: '',
  address: '',
  nusach: NUSACH_OPTIONS[0],
  description: '',
  phone: '',
  contact_name: '',
};

type NewShulForm = typeof EMPTY_FORM;

export default function ShulsPage() {
  const { me } = useOutletContext<AdminOutletContext>();
  const navigate = useNavigate();
  const toast = useToast();
  const [shuls, setShuls] = useState<AdminShulSummary[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState<NewShulForm>(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const isSuper = me.user?.role === 'super_admin';
  const role = me.user?.role;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api<{ shuls: AdminShulSummary[] }>('/api/admin/shuls');
      setShuls(res.shuls);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const list = shuls ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter((s) =>
      [s.name, s.neighborhood, s.address, s.nusach].join(' ').toLowerCase().includes(q),
    );
  }, [shuls, query]);

  const openCreate = () => {
    setForm(EMPTY_FORM);
    setFormErrors({});
    setFormError(null);
    setCreateOpen(true);
  };

  const submitCreate = async (e: FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setFormErrors({});
    setFormError(null);
    try {
      const res = await api<{ ok: true; id: string }>('/api/admin/shuls', {
        method: 'POST',
        body: {
          ...form,
          latitude: 31.929,
          longitude: 34.8665,
        },
      });
      toast.success('בית הכנסת נוסף בהצלחה');
      setCreateOpen(false);
      navigate(`/admin/shuls/${res.id}`);
    } catch (err) {
      setFormErrors(errorFields(err));
      setFormError(errorMessage(err));
    } finally {
      setCreating(false);
    }
  };

  const subtitle =
    role === 'super_admin'
      ? 'כל בתי הכנסת ברמלה. אפשר להוסיף בית כנסת חדש, לערוך פרטים, להפעיל או להשבית ולנהל זמנים ופרסומים.'
      : role === 'gabai_manager'
        ? 'כל בתי הכנסת בעיר — לעדכון פרטים, זמני תפילות, תמונות והודעות.'
        : 'בתי הכנסת שהופקדו בידיך, בהתאם להרשאות שהוגדרו עבורך.';

  return (
    <div className="admin-page">
      <PageHeader
        eyebrow={<><Landmark size={14} /> ניהול בתי כנסת</>}
        title="בתי הכנסת"
        subtitle={subtitle}
        actions={
          isSuper ? (
            <Button icon={<Plus size={18} />} onClick={openCreate}>
              הוספת בית כנסת
            </Button>
          ) : null
        }
      />

      <div className="admin-toolbar">
        <div className="admin-search">
          <Search size={17} aria-hidden="true" />
          <input
            type="search"
            placeholder="חיפוש בית כנסת לפי שם, שכונה או נוסח…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="חיפוש בתי כנסת"
          />
          {query ? (
            <button type="button" onClick={() => setQuery('')} aria-label="ניקוי החיפוש">
              <X size={15} />
            </button>
          ) : null}
        </div>
        {shuls ? (
          <div className="admin-toolbar-count">
            {filtered.length === shuls.length
              ? `${shuls.length} בתי כנסת`
              : `${filtered.length} מתוך ${shuls.length}`}
          </div>
        ) : null}
      </div>

      {loading && !shuls ? (
        <div className="admin-shuls-grid">
          {[0, 1, 2, 3].map((i) => (
            <SkeletonBlock key={i} height={320} className="sk-rounded-lg" />
          ))}
        </div>
      ) : error && !shuls ? (
        <ErrorPanel message={error} onRetry={() => void load()} />
      ) : shuls && shuls.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Landmark size={28} />}
            title="אין עדיין בתי כנסת להצגה"
            text={
              isSuper
                ? 'אפשר להוסיף בית כנסת ראשון ולבנות את לוח הזמנים שלו.'
                : 'עדיין לא שויכו לך בתי כנסת. יש לפנות למנהל המערכת הראשי.'
            }
            action={isSuper ? <Button icon={<Plus size={17} />} onClick={openCreate}>הוספת בית כנסת</Button> : undefined}
          />
        </div>
      ) : filtered.length === 0 ? (
        <div className="card">
          <EmptyState
            compact
            icon={<Search size={24} />}
            title="לא נמצאו בתי כנסת"
            text={`אין תוצאה עבור ״${query}״. אפשר לנסות חיפוש אחר.`}
            action={<Button variant="secondary" size="sm" onClick={() => setQuery('')}>ניקוי החיפוש</Button>}
          />
        </div>
      ) : (
        <div className="admin-shuls-grid">
          {filtered.map((shul) => {
            const perms = shul.permissions;
            const permLabels = [
              perms.can_edit_details || perms.can_manage_shul ? 'פרטים' : null,
              perms.can_edit_times || perms.can_manage_shul ? 'זמנים' : null,
              perms.can_manage_announcements || perms.can_manage_shul ? 'פרסומים' : null,
            ].filter(Boolean) as string[];
            return (
              <Link key={shul.id} to={`/admin/shuls/${shul.id}`} className={cx('admin-shul-card', !shul.active && 'is-inactive')}>
                <div className="admin-shul-cover">
                  <CoverArt
                    imageUrl={shul.image_url}
                    imageAlt={shul.name}
                    name={shul.name}
                    seed={shul.cover_seed}
                  />
                  <div className="admin-shul-cover-top">
                    {isKnownNusach(shul.nusach) ? <span className="admin-shul-nusach">{shul.nusach}</span> : null}
                    {!shul.active ? <Badge tone="danger">מושבת</Badge> : null}
                    {shul.pending_announcements > 0 ? (
                      <span className="admin-shul-pending">
                        <Megaphone size={13} />
                        {shul.pending_announcements} ממתינות
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="admin-shul-body">
                  <h2 className="admin-shul-name">{shul.name}</h2>
                  <div className="admin-shul-meta">
                    <span><MapPin size={14} /> {shul.neighborhood}</span>
                    {shul.address && shul.address !== shul.neighborhood ? (
                      <span className="admin-shul-address">{shul.address}</span>
                    ) : null}
                  </div>
                  <div className="admin-shul-stats">
                    <div className="admin-shul-stat">
                      <span className="admin-shul-stat-value">{shul.minyan_count}</span>
                      <span className="admin-shul-stat-label">מניינים</span>
                    </div>
                    <div className="admin-shul-stat">
                      <span className="admin-shul-stat-value">{shul.global_count}</span>
                      <span className="admin-shul-stat-label">לפי הכלל</span>
                    </div>
                    <div className="admin-shul-stat">
                      <span className="admin-shul-stat-value">{shul.custom_count}</span>
                      <span className="admin-shul-stat-label">פרטני</span>
                    </div>
                    <div className="admin-shul-stat">
                      <span className="admin-shul-stat-value">{shul.override_count}</span>
                      <span className="admin-shul-stat-label">חריגים</span>
                    </div>
                  </div>
                  <div className="admin-shul-foot">
                    <div className="admin-shul-perms">
                      <ShieldCheck size={14} />
                      {permLabels.length > 0 ? permLabels.join(' · ') : 'צפייה בלבד'}
                    </div>
                    <span className="admin-shul-manage">
                      ניהול
                      <ArrowLeft size={16} />
                    </span>
                  </div>
                  <div className="admin-shul-updated">עודכן {formatDateOnly(shul.updated_at)}</div>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {!isSuper && shuls ? (
        <Notice tone="info" icon={<Info size={18} />} className="admin-page-note">
          <span>
            {role === 'gabai_manager'
              ? 'גבאי מנהל אינו מורשה לנהל משתמשים, הרשאות או הגדרות מערכת.'
              : 'גבאי אזורי יכול לערוך רק את בתי הכנסת ששויכו לו, ובהתאם להרשאות המוצגות בכל כרטיס.'}
          </span>
        </Notice>
      ) : null}

      <Modal
        open={createOpen}
        onClose={() => (!creating ? setCreateOpen(false) : undefined)}
        title="הוספת בית כנסת חדש"
        subtitle="אפשר להשלים פרטים, תמונה ולוח זמנים אחרי היצירה."
        icon={<Landmark size={20} />}
        size="lg"
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)} disabled={creating}>ביטול</Button>
            <Button type="submit" form="new-shul-form" loading={creating} icon={<Plus size={17} />}>
              יצירת בית הכנסת
            </Button>
          </>
        }
      >
        <form id="new-shul-form" className="form-grid" onSubmit={submitCreate}>
          {formError ? (
            <div className="form-span-2">
              <Notice tone="danger" icon={<Info size={18} />}>{formError}</Notice>
            </div>
          ) : null}
          <Field label="שם בית הכנסת" error={formErrors.name} required>
            <input
              className="input"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              placeholder="לדוגמה: בית הכנסת אור חדש"
              maxLength={80}
              data-autofocus
            />
          </Field>
          <Field label="שכונה" error={formErrors.neighborhood} required>
            <input
              className="input"
              value={form.neighborhood}
              onChange={(e) => setForm({ ...form, neighborhood: e.target.value })}
              placeholder="לדוגמה: מרכז העיר"
              maxLength={50}
            />
          </Field>
          <Field label="כתובת" error={formErrors.address} required className="form-span-2">
            <input
              className="input"
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder="רחוב ומספר"
              maxLength={140}
            />
          </Field>
          <Field label="נוסח התפילה" error={formErrors.nusach} required>
            <select
              className="select"
              value={form.nusach}
              onChange={(e) => setForm({ ...form, nusach: e.target.value })}
            >
              {NUSACH_OPTIONS.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </Field>
          <Field label="טלפון" error={formErrors.phone}>
            <input
              className="input"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
              placeholder="לדוגמה: 03-1234567"
              dir="ltr"
              maxLength={30}
            />
          </Field>
          <Field label="איש קשר" error={formErrors.contact_name}>
            <input
              className="input"
              value={form.contact_name}
              onChange={(e) => setForm({ ...form, contact_name: e.target.value })}
              placeholder="שם הגבאי"
              maxLength={80}
            />
          </Field>
          <Field label="תיאור" error={formErrors.description} className="form-span-2" hint="יופיע בעמוד בית הכנסת באתר הציבורי.">
            <textarea
              className="textarea"
              rows={3}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="כמה מילים על בית הכנסת, אופי התפילות והקהילה"
              maxLength={2000}
            />
          </Field>
          <div className="form-span-2 form-hint-box">
            <Clock3 size={15} />
            <span>אפשר להוסיף מניינים וזמנים מיד לאחר היצירה. המיקום יוגדר כברירת מחדל למרכז רמלה וניתן לדייק אותו בלשונית הפרטים.</span>
          </div>
        </form>
      </Modal>
    </div>
  );
}
