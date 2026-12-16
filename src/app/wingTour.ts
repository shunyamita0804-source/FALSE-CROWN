/**
 * 初めて自分の棟に入った時の館内の案内（本人メモ 2026-12-02「リビング初回チュートリアル」、2026-12-03 の依頼）。
 * - DAY1 のクラウン・マッチ（〜14:00）の後、棟分けで各自が歩いて棟へ向かう。主人公が自分の棟の入口の部屋
 *   （生活棟＝リビング、奈落棟＝共同牢）に初めて入った時に一度だけ流す。生活棟と奈落棟は別々に一度ずつ
 *   （DAY1 が奈落棟なら、初めて生活棟に入った日に生活棟の案内）。
 * - カメラが館内の部屋を順に映し、生活棟はオブザーバーがリビングのスクリーンから、奈落棟は看守がその場で説明する。
 *   主人公は入口に立ったまま（歩かない）。案内の間は時計も参加者も止まる。飛ばすといつでも終わる。
 * - 最後に「過ごし方」のまとめ（話をする・2人で話す・調べる・手帳・時間を進める）を 1 枚。
 * - 奈落棟の配給の場面（app/aftermath.ts）は案内の後に始まる（game.ts の tick で、案内の始まったコマは出来事を始めない）。
 * 台詞と映す位置は data/wing_tour.json。
 */
import { G, type StoryLine } from './game';
import { fillLine } from './life';
import { Sound } from '../audio/audio';
import { t } from '../i18n/i18n';
import { lineText } from '../i18n/data';
import { alertDialog, closeLayer, fade, h, openLayer, type Layer } from '../ui/dom';
import { fieldArt, icon } from '../ui/art';
import { ROOMS } from '../world/maps';
import { roomTitle } from '../world/rooms';
import { cellPlates } from '../world/cells';
import type { GameState } from '../core/types';
export { tourDue, tourKey };
import { TILE } from '../assets/registry';
import { noteTalkClosed } from '../core/approachChat';
import { TOUR, tourDue, tourKey, type At, type TourCard, type Wing } from '../core/tour';
import { renderTourPlan } from '../ui/floorplan';
import { FLOORS, planIdOf, privateCellOf, type Floor } from '../world/floorplan_layout';

/** 案内で映す部屋の階（個室は 3F） */
function floorOf(room: string): Floor {
  if (privateCellOf(room)) return '3F';
  const f = ROOMS[room]?.floor as Floor | undefined;
  return f && FLOORS.includes(f) ? f : '3F';
}

/** 入口の部屋に入ってから案内が始まるまで（ms、ゲーム内の時間。扉の暗転が明けて、一歩入ったところで） */
const DELAY = 700;
/** 同じ部屋の中でカメラをゆっくり動かす時間（ms） */
const PAN_MS = 7000;
/** 別の部屋へ切り替える時の暗転（ms） */
const CUT_MS = 260;
/** 部屋の絵の読み込みを待つ上限（ms）。届かなくても進める（読み込み後に描き直される） */
const LOAD_MS = 1500;

let running = false;
let armed: number | null = null;

/** 案内を待っている間・案内中（NPC から話しかけさせない。帰ってきた直後に話しかけられて案内が後回しになっていた、2026-12-16） */
export const tourHolding = (): boolean => running || armed !== null;

/** 毎コマ（game.ts の tick）。案内が始まった、または案内中なら true（そのコマはほかの出来事を始めない） */
export function tourTick(): boolean {
  if (running) return true;
  const s = G.state;
  if (!s || G.heroBusy || G.hall || G.strategy || G.gather || G.merge || G.arrival) return false;
  const w = tourDue(s);
  if (!w) { armed = null; return false; }
  // 扉をくぐって歩いている間は待つ（ほかの出来事は始めない）。止まってから少しして始める
  if (s.actors.hero.step) return true;
  // 待っている間も true（入った直後に配給などの場面が先に始まらないように）
  if (armed === null) { armed = s.simTime; return true; }
  if (s.simTime - armed < DELAY) return true;
  armed = null;
  void runTour(w);
  return true;
}

/** 主人公の房の前（奈落棟）。房が無ければ共同牢の真ん中 */
function cellFocus(s: GameState): At {
  const c = cellPlates(s, 'prison_cells').find((p) => p.owner === 'hero');
  return c ? [c.x / TILE, c.y / TILE - 1.2] : [20, 8];
}

function cellNo(s: GameState): string {
  return String(cellPlates(s, 'prison_cells').find((p) => p.owner === 'hero')?.no ?? '');
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const ease = (k: number) => (k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2);

/** カメラを a から b へゆっくり動かす。返す関数で止める */
function startPan(a: At, b: At, ms: number): () => void {
  const t0 = performance.now();
  let on = true;
  const step = () => {
    if (!on) return;
    const k = ease(Math.min(1, (performance.now() - t0) / ms));
    G.camFocus = { x: a[0] + (b[0] - a[0]) * k, y: a[1] + (b[1] - a[1]) * k };
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  return () => { on = false; };
}

/** 部屋を映す。別の部屋なら暗転して切り替え、絵が読み込まれるまで待つ */
async function showRoom(room: string, at: At): Promise<void> {
  if (G.viewRoom === room) { G.camFocus = { x: at[0], y: at[1] }; return; }
  await fade(true, CUT_MS);
  G.viewRoom = room;
  G.camFocus = { x: at[0], y: at[1] };
  const t0 = performance.now();
  await wait(60);
  while (!G.field?.viewReady() && performance.now() - t0 < LOAD_MS) await wait(50);
  await fade(false, CUT_MS);
}

/** 過ごし方のまとめ（1 枚） */
function cardBody(c: TourCard): HTMLElement {
  const ic = (spec: string) => {
    const [kind, name] = spec.split(':');
    return (kind === 'field' ? fieldArt(name, 'tour-ic') : kind === 'icon' ? icon(name, 'tour-ic') : null) ?? h('span', { class: 'tour-ic' });
  };
  return h('div', { class: 'tour-card' },
    h('div', { class: 'tour-rows' }, c.rows.map((r) => h('div', { class: 'tour-row' }, ic(r.icon), h('b', null, lineText(r.head)), h('span', null, lineText(r.text))))),
    h('div', { class: 'tour-foot' }, lineText(c.foot)));
}

export async function runTour(w: Wing): Promise<void> {
  const s = G.state;
  if (!s || running) return;
  running = true;
  s.flags[tourKey(w)] = true;
  const hero = s.actors.hero;
  hero.intent = undefined;
  hero.intentV = undefined;
  hero.path = [];
  hero.route = [];
  G.heroBusy = true;
  // 案内の間は、時計も参加者も止める（主人公は入口に立ったまま）。上の帯と操作の部品も隠す
  G.cutscene = () => {};
  G.fieldActive = false;
  G.ui.hudShow(false);
  G.viewRoom = hero.pos.room;
  const place = h('div', { class: 'tour-place' });
  // 右下の館内図（今説明している部屋を赤い四角で囲む）
  const map = h('div', { class: 'tour-map' });
  document.body.classList.add('touring');
  const placeLayer: Layer = openLayer(h('div', { class: 'tour-place-wrap' }, place, map), { modal: false, name: 'tourPlace' });
  let skipped = false;
  let stopPan: (() => void) | null = null;
  try {
    // 生活棟は館内放送の合図から（オブザーバーがスクリーンに映る）。奈落棟は鉄の扉の音
    if (w === 'living') Sound.chime(0.8);
    else Sound.se('locked', { volume: 0.5 });
    for (const st of TOUR[w].steps) {
      if (skipped || G.state !== s) break;
      const at: At = st.at === 'cell' ? cellFocus(s) : st.at;
      await showRoom(st.room, at);
      place.textContent = st.label ? lineText(st.label) : `${ROOMS[st.room].floor}　${roomTitle(s, st.room)}`;
      place.classList.add('on');
      const floor = floorOf(st.room);
      map.replaceChildren(renderTourPlan(s, floor, st.mark ?? [planIdOf(floor, st.room) ?? st.room]));
      map.classList.add('on');
      if (st.pan) stopPan = startPan(at, st.pan, PAN_MS);
      const lines: StoryLine[] = st.lines.map((l) => ({ speaker: l.s, text: fillLine(l.t).replace(/\{cell\}/g, cellNo(s)), expr: l.e }));
      // 立ち絵は話し手を紹介する所だけ（部屋を映すのが主なので、ふだんは名札と台詞だけにして部屋を隠さない）
      await G.ui.playStory(lines, { noBust: !st.bust, onSkip: () => { skipped = true; } });
      stopPan?.();
      stopPan = null;
    }
  } finally {
    stopPan?.();
    // 主人公のいる入口の部屋へ戻す
    place.classList.remove('on');
    map.classList.remove('on');
    document.body.classList.remove('touring');
    if (G.viewRoom !== hero.pos.room) {
      await fade(true, CUT_MS);
      G.viewRoom = null;
      G.camFocus = null;
      await wait(60);
      await fade(false, CUT_MS);
    } else {
      G.viewRoom = null;
      G.camFocus = null;
    }
    closeLayer(placeLayer);
  }
  try {
    if (G.state === s) {
      const c = TOUR.card[w];
      await alertDialog(lineText(c.title), cardBody(c), t('tour.ok'));
    }
  } finally {
    G.cutscene = null;
    G.heroBusy = false;
    running = false;
    if (G.state === s) {
      G.fieldActive = true;
      G.ui.hudShow(true);
      // 案内が終わってすぐ NPC に話しかけられないよう、会話を終えた時と同じく一息おく（2026-12-16）
      noteTalkClosed(s);
      G.save();
    }
  }
}
