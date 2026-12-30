import { useEffect, useId, useState, type FormEvent } from 'react';
import {
  CalendarDays,
  Clock3,
  Info,
  Plus,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  DAY_TYPE_LABELS,
  DAY_TYPE_ORDER,
  TEFILLAH_LABELS,
  TEFILLAH_ORDER,
  WEEKDAY_NAMES,
  WEEKDAY_SHORT,
  type DayType,
  type Tefillah,
} from '../../../shared/constants';
import type { AdminMinyan, GlobalPrayerDefaults, MinyanRuleInput } from '../../../shared/types';
import { emptyTimeSpec } from '../../../shared/timeSpec';
import { api, errorFields, errorMessage } from '../../lib/api';
import { cx } from '../../lib/format';
import {
  Button,
  Field,
  Modal,
  Notice,
  Switch,
  useToast,
} from '../../components/ui';
import { TimeSpecEditor } from '../../components/TimeSpecEditor';
import { globalSummary } from './scheduleText';
import type { MinyanRuleDraft } from './types';

function defaultRule(): MinyanRuleDraft {
  return { day_type: 'weekday', weekdays: [0, 1, 2, 3, 4], ...emptyTimeSpec() };
}

function cloneRule(rule: MinyanRuleInput): MinyanRuleDraft {
  return {
    day_type: rule.day_type,
    weekdays: [...rule.weekdays],
    kind: rule.kind,
    fixed_time: rule.fixed_time,
    anchor: rule.anchor,
    offset_min: rule.offset_min,
  };
}

function dayOptionsFor(dayType: DayType): number[] {
  if (dayType === 'weekday') return [0, 1, 2, 3, 4, 5];
  if (dayType === 'shabbat') return [6];
  return [0, 1, 2, 3, 4, 5, 6];
}

function weekdayDefault(dayType: DayType): number[] {
  if (dayType === 'weekday') return [0, 1, 2, 3, 4];
  if (dayType === 'shabbat') return [6];
  return [0, 1, 2, 3, 4, 5, 6];
}

interface MinyanModalProps {
  open: boolean;
  onClose: () => void;
  shulId: string;
  minyan: AdminMinyan | null;
  defaultTefillah: Tefillah;
  defaults: GlobalPrayerDefaults;
  onSaved: () => Promise<void> | void;
}

export function MinyanModal({
  open,
  onClose,
  shulId,
  minyan,
  defaultTefillah,
  defaults,
  onSaved,
}: MinyanModalProps) {
  const formId = useId();
  const toast = useToast();
  const [tefillah, setTefillah] = useState<Tefillah>('shacharit');
  const [label, setLabel] = useState('');
  const [sortOrder, setSortOrder] = useState('50');
  const [active, setActive] = useState(true);
  const [daysMask, setDaysMask] = useState(127);
  const [timeSource, setTimeSource] = useState<'global' | 'custom'>('global');
  const [rules, setRules] = useState<MinyanRuleDraft[]>([defaultRule()]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setErrors({});
    setSaving(false);
    if (minyan) {
      setTefillah(minyan.tefillah);
      setLabel(minyan.label);
      setSortOrder(String(minyan.sort_order));
      setActive(Boolean(minyan.active));
      setDaysMask(minyan.days_mask || 127);
      setTimeSource(minyan.time_source);
      setRules(minyan.rules.length > 0 ? minyan.rules.map(cloneRule) : [defaultRule()]);
    } else {
      setTefillah(defaultTefillah);
      setLabel('');
      setSortOrder('50');
      setActive(true);
      setDaysMask(127);
      setTimeSource('global');
      setRules([defaultRule()]);
    }
  }, [open, minyan, defaultTefillah]);

  const toggleMaskDay = (index: number) => {
    setDaysMask((prev) => (prev & (1 << index) ? prev & ~(1 << index) : prev | (1 << index)));
  };

  const updateRule = (index: number, patch: Partial<MinyanRuleDraft>) => {
    setRules((list) => list.map((r, i) => (i === index ? { ...r, ...patch } : r)));
  };

  const changeRuleDayType = (index: number, dayType: DayType) => {
    updateRule(index, { day_type: dayType, weekdays: weekdayDefault(dayType) });
  };

  const toggleRuleWeekday = (index: number, day: number) => {
    setRules((list) =>
      list.map((r, i) => {
        if (i !== index) return r;
        if (r.day_type === 'shabbat') return r;
        const has = r.weekdays.includes(day);
        return { ...r, weekdays: has ? r.weekdays.filter((d) => d !== day) : [...r.weekdays, day].sort((a, b) => a - b) };
      }),
    );
  };

  const addRule = () => {
    setRules((list) => {
      if (list.length >= 12) return list;
      return [...list, defaultRule()];
    });
  };

  const removeRule = (index: number) => {
    setRules((list) => (list.length <= 1 ? list : list.filter((_, i) => i !== index)));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const localErrors: Record<string, string> = {};
    const cleanLabel = label.trim().replace(/\s+/g, ' ');
    if (cleanLabel.length < 2) localErrors.label = 'יש להזין שם מניין (לפחות 2 תווים)';
    if (cleanLabel.length > 60) localErrors.label = 'שם המניין ארוך מדי (עד 60 תווים)';
    const orderNum = Number(sortOrder);
    if (!Number.isFinite(orderNum) || !Number.isInteger(orderNum) || orderNum < 0 || orderNum > 999) {
      localErrors.sort_order = 'יש להזין מספר שלם בין 0 ל־999';
    }
    if (daysMask < 1) localErrors.days_mask = 'יש לבחור לפחות יום אחד שבו המניין פעיל';

    if (timeSource === 'custom') {
      if (rules.length === 0) localErrors.rules = 'יש להוסיף לפחות כלל זמן אחד';
      for (let i = 0; i < rules.length; i += 1) {
        const r = rules[i];
        if (r.weekdays.length === 0) {
          localErrors.rules = `בכלל זמן ${i + 1} יש לבחור לפחות יום אחד`;
          break;
        }
        if (r.kind === 'fixed' && !r.fixed_time) {
          localErrors.rules = `בכלל זמן ${i + 1} יש להזין שעה קבועה`;
          break;
        }
        if (r.kind === 'halachic' && !r.anchor) {
          localErrors.rules = `בכלל זמן ${i + 1} יש לבחור זמן הלכתי`;
          break;
        }
      }
    }

    setErrors(localErrors);
    setFormError(null);
    if (Object.keys(localErrors).length > 0) {
      setFormError(localErrors.rules ?? 'יש לבדוק את השדות המסומנים');
      return;
    }

    const rulePayload: MinyanRuleInput[] = rules.map((r) => ({
      day_type: r.day_type,
      weekdays: [...r.weekdays].sort((a, b) => a - b),
      kind: r.kind,
      fixed_time: r.kind === 'fixed' ? r.fixed_time : null,
      anchor: r.kind === 'halachic' ? r.anchor : null,
      offset_min: r.kind === 'halachic' ? Number(r.offset_min) || 0 : 0,
    }));

    const base = {
      tefillah,
      label: cleanLabel,
      sort_order: orderNum,
      active,
    };
    const schedule = {
      time_source: timeSource,
      days_mask: daysMask,
      rules: timeSource === 'custom' ? rulePayload : [],
    };

    setSaving(true);
    try {
      if (minyan) {
        await api(`/api/admin/minyanim/${minyan.id}`, { method: 'PATCH', body: base });
        await api(`/api/admin/minyanim/${minyan.id}/schedule`, { method: 'PUT', body: schedule });
      } else {
        await api(`/api/admin/shuls/${shulId}/minyanim`, { method: 'POST', body: { ...base, ...schedule } });
      }
      toast.success(minyan ? 'המניין עודכן בהצלחה' : 'המניין נוסף בהצלחה');
      await onSaved();
      onClose();
    } catch (err) {
      setErrors(errorFields(err));
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const globalRows = globalSummary(defaults, tefillah);

  return (
    <Modal
      open={open}
      onClose={() => (!saving ? onClose() : undefined)}
      title={minyan ? 'עריכת מניין' : 'הוספת מניין חדש'}
      subtitle={minyan ? `${TEFILLAH_LABELS[minyan.tefillah]} · ${minyan.label}` : 'הגדרת סוג התפילה, הימים והשעות של המניין'}
      icon={<Clock3 size={20} />}
      size="xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>ביטול</Button>
          <Button type="submit" form={formId} loading={saving} icon={<Plus size={17} />}>
            {minyan ? 'שמירת השינויים' : 'הוספת המניין'}
          </Button>
        </>
      }
    >
      <form id={formId} className="minyan-form" onSubmit={submit}>
        {formError ? (
          <Notice tone="danger" icon={<Info size={18} />}>{formError}</Notice>
        ) : null}

        <div className="form-grid">
          <Field label="סוג התפילה" error={errors.tefillah} required>
            <select
              className="select"
              value={tefillah}
              onChange={(e) => setTefillah(e.target.value as Tefillah)}
              disabled={saving}
            >
              {TEFILLAH_ORDER.map((t) => (
                <option key={t} value={t}>{TEFILLAH_LABELS[t]}</option>
              ))}
            </select>
          </Field>
          <Field label="שם המניין" error={errors.label} required hint="לדוגמה: מניין ראשון, ותיקין, מניין מהיר">
            <input
              className="input"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="שם המניין"
              maxLength={60}
              disabled={saving}
              data-autofocus
            />
          </Field>
          <Field label="סדר תצוגה" error={errors.sort_order} hint="מספר קטן מוצג קודם (0–999)">
            <input
              type="number"
              className="input"
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
              min={0}
              max={999}
              dir="ltr"
              disabled={saving}
            />
          </Field>
          <Field label="סטטוס המניין">
            <div className="switch-field">
              <Switch
                checked={active}
                onChange={setActive}
                label={active ? 'המניין פעיל ומוצג לציבור' : 'המניין מושבת ואינו מוצג'}
                disabled={saving}
              />
            </div>
          </Field>
        </div>

        <Field
          label="ימים פעילים"
          error={errors.days_mask}
          hint="המניין יתקיים רק בימים המסומנים."
          required
        >
          <div className="day-chips">
            {WEEKDAY_NAMES.map((name, index) => {
              const selected = Boolean(daysMask & (1 << index));
              return (
                <button
                  key={name}
                  type="button"
                  className={cx('day-chip', selected && 'is-active')}
                  onClick={() => toggleMaskDay(index)}
                  aria-pressed={selected}
                  disabled={saving}
                >
                  <span className="day-chip-short">{WEEKDAY_SHORT[index]}</span>
                  <span className="day-chip-name">{name}</span>
                </button>
              );
            })}
          </div>
        </Field>

        <div className="field">
          <div className="field-label">מקור הזמן</div>
          <div className="choice-grid">
            <button
              type="button"
              className={cx('choice-card', timeSource === 'global' && 'is-active')}
              onClick={() => setTimeSource('global')}
              aria-pressed={timeSource === 'global'}
              disabled={saving}
            >
              <span className="choice-card-icon"><CalendarDays size={19} /></span>
              <span className="choice-card-body">
                <span className="choice-card-title">שימוש בכלל הכללי</span>
                <span className="choice-card-text">
                  המניין מקבל את הזמן מברירת המחדל של המערכת לפי סוג היום. עדכון הכלל העירוני יעדכן
                  אותו אוטומטית.
                </span>
              </span>
            </button>
            <button
              type="button"
              className={cx('choice-card', timeSource === 'custom' && 'is-active')}
              onClick={() => {
                setTimeSource('custom');
                if (rules.length === 0) setRules([defaultRule()]);
              }}
              aria-pressed={timeSource === 'custom'}
              disabled={saving}
            >
              <span className="choice-card-icon"><SlidersHorizontal size={19} /></span>
              <span className="choice-card-body">
                <span className="choice-card-title">הגדרה פרטנית למניין</span>
                <span className="choice-card-text">
                  לוח זמנים ייעודי למניין זה. הוא אינו מושפע משינויים בכלל הכללי של המערכת.
                </span>
              </span>
            </button>
          </div>
        </div>

        {timeSource === 'global' ? (
          <div className="global-preview">
            <div className="global-preview-head">
              <Info size={16} />
              <span>
                ברירת המחדל הכללית הנוכחית עבור <strong>{TEFILLAH_LABELS[tefillah]}</strong>:
              </span>
            </div>
            <div className="global-preview-rows">
              {globalRows.map((row) => (
                <div key={row.dayType} className="global-preview-row">
                  <span className="global-preview-label">{row.label}</span>
                  <span className="global-preview-value">{row.value}</span>
                </div>
              ))}
            </div>
            <p className="global-preview-note">
              החישוב לפי סוג היום בפועל (חול / שבת / חג), בתוך הימים הפעילים שסומנו למעלה.
              אפשר לשנות את ברירת המחדל ב״הגדרות מערכת״.
            </p>
          </div>
        ) : (
          <div className="rules-editor">
            <div className="rules-editor-head">
              <div>
                <div className="field-label">כללי זמן פרטניים</div>
                <div className="field-hint">לכל סוג יום אפשר להגדיר שעה קבועה או זמן הלכה עם תוספת דקות.</div>
              </div>
              <Button
                variant="secondary"
                size="sm"
                icon={<Plus size={15} />}
                onClick={addRule}
                disabled={saving || rules.length >= 12}
              >
                הוספת כלל זמן
              </Button>
            </div>
            {errors.rules ? <div className="field-error" role="alert">{errors.rules}</div> : null}
            <div className="rules-list">
              {rules.map((rule, index) => {
                const options = dayOptionsFor(rule.day_type);
                return (
                  <div key={index} className="rule-card">
                    <div className="rule-card-head">
                      <span className="rule-card-title">כלל זמן {index + 1}</span>
                      <button
                        type="button"
                        className="icon-btn icon-btn-danger"
                        onClick={() => removeRule(index)}
                        disabled={saving || rules.length <= 1}
                        title="מחיקת כלל"
                        aria-label="מחיקת כלל"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                    <div className="rule-card-grid">
                      <div className="rule-field">
                        <label className="rule-label" htmlFor={`rule-daytype-${index}`}>סוג היום</label>
                        <select
                          id={`rule-daytype-${index}`}
                          className="select"
                          value={rule.day_type}
                          onChange={(e) => changeRuleDayType(index, e.target.value as DayType)}
                          disabled={saving}
                        >
                          {DAY_TYPE_ORDER.map((dt) => (
                            <option key={dt} value={dt}>{DAY_TYPE_LABELS[dt]}</option>
                          ))}
                        </select>
                      </div>
                      <div className="rule-field">
                        <div className="rule-label">ימי השבוע</div>
                        <div className="rule-days">
                          {options.map((day) => {
                            const selected = rule.weekdays.includes(day);
                            return (
                              <button
                                key={day}
                                type="button"
                                className={cx('day-chip day-chip-sm', selected && 'is-active')}
                                onClick={() => toggleRuleWeekday(index, day)}
                                aria-pressed={selected}
                                aria-label={WEEKDAY_NAMES[day]}
                                disabled={saving}
                              >
                                {WEEKDAY_SHORT[day]}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div className="rule-field rule-field-time">
                        <div className="rule-label">שעת התפילה</div>
                        <TimeSpecEditor
                          value={{
                            kind: rule.kind,
                            fixed_time: rule.fixed_time,
                            anchor: rule.anchor,
                            offset_min: rule.offset_min,
                          }}
                          onChange={(spec) =>
                            updateRule(index, {
                              kind: spec.kind,
                              fixed_time: spec.fixed_time,
                              anchor: spec.anchor,
                              offset_min: spec.offset_min,
                            })
                          }
                          disabled={saving}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </form>
    </Modal>
  );
}
