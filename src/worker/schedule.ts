import {
  TEFILLAH_ORDER,
  type Anchor,
  type DayType,
  type OverrideKind,
  type Role,
  type Tefillah,
  type TimeSource,
} from '../shared/constants';
import type {
  AdminMinyan,
  AdminOverride,
  AdminShulSummary,
  AppSettings,
  DaySchedule,
  HomePayload,
  MinyanRow,
  MinyanRuleInput,
  Occurrence,
  OverrideRow,
  PublicMeta,
  ShulDetail,
  ShulPagePayload,
  ShulPermissions,
  ShulRow,
  ShulSummary,
  TimeSpec,
  UpcomingPayload,
  ZmanimDay,
} from '../shared/types';
import { getPublicAnnouncements } from './announcements';
import {
  addDaysYMD,
  formatIsraelTime,
  getHebcalDayInfo,
  getIsraelDateString,
  getShabbatInfo,
  israelWallToMs,
  relativeLabel,
  resolveAnchorMs,
  toZmanimDay,
  type HebcalDayInfo,
} from './zmanim';
import { hhmmToMinutes, isDateYMD } from './validation';

export interface ParsedRule extends TimeSpec {
  id: string;
  day_type: DayType;
  weekdays: number[];
  updated_at: string;
}

export interface BundleMinyan extends MinyanRow {
  rules: ParsedRule[];
}

export interface ShulBundle {
  shul: ShulRow;
  minyanim: BundleMinyan[];
  overrides: OverrideRow[];
}

export interface RawOccurrence {
  identity: string;
  minyan_id: string | null;
  sort_order: number;
  tefillah: Tefillah;
  minyan_label: string;
  spec: TimeSpec;
  ms: number;
  time_source: TimeSource | 'override';
  is_override: boolean;
  override_kind: OverrideKind | 'regular';
  note: string | null;
}

export function parseRuleRow(row: {
  id: string;
  minyan_id: string;
  day_type: string;
  weekdays: string;
  kind: string;
  fixed_time: string | null;
  anchor: string | null;
  offset_min: number;
  updated_at: string;
}): ParsedRule {
  let weekdays: number[] = [];
  try {
    const parsed = JSON.parse(row.weekdays);
    if (Array.isArray(parsed)) weekdays = parsed.filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
  } catch {
    weekdays = [];
  }
  return {
    id: row.id,
    day_type: row.day_type as DayType,
    weekdays,
    kind: row.kind === 'halachic' ? 'halachic' : 'fixed',
    fixed_time: row.fixed_time,
    anchor: row.anchor as Anchor | null,
    offset_min: row.offset_min ?? 0,
    updated_at: row.updated_at,
  };
}

export async function loadShulBundles(
  db: D1Database,
  opts: { shulId?: string; activeOnly?: boolean } = {},
): Promise<ShulBundle[]> {
  const activeOnly = opts.activeOnly ?? true;
  let shuls: ShulRow[];
  if (opts.shulId) {
    const sql = activeOnly ? 'SELECT * FROM shuls WHERE id = ? AND active = 1' : 'SELECT * FROM shuls WHERE id = ?';
    const row = await db.prepare(sql).bind(opts.shulId).first<ShulRow>();
    shuls = row ? [row] : [];
  } else {
    const sql = activeOnly
      ? 'SELECT * FROM shuls WHERE active = 1 ORDER BY sort_order, name'
      : 'SELECT * FROM shuls ORDER BY sort_order, name';
    shuls = (await db.prepare(sql).all<ShulRow>()).results ?? [];
  }
  if (!shuls.length) return [];
  const ids = shuls.map((s) => s.id);
  const marks = ids.map(() => '?').join(',');
  const minyans = (await db.prepare(`SELECT * FROM minyanim WHERE shul_id IN (${marks}) ORDER BY sort_order, created_at`).bind(...ids).all<MinyanRow>()).results ?? [];
  const minyanIds = minyans.map((m) => m.id);
  const rules = minyanIds.length
    ? (await db.prepare(`SELECT * FROM minyan_rules WHERE minyan_id IN (${minyanIds.map(() => '?').join(',')}) ORDER BY created_at, id`).bind(...minyanIds).all<{
        id: string;
        minyan_id: string;
        day_type: string;
        weekdays: string;
        kind: string;
        fixed_time: string | null;
        anchor: string | null;
        offset_min: number;
        updated_at: string;
      }>()).results ?? []
    : [];
  const overrides = (await db.prepare(`SELECT * FROM schedule_overrides WHERE shul_id IN (${marks}) ORDER BY created_at, id`).bind(...ids).all<OverrideRow>()).results ?? [];
  const rulesByMinyan = new Map<string, ParsedRule[]>();
  for (const row of rules) {
    const parsed = parseRuleRow(row);
    const list = rulesByMinyan.get(row.minyan_id) ?? [];
    list.push(parsed);
    rulesByMinyan.set(row.minyan_id, list);
  }
  const minyansByShul = new Map<string, BundleMinyan[]>();
  for (const m of minyans) {
    const list = minyansByShul.get(m.shul_id) ?? [];
    list.push({ ...m, rules: rulesByMinyan.get(m.id) ?? [] });
    minyansByShul.set(m.shul_id, list);
  }
  const overridesByShul = new Map<string, OverrideRow[]>();
  for (const ov of overrides) {
    const list = overridesByShul.get(ov.shul_id) ?? [];
    list.push(ov);
    overridesByShul.set(ov.shul_id, list);
  }
  return shuls.map((shul) => ({
    shul,
    minyanim: minyansByShul.get(shul.id) ?? [],
    overrides: overridesByShul.get(shul.id) ?? [],
  }));
}

export function resolveSpecMs(spec: TimeSpec, dateStr: string, halachic: AppSettings['halachic']): number {
  if (spec.kind === 'fixed' && spec.fixed_time) {
    return israelWallToMs(dateStr, hhmmToMinutes(spec.fixed_time));
  }
  if (spec.kind === 'halachic' && spec.anchor) {
    return resolveAnchorMs(spec.anchor, dateStr, halachic) + (spec.offset_min ?? 0) * 60000;
  }
  return resolveAnchorMs('sunrise', dateStr, halachic);
}

function pickCustomRule(rules: ParsedRule[], info: HebcalDayInfo): ParsedRule | null {
  const candidatesFor = (dayType: DayType) =>
    rules
      .filter((r) => r.day_type === dayType && r.weekdays.includes(info.weekday))
      .sort((a, b) => {
        if (a.weekdays.length !== b.weekdays.length) return a.weekdays.length - b.weekdays.length;
        if (a.updated_at !== b.updated_at) return a.updated_at < b.updated_at ? 1 : -1;
        return a.id < b.id ? 1 : -1;
      });
  let chosen = candidatesFor(info.day_type)[0] ?? null;
  if (!chosen && info.day_type === 'holiday') {
    chosen = candidatesFor(info.is_shabbat ? 'shabbat' : 'weekday')[0] ?? null;
  }
  return chosen;
}

function resolveMinyanRegular(
  minyan: BundleMinyan,
  info: HebcalDayInfo,
  dateStr: string,
  settings: AppSettings,
): RawOccurrence | null {
  if (!minyan.active) return null;
  if (minyan.time_source === 'global') {
    if (!(minyan.days_mask & (1 << info.weekday))) return null;
    const spec = settings.prayer_defaults[minyan.tefillah][info.day_type];
    return {
      identity: minyan.id,
      minyan_id: minyan.id,
      sort_order: minyan.sort_order,
      tefillah: minyan.tefillah,
      minyan_label: minyan.label,
      spec,
      ms: resolveSpecMs(spec, dateStr, settings.halachic),
      time_source: 'global',
      is_override: false,
      override_kind: 'regular',
      note: null,
    };
  }
  const rule = pickCustomRule(minyan.rules, info);
  if (!rule) return null;
  const spec: TimeSpec = { kind: rule.kind, fixed_time: rule.fixed_time, anchor: rule.anchor, offset_min: rule.offset_min };
  return {
    identity: minyan.id,
    minyan_id: minyan.id,
    sort_order: minyan.sort_order,
    tefillah: minyan.tefillah,
    minyan_label: minyan.label,
    spec,
    ms: resolveSpecMs(spec, dateStr, settings.halachic),
    time_source: 'custom',
    is_override: false,
    override_kind: 'regular',
    note: null,
  };
}

export function specFromOverride(ov: OverrideRow): TimeSpec {
  return {
    kind: ov.time_kind === 'halachic' ? 'halachic' : 'fixed',
    fixed_time: ov.fixed_time,
    anchor: ov.anchor,
    offset_min: ov.offset_min ?? 0,
  };
}

export function resolveDayRaw(bundle: ShulBundle, dateStr: string, settings: AppSettings): RawOccurrence[] {
  const info = getHebcalDayInfo(dateStr);
  const raws: RawOccurrence[] = [];
  for (const minyan of bundle.minyanim) {
    const resolved = resolveMinyanRegular(minyan, info, dateStr, settings);
    if (resolved) raws.push(resolved);
  }
  const minyanById = new Map(bundle.minyanim.map((m) => [m.id, m]));
  const dayOverrides = bundle.overrides
    .filter((ov) => ov.start_date <= dateStr && dateStr <= ov.end_date)
    .sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id < b.id ? -1 : 1));
  for (const ov of dayOverrides) {
    if (ov.kind === 'cancel') {
      if (!ov.target_minyan_id) continue;
      const idx = raws.findIndex((r) => r.identity === ov.target_minyan_id);
      if (idx >= 0) raws.splice(idx, 1);
      continue;
    }
    if (ov.kind === 'change') {
      if (!ov.target_minyan_id) continue;
      const target = minyanById.get(ov.target_minyan_id);
      if (!target) continue;
      const existingIdx = raws.findIndex((r) => r.identity === target.id || r.minyan_id === target.id);
      const existing = existingIdx >= 0 ? raws[existingIdx] : null;
      if (existingIdx >= 0) raws.splice(existingIdx, 1);
      const spec = specFromOverride(ov);
      raws.push({
        identity: `ov:${ov.id}`,
        minyan_id: target.id,
        sort_order: target.sort_order,
        tefillah: existing?.tefillah ?? target.tefillah,
        minyan_label: existing?.minyan_label ?? target.label,
        spec,
        ms: resolveSpecMs(spec, dateStr, settings.halachic),
        time_source: 'override',
        is_override: true,
        override_kind: 'change',
        note: ov.note || null,
      });
      continue;
    }
    if (ov.kind === 'add') {
      if (!ov.tefillah) continue;
      const spec = specFromOverride(ov);
      raws.push({
        identity: `ov:${ov.id}`,
        minyan_id: null,
        sort_order: 500,
        tefillah: ov.tefillah,
        minyan_label: ov.label || 'מניין נוסף',
        spec,
        ms: resolveSpecMs(spec, dateStr, settings.halachic),
        time_source: 'override',
        is_override: true,
        override_kind: 'add',
        note: ov.note || null,
      });
    }
  }
  raws.sort((a, b) => {
    if (a.ms !== b.ms) return a.ms - b.ms;
    const ta = TEFILLAH_ORDER.indexOf(a.tefillah);
    const tb = TEFILLAH_ORDER.indexOf(b.tefillah);
    if (ta !== tb) return ta - tb;
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
    return a.minyan_label.localeCompare(b.minyan_label, 'he');
  });
  return raws;
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)) * 10) / 10;
}

export function shulDistance(shul: ShulRow, lat: number | null, lon: number | null): number | null {
  if (lat === null || lon === null) return null;
  return haversineKm(lat, lon, shul.latitude, shul.longitude);
}

export function toPublicOccurrence(shul: ShulRow, raw: RawOccurrence, dateStr: string, nowMs: number, distanceKm: number | null): Occurrence {
  return {
    key: `${shul.id}:${dateStr}:${raw.identity}`,
    shul_id: shul.id,
    shul_name: shul.name,
    neighborhood: shul.neighborhood,
    address: shul.address,
    nusach: shul.nusach,
    tefillah: raw.tefillah,
    minyan_label: raw.minyan_label,
    time_label: formatIsraelTime(raw.ms),
    actual_ms: raw.ms,
    date: dateStr,
    is_override: raw.is_override,
    override_kind: raw.override_kind,
    note: raw.note,
    time_source: raw.time_source,
    distance_km: distanceKm,
    relative: relativeLabel(raw.ms, nowMs),
  };
}

export function imageUrlForKey(key: string | null): string | null {
  return key ? `/files/${key}` : null;
}

export function toShulDetail(shul: ShulRow): ShulDetail {
  return {
    id: shul.id,
    name: shul.name,
    neighborhood: shul.neighborhood,
    address: shul.address,
    nusach: shul.nusach,
    description: shul.description,
    phone: shul.phone,
    contact_name: shul.contact_name,
    image_url: imageUrlForKey(shul.image_key),
    image_alt: shul.image_alt || shul.name,
    latitude: shul.latitude,
    longitude: shul.longitude,
    cover_seed: shul.cover_seed,
    active: Boolean(shul.active),
  };
}

export function buildPublicMeta(settings: AppSettings, bundles: ShulBundle[], assistantConfigured: boolean): PublicMeta {
  const neighborhoods = Array.from(new Set(bundles.map((b) => b.shul.neighborhood).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'he'));
  const nusachim = Array.from(new Set(bundles.map((b) => b.shul.nusach).filter((n) => n && n !== 'לא צוין'))).sort((a, b) => a.localeCompare(b, 'he'));
  return {
    app_name: 'לוח התפילות של רמלה',
    city_name: settings.halachic.city_name,
    neighborhoods,
    nusachim,
    assistant: {
      enabled: settings.assistant.enabled,
      configured: settings.assistant.enabled && assistantConfigured,
      greeting: settings.assistant.greeting,
      suggested_questions: settings.assistant.suggested_questions,
    },
  };
}

export async function buildHomePayload(db: D1Database, settings: AppSettings, nowMs: number, assistantConfigured: boolean): Promise<HomePayload> {
  const bundles = await loadShulBundles(db, { activeOnly: true });
  const today = getIsraelDateString(nowMs);
  const tomorrow = addDaysYMD(today, 1);
  const upcoming: Occurrence[] = [];
  const shuls: ShulSummary[] = [];
  let prayersToday = 0;
  for (const bundle of bundles) {
    const rawsToday = resolveDayRaw(bundle, today, settings);
    const rawsTomorrow = resolveDayRaw(bundle, tomorrow, settings);
    prayersToday += rawsToday.length;
    const nextToday = rawsToday.find((r) => r.ms >= nowMs - 15 * 60000) ?? null;
    const nextTomorrow = rawsTomorrow.find((r) => r.ms >= nowMs - 15 * 60000) ?? null;
    const nextRaw = nextToday ?? nextTomorrow;
    const nextDate = nextToday ? today : nextTomorrow ? tomorrow : null;
    const nextOccurrence = nextRaw && nextDate ? toPublicOccurrence(bundle.shul, nextRaw, nextDate, nowMs, null) : null;
    shuls.push({
      ...toShulDetail(bundle.shul),
      next_prayer: nextOccurrence,
      prayers_today: rawsToday.length,
      distance_km: null,
    });
    for (const [date, raws] of [
      [today, rawsToday],
      [tomorrow, rawsTomorrow],
    ] as const) {
      for (const raw of raws) {
        if (raw.ms >= nowMs - 15 * 60000 && raw.ms <= nowMs + 34 * 3600000) {
          upcoming.push(toPublicOccurrence(bundle.shul, raw, date, nowMs, null));
        }
      }
    }
  }
  upcoming.sort((a, b) => a.actual_ms - b.actual_ms || a.shul_name.localeCompare(b.shul_name, 'he'));
  const shulsSorted = [...shuls].sort((a, b) => a.name.localeCompare(b.name, 'he'));
  const announcements = await getPublicAnnouncements(db, { nowMs, limit: 20 });
  const info = getHebcalDayInfo(today);
  const zmanim = toZmanimDay(today, settings.halachic);
  return {
    server_now: nowMs,
    today,
    hebrew_date: info.hebrew_date,
    holiday_name: info.holiday_name,
    day_type: info.day_type,
    zmanim,
    meta: buildPublicMeta(settings, bundles, assistantConfigured),
    shuls: shulsSorted,
    upcoming: upcoming.slice(0, 12),
    all_upcoming_count: upcoming.length,
    announcements,
    stats: {
      shuls: bundles.length,
      prayers_today: prayersToday,
      active_announcements: announcements.length,
      neighborhoods: new Set(bundles.map((b) => b.shul.neighborhood)).size,
    },
  };
}

export async function buildUpcomingPayload(
  db: D1Database,
  settings: AppSettings,
  nowMs: number,
  opts: { neighborhood?: string | null; lat?: number | null; lon?: number | null } = {},
): Promise<UpcomingPayload> {
  const bundles = await loadShulBundles(db, { activeOnly: true });
  const today = getIsraelDateString(nowMs);
  const tomorrow = addDaysYMD(today, 1);
  const hasGeo = typeof opts.lat === 'number' && typeof opts.lon === 'number';
  const neighborhood = opts.neighborhood?.trim() || null;
  const items: Occurrence[] = [];
  for (const bundle of bundles) {
    if (neighborhood && bundle.shul.neighborhood !== neighborhood) continue;
    const distance = hasGeo ? shulDistance(bundle.shul, opts.lat ?? null, opts.lon ?? null) : null;
    if (hasGeo && distance !== null && distance > 12) continue;
    for (const [date, raws] of [
      [today, resolveDayRaw(bundle, today, settings)],
      [tomorrow, resolveDayRaw(bundle, tomorrow, settings)],
    ] as const) {
      for (const raw of raws) {
        if (raw.ms >= nowMs - 15 * 60000 && raw.ms <= nowMs + 30 * 3600000) {
          items.push(toPublicOccurrence(bundle.shul, raw, date, nowMs, distance));
        }
      }
    }
  }
  items.sort((a, b) => a.actual_ms - b.actual_ms || (a.distance_km ?? 999) - (b.distance_km ?? 999));
  const neighborhoods = Array.from(new Set(bundles.map((b) => b.shul.neighborhood))).sort((a, b) => a.localeCompare(b, 'he'));
  return {
    server_now: nowMs,
    location: {
      mode: hasGeo ? 'geo' : neighborhood ? 'neighborhood' : 'all',
      label: hasGeo ? 'סביב המיקום שלך' : neighborhood ? `שכונת ${neighborhood}` : 'כל רמלה',
      neighborhood,
      lat: hasGeo ? opts.lat ?? null : null,
      lon: hasGeo ? opts.lon ?? null : null,
    },
    upcoming: items.slice(0, 80),
    neighborhoods,
  };
}

export async function buildShulPagePayload(
  db: D1Database,
  shulId: string,
  settings: AppSettings,
  nowMs: number,
  assistantConfigured: boolean,
): Promise<ShulPagePayload | null> {
  const bundles = await loadShulBundles(db, { shulId, activeOnly: true });
  const bundle = bundles[0];
  if (!bundle) return null;
  const today = getIsraelDateString(nowMs);
  const days: DaySchedule[] = [];
  for (let i = 0; i < 7; i += 1) {
    const date = addDaysYMD(today, i);
    const info = getHebcalDayInfo(date);
    const raws = resolveDayRaw(bundle, date, settings);
    days.push({
      date,
      weekday: info.weekday,
      weekday_name: info.weekday_full,
      hebrew_date: info.hebrew_date,
      label: i === 0 ? 'היום' : i === 1 ? 'מחר' : info.weekday_full,
      holiday_name: info.holiday_name,
      parsha: info.parsha,
      day_type: info.day_type,
      is_shabbat: info.is_shabbat,
      occurrences: raws.map((r) => toPublicOccurrence(bundle.shul, r, date, nowMs, null)),
      zmanim: toZmanimDay(date, settings.halachic),
    });
  }
  const announcements = await getPublicAnnouncements(db, { shulId, nowMs, limit: 20 });
  return {
    server_now: nowMs,
    today,
    meta: buildPublicMeta(settings, bundles, assistantConfigured),
    shul: toShulDetail(bundle.shul),
    days,
    zmanim_today: toZmanimDay(today, settings.halachic),
    shabbat: getShabbatInfo(today, nowMs, settings.halachic),
    announcements,
  };
}

export function parseMinyanRules(rules: Array<{ day_type: string; weekdays: number[]; kind: string; fixed_time: string | null; anchor: string | null; offset_min: number }>): MinyanRuleInput[] {
  return rules.map((r) => ({
    day_type: r.day_type as DayType,
    weekdays: r.weekdays,
    kind: r.kind === 'halachic' ? 'halachic' : 'fixed',
    fixed_time: r.fixed_time,
    anchor: r.anchor as Anchor | null,
    offset_min: r.offset_min ?? 0,
  }));
}

export interface PermissionLookup {
  role: Role;
  isSuper: boolean;
  isManager: boolean;
  assigned: Map<string, { details: boolean; times: boolean; announcements: boolean }>;
}

export function permissionForShul(lookup: PermissionLookup, shulId: string): ShulPermissions {
  if (lookup.isSuper) {
    return { can_edit_details: true, can_edit_times: true, can_manage_announcements: true, can_manage_shul: true };
  }
  if (lookup.isManager) {
    return { can_edit_details: true, can_edit_times: true, can_manage_announcements: true, can_manage_shul: false };
  }
  const a = lookup.assigned.get(shulId);
  return {
    can_edit_details: Boolean(a?.details),
    can_edit_times: Boolean(a?.times),
    can_manage_announcements: Boolean(a?.announcements),
    can_manage_shul: false,
  };
}

export function toAdminShulSummary(bundle: ShulBundle, permissions: ShulPermissions, pendingCount: number): AdminShulSummary {
  const globalCount = bundle.minyanim.filter((m) => m.time_source === 'global').length;
  return {
    id: bundle.shul.id,
    name: bundle.shul.name,
    neighborhood: bundle.shul.neighborhood,
    address: bundle.shul.address,
    nusach: bundle.shul.nusach,
    image_url: imageUrlForKey(bundle.shul.image_key),
    cover_seed: bundle.shul.cover_seed,
    active: Boolean(bundle.shul.active),
    minyan_count: bundle.minyanim.length,
    global_count: globalCount,
    custom_count: bundle.minyanim.length - globalCount,
    override_count: bundle.overrides.length,
    pending_announcements: pendingCount,
    permissions,
    updated_at: bundle.shul.updated_at,
  };
}

export function toAdminMinyan(minyan: BundleMinyan): AdminMinyan {
  return {
    ...minyan,
    rules: minyan.rules.map((r) => ({
      day_type: r.day_type,
      weekdays: r.weekdays,
      kind: r.kind,
      fixed_time: r.fixed_time,
      anchor: r.anchor,
      offset_min: r.offset_min,
    })),
  };
}

export function toAdminOverride(ov: OverrideRow, bundle: ShulBundle, today: string): AdminOverride {
  const target = ov.target_minyan_id ? bundle.minyanim.find((m) => m.id === ov.target_minyan_id) : null;
  // created_by_name is filled by the route when it has access to the users table.
  return {
    ...ov,
    target_label: target ? `${target.label}` : null,
    created_by_name: null,
    active_today: ov.start_date <= today && today <= ov.end_date,
  };
}

export function isGeoCoordinate(lat: unknown, lon: unknown): boolean {
  return typeof lat === 'number' && typeof lon === 'number' && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}

export function isYmd(value: unknown): value is string {
  return typeof value === 'string' && isDateYMD(value);
}

export type { ZmanimDay };
