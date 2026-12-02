/**
 * Q03 ツイン・リンク（監獄版）の準備の会話（全競技共通の札 2 枚：頼む「手掛かりを教えて」、組む「お互い教え合おう」）。
 * 出せる札の決まり、約束の答え合わせ、約束の効き目（教える人が増える）。
 */
import { appendFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { ALL_IDS, type CharId } from '../src/data/characters';
import type { M03State, M03View } from '../src/matches/m03';
import { Q03 } from '../src/matches/q';
import { simulate } from './helpers';

const NPCS = ALL_IDS.filter((x) => x !== 'hero');
const mateOf = (s: M03State, p: CharId) => (Q03.view(s, p) as M03View).partner;

describe('Q03 ツイン・リンク（監獄版）の準備の会話（共通の札）', () => {
  it('札は組の相手にだけ。同じ札は 1 ラウンドに 1 回、約束は組で 1 つ。返事の前は始まらない', () => {
    const s = Q03.init(['hero', NPCS[0], NPCS[1], NPCS[2]] as CharId[], Rng.from(1), {}) as M03State;
    const mate = mateOf(s, 'hero')!;
    const other = s.players.find((p) => p !== 'hero' && p !== mate)!;
    expect(Q03.validate(s, 'hero', { t: 'ask', to: other })).toBe(false);
    expect(Q03.validate(s, 'hero', { t: 'ask', to: mate })).toBe(true);
    Q03.submit(s, 'hero', { t: 'pact', to: mate });
    expect(Q03.validate(s, 'hero', { t: 'pact', to: mate })).toBe(false);
    expect(Q03.validate(s, mate, { t: 'pact', to: 'hero' })).toBe(false);
    expect(Q03.pending(s)).toEqual([mate]);
    for (const p of s.players) Q03.submit(s, p, { t: 'ready', share: false });
    expect(s.phase).toBe('prep');
    Q03.submit(s, mate, { t: 'reply', id: 1, yes: true, will: true });
    expect(s.phase).toBe('solve');
  });

  it('約束した人が教えなければ破った。相手が教えると言ったかの本心は見えない', () => {
    const s = Q03.init(['hero', NPCS[3], NPCS[4]] as CharId[], Rng.from(2), {}) as M03State;
    let mate = mateOf(s, 'hero');
    if (!mate) { const [a] = s.players.filter((p) => p !== 'hero'); mate = a; }
    const a = s.players.find((p) => mateOf(s, p) && p !== 'hero')!;
    const b = mateOf(s, a)!;
    Q03.submit(s, a, { t: 'pact', to: b, will: false });
    Q03.submit(s, b, { t: 'reply', id: 1, yes: true, will: true });
    if (b === 'hero' || a === 'hero') expect(JSON.stringify((Q03.view(s, 'hero') as M03View).words)).not.toContain('"will":{"' + (a === 'hero' ? b : a));
    s.tj = [];
    Q03.submit(s, a, { t: 'ready', share: false });
    Q03.submit(s, b, { t: 'ready', share: true });
    for (const p of s.players) if (!s.ready[p]) Q03.submit(s, p, { t: 'ready', share: false });
    expect(s.phase).toBe('solve');
    expect(s.words![0].kept).toEqual({ [a]: false, [b]: true });
    expect(s.tj).toEqual(expect.arrayContaining([{ kind: 'broke', a, b }, { kind: 'kept', a: b, b: a }]));
  });

  it('NPC だけの対戦でも約束が交わされ、約束した組の方が手掛かりを教え合う', () => {
    const N = Number(process.env.LAB_N ?? 40);
    let rounds = 0; let promised = 0; let gaveP = 0; let plain = 0; let gaveN = 0; let broke = 0; let members = 0;
    for (let seed = 1; seed <= N; seed++) {
      const players = Rng.from(seed).shuffle(NPCS.slice(seed % 7, (seed % 7) + 3 + (seed % 2))) as CharId[];
      const r = simulate('q03', seed, players);
      const st = r.slot.state as M03State;
      expect(st.phase).toBe('done');
      for (const p of st.players) {
        st.results[p].forEach((res, i) => {
          if (!res.partner) return;
          rounds++;
          const w = (st.words ?? []).find((x) => x.round === i && x.kept && x.kept[p] !== undefined);
          if (w) { promised++; if (res.gave) gaveP++; members++; if (!w.kept![p]) broke++; } else { plain++; if (res.gave) gaveN++; }
        });
      }
    }
    const line = `q03 talk: rounds ${rounds} promised ${(promised / rounds).toFixed(2)} gave(promised) ${(gaveP / Math.max(1, promised)).toFixed(2)} gave(no promise) ${(gaveN / Math.max(1, plain)).toFixed(2)} broke ${(broke / Math.max(1, members)).toFixed(2)}`;
    if (process.env.LAB_OUT) appendFileSync(process.env.LAB_OUT, line + '\n');
    expect(promised).toBeGreaterThan(0);
    expect(gaveP / promised).toBeGreaterThan(gaveN / plain);
    expect(broke).toBeGreaterThan(0);
  });
});
