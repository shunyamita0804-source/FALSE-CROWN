/**
 * コンテンツ解放（収益化方式：初日無料＋本編買い切り）。
 * - 開発版（GitHub Pages、VITE_CHANNEL 未指定または dev）: 全日程を無料解放
 * - 製品版（VITE_CHANNEL=product）: 2日目以降は購入済みの場合だけ解放
 * 実際の決済はまだ実装していない。将来の iOS 版では PurchaseProvider に
 * StoreKit の非消費型アプリ内購入を実装して差し替える。価格は未確定のため表示しない。
 * 無料・有料のどちらでも競技の勝敗や NPC の思考には一切関与しない。ただし特別な職業（別売り予定）だけは、
 * 本人の決め（2026-12-04）で始まりの友好度・尊敬度が +5 になる（core/heroJob.ts の applyJobStart）。
 */
export type Channel = 'dev' | 'product';
export const CHANNEL: Channel = import.meta.env.VITE_CHANNEL === 'product' ? 'product' : 'dev';

/** 無料で遊べる最終日 */
export const FREE_DAYS = 1;

export interface PurchaseProvider {
  /** 決済手段が利用できるか */
  available(): boolean;
  /** 購入済みか（端末に保存された購入情報） */
  owned(): boolean;
  purchase(): Promise<boolean>;
  restore(): Promise<boolean>;
}

/** 決済未実装の間の仮プロバイダー：購入はできず、購入済みにもならない */
const stub: PurchaseProvider = {
  available: () => false,
  owned: () => false,
  purchase: async () => false,
  restore: async () => false,
};

let provider: PurchaseProvider = stub;

export function setPurchaseProvider(p: PurchaseProvider): void {
  provider = p;
}

export const Purchase = {
  available: () => provider.available(),
  purchase: () => provider.purchase(),
  restore: () => provider.restore(),
};

/** 完全版が解放されているか */
export function fullUnlocked(): boolean {
  return CHANNEL === 'dev' || provider.owned();
}

/** その日をプレイできるか */
export function dayUnlocked(day: number): boolean {
  return day <= FREE_DAYS || fullUnlocked();
}

/**
 * 主人公の職業の解放（2026-12-04 本人）。2周目の職業は、一度でも結末まで行った端末で選べる（クリアでも脱落でも）。
 * 特別な職業（人気アイドル歌手・人気俳優）は別売りの予定で、決済が無い間は開発版だけ選べる。
 */
export function jobUnlocks(meta: { clears: number; endings: string[] }): { second: boolean; special: boolean } {
  return { second: CHANNEL === 'dev' || meta.clears > 0 || meta.endings.length > 0, special: CHANNEL === 'dev' };
}
