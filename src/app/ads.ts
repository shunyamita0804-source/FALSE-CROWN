/**
 * 広告（2026-12-04 本人：無料＋広告。クラウン・マッチ・奈落マッチが終わるたびに出す、とカードで決定）。
 * 出す所：クラウン・マッチの結果と棟分けの後（各棟へ歩き出す前）、奈落マッチの脱落の場面の後（夜へ移る前）。
 * 主人公が脱落した時は出さない（結末の画面を優先）。完成パック（広告なし）を持っていれば出さない。開発版は出さない。
 * 実際の広告はまだ無い。将来の iOS 版で AdProvider に広告 SDK の全画面広告をつなぐ。
 */
import { adFree } from './entitlement';

export interface AdProvider {
  /** 広告を出せるか（読み込み済み・通信できる） */
  ready(): boolean;
  /** 全画面広告を出し、閉じられるまで待つ */
  show(): Promise<void>;
}

const none: AdProvider = { ready: () => false, show: async () => {} };
let provider: AdProvider = none;
export function setAdProvider(p: AdProvider): void { provider = p; }

/** 試合の後の広告（出せる時だけ）。出したら true */
export async function afterMatchAd(kind: 'main' | 'prison'): Promise<boolean> {
  void kind;
  if (adFree() || !provider.ready()) return false;
  await provider.show();
  return true;
}
