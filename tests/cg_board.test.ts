/**
 * 会議室の作戦ボード（試作）：卓の案への NPC の言い分（boardVerdict）。
 * 同じ案には同じ答え、変えたい案は 1 か所だけ、まとまった案は言った通りに引き受ける、言い分が偏らない。
 */
import { describe, expect, it } from 'vitest';
import { appendFileSync } from 'node:fs';
import { Rng } from '../src/core/rng';
import { buildCtx } from '../src/core/runner';
import type { CharId } from '../src/data/characters';
import { CG, GATES, boardVerdict, type CgMove, type Gate } from '../src/matches/cg';
import { NPCS, playGate } from './talk_lab';

const diff = (a: Record<string, Gate>, b: Record<string, Gate>) => {
  const ka = Object.keys(a); const kb = Object.keys(b);
  return ka.filter((k) => !(k in b)).length + kb.filter((k) => !(k in a)).length + ka.filter((k) => k in b && a[k] !== b[k]).length;
};

describe('会議室の作戦ボード（試作）', () => {
  it('同じ案には同じ答え。変えたい案は 1 か所だけ。まとまった案は、言った通りに引き受ける', () => {
    const N = Number(process.env.LAB_N ?? 25);
    const tally: Record<string, number> = {};
    let n = 0; let agreed = 0; let kept = 0;
    for (let seed = 1; seed <= N; seed++) for (const round of [0, 2]) {
      playGate(seed * 10 + round, round, (lab) => {
        const rng = Rng.from(`b${seed}:${round}`);
        const mem = rng.shuffle([...NPCS]).slice(0, 2 + (seed % 2)) as CharId[];
        const terms = Object.fromEntries([['hero', GATES[rng.int(0, 2)]], ...mem.map((m) => [m, GATES[rng.int(0, 2)]])]) as Record<string, Gate>;
        const ask = (t: Record<string, Gate>) => Object.fromEntries((Object.keys(t) as CharId[]).filter((m) => m !== 'hero').map((m) => [m, boardVerdict(CG.view(lab.s, m), buildCtx(lab.state, m, 'cg', Rng.from('x')), 'hero', t)]));
        const a = ask(terms); const b = ask(terms);
        expect(a).toEqual(b);
        for (const m of mem) {
          const x = a[m];
          n++;
          tally[x.verdict + (x.reason ? ':' + x.reason : '') + (x.flaw ? ':flaw' : '')] = (tally[x.verdict + (x.reason ? ':' + x.reason : '') + (x.flaw ? ':flaw' : '')] ?? 0) + 1;
          if (x.verdict === 'alt') { expect(x.alt).toBeTruthy(); expect(diff(terms, x.alt!)).toBe(1); expect(x.reason).toBeTruthy(); }
          if (x.verdict === 'out') expect(x.reason).toBeTruthy();
        }
        // 3 巡まで：変えたい案を順に受けていき、全員が乗ったら成立
        let t = terms;
        for (let k = 0; k < 3; k++) {
          const v = ask(t);
          const names = Object.keys(v);
          if (names.length && names.every((m) => v[m].verdict === 'yes')) {
            agreed++;
            const mv = { t: 'offer', kind: 'propose', to: names, terms: t, board: true } as unknown as CgMove;
            if (CG.validate(lab.s, 'hero', mv)) {
              CG.submit(lab.s, 'hero', mv);
              const o = lab.s.offers[lab.s.offers.length - 1];
              for (const m of names as CharId[]) {
                for (let g = 0; g < 12 && CG.view(lab.s, m).inbox.some((i) => i.id === o.id); g++) {
                  let ans = CG.ai(CG.view(lab.s, m), buildCtx(lab.state, m, 'cg', Rng.from(`y${g}`))) as CgMove;
                  if (!CG.validate(lab.s, m, ans)) ans = CG.defaultMove(lab.s, m) as CgMove;
                  CG.submit(lab.s, m, ans);
                }
              }
              if (names.every((m) => o.replies[m] === 'yes')) kept++;
            } else kept++;
            break;
          }
          const alt = names.map((m) => v[m]).find((x) => x.verdict === 'alt');
          if (alt) t = alt.alt!;
          else { const out = names.find((m) => v[m].verdict === 'out'); if (!out || names.length <= 1) break; t = Object.fromEntries(Object.entries(t).filter(([m]) => m !== out)) as Record<string, Gate>; }
        }
      });
    }
    const line = `board: verdicts n=${n} ${JSON.stringify(tally)} | plans ${N * 2} agreed within 3 rounds ${agreed} replied yes ${kept}`;
    if (process.env.LAB_OUT) appendFileSync(process.env.LAB_OUT, line + '\n');
    const yes = Object.entries(tally).filter(([k]) => k.startsWith('yes')).reduce((a, [, x]) => a + x, 0) / n;
    expect(yes).toBeGreaterThan(0.15);
    expect(yes).toBeLessThan(0.85);
    expect(agreed).toBeGreaterThan(0);
    expect(agreed).toBeLessThan(N * 2);
    // まとまった案は、全員が言った通りに引き受ける
    expect(kept).toBe(agreed);
  }, 60_000);
});
