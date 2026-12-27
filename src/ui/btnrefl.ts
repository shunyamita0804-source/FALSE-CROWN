/**
 * 丸いボタン（館の右下・カンパニー・大画面の redbtn）の玉に映る物を、いる場所に合わせて替える
 * （2026-12-27 本人「反射の箇所はそれぞれ場面に合わせて使うように」）。
 * 玉の絵は映りこみを外してあり、映りこみは半透明の別の絵。根元の --btn-refl を替えるだけで、替えるのは場所が変わった時だけ。
 * 絵は scripts/import-redbtn-1227.py で作る。絵の無い場所は昼の窓。
 */
import { clockMinutes } from '../core/clock';
import type { GameState } from '../core/types';
import { ROOMS } from '../world/maps';

export type ReflScene = 'day' | 'night' | 'abyss' | 'arena' | 'ark' | 'ls' | 'comp';

/** 絵のある場所（昼の窓は F1、ほかの6つは H2 から。2026-12-27） */
const READY: ReflScene[] = ['day', 'night', 'abyss', 'arena', 'ark', 'ls', 'comp'];

/** 主人公のいる場所と時刻から、映る物を決める */
export function reflScene(s: GameState): ReflScene {
  const id = s.match?.id;
  if (id === 'comp' || id === 'ls' || id === 'ark') return id;
  const area = ROOMS[s.actors.hero.pos.room]?.area;
  if (area === 'prison' || area === 'secret') return 'abyss';
  if (area === 'ground') return 'arena';
  const m = clockMinutes(s);
  return m >= 6 * 60 && m < 17 * 60 ? 'day' : 'night';
}

let now = '';
/** 映る物を替える。同じ場所の間は何もしない */
export function setRefl(scene: ReflScene): void {
  const name = READY.includes(scene) ? scene : 'day';
  if (name === now) return;
  now = name;
  document.documentElement.style.setProperty('--btn-refl', `url("${import.meta.env.BASE_URL}assets/ui/button/redbtn/ui_redbtn_refl_${name}.webp")`);
}
if (typeof document !== 'undefined') setRefl('day');
