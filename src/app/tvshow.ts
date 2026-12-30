/**
 * リアリティ番組の場面の流れ（決まりは core/tvshow.ts、画面は ui/tvshow.ts、台詞は data/tvshow.json。2026-12-10）。
 * - 朝の番組：DAY 2 から毎朝 8:00。主人公は館のスクリーンの前へ移され（生活棟は食堂、奈落棟は共同牢）、強制で見る（12-10 本人）。
 *   ロザリー（とユリウス）はその時間、自分の個室にこもる。寝過ごした・その朝を過ぎた時は、放送は主人公抜きで済む（効き目は同じ）。
 * - 告白部屋：夜 21:00〜23:00 のどこかで番組スタッフに呼ばれる（行く・断る）。NPC の本音も夜ごとに撮られる。
 * - 合コンの夜：生活棟にセリーヌかランスがいる夜（DAY 2 から、1 大会 1 回）、夕食の時間に。主人公が奈落棟なら主人公抜きで済む。
 */
import { unlockCastBy } from './castUnlock';
import { G, setFieldBgm } from './game';
import { fillLine, toStory } from './life';
import { Sound } from '../audio/audio';
import { choose, fade, h, toast } from '../ui/dom';
import { bgUrl } from '../ui/art';
import { pairing } from '../ui/pairtalk';
import { setScreenOverride } from '../ui/worldscreen';
import { loadImages } from '../ui/loading';
import {
  openConfession, openStudio, pickDrink, pickHeroAnswer, pickKingCmd, pickPartner, pickSeat, revealPicks, showKingDraw, showTopicCard, studioName, toastSpark,
  type ClipView, type Line, type MedalRowView, type RankRowView, type TopicCardView,
} from '../ui/tvshow';
import {
  GK_DATA, GKT, KING_CMDS, answerers, applyHeroAnswer, applyHeroGesture, applyIdeal, applyKingDo, applyKingRefused, applyNamed, applyPraise, cardOf, drawCards,
  fillB, gestureTargets, glanceOf, kingAnswer, kingDraw, npcAnswer, npcIdeal, npcKingCmd, twoPerson,
  type CardId, type HeroAns, type KingCmd, type L2,
} from '../core/goukonTalk';
import { CAM_KINDS, GOUKON_DECLINE, type GoukonMoment } from '../core/tvshow';
import { assetUrl } from '../assets/registry';
import { MATCHES } from '../matches/registry';
import { clockMinutes, fmtClock } from '../core/clock';
import { adjustRel, aliveIds, rel, shortName } from '../core/state';
import { hashString } from '../core/rng';
import { MARRIED } from '../core/lover';
import {
  TV, TV_DATA, applyAired, attitudeOf, confCallAt, confQuestions, drinkOf, DRINKS, fillTv, fmtVotes, goukonSeatTalk, goukonSeats, goukonTargets,
  goukonTonight, dayCandidates, heroBand, missCandidates, rankEdge, highlightsFor, hlTexts, isConfClip, palFrame, livingMembers, confCandidates, falloutsFor, applyFallout, trustTalkDue, type Fallout, type FalloutAns, npcConfessions, rankingFor, medalRowsFor, heroMedalBand, type MedalRow, recordConfession, resolveGoukon, romanceCandidates, SKIPS_SHOW, tvOf,
  type Attitude, type ConfAnswer, type Drink, type Highlight, type TvLine,
} from '../core/tvshow';
import { collisionOf, moveActor, occupiedSet, placeIn, setPathTo, speedOf } from '../world/sim';
import { standUp } from '../world/seats';
import { awaitsHero, inCubicle, onStage } from '../world/presence';
import { npcConfessLines } from '../core/tvConfess';
import { VIEWERS, flowFor, lettersFor } from '../core/tvViewers';
import { popBubble, reactLine } from '../npc/reactBubble';
import { homeOf, placeTitle } from '../world/rooms';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { fixCalls } from '../npc/lineCtx';
import { getLang, t as ui } from '../i18n/i18n';
import { lineText } from '../i18n/data';
import type { GameState } from '../core/types';

const D = TV_DATA;
const DELAY = 1500;
const MONITOR_SPOT = { x: 35, y: 8 };
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
let busy = false;
let armed: { key: string; at: number } | null = null;

/** 始まる直前と最中。NPC から主人公へ話しかけるのを止める */
export const tvHolding = (): boolean => busy || (armed !== null && !!G.state && G.state.simTime - armed.at < 10_000);
/** 始める前の少しの間（ほかの場面の待ちを横取りしない。古い待ちは捨てる）。始めてよければ true */
function ready(s: GameState, key: string, onArm?: () => void): boolean {
  if (armed && armed.key !== key && s.simTime - armed.at < 10_000) return false;
  if (!armed || armed.key !== key) { armed = { key, at: s.simTime }; onArm?.(); return false; }
  if (s.simTime - armed.at < DELAY) return false;
  armed = null;
  return true;
}

const pickOf = <T,>(s: GameState, arr: readonly T[], key: string): T => arr[hashString(`${s.seed}:${key}`) % arr.length];
const nameOf = (s: GameState, id: string): string =>
  id === 'narrator' ? '' : id === 'hero' ? s.hero.name : id.startsWith('studio_') ? studioName(id) : id in NPC_BY_ID ? shortName(s, id as NpcId) : '';
type V = { a?: CharId; b?: CharId; votes?: string; m?: CharId; text?: string; game?: string; cam?: string; day?: number; to?: string; to2?: string };
/** {a} の代わりに文（合コンの組の並び）を入れる時は v.text。{game} は競技の名前、{cam} はカメラの番号 */
const fillT = (s: GameState, t: string, v: V = {}): string =>
  fillLine(fillTv(s, v.text ? t.replace(/\{a\}/g, v.text) : t, v)).replace(/\{game\}/g, v.game ?? '').replace(/\{cam\}/g, v.cam ?? '').replace(/\{day\}/g, String(v.day ?? '')).replace(/\{to\}/g, v.to ?? '').replace(/\{to2\}/g, v.to2 ?? '');
const who = (l: TvLine, v: V): string => (l.s === '{a}' ? v.a ?? 'narrator' : l.s === '{b}' ? v.b ?? 'narrator' : l.s === '{m}' ? v.m ?? 'narrator' : l.s);
const lines = (s: GameState, ls: readonly TvLine[], v: V = {}): Line[] => ls.map((l) => { const w = who(l, v); return { who: w, name: nameOf(s, w), text: fillT(s, l.t, v), expr: l.e }; });
const story = (s: GameState, ls: readonly TvLine[], v: V = {}) => toStory(ls.map((l) => ({ s: who(l, v), t: fillTv(s, v.text ? l.t.replace(/\{a\}/g, v.text) : l.t, v), e: l.e })));

/** 共同牢の奥の壁の投影の真ん中（マス。番組の始まりに画面をそこへ寄せる。scenes/FieldScene.ts の PRISON_PROJ と同じ所） */
const PRISON_PROJ_FOCUS = { x: 21.2, y: 4.5 };
const screenRoom = (s: GameState): string => (s.actors.hero.house === 'prison' ? 'prison_cells' : 'dining');
const sameWing = (s: GameState, id: CharId) => s.actors[id]?.alive && s.actors[id].house === s.actors.hero.house;

// ======================================================================
// スクリーンの前に集まる人（12-10 夜 本人「番組始まったら強制移動させられたけど私以外誰もいなかったので、ロザリーとユリウス、セリーヌ以外は居るようにしてね」）
// ======================================================================

/** 共同牢で投影の前に立つ所（奥の壁の投影の下、房の前の通路。埋まっていれば近くの空いたマス） */
const PRISON_WATCH = [{ x: 19, y: 9 }, { x: 23, y: 9 }, { x: 17, y: 9 }, { x: 25, y: 9 }, { x: 20, y: 10 }, { x: 22, y: 10 }, { x: 18, y: 10 }, { x: 24, y: 10 }, { x: 16, y: 10 }, { x: 26, y: 10 }];
/** 共同牢で主人公が見る所（投影の真ん中の下）と、CM・放送の後に画面を寄せる所（投影と見ている人の両方が入る） */
const PRISON_HERO_SPOT = { x: 21, y: 9 };
const PRISON_WATCH_FOCUS = { x: 21.2, y: 5.6 };
/**
 * 食堂で番組を見る所。速報の観戦（WATCH_SPOTS）よりスクリーンから 1〜2 マス離す（すぐ下だと頭の上の吹き出しがスクリーンの板に隠れる）。
 * 主人公（35,8）の左右に 1 列、ローテーブルの後ろにもう 1 列。ソファの間の通路（横 35〜37、縦 9 から下）には立たない
 */
const SHOW_SPOTS = [{ x: 32, y: 8 }, { x: 38, y: 8 }, { x: 30, y: 8 }, { x: 40, y: 8 }, { x: 28, y: 8 }, { x: 42, y: 8 }, { x: 44, y: 8 }, { x: 29, y: 11 }, { x: 41, y: 11 }, { x: 32, y: 11 }, { x: 44, y: 11 }, { x: 27, y: 11 }, { x: 39, y: 11 }];
/** 番組の間、スクリーンの前で見ている人（番組の後に元の過ごし方へ戻す） */
let watchers: NpcId[] = [];

/** 同じ棟の人を、スクリーンの前へ集める（もう部屋にいて座っている人は、その席で見る）。番組の間は止めておく */
function gather(s: GameState, room: string): NpcId[] {
  const spots = room === 'dining' ? SHOW_SPOTS : PRISON_WATCH;
  const minY = room === 'dining' ? 8 : 9;
  const out: NpcId[] = [];
  let k = 0;
  for (const id of aliveIds(s)) {
    if (id === 'hero' || SKIPS_SHOW.has(id) || !sameWing(s, id)) continue;
    const a = s.actors[id as NpcId];
    const seated = a.pos.room === room && !!a.seat;
    if (!seated) {
      // 空いたマスが近くに無く、スクリーンのすぐ下（吹き出しが板に隠れる所）へずれたら、次の所を試す
      for (let tries = 0; tries < spots.length; tries++) {
        placeIn(s, id as NpcId, room, spots[k++ % spots.length]);
        if (a.pos.y >= minY) break;
      }
      a.pos.dir = 'up';
    }
    a.goal = undefined;
    a.bubble = undefined;
    a.busyUntil = s.simTime + 3_600_000;
    out.push(id as NpcId);
  }
  return out;
}

/** 番組が済んだ：止めていた人を元の過ごし方へ戻す（次の判断で、それぞれ自分の予定へ歩いて行く） */
function release(s: GameState): void {
  for (const id of watchers) { const a = s.actors[id]; if (a?.alive) { a.busyUntil = s.simTime; a.goal = undefined; } }
  watchers = [];
  G.camFocus = null;
}

/** 頭の上の一言を、見ている人に順に出す。pickFam は族を返す（null は黙っている）。戻り値は出し終わるまでの ms */
function bubbles(s: GameState, pickFam: (id: NpcId) => { fam: string; x?: string } | null, salt: string, gap = 650, ms = 2600): number {
  // 続けて出す 2 人は離れた所の人にする（横に並べて、左半分と右半分から交互に。隣どうしの吹き出しが重ならないように）。始まりは種で回す
  const byX = [...watchers].sort((a, b) => s.actors[a].pos.x - s.actors[b].pos.x || s.actors[a].pos.y - s.actors[b].pos.y);
  const half = Math.ceil(byX.length / 2);
  const woven = byX.slice(0, half).flatMap((id, i) => (byX[half + i] ? [id, byX[half + i]] : [id]));
  const r = woven.length ? hashString(`${s.seed}:${s.day}:${salt}`) % woven.length : 0;
  const ids = [...woven.slice(r), ...woven.slice(0, r)];
  let at = 250;
  for (const id of ids) {
    const f = pickFam(id);
    if (!f) continue;
    const t = reactLine(f.fam, id, f.x ? { x: f.x } : {}, `${s.day}:${salt}`);
    if (!t) continue;
    popBubble(s, id, t, at, ms);
    at += gap;
  }
  return at + ms - gap;
}

/** 名場面を見た後の反応の族（名指しされた・裏切った/裏切られた・自分が出た・恋の場面・誰かの場面） */
function clipReaction(s: GameState, id: NpcId, hls: Highlight[]): { fam: string; x?: string } {
  const nm = (x?: CharId) => (!x ? '' : x === 'hero' ? s.hero.name : shortName(s, x as NpcId));
  for (const hl of hls) {
    if (hl.kind === 'confWary' && hl.a === id) return { fam: 'tv.namedBad', x: s.hero.name };
    if ((hl.kind === 'confTrust' || hl.kind === 'confLove' || hl.kind === 'confLoveRival' || hl.kind === 'confRival') && hl.a === id) return { fam: 'tv.namedGood', x: s.hero.name };
    // NPC の告白で名前を出された人は、言った人へ返す
    if (hl.kind === 'npcConfWary' && hl.b === id) return { fam: 'tv.namedBad', x: nm(hl.a) };
    if ((hl.kind === 'npcConfTrust' || hl.kind === 'npcConfLove') && hl.b === id) return { fam: 'tv.namedGood', x: nm(hl.a) };
    if (hl.kind === 'betray' && hl.b === id) return { fam: 'tv.betrayed', x: nm(hl.a) };
    if (hl.kind === 'betray' && hl.a === id) return { fam: 'tv.betrayer', x: nm(hl.b) };
  }
  if (hls.some((hl) => hl.a === id || hl.b === id || hl.pairs?.some((p) => p.includes(id)))) return { fam: 'tv.me' };
  const love = hls.find((hl) => ['goukon', 'goukonHands', 'dating', 'npcConfLove', 'confLove', 'confLoveRival', 'camCaughtDuo'].includes(hl.kind) && !palFrame(s, hl));
  const r = hashString(`${s.seed}:${s.day}:cr:${id}`) % 10;
  if (love && r < 4) return { fam: 'tv.love', x: nm(love.kind.startsWith('conf') || love.kind === 'camCaughtDuo' ? 'hero' : love.a ?? love.pairs?.[0]?.[0]) };
  const other = hls.filter((hl) => hl.a && hl.a !== id);
  if (other.length && r < 8) return { fam: 'tv.other', x: nm(other[r % other.length].a) };
  return { fam: 'tv.cm' };
}

/** ランキングの後の反応の族（自分の順位。主人公が上位か下位なら、仲の良い人は主人公のことを言う） */
function rankReaction(s: GameState, id: NpcId, rows: ReturnType<typeof rankingFor>): { fam: string; x?: string } {
  const n = rows.length;
  const me = rows.find((r) => r.id === id);
  const hero = rows.find((r) => r.id === 'hero');
  const fond = rel(s, id, 'hero').like >= 15;
  const k = rankEdge(n);
  // 残り2人では、主人公の順位に「狙われる」などと言う相手が自分しかいないので、自分の順位だけに反応する
  if (hero && fond && aliveIds(s).length > 2 && (hero.rank <= k || hero.rank > n - k) && hashString(`${s.seed}:${s.day}:rh:${id}`) % 2 === 0) return { fam: hero.rank <= k ? 'tv.heroTop' : 'tv.heroLow', x: s.hero.name };
  if (!me) return { fam: 'tv.cm' };
  return { fam: me.rank === 1 ? 'tv.rankFirst' : me.rank <= k ? 'tv.rankTop' : me.rank > n - k ? 'tv.rankLow' : 'tv.rankMid' };
}

// ======================================================================
// 朝の番組
// ======================================================================

/**
 * 「時間を進める」で朝の番組を飛び越さない（2026-12-10 本人「時間飛ばすのにテレビの番組が入ってない」）。
 * その朝の番組がまだなら 8:00 を返す（進める先がそれより後なら、ここで止めて番組を流す）。済んでいれば null
 */
export function showHoldAt(s: GameState): number | null {
  if (s.day < 2 || s.phase !== 'morning' || tvOf(s).shown.includes(s.day)) return null;
  return clockMinutes(s) < TV.showUntil ? TV.showAt : null;
}
/** 番組が終わったら、選んでいた所まで続けて進める（app/game.ts の skipTo・skipFree） */
let resumeAfterShow: (() => void) | null = null;
export function afterShow(fn: (() => void) | null): void { resumeAfterShow = fn; }

export function showTick(): void {
  const s = G.state;
  if (!s || busy || G.heroBusy || s.day < 2) return;
  const tv = tvOf(s);
  if (tv.shown.includes(s.day)) return;
  // 朝を過ぎていた（セーブの再開・開発の飛び越しなど）：主人公抜きで済ませる
  if (s.phase !== 'morning') { if (s.phase !== 'prologue') airOffscreen(s); return; }
  const m = clockMinutes(s);
  const dev = !!s.flags.devShow;
  if (m < TV.showAt && !dev) return;
  if (m >= TV.showUntil && !dev) { airOffscreen(s); toast(fillLine(D.show.missed), 'info', 3600); return; }
  // 「2人で話す」に応じた人と自室へ歩いている間は始めない（応じた直後に相手がスクリーンの前へ移され「やめになった」と出ていた。12-25）。話し終えてから、番組の時間のうちに始まる
  if (pairing() && m < TV.showUntil - 5 && !dev) return;
  if (!ready(s, `show:${s.day}`, () => { Sound.se('notice', { volume: 0.5 }); toast(s.actors.hero.house === 'prison' ? D.show.callPrison : D.show.call, 'info', 2600); })) return;
  delete s.flags.devShow;
  void playShow();
}

/** メダルの順位のコーナー：全員を 2 列で出し、1 位と主人公にひと言ずつ */
async function medalCorner(s: GameState, st: Awaited<ReturnType<typeof openStudio>>, rows: MedalRow[]): Promise<void> {
  const M = D.show.medal;
  await st.rankSay(lines(s, M.intro));
  const views: MedalRowView[] = rows.map((r) => ({ id: r.id, name: nameOf(s, r.id), medals: r.medals, rank: r.rank, move: r.move, me: r.id === 'hero', tag: r.prison ? D.prisonTag : undefined }));
  await st.medalBoard(`${D.medalTitle}　DAY ${s.day}`, views, (n) => D.medals.replace('{n}', String(n)));
  const tops = rows.filter((r) => r.rank === 1);
  const top = tops.find((r) => r.id !== 'hero') ?? tops[0];
  const band = heroMedalBand(rows);
  if (tops.length > 1) await st.rankSay(lines(s, tops.length === 2 ? M.tie2 : M.tie));
  else if (top.id !== 'hero') await st.rankSay(lines(s, pickOf(s, M.first, `medal:${s.day}`), { a: top.id, votes: D.medals.replace('{n}', String(top.medals)) }));
  await st.rankSay(lines(s, M.hero[band]));
  const down = rows.filter((r) => r.prison);
  if (down.length && hashString(`${s.seed}:${s.day}:mp`) % 2 === 0) await st.rankSay(lines(s, down.length === 1 ? M.prisonOne : M.prison, { a: down[0].id }));
}

function airOffscreen(s: GameState): void {
  resumeAfterShow = null;
  const tv = tvOf(s);
  rankingFor(s);
  medalRowsFor(s);
  applyAired(s);
  tv.shown.push(s.day);
  G.save();
}

/** 競技の名前（名場面のテロップ用。無い時は空） */
const gameName = (id?: string): string => {
  const e = id ? (MATCHES as Record<string, { name?: string } | undefined>)[id] : undefined;
  return lineText(e?.name ?? '');
};
/** 館のカメラの映像の背景：その部屋の絵の一部（画面いっぱいに切り出す） */
const CAM_ROOM_BG: Record<string, { img: string; pos: string }> = {
  dining: { img: 'maps/3f/living', pos: '30% 40%' },
  living_hallway: { img: 'maps/3f/living_hallway', pos: '50% 30%' },
};

/** 映像の時刻。消灯（24:00）の後に起きた事なので 0 時台。歩き回っていた人は、もっと遅い 1 時台（前は「消灯後」と言いながら 23 時台が出ていた） */
function camTime(s: GameState, hl: Highlight): string {
  if (hl.at !== undefined) return fmtClock(hl.at % 1440);
  const n = hashString(`${s.seed}:${s.day}:t`);
  const roam = hl.kind === 'camRoam' || hl.kind === 'camRoamTwo' || hl.kind === 'camRoamPair';
  return roam ? `01:${String(5 + (n % 50)).padStart(2, '0')}` : `00:${String(10 + (n % 49)).padStart(2, '0')}`;
}

/** 名場面の映像の中身 */
function clipOf(s: GameState, hl: Highlight): { view: ClipView; v: V } {
  const H = hlTexts(s, hl);
  const g = tvOf(s).goukon;
  const goal = (k?: string): string => (!k ? '' : k === 'fridge' ? ui('tv.toFridge') : placeTitle(s, k));
  let v: V = { a: hl.a, b: hl.b, game: gameName(hl.game), cam: hl.cam, day: hl.day, to: goal(hl.to), to2: goal(hl.to2) };
  let bg = 'confession_room';
  let bgSrc: string | undefined;
  let bgPos: string | undefined;
  let cast: { id: string; expr?: string }[] = [];
  let rec = false;
  let dim = false;
  let cam: ClipView['cam'];
  switch (hl.kind) {
    case 'confTrust': cast = [{ id: 'hero', expr: 'smile' }]; rec = true; break;
    case 'confWary': cast = [{ id: 'hero', expr: 'wary' }]; rec = true; break;
    case 'confLove': case 'confLoveRival': cast = [{ id: 'hero', expr: 'blush' }]; rec = true; break;
    case 'confStrong': cast = [{ id: 'hero', expr: 'smirk' }]; rec = true; break;
    case 'confHumble': cast = [{ id: 'hero', expr: 'tired' }]; rec = true; break;
    case 'confSilent': cast = [{ id: 'hero', expr: 'normal' }]; rec = true; break;
    case 'confMiss': cast = [{ id: 'hero', expr: 'think' }]; rec = true; break;
    case 'confDay': cast = [{ id: 'hero', expr: 'think' }]; rec = true; break;
    case 'confEve': cast = [{ id: 'hero', expr: 'resolve' }]; rec = true; break;
    case 'npcConfFinal': cast = [{ id: hl.a!, expr: 'resolve' }]; rec = true; break;
    case 'npcConfTrust': cast = [{ id: hl.a!, expr: 'smile' }]; rec = true; break;
    case 'npcConfWary': cast = [{ id: hl.a!, expr: 'wary' }]; rec = true; break;
    case 'npcConfLove': cast = [{ id: hl.a!, expr: 'blush' }]; rec = true; break;
    // 呼ばれたのに断った夜：誰も座っていない椅子だけが映る
    case 'confSkip': cast = []; rec = true; break;
    case 'goukon': {
      bg = 'goukon_night';
      const ps = hl.pairs ?? [];
      cast = ps.slice(0, 2).flat().map((id) => ({ id, expr: 'smile' }));
      v = { text: ps.map(([a, b]) => `${nameOf(s, a)}と${nameOf(s, b)}`).join('、') };
      break;
    }
    case 'goukonNone': bg = 'goukon_night'; cast = (g?.seats ?? []).filter((x) => x === 'npc_19_celine' || x === 'npc_18_lance').map((id) => ({ id, expr: 'sad' })); break;
    case 'goukonHands': bg = 'goukon_night'; cast = [{ id: hl.a!, expr: 'blush' }, { id: hl.b!, expr: 'blush' }]; break;
    case 'dating': bg = 'living_night'; cast = [{ id: hl.a!, expr: 'smile' }, { id: hl.b!, expr: 'smile' }]; break;
    case 'elim': bg = 'prison_night'; cast = [{ id: hl.a!, expr: 'sad' }]; dim = true; break;
    // 競技：メインマッチはゲームホール、奈落マッチは奈落マッチ会場の絵
    case 'mainTop': bgSrc = assetUrl('maps/1f/main_arena') ?? undefined; bgPos = '50% 30%'; cast = [{ id: hl.a!, expr: 'smile' }]; break;
    case 'mainFlop': bgSrc = assetUrl('maps/1f/main_arena') ?? undefined; bgPos = '50% 30%'; cast = [{ id: hl.a!, expr: 'sad' }]; break;
    case 'prisonTop': bgSrc = assetUrl('maps/b1/prison_arena_v1') ?? undefined; bgPos = '50% 40%'; cast = [{ id: hl.a!, expr: 'smile' }]; dim = true; break;
    case 'betray': bgSrc = assetUrl('maps/1f/main_arena') ?? undefined; bgPos = '50% 30%'; cast = [{ id: hl.a!, expr: 'smirk' }, { id: hl.b!, expr: 'sad' }]; break;
    // 館の固定カメラの映像（暗視の画面・カメラの番号・頭の上の吹き出し）
    case 'camCaught': cast = [{ id: 'hero', expr: 'surprise' }]; break;
    case 'camCaughtDuo': cast = [{ id: 'hero', expr: 'surprise' }, { id: hl.b!, expr: 'surprise' }]; break;
    case 'camShadow': cast = []; break;
    // 訪ねた人と、扉を開けた人の 2 人を映す（前は訪ねた方だけで、主人公しか映っていなかった。2026-12-30 本人）
    case 'camVisit': cast = [{ id: 'hero', expr: 'normal' }, { id: hl.a!, expr: 'surprise' }]; break;
    case 'camVisitNpc': cast = [{ id: hl.a!, expr: 'normal' }, { id: 'hero', expr: 'surprise' }]; break;
    case 'camNightNpc': cast = [{ id: hl.a!, expr: 'normal' }, { id: hl.b!, expr: 'surprise' }]; break;
    // 消灯後に廊下を歩いていた人（core/nightRoam.ts）
    case 'camRoam': cast = [{ id: hl.a!, expr: 'wary' }]; break;
    case 'camRoamTwo': cast = [{ id: hl.a!, expr: 'normal' }, { id: hl.b!, expr: 'wary' }]; break;
    case 'camRoamPair': cast = [{ id: hl.a!, expr: 'wary' }, { id: hl.b!, expr: 'normal' }]; break;
    // 奈落棟の脱獄：盗まれた人（生活棟の夜の絵）
    case 'escTheft': bg = 'living_night'; cast = [{ id: hl.a!, expr: 'surprise' }]; break;
    default: bg = 'studio_wide'; break;
  }
  // 奈落棟で撮った告白は、奈落棟の告白部屋（古い物置）の絵
  if (isConfClip(hl) && hl.wing === 'prison' && bgUrl('abyss_confession_room')) bg = 'abyss_confession_room';
  if (CAM_KINDS.has(hl.kind)) {
    const room = CAM_ROOM_BG[hl.place ?? 'dining'] ?? CAM_ROOM_BG.dining;
    bgSrc = assetUrl(room.img) ?? undefined;
    bgPos = room.pos;
    cam = { id: hl.cam ?? '01', time: camTime(s, hl), shadow: hl.kind === 'camShadow' };
    v.cam = cam.id;
  }
  // 視聴者の声：4 件（日と場面で並びが変わる）。1 件は盛り上がり。カメラの映像は出演者の頭の上の吹き出しに出す
  const cms = [...H.comments].sort((x, y) => (hashString(`${s.seed}:${s.day}:${x}`) % 97) - (hashString(`${s.seed}:${s.day}:${y}`) % 97)).slice(0, 4);
  const hot = hashString(`${s.seed}:${s.day}:${hl.kind}`) % cms.length;
  return {
    view: { bg, bgSrc, bgPos, cast, telop: fillT(s, H.telop, v), rec, dim, cam, comments: cms.map((c, i) => ({ text: fillT(s, c, v), hot: i === hot })), flow: flowFor(s, hl, [], CAM_KINDS.has(hl.kind)).map((c) => fillT(s, c, v)) },
    v,
  };
}

/** 告白部屋のコーナーの頭：昨夜カメラの前に座った人の名前（来なかった主人公だけの時は名前なし） */
function confIntroLines(s: GameState, hls: Highlight[]): Line[] {
  const ids = [...new Set(hls.filter((x) => isConfClip(x) && x.kind !== 'confSkip').map((x): CharId => (x.kind.startsWith('npcConf') ? x.a! : 'hero')))];
  return ids.length ? lines(s, D.show.confIntro, { text: ids.map((id) => (getLang() === 'ja' ? `${nameOf(s, id)}さん` : nameOf(s, id))).join(getLang() === 'ja' ? '、' : ', ') }) : lines(s, D.show.confIntroNone);
}

async function playShow(): Promise<void> {
  const s = G.state!;
  busy = true;
  G.heroBusy = true;
  // スタジオが開くまで（集まる・絵を読む・始まる前のひと言）は画面が無い。絵の読み込みが遅いと 3 秒を超え、FieldScene の見張りが
  // heroBusy を解いて、2 人の出来事の選択の窓が番組に重なった（2026-12-24 動画の録画中に見つかった）
  G.heroHoldUntil = performance.now() + 30_000;
  const tv = tvOf(s);
  const room = screenRoom(s);
  let rows: ReturnType<typeof rankingFor> = [];
  let ok = false;
  try {
    const warped = s.actors.hero.pos.room !== room;
    if (warped) await G.warpHero(room);
    G.heroBusy = true;
    // もう部屋にいた時は、集まってくる人が目の前に湧かないよう短い暗転の間にそろえる（2026-12-18）
    const dim = !warped && aliveIds(s).some((id) => id !== 'hero' && !SKIPS_SHOW.has(id) && sameWing(s, id) && !(s.actors[id as NpcId].pos.room === room && s.actors[id as NpcId].seat));
    if (dim) await fade(true, 220);
    if (room === 'dining') { placeIn(s, 'hero', 'dining', MONITOR_SPOT); s.actors.hero.pos.dir = 'up'; s.actors.hero.path = []; }
    if (room === 'prison_cells') { placeIn(s, 'hero', 'prison_cells', PRISON_HERO_SPOT); s.actors.hero.pos.dir = 'up'; s.actors.hero.path = []; }
    watchers = gather(s, room);
    // ロザリー（とユリウス）は、その時間は自分の個室にこもる（12-10 本人）
    for (const id of SKIPS_SHOW) {
      const a = s.actors[id as NpcId];
      if (!a?.alive || a.house !== s.actors.hero.house) continue;
      if (a.pos.room === room) placeIn(s, id as NpcId, homeOf(s, id as NpcId));
      a.busyUntil = s.simTime + 60_000;
    }
    if (dim) await fade(false, 260);
    // 館のスクリーンに一瞬スタジオが映ってから、画面いっぱいへ（12-10 本人OK）。
    // 奈落棟の共同牢にはスクリーンが無いので、番組の時間だけ天井の投影機で奥の壁に映す（12-10 本人）
    const fromScreen = room === 'dining' || room === 'prison_cells';
    if (fromScreen) {
      const u = bgUrl('studio_wide');
      // スタジオの絵を読み終えてから映す（スクリーンに枠だけ出て、絵が後から出ないように）
      if (u) await loadImages([u]);
      setScreenOverride(room, () => ({ key: 'tvstudio', build: () => h('div', { class: `ws-observer${room === 'prison_cells' ? ' ws-projected' : ''}`, style: u ? `background:#120e1c url("${u}") center / cover no-repeat` : '' }) }));
      if (room === 'prison_cells') G.camFocus = { ...PRISON_PROJ_FOCUS };
    }
    toast(room === 'prison_cells' ? D.studioIntroPrison : D.studioIntro, 'info', 2000);
    // 始まりのファンファーレ「バババンバン！」→ 番組の曲（12-11 本人）
    Sound.bgm(null, 400);
    Sound.se('jingle');
    // 始まる前のひと言（人ごと。全員ではなく半分ほど）
    bubbles(s, (id) => (hashString(`${s.seed}:${s.day}:w:${id}`) % 2 ? { fam: 'tv.wait' } : null), 'wait', 420, 2000);
    await sleep(room === 'prison_cells' ? 2300 : 2100);
    Sound.bgm('tv_show', 600);
    const st = await openStudio({ onair: D.onair, skip: D.skip, fromScreen });
    if (fromScreen) setScreenOverride(room, null);
    G.camFocus = null;
    const first = tv.shown.length === 0;
    // 残り 4 人以下の朝は、残りの人数に合わせた言い方（2 人＝決勝の朝）
    const few = D.show.few[String(aliveIds(s).length) as '4'] as (typeof D.show.few)['4'] | undefined;
    await st.wide(few ? lines(s, few.open, { a: aliveIds(s).find((id) => id !== 'hero') }) : lines(s, first ? D.show.openFirst : pickOf(s, D.show.open, `open:${s.day}`)));
    // 昨夜の名場面
    const hls = highlightsFor(s);
    await st.talk(lines(s, D.show.highlightIntro));
    for (const hl of hls) {
      if (st.skipped) break;
      // 告白部屋のコーナー：誰が座ったかを MC が紹介してから、主人公と NPC の分を続けて流す
      if (isConfClip(hl) && hl === hls.find(isConfClip)) await st.talk(confIntroLines(s, hls));
      if (st.skipped) break;
      const { view, v } = clipOf(s, hl);
      await st.clip(view, [...lines(s, npcConfessLines(s, hl), v), ...lines(s, hlTexts(s, hl).lines, v)]);
    }
    // 視聴者の声のコーナー：前日の出来事から、長めのお便りを 2〜3 通（12-10 本人）
    if (!st.skipped) {
      const lts = lettersFor(s, hls);
      if (lts.length) {
        await st.talk(lines(s, VIEWERS.corner.intro));
        for (const lt of lts) {
          if (st.skipped) break;
          // お便りの元になった名場面（{game} の競技名もここから。無いと「の〇〇さん」と頭が欠ける。12-21 通しで見つけた）
          const hl = hls.find((x) => x.a === lt.a && x.game) ?? hls.find((x) => x.a === lt.a) ?? null;
          const v: V = { a: lt.a, b: lt.b, game: gameName(hl?.game ?? hls.find((x) => x.game)?.game) };
          const text = fillLine(fillT(s, lt.text, v));
          const read: Line = { who: 'studio_mc', name: nameOf(s, 'studio_mc'), text: VIEWERS.corner.read.replace('{pen}', lt.pen).replace('{tag}', lt.tag), expr: 'normal' };
          const re = pickOf(s, VIEWERS.react[lt.type], `lr:${s.day}:${lt.topic}`);
          await st.letter({ pen: lt.pen, tag: lt.tag, type: lt.type, text }, [read, ...lines(s, [re], v)], flowFor(s, hl).map((c) => fillT(s, c, v)));
        }
      }
    }
    // CM：画面がスクリーンに戻り、スクリーンの前の皆が名場面に反応する（頭の上の吹き出し、人ごとの言い方。12-10 本人）
    if (fromScreen && !st.skipped && watchers.length) {
      await st.talk(lines(s, VIEWERS.corner.outro));
      setScreenOverride(room, () => ({ key: 'tvcm', build: () => h('div', { class: `ws-tvcm${room === 'prison_cells' ? ' ws-projected' : ''}` }, h('b', null, 'FALSE CROWN'), h('span', null, VIEWERS.cm.next)) }));
      if (room === 'prison_cells') G.camFocus = { ...PRISON_WATCH_FOCUS };
      G.heroHoldUntil = performance.now() + 15_000;
      await sleep(320);
      const until = Math.min(8000, Math.max(4200, bubbles(s, (id) => clipReaction(s, id, hls), 'cm', 800, 2300) + 300));
      await st.cm(until);
      setScreenOverride(room, null);
      G.camFocus = null;
      if (!st.skipped) await st.talk(lines(s, VIEWERS.corner.back));
    }
    // 人気ランキング：下の順位から 2 回に分けて
    rows = rankingFor(s);
    await st.talk(lines(s, few ? few.rankIntro : first ? D.show.rankIntroFirst : D.show.rankIntro));
    const views: RankRowView[] = rows.map((r) => ({ id: r.id, name: nameOf(s, r.id), votes: r.votes, rank: r.rank, move: r.move, me: r.id === 'hero' }));
    st.rankOpen(`${D.rankTitle}　DAY ${s.day}`, views, (n) => D.votes.replace('{n}', fmtVotes(n)));
    const n = rows.length;
    const half = Math.ceil(n / 2);
    const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
    const low = range(half + 1, n);
    st.rankShow(low);
    await st.rankReveal([...low].reverse());
    await st.rankSay(lines(s, few ? few.lowest : [pickOf(s, D.show.lowest, `low:${s.day}`)], { a: rows[n - 1].id }));
    if (!few) await st.rankSay(lines(s, D.show.half));
    st.rankShow(range(1, half));
    if (half > 1) await st.rankReveal(range(2, half).reverse());
    const top = rows[0];
    const fl = top.prev === 1 ? D.show.firstSame : D.show.firstNew;
    const fv: V = { a: top.id, votes: D.votes.replace('{n}', fmtVotes(top.votes)) };
    await st.rankSay(lines(s, fl.slice(0, 1), fv));
    await st.rankReveal([1], 0, true);
    // 一位の発表で、お祝いのコメントがまとめて流れる
    st.flow([...VIEWERS.flow.rankFirst, ...(heroBand(rows) === 'top' ? VIEWERS.flow.rankHero : [])].map((c) => fillT(s, c, { a: top.id })), true);
    await st.rankSay(lines(s, fl.slice(1), fv));
    await st.rankSay(lines(s, [few ? few.heroBand[heroBand(rows)] : pickOf(s, D.show.heroBand[heroBand(rows)], `band:${s.day}`)]));
    const absent = [...SKIPS_SHOW].find((id) => s.actors[id as NpcId]?.alive);
    if (absent) await st.rankSay(lines(s, absent === 'npc_19_celine' ? D.show.absentCeline : D.show.absent, { a: absent as NpcId }));
    // 今のクラウンメダルの順位（2026-12-16 本人）。飛ばした時も枚数は残す（翌朝の上がり下がり）
    const medals = medalRowsFor(s);
    if (!st.skipped && n > 2) await medalCorner(s, st, medals);
    await st.wide(lines(s, few ? few.close : pickOf(s, D.show.close, `close:${s.day}`)), true);
    await st.close();
    ok = true;
  } finally {
    G.heroHoldUntil = 0;
    if (!ok) release(s);
    G.camFocus = null;
    setScreenOverride('dining', null);
    applyAired(s);
    if (!tv.shown.includes(s.day)) tv.shown.push(s.day);
    G.save();
    busy = false;
    G.heroBusy = false;
    setFieldBgm();
  }
  // 放送の後：スクリーンの前の皆が、自分の順位（や主人公の順位）に頭の上で反応する
  if (rows.length && watchers.length) {
    if (s.actors.hero.pos.room === 'prison_cells') G.camFocus = { ...PRISON_WATCH_FOCUS };
    busy = true;
    G.heroBusy = true;
    const ms = Math.min(7000, bubbles(s, (id) => rankReaction(s, id, rows), 'rank', 750, 2300) + 200);
    // 画面を開かずに待つ間も、見張りに heroBusy を解かせない（解くと 2 人の出来事が割り込み、このあとの一言と重なる）
    G.heroHoldUntil = performance.now() + ms + 1000;
    try { await sleep(ms); } finally { busy = false; G.heroBusy = false; }
  }
  try {
    if (rows.length) await reactions(s, rows);
  } finally { release(s); G.heroHoldUntil = 0; }
  await falloutTalks(s);
  const resume = resumeAfterShow;
  resumeAfterShow = null;
  if (resume && G.state === s && !G.heroBusy) resume();
}

/**
 * 告白部屋の放送のあと（12-10 本人「そのあとの嫉妬のネタや、あれは嘘とかあれは誰か選ばないといけなかったからとかの軽い会話」）。
 * 恋人・付き合っている相手、警戒と言われた人、気になると言われた人が話しかけてくる。主人公は「本当／あれは嘘／選ばされた」で答える
 */
async function falloutTalks(s: GameState): Promise<void> {
  const fs = falloutsFor(s);
  if (!fs.length) return;
  busy = true;
  G.heroBusy = true;
  try {
    for (const f of fs) await falloutTalk(s, f, true);
    G.save();
  } finally { busy = false; G.heroBusy = false; }
}

/** 放送のあとの 1 人分のやり取り（approach：向こうから歩いてくる一文を先に出す） */
async function falloutTalk(s: GameState, f: Fallout, approach: boolean): Promise<void> {
  const FO = D.confession.fallout;
  const L = FO[f.kind][f.who];
  const fillB2 = (t: string) => (f.b ? t.replace(/\{b\}(くん|ちゃん|さん)?/g, (_m, hon) => `{short:${f.b}}${hon ?? ''}`) : t);
  // 「歩いてきた」と言うだけで、その場（離れた所・背中を向けたまま）で話し出していた（12-21 通し）。本当に主人公の隣まで歩いてきて、向かい合ってから話す
  if (approach) await walkUpToHero(s, f.who);
  await G.ui.playStory(toStory([...(approach ? [{ s: 'narrator', t: fillTv(s, FO.approach, { a: f.who }) }] : []), { s: f.who, t: fillB2(L.ask[0]), e: L.ask[1] }]));
  const H = FO.hero[f.kind];
  const a = await choose<FalloutAns>(lineText(FO.title), fixCalls(f.who, fillLine(fillB2(L.ask[0]))), (['true', 'lie', 'forced'] as const).map((k) => ({
    label: lineText(FO.kinds[k]), value: k, kind: 'secondary' as const, hint: fillLine(H[k]),
  })), { cancel: undefined });
  applyFallout(s, f, a);
  await G.ui.playStory(toStory([{ s: 'hero', t: H[a] }, { s: f.who, t: fillB2(L[a][0]), e: L[a][1] }]));
}

/** 同じ部屋の NPC を、主人公の左右の隣（空いていなければ近くの空いたマス）まで歩かせ、向かい合わせる（最長 4 秒で打ち切る） */
export async function walkUpToHero(s: GameState, id: CharId): Promise<void> {
  const a = s.actors[id], hero = s.actors.hero;
  if (!a?.alive || a.pos.room !== hero.pos.room) return;
  const near = () => Math.abs(a.pos.x - hero.pos.x) + Math.abs(a.pos.y - hero.pos.y) <= 1 && !a.step;
  if (!near()) {
    if (a.seat) standUp(s, id);
    const grid = collisionOf(s, hero.pos.room), occ = occupiedSet(s, hero.pos.room, id);
    const spots = [[-1, 0], [1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: hero.pos.x + dx, y: hero.pos.y + dy }))
      .filter((t) => grid[t.y]?.[t.x] === false && !occ.has(`${t.x},${t.y}`))
      .sort((p, q) => Math.abs(p.x - a.pos.x) + Math.abs(p.y - a.pos.y) - (Math.abs(q.x - a.pos.x) + Math.abs(q.y - a.pos.y)));
    a.route = [];
    a.goal = undefined;
    if (spots.some((t) => setPathTo(s, a, t.x, t.y))) {
      const prev = G.cutscene;
      G.cutscene = (dt: number) => { moveActor(s, a, dt, speedOf(id)); };
      for (let i = 0; i < 40 && (a.path.length || a.step); i++) await new Promise<void>((r) => setTimeout(r, 100));
      G.cutscene = prev;
      a.path = [];
    }
  }
  const dir = (fx: number, fy: number, tx: number, ty: number) => (Math.abs(tx - fx) >= Math.abs(ty - fy) ? (tx < fx ? 'left' : 'right') : ty < fy ? 'up' : 'down');
  a.pos.dir = dir(a.pos.x, a.pos.y, hero.pos.x, hero.pos.y);
  if (!hero.seat) hero.pos.dir = dir(hero.pos.x, hero.pos.y, a.pos.x, a.pos.y);
}

/** 放送で「信用している」と言った相手に話しかけた時、まず放送のことを切り出してくる（core/tvshow.ts の trustTalkDue。12-11 本人） */
export function showTalkDue(npc: NpcId): boolean {
  const s = G.state;
  return !!s && !busy && trustTalkDue(s, npc);
}
export async function showTalk(npc: NpcId): Promise<void> {
  const s = G.state!;
  if (busy) return;
  busy = true;
  G.heroBusy = true;
  try {
    await falloutTalk(s, { kind: 'trust', who: npc }, false);
    G.save();
  } finally { busy = false; G.heroBusy = false; }
}

/** 放送のあと、同じ部屋にいる人の一言（上位と下位から 1 人ずつ）と主人公の胸の内 */
async function reactions(s: GameState, rows: ReturnType<typeof rankingFor>): Promise<void> {
  const room = s.actors.hero.pos.room;
  // 歩いている途中・個室にこもっている人は言わない（2026-12-18）
  const here = (id: CharId) => { const a = s.actors[id]; return id !== 'hero' && !SKIPS_SHOW.has(id) && !!a?.alive && a.pos.room === room && !a.step && !inCubicle(s, id); };
  const n = rows.length;
  const k = rankEdge(n);
  const topId = rows.slice(0, k).map((r) => r.id).find(here);
  const lowId = rows.slice(Math.max(k, n - k)).map((r) => r.id).find(here);
  const TOP: Record<Attitude, string> = { enjoy: 'laugh', fame: 'smile', used: 'smirk', nervous: 'surprise', cold: 'normal', fan: 'laugh' };
  const LOW: Record<Attitude, string> = { enjoy: 'smile', fame: 'sad', used: 'smirk', nervous: 'sad', cold: 'normal', fan: 'sad' };
  const out: { s: string; t: string; e?: string }[] = [];
  // 型の文は一人称が決まっている（fan の「俺」など）。口調に合わない人は、その人の文を使う（2026-12-21 ワットが「俺が上位！？」と言っていた）
  // 決勝の朝（2 人）は「上の方」「下の方」が合わない。相手とは番組のあとに話す（app/lateNights.ts の dawn）
  if (topId && n > 2) { const a = attitudeOf(topId); out.push({ s: topId, t: pickOf(s, D.react.byNpc?.[topId as NpcId]?.top ?? D.react.top[a], `rt:${s.day}:${topId}`), e: TOP[a] }); }
  if (lowId && n > 2) { const a = attitudeOf(lowId); out.push({ s: lowId, t: pickOf(s, D.react.byNpc?.[lowId as NpcId]?.low ?? D.react.low[a], `rl:${s.day}:${lowId}`), e: LOW[a] }); }
  out.push({ s: 'narrator', t: n === 2 ? D.react.heroFinal[heroBand(rows) === 'top' ? 'top' : 'low'] : D.react.hero[heroBand(rows)][s.day % 3] });
  busy = true;
  G.heroBusy = true;
  try { await G.ui.playStory(toStory(out), { plainHk: true }); } finally { busy = false; G.heroBusy = false; }
}

// ======================================================================
// 告白部屋
// ======================================================================

/** hold：ほかの夜の出来事が始まる直前か最中・主人公が水回りの中 */
export function confessionTick(hold: boolean): void {
  const s = G.state;
  if (!s || busy || G.heroBusy || s.phase !== 'night') return;
  const m = clockMinutes(s);
  // NPC の本音は夜ごとに撮られる（主人公が呼ばれたかに関係なく）
  if (m >= TV.confFrom) npcConfessions(s);
  const tv = tvOf(s);
  if (tv.confCalled.includes(s.day) || tv.confSkipped.includes(s.day)) return;
  const dev = !!s.flags.devConf;
  if (!dev && (m < confCallAt(s) || m >= TV.confTo)) return;
  if (hold) return;
  // だれかが自分の部屋で主人公を待っている間は呼ばない（誘いを受けた直後に告白部屋へ呼ばれ、戻った時には相手がいなかった。2026-12-24）
  if (!dev && Object.values(s.actors).some((a) => a.alive && awaitsHero(a))) return;
  if (!ready(s, `conf:${s.day}`)) return;
  delete s.flags.devConf;
  void playConfession();
}

const HERO_EXPR: Record<string, string> = { trust: 'smile', wary: 'wary', love: 'blush', rival: 'resolve', miss: 'think', none: 'think', strong: 'smirk', humble: 'tired', silent: 'normal' };

async function playConfession(): Promise<void> {
  const s = G.state!;
  const C = D.confession;
  const tv = tvOf(s);
  busy = true;
  G.heroBusy = true;
  try {
    Sound.bgm('tv_confession', 1400);
    Sound.se('notice', { volume: 0.6 });
    const prison = s.actors.hero.house === 'prison';
    const go = await choose<boolean>(C.callTitle, fillLine(prison ? C.call_prison : C.call), [
      { label: C.go, value: true, kind: 'primary' },
      { label: C.skip, value: false, kind: 'secondary', hint: C.skipHint },
    ], { cancel: false });
    // 告白部屋で「告白しない」（今夜は断る）：初回ロックの参加者の解放（core/castUnlock.ts、2026-12-16）
    if (!go) { tv.confSkipped.push(s.day); (tv.confWing ??= {})[s.day] = prison ? 'prison' : 'living'; G.save(); unlockCastBy('confSkip'); return; }
    const first = tv.confCalled.length === 0;
    // アレンは本物の番組のファン。初めて呼ばれた時、同じ部屋にいれば食いつく
    const allen: NpcId = 'npc_17_allen';
    if (first && sameWing(s, allen) && onStage(s, allen)) await G.ui.playStory(story(s, C.allenFirst));
    await fade(true, 300);
    // 奈落棟は奥の古い物置を使った告白部屋（専用の絵 abyss_confession_room）
    const cf = await openConfession('hero', 'normal', prison);
    await fade(false, 300);
    const firstHere = !tv.confCalled.some((d) => (tv.confWing?.[d] ?? 'living') === (prison ? 'prison' : 'living'));
    for (const l of prison ? (firstHere ? C.prisonEnterFirst : C.prisonEnter) : first ? C.enterFirst : C.enter) await cf.say('', fillT(s, l.t));
    const answers: ConfAnswer[] = [];
    for (const k of confQuestions(s)) {
      if (k === 'win') {
        const v = await cf.pick(C.q.win, C.staff, (['strong', 'humble', 'silent'] as const).map((x) => ({ value: x, label: C.win[x] })), 1) as 'strong' | 'humble' | 'silent';
        answers.push({ kind: 'win', stance: v });
        await cf.say(s.hero.name, C.win[v], HERO_EXPR[v]);
        continue;
      }
      // 残りが少ない終盤の問い（2026-12-24）
      if (k === 'eve') {
        const foe = aliveIds(s).find((id) => id !== 'hero')!;
        const v = await cf.pick(fillT(s, C.q.eve, { a: foe }), C.staff, (['strong', 'humble', 'silent'] as const).map((x) => ({ value: x, label: `「${fillT(s, C.eve[x], { a: foe })}」` })), 1) as 'strong' | 'humble' | 'silent';
        answers.push({ kind: 'eve', who: foe, stance: v });
        await cf.say(s.hero.name, fillT(s, C.eve[v], { a: foe }), HERO_EXPR[v]);
        continue;
      }
      if (k === 'day') {
        const days = dayCandidates(s);
        const v = Number(await cf.pick(C.q.day, C.staff, days.map((d) => ({ value: String(d.day), label: fillT(s, C.dayLabel, { day: d.day, game: gameName(d.game) }) })), 3));
        answers.push({ kind: 'day', day: v });
        await cf.say(s.hero.name, fillT(s, C.say.day, { day: v, game: gameName(days.find((d) => d.day === v)?.game) }), 'think');
        continue;
      }
      // 必ず誰かの名前を言う（「言わない」はなし。12-10 本人）。「信用」で名前を挙げた人は、「警戒」の候補に出さない
      const trusted = answers.find((a) => a.kind === 'trust')?.who;
      const cands: CharId[] = k === 'miss' ? missCandidates(s) : k === 'love' ? romanceCandidates(s) : confCandidates(s).filter((x) => !(k === 'wary' && x === trusted));
      if (!cands.length) continue;
      const v = await cf.pick(C.q[k], C.staff, cands.map((id) => ({ value: id, label: nameOf(s, id), face: id })), 3);
      answers.push({ kind: k, who: v as CharId });
      await cf.say(s.hero.name, fillT(s, C.say[k as 'trust' | 'wary' | 'love' | 'rival' | 'miss'], { a: v as CharId }), HERO_EXPR[k]);
    }
    for (const l of C.out) await cf.say('', fillT(s, l.t));
    await fade(true, 260);
    await cf.close();
    await fade(false, 300);
    recordConfession(s, answers);
    (tv.confWing ??= {})[s.day] = prison ? 'prison' : 'living';
    toast(C.toast, 'info', 3000);
    G.save();
  } finally {
    busy = false;
    G.heroBusy = false;
    setFieldBgm();
  }
}

// ======================================================================
// 合コンの夜
// ======================================================================

export function goukonTick(hold: boolean): void {
  const s = G.state;
  if (!s || busy || G.heroBusy || s.phase !== 'night' || s.day < 2) return;
  const dev = !!s.flags.devGoukon;
  if (!dev && !goukonTonight(s)) return;
  if (dev && tvOf(s).goukon) { delete s.flags.devGoukon; return; }
  const m = clockMinutes(s);
  if (!dev && m < TV.goukonAt) return;
  const big = s.flags[`big:${s.day}`];
  if (big && big !== 'goukon') return;
  // 主人公が奈落棟にいる・時間を過ぎた：主人公抜きで済む
  if (s.actors.hero.house !== 'living' || (!dev && m >= TV.goukonUntil)) {
    resolveGoukon(s, goukonSeats(s).filter((x) => x !== 'hero'), undefined);
    G.save();
    return;
  }
  if (hold) return;
  if (!ready(s, `gk:${s.day}`)) return;
  delete s.flags.devGoukon;
  void playGoukon();
}

async function playGoukon(): Promise<void> {
  const s = G.state!;
  const K = D.goukon;
  busy = true;
  G.heroBusy = true;
  try {
    s.flags[`big:${s.day}`] = 'goukon';
    Sound.se('notice', { volume: 0.6 });
    await G.ui.playStory(story(s, K.announce));
    const go = await choose<boolean>(K.fieldTitle, fillLine(K.announce[K.announce.length - 1].t), [
      { label: K.go, value: true, kind: 'primary' },
      { label: K.skip, value: false, kind: 'secondary', hint: K.skipHint },
    ], { cancel: false });
    if (!go) { resolveGoukon(s, goukonSeats(s).filter((x) => x !== 'hero'), undefined); toast(K.toastDone, 'info', 3000); G.save(); return; }
    const warpedK = s.actors.hero.pos.room !== 'dining';
    if (warpedK) await G.warpHero('dining');
    G.heroBusy = true;
    const seats = goukonSeats(s);
    if (!seats.includes('hero')) seats[seats.length - 1] = 'hero';
    // もう食堂にいた時は、席に着く人が目の前に湧かないよう短い暗転の間に（2026-12-18）
    const dimK = !warpedK && seats.some((id) => id !== 'hero' && s.actors[id as NpcId]?.pos.room !== 'dining');
    if (dimK) await fade(true, 220);
    for (const id of seats) if (id !== 'hero') placeIn(s, id as NpcId, 'dining');
    if (dimK) await fade(false, 260);
    const bg = 'goukon_night';
    Sound.bgm('tv_goukon', 1400);
    const open: TvLine[] = [];
    if (seats.includes('npc_18_lance')) open.push(...K.openLance);
    if (seats.includes('npc_19_celine')) open.push(...K.openCeline);
    const married = s.actors.hero.house === 'living' ? aliveIds(s).find((id) => MARRIED.has(id) && s.actors[id].house === 'living') : undefined;
    await G.ui.playStory(story(s, open), { bg, plainHk: true });
    if (married) await G.ui.playStory(story(s, K.openMarried, { m: married }), { bg, plainHk: true });
    // 一杯目
    const drink = await pickDrink(fillLine(K.drinkQ), DRINKS.map((d) => ({ value: d, label: K.drinks[d], icon: `item_${d}` }))) as Drink;
    const same = seats.find((x) => x !== 'hero' && drinkOf(x) === drink);
    if (same) { adjustRel(s, same, 'hero', { like: 2 }); await G.ui.playStory(story(s, K.drinkSame, { a: same }), { bg, plainHk: true }); }
    toastSpark();
    const banter = K.banter.filter((l) => l.s === 'narrator' || seats.includes(l.s as CharId)).slice(0, 4);
    await G.ui.playStory(story(s, [...K.toast, ...banter.slice(0, 3)]), { bg, plainHk: true });
    // 2 周目のユリウスは、そもそも合コンに出ない（12-10 本人）
    const decl = livingMembers(s).find((x) => GOUKON_DECLINE.has(x));
    if (decl) await G.ui.playStory(story(s, [GK_DATA.flow.juliusOut as TvLine]), { bg, plainHk: true });
    // お題カード 3 枚と王様ゲーム（12-10 本人）
    const moments: GoukonMoment[] = [];
    await playCards(s, seats, bg, moments);
    await playKing(s, seats, bg, moments);
    // 席替え
    const near = await pickSeat(fillLine(K.seatQ), seats.map((id) => ({ id, name: nameOf(s, id), me: id === 'hero' })), K.seatHint) as CharId;
    goukonSeatTalk(s, near);
    const g = near === 'hero' ? 'm' : NPC_BY_ID[near as NpcId].gender;
    await G.ui.playStory(story(s, K.seatTalk[near] ?? K.seatTalk[`_default_${g}`], { a: near }), { bg, plainHk: true });
    // 二人きりで話したい人
    const targets = goukonTargets(s, seats, 'hero');
    const pick = await pickPartner(fillLine(K.pickQ), targets.map((id) => ({ value: id, label: nameOf(s, id), face: id, disabled: MARRIED.has(id) })), { value: 'none', label: K.pickNone });
    const heroPick = pick === 'none' ? null : (pick as CharId);
    const res = resolveGoukon(s, seats, heroPick, near, moments);
    const paired = (id: CharId) => res.pairs.some(([a, b]) => a === id || b === id);
    await revealPicks(fillLine(K.reveal), seats.map((id) => {
      const to = res.picks[id] ?? null;
      return { from: id, fromName: nameOf(s, id), to, toName: to ? nameOf(s, to) : K.pickNone, match: !!to && paired(id) && res.picks[to] === id, me: id === 'hero' };
    }), res.pairs.map(([a, b]) => fillT(s, K.match, { a, b })), K.matchNone);
    // 主人公の結果
    const out: TvLine[] = [];
    const mine = res.pairs.find(([a, b]) => a === 'hero' || b === 'hero');
    let v: V = {};
    if (mine) {
      const o = mine[0] === 'hero' ? mine[1] : mine[0];
      v = { a: o };
      out.push(...(K.matchHeroLines[o] ?? K.matchHero));
    } else if (heroPick) {
      v = { a: heroPick };
      out.push(...K.heroMissed);
    }
    const chosenBy = seats.find((id) => id !== heroPick && res.picks[id] === 'hero');
    if (chosenBy && !mine) out.push({ s: 'narrator', t: fillTv(s, K.heroChosenBy, { a: chosenBy }) });
    if (out.length) await G.ui.playStory(story(s, out, v), { bg, plainHk: true });
    // 付き合っている相手が別の人を選んだ（NPC どうし）
    for (const id of seats) {
      if (id === 'hero') continue;
      const to = res.picks[id];
      const partner = (s.dating?.pairs ?? []).find((p) => !p.ended && (p.a === id || p.b === id));
      const p = partner ? (partner.a === id ? partner.b : partner.a) : undefined;
      if (to && p && p !== 'hero' && p !== to && seats.includes(p)) { await G.ui.playStory(story(s, K.jealous, { a: p, b: to }), { bg, plainHk: true }); break; }
    }
    await G.ui.playStory(story(s, K.close), { bg, plainHk: true });
    s.flags[`ate:${s.day}:dinner:hero`] = true;
    toast(K.toastDone, 'info', 3000);
    G.save();
  } finally {
    busy = false;
    G.heroBusy = false;
    setFieldBgm();
  }
}

// ======================================================================
// 合コン：お題カードと王様ゲーム（決まりは core/goukonTalk.ts、台詞は data/goukon_talk.json。2026-12-10 本人）
// ======================================================================

const F = GK_DATA.flow;
const fl = (k: string): string => lineText(F[k] as string);
type SL = { s: string; t: string; e?: string };
/** 話す人の口調で {b} を埋めた 1 行 */
const sayL = (s: GameState, who: CharId, [t, e]: L2, b?: CharId): SL => ({ s: who, t: fillB(s, who, t, b), e });
const narr = (t: string): SL => ({ s: 'narrator', t });
/** 名前（地の文。{short:} のまま渡して表示で埋める） */
const nm = (s: GameState, id?: CharId): string => (!id ? '' : id === 'hero' ? s.hero.name : `{short:${id}}`);
const fillAB = (s: GameState, t: string, v: { a?: CharId; b?: CharId; c?: CharId; x?: number; y?: number; n?: number | string; i?: number }): string =>
  lineText(t).replace(/\{a\}/g, nm(s, v.a)).replace(/\{b\}/g, nm(s, v.b)).replace(/\{c\}/g, nm(s, v.c))
    .replace(/\{x\}/g, String(v.x ?? '')).replace(/\{y\}/g, String(v.y ?? '')).replace(/\{n\}/g, String(v.n ?? '')).replace(/\{i\}/g, String(v.i ?? ''));
const playL = (_s: GameState, ls: SL[], bg: string) => (ls.length ? G.ui.playStory(toStory(ls), { bg, plainHk: true }) : Promise.resolve());
const keyOf = (seats: CharId[]): string => (seats.includes('npc_18_lance') ? 'npc_18_lance' : seats.includes('npc_19_celine') ? 'npc_19_celine' : '_');

/**
 * 妬いた人の地の文。a と b が何かをして、c が妬いた。
 * 主人公が妬いた（c が主人公）＝胸がちくり、主人公が当事者で NPC が妬いた＝視界のすみ、NPC どうし＝笑顔が固まる
 */
function jealousLines(s: GameState, js: CharId[], a: CharId, b: CharId): SL[] {
  return js.map((c) => narr(fillAB(s, c === 'hero' ? fl('heroJealous') : a === 'hero' || b === 'hero' ? fl('jealousHero') : fl('jealous'), { a, b, c })));
}

async function playCards(s: GameState, seats: CharId[], bg: string, moments: GoukonMoment[]): Promise<void> {
  const intro = (F.cardsIntro as Record<string, SL[]>)[keyOf(seats)];
  await playL(s, intro, bg);
  const cards = drawCards(s);
  const used: Partial<Record<CharId, number>> = {};
  for (let i = 0; i < cards.length; i++) {
    const id = cards[i];
    const c = cardOf(id);
    const view: TopicCardView = { ofText: fillAB(s, fl('cardOf'), { i: i + 1 }), title: lineText(c.title), q: lineText(c.q), hint: c.kind === 'hint', hintLabel: fl('hintMark') };
    await showTopicCard(view);
    // NPC 2 人の答え（ぶっちゃけ話の名指し・気になる人を見る）
    for (const by of answerers(s, seats, id, used)) {
      const a = npcAnswer(s, seats, id, by);
      const out: SL[] = [{ s: by, t: a.text, e: a.expr }];
      if (id === 'frank' && a.target) {
        applyNamed(s, by, a.target);
        moments.push({ kind: 'frank', a: by, b: a.target });
        if (a.point === 'quiet' || a.point === 'smiley') out.push(narr(fillAB(s, fl('pointAt'), { b: a.target })));
        if (a.target === 'hero') out.push(narr(fl('heroNamed')));
        else if (GK_DATA.react[a.target]) out.push(sayL(s, a.target, GK_DATA.react[a.target].named, by));
      }
      const gl = glanceOf(s, seats, id, by);
      if (gl) {
        out.push(narr(fillAB(s, fl('glance'), { a: gl.a, b: gl.b })));
        if (gl.jealous) out.push(...jealousLines(s, [gl.jealous], gl.a, gl.b));
      }
      await playL(s, out, bg);
    }
    await heroAnswer(s, seats, id, view, bg, moments);
  }
}

async function heroAnswer(s: GameState, seats: CharId[], id: CardId, view: TopicCardView, bg: string, moments: GoukonMoment[]): Promise<void> {
  const H = GK_DATA.hero[id];
  const kinds = F.heroKinds;
  const ans = await pickHeroAnswer(view, fl('heroAsk'), (['honest', 'dodge', 'joke'] as const).map((k) => ({
    value: k, tag: lineText(kinds[k]), text: k === 'honest' && H.pick ? lineText(H.honest).replace(/\{b\}/g, getLang() === 'ja' ? '……' : '...').replace(/……{2,}/g, '……') : lineText(H[k]),
  }))) as HeroAns;
  const out: SL[] = [];
  let reactor: CharId | undefined;
  if (ans === 'honest' && H.pick === 'all') {
    // 本音のぶっちゃけ：席の誰かの名前を言う
    const cands = seats.filter((x) => x !== 'hero');
    const b = await pickPartner(fillLine(fl('pickFrank')), cands.map((x) => ({ value: x, label: nameOf(s, x), face: x }))) as CharId;
    out.push({ s: 'hero', t: fillAB(s, H.honest, { b }) });
    applyHeroAnswer(s, seats, id, ans);
    applyNamed(s, 'hero', b);
    moments.push({ kind: 'frank', a: 'hero', b });
    if (GK_DATA.react[b]) out.push(sayL(s, b, GK_DATA.react[b].named, 'hero'));
  } else if (ans === 'honest' && H.pick === 'romance' && gestureTargets(s, seats).length) {
    // 本音のドキッとした仕草：席の誰かの仕草を挙げる（相手の好意が上がり、その恋人は妬く）
    const ts = gestureTargets(s, seats);
    const b = await pickPartner(fillLine(fl('pickGesture')), ts.map((x) => ({ value: x, label: nameOf(s, x), face: x }))) as NpcId;
    out.push({ s: 'hero', t: H.honest }, narr(fillAB(s, fl('heroGestureAfter'), { b })));
    applyHeroAnswer(s, seats, id, ans);
    const j = applyHeroGesture(s, seats, b);
    moments.push({ kind: 'ideal', a: 'hero', b });
    if (GK_DATA.react[b]) out.push(sayL(s, b, GK_DATA.react[b].honest, 'hero'));
    if (j) out.push(...jealousLines(s, [j], 'hero', b));
  } else {
    out.push({ s: 'hero', t: ans === 'honest' ? H.honest.replace(/\{b\}/g, '') : H[ans] });
    reactor = applyHeroAnswer(s, seats, id, ans);
    if (reactor && GK_DATA.react[reactor]) {
      // 同性の主人公には、色恋の反応（ときめく顔・誘う顔）をしない（2026-12-11。同性の二人に色恋のコメントなし、の決まりと同じ）
      const R = GK_DATA.react[reactor];
      const same = NPC_BY_ID[reactor as NpcId]?.gender === s.hero.gender ? (ans === 'honest' ? R.honestSame : ans === 'dodge' ? R.dodgeSame : undefined) : undefined;
      out.push(sayL(s, reactor, same ?? R[ans], 'hero'));
    }
  }
  await playL(s, out, bg);
}

async function playKing(s: GameState, seats: CharId[], bg: string, moments: GoukonMoment[]): Promise<void> {
  if (seats.length < 3) return;
  await playL(s, (F.kingIntro as Record<string, SL[]>)[keyOf(seats)], bg);
  const cmdText = F.cmd;
  for (let n = 1; n <= GKT.kingRounds; n++) {
    const r = kingDraw(s, seats, n);
    const round = fillAB(s, fl('kingRound'), { n });
    const kingLabel = fillLine(fillAB(s, fl('kingIs'), { a: r.king }));
    const heroNum = r.nums.hero ? fillAB(s, fl('heroNum'), { n: r.nums.hero }) : undefined;
    let cmd: KingCmd;
    if (r.king === 'hero') {
      cmd = await pickKingCmd(fillLine(fl('heroKingAsk')), round, KING_CMDS.map((c) => ({ value: c, label: lineText(F.cmdShort[c]) }))) as KingCmd;
    } else {
      await showKingDraw({ round, kingId: r.king, kingLabel, heroNum, title: fl('kingTitle') });
      cmd = npcKingCmd(s, r.king as NpcId, n);
    }
    const x = r.x, y = twoPerson(cmd) ? r.y : undefined;
    const xn = r.nums[x]!, yn = y ? r.nums[y]! : undefined;
    const cmdLine = fillAB(s, cmdText[cmd], { x: xn, y: yn });
    await showKingDraw({ round, kingId: r.king, kingLabel, heroNum, cmd: cmdLine, title: fl('kingTitle') });
    const out: SL[] = [];
    if (r.king !== 'hero') out.push({ s: r.king, t: cmdLine, e: 'smile' });
    out.push(narr(fillAB(s, y ? fl('reveal') : fl('revealOne'), { x: xn, y: yn, a: x, b: y })));
    await playL(s, out, bg);
    await kingAct(s, seats, cmd, x, y, n, bg, moments);
  }
  await playL(s, F.kingEnd as SL[], bg);
}

/** 命令を実行する（主人公が当たった時は選ぶ） */
async function kingAct(s: GameState, seats: CharId[], cmd: KingCmd, x: CharId, y: CharId | undefined, n: number, bg: string, moments: GoukonMoment[]): Promise<void> {
  const out: SL[] = [];
  const opp = (a: CharId, b: CharId) => (a === 'hero' ? s.hero.gender : NPC_BY_ID[a as NpcId].gender) !== (b === 'hero' ? s.hero.gender : NPC_BY_ID[b as NpcId].gender);
  const tease = (): SL | null => {
    const k = (['npc_18_lance', 'npc_07_tachibana', 'npc_17_allen', 'npc_19_celine'] as const).find((id) => seats.includes(id) && id !== x && id !== y);
    return k ? F.refuseTease[k] : null;
  };
  if (cmd === 'ideal') {
    let b: CharId | undefined;
    if (x === 'hero') {
      const cands = seats.filter((z) => z !== 'hero');
      const v = await pickPartner(fillLine(fl('heroIdealAsk')), cands.map((z) => ({ value: z, label: nameOf(s, z), face: z })), { value: 'none', label: fl('heroIdealNone') });
      if (v === 'none') out.push({ s: 'hero', t: fl('heroIdealNoneLine') });
      else { b = v as CharId; out.push({ s: 'hero', t: fillAB(s, fl('heroIdeal'), { b }) }); }
    } else {
      b = npcIdeal(s, seats, x as NpcId);
      const L = GK_DATA.king[x];
      out.push(b ? sayL(s, x, L.ideal, b) : sayL(s, x, L.idealNone));
    }
    if (b) {
      const js = applyIdeal(s, seats, x, b);
      moments.push({ kind: 'ideal', a: x, b });
      out.push(...jealousLines(s, js, x, b));
    }
    await playL(s, out, bg);
    return;
  }
  if (!y) return;
  if (cmd === 'praise') {
    if (x === 'hero') {
      const k = await pickKingCmd(fillLine(fillAB(s, fl('heroPraiseAsk'), { b: y })), fillAB(s, fl('kingRound'), { n }),
        (['warm', 'safe', 'tease'] as const).map((v) => ({ value: v, label: lineText(F.heroPraiseKinds[v]) }))) as 'warm' | 'safe' | 'tease';
      out.push({ s: 'hero', t: fillAB(s, F.heroPraise[k], { b: y }) });
      const enjoy = ['enjoy', 'fan'].includes(attitudeOf(y));
      applyPraise(s, 'hero', y, k === 'warm' ? 5 : k === 'safe' ? 1 : enjoy ? 3 : -2);
    } else {
      const L = GK_DATA.king[x];
      const g = y === 'hero' ? s.hero.gender : NPC_BY_ID[y as NpcId].gender;
      out.push(sayL(s, x, g === 'f' ? L.praiseF : L.praiseM, y));
      applyPraise(s, x, y);
    }
    await playL(s, out, bg);
    return;
  }
  // 体の触れる命令（手・見つめ合う・耳打ち）：2 人とも引き受けた時だけ成り立つ
  const ansOf = async (who: CharId, other: CharId): Promise<{ ok: 'do' | 'swap' | 'refuse'; line?: SL }> => {
    if (who === 'hero') {
      // 選ぶ間も食卓の絵を後ろに出しておく（明るい館内を見せない。2026-12-24）
      const u = bgUrl(bg);
      const off = u ? G.ui.showCg(u) : () => {};
      const v = await choose<boolean>(fl('kingTitle'), fillLine(fillAB(s, fl('heroDoAsk'), { b: other }).replace('{cmd}', lineText(F.cmdShort[cmd]))), [
        { label: fl('heroDo'), value: true, kind: 'primary', hint: fl('heroDoHint') },
        { label: fl('heroRefuse'), value: false, kind: 'secondary', hint: fl('heroRefuseHint') },
      ], { cancel: false });
      off();
      return { ok: v ? 'do' : 'refuse' };
    }
    const a = kingAnswer(s, who as NpcId, other, cmd, n);
    return { ok: a.outcome, line: sayL(s, who, a.line, other) };
  };
  // 主人公が当たっている時は、先に相手の答えを聞いてから自分が決める（断られる気まずさも含めて）
  const first = x === 'hero' ? y : x;
  const second = first === x ? y : x;
  const a1 = await ansOf(first, second);
  if (a1.line) await playL(s, [a1.line], bg);
  if (a1.ok === 'refuse') {
    applyKingRefused(s, first, second);
    moments.push({ kind: 'refuse', a: first, b: second });
    const t = tease();
    await playL(s, [second === 'hero' ? narr(fillAB(s, fl('npcRefusedHero'), { b: first })) : narr(fillAB(s, fl('refused'), { a: first })), ...(t ? [t] : [])], bg);
    return;
  }
  if (a1.ok === 'swap') { await playL(s, [narr(fl('swap'))], bg); applyPraise(s, first, second, 1); return; }
  const a2 = await ansOf(second, first);
  if (a2.line) await playL(s, [a2.line], bg);
  if (a2.ok === 'refuse') {
    applyKingRefused(s, second, first);
    moments.push({ kind: 'refuse', a: second, b: first });
    const t = tease();
    await playL(s, [second === 'hero' ? narr(fl('heroRefused')) : narr(fillAB(s, fl('refused'), { a: second })), ...(t ? [t] : [])], bg);
    return;
  }
  if (a2.ok === 'swap') { await playL(s, [narr(fl('swap'))], bg); applyPraise(s, second, first, 1); return; }
  const R = F.result[cmd as 'hands' | 'stare' | 'whisper'];
  const heroIn = x === 'hero' || y === 'hero';
  const other = x === 'hero' ? y : x;
  let line: string;
  if (heroIn && cmd === 'whisper' && y === 'hero') line = fillAB(s, R.heroGot, { a: x });
  else if (heroIn) line = fillAB(s, R.hero, { b: other });
  else line = fillAB(s, opp(x, y) ? R.opp : R.same, { a: x, b: y });
  const js = applyKingDo(s, seats, x, y);
  if (opp(x, y)) moments.push({ kind: cmd as 'hands' | 'stare' | 'whisper', a: x, b: y });
  await playL(s, [narr(line), ...jealousLines(s, js, x, y)], bg);
}
