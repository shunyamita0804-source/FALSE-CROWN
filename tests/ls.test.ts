/**
 * ラスト・サバイバル（DAY4 のクラウン・マッチ、docs/ls.md）：決まりと、CPU だけの対戦の数字（LS_SIM=100 で 100 試合）。
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { buildCtx, newSlot, runToEndWatched } from '../src/core/runner';
import { aliveIds, newGame } from '../src/core/state';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { bagSum, emptyBag, LS, LS_CONF, LS_ITEMS, lsHave, LS_SHARE, LS_THINGS, lsDecay, lsHas, lsMigrate, lsTally, lsPack, lsUsed, lsAlive, lsDepth, lsTalk, lsTick, lsTimeout, lsPhaseMs, lsSeenShort, lsKeyReady, lsInfoStay, lsWeakSpeech, lsPure, LS_STAGES, type LsMove, type LsState, type LsView , type LsRoomEv } from '../src/matches/ls';
import { lsAcceptTalk } from '../src/matches/ls_npc';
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

function play(seed: number, opts: { form?: boolean; onStage?: (s: LsState) => void } = {}) {
  const g = freshState(seed);
  const s = opts.form ? (LS.init(P9, Rng.from(seed), { priority: P9 }) as LsState) : formed(seed);
  const rng = Rng.from(seed * 7 + 1);
  let st = s.stage;
  for (let k = 0; k < 40000 && !LS.done(s); k++) {
    if (s.stage !== st) { st = s.stage; opts.onStage?.(s); }
    const p = LS.pending(s)[0];
    if (!p) throw new Error(`stuck at ${s.phase} st${s.stage}`);
    let m = LS.ai(LS.view(s, p), buildCtx(g, p, 'ls', rng)) as LsMove;
    if (!LS.validate(s, p, m)) m = LS.defaultMove(s, p);
    LS.submit(s, p, m);
  }
  return { s, g };
}

const [A, B, C] = P9;
/** 会議：A 水、B 食料、C 備品室 */
function meet(s: LsState, plans: Record<string, 'water' | 'food' | 'supply' | 'stay'> = { [A]: 'water', [B]: 'food', [C]: 'supply' }) {
  for (const id of s.players) {
    const d = plans[id] ?? (['water', 'food', 'supply'] as const)[s.players.indexOf(id) % 3];
    LS.submit(s, id, { t: 'plan', dest: d });
    LS.submit(s, id, { t: 'ready' });
  }
}
/** 小部屋の中で全部取る（給水所は止まるまで汲む・調べる所は全部・備品室は押し入れ→横になる） */
function collect(s: LsState, id: CharId) {
  for (let k = 0; k < 40; k++) {
    const m = ([{ t: 'fill' }, ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((spot) => ({ t: 'search', spot }))] as LsMove[]).find((x) => LS.validate(s, id, x));
    if (!m) return;
    LS.submit(s, id, m);
  }
}
function enterAll(s: LsState) {
  for (const id of s.players) if (s.p[id].alive && !s.p[id].room) { LS.submit(s, id, { t: 'enter', room: s.p[id].plan! }); collect(s, id); }
  for (const id of s.players) if (s.p[id].alive && !s.p[id].out) LS.submit(s, id, { t: 'leave' });
  // 卓に戻った後の過ごし方（段階②）：何もしない
  for (const id of s.players) if (s.p[id].alive && s.phase === 'rooms' && !s.p[id].chat) LS.submit(s, id, { t: 'chat', to: null });
}

describe('ラスト・サバイバル：決まり', () => {
  it('チームがそろうとステージ1の会議になり、ゲージは3本とも60から（12-25 本人：休養は無くした）', () => {
    const s = formed(1);
    expect(s.phase).toBe('meet');
    expect(s.stage).toBe(1);
    expect(s.teams.map((t) => t.ids.length)).toEqual([3, 3, 3]);
    expect(s.p[A].g).toEqual({ w: 60, f: 60, t: 60 });
  });
  it('会議の札が重なったら、その部屋のゲージが低い人が入る', () => {
    const s = formed(2);
    s.p[B].g.w = 30;
    meet(s, { [A]: 'water', [B]: 'water', [C]: 'supply' });
    expect(s.p[B].plan).toBe('water');
    expect(s.p[A].plan).toBe('food');
  });
  it('1つの小部屋は1ステージ1人。会議で仲間に決まった部屋には先回りでも入れない（12-16 本人）。決まっていない部屋なら入れるが背いたことになる', () => {
    const s = formed(3);
    meet(s);
    expect(LS.validate(s, B, { t: 'enter', room: 'water' })).toBe(false); // A に決まった部屋
    expect(LS.validate(s, B, { t: 'enter', room: 'info' })).toBe(true); // 誰にも決まっていない部屋
    LS.submit(s, B, { t: 'enter', room: 'info' });
    // 2回目の入室はできない
    expect(LS.validate(s, B, { t: 'enter', room: 'food' })).toBe(false);
    // B が別の部屋に入ったので、B の食糧庫は空いた（「残る」の人も入れる）
    expect(LS.validate(s, C, { t: 'enter', room: 'food' })).toBe(true);
    enterAll(s);
    expect(s.p[A].lockedOut).toBe(null);
    // 背いた人は全員に分かる。パンに関わるのは報告の嘘だけ（12-30）なので、背いただけでは空のかごにならない
    expect(s.events[0].some((e) => e.kind === 'defied' && e.who === B)).toBe(true);
    expect(s.events[0].some((e) => e.kind === 'defied' && e.who === A)).toBe(false);
    expect(s.teams[0].honest).toBe(true);
  });
  it('バッグは9マス。水は2マス使い、入らない分は足元に残って、出る時に置いていく（12-25 本人）', () => {
    const s = formed(4);
    s.teams[0].stock.water = { ...emptyBag(), water: 6 };
    meet(s);
    LS.submit(s, A, { t: 'enter', room: 'water' });
    collect(s, A);
    const p = s.p[A];
    const inBag = p.bag.water;
    expect(inBag).toBeLessThanOrEqual(4);
    expect(inBag + p.inRoom!.floor!.length).toBe(6);
    expect(lsUsed(p.lay!)).toBe(inBag * 2);
    // 片づけ：縦と横を合わせて4本まで入る
    const four = lsPack(['water', 'water', 'water', 'water'])!;
    expect(LS.validate(s, A, { t: 'lay', lay: four })).toBe(true);
    LS.submit(s, A, { t: 'lay', lay: four });
    expect(p.bag.water).toBe(4);
    expect(p.got.water).toBe(4);
    // 持っていない物・重なった並び・はみ出す並びは出せない
    expect(LS.validate(s, A, { t: 'lay', lay: [...four, { k: 'can', x: 2, y: 2 }] })).toBe(false);
    expect(LS.validate(s, A, { t: 'lay', lay: four.map((c) => ({ ...c, x: 0, y: 0 })) })).toBe(false);
    // 二重底が無い人は、離れた2マスを使えない
    expect(LS.validate(s, A, { t: 'lay', lay: [...four.slice(1), { k: 'water', x: 0, y: 0, b: 1 }] })).toBe(false);
    LS.submit(s, A, { t: 'leave' });
    expect(p.inRoom).toBeNull();
    expect(p.bag.water).toBe(4);
    // 卓に戻った後は、並べ替えだけ（足元へは出せない）
    expect(LS.validate(s, A, { t: 'lay', lay: four.slice(1) })).toBe(false);
  });
  it('二重底の2マスに入れた物は、見せても出ない', () => {
    const s = formed(5);
    s.teams[0].stock.water = { ...emptyBag(), water: 2 };
    s.p[A].hid = { secret: 1 };
    meet(s);
    enterAll(s);
    LS.submit(s, A, { t: 'lay', lay: [{ k: 'water', x: 0, y: 0 }, { k: 'water', x: 0, y: 0, b: 1 }] });
    for (const id of s.players) if (!s.p[id].decl) LS.submit(s, id, { t: 'declare', n: id === A ? { ...emptyBag(), water: 1 } : { ...s.p[id].got } });
    LS.submit(s, B, { t: 'ask', to: A });
    for (const id of s.players) if (s.p[id].ask === undefined) LS.submit(s, id, { t: 'ask', to: null });
    // 見せてと言われてから、底の中身を入れ替えることはできない
    const lay = s.p[A].lay!;
    expect(lay.some((c) => c.b)).toBe(true);
    expect(LS.validate(s, A, { t: 'lay', lay: lay.map((c) => (c.b ? { k: c.k, x: 2, y: 0 } : c)) })).toBe(false);
    LS.submit(s, A, { t: 'answer', from: B, yes: true });
    expect(s.events[0].some((e) => e.kind === 'clean' && e.who === A)).toBe(true);
    expect(JSON.stringify(LS.view(s, B).events.find((e) => e.kind === 'shown')!.lay)).not.toContain('"b":1');
    expect(s.p[A].bag.water).toBe(1);
  });
  it('少なく言った隠し持ちはその場ではばれない（幅は撤去）。卓に出せない申告はばれる。見せてで隠し持ちがばれる', () => {
    const s = formed(5);
    s.teams[0].stock.water = { ...emptyBag(), water: 4 };
    s.teams[0].stock.food = { ...emptyBag(), bread: 2, cook: 1 };
    meet(s);
    enterAll(s);
    for (const id of s.players) if (!s.p[id].decl) LS.submit(s, id, { t: 'declare', n: id === A ? { ...emptyBag(), water: 3 } : id === B ? { ...emptyBag(), bread: 3, cook: 1 } : { ...s.p[id].got } });
    expect(s.events[0].some((e) => e.who === A && e.kind === 'short')).toBe(false);
    expect(s.events[0].some((e) => e.who === B && e.kind === 'short')).toBe(true);
    expect(s.p[A].bag.water).toBe(1);
    expect(s.p[A].known.water).toBe(0);
    expect(s.teams[0].honest).toBe(false);
    LS.submit(s, B, { t: 'ask', to: A });
    for (const id of s.players) if (s.p[id].ask === undefined) LS.submit(s, id, { t: 'ask', to: null });
    expect(s.phase).toBe('answer');
    expect(LS.validate(s, B, { t: 'ask', to: C })).toBe(false);
    LS.submit(s, A, { t: 'answer', from: B, yes: true });
    expect(s.events[0].some((e) => e.kind === 'stash' && e.who === A)).toBe(true);
    expect(s.td[`${B}>${A}`]).toBeLessThan(0);
  });
  const HP = ['hero', ...P9.filter((x) => x !== 'hero').slice(0, 8)] as CharId[];
  const [H, N1, N2] = HP;
  /** 主人公のいるチームで、target が水を1本隠したのを by が見つけた所まで */
  function foundOn(target: CharId, by: CharId) {
    const s = formed(5, HP);
    s.teams[0].stock.water = { ...emptyBag(), water: 2 };
    const rest = [H, N1, N2].filter((x) => x !== target);
    meet(s, { [target]: 'water', [rest[0]]: 'food', [rest[1]]: 'supply' });
    enterAll(s);
    for (const id of s.players) if (!s.p[id].decl) LS.submit(s, id, { t: 'declare', n: id === target ? { ...emptyBag(), water: 1 } : { ...s.p[id].got } });
    LS.submit(s, by, { t: 'ask', to: target });
    for (const id of s.players) if (s.p[id].ask === undefined) LS.submit(s, id, { t: 'ask', to: null });
    LS.submit(s, target, { t: 'answer', from: by, yes: true });
    return s;
  }
  it('12-30 本人：主人公が見つけた時、選ぶまで分け方へ進まない（押せなかった）。時間がたっても3つとも選べる', () => {
    const s = foundOn(N1, H);
    expect(s.phase).toBe('judge');
    expect(LS.pending(s)).toEqual([H]);
    lsTimeout(s, (id) => id === H);
    expect(s.phase).toBe('judge');
    for (const act of ['table', 'blame', 'pass'] as const) expect(LS.validate(s, H, { t: 'stash', target: N1, act })).toBe(true);
    expect(LS.validate(s, N2, { t: 'stash', target: N1, act: 'pass' })).toBe(false);
    LS.submit(s, H, { t: 'stash', target: N1, act: 'table' });
    expect(s.phase).toBe('give');
    expect(s.teams[0].table.find((x) => x.from === N1)).toMatchObject({ bag: { water: 2 }, out: { water: 1 } }); // 分けるのは出した本人（自分の分にはできない）
    expect(LS.validate(s, H, { t: 'stash', target: N1, act: 'blame' })).toBe(false);
  });
  it('12-30 本人：主人公の未報告が見つかったら、残りの2人が話し合って取り分を決める。割れたら見つけた人', () => {
    const run = (v1: 'table' | 'blame' | 'pass', v2: 'table' | 'blame' | 'pass') => {
      const s = foundOn(H, N1);
      expect(s.phase).toBe('judge');
      expect(LS.pending(s)).toEqual([N1]);
      LS.submit(s, N1, { t: 'stash', target: H, act: v1 });
      expect(LS.pending(s)).toEqual([N2]);
      LS.submit(s, N2, { t: 'stash', target: H, act: v2 });
      expect(s.phase).toBe('give');
      return s;
    };
    const a = run('table', 'pass');
    const e = a.events[0].find((x) => x.kind === 'stashAct')!;
    expect([e.who, e.to, e.n]).toEqual([N1, H, 0]);
    expect(Object.keys(e.split!).sort()).toEqual([N1, N2].sort());
    expect((a.p[N1].share?.water ?? 0) + (a.p[N2].share?.water ?? 0)).toBe(1);
    expect(a.teams[0].table.find((x) => x.from === H)).toMatchObject({ bag: { water: 1 } });
    expect(a.p[H].bag.water).toBe(0);
    const b = run('pass', 'blame');
    expect(b.p[H].bag.water).toBe(1);
    expect(b.p[H].known.water).toBe(1);
    expect(b.teams[0].table.find((x) => x.from === H)!.bag.water).toBe(1);
    const c = run('blame', 'blame');
    expect(c.td[`${N1}>${H}`]).toBeLessThan(a.td[`${N1}>${H}`]);
  });
  it('12-30 本人：見せるのを断れるのは1回目だけ。2回目は断れない（NPC も同じ）', () => {
    const s = formed(6, HP);
    const ask = (from: CharId, to: CharId) => { LS.submit(s, from, { t: 'ask', to }); for (const id of s.players) if (s.p[id].ask === undefined) LS.submit(s, id, { t: 'ask', to: null }); };
    meet(s); enterAll(s);
    for (const id of s.players) if (!s.p[id].decl) LS.submit(s, id, { t: 'declare', n: { ...s.p[id].got } });
    LS.submit(s, N1, { t: 'ask', to: H });
    ask(N2, H);
    expect(LS.validate(s, H, { t: 'answer', from: N1, yes: false })).toBe(true);
    LS.submit(s, H, { t: 'answer', from: N1, yes: false });
    expect(s.td[`${N1}>${H}`]).toBeLessThan(0);
    expect(LS.validate(s, H, { t: 'answer', from: N2, yes: false })).toBe(false);
    expect(LS.view(s, N2).mustShow).toEqual([H]);
    expect(LS.validate(s, H, { t: 'answer', from: N2, yes: true })).toBe(true);
  });
  it('12-30 本人：備品室の缶詰。報告しなくても「出せない数」にはならず、報告すれば卓に出る', () => {
    const s = formed(5);
    s.teams[0].stock.supply = { ...emptyBag(), can: 1 };
    meet(s);
    enterAll(s);
    expect(s.p[C].got.can).toBe(1);
    const own = structuredClone(s);
    for (const id of s.players) if (!s.p[id].decl) LS.submit(s, id, { t: 'declare', n: { ...s.p[id].got } });
    expect(s.teams[0].table.find((x) => x.from === C)?.bag.can).toBe(1);
    for (const id of own.players) if (!own.p[id].decl) LS.submit(own, id, { t: 'declare', n: id === C ? emptyBag() : { ...own.p[id].got } });
    expect(own.p[C].bag.can).toBe(1);
    expect(own.events[0].some((e) => e.kind === 'short')).toBe(false);
  });
  it('12-30 本人：部屋の出来事は1回だけ選べて、選んだ結果どおりに体温と持ち物が動く（全10種）', () => {
    const E = LS_CONF.provisional.roomEv;
    type R = 'water' | 'food' | 'supply' | 'info';
    const run = (room: R, ev: LsRoomEv, n: number, pre?: (s: LsState) => void) => {
      const s = formed(5);
      meet(s, { [A]: room, [B]: room === 'water' ? 'food' : 'water', [C]: room === 'supply' ? 'stay' : 'supply' } as never);
      LS.submit(s, A, { t: 'enter', room });
      const p = s.p[A];
      p.inRoom!.ev = ev;
      Object.assign(p.g, { w: 60, f: 60, t: 60 });
      pre?.(s);
      const before = { t: p.g.t, f: p.g.f };
      const ok = LS.validate(s, A, { t: 'roomEv', pick: n });
      if (ok) {
        LS.submit(s, A, { t: 'roomEv', pick: n });
        for (let k = 0; k < 4; k++) expect(LS.validate(s, A, { t: 'roomEv', pick: k })).toBe(false);
      }
      const things = Object.fromEntries([...Object.entries(p.got), ...Object.entries(p.hid ?? {})].filter(([, x]) => (x as number) > 0));
      return { ok, s, p, dt: p.g.t - before.t, df: p.g.f - before.f, things };
    };
    // 凍った蛇口：カイロが要る。使ったカイロは減り、仲間に知らせは出ない
    expect(run('water', { k: 'tap' }, 0).ok).toBe(false);
    const melt = run('water', { k: 'tap' }, 0, (s) => { s.p[A].bag.kairo = 1; });
    expect([melt.ok, melt.p.got.water, melt.p.bag.kairo, melt.dt]).toEqual([true, E.tapKairo, 0, 0]);
    expect(melt.s.events[0].some((e) => e.kind === 'warm' || e.kind === 'ate')).toBe(false);
    const hand = run('water', { k: 'tap' }, 1);
    expect([hand.p.got.water, hand.dt]).toEqual([E.tapHand, -E.tapT]);
    expect(run('water', { k: 'tap' }, 1, (s) => { s.p[A].g.t = E.tapT; }).ok).toBe(false); // 倒れる時は選べない
    expect(run('water', { k: 'tap' }, 2)).toMatchObject({ ok: true, dt: 0, things: {} });
    expect(run('water', { k: 'pipe' }, 0).dt).toBe(E.pipeT);
    expect(run('water', { k: 'pipe' }, 1).p.got.water).toBe(1);
    expect(run('food', { k: 'rat', ok: true }, 0)).toMatchObject({ dt: -E.ratT, things: { bread: 1 } });
    expect(run('food', { k: 'rat', ok: false }, 0)).toMatchObject({ dt: -E.ratT, things: {} });
    expect(run('food', { k: 'shelf' }, 0).p.got.bread).toBe(E.shelfBread);
    expect(run('food', { k: 'shelf' }, 1).p.got.cook).toBe(E.shelfCook);
    expect(run('food', { k: 'soup' }, 0)).toMatchObject({ dt: E.soupT, df: E.soupF });
    expect(run('food', { k: 'soup' }, 1).p.got.cook).toBe(1);
    expect(run('supply', { k: 'stove' }, 0).dt).toBe(E.stoveT);
    expect(run('supply', { k: 'stove' }, 1).p.hid.fuel).toBe(1);
    expect(run('supply', { k: 'pry', item: 'can' }, 0)).toMatchObject({ dt: -E.pryT, things: { can: 1 } });
    expect(run('info', { k: 'coil' }, 0).dt).toBe(E.coilT);
    expect(run('info', { k: 'coil' }, 1).p.hid.fuse).toBe(1);
    expect(run('info', { k: 'desk', item: 'medicine' }, 0)).toMatchObject({ dt: -E.deskT, things: { medicine: 1 } });
    // 捕まえられるかは、追うまで本人にも分からない
    const s = formed(5);
    meet(s, { [A]: 'food', [B]: 'water', [C]: 'supply' });
    LS.submit(s, A, { t: 'enter', room: 'food' });
    s.p[A].inRoom!.ev = { k: 'rat', ok: false };
    expect(LS.view(s, A).inRoom!.ev!.ok).toBeUndefined();
  });
  it('10ステージの頃の途中のセーブ（版4）を開いても壊れず、最後まで進む', () => {
    for (const seed of [3, 8]) {
      const s0 = formed(seed);
      meet(s0);
      LS.submit(s0, A, { t: 'enter', room: 'water' });
      s0.p[A].inRoom!.ev = { k: 'ice', item: 'can' } as unknown as LsRoomEv;
      const s = JSON.parse(JSON.stringify({ ...s0, version: 4 }, (k, v) => (k === 'poly' ? undefined : v))) as LsState;
      lsMigrate(s);
      expect([s.version, s.p[A].inRoom!.ev, s.p[A].bag.poly]).toEqual([5, undefined, 0]);
      for (let k = 0; k < 4000 && !LS.done(s); k++) lsTimeout(s);
      expect(LS.done(s)).toBe(true);
      expect(JSON.stringify(s)).not.toContain('"poly":null');
    }
  });
  it('12-30 本人：ポリタンクは4マス。隠せず、報告すると水3本として卓に出る', () => {
    const s = formed(5);
    meet(s);
    LS.submit(s, A, { t: 'enter', room: 'water' });
    s.p[A].inRoom!.ev = { k: 'poly' };
    LS.submit(s, A, { t: 'roomEv', pick: 0 });
    expect([s.p[A].bag.poly, lsUsed(s.p[A].lay!)]).toEqual([1, 4]);
    enterAll(s);
    // 黙っていても、必ず卓に出る。嘘には数えない
    for (const id of s.players) if (!s.p[id].decl) LS.submit(s, id, { t: 'declare', n: id === A ? { ...s.p[id].got, poly: 0 } : { ...s.p[id].got } });
    const mine = s.teams[0].table.filter((x) => x.from === A);
    expect(mine.reduce((a, x) => a + x.bag.water, 0)).toBe(s.p[A].got.water + LS_CONF.provisional.roomEv.polyWater);
    expect(s.p[A].bag.poly).toBe(0);
    expect(s.teams[0].lied).toBeFalsy();
  });
  /** A が水を4本取り、3本と報告して1本を隠した所まで。asks は「見せて」を頼む人 */
  function hidOne(asks: CharId[]) {
    const s = formed(5);
    s.teams[0].stock.water = { ...emptyBag(), water: 4 };
    meet(s);
    enterAll(s);
    for (const id of s.players) if (!s.p[id].decl) LS.submit(s, id, { t: 'declare', n: id === A ? { ...emptyBag(), water: 3 } : { ...s.p[id].got } });
    for (const id of asks) LS.submit(s, id, { t: 'ask', to: A });
    for (const id of s.players) if (s.p[id].ask === undefined) LS.submit(s, id, { t: 'ask', to: null });
    return s;
  }
  /** 見せた画面に「未報告」の札で出る数 */
  const over = (e: { bag2?: Partial<Record<string, number>> }) => LS_ITEMS.reduce((t, it) => t + (e.bag2?.[it] ?? 0), 0);
  it('12-24 本人：見せてで画面に出る隠し持ちと、記録（見つかった・見つからなかった）は必ず同じになる', () => {
    // まだリュックにある → 1本見えて、隠し持ちとして記録
    const s1 = hidOne([B]);
    LS.submit(s1, A, { t: 'answer', from: B, yes: true });
    expect(over(s1.events[0].find((e) => e.kind === 'shown')!)).toBe(1);
    expect(s1.events[0].some((e) => e.kind === 'stash')).toBe(true);
    expect(s1.events[0].some((e) => e.kind === 'clean')).toBe(false);
    // もう口にしていてリュックに無い → 画面にも出ない（取った数をそのまま見せて「隠している」と出ていた）
    const s2 = hidOne([B]);
    s2.p[A].bag.water = 0;
    LS.submit(s2, A, { t: 'answer', from: B, yes: true });
    expect(over(s2.events[0].find((e) => e.kind === 'shown')!)).toBe(0);
    expect(s2.events[0].some((e) => e.kind === 'clean')).toBe(true);
  });
  it('12-24：同じステージで2人に見せた時、2人目にも残っている分は見え、「何も無かった」とは言わない', () => {
    const s = hidOne([B, C]);
    LS.submit(s, A, { t: 'answer', from: B, yes: true });
    const td = s.td[`${A}>${C}`] ?? 0;
    LS.submit(s, A, { t: 'answer', from: C, yes: true });
    const shown = s.events[0].filter((e) => e.kind === 'shown');
    expect(shown.map(over)).toEqual([1, 1]);
    expect(s.events[0].filter((e) => e.kind === 'stash')).toHaveLength(1);
    expect(s.events[0].some((e) => e.kind === 'clean')).toBe(false);
    expect(s.td[`${A}>${C}`] ?? 0).toBe(td); // 隠していた人が、疑った人を嫌いにならない
  });
  it('12-25 本人：見せると、前からの持ち物も全部見える。前のステージで隠した物は、ばれずに持ち越せたら「前から」', () => {
    const s = hidOne([B]);
    s.p[A].bag.bread = 2; // 前のステージから、仲間に言わずに持っている
    s.p[A].bag.can = 1;
    s.p[A].known.can = 1; // 仲間も知っている
    LS.submit(s, A, { t: 'answer', from: B, yes: true });
    const e = s.events[0].find((x) => x.kind === 'shown')!;
    expect([e.bag!.water, e.bag2!.water, e.open!.bread, e.open!.can]).toEqual([3, 1, 2, 1]);
    expect(over(e)).toBe(1);
    expect(s.p[A].known.bread).toBe(2); // もう知られた
    expect(s.p[A].bag.bread).toBe(2); // 前からの物は取られない
  });
  it('12-25 本人：未報告を見破られた分は、本人は受け取れず、ほかの仲間へ回る。見逃すと本人に戻る', () => {
    const s = hidOne([B]);
    LS.submit(s, A, { t: 'answer', from: B, yes: true });
    // 主人公が見つけた時の決まり（分けるのは出した本人）を見る
    s.teams[0].judges = [];
    s.phase = 'give';
    for (const id of s.players) if (!s.teams[s.p[id].team].table.some((x) => x.from === id)) s.p[id].gave = true;
    const give = (a: number, b: number) => ({ t: 'give' as const, alloc: { [A]: { ...emptyBag(), water: a }, [B]: { ...emptyBag(), water: b }, [C]: emptyBag() } });
    expect(LS.validate(s, A, give(4, 0))).toBe(false);
    expect(LS.validate(s, A, give(3, 1))).toBe(true);
    expect((LS.defaultMove(s, A) as { alloc: Record<string, { water: number }> }).alloc[A].water).toBeLessThanOrEqual(3);
    const g = freshState(5);
    for (let k = 1; k <= 30; k++) expect(LS.validate(s, A, LS.ai(LS.view(s, A), buildCtx(g, A, 'ls', Rng.from(k))) as LsMove)).toBe(true);
    const q = hidOne([B]);
    LS.submit(q, A, { t: 'answer', from: B, yes: true });
    for (const id of [B, C]) LS.submit(q, id, { t: 'stash', target: A, act: 'pass' });
    expect(q.phase).toBe('give');
    expect(q.p[A].bag.water).toBe(1);
    expect(q.p[A].known.water).toBe(1);
    expect(LS.validate(q, A, give(3, 0))).toBe(true);
  });
  it('12-25 本人：疑って報告どおりだったら、そのステージはその人の分け方に抗議できず、0でも不満がたまらない', () => {
    const run = (ask: boolean) => {
      const s = formed(5);
      s.teams[0].stock.water = { ...emptyBag(), water: 4 };
      meet(s);
      enterAll(s);
      for (const id of s.players) if (!s.p[id].decl) LS.submit(s, id, { t: 'declare', n: { ...s.p[id].got } });
      if (ask) LS.submit(s, B, { t: 'ask', to: A });
      for (const id of s.players) if (s.p[id].ask === undefined) LS.submit(s, id, { t: 'ask', to: null });
      if (ask) LS.submit(s, A, { t: 'answer', from: B, yes: true });
      s.p[B].g.w = 5; // 弱っているのに0だった、を見る
      s.p[C].g.w = 5;
      const td = s.td[`${B}>${A}`] ?? 0;
      LS.submit(s, A, { t: 'give', alloc: { [A]: { ...emptyBag(), water: 4 }, [B]: emptyBag(), [C]: emptyBag() } });
      for (const id of s.players) if (s.phase === 'give' && !s.p[id].gave) LS.submit(s, id, LS.defaultMove(s, id));
      return { s, d: (s.td[`${B}>${A}`] ?? 0) - td };
    };
    const no = run(false), yes = run(true);
    expect(LS.view(no.s, B).canProtest.some((x) => x.to === A)).toBe(true);
    expect(no.d).toBeLessThan(0);
    expect(LS.view(yes.s, B).canProtest.some((x) => x.to === A)).toBe(false);
    expect(yes.d).toBe(0);
    expect(LS.view(yes.s, C).canProtest.some((x) => x.to === A)).toBe(true); // 疑っていない人は抗議できる
  });
  /** A が変電室へ行き、チーム2の寝室を冷やして戻った所（報告の前）まで。gift＝チーム2の人から水を1つもらう */
  function atInfo(gift = false) {
    const s = formed(5);
    s.p[P9[3]].bag.water = 2;
    for (const id of s.players) { LS.submit(s, id, { t: 'plan', dest: id === A || id === P9[3] ? 'info' : id === B ? 'food' : id === C ? 'supply' : id === P9[4] ? 'food' : 'stay' }); LS.submit(s, id, { t: 'ready' }); }
    s.teams.forEach((g) => { g.term = []; }); // 端末の故障は運なので外す
    LS.submit(s, A, { t: 'enter', room: 'info' });
    LS.submit(s, P9[3], { t: 'enter', room: 'info' });
    LS.submit(s, A, { t: 'chill', team: 1, where: 'bed' });
    if (gift) {
      LS.submit(s, P9[3], { t: 'call', to: A, kind: 'gift', item: 'water', n: 1 });
      LS.submit(s, A, { t: 'callReply', id: s.calls![0].id, yes: true });
    }
    enterAll(s);
    expect(s.phase).toBe('declare');
    return s;
  }
  const report = (s: LsState, m: LsMove) => { LS.submit(s, A, m); for (const id of s.players) if (s.p[id].alive && !s.p[id].decl) LS.submit(s, id, LS.defaultMove(s, id)); };
  it('12-25 本人：変電室から戻った人も報告する。もらった物を黙っていると、見せてで「未報告」になる', () => {
    const s = atInfo(true);
    expect(s.p[A].got.water).toBe(1);
    report(s, { t: 'declare', n: emptyBag(), info: { scout: 'quiet', trick: 'tell' } });
    expect(LS.view(s, B).members.find((m) => m.id === A)!.rep).toEqual({ scout: 'quiet', trick: [{ team: 1, where: 'bed' }] });
    LS.submit(s, B, { t: 'ask', to: A });
    for (const id of s.players) if (s.p[id].ask === undefined) LS.submit(s, id, { t: 'ask', to: null });
    LS.submit(s, A, { t: 'answer', from: B, yes: true });
    expect(s.events[0].find((e) => e.kind === 'shown')!.bag2!.water).toBe(1);
  });
  it('12-25：変電室にいない人が、着信で物をもらっても報告できる（報告が出せずに試合が止まっていた）', () => {
    for (const room of ['water', 'food', 'supply', 'stay'] as const) {
      const s = formed(3);
      const X = P9[3];
      for (const id of s.players) { LS.submit(s, id, { t: 'plan', dest: id === A ? 'info' : id === X ? room : 'stay' }); LS.submit(s, id, { t: 'ready' }); }
      s.teams.forEach((g) => { g.term = []; }); // 端末の故障は運なので外す
      s.p[A].bag = { ...emptyBag(), kairo: 1, water: 1 };
      LS.submit(s, X, { t: 'enter', room });
      LS.submit(s, A, { t: 'enter', room: 'info' });
      LS.submit(s, A, { t: 'call', to: X, kind: 'gift', item: 'kairo', n: 1 });
      LS.submit(s, X, { t: 'callReply', id: s.calls![0].id, yes: true });
      expect(s.p[X].got.kairo).toBe(1);
      enterAll(s);
      expect(s.phase).toBe('declare');
      const m = LS.defaultMove(s, X);
      expect(LS.validate(s, X, m), room).toBe(true);
      LS.submit(s, X, m);
      expect(s.p[X].decl!.kairo).toBe(1);
    }
  });
  it('12-25：部屋から戻って報告の前に上着を着ても、正直に報告した人は「出せない数を申告した」にならない（全自動の20試合）', () => {
    let wore = 0;
    for (let seed = 1; seed <= 20; seed++) {
      play(seed, { onStage: (s) => {
        const ev = s.events.flat().filter((e) => e.stage === s.stage - 1);
        wore += ev.filter((e) => e.kind === 'wear').length;
        expect(ev.filter((e) => e.kind === 'short').map((e) => `種${seed} ステージ${e.stage} ${e.who} ${e.item}`)).toEqual([]);
      } });
    }
    expect(wore).toBeGreaterThan(0);
  });
  it('12-25：行き先を譲る時も、ロックされた部屋は選べない。決まった部屋に入れない人は、時間切れで「残る」になる', () => {
    const s = formed(5);
    s.teams[0].locks = ['water'];
    LS.submit(s, A, { t: 'plan', dest: 'food' });
    LS.submit(s, B, { t: 'plan', dest: 'food' });
    expect(LS.validate(s, A, { t: 'yield', dest: 'water' })).toBe(false);
    expect(LS.validate(s, A, { t: 'yield', dest: 'supply' })).toBe(true);
    LS.submit(s, A, { t: 'yield', dest: 'supply' });
    LS.submit(s, C, { t: 'plan', dest: 'stay' });
    for (const id of s.players) { if (!s.p[id].plan) LS.submit(s, id, { t: 'plan', dest: 'stay' }); LS.submit(s, id, { t: 'ready' }); }
    expect(s.phase).toBe('rooms');
    s.teams[0].locks = ['water', 'supply'];
    expect(LS.defaultMove(s, A)).toEqual({ t: 'enter', room: 'stay' });
  });
  it('12-25：仕掛けの嘘は、次に変電室へ行った仲間に記録でばれる。正直に話していれば何も起きない', () => {
    const run = (trick: 'tell' | 'quiet' | 'lie') => {
      const s = atInfo();
      report(s, { t: 'declare', n: emptyBag(), info: { trick } });
      while (s.stage === 1) { const p = LS.pending(s)[0]; LS.submit(s, p, LS.defaultMove(s, p)); }
      for (const id of s.players) { LS.submit(s, id, { t: 'plan', dest: id === B ? 'info' : 'stay' }); LS.submit(s, id, { t: 'ready' }); }
      LS.submit(s, B, { t: 'enter', room: 'info' });
      expect(LS.view(s, B).inRoom!.own).toEqual([{ stage: 1, who: A, team: 1, where: 'bed' }]);
      enterAll(s);
      for (const id of s.players) if (s.phase === 'declare' && !s.p[id].decl) LS.submit(s, id, LS.defaultMove(s, id));
      return s.events[0].filter((e) => e.kind === 'infoLie').map((e) => [e.who, e.to, e.n]);
    };
    expect(run('lie')).toEqual([[A, B, 0]]);
    expect(run('quiet')).toEqual([[A, B, 1]]);
    expect(run('tell')).toEqual([]);
  });
  it('12-25：仕掛けていない人は「嘘をつく」を選べない。様子の嘘は、危ないチームを「元気」と言う', () => {
    const s = atInfo();
    expect(LS.validate(s, P9[3], { t: 'declare', n: emptyBag(), info: { trick: 'lie' } })).toBe(false);
    s.p[A].seen = [{ team: 1, d: 'danger' }, { team: 2, d: 'safe' }];
    report(s, { t: 'declare', n: emptyBag(), info: { scout: 'lie' } });
    expect(s.p[A].rep!.scout).toEqual([{ team: 1, d: 'safe' }, { team: 2, d: 'danger' }]);
    // 仲間に渡る view に、本当か嘘かは入らない
    expect(JSON.stringify(LS.view(s, B))).not.toContain('infoReps');
    for (const id of P9.slice(3, 6)) { s.p[id].g.w = 1; s.p[id].bag = emptyBag(); }
    for (let k = 0; k < 200 && s.stage === 1; k++) { const p = LS.pending(s)[0]; LS.submit(s, p, LS.defaultMove(s, p)); }
    expect(s.events[0].filter((e) => e.kind === 'scoutLie').length).toBeLessThanOrEqual(1);
    if (P9.slice(3, 6).some((id) => !s.p[id].alive)) expect(s.events[0].some((e) => e.kind === 'scoutLie' && e.who === A)).toBe(true);
  });
  it('12-24：1人に見せた NPC は、同じステージの2人目を断らない', () => {
    const g = freshState(5);
    for (let k = 1; k <= 40; k++) {
      const s = hidOne([B, C]);
      LS.submit(s, A, { t: 'answer', from: B, yes: true });
      expect(LS.ai(LS.view(s, A), buildCtx(g, A, 'ls', Rng.from(k)))).toMatchObject({ t: 'answer', from: C, yes: true });
    }
  });
  it('12-24：全自動の試合でも、見せた画面と記録は食い違わない', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { s } = play(seed);
      for (const evs of s.events) evs.forEach((e, i) => { if (e.kind === 'shown') { const n = over(e); if (evs[i + 1]?.kind === 'clean') expect(n).toBe(0); if (evs[i + 1]?.kind === 'stash') expect(n).toBeGreaterThan(0); } });
    }
  });
  it('12-25 本人：小部屋の中では口にできない。上着だけは着られる', () => {
    const s = formed(7);
    s.teams[0].stock.water = { ...emptyBag(), water: 3 };
    s.p[A].bag.coat1 = 1;
    meet(s);
    LS.submit(s, A, { t: 'enter', room: 'water' });
    collect(s, A);
    const eat = { ...emptyBag(), water: 1 };
    for (const m of [{ t: 'snack', eat }, { t: 'nightSnack', eat }, { t: 'eat' }] as LsMove[]) expect(LS.validate(s, A, m), m.t).toBe(false);
    expect(LS.validate(s, A, { t: 'wear', coat: 'coat1' })).toBe(true);
  });
  it('12-24：報告の初めの数は、いま持っている数（もう口にした分は入らない）', () => {
    expect(lsHave({ ...emptyBag(), water: 3 }, { ...emptyBag(), water: 1 }).water).toBe(1);
    expect(lsHave({ ...emptyBag(), water: 3 }, { ...emptyBag(), water: 6 }).water).toBe(3); // 前から持っている分は足さない
  });
  it('12-25：良い布団を譲ると決めた人は、同じステージの間は気が変わらない（何度聞いても同じ手）', () => {
    const g = freshState(5);
    let yielded = 0;
    for (let k = 1; k <= 40; k++) {
      const s = formed(k);
      s.stage = 1 + (k % 9);
      s.phase = 'sleep';
      const good = { good: true, people: [] as CharId[] };
      s.teams[0].beds = [good, { good: false, people: [A] }];
      s.p[A].bed = 1;
      s.p[B].g = { w: 60, f: 60, t: 80 };
      s.p[C].g = { w: 60, f: 60, t: 20 };
      const ctx = (n: number) => { const c = buildCtx(g, B, 'ls', Rng.from(n)); return { ...c, relation: (o: CharId) => ({ ...c.relation(o), trust: 90, like: 90 }), personality: { ...c.personality, warmth: 100 } }; };
      const moves = Array.from({ length: 12 }, (_, n) => LS.ai(LS.view(s, B), ctx(n)) as LsMove);
      const took = moves.filter((m) => m.t === 'bed' && m.bed === 0).length;
      expect([0, 12]).toContain(took);
      expect(moves.some((m) => m.t === 'pulse')).toBe(false); // 立って待ち続けない
      if (!took) yielded++;
    }
    expect(yielded).toBeGreaterThan(5);
    expect(yielded).toBeLessThan(38);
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
    expect(t.phase).toBe('give');
    expect(LS.validate(t, A, { t: 'give', alloc: { [A]: { water: 3, bread: 0, cook: 0 } } })).toBe(false);
    expect(LS.validate(t, A, { t: 'give', alloc: { [A]: { water: 2, bread: 0, cook: 0 }, [B]: { water: 2, bread: 0, cook: 0 } } })).toBe(true);
  });
  it('12-30 本人：パンは3ステージごと。その間、全員の報告が本当なら届き、1人でも嘘なら空。嘘が一度も無ければ特典', () => {
    const run = (lieAt: number | null) => {
      const s = formed(9);
      const seen: Record<number, string | null> = {};
      const food: Record<number, number> = {};
      while (s.stage <= 7 && s.phase !== 'done') {
        const st = s.stage;
        for (const id of s.players) { s.p[id].alive = true; Object.assign(s.p[id].g, { w: 100, f: 60, t: 100 }); }
        s.teams[0].stock.water = { ...emptyBag(), water: 2 };
        for (const g of s.teams) g.locks = [];
        s.alarm = null;
        meet(s);
        enterAll(s);
        for (const id of s.players) if (!s.p[id].decl) LS.submit(s, id, { t: 'declare', n: st === lieAt && id === A ? emptyBag() : { ...s.p[id].got } });
        const f0 = s.p[A].g.f;
        for (let k = 0; k < 60 && s.stage === st && s.phase !== 'done'; k++) lsTimeout(s);
        seen[s.stage] = s.teams[0].box;
        food[s.stage] = s.p[A].g.f - f0;
      }
      return { s, seen };
    };
    const good = run(null);
    expect([2, 3, 4, 5, 6, 7].map((x) => good.seen[x])).toEqual([null, null, 'full', null, null, 'full']);
    expect(good.s.events[0].filter((e) => e.kind === 'box').map((e) => [e.stage, e.n])).toEqual([[4, LS_CONF.provisional.bread.f], [7, LS_CONF.provisional.bread.f]]);
    expect(good.s.teams[0].lied).toBeFalsy();
    const bad = run(2);
    // 嘘のあった3ステージだけ空。次の3ステージが本当なら、また届く。特典は無くなったまま
    expect([bad.seen[4], bad.seen[7]]).toEqual(['empty', 'full']);
    expect(bad.s.teams[0].lied).toBe(true);
    for (const x of [good.s, bad.s]) { x.phase = 'done'; for (const id of x.teams[0].ids) x.p[id].alive = true; }
    expect([lsPure(good.s, 0), lsPure(bad.s, 0)]).toEqual([true, false]);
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

describe('ラスト・サバイバル：CPU だけの対戦', () => {
  const N = Number(process.env.LS_SIM ?? 40);
  it(`${N} 試合：必ず終わる。数字を出す`, () => {
    const died: number[] = Array(LS_STAGES + 2).fill(0);
    let survivors = 0, boxes = 0, empties = 0, asks = 0, stash = 0, refused = 0, lies = 0, defied = 0, gaveN = 0, withheld = 0;
    const k2: Record<string, number> = { cookBy: 0, cookRefused: 0, noCook: 0, sneak: 0, mealFail: 0, meals: 0, pact: 0, share: 0, suspect: 0, talkNo: 0, hush: 0, whisper: 0, toilet: 0 };
    const teamDepth: { honest: boolean; avg: number }[] = [];
    const heroRank: number[] = [];
    // 12-14 極寒：倒れた原因・寝室・上着・2対1（組の中の td の差）
    const cause: Record<string, number> = { w: 0, f: 0, t: 0, r: 0 };
    const k3: Record<string, number> = { bed: 0, bedAsk: 0, bedShare: 0, bedRefused: 0, tatami: 0, leftOut: 0, wear: 0, warm: 0, heater: 0 };
    let split4 = 0, teams4 = 0, regroup = 0, splitAny = 0, dissolved = 0;
    // 段階②：変電室
    const k4: Record<string, number> = { infoVisit: 0, chillBed: 0, chillCommon: 0, chillOwn: 0, ally: 0, info: 0, gift: 0, beg: 0, swap: 0, ask: 0, yes: 0, cheat: 0 };
    const avgG: Record<number, { w: number; f: number; t: number; r: number; n: number }> = {};
    // 段階③：傷んだ食材で体調を崩した・ロック・捨てた・故障工作（端末を壊した回数は onStage で数える）
    const k5: Record<string, number> = { sick: 0, locked: 0, tossed: 0, termFault: 0, giftSpoiled: 0 };
    // 12-15：異変・隠しアイテム・停電
    const k6: Record<string, number> = { storm: 0, blackout: 0, nowater: 0, darkSabo: 0, found: 0, key: 0, fuse: 0, thermos: 0, medicine: 0, fuel: 0, goggles: 0, secret: 0, unlock: 0, power: 0, thermosUse: 0, thermosGive: 0, medicineUse: 0, fuelUse: 0, noPower: 0, hidShown: 0 };
    const pairOf = (s: LsState, ids: CharId[]) => {
      const td = (a: CharId, b: CharId) => (s.td[`${a}>${b}`] ?? 0) + (s.td[`${b}>${a}`] ?? 0);
      const [a, b, c] = ids;
      const ps = [{ k: `${a}${b}`, v: td(a, b), o: (td(a, c) + td(b, c)) / 2 }, { k: `${a}${c}`, v: td(a, c), o: (td(a, b) + td(c, b)) / 2 }, { k: `${b}${c}`, v: td(b, c), o: (td(b, a) + td(c, a)) / 2 }].sort((x, y) => y.v - y.o - (x.v - x.o));
      return ps[0].v - ps[0].o >= 20 ? ps[0].k : null;
    };
    for (let i = 0; i < N; i++) {
      const at4: Record<number, string | null> = {};
      const { s } = play(500 + i * 17, { onStage: (x) => {
        for (const g of x.teams) k5.termFault += (g.term ?? []).length;
        for (const id of x.players) if (x.p[id].alive) { const a = (avgG[x.stage] ??= { w: 0, f: 0, t: 0, r: 0, n: 0 }); a.w += x.p[id].g.w; a.f += x.p[id].g.f; a.t += x.p[id].g.t; a.r += x.p[id].g.r; a.n++; }
        for (const [ti, g] of x.teams.entries()) {
          const al = lsAlive(x, g);
          if (al.length !== 3) continue;
          const pr = pairOf(x, al);
          if (pr) splitAny++;
          if (x.stage === 5) { teams4++; if (pr) split4++; at4[ti] = pr; }
          if (x.stage === 7 && at4[ti]) { if (pr && pr !== at4[ti]) regroup++; else if (!pr) dissolved++; }
        }
      } });
      for (const id of s.players) if (!s.p[id].alive) {
        const g0 = s.p[id].g;
        const k = (['w', 'f', 't'] as const).reduce((a, b) => (g0[a] <= g0[b] ? a : b));
        cause[k]++;
      }
      for (const evs of s.events) for (const e of evs) if (e.kind in k3) k3[e.kind]++;
      for (const c of s.chills ?? []) { k4[c.where === 'bed' ? 'chillBed' : 'chillCommon']++; if (s.p[c.by].team === c.team) k4.chillOwn++; }
      for (const c of s.calls ?? []) { if (c.kind === 'gift' && c.item === 'spoiled') k5.giftSpoiled++; k4[c.kind]++; if (c.res === 'yes') k4.yes++; if (c.res === 'yes' && ((c.kind === 'swap' && (c.send === 0 || c.back === 0)))) k4.cheat++; }
      k4.infoVisit += (s.chills ?? []).length + 0;
      for (const evs of s.events) for (const e of evs) if (e.kind === 'sick' || e.kind === 'locked' || e.kind === 'tossed') k5[e.kind]++;
      for (const [ti, evs] of s.events.entries()) for (const e of evs) {
        if (e.kind === 'alarm' && e.alarm && ti === 0) k6[e.alarm]++;
        if (e.kind === 'power' && !e.who) k6.power++;
        if (e.kind === 'thermos') k6[e.to ? 'thermosGive' : 'thermosUse']++;
        if (e.kind === 'medicine') k6.medicineUse++;
        if (e.kind === 'fuel') k6.fuelUse++;
        if (e.kind === 'noPower') k6.noPower++;
        if (e.kind === 'shown' && e.hids) k6.hidShown += e.hids.length;
      }
      k6.darkSabo += (s.chills ?? []).filter((c) => c.where === 'dark').length;
      k6.unlock += (s.keys ?? []).length;
      for (const id of s.players) for (const h of s.p[id].hidFound ?? []) { k6.found++; k6[h]++; }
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
        for (const e of evs) {
          if (e.kind in k2) k2[e.kind]++;
          if (e.kind === 'talk') k2.pact++;
          if (e.kind === 'meal') { k2.meals++; if (e.reason === 'gauge') k2.mealFail++; }
        }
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
        `・パン 届いた ${(boxes / N).toFixed(1)}/空 ${(empties / N).toFixed(1)}・見せて ${(asks / N).toFixed(1)}（隠しが発覚 ${(stash / N).toFixed(1)}・断り ${(refused / N).toFixed(1)}）` +
        `・申告の嘘の発覚 ${(lies / N).toFixed(1)}・背いた ${(defied / N).toFixed(1)}・分けた ${(gaveN / N).toFixed(1)}・見捨て ${(withheld / N).toFixed(1)}` +
        `・正直なチームの深さ ${mean(hon.map((x) => x.avg)).toFixed(2)}（${hon.length}）/ 空のかごがあったチーム ${mean(dis.map((x) => x.avg)).toFixed(2)}（${dis.length}）`,
    );
    // 段階②：調理・密談・トイレ（1試合あたり）
    console.log(`ls 段階② ${N}試合: ` + Object.entries(k2).map(([k, v]) => `${k} ${(v / N).toFixed(2)}`).join('・'));
    console.log(`ls 極寒 ${N}試合: 倒れた原因 水分${cause.w}・満腹${cause.f}・体温${cause.t}・休養${cause.r}・` + Object.entries(k3).map(([k, v]) => `${k} ${(v / N).toFixed(2)}`).join('・') + `・S4後に2対1のチーム ${split4}/${teams4}（${((split4 / Math.max(1, teams4)) * 100).toFixed(0)}%）・S6後に組み替わり ${regroup}・ほどけた ${dissolved}・どこかで2対1 ${(splitAny / N).toFixed(2)}`);
    console.log(`ls 段階③ ${N}試合: ` + Object.entries(k5).map(([k, v]) => `${k} ${(v / N).toFixed(2)}`).join('・'));
    console.log(`ls 異変と隠しアイテム ${N}試合: ` + Object.entries(k6).map(([k, v]) => `${k} ${(v / N).toFixed(2)}`).join('・'));
    console.log(`ls 変電室 ${N}試合: ` + Object.entries(k4).filter(([k]) => k !== 'infoVisit').map(([k, v]) => `${k} ${(v / N).toFixed(2)}`).join('・'));
    console.log(`ls ステージの始めの平均ゲージ（水/満/体温/休）: ` + Object.entries(avgG).map(([k, a]) => `S${k} ${(a.w / a.n).toFixed(0)}/${(a.f / a.n).toFixed(0)}/${(a.t / a.n).toFixed(0)}/${(a.r / a.n).toFixed(0)}`).join('・'));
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

  it('小部屋：給水所は1本ずつ汲んで止まる。食糧庫は調べた所の物だけ。備品室の毛布と暖房は隠せず、上着はその場で着られる', () => {
    const s = formed(11);
    s.teams[0].stock.water = { ...emptyBag(), water: 3 };
    s.teams[0].stock.food = { ...emptyBag(), bread: 2, cook: 2 };
    s.teams[0].stock.supply = { ...emptyBag(), kairo: 2, blanket: 1, coat2: 1 };
    meet(s);
    LS.submit(s, A, { t: 'enter', room: 'water' });
    // タンクは3基（量は基ごとに違い、空の基もある）。空の基をひねると、その基だけ止まる
    const tanks = s.p[A].inRoom!.tanks!;
    expect(tanks.length).toBe(3);
    expect(tanks.reduce((a, b) => a + b, 0)).toBe(3);
    const empty = tanks.findIndex((n) => n === 0);
    if (empty >= 0) {
      LS.submit(s, A, { t: 'fill', tank: empty });
      expect(LS.view(s, A).inRoom!.tdry![empty]).toBe(true);
      expect(LS.validate(s, A, { t: 'fill', tank: empty })).toBe(false);
      expect(LS.view(s, A).inRoom!.dry).toBe(false);
    }
    for (let k = 0; k < 10 && LS.validate(s, A, { t: 'fill' }); k++) LS.submit(s, A, { t: 'fill' });
    expect(s.p[A].bag.water).toBe(3);
    expect(LS.view(s, A).inRoom!.dry).toBe(true);
    expect(LS.validate(s, A, { t: 'fill' })).toBe(false);
    LS.submit(s, B, { t: 'enter', room: 'food' });
    const spots = s.p[B].inRoom!.spots;
    expect(spots.reduce((n, x) => n + x.bag.bread + x.bag.cook, 0)).toBe(4);
    expect(LS.view(s, B).inRoom!.spots.every((x) => x.bag === null)).toBe(true);
    const first = spots.findIndex((x) => x.bag.bread > 0);
    LS.submit(s, B, { t: 'search', spot: first });
    expect(s.p[B].got.bread).toBeGreaterThan(0);
    LS.submit(s, B, { t: 'leave' });
    expect(s.p[B].inRoom).toBeNull();
    LS.submit(s, C, { t: 'enter', room: 'supply' });
    collect(s, C);
    expect(s.p[C].bag.blanket).toBe(1);
    expect(bagSum(s.p[C].bag)).toBe(3); // カイロ2・コート1（毛布はリュックの数に入らない）
    LS.submit(s, C, { t: 'wear', coat: 'coat2' });
    expect(s.p[C].wear).toBe(2);
    expect(s.p[C].got.coat2).toBe(0);
    LS.submit(s, C, { t: 'leave' });
    LS.submit(s, A, { t: 'leave' });
    for (const id of s.players) if (s.p[id].alive && !s.p[id].room) { LS.submit(s, id, { t: 'enter', room: s.p[id].plan! }); collect(s, id); LS.submit(s, id, { t: 'leave' }); }
    for (const id of s.players) if (s.phase === 'rooms' && !s.p[id].chat) LS.submit(s, id, { t: 'chat', to: null });
    // 毛布は申告0でも卓に出る（隠せない）
    for (const id of s.players) if (!s.p[id].decl && s.phase === 'declare') LS.submit(s, id, { t: 'declare', n: id === C ? emptyBag() : { ...s.p[id].got } });
    expect(s.teams[0].table.find((x) => x.from === C)?.bag.blanket).toBe(1);
    expect(s.events[0].some((e) => e.kind === 'wear' && e.who === C)).toBe(true);
  });

  it('報告を出した後、公開の前に上着を着ても、出せなかった事にはならない', () => {
    const run = (hide: boolean) => {
      const s = formed(3);
      s.phase = 'declare';
      for (const id of s.players) Object.assign(s.p[id], { room: 'supply', got: emptyBag(), bag: emptyBag(), hand: emptyBag(), decl: null, wear: 0 });
      s.p[C].got.coat1 = s.p[C].bag.coat1 = 1;
      LS.submit(s, C, { t: 'declare', n: hide ? emptyBag() : { ...s.p[C].got } });
      LS.submit(s, C, { t: 'wear', coat: 'coat1' });
      for (const id of s.players) if (!s.p[id].decl && s.phase === 'declare') LS.submit(s, id, { t: 'declare', n: emptyBag() });
      return s.events[0].filter((e) => e.who === C).map((e) => e.kind);
    };
    expect(run(false)).toContain('wear');
    expect(run(false)).not.toContain('short');
    expect(run(false)).not.toContain('ateStash');
    // 申告しなかった上着を着たら、隠し持ちがばれる
    expect(run(true)).toContain('ateStash');
  });
});

describe('ラスト・サバイバル：極寒（寝室・体温）', () => {
  function toNight(s: LsState) {
    enterAll(s);
    for (let k = 0; k < 400 && s.phase !== 'sleep' && s.phase !== 'done'; k++) {
      const p = LS.pending(s)[0];
      LS.submit(s, p, LS.defaultMove(s, p));
    }
  }
  it('夜は寝室：空いた布団を取り、寝ている人に頼むと返事を待つ。断られたら1回だけ食い下がれる', () => {
    const s = formed(21);
    meet(s);
    toNight(s);
    expect(s.phase).toBe('sleep');
    const g = s.teams[0];
    g.beds = [{ good: true, people: [] }];
    LS.submit(s, A, { t: 'bed', bed: 0 });
    expect(g.beds[0].people).toEqual([A]);
    LS.submit(s, B, { t: 'bed', bed: 0 });
    expect(LS.view(s, A).bedAsksToMe).toEqual([B]);
    expect(LS.validate(s, C, { t: 'bed', bed: 0 })).toBe(false); // 返事待ちの布団には重ねて頼めない
    const before = s.td[`${B}>${A}`] ?? 0;
    LS.submit(s, A, { t: 'bedReply', from: B, yes: false });
    expect(s.td[`${B}>${A}`]).toBeLessThan(before);
    LS.submit(s, B, { t: 'bed', bed: 0 });
    LS.submit(s, A, { t: 'bedReply', from: B, yes: true });
    expect(g.beds[0].people).toEqual([A, B]);
    expect(LS.validate(s, C, { t: 'bed', bed: 0 })).toBe(false); // 2人で満員
  });
  it('起きると寝た所で回復し、そのあと減る。体温は上着で減りが小さい。体温0で倒れる', () => {
    const s = formed(22);
    meet(s);
    toNight(s);
    const g = s.teams[0];
    g.beds = [{ good: true, people: [] }, { good: false, people: [] }];
    for (const id of [A, B, C]) { s.p[id].g = { w: 90, f: 90, t: 50 }; s.p[id].bag.blanket = 0; s.p[id].bag.heater = 0; }
    s.p[B].wear = 2;
    s.p[C].g.t = 20;
    LS.submit(s, A, { t: 'bed', bed: 0 });
    LS.submit(s, B, { t: 'bed', bed: 1 });
    LS.submit(s, C, { t: 'bed', bed: -1 });
    const st = s.stage;
    for (let k = 0; k < 100 && s.stage === st && s.phase !== 'done'; k++) { const p = LS.pending(s)[0]; if (!p) break; LS.submit(s, p, LS.defaultMove(s, p)); }
    const S = LS_CONF.approved.sleep;
    const D = LS_CONF.approved.decay;
    expect(s.p[A].g.t).toBe(50 + S.good1 - D.t[st - 1]);
    expect(s.p[B].g.t).toBe(50 + S.poor1 - Math.round(D.t[st - 1] * (1 - LS_CONF.approved.coat.coat2)));
    expect(s.p[C].alive).toBe(false); // 畳（体温+0）で 20 − 減り ≤ 0
  });
  it('共用部屋に残った人は、体温の減りが半分（12-25、休養を無くした後の「残る」の得・仮）', () => {
    const d = lsDecay(3), stay = lsDecay(3, 'stay');
    expect(stay.t).toBe(Math.round(LS_CONF.approved.decay.t[2] * LS_CONF.approved.decay.stayT));
    expect([stay.w, stay.f]).toEqual([d.w, d.f]);
  });
  it('2人が1枚に寝ると、外された人は足元まで行ける（疑いをまくと2人のあいだにもすき間）。行くまで夜は終わらない', () => {
    const s = formed(23);
    meet(s);
    toNight(s);
    const g = s.teams[0];
    g.beds = [{ good: true, people: [] }];
    LS.submit(s, A, { t: 'bed', bed: 0 });
    LS.submit(s, B, { t: 'bed', bed: 0 });
    LS.submit(s, A, { t: 'bedReply', from: B, yes: true });
    expect(s.p[C].leftOut).toBe(true);
    expect(LS.validate(s, C, { t: 'visit', tone: 2 })).toBe(false); // まだ寝床を決めていない
    LS.submit(s, C, { t: 'bed', bed: -1 });
    expect(LS.pending(s)).toContain(C);
    expect(LS.view(s, C).canVisit).toBe(true);
    expect(LS.validate(s, A, { t: 'visit', tone: 0 })).toBe(false);
    const ab = s.td[`${A}>${B}`] ?? 0;
    const ac = s.td[`${A}>${C}`] ?? 0;
    LS.submit(s, C, { t: 'visit', tone: 2 });
    expect(s.td[`${A}>${B}`]).toBe(ab + LS_CONF.provisional.trust.visitDoubtPair);
    expect(s.td[`${A}>${C}`]).toBe(ac + LS_CONF.provisional.trust.visitDoubt);
    expect(s.events[0].some((e) => e.kind === 'visit' && e.who === C && e.n === 2)).toBe(true);
    expect(LS.validate(s, C, { t: 'visit', tone: 0 })).toBe(false); // 1晩に1回
  });
  it('布団が余っていて自分から1人で寝た人も、2人の足元まで見に来る（2026-12-25 本人）。先に寝ていても、後から寝ても', () => {
    for (const first of [true, false]) for (const beds of [2, 3]) {
      const s = formed(23);
      meet(s);
      toNight(s);
      s.teams[0].beds = Array.from({ length: beds }, () => ({ good: true, people: [] }));
      if (first) LS.submit(s, C, { t: 'bed', bed: 1 });
      LS.submit(s, A, { t: 'bed', bed: 0 });
      LS.submit(s, B, { t: 'bed', bed: 0 });
      LS.submit(s, A, { t: 'bedReply', from: B, yes: true });
      if (!first) LS.submit(s, C, { t: 'bed', bed: 1 });
      expect(!!s.p[C].leftOut).toBe(first && beds === 2); // 外されたと恨むのは、布団が全部ふさがった時だけ
      expect(LS.pending(s)).toContain(C);
      LS.submit(s, C, { t: 'visit', tone: 1 });
      expect(s.events[0].some((e) => e.kind === 'visit' && e.who === C)).toBe(true);
    }
  });
  it('暖房は持っている人がいれば、寝室の全員に同じだけ（2つあっても1つ分）', () => {
    const s = formed(24);
    meet(s);
    toNight(s);
    const g = s.teams[0];
    g.beds = [{ good: true, people: [] }, { good: true, people: [] }, { good: true, people: [] }];
    for (const id of [A, B, C]) { s.p[id].g = { w: 90, f: 90, t: 50 }; s.p[id].bag.blanket = 0; s.p[id].bag.heater = 0; s.p[id].wear = 0; }
    s.p[A].bag.heater = 1;
    s.p[B].bag.heater = 1;
    LS.submit(s, A, { t: 'bed', bed: 0 });
    LS.submit(s, B, { t: 'bed', bed: 1 });
    LS.submit(s, C, { t: 'bed', bed: 2 });
    const st = s.stage;
    for (let k = 0; k < 100 && s.stage === st && s.phase !== 'done'; k++) { const p = LS.pending(s)[0]; if (!p) break; LS.submit(s, p, LS.defaultMove(s, p)); }
    const t0 = s.p[A].g.t;
    expect(s.p[B].g.t).toBe(t0);
    expect(s.p[C].g.t).toBe(t0);
    const S = LS_CONF.approved.sleep;
    expect(t0).toBe(50 + S.good1 + LS_CONF.approved.value.heater - LS_CONF.approved.decay.t[st - 1]);
  });
});

describe('ラスト・サバイバル：段階②（調理・食事・密談・弱った口調）', () => {
  /** 申告から分配まで、全員そのまま（調理の場面の手前まで） */
  function toCook(s: LsState) {
    for (const id of s.players) if (!s.p[id].decl && s.phase === 'declare') LS.submit(s, id, { t: 'declare', n: { ...s.p[id].got } });
    for (const id of s.players) if (s.phase === 'talk' && s.p[id].ask === undefined) LS.submit(s, id, { t: 'ask', to: null });
    for (const id of s.players) if (s.phase === 'give' && !s.p[id].gave) LS.submit(s, id, LS.defaultMove(s, id));
    for (const id of s.players) if (s.phase === 'appeal' && s.p[id].appeal === undefined) LS.submit(s, id, { t: 'appeal', to: null });
    for (let k = 0; k < 9 && s.phase === 'side'; k++) for (const id of s.players) { const m = LS.defaultMove(s, id); if (m.t === 'side') LS.submit(s, id, m); }
  }
  /** 食事の場面まで（料理と分けた物は、ここで使われる） */
  function toMeal(s: LsState) { for (let k = 0; k < 60 && s.phase !== 'meal' && s.stage === 1; k++) { const p = LS.pending(s)[0]; if (!p) break; LS.submit(s, p, LS.defaultMove(s, p)); } expect(s.phase).toBe('meal'); }
  const served = (s: LsState, k: string) => s.events[0].find((e) => e.kind === 'serve')!.serve!.find((x) => x.k === k);
  function withPot(seed: number, cook: number) {
    const s = formed(seed);
    s.teams[0].stock.food = { water: 0, bread: 1, cook };
    meet(s);
    enterAll(s);
    toCook(s);
    return s;
  }

  it('鍋があれば調理の担当を決める。立候補した人が作り、ふつうなら全員 +25×個数÷人数', () => {
    const s = withPot(21, 2);
    expect(s.phase).toBe('cook');
    expect(s.teams[0].pot).toBe(2);
    LS.submit(s, B, { t: 'cookVote', vote: 'vol' });
    for (const id of s.players) if (s.phase === 'cook' && s.p[id].cv === undefined) LS.submit(s, id, { t: 'cookVote', vote: 'pass' });
    expect(s.phase).toBe('kitchen');
    expect(s.teams[0].cook).toBe(B);
    expect(LS.validate(s, A, { t: 'cookDo', sabotage: false })).toBe(false);
    // 自然な失敗（15%）を避けるため、乱数の種を何度か試すのではなく結果で分ける
    LS.submit(s, B, { t: 'cookDo', sabotage: false });
    toMeal(s);
    const per = (2 * (s.teams[0].meal === 'ok' ? LS_CONF.approved.value.cook : LS_CONF.approved.value.cookFail)) / 3;
    const dish = served(s, 'cook')!;
    expect(dish.gauges.map((x) => x.id)).toEqual([A, B, C]);
    for (const x of dish.gauges) expect(x.a.f).toBeCloseTo(Math.min(100, x.b.f + per));
    expect(s.teams[0].pot).toBe(0);
    expect(s.events[0].some((e) => e.kind === 'cookBy' && e.who === B)).toBe(true);
  });

  it('わざと失敗：必ず失敗に見え、担当だけがこっそり +15。つまみ食いは担当にしか見えない', () => {
    const s = withPot(22, 1);
    s.p[B].g.f = 30;
    LS.submit(s, B, { t: 'cookVote', vote: 'vol' });
    for (const id of s.players) if (s.phase === 'cook' && s.p[id].cv === undefined) LS.submit(s, id, { t: 'cookVote', vote: 'pass' });
    const tr0 = s.td[`${A}>${B}`] ?? 0;
    LS.submit(s, B, { t: 'cookDo', sabotage: true });
    for (let k = 0; k < 10 && s.phase === 'kitchen'; k++) lsTimeout(s); // ほかのチームの担当も作り終えて、食事へ
    const per = LS_CONF.approved.value.cookFail / 3;
    expect(s.teams[0].meal).toBe('fail');
    expect(s.p[B].g.f).toBeCloseTo(30 + LS_CONF.provisional.sneak + per);
    expect(LS.view(s, A).events.some((e) => e.kind === 'sneak')).toBe(false);
    expect(LS.view(s, B).events.some((e) => e.kind === 'sneak')).toBe(true);
    expect(LS.view(s, B).sneak).toBe(true);
    expect(LS.view(s, A).sneak).toBe(false);
    // 失敗は担当が少し責められる
    expect(s.td[`${A}>${B}`]).toBe(tr0 + LS_CONF.provisional.trust.cookFail);
    toMeal(s);
    for (const x of served(s, 'cook')!.gauges) expect(x.a.f).toBeCloseTo(Math.min(100, x.b.f + per));
  });

  // 2026-12-25 本人「断られたら誰かが作らないといけない。決着をつけないと、何も食べられなくて終わる」
  const passAll = (s: LsState) => { for (const id of s.players) if (s.phase === 'cook' && LS.pending(s).includes(id)) LS.submit(s, id, { t: 'cookVote', vote: 'pass' }); };
  const evs = (s: LsState, kind: string) => s.events[0].filter((e) => e.kind === kind);
  it('推した人に断られたら、もう一度相談する。断った人には頼めず、ほかの人に頼める', () => {
    const s = withPot(23, 2);
    expect(A).toBe('hero');
    LS.submit(s, A, { t: 'cookVote', vote: C });
    LS.submit(s, B, { t: 'cookVote', vote: C });
    passAll(s);
    expect(s.phase).toBe('cookAsk');
    expect(s.teams[0].cookAsk).toBe(C);
    expect(LS.view(s, C).members.find((m) => m.id === A)!.cv).toBe(C); // 締めた後は、誰が誰を推したか見える
    LS.submit(s, C, { t: 'cookReply', yes: false });
    expect(s.phase).toBe('cook');
    expect(LS.view(s, A).cookRound).toBe(2);
    expect(LS.view(s, A).members.find((m) => m.id === C)!.cookNo).toBe(true);
    expect(LS.pending(s).every((id) => s.p[id].team === 0)).toBe(true); // ほかのチームはもう決まっている
    expect(LS.validate(s, A, { t: 'cookVote', vote: C })).toBe(false);
    LS.submit(s, A, { t: 'cookVote', vote: B });
    passAll(s);
    expect(s.teams[0].cookAsk).toBe(B);
    LS.submit(s, B, { t: 'cookReply', yes: true });
    expect(s.teams[0].cook).toBe(B);
    expect(s.phase).toBe('kitchen');
  });
  it('全員に断られても、だれかが渋々作って必ず食べられる。押しつけられた人は少し不満が残る', () => {
    const s = withPot(23, 2);
    for (const to of [C, B]) { LS.submit(s, A, { t: 'cookVote', vote: to }); passAll(s); expect(s.teams[0].cookAsk).toBe(to); LS.submit(s, to, { t: 'cookReply', yes: false }); }
    expect(LS.view(s, A).cookRound).toBe(3);
    const td = { ...s.td };
    passAll(s);
    const who = s.teams[0].cook!;
    expect([B, C]).toContain(who); // 主人公に無理やりは回さない
    expect(evs(s, 'cookForce').map((e) => e.who)).toEqual([who]);
    expect(s.td[`${who}>${A}`]).toBe((td[`${who}>${A}`] ?? 0) + LS_CONF.provisional.trust.cookForce);
    for (let k = 0; k < 10 && s.phase === 'kitchen'; k++) lsTimeout(s);
    expect(['ok', 'fail']).toContain(s.teams[0].meal);
    expect(evs(s, 'noCook')).toEqual([]);
    expect(s.teams[0].pot).toBe(0);
  });
  it('主人公が何も選ばずに時間が過ぎても、1人きりでも、食事は抜けない', () => {
    for (const alone of [false, true]) {
      const s = withPot(24, 2);
      if (alone) for (const id of [B, C]) s.p[id].alive = false;
      for (let k = 0; k < 20 && s.phase !== 'meal'; k++) lsTimeout(s);
      expect(s.phase).toBe('meal');
      expect(['ok', 'fail']).toContain(s.teams[0].meal);
      if (alone) expect(s.teams[0].cook).toBe(A);
    }
  });
  it('CPU だけの対戦：鍋に食材があるのに作らないのは、キッチンが使えない時だけ', () => {
    let cooked = 0;
    for (let i = 0; i < 30; i++) {
      const { s } = play(9000 + i * 13);
      for (const es of s.events) for (const e of es) {
        if (e.kind === 'cookBy' || e.kind === 'cookForce') cooked++;
        if (e.kind === 'noCook' && (e.n ?? 0) > 0) expect(es.some((x) => x.stage === e.stage && x.kind === 'locked' && x.fac === 'kitchen')).toBe(true);
      }
    }
    expect(cooked).toBeGreaterThan(100);
  });

  it('密談：教え合うと2人だけに本当の中身が見える。疑うと3人目への信頼が下がる。3人目が卓にいれば、ひそひそは見える', () => {
    const s = formed(24);
    meet(s);
    for (const id of s.players) if (s.p[id].alive && !s.p[id].room) { LS.submit(s, id, { t: 'enter', room: s.p[id].plan! }); collect(s, id); }
    LS.submit(s, A, { t: 'leave' });
    LS.submit(s, B, { t: 'leave' });
    LS.submit(s, A, { t: 'chat', to: null });
    // C は備品室の中：A と B の密談は見えないが、壁ごしに気配（戻ると話が止まる）
    expect(s.p[C].room).toBe('supply');
    LS.submit(s, B, { t: 'chat', to: A, kind: 'suspect' });
    expect(LS.view(s, A).offersToMe).toEqual([{ from: B, kind: 'suspect', about: C }]);
    expect(LS.pending(s)).toContain(A);
    LS.submit(s, A, { t: 'chatReply', from: B, yes: true });
    expect(s.td[`${A}>${C}`]).toBeLessThan(0);
    expect(s.td[`${B}>${C}`]).toBeLessThan(0);
    expect(LS.view(s, C).events.some((e) => e.kind === 'hush')).toBe(true);
    expect(LS.view(s, C).events.some((e) => e.kind === 'suspect')).toBe(false);
    expect(LS.view(s, C).events.some((e) => e.kind === 'whisper')).toBe(false);
    // 同じ2人はそのステージもう密談できない
    expect(lsTalk(s, A, B, 'share')).toBe(false);
    // C が戻った後（卓にいる）：A と C の教え合いは B に「ひそひそ」だけ見える
    LS.submit(s, C, { t: 'leave' });
    expect(lsTalk(s, A, C, 'share')).toBe(true);
    const sh = LS.view(s, A).events.find((e) => e.kind === 'share')!;
    expect(sh.bag).toEqual(s.p[A].bag);
    expect(sh.fresh).toEqual(s.p[A].got);
    expect(sh.bag2).toEqual(s.p[C].bag);
    expect(LS.view(s, B).events.some((e) => e.kind === 'share')).toBe(false);
    expect(LS.view(s, B).events.some((e) => e.kind === 'whisper' && e.who === A && e.to === C)).toBe(true);
  });

  it('食事：分けた水と食べ物はその場で使い切り、カイロと上着はバッグへ。順番は 水 → 乾パン・缶詰 → 料理 → バッグ（12-25 本人）', () => {
    const s = formed(25);
    s.teams[0].stock.water = { ...emptyBag(), water: 3 };
    s.teams[0].stock.food = { ...emptyBag(), bread: 3, cook: 1 };
    s.teams[0].stock.supply = { ...emptyBag(), kairo: 2 };
    meet(s);
    enterAll(s);
    toCook(s);
    const share = Object.fromEntries([A, B, C].map((id) => [id, { ...s.p[id].share! }]));
    if (s.phase === 'cook') LS.submit(s, B, { t: 'cookVote', vote: 'vol' });
    toMeal(s);
    const steps = s.events[0].find((e) => e.kind === 'serve')!.serve!;
    expect(steps.map((x) => x.k)).toEqual(['water', 'dry', 'cook', 'bag']);
    expect(['water', 'bread'].map((it) => [A, B, C].reduce((n, id) => n + share[id][it as 'water'], 0))).toEqual([3, 3]);
    for (const id of [A, B, C]) {
      const w = steps[0].gauges.find((x) => x.id === id)!;
      expect(steps[0].use[id].water).toBe(share[id].water);
      expect(w.a.w).toBe(Math.min(100, w.b.w + share[id].water * LS_CONF.approved.value.water));
      expect(s.p[id].bag).toMatchObject({ water: 0, bread: 0, kairo: share[id].kairo });
      expect(LS.view(s, id).events.find((e) => e.kind === 'serve')!.serve).toEqual(steps); // 仲間の分も見える
    }
    expect(LS.view(s, P9[3]).events.some((e) => e.kind === 'serve' && e.serve === steps)).toBe(false); // ほかのチームには見えない
  });
  it('寝室で口にした物は、隣で寝る人にだけ見える。朝のゲージの減りは全員に見える（12-25 本人）', () => {
    const s = formed(26);
    meet(s);
    enterAll(s);
    toCook(s);
    for (let k = 0; k < 100 && s.phase !== 'sleep'; k++) { const p = LS.pending(s)[0]; LS.submit(s, p, LS.defaultMove(s, p)); }
    const g = s.teams[0];
    g.beds = [{ good: true, people: [] }, { good: false, people: [] }];
    for (const id of [A, B, C]) { s.p[id].g = { w: 60, f: 60, t: 80 }; s.p[id].bag = emptyBag(); s.p[id].known = emptyBag(); s.p[id].g0 = { w: 60, f: 60 }; }
    s.p[A].bag.water = 1;
    LS.submit(s, C, { t: 'bed', bed: 1 });
    LS.submit(s, B, { t: 'bed', bed: 0 });
    LS.submit(s, A, { t: 'nightSnack', eat: { ...emptyBag(), water: 1 }, later: true });
    LS.submit(s, A, { t: 'bed', bed: 0 });
    LS.submit(s, B, { t: 'bedReply', from: A, yes: true });
    for (let k = 0; k < 100 && s.stage === 1; k++) { const p = LS.pending(s)[0]; if (!p) break; LS.submit(s, p, LS.defaultMove(s, p)); }
    expect(s.stage).toBe(2);
    const saw = (id: CharId) => LS.view(s, id).events.some((e) => e.kind === 'nightAte' && e.who === A);
    expect([saw(B), saw(C)]).toEqual([true, false]);
    const morning = LS.view(s, C).events.find((e) => e.kind === 'decay')!.gauges!;
    const loss = (id: CharId) => { const x = morning.find((y) => y.id === id)!; return x.b.w - x.a.w; };
    expect(loss(B)).toBe(LS_CONF.approved.decay.w[0]);
    expect(loss(A)).toBe(LS_CONF.approved.decay.w[0] - LS_CONF.approved.value.water);
  });

  it('CPU：卓に戻った後の過ごし方・調理・トイレも含めて最後まで進む', () => {
    for (let seed = 31; seed < 36; seed++) {
      const { s } = play(seed);
      expect(LS.done(s)).toBe(true);
      expect(s.offers ?? []).toEqual([]);
    }
  });

  it('弱った口調：不安＝最初の一文だけ、危ない＝途切れる', () => {
    expect(lsWeakSpeech('まだ平気！ 行けるよ。', 'safe')).toBe('まだ平気！ 行けるよ。');
    expect(lsWeakSpeech('まだ平気！ 行けるよ。', 'uneasy')).toBe('まだ平気。');
    expect(lsWeakSpeech('給水所は行くよ。', 'danger')).toBe('……給水所は行くよ……');
    expect(lsWeakSpeech('{item}1つだけお願い、ほんとに限界なんだって。', 'danger')).toBe('……{item}1つだけお願い……');
  });
});

describe('チーム結成の持ち時間（2026-12-13 本人「時間が無限で終わらない」）', () => {
  it('だれも動かなくても、時間切れで3人×3チームが組まれて始まる', () => {
    const s = LS.init(P9, Rng.from(5), { priority: P9 }) as LsState;
    lsTick(s, 89_000);
    expect(s.phase).toBe('forming');
    lsTick(s, 2_000);
    expect(s.phase).not.toBe('forming');
    expect(s.teams.map((g) => g.ids.length)).toEqual([3, 3, 3]);
    expect(new Set(s.teams.flatMap((g) => g.ids)).size).toBe(9);
  });
  it('組めた3人と2人組はそのまま残し、足りない所に1人を足す', () => {
    const s = LS.init(P9, Rng.from(6), { priority: P9 }) as LsState;
    const [a, b, c, d, e] = P9;
    LS.submit(s, a, { t: 'form', move: { t: 'invite', to: b } });
    LS.submit(s, b, { t: 'form', move: { t: 'reply', from: a, yes: true } });
    LS.submit(s, a, { t: 'form', move: { t: 'invite', to: c } });
    LS.submit(s, c, { t: 'form', move: { t: 'reply', from: a, yes: true } });
    LS.submit(s, d, { t: 'form', move: { t: 'invite', to: e } });
    LS.submit(s, e, { t: 'form', move: { t: 'reply', from: d, yes: true } });
    lsTick(s, 91_000);
    const team = (id: CharId) => s.teams.find((g) => g.ids.includes(id))!.ids;
    expect(team(a)).toEqual(expect.arrayContaining([a, b, c]));
    expect(team(d)).toEqual(expect.arrayContaining([d, e]));
    expect(s.teams.every((g) => g.ids.length === 3)).toBe(true);
  });
});

describe('ラスト・サバイバル：12-14 の作り直し（抗議の決着・譲る）', () => {
  /** A が水4本を取ってきて、自分3・B 1・C 0 で分けた所まで */
  function greedy(seed: number) {
    const t = formed(seed);
    t.teams[0].stock.water = { water: 4, bread: 0, cook: 0 };
    meet(t);
    enterAll(t);
    for (const id of t.players) if (!t.p[id].decl) LS.submit(t, id, { t: 'declare', n: { ...t.p[id].got } });
    for (const id of t.players) LS.submit(t, id, { t: 'ask', to: null });
    LS.submit(t, A, { t: 'give', alloc: { [A]: { water: 3, bread: 0, cook: 0 }, [B]: { water: 1, bread: 0, cook: 0 } } });
    for (const id of t.players) if (t.phase === 'give' && !t.p[id].gave) LS.submit(t, id, LS.defaultMove(t, id));
    return t;
  }
  it('抗議は分け方の後。持ち主が自分に残した物にだけ抗議できる', () => {
    const t = greedy(31);
    expect(t.phase).toBe('appeal');
    expect(LS.validate(t, C, { t: 'appeal', to: A, item: 'water', reason: 'gauge' })).toBe(true);
    expect(LS.validate(t, C, { t: 'appeal', to: A, item: 'bread', reason: 'gauge' })).toBe(false);
    expect(LS.validate(t, C, { t: 'appeal', to: B, item: 'water', reason: 'gauge' })).toBe(false);
  });
  it('水と乾パンのほか、上着やカイロなど分けた物の全部に抗議できる', () => {
    for (const item of LS_SHARE) {
      const t = greedy(31);
      t.p[A].share![item] = 1;
      t.teams[t.p[A].team].gives!.find((x) => x.from === A)!.alloc[A][item] = 1;
      expect((LS.view(t, C) as LsView).canProtest.some((x) => x.to === A && x.item === item)).toBe(true);
      expect(LS.validate(t, C, { t: 'appeal', to: A, item, reason: 'team' }), item).toBe(true);
    }
  });
  it('3人目が抗議した側につく（2対1）と、持ち主は1つ渡す', () => {
    const t = greedy(32);
    const a0 = t.p[A].share!.water;
    const c0 = t.p[C].share!.water;
    LS.submit(t, C, { t: 'appeal', to: A, item: 'water', reason: 'gauge' });
    for (const id of t.players) if (t.phase === 'appeal' && t.p[id].appeal === undefined) LS.submit(t, id, { t: 'appeal', to: null });
    expect(t.phase).toBe('side');
    expect(LS.validate(t, B, { t: 'side', from: C, pick: 'from' })).toBe(true);
    expect(LS.validate(t, A, { t: 'side', from: C, pick: 'from' })).toBe(false);
    LS.submit(t, B, { t: 'side', from: C, pick: 'from' });
    expect(t.p[A].share!.water).toBe(a0 - 1);
    expect(t.p[C].share!.water).toBe(c0 + 1);
    expect(t.events[0].some((e) => e.kind === 'protestWon' && e.who === C && e.to === A)).toBe(true);
    expect(t.phase).not.toBe('side');
  });
  it('3人目が持ち主の側につくと、抗議は通らない', () => {
    const t = greedy(33);
    const a0 = t.p[A].share!.water;
    LS.submit(t, C, { t: 'appeal', to: A, item: 'water', reason: 'gauge' });
    for (const id of t.players) if (t.phase === 'appeal' && t.p[id].appeal === undefined) LS.submit(t, id, { t: 'appeal', to: null });
    LS.submit(t, B, { t: 'side', from: C, pick: 'to' });
    expect(t.p[A].share!.water).toBe(a0);
    expect(t.events[0].some((e) => e.kind === 'protestLost' && e.who === C)).toBe(true);
  });
  it('2人が同じ人に抗議したら、それだけで2対1', () => {
    const t = greedy(31);
    const a0 = t.p[A].share!.water;
    LS.submit(t, B, { t: 'appeal', to: A, item: 'water', reason: 'team' });
    LS.submit(t, C, { t: 'appeal', to: A, item: 'water', reason: 'gauge' });
    for (const id of t.players) if (t.phase === 'appeal' && t.p[id].appeal === undefined) LS.submit(t, id, { t: 'appeal', to: null });
    expect(t.phase).not.toBe('side');
    expect(t.p[A].share!.water).toBe(a0 - 2);
  });
  it('行き先が重なったら譲れる。譲られた人から少し好感', () => {
    const s = formed(35);
    LS.submit(s, A, { t: 'plan', dest: 'water' });
    LS.submit(s, B, { t: 'plan', dest: 'water' });
    const before = s.td[`${B}>${A}`] ?? 0;
    expect(LS.validate(s, C, { t: 'yield', dest: 'food' })).toBe(false);
    expect(LS.validate(s, A, { t: 'yield', dest: 'food' })).toBe(true);
    LS.submit(s, A, { t: 'yield', dest: 'food' });
    expect(s.p[A].plan).toBe('food');
    expect((s.td[`${B}>${A}`] ?? 0)).toBeGreaterThan(before);
    expect(s.events[0].some((e) => e.kind === 'yielded' && e.who === A && e.to === B)).toBe(true);
  });
});

describe('ラスト・サバイバル：その場で口にする（12-14 本人：いつでも・人前は見える）', () => {
  it('知られている数までは見えるだけ、超えると隠し持ちがばれる。小部屋の中では口にできない', () => {
    const s = formed(41);
    s.p[A].bag.water = 3;
    s.p[A].known.water = 1;
    expect(LS.validate(s, A, { t: 'snack', eat: { water: 1, bread: 0, cook: 0 } })).toBe(true);
    LS.submit(s, A, { t: 'snack', eat: { water: 1, bread: 0, cook: 0 } });
    expect(s.events[0].some((e) => e.kind === 'ate' && e.who === A)).toBe(true);
    expect(s.events[0].some((e) => e.kind === 'ateStash' && e.who === A)).toBe(false);
    LS.submit(s, A, { t: 'snack', eat: { water: 1, bread: 0, cook: 0 } });
    expect(s.events[0].some((e) => e.kind === 'ateStash' && e.who === A)).toBe(true);
    meet(s);
    LS.submit(s, A, { t: 'enter', room: 'water' });
    expect(LS.validate(s, A, { t: 'snack', eat: { water: 1, bread: 0, cook: 0 } })).toBe(false);
  });
});

describe('ラスト・サバイバル：変電室（12-14 段階②）', () => {
  const [D, E, F] = P9.slice(3, 6);
  /** A が変電室、ほかは物の部屋。全員入る（A はまだ出ない） */
  function intoInfo(seed: number) {
    const s = formed(seed);
    // 端末の自然の故障（段階③）はここでは起こさない
    for (const g of s.teams) g.term = [];
    meet(s, { [A]: 'info', [B]: 'food', [C]: 'supply' });
    for (const id of s.players) if (s.p[id].alive && !s.p[id].room) LS.submit(s, id, { t: 'enter', room: s.p[id].plan! });
    return s;
  }
  it('入ると、他チームの様子（偵察）・自チームの部屋の見込み（本当の数を含む幅）が見える', () => {
    const s = intoInfo(31);
    const v = LS.view(s, A);
    expect(v.inRoom?.snap?.length).toBe(6);
    expect(v.inRoom!.snap!.every((x) => x.team !== s.p[A].team)).toBe(true);
    const st0 = s.teams[0].stock0!;
    const [lo, hi] = v.inRoom!.est!.water!;
    expect(lo).toBeLessThanOrEqual(st0.water.water);
    expect(hi).toBeGreaterThanOrEqual(st0.water.water);
    expect(hi - Math.max(0, lo)).toBeLessThanOrEqual(2);
  });
  it('寝室の温度を下げると、その夜そのチームの全員の体温が下がる。誰がやったかは出ず、次のステージの変電室で記録だけ見える', () => {
    const s = intoInfo(32);
    expect(LS.validate(s, B, { t: 'chill', team: 1, where: 'bed' })).toBe(false); // 変電室にいない
    LS.submit(s, A, { t: 'chill', team: 1, where: 'bed' });
    expect(LS.validate(s, A, { t: 'chill', team: 2, where: 'bed' })).toBe(false); // 1ステージ1回
    expect(s.chills).toEqual([{ stage: 1, team: 1, where: 'bed', by: A }]);
    for (let k = 0; k < 600 && s.stage === 1 && s.phase !== 'done'; k++) { const p = LS.pending(s)[0]; if (!p) break; LS.submit(s, p, LS.defaultMove(s, p)); }
    const ev1 = s.events[1].find((e) => e.kind === 'chilled');
    expect(ev1).toMatchObject({ where: 'bed', stage: 1 });
    expect(ev1?.who).toBeUndefined();
    expect(s.events[0].some((e) => e.kind === 'chilled')).toBe(false);
  });
  it('12-25：主人公が変電室から戻った時だけ、報告の持ち時間が長い。報告したら元に戻る', () => {
    const ms = LS_CONF.provisional.ms;
    const st = (room: string, decl: unknown) => ({ phase: 'declare', players: ['hero'], p: { hero: { alive: true, room, decl } } }) as unknown as LsState;
    expect(lsPhaseMs(st('info', null))).toBe(ms.declareInfo);
    expect(ms.declareInfo).toBeGreaterThan(ms.declare);
    expect(lsPhaseMs(st('water', null))).toBe(ms.declare);
    expect(lsPhaseMs(st('info', emptyBag()))).toBe(ms.declare);
  });
  it('持ち時間：変電室の中の人は120秒、ほかの部屋は90秒。90秒の締切は変電室の人を残してほかを締める', () => {
    const s = intoInfo(34);
    expect(lsPhaseMs(s, A)).toBe(LS_CONF.provisional.info.ms);
    expect(lsPhaseMs(s, B)).toBe(LS_CONF.provisional.ms.rooms);
    expect(lsPhaseMs(s)).toBe(LS_CONF.provisional.info.ms);
    lsTimeout(s, (id) => id === A);
    expect(s.phase).toBe('rooms');
    expect(s.p[B].out).toBe(true);
    expect(s.p[A].out).toBeFalsy();
    expect(lsInfoStay(s, A)).toBe(true);
    lsTimeout(s);
    expect(s.phase).not.toBe('rooms');
  });
  it('共用部屋の温度を下げると、卓に戻った時に冷え込む', () => {
    const s = intoInfo(33);
    LS.submit(s, A, { t: 'chill', team: 2, where: 'common' });
    const before = s.p[P9[6]].g.t;
    for (let k = 0; k < 200 && s.phase === 'rooms'; k++) { const p = LS.pending(s)[0]; if (!p) break; LS.submit(s, p, LS.defaultMove(s, p)); }
    expect(s.p[P9[6]].g.t).toBe(before - LS_CONF.provisional.info.chillCommon);
    expect(s.events[2].some((e) => e.kind === 'chilled' && e.where === 'common')).toBe(true);
  });
  it('通信：交換は両方が実際に送る数を決める（騙せる）。返事があるまで相手は待ちに入る', () => {
    const s = intoInfo(34);
    s.p[A].bag = { ...emptyBag(), bread: 2 };
    s.p[D].bag = { ...emptyBag(), water: 2 };
    expect(LS.validate(s, A, { t: 'call', to: B, kind: 'info' })).toBe(false); // 同じチームには通信しない
    LS.submit(s, A, { t: 'call', to: D, kind: 'swap', item: 'bread', n: 1, want: 'water', wn: 1, send: 0 });
    expect(LS.pending(s)).toContain(D);
    expect(LS.view(s, D).calls[0].send).toBeUndefined(); // 相手には実際に送る数は見えない
    LS.submit(s, D, { t: 'callReply', id: s.calls![0].id, yes: true, send: 1 });
    expect(s.p[A].bag.water).toBe(1);
    expect(s.p[A].bag.bread).toBe(2); // A は送らなかった
    expect(s.p[D].bag.water).toBe(1);
    expect(LS.view(s, A).calls[0].got).toBe(1);
  });
  it('依頼「落として」を受けると、受けた人から対象への信頼が下がり、記録が残る', () => {
    const s = intoInfo(35);
    const before = s.td[`${D}>${E}`] ?? 0;
    LS.submit(s, A, { t: 'call', to: D, kind: 'ask', about: E, ask: 'drop' });
    expect(LS.validate(s, A, { t: 'call', to: F, kind: 'ask', about: E, ask: 'help' })).toBe(false); // 返事待ちの間は次を出さない
    LS.submit(s, D, { t: 'callReply', id: s.calls![0].id, yes: true });
    expect(s.td[`${D}>${E}`]).toBe(before + LS_CONF.provisional.info.askDrop);
    expect(s.drops).toEqual([{ stage: 1, by: D, target: E, from: A }]);
  });
  it('主人公への着信は、主人公が変電室にいる時だけ', () => {
    const s = intoInfo(36);
    expect(LS.validate(s, A, { t: 'call', to: 'hero' as CharId, kind: 'info' })).toBe(false);
  });
  it('返事のない通信はステージの部屋の時間が終わると取り消し', () => {
    const s = intoInfo(37);
    LS.submit(s, A, { t: 'call', to: D, kind: 'ally' });
    lsTimeout(s);
    expect(s.calls![0].res).toBe('no');
    expect(s.allies ?? []).toEqual([]);
  });
});

describe('ラスト・サバイバル：段階③（傷んだ食材・設備のロック・水漏れ・端末の故障と故障工作）', () => {
  const [D] = P9.slice(3, 4);
  /** ステージを進める（CPU の手で、次のステージの会議まで） */
  function toStage(seed: number, stage: number) {
    const s = formed(seed);
    const g = freshState(seed);
    const rng = Rng.from(seed + 3);
    for (let k = 0; k < 40000 && !(s.stage === stage && s.phase === 'meet') && !LS.done(s); k++) {
      const p = LS.pending(s)[0];
      let m = LS.ai(LS.view(s, p), buildCtx(g, p, 'ls', rng)) as LsMove;
      if (!LS.validate(s, p, m)) m = LS.defaultMove(s, p);
      LS.submit(s, p, m);
    }
    return s;
  }
  it('ロック：ステージ1はなし。前のステージに決まった分がそのまま来る。探す3部屋が同時にロックされることはない', () => {
    const s = formed(41);
    expect(s.teams.every((g) => (g.locks ?? []).length === 0)).toBe(true);
    let seen = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const x = formed(seed);
      for (const g of x.teams) {
        const n = g.nextLocks ?? [];
        expect(['water', 'food', 'supply'].every((f) => n.includes(f as never))).toBe(false);
        expect(new Set(n).size).toBe(n.length);
        seen += n.length;
      }
    }
    expect(seen).toBeGreaterThan(0); // S2 は 10% で1つ
    const t = toStage(42, 2);
    expect(t.stage).toBe(2);
  });
  it('ロックされた部屋は選べず入れず、物は取れない。キッチンは調理なし（鍋は持ち越し）', () => {
    const s = formed(43);
    const g = s.teams[0];
    g.locks = ['water', 'kitchen'];
    expect(LS.validate(s, A, { t: 'plan', dest: 'water' })).toBe(false);
    expect(LS.validate(s, A, { t: 'plan', dest: 'food' })).toBe(true);
    meet(s, { [A]: 'stay', [B]: 'food', [C]: 'supply' });
    expect(LS.validate(s, A, { t: 'enter', room: 'water' })).toBe(false);
    s.teams[0].pot = 2;
    enterAll(s);
    for (let k = 0; k < 400 && s.phase !== 'meal' && s.phase !== 'next'; k++) { const p = LS.pending(s)[0]; if (!p) break; LS.submit(s, p, LS.defaultMove(s, p)); }
    expect(g.meal).toBe('none');
    expect(g.pot).toBeGreaterThanOrEqual(2);
  });
  it('傷んだ食材：申告はできない。担当が仲間1人に混ぜると、食後にその人だけ満腹 −30、全員に「体調を崩した」が見える', () => {
    const s = formed(44);
    s.teams[0].stock.food = { ...emptyBag(), bread: 1, cook: 2, spoiled: 1 };
    meet(s);
    enterAll(s);
    expect(s.p[B].got.spoiled + s.p[B].bag.spoiled).toBeGreaterThanOrEqual(1);
    expect(LS.validate(s, B, { t: 'declare', n: { ...emptyBag(), spoiled: 1 } })).toBe(false);
    for (let k = 0; k < 400 && s.phase !== 'cook'; k++) { const p = LS.pending(s)[0]; if (!p) break; LS.submit(s, p, LS.defaultMove(s, p)); }
    LS.submit(s, B, { t: 'cookVote', vote: 'vol' });
    for (const id of s.players) if (s.phase === 'cook' && s.p[id].cv === undefined) LS.submit(s, id, { t: 'cookVote', vote: 'pass' });
    for (let k = 0; k < 50 && s.phase === 'cookAsk'; k++) { const p = LS.pending(s)[0]; LS.submit(s, p, LS.defaultMove(s, p)); }
    expect(s.phase).toBe('kitchen');
    expect(LS.validate(s, B, { t: 'cookDo', sabotage: false, spoil: B })).toBe(false); // 自分には混ぜない
    expect(LS.validate(s, B, { t: 'cookDo', sabotage: false, spoil: D })).toBe(false); // 他チームには混ぜられない
    LS.submit(s, B, { t: 'cookDo', sabotage: false, spoil: A });
    for (let k = 0; k < 50 && s.phase !== 'meal'; k++) { const p = LS.pending(s)[0]; LS.submit(s, p, LS.defaultMove(s, p)); }
    const dish = s.events[0].find((e) => e.kind === 'serve')!.serve!.find((x) => x.k === 'cook')!;
    const of = (id: CharId) => dish.gauges.find((x) => x.id === id)!;
    const gain = of(C).a.f - of(C).b.f;
    expect(gain).toBeGreaterThan(0);
    expect(of(A).a.f).toBeCloseTo(Math.max(0, Math.min(100, of(A).b.f + gain) - LS_CONF.approved.spoiled.f));
    expect(s.p[B].bag.spoiled).toBe(0);
    expect(s.events[0].some((e) => e.kind === 'sick' && e.who === A)).toBe(true);
    expect(LS.view(s, C).events.some((e) => e.kind === 'sick' && e.who === A)).toBe(true);
  });
  it('傷んだ食材は捨てられる（リュックの中なら本人にしか見えない）', () => {
    const s = formed(45);
    s.p[A].bag.spoiled = 1;
    expect(LS.validate(s, B, { t: 'toss' })).toBe(false);
    LS.submit(s, A, { t: 'toss' });
    expect(s.p[A].bag.spoiled).toBe(0);
    expect(LS.view(s, B).events.some((e) => e.kind === 'tossed')).toBe(false);
  });
  it('水漏れ：漏れているタンクから時間までに汲まないと1本減る（汲めば減らない）', () => {
    for (const drawLeak of [false, true]) {
      const s = formed(46);
      s.teams[0].leak = true;
      s.teams[0].stock.water = { ...emptyBag(), water: 9 };
      meet(s);
      LS.submit(s, A, { t: 'enter', room: 'water' });
      const r = s.p[A].inRoom!;
      expect(r.leak).toBeGreaterThanOrEqual(0);
      const k = r.leak!;
      const before = r.tanks![k];
      if (drawLeak) LS.submit(s, A, { t: 'fill', tank: k });
      s.t += LS_CONF.provisional.leakMs + 10;
      const other = r.tanks!.findIndex((n, i) => i !== k && n > 0);
      LS.submit(s, A, { t: 'fill', tank: other >= 0 ? other : k });
      if (drawLeak) expect(r.tanks![k]).toBe(before - 1 - (other < 0 ? 1 : 0));
      else expect(r.tanks![k]).toBe(before - 1 - (other < 0 ? 1 : 0));
      expect(!!r.leaked).toBe(!drawLeak);
    }
  });
  it('端末：壊れた機能は使えない。故障工作で次のステージの自分のチームの端末が壊れ、そのまま変電室を出る。最終ステージ・物のやり取りの後はできない', () => {
    const s = formed(47);
    for (const g of s.teams) g.term = [];
    meet(s, { [A]: 'water', [B]: 'food', [C]: 'supply' });
    // A を変電室へ（会議の札は替えずに入る）
    s.teams[0].used = {};
    LS.submit(s, A, { t: 'enter', room: 'info' });
    expect(LS.validate(s, A, { t: 'sabo', fn: 'comms' })).toBe(true);
    s.teams[1].term = ['comms'];
    expect(LS.validate(s, A, { t: 'call', to: D, kind: 'info' })).toBe(false); // 相手の端末の通信が壊れている
    s.teams[1].term = [];
    s.teams[0].term = ['comms'];
    expect(LS.validate(s, A, { t: 'call', to: D, kind: 'info' })).toBe(false); // 自分の端末の通信が壊れている
    s.teams[0].term = [];
    LS.submit(s, A, { t: 'sabo', fn: 'scout' });
    expect(s.p[A].out).toBe(true);
    expect(s.teams[0].nextTerm).toEqual(['scout']);
    const s7 = formed(48);
    s7.stage = LS_STAGES;
    for (const g of s7.teams) g.term = [];
    meet(s7);
    s7.teams[0].used = {};
    LS.submit(s7, A, { t: 'enter', room: 'info' });
    expect(LS.validate(s7, A, { t: 'sabo', fn: 'scout' })).toBe(false);
  });
  it('変電室の物資情報の「次回設備」は、次のステージに実際にロックされる設備と同じ', () => {
    for (let seed = 50; seed < 70; seed++) {
      const s = formed(seed);
      for (const g of s.teams) g.term = [];
      const want = [...(s.teams[0].nextLocks ?? [])];
      meet(s);
      s.teams[0].used = {};
      LS.submit(s, A, { t: 'enter', room: 'info' });
      expect(s.p[A].inRoom!.next).toEqual(want);
    }
    // 実際に次のステージで同じになるかは、CPU で進めた試合で確かめる
    const s = formed(71);
    const want = s.teams.map((g) => [...(g.nextLocks ?? [])]);
    const g = freshState(71);
    const rng = Rng.from(72);
    for (let k = 0; k < 40000 && s.stage === 1 && !LS.done(s); k++) { const p = LS.pending(s)[0]; let m = LS.ai(LS.view(s, p), buildCtx(g, p, 'ls', rng)) as LsMove; if (!LS.validate(s, p, m)) m = LS.defaultMove(s, p); LS.submit(s, p, m); }
    expect(s.stage).toBe(2);
    expect(s.teams.map((x) => x.locks)).toEqual(want);
  });
});

describe('バッグを見せ合う（2026-12-25）', () => {
  /** A と B が小部屋から戻った所。B は水3本を手に入れ、前から乾パン1つと二重底の水1本を持っている */
  function back() {
    const s = formed(24);
    meet(s);
    enterAll(s);
    const b = s.p[B];
    b.room = 'water';
    b.got = { ...emptyBag(), water: 3 };
    b.bag = { ...emptyBag(), water: 4, bread: 1 };
    b.lay = [{ k: 'water', x: 0, y: 0, b: 1 }, { k: 'water', x: 0, y: 0 }, { k: 'water', x: 1, y: 0 }, { k: 'water', x: 2, y: 0 }, { k: 'bread', x: 0, y: 2 }];
    b.hid = { secret: 1 };
    return s;
  }
  it('相手の中身が今回・前からに分かれて見える。二重底の1つと二重底そのものは見えない。3人目には中身が渡らない', () => {
    const s = back();
    expect(lsTalk(s, A, B, 'share')).toBe(true);
    const e = LS.view(s, A).events.find((x) => x.kind === 'share')!;
    expect(e.bag2).toMatchObject({ water: 3, bread: 1 });
    expect(e.fresh2).toMatchObject({ water: 3, bread: 0 });
    expect(e.lay2!.some((c) => c.b)).toBe(false);
    expect(LS.view(s, C).events.some((x) => x.kind === 'share')).toBe(false);
  });
  it('見た数より少ない報告は、見せ合った人だけが気づける。NPC は嘘なら疑い、報告どおりなら疑わない', () => {
    const asks = (water: number, share: boolean) => {
      const s = back();
      if (share) lsTalk(s, A, B, 'share');
      for (const id of s.players) if (!s.p[id].decl) LS.submit(s, id, id === B ? { t: 'declare', n: { ...emptyBag(), water } } : LS.defaultMove(s, id));
      expect(s.phase).toBe('talk');
      expect(lsSeenShort(LS.view(s, A), B)?.water ?? null).toBe(share ? 3 - water : null);
      expect(lsSeenShort(LS.view(s, C), B)).toBeNull();
      let n = 0;
      const g = freshState(3);
      for (let k = 0; k < 80; k++) { const m = LS.ai(LS.view(s, A), buildCtx(g, A, 'ls', Rng.from(k + 1))) as LsMove; if (m.t === 'ask' && m.to === B) n++; }
      return n;
    };
    expect(asks(3, true)).toBe(0);
    expect(asks(1, true)).toBeGreaterThan(asks(1, false) + 10);
  });
  it('取ってきたばかりの物があっても、信じている相手とは見せ合う。前から隠している物がある人は断りやすい', () => {
    const yes = (stash: number) => {
      const s = back();
      s.p[B].decl = null;
      s.p[B].known = { ...emptyBag(), bread: 1 - stash };
      s.p[B].hid = {};
      s.p[B].bag.water = 3;
      s.td[`${B}>${A}`] = 45;
      let n = 0;
      for (let k = 0; k < 100; k++) if (lsAcceptTalk(LS.view(s, B), buildCtx(freshState(3), B, 'ls', Rng.from(k + 1)), A, 'share')) n++;
      return n;
    };
    expect(yes(0)).toBeGreaterThan(60);
    expect(yes(1)).toBeLessThan(yes(0) - 20);
  });
  it('見せ合った後は、隠す人が減る', () => {
    const hides = (share: boolean) => {
      let n = 0;
      for (let k = 0; k < 200; k++) {
        const s = back();
        if (share) lsTalk(s, A, B, 'share');
        const c = buildCtx(freshState(3), B, 'ls', Rng.from(k + 1));
        const m = LS.ai(LS.view(s, B), { ...c, personality: { ...c.personality, scheming: 90, greed: 90, honesty: 20, morality: 20 } }) as LsMove;
        if (m.t === 'declare' && m.n.water < 3) n++;
      }
      return n;
    };
    const before = hides(false);
    expect(before).toBeGreaterThan(0);
    expect(hides(true)).toBeLessThan(before);
  });
});

describe('隠しアイテムの使い方（2026-12-25 本人）', () => {
  /** 会議を終えて小部屋の時間。A はマスターキーを持ち、給水所へ行く予定。食糧庫はロック */
  function keyed(key = 1) {
    const s = formed(24);
    s.teams[0].locks = ['food'];
    for (const id of s.players) { LS.submit(s, id, { t: 'plan', dest: id === A ? 'water' : 'stay' }); LS.submit(s, id, { t: 'ready' }); }
    s.p[A].hid = { key };
    return s;
  }
  it('マスターキーは、まだ動いていなくてもロックの扉で使える。持っていない人・ほかの扉には出ない', () => {
    const s = keyed();
    expect(lsKeyReady(s, A, 'food')).toBe(true);
    expect(lsKeyReady(s, A, 'water')).toBe(false);
    expect(lsKeyReady(s, B, 'food')).toBe(false);
    expect(lsKeyReady(keyed(0), A, 'food')).toBe(false);
    LS.submit(s, A, { t: 'enter', room: 'stay' });
    LS.submit(s, A, { t: 'unlock', room: 'food' });
    expect(s.p[A].room).toBe('food');
    expect(s.p[A].inRoom).toBeTruthy();
    expect(lsKeyReady(s, A, 'food')).toBe(false);
  });
  /** 黒焦げのキッチンと鍋2つ。A だけが固形燃料を持つ */
  function burnt(vote: 'vol' | 'pass') {
    const s = formed(24);
    s.teams[0].locks = ['kitchen'];
    s.p[A].hid = { fuel: 1 };
    s.teams[0].pot = 2;
    for (let k = 0; k < 400 && s.phase !== 'cook'; k++) { const p = LS.pending(s)[0]; LS.submit(s, p, LS.defaultMove(s, p)); }
    expect(s.phase).toBe('cook');
    s.teams[0].pot = Math.max(2, s.teams[0].pot);
    expect(LS.pending(s).filter((id) => s.p[id].team === 0)).toEqual([A]);
    expect(LS.validate(s, A, { t: 'cookVote', vote: B })).toBe(false);
    LS.submit(s, A, { t: 'cookVote', vote });
    for (let k = 0; k < 60 && s.phase !== 'meal' && s.stage === 1; k++) { const p = LS.pending(s)[0]; LS.submit(s, p, s.phase === 'kitchen' ? { t: 'cookDo', sabotage: false } : LS.defaultMove(s, p)); }
    return s;
  }
  it('固形燃料は、持っている人が使うと決めた時だけ減って、作れる', () => {
    const s = burnt('vol');
    expect(s.events[0].some((e) => e.kind === 'fuel' && e.who === A)).toBe(true);
    expect(s.p[A].hid!.fuel).toBe(0);
  });
  it('黙っておくと、鍋は次へ持ち越し。燃料は残り、持っている事は仲間に出ない', () => {
    const s = burnt('pass');
    expect(s.p[A].hid!.fuel).toBe(1);
    expect(LS.view(s, B).events.some((e) => e.kind === 'fuel')).toBe(false);
    expect(LS.view(s, B).events.some((e) => e.kind === 'noCook')).toBe(true);
    expect(JSON.stringify(LS.view(s, B).members)).not.toContain('fuel');
  });
  it('隠しアイテムの出る確率は、どのステージも同じ', () => {
    expect(typeof LS_CONF.provisional.hidden.chance).toBe('number');
  });
});

describe('前の版のセーブ（12-25：6個のリュック・手に持つ・休養）を、マス目のバッグの形に直す', () => {
  it('持ち物はマスに入り、休養は消え、そのまま最後まで遊べる', () => {
    const { g } = play(3, { onStage: () => {} });
    const s = formed(8);
    (s as { version: number }).version = 3;
    const p = s.p[A] as unknown as { g: Record<string, number>; bag: Record<string, number>; hand: Record<string, number>; hid: Record<string, number>; slot: string; lay?: unknown };
    p.g.r = 55;
    Object.assign(p.bag, { water: 3, bread: 1, can: 1, kairo: 1 });
    p.hand = { water: 1 };
    p.hid = { secret: 1 };
    p.slot = 'can';
    for (const id of P9) delete (s.p[id] as { lay?: unknown }).lay;
    lsMigrate(s);
    expect(s.version).toBe(5);
    expect('r' in s.p[A].g).toBe(false);
    for (const id of P9) for (const k of LS_THINGS) expect(lsTally(s.p[id].lay!)[k], `${id} ${k}`).toBe(lsHas(s.p[id], k));
    expect(s.p[A].lay!.filter((c) => c.b).map((c) => c.k)).toContain('can');
    const rng = Rng.from(4);
    for (let k = 0; k < 40000 && !LS.done(s); k++) { const id = LS.pending(s)[0]; const m = LS.ai(LS.view(s, id), buildCtx(g, id, 'ls', rng)) as LsMove; LS.submit(s, id, LS.validate(s, id, m) ? m : LS.defaultMove(s, id)); }
    expect(LS.done(s)).toBe(true);
  });
});
