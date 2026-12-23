import { describe, expect, it } from 'vitest';
import { medalsOf, pieceLedger, reversalOf } from '../src/core/itemview';
import { applyRescue, forgoRescue, issueMedal, provisional, startRescueDay } from '../src/core/rescue';
import { aliveIds, transfer } from '../src/core/state';
import { applyMainResult, endDay } from '../src/core/tournament';
import type { CharId } from '../src/data/characters';
import { CONFIG } from '../src/data/config';
import { freshState } from './helpers';

const heroFirst = (s: ReturnType<typeof freshState>): CharId[] => ['hero', ...aliveIds(s).filter((p) => p !== 'hero')];

describe('クラウン・マッチの順位報酬と結果画面の数字', () => {
  it('生活棟は表どおり、奈落棟は 0。残高は報酬を受け取った直後の値', () => {
    const s = freshState(3);
    const ranking = aliveIds(s);
    const before = Object.fromEntries(ranking.map((p) => [p, s.actors[p].pieces]));
    const res = applyMainResult(s, ranking, {});
    ranking.forEach((p, i) => {
      const expected = res.living.includes(p) ? CONFIG.economy.m01Rewards[i] ?? 0 : 0;
      expect(res.rewards[p]).toBe(expected);
      expect(res.balances[p]).toBe(before[p] + expected);
    });
    for (const p of res.prison) expect(res.rewards[p]).toBe(0);
  });

  it('救いの鍵で棟が入れ替わっても、報酬と残高は変わらない', () => {
    const s = freshState(4);
    const res = applyMainResult(s, aliveIds(s), {});
    const r = issueMedal(s)!;
    const { prison, lowestLiving } = provisional(s);
    applyRescue(s, r.holder, prison[0]);
    for (const p of aliveIds(s)) expect(s.actors[p].pieces).toBe(res.balances[p]);
    expect(s.actors[lowestLiving!].house).toBe('prison');
    expect(res.rewards[lowestLiving!]).toBeGreaterThan(0);
    expect(res.rewards[prison[0]]).toBe(0);
  });
});

describe('手帳「アイテム」：メダルの出入り', () => {
  it('報酬・支払い・受け取りが新しい順に並び、残高が今の所持数と合う', () => {
    const s = freshState(5);
    applyMainResult(s, heroFirst(s), {});
    const npc = aliveIds(s).find((p) => p !== 'hero')!;
    transfer(s, 'hero', npc, 2, '情報の代金');
    transfer(s, npc, 'hero', 1, '返済');
    const led = pieceLedger(s);
    expect(led.balance).toBe(s.actors.hero.pieces);
    expect(led.initial).toBe(CONFIG.economy.initialPieces);
    expect(led.entries.map((e) => e.delta)).toEqual([1, -2, CONFIG.economy.m01Rewards[0]]);
    expect(led.entries[0].after).toBe(led.balance);
    expect(led.entries[1].other).toBe(npc);
    expect(led.entries[2].other).toBeNull();
    expect(led.entries[2].after).toBe(CONFIG.economy.initialPieces + CONFIG.economy.m01Rewards[0]);
    expect(led.totalIn).toBe(CONFIG.economy.m01Rewards[0] + 1);
    expect(led.totalOut).toBe(2);
  });

  it('他の人どうしの出入りは載らず、開いても状態を変えない', () => {
    const s = freshState(6);
    const [a, b] = aliveIds(s).filter((p) => p !== 'hero');
    transfer(s, a, b, 1, 'NPC どうし');
    const n = s.facts.length;
    expect(pieceLedger(s).entries).toEqual([]);
    expect(s.facts.length).toBe(n);
  });
});

describe('手帳「アイテム」：救いの鍵', () => {
  it('使えば使用済み、使わなければその日のうちに失効', () => {
    const s = freshState(7);
    expect(medalsOf(s)).toEqual([]);
    applyMainResult(s, heroFirst(s), {});
    startRescueDay(s);
    expect(medalsOf(s)).toMatchObject([{ day: 1, status: 'held' }]);
    const target = provisional(s).prison[0];
    applyRescue(s, 'hero', target);
    expect(medalsOf(s)[0]).toMatchObject({ day: 1, status: 'used', usedDay: 1, target });
    endDay(s);
    // 2 日目も 1 位。今度は使わない
    applyMainResult(s, heroFirst(s), {});
    startRescueDay(s);
    forgoRescue(s, 'hero');
    expect(medalsOf(s).map((m) => [m.day, m.status])).toEqual([[2, 'unused'], [1, 'used']]);
  });

  it('前の版で持ち越していた救いの鍵は、日をまたいだら失効と出す', () => {
    const s = freshState(7);
    s.day = 3;
    s.medals = [{ day: 2, holder: 'hero', status: 'held' }];
    expect(medalsOf(s)[0].status).toBe('unused');
  });

  it('脱落した人の救いの鍵は失った扱い', () => {
    const s = freshState(9);
    applyMainResult(s, heroFirst(s), {});
    issueMedal(s);
    s.actors.hero.alive = false;
    expect(medalsOf(s)[0].status).toBe('lost');
  });

  it('他の人の救いの鍵は主人公の所持に入らない', () => {
    const s = freshState(8);
    const ranking = aliveIds(s).filter((p) => p !== 'hero');
    applyMainResult(s, [...ranking, 'hero'], {});
    issueMedal(s);
    expect(medalsOf(s)).toEqual([]);
    expect(medalsOf(s, ranking[0])).toHaveLength(1);
  });
});

describe('手帳「アイテム」：逆転の鍵', () => {
  it('手に入れる前は null。持っている・使った・失効、脱落したら失った扱い', () => {
    const s = freshState(7);
    expect(reversalOf(s)).toBeNull();
    s.reversal = { status: 'held', day: 2, wing: 'prison' };
    expect(reversalOf(s)).toMatchObject({ view: 'held', wing: 'prison' });
    s.actors.hero.alive = false;
    expect(reversalOf(s)!.view).toBe('lost');
    s.reversal = { status: 'expired', day: 2, wing: 'prison' };
    expect(reversalOf(s)!.view).toBe('expired');
  });
});
