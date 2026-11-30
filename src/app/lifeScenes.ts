/**
 * 生活パートの第2弾の流れ：困りごとと、NPC どうしの出来事。決まりは core/lifeScenes.ts、台詞は data/life_scenes.json。
 * - 毎フレーム lifeSceneTick（app/game.ts の tick）：その日の困っている人と話し込む 2 人を決め、決めた部屋に留める。
 *   頭の上に「…」。主人公の見ていない所で部屋へ移す（目の前で瞬間移動はしない）。
 * - 困っている人に話しかける（個室ならノックする）と困りごとの場面（troubleScene）。
 * - 話し込んでいる 2 人に近づくと、その場面が始まる（pairScene）。
 * 場面の間は画面の層が時計を止める。
 */
import { G } from './game';
import { fillLine, toStory } from './life';
import { t } from '../i18n/i18n';
import { Sound } from '../audio/audio';
import { choose, toast } from '../ui/dom';
import { type NpcId } from '../data/characters';
import { shortName } from '../core/state';
import { distance, placeIn } from '../world/sim';
import { ROOMS } from '../world/maps';
import { homeOf, roomTitle } from '../world/rooms';
import {
  castLines, finishPair, sceneById, sceneTime, scenesOf, solveTrouble, todaysPair, todaysTrouble, troubleHelpers, troubleOf, troubledNpc,
} from '../core/lifeScenes';
import type { GameState } from '../core/types';

const HOLD = 3000;
/** 話し込む 2 人に、これだけ近づくと場面が始まる（マス） */
const NEAR = 5;
let busy = false;

/** その人を部屋に留める（「…」の吹き出しつき）。まだ部屋にいなければ、主人公から見えない時だけ移す */
function holdIn(s: GameState, npc: NpcId, room: string): boolean {
  const a = s.actors[npc];
  const hero = s.actors.hero;
  if (!a?.alive) return false;
  if (a.pos.room !== room) {
    if (hero.pos.room === a.pos.room || hero.pos.room === room || a.goal?.target === 'hero') return false;
    placeIn(s, npc, room);
  }
  a.busyUntil = s.simTime + HOLD;
  a.goal = undefined;
  a.path = [];
  a.route = [];
  a.bubble = { text: '…', until: s.simTime + HOLD };
  return true;
}

const inLiving = (s: GameState) => ROOMS[s.actors.hero.pos.room]?.area === 'living';

export function lifeSceneTick(): void {
  const s = G.state;
  if (!s || busy || !sceneTime(s)) return;
  const tr = todaysTrouble(s, (n) => homeOf(s, n));
  if (tr && !tr.done && troubledNpc(s) === tr.npc) {
    const held = holdIn(s, tr.npc, tr.room);
    if (held && !tr.told && inLiving(s) && s.actors.hero.pos.room !== tr.room) {
      tr.told = true;
      toast(fillLine(troubleOf(tr.npc)!.rumor), 'info', 4200);
    }
  }
  const st = todaysPair(s);
  if (st && !st.done) {
    const okA = holdIn(s, st.a, st.room);
    const okB = holdIn(s, st.b, st.room);
    if (okA && okB && !st.told && inLiving(s) && s.actors.hero.pos.room !== st.room) {
      st.told = true;
      toast(t('life.pairRumor', { a: shortName(s, st.a), b: shortName(s, st.b), room: roomTitle(s, st.room) }), 'info', 4200);
    }
    const hero = s.actors.hero;
    if (okA && okB && hero.pos.room === st.room && !G.heroBusy
      && (distance(hero, s.actors[st.a]) <= NEAR || distance(hero, s.actors[st.b]) <= NEAR)) void pairScene();
  }
}

function release(s: GameState, ...ids: NpcId[]): void {
  for (const id of ids) {
    const a = s.actors[id];
    if (!a) continue;
    a.busyUntil = s.simTime + 1500;
    a.bubble = undefined;
  }
}

/** 困っている人に話しかけた（または個室の扉を叩いた） */
export async function troubleScene(npc: NpcId): Promise<void> {
  const s = G.state!;
  const tr = troubleOf(npc);
  if (!tr || busy) return;
  busy = true;
  G.heroBusy = true;
  try {
    Sound.se('notice');
    await G.ui.playStory(toStory(tr.pre));
    const helpers = troubleHelpers(s, npc, s.actors.hero.pos.room);
    if (helpers.length) await G.ui.playStory([{ speaker: helpers[0], text: fillLine(tr.hint), expr: 'think' }]);
    const pick = await choose(t('life.troubleTitle', { name: shortName(s, npc) }), fillLine(tr.q),
      tr.options.map((o, i) => ({ label: fillLine(o.label), value: i, kind: 'secondary' as const })), {});
    const o = tr.options[pick];
    await G.ui.playStory([...toStory(o.lines), ...toStory(o.ok ? tr.ok : tr.ng)]);
    solveTrouble(s, npc, o.ok, helpers);
    if (o.ok && helpers.length) toast(t('life.troubleHelped', { names: helpers.map((h) => shortName(s, h)).join('・') }), 'good', 2800);
    release(s, npc);
    G.save();
  } finally {
    busy = false;
    G.heroBusy = false;
  }
}

/** 話し込んでいる 2 人に近づいた */
async function pairScene(): Promise<void> {
  const s = G.state!;
  const st = scenesOf(s).staged;
  const sc = st && sceneById(st.id);
  if (!st || !sc || st.done || busy) return;
  busy = true;
  G.heroBusy = true;
  try {
    Sound.se('notice', { volume: 0.5 });
    await G.ui.playStory(toStory(castLines(sc.pre, st.a, st.b)));
    const pick = await choose(t('life.pairTitle', { a: shortName(s, st.a), b: shortName(s, st.b) }), fillLine(castLines([{ s: 'narrator', t: sc.q }], st.a, st.b)[0].t),
      sc.options.map((o, i) => ({ label: fillLine(castLines([{ s: 'narrator', t: o.label }], st.a, st.b)[0].t), value: i, kind: 'secondary' as const })), {});
    const o = sc.options[pick];
    await G.ui.playStory(toStory(castLines([...o.lines, ...(sc.post ?? [])], st.a, st.b)));
    finishPair(s, st, o);
    release(s, st.a, st.b);
    G.save();
  } finally {
    busy = false;
    G.heroBusy = false;
  }
}
