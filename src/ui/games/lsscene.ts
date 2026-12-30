/**
 * ラスト・サバイバルの区切りの全画面（2026-12-23 本人：切り替わる場面はスッと行かず、1 つずつ重みを持たせる）。
 * - 次のステージへ：毎回あるので短く。最後のステージだけ重く
 * - 倒れた人：顔 → 倒れたステージ → 最後の一言 → 開いたリュック
 * - 結果：下の順位から 1 人ずつ。1 位の前だけ溜める
 * どれもタップで早送り（bigscene.ts）。順位や中身は確定した状態から出すだけ。
 */
import { Sound } from '../../audio/audio';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { LS_STAGES } from '../../matches/ls';
import { bust, headCrop } from '../art';
import { assetUrl } from '../../assets/registry';
import { h } from '../dom';
import { playScene, sceneHint, type SceneStep } from './bigscene';
import { playRanking } from './rankscene';
import './lsscene.css';

/** 次のステージの扉。team は生きている仲間（自分を含む） */
export function lsStageSplash(stage: number, team: CharId[]): Promise<void> {
  const last = stage >= LS_STAGES;
  const pips = Array.from({ length: LS_STAGES }, (_, i) => h('i', { class: i + 1 < stage ? 'done' : i + 1 === stage ? 'now' : '' }));
  const root = h('div', { class: `lss lss-stage${last ? ' last' : ''}` },
    h('div', { class: 'lss-in' },
      h('small', null, t(last ? 'ls.stage.lastSub' : 'ls.stage.sub')),
      h('div', { class: 'lss-n' }, last ? h('b', { class: 'word' }, t('ls.stage.last')) : [h('span', null, t('ls.stage.word')), h('b', null, String(stage))]),
      h('div', { class: 'lss-pips' }, ...pips),
      h('div', { class: 'lss-team' }, ...team.map((id) => h('span', { class: id === 'hero' ? 'me' : '' }, headCrop(id))))));
  return playScene(root, [{
    beats: last ? [[250, () => Sound.se('gong')], [700, () => root.classList.add('pop')]] : [[120, () => { root.classList.add('pop'); Sound.se('phase'); }]],
    hold: last ? 1700 : 1000,
  }], { name: 'lsStage' });
}

export interface LsDeathInfo { id: CharId; name: string; stage: number; words?: string; bag?: HTMLElement | null; bagText?: string }
/** 倒れた人の場面。主人公が倒れた時は、待たせずにそのまま結果へ進む（12-16 本人） */
export function lsDeathScene(d: LsDeathInfo): Promise<void> {
  const me = d.id === 'hero';
  const say = d.words ? h('div', { class: 'lss-say' }, d.words) : null;
  const bag = d.bag ? h('div', { class: 'lss-bag' }, d.bag, h('span', null, d.bagText ?? '')) : null;
  const root = h('div', { class: `ls-dead lss lss-dead${me ? ' me' : ''}` },
    h('div', { class: 'lss-body' }, bust(d.id, 'sad')),
    h('div', { class: 'lss-txt' }, h('small', null, t('ls.result.died', { n: d.stage })), h('h2', null, t(me ? 'ls.dead.me' : 'ls.dead.head', { name: d.name })), say, bag),
    sceneHint(t('scene.tap')));
  const steps: SceneStep[] = [{
    beats: [
      [380, () => { root.classList.add('fall'); Sound.se('lsCollapse'); }],
      [620, (fast) => { root.classList.add('named'); if (!fast) Sound.se('gong'); }],
      ...(say ? [[900, () => root.classList.add('said')] as [number, () => void]] : []),
      ...(bag ? [[say ? 1500 : 900, (fast: boolean) => { root.classList.add('opened'); if (!fast) Sound.se('lsRustle'); }] as [number, (fast: boolean) => void]] : []),
    ],
    hold: me ? 1500 : 'tap',
  }];
  return playScene(root, steps, { name: 'lsDead' });
}

/** 3ステージごとの朝のかご。パンがあれば嘘は無かった、空なら誰かが嘘をついた（誰なのかは出さない） */
export function lsBreadScene(full: boolean, n: number): Promise<void> {
  const art = assetUrl(`ui/ls/event/${full ? 'bread' : 'bread_empty'}`) ?? `${import.meta.env.BASE_URL}assets/ui/ls/${full ? 'ls_item_bread_bag' : 'ls_cf_nothing'}.webp`;
  const root = h('div', { class: `lss lss-bread${full ? '' : ' empty'}` },
    h('small', null, t('ls.bread.sub')),
    h('img', { src: art, alt: '' }),
    h('h2', null, t(full ? 'ls.bread.full' : 'ls.bread.empty')),
    h('p', null, t(full ? 'ls.bread.fullText' : 'ls.bread.emptyText', { n })),
    sceneHint(t('scene.tap')));
  return playScene(root, [{ beats: [[250, () => { root.classList.add('open'); Sound.se('lsRustle'); }], [700, () => { root.classList.add('told'); Sound.se(full ? 'phase' : 'error'); }]], hold: 'tap' }], { name: 'lsBread' });
}

/**
 * 最後まで、チームの誰も一度も嘘をつかなかった時の特典（12-30 本人のカード）：手紙と焼きたてのパン、生き残った仲間の一言。
 * gifts は上がった友好度（0 なら書かない。仮の決め）
 */
export async function lsPureScene(mates: { id: CharId; name: string; text: string; gift: number }[]): Promise<void> {
  const best = Math.max(0, ...mates.map((m) => m.gift));
  const root = h('div', { class: 'lss lss-pure' },
    h('div', { class: 'lss-letter' },
      h('h2', null, t('ls.pure.head')),
      ...t('ls.pure.text').split('\n').map((x) => h('p', null, x)),
      h('small', null, t('ls.pure.from'))),
    h('div', { class: 'lss-breads' }, ...Array.from({ length: mates.length + 1 }, () => h('img', { src: `${import.meta.env.BASE_URL}assets/ui/ls/${'ls_item_bread_bag'}.webp`, alt: '' })),
      best > 0 ? h('b', null, t('ls.pure.gift', { n: best })) : null),
    sceneHint(t('scene.tap')));
  const src = assetUrl('ui/ls/event/bread');
  if (src) root.querySelector('.lss-breads')!.replaceChildren(h('img', { class: 'big', src, alt: '' }), ...(best > 0 ? [h('b', null, t('ls.pure.gift', { n: best }))] : []));
  await playScene(root, [{ beats: [[300, () => { root.classList.add('open'); Sound.se('lsRustle'); }], [1100, () => { root.classList.add('gift'); Sound.se('phase'); }]], hold: 'tap' }], { name: 'lsPure' });
  for (const m of mates) {
    const r = h('div', { class: 'ls-dead lss lss-dead lss-mate' },
      h('div', { class: 'lss-body' }, bust(m.id, 'smile')),
      h('div', { class: 'lss-txt' }, h('small', null, m.name), h('div', { class: 'lss-say' }, m.text)),
      sceneHint(t('scene.tap')));
    await playScene(r, [{ beats: [[200, () => r.classList.add('named', 'said')]], hold: 'tap' }], { name: 'lsPure' });
  }
}

/** 結果発表。order は 1 位から。fell は倒れたステージ（0＝最後まで生き残った） */
export const lsFinale = (order: CharId[], fell: Record<string, number>, name: (id: CharId) => string, left: Record<string, number> = {}): Promise<void> =>
  playRanking(t('ls.result.head'), order.map((id) => ({ id, name: name(id), sub: fell[id] ? t('ls.result.died', { n: fell[id] }) : left[id] !== undefined ? t('ls.result.survivedLeft', { n: left[id] }) : t('ls.result.survived'), dim: !!fell[id] })), 'lsFinale');
