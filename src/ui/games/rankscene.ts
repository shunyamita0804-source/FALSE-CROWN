/** 競技の終わりの結果発表（全画面）：下の順位から 1 人ずつ出し、1 位の前だけ溜める。タップで早送り（bigscene.ts） */
import { Sound } from '../../audio/audio';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { portraitUrl } from '../art';
import { h } from '../dom';
import { playScene, sceneHint } from './bigscene';
import './rankscene.css';

/** 1 位から並べた 1 人分。out は暗く出す人（倒れた・残った札が多いなど） */
export interface RankCard { id: CharId; name: string; sub: string; dim?: boolean }

export function playRanking(title: string, list: RankCard[], layerName: string): Promise<void> {
  if (!list.length) return Promise.resolve();
  const cards = list.map((r, i) => h('div', { class: `rks-card${i === 0 ? ' top' : ''}${r.id === 'hero' ? ' me' : ''}${r.dim ? ' dim' : ''}` },
    h('b', { class: 'rks-n' }, String(i + 1)), h('img', { src: portraitUrl(r.id, i === 0 ? 'smile' : r.dim ? 'sad' : 'normal'), alt: '' }),
    h('span', { class: 'rks-w' }, h('b', null, r.name), h('small', null, r.sub))));
  const root = h('div', { class: `rks${cards.length > 9 ? ' many' : ''}` }, h('h2', null, title),
    h('div', { class: 'rks-in' }, cards[0], h('div', { class: 'rks-rest', style: `--rows:${Math.max(1, Math.ceil((cards.length - 1) / 2))}` }, ...cards.slice(1))), sceneHint(t('scene.tap')));
  return playScene(root, [{
    enter: () => Sound.se('fhxOpen'),
    beats: [
      ...[...cards].reverse().slice(0, -1).map((c, i): [number, (fast: boolean) => void] => [i === 0 ? 900 : 430, (fast) => { c.classList.add('on'); if (!fast) Sound.se('rank', { gap: 0 }); }]),
      [600, (fast) => { root.classList.add('wait'); if (!fast) Sound.se('fhxRoll'); }],
      [1050, () => { root.classList.add('champ'); cards[0].classList.add('on'); Sound.se('rankTop', { gap: 0 }); }],
    ],
    hold: 'tap',
  }], { name: layerName });
}
