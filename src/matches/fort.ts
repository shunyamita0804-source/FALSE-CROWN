/**
 * DAY10（3 人）のクラウン・マッチ「クラウン・フォート」（id fort）。
 * 【仮の中身】入口（日程・画面・説明・開発メニュー）を先につなぐための置き場所。いまは旧 M10「トライアングル」の決まりでそのまま動く。
 * 砦の本体ができたら、このファイルを丸ごと差し替える（export の名前 FORT は変えない。つなぎ方は docs/late_days.md）。
 * init の opts：priority（同点の時に使うアセンブルパズルの順位）。
 */
import { t } from '../i18n/i18n';
import type { MatchEngine } from './types';
import { M10, type M10State, type M10View } from './m10';

export type FortState = M10State;
export type FortView = M10View;

export const FORT: MatchEngine<FortState> = Object.create(M10, {
  id: { value: 'fort', enumerable: true },
  name: { get: () => t('eng.fort.name'), enumerable: true },
  summary: { get: () => t('eng.fort.summary'), enumerable: true },
  rules: { get: () => [t('fort.stub'), ...M10.rules], enumerable: true },
});
