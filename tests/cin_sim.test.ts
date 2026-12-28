/**
 * 新クラウン・インサイトの自動対戦（CIN_SIM=1 で 1000 回。ふだんは 30 回で壊れていないかだけ）。
 * CIN_LANG=en で英語の問題。
 * 結果は CIN_SIM_OUT に JSON で書く（docs/cin.md の表の元）。
 */
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { newSlot, runToEnd } from '../src/core/runner';
import { CIN, CIN_ENGINE, type CinState } from '../src/matches/cin';
import { setLang } from '../src/i18n/i18n';
import { Rng } from '../src/core/rng';
import { freshState } from './helpers';

const N = process.env.CIN_SIM ? Number(process.env.CIN_SIM) || 1000 : 30;

describe('新クラウン・インサイト：自動対戦', () => {
  it(`${N} 試合`, async () => {
    if (process.env.CIN_LANG === 'en') await setLang('en');
    const P = ALL_IDS.slice(0, 12) as CharId[];
    const sp = { n: 0, agreed: 0, fallback: 0, equal: 0, proposerMore: 0 };
    const lanes: Record<string, { at: number[]; wrong: number; final: number; n: number; retry: number }> = {};
    const st = { games: 0, solveAt: [0, 0, 0, 0], teamPts: [] as number[], splits: 0, agreed: 0, fallback: 0, equal: 0, buys: 0, reports: 0, lies: 0, liesCaught: 0, tips: 0, deals: 0, zero: 0, bottomOneTeam: 0, bottomTeamCount: [0, 0, 0, 0, 0], ties: 0, topScore: 0, creditCorr: 0, credits: [] as number[], solvedByStage: [0, 0, 0], unsolved: 0, payDeals: 0, dealKept: 0, dealLied: 0, dealMissed: 0, payDue: 0, medalDue: 0, remarks: 0, gifts: 0, giftToHero: 0 };
    for (let g = 0; g < N; g++) {
      const state = freshState(1000 + g);
      const prio = Rng.from(g).shuffle([...P]);
      const slot = newSlot(state, 'cin', P, 'main', { priority: prio });
      runToEnd(state, slot);
      const s = slot.state as CinState;
      // 試合の後の反映（密約の支払い・話題）。2 回呼んでも 1 回分だけ
      const before = state.deals.length;
      CIN_ENGINE.settle!(state, s);
      CIN_ENGINE.settle!(state, s);
      const dues = state.deals.filter((d) => d.note === 'cin:pay');
      expect(state.deals.length).toBe(before);
      st.payDue += dues.length;
      st.medalDue += (state.today.rescuePromises ?? []).length;
      st.remarks += Object.keys(state.flags).filter((k) => k.startsWith('cinRemark:')).length;
      st.payDeals = (st.payDeals ?? 0) + s.deals.filter((d) => d.pay).length;
      for (const o of s.dealOut ?? []) { if (o.kind === 'kept') st.dealKept++; else if (o.kind === 'lied') st.dealLied++; else st.dealMissed++; }
      st.games++;
      for (const tm of s.teams) {
        expect(tm.members.length).toBe(4);
        st.teamPts.push(tm.gained.reduce((a, b) => a + (b ?? 0), 0));
      }
      // 問題ごとの各チームの正解段階
      // 答えごと（4・6・8 文字）の確定：当たった段階・外れ・最終回答でまとめて出した数
      for (const r of s.results ?? []) {
        const k = `${r.lane}`;
        const e = (lanes[k] ??= { at: [0, 0, 0], wrong: 0, final: 0, n: 0, retry: 0 });
        // ラウンドの回答で×→次のラウンドへ（2026-12-10）。答えの最後の結果とは別に数える
        if (r.retry) { e.retry++; continue; }
        e.n++;
        if (r.ok) e.at[r.stage - 1]++; else e.wrong++;
        if (r.final) e.final++;
      }
      expect((s.results ?? []).filter((r) => !r.retry).length).toBe(CIN.approved.questions * 3 * 3);
      for (const tm of s.teams) for (const a of tm.adopted) void a;
      st.buys += s.buys.filter((b) => !b.void).length;
      st.reports += s.reports.length;
      st.lies += s.reports.filter((r) => r.truth === false).length;
      st.tips += s.tips.length;
      st.gifts += (s.gifts ?? []).length;
      st.giftToHero += (s.gifts ?? []).filter((g) => g.to === 'hero').length;
      st.deals += s.deals.length;
      const ranking = CIN_ENGINE.ranking(s).flat();
      const bottom = ranking.slice(-4);
      const counts = ['A', 'B', 'C'].map((id) => bottom.filter((p) => s.team[p] === id).length);
      st.bottomTeamCount[Math.max(...counts)]++;
      if (Math.max(...counts) === 4) st.bottomOneTeam++;
      st.zero += P.filter((p) => s.pts[p] === 0).length;
      st.topScore += s.pts[ranking[0]];
      // 同点（点が同じ人がいる組の数）
      const pts = P.map((p) => s.pts[p]);
      st.ties += pts.length - new Set(pts).size;
      st.credits.push(...P.map((p) => s.credit[p]));
      // 分配：成立・時間切れ・均等の割合（splitが残っていないので、チームの点の動きから見る：問題ごとの final は残る）
      for (const tm of s.teams) void tm;
      for (const e of s.splits) {
        sp.n++; if (e.how === 'agreed') sp.agreed++; else sp.fallback++;
        const v = Object.values(e.alloc); if (Math.max(...v) - Math.min(...v) <= 1) sp.equal++;
      }
      // 点の総和は正解したチームの点の総和と同じ
      expect(pts.reduce((a, b) => a + b, 0)).toBe(s.teams.reduce((a, tm) => a + tm.gained.reduce((x, y) => x + (y ?? 0), 0), 0));
    }
    // 分配の成立
    const out = {
      games: st.games,
      lanes: Object.fromEntries(Object.entries(lanes).map(([k, e]) => [k, { okAtStage: e.at.map((x) => +(x / e.n).toFixed(3)), wrong: +(e.wrong / e.n).toFixed(3), byFinal: +(e.final / e.n).toFixed(3), retryPerLane: +(e.retry / e.n).toFixed(3) }])),
      teamAvgPts: +(st.teamPts.reduce((a, b) => a + b, 0) / st.teamPts.length).toFixed(1),
      buysPerGame: +(st.buys / st.games).toFixed(1),
      reportsPerGame: +(st.reports / st.games).toFixed(1),
      liesPerGame: +(st.lies / st.games).toFixed(2),
      giftsPerGame: +(st.gifts / st.games).toFixed(2),
      giftToHeroPerGame: +(st.giftToHero / st.games).toFixed(2),
      tipsPerGame: +(st.tips / st.games).toFixed(2),
      dealsPerGame: +(st.deals / st.games).toFixed(2),
      zeroPlayersPerGame: +(st.zero / st.games).toFixed(2),
      bottom4FromOneTeam: +(st.bottomOneTeam / st.games).toFixed(3),
      bottom4MaxSameTeam: st.bottomTeamCount,
      tiedPairsPerGame: +(st.ties / st.games).toFixed(2),
      topScoreAvg: +(st.topScore / st.games).toFixed(1),
      dealOutPerGame: { kept: +(st.dealKept / st.games).toFixed(2), lied: +(st.dealLied / st.games).toFixed(2), missed: +(st.dealMissed / st.games).toFixed(2) },
      payDealsPerGame: +(st.payDeals / st.games).toFixed(2), payDuePerGame: +(st.payDue / st.games).toFixed(2), rescuePromisesPerGame: +(st.medalDue / st.games).toFixed(2), heroRemarksPerGame: +(st.remarks / st.games).toFixed(2),
      splits: sp.n, splitAgreed: +(sp.agreed / Math.max(1, sp.n)).toFixed(3), splitEqual: +(sp.equal / Math.max(1, sp.n)).toFixed(3),
    };
    if (process.env.CIN_SIM_OUT) writeFileSync(process.env.CIN_SIM_OUT, JSON.stringify(out, null, 1));
    console.log(JSON.stringify(out));
    expect(st.games).toBe(N);
  }, 600000);
});
