import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isStoryEnding, planEnding, planFromId, TRUE_IDS } from '../src/core/ending';
import { loverStore } from '../src/core/lover';
import { recordEnding, recordSecret, recordWin, winsOn } from '../src/core/records';
import { countJa, GATE_FRIEND, gatePeople, loverPromised, promiseCount, TRUE_END, trueFacts, trueReady, type TrueLine, type TrueText } from '../src/core/trueEnding';
import { ZUKAN_ENDINGS } from '../src/core/zukan';
import { NPC_IDS, POOL_NPCS, type NpcId } from '../src/data/characters';
import { loadMeta } from '../src/save/save';
import { freshState } from './helpers';

const FACTS = ['kept', 'broke', 'mate', 'livingNow', 'maskNow', 'sawObserver', 'allenFan', 'livingDone', 'prisonDone'];
const VARS = ['{player}', '{opponent}', '{reward}', '{kept}', '{broken}'];
/** 友好度を全員 0 にした大会（決勝の相手は 2 人目の NPC） */
const lonely = () => {
  const s = freshState(4);
  s.friend = Object.fromEntries(NPC_IDS.map((n) => [n, 0]));
  s.today.mainRanking = ['hero', NPC_IDS[1]];
  return s;
};

describe('トゥルーエンドの台本', () => {
  it('どの行も、文・条件・置き換えの語が正しい', () => {
    const bad: string[] = [];
    const parts: [string, TrueLine[]][] = [['living', TRUE_END.omen.living], ['prison', TRUE_END.omen.prison], ['night', TRUE_END.night.lines], ['after', TRUE_END.night.after], ['leave', TRUE_END.night.leave],
      ...(['room', 'decline', 'accept', 'morning', 'card', 'year'] as const).map((k): [string, TrueLine[]] => [k, TRUE_END[k]])];
    for (const [at, ls] of parts) for (const l of ls) {
      for (const c of (l.if ?? '').split(',').filter(Boolean)) if (!FACTS.includes(c.replace('!', ''))) bad.push(`${at} 条件 ${c}`);
      if (l.fx) continue;
      if (!l.t?.trim() || !l.s) bad.push(`${at} 空の文`);
      for (const m of l.t?.match(/\{[^}]*\}/g) ?? []) if (!VARS.includes(m)) bad.push(`${at} 置き換え ${m}`);
    }
    expect(bad).toEqual([]);
    for (const x of ['end_t1', 'end_t1b', 'end_t2', 'end_t3', 'end_t4']) expect(existsSync(`public/assets/backgrounds/${x}.webp`), x).toBe(true);
  });

  it('1 周目の参加者の全員に、門で待つ時と決勝の相手だった時の台詞がある', () => {
    const texts = (v: TrueText) => (typeof v === 'string' ? [v] : [v.t, v.f]);
    for (const n of POOL_NPCS) for (const L of [TRUE_END.gate[n.id], TRUE_END.rival[n.id]]) for (const x of [...texts(L!.hi), ...texts(L!.left)]) expect(x.length, n.id).toBeGreaterThan(3);
  });

  it('約束の話は、数に合う言い方だけが出る', () => {
    const said = (kept: number, broken: number) => {
      const s = lonely();
      for (let i = 0; i < kept; i++) s.deals.push({ id: `k${i}`, kind: 'pledge', from: 'hero', to: NPC_IDS[i], status: 'fulfilled', day: 1, untilDay: 1 } as never);
      if (broken) s.flags.betrayals_hero = broken;
      expect(promiseCount(s)).toEqual({ kept, broken });
      const f = trueFacts(s);
      return TRUE_END.room.filter((l) => /kept|broke/.test(l.if ?? '') && l.if!.split(',').every((c) => (c[0] === '!' ? !f.has(c.slice(1)) : f.has(c)))).map((l) => l.t);
    };
    expect(said(2, 1)[0]).toContain('守った約束が{kept}、破った約束が{broken}');
    expect(said(0, 1)[0]).toBe('破った約束が{broken}。');
    expect(said(2, 0)[0]).toContain('破った約束は、一つもない');
    expect(said(0, 0)[0]).toContain('誰とも約束をしなかった');
    expect([countJa(3), countJa(12)]).toEqual(['3つ', '12個']);
  });
});

describe('トゥルーエンドの決まり', () => {
  it('謎を両方解いた端末で優勝した時だけ、優勝の夜へ進む', () => {
    const m = loadMeta();
    expect(trueReady(m, 'E_WIN')).toBe(false);
    recordSecret(m, 'living');
    expect(trueReady(m, 'E_WIN')).toBe(false);
    recordSecret(m, 'prison');
    expect(trueReady(m, 'E_WIN')).toBe(true);
    // 前の版の裏ルートを終えたセーブ
    expect(trueReady(loadMeta(), 'E_TRUE')).toBe(true);
  });

  it('優勝は、優勝の夜の始まりで 1 回だけ数える', () => {
    const m = loadMeta(); const s = freshState(5);
    expect(recordWin(m, s)).toBe(true);
    for (const id of TRUE_IDS) { expect(isStoryEnding(id)).toBe(true); expect(planFromId(s, id).winner).toBe('hero'); recordEnding(m, s, id); }
    expect(m.clears).toBe(1);
    expect(winsOn(m, s.difficulty)).toBe(1);
    expect(m.endings).toEqual(TRUE_IDS);
    expect(ZUKAN_ENDINGS.rows.map((r) => r[0])).toEqual(TRUE_IDS);
  });

  it('館を出た時は、相方に合ったふだんの優勝の結末になり、優勝は二重に数えない', () => {
    const m = loadMeta(); const s = lonely();
    recordWin(m, s);
    expect(planEnding(s, true).id).toBe('E_WIN');
    s.trueAllies = [NPC_IDS[0]];
    const p = planEnding(s, true);
    expect(p.id).toBe('E_WIN_MATE');
    // 館を出た後に選び直して、トゥルーも見た
    for (const id of [p.id, 'E_TRUE']) recordEnding(m, s, id);
    expect(m.endings).toEqual(['E_WIN_MATE', 'E_TRUE']);
    expect([m.clears, winsOn(m, s.difficulty)]).toEqual([1, 1]);
  });

  it('門で待つ人：相方 → 友好度の高い 3 人 → 決勝の相手', () => {
    const s = lonely();
    expect(gatePeople(s)).toEqual({ who: [NPC_IDS[1]], as: 'rival' });
    const near = NPC_IDS.slice(2, 6);
    near.forEach((n, i) => { s.friend![n] = GATE_FRIEND + i * 5; });
    expect(gatePeople(s)).toEqual({ who: [near[3], near[2], near[1]], as: 'friend' });
    s.trueAllies = [NPC_IDS[0]];
    expect(gatePeople(s)).toEqual({ who: [NPC_IDS[0]], as: 'mate' });
  });

  it('「待ってる」と約束した恋人だけが、最後の 1 行を言う', () => {
    const s = lonely(); const n = POOL_NPCS.find((x) => TRUE_END.gate[x.id]?.lover && s.actors[x.id])!.id as NpcId;
    loverStore(s).id = n;
    expect(loverPromised(s, n)).toBe(false);
    s.actors[n].alive = false;
    expect(loverPromised(s, n)).toBe(true);
    expect(loverPromised(s, NPC_IDS.find((x) => x !== n)!)).toBe(false);
  });
});
