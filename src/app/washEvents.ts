/**
 * シャワー・トイレの小さな出来事の流れ（決まりは core/washEvents.ts、台詞は data/wash_events.json）。
 * 主人公が前室（か男女の内部）に入ると、少しして起きる。相手がまだ来ていなければ、入った時にはもう居たことにする。
 */
import { distTier } from '../core/friendship';
import { G } from './game';
import { fillLine, toStory } from './life';
import { choose, fade, toast } from '../ui/dom';
import { sleep } from '../ui/loading';
import { Sound } from '../audio/audio';
import type { GameState } from '../core/types';
import { shortName } from '../core/state';
import { placeIn } from '../world/sim';
import { ROOMS } from '../world/maps';
import { cubicleOf, lingerInCubicle, placeInCubicle } from '../world/toilet';
import { freezeCast, inCubicle } from '../world/presence';
import { genderOf } from '../world/access';
import {
  WASH, WASH_ROOMS, fillWash, resolveWash, stuckHelper, stuckLetsIn, tierLine, tierOf, vestibuleOf, washDone, washPlan, xCount, type WashPlan,
} from '../core/washEvents';
import { heroWing, wingNpcs } from '../core/lifeScenes';
import { playLoverEvent } from './lover';
import type { CharId, NpcId } from '../data/characters';

type L = { s: string; t: string; e?: string };
const DELAY = 1400;
let busy = false;
let armed: { key: string; at: number } | null = null;
const story = (lines: L[]) => G.ui.playStory(toStory(lines), { plainHk: true });
export const washHolding = (): boolean => busy || armed !== null;

const GROUP_OF = (v: string) => Object.keys(WASH_ROOMS).filter((r) => vestibuleOf(r) === v);

export function washTick(holdOthers: boolean): void {
  const s = G.state;
  if (!s || busy || G.heroBusy || holdOthers) { armed = null; return; }
  const room = s.actors.hero.pos.room;
  const kind = WASH_ROOMS[room];
  if (!kind || washDone(s, kind)) { armed = null; return; }
  const key = `${kind}:${s.day}:${room}`;
  if (!armed || armed.key !== key) { armed = { key, at: s.simTime }; return; }
  if (s.simTime - armed.at < DELAY) return;
  armed = null;
  const vest = vestibuleOf(room);
  const present = wingNpcs(s).filter((n) => GROUP_OF(vest).includes(s.actors[n].pos.room));
  const p = washPlan(s, room, present);
  if (!p) return;
  void play(p, vest);
}

/** 紙がない人が個室にこもっている長さ（渡してから少しして出てくる） */
const PAPER_MS = 18_000;

/** 相手をその場に（同性・男女に関係ない物は主人公の近く、出られない人は異性用の内部に、紙がない人は主人公のいる部屋の個室の中に）。置けなければ false */
function stage(p: WashPlan, vest: string): boolean {
  const s = G.state!;
  const hero = s.actors.hero;
  // 最後のタオルの取り合いは、タオル棚の前で（2026-12-21 通しの確認：個室の扉の前に立ったまま「タオル棚に……手を伸ばした」と出ていた）
  if (p.id === 'sh_towel') {
    const shelf = ROOMS[hero.pos.room]?.inspects?.find((i) => i.id.endsWith('_towel'));
    if (shelf) { placeIn(s, 'hero', hero.pos.room, { x: shelf.x - 1, y: shelf.y + 1 }); hero.pos.dir = 'right'; }
  }
  for (const n of [p.a, p.b].filter(Boolean) as NpcId[]) {
    const a = s.actors[n];
    if (p.id === 'wc_paper') {
      // 個室の中から声をかける。もうこの部屋の個室にいればそのまま（話の途中で出てこないよう、少しこもる時間を延ばす）
      if (cubicleOf(s, n)?.room === hero.pos.room) { lingerInCubicle(s, n, PAPER_MS); continue; }
      a.path = []; a.route = [];
      if (!placeInCubicle(s, n, hero.pos.room, PAPER_MS)) return false;
      continue;
    }
    // 歩きかけのまま止めると、話の間も話の後も歩く姿で固まって見える（2026-12-10 本人の実機「NPC が話して固まってる」）
    a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.moving = false;
    a.busyUntil = s.simTime + 30_000;
    if (p.id === 'x_stuck') {
      const inner = GROUP_OF(vest).find((r) => r !== vest && r.endsWith(genderOf(s, n) === 'f' ? '_female' : '_male'));
      // もう中の個室にこもっている人はそのまま（出られない間に出てこないよう、こもる時間を延ばす）
      if (inner && a.pos.room === inner && inCubicle(s, n)) { lingerInCubicle(s, n, 40_000); continue; }
      // 中の個室にこもっていたことにする（空きが無ければ中の部屋に）。主人公からは見えない所
      if (inner && !placeInCubicle(s, n, inner, 40_000) && a.pos.room !== inner) placeIn(s, n, inner);
    } else if (p.id !== 'sh_forgot' && (a.pos.room !== hero.pos.room || p.id === 'sh_towel')) placeIn(s, n, hero.pos.room, { x: hero.pos.x, y: hero.pos.y + 1 });
  }
  return true;
}

/** 相手が主人公の方を向く */
function faceHero(s: GameState, n: NpcId): void {
  const a = s.actors[n];
  const h = s.actors.hero;
  const dx = h.pos.x - a.pos.x;
  const dy = h.pos.y - a.pos.y;
  a.pos.dir = Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down';
  h.pos.dir = Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? 'right' : 'left') : dy < 0 ? 'down' : 'up';
}

/** 声が個室や扉の向こうから届く出来事（相手は主人公のそばに出てこない） */
const OFFSTAGE = new Set(['wc_paper', 'x_stuck', 'sh_forgot']);

async function play(p: WashPlan, vest: string): Promise<void> {
  const s = G.state!;
  const cast = [p.a, p.b].filter(Boolean) as NpcId[];
  busy = true;
  G.heroBusy = true;
  let frozen = false;
  try {
    const hero = s.actors.hero;
    hero.path = [];
    // 出だし（2026-12-10 本人「発生のタイミングがいきなり」）：
    // まだ部屋にいなかった人を呼ぶ時は、扉の出入りと同じ短い暗転の間に置く（目の前に急に湧かない）
    const moves = p.id === 'sh_towel' || (!OFFSTAGE.has(p.id) && cast.some((n) => s.actors[n].pos.room !== hero.pos.room));
    if (moves) await fade(true, 220);
    const ok = stage(p, vest);
    // 話の間は、出る人をその場に留める（前は話の途中で用事の続きに歩いて行き、別の部屋にいるのに話していた。2026-12-18）
    freezeCast(cast, true);
    frozen = true;
    if (moves) await fade(false, 260);
    if (!ok) return;
    // 気配：相手がこちらを向いて吹き出しが出て、一拍おいてから話が始まる
    const near = cast.filter((n) => s.actors[n].pos.room === hero.pos.room && !cubicleOf(s, n));
    for (const n of near) { faceHero(s, n); s.actors[n].bubble = { text: '…', until: s.simTime + 1600 }; }
    Sound.se('notice', { volume: 0.35 });
    await sleep(near.length ? 800 : 450);
    // 始まる直前にもう一度確かめる：目の前で話す人が、その部屋にいて個室にこもっていないこと（扉の向こうの声の出来事は除く）
    if (!OFFSTAGE.has(p.id) && !p.id.startsWith('lv_') && cast.some((n) => s.actors[n].pos.room !== hero.pos.room || inCubicle(s, n) || !s.actors[n].alive)) return;
    await run(p);
    G.save();
  } finally {
    // 話が終わったら、相手はすぐふだんの行動へ戻る（前は 30 秒その場で止まったままだった）。紙がない人は個室の中のまま
    for (const n of cast) {
      const a = s.actors[n];
      if (!a?.alive || p.id === 'wc_paper' || cubicleOf(s, n)) continue;
      a.bubble = undefined;
      a.busyUntil = s.simTime + 1200;
      a.nextThink = s.simTime + 1200;
    }
    if (frozen) freezeCast(cast, false);
    busy = false;
    G.heroBusy = false;
  }
}

const by = (p: WashPlan, m: Record<string, unknown>, id: NpcId) => fillWash(G.state!, tierLine(G.state!, m as never, id), p, id);

async function ask<T extends string>(title: string, q: string, opts: { label: string; value: T }[], cancel: T): Promise<T> {
  return choose<T>(title, fillLine(q), opts.map((o, i) => ({ ...o, kind: i === 0 ? 'primary' as const : 'secondary' as const })), { cancel });
}

async function run(p: WashPlan): Promise<void> {
  const s = G.state!;
  // 恋人の場面（app/lover.ts）
  if (p.id === 'lv_shower' || p.id === 'lv_toilet') {
    await playLoverEvent(p.id === 'lv_shower' ? 'shower' : 'toilet', p.a!);
    resolveWash(s, p, '');
    return;
  }
  const W = WASH[p.id];
  const a = p.a;
  const nm = (x?: CharId) => (x ? shortName(s, x) : '');
  const intro = fillWash(s, W.intro ?? '', p);
  switch (p.id) {
    case 'sh_queue': {
      await story([{ s: 'narrator', t: intro }, { s: a!, t: by(p, W.open, a!) }]);
      const pick = await ask(W.title, W.q, [{ label: W.yield, value: 'yield' }, { label: W.take, value: 'take' }], 'yield');
      const warm = ['mid', 'close'].includes(tierOf(s, a!));
      const lines: L[] = [{ s: a!, t: by(p, pick === 'yield' ? W.yieldRe : W.takeRe, a!), e: 'smile' }];
      if (pick === 'yield' && warm && W.habit[a!]) lines.push({ s: a!, t: W.habit[a!], e: 'smile' });
      await story(lines);
      resolveWash(s, p, pick);
      if (pick === 'yield' && warm && W.habit[a!]) toast(`${nm(a)}の小さな習慣を、手帳に記録した`, 'info', 2600);
      break;
    }
    case 'sh_lukewarm':
    case 'wc_sink': {
      await story([{ s: 'narrator', t: intro }, { s: a!, t: by(p, W.open, a!) }]);
      const keys = p.id === 'sh_lukewarm' ? ['agree', 'shrug'] : ['warm', 'light'];
      const pick = await ask(W.title, W.q, keys.map((k) => ({ label: W[k], value: k })), keys[0]);
      await story([{ s: 'hero', t: W[`${pick}Line`] }, { s: 'narrator', t: fillWash(s, W[`${pick}Re`], p) }]);
      resolveWash(s, p, pick);
      break;
    }
    case 'sh_mirror': {
      const b = p.b!;
      await story([{ s: 'narrator', t: intro }, { s: a!, t: W.lines[a!], e: 'anger' }, { s: b, t: W.lines[b], e: 'sad' }]);
      const pick = await ask(W.title, W.q, [
        { label: fillWash(s, W.sideA, p), value: 'a' }, { label: fillWash(s, W.sideB, p), value: 'b' }, { label: W.share, value: 'share' },
      ], 'share');
      if (pick === 'share') await story([{ s: 'hero', t: '交代で使えばいいんじゃない？ 時間を決めて。' }, { s: 'narrator', t: W.shareRe }]);
      else {
        const win = pick === 'a' ? a! : b;
        const lose = pick === 'a' ? b : a!;
        await story([{ s: win, t: W.pick[win], e: 'smile' }, { s: lose, t: W.lose[lose], e: 'sad' }]);
      }
      resolveWash(s, p, pick);
      break;
    }
    case 'sh_towel': {
      await story([{ s: 'narrator', t: intro }, { s: a!, t: by(p, W.open, a!) }]);
      const pick = await ask(W.title, W.q, [{ label: W.give, value: 'give' }, { label: W.take, value: 'take' }, { label: W.ask, value: 'ask' }], 'give');
      if (pick === 'ask') await story([{ s: 'narrator', t: fillWash(s, W.askRe, p) }]);
      else await story([{ s: a!, t: by(p, pick === 'give' ? W.giveRe : W.takeRe, a!), e: pick === 'give' ? 'smile' : 'sad' }]);
      resolveWash(s, p, pick);
      break;
    }
    case 'sh_forgot': {
      const item = W.items[a!];
      await story([{ s: 'narrator', t: fillWash(s, W.intro, { ...p, item }) }]);
      const pick = await ask(W.title, W.q, [{ label: W.bring, value: 'bring' }, { label: W.leave, value: 'leave' }], 'bring');
      if (pick === 'bring') await story([{ s: 'narrator', t: `（${heroWing(s) === 'prison' ? `${nm(a)}の房の格子を叩いて` : `${nm(a)}の部屋の扉を叩いて`}、${item}を渡した）` }, { s: a!, t: by(p, W.thanks, a!), e: 'smile' }]);
      else await story([{ s: 'narrator', t: W.leaveRe }]);
      resolveWash(s, p, pick);
      break;
    }
    case 'wc_broken': {
      // 奈落棟には管理人がいないので、看守を呼ぶ
      const inPrison = heroWing(s) === 'prison';
      await story([{ s: 'narrator', t: W.intro }]);
      const pick = await ask(W.title, W.q, [{ label: W.fix, value: 'fix' }, { label: inPrison ? W.callP : W.call, value: 'call' }, { label: W.leave, value: 'leave' }], 'call');
      const lines: L[] = [{ s: 'narrator', t: W[`${pick}Done${pick === 'call' && inPrison ? 'P' : ''}`] }];
      if (pick === 'fix' && a) lines.push({ s: a, t: by(p, W.seen, a), e: 'smile' });
      await story(lines);
      resolveWash(s, p, pick);
      break;
    }
    case 'wc_paper': {
      await story([{ s: 'narrator', t: intro }, { s: a!, t: by(p, W.call, a!), e: 'sad' }]);
      const pick = await ask(W.title, W.q, [{ label: W.give, value: 'give' }, { label: W.ignore, value: 'ignore' }], 'give');
      if (pick === 'give') await story([{ s: a!, t: by(p, W.thanks, a!), e: 'smile' }]);
      else await story([{ s: 'narrator', t: W.ignoreRe }]);
      resolveWash(s, p, pick);
      break;
    }
    case 'wc_line': {
      await story([{ s: 'narrator', t: intro }, { s: a!, t: by(p, W.open, a!) }]);
      const pick = await ask(W.title, W.q, [{ label: W.yield, value: 'yield' }, { label: W.wait, value: 'wait' }], 'yield');
      if (pick === 'yield') await story([{ s: a!, t: by(p, W.yieldRe, a!), e: 'smile' }]);
      else await story([{ s: 'narrator', t: fillWash(s, W.waitRe, p) }]);
      resolveWash(s, p, pick);
      break;
    }
    case 'x_bump': {
      const P = W.people[a!];
      // 2 回目の台詞（「また会ったな」の親しい言い方）は打ち解けた段から。他人・顔見知りのうちは 1 回目の台詞のまま（2026-12-06 の距離感）
      const second = xCount(s, 'x_bump', a!) >= 1 && distTier(s, a!) >= 2;
      await story([{ s: 'narrator', t: intro }, { s: a!, t: fillWash(s, second ? P.r2 : P.r1, p, a), e: second ? 'smile' : 'surprise' }]);
      const pick = await ask(W.title, W.q, [{ label: W.plain, value: 'plain' }, { label: W.praise, value: 'praise' }, { label: W.away, value: 'away' }], 'away');
      await story([{ s: 'hero', t: W[`${pick}Line`] }, { s: a!, t: fillWash(s, P[pick], p, a), e: pick === 'praise' ? 'smile' : 'normal' }, { s: 'narrator', t: fillWash(s, W.after, p) }]);
      resolveWash(s, p, pick);
      break;
    }
    case 'x_stuck': {
      const P = W.people[a!];
      const second = xCount(s, 'x_stuck', a!) >= 1;
      const inner = genderOf(s, a!) === 'f' ? '女性トイレ' : '男性トイレ';
      const helper = stuckHelper(s, a!);
      const who = helper ? shortName(s, helper) : genderOf(s, a!) === 'f' ? '女性の誰か' : '男性の誰か';
      await story([{ s: 'narrator', t: fillWash(s, W.intro, p).replace('{room}', inner) }, { s: a!, t: fillWash(s, second ? P.call2 : P.call1, p, a), e: 'sad' }]);
      const opts: { label: string; value: string }[] = [{ label: W.tell, value: 'tell' }, { label: W.help.replace('{who}', who), value: 'help' }];
      if (P.ok !== '') opts.push({ label: W.enter, value: 'enter' });
      let pick = await ask(W.title, W.q, opts, 'help');
      if (pick === 'enter') {
        await story([{ s: 'hero', t: W.askEnter }]);
        if (stuckLetsIn(s, a!)) await story([{ s: a!, t: fillWash(s, P.ok, p, a) }, { s: 'narrator', t: W.enterDone }, { s: a!, t: fillWash(s, P.enter, p, a), e: 'smile' }]);
        else {
          await story([{ s: a!, t: fillWash(s, P.no, p, a) }]);
          pick = await ask(W.title, W.q, opts.slice(0, 2), 'help');
        }
      }
      if (pick === 'tell') await story([{ s: 'hero', t: W.tellLine }, { s: 'narrator', t: W.tellDone }, { s: a!, t: fillWash(s, P.tell, p, a), e: 'smile' }]);
      else if (pick === 'help') await story([{ s: 'narrator', t: helper ? W.helpDone.replace('{h}', shortName(s, helper)) : W.helpNone }, { s: a!, t: fillWash(s, P.help, p, a), e: 'smile' }]);
      resolveWash(s, p, pick);
      break;
    }
  }
}
