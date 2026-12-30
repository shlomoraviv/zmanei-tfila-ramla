import type {
  AdminShulDetail,
  GlobalPrayerDefaults,
  HalachicSettings,
  OverrideRow,
  TimeSpec,
} from '../../../shared/types';
import type { OverrideKind, Tefillah } from '../../../shared/constants';

export interface AdminShulPayload {
  shul: AdminShulDetail;
  global_defaults: GlobalPrayerDefaults;
  halachic: HalachicSettings;
  today: string;
  day_info: unknown;
  now_ms: number;
}

export type MinyanRuleDraft = {
  day_type: 'weekday' | 'shabbat' | 'holiday';
  weekdays: number[];
  kind: 'fixed' | 'halachic';
  fixed_time: string | null;
  anchor: TimeSpec['anchor'];
  offset_min: number;
};

export interface OverrideFormValues {
  kind: OverrideKind;
  target_minyan_id: string;
  start_date: string;
  end_date: string;
  tefillah: Tefillah;
  label: string;
  spec: TimeSpec;
  note: string;
}

export type OverrideDraft = OverrideFormValues;

export function timeSpecFromOverride(ov: Pick<OverrideRow, 'time_kind' | 'fixed_time' | 'anchor' | 'offset_min'>): TimeSpec {
  return {
    kind: ov.time_kind,
    fixed_time: ov.fixed_time,
    anchor: ov.anchor,
    offset_min: ov.offset_min,
  };
}
