/**
 * 主人公の職業（2026-12-04 本人：オープニングで選ぶ）。選んだ id は s.flags.heroJob。候補と台詞は data/opening.json の hero.jobs。
 * - tier 1：はじめから（会社員・大学生・フリーター。2026-12-17 にオタクから替えた。オタクは参加者の NPC になるので hidden）
 * - tier 2：2周目から（会社役員・有名大学の学生・廃人）。有名度 1。見た目と、NPC ごとの好き嫌い（data/job_affinity.json）が変わる
 * - tier 3：課金の特別な職業（人気アイドル歌手・人気俳優・伝説のナンバーワンホスト・石油王の御曹司。女性は女優・キャバ嬢・石油王の娘）。有名度 2（最大）。見た目と周りの台詞が変わる
 * 解放の決まりは app/entitlement.ts（開発版は全部選べる）。
 * 2026-12-08 本人：美容師・ニート・人気美容師・脱獄犯は hidden（選べないだけ。古いセーブでその職業の人は今まで通り動く）。
 */
import data from '../data/opening.json';
import reactData from '../data/job_reactions.json';
import affData from '../data/job_affinity.json';
import { lineText } from '../i18n/data';
import type { Fame } from './fame';
import { FRIEND, friendOf, respectOf } from './friendship';
import { adjustRel, aliveNpcs } from './state';
import { SPEECH_STYLE, YOU } from '../npc/speech';
import { personaOne } from '../npc/persona';
import type { GameState } from './types';

export type HeroJob = 'sales' | 'student' | 'freeter' | 'otaku' | 'stylist' | 'neet' | 'exec' | 'elite' | 'haijin' | 'stylist2' | 'neet2' | 'artist' | 'actor' | 'host' | 'oilheir';
export type JobTier = 1 | 2 | 3;
/** secret：周りには伏せている職業（脱獄犯）。名札は short（無職）で、自己紹介に肩書きを出さない */
export interface JobDef { id: HeroJob; tier: JobTier; fame: 0 | 1 | 2; base?: HeroJob; secret?: boolean; label: string; short: string; line: string; e?: string; f?: { label?: string; short?: string; line?: string };
  /** 奈落棟に落ちた夜の独り言 */
  prisonLine?: string;
  /** 選択肢に出さない（2026-12-08 本人。データは古いセーブのために残す） */
  hidden?: boolean;
  /** はじめの職業でも、1 回最後まで遊ぶまで選べない（オタク） */
  afterPlay?: boolean;
  /** 自分の絵が届くまで借りる職業の絵（オタク＝ニート、廃人＝脱獄犯） */
  art?: HeroJob }

/** 主人公の性別で変わる呼び名と台詞（ホスト↔キャバ嬢、御曹司↔娘、俳優↔女優） */
export function jobText(d: JobDef, key: 'label' | 'short' | 'line', gender: 'm' | 'f'): string {
  return lineText((gender === 'f' ? d.f?.[key] : undefined) ?? d[key]);
}
export const HERO_JOBS: readonly JobDef[] = (data as unknown as { hero: { jobs: JobDef[] } }).hero.jobs;
export const JOB_QUESTION: string = (data as unknown as { hero: { jobQuestion: string } }).hero.jobQuestion;

/** 選択肢に並ぶ職業（hidden を除いた 10 個） */
export const PICKABLE_JOBS: readonly JobDef[] = HERO_JOBS.filter((j) => !j.hidden);

/** 選べる職業（tier 2・3 と、1 回遊ぶと開く職業は、解放されている時だけ。second＝一度結末まで遊んだ） */
export function jobsFor(open: { second: boolean; special: boolean }): JobDef[] {
  return PICKABLE_JOBS.filter((j) => (j.tier === 1 && (!j.afterPlay || open.second)) || (j.tier === 2 && open.second) || (j.tier === 3 && open.special));
}

/** 絵を借りている職業なら、借りる先の職業（無ければそのまま） */
export const jobArtId = (job: string): string => HERO_JOBS.find((x) => x.id === job)?.art ?? job;

/** 主人公の職業（まだ選んでいなければ null） */
export function heroJob(s: GameState): HeroJob | null {
  const j = s.flags.heroJob;
  return typeof j === 'string' && HERO_JOBS.some((x) => x.id === j) ? (j as HeroJob) : null;
}
export const heroJobDef = (s: GameState): JobDef | undefined => HERO_JOBS.find((x) => x.id === heroJob(s));

/** 職業の系統（格上げした職業は元の職業。台詞の書き分けは系統で引く） */
export const heroJobBase = (s: GameState): HeroJob | null => { const d = heroJobDef(s); return d ? d.base ?? d.id : null; };

/** 主人公の有名度（0 無名／1 少し有名／2 有名） */
export const heroFameLevel = (s: GameState): 0 | 1 | 2 => heroJobDef(s)?.fame ?? 0;
/** 自己紹介の知名度の表し方 */
export const heroFame = (s: GameState): Fame => (['none', 'known', 'famous'] as const)[heroFameLevel(s)];

/** 名札などに出す短い職業名 */
export function heroJobShort(s: GameState): string | null {
  const d = heroJobDef(s);
  return d ? jobText(d, 'short', s.hero.gender) : null;
}

// ---------------- 職業と NPC の好き嫌い（data/job_affinity.json、2026-12-04 本人OK）----------------

/**
 * 効き方：段（◎+2 ○+1 △-1 ×-2）× friend を最初の友好度に足す。アロー・ナイトで主人公を選ぶ点に 段 × arrow、
 * ♥（異性としての興味）の人は恋のお題で さらに 段 × heart × その人の色恋 × お題の恋の重み。試合や作戦には効かない
 */
export const JOB_AFF = { friend: 3, arrow: 0.03, heart: 0.04 } as const;
interface AffRow { by: string; v: number; heart?: boolean; g?: 'm' | 'f'; why?: string }
const AFF = (affData as unknown as { jobs: Partial<Record<HeroJob, AffRow[]>> }).jobs;

/** その人の、主人公の職業への好き嫌い（-2〜+2）と、異性としての興味があるか */
export function jobAffinity(s: GameState, npc: string): { v: number; heart: boolean } {
  const j = heroJob(s);
  const r = j ? (AFF[j] ?? []).find((x) => x.by === npc && (!x.g || x.g === s.hero.gender)) : undefined;
  return { v: r?.v ?? 0, heart: !!r?.heart };
}

/**
 * 特別な職業（有名度 2）の始まりの上乗せ（2026-12-04 本人がカードで選んだ値は +5・+5。
 * 2026-12-06 本人「友好度は 0 から、課金キャラは + で始められる」で、友好度が貴重になったので +10・+10 に上げた）
 */
export const FAME_START = { friend: 10, respect: 10 };

/**
 * 職業が決まった時に一度だけ：有名度 2 なら全員の友好度と尊敬度を上乗せする。
 * 職業の好き嫌い（◎○△×）は、2026-12-06 から友好度ではなく見えない好感（好意）に入れる（友好度は 0 から始まる決まり）
 */
export function applyJobStart(s: GameState): void {
  if (s.flags.jobStartDone || !heroJob(s)) return;
  s.flags.jobStartDone = true;
  s.friend ??= {};
  s.respect ??= {};
  const fame = heroFameLevel(s) >= 2;
  for (const n of aliveNpcs(s)) {
    const v = jobAffinity(s, n).v;
    if (v) adjustRel(s, n, 'hero', { like: v * JOB_AFF.friend, wary: v < 0 ? -v * 3 : 0 });
    if (fame) {
      s.friend[n] = Math.min(FRIEND.max, friendOf(s, n) + FAME_START.friend);
      s.respect[n] = Math.min(FRIEND.max, respectOf(s, n) + FAME_START.respect);
    }
  }
}

/** 奈落棟に落ちた夜の独り言（落ちた最初の夜だけ。続けて奈落棟にいる間は言わない）。無ければ null */
export function prisonNightLine(s: GameState): string | null {
  const d = heroJobDef(s);
  if (!d?.prisonLine || s.actors.hero.house !== 'prison') return null;
  const last = Number(s.flags.heroPrisonNight ?? -9);
  s.flags.heroPrisonNight = s.day;
  return last === s.day - 1 || last === s.day ? null : lineText(d.prisonLine);
}

// ---------------- 職業で変わる NPC の反応（data/job_reactions.json）----------------

export interface JobReact { by: string; text: string; e?: string; g?: 'm' | 'f' }
type Row5 = [string, string, string, string, string];
const REACT = reactData as unknown as {
  intro: Partial<Record<HeroJob, JobReact[]>>;
  first: Partial<Record<HeroJob, Row5>>;
  firstShort: Row5;
  firstOwn: Partial<Record<HeroJob, JobReact[]>>;
  visit: Partial<Record<HeroJob, Row5>>;
  /** その人だけの夜の訪問の一言（visit の口調の列より先に使う） */
  visitOwn?: Partial<Record<HeroJob, Record<string, string>>>;
  mishap: Partial<Record<HeroJob, Record<string, string>>>;
};
const STYLE_COL: Record<string, number> = { casual: 0, polite: 1, stern: 2, lady: 3, elder: 4 };

/**
 * 自己紹介への職業の反応：その場にいる人から 3 人まで（主人公の性別が合う物だけ）。
 * replace＝ふつうの初対面の反応の代わりに出す（周りに伏せている職業は足すだけ）
 */
export function jobIntroReactions(s: GameState, present: readonly string[]): { list: JobReact[]; replace: boolean } {
  const d = heroJobDef(s);
  if (!d) return { list: [], replace: false };
  const list = (REACT.intro[d.id] ?? []).filter((r) => present.includes(r.by) && (!r.g || r.g === s.hero.gender)).slice(0, 3);
  return { list, replace: !d.secret && list.length > 0 };
}

/**
 * 初めて 1 対 1 で話した時の一言（2026-12-04 本人OK）。場所を問わず、その人と最初の 1 回だけ。
 * 自己紹介の後なので「はじめまして」にはせず、自己紹介で言った職業を踏まえる。競技中は短い版。
 * つながりのある人は専用の一言。伏せている職業（脱獄犯）は、元の職業（ニート）の一言を使う。無ければ null
 */
export function jobFirstLine(s: GameState, npc: string, short: boolean): { text: string; e: string } | null {
  const d = heroJobDef(s);
  if (!d || s.flags[`jobFirst_${npc}`] || !(s.flags.introDone || s.flags[`introHeard_${npc}`])) return null;
  s.flags[`jobFirst_${npc}`] = true;
  // 何日も一緒に過ごした後に「〇〇の人だよね」とは言わない（2026-12-24 通し点検）。短い版は初日だけ
  if (short && s.day > 1) return null;
  const job = jobText(d, 'short', s.hero.gender);
  const fill = (t: string) => lineText(t).replace(/\{job\}/g, job).replace(/\{player\}/g, s.hero.name).replace(/\{you\}/g, YOU[npc] ?? 'あなた');
  const own = !short && (REACT.firstOwn[d.id] ?? []).find((r) => r.by === npc && (!r.g || r.g === s.hero.gender));
  if (own) return { text: fill(own.text), e: own.e ?? 'normal' };
  const jid = d.secret && d.base ? d.base : d.id;
  const row = short ? REACT.firstShort : REACT.first[jid];
  if (!row) return null;
  // その人の行（data/persona/<id>.json の job）が先。無ければ口調の型
  const mine = personaOne(npc, 'job', short ? 'firstShort' : `first.${jid}`);
  const text = mine ?? (row[STYLE_COL[SPEECH_STYLE[npc] ?? 'casual'] ?? 0] || row[0]);
  // 自己紹介の話は初日だけ
  if (s.day > 1 && /自己紹介|さっき|の人だよね|の方ですよね|の人よね/.test(text)) return null;
  return { text: fill(text), e: 'normal' };
}

/**
 * 夜に訪ねてきた人の最初の一言（扉を開けた時。2026-12-04 本人「一覧どおり全部」の④）。有名度のある職業だけ、その人と 1 回だけ。
 * 伏せている職業（脱獄犯）は無し。謝り・抗議で来た夜は呼ぶ側で出さない。無ければ null
 */
export function jobVisitLine(s: GameState, npc: string): string | null {
  const d = heroJobDef(s);
  const row = d && !d.secret ? REACT.visit[d.id] : undefined;
  if (!d || !row || s.flags[`jobVisit_${npc}`]) return null;
  s.flags[`jobVisit_${npc}`] = true;
  const job = jobText(d, 'short', s.hero.gender);
  const own = REACT.visitOwn?.[d.id]?.[npc] ?? personaOne(npc, 'job', `visit.${d.id}`);
  return lineText(own ?? (row[STYLE_COL[SPEECH_STYLE[npc] ?? 'casual'] ?? 0] || row[0])).replace(/\{job\}/g, job).replace(/\{player\}/g, s.hero.name).replace(/\{you\}/g, YOU[npc] ?? 'あなた');
}

/**
 * 鉢合わせの 1 回目の最初の一言（2026-12-04 本人OK）。特別な職業だけ、トイレ・シャワー共通。
 * いつもの最初の反応の前に足す（2 回目からは足さない。呼ぶ側で 1 回目かを見る）。無ければ null
 */
export function jobMishapLine(s: GameState, npc: string): string | null {
  const d = heroJobDef(s);
  const text = d ? REACT.mishap[d.id]?.[npc] : undefined;
  return text ? lineText(text).replace(/\{player\}/g, s.hero.name) : null;
}
