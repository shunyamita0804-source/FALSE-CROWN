import { t as tt } from '../../../i18n/i18n';
import { readMs } from './facts';
import { $, $$, FX, TB, U, WD, hold, label, later, short } from './ctx';
import { heard, speak } from './voice';
import { headVars } from '../../headfit';

/** 帯の種類。gold＝良い、navy＝悪い、blue＝どちらでもない、red＝解任・クビ、name＝名指し、vs＝対決（相手の顔も出す） */
type CutKind = 'gold' | 'navy' | 'blue' | 'red' | 'name' | 'vs';
/** 字の幅（全角を1と数える） */
const wide = (s: string): number => [...s].reduce((n, c) => n + (/[ -~]/.test(c) ? 0.6 : 1), 0);

/** 会議の卓：出席者が並んで座り、1人ずつ話す。定例会と役員会議の両方で使う */
export function initTable(): void {
  const { se, choose } = U,
    nm = (p: any) => (p.i ? p.name : tt('comp.table.1'));
  let L: any = [],
    pit = 100;
  const pic = (p: any) => $(`#cast .p[data-i="${p.i}"]`),
    card = (p: any) => $(`#cast .t[data-i="${p.i}"]`),
    X = (p: any) => 10 + (824 - pit * L.length) / 2 + pit * L.indexOf(p);
  TB.has = (p: any) => L.includes(p);
  TB.list = () => L;
  TB.open = (people: any, o: any = {}) => {
    L = people.slice();
    pit = Math.min(166, 824 / L.length);
    const w = Math.max(pit, 126),
      e = $('#cast');
    e.className = 'mt t9' + (L.length > 6 ? ' many' : '');
    WD.show = false;
    U.bg(o.bg || 'r_meet');
    $('#bg').hidden = false;
    $('#cmd').hidden = $('#dlg').hidden = true;
    e.innerHTML =
      '<div class="stps"></div>' +
      L.map((p: any) => `<div class="p" data-i="${p.i}" style="left:${X(p) + pit / 2 - w / 2}px;width:${w}px"><img src="${U.pic(p)}" alt="" style="${headVars(p.who)}"></div>`).join('') +
      '<div class="tbl8"></div>' +
      L.map(
        (p: any) =>
          `<div class="t${p.i ? '' : ' me'}" data-i="${p.i}" style="left:${X(p) + 2}px;width:${pit - 4}px"><em>${short(p)}</em>${nm(p)}<span class="gd"></span><span class="nt"></span></div>`,
      ).join('') +
      '<div id="cp_mp"></div><div id="cp_cut"></div>';
    e.hidden = false;
    U.meeting = true;
    heard(null);
    TB.ears();
    TB.steps = o.steps || [];
  };
  TB.close = () => {
    U.meeting = false;
    $('#cast').hidden = true;
    $('#cast').innerHTML = '';
    L = [];
  };
  TB.ears = () => {
    const g = U.g;
    $$('#cast .p .ears').forEach((x: any) => x.remove());
    L.forEach((p: any) => {
      if (g.dogI === p.i && p.role && p.role !== 'pres') pic(p).insertAdjacentHTML('beforeend', FX.EARS);
    });
  };
  TB.step = (n: any) => {
    const i = TB.steps.indexOf(n);
    $('#cast .stps').innerHTML = TB.steps.map((s: any, k: any) => `<span class="${k === i ? 'on' : k < i ? 'ok' : ''}">${s}</span>`).join('');
    se('flip', 0.5);
  };
  TB.lit = (p: any, ex: any) => {
    L.forEach((q: any) => {
      const e = pic(q);
      e.classList.toggle('on', !p || q === p);
      card(q).classList.toggle('spk', q === p);
    });
    if (p && ex) TB.mood(p, ex);
  };
  TB.mood = (p: any, ex: any) => {
    if (TB.has(p)) pic(p).querySelector('img').src = U.pic(p, ex);
  };
  TB.calm = () => L.forEach((p: any) => TB.mood(p, 'normal'));
  TB.shake = (p: any) => {
    if (!TB.has(p)) return;
    const e = pic(p);
    e.classList.remove('sh');
    void e.offsetWidth;
    e.classList.add('sh');
  };
  TB.badge = (p: any, h: any, snd: any) => {
    if (!TB.has(p)) return;
    card(p).querySelector('.gd').innerHTML = h ? `<b class="${/^[ABC]$/.test(h) ? 'g' + h : h[1] || ''}">${Array.isArray(h) ? h[0] : h}</b>` : '';
    if (snd) se('vote', 0.7);
  };
  TB.clear = () =>
    L.forEach((p: any) => {
      TB.badge(p, '');
      TB.note(p, '');
    });
  TB.note = (p: any, h: any) => {
    if (TB.has(p)) card(p).querySelector('.nt').innerHTML = h || '';
  };
  TB.mp = (h: any) => {
    $('#mp').innerHTML = h;
    return $('#mp');
  };
  const tap = (ms = 0) =>
    new Promise((r: any) => {
      const e = $('#cast'),
        t = ms ? later(end, ms) : hold(end);
      function end() {
        t();
        e.removeEventListener('click', end);
        r();
      }
      e.addEventListener('click', end);
    });
  TB.say = async (p: any, t: any, ex: any) => {
    TB.lit(p, ex);
    for (const x of U.cut1(String(t))) await say1(p, x, ex);
  };
  const say1 = async (p: any, t: string, ex?: string) => {
    speak(p, t, ex);
    TB.mp(`<p class="say">${p ? `<b>${tt('comp.table.3', { v: p.role ? label(p) : tt('comp.table.2'), name: nm(p) })}</b>` : ''}${t}</p><i class="nx">${tt('comp.table.4')}</i>`);
    se('tick', 0.3);
    await tap();
  };
  TB.wait = (t: any) => {
    TB.lit(null);
    TB.mp(`<p class="say big3">${t}</p>`);
  };
  /** 顔のアップの帯（緞帳）。t の頭の <small>…</small> は、上に小さく出す。字の大きさは、帯に入る幅から決める */
  TB.cutHtml = (p: any, t: string, ex: any, kind: CutKind, foe: any = null) => {
    const [, sm = '', big] = /^(?:<small>(.*?)<\/small>)?(.*)$/s.exec(t)!,
      room = kind === 'vs' ? 340 : 480,
      most = kind === 'vs' ? 46 : kind === 'name' ? 58 : sm ? 74 : 58;
    return (
      `<div class="cut9 k-${kind}"><div class="dm"></div><div class="v"><em></em>${kind === 'vs' ? '<em></em>' : ''}<img src="${U.pic(p, ex)}" alt="">${foe ? `<img class="fo9" src="${U.pic(foe, 'wary')}" alt="">` : ''}</div>` +
      `<i class="ln9 a"></i><i class="ln9 z"></i><div class="tx">${sm ? `<small style="font-size:${Math.min(19, Math.floor(room / wide(sm) / 1.08))}px">${sm}</small>` : ''}<b style="font-size:${Math.min(most, Math.floor(room / wide(big)))}px">${big}</b></div></div>`
    );
  };
  TB.cut = async (p: any, t: any, ex: any, ms: number, kind: CutKind, foe: any = null) => {
    const e = $('#cut');
    e.innerHTML = TB.cutHtml(p, String(t), ex, kind, foe);
    await U.sleep(readMs(String(t), ms) + 350); // 350：線が走ってから字が出るまで
    e.firstElementChild?.classList.add('end');
    await U.sleep(120);
    if ($('#cut') === e) e.innerHTML = '';
  };
  TB.act = (v: any, ic: any, t: any, s = '', dis = 0) => `<button class="ac" data-v="${v}" ${dis ? 'disabled' : ''}><i>${U.ic(ic)}</i>${t}<small>${s}</small></button>`;
  /** いまは選べない札。薄暗くしておき、押すと理由を出す */
  TB.lock = (v: any, ic: any, t: any, s: string, why: string) => `<button class="ac lk9" data-v="${v}" data-why="${why}" aria-disabled="true"><i>${U.ic(ic)}</i>${t}<small>${s}</small></button>`;
  TB.ask = (t: any, b: any, p: any) => {
    TB.lit(p || null);
    return choose(TB.mp(`<p class="say q">${t}</p><div class="ch">${b}</div>`), '');
  };
  /**
   * 顔を押して、人を選ぶ。sure を渡すと、押した人を光らせて「この人にしますか？」と聞き、決めるまでは別の人へ替えられる
   */
  TB.pick = (C: any, t: any, back: any, sure?: any) =>
    new Promise((r: any) => {
      TB.lit(null);
      const e = $('#cast'),
        head = () => TB.mp(`<p class="say q">${t}</p>${back ? `<div class="ch">${U.btn('x', back)}</div>` : ''}`);
      let on: any = null;
      const mark = (p: any) => {
        on = p;
        L.forEach((q: any) => [pic(q), card(q)].forEach((z: any) => z.classList.toggle('sl9', q === p)));
        e.classList.toggle('sure9', !!p);
      };
      head();
      C.forEach((p: any) => {
        pic(p).classList.add('pk');
        card(p).classList.add('pk');
      });
      L.forEach((p: any) => C.includes(p) || pic(p).classList.remove('on'));
      const end = (p: any) => {
        e.removeEventListener('click', f);
        mark(null);
        e.querySelectorAll('.pk').forEach((z: any) => z.classList.remove('pk'));
        TB.lit(null);
        r(p);
      };
      const f = (v: any) => {
        const b = v.target.closest('[data-v="x"],[data-v="y"],[data-v="b"],.pk');
        if (!b) return;
        const k = b.dataset.v;
        se(k === 'y' ? 'vote' : 'sel');
        if (k === 'x') return end(null);
        if (k === 'y') return end(on);
        if (k === 'b') {
          mark(null);
          head();
          return;
        }
        const p = U.g.people[+b.dataset.i];
        heard('hero');
        if (!sure) return end(p);
        mark(p);
        TB.mp(`<p class="say q">${sure(p)}</p><div class="ch">${U.btn('b', tt('comp.sure.no'))}${U.btn('y', tt('comp.sure.yes'), '', 1)}</div>`);
      };
      e.addEventListener('click', f);
    });
  /** 席から立ち上がる・座る */
  TB.rise = (p: any, on: boolean) => TB.has(p) && pic(p).classList.toggle('up9', on);
  TB.pic = pic;
  TB.card = card;
  TB.tap = tap;
}
