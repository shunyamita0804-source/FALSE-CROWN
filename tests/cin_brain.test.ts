/**
 * 相談の始まり（2026-12-06 本人の案）：答えに取りかかった時は、候補の前にヒントから連想を話す。
 * 推理の弱い人は的外れ（ヒントに合わない・文字数が違う）、強い人は正解に近いこと（チームのヒントにいちばん合う物）を言う。
 */
import { describe, expect, it } from 'vitest';
import ja from '../src/locales/ja/ui.json';
import en from '../src/locales/en/ui.json';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { newSlot } from '../src/core/runner';
import { CIN_ENGINE as E, cinView, clueFits, type CinState } from '../src/matches/cin';
import { brainstorm, brainTier } from '../src/core/cin_brain';
import { tn } from '../src/npc/speech';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];
function viewAt(seed: number, lane: number) {
  const state = freshState(seed);
  const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
  const s = slot.state as CinState;
  E.live?.(s);
  for (let g = 0; g < 400 && s.phase !== 'answer'; g++) { const p = E.pending(s)[0]; if (!p) break; E.submit(s, p, E.defaultMove(s, p)); }
  const tm = s.teams.find((x) => x.members.includes('hero'))!;
  const npc = tm.members.find((m) => m !== 'hero')!;
  return { s, v: cinView(s, npc, lane) };
}

describe('相談の始まり：ヒントから連想を話す', () => {
  it('弱い人は的外れ、強い人はヒントにいちばん合う物。文は全部 ui.json にあり、差し込み漏れがない', () => {
    let offs = 0;
    let nears = 0;
    for (let seed = 1; seed <= 12; seed++) for (let lane = 0; lane < 3; lane++) {
      const { v } = viewAt(seed, lane);
      const n = [...v.mask].filter((c) => c !== ' ').length;
      const hints = v.hints.filter((x): x is string => !!x);
      const out = brainstorm({ n, hints, cands: v.cands0, stage: 1, topic: v.topic, fresh: 'lane' }, [
        { id: 'npc_07_tachibana', sharp: 0.2 }, { id: 'npc_03_kurose', sharp: 0.55 }, { id: 'npc_12_kuze', sharp: 0.85 },
      ], `t${seed}:${lane}`);
      expect(out.lines.length).toBeGreaterThanOrEqual(3);
      for (const l of out.lines) {
        expect((ja as Record<string, string>)[l.key], l.key).toBeTruthy();
        expect((en as Record<string, string>)[l.key], l.key).toBeTruthy();
        const text = tn(l.key, l.who, l.vars);
        expect(text, `${l.key} ${text}`).not.toMatch(/\{\w+\}/);
      }
      const off = out.lines.find((l) => l.kind === 'off');
      if (off) {
        offs++;
        expect(off.who).toBe('npc_07_tachibana');
        const c = v.cands0.find((x) => x.t === off.vars.x)!;
        expect(hints.every((h) => clueFits(c.t, c.tags, h)) && [...c.t].length === n).toBe(false);
      }
      const near = out.lines.find((l) => l.kind === 'near');
      if (near) {
        nears++;
        expect(near.who).toBe('npc_12_kuze');
        const best = [...v.cands0].sort((a, b) => b.fit[0] - a.fit[0])[0];
        expect(v.cands0.find((x) => x.t === near.vars.x)!.fit[0]).toBe(best.fit[0]);
        expect(out.near?.text).toBe(near.vars.x);
      }
    }
    expect(offs).toBeGreaterThan(10);
    expect(nears).toBeGreaterThan(20);
  });
  it('新しいヒントの時は「何が消えるか」から。推理の段の目安', () => {
    const { v } = viewAt(3, 0);
    const n = [...v.mask].filter((c) => c !== ' ').length;
    const all = cinView(viewAt(3, 0).s, 'hero', 0);
    void all;
    const out = brainstorm({ n, hints: [...v.hints.filter((x): x is string => !!x), '「ペ」から始まる'], cands: v.cands0, stage: 2, topic: v.topic, fresh: 'hint' }, [{ id: 'npc_02_kanzaki', sharp: 0.8 }, { id: 'npc_04_mido', sharp: 0.6 }], 'h');
    expect(out.lines[0].key).toBe('cin.br.newHint');
    expect(brainTier(0.2)).toBe('weak');
    expect(brainTier(0.55)).toBe('mid');
    expect(brainTier(0.83)).toBe('strong');
  });
});
