/**
 * 出来事の顔ぶれをその場にそろえる（2026-12-18 本人「ありえない状態でイベントが発生しないか」）。
 * 前は、誘う人（アロー・ナイトの進行役、夜の出来事の言い出し役、誕生日会の言い出し役など）が別の部屋にいるのに、
 * 主人公のいる部屋で話しかけてきて「みんなが集まってきた」と出ていた。
 * - castReady：出る人が、その部屋にもういるか、見えない所から呼べる状態か（個室の中・別の出来事の最中・さっき主人公が見ていた人は待つ）
 * - assemble：まだ来ていない人を、短い暗転の間にその部屋へ（目の前に急に湧かない）。話の間は出る人を留める
 */
import { G } from './game';
import { fade } from '../ui/dom';
import type { CharId, NpcId } from '../data/characters';
import type { GameState } from '../core/types';
import { enterDoor, placeHome, placeIn } from '../world/sim';
import { ROOMS, doorApproach, type DoorDef } from '../world/maps';
import { canEnter } from '../world/access';
import { standUp } from '../world/seats';
import { claimCast, noteSceneEnd } from '../core/sceneHold';
import { engaged, freezeCast, inCubicle, onStage, summonable } from '../world/presence';

const npcs = (ids: readonly (CharId | null | undefined)[]): NpcId[] => [...new Set(ids.filter((x): x is NpcId => !!x && x !== 'hero'))];

/**
 * 出る人がそろえられるか。もう部屋にいる人は、個室にこもっておらず別の出来事に出ていなければよい。
 * 来ていない人は、主人公から見えない所から呼べること。waited（待った長さ、ms）が長くなったら、さっき見た人も呼ぶ
 */
export function castReady(s: GameState, ids: readonly (CharId | null | undefined)[], room: string, waited = 0): boolean {
  if (castCallable(s, ids, room, waited)) return true;
  // 待っている間は、主人公が近づくのを待つだけの話し込みに、その人を留めさせない（core/sceneHold.ts）
  claimCast(npcs(ids), s.simTime);
  return false;
}

/** 今そろえられるかを見るだけ（待たない時。だれを呼べるかの候補選びなど） */
export function castCallable(s: GameState, ids: readonly (CharId | null | undefined)[], room: string, waited = 0): boolean {
  for (const id of npcs(ids)) {
    const a = s.actors[id];
    if (!a?.alive) return false;
    if (a.pos.room === room) {
      if (inCubicle(s, id) || engaged(id, s) || a.step) return false;
      continue;
    }
    if (summonable(s, id, room)) continue;
    // しばらく待っても来ない時：個室の中・別の出来事の最中・主人公の所へ向かっている人でなければ呼ぶ
    if (waited > 20_000 && !inCubicle(s, id) && !engaged(id, s) && a.goal?.target !== 'hero' && a.pos.room !== s.actors.hero.pos.room) continue;
    return false;
  }
  return true;
}

/** まだ部屋にいない人を、短い暗転の間にその部屋へ（主人公の近く）。出る人は話の間その場に留める。戻り値：留めた人（終わったら release に渡す）。at＝主人公から見て呼ぶ場所 */
export async function assemble(s: GameState, ids: readonly (CharId | null | undefined)[], room: string, at: { x: number; y: number } = { x: 0, y: 1 }): Promise<NpcId[]> {
  const cast = npcs(ids).filter((id) => s.actors[id]?.alive);
  const away = cast.filter((id) => s.actors[id].pos.room !== room);
  freezeCast(cast, true);
  for (const id of cast) { const a = s.actors[id]; a.goal = undefined; a.path = []; a.route = []; a.busyUntil = Math.max(a.busyUntil ?? 0, s.simTime + 20_000); }
  if (away.length) {
    await fade(true, 220);
    const h = s.actors.hero;
    for (const id of away) {
      standUp(s, id);
      placeIn(s, id, room, h.pos.room === room ? { x: h.pos.x + at.x, y: h.pos.y + at.y } : undefined);
    }
    await fade(false, 260);
  }
  // 歩きかけの 1 マスを歩き切ってから話す
  for (const id of cast) { const a = s.actors[id]; if (a.step) { a.pos.x = a.step.x; a.pos.y = a.step.y; a.step = undefined; } }
  return cast;
}

/** 出来事が終わった：留めていた人を、すぐふだんの行動へ戻す */
export function release(s: GameState, cast: readonly NpcId[]): void {
  freezeCast(cast, false);
  // 終わってすぐ、別の出来事やふつうの用件の声かけを始めない（core/sceneHold.ts の間。2026-12-30）
  if (cast.length) noteSceneEnd(s);
  for (const id of cast) {
    const a = s.actors[id];
    if (!a?.alive) continue;
    a.busyUntil = s.simTime + 1200;
    a.nextThink = s.simTime + 1200;
  }
}

/**
 * 隣の部屋から扉を通って入ってくる（扉の開く演出つき。主人公のいる部屋の側の扉は使わない）。入れたら true。
 * 呼ぶ人は見えない所にいること（summonable）。主人公の部屋へ訪ねてくる時・会の主役が入ってくる時
 */
export function comeIn(s: GameState, who: NpcId, room: string): boolean {
  const back = stepOut(s, who, room);
  return !!back && enterDoor(s, s.actors[who], back);
}

/** その部屋の扉の向こうへ出す（目の前で消えないよう、部屋にいる人には暗転の間に使う）。戻り値：部屋へ戻る扉 */
export function stepOut(s: GameState, who: NpcId, room: string): DoorDef | null {
  const r = ROOMS[room];
  for (const d of r?.doors ?? []) {
    const side = ROOMS[d.to];
    const back = side?.doors.find((x) => x.to === room);
    if (!side || !back || d.to === s.actors.hero.pos.room || !canEnter(s, who, room, back.lock)) continue;
    standUp(s, who);
    placeIn(s, who, d.to, doorApproach(side, back)[0]);
    return back;
  }
  return null;
}

/** 訪ねてきた人が帰る（主人公の見ていない所で、寝起きする場所へ） */
export function goHome(s: GameState, who: NpcId): void {
  if (!s.actors[who]?.alive) return;
  standUp(s, who);
  placeHome(s, who);
}

/** 目の前で話しかける人が、いま話せる状態か（world/presence.ts の onStage。G に依存しない呼び方の短縮） */
export const present = (id: NpcId): boolean => !!G.state && onStage(G.state, id);
