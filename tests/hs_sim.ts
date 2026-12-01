/**
 * クラウン・ハイストの CPU 同士の試算（決まった戦法と CPU の組み合わせ）。tests/hs.test.ts と tests/hs12.test.ts で使う。
 * 決まった戦法は、遊び手が仲間に頼んでやりそうな「壊れた作戦」の見張り。
 */
import { Rng } from '../src/core/rng';
import { buildCtx } from '../src/core/runner';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { ADJ, breakdown, deliveredCount, dist, exitDist, HS, isExit, rulesFor, validAct, type HsAct, type HsState, type Zone } from '../src/matches/hs';
import { freshState } from './helpers';

export type Policy = (s: HsState, p: CharId) => HsAct;
export const playersOf = (n: number) => ALL_IDS.slice(0, n) as CharId[];

const step = (from: Zone, to: Zone, side: 'guard' | 'intruder'): Zone => {
  if (from === to) return from;
  const ns = ADJ[from].filter((n) => side === 'intruder' || !isExit(n));
  return ns.sort((a, b) => dist(a, to) - dist(b, to))[0];
};
const carriersIn = (s: HsState, z: Zone) => s.players.filter((q) => s.side[q] === 'intruder' && s.pos[q] === z && s.detained[q] === 0);
/** 区域にいる・隣から入りそうな人のうち、運搬中を優先して捜索 */
const bestTarget = (s: HsState, g: CharId): HsAct => {
  const z = s.pos[g];
  const here = carriersIn(s, z);
  const near = s.players.filter((q) => s.side[q] === 'intruder' && s.detained[q] === 0 && ADJ[s.pos[q]].includes(z) && !s.protect[q]);
  const pool = [...here.filter((q) => s.carry[q]), ...near.filter((q) => s.carry[q] && exitDist(z) < exitDist(s.pos[q])), ...here, ...near];
  return pool.length ? { k: 'search', target: pool[0] } : { k: 'wait' };
};
const guardIdx = (s: HsState, g: CharId) => s.players.filter((p) => s.side[p] === 'guard').indexOf(g);
export const guardPolicies: Record<string, Policy> = {
  // 西通路・東通路・中央（4 人目は中央金庫）で待って捜索するだけ
  camp: (s, g) => {
    const posts: Zone[] = ['W', 'E', 'C', 'VC'];
    const post = posts[guardIdx(s, g) % posts.length];
    return s.pos[g] !== post ? { k: 'move', to: step(s.pos[g], post, 'guard') } : bestTarget(s, g);
  },
  // 金庫に張り付く（4 人目は中央）
  vaults: (s, g) => {
    const posts: Zone[] = ['VW', 'VC', 'VE', 'C'];
    const post = posts[guardIdx(s, g) % posts.length];
    return s.pos[g] !== post ? { k: 'move', to: step(s.pos[g], post, 'guard') } : bestTarget(s, g);
  },
  read: (s, g) => {
    const post = readSlots(s)[g] ?? s.pos[g];
    if (s.pos[g] !== post) return { k: 'move', to: step(s.pos[g], post, 'guard') };
    return bestTarget(s, g);
  },
  // 巡回：2 手ごとに隣の区域へ
  patrol: (s, g) => {
    const route: Zone[] = ['W', 'VW', 'C', 'VC', 'VE', 'E'];
    if (s.turn % 2 === 1) return bestTarget(s, g);
    const i = (route.indexOf(s.pos[g]) + 1) % route.length;
    return { k: 'move', to: step(s.pos[g], route[i < 0 ? 0 : i], 'guard') };
  },
};
/** 読み：侵入者の集まり具合に合わせて、警備を金庫へ割り振る（試し） */
export function readSlots(s: HsState): Record<string, Zone> {
  const guards = s.players.filter((g) => s.side[g] === 'guard' && s.detained[g] === 0).sort();
  const intr = s.players.filter((q) => s.side[q] === 'intruder' && s.detained[q] === 0);
  const V: Zone[] = ['VW', 'VC', 'VE'];
  const COR: Record<string, Zone> = { VW: 'W', VE: 'E', VC: 'C' };
  const pres: { z: Zone; p: number }[] = [];
  for (const z of V) {
    const p = s.loot.some((l) => l.home === z && l.at === 'vault') ? intr.filter((q) => !s.carry[q] && dist(s.pos[q], z) <= 2).length : 0;
    const hot = s.vault[z as 'VW'].open || s.vault[z as 'VW'].work > 0;
    const k = hot ? 0.5 : 0;
    pres.push({ z, p: p * (1 - k) }); if (k) pres.push({ z: COR[z], p: p * k });
  }
  for (const q of intr) if (s.carry[q]) { const nx = ADJ[s.pos[q]].filter((n) => exitDist(n) < exitDist(s.pos[q]) && !isExit(n))[0]; if (nx) pres.push({ z: nx, p: 2 }); }
  const tot = pres.reduce((a, x) => a + x.p, 0);
  const slots: Zone[] = [];
  if (!tot) slots.push('VW', 'VE', 'VC', 'C');
  else {
    const want = pres.map((x) => ({ z: x.z, n: (x.p / tot) * guards.length })).filter((w) => w.n > 0);
    for (const w of want) for (let i = 0; i < Math.floor(w.n); i++) slots.push(w.z);
    want.sort((a, b) => (b.n % 1) - (a.n % 1));
    for (const w of want) if (slots.length < guards.length && w.n > 0) slots.push(w.z);
    while (slots.length < guards.length) slots.push('C');
  }
  const free = [...guards]; const got: Record<string, Zone> = {};
  for (const z of slots.slice(0, guards.length)) { free.sort((a, b) => dist(s.pos[a], z) - dist(s.pos[b], z) || (a < b ? -1 : 1)); got[free.shift() as string] = z; }
  return got;
}
export const intruderPolicies: Record<string, Policy> = {
  // 全員で同じ金庫へ（西金庫）、取ったら最短で西搬出口へ
  rush: (s, p) => {
    if (s.carry[p]) return { k: 'move', to: step(s.pos[p], 'XW', 'intruder') };
    const z = s.pos[p];
    if (z === 'VW') return s.vault.VW.open ? (s.loot.some((l) => l.home === 'VW' && l.at === 'vault') ? { k: 'take' } : { k: 'move', to: 'VC' }) : { k: 'work' };
    if (z === 'VC') return s.vault.VC.open ? { k: 'take' } : { k: 'work' };
    return { k: 'move', to: step(z, s.loot.some((l) => l.home === 'VW' && l.at === 'vault') ? 'VW' : 'VC', 'intruder') };
  },
  // 左右に分かれる：西の人は西金庫、東の人は東金庫
  split: (s, p) => {
    const home: Zone = s.origin[p] === 'XW' ? 'VW' : 'VE';
    const exit: Zone = s.origin[p];
    if (s.carry[p]) return { k: 'move', to: step(s.pos[p], exit, 'intruder') };
    const z = s.pos[p];
    const v = z === home ? z : null;
    if (v) return s.vault[home as 'VW'].open ? (s.loot.some((l) => l.home === home && l.at === 'vault') ? { k: 'take' } : { k: 'move', to: step(z, 'VC', 'intruder') }) : { k: 'work' };
    if (z === 'VC') return s.vault.VC.open ? { k: 'take' } : { k: 'work' };
    return { k: 'move', to: step(z, s.loot.some((l) => l.home === home && l.at === 'vault') ? home : 'VC', 'intruder') };
  },
};

export function playWith(players: CharId[], seed: number, gp?: Policy, ip?: Policy, heroSide?: 'guard' | 'intruder') {
  const st = freshState(seed);
  const s = HS.init(players, Rng.from(seed), { priority: players, heroSide }) as HsState;
  for (let guard = 0; guard < 20000 && !HS.done(s); guard++) {
    if (s.phase === 'act') {
      for (const p of s.players) {
        const pol = s.side[p] === 'guard' ? gp : ip;
        if (pol && !s.ready[p]) {
          const a = pol(s, p);
          HS.submit(s, p, { t: 'act', a: validAct(s, p, a) ? a : { k: 'wait' } } as never);
          s.planned[p] = true;
          HS.submit(s, p, { t: 'ready' });
          if (s.phase !== 'act') break;
        }
      }
      if (s.phase !== 'act') continue;
    }
    const p = HS.pending(s)[0];
    if (!p) break;
    let mv = HS.ai(HS.view(s, p), buildCtx(st, p, 'hs', Rng.from(`${seed}:${guard}`)));
    if (!HS.validate(s, p, mv)) mv = HS.defaultMove(s, p);
    HS.submit(s, p, mv);
  }
  return s;
}

export interface SimRow { intruderWin: number; deliveredAvg: number; capturesAvg: number; tiedPeopleAvg: number; stuckTurnsAvg: number; avgRankGuard: number; avgRankIntruder: number }

/** 戦法の組み合わせごとに n 局を回した結果 */
export function strategyTable(players: CharId[], N: number, seed0 = 1): Record<string, SimRow | Record<string, number>> {
  const out: Record<string, SimRow | Record<string, number>> = {};
  const gs: [string, Policy | undefined][] = [['CPU', undefined], ...Object.entries(guardPolicies)];
  const is: [string, Policy | undefined][] = [['CPU', undefined], ...Object.entries(intruderPolicies)];
  for (const [gn, gp] of gs) for (const [inm, ip] of is) {
    let win = 0; let del = 0; let caps = 0; let ties = 0; let idle = 0;
    const byRole = { guard: 0, intruder: 0, ng: 0, ni: 0 };
    for (let seed = seed0; seed < seed0 + N; seed++) {
      const s = playWith(players, seed, gp, ip);
      const d = deliveredCount(s);
      del += d; if (d >= rulesFor(players.length).win) win++;
      caps += s.log.reduce((a, l) => a + l.captures.length, 0);
      const b = breakdown(s);
      const tot = s.players.map((p) => b[p].total);
      ties += tot.filter((x) => tot.filter((y) => y === x).length > 1).length;
      idle += Object.values(s.idle).reduce((a, x) => a + x, 0);
      const order = HS.ranking(s).flat();
      for (const p of s.players) { byRole[s.side[p]] += order.indexOf(p) + 1; if (s.side[p] === 'guard') byRole.ng++; else byRole.ni++; }
    }
    out[`guard:${gn} × intruder:${inm}`] = {
      intruderWin: +(win / N).toFixed(2), deliveredAvg: +(del / N).toFixed(2), capturesAvg: +(caps / N).toFixed(2),
      tiedPeopleAvg: +(ties / N).toFixed(2), stuckTurnsAvg: +(idle / N).toFixed(2),
      avgRankGuard: +(byRole.guard / byRole.ng).toFixed(2), avgRankIntruder: +(byRole.intruder / byRole.ni).toFixed(2),
    };
  }
  return out;
}
