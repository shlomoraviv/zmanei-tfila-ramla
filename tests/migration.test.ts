import { describe, expect, it } from 'vitest';
import { ensureDatabase, seedInitialData, seedDemo } from '../src/worker/seed';
import { SqliteD1 } from './helpers';

describe('הגירת נתונים — הסרת ההדגמה וטעינת רשימת רמלה', () => {
  it('מסירה בתי כנסת ומשתמשי הדגמה, טוענת את 8 בתי הכנסת ושומרת על נתוני הגדרות', async () => {
    const d1 = new SqliteD1();
    const db = d1 as unknown as D1Database;

    // Simulate an existing legacy database at schema version 2 with the demo dataset.
    await ensureDatabase(db, seedDemo);
    await db.prepare("UPDATE meta SET value = '2' WHERE key = 'schema_version'").run();
    const demoShul = await db.prepare("SELECT name FROM shuls WHERE id = 'or-halevana'").first<{ name: string }>();
    expect(demoShul?.name).toBe('אור הלבנה');

    await ensureDatabase(db);
    await seedInitialData(db); // idempotent: already seeded by ensureDatabase

    const shuls = await db.prepare('SELECT id, name FROM shuls ORDER BY sort_order').all<{ id: string; name: string }>();
    expect(shuls.results).toHaveLength(8);
    expect(shuls.results.map((s) => s.name)).toEqual([
      'יד הרמ״א',
      'מרדכי הצדיק',
      'כתר ראובן',
      'אור יחזקאל',
      'קדושי השואה',
      'אוהל יצחק',
      'אשל אברהם',
      'משכן ראובן',
    ]);
    expect(shuls.results.some((s) => s.id === 'or-halevana')).toBe(false);

    const users = await db.prepare('SELECT COUNT(*) AS c FROM users').first<{ c: number }>();
    expect(users?.c).toBe(0);

    const version = await db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").first<{ value: string }>();
    expect(version?.value).toBe('3');

    // Verify the actual prayer times stored for the first synagogue.
    const minyanim = await db
      .prepare('SELECT id, tefillah, label FROM minyanim WHERE shul_id = ? ORDER BY sort_order')
      .bind('yad-harama')
      .all<{ id: string; tefillah: string; label: string }>();
    expect(minyanim.results.map((m) => [m.tefillah, m.label])).toEqual([
      ['shacharit', 'מנין פועלים'],
      ['shacharit', 'מנין נץ'],
      ['mincha', 'מנחה'],
    ]);
    const minchaRule = await db
      .prepare('SELECT fixed_time FROM minyan_rules WHERE minyan_id = ?')
      .bind('yad-harama-mincha-1')
      .first<{ fixed_time: string }>();
    expect(minchaRule?.fixed_time).toBe('13:10');
  });
});
