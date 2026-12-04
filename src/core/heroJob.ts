/**
 * 主人公の職業（2026-12-04 本人：オープニングで選ぶ）。会話イベントの台詞と反応が職業で変わる。
 * 選んだ id は s.flags.heroJob。候補と台詞は data/opening.json の hero.jobs。
 */
import data from '../data/opening.json';
import { lineText } from '../i18n/data';
import type { GameState } from './types';

export type HeroJob = 'sales' | 'student' | 'nurse' | 'parttime';
export interface JobDef { id: HeroJob; label: string; short: string; line: string; e?: string }
export const HERO_JOBS: readonly JobDef[] = (data as unknown as { hero: { jobs: JobDef[] } }).hero.jobs;
export const JOB_QUESTION: string = (data as unknown as { hero: { jobQuestion: string } }).hero.jobQuestion;

/** 主人公の職業（まだ選んでいなければ null） */
export function heroJob(s: GameState): HeroJob | null {
  const j = s.flags.heroJob;
  return typeof j === 'string' && HERO_JOBS.some((x) => x.id === j) ? (j as HeroJob) : null;
}

/** 名札などに出す短い職業名 */
export function heroJobShort(s: GameState): string | null {
  const j = heroJob(s);
  const d = j ? HERO_JOBS.find((x) => x.id === j) : undefined;
  return d ? lineText(d.short) : null;
}
