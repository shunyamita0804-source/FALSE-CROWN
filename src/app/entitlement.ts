/**
 * 収益化（2026-12-04 本人が変更：無料＋広告。旧「初日無料＋本編買い切り」はやめた）。
 * - 本編は全日程を無料で遊べる。クラウン・マッチ・奈落マッチの後に広告（app/ads.ts。本人がカードで「試合ごと」に決定）
 * - 売る物：完成パック（広告なし＋参加者のカスタマイズ＋特別な職業 4 つ）、参加者のカスタマイズ、広告なし、特別な職業を 1 つずつ（12-06 本人）
 * - 開発版（GitHub Pages、VITE_CHANNEL 未指定または dev）: 特別な職業も選べる。広告は出さない
 * - 製品版（VITE_CHANNEL=product）: 購入した物だけ解放
 * 実際の決済はまだ実装していない。将来の iOS 版では PurchaseProvider に StoreKit の非消費型アプリ内購入を実装して差し替える。
 * 価格は未確定のため表示しない。
 * 無料・有料のどちらでも競技の勝敗や NPC の思考には一切関与しない。ただし特別な職業だけは、
 * 本人の決めで始まりの友好度・尊敬度が上乗せされる（値は core/heroJob.ts の FAME_START、12-06 から +10）。
 */
export type Channel = 'dev' | 'product';
export const CHANNEL: Channel = import.meta.env.VITE_CHANNEL === 'product' ? 'product' : 'dev';

/**
 * 売る物（非消費型）。ショップの並びもこの順（2026-12-06 本人「完成パック、参加プレイヤーカスタマイズ、広告、課金キャラ」）。
 * complete＝完成パック（広告なし＋参加者のカスタマイズ＋特別な職業 4 つ）、cast＝参加者のカスタマイズ（最初の 11 人を自分で選ぶ）、
 * noads＝広告なし、job_*＝特別な職業を 1 つ
 */
export type ProductId = 'complete' | 'cast' | 'noads' | 'job_artist' | 'job_actor' | 'job_host' | 'job_oilheir';
export const PRODUCTS: readonly ProductId[] = ['complete', 'cast', 'noads', 'job_artist', 'job_actor', 'job_host', 'job_oilheir'];
/** 特別な職業（完成パックに入る） */
export const SPECIAL_JOBS = ['artist', 'actor', 'host', 'oilheir'] as const;

export interface PurchaseProvider {
  /** 決済手段が利用できるか */
  available(): boolean;
  /** 購入済みか（端末に保存された購入情報） */
  owned(id: ProductId): boolean;
  purchase(id: ProductId): Promise<boolean>;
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
  owned: (id: ProductId) => provider.owned(id),
  purchase: (id: ProductId) => provider.purchase(id),
  restore: () => provider.restore(),
};

/**
 * 開発版で、製品版の鍵の見え方を確かめる（開発者メニューの切り替え。端末に覚える。12-06 から既定は「見る」）。
 * 入れている間は、開発版でも買っていない物は鍵がかかり、2 周目の職業もクリアするまで選べない
 */
export function devLocks(): boolean {
  if (CHANNEL !== 'dev') return false;
  // 2026-12-06 本人「2周目は黒いシルエットに？、課金は鎖」：開発版でも、はじめは製品版と同じ鍵を見せる。
  // 全部の職業で試したい時は、開発者メニュー「製品版の鍵：見ない」で外す（端末に覚える）
  try { return localStorage.getItem('fc.devLocks') !== '0'; } catch { return true; }
}
export function setDevLocks(on: boolean): void {
  try { localStorage.setItem('fc.devLocks', on ? '1' : '0'); } catch { /* 保存できない端末 */ }
}
/** 製品版の決まりで判定するか */
const productRules = (): boolean => CHANNEL === 'product' || devLocks();

/**
 * 1 周目の参加者の初回ロック（core/castUnlock.ts、2026-12-16）を効かせるか。製品版はいつも、開発版は「製品版の鍵」を見る時だけ
 * （開発者メニューの「製品版の鍵：見ない」で、ロック中の人も含めて抽選・選択できる）
 */
export const castLocksOn = (): boolean => productRules();

/** 本編はいつも全部遊べる（無料＋広告）。古い呼び出しのために残す */
export function fullUnlocked(): boolean {
  return true;
}
export function dayUnlocked(_day: number): boolean {
  return true;
}

/** 持っているか（完成パックを持っていれば、特別な職業は全部持っている） */
export function owns(id: ProductId): boolean {
  if (!productRules()) return true;
  return provider.owned(id) || (id !== 'complete' && provider.owned('complete'));
}

/**
 * ショップと売り物の入口を出すか。製品版は、決済がつながるまで（provider.available() が false の間）全部隠す。
 * 買えない物が並ぶ画面は、審査で未完成と見られるため（審査の指針 2.1）。StoreKit をつなげば自動で出る。開発版はいつも出す
 */
export function shopOpen(channel: Channel = CHANNEL): boolean {
  return channel === 'dev' || provider.available();
}

/** 広告を出さないか（完成パックか広告なし。開発版は広告を出さない） */
export function adFree(): boolean {
  return CHANNEL === 'dev' || provider.owned('complete') || provider.owned('noads');
}

/** 参加者のカスタマイズ（最初の 11 人を自分で選ぶ）ができるか。完成パックにも入っている */
export function castCustomOpen(): boolean {
  return owns('cast');
}

/**
 * 主人公の職業の解放（2026-12-04 本人）。2 周目の職業は、一度でも結末まで行った端末で選べる（クリアでも脱落でも）。
 * 特別な職業は、完成パックか、その職業を買った時だけ
 */
export function jobOpen(job: string, tier: number, meta: { clears: number; endings: string[] }, afterPlay = false): boolean {
  // afterPlay：はじめの職業でも、2 周目と同じく一度結末まで遊ぶと開く（オタク、2026-12-08 本人）
  if (tier === 1 && !afterPlay) return true;
  if (tier <= 2) return !productRules() || meta.clears > 0 || meta.endings.length > 0;
  return owns(`job_${job}` as ProductId);
}
/** 古い呼び出し（オープニングで選ぶ時）：段ごとに、1 つでも選べるか */
export function jobUnlocks(meta: { clears: number; endings: string[] }): { second: boolean; special: boolean } {
  return { second: jobOpen('', 2, meta), special: SPECIAL_JOBS.some((j) => jobOpen(j, 3, meta)) };
}
