import { describe, expect, it } from 'vitest';
import lock from '../src/data/voice_lock.json';
import fame from '../src/data/fame.json';
import life from '../src/data/life.json';
import lifeLate from '../src/data/life_late.json';
import lifeMorning from '../src/data/life_morning.json';
import lifeScenes from '../src/data/life_scenes.json';
import story from '../src/data/story_events.json';
import voice from '../src/data/voice.json';
import wing from '../src/data/wing.json';

/** データの中の文字列を全部集める */
function strings(o: unknown, out: Set<string>): Set<string> {
  if (typeof o === 'string') out.add(o);
  else if (Array.isArray(o)) for (const v of o) strings(v, out);
  else if (o && typeof o === 'object') for (const v of Object.values(o)) strings(v, out);
  return out;
}

describe('ボイス台本の確定版（録音する台詞）', () => {
  it('確定した台詞がゲームのデータに同じ文で残っている', () => {
    const all = new Set<string>();
    for (const d of [fame, life, lifeLate, lifeMorning, lifeScenes, story, voice, wing]) strings(d, all);
    const missing: string[] = [];
    for (const [id, lines] of Object.entries((lock as { lines: Record<string, string[]> }).lines)) {
      for (const t of lines) if (!all.has(t)) missing.push(`${id}: ${t}`);
    }
    // 止まったら：録音済みかどうかを本人に確認してから変える。録音前で了承済みなら src/data/voice_lock.json も同じ文に直す。
    expect(missing).toEqual([]);
  });
});
