/**
 * 仲介（第三者を通した交渉。2026-12-28 本人、core/mediate.ts・core/mediatePact.ts・data/mediate.json）。台本の抜けと、頼める相手・通る決まり・約束を破った時の決まり。
 */
import { describe, expect, it } from 'vitest';
import {
  answerOpen, backers, BOAST, cantToday, checkOaths, closeErrand, condMedal, dropErrand, FEE, feeOf, jealousOf, medBlocked, MEDIATE, mediatedToday, medResult, medScore, medTargets, noteCant,
  noteHeroRefused, notePlea, noteRefused, openFor, planPlea, refusePlea, settleErrand, startErrand, takePlea, tidyMediate, tie,
} from '../src/core/mediate';
import { MEDIATE_DATA, medLines, medOf, type MedKey } from '../src/core/mediatePact';
import { afterDue } from '../src/core/afterline';
import { noteCoop } from '../src/core/aftermath';
import { joinAlliance, sameAlliance } from '../src/core/bonds';
import { CLOCK } from '../src/core/clock';
import { addFriend, friendOf } from '../src/core/friendship';
import { loverStore } from '../src/core/lover';
import { newGame, pledged, rel } from '../src/core/state';
import type { GameState } from '../src/core/types';
import { FINAL_DAY } from '../src/data/config';
import { NPC_BY_ID, POOL_IDS, setHeroGenderSource, type NpcId } from '../src/data/characters';
import { recordBetrayal } from '../src/npc/negotiation';
import { fixCalls } from '../src/npc/lineCtx';
import { placeIn } from '../src/world/sim';

const RICHARD = 'npc_04_mido' as NpcId, DANNY = 'npc_07_tachibana' as NpcId, HELENA = 'npc_15_helena' as NpcId, COCO = 'npc_03_kurose' as NpcId, LANCE = 'npc_18_lance' as NpcId, EMILY = 'npc_09_asahina' as NpcId;
function game(day = 3, gender: 'm' | 'f' = 'm', wing: 'living' | 'prison' = 'living'): GameState {
  const need = [RICHARD, DANNY, HELENA, COCO, LANCE, EMILY];
  const s = newGame({ gender, name: '試験', seed: 77, cast: [...need, ...POOL_IDS.filter((n) => !need.includes(n))].slice(0, 11) });
  setHeroGenderSource(() => gender);
  s.day = day;
  s.phase = 'night';
  s.phaseLeft = (CLOCK.curfew - CLOCK.bath) * 1000;
  s.simTime = 1_000_000 * day;
  s.actors.hero.pieces = 10;
  for (const a of Object.values(s.actors)) if (a) { a.house = wing; placeIn(s, a.id, wing === 'prison' ? 'prison_cells' : 'dining'); }
  return s;
}
/** who が med をよく思っている／いない */
const like = (s: GameState, who: NpcId, med: NpcId, trust: number, l: number) => Object.assign(rel(s, who, med), { trust, like: l, hostility: 0, wary: 10 });
/** 断られて、頼んで、結果を聞くまで */
function ask(s: GameState, med: NpcId, who: NpcId) {
  noteRefused(s, who, 'ally');
  const e = startErrand(s, med, who);
  settleErrand(s, e);
  closeErrand(s, e);
  return e;
}

describe('台本', () => {
  const people = Object.entries(MEDIATE_DATA.people) as [NpcId, Partial<Record<MedKey, [string, string?][]>>][];
  it('全員分があり、知らない印・名前の直書き・使わない言い方・長すぎる文が無い', () => {
    expect(people.map(([n]) => n).sort()).toEqual([...POOL_IDS].sort());
    const names = Object.values(NPC_BY_ID).map((x) => x.short), bad: string[] = [], seen = new Map<string, string>();
    for (const [n, p] of people) for (const [k, ls] of Object.entries(p)) for (const [x] of ls!) {
      for (const m of x.matchAll(/\{(\w+)\}/g)) if (!['x', 'you'].includes(m[1])) bad.push(`${n} 印 ${x}`);
      for (const q of names) if (x.includes(q) && q !== NPC_BY_ID[n].short) bad.push(`${n} 名前 ${x}`);
      if (/脅威には見え|値踏み|脱落の投票|——|→/.test(x)) bad.push(`${n} 言い方 ${x}`);
      if (x.length > 64 || (k[0] === 'b' && /^b\d$/.test(k) && x.length > 24)) bad.push(`${n} 長い ${x.length} ${x}`);
      // ほかの人と同じ文を使い回さない（短い相づちは除く）
      if (x.length > 14 && seen.has(x)) bad.push(`${n} ${seen.get(x)}と同じ ${x}`);
      seen.set(x, n);
    }
    expect(bad).toEqual([]);
  });
  it('名前の呼び方は全員が決まりどおりで、2 回直しても変わらない', () => {
    const s = game(), bad: string[] = [];
    for (const [n, p] of people) for (const k of Object.keys(p) as MedKey[]) for (const x of POOL_IDS) {
      if (x === n) continue;
      for (const [text] of medLines(s, n, k, x)) {
        if (/\{|さんさん|さんちゃん|さんくん|ちゃんさん|くんさん|undefined/.test(text)) bad.push(`${n} ${text}`);
        if (fixCalls(n, text) !== text) bad.push(`${n} 2回目で変わる ${text}`);
      }
    }
    expect(bad).toEqual([]);
  });
});

describe('主人公から頼む', () => {
  it('断られた相手への口利きだけを、同盟の仲間・恋人にだけ頼める', () => {
    const s = game();
    expect(noteRefused(s, HELENA, 'ally')).toEqual([]); // まだ頼める人がいない
    joinAlliance(s, 'hero', DANNY);
    expect(backers(s)).toEqual([DANNY]);
    expect(noteRefused(s, HELENA, 'ally')).toEqual([DANNY]);
    expect(medTargets(s, DANNY)).toEqual([HELENA]);
    expect(medTargets(s, RICHARD)).toEqual([]);
    loverStore(s).id = COCO;
    expect(medTargets(s, COCO)).toEqual([HELENA]);
  });
  it('競技の間・決勝の日・別の棟の人には使えない。翌日までで切れる', () => {
    const s = game();
    joinAlliance(s, 'hero', DANNY);
    noteRefused(s, HELENA, 'ally');
    for (const ph of ['main', 'prison', 'rules', 'strategy', 'curfew'] as const) { s.phase = ph; expect(medTargets(s, DANNY), ph).toEqual([]); }
    s.phase = 'night';
    s.actors[HELENA].house = 'prison';
    expect(medTargets(s, DANNY)).toEqual([]);
    s.actors[HELENA].house = 'living';
    s.day++;
    expect(medTargets(s, DANNY)).toEqual([HELENA]);
    s.day++;
    tidyMediate(s);
    expect(medOf(s).refused).toEqual([]);
    const f = game(FINAL_DAY);
    noteRefused(f, HELENA, 'ally');
    expect(medOf(f).refused).toEqual([]);
  });
  it('仲介役と相手の仲が良いと通り、悪いと通らない。主人公との仲が良いだけでは通らない', () => {
    const s = game();
    joinAlliance(s, 'hero', DANNY);
    like(s, HELENA, DANNY, 65, 50);
    expect(medResult(s, DANNY, HELENA, medScore(s, DANNY, HELENA))).toBe('ally');
    like(s, HELENA, DANNY, 25, 0);
    addFriend(s, 'hero', DANNY, 90);
    Object.assign(rel(s, DANNY, 'hero'), { trust: 95, like: 95 });
    addFriend(s, 'hero', HELENA, 30);
    expect(tie(s, DANNY, HELENA)).toBeLessThan(0);
    expect(medResult(s, DANNY, HELENA, 9)).toBe('no');
  });
  it('頼めるのは 1 日 1 回。会えなかった時・時間が切れた時は数えない', () => {
    const s = game();
    joinAlliance(s, 'hero', DANNY);
    noteRefused(s, HELENA, 'ally');
    let e = startErrand(s, DANNY, HELENA);
    expect(medBlocked(s)).toBe('busy');
    e.result = 'miss';
    closeErrand(s, e);
    expect(medBlocked(s)).toBe(null);
    startErrand(s, DANNY, HELENA);
    dropErrand(s);
    expect(medBlocked(s)).toBe(null);
    e = ask(s, DANNY, HELENA);
    expect(medBlocked(s)).toBe('used');
    expect(mediatedToday(s, HELENA)).toBe(true);
    noteCant(s, RICHARD, HELENA);
    expect(cantToday(s, RICHARD, HELENA)).toBe(true);
    s.day++;
    expect(medBlocked(s)).toBe(null);
    expect(cantToday(s, RICHARD, HELENA)).toBe(false);
  });
  it('話がついたら、翌日の消灯までに会って組む。組む前に勝手に同盟にはならない', () => {
    const s = game();
    joinAlliance(s, 'hero', DANNY);
    like(s, HELENA, DANNY, 70, 55);
    expect(ask(s, DANNY, HELENA).result).toBe('ally');
    expect(sameAlliance(s, 'hero', HELENA)).toBe(false);
    s.day++;
    const o = openFor(s, HELENA)!;
    expect(o.med).toBe(DANNY);
    expect(answerOpen(s, o, 'join')).toBe(true);
    expect(sameAlliance(s, 'hero', HELENA)).toBe(true);
    expect(openFor(s, HELENA)).toBeUndefined();
  });
  it('話がついたのにやめると、仲介役との仲が少し下がる。期限を過ぎたら消える', () => {
    const s = game();
    joinAlliance(s, 'hero', DANNY);
    addFriend(s, 'hero', DANNY, 50);
    like(s, HELENA, DANNY, 70, 55);
    ask(s, DANNY, HELENA);
    const f = friendOf(s, DANNY);
    expect(answerOpen(s, openFor(s, HELENA)!, 'leave')).toBe(false);
    expect(friendOf(s, DANNY)).toBeLessThan(f);
    const q = game();
    joinAlliance(q, 'hero', DANNY);
    like(q, HELENA, DANNY, 70, 55);
    ask(q, DANNY, HELENA);
    q.day += 2;
    expect(openFor(q, HELENA)).toBeUndefined();
  });
  it('礼を求める人は、話がついた時だけメダルを受け取る。恋人からは取らない', () => {
    const s = game();
    joinAlliance(s, 'hero', RICHARD);
    expect(FEE).toContain(RICHARD);
    like(s, HELENA, RICHARD, 70, 55);
    ask(s, RICHARD, HELENA);
    expect(s.actors.hero.pieces).toBe(10 - MEDIATE.fee);
    const q = game();
    joinAlliance(q, 'hero', RICHARD);
    like(q, HELENA, RICHARD, 20, 0);
    ask(q, RICHARD, HELENA);
    expect(q.actors.hero.pieces).toBe(10);
    loverStore(q).id = RICHARD;
    expect(feeOf(q, RICHARD)).toBe(0);
  });
  it('恋人に、恋人と同じ性別の人への口利きを頼むと、仲が下がり、通りにくくなる', () => {
    const s = game(3, 'm');
    loverStore(s).id = COCO;
    addFriend(s, 'hero', COCO, 90);
    expect(jealousOf(s, COCO, HELENA)).toBe(true);
    expect(jealousOf(s, COCO, DANNY)).toBe(false);
    const f = friendOf(s, COCO);
    noteRefused(s, HELENA, 'ally');
    startErrand(s, COCO, HELENA);
    expect(friendOf(s, COCO)).toBeLessThan(f);
    expect(medScore(s, COCO, HELENA, true)).toBeCloseTo(medScore(s, COCO, HELENA) - MEDIATE.jealous);
  });
  it('盛られた話：正直に言うと、盛った分を抜いて決める。合わせると、守れなかった時に信頼を失う', () => {
    const make = (score: number) => { const s = game(); joinAlliance(s, 'hero', LANCE); medOf(s).open = [{ who: HELENA, med: LANCE, kind: 'ally', day: s.day, boast: true, score }]; return s; };
    expect(BOAST).toContain(LANCE);
    let s = make(MEDIATE.ally - 0.1);
    expect(answerOpen(s, openFor(s, HELENA)!, 'honest')).toBe(false);
    s = make(MEDIATE.ally + 0.1);
    expect(answerOpen(s, openFor(s, HELENA)!, 'honest')).toBe(true);
    s = make(0.1);
    s.today.mainRanking = ['hero', HELENA]; // その日の順位が出た後の約束は、翌日の競技の話
    expect(answerOpen(s, openFor(s, HELENA)!, 'oath')).toBe(true);
    s.day++;
    s.today.mainRanking = undefined;
    s.phase = 'morning';
    checkOaths(s);
    expect(medOf(s).oaths.length).toBe(1);
    s.phase = 'night';
    s.today.mainRanking = ['hero', HELENA];
    s.actors[HELENA].house = 'prison';
    const t = rel(s, HELENA, 'hero').trust;
    checkOaths(s);
    expect(rel(s, HELENA, 'hero').trust).toBeLessThan(t);
    expect(afterDue(s, HELENA)?.id).toBe('mediate:oath');
    expect(medOf(s).oaths).toEqual([]);
  });
});

describe('仲介で組んだ約束を破る', () => {
  const paired = () => { const s = game(); joinAlliance(s, 'hero', DANNY); addFriend(s, 'hero', DANNY, 50); like(s, HELENA, DANNY, 70, 55); ask(s, DANNY, HELENA); answerOpen(s, openFor(s, HELENA)!, 'join'); return s; };
  it('主人公が裏切ると、仲介役の信頼も失う。同じ約束では 1 回だけ', () => {
    const s = paired(), t = rel(s, DANNY, 'hero').trust;
    recordBetrayal(s, 'hero', HELENA, [HELENA], '裏切った');
    const after = rel(s, DANNY, 'hero').trust;
    expect(after).toBeLessThanOrEqual(t - 10);
    expect(afterDue(s, DANNY)?.id).toBe('mediate:face');
    noteCoop(s, { key: 'x', match: 'm', a: 'hero', b: HELENA, kind: 'broke', breaker: 'hero' } as Parameters<typeof noteCoop>[1]);
    expect(rel(s, DANNY, 'hero').trust).toBe(after);
  });
  it('相手が裏切ると、仲介役が相手を信用しなくなり、主人公に謝る', () => {
    const s = paired(), t = rel(s, DANNY, HELENA).trust, h = rel(s, DANNY, 'hero').trust;
    noteCoop(s, { key: 'x', match: 'm', a: HELENA, b: 'hero', kind: 'broke', breaker: HELENA } as Parameters<typeof noteCoop>[1]);
    expect(rel(s, DANNY, HELENA).trust).toBeLessThan(t);
    expect(rel(s, DANNY, 'hero').trust).toBe(h);
    expect(afterDue(s, DANNY)?.id).toBe('mediate:sorry');
  });
  it('相手が裏切りに気づいていない時・日がたった後は響かない', () => {
    let s = paired(), t = rel(s, DANNY, 'hero').trust;
    recordBetrayal(s, 'hero', HELENA, [RICHARD], '裏切った');
    expect(rel(s, DANNY, 'hero').trust).toBe(t);
    s = paired();
    t = rel(s, DANNY, 'hero').trust;
    s.day += 3;
    recordBetrayal(s, 'hero', HELENA, [HELENA], '裏切った');
    expect(rel(s, DANNY, 'hero').trust).toBe(t);
  });
});

describe('NPC の側から頼みに来る', () => {
  const refused = (seed = 77) => { const s = game(); s.seed = seed; joinAlliance(s, 'hero', DANNY); addFriend(s, 'hero', DANNY, 50); like(s, DANNY, HELENA, 65, 50); like(s, HELENA, DANNY, 60, 40); noteHeroRefused(s, HELENA, 'pledge'); return s; };
  it('断ってすぐには来ない。間を置いて、仲の良い人が 1 度だけ来る（来ない事もある）', () => {
    let came = 0;
    for (let i = 0; i < 60; i++) {
      const s = refused(i * 13 + 1);
      expect(planPlea(s)).toBeNull();
      s.simTime += MEDIATE.after + 1;
      const e = planPlea(s);
      if (e) { came++; expect([e.med, e.who, e.side]).toEqual([DANNY, HELENA, 'npc']); }
      dropErrand(s);
      expect(planPlea(s)).toBeNull();
      noteHeroRefused(s, HELENA, 'pledge');
      s.simTime += MEDIATE.after + 1;
      expect(planPlea(s)).toBeNull();
    }
    expect(came / 60).toBeGreaterThan(0.55);
    expect(came / 60).toBeLessThan(0.95);
  });
  const plea = () => { for (let i = 1; ; i++) { const s = refused(i); s.simTime += MEDIATE.after + 1; const e = planPlea(s); if (e) { notePlea(s); return { s, e }; } } };
  it('仲の悪い人のためには来ない。その日 2 人目も来ない', () => {
    for (let i = 1; i < 20; i++) { const s = refused(i); like(s, DANNY, HELENA, 15, -10); s.simTime += MEDIATE.after + 1; expect(planPlea(s)).toBeNull(); }
    const { s, e } = plea();
    refusePlea(s, e);
    like(s, DANNY, EMILY, 65, 50);
    noteHeroRefused(s, EMILY, 'pledge');
    s.simTime += MEDIATE.after + 1;
    expect(planPlea(s)).toBeNull();
  });
  it('受けると約束になり、断ると頼みに来た人との仲が少し下がる', () => {
    let { s, e } = plea();
    takePlea(s, e, false);
    expect(pledged(s, 'hero', HELENA)).toBeTruthy();
    expect(medOf(s).pacts).toHaveLength(1);
    ({ s, e } = plea());
    const f = friendOf(s, DANNY);
    refusePlea(s, e);
    expect(friendOf(s, DANNY)).toBeLessThan(f);
    expect(friendOf(s, DANNY)).toBeGreaterThanOrEqual(f - 4);
    expect(pledged(s, 'hero', HELENA)).toBeFalsy();
  });
  it('メダルの条件が通ると、1 枚受け取って約束になる。払えない人には出せない', () => {
    const { s, e } = plea();
    s.actors[HELENA].pieces = 5;
    Object.assign(rel(s, HELENA, 'hero'), { trust: 100, like: 100 });
    expect(condMedal(s, HELENA)).toBe(true);
    e.cond = 'medal';
    settleErrand(s, e);
    expect(e.result).toBe('pledge');
    takePlea(s, e, true);
    expect([s.actors.hero.pieces, s.actors[HELENA].pieces]).toEqual([11, 4]);
    s.actors[HELENA].pieces = 1;
    expect(condMedal(s, HELENA)).toBe(false);
  });
});
