/**
 * 大会の競技の割り当て（日程）。大会の始めに全日程を一度に決め、セーブに残す（state.lineup）。
 * - 各日の人数に合う競技だけを候補にし、同じ大会で同じ競技（と同じ系統）は 1 回だけ。
 * - 1 日決めるたびに「残りの日がまだ全部埋まるか」を二部マッチングで確かめ、埋まらなくなる競技は選ばない。
 *   日を決める順番も毎回ばらばらにする（大人数の日から順に決めると、終盤がいつも同じ競技になるため）。
 * - 抽選が成り立つのは「日程が埋まる」ことの確認だけで、競技の面白さや公平さの確認ではない（docs/lineup.md）。
 * 古いセーブ（lineup なし）は CONFIG.schedule の並びのまま。
 */
import LINEUP from '../data/lineup.json';
import { CONFIG, scheduleFor } from '../data/config';
import { Rng } from './rng';
import type { GameState } from './types';

export interface PoolEntry { id: string; players: number[]; family: string }
export interface Pool { mode: 'fixed' | 'draw'; pool: PoolEntry[] }
export interface Lineup {
  main: string[];
  prison: (string | null)[];
  /** 日ごとの候補から抽選した日の、候補の一覧（data/lineup.json の daily。表示と確認のため。古いセーブには無い） */
  daily?: Record<string, string[]>;
}

/** その日のクラウン・マッチの候補（data/lineup.json の daily。書いていない日は空） */
export const dailyCandidates = (day: number): string[] => ((LINEUP as unknown as { daily?: Record<string, unknown> }).daily?.[String(day)] as string[] | undefined) ?? [];

/**
 * 日ごとのクラウン・マッチを候補から抽選する（本人の決定 2026-12-01）。候補が 1 本の日はその競技に決める（DAY2 のアウトブレイク。2 本目は考え中）。
 * 大会の種（seed）と日から決まるので、同じ大会では何度呼んでも同じ。結果は state.lineup.main に書き、セーブに残る。
 * すでに抽選した日（lineup.daily にある日）は引き直さない。
 */
export function drawDailyMains(state: GameState, days: number[] = CONFIG.schedule.map((d) => d.day)): void {
  const L = state.lineup;
  if (!L) return;
  L.daily ??= {};
  let changed = false;
  for (const day of days) {
    const cands = dailyCandidates(day);
    if (!cands.length || L.daily[String(day)]) continue;
    const pick = Rng.derive(state.seed, `daily:${day}`).pick(cands);
    L.main[dayIndex(day)] = pick;
    L.daily[String(day)] = [...cands];
    changed = true;
  }
  // メインが変わったら、奈落マッチを今のメインに合わせて引き直す（日程表のメインの系統で外れていた奈落版が候補に戻る。
  // 例：DAY2 のメインがフラッグ・フラッシュ M02 でなくなったので、奈落版 Q02 も抽選に入る。本人 2026-12-01）
  if (changed) redrawPrisons(state);
}

/**
 * 既存のセーブで、まだ始まっていない日のクラウン・マッチを今の候補（data/lineup.json の daily）に合わせる。
 * 2026-12-13 本人「本編に入れてください」：DAY4 を四択の回廊（cq）→ クラウン・サバイバル（ls）、DAY5 をフォールス・ハンド（fh）へ。
 * drawDailyMains は新しい大会（useNewDay1）でしか呼ばれず、抽選済みの日（lineup.daily）は引き直さないため、ここで読み込み時に差し替える。
 * - 対象は「はじめから」の新しい大会（flags.proto === 'day1'）だけ。終わった日・今日の競技が始まった後（説明に入った後）は変えない。
 * - 今の割り当てが候補に入っていればそのまま（候補が複数の日に引き直さない）。奈落マッチは変えない（ls・fh は系統を持たない）。
 * 戻り値は差し替えた日。
 */
export function refreshFutureMains(state: GameState): number[] {
  const L = state.lineup;
  if (!L || state.flags?.proto !== 'day1') return [];
  L.daily ??= {};
  const out: number[] = [];
  const started = (day: number) =>
    day < state.day || (day === state.day && (!['prologue', 'morning', 'gather'].includes(state.phase) || (state.match?.kind === 'main' && state.match.day === day)));
  for (const d of CONFIG.schedule) {
    const cands = dailyCandidates(d.day);
    if (!cands.length || started(d.day)) continue;
    const cur = L.main[dayIndex(d.day)];
    if (cands.includes(cur)) { L.daily[String(d.day)] = [...cands]; continue; }
    L.main[dayIndex(d.day)] = Rng.derive(state.seed, `daily:${d.day}`).pick(cands);
    L.daily[String(d.day)] = [...cands];
    out.push(d.day);
  }
  return out;
}

/** 奈落マッチの割り当てを、今のメインの並びに合わせて引き直す（同じ系統はメインと奈落で 1 回だけ） */
export function redrawPrisons(state: GameState, prison: Pool = PRISON_POOL): void {
  const L = state.lineup;
  if (!L || prison.mode === 'fixed') return;
  const fam = new Set(L.main.map((id) => [...MAIN_POOL.pool, ...prison.pool].find((e) => e.id === id)?.family).filter((f): f is string => !!f));
  L.prison = drawPrisonDays(prison, Rng.derive(state.seed, 'lineup:prison'), fam);
}

/**
 * 決まった日の奈落マッチを、絞った候補から選ぶ（lineup.json の prison.focus）。
 * 本人 2026-12-11「奈落マッチは絞る」：DAY1・DAY2 はナンバー・リレーとツイン・リンク（どちらも 2 人 1 組）を 1 本ずつ、順番は抽選。
 * 絞った日の競技はメインの系統と重なっても出す（DAY4 以降のメインはまだ仮の並びのため）。残りの日は、絞った競技とその系統を除いて今まで通り抽選。
 */
export interface PrisonFocus { days: number[]; ids: string[] }
export const focusOf = (prison: Pool): PrisonFocus | undefined => (prison as Pool & { focus?: PrisonFocus }).focus;

function drawPrisonDays(prison: Pool, rng: Rng, usedFamilies: Set<string>): (string | null)[] {
  const days = dayCounts();
  const pre = days.filter((d) => d.prison > 0);
  const focus = focusOf(prison);
  const picked = new Map<number, string>();
  if (focus) {
    const ids = rng.shuffle([...focus.ids]);
    let k = 0;
    for (const d of pre) {
      if (!focus.days.includes(d.day)) continue;
      const fit = ids.filter((id) => prison.pool.find((e) => e.id === id)?.players.includes(d.prison));
      if (!fit.length) continue;
      picked.set(d.day, fit[k++ % fit.length]);
    }
  }
  const focusIds = new Set(picked.values());
  const restPool = prison.pool.filter((e) => !focusIds.has(e.id));
  const used = new Set([...usedFamilies, ...prison.pool.filter((e) => focusIds.has(e.id)).map((e) => e.family)]);
  const rest = pre.filter((d) => !picked.has(d.day));
  const draw = drawPool(rest.map((d) => d.prison), restPool, rng, used);
  return days.map((d) => (d.prison === 0 ? null : picked.get(d.day) ?? draw[rest.findIndex((x) => x.day === d.day)]));
}

export const MAIN_POOL = LINEUP.main as Pool;
export const PRISON_POOL = LINEUP.prison as Pool;

/** 日ごとの人数（メイン、奈落）。決勝の日（奈落 0 人）は null */
const dayCounts = () => CONFIG.schedule.map((d) => ({ day: d.day, players: d.players, prison: d.prison }));

/** 残りの日（人数の列）に、使っていない系統の競技を重複なしで割り当てられるか */
export function fillable(counts: number[], pool: PoolEntry[], usedFamilies: Set<string>): boolean {
  const cand = pool.filter((e) => !usedFamilies.has(e.family));
  // 系統ごとに 1 つだけ使えるので、系統を「割り当て先」にする
  const fam = new Map<string, Set<number>>();
  for (const e of cand) {
    const s = fam.get(e.family) ?? new Set<number>();
    for (const n of e.players) s.add(n);
    fam.set(e.family, s);
  }
  const fams = [...fam.keys()];
  const owner = new Map<string, number>();
  const tryDay = (i: number, seen: Set<string>): boolean => {
    for (const f of fams) {
      if (!fam.get(f)!.has(counts[i]) || seen.has(f)) continue;
      seen.add(f);
      const o = owner.get(f);
      if (o === undefined || tryDay(o, seen)) { owner.set(f, i); return true; }
    }
    return false;
  };
  return counts.every((_, i) => tryDay(i, new Set()));
}

/**
 * 人数の列に競技を割り当てる。usedFamilies は他の割り当て（メイン）で使った系統。戻り値は日の順の競技 ID。
 * 割り当てられない時は例外（データの誤り。テストで見張る）。
 */
export function drawPool(counts: number[], pool: PoolEntry[], rng: Rng, usedFamilies: Set<string> = new Set()): string[] {
  const used = new Set(usedFamilies);
  if (!fillable(counts, pool, used)) throw new Error('lineup: この候補では日程が埋まりません');
  const out: string[] = new Array(counts.length);
  const order = rng.shuffle(counts.map((_, i) => i));
  for (let k = 0; k < order.length; k++) {
    const i = order[k];
    const rest = order.slice(k + 1).map((j) => counts[j]);
    const cands = rng.shuffle(pool.filter((e) => e.players.includes(counts[i]) && !used.has(e.family)));
    const pick = cands.find((e) => fillable(rest, pool, new Set([...used, e.family])));
    if (!pick) throw new Error('lineup: 割り当ての途中で詰まりました');
    out[i] = pick.id;
    used.add(pick.family);
  }
  return out;
}

/** 大会の全日程を決める（大会の始めに 1 回） */
export function drawLineup(seed: number, main: Pool = MAIN_POOL, prison: Pool = PRISON_POOL): Lineup {
  const rng = Rng.derive(seed, 'lineup');
  const days = dayCounts();
  // 決勝の日は M11 で固定（相談・補助なしの 2 人戦）。抽選するのは決勝より前の日だけ
  const pre = days.filter((d) => d.prison > 0);
  const mainIds = main.mode === 'fixed' ? days.map((d) => scheduleFor(d.day).main) : [...drawPool(pre.map((d) => d.players), main.pool, rng), ...days.filter((d) => d.prison === 0).map((d) => scheduleFor(d.day).main)];
  const fam = new Set(mainIds.map((id) => [...main.pool, ...prison.pool].find((e) => e.id === id)?.family).filter((f): f is string => !!f));
  const prisonIds = prison.mode === 'fixed' ? days.map((d) => (d.prison > 0 ? (scheduleFor(d.day).prisonGame as string) : null)) : drawPrisonDays(prison, rng, fam);
  return { main: mainIds, prison: prisonIds };
}

const dayIndex = (day: number) => {
  const i = CONFIG.schedule.findIndex((d) => d.day === day);
  return i < 0 ? CONFIG.schedule.length - 1 : i;
};

/** その日のクラウン・マッチ（古いセーブは日程表のまま） */
export function mainOf(state: GameState | null | undefined, day: number): string {
  return state?.lineup?.main[dayIndex(day)] ?? scheduleFor(day).main;
}

/** その日の奈落マッチ（決勝の日は null） */
export function prisonOf(state: GameState | null | undefined, day: number): string | null {
  if (scheduleFor(day).prison === 0) return null;
  return state?.lineup?.prison[dayIndex(day)] ?? scheduleFor(day).prisonGame;
}

/** 2 人 1 組で、始めに組み決めをする奈落マッチ（matches/pairdraft.ts、2026-12-11 本人） */
export const PAIR_MATCHES: readonly string[] = ['q03', 'q05'];

/**
 * 今日の奈落マッチが組み決めのある試合で、まだ始まっていなければ、その 4 人（それ以外は null）。
 * 自由時間の「奈落マッチで組もう」の約束（ui/talk.ts）と、その約束の印（npc/negotiation.ts の commit）に使う。
 */
export function pairMatchPlayers(state: GameState): GameState['today']['prisonRanking'] | null {
  if (!state.today.mainRanking || state.today.prisonRanking) return null;
  if (state.match?.kind === 'prison' && state.match.day === state.day) return null;
  const id = prisonOf(state, state.day);
  if (!id || !PAIR_MATCHES.includes(id)) return null;
  const ps = (Object.keys(state.actors) as NonNullable<GameState['today']['prisonRanking']>).filter((p) => state.actors[p].alive && state.actors[p].house === 'prison');
  return ps.length === 4 ? ps : null;
}
