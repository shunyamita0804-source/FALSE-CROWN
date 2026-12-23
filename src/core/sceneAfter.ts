/**
 * NPC どうしの出来事（life_scenes.json・life_scenes_1216.json）の後、次に話しかけた時の最初の一言
 * （2026-12-23 本人「普通に話しかけると何事もなかったみたいになることが現在でも多々ある」）。
 * 選択肢ごとの文は data/scene_after.json（元は tools/drama/after_*.txt）。出す仕組みは core/afterline.ts。
 * 選択肢に自分の一言（PairOption.later）がある人には、重ねて出さない。
 */
import type { GameState } from './types';
import type { NpcId } from '../data/characters';
import data from '../data/scene_after.json';
import { noteAfter, type AfterTone } from './afterline';
import type { PairOption } from './lifeScenes';

/** [話す人, 台詞, 表情, 重さ（無ければ軽い）] */
export type SceneAfterRow = [NpcId, string, string, AfterTone?];
export const SCENE_AFTER = data as unknown as {
  scenes: Record<string, Record<string, SceneAfterRow>>;
  pool: Partial<Record<NpcId, { warm: [string, string]; cold: [string, string] }>>;
};

/** ほかの人が「楽しかった」と言ってよい、気楽な出来事（色恋や付きまといの相談の後には言わせない） */
const EASY = /^(pair_|group_|rnd_|predict_|ghost_|where_|pillow_|koibana_|other_show|match_|dish_|ramen_|camera_|observer_)/;
const REX: NpcId = 'npc_25_rex';

export function sceneAfterRow(id: string, prison: boolean, index: number): SceneAfterRow | undefined {
  const S = SCENE_AFTER.scenes;
  return (prison ? S[`${id}/P`]?.[index] : undefined) ?? S[id]?.[index];
}

/** 選んだ後に呼ぶ。members＝その場の人（2 人組は a・b の順）、index＝元の並びの番号 */
export function noteSceneAfter(s: GameState, id: string, prison: boolean, members: readonly NpcId[], index: number, opt: PairOption): void {
  const row = sceneAfterRow(id, prison, index);
  const key = `scene:${id}`;
  members.forEach((who, i) => {
    if (opt.later?.s === who) return;
    if (row?.[0] === who) { noteAfter(s, who, { id: key, tone: row[3] ?? 'light', lines: [[row[1], row[2]]] }); return; }
    const p = SCENE_AFTER.pool[who];
    const v = opt.friend ? opt.friend[who] ?? 0 : (i === 0 ? opt.fa : opt.fb) ?? 0;
    if (!p || (v === 0 && members.includes(REX))) return;
    if (v < 0) noteAfter(s, who, { id: key, tone: 'awkward', lines: [p.cold] });
    else if (EASY.test(id)) noteAfter(s, who, { id: key, tone: 'light', lines: [p.warm] });
  });
}
