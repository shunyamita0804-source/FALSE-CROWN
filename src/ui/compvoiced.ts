/**
 * クラウン・カンパニー（docs/comp.md）の説明のスライド。声は 2027-01-02 に収録（tutorial_voice.json）。sl.comp.*.v は算用数字を使わない。
 */
import { assetUrl } from '../assets/registry';
import { t } from '../i18n/i18n';
import { COMP_CONF } from '../matches/comp';
import { h } from './dom';
import { arrow, big, card, col, row, titleCard } from './slidekit';
import { focus, type VoicedGuide } from './voicetut';
import './games/comp/compslide.css';

const img = (name: string, cls = '') => h('img', { class: `cmps-i ${cls}`, src: assetUrl(`comp/${name}`) ?? '', alt: '' });
const say = (key: string, vars?: Record<string, string | number>) => h('b', { class: 'cmps-say' }, t(`comp.slide.${key}`, vars));
const small = (key: string) => h('small', null, t(`comp.slide.${key}`));
const foot = (key: string) => h('small', { class: 'cmps-foot' }, t(`comp.slide.${key}`));

function build(id: string): HTMLElement {
  if (id === 'roles') return row('', card('gold', 'top', img('e_ceo'), h('strong', null, t('comp.role.pres')), small('top')), card('', 'sen', img('e_sen'), h('strong', null, t('comp.role.sen')), small('sen')),
    card('', 'head', row('', img('e_sales', 's'), img('e_dev', 's'), img('e_pr', 's')), say('head')), card('prison', 'staff', row('', img('e_sales0', 's'), img('e_dev0', 's'), img('e_pr0', 's')), say('staff')));
  if (id === 'month') return col('', row('', card('', 'work', img('e_cart'), say('work'), small('workS')), arrow(), card('gold', 'free', img('o_throne'), say('free'), small('freeS')), arrow(), card('', 'meet', img('o_mtable'), say('meet'), small('meetS'))), big(t('comp.slide.x12'), t('comp.slide.x12S')));
  if (id === 'cash') return row('', card('', 'earn', img('t_box'), say('earn')), arrow(), card('gold', 'cash', img('o_safe_open'), say('cash')), arrow(), col('', card('living', 'pay', say('pay')), card('living', 'bonus', say('bonus'))));
  if (id === 'box') return col('', row('', card('', 'put', img('o_box'), say('put')), arrow(), card('', 'sen', img('e_sen'), say('collect')), arrow(), card('ng', 'word', img('o_ledger'), say('word'))), foot('seen'));
  if (id === 'grade') return col('', row('', ...(['A', 'B', 'C'] as const).map((g) => card(g === 'A' ? 'gold' : g === 'C' ? 'ng' : '', g, h('strong', { class: 'cmps-g' }, g), small(`g${g}`)))), row('', card('living', 'base', say('base'), small('baseSen')), card('prison', 'plus', say('plus'))));
  if (id === 'free') return row('', card('gold', 'pres', img('o_throne'), say('up'), say('dn')), card('', 'weak', img('p_env'), say('weak')));
  if (id === 'fire') return col('', row('', card('', 'nom', img('e_ceo'), say('nom')), arrow(), card('', 'vote', row('', img('e_sen', 's'), img('e_sales', 's'), img('e_dev', 's'), img('e_pr', 's')), say('vote')), arrow(), card('ng', 'out', img('p_carton'), say('out'))), foot('q'));
  if (id === 'drop') return col('', row('', card('', 'give', img('p_env'), say('give')), arrow(), card('', 'sen', img('e_sen'), say('toSen')), arrow(), card('gold', 'fall', img('e_ceo', 'down'), say('fall'))), foot('demote'), foot('risk'));
  return col('', row('', card('gold', 'bonus', img('x_gold'), say('bonusEnd')), card('ng', 'falls', h('strong', { class: 'cmps-g' }, t('comp.slide.falls', { n: COMP_CONF.fall })), say('poor'))), foot('tie'));
}

export function compVoiced(): VoicedGuide {
  return {
    name: t('eng.comp.name'), plainHead: true, bg: 'comp',
    steps: ['title', 'roles', 'month', 'cash', 'box', 'grade', 'free', 'fire', 'drop', 'end'].map((id) => ({
      id, title: t(`sl.comp.${id}.t`), text: t(`sl.comp.${id}.v`),
      build: () => {
        if (id === 'title') return { el: titleCard(t('eng.comp.name'), 'CROWN COMPANY', undefined, 'comp') };
        const el = build(id); el.classList.add('cmp-slide');
        return { el, cues: [{ at: 0.1, run: () => focus(el, '.cer-box', 'cgv-hl') }] };
      },
    })),
  };
}
