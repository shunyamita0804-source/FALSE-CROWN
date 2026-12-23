/**
 * 手帳「館内図」：階ごとの図面（本人の要望 2026-11-30：図面で館内の地図を見たい。何ができるかも見やすく）。
 * 升目と扉のつながりは world/floorplan_layout.ts（2026-12-04 に建物通りの配置へ作り直した）。
 * 部屋どうしは少し離して描き、扉のある所だけ金色の印でつなぐ。外した部屋と見つけていない隠し部屋は出さない。
 */
import { ROOMS, isPendingLock, isRetired } from '../world/maps';
import { LIVING_ROOMS, isPrivateRoom } from '../world/rooms';
import { canEnter } from '../world/access';
import { COLS, FLOORS, GAP, PLAN, ROWS, planLinks, privateCellOf, sharedEdge, type Floor, type PlanRoom } from '../world/floorplan_layout';
import type { GameState } from '../core/types';
import { t } from '../i18n/i18n';
import { Sound } from '../audio/audio';
import { h, type Child } from './dom';
import { day12 } from './art';
import { nbIcon } from './nbicons';

/** 部屋でできること（短い言葉。i18n の map.do.<id>）。無い部屋は通り道 */
const DO_KEYS = new Set(['living_hallway', 'dining', 'talk_room', 'study', 'game_room', 'main_arena', 'reception', 'meeting_a', 'meeting_b', 'meeting_c', 'prison_cells', 'prison_arena', 'cell_zero']);
/** 狭い升目の部屋は短い名前（男性・女性）で出す */
const SHORT: Record<string, string> = { toilet_male: 'fp.male', toilet_female: 'fp.female', shower_male: 'fp.male', shower_female: 'fp.female', prison_toilet_male: 'fp.male', prison_toilet_female: 'fp.female', prison_shower_male: 'fp.male', prison_shower_female: 'fp.female' };

/** 部屋の種類の印（UI 第4便 map_room_*）。凡例と部屋の名前の横に出す */
const ZONE_IC: Record<string, string> = { social: 'map_room_lounge', rest: 'map_room_bedroom', match: 'map_room_match', talk: 'map_room_strategy', water: 'map_room_wash' };
const zoneIc = (z: string | undefined): HTMLElement | null => (z && ZONE_IC[z] ? day12(ZONE_IC[z], 'fp-ic') : null);

/** 部屋の種類の色（図面の凡例と同じ） */
const ZONE: Record<string, string> = {
  private_back: 'rest', private_front: 'rest', living_hallway: 'path', dining: 'social', talk_room: 'social', study: 'social', game_room: 'social', entrance_side: 'social',
  toilet_vestibule: 'water', toilet_male: 'water', toilet_female: 'water', shower_vestibule: 'water', shower_male: 'water', shower_female: 'water',
  main_arena: 'match', reception: 'match', meeting_a: 'talk', meeting_b: 'talk', meeting_c: 'talk',
  prison_cells: 'rest', prison_arena: 'match', prison_toilet: 'water', prison_toilet_male: 'water', prison_toilet_female: 'water',
  prison_shower: 'water', prison_shower_male: 'water', prison_shower_female: 'water', cell_zero: 'secret',
};

let shownFloor: Floor | null = null;

const floorOfHero = (s: GameState): Floor => {
  const f = isPrivateRoom(s.actors.hero.pos.room) ? '3F' : ROOMS[s.actors.hero.pos.room]?.floor;
  return f === '1F' || f === 'B1' ? f : '3F';
};

/** 部屋が図面に出るか（外した部屋・見つけていない隠し部屋は出さない） */
function visible(s: GameState, id: string): boolean {
  const r = ROOMS[id];
  if (!r || isRetired(id)) return false;
  return r.area !== 'secret' || !!s.flags[`visited_${id}`];
}

const pct = (v: number, of: number) => `${(v / of) * 100}%`;

/** 升目の中の部屋がいるか（個室の升目は 6 室ぶん） */
const inCell = (p: PlanRoom, room: string): boolean => (p.kind === 'private' ? privateCellOf(room) === p.id : room === p.id);

function privateName(id: string): string {
  const [a, b] = id === 'private_back' ? [LIVING_ROOMS[0], LIVING_ROOMS[5]] : [LIVING_ROOMS[6], LIVING_ROOMS[LIVING_ROOMS.length - 1]];
  return t('fp.privateRange', { name: t('map.private'), a: a.no, b: b.no });
}

export function resetFloorPlan(): void {
  shownFloor = null;
}

export function renderFloorPlan(s: GameState, rerender: () => void): Child[] {
  const floor = shownFloor ?? floorOfHero(s);
  const heroRoom = s.actors.hero.pos.room;
  const heroFloor = floorOfHero(s);
  const pills = h('div', { class: 'fp-floors' }, ...FLOORS.map((f) => h('button', { class: `nb-sub${f === floor ? ' on' : ''}`, type: 'button', 'aria-pressed': String(f === floor), onclick: () => { shownFloor = f; Sound.se('page'); rerender(); } }, nbIcon(f.toLowerCase() as '3f' | '1f' | 'b1'), h('span', null, t(`fp.stairs.${f}`)), f === heroFloor ? h('i', { class: 'fp-youdot', 'aria-label': t('fp.youHere') }) : null)));
  const rooms = PLAN[floor].filter((p) => p.kind === 'stairs' || p.kind === 'private' || (p.kind === 'pending' ? isPendingLock('pending:entrance') : visible(s, p.id)));
  const shown = new Map(rooms.map((p) => [p.id, p]));
  const cells = rooms.map((p) => {
    const [x, y, w, hh] = p.at;
    const style = `left:${pct(x + GAP, COLS)};top:${pct(y + GAP, ROWS)};width:${pct(w - GAP * 2, COLS)};height:${pct(hh - GAP * 2, ROWS)}`;
    if (p.kind === 'stairs') {
      const [dir, to] = p.id.split(':');
      return h('button', { class: 'fp-room fp-stairs', type: 'button', style, onclick: () => { shownFloor = to as Floor; Sound.se('page'); rerender(); } }, h('b', null, day12('map_stairs', 'fp-ic'), `${dir === 'up' ? '▲' : '▼'} ${t(`fp.stairs.${to}`)}`), h('small', null, t('fp.stairs')));
    }
    if (p.kind === 'pending') return h('div', { class: 'fp-room fp-pending', style }, h('b', null, t('fp.entrance')), h('small', null, t('fp.pending')));
    const here = inCell(p, heroRoom);
    const ok = p.kind === 'private' || canEnter(s, 'hero', p.id);
    const name = p.kind === 'private' ? privateName(p.id) : SHORT[p.id] ? t(SHORT[p.id]) : ROOMS[p.id].name.replace(/^奈落棟 /, '');
    const others = Object.values(s.actors).filter((a) => a.alive && a.id !== 'hero' && inCell(p, a.pos.room)).length;
    const doKey = p.kind === 'private' ? 'private' : DO_KEYS.has(p.id) ? p.id : null;
    return h('div', { class: `fp-room z-${ZONE[p.id] ?? 'path'}${here ? ' here' : ''}${ok ? '' : ' locked'}`, style },
      h('b', null, zoneIc(ZONE[p.id]), name),
      doKey ? h('small', { class: 'fp-do' }, t(`map.do.${doKey}`)) : null,
      here ? h('span', { class: 'fp-you' }, day12('map_here_pin', 'fp-pin'), t('fp.you'), others ? h('small', null, t('fp.others', { n: others })) : null) : !ok ? h('small', { class: 'fp-lock' }, day12('map_restricted', 'fp-ic'), t('map.locked')) : null);
  });
  // 扉の印：実際に扉でつながっている部屋どうしの接する辺に置く
  const doors = planLinks(floor).flatMap(({ a, b }) => {
    const pa = shown.get(a);
    const pb = shown.get(b);
    const e = pa && pb ? sharedEdge(pa.at, pb.at) : null;
    if (!e) return [];
    const len = Math.min(e.len * 0.5, e.vertical ? 0.7 : 1.1);
    const style = e.vertical
      ? `left:${pct(e.x, COLS)};top:${pct(e.y, ROWS)};height:${pct(len, ROWS)}`
      : `left:${pct(e.x, COLS)};top:${pct(e.y, ROWS)};width:${pct(len, COLS)}`;
    return [h('i', { class: `fp-door ${e.vertical ? 'v' : 'h'}`, style, 'aria-hidden': 'true' })];
  });
  const legend = h('div', { class: 'fp-legend small' }, ...['social', 'rest', 'match', 'talk', 'water'].map((z) => h('span', null, h('i', { class: `z-${z}` }), zoneIc(z), t(`fp.zone.${z}`))), h('span', null, h('i', { class: 'fp-door-key' }), t('fp.door')));
  return [h('div', { class: 'fp-bar' }, pills, floor === 'B1' ? h('span', { class: 'dim small' }, t('fp.b1Note')) : null, legend), h('div', { class: 'fp-plan' }, ...cells, ...doors)];
}

/**
 * 館内の案内（app/wingTour.ts）の右下に出す小さな館内図。今説明している部屋を赤い四角で囲む
 * （2026-12-05 本人「部屋の説明はいいがどこにあるのか分からないので、画面右下に大きく館内の図を書いて赤い四角で囲んでおけば」）。
 * 升目と扉の印は手帳の館内図と同じ（建物通り）。名前だけを出し、押せる所は無い。
 */
export function renderTourPlan(s: GameState, floor: Floor, mark: string[]): HTMLElement {
  const rooms = PLAN[floor].filter((p) => p.kind === 'stairs' || p.kind === 'private' || (p.kind === 'pending' ? isPendingLock('pending:entrance') : visible(s, p.id)));
  const shown = new Map(rooms.map((p) => [p.id, p]));
  const cells = rooms.map((p) => {
    const [x, y, w, hh] = p.at;
    const style = `left:${pct(x + GAP, COLS)};top:${pct(y + GAP, ROWS)};width:${pct(w - GAP * 2, COLS)};height:${pct(hh - GAP * 2, ROWS)}`;
    if (p.kind === 'stairs') {
      const [dir, to] = p.id.split(':');
      return h('div', { class: 'fp-room fp-stairs', style }, h('b', null, `${dir === 'up' ? '▲' : '▼'} ${t(`fp.stairs.${to}`)}`));
    }
    if (p.kind === 'pending') return h('div', { class: 'fp-room fp-pending', style }, h('b', null, t('fp.entrance')));
    const name = p.kind === 'private' ? privateName(p.id) : SHORT[p.id] ? t(SHORT[p.id]) : ROOMS[p.id].name.replace(/^奈落棟 /, '');
    return h('div', { class: `fp-room z-${ZONE[p.id] ?? 'path'}`, style }, h('b', null, name));
  });
  const doors = planLinks(floor).flatMap(({ a, b }) => {
    const pa = shown.get(a);
    const pb = shown.get(b);
    const e = pa && pb ? sharedEdge(pa.at, pb.at) : null;
    if (!e) return [];
    const len = Math.min(e.len * 0.5, e.vertical ? 0.7 : 1.1);
    const style = e.vertical
      ? `left:${pct(e.x, COLS)};top:${pct(e.y, ROWS)};height:${pct(len, ROWS)}`
      : `left:${pct(e.x, COLS)};top:${pct(e.y, ROWS)};width:${pct(len, COLS)}`;
    return [h('i', { class: `fp-door ${e.vertical ? 'v' : 'h'}`, style, 'aria-hidden': 'true' })];
  });
  // 赤い四角：mark の 1 つごとに 1 つ。「a+b」は隣り合う部屋の升目をまとめた外枠（トイレとシャワーの前室と男女の部屋など）
  const frames = mark.flatMap((m) => {
    const boxes = m.split('+').map((id) => shown.get(id)?.at).filter((b): b is [number, number, number, number] => !!b);
    if (!boxes.length) return [];
    const x0 = Math.min(...boxes.map((b) => b[0]));
    const y0 = Math.min(...boxes.map((b) => b[1]));
    const x1 = Math.max(...boxes.map((b) => b[0] + b[2]));
    const y1 = Math.max(...boxes.map((b) => b[1] + b[3]));
    return [h('i', { class: 'tp-mark', style: `left:${pct(x0, COLS)};top:${pct(y0, ROWS)};width:${pct(x1 - x0, COLS)};height:${pct(y1 - y0, ROWS)}`, 'aria-hidden': 'true' })];
  });
  return h('div', { class: 'tp-box' },
    h('div', { class: 'tp-title' }, t('tour.mapTitle', { floor: t(`fp.floor.${floor}`) })),
    h('div', { class: 'fp-plan tp-plan' }, ...cells, ...doors, ...frames));
}
