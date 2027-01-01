/**
 * 恋人（2026-12-06 本人案「メダルを優勝の鍵に」の 5 本目。core/lover.ts、data/lover.json）。
 */
import { describe, expect, it } from 'vitest';
import { freshState } from './helpers';
import { addFriend, canTrueAlly, isTrueAlly } from '../src/core/friendship';
import { acceptRivals, answerOrder, answerWorry, canAskLover, dropLover, formLover, heroLovers, isLover, knownRival, loverCallDue, loverEventDue, loverOf, loverOpen, loverPerson, loverReaction, loverTold, loverType, tellLove, markLoverEvent, markLoverReaction, worryReady, worrySolved } from '../src/core/lover';
import { datingDaily } from '../src/core/dating';
import { applyTalk } from '../src/core/talkEvents';
import { washPlan } from '../src/core/washEvents';
import { CLOCK } from '../src/core/clock';
import loverJson from '../src/data/lover.json';
import type { NpcId } from '../src/data/characters';
import type { GameState } from '../src/core/types';

const COCO = 'npc_03_kurose' as NpcId, ROSA = 'npc_11_kisaragi' as NpcId, CHLOE = 'npc_05_shiraishi' as NpcId, EMILY = 'npc_09_asahina' as NpcId, HELENA = 'npc_15_helena' as NpcId;
const RICH = 'npc_04_mido' as NpcId, FELIX = 'npc_10_kujo' as NpcId, MIKE = 'npc_06_kiryu' as NpcId, VIC = 'npc_08_dojima' as NpcId, DANNY = 'npc_07_tachibana' as NpcId, ALBERT = 'npc_12_kuze' as NpcId, LEON = 'npc_02_kanzaki' as NpcId;

function game(g: 'm' | 'f' = 'm', seed = 3): GameState {
  const s = freshState(seed);
  s.hero.gender = g;
  for (const id of [COCO, ROSA, CHLOE, EMILY, HELENA, RICH, FELIX, MIKE, VIC, DANNY, ALBERT, LEON]) if (s.actors[id]) s.actors[id].alive = true;
  return s;
}
const full = (s: GameState, n: NpcId) => addFriend(s, 'hero', n, 100);

describe('恋人を選べる人', () => {
  it('異性・色恋 1 以上・既婚でない人だけ（ダニー・アルバートは既婚、ノーラ・マルタは台詞が無い）', () => {
    const m = game('m');
    expect([COCO, ROSA, CHLOE].every((n) => loverType(m, n))).toBe(true);
    expect([EMILY, HELENA, RICH, 'npc_13_marta' as NpcId, 'npc_14_nora' as NpcId].some((n) => loverType(m, n))).toBe(false);
    const f = game('f');
    expect([RICH, FELIX, MIKE, VIC].every((n) => loverType(f, n))).toBe(true);
    expect([DANNY, ALBERT, LEON, COCO].some((n) => loverType(f, n))).toBe(false);
  });

  it('気持ちは友好度 50 から伝えられ、恋人になれるのは 80 から。ヴィクターは夜の話「写真立て」を聞いた後だけ', () => {
    const s = game('f');
    s.friend = { ...s.friend, [RICH]: 49 };
    expect(canAskLover(s, RICH)).toBe(false);
    addFriend(s, 'hero', RICH, 1);
    expect(canAskLover(s, RICH)).toBe(true);
    expect(loverOpen(s, RICH)).toBe(false);
    expect(formLover(s, RICH)).toBe(false);
    addFriend(s, 'hero', RICH, 30); full(s, VIC);
    expect(loverOpen(s, RICH)).toBe(true);
    expect(loverOpen(s, VIC)).toBe(false);
    s.seen.push('night_dojima_3');
    expect(loverOpen(s, VIC)).toBe(true);
  });

  it('80 未満で伝えると「まだ待って」。その日はもう聞けず、翌日か 80 になればまた聞ける。80 で恋人になれば真同盟の約束も持つ', () => {
    const s = game('m');
    s.friend = { ...s.friend, [COCO]: 60 };
    expect(loverTold(s, COCO)).toBe(false);
    expect(tellLove(s, COCO)).toBe(true);
    expect(loverTold(s, COCO)).toBe(true);
    expect(canAskLover(s, COCO)).toBe(false);
    s.day += 1;
    expect(canAskLover(s, COCO)).toBe(true);
    expect(tellLove(s, COCO)).toBe(false);
    addFriend(s, 'hero', COCO, 20);
    expect(canAskLover(s, COCO)).toBe(true);
    expect(canTrueAlly(s, COCO)).toBe(false);
    expect(formLover(s, COCO)).toBe(true);
    expect(isTrueAlly(s, COCO)).toBe(true);
  });
});

describe('悩みと返事', () => {
  it('外すとその日はもう聞けず、翌日にもう一度。解いた後は悩みの話を飛ばす', () => {
    const s = game('m');
    full(s, COCO);
    expect(worryReady(s, COCO)).toBe(true);
    expect(answerWorry(s, COCO, 2)).toBe(false);
    expect(worryReady(s, COCO)).toBe(false);
    s.day += 1;
    expect(worryReady(s, COCO)).toBe(true);
    // 外した答えは、もう出さない。古いセーブ（tried が無い）は 3 つとも出る
    expect(answerOrder(s, COCO).slice().sort()).toEqual([0, 1]);
    delete s.lover!.tried;
    expect(answerWorry(s, COCO, 0)).toBe(true);
    expect(worrySolved(s, COCO)).toBe(true);
    // 答えの並びは 3 つで、悩みを解く答え（0）はいつも先頭とは限らない
    const pos = new Set<number>();
    for (let d = 1; d <= 6; d++) { s.day = d; expect(answerOrder(s, COCO).slice().sort()).toEqual([0, 1, 2]); pos.add(answerOrder(s, COCO).indexOf(0)); }
    expect(pos.size).toBeGreaterThan(1);
  });

  it('恋人になると真同盟の効き目も持つ。噂は同じ棟の人が聞く', () => {
    const s = game('m');
    full(s, COCO); full(s, ROSA);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') s.actors[id as NpcId].house = 'living';
    expect(formLover(s, COCO)).toBe(true);
    expect(loverOf(s)).toBe(COCO);
    expect(isTrueAlly(s, COCO)).toBe(true);
    expect(isLover(s, COCO)).toBe(true);
    expect(canAskLover(s, COCO)).toBe(false);
    expect(canAskLover(s, ROSA)).toBe(true);
    expect(s.actors[ROSA].knows[`lover_${COCO}`]).toBeTruthy();
    expect(s.actors[COCO].knows[`lover_${COCO}`]).toBeFalsy();
  });
});

describe('恋人は何人でも（2027-01-01 本人。前は 1 人まで）', () => {
  const YULIA = 'npc_16_yulia' as NpcId;
  /** 本人のセーブと同じ形：2 人に気持ちを伝えて、ユリアと付き合った後（前の版のセーブなので more・okWith が無い） */
  function saved(): GameState {
    const s = game('m');
    for (const id of [COCO, YULIA]) { s.actors[id] ??= structuredClone(s.actors[COCO]); s.actors[id].alive = true; }
    for (const id of Object.keys(s.actors)) if (id !== 'hero') s.actors[id as NpcId].house = 'living';
    s.actors.hero.house = 'living';
    s.day = 4;
    full(s, COCO); full(s, YULIA);
    s.lover = { missed: {}, solved: [YULIA], seen: [], told: { [COCO]: 3, [YULIA]: 3 } };
    formLover(s, YULIA);
    delete s.lover.more;
    return JSON.parse(JSON.stringify(s)) as GameState;
  }

  it('ユリアと付き合った後のセーブでも、ココに返事を聞けて、2 人とも恋人になる', () => {
    const s = saved();
    expect(canAskLover(s, COCO)).toBe(true);
    expect(loverTold(s, COCO)).toBe(true);
    // ココは噂で知っているので、先にたずねる。承知の上なら、もうたずねない
    expect(knownRival(s, COCO)).toBe(YULIA);
    acceptRivals(s, COCO);
    expect(knownRival(s, COCO)).toBeNull();
    expect(answerWorry(s, COCO, 0)).toBe(true);
    expect(formLover(s, COCO)).toBe(true);
    expect(heroLovers(s)).toEqual([YULIA, COCO]);
    expect([YULIA, COCO].every((n) => isLover(s, n) && isTrueAlly(s, n))).toBe(true);
    // 恋人のユリアには、噂では入らない
    expect(s.actors[YULIA].knows[`lover_${COCO}`]).toBeFalsy();
    expect(loverReaction(s, YULIA)).toBeNull();
    // 恋人の場面は 1 人ずつ
    markLoverEvent(s, 'room', YULIA);
    expect(loverEventDue(s, 'room', YULIA)).toBe(false);
    expect(loverEventDue(s, 'room', COCO)).toBe(true);
  });

  it('同じ棟の恋人どうしは、いつかばれる。問い詰めに来るのは知らなかった方で、別れると言えば相手は恋人でも真同盟でもなくなる', () => {
    const s = saved();
    acceptRivals(s, COCO);
    formLover(s, COCO);
    for (let d = 5; d < 60 && !s.dating?.clash.length; d++) { s.day = d; datingDaily(s); }
    expect(s.dating!.clash[0]).toMatchObject({ by: YULIA, target: COCO, cheater: 'hero' });
    const r = applyTalk(s, { day: s.day, id: 'spec_clashHero', npc: YULIA, target: COCO }, 'drop');
    expect(r.notes).toContain(`unlover:${COCO}`);
    expect(heroLovers(s)).toEqual([YULIA]);
    expect(isTrueAlly(s, COCO)).toBe(false);
    expect(loverOpen(s, COCO)).toBe(false);
  });

  it('先に付き合った恋人と別れても、残りの恋人はそのまま', () => {
    const s = saved();
    formLover(s, COCO);
    expect(dropLover(s, YULIA)).toBe(true);
    expect(heroLovers(s)).toEqual([COCO]);
    expect(loverOf(s)).toBe(COCO);
  });

  it('消灯前に誘いに来るのは 1 晩に 1 人。日ごとに順番', () => {
    const s = saved();
    formLover(s, COCO);
    s.phase = 'night';
    const who = [10, 11, 12, 13].map((d) => { s.day = d; return loverCallDue(s, CLOCK.nightwear + 30); });
    expect(new Set(who)).toEqual(new Set([YULIA, COCO]));
    expect(who[0]).not.toBe(who[1]);
  });
});

describe('周りの反応と恋人の場面', () => {
  it('噂を聞いた人は 1 回だけ冷やかす。恋人になれたかもしれない人（友好度 50 以上）は嫉妬する', () => {
    const s = game('m');
    full(s, COCO);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') s.actors[id as NpcId].house = 'living';
    formLover(s, COCO);
    addFriend(s, 'hero', DANNY, 25);
    addFriend(s, 'hero', ROSA, 60);
    expect(loverReaction(s, DANNY)?.kind).toBe('tease');
    expect(loverReaction(s, ROSA)?.kind).toBe('jealous');
    expect(loverReaction(s, LEON)).toBeNull(); // 友好度 0：わざわざ言いに来ない
    expect(loverReaction(s, COCO)).toBeNull();
    markLoverReaction(s, DANNY, COCO);
    expect(loverReaction(s, DANNY)).toBeNull();
  });

  it('同じ棟の恋人がいると、トイレの前室で恋人の場面が先に起きる（各 1 回）', () => {
    const s = game('m');
    full(s, COCO);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') s.actors[id as NpcId].house = 'living';
    s.actors.hero.house = 'living';
    formLover(s, COCO);
    s.phase = 'house';
    s.phaseLeft = 1e7;
    expect(loverEventDue(s, 'toilet', COCO)).toBe(true);
    expect(washPlan(s, 'toilet_vestibule', [])).toMatchObject({ id: 'lv_toilet', a: COCO });
    // 男女の内部では起きない（異性なので）
    expect(washPlan(s, 'toilet_male', [])?.id).not.toBe('lv_toilet');
    markLoverEvent(s, 'toilet', COCO);
    expect(loverEventDue(s, 'toilet', COCO)).toBe(false);
    expect(CLOCK.curfew).toBeGreaterThan(0);
  });
});

describe('台詞', () => {
  it('11 人分そろっている（2026-12-09 ユリア・アレン・ランス・セリーヌを足した。悩み・答え 3 つ・返事・3 か所の場面・冷やかし・嫉妬。今の恋人がいる人は電話、ヴィクターは写真立て）', () => {
    const D = loverJson as unknown as { people: Record<string, Record<string, unknown>> };
    const ids = Object.keys(D.people).sort();
    expect(ids).toEqual([COCO, RICH, CHLOE, MIKE, VIC, FELIX, ROSA, 'npc_16_yulia', 'npc_17_allen', 'npc_18_lance', 'npc_19_celine', 'npc_24_watt', 'npc_25_rex', 'npc_26_monica'].sort());
    const ex = ['normal', 'smile', 'anger', 'sad', 'wary', 'smirk', 'surprise', 'think', 'sp_shy', 'sp_dreamy'];
    for (const id of ids) {
      const p = loverPerson(id as NpcId)!;
      expect(p.answers.length, id).toBe(3);
      expect(p.worry.length, id).toBeGreaterThan(1);
      for (const l of [...p.worry, ...p.wait, p.wait2, p.wrong, p.wrong2!, p.again!, p.right, p.taken, p.ask, p.yes, p.tease, p.jealous]) { expect(l.t.length).toBeGreaterThan(0); expect(ex).toContain(l.e); }
      for (const pl of ['shower', 'toilet', 'room'] as const) {
        const e = p.events[pl];
        expect(e.intro && e.a && e.b && e.aRe.t && e.bRe.t, `${id}.${pl}`).toBeTruthy();
      }
      if (p.partner) expect(p.call?.length && p.after && p.afterPeek && p.phoneAsk, id).toBeTruthy();
    }
    expect([COCO, RICH, FELIX].every((n) => loverPerson(n)!.partner)).toBe(true);
    expect(loverPerson(VIC)!.photo?.length).toBeGreaterThan(0);
    expect(loverPerson(ROSA)!.warn).toBeTruthy();
  });
});
