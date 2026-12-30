/**
 * 居場所の整合（2026-12-18 本人「ありえない状態でイベントが発生しないか。個室にいるのに・出ていったのに・入った瞬間に位置が被って」）。
 * 出来事や会話を始める前に「その人は本当にそこにいて、話せる状態か」を確かめる共通の部品。
 * - onStage：主人公と同じ部屋にいて、個室にこもっておらず、扉を通った直後・1 歩の途中でもなく、主人公と同じマスにいない
 * - summonable：見えない所から呼び寄せてよいか（主人公の部屋や、さっきまで主人公が見ていた人・個室の中・寝ている人は呼ばない）
 * - freezeCast：出来事の間、出る人をその場に留める（話の途中に歩いて出ていかない）
 * 部屋に入った時刻・主人公が最後に見た時刻は保存しない（読み込み直後は「ずっと前」の扱い）。
 */
import type { CharId } from '../data/characters';
import type { Actor, GameState } from '../core/types';
import { asleep } from '../core/morning';
import { cubicleOf } from './toilet';
import { enteredTime, heldForTalk, holdForCast } from './sim';

/** 主人公が同じ部屋で最後に見た時刻（simTime） */
const seenAt = new Map<string, number>();

/** 毎コマ：主人公と同じ部屋にいる人を「見た」と記録する（app/game.ts の tick） */
export function noteSeen(s: GameState): void {
  const room = s.actors.hero?.pos.room;
  if (!room) return;
  for (const a of Object.values(s.actors)) if (a?.alive && a.id !== 'hero' && a.pos.room === room) seenAt.set(a.id, s.simTime);
}

/** 扉を通った・移された直後か（ms 以内） */
export const justEntered = (s: GameState, id: CharId, ms = 900): boolean => s.simTime - (enteredTime(id) ?? -1e12) < ms;
/** 主人公がさっきまで見ていた人か（ms 以内に同じ部屋にいた） */
export const seenRecently = (s: GameState, id: CharId, ms = 8000): boolean => s.simTime - (seenAt.get(id) ?? -1e12) < ms;

/** 個室の出入りの途中・中にこもっている（扉の前まで歩いている途中は除く） */
export function inCubicle(s: GameState, id: CharId): boolean {
  const c = cubicleOf(s, id);
  return !!c && c.use.phase !== 'walk';
}

/**
 * その部屋で、目の前の相手として話せる状態か。
 * 主人公と同じ部屋（room を渡せばその部屋）・個室の中にいない・扉を通った直後でない・歩きかけでない・主人公と同じマスにいない
 */
export function onStage(s: GameState, id: CharId, room = s.actors.hero.pos.room): boolean {
  const a = s.actors[id];
  if (!a?.alive || a.pos.room !== room) return false;
  if (inCubicle(s, id)) return false;
  if (a.step || justEntered(s, id)) return false;
  const h = s.actors.hero;
  if (h.pos.room === room && a.pos.x === h.pos.x && a.pos.y === h.pos.y) return false;
  return true;
}

/**
 * 主人公を部屋に招いて待っている人・主人公を誘いに来る途中の人。ほかの出来事に出さない
 * （「後を追おう」と出たのに、部屋へ行くと相手がリビングへ連れて行かれていた。2026-12-24）
 */
export const awaitsHero = (a: Pick<Actor, 'goal'> | undefined): boolean => a?.goal?.note === 'host:hero' || a?.goal?.note === 'loverCall';

/**
 * 主人公から見えない所から、出来事の場所へ呼び寄せてよいか（暗転・「集まってきた」の間に移す人）。
 * 主人公と同じ部屋にいる人・ついさっきまで主人公が見ていた人（目の前から消える／別の所にいたのに先回りして見える）・
 * 個室の中の人・主人公と話している人・主人公の所へ向かっている人・違う棟の人は呼ばない
 */
export function summonable(s: GameState, id: CharId, to?: string, rouse = false): boolean {
  const a = s.actors[id];
  const h = s.actors.hero;
  if (!a?.alive || id === 'hero') return false;
  if (a.house && h.house && a.house !== h.house) return false;
  if (cubicleOf(s, id) || engaged(id, s) || a.goal?.target === 'hero' || awaitsHero(a)) return false;
  // もうその場所にいる人（主人公からは見えている。動かさずに使う）
  if (to && a.pos.room === to) return true;
  if (a.pos.room === h.pos.room || seenRecently(s, id)) return false;
  // 朝、まだ自分の部屋で眠っている人は連れ出さない（話し終えて部屋へ戻ると、また「寝ているみたい」になっていた。2026-12-30）。
  // rouse：早く起きて身支度に来ている人（朝の洗面の出来事）。部屋の外に出た時点で「起きた」印が付く（core/morning.ts の noteAwake）
  if (!rouse && asleep(s, id)) return false;
  return true;
}

/** ほかの出来事・会話に出ている最中か（呼び寄せない・別の出来事を始めない） */
export const engaged = (id: CharId, s?: GameState): boolean =>
  heldForTalk(id) || (!!s && (s.actors[id]?.sceneUntil ?? 0) > s.simTime);

/** 出来事の間、出る人をその場に留める（world/sim.ts の会話の足止めと同じ。歩きかけの 1 マスだけは歩き切る） */
export function freezeCast(ids: readonly CharId[], on: boolean): void {
  for (const id of ids) if (id !== 'hero') holdForCast(id, on);
}
