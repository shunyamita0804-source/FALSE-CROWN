/**
 * トゥルーエンドとアナザーエンドの決まり（2026-12-22 本人 OK の台本。台詞は data/ending_true.json、歩く場面は app/trueNight.ts、画面は ui/ending.ts）。
 * - 条件：生活棟と奈落棟の謎を両方解いた端末で優勝する（謎は別々の大会でもよい。core/records.ts bothSecrets）。難易度は問わない
 * - 流れ：授賞 → 優勝の夜（封筒の誘いに乗るか選ぶ。乗らなければ、ふだんの優勝の結末）→ 無人の館を歩いて書斎の奥へ → オブザーバーとの話と選択 → 断る＝E_TRUE／引き受ける＝E_ANOTHER
 * - 途中で閉じても続きから：flags.trueNight が今の段（award → walk → room → done。「選ぶ前に戻る」と choice、館を出た結末からは walk）。
 *   歩く段の中は flags.trueLetter（封筒を読んだ）と flags.trueGo（書斎へ行くと決めた）
 */
import trueJson from '../data/ending_true.json';
import { NPC_IDS, type NpcId } from '../data/characters';
import { recOf } from '../story/backgames';
import { bothSecrets } from './records';
import { endingMate, type EndLine } from './ending';
import { friendOf } from './friendship';
import { loverOf } from './lover';
import type { Meta } from '../save/save';
import type { GameState } from './types';

/** 主人公が女性の時だけ言い方が替わる文は { t, f } */
export type TrueText = string | { t: string; f: string };
export interface GateLines { hi: TrueText; left: TrueText; lover?: TrueText }
export type TrueLine = EndLine & { v?: string };
export const TRUE_END = trueJson as unknown as {
  ui: Record<'year' | 'true' | 'trueSub' | 'another' | 'anotherSub' | 'back' | 'decline' | 'accept' | 'guide' | 'guideIn' | 'notNow' | 'gotKey' | 'gotMedals' | 'visit' | 'leave', string>;
  omen: { living: TrueLine[]; prison: TrueLine[] };
  night: { lines: TrueLine[]; letter: string; after: TrueLine[]; choice: string; leave: TrueLine[]; look: { table: string; screen: string; door: string } };
  room: TrueLine[]; choice: string; decline: TrueLine[]; accept: TrueLine[]; morning: TrueLine[];
  gateLine: string; gateRival: string; gateSay: string;
  gate: Partial<Record<NpcId, GateLines>>; rival: Partial<Record<NpcId, GateLines>>;
  card: TrueLine[]; cardText: TrueLine; year: TrueLine[];
};

/** award＝授賞、walk＝館を歩く、room＝オブザーバーの部屋、choice＝その部屋の選ぶところから、done＝結末（s.ending） */
export type TrueStep = 'award' | 'walk' | 'room' | 'choice' | 'done';
/** 優勝の夜の途中か（途中なら、その段） */
export const trueStep = (s: GameState): TrueStep | null => (typeof s.flags.trueNight === 'string' ? (s.flags.trueNight as TrueStep) : null);

/** 優勝した時に、優勝の夜へ進むか。championId は決勝の結末（前の版の裏ルートを終えたセーブは E_TRUE） */
export const trueReady = (meta: Meta, championId: string): boolean => championId === 'E_TRUE' || bothSecrets(meta);

/** 門で待つ人の線（「打ち解けた」の段と同じ。仮の決め） */
export const GATE_FRIEND = 50;

/** 決勝の相手 */
export const finalRival = (s: GameState): NpcId | null => ((s.today.mainRanking ?? []).find((x) => x !== 'hero') as NpcId | undefined) ?? null;

/** 門で待つ人。相方 → 友好度の高い順に 3 人まで → 決勝の相手（再戦を申し込む）。先頭の人が話す */
export function gatePeople(s: GameState): { who: NpcId[]; as: 'mate' | 'friend' | 'rival' } | null {
  const mate = endingMate(s);
  if (mate && TRUE_END.gate[mate.npc]) return { who: [mate.npc], as: 'mate' };
  const near = NPC_IDS.filter((x) => TRUE_END.gate[x] && s.actors[x] && friendOf(s, x) >= GATE_FRIEND).sort((a, b) => friendOf(s, b) - friendOf(s, a)).slice(0, 3);
  if (near.length) return { who: near, as: 'friend' };
  const r = finalRival(s);
  return r && TRUE_END.rival[r] ? { who: [r], as: 'rival' } : null;
}

/** 最後の 1 行を足すか：脱落者インタビューで「待ってる」と約束した恋人（決勝の相手だった恋人は約束していない） */
export const loverPromised = (s: GameState, npc: NpcId): boolean => loverOf(s) === npc && !s.actors[npc]?.alive;

/** 主人公の約束の数（守った・破った） */
export function promiseCount(s: GameState): { kept: number; broken: number } {
  return {
    kept: s.deals.filter((d) => (d.from === 'hero' || d.to === 'hero') && d.status === 'fulfilled').length,
    broken: Number(s.flags.betrayals_hero ?? 0),
  };
}
/** 「3つ」。10 からは「10個」 */
export const countJa = (n: number): string => (n < 10 ? `${n}つ` : `${n}個`);

/** 台本の if の語 */
export function trueFacts(s: GameState): Set<string> {
  const f = new Set<string>();
  const { kept, broken } = promiseCount(s);
  if (kept) f.add('kept');
  if (broken) f.add('broke');
  if (endingMate(s)) f.add('mate');
  if (recOf(s, 'living').rewardDay !== null) f.add('livingNow');
  if (recOf(s, 'prison').rewardDay !== null) f.add('maskNow');
  // 出来事「オブザーバーはどこに？」（data/life_scenes_1216.json）を見た
  const life = s.life as { scenes?: { pairsDone?: string[] }; chat?: { used?: string[] } } | undefined;
  if (life?.scenes?.pairsDone?.includes('fam:observer')) f.add('sawObserver');
  // アレンの「この番組の優勝者が言ってた」話（data/approach_talk.json の s_fan）を聞いた
  if (life?.chat?.used?.includes('npc_17_allen:s_fan')) f.add('allenFan');
  return f;
}
