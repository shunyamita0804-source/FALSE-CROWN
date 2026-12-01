/**
 * アウトブレイク簡略版の戦い方の比較（自動対戦）。重いので OB_SIM=1 の時だけ走る。
 *   OB_SIM=1 npx vitest run tests/ob_sim.test.ts
 * 結果は docs/outbreak_proto.md の「自動対戦の比較」に写す。
 */
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { newSlot, runToEnd } from '../src/core/runner';
import { OB, type ObState, type ObStyle, type Role } from '../src/matches/ob';
import { freshState } from './helpers';

const RUN = !!process.env.OB_SIM;
const N = Number(process.env.OB_SIM_N ?? 300);
const STYLES: (ObStyle | 'none')[] = ['none', 'group', 'adhoc', 'solo', 'safe', 'treatFirst', 'collectFirst', 'plot', 'counter'];

interface Acc { n: number; sum: number; first: number; bottom: number }
const acc = (): Acc => ({ n: 0, sum: 0, first: 0, bottom: 0 });
const add = (a: Acc, score: number, rank: number, size: number) => { a.n++; a.sum += score; if (rank === 1) a.first++; if (rank > size - 4) a.bottom++; };
const fmt = (a: Acc) => `平均 ${(a.sum / a.n).toFixed(2)}／1位 ${((a.first / a.n) * 100).toFixed(1)}%／下位4 ${((a.bottom / a.n) * 100).toFixed(1)}%（${a.n}）`;

function one(seed: number, who: CharId, style: ObStyle | 'none', pieces: number | null) {
  const state = freshState(seed);
  if (pieces !== null) for (const p of ALL_IDS) state.actors[p].pieces = pieces;
  const slot = newSlot(state, 'ob', ALL_IDS, 'free', style === 'none' ? {} : { style: { [who]: style } });
  runToEnd(state, slot);
  const s = slot.state as ObState;
  const rank: Record<string, number> = {};
  OB.ranking(s).forEach((g, i, all) => { const at = all.slice(0, i).reduce((n, x) => n + x.length, 0) + 1; for (const p of g) rank[p] = at; });
  return { s, rank };
}

describe.skipIf(!RUN)('アウトブレイク：戦い方の比較', () => {
  it('戦い方・開始役職ごとの成績', () => {
    const lines: string[] = [];
    const byRole: Record<Role, Acc> = { normal: acc(), carrier: acc(), healer: acc() };
    let support = 0, supportLanded = 0, guards = 0, alarms = 0, infectedEnd = 0, cured = 0, rounds = 0, carrierTop = 0;
    for (const st of STYLES) {
      const a = acc();
      for (let i = 0; i < N; i++) {
        const who = ALL_IDS[i % ALL_IDS.length];
        const { s, rank } = one(1000 + i, who, st, null);
        add(a, s.final![who].total, rank[who], s.players.length);
        if (st === 'none') {
          for (const p of s.players) add(byRole[s.role[p]], s.final![p].total, rank[p], s.players.length);
          for (const L of s.log) { rounds++; support += Object.keys(L.supportTo).length; }
          supportLanded += s.priv.filter((x) => x.supportLanded).length;
          guards += s.desk.filter((d) => d.item === 'guard' && !d.void).length;
          alarms += s.desk.filter((d) => d.item === 'alarm' && !d.void).length;
          infectedEnd += s.players.filter((p) => s.infected[p]).length;
          cured += s.priv.filter((x) => x.cured).length;
          if (s.players.some((p) => s.role[p] === 'carrier' && rank[p] === 1)) carrierTop++;
        }
      }
      lines.push(`${st}: ${fmt(a)}`);
    }
    lines.push('— 開始役職（全員） —');
    for (const r of ['normal', 'carrier', 'healer'] as Role[]) lines.push(`${r}: ${fmt(byRole[r])}`);
    lines.push(`支援 1 ラウンド平均 ${(support / rounds).toFixed(2)} 人（届いた ${((supportLanded / Math.max(1, support)) * 100).toFixed(0)}%）`);
    lines.push(`1 試合あたり 防護具 ${(guards / N).toFixed(2)}・警報 ${(alarms / N).toFixed(2)}・治療成立 ${(cured / N).toFixed(2)}・終了時の感染 ${(infectedEnd / N).toFixed(2)} 人`);
    lines.push(`感染者が1位 ${((carrierTop / N) * 100).toFixed(1)}%`);
    // ピース 0 と多め（窓口が使えるか）
    for (const pc of [0, 12]) {
      const a = acc();
      let g = 0;
      for (let i = 0; i < N; i++) { const { s, rank } = one(5000 + i, 'hero', 'none', pc); for (const p of s.players) add(a, s.final![p].total, rank[p], s.players.length); g += s.desk.filter((d) => !d.void).length; }
      lines.push(`ピース ${pc}: 窓口 ${(g / N).toFixed(2)} 件/試合`);
    }
    console.log(lines.join('\n'));
    if (process.env.OB_SIM_OUT) writeFileSync(process.env.OB_SIM_OUT, lines.join('\n') + '\n');
    expect(lines.length).toBeGreaterThan(0);
  }, 3_600_000);
});
