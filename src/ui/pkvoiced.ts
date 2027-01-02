/**
 * クラウン・ホールデム（docs/pk.md）の説明のスライド。声は 2027-01-02 に収録（tutorial_voice.json）。sl.pk.*.v は算用数字を使わない。
 * 数字（枚数・回数）は図に出す（data/pk.json から）。札・ボタンは卓の画面と同じ絵を使う。
 */
import { assetUrl } from '../assets/registry';
import { t } from '../i18n/i18n';
import { PK_CONF, PK_HANDS, PK_ROUND } from '../matches/pk';
import { RANK_TEXT, SUIT_TEXT, type PkCard } from '../matches/pk_cards';
import { h } from './dom';
import { pkCard, pkCats } from './games/pkstage';
import { arrow, big, card, col, row, titleCard } from './slidekit';
import { focus, type VoicedGuide } from './voicetut';

const c = (x: string): PkCard => RANK_TEXT.indexOf(x.slice(0, -1)) * 4 + SUIT_TEXT.indexOf(x.slice(-1));
const pics = (s: string, w: number, glow = '') => h('div', { class: 'pk-sl-cards' }, s.split(' ').map((x) => { const e = pkCard(x === '?' ? null : c(x), w); if (glow.split(' ').includes(x)) e.classList.add('glow'); return e; }));
const ic = (n: string) => h('img', { class: 'pk-sl-ic', src: assetUrl(`ui/pk/ic_${n}`) ?? '', alt: '' });

export function pkVoiced(): VoicedGuide {
  const A = PK_CONF.approved, B = PK_CONF.provisional.blinds;
  const ids = ['title', 'goal', 'hand', 'cats', 'acts', 'flow', 'bluff', 'talk', 'chips'];
  return {
    name: t('eng.pk.name'), plainHead: true, bg: 'pk',
    steps: ids.map((id) => ({
      id, title: t(`sl.pk.${id}.t`), text: t(`sl.pk.${id}.v`),
      build: () => {
        let el: HTMLElement;
        if (id === 'title') return { el: h('div', { class: 'pk-slide' }, titleCard(t('eng.pk.name'), "CROWN HOLD'EM", undefined, 'pk')) };
        if (id === 'goal') el = row('', big(String(A.chips), t('sl.pk.goal.chips')), arrow(), big(String(PK_HANDS), t('sl.pk.goal.hands')), arrow(), col('', card('living', 'up', t('sl.pk.goal.up')), card('prison', 'down', t('sl.pk.goal.down'))));
        else if (id === 'hand') el = row('', card('gold', 'mine', h('small', null, t('sl.pk.hand.mine')), pics('K♠ 9♥', 74, 'K♠')), h('span', { class: 'cer-arrow' }, '＋'), card('', 'board', h('small', null, t('sl.pk.hand.board')), pics('K♦ 7♣ 4♠ J♥ 2♣', 74, 'K♦')));
        else if (id === 'cats') el = h('div', { class: 'pk-sl-cats' }, pkCats(-1));
        else if (id === 'acts') el = h('div', { class: 'pk-sl-acts' }, (['check', 'bet', 'call', 'raise', 'fold', 'allin'] as const).map((k) => h('div', { class: `a-${k}` }, ic(k), h('div', null, h('b', null, t(`pks.do.${k}`)), h('small', null, t(`sl.pk.acts.${k}`))))));
        else if (id === 'flow') el = row('pk-sl-flow', ...['0', '1', '2', '3'].flatMap((k, i) => [i ? arrow() : null, card('', `f${k}`, h('b', null, t(`pks.street.${k}`)), pics(['K♠ 9♥', 'K♦ 7♣ 4♠', 'J♥', '2♣'][i], 46), h('small', null, t('sl.pk.flow.bet')))]), arrow(), card('gold', 'show', h('b', null, t('sl.pk.flow.show'))));
        else if (id === 'bluff') el = row('', card('ng', 'weak', h('small', null, t('sl.pk.bluff.weak')), pics('9♣ 4♦', 74)), arrow(), card('gold', 'bet', ic('bet'), h('b', null, t('sl.pk.bluff.say'))), arrow(), card('ok', 'fold', ic('fold'), h('b', null, t('sl.pk.bluff.fold'))));
        else if (id === 'talk') el = col('', row('', card('', 'p1', ic('deal_fold'), h('b', null, t('sl.pk.talk.fold'))), card('', 'p2', ic('deal_bluff'), h('b', null, t('sl.pk.talk.bluff')))), card('gold', 'rule', t('sl.pk.talk.note', { n: PK_ROUND })));
        else el = col('', row('', big('1', t('sl.pk.chips.medal')), h('span', { class: 'cer-arrow' }, '＝'), big(String(A.medalToChip), t('sl.pk.chips.chip'))), card('', 'blinds', h('small', null, t('sl.pk.chips.blinds')), h('div', { class: 'pk-sl-blinds' }, B.map((x, i) => h('div', null, h('small', null, t('sl.pk.chips.from', { a: i * PK_ROUND + 1, b: (i + 1) * PK_ROUND })), h('b', null, `${x[0]}・${x[1]}`))))));
        el.classList.add('pk-slide');
        // 最後の段階のボタンを「練習せず本番へ」にしない（練習は席についた後にある。ui/pkarrival.ts）
        return { el, task: id === ids[ids.length - 1] ? Promise.resolve() : undefined, cues: [{ at: 0.1, run: () => focus(el, '.cer-box', 'cgv-hl') }] };
      },
    })),
  };
}
