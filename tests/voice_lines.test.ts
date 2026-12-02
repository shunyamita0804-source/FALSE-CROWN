import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import table from '../src/data/voice_lines.json';
import lock from '../src/data/voice_lock.json';

type T = { characters: Record<string, { dir: string; lines?: Record<string, { file: string; gain: number }>; expr?: Record<string, { file: string; gain: number }> }> };
const C = (table as unknown as T).characters;
const L = (lock as { lines: Record<string, string[]> }).lines;

describe('台詞ごとの声（voice_lines.json）', () => {
  it('音源が置いてあり、台詞は確定台本の文と同じ', () => {
    for (const [id, c] of Object.entries(C)) {
      for (const [text, clip] of Object.entries(c.lines ?? {})) {
        expect(existsSync(`public/assets/${c.dir}/${clip.file}`), `${id} ${clip.file}`).toBe(true);
        expect(L[id]?.includes(text), `${id}: ${text}`).toBe(true);
        expect(clip.gain).toBeGreaterThan(0);
      }
      for (const [e, clip] of Object.entries(c.expr ?? {})) expect(existsSync(`public/assets/${c.dir}/${clip.file}`), `${id} ${e}`).toBe(true);
    }
  });
});
