/**
 * 大会の難しさを測る時の、主人公の3通りの遊び方（docs/tour_difficulty.md）。
 * 人の遊び方そのものではない。能力・迷い・手の抜け方・決まった癖を変えて、強い／ふつう／初めての幅を作る。
 * 使うのは主人公の画面に出る物（engine.view）だけ。
 */
import { noiseFactor } from '../../../src/data/abilities';
import type { Stats } from '../../../src/data/characters';
import { CONFIG, type Difficulty } from '../../../src/data/config';
import type { Rng } from '../../../src/core/rng';
import type { GameState, MatchSlot } from '../../../src/core/types';
import * as A from '../../../src/matches/ark_chase';
import * as RL from '../../../src/matches/comp_rule';
import type { AiCtx, MatchEngine } from '../../../src/matches/types';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type HeroKind = 'pro' | 'mid' | 'new' | 'npc';
/** 1手を決める。mem は1試合の間の覚え。undefined を返すと CPU の考え */
type Play = (v: any, ctx: AiCtx, x: { mem: any; ai: () => any; def: () => any; ok: (m: any) => boolean; slot: MatchSlot }) => any;
export interface Hero {
  name: string;
  stats: Stats;
  /** その競技だけの能力（本人の記録に合わせた物） */
  only?: Record<string, Stats>;
  /** 主人公の考えに渡す段（ぶれ・先読み・競技ごとの段） */
  level: Difficulty;
  /** 1手ごとに、何もしない・時間切れになる率 */
  slip: number;
  /** 毎日、同じ棟の何人と話して、友好度がいくつ上がるか */
  talk: { people: number; gain: number };
  /** 逆転の鍵（館の謎）を手に入れる日と率。0 なら取らない */
  key: { day: number; rate: number };
  /** 試合ごとに、競技の「単純な遊び方」になってしまう率 */
  naive: number;
  best: boolean;
  /** カンパニーの動き方 */
  comp: RL.CompAuto;
}
const S = (n: number): Stats => ({ logic: n, strategy: n, memory: n, negotiation: n, acting: n, observation: n, luck: 5 });
export const HEROES: Record<Exclude<HeroKind, 'npc'>, Hero> = {
  // パズルは本人の記録（やさしいで1位が約7割、2026-12-24）に合わせた
  pro: { name: '上手な人', stats: S(9), only: { asm: S(7.7) }, level: 'normal', slip: 0, talk: { people: 4, gain: 4 }, key: { day: 4, rate: 0.7 }, naive: 0, best: true, comp: { a: 0.78, f: 6, take: 0.3, inv: 0.1, scat: 18, hunt: 5, speak: 0.6 } },
  mid: { name: '普通の人', stats: S(6.5), level: 'normal', slip: 0.03, talk: { people: 3, gain: 3 }, key: { day: 5, rate: 0.25 }, naive: 0.25, best: false, comp: { a: 0.68, f: 4, take: 0.12, inv: 0.1, scat: 14, hunt: 2, speak: 0.4 } },
  new: { name: '初めての人', stats: S(5), level: 'easy', slip: 0.06, talk: { people: 2, gain: 2 }, key: { day: 6, rate: 0.05 }, naive: 0.6, best: false, comp: { a: 0.6, f: 3, take: 0.05, inv: 0.05, scat: 8, speak: 0.2 } },
};

export function heroCtx(h: Hero, base: AiCtx, id: string): AiCtx {
  const d = CONFIG.difficulty[h.level], stats = h.only?.[id] ?? h.stats, sk = (stats.memory - 1) / 9;
  return { ...base, stats, level: h.level, noise: d.noise * noiseFactor(id, stats), memoryLoss: d.memoryLoss * (1.5 - sk) };
}

// ---------------- 競技ごとの遊び方 ----------------
const others = (v: any): any[] => v.players.filter((p: any) => p !== 'hero');

/** インサイト：相談に加わり、分け前を多く求める（docs/exploits.md で残した勝ち方） */
const cinGreedy: Play = (v, _c, { ai, ok }) => {
  const s = v.split;
  if (!s || s.final || s.resp.hero || !(v.phase === 'split' || v.teamStatus === 'split')) return ai();
  const o = v.mates as any[], base = Math.floor(s.pool / 4), alloc: any = { hero: Math.min(s.pool, base + 5) };
  let rest = s.pool - alloc.hero;
  o.forEach((m, i) => { const n = Math.floor(rest / (o.length - i)); alloc[m] = n; rest -= n; });
  for (const m of [{ t: 'offer', alloc }, { t: 'reject', counter: alloc }]) if (ok(m)) return m;
  return s.offer && (s.offer.alloc.hero ?? 0) >= base ? { t: 'agree' } : ok({ t: 'reject' }) ? { t: 'reject' } : ai();
};
/** インサイト：相談の半分は見ているだけ */
const cinHalf: Play = (_v, c, { ai, def }) => (c.rng.chance(0.5) ? ai() : def());

/** ゲート：人に聞かず、点の高い門へ行く */
const cgBest: Play = (v, _c, { ai }) => {
  if (v.phase !== 'talk') return { t: 'ready' };
  const f = v.conf[v.round], g = f.red.pts >= f.blue.pts ? 'red' : 'blue';
  if (v.inbox[0]) return ai();
  return v.myPick !== g ? { t: 'pick', gate: g } : { t: 'ready' };
};

/** バンク：盗まずに貯めるだけ */
const bankSave: Play = (v, _c, { ai }) => (v.phase === 'plan' ? { t: 'act', door: 'A', time: 24 } : v.phase === 'claim' ? { t: 'claim', k: 'no' } : ai());
/** バンク：2周目から大きく盗む（ばれやすい） */
const bankRob: Play = (v, _c, { ai }) => (v.phase === 'plan' ? (v.lap >= 2 ? { t: 'act', door: 'B', tiers: 3, time: 36 } : { t: 'act', door: 'A', time: 24 }) : ai());

/** トラップ・ボックス：箱の中身を ask 回まで聞いてから、いちばん宝石らしい箱を開ける。申告と答えは本当の事を言う */
const box = (ask: number): Play => (v, ctx, { ai, def, ok }) => {
  if (v.react?.left[0] === 'hero') return { t: 'pass' };
  if (v.question?.to === 'hero' && v.question.answer === undefined) return { t: 'answer', kind: v.hand[v.question.index].kind };
  if (v.phase === 'preference') return def();
  if (v.phase === 'claim') return { t: 'claim', gems: v.hand.filter((c: any) => c.kind === 'gem').length, bomb: v.hand.some((c: any) => c.kind === 'bomb') };
  if (v.phase === 'consult') { const m = { t: 'declare', side: 'explorer' }; return ask > 3 && !v.lines.some((l: any) => l.game === v.game && l.who === 'hero' && l.type === 'declare') && ok(m) ? m : { t: 'ready' }; }
  if (v.phase !== 'cut') return ai();
  const now = (l: any) => l.game === v.game && l.round === v.round, sab = v.role === 'saboteur';
  const said = (x: any) => v.lines.filter((l: any) => now(l) && l.who === x.to && l.index === x.index && l.type === 'answer').at(-1)?.kind;
  const lied = (p: any) => v.evidence.filter((e: any) => e.game === v.game && e.from === p).length;
  const rate = (x: any) => {
    const k = said(x);
    if (sab) return k === 'bomb' ? 9 : k === 'gem' ? -3 : k === 'empty' ? 1 : k === 'unknown' ? 3 : 0.5 + ctx.rng.next();
    const left = v.claims[x.to].gems - v.openings.filter((q: any) => now(q) && q.owner === x.to && q.kind === 'gem').length;
    return ctx.rng.next() * 0.1 - lied(x.to) * 2 - (v.declared[x.to] === 'saboteur' ? 4 : 0) + (left / Math.max(1, v.remaining[x.to])) * 1.5 + (k === 'gem' ? 4 : k === 'empty' ? -4 : k === 'bomb' ? -20 : k === 'unknown' ? -6 : 0);
  };
  const c = others(v).flatMap((to) => Array.from({ length: v.hand.length }, (_, index) => ({ to, index })).filter((x) => !(v.opened[x.to] ?? []).includes(x.index))).map((x) => ({ x, r: rate(x) })).sort((a, b) => b.r - a.r).map((q) => q.x);
  if (v.turnAsks.length < ask && !(said(c[0]) === (sab ? 'bomb' : 'gem') && !lied(c[0].to))) { const u = c.find((x) => said(x) === undefined), m = u && { t: 'ask', ...u }; if (m && ok(m)) return m; }
  return { t: 'open', ...c[0] };
};

const ITEMS = ['coaster', 'drop', 'haunt', 'wheel', 'merry', 'train', 'rest', 'gift', 'vend', 'bear', 'bunny', 'clown'];
const FIRST: Record<string, number> = { mega: 12, castle: 10, cotton: 2, balloon: 3, parade: 4, ticket: 3, speaker: 3, map: 2 };
const LIMIT: Record<string, number> = { mega: 55, castle: 40, cotton: 12, balloon: 14, parade: 12, ticket: 12, speaker: 8, map: 8 };
/** パーク：画面と同じ形で遊ぶ。ask＝人に場所を聞くか、medals＝受付でゴールドに替える枚数。置く場所は CPU の考え */
const park = (ask: boolean, medals: number): Play => (v, _c, { ai, ok }) => {
  if (v.phase === 'prep') return v.medals < medals && ok({ t: 'desk' }) ? { t: 'desk' } : { t: 'ready' };
  if (v.phase === 'talk') {
    if (v.want?.gripe) return { t: 'gripe', k: 1 };
    if (ask) for (const q of ['all', 'hint']) for (const to of others(v)) { const m = { t: 'ask', to, q }; if (ok(m)) return m; }
    return { t: 'ready' };
  }
  if (v.phase !== 'auction') return ai();
  const a = v.auction;
  if (a.survey) return { t: 'survey', it: ITEMS.find((it) => ok({ t: 'survey', it })) };
  if (a.sold) return { t: 'next' };
  const price = a.lead ? a.price + (a.price < 10 ? 1 : a.price < 30 ? 2 : a.price < 60 ? 3 : 5) : FIRST[a.lot];
  if (a.lead !== 'hero' && price <= LIMIT[a.lot] && ok({ t: 'bid', v: price })) return { t: 'bid', v: price };
  return a.lead !== 'hero' && !a.out && ok({ t: 'out' }) ? { t: 'out' } : { t: 'tick' };
};

/** ポーカー：形ができていれば賭け、できていなければ降りる。手札の強さしか見ない */
const pokerSimple: Play = (v, _c, { ok, ai }) => {
  if (v.phase !== 'exchange' && v.phase !== 'talk' && v.phase !== 'show' && !(v.asks?.at(-1) && v.asks.at(-1).reply === undefined)) {
    const call = { t: 'act', a: v.toMatch > v.bet.hero ? 'call' : 'check' }, fold = { t: 'act', a: v.toMatch > v.bet.hero ? 'fold' : 'check' };
    const raise = (to: number) => { const mx = v.bet.hero + v.chips.hero, mn = Math.min(mx, v.toMatch + v.minRaise), m = { t: 'act', a: 'raise', to: Math.max(mn, Math.min(mx, Math.round(to))) }; return ok(m) ? m : call; };
    const [a, b] = v.hole.map((c: number) => c >> 2).sort((x: number, y: number) => y - x);
    if (v.street === 0) return a === b || a >= 11 || (a >= 9 && b >= 7) ? raise(v.blinds[1] * 3) : v.toMatch <= v.blinds[1] * 2 ? call : fold;
    return a === b || v.board.some((c: number) => c >> 2 === a || c >> 2 === b) ? raise(v.toMatch + v.pot) : fold;
  }
  return ai();
};

// ---------------- アーク（画面と同じ形で、主人公だけ歩き方を決める） ----------------
type Walk = (s: any, p: any, m: any) => void;
const dist = (a: any, b: any): number => Math.hypot(a.x - b.x, a.y - b.y);
const go = (p: any, q: any, r = 1.2): void => { p.goal = dist(p.pos, q) > r ? { x: Math.round(q.x), y: Math.round(q.y) } : undefined; };
const act = (s: any, m: any): boolean => A.arkcValid(s, 'hero', m) && (A.arkcAct(s, 'hero', m), true);
const seen = (s: any): any[] => A.arkcAlive(s).filter((o) => o !== 'hero' && A.arkcVisible(s, 'hero', o));
const at = (s: any, o: any): any => A.arkcP(s, o).pos;
/** 部屋の仕掛けを順に回る（1人で歩き回る） */
const tourRooms: Walk = (s, p, m) => {
  m.i ??= 0;
  const g = A.ARKC_GADGETS[m.i % A.ARKC_GADGETS.length];
  if (A.arkcSealed(s, g.room) || A.arkcLocked(s, g.room) || dist(p.pos, g.pos) < 2) m.i++; else if (!p.goal || m.g !== m.i) { m.g = m.i; go(p, g.pos); }
};
/** 人が近ければ離れ、いなければ隠れる */
const careful: Walk = (s, p, m) => {
  if ((p.hiddenUntil ?? 0) > s.t) return;
  const v = seen(s).map((o) => at(s, o)).filter((q) => dist(q, p.pos) < 9);
  if (v.length) {
    if (p.goal && s.t < (m.at ?? 0)) return;
    m.at = s.t + 1500;
    const score = (q: any) => Math.min(...v.map((z) => dist(z, q))) - dist(q, p.pos) * 0.3;
    const b = A.ARKC_NAV.filter((q) => dist(q, p.pos) < 25 && dist(q, p.pos) > 6 && !A.arkcBlocked(s, 'hero', q)).sort((x, y) => score(y) - score(x))[0];
    if (b) p.goal = { ...b };
  } else if ((p.hideReadyAt ?? 0) <= s.t) {
    const h = A.ARKC_HIDES.map((q, spot) => ({ pos: q.pos, spot })).sort((x, y) => dist(x.pos, p.pos) - dist(y.pos, p.pos))[0];
    if (dist(p.pos, h.pos) <= 1.4) { p.goal = undefined; act(s, { t: 'hide', spot: h.spot }); } else go(p, h.pos, 0.5);
  }
};
const chase: Walk = (s, p, m) => {
  for (const o of A.arkcAlive(s)) if (act(s, { t: 'infect', target: o })) return;
  const v = seen(s).filter((o) => !A.arkcBlack(A.arkcP(s, o).role)).sort((a, b) => dist(at(s, a), p.pos) - dist(at(s, b), p.pos));
  if (v[0]) { go(p, at(s, v[0]), 0.5); m.g = -1; } else tourRooms(s, p, m);
};
const lockDoor: Walk = (s, p) => {
  if (p.locking) { p.goal = undefined; return; }
  const d = A.ARKC_DOORS.filter((q) => q.room !== 'power' && !A.arkcSealed(s, q.room)).sort((a, b) => dist(a.center, p.pos) - dist(b.center, p.pos))[0];
  if (dist(d.center, p.pos) > 1.8) go(p, d.center, 1); else { p.goal = undefined; act(s, { t: 'lock', door: d.id }); }
};
function arkPlay(s: any, white: Walk): void {
  if (!s.assigned) A.arkcAssign(s);
  const paths = new Map(), mem: any = {};
  for (let n = 0; s.phase !== 'done' && n < 20_000; n++) {
    if (s.phase === 'interval') A.arkcNextGame(s);
    if (s.phase === 'entry') { A.arkcDistributeStarts(s); A.arkcBegin(s); paths.clear(); }
    if (s.phase === 'explore') {
      const p = s.p.hero;
      if (p.alive) {
        p.nextThink = Infinity;
        if (p.pos && !p.transit && !((p.stunUntil ?? 0) > s.t)) {
          if (p.role === 'knight') for (const o of A.arkcAlive(s)) if (o !== 'hero' && act(s, { t: 'shield', target: o })) break;
          (p.role === 'killer' ? chase : p.role === 'accomplice' ? lockDoor : white)(s, p, mem);
        }
      } else p.nextThink = 0;
      A.arkcSimWalk(s, paths, 200);
    }
    A.arkcTick(s, 200);
  }
}

/** 上手な人だけの遊び方と、分かっていない人の単純な遊び方。無い競技は、能力とぶれだけで差が付く */
const BEST: Record<string, Play> = { cin: cinGreedy, tb: box(8), park: park(true, 4) };
const NAIVE: Record<string, Play[]> = { cin: [cinHalf], cg: [cgBest], cbank: [bankSave, bankSave, bankRob], tb: [box(1)], park: [park(false, 0)], pk: [pokerSimple] };

export interface Seat { play(state: GameState, slot: MatchSlot, engine: MatchEngine, base: AiCtx, rng: Rng): unknown }
/** 主人公の席。1つの大会で1つ作る */
export function heroSeat(h: Hero, count: (key: string) => void = () => {}): Seat {
  let cur: MatchSlot | null = null, mem: any = {}, play: Play | undefined, naive = false;
  return {
    play(_state, slot, engine, base, rng) {
      const s = slot.state as any;
      if (cur !== slot) {
        cur = slot; mem = {}; naive = rng.chance(h.naive);
        play = naive ? NAIVE[slot.id] && rng.pick(NAIVE[slot.id]) : h.best ? BEST[slot.id] : undefined;
        // 会話のある形で遊ぶ競技は、画面と同じく1手ずつ進める
        if (play && slot.id === 'park') engine.live?.(s);
      }
      if (slot.id === 'ark') { if (!naive && !h.best) return { t: 'sim' }; arkPlay(s, h.best ? careful : tourRooms); return null; }
      if (slot.id === 'comp') {
        if (s.phase === 'desk') return { t: 'role', role: null, bid: 0 };
        const g = structuredClone(s.g), r = rng; RL.useRng(() => r.next()); RL.auto(g, h.comp);
        return { t: 'step', at: g.k * 6, g, ui: s.ui };
      }
      const ctx = heroCtx(h, base, slot.id), v = engine.view(s, 'hero'), ok = (m: any) => engine.validate(s, 'hero', m), def = () => engine.defaultMove(s, 'hero');
      if (h.slip && rng.chance(h.slip)) {
        // 考えずに手を出す・時間切れ。ゲートは、何も選ばないと白になるので、点の高い門を押す
        const m = slot.id === 'cg' && v.phase === 'talk' ? cgBest(v, ctx, { mem, ai: () => null, def, ok, slot }) : def();
        if (ok(m)) return m;
      }
      const m = play ? play(v, ctx, { mem, ai: () => engine.ai(v, ctx), def, ok, slot }) : engine.ai(v, ctx);
      if (ok(m)) return m;
      count(`bad:${slot.id}`);
      return def();
    },
  };
}
