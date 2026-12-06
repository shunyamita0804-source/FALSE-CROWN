/**
 * 図鑑の印を付ける（core/zukan.ts の表の key）。場面を流した所から呼ぶ。印は端末（Meta）に残り、周回をまたいで貯まる。
 * 初めて見た時だけ保存する（同じ場面をもう一度見ても書き込まない）
 */
import { G } from './game';
import { saveMeta } from '../save/save';

// 部屋着の印はフィールドの描き直しのたびに呼ばれるので、配列を毎回探さないよう写しの Set で先に見る
let cacheOf: string[] | undefined;
let cache = new Set<string>();

export function zukanSee(key: string): void {
  const m = G.meta;
  m.zukan ??= [];
  if (cacheOf !== m.zukan) { cacheOf = m.zukan; cache = new Set(m.zukan); }
  if (cache.has(key)) return;
  cache.add(key);
  if (m.zukan.includes(key)) return;
  m.zukan.push(key);
  saveMeta(m);
}

/** 部屋着を見た印（会話のアップ絵・フィールドの歩く絵で、その服の人を見た時） */
export const zukanSeeWear = (id: string, p: string): void => { if (id.startsWith('npc_')) zukanSee(`wear:${id}:${p}`); };

/** 見た印（無ければ空） */
export const zukanSeen = (): readonly string[] => G.meta.zukan ?? [];
