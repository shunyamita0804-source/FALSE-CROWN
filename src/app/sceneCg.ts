/** 場面の間だけ、一枚絵（cg/night/<名前>）を会話の窓・立ち絵・選択肢の後ろに出す。絵が無ければ、いつもの画面のまま */
import { assetUrl } from '../assets/registry';
import { G } from './game';

export async function withCg<T>(name: string, run: () => Promise<T>, over?: HTMLElement): Promise<T> {
  const url = assetUrl(`cg/night/${name}`);
  const hide = url ? G.ui.showCg(url, over) : null;
  try { return await run(); } finally { hide?.(); }
}
