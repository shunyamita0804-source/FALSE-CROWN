import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import arrow from '../src/data/arrow_night.json';
import lock from '../src/data/voice_lock.json';
import fame from '../src/data/fame.json';
import life from '../src/data/life.json';
import lifeLate from '../src/data/life_late.json';
import lifeMorning from '../src/data/life_morning.json';
import lifeScenes from '../src/data/life_scenes.json';
import story from '../src/data/story_events.json';
import voice from '../src/data/voice.json';
import wing from '../src/data/wing.json';
import greetClose from '../src/data/greet_close.json';
import nightOut from '../src/data/night_out.json';
import dialogue from '../src/data/dialogue.json';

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
    for (const d of [fame, life, lifeLate, lifeMorning, lifeScenes, story, voice, wing, arrow, greetClose, nightOut, dialogue]) strings(d, all);
    // 会話の決まり文句（src/npc/lines.ts）も、文字列のまま拾う
    for (const m of readFileSync('src/npc/lines.ts', 'utf8').matchAll(/'((?:[^'\\\n]|\\.)*)'/g)) all.add(m[1]);
    const missing: string[] = [];
    for (const [id, lines] of Object.entries((lock as { lines: Record<string, string[]> }).lines)) {
      for (const t of lines) if (!all.has(t)) missing.push(`${id}: ${t}`);
    }
    // 止まったら：録音済みかどうかを本人に確認してから変える。録音前で了承済みなら src/data/voice_lock.json も同じ文に直す。
    expect(missing).toEqual([]);
  });
});
