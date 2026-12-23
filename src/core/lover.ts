/**
 * 恋人（2026-12-06 本人案「メダルを優勝の鍵に」の 5 本目。設計案の「真同盟と恋人」）。
 *
 * - 友好度 100 で、異性なら「真同盟を結ぶ」か「恋人になる」を選べる。どちらも自動では結ばず、主人公から切り出す（2 人で話す時）。
 * - 恋人を選べる人：異性・色恋の度合い 1 以上・既婚でない（ダニーとアルバートは既婚なので真同盟だけ）。
 *   ヴィクターは夜の話「写真立て」を聞いた後だけ。台詞の無い人（ノーラ・マルタ）は選べない。恋人は 1 人まで。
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
  worry: LoverLine[];
  answers: string[];
  wrong: LoverLine; right: LoverLine;
  phoneAsk?: LoverLine; call?: LoverLine[]; after?: LoverLine; afterPeek?: LoverLine;
  warn?: LoverLine; photo?: LoverLine[];
  ask: LoverLine; yes: LoverLine;
  events: Record<LoverPlace, LoverEvent>;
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
  /** 恋人（1 人まで） */
  id?: NpcId;
  day?: number;
  /** 悩みの答えを外した日（その日はもう聞けない） */
  missed: Partial<Record<NpcId, number>>;
  /** 悩みを解いた人（「少し考えさせて」の後は、悩みの話をせずに答えを待っている） */
  solved: NpcId[];
  /** 見た場面（恋人の場面・冷やかし・嫉妬） */
  seen: string[];
}

export function loverStore(s: GameState): LoverState {
  return (s.lover ??= { missed: {}, solved: [], seen: [] });
}

export const loverPerson = (npc: CharId): LoverPerson | undefined => DATA.people[npc as NpcId];
export const loverOf = (s: GameState): NpcId | null => s.lover?.id ?? null;
export const isLover = (s: GameState, npc: CharId): boolean => !!s.lover?.id && s.lover.id === npc;

/** その人が恋人の候補になる人か（異性・色恋 1 以上・既婚でない・台詞がある）。友好度と条件の場面は見ない */
export function loverType(s: GameState, npc: NpcId): boolean {
  const def = NPC_BY_ID[npc];
  if (!def || !loverPerson(npc) || MARRIED.has(npc)) return false;
  return def.gender !== s.hero.gender && (ROMANCE[npc] ?? 0) >= 1;
}

/** 今「恋人になる」を切り出せるか */
export function canAskLover(s: GameState, npc: NpcId): boolean {
  if (!loverType(s, npc) || loverOf(s) || !s.actors[npc]?.alive || !s.actors.hero.alive || npcPartnerOf(s, npc)) return false;
  if (friendOf(s, npc) < FRIEND.unlock.trueAlly && !isTrueAlly(s, npc)) return false;
  const P = loverPerson(npc);
  if (P?.needSeen && !s.seen.includes(P.needSeen)) return false;
  if (P?.needFlag && s.flags[P.needFlag] === undefined && (P.needFlagUnless ?? []).some((id) => !!s.actors[id])) return false;
  return true;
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
  if (!loverType(s, npc) || loverOf(s) || !s.actors[npc]?.alive || !s.actors.hero.alive || npcPartnerOf(s, npc)) return false;
  if (!(s.trueAllies ??= []).includes(npc)) s.trueAllies.push(npc);
  const L = loverStore(s);
  L.id = npc;
  L.day = s.day;
  if (!L.solved.includes(npc)) L.solved.push(npc);
  const info = addInfo(s, { id: `lover_${npc}`, kind: 'rumor', text: t('lv.rumor', { a: shortName(s, 'hero'), b: shortName(s, npc) }), truth: true, about: ['hero', npc], source: npc, value: 1, tags: ['lover'] });
  const house = s.actors[npc].house;
  for (const id of aliveIds(s)) if (id !== 'hero' && id !== npc && s.actors[id].house === house) learn(s, id, info.id, npc, LOVER.rumorConf);
  return true;
}

/** 悩みの話をもう聞けるか（外した日は翌日から） */
export const worryReady = (s: GameState, npc: NpcId): boolean => (s.lover?.missed[npc] ?? -1) < s.day;
export const worrySolved = (s: GameState, npc: NpcId): boolean => !!s.lover?.solved.includes(npc);

/** 答えの並び（画面に出す順。悩みを解く答えの位置は人と日で変わる） */
export function answerOrder(s: GameState, npc: NpcId): number[] {
  const n = loverPerson(npc)?.answers.length ?? 0;
  const shift = (s.day + npc.length) % Math.max(1, n);
  return Array.from({ length: n }, (_, i) => (i + shift) % n);
}

/** 悩みに答える。0 番目が悩みを解く答え */
export function answerWorry(s: GameState, npc: NpcId, idx: number): boolean {
  const L = loverStore(s);
  if (idx !== 0) { L.missed[npc] = s.day; noteOutcome(s, npc, 'loverMiss', 'lover'); return false; }
  if (!L.solved.includes(npc)) L.solved.push(npc);
  return true;
}

/** 恋人になる。真同盟の効き目も持つ。噂は同じ棟の人から広まる */
export function formLover(s: GameState, npc: NpcId): boolean {
  if (!canAskLover(s, npc)) return false;
  if (!isTrueAlly(s, npc) && !formTrueAlliance(s, npc)) return false;
  const L = loverStore(s);
  L.id = npc;
  L.day = s.day;
  const info = addInfo(s, { id: `lover_${npc}`, kind: 'rumor', text: t('lv.rumor', { a: shortName(s, 'hero'), b: shortName(s, npc) }), truth: true, about: ['hero', npc], source: npc, value: 1, tags: ['lover'] });
  const house = s.actors[npc].house;
  for (const id of aliveIds(s)) if (id !== 'hero' && id !== npc && s.actors[id].house === house) learn(s, id, info.id, npc, LOVER.rumorConf);
  noteOutcome(s, npc, 'lover', 'lover');
  return true;
}

/** 恋人の場面がまだか（各場所 1 回） */
export const loverEventDue = (s: GameState, place: LoverPlace): boolean => !!loverOf(s) && !s.lover!.seen.includes(`${place}:${s.lover!.id}`);
export function markLoverEvent(s: GameState, place: LoverPlace): void {
  const L = loverStore(s);
  if (L.id) L.seen.push(`${place}:${L.id}`);
}

/** 恋人の噂を聞いた人の反応（冷やかし・嫉妬。1 人 1 回）。無ければ null */
export function loverReaction(s: GameState, npc: NpcId): { kind: 'tease' | 'jealous'; line: LoverLine } | null {
  const lv = loverOf(s);
  if (!lv || lv === npc || !s.actors[npc]?.knows[`lover_${lv}`]) return null;
  const key = `react:${lv}:${npc}`;
  if (s.lover!.seen.includes(key)) return null;
  const f = friendOf(s, npc);
  const p = loverPerson(npc);
  if (p && loverType(s, npc) && f >= LOVER.jealousFriend) return { kind: 'jealous', line: p.jealous };
  if (f < LOVER.teaseFriend) return null;
  return { kind: 'tease', line: p?.tease ?? DATA.tease[npc] ?? DATA.generic.tease };
}
export function markLoverReaction(s: GameState, npc: NpcId): void {
  const lv = loverOf(s);
  if (lv) loverStore(s).seen.push(`react:${lv}:${npc}`);
}
