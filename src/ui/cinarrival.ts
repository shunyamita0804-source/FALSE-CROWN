/**
 * クラウン・インサイト（DAY1、docs/cin.md）の始まり：ホールのスクリーンに題名 → 画面いっぱいへ広がる → 説明のスライド → スクリーンへ戻る。
 * 2026-12-25：DAY1 だけ題名の演出が無く、説明がいきなり始まっていたので、ほかの日とそろえた。
 */
import { G } from '../app/game';
import { t } from '../i18n/i18n';
import { mainScreenPreview, mainZoomLabels, releaseZoom, screenZoom } from './asmbrief';
import { setScreenProvider } from './worldscreen';

export async function cinBriefing(): Promise<void> {
  G.fieldVisible = true;
  G.camFocus = { x: 8, y: 4 };
  const labels = mainZoomLabels(G.state!.day, 'cin'), name = t('eng.cin.name');
  setScreenProvider('main_arena', () => ({ key: 'cin-brief', build: () => mainScreenPreview(name, labels, t('cin.zoom.tag')) }));
  try {
    await new Promise((r) => setTimeout(r, 700));
    await screenZoom(name, 'in', labels);
    releaseZoom();
    await G.ui.rulesScreen('cin', { prison: false });
    await screenZoom(name, 'out', labels);
  } finally {
    G.camFocus = null;
    setScreenProvider('main_arena', null);
  }
}
