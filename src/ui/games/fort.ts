/** クラウン・フォート（DAY10、matches/fort.ts）の画面。【仮】旧 M10 の画面をそのまま使う。本体ができたら丸ごと差し替える */
import type { MatchSlot } from '../../core/types';
import type { FortView } from '../../matches/fort';
import type { Child } from '../dom';
import type { HallHooks } from '../hall';
import type { MatchUi } from '../matchui';
import { renderM10 } from './m10';

/** 会場の時間（会場を歩く段階）を使う時だけ関数にする。undefined の間は、最初から最後まで競技の画面のまま */
export const fortHall: ((slot: MatchSlot, ui: MatchUi) => HallHooks) | undefined = undefined;

export const renderFort = (v: FortView, ui: MatchUi): { main: Child; side?: Child } => renderM10(v, ui);
