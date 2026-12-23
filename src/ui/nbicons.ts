/**
 * 手帳の切り替え・館内図の階・お知らせのベルの印（2026-12-23 本人「下のフィルターもアイコンを作りその横に文字として視認性をあげよう」）。
 * 正式の絵（依頼 UI1・UI2）は public/assets/ui/icons/nb_<名前>.webp に置くだけで差し替わる。届くまでは、今ある丸い印の中から近い物を使う。
 */
import { assetUrl } from '../assets/registry';
import { h } from './dom';

/** 名前 → 届くまでの代わりの絵（public/assets の中の場所、拡張子なし） */
export const NB_ICONS = {
  status: 'ui/v11/day12/record_kind_main',
  record: 'ui/v11/field/cmd_medal_promise',
  history: 'ui/v11/day12/info_kind_plan',
  rules: 'ui/v11/field/cmd_topic',
  relations: 'ui/v11/field/cmd_encourage',
  allies: 'ui/v11/field/cmd_invite_alliance',
  faction: 'ui/v11/field/cmd_discuss_alliance',
  relmap: 'ui/v11/field/cmd_scheme_intro',
  others: 'ui/v11/field/cmd_rumor',
  people: 'ui/v11/field/cmd_scheme_recruit',
  info: 'ui/v11/day12/topic_rumor_normal',
  deals: 'ui/v11/day12/info_kind_promise',
  items: 'ui/icons/inventory',
  odd: 'ui/v11/field/cmd_inspect',
  files: 'ui/icons/letter',
  '3f': 'ui/v11/day12/map_room_bedroom',
  '1f': 'ui/v11/day12/map_room_match',
  b1: 'ui/icons/prison',
  bell: 'ui/v11/day12/notice_hud',
  notice_report: 'ui/v11/day12/notice_report',
  notice_loan: 'ui/v11/day12/notice_loan',
} as const;
export type NbIcon = keyof typeof NB_ICONS;

/** 正式の絵が届いているか（お知らせのベルは、届いたら絵に点が入っていない） */
export const nbIconUrl = (name: NbIcon): string | null => assetUrl(`ui/icons/nb_${name}`) ?? assetUrl(NB_ICONS[name]);

export function nbIcon(name: NbIcon, cls = 'nb-ic'): HTMLElement | null {
  const src = nbIconUrl(name);
  return src ? h('img', { class: cls, src, alt: '', draggable: 'false' }) : null;
}
