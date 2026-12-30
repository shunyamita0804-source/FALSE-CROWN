/**
 * サバイバルの食事の画面（2026-12-25 本人「どれはいつ使うのか、食事はどういう流れなのか、何を使って何が増えたのか、
 * それは他の人の情報も分かりやすく見えるのか」）。
 *
 * 順番は決まっている：水を飲む → 乾パン・缶詰を食べる → 料理を食べる → 残る物をバッグへ。上の帯で今どこかを見せる。
 * 1段ごとに、3人が使った物と、上がったゲージを横に並べる。進むのは「次へ」を押した時だけ（食事の持ち時間は止まっている）。
 * 数字は自分だけ、仲間は棒と増えた数（ほかの画面と同じ）。中身は決まりの側（matches/ls.ts の serve）が先に決めている。
 */
import { Sound } from '../../audio/audio';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { bagAll, fixBag, LS_CONF, LS_ITEMS, type Bag, type LsServe } from '../../matches/ls';
import { button, closeLayer, h, openLayer } from '../dom';
import { itemIcon, itemName, itemsText, lsGauges, type LsGauges } from './ls';
import { makeCard, VITAL_KEYS, VITAL_LOW, vitalShown, type VitalCard } from './lsvital';

const ORDER: LsServe['k'][] = ['water', 'dry', 'cook', 'bag'];
const SE: Record<LsServe['k'], string> = { water: 'lsDrink', dry: 'lsCanOpen', cook: 'lsEat', bag: 'lsTake' };

export interface LsMealOpts {
  steps: LsServe[];
  /** 卓にいる人（自分が先頭） */
  ids: CharId[];
  /** 食べる前のゲージ */
  start: (id: CharId) => LsGauges;
  name: (id: CharId) => string;
  /** 料理でおなかをこわした人 */
  sick?: CharId | null;
}

export function lsMealScene(o: LsMealOpts): Promise<void> {
  if (!o.steps.length) return Promise.resolve();
  return new Promise((resolve) => {
    const first = (id: CharId): LsGauges => { for (const st of o.steps) { const g = st.gauges.find((x) => x.id === id); if (g) return lsGauges(g.b); } return o.start(id); };
    const cards = new Map<CharId, VitalCard>(o.ids.map((id) => [id, makeCard(id, first(id), o.ids.length === 1 ? 230 / 200 : 1)]));
    const uses = new Map(o.ids.map((id) => [id, h('div', { class: 'lsm-use' })]));
    for (const [id, c] of cards) c.note.replaceWith(uses.get(id)!);
    const chips = ORDER.map((k, i) => h('li', null, h('b', null, String(i + 1)), t(`ls.meal.s.${k}`)));
    const head = h('h2', { class: 'lsv-head' });
    const sub = h('p', { class: 'lsm-sub' });
    const next = button('', () => go(), { kind: 'primary', cls: 'lsm-next' });
    const root = h('div', { class: `ls-gain-bg lsv lsm n${o.ids.length}` }, h('div', { class: 'lsv-in' },
      h('div', { class: 'lsm-bar' }, h('ol', { class: 'lsm-order' }, ...chips), next),
      h('div', { class: 'lsm-top' }, head, sub),
      h('div', { class: 'lsv-cards' }, ...o.ids.map((id) => cards.get(id)!.el))));
    let at = -1;
    let timers: ReturnType<typeof setTimeout>[] = [];
    let closed = false;
    const layer = openLayer(root, { name: 'lsMeal', pausesClock: false, sticky: true, onCancel: () => go() });

    /** その段の後の値にそろえる（動きの途中で次へ進んだ時も、棒が遅れない） */
    function put(st: LsServe) {
      for (const x of st.gauges) {
        const c = cards.get(x.id);
        if (!c) continue;
        const b = lsGauges(x.b), a = lsGauges(x.a);
        for (const k of VITAL_KEYS) {
          const to = vitalShown(a[k]), from = vitalShown(b[k]);
          const cell = c.cells[k];
          cell.fill.style.clipPath = `inset(0 ${100 - to}% 0 0)`;
          cell.trail.style.width = `${to}%`;
          cell.row.classList.toggle('low', to < VITAL_LOW);
          if (x.id === 'hero') cell.num.textContent = String(to);
          if (to === from) continue;
          // 100 で止まった分は増えない。なぜ増え方が小さいかが分かるように
          if (to >= 100) cell.fill.parentElement!.append(h('span', { class: 'lsm-full' }, t('ls.meal.full')));
          cell.row.classList.add('hit', to > from ? 'up' : 'down');
          cell.delta.textContent = to > from ? `+${to - from}` : x.id === 'hero' ? `−${from - to}` : '▼';
        }
      }
    }
    function text(st: LsServe): string {
      const V = LS_CONF.approved.value;
      if (st.k === 'water') return t('ls.meal.t.water', { n: V.water, m: V.mini });
      if (st.k === 'dry') return t('ls.meal.t.dry', { b: V.bread, c: V.can });
      if (st.k === 'cook') return t(st.fail ? 'ls.meal.t.cookFail' : 'ls.meal.t.cook', { n: st.n ?? 0, p: o.ids.length, v: Math.round(((st.n ?? 0) * (st.fail ? V.cookFail : V.cook)) / Math.max(1, o.ids.length)) });
      const left = Object.entries(st.left ?? {}).filter(([, b]) => bagAll(fixBag(b)) > 0);
      return left.length ? left.map(([id, b]) => t(id === 'hero' ? 'ls.meal.t.leftMe' : 'ls.meal.t.left', { name: o.name(id as CharId), items: itemsText(b) })).join('　') : t('ls.meal.t.bag');
    }
    function use(st: LsServe, id: CharId): HTMLElement[] {
      if (st.k === 'cook') return [h('span', { class: 'lsm-it' }, h('img', { src: `${import.meta.env.BASE_URL}assets/ui/ls/field/common/${st.fail ? 'ls_pot_table_fail' : 'ls_pot_table'}.webp`, alt: '' }), h('small', null, t(o.sick === id ? 'ls.meal.sick' : 'ls.meal.dish')))];
      const b = fixBag(st.use[id] as Bag | undefined);
      const its = LS_ITEMS.filter((it) => b[it] > 0);
      return its.length ? its.map((it) => h('span', { class: 'lsm-it' }, itemIcon(it, b[it]), h('small', null, itemName(it)))) : [h('span', { class: 'lsm-none' }, t(st.k === 'bag' ? 'ls.meal.keepNone' : 'ls.meal.useNone'))];
    }
    function go() {
      if (closed) return;
      for (const x of timers) clearTimeout(x);
      timers = [];
      if (at >= 0) put(o.steps[at]);
      at++;
      const st = o.steps[at];
      if (!st) {
        closed = true;
        root.classList.add('out');
        setTimeout(() => { closeLayer(layer); resolve(); }, 240);
        return;
      }
      chips.forEach((el, i) => {
        const j = o.steps.findIndex((x) => x.k === ORDER[i]);
        el.className = j === at ? 'on' : j < 0 ? 'none' : j < at ? 'done' : '';
      });
      head.textContent = t(`ls.meal.s.${st.k}`);
      sub.textContent = text(st);
      next.textContent = t(at === o.steps.length - 1 ? 'ls.meal.end' : 'ls.meal.next');
      for (const el of root.querySelectorAll('.lsm-full')) el.remove();
      for (const c of cards.values()) for (const k of VITAL_KEYS) { c.cells[k].delta.textContent = ''; c.cells[k].row.classList.remove('hit', 'up', 'down'); }
      for (const [id, el] of uses) { el.replaceChildren(...use(st, id)); el.classList.toggle('bad', st.k === 'cook' && o.sick === id); }
      root.classList.remove('up', 'pop');
      void root.offsetWidth;
      root.classList.add('up', 'pop');
      // 使う物を見せてから、ゲージを動かす
      timers.push(setTimeout(() => Sound.se(SE[st.k] as Parameters<typeof Sound.se>[0]), 120));
      timers.push(setTimeout(() => { put(st); if (st.gauges.length) Sound.se('lsUp', { gap: 0 }); }, 620));
    }
    go();
  });
}
