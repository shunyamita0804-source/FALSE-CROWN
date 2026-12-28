/**
 * クラウン・ホールデム（pk、DAY9。docs/pk.md）の画面。卓は pkstage.ts が持ち続け、ここは競技の画面（matchui.ts）との橋渡しと、最終順位だけ。
 */
import { Sound } from '../../audio/audio';
import { buildCtx } from '../../core/runner';
import { rngOf } from '../../core/state';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { PK, type PkMove, type PkState, type PkView } from '../../matches/pk';
import { face } from '../art';
import { h, type Child } from '../dom';
import type { HallHooks } from '../hall';
import type { MatchUi } from '../matchui';
import { PkStage } from './pkstage';
import './pk.css';

/** 会場は歩かない（全部を卓の画面で続ける）。登録は NPC を 1 手ずつ見せる進み方（live）を使うため */
export function pkHall(): HallHooks {
  return { title: () => t('eng.pk.name'), noReady: true, notes: () => [], move: () => {}, ready: () => {}, approach: () => null, talk: () => [] };
}

/** 競技 1 回につき卓は 1 つ。描き直しても持ち続ける */
const stages = new WeakMap<object, PkStage>();
const finals = new WeakSet<object>();

function stageOf(ui: MatchUi): PkStage {
  let s = stages.get(ui.slot);
  if (s) return s;
  const state = () => ui.slot.state as PkState;
  s = new PkStage({
    state, name: (p) => (p === 'hero' ? t('pk.you') : ui.name(p)),
    submit: (m) => ui.submit(m), npc: (p, m) => { ui.npc?.(p, m); },
    think: (p) => PK.ai(PK.view(state(), p), buildCtx(ui.state, p, 'pk', rngOf(ui.state))) as PkMove,
    resetClock: (ms) => { ui.slot.stageLeft = ms ?? PK.stage(state()).time ?? 0; },
    over: () => ui.finished, hint: ui.state.difficulty === 'easy', gender: ui.state.hero.gender,
    corner: { label: t('pks.rules'), run: () => document.querySelector<HTMLButtonElement>('.match .mu-rules')?.click() },
  });
  s.left = () => ui.slot.stageLeft;
  stages.set(ui.slot, s);
  return s;
}

function final(v: PkView, ui: MatchUi): Child {
  const ids = PK.ranking(ui.slot.state as PkState).flat(), first = !finals.has(ui.slot);
  finals.add(ui.slot);
  const name = (p: CharId) => (p === 'hero' ? t('pk.you') : ui.name(p));
  if (first) {
    // 4 位から順に開く音
    ids.forEach((_, i) => setTimeout(() => Sound.se(i === ids.length - 1 ? 'pkxWin' : 'pkxFlip'), 500 + i * 620));
  }
  return h('div', { class: `pk-final${first ? ' fresh' : ''}` }, h('small', null, t('eng.pk.name')), h('h2', null, t('pk.final')),
    h('div', { class: 'pk-finalrows' }, ids.map((p, i) => h('div', { class: `${p === v.me ? 'me' : ''}${i > 1 ? ' low' : ''}`, style: `--d:${500 + (ids.length - 1 - i) * 620}ms` }, h('i', null, String(i + 1)), face(p), h('span', null, name(p)), h('b', null, v.out[p] ? t('pk.final.out', { n: v.out[p]!.hand + 1 }) : t('pk.chips', { n: v.chips[p] })), h('em', null, t(i > 1 ? 'pks.abyss' : 'pks.living'))))),
    h('div', { class: 'pk-finalgo', 'data-done-slot': '1' }));
}

export function renderPk(v: PkView, ui: MatchUi): { main: Child; side?: Child } {
  if (v.phase === 'done') { stages.get(ui.slot)?.destroy(); stages.delete(ui.slot); return { main: final(v, ui) }; }
  const stage = stageOf(ui), here = h('div', { class: 'pk-here' });
  // main に入った後で、競技の画面全体にかぶせる
  queueMicrotask(() => { const m = here.closest<HTMLElement>('.match'); if (m) stage.mount(m); stage.update(v); });
  return { main: here };
}
