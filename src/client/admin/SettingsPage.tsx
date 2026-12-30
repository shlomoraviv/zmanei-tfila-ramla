import { useCallback, useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { useOutletContext, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock3,
  ExternalLink,
  Eye,
  EyeOff,
  Info,
  KeyRound,
  Megaphone,
  MoonStar,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Sparkles,
  Sunrise,
  Trash2,
} from 'lucide-react';
import {
  ANNOUNCEMENT_TYPE_LABELS,
  ANNOUNCEMENT_TYPE_ORDER,
  APPROVAL_LABELS,
  DAY_TYPE_LABELS,
  DAY_TYPE_ORDER,
  ROLE_LABELS,
  TEFILLAH_DESCRIPTIONS,
  TEFILLAH_LABELS,
  TEFILLAH_ORDER,
  TZEIT_METHOD_LABELS,
  type AnnouncementType,
  type ApprovalMode,
  type DayType,
  type Tefillah,
} from '../../shared/constants';
import type {
  AdminSettingsPayload,
  AiKeyDto,
  AssistantSettings,
  GlobalPrayerDefaults,
  HalachicSettings,
  PublicationPolicy,
  TimeSpec,
} from '../../shared/types';
import { api, errorFields, errorMessage } from '../lib/api';
import { cx, formatDateTime, timeAgo } from '../lib/format';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorPanel,
  Field,
  Notice,
  PageHeader,
  SkeletonBlock,
  Switch,
  useToast,
} from '../components/ui';
import { TimeSpecEditor } from '../components/TimeSpecEditor';
import type { AdminOutletContext } from './AdminLayout';

type SettingsTab = 'prayer' | 'halachic' | 'publication' | 'assistant' | 'keys';

const SETTINGS_TABS: Array<{ key: SettingsTab; label: string; short: string; icon: ReactNode }> = [
  { key: 'prayer', label: 'ברירות מחדל לתפילות', short: 'ברירות מחדל', icon: <Clock3 size={18} /> },
  { key: 'halachic', label: 'זמני הלכה', short: 'זמני הלכה', icon: <Sunrise size={18} /> },
  { key: 'publication', label: 'מדיניות פרסום', short: 'מדיניות פרסום', icon: <Megaphone size={18} /> },
  { key: 'assistant', label: 'עוזר AI', short: 'עוזר AI', icon: <Sparkles size={18} /> },
  { key: 'keys', label: 'מפתחות API', short: 'מפתחות API', icon: <KeyRound size={18} /> },
];

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function isDirty(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) !== JSON.stringify(b);
}

function SaveBar({
  dirty,
  saving,
  onReset,
  onSave,
  saveLabel = 'שמירת השינויים',
}: {
  dirty: boolean;
  saving: boolean;
  onReset: () => void;
  onSave: () => void;
  saveLabel?: string;
}) {
  return (
    <div className="settings-save-bar">
      <div className={cx('save-state', dirty ? 'is-dirty' : 'is-clean')}>
        <span className="save-state-dot" aria-hidden="true" />
        {dirty ? 'יש שינויים שלא נשמרו' : 'ההגדרות שמורות ומעודכנות'}
      </div>
      <div className="save-actions">
        <Button variant="ghost" icon={<RotateCcw size={16} />} onClick={onReset} disabled={!dirty || saving}>
          ביטול שינויים
        </Button>
        <Button icon={<Save size={17} />} loading={saving} onClick={onSave} disabled={!dirty}>
          {saveLabel}
        </Button>
      </div>
    </div>
  );
}

/* ============================ Prayer defaults ============================ */

function PrayerDefaultsTab({
  data,
  onReload,
}: {
  data: AdminSettingsPayload;
  onReload: () => Promise<void>;
}) {
  const toast = useToast();
  const [defaults, setDefaults] = useState<GlobalPrayerDefaults>(() => clone(data.settings.prayer_defaults));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    setDefaults(clone(data.settings.prayer_defaults));
  }, [data]);

  const setSpec = (tefillah: Tefillah, dayType: DayType, spec: TimeSpec) => {
    setDefaults((prev) => ({
      ...prev,
      [tefillah]: { ...prev[tefillah], [dayType]: spec },
    }));
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    setErrors({});
    try {
      await api('/api/admin/settings/prayer-defaults', {
        method: 'PATCH',
        body: { prayer_defaults: defaults },
      });
      toast.success('ברירות המחדל העירוניות נשמרו. מניינים עם הגדרה פרטנית לא שונו.');
      await onReload();
    } catch (err) {
      setErrors(errorFields(err));
      setError(errorMessage(err));
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const dirty = isDirty(defaults, data.settings.prayer_defaults);

  return (
    <div className="settings-section-stack">
      <section className="card">
        <div className="settings-intro">
          <h2 className="card-title">ברירות מחדל כלליות לכל בתי הכנסת</h2>
          <p className="settings-lead">
            כאן מגדירים את כלל הזמנים העירוני לכל תפילה, לפי סוג יום: ימי חול, שבת וחגים.
            כל מניין יכול לבחור להשתמש בכלל הכללי או להגדיר לעצמו לוח זמנים פרטני.
          </p>
          <Notice tone="brand" icon={<ShieldCheck size={19} />}>
            <strong>שינוי כלל גלובלי אינו דורס הגדרות פרטניות.</strong> מניינים שהוגדרו ״לפי הכלל הכללי״
            יתעדכנו אוטומטית מהשינויים כאן; מניינים עם הגדרה פרטנית יישארו בדיוק כפי שהוגדרו בהם.
          </Notice>
        </div>
      </section>

      {error ? <Notice tone="danger" icon={<Info size={18} />}>{error}</Notice> : null}

      {TEFILLAH_ORDER.map((tefillah) => (
        <section key={tefillah} className="card settings-prayer-card">
          <div className="settings-prayer-head">
            <div className="settings-prayer-title-wrap">
              <span className={`settings-prayer-icon tone-${tefillah}`} aria-hidden="true">
                {tefillah === 'shacharit' ? <Sunrise size={21} /> : tefillah === 'mincha' ? <Clock3 size={21} /> : <MoonStar size={21} />}
              </span>
              <div>
                <h3 className="card-title card-title-sm">{TEFILLAH_LABELS[tefillah]}</h3>
                <div className="settings-prayer-desc">{TEFILLAH_DESCRIPTIONS[tefillah]}</div>
              </div>
            </div>
            <div className="settings-prayer-counts">
              <Badge tone="info">
                לפי הכלל הכללי: {data.users.inherited_by_tefillah[tefillah]}
              </Badge>
              <Badge tone="gold">
                הגדרה פרטנית: {data.users.custom_by_tefillah[tefillah]}
              </Badge>
            </div>
          </div>
          <div className="settings-prayer-rows">
            {DAY_TYPE_ORDER.map((dayType) => (
              <div key={dayType} className="settings-prayer-row">
                <div className="settings-prayer-day">
                  <span className="settings-prayer-day-label">{DAY_TYPE_LABELS[dayType]}</span>
                  <span className="settings-prayer-day-sub">
                    {dayType === 'weekday' ? 'ראשון–שישי שאינם חג' : dayType === 'shabbat' ? 'יום השבת' : 'חגים ומועדי ישראל'}
                  </span>
                </div>
                <div className="settings-prayer-editor">
                  <TimeSpecEditor
                    value={defaults[tefillah][dayType]}
                    onChange={(spec) => setSpec(tefillah, dayType, spec)}
                    disabled={saving}
                  />
                  {errors[`${tefillah}.${dayType}`] ? (
                    <div className="field-error" role="alert">{errors[`${tefillah}.${dayType}`]}</div>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}

      <SaveBar
        dirty={dirty}
        saving={saving}
        onReset={() => setDefaults(clone(data.settings.prayer_defaults))}
        onSave={() => void save()}
        saveLabel="שמירת ברירות המחדל"
      />
    </div>
  );
}

/* ============================== Halachic ================================ */

function HalachicTab({
  data,
  onReload,
}: {
  data: AdminSettingsPayload;
  onReload: () => Promise<void>;
}) {
  const toast = useToast();
  const [halachic, setHalachic] = useState<HalachicSettings>(() => clone(data.settings.halachic));
  const [latText, setLatText] = useState(String(data.settings.halachic.city_lat));
  const [lonText, setLonText] = useState(String(data.settings.halachic.city_lon));
  const [candleText, setCandleText] = useState(String(data.settings.halachic.candle_minutes));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    const h = data.settings.halachic;
    setHalachic(clone(h));
    setLatText(String(h.city_lat));
    setLonText(String(h.city_lon));
    setCandleText(String(h.candle_minutes));
  }, [data]);

  const serverSnapshot = useMemo(
    () => ({
      city_name: data.settings.halachic.city_name,
      city_lat: String(data.settings.halachic.city_lat),
      city_lon: String(data.settings.halachic.city_lon),
      tzeit_method: data.settings.halachic.tzeit_method,
      candle_minutes: String(data.settings.halachic.candle_minutes),
    }),
    [data],
  );
  const currentSnapshot = {
    city_name: halachic.city_name,
    city_lat: latText,
    city_lon: lonText,
    tzeit_method: halachic.tzeit_method,
    candle_minutes: candleText,
  };
  const dirty = isDirty(currentSnapshot, serverSnapshot);

  const reset = () => {
    setHalachic(clone(data.settings.halachic));
    setLatText(String(data.settings.halachic.city_lat));
    setLonText(String(data.settings.halachic.city_lon));
    setCandleText(String(data.settings.halachic.candle_minutes));
    setErrors({});
    setError(null);
  };

  const save = async () => {
    const local: Record<string, string> = {};
    if (halachic.city_name.trim().length < 2) local.city_name = 'יש להזין שם עיר';
    const lat = Number(latText);
    const lon = Number(lonText);
    const candle = Number(candleText);
    if (!Number.isFinite(lat) || lat < 29 || lat > 34) local.city_lat = 'קו רוחב חייב להיות בין 29 ל־34';
    if (!Number.isFinite(lon) || lon < 33 || lon > 36) local.city_lon = 'קו אורך חייב להיות בין 33 ל־36';
    if (!Number.isInteger(candle) || candle < 0 || candle > 120) local.candle_minutes = 'יש להזין מספר שלם בין 0 ל־120';
    setErrors(local);
    setError(null);
    if (Object.keys(local).length > 0) {
      setError('יש לבדוק את השדות המסומנים');
      return;
    }
    setSaving(true);
    try {
      await api('/api/admin/settings/halachic', {
        method: 'PATCH',
        body: {
          halachic: {
            city_name: halachic.city_name.trim(),
            city_lat: lat,
            city_lon: lon,
            tzeit_method: halachic.tzeit_method,
            candle_minutes: candle,
          },
        },
      });
      toast.success('הגדרות חישוב זמני ההלכה נשמרו');
      await onReload();
    } catch (err) {
      setErrors(errorFields(err));
      setError(errorMessage(err));
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="settings-section-stack">
      <section className="card">
        <div className="settings-intro">
          <h2 className="card-title">חישוב זמני הלכה</h2>
          <p className="settings-lead">
            מנוע הזמנים מחשב עלות השחר, הנץ החמה, חצות היום, שקיעה וצאת הכוכבים עבור מיקום העיר.
            הזמנים משמשים את כל המניינים שמוגדרים לפי זמן הלכה — בכלל הכללי או בהגדרה פרטנית.
          </p>
        </div>
      </section>

      {error ? <Notice tone="danger" icon={<Info size={18} />}>{error}</Notice> : null}

      <section className="card">
        <div className="form-grid">
          <Field label="שם העיר" error={errors.city_name} required hint="מוצג באתר הציבורי כעיר השירות.">
            <input
              className="input"
              value={halachic.city_name}
              onChange={(e) => setHalachic({ ...halachic, city_name: e.target.value })}
              maxLength={60}
              disabled={saving}
            />
          </Field>
          <Field label="שיטת חישוב צאת הכוכבים" error={errors.tzeit_method} required>
            <select
              className="select"
              value={halachic.tzeit_method}
              onChange={(e) => setHalachic({ ...halachic, tzeit_method: e.target.value as HalachicSettings['tzeit_method'] })}
              disabled={saving}
            >
              {Object.entries(TZEIT_METHOD_LABELS).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </Field>
          <Field label="קו רוחב (Latitude)" error={errors.city_lat} required hint="ערכי רמלה: 31.929" >
            <input
              type="number"
              step="0.0001"
              className="input"
              dir="ltr"
              value={latText}
              onChange={(e) => setLatText(e.target.value)}
              disabled={saving}
            />
          </Field>
          <Field label="קו אורך (Longitude)" error={errors.city_lon} required hint="ערכי רמלה: 34.8665">
            <input
              type="number"
              step="0.0001"
              className="input"
              dir="ltr"
              value={lonText}
              onChange={(e) => setLonText(e.target.value)}
              disabled={saving}
            />
          </Field>
          <Field
            label="הדלקת נרות — דקות לפני השקיעה"
            error={errors.candle_minutes}
            hint="משמש לתצוגת זמן הדלקת נרות בשבתות וחגים בעמודי בתי הכנסת."
          >
            <input
              type="number"
              className="input"
              dir="ltr"
              value={candleText}
              onChange={(e) => setCandleText(e.target.value)}
              min={0}
              max={120}
              disabled={saving}
            />
          </Field>
        </div>
      </section>

      <section className="card settings-info-card">
        <div className="settings-info-grid">
          <div className="settings-info-item">
            <span className="settings-info-icon"><Sunrise size={19} /></span>
            <div>
              <div className="settings-info-title">זמני היום משתנים אוטומטית</div>
              <div className="settings-info-text">הזמנים מחושבים מחדש בכל יום לפי התאריך, המיקום והשיטה שנבחרה — אין צורך לעדכן אותם ידנית.</div>
            </div>
          </div>
          <div className="settings-info-item">
            <span className="settings-info-icon"><Sparkles size={19} /></span>
            <div>
              <div className="settings-info-title">תוספת דקות לכל מניין</div>
              <div className="settings-info-text">כל מניין קובע לעצמו זמן הלכתי ותוספת דקות (למשל צאת הכוכבים + 5), בנפרד מהגדרות העיר.</div>
            </div>
          </div>
        </div>
      </section>

      <SaveBar
        dirty={dirty}
        saving={saving}
        onReset={reset}
        onSave={() => void save()}
        saveLabel="שמירת הגדרות הזמנים"
      />
    </div>
  );
}

/* ========================= Publication policy ========================== */

function PublicationPolicyTab({
  data,
  onReload,
}: {
  data: AdminSettingsPayload;
  onReload: () => Promise<void>;
}) {
  const toast = useToast();
  const [policy, setPolicy] = useState<PublicationPolicy>(() => clone(data.settings.publication_policy));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPolicy(clone(data.settings.publication_policy));
  }, [data]);

  const dirty = isDirty(policy, data.settings.publication_policy);

  const setMode = (role: 'gabai_manager' | 'gabai_regional', type: AnnouncementType, mode: ApprovalMode) => {
    setPolicy((prev) => ({ ...prev, [role]: { ...prev[role], [type]: mode } }));
  };

  const setAll = (role: 'gabai_manager' | 'gabai_regional', mode: ApprovalMode) => {
    setPolicy((prev) => {
      const next = { ...prev[role] };
      for (const type of ANNOUNCEMENT_TYPE_ORDER) next[type] = mode;
      return { ...prev, [role]: next };
    });
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await api('/api/admin/settings/publication-policy', {
        method: 'PATCH',
        body: { publication_policy: policy },
      });
      toast.success('מדיניות הפרסום עודכנה');
      await onReload();
    } catch (err) {
      setError(errorMessage(err));
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const roleCols: Array<'gabai_manager' | 'gabai_regional'> = ['gabai_manager', 'gabai_regional'];

  return (
    <div className="settings-section-stack">
      <section className="card">
        <div className="settings-intro">
          <h2 className="card-title">מי צריך אישור לפני פרסום?</h2>
          <p className="settings-lead">
            קובעים לכל תפקיד ובכל סוג הודעה אם ההודעה מתפרסמת מיד או נשלחת לאישור של מנהל המערכת הראשי.
            המדיניות חלה על יצירה ועריכה של הודעות מרגע השמירה.
          </p>
          <Notice tone="brand" icon={<ShieldCheck size={19} />}>
            הודעות של <strong>מנהל המערכת הראשי</strong> מתפרסמות תמיד מיד, ללא תלות במדיניות כאן.
            רק מנהל המערכת הראשי מאשר או דוחה הודעות שממתינות לאישור.
          </Notice>
        </div>
      </section>

      {error ? <Notice tone="danger" icon={<Info size={18} />}>{error}</Notice> : null}

      <section className="card policy-card">
        <div className="policy-board">
          <div className="policy-board-head">
            <div className="policy-col-type">סוג ההודעה</div>
            {roleCols.map((role) => (
              <div key={role} className="policy-col-role">
                <div className="policy-role-title">{ROLE_LABELS[role]}</div>
                <div className="policy-role-quick">
                  <button type="button" className="link-btn" onClick={() => setAll(role, 'immediate')} disabled={saving}>
                    הכל מיידי
                  </button>
                  <span className="dot-sep" aria-hidden="true">·</span>
                  <button type="button" className="link-btn" onClick={() => setAll(role, 'approval')} disabled={saving}>
                    הכל דורש אישור
                  </button>
                </div>
              </div>
            ))}
          </div>

          {ANNOUNCEMENT_TYPE_ORDER.map((type) => (
            <div key={type} className="policy-board-row">
              <div className="policy-col-type">
                <div className="policy-type-label">{ANNOUNCEMENT_TYPE_LABELS[type]}</div>
              </div>
              {roleCols.map((role) => {
                const mode = policy[role][type];
                return (
                  <div key={role} className="policy-col-role">
                    <div className="approval-toggle" role="group" aria-label={`${ROLE_LABELS[role]} — ${ANNOUNCEMENT_TYPE_LABELS[type]}`}>
                      <button
                        type="button"
                        className={cx('approval-option', mode === 'immediate' && 'is-active is-immediate')}
                        onClick={() => setMode(role, type, 'immediate')}
                        aria-pressed={mode === 'immediate'}
                        disabled={saving}
                      >
                        <Check size={15} />
                        {APPROVAL_LABELS.immediate}
                      </button>
                      <button
                        type="button"
                        className={cx('approval-option', mode === 'approval' && 'is-active is-approval')}
                        onClick={() => setMode(role, type, 'approval')}
                        aria-pressed={mode === 'approval'}
                        disabled={saving}
                      >
                        <Clock3 size={15} />
                        {APPROVAL_LABELS.approval}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </section>

      <section className="card settings-info-card">
        <div className="settings-info-grid">
          <div className="settings-info-item">
            <span className="settings-info-icon"><Megaphone size={19} /></span>
            <div>
              <div className="settings-info-title">הודעה שממתינה לאישור</div>
              <div className="settings-info-text">אינה מוצגת באתר הציבורי עד לאישור מנהל המערכת הראשי. הכותב רואה אותה בלוח הניהול עם סטטוס ״ממתין לאישור״ ויכול לערוך אותה.</div>
            </div>
          </div>
          <div className="settings-info-item">
            <span className="settings-info-icon"><Clock3 size={19} /></span>
            <div>
              <div className="settings-info-title">שינויים עתידיים</div>
              <div className="settings-info-text">שינוי המדיניות כאן משפיע על פרסומים חדשים ועל עריכות עתידיות, ואינו מסיר הודעות שכבר פורסמו.</div>
            </div>
          </div>
        </div>
      </section>

      <SaveBar
        dirty={dirty}
        saving={saving}
        onReset={() => setPolicy(clone(data.settings.publication_policy))}
        onSave={() => void save()}
        saveLabel="שמירת מדיניות הפרסום"
      />
    </div>
  );
}

/* ============================= Assistant =============================== */

const MODEL_SUGGESTIONS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash-lite', 'gemini-2.5-flash'];

function AssistantTab({
  data,
  keys,
  onReload,
  onGoKeys,
}: {
  data: AdminSettingsPayload;
  keys: AiKeyDto[];
  onReload: () => Promise<void>;
  onGoKeys: () => void;
}) {
  const toast = useToast();
  const [assistant, setAssistant] = useState<AssistantSettings>(() => clone(data.settings.assistant));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    setAssistant(clone(data.settings.assistant));
  }, [data]);

  const dirty = isDirty(assistant, data.settings.assistant);
  const usage = data.assistant_usage;
  const activeKeys = keys.filter((k) => k.active).length;
  const totalKeys = keys.length;

  const updateQuestion = (index: number, value: string) => {
    setAssistant((prev) => ({
      ...prev,
      suggested_questions: prev.suggested_questions.map((q, i) => (i === index ? value : q)),
    }));
  };

  const addQuestion = () => {
    setAssistant((prev) => {
      if (prev.suggested_questions.length >= 6) return prev;
      return { ...prev, suggested_questions: [...prev.suggested_questions, ''] };
    });
  };

  const removeQuestion = (index: number) => {
    setAssistant((prev) => ({
      ...prev,
      suggested_questions: prev.suggested_questions.filter((_, i) => i !== index),
    }));
  };

  const save = async () => {
    const local: Record<string, string> = {};
    const model = assistant.model.trim();
    if (!/^[a-zA-Z0-9._-]{2,80}$/.test(model)) {
      local.model = 'שם המודל יכול להכיל אותיות אנגליות, ספרות, נקודה, מקף וקו תחתון בלבד';
    }
    const greeting = assistant.greeting.trim();
    if (greeting.length < 5) local.greeting = 'הודעת הפתיחה קצרה מדי (לפחות 5 תווים)';
    if (greeting.length > 500) local.greeting = 'הודעת הפתיחה ארוכה מדי (עד 500 תווים)';
    const instructions = assistant.instructions.trim();
    if (instructions.length < 10) local.instructions = 'ההנחיות קצרות מדי (לפחות 10 תווים)';
    if (instructions.length > 2000) local.instructions = 'ההנחיות ארוכות מדי (עד 2000 תווים)';
    const questions = assistant.suggested_questions.map((q) => q.trim()).filter(Boolean);
    if (questions.length > 6) local.suggested_questions = 'אפשר להגדיר עד 6 שאלות לדוגמה';
    else if (questions.some((q) => q.length > 120)) local.suggested_questions = 'כל שאלה יכולה להכיל עד 120 תווים';

    const dailyPerIp = Number(assistant.daily_per_ip);
    const dailyGlobal = Number(assistant.daily_global);
    const monthlyGlobal = Number(assistant.monthly_global);
    const maxTokens = Number(assistant.max_output_tokens);
    const temperature = Number(assistant.temperature);
    if (!Number.isInteger(dailyPerIp) || dailyPerIp < 1 || dailyPerIp > 1000) local.daily_per_ip = 'מספר שלם בין 1 ל־1000';
    if (!Number.isInteger(dailyGlobal) || dailyGlobal < 1 || dailyGlobal > 10000) local.daily_global = 'מספר שלם בין 1 ל־10,000';
    if (!Number.isInteger(monthlyGlobal) || monthlyGlobal < 1 || monthlyGlobal > 100000) local.monthly_global = 'מספר שלם בין 1 ל־100,000';
    if (Number.isInteger(dailyGlobal) && Number.isInteger(monthlyGlobal) && monthlyGlobal < dailyGlobal) {
      local.monthly_global = 'המכסה החודשית חייבת להיות גדולה או שווה למכסה היומית';
    }
    if (!Number.isInteger(maxTokens) || maxTokens < 64 || maxTokens > 4096) local.max_output_tokens = 'מספר שלם בין 64 ל־4096';
    if (!Number.isFinite(temperature) || temperature < 0 || temperature > 1.5) local.temperature = 'ערך בין 0 ל־1.5';

    setErrors(local);
    setError(null);
    if (Object.keys(local).length > 0) {
      setError('יש לבדוק את השדות המסומנים');
      return;
    }

    const payload: AssistantSettings = {
      enabled: assistant.enabled,
      fallback_enabled: assistant.fallback_enabled,
      model,
      greeting,
      instructions,
      suggested_questions: questions,
      daily_per_ip: dailyPerIp,
      daily_global: dailyGlobal,
      monthly_global: monthlyGlobal,
      max_output_tokens: maxTokens,
      temperature,
    };

    setSaving(true);
    try {
      await api('/api/admin/settings/assistant', { method: 'PATCH', body: { assistant: payload } });
      toast.success('הגדרות העוזר החכם נשמרו');
      await onReload();
    } catch (err) {
      setErrors(errorFields(err));
      setError(errorMessage(err));
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const usagePercent = (used: number, limit: number) => (limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0);

  return (
    <div className="assistant-settings-grid">
      <div className="settings-section-stack">
        {error ? <Notice tone="danger" icon={<Info size={18} />}>{error}</Notice> : null}

        <section className="card">
          <div className="settings-intro">
            <h2 className="card-title">העוזר החכם לציבור</h2>
            <p className="settings-lead">
              העוזר מאפשר לגולשים לשאול שאלות בשפה חופשית על זמני תפילות ומניינים. הוא מתבסס על
              הנתונים האמיתיים של המערכת ועל חישובי הזמנים ההלכתיים, ואינו ממציא שעות או בתי כנסת.
            </p>
            <div className="settings-toggle-row">
              <Switch
                checked={assistant.enabled}
                onChange={(next) => setAssistant({ ...assistant, enabled: next })}
                label={assistant.enabled ? 'העוזר פעיל ומוצג באתר' : 'העוזר מושבת ואינו מוצג באתר'}
                description="כשהעוזר מושבת, הכפתור הצף, אזור השיחה והזמנה לשימוש בעוזר נעלמים מהאתר הציבורי."
                disabled={saving}
              />
              <Switch
                checked={assistant.fallback_enabled}
                onChange={(next) => setAssistant({ ...assistant, fallback_enabled: next })}
                label="מענה ישיר ללא AI"
                description="אם אין מפתח API פעיל או שה-AI אינו זמין, העוזר יענה מהנתונים האמיתיים של האתר במקום להציג שגיאה."
                disabled={saving}
              />
            </div>
          </div>
        </section>

        <section className="card">
          <h3 className="card-title card-title-sm">מודל ותוכן</h3>
          <div className="form-grid">
            <Field
              label="מודל AI"
              error={errors.model}
              required
              hint="שם המודל ב-Google Gemini API. מומלץ מודל flash-lite מחינם. אפשר לבדוק את החיבור בלשונית מפתחות API."
            >
              <input
                className="input"
                dir="ltr"
                list="assistant-model-options"
                value={assistant.model}
                onChange={(e) => setAssistant({ ...assistant, model: e.target.value })}
                placeholder="gemini-3.5-flash-lite"
                maxLength={80}
                disabled={saving}
              />
              <datalist id="assistant-model-options">
                {MODEL_SUGGESTIONS.map((m) => <option key={m} value={m} />)}
              </datalist>
            </Field>
            <div className="field">
              <div className="field-label">מצב חיבור נוכחי</div>
              <div className="assistant-conn-box">
                <Badge tone={activeKeys > 0 ? 'success' : 'warning'} dot>
                  {activeKeys > 0 ? `${activeKeys} מפתחות פעילים` : 'אין מפתח פעיל'}
                </Badge>
                <span>{totalKeys > 0 ? `מתוך ${totalKeys} מפתחות שמורים` : 'טרם הוגדר מפתח API'}</span>
                <button type="button" className="link-btn" onClick={onGoKeys}>ניהול מפתחות</button>
              </div>
            </div>

            <Field
              label="הודעת פתיחה"
              error={errors.greeting}
              required
              className="form-span-2"
              hint="הטקסט הראשון שהגולש רואה בפתיחת הצ'אט (5–500 תווים)."
            >
              <textarea
                className="textarea"
                rows={2}
                value={assistant.greeting}
                onChange={(e) => setAssistant({ ...assistant, greeting: e.target.value })}
                maxLength={500}
                disabled={saving}
              />
            </Field>

            <Field
              label="הנחיות התנהגות למודל"
              error={errors.instructions}
              required
              className="form-span-2"
              hint="איך העוזר יענה: סגנון, אורך ואופי התשובות. ההנחיות נשלחות למודל יחד עם נתוני התפילות האמיתיים (10–2000 תווים)."
            >
              <textarea
                className="textarea"
                rows={4}
                value={assistant.instructions}
                onChange={(e) => setAssistant({ ...assistant, instructions: e.target.value })}
                maxLength={2000}
                disabled={saving}
              />
            </Field>

            <div className="field form-span-2">
              <div className="field-label">שאלות לדוגמה להצעה לגולשים</div>
              <div className="field-hint">עד 6 שאלות שמוצגות ככפתורי הצעה מהירה בפתיחת השיחה. אפשר להשאיר ריק להסתמך על שאלות המערכת.</div>
              {errors.suggested_questions ? <div className="field-error" role="alert">{errors.suggested_questions}</div> : null}
              <div className="suggested-list">
                {assistant.suggested_questions.map((q, index) => (
                  <div key={index} className="suggested-row">
                    <span className="suggested-num">{index + 1}</span>
                    <input
                      className="input"
                      value={q}
                      onChange={(e) => updateQuestion(index, e.target.value)}
                      placeholder="לדוגמה: מתי יש ערבית עכשיו באזור שלי?"
                      maxLength={120}
                      disabled={saving}
                    />
                    <button
                      type="button"
                      className="icon-btn icon-btn-danger"
                      onClick={() => removeQuestion(index)}
                      aria-label="הסרת שאלה"
                      disabled={saving}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))}
                {assistant.suggested_questions.length === 0 ? (
                  <div className="suggested-empty">לא הוגדרו שאלות לדוגמה. אפשר להוסיף שאלה או להשאיר כך.</div>
                ) : null}
              </div>
              <div>
                <Button
                  variant="soft"
                  size="sm"
                  icon={<Plus size={15} />}
                  onClick={addQuestion}
                  disabled={saving || assistant.suggested_questions.length >= 6}
                >
                  הוספת שאלה לדוגמה
                </Button>
                <span className="suggested-counter">{assistant.suggested_questions.length}/6</span>
              </div>
            </div>
          </div>
        </section>

        <section className="card">
          <h3 className="card-title card-title-sm">מכסות ואיכות התשובה</h3>
          <p className="settings-lead settings-lead-sm">
            המכסות נאכפות בשרת ומגנות על השימוש בשירות ה-AI. הן נפרדות ממכסות Google AI Studio.
          </p>
          <div className="form-grid">
            <Field label="מכסה יומית לגולש" error={errors.daily_per_ip} required hint="כמה שאלות מותר לכל גולש ביום (לפי כתובת IP)">
              <input
                type="number"
                className="input"
                dir="ltr"
                min={1}
                max={1000}
                value={assistant.daily_per_ip}
                onChange={(e) => setAssistant({ ...assistant, daily_per_ip: Number(e.target.value) })}
                disabled={saving}
              />
            </Field>
            <Field label="מכסה יומית כללית" error={errors.daily_global} required hint="מספר השאלות המקסימלי באתר ביום">
              <input
                type="number"
                className="input"
                dir="ltr"
                min={1}
                max={10000}
                value={assistant.daily_global}
                onChange={(e) => setAssistant({ ...assistant, daily_global: Number(e.target.value) })}
                disabled={saving}
              />
            </Field>
            <Field label="מכסה חודשית כללית" error={errors.monthly_global} required hint="מספר השאלות המקסימלי באתר בחודש (חייב להיות ≥ המכסה היומית)">
              <input
                type="number"
                className="input"
                dir="ltr"
                min={1}
                max={100000}
                value={assistant.monthly_global}
                onChange={(e) => setAssistant({ ...assistant, monthly_global: Number(e.target.value) })}
                disabled={saving}
              />
            </Field>
            <Field label="אורך תשובה מרבי (טוקנים)" error={errors.max_output_tokens} required hint="בין 64 ל־4096. תשובות ארוכות מדי איטיות ויקרות יותר.">
              <input
                type="number"
                className="input"
                dir="ltr"
                min={64}
                max={4096}
                value={assistant.max_output_tokens}
                onChange={(e) => setAssistant({ ...assistant, max_output_tokens: Number(e.target.value) })}
                disabled={saving}
              />
            </Field>
            <Field label="יצירתיות (temperature)" error={errors.temperature} required hint="בין 0 ל־1.5. ערך נמוך (0.2) מתאים לתשובות מדויקות ועובדתיות.">
              <input
                type="number"
                step="0.05"
                className="input"
                dir="ltr"
                min={0}
                max={1.5}
                value={assistant.temperature}
                onChange={(e) => setAssistant({ ...assistant, temperature: Number(e.target.value) })}
                disabled={saving}
              />
            </Field>
          </div>
        </section>

        <SaveBar
          dirty={dirty}
          saving={saving}
          onReset={() => setAssistant(clone(data.settings.assistant))}
          onSave={() => void save()}
          saveLabel="שמירת הגדרות העוזר"
        />
      </div>

      <aside className="settings-assistant-side">
        <section className="card usage-card">
          <h3 className="card-title card-title-sm">שימוש בעוזר</h3>
          <div className="usage-stat">
            <div className="usage-stat-head">
              <span>היום</span>
              <strong>{usage.today_requests} <small>/ {usage.today_global_limit}</small></strong>
            </div>
            <div className="usage-bar">
              <span style={{ width: `${usagePercent(usage.today_requests, usage.today_global_limit)}%` }} />
            </div>
            <div className="usage-stat-foot">{usage.today_tokens.toLocaleString('he-IL')} טוקנים היום</div>
          </div>
          <div className="usage-stat">
            <div className="usage-stat-head">
              <span>החודש</span>
              <strong>{usage.month_requests} <small>/ {usage.monthly_global_limit}</small></strong>
            </div>
            <div className="usage-bar">
              <span style={{ width: `${usagePercent(usage.month_requests, usage.monthly_global_limit)}%` }} />
            </div>
            <div className="usage-stat-foot">{usage.month_tokens.toLocaleString('he-IL')} טוקנים החודש</div>
          </div>
          <div className="usage-meta">
            <div><span>מכסה יומית לגולש</span><strong>{usage.daily_per_ip_limit}</strong></div>
            <div><span>מודל פעיל</span><strong dir="ltr">{data.settings.assistant.model}</strong></div>
            <div><span>מצב</span><strong>{data.settings.assistant.enabled ? 'פעיל' : 'מושבת'}</strong></div>
          </div>
        </section>

        {activeKeys === 0 ? (
          <div className="card assistant-warn-card">
            <div className="assistant-warn-icon" aria-hidden="true"><AlertTriangle size={20} /></div>
            <h3 className="card-title card-title-sm">לא הוגדר מפתח API פעיל</h3>
            <p className="settings-lead settings-lead-sm">
              {data.settings.assistant.fallback_enabled
                ? 'העוזר יפעל במצב ישיר: ישיב תשובות מדויקות מתוך נתוני התפילות של האתר, ללא ניסוח חכם של מודל AI.'
                : 'העוזר לא יוכל להשיב כרגע, כי המענה הישיר כבוי בהגדרות.'}
            </p>
            <Button variant="secondary" icon={<KeyRound size={16} />} onClick={onGoKeys} fullWidth>
              לניהול מפתחות API
            </Button>
          </div>
        ) : (
          <div className="card assistant-ok-card">
            <div className="assistant-ok-icon" aria-hidden="true"><CheckCircle2 size={20} /></div>
            <div>
              <div className="card-title card-title-sm">החיבור ל-AI מוכן</div>
              <p className="settings-lead settings-lead-sm">
                {activeKeys} מפתחות פעילים{data.settings.assistant.enabled ? ' והעוזר זמין לציבור.' : ', אך העוזר כבוי כרגע בהגדרות.'}
              </p>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}

/* ================================ Keys ================================= */

function KeysTab({
  keys,
  encryptionConfigured,
  onKeysChanged,
  onReload,
  model,
}: {
  keys: AiKeyDto[];
  encryptionConfigured: boolean;
  onKeysChanged: (keys: AiKeyDto[]) => void;
  onReload: () => Promise<void>;
  model: string;
}) {
  const toast = useToast();
  const labelId = useId();
  const keyId = useId();
  const [label, setLabel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [adding, setAdding] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, { ok: boolean; detail: string; latency_ms?: number; model?: string }>>({});
  const [busyToggleId, setBusyToggleId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AiKeyDto | null>(null);
  const [deleting, setDeleting] = useState(false);

  const addKey = async (e: FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    const cleanLabel = label.trim();
    const cleanKey = apiKey.trim();
    if (cleanLabel.length < 2) local.label = 'יש להזין תווית למפתח (לפחות 2 תווים)';
    if (cleanKey.length < 20) local.key = 'המפתח קצר מדי — יש להדביק את המפתח המלא מ-Google AI Studio';
    if (/\s/.test(cleanKey)) local.key = 'המפתח אינו יכול להכיל רווחים';
    setErrors(local);
    setFormError(null);
    if (Object.keys(local).length > 0) return;
    setAdding(true);
    try {
      const res = await api<{ ok: true; id: string; keys: AiKeyDto[] }>('/api/admin/ai-keys', {
        method: 'POST',
        body: { label: cleanLabel, key: cleanKey },
      });
      onKeysChanged(res.keys);
      setLabel('');
      setApiKey('');
      setShowKey(false);
      toast.success('המפתח הוצפן ונשמר בהצלחה');
    } catch (err) {
      setErrors(errorFields(err));
      setFormError(errorMessage(err));
    } finally {
      setAdding(false);
    }
  };

  const toggleActive = async (key: AiKeyDto) => {
    setBusyToggleId(key.id);
    try {
      const res = await api<{ ok: true; keys: AiKeyDto[] }>(`/api/admin/ai-keys/${key.id}`, {
        method: 'PATCH',
        body: { active: !key.active },
      });
      onKeysChanged(res.keys);
      toast.success(key.active ? `המפתח ״${key.label}״ הושבת` : `המפתח ״${key.label}״ הופעל`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusyToggleId(null);
    }
  };

  const testKey = async (key: AiKeyDto) => {
    setTestingId(key.id);
    try {
      const res = await api<{ ok: boolean; detail: string; latency_ms: number; model: string }>(
        `/api/admin/ai-keys/${key.id}/test`,
        { method: 'POST', body: {} },
      );
      setTestResults((prev) => ({
        ...prev,
        [key.id]: { ok: res.ok, detail: res.detail, latency_ms: res.latency_ms, model: res.model },
      }));
      if (res.ok) toast.success(`החיבור למודל ${res.model} תקין`);
      else toast.error(res.detail);
      await onReload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setTestingId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await api<{ ok: true; keys: AiKeyDto[] }>(`/api/admin/ai-keys/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      onKeysChanged(res.keys);
      setTestResults((prev) => {
        const next = { ...prev };
        delete next[deleteTarget.id];
        return next;
      });
      toast.success(`המפתח ״${deleteTarget.label}״ נמחק`);
      setDeleteTarget(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="settings-section-stack">
      <section className="card">
        <div className="settings-intro">
          <h2 className="card-title">מפתחות Google AI Studio</h2>
          <p className="settings-lead">
            כדי שהעוזר החכם ינסח תשובות בשפה טבעית, יש להוסיף מפתח API חינמי מ-Google AI Studio.
            אפשר להוסיף כמה מפתחות (עד 10). המערכת משתמשת במפתח הפעיל הראשון ובעת תקלה או מיצוי
            מכסה עוברת אוטומטית למפתח הבא — בלי שהגולש ירגיש.
          </p>
          <div className="keys-intro-actions">
            <a
              href="https://aistudio.google.com/app/apikey"
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary"
            >
              <ExternalLink size={16} />
              <span className="btn-label">קבלת מפתח חינמי ב-Google AI Studio</span>
            </a>
            <span className="keys-model-note">המודל שנבדק: <strong dir="ltr">{model}</strong></span>
          </div>
        </div>
      </section>

      {!encryptionConfigured ? (
        <Notice tone="danger" icon={<AlertTriangle size={19} />}>
          <strong>מפתח ההצפנה של השרת אינו מוגדר.</strong> יש להגדיר את המשתנה{' '}
          <code>SETTINGS_ENCRYPTION_KEY</code> בסביבת השרת (למשל דרך Sites → Secrets), לפרוס מחדש ואז לחזור לכאן.
          עד אז לא ניתן לשמור מפתחות AI, והעוזר עונה במצב ישיר מנתוני האתר בלבד.
        </Notice>
      ) : null}

      <section className="card">
        <h3 className="card-title card-title-sm">הוספת מפתח חדש</h3>
        <form className="add-key-form" onSubmit={addKey}>
          {formError ? <Notice tone="danger" icon={<Info size={18} />}>{formError}</Notice> : null}
          <div className="form-grid">
            <Field label="שם המפתח (לזיהוי)" error={errors.label} htmlFor={labelId} required hint="לדוגמה: מפתח ראשי, מפתח גיבוי">
              <input
                id={labelId}
                className="input"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="מפתח ראשי"
                maxLength={40}
                disabled={adding || !encryptionConfigured}
              />
            </Field>
            <Field label="מפתח API" error={errors.key} htmlFor={keyId} required hint="מתחיל ב-AIza… אפשר להדביק אותו ישירות מ-Google AI Studio.">
              <div className="password-wrap">
                <input
                  id={keyId}
                  type={showKey ? 'text' : 'password'}
                  className="input password-input"
                  dir="ltr"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="AIza..."
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={300}
                  disabled={adding || !encryptionConfigured}
                />
                <button
                  type="button"
                  className="password-toggle"
                  onClick={() => setShowKey((v) => !v)}
                  aria-label={showKey ? 'הסתרת המפתח' : 'הצגת המפתח'}
                  disabled={adding || !encryptionConfigured}
                >
                  {showKey ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </Field>
          </div>
          <div className="add-key-actions">
            <div className="key-security-note">
              <ShieldCheck size={15} />
              <span>המפתח מוצפן ב-AES-GCM בשרת ואינו נשמר כטקסט גלוי ואינו מוצג שוב במלואו.</span>
            </div>
            <Button
              type="submit"
              icon={<Plus size={17} />}
              loading={adding}
              disabled={!encryptionConfigured}
            >
              הוספת מפתח
            </Button>
          </div>
        </form>
      </section>

      {keys.length === 0 ? (
        <div className="card card-flat">
          <EmptyState
            icon={<KeyRound size={27} />}
            title="אין עדיין מפתחות API"
            text="הוסיפו מפתח ראשון מ-Google AI Studio כדי להפעיל מענה חכם בעוזר. עד אז העוזר ממשיך לעבוד במצב ישיר מתוך נתוני האתר."
          />
        </div>
      ) : (
        <div className="ai-keys-list">
          {keys.map((key, index) => {
            const result = testResults[key.id];
            return (
              <article key={key.id} className={cx('ai-key-card', !key.active && 'is-inactive')}>
                <div className="ai-key-head">
                  <span className="ai-key-icon" aria-hidden="true"><KeyRound size={19} /></span>
                  <div className="ai-key-title-wrap">
                    <div className="ai-key-title-row">
                      <h3 className="ai-key-label">{key.label}</h3>
                      <span className="ai-key-order">מפתח {index + 1}</span>
                      {key.active ? <Badge tone="success" dot>פעיל</Badge> : <Badge tone="neutral" dot>מושבת</Badge>}
                    </div>
                    <div className="ai-key-masked" dir="ltr">{key.masked}</div>
                  </div>
                  <div className="ai-key-head-actions">
                    <div className="ai-key-switch">
                      <Switch
                        checked={key.active}
                        onChange={() => void toggleActive(key)}
                        disabled={busyToggleId === key.id || testingId === key.id}
                        ariaLabel={key.active ? `השבתת המפתח ${key.label}` : `הפעלת המפתח ${key.label}`}
                        label=""
                      />
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      icon={<Check size={15} />}
                      loading={testingId === key.id}
                      onClick={() => void testKey(key)}
                    >
                      בדיקת חיבור
                    </Button>
                    <button
                      type="button"
                      className="icon-btn icon-btn-danger"
                      onClick={() => setDeleteTarget(key)}
                      title="מחיקת מפתח"
                      aria-label={`מחיקת ${key.label}`}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>

                <div className="ai-key-stats">
                  <div className="key-stat">
                    <span className="key-stat-value">{key.usage_count}</span>
                    <span className="key-stat-label">שימוש</span>
                  </div>
                  <div className="key-stat">
                    <span className="key-stat-value key-stat-ok">{key.success_count}</span>
                    <span className="key-stat-label">הצלחות</span>
                  </div>
                  <div className="key-stat">
                    <span className="key-stat-value key-stat-fail">{key.failure_count}</span>
                    <span className="key-stat-label">כשלונות</span>
                  </div>
                  <div className="key-stat key-stat-wide">
                    <span className="key-stat-label">שימוש אחרון</span>
                    <span className="key-stat-text">
                      {key.last_used_at ? `${timeAgo(key.last_used_at)} · ${formatDateTime(key.last_used_at, true)}` : 'טרם נוצלה'}
                    </span>
                  </div>
                </div>

                {key.last_error ? (
                  <div className="ai-key-error">
                    <AlertTriangle size={15} />
                    <span><strong>שגיאה אחרונה:</strong> {key.last_error}</span>
                  </div>
                ) : null}

                {result ? (
                  <div className={cx('ai-key-test', result.ok ? 'is-ok' : 'is-fail')} role="status">
                    {result.ok ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                    <span>
                      {result.detail}
                      {result.model ? <> · מודל <span dir="ltr">{result.model}</span></> : null}
                      {typeof result.latency_ms === 'number' ? <> · {result.latency_ms} מ״ש</> : null}
                    </span>
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}

      <div className="tab-foot-note">
        <Info size={15} />
        <span>
          בדיקת חיבור שולחת בקשה קצרה למודל המוגדר בלשונית עוזר AI. מפתח שמחזיר שגיאת מכסה (429) ייחשב
          כשלון וידולג אוטומטית למפתח הבא בשימוש אמיתי. אפשר להשבית מפתח בלי למחוק אותו.
        </span>
      </div>

      <ConfirmDialog
        open={!!deleteTarget}
        title="מחיקת מפתח API"
        message={
          <>
            למחוק את המפתח <strong>״{deleteTarget?.label}״</strong> ({deleteTarget?.masked})?
            <br />
            הפעולה אינה ניתנת לביטול. אם זהו המפתח הפעיל האחרון, העוזר יעבור למענה ישיר מתוך נתוני האתר.
          </>
        }
        confirmLabel="מחיקת המפתח"
        loading={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => (!deleting ? setDeleteTarget(null) : undefined)}
      />
    </div>
  );
}

/* ============================ Settings page ============================= */

function SettingsSkeleton() {
  return (
    <div className="admin-page">
      <SkeletonBlock height={58} className="sk-w40" />
      <div className="settings-layout" style={{ marginTop: 24 }}>
        <SkeletonBlock height={330} className="sk-rounded-lg" />
        <SkeletonBlock height={480} className="sk-rounded-lg" />
      </div>
    </div>
  );
}

export default function SettingsPage() {
  useOutletContext<AdminOutletContext>();
  const [searchParams, setSearchParams] = useSearchParams();
  const [data, setData] = useState<AdminSettingsPayload | null>(null);
  const [keys, setKeys] = useState<AiKeyDto[]>([]);
  const [encryptionConfigured, setEncryptionConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [settingsRes, keysRes] = await Promise.all([
      api<AdminSettingsPayload>('/api/admin/settings'),
      api<{ keys: AiKeyDto[]; encryption_configured: boolean }>('/api/admin/ai-keys'),
    ]);
    setData(settingsRes);
    setKeys(keysRes.keys);
    setEncryptionConfigured(keysRes.encryption_configured);
  }, []);

  const reload = useCallback(async () => {
    try {
      await load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [load]);

  useEffect(() => {
    setLoading(true);
    setError(null);
    load()
      .catch((err) => setError(errorMessage(err)))
      .finally(() => setLoading(false));
  }, [load]);

  const rawTab = searchParams.get('tab');
  const tab: SettingsTab = (['prayer', 'halachic', 'publication', 'assistant', 'keys'] as SettingsTab[]).includes(rawTab as SettingsTab)
    ? (rawTab as SettingsTab)
    : 'prayer';

  const setTab = (next: SettingsTab) => {
    const nextParams = new URLSearchParams(searchParams);
    if (next === 'prayer') nextParams.delete('tab');
    else nextParams.set('tab', next);
    setSearchParams(nextParams, { replace: true });
  };

  if (loading && !data) {
    return <SettingsSkeleton />;
  }

  if (error && !data) {
    return (
      <div className="admin-page">
        <ErrorPanel message={error} onRetry={() => void reload()} />
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="admin-page settings-page">
      <PageHeader
        eyebrow={<><SettingsIcon /> ניהול מערכת</>}
        title="הגדרות מערכת"
        subtitle="שליטה מלאה בכללי המערכת: ברירות מחדל לזמני תפילות, חישוב זמני הלכה, מדיניות פרסום ועוזר AI — הכול מממשק אחד, ללא שינוי בקוד."
      />

      <div className="settings-layout">
        <aside className="settings-nav-card">
          <div className="settings-nav-title">נושאי הגדרה</div>
          <nav className="settings-nav" aria-label="נושאי הגדרות">
            {SETTINGS_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                className={cx('settings-nav-item', tab === t.key && 'is-active')}
                onClick={() => setTab(t.key)}
                aria-current={tab === t.key ? 'page' : undefined}
              >
                <span className="settings-nav-icon" aria-hidden="true">{t.icon}</span>
                <span className="settings-nav-label">
                  <span className="settings-nav-full">{t.label}</span>
                  <span className="settings-nav-short">{t.short}</span>
                </span>
                {t.key === 'assistant' && !data.settings.assistant.enabled ? (
                  <span className="settings-nav-flag">מושבת</span>
                ) : null}
                {t.key === 'keys' ? (
                  <span className="settings-nav-count">{keys.filter((k) => k.active).length}</span>
                ) : null}
              </button>
            ))}
          </nav>
          <div className="settings-nav-foot">
            <ShieldCheck size={15} />
            <span>רק מנהל המערכת הראשי יכול לשנות הגדרות אלו. כל שינוי מתועד ביומן המערכת.</span>
          </div>
        </aside>

        <div className="settings-main">
          {tab === 'prayer' ? <PrayerDefaultsTab data={data} onReload={reload} /> : null}
          {tab === 'halachic' ? <HalachicTab data={data} onReload={reload} /> : null}
          {tab === 'publication' ? <PublicationPolicyTab data={data} onReload={reload} /> : null}
          {tab === 'assistant' ? (
            <AssistantTab
              data={data}
              keys={keys}
              onReload={reload}
              onGoKeys={() => setTab('keys')}
            />
          ) : null}
          {tab === 'keys' ? (
            <KeysTab
              keys={keys}
              encryptionConfigured={encryptionConfigured}
              onKeysChanged={setKeys}
              onReload={reload}
              model={data.settings.assistant.model}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

function SettingsIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 8.9 19.3a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.7 8.9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9.1a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.01a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1.03Z" />
    </svg>
  );
}
