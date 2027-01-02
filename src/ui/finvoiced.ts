/**
 * DAY11 決勝（docs/fin.md）の説明のスライド。声は 2027-01-02 に収録（tutorial_voice.json）。sl.fin.*.v は算用数字を使わない。
 * 数字（勝数・秒・手数・目盛り）は図に出す（data/fin.json から）。絵は競技の画面と同じ物を使う。
 */
import CONF from '../data/fin.json';
import { getLang, t } from '../i18n/i18n';
import { FIN_NEED } from '../matches/fin';
import { MONSTERS, MON_POWER, type Monster } from '../matches/fin_mon';
import { icon, v11Url } from './art';
import { h, type Child } from './dom';
import { img } from './games/fin_kit';
import './games/fin_slides.css';
import { arrow, big, card, col, matchSub, row } from './slidekit';
import { focus, type VoicedGuide } from './voicetut';

const A = CONF.approved, P = CONF.provisional;
const w = (k: string, o?: Record<string, string | number>) => t(`fin.slide.${k}`, o);
const pic = (n: string, cls = '') => img(n, `fs-pic ${cls}`);
/** 使わない物の印（赤い斜め線） */
const no = (e: Child) => h('div', { class: 'fs-no' }, e);
const cap = (s: Child) => h('b', { class: 'fs-cap' }, s);

/** 番号の札。marks：h＝ヒット、b＝ブロー、-＝どちらでもない */
const digits = (label: string, ds: string, marks = '') => h('div', { class: 'fs-num' }, h('small', null, label),
  h('div', { class: 'fs-digits' }, ...[...ds].map((d, i) => h('i', { class: marks[i] === 'h' ? 'hit' : marks[i] === 'b' ? 'blow' : '' }, d))));
const power = (k: Monster) => h('i', { class: 'fs-power' }, String(MON_POWER[k]));
const mon = (k: Monster, cls = '') => h('div', { class: `fs-mon ${cls}` }, pic(`${k}_piece`), power(k));
const skill = (k: Monster, icon: string) => card('', undefined, h('div', { class: 'fs-skill' }, mon(k), pic(icon, 'ic')), cap(t(`fin.mon.n.${k}`)), h('small', { class: 'fs-note' }, t(`fin.mon.s.${k}`)));

/** 王冠のレールの図。pos は真ん中からの目盛り（左が自分） */
function rail(pos: number): HTMLElement {
  const n = A.rail, cells = Array.from({ length: n * 2 + 1 }, (_, i) => h('i', { class: i === n + pos ? 'on' : i === 0 ? 'me' : i === n * 2 ? 'foe' : '' }, i === n + pos ? pic('crown') : null));
  return h('div', { class: 'fs-rail' }, h('small', null, t('fin.you')), ...cells, h('small', null, w('foe')));
}

const FIG: Record<string, () => HTMLElement> = {
  title: () => h('div', { class: 'vt-titlecard sl-title fs-title' }, pic('em_final', 'fs-title-em'), h('small', null, 'FINAL MATCH'), h('b', null, t('fin.title')), getLang() === 'ja' ? h('span', null, 'FINAL CROWN') : null, h('span', { class: 'sl-sub' }, matchSub('fin'))),
  order: () => col('', row('', ...(['hb', 'mon', 'rush'] as const).map((g) => card('', g, pic(`em_final_${g}`, 'em'), cap(t(`fin.${g}.name`))))), row('', card('', 'lot', w('lot')), big(String(FIN_NEED), w('win'), 'gold'))),
  plain: () => row('', card('ng', 'medal', no(icon('piece_gold', 'fs-pic em')), cap(w('noMedal'))), card('ng', 'talk', no(h('img', { class: 'fs-pic em', src: v11Url('day12/info_kind_promise') ?? '', alt: '' })), cap(w('noTalk'))), card('gold', 'again', pic('em_final', 'em'), cap(w('again')))),
  hb1: () => col('', row('', digits(t('fin.you'), '5274'), pic('gate', 'gate'), digits(w('foe'), '????')), row('', card('', 'sec', w('sec', { n: P.hb.guessSec })))),
  hb2: () => col('', digits(w('secret'), '5274'), digits(w('guess'), '5743', 'hbb-'), row('', card('ok', 'hit', pic('hb_hit', 'ic'), cap(`${t('fin.hb.hit')} 1`), h('small', { class: 'fs-note' }, w('hit'))), card('gold', 'blow', pic('hb_blow', 'ic'), cap(`${t('fin.hb.blow')} 2`), h('small', { class: 'fs-note' }, w('blow'))))),
  hb3: () => row('', digits(w('guess'), '5274', 'hhhh'), arrow(), pic('gate_open', 'gate'), arrow(), big(String(P.hb.sets), w('set'), 'gold')),
  mon1: () => col('', h('div', { class: 'fs-lineup' }, ...MONSTERS.map((k) => mon(k))), row('', card('', 'pick', cap(w('pick', { a: MONSTERS.length, b: A.pick }))), arrow(), card('', 'cover', pic('cloth_navy', 'pc'), cap(w('cover'))), arrow(), card('gold', 'crown', pic('mon_crown', 'ic'), cap(w('hide'))))),
  mon2: () => col('', row('', pic('cloth_navy', 'pc'), arrow(), pic('cloth_crimson', 'pc')), row('', card('ok', 'stay', mon('dragon'), cap(w('stay'))), h('b', { class: 'fs-vs' }, 'VS'), card('ng', 'fall', mon('wolf', 'down'), cap(w('fall')))), card('', 'turn', w('turn', { n: P.mon.turnSec }))),
  mon3: () => col('', row('', skill('ghost', 'sk_leap'), skill('harpy', 'sk_fly'), skill('goblin', 'sk_step2'), skill('witch', 'sk_mirror')), card('ng', 'known', cap(w('known')))),
  mon4: () => col('', row('', card('gold', 'slay', pic('crown_fallen', 'cr'), cap(w('slay'))), card('gold', 'carry', h('div', { class: 'fs-carry' }, pic('cloth_navy', 'pc'), arrow(), pic('crown', 'cr')), cap(w('carry')))), card('', 'moves', w('moves', { n: P.mon.moves }))),
  rush1: () => col('', row('', ...(['blocks', 'stroke', 'shard', 'gear'] as const).map((k) => card('', k, pic(`rush_${k}`, 'em'), cap(t(`fin.rush.k.${k}`))))), card('', 'sec', w('solve', { n: P.rush.solveSec }))),
  rush2: () => col('', rail(0), row('', card('ok', 'right', cap(w('right')), rail(-1)), card('ng', 'miss', cap(w('miss')), rail(1))), card('gold', 'steps', w('steps', { n: A.rail }))),
  end: () => h('div', { class: 'vt-titlecard fs-title' }, pic('crown', 'fs-title-em'), h('b', null, w('ready'))),
};

export const finVoiced = (): VoicedGuide => ({
  name: t('eng.fin.name'), plainHead: true, bg: 'fin',
  steps: Object.keys(FIG).map((id) => ({
    id, title: t(`sl.fin.${id}.t`), text: t(`sl.fin.${id}.v`),
    build: () => {
      const el = FIG[id]();
      return id === 'title' || id === 'end' ? { el } : { el, cues: [{ at: 0.1, run: () => focus(el, '.cer-box', 'cgv-hl') }] };
    },
  })),
});
