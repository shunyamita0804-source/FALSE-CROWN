/**
 * クラウン・フォート（docs/fort.md）の説明のスライド。声は 2027-01-02 に収録（tutorial_voice.json）。fort.sl.*.v は算用数字を使わない。
 * 絵は競技の画面と同じ物（盤・兵・馬車・勝ち方の印）を使い、数は図に出す。
 */
import { t } from '../i18n/i18n';
import { FORT_MEN, FORT_N, FORT_POINTS, FORT_RULES, type FortRule } from '../matches/fort';
import { h, type Child } from './dom';
import { arrow, big, card, col, row, titleCard } from './slidekit';
import { focus, type VoicedGuide } from './voicetut';
import './games/fort.css';

const ART = `${import.meta.env.BASE_URL}assets/ui/fort/`;
const pic = (name: string, cls = '') => h('img', { class: cls, src: `${ART}${name}.webp`, alt: '', draggable: false });
const man = (seat: 'you' | 'leo' | 'ros') => pic(`man_${seat}`, 'fsl-man');
/** 1 つの砦に入った 3 人の兵の見本 */
const lanes = (ns: [number, number, number], win: number, out: number[] = [], notes: Child[] = []) => row('fsl-lanes', ...ns.map((n, i) => h('div', { class: `cer-box sl-card fsl-lane${i === win ? ' gold win' : ''}${out.includes(i) ? ' out' : ''}`, 'data-f': `l${i}` },
  h('div', { class: 'fsl-men' }, ...Array.from({ length: n }, () => man((['leo', 'you', 'ros'] as const)[i]))), h('b', null, t('fort.men', { n })), h('small', null, notes[i] ?? ' '))));
const ruleHead = (r: FortRule) => row(`fsl-rule ${r}`, pic(r === 'most' ? 'ic_high' : 'ic_mid', 'fsl-ic'), h('b', null, t(`fort.rule.${r}`)), ...FORT_RULES.flatMap((x, k) => (x === r ? [h('i', null, String(k + 1))] : [])));

export function fortVoiced(): VoicedGuide {
  const ids = ['title', 'send', 'wagon', 'mid', 'most', 'cancel', 'points', 'talk', 'move', 'bouts', 'final'];
  return {
    name: t('eng.fort.name'), plainHead: true, bg: 'fort',
    steps: ids.map((id) => ({
      id, title: t(`fort.sl.${id}.t`), text: t(`fort.sl.${id}.v`),
      build: () => {
        if (id === 'title') return { el: h('div', { class: 'fsl' }, titleCard(t('eng.fort.name'), 'CROWN FORT', undefined, 'fort')) };
        let el: HTMLElement;
        if (id === 'send') el = row('', big(String(FORT_MEN), t('fort.sl.men'), 'gold', 'men'), arrow(), h('div', { class: 'fsl-board' }, pic('board_closed'), pic('console', 'fsl-console')), big(String(FORT_N), t('fort.sl.forts')));
        else if (id === 'wagon') el = row('', card('gold', 'mine', man('you'), h('b', null, t('fort.sl.mine')), h('small', null, t('fort.sl.known'))), arrow(), card('', 'car', pic('ic_hidden', 'fsl-big'), h('b', null, t('fort.sl.other')), h('small', null, t('fort.sl.unknown'))));
        else if (id === 'mid') el = col('', ruleHead('mid'), lanes([2, 4, 7], 1, [], [t('fort.open.few'), t('fort.sl.win'), t('fort.open.many')]));
        else if (id === 'most') el = col('', ruleHead('most'), lanes([2, 4, 7], 2, [], [t('fort.open.few'), t('fort.open.few'), t('fort.sl.win')]));
        else if (id === 'cancel') el = col('', row('fsl-rule', pic('ic_cancel', 'fsl-ic'), h('b', null, t('fort.open.cancel'))), lanes([5, 5, 2], 2, [0, 1], [t('fort.open.cancelled'), t('fort.open.cancelled'), t('fort.sl.win')]));
        else if (id === 'points') el = col('', row('fsl-pts', ...FORT_POINTS.map((p, k) => h('div', { class: `cer-box sl-card ${FORT_RULES[k]}`, 'data-f': `p${k}` }, h('small', null, t('fort.fort', { n: k + 1 })), h('b', null, t('fort.pts', { n: p }))))), card('', 'carry', h('b', null, t('fort.sl.carry'))));
        else if (id === 'talk') el = row('', ...(['ask', 'tell', 'plea'] as const).map((k) => card(k === 'tell' ? 'gold' : '', k, pic(k === 'ask' ? 'ic_hidden' : k === 'tell' ? 'ic_mid' : 'ic_cancel', 'fsl-ic'), h('b', null, t(`fort.verb.${k}`)), h('small', null, t(`fort.verb.${k}Sub`)))));
        else if (id === 'move') el = row('', big('1', t('fort.sl.once'), 'gold'), card('', 'move', pic('ic_move', 'fsl-big'), h('b', null, t('fort.sl.moveSeen')), h('small', null, t('fort.sl.moveHidden'))));
        else if (id === 'bouts') el = row('', card('', 'b1', h('b', null, t('fort.bout', { n: 1 }))), arrow(), card('', 'b2', h('b', null, t('fort.bout', { n: 2 })), h('small', null, t('fort.sl.bouts.reset'))), arrow(), card('gold', 'sum', h('b', null, t('fort.sl.bouts.sum'))));
        else el = row('', card('gold', 'first', h('b', null, t('fort.sl.first')), h('small', null, t('fort.final.go'))), card('ng', 'rest', h('b', null, t('fort.sl.rest')), h('small', null, t('fort.final.abyss'))));
        el.classList.add('fsl');
        return { el, cues: [{ at: 0.1, run: () => focus(el, id === 'mid' || id === 'most' || id === 'cancel' ? '.fsl-lane.win' : '.cer-box.gold, .cer-big.gold', 'cgv-hl') }] };
      },
    })),
  };
}
