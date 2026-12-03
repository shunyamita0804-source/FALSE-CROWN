/**
 * アセンブルパズル（DAY1 試作）の音声付きの説明と、ゲームホールのスクリーンに映す内容（2026-11-29 本人の指示）。
 * - 声は M01 の収録のうち、個人戦・3 ラウンドと食い違わない 3 区間だけを使う（02 基本のルール、03 操作、08 練習）。
 *   01 題名（旧名「ピース・アセンブル」）、04 形式（4 人 3 組・6 ステージ・120 秒）、05 得点（100 点）、06 組のボーナス、07 ヒントは使わない。
 * - 収録に無い決まり（3 ラウンドと制限時間、得点、毎回の途中順位と 3 回の合計で決める優先順位）は字幕と図だけで補う。
 * - 盤面とピースは M01 の部品（PolyBoard）をそのまま使い、置く→回す→完成を自動で実演する。
 * ルールの値は matches/asm.ts（data/day1_proto.json）が正。
 */
import { ASM } from '../matches/asm';
import { M01_DEMO, M01_PRACTICE } from '../matches/m01';
import { rotated, type Cell, type Puzzle } from '../matches/poly';
import { t } from '../i18n/i18n';
import { h } from './dom';
import { PolyBoard } from './polyboard';
import { focus, type VoicedGuide } from './voicetut';

export const ASM_NAME = 'アセンブルパズル';
const asmName = () => t('eng.asm.name');

/**
 * 実演の盤（M01_DEMO と同じ 4×3。A を解の向きにしておき、C だけ 1 回回すと入る）。
 * 解：B（正方形）を (1,0)、C を 1 回回して (2,0)、A を (0,0)。
 */
const DEMO: Puzzle = { ...M01_DEMO, pieces: [rotated(M01_DEMO.pieces[0], 3), M01_DEMO.pieces[1], M01_DEMO.pieces[2]] };
const DEMO_STEPS = { first: { piece: 1, x: 1, y: 0 }, turn: { piece: 2, x: 2, y: 0 }, last: { piece: 0, x: 0, y: 0 } } as const;

const sec = (n: number) => t('asm.secN', { n });

/** 要素が画面から外れるまで、一定の間隔でくり返す（説明のページを進めると止まる） */
function loop(el: HTMLElement, period: number, run: (alive: () => boolean) => void): void {
  let started = false;
  let tries = 0;
  const tick = () => {
    if (!el.isConnected) {
      // まだ画面に付いていない：少し待つ（付かないまま、または外れたら終わり）
      if (started || ++tries > 40) return;
      setTimeout(tick, 100);
      return;
    }
    started = true;
    run(() => el.isConnected);
    setTimeout(tick, period);
  };
  setTimeout(tick, 60);
}

const wait = (ms: number, alive: () => boolean) => new Promise<boolean>((r) => setTimeout(() => r(alive()), ms));

/**
 * 置く→回す→完成 の実演。盤は操作できない（指で触っても動かない）が、「回す」ボタンは本物と同じ見た目。
 * strip があれば、今の段階（置く・回す・完成）を光らせる。
 */
function demoBoard(cell: number, opts: { strip?: boolean; period?: number } = {}): HTMLElement {
  const box = h('div', { class: 'asmv-demo' });
  const strip = opts.strip
    ? h('div', { class: 'asmv-strip' }, (['place', 'turn', 'done'] as const).map((k, i) =>
      [i ? h('span', { class: 'asmv-arrow' }, '→') : null, h('div', { class: 'asmv-stage', 'data-k': k }, h('b', null, String(i + 1)), h('span', null, t(`asmv.${k}`)))]))
    : null;
  const holder = h('div', { class: 'asmv-board' });
  const wrap = h('div', { class: 'asmv-auto' }, strip, holder);
  box.append(wrap);
  const mark = (k: string | null) => { if (strip) focus(strip, k ? `[data-k="${k}"]` : null, 'asmv-on'); };
  loop(box, opts.period ?? 8200, async (alive) => {
    const b = new PolyBoard(DEMO, { cell, trayFit: cell * 1.9, mute: true });
    holder.replaceChildren(b.el);
    mark(null);
    if (!(await wait(700, alive))) return;
    // ① 置く：正方形をそのまま枠へ
    mark('place');
    b.select(DEMO_STEPS.first.piece);
    if (!(await wait(700, alive))) return;
    b.place(DEMO_STEPS.first);
    if (!(await wait(1000, alive))) return;
    // ② 回す：ピースを選んで「回す」ボタンを押すと 90 度回る
    mark('turn');
    b.select(DEMO_STEPS.turn.piece);
    if (!(await wait(600, alive))) return;
    const rot = b.el.querySelector<HTMLElement>('.pb-ctl .btn');
    rot?.classList.add('asmv-press');
    if (!(await wait(450, alive))) return;
    b.rotate();
    b.el.querySelector<HTMLElement>('.pb-ctl .btn')?.classList.add('asmv-press');
    if (!(await wait(700, alive))) return;
    b.place(DEMO_STEPS.turn);
    if (!(await wait(900, alive))) return;
    // ③ 完成：最後のピースで枠がすべて埋まる
    b.select(DEMO_STEPS.last.piece);
    if (!(await wait(500, alive))) return;
    b.place(DEMO_STEPS.last);
    mark('done');
  });
  return box;
}

/** 本番と同じ盤面の、操作できない見本（完成の手前） */
function sampleBoard(cell: number): HTMLElement {
  return new PolyBoard(DEMO, { readonly: true, mute: true, cell, placed: [{ ...DEMO_STEPS.first, rot: 0 }, { ...DEMO_STEPS.last, rot: 0 }] }).el;
}

const fact = (k: string, big: string, small: string) => h('div', { class: 'tg-fact', 'data-f': k }, h('b', null, big), h('small', null, small));

export function asmVoiced(): VoicedGuide {
  const r = ASM.rounds;
  const limits = r.map((x) => x.limitSec);
  return {
    get name() { return asmName(); },
    plainHead: true,
    bg: 'asm',
    steps: [
      {
        // 見出しは名前だけ。最初の説明文と、ピースが枠に収まっていく実演（声：02 基本のルール）
        id: 'basic_rules', title: asmName(),
        build: () => {
          const el = h('div', { class: 'col asmv-intro', style: 'gap:16px;align-items:center' },
            h('div', { class: 'asmv-lead' }, t('asmv.lead')),
            demoBoard(76, { period: 7600 }));
          return { el, cues: [{ at: 0.05, run: () => focus(el, '.pb-tray', 'cgv-hl') }, { at: 0.5, run: () => focus(el, '.pb-board', 'cgv-hl') }] };
        },
      },
      {
        // 回す：「回す」ボタンと実演。置く→回す→完成 の 3 段の図（声：03 操作）
        id: 'controls', title: t('asmv.controls'),
        build: () => {
          const flip = h('div', { class: 'vt-flip asmv-flip' }, mini(L, 2, 3, 'pc0'), h('span', { class: 'tg-arrow' }, '⇄'), mini(L.map(([x, y]) => [1 - x, y] as Cell), 2, 3, 'pc0', 30, 'ng'), h('small', null, t('vt.m01.noflip')));
          const el = h('div', { class: 'row asmv-controls', style: 'gap:22px;align-items:center' }, demoBoard(70, { strip: true }), flip);
          return { el, cues: [{ at: 0.05, run: () => focus(el, '.asmv-strip', 'cgv-hl') }, { at: 0.72, run: () => focus(el, '.asmv-flip', 'cgv-hl') }] };
        },
      },
      {
        // 収録に無い：3 ラウンドと制限時間、計り始め（字幕と図だけ）
        id: 'time', title: t('asmv.time'),
        text: t('asmv.timeText', { a: limits[0], b: limits[1], c: limits[2] }),
        build: () => {
          const el = h('div', { class: 'col', style: 'gap:18px;align-items:center' },
            h('div', { class: 'tg-facts vt-facts' }, limits.map((s, i) => fact(`r${i}`, sec(s), t('tut.asm.round', { n: i + 1 })))),
            h('div', { class: 'asmv-flow' }, h('span', { class: 'asmv-btn' }, t('asm.start')), h('span', { class: 'asmv-arrow' }, '→'), h('b', { class: 'asmv-count' }, '3・2・1'), h('span', { class: 'asmv-arrow' }, '→'), h('span', null, t('asmv.clock'))));
          return { el, cues: [{ at: 0.02, run: () => focus(el, '.tg-fact', 'cgv-hl') }, { at: 0.5, run: () => focus(el, '.asmv-flow', 'cgv-hl') }] };
        },
      },
      {
        // 収録に無い：得点（字幕と図だけ）
        id: 'score', title: t('asmv.score'),
        text: t('asmv.scoreText', { base: ASM.completeBase, n: ASM.perTenthLeft, part: ASM.partialMax }),
        build: () => {
          const chip = (k: string, label: string, v: string) => h('div', { class: 'm01-chip on', 'data-k': k }, h('small', null, label), h('b', null, v));
          const el = h('div', { class: 'col', style: 'gap:16px;align-items:center' },
            h('div', { class: 'm01-score' }, chip('done', t('asm.fDone'), String(ASM.completeBase)), h('span', { class: 'plus' }, '+'), chip('left', t('asmv.leftLabel'), t('asm.fLeft', { n: ASM.perTenthLeft }))),
            h('div', { class: 'm01-score' }, chip('part', t('asm.fPart'), t('asmv.partV', { n: ASM.partialMax }))));
          return { el, cues: [{ at: 0.02, run: () => focus(el, '[data-k="done"]', 'cgv-hl') }, { at: 0.3, run: () => focus(el, '[data-k="left"]', 'cgv-hl') }, { at: 0.65, run: () => focus(el, '[data-k="part"]', 'cgv-hl') }] };
        },
      },
      {
        // 収録に無い：毎回の途中順位と、3 回の合計で決める優先順位（字幕と図だけ）
        id: 'priority', title: t('asmv.prio'),
        text: t('asmv.prioText'),
        build: () => {
          const el = h('div', { class: 'col', style: 'gap:16px;align-items:center' },
            h('div', { class: 'asmv-flow' },
              limits.map((_, i) => [i ? h('span', { class: 'asmv-plus' }, '+') : null, h('div', { class: 'asmv-round', 'data-k': `r${i}` }, h('b', null, t('tut.asm.round', { n: i + 1 })), h('small', null, t('asmv.midRank')))]),
              h('span', { class: 'asmv-arrow' }, '→'),
              h('div', { class: 'asmv-round final', 'data-k': 'final' }, h('b', null, t('asmv.total')), h('small', null, t('asmv.prioShort')))),
            h('div', { class: 'tg-cap', 'data-k': 'tie' }, t('asmv.tieOrder')));
          return { el, cues: [{ at: 0.02, run: () => focus(el, '.asmv-round:not(.final)', 'cgv-hl') }, { at: 0.45, run: () => focus(el, '.asmv-round.final', 'cgv-hl') }, { at: 0.8, run: () => focus(el, '[data-k="tie"]', 'cgv-hl') }] };
        },
      },
      {
        // 練習（声：08）。向きを変えないと入らないピースがある。成績には関係しない
        id: 'practice', title: t('tut.practice'),
        build: () => {
          let solved: () => void = () => undefined;
          const task = new Promise<void>((res) => { solved = res; });
          const b = new PolyBoard(M01_PRACTICE, { cell: 80, onComplete: () => solved() });
          return { el: h('div', { class: 'vt-demo' }, b.el), task, prompt: t('asmv.practice'), final: true, cues: [{ at: 0.05, run: () => focus(b.el, '.pb-slot') }] };
        },
      },
    ],
  };
}

const L: Cell[] = [[0, 0], [0, 1], [0, 2], [1, 2]];
const mini = (cells: Cell[], w: number, hh: number, cls: string, size = 30, mark?: 'ng') =>
  h('div', { class: `tg-mini${mark ? ' ' + mark : ''}`, style: `width:${w * size}px;height:${hh * size}px` },
    cells.map(([x, y]) => h('i', { class: `pb-pc ${cls}`, style: `left:${x * size}px;top:${y * size}px;width:${size}px;height:${size}px;position:absolute` })));

// ---------------- ゲームホールのスクリーン ----------------

/**
 * ゲームホールの大型スクリーン（横 1035×縦 190 の暗い画面）に映す内容。説明の段階 ID ごとに切り替える。
 * 'intro' は導入（進行役の一言）の間、null は説明を閉じた後（題名と見本の盤面）。
 */
export function asmScreen(step: string | null): HTMLElement {
  const title = h('div', { class: 'ws-title' }, h('small', null, t('asmv.screenSub')), h('b', null, asmName()));
  const side = (() => {
    switch (step) {
      case 'controls': return h('div', { class: 'ws-side' }, demoBoard(40, { strip: true }));
      case 'time': return h('div', { class: 'ws-side ws-facts' }, ASM.rounds.map((x, i) => h('div', { class: 'ws-fact' }, h('small', null, t('tut.asm.round', { n: i + 1 })), h('b', null, sec(x.limitSec)))));
      case 'score': return h('div', { class: 'ws-side ws-facts' }, h('div', { class: 'ws-fact' }, h('small', null, t('asm.fDone')), h('b', null, String(ASM.completeBase))), h('span', { class: 'ws-plus' }, '+'), h('div', { class: 'ws-fact' }, h('small', null, t('asmv.leftLabel')), h('b', null, t('asm.fLeft', { n: ASM.perTenthLeft }))));
      case 'priority': return h('div', { class: 'ws-side ws-facts' }, h('div', { class: 'ws-fact' }, h('small', null, t('asmv.screen3')), h('b', null, t('asmv.total'))), h('span', { class: 'ws-plus' }, '→'), h('div', { class: 'ws-fact' }, h('small', null, t('asmv.screenTie')), h('b', null, t('asmv.prioShort'))));
      case 'practice': return h('div', { class: 'ws-side' }, h('b', { class: 'ws-big' }, t('tut.practice')), sampleBoard(40));
      case 'basic_rules': return h('div', { class: 'ws-side' }, demoBoard(40, { period: 7600 }));
      default: return h('div', { class: 'ws-side' }, sampleBoard(40));
    }
  })();
  return h('div', { class: 'ws-asm' }, title, side);
}
