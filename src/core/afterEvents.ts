/**
 * 出来事ごとの「最初の一言」の割り当て（2026-12-23）。台詞は data/after_lines.json（人ごと・14 種類）、出す仕組みは core/afterline.ts。
 * 受け持ち：持ちかけ（talk_events）・水回り・夜の訪問・鉢合わせ・恋人・誕生日・抜け出し・直談判。生活の場面（life_scenes*）は場面のデータに直接書く。
 * 二枚舌（乗ると言って本人に知らせる）は、相手はまだ気づいていないので「乗った」と同じ一言になる。
 */
import data from '../data/after_lines.json';
import { noteAfter, type AfterTone } from './afterline';
import type { GameState } from './types';
import type { CharId, NpcId } from '../data/characters';

export type AfterClass = 'yes' | 'no' | 'kind' | 'cold' | 'night' | 'nightNo' | 'mishap' | 'mishapOk' | 'lover' | 'loverMiss' | 'loverWait' | 'bday' | 'sneak' | 'rumorSorry' | 'rumorBad';
const LINES = data as unknown as Record<string, Partial<Record<AfterClass, [string, string]>>>;
const TONE: Partial<Record<AfterClass, AfterTone>> = { cold: 'awkward', mishap: 'awkward', loverMiss: 'awkward', rumorBad: 'awkward' };

export function noteOutcome(s: GameState, npc: CharId | null | undefined, cls: AfterClass, id: string): void {
  const l = npc && LINES[npc]?.[cls];
  if (npc && l) noteAfter(s, npc, { id: `${id}:${s.day}`, tone: TONE[cls] ?? 'light', lines: [l] });
}

/** 出来事の「題.答え」→ 一言の種類。ここに無い答えは、あとを引かない（いつものあいさつのまま） */
const TALK: Record<string, AfterClass> = {
  'calc_top.join': 'yes', 'calc_top.tip': 'yes', 'calc_top.refuse': 'no',
  'calc_low.help': 'yes', 'calc_low.pass': 'no', 'calc_pact.yes': 'yes', 'calc_pact.third': 'yes',
  'calc_join.welcome': 'yes', 'calc_join.cond': 'yes', 'calc_join.solo': 'no',
  'ask_probe.accept': 'yes', 'ask_probe.trade': 'yes', 'ask_probe.betray': 'yes', 'ask_probe.refuse': 'no',
  'ask_pester.mediate': 'kind',
  'spec_lowest.team': 'kind', 'spec_lowest.lend': 'kind', 'spec_lowest.listen': 'kind', 'spec_lowest.refuse': 'cold',
  'spec_heroLow.accept': 'yes', 'spec_heroLow.terms': 'yes', 'spec_heroLow.refuse': 'no',
  'spec_prisonBack.promise': 'yes', 'spec_prisonBack.gift': 'kind',
  'spec_triangle.ignore': 'cold',
  'spec_date.yes': 'lover', 'spec_date.no': 'no',
  'spec_beg.give': 'kind', 'spec_begF.give': 'kind', 'spec_beg.refuse': 'no', 'spec_begF.refuse': 'no',
  'rumor_reached.sorry': 'rumorSorry', 'rumor_reached.defiant': 'rumorBad',
  'job_sales.pitch': 'yes', 'job_sales.flatter': 'yes', 'job_sales.decline': 'no', 'job_student.study': 'yes', 'job_student.solo': 'no',
  'job_stylist.cut': 'kind', 'job_stylist.refuse': 'no', 'job_stylist2.yes': 'yes', 'job_stylist2.no': 'no',
  'job_exec.deal': 'yes', 'job_exec.haggle': 'yes', 'job_exec.refuse': 'no', 'job_actor.play': 'yes', 'job_actor.lead': 'yes', 'job_actor.real': 'no',
  'job_artist.sign': 'kind', 'job_artist.sing': 'kind', 'job_oilheir.lend': 'kind', 'job_oilheir.deal': 'kind', 'job_oilheir.refuse': 'no',
};
export function noteTalkOutcome(s: GameState, npc: NpcId, ev: string, choice: string): void {
  const c = TALK[`${ev}.${choice}`];
  if (c) noteOutcome(s, npc, c, `talk:${ev}`);
}

const WASH: Record<string, AfterClass> = {
  'sh_queue.yield': 'kind', 'sh_towel.give': 'kind', 'sh_towel.take': 'cold', 'sh_forgot.bring': 'kind', 'sh_forgot.leave': 'cold',
  'wc_broken.fix': 'kind', 'wc_broken.leave': 'cold', 'wc_paper.give': 'kind', 'wc_paper.ignore': 'cold', 'wc_line.yield': 'kind',
  'x_stuck.enter': 'kind', 'x_stuck.tell': 'kind',
};
export function noteWashOutcome(s: GameState, npc: NpcId | null | undefined, ev: string, pick: string): void {
  const c = WASH[`${ev}.${pick}`];
  if (c) noteOutcome(s, npc, c, `wash:${ev}`);
}
/** 点検用 */
export const AFTER_TABLES = { TALK, WASH, LINES } as const;
