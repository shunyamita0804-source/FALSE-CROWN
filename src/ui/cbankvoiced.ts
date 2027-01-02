/**
 * クラウン・バンク（docs/cbank.md）の説明のスライド。声は 2027-01-02 に収録（tutorial_voice.json）。sl.cbank.*.v は算用数字を使わない。
 * 数字（ゴールド・人数・倍率）は図に出す（data/cbank.json から）。
 */
import { t } from '../i18n/i18n';
import { CBANK_CONF } from '../matches/cbank';
import { assetUrl } from '../assets/registry';
import { h } from './dom';
import { arrow, big, card, col, row, titleCard } from './slidekit';
import { focus, type VoicedGuide } from './voicetut';
import './games/cbankslide.css';

const A = CBANK_CONF.approved, P = CBANK_CONF.provisional;
const u = (p: string) => assetUrl(p) ?? '';
const img = (name: string, cls: string) => h('img', { class: cls, src: u(name), alt: '' });
const door = (d: 'a' | 'b') => img(`cbank/plaque_${d}`, 'cbks-plaque');
const safe = (n: number) => img(`cbank/safe${n}_gold`, 'cbks-safe');
const say = (key: string, vars?: Record<string, string | number>) => h('b', { class: 'cbks-say' }, t(key, vars));
const num = (label: string, n: string | number, cls = '') => h('div', { class: `cbks-num ${cls}` }, h('small', null, label), h('b', null, String(n)));

/** 説明の例：6人が貯めて1人が1段目だけ盗んだ時の数（cbank.rules.7 と同じ） */
const EX = { book: 300, pot: 240, gone: 60, heads: 6 };

export function cbankVoiced(): VoicedGuide {
  const ids = ['title', 'doors', 'tiers', 'ledger', 'watch', 'over', 'cost', 'open', 'end'];
  return {
    name: t('eng.cbank.name'), plainHead: true, bg: 'cbank',
    steps: ids.map((id) => ({
      id, title: t(`sl.cbank.${id}.t`), text: t(`sl.cbank.${id}.v`),
      build: () => {
        if (id === 'title') return { el: titleCard(t('eng.cbank.name'), 'CROWN BANK', undefined, 'cbank') };
        let el: HTMLElement;
        if (id === 'doors') el = col('', row('', big(`+${A.allow}`, t('cbank.slide.allow')), card('living', 'a', door('a'), say('cbank.slide.a', { n: A.deposit })), card('prison', 'b', door('b'), say('cbank.slide.b'))));
        else if (id === 'tiers') el = col('', row('', ...['third', 'twoThirds', 'all'].flatMap((k, i) => [i ? arrow() : null, card(i === 2 ? 'gold' : '', k, safe(i + 1), h('small', null, t('cbank.tier', { n: i + 1 })), say(`cbank.slide.${k}`))])), h('small', { class: 'cbks-foot' }, t('cbank.slide.terminal', { c: A.deskCost })));
        else if (id === 'ledger') el = row('', card('living', 'a', door('a'), say('cbank.slide.didA', { n: A.deposit }), num(t('cbank.ledger'), A.deposit)), card('prison', 'b', door('b'), say('cbank.slide.didB'), num(t('cbank.ledger'), A.deposit, 'lie')));
        else if (id === 'watch') el = row('', card('', 'talk', say('cbank.slide.talk')), arrow(), card('gold', 'vote', say('cbank.slide.vote'), h('small', null, t('cbank.slide.tieNo'))), arrow(), card('', 'live', say('cbank.slide.live')));
        else if (id === 'over') el = col('', row('', big(t('cbank.sec', { n: P.overSec }), t('cbank.slide.overSec')), arrow(), card('gold', 'fee', h('strong', null, `−${A.over}`), say('cbank.slide.overFee'))), row('', card('living', 'a', door('a')), card('prison', 'b', door('b'))), h('small', { class: 'cbks-foot' }, t('cbank.slide.overNote')));
        else if (id === 'cost') el = col('', big(t('cbank.slide.half'), t('cbank.slide.costMin', { n: P.minCost })), row('', card('ng', 'fell', door('b'), say('cbank.slide.fell')), card('', 'sorry', door('a'), say('cbank.slide.sorry'))));
        else if (id === 'open') {
          const sum = EX.pot * P.mult[0];
          el = col('', row('', num(t('cbank.open.book'), EX.book), num(t('cbank.open.pot'), EX.pot), num(t('cbank.slide.gone'), EX.gone, 'gone')), row('', num(t('cbank.slide.grow', { m: P.mult[0] }), sum), arrow(), num(t('cbank.slide.each', { n: EX.heads }), Math.floor(sum / EX.heads), 'pay')), h('small', { class: 'cbks-foot' }, t('cbank.slide.secret', { a: P.laps[0], b: P.laps[1], m: P.mult[1] })));
        } else el = col('', row('', big(String(P.sets), t('cbank.slide.sets')), card('ng', 'falls', say('cbank.slide.falls', { n: A.falls }))), card('gold', 'poor', say('cbank.slide.poor')), h('small', { class: 'cbks-foot' }, t('cbank.slide.tie')));
        el.classList.add('cbk-slide');
        return { el, cues: [{ at: 0.1, run: () => focus(el, '.cer-box, .cer-row > .cbks-num', 'cgv-hl') }] };
      },
    })),
  };
}
