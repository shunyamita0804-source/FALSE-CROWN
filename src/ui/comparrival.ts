/**
 * クラウン・カンパニー（DAY5・8人、docs/comp.md）の始まり：ホールのスクリーンの拡大 → 説明のスライド → 暗転。
 * 受付（役職を決める所）も会社の中も競技の画面（ui/games/comp/）が持つので、ホールには家具を足さない。
 */
import { G, save } from '../app/game';
import type { MatchSlot } from '../core/types';
import { t } from '../i18n/i18n';
import { setMatchFurniture } from '../world/furniture';
import { standAll } from '../world/seats';
import { mainScreenPreview, mainZoomLabels, releaseZoom, screenZoom } from './asmbrief';
import { fade } from './dom';
import { setScreenProvider } from './worldscreen';

export async function compBriefing(_slot: MatchSlot): Promise<void> {
  const g = G.state!, key = `compRules:${g.day}`;
  if (g.flags[key]) return;
  G.fieldVisible = true; G.camFocus = { x: 8, y: 4 }; setMatchFurniture(null); standAll(g, 'main_arena');
  const labels = mainZoomLabels(g.day, 'comp'), name = t('eng.comp.name');
  setScreenProvider('main_arena', () => ({ key: 'comp-brief', build: () => mainScreenPreview(name, labels, t('comp.arr.tag')) }));
  try {
    await new Promise<void>((r) => setTimeout(r, 700));
    await screenZoom(name, 'in', labels); releaseZoom();
    await G.ui.rulesScreen('comp', { prison: false });
    await screenZoom(name, 'out', labels);
  } finally { G.camFocus = null; setScreenProvider('main_arena', null); }
  g.flags[key] = true; save();
  await fade(true, 250);
}
