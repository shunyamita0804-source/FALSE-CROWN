/**
 * 友好度（主人公と NPC の仲。0〜100）と真同盟（本人承認の仕様 2026-11-30「友好度・真同盟と競技中の会話整理」）。
 *
 * - プレイヤーに見せる関係の指標は友好度だけ（人物画面に「友好度 45 / 100」と横棒）。内部の好意・信頼・警戒などは出さない。
 * - 雑談を繰り返しても上がらない。約束を守る、情報を教える、借りを返す、同盟を組む、2 人で話す、など出来事で動く。
 *   同じ出来事は 1 回（多くは 1 日 1 回）だけ数える（鍵は state.relEvents）。
 * - 友好度が上がると、会話のコマンドが増える（UNLOCK）。相手の判断（約束を守る・情報を話す）にも効く。
 *   知らないことや正解を新しく知らせる仕組みではない。
 * - 100 で「真同盟を結ぶ」を選べる。100 になっただけでは結ばない。結んだら、お互いに意図的な嘘・裏切りをしない。
 *   真同盟の間は友好度は 100 のまま（下がって黙って解ける、ということをしない。解き方は未決のため用意しない）。
 * - 調整値は FRIEND にまとめる（未確定の仮の値。docs/friendship.md）。
 */
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import type { GameState, Relation } from './types';

export const FRIEND = {
  max: 100,
  /** コマンドが増える境目 */
  unlock: { pieces: 40, consult: 70, trueAlly: 100 },
  /**
   * 仲の段階で、効くものが変わる（本人の決定 2026-12-02。1 日の上限は付けない。雑談だけでは 100 に届かず、
   * 行動を重ねれば DAY 2 でも届く）。talk は会話で上がる分、gift は差し入れ。
   * 40 から talk は半分、70 からは talk と gift では上がらない（約束を守る・同盟・返済・困りごと・頼まれた品・救い だけ）。
   */
  stage: { half: 40, action: 70, talk: ['talk', 'pair', 'chatq', 'achat', 'cheer', 'nightAgain', 'nightFav', 'nightThanks'], gift: ['lifeGift', 'giftDown'] },
  /** 出来事ごとの増減（仮の値）。daily は 1 日 1 回、once は 1 回だけ */
  gain: {
    talk: 2, // その日はじめて話した（daily）
    pair: 4, // 2 人で話した（daily）
    cheer: 3, // 励ましが届いた（daily）
    sorry: 3, // 謝って許してもらった（件ごとに once）
    personal: 6, // 身の上の話を聞いた（話ごとに once）
    pledge: 4, // 「次は協力しよう」が成立（daily）
    gift: 0, // ピースを渡しても友好度は動かない（本人の決定 2026-11-30。ピースで仲を買えないように。隠れた好意・信頼・恩義は動く）
    infoFree: 1, // 相手の知らない情報をタダで教えた（情報ごとに once。2026-12-02 本人の決定で 4 → 1：毎日 5 件渡すだけで 4〜5 日目に 100 へ届いていた。探索で見つけた話が仲を深める。本人の決定 2026-11-30）
    infoSold: 1, // 相手の知らない情報を売った（情報ごとに once。タダと同じ。2026-12-02）
    repay: 8, // 借りを期限内に返した（貸し借りごとに once）
    repayLate: 3, // 延滞のあと返した
    repaidByThem: 4, // 相手が期限に返してくれた
    overdue: -10, // 返す期限を過ぎた（once）
    alliance: 12, // 同盟を組んだ（同盟ごとに once）
    leave: -12, // 同盟を抜けた
    kept: 6, // 競技の約束を、2 人とも守った（約束ごとに once）
    betrayal: -15, // 裏切り・踏み倒し（主人公と相手のどちらが破っても）
    request: 4, // 頼んだ計略が成功した
    rescue: 15, // 救いのメダルで救った・救われた
  },
} as const;

export type FriendBand = 0 | 1 | 2 | 3;

const clamp = (v: number) => Math.max(0, Math.min(FRIEND.max, Math.round(v)));

/** 今までの関係の値から、友好度の始まりの値を作る（新しい大会と、友好度の無い古いセーブ）。100 には届かせない */
export function friendFromRel(r: Relation | undefined, npc: NpcId, est = 0): number {
  const def = NPC_BY_ID[npc];
  // 裏の性格：情が深く疑わない人は、はじめから少し打ち解けている
  const per = def ? (def.personality.loyalty + def.personality.morality - 100) / 12 + (def.personality.warmth - def.personality.suspicion) / 12 : 0;
  if (!r) return clamp(15 + per);
  const v = 15 + per + r.like * 0.45 + (r.trust - 40) * 0.35 - r.hostility * 0.4 - (r.wary - 30) * 0.15 + r.debt * 0.1 + est * 0.3;
  return Math.max(0, Math.min(90, Math.round(v)));
}

function store(s: GameState): Partial<Record<NpcId, number>> {
  return (s.friend ??= {});
}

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
export const CLOSE_TIER = { up: 40, down: 30 } as const;
export function isClose(s: GameState, npc: CharId): boolean {
  if (npc === 'hero') return false;
  const k = `closeTier:${npc}`;
  const f = friendOf(s, npc);
  if (f >= CLOSE_TIER.up) s.flags[k] = true;
  else if (f < CLOSE_TIER.down) delete s.flags[k];
  return !!s.flags[k];
}

/** 目安の帯：0 = 0〜39、1 = 40〜69、2 = 70〜99、3 = 100 */
export function bandOf(v: number): FriendBand {
  return v >= FRIEND.unlock.trueAlly ? 3 : v >= FRIEND.unlock.consult ? 2 : v >= FRIEND.unlock.pieces ? 1 : 0;
}

export interface FriendChange { npc: NpcId; from: number; to: number; unlocked: ('pieces' | 'consult' | 'trueAlly')[] }

/** 友好度が増えて、新しくコマンドが使えるようになった時の知らせ（UI が拾って短く出す） */
const pending: FriendChange[] = [];
export const drainFriendUnlocks = (): FriendChange[] => pending.splice(0, pending.length);
/** 主人公との友好度が動いた分（画面に「友好度 +N」と短く出す。2026-11-30 どの行動で上がったか分からないという本人の声から） */
const gains: { npc: NpcId; delta: number }[] = [];
export const drainFriendGains = (): { npc: NpcId; delta: number }[] => gains.splice(0, gains.length);

/**
 * 友好度を動かす。key があれば、同じ鍵では 1 回しか動かない（重複した出来事で稼げない）。
 * 主人公以外の 2 人の間、真同盟の相手、脱落した人では動かない。
 */
export function addFriend(s: GameState, a: CharId, b: CharId, delta: number, key?: string): number {
  const npc = (a === 'hero' ? b : b === 'hero' ? a : null) as NpcId | null;
  if (!npc || npc === ('hero' as NpcId) || !s.actors[npc]) return 0;
  if (isTrueAlly(s, npc) || !delta) return 0;
  const from = friendOf(s, npc);
  const stage = delta > 0 ? stageRate(from, key) : 1;
  // 段階で効かなくなった出来事は、使い切らない（鍵を残さない）
  if (!stage) return 0;
  if (key) {
    const k = `fr:${npc}:${key}`;
    s.relEvents ??= [];
    if (s.relEvents.includes(k)) return 0;
    s.relEvents.push(k);
    if (s.relEvents.length > 4000) s.relEvents.splice(0, s.relEvents.length - 4000);
  }
  const scaled = Math.round(delta * friendRate(npc, key, delta) * stage);
  const to = clamp(from + (scaled || Math.sign(delta)));
  store(s)[npc] = to;
  isClose(s, npc);
  const unlocked: FriendChange['unlocked'] = [];
  if (from < FRIEND.unlock.pieces && to >= FRIEND.unlock.pieces) unlocked.push('pieces');
  if (from < FRIEND.unlock.consult && to >= FRIEND.unlock.consult) unlocked.push('consult');
  if (from < FRIEND.unlock.trueAlly && to >= FRIEND.unlock.trueAlly) unlocked.push('trueAlly');
  if (unlocked.length) pending.push({ npc, from, to, unlocked });
  if (to !== from) {
    const g = gains.find((x) => x.npc === npc);
    if (g) g.delta += to - from;
    else gains.push({ npc, delta: to - from });
  }
  return to - from;
}

/** 仲の段階での効き方（1・0.5・0）。v は今の友好度 */
export function stageRate(v: number, key: string | undefined): number {
  const head = (key ?? '').split(':')[0];
  const talk = (FRIEND.stage.talk as readonly string[]).includes(head);
  const gift = (FRIEND.stage.gift as readonly string[]).includes(head);
  if (v >= FRIEND.stage.action && (talk || gift)) return 0;
  if (v >= FRIEND.stage.half && talk) return 0.5;
  return 1;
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
  if (delta < 0) return 0.8 + su * 0.4;
  if (WORD_KEYS.includes(head)) return 0.5 + w * 0.6 + (1 - su) * 0.4;
  return 0.8 + su * 0.3 + w * 0.1;
}

/** 1 日 1 回の出来事の鍵 */
export const daily = (s: GameState, what: string) => `${what}:d${s.day}`;

// ---------------- 真同盟 ----------------

export function trueAllies(s: GameState): NpcId[] {
  return s.trueAllies ?? [];
}

/** 主人公とその人が真同盟か（a・b の片方が主人公の時だけ。NPC どうしの真同盟は未決のため無い） */
export function isTrueAlly(s: GameState, a: CharId, b: CharId = 'hero'): boolean {
  const npc = a === 'hero' ? b : b === 'hero' ? a : null;
  return !!npc && npc !== 'hero' && (s.trueAllies ?? []).includes(npc as NpcId);
}

/** 真同盟を結べるか（友好度 100、まだ結んでいない、2 人とも残っている） */
export function canTrueAlly(s: GameState, npc: NpcId): boolean {
  return !isTrueAlly(s, npc) && !!s.actors[npc]?.alive && s.actors.hero.alive && friendOf(s, npc) >= FRIEND.unlock.trueAlly;
}

/** 真同盟を結ぶ（2 人が中身を確かめた後に呼ぶ。100 になっただけでは呼ばない） */
export function formTrueAlliance(s: GameState, npc: NpcId): boolean {
  if (!canTrueAlly(s, npc)) return false;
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

/** 判断の材料にする友好度の重み（-0.6〜+1.5 くらい。40 で 0） */
export function friendWeight(s: GameState, a: CharId, b: CharId): number {
  const npc = a === 'hero' ? b : b === 'hero' ? a : null;
  if (!npc) return 0;
  return (friendOf(s, npc) - 40) / 40;
}

// ---------------- 尊敬（腕を認めているか。0〜100） ----------------
/**
 * 尊敬は「仲の良さ」とは別の、腕前の評価（本人の決定 2026-11-30：友好度と尊敬を横棒と数字で出す）。
 * 競技の順位で動く（アセンブルパズル・メインマッチ）。雑談の中身と、競技の提案の聞き入れやすさ、同盟の誘いの受けやすさに効く。
 */
export const RESPECT = {
  start: 20,
  /** アセンブルパズルの順位（1 位から）での尊敬と友好度の上乗せ（本人の例：1 位は友好度 +5） */
  asm: { respect: [15, 10, 7, 4, 3, 2], friend: [5, 3, 2] },
  /** メインマッチの順位（1 位から） */
  main: [8, 5, 3, 1],
  /** 監獄マッチを勝ち抜いた */
  prisonWin: 3,
} as const;

function respectStore(s: GameState): Partial<Record<NpcId, number>> {
  return (s.respect ??= {});
}

/** その人の、主人公への尊敬（0〜100）。無い古いセーブは始まりの値（性格の野心で少し違う） */
export function respectOf(s: GameState, npc: CharId): number {
  if (npc === 'hero') return FRIEND.max;
  const v = s.respect?.[npc as NpcId];
  if (v !== undefined) return clamp(v);
  const def = NPC_BY_ID[npc as NpcId];
  return clamp(RESPECT.start + (def ? (50 - def.personality.ambition) / 10 : 0));
}

export function addRespect(s: GameState, npc: CharId, delta: number, key?: string): void {
  if (npc === 'hero' || !s.actors[npc] || !delta) return;
  if (key) {
    const k = `rs:${npc}:${key}`;
    s.relEvents ??= [];
    if (s.relEvents.includes(k)) return;
    s.relEvents.push(k);
  }
  respectStore(s)[npc as NpcId] = clamp(respectOf(s, npc) + delta);
}

/** 主人公の順位を、全員の尊敬（と、パズルなら友好度の始まり）に反映する。同じ競技・同じ日で 1 回だけ */
export function rankToRespect(s: GameState, order: CharId[], what: 'asm' | 'main'): void {
  const i = order.indexOf('hero');
  if (i < 0) return;
  const r = what === 'asm' ? RESPECT.asm.respect[i] ?? 0 : RESPECT.main[i] ?? 0;
  const f = what === 'asm' ? RESPECT.asm.friend[i] ?? 0 : 0;
  // 最下位に近いと少し下がる（下から 3 人）
  const low = i >= order.length - 3 ? -3 : 0;
  for (const id of Object.keys(s.actors) as CharId[]) {
    if (id === 'hero' || !s.actors[id].alive) continue;
    addRespect(s, id, r + low, `${what}:d${s.day}`);
    if (f) addFriend(s, 'hero', id, f, `${what}:d${s.day}`);
  }
}

/** 判断の材料にする尊敬の重み（40 で 0） */
export function respectWeight(s: GameState, npc: CharId): number {
  return (respectOf(s, npc) - 40) / 60;
}
