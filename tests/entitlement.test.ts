import { afterEach, describe, expect, it } from 'vitest';
import { PRODUCTS, adFree, castCustomOpen, jobOpen, owns, setDevLocks, setPurchaseProvider, shopOpen, type ProductId } from '../src/app/entitlement';
import { EN_READY, shownLangs } from '../src/config/storeRelease';
import { afterMatchAd, setAdProvider } from '../src/app/ads';

const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage ??= {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
const fresh = { clears: 0, endings: [] as string[] };
const bought = (ids: ProductId[]) => setPurchaseProvider({ available: () => true, owned: (id) => ids.includes(id), purchase: async () => true, restore: async () => true });

afterEach(() => { setDevLocks(false); bought([]); setAdProvider({ ready: () => false, show: async () => {} }); });

describe('収益化（無料＋広告、12-04）', () => {
  it('開発版も、はじめは製品版と同じ鍵を見せる（12-06 本人）', () => {
    store.delete('fc.devLocks');
    expect(jobOpen('exec', 2, fresh)).toBe(false);
    expect(jobOpen('artist', 3, fresh)).toBe(false);
  });
  it('開発版で鍵を外すと全部選べて、広告も出さない', async () => {
    setDevLocks(false);
    expect(jobOpen('exec', 2, fresh)).toBe(true);
    expect(jobOpen('artist', 3, fresh)).toBe(true);
    expect(adFree()).toBe(true);
    let shown = 0;
    setAdProvider({ ready: () => true, show: async () => { shown++; } });
    expect(await afterMatchAd('main')).toBe(false);
    expect(shown).toBe(0);
  });
  it('製品版の鍵：2 周目の職業は結末まで行くと開き、特別な職業は買った物だけ', () => {
    setDevLocks(true);
    expect(jobOpen('sales', 1, fresh)).toBe(true);
    expect(jobOpen('exec', 2, fresh)).toBe(false);
    expect(jobOpen('exec', 2, { clears: 0, endings: ['out_day2'] })).toBe(true);
    // オタク（はじめの職業でも、一度結末まで遊ぶと開く。2026-12-08 本人）
    expect(jobOpen('otaku', 1, fresh, true)).toBe(false);
    expect(jobOpen('otaku', 1, { clears: 0, endings: ['out_day2'] }, true)).toBe(true);
    expect(jobOpen('artist', 3, fresh)).toBe(false);
    bought(['job_artist']);
    expect(jobOpen('artist', 3, fresh)).toBe(true);
    expect(jobOpen('host', 3, fresh)).toBe(false);
  });
  it('完成パックは特別な職業 4 つを全部含む', () => {
    setDevLocks(true);
    bought(['complete']);
    for (const j of ['artist', 'actor', 'host', 'oilheir']) expect(owns(`job_${j}` as ProductId)).toBe(true);
  });
  it('ショップの並びと、広告なし・参加者のカスタマイズ（12-06 本人）', () => {
    expect(PRODUCTS.slice(0, 3)).toEqual(['complete', 'cast', 'noads']);
    setDevLocks(true);
    expect(castCustomOpen()).toBe(false);
    bought(['cast']);
    expect(castCustomOpen()).toBe(true);
    bought(['complete']);
    expect(castCustomOpen()).toBe(true);
  });
  it('製品版は、決済がつながるまでショップと売り物の入口を出さない（審査で未完成と見られないように）', () => {
    setPurchaseProvider({ available: () => false, owned: () => false, purchase: async () => false, restore: async () => false });
    expect(shopOpen('product')).toBe(false);
    expect(shopOpen('dev')).toBe(true);
    bought([]);
    expect(shopOpen('product')).toBe(true);
  });
  it('製品版は、英語がそろうまで日本語だけ', () => {
    expect(shownLangs('dev').length).toBe(2);
    expect(shownLangs('product').map((l) => l.id)).toEqual(EN_READY ? ['ja', 'en'] : ['ja']);
  });
});
