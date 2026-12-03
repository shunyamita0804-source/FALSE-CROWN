/**
 * 到着（オープニングの最後。2026-12-03 本人が台本 v1 を OK）。玄関ホールを歩いて、開会式の会場へ向かう。
 * - 時計は動かない（大会はまだ始まっていない）。主人公だけが歩ける。参加者は先に着いて、その場に立っている。
 * - 名札は自己紹介まで「？？？」。オープニングで見た 3 人（data/opening.json の cast）だけ名前を出す。
 * - 話しかけると一言（3 人は声付き、ほかの人は声なしの短い一言）。物・正面玄関には触れない。
 * - 上の扉（リビングへ）に入ると、呼び出しが鳴って開会式へ。
 * 台詞・立ち位置は data/opening.json の arrival。
 */
import { G, type StoryLine } from './game';
import { Sound } from '../audio/audio';
import { t } from '../i18n/i18n';
import { lineText } from '../i18n/data';
import { clockPaused, closeLayer, h, openLayer, toast, type Layer } from '../ui/dom';
import { moveActor, placeIn, speedOf } from '../world/sim';
import { aliveIds } from '../core/state';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import type { Target } from '../scenes/FieldScene';
import { OPENING, fillOpening, toLines } from '../ui/opening';
import data from '../data/opening.json';

interface ArrivalData {
  room: string; hero: [number, number]; exit: string; spots: [number, number][];
  talk: Record<string, { t: string; e?: string; v?: string }>;
  generic: string[]; hint: string; frontDoor: string; call: string;
}
export const ARRIVAL = (data as unknown as { arrival: ArrivalData }).arrival;

let busy = false;
let finishArrival: (() => void) | null = null;

/** 到着の場面の名札（自己紹介まで ？？？。オープニングで見た 3 人だけ名前） */
export function arrivalName(id: CharId): string | null {
  if (!G.arrival || id === 'hero') return null;
  return OPENING.cast.includes(id) ? NPC_BY_ID[id as NpcId].short : t('arrival.unknown');
}

/** 到着の場面の操作。扉はリビングへの扉だけ（入ると開会式）、人には一言、ほかには触れない */
export function arrivalInteract(target: Target, quiet: boolean): void {
  const s = G.state;
  if (!s || !target || busy) return;
  if (target.kind === 'door') {
    if (target.door.id === ARRIVAL.exit) finishArrival?.();
    else if (!quiet) toast(lineText(ARRIVAL.frontDoor), 'info', 2400);
    return;
  }
  if (target.kind === 'inspect') { if (!quiet) toast(lineText(ARRIVAL.frontDoor), 'info', 2400); return; }
  if (target.kind !== 'npc') return;
  const id = target.id as NpcId;
  const own = ARRIVAL.talk[id];
  // ほかの人の一言は、人ごとに決まった 1 つ（同じ人に何度話しかけても同じ）
  const k = Math.abs([...id].reduce((n, c) => n * 31 + c.charCodeAt(0), 7)) % ARRIVAL.generic.length;
  const lines: StoryLine[] = own ? toLines([{ s: id, ...own }]) : [{ speaker: id, text: fillOpening(ARRIVAL.generic[k]), expr: 'normal' }];
  // 名札が ？？？ の人は、会話の名札も伏せる（ui/screens.ts の speakerName が arrivalName を見る）
  busy = true;
  s.actors[id].pos.dir = facing(s.actors[id].pos, s.actors.hero.pos);
  void G.ui.playStory(lines).finally(() => { busy = false; });
}

const facing = (from: { x: number; y: number }, to: { x: number; y: number }): 'up' | 'down' | 'left' | 'right' => {
  const dx = to.x - from.x, dy = to.y - from.y;
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
};

/** 玄関ホールを歩く。リビングへの扉に入ったら終わる */
export function runArrival(): Promise<void> {
  const s = G.state!;
  busy = false;
  // 立ち位置：オープニングの 3 人が先頭、残りは名簿の順
  const npcs = aliveIds(s).filter((x): x is NpcId => x !== 'hero');
  const order = [...npcs.filter((x) => OPENING.cast.includes(x)), ...npcs.filter((x) => !OPENING.cast.includes(x))];
  order.forEach((id, i) => {
    const [x, y] = ARRIVAL.spots[i % ARRIVAL.spots.length];
    placeIn(s, id, ARRIVAL.room, { x, y });
    const a = s.actors[id];
    a.goal = undefined;
    a.path = [];
    a.pos.dir = 'down';
  });
  placeIn(s, 'hero', ARRIVAL.room, { x: ARRIVAL.hero[0], y: ARRIVAL.hero[1] });
  s.actors.hero.pos.dir = 'right';
  return new Promise((resolve) => {
    let done = false;
    let panel: Layer | null = null;
    const finish = async () => {
      if (done) return;
      done = true;
      finishArrival = null;
      G.cutscene = null;
      if (panel) closeLayer(panel);
      panel = null;
      Sound.se('gong', { volume: 0.4 });
      await G.ui.playStory([{ speaker: 'narrator', text: fillOpening(ARRIVAL.call) }]);
      G.arrival = false;
      document.body.classList.remove('fc-arrival');
      G.fieldActive = false;
      G.ui.hudShow(false);
      resolve();
    };
    finishArrival = () => void finish();
    const el = h('div', { class: 'strat-panel gather-panel hud-box' },
      h('div', { class: 'strat-head' }, h('span', null, t('arrival.title'))),
      h('div', { class: 'gather-dest' }, t('arrival.note')));
    G.arrival = true;
    // 大会はまだ始まっていないので、上の帯（日付・時刻・次の予定・手帳）は隠す（style.css の .fc-arrival）
    document.body.classList.add('fc-arrival');
    G.fieldVisible = true;
    G.fieldActive = true;
    G.ui.hudShow(true);
    panel = openLayer(h('div', null, el), { modal: false, name: 'arrivalPanel' });
    G.cutscene = (dt: number) => {
      if (done || clockPaused()) return;
      moveActor(s, s.actors.hero, dt, speedOf('hero'));
      G.ui.hudUpdate();
    };
  });
}
