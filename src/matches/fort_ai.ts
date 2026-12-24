/** クラウン・フォート（fort）の NPC。自分の view と性格・能力だけで決める（docs/fort.md「NPC の考え方」）。必ず自分の勝ちを狙い、誰にも譲らない */
import DATA from '../data/fort.json';
import type { CharId } from '../data/characters';
import type { FortClaim, FortMove, FortRule, FortView } from './fort';
import { diffOf } from './fin_util';
import { skill, type AiCtx } from './types';

const N = DATA.npc, P = DATA.provisional, K = DATA.approved.forts;
const POOL: number[][] = DATA.pool.split(' ').map((x) => [...x].map((c) => c.charCodeAt(0) - 97));
/** 難易度で変わるのは NPC の腕だけ：点に合わせただけの配置や置きまちがいが混ざる割合・相手の兵の思い描き方・見積もりのぶれ・移し替えの決断・嘘のつじつま */
const level = (ctx: AiCtx) => N.level[diffOf(ctx, 'fort')];
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const RULES = P.rules as FortRule[];

/** 勝者の番号（0〜2、いなければ -1）。matches/fort.ts の fortWinner と同じ決まりを、数だけで速く */
export function winAt(rule: FortRule, x: number, y: number, z: number): number {
  let w: number;
  if (x === y) w = y === z ? -1 : 2;
  else if (y === z) w = 0;
  else if (x === z) w = 1;
  else if (rule === 'most') w = x > y && x > z ? 0 : y > z ? 1 : 2;
  else w = (x > y) !== (x > z) ? 0 : (y > x) !== (y > z) ? 1 : 2;
  return w >= 0 && [x, y, z][w] === 0 ? -1 : w;
}

/** 合計を total にそろえて分け直す（from 番目より前は触らない） */
function rescale(a: number[], from: number, total: number, ctx: AiCtx, fixed: Set<number> = new Set()): number[] {
  const free = Array.from({ length: K - from }, (_, i) => from + i).filter((k) => !fixed.has(k));
  const want = Math.max(0, total - [...fixed].filter((k) => k >= from).reduce((s, k) => s + a[k], 0));
  const now = free.reduce((s, k) => s + a[k], 0), o = [...a];
  let used = 0;
  for (const k of free) { o[k] = now ? Math.floor((a[k] * want) / now) : 0; used += o[k]; }
  while (used < want && free.length) { o[ctx.rng.pick(free)]++; used++; }
  return o;
}
/** 点に合わせて素直に分ける（真ん中の砦は少なめ） */
export function naturalPlan(ctx: AiCtx): number[] {
  const w = P.points.map((p, k) => p * (RULES[k] === 'mid' ? 0.7 : 1.1) * (0.35 + ctx.rng.next() * 1.3)), total = w.reduce((a, b) => a + b, 0);
  return rescale(w.map((x) => Math.round((x / total) * P.soldiers * 100)), 0, P.soldiers, ctx);
}

interface Known { me: number; y: CharId; z: CharId; score: number[]; carry: number; from: number; prio: number[] }
function known(v: FortView, me: CharId): Known {
  const [y, z] = v.players.filter((p) => p !== me), pr = (p: CharId) => { const i = v.priority.indexOf(p); return i < 0 ? 99 : i; };
  return { me: 0, y, z, score: [me, y, z].map((p) => v.score[p]), carry: v.carry, from: v.opened, prio: [me, y, z].map(pr) };
}
/** 自分が首位で終わるか（同点はアセンブルパズルの順位） */
function wins(g: Known, a: number[], b: number[], c: number[]): number {
  const s = [...g.score]; let carry = g.carry;
  for (let k = g.from; k < K; k++) { const w = winAt(RULES[k], a[k], b[k], c[k]), pt = P.points[k] + carry; if (w >= 0) { s[w] += pt; carry = 0; } else carry = pt; }
  const beats = (i: number) => s[0] > s[i] || (s[0] === s[i] && g.prio[0] < g.prio[i]);
  return beats(1) && beats(2) ? 1 : 0;
}

/** q の言う数を信じる度合い（0〜1）。開いた砦で分かった嘘と本当・ふだんの信頼から */
export function credence(v: FortView, ctx: AiCtx, q: CharId): number {
  if (ctx.trueAllies?.includes(q)) return 0.95;
  const said = v.claims.filter((c) => c.by === q && c.to === ctx.self);
  const lies = said.filter((c) => c.verdict === 'lie').length, truths = said.filter((c) => c.verdict === 'true').length;
  return clamp(N.credence + (ctx.relation(q).trust - 50) * N.credenceTrust + truths * N.credenceTrue - lies * N.credenceLie - (ctx.liesCaught?.(q) ?? 0) * 0.03, 0.05, 0.93);
}

/** 相手 q の残りの兵を、見えた数・馬車の行き先・聞いた話から思い描く */
function guess(v: FortView, ctx: AiCtx, q: CharId): number[] {
  const seen = v.results.map((r) => r.n[q]), at = v.opened, rest = P.soldiers - seen.reduce((a, b) => a + b, 0);
  let best: number[] | null = null, gap = 1e9;
  for (let i = 0; i < 10; i++) {
    const c = ctx.rng.chance(N.natural) ? naturalPlan(ctx) : ctx.rng.pick(POOL);
    const d = seen.reduce((a, n, k) => a + Math.abs(n - c[k]), 0);
    if (d < gap) { gap = d; best = c; }
  }
  let o = rescale(seen.concat(best!.slice(at)), at, rest, ctx);
  // 移し替え：元の砦は減り、先の砦は増えている
  for (const m of v.moves) if (m.by === q && m.to >= at) {
    const n = m.from >= at ? Math.min(o[m.from], 1 + Math.floor(ctx.rng.next() * Math.max(1, o[m.from]))) : 0;
    if (m.from >= at) { o[m.from] -= n; o[m.to] += n; }
  }
  const trust = credence(v, ctx, q) * (doubtful(v, ctx, q) ? 0.35 : 1), fixed = new Set<number>();
  const said = new Map<number, FortView['claims'][number]>();
  for (const c of v.claims) if (c.by === q && c.to === ctx.self && c.fort >= at) said.set(c.fort, c);
  for (const c of said.values()) if (c.n <= rest && !v.moves.some((m) => m.by === q && m.at >= c.at && (m.from === c.fort || m.to === c.fort)) && ctx.rng.chance(trust)) { o[c.fort] = c.n; fixed.add(c.fort); }
  if (fixed.size) o = rescale(o, at, rest, ctx, fixed);
  return o;
}
const chanceOf = (g: Known, mine: number[], seen: [number[], number[]][]) => seen.reduce((a, [y, z]) => a + wins(g, mine, y, z), 0) / seen.length;

/**
 * 配置の案：計算で求めた配置の束からくじで選ぶ。いちばん強そうな 1 つを選ぶと、かえって読まれて、決まった配置に負け続ける（2026-12-24 に直した）。
 * 腕の低い人・やさしい難易度ほど、点に合わせて素直に分けた配置と、数人の置きまちがいが混ざる。度胸のある人は、1 つの砦に集めた配置をやや好む
 */
export function choosePlan(_v: FortView, ctx: AiCtx): number[] {
  const L = level(ctx), weak = 1 - skill(ctx.stats.strategy);
  if (ctx.rng.chance(clamp(L.plain * (0.6 + weak), 0, 1))) return naturalPlan(ctx);
  let plan = [...ctx.rng.pick(POOL)];
  const like = (ctx.personality.risk - 50) / 50, other = ctx.rng.pick(POOL);
  if (ctx.rng.chance(Math.abs(like) * N.taste) && Math.sign(Math.max(...other) - Math.max(...plan)) === Math.sign(like)) plan = [...other];
  if (ctx.rng.chance(L.slip)) for (let i = ctx.rng.int(1, 3); i > 0; i--) {
    const from = ctx.rng.int(0, K - 1), to = ctx.rng.int(0, K - 1), n = Math.min(plan[from], ctx.rng.int(1, 3));
    plan[from] -= n; plan[to] += n;
  }
  return plan;
}

/** 引き受けた頼みは守る人（素直で、腹黒くない） */
const keepsWord = (ctx: AiCtx) => ctx.personality.honesty >= 60 && ctx.personality.scheming < 60;
/** 移し替えの一番良い手と、勝つ割合の上がり幅 */
function bestMove(v: FortView, ctx: AiCtx): { m: Extract<FortMove, { t: 'move' }>; gain: number } | null {
  const g = known(v, ctx.self), mine = v.men.map((x) => x ?? 0), at = v.opened;
  const L = level(ctx), seen = Array.from({ length: Math.round(N.samples * L.look) }, () => [guess(v, ctx, g.y), guess(v, ctx, g.z)] as [number[], number[]]);
  const base = chanceOf(g, mine, seen), word = keepsWord(ctx);
  let out: { m: Extract<FortMove, { t: 'move' }>; gain: number } | null = null;
  for (let from = at; from < K; from++) for (let to = at; to < K; to++) if (from !== to) for (let n = 1; n <= mine[from]; n += mine[from] > 6 ? 2 : 1) {
    const a = [...mine]; a[from] -= n; a[to] += n;
    // 引き受けた頼みを破る手は、素直な人ほど避ける
    const broke = v.pleas.some((q) => q.to === ctx.self && q.reply === 'yes' && q.status === 'open' && (q.kind === 'stay' ? to === q.fort : from !== q.fort));
    const friend = v.pleas.some((q) => q.to === ctx.self && q.reply === 'yes' && q.status === 'open' && (ctx.trueAllies?.includes(q.from) || ctx.honestTo?.includes(q.from)));
    if (broke && (friend || word)) continue;
    const gain = chanceOf(g, a, seen) - base - (broke ? 0.03 + ctx.personality.honesty * 0.0015 : 0) + ctx.rng.gauss(0, N.moveBlur * ctx.noise * L.blur * (1.2 - skill(ctx.stats.strategy)));
    if (!out || gain > out.gain) out = { m: { t: 'move', from, to, n }, gain };
  }
  return out;
}

/** 言う数：本当か、嘘か。嘘は、多い所は少なく・少ない所は多く見せる */
function word(v: FortView, ctx: AiCtx, fort: number, to: CharId): number {
  const real = v.men[fort] ?? 0, Q = ctx.personality;
  if (ctx.trueAllies?.includes(to) || ctx.honestTo?.includes(to)) return real;
  const p = clamp(N.lie + (Q.scheming - 50) * N.lieScheming - (Q.honesty - 50) * N.lieHonesty + (P.points[fort] - 3.5) * 0.03 - (ctx.relation(to).trust - 50) * 0.002, 0.03, 0.92);
  if (!ctx.rng.chance(p)) return real;
  const rest = P.soldiers - v.results.reduce((a, r) => a + r.n[ctx.self], 0);
  const n = RULES[fort] === 'most'
    ? real >= 7 ? (ctx.rng.chance(0.65) ? ctx.rng.int(0, 3) : real + ctx.rng.int(3, 7)) : ctx.rng.int(7, 13)
    : real + (ctx.rng.chance(0.5) && real >= 3 ? -ctx.rng.int(2, 3) : ctx.rng.int(2, 5));
  // つじつま：その人にもう言った数と合わせて、残りの兵を超える嘘は、頭の回る人ほど避ける
  const told = new Map<number, number>();
  for (const c of v.claims) if (c.by === ctx.self && c.to === to && c.fort >= v.opened && c.fort !== fort) told.set(c.fort, c.n);
  const room = ctx.rng.chance(clamp(skill(ctx.stats.logic) + level(ctx).neat, 0, 1)) ? Math.max(0, rest - [...told.values()].reduce((a, b) => a + b, 0)) : rest;
  const x = clamp(n, 0, room);
  return x === real ? (real > 0 ? real - 1 : Math.min(rest, 3)) : x;
}

/** 同じ相談の間に言った数は変えない（前の相談で言った数も、ふだんはそのまま） */
const saidBefore = (v: FortView, me: CharId, to: CharId, fort: number): FortClaim['n'] | undefined => v.claims.filter((c) => c.by === me && c.to === to && c.fort === fort).at(-1)?.n;

function talk(v: FortView, ctx: AiCtx): FortMove {
  const me = ctx.self, Q = ctx.personality, at = v.opened;
  const ask = v.asks.find((a) => a.to === me && a.reply === 'pending');
  if (ask) {
    const before = saidBefore(v, me, ask.from, ask.fort);
    // 本当の数を言った後に、自分の馬車でその砦の人数が変わったら、前の数を繰り返さない（言い直すか、嘘にするかは人柄しだい）
    const stale = v.moves.some((m) => m.by === me && (m.from === ask.fort || m.to === ask.fort)) && v.claims.some((c) => c.by === me && c.to === ask.from && c.fort === ask.fort && c.n === before && c.real === before) && v.men[ask.fort] !== before;
    if (before !== undefined && !stale) return { t: 'answer', id: ask.id, n: before };
    const hide = clamp(N.hide + (P.points[ask.fort] - 3) * 0.05 - (ctx.relation(ask.from).like - 50) * 0.003 - (Q.scheming - 50) * 0.002, 0.03, 0.6);
    return { t: 'answer', id: ask.id, n: ctx.rng.chance(hide) ? null : word(v, ctx, ask.fort, ask.from) };
  }
  const plea = v.pleas.find((q) => q.to === me && q.reply === 'pending');
  if (plea) {
    // 得にならない頼みは断る。腹黒い人は、守る気が無くても引き受ける
    const g = known(v, me), mine = v.men.map((x) => x ?? 0), seen = Array.from({ length: 30 }, () => [guess(v, ctx, g.y), guess(v, ctx, g.z)] as [number[], number[]]);
    const need = plea.kind === 'leave' && mine[plea.fort] > 0 ? chanceOf(g, mine, seen) - 0.25 : 0;
    return { t: 'reply', id: plea.id, yes: ctx.rng.chance(clamp(0.45 + (ctx.relation(plea.from).like - 50) * 0.004 + (Q.scheming - 50) * 0.004 - need, 0.05, 0.95)) && !(plea.kind === 'leave' && !mine[plea.fort]) };
  }
  const others = v.players.filter((p) => p !== me && !v.ready[p]), busy = (q: CharId) => [...v.asks, ...v.pleas].some((a) => a.reply === 'pending' && (a.to === q || a.from === q));
  const free = others.filter((q) => !busy(q));
  const did = v.asks.filter((a) => a.from === me && a.at === at).length + v.pleas.filter((q) => q.from === me && q.at === at).length + v.claims.filter((c) => c.by === me && c.at === at && !v.asks.some((a) => a.to === me && a.from === c.to && a.fort === c.fort && a.at === at)).length;
  if (free.length && did < 2 && ctx.rng.chance(clamp(0.5 + Q.initiative * 0.004 - did * 0.3, 0.1, 0.9))) {
    const to = ctx.rng.pick(free), left = Array.from({ length: K - at }, (_, i) => at + i);
    // 知りたいのは点の高い砦と、次の砦
    const unknown = left.filter((k) => !v.claims.some((c) => c.by === to && c.to === me && c.fort === k) && !v.asks.some((a) => a.from === me && a.to === to && a.fort === k));
    const roll = ctx.rng.next();
    if (v.canMove[to] && roll < 0.22 && !v.pleas.some((q) => q.from === me && q.to === to && q.at === at)) {
      const strong = left.filter((k) => RULES[k] === 'most' && (v.men[k] ?? 0) >= 4).at(-1);
      if (strong !== undefined) return { t: 'plea', to, kind: ctx.rng.chance(0.7) ? 'stay' : 'leave', fort: strong };
    }
    if (roll < 0.62 && unknown.length && v.asks.filter((a) => a.from === me && a.to === to && a.at === at).length < P.askMax) return { t: 'ask', to, fort: ctx.rng.chance(0.55) ? unknown[unknown.length - 1] : unknown[0] };
    const tell = left.filter((k) => saidBefore(v, me, to, k) === undefined);
    if (tell.length) { const fort = ctx.rng.pick(tell); return { t: 'tell', to, fort, n: word(v, ctx, fort, to) }; }
  }
  if (v.canMove[me]) {
    const b = bestMove(v, ctx);
    // 「兵を引く」と約束した人は、大きく損をしない限り約束どおりに引く。損が大きい頼みは、始めから引き受けない
    const vow = keepsWord(ctx) && v.pleas.some((q) => q.to === me && q.reply === 'yes' && q.status === 'open' && q.kind === 'leave' && q.fort === b?.m.from);
    if (b && b.gain > (vow ? -0.12 : N.moveEdge[at - 1] * level(ctx).edge)) return b.m;
  }
  return { t: 'ready' };
}

export function fortAi(v: FortView, ctx: AiCtx): FortMove {
  if (v.phase === 'place') {
    const plan = v.plan ?? choosePlan(v, ctx), left = v.men.flatMap((x, k) => (x === null ? [k] : []));
    const fort = ctx.rng.pick(left), used = v.men.reduce<number>((a, x) => a + (x ?? 0), 0);
    return { t: 'send', fort, n: left.length === 1 ? P.soldiers - used : Math.min(plan[fort], P.soldiers - used), plan };
  }
  if (v.phase === 'talk') return talk(v, ctx);
  return { t: 'ready' };
}
/** 観察力は、聞いた数の食い違いに気づく力として使う（合計が残りの兵を超える・馬車が動いた後の古い話） */
export function doubtful(v: FortView, ctx: AiCtx, q: CharId): boolean {
  const said = new Map<number, number>();
  for (const c of v.claims) if (c.by === q && c.to === ctx.self && c.fort >= v.opened) said.set(c.fort, c.n);
  const rest = P.soldiers - v.results.reduce((a, r) => a + r.n[q], 0);
  return [...said.values()].reduce((a, b) => a + b, 0) > rest && ctx.rng.chance(0.3 + skill(ctx.stats.observation) * 0.7);
}
