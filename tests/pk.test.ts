/** クラウン・ホールデム（pk、DAY9 の試作。docs/pk.md）：札と役・チップの精算・口約束・見える情報。PK_SIM=n で CPU 対戦の数字を出す */
import { describe, expect, it } from 'vitest';
import { applyPkSocial } from '../src/core/match_social';
import { Rng } from '../src/core/rng';
import { buildCtx, newSlot, runToEnd, stepNpcs } from '../src/core/runner';
import { aliveIds } from '../src/core/state';
import type { CharId } from '../src/data/characters';
import { catOf, handValue, winChance } from '../src/matches/pk_cards';
import { PK, PK_HANDS, partnerOf, pkAlive, raiseRange, type PkMove, type PkState } from '../src/matches/pk';
import { reliability } from '../src/matches/pk_ai';
import { freshState } from './helpers';

/** 「As Td」の形から札へ */
const C = (x: string) => x.split(' ').map((w) => '23456789TJQKA'.indexOf(w[0]) * 4 + 'shdc'.indexOf(w[1]));
const val = (x: string) => handValue(C(x));
const P4 = ['hero', 'npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido'] as CharId[];
const total = (s: PkState) => s.players.reduce((a, p) => a + s.chips[p] + (s.phase === 'bet' ? s.put[p] : 0), 0);
function begin(bank: Partial<Record<CharId, number>> = {}, seed = 5): PkState {
  const s = PK.init(P4, Rng.from(seed), { bank, priority: P4 });
  for (const p of P4) PK.submit(s, p, { t: 'exchange', n: bank[p] ?? 0 });
  return s;
}
const allReady = (s: PkState) => { for (const p of [...PK.pending(s)]) PK.submit(s, p, { t: 'ready' }); };
/** 手札と、これから開く札を決める（deck は後ろから取る） */
function rig(s: PkState, holes: Partial<Record<CharId, string>>, board: string) {
  for (const [p, h] of Object.entries(holes)) s.hole[p] = C(h!);
  s.deck = [...s.deck.slice(0, 20), ...C(board).reverse()];
}
const act = (s: PkState, a: 'fold' | 'check' | 'call' | number) => PK.submit(s, s.turn!, typeof a === 'number' ? { t: 'act', a: 'raise', to: a } : { t: 'act', a });

describe('札と役', () => {
  it('役の段階', () => {
    const cases: [string, number][] = [
      ['As Kd 9h 7c 5s 3d 2h', 0], ['As Ad 9h 7c 5s 3d 2h', 1], ['As Ad 9h 9c 5s 3d 2h', 2], ['As Ad Ah 9c 5s 3d 2h', 3], ['As 2d 3h 4c 5s Kd Kh', 4], ['Ts Jd Qh Kc As 3d 2h', 4],
      ['As Ks 9s 7s 5s 3d 2h', 5], ['As Ad Ah 9c 9s 3d 2h', 6], ['As Ad Ah 9c 9s 9d 2h', 6], ['As Ad Ah Ac 9s 3d 2h', 7], ['As 2s 3s 4s 5s Kd Kh', 8], ['9h Th Jh Qh Kh Ah 2c', 8],
    ];
    for (const [x, c] of cases) expect(catOf(val(x)), x).toBe(c);
  });
  it('同じ役は数字で比べ、5 枚が同じなら引き分け', () => {
    expect(val('As Ad Kh 7c 5s 3d 2h')).toBeGreaterThan(val('Ah Ac Qh 7d 5h 3s 2c'));
    expect(val('As Ad Kh Kc 5s 5d 2h')).toBe(val('Ah Ac Ks Kd 5h 3d 4c'));
    expect(val('2s 3d 4h 5c 6s Kd Qh')).toBeGreaterThan(val('As 2d 3h 4c 5s Kd Qh'));
    expect(val('Ks Kd Kh 2c 2s 3d 4h')).toBeGreaterThan(val('Qs Qd Qh Ac As 3d 4h'));
    expect(val('As Kd Qh Jc 9s 3d 2h')).toBe(val('Ad Kh Qc Js 9d 4h 2c'));
  });
  it('勝てる割合がよく知られた値に近い', () => {
    expect(winChance(C('As Ad'), [], 1, 1, 6000)).toBeCloseTo(0.852, 1);
    expect(winChance(C('7s 2d'), [], 1, 1, 6000)).toBeCloseTo(0.346, 1);
    expect(winChance(C('As Ad'), [], 3, 1, 6000)).toBeCloseTo(0.639, 1);
  });
});

describe('賭けと精算', () => {
  it('メダル 1 枚がチップ 1 枚になり、メダルは 1 回だけ減る', () => {
    const g = freshState(4); g.phase = 'main';
    for (const p of P4) g.actors[p].pieces = 10;
    const slot = newSlot(g, 'pk', P4, 'main', { bank: Object.fromEntries(P4.map((p) => [p, 10])) });
    const s = slot.state as PkState;
    expect(PK.validate(s, 'hero', { t: 'exchange', n: 11 })).toBe(false);
    PK.submit(s, 'hero', { t: 'exchange', n: 7 });
    PK.settle!(g, s); PK.settle!(g, s);
    expect(s.chips.hero).toBe(107);
    expect(g.actors.hero.pieces).toBe(3);
  });
  it('必ず出すチップと順番：親の次の 2 人が出し、その次の人から', () => {
    const s = begin(); allReady(s);
    expect(s.phase).toBe('bet');
    expect(s.order.map((p) => s.put[p])).toEqual([1, 2, 0, 0]);
    expect(s.order[3]).toBe(s.button);
    expect(s.turn).toBe(s.order[2]);
    act(s, 'call'); act(s, 'call'); act(s, 'call');
    // 大きい方を出した人にも、上乗せする番が回る
    expect(s.turn).toBe(s.order[1]); expect(s.street).toBe(0);
    act(s, 'check');
    expect(s.street).toBe(1); expect(s.board.length).toBe(3); expect(s.turn).toBe(s.order[0]);
  });
  it('全員が降りたら、札を見せずに取る', () => {
    const s = begin(); allReady(s); const big = s.order[1];
    act(s, 'fold'); act(s, 'fold'); act(s, 'fold');
    expect(s.phase).toBe('show'); expect(s.results[0].shown).toEqual({}); expect(s.chips[big]).toBe(101); expect(total(s)).toBe(400);
  });
  it('途中で全部出した人は、自分が出した分までしか取れない', () => {
    const s = begin(); const [a, b, c, d] = s.players;
    s.chips = { [a]: 20, [b]: 60, [c]: 120, [d]: 200 };
    allReady(s);
    const by: Record<string, string> = { [a]: 'As Ad', [b]: 'Ks Kd', [c]: 'Qs Qd', [d]: '7s 2d' };
    rig(s, by, '3h 4c 8d 9h Jc');
    for (let k = 0; k < 12 && s.phase === 'bet'; k++) { const p = s.turn!; if (p === d) act(s, s.toMatch > s.bet[p] ? 'fold' : 'check'); else { const r = raiseRange(s, p); act(s, r && PK.validate(s, p, { t: 'act', a: 'raise', to: r.max }) ? r.max : 'call'); } }
    expect(s.phase).toBe('show');
    const extra = s.results[0].delta[d]!; // 降りた人が出していた分（0〜2 枚）は 1 番小さい山へ入る
    expect(s.chips[a]).toBe(60 - extra); expect(s.chips[b]).toBe(80); expect(s.chips[c]).toBe(60);
    expect(total(s)).toBe(400);
  });
  it('引き分けは分け、割り切れない 1 枚は親の次の人から', () => {
    const s = begin(); allReady(s);
    rig(s, Object.fromEntries(s.order.map((p, i) => [p, ['2s 3d', '2d 3s', '2c 3h', '2h 3c'][i]])), 'As Kd Qh Jc Ts');
    act(s, 'call'); act(s, 'call'); act(s, 'fold'); act(s, 'check');
    while (s.phase === 'bet') act(s, 'check');
    expect(s.results[0].gains).toEqual({ [s.order[1]]: 3, [s.order[2]]: 2, [s.order[3]]: 2 });
    expect(total(s)).toBe(400);
  });
  it('尽きた人は順位が下。同じ勝負で尽きたら、その前のチップが多い方が上。同じ数ならアセンブルの順位', () => {
    const s = begin(); const [a, b, c, d] = P4;
    s.phase = 'done'; s.chips = { [a]: 200, [b]: 200, [c]: 0, [d]: 0 };
    s.out = { [c]: { hand: 5, before: 30 }, [d]: { hand: 5, before: 40 } };
    expect(PK.ranking(s)).toEqual([[a], [b], [d], [c]]);
    s.out[c] = { hand: 6, before: 1 };
    expect(PK.ranking(s).flat()).toEqual([a, b, c, d]);
  });
});

describe('口約束', () => {
  const [me, q, x, y] = P4;
  const deal = (s: PkState, give: 'fold' | 'bluff' | null, want: 'fold' | 'bluff' | null) => { PK.submit(s, me, { t: 'offer', to: q, give, want }); PK.submit(s, q, { t: 'answer', id: s.offers.at(-1)!.id, yes: true }); };
  it('1 周に約束できる相手は 1 人で、ほかの話は流れる。中身は 2 人にしか見えない', () => {
    const s = begin();
    PK.submit(s, x, { t: 'offer', to: me, give: 'fold', want: null });
    deal(s, 'fold', 'bluff');
    expect(s.offers[0].reply).toBe('gone');
    expect(partnerOf(s, me)).toBe(q);
    expect(PK.validate(s, me, { t: 'offer', to: y, give: 'fold', want: null })).toBe(false);
    expect(PK.view(s, me).promises.length).toBe(2);
    expect(PK.view(s, x).promises.length).toBe(0);
  });
  it('「あなたが賭けたら降りる」：相手が賭けた後に降りれば守った、降りなければ破った。必ず出すチップは賭けたうちに入らない', () => {
    for (const keep of [true, false]) {
      const s = begin(); deal(s, 'fold', null); allReady(s);
      let guard = 0;
      while (s.phase === 'bet' && guard++ < 30) {
        const p = s.turn!;
        if (p === q && !s.raisers.length) act(s, raiseRange(s, p)!.min);
        else if (p === me) { if (s.raisers.includes(q)) act(s, s.toMatch === s.bet[p] ? 'check' : keep ? 'fold' : 'call'); else { act(s, s.toMatch > s.bet[p] ? 'call' : 'check'); expect(s.promises[0].status).toBe('open'); } }
        else act(s, s.toMatch > s.bet[p] ? 'fold' : 'check');
      }
      if (keep) { while (s.phase !== 'talk') { if (s.phase === 'show') allReady(s); else act(s, s.toMatch > s.bet[s.turn!] ? 'fold' : 'check'); } }
      expect(s.promises[0].status).toBe(keep ? 'kept' : 'broken');
    }
  });
  it('「次はブラフで賭ける」：その周の 1 回目で賭けたかで決まる。破られた話は、次の相談でほかの人に話せる', () => {
    const s = begin(); deal(s, 'bluff', null); allReady(s);
    while (s.phase === 'bet') act(s, s.toMatch > s.bet[s.turn!] ? 'call' : 'check');
    const pr = s.promises[0];
    expect(pr.status).toBe('broken');
    while (s.phase !== 'talk') { if (s.phase === 'show') allReady(s); else act(s, s.toMatch > s.bet[s.turn!] ? 'fold' : 'check'); }
    expect(PK.view(s, x).promises.length).toBe(0);
    PK.submit(s, q, { t: 'tell', to: x, id: pr.id });
    expect(PK.view(s, x).promises[0].status).toBe('broken');
    expect(PK.validate(s, me, { t: 'tell', to: x, id: pr.id })).toBe(false);
    // 聞いた人も、破った人の約束を信じにくくなる
    const g = freshState(3), ctx = buildCtx(g, x, 'pk', Rng.from(1));
    expect(reliability(PK.view(s, x), ctx, me)).toBeLessThan(reliability(PK.view(s, y), ctx, me));
  });
  it('破った約束は、試合の後の信頼を 1 回だけ下げる', () => {
    const g = freshState(3), s = begin(); deal(s, 'fold', null);
    s.promises[0].status = 'broken'; s.phase = 'done';
    const before = g.actors[q].rel[me]!.trust;
    applyPkSocial(g, s); applyPkSocial(g, s);
    expect(g.actors[q].rel[me]!.trust).toBe(before - 7);
  });
});

describe('見える情報と通し', () => {
  it('相手の手札・山札・乱数・相手のメダルは渡さない', () => {
    const s = begin({ hero: 3 }); allReady(s);
    const v = PK.view(s, 'hero') as unknown as Record<string, unknown>;
    expect(v.hole).toEqual(s.hole.hero);
    for (const k of ['deck', 'rng', 'exchanged', 'paid']) expect(v[k]).toBeUndefined();
    expect((PK.view(s, 'spectator').hole)).toEqual([]);
  });
  it('80 試合：最後まで進み、チップの合計は変わらず、出せない手を選ばない', () => {
    for (let k = 0; k < 80; k++) {
      const g = freshState(700 + k), ids = Rng.from(k).shuffle([...aliveIds(g)]).slice(0, 4);
      const slot = newSlot(g, 'pk', ids, 'free', { bank: Object.fromEntries(ids.map((p, i) => [p, i * 4])) }), s = slot.state as PkState;
      for (const p of ids) g.actors[p].pieces = 40;
      let guard = 0;
      while (!PK.done(s) && guard++ < 5000) {
        const p = PK.pending(s)[0], m = PK.ai(PK.view(s, p), buildCtx(g, p, 'pk', Rng.from(k * 9999 + guard))) as PkMove;
        expect(PK.validate(s, p, m), `${s.phase} ${JSON.stringify(m)}`).toBe(true);
        PK.submit(s, p, m);
        if (s.phase !== 'exchange') expect(total(s)).toBe(424);
        for (const q of s.players) expect(s.chips[q]).toBeGreaterThanOrEqual(0);
      }
      expect(PK.done(s)).toBe(true);
      expect(s.results.length).toBeLessThanOrEqual(PK_HANDS);
      expect(PK.ranking(s).flat().slice().sort()).toEqual([...ids].sort());
      expect(pkAlive(s).length).toBeGreaterThan(0);
    }
  }, 60_000);
  it('ここぞの時だけのオールインに、NPC が降り続けない（全員が降りるのは 8 回に 5〜6 回まで）', () => {
    let shove = 0, won = 0;
    for (let k = 0; k < 40; k++) {
      const g = freshState(300 + k), ids = ['hero', ...Rng.from(k).shuffle(aliveIds(g).filter((x) => x !== 'hero')).slice(0, 3)] as CharId[];
      const slot = newSlot(g, 'pk', ids, 'free', {}), s = slot.state as PkState;
      let mine = -1;
      for (let i = 0; i < 5000 && !PK.done(s) && !s.out.hero; i++) {
        const p = PK.pending(s)[0], ctx = buildCtx(g, p, 'pk', Rng.from(k * 9999 + i)), hand = s.results.length;
        let m = PK.ai(PK.view(s, p), ctx) as PkMove;
        // 主人公は、4 回に 1 回だけ手札を見ずにオールインし、ほかは降りる
        if (p === 'hero' && s.phase === 'bet') {
          const r = raiseRange(s, 'hero');
          if (hand % 4 === 1 && mine !== hand && r && PK.validate(s, p, { t: 'act', a: 'raise', to: r.max })) { m = { t: 'act', a: 'raise', to: r.max }; mine = hand; shove++; } else if (mine !== hand) m = PK.validate(s, p, { t: 'act', a: 'check' }) ? { t: 'act', a: 'check' } : { t: 'act', a: 'fold' };
        }
        // 差し向かいでは何も話さない
        if (p === 'hero' && s.phase === 'face') m = PK.defaultMove(s, p) as PkMove;
        PK.submit(s, p, m);
        if (s.results.length > hand && mine === hand && !Object.keys(s.results[hand].shown).length && s.results[hand].winners.includes('hero')) won++;
      }
    }
    console.log(`pk: オールイン ${shove} 回、全員が降りた ${won} 回`);
    expect(shove).toBeGreaterThan(80);
    expect(won / shove).toBeLessThan(0.72);
    expect(won / shove).toBeGreaterThan(0.25);
  }, 60_000);
  it('差し向かい（8 回目の後）：全員が1人ずつ会い、聞いた話の本当の札は、第12回の後に聞いた人だけが見られる', () => {
    let asked = 0, lies = 0, pacts = 0;
    for (let k = 0; k < 12; k++) {
      const g = freshState(900 + k), ids = ['hero', ...Rng.from(k).shuffle(aliveIds(g).filter((x) => x !== 'hero')).slice(0, 3)] as CharId[], slot = newSlot(g, 'pk', ids, 'free', {}), s = slot.state as PkState;
      const met = new Set<string>();
      for (let i = 0; i < 5000 && !PK.done(s); i++) {
        const p = PK.pending(s)[0], m = PK.ai(PK.view(s, p), buildCtx(g, p, 'pk', Rng.from(k * 777 + i))) as PkMove;
        if (s.phase === 'face') { expect(s.hand).toBe(8); for (const q of s.meets![s.meet!]) met.add([...q].sort().join()); }
        expect(PK.validate(s, p, m), JSON.stringify(m)).toBe(true);
        PK.submit(s, p, m);
        for (const f of s.faces ?? []) for (const q of ids) {
          const seen = PK.view(s, q).faces.find((x) => x.id === f.id);
          expect(!!seen, `${f.from}→${f.to} が ${q} に見えるか`).toBe(q === f.from || q === f.to);
          if (seen && q === f.from && !f.shown) expect([seen.strong, seen.cards]).toEqual([undefined, undefined]);
        }
      }
      if (s.meets) { const n = s.meets.flat(2).filter((x, i, a) => a.indexOf(x) === i).length; expect(met.size).toBe((n * (n - 1)) / 2); }
      for (const f of s.faces ?? []) { asked++; if (f.say && f.say !== 'hide' && (f.say === 'strong') !== f.strong) lies++; if (s.results.length > 12) expect(f.shown).toBe(true); }
      pacts += (s.pacts ?? []).filter((x) => x.reply === 'yes').length;
      // 組んだ2人は、残りの周とも「相手が賭けたら降りる」を互いに持つ
      for (const x of (s.pacts ?? []).filter((y) => y.reply === 'yes')) if (!s.out[x.from] && !s.out[x.to]) expect(s.promises.filter((q) => q.round === 2 && [q.by, q.to].includes(x.from) && [q.by, q.to].includes(x.to) && q.kind === 'fold').length).toBe(2);
    }
    console.log(`pk 差し向かい：質問 ${asked}、うち嘘 ${lies}、組んだ ${pacts}`);
    expect(asked).toBeGreaterThan(12); expect(lies).toBeGreaterThan(2); expect(lies / asked).toBeLessThan(0.6);
  }, 60_000);
  it('画面で遊ぶ時は NPC を 1 手ずつ待たせ、早送りで主人公の番か次の勝負まで進む', () => {
    const g = freshState(8), slot = newSlot(g, 'pk', P4, 'free', {}), s = slot.state as PkState;
    PK.live!(s); PK.submit(s, 'hero', { t: 'exchange', n: 0 }); stepNpcs(g, slot);
    expect(s.phase).toBe('talk'); stepNpcs(g, slot); expect(s.ready).toEqual({});
    s.fast = true; stepNpcs(g, slot);
    for (const o of s.offers) if (o.to === 'hero' && o.reply === 'pending') PK.submit(s, 'hero', { t: 'answer', id: o.id, yes: false });
    PK.submit(s, 'hero', { t: 'ready' }); stepNpcs(g, slot);
    expect(s.phase).toBe('bet'); expect(s.fast).toBe(false);
  });
});

/** 数字の測定（ふだんは走らせない）：PK_SIM=400 PK_PART=0 npx vitest run tests/pk.test.ts -t 測定 --reporter=verbose */
describe.runIf(!!process.env.PK_SIM)('測定', () => {
  it('CPU 対戦', async () => {
    const n = Number(process.env.PK_SIM), part = Number(process.env.PK_PART ?? 0);
    const { writeFileSync } = await import('node:fs');
    const by: Record<string, { n: number; top: number; rank: number; raised: number; hands: number; weak: number; shown: number }> = {};
    const m = { bust: 0, bustHalf: 0, busts: 0, hands: 0, turns: 0, folds: 0, offers: 0, deals: 0, promises: {} as Record<string, number>, both: 0, pairs: 0, rich: [0, 0, 0, 0], tell: {} as Record<string, number>, heroTurns: 0, waitTurns: 0, half: 0, halfN: 0 };
    for (let k = 0; k < n; k++) {
      const seed = 100_000 + part * 100_000 + k, g = freshState(seed), rg = Rng.from(seed);
      const ids = ['hero', ...rg.shuffle(aliveIds(g).filter((p) => p !== 'hero')).slice(0, 3)] as CharId[];
      const medals = ids.map(() => Math.max(5, Math.round(15 + rg.gauss(0, 3.7))));
      medals[0] += Number(process.env.PK_EXTRA ?? 0); // 主人公だけメダルを多く持つ時の有利さを測る
      ids.forEach((p, i) => { g.actors[p].pieces = medals[i]; });
      const slot = newSlot(g, 'pk', ids, 'free', { bank: Object.fromEntries(ids.map((p, i) => [p, medals[i]])) }), s = slot.state as PkState;
      // PK_HERO：主人公を動かす CPU の読みの鋭さ（sharp＝様子と札を正確に読む、dull＝読まない）。無ければふつう
      const mode = process.env.PK_HERO;
      if (!mode) runToEnd(g, slot);
      else for (let q = 0; !PK.done(s) && q < 5000; q++) {
        const p = PK.pending(s)[0], c = buildCtx(g, p, 'pk', rg);
        if (p === 'hero') { c.stats = { ...c.stats, observation: mode === 'sharp' ? 10 : 1 }; c.noise = mode === 'sharp' ? 0.2 : 1.6; }
        PK.submit(s, p, PK.ai(PK.view(s, p), c) as PkMove);
      }
      const r = PK.ranking(s).flat();
      m.hands += s.results.length; m.busts += Object.keys(s.out).length;
      const first = Math.min(...Object.values(s.out).map((o) => o!.hand), 99);
      if (first < 99) m.bust++; if (first < 8) m.bustHalf++;
      m.turns += s.log.filter((l) => l.act !== 'small' && l.act !== 'big').length;
      m.offers += s.offers.length;
      for (const q of s.promises) { const key = `${q.kind}:${q.status}`; m.promises[key] = (m.promises[key] ?? 0) + 1; }
      for (let R = 0; R < 4; R++) { const prs = new Set(s.promises.filter((q) => q.round === R).map((q) => [q.by, q.to].sort().join('|'))); m.deals += prs.size; }
      const pr = new Map<string, number>(); for (const q of s.promises) { const key = [q.by, q.to].sort().join('|'); pr.set(key, (pr.get(key) ?? 0) + 1); }
      for (const [key] of pr) { const [a, b] = key.split('|') as CharId[]; m.pairs++; if (r.indexOf(a) < 2 && r.indexOf(b) < 2) m.both++; }
      [0, 1, 2, 3].sort((a, b) => medals[b] - medals[a]).forEach((i, at) => { if (r.indexOf(ids[i]) < 2) m.rich[at]++; });
      // 札を見せた勝負ごとに、その人が最後に見せた様子と、実際の札
      for (const l of s.log) if (l.tell && l.who !== 'hero' && !s.log.some((x) => x.hand === l.hand && x.who === l.who && x.tell && s.log.indexOf(x) > s.log.indexOf(l))) { const res = s.results[l.hand], sh = res.shown[l.who]; if (sh) { const w = catOf(handValue([...sh, ...res.board])) === catOf(handValue(res.board)) ? 'weak' : 'strong'; for (const key of [`${l.tell}:${w}`, `${l.tell}:${res.winners.includes(l.who) ? 'won' : 'lost'}`]) m.tell[key] = (m.tell[key] ?? 0) + 1; } }
      for (const p of ids) { const x = (by[p] ??= { n: 0, top: 0, rank: 0, raised: 0, hands: 0, weak: 0, shown: 0 }); x.n++; x.rank += r.indexOf(p) + 1; if (r.indexOf(p) < 2) x.top++; x.raised += s.record[p].raised; x.hands += s.record[p].hands; x.weak += s.record[p].weak; x.shown += s.record[p].shown; }
    }
    writeFileSync(`/tmp/pk_sim_${part}.json`, JSON.stringify({ n, m, by }));
  }, 600_000);
});
