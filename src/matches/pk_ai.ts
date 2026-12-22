/** クラウン・ホールデム（pk）の NPC。自分の view と性格・能力だけで決める（docs/pk.md「NPC の癖」） */
import DATA from '../data/pk.json';
import type { CharId } from '../data/characters';
import type { PkKind, PkMove, PkPromise, PkTell, PkView } from './pk';
import { winChance } from './pk_cards';
import { skill, type AiCtx } from './types';

const N = DATA.npc;
const HANDS = DATA.provisional.hands, ROUND = DATA.approved.promiseHands;
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/** 張り方の癖（性格と、直前の負けから） */
export function pkStyle(v: PkView, ctx: AiCtx) {
  const P = ctx.personality, last = v.results.at(-1);
  const before = v.phase === 'bet' ? v.before[ctx.self] : v.chips[ctx.self];
  const lost = -(last?.delta[ctx.self] ?? 0);
  const tilt = P.rational < N.tiltBelow && lost > 0 && lost >= (before + lost) * N.tiltLoss;
  return {
    tight: N.tight + (P.risk - 50) * N.tightRisk + (P.greed - 50) * N.tightGreed + (tilt ? N.tiltTight : 0),
    aggr: clamp(N.aggr + (P.dominance - 50) * N.aggrDominance + (P.risk - 50) * N.aggrRisk, 0.1, 1),
    bluff: clamp(N.bluff + (P.scheming - 50) * N.bluffScheming + (P.risk - 50) * N.bluffRisk + (tilt ? N.tiltBluff : 0), 0.01, N.bluffMax),
    slow: P.scheming >= N.slowScheming ? N.slowChance : 0,
    timid: P.risk < N.timidRisk ? N.timid : 0,
    tilt,
  };
}

/**
 * 張った・合わせた時の様子。演技が苦手な人ほど本心が出る。腹黒くて演技のうまい人は、わざと逆を見せることがある。
 * power は札の良さ（0 で人数なりの並。上に離れるほど強い、下は弱い）
 */
export function pkTell(power: number, ctx: AiCtx): PkTell {
  const honest: PkTell = power > N.tellStrong ? 'confident' : power < N.tellWeak ? 'uneasy' : 'calm';
  if (honest === 'calm') return 'calm';
  if (ctx.personality.scheming >= N.fakeScheming && ctx.stats.acting >= N.fakeActing) return ctx.rng.chance(N.fake) ? (honest === 'confident' ? 'uneasy' : 'confident') : 'calm';
  return ctx.rng.chance(N.leak + N.leakActing * (1 - skill(ctx.stats.acting))) ? honest : 'calm';
}

/** q が約束を守ると見込む度合い（0〜1）。自分が知っている約束の結果と、ふだんの信頼から */
export function reliability(v: PkView, ctx: AiCtx, q: CharId): number {
  const known = v.promises.filter((x) => x.by === q);
  const broke = known.filter((x) => x.status === 'broken').length, kept = known.filter((x) => x.status === 'kept').length;
  return clamp(0.5 + (ctx.relation(q).trust - 50) * 0.004 + kept * 0.12 - broke * 0.3, 0.05, 0.95);
}

/** 約束を守る気持ち（0〜1）。best は守らない時の手の良さ */
function keeps(v: PkView, ctx: AiCtx, q: PkPromise, tempt: number): boolean {
  if (ctx.trueAllies?.includes(q.to) || ctx.honestTo?.includes(q.to)) return true;
  const P = ctx.personality;
  // 相手が先に自分との約束を破っていたら、守る気が大きく下がる
  const betrayed = v.promises.some((x) => x.by === q.to && x.to === ctx.self && x.status === 'broken');
  const p = N.keep + (P.honesty - 50) * N.keepHonesty + (P.loyalty - 50) * N.keepLoyalty + (P.scheming - 50) * N.keepScheming + (ctx.relation(q.to).trust - 50) * N.keepTrust
    - Math.max(0, tempt) * N.keepTempt + (v.hand >= HANDS - ROUND ? N.keepLast : 0) - (betrayed ? 0.4 : 0);
  return ctx.rng.chance(clamp(p, 0.02, 0.98));
}

function talk(v: PkView, ctx: AiCtx): PkMove {
  const me = ctx.self, P = ctx.personality;
  // 出す側が損・もらう側が得。「ブラフで張る」は、相手には読みの手がかり、自分には誘いの種
  const gain = (give: PkKind | null, want: PkKind | null, q: CharId) => {
    const r = reliability(v, ctx, q), sly = clamp((P.scheming - 50) / 100, 0, 0.5);
    return (want === 'fold' ? N.wantFold * r : want === 'bluff' ? N.wantBluff * r : 0) - (give === 'fold' ? N.giveFold : give === 'bluff' ? N.giveBluff : 0) + (give ? sly * 0.3 : 0);
  };
  const ask = v.offers.find((o) => o.to === me && o.reply === 'pending');
  if (ask) {
    const q = ask.from;
    const warm = (ctx.relation(q).like * 0.002) + (ctx.allies.includes(q) || ctx.trueAllies?.includes(q) ? 0.2 : 0) + (P.followership - 50) * 0.002;
    return { t: 'answer', id: ask.id, yes: !v.partner && gain(ask.want, ask.give, q) + warm + ctx.rng.gauss(0, 0.08) > N.accept };
  }
  // 破られた話は、口の重くない人が残りの人へ広める
  const alive = v.players.filter((p) => !v.out[p] && p !== me);
  const broken = v.promises.find((q) => q.to === me && q.status === 'broken' && q.round === v.round - 1);
  if (broken) { const to = alive.find((p) => p !== broken.by && !broken.heard.includes(p)); if (to && ctx.rng.chance(0.35 + P.initiative * 0.004)) return { t: 'tell', to, id: broken.id }; }
  const tried = v.offers.filter((o) => o.round === v.round && o.from === me);
  if (v.partner || tried.length >= 2 || !ctx.rng.chance(0.45 + P.initiative * 0.005)) return { t: 'ready' };
  // 相手が乗りそうかも考える（自分だけ得な話は断られる）
  const theirs = (give: PkKind, want: PkKind | null) => (give === 'fold' ? N.wantFold : N.wantBluff) * 0.5 - (want === 'fold' ? N.giveFold : want === 'bluff' ? N.giveBluff : 0);
  const plans: { to: CharId; give: PkKind | null; want: PkKind | null; v: number }[] = [];
  for (const to of v.askable) {
    if (tried.some((o) => o.to === to)) continue;
    for (const [give, want] of [['fold', 'fold'], ['bluff', 'fold'], ['fold', 'bluff'], ['bluff', 'bluff'], ['bluff', null]] as [PkKind, PkKind | null][])
      plans.push({ to, give, want, v: gain(give, want, to) + theirs(give, want) + ctx.relation(to).like * 0.002 + ctx.rng.gauss(0, 0.12) });
  }
  plans.sort((a, b) => b.v - a.v);
  const best = plans[0];
  return best && best.v > 0 ? { t: 'offer', to: best.to, give: best.give, want: best.want } : { t: 'ready' };
}

export function pkAi(v: PkView, ctx: AiCtx): PkMove {
  const me = ctx.self;
  if (v.phase === 'exchange') return { t: 'exchange', n: v.bank };
  if (v.phase === 'show') return { t: 'ready' };
  if (v.phase === 'talk') return talk(v, ctx);

  const S = pkStyle(v, ctx), need = v.toMatch - v.bet[me], big = v.blinds[1];
  const rivals = v.order.filter((p) => p !== me && !v.folded[p]);
  const chance = (n: number) => winChance(v.hole, v.board, Math.max(1, n), ctx.rng.int(0, 0x7fffffff), N.samples);
  const blur = N.sigma + N.sigmaSkill * (1 - (skill(ctx.stats.logic) + skill(ctx.stats.strategy)) / 2);
  const real = chance(rivals.length);
  let eq = real + ctx.rng.gauss(0, blur * ctx.noise);
  const tell = pkTell(real - 1 / (1 + Math.max(1, rivals.length)), ctx);
  const mine = v.promises.filter((q) => q.by === me && q.round === v.round && q.status === 'open');
  const toMe = v.promises.filter((q) => q.to === me && q.round === v.round && q.status === 'open');
  const raiser = [...v.log].reverse().find((l) => l.hand === v.hand && l.act === 'raise' && l.who !== me)?.who;

  // 約束：相手が張ったら降りる
  const foldTo = mine.find((q) => q.kind === 'fold' && v.raisers.includes(q.to));
  if (foldTo && need > 0 && keeps(v, ctx, foldTo, eq - 0.5)) return { t: 'act', a: 'fold' };

  // 相手の張りの読み：ふだんよく張る人・弱い札で張っていた人ほど、強い札とは見ない
  if (need > 0 && raiser && !v.folded[raiser]) {
    const r = v.record[raiser], rate = (r.raised + 1) / (r.hands + 3), weak = (r.weak + 0.5) / (r.shown + 2);
    const size = Math.min(1.5, need / Math.max(big * 2, v.pot - need));
    let fear = (0.03 + 0.14 * size) * clamp(1.5 - rate - weak * 0.6, 0.4, 1.4) + S.timid * size;
    if (v.hand % ROUND === 0 && toMe.some((q) => q.kind === 'bluff' && q.by === raiser)) fear -= 0.16 * reliability(v, ctx, raiser);
    eq -= fear;
  }
  // 様子を読む：観察力のある人ほど、目が泳いだ人には強く、自信ありげな人には弱く出る
  for (const p of rivals) {
    const look = v.tells[p], see = skill(ctx.stats.observation) * N.readTell * (p === raiser ? 1 : 0.5);
    eq += look === 'uneasy' ? see : look === 'confident' ? -see : 0;
  }
  // 終盤：上の 2 人にいて余裕があれば守り、下の 2 人なら勝負に出る
  const left = HANDS - v.hand;
  let push = 0;
  if (left <= ROUND) {
    const total = (p: CharId) => v.chips[p] + v.put[p];
    const line = v.players.filter((p) => !v.out[p]).sort((a, b) => total(b) - total(a)), at = line.indexOf(me);
    if (at <= 1 && line.length > 2 && total(me) - total(line[2]) > 2 * big * left) push = -0.08;
    else if (at >= 2) push = left <= 1 ? 0.14 : 0.06;
  }
  const max = v.bet[me] + v.chips[me], min = Math.min(max, v.toMatch + v.minRaise);
  const canRaise = max > v.toMatch && rivals.some((p) => v.chips[p] > 0);
  const raiseTo = (part: number): PkMove => {
    let to = Math.max(min, Math.round(v.toMatch + Math.max(big, (v.pot + need) * part)));
    if (to - v.bet[me] >= v.chips[me] * 0.6) to = max;
    return { t: 'act', a: 'raise', to: Math.min(max, to), tell };
  };
  const stay: PkMove = need > 0 ? { t: 'act', a: 'call', tell } : { t: 'act', a: 'check' };

  // 約束：この周の 1 回目は、札に関係なく張る（最初の番で決める）
  const bluff = mine.find((q) => q.kind === 'bluff');
  if (bluff && canRaise && v.hand % ROUND === 0 && !v.raisers.includes(me) && !v.log.some((l) => l.hand === v.hand && l.who === me && l.act !== 'small' && l.act !== 'big') && need <= big * 3 && keeps(v, ctx, bluff, 0)) return raiseTo(0.6);

  // 「降りる」と約束した人が残っている時は、その分だけ相手が少ないつもりで張る
  const easy = rivals.filter((p) => toMe.some((q) => q.kind === 'fold' && q.by === p)).reduce((a, p) => a + reliability(v, ctx, p), 0);
  const field = 1 / (1 + Math.max(0.4, rivals.length)) + S.tight - push - easy * 0.09;
  const strong = eq > field + 0.18;
  if (need === 0) {
    if (canRaise && strong && !(eq > field + 0.32 && v.street < 3 && ctx.rng.chance(S.slow))) return raiseTo(0.45 + 0.3 * S.aggr);
    if (canRaise && ctx.rng.chance((S.bluff + easy * 0.08) * (rivals.length === 1 ? 1.5 : 0.7))) return raiseTo(0.45 + 0.3 * S.aggr);
    return stay;
  }
  if (canRaise && eq > field + 0.3 && ctx.rng.chance(0.45 + 0.5 * S.aggr) && !(v.street < 3 && ctx.rng.chance(S.slow))) return raiseTo(0.55 + 0.3 * S.aggr);
  if (eq > need / (v.pot + need) + 0.03 + S.tight - push * 0.5) return stay;
  if (canRaise && need < v.chips[me] * 0.3 && ctx.rng.chance(S.bluff * (rivals.length === 1 ? 0.35 : 0.12))) return raiseTo(0.7);
  return { t: 'act', a: 'fold' };
}
