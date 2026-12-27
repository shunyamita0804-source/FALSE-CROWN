/**
 * クラウン・カンパニー（comp、DAY5・8人。docs/comp.md）の画面。
 * 競技の画面の上に、844×390 の台紙を1枚重ねて続ける。進め方は flow.ts、会社の決まりは matches/comp_rule.ts。
 * 主人公のいない試合は、1か月ずつ計算だけで進め、順位の表を見せる。
 */
import { Sound } from '../../../audio/audio';
import { assetUrl } from '../../../assets/registry';
import type { CharId } from '../../../data/characters';
import { monthWord, t } from '../../../i18n/i18n';
import { COMP, compSeg, compMonth, type CompMove, type CompState, type CompView } from '../../../matches/comp';
import * as RL from '../../../matches/comp_rule';
import { faceUrl } from '../../art';
import { closeLayer, h, openLayer, topLayer, type Child, type Layer } from '../../dom';
import type { MatchUi } from '../../matchui';
import { art, closeCtx, line, openCtx, raf, roleName, U, WD, FR, JOB, BO, M8, E8, FX, TB, alive, $ } from './ctx';
import { initBoss } from './boss';
import { initCore } from './core';
import { initCoup } from './coup';
import { initBox } from './box';
import { initCourt } from './court';
import { initDog } from './dog';
import { initEvent } from './event';
import { initFlow } from './flow';
import { initFree } from './free';
import { initGen } from './gen';
import { initJobs } from './jobs';
import { initMeet } from './meet';
import { initMonth } from './month';
import { initOffice } from './office';
import { initReign } from './reign';
import { initStage } from './stage';
import { initTable } from './table';
import { initWorld } from './world';
import './comp.css';
import './skin.css';
import { setRefl } from '../../btnrefl';

const W = 844, H = 390;
const INIT = [initCore, initWorld, initGen, initJobs, initBoss, initDog, initFree, initBox, initCourt, initOffice, initTable, initMeet, initCoup, initMonth, initEvent, initReign, initStage, initFlow];
const RUN = new WeakMap<MatchUi, { under: HTMLElement }>();

export function renderComp(v: CompView, ui: MatchUi): { main: Child } {
  if (v.me === null || !v.players.includes('hero')) return { main: watch(v, ui) };
  let d = RUN.get(ui);
  if (!d) { d = director(ui); RUN.set(ui, d); }
  d.under.replaceChildren();
  return { main: d.under };
}

/** 主人公が出ていない試合：いまの手持ちの順 */
function watch(v: CompView, ui: MatchUi): HTMLElement {
  const P = [...(v.g?.people ?? [])].sort((a, b) => b.gold - a.gold);
  return h('div', { class: 'comp-watch' }, h('h3', null, t('comp.watch.title', { m: monthWord(RL.MON[Math.min(11, compMonth(v.at))]!), n: Math.round(v.g?.co.cash ?? 0) })),
    h('ol', null, P.map((p) => h('li', null, h('img', { src: faceUrl(p.who), alt: '' }), h('span', null, ui.name(p.who)), h('small', null, roleName(p.role)), h('b', null, t('comp.watch.gold', { n: p.gold }))))));
}

/** skin.css が張る絵。どれも本編のほかの画面で使っている物 */
const SKIN: Record<string, string> = {
  navy: 'ui/pk/btn_navy', navy2: 'ui/pk/btn_navy_on', gold: 'ui/pk/btn_gold', gold2: 'ui/pk/btn_gold_on', red: 'ui/pk/btn_red', red2: 'ui/pk/btn_red_on', off: 'ui/pk/btn_off',
  rbtn: 'ui/button/redbtn/ui_redbtn_idle', rbtn2: 'ui/button/redbtn/ui_redbtn_pressed', rbtn0: 'ui/button/redbtn/ui_redbtn_disabled', nbtn: 'ui/button/redbtn/ui_redbtn_navy', nbtn2: 'ui/button/redbtn/ui_redbtn_navy_pressed',
  win: 'ui/panel/window_ornate', plate: 'ui/panel/nameplate', talk: 'ui/talk/window', name: 'ui/talk/name_plate', chip: 'ui/v11/match/cg_round_chip', chip2: 'ui/v11/match/cg_round_chip_now',
  r1: 'ui/v11/common/rank_1', r2: 'ui/v11/common/rank_2', r3: 'ui/v11/common/rank_3', env: 'comp/p_env', ledger: 'cbank/ledger', crown: 'ui/icons/rank', tag: 'ui/v11/match/tag_gold', tag2: 'ui/v11/match/tag_red',
  vgold: 'comp/cut_velvet_gold', vnavy: 'comp/cut_velvet_navy', vred: 'comp/cut_velvet_red',
};
const el = (id: string, hidden = false, tag: 'div' | 'canvas' | 'button' | 'span' | 'b' | 'p' | 'i' | 'img' = 'div', ...kids: Child[]): HTMLElement => {
  const e = h(tag, { id: `cp_${id}`, ...(tag === 'button' ? { type: 'button' } : tag === 'img' ? { alt: '' } : {}) }, ...kids) as HTMLElement; e.hidden = hidden; return e;
};
/** 画面の骨。部品の名前（cp_…）は、見本から移した各ファイルが $('#…') で探す */
const bones = (): HTMLElement => el('st', false, 'div',
  el('cv', false, 'canvas'), el('bg', true), el('shade', true), el('cast', true), el('work', true),
  el('dlg', true, 'div', el('face', false, 'img'), el('box', false, 'div', el('nm', false, 'b'), el('tx', false, 'p'), el('nx', false, 'i', '▼'))),
  el('cmd', true),
  el('top', true, 'div', el('mon', false, 'b'), el('rol', false, 'span'), el('rnk', true), el('clk', false, 'div', h('i', null), h('span', null)),
    Object.assign(el('mc', false, 'div', t('comp.top.cash'), h('b', null)), { className: 'mny' }), Object.assign(el('mg', false, 'div', t('comp.top.gold'), h('b', null)), { className: 'mny' }), el('mb', true), el('blog', false, 'button', t('comp.flow.210'))),
  el('earn', true, 'div', t('comp.top.earn'), h('b', null, '0')), el('slipw', true), el('newsw', true), el('map', true), el('act', true, 'button'), el('act2', true, 'button'), el('evb', true), el('toast'), el('big', true), el('modal', true), el('ff', true, 'button'));

function director(ui: MatchUi): { under: HTMLElement } {
  const st = () => ui.slot.state as CompState, V = () => COMP.view(st(), 'hero') as CompView;
  const under = h('div', { class: 'comp-under', 'data-done-slot': '1' }), stage = bones(), root = h('div', { class: 'comp-root' }, stage);
  let layer: Layer | null = null, dead = false;
  const name = (p: CharId) => (p === 'hero' ? ui.state.hero.name : ui.name(p));
  function fit(): void {
    const cs = getComputedStyle(root), l = parseFloat(cs.paddingLeft) || 0, r = parseFloat(cs.paddingRight) || 0, w = root.clientWidth, hh = root.clientHeight;
    if (!w || !hh) return;
    const k = Math.min(hh / H, (w - l - r) / W);
    const x = l + (w - l - r - W * k) / 2, y = (hh - H * k) / 2, out = { bl: x / k, br: (w - x) / k - W, bt: y / k, bb: (hh - y) / k - H };
    stage.style.transform = `translate(${x}px,${y}px) scale(${k})`;
    // 台紙の外に残った幅。背景と歩く画面は、ここまで広げて端まで見せる（押す物は台紙の中のまま）
    for (const [n, v] of Object.entries(out)) stage.style.setProperty(`--${n}`, `${Math.max(0, v)}px`);
    U.fit?.(k, out.bl, out.br, out.bt, out.bb);
  }
  const ro = new ResizeObserver(fit);
  const io = {
    state: st, view: V,
    /** いまの会社の写し。名前は保存せず、開くたびに入れる */
    load: (): RL.CompG => { const g = structuredClone(st().g!); for (const p of g.people) p.name = name(p.who); return g; },
    pack: (g: RL.CompG): RL.CompG => ({ ...g, people: g.people.map((p) => ({ ...p, name: '' })) }),
    send: (m: CompMove): void => ui.submit(m),
  };
  function close(done: boolean): void {
    if (dead) return;
    dead = true; ro.disconnect(); Sound.stopVoice(); closeCtx(); if (layer) closeLayer(layer);
    if (done) under.querySelector<HTMLButtonElement>('button')?.click();
  }
  queueMicrotask(() => {
    for (const n of ['btn', 'btn1', 'table', 'coin', 'r_meet', 'r_ceo', 'r_out', 'x']) root.style.setProperty(`--cp-${n}`, `url("${art(n)}")`);
    setRefl('comp');
    for (const [n, f] of Object.entries(SKIN)) root.style.setProperty(`--sk-${n}`, `url("${assetUrl(f) ?? ''}")`);
    openCtx(root, ui.state.hero.gender, () => !!layer && topLayer() !== layer);
    layer = openLayer(root, { pausesClock: false, name: 'comp', onKey: (k) => (k === 'a' ? U.key?.() === true : false) });
    for (const f of INIT) f();
    U.sex = ui.state.hero.gender;
    ro.observe(root); fit();
    // 競技の画面が閉じられたら（途中でやめる等）、一緒に閉じる
    const watchOff = () => { if (!under.isConnected) close(false); else raf(watchOff); };
    raf(watchOff);
    if (import.meta.env.VITE_CHANNEL !== 'product') (window as unknown as { __comp?: unknown }).__comp = { line, U, WD, FR, JOB, BO, M8, E8, FX, TB, RL, io, $, alive, compSeg };
    void (U.play(io) as Promise<void>).then(() => { if (alive()) close(true); });
  });
  return { under };
}
