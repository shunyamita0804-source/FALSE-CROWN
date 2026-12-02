/**
 * クラウン・コントラバンドの自動対戦（仕様 03_QA の「自動対戦」の最初の分）。重いので CB_SIM=1 の時だけ走る。
 *   CB_SIM=1 npx vitest run tests/contraband_sim.test.ts
 * 結果は docs/contraband_proto.md に写す。席は試合ごとに回す（同じ人がいつも同じ役職にならない）。
 */
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { newSlot, runToEnd } from '../src/core/runner';
import { ADJ, CB_CONF, EXITS, PICKUPS, couriersOf, sumPts, type CbState, type CbStyle, type Role } from '../src/matches/contraband';
import { freshState } from './helpers';

const RUN = !!process.env.CB_SIM;
const N = Number(process.env.CB_N ?? 1000);
const P11 = ALL_IDS.slice(0, 11) as CharId[];

interface Agg { games: number; first: Record<Role, number>; top7: Record<Role, number>; n: Record<Role, number>; pts: Record<Role, number>; ranks: Record<Role, number>; arrests: number; seized: number; delivered: number; pickups: number; exposed: number; secretGot: number; ties: number }
const blank = (): Agg => ({ games: 0, first: { inv: 0, mole: 0, courier: 0 }, top7: { inv: 0, mole: 0, courier: 0 }, n: { inv: 0, mole: 0, courier: 0 }, pts: { inv: 0, mole: 0, courier: 0 }, ranks: { inv: 0, mole: 0, courier: 0 }, arrests: 0, seized: 0, delivered: 0, pickups: 0, exposed: 0, secretGot: 0, ties: 0 });

function runSet(label: string, styleOf: (s: CbState) => Record<string, CbStyle> | undefined): Agg & { label: string } {
  const A = blank();
  for (let g = 0; g < N; g++) {
    const st = freshState(1000 + g);
    const players = [...P11.slice(g % 11), ...P11.slice(0, g % 11)];
    const slot = newSlot(st, 'crown_contraband', players, 'free');
    const s0 = slot.state as CbState;
    const sty = styleOf(s0);
    if (sty) s0.style = sty;
    runToEnd(st, slot);
    const s = slot.state as CbState;
    A.games++;
    const tot = (p: CharId) => sumPts(s.pts[p]);
    const order = [...s.players].sort((a, b) => tot(b) - tot(a));
    const top = tot(order[0]);
    if (order.filter((p) => tot(p) === top).length > 1) A.ties++;
    order.forEach((p, i) => {
      const r = s.role[p];
      // 同点は同じ順位（上の順位）に数える
      const rank = order.findIndex((q) => tot(q) === tot(p));
      A.n[r]++;
      A.pts[r] += tot(p);
      A.ranks[r] += rank + 1;
      if (rank === 0) A.first[r] += 1 / order.filter((q) => tot(q) === top).length;
      if (rank < 7) A.top7[r]++;
      void i;
    });
    A.arrests += s.log.reduce((a, L) => a + L.arrested.length, 0);
    A.seized += s.log.reduce((a, L) => a + L.seized, 0);
    A.delivered += s.log.reduce((a, L) => a + L.delivered, 0);
    A.pickups += couriersOf(s).reduce((a, c) => a + s.pts[c].pickup, 0);
    if (s.exposed) A.exposed++;
    const m = s.players.find((p) => s.role[p] === 'mole')!;
    if (s.priv.some((x) => x.who === m && x.secret)) A.secretGot++;
  }
  return { label, ...A };
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
function row(a: Agg & { label: string }): string {
  const r = (k: Role) => `${pct(a.first[k] / a.n[k])} / ${pct(a.top7[k] / a.n[k])} / ${(a.pts[k] / a.n[k]).toFixed(1)}点 / ${(a.ranks[k] / a.n[k]).toFixed(2)}位`;
  return `| ${a.label} | ${r('inv')} | ${r('mole')} | ${r('courier')} | ${(a.arrests / a.games).toFixed(2)} | ${(a.seized / a.games).toFixed(2)} | ${(a.delivered / a.games).toFixed(2)} | ${(a.pickups / a.games).toFixed(2)} | ${pct(a.exposed / a.games)} | ${pct(a.secretGot / a.games)} | ${pct(a.ties / a.games)} |`;
}

/** 妨害なしで 1 人の運び屋が 10 ラウンドで運び出せる最大数（受取・搬出は終点だけ、1 ラウンドにどちらか一方） */
export function maxDeliveries(start: string): number {
  type St = { at: string; hold: number; left: string; out: number };
  let frontier: St[] = [{ at: start, hold: -1, left: PICKUPS.join(''), out: 0 }];
  const reach = (from: string) => {
    const out = new Set<string>([from]);
    for (const a of ADJ[from]) { out.add(a); for (const b of ADJ[a]) if (b !== from) out.add(b); }
    return [...out];
  };
  for (let r = 1; r <= CB_CONF.rounds; r++) {
    const next = new Map<string, St>();
    for (const s of frontier) for (const n of reach(s.at)) {
      let t: St = { ...s, at: n };
      if (s.hold >= 0 && EXITS.includes(n)) t = { ...t, hold: -1, out: s.out + 1 };
      else if (s.hold < 0 && s.left.includes(n)) t = { ...t, hold: 1, left: s.left.replace(n, '') };
      const k = `${t.at}|${t.hold}|${t.left}`;
      if (!next.has(k) || next.get(k)!.out < t.out) next.set(k, t);
    }
    frontier = [...next.values()];
  }
  return Math.max(...frontier.map((s) => s.out));
}

describe.skipIf(!RUN)('クラウン・コントラバンド：自動対戦', () => {
  it(`${N} 試合ずつ比べる`, () => {
    const all = (st: CbStyle) => (s: CbState) => Object.fromEntries(s.players.map((p) => [p, st]));
    const byRole = (inv?: CbStyle, mole?: CbStyle, cour?: CbStyle) => (s: CbState) => Object.fromEntries(s.players.map((p) => [p, (s.role[p] === 'courier' ? cour : s.role[p] === 'mole' ? mole : inv)!]).filter(([, v]) => v));
    const sets = [
      runSet('標準', () => undefined),
      runSet('出口待機（捜査員）', byRole('exitCamp')),
      runSet('足跡重視（捜査員）', byRole('traceFirst')),
      runSet('張込温存（捜査員）', byRole('saveStakes')),
      runSet('最短搬出（運び屋）', byRole(undefined, undefined, 'rush')),
      runSet('慎重潜伏（運び屋）', byRole(undefined, undefined, 'careful')),
      runSet('内通協力', byRole(undefined, 'moleHelp')),
      runSet('内通裏切り', byRole(undefined, 'moleBetray')),
    ];
    void all;
    const md = [
      `妨害なしの最大搬出数（1 人）：A 開始 ${maxDeliveries('A')}、M 開始 ${maxDeliveries('M')}`,
      '',
      '| 条件 | 通常捜査員 1位率 / 上位7率 / 平均点 / 平均順位 | 内通者 同 | 運び屋 同 | 逮捕/試合 | 押収/試合 | 搬出/試合 | 受取/試合 | 内通発覚 | 秘密点あり | 1位同点 |',
      '|---|---|---|---|---|---|---|---|---|---|---|',
      ...sets.map(row),
    ].join('\n');
    writeFileSync('docs/contraband_sim.md', `# クラウン・コントラバンド 自動対戦（${N} 試合ずつ、ピース購入なし）\n\n公平の目安：1位率 1/11=9.09%、上位7率 7/11=63.64%。同点の 1 位は人数で割って数える。\n\n${md}\n`);
    expect(sets[0].games).toBe(N);
  }, 600_000);
});
