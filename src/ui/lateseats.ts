/** 決勝前夜：十二の席が、脱落した日の順に空いていき、最後の2人が向かい合う全画面の場面（2026-12-24 E6。土台は games/bigscene.ts） */
import { Sound } from '../audio/audio';
import type { CharId } from '../data/characters';
import { t } from '../i18n/i18n';
import { bgUrl, face, portraitUrl } from './art';
import { h } from './dom';
import { playScene, sceneHint } from './games/bigscene';
import './lateseats.css';

export interface SeatRow { id: CharId; name: string; day: number | null }

export function playSeats(rows: SeatRow[]): Promise<void> {
  const seats = rows.map((r) => h('div', { class: 'lse-seat' }, face(r.id), h('b', null, r.name), h('small', null, r.day ? `DAY ${r.day}` : '')));
  const title = h('h2', null, t('lnt.seatsAll', { n: rows.length }));
  const last = rows.filter((r) => r.day === null).sort((a) => (a.id === 'hero' ? -1 : 1));
  // 最後の2人：向かい合って大きく出す（主人公が左）
  const duo = h('div', { class: 'lse-duo' }, ...last.map((r, i) => h('div', { class: `lse-one ${i ? 'r' : 'l'}` }, h('img', { src: portraitUrl(r.id, 'resolve'), alt: '' }), h('b', null, r.name))), h('span', { class: 'lse-vs' }, t('lnt.seatsVs')));
  const bg = bgUrl('living_night');
  const root = h('div', { class: 'lse' }, h('div', { class: 'lse-bg', style: bg ? `background-image:url("${bg}")` : '' }), title,
    h('div', { class: 'lse-in', style: `--cols:${Math.ceil(rows.length / 2)}` }, ...seats), duo, sceneHint(t('scene.tap')));
  const gone = seats.filter((_, i) => rows[i].day !== null);
  return playScene(root, [{
    enter: () => Sound.se('notice'),
    beats: [
      ...gone.map((el, i): [number, (fast: boolean) => void] => [i ? 520 : 1500, (fast) => { el.classList.add('gone'); if (!fast) Sound.se('select', { gap: 0 }); }]),
      [900, (fast) => { root.classList.add('last'); title.textContent = t('lnt.seatsLast'); if (!fast) Sound.se('gong', { volume: 0.4 }); }],
      [1700, (fast) => { root.classList.add('duo'); if (!fast) Sound.se('rankTop', { gap: 0, volume: 0.7 }); }],
    ],
    hold: 'tap',
  }], { name: 'lateSeats' });
}
