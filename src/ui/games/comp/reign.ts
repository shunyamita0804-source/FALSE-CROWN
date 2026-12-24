import { t as tt } from '../../../i18n/i18n';
import * as RL from '../../../matches/comp_rule';
import { $, FX, LINES, U, WD, called, depName } from './ctx';

/** 社長が代わった時の紹介と、毎月の「この社長らしい出来事」の見せ方。効き目は reign.js で付けてある */
export function initReign(): void {
  const { se } = U,
    nm = (p: any) => (p.i ? p.name : tt('comp.reign.1')),
    who = (id: string) => nm(U.g.people.find((p: any) => p.id === id));
  const pic = (p: any, ex: any, t: any, ms = 3400) => U.big(`<div class="rep"><img src="${U.pic(p, ex)}" alt=""><div>${t}</div></div>`, ms);
  // 代表取締役の紹介：会社の名前と、大きな笑顔だけ
  const card = (RC: any) =>
    U.big(`<div class="ceo9"><img src="${U.pic(RC.p, RC.ex || 'smile')}" alt=""><div><small>${tt('comp.reign.13')}</small><h2>${tt('comp.reign.14')}<b>${nm(RC.p)}</b></h2></div></div>`, 5200);
  FX.CEO = async (g: any) => {
    const p = RL.pres(g),
      st = p.id === 'coco' ? RL.stage(p) : 0;
    g.carded = p.i;
    WD.lock = true;
    WD.show = false;
    U.bg('r_ceo');
    $('#bg').hidden = false;
    se('jingle', 0.7);
    await card({ p, ex: st ? 'smirk' : 'smile' });
    if (p.i) await U.say(p, LINES[p.id].ceo, p.id === 'coco' ? 'surprise' : 'smile');
  };
  // 相手があなたの時は、呼び名を入れない言い方にする
  const to = (p: any, k: string, x: any, n = 'x') => (x.i ? tt(`comp.reign.${k}`, { [n]: called(p, x) }) : tt(`comp.reign.${k}.me`));
  // 話す人から見た呼び方（主人公は「あなた」）
  const call = (p: any, x: any) => (x.i ? called(p, x) : nm(x));
  // ワットが覚えている、あなたの事
  const MEM = [tt('comp.reign.15'), tt('comp.reign.16'), tt('comp.reign.17')];
  const F: any = {
    levy: async (_g: any, p: any, v: any) => {
      se('coin2');
      await U.say(p, tt('comp.reign.18'), 'smirk');
      await pic(p, 'smile', `<small>${tt('comp.reign.19', { n: v.n })}</small>${tt('comp.reign.20', { name: p.name, t: v.t })}<small>${tt('comp.reign.21')}</small>`);
      U.log(tt('comp.reign.22', { n: v.n }), tt('comp.reign.logk'));
    },
    grudge: async (g: any, p: any, v: any) => {
      const x = g.people[v.x];
      se('warn', 0.6);
      await U.say(p, x.i ? tt('comp.reign.23', { name: called(p, x) }) : tt('comp.reign.24'), 'smirk');
      await U.say(p, x.i ? tt('comp.reign.25', { v: LINES[x.id]['8bh'] }) : RL.pick(MEM), 'smirk');
      if (x.i) await U.say(x, LINES[x.id]['9gd'], 'pale');
      await pic(p, 'smirk', `${tt('comp.reign.27')}<small>${tt('comp.reign.28', { name: nm(x) })}</small>`);
      U.log(tt('comp.reign.29', { who: who('watt'), name: nm(x) }), tt('comp.reign.logk'));
    },
    flinch: async (g: any, p: any, v: any) => {
      const x = g.people[v.x];
      await U.say(p, tt('comp.reign.30', { name: called(p, x) }), 'smirk');
      await U.say(x, x.id === 'rich' ? tt('comp.reign.31') : x.id === 'rosa' ? tt('comp.reign.32') : x.id === 'danny' ? tt('comp.reign.33', { who: called(x, p) }) : LINES[x.id]['8hi'], 'wary');
      await U.say(p, tt('comp.reign.34'), 'pale');
      await pic(p, 'pale', `${tt('comp.reign.35')}<small>${tt('comp.reign.36', { name: x.name })}</small>`, 2800);
    },
    rank: async (g: any, p: any, v: any) => {
      const x = g.people[v.x],
        a = g.people[v.a];
      se('paper');
      await U.big(
        `<small>${tt('comp.reign.37')}</small><div class="lot"><div><figure>${U.face(a)}<figcaption>${nm(a)}<small>${tt('comp.reign.38', { m: v.m })}</small></figcaption></figure><figure>${U.face(x)}<figcaption>${nm(x)}<small>${tt('comp.reign.39', { n: v.n })}</small></figcaption></figure></div></div>`,
        3600,
      );
      await U.say(p, x.i ? tt('comp.reign.40', { name: called(p, x) }) : tt('comp.reign.41'), 'normal');
      if (x.i) await U.say(x, LINES[x.id]['8pl'], 'pale');
      U.log(tt('comp.reign.42', { name: nm(x), n: v.n }), tt('comp.reign.logk'));
    },
    raise: async (g: any, p: any, v: any) => {
      await U.big(
        `<small>${tt('comp.reign.43')}</small><div class="lin rq8">${RL.shuf(RL.on(g).filter((x: any) => x.i && x !== p))
          .slice(0, 5)
          .map((x: any) => `<img src="${U.pic(x, 'smile')}" alt="">`)
          .join('')}</div>${tt('comp.reign.44')}`,
        3600,
      );
      await U.say(p, tt('comp.reign.45'), 'sad');
      se('coin2');
      await pic(p, 'pale', `${tt('comp.reign.46', { n: v.n })}<small>${tt('comp.reign.47')}</small>`, 3000);
      U.log(tt('comp.reign.48', { who: who('coco'), n: v.n }), tt('comp.reign.logk'));
    },
    co1: async (g: any, p: any) => {
      WD.show = false;
      await U.big(`<small>${tt('comp.reign.49')}</small>${tt('comp.reign.50', { who: who('coco') })}`, 3600);
      await U.say(p, tt('comp.reign.51'), 'smile');
      await U.say(p, tt('comp.reign.52'), 'smirk');
      await card2(g);
    },
    co2: async (g: any, p: any) => {
      se('warn', 0.5);
      const x = RL.pick(RL.on(g).filter((z: any) => z.i && z !== p));
      await U.say(x, LINES[x.id]['9pay'], 'smile');
      await U.say(p, tt('comp.reign.54'), 'smirk');
      await U.say(x, LINES[x.id]['9jr'], 'pale');
      await pic(p, 'smirk', `${tt('comp.reign.56')}<small>${tt('comp.reign.57', { who: who('coco') })}</small>`, 3800);
      await card2(g);
      U.log(tt('comp.reign.58', { who: who('coco') }), tt('comp.reign.logk'));
    },
    colevy: async (_g: any, p: any, v: any) => {
      await U.say(p, tt('comp.reign.59'), 'smile');
      await U.say(p, tt('comp.reign.60'), 'smirk');
      se('coin2');
      await pic(p, 'smirk', `<small>${tt('comp.reign.61', { n: v.n })}</small>${tt('comp.reign.62', { who: who('coco'), t: v.t })}<small>${tt('comp.reign.63')}</small>`);
      U.log(tt('comp.reign.64', { who: who('coco'), n: v.n }), tt('comp.reign.logk'));
    },
    mood: async (g: any, p: any, v: any) => {
      const o = g.people[v.o],
        x = g.people[v.x];
      se('flip');
      await U.say(p, o.i ? tt('comp.reign.65', { name: called(p, o) }) : tt('comp.reign.66'), 'anger');
      await U.say(p, x.i ? tt('comp.reign.67', { name: called(p, x) }) : tt('comp.reign.68'), 'smile');
      await pic(o, 'pale', `<small>${tt('comp.reign.69')}</small>${tt('comp.reign.70', { name: nm(o), name2: nm(x) })}`);
      U.log(tt('comp.reign.71', { name: nm(o), name2: nm(x) }), tt('comp.reign.logk'));
    },
    pit: async (g: any, p: any, v: any) => {
      const a = g.people[v.a],
        x = g.people[v.x];
      se('chip');
      await U.say(p, x.i ? tt('comp.reign.73', { name: called(p, x), name2: a.i ? called(p, a) : tt('comp.reign.72') }) : tt('comp.reign.74', { name: called(p, a) }), 'smile');
      await U.say(p, tt('comp.reign.75'), 'smirk');
      await U.big(
        `<div class="lot"><div><figure>${U.face(a)}<figcaption>${nm(a)}</figcaption></figure><figure>${U.face(x)}<figcaption>${nm(x)}</figcaption></figure></div></div>${tt('comp.reign.76')}`,
        2800,
      );
    },
    party: async (_g: any, p: any, v: any) => {
      se('win', 0.6);
      await U.say(p, tt('comp.reign.77'), 'smile');
      await pic(p, 'smile', `${tt('comp.reign.78')}<small>${tt('comp.reign.79', { n: v.n })}</small>`);
      U.log(tt('comp.reign.80', { n: v.n }), tt('comp.reign.logk'));
    },
    lazy: async (g: any, _p: any) => {
      const s = RL.sen(g);
      await U.big(`<small>${tt('comp.reign.81')}</small>${tt('comp.reign.82')}<small>${tt('comp.reign.83')}</small>`, 3000);
      if (s && s.i) await U.say(s, LINES[s.id]['9sb'], 'smirk');
      U.log(tt('comp.reign.85'), tt('comp.reign.logk'));
    },
    quest: async (g: any, p: any, v: any) => {
      const a = g.people[v.a];
      se('jingle');
      await U.say(p, a.i ? tt('comp.reign.86', { name: called(p, a) }) : tt('comp.reign.87'), 'smile');
      await pic(a, 'smile', `<small>${tt('comp.reign.88', { m: v.m })}</small>${tt('comp.reign.89', { name: nm(a), n: v.n })}`);
      U.log(tt('comp.reign.90', { name: nm(a), n: v.n }), tt('comp.reign.logk'));
    },
    share: async (g: any, p: any, v: any) => {
      const L = [v.x, v.a].map((i: any) => g.people[i]);
      await U.say(p, tt('comp.reign.91'), 'smile');
      se('coin');
      await pic(p, 'smile', `${tt('comp.reign.92', { v: nm(L[0]), v2: nm(L[1]), n: v.n })}<small>${tt('comp.reign.93')}</small>`);
      U.log(tt('comp.reign.94', { who: who('emily') }), tt('comp.reign.logk'));
    },
    taste: async (g: any, p: any, v: any) => {
      const x = g.people[v.x];
      await U.say(p, x.i ? tt('comp.reign.95', { name: called(p, x) }) : tt('comp.reign.96'), 'wary');
      se('coin2');
      await pic(p, 'smirk', `${tt('comp.reign.97')}<small>${tt('comp.reign.98', { n: v.n })}</small>`);
      U.log(tt('comp.reign.99', { n: v.n }), tt('comp.reign.logk'));
    },
    study: async (g: any, p: any, v: any) => {
      const a = g.people[v.a],
        x = g.people[v.x];
      await U.say(p, to(p, 'study1', a, 'a'), 'smile');
      await U.say(p, to(p, 'study2', x), 'normal');
      await pic(p, 'think', `${tt('comp.reign.study3', { who: who('chloe') })}<small>${tt('comp.reign.up2', { a: nm(a), x: nm(x) })}</small>`);
      U.log(tt('comp.reign.study.log', { a: nm(a), x: nm(x) }), tt('comp.reign.logk'));
    },
    bet: async (_g: any, p: any, v: any) => {
      se('chip');
      await U.say(p, tt('comp.reign.bet1', { n: v.n }), 'smirk');
      await U.sleep(500);
      se(v.ok ? 'win' : 'over', 0.6);
      await U.say(p, tt(v.ok ? 'comp.reign.bet.ok' : 'comp.reign.bet.ng'), v.ok ? 'smirk' : 'pale');
      await pic(p, v.ok ? 'smirk' : 'pale', `${tt(v.ok ? 'comp.reign.bet.ok2' : 'comp.reign.bet.ng2', { n: v.n })}<small>${tt('comp.reign.bet.s')}</small>`);
      U.log(tt('comp.reign.bet.log', { v: v.ok ? '＋' : '−', n: v.n }), tt('comp.reign.logk'));
    },
    mark: async (g: any, p: any, v: any) => {
      const a = g.people[v.a],
        x = g.people[v.x];
      se('paper');
      await U.say(p, tt('comp.reign.mark1', { a: call(p, a), x: call(p, x) }), 'normal');
      await U.big(
        `<small>${tt('comp.reign.mark.s')}</small><div class="lot"><div><figure>${U.face(a)}<figcaption>${nm(a)}<small>${v.m}%</small></figcaption></figure><figure>${U.face(x)}<figcaption>${nm(x)}<small>${v.n}%</small></figcaption></figure></div></div><small>${tt('comp.reign.up2', { a: nm(a), x: nm(x) })}</small>`,
        3600,
      );
      U.log(tt('comp.reign.mark.log', { a: nm(a), x: nm(x) }), tt('comp.reign.logk'));
    },
    quiet: async (g: any, p: any, v: any) => {
      const x = g.people[v.x];
      se('coin', 0.5);
      await U.say(null, tt('comp.reign.quiet1', { x: nm(x), n: v.n }));
      await U.say(p, tt('comp.reign.quiet2'), 'normal');
      await pic(p, 'normal', `${tt('comp.reign.quiet3')}<small>${tt('comp.reign.quiet.s', { x: nm(x), n: v.n })}</small>`);
      U.log(tt('comp.reign.quiet.log', { x: nm(x), n: v.n }), tt('comp.reign.logk'));
    },
    cheer: async (_g: any, p: any, v: any) => {
      se('jingle', 0.6);
      await U.say(p, tt('comp.reign.cheer1'), 'smile');
      await pic(p, 'smile', `${tt('comp.reign.cheer2')}<small>${tt('comp.reign.cheer.s', { n: v.n })}</small>`);
      U.log(tt('comp.reign.cheer.log', { n: v.n }), tt('comp.reign.logk'));
    },
    thrift: async (_g: any, p: any, v: any) => {
      se('coin2', 0.6);
      await U.say(p, tt('comp.reign.thrift1'), 'smirk');
      await pic(p, 'smile', `${tt('comp.reign.thrift2', { n: v.n })}<small>${tt('comp.reign.thrift.s')}</small>`);
      U.log(tt('comp.reign.thrift.log', { n: v.n }), tt('comp.reign.logk'));
    },
    search: async (g: any, p: any, v: any) => {
      const x = g.people[v.x];
      se('warn', 0.6);
      await U.say(p, to(p, 'search1', x), 'anger');
      if (x.i) await U.say(x, LINES[x.id][v.n ? '8ac' : '8in'], v.n ? 'pale' : 'wary');
      se(v.n ? 'coin2' : 'latch');
      await pic(v.n ? x : p, v.n ? 'pale' : 'wary', v.n ? `${tt('comp.reign.search.ok', { n: v.n })}<small>${tt('comp.reign.search.ok.s')}</small>` : `${tt('comp.reign.search.ng')}<small>${tt('comp.reign.search.ng.s', { x: nm(x) })}</small>`);
      U.log(tt('comp.reign.search.log', { x: nm(x) }), tt('comp.reign.logk'));
    },
    move: async (g: any, p: any, v: any) => {
      const o = { a: nm(g.people[v.a]), x: nm(g.people[v.x]), d: depName(v.d), e: depName(v.e) };
      await U.say(p, tt('comp.reign.move1', { ...o, a: call(p, g.people[v.a]), x: call(p, g.people[v.x]) }), 'normal');
      await U.say(p, tt('comp.reign.move2'), 'smirk');
      se('door', 0.6);
      await pic(p, 'smirk', `${tt('comp.reign.move3', o)}<small>${tt('comp.reign.move.s')}</small>`);
      U.log(tt('comp.reign.move.log', o), tt('comp.reign.logk'));
    },
    want: async (g: any, p: any, v: any) => {
      const x = g.people[v.x];
      await U.say(p, to(p, 'want1', x), 'smile');
      if (x.i) await U.say(x, LINES[x.id]['9wb'], 'wary');
      se('coin2');
      await pic(p, 'smile', `${tt('comp.reign.want2', { x: nm(x), n: v.n })}<small>${tt('comp.reign.want.s')}</small>`);
      U.log(tt('comp.reign.want.log', { x: nm(x), n: v.n }), tt('comp.reign.logk'));
    },
    decode: async (g: any, p: any, v: any) => {
      const x = g.people[v.x];
      se('paper');
      await U.say(p, tt('comp.reign.decode1'), 'think');
      if (x.i) await U.say(x, LINES[x.id]['8ac'], 'pale');
      await pic(p, 'think', `${tt('comp.reign.decode2', { x: nm(x), n: v.n })}<small>${tt('comp.reign.decode.s')}</small>`);
      U.log(tt('comp.reign.decode.log', { x: nm(x), n: v.n }), tt('comp.reign.logk'));
    },
    clean: async (_g: any, p: any) => {
      se('paper');
      await U.say(p, tt('comp.reign.clean1'), 'think');
      await pic(p, 'normal', `${tt('comp.reign.clean2')}<small>${tt('comp.reign.clean.s')}</small>`, 2600);
    },
    quiz: async (g: any, p: any, v: any) => {
      const x = g.people[v.x];
      se('bell', 0.6);
      await U.say(p, tt('comp.reign.quiz1'), 'smile');
      await U.say(p, to(p, 'quiz2', x), 'smirk');
      se(v.ok ? 'win' : 'ng', 0.6);
      await U.say(p, tt(v.ok ? 'comp.reign.quiz.ok' : 'comp.reign.quiz.ng'), v.ok ? 'smile' : 'wary');
      await pic(x, v.ok ? 'smile' : 'pale', tt(v.ok ? 'comp.reign.quiz.ok2' : 'comp.reign.quiz.ng2', { x: nm(x), n: v.n }), 2800);
      U.log(tt('comp.reign.quiz.log', { x: nm(x), v: tt(v.ok ? 'comp.reign.quiz.y' : 'comp.reign.quiz.n') }), tt('comp.reign.logk'));
    },
  };
  const card2 = (g: any) => card({ p: RL.pres(g), ex: 'smirk' });
  FX.RV = async (g: any) => {
    const v = g.rv,
      p = RL.pres(g);
    g.rv = null;
    if (!v || !p || !p.i) return;
    WD.lock = true;
    WD.btn(null);
    WD.btn2(null);
    WD.show = false;
    U.bg('r_rules');
    $('#bg').hidden = false;
    U.clk(tt('comp.reign.100'));
    if (v.k === 'new') {
      if (g.carded !== p.i) await FX.CEO(g);
    } else if (F[v.k]) await F[v.k](g, p, v);
    U.top();
    $('#bg').hidden = true;
  };
  FX.RV.F = F;
}
