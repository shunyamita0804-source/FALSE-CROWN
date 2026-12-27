/**
 * 素材レジストリ：論理ID → 画像パス・シート分割・アンカー・スケール・9-slice。
 * ゲームロジックと UI は論理ID だけを使う。正式素材（PNG）が public/assets/ に置かれると、
 * ビルド時に生成される一覧（virtual:asset-list）で検出され、仮素材から自動で切り替わる。
 * 素材が無い ID は assets/placeholders.ts の仮素材で描画する（進行は止めない）。
 *
 * 寸法は 03_ENGINE_ASSETS_QA.md の補正値（キャラ 96×128、タイル 64、立ち絵 768×1024、顔 256）。
 */
import available from 'virtual:asset-list';
import { getLang } from '../i18n/i18n';

export const TILE = 64;
export const CHAR_W = 96;
export const CHAR_H = 128;
/** セル内の足元基準 */
export const CHAR_FOOT = { x: 48, y: 120 };
/** フィールド上の表示倍率（素材は加工せず、表示だけを拡大。足元の位置は変えない） */
export const CHAR_SCALE = 1.3;
/**
 * 人ごとの表示倍率（フィールドの歩き・待機・着席）。絵ごとに頭の大きさ・頭身に差があるので、表示だけで頭の大きさを近づける。
 * 足元（着席は腰）の位置は変えない。2026-12-02 本人の指摘（ココの頭が大きく、ロザリーの頭が小さい）。
 * ロザリーは 12-02 の描き直し（頭を大きく）で 1.06 倍を外した。
 * ココの 0.9 は 12-05 に外した（体ごと縮めると背が低く見えるため。本人の実機指摘）。代わりに絵の方で頭を 0.9 倍・
 * 胴と脚を縦に伸ばし、全身の高さをほかの人と同じにした（元の絵は resources/characters_original/kurose_1130_before_bodyfix/）。
 * 今は誰にも掛けていない。仕組みは残す。
 */
export const BODY_SCALE: Readonly<Record<string, number>> = {};
export function bodyScale(folder: string): number {
  return BODY_SCALE[folder] ?? 1;
}

export interface AssetDef {
  /** public/assets/ からの相対パス（拡張子なし） */
  path: string;
  frame?: { w: number; h: number };
  anchor?: { x: number; y: number };
  scale?: number;
  slice?: { l: number; r: number; t: number; b: number };
}

const set = new Set<string>(available as string[]);

/** 正式素材が存在するか（拡張子 .png / .webp / .jpg） */
export function assetFile(path: string): string | null {
  // 日本語が描かれた絵の英語版（public/assets/en/ の下に同じ道のり。scripts/gen-en-art.py）
  if (getLang() === 'en' && !path.startsWith('en/')) { const en = assetFile(`en/${path}`); if (en) return en; }
  for (const ext of ['png', 'webp', 'jpg']) if (set.has(`${path}.${ext}`)) return `${path}.${ext}`;
  return null;
}

export function assetUrl(path: string): string | null {
  const f = assetFile(path);
  return f ? `${import.meta.env.BASE_URL}assets/${f}` : null;
}

export const charAsset = (id: string, kind: 'walk' | 'stand' | 'face' | `portrait_${string}`) => `characters/${id}/${kind}`;

/**
 * 主人公の職業（2026-12-04 本人：職業ごとに主人公の見た目が変わる）。選んだ職業の絵（characters/hero_<性別>_<職業>/）が
 * あれば、主人公の立ち絵・顔・フィールドの絵はそのフォルダを使う。会社員（sales）と、まだ職業を選んでいない時は今の hero_m・hero_f。
 * 職業はゲームの状態（flags.heroJob）にあるので、main.ts が読み方を渡す（ここから状態を読まない：読み込みの循環を避ける）
 */
let heroJobOf: () => string | null = () => null;
export function bindHeroJob(fn: () => string | null): void {
  heroJobOf = fn;
}
/** 職業別の主人公のフォルダか（hero_m_student など） */
export const isHeroJobFolder = (folder: string): boolean => /^hero_[mf]_[a-z0-9]+$/.test(folder);
/** 職業別の主人公の絵が届いているか */
export const hasHeroJobArt = (gender: 'm' | 'f', job: string): boolean => job !== 'sales' && !!assetFile(`characters/hero_${gender}_${job}/portrait_normal`);

/** キャラクターの素材フォルダ名（主人公は性別で分かれ、職業の絵があれば職業別のフォルダ） */
export function charFolder(id: string, gender: 'm' | 'f'): string {
  if (id !== 'hero') return id;
  const job = heroJobOf();
  return job && hasHeroJobArt(gender, job) ? `hero_${gender}_${job}` : `hero_${gender}`;
}

export const EXPRESSIONS = ['normal', 'smile', 'anger', 'sad', 'wary', 'smirk', 'surprise', 'think'] as const;
export type Expression = (typeof EXPRESSIONS)[number];
/** 困りごとの間だけの表情（その人にだけある絵。12-01 人物担当の納品）：ヴィクターの腰・アルバートの眼鏡なし・エミリーの寝不足。
 *  台詞（data/life_scenes.json の e）で名前を指定する。絵が無い人は通常絵になる */
export const CONDITION_EXPRESSIONS = ['back', 'noglasses', 'sleepy'] as const;

/**
 * 正式 UI 素材。slice は元画像のピクセル単位での 9-slice 余白（四隅の装飾を伸ばさずに保つための値）。
 * 画像そのものは加工せず、CSS の border-image と background で表示する。
 */
const S = (v: number, h = v) => ({ l: h, r: h, t: v, b: v });
/** 公開の列の見出し板：左の門の窓と仕切り線（表示 80px）と右の矢印を伸ばさない */
const HEAD = { l: 160, r: 80, t: 40, b: 40 };
const BUTTON_KINDS = ['primary', 'secondary', 'danger'] as const;
const BUTTON_STATES = ['normal', 'pressed', 'disabled'] as const;
export const UI_ASSETS: Record<string, AssetDef> = {
  'panel/window': { path: 'ui/panel/window', slice: S(46) },
  'panel/dialogue': { path: 'ui/panel/dialogue', slice: S(56) },
  'panel/nameplate': { path: 'ui/panel/nameplate', slice: S(44, 40) },
  // 会話の台詞の枠と名札（全画面共通。制作者の別作品「ミストラルモンスターズ バトルカード オンライン」から流用。加工なし）
  'talk/window': { path: 'ui/talk/window', slice: S(60, 140) },
  'talk/name_plate': { path: 'ui/talk/name_plate', slice: S(50, 70) },
  'panel/negotiation': { path: 'ui/panel/negotiation', slice: S(100) },
  // 左右の端だけを固定し、中央（4 区画の仕切りを含む）を横に伸ばす
  'panel/hud': { path: 'ui/panel/hud', slice: S(0, 70) },
  'panel/card': { path: 'ui/panel/card' },
  'panel/card_back': { path: 'ui/panel/card_back' },
  'panel/tab': { path: 'ui/panel/tab', slice: S(36) },
  'panel/progress_track': { path: 'ui/panel/progress_track', slice: S(0, 22) },
  'panel/progress_fill': { path: 'ui/panel/progress_fill' },
  'panel/progress_fill_low': { path: 'ui/panel/progress_fill_low' },
  ...Object.fromEntries(BUTTON_KINDS.flatMap((k) => BUTTON_STATES.map((st) => [`button/${k}_${st}`, { path: `ui/button/${k}_${st}`, slice: S(46, 50) }]))),
  'control/dpad': { path: 'ui/control/dpad' },
  // 右下の丸いボタン（紅の宝飾、2026-12-25 本人が選んだ案A）。大画面の赤いボタン（ui/redbtn.ts）と同じ絵
  'button/round': { path: 'ui/button/redbtn/ui_redbtn_idle' },
  'button/round_on': { path: 'ui/button/redbtn/ui_redbtn_pressed' },
  'button/round_off': { path: 'ui/button/redbtn/ui_redbtn_disabled' },
  'control/cursor': { path: 'ui/control/cursor' },
  'background/title': { path: 'ui/background/title' },
  'background/menu': { path: 'ui/background/menu' },
  'background/result': { path: 'ui/background/result' },
  'background/prison_result': { path: 'ui/background/prison_result' },
  'icons/piece_gold': { path: 'ui/icons/piece_gold' },
  // v11 の追加素材。枠は四隅を伸ばさない 9-slice、タイル面は色をプログラム側で重ねる
  'v11/m01/puzzle_frame': { path: 'ui/v11/m01/puzzle_frame', slice: S(96) },
  'v11/m01/tile_surface': { path: 'ui/v11/m01/tile_surface' },
  'v11/m01/completion_glow': { path: 'ui/v11/m01/completion_glow' },
  // アセンブルパズルの駒・盤のマス・入れ物（UI order10、2026-12-02、docs/assets/ui_order10_11/）。入れ物は 9-slice（角 32px）
  ...Object.fromEntries(['block_gold', 'block_sky', 'block_coral', 'block_green', 'block_violet', 'block_orange', 'block_teal', 'block_rose', 'cell', 'cell_hole', 'cell_hint', 'cell_ng', 'place_flash'].map((n) => [`v11/asm/${n}`, { path: `ui/v11/asm/${n}` }])),
  ...Object.fromEntries(['tray_slot', 'tray_slot_selected', 'tray_slot_used'].map((n) => [`v11/asm/${n}`, { path: `ui/v11/asm/${n}`, slice: S(32) }])),
  'v11/m02/flash_frame': { path: 'ui/v11/m02/flash_frame', slice: S(60) },
  'v11/m03/pair_plate': { path: 'ui/v11/m03/pair_plate' },
  'v11/m04/rail_resource': { path: 'ui/v11/m04/rail_resource' },
  'v11/m05/relay_plate': { path: 'ui/v11/m05/relay_plate', slice: S(40) },
  'v11/m06/card_back': { path: 'ui/v11/m06/card_back' },
  'v11/prison/compact_frame': { path: 'ui/v11/prison/compact_frame', slice: S(96) },
  'v11/hidden/challenge_frame': { path: 'ui/v11/hidden/challenge_frame', slice: S(96) },
  // 手帳「館内図」の下地と部屋の枠（2026-11-30 納品、docs/assets/ui_floorplan/）。枠は中が透明の 9-slice（角 32px）
  'v11/floorplan/plan_paper': { path: 'ui/v11/floorplan/plan_paper' },
  ...Object.fromEntries(['plan_room_frame', 'plan_room_frame_here', 'plan_room_frame_dashed'].map((n) => [`v11/floorplan/${n}`, { path: `ui/v11/floorplan/${n}`, slice: S(32) }])),
  // DAY1〜2 UI 納品（2026-11-30）のうち、CSS の枠として使う物（四隅を伸ばさない 9-slice）
  'v11/day12/promise_card': { path: 'ui/v11/day12/promise_card', slice: S(24) },
  'v11/day12/reveal_plate': { path: 'ui/v11/day12/reveal_plate', slice: S(28) },
  'v11/day12/panel': { path: 'ui/v11/day12/panel', slice: S(28) },
  'v11/day12/status_number_plaque': { path: 'ui/v11/day12/status_number_plaque', slice: S(28) },
  // UI 第4便（2026-11-30）：CSS の枠・横棒・ボタンとして使う物
  ...Object.fromEntries(['meter_track', 'meter_fill_friend', 'meter_fill_respect'].map((n) => [`v11/day12/${n}`, { path: `ui/v11/day12/${n}`, slice: S(12) }])),
  ...Object.fromEntries(['info_card', 'info_card_changed', 'info_card_done', 'alliance_group_mine', 'alliance_group_other'].map((n) => [`v11/day12/${n}`, { path: `ui/v11/day12/${n}`, slice: S(24) }])),
  ...Object.fromEntries(['rescue_tile', 'rescue_tile_selected', 'rescue_tile_swapped'].map((n) => [`v11/day12/${n}`, { path: `ui/v11/day12/${n}`, slice: S(20) }])),
  ...Object.fromEntries(['red', 'blue', 'white', 'plate'].flatMap((g) => ['normal', 'selected'].map((st) => { const n = g === 'plate' ? `gate_plate_${st}` : `gate_ball_${g}_${st}`; return [`v11/day12/${n}`, { path: `ui/v11/day12/${n}` }]; }))),
  ...Object.fromEntries(['minus', 'plus'].flatMap((d) => ['normal', 'pressed', 'disabled'].map((st) => [`v11/day12/stepper_${d}_${st}`, { path: `ui/v11/day12/stepper_${d}_${st}` }]))),
  // DAY1〜2 の選んでいるボタン（第4便）。ハイストの提案カードの選んだ欄に使う
  'v11/day12/button_selected': { path: 'ui/v11/day12/button_selected' },
  // UI 第7便（2026-12-01）クラウン・ハイストの盤面と演出。9-slice の切れ目は CSS 側（style.css の「クラウン・ハイスト 第7便」）
  ...Object.fromEntries(['hs_board_bg', 'hs_zone_vault', 'hs_zone_vault_open', 'hs_zone_exit', 'hs_zone_corridor', 'hs_zone_target', 'hs_zone_chosen', 'hs_piece_ring_guard', 'hs_piece_ring_intruder', 'hs_piece_ring_me', 'hs_mark_carry', 'hs_mark_captured', 'hs_loot', 'hs_loot_empty', 'hs_lock_pip', 'hs_lock_pip_done', 'hs_fx_capture', 'hs_fx_unlock', 'hs_fx_deliver', 'hs_result_head_guard', 'hs_result_head_intruder', 'hs_side_badge_guard', 'hs_side_badge_intruder', 'hs_offer_frame', 'hs_offer_row', 'hs_offer_head', 'hs_icon_pay', 'hs_icon_share', 'hs_promise_kept', 'hs_promise_broken'].map((n) => [`v11/heist/${n}`, { path: `ui/v11/heist/${n}` }])),
  // UI 第6便（2026-12-01）：競技画面の部品。public/assets/ui/v11/match/。slice は PNG（表示の 2 倍）の px。文字・数字・顔はゲームが重ねる
  ...Object.fromEntries(([
    ['cg_gate_card_red', S(80)], ['cg_gate_card_blue', S(80)], ['cg_gate_card_white', S(80)], ['cg_gate_card_selected', S(80)],
    ['cg_lane_head_red', HEAD], ['cg_lane_head_blue', HEAD], ['cg_lane_head_white', HEAD], ['cg_lane_head_mine', HEAD],
    ['cg_lane_body_red', S(64)], ['cg_lane_body_blue', S(64)], ['cg_lane_body_white', S(64)], ['cg_lane_body_over', S(64)],
    ['cg_person_tile', null], ['cg_person_tile_me', null], ['cg_person_tile_gain', null],
    ['tag_red', S(0, 24)], ['tag_gold', S(0, 24)], ['cg_rule_key', S(0, 28)], ['cg_round_chip', S(0, 20)], ['cg_round_chip_now', S(0, 20)], ['cg_lineup_tray_plain', S(40, 80)],
    ['stat_box', S(48)], ['stat_box_gold', S(48)], ['rank_plaque_me', S(48, 96)], ['gap_plaque', S(40, 80)], ['note_plaque', S(48)],
    ['side_board', { l: 48, r: 48, t: 128, b: 48 }], ['rank_row', S(0, 32)], ['rank_row_me', S(0, 32)], ['rank_row_danger', S(0, 32)], ['result_board', { l: 80, r: 80, t: 170, b: 80 }], ['rank_no', null],
    ['num_ball', null], ['num_ball_selected', null], ['grid_cell', null], ['grid_cell_hidden', null], ['grid_cell_picked', null], ['grid_cell_center', null],
    ['maze_floor', null], ['maze_wall_h', null], ['maze_wall_v', null], ['maze_check', null], ['maze_check_done', null], ['maze_start', null], ['maze_goal', null],
    ['num_card', null], ['num_card_selected', null], ['num_card_disabled', null], ['num_tile', null], ['num_tile_selected', null], ['num_tile_used', null],
  ] as const).map(([n, sl]) => [`v11/match/${n}`, sl ? { path: `ui/v11/match/${n}`, slice: sl } : { path: `ui/v11/match/${n}` }])),
  // UI 第8便（2026-12-02）：冷蔵庫の窓・品・館内紹介・生活のアイコン。public/assets/ui/v11/life/（検収 docs/assets/ui_life/）
  'v11/life/fridge_panel': { path: 'ui/v11/life/fridge_panel', slice: S(48) },
  'v11/life/fridge_shelf': { path: 'ui/v11/life/fridge_shelf', slice: S(0, 24) },
  ...Object.fromEntries(['normal', 'selected', 'disabled'].map((st) => [`v11/life/item_slot_${st}`, { path: `ui/v11/life/item_slot_${st}`, slice: S(16) }])),
  'v11/life/count_badge': { path: 'ui/v11/life/count_badge' },
  // UI 第12便（2026-12-02）：会議室の作戦ボード（クラウン・ゲート）。public/assets/ui/v11/meeting/。切れ目は納品 PNG の画素
  'v11/meeting/cgb_board': { path: 'ui/v11/meeting/cgb_board', slice: S(96) },
  'v11/meeting/cgb_title': { path: 'ui/v11/meeting/cgb_title', slice: S(0, 120) },
  ...Object.fromEntries(['cgb_row', 'cgb_row_yes', 'cgb_row_alt', 'cgb_row_out'].map((n) => [`v11/meeting/${n}`, { path: `ui/v11/meeting/${n}`, slice: S(0, 48) }])),
  ...Object.fromEntries(['cgb_tag_yes', 'cgb_tag_alt', 'cgb_tag_out'].map((n) => [`v11/meeting/${n}`, { path: `ui/v11/meeting/${n}`, slice: S(0, 24) }])),
  // UI order14（2026-12-02）：インサイト・シグナルの札と盤 25 点（public/assets/ui/v11/d3/）。order15：コントラバンドの盤と印 29 点（ui/v11/cb/）
  ...Object.fromEntries(['ci_board', 'ci_tile_hidden', 'ci_tile_open', 'ci_tile_new', 'ci_stage_on', 'ci_stage_off', 'ci_points', 'ci_hint', 'ci_hint_locked', 'ci_answer', 'cs_topic', 'cs_hint', 'cs_hint_on', 'cs_hint_shown', 'cs_option', 'cs_option_on', 'cs_cat_tool', 'cs_cat_place', 'cs_cat_animal', 'cs_cat_food', 'cs_setter', 'd3_stamp_ok', 'd3_stamp_ng', 'd3_pact', 'd3_tip'].map((n) => [`v11/d3/${n}`, { path: `ui/v11/d3/${n}` }])),
  ...Object.fromEntries(['cb_node', 'cb_node_pickup', 'cb_node_exit', 'cb_node_route', 'cb_node_reach', 'cb_node_staked', 'cb_board_frame', 'cb_icon_parcel', 'cb_icon_pickup', 'cb_icon_exit', 'cb_icon_footprint', 'cb_icon_stake', 'cb_icon_arrest', 'cb_icon_trace', 'cb_icon_wait', 'cb_icon_route', 'cb_icon_intel', 'cb_icon_analysis', 'cb_icon_vote', 'cb_icon_announce', 'cb_role_inv', 'cb_role_mole', 'cb_role_courier', 'cb_squad_1', 'cb_squad_2', 'cb_squad_3', 'cb_courier_marker', 'cb_partner_marker'].map((n) => [`v11/cb/${n}`, { path: `ui/v11/cb/${n}` }])),
  // UI order16（2026-12-03）：新クラウン・インサイトの画面部品 27 点（public/assets/ui/v11/cin/）。9-slice の切れ目は style.css 側
  ...Object.fromEntries(['cn_chat_panel', 'cn_bubble_other', 'cn_bubble_me', 'cn_bubble_report', 'cn_bubble_object', 'cn_day_sep', 'cn_team_a', 'cn_team_b', 'cn_team_c', 'cn_chip', 'cn_chip_stack', 'cn_split_board', 'cn_credit_frame', 'cn_credit_fill', 'cn_conf_on', 'cn_conf_off', 'cn_cell', 'cn_mark_ok', 'cn_mark_ng', 'cn_board_frame', 'cn_lot_a', 'cn_lot_b', 'cn_lot_c', 'cn_lot_back', 'cn_secret', 'cn_deal_seal', 'cn_screen_frame', 'cn_pop_frame', 'cn_step_up', 'cn_step_down', 'cn_step_pressed', 'cn_resp_yes', 'cn_resp_wait', 'cn_resp_offer', 'cn_resp_no', 'cn_chipcol_me', 'ci_tile_gift', 'cn_secret_gift', 'cn_cdelta_up', 'cn_cdelta_down', 'cn_sep_gold', 'ci_cand_panel', 'ci_propose_btn', 'ci_propose_btn_pressed', 'ci_propose_btn_disabled', 'ci_cmd_btn', 'ci_cmd_btn_pressed', 'ci_cmd_btn_disabled', 'ci_cmd_btn_hi', 'ci_cmd_btn_hi_pressed', 'ci_stage_chip_talk', 'ci_stage_chip_myturn', 'ci_stage_chip_vote', 'ci_points_chip', 'ci_cand_card_vote', 'ci_cand_card_vote_pressed', 'ci_vote_stamp', 'ci_pip_support', 'ci_pip_oppose', 'ci_away_tag', 'ci_field_rank', 'ci_field_team', 'ci_lane_tab', 'ci_lane_tab_sel', 'ci_lane_tab_ok', 'ci_lane_tab_ng', 'ci_lane_alert', 'ci_hold_icon', 'ci_cand_card_hold', 'ci_cand_card_hold_pressed', 'ci_final_btn', 'ci_final_btn_pressed', 'ci_final_btn_disabled', 'ci_final_pip_on', 'ci_final_pip_off', 'ci_topic_plate', 'ci_res_board', 'ci_res_cell_open', 'ci_res_cell_hold', 'ci_res_cell_ok', 'ci_res_cell_ng', 'ci_res_row_mine', 'ci_res_total', 'pm_panel', 'pm_row', 'pm_row_sel', 'pm_avatar_ring', 'pm_avatar_ring_me', 'pm_badge', 'pm_bubble_in', 'pm_bubble_out', 'pm_opt', 'pm_opt_pressed', 'pm_opt_disabled', 'pm_tag_blue', 'pm_tag_gold', 'pm_tag_red', 'pm_tag_gray', 'pm_banner', 'pm_icon', 'pm_shot_finder', 'pm_shot_card'].map((n) => [`v11/cin/${n}`, { path: `ui/v11/cin/${n}` }])),
  // UI 第13便（2026-12-02）：競技説明の要点の札（.tg-fact）の左上のアイコン 20 点。public/assets/ui/v11/fact/
  ...Object.fromEntries(['rounds', 'time', 'break', 'prep', 'points', 'sum', 'tie', 'capacity', 'promise', 'secret', 'public', 'role', 'place', 'solo', 'team', 'share', 'piece', 'nopiece', 'alarm', 'question'].map((n) => [`v11/fact/fact_${n}`, { path: `ui/v11/fact/fact_${n}` }])),
  'v11/meeting/cgb_seat': { path: 'ui/v11/meeting/cgb_seat' },
  'v11/meeting/cgb_divider': { path: 'ui/v11/meeting/cgb_divider' },
  // UI 第5便（フィールドと小さなボタン、2026-12-01）。切れ目は表示の 2 倍の絵の画素（components.csv の値 ×2）
  'v11/field/action_caption': { path: 'ui/v11/field/action_caption', slice: { l: 104, r: 44, t: 43, b: 43 } },
  ...Object.fromEntries(['toast_normal'].map((n) => [`v11/field/${n}`, { path: `ui/v11/field/${n}`, slice: S(30) }])),
  ...Object.fromEntries(['gem_normal', 'gem_good', 'gem_bad'].map((n) => [`v11/field/${n}`, { path: `ui/v11/field/${n}` }])),
  ...Object.fromEntries(['aux_button_normal', 'aux_button_pressed', 'aux_button_disabled'].map((n) => [`v11/field/${n}`, { path: `ui/v11/field/${n}`, slice: S(30, 32) }])),
  'v11/field/event_title_band': { path: 'ui/v11/field/event_title_band', slice: S(24, 56) },
  // UI order17（2026-12-03）右上の丸い閉じるボタン。160×160、丸は約 140px（影を含む）
  ...Object.fromEntries(['close_round_normal', 'close_round_pressed'].map((n) => [`v11/common/${n}`, { path: `ui/v11/common/${n}` }])),
  ...Object.fromEntries(['move_base_normal', 'move_base_pressed', 'move_knob_normal', 'move_knob_pressed'].map((n) => [`v11/field/${n}`, { path: `ui/v11/field/${n}` }])),
  // v11 追加 60 点（2026-11-28 受領）のうち、CSS から使う物
  'v11/m06/card_face': { path: 'ui/v11/m06/card_face' },
  'v11/bg/match_hidden': { path: 'ui/v11/bg/match_hidden' },
  'v11/bg/match_sub': { path: 'ui/v11/bg/match_sub' },
  'v11/bg/final_arena': { path: 'backgrounds/final_arena' },
  'v11/s05/die_face': { path: 'ui/v11/s05/die_face' },
  'v11/m09/center_mark': { path: 'ui/v11/m09/center_mark' },
  'v11/p08/weight': { path: 'ui/v11/p08/weight' },
  'v11/p08/tile': { path: 'ui/games/h05/asset_02' },
};

/**
 * 競技の紋章（導入、説明の見出し、試合の見出しで使う）。ui/v11/emblem/<競技ID>.png を探し、
 * 無い競技は既存の紋章で代用する（M11 は決勝紋章、裏ゲームは旧 H 系の紋章）。新しい競技は emblem/<ID>.png を置くだけ。
 */
const EMBLEM_FALLBACK: Record<string, string> = {
  m11: 'ui/games/m11/asset_02', h01: 'ui/games/h01/asset_03', h02: 'ui/games/h02/asset_01', h03: 'ui/games/h03/asset_04', h04: 'ui/games/h04/asset_03',
  h05: 'ui/games/h05/asset_01', h06: 'ui/games/h06/asset_01', h07: 'ui/games/h07/asset_03', h08: 'ui/games/h08/asset_03',
};
export function emblemOf(matchId: string): string | null {
  // 奈落版（q02 など）は元の競技の紋章を使う
  const id = /^q\d\d$/.test(matchId) ? `m${matchId.slice(1)}` : matchId;
  return assetUrl(`ui/v11/emblem/${id}`) ?? (EMBLEM_FALLBACK[id] ? assetUrl(EMBLEM_FALLBACK[id]) : null);
}

/** 演出用の帯。band は文字を載せる帯の中心と高さ（画像の高さに対する割合）。無い素材は画像の下に文字を出す */
export const FX_ASSETS = {
  victory: { path: 'ui/effects/victory', band: { y: 0.633, h: 0.2 } },
  defeat: { path: 'ui/effects/defeat', band: { y: 0.596, h: 0.34 } },
  elimination: { path: 'ui/effects/elimination', band: null },
  // 真ん中に封筒があり、左右の暗い面が空く。文を「|」で分けて左右に載せる（下に出すと、帯が空のまま文字だけ浮いて見えた、12-25）
  discovery: { path: 'ui/effects/discovery', band: { y: 0.609, h: 0.3 } },
  final: { path: 'ui/effects/final', band: null },
  // v11 追加の帯（2026-11-28 受領）。band は暗い面の中心と高さを画像から測り、上下に余白を取った値
  time_up: { path: 'ui/v11/fx/time_up', band: { y: 0.624, h: 0.2 } },
  prison_survive: { path: 'ui/v11/fx/prison_survive', band: { y: 0.575, h: 0.19 } },
  round_start: { path: 'ui/v11/fx/round_start', band: { y: 0.6, h: 0.2 } },
  perfect: { path: 'ui/v11/fx/perfect', band: { y: 0.519, h: 0.21 } },
} as const;
export type FxName = keyof typeof FX_ASSETS;

/**
 * 競技専用素材の割り当て。1 枚に複数の図柄が並ぶ素材は、元画像上の範囲（x0, y0, x1, y1）で図柄を指定し、
 * 画像は切り出さずに表示位置だけをずらして使う。
 */
export interface GameArt { path: string; size: number; box?: [number, number, number, number] }
const GA = (game: string, n: number, box?: [number, number, number, number]): GameArt => ({ path: `ui/games/${game}/asset_0${n}`, size: 512, box });
export const GAME_ART = {
  m01: {
    nation0: GA('m01', 1, [43, 10, 244, 252]), nation1: GA('m01', 1, [266, 10, 468, 252]), nation2: GA('m01', 1, [43, 258, 245, 502]), neutral: GA('m01', 1, [267, 258, 469, 502]),
    territory: GA('m01', 2), resource: GA('m01', 3),
    invade: GA('m01', 4, [10, 201, 106, 311]), defend: GA('m01', 4, [111, 201, 206, 311]), produce: GA('m01', 4, [209, 201, 304, 311]), hoard: GA('m01', 4, [309, 201, 402, 311]), spy: GA('m01', 4, [407, 201, 502, 311]),
  },
  m02: { crown: GA('m02', 1), gem: GA('m02', 2), key: GA('m02', 3), book: GA('m02', 4), coin: GA('m02', 5), gavel: GA('m02', 6) },
  m03: { chair: GA('m03', 1), member: GA('m03', 2), merchant: GA('m03', 3), rebel: GA('m03', 4), yes: GA('m03', 5, [10, 115, 254, 397]), no: GA('m03', 5, [259, 115, 502, 397]), bill: GA('m03', 6) },
  m04: { station: GA('m04', 1), rail: GA('m04', 2), train: GA('m04', 3), cargo: GA('m04', 4), mission: GA('m04', 5), fund: GA('m04', 6) },
  m05: { cards: GA('m05', 1), seal: GA('m05', 2) },
  m06: { tower: GA('m06', 1), piece: GA('m06', 2), value: GA('m06', 3) },
  m07: { vault: GA('m07', 1), token: GA('m07', 2), markers: GA('m07', 3) },
  m08: { device: GA('m08', 1), clue: GA('m08', 2), input: GA('m08', 3) },
  m09: { king: GA('m09', 1), soldier: GA('m09', 2), target: GA('m09', 3) },
  m10: { coop: GA('m10', 1), attack: GA('m10', 2) },
  m11: { throne: GA('m11', 1), emblem: GA('m11', 2), progress: GA('m11', 3) },
} as const;

/**
 * 正式 UI 素材が届いている場合、CSS 変数として公開する（border-image で 9-slice）。
 * 届いていない部品は CSS の仮デザインのまま。
 */
export function applyUiAssets(root: HTMLElement = document.documentElement): string[] {
  const applied: string[] = [];
  for (const [id, def] of Object.entries(UI_ASSETS)) {
    const url = assetUrl(def.path);
    if (!url) continue;
    const name = `--asset-${id.replace(/[/_]/g, '-')}`;
    // 版の印を付ける：同じ名前で差し替えた枠やボタンが、公開の直後に前の絵のまま出るのを防ぐ（vite.config.ts の uiImageVersion と同じ印）
    root.style.setProperty(name, `url("${url}?v=${__BUILD_ID__}")`);
    if (def.slice) root.style.setProperty(`${name}-slice`, `${def.slice.t} ${def.slice.r} ${def.slice.b} ${def.slice.l}`);
    applied.push(id);
  }
  root.dataset.uiAssets = applied.join(' ');
  return applied;
}

export function iconUrl(name: string): string | null {
  return assetUrl(`ui/icons/${name}`);
}

export function availableAssets(): string[] {
  return [...set];
}
