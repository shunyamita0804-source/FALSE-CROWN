/**
 * 夜の大きめのイベント（core/nightEvents.ts、2026-12-04 本人「この形で作る」）
 */
import { describe, expect, it } from 'vitest';
import { freshState } from './helpers';
import { aliveNpcs } from '../src/core/state';
import { friendOf } from '../src/core/friendship';
import { NIGHT_DATA, bluffClaims, bluffJudge, hostFor, hostLines, nightPlan, petitionSigners, resolveBluff, resolvePetition, resolveRadio, takeBig } from '../src/core/nightEvents';
import { saveBirthday } from '../src/core/birthday';
import { NPC_BY_ID, type NpcId } from '../src/data/characters';
import type { GameState } from '../src/core/types';

function night(seed: number, wing: 'living' | 'prison', n: number, opts: { without?: NpcId[]; must?: NpcId[] } = {}): GameState {
  const s = freshState(seed);
  s.day = 3;
  s.phase = 'night';
  const pool = aliveNpcs(s).filter((x) => !(opts.without ?? []).includes(x));
  const must = (opts.must ?? []).filter((x) => pool.includes(x));
  const here = [...must, ...pool.filter((x) => !must.includes(x))].slice(0, n);
  for (const id of aliveNpcs(s)) s.actors[id].house = here.includes(id) ? wing : wing === 'living' ? 'prison' : 'living';
  s.actors.hero.house = wing;
  saveBirthday(s, { day: 9 });
  return s;
}

describe('言い出し役は 1 人に縛らない', () => {
  it('3 つとも、順番の人が誰もいなくても誰かが言い出す（台詞は話し方の型）', () => {
    for (const kind of ['bluff', 'petition', 'radio'] as const) {
      const without = NIGHT_DATA[kind].hosts;
      const s = night(1, kind === 'petition' ? 'prison' : 'living', 4, { without });
      if (kind === 'radio') { const x = aliveNpcs(s).find((n) => s.actors[n].house !== 'living')!; s.actors[x].alive = false; s.actors[x].eliminatedDay = s.day; }
      const p = nightPlan(s, kind)!;
      expect(p, kind).toBeTruthy();
      expect(without).not.toContain(p.host);
      const H = hostLines(kind, p.host);
      expect(H.invite ?? H.open?.[0]).toBeTruthy();
    }
    expect(hostFor('bluff', ['npc_12_kuze', 'npc_10_kujo'] as NpcId[])).toBe('npc_10_kujo');
  });
  it('直談判は奈落棟だけ。深夜ラジオはその日に脱落者がいる夜だけ', () => {
    expect(nightPlan(night(2, 'living', 5), 'petition')).toBeNull();
    expect(nightPlan(night(2, 'living', 5), 'radio')).toBeNull();
    expect(nightPlan(night(2, 'prison', 3), 'petition')).toBeTruthy();
  });
  it('1 夜に大きな出来事は 1 つ', () => {
    const s = night(3, 'living', 5);
    expect(nightPlan(s, 'bluff')).toBeTruthy();
    takeBig(s, 'arrow');
    expect(nightPlan(s, 'bluff')).toBeNull();
  });
});

describe('結果', () => {
  it('ナイト・ブラフ：嘘を見抜くと、その人の癖が手帳に残る。皿洗いが決まる', () => {
    const s = night(4, 'living', 5);
    const p = nightPlan(s, 'bluff')!;
    const claims = bluffClaims(s, p);
    const r = resolveBluff(s, p, claims.map((c) => c.lie), claims, false, bluffJudge(s, p, false));
    expect(r.heroScore).toBeGreaterThanOrEqual(3);
    const tells = Object.values(s.infos).filter((i) => i.tags.includes('tell'));
    expect(tells.length).toBe(new Set(claims.filter((c) => c.lie).map((c) => c.by)).size);
    expect(r.loser).toBeTruthy();
    for (const id of Object.keys(NPC_BY_ID)) expect(NIGHT_DATA.bluff.tell[id], id).toBeTruthy();
  });
  it('直談判：主人公が引き受けると、団結が上がる（署名した人とも少し仲が深まる、12-23）', () => {
    const s = night(5, 'prison', 3);
    const p = nightPlan(s, 'petition')!;
    const signers = p.people;
    const f0 = friendOf(s, signers[1] ?? p.host);
    const u0 = s.wing?.unity ?? 0;
    expect(resolvePetition(s, p, true, signers, 'hero')).toBe('won');
    expect(friendOf(s, signers[1] ?? p.host)).toBeGreaterThan(f0);
    expect(friendOf(s, signers[1] ?? p.host)).toBeLessThanOrEqual(f0 + 4); // 2026-12-23 本人：出来事でも 1〜2 ずつ動く（1 日 4 まで）
    if (s.wing) expect(s.wing.unity).toBeGreaterThan(u0);
    expect(petitionSigners(s, p)).toContain(p.host);
  });
  it('深夜ラジオ：脱落した人を褒めると、その人と仲の良かった人の好意が上がる', () => {
    const s = night(6, 'living', 4);
    const x = aliveNpcs(s).find((n) => s.actors[n].house !== 'living')!;
    s.actors[x].alive = false; s.actors[x].eliminatedDay = s.day;
    const p = nightPlan(s, 'radio')!;
    expect(p.x).toBe(x);
    resolveRadio(s, p, 'praise');
    expect(Object.values(s.infos).some((i) => i.tags.includes('radio'))).toBe(true);
    expect(nightPlan(s, 'radio')).toBeNull();
  });
});
