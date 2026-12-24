import { it } from 'vitest';
import * as RL from '../src/matches/comp_rule';
import HID from '../src/data/npc_hidden.json';
import { Rng } from '../src/core/rng';
const ALL = Object.values(RL.WHO).map((w) => w.who);
const OLD = ['rosa','danny','leon','coco','rich','celine','monica','lance','mike','emily'].map((k) => RL.WHO[k].who);
const m = (a: number[]) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const H: any = (HID as any).characters;
it('sim', () => {
  const N = +(process.env.N || 500);
  for (const [lab, POOL] of [['見本の10人', OLD], ['22人', ALL]] as const) for (const lv of (process.env.LV || 'normal').split(',') as any[]) {
    console.log('==', lab, lv);
    for (const [n, r, h] of [['何もしない', 'sales', { a: .5 }], ['まじめ65', 'sales', { a: .65 }], ['まじめ80', 'sales', { a: .8 }], ['ゴマ7 a65', 'sales', { a: .65, f: 7 }], ['ゴマ12 a65', 'sales', { a: .65, f: 12 }], ['倒す', 'sales', { a: .65, f: 4, plot: .6, wise: 1 }], ['部長ゴマ12', 'sales_h', { a: .65, f: 12 }], ['専務', 'sen', { a: .65, f: 5 }], ['社長 蜜.5', 'pres', { scat: 20, hunt: 9, take: .5 }]] as [string, RL.CompRole, RL.CompAuto][]) {
      const Y: number[] = [], C: number[] = []; const rng = Rng.from(77); RL.useRng(() => rng.next());
      for (let t = 0; t < N; t++) { const W = RL.shuf([...POOL]).slice(0, 7), rs = RL.shuf(RL.ROLES.filter((x) => x !== r)); const g = RL.make(['hero' as any, ...W].map((who) => ({ who, traits: H[who] })), [r, ...rs], lv); while (g.k < 12) RL.auto(g, h); const f = RL.final(g); Y.push(f.rk.indexOf(g.people[0]) + 1); C.push(g.co.cash); }
      console.log(n.padEnd(10, '　'), '奈落', Math.round(m(Y.map((y) => +(y > 5))) * 100), '1位', Math.round(m(Y.map((y) => +(y === 1))) * 100), '資産', Math.round(m(C)));
    }
  }
}, 600000);
