/**
 * 消灯後に部屋を出て歩いた NPC を、廊下の固定カメラの記録に残す（翌朝の番組で流れる。2026-12-30 本人
 * 「これ主人公しか映ってないので、他の NPC も……夜徘徊してたやつとかも出すようにしてほしい」）。
 * 映るのは、その夜に本当に起きていた人だけ：抜け出しの夜に会える人の表（core/nightOut.ts の nightPlan）と同じ物を使う。
 * 主人公が抜け出した夜はその夜の表、眠った夜は同じ乱数の表なので、「抜け出していたら会えた人」と必ず一致する。
 */
import { nightPlan, NIGHT_ROOMS, type NightPlan } from './nightOut';
import { recordCam, tvOf } from './tvshow';
import type { CharId } from '../data/characters';
import type { GameState } from './types';

/** 映った行き先（館の部屋の名前の鍵。冷蔵庫はリビングの中） */
export type RoamPlace = 'fridge' | 'study' | (typeof NIGHT_ROOMS)[number];

/** その夜の分を 1 度だけ残す。plan を渡さなければ（眠った夜）、その夜の表をここで引く */
export function noteRoam(s: GameState, plan?: NightPlan): void {
  const done = (tvOf(s).cam?.[s.day] ?? []);
  if (done.some((c) => c.kind === 'roam' || c.kind === 'roamPair')) return;
  // 主人公が部屋を訪ねた・訪ねてきた・一緒に抜け出した人は、その人と主人公の映像の方に映る
  const busy = new Set<CharId>(done.flatMap((c) => [c.a, ...(c.b ? [c.b] : [])]));
  const p = plan ?? nightPlan(s, null);
  const out: { id: CharId; to: RoamPlace }[] = [];
  for (const r of NIGHT_ROOMS) { const n = p.rooms[r]; if (n) out.push({ id: n, to: r }); }
  if (p.fridge) out.push({ id: p.fridge, to: 'fridge' });
  const seen = out.filter((x) => !busy.has(x.id));
  if (p.study && !p.study.pair.some((n) => busy.has(n))) recordCam(s, { kind: 'roamPair', a: p.study.pair[0], b: p.study.pair[1], cam: 'H2', place: 'study' });
  if (seen.length) recordCam(s, { kind: 'roam', a: seen[0].id, b: seen[1]?.id, cam: 'H2', place: seen[0].to, place2: seen[1]?.to });
}
