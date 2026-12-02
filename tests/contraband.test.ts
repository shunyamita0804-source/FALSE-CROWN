/**
 * クラウン・コントラバンド（試作）の規則の確認。仕様 03_QA の単体・統合のうち、エンジンで確かめられる物。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { Rng } from '../src/core/rng';
import { newSlot, runToEnd } from '../src/core/runner';
import { _cb, CONTRABAND as E, NODES, PICKUPS, couriersOf, dist, sumPts, validPath, viewOf, type CbPlan, type CbState } from '../src/matches/contraband';
import { freshState } from './helpers';

const P11 = ALL_IDS.slice(0, 11) as CharId[];
const init = (seed = 1, opts?: Record<string, unknown>) => E.init(P11, Rng.from(seed), opts) as CbState;
const inv = (s: CbState) => s.players.filter((p) => s.role[p] === 'inv');
const mole = (s: CbState) => s.players.find((p) => s.role[p] === 'mole')!;
const cour = (s: CbState) => couriersOf(s);
/** 全員を準備完了・申告なしにして入力の段階へ */
function toInput(s: CbState) {
  for (const p of s.players) if (s.phase === 'brief' || s.phase === 'reveal') E.submit(s, p, { t: 'ready' });
  for (const p of s.players) E.submit(s, p, { t: 'declare', plan: null });
  expect(s.phase).toBe('input');
}
/** 指定以外は待機で入力 */
function play(s: CbState, plans: Partial<Record<CharId, CbPlan>>) {
  for (const p of s.players) if (!s.plan[p]) E.submit(s, p, { t: 'plan', plan: plans[p] ?? { path: [], act: 'wait' } });
}

describe('クラウン・コントラバンド：配役と view', () => {
  it('11 人：捜査員 8・内通者 1・運び屋 2、班は 3 人ずつ、運び屋は A と M から', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = init(seed);
      expect(inv(s).length).toBe(8);
      expect(cour(s).length).toBe(2);
      expect(s.players.filter((p) => s.role[p] === 'mole').length).toBe(1);
      for (const k of [0, 1, 2]) expect(s.players.filter((p) => s.squad[p] === k).length).toBe(3);
      expect(cour(s).map((c) => s.pos[c]).sort()).toEqual(['A', 'M']);
    }
  });
  it('主人公補正なし：主人公の役職は他の人と同じ割合（指定しない時）', () => {
    let c = 0;
    for (let seed = 1; seed <= 1100; seed++) if (init(seed).role[P11[0]] === 'courier') c++;
    expect(c / 1100).toBeGreaterThan(0.12);
    expect(c / 1100).toBeLessThan(0.25);
  });
  it('view：捜査員には運び屋の位置・内通者が見えない。運び屋には内通者と相方が見える', () => {
    const s = init(3);
    const i = inv(s)[0];
    const vi = viewOf(s, i);
    expect(vi.mole).toBeNull();
    expect(Object.keys(vi.courierPos)).toEqual([]);
    expect(JSON.stringify(vi)).not.toMatch(/:"(mole|courier)"/);
    const c = cour(s)[0];
    const vc = viewOf(s, c);
    expect(vc.mole).toBe(mole(s));
    expect(Object.keys(vc.courierPos).sort()).toEqual([...cour(s)].sort());
    const vm = viewOf(s, mole(s));
    expect(vm.mole).toBe(mole(s));
    expect(Object.keys(vm.courierPos)).toEqual([]);
  });
});

describe('移動と張込', () => {
  it('合法な経路：隣だけ、上限まで、折り返しなし、0 歩', () => {
    expect(validPath('A', [], 2)).toBe(true);
    expect(validPath('A', ['B', 'C'], 2)).toBe(true);
    expect(validPath('A', ['B', 'A'], 2)).toBe(false);
    expect(validPath('A', ['H'], 2)).toBe(false);
    expect(validPath('A', ['B', 'C', 'D'], 2)).toBe(false);
    expect(dist('A', 'R')).toBe(7);
  });
  it('2 歩の途中の地点では捕まらない。終点だけ', () => {
    const s = init(5);
    toInput(s);
    const c = cour(s).find((x) => s.pos[x] === 'A')!;
    const cop = inv(s)[0];
    s.pos[cop] = 'B';
    play(s, { [cop]: { path: [], act: 'stake' }, [c]: { path: ['B', 'C'], act: 'wait' } });
    expect(s.log[0].arrested).toEqual([]);
    expect(s.pos[c]).toBe('C');
  });
  it('張込：空振りでも回数を使う、同じ地点の連続は不可、単独 3 点・共同 各 1 点、荷物は押収で全員 +1', () => {
    const s = init(7);
    toInput(s);
    const [c] = cour(s);
    const [a, b] = inv(s);
    s.pos[a] = 'H'; s.pos[b] = 'H';
    s.pos[c] = 'I'; s.holding[c] = true; s.cargo[c].A = 'held';
    play(s, { [a]: { path: [], act: 'stake' }, [b]: { path: [], act: 'stake' }, [c]: { path: ['H'], act: 'wait' } });
    expect(s.log[0].arrested.map((x) => x.who)).toEqual([c]);
    expect(s.pts[a].arrest).toBe(1);
    expect(s.pts[b].arrest).toBe(1);
    expect(s.cargo[c].A).toBe('seized');
    for (const p of s.players) expect(s.pts[p].seizure).toBe(s.role[p] === 'courier' ? 0 : 1);
    expect(s.stakesUsed[a]).toBe(1);
    // 次のラウンド：同じ地点の連続張込は不可、捕まった運び屋は休み
    toInput(s);
    expect(E.validate(s, a, { t: 'plan', plan: { path: [], act: 'stake' } })).toBe(false);
    expect(E.validate(s, c, { t: 'plan', plan: { path: ['B'], act: 'wait' } })).toBe(false);
    expect(E.validate(s, c, { t: 'plan', plan: { path: [], act: 'wait', respawn: 'M' } })).toBe(true);
    play(s, { [c]: { path: [], act: 'wait', respawn: 'M' } });
    expect(s.pos[c]).toBe('M');
    expect(s.recovering[c]).toBe(false);
  });
  it('出口の張込枠：同じラウンドに何人いても 1 ラウンド分、3 ラウンドで 0', () => {
    const s = init(9);
    const cops = inv(s).slice(0, 2);
    for (let r = 0; r < 3; r++) {
      toInput(s);
      for (const p of cops) { s.pos[p] = r % 2 ? 'L' : 'F'; s.lastStake[p] = undefined; }
      play(s, Object.fromEntries(cops.map((p) => [p, { path: r % 2 ? ['F'] : [], act: 'stake' }])));
    }
    expect(s.exitUsed.F).toBe(3);
    toInput(s);
    const p = inv(s)[3];
    s.pos[p] = 'F';
    expect(E.validate(s, p, { t: 'plan', plan: { path: [], act: 'stake' } })).toBe(false);
  });
  it('張込は 1 人 3 回まで', () => {
    const s = init(11);
    const p = inv(s)[0];
    const spots = ['H', 'I', 'H', 'I'];
    for (let r = 0; r < 4; r++) {
      toInput(s);
      s.pos[p] = spots[r];
      const ok = E.validate(s, p, { t: 'plan', plan: { path: [], act: 'stake' } });
      expect(ok).toBe(r < 3);
      play(s, { [p]: { path: [], act: ok ? 'stake' : 'wait' } });
    }
  });
});

describe('運び屋', () => {
  it('受取 1・搬出 5・潜伏 1（受取・出口では付かない、同じ地点は 1 回）、荷物の保存則', () => {
    const s = init(13);
    const c = cour(s).find((x) => s.pos[x] === 'A')!;
    toInput(s);
    play(s, { [c]: { path: [], act: 'wait' } });
    expect(s.pts[c].pickup).toBe(1);
    expect(s.holding[c]).toBe(true);
    toInput(s);
    play(s, { [c]: { path: ['B', 'C'], act: 'wait' } });
    expect(s.pts[c].stealth).toBe(1);
    toInput(s);
    play(s, { [c]: { path: ['D', 'E'], act: 'wait' } });
    toInput(s);
    play(s, { [c]: { path: ['F'], act: 'wait' } });
    expect(s.pts[c].delivery).toBe(5);
    expect(s.cargo[c].A).toBe('out');
    for (const x of cour(s)) expect(PICKUPS.filter((n) => ['left', 'held', 'out', 'seized'].includes(s.cargo[x][n])).length).toBe(3);
  });
  it('足跡：今のラウンドは対象外、直近 2 ラウンド、同じ運び屋×同じラウンドは 1 回、点は 3 回まで', () => {
    const s = init(17);
    const c = cour(s).find((x) => s.pos[x] === 'A')!;
    const cop = inv(s)[0];
    toInput(s);
    s.pos[cop] = 'H';
    play(s, { [c]: { path: ['B'], act: 'wait' }, [cop]: { path: [], act: 'trace' } });
    expect(s.priv.find((x) => x.who === cop && x.round === 1)!.trace).toBe('nothing');
    toInput(s);
    play(s, { [c]: { path: ['C'], act: 'wait' }, [cop]: { path: [], act: 'trace' } });
    const got = s.priv.find((x) => x.who === cop && x.round === 2)!.trace;
    expect(got).toMatchObject({ courier: c, fpRound: 1, node: 'B' });
    expect(s.pts[cop].trace).toBe(2);
    toInput(s);
    play(s, { [c]: { path: ['D'], act: 'wait' }, [cop]: { path: [], act: 'trace' } });
    // R1 は取得済み・R2 の足跡 C は H から 2 歩なので届かない
    expect(s.priv.find((x) => x.who === cop && x.round === 3)!.trace).toBe('none');
  });
});

describe('内通者と投票', () => {
  it('秘密点：送った時点で本当の予定で、受け取った運び屋が運び出した時だけ +2', () => {
    const s = init(19);
    const m = mole(s);
    const mate = s.players.find((p) => p !== m && s.squad[p] === s.squad[m])!;
    const c = cour(s)[0];
    for (const p of s.players) E.submit(s, p, { t: 'ready' });
    for (const p of s.players) E.submit(s, p, { t: 'declare', plan: p === mate ? { path: [], act: 'stake' } : null });
    s.holding[c] = true; s.cargo[c].A = 'held'; s.pos[c] = 'E';
    expect(E.pending(s)[0]).toBe(m);
    expect(E.pending(s)).not.toContain(c);
    E.submit(s, m, { t: 'intel', to: c, about: mate, node: s.pos[mate], act: 'stake' });
    expect(s.intel[0].truth).toBe(true);
    play(s, { [c]: { path: ['F'], act: 'wait' } });
    expect(s.pts[m].secret).toBe(2);
  });
  it('投票：単独最多かつ 3 票以上で発覚・秘密点 0、正解票 +1、同票は発覚なし', () => {
    const s = init(23);
    const m = mole(s);
    s.pts[m].secret = 4;
    s.phase = 'vote';
    const voters = inv(s);
    voters.forEach((p, i) => E.submit(s, p, { t: 'vote', target: i < 3 ? m : null }));
    expect(s.phase).toBe('done');
    expect(s.exposed).toBe(true);
    expect(s.pts[m].secret).toBe(0);
    expect(voters.filter((p) => s.pts[p].vote === 1).length).toBe(3);
    const t2 = init(29);
    const m2 = mole(t2);
    t2.phase = 'vote';
    const v2 = inv(t2);
    v2.forEach((p, i) => E.submit(t2, p, { t: 'vote', target: i < 3 ? m2 : i < 6 ? v2[7] : null }));
    expect(t2.exposed).toBe(false);
  });
});

describe('通しで遊ぶ（CPU だけ）', () => {
  it('同じシードで同じ結果、10 ラウンドで終わる、得点の合計が内訳と一致', () => {
    const run = (seed: number) => {
      const st = freshState(seed);
      const slot = newSlot(st, 'crown_contraband', P11, 'free');
      runToEnd(st, slot);
      return slot.state as CbState;
    };
    for (const seed of [1, 2, 3, 4, 5]) {
      const a = run(seed), b = run(seed);
      expect(a.phase).toBe('done');
      expect(a.log.length).toBe(10);
      expect(JSON.stringify(a.pts)).toBe(JSON.stringify(b.pts));
      const sc = E.scores(a);
      for (const p of a.players) expect(sc[p]).toBe(sumPts(a.pts[p]));
      for (const c of couriersOf(a)) expect(Object.values(a.cargo[c]).length).toBe(3);
      expect(NODES.length).toBe(18);
    }
  });
  it('秘密だけ変えても、同じ観測の CPU は同じ手を選ぶ（view に秘密が入っていない）', () => {
    const s = init(31);
    toInput(s);
    const p = inv(s).find((x) => s.role[x] === 'inv')!;
    const ctx = () => ({ ...freshCtx(p), rng: Rng.from(5) });
    const a = E.ai(E.view(s, p), ctx() as never);
    const s2 = structuredClone(s);
    for (const c of couriersOf(s2)) s2.pos[c] = s2.pos[c] === 'A' ? 'M' : 'A';
    const b = E.ai(E.view(s2, p), ctx() as never);
    expect(b).toEqual(a);
  });
});

function freshCtx(self: CharId) {
  return { self, stats: { logic: 5, strategy: 5, memory: 5, negotiation: 5, acting: 5, observation: 5, luck: 5 }, personality: { greed: 50, loyalty: 50, ambition: 50, morality: 50, risk: 50, explore: 50, dominance: 50, independence: 50, initiative: 50 }, noise: 0.5, depth: 2, memoryLoss: 0, relation: () => ({}), allies: [], nonAggression: [], myPlans: [], theirPlans: [], name: (x: CharId) => x, pieces: 0, spend: () => false };
}
void _cb;
