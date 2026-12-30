/**
 * ラスト・サバイバルのゲージの上がり下がりの大画面（2026-12-23 本人「各ゲージが上昇したり、減少したりする際は大画面で演出」
 * 「上昇と減少の SE を入れてほしい」。前身は 12-15 の小さな窓 lsShowGain）。
 *
 * 1 つの画面の中で段（VitalStep）を続けて見せる。夜なら「眠って戻る」→「冷え込みで減る」と、同じ棒がそのまま動く。
 * ゲージは 1 本ずつ動き、上がる時と下がる時で音が違う。危ない値（20 未満）は赤く点滅して警告音、尽きた人はその場で暗くなる。
 * 数字は自分だけ（仲間は卓の表と同じで棒だけ。朝の水分と満腹だけは、寝室で口にした手がかりとして減った数も出す。ほかは増えた数は出すが、減った数は出さない：小部屋に行った事が数で分かってしまうため）。
 * タップで早送り。口にした時のような小さな増減は短く終わる。
 */
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import type { CharId } from '../../data/characters';
import { shortName } from '../../core/state';
import { t } from '../../i18n/i18n';
import { headCrop, setHeadCrop } from '../art';
import { h } from '../dom';
import { playScene, sceneHint, type SceneStep } from './bigscene';
import { LS_HUD, type LsGauges } from './ls';
import './lsvital.css';

const KEYS = ['w', 'f', 't'] as const;
export const VITAL_KEYS = KEYS;
type Key = (typeof KEYS)[number];
/** この値を下回ると危ない（卓の表 gaugeBars の赤と同じ） */
export const VITAL_LOW = 20;

export interface VitalRow { id: CharId; before: LsGauges; after: LsGauges; note?: string }
export interface VitalStep {
  head: string;
  rows: VitalRow[];
  /** 減りが大きい・戻りが悪い理由など（1 行ずつ） */
  why?: string[];
  /** 仲間も、減った数を出すゲージ（ふだんは ▼ だけ） */
  lossOf?: Key[];
}

export const vitalShown = (v: number) => Math.max(0, Math.min(100, Math.round(v)));
const moved = (r: VitalRow, k: Key) => vitalShown(r.after[k]) !== vitalShown(r.before[k]);
/** 動いた人が 1 人もいない段は出さない */
const live = (st: VitalStep) => st.rows.some((r) => KEYS.some((k) => moved(r, k)));

interface Cell { row: HTMLElement; fill: HTMLElement; trail: HTMLElement; num: HTMLElement; delta: HTMLElement; v: number }
/** aspect は顔の枠の 縦÷横（1人だけの画面は縦長の大きい枠） */
export interface VitalCard { aspect: number; el: HTMLElement; img: HTMLImageElement; note: HTMLElement; cells: Record<Key, Cell> }

export function makeCard(id: CharId, g: LsGauges, aspect = 1): VitalCard {
  const cells = {} as Record<Key, Cell>;
  const rows = KEYS.map((k) => {
    const v = vitalShown(g[k]);
    const trail = h('i', { class: 'lsv-trail', style: `width:${v}%` });
    const fill = h('i', { class: 'lsv-fill', style: `background-image:url("${LS_HUD(`ls_gauge_fill_${k}`)}");clip-path:inset(0 ${100 - v}% 0 0)` });
    const num = h('b', { class: 'lsv-num' }, id === 'hero' ? String(v) : '');
    const delta = h('em', { class: 'lsv-delta' });
    const row = h('div', { class: `lsv-row k-${k}${v < VITAL_LOW ? ' low' : ''}` },
      h('img', { class: 'lsv-ic', src: LS_HUD(`ls_gauge_ic_${k}`), alt: '' }), h('span', { class: 'lsv-k' }, t(`ls.g.${k}`)),
      h('div', { class: 'lsv-bar' }, trail, fill), num, delta);
    cells[k] = { row, fill, trail, num, delta, v };
    return row;
  });
  const img = headCrop(id, 'normal', aspect);
  const note = h('small', { class: 'lsv-note' });
  const el = h('div', { class: `lsv-card${id === 'hero' ? ' me' : ''}` },
    h('div', { class: 'lsv-face' }, img, h('span', { class: 'lsv-out' }, t('ls.vital.out'))),
    h('div', { class: 'lsv-who' }, h('b', null, shortName(G.state!, id)), note),
    h('div', { class: 'lsv-rows' }, ...rows));
  return { aspect, el, img, note, cells };
}

/** 数字を前の値から次の値へ数える（棒の動きと同じ長さ） */
function count(el: HTMLElement, from: number, to: number, ms: number): void {
  const t0 = performance.now();
  const tick = (now: number) => {
    const p = Math.min(1, (now - t0) / ms);
    el.textContent = String(Math.round(from + (to - from) * p));
    if (p < 1 && el.isConnected) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

export function lsShowVitals(all: VitalStep[]): Promise<void> {
  const list = all.filter(live);
  if (!list.length) return Promise.resolve();
  const ids = [...new Set(list.flatMap((s) => s.rows.map((r) => r.id)))].sort((a, b) => Number(b === 'hero') - Number(a === 'hero'));
  const first = (id: CharId) => list.flatMap((s) => s.rows).find((r) => r.id === id)!.before;
  const cards = new Map(ids.map((id) => [id, makeCard(id, first(id))]));
  const head = h('h2', { class: 'lsv-head' });
  const why = h('div', { class: 'lsv-why' });
  const root = h('div', { class: `ls-gain-bg lsv n${ids.length}` },
    h('div', { class: 'lsv-in' }, h('div', { class: 'lsv-top' }, head, why), h('div', { class: 'lsv-cards' }, ...[...cards.values()].map((c) => c.el)), sceneHint(t('ls.gain.tap'))));

  const steps = list.map((st): SceneStep => {
    const rows = st.rows;
    const down = rows.filter((r) => KEYS.some((k) => moved(r, k) && r.after[k] < r.before[k])).length > rows.length / 2;
    const fatal = (k: Key) => rows.some((r) => moved(r, k) && r.after[k] <= 0);
    // 尽きるゲージは最後に、ゆっくり落とす
    const keys = KEYS.filter((k) => rows.some((r) => moved(r, k))).sort((a, b) => Number(fatal(a)) - Number(fatal(b)));
    const small = rows.length === 1 && keys.length <= 2 && !down;
    const move = (k: Key, fast: boolean) => {
      let up = false;
      let dn = false;
      const ms = fatal(k) ? 900 : 480;
      for (const r of rows) {
        if (!moved(r, k)) continue;
        const c = cards.get(r.id)!.cells[k];
        const a = vitalShown(r.after[k]);
        const b = vitalShown(r.before[k]);
        const rise = a > b;
        up ||= rise;
        dn ||= !rise;
        c.row.style.setProperty('--ms', `${ms}ms`);
        c.row.classList.remove('up', 'down', 'hit');
        void c.row.offsetWidth;
        c.row.classList.add('hit', rise ? 'up' : 'down');
        c.fill.style.clipPath = `inset(0 ${100 - a}% 0 0)`;
        c.trail.style.width = `${a}%`;
        c.row.classList.toggle('low', a < VITAL_LOW);
        c.row.classList.toggle('zero', a <= 0);
        if (r.id === 'hero') { if (fast) c.num.textContent = String(a); else count(c.num, b, a, ms); }
        c.delta.textContent = rise ? `+${a - b}` : r.id === 'hero' || st.lossOf?.includes(k) ? `−${b - a}` : '▼';
        c.v = a;
      }
      if (fast) return;
      if (up) Sound.se('lsUp', { gap: 0 });
      if (dn) Sound.se('lsDown', { gap: 0 });
    };
    const verdict = (fast: boolean) => {
      let low = false;
      let out = false;
      for (const r of rows) {
        const c = cards.get(r.id)!;
        const min = Math.min(...KEYS.map((k) => r.after[k]));
        const dead = min <= 0;
        out ||= dead;
        low ||= min < VITAL_LOW;
        c.el.classList.toggle('danger', min < VITAL_LOW && !dead);
        c.el.classList.toggle('dead', dead);
        setHeadCrop(c.img, r.id, dead ? 'sad' : min < VITAL_LOW ? 'wary' : down ? 'normal' : 'smile', c.aspect);
      }
      if (fast) { if (out) Sound.se('lsCollapse'); return; }
      if (out) { root.classList.add('shake'); Sound.se('lsCollapse'); }
      else if (low && down) Sound.se('lsLow');
    };
    const lowEnd = rows.some((r) => KEYS.some((k) => r.after[k] < VITAL_LOW));
    return {
      enter: () => {
        root.classList.remove('up', 'down', 'shake');
        void root.offsetWidth;
        root.classList.add(down ? 'down' : 'up');
        head.textContent = st.head;
        why.replaceChildren(...(st.why ?? []).map((x) => h('span', null, x)));
        for (const c of cards.values()) { c.note.textContent = ''; for (const k of KEYS) { c.cells[k].delta.textContent = ''; c.cells[k].row.classList.remove('hit', 'up', 'down'); } }
        for (const r of rows) { const c = cards.get(r.id)!; c.note.textContent = r.note ?? ''; }
        if (down) Sound.se('lsWind');
      },
      beats: [
        ...keys.map((k, i): [number, (fast: boolean) => void] => [i === 0 ? (small ? 260 : 620) : fatal(keys[i]) ? 820 : 420, (fast) => move(k, fast)]),
        [keys.some(fatal) ? 940 : 460, verdict],
      ],
      hold: small ? 900 : lowEnd ? 1900 : 1300,
    };
  });
  return playScene(root, steps, { name: 'lsGain' });
}

/** 口にした・食事など、上がる段が 1 つだけの時 */
export const lsShowGain = (head: string, rows: VitalRow[], why?: string[]): Promise<void> => lsShowVitals([{ head, rows, why }]);
