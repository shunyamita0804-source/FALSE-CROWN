/** 手帳とお知らせの印の名前と置き場所（画面を読み込まないので、テストからも使える） */
export const NB_ICONS = [
  'status', 'record', 'history', 'rules', 'relations', 'allies', 'faction', 'relmap', 'others', 'people', 'info',
  'deals', 'items', 'odd', 'files', '3f', '1f', 'b1', 'bell', 'notice_report', 'notice_loan',
] as const;
export type NbIcon = (typeof NB_ICONS)[number];

/** 「資料」は古い配置だけに出る欄なので専用の絵が無く、手紙の印を使う */
export const nbIconPath = (name: NbIcon): string => (name === 'files' ? 'ui/icons/letter' : `ui/icons/nb_${name}`);
