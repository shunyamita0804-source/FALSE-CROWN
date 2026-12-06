/**
 * 図鑑の印を付ける（core/zukan.ts の表の key）。場面を流した所から呼ぶ。印は端末（Meta）に残り、周回をまたいで貯まる。
 * 初めて見た時だけ保存する（同じ場面をもう一度見ても書き込まない）
 */
import { G } from './game';
import { saveMeta } from '../save/save';

export function zukanSee(key: string): void {
  const m = G.meta;
  m.zukan ??= [];
  if (m.zukan.includes(key)) return;
  m.zukan.push(key);
  saveMeta(m);
}

/** 見た印（無ければ空） */
export const zukanSeen = (): readonly string[] => G.meta.zukan ?? [];
