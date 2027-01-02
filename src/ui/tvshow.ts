/**
 * リアリティ番組の画面（決まりは core/tvshow.ts、流れは app/tvshow.ts。2026-12-10 本人「デザイン作ってOK」→ 組み込み）。
 * - 朝の番組：館のスクリーンから画面いっぱいのスタジオへ広がる（12-10 本人OK）。スタジオの引き（4 人。始まりと終わりの一瞬だけ）・
 *   寄り（話す人 1 人だけ）・昨夜の名場面（映像＋視聴者のコメント＋右下の小さなワイプ 1 人）・
 *   人気ランキング（スタジオの大きなモニター。下の順位から 2 回に分けて。話す人は台詞の枠の上に 1 人）。
 *   12-10 夜 本人の実機指摘：4 人そろって大笑いは怖い→引きは 2:2（2 人は笑い・2 人は微笑み）、大笑いは続けない。
 *   誰が話しているか分からない→話す時は 1 人だけ。ワイプは小さく 1 人で右下。ランキングの話者は台詞の枠の上に。
 *   12-11 本人「ミアは笑顔すぎてこわい」：口を大きく開けた大笑いは使わない。12-11 の人物納品で 4 人とも
 *   laugh＝「口を軽く開けた自然な笑顔」（目は開けたまま）に差し替え、smile＝「目元まで笑う微笑み」を足した。
 *   引きの 2:2 は 2 人が laugh・2 人が smile。
 * - 告白部屋：カメラのファインダー越し。番組スタッフの問いに、人を選んで答える。
 * - 合コン：一杯目の品・席替えの盤・「二人きりで話したい人」の札・答えの一斉公開。
 * 絵の部品は public/assets/ui/v11/tv（UI 1210 納品）。画面は 1560×720（論理 px）の舞台を、安全域の中に収まるよう縮めて置く。
 */
import './tvshow.css';
import openingJson from '../data/opening.json';
import { h, openLayer, closeLayer, preloadScene, uiWidth, type Layer } from './dom';
import { bgUrl, face, portraitUrl } from './art';
import { assetUrl } from '../assets/registry';
import { Sound } from '../audio/audio';
import { screenRect } from './worldscreen';
import { oneLineParts } from './lineSeq';
import { lineClip, voiceSource } from '../audio/voice';
import { partsVoice } from './voiceParts';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const STAGE_W = 1560;
const STAGE_H = 720;
const EXTRAS = (openingJson as { extras: Record<string, { name: string }> }).extras;
export const STUDIO_CAST = ['studio_mc', 'studio_artist', 'studio_talent', 'studio_actress'] as const;

const part = (n: string) => assetUrl(`ui/v11/tv/${n}`);
/** 部品の絵を CSS の変数に入れる（無い時は CSS の色の代わりの形で出る） */
const PARTS: Record<string, string> = {
  '--tv-rk-title': 'rk_title_plate', '--tv-rk-row': 'rk_row', '--tv-rk-row1': 'rk_row_1', '--tv-rk-row2': 'rk_row_2', '--tv-rk-row3': 'rk_row_3', '--tv-rk-me': 'rk_row_me',
  '--tv-rk-ring': 'rk_face_ring', '--tv-rk-bar': 'rk_bar_frame', '--tv-rk-fill': 'rk_bar_fill', '--tv-rk-flash': 'rk_new_flash',
  '--tv-wipe': 'wipe_frame', '--tv-telop': 'telop_bar', '--tv-cf-telop': 'cf_telop', '--tv-rec-frame': 'rec_frame',
  '--tv-cm-panel': 'cm_panel', '--tv-cm-bubble': 'cm_bubble', '--tv-cm-hot': 'cm_bubble_hot',
  '--tv-gk-board': 'gk_table', '--tv-gk-slot': 'gk_seat_slot', '--tv-gk-slot-me': 'gk_seat_slot_me', '--tv-gk-slot-sel': 'gk_seat_slot_sel',
  '--tv-gk-card': 'gk_choice_card', '--tv-gk-card-on': 'gk_choice_card_pressed', '--tv-gk-card-off': 'gk_choice_card_disabled', '--tv-gk-spark': 'gk_toast_spark',
};
function applyParts(el: HTMLElement): void {
  for (const [k, n] of Object.entries(PARTS)) { const u = part(n); if (u) el.style.setProperty(k, `url("${u}")`); }
}
const img = (n: string, cls = '') => { const u = part(n); return u ? h('img', { class: cls, src: u, alt: '', draggable: false }) : h('i', { class: `${cls} tv-noimg` }); };

export interface Line { who: string; name: string; text: string; expr?: string }
export interface RankRowView { id: string; name: string; votes: number; rank: number; move: 'up' | 'down' | 'same' | 'new'; me: boolean }
/** メダルの順位の行（同じ枚数は同じ順位。tag は「奈落」など名前の横の小さな札） */
export interface MedalRowView { id: string; name: string; medals: number; rank: number; move: 'up' | 'down' | 'same' | 'new'; me: boolean; tag?: string }
/**
 * 名場面の映像。bgSrc は背景の絵の URL（部屋の絵を切り出す時。bg より先）。
 * cam は館の固定カメラの映像（暗視の画面・カメラの番号と時刻・コメントは出演者の頭の上の吹き出し。shadow は人影だけ）
 */
export interface ClipView {
  bg: string; bgSrc?: string; bgPos?: string; cast: { id: string; expr?: string }[]; telop: string; rec?: boolean; dim?: boolean;
  cam?: { id: string; time: string; shadow?: boolean };
  comments: { text: string; hot?: boolean }[];
  /** 画面を右から左へ流れる視聴者のコメント（12-10 本人「視聴者の一言がばーって流れてて」） */
  flow?: string[];
}
/** 抜粋して読むお便り（ペンネーム・視聴者の型・本文） */
export interface LetterView { pen: string; tag: string; type: string; text: string }

export const studioName = (id: string): string => EXTRAS[id]?.name ?? id;

/** 話している人の表情に合わせた、ワイプの中の進行役の反応（大笑いはさせず、微笑みにとどめる） */
const REACT: Record<string, string> = { laugh: 'smile', surprise: 'surprise', swoon: 'smile', cringe: 'cringe', think: 'normal', normal: 'normal' };
/** 引きの 2:2（笑う 2 人の組）。日や場面で入れ替える */
const PAIRS: [string, string][] = [['studio_mc', 'studio_talent'], ['studio_artist', 'studio_actress'], ['studio_mc', 'studio_actress'], ['studio_artist', 'studio_talent']];

/** 舞台（1560×720）を、安全域の中に収まる大きさにする */
function fitStage(ov: HTMLElement, stage: HTMLElement): void {
  const cs = getComputedStyle(ov);
  const px = (v: string) => parseFloat(cs.getPropertyValue(v)) || 0;
  const w = uiWidth() - px('--safe-left') - px('--safe-right');
  const hgt = ov.clientHeight || STAGE_H;
  const k = Math.min(1, w / STAGE_W, (hgt - px('--safe-top') - px('--safe-bottom')) / STAGE_H);
  stage.style.transform = `translate(-50%, -50%) scale(${k})`;
  // 舞台の外（ノッチの横など）の余り。背景は画面いっぱいに敷くので、スタジオのモニターの文字もその倍率に合わせる
  const fw = uiWidth() / k, fh = hgt / k;
  stage.style.setProperty('--tv-ks', String(Math.max(fw / STAGE_W, fh / (STAGE_W * 9 / 16))));
  stage.style.setProperty('--tv-ox', `${Math.max(0, (fw - STAGE_W) / 2)}px`);
  stage.style.setProperty('--tv-oy', `${Math.max(0, (fh - STAGE_H) / 2)}px`);
}

/** 押すと進む待ち。飛ばした後は待たない */
function waiter(root: HTMLElement) {
  let next: (() => void) | null = null;
  let skipped = false;
  root.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('.tv-skip, .tv-pick, button')) return;
    next?.();
  });
  return {
    get skipped() { return skipped; },
    skip() { skipped = true; next?.(); },
    async tap(): Promise<void> {
      if (skipped) return;
      root.classList.add('tv-wait');
      await new Promise<void>((r) => { next = () => { next = null; Sound.se('click'); r(); }; });
      root.classList.remove('tv-wait');
    },
    async pause(ms: number): Promise<void> {
      if (skipped) return;
      // 時間で進んだ時は、その後の待ち（次の台詞）の「押したら進む」を消さない
      await new Promise<void>((r) => { const mine = () => { next = null; r(); }; next = mine; setTimeout(() => { if (next === mine) mine(); }, ms); });
    },
  };
}

// ======================================================================
// 朝の番組
// ======================================================================

export interface Studio {
  readonly skipped: boolean;
  /** end：締め（話し終えてから引き）。始まりは引きを一瞬見せてから話す人の寄り */
  wide(lines: Line[], end?: boolean): Promise<void>;
  talk(lines: Line[]): Promise<void>;
  clip(c: ClipView, lines: Line[]): Promise<void>;
  rankOpen(title: string, rows: RankRowView[], votesText: (n: number) => string): void;
  rankShow(ranks: number[]): void;
  rankReveal(ranks: number[], gap?: number, big?: boolean): Promise<void>;
  rankSay(lines: Line[]): Promise<void>;
  /** メダルの順位（2026-12-16）：人気ランキングと同じモニターに 2 列で全員を並べ、下の順位から短い間隔で出す。1 位の行だけ大きく */
  medalBoard(title: string, rows: MedalRowView[], medalsText: (n: number) => string): Promise<void>;
  /** 視聴者の声のコーナー：お便りを画面に出し、読む人と反応する人が話す */
  letter(card: LetterView, lines: Line[], flow?: string[]): Promise<void>;
  /** 流れるコメントを始める（null で止める）。burst は一度にまとめて流す（一位の発表など） */
  flow(texts: string[] | null, burst?: boolean): void;
  /** CM：画面を館のスクリーンへ縮め、ms の間フィールド（スクリーンの前の皆）を見せてから戻る。時計はその間だけ動く */
  cm(ms: number, onField?: () => void): Promise<void>;
  close(): Promise<void>;
}

export async function openStudio(opts: { onair: string; skip: string; fromScreen?: boolean }): Promise<Studio> {
  // ランキングの音は初めて鳴らす時に取り寄せると最初の 1 行が鳴らないことがあるので、番組の始まりに取り寄せておく
  Sound.preload(['rank', 'rankTop']);
  await preloadScene([
    bgUrl('studio_wide'), bgUrl('studio_close'), bgUrl('studio_monitor'),
    ...STUDIO_CAST.flatMap((id) => ['normal', 'smile', 'laugh', 'surprise', 'swoon', 'cringe', 'think'].map((e) => portraitUrl(id, e))),
    ...Object.values(PARTS).map(part),
  ]);
  // 館のスクリーンから広がる間も、スタジオが映っているようにする（前は広がり切るまで真っ暗）
  const bg = h('div', { class: 'tv-bg', style: bgUrl('studio_wide') ? `background-image:url("${bgUrl('studio_wide')}")` : '' });
  const stage = h('div', { class: 'tv-stage' });
  const telName = h('div', { class: 'tv-tel-name' });
  const telText = h('div', { class: 'tv-tel-text' });
  const telop = h('div', { class: 'tv-telop' }, telName, telText, h('div', { class: 'tv-tel-next' }, '▼'));
  const onair = h('div', { class: 'tv-onair' }, img('onair_dot_on', 'tv-dot on'), img('onair_dot_off', 'tv-dot off'), h('span', null, opts.onair));
  const skipBtn = h('button', { class: 'tv-skip', type: 'button' }, opts.skip);
  // 引き：4 人が並ぶ
  const wideRow = h('div', { class: 'tv-wide' }, ...STUDIO_CAST.map((id) => h('div', { class: 'tv-wide-p', 'data-id': id })));
  // 寄り：話す人の大きな絵
  const bigBust = h('div', { class: 'tv-big' });
  // ワイプ（小さく 1 人、右下。名場面の時だけ）
  const wipe = h('div', { class: 'tv-wipe' }, h('div', { class: 'tv-wipe-in' }), h('span', { class: 'tv-wipe-name' }));
  // ランキングの時の話す人（台詞の枠の上に立つ）
  const rkSpeaker = h('div', { class: 'tv-rk-sp' });
  // 名場面
  const clipBg = h('div', { class: 'tv-clip-bg' });
  const clipCast = h('div', { class: 'tv-clip-cast' });
  const clipTelop = h('div', { class: 'tv-clip-telop' });
  const recMark = h('div', { class: 'tv-clip-rec' }, h('i'), 'REC');
  const camMark = h('div', { class: 'tv-clip-cam' });
  const clipBubbles = h('div', { class: 'tv-clip-bubbles' });
  const clip = h('div', { class: 'tv-clip' }, clipBg, clipCast, clipBubbles, recMark, camMark, clipTelop);
  // 流れるコメント（舞台の上の方を右から左へ）
  const flowEl = h('div', { class: 'tv-flow' });
  // お便り（視聴者の声のコーナー）
  const ltTag = h('span', { class: 'tv-lt-tag' });
  const ltPen = h('span', { class: 'tv-lt-pen' });
  const ltText = h('div', { class: 'tv-lt-text' });
  const letterCard = h('div', { class: 'tv-lt' }, h('div', { class: 'tv-lt-head' }, ltTag, ltPen), ltText);
  const cmList = h('div', { class: 'tv-cm-list' });
  const comments = h('div', { class: 'tv-cm' }, h('div', { class: 'tv-cm-head' }, '視聴者の声'), cmList);
  // ランキング
  const rkTitle = h('div', { class: 'tv-rk-title' });
  const rkRows = h('div', { class: 'tv-rk-rows' });
  const rank = h('div', { class: 'tv-rk' }, rkTitle, rkRows);
  const mon = h('div', { class: 'tv-mon' }, h('b', null, 'FALSE CROWN'), h('span', null, opts.onair));
  stage.append(mon, wideRow, bigBust, clip, comments, letterCard, rank, rkSpeaker, wipe, flowEl, onair, telop);
  const root = h('div', { class: 'overlay solid tv-ov mode-wide' }, bg, stage, skipBtn);
  applyParts(root);
  const W = waiter(root);
  skipBtn.addEventListener('click', () => W.skip());
  const layer: Layer = openLayer(root, { pausesClock: true, name: 'tvshow', onCancel: () => W.skip(), onKey: (k) => (k === 'a' ? (root.click(), true) : false) });
  const fit = () => fitStage(root, stage);
  fit();
  window.addEventListener('resize', fit);
  // 館のスクリーンから広がる
  const r = opts.fromScreen ? screenRect() : null;
  if (r) {
    const vw = window.innerWidth, vh = window.innerHeight;
    const ins = `inset(${(r.top / vh) * 100}% ${(1 - (r.left + r.width) / vw) * 100}% ${(1 - (r.top + r.height) / vh) * 100}% ${(r.left / vw) * 100}%)`;
    root.style.clipPath = ins;
    await sleep(60);
    root.classList.add('tv-grow');
    root.style.clipPath = 'inset(0% 0% 0% 0%)';
    await sleep(700);
  }

  // ---- 流れるコメント ----
  let flowTimer = 0;
  const laneAt: number[] = [0, 0, 0, 0, 0, 0];
  /** 流す高さ（舞台の px）：名場面は上の方 6 本、館のカメラは人の頭の上の吹き出しを避けて下寄り 4 本、お便りは札の下 3 本 */
  let lanes = { top: 92, n: 6 };
  const spawnFlow = (text: string, hot = false) => {
    const now = performance.now();
    // いちばん前に流した時間が古いレーンへ（同じ高さに続けて重ねない）
    let lane = 0;
    for (let i = 1; i < lanes.n; i++) if (laneAt[i] < laneAt[lane]) lane = i;
    laneAt[lane] = now + (Math.random() * 300);
    const dur = 7.2 + Math.random() * 1.6;
    const el = h('span', { class: `tv-fl${hot ? ' hot' : ''}`, style: `top:${lanes.top + lane * 50}px;--d:${dur.toFixed(2)}s` }, text);
    el.addEventListener('animationend', () => el.remove());
    flowEl.append(el);
    while (flowEl.children.length > 16) flowEl.firstElementChild?.remove();
  };
  const flowStop = () => { if (flowTimer) window.clearTimeout(flowTimer); flowTimer = 0; };
  const flowStart = (texts: string[] | null, burst = false) => {
    if (burst) { lanes = { top: 92, n: 6 }; (texts ?? []).forEach((t, i) => window.setTimeout(() => spawnFlow(t, i % 3 === 0), i * 170)); return; }
    flowStop();
    // 前の場面のコメントは消す（お便りの札の上に残らないように）
    flowEl.replaceChildren();
    laneAt.fill(0);
    if (!texts?.length) return;
    let k = 0;
    const step = () => {
      spawnFlow(texts[k % texts.length], k % 5 === 2);
      k++;
      // 1 周目は詰めて、2 周目からはゆっくり（同じ文が目立たないように）
      flowTimer = window.setTimeout(step, (k < texts.length ? 520 : 1500) + Math.random() * 380);
    };
    step();
  };

  const setMode = (m: 'wide' | 'talk' | 'clip' | 'rank' | 'letter', bgName: string) => {
    root.className = root.className.replace(/\bmode-\w+/, `mode-${m}`);
    const u = bgUrl(bgName);
    const css = u ? `url("${u}")` : 'none';
    bg.style.backgroundImage = css;
  };
  const setTelop = (l: Line) => {
    telName.textContent = l.name;
    telName.style.display = l.name ? '' : 'none';
    telText.textContent = l.text;
    telop.classList.toggle('narr', !l.name);
    telop.classList.add('on');
  };
  /** 笑いは続けない（前の台詞が笑いなら、次は微笑みにする） */
  let lastLaugh = false;
  const exprOf = (l: Line): string => {
    const e = l.expr ?? 'normal';
    if (e !== 'laugh') { lastLaugh = false; return e; }
    if (lastLaugh) { lastLaugh = false; return 'smile'; }
    lastLaugh = true;
    return 'laugh';
  };
  let pairN = 0;
  const setWipe = (id: string | null, expr = 'normal', talking = false) => {
    const w = wipe;
    w.classList.toggle('on', !!id);
    w.classList.toggle('talking', talking);
    if (!id) return;
    (w.firstChild as HTMLElement).style.backgroundImage = `url("${portraitUrl(id, expr)}")`;
    (w.lastChild as HTMLElement).textContent = studioName(id);
  };
  const isStudio = (id: string) => (STUDIO_CAST as readonly string[]).includes(id);
  /** ワイプ：話している出演者 1 人。スタジオの人でない時は進行役の反応 */
  const wipeFor = (l: Line) => {
    const e = exprOf(l);
    if (isStudio(l.who)) setWipe(l.who, e, true);
    else setWipe('studio_mc', REACT[e] ?? 'normal');
  };
  /** 寄り：話す人だけを大きく */
  const closeUp = (l: Line) => {
    bigBust.style.backgroundImage = `url("${portraitUrl(l.who, exprOf(l))}")`;
  };
  /** 引き：4 人。2 人は笑い、2 人は微笑み（話し出す前・締めの後の一瞬） */
  const wideShot = async (ms: number) => {
    flowStop();
    setMode('wide', 'studio_wide');
    setWipe(null);
    telop.classList.remove('on');
    const pair = PAIRS[pairN++ % PAIRS.length];
    for (const el of wideRow.children as HTMLCollectionOf<HTMLElement>) {
      el.style.backgroundImage = `url("${portraitUrl(el.dataset.id!, pair.includes(el.dataset.id!) ? 'laugh' : 'smile')}")`;
    }
    await W.pause(ms);
  };
  const say = async (lines: Line[], each: (l: Line) => void) => {
    for (const l of lines) {
      if (W.skipped) return;
      each(l);
      setTelop(l);
      // 1 行に収まらない台詞は、文の区切りで 1 行ずつ（2026-12-21 通しの確認：「…発表しま／す！」と 2 行に折れていた。台詞は 1 つの箱に 1 文の決まり）
      await new Promise((r) => requestAnimationFrame(r));
      const parts = oneLineParts(l.text, telText);
      // 録ってある進行の台詞は声も鳴らす（2027-01-02 本人「テレビのいくつかのセリフも」）。押せばその文の声へ、待てば声に合わせて字幕が替わる
      const clip = isStudio(l.who) ? lineClip(l.who, voiceSource(l.text) ?? l.text) : null;
      let k = 0;
      const pv = clip && partsVoice(clip, { parts: () => parts, index: () => k, show: (i) => { k = i; telText.textContent = parts[i]; } });
      pv?.start();
      for (;;) {
        await W.tap();
        if (W.skipped || k + 1 >= parts.length) break;
        telText.textContent = parts[++k];
        if (pv) { Sound.stopVoice(); pv.jump(); }
      }
      pv?.end();
      if (clip) Sound.stopVoice();
      if (W.skipped) return;
    }
  };

  const api: Studio = {
    get skipped() { return W.skipped; },
    async wide(lines, end = false) {
      // 始まり：引きを一瞬見せてから、話す人の寄りへ。終わり：話し終えてから引きで締める
      if (!end) { pairN = lines.length + (lines[0]?.text.length ?? 0); await wideShot(1600); }
      await api.talk(lines);
      if (end) await wideShot(1400);
    },
    async talk(lines) {
      flowStop();
      setMode('talk', 'studio_close');
      setWipe(null);
      await say(lines, closeUp);
    },
    async clip(c, lines) {
      setMode('clip', 'studio_close');
      const u = c.bgSrc ?? bgUrl(c.bg);
      clipBg.style.backgroundImage = u ? `url("${u}")` : 'none';
      clipBg.style.backgroundPosition = c.bgPos ?? '';
      clip.classList.toggle('rec', !!c.rec && !c.cam);
      clip.classList.toggle('dim', !!c.dim);
      clip.classList.toggle('cam', !!c.cam);
      clip.classList.toggle('shadow', !!c.cam?.shadow);
      camMark.replaceChildren(...(c.cam ? [h('b', null, `CAM ${c.cam.id}`), h('span', null, c.cam.time)] : []));
      const people = c.cast.map((p) => h('div', { class: 'tv-clip-p', style: `background-image:url("${portraitUrl(p.id, p.expr ?? 'normal')}")` }));
      // 人影だけの映像（顔は映っていない）
      if (c.cam?.shadow) people.push(h('div', { class: 'tv-clip-p tv-clip-ghost' }));
      clipCast.replaceChildren(...people);
      clipBubbles.replaceChildren();
      clipCast.dataset.n = String(people.length);
      clipTelop.textContent = c.telop;
      clipTelop.style.display = c.telop ? '' : 'none';
      cmList.replaceChildren();
      telop.classList.remove('on');
      setWipe(null);
      lanes = c.cam ? { top: 300, n: 3 } : { top: 92, n: 6 };
      flowStart(c.flow ?? null);
      // コメントは間をあけて入る（見えるのは 3 件。右下にワイプを置くので欄を短くした）。カメラの映像は、出演者の頭の上の吹き出しに順に出す（12-10 本人）
      let k = 0;
      const feed = window.setInterval(() => {
        if (k >= c.comments.length) { window.clearInterval(feed); return; }
        const cm = c.comments[k];
        if (c.cam && people.length) {
          // 吹き出しは人の絵の外の層に置く（人の絵には暗視の色を掛けているので、子にすると吹き出しまで色が変わる）
          const i = k % people.length, p = people[i];
          clipBubbles.querySelector(`[data-i="${i}"]`)?.remove();
          const b = h('div', { class: `tv-head-b${cm.hot ? ' hot' : ''}`, 'data-i': String(i), style: `left:${p.offsetLeft + p.offsetWidth / 2}px;top:${p.offsetTop - 74}px` }, h('span', null, cm.text));
          clipBubbles.append(b);
        }
        k++;
      }, c.cam ? 1100 : 650);
      clip.classList.remove('in');
      void clip.offsetWidth;
      clip.classList.add('in');
      Sound.se('phase', { volume: 0.4 });
      await W.pause(900);
      await say(lines, (l) => wipeFor(l));
      window.clearInterval(feed);
    },
    async letter(card, lines, flow) {
      setMode('letter', 'studio_close');
      setWipe(null);
      ltTag.textContent = card.tag;
      ltTag.dataset.type = card.type;
      ltPen.textContent = card.pen;
      ltText.textContent = card.text;
      letterCard.classList.remove('in');
      void letterCard.offsetWidth;
      letterCard.classList.add('in');
      lanes = { top: 402, n: 3 };
      flowStart(flow ?? null);
      Sound.se('tick', { volume: 0.45 });
      await say(lines, (l) => {
        const e = exprOf(l);
        rkSpeaker.style.backgroundImage = `url("${portraitUrl(isStudio(l.who) ? l.who : 'studio_mc', isStudio(l.who) ? e : REACT[e] ?? 'normal')}")`;
        rkSpeaker.classList.add('on');
      });
    },
    flow(texts, burst = false) { flowStart(texts, burst); },
    async cm(ms, onField) {
      if (W.skipped) return;
      const r = screenRect();
      if (!r) return;
      flowStop();
      telop.classList.remove('on');
      const vw = window.innerWidth, vh = window.innerHeight;
      root.classList.add('tv-grow');
      root.style.clipPath = `inset(${(r.top / vh) * 100}% ${(1 - (r.left + r.width) / vw) * 100}% ${(1 - (r.top + r.height) / vh) * 100}% ${(r.left / vw) * 100}%)`;
      await sleep(680);
      // 縮んでいる間に「番組を飛ばす」を押した：CM（最大 8 秒）を待たせない
      if (W.skipped) { root.style.clipPath = 'inset(0% 0% 0% 0%)'; return; }
      // 縮みきったら隠す（スクリーンの板に CM が映っている）。その間だけ時計と NPC を動かす（頭の上の吹き出しが出る）
      root.style.visibility = 'hidden';
      layer.pausesClock = false;
      onField?.();
      await sleep(ms);
      layer.pausesClock = true;
      const r2 = screenRect() ?? r;
      root.style.clipPath = `inset(${(r2.top / vh) * 100}% ${(1 - (r2.left + r2.width) / vw) * 100}% ${(1 - (r2.top + r2.height) / vh) * 100}% ${(r2.left / vw) * 100}%)`;
      root.style.visibility = '';
      await sleep(40);
      root.style.clipPath = 'inset(0% 0% 0% 0%)';
      await sleep(700);
    },
    rankOpen(title, rows, votesText) {
      flowStop();
      setMode('rank', 'studio_monitor');
      rkRows.classList.remove('md');
      rkTitle.textContent = title;
      const max = Math.max(1, ...rows.map((x) => x.votes));
      rkRows.replaceChildren(...rows.map((x) => {
        const cls = x.me ? 'me' : x.rank <= 3 ? `r${x.rank}` : '';
        return h('div', { class: `tv-row ${cls}`, 'data-rank': String(x.rank), style: `--w:${Math.max(0.04, x.votes / max).toFixed(3)}` },
          h('span', { class: `tv-rank${x.rank <= 3 ? ` c${x.rank}` : ''}` }, String(x.rank)),
          h('span', { class: 'tv-ring' }, face(x.id, 'tv-face')),
          h('span', { class: 'tv-name' }, x.name),
          h('span', { class: 'tv-bar' }, h('i')),
          h('span', { class: 'tv-votes' }, votesText(x.votes)),
          x.move === 'new' ? h('span', { class: 'tv-new' }, 'NEW') : img(x.move === 'up' ? 'rk_up' : x.move === 'down' ? 'rk_down' : 'rk_same', 'tv-move'),
          h('i', { class: 'tv-flash' }));
      }));
      setWipe(null);
      rkSpeaker.classList.remove('on');
      telop.classList.remove('on');
    },
    async medalBoard(title, rows, medalsText) {
      // ランキングの「おめでとう」が順位の表の上を流れ続けないように、残っているコメントも消す
      flowStop();
      flowEl.replaceChildren();
      setMode('rank', 'studio_monitor');
      rkTitle.textContent = title;
      rkRows.classList.add('md');
      rkRows.style.setProperty('--md-rows', String(Math.ceil(rows.length / 2)));
      const els = rows.map((x, i) => {
        const cls = x.me ? 'me' : x.rank <= 3 ? `r${x.rank}` : '';
        return h('div', { class: `tv-row ${cls}`, 'data-i': String(i) },
          h('span', { class: `tv-rank${x.rank <= 3 ? ` c${x.rank}` : ''}` }, String(x.rank)),
          h('span', { class: 'tv-ring' }, face(x.id, 'tv-face')),
          h('span', { class: 'tv-name' }, x.name, x.tag ? h('small', { class: 'tv-md-tag' }, x.tag) : null),
          h('span', { class: 'tv-votes' }, medalsText(x.medals)),
          x.move === 'new' ? h('span', { class: 'tv-new' }, 'NEW') : img(x.move === 'up' ? 'rk_up' : x.move === 'down' ? 'rk_down' : 'rk_same', 'tv-move'),
          h('i', { class: 'tv-flash' }));
      });
      rkRows.replaceChildren(...els);
      setWipe(null);
      rkSpeaker.classList.remove('on');
      telop.classList.remove('on');
      // 下の順位からまとめて流すように出す（人気ランキングより速く。1 位だけ「ジャジャーン！」）
      for (let i = els.length - 1; i >= 0; i--) {
        const el = els[i];
        el.classList.add('lit');
        const top = rows[i].rank === 1;
        if (top) el.classList.add('big');
        if (top || i % 2 === 0) Sound.se(top ? 'rankTop' : 'rank', { volume: top ? 0.6 : 0.4 });
        await W.pause(top ? 900 : 230);
      }
    },
    rankShow(ranks) {
      for (const el of rkRows.children as HTMLCollectionOf<HTMLElement>) {
        const n = Number(el.dataset.rank);
        el.classList.toggle('shown', ranks.includes(n));
        el.classList.remove('out', 'lit');
        el.style.display = ranks.includes(n) ? '' : 'none';
      }
    },
    async rankReveal(ranks, gap = 820, big = false) {
      // 1 人ずつ、行が出るたびに「ジャン！」。一位は「ジャジャーン！」（12-11 本人「ランキングは1人ずつSE出すのは？」。
      // 前は音が 0.02 秒の tick で、ほとんど聞こえず全員まとめて出たように見えていた）
      rkSpeaker.classList.remove('on');
      telop.classList.remove('on');
      for (const n of ranks) {
        const el = rkRows.querySelector<HTMLElement>(`.tv-row[data-rank="${n}"]`);
        if (!el) continue;
        el.style.display = '';
        el.classList.add('lit');
        if (big) el.classList.add('big');
        Sound.se(big ? 'rankTop' : 'rank', { volume: big ? 0.7 : n <= 3 ? 0.6 : 0.5 });
        await W.pause(big ? 1600 : n <= 3 ? gap + 200 : gap);
      }
    },
    async rankSay(lines) {
      await say(lines, (l) => {
        const e = exprOf(l);
        rkSpeaker.style.backgroundImage = `url("${portraitUrl(isStudio(l.who) ? l.who : 'studio_mc', isStudio(l.who) ? e : REACT[e] ?? 'normal')}")`;
        rkSpeaker.classList.add('on');
      });
    },
    async close() {
      flowStop();
      window.removeEventListener('resize', fit);
      root.classList.add('tv-end');
      await sleep(260);
      closeLayer(layer);
    },
  };
  return api;
}

// ======================================================================
// 告白部屋
// ======================================================================

export interface PickOpt { value: string; label: string; face?: string }
export interface Confession {
  say(name: string, text: string, expr?: string): Promise<void>;
  pick(q: string, staff: string, opts: PickOpt[], cols?: number): Promise<string>;
  close(): Promise<void>;
}

/**
 * 告白部屋。abyss は奈落棟の奥の古い物置を急ごしらえした告白部屋（12-10 本人。絵は建物 1210 v1 の abyss_confession_room）。
 * 入る時は、入口から見た部屋全体（*_wide）を一瞬だけ出してから、カメラの目線（正面の椅子）に切り替える
 */
export async function openConfession(heroId: string, expr = 'normal', abyss = false): Promise<Confession> {
  const bgName = abyss && bgUrl('abyss_confession_room') ? 'abyss_confession_room' : 'confession_room';
  const wideUrl = bgUrl(`${bgName}_wide`);
  await preloadScene([bgUrl(bgName), wideUrl, part('rec_frame'), part('cf_telop'), portraitUrl(heroId, expr)]);
  const stage = h('div', { class: 'tv-stage' });
  const bg = h('div', { class: 'tv-bg' });
  const person = h('div', { class: 'cf-person' });
  const tName = h('div', { class: 'tv-tel-name' });
  const tText = h('div', { class: 'tv-tel-text' });
  const tel = h('div', { class: 'cf-telop' }, tName, tText, h('div', { class: 'tv-tel-next' }, '▼'));
  const time = h('span', { class: 'cf-time' }, '00:00:00');
  const rec = h('div', { class: 'cf-rec' }, img('rec_dot_on', 'cf-dot on'), img('rec_dot_off', 'cf-dot off'), h('b', null, 'REC'), time);
  const batt = h('div', { class: 'cf-batt' }, h('i'), h('span', null, 'STBY ▸ REC'));
  const picks = h('div', { class: 'cf-picks' });
  stage.append(person, h('div', { class: 'cf-frame' }), rec, batt, picks, tel);
  let wide: HTMLElement | null = null;
  if (wideUrl) {
    // 入口からの全景：1.2 秒見せて、0.45 秒で消える（全景の間に触っても、後ろの最初の台詞は進めない）
    wide = h('div', { class: 'cf-wide', style: `background-image:url("${wideUrl}")` });
    wide.addEventListener('click', (e) => e.stopPropagation());
    window.setTimeout(() => wide?.classList.add('out'), 1200);
    window.setTimeout(() => wide?.remove(), 1700);
  }
  const root = h('div', { class: `overlay solid tv-ov cf-ov${abyss ? ' abyss' : ''}` }, bg, stage, wide);
  applyParts(root);
  const u = bgUrl(bgName);
  if (u) { bg.style.backgroundImage = `url("${u}")`; }
  person.style.backgroundImage = `url("${portraitUrl(heroId, expr)}")`;
  const W = waiter(root);
  const layer = openLayer(root, { pausesClock: true, name: 'confession', onKey: (k) => (k === 'a' ? (root.click(), true) : false) });
  const fit = () => fitStage(root, stage);
  fit();
  window.addEventListener('resize', fit);
  const t0 = Date.now();
  const tick = window.setInterval(() => {
    const sec = Math.floor((Date.now() - t0) / 1000);
    time.textContent = `00:${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
  }, 500);
  const setTel = (name: string, text: string) => { tName.textContent = name; tName.style.display = name ? '' : 'none'; tText.textContent = text; tel.classList.toggle('narr', !name); };
  return {
    async say(name, text, e) {
      if (e) person.style.backgroundImage = `url("${portraitUrl(heroId, e)}")`;
      setTel(name, text);
      picks.replaceChildren();
      await W.tap();
    },
    pick(q, staff, opts, cols = 3) {
      setTel(staff, q);
      tel.classList.add('ask');
      return new Promise<string>((res) => {
        picks.style.setProperty('--cols', String(Math.min(cols, opts.length)));
        picks.replaceChildren(...opts.map((o) => h('button', {
          class: `tv-pick cf-pick${o.face ? '' : ' plain'}`, type: 'button',
          onclick: () => { Sound.se('confirm'); picks.replaceChildren(); tel.classList.remove('ask'); res(o.value); },
        }, o.face ? face(o.face, 'cf-face') : null, h('span', null, o.label))));
      });
    },
    async close() {
      window.clearInterval(tick);
      window.removeEventListener('resize', fit);
      closeLayer(layer);
    },
  };
}

// ======================================================================
// 合コン
// ======================================================================

export interface GoukonSeatView { id: string; name: string; me: boolean }

/** 合コンの画面の土台（夜のリビングの食卓の一枚絵を暗くして敷く） */
function gkRoot(panel: HTMLElement, extra = '', onclick?: () => void): HTMLElement {
  const u = bgUrl('goukon_night');
  const root = h('div', { class: `overlay solid gk-ov ${extra}`, style: u ? `background-image:linear-gradient(rgba(10,6,4,0.55), rgba(10,6,4,0.7)), url("${u}")` : '', onclick }, panel);
  applyParts(root);
  return root;
}

/** 一杯目の品を選ぶ（品の絵の札） */
export function pickDrink(title: string, opts: { value: string; label: string; icon: string }[]): Promise<string> {
  return new Promise((res) => {
    const root = gkRoot(
      h('div', { class: 'gk-panel gk-drinks' }, h('div', { class: 'gk-title' }, title),
        h('div', { class: 'gk-drink-row' }, ...opts.map((o) => h('button', {
          class: 'tv-pick gk-drink', type: 'button',
          onclick: () => { Sound.se('confirm'); closeLayer(layer); res(o.value); },
        }, img(o.icon, 'gk-item'), h('span', null, o.label))))));
    const layer = openLayer(root, { pausesClock: true, name: 'goukon' });
  });
}

/** 席替えの盤：奥 4 席・手前 4 席。主人公は選んだ人の隣へ移る。返り値は隣に選んだ人 */
export function pickSeat(title: string, seats: GoukonSeatView[], hint: string): Promise<string> {
  return new Promise((res) => {
    const slot = (x: GoukonSeatView) => h('button', {
      class: `tv-pick gk-slot${x.me ? ' me' : ''}`, type: 'button', disabled: x.me,
      onclick: () => { if (x.me) return; Sound.se('confirm'); closeLayer(layer); res(x.id); },
    }, face(x.id === 'hero' ? 'hero' : x.id, 'gk-face'), h('span', null, x.name));
    const back = seats.slice(0, 4);
    const front = seats.slice(4, 8);
    const board = h('div', { class: 'gk-board' }, h('div', { class: 'gk-side back' }, ...back.map(slot)), h('div', { class: 'gk-side front' }, ...front.map(slot)));
    const root = gkRoot(h('div', { class: 'gk-panel gk-seats' }, h('div', { class: 'gk-title' }, title), board, h('div', { class: 'gk-hint' }, hint)));
    const layer = openLayer(root, { pausesClock: true, name: 'goukon' });
  });
}

/** 「二人きりで話したい人」の札 */
export function pickPartner(title: string, opts: { value: string; label: string; face?: string; disabled?: boolean }[], none?: { value: string; label: string }): Promise<string> {
  return new Promise((res) => {
    const card = (o: (typeof opts)[number]) => h('button', {
      class: `tv-pick gk-card${o.disabled ? ' off' : ''}`, type: 'button', disabled: !!o.disabled,
      onclick: () => { Sound.se('confirm'); closeLayer(layer); res(o.value); },
    }, o.face ? face(o.face, 'gk-card-face') : null, h('span', null, o.label));
    const root = gkRoot(
      h('div', { class: 'gk-panel gk-cards' }, h('div', { class: 'gk-title' }, title),
        h('div', { class: 'gk-card-row' }, ...opts.map(card)),
        none ? h('button', { class: 'tv-pick gk-none', type: 'button', onclick: () => { Sound.se('click'); closeLayer(layer); res(none.value); } }, none.label) : null));
    const layer = openLayer(root, { pausesClock: true, name: 'goukon' });
  });
}

/** 答えの一斉公開：全員の「→ 相手」を並べ、両思いを光らせる。押すと閉じる */
export function revealPicks(title: string, rows: { from: string; fromName: string; to: string | null; toName: string; match: boolean; me: boolean }[], matchText: string[], noneText = ''): Promise<void> {
  return new Promise((res) => {
    const list = h('div', { class: 'gk-arrows' }, ...rows.map((r, i) => h('div', { class: `gk-arrow${r.match ? ' match' : ''}${r.me ? ' me' : ''}`, style: `--d:${i * 0.18}s` },
      face(r.from, 'gk-a-face'), h('span', { class: 'gk-a-name' }, r.fromName), h('span', { class: 'gk-a-to' }, '→'),
      r.to ? face(r.to, 'gk-a-face') : h('span', { class: 'gk-a-face none' }), h('span', { class: 'gk-a-name' }, r.toName))));
    const matches = h('div', { class: 'gk-matches', style: `--d:${rows.length * 0.18 + 0.3}s` }, ...(matchText.length ? matchText.map((t) => h('div', { class: 'gk-match' }, img('gk_toast_spark', 'gk-spark'), h('span', null, t))) : [h('div', { class: 'gk-match none' }, noneText)]));
    const root = gkRoot(
      h('div', { class: 'gk-panel gk-reveal' }, h('div', { class: 'gk-title' }, title), list, matches, h('div', { class: 'tv-tel-next' }, '▼')),
      'tap-next', () => { Sound.se('click'); closeLayer(layer); res(); });
    const layer = openLayer(root, { pausesClock: true, name: 'goukon', onCancel: () => { closeLayer(layer); res(); } });
    Sound.se('phase');
  });
}

/** 乾杯のきらめき（グラスが触れる所。画面の上に一瞬） */
export function toastSpark(): void {
  const u = part('gk_toast_spark');
  if (!u) return;
  const el = h('img', { class: 'gk-toast-spark', src: u, alt: '' });
  document.getElementById('ui')?.append(el);
  Sound.se('confirm');
  setTimeout(() => el.remove(), 1300);
}

// ======================================================================
// 合コン：お題カードと王様ゲーム（2026-12-10 本人）
// ======================================================================

export interface TopicCardView { ofText: string; title: string; q: string; hint: boolean; hintLabel: string }

const topicCard = (c: TopicCardView, cls = '') => h('div', { class: `gk-topic${c.hint ? ' hint' : ''} ${cls}` },
  h('div', { class: 'gk-topic-of' }, c.ofText, c.hint ? h('span', { class: 'gk-topic-mark' }, c.hintLabel) : null),
  h('div', { class: 'gk-topic-title' }, c.title),
  h('div', { class: 'gk-topic-q' }, c.q));

/** 引いたお題カードを、めくって見せる（押すと閉じる） */
export function showTopicCard(c: TopicCardView): Promise<void> {
  return new Promise((res) => {
    const card = topicCard(c, 'flip');
    const root = gkRoot(h('div', { class: 'gk-topic-stage' }, card, h('div', { class: 'tv-tel-next' }, '▼')), 'tap-next', () => { Sound.se('click'); closeLayer(layer); res(); });
    const layer = openLayer(root, { pausesClock: true, name: 'goukon', onCancel: () => { closeLayer(layer); res(); } });
    Sound.se('phase', { volume: 0.5 });
  });
}

/** 主人公の答え（本音・ごまかす・ひと言ボケ）。カードを左、答えを右に並べる */
export function pickHeroAnswer(c: TopicCardView, ask: string, opts: { value: string; tag: string; text: string }[]): Promise<string> {
  return new Promise((res) => {
    const list = h('div', { class: 'gk-ans-list' }, h('div', { class: 'gk-ans-ask' }, ask), ...opts.map((o) => h('button', {
      class: `tv-pick gk-ans gk-ans-${o.value}`, type: 'button',
      onclick: () => { Sound.se('confirm'); closeLayer(layer); res(o.value); },
    }, h('b', null, o.tag), h('span', null, o.text))));
    const root = gkRoot(h('div', { class: 'gk-panel gk-answer' }, topicCard(c, 'small'), list));
    const layer = openLayer(root, { pausesClock: true, name: 'goukon' });
  });
}

export interface KingDrawView { round: string; kingId: string; kingLabel: string; heroNum?: string; cmd?: string; title: string }
/** 王様ゲームのくじ：王様の顔・自分の番号・命令の札（押すと閉じる） */
export function showKingDraw(v: KingDrawView): Promise<void> {
  return new Promise((res) => {
    const root = gkRoot(h('div', { class: 'gk-panel gk-king' },
      h('div', { class: 'gk-king-round' }, v.round),
      h('div', { class: 'gk-king-who' }, h('span', { class: 'gk-crown' }, '♛'), face(v.kingId, 'gk-king-face'), h('span', null, v.kingLabel)),
      v.heroNum ? h('div', { class: 'gk-king-num' }, v.heroNum) : null,
      v.cmd ? h('div', { class: 'gk-king-cmd' }, h('small', null, v.title), h('span', null, v.cmd)) : null,
      h('div', { class: 'tv-tel-next' }, '▼')), 'tap-next', () => { Sound.se('click'); closeLayer(layer); res(); });
    const layer = openLayer(root, { pausesClock: true, name: 'goukon', onCancel: () => { closeLayer(layer); res(); } });
    Sound.se(v.cmd ? 'phase' : 'tick', { volume: 0.5 });
  });
}

/** 王様になった主人公の命令 */
export function pickKingCmd(title: string, round: string, opts: { value: string; label: string }[]): Promise<string> {
  return new Promise((res) => {
    const root = gkRoot(h('div', { class: 'gk-panel gk-king' },
      h('div', { class: 'gk-king-round' }, round),
      h('div', { class: 'gk-king-who' }, h('span', { class: 'gk-crown' }, '♛'), h('span', null, title)),
      h('div', { class: 'gk-cmd-row' }, ...opts.map((o) => h('button', {
        class: 'tv-pick gk-cmd', type: 'button',
        onclick: () => { Sound.se('confirm'); closeLayer(layer); res(o.value); },
      }, o.label)))));
    const layer = openLayer(root, { pausesClock: true, name: 'goukon' });
  });
}

/**
 * 夜の抜け出しで館のカメラに映った瞬間の大写し（建物② 固定カメラ 1210 v1 の cam_closeup）。
 * レンズがこちらを見て赤いランプが光る絵を、画面の真ん中に 1 秒ほど出して消す。絵が無ければ何もしない
 */
export async function camCloseup(): Promise<void> {
  const u = assetUrl('props/camera/cam_closeup');
  if (!u) return;
  const g = assetUrl('props/camera/cam_closeup_glow');
  await preloadScene([u, g]);
  const root = h('div', { class: 'cam-closeup' },
    h('div', { class: 'cam-cu-body', style: `background-image:url("${u}")` },
      ...(g ? [h('div', { class: 'cam-cu-glow', style: `background-image:url("${g}")` })] : [])));
  document.body.append(root);
  await new Promise((r) => window.setTimeout(r, 1100));
  root.classList.add('out');
  await new Promise((r) => window.setTimeout(r, 250));
  root.remove();
}
