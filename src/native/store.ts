/**
 * iOS のアプリの保存先（2026-12-24）。
 * WebView の localStorage は、端末の空きが減ると iOS が消すことがあり、書いた直後に落とされると最後の分が残らないこともある。
 * アプリではセーブを端末のファイル（ios/App/App/SaveStorePlugin.swift、バックアップの対象）に置く。
 * ゲーム側（save/save.ts）は同期で読み書きするので、起動の時に全部を読んで覚えておき、書く時は覚えとファイルの両方へ書く。
 */
import type { StorageLike } from '../save/save';

export interface SaveStoreBridge {
  load(): Promise<{ entries: Record<string, string> }>;
  set(o: { key: string; value: string }): Promise<void>;
  remove(o: { key: string }): Promise<void>;
}

/** ファイルの中身を読み終えてから、同期で使える保存先を返す */
export async function openNativeStore(bridge: SaveStoreBridge): Promise<StorageLike> {
  const map = new Map(Object.entries((await bridge.load()).entries));
  /** 前の書き込みが端末に届かなかった。次の書き込みを失敗として返し、呼んだ側の「古い控えを手放して書き直す」に任せる */
  let failed = false;
  const watch = (p: Promise<void>): void => {
    p.catch((e: unknown) => {
      failed = true;
      console.warn('[save] 端末に書けなかった', e);
    });
  };
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      if (failed) {
        failed = false;
        throw new Error('save store write failed');
      }
      map.set(key, value);
      // 書く順番はアプリ側（1 本の列）が守るので、ここでは待たない。待つと、アプリを離れる時の保存が間に合わないことがある
      watch(bridge.set({ key, value }));
    },
    removeItem: (key) => {
      if (map.delete(key)) watch(bridge.remove({ key }));
    },
  };
}
