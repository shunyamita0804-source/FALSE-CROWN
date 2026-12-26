/**
 * 奈落マッチ速報（生活棟のリビングのモニター、18:00〜19:00）と、結末画面・掲示板の救済後の名前。
 */
import { describe, expect, it } from 'vitest';
import { autoAdvance } from '../src/core/autoplay';
import { BC_TIME, broadcastAt, publicStandings, isWatchSeat, recordBroadcast, settleBroadcast, WATCH_SEATED_MAX, WATCH_SPOTS, watchLine } from '../src/core/broadcast';
import { CLOCK, clockMinutes, phaseDuration } from '../src/core/clock';
import { applyRescue, boardTexts, provisional, startRescueDay, swapPrisonName } from '../src/core/rescue';
import { engineOf, newSlot, resolveTies, runToEnd } from '../src/core/runner';
import { aliveIds, nameOf } from '../src/core/state';
import { applyMainResult, prisonMatchId } from '../src/core/tournament';
import { PRISON_POOL } from '../src/core/lineup';
import type { GameState } from '../src/core/types';
import { fastForward } from '../src/npc/brain';
import { loadGame, saveGame, setStorage } from '../src/save/save';
import { collisionOf } from '../src/world/sim';
import { freshState } from './helpers';

const mem = new Map<string, string>();
setStorage({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) });

const NPCS = ['n01', 'n02', 'n03', 'n04'] as const;

describe('奈落マッチ速報：記録と公開', () => {
  it('速報用に 1 手ずつ記録しても、試合の結果は今までの進め方（runToEnd）と同じ', async () => {
    for (const e of PRISON_POOL.pool) {
      for (const n of e.players) {
        for (const seed of [11, 12]) {
          const players = [...NPCS].slice(0, n);
          const a = freshState(seed);
          const b = freshState(seed);
          const sa = newSlot(a, e.id, players, 'prison');
          const sb = newSlot(b, e.id, players, 'prison');
          runToEnd(a, sa);
          const ra = await resolveTies(a, engineOf(e.id).ranking(sa.state), async () => {});
          const bc = await recordBroadcast(b, sb, () => '');
          expect(bc.ranking, `${e.id} ${n}人`).toEqual(ra);
          expect(bc.scores).toEqual(engineOf(e.id).scores(sa.state));
          expect(JSON.stringify(b.rng)).toBe(JSON.stringify(a.rng));
          expect(bc.snaps.length).toBeGreaterThan(0);
          expect(bc.snaps.length).toBeLessThanOrEqual(40);
          // 記録するのは段階名と公開の合計点だけ
          for (const sn of bc.snaps) {
            expect(Object.keys(sn).sort()).toEqual(['label', 'standings']);
            if (sn.standings) expect(sn.standings.map((x) => x.id).sort()).toEqual([...players].sort());
          }
        }
      }
    }
  }, 120_000);

  it('観客向けの表示に無い点数は出さない（合計点が無ければ null）', () => {
    expect(publicStandings({ totals: { n01: 3, n02: 5 } }, ['n01', 'n02'])).toEqual([{ id: 'n02', v: 5 }, { id: 'n01', v: 3 }]);
    expect(publicStandings({ hands: { n01: [1] } }, ['n01', 'n02'])).toBeNull();
    expect(publicStandings({ totals: { n01: 3 } }, ['n01', 'n02'])).toBeNull();
  });

  it('立って見る所は、どれも床の上（家具の上だと、近くの別のマスに立って人が寄る）', () => {
    const g = collisionOf(freshState(1), 'dining');
    expect(WATCH_SPOTS.filter((p) => g[p.y][p.x])).toEqual([]);
  });

  it('途中経過は 18:05 から時刻どおりに増え、18:50 に最終結果、それより前は最終結果を出さない', async () => {
    const s = freshState(5);
    const slot = newSlot(s, 'p01', ['n01', 'n02', 'n03'], 'prison');
    const b = await recordBroadcast(s, slot, () => '');
    expect(broadcastAt(b, CLOCK.prison).snap).toBeNull();
    let prev = 0;
    for (let m = CLOCK.prison; m <= CLOCK.merge; m += 0.5) {
      const at = broadcastAt(b, m);
      expect(at.shown).toBeGreaterThanOrEqual(prev);
      expect(at.final).toBe(m >= BC_TIME.final);
      prev = at.shown;
    }
    expect(broadcastAt(b, BC_TIME.last).shown).toBe(b.snaps.length);
  });
});

/** DAY1 の奈落マッチの直前（主人公が生活棟）まで進めた状態を作る */
async function livingDay1(seed: number): Promise<GameState | null> {
  const s = freshState(seed);
  s.phase = 'morning';
  await autoAdvance(s, 1, 'prison', { free: false });
  if (s.actors.hero.house !== 'living') return null;
  return s;
}

describe('奈落マッチ速報：生活棟の 18:00〜19:00', () => {
  it('自由時間の間、参加者は動かず、脱落は 19:00 の確定まで反映しない。保存・再開しても同じ結果で確定する', async () => {
    let watched = 0;
    let checked = 0;
    let others = 0, othersCame = 0, ros = 0, rosCame = 0;
    // 8 種まで見る
    for (let seed = 1; seed <= 12 && checked < 8; seed++) {
      const s = await livingDay1(seed * 17 + 3);
      if (!s) continue;
      checked++;
      const id = prisonMatchId(s, 1)!;
      const prisoners = aliveIds(s).filter((p) => s.actors[p].house === 'prison');
      s.match = newSlot(s, id, prisoners, 'prison');
      s.broadcast = await recordBroadcast(s, s.match, () => '');
      const expected = [...s.broadcast.ranking];
      s.phase = 'watch';
      s.phaseLeft = phaseDuration('watch');
      const pos = prisoners.map((p) => JSON.stringify(s.actors[p].pos));
      // 30 分進めて保存・再開
      fastForward(s, phaseDuration('watch') / 2);
      s.phaseLeft -= phaseDuration('watch') / 2;
      expect(clockMinutes(s)).toBeCloseTo(CLOCK.prison + 30, 0);
      // 見ている人はソファと脇に散らばる（スクリーンのすぐ前に一列に並ばない）。ソファは 4 人までで、主人公の席を残す（2026-12-26 本人）
      const see = aliveIds(s).map((p) => s.actors[p]).filter((a) => a.goal?.note === 'watching');
      const sat = see.filter((a) => a.seat);
      expect(sat.every((a) => isWatchSeat(a.seat!.id))).toBe(true);
      expect(sat.length).toBeLessThanOrEqual(WATCH_SEATED_MAX);
      if (see.length >= 3) expect(sat.length, '座って見る人がいる').toBeGreaterThan(0);
      expect(see.filter((a) => !a.seat && a.pos.y <= 7 && a.pos.x >= 31 && a.pos.x <= 45).map((a) => `${a.id} ${a.pos.x},${a.pos.y}`)).toEqual([]);
      expect(new Set(see.map((a) => `${a.pos.x},${a.pos.y}`)).size).toBe(see.length);
      // 台詞は一度に 1 人（2 人の掛け合いは、1 人目が消えてから 2 人目）
      const talking = see.filter((a) => a.bubble && a.bubble.until > s.simTime && (a.bubble.from ?? 0) <= s.simTime);
      expect(talking.filter((a) => !['…', '！', '🔍', '🤝', '🍽'].includes(a.bubble!.text)).map((a) => `${a.id} ${a.bubble!.text}`).slice(1)).toEqual([]);
      expect(saveGame(s)).toBe(true);
      const t = loadGame()!.state;
      expect(t.broadcast?.ranking).toEqual(expected);
      fastForward(t, phaseDuration('watch') / 2);
      // 参加者は会場から動かない。まだ誰も脱落していない
      expect(prisoners.map((p) => JSON.stringify(t.actors[p].pos))).toEqual(pos);
      expect(aliveIds(t).length).toBe(aliveIds(s).length);
      // 生活棟の人がモニターの前に集まったか（任意。数える）
      watched += Object.keys(t.flags).filter((k) => k.startsWith('bcw:')).length;
      // 生活棟の人は基本みんな見に来る。ロザリーだけあまり来ない（2026-12-05 本人）
      for (const p of aliveIds(t)) {
        if (p === 'hero' || t.actors[p].house !== 'living') continue;
        const came = !!t.flags[`bcw:${t.day}:${p}`];
        if (p === 'npc_11_kisaragi') { ros += 1; rosCame += came ? 1 : 0; } else { others += 1; othersCame += came ? 1 : 0; }
      }
      const b = settleBroadcast(t)!;
      expect(b.ranking).toEqual(expected);
      const out = expected[expected.length - 1];
      expect(t.actors[out].alive).toBe(false);
      expect(t.today.prisonRanking).toEqual(expected);
      expect(t.broadcast).toBeUndefined();
      expect(t.match).toBeNull();
    }
    expect(checked).toBeGreaterThan(0);
    expect(watched, '観戦に来た NPC がいる').toBeGreaterThan(0);
    expect(othersCame / others, `生活棟の ${others} 人中 ${othersCame} 人`).toBeGreaterThan(0.7);
    if (ros) expect(rosCame / ros).toBeLessThan(0.5);
  }, 120_000);

  it('NPC の一言はモニターに出ている内容だけを話題にする（最終結果の前に最下位の名前を言わない）', async () => {
    const s = freshState(9);
    const slot = newSlot(s, 'p02', ['n01', 'n02', 'n03'], 'prison');
    s.broadcast = await recordBroadcast(s, slot, () => '');
    const last = s.broadcast.ranking[2];
    const tr = (k: string, v?: Record<string, string | number>) => `${k}${v ? JSON.stringify(v) : ''}`;
    for (let m = CLOCK.prison; m < BC_TIME.final; m += 1) {
      for (let i = 0; i < 5; i++) {
        const line = watchLine(s, m, (xs) => xs[i % xs.length], (id) => id, tr);
        expect(line.startsWith('bc.say.final')).toBe(false);
      }
    }
    const fin = watchLine(s, BC_TIME.final, (xs) => xs[1], (id) => id, tr);
    expect(fin).toContain(last);
  });
});

describe('結末画面・掲示板：救いの鍵の入れ替え後の名前', () => {
  it('「奈落棟：」の一覧が救済後の顔ぶれになる（古いセーブの記録も表示の時に直す）', () => {
    const s = freshState(4);
    applyMainResult(s, aliveIds(s), {});
    const r = startRescueDay(s)!;
    const { prison, lowestLiving } = provisional(s);
    const saved = prison[0];
    applyRescue(s, r.order[0], saved);
    const line = s.board.find((b) => b.text.includes('奈落棟：'))!.text;
    expect(line).toContain(nameOf(s, lowestLiving!));
    expect(line.split('奈落棟：')[1].split('、')).not.toContain(nameOf(s, saved));
    // 古いセーブ：一覧が救済前のまま残っている
    const old = line.replace(nameOf(s, lowestLiving!), nameOf(s, saved));
    s.board = s.board.map((b) => (b.text === line ? { ...b, text: old } : b));
    expect(boardTexts(s).find((b) => b.text.includes('奈落棟：'))!.text).toBe(line);
  });

  it('入れ替えは一覧の名前だけ（他の文や、すでに入れ替え済みの文は変えない）', () => {
    expect(swapPrisonName('DAY1 クラウン・マッチ「M01」　奈落棟：甲、乙', '乙', '丙')).toBe('DAY1 クラウン・マッチ「M01」　奈落棟：甲、丙');
    expect(swapPrisonName('DAY1 脱落：乙', '乙', '丙')).toBe('DAY1 脱落：乙');
    expect(swapPrisonName('奈落棟：甲、丙', '乙', '丙')).toBe('奈落棟：甲、丙');
  });
});
