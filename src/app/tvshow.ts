/**
 * リアリティ番組の場面の流れ（決まりは core/tvshow.ts、画面は ui/tvshow.ts、台詞は data/tvshow.json。2026-12-10）。
 * - 朝の番組：DAY 2 から毎朝 8:20。主人公は館のスクリーンの前へ移され（生活棟は食堂、奈落棟は共同牢）、強制で見る（12-10 本人）。
 *   ロザリー（とユリウス）はその時間、自分の個室にこもる。寝過ごした・その朝を過ぎた時は、放送は主人公抜きで済む（効き目は同じ）。
 * - 告白部屋：夜 21:00〜23:00 のどこかで番組スタッフに呼ばれる（行く・断る）。NPC の本音も夜ごとに撮られる。
 * - 合コンの夜：生活棟にセリーヌかランスがいる夜（DAY 2 から、1 大会 1 回）、夕食の時間に。主人公が奈落棟なら主人公抜きで済む。
 */
import { G } from './game';
import { fillLine, toStory } from './life';
import { Sound } from '../audio/audio';
import { choose, fade, h, toast } from '../ui/dom';
import { bgUrl } from '../ui/art';
import { setScreenOverride } from '../ui/worldscreen';
import { loadImages } from '../ui/loading';
import {
  openConfession, openStudio, pickDrink, pickPartner, pickSeat, revealPicks, studioName, toastSpark,
  type ClipView, type Line, type RankRowView,
} from '../ui/tvshow';
import { clockMinutes } from '../core/clock';
import { adjustRel, aliveIds, shortName } from '../core/state';
import { hashString } from '../core/rng';
import { MARRIED } from '../core/lover';
import {
  TV, TV_DATA, applyAired, attitudeOf, confCallAt, confQuestions, drinkOf, DRINKS, fillTv, fmtVotes, goukonSeatTalk, goukonSeats, goukonTargets,
  goukonTonight, heroBand, highlightsFor, npcConfessions, rankingFor, recordConfession, resolveGoukon, romanceCandidates, SKIPS_SHOW, tvOf,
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
type V = { a?: CharId; b?: CharId; votes?: string; m?: CharId; text?: string };
/** {a} の代わりに文（合コンの組の並び）を入れる時は v.text */
const fillT = (s: GameState, t: string, v: V = {}): string => fillLine(fillTv(s, v.text ? t.replace(/\{a\}/g, v.text) : t, v));
const who = (l: TvLine, v: V): string => (l.s === '{a}' ? v.a ?? 'narrator' : l.s === '{b}' ? v.b ?? 'narrator' : l.s === '{m}' ? v.m ?? 'narrator' : l.s);
const lines = (s: GameState, ls: readonly TvLine[], v: V = {}): Line[] => ls.map((l) => { const w = who(l, v); return { who: w, name: nameOf(s, w), text: fillT(s, l.t, v), expr: l.e }; });
const story = (s: GameState, ls: readonly TvLine[], v: V = {}) => toStory(ls.map((l) => ({ s: who(l, v), t: fillTv(s, v.text ? l.t.replace(/\{a\}/g, v.text) : l.t, v), e: l.e })));

const screenRoom = (s: GameState): string => (s.actors.hero.house === 'prison' ? 'prison_cells' : 'dining');
const sameWing = (s: GameState, id: CharId) => s.actors[id]?.alive && s.actors[id].house === s.actors.hero.house;

// ======================================================================
// 朝の番組
// ======================================================================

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
  if (!ready(s, `show:${s.day}`, () => { Sound.se('notice', { volume: 0.5 }); toast(D.show.call, 'info', 2600); })) return;
  delete s.flags.devShow;
  void playShow();
}

function airOffscreen(s: GameState): void {
  const tv = tvOf(s);
  rankingFor(s);
  applyAired(s);
  tv.shown.push(s.day);
  G.save();
}

/** 名場面の映像の中身 */
function clipOf(s: GameState, hl: Highlight): { view: ClipView; v: V } {
  const H = D.highlights[hl.kind];
  const g = tvOf(s).goukon;
  let v: V = { a: hl.a, b: hl.b };
  let bg = 'confession_room';
  let cast: { id: string; expr?: string }[] = [];
  let rec = false;
  let dim = false;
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
    case 'dating': bg = 'living_night'; cast = [{ id: hl.a!, expr: 'smile' }, { id: hl.b!, expr: 'smile' }]; break;
    case 'elim': bg = 'prison_night'; cast = [{ id: hl.a!, expr: 'sad' }]; dim = true; break;
    default: bg = 'studio_wide'; break;
  }
  // 視聴者の声：4 件（日と場面で並びが変わる）。1 件は盛り上がり
  const cms = [...H.comments].sort((x, y) => (hashString(`${s.seed}:${s.day}:${x}`) % 97) - (hashString(`${s.seed}:${s.day}:${y}`) % 97)).slice(0, 4);
  const hot = hashString(`${s.seed}:${s.day}:${hl.kind}`) % cms.length;
  return {
    view: { bg, cast, telop: fillT(s, H.telop, v), rec, dim, comments: cms.map((c, i) => ({ text: fillT(s, c, v), hot: i === hot })) },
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
    // 館のスクリーンに一瞬スタジオが映ってから、画面いっぱいへ（12-10 本人OK）
    const fromScreen = room === 'dining';
    if (fromScreen) {
      const u = bgUrl('studio_wide');
      // スタジオの絵を読み終えてから映す（スクリーンに枠だけ出て、絵が後から出ないように）
      if (u) await loadImages([u]);
      setScreenOverride('dining', () => ({ key: 'tvstudio', build: () => h('div', { class: 'ws-observer', style: u ? `background:#120e1c url("${u}") center / cover no-repeat` : '' }) }));
    }
    toast(D.studioIntro, 'info', 2000);
    await sleep(1500);
    const st = await openStudio({ onair: D.onair, skip: D.skip, fromScreen });
    if (fromScreen) setScreenOverride('dining', null);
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
    await st.wide(lines(s, pickOf(s, D.show.close, `close:${s.day}`)));
    await st.close();
  } finally {
    setScreenOverride('dining', null);
    applyAired(s);
    if (!tv.shown.includes(s.day)) tv.shown.push(s.day);
    G.save();
    busy = false;
    G.heroBusy = false;
  }
  if (rows.length) await reactions(s, rows);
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

const HERO_EXPR: Record<string, string> = { trust: 'smile', wary: 'wary', love: 'blush', none: 'think', strong: 'smirk', humble: 'tired', silent: 'normal' };

async function playConfession(): Promise<void> {
  const s = G.state!;
  const C = D.confession;
  const tv = tvOf(s);
  busy = true;
  G.heroBusy = true;
  try {
    Sound.se('notice', { volume: 0.6 });
    const go = await choose<boolean>(C.callTitle, fillLine(C.call), [
      { label: C.go, value: true, kind: 'primary' },
      { label: C.skip, value: false, kind: 'secondary', hint: C.skipHint },
    ], { cancel: false });
    if (!go) { tv.confSkipped.push(s.day); G.save(); return; }
    const first = tv.confCalled.length === 0;
    // アレンは本物の番組のファン。初めて呼ばれた時、同じ部屋にいれば食いつく
    const allen: NpcId = 'npc_17_allen';
    if (first && sameWing(s, allen) && s.actors[allen].pos.room === s.actors.hero.pos.room) await G.ui.playStory(story(s, C.allenFirst));
    await fade(true, 300);
    const cf = await openConfession('hero', 'normal');
    await fade(false, 300);
    for (const l of first ? C.enterFirst : C.enter) await cf.say('', fillT(s, l.t));
    const answers: { kind: ConfKind; who?: CharId; stance?: 'strong' | 'humble' | 'silent' }[] = [];
    for (const k of confQuestions(s)) {
      if (k === 'win') {
        const v = await cf.pick(C.q.win, C.staff, (['strong', 'humble', 'silent'] as const).map((x) => ({ value: x, label: C.win[x] })), 3) as 'strong' | 'humble' | 'silent';
        answers.push({ kind: 'win', stance: v });
        await cf.say(s.hero.name, C.win[v], HERO_EXPR[v]);
        continue;
      }
      // 「信用」で名前を挙げた人は、「警戒」の候補に出さない
      const trusted = answers.find((a) => a.kind === 'trust')?.who;
      const cands: CharId[] = k === 'love' ? romanceCandidates(s) : aliveIds(s).filter((x) => x !== 'hero' && !(k === 'wary' && x === trusted));
      const v = await cf.pick(C.q[k], C.staff, [...cands.map((id) => ({ value: id, label: nameOf(s, id), face: id })), { value: 'none', label: C.none }], 6);
      if (v === 'none') { answers.push({ kind: k }); await cf.say(s.hero.name, C.say.none, HERO_EXPR.none); }
      else { answers.push({ kind: k, who: v as CharId }); await cf.say(s.hero.name, fillT(s, C.say[k as 'trust' | 'wary' | 'love'], { a: v as CharId }), HERO_EXPR[k]); }
    }
    for (const l of C.out) await cf.say('', fillT(s, l.t));
    await fade(true, 260);
    await cf.close();
    await fade(false, 300);
    recordConfession(s, answers);
    toast(C.toast, 'info', 3000);
    G.save();
  } finally {
    busy = false;
    G.heroBusy = false;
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
    await G.ui.playStory(story(s, [...K.toast, ...banter]), { bg });
    // 席替え
    const near = await pickSeat(fillLine(K.seatQ), seats.map((id) => ({ id, name: nameOf(s, id), me: id === 'hero' })), K.seatHint) as CharId;
    goukonSeatTalk(s, near);
    const g = near === 'hero' ? 'm' : NPC_BY_ID[near as NpcId].gender;
    await G.ui.playStory(story(s, K.seatTalk[near] ?? K.seatTalk[`_default_${g}`], { a: near }), { bg });
    // 二人きりで話したい人
    const targets = goukonTargets(s, seats, 'hero');
    const pick = await pickPartner(fillLine(K.pickQ), targets.map((id) => ({ value: id, label: nameOf(s, id), face: id, disabled: MARRIED.has(id) })), { value: 'none', label: K.pickNone });
    const heroPick = pick === 'none' ? null : (pick as CharId);
    const res = resolveGoukon(s, seats, heroPick, near);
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
  }
}
