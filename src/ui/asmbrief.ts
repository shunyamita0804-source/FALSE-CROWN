/**
 * 新しい DAY1：自己紹介の後、ゲームホールでの短い進行案内（本人の指摘 2026-11-29）。
 * 1. カメラを壇の後ろの大型スクリーンへ向け、進行役が「個人テストを 3 回」「最終順位を今後の対象競技の同点に使う」を伝える。
 * 2. スクリーンが光って画面いっぱいに広がる演出のあと、拡大した操作説明（説明と練習）へつなぐ（呼び出し側の rulesScreen）。
 * 時計とテストの計測は止まったまま（計測は各ラウンドの「始める」→ カウントダウンの後）。
 */
import { G } from '../app/game';
import { Sound } from '../audio/audio';
import { t } from '../i18n/i18n';
import { closeLayer, h, openLayer } from './dom';
import { playStory } from './screens';

/** ホールの大型スクリーンの位置（マス。world/maps.ts の main_arena の arena_screen） */
const SCREEN = { x: 18.5, y: 4 };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function asmBriefing(): Promise<void> {
  G.camFocus = SCREEN;
  await wait(700);
  await playStory([1, 2, 3, 4].map((i) => ({ speaker: 'host_observer', text: t(`asm.brief${i}`) })));
  await screenZoom(t('asm.zoomTitle'));
  G.camFocus = null;
}

/** スクリーンに注目する演出：上の中央の小さな光る枠が、画面いっぱいの説明の枠へ広がる */
function screenZoom(title: string): Promise<void> {
  return new Promise((resolve) => {
    const frame = h('div', { class: 'scr-zoom-frame' }, h('div', { class: 'scr-zoom-title' }, title));
    const el = h('div', { class: 'overlay clear scr-zoom' }, frame);
    const layer = openLayer(el, { pausesClock: true, name: 'screenZoom' });
    Sound.se('confirm');
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('go')));
    setTimeout(() => { closeLayer(layer); resolve(); }, 1300);
  });
}
