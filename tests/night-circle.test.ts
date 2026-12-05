import { describe, expect, it } from 'vitest';
import { CLOCK } from '../src/core/clock';
import { aliveNpcs } from '../src/core/state';
import { startMorning } from '../src/core/tournament';
import { NPC_IDS, type NpcId } from '../src/data/characters';
import { fastForward } from '../src/npc/brain';
import { placeIn } from '../src/world/sim';
import { homeOf } from '../src/world/rooms';
import { genderOf } from '../src/world/access';
import {
  CIRCLE, CIRCLE_FROM, CIRCLE_TO, byStyle, circleKindOf, dealHiLo, hiloRight, resolveHiLo, resolveTalk, talkPlan, visitFit, wearingNight,
} from '../src/core/nightCircle';
import { freshState } from './helpers';

/** 夜の自由時間の、ある時刻にする（night は 19:00 から消灯 24:00 まで） */
function atNight(seed: number, minute: number) {
  const s = freshState(seed);
  s.phase = 'morning';
  startMorning(s);
  s.phase = 'night';
  // 夜の残り時間はゲーム内 1 分 ＝ 1000（phaseDuration('night') は 19:00〜24:00 の 300 分）
  s.phaseLeft = (CLOCK.curfew - minute) * 1000;
  return s;
}

describe('部屋着の時間の小さな出来事（2026-12-05 本人「全て賛成」）', () => {
  it('輪ができるのは部屋着の時間（21:00〜消灯の 40 分前）', () => {
    expect(CIRCLE_FROM).toBe(21 * 60);
    expect(CIRCLE_TO).toBe(CLOCK.curfew - 40);
  });

  it('部屋着：シャワーを浴びて出てきた人だけ（時刻だけでは着替えない。2026-12-05 本人）。消灯後は全員、監獄棟の人は着替えない', () => {
    const s = atNight(3, 21 * 60 + 40);
    const [a, b] = aliveNpcs(s) as NpcId[];
    s.flags[`bathed:${s.day}:${a}`] = 1;
    expect(wearingNight(s, a)).toBe(true);
    expect(wearingNight(s, b)).toBe(false);
    s.phase = 'curfew';
    expect(wearingNight(s, b)).toBe(true);
    s.actors[b].house = 'prison';
    expect(wearingNight(s, b)).toBe(false);
  });

  it('部屋：生活棟はリビング＝話の輪・遊戯室＝ハイ＆ロー、監獄棟は共同牢の食卓だけ', () => {
    const s = atNight(4, 22 * 60);
    expect(circleKindOf(s, 'dining')).toBe('lounge');
    expect(circleKindOf(s, 'game_room')).toBe('cards');
    expect(circleKindOf(s, 'prison_cells')).toBe(null);
    s.actors.hero.house = 'prison';
    expect(circleKindOf(s, 'prison_cells')).toBe('prison');
    expect(circleKindOf(s, 'dining')).toBe(null);
  });

  it('話題は顔ぶれと日で決まり、輪の外の人の話をする。聞いた話は手帳の情報に残る', () => {
    const s = atNight(5, 22 * 60);
    const members = aliveNpcs(s).slice(0, 3) as NpcId[];
    const p = talkPlan(s, 'lounge', members);
    expect(talkPlan(s, 'lounge', members)).toEqual(p);
    expect(members).toContain(p.a);
    expect(members).toContain(p.b);
    if (p.t) expect(members).not.toContain(p.t);
    const before = Object.keys(s.infos).length;
    resolveTalk(s, 'lounge', members, p, 'listen');
    expect(Object.keys(s.infos).length).toBe(before + 1);
    expect(s.flags[`circle:lounge:${s.day}`]).toBe(true);
  });

  it('台詞：全部の話し方に行があり、空の文が無い', () => {
    const s = atNight(6, 22 * 60);
    for (const id of NPC_IDS) {
      if (!s.actors[id]) continue;
      for (const m of [CIRCLE.cards.invite, CIRCLE.cards.win, CIRCLE.cards.lose, CIRCLE.visit.greet, CIRCLE.visit.bye, ...Object.values(CIRCLE.visit.reply),
        ...Object.values(CIRCLE.lounge.topics).flatMap((t) => [t.open, t.reply]), ...Object.values(CIRCLE.prison.topics).flatMap((t) => [t.open, t.reply])]) {
        expect(byStyle(s, m, id).length).toBeGreaterThan(4);
      }
    }
  });

  it('男性に「すっぴん」と言わせない', () => {
    const s = atNight(6, 22 * 60);
    for (const id of NPC_IDS) {
      if (!s.actors[id] || genderOf(s, id) !== 'm') continue;
      expect(byStyle(s, CIRCLE.visit.greet, id)).not.toContain('すっぴん');
    }
  });

  it('ハイ＆ロー：札は種で決まる。ピースは賭けた人どうしで動くだけ（合計は変わらない）', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = atNight(seed, 22 * 60);
      const players = aliveNpcs(s).slice(0, 3) as NpcId[];
      for (const n of players) s.actors[n].pieces = 3;
      const total = () => s.actors.hero.pieces + players.reduce((x, n) => x + s.actors[n].pieces, 0);
      const t0 = total();
      const deal = dealHiLo(s, 'cards', players);
      expect(dealHiLo(s, 'cards', players).cards).toEqual(deal.cards);
      const calls = [0, 1, 2].map((i) => deal.cards[i] <= 7);
      const r = resolveHiLo(s, 'cards', players, deal, calls, true);
      expect(total()).toBe(t0);
      expect(r.scores.get('hero')).toBe(calls.filter((h, i) => hiloRight(deal.cards, i, h)).length);
    }
  });

  it('監獄棟の夜：輪に加わって「全員で勝とう」と言うと団結が上がる', () => {
    const s = atNight(8, 22 * 60);
    s.actors.hero.house = 'prison';
    const members = aliveNpcs(s).slice(0, 3) as NpcId[];
    for (const n of members) s.actors[n].house = 'prison';
    s.wing = { unity: 40 } as typeof s.wing;
    const p = { ...talkPlan(s, 'prison', members), topic: 'rival' as const };
    resolveTalk(s, 'prison', members, p, 'agree');
    expect(s.wing!.unity).toBe(44);
  });

  it('個室の訪問：話題が相手に合えば仲が深まりやすい（どの人にも合う話題が 1 つはある）', () => {
    for (const id of NPC_IDS) expect(['match', 'tomorrow', 'small'].some((t) => visitFit(id, t as 'match'))).toBe(true);
  });

  it('NPC は部屋着の時間に、リビングのソファや遊戯室に集まる（消灯には全員が個室へ戻る）', () => {
    const s = atNight(14, 21 * 60);
    // 2 日目の夜：生活棟 8 人・監獄棟 3 人（主人公は生活棟）
    s.day = 2;
    const npcs = aliveNpcs(s);
    s.actors.hero.house = 'living';
    npcs.forEach((id, i) => { s.actors[id].house = i < 3 ? 'prison' : 'living'; });
    for (const id of npcs) { s.flags[`bathed:${s.day}:${id}`] = 1; s.flags[`sh:${s.day}:${id}`] = 1; s.flags[`shp:${s.day}:${id}`] = 1; placeIn(s, id, homeOf(s, id)); }
    let seen = 0;
    let prisonSeen = 0;
    const step = 1000;
    // 21:00 → 23:00（実時間の進みで）
    const until = s.phaseLeft - 120 * 1000;
    while (s.phaseLeft > until) {
      fastForward(s, Math.round(step / CLOCK.realRate));
      s.phaseLeft -= step;
      const n = aliveNpcs(s).filter((id) => ['dining', 'game_room'].includes(s.actors[id].pos.room) && s.actors[id].seat).length;
      seen = Math.max(seen, n);
      prisonSeen = Math.max(prisonSeen, aliveNpcs(s).filter((id) => s.actors[id].pos.room === 'prison_cells' && s.actors[id].seat).length);
    }
    if (seen < 3) throw new Error(aliveNpcs(s).map((id) => `${id}@${s.actors[id].pos.room}:${s.actors[id].goal?.kind}/${s.actors[id].goal?.note}:seat${!!s.actors[id].seat}:h${s.actors[id].house}`).join(' | '));
    expect(seen).toBeGreaterThanOrEqual(3);
    expect(prisonSeen).toBeGreaterThanOrEqual(2);
  });
});

describe('消灯前の訪問の出だし（2026-12-05 本人の実機指摘）', () => {
  it('友好度と「その夜もう部屋着を見たか」で台詞が変わる。人ごとの台詞が全員にある', async () => {
    const { visitGreet, sawNightKey, CIRCLE } = await import('../src/core/nightCircle');
    const { addFriend } = await import('../src/core/friendship');
    const s = atNight(5, 21 * 60 + 40);
    s.day = 3;
    const ids = aliveNpcs(s) as NpcId[];
    for (const id of ids) {
      const P = CIRCLE.visit.people[id];
      if (!P) continue;
      for (const k of ['low', 'mid', 'high', 'seenLow', 'seenHigh', 'deep']) expect(P[k as never], `${id} ${k}`).toBeTruthy();
      s.friend[id] = 5;
      const low = visitGreet(s, id);
      expect(low[0]).toBe(P.low);
      s.flags[sawNightKey(s, id)] = 1;
      expect(visitGreet(s, id)[0]).toBe(P.seenLow);
      for (let i = 0; i < 30; i++) addFriend(s, 'hero', id, 5, `t${i}`);
      const hi = visitGreet(s, id);
      expect(hi[0]).toBe(P.seenHigh);
      delete s.flags[sawNightKey(s, id)];
      expect(visitGreet(s, id)[0]).toBe(P.high);
    }
    // ロザリーの「特別なことよ？」は、もう部屋着を見た夜には出ない
    expect(Object.values(CIRCLE.visit.people.npc_11_kisaragi).join()).not.toMatch(/光栄に思いなさい/);
  });
  it('ココの出だしに「あ……あなた」の呼びかけがない', async () => {
    const { CIRCLE } = await import('../src/core/nightCircle');
    expect(Object.values(CIRCLE.visit.people.npc_03_kurose).join()).not.toMatch(/あ……あなた|あ、あなた/);
  });
});
