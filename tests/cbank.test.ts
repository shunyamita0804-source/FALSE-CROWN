import { describe, it, expect } from 'vitest';
import { CBANK, CBANK_CONF, cbankAlive, cbankBook, cbankMissing, type CbankMove, type CbankState } from '../src/matches/cbank';
import type { CharId } from '../src/data/characters';
import { Rng } from '../src/core/rng';
import { buildCtx } from '../src/core/runner';
import { freshState } from './helpers';

const POOL: CharId[] = ['npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido', 'npc_05_shiraishi', 'npc_06_kiryu', 'npc_07_tachibana', 'npc_09_asahina', 'npc_10_kujo', 'npc_11_kisaragi', 'npc_15_helena', 'npc_16_yulia', 'npc_17_allen', 'npc_18_lance', 'npc_19_celine', 'npc_20_marlene', 'npc_24_watt', 'npc_25_rex', 'npc_26_monica'];
const seven = (seed: number): CharId[] => ['hero', ...Rng.from(seed * 31 + 7).shuffle([...POOL]).slice(0, 6)];
const mk = (seed = 1, players = seven(seed), opts: Record<string, unknown> = {}) => CBANK.init(players, Rng.from(seed), { priority: Rng.from(seed + 5).shuffle([...players]), bank: Object.fromEntries(players.map((p) => [p, 5])), ...opts });
const go = (s: CbankState, p: CharId, m: CbankMove) => { expect(CBANK.validate(s, p, m), `${s.phase} ${p} ${JSON.stringify(m)}`).toBe(true); CBANK.submit(s, p, m); };
type Strat = (s: CbankState) => { door: 'A' | 'B'; tiers?: number } | null;
const g = freshState(5);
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
    until(s, (x) => x.round === 2);
    expect(s.log.length).toBe(7);
    expect(new Set(s.log.map((l) => l.who)).size).toBe(7);
    expect(s.pot).toBe(350);
    expect(cbankBook(s.ledger)).toBe(350);
    expect(s.ledger.every((l) => l.wrote === 50)).toBe(true);
    expect(s.players.every((p) => s.gold[p] === CBANK_CONF.provisional.start)).toBe(true);
    expect(s.danger.length).toBe(3);
  });
  it('B は開けた段の分だけ引き出し、帳簿には同じ50と嘘を書く。見られていなければ落ちない', () => {
    const s = mk(4);
    until(s, (x) => x.round === 2 && x.phase === 'plan');
    const x = turnOf(s), pot = s.pot, gold = s.gold[x]!;
    go(s, x, { t: 'act', door: 'B', tiers: 2 }); voteAll(s, false);
    const e = s.log.at(-1)!;
    expect(e.took).toBe(Math.round((pot * 2) / 3));
    expect(s.gold[x]).toBe(gold + 50 + e.took);
    expect(e.wrote).toBe(50);
    expect(cbankMissing(s)).toBe(e.took + 50);
    expect(s.fallen).toEqual([]);
  });
  it('映されて B なら落ちて、持ち金と賭けた額は金庫へ戻る。3人落ちたらすぐ終わる', () => {
    const s = mk(5);
    for (let n = 1; n <= 3; n++) {
      until(s, (x) => x.phase === 'plan');
      const x = turnOf(s), before = s.pot + (s.gold[x] ?? 0) + 50, rest = cbankAlive(s).filter((p) => p !== x).reduce((a, p) => a + s.gold[p]!, 0);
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
    until(s, (x) => x.round === 2 && x.phase === 'plan');
    const x = turnOf(s), pot = s.pot, gold = s.gold[x]!;
    go(s, x, { t: 'act', door: 'A' }); voteAll(s, true);
    const e = s.log.at(-1)!;
    expect(e.cost).toBe(Math.round(pot / 2));
    expect(s.gold[x]).toBe(gold + e.sorry!);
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
  it('分け前は残った人で同じ額。足りない人数は合計の少ない順、同点はパズルの順位', () => {
    const s = mk(9);
    until(s, (x) => x.phase === 'done');
    const v = CBANK.view(s, 'hero').result!;
    expect(new Set(v.rows.map((r) => r.pay)).size).toBe(1);
    expect(v.rows.filter((r) => r.out).length).toBe(3);
    expect(v.rows.map((r) => r.who)).toEqual(s.priority);
  });
});

describe('見える物', () => {
  it('人の持ち金・中での行動・終わる回は、試合の後まで見えない', () => {
    const s = mk(11);
    until(s, (x) => x.round === 2 && x.phase === 'plan' && turnOf(x) !== 'hero');
    const x = turnOf(s);
    go(s, x, { t: 'act', door: 'B', tiers: 3 });
    const v = CBANK.view(s, 'hero') as unknown as Record<string, unknown>;
    const text = JSON.stringify(v);
    expect(text.includes('"tiers":3')).toBe(false);
    expect('last' in v).toBe(false);
    expect(typeof v.gold).toBe('number');
    voteAll(s, false);
    const after = CBANK.view(s, 'hero');
    expect(after.log.at(-1)!.open).toBeUndefined();
    expect(after.log.at(-1)!.time).toBeGreaterThan(0);
    expect(after.inside).toBeUndefined();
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
      until(s, (x) => x.round === 2 && x.phase === 'plan');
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
    until(s, (x) => x.phase === 'plan' && turnOf(x) !== 'hero' && x.round === 2 && x.at < 5);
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
  it('自動対戦：毎試合だれかが盗み、正直に貯めるだけでも、盗むだけでも勝ち続けられない', () => {
    const N = Number(process.env.CBANK_SIM ?? 80), strat: Record<string, Strat> = {
      'NPCと同じ': () => null, 毎回貯める: () => ({ door: 'A' }),
      危ない時だけ全部: (s) => ({ door: s.danger.includes('hero') ? 'B' : 'A', tiers: 3 }),
      '3回目に2段': (s) => ({ door: s.round === 3 ? 'B' : 'A', tiers: 2 }), '4回目に全部': (s) => ({ door: s.round === 4 ? 'B' : 'A', tiers: 3 }), 毎回1段: () => ({ door: 'B', tiers: 1 }),
    };
    const live: Record<string, number> = {}, out: string[] = [];
    for (const [name, f] of Object.entries(strat)) {
      let ok = 0, falls = 0, thieves = 0, watch = 0, rounds = 0, medal = 0; const by: Record<string, [number, number, number]> = {};
      for (let seed = 1; seed <= N; seed++) {
        const s = play(seed, f), rows = CBANK.view(s, 'hero').result!.rows, th = new Set(s.log.filter((l) => l.act.door === 'B').map((l) => l.who));
        if (!rows.find((r) => r.who === 'hero')!.out) ok++;
        falls += s.fallen.length; thieves += th.size; watch += s.log.filter((l) => l.watched).length; rounds += s.round; medal += s.charges.length;
        for (const r of rows) { const b = (by[r.who] ??= [0, 0, 0]); b[0]++; if (th.has(r.who)) b[1]++; if (!r.out) b[2]++; }
      }
      live[name] = ok / N;
      out.push(`${name} 生き残り${((ok / N) * 100).toFixed(0)}% 盗む人${(thieves / N).toFixed(1)} 落ちる人${(falls / N).toFixed(2)} 中継${(watch / N).toFixed(1)} 回${(rounds / N).toFixed(1)} 受付${(medal / N).toFixed(2)}`);
      if (name === 'NPCと同じ') out.push('  ' + Object.entries(by).map(([k, b]) => `${k.slice(7)} 盗${((b[1] / b[0]) * 100).toFixed(0)}/残${((b[2] / b[0]) * 100).toFixed(0)}`).join(' '));
    }
    console.info(out.join('\n'));
    expect(live['毎回貯める']).toBeLessThan(0.75);
    expect(live['毎回1段']).toBeLessThan(0.3);
  }, 120000);
});
