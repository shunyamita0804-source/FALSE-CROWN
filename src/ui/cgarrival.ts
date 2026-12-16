/**
 * クラウン・ゲートの始まり：競技の開始 → ホールの大型スクリーンで説明 → 考える・動く時間。
 * 2026-12-16 本人：最初の「端末の受け取り」はやめた（全員が一瞬で済ませるので要らない）。門は考える・動く時間の最後に、
 * 受付室の受付係に話して大画面のボタンで押す（ui/games/cghall.ts の gatePickScreen）。説明は 1 試合に 1 回だけ（state.flags の cgTut:<日>）。
 * 古いセーブに残る cgDevice:<日> の印は、読むだけで使わない（点・順位・ルールには触れない）。
 */
import { G, save } from '../app/game';
import type { MatchSlot } from '../core/types';
import { t } from '../i18n/i18n';
import { screenZoom, releaseZoom } from './asmbrief';
import { h } from './dom';
import { setScreenProvider } from './worldscreen';
import './games/cgreveal.css';

/** ホールのスクリーンで説明（ARK の arkBriefing と同じつなぎ方。受付は通らない） */
export async function cgBriefing(slot: MatchSlot): Promise<void> {
  const day = G.state!.day;
  if (G.state!.flags[`cgTut:${day}`]) return;
  G.fieldVisible = true;
  G.camFocus = { x: 8, y: 4 };
  const labels = { order: `DAY ${day} · MAIN MATCH`, sub: t('cgd.zoomSub', { n: slot.players.length }) };
  setScreenProvider('main_arena', () => ({ key: 'cg-brief', build: () => h('div', { class: 'ark-screen-preview' }, h('small', null, labels.order), h('h1', null, 'CROWN GATE'), h('b', { class: 'ark2-kana' }, t('eng.cg.name'))) }));
  await new Promise((r) => setTimeout(r, 700));
  await screenZoom('CROWN GATE', 'in', labels);
  releaseZoom();
  try {
    await G.ui.rulesScreen('cg', { prison: false });
    G.state!.flags[`cgTut:${day}`] = true;
    save();
    await screenZoom('CROWN GATE', 'out', labels);
  } finally {
    G.camFocus = null;
    setScreenProvider('main_arena', null);
  }
}
