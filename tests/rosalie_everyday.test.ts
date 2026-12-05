import { describe, expect, it } from 'vitest';
import dialogue from '../src/data/dialogue.json';
import npcLines from '../src/locales/ja/npc_lines.json';
import gather from '../src/data/gather_talk.json';
import { readFileSync } from 'node:fs';

/**
 * ロザリーの普段の台詞に女優ネタを使いすぎない（2026-12-05 本人「『台本のない芝居って、こんなに楽しいのね』など女優ネタが多すぎる。
 * モデルもしているので普通の会話を多めに」。1 場面 1 回まで、身の上・自己紹介・職業が主題の場面は別）。
 */
const ACT = /台本|芝居|舞台|女優|演技|役者|共演|観客|出番|撮り直し|幕|拍手|主役|脇役|NG/;
const ROS = 'npc_11_kisaragi';

describe('ロザリーの普段の台詞', () => {
  it('会話の基本の台詞（47 本）で女優ネタは多くて 1 本', () => {
    const xs = (dialogue as { entries: { npcId: string; text: string }[] }).entries.filter((e) => e.npcId === ROS && ACT.test(e.text));
    expect(xs.length, xs.map((e) => e.text).join(' / ')).toBeLessThanOrEqual(1);
  });

  it('雑談・約束・断りの補助台詞に女優ネタは無い', () => {
    const src = readFileSync('src/npc/lines.ts', 'utf8');
    const blocks = src.split(`  ${ROS}: {`).slice(1).map((b) => b.slice(0, b.indexOf('\n  },')));
    expect(blocks.length).toBeGreaterThan(0);
    for (const b of blocks) for (const m of b.matchAll(/'([^']*)'/g)) expect(ACT.test(m[1]), m[1]).toBe(false);
  });

  it('競技中のチャットと試合前の立ち話で女優ネタは多くて 1 本', () => {
    const strs = (o: unknown): string[] => typeof o === 'string' ? [o] : Array.isArray(o) ? o.flatMap(strs) : o && typeof o === 'object' ? Object.values(o).flatMap(strs) : [];
    expect(strs((npcLines as Record<string, unknown>)[ROS]).filter((x) => ACT.test(x)).length).toBeLessThanOrEqual(1);
    expect(strs((gather as Record<string, unknown>)[ROS]).filter((x) => ACT.test(x)).length).toBeLessThanOrEqual(1);
  });
});
