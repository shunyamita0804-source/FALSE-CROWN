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

/**
 * 第1戦の間は、その場の1位ではなく「2 戦の合計で1位になる見込み」で考える。
 * odds[自分−y の差][自分−z の差]＝その差で第2戦を迎えた時に、合計で1位になる割合（配置の束どうしの第2戦 4000 通りから。同点は半分）
 */
let oddsMade: number[][] | null = null;
function odds(): number[][] {
  if (oddsMade) return oddsMade;
  const pts = P.points, M = pts.reduce((a, b) => a + b, 0), seen = new Map<number, number>(), L = POOL.length, T = 4000;
  for (let i = 0; i < T; i++) {
    const a = POOL[i % L], b = POOL[(i * 7 + 13) % L], c = POOL[(i * 31 + 977) % L], s = [0, 0, 0]; let carry = 0;
    for (let k = 0; k < K; k++) { const w = winAt(RULES[k], a[k], b[k], c[k]); if (w < 0) carry += pts[k]; else { s[w] += pts[k] + carry; carry = 0; } }
    const key = (s[0] - s[1] + M) * 1000 + s[0] - s[2] + M; seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  const up = (d: number) => (d > 0 ? 1 : d === 0 ? 0.5 : 0);
  return oddsMade = Array.from({ length: M * 2 + 1 }, (_, i) => Array.from({ length: M * 2 + 1 }, (_, j) => {
    let win = 0; for (const [key, n] of seen) win += n * up(i - M + Math.floor(key / 1000) - M) * up(j - M + (key % 1000) - M);
    return win / T;
  }));
}
interface Known { me: number; y: CharId; z: CharId; score: number[]; carry: number; from: number; prio: number[]; final: boolean }
function known(v: FortView, me: CharId): Known {
  const [y, z] = v.players.filter((p) => p !== me), pr = (p: CharId) => { const i = v.priority.indexOf(p); return i < 0 ? 99 : i; };
  return { me: 0, y, z, score: [me, y, z].map((p) => v.score[p]), carry: v.carry, from: v.opened, prio: [me, y, z].map(pr), final: isLast(v) };
}
/** 自分が首位で終わる見込み（最後の戦いなら 0 か 1。同点はアセンブルパズルの順位） */
function wins(g: Known, a: number[], b: number[], c: number[]): number {
  const s = [...g.score]; let carry = g.carry;
  for (let k = g.from; k < K; k++) { const w = winAt(RULES[k], a[k], b[k], c[k]), pt = P.points[k] + carry; if (w >= 0) { s[w] += pt; carry = 0; } else carry = pt; }
  if (!g.final) { const o = odds(), mid = (o.length - 1) / 2; return o[s[0] - s[1] + mid][s[0] - s[2] + mid]; }
  const beats = (i: number) => s[0] > s[i] || (s[0] === s[i] && g.prio[0] < g.prio[i]);
  return beats(1) && beats(2) ? 1 : 0;
}

/** q の言う数を信じる度合い（0〜1）。開いた砦で分かった嘘と本当・ふだんの信頼から */
export function credence(v: FortView, ctx: AiCtx, q: CharId): number {
  if (ctx.trueAllies?.includes(q)) return 0.95;
  // 前の戦いでばれた嘘も覚えている
  const said = [...v.past.flatMap((b) => b.claims), ...v.claims].filter((c) => c.by === q && c.to === ctx.self);
  const lies = said.filter((c) => c.verdict === 'lie').length, truths = said.filter((c) => c.verdict === 'true').length;
  return clamp(N.credence + (ctx.relation(q).trust - 50) * N.credenceTrust + truths * N.credenceTrue - lies * N.credenceLie - (ctx.liesCaught?.(q) ?? 0) * 0.03, 0.05, 0.93);
}

/** 数人だけ動かす */
function nudge(a: number[], times: number, ctx: AiCtx): number[] {
  const o = [...a];
  for (let i = times; i > 0; i--) { const from = ctx.rng.int(0, K - 1), to = ctx.rng.int(0, K - 1), n = Math.min(o[from], ctx.rng.int(1, 3)); o[from] -= n; o[to] += n; }
  return o;
}
/** 前の戦いで、q が各砦に置いていた人数（開いているので全員に見える） */
const lastTime = (v: FortView, q: CharId): number[] | null => v.past.at(-1)?.results.map((r) => r.n[q]) ?? null;

/** 相手 q の残りの兵を、見えた数・馬車の行き先・聞いた話から思い描く */
function guess(v: FortView, ctx: AiCtx, q: CharId): number[] {
  const seen = v.results.map((r) => r.n[q]), at = v.opened, rest = P.soldiers - seen.reduce((a, b) => a + b, 0);
  let best: number[] | null = null, gap = 1e9;
  const before = lastTime(v, q);
  for (let i = 0; i < 10; i++) {
    // 第2戦：前の戦いと似た配置かもしれない、とも考える（開いた砦と合わなければ、下の比べ方で外れる）
    const c = before && i < 2 ? nudge(before, 2, ctx) : ctx.rng.chance(N.natural) ? naturalPlan(ctx) : ctx.rng.pick(POOL);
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
export function choosePlan(v: FortView | null, ctx: AiCtx): number[] {
  if (v?.bout) return nextPlan(v, ctx);
  return drawPlan(ctx);
}
function drawPlan(ctx: AiCtx): number[] {
  const L = level(ctx), weak = 1 - skill(ctx.stats.strategy);
  if (ctx.rng.chance(clamp(L.plain * (0.6 + weak), 0, 1))) return naturalPlan(ctx);
  let plan = [...ctx.rng.pick(POOL)];
  const like = (ctx.personality.risk - 50) / 50, other = ctx.rng.pick(POOL);
  if (ctx.rng.chance(Math.abs(like) * N.taste) && Math.sign(Math.max(...other) - Math.max(...plan)) === Math.sign(like)) plan = [...other];
  if (ctx.rng.chance(L.slip)) plan = nudge(plan, ctx.rng.int(1, 3), ctx);
  return plan;
}
/**
 * 第2戦の配置。癖の出る人は、前の戦いに近い配置をもう一度送る（1 戦目を見ていれば読める）。
 * そうでない時は、束から引いたいくつかの配置を、いまの点差と「相手も前と似た配置かもしれない」で見比べ、良い物ほど選びやすいくじで決める
 * （いちばん良い 1 つに決めると、かえって読まれる）
 */
function nextPlan(v: FortView, ctx: AiCtx): number[] {
  const mine = lastTime(v, ctx.self), L = level(ctx);
  // 会議室の約束：守る気の人は、ゆずった砦へは送らない。破る気の人は、いつもどおりに選ぶ
  const empty = new Set(v.vows.filter((q) => q.by === ctx.self && keepsVow(ctx, q.to)).map((q) => q.fort));
  const fit = (a: number[]) => (empty.size ? vacate(a, empty, ctx) : a);
  if (mine && ctx.rng.chance(clamp(L.habit * (1.5 - skill(ctx.stats.strategy)), 0, 0.8))) return fit(nudge(mine, ctx.rng.int(1, 3), ctx));
  const g = known(v, ctx.self), foe = (q: CharId) => { const b = lastTime(v, q); return heard(v, ctx, q, b && ctx.rng.chance(N.again) ? nudge(b, 2, ctx) : ctx.rng.pick(POOL)); };
  const foes = Array.from({ length: N.plans.foes }, () => [foe(g.y), foe(g.z)] as [number[], number[]]), plans = Array.from({ length: N.plans.draw }, () => fit(drawPlan(ctx)));
  const worth = plans.map((a) => Math.exp((chanceOf(g, a, foes) * L.look) / N.plans.heat));
  let x = ctx.rng.next() * worth.reduce((a, b) => a + b, 0);
  return plans.find((_, i) => (x -= worth[i]) <= 0) ?? plans[0];
}

/** ゆずった砦を 0 人にして、その分をほかへ回す */
function vacate(a: number[], empty: Set<number>, ctx: AiCtx): number[] {
  const o = a.map((x, k) => (empty.has(k) ? 0 : x));
  return rescale(o, 0, P.soldiers, ctx, empty);
}
/** 会議室で聞いた話を、信じる度合いの分だけ相手の配置の想像に入れる */
function heard(v: FortView, ctx: AiCtx, q: CharId, plan: number[]): number[] {
  if (!v.aims.length && !v.vows.length) return plan;
  const trust = credence(v, ctx, q);
  let o = plan;
  const aim = v.aims.find((a) => a.from === ctx.self && a.to === q && typeof a.fort === 'number');
  if (aim && ctx.rng.chance(trust)) for (let i = 0; i < 6 && Math.max(...o) !== o[aim.fort!]; i++) o = ctx.rng.pick(POOL);
  const gone = new Set(v.vows.filter((x) => x.by === q && x.to === ctx.self).map((x) => x.fort));
  return gone.size && ctx.rng.chance(trust) ? vacate(o, gone, ctx) : o;
}
/** ゆずる約束を守るか：人柄と、相手への信用から（同じ約束には、いつも同じ答え） */
function keepsVow(ctx: AiCtx, to: CharId): boolean {
  if (ctx.trueAllies?.includes(to) || ctx.honestTo?.includes(to)) return true;
  const R = N.room, Q = ctx.personality;
  return ctx.rng.chance(clamp(R.keep + (Q.honesty - 50) * R.keepHonesty + (Q.loyalty - 50) * R.keepLoyalty - (Q.scheming - 50) * R.keepScheming + (ctx.relation(to).trust - 50) * R.keepTrust, 0.05, 0.96));
}
/** 幕間の会議室：いちばん多く送る砦を聞く・砦のゆずり合いを持ちかける。答えには嘘も混ざる */
function roomMove(v: FortView, ctx: AiCtx): FortMove {
  const R = N.room, me = ctx.self, Q = ctx.personality, q = v.mate;
  const aim = v.aims.find((a) => a.to === me && a.fort === undefined);
  if (aim) {
    if (ctx.rng.chance(clamp(R.hide - (ctx.relation(aim.from).like - 20) * 0.002, 0.02, 0.4))) return { t: 'aimSay', id: aim.id, fort: null };
    // まだ配置は決めていない：本当に言う人は、点の高い一番多い人の砦を中心に、前の戦いの重い砦も考える。嘘の人は、別の砦を言う
    const was = lastTime(v, me), main = was && ctx.rng.chance(0.4) ? was.indexOf(Math.max(...was)) : ctx.rng.pick([3, 5, 5]);
    const honest = ctx.trueAllies?.includes(aim.from) || ctx.honestTo?.includes(aim.from);
    const lie = !honest && ctx.rng.chance(clamp(R.lie + (Q.scheming - 50) * N.lieScheming - (Q.honesty - 50) * N.lieHonesty - (ctx.relation(aim.from).trust - 50) * 0.003, 0.03, 0.9));
    return { t: 'aimSay', id: aim.id, fort: lie ? ctx.rng.pick([1, 3, 5].filter((k) => k !== main)) : main };
  }
  const deal = v.deals.find((d) => d.to === me && d.reply === 'pending');
  // もらう砦の点と、ゆずる砦の点を比べる。腹黒い人は、守る気が無くても引き受ける
  if (deal) return { t: 'dealAnswer', id: deal.id, yes: ctx.rng.chance(clamp(R.accept + (P.points[deal.give] - P.points[deal.want]) * 0.16 + (ctx.relation(deal.from).like - 20) * 0.004 + (Q.scheming - 50) * 0.004, 0.04, 0.95)) };
  if (!q || v.ready[me]) return { t: 'ready' };
  if (!v.aims.some((a) => a.from === me && a.to === q) && ctx.rng.chance(R.aim)) return { t: 'aim' };
  if (!v.deals.some((d) => (d.from === me && d.to === q) || (d.reply === 'yes' && (d.from === q || d.to === q))) && ctx.rng.chance(clamp(R.deal + Q.initiative * 0.002, 0, 0.9))) {
    // もう別の人と約束した砦は使わない
    const mine = new Set(v.vows.filter((x) => x.by === me).map((x) => x.fort)), free = [1, 2, 3, 4, 5].filter((k) => !mine.has(k));
    const want = ctx.rng.pick([5, 5, 3, 4].filter((k) => free.includes(k)).concat(free.length > 1 ? [] : [1])), give = ctx.rng.pick(free.filter((k) => k !== want && Math.abs(k - want) <= 2));
    if (give !== undefined && give !== want) return { t: 'deal', give, want };
  }
  return { t: 'ready' };
}

/** 引き受けた頼みは守る人（素直で、腹黒くない） */
const keepsWord = (ctx: AiCtx) => ctx.personality.honesty >= 60 && ctx.personality.scheming < 60;
/** 最後の戦いか */
const isLast = (v: FortView) => v.bout + 1 >= DATA.approved.bouts;
/** 移し替えの一番良い手と、勝つ割合の上がり幅 */
function bestMove(v: FortView, ctx: AiCtx): { m: Extract<FortMove, { t: 'move' }>; gain: number } | null {
  const g = known(v, ctx.self), mine = v.men.map((x) => x ?? 0), at = v.opened;
  const L = level(ctx), seen = Array.from({ length: Math.round(N.samples * L.look) }, () => [guess(v, ctx, g.y), guess(v, ctx, g.z)] as [number[], number[]]);
  const base = chanceOf(g, mine, seen), word = keepsWord(ctx);
  let out: { m: Extract<FortMove, { t: 'move' }>; gain: number } | null = null;
  // 会議室でゆずって、いまも空けている砦へは移さない（守ると決めた約束を、馬車で台無しにしない）
  const given = new Set(v.vows.filter((q) => q.by === ctx.self && q.status === 'open' && mine[q.fort] === 0).map((q) => q.fort));
  for (let from = at; from < K; from++) for (let to = at; to < K; to++) if (from !== to && !given.has(to)) for (let n = 1; n <= mine[from]; n += mine[from] > 6 ? 2 : 1) {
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
    if (b && b.gain > (vow ? -0.12 : N.moveEdge[at - 1] * level(ctx).edge * (isLast(v) ? 1 : N.firstEdge))) return b.m;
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
  if (v.phase === 'room') return roomMove(v, ctx);
  return { t: 'ready' };
}
/** 観察力は、聞いた数の食い違いに気づく力として使う（合計が残りの兵を超える・馬車が動いた後の古い話） */
export function doubtful(v: FortView, ctx: AiCtx, q: CharId): boolean {
  const said = new Map<number, number>();
  for (const c of v.claims) if (c.by === q && c.to === ctx.self && c.fort >= v.opened) said.set(c.fort, c.n);
  const rest = P.soldiers - v.results.reduce((a, r) => a + r.n[q], 0);
  return [...said.values()].reduce((a, b) => a + b, 0) > rest && ctx.rng.chance(0.3 + skill(ctx.stats.observation) * 0.7);
}
