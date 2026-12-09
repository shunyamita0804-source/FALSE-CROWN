/**
 * P05 21の攻防の休憩の会話（全競技共通の会話の札を奈落マッチで使う）。
 * 出せる札の決まり、嘘の印は主人公に見せない、答え合わせ（言った数と約束）、約束の効き目。
 */
import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { P05, SETS, TURNS, type P05State } from '../src/matches/p05';
import { buildCtx, newSlot } from '../src/core/runner';
import { freshState, simulate } from './helpers';

const NPCS = ALL_IDS.filter((x) => x !== 'hero');
const toBreak = (s: P05State) => { s.set = 1; s.n = 0; s.phase = 'break'; s.ready = Object.fromEntries(s.players.map((p) => [p, false])); s.acted = {}; };
const three = (seed: number) => Rng.from(seed).shuffle(NPCS.slice(seed % 8, (seed % 8) + 3)) as CharId[];

describe('P05 21の攻防の休憩の会話（共通の札）', () => {
  it('休憩の時だけ、同じ札は 1 人に 1 回。組む札は 3 人以上で、自分や相手は狙えない', () => {
    const s = P05.init(['hero', NPCS[0], NPCS[1]] as CharId[], Rng.from(1), {}) as P05State;
    const [a, b] = [NPCS[0], NPCS[1]];
    expect(P05.validate(s, 'hero', { t: 'ask', to: a })).toBe(false); // 対戦中
    toBreak(s);
    expect(P05.validate(s, 'hero', { t: 'ask', to: 'hero' })).toBe(false);
    expect(P05.validate(s, 'hero', { t: 'tell', to: a, card: 10 })).toBe(false);
    expect(P05.validate(s, 'hero', { t: 'pact', to: a, target: a })).toBe(false);
    expect(P05.validate(s, 'hero', { t: 'pact', to: a, target: 'hero' })).toBe(false);
    expect(P05.validate(s, 'hero', { t: 'pact', to: a, target: b })).toBe(true);
    P05.submit(s, 'hero', { t: 'ask', to: a });
    expect(P05.validate(s, 'hero', { t: 'ask', to: a })).toBe(false);
    expect(P05.validate(s, 'hero', { t: 'ask', to: b })).toBe(true);
    // 返事の無い話がある間は始まらない
    P05.submit(s, a, { t: 'ready' }); P05.submit(s, b, { t: 'ready' }); expect(s.phase).toBe('break');
    expect(P05.pending(s)).toContain(a);
    expect(P05.view(s, b).inbox.length).toBe(0);
    P05.submit(s, a, { t: 'answer', id: 1, card: 7, sincere: true });
    expect(P05.view(s, 'hero').words[0]).toMatchObject({ kind: 'ask', card: 7, reply: 'yes' });
    expect(JSON.stringify(P05.view(s, 'hero').words)).not.toContain('"will"');
    P05.submit(s, 'hero', { t: 'ready' });
    expect(s.phase).toBe('play');
    // 2 人だけの時は組む札が無い
    const two = P05.init(['hero', a] as CharId[], Rng.from(2), {}) as P05State;
    toBreak(two);
    expect(P05.validate(two, 'hero', { t: 'pact', to: a, target: a })).toBe(false);
  });

  it('嘘の印は主人公の画面に出ない。疑って見抜いたら、言った人の信頼が下がる', () => {
    const s = P05.init(['hero', NPCS[0], NPCS[1]] as CharId[], Rng.from(3), {}) as P05State;
    const [a, b] = [NPCS[0], NPCS[1]];
    toBreak(s);
    P05.submit(s, a, { t: 'tell', to: 'hero', card: 9, sincere: false });
    expect(s.words![0].lie).toBe(true);
    expect(JSON.stringify(P05.view(s, 'hero'))).not.toContain('"lie"');
    // 主人公あての話は聞くだけ（返事は要らない）
    expect(P05.view(s, 'hero').inbox.length).toBe(0);
    P05.submit(s, a, { t: 'tell', to: b, card: 2, sincere: false });
    expect(P05.view(s, b).inbox[0]).toMatchObject({ kind: 'tell', lie: true });
    P05.submit(s, b, { t: 'reply', id: 2, yes: false, caught: true });
    expect(s.tj).toEqual([{ kind: 'caught', a, b }]);
  });

  it('セットの終わりに答え合わせ：言った最初の 1 枚が違えば分かる。約束の相手に 21 を 2 回以上作らせたら破った', () => {
    const s = P05.init(['hero', NPCS[0], NPCS[1]] as CharId[], Rng.from(4), {}) as P05State;
    const [a, b] = [NPCS[0], NPCS[1]];
    toBreak(s);
    P05.submit(s, 'hero', { t: 'pact', to: a, target: b });
    P05.submit(s, a, { t: 'reply', id: 1, yes: true, will: true });
    P05.submit(s, 'hero', { t: 'ask', to: b });
    P05.submit(s, b, { t: 'answer', id: 2, card: 5, sincere: false });
    for (const p of s.players) P05.submit(s, p, { t: 'ready' });
    expect(s.phase).toBe('play');
    s.tj = [];
    // b の最初の 1 枚は 9（5 と言っていた）。a の直後に b が 21 を 2 回作る
    s.log.push({ set: 1, turn: 0, who: b, card: 9, total: 9, kind: 'add' });
    s.log.push({ set: 1, turn: 1, who: a, card: 3, total: 12, kind: 'add' });
    s.log.push({ set: 1, turn: 1, who: b, card: 9, total: 21, kind: 'hit' });
    s.log.push({ set: 1, turn: 2, who: a, card: 8, total: 12, kind: 'add' });
    s.log.push({ set: 1, turn: 2, who: b, card: 9, total: 21, kind: 'hit' });
    s.n = TURNS * s.players.length - 1;
    const mover = P05.pending(s)[0];
    P05.submit(s, mover, { t: 'play', card: s.hands[mover][0] });
    const pact = s.words!.find((x) => x.kind === 'pact')!;
    expect(pact.kept).toEqual({ hero: true, [a]: false });
    expect(s.words!.find((x) => x.kind === 'ask')!.wrong).toBe(true);
    expect(s.tj).toEqual(expect.arrayContaining([{ kind: 'caught', a: b, b: 'hero' }, { kind: 'kept', a: 'hero', b: a }, { kind: 'broke', a, b: 'hero' }]));
  });

  it('約束の効き目：同じ種で、2 人が組んだ回は、狙われた人の得点が下がる（選んでも変わらない札ではない）', () => {
    const N = Number(process.env.LAB_N ?? 300);
    const play = (seed: number, withPact: boolean) => {
      const state = freshState(seed);
      const slot = newSlot(state, 'p05', three(seed), 'free');
      const st = slot.state as P05State;
      const [t, a, b] = st.players;
      for (let g = 0; g < 5000 && !P05.done(st); g++) {
        const p = P05.pending(st)[0];
        if (st.phase === 'break') {
          if (withPact && st.set === 1 && !st.words?.length) { P05.submit(st, a, { t: 'pact', to: b, target: t, will: true }); P05.submit(st, b, { t: 'reply', id: 1, yes: true, will: true }); }
          P05.submit(st, p, { t: 'ready' });
          continue;
        }
        let mv = P05.ai(P05.view(st, p), buildCtx(state, p, 'p05', Rng.from(`${seed}:${g}`)));
        if (!P05.validate(st, p, mv)) mv = P05.defaultMove(st, p);
        P05.submit(st, p, mv);
      }
      // 組んだ後（セット 2）に狙われた人が作った 21 の数
      const hits = st.log.filter((l) => l.set === 1 && l.who === t && l.kind === 'hit').length;
      return { hits, kept: st.words?.find((x) => x.kind === 'pact')?.kept };
    };
    let h0 = 0; let h1 = 0; let kept = 0;
    for (let seed = 1; seed <= N; seed++) {
      const x = play(seed, false); const y = play(seed, true);
      h0 += x.hits; h1 += y.hits;
      if (y.kept && Object.values(y.kept).every(Boolean)) kept++;
    }
    const line = `p05 pact effect (N=${N}): target hits in set 2 ${(h0 / N).toFixed(2)} -> ${(h1 / N).toFixed(2)}, both kept ${(kept / N).toFixed(2)}`;
    if (process.env.LAB_OUT) appendFileSync(process.env.LAB_OUT, line + '\n');
    expect(h1).toBeLessThan(h0);
    expect(kept / N).toBeGreaterThan(0.6);
  });

  it('NPC だけの対戦でも話が交わされ、乗る人も断る人もいる。最後まで止まらない', () => {
    const N = Number(process.env.LAB_N ?? 120);
    let words = 0; let pacts = 0; let yes = 0; let no = 0;
    for (let seed = 1; seed <= N; seed++) {
      const r = simulate('p05', seed, three(seed));
      const st = r.slot.state as P05State;
      expect(st.phase).toBe('done');
      expect(st.set).toBe(SETS - 1);
      for (const x of st.words ?? []) { words++; if (x.kind === 'pact') { pacts++; if (x.reply === 'yes') yes++; else no++; } }
    }
    const line = `p05 talk: words/game ${(words / N).toFixed(2)} pacts/game ${(pacts / N).toFixed(2)} yes ${yes} no ${no}`;
    if (process.env.LAB_OUT) appendFileSync(process.env.LAB_OUT, line + '\n');
    expect(words / N).toBeGreaterThan(1);
    expect(yes).toBeGreaterThan(0);
    expect(no).toBeGreaterThan(0);
  });
});
