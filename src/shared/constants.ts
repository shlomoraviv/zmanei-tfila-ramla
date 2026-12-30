export type Role = 'super_admin' | 'gabai_manager' | 'gabai_regional';
export type Tefillah = 'shacharit' | 'mincha' | 'maariv';
export type DayType = 'weekday' | 'shabbat' | 'holiday';
export type Anchor = 'alot_hashachar' | 'sunrise' | 'chatzot' | 'sunset' | 'tzeit';
export type TimeSource = 'global' | 'custom';
export type AnnouncementType = 'general' | 'prayer_change' | 'event' | 'holiday' | 'urgent';
export type AnnouncementStatus = 'pending' | 'published' | 'rejected';
export type ApprovalMode = 'immediate' | 'approval';
export type OverrideKind = 'change' | 'cancel' | 'add';

export const ROLES: Role[] = ['super_admin', 'gabai_manager', 'gabai_regional'];
export const GABAI_ROLES: Role[] = ['gabai_manager', 'gabai_regional'];
export const ROLE_LABELS: Record<Role, string> = {
  super_admin: 'מנהל מערכת ראשי',
  gabai_manager: 'גבאי מנהל',
  gabai_regional: 'גבאי אזורי',
};
export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  super_admin: 'שליטה מלאה במערכת, במשתמשים, בהגדרות, בבתי הכנסת ובתוכן.',
  gabai_manager: 'ניהול כל בתי הכנסת בעיר, הזמנים, הפרטים והפרסומים. ללא ניהול משתמשים והגדרות מערכת.',
  gabai_regional: 'ניהול בתי הכנסת שהופקדו בידיו בלבד, בהתאם להרשאות שהוגדרו לו.',
};

export const TEFILLAH_ORDER: Tefillah[] = ['shacharit', 'mincha', 'maariv'];
export const TEFILLAH_LABELS: Record<Tefillah, string> = {
  shacharit: 'שחרית',
  mincha: 'מנחה',
  maariv: 'ערבית',
};
export const TEFILLAH_DESCRIPTIONS: Record<Tefillah, string> = {
  shacharit: 'תפילת הבוקר',
  mincha: 'תפילת אחר הצהריים',
  maariv: 'תפילת הערב',
};

export const DAY_TYPE_ORDER: DayType[] = ['weekday', 'shabbat', 'holiday'];
export const DAY_TYPE_LABELS: Record<DayType, string> = {
  weekday: 'ימי חול',
  shabbat: 'שבת',
  holiday: 'חגים ומועדים',
};

export const ANCHOR_ORDER: Anchor[] = ['alot_hashachar', 'sunrise', 'chatzot', 'sunset', 'tzeit'];
export const ANCHOR_LABELS: Record<Anchor, string> = {
  alot_hashachar: 'עלות השחר',
  sunrise: 'הנץ החמה',
  chatzot: 'חצות היום',
  sunset: 'שקיעה',
  tzeit: 'צאת הכוכבים',
};

export const WEEKDAY_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
export const WEEKDAY_FULL = [
  'יום ראשון',
  'יום שני',
  'יום שלישי',
  'יום רביעי',
  'יום חמישי',
  'יום שישי',
  'שבת',
];
export const WEEKDAY_SHORT = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];

export const NUSACH_UNSPECIFIED = 'לא צוין';
export const NUSACH_OPTIONS = ['ספרדי', 'אשכנזי', 'מזרחי', 'תימני', 'משולב', NUSACH_UNSPECIFIED];

export const ANNOUNCEMENT_TYPE_ORDER: AnnouncementType[] = [
  'general',
  'prayer_change',
  'event',
  'holiday',
  'urgent',
];
export const ANNOUNCEMENT_TYPE_LABELS: Record<AnnouncementType, string> = {
  general: 'הודעה כללית',
  prayer_change: 'שינוי זמני תפילה',
  event: 'אירוע ושיעור',
  holiday: 'חגים ומועדים',
  urgent: 'הודעה דחופה',
};

export const APPROVAL_LABELS: Record<ApprovalMode, string> = {
  immediate: 'פרסום מיידי',
  approval: 'דורש אישור מנהל',
};

export const ANNOUNCEMENT_STATUS_LABELS: Record<string, string> = {
  pending: 'ממתין לאישור',
  scheduled: 'מתוזמן לפרסום',
  published: 'פרסום פעיל',
  expired: 'פג תוקף',
  rejected: 'נדחה',
};

export const OVERRIDE_KIND_LABELS: Record<OverrideKind, string> = {
  change: 'שינוי זמן למניין קיים',
  cancel: 'ביטול מניין',
  add: 'הוספת מניין חד־פעמי',
};

export const TZEIT_METHOD_LABELS: Record<string, string> = {
  degrees_8_5: 'צאת הכוכבים 8.5° (שיטת הגאונים)',
  degrees_7_083: 'צאת הכוכבים 7.083° (שלושה כוכבים בינוניים)',
  minutes_72: 'צאת הכוכבים 72 דקות לאחר השקיעה (רבנו תם)',
};

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_AI_KEYS = 10;
export const INVITE_TTL_HOURS = 7 * 24;
