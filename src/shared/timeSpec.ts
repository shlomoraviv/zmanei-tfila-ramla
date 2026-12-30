import { ANCHOR_LABELS, type Anchor } from './constants';
import type { TimeSpec } from './types';

export function describeTimeSpec(spec: TimeSpec): string {
  if (spec.kind === 'fixed') return `שעה קבועה ${spec.fixed_time ?? '—'}`;
  const anchor = spec.anchor ? ANCHOR_LABELS[spec.anchor] : 'זמן הלכתי';
  if (!spec.offset_min) return anchor;
  const sign = spec.offset_min > 0 ? '+' : '−';
  return `${anchor} ${sign} ${Math.abs(spec.offset_min)} דק׳`;
}

export function emptyTimeSpec(): TimeSpec {
  return { kind: 'fixed', fixed_time: '06:30', anchor: null, offset_min: 0 };
}

export function anchorLabel(anchor: Anchor | null): string {
  return anchor ? ANCHOR_LABELS[anchor] : '';
}

export function isTimeSpecEqual(a: TimeSpec, b: TimeSpec): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'fixed') return (a.fixed_time ?? '') === (b.fixed_time ?? '');
  return a.anchor === b.anchor && a.offset_min === b.offset_min;
}
