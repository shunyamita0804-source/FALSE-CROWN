/** 決勝（DAY11、matches/fin.ts）の画面。【仮】旧 M11 の画面をそのまま使う。本体ができたら丸ごと差し替える */
import type { MatchSlot } from '../../core/types';
import type { FinView } from '../../matches/fin';
import type { Child } from '../dom';
import type { HallHooks } from '../hall';
import type { MatchUi } from '../matchui';
import { renderM11 } from './m11';

/** 会場の時間（会場を歩く段階）を使う時だけ関数にする。undefined の間は、最初から最後まで競技の画面のまま */
export const finHall: ((slot: MatchSlot, ui: MatchUi) => HallHooks) | undefined = undefined;

export const renderFin = (v: FinView, ui: MatchUi): { main: Child; side?: Child } => renderM11(v, ui);
