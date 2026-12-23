import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { END_HERO, END_MATES, endingFacts, endingMark, endingMate, endWinner, isStoryEnding, jobScenes, lineOk, mateScene, planEnding, planFromId, playOut, type EndLine, type EndScene, type HeroScene } from '../src/core/ending';
import { HERO_JOBS } from '../src/core/heroJob';
import { loverStore } from '../src/core/lover';
import { WIN_ENDINGS } from '../src/core/records';
import { NPC_BY_ID, NPC_IDS, POOL_IDS, POOL_NPCS, type NpcId } from '../src/data/characters';
import openingJson from '../src/data/opening.json';
import { freshState } from './helpers';

const FACTS = ['money', 'test', 'fun', 'fmoney', 'ftest', 'ffun', 'nomotive', 'mate', 'nomate', 'bad', 'matewon', 'paid', 'nopay', 'final', 'promise', 'n1', 'n2', 'n3', 'booked', 'crown'];
const EXTRAS = Object.keys((openingJson as { extras: Record<string, unknown> }).extras);
const bg = (n: string) => existsSync(`public/assets/backgrounds/${n}.webp`);

const allScenes: [string, HeroScene | EndScene][] = [];
for (const k of ['award', 'leave', 'car', 'news', 'buzz', 'buzz2'] as const) allScenes.push([`base.${k}`, END_HERO.base[k]]);
for (const [id, j] of Object.entries(END_HERO.jobs)) for (const k of ['win', 'mate', 'lost'] as const) allScenes.push([`${id}.${k}`, j[k]]);
for (const [id, m] of Object.entries(END_MATES)) for (const [as, v] of Object.entries(m!)) for (const k of ['happy', 'won', 'lost'] as const) allScenes.push([`${id}.${as}.${k}`, v![k]]);

const setMate = (s: ReturnType<typeof freshState>, ally: NpcId[], lover?: NpcId) => {
  s.trueAllies = ally;
  if (lover) loverStore(s).id = lover;
};

describe('結末の台本', () => {
  it('どの行も、話し手・文・条件・置き換えの語が正しい', () => {
    const bad: string[] = [];
    const line = (at: string, l: EndLine) => {
      for (const c of (l.if ?? '').split(',').filter(Boolean)) if (!FACTS.includes(c.replace('!', ''))) bad.push(`${at} 条件 ${c}`);
      if (l.fx) return;
      if (!l.t?.trim()) bad.push(`${at} 空の文`);
      for (const t of [l.t, l.f]) for (const m of t?.match(/\{[^}]*\}/g) ?? []) if (!['{player}', '{chan}', '{feat}', '{W}', '{rest}'].includes(m) && !(m.startsWith('{short:') && m.slice(7, -1) in NPC_BY_ID)) bad.push(`${at} 置き換え ${m}`);
      if (!['narrator', 'hero', 'mate', 'notice', 'host_observer', '社員', '奨学生', '教授', ...EXTRAS].includes(l.s!)) bad.push(`${at} 話し手 ${l.s}`);
      if (l.s === 'mate' && !/^npc/.test(at)) bad.push(`${at} 相方のいない場面に相方`);
    };
    for (const [at, sc] of allScenes) { expect(sc.lines.length, at).toBeGreaterThan(0); sc.lines.forEach((l) => line(at, l)); }
    expect(bad).toEqual([]);
  });

  it('選べる職業と参加者（2 周目の 4 人も）の全員に場面があり、絵のファイルもある', () => {
    for (const j of HERO_JOBS) { const s = freshState(1); s.flags.heroJob = j.id; expect(jobScenes(s).win.lines.length, j.id).toBeGreaterThan(0); }
    for (const id of POOL_IDS) expect(END_MATES[id]?.ally, id).toBeTruthy();
    const pics: string[] = [];
    for (const [at, sc] of allScenes) {
      const p = (sc as HeroScene).cg ?? (sc as HeroScene).bg;
      // 2 周目の 4 人は一枚絵がまだ無いので、背景と立ち絵で見せる
      if (at.endsWith('.happy')) expect((sc as EndScene).cg ?? (sc as EndScene).bg, at).toBeTruthy();
      if (p) for (const g of ['m', 'f']) pics.push(p.replace('{g}', g));
    }
    expect([...new Set(pics)].filter((p) => !bg(p))).toEqual([]);
  });

  it('条件で行が減っても、どの場面にも必ず台詞が残る', () => {
    for (const n of POOL_NPCS) for (const as of ['ally', 'lover'] as const) {
      if (!END_MATES[n.id]?.[as]) continue;
      for (const won of [true, false]) {
        const s = freshState(3);
        setMate(s, as === 'ally' ? [n.id] : [], as === 'lover' ? n.id : undefined);
        const p = planEnding(s, won); const f = endingFacts(s, p);
        expect(mateScene(p)!.lines.filter((l) => lineOk(l, f)).length, `${n.id} ${as}`).toBeGreaterThan(3);
      }
    }
  });
});

describe('結末の決め方', () => {
  it('種類：優勝と相方の有無、相方が優勝したかで 5 つに分かれる', () => {
    const s = freshState(2); const [a, b] = NPC_IDS;
    expect(planEnding(s, true).id).toBe('E_WIN');
    s.flags.endWinner = b;
    expect(planEnding(s, false).id).toBe('E_BAD');
    setMate(s, [a]);
    expect(planEnding(s, true)).toMatchObject({ id: 'E_WIN_MATE', winner: 'hero', mate: { npc: a, as: 'ally' } });
    expect(planEnding(s, false).id).toBe('E_BITTER');
    s.flags.endWinner = a;
    expect(planEnding(s, false).id).toBe('E_MATE_WON');
    for (const won of [true, false]) { const p = planEnding(s, won); expect(planFromId(s, p.id)).toEqual(p); expect(isStoryEnding(p.id)).toBe(true); expect(WIN_ENDINGS.includes(p.id)).toBe(won); }
    expect(endingMark(planEnding(s, false))).toBe(`mateWon:${a}:ally`);
    expect(isStoryEnding('E_ESCAPE')).toBe(false);
    // 前の版の保存に残っている結末も開ける
    expect(planFromId(s, 'E_LONE').kind).toBe('happyMate');
  });

  it('相方：友好度＋100 を超えて深まった分が一番高い人。同じなら恋人、次に先に結んだ人。表の付き合いだけの人は数えない', () => {
    const s = freshState(4); const pool = NPC_IDS.filter((x) => END_MATES[x]?.lover); const [l, a, b] = [pool[0], ...NPC_IDS.filter((x) => x !== pool[0])];
    expect(endingMate(s)).toBeNull();
    s.friend = { ...s.friend, [l]: 100, [a]: 100, [b]: 100 };
    setMate(s, [a, b], l);
    expect(endingMate(s)).toEqual({ npc: l, as: 'lover' });
    s.friendOver = { [b]: 7, [l]: 3 };
    expect(endingMate(s)).toEqual({ npc: b, as: 'ally' });
    expect(planEnding(s, true).lover).toBe(l);
    s.lover!.id = undefined; s.friendOver = {};
    s.flags[`trueAllyDay_${b}`] = 3; s.flags[`trueAllyDay_${a}`] = 5;
    expect(endingMate(s)!.npc).toBe(b);
    // 脱落した人も相方に数える
    s.actors[b].alive = false;
    expect(endingMate(s)!.npc).toBe(b);
  });

  it('脱落後の優勝者：残っている人から 1 人に決まり、開き直しても同じ。1 人に偏らない', () => {
    const wins: Record<string, number> = {};
    for (let seed = 1; seed <= 300; seed++) {
      const s = freshState(seed * 17);
      s.day = 4; s.actors.hero.alive = false; s.actors.hero.eliminatedDay = 4;
      const gone = NPC_IDS.slice(0, 3); for (const g of gone) s.actors[g].alive = false;
      const w = playOut(s);
      expect(gone).not.toContain(w); expect(w).not.toBe('hero');
      expect(endWinner(s)).toBe(w);
      expect(endWinner(JSON.parse(JSON.stringify(s)))).toBe(w);
      wins[w] = (wins[w] ?? 0) + 1;
    }
    console.log('playOut', wins);
    expect(Object.keys(wins).length).toBeGreaterThanOrEqual(6);
    expect(Math.max(...Object.values(wins)) / 300).toBeLessThan(0.45);
  });

  it('決勝で負けた時は、決勝の 1 位が優勝者', () => {
    const s = freshState(6); s.day = 11; s.today.mainRanking = [NPC_IDS[4], 'hero'];
    expect(planEnding(s, false).winner).toBe(NPC_IDS[4]);
    expect(endingFacts(s, planEnding(s, false)).has('final')).toBe(true);
  });
});
