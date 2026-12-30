import { GeoLocation, HDate, HebrewCalendar, Zmanim, flags } from '@hebcal/core';
import { DAY_TYPE_LABELS, WEEKDAY_FULL, WEEKDAY_NAMES, type Anchor, type DayType } from '../shared/constants';
import type { HalachicSettings, ShabbatInfo, ZmanimDay } from '../shared/types';

const TZ = 'Asia/Jerusalem';
const dateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const timeFormatter = new Intl.DateTimeFormat('he-IL', {
  timeZone: TZ,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
const partsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export function getIsraelDateString(ms: number = Date.now()): string {
  return dateFormatter.format(new Date(ms));
}

export function addDaysYMD(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
}

export function diffDaysYMD(from: string, to: string): number {
  const [y1, m1, d1] = from.split('-').map(Number);
  const [y2, m2, d2] = to.split('-').map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
}

export function getWeekdayYMD(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
}

export function formatIsraelTime(ms: number): string {
  return timeFormatter.format(new Date(ms));
}

export function formatIsraelDateTime(ms: number): string {
  return `${dateFormatter.format(new Date(ms))} ${formatIsraelTime(ms)}`;
}

export function israelOffsetMinutes(utcMs: number): number {
  const parts = partsFormatter.formatToParts(new Date(utcMs));
  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = Number(p.value);
  }
  const asUtc = Date.UTC(map.year, (map.month ?? 1) - 1, map.day ?? 1, map.hour ?? 0, map.minute ?? 0, map.second ?? 0);
  return Math.round((asUtc - utcMs) / 60000);
}

/** Converts an Israel wall-clock date + minutes-from-midnight into an epoch timestamp. */
export function israelWallToMs(dateStr: string, minutesFromMidnight: number): number {
  const [y, m, d] = dateStr.split('-').map(Number);
  const wallAsUtc = Date.UTC(y, m - 1, d, 0, minutesFromMidnight, 0);
  let guess = wallAsUtc - israelOffsetMinutes(wallAsUtc) * 60000;
  const corrected = wallAsUtc - israelOffsetMinutes(guess) * 60000;
  if (corrected !== guess) guess = corrected;
  return guess;
}

export function minutesSinceIsraelMidnight(ms: number): number {
  const parts = partsFormatter.formatToParts(new Date(ms));
  const map: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = Number(p.value);
  }
  return (map.hour ?? 0) * 60 + (map.minute ?? 0);
}

export function startOfIsraelDayMs(dateStr: string): number {
  return israelWallToMs(dateStr, 0);
}

export interface HebcalDayInfo {
  date: string;
  weekday: number;
  weekday_name: string;
  weekday_full: string;
  hebrew_date: string;
  holiday_name: string | null;
  parsha: string | null;
  day_type: DayType;
  is_shabbat: boolean;
  is_holiday: boolean;
}

const dayInfoCache = new Map<string, HebcalDayInfo>();

export function getHebcalDayInfo(dateStr: string): HebcalDayInfo {
  const cached = dayInfoCache.get(dateStr);
  if (cached) return cached;
  const weekday = getWeekdayYMD(dateStr);
  const noon = new Date(`${dateStr}T12:00:00Z`);
  const hd = new HDate(noon);
  const events = HebrewCalendar.calendar({
    start: noon,
    end: noon,
    il: true,
    locale: 'he-x-NoNikud',
    sedrot: true,
    omer: false,
  });
  const holidayNames: string[] = [];
  let holidayFlag = false;
  let parsha: string | null = null;
  for (const ev of events) {
    const f = ev.getFlags();
    if (f & flags.PARSHA_HASHAVUA) {
      if (!parsha) parsha = ev.render('he-x-NoNikud') || null;
      continue;
    }
    if (f & (flags.CHAG | flags.CHOL_HAMOED)) {
      holidayFlag = true;
      const rendered = ev.render('he-x-NoNikud') || ev.getDesc();
      if (rendered && !holidayNames.includes(rendered)) holidayNames.push(rendered);
    }
  }
  const is_shabbat = weekday === 6;
  const day_type: DayType = holidayFlag ? 'holiday' : is_shabbat ? 'shabbat' : 'weekday';
  const info: HebcalDayInfo = {
    date: dateStr,
    weekday,
    weekday_name: WEEKDAY_NAMES[weekday],
    weekday_full: WEEKDAY_FULL[weekday],
    hebrew_date: hd.renderGematriya(true),
    holiday_name: holidayNames.length ? holidayNames.join(' · ') : null,
    parsha,
    day_type,
    is_shabbat,
    is_holiday: holidayFlag,
  };
  if (dayInfoCache.size > 1500) dayInfoCache.clear();
  dayInfoCache.set(dateStr, info);
  return info;
}

export function dayTypeLabel(dayType: DayType): string {
  return DAY_TYPE_LABELS[dayType];
}

export interface ComputedZmanim {
  date: string;
  alot_ms: number;
  sunrise_ms: number;
  chatzot_ms: number;
  sunset_ms: number;
  tzeit_ms: number;
}

const zmanimCache = new Map<string, ComputedZmanim>();

export function computeZmanim(dateStr: string, halachic: HalachicSettings): ComputedZmanim {
  const key = `${dateStr}|${halachic.city_lat}|${halachic.city_lon}|${halachic.tzeit_method}`;
  const cached = zmanimCache.get(key);
  if (cached) return cached;
  const gloc = new GeoLocation(halachic.city_name || 'Ramla', halachic.city_lat, halachic.city_lon, 0, TZ);
  const z = new Zmanim(gloc, new Date(`${dateStr}T12:00:00Z`), false);
  const alot_ms = z.alotHaShachar().getTime();
  const sunrise_ms = z.sunrise().getTime();
  const chatzot_ms = z.chatzot().getTime();
  const sunset_ms = z.sunset().getTime();
  let tzeit_ms: number;
  if (halachic.tzeit_method === 'minutes_72') {
    tzeit_ms = sunset_ms + 72 * 60000;
  } else if (halachic.tzeit_method === 'degrees_7_083') {
    tzeit_ms = z.tzeit(7.083).getTime();
  } else {
    tzeit_ms = z.tzeit(8.5).getTime();
  }
  const result: ComputedZmanim = { date: dateStr, alot_ms, sunrise_ms, chatzot_ms, sunset_ms, tzeit_ms };
  if (zmanimCache.size > 4000) zmanimCache.clear();
  zmanimCache.set(key, result);
  return result;
}

export function toZmanimDay(dateStr: string, halachic: HalachicSettings): ZmanimDay {
  const z = computeZmanim(dateStr, halachic);
  return {
    date: dateStr,
    alot_ms: z.alot_ms,
    sunrise_ms: z.sunrise_ms,
    chatzot_ms: z.chatzot_ms,
    sunset_ms: z.sunset_ms,
    tzeit_ms: z.tzeit_ms,
    alot_label: formatIsraelTime(z.alot_ms),
    sunrise_label: formatIsraelTime(z.sunrise_ms),
    chatzot_label: formatIsraelTime(z.chatzot_ms),
    sunset_label: formatIsraelTime(z.sunset_ms),
    tzeit_label: formatIsraelTime(z.tzeit_ms),
  };
}

export function resolveAnchorMs(anchor: Anchor, dateStr: string, halachic: HalachicSettings): number {
  const z = computeZmanim(dateStr, halachic);
  switch (anchor) {
    case 'alot_hashachar':
      return z.alot_ms;
    case 'sunrise':
      return z.sunrise_ms;
    case 'chatzot':
      return z.chatzot_ms;
    case 'sunset':
      return z.sunset_ms;
    case 'tzeit':
      return z.tzeit_ms;
    default:
      return z.sunrise_ms;
  }
}

export function getShabbatInfo(today: string, nowMs: number, halachic: HalachicSettings): ShabbatInfo {
  const weekday = getWeekdayYMD(today);
  let saturday = addDaysYMD(today, (6 - weekday + 7) % 7);
  let friday = addDaysYMD(saturday, -1);
  let satZ = computeZmanim(saturday, halachic);
  if (weekday === 6 && nowMs > satZ.tzeit_ms + 30 * 60000) {
    saturday = addDaysYMD(saturday, 7);
    friday = addDaysYMD(saturday, -1);
    satZ = computeZmanim(saturday, halachic);
  }
  const friZ = computeZmanim(friday, halachic);
  const info = getHebcalDayInfo(saturday);
  return {
    friday_date: friday,
    saturday_date: saturday,
    candle_ms: friZ.sunset_ms - halachic.candle_minutes * 60000,
    havdalah_ms: satZ.tzeit_ms,
    parsha: info.parsha,
    holiday: info.holiday_name,
  };
}

export function relativeLabel(actualMs: number, nowMs: number): string {
  const diff = Math.round((actualMs - nowMs) / 60000);
  if (Math.abs(diff) < 1) return 'עכשיו';
  if (diff > 0) {
    if (diff < 60) return `בעוד ${diff} דק׳`;
    const hours = Math.floor(diff / 60);
    const mins = diff % 60;
    return mins === 0 ? `בעוד ${hours} שע׳` : `בעוד ${hours} שע׳ ו־${mins} דק׳`;
  }
  const past = Math.abs(diff);
  if (past < 60) return `החל לפני ${past} דק׳`;
  const hours = Math.floor(past / 60);
  return `החל לפני ${hours} שע׳`;
}
