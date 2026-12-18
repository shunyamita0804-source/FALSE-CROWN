/**
 * インサイト（DAY1）の休憩の小さな出来事（2026-12-18 本人）。
 *
 * 個別チャットを止めた（2026-12-16）ぶん薄くなった関係づくりを、休憩の対面の短い話で補う。
 * - 休憩ごとに NPC 1 人が主人公へ話しかけに来る（1 回 3〜4 往復まで）。
 * - その相手と、終わったお題で呼び出しのやり取り（答え・「だと思う」・1 文字・ヒント）があれば、まずその話。
 *   嘘があった時は、その話（問い詰め・気まずさ）だけで終わる。
 * - その後に人となりの話（さっきのお題で考えていたこと・仲間を信じていいか・順位の不安・疲れた・自分のこと）。
 *   やり取りが無い相手なら、最初から人となりの話。
 * - 主人公の返し方（乗る・流す・探る、嘘の話は 謝る/とぼける/開き直る・責める/水に流す/探る）で、相手の気持ちが少し動く。
 *   どう受け取るかはその人の性格で決まる（同じ人には同じ返しが同じように効く。相手を知るほど上手に話せる）。
 *
 * 呼び出しのやり取りそのものの信頼の動きは core/cin_help.ts（お題の答え合わせで済んでいる）。ここで動くのは返し方の分だけ。
 * 主人公への補正は無い：来る人は、やり取りの有無・仲・性格で決める（主人公を助ける向きには寄せない）。値は仮。
 */
import type { CharId, NpcId, Personality } from '../data/characters';
import { NPC_BY_ID } from '../data/characters';
import { cinLaneQuestion, isRight, type CinState } from '../matches/cin';
import { cinHelpsOf, topHelp, type CinHelp } from './cin_help';
import { adjustRel, rel } from './state';
import type { GameState, Relation } from './types';

/** 呼び出しのやり取りの話の種類 */
export type RestEx =
  /** 主人公が渡した物で助かった（cin.thx.<help.kind> のお礼） */
  | { kind: 'thx'; help: CinHelp }
  /** お互いに渡し合った */
  | { kind: 'mutual' }
  /** 相手が渡した物が当たった／1 文字・ヒント／外れた（相手の方から「役に立った？」） */
  | { kind: 'gaveHit' | 'gaveSmall' | 'gaveMiss'; help: CinHelp }
  /** 主人公が嘘を渡していた（相手が問い詰めに来る） */
  | { kind: 'heroLied'; help: CinHelp }
  /** 相手が主人公に嘘を渡していた（気まずさ・開き直り） */
  | { kind: 'theyLied'; help: CinHelp };

/** 人となりの話の題 */
export type RestTopic = 'idea' | 'trust' | 'worry' | 'tired' | 'self';
/** 人となりの話への返し方 */
export type RestReply = 'join' | 'pass' | 'probe';
/** 主人公が嘘を渡していた時の返し方 */
export type HeroLieReply = 'sorry' | 'deny' | 'bold';
/** 相手が嘘を渡していた時の返し方 */
export type TheyLieReply = 'blame' | 'forgive' | 'probe';

export interface RestPlan {
  npc: NpcId;
  qi: number;
  ex: RestEx | null;
  /** 嘘の話の時は人となりの話をしない（null） */
  topic: RestTopic | null;
  /** 題の差し込み（idea：考えていた言葉 text・お題 topic、trust：仲間の名前に使う人 who） */
  text?: string;
  who?: CharId;
}

/** 返し方の効き目（仮の値。相手 → 主人公の気持ち） */
export const CIN_REST = {
  join: { good: { like: 3 }, bad: { like: -1 } },
  pass: { good: { like: 2 }, bad: { like: -1 } },
  probe: { open: { like: 2, trust: 3 }, shut: { wary: 2 } },
  /** 仲間を疑う話に乗った：相手 → その仲間の信頼 */
  trustJoinThird: { trust: -3 },
  /** 探って心を開いてくれる仲の良さ（like） */
  probeLike: 40,
  heroLie: {
    sorry: { ok: { like: 2, wary: -3 }, ng: {} },
    deny: { ok: { trust: 4, wary: -3 }, ng: { wary: 4, like: -2 } },
    bold: { ok: { like: 1 }, ng: { like: -4, hostility: 3 } },
  },
  theyLie: {
    blame: { ok: { debt: 6 }, ng: { like: -3 } },
    forgive: { ok: { like: 4, debt: 4 }, ng: { like: 1 } },
    probe: { ok: { like: 2, trust: 2 }, ng: { wary: 2 } },
  },
} as const satisfies Record<string, unknown>;

type Delta = Partial<Pick<Relation, 'like' | 'trust' | 'wary' | 'debt' | 'hostility'>>;

const pers = (npc: CharId): Personality | null => (NPC_BY_ID[npc as NpcId]?.personality ?? null);
const num = (p: Personality | null, k: keyof Personality, d = 50) => (p?.[k] as number | undefined) ?? d;

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// ---------- 性格で決まる受け取り方（同じ人には同じ返しが同じように効く） ----------
/** 「乗る」（気持ちに寄り添う）を喜ぶ人：情が深いか、人を疑わない人 */
export const joinGood = (npc: CharId): boolean => num(pers(npc), 'warmth') >= 50 || num(pers(npc), 'suspicion') < 50;
/** 「流す」（さらっと切り替える）を心地よく感じる人：情が薄いか、損得で考える人 */
export const passGood = (npc: CharId): boolean => num(pers(npc), 'warmth') < 50 || num(pers(npc), 'rational') >= 70;
/** 「探る」で心を開く人：素直で疑い深すぎない人。ほかの人も、仲が良ければ（like 40 以上）開く */
export const probeOpens = (npc: CharId, like: number): boolean => (num(pers(npc), 'honesty') >= 60 && num(pers(npc), 'suspicion') < 80) || like >= CIN_REST.probeLike;
/** 主人公の嘘：謝られて許す人（情が深いか、道徳心が強い） */
export const sorryOk = (npc: CharId): boolean => num(pers(npc), 'warmth') >= 60 || num(pers(npc), 'morality') >= 70;
/** 主人公の嘘：「わざとじゃない」を信じる人（疑い深くない） */
export const denyOk = (npc: CharId): boolean => num(pers(npc), 'suspicion') < 60;
/** 主人公の嘘：「勝負だから」を認める人（損得で考える・自分も計算に入れる） */
export const boldOk = (npc: CharId): boolean => num(pers(npc), 'rational') >= 70 || num(pers(npc), 'scheming') >= 70;
/** 相手の嘘：責められて非を認める人（道徳心が強い） */
export const blameOk = (npc: CharId): boolean => num(pers(npc), 'morality') >= 60;
/** 相手の嘘：水に流されて恩に感じる人（情が深い） */
export const forgiveOk = (npc: CharId): boolean => num(pers(npc), 'warmth') >= 50;
/** 相手の嘘：「どうして？」に正直に話す人 */
export const lieProbeOk = (npc: CharId): boolean => num(pers(npc), 'honesty') >= 60;

// ---------- やり取りの話 ----------
/** 終わったお題 qi で、主人公と npc の間にあったやり取り（無ければ null）。嘘がいちばん先、次にお互い、お礼、相手から */
export function restExchange(S: CinState, qi: number, npc: CharId): RestEx | null {
  const hs = cinHelpsOf(S, qi);
  const out = hs.filter((x) => x.from === 'hero' && x.to === npc);
  const inn = hs.filter((x) => x.from === npc && x.to === 'hero');
  const lieOut = out.find((x) => x.kind === 'lie');
  if (lieOut) return { kind: 'heroLied', help: lieOut };
  const lieIn = inn.find((x) => x.kind === 'lie');
  if (lieIn) return { kind: 'theyLied', help: lieIn };
  if (out.length && inn.length) return { kind: 'mutual' };
  const o = topHelp(out);
  if (o) return { kind: 'thx', help: o };
  const i = topHelp(inn);
  if (!i) return null;
  return { kind: i.kind === 'answer' || i.kind === 'thinkHit' ? 'gaveHit' : i.kind === 'thinkMiss' ? 'gaveMiss' : 'gaveSmall', help: i };
}
const EX_RANK: RestEx['kind'][] = ['heroLied', 'theyLied', 'mutual', 'thx', 'gaveHit', 'gaveSmall', 'gaveMiss'];

// ---------- 誰が来るか ----------
/**
 * 休憩に話しかけに来る 1 人。やり取りのあった人が先（嘘の話がいちばん先）。無ければ、主人公への好意・情の深さ・自分から動く性格・
 * 同じチームかで選ぶ（前の休憩に来た人は来にくい）。嫌っている人は、やり取りが無ければ来ない。
 * came は、この試合でもう来た人
 */
export function restPick(game: GameState, S: CinState, qi: number, npcs: NpcId[], came: NpcId[] = []): NpcId | null {
  const alive = npcs.filter((id) => game.actors[id]?.alive && S.players.includes(id));
  const withEx = alive.map((id) => ({ id, ex: restExchange(S, qi, id) })).filter((x) => x.ex);
  if (withEx.length) {
    withEx.sort((a, b) => EX_RANK.indexOf(a.ex!.kind) - EX_RANK.indexOf(b.ex!.kind) || hash(`${a.id}:${qi}:rest`) - hash(`${b.id}:${qi}:rest`));
    return withEx[0].id;
  }
  const mine = S.team.hero;
  const scored = alive
    .map((id) => {
      const r = rel(game, id, 'hero');
      if (r.like < -20 || r.hostility >= 50) return null;
      const p = pers(id);
      const sc = r.like / 2 + num(p, 'warmth') / 5 + num(p, 'initiative') / 5 + (mine && S.team[id] === mine ? 10 : 0) - (came.includes(id) ? 40 : 0) + (hash(`${id}:${qi}:restPick`) % 21);
      return { id, sc };
    })
    .filter((x): x is { id: NpcId; sc: number } => !!x)
    .sort((a, b) => b.sc - a.sc);
  return scored[0]?.id ?? null;
}

// ---------- 人となりの話の題 ----------
/** その人が終わったお題で出して外れた案（最初の物） */
function missedIdea(S: CinState, qi: number, npc: CharId): string | null {
  for (const e of S.log) {
    if (e.q !== qi || e.who !== npc || e.kind !== 'propose' || !e.text) continue;
    if (!isRight(cinLaneQuestion(S, e.lane ?? 0, qi), e.text)) return e.text;
  }
  return null;
}
/** 同じチームの仲間で、いちばん信じきれていない人（主人公を除く。いなければ null） */
function doubtedMate(game: GameState, S: CinState, npc: CharId): CharId | null {
  const tm = S.teams.find((x) => x.members.includes(npc));
  const ms = (tm?.members ?? []).filter((m) => m !== npc && m !== 'hero' && game.actors[m]?.alive);
  if (!ms.length) return null;
  return [...ms].sort((a, b) => rel(game, npc, a).trust - rel(game, npc, b).trust || hash(`${a}`) - hash(`${b}`))[0];
}
/** 点の順位が下から 3 分の 1 に入っているか（奈落棟が近い不安） */
function lowRank(game: GameState, S: CinState, npc: CharId): boolean {
  const ps = S.players.filter((p) => game.actors[p]?.alive);
  const sorted = [...ps].sort((a, b) => (S.pts[a] ?? 0) - (S.pts[b] ?? 0));
  const i = sorted.indexOf(npc);
  return i >= 0 && i < Math.max(1, Math.floor(ps.length / 3)) && (S.pts[npc] ?? 0) < (S.pts[sorted[sorted.length - 1]] ?? 0);
}

/** 話せる題の中から 1 つ（この人と前に話した題・前の休憩の題は避ける） */
export function restTopic(game: GameState, S: CinState, qi: number, npc: CharId, used: RestTopic[] = [], last: RestTopic | null = null): { topic: RestTopic; text?: string; who?: CharId } {
  const can: { topic: RestTopic; text?: string; who?: CharId; w: number }[] = [];
  const idea = missedIdea(S, qi, npc);
  if (idea) can.push({ topic: 'idea', text: idea, w: 3 });
  const mate = doubtedMate(game, S, npc);
  if (mate && rel(game, npc, mate).trust < 60) can.push({ topic: 'trust', who: mate, w: 2 });
  if (lowRank(game, S, npc)) can.push({ topic: 'worry', w: 3 });
  can.push({ topic: 'tired', w: 1 }, { topic: 'self', w: 2 });
  const fresh = can.filter((c) => !used.includes(c.topic) && c.topic !== last);
  const pool = fresh.length ? fresh : can.filter((c) => !used.includes(c.topic)).length ? can.filter((c) => !used.includes(c.topic)) : can;
  const total = pool.reduce((a, c) => a + c.w, 0);
  let k = hash(`${npc}:${qi}:topic`) % total;
  for (const c of pool) { if (k < c.w) return { topic: c.topic, text: c.text, who: c.who }; k -= c.w; }
  return { topic: pool[0].topic };
}

/** 休憩の出来事の段取り（来る人と、話の順） */
export function restPlan(game: GameState, S: CinState, qi: number, npc: NpcId, used: RestTopic[] = [], last: RestTopic | null = null): RestPlan {
  const ex = restExchange(S, qi, npc);
  if (ex && (ex.kind === 'heroLied' || ex.kind === 'theyLied')) return { npc, qi, ex, topic: null };
  const tp = restTopic(game, S, qi, npc, used, last);
  return { npc, qi, ex, topic: tp.topic, text: tp.text, who: tp.who };
}

// ---------- 返し方の結果 ----------
export interface RestOutcome { good: boolean; d: Delta; third?: { who: CharId; d: Delta } }

/** 人となりの話への返しの結果（相手 → 主人公の気持ち。仲間を疑う話に乗ると、相手 → その仲間の信頼も下がる） */
export function replyOutcome(game: GameState, plan: RestPlan, reply: RestReply): RestOutcome {
  const npc = plan.npc;
  let out: RestOutcome;
  if (reply === 'join') out = joinGood(npc) ? { good: true, d: CIN_REST.join.good } : { good: false, d: CIN_REST.join.bad };
  else if (reply === 'pass') out = passGood(npc) ? { good: true, d: CIN_REST.pass.good } : { good: false, d: CIN_REST.pass.bad };
  else out = probeOpens(npc, rel(game, npc, 'hero').like) ? { good: true, d: CIN_REST.probe.open } : { good: false, d: CIN_REST.probe.shut };
  if (reply === 'join' && plan.topic === 'trust' && plan.who) out.third = { who: plan.who, d: CIN_REST.trustJoinThird };
  return out;
}
export function heroLieOutcome(npc: CharId, reply: HeroLieReply): RestOutcome {
  const ok = reply === 'sorry' ? sorryOk(npc) : reply === 'deny' ? denyOk(npc) : boldOk(npc);
  return { good: ok, d: CIN_REST.heroLie[reply][ok ? 'ok' : 'ng'] };
}
export function theyLieOutcome(npc: CharId, reply: TheyLieReply): RestOutcome {
  const ok = reply === 'blame' ? blameOk(npc) : reply === 'forgive' ? forgiveOk(npc) : lieProbeOk(npc);
  return { good: ok, d: CIN_REST.theyLie[reply][ok ? 'ok' : 'ng'] };
}

/** 結果を関係に残す */
export function applyRest(game: GameState, npc: CharId, o: RestOutcome): void {
  adjustRel(game, npc, 'hero', o.d);
  if (o.third && game.actors[o.third.who]) adjustRel(game, npc, o.third.who, o.third.d);
}

/**
 * 台詞の鍵（人ごとの束は src/data/persona/<id>.json の lines）。
 * 返しの受け取り方は性格で 1 つに決まるので、返事の文も人ごとに 1 つ（その人の受け取り方に合わせて書いてある）。
 * 探るだけは仲の良さで開く・閉じるが変わるので 2 つ（題ごとの開いた話と、閉じた一言）。
 * 性格の数値を変えて受け取り方が変わったら、その人の文も見直す（tests/cin_rest_1218.test.ts の表が落ちて知らせる）
 */
export const REST_KEYS = {
  ex: { mutual: 'cin.rest.ex.mutual', gaveHit: 'cin.rest.ex.gaveHit', gaveSmall: 'cin.rest.ex.gaveSmall', gaveMiss: 'cin.rest.ex.gaveMiss', theyLied: 'cin.rest.ex.theyLied' },
  open: (tp: RestTopic) => `cin.rest.p.${tp}`,
  reply: (r: 'join' | 'pass') => `cin.rest.re.${r}`,
  probe: (tp: RestTopic, open: boolean) => (open ? `cin.rest.probe.${tp}` : 'cin.rest.probe.shut'),
  heroLie: (r: HeroLieReply) => `cin.rest.hlie.${r}`,
  theyLie: (r: TheyLieReply) => `cin.rest.lied.${r}`,
};
/** 人ごとに書く族（全員そろっているかをテストが見る） */
export const REST_FAMILIES: string[] = [
  ...Object.values(REST_KEYS.ex),
  ...(['idea', 'trust', 'worry', 'tired', 'self'] as RestTopic[]).flatMap((tp) => [REST_KEYS.open(tp), REST_KEYS.probe(tp, true)]),
  REST_KEYS.probe('tired', false), REST_KEYS.reply('join'), REST_KEYS.reply('pass'),
  ...(['sorry', 'deny', 'bold'] as HeroLieReply[]).map(REST_KEYS.heroLie),
  ...(['blame', 'forgive', 'probe'] as TheyLieReply[]).map(REST_KEYS.theyLie),
];
