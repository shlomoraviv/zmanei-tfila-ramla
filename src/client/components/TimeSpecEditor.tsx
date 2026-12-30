import { useId } from 'react';
import { Clock3, Minus, Plus, Sun } from 'lucide-react';
import { ANCHOR_LABELS, ANCHOR_ORDER, type Anchor } from '../../shared/constants';
import type { TimeSpec } from '../../shared/types';
import { describeTimeSpec } from '../../shared/timeSpec';
import { cx } from '../lib/format';

export function TimeSpecEditor({
  value,
  onChange,
  disabled,
  compact,
}: {
  value: TimeSpec;
  onChange: (next: TimeSpec) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const baseId = useId();
  const isHalachic = value.kind === 'halachic';

  const setKind = (kind: 'fixed' | 'halachic') => {
    if (kind === value.kind) return;
    if (kind === 'fixed') {
      onChange({ kind: 'fixed', fixed_time: value.fixed_time || '06:30', anchor: null, offset_min: 0 });
    } else {
      onChange({ kind: 'halachic', fixed_time: null, anchor: value.anchor || 'sunrise', offset_min: value.offset_min || 0 });
    }
  };

  const clampOffset = (raw: number) => {
    if (!Number.isFinite(raw)) return 0;
    return Math.max(-180, Math.min(180, Math.round(raw)));
  };

  return (
    <div className={cx('timespec', compact && 'is-compact', isHalachic && 'is-halachic')}>
      <div className="timespec-kind" role="group" aria-label="סוג הזמן">
        <button
          type="button"
          className={cx('timespec-kind-btn', !isHalachic && 'is-active')}
          onClick={() => setKind('fixed')}
          disabled={disabled}
          aria-pressed={!isHalachic}
        >
          <Clock3 size={15} />
          שעה קבועה
        </button>
        <button
          type="button"
          className={cx('timespec-kind-btn', isHalachic && 'is-active')}
          onClick={() => setKind('halachic')}
          disabled={disabled}
          aria-pressed={isHalachic}
        >
          <Sun size={15} />
          זמן הלכתי
        </button>
      </div>

      {!isHalachic ? (
        <div className="timespec-fixed">
          <label className="sr-only" htmlFor={`${baseId}-time`}>שעה</label>
          <input
            id={`${baseId}-time`}
            type="time"
            className="input timespec-time-input"
            dir="ltr"
            value={value.fixed_time ?? ''}
            disabled={disabled}
            onChange={(e) => onChange({ kind: 'fixed', fixed_time: e.target.value || '06:30', anchor: null, offset_min: 0 })}
            required
          />
          <span className="timespec-preview">{describeTimeSpec(value)}</span>
        </div>
      ) : (
        <div className="timespec-halachic">
          <label className="sr-only" htmlFor={`${baseId}-anchor`}>זמן הלכתי</label>
          <select
            id={`${baseId}-anchor`}
            className="select timespec-anchor"
            value={value.anchor ?? 'sunrise'}
            disabled={disabled}
            onChange={(e) =>
              onChange({
                kind: 'halachic',
                fixed_time: null,
                anchor: e.target.value as Anchor,
                offset_min: value.offset_min || 0,
              })
            }
          >
            {ANCHOR_ORDER.map((anchor) => (
              <option key={anchor} value={anchor}>{ANCHOR_LABELS[anchor]}</option>
            ))}
          </select>
          <div className="timespec-offset" dir="ltr">
            <button
              type="button"
              className="stepper-btn"
              onClick={() => onChange({ ...value, kind: 'halachic', fixed_time: null, anchor: value.anchor ?? 'sunrise', offset_min: clampOffset((value.offset_min || 0) - 1) })}
              disabled={disabled}
              aria-label="הפחתת דקה"
            >
              <Minus size={14} />
            </button>
            <div className="stepper-value">
              <input
                type="number"
                className="stepper-input"
                value={value.offset_min || 0}
                min={-180}
                max={180}
                step={1}
                disabled={disabled}
                aria-label="תוספת דקות לזמן ההלכתי"
                onChange={(e) =>
                  onChange({
                    ...value,
                    kind: 'halachic',
                    fixed_time: null,
                    anchor: value.anchor ?? 'sunrise',
                    offset_min: clampOffset(Number(e.target.value)),
                  })
                }
              />
              <span className="stepper-unit">דק׳</span>
            </div>
            <button
              type="button"
              className="stepper-btn"
              onClick={() => onChange({ ...value, kind: 'halachic', fixed_time: null, anchor: value.anchor ?? 'sunrise', offset_min: clampOffset((value.offset_min || 0) + 1) })}
              disabled={disabled}
              aria-label="הוספת דקה"
            >
              <Plus size={14} />
            </button>
          </div>
          {!compact ? <div className="timespec-preview timespec-preview-wide">{describeTimeSpec(value)}</div> : null}
        </div>
      )}
    </div>
  );
}
