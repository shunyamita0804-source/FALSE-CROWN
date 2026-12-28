/**
 * NPC の方から誘いに来る出来事の流れ（2026-12-28 本人）。決まりは core/callon.ts、台詞は data/callon.json。
 * 毎コマ callTick：相手を決める → その人が歩いて主人公の所まで来る（個室にいれば扉をノックする）→ 立ち止まった所で声をかける →
 * 受けると、先に立って行き先まで歩き、着いたら待つ → 主人公が近づくと場面・食事・遊びが始まる。
 * 目の前で湧かない・瞬間移動しない：最初から最後まで自分の足で歩く。来なければ待つのをやめ、次に話した時に一言だけ言う。
 */
import { Sound } from '../audio/audio';
import { noteAfter } from '../core/afterline';
import { fillChat, heroStill, noteAnyApproach, noteTalkClosed, approachedRecently } from '../core/approachChat';
import {
  applyCall, CALL_UI, callLine, CALLON, CALLON_DATA, callOf, callScene, callTime, endCall, noteAsked, planCall, SPOTS, syncCallAfter, type CallNow, type LineT,
} from '../core/callon';
import { clockMinutes } from '../core/clock';
import { itemName } from '../core/life';
import { engineOf } from '../core/runner';
import { noteSceneEnd, noteTalkedWith, sceneBreath } from '../core/sceneHold';
import { shortName } from '../core/state';
import type { GameState } from '../core/types';
import type { NpcId } from '../data/characters';
import { lineText } from '../i18n/data';
import { t } from '../i18n/i18n';
import { heroSideTile } from '../npc/brain';
import { fixCalls } from '../npc/lineCtx';
import { choose, toast } from '../ui/dom';
import { pairing } from '../ui/pairtalk';
import { playDice, playOne, playPushup, SUB_MINUTES } from '../ui/subhub';
import { doorApproach, ROOMS } from '../world/maps';
import { freezeCast, inCubicle, onStage } from '../world/presence';
import { homeOf, isPrivateRoom, placeTitle } from '../world/rooms';
import { dirTo, distance, moveActor, setPathTo, setRouteTo, speedOf } from '../world/sim';
import { eatMeal, G, type StoryLine } from './game';
import { fillLine } from './life';
import { canHaveMeal } from './meal';

let busy = false;
let lastSim = -1;
let bubbled = -1e12;
let nearAt = 0;
/** 最後に静かにやめた誘いと理由（点検用） */
export let lastDrop = '';
/** 誘いの場面の最中か */
export const callHolding = (): boolean => busy;

// ---------------- 台詞 ----------------

type Vars = Record<string, string>;
function varsOf(s: GameState, cur: CallNow): Vars {
  return {
    you: shortName(s, 'hero'), name: shortName(s, cur.npc), room: placeTitle(s, cur.room === 'here' ? s.actors.hero.pos.room : cur.room),
    game: cur.kind === 'game' ? engineOf(cur.id).name : '', who: (cur.who ?? []).map((n) => shortName(s, n)).join(t('eng.listSep')), min: String(SUB_MINUTES),
  };
}
const say = (npc: NpcId, [text, expr]: LineT, v: Vars): StoryLine =>
  expr ? { speaker: npc, text: fillLine(fixCalls(npc, fillChat(lineText(text), v, npc))), expr } : { speaker: 'narrator', text: fillLine(fillChat(lineText(text), v)) };
const ui = (k: string, v: Vars = {}): string => fillLine(fillChat(lineText(CALL_UI[k]), v));

// ---------------- 歩く ----------------

/** この間は、考え事もほかの出来事への呼び出しも受けない */
export function hold(s: GameState, npc: NpcId): void {
  const a = s.actors[npc];
  a.busyUntil = s.simTime + 700;
  a.sceneUntil = s.simTime + 700;
  a.goal = undefined;
}
export function letGo(s: GameState, npc: NpcId, rest = 2500): void {
  const a = s.actors[npc];
  if (!a) return;
  a.sceneUntil = undefined;
  a.busyUntil = s.simTime + rest;
  a.path = [];
  a.route = [];
  if (a.bubble?.text === '！') a.bubble = undefined;
}
export function face(s: GameState, npc: NpcId): void {
  const a = s.actors[npc], h = s.actors.hero;
  if (!a.step && a.pos.room === h.pos.room && (a.pos.x !== h.pos.x || a.pos.y !== h.pos.y)) a.pos.dir = dirTo(a.pos.x, a.pos.y, h.pos.x, h.pos.y);
}
/** 部屋（とマス）へ歩く。着いて立ち止まっていれば true。行けない時は null */
export function goTo(s: GameState, npc: NpcId, room: string, to: { x: number; y: number } | null, stop: number, dt: number): boolean | null {
  const a = s.actors[npc];
  if (a.pos.room !== room) {
    if (!a.step && a.route[a.route.length - 1] !== room) { a.path = []; if (!setRouteTo(s, a, room)) return null; }
    moveActor(s, a, dt, speedOf(npc));
    return false;
  }
  if (a.route.length) a.route = [];
  if (!to) { if (a.step) moveActor(s, a, dt, speedOf(npc), true); return !a.step; }
  const d = Math.abs(a.pos.x - to.x) + Math.abs(a.pos.y - to.y);
  if (d <= stop) { a.path = []; if (a.step) moveActor(s, a, dt, speedOf(npc), true); return !a.step; }
  if (!a.step) {
    const end = a.path[a.path.length - 1];
    // 相手が動いたら、道を引き直す
    if (!end || Math.abs(end.x - to.x) + Math.abs(end.y - to.y) > stop) {
      if (!setPathTo(s, a, to.x, to.y)) return stop > 1 ? null : true;
      if (stop > 0) a.path.splice(Math.max(1, a.path.length - stop + 1));
      if (!a.path.length) return true;
    }
  }
  moveActor(s, a, dt, speedOf(npc));
  return false;
}

// ---------------- 毎コマ ----------------

/** otherHold＝ほかの大きな出来事（夜の出来事・番組・水回りなど）の最中。始めず、途中なら静かにやめる */
export function callTick(otherHold: boolean): void {
  const s = G.state;
  if (!s || busy) return;
  const dt = lastSim < 0 || s.simTime < lastSim ? 0 : Math.min(100, s.simTime - lastSim);
  lastSim = s.simTime;
  if (s.phase === 'curfew') return;
  syncCallAfter(s);
  const c = callOf(s);
  let cur = c.cur;
  if (!cur) {
    if (s.simTime < c.next || G.heroBusy || otherHold || pairing() || sceneBreath(s) || approachedRecently(s)) return;
    cur = planCall(s) ?? undefined;
    if (!cur) { c.next = Math.max(c.next, s.simTime + 4000); return; }
    nearAt = 0;
  }
  const npc = cur.npc, a = s.actors[npc], hero = s.actors.hero;
  if (!a?.alive || a.house !== hero.house || cur.day !== s.day || otherHold || inCubicle(s, npc) || (cur.phase === 'seek' && !callTime(s))) { drop(s, cur, otherHold ? 'other' : !a?.alive || a.house !== hero.house ? 'house' : inCubicle(s, npc) ? 'cubicle' : 'time'); return; }
  hold(s, npc);
  noteAnyApproach(s);
  if (cur.phase === 'seek') seek(s, cur, dt);
  else lead(s, cur, dt);
}

/** 静かにやめる（声をかける前・ほかの出来事が始まった・棟が替わった） */
function drop(s: GameState, cur: CallNow, why = ''): void {
  lastDrop = `${cur.kind}:${cur.id}:${cur.phase}:${why}`;
  letGo(s, cur.npc, 800);
  endCall(s);
}

/** 主人公の個室の扉の前（廊下側） */
function heroDoor(s: GameState): { x: number; y: number } | null {
  const d = ROOMS.living_hallway.doors.find((x) => x.to === homeOf(s, 'hero'));
  return d ? doorApproach(ROOMS.living_hallway, d)[0] : null;
}

function seek(s: GameState, cur: CallNow, dt: number): void {
  const hero = s.actors.hero, npc = cur.npc, a = s.actors[npc];
  if (s.simTime > cur.until) { drop(s, cur); return; }
  const inside = isPrivateRoom(hero.pos.room);
  // 個室にいる：廊下から扉をノックする（部屋へは入らない）。その場で話すだけの用なら、出てくるまで来ない
  if (inside && cur.room === 'here') { drop(s, cur); return; }
  const door = inside ? heroDoor(s) : null;
  if (inside && !door) { drop(s, cur); return; }
  // 主人公の左右の隣へ来る（真下に立つと、絵が主人公に重なる）。空いていなければ 2 マス手前
  const beside = !door && a.pos.room === hero.pos.room && (a.pos.y !== hero.pos.y || Math.abs(a.pos.x - hero.pos.x) !== 1) ? heroSideTile(s, a, hero) : null;
  const there = goTo(s, npc, door ? 'living_hallway' : hero.pos.room, door ?? beside ?? hero.pos, door ? 1 : beside ? 0 : CALLON.near, dt);
  if (there === null) { drop(s, cur); return; }
  if (door) {
    if (there && !G.heroBusy && !sceneBreath(s) && !pairing() && heroStill(s)) void ask(s, cur, true);
    return;
  }
  if (a.pos.room === hero.pos.room && distance(a, hero) <= 7 && s.simTime - bubbled > 6000) {
    bubbled = s.simTime;
    a.bubble = { text: lineText(CALL_UI.bubble), until: s.simTime + 2600 };
  }
  if (!there) { nearAt = 0; return; }
  face(s, npc);
  nearAt ||= s.simTime;
  if (s.simTime - nearAt < 300 || !heroStill(s) || G.heroBusy || sceneBreath(s) || pairing() || !onStage(s, npc)) return;
  void ask(s, cur, false);
}

function lead(s: GameState, cur: CallNow, dt: number): void {
  const hero = s.actors.hero, npc = cur.npc, a = s.actors[npc];
  // 知らせに来た人は、主人公がその部屋に入ったら役目が済む（あとは、そこの出来事がいつもどおり始まる）
  if (cur.kind === 'fetch' && hero.pos.room === cur.room) { letGo(s, npc); endCall(s); return; }
  // 食事は、着く前に別の人と食べたら終わり
  if (cur.kind === 'meal' && hero.pos.room === cur.room && !canHaveMeal(s)) { drop(s, cur); return; }
  if (s.simTime > cur.until) { giveUp(s, cur); return; }
  const same = hero.pos.room === a.pos.room;
  // 同じ部屋で遅れている間は、振り返って待つ
  const lag = same && a.pos.room !== cur.room && distance(a, hero) > 8;
  let there: boolean | null = false;
  if (lag) { if (a.step) moveActor(s, a, dt, speedOf(npc), true); else face(s, npc); }
  else there = goTo(s, npc, cur.room, cur.x === undefined ? null : { x: cur.x, y: cur.y! }, 1, dt);
  if (there === null) { drop(s, cur, 'path'); return; }
  if (!there) return;
  if (!a.bubble || a.bubble.until <= s.simTime) a.bubble = { text: '！', until: s.simTime + 1500 };
  face(s, npc);
  if (!G.heroBusy && !pairing() && same && distance(a, hero) <= CALLON.start && !hero.step && onStage(s, npc, cur.room)) void begin(s, cur);
}

/** 主人公が来なかった */
function giveUp(s: GameState, cur: CallNow): void {
  const npc = cur.npc;
  letGo(s, npc);
  endCall(s);
  if (cur.kind === 'fetch') return;
  toast(ui('gone', varsOf(s, cur)), 'info', 3000);
  const [text, expr] = callLine(npc, 'stood');
  noteAfter(s, npc, { id: 'callon:stood', tone: 'light', lines: [[text, expr]] });
}

// ---------------- 声をかける ----------------

async function ask(s: GameState, cur: CallNow, door: boolean): Promise<void> {
  if (busy) return;
  busy = true;
  G.heroBusy = true;
  const npc = cur.npc, v = varsOf(s, cur);
  const sc = cur.kind === 'scene' ? callScene(npc, cur.id) : undefined;
  const line = sc ? sc.call : callLine(npc, cur.kind === 'fetch' ? (cur.who!.length > 1 ? 'fetch' : 'fetch1') : (cur.kind as 'meal' | 'game'));
  freezeCast([npc], true);
  let go = false;
  try {
    noteAsked(s, cur);
    if (door) Sound.knock(); else Sound.se('notice');
    const said = say(npc, line, v);
    await G.ui.playStory([...(door ? [{ speaker: 'narrator', text: ui('knock') }, { speaker: 'narrator', text: ui('door', v) }] : []), said]);
    if (G.state !== s) return;
    const here = cur.room === 'here';
    const yes = here ? 'listen' : cur.kind === 'meal' ? 'eat' : cur.kind === 'game' ? 'play' : cur.kind === 'fetch' ? 'see' : 'yes';
    go = await choose<boolean>(ui(here ? 'here' : 'title', v), said.text, [{ label: ui(yes, v), value: true, kind: 'primary' as const }, { label: ui('no'), value: false, kind: 'secondary' as const }], { cancel: false });
    if (G.state !== s) return;
    if (!go) await G.ui.playStory([say(npc, callLine(npc, 'no'), v)]);
    else if (here && sc) await scene(s, cur, v);
    else await G.ui.playStory([say(npc, callLine(npc, 'go'), v)]);
  } finally {
    freezeCast([npc], false);
    busy = false;
    G.heroBusy = false;
    met(s, npc);
  }
  if (G.state !== s) return;
  if (!go || cur.room === 'here') { letGo(s, npc); endCall(s); if (go) noteSceneEnd(s); G.save(); return; }
  cur.phase = 'lead';
  cur.until = s.simTime + CALLON.wait;
  s.actors[npc].path = [];
  s.actors[npc].route = [];
  toast(ui(cur.room === s.actors.hero.pos.room ? 'close' : 'follow', v), 'info', 4200);
  G.save();
}

/** 話した印（すぐ後のあいさつが「初めまして」「おはよう」にならないように） */
function met(s: GameState, npc: NpcId): void {
  if (G.state !== s) return;
  s.flags[`heroTalk:${s.day}:${npc}`] = clockMinutes(s);
  s.flags[`heroMet_${npc}`] = true;
  noteTalkedWith(npc, s.simTime);
  noteTalkClosed(s);
}

// ---------------- 行き先で ----------------

async function begin(s: GameState, cur: CallNow): Promise<void> {
  if (busy) return;
  const npc = cur.npc;
  if (cur.kind === 'scene') {
    busy = true;
    G.heroBusy = true;
    freezeCast([npc], true);
    try { await scene(s, cur, varsOf(s, cur)); } finally { freezeCast([npc], false); busy = false; G.heroBusy = false; met(s, npc); }
  } else {
    busy = true;
    letGo(s, npc);
    endCall(s);
    try {
      if (cur.kind === 'meal') await eatMeal([npc], true);
      else if (cur.kind === 'game') await (cur.id === 's07' ? playDice([npc]) : cur.id === 's08' ? playPushup(npc) : playOne(cur.id, npc));
    } finally { busy = false; met(s, npc); }
  }
  if (G.state !== s) return;
  if (cur.kind === 'scene') { letGo(s, npc); endCall(s); }
  noteSceneEnd(s);
  G.save();
}

/** 場面：前置き → 主人公が選ぶ → 相手の反応 → もらった品・教わった事 */
async function scene(s: GameState, cur: CallNow, v: Vars): Promise<void> {
  const npc = cur.npc, sc = callScene(npc, cur.id);
  if (!sc) return;
  await G.ui.playStory(sc.pre.map((l) => say(npc, l, v)));
  if (G.state !== s) return;
  const i = await choose<number>(shortName(s, npc), say(npc, [sc.q], v).text, sc.options.map((o, value) => ({
    label: say(npc, [o.label], v).text, value, kind: 'secondary' as const, hint: o.min ? t('life.pairMin', { min: o.min }) : undefined,
  })), {});
  if (G.state !== s) return;
  const o = sc.options[i];
  await G.ui.playStory(o.react.map((l) => say(npc, l, v)));
  if (G.state !== s) return;
  const r = applyCall(s, npc, sc, o);
  const tail: StoryLine[] = [];
  if (r.tip) {
    const w = { ...v, o: shortName(s, r.tip.o), item: itemName(r.tip.item) };
    tail.push(say(npc, callLine(npc, 'tip'), w), { speaker: 'narrator', text: ui('learn', w) });
  }
  if (r.got) tail.push({ speaker: 'narrator', text: ui(r.full ? 'full' : 'got', { item: itemName(r.got) }) });
  if (tail.length) await G.ui.playStory(tail);
  if (o.min) toast(t('life.troubleTime', { min: o.min }), 'info', 2400);
}

/** 誘いに来ている人・行き先で待っている人に、主人公の方から話しかけた。扱ったら true（ふつうの会話を開かない） */
export function callInteract(npc: NpcId): boolean {
  const s = G.state;
  if (!s || busy) return false;
  const cur = callOf(s).cur;
  if (cur?.npc !== npc) return false;
  if (cur.phase === 'seek') {
    if (!callTime(s) || !onStage(s, npc)) return false;
    void ask(s, cur, false);
  } else if (cur.kind !== 'fetch' && s.actors[npc].pos.room === cur.room && s.actors.hero.pos.room === cur.room && (cur.kind !== 'meal' || canHaveMeal(s))) void begin(s, cur);
  else toast(ui('follow', varsOf(s, cur)), 'info', 2600);
  return true;
}

// ---------------- 開発メニュー・点検用 ----------------

/** すぐ誘いに来る状態にする（id は場面の id、meal、game:遊びの id） */
export function devCall(s: GameState, npc: NpcId, id: string): void {
  const c = callOf(s), prison = s.actors.hero.house === 'prison';
  const kind = id === 'meal' ? 'meal' : id.startsWith('game:') ? 'game' : 'scene';
  const at = kind === 'meal' ? (prison ? 'cells.table' : 'dining.table') : kind === 'game' ? (id === 'game:s08' ? 'cells.mat' : prison ? 'cells.dice' : 'game.table') : callScene(npc, id)!.at;
  const a = s.actors[npc];
  a.goal = undefined;
  a.sceneUntil = undefined;
  c.next = s.simTime;
  c.n = 99; // 確かめる間は、ほかの人の誘いを始めない
  c.cur = { kind, npc, id: id.replace('game:', ''), phase: 'seek', until: s.simTime + CALLON.seek, day: s.day, dayPhase: s.phase, ...(at === 'here' ? { room: 'here' } : SPOTS[at]) };
}
export const CALL_LIST: { npc: NpcId; id: string; wing: 'living' | 'prison'; time?: string; hero?: 'm' | 'f' }[] =
  Object.entries(CALLON_DATA.people).flatMap(([npc, p]) => p!.scenes.map((x) => ({ npc: npc as NpcId, id: x.id, wing: x.wing, time: x.time, hero: x.hero })));
