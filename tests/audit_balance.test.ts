/**
 * 競技の偏りの監査（自動対戦）。重いので BALANCE=1 の時だけ走る（2026-12-01 夜の監査）。
 *   BALANCE=1 BALANCE_N=400 BALANCE_OUT=/tmp/balance.json npx vitest run tests/audit_balance.test.ts
 * 全員を同じ CPU で動かし（主人公も平均の能力の CPU）、競技ごとに次を数える。
 *  - 人ごとの平均順位・1 位の割合・最下位の割合（その競技の能力と順位のつながり）
 *  - 席（参加者の並び順）ごとの平均順位（先手・後手の有利不利）
 *  - 1 位・最下位の同点の割合
 *  - 競技ごとの中身（ゲートの門の選ばれ方と定員超え、ハイストの陣営、アウトブレイクの役）
 * 大会の通し（DAY1〜DAY2）では、奈落棟行き・脱落の人ごとの割合と、主人公（CPU）の脱落の割合を数える。
 */
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { autoAdvance } from '../src/core/autoplay';
import { useNewDay1 } from '../src/core/day1proto';
import { Rng } from '../src/core/rng';
import { engineOf, newSlot, runToEnd, stepNpcs } from '../src/core/runner';
import { newGame } from '../src/core/state';
import { matchSkill } from '../src/data/abilities';
import { ALL_IDS, NPC_BY_ID, type CharId, type NpcId } from '../src/data/characters';
import type { CgState } from '../src/matches/cg';
import { CG_CONF } from '../src/matches/cg';
import { deliveredCount, rulesFor, type HsState } from '../src/matches/hs';
import type { ObState } from '../src/matches/ob';

const RUN = !!process.env.BALANCE;
const N = Number(process.env.BALANCE_N ?? 300);
const ONLY = process.env.BALANCE_ONLY?.split(',');

interface Acc { n: number; rank: number; first: number; last: number; score: number }
const acc = (): Acc => ({ n: 0, rank: 0, first: 0, last: 0, score: 0 });
const pct = (a: number, b: number) => +((a / Math.max(1, b)) * 100).toFixed(1);

function rankOf(groups: CharId[][]): Record<string, number> {
  const r: Record<string, number> = {};
  let at = 1;
  for (const g of groups) { for (const p of g) r[p] = at; at += g.length; }
  return r;
}

/** ピアソンの相関 */
function corr(xs: number[], ys: number[]): number {
  const n = xs.length; const mx = xs.reduce((a, b) => a + b, 0) / n; const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; syy += (ys[i] - my) ** 2; }
  return sxx && syy ? +(sxy / Math.sqrt(sxx * syy)).toFixed(2) : 0;
}

/** 主人公を CPU が動かす時の能力は runner.ts の HERO_STANDIN（どれも 7、運 5） */
const statsOf = (id: CharId) => (id === 'hero' ? { logic: 7, memory: 7, observation: 7, strategy: 7, negotiation: 7, acting: 6, luck: 5 } as never : NPC_BY_ID[id as NpcId].stats);

function simMatch(id: string, size: number, n: number, extra?: (s: unknown, rank: Record<string, number>, players: CharId[]) => void) {
  const by: Record<string, Acc> = {};
  const seat: Acc[] = Array.from({ length: size }, acc);
  let tieTop = 0, tieBottom = 0, fail = 0;
  const t0 = Date.now();
  for (let i = 0; i < n; i++) {
    const state = newGame({ gender: 'm', name: '試験 太郎', seed: 9000 + i, castMode: 'random' });
    const rng = Rng.derive(state.seed, 'audit');
    const players = rng.shuffle([...ALL_IDS]).slice(0, size) as CharId[];
    const slot = newSlot(state, id, players, 'free');
    try { runToEnd(state, slot); } catch { fail++; continue; }
    const engine = engineOf(id);
    const groups = engine.ranking(slot.state);
    const scores = engine.scores(slot.state);
    const rk = rankOf(groups);
    if (groups[0].length > 1) tieTop++;
    if (groups[groups.length - 1].length > 1) tieBottom++;
    players.forEach((p, k) => {
      const a = (by[p] ??= acc());
      for (const x of [a, seat[k]]) { x.n++; x.rank += (rk[p] - 1) / (size - 1); if (rk[p] === 1) x.first++; if (groups[groups.length - 1].includes(p)) x.last++; x.score += scores[p] ?? 0; }
    });
    extra?.(slot.state, rk, players);
  }
  const chars = Object.entries(by).map(([p, a]) => ({ id: p, n: a.n, skill: +matchSkill(id, statsOf(p as CharId)).toFixed(2), rank: +(a.rank / a.n).toFixed(3), first: pct(a.first, a.n), last: pct(a.last, a.n), score: +(a.score / a.n).toFixed(2) })).sort((a, b) => a.rank - b.rank);
  return {
    id, size, n: n - fail, fail, ms: Math.round((Date.now() - t0) / n),
    tieTop: pct(tieTop, n - fail), tieBottom: pct(tieBottom, n - fail),
    skillRankCorr: corr(chars.map((c) => c.skill), chars.map((c) => c.rank)),
    firstSpread: [Math.min(...chars.map((c) => c.first)), Math.max(...chars.map((c) => c.first))],
    lastSpread: [Math.min(...chars.map((c) => c.last)), Math.max(...chars.map((c) => c.last))],
    seats: seat.map((a) => ({ rank: +(a.rank / Math.max(1, a.n)).toFixed(3), first: pct(a.first, a.n), last: pct(a.last, a.n) })),
    chars,
  };
}

describe.skipIf(!RUN)('競技の偏りの監査', () => {
  it('自動対戦', async () => {
    const out: Record<string, unknown> = {};
    const want = (id: string) => !ONLY || ONLY.includes(id);

    // --- クラウン・ゲート：門の選ばれ方と定員超え ---
    if (want('cg')) {
      const R = CG_CONF.rounds.length;
      const pick = Array.from({ length: R }, () => ({ red: 0, blue: 0, white: 0, bustRed: 0, bustBlue: 0, n: 0 }));
      const whiteOnly = acc(); let games = 0; let ptsSum = 0; let ptsMax = 0;
      const r = simMatch('cg', 12, N, (st, _rk, players) => {
        const s = st as CgState; games++;
        s.history.forEach((res, i) => {
          const c = pick[i]; c.n++;
          const ch = Object.values(res.picks) as string[];
          const nr = ch.filter((g) => g === 'red').length, nb = ch.filter((g) => g === 'blue').length;
          c.red += nr; c.blue += nb; c.white += ch.length - nr - nb;
          const conf = CG_CONF.rounds[i] as { red: { cap: number }; blue: { cap: number } };
          if (nr > conf.red.cap) c.bustRed++;
          if (nb > conf.blue.cap) c.bustBlue++;
        });
        const tot = players.map((p) => s.totals[p] ?? 0);
        ptsSum += tot.reduce((a, b) => a + b, 0) / players.length; ptsMax += Math.max(...tot);
        void whiteOnly;
      });
      // 「毎回白だけ」の人の成績（白が安全すぎないか）：全員 CPU の中で 1 人だけ白に固定はできないので、白の合計点と平均・1 位の点を比べる
      const whiteTotal = (CG_CONF.rounds as { white: number }[]).reduce((a, c) => a + c.white, 0);
      out.cg = { ...r, rounds: pick.map((c, i) => ({ round: i + 1, conf: CG_CONF.rounds[i], red: +(c.red / c.n).toFixed(2), blue: +(c.blue / c.n).toFixed(2), white: +(c.white / c.n).toFixed(2), bustRed: pct(c.bustRed, c.n), bustBlue: pct(c.bustBlue, c.n) })), avgTotal: +(ptsSum / games).toFixed(2), avgWinnerTotal: +(ptsMax / games).toFixed(2), alwaysWhiteTotal: whiteTotal };
    }
    // --- クラウン・ゲート：決まった戦い方の 1 人（ほかは CPU）。同点は乱数の優先順位で分ける ---
    if (want('cgfix')) {
      type Pol = (c: { red: { cap: number; pts: number }; blue: { cap: number; pts: number }; white: number }, rng: Rng) => 'red' | 'blue' | 'white';
      const POL: Record<string, Pol | null> = {
        cpu: null,
        '毎回白': () => 'white',
        '毎回いちばん高い門': (c) => (c.red.pts >= c.blue.pts ? 'red' : 'blue'),
        '毎回定員の多い色の門': (c) => (c.red.cap >= c.blue.cap ? 'red' : 'blue'),
        '毎回定員の少ない色の門': (c) => (c.red.cap < c.blue.cap ? 'red' : 'blue'),
        'でたらめ': (_c, r) => (['red', 'blue', 'white'] as const)[r.int(0, 2)],
      };
      const res: Record<string, unknown> = {};
      for (const [name, pol] of Object.entries(POL)) {
        const a = acc(); let bottom4 = 0, top3 = 0;
        for (let i = 0; i < N; i++) {
          const state = newGame({ gender: 'm', name: '試験 太郎', seed: 9000 + i, castMode: 'random' });
          const rng = Rng.derive(state.seed, 'audit');
          const players = rng.shuffle([...ALL_IDS]) as CharId[];
          const slot = newSlot(state, 'cg', players, 'free', { priority: rng.shuffle([...players]) });
          const st = slot.state as CgState;
          const eng = engineOf('cg');
          for (let g = 0; g < 100000 && !eng.done(st); g++) {
            if (!pol) { if (!stepNpcs(state, slot, { includeHero: true })) break; continue; }
            const pend = eng.pending(st);
            if (pend[0] !== 'hero') { stepNpcs(state, slot, { includeHero: false }); if (!eng.done(st) && !eng.pending(st).includes('hero')) break; continue; }
            if (st.phase !== 'talk') { eng.submit(st, 'hero', { t: 'ready' }); continue; }
            const o = st.offers.find((x) => x.round === st.round && x.delivered && x.to.includes('hero') && x.replies.hero === 'pending');
            if (o) eng.submit(st, 'hero', { t: 'reply', offer: o.id, yes: false, answer: 'secret' });
            else eng.submit(st, 'hero', { t: 'final', gate: pol(st.conf[st.round], rng) });
          }
          if (!eng.done(st)) continue;
          const rk = rankOf(eng.ranking(st));
          a.n++; a.rank += (rk.hero - 1) / 11; a.score += st.totals.hero; if (rk.hero === 1) a.first++; if (rk.hero <= 3) top3++; if (rk.hero >= 9) bottom4++;
        }
        res[name] = { n: a.n, avgPts: +(a.score / a.n).toFixed(2), avgRank: +(1 + (a.rank / a.n) * 11).toFixed(2), first: pct(a.first, a.n), top3: pct(top3, a.n), prison: pct(bottom4, a.n) };
      }
      out.cgfix = res;
    }
    // --- クラウン・ハイスト：陣営 ---
    if (want('hs')) {
      let intr = 0, games = 0; const side = { guard: acc(), intruder: acc() }; let delivered = 0;
      const r = simMatch('hs', 12, N, (st, rk, players) => {
        const s = st as HsState & { winner?: string; delivered?: number }; games++;
        const sc = engineOf('hs').scores(s);
        if (deliveredCount(s) >= rulesFor(12).win) intr++;
        for (const p of players) { const a = side[s.side[p] as 'guard' | 'intruder']; a.n++; a.rank += (rk[p] - 1) / 11; if (rk[p] === 1) a.first++; if (rk[p] >= 9) a.last++; a.score += sc[p] ?? 0; }
        void delivered;
      });
      out.hs = { ...r, intruderWin: pct(intr, games), sides: Object.fromEntries(Object.entries(side).map(([k, a]) => [k, { rank: +(a.rank / a.n).toFixed(3), first: pct(a.first, a.n), bottom4: pct(a.last, a.n), score: +(a.score / a.n).toFixed(2) }])) };
    }
    // --- クラウン・アウトブレイク：役 ---
    if (want('ob')) {
      const role: Record<string, Acc> = {}; let infectedEnd = 0, games = 0;
      const r = simMatch('ob', 11, N, (st, rk, players) => {
        const s = st as ObState; games++;
        const sc = engineOf('ob').scores(s);
        for (const p of players) { const a = (role[s.role[p]] ??= acc()); a.n++; a.rank += (rk[p] - 1) / 10; if (rk[p] === 1) a.first++; if (rk[p] >= 8) a.last++; a.score += sc[p] ?? 0; }
        infectedEnd += players.filter((p) => s.infected[p]).length;
      });
      out.ob = { ...r, infectedEnd: +(infectedEnd / games).toFixed(2), roles: Object.fromEntries(Object.entries(role).map(([k, a]) => [k, { n: a.n, rank: +(a.rank / a.n).toFixed(3), first: pct(a.first, a.n), bottom4: pct(a.last, a.n), score: +(a.score / a.n).toFixed(2) }])) };
    }
    // --- アセンブルパズルと奈落マッチ ---
    for (const [id, size] of [['asm', 12], ['p01', 4], ['p02', 4], ['p03', 4], ['p04', 4], ['p06', 4], ['p08', 4], ['p09', 4]] as const) {
      if (want(id)) out[id] = simMatch(id, size, N);
    }

    // --- 大会の通し（DAY1〜DAY2 の夜まで） ---
    if (want('tour')) {
      const T = Number(process.env.BALANCE_TOUR ?? Math.min(N, 300));
      const per: Record<string, { n: number; prison1: number; out1: number; prison2: number; out2: number; top1: number; top2: number }> = {};
      let heroOut1 = 0, heroOut2 = 0, done = 0; const games: Record<string, number> = {};
      const repeatPrison = { both: 0, n: 0 };
      for (let i = 0; i < T; i++) {
        const s = useNewDay1(newGame({ gender: i % 2 ? 'f' : 'm', name: '試験 太郎', seed: 70000 + i, castMode: 'random' }));
        s.phase = 'morning';
        const ids = [...ALL_IDS];
        await autoAdvance(s, 3, 'morning', { free: false });
        // 主人公が脱落した日は history に入らない（そこで大会が終わる）ので、その日の記録（today）も足す
        const h = [...s.history];
        if (!s.actors.hero.alive && s.today?.mainRanking?.length && !h.some((d) => d.day === s.today.day)) h.push(s.today as never);
        if (!h[0]) continue;
        done++;
        for (const p of ids) {
          const a = (per[p] ??= { n: 0, prison1: 0, out1: 0, prison2: 0, out2: 0, top1: 0, top2: 0 });
          a.n++;
          if ((h[0].prisonRanking ?? []).includes(p)) a.prison1++;
          if ((h[0].eliminated ?? []).includes(p)) a.out1++;
          if (h[0].mainRanking[0] === p) a.top1++;
          if (h[1]) { if ((h[1].prisonRanking ?? []).includes(p)) a.prison2++; if ((h[1].eliminated ?? []).includes(p)) a.out2++; if (h[1].mainRanking[0] === p) a.top2++; }
        }
        if (!s.actors.hero.alive && h.length === 1) heroOut1++;
        if (!s.actors.hero.alive && h.length === 2) heroOut2++;
        for (const d of h.slice(0, 2)) { games[`${d.day}:${d.main}`] = (games[`${d.day}:${d.main}`] ?? 0) + 1; if (d.prisonGame) games[`${d.day}:${d.prisonGame}`] = (games[`${d.day}:${d.prisonGame}`] ?? 0) + 1; }
        if (h[1]) { repeatPrison.n++; const again = h[1].prisonRanking.filter((p) => (h[0].prisonRanking ?? []).includes(p)).length; repeatPrison.both += again; }
      }
      out.tour = {
        n: done, heroOut1: pct(heroOut1, done), heroOut2: pct(heroOut2, done), games,
        prisonAgainAvg: +(repeatPrison.both / Math.max(1, repeatPrison.n)).toFixed(2),
        chars: Object.entries(per).map(([id, a]) => ({ id, n: a.n, top1: pct(a.top1, a.n), prison1: pct(a.prison1, a.n), out1: pct(a.out1, a.n), top2: pct(a.top2, a.n), prison2: pct(a.prison2, a.n), out2: pct(a.out2, a.n), out12: pct(a.out1 + a.out2, a.n) })).sort((x, y) => y.out12 - x.out12),
      };
    }
    if (process.env.BALANCE_OUT) writeFileSync(process.env.BALANCE_OUT, JSON.stringify(out, null, 1));
    for (const [k, v] of Object.entries(out)) {
      const r = v as { n: number; ms?: number; tieTop?: number; tieBottom?: number; skillRankCorr?: number; firstSpread?: number[]; lastSpread?: number[] };
      console.log(k, JSON.stringify({ n: r.n, ms: r.ms, tieTop: r.tieTop, tieBottom: r.tieBottom, corr: r.skillRankCorr, first: r.firstSpread, last: r.lastSpread }));
    }
    expect(Object.keys(out).length).toBeGreaterThan(0);
  }, 7_200_000);
});
