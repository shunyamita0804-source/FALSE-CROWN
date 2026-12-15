/**
 * メダルの配分と窓口の品（2026-12-15 本人の決定。docs/medals.md）。
 * - 窓口に使えるのは 1 試合 3 枚まで（deskPay が数える）
 * - インサイト：伏せ字を 1 文字開ける（2 メダル・1 お題に 1 回・自分の画面だけ）
 * - フォールス・ハンド：札の交換（相談の間に 1 枚を別の色へ・1 試合 1 回）
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { newSlot } from '../src/core/runner';
import { Rng } from '../src/core/rng';
import { CONFIG } from '../src/data/config';
import { deskBlock, deskPay, deskRoom } from '../src/core/desk';
import { CIN_ENGINE as E, CIN_LETTER_COST, cinView, settleCin, type CinState } from '../src/matches/cin';
import { FH, giveSwapTicket, handTotal, type FhState } from '../src/matches/fh';
import { freshState } from './helpers';

describe('メダルの配分', () => {
  it('1位4・2位3・3位2・ほか1、奈落マッチ1位+2', () => {
    expect(CONFIG.economy.m01Rewards.slice(0, 4)).toEqual([4, 3, 2, 1]);
    expect(CONFIG.economy.laterRewards.slice(0, 4)).toEqual([4, 3, 2, 1]);
    expect(CONFIG.economy.prisonWinReward).toBe(2);
    expect(CONFIG.economy.deskCapPerMatch).toBe(3);
  });
});

describe('窓口は 1 試合 3 枚まで', () => {
  it('同じ試合の中では合計 3 枚を超えて払えない。足りない時は short', () => {
    const state = freshState(3);
    state.actors.hero.pieces = 10;
    expect(deskRoom(state, 'hero')).toBe(3);
    expect(deskPay(state, 'hero', 2, 'a')).toBe(true);
    expect(deskRoom(state, 'hero')).toBe(1);
    expect(deskBlock(state, 'hero', 2)).toBe('cap');
    expect(deskPay(state, 'hero', 2, 'b')).toBe(false);
    expect(state.actors.hero.pieces).toBe(8);
    expect(deskPay(state, 'hero', 1, 'c')).toBe(true);
    expect(deskRoom(state, 'hero')).toBe(0);
    state.actors.hero.pieces = 0;
    const other = freshState(4);
    other.actors.hero.pieces = 0;
    expect(deskBlock(other, 'hero', 1)).toBe('short');
  });
});

const P = ALL_IDS.slice(0, 12) as CharId[];
function toAnswer(seed: number) {
  const state = freshState(seed);
  const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
  const s = slot.state as CinState;
  for (let g = 0; g < 400 && s.phase !== 'answer'; g++) {
    const p = E.pending(s)[0];
    if (!p) break;
    E.submit(s, p, E.defaultMove(s, p));
  }
  expect(s.phase).toBe('answer');
  return { state, s };
}

describe('インサイト：伏せ字を 1 文字開ける', () => {
  it('買った本人の画面だけ 1 文字開き、2 メダル払う。1 お題に 1 回', () => {
    const { state, s } = toAnswer(31);
    state.actors.hero.pieces = 5;
    const lane = cinView(s, 'hero').letterLanes[0];
    expect(lane).toBeDefined();
    const before = cinView(s, 'hero', lane).lanes[lane].mask;
    const mate = s.teams.find((x) => x.members.includes('hero'))!.members.find((m) => m !== 'hero')!;
    const mateBefore = cinView(s, mate, lane).lanes[lane].mask;
    expect(E.validate(s, 'hero', { t: 'letter', lane })).toBe(true);
    E.submit(s, 'hero', { t: 'letter', lane });
    settleCin(state, s);
    expect(state.actors.hero.pieces).toBe(5 - CIN_LETTER_COST);
    const after = cinView(s, 'hero', lane).lanes[lane].mask;
    const opened = [...after].filter((c, i) => c !== [...before][i]);
    expect(opened).toHaveLength(1);
    expect(cinView(s, mate, lane).lanes[lane].mask).toBe(mateBefore);
    expect(E.validate(s, 'hero', { t: 'letter', lane })).toBe(false);
    expect(cinView(s, 'hero').letterLanes).toEqual([]);
  });

  it('払えなければ無効になり、字は閉じたまま', () => {
    const { state, s } = toAnswer(32);
    state.actors.hero.pieces = 1;
    const lane = cinView(s, 'hero').letterLanes[0];
    const before = cinView(s, 'hero', lane).lanes[lane].mask;
    E.submit(s, 'hero', { t: 'letter', lane });
    settleCin(state, s);
    expect(state.actors.hero.pieces).toBe(1);
    expect(cinView(s, 'hero', lane).lanes[lane].mask).toBe(before);
  });
});

describe('フォールス・ハンド：札の交換', () => {
  it('交換券がある時だけ、相談の間に 1 回、1 枚を別の色へ替えられる（枚数は変わらない）', () => {
    const P8 = ALL_IDS.slice(0, 8) as CharId[];
    const s = FH.init(P8, Rng.from(5), {}) as FhState;
    const A = P8[0];
    expect(FH.validate(s, A, { t: 'swap', from: 'red', to: 'blue' })).toBe(false);
    expect(giveSwapTicket(s, A)).toBe(true);
    expect(giveSwapTicket(s, A)).toBe(false);
    expect(FH.validate(s, A, { t: 'swap', from: 'red', to: 'red' })).toBe(false);
    expect(FH.validate(s, A, { t: 'swap', from: 'red', to: 'blue' })).toBe(true);
    FH.submit(s, A, { t: 'swap', from: 'red', to: 'blue' });
    expect(s.hands[A].red).toBe(3);
    expect(s.hands[A].blue).toBe(5);
    expect(handTotal(s.hands[A])).toBe(12);
    expect(FH.validate(s, A, { t: 'swap', from: 'red', to: 'green' })).toBe(false);
    // ほかの人の見え方には出ない
    expect(FH.view(s, P8[1]).swap).toBeNull();
  });
});
