import { isImplemented } from '../src/matches/registry';
import { describe, expect, it } from 'vitest';
import { autoAdvance } from '../src/core/autoplay';
import { scheduleFor } from '../src/data/config';
import { aliveIds } from '../src/core/state';
import jaUi from '../src/locales/ja/ui.json';
import enUi from '../src/locales/en/ui.json';
import { freshState } from './helpers';

describe('1日の進行（自動対戦）', () => {
  it('DAY1 を終えると必ず 1 人だけ脱落し、DAY2 の朝に進む', async () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = freshState(seed);
      s.phase = 'morning';
      await autoAdvance(s, 2, 'morning');
      const out = Object.values(s.actors).filter((a) => !a.alive);
      expect(out.length).toBe(1);
      expect(out[0].eliminatedDay).toBe(1);
      expect(out[0].pieces).toBe(0);
      // 脱落者は当日の奈落棟（メイン下位 4 人）の中から出る
      // 主人公が脱落した場合は終局するため、当日の記録（today）を見る
      const main = s.history[0]?.mainRanking ?? s.today.mainRanking!;
      const prison = s.history[0]?.prisonRanking ?? s.today.prisonRanking!;
      // 救いの鍵で入れ替わることがあるため、順位ではなく奈落マッチの参加者で確かめる
      expect(prison.length).toBe(4);
      expect(prison.at(-1)).toBe(out[0].id);
      if (s.actors.hero.alive) {
        expect(s.day).toBe(2);
        expect(aliveIds(s).length).toBe(11);
      }
    }
  });

  it('主人公への補正がない：CPU 操作の主人公も初日に脱落することがあり、脱落者は毎回同じではない', async () => {
    const outs = new Map<string, number>();
    const N = 120;
    for (let seed = 100; seed < 100 + N; seed++) {
      const s = freshState(seed);
      s.phase = 'morning';
      await autoAdvance(s, 2, 'morning');
      const out = Object.values(s.actors).find((a) => !a.alive)!;
      outs.set(out.id, (outs.get(out.id) ?? 0) + 1);
    }
    // CPU 操作の主人公が初日に落ちるのは約 1.2%（2,500 大会で 31 回）。120 大会では約 4 回に 1 回が 0 回になるので、出るまで最大 600 大会を見る
    let heroOut = outs.get('hero') ?? 0;
    for (let seed = 100 + N; seed < 700 && !heroOut; seed++) {
      const s = freshState(seed);
      s.phase = 'morning';
      await autoAdvance(s, 2, 'morning');
      if (!s.actors.hero.alive) heroOut++;
    }
    expect(heroOut).toBeGreaterThan(0);
    // 脱落者が固定されていない（多数の人物が脱落し得る）
    expect(outs.size).toBeGreaterThanOrEqual(6);
    // DAY1 の奈落マッチは頭脳戦 2 本（Q03/Q05）。頭脳戦が苦手なダニーは初日に落ちやすい（自動対戦で約 5 割）。
    // 2026-12-11 本人「そのままにする」（苦手な人が早く落ちるのも個性）。それでも 1 人に固定されないことは確かめる
    for (const n of outs.values()) expect(n).toBeLessThan(N * 0.6);
  }, 90_000); // 最大 600 大会を回すので、ほかの作業と重なっても時間切れにならない長さにする

  it('実装と確認が済んだ日まで通しで進み、その次の日の朝で止まる（未完成の競技を完成扱いにしない）', async () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = freshState(seed * 13);
      s.phase = 'morning';
      // 実装と確認が済んでいる最後の日
      let lastDay = 0;
      for (let d = 1; d <= 11; d++) {
        const sch = scheduleFor(d);
        if (!isImplemented(sch.main) || (sch.prisonGame && !isImplemented(sch.prisonGame))) break;
        lastDay = d;
      }
      const ok = await autoAdvance(s, lastDay + 2, 'morning');
      expect(ok).toBe(false);
      if (!s.actors.hero.alive) continue;
      if (lastDay === 11) {
        // 決勝の日：順位発表で大会が終わる。2 人のまま、優勝者が決まっている
        expect(s.day).toBe(11);
        expect(s.phase).toBe('reward');
        expect(aliveIds(s).length).toBe(2);
        expect(s.today.mainRanking!.length).toBe(2);
        for (let d = 1; d <= 10; d++) expect(s.history[d - 1].mainRanking!.length).toBe(13 - d);
        continue;
      }
      expect(s.day).toBe(lastDay + 1);
      expect(s.phase).toBe('morning');
      expect(aliveIds(s).length).toBe(12 - lastDay);
      for (let d = 1; d <= lastDay; d++) expect(s.history[d - 1].mainRanking!.length).toBe(13 - d);
    }
  }, 60_000);

  it('救いの鍵が使われても、脱落するのは奈落棟に配属された人の最下位 1 人だけ', async () => {
    let used = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const s = freshState(seed * 17);
      s.phase = 'morning';
      await autoAdvance(s, 2, 'morning', { free: seed % 10 === 0 });
      const rec = s.history[0];
      const main = rec?.mainRanking ?? s.today.mainRanking!;
      const prisonRank = rec?.prisonRanking ?? s.today.prisonRanking!;
      const rescue = rec?.rescueDay ?? s.today.rescueDay;
      const out = Object.values(s.actors).find((a) => !a.alive)!;
      expect(prisonRank.length).toBe(4);
      expect(prisonRank.at(-1)).toBe(out.id);
      expect(rescue).toBeDefined();
      expect(rescue!.order).toEqual([main[0]]);
      expect(prisonRank).not.toContain(main[0]);
      const u = rescue!.uses[0];
      if (u) {
        used++;
        expect(prisonRank).toContain(u.swapped);
        expect(prisonRank).not.toContain(u.target);
      } else expect([...prisonRank].sort()).toEqual([...main.slice(8)].sort());
    }
    console.log('DAY1 自動進行 60 回のうち、救いの鍵が使われた回数', used);
  }, 60_000);

  it('メダルは増減の合計が合う（報酬は主催者から、脱落者の分は回収）', async () => {
    const s = freshState(7);
    s.phase = 'morning';
    await autoAdvance(s, 2, 'morning', { free: true });
    const total = Object.values(s.actors).reduce((a, x) => a + x.pieces, 0);
    const granted = 5 + 3 + 3 + 2 + 2 + 2 + 1 + 1;
    // 主催者との出入り（報酬、M01 のヒントの購入など）と、脱落者から回収した分で、合計がちょうど合う
    let fromHost = 0, toHost = 0, recovered = 0;
    for (const f of s.facts) {
      const d = f.data as { from?: string; to?: string; amount?: number; pieces?: number } | undefined;
      if (f.type === 'transfer' && d?.from === 'host') fromHost += d.amount ?? 0;
      if (f.type === 'transfer' && d?.to === 'host') toHost += d.amount ?? 0;
      if (f.type === 'eliminated') recovered += d?.pieces ?? 0;
    }
    expect(total).toBe(36 + fromHost - toHost - recovered);
    expect(fromHost).toBeLessThanOrEqual(granted);
    for (const a of Object.values(s.actors)) expect(a.pieces).toBeGreaterThanOrEqual(0);
  });
});

describe('文言', () => {
  it('英語の文言キーは日本語にも存在する', () => {
    for (const k of Object.keys(enUi)) expect(Object.keys(jaUi)).toContain(k);
  });
});
