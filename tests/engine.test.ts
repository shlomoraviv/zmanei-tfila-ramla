import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/worker/settings';
import { resolveDayRaw, resolveSpecMs, type BundleMinyan, type ShulBundle } from '../src/worker/schedule';
import type { AppSettings, MinyanRow, OverrideRow, ShulRow } from '../src/shared/types';
import { formatIsraelTime, getHebcalDayInfo, resolveAnchorMs } from '../src/worker/zmanim';

function cloneSettings(): AppSettings {
  return JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as AppSettings;
}

const shul: ShulRow = {
  id: 'test-shul',
  name: 'בית כנסת בדיקה',
  neighborhood: 'מרכז העיר',
  address: 'רחוב הבדיקה 1',
  description: '',
  nusach: 'ספרדי',
  phone: '',
  contact_name: '',
  image_key: null,
  image_alt: '',
  latitude: 31.929,
  longitude: 34.8665,
  cover_seed: 1,
  sort_order: 1,
  active: 1,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
};

function minyan(id: string, tefillah: MinyanRow['tefillah'], source: MinyanRow['time_source'], rules: BundleMinyan['rules'] = [], days_mask = 127): BundleMinyan {
  return {
    id,
    shul_id: shul.id,
    tefillah,
    label: id,
    sort_order: 1,
    active: 1,
    time_source: source,
    days_mask,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    rules,
  };
}

function rule(id: string, day_type: BundleMinyan['rules'][number]['day_type'], weekdays: number[], kind: 'fixed' | 'halachic', value: string | number, offset = 0): BundleMinyan['rules'][number] {
  return {
    id,
    day_type,
    weekdays,
    kind,
    fixed_time: kind === 'fixed' ? String(value) : null,
    anchor: kind === 'halachic' ? (value as BundleMinyan['rules'][number]['anchor']) : null,
    offset_min: offset,
    updated_at: '2026-01-01T00:00:00.000Z',
  };
}

function override(partial: Partial<OverrideRow> & Pick<OverrideRow, 'id' | 'kind'>): OverrideRow {
  return {
    shul_id: shul.id,
    target_minyan_id: null,
    start_date: '2026-06-21',
    end_date: '2026-06-21',
    tefillah: null,
    label: null,
    time_kind: 'fixed',
    fixed_time: '00:00',
    anchor: null,
    offset_min: 0,
    note: '',
    created_by: 'tester',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    ...partial,
  };
}

function bundle(minyanim: BundleMinyan[], overrides: OverrideRow[] = []): ShulBundle {
  return { shul, minyanim, overrides };
}

describe('מנוע זמני התפילות', () => {
  it('מניין כללי יורש את ברירת המחדל, ומניין פרטני אינו מושפע משינוי גלובלי', () => {
    const settings = cloneSettings();
    settings.prayer_defaults.maariv.weekday = { kind: 'halachic', fixed_time: null, anchor: 'tzeit', offset_min: 0 };
    const customRule = rule('r1', 'weekday', [0, 1, 2, 3, 4, 5], 'fixed', '20:00');
    const b = bundle([
      minyan('global-maariv', 'maariv', 'global', [], 127),
      minyan('custom-maariv', 'maariv', 'custom', [customRule]),
    ]);

    // 21 June 2026 is a Sunday in Israel summer time; tzeit 8.5° is 20:31.
    let raws = resolveDayRaw(b, '2026-06-21', settings);
    expect(raws.map((r) => [r.identity, formatIsraelTime(r.ms), r.time_source])).toEqual([
      ['custom-maariv', '20:00', 'custom'],
      ['global-maariv', '20:31', 'global'],
    ]);

    // Changing the global weekday maariv default moves only the inheriting minyan.
    settings.prayer_defaults.maariv.weekday = { kind: 'fixed', fixed_time: '21:17', anchor: null, offset_min: 0 };
    raws = resolveDayRaw(b, '2026-06-21', settings);
    expect(raws.find((r) => r.identity === 'global-maariv')?.ms).toBe(resolveSpecMs(settings.prayer_defaults.maariv.weekday, '2026-06-21', settings.halachic));
    expect(formatIsraelTime(raws.find((r) => r.identity === 'global-maariv')!.ms)).toBe('21:17');
    expect(formatIsraelTime(raws.find((r) => r.identity === 'custom-maariv')!.ms)).toBe('20:00');
    // The custom rule stored on the minyan was not modified.
    expect(b.minyanim[1].rules[0].fixed_time).toBe('20:00');
  });

  it('מניין כללי עם days_mask מופעל רק בימים שהוגדרו ובוחר ברירת מחדל לפי סוג היום', () => {
    const settings = cloneSettings();
    const b = bundle([minyan('shabbat-only', 'shacharit', 'global', [], 64)]);
    expect(resolveDayRaw(b, '2026-06-21', settings)).toHaveLength(0); // Sunday
    const sat = resolveDayRaw(b, '2026-06-27', settings); // Saturday, ordinary
    expect(sat).toHaveLength(1);
    expect(formatIsraelTime(sat[0].ms)).toBe('08:00'); // global shabbat default
    settings.prayer_defaults.shacharit.shabbat = { kind: 'halachic', fixed_time: null, anchor: 'sunrise', offset_min: 20 };
    const sat2 = resolveDayRaw(b, '2026-06-27', settings);
    const expected = resolveAnchorMs('sunrise', '2026-06-27', settings.halachic) + 20 * 60000;
    expect(sat2[0].ms).toBe(expected);
  });

  it('מגדיר שעות שונות לפי ימי השבוע, וכלל צר יותר גובר על כלל רחב', () => {
    const settings = cloneSettings();
    const b = bundle([
      minyan('shacharit', 'shacharit', 'custom', [
        rule('r1', 'weekday', [0, 1, 2, 3, 4, 5], 'fixed', '06:30'),
        rule('r2', 'weekday', [5], 'fixed', '07:10'),
        rule('r3', 'shabbat', [6], 'fixed', '08:00'),
        rule('r4', 'holiday', [0, 1, 2, 3, 4, 5, 6], 'fixed', '09:00'),
      ]),
    ]);
    expect(formatIsraelTime(resolveDayRaw(b, '2026-06-21', settings)[0].ms)).toBe('06:30'); // Sunday
    expect(formatIsraelTime(resolveDayRaw(b, '2026-06-26', settings)[0].ms)).toBe('07:10'); // Friday
    expect(formatIsraelTime(resolveDayRaw(b, '2026-06-27', settings)[0].ms)).toBe('08:00'); // ordinary Saturday
  });

  it('מחשב זמן הלכתי בתוספת או בהפחתת דקות, כולל שעון קיץ וחורף', () => {
    const settings = cloneSettings();
    const b = bundle([
      minyan('vatikin', 'shacharit', 'custom', [rule('r1', 'weekday', [0, 1, 2, 3, 4, 5], 'halachic', 'sunrise', 15)]),
      minyan('mincha', 'mincha', 'custom', [rule('r2', 'weekday', [0, 1, 2, 3, 4, 5], 'halachic', 'sunset', -40)]),
      minyan('fixed', 'maariv', 'custom', [rule('r3', 'weekday', [0, 1, 2, 3, 4, 5], 'fixed', '12:00')]),
    ]);
    const summer = resolveDayRaw(b, '2026-06-21', settings);
    const winter = resolveDayRaw(b, '2026-12-29', settings);
    const expectedSummer = resolveAnchorMs('sunrise', '2026-06-21', settings.halachic) + 15 * 60000;
    const expectedWinterMincha = resolveAnchorMs('sunset', '2026-12-29', settings.halachic) - 40 * 60000;
    expect(summer.find((r) => r.identity === 'vatikin')!.ms).toBe(expectedSummer);
    expect(winter.find((r) => r.identity === 'mincha')!.ms).toBe(expectedWinterMincha);
    // Fixed wall-clock times keep the same local label across DST changes.
    expect(formatIsraelTime(summer.find((r) => r.identity === 'fixed')!.ms)).toBe('12:00');
    expect(formatIsraelTime(winter.find((r) => r.identity === 'fixed')!.ms)).toBe('12:00');
    // 12:00 in Israel is 09:00 UTC in summer and 10:00 UTC in winter.
    expect(new Date(summer.find((r) => r.identity === 'fixed')!.ms).getUTCHours()).toBe(9);
    expect(new Date(winter.find((r) => r.identity === 'fixed')!.ms).getUTCHours()).toBe(10);
  });

  it('מזהה חגים, שבת ופרשת השבוע, ומפעיל כלל חג לפני כלל שבת עם נפילה לאחור', () => {
    const settings = cloneSettings();
    const holidayInfo = getHebcalDayInfo('2026-09-26'); // Saturday, Sukkot I
    expect(holidayInfo.day_type).toBe('holiday');
    expect(holidayInfo.holiday_name).toContain('סוכות');
    const ordinarySaturday = getHebcalDayInfo('2026-12-26');
    expect(ordinarySaturday.day_type).toBe('shabbat');
    expect(ordinarySaturday.parsha).toContain('ויחי');

    const b = bundle([
      minyan('with-holiday', 'shacharit', 'custom', [
        rule('r1', 'weekday', [0, 1, 2, 3, 4, 5], 'fixed', '06:30'),
        rule('r2', 'shabbat', [6], 'fixed', '08:00'),
        rule('r3', 'holiday', [0, 1, 2, 3, 4, 5, 6], 'fixed', '09:00'),
      ]),
      minyan('fallback', 'mincha', 'custom', [
        rule('r4', 'weekday', [0, 1, 2, 3, 4, 5], 'fixed', '13:30'),
        rule('r5', 'shabbat', [6], 'fixed', '17:30'),
      ]),
    ]);
    const holiday = resolveDayRaw(b, '2026-09-26', settings);
    expect(formatIsraelTime(holiday.find((r) => r.identity === 'with-holiday')!.ms)).toBe('09:00');
    // No holiday-specific rule → falls back to the Shabbat rule on a holiday that falls on Shabbat.
    expect(formatIsraelTime(holiday.find((r) => r.identity === 'fallback')!.ms)).toBe('17:30');
    const ordinary = resolveDayRaw(b, '2026-12-26', settings);
    expect(formatIsraelTime(ordinary.find((r) => r.identity === 'with-holiday')!.ms)).toBe('08:00');
  });

  it('חריגה חד־פעמית משנה, מוסיפה או מבטלת בלי לשנות את הלוח הקבוע', () => {
    const settings = cloneSettings();
    const rules = [rule('r1', 'weekday', [0, 1, 2, 3, 4, 5], 'fixed', '07:00'), rule('r2', 'shabbat', [6], 'fixed', '08:00')];
    const b = bundle(
      [minyan('shacharit', 'shacharit', 'custom', rules)],
      [
        override({ id: 'ov-change', kind: 'change', target_minyan_id: 'shacharit', start_date: '2026-06-22', end_date: '2026-06-22', fixed_time: '09:45', note: 'אירוע מיוחד' }),
        override({ id: 'ov-cancel', kind: 'cancel', target_minyan_id: 'shacharit', start_date: '2026-06-23', end_date: '2026-06-23' }),
        override({ id: 'ov-add', kind: 'add', start_date: '2026-06-22', end_date: '2026-06-22', tefillah: 'mincha', label: 'מניין מיוחד', fixed_time: '13:15', note: 'בר מצווה' }),
        // A change override can create a one-off occurrence on a day the regular schedule has none.
        override({ id: 'ov-create-on-sat', kind: 'change', target_minyan_id: 'shacharit', start_date: '2026-06-27', end_date: '2026-06-27', fixed_time: '10:00' }),
      ],
    );

    const regularSunday = resolveDayRaw(b, '2026-06-21', settings);
    expect(regularSunday).toHaveLength(1);
    expect(formatIsraelTime(regularSunday[0].ms)).toBe('07:00');
    expect(regularSunday[0].is_override).toBe(false);

    const monday = resolveDayRaw(b, '2026-06-22', settings);
    const changed = monday.find((r) => r.minyan_label === 'shacharit')!;
    expect(formatIsraelTime(changed.ms)).toBe('09:45');
    expect(changed.is_override).toBe(true);
    expect(changed.override_kind).toBe('change');
    expect(changed.note).toBe('אירוע מיוחד');
    const added = monday.find((r) => r.minyan_label === 'מניין מיוחד')!;
    expect(added.override_kind).toBe('add');
    expect(added.tefillah).toBe('mincha');
    expect(formatIsraelTime(added.ms)).toBe('13:15');
    expect(monday).toHaveLength(2);

    expect(resolveDayRaw(b, '2026-06-23', settings)).toHaveLength(0);
    expect(formatIsraelTime(resolveDayRaw(b, '2026-06-24', settings)[0].ms)).toBe('07:00');

    const changedSaturday = resolveDayRaw(b, '2026-06-27', settings);
    expect(changedSaturday).toHaveLength(1);
    expect(formatIsraelTime(changedSaturday[0].ms)).toBe('10:00');
    expect(changedSaturday[0].is_override).toBe(true);

    // The regular rules array is untouched by any of the overrides.
    expect(b.minyanim[0].rules.map((r) => r.fixed_time)).toEqual(['07:00', '08:00']);
    expect(resolveDayRaw(b, '2026-06-28', settings)[0].is_override).toBe(false);
  });
});
