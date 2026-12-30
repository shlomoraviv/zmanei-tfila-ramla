import { useEffect, useId, useState, type FormEvent } from 'react';
import {
  CalendarDays,
  CalendarX2,
  Clock3,
  Info,
  Pencil,
  Plus,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  OVERRIDE_KIND_LABELS,
  TEFILLAH_LABELS,
  TEFILLAH_ORDER,
  type OverrideKind,
  type Tefillah,
} from '../../../shared/constants';
import type { AdminOverride, AdminShulDetail, TimeSpec } from '../../../shared/types';
import { describeTimeSpec, emptyTimeSpec } from '../../../shared/timeSpec';
import { api, errorFields, errorMessage } from '../../lib/api';
import {
  cx,
  formatDateOnly,
  formatDateTime,
  formatRange,
} from '../../lib/format';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  Modal,
  Notice,
  useToast,
} from '../../components/ui';
import { TimeSpecEditor } from '../../components/TimeSpecEditor';
import { timeSpecFromOverride } from './types';

const KIND_SHORT: Record<OverrideKind, string> = {
  change: 'שינוי זמן',
  cancel: 'ביטול מניין',
  add: 'מניין חד־פעמי',
};

function KindIcon({ kind }: { kind: OverrideKind }) {
  if (kind === 'cancel') return <CalendarX2 size={17} />;
  if (kind === 'add') return <Plus size={17} />;
  return <Clock3 size={17} />;
}

interface OverrideFormState {
  kind: OverrideKind;
  target_minyan_id: string;
  start_date: string;
  end_date: string;
  tefillah: Tefillah;
  label: string;
  spec: TimeSpec;
  note: string;
}

interface OverrideModalProps {
  open: boolean;
  onClose: () => void;
  shul: AdminShulDetail;
  today: string;
  override: AdminOverride | null;
  onSaved: () => Promise<void> | void;
}

function OverrideModal({ open, onClose, shul, today, override, onSaved }: OverrideModalProps) {
  const formId = useId();
  const toast = useToast();
  const [form, setForm] = useState<OverrideFormState>({
    kind: 'change',
    target_minyan_id: '',
    start_date: today,
    end_date: today,
    tefillah: 'shacharit',
    label: '',
    spec: { kind: 'fixed', fixed_time: '08:00', anchor: null, offset_min: 0 },
    note: '',
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setErrors({});
    setSaving(false);
    if (override) {
      setForm({
        kind: override.kind,
        target_minyan_id: override.target_minyan_id ?? '',
        start_date: override.start_date,
        end_date: override.end_date,
        tefillah: override.tefillah ?? 'shacharit',
        label: override.label ?? '',
        spec: override.kind === 'cancel' ? emptyTimeSpec() : timeSpecFromOverride(override),
        note: override.note ?? '',
      });
    } else {
      const firstMinyan = shul.minyanim[0];
      setForm({
        kind: 'change',
        target_minyan_id: firstMinyan?.id ?? '',
        start_date: today,
        end_date: today,
        tefillah: firstMinyan?.tefillah ?? 'shacharit',
        label: '',
        spec: { kind: 'fixed', fixed_time: '08:00', anchor: null, offset_min: 0 },
        note: '',
      });
    }
  }, [open, override, shul.minyanim, today]);

  const setKind = (kind: OverrideKind) => {
    setForm((f) => ({ ...f, kind }));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const local: Record<string, string> = {};
    if (!form.start_date) local.start_date = 'יש לבחור תאריך התחלה';
    if (!form.end_date) local.end_date = 'יש לבחור תאריך סיום';
    if (form.start_date && form.end_date && form.end_date < form.start_date) {
      local.end_date = 'תאריך הסיום חייב להיות אחרי תאריך ההתחלה';
    }
    if (form.start_date && form.end_date && form.end_date >= form.start_date) {
      const days = Math.round((Date.parse(`${form.end_date}T12:00:00Z`) - Date.parse(`${form.start_date}T12:00:00Z`)) / 86400000) + 1;
      if (days > 90) local.end_date = 'חריגה יכולה להשתרע על פני 90 ימים לכל היותר';
    }
    if (form.kind !== 'add' && !form.target_minyan_id) {
      local.target_minyan_id = 'יש לבחור את המניין שעבורו נוצרת החריגה';
    }
    if (form.kind === 'add') {
      const clean = form.label.trim();
      if (clean.length < 2) local.label = 'יש להזין שם למניין החד־פעמי';
    }
    if (form.kind !== 'cancel') {
      if (form.spec.kind === 'fixed' && !form.spec.fixed_time) local.time = 'יש להזין שעה';
      if (form.spec.kind === 'halachic' && !form.spec.anchor) local.time = 'יש לבחור זמן הלכתי';
    }
    setErrors(local);
    setFormError(null);
    if (Object.keys(local).length > 0) {
      setFormError('יש לבדוק את השדות המסומנים');
      return;
    }

    const payload = {
      kind: form.kind,
      target_minyan_id: form.kind === 'add' ? null : form.target_minyan_id,
      start_date: form.start_date,
      end_date: form.end_date,
      tefillah: form.kind === 'add' ? form.tefillah : null,
      label: form.kind === 'add' ? form.label.trim().replace(/\s+/g, ' ') : null,
      time_kind: form.kind === 'cancel' ? 'fixed' : form.spec.kind,
      fixed_time: form.kind === 'cancel' ? null : form.spec.fixed_time,
      anchor: form.kind === 'cancel' ? null : form.spec.anchor,
      offset_min: form.kind === 'cancel' ? 0 : Number(form.spec.offset_min) || 0,
      note: form.note.trim(),
    };

    setSaving(true);
    try {
      if (override) {
        await api(`/api/admin/overrides/${override.id}`, { method: 'PATCH', body: payload });
        toast.success('החריגה עודכנה בהצלחה');
      } else {
        await api(`/api/admin/shuls/${shul.id}/overrides`, { method: 'POST', body: payload });
        toast.success('החריגה נוספה בהצלחה');
      }
      await onSaved();
      onClose();
    } catch (err) {
      setErrors(errorFields(err));
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const minyanOptions = TEFILLAH_ORDER.map((t) => ({
    tefillah: t,
    items: shul.minyanim.filter((m) => m.tefillah === t),
  })).filter((g) => g.items.length > 0);

  return (
    <Modal
      open={open}
      onClose={() => (!saving ? onClose() : undefined)}
      title={override ? 'עריכת חריגה חד־פעמית' : 'הוספת חריגה חד־פעמית'}
      subtitle="החריגה חלה רק על התאריכים שנבחרו ואינה משנה את הלוח הקבוע."
      icon={<CalendarDays size={20} />}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>ביטול</Button>
          <Button type="submit" form={formId} loading={saving} icon={<Plus size={17} />}>
            {override ? 'שמירת השינויים' : 'שמירת החריגה'}
          </Button>
        </>
      }
    >
      <form id={formId} className="override-form" onSubmit={submit}>
        {formError ? (
          <Notice tone="danger" icon={<Info size={18} />}>{formError}</Notice>
        ) : null}

        <div className="field">
          <div className="field-label">סוג החריגה</div>
          <div className="choice-grid choice-grid-3">
            {(['change', 'cancel', 'add'] as OverrideKind[]).map((kind) => (
              <button
                key={kind}
                type="button"
                className={cx('choice-card choice-card-compact', form.kind === kind && 'is-active')}
                onClick={() => setKind(kind)}
                aria-pressed={form.kind === kind}
                disabled={saving}
              >
                <span className="choice-card-icon"><KindIcon kind={kind} /></span>
                <span className="choice-card-body">
                  <span className="choice-card-title">{KIND_SHORT[kind]}</span>
                  <span className="choice-card-text">{OVERRIDE_KIND_LABELS[kind]}</span>
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="form-grid">
          {form.kind === 'add' ? (
            <>
              <Field label="סוג התפילה" error={errors.tefillah} required>
                <select
                  className="select"
                  value={form.tefillah}
                  onChange={(e) => setForm({ ...form, tefillah: e.target.value as Tefillah })}
                  disabled={saving}
                >
                  {TEFILLAH_ORDER.map((t) => <option key={t} value={t}>{TEFILLAH_LABELS[t]}</option>)}
                </select>
              </Field>
              <Field label="שם המניין החד־פעמי" error={errors.label} required>
                <input
                  className="input"
                  value={form.label}
                  onChange={(e) => setForm({ ...form, label: e.target.value })}
                  placeholder="לדוגמה: מניין מיוחד לשמחה"
                  maxLength={60}
                  disabled={saving}
                />
              </Field>
            </>
          ) : (
            <Field label="המניין שעבורו נוצרת החריגה" error={errors.target_minyan_id} required className="form-span-2">
              {shul.minyanim.length === 0 ? (
                <Notice tone="warning" icon={<Info size={18} />}>
                  אין מניינים בבית הכנסת הזה, ולכן אי אפשר להגדיר חריגה למניין קיים. אפשר להוסיף מניין בלשונית
                  ״זמנים ומניינים״.
                </Notice>
              ) : (
                <select
                  className="select"
                  value={form.target_minyan_id}
                  onChange={(e) => setForm({ ...form, target_minyan_id: e.target.value })}
                  disabled={saving}
                >
                  <option value="">בחירת מניין…</option>
                  {minyanOptions.map((group) => (
                    <optgroup key={group.tefillah} label={TEFILLAH_LABELS[group.tefillah]}>
                      {group.items.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}{m.active ? '' : ' (מושבת)'}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              )}
            </Field>
          )}

          <Field label="מתאריך" error={errors.start_date} required>
            <input
              type="date"
              className="input"
              dir="ltr"
              value={form.start_date}
              onChange={(e) => setForm({ ...form, start_date: e.target.value })}
              disabled={saving}
              required
            />
          </Field>
          <Field label="עד תאריך (כולל)" error={errors.end_date} required>
            <input
              type="date"
              className="input"
              dir="ltr"
              value={form.end_date}
              onChange={(e) => setForm({ ...form, end_date: e.target.value })}
              disabled={saving}
              required
            />
          </Field>
        </div>

        {form.kind === 'cancel' ? (
          <div className="cancel-info">
            <CalendarX2 size={18} />
            <span>בתאריכים שנבחרו המניין <strong>{shul.minyanim.find((m) => m.id === form.target_minyan_id)?.label ?? 'הנבחר'}</strong> לא יתקיים, והוא לא יוצג לציבור. שאר הלוח נשאר ללא שינוי.</span>
          </div>
        ) : (
          <div className="field">
            <div className="field-label">{form.kind === 'add' ? 'שעת המניין החד־פעמי' : 'השעה החדשה למניין'}</div>
            <TimeSpecEditor
              value={form.spec}
              onChange={(spec) => setForm({ ...form, spec })}
              disabled={saving}
            />
            {errors.time ? <div className="field-error" role="alert">{errors.time}</div> : null}
            <div className="field-hint">אפשר לקבוע שעה קבועה או זמן הלכה (עלות השחר, הנץ, שקיעה, צאת הכוכבים) עם תוספת דקות.</div>
          </div>
        )}

        <Field label="הערה פנימית / הסבר (אופציונלי)" error={errors.note} hint="ההערה תוצג לציבור ליד התפילה החריגה, ולכן כדאי לנסח אותה בצורה ברורה.">
          <textarea
            className="textarea"
            rows={2}
            value={form.note}
            onChange={(e) => setForm({ ...form, note: e.target.value })}
            placeholder="לדוגמה: עקב שמחה בבית הכנסת, או: מניין מיוחד לערב יום טוב"
            maxLength={300}
            disabled={saving}
          />
        </Field>
      </form>
    </Modal>
  );
}

interface OverridesTabProps {
  shul: AdminShulDetail;
  today: string;
  onChanged: () => Promise<void> | void;
}

export function OverridesTab({ shul, today, onChanged }: OverridesTabProps) {
  const toast = useToast();
  const canEdit = shul.permissions.can_edit_times;
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<AdminOverride | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminOverride | null>(null);
  const [deleting, setDeleting] = useState(false);

  const openCreate = () => {
    setEditing(null);
    setModalOpen(true);
  };

  const openEdit = (ov: AdminOverride) => {
    setEditing(ov);
    setModalOpen(true);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/api/admin/overrides/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success('החריגה נמחקה');
      setDeleteTarget(null);
      await onChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const overrides = [...shul.overrides].sort((a, b) => {
    if (a.active_today !== b.active_today) return a.active_today ? -1 : 1;
    return a.start_date.localeCompare(b.start_date);
  });

  return (
    <div className="tab-panel">
      {!canEdit ? (
        <Notice tone="warning" icon={<ShieldAlert size={19} />} className="tab-notice">
          אין לך הרשאת עריכת זמני תפילות עבור בית הכנסת הזה, ולכן אין באפשרותך להוסיף או לערוך חריגים.
        </Notice>
      ) : null}

      <div className="tab-intro">
        <div>
          <h2 className="tab-title">שינויים חד־פעמיים</h2>
          <p className="tab-sub">
            חריגים משפיעים רק על התאריכים שנבחרו ואינם משנים את הלוח הקבוע. אפשר להזיז שעה למניין קיים,
            לבטל מניין בתאריך מסוים או להוסיף מניין חד־פעמי.
          </p>
        </div>
        {canEdit ? (
          <Button icon={<Plus size={17} />} onClick={openCreate} disabled={shul.minyanim.length === 0 && false}>
            הוספת חריגה
          </Button>
        ) : null}
      </div>

      {overrides.length === 0 ? (
        <div className="card card-flat">
          <EmptyState
            icon={<CalendarDays size={27} />}
            title="אין חריגים חד־פעמיים"
            text="הלוח הקבוע פועל כרגיל. כשיהיה שינוי חד־פעמי — זמן אחר, ביטול או מניין מיוחד — אפשר להוסיף אותו כאן."
            action={canEdit ? <Button variant="secondary" icon={<Plus size={16} />} onClick={openCreate}>הוספת חריגה ראשונה</Button> : undefined}
          />
        </div>
      ) : (
        <div className="override-list">
          {overrides.map((ov) => {
            const spec = timeSpecFromOverride(ov);
            return (
              <article key={ov.id} className={cx('override-card', `kind-${ov.kind}`, ov.active_today && 'is-today')}>
                <div className="override-kind-icon" aria-hidden="true"><KindIcon kind={ov.kind} /></div>
                <div className="override-main">
                  <div className="override-head">
                    <div className="override-title">
                      {ov.kind === 'add' ? ov.label : ov.target_label || 'מניין'}
                      <span className="override-kind-badge">{KIND_SHORT[ov.kind]}</span>
                      {ov.kind === 'add' && ov.tefillah ? (
                        <span className="override-tefillah">{TEFILLAH_LABELS[ov.tefillah]}</span>
                      ) : null}
                      {ov.active_today ? <Badge tone="gold" dot>חל היום</Badge> : null}
                    </div>
                    {canEdit ? (
                      <div className="override-actions">
                        <Button variant="secondary" size="sm" icon={<Pencil size={14} />} onClick={() => openEdit(ov)}>
                          עריכה
                        </Button>
                        <button
                          type="button"
                          className="icon-btn icon-btn-danger"
                          onClick={() => setDeleteTarget(ov)}
                          title="מחיקת חריגה"
                          aria-label="מחיקת חריגה"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    ) : null}
                  </div>
                  <div className="override-meta">
                    <span className="override-meta-item">
                      <CalendarDays size={14} />
                      {formatRange(ov.start_date, ov.end_date)}
                    </span>
                    {ov.kind === 'cancel' ? (
                      <span className="override-meta-item override-meta-cancel">
                        <CalendarX2 size={14} />
                        המניין מבוטל בתאריכים אלו
                      </span>
                    ) : (
                      <span className="override-meta-item override-meta-time">
                        <Clock3 size={14} />
                        {describeTimeSpec(spec)}
                      </span>
                    )}
                  </div>
                  {ov.note ? (
                    <div className="override-note">
                      <Info size={14} />
                      <span>{ov.note}</span>
                    </div>
                  ) : null}
                  <div className="override-foot">
                    {ov.created_by_name ? `נוצר ע״י ${ov.created_by_name} · ` : ''}
                    עודכן {formatDateTime(ov.updated_at, true)}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <div className="tab-foot-note">
        <Info size={15} />
        <span>
          חריגה חד־פעמית בעתיד מוצגת מיד בלוח הציבורי עם תגית מיוחדת. אפשר לערוך או למחוק אותה בכל עת.
          {overrides.length > 0 ? ` סה״כ ${overrides.length} חריגים בבית הכנסת.` : ''}
        </span>
      </div>

      <OverrideModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        shul={shul}
        today={today}
        override={editing}
        onSaved={onChanged}
      />

      <ConfirmDialog
        open={!!deleteTarget}
        title="מחיקת חריגה חד־פעמית"
        message={
          <>
            למחוק את החריגה 
            <strong>
              {deleteTarget
                ? ` (${KIND_SHORT[deleteTarget.kind]} · ${formatDateOnly(`${deleteTarget.start_date}T12:00:00Z`)})`
                : ''}
            </strong>
            ? הלוח הקבוע ימשיך לפעול כרגיל בתאריכים אלה.
          </>
        }
        confirmLabel="מחיקת החריגה"
        loading={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => (!deleting ? setDeleteTarget(null) : undefined)}
      />
    </div>
  );
}
