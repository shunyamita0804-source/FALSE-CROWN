/**
 * DAY3 クラウン・マッチの試作 2 本（クラウン・インサイト／クラウン・シグナル。docs/day3_proto.md）。
 * CPU だけで最後まで進むこと、漏らしてはいけない情報が見えないこと、点の付け方が企画の暫定値どおりであること。
 */
import { describe, expect, it } from 'vitest';
import { newGame, rel } from '../src/core/state';
import { engineOf, newSlot, runToEnd, stepNpcs } from '../src/core/runner';
import { NPC_IDS, type CharId } from '../src/data/characters';
import { INSIGHT, ciQuestion, isCorrect, normAnswer, type CiState } from '../src/matches/insight';
import { SIGNAL, setterGain, type CsState } from '../src/matches/signal';
import { Rng } from '../src/core/rng';
import { MATCHES } from '../src/matches/registry';

const P10: CharId[] = ['hero', ...NPC_IDS.slice(0, 9)];

describe('クラウン・インサイト', () => {
  it('表記ゆれを同じ答えとして扱う', () => {
    const q = ciQuestion('ja', 'hourglass');
    expect(isCorrect(q, 'スナドケイ')).toBe(true);
    expect(isCorrect(q, ' 砂時計 ')).toBe(true);
    expect(isCorrect(q, '時計')).toBe(false);
    expect(normAnswer('Eiffel  Tower')).toBe(normAnswer('eiffeltower'));
    expect(isCorrect(ciQuestion('ja', 'double'), '６４')).toBe(true);
  });

  it('CPU だけで 10 問を最後まで進め、早く正解するほど高い点になる', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const st = newGame({ gender: 'm', name: '試験', seed, castMode: 'default' });
      const slot = newSlot(st, 'crown_insight', P10, 'free');
      runToEnd(st, slot);
      const s = slot.state as CiState;
      expect(s.phase).toBe('done');
      expect(s.qs.length).toBe(10);
      expect(new Set(s.qs).size).toBe(10);
      for (const p of P10) {
        const want = Object.values(s.solved).reduce((a, r) => a + (r[p] ? [10, 8, 6, 4][r[p] - 1] : 0), 0);
        expect(s.pts[p]).toBe(want);
      }
      expect(engineOf('crown_insight').ranking(s).flat().sort()).toEqual([...P10].sort());
    }
  });

  it('答えている間は、ほかの人の正解も点の動きも見えない', () => {
    const s = INSIGHT.init(P10, Rng.from(3));
    for (const p of P10) INSIGHT.submit(s, p, { t: 'ready' });
    const q = ciQuestion(s.lang, s.qs[0]);
    INSIGHT.submit(s, P10[1], { t: 'answer', text: q.answers[0] });
    const v = INSIGHT.view(s, 'hero');
    expect(v.result).toBeNull();
    expect(v.pts[P10[1]]).toBe(0);
    expect(v.tiles.filter((x) => x && x !== ' ').length).toBeLessThan(q.display.replace(/\s/g, '').length);
    expect(INSIGHT.view(s, P10[1]).mySolved).toBe(1);
  });

  it('届いた予想は次の段階で見え、補助ヒントは本人だけ', () => {
    const s = INSIGHT.init(P10, Rng.from(4));
    for (const p of P10) INSIGHT.submit(s, p, { t: 'ready' });
    INSIGHT.submit(s, P10[2], { t: 'buy' });
    INSIGHT.submit(s, P10[1], { t: 'answer', text: 'あ', tellTo: 'hero', tellText: '嘘の答え' });
    expect(INSIGHT.view(s, 'hero').tipsIn.length).toBe(0);
    expect(INSIGHT.view(s, P10[2]).extra).toBeTruthy();
    expect(INSIGHT.view(s, 'hero').extra).toBeNull();
    for (const p of P10) if (!s.acted[p]) INSIGHT.submit(s, p, { t: 'answer', text: null });
    expect(s.stage).toBe(2);
    expect(INSIGHT.view(s, 'hero').tipsIn.map((x) => x.text)).toEqual(['嘘の答え']);
  });
});

describe('クラウン・シグナル', () => {
  it('出題者の点は企画の試作値の表のまま', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(setterGain)).toEqual([0, 6, 8, 6, 4, 3, 2, 1, 1, 0]);
  });

  it('CPU だけで全員が 1 回ずつ出題して終わる。点は出題と回答の合計に一致', () => {
    const spread: number[] = [];
    for (let seed = 1; seed <= 20; seed++) {
      const st = newGame({ gender: 'm', name: '試験', seed, castMode: 'default' });
      const slot = newSlot(st, 'crown_signal', P10, 'free');
      runToEnd(st, slot);
      const s = slot.state as CsState;
      expect(s.phase).toBe('done');
      expect(s.log.length).toBe(10);
      expect(new Set(s.log.map((l) => l.setter)).size).toBe(10);
      for (const p of P10) {
        const want = s.log.reduce((a, l) => a + (l.setter === p ? l.setterPts : 0) + (l.correct.includes(p) ? 4 : 0), 0);
        expect(s.pts[p]).toBe(want);
      }
      spread.push(...s.log.map((l) => l.correct.length));
    }
    // 出題者は少人数に当てさせようとする：全員正解・全員不正解ばかりにはならない
    const mid = spread.filter((n) => n >= 1 && n <= 4).length / spread.length;
    expect(mid).toBeGreaterThan(0.5);
  });

  it('お題は出題者にだけ見え、相談の予想は回答の時に届く', () => {
    const s = SIGNAL.init(P10, Rng.from(5));
    for (const p of P10) SIGNAL.submit(s, p, { t: 'ready' });
    const setter = s.setters[0];
    const other = P10.find((p) => p !== setter)!;
    expect(SIGNAL.view(s, setter).topic).toBeTruthy();
    expect(SIGNAL.view(s, other).topic).toBeNull();
    expect(SIGNAL.view(s, other).shown).toEqual([]);
    SIGNAL.submit(s, setter, { t: 'pick', hints: [0, 4, 8] });
    const ans = P10.filter((p) => p !== setter);
    SIGNAL.submit(s, ans[0], { t: 'tell', to: ans[1], topic: SIGNAL.view(s, ans[0]).options[0].id });
    expect(SIGNAL.view(s, ans[1]).tipsIn.length).toBe(0);
    for (const p of ans.slice(1)) SIGNAL.submit(s, p, { t: 'tell', to: null });
    expect(s.phase).toBe('answer');
    expect(SIGNAL.view(s, ans[1]).tipsIn.length).toBe(1);
    expect(SIGNAL.validate(s, setter, { t: 'answer', topic: null })).toBe(false);
  });

  it('どちらも開発者メニューの試作として登録されている', () => {
    expect(MATCHES.crown_insight.name).toBeTruthy();
    expect(MATCHES.crown_signal.name).toBeTruthy();
  });
});

/** 会場の時間（live）：NPC は手を出したら待ち、会場が準備完了にする。主人公も CPU で動かす */
function runLive(id: string, seed: number) {
  const st = newGame({ gender: 'm', name: '試験', seed, castMode: 'default' });
  // DAY3 には関係ができている：何組かは信頼し合っている
  for (const [a, b] of [[1, 2], [3, 4], [5, 6]]) { rel(st, P10[a], P10[b]).trust = 80; rel(st, P10[b], P10[a]).trust = 80; }
  const slot = newSlot(st, id, P10, 'free');
  const eng = engineOf(id);
  eng.live!(slot.state);
  let phases = new Set<string>();
  for (let g = 0; g < 20000 && !eng.done(slot.state); g++) {
    phases.add((slot.state as { phase: string }).phase);
    if (stepNpcs(st, slot, { includeHero: true })) continue;
    const w = eng.waiting!(slot.state);
    if (!w.length) throw new Error(`止まった ${JSON.stringify(eng.stage(slot.state))}`);
    for (const p of w) if (eng.validate(slot.state, p, { t: 'ready' })) eng.submit(slot.state, p, { t: 'ready' });
  }
  return { slot, phases };
}

describe('会場の時間（作戦会議・ホール・受付室）', () => {
  it('インサイト：3 問ごとに作戦会議が入り、約束した相手に正解を教える人が出る', () => {
    let pactTips = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const { slot, phases } = runLive('crown_insight', seed);
      const s = slot.state as CiState;
      expect(s.phase).toBe('done');
      expect(phases.has('meet')).toBe(true);
      expect(engineOf('crown_insight').stage({ ...s, phase: 'meet' } as CiState).hall).toBe(true);
      const pals = (s.pacts ?? []).map((x) => x.join());
      pactTips += s.tips.filter((x) => pals.includes(`${x.from},${x.to}`) || pals.includes(`${x.to},${x.from}`)).length;
    }
    expect(pactTips).toBeGreaterThan(0);
  });

  it('シグナル：毎ラウンド作戦会議 → 出題 → 相談と回答（1 つの会場の時間）で終わる', () => {
    for (let seed = 1; seed <= 6; seed++) {
      const { slot, phases } = runLive('crown_signal', seed);
      const s = slot.state as CsState;
      expect(s.phase).toBe('done');
      expect(s.log.length).toBe(10);
      expect(phases.has('meet')).toBe(true);
      expect(phases.has('answer')).toBe(false);
    }
  });
});
