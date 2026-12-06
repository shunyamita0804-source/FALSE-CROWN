/**
 * 図鑑（タイトルの「図鑑」。2026-12-06 本人の案、並べ方と細かい配置は Claude に任せる）。
 * - 一覧：主人公の職業選びと同じ 4 列のカード。1 周目の 12 人と、2 周目から出る 4 人（黒いシルエットに「？」）。
 *   カードの右上に、その人の出来事を見た数。全部見た人は金の縁と王冠
 * - 人を押すと：左に大きな立ち絵（押すと表情が替わる）とプロフィール、右に出来事の一覧。
 *   見た出来事だけ題名が出て、まだの物は黒い札に「？？？」（種類の札だけは見せて、何を探せばいいか分かるように）
 * 出来事の表と印は core/zukan.ts、印を付けるのは app/zukan.ts
 */
import { G } from '../app/game';
import { Sound } from '../audio/audio';
import { assetUrl } from '../assets/registry';
import { POOL_IDS, NPC_BY_ID, type NpcId } from '../data/characters';
import { ZUKAN_SECOND, zukanEntries, type ZukanEntry, type ZukanKind } from '../core/zukan';
import { jobText } from '../i18n/data';
import { t } from '../i18n/i18n';
import { face, portraitUrl } from './art';
import { button, clear, closablePanel, closeLayer, h, openLayer, toast, type Layer } from './dom';

/** 立ち絵を押すと替わる表情の順（届いていない表情は art.ts が通常の絵にする） */
const EXPRS = ['normal', 'smile', 'smirk', 'think', 'surprise', 'wary', 'sad', 'anger'] as const;
const KIND_ORDER: readonly ZukanKind[] = ['trouble', 'pair', 'talk', 'night', 'request', 'letter', 'lover'];

const seenSet = (): Set<string> => new Set(G.meta.zukan ?? []);

export function zukanScreen(): Promise<void> {
  return new Promise((resolve) => {
    let layer: Layer;
    let who: NpcId | null = null;
    let expr = 0;
    const body = h('div', { class: 'zk' });
    const titleEl = h('span', null, t('zk.title'));
    const done = () => { closeLayer(layer); resolve(); };
    const back = button(t('zk.back'), () => { Sound.se('back'); who = null; render(); }, { kind: 'ghost', cls: 'zk-back' });

    const listView = (): HTMLElement => {
      const seen = seenSet();
      let got = 0, all = 0;
      const cards = POOL_IDS.map((n) => {
        const es = zukanEntries(n);
        const c = es.filter((e) => seen.has(e.key)).length;
        got += c; all += es.length;
        const full = es.length > 0 && c === es.length;
        return h('button', { type: 'button', class: `zk-card${full ? ' full' : ''}`, 'data-npc': n, onclick: () => { Sound.se('open'); who = n; expr = 0; render(); } },
          h('span', { class: 'zk-art', style: `background-image:url("${portraitUrl(n, 'normal')}")` }),
          h('span', { class: 'zk-count' }, full ? '♛ ' : '', `${c}/${es.length}`),
          h('span', { class: 'zk-name' }, NPC_BY_ID[n].short));
      });
      const second = ZUKAN_SECOND.map((x) => {
        const sil = assetUrl(`ui/zukan/sil_${x.sil}`);
        return h('button', { type: 'button', class: 'zk-card secret', 'data-second': x.id, onclick: () => { Sound.se('back'); toast(t('zk.second'), 'info', 2800); } },
          h('span', { class: 'zk-art sil', style: sil ? `background-image:url("${sil}")` : '' }),
          h('span', { class: 'zk-q' }, '？'),
          h('span', { class: 'zk-mini' }, t('new.tier2')),
          h('span', { class: 'zk-name' }, t('new.secretName')));
      });
      const pct = all ? Math.floor((got / all) * 100) : 0;
      return h('div', { class: 'zk-list' },
        h('div', { class: 'zk-total' }, h('span', null, t('zk.total', { got, all })), h('span', { class: 'zk-bar' }, h('i', { style: `width:${pct}%` })), h('b', null, `${pct}%`)),
        h('div', { class: 'zk-grid' }, [...cards, ...second]));
    };

    const tile = (e: ZukanEntry, open: boolean): HTMLElement =>
      h('div', { class: `zk-ev k-${e.kind}${open ? ' open' : ''}`, 'data-key': e.key },
        h('span', { class: 'zk-kind' }, t(`zk.kind.${e.kind}`)),
        h('span', { class: 'zk-ev-title' }, open ? e.title : '？？？'),
        open && e.with?.length ? h('span', { class: 'zk-with' }, e.with.map((p) => face(p, 'zk-face'))) : null);

    const detailView = (n: NpcId): HTMLElement => {
      const def = NPC_BY_ID[n];
      const seen = seenSet();
      const es = zukanEntries(n).sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
      const c = es.filter((e) => seen.has(e.key)).length;
      const bust = h('button', { type: 'button', class: 'zk-bust', 'aria-label': t('zk.face'), style: `background-image:url("${portraitUrl(n, EXPRS[expr])}")`,
        onclick: () => { expr = (expr + 1) % EXPRS.length; Sound.se('page'); bust.style.backgroundImage = `url("${portraitUrl(n, EXPRS[expr])}")`; } });
      return h('div', { class: 'zk-detail' },
        h('div', { class: 'zk-left' }, bust,
          h('div', { class: 'zk-prof' },
            h('div', { class: 'zk-pname' }, h('b', null, def.name), h('span', { class: 'dim small' }, `${t('intro.age', { n: def.age })}　${jobText(def.id, def.job)}`)),
            h('p', { class: 'small' }, def.profile),
            h('p', { class: 'dim small zk-tap' }, t('zk.tapFace')))),
        h('div', { class: 'zk-right' },
          h('div', { class: 'zk-total' }, h('span', null, t('zk.events', { got: c, all: es.length })), h('span', { class: 'zk-bar' }, h('i', { style: `width:${es.length ? Math.floor((c / es.length) * 100) : 0}%` }))),
          h('div', { class: 'zk-evs' }, es.map((e) => tile(e, seen.has(e.key))))));
    };

    const render = () => {
      clear(body);
      titleEl.textContent = who ? `${t('zk.title')}　${NPC_BY_ID[who].short}` : t('zk.title');
      back.style.display = who ? '' : 'none';
      body.append(who ? detailView(who) : listView());
      body.parentElement?.scrollTo?.(0, 0);
    };
    render();
    const root = closablePanel(titleEl, body, done, { wide: true, outside: false, cls: 'zk-panel', footer: back, overlayCls: 'solid' });
    layer = openLayer(root, { onCancel: () => (who ? (who = null, render()) : done()), name: 'zukan' });
  });
}
