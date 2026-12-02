/**
 * Q02 フラッグ・フラッシュ（監獄版）の休憩の会話（全競技共通の札 2 枚：聞く「どの札にする？」、伝える「［候補］を選ぶつもり」）。
 * 出せる札の決まり、答えが「出題者の話」になること、答え合わせ、CPU の出題者が言った候補を選ぶこと。
 */
import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { ALL_IDS, type CharId } from '../src/data/characters';
import type { M02State } from '../src/matches/m02';
import { Q02 } from '../src/matches/q';
import { simulate } from './helpers';

const NPCS = ALL_IDS.filter((x) => x !== 'hero');
/** 最初のラウンドを、全員の空の回答で終えて休憩にする */
function toBreak(s: M02State): void {
  const setter = Q02.pending(s)[0];
  Q02.submit(s, setter, { t: 'pick', i: 0 });
  for (const p of s.players) Q02.submit(s, p, { t: 'ready' });
  for (const p of s.players) Q02.submit(s, p, Q02.defaultMove(s, p));
  expect(s.phase).toBe('break');
}

describe('Q02 フラッグ・フラッシュ（監獄版）の休憩の会話（共通の札）', () => {
  it('聞けるのは次の出題者にだけ。伝えられるのは次の出題者だけ。同じ札は 1 人に 1 回', () => {
    const s = Q02.init(['hero', NPCS[0], NPCS[1]] as CharId[], Rng.from(1), {}) as M02State;
    toBreak(s);
    const next = s.order[1];
    const others = s.players.filter((p) => p !== next);
    const [a, b] = others;
    expect(Q02.validate(s, a, { t: 'ask', to: b })).toBe(false);
    expect(Q02.validate(s, a, { t: 'tell', to: b, card: 0 })).toBe(false);
    expect(Q02.validate(s, next, { t: 'ask', to: a })).toBe(false);
    expect(Q02.validate(s, next, { t: 'tell', to: a, card: 3 })).toBe(false);
    expect(Q02.validate(s, a, { t: 'ask', to: next })).toBe(true);
    Q02.submit(s, a, { t: 'ask', to: next });
    expect(Q02.validate(s, a, { t: 'ask', to: next })).toBe(false);
    expect(Q02.pending(s)).toEqual([next]);
    // 返事の無い話がある間は始まらない
    for (const p of others) Q02.submit(s, p, { t: 'ready' });
    expect(s.phase).toBe('break');
  });

  it('聞いた答えは、次のラウンドの「出題者の話」になる。違う候補を選べば、聞いた人の信頼が下がる', () => {
    const s = Q02.init(['hero', NPCS[2], NPCS[3]] as CharId[], Rng.from(2), {}) as M02State;
    toBreak(s);
    const next = s.order[1];
    const [a, b] = s.players.filter((p) => p !== next);
    Q02.submit(s, a, { t: 'ask', to: next });
    Q02.submit(s, next, { t: 'answer', id: 1, card: 2, sincere: false });
    Q02.submit(s, next, { t: 'tell', to: b, card: 1, sincere: false });
    expect(s.words![1].lie).toBe(true);
    if (b === 'hero') expect(JSON.stringify(Q02.view(s, 'hero'))).not.toContain('"lie"');
    else Q02.submit(s, b, { t: 'reply', id: 2, yes: true });
    for (const p of s.players) Q02.submit(s, p, { t: 'ready' });
    expect(s.phase).toBe('pick');
    Q02.submit(s, next, { t: 'pick', i: 0 });
    expect(s.tips[1]).toMatchObject({ [a]: 2, [b]: 1 });
    expect(Q02.view(s, a).tip).toBe(2);
    s.tj = [];
    for (const p of s.players) Q02.submit(s, p, { t: 'ready' });
    for (const p of s.players) Q02.submit(s, p, Q02.defaultMove(s, p));
    expect(s.words!.every((x) => x.wrong === true)).toBe(true);
    expect(s.tj).toEqual(expect.arrayContaining([{ kind: 'caught', a: next, b: a }, { kind: 'caught', a: next, b }]));
  });

  it('NPC だけの対戦でも話が交わされ、本心で言った候補は、その出題者が実際に選ぶ', () => {
    const N = Number(process.env.LAB_N ?? 120);
    let words = 0; let said = 0; let kept = 0; let lies = 0;
    for (let seed = 1; seed <= N; seed++) {
      const players = Rng.from(seed).shuffle(NPCS.slice(seed % 7, (seed % 7) + 2 + (seed % 3))) as CharId[];
      const r = simulate('q02', seed, players);
      const st = r.slot.state as M02State;
      expect(st.phase).toBe('done');
      for (const x of st.words ?? []) {
        words++;
        if (typeof x.card !== 'number') continue;
        if (x.lie) { lies++; continue; }
        said++;
        if (x.card === st.chosen[x.round]) kept++;
      }
    }
    const line = `q02 talk: words/game ${(words / N).toFixed(2)} sincere ${said} matched ${(kept / Math.max(1, said)).toFixed(2)} lies ${lies}`;
    if (process.env.LAB_OUT) appendFileSync(process.env.LAB_OUT, line + '\n');
    expect(words / N).toBeGreaterThan(1);
    expect(kept).toBe(said);
    expect(lies).toBeGreaterThan(0);
  });
});
