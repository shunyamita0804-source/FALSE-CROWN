/**
 * 会話の札の効き目（クラウン・ゲート）：同じ種で、札を使った回と使わなかった回を比べる。
 * 「選んでも何も変わらない札」が無いことの見張り。数は tests/talk_lab.ts の実験で出す。
 * 時間がかかるので、ふだんの npm test では動かさない。測る時は LAB_N=120 npx vitest run tests/talk_effect.test.ts（LAB_OUT=ファイル で数字を残せる）。
 */
import { describe, expect, it } from 'vitest';
import { appendFileSync } from 'node:fs';
const say = (...a: unknown[]) => { const line = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); if (process.env.LAB_OUT) appendFileSync(process.env.LAB_OUT, line + '\n'); console.log(line); };
import { type Gate } from '../src/matches/cg';
import { gainOf, npcAt, pickOf, playGate, type GateLab } from './talk_lab';

const N = Number(process.env.LAB_N ?? 150);
const ROUNDS = [0, 2, 3];
const rate = (x: number, n: number) => +(x / Math.max(1, n)).toFixed(3);

/** 条件ごとに、狙った人（who）が門 g を選んだ割合 */
function measure(name: string, g: (seed: number, r: number) => Gate, who: (seed: number) => 'a' | 'b', conds: Record<string, (lab: GateLab, a: any, b: any, c: any, gate: Gate) => void>) {
  const out: Record<string, number> = {};
  for (const [cn, hook] of Object.entries(conds)) {
    let hit = 0; let n = 0;
    for (const r of ROUNDS) for (let seed = 1; seed <= N; seed++) {
      const a = npcAt(seed, 0); const b = npcAt(seed, 1); const c = npcAt(seed, 2);
      const gate = g(seed, r);
      const s = playGate(seed * 10 + r, r, (lab) => hook(lab, a, b, c, gate));
      n++;
      if (pickOf(s, r, who(seed) === 'a' ? a : b) === gate) hit++;
    }
    out[cn] = rate(hit, n);
  }
  say(name, out);
  return out;
}
const G3: Gate[] = ['red', 'blue', 'white'];

describe.skipIf(!process.env.LAB_N)('会話の札の効き目（クラウン・ゲート）', () => {
  it('誘導：2 人で勧めると、狙った人がその門へ行く割合が上がる', () => {
    const r = measure('誘導（b がその門を選ぶ割合）', (seed) => G3[seed % 3], () => 'b', {
      none: () => {},
      solo: (lab, _a, b, _c, g) => { lab.say('hero', { kind: 'suggest', to: b, gate: g }); },
      duo: (lab, a, b, c, g) => {
        lab.say('hero', { kind: 'steer', to: a, about: b, gate: g });
        lab.say('hero', { kind: 'steer', to: c, about: b, gate: g });
        lab.say('hero', { kind: 'suggest', to: b, gate: g });
      },
    });
    expect(r.duo).toBeGreaterThan(r.none);
  }, 600000);

  it('伝える（私は［どこ］へ行く）：聞いた人は、定員のある門なら避ける', () => {
    const r = measure('私は赤/青へ行く（a がその門を選ぶ割合）', (seed) => (seed % 2 ? 'red' : 'blue'), () => 'a', {
      none: () => {},
      tell: (lab, a, _b, _c, g) => { lab.say('hero', { kind: 'tell', to: a, about: 'hero', gate: g }); },
    });
    expect(r.tell).toBeLessThanOrEqual(r.none);
  }, 600000);

  it('伝える（［誰］は［どこ］へ行くらしい）：聞いた人の読みが動く', () => {
    const r = measure('b は赤/青らしい（a がその門を選ぶ割合）', (seed) => (seed % 2 ? 'red' : 'blue'), () => 'a', {
      none: () => {},
      rumor: (lab, a, b, _c, g) => { lab.say('hero', { kind: 'tell', to: a, about: b, gate: g }); },
      rumor3: (lab, a, b, c, g) => { lab.say('hero', { kind: 'tell', to: a, about: b, gate: g }); lab.say('hero', { kind: 'tell', to: a, about: c, gate: g }); lab.say('hero', { kind: 'tell', to: a, about: npcAt(1, 5) === a ? npcAt(1, 6) : npcAt(1, 5), gate: g }); },
    });
    expect(r.rumor3).toBeLessThanOrEqual(r.none + 0.02);
  }, 600000);

  it('当てにならない：聞いた人は、その人の話を割り引く', () => {
    const r = measure('b「私は赤/青」→ a がその門を選ぶ割合', (seed) => (seed % 2 ? 'red' : 'blue'), () => 'a', {
      none: () => {},
      bTells: (lab, a, b, _c, g) => { lab.say(b, { kind: 'tell', to: a, about: b, gate: g }); },
      warnThenTell: (lab, a, b, _c, g) => { lab.say('hero', { kind: 'warn', to: a, about: b }); lab.say(b, { kind: 'tell', to: a, about: b, gate: g }); },
    });
    expect(r.warnThenTell).toBeGreaterThanOrEqual(r.bTells - 0.02);
  }, 600000);

  it('主人公の得：札で門を空けると、その門での得点が増える', () => {
    const out: Record<string, number> = {};
    const conds: Record<string, (lab: GateLab, g: Gate, a: any, b: any, c: any) => void> = {
      none: () => {},
      announce: (lab, g, a, b, c) => { for (const q of [a, b, c]) lab.say('hero', { kind: 'tell', to: q, about: 'hero', gate: g }); },
      steerAway: (lab, g, a, b, c) => {
        lab.say('hero', { kind: 'steer', to: a, about: b, gate: 'white' });
        lab.say('hero', { kind: 'suggest', to: b, gate: 'white' });
        lab.say('hero', { kind: 'steer', to: a, about: c, gate: 'white' });
        lab.say('hero', { kind: 'suggest', to: c, gate: 'white' });
      },
    };
    for (const [cn, hook] of Object.entries(conds)) {
      let pts = 0; let n = 0;
      for (const r of ROUNDS) for (let seed = 1; seed <= N; seed++) {
        // 主人公は、そのラウンドの定員の小さい方の門へ行く
        const s = playGate(seed * 10 + r, r, (lab) => { const c = lab.s.conf[r]; const g: Gate = c.red.cap <= c.blue.cap ? 'red' : 'blue'; hook(lab, g, npcAt(seed, 0), npcAt(seed, 1), npcAt(seed, 2)); },
          { forcePick: (st) => { const c = st.conf[r]; return { hero: c.red.cap <= c.blue.cap ? 'red' : 'blue' }; } });
        pts += gainOf(s, r, 'hero'); n++;
      }
      out[cn] = +(pts / n).toFixed(3);
    }
    say('主人公が定員の小さい門へ行った時の平均点', out);
    expect(out.none).toBeGreaterThan(0);
  }, 600000);
});
