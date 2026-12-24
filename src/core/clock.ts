/**
 * ゲーム内時計（仕様 v10）。
 * 自由行動は実時間 1 秒 = ゲーム内 1 分。時刻は「フェーズ」と「フェーズの残り時間」から導く。
 * 残り時間は描画のフレームレートに関係なく経過時間ぶんだけ減るので、時刻は単調に進む。
 * 競技中、強制イベント中、手帳や設定を開いている間は進まない。
 */
import type { GameState, Phase } from './types';
import { FINAL_DAY } from '../data/config';

export const CLOCK = {
  /** 実時間 1 秒あたりのゲーム内の分 */
  minutesPerSecond: 1,
  /** 実時間に対する時計の進み方。0.46 は「ゲーム内の 1 分 ＝ 実時間 約 2.2 秒」（朝の自由時間 7:00〜12:00 が実時間 約 11 分）。
   * 実機で速すぎるとの指摘を受けて 1.0 → 0.7 → 0.5 → 0.35（2026-11-29 本人「生活の時間の経過をもう少し遅く」、
   * 2026-11-30 本人「時間が経つのが早いので、もう少し遅く」）。2026-12-05 本人「少し遅すぎる」→ 速すぎた 0.5 と遅すぎた 0.35 の間の 0.42。
   * 2026-12-23 本人「時間の進みをもう少し早く」→ 0.46（約 1 割速い。仮の値。戻す時はこの 1 つを 0.42 に）。
   * 会話・調べる・手帳などを開いている間は止まる */
  realRate: 0.46,
  wake: 7 * 60,
  breakfast: 8 * 60,
  /** 朝の番組（DAY 2 から毎朝 8:00、朝食の始まりと同じ時刻。強制で見る。core/tvshow.ts・app/tvshow.ts。12-10 本人「8:00 にして」） */
  show: 8 * 60,
  free: 9 * 60,
  prep: 11 * 60,
  main: 12 * 60,
  result: 14 * 60,
  houses: 14 * 60 + 30,
  prisonPrep: 17 * 60,
  prison: 18 * 60,
  merge: 19 * 60,
  // 夜の時間割（2026-12-05 本人「部屋着になった後の活動を増やしたい」→ 前倒し＋消灯 24:00）：
  // 19:00 脱落の発表、19:30 夕食、20:30 入浴（シャワーを浴びた人から部屋着）、21:00〜24:00 部屋着の時間、24:00 消灯
  dinner: 19 * 60 + 30,
  bath: 20 * 60 + 30,
  /** これより後は、シャワーを浴びた生活棟の人から部屋着（ui/art.ts の夜のギャップ）。21:30 には全員 */
  nightwear: 21 * 60,
  curfew: 24 * 60,
} as const;

/** 自由行動のフェーズごとの開始時刻と終了時刻（分） */
export const FREE_WINDOWS: Partial<Record<Phase, { from: number; to: number }>> = {
  // 朝はアラームで 6:00 から起きられる（core/morning.ts）。朝の始まりの残り時間は morningLeft で決める
  morning: { from: 6 * 60, to: CLOCK.main },
  house: { from: CLOCK.houses, to: CLOCK.prison },
  watch: { from: CLOCK.prison, to: CLOCK.merge },
  night: { from: CLOCK.merge, to: CLOCK.curfew },
};

/** 自由行動でないフェーズの時刻（競技中などは止まっている） */
const FIXED: Partial<Record<Phase, number>> = {
  prologue: CLOCK.wake,
  gather: CLOCK.main,
  gatherPrison: CLOCK.prison,
  rules: CLOCK.main,
  strategy: CLOCK.main,
  main: CLOCK.main,
  reward: CLOCK.result,
  prison: CLOCK.prison,
  elimination: CLOCK.merge,
  curfew: CLOCK.curfew,
  final: CLOCK.main,
  ending: CLOCK.main,
};

const msPerMinute = () => 1000 / CLOCK.minutesPerSecond;

/** フェーズの長さ（ミリ秒） */
export function phaseDuration(phase: Phase): number {
  const w = FREE_WINDOWS[phase];
  return w ? (w.to - w.from) * msPerMinute() : 0;
}

/** 朝の自由時間の長さ（起きた時刻から 12:00 まで、ミリ秒）。何もしなければ 7:00 から */
export const morningLeft = (wake: number = CLOCK.wake): number => (CLOCK.main - wake) * msPerMinute();

/** 現在のゲーム内時刻（その日の 0:00 からの分、端数あり） */
export function clockMinutes(s: Pick<GameState, 'phase' | 'phaseLeft'>): number {
  const w = FREE_WINDOWS[s.phase];
  if (!w) return FIXED[s.phase] ?? CLOCK.wake;
  const left = Math.max(0, Math.min(phaseDuration(s.phase), s.phaseLeft));
  return w.to - left / msPerMinute();
}

export function fmtClock(min: number): string {
  const m = Math.max(0, Math.floor(min + 1e-6));
  // 消灯（時計が止まる）はちょうど 24:00。予定表の「24:00 消灯」と表示をそろえる
  if (m === 24 * 60) return '24:00';
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export interface ScheduleItem {
  at: number;
  /** 文言キー（sched.*） */
  key: string;
  /** 絶対時刻の締切（全員が強制的に移動する） */
  hard?: boolean;
}

/** 1 日の予定（決勝の日は決勝まで） */
export function scheduleOf(day: number): ScheduleItem[] {
  // 朝の番組は DAY 2 から（2026-12-10 本人「時間を飛ばすのにテレビの番組が入ってない」）
  const show: ScheduleItem[] = day >= 2 ? [{ at: CLOCK.show, key: 'show' }] : [];
  if (day >= FINAL_DAY) return [
    { at: CLOCK.wake, key: 'wake' },
    // 番組は朝食と同じ 8:00。上の帯の「次」と「時間を進める」では番組の方を出す（同じ時刻は先の物だけ）
    ...show,
    { at: CLOCK.breakfast, key: 'breakfast' },
    { at: CLOCK.prep, key: 'prep' },
    { at: CLOCK.main, key: 'final', hard: true },
  ];
  return [
    { at: CLOCK.wake, key: 'wake' },
    // 番組は朝食と同じ 8:00。上の帯の「次」と「時間を進める」では番組の方を出す（同じ時刻は先の物だけ）
    ...show,
    { at: CLOCK.breakfast, key: 'breakfast' },
    { at: CLOCK.free, key: 'free' },
    { at: CLOCK.prep, key: 'prep' },
    { at: CLOCK.main, key: 'main', hard: true },
    { at: CLOCK.result, key: 'result' },
    { at: CLOCK.houses, key: 'houses' },
    { at: CLOCK.prisonPrep, key: 'prisonPrep' },
    { at: CLOCK.prison, key: 'prison', hard: true },
    { at: CLOCK.merge, key: 'merge' },
    { at: CLOCK.dinner, key: 'dinner' },
    { at: CLOCK.bath, key: 'bath' },
    { at: CLOCK.nightwear, key: 'nightwear' },
    { at: CLOCK.curfew, key: 'curfew', hard: true },
  ];
}

/**
 * 「時間を進める」の行き先（2026-12-05 本人「奈落マッチまで・食事までのように大きな区切りで刻めるように」）。
 * いまの自由時間の中にある予定を時刻の順に。最後（end）は自由時間の終わり＝今までの「次の集合時刻まで」
 */
export function skipTargets(s: Pick<GameState, 'phase' | 'phaseLeft' | 'day'>): (ScheduleItem & { end: boolean })[] {
  const w = FREE_WINDOWS[s.phase];
  if (!w) return [];
  const now = clockMinutes(s);
  return scheduleOf(s.day)
    .filter((x, i, all) => x.at > now + 0.5 && x.at <= w.to && all.findIndex((y) => y.at === x.at) === i)
    .map((x) => ({ ...x, end: x.at >= w.to }));
}

/** 次の予定と、それまでのゲーム内時間（分） */
export function nextSchedule(s: Pick<GameState, 'phase' | 'phaseLeft' | 'day'>): { item: ScheduleItem; inMin: number } | null {
  const now = clockMinutes(s);
  const item = scheduleOf(s.day).find((x) => x.at > now + 1e-6);
  return item ? { item, inMin: Math.ceil(item.at - now - 1e-6) } : null;
}

/** 締切の事前通知（ゲーム内 30 分前と 10 分前） */
export const NOTICE_BEFORE = [30, 10] as const;

/**
 * before から after の間にまたいだ予定と事前通知を返す。
 * 同じものを 2 度返さないための記録は呼び出し側が持つ（fired に入っているキーは返さない）。
 */
export function crossed(day: number, before: number, after: number, fired: Record<string, unknown>): { key: string; item: ScheduleItem; notice?: number }[] {
  const out: { key: string; item: ScheduleItem; notice?: number }[] = [];
  for (const item of scheduleOf(day)) {
    const k = `clk:${day}:${item.key}`;
    if (before < item.at && after >= item.at && !fired[k]) out.push({ key: k, item });
    if (item.hard) {
      // 食事などで時計がまとめて進み、30 分前と 10 分前を一度にまたいだ時は、近い方だけを実際の残りの分で知らせる
      const n = [...NOTICE_BEFORE].reverse().find((x) => before < item.at - x && after >= item.at - x && after < item.at && !fired[`${k}:-${x}`]);
      if (n) out.push({ key: `${k}:-${n}`, item, notice: Math.min(n, Math.max(1, Math.ceil(item.at - after))) });
    }
  }
  return out;
}

/** 朝食、夕食、入浴の時間帯か（NPC の生活行動用） */
export function lifeSlot(min: number): 'breakfast' | 'dinner' | 'bath' | null {
  if (min >= CLOCK.breakfast && min < CLOCK.free) return 'breakfast';
  if (min >= CLOCK.dinner && min < CLOCK.bath) return 'dinner';
  if (min >= CLOCK.bath && min < CLOCK.curfew) return 'bath';
  return null;
}

/** 古いセーブや設定変更で残り時間がフェーズの長さを超えていた場合に丸める */
export function clampPhaseLeft(s: Pick<GameState, 'phase' | 'phaseLeft'>): void {
  const d = phaseDuration(s.phase);
  if (d > 0 && s.phaseLeft > d) s.phaseLeft = d;
}
