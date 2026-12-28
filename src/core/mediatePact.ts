/**
 * 仲介（第三者を通した交渉。2026-12-28 本人）の記録と、仲介で組んだ約束が破られた時の決まり。
 * 仲介の始め方・通りやすさは core/mediate.ts。ここは裏切りの記録（npc/negotiation.ts・core/aftermath.ts）から呼ばれるので、小さく分けてある。
 */
import DATA from '../data/mediate.json';
import type { CharId, NpcId } from '../data/characters';
import { fillChat } from './approachChat';
import { noteAfter, type AfterTone } from './afterline';
import { addFriend } from './friendship';
import { lifeOf } from './life';
import { adjustRel, shortName } from './state';
import type { GameState } from './types';
import { lineText } from '../i18n/data';
import { fixCalls } from '../npc/lineCtx';

export type MedKey = 'cant' | 'sure' | 'unsure' | 'fee' | 'jeal' | 'jealGo' | 'go' | 'b1' | 'b2' | 'okA' | 'okP' | 'ng' | 'miss' | 'face' | 'sorry' | 'plead' | 'got' | 'no' | 'cOk' | 'cNo'
  | 'open' | 'boastQ' | 'fix' | 'pass' | 'yes' | 'nah' | 'thx' | 'oath';
export const MEDIATE_DATA = DATA as unknown as { people: Record<string, Partial<Record<MedKey, [string, string?][]>>> };

/** 組み方：ally＝同盟、pledge＝次の競技で協力する約束 */
export type MedKind = 'ally' | 'pledge';
/** 頼みごと（今、歩いている 1 件だけ）。side hero＝主人公が頼んだ、npc＝断られた NPC の側から来た */
export interface Errand {
  side: 'hero' | 'npc'; med: NpcId; who: NpcId; kind: MedKind; day: number; phase: string; wing: string;
  /** go＝相手の所へ、talk＝話している、back＝主人公の所へ戻る・頼みに来る */
  step: 'go' | 'talk' | 'back';
  until: number;
  result?: MedKind | 'no' | 'miss';
  boast?: boolean; fee?: number; score?: number; jeal?: boolean;
  /** 主人公が付けた条件（npc 側） */
  cond?: 'medal' | 'info';
}
export interface MedOpen { who: NpcId; med: NpcId; kind: MedKind; day: number; boast?: boolean; score: number }
export interface MedPact { who: NpcId; med: NpcId; kind: MedKind; day: number; side: 'hero' | 'npc' }
export interface MedState {
  /** 主人公の誘いを断った人 */
  refused: { who: NpcId; day: number; kind: MedKind }[];
  /** 主人公が最後に頼んだ日と、頼んだ相手 */
  asked: number; askedWho?: NpcId;
  /** その日、引き受けなかった組（`仲介役:相手`） */
  cant: Record<string, number>;
  /** 主人公に誘いを断られた人 */
  heroNo: { who: NpcId; day: number; at: number; kind: MedKind }[];
  /** 最後に NPC の側から頼みに来た日 */
  came: number;
  cur?: Errand;
  open: MedOpen[]; pacts: MedPact[];
  /** 「自分より先に守る」と話を合わせた相手と、確かめる日 */
  oaths: { who: NpcId; day: number }[];
}

export function medOf(s: GameState): MedState {
  const l = lifeOf(s) as ReturnType<typeof lifeOf> & { mediate?: MedState };
  return (l.mediate ??= { refused: [], asked: 0, cant: {}, heroNo: [], came: 0, open: [], pacts: [], oaths: [] });
}

/** 台詞（1 つずつ箱に出す）。x＝話題の相手 */
export function medLines(s: GameState, npc: NpcId, key: MedKey, x?: CharId): [string, string][] {
  const v = { you: shortName(s, 'hero'), x: x ? shortName(s, x) : '' };
  return (MEDIATE_DATA.people[npc]?.[key] ?? []).map(([text, e]) => [fixCalls(npc, fillChat(lineText(text), v, npc)), e ?? 'normal']);
}
/** 次に話しかけた時に、続けて言う（1 つの一言にまとめる） */
export function medAfter(s: GameState, npc: NpcId, key: MedKey, x: CharId | undefined, tone: AfterTone, first = false): void {
  const l = medLines(s, npc, key, x);
  if (!l.length) return;
  noteAfter(s, npc, { id: `mediate:${key}`, tone, lines: [[(first ? l.slice(0, 1) : l).map((q) => q[0]).join('\n'), l[l.length - 1][1]]] });
}

/** 仲介で組んだ約束の重さが続く日数・破った時の増減（仮の決め 2026-12-28） */
export const PACT = { days: 2, heroTrust: -15, heroWary: 8, heroFriend: -8, npcTrust: -15 } as const;

/**
 * 仲介で組んだ 2 人の間の約束が破られた。主人公が破ると、間に入った人の信頼も失う。相手が破ると、間に入った人が相手を信用しなくなり、主人公に謝る。
 * 1 つの約束につき 1 回だけ
 */
export function mediatedBreak(s: GameState, breaker: CharId, victim: CharId): void {
  const other = breaker === 'hero' ? victim : victim === 'hero' ? breaker : null;
  if (!other) return;
  const m = medOf(s), p = m.pacts.find((x) => x.who === other);
  m.pacts = m.pacts.filter((x) => x.who !== other);
  if (!p || s.day - p.day > PACT.days || !s.actors[p.med]?.alive) return;
  if (breaker === 'hero') {
    adjustRel(s, p.med, 'hero', { trust: PACT.heroTrust, wary: PACT.heroWary });
    addFriend(s, 'hero', p.med, PACT.heroFriend, `mediate:face:${s.day}`);
    // 相手の側から頼まれて受けた約束では、紹介した側ではないので、最初の一文だけ
    medAfter(s, p.med, 'face', other, 'awkward', p.side === 'npc');
  } else {
    adjustRel(s, p.med, other, { trust: PACT.npcTrust });
    medAfter(s, p.med, 'sorry', other, 'awkward');
  }
}
