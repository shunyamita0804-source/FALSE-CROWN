/**
 * 全競技共通の会話の「中身」の部品（画面の部品は src/ui/talkcard.ts）。
 *
 * 会話の札を持つ競技（メイン・監獄マッチを問わない）は、次の 4 つを同じ決まりで作る。
 * パズル型（フラッシュ・アセンブルなど）は札を持たないので、何も使わなくてよい。
 *
 *  1. 言ったことは残す    ：誰が・誰に・何を言ったか（門・区域・人）を競技の state に残す。
 *  2. 言った通りに動きたい：NPC は、自分が本気で言った行き先を選びやすい（wordWeight）。嘘は「最初から違う所へ行くつもり」の時だけ。
 *  3. 答え合わせ          ：結果が出たら、言ったことと実際を比べて印を付ける（当たった・外れた・守った・破った）。
 *                           当たり続けた人の話は信じられやすく、外した人の話は割り引く（trackTrust）。
 *  4. 結果の手応え        ：自分が関わった話の結果を、重い順に 1 人 1 言で返す（pickReactions）。台詞の場面は TALK_OUTCOMES。
 *
 * 競技ごとに違うのは「どこ」（門・区域・席・相手）と、どの札を出せるかだけ。
 */
import type { CharId } from '../data/characters';

/** 結果の手応えの場面（全競技で同じ意味。台詞の鍵は競技ごとに r_〇〇 で持つ） */
export const TALK_OUTCOMES = {
  /** 約束：相手も自分も守り、うまくいった */ kept: 'r_kept',
  /** 約束：主人公が破った（相手が怒る） */ youBroke: 'r_broken',
  /** 約束：相手が破った（悪びれる人） */ sorry: 'r_mybreak_sorry',
  /** 約束：相手が破った（悪びれない人） */ cold: 'r_mybreak_cold',
  /** 伝えた行き先と違った（主人公の嘘がばれた） */ lied: 'r_lied',
  /** 相手が言った行き先と違った（気が変わった） */ changed: 'r_changed',
  /** 勧め・頼みに乗った相手が得をした */ thanks: 'r_thanks',
  /** 勧め・頼みに乗った相手が損をした */ tricked: 'r_tricked',
} as const;

/** 結果の手応えの候補（w が大きいほど重い話） */
export interface TalkReaction<W extends string = string> { who: CharId; key: string; where?: W; about?: CharId }

/**
 * 候補から、重い順に 1 人 1 言で max 件まで選ぶ（自分と、その場にいない人は外す）。
 * 同じ重さなら先に足した方。全競技で同じ選び方にして、「何が起きたか」が毎回同じ調子で返るようにする。
 */
export function pickReactions<R extends { who: CharId }>(cands: (R & { w: number })[], me: CharId, opts: { max?: number; present?: (q: CharId) => boolean } = {}): R[] {
  const sorted = cands.map((c, i) => ({ c, i })).sort((a, b) => b.c.w - a.c.w || a.i - b.i);
  const seen = new Set<CharId>();
  const out: R[] = [];
  for (const { c } of sorted) {
    if (c.who === me || seen.has(c.who) || (opts.present && !opts.present(c.who))) continue;
    seen.add(c.who);
    const { w: _w, ...rest } = c;
    out.push(rest as unknown as R);
    if (out.length >= (opts.max ?? 3)) break;
  }
  return out;
}

/**
 * 「言った通りに動きたい」気持ちの強さ。道徳と忠誠の高い人ほど強い（0.4〜1.2 倍）。
 * base は競技の調整値（例：heist_proto.json の talk.word）。競技は、言った行き先に着く手の値にこれを足す。
 */
export function wordWeight(base: number, personality: { morality: number; loyalty: number }): number {
  return base * (0.4 + (personality.morality + personality.loyalty) / 250);
}

/**
 * 話の当たり外れから、その人の話の信じやすさを直す量。
 * 外れが 1 つでもあれば cut だけ下げ、全部当たっていれば 1 つにつき up（3 つまで）上げる。
 */
export function trackTrust(matched: number, missed: number, k: { up: number; cut: number }): number {
  if (missed > 0) return -k.cut;
  return k.up * Math.min(3, matched);
}

/** 約束を破った時に悪びれない人か（腹黒さ 60 以上）。結果の手応えの台詞の出し分けに使う */
export const isCold = (personality: { scheming: number }): boolean => personality.scheming >= 60;

/** ひとりごと（雑談）の気分。競技は、その人の公開されている結果からこれを出すだけ（台詞は全競技共通の murmur.〇〇） */
export type TalkMood = 'start' | 'missed' | 'got' | 'hard' | 'hot' | 'betrayed' | 'danger' | 'lead';

/**
 * その人の今の気分。重い出来事を先に見る：約束を破られた → 下位で後が無い → 続けて外した → 続けて取れた → 上位 → 直前の結果。
 * gains は、これまでのラウンドの得点（古い順）。rank は 0 が首位、n は人数。danger は、下位 dangerN 人（無ければ 3 人）に入っている時。
 */
export function moodOf(x: { gains: number[]; betrayed?: boolean; rank: number; n: number; dangerN?: number }): TalkMood {
  const g = x.gains;
  if (!g.length) return 'start';
  if (x.betrayed) return 'betrayed';
  const last = g[g.length - 1];
  const prev = g.length >= 2 ? g[g.length - 2] : null;
  if (g.length >= 2 && x.rank >= x.n - (x.dangerN ?? 3)) return 'danger';
  if (prev !== null && last <= 0 && prev <= 0) return 'hard';
  if (prev !== null && last > 0 && prev > 0) return 'hot';
  if (g.length >= 2 && x.rank <= 1) return 'lead';
  return last > 0 ? 'got' : 'missed';
}

/** ひとりごとの台詞の鍵（1 つの気分に 3 通り。同じ人・同じ場面では同じ台詞） */
export function murmurKey(mood: TalkMood, who: string, salt: number): string {
  let x = salt >>> 0;
  for (const c of who) x = (x * 31 + c.charCodeAt(0)) >>> 0;
  return `murmur.${mood}.${(x % 3) + 1}`;
}
