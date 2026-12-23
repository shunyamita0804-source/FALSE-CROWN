/**
 * DAY10 クラウン・フォートの始まり：試合の紹介の後、競技に入る前に呼ばれる（app/game.ts の rules → ui/latearrival.ts）。
 * 【仮】ルール説明だけ。会場の演出・受付・着席などは、この関数の中に足す。戻ると競技が始まる。
 * 途中で閉じて読み直すと最初から呼ばれるので、一度だけの処理は flags に印を残す（手本 ui/wparrival.ts）。
 */
import { G } from '../app/game';
import type { MatchSlot } from '../core/types';

export async function fortBriefing(_slot: MatchSlot): Promise<void> {
  await G.ui.rulesScreen('fort', { prison: false });
}
