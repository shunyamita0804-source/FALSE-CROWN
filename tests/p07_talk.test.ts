/**
 * P07 ブラック＆ホワイトの相談（全競技共通の会話の札を奈落マッチで使う）。
 * 出せる札の決まり、約束の効き目（狙われた人が最下位になりやすい）、答え合わせ、結果の一言。
 */
import { describe, expect, it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { Rng } from '../src/core/rng';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { P07, ROUNDS, activePact, p07Reactions, type P07State } from '../src/matches/p07';
import { buildCtx, newSlot } from '../src/core/runner';
import { freshState, simulate } from './helpers';

const three = (seed: number) => Rng.from(seed).shuffle([...ALL_IDS.filter((x) => x !== 'hero').slice(seed % 8, (seed % 8) + 3)]) as CharId[];
const toBreak = (s: P07State) => { s.round = 3; s.turn = 0; s.phase = 'break'; s.ready = Object.fromEntries(s.players.map((p) => [p, false])); s.acted = {}; };

describe('P07 ブラック＆ホワイトの相談（共通の札）', () => {
  it('相談の時間だけ、1 人に 1 回ずつ出せる。自分や相手を狙う約束は出せない', () => {
    const s = P07.init(['hero', ALL_IDS[1], ALL_IDS[2]] as CharId[], Rng.from(1), {}) as P07State;
    const [a, b] = s.players.filter((p) => p !== 'hero');
    expect(P07.validate(s, 'hero', { t: 'pact', to: a, target: b })).toBe(false); // 対戦中
    toBreak(s);
    expect(P07.validate(s, 'hero', { t: 'pact', to: a, target: a })).toBe(false);
    expect(P07.validate(s, 'hero', { t: 'pact', to: a, target: 'hero' })).toBe(false);
    expect(P07.validate(s, 'hero', { t: 'pact', to: a, target: b })).toBe(true);
    P07.submit(s, 'hero', { t: 'pact', to: a, target: b });
    expect(P07.validate(s, 'hero', { t: 'pact', to: a, target: b })).toBe(false);
    // a あての話は a にしか見えない。b には何も見えない
    expect(P07.view(s, a).inbox).toEqual([{ kind: 'pact', id: 1, from: 'hero', target: b }]);
    expect(P07.view(s, b).pacts.length).toBe(0);
    expect(P07.pending(s)[0]).toBe(a);
    P07.submit(s, a, { t: 'reply', id: 1, yes: true, will: false });
    // 相手が守るつもりかは見えない
    expect(P07.view(s, 'hero').pacts[0]).toMatchObject({ reply: 'yes', myWill: true });
    expect(JSON.stringify(P07.view(s, 'hero').pacts)).not.toContain('"will"');
    P07.submit(s, 'hero', { t: 'ask', to: b });
    P07.submit(s, b, { t: 'answer', id: 2, target: 'hero', sincere: true });
    expect(P07.view(s, 'hero').asks[0]).toMatchObject({ answer: 'hero', answered: true });
    expect(JSON.stringify(P07.view(s, 'hero').asks)).not.toContain('sincere');
  });

  it('全員が準備完了の後に最後の返事をしても、対戦が再開する（止まらない）', () => {
    for (const kind of ['pact', 'ask'] as const) {
      const s = P07.init(['hero', ALL_IDS[1], ALL_IDS[2]] as CharId[], Rng.from(4), {}) as P07State;
      const [a, b] = s.players.filter((p) => p !== 'hero');
      toBreak(s);
      P07.submit(s, a, { t: 'ready' });
      P07.submit(s, 'hero', kind === 'pact' ? { t: 'pact', to: a, target: b } : { t: 'ask', to: a });
      P07.submit(s, b, { t: 'ready' });
      P07.submit(s, 'hero', { t: 'ready' });
      expect(s.phase).toBe('break');
      P07.submit(s, a, kind === 'pact' ? { t: 'reply', id: 1, yes: true, will: true } : { t: 'answer', id: 1, target: b, sincere: true });
      expect(s.phase).toBe('play');
      expect(P07.pending(s).length).toBe(1);
    }
  });

  it('約束は対戦の終わりに答え合わせ：終盤に、相手の駒を狙う人の駒より多く返したら破った。結果の一言が返る', () => {
    const s = P07.init(['hero', ALL_IDS[1], ALL_IDS[2]] as CharId[], Rng.from(2), {}) as P07State;
    const [a, b] = s.players.filter((p) => p !== 'hero');
    const seat = (p: CharId) => s.players.indexOf(p);
    toBreak(s);
    P07.submit(s, 'hero', { t: 'pact', to: a, target: b });
    P07.submit(s, a, { t: 'reply', id: 1, yes: true, will: false });
    // 序盤（空きマスが多い間）に返した駒は数えない
    s.log.push({ round: 3, seat: seat('hero'), cell: 0, flipped: [9], was: [seat(a)] });
    for (let i = 0; i < 15; i++) s.log.push({ round: 3, seat: i % 3, cell: 1, flipped: [] });
    // 終盤：主人公は b の駒を 2 個、a は主人公の駒を 3 個と b の駒を 1 個返した
    s.log.push({ round: 7, seat: seat('hero'), cell: 0, flipped: [1, 2], was: [seat(b), seat(b)] });
    s.log.push({ round: 7, seat: seat(a), cell: 3, flipped: [4, 5, 6, 7], was: [seat('hero'), seat('hero'), seat('hero'), seat(b)] });
    s.phase = 'play'; s.round = ROUNDS - 1; s.turn = 2;
    const mover = P07.pending(s)[0];
    const lg = P07.view(s, mover).legal;
    P07.submit(s, mover, lg.kind === 'pass' ? { t: 'pass' } : { t: 'put', cell: lg.cells[0] });
    expect(P07.done(s)).toBe(true);
    const pact = s.pacts[0];
    expect(pact.kept).toMatchObject({ hero: true, [a]: false });
    expect(pact.flips![a]).toMatchObject({ partner: 3 });
    expect(pact.flips!.hero.partner).toBe(0);
    const v = P07.view(s, 'hero');
    expect(p07Reactions(v, 3, { cold: () => false })).toEqual([{ who: a, key: 'r_mybreak_sorry', n: 3 }]);
    expect(p07Reactions(v, 3, { cold: () => true })[0].key).toBe('r_mybreak_cold');
    expect(p07Reactions(P07.view(s, a), 3)[0]).toMatchObject({ who: 'hero', key: 'r_broken' });
  });

  it('別の人の誘いに乗り換えると、前の約束は守らない', () => {
    const s = P07.init(['hero', ALL_IDS[1], ALL_IDS[2]] as CharId[], Rng.from(3), {}) as P07State;
    const [a, b] = s.players.filter((p) => p !== 'hero');
    toBreak(s);
    P07.submit(s, 'hero', { t: 'pact', to: a, target: b });
    P07.submit(s, a, { t: 'reply', id: 1, yes: true, will: true });
    P07.submit(s, b, { t: 'pact', to: a, target: 'hero' });
    P07.submit(s, a, { t: 'reply', id: 2, yes: true, will: true });
    expect(s.pacts[0].will[a]).toBe(false);
    expect(activePact(P07.view(s, a))!.target).toBe('hero');
    // 主人公には、乗り換えられたことは見えない
    expect(P07.view(s, 'hero').pacts.length).toBe(1);
  });

  it('約束の効き目：同じ種で、2 人が組んだ回は、狙われた人の駒が減り、最下位になりやすい（選んでも変わらない札ではない）', () => {
    const N = Number(process.env.LAB_N ?? 600);
    const play = (seed: number, withPact: boolean) => {
      const state = freshState(seed);
      const slot = newSlot(state, 'p07', three(seed), 'free');
      const st = slot.state as P07State;
      const [t, a, b] = st.players;
      for (let g = 0; g < 5000 && !P07.done(st); g++) {
        const p = P07.pending(st)[0];
        if (st.phase === 'break') {
          // 相談：最初の相談だけ a と b が組む（ほかの話は無し）
          if (withPact && st.round === Number(process.env.PR ?? 3) && !st.pacts.length) { P07.submit(st, a, { t: 'pact', to: b, target: t, will: true }); P07.submit(st, b, { t: 'reply', id: 1, yes: true, will: true }); }
          P07.submit(st, p, { t: 'ready' });
          continue;
        }
        let mv = P07.ai(P07.view(st, p), buildCtx(state, p, 'p07', Rng.from(`${seed}:${g}`)));
        if (!P07.validate(st, p, mv)) mv = P07.defaultMove(st, p);
        P07.submit(st, p, mv);
      }
      const rank = P07.ranking(st);
      return { cnt: P07.scores(st)[t]!, last: rank[rank.length - 1].includes(t), kept: st.pacts[0]?.kept };
    };
    let c0 = 0; let c1 = 0; let l0 = 0; let l1 = 0; let kept = 0;
    for (let seed = 1; seed <= N; seed++) {
      const x = play(seed, false); const y = play(seed, true);
      c0 += x.cnt; c1 += y.cnt; if (x.last) l0++; if (y.last) l1++;
      if (y.kept && Object.values(y.kept).every(Boolean)) kept++;
    }
    const line = `p07 pact effect (N=${N}): target pieces ${(c0 / N).toFixed(2)} -> ${(c1 / N).toFixed(2)}, target last ${(l0 / N).toFixed(2)} -> ${(l1 / N).toFixed(2)}, both judged kept ${(kept / N).toFixed(2)}`;
    if (process.env.LAB_OUT) appendFileSync(process.env.LAB_OUT, line + '\n');
    expect(c1 / N).toBeLessThan(c0 / N);
    expect(l1).toBeGreaterThan(l0);
    // 守るつもりの 2 人は、ほとんどの回で「守った」と判定される（やむを得ず返す手があるので 100% ではない）
    expect(kept / N).toBeGreaterThan(0.6);
  });

  it('NPC だけの対戦でも約束が結ばれ、守る人も破る人もいる', () => {
    const N = Number(process.env.LAB_N ?? 200);
    let games = 0; let pacts = 0; let yes = 0; let kept = 0; let members = 0;
    for (let seed = 1; seed <= N; seed++) {
      const r = simulate('p07', seed, three(seed));
      const st = r.slot.state as P07State;
      games++;
      for (const x of st.pacts) {
        pacts++;
        if (x.reply !== 'yes') continue;
        yes++;
        for (const m of [x.from, x.to]) { members++; if (x.kept?.[m]) kept++; }
      }
    }
    const line = `p07 talk: games ${games} pacts/game ${(pacts / games).toFixed(2)} accepted ${(yes / Math.max(1, pacts)).toFixed(2)} kept ${(kept / Math.max(1, members)).toFixed(2)}`;
    if (process.env.LAB_OUT) appendFileSync(process.env.LAB_OUT, line + '\n');
    expect(pacts / games).toBeGreaterThan(0.5);
    expect(yes).toBeGreaterThan(0);
    expect(kept / members).toBeGreaterThan(0.5);
    expect(kept / members).toBeLessThan(0.98);
  });
});
