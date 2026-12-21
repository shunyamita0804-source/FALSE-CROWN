/**
 * 到着（オープニングの最後）。館の正面玄関を開けて入り、玄関ホールから自分で歩いてゲームホールへ向かう。
 * 2026-12-10 本人の決定（docs/opening.md）：
 * - 内側から閉じた正面玄関を映す → 取っ手の音 → 扉が半開き・全開（朝の庭と床に差す光）→ 主人公が一歩入り、扉が閉まって光が消える → そこから操作できる。
 * - 歩き始めに、パッド（キーボードは方向キー）の案内を短く。少し歩いたら、光っている台（芳名帳）を「調べる」案内。
 *   長い説明は出さず、実際に動かして覚える形。芳名帳に名前を書くと、ゲームホールへの矢印が出る。
 * - 玄関ホールとリビングは無人（ほかの参加者は先にゲームホールにいる）。ホールの扉を開けて初めて顔ぶれと出会う。
 * - 名札は自己紹介まで ？？？。通れるのはゲームホールへの道の扉だけ（寄り道は短い一言で止める）。
 * - ホールに入ったら操作を止め、全員がこちらを向く → 呼び出し → 暗転したまま開会式へ。
 * 時計は動かない（大会はまだ始まっていない）。上の帯（日付・時刻・手帳）は出さない（style.css の .fc-arrival）。
 * 立ち位置・台詞は data/opening.json の arrival。
 */
import { G } from './game';
import { Sound } from '../audio/audio';
import { t } from '../i18n/i18n';
import { fade, h, openLayer, closeLayer, toast, type Layer } from '../ui/dom';
import { collisionOf, dirTo, moveActor, placeIn, setPathTo, speedOf } from '../world/sim';
import { aliveIds } from '../core/state';
import { ROOMS } from '../world/maps';
import { type CharId } from '../data/characters';
import type { Target } from '../scenes/FieldScene';
import { fillOpening, toLines } from '../ui/opening';
import { INTRO, ringSeats } from '../core/introduction';
import data from '../data/opening.json';

interface RawLine { s: string; t: string; e?: string }
interface ArrivalData {
  room: string; hero: [number, number]; heroIn: [number, number]; venue: string; route: string[];
  light: { x: number; y: number; w: number };
  guestbook: { id: string; sign: RawLine[] };
  meet: RawLine; call: string;
}
export const ARRIVAL = (data as unknown as { arrival: ArrivalData }).arrival;

/** 歩いている間の印（world/maps.ts の玄関ホールの調べる所が見る）。walk＝歩いている間、glow＝芳名帳を光らせる間 */
export const ARRIVAL_WALK = 'arrivalWalk';
export const ARRIVAL_GLOW = 'arrivalGlow';

/** 到着の場面の名札（自己紹介まで ？？？） */
export function arrivalName(id: CharId): string | null {
  if (id === 'hero') return null;
  // 自己紹介の途中は、まだ名乗っていない人だけ ？？？（自己紹介の前に全員の名札が出ていた。2026-12-21 通しの確認）
  if (G.introKnown) return G.introKnown.has(id) ? null : t('arrival.unknown');
  if (!G.arrival) return null;
  return t('arrival.unknown');
}

/** 案内の段（move＝パッドで歩く、inspect＝芳名帳を調べる、go＝ゲームホールへ、done＝着いた） */
type Step = 'move' | 'inspect' | 'go' | 'done';
let step: Step = 'done';
let signing = false;

const NOTE_GAP = 2400;
let lastNote = { text: '', at: 0 };
function note(key: string): void {
  const text = t(key);
  const now = performance.now();
  if (lastNote.text === text && now - lastNote.at < NOTE_GAP) return;
  lastNote = { text, at: now };
  toast(text, 'info', 2000);
}

/**
 * 歩いている間の「行動ボタン・扉」の扱い（game.ts の interact から）。true を返したらここで扱い終えた（ふつうの処理はしない）。
 * 通れるのはゲームホールへの道の扉だけ。調べられるのは芳名帳だけ。
 */
export function arrivalInteract(target: Target, quiet: boolean): boolean {
  const s = G.state;
  if (!s || !target) return true;
  const here = s.actors.hero.pos.room;
  if (target.kind === 'door') {
    if (!ARRIVAL.route.includes(`${here}:${target.door.id}`)) { if (!quiet) note('arrival.notNow'); return true; }
    // 芳名帳に名前を書く前に玄関ホールを出ようとした（扉に触れただけでも伝える。どこへ行けばいいか分からなくならないように）
    if (step === 'move' || step === 'inspect') { note('arrival.signFirst'); return true; }
    return false;
  }
  if (target.kind === 'inspect' && target.ins.id === ARRIVAL.guestbook.id && !signing && (step === 'move' || step === 'inspect')) {
    void sign();
    return true;
  }
  if (!quiet) note(step === 'go' ? 'arrival.notNow' : 'arrival.signFirst');
  return true;
}

/** 芳名帳に名前を書く → ゲームホールへの矢印 */
async function sign(): Promise<void> {
  const s = G.state!;
  signing = true;
  G.heroBusy = true;
  hint(null);
  Sound.se('page');
  try {
    const others = aliveIds(s).length - 1;
    const lines = toLines(ARRIVAL.guestbook.sign).map((l) => ({ ...l, text: l.text.replace(/\{others\}/g, String(others)) }));
    await G.ui.playStory(lines);
  } finally {
    G.heroBusy = false;
    signing = false;
  }
  delete s.flags[ARRIVAL_GLOW];
  step = 'go';
  G.guide = { to: ARRIVAL.venue, label: t('arrival.toHall') };
  Sound.se('confirm');
}

// ---------------- 短い案内（パッド・調べる） ----------------

let hintLayer: Layer | null = null;
let hintKey = '';
/** 案内の札を出す（null で消す）。where は札を出す位置（stick＝パッドの上、act＝行動ボタンの上） */
function hint(key: string | null, where: 'stick' | 'act' = 'stick'): void {
  const id = key ? `${key}@${where}` : '';
  if (id === hintKey) return;
  hintKey = id;
  if (hintLayer) closeLayer(hintLayer);
  hintLayer = null;
  document.body.classList.remove('fc-hint-stick', 'fc-hint-act');
  if (!key) return;
  const touch = document.body.classList.contains('touch');
  const text = t(`${key}${touch ? '' : 'Key'}`);
  hintLayer = openLayer(h('div', { class: `arrival-hint at-${where}${touch ? '' : ' keys'}` }, h('div', { class: 'arrival-hint-box' }, text)), { modal: false, name: 'arrivalHint' });
  if (touch) document.body.classList.add(where === 'stick' ? 'fc-hint-stick' : 'fc-hint-act');
}

/** 行動ボタンを光らせる（芳名帳の前に立っている間だけ） */
function pulseAct(on: boolean): void {
  document.body.classList.toggle('fc-hint-act-on', on);
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 何マス歩いたら「調べる」の案内に移るか */
const MOVE_TILES = 3;
/** ホールに入ってから止めるまでの見張り（経路が引けない時も止まらないように） */
const SETTLE_MS = 2600;

/**
 * 到着の場面。正面玄関を開けて入る → 自分で歩いてゲームホールへ → 顔ぶれと出会う → 呼び出し。
 * 暗転したまま返す（開会式が明ける）
 */
export async function runArrival(): Promise<void> {
  const s = G.state!;
  const venue = ROOMS[ARRIVAL.venue];
  // ほかの参加者は先にゲームホールにそろっている。立つ位置は自己紹介の輪と同じ（主人公の所は空けて、入ってきた主人公がそこに入る）
  const ids = aliveIds(s);
  const seats = ringSeats(ids, collisionOf(s, venue.id));
  const center = { x: INTRO.venue.center[0], y: INTRO.venue.center[1] };
  for (const seat of seats) {
    if (seat.id === 'hero') continue;
    placeIn(s, seat.id, venue.id, { x: seat.x, y: seat.y });
    const a = s.actors[seat.id];
    a.goal = undefined;
    // 輪の中の誰かと話しているように、輪の真ん中を向いて立つ
    a.pos.dir = dirTo(a.pos.x, a.pos.y, center.x, center.y);
  }
  const heroSeat = seats.find((x) => x.id === 'hero') ?? { x: center.x, y: center.y + 2 };

  s.flags[ARRIVAL_WALK] = true;
  s.flags[ARRIVAL_GLOW] = true;
  placeIn(s, 'hero', ARRIVAL.room, { x: ARRIVAL.hero[0], y: ARRIVAL.hero[1] });
  const hero = s.actors.hero;
  hero.pos.dir = 'down';

  G.arrival = true;
  step = 'move';
  signing = false;
  lastNote = { text: '', at: 0 };
  document.body.classList.add('fc-arrival');
  G.fieldVisible = true;
  G.fieldActive = false;
  G.ui.hudShow(false);
  let auto = true;
  let walked = 0;
  let lastTile = '';
  let lastRoom = hero.pos.room;
  let inHall = false;
  G.cutscene = (dt: number) => {
    moveActor(s, hero, dt, speedOf('hero'));
    const key = `${hero.pos.room}:${hero.pos.x},${hero.pos.y}`;
    if (key !== lastTile) {
      if (lastTile && !auto) { walked++; Sound.se('step', { gap: 150 }); }
      lastTile = key;
    }
    if (hero.pos.room !== lastRoom) {
      lastRoom = hero.pos.room;
      if (lastRoom === ARRIVAL.venue) inHall = true;
    }
    if (auto || inHall) return;
    if (step === 'move' && walked >= MOVE_TILES) step = 'inspect';
    if (step === 'move') hint('arrival.hintMove', 'stick');
    else if (step === 'inspect' && !signing) {
      const near = G.field?.target?.kind === 'inspect' && G.field.target.ins.id === ARRIVAL.guestbook.id;
      hint('arrival.hintInspect', 'act');
      pulseAct(near);
    } else { hint(null); pulseAct(false); }
    G.ui.hudUpdate();
  };
  try {
    // 館の前の一枚絵が閉じた後は、暗いまま。玄関ホールの内側から、閉じた正面玄関を映して明ける（主人公はまだ外）
    // → 取っ手の音 → 扉が半開き → 全開で朝の光が床に差し、主人公が立っている → 一歩入る → 扉が閉まって光が消える
    // （2026-12-10 開いた扉の絵が届いた。design_1210/納品_玄関の扉_1210/。絵が読めない時は前の光と音だけの形）
    await fade(true, 300, '');
    const f = G.field;
    // 部屋の絵と一緒に読む小さな絵。読み終わるのを少しだけ待つ
    for (let i = 0; i < 20 && f?.frontDoorReady && !f.frontDoorReady(); i++) await wait(75);
    const hasDoor = !!f?.frontDoorReady?.();
    if (hasDoor) {
      G.heroHidden = true;
      f!.frontDoor!('closed');
      await fade(false, 500);
      await wait(450);
      Sound.se('latch', { volume: 0.7 });
      await wait(300);
      Sound.se('doorOpen', { volume: 0.6 });
      f!.frontDoor!('half');
      await wait(180);
      f!.frontDoor!('open');
      await wait(420);
      G.heroHidden = false;
      await wait(250);
    } else {
      await wait(250);
      Sound.se('latch', { volume: 0.7 });
      await wait(260);
      Sound.se('doorOpen', { volume: 0.6 });
      await wait(200);
      // 扉の外の光が床へ差したまま明けて、一歩入ったところで扉が閉まる（光が消える）
      f?.entryLight?.(ARRIVAL.light.x, ARRIVAL.light.y, ARRIVAL.light.w, 1500);
      await fade(false, 450);
    }
    setPathTo(s, hero, ARRIVAL.heroIn[0], ARRIVAL.heroIn[1]);
    const until = performance.now() + 3000;
    while ((hero.path.length || hero.step) && performance.now() < until) await wait(50);
    hero.pos.dir = 'right';
    await wait(500);
    if (hasDoor) {
      f!.frontDoor!('half');
      await wait(160);
      f!.frontDoor!('closed');
    }
    Sound.se('doorClose', { volume: 0.55 });
    await wait(350);
    // ここから操作できる
    auto = false;
    lastTile = `${hero.pos.room}:${hero.pos.x},${hero.pos.y}`;
    G.fieldActive = true;
    G.ui.hudShow(true);
    // ゲームホールに入るまで歩く
    while (!inHall && G.state === s) await wait(80);
    if (G.state !== s) return;
    // ホールに入った：操作を止め、自己紹介の輪の主人公の所まで歩いて入る。全員がこちらを向く
    step = 'done';
    hint(null);
    pulseAct(false);
    G.guide = null;
    G.fieldActive = false;
    G.ui.hudShow(false);
    await wait(500);
    hero.intent = undefined;
    hero.intentV = undefined;
    G.camFocus = { x: center.x, y: center.y };
    setPathTo(s, hero, heroSeat.x, heroSeat.y);
    const settle = performance.now() + SETTLE_MS;
    let turned = false;
    while (performance.now() < settle && (hero.path.length || hero.step || !turned)) {
      if (!turned && performance.now() > settle - SETTLE_MS + 400) {
        turned = true;
        for (const id of ids) if (id !== 'hero' && s.actors[id].pos.room === venue.id) s.actors[id].pos.dir = dirTo(s.actors[id].pos.x, s.actors[id].pos.y, hero.pos.x, hero.pos.y);
      }
      await wait(50);
    }
    hero.pos.dir = 'up';
    await wait(400);
    await G.ui.playStory(toLines([ARRIVAL.meet]));
    Sound.se('gong', { volume: 0.4 });
    await G.ui.playStory([{ speaker: 'narrator', text: fillOpening(ARRIVAL.call) }]);
    await fade(true, 600, '');
  } finally {
    G.cutscene = null;
    G.arrival = false;
    G.heroHidden = false;
    G.field?.frontDoor?.('closed');
    G.guide = null;
    G.camFocus = null;
    step = 'done';
    hint(null);
    pulseAct(false);
    delete s.flags[ARRIVAL_WALK];
    delete s.flags[ARRIVAL_GLOW];
    document.body.classList.remove('fc-arrival');
    G.fieldActive = false;
    G.ui.hudShow(false);
  }
}

/** 確認用：今の案内の段 */
export const arrivalStep = (): Step => step;
