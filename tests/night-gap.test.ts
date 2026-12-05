import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';

/**
 * 個室の夜の部屋着（夜のギャップ、2026-12-05 本人）：消灯後の生活棟の NPC は portrait_night_<a-d>[_smile|_sad] で出す。
 * パターンごとに通常の絵が必ずあり、笑顔・悲しい顔は無ければ通常で代用（ui/art.ts nightWearExpr）。
 */
const DIR = 'public/assets/characters';
/** 届いている人と、パターン（ココは納品待ち。ロザリーの d は不採用、a は前からのワインのガウン） */
const EXPECT: Record<string, string> = {
  npc_02_kanzaki: 'abc', npc_04_mido: 'ab', npc_05_shiraishi: 'ab', npc_06_kiryu: 'ab', npc_07_tachibana: 'ab',
  npc_08_dojima: 'ab', npc_09_asahina: 'ab', npc_10_kujo: 'ab', npc_11_kisaragi: 'abc', npc_12_kuze: 'ab', npc_15_helena: 'ab',
};
/** 悲しい顔がまだ無いパターン（通常で代用） */
const NO_SAD = new Set(['npc_11_kisaragi:a']);

describe('夜の部屋着の立ち絵', () => {
  it('届いた人は 2 パターン以上、どのパターンも通常・笑顔・悲しい顔がそろう', () => {
    for (const [id, ps] of Object.entries(EXPECT)) {
      const have = readdirSync(`${DIR}/${id}`).filter((f) => /^portrait_night_[a-d]\.webp$/.test(f)).map((f) => f[15]).join('');
      expect(have, id).toBe(ps);
      for (const p of ps) {
        expect(existsSync(`${DIR}/${id}/portrait_night_${p}_smile.webp`), `${id} ${p} smile`).toBe(true);
        expect(existsSync(`${DIR}/${id}/portrait_night_${p}_sad.webp`), `${id} ${p} sad`).toBe(!NO_SAD.has(`${id}:${p}`));
      }
    }
  });
  it('笑顔・悲しい顔だけあって通常が無いパターンは無い', () => {
    for (const id of readdirSync(DIR).filter((d) => d.startsWith('npc_'))) {
      for (const f of readdirSync(`${DIR}/${id}`)) {
        const m = /^portrait_night_([a-d])_(smile|sad)\.webp$/.exec(f);
        if (m) expect(existsSync(`${DIR}/${id}/portrait_night_${m[1]}.webp`), `${id} ${f}`).toBe(true);
      }
    }
  });
  it('NPC の古い名前（portrait_night.webp）は残っていない（ロザリーの分はパターン a に移した）', () => {
    for (const id of readdirSync(DIR).filter((d) => d.startsWith('npc_'))) expect(existsSync(`${DIR}/${id}/portrait_night.webp`), id).toBe(false);
  });
});
