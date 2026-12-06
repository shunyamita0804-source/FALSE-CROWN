/**
 * 確信 3（これで勝負する）の案（2026-12-06 本人）：信用が足りなくても、筋のいい答えなら推理の得意な NPC はしっかり賛成する。
 * 推理の苦手な人には効かない（今まで通り信用・支持の数で）。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, NPC_BY_ID, type CharId, type NpcId } from '../src/data/characters';
import { buildCtx, newSlot } from '../src/core/runner';
import { Rng } from '../src/core/rng';
import { matchSkill } from '../src/data/abilities';
import { CIN_ENGINE as E, cinQuestion, type CinMove, type CinState } from '../src/matches/cin';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];
function rate(conf: number, smart: boolean): number {
  let yes = 0, n = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const state = freshState(100 + seed);
    const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
    const s = slot.state as CinState;
    E.live?.(s);
    for (let g = 0; g < 400 && s.phase !== 'answer'; g++) { const p = E.pending(s)[0]; if (!p) break; E.submit(s, p, E.defaultMove(s, p)); }
    const tm = s.teams.find((x) => x.members.includes('hero'))!;
    const npcs = tm.members.filter((m) => m !== 'hero') as NpcId[];
    const pick = [...npcs].sort((a, b) => matchSkill('cin', NPC_BY_ID[b].stats) - matchSkill('cin', NPC_BY_ID[a].stats))[smart ? 0 : npcs.length - 1];
    const sk = matchSkill('cin', NPC_BY_ID[pick].stats);
    if (smart ? sk < 0.6 : sk >= 0.5) continue;
    s.credit.hero = 20;
    s.acts = {};
    const answer = cinQuestion(s.lang, s.qs[s.qi * 3]).answer;
    E.submit(s, 'hero', { t: 'propose', text: answer, conf, lane: 0 });
    const cid = tm.cands.find((c) => c.by === 'hero')!.id;
    for (let r = 0; r < 4; r++) {
      const mv = E.ai(E.view(s, pick), buildCtx(state, pick, 'cin', Rng.from(`b3:${seed}:${r}`))) as CinMove;
      n++;
      if (mv.t === 'support' && mv.cid === cid && mv.conf >= 2) yes++;
    }
  }
  return n ? yes / n : NaN;
}
describe('確信 3 の案と推理の得意な NPC', () => {
  it('信用 20 でも、正しい答えを確信 3 で出すと、推理の得意な人ははっきり賛成しやすい', () => {
    const r3 = rate(3, true);
    const r2 = rate(2, true);
    expect(r3).toBeGreaterThan(0.6);
    expect(r3).toBeGreaterThan(r2);
  });
});
