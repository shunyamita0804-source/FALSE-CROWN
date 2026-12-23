/**
 * インサイトの休憩の小さな出来事（2026-12-18 本人。core/cin_rest.ts）：
 * - 休憩ごとに NPC 1 人が話しかけに来る。呼び出しのやり取りがあった人が先で、その話が先・人となりの話が後
 * - やり取りが無い人なら、最初から人となりの話。嘘の話はそれだけで終わる
 * - 返し方（乗る・流す・探る など）の受け取り方は性格で決まり、相手の気持ちが少し動く
 * - 台詞は 18 人全員に人ごとの束がある
 */
import { describe, expect, it } from 'vitest';
import ja from '../src/locales/ja/ui.json';
import en from '../src/locales/en/ui.json';
import { ALL_IDS, NPC_BY_ID, POOL_IDS, type CharId, type NpcId } from '../src/data/characters';
import { newSlot } from '../src/core/runner';
import { rel } from '../src/core/state';
import { CIN_ENGINE as E, cinLaneQuestion, type CinState } from '../src/matches/cin';
import {
  applyRest, blameOk, boldOk, denyOk, forgiveOk, heroLieOutcome, joinGood, lieProbeOk, passGood, probeOpens, replyOutcome,
  REST_FAMILIES, restExchange, restPick, restPlan, sorryOk, theyLieOutcome,
} from '../src/core/cin_rest';
import { PERSONA_POOLS } from '../src/npc/lineCtx';
import { tn } from '../src/npc/speech';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];
function start(seed = 21) {
  const state = freshState(seed);
  const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
  const s = slot.state as CinState;
  E.live?.(s);
  for (let g = 0; g < 400 && s.phase !== 'answer'; g++) { const p = E.pending(s)[0]; if (!p) break; E.submit(s, p, E.defaultMove(s, p)); }
  expect(s.phase).toBe('answer');
  return { state, s };
}
const npcsOf = (s: CinState) => s.players.filter((p): p is NpcId => p !== 'hero');
const otherTeams = (s: CinState) => s.players.filter((x) => s.team[x] && s.team[x] !== s.team.hero) as NpcId[];

describe('休憩の出来事：誰が来て、何の話から始まるか', () => {
  it('呼び出しのやり取りがあった人が来て、その話が先・人となりの話が後', () => {
    const { state, s } = start(7);
    const [a] = otherTeams(s);
    const qq = cinLaneQuestion(s, 0, s.qi);
    s.tips.push({ q: s.qi, stage: 1, lane: 0, from: 'hero', to: a, text: qq.answer, sure: true });
    s.phase = 'break';
    expect(restExchange(s, s.qi, a)).toMatchObject({ kind: 'thx' });
    expect(restPick(state, s, s.qi, npcsOf(s))).toBe(a);
    const p = restPlan(state, s, s.qi, a);
    expect(p.ex?.kind).toBe('thx');
    expect(p.topic).toBeTruthy();
  });
  it('相手から渡された物は「役に立った？」、お互いに渡せば「お互いさま」', () => {
    const { s } = start(8);
    const [a, b] = otherTeams(s);
    const qq = cinLaneQuestion(s, 0, s.qi);
    s.tips.push({ q: s.qi, stage: 1, lane: 0, from: a, to: 'hero', text: qq.answer, sure: true });
    expect(restExchange(s, s.qi, a)?.kind).toBe('gaveHit');
    s.tips.push({ q: s.qi, stage: 1, lane: 0, from: b, to: 'hero', text: 'ぜったいちがう' });
    expect(restExchange(s, s.qi, b)?.kind).toBe('gaveMiss');
    (s.gifts ??= []).push({ q: s.qi, stage: 1, lane: 0, from: 'hero', to: a, idx: 0, ch: [...qq.answer][0] });
    expect(restExchange(s, s.qi, a)?.kind).toBe('mutual');
  });
  it('嘘の話はそれだけで終わる（人となりの話をしない）。主人公の嘘がいちばん先に来る', () => {
    const { state, s } = start(9);
    const [a, b] = otherTeams(s);
    const qq = cinLaneQuestion(s, 0, s.qi);
    s.tips.push({ q: s.qi, stage: 1, lane: 0, from: a, to: 'hero', text: qq.answer, sure: true });
    s.tips.push({ q: s.qi, stage: 1, lane: 0, from: 'hero', to: b, text: 'ぜったいちがう', sure: true });
    s.phase = 'break';
    expect(restPick(state, s, s.qi, npcsOf(s))).toBe(b);
    const p = restPlan(state, s, s.qi, b);
    expect(p.ex?.kind).toBe('heroLied');
    expect(p.topic).toBeNull();
  });
  it('やり取りが無ければ、最初から人となりの話。前の休憩に来た人は来にくい', () => {
    const { state, s } = start(10);
    s.phase = 'break';
    const first = restPick(state, s, s.qi, npcsOf(s))!;
    expect(first).toBeTruthy();
    const p = restPlan(state, s, s.qi, first);
    expect(p.ex).toBeNull();
    expect(p.topic).toBeTruthy();
    const second = restPick(state, s, s.qi, npcsOf(s), [first]);
    expect(second).not.toBe(first);
  });
  it('「さっき考えていた言葉」はその人が出して外れた案がある時だけ。仲間の話は同じチームの人の名前', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const { state, s } = start(seed);
      s.phase = 'break';
      for (const id of npcsOf(s)) {
        const p = restPlan(state, s, s.qi, id);
        if (p.topic === 'idea') expect(p.text).toBeTruthy();
        if (p.topic === 'trust') { expect(p.who).toBeTruthy(); expect(s.team[p.who!]).toBe(s.team[id]); expect(p.who).not.toBe('hero'); }
      }
    }
  });
});

describe('返し方の受け取り方', () => {
  it('性格で決まる表（変わったら、その人の返事の文も見直す）', () => {
    const m = (b: boolean) => (b ? 'o' : 'x');
    const table = Object.fromEntries(POOL_IDS.map((id) => [id, [joinGood(id), passGood(id), probeOpens(id, 0), sorryOk(id), denyOk(id), boldOk(id), blameOk(id), forgiveOk(id), lieProbeOk(id)].map(m).join('')]));
    expect(table).toEqual({
      npc_02_kanzaki: 'xoxoxooxo', npc_03_kurose: 'oxoooxooo', npc_04_mido: 'xoxxxoxxx', npc_05_shiraishi: 'ooxxooxox',
      npc_06_kiryu: 'oxoooxooo', npc_07_tachibana: 'oxoooxooo', npc_09_asahina: 'oxoooxooo', npc_10_kujo: 'xoxxxoxxx',
      npc_11_kisaragi: 'oxxxxoxox', npc_15_helena: 'xoxoxooxo', npc_16_yulia: 'oxooxxooo', npc_17_allen: 'oxoooxooo',
      npc_18_lance: 'xoxxoxxxx', npc_19_celine: 'xoxxxoxxx', npc_20_marlene: 'oxooxxooo', npc_24_watt: 'xoxxxoxxx',
      npc_25_rex: 'xooooxoxo', npc_26_monica: 'oxxoxoxox',
      // 2 周目の 4 人（2026-12-23）。双子は性格の値が同じ
      npc_02_julius: 'xoxoxooxo', npc_21_noir: 'oooxooooo', npc_22_niveal: 'oooxooooo', npc_23_sebastian: 'ooxxxoxox',
    });
  });
  it('誰にでも同じ返しが効くわけではない（乗る・流す・探るのどれも、喜ぶ人と喜ばない人がいる）', () => {
    for (const f of [joinGood, passGood, (id: string) => probeOpens(id, 0)]) {
      const ys = POOL_IDS.filter((id) => f(id)).length;
      expect(ys).toBeGreaterThan(0);
      expect(ys).toBeLessThan(POOL_IDS.length);
    }
  });
  it('探るは、仲が良ければ（like 40）誰でも心を開く', () => {
    for (const id of POOL_IDS) expect(probeOpens(id, 40)).toBe(true);
  });
  it('結果は相手 → 主人公の気持ちに入る。仲間を疑う話に乗ると、相手 → その仲間の信頼も下がる', () => {
    const { state, s } = start(11);
    s.phase = 'break';
    const id = npcsOf(s).find((x) => joinGood(x))!;
    const mate = (s.teams.find((t) => t.members.includes(id))!.members.find((m) => m !== id && m !== 'hero'))!;
    const before = rel(state, id, 'hero').like;
    const trustBefore = rel(state, id, mate).trust;
    const o = replyOutcome(state, { npc: id, qi: s.qi, ex: null, topic: 'trust', who: mate }, 'join');
    applyRest(state, id, o);
    expect(rel(state, id, 'hero').like).toBeGreaterThan(before);
    expect(rel(state, id, mate).trust).toBeLessThan(trustBefore);
    const liar = POOL_IDS.find((x) => !boldOk(x))!;
    expect(heroLieOutcome(liar, 'bold').d.like!).toBeLessThan(0);
    const warm = POOL_IDS.find((x) => forgiveOk(x))!;
    expect(theyLieOutcome(warm, 'forgive').d.debt!).toBeGreaterThan(0);
  });
});

describe('台詞', () => {
  it('18 人全員に人ごとの束がある（口調の型の文に落ちない）', () => {
    for (const id of POOL_IDS) for (const f of REST_FAMILIES) expect(PERSONA_POOLS[id]?.[f]?.length, `${id} ${f}`).toBeTruthy();
  });
  it('差し込みは {text}・{name}・{nameS} だけ。呼び捨ての人は {name}、ほかは {nameS}。さんの二重・漏れがない', () => {
    const plain = new Set(['npc_06_kiryu', 'npc_07_tachibana', 'npc_10_kujo', 'npc_17_allen', 'npc_18_lance', 'npc_25_rex', 'npc_23_sebastian']);
    for (const id of POOL_IDS) for (const f of REST_FAMILIES) for (const line of PERSONA_POOLS[id][f]) {
      for (const v of line.match(/\{\w+\}/g) ?? []) expect(['{text}', '{name}', '{nameS}'], `${id} ${f}: ${line}`).toContain(v);
      expect(line).not.toMatch(/\{nameS\}さん/);
      if (f === 'cin.rest.p.trust') expect(line, `${id}`).toContain(plain.has(id) ? '{name}' : '{nameS}');
      const out = tn(f, id, { text: 'たいやき', name: 'テスト' });
      expect(out, `${id} ${f}`).not.toMatch(/\{\w+\}|^cin\./);
    }
  });
  it('一人称が人と合っている（俺の人・僕の人・わたしの人・モニカ）', () => {
    const ore = new Set(['npc_06_kiryu', 'npc_07_tachibana', 'npc_10_kujo', 'npc_17_allen', 'npc_18_lance', 'npc_25_rex', 'npc_23_sebastian']);
    for (const id of POOL_IDS) for (const f of REST_FAMILIES) for (const line of PERSONA_POOLS[id][f]) {
      if (!ore.has(id)) expect(line, `${id} ${f}`).not.toMatch(/俺/);
      if (ore.has(id)) expect(line, `${id} ${f}`).not.toMatch(/(^|[^わ])私|僕/);
      if (id !== 'npc_24_watt') expect(line, `${id} ${f}`).not.toMatch(/僕/);
      if (id === 'npc_19_celine') expect(line).not.toMatch(/あたし|(^|[^わ])私/);
    }
    expect(NPC_BY_ID.npc_26_monica).toBeTruthy();
  });
  it('主人公の返す言葉と札は日本語・英語の両方にある', () => {
    const keys = Object.keys(ja).filter((k) => k.startsWith('cin.rest.'));
    expect(keys.length).toBeGreaterThan(40);
    for (const k of keys) expect((en as Record<string, string>)[k], k).toBeTruthy();
    for (const tp of ['idea', 'trust', 'worry', 'tired', 'self']) for (const r of ['join', 'pass', 'probe']) expect((ja as Record<string, string>)[`cin.rest.c.${tp}.${r}`]).toBeTruthy();
  });
});
