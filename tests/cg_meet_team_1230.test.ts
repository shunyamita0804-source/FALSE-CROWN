/**
 * ゲートの会議に 2 人を誘っても話がまとまる（2026-12-30 本人の指摘）：
 * - 組むと答えた人は、「主人公とは組むな」と頼まれていたことを理由に、会議で全部の案を断らない（断るなら、誘われた時）
 * - 同じ案には同じ答え。全員が乗れる案があるなら、相方はそれを見つける
 * - 自分にいちばん得な門の案なら、人に従わない人でも乗る
 * - 会議で別々に動くと決めた人は、仲間から外れる
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { buildCtx } from '../src/core/runner';
import type { CharId } from '../src/data/characters';
import { CG, GATES, boardVerdict, matesOf, refusesTeam, type CgState, type Gate } from '../src/matches/cg';
import { planFor, tableOf, type Terms } from '../src/matches/cgmeet';
import { NPCS, npcAt, playGate, type GateLab } from './talk_lab';

const shunHero = (s: CgState, from: CharId, to: CharId) => s.offers.push({ id: 9900, round: s.round, from, kind: 'shun', to: [to], about: 'hero', replies: { [to]: 'yes' }, tone: { [to]: 'shun_yes' }, delivered: true } as CgState['offers'][number]);
const every = (team: CharId[]): Terms[] => team.reduce<Terms[]>((a, m) => a.flatMap((t) => GATES.map((g) => ({ ...t, [m]: g }))), [{}]);
const say = (lab: GateLab, m: CharId, t: Record<string, Gate>, seed = 'x') => boardVerdict(CG.view(lab.s, m), buildCtx(lab.state, m, 'cg', Rng.from(seed)), 'hero', t);

describe('2 人を誘った会議', () => {
  it('組んだ人は「組むな」の約束を理由に会議で降りない。組む前なら、その約束で断る', () => {
    let refused = 0;
    for (let seed = 1; seed <= 8; seed++) playGate(seed, 0, (lab) => {
      const a = npcAt(seed, 0), b = npcAt(seed, 1), c = npcAt(seed, 2);
      shunHero(lab.s, c, b);
      for (let k = 0; k < 10; k++) if (refusesTeam(CG.view(lab.s, b), buildCtx(lab.state, b, 'cg', Rng.from(`r${k}`)), 'hero')) refused++;
      expect(refusesTeam(CG.view(lab.s, a), buildCtx(lab.state, a, 'cg', Rng.from('r')), 'hero')).toBe(false);
      lab.s.heroTeam = { [lab.s.round]: [a, b] };
      expect(CG.view(lab.s, b).mates).toEqual(['hero', a]);
      expect(CG.view(lab.s, c).mates).toEqual([]);
      for (const t of every(['hero', a, b])) expect(say(lab, b, t).reason).not.toBe('shun');
    });
    expect(refused).toBeGreaterThan(0);
  });

  it('同じ案には、乱数の種が違っても同じ答え', () => {
    for (let seed = 1; seed <= 6; seed++) playGate(seed, 0, (lab) => {
      const a = npcAt(seed, 0), b = npcAt(seed, 1);
      lab.s.heroTeam = { [lab.s.round]: [a, b] };
      lab.say(b, { kind: 'propose', to: [npcAt(seed, 3)], terms: { [b]: 'blue', [npcAt(seed, 3)]: 'white' } });
      for (const t of every(['hero', a, b])) expect(say(lab, b, t, 'p')).toEqual(say(lab, b, t, 'q'));
    });
  });

  it('全員が乗れる案があれば相方が見つける。無い時は、1 人外せば必ず決められる', () => {
    let fit = 0, n = 0;
    for (let seed = 1; seed <= 20; seed++) for (const round of [0, 2]) playGate(seed, round, (lab) => {
      const [a, b] = Rng.from(`t${seed}:${round}`).shuffle([...NPCS]).slice(0, 2) as CharId[];
      lab.s.heroTeam = { [lab.s.round]: [a, b] };
      const team: CharId[] = ['hero', a, b];
      const v = CG.view(lab.s, 'hero');
      const ok = (t: Terms) => say(lab, a, t).verdict === 'yes' && say(lab, b, t).verdict === 'yes';
      const pl = planFor(buildCtx(lab.state, a, 'cg', Rng.from('x')), a, team, v.conf[v.round], tableOf([], v.players.filter((p) => !team.includes(p))), v.totals, undefined, ok)!;
      n++;
      expect(pl.agreed).toBe(every(team).some(ok));
      if (pl.agreed) { fit++; expect(ok(pl.terms)).toBe(true); }
      // 外した後は、相方が自分で出した案に主人公が乗れば決まる
      lab.s.heroSplit = { [lab.s.round]: [b] };
      expect(matesOf(lab.s)).toEqual([a]);
      expect(CG.view(lab.s, b).mates).toEqual([]);
      expect(CG.validate(lab.s, 'hero', { t: 'offer', kind: 'propose', to: [a], terms: { hero: 'white', [a]: 'blue' }, board: true })).toBe(true);
    });
    expect(n).toBeGreaterThan(20);
    // 人に従わない人（レオン・リチャード・マイク）が入っても、ほぼ必ず全員が乗れる案がある（直す前は 40 回中 21 回だけ）
    expect(fit / n).toBeGreaterThan(0.9);
  }, 60_000);
});
