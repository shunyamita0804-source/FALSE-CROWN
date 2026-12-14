/** ラスト・サバイバル（旧称 LAST SURVIVOR、DAY4 のクラウン・マッチ、docs/ls.md）：大画面で題名→説明→チーム結成へ。受付の端末はない。 */
import { G } from '../app/game';
import type { MatchSlot } from '../core/types';
import { t } from '../i18n/i18n';
import { h } from './dom';
import { releaseZoom, screenZoom } from './asmbrief';
import { setScreenProvider } from './worldscreen';

export async function lsBriefing(_slot: MatchSlot): Promise<void> {
  G.fieldVisible = true;
  G.camFocus = { x: 8, y: 4 };
  const labels = { order: 'DAY4 クラウン・マッチ', sub: `${t('eng.ls.sub')}　9人 · 3チーム · 7ステージ` };
  setScreenProvider('main_arena', () => ({
    key: 'ls-brief',
    build: () => h('div', { class: 'ark-screen-preview' }, h('small', null, labels.order), h('h1', null, 'LAST SURVIVAL'), h('b', null, t('eng.ls.sub')), h('b', null, '生き残れ、最後の部屋まで'), h('p', null, '水分・満腹・体温・休養／申告・見せて・分配・寝室'))
  }));
  await screenZoom('LAST SURVIVAL', 'in', labels);
  releaseZoom();
  try {
    await G.ui.rulesScreen('ls', { prison: false });
    await screenZoom('LAST SURVIVAL', 'out', labels);
  } finally {
    G.camFocus = null;
    setScreenProvider('main_arena', null);
  }
}
