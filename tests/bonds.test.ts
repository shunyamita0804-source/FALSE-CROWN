import { describe, expect, it } from 'vitest';
import { allianceOf, allianceVerdict, hasOverdueWith, heroLoans, joinAlliance, makeRequest, notices, repayLoan, requestVerdict, requests, sameAlliance } from '../src/core/bonds';
import { endDay, eliminate } from '../src/core/tournament';
import { commit, evaluate } from '../src/npc/negotiation';
import { rel } from '../src/core/state';
import type { NpcId } from '../src/data/characters';
import { freshState } from './helpers';

const K: NpcId = 'npc_02_kanzaki';
const T: NpcId = 'npc_07_tachibana';
const R: NpcId = 'npc_04_mido';

const warm = (s: ReturnType<typeof freshState>, a: string, b: string) => Object.assign(rel(s, a as NpcId, b as NpcId), { trust: 90, like: 70, wary: 5, hostility: 0 });

describe('同盟：成立 → 翌日も続く → 脱落で更新', () => {
  it('同盟は日をまたいで残り、主人公に「同盟成立」が届く', () => {
    const s = freshState(3);
    warm(s, K, 'hero');
    expect(allianceVerdict(s, 'hero', K).accept).toBe(true);
    joinAlliance(s, 'hero', K);
    expect(notices(s).some((n) => n.kind === 'alliance' && n.title === '同盟成立')).toBe(true);
    endDay(s);
    expect(sameAlliance(s, 'hero', K)).toBe(true);
    expect(s.actors.hero.knows[allianceOf(s, 'hero')!.infoId]).toBeTruthy();
  });
  it('仲が悪ければ断る（主人公への補正なし：NPC 同士と同じ判断）', () => {
    const s = freshState(4);
    Object.assign(rel(s, K, 'hero'), { trust: 20, like: 0, wary: 60, hostility: 10 });
    Object.assign(rel(s, K, T), { trust: 20, like: 0, wary: 60, hostility: 10 });
    expect(allianceVerdict(s, 'hero', K).accept).toBe(allianceVerdict(s, T, K).accept);
    expect(allianceVerdict(s, 'hero', K).accept).toBe(false);
  });
  it('別の同盟にいる相手の断り理由は「今は決められない」だけ（ほかの同盟を漏らさない）', () => {
    const s = freshState(5);
    warm(s, K, T); warm(s, K, 'hero');
    joinAlliance(s, T, K);
    const v = allianceVerdict(s, 'hero', K);
    expect(v.accept).toBe(false);
    expect(v.reason).toBe('busy');
  });
  it('脱落した人は同盟から外れ、2 人未満なら解散。主人公の未完了の依頼は取りやめ（成功報酬なので礼は払わない）', () => {
    const s = freshState(6);
    warm(s, K, 'hero');
    joinAlliance(s, 'hero', K);
    warm(s, K, T);
    const before = s.actors.hero.pieces;
    const q = makeRequest(s, 'hero', K, 'intro', T, 1)!;
    expect(s.actors.hero.pieces).toBe(before); // 頼んだ時には払わない
    eliminate(s, T);
    expect(q.status).toBe('cancelled');
    expect(s.actors.hero.pieces).toBe(before);
    eliminate(s, K);
    expect(allianceOf(s, 'hero')).toBeUndefined();
    expect(notices(s).some((n) => n.title === '同盟の解散')).toBe(true);
  });
});

describe('紹介の依頼：承諾 → 夜に実行 → 報告', () => {
  it('同盟の仲間だけが引き受け、夜に成功か不成立の「○○から報告」が届く', () => {
    const s = freshState(7);
    expect(requestVerdict(s, 'hero', K, 'intro', T).accept).toBe(false);
    warm(s, K, 'hero');
    joinAlliance(s, 'hero', K);
    warm(s, K, T); warm(s, T, K);
    expect(requestVerdict(s, 'hero', K, 'intro', T).accept).toBe(true);
    makeRequest(s, 'hero', K, 'intro', T, 0);
    expect(requestVerdict(s, 'hero', K, 'intro', R).reason).toBe('busy');
    endDay(s);
    const q = requests(s)[0];
    expect(['success', 'failed']).toContain(q.status);
    expect(notices(s).some((n) => n.kind === 'report' && n.title.endsWith('から報告'))).toBe(true);
  });
});

describe('依頼の礼は成功報酬', () => {
  it('成功した時だけ払う。不成立なら払わない', () => {
    let okSeen = false, ngSeen = false;
    for (let seed = 1; seed < 40 && !(okSeen && ngSeen); seed++) {
      const s = freshState(seed);
      warm(s, K, 'hero');
      joinAlliance(s, 'hero', K);
      if (seed % 2) { warm(s, K, T); warm(s, T, K); }
      s.actors.hero.pieces = 5;
      const k0 = s.actors[K].pieces;
      const q = makeRequest(s, 'hero', K, 'intro', T, 1)!;
      expect(s.actors.hero.pieces).toBe(5);
      endDay(s);
      if (q.status === 'success') { okSeen = true; expect(s.actors.hero.pieces).toBe(4); expect(s.actors[K].pieces).toBe(k0 + 1); expect(q.paid).toBe(1); }
      if (q.status === 'failed') { ngSeen = true; expect(s.actors.hero.pieces).toBe(5); expect(q.paid).toBeUndefined(); }
    }
    expect(okSeen && ngSeen).toBe(true);
  });
});

describe('借り：期限 → 延滞 → 返済', () => {
  it('承諾前は動かない。期限の夜に返していなければ延滞（債務は残る、信用の低下は 1 回）。延滞中は同じ相手から借りられない', () => {
    const s = freshState(8);
    warm(s, K, 'hero');
    s.actors[K].pieces = 6;
    const h0 = s.actors.hero.pieces;
    const p = { kind: 'loan' as const, from: 'hero' as const, to: K, payNow: -2, payOnSuccess: 2, untilDay: s.day };
    expect(s.actors.hero.pieces).toBe(h0);
    expect(evaluate(s, p).accept).toBe(true);
    const d = commit(s, p)!;
    expect(s.actors.hero.pieces).toBe(h0 + 2);
    const t0 = rel(s, K, 'hero').trust;
    endDay(s);
    expect(d.status).toBe('overdue');
    expect(heroLoans(s, K)).toHaveLength(1);
    const t1 = rel(s, K, 'hero').trust;
    expect(t1).toBeLessThan(t0);
    endDay(s);
    expect(d.status).toBe('overdue');
    expect(hasOverdueWith(s, 'hero', K)).toBe(true);
    expect(evaluate(s, { ...p, untilDay: s.day + 1 }).accept).toBe(false);
    const hp = s.actors.hero.pieces;
    expect(repayLoan(s, d)).toBe(true);
    expect(s.actors.hero.pieces).toBe(hp - 2);
    expect(d.status).toBe('fulfilled');
    expect(repayLoan(s, d)).toBe(false); // 二重の返済はできない
  });
});
