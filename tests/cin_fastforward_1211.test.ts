/**
 * インサイト：主人公のチームがお題を答え終えた後、ほかのチームの相談を早送りする（2026-12-11 本人「答えきったら 10 秒カウントで次へ」）。
 * 早送りは自動対戦と同じ進め方。お題の終わりまで進み、会場の時間（live）に戻る。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { buildCtx, newSlot } from '../src/core/runner';
import { rngOf } from '../src/core/state';
import { CIN_ENGINE as E, cinFastForward, type CinState } from '../src/matches/cin';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];
function start(seed: number) {
  const state = freshState(seed);
  const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
  const s = slot.state as CinState;
  E.live?.(s);
  for (let g = 0; g < 400 && s.phase !== 'answer'; g++) {
    const p = E.pending(s)[0];
    if (!p) break;
    E.submit(s, p, E.defaultMove(s, p));
  }
  const act = (p: CharId) => {
    let mv = p === 'hero' ? E.defaultMove(s, p) : E.ai(E.view(s, p), buildCtx(state, p, 'cin', rngOf(state)));
    if (!E.validate(s, p, mv)) mv = E.defaultMove(s, p);
    E.submit(s, p, mv);
  };
  return { s, act, mine: s.teams.find((x) => x.members.includes('hero'))! };
}

describe('インサイト：答え終えた後の早送り', () => {
  it('主人公のチームが終わっていれば、残りのチームの相談をお題の終わりまで進めて live に戻す', () => {
    for (const seed of [11, 12, 13, 14, 15]) {
      const { s, act, mine } = start(seed);
      expect(s.phase).toBe('answer');
      // 主人公のチームは 1 つ目のヒントで全部外れて終わった（点の分け方なし）
      for (const l of mine.lanes) { l.status = 'out'; l.stage = 1; }
      mine.status = 'out';
      mine.gained[s.qi] = 0;
      (s.asks ??= []).push({ q: s.qi, stage: s.stage, from: P[1], to: P[2], out: true });
      const qi = s.qi;
      expect(cinFastForward(s, 0.4, act)).toBe(true);
      expect(['reveal', 'break', 'done']).toContain(s.phase);
      expect(s.live).toBe(true);
      expect(s.asks!.every((x) => !x.out)).toBe(true);
      // ほかの 2 チームも 3 つの答えを出し終えている
      const res = (s.results ?? []).filter((r) => r.q === qi && !r.retry);
      for (const tm of s.teams.filter((x) => x !== mine)) expect(res.filter((r) => r.team === tm.id).length).toBe(3);
    }
  });
  it('会場の時間でない時・相談中でない時は何もしない', () => {
    const { s, act } = start(21);
    s.live = false;
    expect(cinFastForward(s, 0, act)).toBe(false);
    s.live = true;
    s.phase = 'break';
    expect(cinFastForward(s, 0, act)).toBe(false);
    expect(s.phase).toBe('break');
  });
});
