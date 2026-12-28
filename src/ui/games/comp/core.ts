import { monthWord, t as tt } from '../../../i18n/i18n';
import { assetUrl } from '../../../assets/registry';
import { setText } from '../../dom';
import { swapFace } from '../../loading';
import { splitSentences } from '../../../core/sentences';
import * as RL from '../../../matches/comp_rule';
import { readMs } from './facts';
import { $, LIVE, alive, AU, FX, TB, U, WD, art, face, hold, later, line, portrait, raf, rate, short } from './ctx';
import { heard, speak } from './voice';

/** 共通の部品：画面の合わせ方・時計・台詞・選択 */
export function initCore(): void {
  Object.assign(U, { g: null, notes: [], hero: '' });
  U.sleep = (ms: number) => new Promise<void>((r) => later(r, ms));
  U.se = (n: string, v = 0.7) => AU.se(n, v);
  U.esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  // 押した所を、画面の中の座標（844×390）へ直す
  U.pt = (e: any) => { const b = $('#st').getBoundingClientRect(), k = b.width / 844; return { x: (e.clientX - b.left) / k, y: (e.clientY - b.top) / k }; };
  // 会話や台の中の時間。速さと、画面が隠れている間の停止をまとめて扱う
  U.loop = (fn: any) => {
    let last = performance.now(),
      stop = false;
    (function f(now: any) {
      if (stop || !alive()) return;
      const d = document.hidden || U.paused || LIVE.stopped() ? 0 : (Math.min(200, now - last) / 1000) * rate();
      last = now;
      if (fn(d) === false) return;
      raf(f);
    })(last);
    return () => {
      stop = true;
    };
  };

  // ---- 1か月60秒の時計 ----
  const T: any = (U.T = { left: 60, run: false, over: false, ls: new Set() });
  T.start = () => {
    T.left = 60;
    T.over = false;
    T.run = true;
    draw();
  };
  T.stop = () => {
    T.run = false;
  };
  T.on = (f: any) => {
    if (T.over) {
      queueMicrotask(f);
      return () => {};
    }
    T.ls.add(f);
    return () => T.ls.delete(f);
  };
  const draw = () => {
    const c = $('#clk');
    c.firstElementChild.style.width = (T.left / 60) * 100 + '%';
    c.lastElementChild.textContent = T.run || T.left < 60 ? tt('comp.core.1', { v: Math.ceil(T.left) }) : '';
    c.classList.toggle('low', T.left < 10);
  };
  U.clk = (t: any) => {
    const c = $('#clk');
    c.classList.remove('low');
    c.firstElementChild.style.width = 0;
    setText(c.lastElementChild, t);
  };
  U.hush = () => {
    U.tk = null;
    $('#toast').classList.remove('on');
  };
  let sec = 60;
  U.loop((d: any) => {
    if (!T.run || T.over) return;
    T.left = Math.max(0, T.left - d);
    const s = Math.ceil(T.left);
    if (s !== sec) {
      sec = s;
      if (s < 6 && s) U.se('tick', 0.5);
    }
    draw();
    if (!T.left) {
      T.over = true;
      const a = [...T.ls];
      T.ls.clear();
      U.se('bell', 0.5);
      a.forEach((f: any) => f());
    }
  });

  // data-v を持つボタンを待つ。月の時間が切れたら over を返す
  U.choose = (el: any, over: any) =>
    new Promise((r: any) => {
      let dead = false;
      const end = (v: any) => {
          if (dead) return;
          dead = true;
          el.removeEventListener('click', on);
          off();
          r(v);
        },
        on = (e: any) => {
          const b = e.target.closest('[data-v]');
          if (!b || b.disabled) return;
          // 薄暗い札：選べない理由を出すだけ
          if (b.dataset.why) {
            U.se('ng', 0.5);
            return void U.toast(b.dataset.why, 2600);
          }
          U.se('sel');
          heard('hero');
          end(b.dataset.v);
        };
      el.addEventListener('click', on);
      const off = T.run ? T.on(() => end(over)) : () => {};
    });
  U.cmd = async (html: any, over = '', wide: any) => {
    const e = $('#cmd');
    e.className = 'crd8' + (wide ? ' wide' : '');
    e.innerHTML = html;
    e.hidden = false;
    e.scrollTop = 0;
    const v = await U.choose(e, over);
    e.hidden = true;
    return v;
  };
  U.btn = (v: any, t: any, s = '', g = 0, dis = 0) => `<button class="c${g ? ' g' : ''}" data-v="${v}" ${dis ? 'disabled' : ''}>${t}${s ? `<small>${s}</small>` : ''}</button>`;
  U.bg = (n: any) => {
    $('#bg').style.backgroundImage = `url(${art(n)})`;
  };
  U.toast = async (t: any, ms = 1700) => {
    const e = $('#toast');
    e.textContent = t;
    e.classList.add('on');
    const k = (U.tk = {});
    await U.sleep(readMs(String(t), ms));
    if (U.tk === k) e.classList.remove('on');
  };
  /** 選ぶ札や知らせの帯に付ける絵。名前は ui/icons の sl_…、crown は社長の冠 */
  U.icon = (n: string) => (n === 'crown' ? art('e_ceo') : n === 'back9' ? (assetUrl('ui/pk/back') ?? '') : (assetUrl(`ui/icons/sl_${n}`) ?? assetUrl(`ui/icons/${n}`) ?? art(n)));
  U.ic = (n: string) => (n.startsWith('<') ? n : `<img src="${U.icon(n)}" alt="">`);
  U.big = async (html: any, ms = 1500, o: { ic?: string; bad?: number } = {}) => {
    const e = $('#big');
    // 文字だけの知らせは、部屋の絵の上の金の帯に載せる
    const plain = !/^\s*<div/.test(html);
    e.style.setProperty('--bn', `url("${art(WD.show && WD.room !== 'recep' ? `m_${WD.room}` : 'r_meet')}")`);
    e.innerHTML = plain ? `<div class="bn9 ${o.bad ? 'bad9' : ''}" ${o.ic ? `style="--ic:url('${U.icon(o.ic)}')"` : ''}><u></u>${html}</div>` : `<div>${html}</div>`;
    e.hidden = false;
    await new Promise((r: any) => {
      const t = later(end, readMs(String(html), ms));
      function end() {
        t();
        e.removeEventListener('click', end);
        r();
      }
      e.addEventListener('click', end);
    });
    e.hidden = true;
  };
  U.modal = async (html: any, _wait: any = true) => {
    const e = $('#modal');
    e.innerHTML = `<div id="cp_sh" class="crd8">${html}</div>`;
    e.hidden = false;
    const was = U.paused;
    U.paused = true;
    const v = await new Promise((r: any) => {
      e.onclick = (x: any) => {
        const b = x.target.closest('[data-v],.x');
        if (b) {
          U.se('sel');
          heard('hero');
          e.onclick = null;
          r(b.dataset.v);
        }
      };
    });
    e.hidden = true;
    U.paused = was;
    return v;
  };

  U.modal2 = async (t: any, y: any, n: any) =>
    (await U.modal(`<p style="font-size:20px;text-align:center;margin:14px 0 20px">${t}</p><div class="acts">${U.btn('', n)}${U.btn('y', y, '', 1)}</div>`)) === 'y';
  // ---- 人 ----
  U.pic = (p: any, ex = 'normal') => portrait(p.who, ex);
  U.face = (p: any) => `<img src="${face(p.who)}" alt="">`;
  U.dface = (g: any, p: any) => (g.dogI === p.i && p.role && p.role !== 'pres' ? `<span class="dg8">${U.face(p)}${FX.EARS}</span>` : U.face(p));
  U.line = (p: any, k: any, o: any = {}) => line(p, k, o.x, o.n);
  U.shut = () => {
    nextFn && nextFn();
    $('#cmd').hidden = true;
  };
  // 台詞。1つの箱に1文、押して次へ。押さなくても10秒で進む
  let nextFn: any = null;
  $('#dlg').addEventListener('click', () => nextFn && nextFn());
  U.say = async (p: any, text: any, ex = 'normal') => {
    for (const s of U.cut1(text)) await say1(p, s, ex);
  };
  /** 台詞は、1つの箱に1文 */
  U.cut1 = (t: string) => (t.includes('<') ? [t] : splitSentences(t));
  const say1 = async (p: any, text: any, ex: any) => {
    if (U.meeting && (!p || TB.has(p))) return TB.say(p, text, ex);
    const d = $('#dlg');
    d.className = p ? '' : 'sys';
    if (p) {
      swapFace($('#face'), U.pic(p, ex), p.who);
      $('#nm').textContent = p.name;
    }
    $('#tx').textContent = text;
    speak(p, text, ex);
    d.hidden = false;
    await new Promise((r: any) => {
      const end = () => {
          nextFn = null;
          t();
          r();
        },
        t = hold(end);
      nextFn = () => {
        U.se('tick', 0.3);
        end();
      };
    });
    d.hidden = true;
  };
  U.LB = { fr: tt('comp.core.2'), tr: tt('comp.core.3') }; // ゲージの名前。ここを変えると全部の画面で変わる
  U.co = (c: any) => (c ? tt('comp.core.4') : tt('comp.core.5'));
  // 増えたら青の＋、減ったら赤の−（帳簿の△はマイナスの意味なので、増えた印には使わない。2026-12-25）
  U.dl = (n: any, z = '±0') =>
    n > 0 ? `<em class="up">${tt('comp.core.6', { n })}</em>` : n < 0 ? `<em class="dn2">${tt('comp.core.7', { v: -n })}</em>` : `<em style="font-style:normal;color:var(--dim)">${z}</em>`;
  /** 会社の中を歩いている時は主人公の所、ほかの画面では真ん中 */
  const spot = () => {
    const h = WD.hero;
    if (WD.show && h && h.room === WD.room && $('#big').hidden && $('#cast').hidden) {
      const p = WD.at(h.x, h.y - 80);
      return { x: Math.max(40, Math.min(804, p.x)), y: Math.max(80, Math.min(330, p.y)) };
    }
    return { x: 422, y: 200 };
  };
  /** お金が動いた時：増えたら元の場所から上の帯へ、減ったら帯から外へ、金貨が飛ぶ。大きい「＋11」「−11」も出す */
  U.fly = (id: string, d: number, from?: { x: number; y: number }, wait = 0) => {
    const st = $('#st'),
      b = st.getBoundingClientRect(),
      k = b.width / 844,
      t = $(id).querySelector('b').getBoundingClientRect(),
      to = { x: (t.left + t.width / 2 - b.left) / k, y: (t.top + t.height / 2 - b.top) / k },
      a = from ?? spot(),
      up = d > 0,
      n = Math.max(4, Math.min(12, Math.round(Math.abs(d) / 4) + 3)),
      put = (e: HTMLElement, x: number, y: number, frames: Keyframe[], ms: number, delay: number) => {
        if (id === '#mc') e.classList.add('co9');
        e.style.left = `${x}px`;
        e.style.top = `${y}px`;
        st.append(e);
        e.animate(frames, { duration: ms / rate(), delay: (delay + wait) / rate(), fill: 'both', easing: 'ease-in-out' });
        later(() => e.remove(), ms + delay + wait + 60);
      };
    const T0 = $('#top');
    T0.classList.add('fly8');
    later(() => T0.classList.remove('fly8'), 1900 + wait);
    for (let i = 0; i < n; i++) {
      const e = document.createElement('i'),
        sx = (Math.random() - 0.5) * 110,
        sy = -20 - Math.random() * 60,
        p = up ? a : to,
        dx = to.x - a.x,
        dy = to.y - a.y;
      e.className = 'cn9';
      put(
        e,
        p.x,
        p.y,
        up
          ? [
              { transform: 'translate(0,0) scale(.4)', opacity: 0 },
              { transform: `translate(${sx}px,${sy}px) scale(1)`, opacity: 1, offset: 0.35 },
              { transform: `translate(${dx}px,${dy}px) scale(.6)`, opacity: 1 },
            ]
          : [
              { transform: 'translate(0,0) scale(.6)', opacity: 0 },
              { transform: `translate(${sx * 0.4}px,24px) scale(1)`, opacity: 1, offset: 0.25 },
              { transform: `translate(${sx * 1.6}px,${150 - sy}px) scale(.8)`, opacity: 0 },
            ],
        up ? 760 : 900,
        i * 35,
      );
    }
    const s = document.createElement('b');
    s.className = `pm9 ${up ? 'up9g' : 'dn9g'}`;
    s.innerHTML = `<small>${tt(id === '#mc' ? 'comp.top.cash' : 'comp.top.gold')}</small>${up ? tt('comp.core.10', { n: d }) : tt('comp.core.11', { n: -d })}`;
    // 減った時も、部屋の中では主人公の所に出す（部屋の名札に重ねない）
    const here = WD.show && $('#big').hidden && $('#cast').hidden,
      q = up ? a : here ? spot() : { x: to.x - 40, y: to.y + 66 };
    // 2つ続けて動く時は、後の札を上に重ねず、1段上に出す
    put(s, q.x, q.y - (up || here ? 34 : 0) - (wait ? 50 : 0), [
      { transform: 'translate(-50%,0) scale(.5)', opacity: 0 },
      { transform: 'translate(-50%,-14px) scale(1.15)', opacity: 1, offset: 0.18 },
      { transform: 'translate(-50%,-16px) scale(1)', opacity: 1, offset: 0.75 },
      { transform: 'translate(-50%,-34px) scale(1)', opacity: 0 },
    ], 1500, 0);
    later(() => U.se(up ? 'coin' : 'chip', 0.5), (up ? 620 : 60) + wait);
  };
  // 上のバー：会社の資産と手持ちはいつも出す。変わった時は、金貨が飛び、数が流れて「＋11」が下に出る
  const cur: any = {};
  let quiet = false;
  /** 金貨の飛び出す所。次の U.top の1回だけ使う */
  let src: { x: number; y: number } | undefined;
  U.from = (x: number, y: number) => {
    src = { x, y };
  };
  const roll = (id: any, v: any) => {
    const e = $(id),
      b = e.querySelector('b'),
      a = cur[id];
    if (a == null || $('#top').hidden) {
      cur[id] = v;
      b.textContent = v;
      return;
    }
    if (a === v) return;
    cur[id] = v;
    const lag = quiet ? 700 : 0;
    // 大きな場面の上には、会社の資産の金貨は飛ばさない（帯の数字だけ動かす）
    if (id === '#mg' || $('#big').hidden) {
      U.fly(id, v - a, src, lag);
      quiet = true;
    }
    const t0 = performance.now() + ((v > a ? 620 : 120) + lag) / rate(),
      f = (now: any) => {
        if (cur[id] !== v) return;
        const u = Math.max(0, Math.min(1, ((now - t0) / 700) * rate()));
        b.textContent = Math.round(a + (v - a) * u);
        if (u < 1) raf(f);
      };
    raf(f);
    e.querySelectorAll('em').forEach((x: any) => x.remove());
    const m = document.createElement('em');
    m.className = v > a ? 'up' : 'dn2';
    m.textContent = v > a ? tt('comp.core.10', { n: v - a }) : tt('comp.core.11', { n: a - v });
    m.style.animationDelay = `${((v > a ? 560 : 60) + lag) / rate()}ms`;
    e.append(m);
    later(() => m.remove(), 2700 + lag);
  };
  // ---- 社長の信頼のゲージ：この月に集めた分も、その場で伸び縮みする ----
  /** まだ月の計算に入っていない分（flow.ts が入れる） */
  U.pend = () => 0;
  let seen: number | null = null;
  U.trust = () => {
    const g = U.g,
      p = g?.people[0],
      e = $('#rnk'),
      on = !!p?.role;
    e.hidden = !on;
    if (!on) {
      seen = null;
      return;
    }
    const boss = p.role === 'pres';
    e.classList.toggle('bs9', boss);
    if (boss) {
      // 自分が社長の時：社員ひとりずつの本心は出さない。本心を隠すのがうまい人は、不満でも平気な顔に見える
      const L = RL.staff(g),
        v = L.reduce((s: number, x: any) => s + (x.sch > 0.55 ? Math.max(62, x.t) : x.t), 0) / Math.max(1, L.length),
        i = v >= 60 ? 0 : v >= 48 ? 1 : v >= 36 ? 2 : 3;
      e.dataset.z = String(i);
      e.innerHTML = `<span>${tt('comp.core.12')}</span><b>${[tt('comp.core.13'), tt('comp.core.14'), tt('comp.core.15'), tt('comp.core.16')][i]}</b>`;
      seen = null;
      return;
    }
    const v = Math.round(Math.max(3, Math.min(97, p.t + U.pend()))),
      rk = RL.line(g).indexOf(p) + 1,
      d = seen === null ? 0 : v - seen;
    if (!e.querySelector('i')) e.innerHTML = `<span></span><i><u></u><s></s></i><b></b>`;
    delete e.dataset.z;
    e.querySelector('span').textContent = tt('comp.core.9', { rk });
    e.querySelector('u').style.width = `${v}%`;
    e.querySelector('s').textContent = U.LB.tr;
    e.querySelector('b').textContent = v;
    e.classList.toggle('one', rk === 1);
    e.classList.toggle('lo9', v < 35);
    seen = v;
    if (!d || $('#top').hidden) return;
    e.querySelectorAll('em').forEach((x: any) => x.remove());
    const m = document.createElement('em');
    m.className = d > 0 ? 'up' : 'dn2';
    m.textContent = d > 0 ? tt('comp.core.10', { n: d }) : tt('comp.core.11', { n: -d });
    e.append(m);
    const c = d > 0 ? 'hi9' : 'dw9';
    e.classList.remove('hi9', 'dw9');
    void e.offsetWidth;
    e.classList.add(c);
    later(() => {
      m.remove();
      e.classList.remove(c);
    }, 2000);
  };
  // ---- 隠し金：会社から抜いたお金。次の月の定例会を越えるまでは、手持ちではない ----
  U.bag = () => {
    const g = U.g,
      p = g?.people[0],
      e = $('#mb'),
      n = Math.round(p?.role ? p.bag : 0);
    e.hidden = !n;
    if (!n) return;
    // 先月までに盗んだ分は、今月の定例会を越えれば自分の物になる
    const left = !RL.lootOf(g).some((l) => l.who === 0 && l.k < g.k && l.left > 0);
    e.innerHTML = `<span>${tt('comp.core.17')}</span><b>${n}</b><small>${tt(left ? 'comp.core.18' : 'comp.core.19')}</small>`;
  };
  U.top = () => {
    const g = U.g,
      p = g.people[0];
    $('#mon').textContent = tt('comp.flow.105', { v: monthWord(RL.MON[g.k]!) });
    $('#rol').textContent = short(p);
    U.trust();
    U.bag();
    quiet = false;
    roll('#mg', p.gold);
    roll('#mc', g.co.cash);
    src = undefined;
    $('#top').hidden = false;
  };
  U.top0 = () => {
    delete cur['#mc'];
    delete cur['#mg'];
    seen = null;
  };
}
