import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import SCENES from '../src/data/life_scenes.json';
import LIFE from '../src/data/life.json';

// assets/registry.ts の EXPRESSIONS・CONDITION_EXPRESSIONS と同じ（registry はビルド時の一覧を読むのでテストから読めない）
const EXPRESSIONS = ['normal', 'smile', 'anger', 'sad', 'wary', 'smirk', 'surprise', 'think'];
const CONDITION_EXPRESSIONS = ['back', 'noglasses', 'sleepy'];
// ui/art.ts の EVENT_EXPRESSIONS と同じ（12-02 人物担当の納品。主人公は男女とも全部ある）
const EVENT_EXPRESSIONS = ['cry', 'pale', 'laugh', 'blush', 'resolve', 'tired', 'night', 'night_smile'];

/** 困りごとの間の表情（12-01 人物担当の納品）：台詞で指定した表情の絵が、その人のフォルダに必ずある */
describe('困りごとの表情', () => {
  const known = new Set<string>([...EXPRESSIONS, ...CONDITION_EXPRESSIONS, ...EVENT_EXPRESSIONS]);
  const lines = Object.values(SCENES.troubles as Record<string, { pre: unknown[]; ok: unknown[]; found?: unknown[]; together?: { talk: unknown[] }; decline?: unknown[]; follow?: unknown[] }>)
    .flatMap((t) => [...t.pre, ...t.ok, ...(t.found ?? []), ...(t.together?.talk ?? []), ...(t.decline ?? []), ...(t.follow ?? [])]) as { s: string; e?: string }[];

  it('表情の名前が正しい', () => {
    for (const l of lines) if (l.e) expect(known.has(l.e), `${l.s} ${l.e}`).toBe(true);
  });

  it('困りごとの表情は、その人の絵がある', () => {
    for (const l of lines) {
      if (!l.e || !CONDITION_EXPRESSIONS.includes(l.e)) continue;
      expect(existsSync(`public/assets/characters/${l.s}/portrait_${l.e}.webp`), `${l.s} ${l.e}`).toBe(true);
    }
  });

  it('3 人とも使っている', () => {
    const used = new Set(lines.map((l) => `${l.s}:${l.e}`));
    for (const k of ['npc_08_dojima:back', 'npc_12_kuze:noglasses', 'npc_09_asahina:sleepy']) expect(used.has(k), k).toBe(true);
  });
});

/** 主人公の台詞の表情（12-02 イベント表情）：男女どちらの絵もある */
describe('主人公の台詞の表情', () => {
  const lines: { s: string; e?: string }[] = [];
  const walk = (o: unknown): void => {
    if (Array.isArray(o)) o.forEach(walk);
    else if (o && typeof o === 'object') {
      const r = o as { s?: unknown; e?: unknown };
      if (r.s === 'hero' && typeof r.e === 'string') lines.push(r as { s: string; e: string });
      Object.values(o).forEach(walk);
    }
  };
  walk(LIFE); walk(SCENES);

  it('部屋を訪ねた夜の問いかけは部屋着の顔', () => {
    expect(lines.filter((l) => l.e === 'night' || l.e === 'night_smile').length).toBeGreaterThanOrEqual(16);
  });

  it('指定した表情の絵が男女とも揃っている', () => {
    for (const l of lines) for (const g of ['hero_m', 'hero_f']) expect(existsSync(`public/assets/characters/${g}/portrait_${l.e}.webp`), `${g} ${l.e}`).toBe(true);
  });
});
