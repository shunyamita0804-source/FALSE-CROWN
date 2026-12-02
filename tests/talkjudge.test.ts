/**
 * 全競技共通の会話の判定（設計メモ 2026-12-01 の 2.3 口調・2.4 嘘と見抜き、④）。core/talkjudge.ts
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { buildCtx, newSlot } from '../src/core/runner';
import { rel, rngOf } from '../src/core/state';
import { catchLie, lieCatchP, liesCaughtOf, mannerDelta, noteTj, settleTalkJudge, TALK_JUDGE, type TjHolder } from '../src/core/talkjudge';
import { CG, type CgState } from '../src/matches/cg';
import { ADJ, HS, type HsState } from '../src/matches/hs';
import { Rng } from '../src/core/rng';
import { OB, viewOf, type ObState } from '../src/matches/ob';
import type { AiCtx } from '../src/matches/types';
import { freshState, simulate } from './helpers';

const npc = ALL_IDS.find((x) => x !== 'hero') as CharId;
function ctxWith(seed: number, P: Partial<AiCtx['personality']> = {}) {
  const state = freshState(seed);
  const ctx = buildCtx(state, npc, 'ob', rngOf(state));
  ctx.personality = { ...ctx.personality, ...P };
  return { state, ctx };
}

describe('嘘の見抜き', () => {
  it('嘘でなければ見抜かない。自分で見たことと食い違えば必ず見抜く。確率は上限 50%', () => {
    const { ctx } = ctxWith(1, { suspicion: 100 });
    expect(catchLie(ctx, 'hero', false)).toBe(false);
    expect(catchLie(ctx, 'hero', true, true)).toBe(true);
    ctx.liesCaught = () => 10;
    ctx.relation = () => ({ like: -50, trust: 0, wary: 100, debt: 0, hostility: 50, threat: 0 });
    expect(lieCatchP(ctx, 'hero')).toBeLessThanOrEqual(TALK_JUDGE.lie.cap);
  });

  it('疑い深い人・前に見抜かれた人ほど見抜かれやすく、信頼している相手の嘘は見抜きにくい', () => {
    const a = ctxWith(2, { suspicion: 20 }).ctx;
    const b = ctxWith(2, { suspicion: 90 }).ctx;
    expect(lieCatchP(b, 'hero')).toBeGreaterThan(lieCatchP(a, 'hero'));
    const before = lieCatchP(a, 'hero');
    a.liesCaught = () => 2;
    expect(lieCatchP(a, 'hero')).toBeGreaterThan(before);
    const base = a.relation('hero');
    a.relation = () => ({ ...base, trust: 95 });
    expect(lieCatchP(a, 'hero')).toBeLessThan(before + 0.2);
  });

  it('見抜かれると、相手からの信頼が下がり、大会の中の回数が増える（同じ出来事は 1 回だけ）', () => {
    const state = freshState(3);
    const s: TjHolder = {};
    const t0 = rel(state, npc, 'hero').trust;
    noteTj(s, { kind: 'caught', a: 'hero', b: npc });
    settleTalkJudge(state, s);
    settleTalkJudge(state, s);
    expect(rel(state, npc, 'hero').trust).toBe(t0 + TALK_JUDGE.lie.relCaught.trust);
    expect(liesCaughtOf(state, 'hero')).toBe(1);
    expect(buildCtx(state, npc, 'cg', rngOf(state)).liesCaught?.('hero')).toBe(1);
  });

  it('ゲート：自分の選択と違う門を伝えると嘘になり、主人公の画面には出ない', () => {
    const state = freshState(4);
    const slot = newSlot(state, 'cg', ALL_IDS, 'free');
    const s = slot.state as CgState;
    for (const p of s.players) CG.submit(s, p, { t: 'ready' });
    const [a, b] = s.players.filter((p) => p !== 'hero');
    CG.submit(s, 'hero', { t: 'pick', gate: 'red' });
    CG.submit(s, 'hero', { t: 'offer', kind: 'tell', to: a, about: 'hero', gate: 'blue' });
    CG.submit(s, 'hero', { t: 'offer', kind: 'tell', to: b, about: 'hero', gate: 'red' });
    const [lie, truth] = s.offers.slice(-2);
    expect(lie.lie).toBe(true);
    expect(truth.lie).toBeUndefined();
    CG.submit(s, a, { t: 'pick', gate: 'red' });
    CG.submit(s, a, { t: 'offer', kind: 'tell', to: 'hero', about: a, gate: 'white' });
    expect(s.offers[s.offers.length - 1].lie).toBe(true);
    // 主人公に届いた話には、嘘かどうかは付かない（自分の話は自分で分かる）
    expect(JSON.stringify(CG.view(s, 'hero').inbox)).not.toContain('"lie"');
  });

  it('ハイスト：決めている手と違う行き先を伝えると嘘になる', () => {
    const P = ALL_IDS.slice(0, 12) as CharId[];
    const s = HS.init(P, Rng.from(5), { priority: P }) as HsState;
    const [i1, i2] = s.players.filter((p) => s.side[p] === 'intruder');
    HS.submit(s, i1, { t: 'act', a: { k: 'wait' } });
    const other = ADJ[s.pos[i1]][0];
    HS.submit(s, i1, { t: 'offer', kind: 'tellPlan', to: i2, zone: other });
    HS.submit(s, i1, { t: 'offer', kind: 'tellPlan', to: s.players.filter((p) => s.side[p] === 'intruder')[2], zone: s.pos[i1] });
    const [lie, truth] = s.offers.slice(-2);
    expect(lie.lie).toBe(true);
    expect(truth.lie).toBeUndefined();
  });

  it('アウトブレイク：口で言った状態が嘘なら、見抜いた人は記録を読みに使わない', () => {
    let doubted = 0;
    for (let seed = 1; seed <= 40 && !doubted; seed++) {
      const state = freshState(seed);
      const slot = newSlot(state, 'ob', ALL_IDS, 'free', { heroRole: 'carrier' });
      const s = slot.state as ObState;
      for (const p of s.players) OB.submit(s, p, { t: 'ready' });
      const a = s.players.find((p) => p !== 'hero')!;
      state.actors[a].rel.hero = { ...rel(state, a, 'hero'), trust: 10, wary: 90 };
      OB.submit(s, 'hero', { t: 'offer', kind: 'tell', to: a, claim: { status: 'clean' } });
      const o = s.offers[s.offers.length - 1];
      expect(o.lie).toBe(true);
      expect(JSON.stringify(viewOf(s, 'hero'))).toContain('"lie"'); // 自分の話は自分で分かる
      const mv = OB.ai(viewOf(s, a), buildCtx(state, a, 'ob', rngOf(state)));
      OB.submit(s, a, mv);
      if (o.reply === 'no') {
        doubted++;
        expect(s.notes.find((n) => n.owner === a && n.about === 'hero' && n.src === 'said')?.doubted).toBe(true);
        expect(s.tj?.some((e) => e.kind === 'caught' && e.a === 'hero' && e.b === a)).toBe(true);
      }
    }
    expect(doubted).toBeGreaterThan(0);
  });

  it('CPU だけ：NPC どうしの嘘が見抜かれる割合は 15〜40%（設計メモ 6.2 の目安）', () => {
    for (const id of ['cg', 'ob']) {
      let lies = 0;
      let caught = 0;
      for (let seed = 1; seed <= 30; seed++) {
        const s = simulate(id, seed).slot.state as (CgState | ObState) & TjHolder;
        for (const o of s.offers as { lie?: boolean; to: CharId | CharId[] }[]) if (o.lie && (Array.isArray(o.to) ? o.to[0] : o.to) !== 'hero') lies++;
        caught += (s.tj ?? []).filter((e) => e.kind === 'caught').length;
      }
      const r = caught / lies;
      console.log(id, '嘘', lies, '見抜かれた', caught, +r.toFixed(2));
      expect(lies).toBeGreaterThan(20);
      expect(r).toBeGreaterThan(0.15);
      expect(r).toBeLessThan(0.4);
    }
  }, 300000);
});

describe('口調', () => {
  it('対等は今までと同じ（借りが無ければ 0）', () => {
    const { ctx } = ctxWith(5);
    ctx.relation = () => ({ like: 0, trust: 40, wary: 30, debt: 0, hostility: 0, threat: 30 });
    expect(mannerDelta(ctx, 'equal', 'hero')).toBe(0);
    expect(mannerDelta(ctx, undefined, 'hero')).toBe(0);
  });
  it('丁寧は温厚な人に、強く押すは従う傾向の強い人・下位の人に効き、プライドの高い人には逆効果', () => {
    const warm = ctxWith(6, { warmth: 90, rational: 20 }).ctx;
    const cold = ctxWith(6, { warmth: 10, rational: 90 }).ctx;
    expect(mannerDelta(warm, 'polite', 'hero')).toBeGreaterThan(mannerDelta(cold, 'polite', 'hero'));
    const meek = ctxWith(7, { followership: 90, pride: 10 }).ctx;
    const proud = ctxWith(7, { followership: 20, pride: 95 }).ctx;
    expect(mannerDelta(meek, 'push', 'hero')).toBeGreaterThan(0);
    expect(mannerDelta(proud, 'push', 'hero')).toBeLessThan(0);
    expect(mannerDelta(meek, 'push', 'hero', 1)).toBeGreaterThan(mannerDelta(meek, 'push', 'hero', 0));
  });
  it('丁寧に頼んで受けてもらうと借りが残り、その相手からの頼みを断りにくい。強く押すと好意が少し下がる', () => {
    const state = freshState(8);
    const s: TjHolder = {};
    const like0 = rel(state, npc, 'hero').like;
    noteTj(s, { kind: 'polite', a: npc, b: 'hero' });
    noteTj(s, { kind: 'push', a: 'hero', b: npc });
    settleTalkJudge(state, s);
    expect(rel(state, npc, 'hero').debt).toBe(TALK_JUDGE.manner.relPolite.debt);
    expect(rel(state, npc, 'hero').like).toBe(like0 + TALK_JUDGE.manner.relPush.like);
    // 借りのある相手（主人公）からの頼みは、口調に関わらず少し受けやすい
    const ctx = buildCtx(state, npc, 'ob', rngOf(state));
    expect(mannerDelta(ctx, 'equal', 'hero')).toBeGreaterThan(0);
  });
  it('NPC も頼む札に口調を付ける（丁寧・強く押すの両方が出る）', () => {
    const m: Record<string, number> = {};
    for (let seed = 1; seed <= 10; seed++) for (const o of (simulate('ob', seed).slot.state as ObState).offers) if (o.manner) m[o.manner] = (m[o.manner] ?? 0) + 1;
    expect(m.polite ?? 0).toBeGreaterThan(0);
    expect(m.push ?? 0).toBeGreaterThan(0);
  }, 120000);
});
