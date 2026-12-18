import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * オープニングの脇役のアップ絵が、顔だけ画面いっぱいに拡大されない見張り（2026-12-18 本人：フリーターの店長の顔がでかすぎ）。
 * 胸から上の絵（768×1024）は portraits.json に style bust で登録しないと、旧来の全身の絵として 185% に拡大されて頭だけになる。
 * opening.json の話し手で、絵のフォルダがある人は全員 bust で登録されていること。
 */
const opening = JSON.parse(readFileSync('src/data/opening.json', 'utf8'));
const styles = JSON.parse(readFileSync('src/data/portraits.json', 'utf8')).characters as Record<string, { style?: string }>;

const speakers = new Set<string>();
const walk = (o: unknown): void => {
  if (Array.isArray(o)) o.forEach(walk);
  else if (o && typeof o === 'object') {
    const r = o as Record<string, unknown>;
    if (typeof r.s === 'string') speakers.add(r.s);
    Object.values(r).forEach(walk);
  }
};
walk(opening);

describe('オープニングの脇役のアップ絵', () => {
  it('絵のある話し手は portraits.json に bust で登録してある', () => {
    const extras = opening.extras as Record<string, { voiceOnly?: boolean }>;
    const bad = [...speakers].filter((s) => extras[s] && !extras[s].voiceOnly && existsSync(`public/assets/characters/${s}`) && styles[s]?.style !== 'bust');
    expect(bad).toEqual([]);
  });
});
