import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ensureDatabase, seedInitialData } from '../src/worker/seed';
import { call, createTestCtx } from '../tests/helpers';

describe('ייצוא נתונים סטטיים ל-GitHub Pages', () => {
  it('מייצר snapshot של הדף הציבורי וכל בתי הכנסת', async () => {
    const ctx = createTestCtx();
    await ensureDatabase(ctx.env.DB, seedInitialData);

    const home = await call(ctx, 'GET', '/api/public/home');
    expect(home.status).toBe(200);
    expect(home.json.shuls.length).toBe(8);

    const shuls: Record<string, unknown> = {};
    for (const shul of home.json.shuls as Array<{ id: string }>) {
      const page = await call(ctx, 'GET', `/api/public/shuls/${encodeURIComponent(shul.id)}`);
      expect(page.status).toBe(200);
      shuls[shul.id] = page.json;
    }

    const outDir = resolve(process.cwd(), 'public');
    mkdirSync(outDir, { recursive: true });
    const outPath = resolve(outDir, 'static-data.json');
    writeFileSync(outPath, JSON.stringify({ generated_at: Date.now(), home: home.json, shuls }));
    console.log(`Static data written to ${outPath}`);
  });
});
