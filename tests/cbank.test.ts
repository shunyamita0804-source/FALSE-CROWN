import { describe, it, expect } from 'vitest';
import { CBANK, CBANK_CONF, cbankAlive, cbankBook, cbankCostGuess, cbankMissing, type CbankMove, type CbankState } from '../src/matches/cbank';
import type { CharId } from '../src/data/characters';
import { Rng } from '../src/core/rng';
import { buildCtx } from '../src/core/runner';
import { freshState } from './helpers';

const POOL: CharId[] = ['npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido', 'npc_05_shiraishi', 'npc_06_kiryu', 'npc_07_tachibana', 'npc_09_asahina', 'npc_10_kujo', 'npc_11_kisaragi', 'npc_15_helena', 'npc_16_yulia', 'npc_17_allen', 'npc_18_lance', 'npc_19_celine', 'npc_20_marlene', 'npc_24_watt', 'npc_25_rex', 'npc_26_monica'];
const seven = (seed: number): CharId[] => ['hero', ...Rng.from(seed * 31 + 7).shuffle([...POOL]).slice(0, 6)];
const mk = (seed = 1, players = seven(seed), opts: Record<string, unknown> = {}) => CBANK.init(players, Rng.from(seed), { priority: Rng.from(seed + 5).shuffle([...players]), bank: Object.fromEntries(players.map((p) => [p, 5])), ...opts });
const go = (s: CbankState, p: CharId, m: CbankMove) => { expect(CBANK.validate(s, p, m), `${s.phase} ${p} ${JSON.stringify(m)}`).toBe(true); CBANK.submit(s, p, m); };
type Strat = (s: CbankState) => { door: 'A' | 'B'; tiers?: number; time?: number; style?: 'stay' | 'quick' } | null;
const g = freshState(5), P = CBANK_CONF.provisional;
/** 1試合を最後まで。主人公の番は strat（null は NPC と同じ考え）、それ以外は CPU と同じ */
function play(seed: number, strat?: Strat, players = seven(seed)): CbankState {
  const s = mk(seed, players), rng = Rng.from(seed * 13 + 1);
  for (let n = 0; n < 2000 && !CBANK.done(s); n++) {
    const p = CBANK.pending(s)[0], mine = p === 'hero' && s.phase === 'plan' ? strat?.(s) : null;
    go(s, p, mine ? { t: 'act', ...mine } : CBANK.ai(CBANK.view(s, p), buildCtx(g, p, 'cbank', rng)));
  }
  expect(CBANK.done(s)).toBe(true);
  return s;
}
/** 数を合わせる自動対戦（手の確かめは play のほうで見ているので省く） */
function sim(seed: number, strat: Strat): CbankState {
  const s = mk(seed), rng = Rng.from(seed * 13 + 1);
  for (let n = 0; n < 2000 && !CBANK.done(s); n++) {
    const p = CBANK.pending(s)[0], mine = p === 'hero' && s.phase === 'plan' ? strat(s) : null;
    CBANK.submit(s, p, mine ? { t: 'act', ...mine } : CBANK.ai(CBANK.view(s, p), buildCtx(g, p, 'cbank', rng)));
  }
  return s;
}
/** x の番になるまで、全員が貯めて、だれも見ない形で進める */
function until(s: CbankState, want: (s: CbankState) => boolean): void {
  for (let n = 0; n < 500 && !want(s); n++) { const p = CBANK.pending(s)[0]; go(s, p, CBANK.defaultMove(s, p)); }
  expect(want(s)).toBe(true);
}
const turnOf = (s: CbankState) => s.order[s.at];
const voteAll = (s: CbankState, yes: boolean) => { while (s.phase === 'meet') go(s, CBANK.pending(s)[0], { t: 'vote', yes }); };

describe('クラウン・バンクの決まり', () => {
  it('毎回、残っている全員が1人ずつ入る。A は必ず50貯めて、帳簿にも50と書く', () => {
    const s = mk(3);
    until(s, (x) => x.lap === 2);
    expect(s.log.length).toBe(7);
    expect(new Set(s.log.map((l) => l.who)).size).toBe(7);
    expect(s.pot).toBe(350);
    expect(cbankBook(s.ledger)).toBe(350);
    expect(s.ledger.every((l) => l.wrote === 50)).toBe(true);
    expect(s.players.every((p) => s.gold[p] === P.start)).toBe(true);
  });
  it('B は開けた段の分だけ引き出し、帳簿には同じ50と嘘を書く。見られていなければ落ちない', () => {
    const s = mk(4);
    until(s, (x) => x.lap === 2 && x.phase === 'plan');
    const x = turnOf(s), pot = s.pot, gold = s.gold[x]!;
    go(s, x, { t: 'act', door: 'B', tiers: 2, time: 40 }); voteAll(s, false);
    const e = s.log.at(-1)!;
    expect(e.took).toBe(Math.round((pot * 2) / 3));
    expect(s.gold[x]).toBe(gold + e.took);
    expect(e.wrote).toBe(50);
    expect(cbankMissing(s)).toBe(e.took + 50);
    expect(s.fallen).toEqual([]);
  });
  it('映されて B なら落ちて、持ち金と賭けた額は金庫へ戻る。3人落ちたらすぐ終わる', () => {
    const s = mk(5);
    for (let n = 1; n <= 3; n++) {
      until(s, (x) => x.phase === 'plan');
      const x = turnOf(s), before = s.pot + (s.gold[x] ?? 0), rest = cbankAlive(s).filter((p) => p !== x).reduce((a, p) => a + s.gold[p]!, 0);
      go(s, x, { t: 'act', door: 'B', tiers: 1 }); voteAll(s, true);
      expect(s.fallen.length).toBe(n);
      expect(s.gold[x]).toBe(0);
      const paid = rest - cbankAlive(s).reduce((a, p) => a + s.gold[p]!, 0);
      expect(s.pot).toBe(before);
      expect(paid).toBeGreaterThanOrEqual(0);
      if (s.phase === 'show') go(s, 'hero', { t: 'ready' });
    }
    expect(CBANK.done(s)).toBe(true);
    expect(CBANK.ranking(s).flat().slice(-3).sort()).toEqual([...s.fallen].sort());
  });
  it('映されて A なら、費用の半分がお詫びになり、残りは金庫へ戻る', () => {
    const s = mk(6);
    until(s, (x) => x.lap === 2 && x.phase === 'plan');
    const x = turnOf(s), pot = s.pot, gold = s.gold[x]!;
    go(s, x, { t: 'act', door: 'A' }); voteAll(s, true);
    const e = s.log.at(-1)!;
    expect(e.cost).toBe(Math.round(pot / 2));
    expect(s.gold[x]).toBe(gold - 50 + e.sorry!);
    expect(e.sorry).toBe(Math.round(e.cost! / 2));
    expect(s.pot).toBe(pot + 50 - e.cost! + Math.round(e.cost! / 2));
    expect(cbankMissing(s)).toBe(0);
  });
  it('見るには過半数がいる（同じ数なら見ない）', () => {
    const s = mk(7);
    until(s, (x) => x.phase === 'plan');
    go(s, turnOf(s), { t: 'act', door: 'B', tiers: 1 });
    let n = 0;
    while (s.phase === 'meet') go(s, CBANK.pending(s)[0], { t: 'vote', yes: n++ < 3 });
    expect(s.log.at(-1)!.watched).toBe(false);
  });
  it('受付で B の回数を聞くと、メダル1枚を払う（足りなければ聞けない）', () => {
    const s = mk(8, undefined, { bank: { hero: 1 } });
    until(s, (x) => x.phase === 'plan' && turnOf(x) === 'hero');
    go(s, 'hero', { t: 'desk' });
    expect(CBANK.view(s, 'hero').bcount).toBe(0);
    expect(s.charges).toEqual([{ who: 'hero', paid: false }]);
    expect(CBANK.validate(s, 'hero', { t: 'desk' })).toBe(false);
  });
  it('ラウンドの終わりに金庫を開けて、消えた額を出し、残りを増やして同じ額ずつ配る。次のラウンドは空の金庫から', () => {
    const s = mk(10);
    until(s, (x) => x.lap === 2 && x.phase === 'plan');
    const x = turnOf(s);
    go(s, x, { t: 'act', door: 'B', tiers: 1 }); voteAll(s, false);
    const took = s.log.at(-1)!.took;
    until(s, (q) => q.phase === 'open');
    const o = CBANK.view(s, 'hero').opens[0];
    expect(P.laps).toContain(o.laps);
    expect(o).toMatchObject({ paid: 350 * o.laps, live: 0, book: 350 * o.laps, gone: took + 50, pot: 350 * o.laps - took - 50, mult: P.mult[0] });
    expect(o.share).toBe(Math.round((o.pot * P.mult[0]) / 7));
    expect(JSON.stringify(CBANK.view(s, 'hero')).includes(`"took":${took}`)).toBe(x === 'hero');
    go(s, 'hero', { t: 'ready' });
    expect([s.round, s.lap, s.pot, s.ledger.length]).toEqual([2, 1, 0, 0]);
  });
  it('中継の費用とお詫びは、消えた額に混ざらない。落ちた人が前に盗んだ分は、戻ったものとして消える', () => {
    const s = mk(18);
    until(s, (x) => x.lap === 2 && x.phase === 'plan');
    const a = turnOf(s); go(s, a, { t: 'act', door: 'A' }); voteAll(s, true);
    expect(cbankMissing(s)).toBe(0);
    until(s, (x) => x.phase === 'plan');
    const b = turnOf(s); go(s, b, { t: 'act', door: 'B', tiers: 1 }); voteAll(s, false);
    expect(cbankMissing(s)).toBe(s.log.at(-1)!.took + 50);
    if (s.laps[0] < 3) return;
    until(s, (x) => x.lap === 3 && x.phase === 'plan' && turnOf(x) === b);
    go(s, b, { t: 'act', door: 'B', tiers: 1 }); voteAll(s, true);
    expect(s.fallen).toEqual([b]);
    expect(cbankMissing(s)).toBe(0);
  });
  it('周の数は、終わるまで見えない', () => {
    const s = mk(16);
    until(s, (x) => x.lap === 2);
    expect('laps' in CBANK.view(s, 'hero')).toBe(false);
  });
  it('中にいた秒数は毎回見える。いつもより長いと、相談の時に「まだ戻らない」', () => {
    const s = mk(17);
    until(s, (x) => x.phase === 'plan' && turnOf(x) !== 'hero');
    go(s, turnOf(s), { t: 'act', door: 'A', style: 'stay' });
    expect(CBANK.view(s, 'hero').clock!.late).toBe(true);
    expect(JSON.stringify(CBANK.view(s, 'hero')).includes('stay')).toBe(false);
    voteAll(s, false);
    expect(CBANK.view(s, 'hero').log.at(-1)!.time).toBeGreaterThan(P.overSec);
  });
  it('分け前は残った人で同じ額。足りない人数は合計の少ない順、同点はパズルの順位', () => {
    const s = mk(9);
    until(s, (x) => x.phase === 'done');
    const v = CBANK.view(s, 'hero').result!;
    expect(new Set(v.rows.map((r) => r.pay)).size).toBe(1);
    expect(v.rows.filter((r) => r.out).length).toBe(3);
    for (let i = 1; i < v.rows.length; i++) expect(v.rows[i - 1].sum > v.rows[i].sum || (v.rows[i - 1].sum === v.rows[i].sum && s.priority.indexOf(v.rows[i - 1].who) < s.priority.indexOf(v.rows[i].who))).toBe(true);
    expect(s.opens.length).toBe(2);
  });
});

describe('見える物', () => {
  it('見る費用の目安は、見えている事だけで出す。だれも盗んでいなければ、本当の費用と同じ', () => {
    const s = mk(19);
    until(s, (x) => x.lap === 2 && x.phase === 'meet');
    expect(cbankCostGuess(CBANK.view(s, 'hero'))).toBe(Math.round(s.pot / 2));
    const t0 = mk(20);
    until(t0, (x) => x.phase === 'plan' && turnOf(x) !== 'hero' && x.at < 5 && x.lap === 2);
    go(t0, turnOf(t0), { t: 'act', door: 'B', tiers: 3, time: 40 }); voteAll(t0, false); until(t0, (x) => x.phase === 'meet');
    expect(cbankCostGuess(CBANK.view(t0, 'hero'))).toBeGreaterThan(t0.pot / 2);
  });
  it('人の持ち金・中での行動・終わる周は、試合の後まで見えない', () => {
    const s = mk(11);
    until(s, (x) => x.lap === 2 && x.phase === 'plan' && turnOf(x) !== 'hero');
    const x = turnOf(s);
    go(s, x, { t: 'act', door: 'B', tiers: 3 });
    const v = CBANK.view(s, 'hero') as unknown as Record<string, unknown>;
    const text = JSON.stringify(v);
    expect(text.includes('"tiers":3')).toBe(false);
    expect(text.includes('laps')).toBe(false);
    expect(typeof v.gold).toBe('number');
    voteAll(s, false);
    const after = CBANK.view(s, 'hero');
    expect(after.log.at(-1)!.open).toBeUndefined();
    expect(after.log.at(-1)!.time).toBeGreaterThan(0);
    expect(after.inside).toBeUndefined();
  });
  it('延長料：60秒までは払わず、超えたら A でも B でも20。本人だけが知り、金庫にも消えた額にも入らない', () => {
    for (const [door, time, fee] of [['A', P.overSec, 0], ['A', P.overSec + 1, 20], ['B', P.overSec + 1, 20], ['A', P.timeMax, 20]] as const) {
      const s = mk(16);
      until(s, (x) => x.lap === 2 && x.phase === 'plan' && turnOf(x) === 'hero');
      const gold = s.gold.hero!, pot = s.pot, gone = cbankMissing(s);
      go(s, 'hero', { t: 'act', door, tiers: 1, time }); voteAll(s, false);
      const e = s.log.at(-1)!, move = door === 'A' ? -50 : e.took;
      expect(e.over ?? 0).toBe(fee);
      expect(s.gold.hero).toBe(gold + move - fee);
      expect(s.pot).toBe(pot - move);
      expect(cbankMissing(s)).toBe(gone + (door === 'B' ? e.took + 50 : 0));
      expect(CBANK.view(s, 'hero').log.at(-1)!.open!.over ?? 0).toBe(fee);
      expect(CBANK.view(s, turnOf(s) === 'hero' ? s.order[0] : turnOf(s)).log.at(-1)!.open).toBeUndefined();
    }
  });
  it('中継された人が延長料を払っても、ほかの人には出さない。落ちた人は払わない', () => {
    for (const door of ['A', 'B'] as const) {
      const s = mk(17);
      until(s, (x) => x.phase === 'plan' && turnOf(x) !== 'hero');
      const x = turnOf(s);
      go(s, x, { t: 'act', door, tiers: 3, time: P.overSec + 5 }); voteAll(s, true);
      expect(s.log.at(-1)!.over).toBe(door === 'A' ? 20 : undefined);
      expect(CBANK.view(s, 'hero').log.at(-1)!.open!.over).toBeUndefined();
      if (door === 'A') expect(CBANK.view(s, x).log.at(-1)!.open!.over).toBe(20);
    }
  });
  it('貯めて戻るだけの NPC は、延長料を払わない', () => {
    for (let seed = 1; seed <= 30; seed++) for (const l of play(seed).log) if (l.act.door === 'A' && l.act.style !== 'stay') expect(l.over).toBeUndefined();
  });
  it('中継された人の行動は、全員に見える', () => {
    const s = mk(12);
    until(s, (x) => x.phase === 'plan' && turnOf(x) !== 'hero');
    go(s, turnOf(s), { t: 'act', door: 'B', tiers: 1 }); voteAll(s, true);
    expect(CBANK.view(s, 'hero').log.at(-1)!.open?.fell).toBe(true);
  });
  it('主人公の番の後：前の人から足りなくなった額が分かり、本当でも嘘でも話せる', () => {
    for (let seed = 1; seed < 60; seed++) {
      const s = mk(seed);
      until(s, (x) => x.lap === 2 && x.phase === 'plan');
      if (s.order.indexOf('hero') < 1) continue;
      while (turnOf(s) !== 'hero') { const x = turnOf(s); go(s, x, { t: 'act', door: 'B', tiers: 1 }); voteAll(s, false); go(s, 'hero', { t: 'ready' }); }
      const before = s.pot;
      go(s, 'hero', { t: 'act', door: 'A' }); voteAll(s, false); go(s, 'hero', { t: 'ready' });
      const v = CBANK.view(s, 'hero');
      expect(v.phase).toBe('claim');
      expect(v.after!.gap).toBeGreaterThan(50);
      expect(before).toBeLessThan(350);
      go(s, 'hero', { t: 'claim', k: 'ok' });
      expect(s.claims.at(-1)!.false).toBe(true);
      return;
    }
    throw Error('hero turn not found');
  });
});

describe('NPC', () => {
  it('嘘をつかない相手は、盗んだ後に聞かれると答えをにごす', () => {
    const s = mk(14, undefined, { honest: seven(14).slice(1) });
    until(s, (x) => x.phase === 'plan' && turnOf(x) !== 'hero' && x.lap === 2 && x.at < 5);
    const thief = turnOf(s);
    go(s, thief, { t: 'act', door: 'B', tiers: 1 }); voteAll(s, false); go(s, 'hero', { t: 'ready' });
    until(s, (x) => x.phase === 'plan' && turnOf(x) !== 'hero');
    go(s, turnOf(s), { t: 'act', door: 'A' });
    go(s, 'hero', { t: 'word', k: 'ask', to: thief });
    expect(s.talk.at(-1)!.k).toBe('dodge');
    expect(CBANK.validate(s, 'hero', { t: 'word', k: 'calm' })).toBe(false);
  });
  it('途中のセーブ（JSON）から同じ形で続けられる', () => {
    let s = mk(15);
    const rng = Rng.from(3);
    for (let n = 0; n < 2000 && !CBANK.done(s); n++) {
      s = JSON.parse(JSON.stringify(s)) as CbankState;
      const p = CBANK.pending(s)[0];
      go(s, p, CBANK.ai(CBANK.view(s, p), buildCtx(g, p, 'cbank', rng)));
    }
    expect(CBANK.ranking(s).flat().length).toBe(7);
  });
  it('主人公がいなくても、5〜7人で終わりまで進む', () => {
    for (const n of [5, 6, 7]) for (let seed = 1; seed <= 20; seed++) expect(CBANK.ranking(play(seed, undefined, POOL.slice(seed % 8, (seed % 8) + n))).flat().length).toBe(n);
  });
  it('館で同盟を組んだ相手がいても、NPC がだれも B へ行かない試合はまれ（2026-12-30 本人の指摘）。とても素直な人は、ほとんど盗まない', () => {
    const honest: CharId = 'npc_09_asahina', N = 80;
    for (const difficulty of ['easy', 'normal', 'hard'] as const) {
      let none = 0, thefts = 0, hers = 0, first = 0;
      for (let seed = 1; seed <= N; seed++) {
        // 本人が遊んだ時の顔ぶれ。DAY6 では、ほとんどの人がだれかと組んでいる
        const ids = Rng.from(seed * 31 + 7).shuffle<CharId>(['hero', 'npc_04_mido', honest, 'npc_16_yulia', 'npc_17_allen', 'npc_20_marlene', 'npc_26_monica']);
        const mate = (p: CharId) => { const i = ids.indexOf(p); return ids.filter((q, j) => q !== p && i < 6 && j < 6 && Math.floor(i / 3) === Math.floor(j / 3)); };
        const s = mk(seed, ids), rng = Rng.from(seed * 13 + 1), game = { ...g, difficulty };
        for (let n = 0; n < 2000 && !CBANK.done(s); n++) {
          const p = CBANK.pending(s)[0];
          CBANK.submit(s, p, p === 'hero' && s.phase === 'plan' ? { t: 'act', door: 'A' } : CBANK.ai(CBANK.view(s, p), { ...buildCtx(game, p, 'cbank', rng), allies: mate(p) }));
        }
        const b = s.log.filter((l) => l.who !== 'hero' && l.act.door === 'B');
        if (!b.length) none++;
        thefts += b.length; first += b.filter((l) => l.round === 1 && l.lap === 1).length;
        if (b.some((l) => l.who === honest)) hers++;
      }
      expect(none / N, `${difficulty} だれも盗まない試合`).toBeLessThan(0.1);
      expect(thefts / N, `${difficulty} 盗む回数`).toBeGreaterThan(1.8);
      expect(thefts / N, `${difficulty} 盗む回数`).toBeLessThan(4);
      expect(hers / N, `${difficulty} エミリー`).toBeLessThan(0.15);
      expect(first).toBe(0);
    }
  }, 60000);
  it('自動対戦：正直に貯めるだけでも、盗むだけでも、長居だけでも勝ち続けられない', () => {
    const N = Number(process.env.CBANK_SIM ?? 60);
    const all: Record<string, Strat> = {
      'NPCと同じ': () => null, 毎回貯める: () => ({ door: 'A' }),
      '1ラウンド目に1段': (s) => ({ door: s.round === 1 && s.lap === 2 ? 'B' : 'A', tiers: 1 }), '2ラウンド目に1段': (s) => ({ door: s.round === 2 && s.lap === 2 ? 'B' : 'A', tiers: 1 }),
      '2ラウンド目に全部': (s) => ({ door: s.round === 2 && s.lap === 2 ? 'B' : 'A', tiers: 3 }), 毎回1段: () => ({ door: 'B', tiers: 1 }),
      毎回長居: () => ({ door: 'A', style: 'stay' }), 毎回ぎりぎり: () => ({ door: 'A', time: P.overSec }), '長居1回の後に盗む': (s) => (s.bluffed.hero ? { door: s.lap > 1 && !s.log.some((l) => l.who === 'hero' && l.act.door === 'B') ? 'B' : 'A', tiers: 2 } : { door: 'A', style: s.lap > 1 ? 'stay' : undefined }),
    };
    const live: Record<string, number> = {}, out: string[] = [];
    for (const [name, f] of Object.entries(all)) {
      let ok = 0, falls = 0, thieves = 0, watch = 0, tie = 0, tieHero = 0, blame = 0, turns = 0;
      const by: Record<string, number[]> = {}, rd = [[0, 0, 0], [0, 0, 0]], rn = [[0, 0, 0], [0, 0, 0]], set = [0, 0], honest = [0, 0], stay = [0, 0], cue = [0, 0, 0, 0], laps = [0, 0, 0], right = [0, 0], gone = [0, 0];
      for (let seed = 1; seed <= N; seed++) {
        const s = sim(seed, f), rows = CBANK.view(s, 'hero').result!.rows, thief = (p: CharId, r?: number) => s.log.some((l) => l.who === p && l.act.door === 'B' && (!r || l.round === r));
        if (!rows.find((r) => r.who === 'hero')!.out) ok++;
        falls += s.fallen.length; laps[Math.min(2, s.opens.reduce((n, o) => n + o.laps, 0) - 4)]++; watch += s.log.filter((l) => l.watched).length; turns += s.log.length;
        thieves += s.players.filter((p) => thief(p)).length;
        for (const r of [1, 2]) set[r - 1] += s.players.filter((p) => thief(p, r)).length;
        for (const l of s.log) {
          if (l.who !== 'hero') { rn[l.round - 1][l.lap - 1]++; if (l.act.door === 'B') rd[l.round - 1][l.lap - 1]++; }
          if (l.act.style === 'stay') { stay[0]++; if (l.watched) stay[1]++; }
          if (l.watched) { right[0]++; if (l.fell) right[1]++; }
          const k = l.act.door === 'B' ? 0 : 2; cue[k]++; if (l.go || l.cue) cue[k + 1]++;
        }
        for (const o of s.opens) { gone[0]++; if (o.gone) gone[1]++; }
        for (const r of rows) { const b = (by[r.who] ??= [0, 0, 0]), th = thief(r.who); b[0]++; if (th) b[1]++; if (!r.out) b[2]++; if (r.who !== 'hero' && !th) { honest[0]++; if (!r.out) honest[1]++; } }
        // 奈落棟行きの境目が、同じ額どうし（アセンブルパズルの順位）で決まったか
        const a = rows.filter((r) => !r.fell), edge = a.findIndex((r) => r.out);
        if (edge > 0 && a[edge].sum === a[edge - 1].sum) { tie++; if (a.some((r) => r.who === 'hero' && r.sum === a[edge].sum)) tieHero++; blame += a.filter((r) => r.out && r.sum === a[edge].sum).length; }
      }
      live[name] = ok / N;
      const pc = (a: number, b: number) => `${((a / Math.max(1, b)) * 100).toFixed(0)}%`;
      out.push(`${name} 生き残り${pc(ok, N)} 盗む人${(thieves / N).toFixed(1)} 落ちる人${(falls / N).toFixed(2)} 中継${(watch / N).toFixed(1)}（当たり${pc(right[1], right[0])}） 境目が同点${pc(tie, N)}（主人公が絡む${pc(tieHero, N)}・同点で落ちる人${(blame / N).toFixed(2)}）`);
      if (name === 'NPCと同じ') {
        out.push(`  周ごとの盗む割合 ${rd.map((r, i) => r.map((n, j) => pc(n, rn[i][j])).join(' ')).join(' ／ ')}　ラウンドごとの盗む人 ${set.map((n) => (n / N).toFixed(1)).join(' ')}　消えた額が出る割合 ${pc(gone[1], gone[0])}　ずっと正直なNPC ${pc(honest[1], honest[0])}　長居 ${(stay[0] / N).toFixed(2)}回で中継 ${pc(stay[1], stay[0])}　様子 B${pc(cue[1], cue[0])} A${pc(cue[3], cue[2])}　周 4:${laps[0]} 5:${laps[1]} 6:${laps[2]}　番 ${(turns / N).toFixed(1)}`);
        out.push('  ' + Object.entries(by).map(([k, b]) => `${k.slice(4)} 盗${pc(b[1], b[0])}/残${pc(b[2], b[0])}`).join(' '));
      }
    }
    console.info(out.join('\n'));
    expect(live['毎回貯める']).toBeLessThan(0.8);
    expect(live['毎回1段']).toBeLessThan(0.35);
    expect(live['毎回長居']).toBeLessThan(0.65);
    expect(live['毎回ぎりぎり']).toBeLessThan(0.82);
  }, 120000);
});
