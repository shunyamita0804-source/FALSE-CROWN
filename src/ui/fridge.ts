/**
 * 冷蔵庫の窓（UI 第8便 order8_life_v1、2026-12-02）。扉を開けて棚を見る形で、品の札を 1 段 4 つ・最大 2 段に並べる。
 * 部品：ui/v11/life/fridge_panel（窓の枠）・fridge_shelf（棚板）・item_slot_*（札）・count_badge（数）・take_left_*（今日あと何個）・
 * taste_love（大好きな人がいる）・item_<品>（品の絵）。文字はゲームが乗せる。素材が無い時は呼び出し側が文字のボタンの窓にする。
 */
import { assetUrl } from '../assets/registry';
import { closeLayer, closeX, h, openLayer, toast, type Layer } from './dom';
import { t } from '../i18n/i18n';

export interface FridgeSlot { id: string; name: string; count: number; lovers: string[]; /** 値段（「1 メダル」と札の右上に出す。冷蔵庫・ワゴン・売店） */ price?: string }

const lifeUrl = (n: string) => assetUrl(`ui/v11/life/${n}`);
/** 品の絵（差し入れの窓のボタンなどに添える。無ければ null） */
export function itemIcon(id: string): HTMLElement | null {
  const u = lifeUrl(`item_${id}`);
  return u ? h('img', { class: 'ic item-ic', src: u, alt: '', draggable: 'false' }) : null;
}
/** 冷蔵庫の窓の部品がそろっているか */
export const hasFridgeArt = (): boolean => !!lifeUrl('fridge_panel') && !!lifeUrl('item_slot_normal');

export function fridgeWindow(o: { title: string; head: string; bag: string; left: number; max: number; slots: FridgeSlot[]; /** 「今日あと何個」の ❋ の印を出さない（今は冷蔵庫・ワゴンとも出さない。冷蔵庫は見出しの文で言う） */ noTakes?: boolean }): Promise<string | null> {
  return new Promise((resolve) => {
    let layer: Layer;
    const done = (v: string | null) => { closeLayer(layer); resolve(v); };
    const img = (n: string, cls: string) => { const u = lifeUrl(n); return u ? h('img', { class: cls, src: u, alt: '', draggable: 'false' }) : null; };
    const takes = o.noTakes ? [] : Array.from({ length: o.max }, (_, i) => img(i < o.left ? 'take_left_on' : 'take_left_off', 'fr-take'));
    const slot = (s: FridgeSlot) => {
      // 値段がある時は、値段を右上の札に、残りの数を品の絵の右に「×2」で出す（2 つ以上の時だけ。2026-12-18 本人：
      // 右上の赤い数字が値段か在庫か分かりにくい。ワゴンと同じ札にそろえる）
      const stock = s.price && s.count >= 2 ? h('span', { class: 'fr-stock' }, `×${s.count}`) : null;
      const b = h('button', { class: `fr-slot${o.left <= 0 ? ' off' : ''}${stock ? ' has-stock' : ''}`, type: 'button', 'aria-disabled': o.left <= 0 ? 'true' : undefined, title: s.lovers.length ? t('life.loversHint', { names: s.lovers.join(t('eng.listSep')) }) : s.name },
        img(`item_${s.id}`, 'fr-item'),
        stock,
        h('span', { class: 'fr-name' }, s.name.split(/[（(]/)[0].trim()),  // 札は小さいので括弧の補足（小瓶など）は省く。全部の名前は title と次の窓の見出しで出る
        s.price ? h('span', { class: 'fr-price' }, s.price) : h('span', { class: 'fr-count' }, String(s.count)),
        s.lovers.length ? img('taste_love', 'fr-taste') : null);
      b.addEventListener('click', (e) => { e.stopPropagation(); if (o.left <= 0) { toast(t('why.dayMax', { n: o.max }), 'bad'); return; } done(s.id); });
      return b;
    };
    const rows: HTMLElement[] = [];
    for (let i = 0; i < o.slots.length; i += 4) {
      rows.push(h('div', { class: 'fr-row' }, ...o.slots.slice(i, i + 4).map(slot)));
      rows.push(h('div', { class: 'fr-shelf' }));
    }
    // 好物の分かっている品：「缶ビール（ヴィクター）」の形で 1 行にまとめる（札は小さいので名前は載せない）
    const loves = o.slots.filter((s) => s.lovers.length).map((s) => `${s.name}（${s.lovers.join(t('eng.listSep'))}）`);
    const el = h('div', { class: 'overlay' },
      h('div', { class: 'fridge-dlg' },
        h('div', { class: 'fr-top' },
          h('div', { class: 'panel-title fr-title' }, o.title),
          closeX(t('common.cancel'), () => done(null), 'fr-cancel')),
        h('div', { class: 'fr-head' }, h('span', { class: 'fr-takes' }, ...takes), h('span', null, o.head), o.bag ? h('span', { class: 'fr-bag' }, o.bag) : null),
        loves.length ? h('div', { class: 'fr-loves' }, img('taste_love', 'fr-love-ic'), loves.join('　')) : null,
        h('div', { class: 'fr-shelves' }, ...rows)));
    layer = openLayer(el, { onCancel: () => done(null), pausesClock: true, name: 'fridge' });
  });
}
