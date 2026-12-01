/**
 * DAY2 候補「クラウン・アウトブレイク」簡略版の試作（2026-12-01 本人の選択、docs/outbreak_proto.md）。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { newSlot, runToEnd } from '../src/core/runner';
import { promised } from '../src/core/rescue';
import { OB, OB_ROUNDS, OB_CONF, _ob, viewOf, deskBlock, type ObAct, type ObState } from '../src/matches/ob';
import { freshState, simulate } from './helpers';

const PTS = OB_CONF.pts;

function setup(seed = 1, opts?: Record<string, unknown>) {
  const state = freshState(seed);
  const slot = newSlot(state, 'ob', ALL_IDS, 'free', opts);
  const s = slot.state as ObState;
  for (const p of s.players) OB.submit(s, p, { t: 'ready' });
  expect(s.phase).toBe('talk');
  return { state, slot, s };
}
/** 全員の登録（指定の無い人は休み）でラウンドを解決 */
function play(s: ObState, acts: Partial<Record<CharId, ObAct>>) {
  for (const p of s.players) OB.submit(s, p, { t: 'reg', a: acts[p] ?? { k: 'rest' } });
  expect(s.phase).toBe('reveal');
}
const carriers = (s: ObState) => s.players.filter((p) => s.role[p] === 'carrier');
const normals = (s: ObState) => s.players.filter((p) => s.role[p] === 'normal');
const healer = (s: ObState) => s.players.find((p) => s.role[p] === 'healer')!;

describe('配役と開始', () => {
  it('感染者2・治療者1、残りは一般。開始時の感染者だけ感染している', () => {
    const { s } = setup(3);
    expect(carriers(s)).toHaveLength(OB_CONF.roles.carrier);
    expect(s.players.filter((p) => s.role[p] === 'healer')).toHaveLength(1);
    for (const p of s.players) expect(s.infected[p]).toBe(s.role[p] === 'carrier');
  });
  it('開発者メニューの役職指定が効く', () => {
    for (const r of ['carrier', 'healer', 'normal'] as const) expect(setup(5, { heroRole: r }).s.role.hero).toBe(r);
  });
});

describe('ラウンドの解決', () => {
  it('感染は開始時の感染者からだけ広がる（うつされた人からは広がらない）', () => {
    const { s } = setup(7);
    const [c] = carriers(s);
    const [a, b, d] = normals(s);
    play(s, { [c]: { k: 'area', area: 'park' }, [a]: { k: 'area', area: 'park' } });
    expect(s.infected[a]).toBe(true);
    for (const p of s.players) OB.submit(s, p, { t: 'ready' });
    for (const p of s.players) OB.submit(s, p, { t: 'ready' });
    // 2 ラウンド目：うつされた a と b・d が映画館。開始時の感染者がいないので広がらない
    play(s, { [a]: { k: 'area', area: 'cinema' }, [b]: { k: 'area', area: 'cinema' }, [d]: { k: 'area', area: 'cinema' } });
    expect(s.infected[b]).toBe(false);
    expect(s.infected[d]).toBe(false);
  });
  it('得点：1人なら4、2人以上なら3、安全地帯は2。感染中の回収は仮得点', () => {
    const { s } = setup(9);
    const [c] = carriers(s);
    const [a, b, d] = normals(s);
    play(s, { [c]: { k: 'area', area: 'park' }, [a]: { k: 'area', area: 'park' }, [b]: { k: 'area', area: 'cinema' }, [d]: { k: 'safe' } });
    expect(s.pending[a]).toBe(PTS.shared);
    expect(s.banked[a]).toBe(0);
    expect(s.pending[c]).toBe(PTS.shared);
    expect(s.banked[b]).toBe(PTS.solo);
    expect(s.banked[d]).toBe(PTS.safe);
  });
  it('防護具を払ったラウンドは感染しない', () => {
    const { state, s } = setup(11);
    const [c] = carriers(s);
    const [a] = normals(s);
    state.actors[a].pieces = 5;
    expect(deskBlock(s, a, 'guard')).toBeNull();
    OB.submit(s, a, { t: 'desk', item: 'guard' });
    OB.settle!(state, s);
    expect(state.actors[a].pieces).toBe(5 - OB_CONF.desk.guard);
    play(s, { [c]: { k: 'area', area: 'park' }, [a]: { k: 'area', area: 'park' } });
    expect(s.infected[a]).toBe(false);
    expect(s.priv.find((x) => x.who === a)?.guarded).toBe(true);
    // 1 試合 1 回まで
    expect(deskBlock(s, a, 'guard')).not.toBeNull();
  });
  it('ピースが足りない防護具は効かない', () => {
    const { state, s } = setup(12);
    const [c] = carriers(s);
    const [a] = normals(s);
    state.actors[a].pieces = 0;
    OB.submit(s, a, { t: 'desk', item: 'guard' });
    OB.settle!(state, s);
    play(s, { [c]: { k: 'area', area: 'park' }, [a]: { k: 'area', area: 'park' } });
    expect(s.infected[a]).toBe(true);
  });
  it('支援は回収している相手にだけ届き、1ラウンドに +2 まで', () => {
    const { s } = setup(13);
    const [a, b, d, e] = normals(s);
    play(s, { [a]: { k: 'area', area: 'market' }, [b]: { k: 'support', to: a }, [d]: { k: 'support', to: a }, [e]: { k: 'support', to: b } });
    expect(s.banked[a]).toBe(PTS.solo + PTS.supportRoundCap);
    expect(s.log[0].gain[b] + s.log[0].gain[d] + s.log[0].gain[e]).toBe(0);
    const landed = [b, d].filter((p) => s.priv.find((x) => x.who === p)?.supportLanded).length;
    expect(landed).toBe(PTS.supportRoundCap / PTS.support);
    expect(s.priv.find((x) => x.who === e)?.supportFizzle).toBe(true);
  });
  it('治療：成立すれば正常に戻り仮得点を全部確定、治療者に +2', () => {
    const { s } = setup(15);
    const [c] = carriers(s);
    const hl = healer(s);
    play(s, { [c]: { k: 'area', area: 'station' } });
    const pend = s.pending[c];
    expect(pend).toBe(PTS.solo);
    for (const p of s.players) OB.submit(s, p, { t: 'ready' });
    for (const p of s.players) OB.submit(s, p, { t: 'ready' });
    play(s, { [c]: { k: 'treated' }, [hl]: { k: 'treat', to: c } });
    expect(s.infected[c]).toBe(false);
    expect(s.pending[c]).toBe(0);
    expect(s.banked[c]).toBe(pend);
    expect(s.banked[hl]).toBe(PTS.treat);
  });
  it('終了：仮得点は半分（切り捨て）、開始時の感染者に +2', () => {
    const { s } = setup(17);
    const [c] = carriers(s);
    const [a] = normals(s);
    s.banked[a] = 5; s.pending[a] = 7;
    s.banked[c] = 2; s.pending[c] = 3;
    _ob.finish(s);
    expect(s.final![a].total).toBe(5 + 3);
    expect(s.final![c].total).toBe(2 + 1 + PTS.carrierBonus);
  });
});

describe('見え方（秘密）', () => {
  it('他人の役職・感染・登録の中身は見えない。登録したかだけ見える', () => {
    const { s } = setup(19);
    const [c] = carriers(s);
    const [a] = normals(s);
    OB.submit(s, c, { t: 'reg', a: { k: 'area', area: 'park' } });
    const v = viewOf(s, a);
    const txt = JSON.stringify(v);
    expect(v.registered[c]).toBe(true);
    expect(txt).not.toContain('"carrier"');
    expect(v.myRole).toBe('normal');
    expect(JSON.stringify(viewOf(s, 'spectator'))).not.toContain('"carrier"');
  });
  it('途中で保存して読み直しても続けられる', () => {
    const { state, slot } = setup(21);
    const copy = JSON.parse(JSON.stringify(slot));
    runToEnd(state, copy);
    expect((copy.state as ObState).phase).toBe('done');
  });
});

describe('CPU だけで最後まで', () => {
  it('どの種でも 6 ラウンド終わり、点は 0 以上', () => {
    for (let seed = 1; seed <= 8; seed++) {
      const { slot, scores } = simulate('ob', seed);
      const s = slot.state as ObState;
      expect(s.phase).toBe('done');
      expect(s.log).toHaveLength(OB_ROUNDS);
      for (const p of s.players) expect(scores[p]).toBeGreaterThanOrEqual(0);
    }
  });
  it('救済の約束が成立したら、大会の約束として残る', () => {
    let seen = 0;
    for (let seed = 1; seed <= 20 && !seen; seed++) {
      const { state, slot } = simulate('ob', seed);
      const s = slot.state as ObState;
      for (const o of s.offers.filter((x) => x.reply === 'yes' && x.kind === 'rescueAsk')) { expect(promised(state, o.to, o.from)).toBe(true); seen++; }
      for (const o of s.offers.filter((x) => x.reply === 'yes' && x.kind === 'rescueOffer')) { expect(promised(state, o.from, o.to)).toBe(true); seen++; }
    }
    expect(seen).toBeGreaterThan(0);
  });
});

describe('感染の上限（2026-12-01 調整：町全体で 1 ラウンド 1 人まで）', () => {
  it('感染者 2 人と同じ施設に何人いても、うつるのは 1 人だけ', () => {
    expect(OB_CONF.infect.perRound).toBe(1);
    const { s } = setup(23);
    const [c1, c2] = carriers(s);
    const ns = normals(s);
    const acts: Partial<Record<CharId, ObAct>> = { [c1]: { k: 'area', area: 'park' }, [c2]: { k: 'area', area: 'cinema' } };
    ns.forEach((p, i) => { acts[p] = { k: 'area', area: i % 2 ? 'park' : 'cinema' }; });
    play(s, acts);
    expect(ns.filter((p) => s.infected[p])).toHaveLength(1);
  });
});
