import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync } from 'node:fs';

/**
 * 個室の夜の部屋着（夜のギャップ、2026-12-05 本人）：消灯後の生活棟の NPC は portrait_night_<a-d>[_smile|_sad] で出す。
 * パターンごとに通常の絵が必ずあり、笑顔・悲しい顔は無ければ通常で代用（ui/art.ts nightWearExpr）。
 */
const DIR = 'public/assets/characters';
/** 届いている人と、パターン（ココとロザリーは A〜D。d は露出多めのイベント用で日替わりには出さない） */
const EXPECT: Record<string, string> = {
  npc_02_kanzaki: 'abc', npc_03_kurose: 'abcd', npc_04_mido: 'abd', npc_05_shiraishi: 'abd', npc_06_kiryu: 'abd', npc_07_tachibana: 'ab',
  npc_08_dojima: 'ab', npc_09_asahina: 'ab', npc_10_kujo: 'abd', npc_11_kisaragi: 'abcd', npc_12_kuze: 'ab', npc_15_helena: 'ab',
};
/** 悲しい顔がまだ無いパターン（通常で代用） */
const NO_SAD = new Set<string>([]);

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
  it('露出多めの絵（ココとロザリーの d）は日替わりから外している', async () => {
    const src = (await import('node:fs')).readFileSync('src/ui/art.ts', 'utf8');
    // 12-09：ロザリーは C（白シルクのナイトドレス）も個室だけ。ユリア・セリーヌの D（恋人の後）も外す
    expect(src).toContain("npc_03_kurose: ['d'], npc_11_kisaragi: ['c', 'd']");
  });
  it('NPC の古い名前（portrait_night.webp）は残っていない', () => {
    for (const id of readdirSync(DIR).filter((d) => d.startsWith('npc_'))) expect(existsSync(`${DIR}/${id}/portrait_night.webp`), id).toBe(false);
  });
});

/** 日替わりの選び方（ui/art.ts の nightPatternOf と同じ考え方）：前の夜と同じ服を続けない */
describe('夜の服の日替わり', () => {
  it('2 パターン以上の人は、前の夜と同じ服が続かない', async () => {
    const src = (await import('node:fs')).readFileSync('src/ui/art.ts', 'utf8');
    expect(src).toMatch(/ps\.filter\(\(p\) => p !== prev\)/);
  });
});
