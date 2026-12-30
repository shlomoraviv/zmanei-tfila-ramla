import { NUSACH_UNSPECIFIED } from '../shared/constants';
import type { Anchor, AnnouncementType, DayType, OverrideKind, Role, Tefillah, TimeSource } from '../shared/constants';
import { SCHEMA_SQL, SCHEMA_VERSION } from './schema';
import { DEFAULT_SETTINGS } from './settings';
import { addDaysYMD, getIsraelDateString } from './zmanim';
import { randomId } from './crypto';

interface SeedRule {
  day_type: DayType;
  weekdays: number[];
  kind: 'fixed' | 'halachic';
  fixed_time?: string;
  anchor?: Anchor;
  offset_min?: number;
}

interface SeedMinyan {
  key: string;
  tefillah: Tefillah;
  label: string;
  source: TimeSource;
  days_mask?: number;
  rules?: SeedRule[];
}

interface SeedShul {
  id: string;
  name: string;
  neighborhood: string;
  address: string;
  description: string;
  nusach: string;
  phone: string;
  contact_name: string;
  latitude: number;
  longitude: number;
  cover_seed: number;
  minyanim: SeedMinyan[];
}

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];
const SUN_FRI = [0, 1, 2, 3, 4, 5];
const FRI_ONLY = [5];
const SHABBAT = [6];

const fix = (day_type: DayType, weekdays: number[], fixed_time: string): SeedRule => ({
  day_type,
  weekdays,
  kind: 'fixed',
  fixed_time,
});
const hal = (day_type: DayType, weekdays: number[], anchor: Anchor, offset_min = 0): SeedRule => ({
  day_type,
  weekdays,
  kind: 'halachic',
  anchor,
  offset_min,
});

const SHULS: SeedShul[] = [
  {
    id: 'or-halevana',
    name: 'אור הלבנה',
    neighborhood: 'נווה דוד',
    address: 'רחוב התאנה 14 (כתובת לדוגמה)',
    description:
      'קהילה ספרדית חמה ופעילה עם כמה מניינים לאורך היום, שיעורי תורה בין מנחה לערבית ופעילות תוססת לילדים ולנוער. (נתוני הדגמה)',
    nusach: 'ספרדי',
    phone: '03-555-0101',
    contact_name: 'ועד הקהילה',
    latitude: 31.9322,
    longitude: 34.8584,
    cover_seed: 1,
    minyanim: [
      {
        key: 'shacharit-vatikin',
        tefillah: 'shacharit',
        label: 'ותיקין',
        source: 'custom',
        rules: [
          hal('weekday', SUN_FRI, 'sunrise', 0),
          hal('shabbat', SHABBAT, 'sunrise', 0),
          hal('holiday', ALL_DAYS, 'sunrise', 0),
        ],
      },
      { key: 'shacharit-1', tefillah: 'shacharit', label: 'מניין ראשון', source: 'global', days_mask: 127 },
      {
        key: 'shacharit-2',
        tefillah: 'shacharit',
        label: 'מניין שני',
        source: 'custom',
        rules: [fix('weekday', SUN_FRI, '07:45'), fix('shabbat', SHABBAT, '08:30'), fix('holiday', ALL_DAYS, '08:15')],
      },
      { key: 'mincha-1', tefillah: 'mincha', label: 'מנחה', source: 'global', days_mask: 127 },
      {
        key: 'mincha-2',
        tefillah: 'mincha',
        label: 'מנחה קטנה',
        source: 'custom',
        rules: [hal('weekday', [0, 1, 2, 3, 4], 'sunset', -25), hal('weekday', FRI_ONLY, 'sunset', -40)],
      },
      { key: 'maariv-1', tefillah: 'maariv', label: 'ערבית', source: 'global', days_mask: 127 },
      {
        key: 'maariv-2',
        tefillah: 'maariv',
        label: 'ערבית מאוחרת',
        source: 'custom',
        rules: [fix('weekday', SUN_FRI, '21:00'), fix('shabbat', SHABBAT, '20:45'), fix('holiday', ALL_DAYS, '21:00')],
      },
    ],
  },
  {
    id: 'mishkan-yaakov',
    name: 'משכן יעקב',
    neighborhood: 'מרכז העיר',
    address: 'רחוב הרצל 27 (כתובת לדוגמה)',
    description:
      'בית כנסת אשכנזי ותיק בלב מרכז העיר, עם נוסח מסורתי, מניין קבוע בשעת פתיחת ההיכל ותפילות שבת באווירה שלווה. (נתוני הדגמה)',
    nusach: 'אשכנזי',
    phone: '03-555-0102',
    contact_name: 'גבאי הקהילה',
    latitude: 31.9281,
    longitude: 34.8662,
    cover_seed: 2,
    minyanim: [
      { key: 'shacharit-1', tefillah: 'shacharit', label: 'שחרית', source: 'global', days_mask: 127 },
      {
        key: 'shacharit-shabbat',
        tefillah: 'shacharit',
        label: 'שחרית שבת וחג',
        source: 'custom',
        rules: [fix('shabbat', SHABBAT, '08:45'), fix('holiday', ALL_DAYS, '08:30')],
      },
      { key: 'mincha-1', tefillah: 'mincha', label: 'מנחה', source: 'global', days_mask: 127 },
      {
        key: 'maariv-1',
        tefillah: 'maariv',
        label: 'ערבית',
        source: 'custom',
        rules: [fix('weekday', SUN_FRI, '20:00'), fix('shabbat', SHABBAT, '19:15'), fix('holiday', ALL_DAYS, '20:00')],
      },
    ],
  },
  {
    id: 'ohel-moshe',
    name: 'אהל משה',
    neighborhood: 'קריית אליהו',
    address: 'רחוב הגאולה 8 (כתובת לדוגמה)',
    description:
      'קהילה מזרחית עם נוסח פיוטי ומחמם לב, מניינים מוקדמים בבוקר ותפילת ערבית לפי צאת הכוכבים. במקום גם כולל ערב לשיעורי תורה. (נתוני הדגמה)',
    nusach: 'מזרחי',
    phone: '03-555-0103',
    contact_name: 'הרב והגבאים',
    latitude: 31.925,
    longitude: 34.8726,
    cover_seed: 3,
    minyanim: [
      {
        key: 'shacharit-1',
        tefillah: 'shacharit',
        label: 'מניין ראשון',
        source: 'custom',
        rules: [
          fix('weekday', [0, 1, 2, 3, 4], '06:00'),
          fix('weekday', FRI_ONLY, '06:15'),
          fix('shabbat', SHABBAT, '07:45'),
          fix('holiday', ALL_DAYS, '07:15'),
        ],
      },
      {
        key: 'shacharit-2',
        tefillah: 'shacharit',
        label: 'מניין שני',
        source: 'custom',
        rules: [hal('weekday', SUN_FRI, 'sunrise', 15), fix('shabbat', SHABBAT, '08:45'), hal('holiday', ALL_DAYS, 'sunrise', 30)],
      },
      {
        key: 'mincha-1',
        tefillah: 'mincha',
        label: 'מנחה',
        source: 'custom',
        rules: [
          fix('weekday', [0, 1, 2, 3, 4], '13:20'),
          hal('weekday', FRI_ONLY, 'sunset', -35),
          hal('shabbat', SHABBAT, 'sunset', -40),
          fix('holiday', ALL_DAYS, '13:30'),
        ],
      },
      {
        key: 'maariv-1',
        tefillah: 'maariv',
        label: 'ערבית',
        source: 'custom',
        rules: [hal('weekday', SUN_FRI, 'tzeit', 5), hal('shabbat', SHABBAT, 'tzeit', 10), hal('holiday', ALL_DAYS, 'tzeit', 5)],
      },
    ],
  },
  {
    id: 'shaarei-shalom',
    name: 'שערי שלום',
    neighborhood: 'שיכון המזרח',
    address: 'רחוב השלום 33 (כתובת לדוגמה)',
    description:
      'מהמניינים המרכזיים בשכונה, עם שיעור יומי, מניין ותיקין בכל בוקר ומניינים נוספים בשעות נוחות. קהילה ספרדית פתוחה ומחבקת. (נתוני הדגמה)',
    nusach: 'ספרדי',
    phone: '03-555-0104',
    contact_name: 'מזכירות הקהילה',
    latitude: 31.9342,
    longitude: 34.8701,
    cover_seed: 4,
    minyanim: [
      { key: 'shacharit-1', tefillah: 'shacharit', label: 'מניין ראשון', source: 'global', days_mask: 127 },
      {
        key: 'shacharit-vatikin',
        tefillah: 'shacharit',
        label: 'ותיקין',
        source: 'custom',
        rules: [
          hal('weekday', SUN_FRI, 'sunrise', 0),
          hal('shabbat', SHABBAT, 'sunrise', 5),
          hal('holiday', ALL_DAYS, 'sunrise', 5),
        ],
      },
      { key: 'mincha-1', tefillah: 'mincha', label: 'מנחה', source: 'global', days_mask: 127 },
      { key: 'maariv-1', tefillah: 'maariv', label: 'ערבית', source: 'global', days_mask: 127 },
      {
        key: 'maariv-2',
        tefillah: 'maariv',
        label: 'ערבית באיחור',
        source: 'custom',
        rules: [fix('weekday', SUN_FRI, '21:30'), fix('shabbat', SHABBAT, '21:00'), fix('holiday', ALL_DAYS, '21:30')],
      },
    ],
  },
  {
    id: 'maayan-hachaim',
    name: 'מעיין החיים',
    neighborhood: 'ג׳ואריש',
    address: 'רחוב המעיין 5 (כתובת לדוגמה)',
    description:
      'קהילה תימנית שורשית עם נוסח תימני-בלדי, זמירות שבת מסורתיות ולימוד קבוע. שחרית מתחילה עם עלות השחר. (נתוני הדגמה)',
    nusach: 'תימני',
    phone: '03-555-0105',
    contact_name: 'ועד הקהילה',
    latitude: 31.9214,
    longitude: 34.8632,
    cover_seed: 5,
    minyanim: [
      {
        key: 'shacharit-1',
        tefillah: 'shacharit',
        label: 'שחרית',
        source: 'custom',
        rules: [hal('weekday', SUN_FRI, 'alot_hashachar', 45), fix('shabbat', SHABBAT, '08:00'), fix('holiday', ALL_DAYS, '07:30')],
      },
      {
        key: 'mincha-1',
        tefillah: 'mincha',
        label: 'מנחה',
        source: 'custom',
        rules: [
          fix('weekday', [0, 1, 2, 3, 4], '13:45'),
          hal('weekday', FRI_ONLY, 'sunset', -30),
          hal('shabbat', SHABBAT, 'sunset', -35),
          fix('holiday', ALL_DAYS, '14:00'),
        ],
      },
      {
        key: 'maariv-1',
        tefillah: 'maariv',
        label: 'ערבית',
        source: 'custom',
        rules: [hal('weekday', SUN_FRI, 'tzeit', 0), hal('shabbat', SHABBAT, 'tzeit', 0), hal('holiday', ALL_DAYS, 'tzeit', 0)],
      },
    ],
  },
  {
    id: 'beit-midrash-ramot',
    name: 'בית המדרש ברמות',
    neighborhood: 'רמות השקמה',
    address: 'שדרות השקמה 41 (כתובת לדוגמה)',
    description:
      'בית מדרש קהילתי המשלב נוסחים, עם אווירה לימודית, בית קפה שכונתי אחרי שחרית ומניינים לפי ברירת המחדל של המועצה הדתית. (נתוני הדגמה)',
    nusach: 'משולב',
    phone: '03-555-0106',
    contact_name: 'צוות בית המדרש',
    latitude: 31.9363,
    longitude: 34.8621,
    cover_seed: 6,
    minyanim: [
      { key: 'shacharit-1', tefillah: 'shacharit', label: 'מניין ראשון', source: 'global', days_mask: 127 },
      { key: 'mincha-1', tefillah: 'mincha', label: 'מנחה', source: 'global', days_mask: 127 },
      { key: 'maariv-1', tefillah: 'maariv', label: 'ערבית', source: 'global', days_mask: 127 },
    ],
  },
  {
    id: 'kehilat-yedidya',
    name: 'קהילת ידידיה',
    neighborhood: 'נווה יער',
    address: 'רחוב האורן 19 (כתובת לדוגמה)',
    description:
      'קהילה אשכנזית צעירה עם מניין נוער בשבת, שיעורי עומק ופעילויות משפחות. תפילות מסודרות, welcoming ונגישות. (נתוני הדגמה)',
    nusach: 'אשכנזי',
    phone: '03-555-0107',
    contact_name: 'גבאי הקהילה',
    latitude: 31.9304,
    longitude: 34.8772,
    cover_seed: 7,
    minyanim: [
      {
        key: 'shacharit-1',
        tefillah: 'shacharit',
        label: 'שחרית',
        source: 'custom',
        rules: [
          fix('weekday', SUN_FRI, '06:45'),
          fix('shabbat', SHABBAT, '08:15'),
          fix('holiday', ALL_DAYS, '07:45'),
        ],
      },
      {
        key: 'shacharit-youth',
        tefillah: 'shacharit',
        label: 'מניין נוער',
        source: 'custom',
        rules: [fix('shabbat', SHABBAT, '09:15')],
      },
      {
        key: 'mincha-1',
        tefillah: 'mincha',
        label: 'מנחה',
        source: 'custom',
        rules: [
          fix('weekday', [0, 1, 2, 3, 4], '13:35'),
          hal('weekday', FRI_ONLY, 'sunset', -40),
          hal('shabbat', SHABBAT, 'sunset', -50),
          fix('holiday', ALL_DAYS, '13:35'),
        ],
      },
      { key: 'maariv-1', tefillah: 'maariv', label: 'ערבית', source: 'global', days_mask: 127 },
    ],
  },
  {
    id: 'orchot-chaim',
    name: 'אורחות חיים',
    neighborhood: 'מרכז העיר',
    address: 'רחוב הבריגדה 3 (כתובת לדוגמה)',
    description:
      'בית כנסת ספרדי באמצע העיר עם מניין ראשון מוקדם במיוחד, מניינים נוספים לאורך היום ותפילת ערבית בשעה נוחה. (נתוני הדגמה)',
    nusach: 'ספרדי',
    phone: '03-555-0108',
    contact_name: 'ועד בית הכנסת',
    latitude: 31.9272,
    longitude: 34.8689,
    cover_seed: 8,
    minyanim: [
      {
        key: 'shacharit-1',
        tefillah: 'shacharit',
        label: 'מניין ראשון',
        source: 'custom',
        rules: [fix('weekday', SUN_FRI, '05:50'), fix('shabbat', SHABBAT, '07:30'), fix('holiday', ALL_DAYS, '07:00')],
      },
      { key: 'shacharit-2', tefillah: 'shacharit', label: 'מניין שני', source: 'global', days_mask: 127 },
      {
        key: 'mincha-1',
        tefillah: 'mincha',
        label: 'מנחה',
        source: 'custom',
        rules: [
          hal('weekday', [0, 1, 2, 3, 4], 'sunset', -20),
          hal('weekday', FRI_ONLY, 'sunset', -25),
          hal('shabbat', SHABBAT, 'sunset', -45),
          fix('holiday', ALL_DAYS, '13:40'),
        ],
      },
      { key: 'maariv-1', tefillah: 'maariv', label: 'ערבית', source: 'global', days_mask: 127 },
      {
        key: 'maariv-2',
        tefillah: 'maariv',
        label: 'ערבית מאוחרת',
        source: 'custom',
        rules: [fix('weekday', SUN_FRI, '20:30'), fix('shabbat', SHABBAT, '20:00'), fix('holiday', ALL_DAYS, '20:30')],
      },
    ],
  },
];

// The live list of Ramla synagogues and the prayer times entered by the system administrator.
// Addresses, neighborhoods and nusach were not provided, so only verified data is stored.
const RAMLA_SHULS: SeedShul[] = [
  {
    id: 'yad-harama',
    name: 'יד הרמ״א',
    neighborhood: 'רמלה',
    address: 'רמלה',
    description: '',
    nusach: NUSACH_UNSPECIFIED,
    phone: '',
    contact_name: '',
    latitude: 31.929,
    longitude: 34.8665,
    cover_seed: 1,
    minyanim: [
      {
        key: 'shacharit-poalim',
        tefillah: 'shacharit',
        label: 'מנין פועלים',
        source: 'custom',
        days_mask: 63,
        rules: [hal('weekday', SUN_FRI, 'alot_hashachar', 0)],
      },
      {
        key: 'shacharit-neitz',
        tefillah: 'shacharit',
        label: 'מנין נץ',
        source: 'custom',
        days_mask: 63,
        rules: [hal('weekday', SUN_FRI, 'sunrise', 0)],
      },
      {
        key: 'mincha-1',
        tefillah: 'mincha',
        label: 'מנחה',
        source: 'custom',
        days_mask: 63,
        rules: [fix('weekday', SUN_FRI, '13:10')],
      },
    ],
  },
  {
    id: 'mordechai-hatzadik',
    name: 'מרדכי הצדיק',
    neighborhood: 'רמלה',
    address: 'רמלה',
    description: '',
    nusach: NUSACH_UNSPECIFIED,
    phone: '',
    contact_name: '',
    latitude: 31.929,
    longitude: 34.8665,
    cover_seed: 2,
    minyanim: [
      {
        key: 'shacharit-korbanot',
        tefillah: 'shacharit',
        label: 'קרבנות',
        source: 'custom',
        days_mask: 63,
        rules: [fix('weekday', SUN_FRI, '07:10')],
      },
    ],
  },
  {
    id: 'keter-reuven',
    name: 'כתר ראובן',
    neighborhood: 'רמלה',
    address: 'רמלה',
    description: '',
    nusach: NUSACH_UNSPECIFIED,
    phone: '',
    contact_name: '',
    latitude: 31.929,
    longitude: 34.8665,
    cover_seed: 3,
    minyanim: [
      {
        key: 'shacharit-neitz',
        tefillah: 'shacharit',
        label: 'מנין נץ',
        source: 'custom',
        days_mask: 63,
        rules: [hal('weekday', SUN_FRI, 'sunrise', 0)],
      },
      {
        key: 'shacharit-1',
        tefillah: 'shacharit',
        label: 'מנין 7:20',
        source: 'custom',
        days_mask: 63,
        rules: [fix('weekday', SUN_FRI, '07:20')],
      },
      {
        key: 'mincha-1',
        tefillah: 'mincha',
        label: 'מנחה',
        source: 'custom',
        days_mask: 63,
        rules: [fix('weekday', SUN_FRI, '12:15')],
      },
    ],
  },
  {
    id: 'or-yechezkel',
    name: 'אור יחזקאל',
    neighborhood: 'רמלה',
    address: 'רמלה',
    description: '',
    nusach: NUSACH_UNSPECIFIED,
    phone: '',
    contact_name: '',
    latitude: 31.929,
    longitude: 34.8665,
    cover_seed: 4,
    minyanim: [
      {
        key: 'shacharit-poalim',
        tefillah: 'shacharit',
        label: 'מנין פועלים',
        source: 'custom',
        days_mask: 63,
        rules: [hal('weekday', SUN_FRI, 'alot_hashachar', 0)],
      },
      {
        key: 'shacharit-korbanot',
        tefillah: 'shacharit',
        label: 'קרבנות',
        source: 'custom',
        days_mask: 63,
        rules: [fix('weekday', SUN_FRI, '08:00')],
      },
      {
        key: 'mincha-1',
        tefillah: 'mincha',
        label: 'מנחה',
        source: 'custom',
        days_mask: 63,
        rules: [fix('weekday', SUN_FRI, '13:00')],
      },
    ],
  },
  {
    id: 'kedoshei-hashoah',
    name: 'קדושי השואה',
    neighborhood: 'רמלה',
    address: 'רמלה',
    description: '',
    nusach: NUSACH_UNSPECIFIED,
    phone: '',
    contact_name: '',
    latitude: 31.929,
    longitude: 34.8665,
    cover_seed: 5,
    minyanim: [
      {
        key: 'shacharit-1',
        tefillah: 'shacharit',
        label: 'שחרית',
        source: 'custom',
        days_mask: 63,
        rules: [fix('weekday', SUN_FRI, '08:00')],
      },
    ],
  },
  {
    id: 'ohel-yitzchak',
    name: 'אוהל יצחק',
    neighborhood: 'רמלה',
    address: 'רמלה',
    description: '',
    nusach: NUSACH_UNSPECIFIED,
    phone: '',
    contact_name: '',
    latitude: 31.929,
    longitude: 34.8665,
    cover_seed: 6,
    minyanim: [
      {
        key: 'shacharit-neitz',
        tefillah: 'shacharit',
        label: 'מנין נץ',
        source: 'custom',
        days_mask: 63,
        rules: [hal('weekday', SUN_FRI, 'sunrise', 0)],
      },
    ],
  },
  {
    id: 'eshel-avraham',
    name: 'אשל אברהם',
    neighborhood: 'רמלה',
    address: 'רמלה',
    description: '',
    nusach: NUSACH_UNSPECIFIED,
    phone: '',
    contact_name: '',
    latitude: 31.929,
    longitude: 34.8665,
    cover_seed: 7,
    minyanim: [
      {
        key: 'mincha-1',
        tefillah: 'mincha',
        label: 'מנחה',
        source: 'custom',
        days_mask: 63,
        rules: [fix('weekday', SUN_FRI, '13:20')],
      },
    ],
  },
  {
    id: 'mishkan-reuven',
    name: 'משכן ראובן',
    neighborhood: 'רמלה',
    address: 'רמלה',
    description: '',
    nusach: NUSACH_UNSPECIFIED,
    phone: '',
    contact_name: '',
    latitude: 31.929,
    longitude: 34.8665,
    cover_seed: 8,
    minyanim: [
      {
        key: 'mincha-1',
        tefillah: 'mincha',
        label: 'מנחה',
        source: 'custom',
        days_mask: 63,
        rules: [fix('weekday', SUN_FRI, '13:10')],
      },
    ],
  },
];

interface SeedOverride {
  id: string;
  shul_id: string;
  target_key: string | null;
  kind: OverrideKind;
  start_offset: number;
  end_offset: number;
  tefillah: Tefillah | null;
  label: string | null;
  kind_time: 'fixed' | 'halachic';
  fixed_time?: string;
  anchor?: Anchor;
  offset_min?: number;
  note: string;
}

const OVERRIDES: SeedOverride[] = [
  {
    id: 'ov-demo-1',
    shul_id: 'or-halevana',
    target_key: 'maariv-1',
    kind: 'change',
    start_offset: 0,
    end_offset: 0,
    tefillah: null,
    label: null,
    kind_time: 'fixed',
    fixed_time: '20:15',
    note: 'היום בלבד — ערבית בשעה 20:15 בגלל אירוע קהילתי',
  },
  {
    id: 'ov-demo-2',
    shul_id: 'mishkan-yaakov',
    target_key: 'mincha-1',
    kind: 'cancel',
    start_offset: 2,
    end_offset: 3,
    tefillah: null,
    label: null,
    kind_time: 'fixed',
    fixed_time: '13:30',
    note: 'המניין יופסק ליומיים עקב שיפוץ באולם',
  },
  {
    id: 'ov-demo-3',
    shul_id: 'ohel-moshe',
    target_key: null,
    kind: 'add',
    start_offset: 1,
    end_offset: 1,
    tefillah: 'shacharit',
    label: 'מניין שמחה',
    kind_time: 'fixed',
    fixed_time: '09:00',
    note: 'מניין מיוחד לכבוד שמחה משפחתית (הדגמה)',
  },
  {
    id: 'ov-demo-4',
    shul_id: 'shaarei-shalom',
    target_key: 'maariv-1',
    kind: 'change',
    start_offset: 4,
    end_offset: 4,
    tefillah: null,
    label: null,
    kind_time: 'halachic',
    anchor: 'tzeit',
    offset_min: 15,
    note: 'ערבית ביום זה תתקיים 15 דקות לאחר צאת הכוכבים',
  },
];

interface SeedAnnouncement {
  id: string;
  title: string;
  body_html: string;
  excerpt: string;
  scope: 'city' | 'shul';
  shul_id: string | null;
  type: AnnouncementType;
  status: 'pending' | 'published' | 'rejected';
  rejection_reason?: string;
  pinned: boolean;
  publish_offset_hours: number;
  expires_offset_hours: number | null;
  author_id: string | null;
  author_name: string;
  author_role: Role | null;
  approved_by: string | null;
}

const ANNOUNCEMENTS: SeedAnnouncement[] = [
  {
    id: 'ann-demo-1',
    title: 'לוח התפילות העירוני של רמלה עלה לאוויר',
    body_html:
      '<h2 style="color:#183449;font-size:28px;text-align:center;">מקום אחד לכל התפילות של העיר</h2>' +
      '<p style="font-size:18px;text-align:center;">מעכשיו אפשר למצוא <strong>מניין קרוב</strong>, <span style="color:#a9782f;">זמן מדויק</span> ומידע אמין מכל בתי הכנסת — בכל שעה של היום.</p>' +
      '<p>האתר מרכז את זמני שחרית, מנחה וערבית, מניינים מרובים, זמני שבת וחגים, והודעות ועדכניות מבתי הכנסת. הכול נגיש ללא הרשמה, גם מהנייד.</p>' +
      '<ul><li>חיפוש בתי כנסת לפי שם, שכונה ונוסח תפילה.</li><li>תפילות קרובות לפי המיקום שלכם או לפי שכונה.</li><li>עוזר חכם שעונה על שאלות בשפה חופשית, בהתבסס על הנתונים האמיתיים של האתר.</li></ul>' +
      '<p style="background-color:#f4ecdd;padding:12px 16px;border-radius:10px;"><strong>חשוב לדעת:</strong> בשלב זה בתי הכנסת, הכתובות והזמנים המוצגים הם <u>נתוני הדגמה בלבד</u>.</p>',
    excerpt: 'מעכשיו אפשר למצוא מניין קרוב, זמן מדויק ומידע אמין מכל בתי הכנסת של העיר — במקום אחד.',
    scope: 'city',
    shul_id: null,
    type: 'general',
    status: 'published',
    pinned: true,
    publish_offset_hours: -48,
    expires_offset_hours: null,
    author_id: null,
    author_name: 'מערכת לוח רמלה',
    author_role: 'super_admin',
    approved_by: 'seed',
  },
  {
    id: 'ann-demo-2',
    title: 'שיעורי תורה לקראת החורף — פתוח לכולם',
    body_html:
      '<h3 style="color:#183449;">לומדים יחד, מתחזקים יחד</h3>' +
      '<p>לקראת ימי החורף נפתחים שיעורי תורה במספר שכונות. השיעורים פתוחים לנשים ולגברים, ללא תשלום וללא צורך בהרשמה.</p>' +
      '<p><strong>ימים ושעות (נתוני הדגמה):</strong></p>' +
      '<ul><li>יום שני אחרי ערבית — פרשת השבוע, בבית המדרש ברמות.</li><li>יום רביעי בשעה 20:30 — מחשבה יהודית, באור הלבנה.</li><li>שבת אחרי תפילת מוסף — שיחה לנוער, בקהילת ידידיה.</li></ul>' +
      '<p>לפרטים נוספים ניתן לפנות לוועד הקהילה הקרוב לביתכם.</p>',
    excerpt: 'שיעורי תורה פתוחים במספר שכונות — פרשת השבוע, מחשבה יהודית ושיחה לנוער. ללא תשלום וללא הרשמה.',
    scope: 'city',
    shul_id: null,
    type: 'event',
    status: 'published',
    pinned: false,
    publish_offset_hours: -20,
    expires_offset_hours: 24 * 14,
    author_id: null,
    author_name: 'מערכת לוח רמלה',
    author_role: 'super_admin',
    approved_by: 'seed',
  },
  {
    id: 'ann-demo-3',
    title: 'הערב: ערבית באור הלבנה בשעה 20:15',
    body_html:
      '<p style="font-size:18px;">לרגל <strong>אירוע קהילתי</strong> שיתקיים הערב, תפילת ערבית בקהילת אור הלבנה תתקיים <span style="color:#a9782f;font-weight:700;">בשעה 20:15</span> במקום בשעה הרגילה.</p>' +
      '<p>השינוי חל <u>רק על הערב</u>. ממחר תחזור התפילה ללוח הקבוע לפי צאת הכוכבים.</p>',
    excerpt: 'לרגל אירוע קהילתי, תפילת ערבית באור הלבנה תתקיים הערב בשעה 20:15 בלבד.',
    scope: 'shul',
    shul_id: 'or-halevana',
    type: 'prayer_change',
    status: 'published',
    pinned: true,
    publish_offset_hours: -4,
    expires_offset_hours: 30,
    author_id: 'demo-regional-gabai',
    author_name: 'גבאי אזורי — נווה דוד (הדגמה)',
    author_role: 'gabai_regional',
    approved_by: 'seed',
  },
  {
    id: 'ann-demo-4',
    title: 'שמחות במשפחת כהן — מניין מיוחד מחר',
    body_html:
      '<p style="font-size:18px;text-align:center;"><strong>מזל טוב!</strong></p>' +
      '<p>מחר יתקיים באהל משה מניין שמחה מיוחד בשעה <strong>09:00</strong> לכבוד בר המצווה של בנם של משפחת כהן (שם ופרטים לדוגמה).</p>' +
      '<p>הציבור מוזמן להשתתף בשמחה. המניין הרגיל יתקיים כסדרו.</p>',
    excerpt: 'מחר בשעה 09:00 — מניין שמחה לכבוד בר המצווה במשפחת כהן. הציבור מוזמן.',
    scope: 'shul',
    shul_id: 'ohel-moshe',
    type: 'event',
    status: 'published',
    pinned: false,
    publish_offset_hours: -8,
    expires_offset_hours: 48,
    author_id: 'demo-regional-gabai',
    author_name: 'גבאי אזורי — נווה דוד (הדגמה)',
    author_role: 'gabai_regional',
    approved_by: 'seed',
  },
  {
    id: 'ann-demo-5',
    title: 'מניין הנוער בשבת — ממשיכים כל החורף',
    body_html:
      '<h3 style="color:#183449;">נוער, מתפללים יחד</h3>' +
      '<p>מניין הנוער בקהילת ידידיה ממשיך לאורך החורף, בכל שבת בשעה <strong>09:15</strong>. התפילה מותאמת לבני נוער ומלווה בהסברים קצרים.</p>' +
      '<p>לאחר התפילה מתקיימת סעודת קידוש לבני הנוער. כולם מוזמנים!</p>',
    excerpt: 'מניין הנוער בקהילת ידידיה ממשיך כל החורף, בכל שבת בשעה 09:15, עם קידוש לאחר התפילה.',
    scope: 'shul',
    shul_id: 'kehilat-yedidya',
    type: 'general',
    status: 'published',
    pinned: false,
    publish_offset_hours: -30,
    expires_offset_hours: 24 * 21,
    author_id: 'demo-manager',
    author_name: 'גבאי מנהל (הדגמה)',
    author_role: 'gabai_manager',
    approved_by: 'seed',
  },
  {
    id: 'ann-demo-6',
    title: 'עדכון זמני מנחה בחורף',
    body_html:
      '<p>לקראת ימי החורף הקצרים, מוצע לעדכן את שעת תפילת מנחה בימי חול מ־<strong>13:30</strong> ל־<strong>13:15</strong>, כדי להספיק קודם שקיעת החמה.</p>' +
      '<p>השינוי ייכנס לתוקף לאחר אישור מנהל המערכת.</p>',
    excerpt: 'הצעה לעדכון שעת תפילת מנחה בימי חול מ־13:30 ל־13:15 לקראת ימי החורף.',
    scope: 'shul',
    shul_id: 'or-halevana',
    type: 'prayer_change',
    status: 'pending',
    pinned: false,
    publish_offset_hours: -1,
    expires_offset_hours: 24 * 10,
    author_id: 'demo-regional-gabai',
    author_name: 'גבאי אזורי — נווה דוד (הדגמה)',
    author_role: 'gabai_regional',
    approved_by: null,
  },
  {
    id: 'ann-demo-7',
    title: 'שיעור בין מנחה לערבית בשערי שלום',
    body_html:
      '<p>אנו שמחים לבשר על פתיחת שיעור קצר ב<em>הלכות תפילה</em> בין מנחה לערבית, מדי יום שלישי.</p>' +
      '<p>השיעור יועבר על ידי אחד מחברי הקהילה, באורך כ־15 דקות. ההשתתפות פתוחה לכולם.</p>',
    excerpt: 'שיעור קצר בהלכות תפילה בין מנחה לערבית, מדי יום שלישי בשערי שלום.',
    scope: 'shul',
    shul_id: 'shaarei-shalom',
    type: 'event',
    status: 'pending',
    pinned: false,
    publish_offset_hours: -2,
    expires_offset_hours: 24 * 7,
    author_id: 'demo-regional-gabai',
    author_name: 'גבאי אזורי — נווה דוד (הדגמה)',
    author_role: 'gabai_regional',
    approved_by: null,
  },
  {
    id: 'ann-demo-8',
    title: 'עדכון כללי לבית הכנסת',
    body_html: '<p>הודעה זו נדחתה לצורך תיקון. יש לצרף את הזמנים המדויקים ואת תאריך סיום השיפוץ.</p>',
    excerpt: 'הודעה שנדחתה לצורך תיקון — יש לצרף זמנים מדויקים ותאריך סיום.',
    scope: 'shul',
    shul_id: 'mishkan-yaakov',
    type: 'general',
    status: 'rejected',
    rejection_reason: 'יש לצרף את הזמנים המדויקים ולציין את תאריך הסיום.',
    pinned: false,
    publish_offset_hours: -12,
    expires_offset_hours: null,
    author_id: 'demo-manager',
    author_name: 'גבאי מנהל (הדגמה)',
    author_role: 'gabai_manager',
    approved_by: null,
  },
];

function buildShulSeedStatements(db: D1Database, shuls: SeedShul[], iso: string): D1PreparedStatement[] {
  const statements: D1PreparedStatement[] = [];
  shuls.forEach((shul, shulIndex) => {
    statements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO shuls
           (id, name, neighborhood, address, description, nusach, phone, contact_name, image_key, image_alt, latitude, longitude, cover_seed, sort_order, active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, '', ?, ?, ?, ?, 1, ?, ?)`,
        )
        .bind(
          shul.id,
          shul.name,
          shul.neighborhood,
          shul.address,
          shul.description,
          shul.nusach,
          shul.phone,
          shul.contact_name,
          shul.latitude,
          shul.longitude,
          shul.cover_seed,
          shulIndex + 1,
          iso,
          iso,
        ),
    );
    shul.minyanim.forEach((minyan, minyanIndex) => {
      const minyanId = `${shul.id}-${minyan.key}`;
      statements.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO minyanim (id, shul_id, tefillah, label, sort_order, active, time_source, days_mask, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
          )
          .bind(minyanId, shul.id, minyan.tefillah, minyan.label, minyanIndex + 1, minyan.source, minyan.days_mask ?? 127, iso, iso),
      );
      (minyan.rules ?? []).forEach((rule, ruleIndex) => {
        statements.push(
          db
            .prepare(
              `INSERT OR IGNORE INTO minyan_rules (id, minyan_id, day_type, weekdays, kind, fixed_time, anchor, offset_min, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(
              `${minyanId}-r${ruleIndex + 1}`,
              minyanId,
              rule.day_type,
              JSON.stringify(rule.weekdays),
              rule.kind,
              rule.kind === 'fixed' ? rule.fixed_time ?? null : null,
              rule.kind === 'halachic' ? rule.anchor ?? null : null,
              rule.offset_min ?? 0,
              iso,
              iso,
            ),
        );
      });
    });
  });
  return statements;
}

async function runStatementChunks(db: D1Database, statements: D1PreparedStatement[]): Promise<void> {
  for (let i = 0; i < statements.length; i += 40) {
    await db.batch(statements.slice(i, i + 40));
  }
}

function buildDefaultSettingsStatements(db: D1Database, iso: string): D1PreparedStatement[] {
  return Object.entries(DEFAULT_SETTINGS).map(([key, value]) =>
    db.prepare('INSERT OR IGNORE INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, NULL)').bind(key, JSON.stringify(value), iso),
  );
}

export async function seedInitialData(db: D1Database): Promise<void> {
  const iso = new Date().toISOString();
  const statements = buildShulSeedStatements(db, RAMLA_SHULS, iso);
  statements.push(...buildDefaultSettingsStatements(db, iso));
  statements.push(
    db
      .prepare(
        `INSERT OR IGNORE INTO audit_log (id, user_id, user_name, action, entity_type, entity_id, summary, details, created_at)
         VALUES ('audit-real-shuls', NULL, 'מערכת', 'seed', 'system', NULL, 'נטען מאגר בתי הכנסת וזמני התפילות של רמלה', NULL, ?)`,
      )
      .bind(iso),
  );
  await runStatementChunks(db, statements);
}

// v2 -> v3: remove the fictional demo dataset and load the real Ramla list.
// User accounts (including the super admin), settings and non-demo content are preserved.
async function migrateLegacyDemoToRamlaData(db: D1Database): Promise<void> {
  const iso = new Date().toISOString();
  const demoShulIds = SHULS.map((s) => s.id);
  const demoUserIds = ['demo-manager', 'demo-regional-gabai'];
  const demoAnnouncementIds = ANNOUNCEMENTS.map((a) => a.id);
  const demoOverrideIds = OVERRIDES.map((o) => o.id);
  const placeholders = (count: number) => Array.from({ length: count }, () => '?').join(',');
  const statements: D1PreparedStatement[] = [];

  statements.push(
    db
      .prepare(`DELETE FROM announcements WHERE id IN (${placeholders(demoAnnouncementIds.length)}) OR shul_id IN (${placeholders(demoShulIds.length)})`)
      .bind(...demoAnnouncementIds, ...demoShulIds),
  );
  statements.push(
    db
      .prepare(`DELETE FROM schedule_overrides WHERE id IN (${placeholders(demoOverrideIds.length)}) OR shul_id IN (${placeholders(demoShulIds.length)})`)
      .bind(...demoOverrideIds, ...demoShulIds),
  );
  statements.push(
    db
      .prepare(`DELETE FROM minyan_rules WHERE minyan_id IN (SELECT id FROM minyanim WHERE shul_id IN (${placeholders(demoShulIds.length)}))`)
      .bind(...demoShulIds),
  );
  statements.push(
    db.prepare(`DELETE FROM minyanim WHERE shul_id IN (${placeholders(demoShulIds.length)})`).bind(...demoShulIds),
  );
  statements.push(
    db
      .prepare(`DELETE FROM shul_assignments WHERE shul_id IN (${placeholders(demoShulIds.length)}) OR user_id IN (${placeholders(demoUserIds.length)})`)
      .bind(...demoShulIds, ...demoUserIds),
  );
  statements.push(db.prepare(`DELETE FROM shuls WHERE id IN (${placeholders(demoShulIds.length)})`).bind(...demoShulIds));
  statements.push(db.prepare(`DELETE FROM invites WHERE user_id IN (${placeholders(demoUserIds.length)})`).bind(...demoUserIds));
  statements.push(db.prepare(`DELETE FROM sessions WHERE user_id IN (${placeholders(demoUserIds.length)})`).bind(...demoUserIds));
  statements.push(db.prepare(`DELETE FROM users WHERE id IN (${placeholders(demoUserIds.length)})`).bind(...demoUserIds));
  statements.push(db.prepare("DELETE FROM audit_log WHERE id = 'audit-seed'"));

  statements.push(...buildShulSeedStatements(db, RAMLA_SHULS, iso));
  statements.push(...buildDefaultSettingsStatements(db, iso));
  statements.push(
    db
      .prepare(
        `INSERT OR IGNORE INTO audit_log (id, user_id, user_name, action, entity_type, entity_id, summary, details, created_at)
         VALUES ('audit-real-shuls', NULL, 'מערכת', 'seed', 'system', NULL, 'מאגר הנתונים עודכן: הוסרו נתוני ההדגמה ונטענה רשימת בתי הכנסת של רמלה', NULL, ?)`,
      )
      .bind(iso),
  );
  await runStatementChunks(db, statements);
}

export async function seedDemo(db: D1Database): Promise<void> {
  const now = Date.now();
  const iso = new Date(now).toISOString();
  const today = getIsraelDateString(now);
  const statements: D1PreparedStatement[] = [];

  for (const shul of SHULS) {
    statements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO shuls
           (id, name, neighborhood, address, description, nusach, phone, contact_name, image_key, image_alt, latitude, longitude, cover_seed, sort_order, active, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, '', ?, ?, ?, ?, 1, ?, ?)`,
        )
        .bind(
          shul.id,
          shul.name,
          shul.neighborhood,
          shul.address,
          shul.description,
          shul.nusach,
          shul.phone,
          shul.contact_name,
          shul.latitude,
          shul.longitude,
          shul.cover_seed,
          SHULS.indexOf(shul) + 1,
          iso,
          iso,
        ),
    );
    shul.minyanim.forEach((minyan, mIndex) => {
      const minyanId = `${shul.id}-${minyan.key}`;
      statements.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO minyanim (id, shul_id, tefillah, label, sort_order, active, time_source, days_mask, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
          )
          .bind(minyanId, shul.id, minyan.tefillah, minyan.label, mIndex + 1, minyan.source, minyan.days_mask ?? 127, iso, iso),
      );
      (minyan.rules ?? []).forEach((rule, rIndex) => {
        statements.push(
          db
            .prepare(
              `INSERT OR IGNORE INTO minyan_rules (id, minyan_id, day_type, weekdays, kind, fixed_time, anchor, offset_min, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            )
            .bind(
              `${minyanId}-r${rIndex + 1}`,
              minyanId,
              rule.day_type,
              JSON.stringify(rule.weekdays),
              rule.kind,
              rule.kind === 'fixed' ? rule.fixed_time ?? null : null,
              rule.kind === 'halachic' ? rule.anchor ?? null : null,
              rule.offset_min ?? 0,
              iso,
              iso,
            ),
        );
      });
    });
  }

  // Demo gabai users (not linked to any login; the super admin can invite them or create real users).
  const demoUsers: Array<{ id: string; name: string; email: string; role: Role }> = [
    { id: 'demo-manager', name: 'גבאי מנהל (הדגמה)', email: 'gabai.manager@demo.invalid', role: 'gabai_manager' },
    { id: 'demo-regional-gabai', name: 'גבאי אזורי — נווה דוד (הדגמה)', email: 'gabai.neve-david@demo.invalid', role: 'gabai_regional' },
  ];
  const createdEarlier = new Date(now - 30 * 86400000).toISOString();
  for (const user of demoUsers) {
    statements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO users (id, auth_sub, email, name, role, active, created_at, updated_at, last_login_at)
           VALUES (?, NULL, ?, ?, ?, 1, ?, ?, NULL)`,
        )
        .bind(user.id, user.email, user.name, user.role, createdEarlier, createdEarlier),
    );
  }
  for (const shulId of ['or-halevana', 'shaarei-shalom']) {
    statements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO shul_assignments (user_id, shul_id, can_edit_details, can_edit_times, can_manage_announcements)
           VALUES ('demo-regional-gabai', ?, 1, 1, 1)`,
        )
        .bind(shulId),
    );
  }

  for (const ov of OVERRIDES) {
    const targetId = ov.target_key ? `${ov.shul_id}-${ov.target_key}` : null;
    statements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO schedule_overrides
           (id, shul_id, target_minyan_id, kind, start_date, end_date, tefillah, label, time_kind, fixed_time, anchor, offset_min, note, created_by, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'demo-regional-gabai', ?, ?)`,
        )
        .bind(
          ov.id,
          ov.shul_id,
          targetId,
          ov.kind,
          addDaysYMD(today, ov.start_offset),
          addDaysYMD(today, ov.end_offset),
          ov.tefillah,
          ov.label,
          ov.kind_time,
          ov.kind_time === 'fixed' ? ov.fixed_time ?? null : null,
          ov.kind_time === 'halachic' ? ov.anchor ?? null : null,
          ov.offset_min ?? 0,
          ov.note,
          iso,
          iso,
        ),
    );
  }

  for (const ann of ANNOUNCEMENTS) {
    const publishAt = new Date(now + ann.publish_offset_hours * 3600000).toISOString();
    const expiresAt = ann.expires_offset_hours === null ? null : new Date(now + ann.expires_offset_hours * 3600000).toISOString();
    statements.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO announcements
           (id, title, body_html, excerpt, scope, shul_id, type, status, rejection_reason, pinned, publish_at, expires_at, author_id, author_name, author_role, approved_by, approved_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          ann.id,
          ann.title,
          ann.body_html,
          ann.excerpt,
          ann.scope,
          ann.shul_id,
          ann.type,
          ann.status,
          ann.rejection_reason ?? null,
          ann.pinned ? 1 : 0,
          publishAt,
          expiresAt,
          ann.author_id,
          ann.author_name,
          ann.author_role,
          ann.approved_by,
          ann.approved_by ? iso : null,
          iso,
          iso,
        ),
    );
  }

  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    statements.push(
      db
        .prepare('INSERT OR IGNORE INTO settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, NULL)')
        .bind(key, JSON.stringify(value), iso),
    );
  }

  statements.push(
    db
      .prepare(
        `INSERT OR IGNORE INTO audit_log (id, user_id, user_name, action, entity_type, entity_id, summary, details, created_at)
         VALUES (?, NULL, 'מערכת', 'seed', 'system', NULL, 'נטענו נתוני ההדגמה של לוח התפילות ברמלה', NULL, ?)`,
      )
      .bind('audit-seed', iso),
  );

  for (let i = 0; i < statements.length; i += 40) {
    await db.batch(statements.slice(i, i + 40));
  }
}

export async function ensureDatabase(
  db: D1Database,
  seed: (db: D1Database) => Promise<void> = seedInitialData,
): Promise<void> {
  let currentVersion: string | null = null;
  try {
    const row = await db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").first<{ value: string }>();
    currentVersion = row?.value ?? null;
  } catch {
    // meta table does not exist yet
  }
  if (currentVersion === SCHEMA_VERSION) return;

  // v1 -> v2: password login columns must be added before the schema batch creates the username index.
  if (currentVersion === '1') {
    for (const sql of ['ALTER TABLE users ADD COLUMN username TEXT', 'ALTER TABLE users ADD COLUMN password_hash TEXT']) {
      try {
        await db.prepare(sql).run();
      } catch {
        // column already exists (e.g. concurrent migration)
      }
    }
  }

  // D1's exec() splits on newlines, so multi-line statements must be prepared one by one.
  const statements = SCHEMA_SQL.split(';')
    .map((s) => s.trim())
    .filter(Boolean);
  await db.batch(statements.map((sql) => db.prepare(sql)));
  if (currentVersion === '1' || currentVersion === '2') {
    await migrateLegacyDemoToRamlaData(db);
  } else if (!currentVersion) {
    await seed(db);
  }
  await db
    .prepare("INSERT INTO meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .bind(SCHEMA_VERSION)
    .run();
}

export function newRequestId(): string {
  return randomId();
}
