/**
 * ラスト・サバイバルの CPU（NPC と、自動対戦の主人公）。自分の view と AiCtx だけで判断する（設計書 6 章）。
 *
 * 動く理由は3つ：自分の危なさ（次の減りの後のいちばん低いゲージ）・仲間への信頼度・性格。
 * 理由のないランダムな裏切りは入れない。危ないほど、欲・腹黒さが高いほど、素直・忠誠・道徳が低いほど揺れる。
 *
 * 12-14 極寒：体温 t・備品室・寝室（布団を選ぶ・一緒に寝る頼みと返事）・上着を着る・カイロ。
 * チームのヒビ（2対1）：味方してくれた相手（分けてくれた・抗議で味方した・一緒に寝た・譲ってくれた）を2回数えたら耳打ちの相手に選びやすい。
 * 2人が組んでいて自分が外れている人（outsider）は、隠す・背く・寝室でこっそり口にするへ少し傾く。抜け道（物を回す・布団に誘う・見せて潔白）で戻る。
 */
import { CC, ccAi, ccValid, type CcState } from './cc';
import { skill, type AiCtx } from './types';
import { Rng } from '../core/rng';
import type { CharId } from '../data/characters';
import conf from '../data/ls.json';
import { LS_LEVEL } from '../data/difficulty';
import { bagAll, bagSum, emptyBag, fixBag, itemsOf, LS_CARRY, LS_ITEMS, LS_OPEN, LS_SHARE, LS_STAGES, LS_TODAY, LS_USE, lsCookRecord, lsDanger, lsDecay, lsEvCost, lsEvOk, LS_EV_PICKS, lsDeclItems, lsOldCook, lsFill, lsItemGain, lsNeedEat, lsOwnMax, lsProjected, lsSeenFresh, lsSeenShort, lsSleepGain, lsUntold, type Bag, type Gauge, type LsDest, type LsMemberView, type LsMove, type LsReason, type LsRoom, type LsShare, type LsTalkKind, type LsView, type LsCall, type LsItem, type LsAskKind, type LsCell, type LsThing, lsPack, lsSize, lsSpots, type LsTell } from './ls';

const A = conf.approved;
const P = conf.provisional;
const c01 = (v: number) => Math.max(0, Math.min(1, v));
/** 物を探す部屋（変電室は物が無い） */
const GATHER: LsRoom[] = ['water', 'food', 'supply'];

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
const gaugeKey = (d: LsDest): keyof Gauge | null => (d === 'water' ? 'w' : d === 'food' ? 'f' : d === 'supply' ? 't' : null);
const destOf = (k: keyof Gauge): LsDest => (k === 'w' ? 'water' : k === 'f' ? 'food' : 'supply');
const projOf = (v: LsView, m: LsMemberView) => lsProjected(m.g, m.room, v.stage, m.wear);
const dangerOf = (v: LsView, m: LsMemberView) => lsDanger(m.g, m.room, v.stage, m.wear);
const lowKey = (g: Gauge): keyof Gauge => (['w', 'f', 't'] as const).reduce((a, b) => (g[a] <= g[b] ? a : b));
/** リュックにあってチームが知らない物（隠し持ち） */
const stashOf = (v: LsView, me: LsMemberView): Bag => {
  const bag = fixBag(v.bag);
  const out = emptyBag();
  for (const it of LS_CARRY) out[it] = Math.max(0, bag[it] - (me.known[it] ?? 0));
  return out;
};
/**
 * バッグを見せたくない分：隠し持ちのうち、報告の前なら今回の収穫を除く。
 * 報告の前は収穫がまだ誰にも知られていないので、除かないと「取ってきたばかりの人」がみんな隠している扱いになり、見せ合いを断っていた（2026-12-25）
 */
const shyOf = (v: LsView, me: LsMemberView): number => {
  const st = stashOf(v, me);
  const got = fixBag(v.got);
  return LS_CARRY.reduce((n, it) => n + Math.max(0, st[it] - (me.decl ? 0 : got[it])), 0);
};

/**
 * 味方してくれた回数（このステージと前のステージ）：分けてくれた・抗議で味方した・一緒に寝た・譲ってくれた・守られた耳打ち。
 * 2回を超えると、その人を「組む相手」として見る（2対1の元）。
 */
export function lsBackedBy(v: LsView, me: CharId, o: CharId): number {
  let n = 0;
  for (const e of v.events) {
    if (e.stage < v.stage - 1) continue;
    if (e.who === o && e.to === me && ['gave', 'yielded', 'pactKept', 'bedShare', 'sided'].includes(e.kind)) n++;
    if (e.kind === 'bedShare' && e.to === o && e.who === me) n++;
  }
  return n;
}
/** 外されているか：ほかの2人が組んでいて（耳打ち・一緒に寝た・抗議で味方）、自分は2人をあまり信じていない */
export function lsOutsider(v: LsView, ctx: AiCtx): boolean {
  const me = meOf(v);
  const o = mates(v).filter((m) => m.id !== me.id);
  if (o.length !== 2) return false;
  const [a, b] = [o[0].id, o[1].id];
  const tied = v.events.some((e) => e.stage >= v.stage - 1 && ((e.who === a && e.to === b) || (e.who === b && e.to === a)) && ['whisper', 'bedShare', 'sided', 'gave'].includes(e.kind))
    || v.events.some((e) => e.stage >= v.stage - 1 && e.kind === 'leftOut' && e.who === me.id);
  return tied && (lsTrustOf(v, ctx, a) + lsTrustOf(v, ctx, b)) / 2 < 48;
}

/** この人がこのステージに一度だけ決める事。手番のたびに引き直すと、同じステージの中で言う事と動きが食い違う（試合ごとに違う目になるよう、顔ぶれも混ぜる） */
const oncePerStage = (v: LsView, ctx: AiCtx, what: string, p: number): boolean => Rng.from(`ls:${what}|${ctx.self}|${v.stage}|${v.players.join(',')}|${v.others.map((o) => o.ids.join(',')).join('/')}`).chance(p);

/**
 * 外された人の抜け道（12-14）：組んでいる2人のうち、自分をまだ信じている方（揺さぶれる方）。
 * この人に物を回す・耳打ちする・布団に誘うと、組が割れて組み替わる。外されていなければ null。
 */
export function lsWedge(v: LsView, ctx: AiCtx): CharId | null {
  if (!lsOutsider(v, ctx)) return null;
  const me = meOf(v);
  const o = mates(v).filter((m) => m.id !== me.id);
  // 相手から自分への気持ちは見えないので、自分の信頼と、前に味方してくれたかで選ぶ
  o.sort((a, b) => lsTrustOf(v, ctx, b.id) + lsBackedBy(v, me.id, b.id) * 6 - (lsTrustOf(v, ctx, a.id) + lsBackedBy(v, me.id, a.id) * 6));
  // 抜け道を探すのは、主導性・腹黒さ（戦略）がある人。おとなしい人はそのまま外れている。
  // ステージに一度だけ決める（引き直していた時と、手を組む回数・生き残りの数が同じくらいになる割合に合わせた）
  return oncePerStage(v, ctx, 'wedge', c01(0.12 + ctx.personality.initiative / 100 * 0.3 + ctx.personality.scheming / 100 * 0.18)) ? o[0].id : null;
}

/** チームの理想の割り振り：足りない順に部屋を選び、その部屋のゲージがいちばん低い人へ */
function idealPlan(v: LsView): Record<string, LsDest> {
  const al = mates(v);
  const out: Record<string, LsDest> = {};
  const n = al.length;
  if (!n) return out;
  const pr = Object.fromEntries(al.map((m) => [m.id, projOf(v, m)]));
  const avg = (k: keyof Gauge) => al.reduce((a, m) => a + pr[m.id][k], 0) / n;
  const minT = Math.min(...al.map((m) => pr[m.id].t));
  // 段階③：ロックされている部屋は外す
  const pri: [LsRoom, number][] = ([['water', avg('w')], ['food', avg('f') + 5], ['supply', Math.min(avg('t'), minT + 10)]] as [LsRoom, number][]).filter(([r]) => !(v.locks ?? []).includes(r as never));
  pri.sort((a, b) => a[1] - b[1]);
  const left = [...al];
  for (const [room] of pri.slice(0, n)) {
    const k = gaugeKey(room)!;
    left.sort((a, b) => pr[a.id][k] - pr[b.id][k]);
    const m = left.shift();
    if (m) out[m.id] = room;
  }
  for (const m of left) out[m.id] = 'stay';
  return out;
}

function planMove(v: LsView, ctx: AiCtx): LsMove {
  const me = meOf(v);
  if (me.plan) return { t: 'ready' };
  const P2 = ctx.personality;
  const taken = new Set<LsDest | null>(mates(v).filter((m) => m.id !== me.id && m.plan).map((m) => m.plan));
  for (const r of v.locks ?? []) taken.add(r as LsDest);
  const ideal = idealPlan(v)[me.id] ?? 'stay';
  // 自分が危ない時は、自分のいちばん低いゲージの部屋を取りに行く（主導性が高いほど言い出しやすい）
  const pr = projOf(v, me);
  const lk = lowKey(pr);
  const mine: LsDest = destOf(lk);
  const d = dangerOf(v, me);
  const selfish = d === 'danger' || (d === 'uneasy' && ctx.rng.chance(c01((P2.greed + P2.initiative) / 250)));
  // 変電室（段階②）：自分も仲間も危なくない時だけ。策士・主導性の高い人ほど行きたがる（他チームの様子・通信・温度）。物を探す部屋を1つ空けるので多くはしない
  const allSafe = mates(v).every((m) => dangerOf(v, m) === 'safe');
  // マスターキー（12-15）：ロックの部屋があれば、会議では「残る」にして、誰もいない間に開けて入る（欲・腹黒さが高いほど）
  if (!selfish && keyRoom(v) && ctx.rng.chance(c01(0.35 + (P2.greed + P2.scheming) / 300 - P2.morality / 500))) return { t: 'plan', dest: 'stay' };
  if (!selfish && d === 'safe' && allSafe && !taken.has('info') && ctx.rng.chance(c01(0.04 + (P2.scheming + P2.initiative) / 900))) return { t: 'plan', dest: 'info' };
  for (const x of selfish ? [mine, ideal] : [ideal, mine]) if (!taken.has(x) || x === 'stay') return { t: 'plan', dest: x };
  // 体温が尽きそうで備品室が埋まっている時は、残る（体温の減りが半分）
  if (lk === 't' && taken.has('supply') && pr.t < 0) return { t: 'plan', dest: 'stay' };
  const free = GATHER.find((r) => !taken.has(r));
  return { t: 'plan', dest: free ?? 'stay' };
}

function enterMove(v: LsView, ctx: AiCtx): LsMove {
  const me = meOf(v);
  const P2 = ctx.personality;
  const used = new Set(v.used);
  const plan = me.plan ?? 'stay';
  // 12-16 本人：会議で仲間の行き先に決まった部屋には入れない（先回りの締め出しはしない）
  const reserved = (d: LsDest) => v.members.some((m) => m.id !== v.me && m.alive && m.plan === d && !(m.room && m.room !== d));
  const free = (d: LsDest) => d === 'stay' || ((LS_OPEN as LsDest[]).includes(d) && !used.has(d as LsRoom) && !(v.locks ?? []).includes(d as never) && !reserved(d));
  // 背くか：危ないのに、決まった部屋が自分のいちばん低いゲージを戻さない時。欲・道徳・忠誠で揺れ方が変わる。外されている人はもう少し
  const pr = projOf(v, me);
  const lk = lowKey(pr);
  const want: LsDest = destOf(lk);
  const danger = dangerOf(v, me);
  const out = lsOutsider(v, ctx) ? 0.15 : 0;
  const tempt = c01((P2.greed + (100 - P2.morality) + (100 - P2.loyalty)) / 300 + out);
  const p = danger === 'danger' && gaugeKey(plan) !== lk ? 0.15 + tempt * 0.7 : danger === 'uneasy' && gaugeKey(plan) !== lk ? tempt * 0.35 : out * 0.5;
  if (want !== plan && free(want) && p > 0 && ctx.rng.chance(p)) return { t: 'enter', room: want };
  // 物を貯めこみたい人：会議では残るでも、空いている物資の部屋へ先に入る（隠し持ちのため。締め出された人には分かる）
  {
    const hoard = c01(((P2.greed + P2.scheming - P2.loyalty - P2.morality) / 400 - 0.02 + out * 0.3) * (danger === 'safe' ? 1 : 1.5) * (plan === 'stay' ? 1 : 0.5));
    const grab = (['food', 'water', 'supply'] as LsRoom[]).find((r) => r !== plan && free(r));
    if (grab && hoard > 0 && ctx.rng.chance(hoard)) return { t: 'enter', room: grab };
  }
  if (free(plan)) return { t: 'enter', room: plan };
  // 締め出された：空いている部屋のうち、自分にいちばん要る所へ。無ければ残る
  const opts = GATHER.filter((r) => free(r)).sort((a, b) => pr[gaugeKey(a)!] - pr[gaugeKey(b)!]);
  return { t: 'enter', room: opts[0] ?? 'stay' };
}

/** 上着：持っていて着ていない（薄手しか着ていない時の厚手も）なら着る */
function wearMove(v: LsView, me: LsMemberView): LsMove | null {
  const bag = fixBag(v.bag);
  if (bag.coat2 > 0 && me.wear < 2) return { t: 'wear', coat: 'coat2' };
  if (bag.coat1 > 0 && me.wear === 0) return { t: 'wear', coat: 'coat1' };
  return null;
}

/** 小部屋の中：給水所はタンクが止まるまで汲む、食糧庫・備品室は調べる所を順に（観察の低い人は途中でやめることがある） */
/** 部屋の出来事（12-30）：体温が足りる時だけ体温を使う。自分の分になる物か、みんなの分になる物かは人柄で */
function roomEvMove(v: LsView, ctx: AiCtx): LsMove {
  const me = meOf(v);
  const e = v.inRoom!.ev!;
  const P2 = ctx.personality;
  const g = me.g;
  const warm = (n: number) => g.t - lsEvCost(e.k, n) > 30;
  const self = (low: number) => c01(0.4 + (P2.greed - P2.warmth) / 160 + (low < 30 ? 0.3 : low > 60 ? -0.2 : 0));
  const ok = (n: number) => lsEvOk({ g, bag: fixBag(v.bag) }, e.k, n);
  let n = 1;
  switch (e.k) {
    case 'tap': n = ok(0) && g.w < g.t ? 0 : warm(1) && ok(1) ? 1 : 2; break;
    case 'poly': n = 0; break;
    case 'pipe': n = g.t < g.w ? 0 : 1; break; // 低い方を戻す
    case 'shelf': n = ctx.rng.chance(self(g.f)) ? 0 : 1; break; // 乾パンは隠せる・食材は鍋でみんなの分
    case 'soup': n = ctx.rng.chance(self(g.f)) ? 0 : 1; break;
    case 'stove': n = ctx.rng.chance(self(g.t)) ? 0 : 1; break;
    case 'coil': n = g.t < 50 ? 0 : 1; break;
    default: n = warm(0) && ctx.rng.chance(0.85) ? 0 : 1;
  }
  return { t: 'roomEv', pick: ok(n) ? n : LS_EV_PICKS[e.k] - 1 };
}
function insideMove(v: LsView, ctx: AiCtx): LsMove {
  const me = meOf(v);
  const r = v.inRoom;
  if (r && me.room === 'info') return r.ev && r.ev.pick === undefined ? roomEvMove(v, ctx) : infoMove(v, ctx);
  if (r) {
    if (r.ev && r.ev.pick === undefined) return roomEvMove(v, ctx);
    if (me.room === 'water' && !r.dry) {
      // 段階③：漏れているタンクから先に汲む（観察の高い人ほど気づく）
      const lk = r.leak !== undefined && !r.leaked && r.tdry && !r.tdry[r.leak] && ctx.rng.chance(0.4 + skill(ctx.stats.observation) * 0.6) ? r.leak : -1;
      const k = lk >= 0 ? lk : r.tdry ? r.tdry.findIndex((x) => !x) : -1;
      return k >= 0 ? { t: 'fill', tank: k } : { t: 'fill' };
    }
    if (me.room === 'food' || me.room === 'supply') {
      // 備品室で見つけた上着：着ていない・寒い・欲の強い人は、その場で着てしまう（卓には出さないが、着ているのは見える）
      const bag = fixBag(v.bag);
      const got = fixBag(v.got);
      if (me.room === 'supply' && (got.coat1 || got.coat2) && (bag.coat1 || bag.coat2)) {
        const cold = dangerOf(v, me) !== 'safe' || me.g.t < 60;
        const keep = me.wear === 0 && ctx.rng.chance(c01((cold ? 0.45 : 0.15) + ctx.personality.greed / 100 * 0.3 - ctx.personality.warmth / 100 * 0.2));
        const w = keep ? wearMove(v, me) : null;
        if (w) return w;
      }
      // 探知ゴーグル（隠しアイテム。12-15）：部屋に入ってすぐ見て、光った所から調べる
      if ((v.hid?.goggles ?? 0) > 0 && !r.lit && r.spots.every((x) => !x.done)) return { t: 'light' };
      const left = r.spots.map((x, i) => ({ x, i })).filter((o) => !o.x.done).sort((a, b) => Number(!!r.lit?.[b.i]) - Number(!!r.lit?.[a.i]));
      const done = r.spots.length - left.length;
      // 照らした後は、光っていない所は調べない（空と分かっている）
      if (r.lit && left.length && !r.lit[left[0].i]) return leaveMove(v, ctx);
      const quit = done >= 6 && ctx.rng.chance(0.12 * (1 - skill(ctx.stats.observation)));
      if (left.length && !quit) return { t: 'search', spot: left[0].i };
    }
  }
  return leaveMove(v, ctx);
}

/**
 * 変電室（段階②）：①温度を下げるか（いちばん元気な他チームの寝室が多い。外されている・他チームに同盟がいる策士は自チームも）
 * ②通信（足りない物を交換・もらう、同盟、他チームのいちばん元気な人を「助けないで／落として」と頼む）→ ③出る。
 * 返事待ちの通信があれば出る（返事は出た後でも届く）。
 */
function infoMove(v: LsView, ctx: AiCtx): LsMove {
  const me = meOf(v);
  const r = v.inRoom!;
  const P2 = ctx.personality;
  const snap = (r.snap ?? []).filter((x) => x.alive);
  // 返事待ちの通信があれば、次の通信はせずに出る（返事は出た後でも届く）
  const waiting = v.calls.some((c) => c.from === me.id && c.stage === v.stage && !c.res);
  const teams = [...new Set(snap.map((x) => x.team))];
  const power = (ti: number) => { const xs = snap.filter((x) => x.team === ti); return xs.length ? xs.reduce((n, x) => n + Math.min(x.g.w, x.g.f, x.g.t), 0) / xs.length + xs.length * 15 : -1; };
  const broken = r.broken ?? [];
  // 予備ヒューズ（隠しアイテム）：停電か端末の故障があれば、まず直す
  if ((v.hid?.fuse ?? 0) > 0 && (v.dark || broken.length)) return { t: 'use', item: 'fuse' };
  if (!v.ic.chill && broken.includes('chill')) return { t: 'chill', team: -1 };
  if (!v.ic.chill) {
    const want = c01(0.35 + P2.scheming / 200 - P2.morality / 400);
    if (teams.length && ctx.rng.chance(want)) {
      // 外されていて、他チームに同盟がいる策士：自分のチームの共用部屋（内通）
      const inside = lsOutsider(v, ctx) && v.allies.length > 0 && P2.scheming >= 60 && ctx.rng.chance(0.35);
      if (inside) return { t: 'chill', team: v.team, where: 'common' };
      const target = [...teams].sort((a, b) => power(b) - power(a))[0];
      // 12-15：停電（次のステージの探索が暗くなる）も選ぶ
      const x = ctx.rng.next();
      return { t: 'chill', team: target, where: x < 0.55 ? 'bed' : x < 0.8 || v.stage >= 7 ? 'common' : 'dark' };
    }
    return { t: 'chill', team: -1 };
  }
  const made = v.ic.calls ?? 0;
  // 段階③：故障工作（次のステージの自分のチームの端末を壊す）。外されている策士が、仲間に情報を渡さないため。物のやり取りをしたステージはできない
  const traded = v.calls.some((c) => c.stage === v.stage && c.res === 'yes' && (c.kind === 'gift' || c.kind === 'beg' || c.kind === 'swap'));
  if (!waiting && !traded && v.stage < LS_STAGES && !broken.includes('chill') && lsOutsider(v, ctx) && P2.scheming >= 55 && ctx.rng.chance(c01(0.12 + (P2.scheming - 55) / 200 - P2.morality / 600))) {
    return { t: 'sabo', fn: ctx.rng.chance(0.5) ? 'supply' : 'comms' };
  }
  if (!waiting && made < 2 && snap.length && !broken.includes('comms') && ctx.rng.chance(made === 0 ? 0.9 : 0.4)) {
    const c = callPlan(v, ctx, snap.map((x) => x.id));
    if (c) return c;
  }
  return leaveMove(v, ctx);
}
/** 通信の中身を決める（相手は他チームの生きている人） */
function callPlan(v: LsView, ctx: AiCtx, others: CharId[]): LsMove | null {
  const me = meOf(v);
  const P2 = ctx.personality;
  const bag = fixBag(v.bag);
  const pr = projOf(v, me);
  const lk = lowKey(pr);
  const needIt: LsItem | null = lk === 'w' ? 'water' : lk === 'f' ? 'bread' : lk === 't' ? 'kairo' : null;
  const byTrust = [...others].map((o) => ({ o, tr: lsTrustOf(v, ctx, o) })).sort((a, b) => b.tr - a.tr);
  const best = byTrust[0];
  if (!best) return null;
  const spare = (['water', 'bread', 'can', 'kairo'] as LsItem[]).filter((it) => it !== needIt && bag[it] >= 2).sort((a, b) => bag[b] - bag[a])[0];
  const roll = ctx.rng.next();
  // 段階③：傷んだ食材を持っている策士は、信じている他チームの人に送る（向こうのチームで使ってもらう。頼みは別の通信で）
  if (bag.spoiled > 0 && P2.scheming >= 55 && best.tr >= 50 && ctx.rng.chance(0.35)) return { t: 'call', to: best.o, kind: 'gift', item: 'spoiled', n: 1 };
  // 足りない物：余っている物と交換（策士で相手を信じていない時は送らない）、無ければもらう
  if (needIt && pr[lk] < 55 && roll < 0.55) {
    if (spare) {
      const cheat = P2.scheming >= 60 && best.tr < 45 && ctx.rng.chance(0.4);
      return { t: 'call', to: best.o, kind: 'swap', item: spare, n: 1, want: needIt, wn: 1, send: cheat ? 0 : 1 };
    }
    return { t: 'call', to: best.o, kind: 'beg', item: needIt, n: 1 };
  }
  // 同盟：信じている他チームの人と
  if (best.tr >= 42 && !v.allies.includes(best.o) && roll < 0.8) return { t: 'call', to: best.o, kind: 'ally' };
  // 依頼：他チームの元気な人を「助けないで／落として」（その人のチームの、自分が話しやすい人へ）
  const snap = v.inRoom?.snap ?? [];
  const strong = snap.filter((x) => x.alive).sort((a, b) => Math.min(b.g.w, b.g.f, b.g.t) - Math.min(a.g.w, a.g.f, a.g.t))[0];
  if (strong && P2.scheming >= 45) {
    const via = byTrust.find((x) => x.o !== strong.id && snap.find((y) => y.id === x.o)?.team === strong.team);
    if (via) return { t: 'call', to: via.o, kind: 'ask', about: strong.id, ask: (P2.scheming >= 70 && P2.morality < 45 ? 'drop' : 'hinder') as LsAskKind };
  }
  // 余っている物をあげる（面倒見のいい人・同盟の相手へ）
  if (spare && P2.warmth >= 55 && v.allies.length) return { t: 'call', to: v.allies[0], kind: 'gift', item: spare, n: 1 };
  // 何を持っているか聞く（同盟の相手・信じている人へ）
  if (roll < 0.95) return { t: 'call', to: v.allies[0] ?? best.o, kind: 'info' };
  return null;
}
/** 通信への返事（相手への信頼・性格・自分の余裕で）。send＝実際に送る数、claim＝持ち物を聞かれた時の答え */
export function lsCallReply(v: LsView, ctx: AiCtx, c: LsCall): LsMove {
  const me = meOf(v);
  const P2 = ctx.personality;
  const tr = lsTrustOf(v, ctx, c.from);
  const bag = fixBag(v.bag);
  const ally = v.allies.includes(c.from);
  const base = (tr - 50) / 80 + (ally ? 0.3 : 0);
  const pr = projOf(v, me);
  const needs = (it: LsItem) => (it === 'water' || it === 'mini' ? pr.w : it === 'bread' || it === 'can' ? pr.f : it === 'kairo' ? pr.t : 100) < 35;
  switch (c.kind) {
    case 'ally':
      return { t: 'callReply', id: c.id, yes: ctx.rng.chance(c01(0.35 + base + P2.warmth / 400)) };
    case 'info': {
      const yes = ctx.rng.chance(c01(0.55 + base));
      if (!yes) return { t: 'callReply', id: c.id, yes: false };
      // 信じていない相手・策士には少なめに言う
      const claim = { ...bag };
      if (tr < 50 || P2.scheming >= 60) for (const it of LS_CARRY) claim[it] = Math.max(0, claim[it] - ctx.rng.int(0, 1));
      return { t: 'callReply', id: c.id, yes: true, claim };
    }
    case 'gift':
      return { t: 'callReply', id: c.id, yes: ctx.rng.chance(c01(0.75 + base)) };
    case 'beg': {
      const have = bag[c.item!] ?? 0;
      const ok = have > (needs(c.item!) ? 1 : 0) && ctx.rng.chance(c01(0.2 + base + P2.warmth / 250));
      return ok ? { t: 'callReply', id: c.id, yes: true, send: Math.min(c.n!, have - (needs(c.item!) ? 1 : 0)) } : { t: 'callReply', id: c.id, yes: false };
    }
    case 'swap': {
      const have = bag[c.want!] ?? 0;
      const good = !needs(c.want!) && have >= 1;
      const ok = good && ctx.rng.chance(c01(0.4 + base + (needs(c.item!) ? 0.25 : 0)));
      if (!ok) return { t: 'callReply', id: c.id, yes: false };
      // 騙す（約束した物を送らない）：腹黒く、相手を信じていない時
      const cheat = P2.scheming >= 65 && P2.morality < 50 && tr < 45 && ctx.rng.chance(0.4);
      return { t: 'callReply', id: c.id, yes: true, send: cheat ? 0 : Math.min(c.wn!, have) };
    }
    case 'ask': {
      const trTarget = lsTrustOf(v, ctx, c.about!);
      const p = c.ask === 'help' ? 0.3 + base + (trTarget - 50) / 100 : 0.15 + base + (50 - trTarget) / 80 + (c.ask === 'drop' ? P2.scheming / 300 - P2.morality / 300 : 0);
      return { t: 'callReply', id: c.id, yes: ctx.rng.chance(c01(p)) };
    }
  }
  return { t: 'callReply', id: c.id, yes: false };
}

/** 部屋を出る。足元に置いた物があれば、並べ直して入るだけ入れてから（大事な物から順に。二重底があれば、そこにも） */
function leaveMove(v: LsView, ctx: AiCtx): LsMove {
  const lay = (v.floor.length ? repack(v) : null) ?? (lsTidy(ctx.personality) ? tidied(v.lay) : null);
  return lay ? { t: 'lay', lay } : { t: 'leave' };
}
/** 同じ物をそろえて、上から詰めた並び。もうそうなっていれば null */
function tidied(lay: LsCell[]): LsCell[] | null {
  const x = lsPack(lay.filter((c) => !c.b).map((c) => c.k));
  const key = (l: LsCell[]) => l.map((c) => `${c.k}${c.x}${c.y}${c.r ?? 0}`).sort().join();
  return x && key(x) !== key(lay.filter((c) => !c.b)) ? [...x, ...lay.filter((c) => c.b)] : null;
}
/** 足元の物を、入るだけ入れた並び。もう入らなければ null */
function repack(v: LsView): LsCell[] | null {
  const me = meOf(v);
  const pr = projOf(v, me);
  const secret = (v.hid.secret ?? 0) > 0;
  // 足りないゲージの物ほど大事。傷んだ食材はいちばん後
  const need = (k: LsThing) => (k === 'spoiled' ? 999 : k === 'water' || k === 'mini' || k === 'poly' ? pr.w : k === 'kairo' || k === 'coat1' || k === 'coat2' || k === 'thermos' ? pr.t : k === 'bread' || k === 'can' || k === 'cook' ? pr.f - (k === 'bread' ? 0 : 10) : 0);
  let lay = v.lay;
  let done = false;
  for (const k of [...v.floor].sort((a, b) => need(a) - need(b))) {
    const top = lay.filter((c) => !c.b);
    const deep = lay.filter((c) => c.b);
    const x = lsPack([...top.map((c) => c.k), k]);
    const y = !x && secret ? lsSpots(k, deep, 1)[0] : null;
    if (!x && !y) continue;
    lay = x ? [...x, ...deep] : [...lay, y!];
    done = true;
  }
  return done ? lay : null;
}
/** 二重底（12-25：2マス）：報告しなかった物を底へ入れる（見せてと言われても出ない）。なければ、前から隠している物・レアアイテム */
function deepMove(v: LsView): LsMove | null {
  if ((v.hid?.secret ?? 0) <= 0) return null;
  const me = meOf(v);
  const got = fixBag(v.got);
  const decl = fixBag(me.decl);
  const bag = fixBag(v.bag);
  const fresh = lsUntold(v);
  const rank = (k: LsThing): number => (LS_CARRY as string[]).includes(k)
    ? (fresh[k as LsItem] > 0 || got[k as LsItem] > decl[k as LsItem] ? 3 : bag[k as LsItem] > (me.known[k as LsItem] ?? 0) ? 2 : 0)
    : k === 'key' ? 1 : 0;
  const deep = v.lay.filter((c) => c.b);
  const cand = [...v.lay].filter((c) => !c.b && rank(c.k) > 0).sort((a, b) => rank(b.k) - rank(a.k) || lsSize(b.k) - lsSize(a.k));
  for (const c of cand) {
    // 底の物より大事な物だけを入れる（同じ大事さなら入れ替えない）
    const stay = deep.filter((d) => rank(d.k) >= rank(c.k));
    const spot = lsSpots(c.k, stay, 1)[0];
    if (!spot) continue;
    const rest = [...v.lay.filter((x) => !x.b && x !== c).map((x) => x.k), ...deep.filter((d) => !stay.includes(d)).map((d) => d.k)];
    const top = deep.length === stay.length ? v.lay.filter((x) => !x.b && x !== c) : lsPack(rest);
    if (top) return { t: 'lay', lay: [...top, ...stay, spot] };
  }
  return null;
}
/** きちんと並べる人か（人柄が出る。12-25 本人「整理整頓してるとかなんか個性も出る」） */
export const lsTidy = (P2: AiCtx['personality']): boolean => P2.rational * 0.7 + P2.pride * 0.3 >= 55;

/**
 * 変電室の報告の話し方（2026-12-25）：仲間を信じていない・腹黒い人ほど黙るか嘘をつく。自分のチームに仕掛けた人は、まず正直に言わない。
 * 原則の人（素直さ 9 以上・約束 8 以上）と、嘘をつかない相手がいる人は、そのまま話す
 */
function tellOf(v: LsView, ctx: AiCtx): { scout: LsTell; trick: LsTell } {
  const P2 = ctx.personality;
  const others = mates(v).filter((m) => m.id !== v.me);
  if (!others.length || (P2.honesty >= 90 && P2.loyalty >= 80) || others.some((o) => ctx.trueAllies?.includes(o.id) || ctx.honestTo?.includes(o.id))) return { scout: 'tell', trick: 'tell' };
  const doubt = 50 - others.reduce((n, o) => n + lsTrustOf(v, ctx, o.id), 0) / others.length;
  const lie = P2.scheming / 100 * 0.35 - P2.honesty / 100 * 0.3 + doubt / 100 * 0.6 + (lsOutsider(v, ctx) ? 0.12 : 0);
  const quiet = 0.1 + doubt / 100 * 0.5 - P2.warmth / 100 * 0.1;
  const pick = (more: number, canLie: boolean): LsTell => (canLie && ctx.rng.chance(c01(lie + more)) ? 'lie' : ctx.rng.chance(c01(quiet + more)) ? 'quiet' : 'tell');
  const inside = v.tricks.some((x) => x.team === v.team || x.fn);
  return { scout: pick(-0.05, true), trick: pick(inside ? 0.6 : 0, v.tricks.length > 0) };
}
function declareMove(v: LsView, ctx: AiCtx): LsMove {
  const m = declareItems(v, ctx);
  return m.t === 'declare' && meOf(v).room === 'info' ? { ...m, info: tellOf(v, ctx) } : m;
}
function declareItems(v: LsView, ctx: AiCtx): LsMove {
  const me = meOf(v);
  const got = fixBag(v.got);
  // 傷んだ食材は申告しない（申告できるのはその部屋の物だけ）
  const n: Bag = { ...got, spoiled: 0 };
  const items = lsDeclItems(me.room, got).filter((it) => !LS_TODAY.includes(it) && it !== 'poly');
  // 前に隠した食材は生では食べられないので、今回の分として鍋へ出す
  const old = lsOldCook(got, v.bag);
  if (!lsDeclItems(me.room, got).length) return { t: 'declare', n: { ...emptyBag(), cook: old } };
  const P2 = ctx.personality;
  const others = mates(v).filter((m) => m.id !== me.id);
  // 嘘をつかない相手（真同盟・アレン/ユリアの主人公）がチームにいる時は隠さない
  // 原則の人（素直さ 9 以上・約束 8 以上）は、危ない時でも隠さない（2026-12-23）
  if (P2.honesty >= 90 && P2.loyalty >= 80) return { t: 'declare', n: { ...n, cook: n.cook + old } };
  if (others.some((o) => ctx.trueAllies?.includes(o.id) || ctx.honestTo?.includes(o.id))) return { t: 'declare', n: { ...n, cook: n.cook + old } };
  const avgTrust = others.length ? others.reduce((s, o) => s + lsTrustOf(v, ctx, o.id), 0) / others.length : 50;
  const danger = dangerOf(v, me);
  let t = c01(P2.scheming / 100 * 0.45 + P2.greed / 100 * 0.25 + (danger === 'danger' ? 0.35 : danger === 'uneasy' ? 0.12 : -0.05) - P2.honesty / 100 * 0.35 - (avgTrust - 50) / 100 * 0.5 - P2.morality / 100 * 0.15 + (v.box === 'empty' ? 0.08 : 0) + (lsOutsider(v, ctx) ? 0.15 : 0));
  // バッグを見せ合った仲間がいると、隠した分はその人にばれる
  if (others.some((o) => lsSeenFresh(v, o.id))) t = c01(t - P.share.known);
  // 全員の報告が本当ならパンが届く（12-30）：誰でも少しは気にする。難易度では、黙る率だけが変わる
  t = c01(t - P.bread.care) * LS_LEVEL[ctx.level ?? 'normal'].hide;
  for (const it of items) {
    const hideable = Math.max(0, Math.min(2, got[it]));
    for (let k = 0; k < hideable; k++) if (ctx.rng.chance(t)) n[it]--;
  }
  // 戦略：卓に出した後のリュックの膨らみが、チームの知っている数より1段大きく見えるなら、隠す数を減らす（読める人ほど）
  const bag = fixBag(v.bag ?? got);
  const after = (): Bag => { const b = { ...bag }; for (const it of items) b[it] -= n[it]; return b; };
  const plan = 0.25 + 0.75 * skill(ctx.stats.strategy);
  for (let guard = 0; guard < 6 && lsFill(after()) > lsFill(me.known) && items.some((it) => n[it] < got[it]) && ctx.rng.chance(plan); guard++) {
    const it = items.find((x) => n[x] < got[x])!;
    n[it]++;
  }
  n.cook += old;
  return { t: 'declare', n };
}

/** 前の夜、水分か満腹の減り方がふつうより小さかったか（寝室で口にした手がかり。だれの目にも見える） */
export function lsNightOdd(v: Pick<LsView, 'events' | 'stage'>, id: CharId): boolean {
  const e = v.events.find((x) => x.stage === v.stage - 1 && x.kind === 'decay');
  const x = e?.gauges?.find((y) => y.id === id);
  if (!x) return false;
  const d = lsDecay(v.stage - 1);
  return x.b.w - x.a.w < d.w - 4 || x.b.f - x.a.f < d.f - 4;
}
/** 見せてを求めるか：リュックの膨らみが卓に出した後も大きい・前にばれた・空の箱・朝の減り方・信頼の低さ */
function askMove(v: LsView, ctx: AiCtx): LsMove {
  const me = meOf(v);
  const P2 = ctx.personality;
  const notice = 0.3 + 0.7 * skill(ctx.stats.observation);
  let best: { id: CharId; sc: number } | null = null;
  for (const o of mates(v)) {
    if (o.id === me.id) continue;
    let sc = 0;
    // 12-25：このステージにバッグを見せ合った相手は、本当の数を知っている。報告どおりなら疑う理由が無く、少なければ嘘だと分かる
    const short = lsSeenShort(v, o.id);
    if (short && bagSum(short) === 0) continue;
    if (short) sc += P.share.caught;
    // 物資のある部屋に入ったのに何も無いと言った（本当に空のこともある。変電室には物資が無いので疑わない）
    if (o.decl && o.room && o.room !== 'stay' && itemsOf(o.room).length && bagAll(fixBag(o.decl)) === 0) sc += 0.15;
    // 食糧庫に行っていないのに食材を出した：前から隠していたのかもしれない（通信でもらった事もある）
    if ((o.decl?.cook ?? 0) > 0 && o.room !== 'food' && o.room !== 'info') sc += 0.2;
    const gap = o.fill - lsFill(o.known);
    if (gap > 0 && ctx.rng.chance(notice)) sc += 0.35 * gap;
    if (v.box === 'empty') sc += 0.12;
    // 朝の変化で、1人だけ減り方が小さかった（夜のうちに何か口にしている）
    if (lsNightOdd(v, o.id) && ctx.rng.chance(notice)) sc += 0.3;
    sc += v.events.filter((e) => e.who === o.id && ['stash', 'short', 'ateStash', 'refused', 'nightAte', 'infoLie', 'scoutLie'].includes(e.kind)).length * 0.25;
    sc += (50 - lsTrustOf(v, ctx, o.id)) / 120;
    if (!best || sc > best.sc) best = { id: o.id, sc };
  }
  if (!best || best.sc <= 0.25) return { t: 'ask', to: null };
  const p = c01((best.sc * (0.25 + P2.suspicion / 100 * 0.6) - P2.warmth / 100 * 0.1) * LS_LEVEL[ctx.level ?? 'normal'].doubt);
  return ctx.rng.chance(p) ? { t: 'ask', to: best.id } : { t: 'ask', to: null };
}

function answerMove(v: LsView, ctx: AiCtx): LsMove {
  const me = meOf(v);
  const from = v.asksToMe[0];
  if (!from) return { t: 'pulse' };
  // 1回断った後は、断れない（12-30 本人）
  if (v.mustShow.includes(me.id)) return { t: 'answer', from, yes: true };
  const P2 = ctx.personality;
  const hidden = bagSum(lsUntold(v)) > 0;
  // もう1人に見せた後は断らない（中身はもう全員が知っている。2026-12-24）
  if (v.events.some((e) => e.stage === v.stage && e.kind === 'shown' && e.who === me.id)) return { t: 'answer', from, yes: true };
  if (ctx.honestTo?.includes(from) || ctx.trueAllies?.includes(from)) return { t: 'answer', from, yes: true };
  if (hidden) return { t: 'answer', from, yes: ctx.rng.chance(c01(P2.honesty / 100 * 0.5)) };
  return { t: 'answer', from, yes: !ctx.rng.chance(c01((P2.pride - 70) / 100)) };
}

/**
 * 見つかった未報告の分をどうするか（12-30 本人：残りの2人が性格と信頼で話し合う）。
 * 信じている相手・弱っている相手は見逃しやすく、前にも見つかった人・自分が足りない時は見逃さない。疑い深い人・信じていない相手には責める
 */
function judgeMove(v: LsView, ctx: AiCtx): LsMove {
  const target = v.judgeMe[0];
  const him = v.members.find((m) => m.id === target);
  if (!target || !him) return { t: 'pulse' };
  const P2 = ctx.personality;
  const trust = lsTrustOf(v, ctx, target);
  const again = v.events.filter((e) => e.kind === 'stash' && e.who === target).length - 1;
  const first = v.judges.find((j) => j.target === target)?.votes[0];
  const mine = dangerOf(v, meOf(v)), his = dangerOf(v, him);
  const canPass = [...v.events].reverse().find((e) => e.kind === 'stash' && e.who === target && e.stage === v.stage)?.bag;
  let pass = (trust - 50) / 90 + (P2.warmth - 50) / 160 - (P2.greed - 50) / 250 - again * 0.35 + (his === 'danger' ? 0.25 : 0) - (mine === 'danger' ? 0.4 : mine === 'uneasy' ? 0.15 : 0) + 0.08;
  let blame = (50 - trust) / 90 + (P2.suspicion - 50) / 160 + (P2.pride - 50) / 250 - (P2.warmth - 50) / 200 + again * 0.3 + 0.15;
  // 2人目は、先に言った人に合わせやすい
  if (first === 'pass') pass += 0.15;
  if (first === 'blame') blame += 0.15;
  if (!canPass || LS_ITEMS.every((it) => it === 'spoiled' || !canPass[it])) pass = 0;
  const x = ctx.rng.next();
  const p1 = Math.min(0.85, c01(pass)), b1 = Math.min(0.85, c01(blame)) * (1 - p1);
  return { t: 'stash', target, act: x < p1 ? 'pass' : x < p1 + b1 ? 'blame' : 'table' };
}

const plus = (a: Bag, b: Partial<Bag>): Bag => { const o = { ...a }; for (const it of LS_ITEMS) o[it] += b[it] ?? 0; return o; };
/** 分けた後の見込み（自分は実数、仲間はチームが知っている数を足す） */
function afterGauge(v: LsView, m: LsMemberView, has: Bag): Gauge {
  const pr = projOf(v, m);
  const out = { ...pr };
  for (const it of LS_USE) {
    const { key, v: u } = lsItemGain(it, v.stage);
    out[key] += (has[it] ?? 0) * u;
  }
  if (!m.wear && (has.coat1 || has.coat2)) out.t += lsItemGain(has.coat2 ? 'coat2' : 'coat1', v.stage).v;
  return out;
}

/**
 * 分け方を見て、受け入れるか抗議するか（12-14：抗議は分け方の後）。
 * 受け取った後でも次の減りで危ない品目があり、分けた人が自分の分を残していれば抗議する。欲の強い人はたまに危なくなくても。
 * 分けた人への信頼が高いほど、言い出しにくい。組んでいる2人の片方には言い出しやすい（外されている時）。
 */
function appealMove(v: LsView, ctx: AiCtx): LsMove {
  const me = meOf(v);
  const P2 = ctx.personality;
  const after = afterGauge(v, me, plus(fixBag(v.bag), me.share));
  const opts = LS_SHARE.map((item) => {
    const { key } = lsItemGain(item, v.stage);
    const need = item === 'coat1' || item === 'coat2' ? (me.wear ? -1 : 25 - after.t) : 15 - after[key];
    return { item, need };
  });
  opts.sort((a, b) => b.need - a.need);
  const greedyAsk = P2.greed > 70 && ctx.rng.chance(0.2);
  const out = lsOutsider(v, ctx);
  for (const o of opts) {
    if (o.need <= 0 && !greedyAsk) continue;
    const holders = v.gives.filter((x) => x.from !== me.id && (x.alloc[x.from]?.[o.item] ?? 0) > 0 && v.canProtest.some((y) => y.to === x.from && y.item === o.item));
    if (!holders.length) continue;
    const h = holders.sort((a, b) => (b.alloc[b.from][o.item] ?? 0) - (a.alloc[a.from][o.item] ?? 0))[0].from;
    const tr = lsTrustOf(v, ctx, h);
    if (o.need < 10 && tr > 65 && !out && !ctx.rng.chance(P2.greed / 100 * 0.5)) continue;
    const key = lsItemGain(o.item, v.stage).key;
    const lowest = mates(v).every((m) => m.id === me.id || m.g[key] >= me.g[key]);
    const debt = v.events.some((e) => e.kind === 'gave' && e.who === me.id && e.to === h && e.stage < v.stage);
    const reason: LsReason = lowest ? 'gauge' : debt ? 'debt' : 'team';
    return { t: 'appeal', to: h, item: o.item, reason };
  }
  return { t: 'appeal', to: null };
}

/**
 * 抗議の3人目：どちらにつくか。理由が本当か（いちばん低い・前に分けてもらった）と、両方への信頼で決める。
 * 自分の分が減るわけではないので、基本は「困っている方」。組んでいる相手（耳打ち・味方してくれた）寄り。
 */
export function lsSideMove(v: LsView, ctx: AiCtx): LsMove {
  const me = meOf(v);
  const x = v.sidesToMe[0];
  if (!x) return { t: 'pulse' };
  const a = v.members.find((m) => m.id === x.from)!;
  const h = v.members.find((m) => m.id === x.to)!;
  const key = lsItemGain(x.item, v.stage).key;
  const kept = v.gives.find((y) => y.from === x.to)?.alloc[x.to]?.[x.item] ?? 0;
  let u = (h.g[key] - a.g[key]) * 0.6 + (kept - 1) * 8;
  if (x.reason === 'gauge') u += a.g[key] <= h.g[key] && a.g[key] <= me.g[key] ? 10 : -10;
  if (x.reason === 'debt') u += v.events.some((e) => e.kind === 'gave' && e.who === x.from && e.to === x.to && e.stage < v.stage) ? 10 : -10;
  u += (lsTrustOf(v, ctx, x.from) - lsTrustOf(v, ctx, x.to)) * 0.4;
  u += (lsBackedBy(v, me.id, x.from) - lsBackedBy(v, me.id, x.to)) * 6;
  if (v.pacts.includes(x.to)) u -= 15;
  if (v.pacts.includes(x.from)) u += 15;
  u += ctx.rng.gauss(0, ctx.noise * 6);
  return { t: 'side', from: x.from, pick: u > 0 ? 'from' : 'to' };
}

/** 分配：1つずつ「いちばん要る人」へ。自分への偏りは欲と危なさ、仲間へは信頼度・訴え・組んでいる相手 */
export function lsGiveAlloc(v: LsView, ctx: AiCtx): Record<string, Bag> {
  const me = meOf(v);
  const row = v.table.find((x) => x.from === me.id);
  const mine = fixBag(row?.bag);
  const al = mates(v);
  // 疑いが外れた人には、分け前を減らす（言い返せない。面倒見のいい人ほど減らさない。2026-12-25）
  const wrong = new Set(v.events.filter((e) => e.stage === v.stage && e.kind === 'clean' && e.who === me.id).map((e) => e.to));
  const sore = P.sore * (0.5 + ctx.personality.pride / 100 - ctx.personality.warmth / 100 * 0.6);
  const P2 = ctx.personality;
  const out: Record<string, Bag> = Object.fromEntries(al.map((m) => [m.id, emptyBag()]));
  const bag = fixBag(v.bag);
  const proj: Record<string, Gauge> = Object.fromEntries(al.map((m) => [m.id, afterGauge(v, m, plus(m.id === me.id ? bag : fixBag(m.known), m.share))]));
  const wears: Record<string, boolean> = Object.fromEntries(al.map((m) => [m.id, m.wear > 0]));
  const myDanger = dangerOf(v, me);
  const appealOf = (o: LsMemberView, item: LsShare) => {
    const a = v.events.find((e) => e.kind === 'appeal' && e.stage === v.stage && e.who === o.id && e.to === me.id && e.item === item);
    if (!a) return 0;
    const key = lsItemGain(item, v.stage).key;
    if (a.reason === 'gauge') return al.every((m) => m.id === o.id || m.g[key] >= o.g[key]) ? 12 : -4;
    if (a.reason === 'debt') return v.events.some((e) => e.kind === 'gave' && e.who === o.id && e.to === me.id) ? 10 : -4;
    return 4;
  };
  const wedge = lsWedge(v, ctx);
  for (const it of LS_SHARE) {
    const { key, v: unit } = lsItemGain(it, v.stage);
    const coat = it === 'coat1' || it === 'coat2';
    for (let k = 0; k < mine[it]; k++) {
      let best = me.id;
      let bv = -Infinity;
      for (const o of al) {
        if (o.id === me.id && out[me.id][it] >= lsOwnMax(row!, it, al.length)) continue; // 見破られた未報告の分は受け取れない
        let u = 60 - proj[o.id][key];
        if (proj[o.id][key] > 70) u -= 40;
        if (coat) u += wears[o.id] ? -60 : 20;
        if (o.id === me.id) u += P2.greed / 100 * 18 + (myDanger === 'danger' ? 25 : myDanger === 'uneasy' ? 8 : 0) - P2.warmth / 100 * 10;
        else u += (lsTrustOf(v, ctx, o.id) - 50) * 0.3 + appealOf(o, it) + lsBackedBy(v, me.id, o.id) * 4 + (v.pacts.includes(o.id) ? 14 + P2.loyalty / 100 * 10 : 0) + (o.id === wedge ? 18 : 0) - (wrong.has(o.id) ? sore : 0);
        u += ctx.rng.gauss(0, ctx.noise * 4);
        if (u > bv) {
          bv = u;
          best = o.id;
        }
      }
      out[best][it]++;
      proj[best][key] += coat ? 40 : unit;
      if (coat) wears[best] = true;
    }
  }
  return out;
}

/**
 * 食事の後（12-25：分けた物はもう使い切っている）：次の減りで危ない人は、仲間も知っている手持ち（カイロ・非常用の水）を人前で使う。
 * 隠し持ちは、寝室で口にする（nightMove）
 */
function eatMove(v: LsView): LsMove {
  const me = meOf(v);
  const bag = fixBag(v.bag);
  const have = emptyBag();
  for (const it of LS_USE) have[it] = Math.min(bag[it], me.known[it] ?? 0);
  const eat = lsNeedEat(me.g, have, me.room, 15, v.stage, me.wear);
  // 水と食べ物は、ためてもマスをふさぐだけなので、ゲージに入る分はもう使う（カイロは要る時まで残す）
  for (const it of ['water', 'mini', 'can', 'bread'] as LsItem[]) {
    const x = lsItemGain(it, v.stage);
    const now = () => me.g[x.key] + LS_USE.reduce((n, o) => { const y = lsItemGain(o, v.stage); return n + (y.key === x.key ? eat[o] * y.v : 0); }, 0);
    while (eat[it] < have[it] && now() + x.v <= 105) eat[it]++;
  }
  return bagSum(eat) ? { t: 'snack', eat } : { t: 'eat' };
}
/** 寝室でこっそり口にする：隠し持ちを、次の減りの後で 35 を下回らない所まで。隣に人が来れば、その人には見える */
function nightMove(v: LsView): LsMove | null {
  const me = meOf(v);
  if (v.nightPlan || me.bed !== undefined) return null;
  const bag = fixBag(v.bag);
  const stash = emptyBag();
  for (const it of LS_USE) stash[it] = Math.max(0, bag[it] - (me.known[it] ?? 0));
  const eat = lsNeedEat(me.g, stash, me.room, P.nightEat, v.stage, me.wear);
  return bagSum(eat) ? { t: 'nightSnack', eat, later: true } : null;
}

// ---- 寝室（12-14 極寒） ----
/**
 * 布団を選ぶ：空いている布団（良い方から）→ 無ければ、寝ている人に「一緒に」と頼む（信じている人・寒い時ほど）→ 畳。
 * 2人の方が体温はよく戻る（data/ls.json approved.sleep）。体温が危ない人は、空いた布団があっても信じる人の布団に頼みに行く。1人なら、隠した物を口にしても誰にも見られない。
 */
function sleepMove(v: LsView, ctx: AiCtx): LsMove {
  const me = meOf(v);
  const ask = v.bedAsksToMe[0];
  if (ask) return { t: 'bedReply', from: ask, yes: lsAcceptBed(v, ctx, ask) };
  if (v.canVisit) return { t: 'visit', tone: lsVisitTone(v, ctx) };
  if (me.bed !== undefined || v.bedAsking !== null) return { t: 'pulse' };
  const pr = projOf(v, me);
  const cold = pr.t < 20;
  const tried = new Set(v.events.filter((e) => e.stage === v.stage && e.kind === 'bedRefused' && e.to === me.id).map((e) => e.who));
  const shared = v.beds.map((b, i) => ({ b, i })).filter((x) => x.b.people.length === 1 && x.b.people[0] !== me.id && !tried.has(x.b.people[0]));
  const byTrust = shared.map((x) => ({ ...x, tr: lsTrustOf(v, ctx, x.b.people[0]) + (x.b.good ? 8 : 0) })).sort((a, b) => b.tr - a.tr);
  const free = v.beds.map((b, i) => ({ b, i })).filter((x) => !x.b.people.length).sort((a, b) => Number(b.b.good) - Number(a.b.good));
  if (cold && byTrust[0] && byTrust[0].tr >= 55 && ctx.rng.chance(0.6)) return { t: 'bed', bed: byTrust[0].i };
  // 外されている人：組んでいる片方の布団に「一緒に」と誘いに行く（抜け道）
  const wedge = lsWedge(v, ctx);
  const wb = wedge ? shared.find((x) => x.b.people[0] === wedge) : null;
  if (wb) return { t: 'bed', bed: wb.i };
  if (free[0]) {
    // 良い布団が1枚しかない時、自分より弱っている信じる仲間がいれば譲る（面倒見のいい人）
    if (free[0].b.good && free.length === 1 && v.beds.length > 1) {
      const weaker = mates(v).find((m) => m.id !== me.id && m.bed === undefined && m.g.t < me.g.t - 15 && lsTrustOf(v, ctx, m.id) >= 60);
      // 譲ると決めたら、待たずにほかの寝る所へ（立って待つと、次の手番で気が変わって自分がその布団に入っていた）
      if (weaker && oncePerStage(v, ctx, 'yield', ctx.personality.warmth / 100 * 0.6)) return { t: 'bed', bed: byTrust[0] && byTrust[0].tr >= 35 ? byTrust[0].i : -1 };
    }
    return { t: 'bed', bed: free[0].i };
  }
  const best = byTrust[0];
  // 畳（体温は戻らない）か頼むか：頼むのは相手を嫌っていない時（断られても1回は食い下がる）
  if (best && best.tr >= 35) return { t: 'bed', bed: best.i };
  return { t: 'bed', bed: -1 };
}
/**
 * 外された夜、2人の足元で何と言うか（0 心配・1 皮肉・2 疑いをまく）。
 * 2人を信じていて面倒見がいい人は心配、信じていない策士は2人のあいだに疑いをまく。それ以外は皮肉。
 */
export function lsVisitTone(v: LsView, ctx: AiCtx): number {
  const pair = v.beds.find((b) => b.people.length >= 2 && !b.people.includes(meOf(v).id))?.people ?? [];
  if (!pair.length) return 1;
  const tr = pair.reduce((n, o) => n + lsTrustOf(v, ctx, o), 0) / pair.length;
  const P2 = ctx.personality;
  if (tr >= 55 && ctx.rng.chance(0.4 + P2.warmth / 200)) return 0;
  if (tr < 40 && ctx.rng.chance(0.25 + P2.scheming / 150)) return 2;
  return tr >= 70 ? 0 : 1;
}
/** 「一緒に寝ていい？」に答える：2人の方が体温は戻るが、隠した物を口にしにくい。相手への信頼・自分の寒さ・温かさで決める */
export function lsAcceptBed(v: LsView, ctx: AiCtx, from: CharId): boolean {
  if (ctx.trueAllies?.includes(from) || ctx.honestTo?.includes(from)) return true;
  const me = meOf(v);
  const P2 = ctx.personality;
  const pr = projOf(v, me);
  const bed = v.beds[me.bed ?? -1];
  // 2人の方が体温は戻る（寒い時ほど大きい）。隠した物を口にするつもりの夜は、見られたくない
  const gain = (lsSleepGain(bed?.good ?? false, true) - lsSleepGain(bed?.good ?? false, false)) * (pr.t < 35 ? 0.5 : 0.2) - (v.nightPlan ? 10 : 0);
  const tr = lsTrustOf(v, ctx, from);
  const u = (tr - 45) * 0.6 + gain + P2.warmth / 100 * 15 - P2.pride / 100 * 8 + lsBackedBy(v, me.id, from) * 5 + ctx.rng.gauss(0, ctx.noise * 6);
  return u > 0;
}

/** 耳打ちを受けるか：相手への信頼度と、自分の危なさ（危ない時ほど味方がほしい） */
export function lsAcceptPact(v: LsView, ctx: AiCtx, from: CharId): boolean {
  if (ctx.trueAllies?.includes(from)) return true;
  const me = meOf(v);
  const tr = lsTrustOf(v, ctx, from);
  const need = dangerOf(v, me) === 'safe' ? 0 : 10;
  return tr + need + ctx.rng.gauss(0, ctx.noise * 6) >= 45 - ctx.personality.warmth / 100 * 10;
}
/** 耳打ちを持ちかける相手（いちばん信頼している仲間。信頼が低ければ持ちかけない） */
export function lsPactTarget(v: LsView, ctx: AiCtx): CharId | null {
  const me = meOf(v);
  // 2回味方してくれた相手は、信頼の数字より重く見る（2対1の元。12-14）
  const cands = mates(v).filter((m) => m.id !== me.id && !v.pacts.includes(m.id)).map((m) => ({ id: m.id, tr: lsTrustOf(v, ctx, m.id) + Math.max(0, lsBackedBy(v, me.id, m.id) - 1) * 8 }));
  cands.sort((a, b) => b.tr - a.tr);
  const c = cands[0];
  if (!c || mates(v).length < 3) return null;
  const want = (dangerOf(v, me) === 'safe' ? 0.15 : 0.4) + ctx.personality.scheming / 100 * 0.2 + ctx.personality.initiative / 100 * 0.15;
  return c.tr >= 50 && ctx.rng.chance(want) ? c.id : null;
}

/** マスターキーで入る部屋（持っていて、ロックされた物資の部屋があれば、自分にいちばん要る所） */
function keyRoom(v: LsView): LsRoom | null {
  if ((v.hid?.key ?? 0) <= 0 || v.keyRoom) return null;
  const me = meOf(v);
  const pr = projOf(v, me);
  const opts = GATHER.filter((r) => (v.locks ?? []).includes(r as never) && !v.used.includes(r) && !(r === 'water' && v.alarm === 'nowater'));
  return opts.sort((a, b) => pr[gaugeKey(a)!] - pr[gaugeKey(b)!])[0] ?? null;
}
/** 魔法瓶（12-15）：自分が冷えていれば飲む。そうでなければ、信頼している仲間が危ない時に分ける（温かい人ほど） */
function thermosMove(v: LsView, ctx: AiCtx): LsMove | null {
  if ((v.hid?.thermos ?? 0) <= 0) return null;
  const me = meOf(v);
  const pr = projOf(v, me);
  if (pr.t < 20 || pr.w < 15 || dangerOf(v, me) === 'danger') return { t: 'use', item: 'thermos' };
  const mate = mates(v).filter((m) => m.id !== me.id && dangerOf(v, m) === 'danger').sort((a, b) => lsTrustOf(v, ctx, b.id) - lsTrustOf(v, ctx, a.id))[0];
  if (mate && lsTrustOf(v, ctx, mate.id) >= 45 && ctx.rng.chance(c01(0.4 + ctx.personality.warmth / 200))) return { t: 'use', item: 'thermos', to: mate.id };
  return null;
}

export function lsAi(v: LsView, ctx: AiCtx): LsMove {
  if (v.phase === 'forming') return formingMove(v, ctx);
  const me = v.me ? v.members.find((m) => m.id === v.me) : null;
  if (!me || !me.alive) return { t: 'pulse' };
  // 上着は持っていればすぐ着る（小部屋の中は insideMove が決める。備品室で見つけた物を着るかは欲しだい）
  if (!(v.phase === 'rooms' && me.room && me.room !== 'stay' && !me.out)) {
    const w = wearMove(v, me);
    if (w && (v.phase !== 'rooms' || me.out)) return w;
  }
  switch (v.phase) {
    case 'meet':
      return planMove(v, ctx);
    case 'rooms': {
      const call = v.calls.find((c) => c.to === me.id && c.stage === v.stage && !c.res);
      if (call) return lsCallReply(v, ctx, call);
      // 残った人がマスターキーを持っていれば、ロックの部屋へ（12-15）
      const kr = me.room === 'stay' && me.out ? keyRoom(v) : null;
      if (kr) return { t: 'unlock', room: kr };
      return !me.room ? enterMove(v, ctx) : !me.out ? insideMove(v, ctx) : chatMove(v, ctx);
    }
    case 'declare':
      return declareMove(v, ctx);
    case 'talk':
      return deepMove(v) ?? thermosMove(v, ctx) ?? askMove(v, ctx);
    case 'answer':
      return answerMove(v, ctx);
    case 'judge':
      return judgeMove(v, ctx);
    case 'appeal':
      return appealMove(v, ctx);
    case 'side':
      return lsSideMove(v, ctx);
    case 'give':
      return { t: 'give', alloc: lsGiveAlloc(v, ctx) };
    case 'cook':
      return { t: 'cookVote', vote: lsCookVote(v, ctx) };
    case 'cookAsk':
      return { t: 'cookReply', yes: lsCookAccept(v, ctx) };
    case 'kitchen':
      return { t: 'cookDo', sabotage: lsSabotage(v, ctx), spoil: lsSpoilTarget(v, ctx) };
    case 'meal':
      return eatMove(v);
    case 'next': {
      const th = thermosMove(v, ctx);
      return th ?? { t: 'next' };
    }
    case 'sleep':
      return nightMove(v) ?? sleepMove(v, ctx);
    default:
      return { t: 'pulse' };
  }
}

/**
 * チーム結成（四択の回廊と同じ手）。12-14 本人：主人公が組みたい人に話しかけたら、もう組まれていた、を避けたい。NPC からも主人公を誘う。
 * - NPC どうしの誘いは結成の後半から（provisional.ms.formNpc、仮 45 秒）。同時に 1 組だけ（一度に何組もそろわない）
 * - 主人公への誘いは 8 秒から。主人公への気持ちが仲間候補の上位 4 人に入る人、12 秒を過ぎたら主人公を嫌っていない人が誘いに来る。
 *   断られた人は二度は誘わない。返事は主人公が選ぶ（受ける・断る）
 */
function formingMove(v: LsView, ctx: AiCtx): LsMove {
  const f = v.formation;
  if (!f) return { t: 'pulse' };
  const state = { ...CC.init(f.players, ctx.rng, {}), groups: f.groups, invites: f.invites, rejected: f.rejected, social: f.social } as CcState;
  const me = ctx.self;
  const move = ccAi(state, me, ctx);
  if (me === 'hero') return move.t === 'pulse' ? { t: 'pulse' } : { t: 'form', move };
  if (move.t === 'reply' || move.t === 'leave') return { t: 'form', move };
  const npcFrom = ((conf.provisional.ms as Record<string, number>).formNpc ?? 45000);
  // 主人公を誘う
  if (f.players.includes('hero') && f.social >= 8000 && f.rejected[`${me}:hero`] === undefined && ccValid(state, me, { t: 'invite', to: 'hero' })) {
    const score = (o: CharId) => ((ctx.friendship?.(o) ?? 40) * ctx.personality.warmth) / 100 + ((ctx.respect?.(o) ?? 40) * ctx.personality.rational) / 100 + ctx.relation(o).trust * 0.3 + (ctx.friendReady?.(o) ? 15 : 0);
    const mine = score('hero');
    const rank = f.players.filter((o) => o !== me && o !== 'hero' && score(o) > mine).length;
    // 主人公への気持ちが上位 4 人に入る人から。12 秒を過ぎたら、主人公を嫌っていない人なら誰でも（毎回は来ない）
    const cold = ctx.relation('hero').trust < 30;
    if (!cold && (rank < 4 || f.social >= 12000) && ctx.rng.chance(rank < 4 ? 0.5 : 0.25)) return { t: 'form', move: { t: 'invite', to: 'hero' } };
  }
  if (move.t !== 'invite') return { t: 'pulse' };
  if (move.to === 'hero') return f.social >= 8000 ? { t: 'form', move } : { t: 'pulse' };
  // NPC どうし：後半から、同時に 1 組だけ
  if (f.social < npcFrom || f.invites.some((i) => i.from !== 'hero' && i.to !== 'hero')) return { t: 'pulse' };
  return { t: 'form', move };
}

export { bagSum };

// ---- 段階②：卓に戻った後（密談）・調理 ----

/** 卓に戻った後：持ちかけられた密談に答える／自分から持ちかける */
function chatMove(v: LsView, ctx: AiCtx): LsMove {
  const offer = v.offersToMe[0];
  if (offer) return { t: 'chatReply', from: offer.from, yes: lsAcceptTalk(v, ctx, offer.from, offer.kind, offer.about) };
  const tk = lsTalkTarget(v, ctx);
  return tk ? { t: 'chat', to: tk.to, kind: tk.kind } : { t: 'chat', to: null };
}

/** 密談を持ちかける相手と中身。相手は卓に戻っている人だけ。3人目を疑うのは、その人への信頼が低い時 */
export function lsTalkTarget(v: LsView, ctx: AiCtx): { to: CharId; kind: LsTalkKind } | null {
  const me = meOf(v);
  const P2 = ctx.personality;
  const al = mates(v);
  if (al.length < 2) return null;
  const done = new Set(v.talks.map((x) => x.with));
  const cands = al.filter((m) => m.id !== me.id && m.out && !done.has(m.id)).map((m) => ({ m, tr: lsTrustOf(v, ctx, m.id) + Math.max(0, lsBackedBy(v, me.id, m.id) - 1) * 8 })).sort((a, b) => b.tr - a.tr);
  // 外されている人：揺さぶれる方へ手を組もうと持ちかける（抜け道）
  const wedge = lsWedge(v, ctx);
  const wc = wedge ? cands.find((x) => x.m.id === wedge) : null;
  if (wc) return { to: wc.m.id, kind: 'pact' };
  const c = cands[0];
  if (!c || c.tr < 45) return null;
  const third = al.find((m) => m.id !== me.id && m.id !== c.m.id);
  if (third) {
    const t3 = lsTrustOf(v, ctx, third.id);
    const bad = v.events.filter((e) => e.who === third.id && ['stash', 'short', 'ateStash', 'refused', 'defied', 'withheld', 'pactBroken', 'bedRefused'].includes(e.kind)).length;
    const why = (50 - t3) / 40 + bad * 0.35 + (v.box === 'empty' ? 0.15 : 0);
    if (why > 0.3 && ctx.rng.chance(c01(why * (0.35 + P2.suspicion / 100 * 0.5 + P2.scheming / 100 * 0.2)))) return { to: c.m.id, kind: 'suspect' };
  }
  const hiding = shyOf(v, me) > 0;
  if (!hiding && c.tr >= 62 && ctx.rng.chance(0.12 + P2.warmth / 100 * 0.2 + P2.honesty / 100 * 0.1)) return { to: c.m.id, kind: 'share' };
  const want = (dangerOf(v, me) === 'safe' ? 0.15 : 0.4) + P2.scheming / 100 * 0.2 + P2.initiative / 100 * 0.15;
  return c.tr >= 50 && ctx.rng.chance(want) ? { to: c.m.id, kind: 'pact' } : null;
}

/** 密談を受けるか：中身ごとに。教え合うのは隠している物がある人ほど断る。疑うのは、自分もその人を疑っている時 */
export function lsAcceptTalk(v: LsView, ctx: AiCtx, from: CharId, kind: LsTalkKind, about?: CharId): boolean {
  if (kind === 'pact') return lsAcceptPact(v, ctx, from);
  const me = meOf(v);
  const P2 = ctx.personality;
  const tr = lsTrustOf(v, ctx, from);
  if (ctx.trueAllies?.includes(from) && kind === 'share') return true;
  if (kind === 'share') {
    const hiding = shyOf(v, me) > 0;
    const honestTo = ctx.honestTo?.includes(from);
    if (hiding && !honestTo) return ctx.rng.chance(c01(P2.honesty / 100 * 0.35 + (tr - 60) / 100));
    return tr + ctx.rng.gauss(0, ctx.noise * 6) >= 50 - P2.warmth / 100 * 10 + P2.scheming / 100 * 10;
  }
  // 疑う：相手より、疑われている人を信じていれば断る（その人が真同盟・正直に話す相手なら乗らない）
  if (!about || ctx.trueAllies?.includes(about) || ctx.honestTo?.includes(about)) return false;
  const t3 = lsTrustOf(v, ctx, about);
  return tr - t3 + ctx.rng.gauss(0, ctx.noise * 8) + P2.suspicion / 100 * 15 - P2.loyalty / 100 * 8 > 5;
}

/** 鍋を任せたくない人か：2回以上失敗していて、作った回の半分より多く失敗している（ふつうの失敗は 15%） */
export function lsDistrustCook(v: Pick<LsView, 'events'>, id: CharId): boolean {
  const r = lsCookRecord(v.events, id);
  return r.fails >= 2 && r.fails * 2 > r.cooks;
}

/** 調理の担当の札：手が空いている・面倒見がいい人は立候補。腹黒く欲の強い人も（つまみ食いのため）。そうでなければ、信頼する仲間を推すか見送る */
export function lsCookVote(v: LsView, ctx: AiCtx): 'vol' | 'pass' | CharId {
  const me = meOf(v);
  const P2 = ctx.personality;
  const others = mates(v).filter((m) => m.id !== me.id);
  const hungry = lsDanger({ ...me.g, w: 100, t: 100 }, me.room, v.stage) !== 'safe';
  const kind = P2.warmth / 100 * 0.35 + P2.initiative / 100 * 0.25 + P2.loyalty / 100 * 0.1;
  const sly = (P2.greed / 100) * (P2.scheming / 100) * (hungry ? 0.9 : 0.45);
  // 黒焦げのキッチン（12-25）：固形燃料を出すか、黙っておくか。だれかが空腹なら出しやすい
  if ((v.locks ?? []).includes('kitchen')) {
    const starving = mates(v).some((m) => projOf(v, m).f < 25);
    return ctx.rng.chance(c01(0.35 + kind * 0.6 + (starving ? 0.35 : 0) + (hungry ? 0.15 : 0) - P2.scheming / 100 * 0.15)) ? 'vol' : 'pass';
  }
  // 失敗したら自分のせいになる：仲間を信じていない時ほど引き受けたくない
  const avg = others.length ? others.reduce((n, o) => n + lsTrustOf(v, ctx, o.id), 0) / others.length : 50;
  const fear = (50 - avg) / 100 + P2.pride / 100 * 0.1;
  // 2回続けて焦がすような人には、もう鍋を任せない：失敗の多い仲間がいる時は、自分が作ると言い出し、推しもしない
  // （12-24：立候補して毎回わざと失敗する人に、だれも代わろうとせず、つまみ食いの分だけ得をし続けていた）
  const burnt = others.filter((o) => lsDistrustCook(v, o.id));
  const worry = burnt.length ? P.cookWorry * (0.7 + skill(ctx.stats.observation) * 0.6) : 0;
  // 断られた後の相談：まだ断っていない人は、だれかがやらないと食べられないので引き受けやすい。断った人は考えを変えにくい（12-25）
  const again = v.cookRound > 1 ? (me.cookNo ? -0.3 : 0.25) : 0;
  if (ctx.rng.chance(c01(kind + sly - fear + worry + again))) return 'vol';
  if (others.length && ctx.rng.chance(0.45 + P2.initiative / 100 * 0.3)) {
    // 推す相手：いちばん信頼している仲間（料理を任せられる）
    const to = others.filter((o) => !burnt.includes(o) && !o.cookNo).sort((a, b) => lsTrustOf(v, ctx, b.id) - lsTrustOf(v, ctx, a.id))[0];
    if (to) return to.id;
  }
  return 'pass';
}

/** 推されて受けるか：仲間を信じていれば受ける。欲・腹黒さが高く満腹が低い人は、つまみ食いの機会として受ける */
export function lsCookAccept(v: LsView, ctx: AiCtx): boolean {
  const me = meOf(v);
  const P2 = ctx.personality;
  const others = mates(v).filter((m) => m.id !== me.id);
  const avg = others.length ? others.reduce((n, o) => n + lsTrustOf(v, ctx, o.id), 0) / others.length : 50;
  const hungry = me.g.f < 45;
  const p = 0.65 + (avg - 50) / 100 + P2.warmth / 100 * 0.25 + P2.loyalty / 100 * 0.1 - P2.pride / 100 * 0.2 + (hungry ? (P2.greed / 100) * 0.3 : 0);
  return ctx.rng.chance(c01(p));
}

/**
 * わざと失敗するか（担当だけがつまみ食い +15、仲間の分は大きく減る）。
 * 鍋が小さいほど得（1個なら ふつう 25÷人数 より つまみ食いの方が多い）。危ない・欲・腹黒さ・仲間への不信で揺れ、道徳・素直・忠誠で止まる。
 */
/**
 * 段階③：傷んだ食材を混ぜる相手（持っている時だけ）。他チームから「落として」と頼まれて受けた相手を優先（頼んだ人への信頼で揺れる）、
 * 無ければ強い恨み（信頼 20 未満）がある策士だけ、まれに。真同盟・嘘をつかない相手には混ぜない。道徳が高いほどしない
 */
export function lsSpoilTarget(v: LsView, ctx: AiCtx): CharId | null {
  const me = meOf(v);
  if ((fixBag(v.bag).spoiled ?? 0) <= 0) return null;
  const P2 = ctx.personality;
  const others = mates(v).filter((m) => m.id !== me.id && !ctx.trueAllies?.includes(m.id) && !ctx.honestTo?.includes(m.id));
  if (!others.length) return null;
  const brake = P2.morality / 100 * 0.4 + P2.warmth / 100 * 0.15;
  const asked = v.calls.find((c) => c.to === me.id && c.stage === v.stage && c.kind === 'ask' && c.ask === 'drop' && c.res === 'yes' && others.some((o) => o.id === c.about));
  if (asked && ctx.rng.chance(c01(0.25 + lsTrustOf(v, ctx, asked.from) / 200 + P2.scheming / 300 - brake))) return asked.about!;
  const worst = others.map((o) => ({ o, tr: lsTrustOf(v, ctx, o.id) })).sort((a, b) => a.tr - b.tr)[0];
  // 外されている人（2対1の1）は、組んでいる2人のうち信じていない方へ。恨みの強い策士も
  const out = lsOutsider(v, ctx);
  if (worst && (worst.tr < 35 || out) && P2.scheming >= 45 && ctx.rng.chance(c01(0.4 + (out ? 0.15 : 0) + (P2.scheming - 45) / 120 - brake))) return worst.o.id;
  // 腹黒い人は、恨みが無くてもいちばん信じていない仲間へ（まれに）
  if (worst && P2.scheming >= 70 && ctx.rng.chance(c01(0.2 - brake / 2))) return worst.o.id;
  return null;
}
export function lsSabotage(v: LsView, ctx: AiCtx): boolean {
  const me = meOf(v);
  const P2 = ctx.personality;
  if (mates(v).some((m) => m.id !== me.id && (ctx.trueAllies?.includes(m.id) || ctx.honestTo?.includes(m.id)))) return false;
  const n = Math.max(1, mates(v).length);
  const per = (v.pot * A.value.cook) / n;
  const perFail = (v.pot * A.value.cookFail) / n + P.sneak;
  const gain = (perFail - per) / 15; // 自分の得（満腹）
  const loss = ((v.pot * (A.value.cook - A.value.cookFail)) / n) / 15; // 仲間1人あたりの損
  const others = mates(v).filter((m) => m.id !== me.id);
  const avg = others.length ? others.reduce((s, o) => s + lsTrustOf(v, ctx, o.id), 0) / others.length : 50;
  const danger = lsDanger({ ...me.g, w: 100, t: 100 }, me.room, v.stage);
  const t = gain * 0.35 - loss * 0.1
    + (danger === 'danger' ? 0.35 : danger === 'uneasy' ? 0.12 : -0.05)
    + P2.greed / 100 * 0.25 + P2.scheming / 100 * 0.25
    - P2.morality / 100 * 0.3 - P2.honesty / 100 * 0.15 - P2.loyalty / 100 * 0.15
    - (avg - 50) / 100 * 0.5;
  return ctx.rng.chance(c01(t));
}

/**
 * 行き先が重なった時に譲るか（2026-12-14 本人：重なったら話し合い）。
 * その部屋のゲージが相手より高いほど・相手を信頼しているほど譲りやすい。「前に譲った」と言われたら、本当に恩がある時だけ効く。
 * reason：相手の言い分（debt＝前に譲った・分けた、team＝チームのため、ask＝3人目の主人公から頼まれた、null＝何も言われていない）
 */
export function lsWillYield(v: LsView, ctx: AiCtx, other: CharId, room: LsDest, reason: 'debt' | 'team' | 'ask' | null): boolean {
  const me = meOf(v);
  const o = v.members.find((m) => m.id === other);
  if (!o) return false;
  const k = gaugeKey(room);
  const diff = k ? me.g[k] - o.g[k] : 0;
  if (dangerOf(v, me) === 'danger' && diff < 0) return false;
  const tr = lsTrustOf(v, ctx, other);
  const owed = v.events.some((e) => (e.kind === 'yielded' || e.kind === 'gave') && e.who === other && e.to === me.id);
  const P2 = ctx.personality;
  let p = 0.15 + diff / 60 + (tr - 50) / 120 + (P2.loyalty - 50) / 250 - (P2.greed - 50) / 250;
  if (reason === 'debt') p += owed ? 0.35 : -0.15;
  else if (reason === 'team') p += 0.05;
  else if (reason === 'ask') p += 0.1;
  return ctx.rng.chance(c01(p));
}
/** 譲った後に行く部屋：空いている部屋のうち、自分のゲージがいちばん低い所（無ければ残る） */
export function lsYieldDest(v: LsView, taken: LsDest[]): LsDest {
  const me = meOf(v);
  const pr = projOf(v, me);
  const free = GATHER.filter((r) => !taken.includes(r)).sort((a, b) => pr[gaugeKey(a)!] - pr[gaugeKey(b)!]);
  return free[0] ?? 'stay';
}
