/** クラウン・ホールデム（pk）の NPC。自分の view と性格・能力だけで決める（docs/pk.md「NPC の癖」） */
import DATA from '../data/pk.json';
import type { CharId } from '../data/characters';
import { pkTopics } from './pk';
import type { PkAsk, PkKind, PkMove, PkPromise, PkTell, PkView } from './pk';
import { catOf, handValue, winChance } from './pk_cards';
import { readRival, staysWith, trials, worth } from './pk_read';
import { diffOf } from './fin_util';
import { skill, type AiCtx } from './types';

const N = DATA.npc;
const HANDS = DATA.provisional.hands, ROUND = DATA.approved.promiseHands;
/** 難易度で変わるのは NPC の腕だけ：見積もりのぶれ・弱い札で付き合う甘さ・強い札での押し・癖の出やすさ・相手の様子の読み */
const level = (ctx: AiCtx) => N.level[diffOf(ctx, 'pk')];
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/** 賭け方の癖（性格と、直前の負けから） */
export function pkStyle(v: PkView, ctx: AiCtx) {
  const P = ctx.personality, last = v.results.at(-1), L = level(ctx);
  const before = v.phase === 'bet' ? v.before[ctx.self] : v.chips[ctx.self];
  const lost = -(last?.delta[ctx.self] ?? 0);
  const tilt = P.rational < N.tiltBelow && lost > 0 && lost >= (before + lost) * N.tiltLoss;
  return {
    // 小さく賭けられた時に、つい付き合う甘さ
    loose: N.loose + L.loose + (P.risk - 50) * N.looseRisk + (P.greed - 50) * N.looseGreed + (tilt ? N.tiltLoose : 0),
    // 残る順位を守る気持ち（0＝チップの数だけで決める、1＝上の 2 人に残る見込みだけで決める）
    safe: clamp(N.safe + L.safe - (P.risk - 50) * N.safeRisk - (tilt ? N.tiltSafe : 0), 0, N.safeMax),
    aggr: clamp((N.aggr + (P.dominance - 50) * N.aggrDominance + (P.risk - 50) * N.aggrRisk) * L.aggr, 0.1, 1),
    bluff: clamp(N.bluff + (P.scheming - 50) * N.bluffScheming + (P.risk - 50) * N.bluffRisk + (tilt ? N.tiltBluff : 0), 0.01, N.bluffMax),
    slow: P.scheming >= N.slowScheming ? N.slowChance : 0,
    timid: P.risk < N.timidRisk ? N.timid : 0,
    tilt,
  };
}

/**
 * 賭けた・合わせた時の様子。演技が苦手な人ほど本心が出る。腹黒くて演技のうまい人は、わざと逆を見せることがある。
 * uneasy は、画面では人ごとの「弱い札で賭けた時に出やすい言い回し」になる（data/pk_lines.json の habit）。
 * power は札の良さ（0 で人数なりの並。上に離れるほど強い、下は弱い）
 */
export function pkTell(power: number, ctx: AiCtx, street = 1, made = false): PkTell {
  // 手札だけの時は、よほど弱い札でなければ弱いとは感じない。場の札が開いた後は、手札で何も出来ていない時だけ弱い
  const weak = street === 0 ? power < N.tellWeak0 : !made && power < N.tellWeak;
  const honest: PkTell = power > N.tellStrong ? 'confident' : weak ? 'uneasy' : 'calm';
  // 癖の言い回しは、弱くない時にもたまに出る（聞いただけで決めつけられない）
  if (honest !== 'uneasy' && ctx.rng.chance(N.misfire)) return 'uneasy';
  if (honest === 'calm') return 'calm';
  if (ctx.personality.scheming >= N.fakeScheming && ctx.stats.acting >= N.fakeActing && ctx.rng.chance(N.fake)) return honest === 'confident' ? 'uneasy' : 'confident';
  // 手札だけの時は、まだ気持ちが動かない。後の段ほど賭けが大きく、隠しにくい
  return ctx.rng.chance(((N.leak + N.leakActing * (1 - skill(ctx.stats.acting))) * (street ? 1 : N.leakEarly) + street * N.leakStreet) * level(ctx).leak) ? honest : 'calm';
}

/** q が約束を守ると見込む度合い（0〜1）。自分が知っている約束の結果と、ふだんの信頼から */
export function reliability(v: PkView, ctx: AiCtx, q: CharId): number {
  const known = v.promises.filter((x) => x.by === q);
  const broke = known.filter((x) => x.status === 'broken').length, kept = known.filter((x) => x.status === 'kept').length;
  return clamp(0.5 + (ctx.relation(q).trust - 50) * 0.004 + kept * 0.12 - broke * 0.3, 0.05, 0.95);
}

/**
 * 声をかけられた時の答えを、どれだけ真に受けるか（-0.5〜1）。札が見えた勝負で、言ったとおりだったか・逆だったかを数える。
 * 逆ばかり言う人の言葉は、裏返しに読む
 */
export function credit(v: PkView, p: CharId): number {
  let c = N.credit;
  for (const a of (v.asks ?? []) as PkAsk[]) {
    if (a.to !== p || !a.reply || a.reply === 'calm') continue;
    const r = v.results.find((x) => x.hand === a.hand), sh = r?.shown[p];
    if (!r || !sh) continue;
    const weak = catOf(handValue([...sh, ...r.board])) === catOf(handValue(r.board));
    c += weak === (a.reply === 'uneasy') ? 0.2 : -0.35;
  }
  return clamp(c, -0.5, 1);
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

/** 約束の値打ち：出す側が損・もらう側が得。「ブラフで賭ける」は、相手には読みの手がかり、自分には誘いの種 */
function gainOf(v: PkView, ctx: AiCtx, give: PkKind | null, want: PkKind | null, q: CharId): number {
  const r = reliability(v, ctx, q), sly = clamp((ctx.personality.scheming - 50) / 100, 0, 0.5);
  return (want === 'fold' ? N.wantFold * r : want === 'bluff' ? N.wantBluff * r : 0) - (give === 'fold' ? N.giveFold : give === 'bluff' ? N.giveBluff : 0) + (give ? sly * 0.3 : 0);
}
const warmTo = (ctx: AiCtx, q: CharId) => (ctx.relation(q).like * 0.002) + (ctx.allies.includes(q) || ctx.trueAllies?.includes(q) ? 0.2 : 0) + (ctx.personality.followership - 50) * 0.002;

/** 差し向かい（8 回目の後）：気になった手を1つ聞く・組まないかと持ちかける。聞かれた事には、人柄しだいで嘘もつく */
function faceMove(v: PkView, ctx: AiCtx): PkMove {
  const F = N.face, me = ctx.self, Q = ctx.personality, q = v.mate;
  const ask = v.faces.find((f) => f.to === me && !f.say);
  if (ask) {
    const real = ask.strong ? 'strong' as const : 'weak' as const;
    if (ctx.trueAllies?.includes(ask.from) || ctx.honestTo?.includes(ask.from)) return { t: 'say', id: ask.id, say: real };
    if (ctx.rng.chance(clamp(F.hide - (ctx.relation(ask.from).like - 20) * 0.002, 0.02, 0.4))) return { t: 'say', id: ask.id, say: 'hide' };
    // 賭けで降ろした手は、強かったと言いたい。降りた手は、弱かったと言っておく方が無難
    const vain = ask.kind === 'steal' && !ask.strong ? 0.12 : ask.kind === 'fold' && ask.strong ? 0.05 : -0.1;
    const lie = ctx.rng.chance(clamp(F.lie + vain + (Q.scheming - 50) * F.lieScheming - (Q.honesty - 50) * F.lieHonesty - (ctx.relation(ask.from).trust - 50) * 0.003, 0.03, 0.85));
    return { t: 'say', id: ask.id, say: lie ? (real === 'strong' ? 'weak' : 'strong') : real };
  }
  const pact = v.pacts.find((x) => x.to === me && x.reply === 'pending');
  if (pact) return { t: 'pactAnswer', id: pact.id, yes: !v.pacts.some((x) => x.reply === 'yes') && gainOf(v, ctx, 'fold', 'fold', pact.from) + warmTo(ctx, pact.from) + ctx.rng.gauss(0, 0.08) > F.pact };
  if (!q || v.ready[me]) return { t: 'ready' };
  const topics = pkTopics(v, q);
  if (topics.length && !v.faces.some((f) => f.from === me && f.to === q) && ctx.rng.chance(F.ask)) return { t: 'question', hand: topics[0].hand };
  // 組む話は、残っている中でいちばん信じている人にだけ
  const free = !v.pacts.some((x) => x.reply === 'yes' || [x.from, x.to].includes(q)), rest = v.players.filter((p) => p !== me && !v.out[p]);
  const best = [...rest].sort((a, b) => ctx.relation(b).trust + ctx.relation(b).like - ctx.relation(a).trust - ctx.relation(a).like)[0];
  if (free && rest.length > 1 && best === q && ctx.rng.chance(clamp(F.offer + Q.initiative * 0.003, 0, 0.7)) && gainOf(v, ctx, 'fold', 'fold', q) + warmTo(ctx, q) > F.pact) return { t: 'pact' };
  return { t: 'ready' };
}

function talk(v: PkView, ctx: AiCtx): PkMove {
  const me = ctx.self, P = ctx.personality;
  const gain = (give: PkKind | null, want: PkKind | null, q: CharId) => gainOf(v, ctx, give, want, q);
  const ask = v.offers.find((o) => o.to === me && o.reply === 'pending');
  if (ask) {
    const q = ask.from;
    const warm = warmTo(ctx, q);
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
  if (v.phase === 'face') return faceMove(v, ctx);
  if (v.phase === 'talk') return talk(v, ctx);

  const S = pkStyle(v, ctx), L = level(ctx), need = v.toMatch - v.bet[me], big = v.blinds[1], stack = v.chips[me];
  const rivals = v.order.filter((p) => p !== me && !v.folded[p]);
  // 自分の札の手応え（相手の読みは入れない。様子に出る本心は、これで決まる）
  const par = 1 / (1 + rivals.length), feel = winChance(v.hole, v.board, Math.max(1, rivals.length), ctx.rng.int(0, 0x7fffffff), N.samples) - par;
  const tell = pkTell(feel, ctx, v.street, v.board.length > 0 && catOf(handValue([...v.hole, ...v.board])) > catOf(handValue(v.board)));
  // 声をかけられた：答えに本心が出るかどうか
  const asked = v.asks?.at(-1);
  if (asked && asked.reply === undefined) return { t: 'reply', tell };
  const mine = v.promises.filter((q) => q.by === me && q.round === v.round && q.status === 'open');
  const toMe = v.promises.filter((q) => q.to === me && q.round === v.round && q.status === 'open');
  const raiser = [...v.log].reverse().find((l) => l.hand === v.hand && l.act === 'raise' && l.who !== me)?.who;

  // 相手ごとに、ここまでの打ち方・様子・約束から、持っていそうな札を見積もる
  const pay = Math.min(need, stack), size = need > 0 ? Math.min(1, pay / Math.max(big, stack)) : 0;
  const seen = rivals.map((p) => {
    // 主人公は、声をかけられて答えた時だけ様子が残る。その言葉は、これまでの当たり外れで重さを変える
    const look = v.tells[p], see = skill(ctx.stats.observation) * N.readTell * L.read * ((v.asks ?? []).some((a) => a.to === p && a.hand === v.hand && a.reply) ? credit(v, p) : 1);
    let lean = look === 'uneasy' ? see : look === 'confident' ? -see : 0;
    if (p === raiser) {
      lean -= S.timid * size;
      if (v.hand % ROUND === 0 && toMe.some((q) => q.kind === 'bluff' && q.by === p)) lean += N.readBluff * reliability(v, ctx, p);
    }
    // 差し向かいで聞いた話は、信用の分だけ、相手の打ち方の見方に入れる
    return readRival(v, p, ctx.rng, lean, size, v.faces?.length ? clamp(reliability(v, ctx, p), 0, 1) : 0);
  });
  const runs = trials(v, seen, ctx.rng, N.trials);
  // 見積もりのぶれ（腕と難易度）。1 回の判断のあいだは、同じ向きにずれる
  const blur = Math.max(0, N.sigma + L.blur + N.sigmaSkill * (1 - (skill(ctx.stats.logic) + skill(ctx.stats.strategy)) / 2));
  // 勝ちか負けがほとんど決まっている札は、見誤らない（五分に近いほど、ぶれが大きい）
  const clear = runs.reduce((a, r) => { const top = Math.max(...r.vals); return a + (r.mine > top ? 1 : r.mine === top ? 0.5 : 0); }, 0) / Math.max(1, runs.length);
  const off = ctx.rng.gauss(0, blur * ctx.noise) * 4 * clear * (1 - clear);

  // チップの並びの値打ちで、手を比べる
  const seats = [me, ...v.players.filter((p) => p !== me && !v.out[p])], now = seats.map((p) => v.chips[p]), at = rivals.map((p) => seats.indexOf(p)), left = HANDS - v.hand;
  const sure = clamp((0.35 + 0.65 * skill(ctx.stats.strategy)) * L.last, 0, 1);
  const value = (st: number[]) => worth(st, 0, left, S.safe, sure);
  const hold = raiser && !v.folded[raiser] ? seats.indexOf(raiser) : at[0];
  const base = [...now]; base[hold] += v.pot;
  const fold = value(base), take = [...now]; take[0] += v.pot;
  // いまの場のチップの値打ち（性格の好みや迷いは、これを物差しにする）
  const unit = Math.max(1e-4, value(take) - fold);
  /** 自分が add 枚足して、stays の相手だけが残った時の、見込みの値打ち */
  const outcome = (add: number, reach: number, stay: (i: number, q: number) => boolean, slip: number) => {
    let sum = 0;
    for (const r of runs) {
      let best = 0, same = 0, who = -1, most = 0; const st = [...now];
      let gain = v.pot;
      for (let i = 0; i < rivals.length; i++) {
        if (!stay(i, r.q[i])) continue;
        const c = clamp(reach - v.bet[rivals[i]], 0, v.chips[rivals[i]]);
        st[at[i]] -= c; gain += c; most = Math.max(most, v.bet[rivals[i]] + c);
        if (r.vals[i] > best) { best = r.vals[i]; same = 1; who = i; } else if (r.vals[i] === best) same++;
      }
      if (who < 0) { sum += value(take); continue; }
      const real = Math.min(add, Math.max(0, most - v.bet[me]));
      st[0] -= real; gain += real;
      const win = [...st], lose = [...st]; win[0] += gain; lose[at[who]] += gain;
      const share = r.mine > best ? 1 : r.mine === best ? 1 / (1 + same) : 0, a = value(win), b = value(lose);
      sum += b + (a - b) * (share + slip);
    }
    return sum / runs.length;
  };
  const taste = (x: number) => x * unit;
  const jitter = (part = 1) => ctx.rng.gauss(0, N.waver * L.waver * ctx.noise) * unit * part;
  // 場に比べてわずかな枚数なら、迷わない
  const cheap = clamp((3 * pay) / Math.max(1, v.pot), 0, 1);

  // 約束：相手が賭けたら降りる
  const foldTo = mine.find((q) => q.kind === 'fold' && v.raisers.includes(q.to));
  // 受ける：まだ段が残っている間は、この先も賭けられるので少し低く見る
  const deep = stack > pay && v.street < 3 && rivals.some((p) => v.chips[p] > 0) ? N.ahead * (3 - v.street) * (1 + size * N.aheadSize) * cheap : 0;
  const stayEv = need > 0 ? outcome(pay, v.toMatch, (i) => v.bet[rivals[i]] >= v.toMatch || v.chips[rivals[i]] === 0 || rivals.length === 1, off - deep + S.loose * (1 - size) - (size > 0.5 ? S.timid : 0)) + jitter(cheap) : outcome(0, v.toMatch, () => true, off);
  if (foldTo && need > 0 && keeps(v, ctx, foldTo, (stayEv - fold) / unit * 0.3)) return { t: 'act', a: 'fold' };

  const max = v.bet[me] + stack, min = Math.min(max, v.toMatch + v.minRaise);
  const canRaise = max > v.toMatch && rivals.some((p) => v.chips[p] > 0);
  const stay: PkMove = need > 0 ? { t: 'act', a: 'call', tell } : { t: 'act', a: 'check' };
  const reach = (part: number) => { const to = Math.max(min, Math.round(v.toMatch + Math.max(big, (v.pot + need) * part))); return to - v.bet[me] >= stack * N.commit ? max : Math.min(max, to); };

  // 約束：この周の 1 回目は、札に関係なく賭ける（最初の番で決める）
  const bluff = mine.find((q) => q.kind === 'bluff');
  if (bluff && canRaise && v.hand % ROUND === 0 && !v.raisers.includes(me) && !v.log.some((l) => l.hand === v.hand && l.who === me && l.act !== 'small' && l.act !== 'big') && need <= big * 3 && keeps(v, ctx, bluff, 0)) return { t: 'act', a: 'raise', to: reach(0.6), tell };

  // 賭ける額を 3 とおり比べる。降りてくれる見込み（相手の癖・約束）と、受けられた時の勝ち目の両方で決まる
  let best: { to: number; v: number } | null = null;
  if (canRaise) {
    // 場に対して持ちチップが多すぎる間は、全部は賭けない（度胸のある人は、たまにやる）
    const all = stack <= (v.pot + need) * N.allinPot || ctx.rng.chance(Math.max(0, S.aggr - 0.5) * N.allinWild);
    for (const to of new Set([reach(N.sizes[0]), reach(N.sizes[1]), ...(all ? [max] : [])])) {
      const part = seen.map((r) => {
        const c = Math.min(to - v.bet[r.id], v.chips[r.id]), give = toMe.some((q) => q.kind === 'fold' && q.by === r.id) ? reliability(v, ctx, r.id) : 0;
        return c <= 0 ? 1 : staysWith(r, v.street, c / Math.max(1, v.pot + to - v.bet[me])) * (1 - give * 0.7);
      });
      const weak = feel < 0;
      const ev = outcome(to - v.bet[me], to, (i, q) => q < part[i], off - (to < max ? deep * 0.5 : 0)) + taste((S.aggr - 0.5) * N.push + (weak ? (S.bluff - N.bluff) * N.sly - (v.street ? 0 : N.shy) : 0) - (v.street ? 0 : N.preShy + L.shy) - (to === max ? N.allinShy * clamp((to - v.bet[me]) / Math.max(big, v.pot) - 1, 0, 2) : 0)) + jitter();
      if (!best || ev > best.v) best = { to, v: ev };
    }
  }
  const other = need > 0 ? Math.max(stayEv, fold) : stayEv;
  const sneak = !!best && feel > 0.3 && v.street < 3 && ctx.rng.chance(S.slow);
  if (best && !sneak && best.v > other) return { t: 'act', a: 'raise', to: best.to, tell };
  if (need === 0) return stay;
  // 迷う時は、賭けた人に声をかけてから決める
  if (raiser && !v.folded[raiser] && need >= big && Math.abs(stayEv - fold) < unit * 0.25 && !(v.asks ?? []).some((a) => a.hand === v.hand && a.from === me) && ctx.rng.chance(N.ask + ctx.personality.initiative * 0.003)) return { t: 'ask', to: raiser };
  return stayEv > fold ? stay : { t: 'act', a: 'fold' };
}
