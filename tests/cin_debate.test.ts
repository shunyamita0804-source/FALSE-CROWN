/**
 * インサイトの「チームの議論」（core/cin_debate.ts。2026-12-04 本人「指摘のみで終わらずチームが議論し始める。ただ打開策もしっかりある」）。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { newSlot } from '../src/core/runner';
import { CIN_ENGINE as E, type CinState } from '../src/matches/cin';
import { planDebate, resolveOut, sparks, npcOut, type DebateCtx } from '../src/core/cin_debate';
import type { GrillOutcome } from '../src/core/cin_grill';
import { t } from '../src/i18n/i18n';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];
function start() {
  const state = freshState(21);
  const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
  const s = slot.state as CinState;
  E.live?.(s);
  for (let g = 0; g < 400 && s.phase !== 'answer'; g++) {
    const p = E.pending(s)[0];
    if (!p) break;
    E.submit(s, p, E.defaultMove(s, p));
  }
  const mine = s.teams.find((x) => x.members.includes('hero'))!;
  return { state, s, members: mine.members as CharId[] };
}
const doubt = { reply: 'deflect', react: 'doubt', guilt: { guilty: true, what: 'device' } } as unknown as GrillOutcome;
const calm = { reply: 'explain', react: 'accept', guilt: { guilty: false, what: 'none' } } as unknown as GrillOutcome;
const ctx = (x: Partial<DebateCtx> = {}): DebateCtx => ({ deviceSeen: 1, broke: false, left: 300_000, behind: false, kind: 'device', ...x });

describe('インサイト：チームの議論', () => {
  it('納得された説明では始まらない。疑われた・何度も見られた・約束を破った時に始まる', () => {
    expect(sparks(calm, ctx())).toBe(false);
    expect(sparks(doubt, ctx())).toBe(true);
    expect(sparks(calm, ctx({ deviceSeen: 2 }))).toBe(true);
    expect(sparks(calm, ctx({ broke: true }))).toBe(true);
  });

  it('聞いた人がまず言い、ほかの仲間も立場を取る。打開策はいつも 3 つ以上', () => {
    const { state, s, members } = start();
    const [asker, target] = members.filter((m) => m !== 'hero');
    const d = planDebate(state, s, members, asker, target, doubt, ctx(), 'q0');
    expect(d.lines[0].who).toBe(asker);
    expect(d.outs).toContain('justify');
    expect(d.outs).toContain('sorry');
    expect(d.outs.length).toBeGreaterThanOrEqual(3);
    expect(d.heat).toBeGreaterThan(0);
    for (const l of d.lines) expect(t(l.key, { name: 'X', n: 1 })).not.toBe(l.key);
  });

  it('約束を破った後は荒れやすい', () => {
    const { state, s, members } = start();
    const [asker, target] = members.filter((m) => m !== 'hero');
    const a = planDebate(state, s, members, asker, target, doubt, ctx(), 'q0');
    const b = planDebate(state, s, members, asker, target, doubt, ctx({ broke: true, deviceSeen: 2 }), 'q0');
    expect(b.heat).toBeGreaterThan(a.heat);
  });

  it('打開策を選ぶと、熱が下がり結果の台詞が出る。取り決めに乗れば取り決めが残る', () => {
    const { state, s, members } = start();
    const [asker, target] = members.filter((m) => m !== 'hero');
    const d = planDebate(state, s, members, asker, target, doubt, ctx(), 'q0');
    const r = resolveOut(state, s, members, { ...d, outs: [...d.outs, 'rule'] }, 'rule', 'q0', 'cover');
    expect(r.rule).toBe(true);
    expect(r.heat).toBeLessThan(d.heat);
    expect(r.lines.length).toBeGreaterThan(0);
    expect(d.outs).toContain(npcOut(d, target, 'q0'));
  });

  it('しりとりを白状すると、笑われるか怒られるが、相談中はやめる取り決めになる', () => {
    const { state, s, members } = start();
    const [asker] = members.filter((m) => m !== 'hero');
    const d = planDebate(state, s, members, asker, 'hero', doubt, ctx(), 'q1');
    const r = resolveOut(state, s, members, { ...d, outs: [...d.outs, 'silly'] }, 'silly', 'q1');
    expect(r.rule).toBe(true);
    expect(r.lines[0].key).toBe('cin.deb.out.silly');
    expect(r.lines.some((l) => /sillyLaugh|sillyAngry/.test(l.key))).toBe(true);
    expect(t('cin.deb.opt.silly')).not.toBe('cin.deb.opt.silly');
  });
});
