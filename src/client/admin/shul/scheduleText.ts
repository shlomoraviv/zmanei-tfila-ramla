import {
  DAY_TYPE_LABELS,
  DAY_TYPE_ORDER,
  type DayType,
} from '../../../shared/constants';
import type { GlobalPrayerDefaults, MinyanRuleInput } from '../../../shared/types';
import { describeTimeSpec } from '../../../shared/timeSpec';
import { weekdayListLabel } from '../../lib/format';

export function globalSpecFor(defaults: GlobalPrayerDefaults, tefillah: keyof GlobalPrayerDefaults, dayType: DayType): string {
  return describeTimeSpec(defaults[tefillah][dayType]);
}

export function globalSummary(defaults: GlobalPrayerDefaults, tefillah: keyof GlobalPrayerDefaults): Array<{ dayType: DayType; label: string; value: string }> {
  return DAY_TYPE_ORDER.map((dt) => ({
    dayType: dt,
    label: DAY_TYPE_LABELS[dt],
    value: describeTimeSpec(defaults[tefillah][dt]),
  }));
}

export function ruleLabel(rule: Pick<MinyanRuleInput, 'day_type' | 'weekdays'>): string {
  if (rule.day_type === 'shabbat') return 'שבת';
  const days = weekdayListLabel(rule.weekdays, rule.day_type);
  if (rule.day_type === 'holiday') return `חגים · ${days}`;
  return days;
}

export function ruleDayTypeLabel(dayType: DayType): string {
  if (dayType === 'weekday') return 'ימי חול';
  if (dayType === 'shabbat') return 'שבת';
  return 'חגים ומועדים';
}
