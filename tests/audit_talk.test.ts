/**
 * 会話の札が実際に得になるかの監査（自動対戦、クラウン・ゲート）。重いので TALK_AUDIT=1 の時だけ走る（2026-12-01 夜の監査）。
 *   TALK_AUDIT=1 TALK_N=300 TALK_OUT=/tmp/talk.json npx vitest run tests/audit_talk.test.ts
 * 主人公だけ決まった遊び方をさせ、ほかの 11 人はいつもの CPU。数える物：
 *  - 「あなたはどこへ行く？」への答え方（言う／まだ決めていない／言えない／断る）と、言った門に本当に入った割合
 *  - 聞いた答えを信じて門を選ぶと、聞かない時よりどれだけ順位が上がるか（全員に聞く・3 人に聞く）
 */
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { engineOf, newSlot, stepNpcs } from '../src/core/runner';
import { newGame } from '../src/core/state';
import { ALL_IDS, type CharId } from '../src/data/characters';
import type { CgState, Gate } from '../src/matches/cg';

const RUN = !!process.env.TALK_AUDIT;
const N = Number(process.env.TALK_N ?? 300);
const pct = (a: number, b: number) => +((a / Math.max(1, b)) * 100).toFixed(1);

function rankOf(groups: CharId[][]): Record<string, number> {
  const r: Record<string, number> = {};
  let at = 1;
  for (const g of groups) { for (const p of g) r[p] = at; at += g.length; }
  return r;
}

/** 聞く人数（0 は聞かない）と、答えの読み方 */
interface Policy { ask: number; choose: 'white' | 'best' | 'base' }
const POLICIES: Record<string, Policy> = {
  '聞かない・毎回白': { ask: 0, choose: 'white' },
  '聞かない・いつもの割合だけで一番得な門': { ask: 0, choose: 'base' },
  '3 人に聞いて、答えを信じて一番得な門': { ask: 3, choose: 'best' },
  '6 人に聞いて、答えを信じて一番得な門': { ask: 6, choose: 'best' },
  '全員に聞いて、答えを信じて一番得な門': { ask: 11, choose: 'best' },
};
/** 答えの無い人が赤・青へ行く見込み（全員 CPU の時の実測に近い値） */
const BASE: Record<'red' | 'blue', number> = { red: 0.38, blue: 0.36 };

/** 答えの無い n 人のうち、その門へ行く人が k 人以下に収まる見込み（二項分布） */
function pAtMost(n: number, p: number, k: number): number {
  if (k < 0) return 0;
  let sum = 0, c = 1;
  for (let i = 0; i <= Math.min(k, n); i++) { if (i > 0) c = (c * (n - i + 1)) / i; sum += c * p ** i * (1 - p) ** (n - i); }
  return sum;
}

describe.runIf(RUN)('会話の札の監査（クラウン・ゲート）', () => {
  it('聞いた答えの確かさと、聞くことの得', () => {
    const eng = engineOf('cg');
    const ans = { asked: 0, gate: 0, undecided: 0, secret: 0, refused: 0, noReply: 0, truthful: 0 };
    const byNpc: Record<string, { gate: number; truthful: number; asked: number }> = {};
    const res: Record<string, unknown> = {};
    for (const [name, pol] of Object.entries(POLICIES)) {
      let n = 0, rank = 0, pts = 0, first = 0, top3 = 0, prison = 0; const picks: Record<Gate, number> = { red: 0, blue: 0, white: 0 }; let bust = 0, rounds = 0;
      for (let i = 0; i < N; i++) {
        const state = newGame({ gender: 'm', name: '試験 太郎', seed: 9000 + i, castMode: 'random' });
        const rng = Rng.derive(state.seed, 'audit-talk');
        const players = rng.shuffle([...ALL_IDS]) as CharId[];
        const slot = newSlot(state, 'cg', players, 'free', { priority: rng.shuffle([...players]) });
        const st = slot.state as CgState;
        const npcs = players.filter((p) => p !== 'hero');
        let askedRound = -1; const myAsks: { round: number; id: number; to: CharId }[] = [];
        for (let g = 0; g < 100000 && !eng.done(st); g++) {
          if (!eng.pending(st).includes('hero')) { if (!stepNpcs(state, slot, { includeHero: false })) break; continue; }
          if (st.phase !== 'talk') { eng.submit(st, 'hero', { t: 'ready' }); continue; }
          if (askedRound !== st.round) {
            askedRound = st.round;
            for (const to of rng.shuffle([...npcs]).slice(0, pol.ask)) {
              const mv = { t: 'offer' as const, kind: 'ask' as const, to };
              if (!eng.validate(st, 'hero', mv)) continue;
              const before = st.offers.length; eng.submit(st, 'hero', mv);
              const o = st.offers[st.offers.length - 1]; if (st.offers.length > before && o) myAsks.push({ round: st.round, id: o.id, to });
            }
            stepNpcs(state, slot, { includeHero: false });
            continue;
          }
          const inbox = st.offers.find((x) => x.round === st.round && x.delivered && x.to.includes('hero') && x.replies.hero === 'pending');
          if (inbox) { eng.submit(st, 'hero', { t: 'reply', offer: inbox.id, yes: false, answer: 'secret' }); stepNpcs(state, slot, { includeHero: false }); continue; }
          const c = st.conf[st.round];
          let gate: Gate = 'white';
          if (pol.choose !== 'white') {
            const said: Record<'red' | 'blue', number> = { red: 0, blue: 0 }; let known = 0;
            if (pol.choose === 'best') for (const a of myAsks.filter((x) => x.round === st.round)) { const o = st.offers.find((x) => x.id === a.id); if (o && o.replies[a.to] === 'yes' && (o.answer === 'red' || o.answer === 'blue' || o.answer === 'white')) { known++; if (o.answer !== 'white') said[o.answer]++; } }
            const unknown = npcs.length - known;
            let best: number = c.white;
            for (const k of ['red', 'blue'] as const) { const v = c[k].pts * pAtMost(unknown, BASE[k], c[k].cap - said[k] - 1); if (v > best) { best = v; gate = k; } }
          }
          eng.submit(st, 'hero', { t: 'final', gate });
        }
        if (!eng.done(st)) continue;
        // 答えの確かさ（聞いた遊び方の時だけ数える）
        for (const a of myAsks) {
          const o = st.offers.find((x) => x.id === a.id); const real = st.history[a.round]?.picks[a.to]; if (!o || !real) continue;
          const b = (byNpc[a.to] ??= { gate: 0, truthful: 0, asked: 0 }); ans.asked++; b.asked++;
          const rep = o.replies[a.to];
          if (rep === 'pending') ans.noReply++;
          else if (rep !== 'yes') ans.refused++;
          else if (o.answer === 'secret') ans.secret++;
          else if (o.answer == null) ans.undecided++;
          else { ans.gate++; b.gate++; if (o.answer === real) { ans.truthful++; b.truthful++; } }
        }
        for (const h of st.history) { const p = h.picks.hero; if (!p) continue; rounds++; picks[p]++; if (h.over[p]) bust++; }
        const rk = rankOf(eng.ranking(st));
        n++; rank += rk.hero; pts += st.totals.hero; if (rk.hero === 1) first++; if (rk.hero <= 3) top3++; if (rk.hero >= 9) prison++;
      }
      res[name] = { n, avgPts: +(pts / n).toFixed(2), avgRank: +(rank / n).toFixed(2), first: pct(first, n), top3: pct(top3, n), prison: pct(prison, n), picks: { red: pct(picks.red, rounds), blue: pct(picks.blue, rounds), white: pct(picks.white, rounds) }, bust: pct(bust, rounds) };
    }
    const out = {
      n: N, policies: res,
      answers: { asked: ans.asked, saidGate: pct(ans.gate, ans.asked), undecided: pct(ans.undecided, ans.asked), secret: pct(ans.secret, ans.asked), refused: pct(ans.refused, ans.asked), noReply: pct(ans.noReply, ans.asked), truthfulWhenSaid: pct(ans.truthful, ans.gate) },
      byNpc: Object.fromEntries(Object.entries(byNpc).map(([k, v]) => [k, { said: pct(v.gate, v.asked), truthful: pct(v.truthful, v.gate) }])),
    };
    if (process.env.TALK_OUT) writeFileSync(process.env.TALK_OUT, JSON.stringify(out, null, 1));
    console.log(JSON.stringify(out, null, 1));
    expect(Object.keys(res).length).toBe(Object.keys(POLICIES).length);
  }, 1_200_000);
});
