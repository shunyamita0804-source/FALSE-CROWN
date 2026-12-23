/** 手帳の「情報」「人物」に付ける印：聞いた話が嘘だった・食い違っている（2026-12-23）。決まりは core/lieMarks.ts */
import { lieMark } from '../core/lieMarks';
import type { GameState } from '../core/types';
import { t } from '../i18n/i18n';
import { h } from './dom';

export function lieTag(s: GameState, infoId: string): HTMLElement | null {
  const m = lieMark(s, infoId);
  return m ? h('span', { class: `tag ${m === 'exposed' ? 'bad' : 'rumor'}`, style: 'margin-left:6px' }, t(`lie.${m}`)) : null;
}
