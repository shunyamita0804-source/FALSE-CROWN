/**
 * DAY11 決勝（2 人、id fin）。3 競技をくじの順に行い、先に 2 勝した方が優勝（本人の決定 2026-12-22）。
 * 【仮の中身】入口（日程・画面・説明・開発メニュー）を先につなぐための置き場所。いまは旧 M11「最後の王座」（5 種目・先に 3 勝）でそのまま動く。
 * 決勝の本体ができたら、このファイルを丸ごと差し替える（export の名前 FIN は変えない。つなぎ方は docs/late_days.md）。
 * init の opts：only（開発メニューで 1 競技だけ試す時の印。ふだんは無い）。同点の優先順位は決勝では使わない（再戦で決める）。
 */
import { t } from '../i18n/i18n';
import type { MatchEngine } from './types';
import { M11, type M11Move, type M11State, type M11View } from './m11';

/** 決勝の 3 競技：hb＝ヒット＆ブロー、mon＝モンスターの盤上戦、rush＝直感の早解き勝負 */
export type FinOnly = 'hb' | 'mon' | 'rush';
export type FinState = M11State;
export type FinMove = M11Move;
export type FinView = M11View;

export const FIN: MatchEngine<FinState, FinMove, FinView> = Object.create(M11, {
  id: { value: 'fin', enumerable: true },
  name: { get: () => t('eng.fin.name'), enumerable: true },
  summary: { get: () => t('eng.fin.summary'), enumerable: true },
  rules: { get: () => [t('fin.stub'), ...M11.rules], enumerable: true },
});
