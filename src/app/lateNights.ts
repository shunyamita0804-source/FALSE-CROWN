/**
 * 終盤（残り4人以下）の1対1の場面の流れ（2026-12-24 E6）。起きる条件・効き目は core/lateNights.ts、台詞は data/late_nights.json、地の文は locales の late_nights.json。
 * - lateTick：時刻の窓に入り、主人公がその部屋にいると始まる。「時間を進める」で飛び越しそうな時は、その時刻で止めて始める（lateSkipHold）
 * - finalEveOpen：決勝前夜の始まり。奈落棟に残った人が生活棟へ上がってくる（app/game.ts の night から）
 */
import { G, setFieldBgm, type StoryLine } from './game';
import { fillLine } from './life';
import { eveScene } from './lifeLate';
import { crownScene, dealScene, duoScene, praiseScene, recallScene, reunionScene } from './lateVolume';
import { volLines } from '../core/lateVolume';
import { takeBig } from '../core/nightEvents';
import { haveMeal, mealKey, mealState } from './meal';
import { assemble, castReady, release } from './stage';
import { withCg } from './sceneCg';
import { walkUpToHero } from './tvshow';
import { Sound } from '../audio/audio';
import { notify } from '../core/bonds';
import { clockMinutes } from '../core/clock';
import {
  LATE_WINDOW, answerDuel, answerNote, answerTable, answerWait, arriveLine, ateBefore, guardAsks, guardMet, guardNightAsks, lateBand, lateDone, lateDue, lateHeld, lateHold, lateLines, noteTrace, seatOrder, shareFinal, tableAsks, traceList, worstGame,
  type DuelAnswer, type GuardAsk, type GuardNightAsk, type LatePlan, type NoteAnswer, type TableAsk,
} from '../core/lateNights';
import { lateTrace } from '../core/lateTalks';
import { aliveNpcs, shortName } from '../core/state';
import { tvOf } from '../core/tvshow';
import { FINAL_DAY } from '../data/config';
import type { CharId, NpcId } from '../data/characters';
import type { GameState } from '../core/types';
import { t } from '../i18n/i18n';
import { engineOf } from '../core/runner';
import { choose, fade, toast } from '../ui/dom';
import { playSeats } from '../ui/lateseats';
import type { Seat } from '../world/furniture';
import { homeOf } from '../world/rooms';
import { freeSeats, seatActor, seatOf, standUp } from '../world/seats';
import { isMealSeat } from '../npc/brain';
import { placeIn, setRouteTo } from '../world/sim';

const DELAY = 1500;
let busy = false;
let armed: { key: string; at: number } | null = null;
/** 「時間を進める」がこの場面で止まった：主人公が別の部屋にいても、その部屋へ移って始める */
let called: string | null = null;

/** 始まる直前と最中。ほかの夜の出来事と、NPC から主人公へ話しかけるのを止める */
export const lateHolding = (): boolean => busy || armed !== null;

const nar = (key: string, v: Record<string, string> = {}): StoryLine => ({ speaker: 'narrator', text: t(`lnt.${key}`, v) });
const say = (who: CharId, text: string, expr = 'normal'): StoryLine => ({ speaker: who, text: fillLine(text), expr });

export function lateTick(hold: boolean): void {
  const s = G.state;
  if (!s || busy || G.heroBusy) return;
  const p = lateDue(s, clockMinutes(s));
  // 決勝の朝の一言は、番組のあと（番組の前に話しかけてこない）
  if (!p || (['dawn', 'praise', 'reunion'].includes(p.kind) && !tvOf(s).shown.includes(s.day))) { armed = null; return; }
  const go = called === p.key;
  if (s.actors.hero.pos.room !== p.room && !go) {
    armed = null;
    // 別の部屋で過ごしている時は、終わりが近づいたら一度だけ知らせる
    const w = LATE_WINDOW[p.kind];
    const tk = `${p.key}:call`;
    if (p.npc && p.kind !== 'note' && clockMinutes(s) > w.to - 25 && !s.flags[tk]) { s.flags[tk] = true; toast(t(p.room === 'dining' ? 'lnt.call' : 'lnt.callPrison', { x: shortName(s, p.npc) }), 'info', 4200); }
    return;
  }
  if (hold) { armed = null; return; }
  if (!armed || armed.key !== p.key) { armed = { key: p.key, at: s.simTime }; return; }
  if (s.simTime - armed.at < (go ? 200 : DELAY)) return;
  // 紙の送り主は別の棟にいる（その場には来ない）
  if (p.npc && p.kind !== 'note' && !castReady(s, [p.npc], p.room, s.simTime - armed.at)) return;
  armed = null;
  called = null;
  void play(p);
}

/** 「時間を進める」の先に、まだの場面がある：止める時刻を返す（1つの場面で1回だけ） */
export function lateSkipHold(s: GameState, target: number): number | null {
  const h = lateHold(s, clockMinutes(s));
  if (!h || h.at >= target) return null;
  lateHeld(s, h.kind);
  called = `late:${h.kind}:${s.day}`;
  return h.at;
}

async function play(p: LatePlan): Promise<void> {
  const s = G.state!;
  busy = true;
  let cast: NpcId[] = [];
  try {
    if (s.actors.hero.pos.room !== p.room) await G.warpHero(p.room);
    G.heroBusy = true;
    if (p.npc && p.kind !== 'note') cast = await assemble(s, [p.npc], p.room);
    if (G.state !== s) return;
    if (cast.length && ['duel', 'dawn'].includes(p.kind)) await faceOff(s, cast[0], p.room);
    switch (p.kind) {
      case 'duel': await withCg('duel_prison', () => duel(s, p.npc!)); break;
      case 'wait': await wait(s); break;
      case 'table': await table(s, p.npc!, 'table'); break;
      case 'seats': await table(s, p.npc!, 'seats'); break;
      case 'note': await withCg('note_tray', () => note(s, p.npc!)); break;
      case 'eve': await eve(s, p.npc!); break;
      case 'dawn': await dawn(s, p.npc!); break;
      case 'deal': takeBig(s, 'deal'); await dealScene(s, p.npc!); lateDone(s, 'deal'); break;
      case 'recall': takeBig(s, 'recall'); await recallScene(s, p.npc!); lateDone(s, 'recall'); break;
      case 'duo': takeBig(s, 'duo'); await duoScene(s, p.npc!); lateDone(s, 'duo'); break;
      case 'praise': await praiseScene(s); lateDone(s, 'praise'); break;
      case 'reunion': await reunionScene(s); lateDone(s, 'reunion'); break;
      case 'guard': await guard(s); break;
      case 'guardNight': await guardNight(s); break;
      case 'cells': await traces(s, 'cell'); break;
      case 'rooms': await traces(s, 'seat'); break;
    }
    G.save();
  } finally {
    release(s, cast);
    // 前夜の話のあとは、自分の個室へ帰る
    if (p.kind === 'eve' && p.npc) goToBed(s, p.npc);
    busy = false;
    G.heroBusy = false;
  }
}

/** 立って話す場所（リビングはスクリーンの前、共同牢は房の前の通路） */
const STAGE: Record<string, { x: number; y: number }> = { dining: { x: 35, y: 8 }, prison_cells: { x: 21, y: 9 } };
/** 立って話す場面は、離れた所や席に着いたまま話し出さない。短い暗転の間に、2人を広い所で向かい合わせる */
async function faceOff(s: GameState, npc: NpcId, room: string): Promise<void> {
  const at = STAGE[room];
  if (!at) return walkUpToHero(s, npc);
  await fade(true, 220);
  for (const id of ['hero', npc] as CharId[]) { standUp(s, id); s.actors[id].path = []; s.actors[id].route = []; s.actors[id].step = undefined; }
  placeIn(s, 'hero', room, at);
  placeIn(s, npc, room, { x: at.x + 2, y: at.y });
  s.actors.hero.pos.dir = 'right';
  s.actors[npc].pos.dir = 'left';
  await fade(false, 260);
}

/** 奈落棟に2人だけの午後 */
async function duel(s: GameState, npc: NpcId): Promise<void> {
  const l = lateLines(npc)!, x = shortName(s, npc);
  await G.ui.playStory([nar('duelNarr', { x }), nar(s.day === FINAL_DAY - 1 ? 'duelFinal' : 'duelStake'), say(npc, l.duel[lateBand(s, npc)], 'think')]);
  const a = await choose<DuelAnswer>(t('lnt.duelTitle'), t('lnt.duelText', { x }), (['plain', 'last', 'quiet'] as const).map((v) => ({ label: t(`lnt.duel.${v}`), value: v })), { cancel: 'quiet' });
  await G.ui.playStory([...(a === 'quiet' ? [nar('duelSit', { x })] : []), say(npc, l.duel[a], a === 'last' ? 'sad' : a === 'plain' ? 'resolve' : 'normal')]);
  answerDuel(s, npc, a);
}

/** 2人きりの食卓は、隣どうしでなく向かい合わせに。相手が奥（こちら向き）、主人公が手前：会話の枠に隠れず、2人とも見える */
function sitAcross(s: GameState, npc: NpcId): void {
  const me = seatOf(s, 'hero');
  if (!me || me.room !== 'dining' || !isMealSeat('dining', me.seat)) return;
  const mine = [me.seat, ...[seatOf(s, npc)?.seat].filter((q): q is Seat => !!q)];
  const open = [...freeSeats(s, 'dining'), ...mine].filter((q) => isMealSeat('dining', q));
  // 向かいどうしは椅子の位置（hip）で比べる。立つマスは席ごとにずれている
  const gap = (q: Seat) => Math.abs(q.hip[0] - me.seat.hip[0]);
  const near = open.filter((q) => q.facing === 'N').sort((a, b) => gap(a) - gap(b));
  for (const q of near) {
    const face = open.find((o) => o.facing === 'S' && o.hip[0] === q.hip[0]);
    if (!face) continue;
    standUp(s, npc);
    standUp(s, 'hero');
    seatActor(s, 'hero', 'dining', q.id);
    seatActor(s, npc, 'dining', face.id);
    return;
  }
}

/** 2人だけの夕食。決勝前夜は、席が空いていった順を見てから話す */
async function table(s: GameState, npc: NpcId, kind: 'table' | 'seats'): Promise<void> {
  const l = lateLines(npc)!, x = shortName(s, npc);
  const again = ateBefore(s, npc);
  // 2人とも食卓に着く（もう夕食を済ませていたら、立ったまま話さず席だけ取る）
  // 先に食事をした夜は、もう一度食べ始めた事にしない（2026-12-25 通し：誘って食べた2分後に「決勝前夜の夕食」がまた始まった）
  const fed = !!s.flags[mealKey(s)];
  if (!fed && mealState(s, npc) === 'ok') haveMeal(s, [npc], true);
  sitAcross(s, npc);
  await G.ui.playStory([nar(kind === 'seats' ? (fed ? 'seatsAfter' : 'seatsNarr') : fed ? 'tableAfter' : 'tableNarr', { x })]);
  if (kind === 'seats') await playSeats(seatOrder(s).map((o) => ({ ...o, name: o.id === 'hero' ? s.hero.name : shortName(s, o.id as NpcId) })));
  await G.ui.playStory(again ? [nar('tableAgain', { x })] : [say(npc, l.table[lateBand(s, npc)])]);
  const asks = tableAsks(s, npc);
  if (!asks.length) { lateDone(s, kind); return; }
  const a = await choose<TableAsk>(t('lnt.tableTitle'), t('lnt.tableText', { x }), asks.map((v) => ({ label: t(`lnt.table.${v}`), value: v })), { cancel: asks[asks.length - 1] });
  const game = worstGame(s, npc);
  await G.ui.playStory([say(npc, l.table[a].replace('{game}', game ? engineOf(game).name : ''), a === 'hard' ? 'think' : 'smile'), nar(kind === 'seats' ? 'seatsEnd' : fed ? 'tableStay' : 'tableEnd', { x })]);
  answerTable(s, npc, a, kind);
}

/** 奈落棟に1人の夜：夕食の盆の下の紙 */
async function note(s: GameState, npc: NpcId): Promise<void> {
  const l = lateLines(npc)!, x = shortName(s, npc);
  Sound.se('locked', { volume: 0.4 });
  await G.ui.playStory([nar('noteTray')]);
  Sound.se('page');
  const text = fillLine(l.note[lateBand(s, npc)]);
  await G.ui.playStory([nar('noteFound', { x }), { speaker: 'narrator', text: `「${text}」` }]);
  const a = await choose<NoteAnswer>(t('lnt.noteTitle', { x }), `「${text}」`, (['thanks', 'fight', 'none'] as const).map((v) => ({ label: t(`lnt.note.${v}`), value: v })), { cancel: 'none' });
  await G.ui.playStory([nar(a === 'none' ? 'noteKept' : 'noteSent')]);
  answerNote(s, npc, a);
  notify(s, { kind: 'gift', title: t('lnt.noteTitle', { x }), text, from: npc, people: [npc] });
}

/** 先に決勝を決めて、生活棟に1人で待つ午後 */
async function wait(s: GameState): Promise<void> {
  await G.ui.playStory([nar('waitNarr'), nar('waitStaff')]);
  const two = aliveNpcs(s);
  const a = await choose<NpcId | 'any'>(t('lnt.waitTitle'), t('lnt.waitText'), [
    ...two.map((id) => ({ label: shortName(s, id), value: id as NpcId | 'any' })),
    { label: t('lnt.wait.any'), value: 'any' as const },
  ], { cancel: 'any' });
  await G.ui.playStory([{ speaker: 'hero', text: a === 'any' ? t('lnt.wait.anySay') : t('lnt.wait.say', { x: shortName(s, a) }), expr: 'resolve' }, nar('waitEnd')]);
  answerWait(s, a);
}

/** 消灯前の最後の話（握手か、宣言か）と、別れぎわの一言 */
async function eve(s: GameState, npc: NpcId): Promise<void> {
  // 決勝前夜は、明日の会場に2人で立つ場面（2026-12-28 本人「最後の決勝だけはまた特別な2人で話すようなイベント」。app/lateVolume.ts）
  if (volLines(npc)) await crownScene(s, npc); else await eveScene();
  if (G.state !== s) return;
  const l = lateLines(npc);
  if (l) await G.ui.playStory([say(npc, l.night[lateBand(s, npc)], 'smile'), nar('nightEnd', { x: shortName(s, npc) })]);
  lateDone(s, 'eve');
}

async function dawn(s: GameState, npc: NpcId): Promise<void> {
  const l = lateLines(npc)!;
  await G.ui.playStory([nar('dawnNarr', { x: shortName(s, npc) }), say(npc, l.dawn[lateBand(s, npc)]), { speaker: 'hero', text: t('lnt.dawnHero'), expr: 'resolve' }, nar('dawnEnd')]);
  lateDone(s, 'dawn');
}

/** 地の文を、「/」で箱に分けて出す */
const nars = (key: string): StoryLine[] => t(`lnt.${key}`).split('/').map((text) => ({ speaker: 'narrator', text }));

/** 奈落棟に1人の朝：看守が朝食を持ってくる */
async function guard(s: GameState): Promise<void> {
  Sound.se('locked', { volume: 0.4 });
  await G.ui.playStory([nar('guardNarr'), nar(guardMet(s, 'guard') ? 'guardAgain' : 'guardFirst')]);
  const a = await choose<GuardAsk>(t('lnt.guardTitle'), t('lnt.guardText'), guardAsks(s).map((v) => ({ label: t(`lnt.guard.${v}`), value: v })), { cancel: 'quiet' });
  await G.ui.playStory([...nars(`guardSay.${a}`), nar('guardEnd')]);
  lateDone(s, 'guard');
}

/** 奈落棟に1人の夜：見回りの看守 */
async function guardNight(s: GameState): Promise<void> {
  await G.ui.playStory([nar('gnightNarr'), nar(guardMet(s, 'guardNight') ? 'gnightAgain' : 'gnightFirst')]);
  const a = await choose<GuardNightAsk>(t('lnt.gnightTitle'), t('lnt.gnightText'), guardNightAsks(s).map((v) => ({ label: t(`lnt.gnight.${v}`), value: v })), { cancel: 'lie' });
  await G.ui.playStory([...nars(`gnightSay.${a}`), nar('gnightEnd')]);
  lateDone(s, 'guardNight');
}

/** 1人で残った時間：もういない人の房（朝の奈落棟）・席（夕方のリビング）を見て回る。いつでもやめられる */
async function traces(s: GameState, kind: 'cell' | 'seat'): Promise<void> {
  const key = kind === 'cell' ? 'cells' : 'rooms';
  await G.ui.playStory(nars(kind === 'cell' && s.flags[`late:cells:${s.day - 1}`] ? 'cellsMore' : `${key}Narr`));
  const who = traceList(s, kind);
  let seen = 0;
  while (who.length) {
    const a = await choose<NpcId | 'stop'>(t(`lnt.${key}Title`), t(`lnt.${key}Text`), [
      ...who.map((id) => ({ label: t(`lnt.${key}.of`, { x: shortName(s, id) }), value: id as NpcId | 'stop' })),
      { label: t('lnt.traceStop'), value: 'stop' as const },
    ], { cancel: 'stop' });
    if (a === 'stop' || G.state !== s) break;
    who.splice(who.indexOf(a), 1);
    noteTrace(s, kind, a);
    seen++;
    await G.ui.playStory(lateTrace(a, kind === 'cell' ? 'trC' : 'trD').map((x) => ({ speaker: 'narrator', text: fillLine(x) })));
  }
  if (G.state !== s) return;
  await G.ui.playStory([nar(`${key}${seen ? 'End' : 'Skip'}`)]);
  lateDone(s, kind === 'cell' ? 'cells' : 'rooms');
}

/** 個室へ歩いて帰る（途中で寄り道しない） */
function goToBed(s: GameState, npc: NpcId): void {
  const a = s.actors[npc], home = homeOf(s, npc);
  if (!a?.alive || a.pos.room === home) return;
  a.goal = { kind: 'rest', room: home, note: 'bed', until: s.simTime + 900_000 };
  a.busyUntil = 0;
  setRouteTo(s, a, home);
}

/** 決勝前夜の始まり：奈落棟に残った人が、生活棟へ上がってくる */
export async function finalEveOpen(): Promise<void> {
  const s = G.state!;
  shareFinal(s);
  const up = s.day === FINAL_DAY - 1 && !s.flags['late:open'] ? (s.flags['late:up'] as CharId | undefined) : undefined;
  if (!up) return;
  const npc = up === 'hero' ? aliveNpcs(s)[0] : (up as NpcId);
  const x = shortName(s, npc);
  G.heroBusy = true;
  let cast: NpcId[] = [];
  try {
    if (up === 'hero') { Sound.se('latch', { volume: 0.8 }); await G.ui.playStory([nar('upGate')]); }
    await G.ui.playStory([{ speaker: 'host_observer', text: t('lnt.upCall') }]);
    if (s.actors.hero.pos.room !== 'dining') await G.warpHero('dining');
    G.heroBusy = true;
    cast = await assemble(s, [npc], 'dining');
    if (G.state !== s) return;
    await faceOff(s, npc, 'dining');
    if (up !== 'hero') Sound.se('doorOpen', { volume: 0.5 });
    const line = arriveLine(s, npc, up);
    await G.ui.playStory([nar(up === 'hero' ? 'upHero' : 'upRival', { x }), ...(line ? [say(npc, line)] : [])], { plainHk: true });
    s.flags['late:open'] = true;
    G.save();
  } finally {
    release(s, cast);
    G.heroBusy = false;
    setFieldBgm();
  }
}

/** 決勝前夜の話をしないまま消灯になった（別の部屋で過ごした・時間を進めた）：部屋へ戻る廊下で話す */
export async function finalEveClose(): Promise<void> {
  const s = G.state!;
  const npc = aliveNpcs(s)[0];
  if (s.day !== FINAL_DAY - 1 || aliveNpcs(s).length !== 1 || s.flags[`eve:${s.day}`] || s.actors[npc].house !== s.actors.hero.house) return;
  if (s.actors.hero.pos.room !== 'living_hallway') await G.warpHero('living_hallway');
  const cast = await assemble(s, [npc], 'living_hallway');
  G.heroBusy = true;
  try { await walkUpToHero(s, npc); await eve(s, npc); } finally { release(s, cast); G.heroBusy = false; }
}
