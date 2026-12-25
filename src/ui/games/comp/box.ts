import { assetUrl } from '../../../assets/registry';
import { monthWord, t as tt } from '../../../i18n/i18n';
import type { CompDep, CompG, CompLedger, CompPerson } from '../../../matches/comp_rule';
import * as RL from '../../../matches/comp_rule';
import { $, art, AU, FR, U, WD, depName, listen, unlisten } from './ctx';

/** 上納箱：お金をつかみ取る大画面と、専務が先月の帳簿を調べる仕事（箱に触る動きは court.ts） */
export function initBox(): void {
  const { se } = U,
    F = FR,
    R = Math.random,
    H = Math.hypot;
  /** 箱の前に立つ所。hub は会議室の箱、safe は社長室の金庫 */
  F.BX = { sales: ['sales', 1120, 372], dev: ['dev', 160, 372], pr: ['pr', 1080, 566], hub: ['hub', 806, 336], safe: ['pres', 1090, 346] };
  /** 部屋の入口の帳簿の前 */
  const LED: Record<CompDep, [string, number, number]> = { sales: ['sales', 200, 346], dev: ['dev', 1080, 346], pr: ['pr', 800, 320] };

  /**
   * お金をつかみ取る大画面。1回つかむごとに額が増え、長くいるほど見つかりやすい。長くても10秒で、やめ時は自分で決める。
   * eyes＝いま同じ部屋にいる人（いなければ、通りかかる人が見る事がある）
   */
  F.snatch = (safe: boolean, cap: number, eyes: CompPerson[]): Promise<{ n: number; by: CompPerson | null }> =>
    new Promise((ok) => {
      const e = $('#big'),
        N = 9,
        kinds = ['i_coins', 'i_bill', 'i_coins', 'i_bar', 'i_coins', 'i_bill', 'i_bar', 'i_coins', 'i_bill'],
        val = RL.grabs(cap),
        // 大きい物ほど、持ち上げるのに時間がかかる
        slow: Record<string, number> = { i_coins: 0.2, i_bill: 0.4, i_bar: 0.7 },
        worth = (kd: string) => (kd === 'i_bar' ? val.bar : kd === 'i_bill' ? val.bill : val.coin);
      e.innerHTML = `<div class="sn8"><img class="bg8" src="${art(safe ? 'g_safe' : 'g_box')}" alt="">${kinds
        .map((k, i) => `<button class="it8" data-i="${i}" aria-label="${tt('comp.box.money')}" style="left:${250 + (i % 5) * 96 + (i > 4 ? 48 : 0) + R() * 22}px;top:${i > 4 ? 254 : 136 + R() * 12}px;--r:${(R() - 0.5) * 34}deg"><img src="${art(k)}" alt=""><small>${worth(k)} G</small></button>`)
        .join('')}<img class="hd8" src="${assetUrl('ui/ls/ls_hand_open') ?? ''}" alt=""><div class="nm8"><small>${tt('comp.box.got')}</small><b>0 G</b></div><div class="ey8"><small>${tt(eyes.length ? 'comp.box.eye' : 'comp.box.eye0')}</small><i><u></u></i></div><button class="c g cl8" data-v="x">${tt('comp.box.close')}</button></div>`;
      e.hidden = false;
      const root = e.querySelector('.sn8'),
        hand = e.querySelector('.hd8'),
        eye = e.querySelector('.ey8'),
        open = hand.src,
        grab = assetUrl('ui/ls/ls_hand_grab') ?? '';
      let n = 0,
        k = 0,
        t = 0,
        cool = 0,
        beat = 0,
        dead = false;
      const at = (x: number, y: number) => {
          hand.style.left = x + 'px';
          hand.style.top = y + 'px';
        },
        mv = (x: any) => {
          const p = U.pt(x);
          at(p.x, p.y);
        };
      at(340, 322);
      const fin = async (by: CompPerson | null) => {
        if (dead) return;
        dead = true;
        root.querySelectorAll('button').forEach((b: HTMLButtonElement) => (b.disabled = true));
        off();
        unlisten('pointermove', mv);
        if (by) {
          se('warn');
          root.classList.add('ct8');
          root.insertAdjacentHTML('beforeend', `<div class="se8"><img src="${U.pic(by, 'surprise')}" alt=""><b>${tt('comp.box.seen', { name: by.name })}</b></div>`);
          await U.sleep(1500);
        } else await U.sleep(250);
        e.hidden = true;
        ok({ n, by });
      };
      const off = U.loop((d: number) => {
        t += d;
        cool -= d;
        beat -= d;
        eye.querySelector('u').style.width = Math.min(100, t * 10) + '%';
        if (beat <= 0) {
          beat = Math.max(0.45, 1.15 - t * 0.08);
          AU.beat();
        }
        if (cool <= 0 && hand.src !== open) hand.src = open;
        if (R() < (eyes.length ? 0.04 + 0.028 * t : 0.008 + 0.008 * t) * d && k) {
          void fin(RL.pick(eyes.length ? eyes : RL.on(U.g).filter((x) => x.i)));
          return false;
        }
        if (t >= 10) {
          void fin(null);
          return false;
        }
        return !dead;
      });
      listen('pointermove', mv);
      root.addEventListener('pointerdown', mv);
      root.addEventListener('click', (x: any) => {
        if (dead) return;
        if (x.target.closest('.cl8')) return void fin(null);
        const b = x.target.closest('.it8');
        if (!b || cool > 0 || b.classList.contains('go8')) return;
        const q = b.getBoundingClientRect(),
          p = U.pt({ clientX: q.left + q.width / 2, clientY: q.top + q.height / 2 });
        at(p.x, p.y);
        hand.src = grab;
        const kd = kinds[+b.dataset.i];
        cool = slow[kd];
        k++;
        n = Math.min(cap, n + worth(kd));
        b.classList.add('go8');
        b.disabled = true;
        se(k % 3 ? 'coin' : 'coin2', 0.6);
        WD.chime(k - 1);
        e.querySelector('.nm8 b').textContent = `${n} G`;
        if (k >= N) void fin(null);
      });
    });

  /** 専務の仕事：3つの部屋の入口にある先月の帳簿を見比べ、箱のお金が足りない部屋を見分ける。返すのは正しく見分けた数 */
  F.audit = async (g: CompG): Promise<number> => {
    const led = g.led ?? [],
      look: Partial<Record<CompDep, boolean>> = {},
      nm = (i: number) => (i ? g.people[i]!.name : tt('comp.month.1'));
    WD.lock = false;
    for (;;) {
      const L = led.filter((l) => !(l.d in look));
      if (!L.length) break;
      U.clk(tt('comp.led.clk', { n: led.length - L.length, m: led.length }));
      const l = await new Promise<CompLedger>((ok) => {
        WD.lock = false;
        WD.tick = () => {
          const h = WD.hero;
          if (WD.lock) return WD.btn(null);
          const on = L.find((z) => h.room === LED[z.d][0] && H(h.x - LED[z.d][1], h.y - LED[z.d][2]) < 90),
            // 同じ部屋の帳簿が先。ほかの部屋なら、通る部屋の少ない順
            to = on ?? L.slice().sort((a, b) => WD.hop(h.room, LED[a.d][0]).length - WD.hop(h.room, LED[b.d][0]).length)[0]!;
          F.aim(...LED[to.d], 'o_ledger', !!on);
          if (on)
            WD.btn(tt('comp.led.open'), () => {
              WD.lock = true;
              WD.btn(null);
              WD.tick = WD.aim = null;
              se('paper');
              ok(on);
            });
          else F.closed(F.why());
        };
      });
      const v = await U.modal(
        `<div class="ld8"><h2>${tt('comp.led.t', { d: depName(l.d), m: monthWord(RL.MON[g.k - 1]!) })}</h2><div><ul>${RL.wrote(l).map((x) => `<li><span>${nm(x.i)}</span><b>${x.e} G</b></li>`).join('')}</ul><p><span>${tt('comp.led.box')}</span><b>${RL.boxed(g, l)} G</b></p></div><h3>${tt('comp.led.q')}</h3></div><div class="acts">${U.btn('y', tt('comp.led.y'))}${U.btn('n', tt('comp.led.n'))}</div>`,
      );
      look[l.d] = v === 'n';
      U.log(tt(v === 'n' ? 'comp.led.log.n' : 'comp.led.log.y', { d: depName(l.d), m: monthWord(RL.MON[g.k - 1]!) }), tt('comp.led.k'));
    }
    g.look = look;
    return led.filter((l) => look[l.d] === RL.gone(g, g.k - 1, l.d) > 0).length;
  };
}
