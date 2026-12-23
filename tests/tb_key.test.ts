import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { buildCtx } from '../src/core/runner';
import { ALL_IDS, POOL_IDS, type CharId } from '../src/data/characters';
import { TB, tbBeliefs, type TbState } from '../src/matches/tb';
import { TB_KEY_FACES, tbAfterNote, tbKeyFace, tbKeyLong, tbKeyNote, tbKeyWeights } from '../src/matches/tb_key';
import { freshState } from './helpers';

const NPCS = (POOL_IDS as CharId[]).filter((p) => p !== 'hero');
function start(seed: number, players: CharId[] = ALL_IDS.slice(0, 6)) {
  const s = TB.init(players, Rng.from(seed), {}) as TbState;
  for (let i = 0; i < 200 && s.phase !== 'cut'; i++) { const p = TB.pending(s)[0]; TB.submit(s, p, p && TB.defaultMove(s, p)); }
  return s;
}
const ctxOf = (g: ReturnType<typeof freshState>, p: CharId, seed = 1) => buildCtx(g, p, 'tb', Rng.from(seed));

describe('12-23 受け取った顔', () => {
  const g = freshState(1);
  for (const p of NPCS) g.actors[p] ??= structuredClone(g.actors[NPCS.find((q) => g.actors[q])!]);
  const share = (p: CharId, role: 'explorer' | 'saboteur') => {
    const w = tbKeyWeights(p, role, ctxOf(g, p), 0), sum = TB_KEY_FACES.reduce((a, f) => a + w[f], 0);
    return Object.fromEntries(TB_KEY_FACES.map((f) => [f, w[f] / sum]));
  };
  it('ランスはいつもにやっとし、ヘレナはめったに顔に出さない', () => {
    for (const role of ['explorer', 'saboteur'] as const) {
      expect(share('npc_18_lance', role).smirk).toBeGreaterThan(0.75);
      expect(share('npc_15_helena', role).blank).toBeGreaterThan(0.75);
    }
  });
  it('どの人も、顔だけでは役が決まらない（探索者もにやっとし、陣営の差は1割ほどまで）', () => {
    for (const p of NPCS) {
      const e = share(p, 'explorer'), s = share(p, 'saboteur');
      for (const f of TB_KEY_FACES) { expect(e[f]).toBeGreaterThan(0); expect(Math.abs(e[f] - s[f]), `${p} ${f}`).toBeLessThan(0.12); }
    }
  });
  it('主人公の顔は勝手に作らない', () => { expect(tbKeyFace('hero', 'saboteur', ctxOf(g, 'hero'), 1, Rng.from(3))).toBe('blank'); });
});

describe('12-23 周りの一言と長さ', () => {
  it('長く見せるのは、疑われている人・最後のラウンド・宝石があと1個の時だけ', () => {
    const s = start(5), to = s.players[1], v = TB.view(s, s.players[0]);
    expect(tbKeyLong(v, to)).toBe(false);
    expect(tbKeyLong({ ...v, declared: { [to]: 'saboteur' } }, to)).toBe(true);
    expect(tbKeyLong({ ...v, round: 3 }, to)).toBe(true);
    expect(tbKeyLong({ ...v, gems: 5 }, to)).toBe(true);
  });
  it('一言は受け取った本人と主人公からは出ない。探索者の疑いは公開の情報から（本当の役を書き換えても変わらない）', () => {
    const g = freshState(7), s = start(9), [opener, to] = s.players;
    s.declared = { [to]: 'saboteur' };
    const ask = (st: TbState, seed: number) => tbKeyNote({ opener, to, rng: Rng.from(seed), seat: st.players.filter((p) => p !== 'hero').map((id) => ({ id, view: TB.view(st, id), ctx: ctxOf(g, id) })) });
    let said = 0;
    for (let i = 0; i < 60; i++) { const n = ask(s, i); if (!n) continue; said++; expect(n.who).not.toBe(to); expect(n.who).not.toBe('hero'); }
    expect(said).toBeGreaterThan(30);
    const flipped = structuredClone(s); flipped.roles[to] = s.roles[to] === 'saboteur' ? 'explorer' : 'saboteur';
    for (let i = 0; i < 20; i++) expect(ask(flipped, i)).toEqual(ask(s, i));
  });
  it('試合の後の一言は、妨害者だった人へ、探索者だった NPC から', () => {
    const r = tbAfterNote([{ id: 'hero', suspicion: { b: 0.02 } as never }, { id: 'npc_18_lance', suspicion: { npc_15_helena: 0.05 } }, { id: 'npc_15_helena', suspicion: {} }], ['npc_15_helena']);
    expect(r).toEqual({ who: 'npc_18_lance', to: 'npc_15_helena', kind: 'fooled' });
  });
});

describe('12-22 本人：名乗った後の NPC の動き', () => {
  /** 妨害者2人が名乗った卓 */
  const named = (seed: number) => {
    const s = start(seed), sabs = s.players.filter((p) => s.roles[p] === 'saboteur');
    s.declared = { [sabs[0]]: 'saboteur', [sabs[1]]: 'saboteur' };
    return { s, sabs, exps: s.players.filter((p) => !sabs.includes(p)) };
  };
  /** 鍵の持ち主が札を開けるまで進めて、渡した先を返す */
  const opensTo = (g: ReturnType<typeof freshState>, s: TbState, seed: number): CharId => {
    const rng = Rng.from(seed), n = s.openings.length;
    for (let i = 0; i < 60 && s.openings.length === n; i++) { const p = TB.pending(s)[0]; TB.submit(s, p, TB.ai(TB.view(s, p), buildCtx(g, p, 'tb', rng))); }
    return s.openings.at(-1)!.owner;
  };
  it('2人とも妨害者だと名乗ったら、探索者は残りの4人の中で鍵を回す', () => {
    let bad = 0;
    for (let i = 0; i < 40; i++) { const g = freshState(20 + i), { s, sabs, exps } = named(20 + i); s.holder = exps[i % 4]; if (sabs.includes(opensTo(g, s, i))) bad++; }
    expect(bad).toBeLessThanOrEqual(1);
  });
  it('爆弾を持つ妨害者は、人の箱に当てに行かず、相方へ鍵を回して爆弾の番号を伝える', () => {
    let pass = 0, told = 0;
    for (let i = 0; i < 30; i++) {
      const g = freshState(70 + i), { s, sabs } = named(70 + i), [a, b] = sabs;
      for (const h of Object.values(s.hands)) for (const c of h!) if (c.kind === 'bomb') c.kind = 'empty';
      s.hands[a]![2].kind = 'bomb'; s.holder = a;
      if (opensTo(g, s, i) === b) pass++;
      if (s.lines.some((l) => l.who === a && l.type === 'call' && l.index === 2)) told++;
    }
    expect(pass).toBeGreaterThanOrEqual(28);
    expect(told).toBeGreaterThanOrEqual(28);
  });
  it('2人だけが名乗っているなら、どちらもほぼ妨害者と見る', () => {
    const g = freshState(3), { s, sabs, exps } = named(33), b = tbBeliefs(TB.view(s, exps[0]), ctxOf(g, exps[0]));
    for (const q of sabs) expect(b[q]!).toBeGreaterThan(0.7);
    for (const q of exps.slice(1)) expect(b[q]!).toBeLessThan(0.3);
  });
});
