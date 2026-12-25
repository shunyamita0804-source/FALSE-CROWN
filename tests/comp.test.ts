import { describe, expect, it } from 'vitest';
import { factsOf, noteMatchFacts } from '../src/core/matchFacts';
import { innerSplits, mainOpts } from '../src/core/day1proto';
import { Rng } from '../src/core/rng';
import { newSlot, runToEnd } from '../src/core/runner';
import { newGame } from '../src/core/state';
import { ALL_IDS, NPCS, type CharId } from '../src/data/characters';
import type { Difficulty } from '../src/data/config';
import BOSS from '../src/locales/ja/comp_boss_lines.json';
import LINES from '../src/locales/ja/comp_lines.json';
import JA from '../src/locales/ja/comp.json';
import NEWS from '../src/locales/ja/comp_news_lines.json';
import { COMP, COMP_CONF, COMP_SEGS, compSeg, type CompMove, type CompState } from '../src/matches/comp';
import * as RL from '../src/matches/comp_rule';

const NPC8 = Object.values(RL.WHO).map((w) => w.who);
const eight = (seed: number): CharId[] => ['hero', ...Rng.from(seed * 31 + 7).shuffle([...NPC8]).slice(0, 7)];
const mk = (seed = 1, players = eight(seed), opts: Record<string, unknown> = {}): CompState =>
  COMP.init(players, Rng.from(seed), { priority: [...players], bank: Object.fromEntries(players.map((p) => [p, 5])), ...opts });
const go = (s: CompState, m: CompMove) => { expect(COMP.validate(s, 'hero', m), JSON.stringify(m).slice(0, 80)).toBe(true); COMP.submit(s, 'hero', m); };
/** 主人公は席を望まず、残りは計算だけで最後まで */
function play(seed: number, opts: Record<string, unknown> = {}, each?: (s: CompState) => void): CompState {
  const s = mk(seed, eight(seed), opts); go(s, { t: 'role', role: null, bid: 0 });
  for (let n = 0; n < 20 && !COMP.done(s); n++) { go(s, { t: 'auto' }); each?.(s); }
  expect(COMP.done(s)).toBe(true);
  return s;
}

describe('クラウン・カンパニーの決まり', () => {
  it('8つの席に1人ずつ。社長は1人、専務は1人、部は3つに部長と社員', () => {
    for (let i = 0; i < 30; i++) {
      const s = mk(i); go(s, { t: 'role', role: null, bid: 0 });
      expect(s.g!.people.map((p) => p.role).sort()).toEqual([...RL.ROLES].sort());
      expect(s.g!.people[0].who).toBe('hero');
    }
  });

  it('席のくじ：取れた人だけがメダルを払い、外れた人のメダルは戻る', () => {
    let lost = 0, won = 0;
    for (let i = 0; i < 80; i++) {
      const s = mk(i); go(s, { t: 'role', role: 'pres', bid: 3 });
      const lot = s.lots.find((l) => l.role === 'pres')!, me = s.g!.people[0];
      expect(lot.bids.find((b) => b.who === 'hero')?.n).toBe(3);
      if (lot.win === 'hero') { won++; expect(me.role).toBe('pres'); expect(s.bank.hero).toBe(2); } else { lost++; expect(me.role).not.toBe('pres'); expect(s.bank.hero).toBe(5); }
      expect(s.charges.map((c) => c.who).sort()).toEqual(s.lots.map((l) => l.win).sort());
      for (const p of s.players) expect(s.bank[p]!).toBeGreaterThanOrEqual(0);
    }
    expect(won).toBeGreaterThan(10); expect(lost).toBeGreaterThan(5);
  });

  it('メダルが無い・多すぎる出し方はできない', () => {
    const s = mk(1, eight(1), { bank: { hero: 1 } });
    expect(COMP.validate(s, 'hero', { t: 'role', role: 'pres', bid: 2 })).toBe(false);
    expect(COMP.validate(s, 'hero', { t: 'role', role: 'pres', bid: 0 })).toBe(false);
    expect(COMP.validate(s, 'hero', { t: 'role', role: null, bid: 1 })).toBe(false);
    expect(COMP.validate(s, 'hero', { t: 'role', role: 'pres', bid: 1 })).toBe(true);
    expect(COMP.validate(s, s.players[1], { t: 'role', role: null, bid: 0 })).toBe(false);
  });

  it('12か月。クビは3か月ごとに多くて1人、社長はいつも1人。お金と資産は負にも小数にもならない', () => {
    for (let i = 0; i < 60; i++) {
      let months = 0, before = 0;
      const s = play(i, {}, (x) => {
        months++;
        const g = x.g!, fired = g.people.reduce((n, p) => n + p.hist.length, 0);
        expect(g.people.filter((p) => p.role === 'pres').length).toBe(1);
        expect(new Set(g.people.filter((p) => p.role).map((p) => p.role)).size).toBe(g.people.filter((p) => p.role).length);
        expect(fired - before).toBeLessThanOrEqual(months % 3 === 0 ? 1 : 0); before = fired;
        for (const p of g.people) { expect(p.gold).toBeGreaterThanOrEqual(0); expect(Number.isInteger(p.gold)).toBe(true); }
        expect(g.co.cash).toBeGreaterThanOrEqual(0);
      });
      expect(months).toBe(12);
      const gold = s.rk.map((w) => s.g!.people.find((p) => p.who === w)!.gold);
      expect(gold).toEqual([...gold].sort((a, b) => b - a));
      expect(COMP.ranking(s).length).toBe(8);
    }
  });

  it('手持ちが同じ時は、渡された順（アセンブルの順位）で決まる', () => {
    const s = mk(4); s.priority = [...s.players].reverse(); go(s, { t: 'role', role: null, bid: 0 });
    for (let n = 0; n < 11; n++) go(s, { t: 'auto' });
    const g = structuredClone(s.g!); g.k = 12; g.co.cash = 0; for (const p of g.people) { p.gold = 100; p.bag = 0; }
    go(s, { t: 'step', at: 72, g, ui: {} });
    const by = (r: (p: RL.CompPerson) => boolean) => s.rk.filter((w) => r(s.g!.people.find((p) => p.who === w)!));
    for (const n of new Set(s.g!.people.map((p) => p.gold))) { const L = by((p) => p.gold === n); expect(L).toEqual(s.priority.filter((w) => L.includes(w))); }
    // 結果の注記「優先順位でこの順」は、同じ手持ちの所だけに出る
    const gold = (w: CharId) => s.g!.people.find((p) => p.who === w)!.gold, tied = innerSplits(COMP, s);
    expect(tied.length).toBeGreaterThan(0); for (const L of tied) expect(new Set(L.map(gold)).size).toBe(1);
  });

  it('同じ場面は、開き直しても同じ乱数。ちがう場面はちがう乱数', () => {
    const s = mk(9); go(s, { t: 'role', role: null, bid: 0 });
    const take = (at: number) => { compSeg(s, at); return [RL.rand(), RL.rand(), RL.rand()]; };
    expect(take(7)).toEqual(take(7)); expect(take(7)).not.toEqual(take(8));
  });

  it('同じ場面を開き直すと、相場や答えが前と替わる（見てからやり直せない）', () => {
    const s = mk(9); go(s, { t: 'role', role: null, bid: 0 });
    const draw = () => { compSeg(s); return [RL.rand(), RL.rand(), RL.rand()]; };
    go(s, { t: 'open', at: 0 }); const first = draw(); expect(draw()).toEqual(first);
    go(s, { t: 'open', at: 0 }); expect(draw()).not.toEqual(first);
    expect(COMP.validate(s, 'hero', { t: 'open', at: 1 })).toBe(false);
    go(s, { t: 'step', at: 1, g: structuredClone(s.g!), ui: {} }); go(s, { t: 'open', at: 1 }); expect(s.open).toEqual({ at: 1, n: 0 });
  });

  it('月の途中で開き直しても、途中の状態から最後まで進む。戻る手・作り替えた人は受けつけない', () => {
    const s = mk(11); go(s, { t: 'role', role: null, bid: 0 });
    const g = structuredClone(s.g!); RL.begin(g); compSeg(s, 1); RL.allWork(g); RL.work(g, g.people[0], 0.6);
    go(s, { t: 'step', at: 2, g, ui: { seen: 1 } });
    const back = JSON.parse(JSON.stringify(s)) as CompState;
    expect(COMP.view(back, 'hero').ui).toEqual({ seen: 1 });
    expect(COMP.validate(back, 'hero', { t: 'step', at: 2, g, ui: {} })).toBe(false);
    const bad = structuredClone(g); bad.people[1].who = 'npc_xx' as CharId;
    expect(COMP.validate(back, 'hero', { t: 'step', at: 3, g: bad, ui: {} })).toBe(false);
    const nan = structuredClone(g); nan.people[1].gold = NaN;
    expect(COMP.validate(back, 'hero', { t: 'step', at: 3, g: nan, ui: {} })).toBe(false);
    for (let n = 0; n < 20 && !COMP.done(back); n++) go(back, { t: 'auto' });
    expect(COMP.done(back)).toBe(true); expect(back.g!.k).toBe(12);
    expect(COMP_SEGS.length * 12).toBe(back.at);
  });

  it('毎月セーブして開き直しても、開き直さない時とまったく同じ結果になる', () => {
    for (let i = 0; i < 12; i++) {
      const a = play(i); let b = mk(i); go(b, { t: 'role', role: null, bid: 0 });
      while (!COMP.done(b)) { b = JSON.parse(JSON.stringify(b)) as CompState; go(b, { t: 'auto' }); }
      expect(b.rk).toEqual(a.rk); expect(JSON.stringify(b.g)).toBe(JSON.stringify(a.g));
    }
  });

  it('ほかの人には、会社の中の数字を渡さない（主人公・観戦・終わった後だけ）', () => {
    const s = mk(3); go(s, { t: 'role', role: null, bid: 0 });
    expect(COMP.view(s, s.players[1]).g).toBeNull();
    expect(COMP.view(s, 'hero').g).toBeTruthy();
    expect(COMP.view(s, s.players[1]).ui).toEqual({});
  });

  it('社長の犬：ユリウス・リチャード・ロザリー・レックスは希望しない。希望者がいない月は犬なし', () => {
    const proud = ['yurius', 'rich'];
    for (const k of proud) expect(RL.WHO[k].dog).toBeUndefined();
    for (let i = 0; i < 40; i++) play(i, {}, (x) => { const d = x.g!.dogI; if (d != null) expect(RL.WHO[x.g!.people[d].id]?.dog !== undefined || x.g!.people[d].me).toBeTruthy(); });
  });
});

describe('大会へのつなぎ', () => {
  it('NPC だけの試合も、セーブに入る形で最後まで進み、メダルを1度だけ払う', () => {
    for (let i = 1; i <= 6; i++) {
      const s = newGame({ gender: 'm', name: 'A', seed: i, castMode: 'random' }), players = Object.keys(s.actors).filter((x) => x !== 'hero').slice(0, 8) as CharId[];
      for (const p of players) s.actors[p].pieces = 4;
      s.tiePriority = [...players];
      const slot = newSlot(s, 'comp', players, 'main', mainOpts(s, 'comp')); runToEnd(s, slot);
      const st = slot.state as CompState;
      for (const p of players) expect(s.actors[p].pieces).toBe(4 - st.charges.filter((c) => c.who === p).reduce((n, c) => n + c.n, 0));
      expect(st.charges.every((c) => c.paid)).toBe(true);
    }
  });

  it('試合の感想の元になる事実は、本当に起きた事だけ', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const s = newGame({ gender: 'm', name: 'A', seed: 900 + i, castMode: 'random' }), players = ['hero', ...Object.keys(s.actors).filter((x) => x !== 'hero').slice(0, 7)] as CharId[];
      s.tiePriority = [...players];
      const slot = newSlot(s, 'comp', players, 'main', mainOpts(s, 'comp')); runToEnd(s, slot); noteMatchFacts(s, slot);
      const g = (slot.state as CompState).g!;
      for (const w of players) {
        const p = g.people.find((x) => x.who === w)!, keys = factsOf(s, 'main', s.day, w).map((f) => f.k); keys.forEach((k) => seen.add(k));
        expect(keys.includes('fired')).toBe(!p.role);
        expect(keys.includes('boss') || keys.includes('rise')).toBe(p.role === 'pres');
        if (keys.includes('back')) expect(p.role && p.hist.length).toBeTruthy();
      }
    }
    for (const k of ['fired', 'back', 'boss', 'down', 'rise', 'dog', 'hid']) expect([...seen], k).toContain(k);
  });

  it('難易度：まじめに働くだけの主人公は、やさしいほど下の3人に入りにくい', () => {
    const low = (level: Difficulty) => {
      let n = 0;
      for (let i = 0; i < 240; i++) {
        const R = Rng.derive(77, `comp${i}`); RL.useRng(() => R.next());
        const g = RL.make(eight(i).map((who) => ({ who })), ['sales', ...RL.shuf(RL.ROLES.filter((r) => r !== 'sales'))], level);
        while (g.k < 12) RL.auto(g, { a: 0.65, f: 7 });
        if (RL.final(g).rk.findIndex((p) => p.me) >= 8 - COMP_CONF.fall) n++;
      }
      return n / 240;
    };
    const e = low('easy'), h = low('hard');
    expect(e).toBeLessThan(h); expect(e).toBeGreaterThan(0.05); expect(h).toBeLessThan(0.5);
  }, 60_000);
});

describe('来月の約束と、会議で出す弱み', () => {
  const start = (seed: number, role: RL.CompRole = 'sales') => {
    const s = mk(seed); go(s, { t: 'role', role: null, bid: 0 }); const g = s.g!, me = g.people[0], x = RL.by(g, role)!;
    if (x !== me) { x.role = me.role; me.role = role; }
    const r = Rng.from(seed); RL.useRng(() => r.next()); RL.begin(g); RL.allWork(g); return { g, me };
  };
  it('次の月に確かめる。届けば信頼とごほうび、届かなければ信頼が下がる。約束は1回で消える', () => {
    for (const [a, ok] of [[0.65, true], [0.64, false]] as const) {
      const { g, me } = start(3); RL.vow(g, me, 1); expect(me.vow).toMatchObject({ n: 65, b: false });
      RL.vowed(g); expect(me.vr).toBeNull();
      RL.vow(g, me, 1); g.k++; RL.work(g, me, a); const t = me.t; RL.vowed(g);
      expect(me.vr).toMatchObject({ ok, n: 65 }); expect(Math.sign(me.t - t)).toBe(ok ? 1 : -1); expect(me.vow).toBeNull();
      RL.pay(g); expect((me.vg ?? 0) > 0).toBe(ok);
    }
  });
  it('社長は投資の利益で約束する。社長と部下が入れ替わったら、前の約束は数えない', () => {
    const { g, me } = start(5, 'pres'); RL.vow(g, me, 0); expect(me.vow).toMatchObject({ n: 5, b: true }); g.k++; RL.invest(g, 0.2); const S = g.S; RL.vowed(g);
    expect(me.vr?.ok).toBe(true); expect(g.S).toBeGreaterThan(S);
    RL.vow(g, me, 0); g.k++; const z = RL.by(g, 'dev')!; z.role = 'pres'; me.role = 'dev'; RL.work(g, me, 0.9); RL.vowed(g); expect(me.vr).toBeNull();
  });
  it('NPC も毎月約束し、守る人も外す人もいる', () => {
    let ok = 0, ng = 0;
    for (let i = 0; i < 20; i++) play(i, {}, (s) => s.g!.people.forEach((x) => { if (x.vr) { if (x.vr.ok) ok++; else ng++; } }));
    expect(ok / (ok + ng)).toBeGreaterThan(0.5); expect(ng / (ok + ng)).toBeGreaterThan(0.15);
  });
  it('会議で弱みを出すと、弱みは無くなり、隠し金は会社に戻り、相手に恨まれる', () => {
    const { g, me } = start(7), x = RL.staff(g).find((p) => !p.me)!; expect(RL.evOf(g, x)).toBe(-1); RL.addEv(g, x.i, 'steal'); x.bag = 20; x.rel[0] = 0.6; const c = g.co.cash;
    expect(RL.bring(g, x, me)).toEqual({ t: 'steal', b: 20 }); expect(RL.evOf(g, x)).toBe(-1); expect(g.co.cash).toBe(c + 20); expect(x.bag).toBe(0); expect(x.rel[0]).toBeCloseTo(0.25);
  });
});

describe('弱みの撃ち返し：お金を抜く所を見た同僚が、会議で主人公を暴く', () => {
  const at = (seed: number) => {
    const s = mk(seed); go(s, { t: 'role', role: null, bid: 0 }); const g = s.g!, me = g.people[0], q = g.people.find((p) => p.role === 'sales')!;
    if (q !== me) { const r = me.role; me.role = 'sales'; q.role = r; }
    RL.useRng(Rng.from(seed).next.bind(Rng.from(seed))); return { g, me, x: RL.staff(g).find((p) => !p.me && p.role !== 'sen')! };
  };
  /** 主人公が盗み、x が見て、次の月になった所 */
  const next = (seed: number) => { const z = at(seed); RL.take(z.g, z.me, 20, 'dev'); RL.see(z.g, z.x, z.me, 'dev'); z.g.led = RL.ledger(z.g); z.g.k++; return z; };
  it('見た人だけが知っている。隠し金が無ければ、もう言う事は無い', () => {
    const { g, me, x } = at(3); expect(RL.seer(g)).toBeNull(); RL.take(g, me, 20, 'dev'); expect(RL.seer(g)).toBeNull();
    expect(RL.see(g, x, me, 'dev')).toBe(true); expect(RL.see(g, x, me, 'dev')).toBe(false); expect(RL.seer(g)).toBe(x); RL.drain(g, me); expect(RL.seer(g)).toBeNull();
  });
  it('口止めすると、お金が動いて、もう言われない', () => {
    const { g, me, x } = next(4), a = me.gold, b = x.gold, n = RL.hushCost(g);
    expect(RL.hush(g, x, me)).toBe(n); expect(me.gold).toBe(a - n); expect(x.gold).toBe(b + n); for (let i = 0; i < 40; i++) expect(RL.speaker(g, null)).toBeNull();
  });
  it('撃ち返す：相手の隠し金だけが会社に戻る。認めて返す：信頼の損はしらを切って失敗した時より小さい', () => {
    const one = (a: 'hit' | 'deny' | 'own') => { const { g, me, x } = next(5); RL.addEv(g, x.i, 'steal'); x.bag = 9; me.t = 50; if (a === 'deny') RL.useRng(() => 0.99); const c = g.co.cash, r = RL.answer(g, x, a); return { me, x, r, d: g.co.cash - c }; };
    const h = one('hit'); expect(h.r.ok).toBe(true); expect(h.me.bag).toBe(20); expect(h.x.bag).toBe(0); expect(h.d).toBe(9);
    const o = one('own'), n = one('deny'); for (const z of [o, n]) { expect(z.me.bag).toBe(0); expect(z.d).toBe(20); } expect(o.me.t).toBeGreaterThan(n.me.t + 8);
  });
  it('しらを切る見込みは、社長に信頼されているほど高い', () => { const { g, me, x } = next(6); me.t = 25; const lo = RL.denyP(g, x); me.t = 90; expect(RL.denyP(g, x)).toBeGreaterThan(lo); });
});

describe('上納箱と帳簿', () => {
  const start = (seed: number, role: RL.CompRole = 'sen') => {
    const s = mk(seed); go(s, { t: 'role', role: null, bid: 0 }); const g = s.g!, me = g.people[0], q = g.people.find((p) => p.role === role)!;
    if (q !== me) { const r = me.role; me.role = role; q.role = r; }
    RL.useRng(Rng.from(seed).next.bind(Rng.from(seed))); return { g, me };
  };
  const by = (g: RL.CompG, r: RL.CompRole) => RL.by(g, r)!;
  it('盗んだお金は、次の月の定例会を越えるまで自分の物にならない。戻したお金は、もう責められない', () => {
    const { g } = start(1), a = by(g, 'sales'), b = by(g, 'dev'), ga = a.gold; RL.allWork(g);
    RL.take(g, a, 20, 'sales'); RL.take(g, b, 15, 'pr'); expect(RL.lost(g, 0)).toBe(35); expect(RL.settle(g)).toBe(0); expect(a.gold).toBe(ga);
    g.led = RL.ledger(g); g.k = 1; expect(RL.due(g)).toBe(true); expect(RL.short(g)).toEqual(['sales', 'pr']);
    expect(RL.drain(g, b)).toBe(15); expect(RL.lost(g, 0)).toBe(20); expect(RL.short(g)).toEqual(['sales']); expect(RL.guilty(g, b)).toBe(false);
    RL.settle(g); expect(a.gold).toBe(ga + 20); expect(a.bag).toBe(0); expect(RL.guilty(g, a)).toBe(false);
  });
  it('帳簿は、足りない部屋だけ、稼ぎの合計より箱のお金が少ない', () => {
    const { g } = start(2), a = by(g, 'sales'); RL.allWork(g); RL.take(g, a, 12, 'dev'); g.led = RL.ledger(g); g.k = 1;
    for (const l of g.led) { expect(l.sum).toBe(l.L.reduce((n, x) => n + x.e, 0)); const n = RL.cut(l.sum) - RL.boxed(g, l); expect(n).toBe(RL.gone(g, 0, l.d)); l.d === 'dev' ? expect([10, 20]).toContain(n) : expect(n).toBe(0); }
  });
  it('帳簿の数は端数を切り捨てる：少しだけ盗むと出ない事があり、10 G 以上は必ず出る。1人ずつの稼ぎを足すと、書いてある合計になる', () => {
    let hid = 0, out = 0;
    for (let i = 0; i < 60; i++) {
      const { g } = start(i), a = by(g, 'sales'), n = i % 3 ? 4 : 12; RL.allWork(g); RL.take(g, a, n, 'dev'); const now = RL.gone(g, 0); g.led = RL.ledger(g); g.k = 1;
      expect(RL.gone(g, 0)).toBe(now); expect(RL.due(g)).toBe(now > 0); expect(now % 10).toBe(0);
      if (n > 9) expect(now).toBeGreaterThan(0); else now ? out++ : hid++;
      for (const l of g.led) { const W = RL.wrote(l); expect(W.reduce((s, x) => s + x.e, 0)).toBe(RL.cut(l.sum)); for (const x of W) expect(x.e % 10).toBe(0); }
    }
    expect(hid).toBeGreaterThan(5); expect(out).toBeGreaterThan(5);
  });
  it('つかみ取る場面：全部つかんでも、盗める上限を超えない。どれも1 G 以上', () => { for (let c = 11; c < 90; c++) { const v = RL.grabs(c), t = v.coin * 4 + v.bill * 3 + v.bar * 2; expect(t).toBeLessThanOrEqual(c); expect(t).toBeGreaterThan(c - 3); expect(v.coin).toBeGreaterThan(0); expect(v.bar).toBeGreaterThanOrEqual(v.bill); } });
  it('名指しされて信じられた人は、犯人でも無実でもお金を払う。無実の人が認める事はない。真犯人の隠し金はそのまま残る', () => {
    for (let i = 0; i < 40; i++) {
      const { g, me } = start(i), a = by(g, 'sales'), b = by(g, 'dev'); RL.take(g, a, 20, 'sales'); g.k = 1; b.gold = 100; const c = g.co.cash, r = RL.judge(g, me, b, true);
      expect(r.own).toBe(false); expect(r.n).toBeGreaterThan(0); expect(g.co.cash).toBe(c + r.n); expect(a.bag).toBe(20); expect(RL.guilty(g, a)).toBe(true);
      expect(RL.judge(g, me, a, true).n).toBe(20); expect(a.bag).toBe(0);
    }
  });
  it('NPC の専務は、見た人がいるほど犯人を当てる。いつも当てるわけではなく、足りない部屋は間違えない', () => {
    const rate = (saw: boolean) => { let n = 0; for (let i = 0; i < 300; i++) { const { g } = start(i, 'pr'), s = by(g, 'sen'), a = by(g, 'sales'); RL.take(g, a, 20, 'dev'); if (saw) RL.see(g, s, a, 'dev'); g.k = 1; const w = RL.npcWord(g); expect(w.d).toBe('dev'); if (w.x === a.i) n++; } return n / 300; };
    const lo = rate(false), hi = rate(true); expect(hi).toBeGreaterThan(0.8); expect(lo).toBeLessThan(0.45);
  });
  it('盗む NPC は1か月に多くて2人。3月は、だれも盗めない', () => {
    let two = 0, one = 0;
    for (let i = 0; i < 30; i++) play(i, {}, (s) => { const g = s.g!, L = RL.lootOf(g).filter((l) => l.who && l.k === g.k - 1); expect(L.length).toBeLessThanOrEqual(2); if (g.k === 12) expect(L.length).toBe(0); else if (L.length === 2) two++; else if (L.length) one++; });
    expect(two).toBeGreaterThan(60); expect(one).toBeGreaterThan(60);
  });

  it('専務の達成率：1つも無くならなければ100%。盗まれても、自分で抜いても下がり、発表で取り戻すと上がる。無実の人から取り戻しても同じ', () => {
    const { g } = start(3), s = by(g, 'sen'), a = by(g, 'sales'), b = by(g, 'dev'); RL.allWork(g);
    expect(RL.safeOf(g).a).toBe(1);
    RL.take(g, a, 20, 'dev'); const one = RL.safeOf(g).a; expect(one).toBeLessThan(1);
    RL.take(g, s, 20, 'pr'); const two = RL.safeOf(g).a; expect(two).toBeLessThan(one);
    RL.judge(g, s, b, true); expect(g.rcv).toBeGreaterThan(0); expect(RL.safeOf(g).a).toBeGreaterThan(two);
    const v = RL.guard(g)!; expect(s.a[g.k]).toBe(v); expect(RL.perf(g, s)).toBe(v);
  });

  it('専務の降格：票は要らず、会社に8人のまま。降ろされた人は社員になり、席についたばかりの専務は降ろせない。クビの決まりは別', () => {
    for (let i = 0; i < 40; i++) {
      const { g } = start(i), s = RL.sen(g)!, L = RL.heirs(g), x = L[i % L.length]; g.k = 2; expect(RL.canDemote(g)).toBe(true); expect(L).not.toContain(s);
      const up = RL.demote(g, x);
      expect(RL.sen(g)).toBe(x); expect(RL.isStaff(s)).toBe(true); expect(g.people.map((p) => p.role).sort()).toEqual([...RL.ROLES].sort());
      for (const u of up) expect(g.people[u.i].role).toBe(u.to);
      expect(RL.canDemote(g)).toBe(false); expect(RL.cands(g)).not.toContain(s); expect(s.t).toBeLessThanOrEqual(34);
    }
  });
});

it('手帳のルールに、鍵のままの文が無い', () => { for (const r of COMP.rules) expect(r).not.toMatch(/^comp\./); expect(COMP.rules.length).toBe(9); });

describe('台詞', () => {
  const L = LINES as unknown as Record<string, Record<string, unknown>>, B = BOSS as unknown as Record<string, Record<string, string>>;
  it('出る人の全員に、型と、同じだけの台詞がある', () => {
    for (const id of ALL_IDS) if (id !== 'hero') expect(RL.KEY_OF[id], NPCS[id]?.name ?? id).toBeTruthy();
    const want = Object.keys(L.leon).sort();
    for (const k of Object.keys(RL.WHO)) expect(Object.keys(L[k]).sort(), k).toEqual(want);
  });
  it('好みの飲み物は服ではなく、頼む時の台詞から分かる。服の好みは飲み物ではない', () => {
    for (const k of Object.keys(RL.WHO)) { expect(String(L[k].cup), k).not.toMatch(/着/); expect(String(L[k].wear), k).toMatch(/着/); }
    expect(new Set(Object.keys(RL.WHO).map((k) => L[k].cup)).size).toBe(Object.keys(RL.WHO).length);
  });
  it('人柄の一覧（docs/persona_cards.md）の一人称・語尾・呼び方から外れた文が無い', () => {
    const NG: Record<string, RegExp> = {
      leon: /僕|俺/, coco: /僕|俺/, rich: /俺|おまえ|お前/, mike: /おまえ/, danny: /おまえ|お前|母さん|弁当/, emily: /薬代|施設/, helena: /です。|ません。(?!.)/, celine: /(?<!わ)私|〜|わよ。|かしら/,
      marlene: /孫/, watt: /ふひ|俺/, rex: /てめえ|おまえ/, monica: /(?<!モニカ)私|あなた/, yurius: /あなた|僕|かい。|だね。/, noir: /駒|盤|一手|チェス/, sebas: /正解|不正解|出題|ヒント|おまえ/,
    };
    for (const [k, ng] of Object.entries(NG)) for (const [key, t] of Object.entries(L[k])) expect(String(t), `${k}.${key}`).not.toMatch(ng);
    // 社長（主人公）への文。ヘレナだけは、社長にだけ です・ます で話す
    for (const [k, ng] of Object.entries(NG)) if (k !== 'helena') for (const [key, t] of Object.entries(B[k])) expect(t, `社長へ ${k}.${key}`).not.toMatch(ng);
    // {x} には呼び方（さん・くん など）が付いて入る
    for (const k of Object.keys(RL.WHO)) for (const [key, t] of Object.entries(L[k])) expect(String(t), `${k}.${key}`).not.toMatch(/\{x\}(さん|くん|ちゃん)/);
  });
  it('主人公が社長の時の文：全員にそろい、もとの台詞と同じ差し込みを持ち、へりくだっている', () => {
    const base = (k: string) => k.replace(/[~!]$/, ''), slots = (t: string) => [...new Set(t.match(/\{\w\}/g) ?? [])].sort().join();
    const want = Object.keys(B.mike).filter((k) => !/[~!]$/.test(k)), own = ['leon', 'coco', 'chloe', 'watt'];
    for (const id of Object.keys(RL.WHO)) {
      for (const [k, t] of Object.entries(B[id])) { expect(L[id][base(k)], `${id}.${k} のもとの台詞`).toBeTruthy(); expect(slots(t), `${id}.${k} ${t}`).toBe(slots(String(L[id][base(k)]))); }
      // 元から丁寧な4人は、もとの台詞をそのまま使い、崩れた時の冷たい文を持つ
      if (own.includes(id)) expect(Object.keys(B[id]).filter((k) => k.endsWith('!')).length, id).toBeGreaterThan(9);
      else expect(want.filter((k) => !B[id][k] && L[id][k]), id).toEqual([]);
      expect(B[id]['8hi~'] && B[id]['8fl~'], id).toBeTruthy();
      // 主人公を「お前」「キミ」「あんた」と呼ばない
      for (const [k, t] of Object.entries(B[id])) if (k !== 'aR') expect(t, `${id}.${k} ${t}`).not.toMatch(/お前|キミ|あんた|あなた|君に|君の/);
      for (const [k, t] of Object.entries(B[id])) if (!/[!]$/.test(k)) expect(t, `${id}.${k} ${t}`).not.toMatch(/(だよ|だぜ|だぞ|だね|じゃん|だわ|なのよ|かしらね|くれよ|しろ|よこせ)[。！？]$/);
    }
  });
  it('社長への敬語は、始まりは全員くずれない。不満がたまるほどくずれ、下ろす側に回った人はもっとくずれる。社長でない時は関係ない', () => {
    for (let i = 0; i < 20; i++) {
      const s = mk(i); go(s, { t: 'role', role: null, bid: 0 }); const g = s.g!, me = g.people[0], p = g.people.find((x) => x.role === 'pres')!;
      if (p !== me) { const r = me.role; me.role = 'pres'; p.role = r; }
      const L8 = g.people.filter((x) => !x.me), sum = () => L8.reduce((n, x) => n + RL.slip(g, x), 0);
      g.S = 58; for (const x of L8) expect(RL.slip(g, x)).toBeLessThan(0.2);
      const a = sum(); g.S = 40; const b = sum(); g.S = 20; const c = sum(); expect(b).toBeGreaterThan(a); expect(c).toBeGreaterThan(b);
      g.S = 45; const v = RL.slip(g, L8[0]); g.turned[L8[0].i] = 1; expect(RL.slip(g, L8[0])).toBeGreaterThan(v);
      me.role = 'dev'; L8[0].role = 'pres'; for (const x of L8) expect(RL.slip(g, x)).toBe(0);
    }
  });
  it('新聞の手がかりの文は、どれもメモ1つに収まる。記事の全文は、ほとんど収まらない', () => {
    const N = NEWS as unknown as { when: string[][]; n: Record<string, Record<string, string[][]>>; talk: string[][] };
    const when = N.when.flat(), size = (t: string): number => Math.max(...when.map((w) => [...t.replace('{t}', w)].length));
    const all = Object.values(N.n).flatMap((v) => Object.values(v).flat());
    for (const a of [...all, ...N.talk]) { expect(size(a[2]!), a[2]).toBeLessThanOrEqual(COMP_CONF.memo); expect([...a[0]!].length, a[0]).toBeLessThanOrEqual(15); }
    // 上がるのがいつまでか、の文
    for (const k of ['363', '364', '365']) for (const u of ['366', '367', '368', '369']) expect([...(JA as Record<string, string>)[`comp.boss.${k}`]!.replace('{u}', (JA as Record<string, string>)[`comp.boss.${u}`]!)].length).toBeLessThanOrEqual(COMP_CONF.memo);
    expect(all.filter((a) => size(a[1]!) + size(a[2]!) <= COMP_CONF.memo).length).toBeLessThan(all.length * 0.05);
  });
  it('台詞に、使わない言葉・英語の切れ端・空の文が無い', () => {
    const all: string[] = []; const walk = (x: unknown): void => { if (typeof x === 'string') all.push(x); else if (x && typeof x === 'object') Object.entries(x).forEach(([k, v]) => { if (k !== '_note' && !(k === '9dw' && v === '')) walk(v); }); };
    walk(L); walk(NEWS);
    expect(all.length).toBeGreaterThan(1500);
    for (const s of all) { expect(s.trim(), s).not.toBe(''); expect(s, s).not.toMatch(/undefined|NaN|監獄|ピース|値踏み|昨夜/); }
  });
});
