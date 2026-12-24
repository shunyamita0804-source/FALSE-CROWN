/**
 * クラウン・ゲートの門の依頼（メダル）と「情報・約束」一覧（本人の依頼 2026-11-30、docs/day1_proto.md）。
 * 2026-12-01 本人の決定で、競技中の個人間のメダルのやり取りは無し（gate.deal.maxPieces = 0、無料の頼みだけ）。
 * 有料の依頼の仕組みは止めてあるだけなので、下の 2 つの describe は上限を一時的に 3 に戻して確かめる。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ALL_IDS, NPC_IDS, type CharId, type NpcId } from '../src/data/characters';
import { buildCtx, newSlot, runToEnd } from '../src/core/runner';
import { rngOf } from '../src/core/state';
import { betrayChance, CG, CG_DEAL, CG_DESK, dealOn, type CgMove, type CgState, type CgView } from '../src/matches/cg';
import { cgInfoCards, cgInfoPeople } from '../src/matches/cginfo';
import { applyGateSocial } from '../src/core/day1proto';
import { addFriend, formTrueAlliance, friendOf } from '../src/core/friendship';
import type { GameState } from '../src/core/types';
import { freshState } from './helpers';

const NPC = NPC_IDS as NpcId[];

function setup(seed: number) {
  const state = freshState(seed);
  const slot = newSlot(state, 'cg', ALL_IDS, 'free');
  const s = slot.state as CgState;
  for (const p of s.players) CG.submit(s, p, { t: 'ready' });
  return { state, slot, s };
}
const sub = (state: GameState, s: CgState, p: CharId, m: CgMove) => { CG.submit(s, p, m); CG.settle!(state, s); };
/** 有料の依頼の仕組みを確かめる間だけ、上限を元の 3 に戻す */
const withPaid = () => { let keep = 0; beforeAll(() => { keep = CG_DEAL.maxPieces; CG_DEAL.maxPieces = 3; }); afterAll(() => { CG_DEAL.maxPieces = keep; }); };
const finishRound = (s: CgState, picks: Partial<Record<CharId, 'red' | 'blue' | 'white'>>) => {
  for (const [p, g] of Object.entries(picks)) CG.submit(s, p as CharId, { t: 'pick', gate: g! });
  for (const p of s.players) if (!s.ready[p]) CG.submit(s, p, { t: 'ready' });
};

describe('競技中の個人間のメダルのやり取り無し（既定、2026-12-01）', () => {
  it('メダルを付けた頼みは出せない。無料の頼みは出せて、成立してもメダルは動かない', () => {
    expect(CG_DEAL.maxPieces).toBe(0);
    const { state, s } = setup(3);
    const b = NPC[0];
    state.actors.hero.pieces = 5;
    expect(CG.validate(s, 'hero', { t: 'offer', kind: 'request', to: b, gate: 'white', doer: b, pieces: 1 })).toBe(false);
    sub(state, s, 'hero', { t: 'offer', kind: 'request', to: b, gate: 'white', doer: b, pieces: 0 });
    sub(state, s, b, { t: 'reply', offer: s.offers[0].id, yes: true });
    expect(dealOn(s.offers[0])).toBe(true);
    expect(state.actors.hero.pieces).toBe(5);
    // 値段を言い返すこともできない
    expect(CG.validate(s, b, { t: 'reply', offer: s.offers[0].id, yes: false, price: 1 })).toBe(false);
  });
  it('CPU だけで最後まで：NPC も頼むが無料だけ。誰の所持メダルも動かない', () => {
    let asks = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const state = freshState(seed);
      const before = Object.fromEntries(ALL_IDS.map((p) => [p, state.actors[p].pieces]));
      const slot = newSlot(state, 'cg', ALL_IDS, 'free');
      runToEnd(state, slot);
      const s = slot.state as CgState;
      asks += s.offers.filter((o) => o.kind === 'request').length;
      expect(s.offers.every((o) => (o.pieces ?? 0) === 0)).toBe(true);
      // 動くのは管理人の窓口への代金だけ（参加者どうしでは動かない）
      for (const p of ALL_IDS) expect(state.actors[p].pieces).toBe(before[p] - Object.entries(s.desk ?? {}).filter(([k, r]) => r.paid && k.endsWith(`:${p}`)).length * CG_DESK.cost);
    }
    expect(asks).toBeGreaterThan(0);
  });
});

describe('門の依頼（メダル。いまは止めてある仕組み）', () => {
  withPaid();
  it('主人公から頼む：承諾でその場で前払い。何度反映しても、保存して読み直しても二重に払わない', () => {
    const { state, s } = setup(1);
    const b = NPC[0];
    state.actors.hero.pieces = 5;
    const before = state.actors[b].pieces;
    sub(state, s, 'hero', { t: 'offer', kind: 'request', to: b, gate: 'white', doer: b, pieces: 2 });
    sub(state, s, b, { t: 'reply', offer: s.offers[0].id, yes: true, keep: true });
    expect(dealOn(s.offers[0])).toBe(true);
    expect(state.actors.hero.pieces).toBe(3);
    expect(state.actors[b].pieces).toBe(before + 2);
    CG.settle!(state, s);
    CG.settle!(state, s);
    // セーブ復帰（JSON で書いて読む）
    const re = JSON.parse(JSON.stringify(state)) as GameState;
    const rs = JSON.parse(JSON.stringify(s)) as CgState;
    CG.settle!(re, rs);
    expect(re.actors.hero.pieces).toBe(3);
    expect(re.actors[b].pieces).toBe(before + 2);
    // 一覧：相手・門・状態・メダルが出る
    const card = cgInfoCards(CG.view(rs, 'hero'), 0).find((c) => c.kind === 'request')!;
    expect(card).toMatchObject({ who: b, gate: 'white', status: 'agreed', pieces: { n: 2, dir: 'paid', settled: true } });
  });

  it('所持不足では成立しない（借金にしない）。頼む画面でも所持より多くは出せない数の上限がある', () => {
    const { state, s } = setup(2);
    const b = NPC[1];
    state.actors.hero.pieces = 1;
    sub(state, s, 'hero', { t: 'offer', kind: 'request', to: b, gate: 'blue', doer: b, pieces: 2 });
    sub(state, s, b, { t: 'reply', offer: s.offers[0].id, yes: true });
    expect(s.offers[0].void).toBe('funds');
    expect(dealOn(s.offers[0])).toBe(false);
    expect(state.actors.hero.pieces).toBe(1);
    expect(CG.validate(s, 'hero', { t: 'offer', kind: 'request', to: NPC[2], gate: 'blue', doer: NPC[2], pieces: CG_DEAL.maxPieces + 1 })).toBe(false);
    expect(cgInfoCards(CG.view(s, 'hero'), 0).find((c) => c.kind === 'request')!.status).toBe('void');
  });

  it('値段を言われる → 払って頼む。頼まれる側として受ける → メダルをもらう。断る・古いラウンドの話には答えられない', () => {
    const { state, s } = setup(3);
    const [b, c] = NPC;
    state.actors.hero.pieces = 4;
    sub(state, s, 'hero', { t: 'offer', kind: 'request', to: b, gate: 'white', doer: b, pieces: 0 });
    sub(state, s, b, { t: 'reply', offer: s.offers[0].id, yes: false, tone: 'req_price', price: 2, keep: true });
    const counter = s.offers.find((o) => o.id === s.offers[0].counter)!;
    expect(counter).toMatchObject({ from: b, doer: b, pieces: 2, delivered: true });
    sub(state, s, 'hero', { t: 'reply', offer: counter.id, yes: true });
    expect(state.actors.hero.pieces).toBe(2);
    // 一覧は言い直した後の話だけ
    expect(cgInfoCards(CG.view(s, 'hero'), 0).filter((x) => x.kind === 'request')).toHaveLength(1);
    // c から主人公への頼み（主人公が入る、c が払う）
    state.actors[c].pieces = 3;
    sub(state, s, c, { t: 'offer', kind: 'request', to: 'hero', gate: 'blue', doer: 'hero', pieces: 1 });
    sub(state, s, 'hero', { t: 'reply', offer: s.offers[s.offers.length - 1].id, yes: true });
    expect(state.actors.hero.pieces).toBe(3);
    expect(state.actors[c].pieces).toBe(2);
    // 次のラウンドへ進むと、前のラウンドの話には答えられない
    const old = s.offers.length;
    sub(state, s, NPC[3], { t: 'offer', kind: 'request', to: 'hero', gate: 'red', doer: 'hero', pieces: 1 });
    finishRound(s, {});
    for (const p of s.players) CG.submit(s, p, { t: 'ready' });
    for (const p of s.players) CG.submit(s, p, { t: 'ready' });
    expect(s.round).toBe(1);
    expect(CG.validate(s, 'hero', { t: 'reply', offer: s.offers[old].id, yes: true })).toBe(false);
    expect(CG.view(s, 'hero').inbox).toHaveLength(0);
  });

  it('1 人が同じラウンドに受けられる有料の依頼は 1 件まで（矛盾する依頼・二重の受け取りを防ぐ）', () => {
    const { state, s } = setup(4);
    const [b, c] = NPC;
    state.actors[b].pieces = 5;
    state.actors[c].pieces = 5;
    sub(state, s, b, { t: 'offer', kind: 'request', to: 'hero', gate: 'white', doer: 'hero', pieces: 1 });
    sub(state, s, c, { t: 'offer', kind: 'request', to: 'hero', gate: 'red', doer: 'hero', pieces: 1 });
    sub(state, s, 'hero', { t: 'reply', offer: s.offers[0].id, yes: true });
    sub(state, s, 'hero', { t: 'reply', offer: s.offers[1].id, yes: true });
    expect(dealOn(s.offers[0])).toBe(true);
    expect(s.offers[1].void).toBe('taken');
    expect(state.actors[c].pieces).toBe(5);
    // 自分が入る側の有料の依頼は、もう自分から言い出せない
    expect(CG.validate(s, 'hero', { t: 'offer', kind: 'request', to: NPC[2], gate: 'blue', doer: 'hero', pieces: 1 })).toBe(false);
    // NPC も、すでに受けていれば断る（理由に相手の名前は出さない）
    state.actors.hero.pieces = 5;
    sub(state, s, 'hero', { t: 'offer', kind: 'request', to: NPC[4], gate: 'white', doer: NPC[4], pieces: 1 });
    sub(state, s, NPC[4], { t: 'reply', offer: s.offers[s.offers.length - 1].id, yes: true, keep: true });
    sub(state, s, 'hero', { t: 'offer', kind: 'request', to: NPC[4], gate: 'red', doer: NPC[4], pieces: 2 });
    const mv = CG.ai(CG.view(s, NPC[4]), buildCtx(state, NPC[4], 'cg', rngOf(state)));
    expect(mv).toMatchObject({ t: 'reply', yes: false, tone: 'req_taken' });
  });

  it('有料の依頼は無料の頼みより守られる。通常の関係では裏切ることもある。真同盟は必ず守る', () => {
    let paidKept = 0, paidN = 0, freeKept = 0, freeN = 0, allyKept = 0;
    for (let seed = 1; seed <= 60; seed++) {
      for (const paid of [true, false]) {
        const { state, s } = setup(seed * 7 + (paid ? 1 : 0));
        const b = NPC[seed % NPC.length];
        state.actors.hero.pieces = 5;
        // 割に合わない門（白）でも、まず承諾させて（返事の判断は別のテスト）、守るかだけを見る
        const ctx = buildCtx(state, b, 'cg', rngOf(state));
        const keep = paid ? !ctx.rng.chance(betrayChance(ctx, 'hero')) : undefined;
        sub(state, s, 'hero', { t: 'offer', kind: 'request', to: b, gate: 'white', doer: b, pieces: paid ? 2 : 0 });
        sub(state, s, b, { t: 'reply', offer: s.offers[0].id, yes: true, keep });
        const mv = CG.ai(CG.view(s, b), buildCtx(state, b, 'cg', rngOf(state)));
        const g = mv.t === 'final' || mv.t === 'plan' ? mv.gate : null;
        if (paid) { paidN++; if (g === 'white') paidKept++; } else { freeN++; if (g === 'white') freeKept++; }
      }
      // 真同盟
      const state = freshState(seed + 500);
      const b = NPC[seed % NPC.length];
      state.friend![b] = 100;
      formTrueAlliance(state, b);
      const slot = newSlot(state, 'cg', ALL_IDS, 'free');
      const s = slot.state as CgState;
      for (const p of s.players) CG.submit(s, p, { t: 'ready' });
      state.actors.hero.pieces = 5;
      const ctx = buildCtx(state, b, 'cg', rngOf(state));
      expect(betrayChance(ctx, 'hero')).toBe(0);
      sub(state, s, 'hero', { t: 'offer', kind: 'request', to: b, gate: 'white', doer: b, pieces: 1 });
      sub(state, s, b, { t: 'reply', offer: s.offers[0].id, yes: true, keep: true });
      const mv = CG.ai(CG.view(s, b), buildCtx(state, b, 'cg', rngOf(state)));
      if ((mv.t === 'final' || mv.t === 'plan') && mv.gate === 'white') allyKept++;
    }
    const paidRate = paidKept / paidN, freeRate = freeKept / freeN;
    expect(paidRate).toBeGreaterThan(0.75);
    expect(paidRate).toBeLessThan(1);
    // 素直さ・約束の固い人（裏の性格。2026-11-30）は無料の頼みも守るので、差は前より小さい。
    // 12-21 ゲートの読みの直しで 0 点を嫌う人が増え、白へ行く無料の頼みも守られやすくなった（無料 0.75→0.85、有料 0.92 のまま）
    expect(paidRate - freeRate).toBeGreaterThan(0.05);
    expect(allyKept).toBe(60);
  });

  it('同じ約束を開き直し・再開で引き直さない：本心は受けた時に一度だけ決まり、保存に残る', () => {
    const { state, s } = setup(9);
    const b = NPC[3];
    state.actors.hero.pieces = 5;
    sub(state, s, 'hero', { t: 'offer', kind: 'request', to: b, gate: 'white', doer: b, pieces: 1 });
    sub(state, s, b, { t: 'reply', offer: s.offers[0].id, yes: true, keep: false });
    const rs = JSON.parse(JSON.stringify(s)) as CgState;
    expect(CG.view(rs, b).myResolve[s.offers[0].id]).toBe(false);
    // 主人公の view には、相手の本心は出ない
    expect(JSON.stringify(CG.view(rs, 'hero'))).not.toContain('myResolve":{"');
    expect(CG.view(rs, 'hero').myResolve).toEqual({});
    expect(JSON.stringify(CG.view(rs, 'hero').requests)).not.toContain('resolve');
  });

  it('有料の約束を破ると、無料より大きく友好度と信頼が下がり、相手が覚える。払ったメダルは返らない', () => {
    const { state, s } = setup(10);
    const [b, c] = NPC;
    state.actors.hero.pieces = 6;
    sub(state, s, 'hero', { t: 'offer', kind: 'request', to: b, gate: 'white', doer: b, pieces: 2 });
    sub(state, s, b, { t: 'reply', offer: s.offers[0].id, yes: true, keep: false });
    sub(state, s, 'hero', { t: 'offer', kind: 'request', to: c, gate: 'white', doer: c, pieces: 0 });
    sub(state, s, c, { t: 'reply', offer: s.offers[1].id, yes: true });
    addFriend(state, 'hero', b, 30);
    addFriend(state, 'hero', c, 30);
    const fb = friendOf(state, b), fc = friendOf(state, c);
    const tb = state.actors.hero.rel[b].trust;
    const pieces = state.actors.hero.pieces;
    finishRound(s, { [b]: 'red', [c]: 'red' });
    applyGateSocial(state, s);
    applyGateSocial(state, s);
    expect(friendOf(state, b) - fb).toBeLessThanOrEqual(Math.round(CG_DEAL.friendPaidBroke * 0.8)); // 下がる幅は疑い深さで 0.8〜1.2 倍
    expect(friendOf(state, b) - fb).toBeLessThan(friendOf(state, c) - fc);
    expect(state.actors.hero.rel[b].trust).toBeLessThan(tb);
    expect(state.flags[`gatePromise:${b}`]).toBe('paidTheyBroke');
    expect(state.flags[`gatePromise:${c}`]).toBe('theyBroke');
    expect(state.actors.hero.pieces).toBe(pieces);
    // 一覧：公開の後に「違反」
    const cards = cgInfoCards(CG.view(s, 'hero'), 0).filter((x) => x.kind === 'request');
    expect(cards.map((x) => x.status)).toEqual(['broken', 'broken']);
  });

  it('競技の点と所持メダルは混ざらない', () => {
    const { state, s } = setup(11);
    const b = NPC[0];
    state.actors.hero.pieces = 5;
    sub(state, s, 'hero', { t: 'offer', kind: 'request', to: b, gate: 'white', doer: b, pieces: 2 });
    sub(state, s, b, { t: 'reply', offer: s.offers[0].id, yes: true, keep: true });
    expect(s.totals.hero).toBe(0);
    expect(s.totals[b]).toBe(0);
    finishRound(s, { hero: 'white', [b]: 'white' });
    expect(s.totals.hero).toBe(s.conf[0].white);
    expect(s.totals[b]).toBe(s.conf[0].white);
    expect(state.actors.hero.pieces).toBe(3);
  });

  it('CPU だけで最後まで：NPC どうしも依頼し、メダルが減って負にならず、全員の合計は変わらない', () => {
    let deals = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const state = freshState(seed);
      const total = ALL_IDS.reduce((a, p) => a + state.actors[p].pieces, 0);
      const slot = newSlot(state, 'cg', ALL_IDS, 'free');
      runToEnd(state, slot);
      const s = slot.state as CgState;
      deals += s.offers.filter((o) => dealOn(o) && (o.pieces ?? 0) > 0).length;
      expect(ALL_IDS.every((p) => state.actors[p].pieces >= 0)).toBe(true);
      // 参加者どうしの依頼では合計は変わらない（管理人の窓口への代金の分だけ減る）
      expect(ALL_IDS.reduce((a, p) => a + state.actors[p].pieces, 0)).toBe(total - Object.values(s.desk ?? {}).filter((r) => r.paid).length * CG_DESK.cost);
      // 1 人 1 ラウンド 1 件まで
      for (let r = 0; r < 5; r++) for (const p of ALL_IDS) expect(s.offers.filter((o) => o.round === r && o.doer === p && dealOn(o) && (o.pieces ?? 0) > 0).length).toBeLessThanOrEqual(1);
    }
    expect(deals).toBeGreaterThan(0);
  });
});

describe('情報・約束の一覧', () => {
  withPaid();
  it('同じ人への提案が 2 つ（返事待ちと承諾済み）と、その人からの依頼があっても 1 枚。返事待ちの提案は門の移り変わりに数えない', () => {
    const { state, s } = setup(14);
    const b = NPC[4];
    CG.submit(s, 'hero', { t: 'offer', kind: 'propose', to: [b], terms: { hero: 'red', [b]: 'red' } });
    CG.submit(s, 'hero', { t: 'offer', kind: 'propose', to: [b], terms: { hero: 'blue', [b]: 'red' } });
    CG.submit(s, b, { t: 'reply', offer: s.offers[1].id, yes: true });
    state.actors[b].pieces = 3;
    sub(state, s, b, { t: 'offer', kind: 'request', to: 'hero', gate: 'blue', doer: 'hero', pieces: 1 });
    sub(state, s, 'hero', { t: 'reply', offer: s.offers[2].id, yes: true });
    const cards = cgInfoCards(CG.view(s, 'hero') as CgView, 0).filter((x) => x.who === b);
    expect(cards).toHaveLength(1);
    expect(cards[0].gates!.map((g) => g.gate)).toEqual(['red']);
    expect(cards[0].parts!.some((p) => p.meDoer && p.gate === 'blue')).toBe(true);
  });
  it('約束した人に行き先を聞いて「まだ決めていない」と言われても、2 枚にならず、約束の門のまま（本人の指摘 2026-11-30）', () => {
    const { s } = setup(13);
    const b = NPC[2];
    CG.submit(s, 'hero', { t: 'offer', kind: 'propose', to: [b], terms: { hero: 'red', [b]: 'white' } });
    CG.submit(s, b, { t: 'reply', offer: s.offers[0].id, yes: true });
    CG.submit(s, 'hero', { t: 'offer', kind: 'ask', to: b });
    CG.submit(s, b, { t: 'reply', offer: s.offers[1].id, yes: true, answer: null });
    const cards = cgInfoCards(CG.view(s, 'hero') as CgView, 0).filter((x) => x.who === b);
    expect(cards).toHaveLength(1);
    expect(cards[0].gate).toBe('white');
    expect(cards[0].gates!.map((g) => g.gate)).toEqual(['white']);
    expect(cards[0].changed).toBe(false);
    expect(cards[0].parts!.map((p) => `${p.kind}:${p.status}`)).toEqual(['promise:agreed', 'plan:said']);
  });

  it('本人の予定・約束・伝聞・勧めを分け、言った門が変わると「変更あり」。未公開の選択・他人どうしの話は出ない', () => {
    const { state, s } = setup(12);
    const [b, c, d, e] = NPC;
    // 他人どうしの依頼（主人公は知らない）
    state.actors[d].pieces = 5;
    sub(state, s, d, { t: 'offer', kind: 'request', to: e, gate: 'blue', doer: e, pieces: 1 });
    sub(state, s, e, { t: 'reply', offer: s.offers[0].id, yes: true, keep: false });
    // 本人の予定：b は「赤」と言い、後の提案で「青」に同意 → 変更あり
    CG.submit(s, 'hero', { t: 'offer', kind: 'ask', to: b });
    CG.submit(s, b, { t: 'reply', offer: s.offers[1].id, yes: true, answer: 'red', rumor: { about: c, gate: 'white' } });
    CG.submit(s, 'hero', { t: 'offer', kind: 'propose', to: [b], terms: { hero: 'white', [b]: 'blue' } });
    CG.submit(s, b, { t: 'reply', offer: s.offers[2].id, yes: true });
    CG.submit(s, c, { t: 'offer', kind: 'suggest', to: 'hero', gate: 'red' });
    s.offers[3].delivered = true;
    // 本当の選択（未公開）
    CG.submit(s, b, { t: 'pick', gate: 'white' });
    CG.submit(s, c, { t: 'pick', gate: 'blue' });
    const v = CG.view(s, 'hero') as CgView;
    const cards = cgInfoCards(v, 0);
    const kinds = cards.map((x) => `${x.kind}:${x.who}`);
    // 同じ人の約束と本人の予定は 1 枚にまとめ、言った順の門（赤 → 青）と話ごとの状態を持つ
    const mb = cards.filter((x) => x.who === b);
    expect(mb).toHaveLength(1);
    expect(mb[0].parts!.map((p) => p.kind)).toEqual(['plan', 'promise']);
    expect(mb[0].gates!.map((g) => g.gate)).toEqual(['red', 'blue']);
    expect(mb[0].gate).toBe('blue');
    expect(mb[0].parts!.map((p) => p.status)).toEqual(['said', 'agreed']);
    expect(kinds).toContain(`rumor:${c}`);
    expect(kinds).toContain(`advice:${c}`);
    expect(cards.some((x) => x.who === d || x.who === e)).toBe(false);
    expect(cards.filter((x) => x.who === b).every((x) => x.changed)).toBe(true);
    expect(cards.find((x) => x.kind === 'rumor')!.status).toBe('unconfirmed');
    // 未公開の選択（b は白、c は青）はどこにも出ない
    expect(JSON.stringify(cards)).not.toContain('"blue","status":"kept"');
    expect(cards.every((x) => !['kept', 'broken', 'matched', 'mismatched'].includes(x.status))).toBe(true);
    // 公開の後だけ、履行・違反が付く
    finishRound(s, {});
    const after = cgInfoCards(CG.view(s, 'hero') as CgView, 0);
    const ab = after.find((x) => x.who === b)!;
    expect(ab.parts!.map((p) => p.status)).toEqual(['mismatched', 'broken']);
    expect(after.find((x) => x.kind === 'rumor')!.status).toBe('mismatched');
  });

  it('画面は 1 人 1 枚（2026-12-24）：同じ伝聞は話した人をまとめ、本人の話と違えば食い違い。言い直しは新しい話が先で、知らない話は出ない', () => {
    const { s } = setup(15);
    const [b, c, d, e, f, g] = NPC;
    const ask = (to: CharId, answer: 'red' | 'blue' | 'white') => { CG.submit(s, 'hero', { t: 'offer', kind: 'ask', to }); CG.submit(s, to, { t: 'reply', offer: s.offers[s.offers.length - 1].id, yes: true, answer }); };
    let id = 9000;
    const told = (from: CharId, about: CharId, answer: 'red' | 'blue' | 'white') => s.offers.push({ id: id++, round: 0, from: 'hero', kind: 'askAbout', to: [from], about, replies: { [from]: 'yes' }, tone: {}, delivered: true, answer });
    ask(d, 'white');
    ask(c, 'blue');
    told(b, c, 'blue'); told(d, c, 'blue'); told(b, c, 'blue'); // 2 人から同じ話（1 人は 2 回）
    told(b, d, 'red'); // 本人は白
    told(b, e, 'red'); told(b, e, 'white'); // 話した人が言い直した
    told(b, f, 'red'); told(c, f, 'blue'); // 伝聞どうしが違う
    CG.submit(s, g, { t: 'pick', gate: 'red' }); // 主人公が聞いていない人
    const people = cgInfoPeople(CG.view(s, 'hero') as CgView, 0);
    const of = (q: CharId) => people.find((p) => p.who === q)!;
    expect(new Set(people.map((p) => p.who)).size).toBe(people.length);
    expect(people.map((p) => p.who).sort()).toEqual([c, d, e, f].sort());
    expect(of(c)).toMatchObject({ said: 'blue', conflict: null });
    expect(of(c).rumors).toHaveLength(1);
    expect([...of(c).rumors[0].tellers].sort()).toEqual([b, d].sort());
    expect(of(d)).toMatchObject({ said: 'white', conflict: 'self' });
    expect(of(e)).toMatchObject({ own: null, said: null, conflict: null });
    expect(of(e).rumors.map((r) => [r.gate, r.old])).toEqual([['white', false], ['red', true]]);
    expect(of(f).conflict).toBe('rumors');
    expect(people.slice(0, 2).map((p) => p.who).sort()).toEqual([d, f].sort());
    // 公開の後は結果が出るので、食い違いの印は付けない
    finishRound(s, {});
    expect(cgInfoPeople(CG.view(s, 'hero') as CgView, 0).every((p) => p.conflict === null)).toBe(true);
  });
});
