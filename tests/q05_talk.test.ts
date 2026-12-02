/**
 * Q05 ナンバー・リレー（監獄版）の準備の会話（全競技共通の札 2 枚：頼む「先に見たカードを教えて」、組む「組の全員で正解を狙おう」）。
 * 出せる札の決まり、頼んで乗ればその場で教わること、約束の答え合わせ、約束の効き目。
 */
import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { ALL_IDS, type CharId } from '../src/data/characters';
import type { M05State, M05View } from '../src/matches/m05';
import { Q05 } from '../src/matches/q';
import { simulate } from './helpers';

const NPCS = ALL_IDS.filter((x) => x !== 'hero');
const v = (s: M05State, p: CharId) => Q05.view(s, p) as M05View;
/** 出題担当が教えずに選び、準備の段階にする */
function toPrep(s: M05State, tell = false): void {
  for (const p of Q05.pending(s)) Q05.submit(s, p, { t: 'set', pick: 0, tell });
  expect(s.phase).toBe('prep');
}

describe('Q05 ナンバー・リレー（監獄版）の準備の会話（共通の札）', () => {
  it('頼めるのは同じ組の出題担当にだけ。乗ると、その場で組の全員に教わる', () => {
    const s = Q05.init(['hero', NPCS[0], NPCS[1], NPCS[2]] as CharId[], Rng.from(1), {}) as M05State;
    toPrep(s);
    const me = 'hero';
    const setter = v(s, me).setter!;
    const other = s.players.find((p) => !v(s, me).teams[v(s, me).team].includes(p))!;
    if (setter === me) {
      const mate = v(s, me).teams[v(s, me).team].find((p) => p !== me)!;
      expect(Q05.validate(s, mate, { t: 'ask', to: me })).toBe(true);
      expect(Q05.validate(s, me, { t: 'ask', to: mate })).toBe(false);
      return;
    }
    expect(Q05.validate(s, me, { t: 'ask', to: other })).toBe(false);
    expect(v(s, me).told).toBe(false);
    Q05.submit(s, me, { t: 'ask', to: setter });
    expect(Q05.validate(s, me, { t: 'ask', to: setter })).toBe(false);
    expect(Q05.pending(s)).toEqual([setter]);
    Q05.submit(s, setter, { t: 'reply', id: 1, yes: true });
    expect(v(s, me).told).toBe(true);
    expect(v(s, me).cards).not.toBeNull();
    // 2 人の時は組が 1 人ずつなので、札は無い
    const two = Q05.init(['hero', NPCS[3]] as CharId[], Rng.from(2), {}) as M05State;
    toPrep(two);
    expect(Q05.validate(two, 'hero', { t: 'pact', to: NPCS[3] })).toBe(false);
  });

  it('「組の全員で正解を狙おう」：約束の後、初めて担当になった時に教えなければ破った', () => {
    const s = Q05.init(['hero', NPCS[4], NPCS[5], NPCS[6]] as CharId[], Rng.from(3), {}) as M05State;
    toPrep(s);
    const team = v(s, 'hero').teams[v(s, 'hero').team];
    const [a, b] = team;
    Q05.submit(s, a, { t: 'pact', to: b, will: false });
    Q05.submit(s, b, { t: 'reply', id: 1, yes: true, will: true });
    for (const p of s.players) Q05.submit(s, p, { t: 'ready' });
    expect(s.phase).toBe('solve');
    for (const p of s.players) Q05.submit(s, p, { t: 'answer', toks: [], ms: 90000 });
    expect(s.round).toBe(1);
    s.tj = [];
    const setterNow = v(s, a).setter!;
    for (const p of Q05.pending(s)) Q05.submit(s, p, { t: 'set', pick: 0, tell: p !== setterNow });
    const pact = s.words!.find((x) => x.kind === 'pact')!;
    expect(pact.kept![setterNow]).toBe(false);
    expect(s.tj).toEqual([{ kind: 'broke', a: setterNow, b: setterNow === a ? b : a }]);
  });

  it('NPC だけの対戦でも話が交わされ、約束した組の担当は先に教えることが多い', () => {
    const N = Number(process.env.LAB_N ?? 40);
    let words = 0; let asks = 0; let askYes = 0; let kept = 0; let judged = 0;
    for (let seed = 1; seed <= N; seed++) {
      const players = Rng.from(seed).shuffle(NPCS.slice(seed % 6, (seed % 6) + 4)) as CharId[];
      const r = simulate('q05', seed, players);
      const st = r.slot.state as M05State;
      expect(st.phase).toBe('done');
      for (const x of st.words ?? []) {
        words++;
        if (x.kind === 'ask') { asks++; if (x.reply === 'yes') askYes++; }
        for (const k of Object.values(x.kept ?? {})) { judged++; if (k) kept++; }
      }
    }
    const line = `q05 talk: words/game ${(words / N).toFixed(2)} asks ${asks} accepted ${(askYes / Math.max(1, asks)).toFixed(2)} pact judged ${judged} kept ${(kept / Math.max(1, judged)).toFixed(2)}`;
    if (process.env.LAB_OUT) appendFileSync(process.env.LAB_OUT, line + '\n');
    expect(words / N).toBeGreaterThan(1);
    expect(askYes).toBeGreaterThan(0);
    expect(judged).toBeGreaterThan(0);
    expect(kept / judged).toBeGreaterThan(0.6);
  });
});
