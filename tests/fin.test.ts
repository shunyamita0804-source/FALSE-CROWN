import { describe, expect, it } from 'vitest';
import { buildCtx } from '../src/core/runner';
import { Rng } from '../src/core/rng';
import { ALL_IDS, NPC_IDS, type CharId } from '../src/data/characters';
import type { Difficulty } from '../src/data/config';
import { FIN, FIN_NEED, type FinState } from '../src/matches/fin';
import { FIN_HB, hbCandidates, hbJudge, type HbState } from '../src/matches/fin_hb';
import { FIN_MON, MON_MOVES, monSteps, type MonPiece, type Monster, type MonState } from '../src/matches/fin_mon';
import { FIN_RUSH, RUSH_RAIL, rushPlan, type RushState } from '../src/matches/fin_rush';
import { gearR, gearSpin, genPuzzle, RUSH_KINDS, rushMiss, rushRight, rushSolve, shapeGap, topSeen } from '../src/matches/fin_rush_puzzle';
import { freshState } from './helpers';

const TWO: [CharId, CharId] = ['hero', NPC_IDS[0]];
const G = freshState(7);
/** NPC の考えだけで最後まで（画面で遊ぶ時の段も通す） */
function run(seed: number, ps: CharId[], only?: string, live = false, diff: Difficulty = 'normal'): FinState {
  const s = FIN.init(ps, Rng.from(seed), only ? { only } : {}) as FinState, rng = Rng.from(seed * 7 + 1);
  if (live) FIN.live!(s);
  const g = { ...G, difficulty: diff };
  for (let i = 0; i < 4000 && !FIN.done(s); i++) {
    const p = FIN.pending(s)[0], ctx = buildCtx(g, p, 'fin', rng);
    const m = FIN.ai(FIN.view(s, p), ctx);
    expect(FIN.validate(s, p, m), JSON.stringify([s.phase, m])).toBe(true);
    FIN.submit(s, p, m);
  }
  expect(FIN.done(s)).toBe(true);
  return s;
}

describe('決勝の全体', () => {
  it('3 競技をくじの順に戦い、先に 2 勝した方が 1 位。主人公は必ず左', () => {
    const orders = new Set<string>();
    for (let seed = 1; seed <= 12; seed++) {
      const s = run(seed, [NPC_IDS[seed % 11], 'hero']);
      expect(s.players[0]).toBe('hero');
      expect([...s.order].sort()).toEqual(['hb', 'mon', 'rush']);
      expect(Math.max(...s.wins)).toBe(FIN_NEED);
      expect(s.results.length).toBe(s.wins[0] + s.wins[1]);
      expect(FIN.ranking(s)[0]).toEqual([s.players[s.wins[0] > s.wins[1] ? 0 : 1]]);
      orders.add(s.order.join());
    }
    expect(orders.size).toBeGreaterThan(2);
  }, 60_000);
  it('画面で遊ぶ時の段（公開・次へ）も最後まで進み、途中のセーブから続けられる', () => {
    for (const only of ['hb', 'rush']) expect(run(3, TWO, only, true).results.length).toBe(1);
    let s = FIN.init(TWO, Rng.from(9)) as FinState;
    FIN.live!(s);
    const rng = Rng.from(2);
    for (let i = 0; i < 60; i++) { s = JSON.parse(JSON.stringify(s)); const p = FIN.pending(s)[0]; FIN.submit(s, p, FIN.ai(FIN.view(s, p), buildCtx(G, p, 'fin', rng))); }
    expect(FIN.pending(s).length).toBeGreaterThan(0);
  }, 60_000);
});

describe('ヒット&ブロー', () => {
  it('個数の数え方と、候補の絞り込み', () => {
    expect(hbJudge([1, 2, 3, 4], [1, 3, 5, 2])).toEqual({ h: 1, b: 2 });
    expect(hbCandidates([])).toHaveLength(5040);
    expect(hbCandidates([{ g: [1, 2, 3, 4], r: { h: 4, b: 0 } }])).toEqual([[1, 2, 3, 4]]);
  });
  it('NPC は、無いと分かった数字を使わず、直前の結果を忘れない（やさしいでも）', () => {
    const rng = Rng.from(3), rows = [{ g: [0, 1, 2, 3], r: { h: 0, b: 0 } }, { g: [4, 5, 6, 7], r: { h: 1, b: 1 } }, { g: [4, 6, 8, 9], r: { h: 1, b: 2 } }];
    for (let i = 0; i < 200; i++) {
      const s = FIN_HB.init(Rng.from(i + 1), true) as HbState;
      FIN_HB.submit(s, 0, { t: 'secret', d: [1, 2, 3, 4] }); FIN_HB.submit(s, 1, { t: 'secret', d: [5, 6, 7, 8] });
      s.log = rows.map((x) => ({ g: [[0, 1, 2, 3], x.g], r: [{ h: 0, b: 0 }, x.r] }));
      const m = FIN_HB.ai(FIN_HB.view(s, 1), buildCtx({ ...G, difficulty: 'easy' }, NPC_IDS[i % 11], 'fin', rng));
      if (m.t !== 'guess') throw new Error(m.t);
      expect(m.d.some((x) => x < 4)).toBe(false);
      expect(hbJudge(m.d, rows[2].g)).toEqual(rows[2].r);
    }
  });
  it('相手の番号と、まだ公開していない予想は見えない。同じ回に当てたら、回答時間の短い方の1本。時間も同じなら番号を作り直す', () => {
    const s = FIN_HB.init(Rng.from(1), true) as HbState;
    FIN_HB.submit(s, 0, { t: 'secret', d: [1, 2, 3, 4] });
    expect(FIN_HB.view(s, 1).secret).toBeNull();
    FIN_HB.submit(s, 1, { t: 'secret', d: [5, 6, 7, 8] });
    expect(FIN_HB.validate(s, 0, { t: 'guess', d: [1, 1, 2, 3] })).toBe(false);
    FIN_HB.submit(s, 0, { t: 'guess', d: [5, 6, 7, 8], ms: 9000 });
    const v = FIN_HB.view(s, 1);
    expect([v.guess, v.open, v.sent]).toEqual([null, null, [true, false]]);
    expect(JSON.stringify(v)).not.toContain('9000');
    FIN_HB.submit(s, 1, { t: 'guess', d: [1, 2, 3, 4], ms: 9000 });
    FIN_HB.submit(s, 0, { t: 'next' });
    expect([s.phase, s.sets, s.past[0].winner]).toEqual(['setend', [0, 0], null]);
    FIN_HB.submit(s, 0, { t: 'next' });
    expect([s.phase, s.no, s.secret]).toEqual(['set', 1, [null, null]]);
    // 時間が違えば、短い方の 1 本。時間を付けない予想は、時間いっぱい使った事にする
    for (const [a, b, w] of [[9000, 8999, 1], [9000, undefined, 0]] as const) {
      const x = FIN_HB.init(Rng.from(1), true) as HbState;
      FIN_HB.submit(x, 0, { t: 'secret', d: [1, 2, 3, 4] }); FIN_HB.submit(x, 1, { t: 'secret', d: [5, 6, 7, 8] });
      FIN_HB.submit(x, 0, { t: 'guess', d: [5, 6, 7, 8], ms: a }); FIN_HB.submit(x, 1, { t: 'guess', d: [1, 2, 3, 4], ms: b });
      FIN_HB.submit(x, 0, { t: 'next' });
      expect([x.phase, x.past[0].winner, x.sets[w]]).toEqual(['setend', w, 1]);
    }
  });
});

/** 盤をその場で作る。[正体, x, y] の始めの 1 体が王冠持ち */
function board(a: [Monster, number, number][], b: [Monster, number, number][], turn: 0 | 1 = 0): MonState {
  const s = FIN_MON.init(Rng.from(1), true) as MonState, mk = (q: [Monster, number, number]): MonPiece => ({ t: q[0], x: q[1], y: q[2], alive: true, rev: false, noc: false, crv: false });
  Object.assign(s, { phase: 'turn', pieces: [a.map(mk), b.map(mk)], crown: [0, 0], turn });
  return s;
}
describe('モンスターの盤上戦', () => {
  const mv = (s: MonState, i: number, x: number, y: number, k: 'move' | 'dash' | 'leap' | 'fly' | 'see' = 'move') => { const p = s.turn; const m = { t: 'move' as const, i, x, y, k }; expect(FIN_MON.validate(s, p, m)).toBe(true); FIN_MON.submit(s, p, m); return s; };
  it('力の大きい方が残る。オオカミは攻める時、ゴーレムは攻められた時に +1。スライムは道連れ', () => {
    let s = mv(board([['ghost', 0, 0], ['wolf', 2, 2]], [['witch', 6, 4], ['golem', 3, 2]]), 1, 3, 2);
    expect(s.ev!.battle!.dead).toEqual([true, true]);
    s = mv(board([['ghost', 0, 0], ['wolf', 2, 2]], [['golem', 6, 4], ['ghost', 3, 2]]), 1, 3, 2);
    expect(s.ev!.battle!.dead).toEqual([false, true]);
    expect([s.pieces[0][1].x, s.pieces[0][1].rev, s.pieces[1][1].alive]).toEqual([3, true, false]);
    s = mv(board([['ghost', 0, 0], ['dragon', 2, 2]], [['golem', 6, 4], ['slime', 3, 2]]), 1, 3, 2);
    expect(s.ev!.battle!.dead).toEqual([true, true]);
  });
  it('王冠持ちが倒れたら負け。勝った駒が王冠持ちかどうかは見せない', () => {
    const s = mv(board([['golem', 2, 2]], [['witch', 6, 0], ['goblin', 3, 2]]), 0, 3, 2);
    expect([s.win, FIN_MON.view(s, 1).pieces[0][0].crown]).toEqual([null, null]);
    const e = mv(board([['golem', 2, 2]], [['goblin', 3, 2]]), 0, 3, 2);
    expect([e.win, e.how]).toEqual([0, 'slain']);
  });
  it('特技：ゴブリンは 2 マス、ゴースト は飛び越え、ハーピーはななめ、魔女は見る。王冠持ちが使うと王冠も見える', () => {
    const s = mv(board([['goblin', 1, 1], ['harpy', 0, 0]], [['witch', 6, 0]]), 0, 3, 1, 'dash');
    expect([s.pieces[0][0].crv, s.pieces[0][1].noc]).toEqual([true, true]);
    const g = mv(board([['wolf', 0, 0], ['ghost', 1, 1], ['golem', 2, 1]], [['witch', 6, 0]]), 1, 3, 1, 'leap');
    expect([g.pieces[0][1].x, g.pieces[0][1].noc, g.pieces[0][0].crv]).toEqual([3, true, false]);
    const w = mv(board([['wolf', 0, 0], ['witch', 2, 2]], [['dragon', 3, 3], ['golem', 6, 0]]), 1, 3, 3, 'see');
    expect(w.ev!.see).toEqual({ j: 0, t: 'dragon', crown: true });
    expect(w.pieces[0][1].x).toBe(2);
    expect(monSteps(board([['harpy', 1, 1]], [['witch', 6, 0]]), 0).filter((m) => m.k === 'fly')).toHaveLength(4);
  });
  it('ドラゴンは続けて動けない。王冠が端に着けば勝ち、王冠の無い駒は何も起きない', () => {
    const s = board([['dragon', 2, 2]], [['witch', 6, 0]]);
    s.last = [0, -1];
    expect(monSteps(s, 0)).toHaveLength(0);
    expect(FIN_MON.validate(s, 0, { t: 'pass' })).toBe(true);
    const e = mv(board([['golem', 0, 0], ['wolf', 5, 3]], [['witch', 6, 0]]), 1, 6, 3);
    expect([e.win, e.ev!.goal, e.pieces[0][1].noc]).toEqual([null, 'empty', true]);
    const w = mv(board([['wolf', 5, 3]], [['witch', 6, 0]]), 0, 6, 3);
    expect([w.win, w.how]).toEqual([0, 'goal']);
  });
  it('25 手ずつで判定。伏せた相手の正体は view に出ない', () => {
    const s = board([['golem', 3, 0], ['wolf', 0, 4]], [['witch', 5, 4], ['ghost', 6, 2]], 1);
    s.ply = MON_MOVES * 2 - 1;
    expect(FIN_MON.view(s, 0).pieces[1].map((q) => [q.t, q.crown])).toEqual([[null, null], [null, null]]);
    mv(s, 1, 6, 1);
    expect([s.win, s.how]).toEqual([0, 'further']);
  });
  it('NPC は見えている勝ちを逃さず、負けると分かっている戦いや、王冠を取られる手を選ばない（どの難易度でも）', () => {
    for (const difficulty of ['easy', 'normal', 'hard'] as const) for (let i = 0; i < 6; i++) {
      const think = (s: MonState) => FIN_MON.ai(FIN_MON.view(s, 1), buildCtx({ ...G, difficulty }, NPC_IDS[i], 'fin', Rng.from(i)));
      const extra: [Monster, number, number][] = [['witch', 0, 0], ['goblin', 0, 4]];
      // 王冠があと 1 マスで端
      expect(think(board([['golem', 3, 4], ...extra], [['wolf', 1, 2], ['ghost', 5, 0]], 1))).toMatchObject({ i: 0, x: 0, y: 2 });
      // 正体の分かっている弱い王冠持ちがとなり
      const a = board([['goblin', 3, 2], ['witch', 0, 0]], [['witch', 6, 0], ['dragon', 4, 2], ['ghost', 6, 4]], 1);
      a.pieces[0][0].rev = a.pieces[0][0].crv = true;
      expect(think(a)).toMatchObject({ i: 1, x: 3, y: 2 });
      // 正体の分かっているドラゴンが、自分の王冠のとなりにいる
      const d = board([['witch', 0, 0], ['dragon', 4, 2]], [['wolf', 5, 2], ['ghost', 6, 4]], 1);
      d.pieces[0][1].rev = true;
      const m = think(d) as { i: number; x: number; y: number };
      expect(m.i).toBe(0);
      expect(Math.abs(m.x - 4) + Math.abs(m.y - 2)).toBeGreaterThan(1);
    }
  });
  it('自動対戦：先手と後手に大きな差がなく、深く読む人が強い', () => {
    const first = [0, 0], N = 60;
    let ply = 0;
    for (let i = 0; i < N; i++) {
      const s = run(i + 1, [ALL_IDS[1 + (i % 11)], ALL_IDS[1 + ((i + 4) % 11)]], 'mon'), m = s.sub as MonState;
      first[m.win === m.first ? 0 : 1]++; ply += m.ply;
    }
    console.log(`mon: 先手 ${first[0]} 後手 ${first[1]} 平均 ${(ply / N).toFixed(1)} 手`);
    expect(Math.min(...first)).toBeGreaterThan(N * 0.25);
  }, 60_000);
});

describe('直感の早解き勝負', () => {
  it('問題：答えは必ず 1 つで、選ぶ 4 つは重ならない', () => {
    for (const kind of RUSH_KINDS) for (let lv = 0; lv < 4; lv++) for (let i = 0; i < 60; i++) {
      const p = genPuzzle(kind, Rng.from(`${kind}${lv}${i}`), lv), a = rushSolve(p), rng = Rng.from(i);
      expect(rushRight(p, a)).toBe(true);
      if (p.kind !== 'stroke') { const m = rushMiss(p, rng); expect(m).toBeGreaterThanOrEqual(0); expect(m).toBeLessThan(4); expect(rushRight(p, m)).toBe(false); }
      if (p.kind === 'blocks') { expect(new Set(p.choices).size).toBe(4); expect(a).toBeGreaterThanOrEqual(0); p.h.forEach((c, x) => c.forEach((_, y) => expect(topSeen(p.h, x, y)).toContain(true))); }
      if (p.kind === 'shard') expect(p.pieces.filter((q) => shapeGap(q.poly, p.hole) < 1e-6)).toHaveLength(1);
      if (p.kind === 'gear') {
        expect(p.handles.filter((h) => gearSpin(p, h)[0] === 1)).toHaveLength(1);
        // 噛み合わせの外で歯車が触れていない
        p.gears.forEach((g, x) => p.gears.forEach((h, y) => { if (y <= x || p.links.some((l) => (l.a === x && l.b === y) || (l.a === y && l.b === x))) return; expect(Math.hypot(g.x - h.x, g.y - h.y)).toBeGreaterThan(gearR(g.n) + gearR(h.n) + 10); }));
      }
    }
  }, 60_000);
  it('正解の場所は散らばる：いつも同じ所を選んでも当たらない', () => {
    for (const kind of ['blocks', 'shard', 'gear'] as const) for (let lv = 0; lv < 4; lv++) {
      const n = [0, 0, 0, 0];
      for (let i = 0; i < 300; i++) n[rushSolve(genPuzzle(kind, Rng.from(`p${kind}${lv}${i}`), lv)) as number]++;
      expect(Math.max(...n) / 300, `${kind} ${lv} ${n}`).toBeLessThan(0.45);
      expect(Math.min(...n) / 300, `${kind} ${lv} ${n}`).toBeGreaterThan(0.08);
    }
  }, 60_000);
  it('先に正解で自分の側へ、間違いで相手の側へ 1 目盛り。端で勝ち。NPC の時間は王冠の位置で変わらない', () => {
    const s = FIN_RUSH.init(Rng.from(5), true) as RushState;
    FIN_RUSH.submit(s, 0, { t: 'next' });
    s.puzzle = genPuzzle('gear', Rng.from(1), 0);
    const ok = rushSolve(s.puzzle) as number;
    FIN_RUSH.submit(s, 0, { t: 'ans', a: (ok + 1) % 4, ms: 900 });
    expect([s.pos, s.last!.to]).toEqual([1, 1]);
    FIN_RUSH.submit(s, 0, { t: 'next' }); FIN_RUSH.submit(s, 0, { t: 'next' });
    s.pos = -RUSH_RAIL + 1;
    FIN_RUSH.submit(s, 0, { t: 'ans', a: rushSolve(s.puzzle), ms: 900 }); FIN_RUSH.submit(s, 0, { t: 'next' });
    expect([s.phase, s.win]).toEqual(['over', 0]);
    const p = genPuzzle('blocks', Rng.from(3), 1), at = () => rushPlan(p, 5, buildCtx(G, NPC_IDS[2], 'fin', Rng.from(4)));
    expect(at()).toEqual(at());
  });
  it('同じ種類は続けて出ない', () => {
    const s = FIN_RUSH.init(Rng.from(8), false) as RushState;
    let prev = '';
    while (s.phase !== 'over') { expect(s.puzzle.kind).not.toBe(prev); prev = s.puzzle.kind; const l = s.q % 2 as 0 | 1; FIN_RUSH.submit(s, l, { t: 'ans', a: rushSolve(s.puzzle), ms: 1000 }); FIN_RUSH.submit(s, l ? 0 : 1, { t: 'ans', a: rushSolve(s.puzzle), ms: 2000 }); }
    expect(s.q).toBeGreaterThanOrEqual(25);
  });
});
