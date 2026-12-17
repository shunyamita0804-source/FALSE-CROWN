/**
 * アレン・ユリアの、主人公に対してだけの始まりの値（2026-12-17 本人の決定。data/hero_honest.json）
 * - 主人公に対する素直さは DAY1 だけ 10（主人公に嘘をつかない）、DAY2 からは npc_hidden.json の本人の値
 * - 主人公との友好度は +15 から。ほかの人は 0 から
 * - 主人公補正なし：組むかどうかの式は変えない（インサイトの「組む」はほかの人と同じ）
 */
import { describe, expect, it } from 'vitest';
import { newGame } from '../src/core/state';
import { friendOf } from '../src/core/friendship';
import { HERO_HONEST, heroHonesty, honestToHero } from '../src/core/rival';
import { buildCtx } from '../src/core/runner';
import { Rng } from '../src/core/rng';
import { HIDDEN } from '../src/data/characters';
import { applyJobStart } from '../src/core/heroJob';

const ALLEN = 'npc_17_allen', YULIA = 'npc_16_yulia';
const CAST = ['npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido', 'npc_05_shiraishi', 'npc_06_kiryu', 'npc_07_tachibana', 'npc_09_asahina', 'npc_11_kisaragi', 'npc_15_helena', ALLEN, YULIA];

describe('アレン・ユリアの始まりの値', () => {
  it('値はデータの 1 か所（素直さ 10 は DAY1 だけ、友好度 +15）', () => {
    expect(HERO_HONEST).toEqual({ honesty: 10, untilDay: 1, friendStart: 15 });
  });

  it('DAY1 は主人公に嘘をつかない。DAY2 からは本人の素直さに戻り、ほかの NPC と同じ扱い', () => {
    const s = newGame({ gender: 'm', name: '試験', seed: 5, cast: CAST });
    expect(s.day).toBe(1);
    for (const id of [ALLEN, YULIA]) {
      expect(heroHonesty(s, id)).toBe(10);
      expect(honestToHero(s, id)).toBe(true);
      expect(buildCtx(s, id, 'cin', Rng.from('x')).honestTo).toEqual(['hero']);
    }
    s.day = 2;
    for (const id of [ALLEN, YULIA]) {
      expect(heroHonesty(s, id)).toBe(HIDDEN[id].honesty);
      expect(honestToHero(s, id)).toBe(false);
      expect(buildCtx(s, id, 'cin', Rng.from('x')).honestTo).toEqual([]);
    }
  });

  it('ほかの NPC は DAY1 でも主人公だけの特別扱いは無い', () => {
    const s = newGame({ gender: 'm', name: '試験', seed: 5, cast: CAST });
    for (const id of CAST.filter((x) => x !== ALLEN && x !== YULIA)) {
      expect(honestToHero(s, id as 'hero')).toBe(false);
      expect(buildCtx(s, id as 'hero', 'cin', Rng.from('x')).honestTo).toEqual([]);
    }
  });

  it('友好度はアレン・ユリアだけ 15 から、ほかは 0 から', () => {
    const s = newGame({ gender: 'f', name: '試験', seed: 7, cast: CAST });
    for (const id of CAST) expect(friendOf(s, id as 'hero')).toBe(id === ALLEN || id === YULIA ? 15 : 0);
  });

  it('課金の特別な職業の +10 とは別に足される（アレン・ユリアは 25、ほかは 10）', () => {
    const s = newGame({ gender: 'm', name: '試験', seed: 7, cast: CAST });
    s.flags.heroJob = 'host';
    applyJobStart(s);
    expect(friendOf(s, ALLEN)).toBe(25);
    expect(friendOf(s, 'npc_02_kanzaki')).toBe(10);
  });
});
