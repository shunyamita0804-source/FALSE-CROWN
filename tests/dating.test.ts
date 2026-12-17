/**
 * 表の付き合い・二股の鉢合わせ・セリーヌのねだり（core/dating.ts・core/talkEvents.ts。2026-12-09 本人）
 */
import { describe, expect, it } from 'vitest';
import { newGame, rel } from '../src/core/state';
import { DATING, datingDaily, datingStore, isDating, partnersOf, startDating, canDate } from '../src/core/dating';
import { applyTalk, specialFor, talkOf } from '../src/core/talkEvents';
import { friendOf } from '../src/core/friendship';
import { formLover } from '../src/core/lover';
import type { GameState } from '../src/core/types';

const LANCE = 'npc_18_lance', CELINE = 'npc_19_celine', COCO = 'npc_03_kurose', ROSA = 'npc_11_kisaragi', MARLENE = 'npc_20_marlene', DANNY = 'npc_07_tachibana';
const CAST = ['npc_02_kanzaki', COCO, 'npc_04_mido', 'npc_05_shiraishi', 'npc_06_kiryu', DANNY, 'npc_09_asahina', ROSA, LANCE, CELINE, MARLENE];

function setup(seed: number, gender: 'm' | 'f' = 'm'): GameState {
  const s = newGame({ gender, name: '試験', seed, cast: CAST });
  s.day = 2;
  s.phase = 'house';
  for (const id of Object.keys(s.actors)) s.actors[id as 'hero'].house = 'living';
  return s;
}

describe('表の付き合い', () => {
  it('ランスが言い寄ると、セリーヌはたいてい付き合う（見込み。決め打ちではない）', () => {
    let n = 0;
    for (let seed = 1; seed <= 40; seed++) { const s = setup(seed); datingDaily(s); if (isDating(s, LANCE, CELINE)) n++; }
    expect(n).toBeGreaterThan(30);
  });
  it('既婚の人（マレーネ・ダニー）とは付き合えない。ランス・セリーヌは 3 人まで', () => {
    const s = setup(3, 'f');
    expect(canDate(s, LANCE, MARLENE)).toBe(false);
    expect(canDate(s, CELINE, DANNY)).toBe(false);
    startDating(s, LANCE, 'hero'); startDating(s, LANCE, COCO); startDating(s, LANCE, ROSA);
    expect(partnersOf(s, LANCE).length).toBe(DATING.max);
    expect(canDate(s, LANCE, CELINE)).toBe(false);
    // ココはランス 1 人まで
    expect(canDate(s, COCO, 'npc_02_kanzaki')).toBe(false);
  });
  it('友好度 40 のランスが、女性の主人公に付き合おうと言ってくる。受けると付き合いになる', () => {
    const s = setup(5, 'f');
    (s.friend ??= {})[LANCE] = 40;
    const p = specialFor(s);
    expect(p?.id).toBe('spec_date');
    expect(p?.npc).toBe(LANCE);
    applyTalk(s, p!, 'yes');
    expect(isDating(s, 'hero', LANCE)).toBe(true);
  });
  it('二股がばれると、もう一人が主人公を問い詰めに来て、二人の間に敵意が残る', () => {
    let seen = false;
    for (let seed = 1; seed <= 20 && !seen; seed++) {
      const s = setup(seed, 'f');
      startDating(s, LANCE, 'hero'); startDating(s, LANCE, COCO);
      for (let d = 2; d <= 8 && !seen; d++) {
        s.day = d;
        datingDaily(s);
        const c = datingStore(s).clash[0];
        if (!c) continue;
        expect(c.by).toBe(COCO);
        expect(rel(s, COCO, 'hero').hostility).toBeGreaterThanOrEqual(DATING.jealousHostility);
        talkOf(s).plan = undefined;
        const p = specialFor(s);
        expect(p?.id).toBe('spec_clash');
        expect(p?.target).toBe(LANCE);
        seen = true;
      }
    }
    expect(seen).toBe(true);
  });
  it('主人公の恋人になったセリーヌは一途になり、ほかの表の相手と別れる', () => {
    const s = setup(9);
    startDating(s, CELINE, LANCE); startDating(s, CELINE, 'hero');
    (s.friend ??= {})[CELINE] = 100;
    (s.lover ??= { missed: {}, solved: [], seen: [] }).solved.push(CELINE);
    formLover(s, CELINE);
    s.day = 3;
    datingDaily(s);
    expect(partnersOf(s, CELINE)).toEqual(['hero']);
  });
});

describe('セリーヌがメダルをねだる', () => {
  it('払うとメダルが 1 枚移り、ふつうの倍の友好度が入る。2 回払うと、マレーネが忠告に来る', () => {
    let s: GameState | undefined;
    for (let seed = 1; seed <= 30; seed++) { const x = setup(seed); x.actors.hero.pieces = 5; const p = specialFor(x); if (p?.id === 'spec_beg') { s = x; break; } }
    expect(s).toBeTruthy();
    const st = s!;
    const p = talkOf(st).plan ?? specialFor(st)!;
    const before = friendOf(st, CELINE);
    applyTalk(st, { day: st.day, id: 'spec_beg', npc: CELINE }, 'give');
    expect(st.actors.hero.pieces).toBe(4);
    expect(friendOf(st, CELINE) - before).toBeGreaterThanOrEqual(2);
    void p;
    st.flags.begGiven = 2;
    st.day = 3;
    const w = specialFor(st);
    expect(w?.id).toBe('spec_begWarn');
    expect([MARLENE, 'npc_15_helena']).toContain(w?.npc);
    expect(w?.target).toBe(CELINE);
  });
});

describe('正直な宿敵（アレン・ユリア）', () => {
  it('仲良くなった後に主人公が裏切ると、翌日に宣言しに来て、競技で狙う（敵意）。DAY2 からはほかの人と同じ素直さ（2026-12-17）', async () => {
    const { recordBetrayal } = await import('../src/npc/negotiation');
    const { buildCtx } = await import('../src/core/runner');
    const { Rng } = await import('../src/core/rng');
    const ALLEN = 'npc_17_allen';
    const s = newGame({ gender: 'm', name: '試験', seed: 4, cast: [...CAST.slice(0, 10), ALLEN] });
    s.day = 2; s.phase = 'house';
    for (const id of Object.keys(s.actors)) s.actors[id as 'hero'].house = 'living';
    (s.friend ??= {})[ALLEN] = 40;
    recordBetrayal(s, 'hero', ALLEN, [ALLEN], '主人公がアレンを裏切った');
    expect(rel(s, ALLEN, 'hero').hostility).toBeGreaterThanOrEqual(40);
    expect(specialFor(s)?.id).not.toBe('spec_rival');
    s.day = 3;
    const p = specialFor(s);
    expect(p?.id).toBe('spec_rival');
    expect(p?.npc).toBe(ALLEN);
    expect(buildCtx(s, ALLEN, 'cin', Rng.from('x')).honestTo).toEqual([]);
  });
  it('仲良くなる前の裏切りでは宿敵にならない', async () => {
    const { recordBetrayal } = await import('../src/npc/negotiation');
    const s = newGame({ gender: 'm', name: '試験', seed: 4, cast: [...CAST.slice(0, 10), 'npc_16_yulia'] });
    recordBetrayal(s, 'hero', 'npc_16_yulia', ['npc_16_yulia'], 'x');
    expect(s.flags.rival_npc_16_yulia).toBeUndefined();
  });
});

describe('恋人の場面で一線を越えようとすると断られる（理由は人と場所で違う）', () => {
  it('恋人になれる人（ヴィクターを除く）は 3 か所とも自分の断りがあり、「終わったらね」の約束が 1 つある。全員同じ文ではない', async () => {
    const { loverRefusal, loverPerson } = await import('../src/core/lover');
    const ids = ['npc_03_kurose', 'npc_11_kisaragi', 'npc_05_shiraishi', 'npc_04_mido', 'npc_10_kujo', 'npc_06_kiryu', 'npc_16_yulia', 'npc_17_allen', 'npc_18_lance', 'npc_19_celine'] as const;
    const seen = new Set<string>();
    for (const id of ids) {
      expect(loverPerson(id), id).toBeTruthy();
      let after = 0;
      for (const pl of ['shower', 'toilet', 'room'] as const) {
        const r = loverRefusal(id, pl);
        expect(loverPerson(id)!.events[pl].cRe, `${id} ${pl}`).toBeTruthy();
        seen.add(r.re.t);
        if (r.re.after) after++;
      }
      expect(after, id).toBe(1);
    }
    expect(seen.size).toBe(ids.length * 3);
  });
});

describe('NPC の男性もセリーヌに貢ぐ', () => {
  it('好意が深く手持ちに余裕のある男性が、ときどき 1 枚渡す。大会で 3 枚まで', () => {
    const s = setup(11);
    const RICH = 'npc_04_mido';
    adjustRelFor(s, RICH, CELINE, 50);
    s.actors[RICH].pieces = 20;
    for (let d = 2; d <= 30; d++) { s.day = d; datingDaily(s); }
    expect(Number(s.flags.tributeN ?? 0)).toBeGreaterThan(0);
    expect(Number(s.flags.tributeN)).toBeLessThanOrEqual(3);
  });
});
function adjustRelFor(s: GameState, a: string, b: string, like: number): void { rel(s, a as 'hero', b as 'hero').like = like; }
