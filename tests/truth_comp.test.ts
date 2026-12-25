import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import type { CharId } from '../src/data/characters';
import LINES_JA from '../src/locales/ja/comp_lines.json';
import { COMP, COMP_CONF, type CompState } from '../src/matches/comp';
import * as RL from '../src/matches/comp_rule';
import { agreeKey, caughtKey, charges, denyKey, payGripe, readMs, rumour, sinking, upKey, wooKey } from '../src/ui/games/comp/facts';

/** クラウン・カンパニー：台詞とうわさが、その時の会社の中身と合っているか */
const LINES = Object.fromEntries(Object.entries(LINES_JA).filter(([k]) => k !== '_note')) as unknown as Record<string, Record<string, string>>;
const NPC = Object.values(RL.WHO).map((w) => w.who);
function games(n: number, each: (g: RL.CompG) => void): void {
  for (let seed = 1; seed <= n; seed++) {
    const players: CharId[] = ['hero', ...Rng.from(seed * 17 + 3).shuffle([...NPC]).slice(0, 7)];
    const s: CompState = COMP.init(players, Rng.from(seed), { priority: [...players], bank: Object.fromEntries(players.map((p) => [p, 5])) });
    COMP.submit(s, 'hero', { t: 'role', role: null, bid: 0 });
    for (let k = 0; k < 20 && !COMP.done(s); k++) { COMP.submit(s, 'hero', { t: 'auto' }); if (s.g && !COMP.done(s)) each(s.g); }
  }
}

describe('カンパニー：うわさ', () => {
  it('弱みになる話は本当の事だけ。専務の主人公に、専務の部屋や専務の様子の話はしない', () => {
    const n: Record<string, number> = {};
    games(60, (g) => {
      const me = g.people[0]!, pr = RL.pres(g), sn = RL.sen(g);
      if (!me.role) return;
      // 会議のすぐ後は隠し金が無いので、月の途中の形にする
      for (const x of RL.on(g)) if (!x.me) RL.npcTake(g, x);
      for (const x of RL.on(g)) if (!x.me) for (const sure of [true, false]) {
        const r = rumour(g, x, sure);
        n[`${r.k}/${r.ev}`] = (n[`${r.k}/${r.ev}`] ?? 0) + 1;
        expect(r.w).not.toBe(x); expect(r.w).not.toBe(me); expect(r.w.role).toBeTruthy();
        if (r.ev === 'steal') expect(r.w.bag).toBeGreaterThan(0);
        if (r.ev === 'pact') { expect(g.ally).toBe(true); expect(r.w).toBe(pr); }
        if (r.ev === 'bribe') { expect(r.w.i).toBe(g.traitor); expect(r.w.act).toBe('plot'); }
        if (r.k === 'ru1' || r.k === 'ru3') { expect(sn && !sn.me).toBe(true); expect(x).not.toBe(sn); }
        if (r.k === 'ru1') expect(r.w).not.toBe(sn);
        if (r.k === 'ru3') expect(r.w).toBe(sn);
      }
    });
    for (const k of ['ru0/steal', 'ru0/null', 'ru1/null', 'ru1/bribe', 'ru2/pact', 'ru3/null']) expect(n[k] ?? 0, k).toBeGreaterThan(0);
  });
});

describe('カンパニー：台詞の選び方', () => {
  it('「返します」は隠したお金がある時だけ。「さっきも聞いた」は前の人と同じ話の時だけ', () => {
    expect(caughtKey('steal', 5)).toBe('8ac');
    for (const [t, b] of [['steal', 0], ['bribe', 5], ['pact', 0]] as const) expect(caughtKey(t, b)).toBe('9gd');
    for (const r of [0, 1, 2]) for (const dup of [0, 1, 2]) for (const n of [0, 1]) {
      const k = wooKey({ r, dup }, n);
      expect(k === '9ag').toBe(dup === 1 && r < 2);
      for (const [p, L] of Object.entries(LINES)) expect(L[k], `${p} ${k}`).toBeTruthy();
    }
  });
  it('A を喜ぶのは A の時だけ、「Cですか」は C の時だけ', () => {
    expect([upKey('A'), upKey('B'), upKey('C')]).toEqual(['gA', '9tk', '9tk']);
    expect([agreeKey('A'), agreeKey('B'), agreeKey('C')]).toEqual(['9m0', '9m0', 'gC']);
  });
  it('約束の話をするのは、主人公が社長の時に約束を破られた人だけ。奈落棟を心配するのは、落ちる順位の人だけ', () => {
    let gripe = 0, sink = 0;
    games(40, (g) => {
      const L = RL.staff(g), pr = RL.pres(g);
      if (g.gr) { L.forEach((x) => { x.broke8 = 0; }); const c = payGripe(L, g); if (c) { gripe++; expect(c.k).toBe('9wb'); expect(g.gr[c.x.i]).toBe('C'); } }
      const b = L.find((x) => !x.me);
      if (b) { b.broke8 = 1; expect(payGripe([b], g)).toEqual({ x: b, k: pr.me ? 'pb' : '9wb' }); b.broke8 = 0; }
      for (const x of g.people) { const up = g.people.filter((y) => y.gold > x.gold).length; if (sinking(g, x, COMP_CONF.fall)) { sink++; expect(up).toBeGreaterThanOrEqual(g.people.length - COMP_CONF.fall - g.people.filter((y) => y !== x && y.gold === x.gold).length); } }
    });
    expect(gripe).toBeGreaterThan(0); expect(sink).toBeGreaterThan(0);
  });
  it('社長を下ろす時の説明「専務のほかに部長が2人要る」は、いつの会議でも本当', () => {
    let n = 0;
    games(60, (g) => {
      const sn = RL.sen(g); if (!sn || RL.off(g).length < 3) return;
      const V = Object.keys(RL.coupVotes(g, true).V).length; n++;
      expect(Math.max(2, Math.ceil(V * 0.7)) - 1, `${V}人`).toBe(2);
    });
    expect(n).toBeGreaterThan(100);
  });
  it('使う鍵の台詞が、全員にある（犬の希望だけは、希望しない人は空）', () => {
    const all = new Set(Object.values(LINES).flatMap((L) => Object.keys(L)));
    for (const [p, L] of Object.entries(LINES)) for (const k of all) if (k !== '9dw') expect(L[k], `${p} ${k}`).toBeTruthy();
  });
});

describe('カンパニー：知らせを読む時間', () => {
  it('長い文は、読み終わるまで残る。場面転換の短い絵は、そのまま', () => {
    expect(readMs('<small>見出し</small>短い', 2400)).toBe(2400);
    expect(readMs('あ'.repeat(40), 2200)).toBe(900 + 40 * 85);
    expect(readMs('あ'.repeat(40), 700)).toBe(700);
    expect(readMs(`<div class="${'x'.repeat(200)}">短い</div>`, 1500)).toBe(1500);
  });
});

describe('カンパニー：信任決議と、弱みの撃ち返しの文', () => {
  it('社長に突きつける証拠は、本当に起きている事だけ。3つまで', () => {
    let some = 0;
    games(30, (g) => {
      const C = charges(g), pr = RL.pres(g); expect(C.length).toBeLessThanOrEqual(3); some += C.length;
      for (const c of C) {
        if (c.k === 'weak') expect(c.v.n).toBe(g.weak);
        if (c.k === 'minus') expect(g.rec.at(-1)!.minus).toBe(true);
        if (c.k === 'inv') expect(c.v.n).toBeGreaterThan(0);
        if (c.k === 'vow') expect(pr.vr!.ok).toBe(false);
        if (c.k === 'faith') expect(g.S).toBeLessThan(50);
      }
    });
    expect(some).toBeGreaterThan(0);
  });
  it('「信じてもらえそう」は半分より高い時だけ、「疑っている」は半分より低い時だけ', () => {
    expect([0.85, 0.6, 0.5, 0.38, 0.3].map(denyKey)).toEqual(['comp.saw.p2', 'comp.saw.p2', 'comp.saw.p1', 'comp.saw.p1', 'comp.saw.p0']);
  });
});
