/**
 * インサイトの呼び出しと「組む」の直し（2026-12-19 本人の通し DAY1）：
 * - 当てたのと同じラウンドで組んだ相手に答えを伝えたのに、約束破り（missed）になっていた（モニカの「前の約束、待ってたんだよ？」）
 * - 会議室から呼び出すと全員「手が離せない」：友好度の項が 50 をふつう扱いしていた（DAY1 はほぼ全員が断る）
 * - 呼び捨ての人（レックスたち）が「アレックスさん」と呼んでいた
 * - 扉の外からの呼びかけ・断る理由・教えてもらう時の台詞は、参加者の全員が自分の言い方で持つ
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, POOL_IDS, type CharId } from '../src/data/characters';
import { newSlot } from '../src/core/runner';
import { askOdds, knockNo, knockOdds } from '../src/core/cin_call';
import { CIN_ENGINE as E, cinLaneQuestion, owedLanes, type CinState } from '../src/matches/cin';
import { PERSONA } from '../src/npc/persona';
import { BARE_CALLERS, callS } from '../src/npc/lineCtx';
import { tn } from '../src/npc/speech';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];
function start(seed = 21) {
  const state = freshState(seed);
  const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
  const s = slot.state as CinState;
  E.live?.(s);
  for (let g = 0; g < 400 && s.phase !== 'answer'; g++) {
    const p = E.pending(s)[0];
    if (!p) break;
    E.submit(s, p, E.defaultMove(s, p));
  }
  return s;
}
function toReveal(s: CinState) {
  E.unhold?.(s);
  for (let g = 0; g < 2000 && s.phase !== 'reveal'; g++) {
    if (s.phase === 'answer') { E.timeUp?.(s); continue; }
    const p = E.pending(s)[0];
    if (!p) break;
    E.submit(s, p, E.defaultMove(s, p));
    E.unhold?.(s);
  }
}
const otherTeam = (s: CinState, p: CharId) => s.players.find((x) => s.team[x] && s.team[x] !== s.team[p])!;
const teamOf = (s: CinState, p: CharId) => s.teams.find((t) => t.members.includes(p))!;

describe('インサイト：組んだ相手に教える約束の照合', () => {
  function dealt() {
    const s = start();
    const o = otherTeam(s, 'hero');
    E.submit(s, 'hero', { t: 'deal', to: o });
    // o のチームが答え 0 をこのラウンドで当てた
    teamOf(s, o).adopted.push({ stage: s.stage, lane: 0, cid: null, text: cinLaneQuestion(s, 0).answer, ok: true });
    return { s, o };
  }
  it('当てたばかりで、まだ伝えていない答えが「約束の分」として分かる', () => {
    const { s, o } = dealt();
    expect(owedLanes(s, o, 'hero')).toEqual([0]);
    expect(owedLanes(s, 'hero', o)).toEqual([]);
  });
  it('当てたのと同じラウンドで本当の答えを伝えたら、守ったことになる（前は約束破りになっていた）', () => {
    const { s, o } = dealt();
    s.tips.push({ q: s.qi, stage: s.stage, lane: 0, from: o, to: 'hero', text: cinLaneQuestion(s, 0).answer });
    expect(owedLanes(s, o, 'hero')).toEqual([]);
    toReveal(s);
    expect(s.dealOut?.find((d) => d.from === o && d.to === 'hero')?.kind).toBe('kept');
  });
  it('当てた後に違う言葉を伝えたら嘘、何も伝えなければ約束破り', () => {
    const a = dealt();
    a.s.tips.push({ q: a.s.qi, stage: a.s.stage, lane: 0, from: a.o, to: 'hero', text: 'ちがうことば', sure: true });
    toReveal(a.s);
    expect(a.s.dealOut?.find((d) => d.from === a.o && d.to === 'hero')?.kind).toBe('lied');
    const b = dealt();
    toReveal(b.s);
    expect(b.s.dealOut?.find((d) => d.from === b.o && d.to === 'hero')?.kind).toBe('missed');
  });
});

describe('インサイト：会議室からの呼び出し', () => {
  const day1 = { like: 0, trust: 40, hostility: 0 };
  const base = { risk: 50, ally: false, deal: false, solving: true, n: 1, late: false };
  it('DAY1 のふつうの間柄（友好度 0・信用 40）で、解いている最中の人も 3 割ほどは出てくる', () => {
    const { p, cold } = knockOdds(day1, base);
    expect(p).toBeGreaterThan(0.25);
    expect(p).toBeLessThan(0.35);
    expect(cold).toBe(false);
    expect(knockOdds(day1, { ...base, solving: false }).p).toBeGreaterThan(p);
    expect(knockOdds(day1, { ...base, ally: true }).p).toBeGreaterThan(0.6);
  });
  it('断る理由で文が変わる：信用が低い／嫌い／何度も／終わり際／解いている最中', () => {
    expect(knockNo(day1, true, base)).toBe('refuse');
    expect(knockNo({ like: -30 }, false, base)).toBe('cold');
    expect(knockNo(day1, false, { ...base, n: 2 })).toBe('again');
    expect(knockNo(day1, false, { ...base, late: true })).toBe('late');
    expect(knockNo(day1, false, base)).toBe('solving');
    expect(knockNo(day1, false, { ...base, solving: false })).toBe('busy');
  });
  it('教えてもらう（仮の決め）：組んだ相手・仲の良い人ほど教えてくれ、信用が低いと教えない', () => {
    const c = { morality: 50, greed: 50, ally: false, deal: false, bond: 50, gotFromHero: false, solved: false };
    const plain = askOdds(day1, c);
    expect(plain.p).toBeGreaterThan(0.15);
    expect(plain.p).toBeLessThan(0.35);
    expect(askOdds(day1, { ...c, deal: true }).p).toBeGreaterThan(plain.p + 0.3);
    expect(askOdds({ like: 40, trust: 60 }, c).p).toBeGreaterThan(plain.p);
    expect(askOdds(day1, { ...c, morality: 20, greed: 80 }).lie).toBeGreaterThan(plain.lie);
    expect(askOdds({ like: 0, trust: 20 }, c).never).toBe(true);
  });
});

describe('呼び方', () => {
  it('呼び捨ての人（レックスなど）は「さん」を付けない。ほかの人は付ける', () => {
    expect(BARE_CALLERS.has('npc_25_rex')).toBe(true);
    expect(callS('npc_25_rex', 'アレックス')).toBe('アレックス');
    expect(callS('npc_24_watt', 'アレックス')).toBe('アレックスさん');
    const rex = tn('cin.grill.ask.door.soft', 'npc_25_rex', { name: 'アレックス', team: 'B', with: 'ワット' });
    expect(rex).toContain('アレックス');
    expect(rex).not.toContain('アレックスさん');
  });
  it('参加者の全員が、扉の外からの呼びかけ・断る理由・教えてもらう時の台詞を自分の言い方で持つ', () => {
    const keys = [
      'cin.door.call.0', 'cin.door.call.1', 'cin.door.call.2',
      'cin.knock.no.solving', 'cin.knock.no.again', 'cin.knock.no.late', 'cin.knock.no.cold',
      'cin.askInfo.sure', 'cin.askInfo.think', 'cin.askInfo.hint', 'cin.askInfo.none', 'cin.call.owe',
    ];
    const miss: string[] = [];
    for (const id of POOL_IDS) {
      const lines = (PERSONA[id] as unknown as { lines?: Record<string, string[]> }).lines ?? {};
      for (const k of keys) if (!lines[k]?.length) miss.push(`${id} ${k}`);
    }
    expect(miss).toEqual([]);
  });
  it('扉の外からの呼びかけは名前を呼ぶ（レックスは呼び捨て、ワットは「さん」）', () => {
    for (const lv of [0, 1, 2]) {
      expect(tn(`cin.door.call.${lv}`, 'npc_25_rex', { name: 'アレックス' })).not.toContain('アレックスさん');
      expect(tn(`cin.door.call.${lv}`, 'npc_24_watt', { name: 'アレックス' })).toContain('アレックスさん');
    }
  });
});
