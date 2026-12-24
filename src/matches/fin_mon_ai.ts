/**
 * モンスターの盤上戦の NPC の考え方。伏せた相手の駒は、分かっている事と合う中身を毎回でたらめに決めて、その先を何百回も試す。
 * 試す回数は戦略力と難易度で変わる（情報は同じ）。盤は速さのため、数の並びに写して動かす。
 */
import DATA from '../data/fin.json';
import type { Rng } from '../core/rng';
import { diffOf, type Side } from './fin_util';
import type { MonKind, MonSeat, MonStep, MonView, Monster } from './fin_mon';
import { skill, type AiCtx } from './types';

const N = DATA.npc.mon, COLS = 7, ROWS = 5, LIMIT = DATA.provisional.mon.moves * 2;
const NAMES: Monster[] = ['dragon', 'wolf', 'golem', 'ghost', 'harpy', 'goblin', 'slime', 'witch'];
const [DRA, WOL, GOL, GHO, HAR, GOB, SLI, WIT] = [0, 1, 2, 3, 4, 5, 6, 7];
const POW = NAMES.map((m) => DATA.monsters[m].power);
const KIND: MonKind[] = ['move', 'dash', 'leap', 'fly', 'see'];
/** 王冠を持たせる重み。強い 3 体に寄りすぎないように、ほかの駒にも持たせる */
const CROWN_W: Record<Monster, number> = { dragon: 2.4, wolf: 2.6, golem: 2.6, ghost: 1.4, harpy: 0.8, goblin: 1.4, slime: 1.1, witch: 1 };

export function monPickAi(p: Side, rng: Rng, strategy: number): MonSeat[] {
  const picks = rng.shuffle([...NAMES]).slice(0, 5);
  const cells = rng.shuffle(Array.from({ length: 10 }, (_, i) => ({ d: Math.floor(i / ROWS), y: i % ROWS })));
  const seats: MonSeat[] = picks.map((t, i) => ({ t, x: p ? COLS - 1 - cells[i].d : cells[i].d, y: cells[i].y }));
  const w = seats.map((q) => (strategy > 0 ? CROWN_W[q.t] ** (0.4 + skill(strategy)) : 1));
  let r = rng.next() * w.reduce((a, b) => a + b, 0), c = 0;
  while (c < 4 && (r -= w[c]) > 0) c++;
  seats[c].crown = true;
  return seats;
}

/** 0〜4 が左、5〜9 が右の駒 */
interface Sim { t: Int8Array; pos: Int8Array; rev: Uint8Array; noc: Uint8Array; b: Int8Array; cr: [number, number]; last: [number, number]; turn: number; ply: number; win: number }
const copy = (s: Sim): Sim => ({ t: s.t.slice(), pos: s.pos.slice(), rev: s.rev.slice(), noc: s.noc.slice(), b: s.b.slice(), cr: [s.cr[0], s.cr[1]], last: [s.last[0], s.last[1]], turn: s.turn, ply: s.ply, win: s.win });
const DX = [1, -1, 0, 0, 1, 1, -1, -1], DY = [0, 0, 1, -1, 1, -1, 1, -1];
/** 手＝駒 × 350 ＋ マス × 10 ＋ 種類（種類は KIND の番号。1〜3 は動く特技、4 は見る） */
const code = (i: number, c: number, k: number) => i * 350 + c * 10 + k;
const buf = new Int32Array(120);
function gen(s: Sim): number {
  let n = 0;
  const me = s.turn, base = me * 5;
  for (let i = base; i < base + 5; i++) {
    const p = s.pos[i];
    if (p < 0) continue;
    const ty = s.t[i];
    if (ty === DRA && s.last[me] === i) continue;
    const px = (p / ROWS) | 0, py = p % ROWS;
    for (let d = 0; d < 4; d++) {
      const x = px + DX[d], y = py + DY[d];
      if (x < 0 || y < 0 || x >= COLS || y >= ROWS) continue;
      const c = x * ROWS + y, v = s.b[c];
      if (v < 0 || (v >= 5 ? 1 : 0) !== me) buf[n++] = code(i, c, 0);
      if (ty !== GOB && ty !== GHO) continue;
      const x2 = x + DX[d], y2 = y + DY[d];
      if (x2 < 0 || y2 < 0 || x2 >= COLS || y2 >= ROWS) continue;
      const c2 = x2 * ROWS + y2, u = s.b[c2];
      if (u >= 0 && (u >= 5 ? 1 : 0) === me) continue;
      if (ty === GOB && v < 0) buf[n++] = code(i, c2, 1);
      if (ty === GHO && v >= 0) buf[n++] = code(i, c2, 2);
    }
    if (ty === HAR || ty === WIT) for (let d = ty === HAR ? 4 : 0; d < 8; d++) {
      const x = px + DX[d], y = py + DY[d];
      if (x < 0 || y < 0 || x >= COLS || y >= ROWS) continue;
      const c = x * ROWS + y, v = s.b[c], foe = v >= 0 && (v >= 5 ? 1 : 0) !== me;
      if (ty === HAR) { if (v < 0 || foe) buf[n++] = code(i, c, 3); } else if (foe && (!s.rev[v] || (!s.noc[v] && s.cr[1 - me] !== v))) buf[n++] = code(i, c, 4);
    }
  }
  return n;
}
function known(s: Sim, i: number): void {
  const side = i >= 5 ? 1 : 0;
  if (s.cr[side] !== i) { s.noc[i] = 1; return; }
  for (let k = side * 5; k < side * 5 + 5; k++) if (k !== i) s.noc[k] = 1;
}
function kill(s: Sim, i: number): void { s.b[s.pos[i]] = -1; s.pos[i] = -1; s.rev[i] = 1; }
function step(s: Sim, m: number): void {
  const me = s.turn, op = 1 - me;
  s.ply++; s.turn = op;
  if (m < 0) s.last[me] = -1;
  else {
    const i = (m / 350) | 0, c = ((m % 350) / 10) | 0, k = m % 10;
    s.last[me] = i;
    if (k) { s.rev[i] = 1; known(s, i); }
    const j = s.b[c];
    if (k === 4) { s.rev[j] = 1; known(s, j); } else {
      let stay = true;
      if (j >= 0) {
        s.rev[i] = s.rev[j] = 1;
        const a = POW[s.t[i]] + (s.t[i] === WOL ? 1 : 0), b = POW[s.t[j]] + (s.t[j] === GOL ? 1 : 0), melt = s.t[i] === SLI || s.t[j] === SLI;
        const di = melt || a <= b, dj = melt || b <= a, ci = di && s.cr[me] === i, cj = dj && s.cr[op] === j;
        if (dj) kill(s, j);
        if (di) kill(s, i);
        if (ci || cj) { s.win = ci && cj ? 2 : ci ? op : me; return; }
        stay = !di;
      }
      if (stay) {
        s.b[s.pos[i]] = -1; s.pos[i] = c; s.b[c] = i;
        if (((c / ROWS) | 0) === (me ? 0 : COLS - 1)) { if (s.cr[me] === i) { s.win = me; return; } s.noc[i] = 1; }
      }
    }
  }
  if (s.ply < LIMIT) return;
  const a = (s.pos[s.cr[0]] / ROWS) | 0, b = COLS - 1 - ((s.pos[s.cr[1]] / ROWS) | 0);
  let n = 0;
  for (let i = 0; i < 10; i++) if (s.pos[i] >= 0) n += i < 5 ? 1 : -1;
  s.win = a !== b ? (a > b ? 0 : 1) : n ? (n > 0 ? 0 : 1) : 2;
}
/**
 * 伏せた相手の駒の中身を、分かっている事と合うように決める。王冠は、前へ出てきた駒ほど疑う（eye＝疑いの強さ。端へ走る王冠を見逃さない）。
 * 疑いは公開の位置だけから作るので、王冠の無い駒を前へ出して釣ることもできる
 */
function guess(s: Sim, me: number, r: () => number, eye: number): void {
  const o = (1 - me) * 5, pool: number[] = [], c: number[] = [];
  for (let ty = 0; ty < 8; ty++) { let used = false; for (let i = o; i < o + 5; i++) if (s.rev[i] && s.t[i] === ty) used = true; if (!used) pool.push(ty); }
  for (let i = o; i < o + 5; i++) {
    if (!s.rev[i]) { const k = (r() * pool.length) | 0; s.t[i] = pool[k]; pool[k] = pool[pool.length - 1]; pool.pop(); }
    if (s.pos[i] >= 0 && !s.noc[i]) c.push(i);
  }
  if (!c.length) return;
  const w = c.map((i) => { const x = (s.pos[i] / ROWS) | 0; return 1 + eye * Math.max(0, (me ? x : COLS - 1 - x) - 1) ** 2; });
  let z = r() * w.reduce((a, b) => a + b, 0), q = 0;
  while (q < c.length - 1 && (z -= w[q]) > 0) q++;
  s.cr[1 - me] = c[q];
}
const w = new Float64Array(120);
function playout(s: Sim, r: () => number): number {
  for (let g = 0; g < 60 && s.win < 0; g++) {
    const n = gen(s);
    if (!n) { step(s, -1); continue; }
    const me = s.turn, home = me ? 0 : COLS - 1;
    let sum = 0, pick = -1;
    for (let q = 0; q < n; q++) {
      const m = buf[q], i = (m / 350) | 0, c = ((m % 350) / 10) | 0, k = m % 10, x = (c / ROWS) | 0, j = s.b[c];
      if (k !== 4 && s.cr[me] === i && x === home && j < 0) { pick = m; break; }
      const fw = me ? ((s.pos[i] / ROWS) | 0) - x : x - ((s.pos[i] / ROWS) | 0);
      let v = k === 4 ? 3 : 2 + (fw > 0 ? 3 : 0);
      if (k !== 4 && j >= 0) {
        v = 6;
        if (s.rev[j]) { const a = POW[s.t[i]] + (s.t[i] === WOL ? 1 : 0), b = POW[s.t[j]] + (s.t[j] === GOL ? 1 : 0); if (a > b && s.t[j] !== SLI) v = 25; else if (a < b) v = 0; }
        const jx = (s.pos[j] / ROWS) | 0;
        if (me ? jx >= COLS - 2 : jx <= 1) v *= 3;
      }
      w[q] = v; sum += v;
    }
    if (pick < 0) { if (!sum) pick = buf[(r() * n) | 0]; else { let z = r() * sum, q = 0; while (q < n - 1 && z >= w[q]) z -= w[q++]; pick = buf[q]; } }
    step(s, pick);
  }
  return s.win === 0 ? 1 : s.win === 1 ? 0 : 0.5;
}
/** 駒 i が、正体の分かっている駒 j に挑んだ時：[i が倒れるか, j が倒れるか] */
function clash(s: Sim, i: number, j: number): [boolean, boolean] {
  const a = POW[s.t[i]] + (s.t[i] === WOL ? 1 : 0), b = POW[s.t[j]] + (s.t[j] === GOL ? 1 : 0), melt = s.t[i] === SLI || s.t[j] === SLI;
  return [melt || a <= b, melt || b <= a];
}
/** 見えている事だけで、その手番の側が次の 1 手で勝てる手。seen は正体の分かっている駒、foeCr は相手の王冠（分からなければ -1） */
function winNow(s: Sim, seen: (i: number) => boolean, ownCr: number, foeCr: number): number {
  const n = gen(s), home = s.turn ? 0 : COLS - 1;
  for (let q = 0; q < n; q++) {
    const m = buf[q], i = (m / 350) | 0, c = ((m % 350) / 10) | 0, j = s.b[c];
    if (m % 10 === 4 || (!seen(i) && (j >= 0 || m % 10))) continue;
    let di = false, dj = false;
    if (j >= 0) { if (!seen(j)) continue; [di, dj] = clash(s, i, j); }
    if (dj && j === foeCr && !(di && i === ownCr)) return m;
    if (!di && i === ownCr && ((c / ROWS) | 0) === home) return m;
  }
  return -1;
}
/**
 * 見えている事だけで分かる、明らかに損な手を外す（どの難易度でも同じ。差は先の読みで付ける）：
 * 負けると分かっている戦い・王冠を相討ちに出す手・次の手で王冠を取られる手・王冠が端へ着くのを見過ごす手。全部がそうなら外さない
 */
function sound(s0: Sim, n: number, foeCr: number): Set<number> | null {
  const me = s0.turn, all = [...buf.slice(0, n)], mine = (i: number) => (i >= 5 ? 1 : 0) === me, ok: number[] = [];
  for (const m of all) {
    const i = (m / 350) | 0, j = s0.b[((m % 350) / 10) | 0], see = m % 10 === 4;
    if (!see && j >= 0) {
      if (!s0.rev[j]) { ok.push(m); continue; }
      const [di, dj] = clash(s0, i, j);
      if (di && (!dj || i === s0.cr[me])) continue;
    }
    const s = copy(s0);
    s.cr[1 - me] = foeCr;
    step(s, m);
    if (s.win < 0 && winNow(s, (k) => mine(k) || !!s.rev[k], foeCr, s.cr[me]) >= 0) continue;
    ok.push(m);
  }
  return ok.length && ok.length < n ? new Set(ok) : null;
}
interface Node { m: number; par: number; vis: number; av: number; who: number; w: number; ch: number[] }
export function monThink(v: MonView, ctx: AiCtx): MonStep | null {
  const me = v.me!, d = diffOf(ctx), r = () => ctx.rng.next();
  const s0: Sim = { t: new Int8Array(10), pos: new Int8Array(10).fill(-1), rev: new Uint8Array(10), noc: new Uint8Array(10), b: new Int8Array(COLS * ROWS).fill(-1), cr: [0, 5], last: [v.last[0], v.last[1] < 0 ? -1 : v.last[1] + 5], turn: v.turn, ply: v.ply, win: -1 };
  v.pieces.forEach((ps, side) => ps.forEach((q, k) => {
    const i = side * 5 + k;
    if (q.t) s0.t[i] = NAMES.indexOf(q.t);
    // 倒れた駒の正体は必ず見えている
    s0.rev[i] = q.rev ? 1 : 0; s0.noc[i] = q.noc ? 1 : 0;
    if (q.alive) { s0.pos[i] = q.x * ROWS + q.y; s0.b[s0.pos[i]] = i; }
    if (q.crown) s0.cr[side] = i;
  }));
  const n0 = gen(s0);
  if (!n0) return null;
  const out = (m: number): MonStep => ({ i: ((m / 350) | 0) % 5, x: ((((m % 350) / 10) | 0) / ROWS) | 0, y: (((m % 350) / 10) | 0) % ROWS, k: KIND[m % 10] });
  if (n0 === 1) return out(buf[0]);
  // 伏せた駒は、中身を決めるまでは 1 マスだけ動く駒として扱う
  for (let i = 0; i < 10; i++) if (i >= 5 !== (me === 1) && !s0.rev[i]) s0.t[i] = SLI;
  const o = (1 - me) * 5, maybe = [0, 1, 2, 3, 4].map((k) => o + k).filter((i) => s0.pos[i] >= 0 && !s0.noc[i]);
  const foeCr = v.pieces[1 - me].findIndex((q) => q.crown) >= 0 ? s0.cr[1 - me] : maybe.length === 1 ? maybe[0] : -1;
  const hit = winNow(s0, (i) => (i >= 5) === (me === 1) || !!s0.rev[i], s0.cr[me], foeCr);
  if (hit >= 0) return out(hit);
  const fine = sound(s0, gen(s0), foeCr);
  if (fine?.size === 1) return out([...fine][0]);
  const eye = N.eye[d];
  const iters = v.live ? Math.round((N.iters + skill(ctx.stats.strategy) * N.itersSkill) * N.itersBy[d]) : N.fastIters;
  const tree: Node[] = [{ m: -1, par: -1, vis: 0, av: 0, who: 1 - me, w: 0, ch: [] }], t0 = performance.now();
  for (let k = 0; k < iters; k++) {
    if (v.live && (k & 15) === 15 && performance.now() - t0 > N.msCap) break;
    const s = copy(s0);
    guess(s, me, r, eye);
    let c = 0;
    while (s.win < 0) {
      const n = gen(s);
      if (!n) { step(s, -1); continue; }
      let best = -1, bv = -1, fresh = -1, nu = 0;
      for (let q = 0; q < n; q++) {
        if (!c && fine && !fine.has(buf[q])) continue;
        const f = tree[c].ch.find((x) => tree[x].m === buf[q]);
        if (f === undefined) { if (r() * ++nu < 1) fresh = buf[q]; } else { const z = tree[f]; z.av++; const u = z.w / z.vis + 0.7 * Math.sqrt(Math.log(z.av) / z.vis); if (u > bv) { bv = u; best = f; } }
      }
      if (fresh >= 0) { tree.push({ m: fresh, par: c, vis: 0, av: 1, who: s.turn, w: 0, ch: [] }); tree[c].ch.push(tree.length - 1); c = tree.length - 1; step(s, fresh); break; }
      step(s, tree[best].m); c = best;
    }
    const z = playout(s, r);
    for (let q = c; q >= 0; q = tree[q].par) { tree[q].vis++; tree[q].w += tree[q].who === 0 ? z : 1 - z; }
  }
  let b = tree[0].ch[0];
  for (const q of tree[0].ch) if (tree[q].vis > tree[b].vis) b = q;
  return out(tree[b].m);
}
