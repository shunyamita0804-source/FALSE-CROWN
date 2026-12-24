/**
 * DAY1 のクラウン・マッチの抽選（クラウン・ゲートかクラウン・テリトリー。ハイストは日程から外した、2026-12-02）と、
 * クラウン・ハイストを DAY1（12 人）で通した時の確認。
 */
import { describe, expect, it } from 'vitest';
import { autoAdvance } from '../src/core/autoplay';
import { applyHeistSocial } from '../src/core/heist_social';
import { useNewDay1 } from '../src/core/day1proto';
import { dailyCandidates, drawDailyMains } from '../src/core/lineup';
import { addFriend, friendOf } from '../src/core/friendship';
import { Rng } from '../src/core/rng';
import { scheduleFor } from '../src/data/config';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { HS, HS_DEAL, settleHs, validAct, type HsState } from '../src/matches/hs';
import { freshState } from './helpers';
import { playersOf, playWith, strategyTable } from './hs_sim';

describe('クラウン・マッチの日ごとの抽選', () => {
  // 本人の決定 2026-12-02 夕：DAY1＝アウトブレイク／コントラバンド、DAY2＝インサイト／シグナル、DAY3＝ゲート／テリトリー
  // 2026-12-03 本人：クラウン・マッチは 1 日 1 本。DAY1・2 は準備中（hold）、DAY3 はゲート、7 人の日（DAY6）はテリトリー → 2026-12-23 本人：クラウン・バンク
  // 2026-12-06 本人：DAY2 は PANDEMIC ARK（docs/ark.md）
  const DAYS: Record<number, string[]> = { 1: ['cin'], 2: ['ark'], 3: ['cg'], 6: ['cbank'] };
  it('日ごとの候補は 1 本ずつで、その競技に決まる。抽選済みの日は引き直さない', () => {
    for (const d of [1, 2, 3, 6]) expect(dailyCandidates(d)).toEqual(DAYS[d]);
    for (let seed = 1; seed <= 20; seed++) {
      const s = useNewDay1(freshState(seed));
      for (const d of [1, 2, 3, 6]) {
        expect(s.lineup!.main[d - 1]).toBe(DAYS[d][0]);
        expect(s.lineup!.daily?.[String(d)]).toEqual(DAYS[d]);
      }
      const copy = JSON.parse(JSON.stringify(s));
      copy.lineup.main[0] = 'hs';
      drawDailyMains(copy, [1]);
      expect(copy.lineup.main[0]).toBe('hs');
    }
  });
  it('開発者メニューから DAY1 のメインを決めて始められる。DAY4 以降の割り当ては変えない', () => {
    const a = freshState(5);
    const later = a.lineup!.main.slice(3);
    later[0] = 'ls'; // DAY4 はラスト・サバイバル（2026-12-13 本人の設計書 OK、docs/ls.md）
    later[1] = 'comp'; // DAY5 は日ごとの割り当てでクラウン・カンパニー（2026-12-24 にフォールス・ハンドと入れ替え）
    later[2] = 'cbank'; // DAY6 は日ごとの割り当てでクラウン・バンク（2026-12-23）
    later[3] = 'tb'; // DAY7 は本編の日程でトラップ・ボックス
    later[4] = 'park'; // DAY8 は本編の日程でクラウン・パーク（2026-12-23）
    // DAY9〜決勝の入口（2026-12-23、docs/late_days.md）
    later[5] = 'pk';
    later[6] = 'fort';
    later[7] = 'fin';
    expect(useNewDay1(a, { main: 'hs' }).lineup!.main[0]).toBe('hs');
    expect(a.lineup!.main.slice(3)).toEqual(later);
    expect(useNewDay1(freshState(5), { main: 'ob' }).lineup!.main[0]).toBe('ob');
  });
  it('旧いセーブ（印なし）の DAY2 は変えない', () => {
    expect(freshState(7).lineup!.main[1]).toBe(scheduleFor(2).main);
  });
});

describe('クラウン・ハイスト：12 人（DAY1）', () => {
  const P = playersOf(12);
  it('警備 4・侵入 8。侵入は搬出口に 4 人ずつ、警備は中央と 3 つの金庫から。勝ちに要る搬出は 5 個', () => {
    const s = HS.init(P, Rng.from(3), { priority: P }) as HsState;
    expect(P.filter((p) => s.side[p] === 'guard').length).toBe(4);
    expect(P.filter((p) => s.side[p] === 'intruder' && s.pos[p] === 'XW').length).toBe(4);
    expect(P.filter((p) => s.side[p] === 'intruder' && s.pos[p] === 'XE').length).toBe(4);
    expect(P.filter((p) => s.side[p] === 'guard').map((p) => s.pos[p]).sort()).toEqual(['C', 'VC', 'VE', 'VW']);
    expect(HS.view(s, 'hero').need).toBe(5);
    let g = 0;
    for (let i = 0; i < 2000; i++) if (HS.init(P, Rng.from(i)).side.hero === 'guard') g++;
    expect(g / 2000).toBeGreaterThan(0.29);
    expect(g / 2000).toBeLessThan(0.38);
  });

  it('競技中の個人間のメダルのやり取りは無し（2026-12-01 本人）：前払いの付いた頼みは出せず、NPC も払わない', () => {
    expect(HS_DEAL.maxPay).toBe(0);
    const s = HS.init(P, Rng.from(8), { priority: P }) as HsState;
    const [a, b] = s.players.filter((p) => s.side[p] === 'intruder');
    expect(HS.validate(s, a, { t: 'offer', kind: 'decoy', to: b, zone: s.pos[b] === 'XW' ? 'W' : 'E', pay: 1 })).toBe(false);
    expect(HS.validate(s, a, { t: 'offer', kind: 'decoy', to: b, zone: s.pos[b] === 'XW' ? 'W' : 'E' })).toBe(true);
    for (let seed = 1; seed <= 20; seed++) {
      const g = playWith(P, seed);
      expect(g.offers.every((o) => !o.pay)).toBe(true);
    }
  });

  // 以下の 2 つは、眠らせてある前払いの仕組み（maxPay を 1 以上にした時）の確認
  const withPay = (fn: () => void) => () => { const keep = HS_DEAL.maxPay; HS_DEAL.maxPay = 2; try { fn(); } finally { HS_DEAL.maxPay = keep; } };

  it('メダルの前払い：承諾でその場で渡す（二度払わない）。足りなければ不成立。受けた人の本心は本人にしか見えない', withPay(() => {
    const game = freshState(8);
    const s = HS.init(P, Rng.from(8), { priority: P }) as HsState;
    const intr = P.filter((p) => s.side[p] === 'intruder');
    const [a, b, c] = intr;
    game.actors[a].pieces = 3;
    const pa = game.actors[a].pieces;
    const pb = game.actors[b].pieces;
    HS.submit(s, a, { t: 'offer', kind: 'decoy', to: b, zone: s.pos[b] === 'XW' ? 'W' : 'E', pay: 2 });
    HS.submit(s, b, { t: 'reply', offer: s.offers[0].id, r: 'yes', keep: false });
    settleHs(game, s);
    settleHs(game, s);
    expect(game.actors[a].pieces).toBe(pa - 2);
    expect(game.actors[b].pieces).toBe(pb + 2);
    expect(s.offers[0].paid).toBe(true);
    expect(HS.view(s, a).offers[0].keep).toBeUndefined();
    expect(HS.view(s, b).offers[0].keep).toBe(false);
    // 条件（1 点分けて）は、メダルの話には付けられない
    expect(HS.validate(s, c, { t: 'offer', kind: 'decoy', to: a, zone: s.pos[a] === 'XW' ? 'W' : 'E', pay: 3 })).toBe(false);
    // 払う人の所持が足りない
    game.actors[c].pieces = 0;
    HS.submit(s, c, { t: 'offer', kind: 'decoy', to: a, zone: s.pos[a] === 'XW' ? 'W' : 'E', pay: 1 });
    const o = s.offers[1];
    HS.submit(s, a, { t: 'reply', offer: o.id, r: 'yes' });
    settleHs(game, s);
    expect(o.void).toBe('funds');
    expect(game.actors[c].pieces).toBe(0);
  }));

  it('メダルを受け取って破った約束は、関係が大きく傷つく。主人公が相手なら後の会話で触れる印が残る', withPay(() => {
    const game = freshState(9);
    const s = HS.init(P, Rng.from(9), { priority: P, heroSide: 'intruder' }) as HsState;
    const npc = P.find((p) => p !== 'hero' && s.side[p] === 'intruder') as CharId;
    game.actors.hero.pieces = 5;
    const zone = s.pos[npc] === 'XW' ? 'W' : 'E';
    addFriend(game, 'hero', npc, 40);
    const f0 = friendOf(game, npc as never);
    HS.submit(s, 'hero', { t: 'offer', kind: 'decoy', to: npc, zone, pay: 1 });
    HS.submit(s, npc, { t: 'reply', offer: s.offers[0].id, r: 'yes', keep: false });
    settleHs(game, s);
    // 約束の区域へ行かず、待機
    for (const p of s.players) HS.submit(s, p, { t: 'act', a: { k: 'wait' } } as never);
    for (const p of s.players) if (!s.ready[p]) HS.submit(s, p, { t: 'ready' });
    expect(s.events.some((e) => e.kind === 'broken' && e.paid === 1 && e.a === npc)).toBe(true);
    applyHeistSocial(game, s);
    expect(friendOf(game, npc as never)).toBeLessThan(f0 - 15);
    expect(game.flags[`heistPromise:${npc}`]).toBe('paidTheyBroke');
    void validAct;
  }));

  it('CPU 同士の試算（12 人）：陣営の平均順位が真ん中に近く、決まった作戦が CPU にいつも勝つことはない', () => {
    const t = strategyTable(P, 60) as Record<string, { intruderWin: number; avgRankGuard: number; avgRankIntruder: number }>;
    const cc = t['guard:CPU × intruder:CPU'];
    expect(cc.intruderWin).toBeGreaterThan(0.3);
    expect(cc.intruderWin).toBeLessThan(0.65);
    expect(Math.abs(cc.avgRankGuard - cc.avgRankIntruder)).toBeLessThan(1.5);
    for (const [k, v] of Object.entries(t)) if (k.startsWith('guard:CPU')) expect(v.avgRankGuard, k).toBeLessThan(8);
    // 侵入側が決め打ちの作戦（左右に分かれる・全員で一か所）を取っても、CPU の警備は侵入の集まり方を読んで持ち場を変える
    expect(t['guard:CPU × intruder:split'].intruderWin).toBeLessThan(0.75);
    expect(t['guard:CPU × intruder:rush'].intruderWin).toBeLessThan(0.8);
  }, 300_000);
});

describe('DAY1 の通し（クラウン・ハイスト、CPU だけ）', () => {
  it('テスト → 交流 → クラウン・ハイスト → 報酬・棟分け → DAY2 の朝。同点は優先順位、決定戦は使わない', async () => {
    for (let seed = 1; seed <= 8; seed++) {
      const s = useNewDay1(freshState(seed), { main: 'hs' });
      s.phase = 'morning';
      expect(await autoAdvance(s, 1, 'reward', { free: seed <= 2 })).toBe(true);
      expect(s.tiePriority?.length).toBe(12);
      const ranking = s.today.mainRanking!;
      expect(ranking.length).toBe(12);
      const scores = s.today.mainScores!;
      for (let i = 1; i < ranking.length; i++) {
        const a = scores[ranking[i - 1]]!;
        const b = scores[ranking[i]]!;
        expect(a).toBeGreaterThanOrEqual(b);
        if (a === b) expect(s.tiePriority!.indexOf(ranking[i - 1])).toBeLessThan(s.tiePriority!.indexOf(ranking[i]));
      }
      expect(ranking.slice(-scheduleFor(1).prison).every((p) => s.actors[p].house === 'prison')).toBe(true);
      expect(s.flags.tiebreaks ?? 0).toBe(0);
      const ok = await autoAdvance(s, 2, 'morning');
      expect(ok || !s.actors.hero.alive).toBe(true);
    }
    void ALL_IDS;
  }, 300_000);
});

describe('奈落マッチの抽選にフラッグ・フラッシュの奈落版（本人 2026-12-01）', () => {
  it('DAY2 のメインが M02 でなくなったので、Q02 が DAY1〜3 の奈落マッチに出ることがある。メインと同じ系統は重ならない', () => {
    let q02 = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const s = useNewDay1(freshState(seed));
      const L = s.lineup!;
      if (L.prison.slice(0, 3).includes('q02')) q02++;
      expect(L.main).not.toContain('m02');
      expect(new Set(L.prison.filter(Boolean)).size).toBe(L.prison.filter(Boolean).length);
    }
    expect(q02).toBeGreaterThan(10);
  });
});
