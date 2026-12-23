/**
 * 生活の会話で聞いた話が、嘘だった・食い違っていると分かる条件（2026-12-23 本人「NPCがあまり嘘つかない気がする」）。
 * 印は保存しない。主人公が今知っていることだけから毎回決めるので、古いセーブでもそのまま動く。
 *
 * 手がかり（点）：もとの話を自分の目で見た・公表された 2、もとの話を別の人から聞いた 1、話に出てきた本人が正直に否定した 1 人につき 1。
 * 2 点以上で「嘘だった」、1 点で「食い違い」。本人の否定が嘘のこともあるので、1 点だけでは決めつけない。
 *
 * core/state.ts から読むので、ここからは型だけを読み込む（循環を作らない）。
 */
import type { GameState, Info } from './types';

export type LieMark = 'exposed' | 'disputed';

export interface LieData {
  /** 話した本人が嘘と分かって話した */
  lie?: true;
  /** 曲げる前の、もとの話 */
  lieOf?: string;
  /** この話が否定している話 */
  denies?: string;
}
export const lieData = (i: Info | undefined): LieData => (i?.data ?? {}) as LieData;

/** 主人公が、その話をどれだけ確かに知っているか（見た・公表 2、聞いた 1、知らない 0） */
function weight(s: GameState, id: string | undefined): number {
  const k = id ? s.actors.hero.knows[id] : undefined;
  return !k ? 0 : k.from === 'self' || k.from === 'public' ? 2 : 1;
}

/** 主人公が知っている話のうち、id の話を否定している物 */
const denials = (s: GameState, id: string): Info[] =>
  Object.keys(s.actors.hero.knows).map((k) => s.infos[k]).filter((i): i is Info => !!i && lieData(i).denies === id);

/** 主人公の手帳に付ける印。知らない話・食い違いの無い話は null */
export function lieMark(s: GameState, id: string): LieMark | null {
  const info = s.infos[id];
  const known = s.actors.hero.knows[id];
  if (!info || !known) return null;
  const d = lieData(info);
  const against = denials(s, id);
  if (d.lie) {
    const pts = weight(s, d.lieOf) + against.filter((x) => !lieData(x).lie).length;
    return pts >= 2 ? 'exposed' : pts ? 'disputed' : null;
  }
  // 自分の目で見た話・公表された話は、誰が否定しても揺らがない
  if (weight(s, id) >= 2) return null;
  if (against.length || (d.denies && weight(s, d.denies))) return 'disputed';
  return Object.keys(s.actors.hero.knows).some((k) => lieData(s.infos[k]).lie && lieData(s.infos[k]).lieOf === id) ? 'disputed' : null;
}

/** 新しく知った話 id によって、印が付く（変わる）かもしれない話。通知を出す時に使う */
export function liesTouched(s: GameState, id: string): Info[] {
  const d = lieData(s.infos[id]);
  return Object.keys(s.actors.hero.knows)
    .map((k) => s.infos[k])
    .filter((i): i is Info => !!i && !!lieData(i).lie && (i.id === id || lieData(i).lieOf === id || d.denies === i.id) && !!lieMark(s, i.id));
}
