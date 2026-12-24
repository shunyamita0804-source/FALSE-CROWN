/**
 * 手帳の切り替え・館内図の階・お知らせのベルの印（2026-12-23 本人「下のフィルターもアイコンを作りその横に文字として視認性をあげよう」）。
 * 絵は public/assets/ui/icons/nb_<名前>.webp（256×256、依頼 UI1・UI2、12-24 納品）。
 */
import { assetUrl } from '../assets/registry';
import { h } from './dom';
import { nbIconPath, type NbIcon } from './nbiconlist';
export type { NbIcon };

export function nbIcon(name: NbIcon, cls = 'nb-ic'): HTMLElement | null {
  const src = assetUrl(nbIconPath(name));
  return src ? h('img', { class: cls, src, alt: '', draggable: 'false' }) : null;
}
