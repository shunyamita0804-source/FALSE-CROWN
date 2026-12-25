/**
 * DAY11 決勝の始まり：試合の紹介の後、競技に入る前に呼ばれる（app/game.ts の rules → ui/latearrival.ts）。
 * 2 人がホールで向き合う → 大画面が広がる → 説明のスライド → 画面が戻る → 競技（くじ）へ。
 * 決勝は競技が全画面なので、席や受付は無い。戻ると競技が始まる。
 */
import { G, save } from '../app/game';
import type { MatchSlot } from '../core/types';
import { t } from '../i18n/i18n';
import { requestRender } from '../display/renderGate';
import { setMatchFurniture } from '../world/furniture';
import { standAll } from '../world/seats';
import { mainScreenPreview, mainZoomLabels, releaseZoom, screenZoom } from './asmbrief';
import { fade } from './dom';
import { setScreenProvider } from './worldscreen';

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function finBriefing(_slot: MatchSlot): Promise<void> {
  const g = G.state!, key = `finBriefed:${g.day}`;
  if (g.flags[key]) return;
  const labels = mainZoomLabels(g.day, 'fin'), name = t('eng.fin.name');
  G.fieldVisible = true; G.camFocus = { x: 8, y: 4 }; setMatchFurniture(null); standAll(g, 'main_arena');
  setScreenProvider('main_arena', () => ({ key: 'fin-brief', build: () => mainScreenPreview(name, labels, t('fin.tag')) }));
  try {
    await wait(700);
    await screenZoom(name, 'in', labels);
    releaseZoom();
    await G.ui.rulesScreen('fin', { prison: false });
    await screenZoom(name, 'out', labels);
  } finally { G.camFocus = null; setScreenProvider('main_arena', null); }
  g.flags[key] = true; save();
  // 競技の画面は暗い所から始まる。ホールが一瞬だけ残って見えないように、先に暗くする
  await fade(true, 260); G.fieldVisible = false; requestRender(3); await fade(false, 120);
}
