import { t as tt } from '../../../i18n/i18n';
import * as RL from '../../../matches/comp_rule';
import { $, art, AU, FR, FX, LINES, U, WD, img, later, listen, unlisten } from './ctx';

/** 会社の中を歩く時の部品：人の飾り・部屋の金色・売店・靴みがき・朝のお辞儀。仕事と会議の間の動きは court8.js */
export function initFree(): void {
  const { se } = U,
    R = Math.random,
    H = Math.hypot;
  const F = FR,
    DK: any = { sales: ['sales', [718, 352], [420, 522]], dev: ['dev', [578, 352], [880, 522]], pr: ['pr', [918, 366], [420, 542]] }; // 部長の机は、右に掛けた名札に重ならないよう左寄りに立つ
  F.desk = (p: any) => {
    const d = RL.dep(p);
    return d ? [DK[d][0], ...DK[d][RL.head(p) ? 1 : 2]] : p.role === 'sen' ? ['sen', 640, 502] : ['pres', 1010, 542];
  };
  /** 自分の机の絵の名前（▼を載せる） */
  F.deskPic = (p: any) => (p.role === 'pres' ? 'o_pdesk' : p.role === 'sen' ? 'o_sdesk' : RL.head(p) ? 'o_desk' : 'o_small');
  /** 自分の席で働く（部長は大きい机、社員は小さい机、専務は専務室の机） */
  F.toDesk = (a: any, now = false) => (a.p.role === 'sen' ? WD.desk(a, 'sen', 0, now) : WD.desk(a, DK[RL.dep(a.p)!][0], RL.head(a.p) ? 0 : 1, now));
  const L8 = (p: any, k: any) => (p.i ? LINES[p.id]['8' + k] : '');
  F.L8 = L8;

  // ---- 人の飾り：金のバッジ・鞄・ふくらんだ袋・冷や汗 ----
  /** 抜いたお金の封筒を、脇に抱える。多いほど大きい */
  const sack = (cx: any, x: any, y: any, r: any) => {
    const im = img('p_env'),
      w = 30 + r * 16;
    if (!im.width) return;
    cx.save();
    cx.translate(x, y - 34);
    cx.rotate(-0.18);
    cx.drawImage(im, -w / 2, -w * 0.34, w, w * 0.68);
    cx.restore();
  };
  const ratio = (p: any) => p.bag / Math.max(1, RL.honey(U.g, p));
  const isDog = (p: any) => U.g && U.g.dogI === p.i && p.role && p.role !== 'pres';
  const pre = (a: any) => (cx: any, x: any, y: any) => {
    if (isDog(a.p) && a.dir !== 1) FX.TAIL(cx, x, y, a);
    if (a.i === 0 && a.p.bag > 0 && a.dir !== 1) sack(cx, x + (a.dir === 3 ? -34 : 34), y - 4, Math.min(1.5, ratio(a.p)));
  };
  const deco = (cx: any, x: any, y: any, a: any) => {
    const p = a.p,
      g = U.g;
    if (!p || !g) return;
    if (a.i === 0 && p.bag > 0 && a.dir === 1) sack(cx, x + 30, y - 4, Math.min(1.5, ratio(p)));
    if (isDog(p) && a.dir === 1) FX.TAIL(cx, x, y, a);
    if (isDog(p)) {
      const s = a.dir === 3 ? 1 : -1,
        im = img('p_bag');
      if (im.width) cx.drawImage(im, x + s * 30 - 22, y - 48, 44, 40);
    }
    if (p.i && RL.shaky(g, p)) {
      const t = ((WD.t || 0) * 1.3 + p.i * 0.37) % 1;
      cx.globalAlpha = 1 - t;
      cx.fillStyle = '#9adcff';
      cx.strokeStyle = '#245a86';
      cx.lineWidth = 2;
      cx.beginPath();
      cx.ellipse(x + 24, y - 116 + t * 24, 5, 8, 0, 0, 7);
      cx.fill();
      cx.stroke();
      cx.globalAlpha = 1;
    }
    if (a.crown ?? p.role === 'pres') {
      const im = img('e_ceo');
      if (im.width) cx.drawImage(im, x - 28, y - (a.nap ? 238 : a.sit ? 184 : 172), 56, 42);
    }
  };
  F.cast = () => {
    WD.A = [];
    const add = (p: any) => {
      const a = WD.add({ w: p.who, i: p.i, p, sp: p.i ? WD.NPC : WD.HERO });
      a.deco = deco;
      a.pre = pre(a);
      a.hat = (c: any, w: any, row: any, fr: any, z: any) => isDog(p) && FX.DOG(c, w, row, fr, z);
      return a;
    };
    WD.hero = add(U.g.people[0]);
    RL.on(U.g).forEach((p: any) => {
      if (p.i) add(p);
    });
  };
  const ac = (F.ac = (p: any) => WD.A.find((a: any) => a.p === p));

  // 社長室は、会社のお金でどんどん派手になる
  const gold: any = {};
  const gilt = (w: any) => {
    if (gold[w]) return gold[w];
    const im = img('w_' + w);
    if (!im.width || !im.complete) return null;
    const c = document.createElement('canvas');
    c.width = 144;
    c.height = 192;
    const x = c.getContext('2d')!;
    x.drawImage(im, 0, 768, 144, 192, 0, 0, 144, 192);
    // 明るさを残したまま、影は焦げ茶・光は淡い金に置きかえる（平らに塗ると、顔も服も消える）
    const d = x.getImageData(0, 0, 144, 192),
      q = d.data,
      mix = (u: number, v: number, t: number) => u + (v - u) * t;
    for (let i = 0; i < q.length; i += 4) {
      const l = Math.min(1, ((q[i]! * 0.3 + q[i + 1]! * 0.59 + q[i + 2]! * 0.11) / 255) * 0.9 + 0.1),
        [m, n, t] = l < 0.5 ? [[66, 34, 6], [206, 140, 34], l * 2] : [[206, 140, 34], [255, 240, 176], l * 2 - 1];
      for (let k = 0; k < 3; k++) q[i + k] = mix((m as number[])[k]!, (n as number[])[k]!, t as number);
    }
    x.putImageData(d, 0, 0);
    return (gold[w] = c);
  };
  F.lux = () => {
    const g = U.g,
      p = RL.pres(g),
      n = p.lux,
      L: any = [];
    const pic = (id: string, x: number, y: number, w: number, zy = y) =>
      L.push({
        room: 'pres',
        y: zy,
        f: (cx: any) => {
          const im = img(id);
          if (im.width) cx.drawImage(im, x - w / 2, y - (w * im.height) / im.width, w, (w * im.height) / im.width);
        },
      });
    /** 自分の金の像 */
    const statue = (x: any, y: any, s: any) => {
      pic('x_plinth', x, y + 8, 110 * s);
      L.push({
        room: 'pres',
        y: y + 8.1,
        f: (cx: any) => {
          const c = gilt(p.who);
          if (c) cx.drawImage(c, x - 54 * s, y - 44 * s - 136 * s, 108 * s, 144 * s);
        },
      });
    };
    statue(446, 312, 0.9);
    if (n > 40) pic('x_gold', 836, 320, 150);
    if (n > 80) pic('x_rug', 846, 610, 230, 230);
    if (n > 130) pic('x_horse', 452, 500, 104);
    if (n > 190) pic('x_tower', 818, 452, 104);
    if (n > 280) pic('x_fount', 452, 640, 124);
    return L;
  };

  // 扉まで案内して、机でボタンを押す。進めるボタンをいつも優先する。
  // x・y は立つ所、on は▼を載せる物（無ければ、立つ所の床）、off は着いた（▼を消す）
  F.aim = (room: any, x: any, y: any, on?: string, off = false) => {
    const h = WD.hero,
      set = (v: any) => (WD.aim = Object.assign(WD.aim && WD.aim.room === v.room ? WD.aim : {}, { floor: false, off: false, door: false }, v));
    if (h.room === room) {
      const [mx, my] = on ? WD.topOf(room, on) : [x, y - 14];
      set({ room, x, y: y - 10, mx, my, floor: !on, off });
      return;
    }
    const q = WD.hop(h.room, room)[0];
    if (!q) {
      WD.aim = null;
      return;
    }
    const dx = q[0] < 60 ? 100 : q[2] > 1230 ? 1180 : (q[0] + q[2]) / 2,
      dy = q[1] < 200 ? 250 : q[1] > 600 ? 630 : 380;
    set({ room: h.room, x: dx, y: dy, mx: dx, my: dy === 250 ? 180 : dy - 12, door: true });
  };
  F.go = (room: any, x: any, y: any, label: any, tip: any, on: string) =>
    new Promise((ok: any) => {
      U.clk(tip);
      WD.lock = false;
      WD.tick = () => {
        const h = WD.hero;
        if (WD.lock) return WD.btn(null);
        const near = h.room === room && H(h.x - x, h.y - y) < 100;
        F.aim(room, x, y, on, near);
        if (near)
          WD.btn(label, () => {
            WD.lock = true;
            WD.btn(null);
            WD.tick = WD.aim = null;
            se('ok', 0.6);
            ok();
          });
        else F.closed(F.why());
      };
    });

  /** いまは使えない所に立った時の、暗いボタンと理由。黙って何も起きない所を作らない */
  F.why = (S?: any): { id: string; t: string; why: string } | null => {
    const h = WD.hero,
      me = U.g.people[0],
      boss = me.role === 'pres',
      at = (r: string, x: number, y: number, d = 86) => h.room === r && H(h.x - x, h.y - y) < d,
      o = (id: string, t: string, why: string) => ({ id, t: tt(t), why: tt(why) });
    if (!S && at('hub', 1002, 300, 80)) return o('shop', 'comp.court.179', 'comp.why.shop');
    if (!S && at('pres', 1090, 346)) return o('safe', 'comp.court.safe', 'comp.why.safe');
    if (at('rest', 1110, 350)) return o('vend', 'comp.why.vend.b', 'comp.why.vend');
    if (boss ? at('pres', 640, 350, 84) || at('pres', 640, 396, 60) : at('pres', 640, 410, 90))
      return boss ? o('throne', 'comp.court.173', S ? 'comp.why.court' : 'comp.why.throne') : o('queue', 'comp.court.174', S ? 'comp.why.told' : 'comp.why.queue');
    const bx = Object.keys(F.BX).find((d) => (d !== 'safe' || boss) && at(...(F.BX[d] as [string, number, number])));
    if (bx) return !S ? o('box', 'comp.box.pay', 'comp.why.box') : bx === 'hub' ? o('hub', 'comp.box.put', 'comp.why.hub') : S.col[bx] ? o('cap', 'comp.court.177', 'comp.why.col') : RL.sealed(U.g) && !boss ? o('cap', 'comp.court.177', 'comp.why.seal') : o('cap', 'comp.court.177', 'comp.why.cap');
    // 人の横は通るだけの事が多いので、立ち止まった時だけ
    if (!(h.mv > 0) && WD.A.some((a: any) => a.i && a.room === h.room && !a.hide && H(a.x - h.x, a.y - h.y) < 90)) return o('talk', 'comp.court.186', S ? 'comp.why.done' : 'comp.why.talk');
    return null;
  };
  let told = '';
  F.closed = (w: ReturnType<typeof F.why>) => {
    if (!w) {
      told = '';
      return WD.btn(null);
    }
    // 近づいた時に1回、押すたびにもう1回
    if (told !== w.id && w.id !== 'talk') U.toast(w.why, 2200);
    told = w.id;
    WD.btn(
      w.t,
      () => {
        se('ng', 0.5);
        U.toast(w.why, 2200);
      },
      true,
    );
  };

  // ---- 売店：仕事の道具 ----
  /** 売店の品の絵 */
  const GOODS: any = { shoes: 'e_shoe', cart: 'e_cart', lens: 'e_loupe', box: 'e_parts', list: 'e_book', mega: 'e_mega', card: 'e_card', tv: 'e_tv' };
  F.shop = async () => {
    const p = U.g.people[0];
    WD.lock = true;
    WD.btn(null);
    WD.btn2(null);
    se('bell', 0.5);
    const L = RL.shopOf(p);
    const v = await U.modal(
      `<button class="x" aria-label="${tt('comp.close')}"></button><h2>${tt('comp.free.61')}<small style="font-size:15px;color:#fff">${tt('comp.free.62', { gold: p.gold })}</small></h2><div class="shp8">${L.map(
        (x: any) => {
          const own = RL.has(p, x[0]);
          return `<button data-v="${x[0]}" ${own || p.gold < x[1] ? 'disabled' : ''}><img src="${art(GOODS[x[0]])}" alt=""><b>${tt(`comp.shop.${x[0]}`)}</b><span>${tt(`comp.shop.${x[0]}.d`)}</span><i>${own ? tt('comp.free.60') : x[1] + ' G'}</i></button>`;
        },
      ).join('')}</div><p style="font-size:14px;text-align:center;color:var(--dim)">${tt('comp.free.63')}</p>`,
    );
    const it = L.find((x: any) => x[0] === v);
    if (it) {
      RL.buy(p, it);
      se('coin2');
      U.top();
      U.toast(tt('comp.free.65', { v: tt(`comp.shop.${it[0]}`) }));
    }
    WD.lock = false;
  };

  F.shoe = (pr: any) =>
    new Promise((ok: any) => {
      const e = $('#big');
      let v = 0,
        t = 0,
        on = false,
        q: any = null,
        dead = false,
        sp = 0;
      e.innerHTML = `<div class="shoe8"><img class="bs" src="${U.pic(pr, 'smirk')}" alt=""><h2>${tt('comp.free.111')}<small>${tt('comp.free.112')}</small></h2><img class="big8" src="${art('p_shoe')}" alt=""><img class="rag8" src="${art('p_rag')}" alt=""><div class="sbr8"><u></u></div></div>`;
      e.hidden = false;
      const cl = e.querySelector('.rag8');
      const draw = () => {
          e.querySelector('.sbr8 u').style.width = v * 100 + '%';
          e.querySelector('.big8').style.filter = `brightness(${0.42 + v * 0.75}) saturate(${0.3 + v * 0.8})`;
        },
        rub = (d: any) => {
          if (dead) return;
          v = Math.min(1, v + d / 5200);
          sp += d;
          if (sp > 170) {
            sp = 0;
            se('paper', 0.3);
          }
          draw();
          if (v >= 1) fin();
        };
      const mv = (x: any) => {
          const p = U.pt(x);
          cl.style.left = p.x + 'px';
          cl.style.top = p.y + 'px';
          if (q && on) rub(Math.min(60, Math.hypot(p.x - q.x, p.y - q.y)));
          q = p;
        },
        dn = (x: any) => {
          on = true;
          q = null;
          mv(x);
        },
        up = () => {
          on = false;
          q = null;
        };
      e.addEventListener('pointerdown', dn);
      listen('pointermove', mv);
      listen('pointerup', up);
      F.rub = rub;
      const off = U.loop((d: any) => {
        t += d;
        if (t > 7) {
          fin();
          return false;
        }
        if (dead) return false;
      });
      const fin = () => {
        if (dead) return;
        dead = true;
        off();
        F.rub = null;
        e.removeEventListener('pointerdown', dn);
        unlisten('pointermove', mv);
        unlisten('pointerup', up);
        se(v > 0.9 ? 'win' : 'ok');
        later(() => {
          e.hidden = true;
          ok(v);
        }, 700);
      };
    });

  // ---- 朝のお辞儀：社長が席に座るまで、頭を下げ続ける ----
  F.bow = (g: any, first: any) =>
    new Promise((done: any) => {
      const me = g.people[0],
        pr = RL.pres(g),
        boss = me === pr,
        P0 = ac(pr),
        h = WD.hero,
        L = WD.A.filter((a: any) => a !== P0);
      WD.clear();
      WD.start('hub', 640, 560);
      WD.lock = false;
      WD.shut = 1;
      const row = [
        [296, 330],
        [296, 410],
        [296, 490],
        [296, 570],
        [984, 330],
        [984, 410],
        [984, 490],
        [984, 570],
      ];
      let n = 0;
      (boss ? L : [h, ...L.filter((a: any) => a !== h)]).forEach((a: any, i: any) => {
        const q = row[(i * 4 + ((i / 2) | 0)) % 8];
        a.room = 'hub';
        a.x = q[0];
        a.y = q[1];
        a.dir = q[0] < 640 ? 3 : 2;
        a.bow = 0;
        a.path = null;
        a.up = null;
        n++;
      });
      WD.dyn = [];
      P0.room = 'hub';
      P0.x = 640;
      P0.y = 236;
      P0.dir = 0;
      P0.sit = P0.nap = P0.bow = 0;
      P0.dk = null;
      P0.sp = 78 + R() * 60;
      WD.hero.stun = 0;
      let t = -1.1,
        sat: any = null,
        down: any = null,
        up: any = null;
      const quit: any = {};
      L.forEach((a: any) => {
        if (a.i) quit[a.p.i] = a.p.i === g.traitor && R() < 0.72 ? -0.9 - R() * 0.8 : R() < 0.1 ? -0.5 : R() * 0.8;
      });
      U.clk(boss ? tt('comp.free.113') : tt('comp.free.114'));
      if (first) U.toast(boss ? tt('comp.free.115') : tt('comp.free.116'), 3600);
      const route = [
        [640, 250],
        [424, 306],
        [424, 548],
        [640, 560],
      ];
      let ri2 = 0;
      se('bell', 0.5);
      let end = 0;
      WD.tick = (dt: any) => {
        if (!dt) return;
        t += dt;
        if (t > 0 && ri2 < route.length) {
          if (WD.walk(P0, route[ri2][0], route[ri2][1], dt, 6)) ri2++;
          if (t > 10) ri2 = route.length;
          if (ri2 >= route.length) {
            sat = t;
            P0.dir = 1;
            AU.chime();
            if (!boss) WD.bub(P0, tt('comp.free.117'), 1.4);
          }
        }
        const e: any = sat == null ? null : t - sat,
          est: any = sat == null ? (ri2 < 3 ? -9 : -(H(P0.x - 640, P0.y - 560) / P0.sp)) : e;
        L.forEach((a: any) => {
          if (!a.i) return;
          const down1 = t > -0.6 + a.p.i * 0.04 && est < quit[a.p.i];
          a.bow += ((down1 ? 0.75 + 0.04 * Math.sin(WD.t * 9 + a.p.i) : 0) - a.bow) * Math.min(1, dt * 14);
          if (t > 0 && est >= quit[a.p.i] && !a.up) {
            a.up = 1;
            if (est < -0.3 && boss) a.early = 1;
          }
        });
        if (!boss) {
          WD.btn(tt('comp.free.118'), () => {});
          h.stun = 0.2;
          if (WD.held) {
            if (down == null) down = t;
            up = null;
            h.bow += (0.8 - h.bow) * Math.min(1, dt * 16);
          } else {
            h.bow += (0 - h.bow) * Math.min(1, dt * 16);
            if (down != null && up == null) up = e;
          }
          if (sat != null && (up != null || e > 2.2)) {
            end += dt;
            if (end > 0.7) fin();
          } else if (sat != null && down == null && e > 1) fin();
        } else if (e > 1.6) fin();
      };
      const fin = () => {
        WD.tick = null;
        WD.btn(null);
        WD.shut = 0;
        let v = 0,
          m = '';
        if (!boss) {
          const last = Math.max(...(Object.values(quit) as number[]));
          if (down == null) {
            v = -2.5;
            m = tt('comp.free.119');
          } else if (up == null || up > 1.5) {
            v = 0.5;
            m = tt('comp.free.120');
          } else if (up < 0) {
            v = -1.5;
            m = tt('comp.free.121');
          } else if (up >= last) {
            v = 3;
            m = tt('comp.free.122');
          } else {
            v = 1;
            m = tt('comp.free.123');
          }
          WD.pop(h.x, h.y - 150, v > 2 ? '♥♥' : v > 0 ? '♥' : '……', v > 0 ? '#ff9ab0' : '#cfd6f3', 40);
          se(v > 2 ? 'ok' : v > 0 ? 'tick' : 'ng');
          U.toast(m, 1700);
        }
        later(() => {
          WD.A.forEach((a: any) => {
            a.bow = 0;
            a.up = null;
          });
          h.stun = 0;
          WD.lock = true;
          done(v);
        }, 1000);
      };
    });
}
