import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HERO_JOBS } from '../src/core/heroJob';
import { POOL_NPCS } from '../src/data/characters';
import { HEAD } from '../src/data/headfit';

describe('並べて出す立ち絵の頭の大きさの表（D-3295）', () => {
  it('遊ぶ時に出る全員と、主人公の全職業が載っている', () => {
    const heroes = ['m', 'f'].flatMap((g) => [`hero_${g}`, ...HERO_JOBS.map((j) => `hero_${g}_${j.id}`)]).filter((f) => existsSync(`public/assets/characters/${f}`));
    expect([...POOL_NPCS.map((n) => n.id), ...heroes].filter((id) => !HEAD[id])).toEqual([]);
  });
});
