/**
 * ゲームホールでの NPC どうしの立ち話（本人の決定 2026-12-03）。
 *
 * - 待機の間（DAY1 のパズル後）と、競技の休憩の間（インサイトの問題と問題の間）に、
 *   （チームの無い時の話題は、説明の前か後かで変える：chatMoment）NPC がホールを歩いて
 *   チームの仲間や別のチームの人に話しかける。ふつうの話は、頭の上に短い一言（聞いた側が少し遅れて返す）。
 * - 密約は中身を出さない。2 人が顔を寄せて「…」だけ。何か取引したことは分かるが、中身は分からない。
 * - ただし「…」が密約の時だけだと、すぐに見抜けてしまう（本人の指摘）。ただの内緒話でも「…」を出す（WHISPER_FAKE）。
 *   内緒話の出やすさは人による（腹黒い人・自立志向の人ほど、人前で声を落とす）。
 * - 返事は、聞かれた人の本心（関係の値）で変わる。人の評判を聞く話（「〇〇のこと、どう思う？」）は、
 *   近くで聞いた主人公の判断材料になる。
 *
 * 描画から独立（文言は i18n の chat.*、話す人ごとの言い回しは locales/ja/npc_lines.json。tests/chatter.test.ts）。
 */
import { tn } from './speech';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { aliveIds, rel, shortName } from '../core/state';
import type { Rng } from '../core/rng';
import type { GameState } from '../core/types';

/** 返事を出しておく時間（ミリ秒、simTime）と、返事までの間（言った側の一言はこの間だけ出す） */
export const SAY_MS = 3400;
export const REPLY_AFTER = 2400;

/** ただの内緒話（密約ではない「…」）になる割合の基準。人の性格で上下する */
export const WHISPER_FAKE = 0.22;

export type ChatTopic = 'teamPlan' | 'teamLast' | 'otherHow' | 'about' | 'waitMatch' | 'waitPuzzle' | 'teamOthers' | 'pledge' | 'rulesGot' | 'rulesFit' | 'teamDraw' | 'todayMatch' | 'teamStart' | 'otherStart';

/**
 * チームの無い立ち話は、いつの話かで話題を変える（本人の実機の指摘 2026-12-04：
 * 競技の説明を聞いた後のホールで「クラウン・マッチ、何やるんだろうね」が出ていておかしい）。
 * - before：その日のクラウン・マッチの説明の前（DAY1 の待機・朝の合流タイム）。何をやるのか・パズルの話（パズルは DAY1 だけ）
 * - rules：説明を聞いた後（作戦時間・競技の準備やくじ引きの間）。説明が分かったか・得意そうか・誰と組むか（チームを引く競技だけ）
 * - after：その日のクラウン・マッチの後。今日の試合の話
 */
export type ChatMoment = 'before' | 'rules' | 'after';

export function chatMoment(s: Pick<GameState, 'phase'>): ChatMoment {
  switch (s.phase) {
    case 'prologue':
    case 'morning':
    case 'gather':
      return 'before';
    case 'rules':
    case 'strategy':
    case 'main':
      return 'rules';
    default:
      return 'after';
  }
}

/** チームを引いて分ける競技（説明の後、チームが決まる前の立ち話で「誰と組むか」を話す） */
const DRAWS_TEAMS = new Set(['cin']);

function momentTopics(s: GameState): ChatTopic[] {
  const m = chatMoment(s);
  if (m === 'before') return s.day === 1 ? ['waitMatch', 'waitPuzzle'] : ['waitMatch'];
  if (m === 'rules') return s.match && DRAWS_TEAMS.has(s.match.id) ? ['rulesGot', 'rulesFit', 'teamDraw'] : ['rulesGot', 'rulesFit'];
  return ['todayMatch'];
}

export interface ChatLines { a: string; b: string; topic: ChatTopic; about?: CharId }

/** 内緒話にするか（密約ではない時）。腹黒い人・自立志向の人ほど声を落とす */
export function fakeWhisper(_s: GameState, a: CharId, rng: Rng): boolean {
  const p = NPC_BY_ID[a as NpcId]?.personality;
  if (!p) return false;
  const k = WHISPER_FAKE + (p.scheming - 50) / 400 + (p.independence - 50) / 500;
  return rng.chance(Math.max(0.08, Math.min(0.45, k)));
}

/** 聞かれた人が打ち解けているか（返事が素直になるか） */
const warmTo = (s: GameState, b: CharId, a: CharId): boolean => {
  const r = rel(s, b, a);
  const p = NPC_BY_ID[b as NpcId]?.personality;
  return r.like + r.trust >= 85 && (p?.independence ?? 50) < 85;
};

/** 人の評判の返事（聞かれた人の、その人への信頼で） */
function aboutReply(s: GameState, b: CharId, x: CharId): string {
  const tr = rel(s, b, x).trust;
  return tn(tr >= 60 ? 'chat.about.good' : tr <= 35 ? 'chat.about.bad' : 'chat.about.unsure', b, { name: shortName(s, x) });
}

/**
 * 立ち話の一言と返事を決める。
 * @param team チームのある競技なら、2 人のチーム（同じなら仲間どうしの話、違えば探りの話）。start：まだ 1 問も始まっていない（「さっきの判定」「次は慎重に」を言わない）
 */
export function chatLines(s: GameState, a: CharId, b: CharId, rng: Rng, team?: { a?: string; b?: string; start?: boolean }): ChatLines {
  const others = aliveIds(s).filter((x) => x !== a && x !== b);
  const about = others.length ? rng.pick(others) : undefined;
  const warm = warmTo(s, b, a);
  // 評判を聞く話（4 回に 1 回ほど）
  if (about && rng.chance(0.28)) {
    return { a: tn('chat.about.q', a, { name: shortName(s, about) }), b: warm ? aboutReply(s, b, about) : tn('chat.about.dodge', b), topic: 'about', about };
  }
  if (team?.a && team.b) {
    if (team.start) {
      const topic: ChatTopic = team.a === team.b ? 'teamStart' : 'otherStart';
      return { a: tn(`chat.${topic}.q`, a, { team: team.b }), b: tn(`chat.${topic}.${warm ? 'warm' : 'cold'}`, b), topic };
    }
    if (team.a === team.b) {
      const topic: ChatTopic = rng.pick(['teamPlan', 'teamLast', 'teamOthers'] as const);
      return { a: tn(`chat.${topic}.q`, a), b: tn(`chat.${topic}.${warm ? 'warm' : 'cold'}`, b), topic };
    }
    return { a: tn('chat.otherHow.q', a, { team: team.b }), b: tn(`chat.otherHow.${warm ? 'warm' : 'cold'}`, b), topic: 'otherHow' };
  }
  const topic: ChatTopic = rng.pick(momentTopics(s));
  return { a: tn(`chat.${topic}.q`, a), b: tn(`chat.${topic}.${warm ? 'warm' : 'cold'}`, b), topic };
}

/** 「次は協力しよう」の約束が成った時の一言（緩い約束は人前で言う。中身のある約束は whisper） */
export function pledgeLines(a: CharId, b: CharId): ChatLines {
  return { a: tn('chat.pledge.q', a), b: tn('chat.pledge.a', b), topic: 'pledge' };
}

/** 2 人の頭の上に一言と返事を出す（返事は少し遅れて） */
export function sayLines(s: GameState, a: CharId, b: CharId, l: ChatLines): void {
  const A = s.actors[a];
  const B = s.actors[b];
  // 並んで立つ 2 人の吹き出しが横に重ならないよう、返事が出る時に言った側の一言を消す
  if (A) A.bubble = { text: l.a, until: s.simTime + REPLY_AFTER };
  if (B) B.bubble = { text: l.b, from: s.simTime + REPLY_AFTER, until: s.simTime + REPLY_AFTER + SAY_MS };
}

/** 2 人に「…」（顔を寄せて小声で話している） */
export function whisper(s: GameState, a: CharId, b: CharId, ms = SAY_MS + REPLY_AFTER): void {
  for (const id of [a, b]) { const x = s.actors[id]; if (x) x.bubble = { text: '…', until: s.simTime + ms }; }
}
