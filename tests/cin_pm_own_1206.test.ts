/**
 * 個別チャット 12-06（本人「相談や送信ミスがみんなほぼ同じなので、個性溢れるように個別に」）。
 * 相談は人ごとに悩みが 2 つ、主人公の返事もその悩みに合わせる。送信ミスは約束の種類（票の約束／取引）で中身が変わる。
 */
import { describe, expect, it } from 'vitest';
import pm from '../src/locales/ja/pm_lines.json';
import ja from '../src/locales/ja/chat.json';
import en from '../src/locales/en/chat.json';
import type { CharId } from '../src/data/characters';
import '../src/core/runner';
import { heroOptions, npcInitiative, npcReply, personaOf, type PmScene, type PmWho } from '../src/core/cin_pm';

const P = pm as unknown as Record<string, Record<string, string[]>>;
const J = ja as Record<string, string>;
const E = en as Record<string, string>;
const NPCS = Object.keys(P).filter((k) => !k.startsWith('_')) as CharId[];
const team = (id: CharId) => (id === 'hero' || id === 'npc_03_kurose' || id === 'npc_10_kujo' ? 'A' : 'B') as never;
const scene = (phase: 'answer' | 'break' = 'break'): PmScene => ({
  me: 'hero', heroGender: 'm', team, solving: phase === 'answer', stage: 1, qi: 0, phase,
  candOf: () => null, myClue: null, fakeClue: null, myAnswer: null, solvedTeam: () => false, dealt: () => false,
  gaveClue: () => false, gotClue: () => false, pactTo: () => false, pactFrom: () => false, dinner: null, secretFrom: null,
  leaked: false, canAskBuy: () => false, meeting: null,
});
const who = (npc: CharId): PmWho => ({
  r: { like: 60, trust: 80, wary: 0, hostility: 0, threat: 0 } as never, hr: { like: 60, trust: 80, wary: 0 } as never, p: personaOf(npc),
  bond: 60, knows: [], clue: null, fake: null, answer: null, cand: null, chats: 0,
});

describe('個別チャット 12-06：相談と送信ミスを人ごとに', () => {
  it('全員に悩み 2 つ・返し 3 つ・送信ミス 2 種と謝り方があり、人ごとに違う', () => {
    const fams = ['advice.t0', 'advice.t1', 'adviceBold.t0', 'adviceWait.t1', 'adviceMe.t0', 'misfire.pact', 'misfire.deal', 'misfireOops', 'misfireAdmit', 'misfireDodge', 'misfireThanks'];
    for (const f of fams) {
      const seen = new Set<string>();
      for (const npc of NPCS) {
        const ls = P[npc][`cin.pm.n.${f}`];
        expect(ls?.length, `${npc} ${f}`).toBeGreaterThan(0);
        seen.add(ls[0]);
      }
      expect(seen.size, f).toBe(NPCS.length);
      expect(J[`cin.pm.n.${f}`], f).toBeTruthy();
      expect(E[`cin.pm.n.${f}`], f).toBeTruthy();
    }
    for (const npc of NPCS) for (const k of [0, 1]) for (const x of ['bold', 'wait', 'me']) {
      expect(J[`cin.pm.r.adv.${npc}.${k}.${x}`], `${npc} ${k} ${x}`).toBeTruthy();
      expect(E[`cin.pm.r.adv.${npc}.${k}.${x}`], `${npc} ${k} ${x}`).toBeTruthy();
    }
    // 送信ミスは本当にある約束の相手の名前を入れる
    for (const npc of NPCS) for (const f of ['misfire.pact', 'misfire.deal']) expect(P[npc][`cin.pm.n.${f}`].every((l) => l.includes('{name}')), `${npc} ${f}`).toBe(true);
  });

  it('相談が届くと、その人のその悩みに合う返事が出て、返しも同じ悩みの文', () => {
    const npc: CharId = 'npc_10_kujo';
    const seed = [...Array(400).keys()].map((i) => `a${i}`).find((s) => npcInitiative({ npc, w: who(npc), mate: true, crush: null, dislike: null, rival: null, gossip: null, secretWith: null, since: 1e9, unread: 0, sent: () => false }, scene(), s)?.line.act === 'n.advice')!;
    const p = npcInitiative({ npc, w: who(npc), mate: true, crush: null, dislike: null, rival: null, gossip: null, secretWith: null, since: 1e9, unread: 0, sent: () => false }, scene(), seed)!;
    const k = p.line.vars!.k;
    expect(p.line.key).toBe(`cin.pm.n.advice.t${k}`);
    const ask = { id: 1, q: 0, stage: 1, phase: 'break' as const, from: npc, to: 'hero' as CharId, key: p.line.key, act: 'n.advice', vars: p.line.vars };
    const opts = heroOptions({ pms: [ask] }, scene(), npc);
    expect(opts.map((o) => o.key)).toEqual(['bold', 'wait', 'me'].map((x) => `cin.pm.r.adv.${npc}.${k}.${x}`));
    const back = npcReply(npc, who(npc), scene(), opts[2], 's');
    expect(back.lines[0].key).toBe(`cin.pm.n.adviceMe.t${k}`);
  });

  it('送信ミスは約束の種類で中身が変わる', () => {
    const npc: CharId = 'npc_10_kujo';
    const w = { ...who(npc), p: { ...personaOf(npc), scheming: 90 } };
    for (const kind of ['pact', 'deal'] as const) {
      const base = { npc, w, mate: true, crush: null, dislike: null, rival: null, gossip: null, secretWith: 'npc_06_kiryu' as CharId, secretKind: kind, since: 1e9, unread: 0, sent: (k: string) => k !== 'misfire' };
      const seed = [...Array(600).keys()].map((i) => `m${i}`).find((s) => npcInitiative(base, scene(), s)?.extra);
      expect(seed, kind).toBeTruthy();
      expect(npcInitiative(base, scene(), seed!)!.line.key).toBe(`cin.pm.n.misfire.${kind}`);
    }
  });
});
