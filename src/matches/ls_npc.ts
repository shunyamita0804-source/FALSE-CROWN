/**
 * LAST SURVIVOR の CPU（NPC と、自動対戦の主人公）。自分の view と AiCtx だけで判断する（設計書 6 章）。
 *
 * 動く理由は3つ：自分の危なさ（次の減りの後のいちばん低いゲージ）・仲間への信頼度・性格。
 * 理由のないランダムな裏切りは入れない。危ないほど、欲・腹黒さが高いほど、素直・忠誠・道徳が低いほど揺れる。
 */
import { CC, ccAi, type CcState } from './cc';
import { skill, type AiCtx } from './types';
import type { CharId } from '../data/characters';
import conf from '../data/ls.json';
import { bagSum, emptyBag, itemsOf, lsDanger, lsFill, lsNeedEat, lsProjected, LS_OPEN, type Bag, type LsDest, type LsMemberView, type LsMove, type LsReason, type LsRoom, type LsView } from './ls';

const A = conf.approved;
const P = conf.provisional;
const c01 = (v: number) => Math.max(0, Math.min(1, v));

/** 始めの信頼度（設計書 5 章）＋競技中の出来事による増減 */
export function lsTrustOf(v: LsView, ctx: AiCtx, o: CharId): number {
  const rel = ctx.relation(o);
  const fr = ctx.friendship?.(o) ?? 40;
  const re = ctx.respect?.(o) ?? 40;
  let base = o === 'hero' || ctx.self === 'hero' ? fr * 0.5 + re * 0.3 + rel.trust * 0.2 : rel.trust * 0.7 + Math.max(0, rel.like) * 0.3;
  if (ctx.trueAllies?.includes(o)) base = Math.min(P.trust.cap, base + P.trust.trueAlly);
  return Math.max(0, Math.min(100, base + (v.td[o] ?? 0)));
}

const meOf = (v: LsView) => v.members.find((m) => m.id === v.me)!;
const mates = (v: LsView) => v.members.filter((m) => m.alive);
const gaugeKey = (d: LsDest) => (d === 'water' ? 'w' : d === 'food' ? 'f' : d === 'rest' ? 'r' : null);

/** チームの理想の割り振り：足りない順に部屋を選ぶ（休養が 40 を切った人がいれば仮眠室を先に）。仮眠室はいちばん休養の低い人へ */
function idealPlan(v: LsView): Record<string, LsDest> {
  const al = mates(v);
  const out: Record<string, LsDest> = {};
  const n = al.length;
  if (!n) return out;
  const tw = al.reduce((a, m) => a + m.g.w, 0) / n;
  const tf = al.reduce((a, m) => a + m.g.f, 0) / n;
  const minR = [...al].sort((a, b) => a.g.r - b.g.r)[0];
  let pri: [LsRoom, number][] = [['water', tw], ['food', tf + 5], ['rest', minR.g.r + 15]];
  pri.sort((a, b) => a[1] - b[1]);
  if (minR.g.r < 40) pri = [['rest', 0], ...pri.filter((x) => x[0] !== 'rest')];
  const rooms = pri.map((x) => x[0]).slice(0, n);
  const left = [...al];
  if (rooms.includes('rest')) {
    out[minR.id] = 'rest';
    left.splice(left.indexOf(minR), 1);
  }
  const rest = rooms.filter((r) => r !== 'rest');
  for (const [i, m] of left.entries()) out[m.id] = rest[i] ?? 'stay';
  return out;
}

function planMove(v: LsView, ctx: AiCtx): LsMove {
  const me = meOf(v);
  if (me.plan) return { t: 'ready' };
  const P2 = ctx.personality;
  const taken = new Set(mates(v).filter((m) => m.id !== me.id && m.plan).map((m) => m.plan));
  const ideal = idealPlan(v)[me.id] ?? 'stay';
  // 自分が危ない時は、自分のいちばん低いゲージの部屋を取りに行く（主導性が高いほど言い出しやすい）
  const pr = lsProjected(me.g);
  const low = (['w', 'f', 'r'] as const).reduce((a, b) => (pr[a] <= pr[b] ? a : b));
  const mine: LsDest = low === 'w' ? 'water' : low === 'f' ? 'food' : 'rest';
  const selfish = lsDanger(me.g) === 'danger' || (lsDanger(me.g) === 'uneasy' && ctx.rng.chance(c01((P2.greed + P2.initiative) / 250)));
  for (const d of selfish ? [mine, ideal] : [ideal, mine]) if (!taken.has(d) || d === 'stay') return { t: 'plan', dest: d };
  const free = LS_OPEN.find((r) => !taken.has(r));
  return { t: 'plan', dest: free ?? 'stay' };
}

function enterMove(v: LsView, ctx: AiCtx): LsMove {
  const me = meOf(v);
  const P2 = ctx.personality;
  const used = new Set(v.used);
  const plan = me.plan ?? 'stay';
  const free = (d: LsDest) => d === 'stay' || (LS_OPEN as LsDest[]).includes(d) && !used.has(d as LsRoom);
  // 背くか：危ないのに、決まった部屋が自分のいちばん低いゲージを戻さない時。欲・道徳・忠誠で揺れ方が変わる
  const pr = lsProjected(me.g);
  const lowKey = (['w', 'f', 'r'] as const).reduce((a, b) => (pr[a] <= pr[b] ? a : b));
  const want: LsDest = lowKey === 'w' ? 'water' : lowKey === 'f' ? 'food' : 'rest';
  const danger = lsDanger(me.g);
  const tempt = c01((P2.greed + (100 - P2.morality) + (100 - P2.loyalty)) / 300);
  const p = danger === 'danger' && gaugeKey(plan) !== lowKey ? 0.15 + tempt * 0.7 : danger === 'uneasy' && gaugeKey(plan) !== lowKey ? tempt * 0.35 : 0;
  if (want !== plan && free(want) && p > 0 && ctx.rng.chance(p)) return { t: 'enter', room: want };
  if (free(plan)) return { t: 'enter', room: plan };
  // 締め出された：空いている部屋のうち、自分にいちばん要る所へ。無ければ残る
  const opts = LS_OPEN.filter((r) => !used.has(r)).sort((a, b) => me.g[gaugeKey(a)!] - me.g[gaugeKey(b)!]);
  return { t: 'enter', room: opts[0] ?? 'stay' };
}

/** 小部屋の中：前から隠していた物を、危ない時だけこっそり口にする */
/** 小部屋の中：給水所はタンクが止まるまで汲む、食糧庫は調べる所を順に（観察の低い人は途中でやめることがある）、仮眠室は押し入れ→横になる */
function insideMove(v: LsView, ctx: AiCtx): LsMove {
  const me = meOf(v);
  const r = v.inRoom;
  if (r) {
    if (me.room === 'water' && !r.dry) return { t: 'fill' };
    if (me.room === 'food') {
      const left = r.spots.map((x, i) => ({ x, i })).filter((o) => !o.x.done);
      const done = r.spots.length - left.length;
      const quit = done >= 4 && ctx.rng.chance(0.12 * (1 - skill(ctx.stats.observation)));
      if (left.length && !quit) return { t: 'search', spot: left[0].i };
    }
    if (me.room === 'rest') {
      if (r.spots[0] && !r.spots[0].done) return { t: 'search', spot: 0 };
      if (!r.napped) return { t: 'nap' };
    }
  }
  return leaveMove(v);
}

function leaveMove(v: LsView): LsMove {
  const me = meOf(v);
  const bag = v.bag!;
  const got = v.got ?? emptyBag();
  const stash: Bag = { water: Math.max(0, bag.water - got.water - me.known.water), bread: Math.max(0, bag.bread - got.bread - me.known.bread), cook: 0 };
  const eat = lsNeedEat(me.g, stash, me.room, 10);
  return { t: 'leave', eat };
}

function declareMove(v: LsView, ctx: AiCtx): LsMove {
  const me = meOf(v);
  const got = v.got ?? emptyBag();
  const n: Bag = { ...got };
  const items = itemsOf(me.room);
  if (!items.length || !v.ranges) return { t: 'declare', n: emptyBag() };
  const P2 = ctx.personality;
  const others = mates(v).filter((m) => m.id !== me.id);
  // 嘘をつかない相手（真同盟・アレン/ユリアの主人公）がチームにいる時は隠さない
  if (others.some((o) => ctx.trueAllies?.includes(o.id) || ctx.honestTo?.includes(o.id))) return { t: 'declare', n };
  const avgTrust = others.length ? others.reduce((s, o) => s + lsTrustOf(v, ctx, o.id), 0) / others.length : 50;
  const danger = lsDanger(me.g);
  const t = c01(P2.scheming / 100 * 0.45 + P2.greed / 100 * 0.25 + (danger === 'danger' ? 0.35 : danger === 'uneasy' ? 0.12 : -0.05) - P2.honesty / 100 * 0.35 - (avgTrust - 50) / 100 * 0.5 - P2.morality / 100 * 0.15 + (v.box === 'empty' ? 0.08 : 0));
  for (const it of items) {
    const [lo] = v.ranges[it];
    const hideable = Math.max(0, Math.min(2, got[it] - Math.max(lo, me.hand[it])));
    for (let k = 0; k < hideable; k++) if (ctx.rng.chance(t)) n[it]--;
  }
  // 戦略：卓に出した後のリュックの膨らみが、チームの知っている数より1段大きく見えるなら、隠す数を減らす（読める人ほど）
  const bag = v.bag ?? got;
  const after = (): Bag => ({ water: bag.water - n.water, bread: bag.bread - n.bread, cook: bag.cook - n.cook });
  const plan = 0.25 + 0.75 * skill(ctx.stats.strategy);
  for (let guard = 0; guard < 6 && lsFill(after()) > lsFill(me.known) && items.some((it) => n[it] < got[it]) && ctx.rng.chance(plan); guard++) {
    const it = items.find((x) => n[x] < got[x])!;
    n[it]++;
  }
  return { t: 'declare', n };
}

/** 見せてを求めるか：申告が幅の下の端・リュックの膨らみが卓に出した後も大きい・前にばれた・空の箱 */
function askMove(v: LsView, ctx: AiCtx): LsMove {
  const me = meOf(v);
  const P2 = ctx.personality;
  const notice = 0.3 + 0.7 * skill(ctx.stats.observation);
  let best: { id: CharId; sc: number } | null = null;
  for (const o of mates(v)) {
    if (o.id === me.id) continue;
    let sc = 0;
    if (o.decl && v.ranges) for (const it of itemsOf(o.room)) if (o.decl[it] === v.ranges[it][0] && v.ranges[it][1] > v.ranges[it][0]) sc += 0.2;
    // リュックの膨らみ：チームが知っている数より膨らんでいる
    const gap = o.fill - lsFill(o.known);
    if (gap > 0 && ctx.rng.chance(notice)) sc += 0.35 * gap;
    if (v.box === 'empty') sc += 0.12;
    sc += v.events.filter((e) => e.who === o.id && ['stash', 'outOfRange', 'short', 'ateStash', 'refused', 'underHand'].includes(e.kind)).length * 0.25;
    sc += (50 - lsTrustOf(v, ctx, o.id)) / 120;
    if (!best || sc > best.sc) best = { id: o.id, sc };
  }
  if (!best || best.sc <= 0.25) return { t: 'ask', to: null };
  const p = c01(best.sc * (0.25 + P2.suspicion / 100 * 0.6) - P2.warmth / 100 * 0.1);
  return ctx.rng.chance(p) ? { t: 'ask', to: best.id } : { t: 'ask', to: null };
}

function answerMove(v: LsView, ctx: AiCtx): LsMove {
  const me = meOf(v);
  const from = v.asksToMe[0];
  if (!from) return { t: 'pulse' };
  const P2 = ctx.personality;
  const bag = v.bag!;
  const hidden = (['water', 'bread', 'cook'] as const).some((it) => bag[it] > me.known[it]);
  if (ctx.honestTo?.includes(from) || ctx.trueAllies?.includes(from)) return { t: 'answer', from, yes: true };
  if (hidden) return { t: 'answer', from, yes: ctx.rng.chance(c01(P2.honesty / 100 * 0.5)) };
  return { t: 'answer', from, yes: !ctx.rng.chance(c01((P2.pride - 70) / 100)) };
}

function appealMove(v: LsView, ctx: AiCtx): LsMove {
  const me = meOf(v);
  const P2 = ctx.personality;
  const pr = lsProjected(me.g, me.room);
  const al = mates(v);
  const opts: { item: 'water' | 'bread'; need: number }[] = [
    { item: 'water', need: 20 - pr.w },
    { item: 'bread', need: 20 - pr.f },
  ];
  opts.sort((a, b) => b.need - a.need);
  const greedyAsk = P2.greed > 70 && ctx.rng.chance(0.25);
  for (const o of opts) {
    if (o.need <= 0 && !greedyAsk) continue;
    const holders = v.table.filter((x) => x.from !== me.id && x.bag[o.item] > 0);
    if (!holders.length) continue;
    const to = holders.sort((a, b) => b.bag[o.item] - a.bag[o.item] || lsTrustOf(v, ctx, b.from) - lsTrustOf(v, ctx, a.from))[0].from;
    const key = o.item === 'water' ? 'w' : 'f';
    const lowest = al.every((m) => m.id === me.id || m.g[key] >= me.g[key]);
    const debt = v.events.some((e) => e.kind === 'gave' && e.who === me.id && e.to === to);
    const reason: LsReason = lowest ? 'gauge' : debt ? 'debt' : 'team';
    return { t: 'appeal', to, item: o.item, reason };
  }
  return { t: 'appeal', to: null };
}

/** 分配：1つずつ「いちばん要る人」へ。自分への偏りは欲と危なさ、仲間へは信頼度と訴え */
export function lsGiveAlloc(v: LsView, ctx: AiCtx): Record<string, Bag> {
  const me = meOf(v);
  const mine = v.table.find((x) => x.from === me.id)?.bag ?? emptyBag();
  const al = mates(v);
  const P2 = ctx.personality;
  const out: Record<string, Bag> = Object.fromEntries(al.map((m) => [m.id, emptyBag()]));
  // リュックに持っている分も足して考える（自分は実数、仲間はチームが知っている数）
  const bag = v.bag ?? emptyBag();
  const proj: Record<string, { w: number; f: number }> = Object.fromEntries(al.map((m) => {
    const pr = lsProjected(m.g, m.room);
    const has = m.id === me.id ? bag : m.known;
    return [m.id, { w: pr.w + has.water * A.value.water, f: pr.f + has.bread * A.value.bread }];
  }));
  const myDanger = lsDanger(me.g, me.room);
  const appealOf = (o: LsMemberView, item: 'water' | 'bread') => {
    const a = v.events.find((e) => e.kind === 'appeal' && e.stage === v.stage && e.who === o.id && e.to === me.id && e.item === item);
    if (!a) return 0;
    const key = item === 'water' ? 'w' : 'f';
    if (a.reason === 'gauge') return al.every((m) => m.id === o.id || m.g[key] >= o.g[key]) ? 12 : -4;
    if (a.reason === 'debt') return v.events.some((e) => e.kind === 'gave' && e.who === o.id && e.to === me.id) ? 10 : -4;
    return 4;
  };
  for (const it of ['water', 'bread'] as const) {
    const key = it === 'water' ? 'w' : 'f';
    const unit = it === 'water' ? A.value.water : A.value.bread;
    for (let k = 0; k < mine[it]; k++) {
      let best = me.id;
      let bv = -Infinity;
      for (const o of al) {
        let u = 60 - proj[o.id][key];
        if (proj[o.id][key] > 70) u -= 40;
        if (o.id === me.id) u += P2.greed / 100 * 18 + (myDanger === 'danger' ? 25 : myDanger === 'uneasy' ? 8 : 0) - P2.warmth / 100 * 10;
        else u += (lsTrustOf(v, ctx, o.id) - 50) * 0.3 + appealOf(o, it) + (v.pacts.includes(o.id) ? 14 + ctx.personality.loyalty / 100 * 10 : 0);
        u += ctx.rng.gauss(0, ctx.noise * 4);
        if (u > bv) {
          bv = u;
          best = o.id;
        }
      }
      out[best][it]++;
      proj[best][key] += unit;
    }
  }
  return out;
}

function eatMove(v: LsView, ctx: AiCtx): LsMove {
  const me = meOf(v);
  const bag = v.bag!;
  const eat = lsNeedEat(me.g, me.known, me.room, 15);
  // 隠し持ちを人前で口にすると、ばれる。倒れるよりはまし、という時だけ
  const after = lsProjected({ w: me.g.w + eat.water * A.value.water, f: me.g.f + eat.bread * A.value.bread, r: me.g.r }, me.room);
  for (const [it, key, unit] of [['water', 'w', A.value.water], ['bread', 'f', A.value.bread]] as const) {
    let g = after[key];
    while (g <= 0 && eat[it] < bag[it]) {
      eat[it]++;
      g += unit;
    }
  }
  // 欲の強い人は、安全なら食べずに残しておく
  if (lsDanger(me.g, me.room) === 'safe' && ctx.personality.greed > 75) return { t: 'eat', eat: emptyBag() };
  return { t: 'eat', eat };
}

/** 耳打ちを受けるか：相手への信頼度と、自分の危なさ（危ない時ほど味方がほしい） */
export function lsAcceptPact(v: LsView, ctx: AiCtx, from: CharId): boolean {
  if (ctx.trueAllies?.includes(from)) return true;
  const me = meOf(v);
  const tr = lsTrustOf(v, ctx, from);
  const need = lsDanger(me.g) === 'safe' ? 0 : 10;
  return tr + need + ctx.rng.gauss(0, ctx.noise * 6) >= 45 - ctx.personality.warmth / 100 * 10;
}
/** 耳打ちを持ちかける相手（いちばん信頼している仲間。信頼が低ければ持ちかけない） */
export function lsPactTarget(v: LsView, ctx: AiCtx): CharId | null {
  const me = meOf(v);
  const cands = mates(v).filter((m) => m.id !== me.id && !v.pacts.includes(m.id)).map((m) => ({ id: m.id, tr: lsTrustOf(v, ctx, m.id) }));
  cands.sort((a, b) => b.tr - a.tr);
  const c = cands[0];
  if (!c || mates(v).length < 3) return null;
  const want = (lsDanger(me.g) === 'safe' ? 0.15 : 0.4) + ctx.personality.scheming / 100 * 0.2 + ctx.personality.initiative / 100 * 0.15;
  return c.tr >= 50 && ctx.rng.chance(want) ? c.id : null;
}

export function lsAi(v: LsView, ctx: AiCtx): LsMove {
  if (v.phase === 'forming') return formingMove(v, ctx);
  const me = v.me ? v.members.find((m) => m.id === v.me) : null;
  if (!me || !me.alive) return { t: 'pulse' };
  switch (v.phase) {
    case 'meet':
      return planMove(v, ctx);
    case 'rooms':
      return !me.room ? enterMove(v, ctx) : insideMove(v, ctx);
    case 'declare':
      return declareMove(v, ctx);
    case 'talk':
      return askMove(v, ctx);
    case 'answer':
      return answerMove(v, ctx);
    case 'appeal':
      return appealMove(v, ctx);
    case 'give':
      return { t: 'give', alloc: lsGiveAlloc(v, ctx) };
    case 'meal':
      return eatMove(v, ctx);
    case 'next':
      return { t: 'next' };
    default:
      return { t: 'pulse' };
  }
}

/** チーム結成：四択の回廊と同じ（最初の45秒は主人公からの誘いを待つ。返事は関係で決まり、必ず受けるわけではない） */
function formingMove(v: LsView, ctx: AiCtx): LsMove {
  const f = v.formation;
  if (!f) return { t: 'pulse' };
  const state = { ...CC.init(f.players, ctx.rng, {}), groups: f.groups, invites: f.invites, rejected: f.rejected, social: f.social } as CcState;
  const move = ccAi(state, ctx.self, ctx);
  if (ctx.self !== 'hero' && move.t === 'invite' && (f.social < 45000 || (move.to !== 'hero' && f.social < 60000))) return { t: 'pulse' };
  if (move.t === 'pulse') return { t: 'pulse' };
  return { t: 'form', move };
}

export { bagSum };
