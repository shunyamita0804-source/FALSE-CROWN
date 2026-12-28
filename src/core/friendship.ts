/**
 * 友好度（主人公と NPC の仲。0〜100）と真同盟（本人承認の仕様 2026-11-30「友好度・真同盟と競技中の会話整理」）。
 *
 * 2026-12-06 本人の作り直し（設計案 docs/friendship.md「メダルを優勝の鍵に」）：
 * - 友好度は全員 0 から。アセンブルパズルの順位でも動かない。課金の特別な職業だけ全員 +10 で始まる。アレン・ユリアは +15 から（2026-12-17、friendFromRel）。
 * - 大きく上がるのは 4 つ：救いの鍵、メダルで買った品を渡す、メダルを渡す、競技の信用度が高いまま終える（gainHeads）。
 * - 2026-12-23 本人（12-06 の「会話・イベントでは上がらない」を撤回）：2 人で話すと +2（1 人 1 日 1 回）、出来事は答えで −2〜+2（event）。
 *   出来事で上がるのは 1 人 1 日 event.dayMax まで。超えた分は「見えない好感」（好意）に回し、相手の様子の一言で出す（drainFriendMoods）。
 *   情報の売買・同盟を組む・競技の約束そのものでは今まで通り上がらない（gain が 0）。
 * - 2026-12-24 本人：普通の会話でも +1（1 人 1 日 1 回）、組んだ相手と 2 人とも生活棟に残れたら +2、組めるかは尊敬度か友好度のどちらか（KIND）。
 * - 友好度が上がると、会話のコマンドが増える（UNLOCK）。100 で「真同盟を結ぶ」（異性は恋人も。別の PR）を選べる。
 * - 調整値は FRIEND・RESPECT にまとめる（仮の値）。
 */
import { NPC_BY_ID, twinOf, type CharId, type NpcId } from '../data/characters';
import type { GameState, Relation } from './types';
import { Rng } from './rng';
import HERO_HONEST from '../data/hero_honest.json';

export const FRIEND = {
  max: 100,
  /** コマンドが増える境目（2026-12-06：メダルの受け渡しと同盟の誘いは最初から。同盟の誘いは尊敬度か友好度で決まる（KIND、2026-12-24）。計略の相談 70 → 50）。
   * confess＝気持ちを伝えられる、lover＝恋人になれる（2026-12-24 本人。前はどちらも 100） */
  unlock: { pieces: 0, consult: 50, trueAlly: 100, confess: 50, lover: 80 },
  /** 個室の BGM を温かい曲にする友好度 */
  warmBgm: 20,
  /** 距離感の段（2026-12-06 本人）：0〜19 他人、20〜49 顔見知り、50〜79 打ち解けた、80〜 親しい */
  tier: { known: 20, open: 50, close: 80 },
  /**
   * 友好度を大きく上げてよい出来事の鍵の頭（2026-12-06 本人）。これ以外の出来事で上がる分は event の幅に収める（2026-12-23 本人）。
   * mate＝競技で組んだ・助け合った相手と、2 人とも生活棟に残った（2026-12-24 本人）。
   * rescue＝救いの鍵、lifeGift/giftDown/lifeRequest＝メダルで買った品を渡す、pieceGift＝メダルを渡す、trust＝競技の信用度。
   * leakStay・leakTalk＝水漏れの夜に泊めてもらった・その夜の受け答え（2026-12-28 本人「泊めてくれた人とは少し友好度上がるように」。core/leakNight.ts）。
   * mishapSorry はハプニングで下がった分を謝って半分戻すだけ（新しく上がるのではない）
   */
  gainHeads: ['rescue', 'rescueSwapped', 'lifeGift', 'giftDown', 'lifeRequest', 'shopGift', 'pieceGift', 'begGift', 'trust', 'mate', 'mishapSorry', 'leakStay', 'leakTalk'],
  /**
   * 会話や出来事（gainHeads 以外）で動く幅（2026-12-23 本人「イベントは 1〜2 増減」）。
   * max＝1 回に上がる上限、dayMax＝1 人 1 日に出来事で上がる上限（仮の値）、min＝答え方で下がる下限（downHeads の出来事だけ。裏切り・覗きなどは今まで通り）
   */
  event: { max: 2, dayMax: 4, min: -2, downHeads: ['talk', 'pair', 'chatq', 'achat', 'after', 'meal', 'pairStep', 'cheer'] },
  /** 個室で 2 人で話している時に、出した話題で動く分（core/topics.ts。仮の値） */
  topicHeads: ['pairTalk', 'topic'],
  /** 出来事ごとの増減（仮の値）。0 の物は上がらない */
  gain: {
    /** 2 人で話した（1 人 1 日 1 回。気まずく別れた時は付かない。2026-12-23 本人） */
    pair: 2,
    /** 話しかけて「話をする」（1 人 1 日 1 回。2026-12-24 本人の質問から。event.dayMax の中で数える） */
    talk: 1,
    /** 競技で組んだ・助け合った相手と 2 人とも生活棟に残り、帰ってその話をした（1 試合 1 人 1 回。2026-12-24 本人、数は仮。core/aftermath.ts） */
    mate: 2,
    cheer: 0, sorry: 0, personal: 0, pledge: 0, infoFree: 0, infoSold: 0, repay: 0, repayLate: 0, repaidByThem: 0, alliance: 0, request: 0,
    /** 競技の約束を守った：信用度に入る（試合の後に、信用度が高ければ trust で上がる） */
    kept: 0,
    overdue: -10, // 返す期限を過ぎた（once）
    leave: -12, // 同盟を抜けた
    betrayal: -15, // 裏切り・踏み倒し（主人公と相手のどちらが破っても）
    rescue: 20, // 救いの鍵で救った・救われた（15 → 20、2026-12-06）
    /** メダルを渡す（1 人 1 日 1 回）：1・2・3 個。相手の手持ちが少ない時は poorRate 倍 */
    /** 2026-12-15：メダルが少なくなったので +2・+4・+5 → +4・+7・+9（好みを外す心配のない分、冷蔵庫の大好きな品 +8 より少し下） */
    pieces: [4, 7, 9],
    poorAt: 3,
    poorRate: 1.5,
  },
  /** 競技の信用度が高いまま終えた（0〜100 の試合だけの信用度。約束を守った競技は high 扱い） */
  trust: { high: 80, top: 95, highGain: 3, topGain: 5 },
} as const;

export type FriendBand = 0 | 1 | 2 | 3;

const clamp = (v: number) => Math.max(0, Math.min(FRIEND.max, Math.round(v)));

/**
 * 友好度の始まりの値（2026-12-06 本人：全員 0。今までの関係や性格では変えない）。
 * 2026-12-17 本人：アレン・ユリアだけ +15 から（data/hero_honest.json heroFriendStart、仮の値。core/rival.ts）
 */
export function friendFromRel(_r?: Relation, npc?: NpcId, _est = 0): number {
  return npc && (HERO_HONEST.npcs as string[]).includes(npc) ? HERO_HONEST.heroFriendStart.value : 0;
}

function store(s: GameState): Partial<Record<NpcId, number>> {
  return (s.friend ??= {});
}

/**
 * 競技の中で、NPC どうしの仲（他人が 40）と並べて使う時の値：0→40、80→80。
 * 友好度は他人が 0 なので、そのまま並べると、主人公だけが全員に嫌われた扱いになる
 */
export const friendAsRel = (friend: number): number => 40 + friend * 0.5;

/** 友好度がまだ無い人に、始まりの値を入れる（新しい大会・古いセーブの読み込み） */
export function initFriendship(s: GameState): void {
  const f = store(s);
  for (const id of Object.keys(s.actors) as CharId[]) {
    if (id === 'hero' || f[id as NpcId] !== undefined) continue;
    f[id as NpcId] = friendFromRel(s.actors[id].rel.hero, id as NpcId, Number(s.flags[`est_${id}`] ?? 0));
  }
}

/** 主人公と、その人の友好度（0〜100）。真同盟なら 100 */
export function friendOf(s: GameState, npc: CharId): number {
  if (npc === 'hero') return FRIEND.max;
  if (isTrueAlly(s, npc)) return FRIEND.max;
  const v = s.friend?.[npc as NpcId];
  return v === undefined ? friendFromRel(s.actors[npc]?.rel.hero, npc as NpcId, Number(s.flags[`est_${npc}`] ?? 0)) : clamp(v);
}

/**
 * 仲良し段（あいさつと声が変わる。本人の提案と決定 2026-12-03）。友好度 40 で入り、30 を下回ったら戻る。
 * 境目を行き来しても毎回変わらないよう、入った・出たは state.flags に残す。言い方は data/greet_close.json。
 */
export const CLOSE_TIER = { up: 50, down: 45 } as const;
/**
 * 距離感の段（2026-12-06 本人了承の設計案）：0 他人（0〜19）／1 顔見知り（20〜49）／2 打ち解けた（50〜79）／3 親しい（80〜）。
 * 出来事の台詞は段で分ける。今までの「1 回目」の台詞は顔見知り、「2 回目」は打ち解けた段から（親しい段は当面 2 回目のまま）。
 */
export type DistTier = 0 | 1 | 2 | 3;
export function distTier(s: GameState, npc: NpcId): DistTier {
  const f = friendOf(s, npc);
  return f >= FRIEND.tier.close ? 3 : f >= FRIEND.tier.open ? 2 : f >= FRIEND.tier.known ? 1 : 0;
}
export function isClose(s: GameState, npc: CharId): boolean {
  if (npc === 'hero') return false;
  const k = `closeTier:${npc}`;
  const f = friendOf(s, npc);
  if (f >= CLOSE_TIER.up) s.flags[k] = true;
  else if (f < CLOSE_TIER.down) delete s.flags[k];
  return !!s.flags[k];
}

/** 目安の帯（距離感の段とそろえる。2026-12-06）：0 = 0〜19、1 = 20〜49、2 = 50〜99、3 = 100 */
export function bandOf(v: number): FriendBand {
  return v >= FRIEND.unlock.trueAlly ? 3 : v >= FRIEND.tier.open ? 2 : v >= FRIEND.tier.known ? 1 : 0;
}

export interface FriendChange { npc: NpcId; from: number; to: number; unlocked: ('pieces' | 'consult' | 'trueAlly' | 'lover')[] }

/** 友好度が増えて、新しくコマンドが使えるようになった時の知らせ（UI が拾って短く出す） */
const pending: FriendChange[] = [];
const eventKey = (s: GameState, npc: CharId) => `evFriend:${s.day}:${npc}`;
export const drainFriendUnlocks = (): FriendChange[] => pending.splice(0, pending.length);
/** 主人公との友好度が動いた分（画面に「友好度 +N」と短く出す。2026-11-30 どの行動で上がったか分からないという本人の声から） */
const gains: { npc: NpcId; delta: number }[] = [];
export const drainFriendGains = (): { npc: NpcId; delta: number }[] => gains.splice(0, gains.length);

/** 上がらなかった出来事の代わりに出す、相手の様子（「ココは少し打ち解けた様子だ」）。1 人 1 日 1 回 */
const moods: NpcId[] = [];
export const drainFriendMoods = (): NpcId[] => moods.splice(0, moods.length);

const headOf = (key: string | undefined): string => (key ?? '').split(':')[0];
/** その出来事で、決まった分だけ友好度が大きく動いてよいか（救いの鍵・品・メダル・信用度と、個室で出した話題） */
export const gainsFriend = (key: string | undefined): boolean => (FRIEND.gainHeads as readonly string[]).includes(headOf(key)) || (FRIEND.topicHeads as readonly string[]).includes(headOf(key));

/**
 * 友好度を動かす。key があれば、同じ鍵では 1 回しか動かない（重複した出来事で稼げない）。
 * 主人公以外の 2 人の間、真同盟の相手、脱落した人では動かない。
 * gainHeads 以外の出来事で上がる分は 1 回 +2・1 日 +4 まで（FRIEND.event）。その日の分を使い切った後は、相手の様子の一言だけ出す。
 * 100 で頭打ちになった後と、真同盟・恋人の後の動きは、画面に出さない値（bondOver）にためる。
 * key が無い呼び出しは、開発者メニューとテストで値を直接合わせる用（そのまま動く）。
 */
export function addFriend(s: GameState, a: CharId, b: CharId, delta: number, key?: string): number {
  const npc = (a === 'hero' ? b : b === 'hero' ? a : null) as NpcId | null;
  if (!npc || npc === ('hero' as NpcId) || !s.actors[npc]) return 0;
  if (!delta) return 0;
  const sworn = isTrueAlly(s, npc);
  // 鍵の無い呼び出しは、開発者メニューとテストの直接の調整（ゲームの出来事は必ず鍵を付ける）
  if (key !== undefined && !gainsFriend(key)) {
    if (delta < 0 && (FRIEND.event.downHeads as readonly string[]).includes(headOf(key))) delta = Math.max(FRIEND.event.min, delta);
    const left = FRIEND.event.dayMax - Number(s.flags[eventKey(s, npc)] ?? 0);
    if (delta > 0 && left <= 0 && !sworn) {
      // その日の分は使い切った：友好度の代わりに、見えない好感（rel.like）が半分だけ動き、相手の様子の一言が出る（1 人 1 日 1 回）
      const ek = `fr:${npc}:${key}`;
      s.relEvents ??= [];
      if (s.relEvents.includes(ek)) return 0;
      s.relEvents.push(ek);
      const r = s.actors[npc].rel?.hero;
      if (r) r.like = Math.max(-100, Math.min(100, r.like + Math.max(1, Math.round(delta / 2))));
      const k = `mood:${npc}:${s.day}`;
      if (!s.flags[k]) { s.flags[k] = true; moods.push(npc); }
      return 0;
    }
    if (delta > 0 && !sworn) delta = Math.min(delta, FRIEND.event.max, left);
  }
  const from = friendOf(s, npc);
  if (key) {
    const k = `fr:${npc}:${key}`;
    s.relEvents ??= [];
    if (s.relEvents.includes(k)) return 0;
    s.relEvents.push(k);
    if (s.relEvents.length > 4000) s.relEvents.splice(0, s.relEvents.length - 4000);
  }
  let step = Math.round(delta * friendRate(npc, key, delta)) || Math.sign(delta);
  if (key !== undefined && step > 0 && !gainsFriend(key)) {
    step = Math.min(step, FRIEND.event.max);
    if (!sworn) s.flags[eventKey(s, npc)] = Number(s.flags[eventKey(s, npc)] ?? 0) + step;
  }
  // 真同盟の相手は 100 のまま。動いた分は、見えない値にだけためる
  if (sworn) { addOver(s, npc, step); return 0; }
  const to = clamp(from + step);
  if (from + step > FRIEND.max) addOver(s, npc, from + step - FRIEND.max);
  // 下がる出来事は、見えている友好度と、ためた分の両方を減らす
  else if (step < 0) addOver(s, npc, step);
  store(s)[npc] = to;
  isClose(s, npc);
  const unlocked: FriendChange['unlocked'] = [];
  if (from < FRIEND.unlock.consult && to >= FRIEND.unlock.consult) unlocked.push('consult');
  if (from < FRIEND.unlock.trueAlly && to >= FRIEND.unlock.trueAlly) unlocked.push('trueAlly');
  if (from < FRIEND.unlock.lover && to >= FRIEND.unlock.lover) unlocked.push('lover');
  if (unlocked.length) pending.push({ npc, from, to, unlocked });
  if (to !== from) {
    const g = gains.find((x) => x.npc === npc);
    if (g) g.delta += to - from;
    else gains.push({ npc, delta: to - from });
  }
  return to - from;
}

/**
 * 100 を超えて深まった分（画面には出さない。2026-12-23）。恋人・真同盟の後も伸び続け、エンディングで誰と一緒にいるかを決める時に使う。
 * 下がる出来事ではここも減る（0 より下には行かない）
 */
function addOver(s: GameState, npc: NpcId, d: number): void {
  const o = (s.friendOver ??= {});
  const v = Math.max(0, (o[npc] ?? 0) + d);
  if (v) o[npc] = v; else delete o[npc];
}
/** 友好度に、100 を超えてたまった見えない分を足した値。相手を 1 人に決める時の比べ方（同じ 100 どうしに差が付く） */
export const bondDepth = (s: GameState, npc: CharId): number => (npc === 'hero' ? 0 : friendOf(s, npc) + (s.friendOver?.[npc as NpcId] ?? 0));

/** メダルを渡した時の友好度（1〜3 個。相手の手持ちが少ない時は重い） */
export function pieceGiftGain(n: number, theirPieces: number): number {
  const base = FRIEND.gain.pieces[Math.max(0, Math.min(FRIEND.gain.pieces.length - 1, n - 1))] ?? 0;
  return Math.round(base * (theirPieces <= FRIEND.gain.poorAt ? FRIEND.gain.poorRate : 1));
}

/**
 * 競技の約束を守り合った（試合だけの信用度を持たない競技：ゲート・ハイスト・ほか）。
 * 信用度が高いまま終えたのと同じ扱いで、1 つの競技で 1 人に 1 回だけ（2026-12-06 本人）
 */
export function keptTrust(s: GameState, a: CharId, b: CharId, match: string): number {
  const npc = a === 'hero' ? b : b === 'hero' ? a : null;
  if (!npc) return 0;
  return addFriend(s, 'hero', npc, FRIEND.trust.highGain, `trust:${match}:d${s.day}`);
}

/** 競技の信用度（0〜100）から、試合の後に上がる友好度 */
export function trustGain(bond: number): number {
  return bond >= FRIEND.trust.top ? FRIEND.trust.topGain : bond >= FRIEND.trust.high ? FRIEND.trust.highGain : 0;
}

/** 話で深まる出来事（鍵の頭）。ほかは行動（約束を守る・情報・返済・同盟・救い など） */
const WORD_KEYS = ['talk', 'personal', 'cheer', 'sorry', 'pair', 'pledge', 'chatq', 'achat'];

/**
 * 仲の深まり方の倍率（裏の性格。2026-11-30 本人「初日から強い同盟を組める人もいれば、組みにくい人もいる。でも 0% にはしない」）。
 * - 話で深まる分：情が深く疑わない人は速く（最大 1.4 倍くらい）、情が薄く疑い深い人は遅い（0.7 倍くらい）
 * - 行動で深まる分：疑い深い人ほど行動を重く見る（約束を守った・助けた、が効く。逃げ道）
 * - 下がる分：疑い深い人ほど根に持つ
 */
export function friendRate(npc: NpcId, key: string | undefined, delta: number): number {
  const P = NPC_BY_ID[npc]?.personality;
  if (!P) return 1;
  const w = P.warmth / 100, su = P.suspicion / 100;
  const head = (key ?? '').split(':')[0];
  // 競技の順位で全員から一律に動く分（本人の決定「1 位は友好度 +5」）は性格で変えない
  if (head === 'asm' || head === 'main') return 1;
  // 個室で出した話題（+2・−3 など）は、画面に出す数字と同じだけ動かす
  if ((FRIEND.topicHeads as readonly string[]).includes(head)) return 1;
  // セリーヌはメダル（と、メダルで買った品）をもらうと倍うれしい（2026-12-09 本人「ピースで好感度が上がりやすい」）
  if (delta > 0 && MEDAL_LOVER[npc] && MEDAL_HEADS.includes(head)) return MEDAL_LOVER[npc]!;
  // メダル・品・救いの鍵・信用度で上がる分は、性格で変えない（払った分がそのまま届く。2026-12-06）
  if (delta > 0 && gainsFriend(key)) return 1;
  if (delta < 0) return 0.8 + su * 0.4;
  if (WORD_KEYS.includes(head)) return 0.5 + w * 0.6 + (1 - su) * 0.4;
  return 0.8 + su * 0.3 + w * 0.1;
}

/** メダルで友好度が上がりやすい人（倍率）と、その対象の鍵の頭 */
export const MEDAL_LOVER: Partial<Record<string, number>> = { npc_19_celine: 2 };
const MEDAL_HEADS = ['pieceGift', 'lifeGift', 'giftDown', 'shopGift', 'begGift'];

/** 1 日 1 回の出来事の鍵 */
export const daily = (s: GameState, what: string) => `${what}:d${s.day}`;

// ---------------- 真同盟 ----------------

export function trueAllies(s: GameState): NpcId[] {
  return s.trueAllies ?? [];
}

/** 2 人が真同盟か。主人公とは結んだ相手だけ。NPC どうしは、最初から真同盟の双子だけ（2026-12-24 本人） */
export function isTrueAlly(s: GameState, a: CharId, b: CharId = 'hero'): boolean {
  if (a !== 'hero' && b !== 'hero') return twinOf(a) === b && !!s.actors[a] && !!s.actors[b];
  const npc = a === 'hero' ? b : b === 'hero' ? a : null;
  return !!npc && npc !== 'hero' && (s.trueAllies ?? []).includes(npc as NpcId);
}

/** 真同盟を結べるか（友好度 100、まだ結んでいない、2 人とも残っている） */
export function canTrueAlly(s: GameState, npc: NpcId, from: number = FRIEND.unlock.trueAlly): boolean {
  return !isTrueAlly(s, npc) && !!s.actors[npc]?.alive && s.actors.hero.alive && friendOf(s, npc) >= from;
}

/** 真同盟を結ぶ（2 人が中身を確かめた後に呼ぶ。100 になっただけでは呼ばない）。恋人になる時は 80 から同じ約束を持つ（core/lover.ts） */
export function formTrueAlliance(s: GameState, npc: NpcId, from: number = FRIEND.unlock.trueAlly): boolean {
  if (!canTrueAlly(s, npc, from)) return false;
  (s.trueAllies ??= []).push(npc);
  store(s)[npc] = FRIEND.max;
  s.flags[`trueAllyDay_${npc}`] = s.day;
  return true;
}

/** 情報を話してくれる件数（友好度で詳しさが変わる。知らないことは増えない） */
export function shareCount(s: GameState, npc: CharId): number {
  const v = friendOf(s, npc);
  return isTrueAlly(s, npc) ? 3 : v >= FRIEND.unlock.consult ? 2 : 1;
}

/** 判断の材料にする友好度の重み（0〜1.5。2026-12-06 から友好度は 0 で始まり上がりにくいので、0 を中立にした） */
export function friendWeight(s: GameState, a: CharId, b: CharId): number {
  const npc = a === 'hero' ? b : b === 'hero' ? a : null;
  if (!npc) return 0;
  return friendOf(s, npc) / 66;
}

// ---------------- 尊敬（腕を認めているか。0〜100） ----------------
/**
 * 尊敬は「仲の良さ」とは別の、腕前の評価。競技の順位で大きく動く（2026-12-06 本人の作り直し）。
 * 全部のクラウン・マッチで 1 位なら DAY3 の終わりに 90、DAY4 で 100 近く。友好度が 0 の序盤は、尊敬が「組んでもらえる力」になる。
 * 競技の「組む」・協力の打診、生活の同盟の誘いは、その日に要る尊敬（RESPECT.need）を超えていれば基本は受ける（respectReady）。
 */
export const RESPECT = {
  start: 0,
  /** アセンブルパズルの順位（1 位から。本人の例：1 位 15、2 位から 10・9・8…） */
  asm: [15, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
  /** クラウン・マッチの順位（1 位から。奈落棟へ行く人は 0） */
  main: [25, 18, 14, 11, 9, 7, 5, 3],
  /** 奈落マッチを勝ち抜いた */
  prisonWin: 5,
  /** 主人公の嘘がばれた（だまされた人だけ。1 人 1 日 1 回。heroLieFound） */
  lieFound: -10,
  /** 組む・同盟に要る尊敬（DAY1・2・3・4 以降） */
  need: [12, 30, 50, 65],
  /** 要る尊敬の上限（男性の主人公のヘレナは倍なので、上限が無いと 100 を超えて腕では一生組めなくなる） */
  needMax: 90,
  /** 受けやすさ：要る尊敬を超えていれば、この確率で受ける（すでに組んでいる・嘘をつかれた等は別） */
  readyAccept: 0.88,
  /** 男性の主人公に、ヘレナは倍の尊敬を求める */
  stricter: { npc_15_helena: 2 } as Partial<Record<string, number>>,
  /** 人ごとの上がりやすさ（自分の腕に自信がある人ほど認めにくい。本人：2 周目のユリウス・チャンピオンは上がりにくい） */
  rate: {
    npc_02_julius: 0.5, npc_23_sebastian: 0.5,
    npc_02_kanzaki: 0.7,
    npc_04_mido: 0.8, npc_10_kujo: 0.8, npc_15_helena: 0.8,
    npc_06_kiryu: 1.2, npc_07_tachibana: 1.2, npc_17_allen: 1.2,
    npc_19_celine: 0.8,
    npc_09_asahina: 1.3,
  } as Partial<Record<string, number>>,
} as const;

function respectStore(s: GameState): Partial<Record<NpcId, number>> {
  return (s.respect ??= {});
}

/** その人の、主人公への尊敬（0〜100）。無い時は 0 */
export function respectOf(s: GameState, npc: CharId): number {
  if (npc === 'hero') return FRIEND.max;
  const v = s.respect?.[npc as NpcId];
  return v === undefined ? RESPECT.start : clamp(v);
}

/** 人ごとの上がりやすさ（下がる方には掛けない） */
export const respectRate = (npc: CharId): number => RESPECT.rate[npc] ?? 1;

export function addRespect(s: GameState, npc: CharId, delta: number, key?: string): void {
  if (npc === 'hero' || !s.actors[npc] || !delta) return;
  if (key) {
    const k = `rs:${npc}:${key}`;
    s.relEvents ??= [];
    if (s.relEvents.includes(k)) return;
    s.relEvents.push(k);
  }
  const d = delta > 0 ? Math.round(delta * respectRate(npc)) : delta;
  const from = respectOf(s, npc);
  const to = clamp(from + d);
  respectStore(s)[npc as NpcId] = to;
  if (to !== from) respectGains.push({ npc: npc as NpcId, delta: to - from });
}

/**
 * 主人公の嘘が、だまされた本人にばれた（2026-12-24。設計の RESPECT.lieFound を実際に使う）。
 * 役の都合で嘘をつく競技（トラップ・ボックスの妨害者、ワード・ファントムの出題者）では呼ばない
 */
export const heroLieFound = (s: GameState, npc: CharId): void => addRespect(s, npc, RESPECT.lieFound, `lie:d${s.day}`);

/** 尊敬が動いた分（競技の後に「尊敬度 +25（全員）」と短く出す） */
const respectGains: { npc: NpcId; delta: number }[] = [];
export const drainRespectGains = (): { npc: NpcId; delta: number }[] => respectGains.splice(0, respectGains.length);

/**
 * 主人公の順位を、全員の尊敬に反映する。同じ競技・同じ日で 1 回だけ。prison は奈落棟へ行く人数（その順位は 0）。
 * 2026-12-06：パズルの順位で友好度は動かさない。下位の減点もやめた（奈落棟行きと二重に罰しない）
 */
export function rankToRespect(s: GameState, order: CharId[], what: 'asm' | 'main', prison = 0): void {
  const i = order.indexOf('hero');
  if (i < 0) return;
  const table = what === 'asm' ? RESPECT.asm : RESPECT.main;
  const r = what === 'main' && i >= order.length - prison ? 0 : table[i] ?? 0;
  if (!r) return;
  for (const id of Object.keys(s.actors) as CharId[]) {
    if (id === 'hero' || !s.actors[id].alive) continue;
    addRespect(s, id, r, `${what}:d${s.day}`);
  }
}

/** その日に、組む・同盟に要る尊敬 */
export function respectNeed(s: GameState, npc?: CharId): number {
  const base = RESPECT.need[Math.max(0, Math.min(RESPECT.need.length - 1, s.day - 1))];
  const k = npc && s.hero?.gender === 'm' ? RESPECT.stricter[npc] ?? 1 : 1;
  return Math.min(RESPECT.needMax, base * k);
}

/** 要る尊敬を超えているか（組む・協力・同盟の誘いを基本は受ける） */
export const respectReady = (s: GameState, npc: CharId): boolean => respectOf(s, npc) >= respectNeed(s, npc);

/**
 * 要る尊敬を超えた相手が、主人公の誘いを受けるか（RESPECT.readyAccept の割合。同じ日・同じ相手・同じ用件なら同じ答え）。
 * 嫌っている・強く警戒している相手は受けない（呼び出し側で先に断る）
 */
export function respectAccepts(s: GameState, npc: CharId, what: string): boolean {
  if (!respectReady(s, npc)) return false;
  return Rng.derive(s.seed, `respectOk:${what}:${s.day}:${npc}`).chance(RESPECT.readyAccept);
}

/**
 * 判断の材料にする尊敬の重み（要る尊敬で 0。-1〜+1 くらい）。
 * 2026-12-06：尊敬は 0 から始まるので、その日に要る尊敬を中立にした
 */
export function respectWeight(s: GameState, npc: CharId): number {
  const need = respectNeed(s, npc);
  return Math.max(-1, Math.min(1, (respectOf(s, npc) - need) / Math.max(20, need)));
}

// ---------------- 組めるか（腕か、仲の良さか） ----------------
/**
 * 組む・同盟は、尊敬度か友好度のどちらかが足りれば受ける（2026-12-24 本人「ゲームが得意でなくても親切に接していれば強力な味方をつけて勝ちあがっていくルート」
 * 「性格にもよる。ただ絶対に組めない人は作りたくない」）。
 * 要る友好度は性格で決まる：情の深い人は低く（14）、疑い深い人・情の薄い人は高い（38）。全員 38 以下なので、誰とでも道がある（仮の値。自動対戦で決めた。docs/friendship.md）
 */
export const KIND = { base: 24, warmth: 0.25, suspicion: 0.15, rational: 0.08, pride: 0.05, min: 14, max: 38 } as const;

/** その人と組むのに要る友好度（日では変わらない） */
export function friendNeed(npc: CharId): number {
  const p = NPC_BY_ID[npc as NpcId]?.personality;
  if (!p) return KIND.max;
  const v = KIND.base - (p.warmth - 50) * KIND.warmth + (p.suspicion - 50) * KIND.suspicion + (p.rational - 50) * KIND.rational + (p.pride - 50) * KIND.pride;
  return Math.max(KIND.min, Math.min(KIND.max, Math.round(v)));
}
/** 仲の良さだけで組んでくれるところまで来たか */
export const friendReady = (s: GameState, npc: CharId): boolean => npc !== 'hero' && friendOf(s, npc) >= friendNeed(npc);
/** 腕か仲の良さの、どちらかが足りているか */
export const teamReady = (s: GameState, npc: CharId): boolean => friendReady(s, npc) || respectReady(s, npc);
/** 主人公の「組もう」を受けるか。仲の良さで足りていれば必ず、腕だけなら RESPECT.readyAccept の割合（嫌われている・警戒されている時は呼び出し側で先に断る） */
export const teamAccepts = (s: GameState, npc: CharId, what: string): boolean => friendReady(s, npc) || respectAccepts(s, npc, what);
/** 判断の材料にする重み（-1〜+1）。腕と仲の良さの、よい方で見る */
export const teamWeight = (s: GameState, npc: CharId): number => {
  const need = friendNeed(npc);
  return Math.max(respectWeight(s, npc), Math.max(-1, Math.min(1, (friendOf(s, npc) - need) / need)));
};
