/** サバイバルの寝室：残り2人の夜の話（2026-12-25 本人「2人きりになって2人で寝ると…2人で会話するように」） */
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { LS_PILLOW, lsPillowTopic } from '../src/ui/games/lssay';

describe('残り2人の夜の話', () => {
  const o = { last: false, mateWeak: false, heroWeak: false, said: [] as string[], seed: 'a:1' };
  it('最後の夜 → 2人になった最初の夜 → 弱っている方 → 残りの順。同じ話は1試合に1回', () => {
    expect(lsPillowTopic({ ...o, last: true })).toBe('last');
    expect(lsPillowTopic(o)).toBe('first');
    expect(lsPillowTopic({ ...o, said: ['first'], mateWeak: true, heroWeak: true })).toBe('weakMe');
    expect(lsPillowTopic({ ...o, said: ['first', 'weakMe'], mateWeak: true, heroWeak: true })).toBe('weakYou');
    const said: string[] = [];
    for (let n = 0; n < 4; n++) said.push(lsPillowTopic({ ...o, said, seed: `a:${n}` })!);
    expect(new Set(said).size).toBe(4);
    expect(lsPillowTopic({ ...o, said })).toBeNull();
  });
  it('22人とも、7つの話題を自分の言葉で持つ（同じ文を2人が言わない）', () => {
    const files = readdirSync('src/data/persona').filter((f) => f.endsWith('.json'));
    expect(files.length).toBe(22);
    for (const tp of LS_PILLOW) for (const part of ['q', 'a', 'b']) {
      const all = files.map((f) => JSON.parse(readFileSync(`src/data/persona/${f}`, 'utf8')).lines[`ls.say.pillow.${tp}.${part}`]?.[0] as string);
      expect(all.every(Boolean), `${tp}.${part}`).toBe(true);
      // 「ここを出たら、何がしたい？」のような決まった問いかけは近くてよい
      if (tp !== 'after' || part !== 'q') expect(new Set(all).size, `${tp}.${part}`).toBe(all.length);
    }
  });
});
