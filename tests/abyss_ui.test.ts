import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import ja from '../src/locales/ja/ui.json';

/** 2026-12-28 奈落マッチの画面の点検で見つけた型（D-3280）。同じ形で戻らないようにする */
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : []; });

describe('奈落マッチの画面', () => {
  it('ボタンの名前は btn-primary（btn primary だと絵の部品が張られない）', () => {
    const bad = walk('src/ui').filter((f) => /['"`]btn (primary|secondary|danger)\b/.test(readFileSync(f, 'utf8')));
    expect(bad).toEqual([]);
  });

  it('名前と助詞の間を空けない', () => {
    const bad = Object.entries(ja as Record<string, unknown>).filter(([k, v]) => /^(p\d\d|m0\d)\./.test(k) && typeof v === 'string' && /\{(name|other|target)\} (?=[がはのをに])/.test(v)).map(([k]) => k);
    expect(bad).toEqual([]);
  });

  it('奈落マッチで使う競技は、どれも最下位が脱落することを順位表の下に出す', () => {
    const src = (id: string) => readFileSync(`src/ui/games/${id}.ts`, 'utf8');
    for (const id of ['p01', 'p02', 'p03', 'p04', 'p05', 'p06', 'p07', 'p08', 'p09']) expect(src(id), id).toContain("t('p01.lastNote')");
    for (const id of ['m02', 'm03', 'm05']) expect(src(id), id).toContain('prisonLastNote(ui)');
  });

  it('盤の下にボタンを足すと切れる競技は、「結果へ進む」の置き場所を画面の中に用意する', () => {
    for (const id of ['p10', 'tiebreak']) expect(readFileSync(`src/ui/games/${id}.ts`, 'utf8'), id).toContain('data-done-slot');
  });
});
