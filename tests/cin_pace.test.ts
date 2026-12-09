/**
 * 新クラウン・インサイト（2026-12-04 本人の実機「チャットが速い」「着席してすぐ候補をバンバン出す」）：
 * 会場の時間の相談では、NPC の手は stepNpcs で一度に出さず（engine.held）、会場の画面が 1 人ずつ間を空けて出す。
 * 締切（unhold）では残りを一度に出せる。会場でない試合（奈落の自動進行など）は今までどおり。
 * 5 問は同じ難しさ（易しい順に並べない）。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { newSlot, stepNpcs } from '../src/core/runner';
import { CIN_ENGINE as E, type CinState } from '../src/matches/cin';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];
function start(live: boolean) {
  const state = freshState(21);
  const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
  const s = slot.state as CinState;
  if (live) E.live?.(s);
  for (let g = 0; g < 400 && s.phase !== 'answer'; g++) {
    const p = E.pending(s)[0];
    if (!p) break;
    E.submit(s, p, E.defaultMove(s, p));
  }
  return { state, slot, s };
}

describe('インサイト：相談の速さ', () => {
  it('会場の時間では、NPC の相談の手は stepNpcs で出ない（画面が間を空けて出す）', () => {
    const { state, slot, s } = start(true);
    expect(s.phase).toBe('answer');
    expect(s.paced).toBe(true);
    const before = s.log.length;
    stepNpcs(state, slot);
    expect(s.log.length).toBe(before);
    expect(E.held?.(s, P.find((p) => p !== 'hero')!)).toBe(true);
    expect(E.held?.(s, 'hero')).toBe(false);
  });
  it('締切（unhold）の後は残りを一度に出せる', () => {
    const { state, slot, s } = start(true);
    E.unhold?.(s);
    stepNpcs(state, slot);
    expect(s.log.length).toBeGreaterThan(0);
  });
  it('会場でない試合は今までどおり一度に進む', () => {
    const { state, slot, s } = start(false);
    expect(s.paced).toBeFalsy();
    stepNpcs(state, slot);
    expect(s.log.length).toBeGreaterThan(0);
  });
  it('5 問は難しさの順に並べない（同じ難しさの中から選ぶ）', () => {
    const levels = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const state = freshState(seed);
      const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
      levels.add((slot.state as CinState).qs.join(','));
    }
    expect(levels.size).toBeGreaterThan(6);
  });
  it('解き終えたチームの人（主人公）が手番を出さなくても、解いているチームの巡は進む', () => {
    const { s } = start(false);
    const mine = s.teams.find((x) => x.members.includes('hero'))!;
    mine.status = 'out';
    const r0 = s.round;
    expect(r0).toBe(1);
    expect(E.pending(s)).toContain('hero');
    for (let g = 0; g < 40 && s.round === r0 && s.sub === 'talk'; g++) {
      const p = E.pending(s).find((x) => x !== 'hero' && s.team[x] !== mine.id);
      if (!p) break;
      E.submit(s, p, { t: 'pass' });
    }
    expect(s.round > r0 || s.sub === 'vote').toBe(true);
  });
  it('相談の始まりの雑談：どの口調でも差し込みが残らない', async () => {
    const { tn } = await import('../src/npc/speech');
    const { NPCS } = await import('../src/data/characters');
    expect(NPCS.length).toBeGreaterThan(5);
    for (const n of NPCS) for (const k of ['cin.warm.ask', 'cin.warm.self.0', 'cin.warm.self.1', 'cin.warm.self.2', 'cin.warm.praise', 'cin.warm.probe', 'cin.warm.next', 'cin.warm.stage']) {
      const line = tn(k, n.id, { name: 'ダニー', hint: '夏', n: 4 });
      expect(line, `${n.id} ${k}`).not.toMatch(/[{}]/);
    }
  });
  it('ゲート・テリトリーの卓の返事は話す人の口調（ココは「いいだろう」と言わない）', async () => {
    const { tn } = await import('../src/npc/speech');
    for (const k of ['cg.board.v.yes', 'cg.board.alt.loss', 'ct.board.v.yes', 'ct.board.v.no.hostile']) {
      expect(tn(k, 'npc_03_kurose', { gate: 'A', n: 1 })).not.toMatch(/いいだろう|当たれ|合わん/);
    }
    expect(tn('cg.board.v.yes', 'npc_04_mido')).toMatch(/いいだろう/);
    expect(tn('ct.board.v.no.distrust', 'npc_03_kurose')).not.toMatch(/[{}]/);
  });
});
