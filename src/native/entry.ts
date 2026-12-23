/**
 * iOS のアプリの入口（vite.config.ts が FC_TARGET=ios の時だけ、index.html の main.ts をこのファイルに差し替える）。
 * ゲームの本体は読み込まれた時点でセーブを読むので、先に端末の保存先を用意してから本体を読み込む。
 */
import { registerPlugin } from '@capacitor/core';
// 本体より先に読む（後にすると、起動の一瞬だけ「横向きにしてください」などの素の文字が見える）
import '../style.css';
import { openNativeStore, type SaveStoreBridge } from './store';
import { installMediaFetch } from './mediaFetch';
import { installKeepAwake } from './keepAwake';

interface GameShell extends SaveStoreBridge {
  keepAwake(o: { on: boolean }): Promise<void>;
}

const shell = registerPlugin<GameShell>('SaveStore');

async function start(): Promise<void> {
  installMediaFetch();
  try {
    (globalThis as { __fcStorage?: unknown }).__fcStorage = await openNativeStore(shell);
  } catch (e) {
    // 読めない時は localStorage のまま動かす（save/save.ts）
    console.error('[save] 端末の保存先を開けない', e);
  }
  installKeepAwake((on) => void shell.keepAwake({ on }).catch(() => undefined));
  await import('../main');
}
void start();
