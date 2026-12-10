import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import lock from '../src/data/voice_lock.json';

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
    // src/data の JSON 全部（声の表そのものは除く）。新しい 5 人の台詞は雑談・夜の話・水回りなど、あちこちのファイルにあるため
    for (const f of readdirSync('src/data')) {
      if (!f.endsWith('.json') || f === 'voice_lines.json' || f === 'voice_lock.json') continue;
      strings(JSON.parse(readFileSync(`src/data/${f}`, 'utf8')), all);
    }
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
