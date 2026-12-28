/**
 * 新しい DAY1：自己紹介の後、ゲームホールでのアセンブルパズルの導入（本人の指示 2026-11-29）。
 * 1. 壇の後ろの大型スクリーンに「アセンブルパズル」と盤面の見本を映し、カメラをスクリーンへ向ける。
 * 2. 進行役の一言（声の途中でタップすると声を止めて次へ。タップしなければ言い終わって自動で次へ）「まず初めに、皆様にはアセンブルパズルに挑戦していただきます。…それでは、ルールをご説明します。」（2026-11-29 本人の収録の声つき）（決まりの説明はここでは読ませない）
 * 3. スクリーンの位置から画面いっぱいへ広がる演出 → 音声付きの説明（asmvoiced.ts。呼び出し側の rulesScreen）。
 *    説明の間、スクリーンは説明の段階に合わせて切り替わる。閉じるとスクリーンへ縮んで戻り、「始める」→ 3・2・1 → 計測開始。
 * 時計とパズルの計測は止まったまま（計測は各ラウンドの「始める」→ カウントダウンの後）。
 */
import { G } from '../app/game';
import { Sound } from '../audio/audio';
import { t } from '../i18n/i18n';
import { asmScreen } from './asmvoiced';
import { matchSub } from './slidekit';
import { closeLayer, h, openLayer, topLayer } from './dom';
import { playStory } from './screens';
import { VT_STEP_EVENT } from './voicetut';
import { screenRect, setScreenProvider } from './worldscreen';
import { assetUrl, availableAssets } from '../assets/registry';
import PROTO from '../data/day1_proto.json';

/** ホールの大型スクリーンの位置（マス。world/maps.ts の main_arena の arena_screen） */
const SCREEN = { x: 8, y: 4 };

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let step: string | null = 'intro';
const onStep = (e: Event) => {
  const d = (e as CustomEvent<{ matchId: string; step: string | null }>).detail;
  if (d?.matchId === 'asm') step = d.step;
};

/** ゲームホールのスクリーンにアセンブルパズルを映し始める（終わりは asmScreenOff） */
export function asmScreenOn(): void {
  step = 'intro';
  window.removeEventListener(VT_STEP_EVENT, onStep);
  window.addEventListener(VT_STEP_EVENT, onStep);
  setScreenProvider('main_arena', () => ({ key: `asm:${step ?? 'after'}`, build: () => asmScreen(step === 'intro' ? null : step) }));
}

export function asmScreenOff(): void {
  window.removeEventListener(VT_STEP_EVENT, onStep);
  setScreenProvider('main_arena', null);
}

export async function asmBriefing(): Promise<void> {
  asmScreenOn();
  G.camFocus = SCREEN;
  await wait(900);
  // 進行役の一言（本人の収録の声と一緒に）。声の途中でタップすると声を止めて次へ、タップしなければ言い終わってから自動で次へ。
  // 声は台詞の画面を閉じる時に必ず止める（題名の演出や説明の画面へ持ち越さない。2026-11-30 本人の指摘）
  await playStory([{ speaker: 'host_observer', text: t('asm.brief1'), voice: introVoice('brief') }]);
  await wait(400);
  await screenZoom(t('asm.zoomTitle'), 'in');
}

/** 説明を閉じた後：画面いっぱいの枠がスクリーンへ縮んで戻る。カメラは主人公へ戻す */
export async function asmBriefingEnd(): Promise<void> {
  await screenZoom(t('asm.zoomTitle'), 'out');
  G.camFocus = null;
  // 試合の画面に切り替わるので、スクリーンの板は片付ける（試合の盤面と取り違えないように）
  asmScreenOff();
}

/** 導入の声（data/day1_proto.json の assembly.introVoice）。ファイルが置かれていなければ undefined（字幕だけ） */
function introVoice(key: 'brief'): { url: string; gain: number } | undefined {
  const v = (PROTO.assembly as unknown as { introVoice?: Record<string, { file: string; gain?: number }> }).introVoice?.[key];
  if (!v || !assetFiles.has(v.file)) return undefined;
  return { url: `${import.meta.env.BASE_URL}assets/${v.file}`, gain: v.gain ?? 1 };
}
const assetFiles = new Set(availableAssets());
/** 題名の演出の後に残している暗い幕（説明の画面が開いたら消す） */
let pending: { shade: HTMLElement; layer: ReturnType<typeof openLayer> } | null = null;

/**
 * 題名の演出の後、次の画面（ルール説明）が開いたのを確かめてから暗い幕を消す（最大 3 秒待つ）。
 * 次の画面を開く直前に呼ぶ（await しない）。
 */
export function releaseZoom(): void {
  const p = pending;
  pending = null;
  if (!p) return;
  const t0 = performance.now();
  const iv = setInterval(() => {
    const top = topLayer();
    const opened = !!top && top !== p.layer;
    if (!opened && performance.now() - t0 < 3000) return;
    clearInterval(iv);
    closeLayer(p.layer);
    p.shade.style.transition = 'background 0.35s ease';
    p.shade.classList.remove('go', 'in');
    p.shade.style.background = 'rgba(4,6,14,0)';
    setTimeout(() => p.shade.remove(), 400);
  }, 50);
}

/**
 * クラウン・マッチの題名の演出に添える 2 行（2026-12-16 本人「全部カタカナ。サブタイトルは～極寒の生存～の形。人数やラウンド数はいらない」）。
 * 上の行は「DAY n　クラウン・マッチ」（決勝は「DAY n　決勝」）、下の行は副題（matchSub。無い競技は出さない）。題名そのものは各競技の t('eng.<id>.name')。
 */
export function mainZoomLabels(day: number, id?: string): { order: string; sub: string; bg?: string } {
  return { order: t(id === 'fin' ? 'zoom.finalOrder' : 'zoom.mainOrder', { day }), sub: id ? matchSub(id) : '', bg: id };
}

/** 題名の演出の前にホールのスクリーンへ映す板（題名の演出と同じ 2 行＋カタカナの題名。tag は一言の煽り） */
export function mainScreenPreview(name: string, labels: { order: string; sub: string }, tag?: string): HTMLElement {
  return h('div', { class: 'ark-screen-preview scr-prev' },
    h('small', null, labels.order),
    h('h1', { style: `--n:${[...name].length}` }, name),
    labels.sub ? h('b', { class: 'scr-prev-sub' }, labels.sub) : null,
    tag ? h('p', null, tag) : null);
}

/**
 * スクリーンと拡大の画面をつなぐ演出（2026-11-29 本人の指示：導入なので、ゆっくり、強調して出す）。
 * in：①スクリーンが光って脈打つ → ②光る枠がゆっくり画面いっぱいへ広がる → ③題名が 1 文字ずつ現れ、金の線と光が走る（題名の声）→ ④しばらく見せる。
 * out：題名が縮みながら、枠がスクリーンへ戻る。
 * 枠は UI の倍率に関係なく画面の座標で動かすため、body に直に置く（操作は層で止める）。
 */
export async function screenZoom(title: string, dir: 'in' | 'out', labels?: { order: string; sub: string; bg?: string }): Promise<void> {
  // 広がる前に、ホールのスクリーンが写って位置が落ち着くのを待つ（説明の直前にスクリーンの中身を差し替えると、まだ写っておらず
  // 画面の上の真ん中から枠が出ていた。12-14 本人「チュートリアルがフルスクリーンから飛び出さず変な所から出る」）
  if (dir === 'in') {
    let last = '';
    for (let i = 0; i < 40; i++) {
      const r = screenRect();
      const key = r ? `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.width)}` : '';
      if (r && key === last) break;
      last = key;
      await wait(60);
    }
  }
  return new Promise((resolve) => {
    const r = screenRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    const small = r ?? { left: vw * 0.39, top: 70, width: vw * 0.22, height: vh * 0.12 };
    const big = { left: vw * 0.04, top: vh * 0.05, width: vw * 0.92, height: vh * 0.88 };
    const place = (el: HTMLElement, q: { left: number; top: number; width: number; height: number }) => Object.assign(el.style, { left: `${q.left}px`, top: `${q.top}px`, width: `${q.width}px`, height: `${q.height}px` });
    // 枠を動かす間は大きさ（width・height）を変えず、広がり切った大きさのまま transform で縮めて見せる。大きさを毎コマ変えると、
    // iPhone のブラウザは画面いっぱいの絵を毎コマ新しく作り、この演出の一瞬だけ絵のメモリが 1.5GB を超えていた（12-28 友達の iPhone で落ちる件）
    const asSmall = `translate(${small.left - big.left}px, ${small.top - big.top}px) scale(${small.width / big.width}, ${small.height / big.height})`;
    // 空白は文字の札にすると詰まって消える（「LASTSURVIVAL」になっていた）ので、詰まらない空白にする
    const letters = [...title].map((c, i) => h('span', { class: 'scr-zoom-ch', style: `--i:${i}` }, c === ' ' ? '\u00a0' : c));
    // 長い題名でも枠からはみ出さないよう、文字数で大きさを決める（CSS の --n）
    const titleEl = h('div', { class: 'scr-zoom-title', style: `--n:${letters.length}` }, ...letters);
    const subText = labels ? labels.sub : t('asm.zoomSub');
    // 題名の後ろに、その競技の説明の画面と同じ会場の絵を暗くして敷く（12-27 本人「仮になっているところ全てデザインする」。前は紺の無地）
    const bg = assetUrl(`backgrounds/tut_bg_${labels ? labels.bg ?? '' : 'asm'}`);
    const art = bg ? h('div', { class: 'scr-zoom-art' }) : null;
    if (art && bg) { const img = new Image(); img.onload = () => { art.style.backgroundImage = `url("${bg}")`; art.classList.add('on'); }; img.src = bg; }
    const frame = h('div', { class: `scr-zoom-frame ${dir}` },
      art,
      h('div', { class: 'scr-zoom-sweep' }),
      h('div', { class: 'scr-zoom-body' },
        h('div', { class: 'scr-zoom-order' }, labels?.order ?? t('asm.zoomOrder')),
        h('div', { class: 'scr-zoom-line' }),
        titleEl,
        h('div', { class: 'scr-zoom-line' }),
        subText ? h('div', { class: 'scr-zoom-sub' }, subText) : null));
    const shade = h('div', { class: `scr-zoom-shade ${dir}` });
    place(frame, dir === 'in' ? small : big);
    document.body.append(shade, frame);
    const layer = openLayer(h('div', { class: 'overlay clear' }), { pausesClock: true, name: 'screenZoom' });
    const finish = () => { frame.remove(); shade.remove(); closeLayer(layer); resolve(); };
    if (dir === 'out') {
      Sound.se('select');
      frame.classList.add('shown');
      requestAnimationFrame(() => requestAnimationFrame(() => { frame.style.transform = asSmall; frame.classList.add('go'); shade.classList.add('go'); }));
      setTimeout(finish, 1000);
      return;
    }
    void (async () => {
      // ① スクリーンが光って脈打つ
      Sound.se('phase');
      frame.classList.add('charge');
      await wait(700);
      // ② ゆっくり広がる
      Sound.se('confirm');
      frame.style.transition = 'none';
      place(frame, big);
      frame.style.transform = asSmall;
      frame.classList.add('go');
      void frame.offsetWidth;
      frame.style.transition = '';
      frame.style.transform = 'none';
      shade.classList.add('go');
      await wait(1500);
      // ③ 題名を 1 文字ずつ。金の線と光が走る
      frame.classList.add('shown');
      Sound.se('gong');
      // ④ 見せる（導入の声は台詞の画面で終わっているので、題名の長さだけ）。副題は 1.3 秒で出そろうので、読む間を約 1.2 秒残す
      await wait(Math.max(subText ? 2500 : 1900, 600 + letters.length * 90));
      // 説明の画面へ切り替える：題名だけ消し、暗い幕は説明の画面が開くまで残す（間にフィールドが一瞬見えてちらつかないように。
      // 本人の指摘 2026-11-30「説明への切り替えがやや不安定」）。幕は releaseZoom() が説明の画面が開いたのを見てから消す
      frame.classList.add('leave');
      await wait(350);
      frame.remove();
      pending = { shade, layer };
      resolve();
    })();
  });
}
