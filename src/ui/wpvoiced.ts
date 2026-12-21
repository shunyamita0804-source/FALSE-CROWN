/**
 * ワード・ファントム（docs/wp.md）の説明のスライド。字幕だけ（声は後で録る。sl.wp.*.v は算用数字を使わない）。
 * 数字（点・秒・枚数）は図に出す（data/wp.json から）。
 */
import { t } from '../i18n/i18n';
import { WP_CONF, WP_RANKS } from '../matches/wp';
import { h } from './dom';
import { arrow, big, card, col, row, titleCard } from './slidekit';
import { focus, type VoicedGuide } from './voicetut';
import './games/wp.css';

const A = WP_CONF.approved;

/** ヒントの札の見本（段の色つき） */
export function wpHintChip(text: string, rank: 'A' | 'B' | 'C' | null, cls = ''): HTMLElement {
  return h('div', { class: `wp-hint${rank ? ` r-${rank}` : ''}${cls ? ` ${cls}` : ''}` }, rank ? h('i', null, rank) : null, h('b', null, text));
}

const ptsTable = (who: 'solver' | 'issuer') => h('div', { class: 'wp-pts' },
  h('b', null, t(who === 'solver' ? 'wp.slide.solverPts' : 'wp.slide.issuerPts')),
  ...WP_RANKS.map((r) => h('div', { class: `wp-pts-row r-${r}` }, h('i', null, r), h('span', null, t(`wp.rankName.${r}`)), h('b', null, `+${(who === 'solver' ? A.solverPoints : A.issuerPoints)[r]}`))));

export function wpVoiced(): VoicedGuide {
  const ids = ['title', 'order', 'issue', 'answer', 'talk', 'points', 'medal'];
  return {
    name: t('eng.wp.name'), plainHead: true, bg: 'wp',
    steps: ids.map((id) => ({
      id, title: t(`sl.wp.${id}.t`), text: t(`sl.wp.${id}.v`),
      build: () => {
        if (id === 'title') return { el: h('div', { class: 'wp-slide' }, titleCard(t('eng.wp.name'), 'WORD PHANTOM', undefined, 'wp')) };
        let el: HTMLElement;
        if (id === 'order') el = col('', row('', ...[1, 2, 3, 4, 5].flatMap((n, i) => [i ? arrow() : null, card(n === 1 ? 'gold' : '', `p${n}`, h('b', null, String(n)))])), big(String(A.players * A.laps), t('wp.slide.rounds')));
        else if (id === 'issue') el = col('', row('', card('', 'deck', h('div', { class: 'wp-deck' }, h('i'), h('i'), h('i')), h('b', null, t('wp.slide.issue'))), arrow(), card('', 'pick', h('div', { class: 'wp-grid-mini' }, ...WP_RANKS.flatMap((r) => Array.from({ length: 3 }, () => h('i', { class: `r-${r}` })))), h('b', null, t('wp.slide.pick'))), arrow(), card('gold', 'show', row('', wpHintChip('？', 'B'), wpHintChip('？', 'C')), h('b', null, t('wp.slide.reveal')))));
        else if (id === 'answer') el = col('', row('', big(String(A.answerSec), t('wp.slide.solve')), card('gold', 'lock', h('b', null, t('wp.slide.lock')))));
        else if (id === 'talk') el = col('', card('', 'talk', h('b', null, t('wp.slide.talk'))), card('ng', 'issuer', h('b', null, t('wp.slide.issuerTalk'))));
        else if (id === 'points') el = row('', card('ok', 'solver', h('small', null, t('wp.slide.someone')), ptsTable('solver')), card('ng', 'issuer', h('small', null, t('wp.slide.nobody')), ptsTable('issuer')));
        else el = col('', card('gold', 'medal', h('b', null, t('wp.slide.medal')), h('small', null, t('wp.slide.medalNote'))), card('', 'tie', t('wp.slide.tie')));
        el.classList.add('wp-slide');
        return { el, cues: [{ at: 0.1, run: () => focus(el, '.cer-box', 'cgv-hl') }] };
      },
    })),
  };
}
