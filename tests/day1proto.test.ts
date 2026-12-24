/**
 * DAY1 試作（アセンブル・テスト → クラウン・ゲート）の決まりと、CPU だけの試行での偏り（docs/day1_proto.md）。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { buildCtx, newSlot, runToEnd } from '../src/core/runner';
import { rngOf } from '../src/core/state';
import { ASM, ASM_ENGINE, ASM_ROUNDS, limitTenths, scoreOf, standings, type AsmState } from '../src/matches/asm';
import { atMost, CG, CG_ROUNDS, GATES, type CgState, type Gate } from '../src/matches/cg';
import { LS } from '../src/matches/ls';
import { freeCount, solve } from '../src/matches/poly';
import { Rng } from '../src/core/rng';
import { freshState, simulate } from './helpers';
import { autoAdvance } from '../src/core/autoplay';
import { CONFIG, scheduleFor } from '../src/data/config';
import { applyGateSocial, assemblySlot, finishAssembly, innerSplits, splitByPriority, testAppeal, usesTiePriority } from '../src/core/day1proto';
import { startMorning } from '../src/core/tournament';
const startMorningOnly = (s: ReturnType<typeof freshState>) => startMorning(s);

describe('アセンブル・テスト', () => {
  it('得点：完成は基本点＋残り 0.1 秒ごとの点、時間切れは埋めた割合の部分点（完成より必ず低い）', () => {
    const s = newSlot(freshState(1), 'asm', ALL_IDS, 'free').state as AsmState;
    const pz = s.puzzles[0];
    const full = solve(pz, 1e6).placed;
    const lim = limitTenths(0);
    expect(scoreOf(pz, full, 345, 0)).toMatchObject({ complete: true, tenths: 345, score: ASM.completeBase + (lim - 345) * ASM.perTenthLeft });
    const part = scoreOf(pz, full.slice(0, 2), lim, 0);
    expect(part.complete).toBe(false);
    expect(part.score).toBe(Math.floor((ASM.partialMax * part.covered) / freeCount(pz)));
    expect(part.score).toBeLessThan(ASM.completeBase);
    // 時間切れぎりぎりの完成でも、部分点より高い
    expect(scoreOf(pz, full, lim, 0).score).toBeGreaterThan(scoreOf(pz, full.slice(0, -1), lim, 0).score);
  });

  it('順位：合計点 → 完成数 → 合計時間 → 後のラウンドの得点 → 抽選。全員が 1 人ずつに決まり、決め手が分かる', () => {
    const players = ALL_IDS.slice(0, 5);
    const mk = (score: number, complete: boolean, tenths: number) => ({ complete, covered: 0, free: 10, tenths, score });
    const st = {
      players,
      lottery: [players[4], players[3], players[2], players[1], players[0]],
      results: {
        [players[0]]: [mk(1500, true, 100), mk(500, false, 900)],
        [players[1]]: [mk(1000, true, 600), mk(1000, true, 900)], // 合計同じ・完成数が多い
        [players[2]]: [mk(500, false, 600), mk(1000, false, 900)],
        [players[3]]: [mk(1000, false, 600), mk(500, false, 900)], // 2 と合計・完成数・時間が同じ、第 2 ラウンドが低い
        [players[4]]: [mk(1000, false, 600), mk(500, false, 900)], // 3 と完全に同じ → 抽選
      },
    } as unknown as AsmState;
    const rows = standings(st);
    expect(rows.map((r) => r.id)).toEqual([players[1], players[0], players[2], players[4], players[3]]);
    expect(rows.map((r) => r.by)).toEqual([null, 'count', 'score', 'round', 'lottery']);
    expect(rows[1].gap).toBe(0);
    expect(rows[2].gap).toBe(500);
    expect(ASM_ENGINE.ranking(st).every((g) => g.length === 1)).toBe(true);
  });

  it('CPU だけの試行：能力で差は出るが、順位は固定されない（同じ人が毎回 1 位にならない）', () => {
    const first: Record<string, number> = {};
    const pos: Record<string, number[]> = {};
    const doneRate = new Array(ASM_ROUNDS).fill(0);
    const N = 60;
    for (let seed = 1; seed <= N; seed++) {
      const { slot, ranking } = simulate('asm', seed);
      const s = slot.state as AsmState;
      first[ranking[0][0]] = (first[ranking[0][0]] ?? 0) + 1;
      ranking.forEach((g, i) => (pos[g[0]] ??= []).push(i + 1));
      for (let r = 0; r < ASM_ROUNDS; r++) doneRate[r] += s.players.filter((p) => s.results[p][r].complete).length / s.players.length;
      expect(ranking.length).toBe(12);
    }
    const maxFirst = Math.max(...Object.values(first));
    const avg = Object.fromEntries(Object.entries(pos).map(([k, v]) => [k, +(v.reduce((a, b) => a + b, 0) / v.length).toFixed(2)]));
    console.log('asm 1位の回数', first, '平均順位', avg, '完成率', doneRate.map((x) => +(x / N).toFixed(2)));
    // 2026-12-01 本人の能力の調整（論理 10 のユリウスが抜けて強い）で 6 割前後。固定（毎回 1 位）ではない
    expect(maxFirst / N).toBeLessThan(0.7);
    // 完成できない人も出る（最終ラウンドの完成率は 100% ではない）
    expect(doneRate[ASM_ROUNDS - 1] / N).toBeLessThan(0.97);
  });

  it('時間は操作できるようになってから：説明（準備）の段階には制限時間が無い', () => {
    const s = newSlot(freshState(2), 'asm', ALL_IDS, 'free').state as AsmState;
    expect(ASM_ENGINE.stage(s).time).toBeUndefined();
    for (const p of s.players) ASM_ENGINE.submit(s, p, { t: 'ready' });
    expect(ASM_ENGINE.stage(s).time).toBe(limitTenths(0) * 100);
  });
});

const run = (seed: number, opts?: Record<string, unknown>) => simulate('cg', seed, ALL_IDS, opts);

describe('クラウン・ゲート', () => {
  it('定員以内なら一人ずつ点数、超えたらその門の全員が 0 点、白は無制限', () => {
    const state = freshState(3);
    const slot = newSlot(state, 'cg', ALL_IDS, 'free');
    const s = slot.state as CgState;
    for (const p of s.players) CG.submit(s, p, { t: 'ready' });
    const c = s.conf[0];
    // 赤に定員＋1 人、青に定員ちょうど、残りは未選択（白）
    const ids = [...s.players];
    const red = ids.slice(0, c.red.cap + 1);
    const blue = ids.slice(c.red.cap + 1, c.red.cap + 1 + c.blue.cap);
    for (const p of red) CG.submit(s, p, { t: 'pick', gate: 'red' });
    for (const p of blue) CG.submit(s, p, { t: 'pick', gate: 'blue' });
    for (const p of ids) CG.submit(s, p, { t: 'ready' });
    const h = s.history[0];
    expect(h.over.red).toBe(true);
    expect(h.over.blue).toBe(false);
    for (const p of red) expect(h.gain[p]).toBe(0);
    for (const p of blue) expect(h.gain[p]).toBe(c.blue.pts);
    const rest = ids.filter((p) => !red.includes(p) && !blue.includes(p));
    for (const p of rest) { expect(h.picks[p]).toBe('white'); expect(h.gain[p]).toBe(c.white); }
    // 未選択のまま締切になった人は白で、記録に残る
    expect(h.auto.sort()).toEqual(rest.sort());
  });

  it('他人の未公開の選択は、どの view にも出ない（公開後は全員分が出る）', () => {
    const state = freshState(4);
    const slot = newSlot(state, 'cg', ALL_IDS, 'free');
    const s = slot.state as CgState;
    for (const p of s.players) CG.submit(s, p, { t: 'ready' });
    const secret = ALL_IDS[3];
    CG.submit(s, secret, { t: 'pick', gate: 'blue' });
    for (const p of s.players) {
      const v = CG.view(s, p);
      if (p === secret) expect(v.myPick).toBe('blue');
      else expect(v.myPick).toBeNull();
      expect(JSON.stringify(v)).not.toContain('"pick"');
      expect(v.history.length).toBe(0);
    }
    expect(CG.view(s, 'spectator').myPick).toBeNull();
  });

  it('同点はアセンブルの優先順位で決まる（各回の高得点比較や決定戦は使わない）', () => {
    const pri = [...ALL_IDS].reverse();
    const state = freshState(5);
    const slot = newSlot(state, 'cg', ALL_IDS, 'free', { priority: pri });
    const s = slot.state as CgState;
    // 全員が毎回白：全員同点
    for (let r = 0; r < CG_ROUNDS; r++) {
      for (const p of s.players) CG.submit(s, p, { t: 'ready' });
      for (const p of s.players) CG.submit(s, p, { t: 'ready' });
      for (const p of s.players) CG.submit(s, p, { t: 'ready' });
    }
    expect(CG.done(s)).toBe(true);
    const ranking = CG.ranking(s);
    expect(ranking.every((g) => g.length === 1)).toBe(true);
    expect(ranking.flat()).toEqual(pri);
    // 優先順位が無い（試作の外で使う）時は、同点のまま共通決定戦へ回す
    const s2 = newSlot(freshState(5), 'cg', ALL_IDS, 'free').state as CgState;
    s2.totals = Object.fromEntries(ALL_IDS.map((p) => [p, 3]));
    s2.phase = 'done';
    expect(CG.ranking(s2).length).toBe(1);
  });

  it('約束しても行動は強制されない。公開後に、約束の相手・門・守ったかが残る', () => {
    const state = freshState(6);
    const slot = newSlot(state, 'cg', ALL_IDS, 'free');
    const s = slot.state as CgState;
    const [a, b, c] = ALL_IDS;
    for (const p of s.players) CG.submit(s, p, { t: 'ready' });
    CG.submit(s, a, { t: 'offer', kind: 'propose', to: [b, c], terms: { [a]: 'red', [b]: 'blue', [c]: 'red' } });
    const o = s.offers[0];
    CG.submit(s, b, { t: 'reply', offer: o.id, yes: true });
    CG.submit(s, c, { t: 'reply', offer: o.id, yes: false });
    // 各人の承諾の状態が、提案した人にも加わった人にも見える
    expect(CG.view(s, a).promises[0].replies).toEqual({ [b]: 'yes', [c]: 'no' });
    expect(CG.view(s, c).promises[0].replies[b]).toBe('yes');
    CG.submit(s, a, { t: 'pick', gate: 'red' });
    CG.submit(s, b, { t: 'pick', gate: 'white' }); // 承諾したが別の門
    for (const p of s.players) CG.submit(s, p, { t: 'ready' });
    const pr = CG.view(s, a).promises[0];
    expect(pr.kept).toMatchObject({ [a]: true, [b]: false });
    // b の言った門と行動の食い違いが、a の記録に残る（次のラウンドの判断材料）
    expect(CG.view(s, b).heard.find((h) => h.from === a)?.matched).toBe(true);
  });

  it('主人公との約束と実際の選択を照合し、相手が覚える（守った・破った・破られた）。謝る理由にもなる', () => {
    const state = freshState(6);
    const slot = newSlot(state, 'cg', ALL_IDS, 'free');
    const s = slot.state as CgState;
    const [b, c] = ALL_IDS.filter((x) => x !== 'hero');
    for (const p of s.players) CG.submit(s, p, { t: 'ready' });
    CG.submit(s, 'hero', { t: 'offer', kind: 'propose', to: [b], terms: { hero: 'red', [b]: 'blue' } });
    CG.submit(s, b, { t: 'reply', offer: s.offers[0].id, yes: true });
    CG.submit(s, 'hero', { t: 'offer', kind: 'propose', to: [c], terms: { hero: 'red', [c]: 'blue' } });
    CG.submit(s, c, { t: 'reply', offer: s.offers[1].id, yes: true });
    CG.submit(s, 'hero', { t: 'pick', gate: 'red' });
    CG.submit(s, b, { t: 'pick', gate: 'blue' });
    CG.submit(s, c, { t: 'pick', gate: 'white' });
    for (const p of s.players) CG.submit(s, p, { t: 'ready' });
    applyGateSocial(state, s);
    expect(state.flags[`gatePromise:${b}`]).toBe('kept');
    expect(state.flags[`gatePromise:${c}`]).toBe('theyBroke');
  });

  it('同じ相手への同じ話は、1 ラウンドに 1 回（提案は別案を含めて 2 回）', () => {
    const s = newSlot(freshState(7), 'cg', ALL_IDS, 'free').state as CgState;
    const [a, b] = ALL_IDS;
    for (const p of s.players) CG.submit(s, p, { t: 'ready' });
    expect(CG.validate(s, a, { t: 'offer', kind: 'ask', to: b })).toBe(true);
    CG.submit(s, a, { t: 'offer', kind: 'ask', to: b });
    expect(CG.validate(s, a, { t: 'offer', kind: 'ask', to: b })).toBe(false);
    expect(CG.validate(s, a, { t: 'offer', kind: 'ask', to: a })).toBe(false);
  });

  it('会場の時間（live）：準備完了の後も締切までは選び直せる。準備完了を取り消せる', () => {
    const s = newSlot(freshState(8), 'cg', ALL_IDS, 'free').state as CgState;
    CG.live!(s);
    for (const p of s.players) CG.submit(s, p, { t: 'ready' });
    CG.submit(s, 'hero', { t: 'pick', gate: 'red' });
    CG.submit(s, 'hero', { t: 'ready' });
    expect(CG.validate(s, 'hero', { t: 'pick', gate: 'blue' })).toBe(true);
    CG.submit(s, 'hero', { t: 'pick', gate: 'blue' });
    CG.submit(s, 'hero', { t: 'unready' });
    expect(s.ready.hero).toBe(false);
    expect(CG.view(s, 'hero').myPick).toBe('blue');
    // NPC は方針を出しても、画面が準備完了を出すまで待つ
    const npc = ALL_IDS.find((x) => x !== 'hero')!;
    CG.submit(s, npc, { t: 'plan', gate: 'white', req: [], wait: true });
    expect(CG.pending(s)).not.toContain(npc);
    expect(CG.waiting!(s)).toContain(npc);
  });

  it('保存と再開：途中の状態を JSON にして戻しても、同じ手で同じ結果になる', () => {
    const a = freshState(9);
    const slot = newSlot(a, 'cg', ALL_IDS, 'free', { priority: [...ALL_IDS] });
    for (let i = 0; i < 40; i++) {
      const s = slot.state as CgState;
      const pend = CG.pending(s);
      if (!pend.length) break;
      const p = pend[0];
      CG.submit(s, p, CG.ai(CG.view(s, p), buildCtx(a, p, 'cg', rngOf(a))));
    }
    const saved = JSON.parse(JSON.stringify({ state: a, slot }));
    runToEnd(a, slot);
    const b = saved.state;
    runToEnd(b, saved.slot);
    expect(saved.slot.state.totals).toEqual((slot.state as CgState).totals);
  });

  it('CPU だけの試行：あふれる門もあれば、白に逃げる人もいる。勝つ人は固定されない', () => {
    // 40 回だと 1 位の割合の揺れが大きく（本当は 3 割強でも 4 割に届く）、上限の判定が偶然で決まるため 120 回（2026-12-23）
    const N = 120;
    const first: Record<string, number> = {};
    const gates: Record<Gate, number> = { red: 0, blue: 0, white: 0 };
    let over = 0;
    let promises = 0;
    let kept = 0;
    let lied = 0;
    let said = 0;
    for (let seed = 1; seed <= N; seed++) {
      const { slot, ranking } = run(seed, { priority: [...ALL_IDS] });
      const s = slot.state as CgState;
      first[ranking[0][0]] = (first[ranking[0][0]] ?? 0) + 1;
      for (const h of s.history) {
        for (const g of GATES) gates[g] += h.counts[g];
        if (h.over.red) over++;
        if (h.over.blue) over++;
      }
      for (const o of s.offers) {
        if (o.kind === 'propose') for (const m of [o.from, ...o.to]) {
          if (m !== o.from && o.replies[m] !== 'yes') continue;
          if (m === o.from && !o.to.some((x) => o.replies[x] === 'yes')) continue;
          promises++;
          if (s.history[o.round].picks[m] === o.terms![m]) kept++;
        }
        if (o.kind === 'ask' && o.answer && o.answer !== 'secret') { said++; if (s.history[o.round].picks[o.to[0]] !== o.answer) lied++; }
      }
    }
    const tot = gates.red + gates.blue + gates.white;
    console.log('cg 1位', first, '門の割合', Object.fromEntries(GATES.map((g) => [g, +(gates[g] / tot).toFixed(2)])), 'あふれ/門', +(over / (N * CG_ROUNDS * 2)).toFixed(2), '約束を守った割合', +(kept / Math.max(1, promises)).toFixed(2), `(${promises})`, '言った門と違った割合', +(lied / Math.max(1, said)).toFixed(2), `(${said})`);
    expect(Math.max(...Object.values(first)) / N).toBeLessThan(0.4);
    expect(over).toBeGreaterThan(0);
    // 2026-12-01 能力の調整で読みの浅い人が増え、あふれは 6 割強
    expect(over / (N * CG_ROUNDS * 2)).toBeLessThan(0.7);
    expect(gates.white).toBeGreaterThan(0);
    expect(promises).toBeGreaterThan(0);
    expect(kept / promises).toBeGreaterThan(0.4);
    expect(kept / promises).toBeLessThan(1);
  });

  it('定員の確率計算', () => {
    expect(atMost([1, 1, 0], 1)).toBeCloseTo(0);
    expect(atMost([0.5, 0.5], 0)).toBeCloseTo(0.25);
    expect(atMost([0.5, 0.5], 2)).toBeCloseTo(1);
    void Rng;
  });
});

describe('DAY1 試作の通し（CPU だけ）', () => {
  const proto = (seed: number) => {
    const s = freshState(seed);
    s.flags.proto = 'day1';
    s.lineup!.main[0] = 'cg';
    s.phase = 'morning';
    return s;
  };
  it('テスト → 交流 → クラウン・ゲート → 今までの報酬・棟分け。優先順位が保存され、本戦の同点に使われる', async () => {
    for (let seed = 1; seed <= 12; seed++) {
      const s = proto(seed);
      const before = Object.fromEntries(ALL_IDS.map((p) => [p, s.actors[p].pieces]));
      expect(await autoAdvance(s, 1, 'reward', { free: seed <= 3 })).toBe(true);
      expect(s.assembly?.done).toBe(true);
      expect(s.tiePriority?.length).toBe(12);
      // テストの得点は、メダルに足さない
      const ranking = s.today.mainRanking!;
      expect(ranking.length).toBe(12);
      const scores = s.today.mainScores!;
      for (let i = 1; i < ranking.length; i++) {
        const a = scores[ranking[i - 1]]!;
        const b = scores[ranking[i]]!;
        expect(a).toBeGreaterThanOrEqual(b);
        if (a === b) expect(s.tiePriority!.indexOf(ranking[i - 1])).toBeLessThan(s.tiePriority!.indexOf(ranking[i]));
      }
      // 報酬は今までの表のまま（生活棟の上位から）。テストの結果ではメダルは動かない（自由時間の取引が無い試行で確かめる）
      const rewards = CONFIG.economy.m01Rewards;
      // ゲートの中の門の依頼（前払い）と、管理人の窓口への代金で動いたメダルは除いて比べる
      const gateNet = (p: CharId) => s.facts.filter((f) => f.type === 'transfer' && (f.text.startsWith('cg:request:') || f.text.startsWith('cg:desk:'))).reduce((a, f) => a + (f.data!.to === p ? Number(f.data!.amount) : 0) - (f.data!.from === p ? Number(f.data!.amount) : 0), 0);
      if (seed > 3) ranking.slice(0, 12 - scheduleFor(1).prison).forEach((p, i) => expect(s.actors[p].pieces - before[p] - gateNet(p)).toBe(rewards[i] ?? 0));
      expect(ranking.slice(-scheduleFor(1).prison).every((p) => s.actors[p].house === 'prison')).toBe(true);
      expect(s.flags.tiebreaks ?? 0).toBe(0);
      // その後も大会は続く（DAY2 の朝へ。主人公が奈落マッチで脱落した試行は、そこで終わる）
      const ok = await autoAdvance(s, 2, 'morning');
      expect(ok || !s.actors.hero.alive).toBe(true);
      if (ok) expect(s.day).toBe(2);
    }
  });

  it('テストの途中で保存して再開しても、同じ試合が続く', async () => {
    const s = proto(31);
    startMorningOnly(s);
    const slot = assemblySlot(s);
    const st = slot.state as AsmState;
    for (const p of st.players) ASM_ENGINE.submit(st, p, { t: 'ready' });
    const saved = JSON.parse(JSON.stringify(s));
    expect(saved.assembly.slot.state.phase).toBe('solve');
    expect(assemblySlot(saved).state).toEqual(saved.assembly.slot.state);
    runToEnd(saved, saved.assembly.slot);
    finishAssembly(saved);
    expect(saved.tiePriority.length).toBe(12);
    // 2 回呼んでも、公開と保存は 1 回だけ
    const n = Object.keys(saved.infos).length;
    finishAssembly(saved);
    expect(Object.keys(saved.infos).length).toBe(n);
  });

  it('交流：テストの上位に声が集まりすぎない（声のかかっている人ほど魅力が下がる）', () => {
    const s = proto(41);
    s.tiePriority = [...ALL_IDS];
    const top = ALL_IDS[0];
    const fan = ALL_IDS[5];
    const a0 = testAppeal(s, fan, top);
    // top に約束が 3 件ある状態
    for (const x of ALL_IDS.slice(6, 9)) s.deals.push({ id: `d${x}`, day: 1, from: x, to: top, kind: 'pledge', payNow: 0, payOnSuccess: 0, untilDay: 3, status: 'active', witnesses: [], createdAt: 0 });
    expect(testAppeal(s, fan, top)).toBeLessThan(a0);
    // DAY2 以降は使わない（パズルの実績は初日の材料）
    s.day = 2;
    expect(testAppeal(s, fan, top)).toBe(0);
  });
});

void ({} as CharId);

describe('アセンブル・テストの優先順位を使う競技（本人の決定 2026-11-29）', () => {
  const withPrio = () => { const s = freshState(5); s.tiePriority = [...ALL_IDS].reverse(); return s; };
  it('通常のクラウン・マッチ：主得点・副得点で分かれなかった同点だけ、優先順位で分ける', () => {
    const s = withPrio();
    const [a, b, c, d] = ALL_IDS;
    const r = splitByPriority(s, 'm03', 'main', [[a], [b, c], [d]]);
    expect(r.groups).toEqual([[a], [c], [b], [d]]);
    expect(r.splits).toEqual([[c, b]]);
  });
  it('奈落マッチ・M11 決勝・裏ゲーム・生活の遊びには使わない（今までの決着のまま）', () => {
    const s = withPrio();
    const g = [[ALL_IDS[0], ALL_IDS[1]]];
    for (const [id, kind] of [['p01', 'prison'], ['m11', 'main'], ['m11', 'final'], ['fin', 'main'], ['h02', 'hidden'], ['s02', 'sub']] as const) {
      expect(usesTiePriority(s, id, kind)).toBe(false);
      expect(splitByPriority(s, id, kind, g).groups).toEqual(g);
    }
  });
  it('テストをしていない大会（旧セーブ）は順位を付けず、今までの同点処理のまま', () => {
    const s = freshState(5);
    const g = [[ALL_IDS[0], ALL_IDS[1]]];
    expect(s.tiePriority).toBeUndefined();
    expect(splitByPriority(s, 'm03', 'main', g)).toEqual({ groups: g, splits: [] });
  });
  it('競技の中で優先順位を使う競技の注記：優先順位で並びが決まった所だけを拾う', () => {
    const [a, b, c, d] = ALL_IDS;
    const pts = { [a]: 5, [b]: 5, [c]: 2, [d]: 5 } as Record<string, number>;
    const eng = { ranking: (s: { priority: CharId[] }) => [a, b, c, d].sort((x, y) => pts[y] - pts[x] || s.priority.indexOf(x) - s.priority.indexOf(y)).map((x) => [x]) };
    expect(innerSplits(eng, { priority: [d, a, c, b] })).toEqual([[d, a, b]]);
    expect(innerSplits(eng, {})).toEqual([]);
  });
  it('サバイバルの注記：同じステージで倒れても、不足の差で決まった所には「同点」と書かない', () => {
    const [a, b, c] = ALL_IDS;
    const man = (deficit: number) => ({ alive: false, died: 3, deficit, g: { w: 0, f: 0, r: 0, t: 0 } });
    const s = { players: [a, b, c], priority: [c, b, a], p: { [a]: man(2), [b]: man(5), [c]: man(5) } } as never;
    expect(innerSplits(LS, s)).toEqual([[c, b]]);
  });
  it('DAY1 試作の大会は、DAY2 以降のクラウン・マッチも優先順位で同点を決め、決定戦を使わない', async () => {
    let checked = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const s = freshState(seed);
      s.flags.proto = 'day1';
      s.lineup!.main[0] = 'cg';
      s.phase = 'morning';
      if (!(await autoAdvance(s, 3, 'morning'))) continue;
      checked++;
      expect(s.tiePriority?.length).toBe(12);
      expect(s.flags.tiebreaks ?? 0).toBe(0);
    }
    expect(checked).toBeGreaterThan(0);
  });
});
