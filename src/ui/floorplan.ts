/**
 * 手帳「館内図」：階ごとの図面（本人の要望 2026-11-30：図面で館内の地図を見たい。何ができるかも見やすく）。
 * 部屋の位置は図面用に決めた升目（実際の部屋の大きさではなく、つながりが分かる並び）。隣り合う部屋は扉でつながる。
 * 個室は 1 つにまとめ、外した部屋と見つけていない隠し部屋は出さない（中身は world/maps.ts の部屋と扉）。
 */
import { ROOMS, isPendingLock, isRetired } from '../world/maps';
import { isPrivateRoom } from '../world/rooms';
import { canEnter } from '../world/access';
import type { GameState } from '../core/types';
import { t } from '../i18n/i18n';
import { Sound } from '../audio/audio';
import { h, type Child } from './dom';
import { day12 } from './art';

type Floor = '3F' | '1F' | 'B1';
/** 図面の升目：x, y, 幅, 高さ（12 × 5） */
type Cell = [number, number, number, number];

interface PlanRoom { id: string; at: Cell; kind?: 'stairs' | 'pending' | 'private' }

const PLAN: Record<Floor, PlanRoom[]> = {
  '3F': [
    { id: 'private', at: [0, 0, 3, 1], kind: 'private' },
    { id: 'living_hallway', at: [0, 1, 3, 2] },
    { id: 'dining', at: [3, 0, 5, 3] },
    { id: 'talk_room', at: [8, 0, 2, 1] },
    { id: 'study', at: [10, 0, 2, 1] },
    { id: 'game_room', at: [8, 1, 4, 1] },
    { id: 'entrance', at: [8, 2, 4, 1], kind: 'pending' },
    { id: 'toilet_vestibule', at: [3, 3, 2, 1] },
    { id: 'toilet_male', at: [3, 4, 1, 1] },
    { id: 'toilet_female', at: [4, 4, 1, 1] },
    { id: 'shower_vestibule', at: [6, 3, 2, 1] },
    { id: 'shower_male', at: [6, 4, 1, 1] },
    { id: 'shower_female', at: [7, 4, 1, 1] },
    { id: 'down:1F', at: [0, 3, 3, 1], kind: 'stairs' },
  ],
  '1F': [
    { id: 'up:3F', at: [0, 0, 3, 1], kind: 'stairs' },
    { id: 'reception', at: [0, 1, 3, 2] },
    { id: 'main_arena', at: [3, 0, 6, 4] },
    { id: 'meeting_a', at: [9, 0, 3, 1] },
    { id: 'meeting_b', at: [9, 1, 3, 1] },
    { id: 'meeting_c', at: [9, 2, 3, 1] },
    { id: 'down:B1', at: [3, 4, 6, 1], kind: 'stairs' },
  ],
  B1: [
    { id: 'up:1F', at: [3, 0, 6, 1], kind: 'stairs' },
    { id: 'prison_cells', at: [3, 1, 6, 2] },
    { id: 'prison_arena', at: [3, 3, 6, 2] },
    { id: 'prison_toilet', at: [0, 1, 3, 1] },
    { id: 'prison_toilet_male', at: [0, 2, 1.5, 1] },
    { id: 'prison_toilet_female', at: [1.5, 2, 1.5, 1] },
    { id: 'prison_shower', at: [9, 1, 3, 1] },
    { id: 'prison_shower_male', at: [9, 2, 1.5, 1] },
    { id: 'prison_shower_female', at: [10.5, 2, 1.5, 1] },
    { id: 'cell_zero', at: [9, 3, 3, 1] },
  ],
};

/** 部屋でできること（短い言葉。i18n の map.do.<id>）。無い部屋は通り道 */
const DO_KEYS = new Set(['private', 'living_hallway', 'dining', 'talk_room', 'study', 'game_room', 'main_arena', 'reception', 'meeting_a', 'meeting_b', 'meeting_c', 'prison_cells', 'prison_arena', 'cell_zero']);
/** 狭い升目の部屋は短い名前（男性・女性）で出す */
const SHORT: Record<string, string> = { toilet_male: 'fp.male', toilet_female: 'fp.female', shower_male: 'fp.male', shower_female: 'fp.female', prison_toilet_male: 'fp.male', prison_toilet_female: 'fp.female', prison_shower_male: 'fp.male', prison_shower_female: 'fp.female' };

/** 部屋の種類の印（UI 第4便 map_room_*）。凡例と部屋の名前の横に出す */
const ZONE_IC: Record<string, string> = { social: 'map_room_lounge', rest: 'map_room_bedroom', match: 'map_room_match', talk: 'map_room_strategy', water: 'map_room_wash' };
const zoneIc = (z: string | undefined): HTMLElement | null => (z && ZONE_IC[z] ? day12(ZONE_IC[z], 'fp-ic') : null);

/** 部屋の種類の色（図面の凡例と同じ） */
const ZONE: Record<string, string> = {
  private: 'rest', living_hallway: 'path', dining: 'social', talk_room: 'social', study: 'social', game_room: 'social',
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

export function resetFloorPlan(): void {
  shownFloor = null;
}

export function renderFloorPlan(s: GameState, rerender: () => void): Child[] {
  const floor = shownFloor ?? floorOfHero(s);
  const heroRoom = s.actors.hero.pos.room;
  const heroFloor = floorOfHero(s);
  const pills = h('div', { class: 'fp-floors' }, ...(['3F', '1F', 'B1'] as Floor[]).map((f) => h('button', { class: `nb-sub${f === floor ? ' on' : ''}`, type: 'button', 'aria-pressed': String(f === floor), onclick: () => { shownFloor = f; Sound.se('page'); rerender(); } }, t(`fp.floor.${f}`), f === heroFloor ? h('i', { class: 'fp-youdot', 'aria-label': t('fp.youHere') }) : null)));
  const rooms = PLAN[floor].filter((p) => p.kind === 'stairs' || p.kind === 'private' || (p.kind === 'pending' ? isPendingLock('pending:entrance') : visible(s, p.id)));
  const cells = rooms.map((p) => {
    const [x, y, w, hh] = p.at;
    const style = `left:${(x / 12) * 100}%;top:${(y / 5) * 100}%;width:${(w / 12) * 100}%;height:${(hh / 5) * 100}%`;
    if (p.kind === 'stairs') {
      const [dir, to] = p.id.split(':');
      return h('button', { class: 'fp-room fp-stairs', type: 'button', style, onclick: () => { shownFloor = to as Floor; Sound.se('page'); rerender(); } }, h('b', null, day12('map_stairs', 'fp-ic'), `${dir === 'up' ? '▲' : '▼'} ${t(`fp.floor.${to}`)}`), h('small', null, t('fp.stairs')));
    }
    if (p.kind === 'pending') return h('div', { class: 'fp-room fp-pending', style }, h('b', null, t('fp.entrance')), h('small', null, t('fp.pending')));
    const here = p.kind === 'private' ? isPrivateRoom(heroRoom) : heroRoom === p.id;
    const ok = p.kind === 'private' || canEnter(s, 'hero', p.id);
    const name = p.kind === 'private' ? t('map.private') : SHORT[p.id] ? t(SHORT[p.id]) : ROOMS[p.id].name.replace(/^監獄棟 /, '');
    const others = Object.values(s.actors).filter((a) => a.alive && a.id !== 'hero' && (p.kind === 'private' ? isPrivateRoom(a.pos.room) : a.pos.room === p.id)).length;
    return h('div', { class: `fp-room z-${ZONE[p.id] ?? 'path'}${here ? ' here' : ''}${ok ? '' : ' locked'}`, style },
      h('b', null, zoneIc(ZONE[p.id]), name),
      DO_KEYS.has(p.id) ? h('small', { class: 'fp-do' }, t(`map.do.${p.id}`)) : null,
      here ? h('span', { class: 'fp-you' }, day12('map_here_pin', 'fp-pin'), t('fp.you'), here && others ? h('small', null, t('fp.others', { n: others })) : null) : !ok ? h('small', { class: 'fp-lock' }, day12('map_restricted', 'fp-ic'), t('map.locked')) : null);
  });
  const legend = h('div', { class: 'fp-legend small' }, ...['social', 'rest', 'match', 'talk', 'water'].map((z) => h('span', null, h('i', { class: `z-${z}` }), zoneIc(z), t(`fp.zone.${z}`))));
  return [h('div', { class: 'fp-bar' }, pills, legend), h('div', { class: 'fp-plan' }, ...cells)];
}
