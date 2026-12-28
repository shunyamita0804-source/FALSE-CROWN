/**
 * 終盤（DAY9〜、残り4人以下）に、同じ棟に残った人と話す時の話題（2026-12-28。docs/late_nights.md）。画面には触れない（流れは app/lateTalks.ts、台詞は data/late_talks.json）。
 * 主人公の棟に1〜2人しかいない日は、同じ人に何度も話しかける。前は再会のあいさつとそぶり、脱落の翌日の人は「言葉少なに手元を見ている」だけが続いた。
 * - その日の2回目からの話しかけと、相手から来る「ちょっといい？」で出す。最初の1回は、今までどおり試合の感想やあいさつ（core/matchTalk.ts）
 * - 同じ話は大会で1回だけ。1つ話したら LATE_TALK.gap 分は次を出さない
 * - 脱落の翌日に一人で過ごしている人（aftermath.ts の mournOf）は、人が少ない日は一度話しかけると話し始め、その後はふだんどおりになる
 * 友好度が少し動くだけで、競技の勝ち負けには効かない。
 */
import DATA from '../data/late_talks.json';
import { fillNames, twinOf, type CharId, type NpcId } from '../data/characters';
import { FINAL_DAY } from '../data/config';
import { lineText } from '../i18n/data';
import { heroAlt } from '../npc/heroAlt';
import { callS, fillPerson, fixCalls } from '../npc/lineCtx';
import { griefKey, mournOf } from './aftermath';
import { CLOCK, clockMinutes } from './clock';
import { LATE_WINDOW, wingMates } from './lateNights';
import { aliveIds, aliveNpcs, rel, shortName } from './state';
import type { GameState } from './types';

export const LATE_TALK = {
  /** この人数から（主人公を入れて）。DAY9 の朝が4人 */
  alive: 4,
  fromDay: 9,
  /** 同じ人が次の話を始めるまでの間（ゲーム内の分） */
  gap: 25,
  friend: 2,
  /** 見えない警戒・敵意がこの値を超えた相手は、打ち明け話をしない（会話の画面の greetWary と同じ線） */
  wary: 60,
  hostility: 40,
} as const;

export type AskKey = 'home' | 'change' | 'fear' | 'do' | 'if';
export type LateTalkKey = 'g1' | 'g1t' | 'first' | 'quiet' | 'worry' | 'left' | 'secret' | 'after' | 'final' | 'last' | 'cell' | 'wait' | 'cold' | AskKey;
/** [台詞の箱, 表情] */
export type LateBox = [string[], string];
interface Topic { lines: LateBox; replies?: LateBox[] }
type Person = Partial<Record<LateTalkKey, Topic>> & Record<'trC' | 'trD', Topic>;
const NPCS = (DATA as unknown as { npcs: Partial<Record<string, Person>> }).npcs;
export const lateTopic = (npc: CharId, key: LateTalkKey): Topic | undefined => NPCS[npc]?.[key];
export const lateTrace = (npc: CharId, key: 'trC' | 'trD'): string[] => NPCS[npc]?.[key].lines[0] ?? [];
/** 返事の数（選ぶ文は locales の lt.<鍵>.<番号>） */
export const LATE_ASKS: Record<AskKey, number> = { home: 3, change: 3, fear: 3, do: 2, if: 2 };

export interface LateTalk { npc: NpcId; key: LateTalkKey; vars: { gone?: NpcId; x?: NpcId; y?: NpcId } }

const saidKey = (npc: NpcId, key: string) => `lateTalk:${npc}:${key}`;
const atKey = (npc: NpcId) => `lateTalkAt:${npc}`;
const stamp = (s: GameState): number => s.day * 1440 + clockMinutes(s);

/** 人が少ない終盤の、館で過ごす時間か */
export const lateFew = (s: GameState): boolean =>
  s.day >= LATE_TALK.fromDay && s.actors.hero.alive && aliveIds(s).length <= LATE_TALK.alive && (s.phase === 'morning' || s.phase === 'house' || s.phase === 'night');

export const lateWary = (s: GameState, npc: NpcId): boolean => {
  const r = rel(s, npc, 'hero');
  return r.wary > LATE_TALK.wary || r.hostility > LATE_TALK.hostility;
};

/** その人がいちばん好きだった、もういない人（双子の片方は別の言い方が要るので外す） */
export function missedMost(s: GameState, npc: NpcId): NpcId | null {
  const c = Object.values(s.actors).filter((a) => a.id !== 'hero' && !a.alive && a.id !== twinOf(npc)).map((a) => a.id as NpcId);
  return c.sort((a, b) => rel(s, npc, b).like - rel(s, npc, a).like || a.localeCompare(b))[0] ?? null;
}

/** 今の時刻と棟で合う話を、出す順に */
function keysNow(s: GameState, npc: NpcId): LateTalkKey[] {
  const m = clockMinutes(s), prison = s.actors.hero.house === 'prison', eve = s.day === FINAL_DAY - 1, final = s.day >= FINAL_DAY;
  // 奈落棟で話すのは、奈落マッチを控えた午後だけ（夜と朝は1人しか残らない）
  if (prison) return s.phase !== 'house' || m >= CLOCK.prison ? [] : eve ? ['cell', 'wait'] : ['if', 'cell', 'wait'];
  if (s.phase === 'morning') return m >= CLOCK.prep ? [] : final ? (m < LATE_WINDOW.dawn.from ? ['final'] : ['last', 'final']) : ['quiet', 'home', 'first'];
  if (s.phase === 'house') return ['worry', 'left', 'first', 'change'];
  // 夜。一緒に何かをするのは、2人の夕食（LATE_WINDOW.table）が終わってから、消灯前の話が始まる前まで
  const act: LateTalkKey[] = m >= LATE_WINDOW.table.to && m < LATE_WINDOW.eve.from - 25 && s.actors.hero.pos.room === 'dining' && s.actors[npc].pos.room === 'dining' ? ['do'] : [];
  return eve ? ['fear', ...act, 'after', 'secret', 'change', 'left'] : [...act, 'left', 'secret', 'change'];
}

/** いまこの人が話し始める話。無ければ null（いつもの会話） */
export function lateTalkDue(s: GameState, npc: NpcId): LateTalk | null {
  if (!lateFew(s) || !NPCS[npc] || !wingMates(s).includes(npc)) return null;
  const fresh = (key: LateTalkKey) => !s.flags[saidKey(npc, key)];
  const wary = lateWary(s, npc);
  const mourn = s.phase === 'night' ? null : mournOf(s);
  if (mourn?.npc === npc && !s.flags[griefKey(s)]) {
    if (wary) return null;
    const gone = mourn.gone as NpcId;
    return { npc, key: twinOf(npc) === gone ? 'g1t' : 'g1', vars: { gone } };
  }
  const last = Number(s.flags[atKey(npc)] ?? -1e9);
  if (stamp(s) - last < LATE_TALK.gap) return null;
  if (wary) return fresh('cold') ? { npc, key: 'cold', vars: {} } : null;
  for (const key of keysNow(s, npc)) {
    if (!fresh(key)) continue;
    if (key === 'worry') {
      const down = aliveNpcs(s).filter((n) => s.actors[n].house === 'prison');
      // 双子の片方が下にいる時の心配は、別の場面（data/twin_alt.json）が受け持つ
      if (down.length !== 2 || down.includes(twinOf(npc) as NpcId)) continue;
      return { npc, key, vars: { x: down[0], y: down[1] } };
    }
    if (key === 'left') {
      const gone = missedMost(s, npc);
      if (gone) return { npc, key, vars: { gone } };
      continue;
    }
    return { npc, key, vars: {} };
  }
  return null;
}

/** 話した印（同じ話は大会で1回）。脱落の翌日の話の後は、その日はふだんどおりに過ごす */
export function noteLateTalk(s: GameState, t: LateTalk): void {
  if (t.key === 'g1' || t.key === 'g1t') s.flags[griefKey(s)] = true;
  else s.flags[saidKey(t.npc, t.key)] = s.day;
  s.flags[atKey(t.npc)] = stamp(s);
}

/** 差し込みを埋めた文（人の呼び方は話す人に合わせる） */
export function fillLate(s: GameState, npc: NpcId, text: string, v: LateTalk['vars'] = {}): string {
  const vars: Record<string, string> = { you: shortName(s, 'hero') };
  for (const [k, id] of Object.entries(v)) { const n = shortName(s, id); vars[k] = n; vars[`${k}S`] = callS(npc, n); }
  return fillNames(fixCalls(npc, Object.entries(vars).reduce((x, [k, n]) => fillPerson(npc, x, k, n), heroAlt(lineText(text)))));
}
