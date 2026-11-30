/**
 * クラウン・ハイスト（DAY2 メインマッチ候補の試作）。依頼書 03 の「重要な処理ケース」と「壊れた戦法の確認」。
 * 戦法ごとの数字は docs/heist_proto.md に記録する（このテストが tests/out/hs_strategies.json に書く）。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { buildCtx } from '../src/core/runner';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { ADJ, breakdown, deliveredCount, dist, exitDist, HS, HS_CONF, isExit, LOOT_TOTAL, validAct, type HsAct, type HsState, type HsView, type Zone } from '../src/matches/hs';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 11) as CharId[];
const init = (seed = 1, opts: Record<string, unknown> = {}) => HS.init(P, Rng.from(seed), { priority: P, ...opts }) as HsState;

/** 全員の行動を決めて 1 手を解決する（指定の無い人は待機） */
function turn(s: HsState, acts: Partial<Record<string, HsAct>>): void {
  for (const p of s.players) {
    const a = acts[p] ?? { k: 'wait' };
    HS.submit(s, p, { t: 'act', a: validAct(s, p, a) ? a : { k: 'wait' } } as never);
  }
  for (const p of s.players) if (!s.ready[p]) HS.submit(s, p, { t: 'ready' });
  // 結果の段階：分配の判断は守る、主人公は次へ
  for (let g = 0; g < 30 && s.phase === 'result'; g++) {
    const pend = HS.pending(s);
    if (!pend.length) break;
    HS.submit(s, pend[0], HS.defaultMove(s, pend[0]));
  }
}

/** 盤面を直接置く（検証用） */
function place(s: HsState, side: Record<string, 'guard' | 'intruder'>, pos: Record<string, Zone>): void {
  for (const p of s.players) { s.side[p] = side[p] ?? 'intruder'; s.pos[p] = pos[p] ?? (s.side[p] === 'guard' ? 'C' : 'XW'); s.origin[p] = 'XW'; }
}
const [G1, G2, G3, A, B, C2] = P;

const invariant = (s: HsState) => {
  const inVault = s.loot.filter((l) => l.at === 'vault').length;
  const carried = s.loot.filter((l) => l.at === 'carried').length;
  const out = s.loot.filter((l) => l.at === 'out').length;
  expect(inVault + carried + out).toBe(LOOT_TOTAL);
  expect(Object.values(s.carry).filter(Boolean).length).toBe(carried);
  expect(new Set(s.loot.map((l) => l.id)).size).toBe(LOOT_TOTAL);
};

describe('クラウン・ハイスト：基本', () => {
  it('11 人専用。警備 3・侵入 8、侵入は搬出口に 4 人ずつ、警備は中央・西金庫・東金庫', () => {
    const s = init(3);
    expect(Object.values(s.side).filter((x) => x === 'guard').length).toBe(3);
    expect(P.filter((p) => s.side[p] === 'intruder' && s.pos[p] === 'XW').length).toBe(4);
    expect(P.filter((p) => s.side[p] === 'intruder' && s.pos[p] === 'XE').length).toBe(4);
    expect(P.filter((p) => s.side[p] === 'guard').map((p) => s.pos[p]).sort()).toEqual(['C', 'VE', 'VW']);
    expect(() => HS.init(P.slice(0, 10), Rng.from(1))).toThrow();
  });
  it('陣営の割り当てに主人公の補正がない（乱数の時、主人公が警備になるのは約 3/11）', () => {
    let g = 0;
    for (let i = 0; i < 2000; i++) if (HS.init(P, Rng.from(i)).side.hero === 'guard') g++;
    expect(g / 2000).toBeGreaterThan(0.22);
    expect(g / 2000).toBeLessThan(0.33);
    expect(init(1, { heroSide: 'guard' }).side.hero).toBe('guard');
    expect(init(1, { heroSide: 'intruder' }).side.hero).toBe('intruder');
  });
  it('盤の接続は依頼書どおり（双方向・搬出口は通路 1 本だけ）', () => {
    expect(ADJ.XW).toEqual(['W']);
    expect(ADJ.XE).toEqual(['E']);
    expect([...ADJ.C].sort()).toEqual(['E', 'VC', 'VE', 'VW', 'W']);
    expect(dist('XW', 'VC')).toBe(3);
    expect(exitDist('VW')).toBe(2);
  });
  it('警備は搬出口に入れない。移動と捜索は同じ手にできない（行動は 1 つ）', () => {
    const s = init();
    place(s, { [G1]: 'guard' }, { [G1]: 'W', [A]: 'XW' });
    expect(validAct(s, G1, { k: 'move', to: 'XW' })).toBe(false);
    expect(validAct(s, G1, { k: 'search', target: A })).toBe(true);
  });
});

describe('クラウン・ハイスト：処理ケース（依頼書 03）', () => {
  it('指定した相手が逆方向へ動けば捕まらない。すれ違いでは捕まらない', () => {
    const s = init();
    place(s, { [G1]: 'guard', [G2]: 'guard', [G3]: 'guard' }, { [G1]: 'W', [G2]: 'VE', [G3]: 'VC', [A]: 'W', [B]: 'C' });
    // A は W から C へ、B は C から W へ。警備 G1 は W で A を指定 → A はもういない
    turn(s, { [A]: { k: 'move', to: 'C' }, [B]: { k: 'move', to: 'W' }, [G1]: { k: 'search', target: A } });
    expect(s.log[0].captures.length).toBe(0);
    expect(s.log[0].misses[0]).toMatchObject({ guard: G1, target: A, why: 'absent' });
    // すれ違い：警備が W→C、侵入が C→W。どちらも捜索していないので捕まらない
    turn(s, { [G1]: { k: 'move', to: 'C' }, [A]: { k: 'move', to: 'W' } });
    expect(s.log[1].captures.length).toBe(0);
  });
  it('複数の警備が同じ相手を指定しても、二重に捕まえず二重に回収しない（先は優先順位）', () => {
    const s = init();
    place(s, { [G1]: 'guard', [G2]: 'guard', [G3]: 'guard' }, { [G1]: 'VW', [G2]: 'VW', [G3]: 'VE', [A]: 'VW' });
    s.vault.VW = { work: 2, open: true };
    s.loot[0].at = 'carried'; s.loot[0].by = A; s.carry[A] = s.loot[0].id;
    turn(s, { [G1]: { k: 'search', target: A }, [G2]: { k: 'search', target: A } });
    expect(s.log[0].captures).toHaveLength(1);
    expect(s.log[0].captures[0].guard).toBe(G1);
    expect(s.log[0].misses[0]).toMatchObject({ guard: G2, why: 'taken' });
    expect(s.ach.filter((a) => a.kind === 'recover')).toHaveLength(1);
    expect(s.loot[0].at).toBe('vault');
    invariant(s);
  });
  it('護送中は捜索できない。拘束中は動けず、明けた最初の移動だけ捕まらない（金庫の作業は守られない）', () => {
    const s = init();
    place(s, { [G1]: 'guard', [G2]: 'guard', [G3]: 'guard' }, { [G1]: 'W', [G2]: 'VE', [G3]: 'VC', [A]: 'W' });
    s.origin[A] = 'XW';
    turn(s, { [G1]: { k: 'search', target: A } });
    expect(s.log[0].captures).toHaveLength(1);
    expect(s.pos[A]).toBe('XW');
    // 次の手：A は拘束、G1 は護送。どちらも動けない
    expect(validAct(s, A, { k: 'move', to: 'W' })).toBe(false);
    expect(validAct(s, G1, { k: 'search', target: A })).toBe(false);
    turn(s, { [A]: { k: 'move', to: 'W' }, [G1]: { k: 'search', target: A } });
    expect(s.log[1].held.sort()).toEqual([A, G1].sort());
    expect(s.pos[A]).toBe('XW');
    expect(s.protect[A]).toBe(true);
    // 復帰後の最初の移動：W にいる G1 が A を指定しても捕まらない
    turn(s, { [A]: { k: 'move', to: 'W' }, [G1]: { k: 'search', target: A } });
    expect(s.log[2].captures).toHaveLength(0);
    expect(s.log[2].misses[0].why).toBe('protected');
    expect(s.protect[A]).toBe(false);
    // 次の手：もう守られない（その場で待つと捕まる）
    turn(s, { [G1]: { k: 'search', target: A } });
    expect(s.log[3].captures).toHaveLength(1);
  });
  it('捕まった人の開錠・取得は無効。必要回数を超えた開錠に点は出ない', () => {
    const s = init();
    place(s, { [G1]: 'guard', [G2]: 'guard', [G3]: 'guard' }, { [G1]: 'VW', [G2]: 'E', [G3]: 'VC', [A]: 'VW', [B]: 'VE', [C2]: 'VE' });
    const D = P[6];
    s.pos[D] = 'VE';
    turn(s, { [A]: { k: 'work' }, [G1]: { k: 'search', target: A }, [B]: { k: 'work' }, [C2]: { k: 'work' }, [D]: { k: 'work' } });
    expect(s.vault.VW.work).toBe(0);
    expect(s.unlockPts[A]).toBe(0);
    expect(s.vault.VE).toEqual({ work: 2, open: true });
    expect([B, C2, D].reduce((a, p) => a + s.unlockPts[p], 0)).toBe(2);
    expect(s.log[0].work.filter((w) => !w.counted)).toHaveLength(1);
  });
  it('同じ手に開いた金庫から、別の人の取得ができる。残りより取る人が多ければ優先順位で', () => {
    const s = init();
    place(s, { [G1]: 'guard', [G2]: 'guard', [G3]: 'guard' }, { [G1]: 'C', [G2]: 'W', [G3]: 'E' });
    const xs = P.slice(3, 8);
    for (const p of xs) s.pos[p] = 'VC';
    s.vault.VC.work = 1;
    // 1 人が開錠、4 人が取得（残り 3）
    turn(s, { [xs[0]]: { k: 'work' }, [xs[1]]: { k: 'take' }, [xs[2]]: { k: 'take' }, [xs[3]]: { k: 'take' }, [xs[4]]: { k: 'take' } });
    expect(s.vault.VC.open).toBe(true);
    expect(s.log[0].took.map((x) => x.who)).toEqual([xs[1], xs[2], xs[3]]);
    expect(s.log[0].noTake).toEqual([xs[4]]);
    invariant(s);
  });
  it('同じ区域で続けて捜索すると、2 手目からは捕獲が確率（約 50%）。区域を変えると戻る', () => {
    let hits = 0;
    const N = 400;
    for (let i = 0; i < N; i++) {
      const s = init(1000 + i);
      place(s, { [G1]: 'guard', [G2]: 'guard', [G3]: 'guard' }, { [G1]: 'C', [G2]: 'VW', [G3]: 'VE', [A]: 'XW', [B]: 'C' });
      turn(s, { [G1]: { k: 'search', target: A } }); // 1 手目：外れ（いない）
      expect(s.streak![G1].n).toBe(1);
      turn(s, { [G1]: { k: 'search', target: B } }); // 2 手目：同じ区域で続けて
      expect(s.streak![G1].n).toBe(2);
      if (s.log[1].captures.length) hits++;
      else expect(s.log[1].misses[0].why).toBe('alert');
    }
    expect(hits / N).toBeGreaterThan(0.4);
    expect(hits / N).toBeLessThan(0.6);
    // 区域を変えた後の 1 手目は必ず捕まえる
    const s = init(7);
    place(s, { [G1]: 'guard', [G2]: 'guard', [G3]: 'guard' }, { [G1]: 'C', [G2]: 'VW', [G3]: 'VE', [A]: 'XW', [B]: 'W' });
    turn(s, { [G1]: { k: 'search', target: A } });
    turn(s, { [G1]: { k: 'move', to: 'W' } });
    turn(s, { [G1]: { k: 'search', target: B } });
    expect(s.log[2].captures.map((c) => c.who)).toEqual([B]);
  });
  it('運んでいるかは同じ区域の人にしか見えない。取った人も、その場にいた人にだけ分かる。捕獲は警備に 1 点', () => {
    const s = init();
    place(s, { [G1]: 'guard', [G2]: 'guard', [G3]: 'guard' }, { [G1]: 'C', [G2]: 'W', [G3]: 'E', [A]: 'VW', [B]: 'VW', [C2]: 'XE' });
    s.vault.VW = { work: 2, open: true };
    turn(s, { [A]: { k: 'take' } });
    expect(s.carry[A]).toBeTruthy();
    const vb = HS.view(s, B) as HsView; // 同じ金庫にいる
    const vc = HS.view(s, C2) as HsView; // 離れている
    const vg = HS.view(s, G1) as HsView;
    expect(vb.carry[A]).toBeTruthy();
    expect(vc.carry[A]).toBeNull();
    expect(vg.carry[A]).toBeNull();
    expect(vc.log[0].took).toHaveLength(0);
    expect(vg.loot.some((l) => l.by === A)).toBe(false);
    // 公開の情報（金庫の残りが減った手に、その金庫で取った）から「運んでいそう」
    expect(vg.suspect[A]).toBe(true);
    // 中央へ来たところを捕まえる → 回収 2 点と捕獲 1 点
    turn(s, { [A]: { k: 'move', to: 'C' }, [G1]: { k: 'search', target: A } });
    const b = breakdown(s);
    expect(b[G1].capture).toBe(HS_CONF.points.capture);
    expect(b[G1].recover).toBe(HS_CONF.points.recover);
    expect(b[G1].total).toBe(b[G1].team + b[G1].recover + b[G1].capture);
  });
  it('回収点は 1 個につき最大 2 点、最後の回収者だけ。後で搬出されたら 0 点。分配で点は増えない', () => {
    const s = init();
    place(s, { [G1]: 'guard', [G2]: 'guard', [G3]: 'guard' }, { [G1]: 'VW', [G2]: 'W', [G3]: 'VE', [A]: 'VW', [B]: 'VW' });
    s.vault.VW = { work: 2, open: true };
    turn(s, { [A]: { k: 'take' } });
    const id = s.carry[A]!;
    turn(s, { [G1]: { k: 'search', target: A } });
    expect(breakdown(s)[G1].recover).toBe(2);
    // B が同じ盗品を取り、G2 が W で捕まえる → 最後の回収者は G2
    turn(s, { [B]: { k: 'take' } });
    expect(s.carry[B]).toBe(id);
    turn(s, { [B]: { k: 'move', to: 'W' }, [G2]: { k: 'search', target: B } });
    const b = breakdown(s);
    expect(b[G1].recover).toBe(0);
    expect(b[G1].recoverVoid).toBe(1);
    expect(b[G2].recover).toBe(2);
    // C2 が取り直して運び出す → 回収点は 0
    s.pos[C2] = 'VW';
    turn(s, { [C2]: { k: 'take' } });
    turn(s, { [C2]: { k: 'move', to: 'W' } });
    turn(s, { [C2]: { k: 'move', to: 'XW' } });
    const b2 = breakdown(s);
    expect(b2[G2].recover).toBe(0);
    expect(b2[C2].deliver).toBe(HS_CONF.points.deliver);
    invariant(s);
  });
  it('分配：1 成果に協力者 1 人、1 点だけ。守る・独占する。重複した約束は次の成果へ回る', () => {
    const s = init();
    place(s, { [G1]: 'guard', [G2]: 'guard', [G3]: 'guard' }, { [G1]: 'C', [G2]: 'VE', [G3]: 'VC', [A]: 'W', [B]: 'W', [C2]: 'W' });
    s.vault.VW = { work: 2, open: true };
    s.loot[0].at = 'carried'; s.loot[0].by = A; s.carry[A] = s.loot[0].id;
    s.loot[1].at = 'carried'; s.loot[1].by = A;
    // A は B と C2 の 2 人に分配を約束（重複）
    HS.submit(s, A, { t: 'offer', kind: 'decoy', to: B, zone: 'C', share: true });
    HS.submit(s, B, { t: 'reply', offer: s.offers[0].id, r: 'yes' });
    HS.submit(s, A, { t: 'offer', kind: 'together', to: C2, zone: 'W', share: true });
    HS.submit(s, C2, { t: 'reply', offer: s.offers[1].id, r: 'yes' });
    expect(s.shares).toHaveLength(2);
    for (const p of s.players) HS.submit(s, p, { t: 'act', a: p === A ? { k: 'move', to: 'XW' } : { k: 'wait' } } as never);
    for (const p of s.players) HS.submit(s, p, { t: 'ready' });
    expect(s.phase).toBe('result');
    expect(HS.pending(s)).toContain(A);
    HS.submit(s, A, { t: 'share', ach: s.ach[0].id, keep: true });
    const b = breakdown(s);
    expect(b[A].deliver - b[A].shareOut).toBe(HS_CONF.points.deliver - 1);
    expect(b[B].shareIn).toBe(1);
    expect(b[C2].shareIn).toBe(0);
    expect(s.shares.find((x) => x.taker === C2)!.state).toBe('open');
    // 1 成果の個人点の合計は 2 のまま
    expect(b[A].deliver - b[A].shareOut + b[B].shareIn).toBe(HS_CONF.points.deliver);
    expect(s.events.some((e) => e.kind === 'shareKept' && e.a === A && e.b === B)).toBe(true);
  });
  it('真同盟の分配は自動で履行。条件の答え・独占は通常の約束だけ', () => {
    const s = init(1, { trueAllies: [[P[3], P[4]]] });
    place(s, { [G1]: 'guard', [G2]: 'guard', [G3]: 'guard' }, { [G1]: 'C', [G2]: 'VE', [G3]: 'VC', [A]: 'W', [B]: 'W' });
    s.loot[0].at = 'carried'; s.loot[0].by = A; s.carry[A] = s.loot[0].id;
    HS.submit(s, A, { t: 'offer', kind: 'decoy', to: B, zone: 'C', share: true });
    HS.submit(s, B, { t: 'reply', offer: s.offers[0].id, r: 'yes' });
    turn(s, { [A]: { k: 'move', to: 'XW' } });
    expect(s.ach[0].decision).toBe('auto');
    expect(breakdown(s)[B].shareIn).toBe(1);
  });
  it('全員が待機・拘束でも 10 手で必ず終わる。盗品は常に 9 個（金庫＋運搬中＋搬出済み）', () => {
    const s = init();
    for (let i = 0; i < 10; i++) { turn(s, {}); invariant(s); }
    expect(HS.done(s)).toBe(true);
    expect(deliveredCount(s)).toBe(0);
  });
  it('NPC は他人の秘密の入力を見ない：主人公の行動を変えても NPC の判断は同じ', () => {
    const st = freshState(5);
    for (let seed = 1; seed < 20; seed++) {
      const s = init(seed);
      const npc = P.find((p) => p !== 'hero' && s.side[p] === 'guard')!;
      const pick = (heroAct: HsAct) => {
        const x = JSON.parse(JSON.stringify(s)) as HsState;
        x.act.hero = validAct(x, 'hero', heroAct) ? heroAct : { k: 'wait' };
        const v = HS.view(x, npc) as HsView;
        expect(JSON.stringify(v)).not.toContain('"myAct":{"k":"move"');
        return JSON.stringify(HS.ai(v, buildCtx(st, npc, 'hs', Rng.from(seed))));
      };
      const z = ADJ[s.pos.hero][0];
      expect(pick({ k: 'move', to: z })).toBe(pick({ k: 'wait' }));
    }
  });
  it('他人同士の相談は view に入らない', () => {
    const s = init();
    const mates = P.filter((p) => p !== 'hero' && s.side[p] === 'intruder');
    HS.submit(s, mates[0], { t: 'offer', kind: 'together', to: mates[1], zone: s.pos[mates[0]] === 'XW' ? 'W' : 'E' });
    expect((HS.view(s, 'hero') as HsView).offers.some((o) => o.from === mates[0])).toBe(false);
    expect((HS.view(s, mates[1]) as HsView).offers).toHaveLength(1);
  });
  it('セーブ復帰（状態の JSON の写し）で、再抽選・重複得点・約束の消失が起きない', () => {
    const st = freshState(9);
    const a = init(9);
    const play = (s: HsState, upto: number) => {
      for (let g = 0; g < 5000 && !HS.done(s) && s.turn < upto; g++) {
        const p = HS.pending(s)[0];
        if (!p) break;
        let mv = HS.ai(HS.view(s, p), buildCtx(st, p, 'hs', Rng.from(`${p}:${s.turn}:${s.offers.length}:${s.phase}:${s.ach.length}`)));
        if (!HS.validate(s, p, mv)) mv = HS.defaultMove(s, p);
        HS.submit(s, p, mv);
      }
    };
    play(a, 4);
    const copy = JSON.parse(JSON.stringify(a)) as HsState;
    expect(copy.offers).toEqual(a.offers);
    expect(copy.shares).toEqual(a.shares);
    play(a, 99);
    play(copy, 99);
    expect(HS.scores(copy)).toEqual(HS.scores(a));
    expect(copy.log.length).toBe(a.log.length);
  });
});

// ---------------- 戦法の確認（依頼書 03 の最優先） ----------------

type Policy = (s: HsState, p: CharId) => HsAct;
const step = (from: Zone, to: Zone, side: 'guard' | 'intruder'): Zone => {
  if (from === to) return from;
  const ns = ADJ[from].filter((n) => side === 'intruder' || !isExit(n));
  return ns.sort((a, b) => dist(a, to) - dist(b, to))[0];
};
const carriersIn = (s: HsState, z: Zone) => s.players.filter((q) => s.side[q] === 'intruder' && s.pos[q] === z && s.detained[q] === 0);
/** 区域にいる・隣から入りそうな人のうち、運搬中を優先して捜索 */
const bestTarget = (s: HsState, g: CharId): HsAct => {
  const z = s.pos[g];
  const here = carriersIn(s, z);
  const near = s.players.filter((q) => s.side[q] === 'intruder' && s.detained[q] === 0 && ADJ[s.pos[q]].includes(z) && !s.protect[q]);
  const pool = [...here.filter((q) => s.carry[q]), ...near.filter((q) => s.carry[q] && exitDist(z) < exitDist(s.pos[q])), ...here, ...near];
  return pool.length ? { k: 'search', target: pool[0] } : { k: 'wait' };
};
const guardPolicies: Record<string, Policy> = {
  // 西通路・東通路・中央で待って捜索するだけ
  camp: (s, g) => {
    const posts: Zone[] = ['W', 'E', 'C'];
    const i = s.players.filter((p) => s.side[p] === 'guard').indexOf(g);
    const post = posts[i];
    return s.pos[g] !== post ? { k: 'move', to: step(s.pos[g], post, 'guard') } : bestTarget(s, g);
  },
  // 金庫に張り付く
  vaults: (s, g) => {
    const posts: Zone[] = ['VW', 'VC', 'VE'];
    const i = s.players.filter((p) => s.side[p] === 'guard').indexOf(g);
    return s.pos[g] !== posts[i] ? { k: 'move', to: step(s.pos[g], posts[i], 'guard') } : bestTarget(s, g);
  },
  // 巡回：2 手ごとに隣の区域へ
  patrol: (s, g) => {
    const route: Zone[] = ['W', 'VW', 'C', 'VC', 'VE', 'E'];
    if (s.turn % 2 === 1) return bestTarget(s, g);
    const i = (route.indexOf(s.pos[g]) + 1) % route.length;
    return { k: 'move', to: step(s.pos[g], route[i < 0 ? 0 : i], 'guard') };
  },
};
const intruderPolicies: Record<string, Policy> = {
  // 全員で同じ金庫へ（西金庫）、取ったら最短で西搬出口へ
  rush: (s, p) => {
    if (s.carry[p]) return { k: 'move', to: step(s.pos[p], 'XW', 'intruder') };
    const z = s.pos[p];
    if (z === 'VW') return s.vault.VW.open ? (s.loot.some((l) => l.home === 'VW' && l.at === 'vault') ? { k: 'take' } : { k: 'move', to: 'VC' }) : { k: 'work' };
    if (z === 'VC') return s.vault.VC.open ? { k: 'take' } : { k: 'work' };
    return { k: 'move', to: step(z, s.loot.some((l) => l.home === 'VW' && l.at === 'vault') ? 'VW' : 'VC', 'intruder') };
  },
  // 左右に分かれる：西の 4 人は西金庫、東の 4 人は東金庫
  split: (s, p) => {
    const home: Zone = s.origin[p] === 'XW' ? 'VW' : 'VE';
    const exit: Zone = s.origin[p];
    if (s.carry[p]) return { k: 'move', to: step(s.pos[p], exit, 'intruder') };
    const z = s.pos[p];
    const v = z === home ? z : null;
    if (v) return s.vault[home as 'VW'].open ? (s.loot.some((l) => l.home === home && l.at === 'vault') ? { k: 'take' } : { k: 'move', to: step(z, 'VC', 'intruder') }) : { k: 'work' };
    if (z === 'VC') return s.vault.VC.open ? { k: 'take' } : { k: 'work' };
    return { k: 'move', to: step(z, s.loot.some((l) => l.home === home && l.at === 'vault') ? home : 'VC', 'intruder') };
  },
};

function playWith(seed: number, gp?: Policy, ip?: Policy, heroSide?: 'guard' | 'intruder') {
  const st = freshState(seed);
  const s = HS.init(P, Rng.from(seed), { priority: P, heroSide }) as HsState;
  for (let guard = 0; guard < 20000 && !HS.done(s); guard++) {
    if (s.phase === 'act') {
      for (const p of s.players) {
        const pol = s.side[p] === 'guard' ? gp : ip;
        if (pol && !s.ready[p]) {
          const a = pol(s, p);
          HS.submit(s, p, { t: 'act', a: validAct(s, p, a) ? a : { k: 'wait' } } as never);
          s.planned[p] = true;
          HS.submit(s, p, { t: 'ready' });
          if (s.phase !== 'act') break;
        }
      }
      if (s.phase !== 'act') continue;
    }
    const p = HS.pending(s)[0];
    if (!p) break;
    let mv = HS.ai(HS.view(s, p), buildCtx(st, p, 'hs', Rng.from(`${seed}:${guard}`)));
    if (!HS.validate(s, p, mv)) mv = HS.defaultMove(s, p);
    HS.submit(s, p, mv);
  }
  return s;
}

describe('クラウン・ハイスト：戦法ごとの結果（記録）', () => {
  it('両陣営の戦法の組み合わせで最後まで進み、結果を記録する', () => {
    const N = 120;
    const out: Record<string, unknown> = {};
    const gs: [string, Policy | undefined][] = [['CPU', undefined], ...Object.entries(guardPolicies)];
    const is: [string, Policy | undefined][] = [['CPU', undefined], ...Object.entries(intruderPolicies)];
    for (const [gn, gp] of gs) for (const [inm, ip] of is) {
      let win = 0; let del = 0; let caps = 0; let ties = 0; let idle = 0;
      const byRole = { guard: 0, intruder: 0, n: 0 };
      for (let seed = 1; seed <= N; seed++) {
        const s = playWith(seed, gp, ip);
        invariant(s);
        expect(HS.done(s)).toBe(true);
        const d = deliveredCount(s);
        del += d; if (d >= HS_CONF.intruderWin) win++;
        caps += s.log.reduce((a, l) => a + l.captures.length, 0);
        const b = breakdown(s);
        const tot = s.players.map((p) => b[p].total);
        ties += tot.length - new Set(tot).size;
        idle += Object.values(s.idle).reduce((a, x) => a + x, 0);
        const order = HS.ranking(s).flat();
        for (const p of s.players) byRole[s.side[p]] += order.indexOf(p) + 1;
        byRole.n++;
      }
      out[`guard:${gn} × intruder:${inm}`] = {
        intruderWin: +(win / N).toFixed(2), deliveredAvg: +(del / N).toFixed(2), capturesAvg: +(caps / N).toFixed(2),
        tiedPeopleAvg: +(ties / N).toFixed(2), stuckTurnsAvg: +(idle / N).toFixed(2),
        avgRankGuard: +(byRole.guard / (byRole.n * 3)).toFixed(2), avgRankIntruder: +(byRole.intruder / (byRole.n * 8)).toFixed(2),
      };
    }
    // 主人公の陣営を指定しても、CPU 同士の結果の傾向が変わらない（主人公への補正なし）
    const heroRank: Record<string, number> = {};
    for (const side of ['guard', 'intruder'] as const) {
      let r = 0;
      for (let seed = 1; seed <= N; seed++) { const s = playWith(seed, undefined, undefined, side); r += HS.ranking(s).flat().indexOf('hero') + 1; }
      heroRank[side] = +(r / N).toFixed(2);
    }
    out.heroAvgRankWhenCpu = heroRank;
    mkdirSync('tests/out', { recursive: true });
    writeFileSync('tests/out/hs_strategies.json', JSON.stringify(out, null, 2));
    expect(Object.keys(out).length).toBeGreaterThan(5);
  }, 120_000);
});
