/**
 * クラウン・バンク（DAY6・7人、docs/cbank.md）の始まり：ホールのスクリーンの拡大 → 説明のスライド → 暗転。
 * 会議の卓は競技の画面（ui/games/cbankhall.ts）が持つので、ホールには家具を足さない。全員が卓へ歩いて着く所も競技の画面の始めで見せる。
 */
import { G, save } from '../app/game';
import type { MatchSlot } from '../core/types';
import { t } from '../i18n/i18n';
import { setMatchFurniture } from '../world/furniture';
import { standAll } from '../world/seats';
import { mainScreenPreview, mainZoomLabels, releaseZoom, screenZoom } from './asmbrief';
import { fade } from './dom';
import { setScreenProvider } from './worldscreen';

export async function cbankBriefing(_slot: MatchSlot): Promise<void> {
  const g = G.state!, key = `cbankRules:${g.day}`;
  if (g.flags[key]) return;
  G.fieldVisible = true; G.camFocus = { x: 8, y: 4 }; setMatchFurniture(null); standAll(g, 'main_arena');
  const labels = mainZoomLabels(g.day, 'cbank'), name = t('eng.cbank.name');
  setScreenProvider('main_arena', () => ({ key: 'cbank-brief', build: () => mainScreenPreview(name, labels, t('cbank.arr.tag')) }));
  try {
    await new Promise<void>((r) => setTimeout(r, 700));
    await screenZoom(name, 'in', labels); releaseZoom();
    await G.ui.rulesScreen('cbank', { prison: false });
    await screenZoom(name, 'out', labels);
  } finally { G.camFocus = null; setScreenProvider('main_arena', null); }
  g.flags[key] = true; save();
  await fade(true, 250);
}
