import {
  ANCHOR_ORDER,
  ANNOUNCEMENT_TYPE_ORDER,
  DAY_TYPE_ORDER,
  TEFILLAH_ORDER,
  type Anchor,
  type AnnouncementType,
  type ApprovalMode,
  type DayType,
} from '../shared/constants';
import type {
  AppSettings,
  AssistantSettings,
  GlobalPrayerDefaults,
  HalachicSettings,
  PublicationPolicy,
  TimeSpec,
} from '../shared/types';
import { badRequest } from './errors';
import { isRecord, isHHMM, normalizeIsoDateTime, toBool, toInt, toNumber, reqString, pickEnum } from './validation';

export const DEFAULT_SETTINGS: AppSettings = {
  prayer_defaults: {
    shacharit: {
      weekday: { kind: 'fixed', fixed_time: '06:30', anchor: null, offset_min: 0 },
      shabbat: { kind: 'fixed', fixed_time: '08:00', anchor: null, offset_min: 0 },
      holiday: { kind: 'fixed', fixed_time: '07:30', anchor: null, offset_min: 0 },
    },
    mincha: {
      weekday: { kind: 'fixed', fixed_time: '13:30', anchor: null, offset_min: 0 },
      shabbat: { kind: 'halachic', fixed_time: null, anchor: 'sunset', offset_min: -45 },
      holiday: { kind: 'fixed', fixed_time: '13:30', anchor: null, offset_min: 0 },
    },
    maariv: {
      weekday: { kind: 'halachic', fixed_time: null, anchor: 'tzeit', offset_min: 0 },
      shabbat: { kind: 'halachic', fixed_time: null, anchor: 'tzeit', offset_min: 0 },
      holiday: { kind: 'halachic', fixed_time: null, anchor: 'tzeit', offset_min: 0 },
    },
  },
  publication_policy: {
    gabai_manager: {
      general: 'immediate',
      prayer_change: 'immediate',
      event: 'immediate',
      holiday: 'immediate',
      urgent: 'immediate',
    },
    gabai_regional: {
      general: 'approval',
      prayer_change: 'approval',
      event: 'approval',
      holiday: 'approval',
      urgent: 'approval',
    },
  },
  assistant: {
    enabled: true,
    model: 'gemini-3.5-flash-lite',
    greeting:
      'שלום! אני העוזר של לוח התפילות של רמלה. אפשר לשאול אותי על זמני תפילות, מניינים קרובים ובתי כנסת לפי שכונה או נוסח.',
    instructions:
      'ענה בעברית, בקצרה, בסבר פנים יפות ובלי ניסוחים מסורבלים. העדף תשובה מעשית שמאפשרת להגיע למניין.',
    suggested_questions: [
      'מתי יש ערבית עכשיו באזור שלי?',
      'איפה יש מניין שחרית מוקדם?',
      'איזה בתי כנסת באזור שלי מתפללים נוסח ספרדי?',
      'מתי המניין הקרוב ביותר למנחה?',
    ],
    daily_per_ip: 30,
    daily_global: 300,
    monthly_global: 3000,
    max_output_tokens: 700,
    temperature: 0.2,
    fallback_enabled: true,
  },
  halachic: {
    city_name: 'רמלה',
    city_lat: 31.929,
    city_lon: 34.8665,
    tzeit_method: 'degrees_8_5',
    candle_minutes: 18,
  },
};

const SETTING_KEYS = ['prayer_defaults', 'publication_policy', 'assistant', 'halachic'] as const;

function cloneDefaults(): AppSettings {
  return JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as AppSettings;
}

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function normalizeTimeSpec(value: unknown, field: string, label: string): TimeSpec {
  if (!isRecord(value)) throw badRequest(`הגדרת הזמן של ${label} חסרה`, { [field]: 'הגדרה חסרה' });
  const kind = pickEnum(value.kind, ['fixed', 'halachic'] as const, field, `${label} — סוג זמן`);
  if (kind === 'fixed') {
    if (typeof value.fixed_time !== 'string' || !isHHMM(value.fixed_time)) {
      throw badRequest(`יש להזין שעה תקינה עבור ${label}`, { [field]: 'שעה בפורמט HH:MM' });
    }
    return { kind: 'fixed', fixed_time: value.fixed_time, anchor: null, offset_min: 0 };
  }
  const anchor = pickEnum(value.anchor, ANCHOR_ORDER as readonly Anchor[], `${field}.anchor`, `${label} — עוגן הלכתי`);
  const offset = value.offset_min === undefined || value.offset_min === null || value.offset_min === '' ? 0 : toInt(value.offset_min, `${field}.offset_min`, `${label} — תוספת דקות`, -180, 180);
  return { kind: 'halachic', fixed_time: null, anchor, offset_min: offset };
}

export function normalizeGlobalPrayerDefaults(value: unknown): GlobalPrayerDefaults {
  if (!isRecord(value)) throw badRequest('הגדרות ברירת המחדל לתפילות אינן תקינות');
  const out = {} as GlobalPrayerDefaults;
  for (const tefillah of TEFILLAH_ORDER) {
    const group = value[tefillah];
    if (!isRecord(group)) throw badRequest(`חסרה הגדרה עבור ${tefillah}`);
    const dayMap = {} as Record<DayType, TimeSpec>;
    for (const dayType of DAY_TYPE_ORDER) {
      dayMap[dayType] = normalizeTimeSpec(group[dayType], `${tefillah}.${dayType}`, `${tefillah} ${dayType}`);
    }
    out[tefillah] = dayMap;
  }
  return out;
}

export function normalizePublicationPolicy(value: unknown): PublicationPolicy {
  if (!isRecord(value)) throw badRequest('מדיניות הפרסום אינה תקינה');
  const build = (role: 'gabai_manager' | 'gabai_regional') => {
    const roleMap = value[role];
    if (!isRecord(roleMap)) throw badRequest('מדיניות הפרסום חסרה עבור אחד התפקידים');
    const out = {} as Record<AnnouncementType, ApprovalMode>;
    for (const type of ANNOUNCEMENT_TYPE_ORDER) {
      out[type] = pickEnum(roleMap[type], ['immediate', 'approval'] as const, `${role}.${type}`, 'מדיניות פרסום');
    }
    return out;
  };
  return { gabai_manager: build('gabai_manager'), gabai_regional: build('gabai_regional') };
}

export function normalizeAssistantSettings(value: unknown): AssistantSettings {
  if (!isRecord(value)) throw badRequest('הגדרות העוזר אינן תקינות');
  const model = reqString(value.model, 'model', 'מודל AI', { min: 2, max: 80 });
  if (!/^[a-zA-Z0-9._-]+$/.test(model)) {
    throw badRequest('שם המודל יכול להכיל אותיות אנגליות, ספרות, נקודה, מקף וקו תחתון בלבד', { model: 'שם מודל לא תקין' });
  }
  const greeting = reqString(value.greeting, 'greeting', 'הודעת פתיחה', { min: 5, max: 500 });
  const instructions = reqString(value.instructions, 'instructions', 'הנחיות התנהגות', { min: 10, max: 2000 });
  const rawQuestions = Array.isArray(value.suggested_questions) ? value.suggested_questions : [];
  if (rawQuestions.length > 6) throw badRequest('אפשר להגדיר עד 6 שאלות לדוגמה', { suggested_questions: 'עד 6 שאלות' });
  const questions: string[] = [];
  for (const q of rawQuestions) {
    if (typeof q !== 'string') throw badRequest('שאלה לדוגמה אינה תקינה', { suggested_questions: 'ערך לא תקין' });
    const trimmed = q.trim();
    if (!trimmed) continue;
    if (trimmed.length > 120) throw badRequest('שאלה לדוגמה ארוכה מדי (עד 120 תווים)', { suggested_questions: 'שאלה ארוכה מדי' });
    questions.push(trimmed);
  }
  const daily_per_ip = toInt(value.daily_per_ip, 'daily_per_ip', 'מכסה יומית לגולש', 1, 1000);
  const daily_global = toInt(value.daily_global, 'daily_global', 'מכסה יומית כללית', 1, 10000);
  const monthly_global = toInt(value.monthly_global, 'monthly_global', 'מכסה חודשית כללית', 1, 100000);
  if (monthly_global < daily_global) {
    throw badRequest('המכסה החודשית חייבת להיות גדולה או שווה למכסה היומית', { monthly_global: 'קטנה מהמכסה היומית' });
  }
  const max_output_tokens = toInt(value.max_output_tokens, 'max_output_tokens', 'אורך תשובה מרבי', 64, 4096);
  const temperature = toNumber(value.temperature, 'temperature', 'יצירתיות', 0, 1.5);
  return {
    enabled: toBool(value.enabled),
    model,
    greeting,
    instructions,
    suggested_questions: questions,
    daily_per_ip,
    daily_global,
    monthly_global,
    max_output_tokens,
    temperature,
    fallback_enabled: toBool(value.fallback_enabled, true),
  };
}

export function normalizeHalachicSettings(value: unknown): HalachicSettings {
  if (!isRecord(value)) throw badRequest('הגדרות זמני ההלכה אינן תקינות');
  return {
    city_name: reqString(value.city_name, 'city_name', 'שם העיר', { min: 2, max: 60 }),
    city_lat: toNumber(value.city_lat, 'city_lat', 'קו רוחב', 29, 34),
    city_lon: toNumber(value.city_lon, 'city_lon', 'קו אורך', 33, 36),
    tzeit_method: pickEnum(value.tzeit_method, ['degrees_8_5', 'degrees_7_083', 'minutes_72'] as const, 'tzeit_method', 'שיטת צאת הכוכבים'),
    candle_minutes: toInt(value.candle_minutes, 'candle_minutes', 'דקות לפני השקיעה להדלקת נרות', 0, 120),
  };
}

function mergeSettings(raw: Partial<Record<(typeof SETTING_KEYS)[number], unknown>>): AppSettings {
  const defaults = cloneDefaults();
  const result: AppSettings = defaults;
  if (isRecord(raw.prayer_defaults)) {
    for (const tefillah of TEFILLAH_ORDER) {
      const group = raw.prayer_defaults[tefillah];
      if (!isRecord(group)) continue;
      for (const dayType of DAY_TYPE_ORDER) {
        const spec = group[dayType];
        if (isRecord(spec) && (spec.kind === 'fixed' || spec.kind === 'halachic')) {
          try {
            result.prayer_defaults[tefillah][dayType] = normalizeTimeSpec(spec, 'x', 'x');
          } catch {
            // keep default for malformed stored data
          }
        }
      }
    }
  }
  if (isRecord(raw.publication_policy)) {
    for (const role of ['gabai_manager', 'gabai_regional'] as const) {
      const roleMap = raw.publication_policy[role];
      if (!isRecord(roleMap)) continue;
      for (const type of ANNOUNCEMENT_TYPE_ORDER) {
        if (roleMap[type] === 'immediate' || roleMap[type] === 'approval') {
          result.publication_policy[role][type] = roleMap[type];
        }
      }
    }
  }
  if (isRecord(raw.assistant)) {
    try {
      result.assistant = normalizeAssistantSettings({ ...defaults.assistant, ...raw.assistant });
    } catch {
      // ignore malformed stored assistant settings
    }
  }
  if (isRecord(raw.halachic)) {
    try {
      result.halachic = normalizeHalachicSettings({ ...defaults.halachic, ...raw.halachic });
    } catch {
      // ignore malformed stored halachic settings
    }
  }
  return result;
}

export async function getSettings(db: D1Database): Promise<AppSettings> {
  const rows = await db
    .prepare(`SELECT key, value FROM settings WHERE key IN (${SETTING_KEYS.map(() => '?').join(',')})`)
    .bind(...SETTING_KEYS)
    .all<{ key: string; value: string }>();
  const raw: Partial<Record<(typeof SETTING_KEYS)[number], unknown>> = {};
  for (const row of rows.results ?? []) {
    if ((SETTING_KEYS as readonly string[]).includes(row.key)) {
      raw[row.key as (typeof SETTING_KEYS)[number]] = parseJson(row.value);
    }
  }
  return mergeSettings(raw);
}

export async function getSetting<T>(db: D1Database, key: string, fallback: T): Promise<T> {
  const row = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(key).first<{ value: string }>();
  if (!row) return fallback;
  const parsed = parseJson(row.value);
  return (parsed === null ? fallback : parsed) as T;
}

export async function setSetting(db: D1Database, key: string, value: unknown, userId: string | null): Promise<void> {
  await db
    .prepare(
      `INSERT INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
    )
    .bind(key, JSON.stringify(value), new Date().toISOString(), userId)
    .run();
}

export { normalizeIsoDateTime };
