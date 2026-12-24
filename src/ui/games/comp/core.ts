import { t as tt } from '../../../i18n/i18n';
import { splitSentences } from '../../../core/sentences';
import * as RL from '../../../matches/comp_rule';
import { $, LIVE, alive, AU, FX, TB, U, art, face, later, line, portrait, raf, rate, short } from './ctx';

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
    c.lastElementChild.textContent = t;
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
          U.se('sel');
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
    await U.sleep(ms);
    if (U.tk === k) e.classList.remove('on');
  };
  U.big = async (html: any, ms = 1500) => {
    const e = $('#big');
    e.innerHTML = `<div>${html}</div>`;
    e.hidden = false;
    await new Promise((r: any) => {
      const t = later(end, ms);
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
      $('#face').src = U.pic(p, ex);
      $('#nm').textContent = p.name;
    }
    $('#tx').textContent = text;
    d.hidden = false;
    await new Promise((r: any) => {
      const end = () => {
          nextFn = null;
          t();
          r();
        },
        t = later(end, 10000);
      nextFn = () => {
        U.se('tick', 0.3);
        end();
      };
    });
    d.hidden = true;
  };
  U.LB = { fr: tt('comp.core.2'), tr: tt('comp.core.3') }; // ゲージの名前。ここを変えると全部の画面で変わる
  U.co = (c: any) => (c ? tt('comp.core.4') : tt('comp.core.5'));
  // 増えたら青の△、減ったら赤の▼
  U.dl = (n: any, z = '±0') =>
    n > 0 ? `<em class="up">${tt('comp.core.6', { n })}</em>` : n < 0 ? `<em class="dn2">${tt('comp.core.7', { v: -n })}</em>` : `<em style="font-style:normal;color:var(--dim)">${z}</em>`;
  // 上のバー：会社の資産と手持ちはいつも出す。変わった時は、数が流れて差が下に出る
  const cur: any = {};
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
    const t0 = performance.now(),
      f = (now: any) => {
        if (cur[id] !== v) return;
        const u = Math.min(1, ((now - t0) / 700) * rate());
        b.textContent = Math.round(a + (v - a) * u);
        if (u < 1) raf(f);
      };
    raf(f);
    e.querySelectorAll('em').forEach((x: any) => x.remove());
    e.insertAdjacentHTML('beforeend', U.dl(v - a));
    later(() => {
      const x = e.querySelector('em');
      x && x.remove();
    }, 1700);
  };
  U.top = () => {
    const g = U.g,
      p = g.people[0];
    $('#mon').textContent = RL.MON[g.k] + tt('comp.core.8');
    $('#rol').textContent = short(p);
    const rk = p.role && p.role !== 'pres' ? RL.line(g).indexOf(p) + 1 : 0;
    $('#rnk').textContent = rk ? tt('comp.core.9', { rk }) : '';
    $('#rnk').hidden = !rk;
    $('#rnk').classList.toggle('one', rk === 1);
    roll('#mc', g.co.cash);
    roll('#mg', p.gold);
    $('#top').hidden = false;
  };
  U.top0 = () => {
    delete cur['#mc'];
    delete cur['#mg'];
  };
}
