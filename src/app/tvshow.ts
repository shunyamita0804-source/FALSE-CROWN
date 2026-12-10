/**
 * リアリティ番組の場面の流れ（決まりは core/tvshow.ts、画面は ui/tvshow.ts、台詞は data/tvshow.json。2026-12-10）。
 * - 朝の番組：DAY 2 から毎朝 8:20。主人公は館のスクリーンの前へ移され（生活棟は食堂、奈落棟は共同牢）、強制で見る（12-10 本人）。
 *   ロザリー（とユリウス）はその時間、自分の個室にこもる。寝過ごした・その朝を過ぎた時は、放送は主人公抜きで済む（効き目は同じ）。
 * - 告白部屋：夜 21:00〜23:00 のどこかで番組スタッフに呼ばれる（行く・断る）。NPC の本音も夜ごとに撮られる。
 * - 合コンの夜：生活棟にセリーヌかランスがいる夜（DAY 2 から、1 大会 1 回）、夕食の時間に。主人公が奈落棟なら主人公抜きで済む。
 */
import { G, setFieldBgm } from './game';
import { fillLine, toStory } from './life';
import { Sound } from '../audio/audio';
import { choose, fade, h, toast } from '../ui/dom';
import { bgUrl } from '../ui/art';
import { setScreenOverride } from '../ui/worldscreen';
import { loadImages } from '../ui/loading';
import {
  openConfession, openStudio, pickDrink, pickHeroAnswer, pickKingCmd, pickPartner, pickSeat, revealPicks, showKingDraw, showTopicCard, studioName, toastSpark,
  type ClipView, type Line, type RankRowView, type TopicCardView,
} from '../ui/tvshow';
import {
  GK_DATA, GKT, KING_CMDS, answerers, applyHeroAnswer, applyHeroGesture, applyIdeal, applyKingDo, applyKingRefused, applyNamed, applyPraise, cardOf, drawCards,
  fillB, gestureTargets, glanceOf, kingAnswer, kingDraw, npcAnswer, npcIdeal, npcKingCmd, twoPerson,
  type CardId, type HeroAns, type KingCmd, type L2,
} from '../core/goukonTalk';
import { CAM_KINDS, GOUKON_DECLINE, type GoukonMoment } from '../core/tvshow';
import { assetUrl } from '../assets/registry';
import { MATCHES } from '../matches/registry';
import { clockMinutes } from '../core/clock';
import { adjustRel, aliveIds, shortName } from '../core/state';
import { hashString } from '../core/rng';
import { MARRIED } from '../core/lover';
import {
  TV, TV_DATA, applyAired, attitudeOf, confCallAt, confQuestions, drinkOf, DRINKS, fillTv, fmtVotes, goukonSeatTalk, goukonSeats, goukonTargets,
  goukonTonight, heroBand, highlightsFor, livingMembers, confCandidates, falloutsFor, applyFallout, type FalloutAns, npcConfessions, rankingFor, recordConfession, resolveGoukon, romanceCandidates, SKIPS_SHOW, tvOf,
  type Attitude, type ConfKind, type Drink, type Highlight, type TvLine,
} from '../core/tvshow';
import { placeIn } from '../world/sim';
import { homeOf } from '../world/rooms';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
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
type V = { a?: CharId; b?: CharId; votes?: string; m?: CharId; text?: string; game?: string; cam?: string };
/** {a} の代わりに文（合コンの組の並び）を入れる時は v.text。{game} は競技の名前、{cam} はカメラの番号 */
const fillT = (s: GameState, t: string, v: V = {}): string =>
  fillLine(fillTv(s, v.text ? t.replace(/\{a\}/g, v.text) : t, v)).replace(/\{game\}/g, v.game ?? '').replace(/\{cam\}/g, v.cam ?? '');
const who = (l: TvLine, v: V): string => (l.s === '{a}' ? v.a ?? 'narrator' : l.s === '{b}' ? v.b ?? 'narrator' : l.s === '{m}' ? v.m ?? 'narrator' : l.s);
const lines = (s: GameState, ls: readonly TvLine[], v: V = {}): Line[] => ls.map((l) => { const w = who(l, v); return { who: w, name: nameOf(s, w), text: fillT(s, l.t, v), expr: l.e }; });
const story = (s: GameState, ls: readonly TvLine[], v: V = {}) => toStory(ls.map((l) => ({ s: who(l, v), t: fillTv(s, v.text ? l.t.replace(/\{a\}/g, v.text) : l.t, v), e: l.e })));

/** 共同牢の奥の壁の投影の真ん中（マス。番組の始まりに画面をそこへ寄せる。scenes/FieldScene.ts の PRISON_PROJ と同じ所） */
const PRISON_PROJ_FOCUS = { x: 21.2, y: 4.5 };
const screenRoom = (s: GameState): string => (s.actors.hero.house === 'prison' ? 'prison_cells' : 'dining');
const sameWing = (s: GameState, id: CharId) => s.actors[id]?.alive && s.actors[id].house === s.actors.hero.house;

// ======================================================================
// 朝の番組
// ======================================================================

/**
 * 「時間を進める」で朝の番組を飛び越さない（2026-12-10 本人「時間飛ばすのにテレビの番組が入ってない」）。
 * その朝の番組がまだなら 8:20 を返す（進める先がそれより後なら、ここで止めて番組を流す）。済んでいれば null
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
  if (!ready(s, `show:${s.day}`, () => { Sound.se('notice', { volume: 0.5 }); toast(s.actors.hero.house === 'prison' ? D.show.callPrison : D.show.call, 'info', 2600); })) return;
  delete s.flags.devShow;
  void playShow();
}

function airOffscreen(s: GameState): void {
  resumeAfterShow = null;
  const tv = tvOf(s);
  rankingFor(s);
  applyAired(s);
  tv.shown.push(s.day);
  G.save();
}

/** 競技の名前（名場面のテロップ用。無い時は空） */
const gameName = (id?: string): string => {
  const e = id ? (MATCHES as Record<string, { name?: string } | undefined>)[id] : undefined;
  return e?.name ?? '';
};
/** 館のカメラの映像の背景：その部屋の絵の一部（画面いっぱいに切り出す） */
const CAM_ROOM_BG: Record<string, { img: string; pos: string }> = {
  dining: { img: 'maps/3f/living', pos: '30% 40%' },
  living_hallway: { img: 'maps/3f/living_hallway', pos: '50% 30%' },
};

/** 名場面の映像の中身 */
function clipOf(s: GameState, hl: Highlight): { view: ClipView; v: V } {
  const H = D.highlights[hl.kind];
  const g = tvOf(s).goukon;
  let v: V = { a: hl.a, b: hl.b, game: gameName(hl.game), cam: hl.cam };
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
    case 'npcConfTrust': cast = [{ id: hl.a!, expr: 'smile' }]; rec = true; break;
    case 'npcConfWary': cast = [{ id: hl.a!, expr: 'wary' }]; rec = true; break;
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
    case 'camVisit': cast = [{ id: 'hero', expr: 'normal' }]; break;
    case 'camVisitNpc': cast = [{ id: hl.a!, expr: 'normal' }]; break;
    case 'camNightNpc': cast = [{ id: hl.a!, expr: 'normal' }]; break;
    default: bg = 'studio_wide'; break;
  }
  if (CAM_KINDS.has(hl.kind)) {
    const room = CAM_ROOM_BG[hl.place ?? 'dining'] ?? CAM_ROOM_BG.dining;
    bgSrc = assetUrl(room.img) ?? undefined;
    bgPos = room.pos;
    cam = { id: hl.cam ?? '01', time: hl.kind === 'camVisit' || hl.kind === 'camVisitNpc' || hl.kind === 'camNightNpc' ? '23:4' + (hashString(`${s.seed}:${s.day}:t`) % 10) : '00:' + String(10 + (hashString(`${s.seed}:${s.day}:t`) % 49)).padStart(2, '0'), shadow: hl.kind === 'camShadow' };
    v.cam = cam.id;
  }
  // 視聴者の声：4 件（日と場面で並びが変わる）。1 件は盛り上がり。カメラの映像は出演者の頭の上の吹き出しに出す
  const cms = [...H.comments].sort((x, y) => (hashString(`${s.seed}:${s.day}:${x}`) % 97) - (hashString(`${s.seed}:${s.day}:${y}`) % 97)).slice(0, 4);
  const hot = hashString(`${s.seed}:${s.day}:${hl.kind}`) % cms.length;
  return {
    view: { bg, bgSrc, bgPos, cast, telop: fillT(s, H.telop, v), rec, dim, cam, comments: cms.map((c, i) => ({ text: fillT(s, c, v), hot: i === hot })) },
    v,
  };
}

async function playShow(): Promise<void> {
  const s = G.state!;
  busy = true;
  G.heroBusy = true;
  const tv = tvOf(s);
  const room = screenRoom(s);
  let rows: ReturnType<typeof rankingFor> = [];
  try {
    if (s.actors.hero.pos.room !== room) await G.warpHero(room);
    G.heroBusy = true;
    if (room === 'dining') { placeIn(s, 'hero', 'dining', MONITOR_SPOT); s.actors.hero.pos.dir = 'up'; s.actors.hero.path = []; }
    // ロザリー（とユリウス）は、その時間は自分の個室にこもる（12-10 本人）
    for (const id of SKIPS_SHOW) {
      const a = s.actors[id as NpcId];
      if (!a?.alive || a.house !== s.actors.hero.house) continue;
      if (a.pos.room === room) placeIn(s, id as NpcId, homeOf(s, id as NpcId));
      a.busyUntil = s.simTime + 60_000;
    }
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
    await sleep(room === 'prison_cells' ? 1900 : 1500);
    Sound.bgm('tv_show', 600);
    const st = await openStudio({ onair: D.onair, skip: D.skip, fromScreen });
    if (fromScreen) setScreenOverride(room, null);
    G.camFocus = null;
    const first = tv.shown.length === 0;
    await st.wide(lines(s, first ? D.show.openFirst : pickOf(s, D.show.open, `open:${s.day}`)));
    // 昨夜の名場面
    const hls = highlightsFor(s);
    await st.talk(lines(s, D.show.highlightIntro));
    for (const hl of hls) {
      if (st.skipped) break;
      const { view, v } = clipOf(s, hl);
      await st.clip(view, lines(s, D.highlights[hl.kind].lines, v));
    }
    // 人気ランキング：下の順位から 2 回に分けて
    rows = rankingFor(s);
    await st.talk(lines(s, first ? D.show.rankIntroFirst : D.show.rankIntro));
    const views: RankRowView[] = rows.map((r) => ({ id: r.id, name: nameOf(s, r.id), votes: r.votes, rank: r.rank, move: r.move, me: r.id === 'hero' }));
    st.rankOpen(`${D.rankTitle}　DAY ${s.day}`, views, (n) => D.votes.replace('{n}', fmtVotes(n)));
    const n = rows.length;
    const half = Math.ceil(n / 2);
    const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
    const low = range(half + 1, n);
    st.rankShow(low);
    await st.rankReveal([...low].reverse());
    await st.rankSay(lines(s, [pickOf(s, D.show.lowest, `low:${s.day}`)], { a: rows[n - 1].id }));
    await st.rankSay(lines(s, D.show.half));
    st.rankShow(range(1, half));
    await st.rankReveal(range(2, half).reverse());
    const top = rows[0];
    const fl = top.prev === 1 ? D.show.firstSame : D.show.firstNew;
    const fv: V = { a: top.id, votes: D.votes.replace('{n}', fmtVotes(top.votes)) };
    await st.rankSay(lines(s, fl.slice(0, 1), fv));
    await st.rankReveal([1], 0, true);
    await st.rankSay(lines(s, fl.slice(1), fv));
    await st.rankSay(lines(s, [pickOf(s, D.show.heroBand[heroBand(rows)], `band:${s.day}`)]));
    const absent = [...SKIPS_SHOW].find((id) => s.actors[id as NpcId]?.alive);
    if (absent) await st.rankSay(lines(s, D.show.absent, { a: absent as NpcId }));
    await st.wide(lines(s, pickOf(s, D.show.close, `close:${s.day}`)), true);
    await st.close();
  } finally {
    G.camFocus = null;
    setScreenOverride('dining', null);
    applyAired(s);
    if (!tv.shown.includes(s.day)) tv.shown.push(s.day);
    G.save();
    busy = false;
    G.heroBusy = false;
    setFieldBgm();
  }
  if (rows.length) await reactions(s, rows);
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
  const FO = D.confession.fallout;
  busy = true;
  G.heroBusy = true;
  try {
    for (const f of fs) {
      const L = FO[f.kind][f.who];
      const fillB2 = (t: string) => (f.b ? t.replace(/\{b\}(くん|ちゃん|さん)?/g, (_m, hon) => `{short:${f.b}}${hon ?? ''}`) : t);
      await G.ui.playStory(toStory([{ s: 'narrator', t: fillTv(s, FO.approach, { a: f.who }) }, { s: f.who, t: fillB2(L.ask[0]), e: L.ask[1] }]));
      const H = FO.hero[f.kind];
      const a = await choose<FalloutAns>(FO.title, fillLine(fillB2(L.ask[0])), (['true', 'lie', 'forced'] as const).map((k) => ({
        label: FO.kinds[k], value: k, kind: 'secondary' as const, hint: fillLine(H[k]),
      })), { cancel: undefined });
      applyFallout(s, f, a);
      await G.ui.playStory(toStory([{ s: 'hero', t: H[a] }, { s: f.who, t: fillB2(L[a][0]), e: L[a][1] }]));
    }
    G.save();
  } finally { busy = false; G.heroBusy = false; }
}

/** 放送のあと、同じ部屋にいる人の一言（上位と下位から 1 人ずつ）と主人公の胸の内 */
async function reactions(s: GameState, rows: ReturnType<typeof rankingFor>): Promise<void> {
  const room = s.actors.hero.pos.room;
  const here = (id: CharId) => id !== 'hero' && s.actors[id]?.alive && s.actors[id].pos.room === room && !SKIPS_SHOW.has(id);
  const n = rows.length;
  const topId = rows.slice(0, 3).map((r) => r.id).find(here);
  const lowId = rows.slice(Math.max(3, n - 3)).map((r) => r.id).find(here);
  const TOP: Record<Attitude, string> = { enjoy: 'laugh', fame: 'smile', used: 'smirk', nervous: 'surprise', cold: 'normal', fan: 'laugh' };
  const LOW: Record<Attitude, string> = { enjoy: 'smile', fame: 'sad', used: 'smirk', nervous: 'sad', cold: 'normal', fan: 'sad' };
  const out: { s: string; t: string; e?: string }[] = [];
  if (topId) { const a = attitudeOf(topId); out.push({ s: topId, t: pickOf(s, D.react.top[a], `rt:${s.day}:${topId}`), e: TOP[a] }); }
  if (lowId) { const a = attitudeOf(lowId); out.push({ s: lowId, t: pickOf(s, D.react.low[a], `rl:${s.day}:${lowId}`), e: LOW[a] }); }
  out.push({ s: 'narrator', t: D.react.hero[heroBand(rows)] });
  busy = true;
  G.heroBusy = true;
  try { await G.ui.playStory(toStory(out)); } finally { busy = false; G.heroBusy = false; }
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
  if (!ready(s, `conf:${s.day}`)) return;
  delete s.flags.devConf;
  void playConfession();
}

const HERO_EXPR: Record<string, string> = { trust: 'smile', wary: 'wary', love: 'blush', rival: 'resolve', none: 'think', strong: 'smirk', humble: 'tired', silent: 'normal' };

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
    if (!go) { tv.confSkipped.push(s.day); G.save(); return; }
    const first = tv.confCalled.length === 0;
    // アレンは本物の番組のファン。初めて呼ばれた時、同じ部屋にいれば食いつく
    const allen: NpcId = 'npc_17_allen';
    if (first && sameWing(s, allen) && s.actors[allen].pos.room === s.actors.hero.pos.room) await G.ui.playStory(story(s, C.allenFirst));
    await fade(true, 300);
    // 奈落棟は奥の古い物置を使った告白部屋（専用の絵 abyss_confession_room）
    const cf = await openConfession('hero', 'normal', prison);
    await fade(false, 300);
    const firstHere = !tv.confCalled.some((d) => (tv.confWing?.[d] ?? 'living') === (prison ? 'prison' : 'living'));
    for (const l of prison ? (firstHere ? C.prisonEnterFirst : C.prisonEnter) : first ? C.enterFirst : C.enter) await cf.say('', fillT(s, l.t));
    const answers: { kind: ConfKind; who?: CharId; stance?: 'strong' | 'humble' | 'silent' }[] = [];
    for (const k of confQuestions(s)) {
      if (k === 'win') {
        const v = await cf.pick(C.q.win, C.staff, (['strong', 'humble', 'silent'] as const).map((x) => ({ value: x, label: C.win[x] })), 3) as 'strong' | 'humble' | 'silent';
        answers.push({ kind: 'win', stance: v });
        await cf.say(s.hero.name, C.win[v], HERO_EXPR[v]);
        continue;
      }
      // 必ず誰かの名前を言う（「言わない」はなし。12-10 本人）。「信用」で名前を挙げた人は、「警戒」の候補に出さない
      const trusted = answers.find((a) => a.kind === 'trust')?.who;
      const cands: CharId[] = k === 'love' ? romanceCandidates(s) : confCandidates(s).filter((x) => !(k === 'wary' && x === trusted));
      if (!cands.length) continue;
      const v = await cf.pick(C.q[k], C.staff, cands.map((id) => ({ value: id, label: nameOf(s, id), face: id })), 6);
      answers.push({ kind: k, who: v as CharId });
      await cf.say(s.hero.name, fillT(s, C.say[k as 'trust' | 'wary' | 'love' | 'rival'], { a: v as CharId }), HERO_EXPR[k]);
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
    if (s.actors.hero.pos.room !== 'dining') await G.warpHero('dining');
    G.heroBusy = true;
    const seats = goukonSeats(s);
    if (!seats.includes('hero')) seats[seats.length - 1] = 'hero';
    for (const id of seats) if (id !== 'hero') placeIn(s, id as NpcId, 'dining');
    const bg = 'goukon_night';
    Sound.bgm('tv_goukon', 1400);
    const open: TvLine[] = [];
    if (seats.includes('npc_18_lance')) open.push(...K.openLance);
    if (seats.includes('npc_19_celine')) open.push(...K.openCeline);
    const married = s.actors.hero.house === 'living' ? aliveIds(s).find((id) => MARRIED.has(id) && s.actors[id].house === 'living') : undefined;
    await G.ui.playStory(story(s, open), { bg });
    if (married) await G.ui.playStory(story(s, K.openMarried, { m: married }), { bg });
    // 一杯目
    const drink = await pickDrink(fillLine(K.drinkQ), DRINKS.map((d) => ({ value: d, label: K.drinks[d], icon: `item_${d}` }))) as Drink;
    const same = seats.find((x) => x !== 'hero' && drinkOf(x) === drink);
    if (same) { adjustRel(s, same, 'hero', { like: 2 }); await G.ui.playStory(story(s, K.drinkSame, { a: same }), { bg }); }
    toastSpark();
    const banter = K.banter.filter((l) => l.s === 'narrator' || seats.includes(l.s as CharId)).slice(0, 4);
    await G.ui.playStory(story(s, [...K.toast, ...banter.slice(0, 3)]), { bg });
    // 2 周目のユリウスは、そもそも合コンに出ない（12-10 本人）
    const decl = livingMembers(s).find((x) => GOUKON_DECLINE.has(x));
    if (decl) await G.ui.playStory(story(s, [GK_DATA.flow.juliusOut as TvLine]), { bg });
    // お題カード 3 枚と王様ゲーム（12-10 本人）
    const moments: GoukonMoment[] = [];
    await playCards(s, seats, bg, moments);
    await playKing(s, seats, bg, moments);
    // 席替え
    const near = await pickSeat(fillLine(K.seatQ), seats.map((id) => ({ id, name: nameOf(s, id), me: id === 'hero' })), K.seatHint) as CharId;
    goukonSeatTalk(s, near);
    const g = near === 'hero' ? 'm' : NPC_BY_ID[near as NpcId].gender;
    await G.ui.playStory(story(s, K.seatTalk[near] ?? K.seatTalk[`_default_${g}`], { a: near }), { bg });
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
    if (out.length) await G.ui.playStory(story(s, out, v), { bg });
    // 付き合っている相手が別の人を選んだ（NPC どうし）
    for (const id of seats) {
      if (id === 'hero') continue;
      const to = res.picks[id];
      const partner = (s.dating?.pairs ?? []).find((p) => !p.ended && (p.a === id || p.b === id));
      const p = partner ? (partner.a === id ? partner.b : partner.a) : undefined;
      if (to && p && p !== 'hero' && p !== to && seats.includes(p)) { await G.ui.playStory(story(s, K.jealous, { a: p, b: to }), { bg }); break; }
    }
    await G.ui.playStory(story(s, K.close), { bg });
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
const fl = (k: string): string => F[k] as string;
type SL = { s: string; t: string; e?: string };
/** 話す人の口調で {b} を埋めた 1 行 */
const sayL = (s: GameState, who: CharId, [t, e]: L2, b?: CharId): SL => ({ s: who, t: fillB(s, who, t, b), e });
const narr = (t: string): SL => ({ s: 'narrator', t });
/** 名前（地の文。{short:} のまま渡して表示で埋める） */
const nm = (s: GameState, id?: CharId): string => (!id ? '' : id === 'hero' ? s.hero.name : `{short:${id}}`);
const fillAB = (s: GameState, t: string, v: { a?: CharId; b?: CharId; c?: CharId; x?: number; y?: number; n?: number | string; i?: number }): string =>
  t.replace(/\{a\}/g, nm(s, v.a)).replace(/\{b\}/g, nm(s, v.b)).replace(/\{c\}/g, nm(s, v.c))
    .replace(/\{x\}/g, String(v.x ?? '')).replace(/\{y\}/g, String(v.y ?? '')).replace(/\{n\}/g, String(v.n ?? '')).replace(/\{i\}/g, String(v.i ?? ''));
const playL = (_s: GameState, ls: SL[], bg: string) => (ls.length ? G.ui.playStory(toStory(ls), { bg }) : Promise.resolve());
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
    const view: TopicCardView = { ofText: fillAB(s, fl('cardOf'), { i: i + 1 }), title: c.title, q: c.q, hint: c.kind === 'hint', hintLabel: fl('hintMark') };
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
    value: k, tag: kinds[k], text: k === 'honest' && H.pick ? H.honest.replace(/\{b\}/g, '……').replace(/……{2,}/g, '……') : H[k],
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
    if (reactor && GK_DATA.react[reactor]) out.push(sayL(s, reactor, GK_DATA.react[reactor][ans], 'hero'));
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
      cmd = await pickKingCmd(fillLine(fl('heroKingAsk')), round, KING_CMDS.map((c) => ({ value: c, label: F.cmdShort[c] }))) as KingCmd;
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
        (['warm', 'safe', 'tease'] as const).map((v) => ({ value: v, label: F.heroPraiseKinds[v] }))) as 'warm' | 'safe' | 'tease';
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
      const v = await choose<boolean>(fl('kingTitle'), fillLine(fillAB(s, fl('heroDoAsk'), { b: other }).replace('{cmd}', F.cmdShort[cmd])), [
        { label: fl('heroDo'), value: true, kind: 'primary', hint: fl('heroDoHint') },
        { label: fl('heroRefuse'), value: false, kind: 'secondary', hint: fl('heroRefuseHint') },
      ], { cancel: false });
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
