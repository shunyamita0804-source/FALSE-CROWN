/**
 * 恋人（2026-12-06 本人案「メダルを優勝の鍵に」の 5 本目。設計案の「真同盟と恋人」）。
 *
 * - 友好度 100 で、異性なら「真同盟を結ぶ」か「恋人になる」を選べる。どちらも自動では結ばず、主人公から切り出す（2 人で話す時）。
 * - 恋人を選べる人：異性・色恋の度合い 1 以上・既婚でない（ダニーとアルバートは既婚なので真同盟だけ）。
 *   ヴィクターは夜の話「写真立て」を聞いた後だけ。台詞の無い人（ノーラ・マルタ）は選べない。
 * - 恋人は何人でも持てる（2026-12-18 本人「複数OK」・2027-01-01 本人。前は 1 人まで）。ほかの恋人を知っている人は、返事の前に一度たずねる（P.taken）。
 *   恋人どうしが同じ棟にいると、ばれて問い詰められることがある（core/dating.ts の二股の鉢合わせ）。
 * - 「恋人になる」を選ぶと、相手が悩みを打ち明ける。答えを 3 つから選び、悩みを解く答えなら次へ。外すとその日は終わり（翌日以降にもう一度）。
 * - 今の恋人がいる人（ココ・リチャード・フェリックス）は電話で別れる。主人公は廊下で 5 分（ゲームの時間）待つ。扉を少し開けると電話が見える。
 * - 恋人は真同盟の効き目（嘘をつかない・裏切らない）を全部持つ（trueAllies に入る）。トイレ・シャワー・個室の場面が 1 つずつ増え、
 *   周りの反応（冷やかし・嫉妬）が出る。噂は同じ棟の人から広まる。
 * 台詞は data/lover.json、場面は app/lover.ts。友好度の数字はもう 100 なので動かさない。
 */
import loverJson from '../data/lover.json';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { t } from '../i18n/i18n';
import { formTrueAlliance, friendOf, isTrueAlly, FRIEND } from './friendship';
import { noteOutcome } from './afterEvents';
import { addInfo, aliveIds, learn, shortName } from './state';
import { ROMANCE } from './washEvents';
import { CLOCK } from './clock';
import type { GameState } from './types';

export interface LoverLine { t: string; e: string; s?: string; after?: boolean }
/** c＝一線を越えようとする（相手は断る。理由は人と場所で違い、「終わったらね」は約束の印になる。2026-12-09 本人） */
export interface LoverEvent { intro: string; lines: LoverLine[]; a: string; aRe: LoverLine; b: string; bRe: LoverLine; c?: string; cRe?: LoverLine }
export type LoverPlace = 'shower' | 'toilet' | 'room';
export interface LoverPerson {
  partner: boolean;
  needSeen?: string;
  /** この印（s.flags）がある時だけ（ワット：付きまといをやめた後。2026-12-17 本人）。unless の人が誰も大会にいなければ要らない */
  needFlag?: string; needFlagUnless?: NpcId[];
  /** 友好度 80 未満で気持ちを伝えられた時の「まだ待って」（初めて・二度目から） */
  wait: LoverLine[]; wait2: LoverLine;
  worry: LoverLine[];
  answers: string[];
  /** wrong2＝答えの 2 番を選んだ時の返事（無ければ wrong）。again＝外した次の日に、もう一度聞く時の短い入り */
  wrong: LoverLine; wrong2?: LoverLine; again?: LoverLine; right: LoverLine;
  phoneAsk?: LoverLine; call?: LoverLine[]; after?: LoverLine; afterPeek?: LoverLine;
  warn?: LoverLine; photo?: LoverLine[];
  /** 主人公にほかの恋人がいると知っている人が、返事の前にたずねる一言（{lover}＝その恋人） */
  taken: LoverLine;
  ask: LoverLine; yes: LoverLine;
  events: Record<LoverPlace, LoverEvent>;
  /** 消灯前に、恋人の方から部屋へ誘う言葉 */
  nightCall: string;
  tease: LoverLine; jealous: LoverLine;
}
const DATA = loverJson as unknown as {
  people: Partial<Record<NpcId, LoverPerson>>; tease: Partial<Record<NpcId, LoverLine>>; generic: { tease: LoverLine };
  refuseGeneric: Record<LoverPlace, LoverLine>; refuseAsk: Record<LoverPlace, string>;
};

/** 一線を越えようとした時の、主人公の言葉と相手の断り（人ごとの文が無ければ共通の文） */
export function loverRefusal(npc: NpcId, place: LoverPlace): { ask: string; re: LoverLine } {
  const E = DATA.people[npc]?.events[place];
  return { ask: E?.c ?? DATA.refuseAsk[place], re: E?.cRe ?? DATA.refuseGeneric[place] };
}

/** 「終わったらね」の約束（エンディングで回収する印。s.flags.promise_<id> に日を残す） */
export function notePromise(s: GameState, npc: NpcId): void {
  if (s.flags[`promise_${npc}`] === undefined) s.flags[`promise_${npc}`] = s.day;
}
export const hasPromise = (s: GameState, npc: NpcId): boolean => s.flags[`promise_${npc}`] !== undefined;

/** 既婚の人（恋人にはできない。色恋は冗談まで） */
export const MARRIED = new Set<string>(['npc_07_tachibana', 'npc_12_kuze', 'npc_20_marlene']);
/** 調整値 */
export const LOVER = {
  /** 電話の間、廊下で待つ時間（ゲームの分） */
  phoneMin: 5,
  /** 冷やかしに来るのは友好度この値から、嫉妬はこの値から */
  teaseFriend: FRIEND.tier.known,
  jealousFriend: FRIEND.tier.open,
  /** 噂を同じ棟の人が聞く確度 */
  rumorConf: 0.7,
} as const;

export interface LoverState {
  /** いちばん先に付き合った恋人 */
  id?: NpcId;
  /** 2 人目からの恋人（付き合った順。2027-01-01 より前のセーブには無い） */
  more?: NpcId[];
  day?: number;
  /** 悩みの答えを外した日（その日はもう聞けない） */
  missed: Partial<Record<NpcId, number>>;
  /** 気持ちを伝えて「まだ待って」と言われた日（いちばん新しい日） */
  told?: Partial<Record<NpcId, number>>;
  /** 外した答えの番号。同じ答えは二度出さない（12-24 より前のセーブには無い） */
  tried?: Partial<Record<NpcId, number[]>>;
  /** 悩みを解いた人（「少し考えさせて」の後は、悩みの話をせずに答えを待っている） */
  solved: NpcId[];
  /** 見た場面（恋人の場面・冷やかし・嫉妬） */
  seen: string[];
  /** 主人公のほかの恋人の事を、承知の上だと話した人（その人 → 承知した恋人） */
  okWith?: Partial<Record<NpcId, NpcId[]>>;
}

export function loverStore(s: GameState): LoverState {
  return (s.lover ??= { missed: {}, solved: [], seen: [] });
}

export const loverPerson = (npc: CharId): LoverPerson | undefined => DATA.people[npc as NpcId];
/** いちばん先に付き合った恋人（いなければ null）。「恋人がいるか」を見る時だけ使う。だれが恋人かは isLover・heroLovers で見る */
export const loverOf = (s: GameState): NpcId | null => s.lover?.id ?? null;
/** 主人公の恋人（付き合った順。脱落した人も入る） */
export const heroLovers = (s: GameState): NpcId[] => (s.lover?.id ? [...new Set([s.lover.id, ...(s.lover.more ?? [])])] : []);
export const isLover = (s: GameState, npc: CharId): boolean => heroLovers(s).includes(npc as NpcId);

function joinLover(s: GameState, npc: NpcId): void {
  const L = loverStore(s);
  if (!L.id) { L.id = npc; L.day = s.day; } else if (!isLover(s, npc)) (L.more ??= []).push(npc);
  // 噂は同じ棟の人から広まる。ほかの恋人の耳には、主人公の前でばれるまで入れない（core/dating.ts の鉢合わせ）
  const info = addInfo(s, { id: `lover_${npc}`, kind: 'rumor', text: t('lv.rumor', { a: shortName(s, 'hero'), b: shortName(s, npc) }), truth: true, about: ['hero', npc], source: npc, value: 1, tags: ['lover'] });
  const house = s.actors[npc].house;
  for (const id of aliveIds(s)) if (id !== 'hero' && !isLover(s, id) && s.actors[id].house === house) learn(s, id, info.id, npc, LOVER.rumorConf);
}

/** 恋人と別れる。真同盟の約束も無くなる（友好度の下がりは、呼ぶ側で決める） */
export function dropLover(s: GameState, npc: NpcId): boolean {
  if (!s.lover || !isLover(s, npc)) return false;
  const rest = heroLovers(s).filter((x) => x !== npc);
  s.lover.id = rest[0];
  s.lover.more = rest.slice(1);
  if (s.trueAllies) s.trueAllies = s.trueAllies.filter((x) => x !== npc);
  return true;
}

const knownLovers = (s: GameState, npc: NpcId): NpcId[] => heroLovers(s).filter((x) => x !== npc && !!s.actors[npc]?.knows[`lover_${x}`]);
/** その恋人の事を、承知の上だと話した人か */
export const acceptedRival = (s: GameState, npc: CharId, rival: CharId): boolean => !!s.lover?.okWith?.[npc as NpcId]?.includes(rival as NpcId);
/** この人が知っている、主人公のほかの恋人（承知の上だと話した相手は除く） */
export const knownRival = (s: GameState, npc: NpcId): NpcId | null => knownLovers(s, npc).find((x) => !acceptedRival(s, npc, x)) ?? null;
/** いま知っている恋人の事を、承知の上とする */
export function acceptRivals(s: GameState, npc: NpcId): void {
  (loverStore(s).okWith ??= {})[npc] = [...new Set([...(s.lover!.okWith![npc] ?? []), ...knownLovers(s, npc)])];
}

/** その人が恋人の候補になる人か（異性・色恋 1 以上・既婚でない・台詞がある）。友好度と条件の場面は見ない */
export function loverType(s: GameState, npc: NpcId): boolean {
  const def = NPC_BY_ID[npc];
  if (!def || !loverPerson(npc) || MARRIED.has(npc)) return false;
  return def.gender !== s.hero.gender && (ROMANCE[npc] ?? 0) >= 1;
}

/** 気持ちを伝えられる相手か（友好度 50 から。2026-12-24 本人）。返事が「まだ待って」だった日は、もう聞けない */
export function canAskLover(s: GameState, npc: NpcId): boolean {
  if (!loverType(s, npc) || isLover(s, npc) || !s.actors[npc]?.alive || !s.actors.hero.alive || npcPartnerOf(s, npc)) return false;
  if (friendOf(s, npc) < FRIEND.unlock.confess && !isTrueAlly(s, npc)) return false;
  return loverOpen(s, npc) || s.lover?.told?.[npc] !== s.day;
}

/** 返事をもらえる所まで来ているか（友好度 80 から。ヴィクター・ワットは、先に済ませておく話がある） */
export function loverOpen(s: GameState, npc: NpcId): boolean {
  if (friendOf(s, npc) < FRIEND.unlock.lover && !isTrueAlly(s, npc)) return false;
  const P = loverPerson(npc);
  if (P?.needSeen && !s.seen.includes(P.needSeen)) return false;
  if (P?.needFlag && s.flags[P.needFlag] === undefined && (P.needFlagUnless ?? []).some((id) => !!s.actors[id])) return false;
  return true;
}

/** もう気持ちを伝えた相手か */
export const loverTold = (s: GameState, npc: NpcId): boolean => s.lover?.told?.[npc] !== undefined || worryHeard(s, npc) || worrySolved(s, npc);
/** 気持ちを伝えた（返事は「まだ待って」）。初めてなら true */
export function tellLove(s: GameState, npc: NpcId): boolean {
  const first = !loverTold(s, npc);
  (loverStore(s).told ??= {})[npc] = s.day;
  if (first) noteOutcome(s, npc, 'loverWait', 'lover');
  return first;
}

// ---------------- 向こうから迫る・告白する恋人と、NPC どうしの恋人（2026-12-17 本人） ----------------
// レックスは女性の主人公に何度も迫る（断るはいつも出せて損は無い。「分かった」を選んだ時だけ恋人）。モニカは男性の主人公に自分から告白する。
// 主人公が見捨てた女性（見なかったことにする・告白を断る）は、翌日以降レックスと付き合うことがある。本人の口で理由を言い、話の中で良いことにはしない。
// 別れ話に付き添えば別れる（男性の主人公は取り返せる）。付き合っている間は、その人と主人公は恋人になれない。印は s.flags の npcLover_<id>（相手の id）と npcLoverDay_<id>（日）。

/** NPC どうしの恋人の相手 */
export const npcPartnerOf = (s: GameState, npc: CharId): NpcId | null => {
  const v = s.flags[`npcLover_${npc}`];
  return typeof v === 'string' ? (v as NpcId) : null;
};
export function setNpcLovers(s: GameState, a: NpcId, b: NpcId): void {
  if (!s.actors[a]?.alive || !s.actors[b]?.alive || npcPartnerOf(s, a) || npcPartnerOf(s, b) || isLover(s, a) || isLover(s, b)) return;
  for (const [x, y] of [[a, b], [b, a]] as const) { s.flags[`npcLover_${x}`] = y; s.flags[`npcLoverDay_${x}`] = s.day; }
}
export function splitNpcLovers(s: GameState, a: NpcId): void {
  const b = npcPartnerOf(s, a);
  for (const x of b ? [a, b] : [a]) { delete s.flags[`npcLover_${x}`]; delete s.flags[`npcLoverDay_${x}`]; }
}

/** 向こうから迫られた・告白された時に「分かった」を選んで恋人になる（友好度 100 も悩みの答えも要らない。真同盟の効き目は持つ） */
export function formLoverAccepted(s: GameState, npc: NpcId): boolean {
  if (!loverType(s, npc) || isLover(s, npc) || !s.actors[npc]?.alive || !s.actors.hero.alive || npcPartnerOf(s, npc)) return false;
  if (!(s.trueAllies ??= []).includes(npc)) s.trueAllies.push(npc);
  const L = loverStore(s);
  if (!L.solved.includes(npc)) L.solved.push(npc);
  joinLover(s, npc);
  return true;
}

/** 主人公が一度切り出して、答えを外したままの人か（悩みは一度聞いている） */
export const worryHeard = (s: GameState, npc: NpcId): boolean => s.lover?.missed[npc] !== undefined;
/** 悩みの話をもう聞けるか（外した日は翌日から） */
export const worryReady = (s: GameState, npc: NpcId): boolean => (s.lover?.missed[npc] ?? -1) < s.day;
export const worrySolved = (s: GameState, npc: NpcId): boolean => !!s.lover?.solved.includes(npc);

/** 答えの並び（画面に出す順。悩みを解く答えの位置は人と日で変わる）。外した答えは次から出さない */
export function answerOrder(s: GameState, npc: NpcId): number[] {
  const n = loverPerson(npc)?.answers.length ?? 0;
  const shift = (s.day + npc.length) % Math.max(1, n);
  return Array.from({ length: n }, (_, i) => (i + shift) % n).filter((i) => !s.lover?.tried?.[npc]?.includes(i));
}

/** 悩みに答える。0 番目が悩みを解く答え */
export function answerWorry(s: GameState, npc: NpcId, idx: number): boolean {
  const L = loverStore(s);
  if (idx !== 0) { L.missed[npc] = s.day; ((L.tried ??= {})[npc] ??= []).push(idx); noteOutcome(s, npc, 'loverMiss', 'lover'); return false; }
  if (!L.solved.includes(npc)) L.solved.push(npc);
  return true;
}

/** 恋人になる。真同盟の効き目も持つ。噂は同じ棟の人から広まる */
export function formLover(s: GameState, npc: NpcId): boolean {
  if (!canAskLover(s, npc) || !loverOpen(s, npc)) return false;
  if (!isTrueAlly(s, npc) && !formTrueAlliance(s, npc, FRIEND.unlock.lover)) return false;
  joinLover(s, npc);
  noteOutcome(s, npc, 'lover', 'lover');
  return true;
}

/**
 * 消灯前、恋人の方から部屋へ誘いに来るか（2026-12-24）。前は主人公が自分で訪ねない限り、恋人のいる夜も何も起きなかった。1 晩に 1 回、同じ生活棟にいる時だけ。
 * 恋人が何人かいれば、日ごとに順番に来る。引数の minute は今の時刻（分）。来てもらう間と、部屋での時間が残るように、着替えの少し後から消灯の 50 分前まで
 */
export function loverCallDue(s: GameState, minute: number): NpcId | null {
  if (s.phase !== 'night' || !s.actors.hero.alive || s.actors.hero.house !== 'living') return null;
  if (minute < CLOCK.nightwear + 25 || minute > CLOCK.curfew - 50 || s.flags[loverCallKey(s)]) return null;
  const lvs = heroLovers(s).filter((x) => s.actors[x]?.alive && s.actors[x].house === 'living');
  return lvs.length ? lvs[s.day % lvs.length] : null;
}
export const loverCallKey = (s: GameState): string => `loverCall:${s.day}`;

/** 恋人の場面がまだか（各場所 1 回） */
export const loverEventDue = (s: GameState, place: LoverPlace, npc: NpcId): boolean => isLover(s, npc) && !s.lover!.seen.includes(`${place}:${npc}`);
export function markLoverEvent(s: GameState, place: LoverPlace, npc: NpcId): void {
  if (isLover(s, npc)) loverStore(s).seen.push(`${place}:${npc}`);
}

/** 恋人の噂を聞いた人の反応（冷やかし・嫉妬。1 人 1 回。2 人目の恋人の時に、もう一度お祝いは言わない）。無ければ null。恋人どうしの事は core/dating.ts の鉢合わせ */
export function loverReaction(s: GameState, npc: NpcId): { kind: 'tease' | 'jealous'; line: LoverLine; lover: NpcId } | null {
  if (isLover(s, npc)) return null;
  const lv = heroLovers(s).find((x) => !!s.actors[npc]?.knows[`lover_${x}`]);
  if (!lv || s.lover!.seen.some((k) => k.startsWith('react:') && k.endsWith(`:${npc}`))) return null;
  const f = friendOf(s, npc);
  const p = loverPerson(npc);
  if (p && loverType(s, npc) && f >= LOVER.jealousFriend) return { kind: 'jealous', line: p.jealous, lover: lv };
  if (f < LOVER.teaseFriend) return null;
  return { kind: 'tease', line: p?.tease ?? DATA.tease[npc] ?? DATA.generic.tease, lover: lv };
}
export function markLoverReaction(s: GameState, npc: NpcId, lv: NpcId): void {
  if (isLover(s, lv)) loverStore(s).seen.push(`react:${lv}:${npc}`);
}
