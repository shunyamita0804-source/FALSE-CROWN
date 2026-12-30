import { existsSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HERO_JOBS } from '../src/core/heroJob';
import { POOL_NPCS } from '../src/data/characters';
import { EYE_AT, faceIconBox, HEAD, ICON_FIT as fit, ICON_SPAN } from '../src/data/headfit';

describe('並べて出す立ち絵の頭の大きさの表（D-3295）', () => {
  it('遊ぶ時に出る全員と、主人公の全職業が載っている', () => {
    const heroes = ['m', 'f'].flatMap((g) => [`hero_${g}`, ...HERO_JOBS.map((j) => `hero_${g}_${j.id}`)]).filter((f) => existsSync(`public/assets/characters/${f}`));
    expect([...POOL_NPCS.map((n) => n.id), ...heroes].filter((id) => !HEAD[id])).toEqual([]);
  });
});

describe('丸い顔アイコンの大きさと位置（D-3298）', () => {
  const icons = readdirSync('public/assets/characters').filter((d) => existsSync(`public/assets/characters/${d}/face_icon.webp`));
  it('アイコンのある全員に、位置の表と頭の表がある（足したら python3 scripts/make-face-icon-fit.py と headfit.ts）', () => {
    expect(icons.length).toBeGreaterThan(40);
    expect(icons.filter((id) => !fit[id] || !HEAD[id])).toEqual([]);
  });
  it('枠の中の頭の大きさが全員そろい、目の高さと左右の中央も合う', () => {
    const bad = icons.flatMap((id) => {
      const b = faceIconBox(id), [s, dx, dy] = fit[id], [hs, eye, cx] = HEAD[id];
      const head = s / hs / b.size, eyeAt = (eye * s + dy - b.y) / b.size, mid = (cx * s + dx - b.x) / b.size;
      return Math.abs(head * ICON_SPAN - 1) < 0.03 && Math.abs(eyeAt - EYE_AT) < 0.05 && Math.abs(mid - 0.5) < 0.05 ? [] : [`${id} ${[head * ICON_SPAN, eyeAt, mid].map((n) => n.toFixed(3))}`];
    });
    expect(bad).toEqual([]);
  });
});
