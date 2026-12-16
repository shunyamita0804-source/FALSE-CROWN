/** ラスト・サバイバル（旧称 LAST SURVIVOR、DAY4 のクラウン・マッチ、docs/ls.md）：大画面で題名→説明→チーム結成へ。受付の端末はない。 */
import { G } from '../app/game';
import type { MatchSlot } from '../core/types';
import { t } from '../i18n/i18n';
import { mainScreenPreview, mainZoomLabels, releaseZoom, screenZoom } from './asmbrief';
import { setScreenProvider } from './worldscreen';

export async function lsBriefing(_slot: MatchSlot): Promise<void> {
  G.fieldVisible = true;
  G.camFocus = { x: 8, y: 4 };
  const labels = mainZoomLabels(G.state!.day, t('eng.ls.sub'));
  const name = t('eng.ls.name');
  setScreenProvider('main_arena', () => ({
    key: 'ls-brief',
    build: () => mainScreenPreview(name, labels, t('ls.zoom.tag')),
  }));
  await screenZoom(name, 'in', labels);
  releaseZoom();
  try {
    await G.ui.rulesScreen('ls', { prison: false });
    await screenZoom(name, 'out', labels);
  } finally {
    G.camFocus = null;
    setScreenProvider('main_arena', null);
  }
}
