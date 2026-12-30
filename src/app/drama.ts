/**
 * 揉め事と良い出来事の流れ（2026-12-23 本人）。決まりは core/drama.ts、台本は data/drama_1223.json。
 * 毎コマ dramaTick（app/lifeScenes.ts の lifeSceneTick から）：
 * - その日の場面に出る人を部屋に集めて留め、主人公が近づくと場面を始める（集め方は「話し込む 2 人」と同じ。目の前で湧かない）
 * - 個室への誘い：受けると、相手が先に部屋へ戻って待つ。主人公が歩いて部屋に入ると続きが始まる。ふつうの「2 人で話そう」とは別
 * - ワットの付きまとい：ココ（ときどきモニカ）の少し後ろを歩き、個室に入ると廊下の向かいの壁ぎわで待つ
 * - 普段の一言：レックスが女性に命令する、モニカが言いふらす、ワットが知りすぎている。頭の上の吹き出しだけで、場面は止めない
 */
import { Sound } from '../audio/audio';
import { afterDue, noteAfter, sameDayWords, takeAfter } from '../core/afterline';
import { asleep } from '../core/morning';
import { CLOCK, clockMinutes } from '../core/clock';
import {
  lastFallen, applyCall, applyDrama, BARK, callables, COCO, ctxOf, DRAMA, DRAMA_DATA, DRAMA_UI, dramaById, dramaOf, dramaSay, dramaText, fadeAccuse, finishDrama, hourOk,
  inTable, MONICA, nextBark, noteDramaAfter, optionOpen, prepareOption, REX, REX_TARGETS, stageOf, tableLines, todaysDrama, voices, waitLine, WATT, wattStalks, whoIs,
  type DramaCtx, type DramaLine, type DramaScene, type DramaStage, type PlayLine,
} from '../core/drama';
import { heroWing, pairTime, wingNpcs } from '../core/lifeScenes';
import { markCircle } from '../core/nightCircle';
import { aliveNpcs, shortName } from '../core/state';
import { tvOf } from '../core/tvshow';
import type { Actor, GameState } from '../core/types';
import { NPC_BY_ID, type NpcId } from '../data/characters';
import { t } from '../i18n/i18n';
import { lineText } from '../i18n/data';
import { getLang } from '../i18n/i18n';
import { watchQuiet } from '../npc/smalltalk';
import { addInvite, endInvite } from '../npc/social';
import { choose, fade, toast } from '../ui/dom';
import { canEnter } from '../world/access';
import { doorApproach, ROOMS } from '../world/maps';
import { awaitsHero, engaged, freezeCast, inCubicle, onStage, seenRecently, summonable } from '../world/presence';
import { homeOf, isPrivateRoom, placeTitle } from '../world/rooms';
import { distance, dirTo, enterDoor, moveActor, placeIn, setPathTo, setRouteTo, speedOf } from '../world/sim';
import { arrowHolding } from './arrowNight';
import { birthdayHolding } from './birthday';
import { G, type StoryLine } from './game';
import { fillLine } from './life';
import { nightCircleHolding } from './nightCircle';
import { nightEventHolding } from './nightEvents';
import { gatheringHolding } from './gathering';
import { assemble, castCallable, release } from './stage';
import { tvHolding } from './tvshow';
import { washHolding } from './washEvents';
import { lateReserved } from '../core/lateNights';
import { callFetching } from '../core/callon';
import { loverCallDue } from '../core/lover';
import { claimed, mayHold, newHoldSpell, noteSceneEnd, sceneBreath } from '../core/sceneHold';
import { zukanSee } from './zukan';
import { pairing } from '../ui/pairtalk';

/** 主人公がこれだけ近づくと始まる（マス） */
const NEAR = 5;
const HOLD = 3000;
/** 場面の人たちを留めている長さ（core/sceneHold.ts） */
const spell = newHoldSpell();
let busy = false;
let lastSim = -1;

/** 場面の最中か */
export const dramaHolding = (): boolean => busy;

const otherHold = (): boolean => nightEventHolding() || gatheringHolding() || arrowHolding() || birthdayHolding() || nightCircleHolding() || tvHolding() || washHolding();
const areaOf = (s: GameState): string | undefined => ROOMS[s.actors.hero.pos.room]?.area;
const heroAtHome = (s: GameState): boolean => areaOf(s) === (heroWing(s) === 'prison' ? 'prison' : 'living');
const free = (s: GameState, id: NpcId): boolean => !inCubicle(s, id) && !engaged(id, s) && s.actors[id].goal?.target !== 'hero' && !awaitsHero(s.actors[id]);
const names = (s: GameState, ids: readonly NpcId[]): string => ids.map((n) => shortName(s, n)).join(t('eng.listSep'));

// ---------------- 動かす・留める ----------------

/** その場に立たせておく（考えも歩きもしない） */
function pin(s: GameState, id: NpcId, ms = 500, scene = false): void {
  const a = s.actors[id];
  a.busyUntil = Math.max(a.busyUntil ?? 0, s.simTime + ms);
  if (scene) a.sceneUntil = s.simTime + ms;
  a.goal = undefined;
  a.path = [];
  a.route = [];
}

function face(a: Actor, x: number, y: number): void {
  if (!a.step && (a.pos.x !== x || a.pos.y !== y)) a.pos.dir = dirTo(a.pos.x, a.pos.y, x, y);
}

/** 相手の stop マス手前まで歩く。着いたら true（着いたら相手の方を向く） */
export function walkTo(s: GameState, id: NpcId, to: { x: number; y: number }, stop: number, dt: number): boolean {
  const a = s.actors[id];
  const d = Math.abs(a.pos.x - to.x) + Math.abs(a.pos.y - to.y);
  a.busyUntil = Math.max(a.busyUntil ?? 0, s.simTime + 400);
  a.goal = undefined;
  a.route = [];
  if (d <= stop && !a.step) { a.path = []; face(a, to.x, to.y); return true; }
  if (!a.path.length && !a.step) {
    if (!setPathTo(s, a, to.x, to.y)) return true;
    a.path.splice(Math.max(1, a.path.length - Math.max(0, stop - 1)));
    if (!a.path.length) return true;
  }
  moveActor(s, a, dt, speedOf(id));
  return false;
}

/** 廊下で、その人の扉の向かい（少し離れた壁ぎわ） */
export function doorFront(s: GameState, npc: NpcId): { x: number; y: number } | null {
  const r = ROOMS.living_hallway;
  const door = r.doors.find((d) => d.to === homeOf(s, npc));
  if (!door) return null;
  const at = doorApproach(r, door)[0];
  // 上の列の扉は下へ、下の列の扉は上へ、2 マス離れて立つ（扉の前はふさがない）
  return { x: at.x + 1, y: at.y + (door.dir === 'up' ? 2 : -2) };
}

/** 場面に出る人を部屋に集めて留める。全員そろって立ち止まっていれば true */
function gather(s: GameState, ids: readonly NpcId[], room: string, dt: number, spot?: { x: number; y: number }): boolean {
  const hero = s.actors.hero;
  // 先に全員を確かめる（一人だけ部屋へ移して、もう一人が来ない事にしない）
  for (const id of ids) {
    const a = s.actors[id];
    if (!a?.alive || inCubicle(s, id) || a.goal?.target === 'hero' || awaitsHero(a)) return false;
    if (a.pos.room === room) { if (engaged(id) || ((a.sceneUntil ?? 0) > s.simTime && !held.has(id))) return false; continue; }
    if (hero.pos.room === room || !summonable(s, id, room)) return false;
  }
  const lead = s.actors[ids[0]];
  let ok = true;
  for (const [i, id] of ids.entries()) {
    const a = s.actors[id];
    if (a.pos.room !== room) placeIn(s, id, room, i === 0 ? spot : { x: lead.pos.x + (i % 2 ? 1 : -1), y: lead.pos.y });
    held.add(id);
    a.sceneUntil = s.simTime + HOLD;
    // 離れて立っている時は、歩いて集まる（奈落棟は同じ広い部屋に散らばっている）
    if (i > 0 && !a.step && Math.abs(a.pos.x - lead.pos.x) + Math.abs(a.pos.y - lead.pos.y) <= 3) { pin(s, id, HOLD, true); face(a, lead.pos.x, lead.pos.y); }
    else if (i > 0) { if (!walkTo(s, id, lead.pos, 2, dt)) ok = false; }
    else {
      if (a.step) { moveActor(s, a, dt, speedOf(id), true); ok = false; }
      pin(s, id, HOLD, true);
      const b = ids[1] && s.actors[ids[1]];
      if (b && b.pos.room === room) face(a, b.pos.x, b.pos.y);
    }
    // 近づくと場面が始まる人だけ「！」（ただの立ち話の「…」と見分けがつかなかった。2026-12-25）
    a.bubble = { text: i === 0 ? '！' : '…', until: s.simTime + HOLD };
  }
  return ok;
}
/** いまこちらで留めている人 */
const held = new Set<NpcId>();
function letGo(s: GameState): void {
  for (const id of held) {
    const a = s.actors[id];
    if (!a) continue;
    a.sceneUntil = undefined;
    if (a.bubble?.text === '…' || a.bubble?.text === '！') a.bubble = undefined;
    a.busyUntil = s.simTime + 800;
  }
  held.clear();
}

// ---------------- 毎コマ ----------------

export function dramaTick(): void {
  const s = G.state;
  if (!s || busy) return;
  const dt = lastSim < 0 || s.simTime < lastSim ? 0 : Math.min(100, s.simTime - lastSim);
  lastSim = s.simTime;
  if (!pairTime(s)) { if (held.size) letGo(s); stopStalk(s); return; }
  fadeAccuse(s);
  visitTick(s, dt);
  confineTick(s);
  stalkTick(s, dt);
  barkTick(s, dt);
  stageTick(s, dt);
}

function stageTick(s: GameState, dt: number): void {
  const d = dramaOf(s);
  if (d.visit || s.simTime - (d.endAt ?? -1e12) < DRAMA.gap) return;
  const st = todaysDrama(s);
  const sc = st && dramaById(st.id);
  // 残り4人以下で、相手との1対1の場面（app/lateNights.ts）が近い間は、別の部屋で待たせない
  if (!st || !sc || st.done || !hourOk(s, sc) || lateReserved(s, clockMinutes(s))) { if (held.size) letGo(s); return; }
  const ids = stageOf(sc, st.vars);
  // 主人公が来ないまま長く待たせない。恋人が誘いに来る時間は、恋人をここで待たせない
  if (!mayHold(spell, `${s.seed}:${s.day}:${st.id}`, s.simTime, s.actors.hero.pos.room === st.room || callFetching(s, st.room)) || claimed(ids, s.simTime) || ids.includes(loverCallDue(s, clockMinutes(s)) as NpcId)) { if (held.size) letGo(s); return; }
  // 扉ごしに話す人（付きまとわれている人）は、自分の個室にいる
  let spot: { x: number; y: number } | undefined;
  for (const [r, how] of Object.entries(sc.with ?? {})) {
    if (how !== 'home') continue;
    const v = whoIs(r, st.vars)!;
    const home = homeOf(s, v);
    if (asleep(s, v)) return; // 扉ごしに話す人が、まだ眠っている
    if (s.actors[v].pos.room !== home) { if (!summonable(s, v, home) || seenRecently(s, v)) return; placeIn(s, v, home); }
    pin(s, v, HOLD, true);
    held.add(v);
    spot = doorFront(s, v) ?? undefined;
  }
  if (!gather(s, ids, st.room, dt, spot)) return;
  const hero = s.actors.hero;
  if (!st.told && heroAtHome(s) && hero.pos.room !== st.room) {
    st.told = true;
    const x = ctxOf(st, []);
    const txt = sc.rumor ? fillLine(dramaText(s, sc.rumor, x))
      : ids.length === 2 ? t('life.pairRumor', { a: shortName(s, ids[0]), b: shortName(s, ids[1]), room: placeTitle(s, st.room) })
        : ids.length > 2 ? t('life.groupRumor', { names: names(s, ids), room: placeTitle(s, st.room) })
          : fillLine(DRAMA_UI.oneRumor).replace('{a}', shortName(s, ids[0])).replace('{room}', placeTitle(s, st.room));
    toast(txt, 'info', 4200);
  }
  if (G.heroBusy || sceneBreath(s) || pairing() || otherHold() || hero.pos.room !== st.room) return;
  if (ids.every((n) => onStage(s, n, st.room)) && ids.some((n) => distance(hero, s.actors[n]) <= NEAR)) void playDrama(st);
}

/** 「！」を出して待っている場面の人に、こちらから話しかけた：ふつうの会話ではなく、その場面を始める（app/game.ts） */
export function dramaInteract(npc: NpcId): boolean {
  const s = G.state;
  if (!s || busy || !held.has(npc)) return false;
  const st = todaysDrama(s);
  const sc = st && dramaById(st.id);
  if (!st || !sc || st.done || s.actors.hero.pos.room !== st.room) return false;
  const ids = stageOf(sc, st.vars);
  if (!ids.includes(npc) || !ids.every((n) => s.actors[n].pos.room === st.room && !inCubicle(s, n))) return false;
  void playDrama(st);
  return true;
}

// ---------------- 場面を流す ----------------

const toLine = (l: PlayLine): StoryLine => ({ speaker: l.s, text: fillLine(l.t), expr: l.e });

/** 台本の行を順に流す。「駆けつける」で人を集め、その場の人の声は、そこにいる人から選ぶ */
async function runLines(s: GameState, lines: readonly DramaLine[], x: DramaCtx, main: readonly NpcId[], came: Set<NpcId>): Promise<void> {
  let buf: StoryLine[] = [];
  const flush = async () => { if (buf.length) { const b = buf; buf = []; await G.ui.playStory(b); } };
  for (const l of lines) {
    if (l.s === '+') {
      await flush();
      const room = s.actors.hero.pos.room;
      const who = pickCrowd(s, l.k!, l.n ?? 3, x, main, room);
      if (who.length) { await assemble(s, who, room); for (const n of who) { came.add(n); x.here.push(n); } }
    } else if (l.s === '*') buf.push(...voices(s, l.k!, l.n ?? 3, x, main).map(toLine));
    else buf.push(...dramaSay(s, l, x).map(toLine));
  }
  await flush();
}

/** その場に集まる人：表に台詞がある、同じ棟の、呼べる人から */
function pickCrowd(s: GameState, key: string, n: number, x: DramaCtx, main: readonly NpcId[], room: string): NpcId[] {
  const pool = wingNpcs(s).filter((id) => inTable(key, id) && !main.includes(id) && !x.here.includes(id) && castCallable(s, [id], room, 30_000));
  // 近くにいた人から（同じ部屋の人が先）
  return pool.sort((a, b) => Number(s.actors[b].pos.room === room) - Number(s.actors[a].pos.room === room) || ((s.seed ^ a.charCodeAt(5)) & 7) - ((s.seed ^ b.charCodeAt(5)) & 7) || a.localeCompare(b)).slice(0, n);
}

/** 個室の入口は部屋のいちばん下で、そのまま話すと 2 人が会話の窓に隠れる。部屋の中ほどまで通してから始める */
async function comeIn(s: GameState, host: NpcId): Promise<void> {
  const hero = s.actors.hero;
  const a = s.actors[host];
  const room = hero.pos.room;
  await fade(true, 220);
  if (G.state === s) {
    placeIn(s, 'hero', room, { x: hero.pos.x, y: hero.pos.y - 5 });
    placeIn(s, host, room, { x: hero.pos.x + 1, y: hero.pos.y });
    hero.path = [];
    a.path = [];
    face(hero, a.pos.x, a.pos.y);
    face(a, hero.pos.x, hero.pos.y);
  }
  await fade(false, 220);
}

/** 場面を始めから終わりまで */
export async function playDrama(st: DramaStage): Promise<void> {
  const s = G.state!;
  const sc = dramaById(st.id);
  if (!sc || busy) return;
  busy = true;
  G.heroBusy = true;
  dramaOf(s).hush = undefined;
  const main = sc.kind === 'visit' ? [st.vars.HO] : stageOf(sc, st.vars);
  const room = s.actors.hero.pos.room;
  const x = ctxOf(st, [...new Set([...main, ...wingNpcs(s).filter((n) => onStage(s, n, room))])]);
  const came = new Set<NpcId>();
  freezeCast(main, true);
  if (sc.kind === 'visit') await comeIn(s, st.vars.HO);
  const here = main.map((id) => s.actors[id]).filter((a) => a.pos.room === room);
  const focus = !G.camFocus && here.length > 0;
  if (focus) G.camFocus = { x: here.reduce((n, a) => n + a.pos.x, 0) / here.length, y: here.reduce((n, a) => n + a.pos.y, 0) / here.length + 1 };
  let visit: string | undefined;
  try {
    Sound.se('notice', { volume: 0.5 });
    if (sc.crowd) {
      const who = pickCrowd(s, sc.crowd[0], sc.crowd[1], x, main, room);
      if (who.length) { await assemble(s, who, room); for (const n of who) { came.add(n); if (!x.here.includes(n)) x.here.push(n); } }
    }
    await runLines(s, sc.pre, x, main, came);
    if (G.state !== s) return;
    visit = await answer(s, sc, st, x, main, came);
  } finally {
    if (focus) G.camFocus = null;
    freezeCast(main, false);
    release(s, [...came].filter((n) => !main.includes(n)));
    for (const n of main) held.add(n);
    letGo(s);
    busy = false;
    G.heroBusy = false;
    noteSceneEnd(s);
  }
  if (G.state !== s) return;
  if (sc.kind === 'visit') disperse(s, st.vars.HO, came);
  if (visit) startVisit(s, visit, main[0], st);
  G.save();
}

/** 選択肢を出し、選んだ結果まで流す。部屋へ行く約束をしたら、その場面の id を返す */
async function answer(s: GameState, sc: DramaScene, st: DramaStage, x: DramaCtx, main: readonly NpcId[], came: Set<NpcId>): Promise<string | undefined> {
  const say = (txt: string) => fillLine(dramaText(s, txt, x));
  let opt = sc.options[0];
  if (sc.options.length) {
    const open = sc.options.map((o, i) => ({ o, i, ok: optionOpen(s, o, x.vars) })).filter((r) => r.ok.ok || r.ok.need);
    const i = await choose(names(s, main.length ? main : [st.vars.HO]), say(sc.q ?? ''), open.map(({ o, i: v, ok }) => {
      const min = o.fx?.find((f) => f[0] === 'min')?.[1] as number | undefined;
      const cost = o.fx?.find((f) => f[0] === 'needpay')?.[1] as number | undefined;
      return {
        label: say(o.label), value: v, kind: 'secondary' as const, disabled: !ok.ok, why: ok.need ? t('talk.notEnough') : undefined,
        hint: [cost ? lineText(DRAMA_UI.costHint).replace('{n}', String(cost)) : '', min ? t('life.pairMin', { min }) : ''].filter(Boolean).join('　') || undefined,
      };
    }), {});
    if (G.state !== s) return undefined;
    opt = sc.options[i];
  }
  const cut = opt ? opt.lines.findIndex((l) => l.s === '>') : -1;
  const fx = [...(sc.fx ?? []), ...(opt?.fx ?? [])];
  if (opt) {
    prepareOption(s, opt, x);
    await runLines(s, cut < 0 ? opt.lines : opt.lines.slice(0, cut), x, main, came);
    for (const f of opt.fx ?? []) if (f[0] === 'call') await callScene(s, f as [string, string, string, number], x, main, came);
  }
  if (G.state !== s) return undefined;
  const r = applyDrama(s, fx, x, main);
  finishDrama(s, st);
  zukanSee(`drama:${sc.id}`);
  noteDramaAfter(s, [...(sc.after ?? []), ...(opt?.after ?? [])], x);
  for (const f of opt?.fx ?? []) if (f[0] === 'call' && x.vars[f[1] as string]) applyCall(s, f[2] as string, x.vars[f[1] as string], x);
  if (r.min) { s.phaseLeft = Math.max(5000, s.phaseLeft - r.min * 1000); toast(t('life.troubleTime', { min: r.min }), 'info', 2400); }
  if (sc.kind === 'visit') {
    await leaveRoom(s, main[0], came);
    // 廊下に出てからの続き：駆けつけた人の反応と、この話がどうなるかまで見せてから終わる（2026-12-30 本人
    // 「モニカのイベントも意味わからないまま終わった」。前は、外へ出た所でいきなりふつうの操作に戻っていた）
    if (opt && cut >= 0 && G.state === s) {
      x.here = [...came];
      await runLines(s, opt.lines.slice(cut + 1), x, main, came);
    }
  }
  return r.visit;
}

/** 誰かを呼ぶ：近くの人から 1 人選ぶ。来てくれた人ごとに出方が違う */
async function callScene(s: GameState, f: [string, string, string, number], x: DramaCtx, main: readonly NpcId[], came: Set<NpcId>): Promise<void> {
  const [, role, key, n] = f;
  const room = s.actors.hero.pos.room;
  const list = callables(s, key, x, main).filter((id) => castCallable(s, [id], room, 30_000))
    .sort((a, b) => Number(s.actors[b].pos.room === room) - Number(s.actors[a].pos.room === room) || a.localeCompare(b)).slice(0, n);
  if (!list.length) {
    await G.ui.playStory([DRAMA_UI.callNone, DRAMA_UI.callNone2].map((txt) => ({ speaker: 'narrator', text: fillLine(txt.replace('{R}', `{short:${REX}}`)) })));
    return;
  }
  const who = await choose<NpcId>(names(s, main), lineText(DRAMA_UI.callQ), list.map((id) => ({ label: lineText(DRAMA_UI.callLabel).replace('{H}', shortName(s, id)), value: id, kind: 'secondary' as const })), {});
  if (G.state !== s) return;
  x.vars[role] = who;
  if (s.actors[who].pos.room !== room || distance(s.actors.hero, s.actors[who]) > NEAR) await assemble(s, [who], room);
  came.add(who);
  if (!x.here.includes(who)) x.here.push(who);
  await G.ui.playStory(tableLines(s, key, who, x).map(toLine));
}

/** 個室の場面が終わった：短い暗転の間に廊下へ（駆けつけた人も廊下へ出る） */
async function leaveRoom(s: GameState, host: NpcId, came: Set<NpcId>): Promise<void> {
  const door = ROOMS[s.actors.hero.pos.room]?.doors[0];
  if (!door) return;
  await fade(true, 260);
  if (G.state === s) {
    Sound.se('doorOpen', { volume: 0.5 });
    enterDoor(s, s.actors.hero, door);
    // 個室の中を映していたカメラを主人公へ戻す（廊下の別の所を映したまま、駆けつけた人が誰も見えていなかった）
    G.camFocus = null;
    for (const n of came) if (s.actors[n]?.alive) { placeIn(s, n, door.to, s.actors.hero.pos); s.actors[n].bubble = undefined; }
    endInvite(s, host, 'hero');
    await new Promise((r) => setTimeout(r, 300)); // カメラが着くまで、暗いまま待つ
  }
  await fade(false, 260);
}

/** 個室の場面の後、その人たちがふつうの用件に応じない長さ（館の時計で 30 分） */
const HUSH = 30_000;
/**
 * 個室の場面が終わった後：部屋の主は部屋に残り、駆けつけた人は歩いて離れていく。
 * しばらくは誰も自分から声をかけてこず、話しかけてもいつものコマンドは開かない（何事もなかったように「〇〇について教えて」にならない）
 */
function disperse(s: GameState, host: NpcId, came: ReadonlySet<NpcId>): void {
  const box = (dramaOf(s).hush = {} as Partial<Record<NpcId, number>>);
  const public_ = heroWing(s) === 'prison' ? 'prison_cells' : 'dining';
  for (const [i, n] of [host, ...came].entries()) {
    const a = s.actors[n];
    if (!a?.alive) continue;
    box[n] = s.simTime + HUSH;
    a.talkCd.hero = Math.max(a.talkCd.hero ?? 0, s.simTime + HUSH * 2);
    s.flags[`distance:${n}`] = Math.max(Number(s.flags[`distance:${n}`] ?? -9), s.day);
    const room = n === host || i % 2 ? homeOf(s, n) : public_;
    a.path = [];
    a.route = [];
    a.goal = { kind: 'goto', room, note: 'at', until: s.simTime + HUSH };
    if (a.pos.room !== room) setRouteTo(s, a, room);
  }
}
/** 個室の場面の直後で、まだふつうに話せない人か */
export function hushed(s: GameState, npc: NpcId): boolean {
  const until = s.drama?.hush?.[npc];
  return until !== undefined && until > s.simTime && until - s.simTime <= HUSH;
}
/** その人に話しかけた：出来事を受けた一言だけで終わる（2 度目からは、話してくれないという知らせだけ） */
export function hushInteract(npc: NpcId): boolean {
  const s = G.state;
  if (!s || busy || !hushed(s, npc)) return false;
  const af = takeAfter(s, npc);
  if (!af) { toast(t('knock.hushTalk', { name: shortName(s, npc) }), 'info', 2600); return true; }
  busy = true;
  G.heroBusy = true;
  const words = fillLine(af.text);
  void G.ui.playStory([{ speaker: npc, text: getLang() === 'ja' && af.sameDay !== undefined ? sameDayWords(words, af.sameDay) : words, expr: af.expr }]).finally(() => { busy = false; G.heroBusy = false; });
  return true;
}

// ---------------- 個室へ行く約束 ----------------

function startVisit(s: GameState, id: string, npc: NpcId, st: DramaStage): void {
  if (!addInvite(s, npc, 'hero', DRAMA.visitWait)) return;
  const d = dramaOf(s);
  d.visit = { id, npc, vars: { ...st.vars, HO: npc }, until: s.simTime + DRAMA.visitWait, day: s.day };
  // その夜の「部屋で軽い話」は重ねない（部屋に入った途端に、別の話が始まらないように）
  markCircle(s, `visit:${npc}`);
  const a = s.actors[npc];
  a.busyUntil = 0;
  a.goal = undefined;
  a.path = [];
  setRouteTo(s, a, homeOf(s, npc));
  toast(lineText(DRAMA_UI.visitGo).replace('{a}', shortName(s, npc)), 'info', 4200);
}

let inside = 0;
function visitTick(s: GameState, dt: number): void {
  const v = dramaOf(s).visit;
  if (!v) return;
  const a = s.actors[v.npc];
  const hero = s.actors.hero;
  const home = homeOf(s, v.npc);
  if (!a?.alive || v.day !== s.day || s.simTime > v.until || a.house !== hero.house || !isPrivateRoom(home)) {
    // 来なかった：待つのをやめて、次に話した時に一言
    dramaOf(s).visit = undefined;
    endInvite(s, v.npc, 'hero');
    if (!a?.alive || a.house !== hero.house) return;
    pin(s, v.npc, 300);
    toast(lineText(DRAMA_UI.visitGone).replace('{a}', shortName(s, v.npc)), 'info', 3200);
    const row = DRAMA_DATA.after.stood[v.npc];
    if (row) noteAfter(s, v.npc, { id: 'drama:stood', tone: row.tone ?? 'light', lines: row.lines });
    return;
  }
  // 部屋まで歩いて戻り、着いたら待つ（主人公から見えない所なら、もう着いている事にする）
  a.busyUntil = s.simTime + 500;
  a.sceneUntil = s.simTime + 500;
  a.goal = undefined;
  if (a.pos.room !== home) {
    if (a.pos.room !== hero.pos.room && hero.pos.room !== home && !seenRecently(s, v.npc, 4000)) placeIn(s, v.npc, home);
    else { if (!a.route.length && !a.step) setRouteTo(s, a, home); moveActor(s, a, dt, speedOf(v.npc)); }
    inside = 0;
    return;
  }
  if (hero.pos.room !== home) { if (a.step) moveActor(s, a, dt, speedOf(v.npc), true); inside = 0; return; }
  if (!inside) inside = s.simTime;
  if (!walkTo(s, v.npc, hero.pos, 2, dt) && s.simTime - inside < 4000) return;
  if (G.heroBusy || hero.step || s.simTime - inside < 700 || !onStage(s, v.npc, home)) return;
  inside = 0;
  dramaOf(s).visit = undefined;
  void playDrama({ day: s.day, id: v.id, wing: heroWing(s), room: home, vars: v.vars });
}

// ---------------- 外出禁止（レックス） ----------------

/** 皆の前で話が出た翌日：レックスは食事と競技のほか、自分の部屋から出ない */
function confineTick(s: GameState): void {
  const c = dramaOf(s).confine;
  if (!c || c.day !== s.day || !s.actors[c.npc]?.alive) return;
  const m = clockMinutes(s);
  if (s.phase === 'night' && m < CLOCK.bath) return; // 夕食
  const a = s.actors[c.npc];
  const home = homeOf(s, c.npc);
  if (!isPrivateRoom(home) || held.has(c.npc)) return;
  if (a.pos.room !== home) { if (summonable(s, c.npc, home)) placeIn(s, c.npc, home); else return; }
  if (!a.step) pin(s, c.npc, 600);
}

// ---------------- ワットの付きまとい ----------------

const STALK = { on: 75_000, off: 45_000, gap: 3, wait: 48_000, perDay: 2, until: 22 * 60 + 30 };
let stalk: { on: boolean; next: number; wait?: number; at?: { x: number; y: number }; done?: boolean } = { on: false, next: 0 };

function stopStalk(s: GameState): void {
  if (stalk.wait) endWait(s);
  stalk.on = false;
}
function endWait(s: GameState): void {
  stalk.wait = undefined;
  stalk.at = undefined;
  // 待っている間に話しかけられなかった一言は、離れたら消す（ふつうの場所で言うと合わない）
  const x = s.afterLines?.[WATT];
  if (x?.id === 'drama:wait') { if (x.under) s.afterLines![WATT] = x.under; else delete s.afterLines![WATT]; }
}

/** 手が空いているか（用事・水回り・食事・ほかの出来事の最中は付きまとわない） */
function wattFree(s: GameState): boolean {
  const a = s.actors[WATT];
  if (!free(s, WATT) || held.has(WATT) || (a.sceneUntil ?? 0) > s.simTime) return false;
  if (!stalk.on && (a.busyUntil ?? 0) > s.simTime) return false;
  const g = a.goal;
  return !g || (g.kind === 'goto' && (!g.note || ['at', 'out', 'watch', 'watching'].includes(g.note)));
}

function stalkTick(s: GameState, dt: number): void {
  const V = s.actors[WATT]?.alive ? wattStalks(s) : null;
  const late = s.phase === 'night' && (clockMinutes(s) >= STALK.until || clockMinutes(s) < CLOCK.bath);
  if (!V || late || !wattFree(s)) { stopStalk(s); return; }
  if (s.simTime >= stalk.next) {
    const on = !stalk.on;
    if (!on) stopStalk(s);
    stalk.on = on;
    stalk.next = s.simTime + (on ? STALK.on : STALK.off);
    if (!on) { s.actors[WATT].busyUntil = 0; return; }
  }
  if (!stalk.on) return;
  const a = s.actors[WATT];
  const v = s.actors[V];
  const hero = s.actors.hero;
  const home = homeOf(s, V);
  a.busyUntil = s.simTime + 500;
  a.goal = undefined;
  // 主人公が話しかけに来たら立ち止まる
  const halt = hero.pos.room === a.pos.room && distance(hero, a) <= 2;
  if (v.pos.room === home && isPrivateRoom(home)) { waitAtDoor(s, V, dt, halt); return; }
  if (stalk.wait) endWait(s);
  // 水回り・受付など、付いて行けない所：その間は付きまとわない
  if (ROOMS[v.pos.room]?.gender || /_(vestibule|shower|toilet)$/.test(v.pos.room) || !canEnter(s, WATT, v.pos.room) || isPrivateRoom(v.pos.room)) { stopStalk(s); stalk.next = s.simTime + STALK.off / 2; a.busyUntil = 0; return; }
  if (a.pos.room !== v.pos.room) {
    if (!a.step && (!a.route.length || a.route[a.route.length - 1] !== v.pos.room)) { a.path = []; if (!setRouteTo(s, a, v.pos.room)) { stopStalk(s); return; } }
    moveActor(s, a, dt, speedOf(WATT) * 0.95, halt);
    return;
  }
  a.route = [];
  const d = Math.abs(a.pos.x - v.pos.x) + Math.abs(a.pos.y - v.pos.y);
  if (d > STALK.gap + 1 || a.step || a.path.length) {
    if (!a.path.length && !a.step && setPathTo(s, a, v.pos.x, v.pos.y)) a.path.splice(Math.max(1, a.path.length - STALK.gap + 1));
    moveActor(s, a, dt, speedOf(WATT) * 0.95, halt || d <= STALK.gap - 1);
  } else face(a, v.pos.x, v.pos.y);
}

/** 相手が個室に入っている：廊下の向かいの壁ぎわで待つ */
function waitAtDoor(s: GameState, V: NpcId, dt: number, halt: boolean): void {
  const a = s.actors[WATT];
  const d = dramaOf(s);
  if (d.wait?.day !== s.day) d.wait = { day: s.day, n: 0, days: (d.wait?.days ?? 0) + 1 };
  if (!stalk.wait && d.wait.n >= STALK.perDay) { stopStalk(s); a.busyUntil = 0; return; }
  if (a.pos.room !== 'living_hallway') {
    if (!a.step && !a.route.length) { a.path = []; if (!setRouteTo(s, a, 'living_hallway')) { stopStalk(s); return; } }
    moveActor(s, a, dt, speedOf(WATT), halt);
    return;
  }
  a.route = [];
  stalk.at ??= doorFront(s, V) ?? undefined;
  if (!stalk.at) { stopStalk(s); return; }
  if (!a.step && !a.path.length && Math.abs(a.pos.x - stalk.at.x) + Math.abs(a.pos.y - stalk.at.y) > 1) setPathTo(s, a, stalk.at.x, stalk.at.y);
  if (a.step || a.path.length) { moveActor(s, a, dt, speedOf(WATT), halt); return; }
  if (!stalk.wait) {
    stalk.wait = s.simTime + STALK.wait;
    d.wait.n++;
    stalk.next = Math.max(stalk.next, stalk.wait);
    if (!afterDue(s, WATT)) noteAfter(s, WATT, { id: 'drama:wait', tone: 'light', lines: [waitLine(s)] });
  }
  const door = ROOMS.living_hallway.doors.find((x) => x.to === homeOf(s, V));
  if (door && !halt) a.pos.dir = door.dir === 'up' ? 'up' : 'down';
  if (s.simTime >= stalk.wait) { stopStalk(s); stalk.next = s.simTime + STALK.off; a.busyUntil = 0; }
}

// ---------------- 普段の一言 ----------------

let near: { who: NpcId; to: NpcId; until: number } | null = null;
let barkCheck = 0;
let barkAt = -1e12;
const barkBy = new Map<NpcId, number>();

function barkTick(s: GameState, dt: number): void {
  if (s.simTime < barkAt) { barkAt = -1e12; barkBy.clear(); near = null; } // 別の大会を始めた
  const hero = s.actors.hero;
  if (near) {
    const { who, to, until } = near;
    const a = s.actors[who], b = s.actors[to];
    if (!a?.alive || !b?.alive || G.heroBusy || s.simTime > until || a.pos.room !== hero.pos.room || b.pos.room !== hero.pos.room || !free(s, who) || !free(s, to)) { near = null; return; }
    if (!walkTo(s, who, b.pos, 2, dt)) return;
    near = null;
    const x = nextBark(s, who, to);
    if (!x) return;
    barkAt = s.simTime;
    barkBy.set(who, s.simTime);
    pin(s, who, 6200);
    if (!b.step) pin(s, to, 6200);
    face(a, b.pos.x, b.pos.y);
    face(b, a.pos.x, a.pos.y);
    a.bubble = { text: fillLine(x.a), until: s.simTime + 3400 };
    if (x.b) b.bubble = { text: fillLine(x.b), from: s.simTime + 3400, until: s.simTime + 6600 };
    return;
  }
  if (s.simTime < barkCheck || G.heroBusy || !heroAtHome(s) || otherHold()) return;
  if (s.phase === 'watch' && hero.pos.room === 'dining' && !watchQuiet(s)) return; // 観戦中のリビングは、一度に 1 人だけ話す
  barkCheck = s.simTime + 1200;
  if (s.simTime - barkAt < BARK.gap / 2) return;
  const open = (id: NpcId) => { const a = s.actors[id]; return onStage(s, id) && free(s, id) && !held.has(id) && !(a.bubble && a.bubble.until > s.simTime) && !a.route.length; };
  const done = dramaOf(s).bark;
  for (const who of [REX, MONICA, WATT]) {
    const a = s.actors[who];
    if (!a?.alive || !open(who) || distance(hero, a) > BARK.near || s.simTime - (barkBy.get(who) ?? -1e12) < BARK.gap) continue;
    if (who !== WATT && (a.busyUntil ?? 0) > s.simTime + 600) continue;
    if (done?.day === s.day && (done.n[who] ?? 0) >= BARK.perDay) continue;
    const v = who === WATT ? wattStalks(s) : null;
    const to = wingNpcs(s).filter((n) => n !== who && (who === WATT ? n === v : who === REX ? NPC_BY_ID[n].gender === 'f' : true) && open(n) && distance(a, s.actors[n]) <= BARK.near && distance(hero, s.actors[n]) <= BARK.near + 1)
      .sort((p, q) => distance(a, s.actors[p]) - distance(a, s.actors[q]))[0];
    if (!to) continue;
    near = { who, to, until: s.simTime + 7000 };
    return;
  }
}

// ---------------- 開発メニュー・点検用 ----------------

/** その場面に要る顔ぶれ（役は候補の先頭。pick で別の人にずらす） */
export function devCast(id: string, pick = 0): { sc: DramaScene; vars: Record<string, NpcId>; need: NpcId[] } {
  const sc = dramaById(id)!;
  const vars: Record<string, NpcId> = {};
  for (const [r, def] of Object.entries(sc.roles ?? {})) {
    const pool: readonly NpcId[] = def.from ?? (def.by === 'wv' || (def.by === 'keep' && id[0] === 'W') ? [COCO, MONICA] : REX_TARGETS.filter((n) => !def.not?.includes(n)));
    const open = pool.filter((n) => !Object.values(vars).includes(n));
    vars[r] = open[pick % open.length];
  }
  if (sc.kind === 'visit') vars.HO = DRAMA_DATA.scenes.find((q) => q.options.some((o) => o.fx?.some((f) => f[0] === 'visit' && f[1] === id)))!.when!.from![0] as NpcId;
  vars.V ??= COCO;
  const need = [...(sc.kind === 'visit' ? [vars.HO] : stageOf(sc, vars)), ...Object.values(vars), ...(sc.when?.needs ?? []).map((n) => whoIs(n, vars)!), ...(sc.id[0] === 'W' ? [WATT] : []), ...(sc.id[0] === 'M' ? [MONICA] : [])];
  return { sc, vars, need: [...new Set(need)] };
}

/** その場面をいますぐの場面にして、主人公を同じ部屋に立たせる（部屋の場面は、誘いを受けて待っている所から） */
export function devDrama(s: GameState, id: string, pick = 0): void {
  const { sc, vars, need } = devCast(id, pick);
  const wing = heroWing(s);
  const d = dramaOf(s);
  for (const n of need) { s.actors[n].alive = true; s.actors[n].house = wing; }
  if (sc.when?.lover) s.lover = { ...s.lover, id: vars.L, missed: {}, solved: [], seen: [] } as GameState['lover'];
  if (sc.when?.fallen) {
    // 落ちた人の席の場面：まだ誰も落ちていなければ、顔ぶれの外の一人を落ちたことにする
    const gone = lastFallen(s) ?? aliveNpcs(s).find((n) => !need.includes(n));
    if (gone) { s.actors[gone].alive = false; s.actors[gone].eliminatedDay ??= Math.max(1, s.day - 1); vars.D = gone; }
  }
  if (sc.id === 'H1b') d.guess = { kind: 'team', day: s.day, n: 1 };
  d.slotDay = s.day;
  // 入口から始めた夜は、告白部屋の呼び出しに先を越されないようにする
  if (!tvOf(s).confCalled.includes(s.day)) tvOf(s).confSkipped.push(s.day);
  d.endAt = undefined;
  d.extra = d.today = undefined;
  held.clear();
  if (sc.kind === 'visit') {
    placeIn(s, vars.HO, homeOf(s, vars.HO));
    placeIn(s, 'hero', 'living_hallway', doorFront(s, vars.HO) ?? undefined);
    addInvite(s, vars.HO, 'hero', DRAMA.visitWait);
    d.visit = { id, npc: vars.HO, vars, until: s.simTime + DRAMA.visitWait, day: s.day };
    return;
  }
  const room = (wing === 'prison' ? sc.rooms.P : sc.rooms.L)?.[0] ?? 'dining';
  d.today = { day: s.day, id, wing, room, vars, slot: true, told: true, since: s.day - 1 };
  const main = stageOf(sc, vars);
  const home = Object.entries(sc.with ?? {}).find(([, h]) => h === 'home');
  const spot = home ? doorFront(s, whoIs(home[0], vars)!) ?? undefined : undefined;
  if (home) placeIn(s, whoIs(home[0], vars)!, homeOf(s, whoIs(home[0], vars)!));
  for (const n of main) placeIn(s, n, room, spot);
  placeIn(s, 'hero', room, { x: s.actors[main[0]].pos.x + 2, y: s.actors[main[0]].pos.y + 1 });
}
