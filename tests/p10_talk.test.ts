/**
 * P10 最後の一手の休憩の会話（全競技共通の札 2 枚：伝える「中央を取りに行く／行かない」、組む「［回数］巡は取り合わない」）。
 * 出せる札の決まり、はったりの印は主人公に見せない、答え合わせ、札の効き目。
 */
import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { H06, P10, TELL_SPAN, type P10Move, type P10State } from '../src/matches/p10';
import { buildCtx, newSlot } from '../src/core/runner';
import { freshState, simulate } from './helpers';

const NPCS = ALL_IDS.filter((x) => x !== 'hero');
const two = (seed: number) => Rng.from(seed).shuffle(NPCS.slice(seed % 9, (seed % 9) + 2)) as CharId[];
const toBreak = (s: P10State, round = 5) => { s.round = round; s.k = 0; s.phase = 'break'; s.ready = Object.fromEntries(s.players.map((p) => [p, false])); s.acted = {}; };

describe('P10 最後の一手の休憩の会話（共通の札）', () => {
  it('休憩の時だけ、同じ札は 1 回。取り合わない巡の数は決まった候補から。影の対戦者には札が無い', () => {
    const a = NPCS[0];
    const s = P10.init(['hero', a] as CharId[], Rng.from(1), {}) as P10State;
    expect(P10.validate(s, 'hero', { t: 'tell', to: a, claim: 'center' })).toBe(false);
    toBreak(s);
    expect(P10.validate(s, 'hero', { t: 'tell', to: 'hero', claim: 'center' })).toBe(false);
    expect(P10.validate(s, 'hero', { t: 'pact', to: a, n: 4 })).toBe(false);
    expect(P10.validate(s, 'hero', { t: 'pact', to: a, n: 3 })).toBe(true);
    P10.submit(s, 'hero', { t: 'pact', to: a, n: 3 });
    expect(P10.validate(s, 'hero', { t: 'pact', to: a, n: 2 })).toBe(false);
    expect(P10.validate(s, a, { t: 'pact', to: 'hero', n: 2 })).toBe(false); // 2 人なので約束は 1 つ
    expect(P10.pending(s)).toEqual([a]);
    P10.submit(s, a, { t: 'reply', id: 1, yes: true, will: false });
    expect(JSON.stringify(P10.view(s, 'hero').words)).not.toContain('"will":{"' + a);
    P10.submit(s, a, { t: 'tell', to: 'hero', claim: 'hold', sincere: false });
    expect(s.words![1].lie).toBe(true);
    expect(JSON.stringify(P10.view(s, 'hero'))).not.toContain('"lie"');
    P10.submit(s, 'hero', { t: 'ready' }); P10.submit(s, a, { t: 'ready' });
    expect(s.phase).toBe('play');
    const h = H06.init(['hero', a] as CharId[], Rng.from(1), {}) as P10State;
    toBreak(h);
    expect(H06.validate(h, 'hero', { t: 'tell', to: a, claim: 'center' })).toBe(false);
  });

  it('答え合わせ：「行く」と言って中央にいなければ外れ（信じた人の信頼が下がる）。約束の巡に取ったら破った', () => {
    const a = NPCS[1];
    const s = P10.init(['hero', a] as CharId[], Rng.from(2), {}) as P10State;
    toBreak(s);
    P10.submit(s, 'hero', { t: 'tell', to: a, claim: 'center' });
    P10.submit(s, a, { t: 'reply', id: 1, yes: true });
    P10.submit(s, a, { t: 'pact', to: 'hero', n: 2 });
    P10.submit(s, 'hero', { t: 'reply', id: 2, yes: true });
    P10.submit(s, 'hero', { t: 'ready' }); P10.submit(s, a, { t: 'ready' });
    s.tj = [];
    // 5 巡のあいだ主人公の駒は中央に 0 個。a は 6 巡目に駒を取った
    for (let r = 5; r < 10; r++) {
      if (r === 6) s.log.push({ game: 0, round: r, seat: 1, kind: 'move', from: 0, to: 2, cap: 1, pieces: [], points: [0, 0] });
      s.log.push({ game: 0, round: r, seat: -1, kind: 'score', gain: [0, 1], pieces: [], points: [0, 0] });
    }
    s.round = 9; s.k = 1;
    const p = P10.pending(s)[0];
    P10.submit(s, p, { t: 'pass' } satisfies P10Move);
    expect(s.phase).toBe('break');
    const [tell, pact] = s.words!;
    expect(tell.wrong).toBe(true);
    expect(pact.kept).toEqual({ [a]: false, hero: true });
    expect(s.tj).toEqual(expect.arrayContaining([{ kind: 'caught', a: 'hero', b: a }, { kind: 'broke', a, b: 'hero' }, { kind: 'kept', a: 'hero', b: a }]));
  });

  it('札の効き目：同じ種で、取り合わない約束の巡は取る数が減り、「行く」を信じた相手は中央を譲る', () => {
    const N = Number(process.env.LAB_N ?? 200);
    const play = (seed: number, mode: 'none' | 'truce' | 'tell') => {
      const state = freshState(seed);
      const slot = newSlot(state, 'p10', two(seed), 'free');
      const st = slot.state as P10State;
      const [a, b] = st.players;
      for (let g = 0; g < 5000 && !P10.done(st); g++) {
        const p = P10.pending(st)[0];
        if (st.phase === 'break') {
          if (st.game === 0 && st.round === 5 && !st.words?.length) {
            if (mode === 'truce') { P10.submit(st, a, { t: 'pact', to: b, n: 5, will: true }); P10.submit(st, b, { t: 'reply', id: 1, yes: true, will: true }); }
            if (mode === 'tell') { P10.submit(st, a, { t: 'tell', to: b, claim: 'center', sincere: true }); P10.submit(st, b, { t: 'reply', id: 1, yes: true }); }
          }
          P10.submit(st, p, { t: 'ready' });
          continue;
        }
        let mv = P10.ai(P10.view(st, p), buildCtx(state, p, 'p10', Rng.from(`${seed}:${g}`)));
        if (!P10.validate(st, p, mv)) mv = P10.defaultMove(st, p);
        P10.submit(st, p, mv);
      }
      const win = st.log.filter((l) => l.game === 0 && l.round >= 5 && l.round < 5 + TELL_SPAN);
      return { caps: win.filter((l) => l.cap !== undefined).length, aCenter: win.filter((l) => l.kind === 'score').reduce((x, l) => x + (l.gain?.[0] ?? 0), 0), bCenter: win.filter((l) => l.kind === 'score').reduce((x, l) => x + (l.gain?.[1] ?? 0), 0), wrong: st.words?.[0]?.wrong, kept: st.words?.[0]?.kept };
    };
    let c0 = 0; let c1 = 0; let m0 = 0; let m2 = 0; let n0 = 0; let n2 = 0; let kept = 0; let right = 0;
    for (let seed = 1; seed <= N; seed++) {
      const x = play(seed, 'none'); const y = play(seed, 'truce'); const z = play(seed, 'tell');
      c0 += x.caps; c1 += y.caps; m0 += x.aCenter; m2 += z.aCenter; n0 += x.bCenter; n2 += z.bCenter;
      if (y.kept && Object.values(y.kept).every(Boolean)) kept++;
      if (z.wrong === false) right++;
    }
    const line = `p10 talk effect (N=${N}): caps in 5 rounds ${(c0 / N).toFixed(2)} -> truce ${(c1 / N).toFixed(2)} (both kept ${(kept / N).toFixed(2)}); teller center pts ${(m0 / N).toFixed(2)} -> told ${(m2 / N).toFixed(2)}, listener ${(n0 / N).toFixed(2)} -> ${(n2 / N).toFixed(2)} (claim held ${(right / N).toFixed(2)})`;
    if (process.env.LAB_OUT) appendFileSync(process.env.LAB_OUT, line + '\n');
    expect(c1).toBeLessThan(c0 * 0.5);
    expect(kept / N).toBeGreaterThan(0.8);
    expect(m2).toBeGreaterThan(m0);
    expect(n2).toBeLessThan(n0);
    expect(right / N).toBeGreaterThan(0.6);
  }, 90000);

  it('NPC だけの対戦でも話が交わされ、最後まで止まらない', () => {
    const N = Number(process.env.LAB_N ?? 120);
    let words = 0; let pacts = 0; let yes = 0; let lies = 0; let wrong = 0; let broke = 0;
    for (let seed = 1; seed <= N; seed++) {
      const r = simulate('p10', seed, two(seed));
      const st = r.slot.state as P10State;
      expect(st.phase).toBe('done');
      for (const x of st.words ?? []) {
        words++;
        if (x.kind === 'pact') { pacts++; if (x.reply === 'yes') yes++; if (x.kept && Object.values(x.kept).includes(false)) broke++; }
        if (x.lie) lies++;
        if (x.wrong) wrong++;
      }
    }
    const line = `p10 talk: words/game ${(words / N).toFixed(2)} pacts/game ${(pacts / N).toFixed(2)} yes ${yes} broke ${broke} lies ${lies} wrong ${wrong}`;
    if (process.env.LAB_OUT) appendFileSync(process.env.LAB_OUT, line + '\n');
    expect(words / N).toBeGreaterThan(1);
    expect(yes).toBeGreaterThan(0);
    expect(lies).toBeGreaterThan(0);
  });
});
