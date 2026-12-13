/**
 * LAST SURVIVOR（DAY4 のクラウン・マッチ、docs/ls.md）：決まりと、CPU だけの対戦の数字（LS_SIM=100 で 100 試合）。
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { buildCtx, newSlot, runToEndWatched } from '../src/core/runner';
import { aliveIds, newGame } from '../src/core/state';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { bagSum, emptyBag, LS, lsAlive, lsDepth, lsTimeout, LS_CAP, LS_STAGES, type LsMove, type LsState } from '../src/matches/ls';
import { freshState } from './helpers';

const P9 = ALL_IDS.slice(0, 9) as CharId[];

/** チーム結成を飛ばして、決めた3人ずつで始める */
function formed(seed: number, players = P9): LsState {
  const s = LS.init(players, Rng.from(seed), { priority: players }) as LsState;
  for (let t = 0; t < 3; t++) {
    const [a, b, c] = players.slice(t * 3, t * 3 + 3);
    LS.submit(s, a, { t: 'form', move: { t: 'invite', to: b } });
    LS.submit(s, b, { t: 'form', move: { t: 'reply', from: a, yes: true } });
    LS.submit(s, a, { t: 'form', move: { t: 'invite', to: c } });
    LS.submit(s, c, { t: 'form', move: { t: 'reply', from: a, yes: true } });
  }
  return s;
}

function play(seed: number, opts: { form?: boolean } = {}) {
  const g = freshState(seed);
  const s = opts.form ? (LS.init(P9, Rng.from(seed), { priority: P9 }) as LsState) : formed(seed);
  const rng = Rng.from(seed * 7 + 1);
  for (let k = 0; k < 40000 && !LS.done(s); k++) {
    const p = LS.pending(s)[0];
    if (!p) throw new Error(`stuck at ${s.phase} st${s.stage}`);
    let m = LS.ai(LS.view(s, p), buildCtx(g, p, 'ls', rng)) as LsMove;
    if (!LS.validate(s, p, m)) m = LS.defaultMove(s, p);
    LS.submit(s, p, m);
  }
  return { s, g };
}

const [A, B, C] = P9;
/** 会議：A 水、B 食料、C 仮眠室 */
function meet(s: LsState, plans: Record<string, 'water' | 'food' | 'rest' | 'stay'> = { [A]: 'water', [B]: 'food', [C]: 'rest' }) {
  for (const id of s.players) {
    const d = plans[id] ?? (['water', 'food', 'rest'] as const)[s.players.indexOf(id) % 3];
    LS.submit(s, id, { t: 'plan', dest: d });
    LS.submit(s, id, { t: 'ready' });
  }
}
/** 小部屋の中で全部取る（給水所は止まるまで汲む・調べる所は全部・仮眠室は押し入れ→横になる） */
function collect(s: LsState, id: CharId) {
  for (let k = 0; k < 40; k++) {
    const m = ([{ t: 'fill' }, ...[0, 1, 2, 3, 4, 5].map((spot) => ({ t: 'search', spot })), { t: 'nap' }] as LsMove[]).find((x) => LS.validate(s, id, x));
    if (!m) return;
    LS.submit(s, id, m);
  }
}
function enterAll(s: LsState) {
  for (const id of s.players) if (s.p[id].alive && !s.p[id].room) { LS.submit(s, id, { t: 'enter', room: s.p[id].plan! }); collect(s, id); }
  for (const id of s.players) if (s.p[id].alive && !s.p[id].out) LS.submit(s, id, { t: 'leave', eat: emptyBag() });
}

describe('LAST SURVIVOR：決まり', () => {
  it('チームがそろうとステージ1の会議になり、ゲージは60から', () => {
    const s = formed(1);
    expect(s.phase).toBe('meet');
    expect(s.stage).toBe(1);
    expect(s.teams.map((t) => t.ids.length)).toEqual([3, 3, 3]);
    expect(s.p[A].g).toEqual({ w: 60, f: 60, r: 60 });
  });
  it('会議の札が重なったら、その部屋のゲージが低い人が入る', () => {
    const s = formed(2);
    s.p[B].g.w = 30;
    meet(s, { [A]: 'water', [B]: 'water', [C]: 'rest' });
    expect(s.p[B].plan).toBe('water');
    expect(s.p[A].plan).toBe('food');
  });
  it('1つの小部屋は1ステージ1人。使用済みに入れず、締め出された人は入室の回数を失わない', () => {
    const s = formed(3);
    meet(s);
    LS.submit(s, B, { t: 'enter', room: 'water' }); // B は会議に背いて給水所へ
    expect(LS.validate(s, A, { t: 'enter', room: 'water' })).toBe(false);
    expect(LS.validate(s, A, { t: 'enter', room: 'food' })).toBe(true);
    LS.submit(s, A, { t: 'enter', room: 'food' });
    expect(s.p[A].lockedOut).toBe('water');
    // 2回目の入室はできない
    expect(LS.validate(s, A, { t: 'enter', room: 'rest' })).toBe(false);
    enterAll(s);
    // 背いた人は全員に分かり、補給箱は空になる
    expect(s.events[0].some((e) => e.kind === 'defied' && e.who === B)).toBe(true);
    expect(s.events[0].some((e) => e.kind === 'defied' && e.who === A)).toBe(false);
    expect(s.teams[0].honest).toBe(false);
  });
  it('リュックには6個まで。入らない分は手に持ち、申告で全部卓に出す', () => {
    const s = formed(4);
    s.teams[0].stock.water = { water: LS_CAP + 2, bread: 0, cook: 0 };
    meet(s);
    LS.submit(s, A, { t: 'enter', room: 'water' });
    collect(s, A);
    expect(bagSum(s.p[A].bag)).toBe(LS_CAP);
    expect(s.p[A].hand.water).toBe(2);
  });
  it('幅の外の申告と、卓に出せない申告はその場でばれる。幅の中の隠し持ちは残る', () => {
    const s = formed(5);
    s.teams[0].ranges.water = [3, 5];
    s.teams[0].stock.water = { water: 4, bread: 0, cook: 0 };
    s.teams[0].ranges.bread = [1, 3];
    s.teams[0].ranges.cook = [1, 2];
    s.teams[0].stock.food = { water: 0, bread: 2, cook: 1 };
    meet(s);
    enterAll(s);
    for (const id of s.players) if (!s.p[id].decl) LS.submit(s, id, { t: 'declare', n: id === A ? { water: 3, bread: 0, cook: 0 } : id === B ? { water: 0, bread: 3, cook: 1 } : { ...s.p[id].got } });
    // A は1本隠した（幅の中）→ ばれない。B は持っていない乾パンを申告 → 卓に出せずにばれる
    expect(s.events[0].some((e) => e.who === A && ['short', 'outOfRange'].includes(e.kind))).toBe(false);
    expect(s.events[0].some((e) => e.who === B && e.kind === 'short')).toBe(true);
    expect(s.p[A].bag.water).toBe(1);
    expect(s.p[A].known.water).toBe(0);
    expect(s.teams[0].honest).toBe(false);
    // 見せて：中身は必ず本当。隠し持ちがばれる
    LS.submit(s, B, { t: 'ask', to: A });
    for (const id of s.players) if (s.p[id].ask === undefined) LS.submit(s, id, { t: 'ask', to: null });
    expect(s.phase).toBe('answer');
    expect(LS.validate(s, B, { t: 'ask', to: C })).toBe(false);
    LS.submit(s, A, { t: 'answer', from: B, yes: true });
    expect(s.events[0].some((e) => e.kind === 'stash' && e.who === A)).toBe(true);
    expect(s.td[`${B}>${A}`]).toBeLessThan(0);
  });
  it('見せてを断ると2人から疑われ、何もなかったら疑った人が嫌われる', () => {
    const s = formed(6);
    meet(s);
    enterAll(s);
    for (const id of s.players) if (!s.p[id].decl) LS.submit(s, id, { t: 'declare', n: { ...s.p[id].got } });
    LS.submit(s, B, { t: 'ask', to: A });
    LS.submit(s, A, { t: 'ask', to: C });
    for (const id of s.players) if (s.p[id].ask === undefined) LS.submit(s, id, { t: 'ask', to: null });
    LS.submit(s, A, { t: 'answer', from: B, yes: false });
    LS.submit(s, C, { t: 'answer', from: A, yes: true });
    expect(s.td[`${B}>${A}`]).toBe(-10);
    expect(s.td[`${C}>${A}`]).toBe(-18); // 断られた -10 と、何もなかった見せて -8
  });
  it('分配：出した人が全部を分ける。数が合わない分け方はできない。物はマイナスにならない', () => {
    const { s } = play(7);
    for (const id of s.players) for (const it of ['water', 'bread', 'cook'] as const) expect(s.p[id].bag[it]).toBeGreaterThanOrEqual(0);
    const t = formed(8);
    t.teams[0].stock.water = { water: 4, bread: 0, cook: 0 };
    meet(t);
    enterAll(t);
    for (const id of t.players) if (!t.p[id].decl) LS.submit(t, id, { t: 'declare', n: { ...t.p[id].got } });
    for (const id of t.players) LS.submit(t, id, { t: 'ask', to: null });
    for (const id of t.players) if (t.p[id].appeal === undefined) LS.submit(t, id, { t: 'appeal', to: null });
    expect(t.phase).toBe('give');
    expect(LS.validate(t, A, { t: 'give', alloc: { [A]: { water: 3, bread: 0, cook: 0 } } })).toBe(false);
    expect(LS.validate(t, A, { t: 'give', alloc: { [A]: { water: 2, bread: 0, cook: 0 }, [B]: { water: 2, bread: 0, cook: 0 } } })).toBe(true);
  });
  it('全員が会議どおり・申告が本当なら、次のステージに補給箱（水1本）が届く', () => {
    const s = formed(9);
    meet(s);
    enterAll(s);
    for (const id of s.players) if (!s.p[id].decl) LS.submit(s, id, { t: 'declare', n: { ...s.p[id].got } });
    for (let k = 0; k < 20 && s.stage === 1; k++) lsTimeout(s);
    expect(s.stage).toBe(2);
    expect(s.teams[0].box).toBe('full');
    expect(s.events[0].some((e) => e.kind === 'box' && e.stage === 2)).toBe(true);
  });
  it('NPC の view に他人の実数・部屋の中身が入らない', () => {
    const s = formed(10);
    meet(s);
    LS.submit(s, A, { t: 'enter', room: 'water' });
    const v = LS.view(s, B);
    expect(v.bag).toEqual(s.p[B].bag);
    expect(JSON.stringify(v)).not.toContain('stock');
    const a = v.members.find((m) => m.id === A)!;
    expect(a.decl).toBeNull();
    expect(a.room).toBeNull();
    // 仲間のゲージは棒（5刻み）
    s.p[A].g.w = 33;
    expect(LS.view(s, B).members.find((m) => m.id === A)!.g.w).toBe(35);
    expect(LS.view(s, A).members.find((m) => m.id === A)!.g.w).toBe(33);
  });
  it('同じステージで倒れた人も順位が必ず割れる', () => {
    const { s } = play(11);
    const rank = LS.ranking(s);
    expect(rank.every((g) => g.length === 1)).toBe(true);
    expect(new Set(rank.flat()).size).toBe(9);
  });
  it('保存と再開：JSON にして戻しても同じに進む', () => {
    const s = formed(12);
    meet(s);
    const copy = JSON.parse(JSON.stringify(s)) as LsState;
    LS.submit(s, A, { t: 'enter', room: 'water' });
    LS.submit(copy, A, { t: 'enter', room: 'water' });
    expect(copy.p[A].bag).toEqual(s.p[A].bag);
  });
  it('チーム結成から CPU だけで最後まで進む', () => {
    const { s } = play(13, { form: true });
    expect(LS.done(s)).toBe(true);
    expect(s.teams.length).toBe(3);
  });
});

describe('LAST SURVIVOR：CPU だけの対戦', () => {
  const N = Number(process.env.LS_SIM ?? 40);
  it(`${N} 試合：必ず終わる。数字を出す`, () => {
    const died: number[] = Array(LS_STAGES + 2).fill(0);
    let survivors = 0, boxes = 0, empties = 0, asks = 0, stash = 0, refused = 0, lies = 0, defied = 0, gaveN = 0, withheld = 0;
    const teamDepth: { honest: boolean; avg: number }[] = [];
    const heroRank: number[] = [];
    for (let i = 0; i < N; i++) {
      const { s } = play(500 + i * 17);
      expect(LS.done(s)).toBe(true);
      for (const id of s.players) {
        if (s.p[id].alive) survivors++;
        else died[s.p[id].died]++;
      }
      for (const [ti, g] of s.teams.entries()) {
        const evs = s.events[ti];
        boxes += evs.filter((e) => e.kind === 'box').length;
        empties += evs.filter((e) => e.kind === 'boxEmpty').length;
        asks += evs.filter((e) => e.kind === 'showAsk').length;
        stash += evs.filter((e) => e.kind === 'stash' || e.kind === 'ateStash').length;
        refused += evs.filter((e) => e.kind === 'refused').length;
        lies += evs.filter((e) => e.kind === 'outOfRange' || e.kind === 'short').length;
        defied += evs.filter((e) => e.kind === 'defied').length;
        gaveN += evs.filter((e) => e.kind === 'gave').length;
        withheld += evs.filter((e) => e.kind === 'withheld').length;
        const avg = g.ids.reduce((n, id) => n + lsDepth(s, id), 0) / 3;
        teamDepth.push({ honest: !evs.some((e) => e.kind === 'boxEmpty'), avg });
      }
      heroRank.push(LS.ranking(s).flat().indexOf(P9[0]));
      expect(lsAlive(s, s.teams[0]).length).toBeLessThanOrEqual(3);
    }
    const hon = teamDepth.filter((x) => x.honest);
    const dis = teamDepth.filter((x) => !x.honest);
    const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
    console.log(
      `ls ${N}試合: 最後まで残る ${(survivors / N).toFixed(2)}人/9・倒れたステージ ${JSON.stringify(died.slice(1, LS_STAGES + 1))}` +
        `・補給箱 中身あり ${(boxes / N).toFixed(1)}/空 ${(empties / N).toFixed(1)}・見せて ${(asks / N).toFixed(1)}（隠しが発覚 ${(stash / N).toFixed(1)}・断り ${(refused / N).toFixed(1)}）` +
        `・申告の嘘の発覚 ${(lies / N).toFixed(1)}・背いた ${(defied / N).toFixed(1)}・分けた ${(gaveN / N).toFixed(1)}・見捨て ${(withheld / N).toFixed(1)}` +
        `・正直なチームの深さ ${mean(hon.map((x) => x.avg)).toFixed(2)}（${hon.length}）/ 空の箱があったチーム ${mean(dis.map((x) => x.avg)).toFixed(2)}（${dis.length}）`,
    );
  }, 120_000);

  it('finishes autonomous play via the shared runner (team formation included, JSON round-trips mid-match)', () => {
    for (let seed = 1; seed <= 3; seed++) {
      const game = newGame({ gender: 'm', name: 'CPU', difficulty: 'normal', seed });
      game.day = 4;
      const slot = newSlot(game, 'ls', aliveIds(game).slice(0, 9), 'main');
      let n = 0;
      runToEndWatched(game, slot, () => {
        if (++n % 97 === 0) slot.state = JSON.parse(JSON.stringify(slot.state));
      });
      const s = slot.state as LsState;
      expect(s.phase).toBe('done');
      expect(s.teams).toHaveLength(3);
      const rank = LS.ranking(s).flat();
      expect(new Set(rank).size).toBe(9);
      expect(n).toBeLessThan(20000);
    }
  }, 120_000);

  it('小部屋：給水所は1本ずつ汲んで、今回の量で止まる。食糧庫は調べた所の物だけ。取り残した物は消え、正直な申告は「探し残し」で嘘にならない', () => {
    const s = formed(11);
    s.teams[0].stock.water = { water: 3, bread: 0, cook: 0 };
    s.teams[0].stock.food = { water: 0, bread: 2, cook: 2 };
    s.teams[0].ranges.bread = [2, 3];
    meet(s);
    LS.submit(s, A, { t: 'enter', room: 'water' });
    for (let k = 0; k < 3; k++) LS.submit(s, A, { t: 'fill' });
    expect(s.p[A].bag.water).toBe(3);
    expect(LS.view(s, A).inRoom!.dry).toBe(false); // まだ止まったと知らない
    LS.submit(s, A, { t: 'fill' });
    expect(LS.validate(s, A, { t: 'fill' })).toBe(false);
    LS.submit(s, B, { t: 'enter', room: 'food' });
    const spots = s.p[B].inRoom!.spots;
    expect(spots.reduce((n, x) => n + x.bag.bread + x.bag.cook, 0)).toBe(4);
    expect(LS.view(s, B).inRoom!.spots.every((x) => x.bag === null)).toBe(true); // 調べるまで中身は見えない
    const first = spots.findIndex((x) => x.bag.bread > 0);
    LS.submit(s, B, { t: 'search', spot: first });
    const found = { ...s.p[B].got };
    expect(found.bread).toBeGreaterThan(0);
    LS.submit(s, B, { t: 'leave', eat: emptyBag() });
    expect(s.p[B].inRoom).toBeNull();
    LS.submit(s, C, { t: 'enter', room: 'rest' });
    const r0 = s.p[C].g.r;
    LS.submit(s, C, { t: 'nap' });
    expect(s.p[C].g.r).toBeGreaterThanOrEqual(r0 + 40 > 100 ? 100 : r0 + 40);
    LS.submit(s, C, { t: 'leave', eat: emptyBag() });
    LS.submit(s, A, { t: 'leave', eat: emptyBag() });
    for (const id of s.players) if (s.p[id].alive && !s.p[id].room) { LS.submit(s, id, { t: 'enter', room: s.p[id].plan! }); collect(s, id); LS.submit(s, id, { t: 'leave', eat: emptyBag() }); }
    for (const id of s.players) if (!s.p[id].decl && s.phase === 'declare') LS.submit(s, id, { t: 'declare', n: { ...s.p[id].got } });
    if (found.bread < 2) expect(s.events[0].some((e) => e.who === B && e.kind === 'missed')).toBe(true);
    expect(s.events[0].some((e) => e.who === B && (e.kind === 'outOfRange' || e.kind === 'short'))).toBe(false);
  });
});
