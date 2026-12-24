/**
 * クラウン・パーク（docs/park.md）の説明のスライド。字幕だけ（声は後で録る。sl.park.*.v は算用数字を使わない）。
 * 数字（人数・秒・ゴールド）は図に出す（data/park.json から）。
 */
import { t } from '../i18n/i18n';
import { PARK_CONF, PARK_ITEM, type ParkItemId } from '../matches/park';
import { h } from './dom';
import { arrow, big, card, col, row, titleCard } from './slidekit';
import { focus, type VoicedGuide } from './voicetut';
import { PARK_MARK, parkIcon } from './games/parkart';
import './games/park.css';

const A = PARK_CONF.approved, P = PARK_CONF.provisional;
const svg = (s: string, cls = 'park-ic') => { const e = h('i', { class: cls }); e.innerHTML = s; return e; };
const ic = (...ids: ParkItemId[]) => h('div', { class: 'park-ics' }, ...ids.map((i) => svg(parkIcon(i))));
/** 近いほど客が多い、の図（横一列のマス） */
const nearBar = () => { const n = PARK_ITEM.wheel.m; return h('div', { class: 'park-near' }, ...[2, 1, 0, 1, 2].map((d) => h('div', { class: d ? '' : 'on' }, h('b', null, String(Math.round(n * P.near[d]))), d ? null : svg(parkIcon('wheel'))))); };

export function parkVoiced(): VoicedGuide {
  const ids = ['title', 'place', 'spot', 'near', 'talk', 'auction', 'medal'];
  return {
    name: t('eng.park.name'), plainHead: true, bg: 'park',
    steps: ids.map((id) => ({
      id, title: t(`sl.park.${id}.t`), text: t(`sl.park.${id}.v`),
      build: () => {
        if (id === 'title') return { el: h('div', { class: 'park-slide' }, titleCard(t('eng.park.name'), 'CROWN PARK', undefined, 'park')) };
        let el: HTMLElement;
        if (id === 'place') el = col('', row('', big(String(A.rounds), t('park.slide.rounds')), card('gold', 'one', ic('coaster'), h('b', null, t('park.slide.one')))), row('', card('', 'day', h('b', null, t('park.slide.day1'))), arrow(), card('gold', 'day2', h('b', null, t('park.slide.day2')))));
        else if (id === 'spot') el = col('', card('gold', 'near', nearBar()), row('', card('', 'same', h('b', null, t('park.slide.same'))), card('', 'change', h('b', null, t('park.slide.change')))));
        else if (id === 'near') el = col('', row('', card('ok', 'up', ic('haunt', 'bunny'), h('b', null, t('park.slide.up', { n: P.combosUp }))), card('ng', 'down', ic('drop', 'rest'), h('b', null, t('park.slide.down', { n: P.combosDown })))), card('', 'rain', svg(PARK_MARK.rain), h('b', null, t('park.slide.rain'))));
        else if (id === 'talk') el = col('', row('', card('gold', 'hint', svg(PARK_MARK.hint), h('b', null, t('park.slide.hint', { n: P.hintGap }))), card('', 'ask', h('b', null, t('park.slide.ask', { n: A.asks })), h('small', null, t('park.slide.noTime')))), card('ng', 'lie', h('b', null, t('park.slide.lie'))));
        else if (id === 'auction') el = col('', row('', ic('mega', 'castle', 'cotton', 'parade')), row('', ...P.auctionAt.map((n) => card('gold', `a${n}`, h('b', null, t('park.slide.auction', { n }))))), card('', 'one', h('small', null, t('park.slide.lot'))));
        else el = col('', row('', big(`${A.base}G`, t('park.slide.base')), card('gold', 'medal', h('b', null, t('park.slide.medal', { n: A.medalGold })), h('small', null, t('park.slide.medalNote')))), card('', 'hide', h('b', null, t('park.slide.hide'))), card('', 'tie', h('small', null, t('park.slide.tie'))));
        el.classList.add('park-slide');
        return { el, cues: [{ at: 0.1, run: () => focus(el, '.cer-box', 'cgv-hl') }] };
      },
    })),
  };
}
