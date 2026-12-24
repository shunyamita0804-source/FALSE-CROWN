import { describe, expect, it } from 'vitest';
import {
  AFTER, aLine, afterOf, afterPerson, applyReaction, finishBars, giftContext, heroHabit, makePledge, mournOf, nightMood, noteCoop, noteHeroGate, noteMate, reactionOpen,
  practice, reactionChoices, reactionFor, recordMainAftermath, recordPrisonAftermath, visitCandidate, walkLine,
} from '../src/core/aftermath';
import {
  avoidsLowSeat, conditionOf, conditionSpeed, followTrouble, followable, scenesOf, solveTrouble,
} from '../src/core/lifeScenes';
import { consumePledges } from '../src/npc/negotiation';
import { canEnter, wingBlocked } from '../src/world/access';
import { eliminate } from '../src/core/tournament';
import { FRIEND, friendOf } from '../src/core/friendship';
import { takeCinRemark } from '../src/core/cin_social';
import { applyLsSocial } from '../src/core/match_social';
import type { LsState } from '../src/matches/ls';
import { rel } from '../src/core/state';
import { NPC_IDS, type NpcId } from '../src/data/characters';
import afterJson from '../src/data/life_after.json';
import { freshState } from './helpers';
import type { GameState } from '../src/core/types';

const tr = (k: string) => k;
const A = 'npc_06_kiryu' as NpcId; // マイク（くだけた口調）
const B = 'npc_03_kurose' as NpcId; // ココ（敬語）
const C = 'npc_08_dojima' as NpcId;

function day2(seed = 1): GameState {
  const s = freshState(seed);
  s.day = 2;
  s.phase = 'reward';
  for (const n of NPC_IDS) s.actors[n].house = 'living';
  s.actors.hero.house = 'living';
  return s;
}

describe('台詞データ', () => {
  it('全部の台詞に 5 つの口調があり、全員分の人物データ（呟き・癖・身の上）がある', () => {
    const d = afterJson as unknown as { lines: Record<string, string[]>; people: Record<string, { quote: string; habit: string; frags: string[]; walk: Record<string, string> }> };
    for (const [k, row] of Object.entries(d.lines)) {
      expect(row.length, k).toBe(5);
      for (const x of row) expect(x.length, k).toBeGreaterThan(0);
    }
    for (const n of NPC_IDS) {
      const p = afterPerson(n)!;
      expect(p, n).toBeTruthy();
      expect(p.quote && p.habit && p.walk.prison && p.walk.again && p.walk.living, n).toBeTruthy();
      expect(p.frags.length, n).toBeGreaterThanOrEqual(2);
    }
  });

  it('話し手の口調で台詞が変わる', () => {
    expect(aLine('tb.open.excuse', A)).not.toBe(aLine('tb.open.excuse', B));
  });
});

describe('競技の出来事の記録と反応', () => {
  it('約束を破った人は、主人公に一度だけ反応する（同じ出来事に二度反応しない）', () => {
    const s = day2();
    noteCoop(s, { key: 'g1', match: 'ゲート', a: A, b: 'hero', kind: 'broke', breaker: A, paid: 2 });
    recordMainAftermath(s, 'ゲート');
    expect(recordMainAftermath(s, 'ゲート')).toEqual([]); // 2 回目は何も作らない
    expect(afterOf(s).haps.filter((h) => h.kind === 'broke').length).toBe(1);
    const r = reactionFor(s, A)!;
    expect(r.role).toBe('theyBroke');
    const ids = reactionChoices(s, r, tr).map((c) => c.id);
    expect(ids).toEqual(['forgive', 'compensate', 'distance', 'expose']);
    applyReaction(s, r, 'forgive');
    expect(reactionFor(s, A)?.role).not.toBe('theyBroke');
    // ゲートの一言とも重ならない
    expect(s.flags[`gateRemark:${A}`]).toBeTruthy();
  });

  it('裏切りの直後「みんなに言う」：同じ棟の人の、破った人への信用が下がり、破った人は主人公を恨む', () => {
    const s = day2();
    noteCoop(s, { key: 'g1', match: 'ゲート', a: A, b: 'hero', kind: 'broke', breaker: A, paid: 2 });
    recordMainAftermath(s, 'ゲート');
    const r = reactionFor(s, A)!;
    const other = NPC_IDS.find((n) => n !== A)!;
    const before = rel(s, other, A).trust;
    const hostile = rel(s, A, 'hero').hostility;
    const res = applyReaction(s, r, 'expose');
    expect(res.lines.length).toBe(1);
    expect(res.note?.key).toBe('after.note.exposed');
    expect(rel(s, other, A).trust).toBeLessThan(before);
    expect(rel(s, A, 'hero').hostility).toBeGreaterThan(hostile);
    expect(Number(s.flags[`distance:${A}`])).toBe(s.day + 1);
    // 別の棟の人には届かない。聞かせる相手がいなければ選べない
    const s2 = day2(2);
    for (const n of NPC_IDS) s2.actors[n].house = n === A ? 'living' : 'prison';
    noteCoop(s2, { key: 'g1', match: 'ゲート', a: A, b: 'hero', kind: 'broke', breaker: A, paid: 2 });
    recordMainAftermath(s2, 'ゲート');
    expect(reactionChoices(s2, reactionFor(s2, A)!, tr).map((c) => c.id)).not.toContain('expose');
  });

  it('協力したのに片方だけ奈落棟：助けられた側が次の協力を申し出る', () => {
    const s = day2();
    s.actors.hero.house = 'prison';
    noteCoop(s, { key: 'g2', match: 'ゲート', a: A, b: 'hero', kind: 'kept', paid: 0 });
    recordMainAftermath(s);
    const r = reactionFor(s, A)!;
    expect(r.role).toBe('helpedBy');
    const res = applyReaction(s, r, 'trust');
    expect(res.note?.key).toBe('after.note.pledge');
    expect(s.deals.some((d) => d.kind === 'pledge' && d.from === A && d.to === 'hero' && d.startsDay === 3)).toBe(true);
  });

  it('NPC 同士の約束破りは当人たちが応じ、関係に残る。居合わせない人は反応しない', () => {
    const s = day2();
    noteCoop(s, { key: 'g3', match: 'ゲート', a: A, b: B, kind: 'broke', breaker: A, paid: 0 });
    const before = { ...rel(s, B, A) };
    recordMainAftermath(s);
    const pick = afterOf(s).picks[`broke:2:${A}:${B}`];
    expect(pick).toMatch(/^(refund|excuse|defiant)\/(forgive|compensate|distance)$/);
    const after = rel(s, B, A);
    expect(JSON.stringify(after)).not.toBe(JSON.stringify(before));
    // 主人公は当事者ではないので、どちらからも約束破りの反応は来ない
    for (const n of [A, B, C]) expect(['theyBroke', 'heroBroke']).not.toContain(reactionFor(s, n)?.role);
  });

  it('救いの鍵：救われた人と、代わりに奈落棟へ回された人が別々に反応する', () => {
    const s = day2();
    s.today.rescueDay = { order: [], acted: [], uses: [{ holder: 'hero', target: A, swapped: B }], saved: [], declined: {}, done: true } as never;
    recordMainAftermath(s);
    expect(reactionFor(s, A)?.role).toBe('savedByHero');
    expect(reactionFor(s, B)?.role).toBe('swappedByHero');
  });

  it('奈落マッチを生き残った親しい人に、励ます・競技の話を聞く・そっとする', () => {
    const s = day2();
    s.day = 2;
    (s.friend ??= {})[A] = 40;
    s.today.prisonRanking = [A, C];
    recordPrisonAftermath(s, C);
    s.day = 3;
    const r = reactionFor(s, A)!;
    expect(r.role).toBe('survivor');
    expect(reactionChoices(s, r, tr).map((c) => c.id)).toEqual(['cheer', 'listen', 'quiet']);
  });

  it('結果発表の後に結んだ約束は、その日の奈落マッチでは使い終えない（翌日から）', () => {
    const s = day2();
    const d = makePledge(s, A, 'hero', '');
    consumePledges(s, [A, 'hero']);
    expect(d.status).toBe('active');
    s.day = 3;
    consumePledges(s, [A, 'hero']);
    expect(d.status).toBe('expired');
  });

  it('保存して読み込み直しても、済んだ反応は戻らない', () => {
    const s = day2();
    noteCoop(s, { key: 'g4', match: 'ゲート', a: A, b: 'hero', kind: 'broke', breaker: A, paid: 1 });
    recordMainAftermath(s);
    applyReaction(s, reactionFor(s, A)!, 'distance');
    const s2 = JSON.parse(JSON.stringify(s)) as GameState;
    expect(reactionFor(s2, A)?.role).not.toBe('theyBroke');
    expect(afterOf(s2).haps.length).toBe(afterOf(s).haps.length);
  });
});

describe('棟の分離（2026-12-01 本人の決定）', () => {
  it('奈落棟の人は、競技の時間以外は生活棟に入れない。主人公は管理人に止められる', () => {
    const s = day2();
    s.phase = 'house';
    s.actors.hero.house = 'prison';
    expect(canEnter(s, 'hero', 'dining')).toBe(false);
    expect(wingBlocked(s, 'dining')).toBe('prison');
    s.actors.hero.house = 'living';
    expect(wingBlocked(s, 'dining')).toBe(null);
  });

  it('棟へ歩く呟き：奈落棟が 2 回目なら「また」の方', () => {
    const s = day2();
    s.actors[A].house = 'prison';
    expect(walkLine(s, A)).toBe(afterPerson(A)!.walk.prison);
    s.history.push({ prisonRanking: [A] } as never);
    expect(walkLine(s, A)).toBe(afterPerson(A)!.walk.again);
  });
});

describe('奈落棟の出来事', () => {
  it('練習ではお互いの癖だけを知る。主人公の癖は実際の選び方から', () => {
    const s = day2();
    for (let i = 0; i < 4; i++) noteHeroGate(s, 'white');
    expect(heroHabit(s, tr)).toBe('after.habit.white');
    const r = practice(s, A, '白に寄りがち');
    expect(r.theirs).toBe(afterPerson(A)!.habit);
    const mine = Object.keys(s.actors[A].knows).map((id) => s.infos[id]).find((i) => i?.tags.includes('habit'));
    expect(mine?.about).toContain('hero');
  });

  it('格子越しの夜話：敗因を話すと相手が弱みを知る', () => {
    const s = day2();
    expect(finishBars(s, A, 'share')).toBe('share');
    expect(Object.keys(s.actors[A].knows).map((id) => s.infos[id]).some((i) => i?.tags.includes('weakness'))).toBe(true);
  });
});

describe('夜・差し入れ・脱落の後', () => {
  it('同じ品を何度も渡すと効きが落ちる（作業にしない）', () => {
    const s = day2();
    const a = giftContext(s, A, 'tea' as never).scale;
    const b = giftContext(s, A, 'tea' as never).scale;
    const c = giftContext(s, A, 'tea' as never).scale;
    expect(a).toBeGreaterThan(b);
    expect(b).toBeGreaterThanOrEqual(c);
  });

  it('その日に助けた人の部屋を訪ねると、お礼の夜になる', () => {
    const s = day2();
    s.today.rescueDay = { order: [], acted: [], uses: [{ holder: 'hero', target: A, swapped: A }], saved: [], declined: {}, done: true } as never;
    recordMainAftermath(s);
    expect(nightMood(s, A)?.kind).toBe('thanks');
  });

  it('親しい人が脱落した翌日、その人はいつもと別の場所で過ごす', () => {
    const s = day2();
    s.actors[B].rel[C] = { ...s.actors[B].rel[C], like: 90 };
    eliminate(s, C);
    s.day = 3;
    expect(mournOf(s)?.gone).toBe(C);
  });

  it('奈落棟の主人公の部屋には、誰も訪ねてこない', () => {
    const s = day2();
    s.actors.hero.house = 'prison';
    expect(visitCandidate(s)).toBeNull();
  });
});

describe('困りごとの助け方', () => {
  it('断っても減点はなく、翌日まで後で気にかけられる。片付くまで腰の具合が動きと席に出る', () => {
    const s = day2();
    s.phase = 'house';
    scenesOf(s).trouble = { day: s.day, npc: C, room: 'dining' };
    expect(conditionSpeed(s, C)).toBeLessThan(1);
    expect(avoidsLowSeat(s, C)).toBe(true);
    const f0 = friendOf(s, C);
    expect(solveTrouble(s, C, 'declined', [])).toBe(0);
    expect(friendOf(s, C)).toBe(f0);
    expect(conditionOf(s, C)).toBeTruthy(); // 断った日は、まだ腰が痛い
    expect(followable(s, C)).toBe(true);
    followTrouble(s, C);
    expect(followable(s, C)).toBe(false);
    expect(friendOf(s, C)).toBeGreaterThan(f0);
    expect(friendOf(s, C)).toBeLessThanOrEqual(f0 + 4); // 2026-12-23 本人：出来事でも 1〜2 ずつ動く（1 日 4 まで）
  });

  it('人に聞くと、困っていた人と聞かれた人の間に接点ができる', () => {
    const s = day2();
    scenesOf(s).trouble = { day: s.day, npc: C, room: 'dining' };
    const before = rel(s, C, A).like;
    solveTrouble(s, C, 'asked', [A]);
    expect(rel(s, C, A).like).toBeGreaterThan(before);
    expect(conditionOf(s, C)).toBeNull();
  });

  it('調整値は仮の値として一か所にある', () => {
    expect(AFTER.giftRepeat[0]).toBe(1);
  });
});

describe('組んだ相手と 2 人とも生活棟に残った（2026-12-24 本人）', () => {
  it('帰って最初の一言がお礼になり、友好度 +2。同じ試合では 1 回だけ', () => {
    const s = day2(); s.friend![A] = 0;
    noteCoop(s, { key: 'm1', match: 'ゲート', a: A, b: 'hero', kind: 'kept', paid: 0 });
    noteMate(s, A, 'call'); noteMate(s, A, 'mate');
    s.flags[`gatePromise:${A}`] = 'kept';
    recordMainAftermath(s, 'クラウン・ゲート');
    const r = reactionFor(s, A)!;
    expect(r.role).toBe('mates');
    expect(reactionOpen(s, r)[0].t).toContain('判断');
    expect(reactionOpen(s, r)[0].t).toContain('ゲート');
    expect(reactionChoices(s, r, tr)).toEqual([]);
    applyReaction(s, r, null);
    expect(friendOf(s, A)).toBe(FRIEND.gain.mate);
    expect(s.flags[`gateRemark:${A}`]).toBe(true); // 同じお礼を続けて言わない
    expect(reactionFor(s, A)).toBeNull();
  });
  it('どちらかが奈落棟・約束を破った・救いの鍵の話がある時は出さない。夜を越したら出さない', () => {
    const mk = (f: (s: GameState) => void) => { const s = day2(); noteMate(s, A, 'thanks', 'x'); f(s); recordMainAftermath(s, 'x'); return s; };
    const roles = (s: GameState) => afterOf(s).haps.map((h) => h.kind);
    expect(roles(mk(() => {}))).toEqual(['mates']);
    expect(roles(mk((s) => { s.actors[A].house = 'prison'; }))).toEqual([]);
    expect(roles(mk((s) => { s.actors.hero.house = 'prison'; }))).toEqual([]);
    expect(roles(mk((s) => noteCoop(s, { key: 'k', match: 'x', a: A, b: 'hero', kind: 'broke', breaker: 'hero', paid: 0 })))).toEqual(['broke']);
    const s = mk(() => {}); s.day += 1;
    expect(reactionFor(s, A)?.role).not.toBe('mates');
  });
  it('主人公が救いの鍵で残った日は、「おかげで二人とも残れた」と言わない', () => {
    const say = (saved: boolean) => {
      const s = day2(); noteMate(s, A, 'thanks', 'カンパニー'); recordMainAftermath(s, 'カンパニー');
      if (saved) { const h = afterOf(s).haps[0]; afterOf(s).haps.push({ ...h, id: `${h.id}:saved`, kind: 'rescued', a: 'npc_05_shiraishi', b: 'hero' }); }
      return reactionOpen(s, reactionFor(s, A)!)[0].t;
    };
    expect(say(false)).toMatch(/とも/);
    expect(say(true)).not.toMatch(/とも/);
  });
  it('続けて残れた日は、もう 1 つの言い方になる', () => {
    const s = day2(); const say: string[] = [];
    for (let i = 0; i < 2; i++) { noteMate(s, A, 'thanks', 'x'); recordMainAftermath(s, 'x'); const r = reactionFor(s, A)!; say.push(reactionOpen(s, r)[0].t); applyReaction(s, r, null); s.day += 1; }
    expect(say[0]).not.toBe(say[1]);
  });
  it('サバイバル：主人公が分けた相手はお礼、同じチームなだけの相手は労い、破った相手は無し', () => {
    const s = day2();
    const ls = { phase: 'done', teams: [{ ids: ['hero', A, B, C] }], p: Object.fromEntries(['hero', A, B, C].map((x) => [x, { alive: true }])),
      debts: [{ stage: 0, from: 'hero', to: A, kind: 'gave', n: 1 }, { stage: 0, from: 'hero', to: C, kind: 'pactBroken' }] } as unknown as LsState;
    applyLsSocial(s, ls);
    expect(afterOf(s).mates!.map((m) => [m.npc, m.how])).toEqual([[A, 'thanks'], [B, 'mate']]);
  });
  it('インサイト：教え合った一言が控えている人は、その一言で友好度が入る', () => {
    const s = day2(); s.friend![A] = 0;
    noteMate(s, A, 'thanks', 'x'); s.flags[`cinRemark:${A}`] = `${s.day}|heroHelped|any|answer`;
    recordMainAftermath(s, 'x');
    expect(reactionFor(s, A)).toBeNull();
    takeCinRemark(s, A);
    expect(friendOf(s, A)).toBe(FRIEND.gain.mate);
  });
});
