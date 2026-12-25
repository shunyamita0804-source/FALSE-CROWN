import { t as tt } from '../../../i18n/i18n';
import * as RL from '../../../matches/comp_rule';
import * as FACT from './facts';
import { $, AU, M8, TB, U, line } from './ctx';

/**
 * 信任決議：社長を、このまま社長にしておくか。会社でいちばん大きな場面。
 * 全員を部屋に集め、専務が立つ → 証拠を1枚ずつ突きつける → 社長が言い返す → 役員が付く側を言う → 札が開き、賛成の人が立ち上がる → 言い渡す
 */
export function initCoup(): void {
  const { se } = U,
    T = TB,
    nm = (p: any) => (p.i ? p.name : tt('comp.meet.1')),
    say = (p: any, k: string, mine: string, ex: string) => (p.i ? T.say(p, line(p, k), ex) : T.say(p, mine, ex)),
    STEPS = () => [tt('comp.coup.s0'), tt('comp.coup.s1'), tt('comp.coup.s2'), tt('comp.meet.11')];

  /** 始まり。社員も呼び入れて、全員で囲む */
  M8.coupOpen = async (g: any, sn: any, both = false) => {
    const pr = RL.pres(g);
    AU.bgm('watch', 0.5);
    se('warn');
    await U.big(`<small>${both ? tt('comp.meet.24') : tt('comp.coup.stand', { name: sn.i ? tt('comp.coup.sen', { name: sn.name }) : nm(sn) })}</small>${tt('comp.coup.t')}<small>${pr.i ? tt('comp.coup.q', { name: pr.name }) : tt('comp.coup.qme')}</small>`, 3000, { ic: 'crown', bad: 1 });
    T.open(M8.seats(g), { bg: 'r_meet', steps: STEPS() });
    T.step(tt('comp.coup.s0'));
    T.dark(true);
    T.wait(tt('comp.coup.all'));
    AU.beat();
    await U.sleep(1500);
  };

  /** 専務が社長へ向き直り、解任を求める。証拠は1枚ずつ卓に置く */
  M8.coupCharge = async (g: any, sn: any) => {
    const pr = RL.pres(g),
      C = FACT.charges(g);
    T.spot(sn);
    T.rise(sn, true);
    se('shut', 0.6);
    await say(sn, '8cp', tt('comp.meet.33'), 'anger');
    await T.cut(sn, `<small>${tt('comp.coup.vs')}</small>${tt('comp.coup.ask')}`, 'anger', 1700, 'vs9 cp9', pr);
    T.step(tt('comp.coup.s1'));
    T.spot(pr);
    T.lit(pr, 'normal');
    T.mp(`<p class="say q">${tt(C.length ? 'comp.coup.ev' : 'comp.coup.ev0')}</p><div class="chg9">${C.map((c) => `<span><img src="${U.icon(c.ic)}" alt=""><b>${tt(`comp.coup.ev.${c.k}`, c.v)}</b></span>`).join('')}</div>`);
    const L = [...$('#mp').querySelectorAll('.chg9 span')];
    await U.sleep(700);
    for (let i = 0; i < L.length; i++) {
      L[i].classList.add('on');
      se('shut', 0.7);
      T.shake(pr);
      T.mood(pr, ['wary', 'surprise', 'pale'][Math.min(2, i + 3 - L.length)]);
      await U.sleep(1150);
    }
    if (!L.length) T.mood(pr, 'smirk');
    await T.tap(9000);
    T.step(tt('comp.coup.s2'));
    T.spot(pr);
    se('latch', 0.6);
    await say(pr, 'cR', tt('comp.coup.me'), 'anger');
  };

  /** 主人公がどちらに付いたかを、帯で言い切る */
  M8.coupSide = async (g: any, yes: boolean) => {
    const me = g.people[0],
      pr = RL.pres(g);
    T.spot(me);
    se(yes ? 'over' : 'bell', 0.6);
    await T.cut(me, `<small>${tt('comp.coup.side')}</small>${tt(yes ? 'comp.coup.yes' : 'comp.coup.no')}`, yes ? 'resolve' : 'normal', 1400, yes ? 'rd9 gd9 cp9' : 'bl gd9 cp9');
    T.mood(pr, yes ? 'surprise' : 'normal');
  };

  /** 付く側を言う役員は1人だけ。結果とは逆の側の人から選び、札が開くまで分からなくする */
  M8.coupVoice = async (g: any, c: any) => {
    const H = RL.off(g).filter((o: any) => o.i && o.role !== 'sen' && o.role !== 'pres'),
      x = H.find((o: any) => !!c.V[o.i] !== c.ok) ?? H[0];
    if (!x) return;
    T.spot(x);
    await T.say(x, line(x, c.V[x.i] ? 'cY' : 'cN'), c.V[x.i] ? 'wary' : 'resolve');
  };

  /** 言い渡す */
  M8.coupEnd = async (g: any, sn: any, c: any) => {
    const pr = RL.pres(g),
      y = c.n,
      n = Object.keys(c.V).length - y;
    T.lit(null);
    T.spot(pr);
    T.mp(`<p class="say big3">${tt('comp.coup.count', { y, n })}</p>`);
    for (let i = 0; i < 3; i++) {
      AU.beat();
      await U.sleep(620);
    }
    T.shake(pr);
    if (c.ok) {
      T.card(pr).classList.add('out9');
      T.list().forEach((x: any) => x !== pr && T.mood(x, x.sch > 0.55 || x === sn ? 'smirk' : 'surprise'));
      se('shut');
      se('over', 0.8);
      await T.cut(pr, `<small>${tt('comp.coup.r1')}</small>${tt('comp.stage.cok')}`, 'pale', 2400, 'rd9 gd9 cp9');
    } else {
      T.rise(sn, false);
      T.mood(sn, 'pale');
      se('jingle', 0.8);
      await T.cut(pr, `<small>${tt('comp.coup.r1')}</small>${tt('comp.coup.keep')}`, pr.i ? 'smirk' : 'laugh', 2200, 'gr gd9 cp9');
      T.spot(sn);
      T.shake(sn);
      await U.sleep(700);
    }
    T.dark(false);
    T.list().forEach((x: any) => T.rise(x, false));
  };
}
