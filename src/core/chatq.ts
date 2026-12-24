/**
 * 雑談の中の、相手からの質問（本人の指示 2026-11-30）。答えが相手の性格に合えば友好度が少し上がり、合わなければ少し下がる。
 * - 出せる数は日が進むほど増える（DAY n までに、1 人につき n 問まで）。1 日に 1 人 1 問。同じ質問は二度出ない。
 * - 正解は無い。どの答えが響くかは相手の性格（data/characters の personality）で決まる。文は i18n の chatq.<id>.*。
 */
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { addFriend } from './friendship';
import type { GameState } from './types';

type Trait = 'greed' | 'loyalty' | 'ambition' | 'morality' | 'risk' | 'explore' | 'dominance' | 'independence' | 'initiative' | 'followership';
/** 答えが響く性格。'-' で始まると低いほど響く。'mid' はどの人にもふつう */
type Pull = Trait | `-${Trait}` | 'mid';

export const CHAT_QUESTIONS: { id: string; answers: Pull[] }[] = [
  { id: 'value', answers: ['ambition', 'loyalty', 'independence'] },
  { id: 'betray', answers: ['dominance', 'morality', '-risk'] },
  { id: 'gamble', answers: ['risk', '-risk', 'mid'] },
  { id: 'lead', answers: ['initiative', 'followership', 'independence'] },
  { id: 'spare', answers: ['greed', 'morality', 'explore'] },
  { id: 'secret', answers: ['explore', '-explore', 'ambition'] },
];

export const CHAT_GAIN = { good: 3, ok: 1, bad: -2 } as const;

const asked = (s: GameState, npc: CharId) => CHAT_QUESTIONS.filter((q) => s.flags[`chatq:${npc}:${q.id}`]).length;

/** 今日、この人から出る質問（無ければ null）。DAY n までに n 問、1 日 1 問 */
export function nextQuestion(s: GameState, npc: NpcId): (typeof CHAT_QUESTIONS)[number] | null {
  if (s.flags[`chatqDay:${npc}:${s.day}`]) return null;
  if (asked(s, npc) >= s.day) return null;
  // 人ごとに順番を変える（同じ順で全員から同じ質問が来ないように）
  let h = 7;
  for (const c of npc) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const left = CHAT_QUESTIONS.map((_, i) => CHAT_QUESTIONS[(h + i) % CHAT_QUESTIONS.length]).filter((q) => !s.flags[`chatq:${npc}:${q.id}`]);
  // 別の人から今日か昨日に聞かれた質問は後回し（DAY5 に聞かれた「メダルが余ったら」を、DAY6 の朝に別の人も聞いた。12-25 通し）
  return left.find((q) => s.day - Number(s.flags[`chatqAsked:${q.id}`] ?? -9) > 1) ?? left[0] ?? null;
}

/** 答えへの受け止め（good / ok / bad）。乱数は使わない */
export function judgeAnswer(npc: NpcId, pull: Pull): keyof typeof CHAT_GAIN {
  if (pull === 'mid') return 'ok';
  const per = NPC_BY_ID[npc].personality as Record<Trait, number>;
  const v = pull.startsWith('-') ? 100 - per[pull.slice(1) as Trait] : per[pull as Trait];
  return v >= 62 ? 'good' : v <= 38 ? 'bad' : 'ok';
}

/** 答えた：記録して友好度を動かす。受け止めを返す */
export function answerQuestion(s: GameState, npc: NpcId, qid: string, i: number): keyof typeof CHAT_GAIN {
  const q = CHAT_QUESTIONS.find((x) => x.id === qid)!;
  s.flags[`chatq:${npc}:${qid}`] = i + 1;
  s.flags[`chatqDay:${npc}:${s.day}`] = true;
  s.flags[`chatqAsked:${qid}`] = s.day;
  const r = judgeAnswer(npc, q.answers[i]);
  addFriend(s, 'hero', npc, CHAT_GAIN[r], `chatq:${qid}`);
  return r;
}

/** 質問を出したが答えずにやめた：その日はもう出さない（何度も開いて出し直せない） */
export function skipQuestion(s: GameState, npc: NpcId, qid?: string): void {
  if (qid) s.flags[`chatqAsked:${qid}`] = s.day;
  s.flags[`chatqDay:${npc}:${s.day}`] = true;
}
