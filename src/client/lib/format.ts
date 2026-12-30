import {
  ANNOUNCEMENT_TYPE_LABELS,
  NUSACH_UNSPECIFIED,
  TEFILLAH_LABELS,
  type AnnouncementType,
  type Tefillah,
} from '../../shared/constants';

export function isKnownNusach(nusach: string): boolean {
  return Boolean(nusach) && nusach !== NUSACH_UNSPECIFIED;
}

export function placeLabel(neighborhood: string, address: string): string {
  const n = neighborhood.trim();
  const a = address.trim();
  if (a && n && a !== n) return `${n} · ${a}`;
  return a || n;
}

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export function parseYmd(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map((n) => parseInt(n, 10));
  return new Date(Date.UTC(y || 1970, (m || 1) - 1, d || 1, 12, 0, 0));
}

const heDateFmt = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const heDateNoYearFmt = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const heWeekdayFmt = new Intl.DateTimeFormat('he-IL', { weekday: 'long', timeZone: 'UTC' });
const heShortFmt = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'short', timeZone: 'UTC' });

export function formatYmd(ymd: string): string {
  try {
    return heDateFmt.format(parseYmd(ymd));
  } catch {
    return ymd;
  }
}

export function formatYmdNoYear(ymd: string): string {
  try {
    return heDateNoYearFmt.format(parseYmd(ymd));
  } catch {
    return ymd;
  }
}

export function formatYmdShort(ymd: string): string {
  try {
    return heShortFmt.format(parseYmd(ymd));
  } catch {
    return ymd;
  }
}

export function formatWeekday(ymd: string): string {
  try {
    return heWeekdayFmt.format(parseYmd(ymd));
  } catch {
    return '';
  }
}

export function formatRange(startYmd: string, endYmd: string): string {
  if (startYmd === endYmd) return `${formatWeekday(startYmd)}, ${formatYmd(startYmd)}`;
  if (startYmd.slice(0, 4) === endYmd.slice(0, 4)) {
    return `${formatYmdShort(startYmd)} – ${formatYmd(endYmd)}`;
  }
  return `${formatYmd(startYmd)} – ${formatYmd(endYmd)}`;
}

const israelDateTimeFmt = new Intl.DateTimeFormat('he-IL', {
  timeZone: 'Asia/Jerusalem',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const israelDateFmt = new Intl.DateTimeFormat('he-IL', {
  timeZone: 'Asia/Jerusalem',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

const israelShortDateTimeFmt = new Intl.DateTimeFormat('he-IL', {
  timeZone: 'Asia/Jerusalem',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const israelTimeFmt = new Intl.DateTimeFormat('he-IL', {
  timeZone: 'Asia/Jerusalem',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function formatDateTime(iso: string | null | undefined, short = false): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return (short ? israelShortDateTimeFmt : israelDateTimeFmt).format(d);
}

export function formatDateOnly(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return israelDateFmt.format(d);
}

export function formatMsTime(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '—';
  return israelTimeFmt.format(d);
}

export function formatTimeOnly(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return israelTimeFmt.format(d);
}

const israelPartsFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Jerusalem',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function israelWallParts(date: Date): { y: number; m: number; d: number; h: number; min: number; s: number } {
  const map: Record<string, string> = {};
  for (const p of israelPartsFmt.formatToParts(date)) map[p.type] = p.value;
  return {
    y: Number(map.year),
    m: Number(map.month),
    d: Number(map.day),
    h: Number(map.hour) % 24,
    min: Number(map.minute),
    s: Number(map.second),
  };
}

/** Converts an ISO instant to the `YYYY-MM-DDTHH:mm` string shown in Israel time. */
export function toIsraelInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = israelWallParts(d);
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}T${String(p.h).padStart(2, '0')}:${String(p.min).padStart(2, '0')}`;
}

/** Interprets a `YYYY-MM-DDTHH:mm` input value as Israel local time and returns an ISO instant. */
export function fromIsraelInput(value: string): string {
  if (!value) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  if (!match) return '';
  const [, y, m, d, h, min] = match;
  const wall = Date.UTC(Number(y), Number(m) - 1, Number(d), Number(h), Number(min), 0);
  let guess = wall;
  for (let i = 0; i < 2; i += 1) {
    const p = israelWallParts(new Date(guess));
    const observed = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min, p.s);
    guess -= observed - wall;
  }
  return new Date(guess).toISOString();
}

export function todayInIsrael(): string {
  const p = israelWallParts(new Date());
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

export function daysUntil(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  return Math.ceil((ms - Date.now()) / 86400000);
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return '';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const diff = Date.now() - ms;
  const mins = Math.round(diff / 60000);
  if (mins < 1) return 'הרגע';
  if (mins < 60) return `לפני ${mins} דק׳`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `לפני ${hours} שעות`;
  const days = Math.round(hours / 24);
  if (days < 30) return `לפני ${days} ימים`;
  return formatDateOnly(iso);
}

export interface TefillahMeta {
  label: string;
  tone: 'shacharit' | 'mincha' | 'maariv';
  english: string;
}

export const TEFILLAH_META: Record<Tefillah, TefillahMeta> = {
  shacharit: { label: TEFILLAH_LABELS.shacharit, tone: 'shacharit', english: 'Shacharit' },
  mincha: { label: TEFILLAH_LABELS.mincha, tone: 'mincha', english: 'Mincha' },
  maariv: { label: TEFILLAH_LABELS.maariv, tone: 'maariv', english: 'Maariv' },
};

export interface TypeMeta {
  label: string;
  tone: string;
  short: string;
}

export const ANNOUNCEMENT_TYPE_META: Record<AnnouncementType, TypeMeta> = {
  general: { label: ANNOUNCEMENT_TYPE_LABELS.general, tone: 'general', short: 'כללי' },
  prayer_change: { label: ANNOUNCEMENT_TYPE_LABELS.prayer_change, tone: 'prayer_change', short: 'זמנים' },
  event: { label: ANNOUNCEMENT_TYPE_LABELS.event, tone: 'event', short: 'אירוע' },
  holiday: { label: ANNOUNCEMENT_TYPE_LABELS.holiday, tone: 'holiday', short: 'חג' },
  urgent: { label: ANNOUNCEMENT_TYPE_LABELS.urgent, tone: 'urgent', short: 'דחוף' },
};

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 1);
  return `${parts[0].slice(0, 1)}${parts[1].slice(0, 1)}`;
}

export function formatPhoneHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+*#]/g, '')}`;
}

export function maskDays(daysMask: number): string {
  const names = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
  const active = names.filter((_, i) => daysMask & (1 << i));
  if (active.length === 7) return 'כל ימות השבוע';
  if (daysMask === 0b0011111) return 'ראשון–חמישי';
  if (daysMask === 0b0111110) return 'שני–שישי';
  if (daysMask === 0b1000000) return 'שבת';
  return active.join(', ');
}

export function weekdayListLabel(weekdays: number[], dayType: 'weekday' | 'shabbat' | 'holiday'): string {
  const names = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
  const short = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
  if (dayType === 'shabbat') return 'שבת';
  const sorted = Array.from(new Set(weekdays)).sort((a, b) => a - b);
  if (sorted.length === 7) return 'כל הימים';
  if (sorted.join(',') === '0,1,2,3,4') return 'ראשון–חמישי';
  if (sorted.join(',') === '1,2,3,4,5') return 'שני–שישי';
  void names;
  return sorted.map((d) => short[d]).join(', ');
}
