/**
 * 日の範囲の中で、確率で起きる出来事の流れ（2026-12-28 本人）。いつ何が起きるかと結果の決まりは core/chanceEvents.ts、台詞は data/chance.json。
 * - 集まる物（非常ベル・くじ・点検・冷える夜・看守の帽子）：知らせ → 出る人が自分の足でその部屋へ歩く → 主人公が来たら始まる。
 *   来なければ流れて、起きた数に入れない（別の日にまた起きる）
 * - その場で起きる物（停電・落とし物・手紙）：主人公のいる部屋で始まる。落とし物と手紙は、その後、棟の人に聞いて回る
 */
import { Sound } from '../audio/audio';
import { heroStill, fillChat } from '../core/approachChat';
import type { LineT } from '../core/callon';
import {
  asking, askOwner, CHANCE_DATA, CHANCE_FRIEND, chanceAfter, chanceDef, chanceFriend, chanceIs, chanceLine, chanceOf, chanceOwner, chancePeople, chanceToday, finishChance,
  firstWords, hatCoffee, lotWinner, searchFound, setChanceSeen, type ChanceId,
} from '../core/chanceEvents';
import { heroWing } from '../core/lifeScenes';
import { noteSceneEnd, sceneBreath } from '../core/sceneHold';
import { shortName } from '../core/state';
import type { GameState } from '../core/types';
import type { NpcId } from '../data/characters';
import { lineText } from '../i18n/data';
import { fixCalls } from '../npc/lineCtx';
import { choose, toast } from '../ui/dom';
import { pairing } from '../ui/pairtalk';
import { ROOMS } from '../world/maps';
import { engaged, freezeCast, inCubicle, onStage } from '../world/presence';
import { isPrivateRoom } from '../world/rooms';
import { collisionOf } from '../world/sim';
import { isWashRoom } from '../world/toilet';
import { face, goTo, hold } from './callon';
import { G, type StoryLine } from './game';
import { fillLine } from './life';
import { withCg } from './sceneCg';
import { assemble, castReady, release } from './stage';
import { zukanSee, zukanSeen } from './zukan';

setChanceSeen((id) => zukanSeen().includes(`chance:${id}`));

/** 集まる場所（部屋と、集まる真ん中のマス）と人数 */
const PLACE: Partial<Record<ChanceId, { room: string; x: number; y: number; n: number }>> = {
  bell: { room: 'entrance_side', x: 15, y: 10, n: 4 },
  lots: { room: 'dining', x: 18, y: 9, n: 3 },
  search: { room: 'prison_cells', x: 16, y: 15, n: 2 },
  cold: { room: 'prison_cells', x: 16, y: 15, n: 2 },
  hat: { room: 'prison_cells', x: 16, y: 15, n: 2 },
};
/** 知らせてから、主人公を待つ長さ（館の時計で約 35 分） */
const WAIT = 75_000;

let busy = false;
let lastSim = -1;
let hereAt = 0;
let cast: NpcId[] = [];

/** 出来事の最中か、知らせが済んで人が集まっている途中（ほかの誘いや出来事を始めない） */
export const chanceHolding = (): boolean => {
  if (busy) return true;
  const x = G.state ? chanceOf(G.state).today : undefined;
  return !!x && x.day === G.state!.day && !!x.told && !x.done;
};

// ---------------- 台詞 ----------------

type Vars = Record<string, string>;
const vars = (s: GameState, v: Vars = {}): Vars => ({ you: shortName(s, 'hero'), ...v });
const say = (s: GameState, npc: NpcId, [text, expr]: LineT): StoryLine =>
  ({ speaker: npc, text: fillLine(fixCalls(npc, fillChat(lineText(text), vars(s), npc))), expr });
const nar = (text: string): StoryLine => ({ speaker: 'narrator', text: fillLine(text) });
function story(s: GameState, k: string, v: Vars = {}): StoryLine[] {
  return (CHANCE_DATA.story[k] ?? []).map(([who, text]) => {
    const x = fillLine(fillChat(lineText(text), vars(s, v)));
    return who === 'O' ? { speaker: 'host_observer', text: x } : { speaker: 'narrator', text: who === 'G' ? `「${x}」` : x };
  });
}
const ui = (k: string, v: Vars = {}): string => fillLine(fillChat(lineText(CHANCE_DATA.ui[k]), v));
const play = (lines: StoryLine[]): Promise<unknown> => G.ui.playStory(lines);
const nameOf = (s: GameState, n: NpcId): string => shortName(s, n);

// ---------------- 毎コマ ----------------

/** 主人公が、棟の共用の部屋で手の空いている時か */
function free(s: GameState): boolean {
  const room = s.actors.hero.pos.room;
  return !G.heroBusy && !pairing() && !sceneBreath(s) && !isWashRoom(room) && !/_vestibule$/.test(room) && ROOMS[room]?.area === (heroWing(s) === 'prison' ? 'prison' : 'living');
}

/** otherHold＝ほかの出来事の最中。始めずに待つ */
export function chanceTick(otherHold: boolean): void {
  const s = G.state;
  if (!s || busy) return;
  const dt = lastSim < 0 || s.simTime < lastSim ? 0 : Math.min(100, s.simTime - lastSim);
  lastSim = s.simTime;
  const x = chanceToday(s);
  if (!x || x.done) return;
  const id = x.id, at = PLACE[id];
  // ここで流すのは組み込みの物だけ（ほかの場所で作った物は、そちらが chanceIs を見て始める）
  if (!at && !['dark', 'lost', 'letter'].includes(id)) return;
  if (x.told && at) { wait(s, id, at, dt, otherHold); return; }
  if (otherHold || !chanceIs(s, id) || !free(s) || !heroStill(s) || (asking(s) && (id === 'lost' || id === 'letter'))) return;
  // その場で起きる物は、個室の中では起きない。奈落棟の出来事は、共同牢にいる時だけ
  const room = s.actors.hero.pos.room;
  if (at ? at.room === 'prison_cells' && room !== at.room : isPrivateRoom(room)) return;
  if (at) {
    cast = pick(s, id, at.n);
    if (cast.length < Math.min(at.n, chanceDef(id).min)) return;
    void announce(s, id);
  } else if (id === 'dark') {
    const near = pick(s, id, 3);
    if (near.length < 3 || !castReady(s, near, room, 21_000)) return;
    void run(s, id, () => dark(s, near, room));
  } else void run(s, id, () => found(s, id as 'lost' | 'letter'));
}
const pick = (s: GameState, id: ChanceId, n: number): NpcId[] => chancePeople(s, id, n, (n1) => !inCubicle(s, n1) && !engaged(n1, s) && s.actors[n1].goal?.target !== 'hero');

async function announce(s: GameState, id: ChanceId): Promise<void> {
  busy = true;
  G.heroBusy = true;
  try {
    if (id === 'bell') Sound.se('alarm'); else Sound.chime(0.7);
    const lines = story(s, `announce.${id}`);
    if (lines.length) await play(lines);
    if (G.state !== s) return;
    const x = chanceOf(s).today!;
    x.told = true;
    x.until = s.simTime + WAIT;
    hereAt = 0;
    if (CHANCE_DATA.ui[`toast.${id}`]) toast(ui(`toast.${id}`), 'info', 3600);
    G.save();
  } finally { busy = false; G.heroBusy = false; }
}

/** 出る人が歩いて集まり、主人公が来るのを待つ */
function wait(s: GameState, id: ChanceId, at: { room: string; x: number; y: number; n: number }, dt: number, otherHold: boolean): void {
  const x = chanceOf(s).today!;
  cast = cast.filter((n) => s.actors[n]?.alive && s.actors[n].house === s.actors.hero.house);
  // 開き直した後は、もう一度選ぶ
  if (cast.length < Math.min(at.n, chanceDef(id).min)) cast = pick(s, id, at.n);
  if (s.simTime > (x.until ?? 0) || s.phase !== chanceDef(id).phase || heroWing(s) !== (at.room === 'prison_cells' ? 'prison' : 'living')) {
    x.done = true;
    for (const n of cast) s.actors[n].sceneUntil = undefined;
    cast = [];
    if (CHANCE_DATA.ui[`gone.${id}`]) toast(ui(`gone.${id}`), 'info', 3200);
    return;
  }
  const spots = around(s, at);
  cast.forEach((n, i) => {
    // 自分で付けた足止め（sceneUntil）は数えない。会話の最中の人だけ待つ
    if (inCubicle(s, n) || engaged(n)) return;
    hold(s, n);
    if (goTo(s, n, at.room, spots[i % spots.length], 0, dt)) face(s, n);
  });
  const hero = s.actors.hero;
  if (hero.pos.room !== at.room) { hereAt = 0; return; }
  if (otherHold || !free(s) || hero.step || Math.abs(hero.pos.x - at.x) + Math.abs(hero.pos.y - at.y) > 14) return;
  hereAt ||= s.simTime;
  // 歩いて来るのを少し待ち、まだ来ない人だけ短い暗転で呼ぶ
  if (cast.length < chanceDef(id).min && cast.length < at.n) return;
  if (!cast.every((n) => s.actors[n].pos.room === at.room) && s.simTime - hereAt < 9000) return;
  if (s.simTime - hereAt < 1200) return;
  for (const n of cast) s.actors[n].sceneUntil = undefined;
  if (!castReady(s, cast, at.room, s.simTime - hereAt)) return;
  const who = [...cast];
  void run(s, id, () => ({ bell, lots, search, cold, hat } as Record<string, (s: GameState, c: NpcId[]) => Promise<void>>)[id](s, who), who, at.room);
}
/** 真ん中のまわりの、立てるマス（1 つおき） */
function around(s: GameState, at: { room: string; x: number; y: number }): { x: number; y: number }[] {
  const g = collisionOf(s, at.room), h = s.actors.hero.pos;
  const out: { x: number; y: number }[] = [];
  for (const [dx, dy] of [[-1, 0], [1, 0], [-3, 0], [3, 0], [0, 1], [-2, 1], [2, 1], [0, -1], [-2, -1], [2, -1], [-4, 1], [4, 1]]) {
    const x = at.x + dx, y = at.y + dy;
    if (g[y]?.[x] === false && !(h.room === at.room && h.x === x && h.y === y)) out.push({ x, y });
  }
  return out.length ? out : [at];
}

/** 場面を流して、見た事にする */
async function run(s: GameState, id: ChanceId, body: () => Promise<void>, who: NpcId[] = [], room = ''): Promise<void> {
  busy = true;
  G.heroBusy = true;
  let held: NpcId[] = [];
  try {
    if (who.length) { held = await assemble(s, who, room); for (const n of who) face(s, n); }
    await body();
    if (G.state !== s) return;
    finishChance(s, id);
    zukanSee(`chance:${id}`);
    noteSceneEnd(s);
    G.save();
  } finally {
    if (G.state === s) release(s, held);
    cast = [];
    busy = false;
    G.heroBusy = false;
  }
}
type Opt<T> = { label: string; value: T };
const ask = <T>(title: string, text: string, list: Opt<T>[]): Promise<T> =>
  choose<T>(title, fillLine(text), list.map((o) => ({ ...o, kind: 'secondary' as const })), {});

// ---------------- 8 つの場面 ----------------

/** 非常ベルの夜：何を持って飛び出してきたか */
async function bell(s: GameState, who: NpcId[]): Promise<void> {
  await play([...story(s, 'bell.in'), ...who.map((n) => say(s, n, chanceLine(n, 'bell')))]);
  if (G.state !== s) return;
  const n = await ask<NpcId>(ui('bell.q'), '', who.map((x) => ({ label: ui('bell.ask', { a: nameOf(s, x) }), value: x })));
  if (G.state !== s) return;
  await play([say(s, n, chanceLine(n, 'bell2')), ...story(s, 'bell.end')]);
  if (G.state !== s) return;
  chanceFriend(s, n, 'bell', CHANCE_FRIEND.bell);
  chanceAfter(s, n, chanceLine(n, 'bellA'));
}

/** 停電の夜：声だけを頼りに、だれかの隣へ行く */
async function dark(s: GameState, who: NpcId[], room: string): Promise<void> {
  const veil = document.createElement('div');
  veil.className = 'chance-dark';
  document.body.append(veil);
  let held: NpcId[] = [];
  try {
    Sound.se('arkgBlackout');
    void veil.offsetWidth;
    veil.classList.add('on');
    await play(story(s, 'dark.in'));
    if (G.state !== s) return;
    // 暗い間に、声の主が近くへ来る（目の前で湧かない）
    held = await assemble(s, who, room);
    const voice = (n: NpcId): string => `「${firstWords(say(s, n, chanceLine(n, 'dark')).text)}」`;
    await play(who.map((n) => nar(voice(n))));
    if (G.state !== s) return;
    const n = await ask<NpcId>(ui('dark.q'), '', who.map((x) => ({ label: voice(x), value: x })));
    if (G.state !== s) return;
    await play([...story(s, 'dark.go'), say(s, n, chanceLine(n, 'dark2'))]);
    await withCg('blackout', async () => { await play(story(s, 'dark.candle')); });
    veil.classList.remove('on');
    await play(story(s, 'dark.end'));
    if (G.state !== s) return;
    chanceFriend(s, n, 'dark', CHANCE_FRIEND.dark);
    chanceAfter(s, n, chanceLine(n, 'darkA'));
  } finally {
    veil.remove();
    if (G.state === s) release(s, held);
  }
}

/** 落とし物・差出人のない手紙：見つけて、棟の人に聞いて回る */
async function found(s: GameState, id: 'lost' | 'letter'): Promise<void> {
  const owner = chanceOwner(s, id);
  if (!owner) { chanceOf(s).today!.done = true; return; }
  Sound.se('notice');
  await play([...story(s, `${id}.in`), ...clue(s, id, owner)]);
  if (G.state !== s) return;
  const go = await ask<boolean>(ui(`${id}.q`), '', [{ label: ui(`${id}.yes`), value: true }, { label: ui(`${id}.no`), value: false }]);
  if (G.state !== s) return;
  if (!go) { await play(story(s, `${id}.left`)); return; }
  chanceOf(s).ask = { id, owner, tried: [], day: s.day };
  toast(ui(`${id}.toast`), 'info', 4200);
}
function clue(s: GameState, id: 'lost' | 'letter', owner: NpcId): StoryLine[] {
  const [a, b] = chanceLine(owner, id);
  return id === 'lost' ? story(s, 'lost.see', { thing: lineText(a), hint: lineText(b!) }) : [nar(`「${fillChat(lineText(a), vars(s))}」`)];
}

/** 聞いて回っている間に、まだ聞いていない人へ話しかけた。扱ったら true（ふつうの会話を開かない） */
export function chanceInteract(npc: NpcId): boolean {
  const s = G.state;
  if (!s || busy || G.heroBusy) return false;
  const q = asking(s);
  if (!q || q.tried.includes(npc) || !CHANCE_DATA.people[npc] || !onStage(s, npc)) return false;
  void askAbout(s, npc, q);
  return true;
}
async function askAbout(s: GameState, npc: NpcId, q: NonNullable<ReturnType<typeof asking>>): Promise<void> {
  const { id, owner } = q;
  let talk = false;
  busy = true;
  G.heroBusy = true;
  freezeCast([npc], true);
  try {
    const hint = clue(s, id, owner)[0].text;
    const v = await ask(nameOf(s, npc), hint, [{ label: ui(`${id}.show`), value: 'show' }, { label: ui('ask.talk'), value: 'talk' }, { label: ui(`${id}.quit`), value: 'quit' }]);
    if (G.state !== s) return;
    if (v === 'talk') { talk = true; return; }
    if (v === 'quit') { chanceOf(s).ask = undefined; await play(story(s, `${id}.left`)); return; }
    const r = askOwner(s, npc);
    await play([say(s, npc, chanceLine(npc, r === 'hit' ? (id === 'lost' ? 'own' : 'wrote') : id === 'lost' ? 'notmine' : 'notme')), ...(r === 'end' ? story(s, `${id}.fail`) : [])]);
    G.save();
  } finally {
    freezeCast([npc], false);
    busy = false;
    G.heroBusy = false;
  }
  if (talk && G.state === s) void G.ui.talkTo(npc, {});
}

/** くじの箱：当たりの焼き菓子の 1 つを、だれに渡すか */
async function lots(s: GameState, who: NpcId[]): Promise<void> {
  const w = lotWinner(s, who), rest = who.filter((n) => n !== w);
  const losers = rest.slice(0, 2);
  await play([...story(s, 'lots.in'), ...story(s, 'lots.draw'), ...losers.map((n) => say(s, n, chanceLine(n, 'lotlose')))]);
  if (G.state !== s) return;
  const mine = w === 'hero', wn = mine ? '' : nameOf(s, w);
  await play(mine ? story(s, 'lots.hero') : [...story(s, 'lots.other', { w: wn }), ...story(s, 'lots.think', { w: wn })]);
  if (G.state !== s) return;
  const q = ui(mine ? 'lots.heroq' : 'lots.otherq', { w: wn });
  const to = await ask<NpcId | null>(q, '', [...rest.map((n) => ({ label: ui(mine ? 'lots.give' : 'lots.tell', { a: nameOf(s, n) }), value: n as NpcId | null })), { label: ui(mine ? 'lots.both' : 'lots.me'), value: null }]);
  if (G.state !== s) return;
  if (to) {
    await play([say(s, to, chanceLine(to, 'lotgot'))]);
    if (G.state !== s) return;
    chanceFriend(s, to, 'lots', CHANCE_FRIEND.lots);
    if (w !== 'hero') chanceFriend(s, w, 'lots', CHANCE_FRIEND.lotsWinner);
    chanceAfter(s, to, chanceLine(to, 'lotA'));
  } else if (w === 'hero') await play(story(s, 'lots.bothend'));
  else {
    await play(story(s, 'lots.meend', { w: wn }));
    if (G.state !== s) return;
    chanceFriend(s, w, 'lots', CHANCE_FRIEND.lotsShare);
    chanceAfter(s, w, chanceLine(w, 'lotA'));
  }
}

/** 抜き打ちの点検：だれの物を懐に隠すか */
async function search(s: GameState, who: NpcId[]): Promise<void> {
  await play([...story(s, 'search.in'), ...who.map((n) => say(s, n, chanceLine(n, 'search')))]);
  if (G.state !== s) return;
  const to = await ask<NpcId | null>(ui('search.q'), '', [...who.map((n) => ({ label: ui('search.take', { a: nameOf(s, n) }), value: n as NpcId | null })), { label: ui('search.none'), value: null }]);
  if (G.state !== s) return;
  if (!to) { await play([...story(s, 'search.noneend'), ...story(s, 'search.guard')]); return; }
  const v = { a: nameOf(s, to) }, bad = searchFound(s, to), other = who.find((n) => n !== to);
  await play([...story(s, 'search.guard'), ...(bad ? [...story(s, 'search.bad', v), ...story(s, 'search.badend', v)] : [...story(s, 'search.ok', v), say(s, to, chanceLine(to, 'searchok'))]),
    ...(other ? story(s, 'search.other', { b: nameOf(s, other) }) : [])]);
  if (G.state !== s) return;
  chanceFriend(s, to, 'search', bad ? CHANCE_FRIEND.searchBad : CHANCE_FRIEND.search);
  if (!bad) chanceAfter(s, to, chanceLine(to, 'searchA'));
}

/** 冷える夜：2 人の寒い日の話と、1 枚の毛布 */
async function cold(s: GameState, who: NpcId[]): Promise<void> {
  const tale = (n: NpcId): StoryLine[] => (['cold1', 'cold2', 'cold3'] as const).map((k) => say(s, n, chanceLine(n, k)));
  const [a, b] = who;
  await play([...story(s, 'cold.in'), ...tale(a), ...(b ? [...story(s, 'cold.mid', { b: nameOf(s, b) }), ...tale(b)] : [])]);
  if (G.state !== s) return;
  const to = await ask<NpcId | null>(ui('cold.q'), '', [...who.map((n) => ({ label: ui('cold.give', { a: nameOf(s, n) }), value: n as NpcId | null })), { label: ui('cold.self'), value: null }]);
  if (G.state !== s) return;
  await play([...(to ? [say(s, to, chanceLine(to, 'blanket'))] : story(s, 'cold.selfend')), ...story(s, 'cold.end')]);
  if (G.state !== s || !to) return;
  chanceFriend(s, to, 'cold', CHANCE_FRIEND.cold);
  chanceAfter(s, to, chanceLine(to, 'coldA'));
}

/** 看守の忘れ物：帽子をだれかにかぶせるか、返しておくか */
async function hat(s: GameState, who: NpcId[]): Promise<void> {
  await play([...story(s, 'hat.in'), ...who.map((n) => say(s, n, chanceLine(n, 'hat')))]);
  if (G.state !== s) return;
  const to = await ask<NpcId | null>(ui('hat.q'), '', [...who.map((n) => ({ label: ui('hat.wear', { a: nameOf(s, n) }), value: n as NpcId | null })), { label: ui('hat.back'), value: null }]);
  if (G.state !== s) return;
  if (!to) {
    await play(story(s, 'hat.keep'));
    if (G.state === s) toast(ui(hatCoffee(s) ? 'hat.got' : 'hat.full'), 'info', 3000);
    return;
  }
  await play([say(s, to, chanceLine(to, 'hat2')), ...story(s, 'hat.guard', { a: nameOf(s, to) })]);
  if (G.state !== s) return;
  chanceFriend(s, to, 'hat', CHANCE_FRIEND.hat);
  chanceAfter(s, to, chanceLine(to, 'hatA'));
}

// ---------------- 開発メニュー・点検用 ----------------

export function devChance(s: GameState, id: ChanceId): void {
  const c = chanceOf(s);
  c.log = [];
  c.ask = undefined;
  c.today = { day: s.day, id };
  cast = [];
}
