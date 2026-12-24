import { localizeProps } from '../i18n/data';
import type { MatchEngine } from './types';
import { M01 } from './m01';
import { M02 } from './m02';
import { P01 } from './p01';
import { P02 } from './p02';
import { M03 } from './m03';
import { P03 } from './p03';
import { M04 } from './m04';
import { P04 } from './p04';
import { M05 } from './m05';
import { P05 } from './p05';
import { M06 } from './m06';
import { P06 } from './p06';
import { P07 } from './p07';
import { M08 } from './m08';
import { P08 } from './p08';
import { M09 } from './m09';
import { P09 } from './p09';
import { M07 } from './m07';
import { M10 } from './m10';
import { P10 } from './p10';
import { M11 } from './m11';
import { H02 } from './duel';
import { H01 } from './h01';
import { H03 } from './h03';
import { H04 } from './h04';
import { H05 } from './h05';
import { H07 } from './h07';
import { H08 } from './h08';
import { H06 } from './p10';
import { S01 } from './s01';
import { S02 } from './s02';
import { S03 } from './s03';
import { S04 } from './s04';
import { S05 } from './s05';
import { S06 } from './s06';
import { S07 } from './s07';
import { S08 } from './s08';
import { Q02, Q03, Q05 } from './q';
import { MK } from './mk';
import { ASM_ENGINE } from './asm';
import { CG } from './cg';
import { HS } from './hs';
import { OB } from './ob';
import { CT } from './ct';
import { TB } from './tb';
import { CBANK } from './cbank';
import { COMP } from './comp';
import { WP } from './wp';
import { PARK } from './park';
import { PK } from './pk';
import { FORT } from './fort';
import { FIN } from './fin';
import { applyFortSocial } from '../core/late_social';
import { applyCbankSocial, applyCompSocial, applyParkSocial, applyPkSocial, applyTbSocial, applyWpSocial } from '../core/match_social';

import { CONTRABAND } from './contraband';
import { INSIGHT } from './insight';
import { SIGNAL } from './signal';
import { HOLD } from './hold';
import { CIN_ENGINE } from './cin';
import { ARK_CURRENT as ARK } from './ark_current';
import { QUEST } from './quest';
import { FH } from './fh';
import { CQ } from './cq';
import { LS } from './ls';
import { CC } from './cc';
import { applyArkSocial, applyCtSocial, applyFhSocial, applyLsSocial, applyQuestSocial, applyCcSocial } from '../core/match_social';

/** 実装済みの競技。未実装の競技は IMPLEMENTED に含めない（完成扱いしない）。 */
/**
 * 試合の後の関係へ残す処理を、競技の settle に足す（2026-12-04：クエストとテリトリーは約束・嘘が試合の外へ残っていなかった）。
 * 競技のファイルから core を読み込むと循環するので、ここで包む
 */
function withSocial<E extends MatchEngine<any, any, any>>(e: E, social: (g: Parameters<NonNullable<E['settle']>>[0], s: any) => void): E {
  const base = e.settle;
  // 名前や説明は言語で変わる getter なので、写さずに元を継いで settle だけ差し替える
  const out = Object.create(e) as E;
  Object.defineProperty(out, 'settle', { value(g: Parameters<NonNullable<E['settle']>>[0], s: unknown) { base?.call(e, g, s as never); social(g, s); }, enumerable: true });
  return out;
}

export const MATCHES: Record<string, MatchEngine> = {
  m01: M01,
  m02: M02,
  m03: M03,
  m04: M04,
  p01: P01,
  p02: P02,
  p03: P03,
  p04: P04,
  m05: M05,
  p05: P05,
  m06: M06,
  p06: P06,
  m07: M07,
  p07: P07,
  m08: M08,
  p08: P08,
  m09: M09,
  p09: P09,
  m10: M10,
  p10: P10,
  m11: M11,
  h01: H01,
  h02: H02,
  h03: H03,
  h04: H04,
  h05: H05,
  h06: H06,
  h07: H07,
  h08: H08,
  s01: S01,
  s02: S02,
  s03: S03,
  s04: S04,
  s05: S05,
  s06: S06,
  s07: S07,
  s08: S08,
  q02: Q02,
  q03: Q03,
  q05: Q05,
  mk: MK,
  // DAY1 試作（docs/day1_proto.md）。日程・抽選・一覧（CATALOG）には入れない。開発者メニューの試作からだけ使う
  asm: ASM_ENGINE,
  cg: CG,
  // DAY2 クラウン・マッチ候補の試作（docs/heist_proto.md）。日程・抽選・一覧には入れない。開発者メニューからだけ使う
  hs: HS,
  ob: OB,
  ct: withSocial(CT, applyCtSocial),
  tb: withSocial(TB, applyTbSocial),
  // クラウン・バンク（DAY6・7 人、2026-12-23 本人の指示でテリトリーと入れ替え、docs/cbank.md）
  cbank: withSocial(CBANK, applyCbankSocial),
  // クラウン・カンパニー（DAY5・8 人、2026-12-24 本人の指示でフォールス・ハンドと入れ替え、docs/comp.md）
  comp: withSocial(COMP, applyCompSocial),
  // ワード・ファントム（DAY8・5人、本人の仕様 2026-12-18・12-21、docs/wp.md）
  wp: withSocial(WP, applyWpSocial),
  // クラウン・パーク（DAY8・5人、本人の指示 2026-12-23、docs/park.md）
  park: withSocial(PARK, applyParkSocial),
  // DAY9〜決勝（docs/late_days.md）。日程には入れてあるが、遊べる日の上限（config/playLimit.ts）はまだ外していない
  // クラウン・ホールデム（名前は仮。DAY9・4 人、docs/pk.md）
  pk: withSocial(PK, applyPkSocial),
  // クラウン・フォート（DAY10・3 人）
  fort: withSocial(FORT, applyFortSocial),
  // 決勝（DAY11・2 人）。旧 m11 は古いセーブ用に残す
  fin: FIN,

  // DAY2 クラウン・マッチ②の候補（docs/contraband_proto.md、仮 ID）。日程・抽選・一覧には入れない。開発者メニューからだけ使う
  crown_contraband: CONTRABAND,
  // DAY3 クラウン・マッチの試作（docs/day3_proto.md、仮 ID）。日程・抽選・一覧には入れない。開発者メニューからだけ使う
  crown_insight: INSIGHT,
  crown_signal: SIGNAL,
  // DAY1 新クラウン・インサイト（本人と ChatGPT の仕様 2026-12-03、docs/cin.md）
  cin: CIN_ENGINE,
  // DAY2 クラウン・クエスト（本人と ChatGPT の仕様 FALSE_CROWN_Quest_CC_v1、2026-12-03、docs/quest.md）
  quest: withSocial(QUEST, applyQuestSocial),
  ark: withSocial(ARK, applyArkSocial),
  // フォールス・ハンド（2026-12-11 本人の案、docs/fh.md）。DAY5 のクラウン・マッチ（data/lineup.json の daily）
  fh: withSocial(FH, applyFhSocial),
  cc: withSocial(CC, applyCcSocial),
  cq: CQ,
  ls: withSocial(LS, applyLsSocial),
  // クラウン・マッチが準備中の日の代わり（棟分けだけ。matches/hold.ts）
  hold: HOLD,
};

export interface CatalogEntry {
  id: string;
  name: string;
  group: 'main' | 'prison' | 'hidden' | 'sub';
  players: string;
}

/** 全35競技の一覧（v11 の ID と名称。docs/specs/v11/matches.csv と一致させる） */
export const CATALOG: CatalogEntry[] = [
  { id: 'm01', name: 'ピース・アセンブル', group: 'main', players: '12人' },
  { id: 'm02', name: 'フラッグ・フラッシュ', group: 'main', players: '11人' },
  { id: 'm03', name: 'ツイン・リンク', group: 'main', players: '10人' },
  { id: 'm04', name: '鉄道王国・改', group: 'main', players: '9人' },
  { id: 'm05', name: 'ナンバー・リレー', group: 'main', players: '8人' },
  { id: 'm06', name: 'クロス・カード', group: 'main', players: '7人' },
  { id: 'm07', name: '六角領域', group: 'main', players: '6人' },
  { id: 'm08', name: 'バリケード', group: 'main', players: '5人' },
  { id: 'm09', name: '四王の戦場・改', group: 'main', players: '4人' },
  { id: 'm10', name: 'トライアングル', group: 'main', players: '3人' },
  { id: 'm11', name: '最後の王座', group: 'main', players: '2人' },
  { id: 'p01', name: '数字の鎖', group: 'prison', players: '4人' },
  { id: 'p02', name: '瞬間記憶', group: 'prison', players: '4人' },
  { id: 'p03', name: 'スピードカード', group: 'prison', players: '4人' },
  { id: 'p04', name: '消えた図形', group: 'prison', players: '3人' },
  { id: 'p05', name: '21の攻防', group: 'prison', players: '3人' },
  { id: 'p06', name: '一筆の迷宮', group: 'prison', players: '3人' },
  { id: 'p07', name: 'ブラック＆ホワイト', group: 'prison', players: '3人' },
  { id: 'p08', name: '数字の天秤', group: 'prison', players: '2人' },
  { id: 'p09', name: '鏡の決闘', group: 'prison', players: '2人' },
  { id: 'p10', name: '最後の一手', group: 'prison', players: '2人' },
  { id: 'h01', name: '賢者の金庫', group: 'hidden', players: '1人' },
  { id: 'h02', name: '月下の賭場', group: 'hidden', players: '2人' },
  { id: 'h03', name: '鏡の迷宮', group: 'hidden', players: '1人' },
  { id: 'h04', name: '囚人の遺言', group: 'hidden', players: '1人' },
  { id: 'h05', name: '時の牢獄', group: 'hidden', players: '1人' },
  { id: 'h06', name: '影の対戦者', group: 'hidden', players: '2人' },
  { id: 'h07', name: '十二の証明', group: 'hidden', players: '1人' },
  { id: 'h08', name: '神の方程式', group: 'hidden', players: '1人' },
  { id: 's01', name: '数字当て', group: 'sub', players: '2人' },
  { id: 's02', name: '五目並べ', group: 'sub', players: '2人' },
  { id: 's03', name: 'ミニリバーシ', group: 'sub', players: '2人' },
  { id: 's04', name: '記憶カード', group: 'sub', players: '2人' },
  { id: 's05', name: 'ダイスパズル', group: 'sub', players: '2人' },
  { id: 's06', name: 'ミニジグソー', group: 'sub', players: '1〜2人' },
  // 奈落棟の食卓の遊び（2026-12-01）
  { id: 's07', name: '嘘つきダイス', group: 'sub', players: '2〜4人' },
  { id: 's08', name: '腕立て勝負', group: 'sub', players: '2人' },
  // v11 の 35 競技の後に足した物（docs/lineup.md）。奈落版は元の競技と同じ大会には出ない
  { id: 'q02', name: 'フラッグ・フラッシュ（奈落版）', group: 'prison', players: '2〜4人' },
  { id: 'q03', name: 'ツイン・リンク（奈落版）', group: 'prison', players: '3〜4人' },
  { id: 'q05', name: 'ナンバー・リレー（奈落版）', group: 'prison', players: '2・4人' },
  // 新しいクラウン・マッチの試作（new_main_matches の設計案。仮名）。日程にはまだ入れない
  { id: 'mk', name: '市場予測（試作）', group: 'main', players: '3〜12人' },
];

/**
 * 画面の確認が済んでいない競技。確認が済むまで本編の日程には使わない（完成扱いにしない）。
 */
// 昔からの競技は名前とルールを日本語のまま持っている。読む時に今の言語へ直す（日本語の時は元のまま）
for (const e of Object.values(MATCHES)) localizeProps(e as { name: string; summary: string; rules: string[] }, ['name', 'summary', 'rules']);
for (const c of CATALOG) localizeProps(c, ['name']);

export const LEGACY = new Set<string>([]);
export const isLegacy = (id: string) => LEGACY.has(id) && id in MATCHES;

/** v11 のルールで遊べる競技か */
export const isImplemented = (id: string) => id in MATCHES && !LEGACY.has(id);
