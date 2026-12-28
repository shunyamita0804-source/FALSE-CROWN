import { describe, expect, it } from 'vitest';
import { autoAdvance } from '../src/core/autoplay';
import {
  LATE_WINDOW, answerDuel, answerNote, answerTable, answerWait, arriveLine, ateBefore, lateBand, lateDone, lateDue, lateHeld, lateHold, lateLines, latePlan, lateReserved, noteGreeter, noteSender, seatOrder, shareFinal, tableAsks, wingMates, type LateKind, type LatePlan,
} from '../src/core/lateNights';
import { todaysTrouble, troubledNpc } from '../src/core/lifeScenes';
import { friendOf } from '../src/core/friendship';
import { finishEve } from '../src/core/lifeLate';
import { aliveNpcs, newGame } from '../src/core/state';
import { confCandidates, confQuestions, dayCandidates, heroBand, heroMedalBand, hlTexts, highlightsFor, medalRowsFor, missCandidates, npcConfessions, rankEdge, rankingFor, recordConfession, tvOf, TV_DATA } from '../src/core/tvshow';
import { npcConfessLines } from '../src/core/tvConfess';
import { lettersFor } from '../src/core/tvViewers';
import late from '../src/data/late_nights.json';
import { POOL_NPCS, type NpcId } from '../src/data/characters';
import type { GameState, Phase } from '../src/core/types';

const at = async (day: number, phase: Phase, house: 'living' | 'prison', seed = 3): Promise<GameState> => {
  const s = newGame({ name: '太郎', gender: 'm', seed, castMode: 'random' });
  s.phase = 'morning';
  expect(await autoAdvance(s, day, phase, { free: false, keepHero: true })).toBe(true);
  if (s.actors.hero.house !== house) {
    const other = aliveNpcs(s).find((n) => s.actors[n].house === house);
    if (other) { s.actors[other].house = s.actors.hero.house; s.actors.hero.house = house; }
  }
  return s;
};

/** 今日の今、起きる場面の一覧 */
const plans = (s: GameState): LatePlan[] => (Object.keys(LATE_WINDOW) as LateKind[]).map((k) => latePlan(s, k)).filter((p): p is LatePlan => !!p);

describe('終盤の1対1：台詞', () => {
  it('抽選に出る全員に、すべての場面の台詞がある（空・1つの箱に長すぎる文が無い）', () => {
    for (const { id } of POOL_NPCS) expect(lateLines(id as NpcId), id).toBeTruthy();
    for (const id of Object.keys(late.people)) {
      const l = lateLines(id as NpcId)!;
      const all: string[] = [];
      const walk = (x: unknown): void => { if (typeof x === 'string') all.push(x); else if (x && typeof x === 'object') Object.values(x).forEach(walk); };
      walk(l);
      expect(all.length, id).toBe(24);
      for (const t of all) { expect(t.length, `${id}: ${t}`).toBeGreaterThan(3); for (const m of t.matchAll(/\{(\w+)\}/g)) expect(['player', 'chan', 'game', 'kun', 'san'], t).toContain(m[1]); }
    }
    expect(Object.keys(late.people).length).toBe(22);
  });
});

describe('終盤の1対1：人数と時刻', () => {
  it('DAY9・10 のどちらの棟でも、午後か夜に何か1つは起きる', async () => {
    for (const [day, phase, house, kinds] of [
      [9, 'house', 'prison', ['duel']], [10, 'house', 'prison', ['duel']], [10, 'house', 'living', ['wait', 'rooms']],
      [9, 'night', 'living', ['table', 'duo']], [9, 'night', 'prison', ['note', 'guardNight']], [10, 'morning', 'prison', ['guard', 'cells']],
    ] as const) {
      const s = await at(day, phase, house);
      const plan = plans(s).map((p) => p.kind);
      expect(plan, `DAY${day} ${phase} ${house}`).toEqual(kinds);
      const w = LATE_WINDOW[kinds[0]];
      expect(lateDue(s, w.from)?.kind).toBe(kinds[0]);
      expect(lateDue(s, w.from - 5)).toBeNull();
      expect(lateHold(s, w.from - 60)?.at).toBe(w.from);
      lateHeld(s, kinds[0]);
      // 2つ目が相手のいる場面（二人の勝負）なら、そこでも1回止まる
      const next = (kinds as readonly LateKind[]).find((k) => k === 'duo');
      expect(lateHold(s, w.from - 60)?.kind).toBe(next);
      // 2つ目からの1人の場面は、時刻が離れていて、「時間を進める」を止めない
      for (const k of kinds.slice(1)) { expect(LATE_WINDOW[k].from).toBeGreaterThanOrEqual(w.from + 60); expect(lateDue(s, LATE_WINDOW[k].from)?.kind).toBe(k); }
      kinds.forEach((k) => lateDone(s, k));
      expect(plans(s)).toEqual([]);
    }
  }, 120_000);
  it('決勝前夜は、奈落棟に残った人が生活棟へ上がり、夕食と消灯前の2回話す', async () => {
    for (const house of ['living', 'prison'] as const) {
      const s = await at(10, 'night', house);
      expect(wingMates(s)).toEqual([]);
      const up = shareFinal(s);
      const npc = aliveNpcs(s)[0];
      expect(up).toBe(house === 'prison' ? 'hero' : npc);
      expect([s.actors.hero.house, s.actors[npc].house]).toEqual(['living', 'living']);
      expect(wingMates(s)).toEqual([npc]);
      expect(plans(s).map((p) => p.kind)).toEqual(['seats', 'eve']);
      // 生活棟で待っていて、まだ何も答えていない夜は、上がってきた人の一言は出ない
      expect(!!arriveLine(s, npc, up!)).toBe(house === 'prison');
      const seats = seatOrder(s);
      expect(seats.length).toBe(12);
      expect(seats.filter((x) => x.day === null).map((x) => x.id).sort()).toEqual(['hero', npc].sort());
      expect(seats.filter((x) => x.day !== null).map((x) => x.day)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      finishEve(s, npc, 'shake');
      lateDone(s, 'seats');
      expect(plans(s)).toEqual([]);
    }
  }, 120_000);
  it('1対1の場面の前と間は、相手を別の出来事で待たせない', async () => {
    const s = await at(9, 'night', 'living');
    expect(lateReserved(s, LATE_WINDOW.table.from - 30)).toBe(false);
    expect(lateReserved(s, LATE_WINDOW.table.from - 10)).toBe(true);
    expect(lateReserved(s, LATE_WINDOW.table.from + 30)).toBe(true);
    lateDone(s, 'table');
    expect(lateReserved(s, LATE_WINDOW.table.from + 30)).toBe(false);
  }, 60_000);
  it('5人以上いる日は、どの場面も起きない', async () => {
    const s = await at(7, 'night', 'living');
    expect(plans(s)).toEqual([]);
  }, 60_000);
});

describe('終盤の1対1：効き目', () => {
  it('答えで友好度や尊敬が少し動き、同じ場面は1回だけ', async () => {
    const s = await at(9, 'night', 'living');
    const npc = wingMates(s)[0];
    const f = friendOf(s, npc);
    const asks = tableAsks(s, npc);
    expect(asks).toContain('rest');
    answerTable(s, npc, 'rest', 'table');
    expect(friendOf(s, npc)).toBeGreaterThanOrEqual(f);
    expect(ateBefore(s, npc)).toBe(true);
    // 前夜にもう聞いた話は、決勝前夜には出ない
    expect(tableAsks(s, npc)).not.toContain('rest');
    expect(['lo', 'hi']).toContain(lateBand(s, npc));
    expect(plans(s).map((p) => p.kind)).toEqual(['duo']); // 夕食は済んで、夜の二人の勝負だけが残る
  }, 60_000);
  it('紙をくれた人は、翌日の合流で一度だけ先に声をかけてくる', async () => {
    const s = await at(9, 'night', 'prison');
    const npc = noteSender(s)!;
    expect(s.actors[npc].alive).toBe(true);
    answerNote(s, npc, 'thanks');
    expect(noteGreeter(s)).toBeNull();
    s.day = 10;
    expect(noteGreeter(s)).toEqual({ npc, text: lateLines(npc)!.note.thanks });
    expect(noteGreeter(s)).toBeNull();
  }, 60_000);
  it('誰に上がってきてほしいと答えたかで、上がってきた人の一言が変わる', async () => {
    const s = await at(10, 'night', 'living');
    const npc = aliveNpcs(s)[0], l = lateLines(npc)!;
    answerWait(s, npc);
    expect(arriveLine(s, npc, npc)).toBe(l.arrive.wish);
    answerWait(s, 'npc_99' as NpcId);
    expect(arriveLine(s, npc, npc)).toBe(l.arrive.other);
    answerWait(s, 'any');
    expect(arriveLine(s, npc, npc)).toBe(l.arrive.any);
    expect(arriveLine(s, npc, 'hero')).toBe(l.up);
  }, 60_000);
  it('奈落棟の午後の答えは、記録に残って二度は起きない', async () => {
    const s = await at(9, 'house', 'prison');
    const p = plans(s)[0];
    answerDuel(s, p.npc!, 'plain');
    expect(plans(s)).toEqual([]);
  }, 60_000);
  it('生活棟に残った NPC が1人だけの夜は、困りごとで自室にこもらない', async () => {
    const s = await at(9, 'night', 'living');
    expect(todaysTrouble(s, (n) => `room_${n}`)).toBeUndefined();
    expect(troubledNpc(s)).toBeNull();
  }, 60_000);
});

describe('終盤の朝の番組と告白部屋', () => {
  it('告白部屋は、残りの人数にかかわらず問いが1つ以上あり、選択肢が1つだけの問いが無い', async () => {
    for (const [day, house] of [[8, 'living'], [8, 'prison'], [9, 'living'], [9, 'prison'], [10, 'living'], [10, 'prison']] as const) {
      const s = await at(day, 'night', house);
      if (day === 10) shareFinal(s);
      const q = confQuestions(s);
      const n = confCandidates(s).length;
      expect(q.length, `DAY${day} ${house}`).toBeGreaterThanOrEqual(2);
      for (const k of q) if (['trust', 'rival', 'wary', 'love'].includes(k)) expect(n, `${k}`).toBeGreaterThanOrEqual(2);
      if (day === 10) expect(q).toContain('eve');
      if (q.includes('miss')) expect(missCandidates(s).length).toBeGreaterThan(1);
      if (q.includes('day')) expect(dayCandidates(s).length).toBeGreaterThan(1);
    }
  }, 120_000);
  it('去った人・忘れられない日は、続けて同じ事を聞かない', async () => {
    const s = await at(9, 'night', 'prison');
    const a = confQuestions(s)[0];
    tvOf(s).conf[8] = [{ kind: a }];
    expect(confQuestions(s)[0]).not.toBe(a);
  }, 60_000);
  it('決勝の朝は、主人公と相手の前夜の言葉が両方流れる', async () => {
    const s = await at(10, 'night', 'living');
    shareFinal(s);
    const npc = aliveNpcs(s)[0];
    recordConfession(s, [{ kind: 'day', day: 3 }, { kind: 'eve', who: npc, stance: 'strong' }]);
    npcConfessions(s);
    s.day = 11;
    const hls = highlightsFor(s);
    expect(hls.map((h) => h.kind)).toEqual(expect.arrayContaining(['confDay', 'confEve', 'npcConfFinal']));
    expect(hlTexts(s, hls.find((h) => h.kind === 'confEve')!).telop).toContain('手加減しない');
    expect(npcConfessLines(s, hls.find((h) => h.kind === 'npcConfFinal')!)[0].t).toBe(lateLines(npc)!.cam);
    expect(hls.find((h) => h.kind === 'confDay')!.game).toBeTruthy();
    for (const l of lettersFor(s, hls)) expect(l.topic).not.toBe('heroGeneric');
  }, 60_000);
  it('順位の「上位」「下位」は、残りの人数に合わせて狭くなる', async () => {
    expect([12, 7, 6, 5, 4, 3, 2].map(rankEdge)).toEqual([3, 3, 2, 2, 1, 1, 1]);
    const s = await at(10, 'morning', 'living');
    const rows = rankingFor(s);
    expect(rows.length).toBe(3);
    const r = rows.findIndex((x) => x.id === 'hero');
    expect(heroBand(rows)).toBe((['top', 'mid', 'low'] as const)[r]);
    const m = medalRowsFor(s);
    expect(['first', 'mid', 'low']).toContain(heroMedalBand(m));
    for (const n of ['4', '3', '2'] as const) for (const k of ['open', 'rankIntro', 'lowest', 'close'] as const) expect(TV_DATA.show.few[n][k].length).toBeGreaterThan(0);
  }, 60_000);
});
