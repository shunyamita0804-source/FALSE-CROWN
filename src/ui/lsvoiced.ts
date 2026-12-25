/**
 * ラスト・サバイバル ～極寒の生存～ の説明スライド（ls.slide.*）と、一斉公開の練習 1 問。
 * 12-14 本人「絵が入っていなくて全然わからなかった」→ 極寒版の今のルールで作り直し、各スライドに実際の画面の写真（public/assets/ui/ls/tut/、
 * scripts/check-ls.cjs を 2 倍で撮って切り抜いた物）と物の正式の絵を入れた。文は短く、見て分かる形に。
 */
import { t } from '../i18n/i18n';
import { assetUrl } from '../assets/registry';
import { button, h } from './dom';
import { titleCard } from './slidekit';
import { itemArtBig } from './games/ls';
import type { LsItem } from '../matches/ls';
import type { VoicedGuide } from './voicetut';

const shot = (name: string) => h('img', { class: 'ls-tut-shot', src: assetUrl(`ui/ls/tut/${name}`) ?? '', alt: '' });
const items = (list: LsItem[]) => h('div', { class: 'ls-tut-items' }, ...list.map((it) => h('img', { src: itemArtBig(it), alt: '' })));
/** 小部屋 1 つ分の札（部屋の名前と、出る物の絵） */
const roomCard = (room: string, list: LsItem[]) => h('div', { class: 'ls-tut-room' }, h('b', null, t(`ls.slide.rooms.${room}`)), items(list));
const slide = (...c: (HTMLElement | null)[]) => h('div', { class: 'ls-tut' }, ...c);

export function lsVoiced(): VoicedGuide {
  return {
    name: t('eng.ls.name'),
    plainHead: true,
    bg: 'ls',
    steps: [
      { id: 'title', title: t('eng.ls.name'), text: t('ls.intro'), build: () => ({ el: titleCard(t('eng.ls.name'), 'LAST SURVIVAL', h('span', { class: 'sl-sub' }, t('eng.ls.sub')), 'ls') }) },
      { id: 'team', title: t('ls.slide.team.title'), text: t('ls.slide.team.text'), build: () => ({ el: slide(shot('team')) }) },
      { id: 'gauge', title: t('ls.slide.gauge.title'), text: t('ls.slide.gauge.text'), build: () => ({ el: slide(shot('gauge')) }) },
      { id: 'meet', title: t('ls.slide.meet.title'), text: t('ls.slide.meet.text'), build: () => ({ el: slide(shot('meet')) }) },
      {
        id: 'rooms', title: t('ls.slide.rooms.title'), text: t('ls.slide.rooms.text'),
        build: () => ({ el: slide(h('div', { class: 'ls-tut-rooms' }, roomCard('water', ['water']), roomCard('food', ['bread', 'can', 'cook']), roomCard('supply', ['kairo', 'coat2', 'blanket', 'heater']))) }),
      },
      { id: 'search', title: t('ls.slide.search.title'), text: t('ls.slide.search.text'), build: () => ({ el: slide(shot('search')) }) },
      { id: 'declare', title: t('ls.slide.declare.title'), text: t('ls.slide.declare.text'), build: () => ({ el: slide(shot('declare')) }) },
      { id: 'share', title: t('ls.slide.share.title'), text: t('ls.slide.share.text'), build: () => ({ el: slide(shot('share')) }) },
      { id: 'kitchen', title: t('ls.slide.kitchen.title'), text: t('ls.slide.kitchen.text'), build: () => ({ el: slide(shot('kitchen')) }) },
      { id: 'bed', title: t('ls.slide.bed.title'), text: t('ls.slide.bed.text'), build: () => ({ el: slide(shot('bed')) }) },
      { id: 'info', title: t('ls.slide.info.title'), text: t('ls.slide.info.text'), build: () => ({ el: slide(shot('info')) }) },
      {
        id: 'danger', title: t('ls.slide.danger.title'), text: t('ls.slide.danger.text'),
        build: () => ({ el: slide(h('div', { class: 'ls-tut-pair' }, h('div', { class: 'ls-tut-room' }, h('b', null, t('ls.slide.danger.spoiled')), items(['spoiled'])), shot('lock'))) }),
      },
      {
        id: 'box', title: t('ls.slide.box.title'), text: t('ls.slide.box.text'),
        build: () => ({ el: slide(h('div', { class: 'ls-tut-rooms' }, roomCard('boxFull', ['water']), h('div', { class: 'ls-tut-room' }, h('b', null, t('ls.slide.rooms.boxEmpty')), h('div', { class: 'ls-tut-items' }, h('img', { src: `${import.meta.env.BASE_URL}assets/ui/ls/ls_cf_nothing.webp`, alt: '' }))))) }),
      },
      {
        id: 'practice',
        title: t('ls.practice.title'),
        text: t('ls.practice.text'),
        build: () => {
          let finish!: () => void;
          const task = new Promise<void>((r) => { finish = r; });
          const result = h('p');
          const opts: [string, boolean, string][] = [
            [t('ls.practice.a'), false, t('ls.practice.ra')],
            [t('ls.practice.b'), true, t('ls.practice.rb')],
            [t('ls.practice.c'), false, t('ls.practice.rc')]
          ];
          const el = h('div', { class: 'ls-practice' }, h('h3', null, t('ls.practice.q')), ...opts.map(([label, ok, why]) => button(label, () => { result.textContent = why; if (ok) finish(); })), result);
          return { el, task, final: true, prompt: t('ls.practice.prompt') };
        }
      }
    ]
  };
}
