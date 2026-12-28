/**
 * NPC から主人公へ話しかけてくる「ちょっといい？」の会話（2026-12-05 本人「リビングや奈落棟で NPC から声をかける頻度が少ない。
 * 個性別に変えて、少し上げて。友好度が高い人ほど話しかけてくる。会話の中身ももう少しボリュームを」）。
 *
 * - 話しかけやすさ（sociability）は裏の性格（情の深さ・持ちかけ・一人で動く）から人ごとに決まる。ダニーやエミリーはよく来て、
 *   レオンやヴィクターはめったに来ない。友好度が上がるほど、誰でも来やすくなる（回数の上限・間隔の両方）。
 * - うるさくならない上限：1 人 1 日の回数、同じ人の間隔、館全体で「誰かが話しかけてから次まで」の間、話し終えてからの一息、
 *   向かうのは同時に 1 人まで、主人公が歩いている間は声をかけない（立ち止まるまで待ち、待ちきれなければやめる）。
 * - 生活の時間だけ（朝・午後・夜の自由時間）。DAY1 の朝（開会式〜ホール待機）、競技・作戦時間、夜の大きな出来事（app 側）、
 *   食事・入浴・部屋着の輪・就寝の支度の最中、トイレ・シャワー・受付・ゲームホールでは来ない。
 * - 話題は data/approach_talk.json（元は tools/approach_talk/ の台本）。日ごとに変わる話題（直近の競技・明日の予想・去った人・
 *   ほかの人の話・主人公の成績・主人公が当事者の噂）と、仲の段階で開く身の上の話・館の暮らしの話を、天井が来ないよう横に並べる。
 */
import { aloneToday } from './aftermath';
import DATA from '../data/approach_talk.json';
import { FINAL_DAY } from '../data/config';
import HIDDEN_JSON from '../data/npc_hidden.json';
import { NPC_BY_ID, fillNames, twinOf, type CharId, type NpcId } from '../data/characters';
import { CLOCK, clockMinutes } from './clock';
import { FRIEND, friendOf, isTrueAlly } from './friendship';
import { hallWaiting } from './hallwait';
import { lateFew, lateTalkDue } from './lateTalks';
import { sleptLiving } from './lastNight';
import { lifeOf } from './life';
import { giftForHero } from './npcGift';
import { lastMain, recapImpression } from './matchTalk';
import { Rng } from './rng';
import { aliveIds, allied, rel, shortName } from './state';
import { twinGap } from './twins';
import type { GameState, Info } from './types';
import { MATCHES } from '../matches/registry';
import { isWashRoom } from '../world/toilet';
import { isPrivateRoom } from '../world/rooms';
import { ROOMS } from '../world/maps';
import { heroAlt } from '../npc/heroAlt';
import { chanSlot } from '../npc/lineCtx';
import { getLang } from '../i18n/i18n';
import { lineText, rankWord } from '../i18n/data';
import { PAST_NIGHT } from '../npc/lines';

type Hidden = { warmth: number; initiative: number; independence: number };
const HIDDEN = (HIDDEN_JSON as unknown as { characters: Record<string, Hidden> }).characters;

/**
 * 調整値（実時間ミリ秒。生活の時間は 1 秒 ≒ ゲーム内 0.46 分）。
 * 2026-12-23 本人「主人公に話しかけてきたりがあんまりない」→ 間を 45→32 秒・一息を 20→16 秒に縮め、1 日の回数と思い立つ速さを上げた（仮の値）
 */
export const APPROACH = {
  /** 館全体で、誰かが話しかけてきてから次の人が話しかけてくるまでの最短の間 */
  globalGap: 32_000,
  /** 会話を終えてから、次に誰かが話しかけてくるまでの一息 */
  afterTalk: 16_000,
  /** 同じ人が次に話しかけてくるまでの基準の間（性格と友好度で 0.55〜1.6 倍） */
  perNpc: 150_000,
  /** 主人公が立ち止まってから声をかけるまで */
  stillMs: 700,
  /** 近くまで来たが主人公が歩き続けている時に、待つ長さ（過ぎたら諦める） */
  waitMs: 6000,
  /** 1 人 1 日の上限の最大 */
  maxPerDay: 4,
  /** 残り4人以下の日は、同じ棟に1〜2人しかいない。1日の上限を増やし、同じ人の間を縮める（2026-12-28、仮の値） */
  lateMore: 2,
  lateGap: 0.5,
  /** 話しかけに向かう相手との距離の上限（同じ部屋の中で、マス） */
  maxDist: 60,
} as const;

/** 話しかけやすさ 0〜1（裏の性格から。情の深さ 4 割・持ちかけ 4.5 割・人に寄る 1.5 割） */
export function sociability(npc: NpcId): number {
  const h = HIDDEN[npc];
  if (!h) return 0.4;
  return Math.max(0, Math.min(1, (h.warmth * 0.4 + h.initiative * 0.45 + (10 - h.independence) * 0.15) / 10));
}

/** ヘレナは男性に壁を作る（仲良くなるまでは、男性の主人公にはあまり来ない） */
function wallFactor(s: GameState, npc: NpcId): number {
  if (npc !== 'npc_15_helena') return 1;
  return s.hero?.gender === 'm' && friendOf(s, npc) < FRIEND.tier.open ? 0.35 : 1;
}

/** 1 人 1 日に話しかけてくる上限（性格と友好度で 0〜4。残り4人以下の日は +2） */
export function dailyCap(s: GameState, npc: NpcId): number {
  const f = friendOf(s, npc);
  const soc = sociability(npc) * wallFactor(s, npc);
  const n = Math.max(0, Math.min(APPROACH.maxPerDay, Math.floor(0.9 + soc * 2 + f / 35)));
  return lateFew(s) ? n + APPROACH.lateMore : n;
}

/** 同じ人が次に来るまでの間（ミリ秒） */
export function npcGap(s: GameState, npc: NpcId): number {
  const f = friendOf(s, npc);
  return Math.round(APPROACH.perNpc * Math.max(0.55, 1.6 - sociability(npc) * 0.6 - (f / 100) * 0.5) * (lateFew(s) ? APPROACH.lateGap : 1));
}

/** 選ぶ時の重み（話しかけに行く気の強さ）。ほかの過ごし方（その場で過ごす 7、好きな部屋 4.5）と比べる */
export function chatUrge(s: GameState, npc: NpcId): number {
  return 6 + sociability(npc) * wallFactor(s, npc) * 4 + friendOf(s, npc) / 25 + (giftForHero(s, npc) ? 12 : 0);
}

/**
 * 同じ部屋で過ごしている間、この人がふと「ちょっといい？」と思い立つ確率（dt ミリ秒あたり）。
 * 考え直しの順番（50〜120 秒おき）を待たずに声をかけに来られるよう、過ごしている最中にも少しずつ引く。
 * 平均：話し好き（ダニー・エミリー）で 1 分ほど、無口（レオン・ヴィクター）で 2 分ほど。友好度で縮む。
 */
export function chatHazard(s: GameState, npc: NpcId, dt: number): number {
  const rate = (0.25 + sociability(npc) * wallFactor(s, npc) * 0.85 + friendOf(s, npc) / 80) / 80_000;
  return Math.min(1, rate * dt);
}

interface ChatMem { anyHero?: number; day: number; n: Record<string, number>; last: Record<string, number>; any: number; closed: number; used: string[]; daily: string[] }

function memOf(s: GameState): ChatMem {
  const l = lifeOf(s) as ReturnType<typeof lifeOf> & { chat?: ChatMem };
  l.chat ??= { day: s.day, n: {}, last: {}, any: -1e9, closed: -1e9, used: [], daily: [] };
  const m = l.chat;
  if (m.day !== s.day) { m.day = s.day; m.n = {}; m.daily = []; }
  // 時刻（simTime）は日をまたいで続くので、前の日の値はそのまま使える
  return m;
}

/** 主人公が最後に歩いていた時刻（保存しない。tickNpcs が毎回つける） */
let heroMovedAt = 0;
export function noteHeroMotion(s: GameState): void {
  const h = s.actors.hero;
  if (h.step || h.path.length) heroMovedAt = s.simTime;
}
export const heroStill = (s: GameState): boolean => !s.actors.hero.step && !s.actors.hero.path.length && s.simTime - heroMovedAt >= APPROACH.stillMs;

/** 会話を閉じた（だれと話したかは問わない）。次の話しかけまで一息おく */
export function noteTalkClosed(s: GameState): void {
  memOf(s).closed = s.simTime;
}

const LIFE_PHASES = new Set(['morning', 'house', 'watch', 'night']);
const BUSY_NOTES = new Set(['circle', 'meal', 'watch', 'watching', 'bed', 'bath', 'toilet', 'shower', 'reception', 'visit']);

/** いまは生活の時間で、主人公が話しかけられる場所にいるか（NPC に関係なく） */
export function chatTime(s: GameState): boolean {
  if (!LIFE_PHASES.has(s.phase)) return false;
  if (s.phase === 'morning' && s.day < 2) return false;
  if (hallWaiting(s)) return false;
  const m = clockMinutes(s);
  if (m >= CLOCK.curfew - 40) return false;
  const room = s.actors.hero.pos.room;
  const def = ROOMS[room];
  if (!def || def.area === 'secret' || room === 'main_arena' || room === 'reception') return false;
  if (isWashRoom(room) || isPrivateRoom(room)) return false;
  return true;
}

/**
 * この人が今、主人公に「ちょっといい？」と話しかけに来てよいか。
 * 回数・間・同時に 1 人まで・話題があるか まで見る（主人公が歩いているかは、着いた時に見る）
 */
export function chatWants(s: GameState, npc: NpcId, anyRoom = false): boolean {
  if (!chatTime(s) || aloneToday(s) === npc) return false; // 一人で過ごしている人は、おしゃべりに来ない
  const a = s.actors[npc];
  const hero = s.actors.hero;
  if (!a?.alive || (a.house === 'prison') !== (hero.house === 'prison')) return false;
  if (!anyRoom && a.pos.room !== hero.pos.room) return false;
  if (a.goal?.note && BUSY_NOTES.has(a.goal.note)) return false;
  if (a.seat && a.goal?.note === 'meal') return false;
  if (Number(s.flags[`distance:${npc}`] ?? -9) >= s.day) return false;
  const r = rel(s, npc, 'hero');
  if (r.hostility >= 45 || r.wary >= 65) return false;
  const m = memOf(s);
  if ((m.n[npc] ?? 0) >= dailyCap(s, npc)) return false;
  if (s.simTime - (m.last[npc] ?? -1e9) < npcGap(s, npc)) return false;
  if (s.simTime - Math.max(m.any, m.anyHero ?? -1e9) < APPROACH.globalGap || s.simTime - m.closed < APPROACH.afterTalk) return false;
  // 向かうのは同時に 1 人まで（主人公の周りに人が集まらない）
  for (const id of aliveIds(s)) {
    if (id === npc || id === 'hero') continue;
    const g = s.actors[id].goal;
    if (g?.kind === 'talk' && g.target === 'hero' && g.note === 'chat') return false;
  }
  return !!giftForHero(s, npc) || !!lateTalkDue(s, npc) || !!pickTopic(s, npc, true);
}

/** 別の部屋にいる主人公を探して話しに来るか（話し好きか、少し仲の良い人。1 人 1 日 1 回） */
export function chatSeeks(s: GameState, npc: NpcId): boolean {
  if (s.actors[npc].pos.room === s.actors.hero.pos.room || s.flags[`seek:${s.day}:${npc}`]) return false;
  if (sociability(npc) * wallFactor(s, npc) < 0.6 && friendOf(s, npc) < FRIEND.tier.known && !giftForHero(s, npc)) return false;
  return chatWants(s, npc, true);
}
export function noteSeek(s: GameState, npc: NpcId): void {
  s.flags[`seek:${s.day}:${npc}`] = true;
}

/** 個室へ誘うのに慣れた人（仲良くなる前でも誘う）。ランスは女性の主人公へ、セリーヌは男性の主人公へ、リチャードは誰にでも（仮の決め 2026-12-23） */
const FORWARD: Partial<Record<NpcId, 'm' | 'f' | 'any'>> = { npc_18_lance: 'f', npc_19_celine: 'm', npc_04_mido: 'any' };
/** だれでも、この日より前は誘わない（本人「初日や 2 日目で個室に誘ってくるのも違和感」） */
export const INVITE_DAY = 3;
export const INVITE_FRIEND = 20;
/** 館全体で、主人公を個室へ誘う人は 1 日 2 人まで（仲の良い人が増えても、誘われ続けない） */
export const INVITES_PER_DAY = 2;
/** 主人公を個室へ誘ってよい人か（DAY3 から。友好度 20 以上か、誘うのに慣れた人。雑談の誘いも、同盟の話での誘いも同じ条件） */
export function mayInvite(s: GameState, npc: NpcId): boolean {
  if (s.day < INVITE_DAY) return false;
  const f = friendOf(s, npc);
  if (f >= INVITE_FRIEND) return true;
  const to = FORWARD[npc];
  return !!to && f >= 0 && (to === 'any' || s.hero?.gender === to);
}
/** 雑談に来た人が、その場で話す代わりに個室へ誘う確率（crowd＝近くに人目がある） */
export function inviteOdds(s: GameState, npc: NpcId, crowd: boolean): number {
  if (!mayInvite(s, npc)) return 0;
  if (friendOf(s, npc) >= INVITE_FRIEND) return crowd ? 0.55 : 0.3;
  return crowd ? 0.35 : 0.2;
}

/** だれかが（雑談に限らず）主人公に声をかけた。続けざまに次の人が来ないよう、時刻だけ残す */
export function noteAnyApproach(s: GameState): void {
  memOf(s).anyHero = s.simTime;
}
/** 直前に誰かが声をかけたか、会話を閉じたばかりか（雑談以外の持ちかけも、続けざまには来ない） */
export function approachedRecently(s: GameState): boolean {
  const m = memOf(s);
  return s.simTime - Math.max(m.anyHero ?? -1e9, m.any) < APPROACH.afterTalk || s.simTime - m.closed < APPROACH.afterTalk;
}

/** 話しかけた（数える） */
export function noteChat(s: GameState, npc: NpcId): void {
  const m = memOf(s);
  m.n[npc] = (m.n[npc] ?? 0) + 1;
  m.last[npc] = s.simTime;
  m.any = s.simTime;
}

// ---------------- 話題 ----------------

export type Kind = 'self' | 'house' | 'recap' | 'next' | 'gone' | 'gossip' | 'hero' | 'probe' | 'vote';
export type LineT = [string, string?];
export interface Reply {
  id: string; label?: string; react: LineT[]; f: number;
  /** 主人公が男性の時だけ、react の代わりに言う反応（口説きの台詞を友達の調子に。声は付かない。2026-12-10 本人「男の主人公にランスがこのセリフ？」） */
  reactM?: LineT[];
}
/** 返事への反応（主人公の性別で出し分け） */
export const reactOf = (s: GameState, r: Reply): LineT[] => (s.hero?.gender === 'm' && r.reactM ? r.reactM : r.react);
export interface Topic {
  id: string; kind: Kind; tier?: number;
  /**
   * 条件：time＝morning/day/night/wear（timeOk）、wing＝living/prison、res＝good/mid/bad/prison（その人の結果）、hero＝good/bad、
   * like＝like/wary（話題の相手への気持ち）、late＝true で DAY4 以降・false で DAY3 まで、minDay＝この日から、
   * house＝館の棟をもう見た後、meal＝今の棟でもう食事をした後、pm＝今日の奈落マッチがまだ（書き方は tools/approach_talk/build.py）
   */
  when?: { time?: string; wing?: string; res?: string; hero?: string; like?: string; late?: boolean; minDay?: number; with?: string; house?: boolean; meal?: boolean; pm?: boolean; /** 前の夜、話す人も主人公も生活棟にいた時だけ */ slept?: boolean };
  lines: LineT[]; replies: Reply[];
}
interface NpcData { topics: Topic[]; flavor?: Record<string, LineT> }
const D = DATA as unknown as { replies: Record<string, string>; npcs: Record<string, NpcData> };
export const CHAT_DATA = D;

/** 話題の場面（台詞に入れる値） */
export interface ChatPick { npc: NpcId; topic: Topic; vars: Record<string, string>; key: string; extra?: LineT; data?: { other?: CharId; info?: string; tier?: number } }

/**
 * 話題の時間帯（2026-12-06 本人の実機：DAY1 11:30 のゲームホール待機で、クロエが「おはようございます。朝ごはんの席の取り方、毎日見てるんです」）。
 * 前は 12:00 までを朝にしていた。「おはよう」「朝ごはん」の話は 11:00（競技準備）まで、しかも館で朝を迎えた日（DAY2 から）だけ。
 * wear（部屋着の話）は全員が着替え終わる 21:30 から
 */
const timeOk = (s: GameState, time: string): boolean => {
  const m = clockMinutes(s);
  if (time === 'morning') return s.day >= 2 && s.phase === 'morning' && m < CLOCK.prep;
  if (time === 'day') return m >= CLOCK.prep && m < CLOCK.dinner;
  if (time === 'night') return m >= CLOCK.dinner;
  if (time === 'wear') return m >= CLOCK.nightwear + 30;
  return true;
};
/**
 * 朝の話のうち、「おはよう」で始まる物は 9:00 までの、その日はじめて話す時だけ。奈落棟では、朝ごはん・廊下・書斎の話をしない
 * （奈落棟で5回話した後の 10:12 に「おはよう。早いね」、朝ごはんを「一緒に行く？」と言った。12-25 通し）
 */
export function morningFits(s: GameState, npc: NpcId, text: string): boolean {
  if (/おはよ/.test(text) && (clockMinutes(s) >= 9 * 60 || s.flags[`heroTalk:${s.day}:${npc}`] || s.flags[`greet:${s.day}:${npc}`])) return false;
  return s.actors.hero.house !== 'prison' || !/朝ごはん|朝食|朝飯|廊下|書斎|館は/.test(text);
}
const timeOf = (s: GameState): string => { const m = clockMinutes(s); return m < CLOCK.prep ? 'morning' : m < CLOCK.dinner ? 'day' : 'night'; };
/** 館の棟（リビング・遊戯室・冷蔵庫・奈落棟など）をもう見たか：DAY1 はクラウン・マッチの棟分けの後から */
export const seenHouse = (s: GameState): boolean => s.day >= 2 || !!s.today.mainRanking?.length;
/** 今いる棟で、もう食事をしたか：棟が決まった日は夕食の後（入浴の時刻）から、翌朝からは前の晩に食べている */
export const hadMeal = (s: GameState): boolean => (s.today.mainRanking?.length ? clockMinutes(s) >= CLOCK.bath : s.day >= 2);
/** 奈落棟を初めて見た時の話 */
const FIRST_PIT = /番組で見たまんま|鉄格子の内側に入るのは、初めて/;
/** 一日の終わりの慰め方（寝る・飲む・温かい物） */
const REST_TALK = /寝る|寝て|眠って|一杯|飲み物|お茶|缶コーヒー|温かい物/;
/** この先の夜や、次の機会がある前提の話 */
const LATER_TALK = /来てもいい|今夜|今晩|今度|明日|夜は/;
/** 今日の奈落マッチがまだ先か（クラウン・マッチの後〜18:00） */
export const prisonAhead = (s: GameState): boolean => !!s.today.mainRanking?.length && !s.today.prisonRanking?.length && clockMinutes(s) < CLOCK.prison;

/**
 * 館で一晩も過ごしていない DAY1 のクラウン・マッチ前（開会式〜ゲームホールの待機）に言えない言葉。台本の条件の付け忘れを拾う最後の網
 * （tests/approach_time.test.ts が台本の方も見張る）
 */
const FIRST_DAY_NG = /昨日|昨夜|毎晩|毎朝|毎日|何日|ここに来てから|ここ来てから|リビング|遊戯室|談話室|書斎|食堂|冷蔵庫|部屋着|個室|奈落棟|看守|ロボット|ここの(飯|食事|ごはん)|朝ごはん/;
const topicText = (tp: Topic): string => [...tp.lines.map((l) => l[0]), ...tp.replies.flatMap((r) => [r.label ?? '', ...r.react.map((l) => l[0]), ...(r.reactM ?? []).map((l) => l[0])])].join('\n');
export const firstDayFits = (tp: Topic): boolean => !FIRST_DAY_NG.test(topicText(tp));
const tierOk = (s: GameState, npc: NpcId, t?: number) => !t || friendOf(s, npc) >= t;

function resultOf(rk: CharId[], id: CharId, prisonN: number): 'good' | 'mid' | 'bad' {
  const i = rk.indexOf(id);
  if (i < 0) return 'mid';
  if (i < Math.max(1, Math.round(rk.length * 0.3))) return 'good';
  if (i >= rk.length - Math.max(1, prisonN)) return 'bad';
  return 'mid';
}

/** 主人公が当事者の目撃談（個室に入った・入られた）で、この人が知っていて、まだ聞いていないもの */
export function heroSighting(s: GameState, npc: NpcId): { info: Info; other: CharId; heroHost: boolean } | null {
  const A = s.actors[npc];
  let best: { info: Info; other: CharId; heroHost: boolean } | null = null;
  for (const k of Object.keys(A.knows)) {
    const i = s.infos[k];
    if (!i || !i.tags.includes('sighting') || !i.about.includes('hero') || i.day < s.day - 1) continue;
    // 自分の目で見た時だけ聞いてくる（人づてに聞いた話は、本人に確かめに来ない）
    if (A.knows[k]?.from !== 'self' || s.flags[`probe:${npc}:${i.id}`]) continue;
    const other = i.about.find((x) => x !== 'hero');
    if (!other || other === npc || !s.actors[other]?.alive) continue;
    if (!best || i.day > best.info.day) best = { info: i, other, heroHost: (i.data as { host?: string } | undefined)?.host === 'hero' };
  }
  return best;
}

/** 主人公が当事者の話（売る・聞く・伝える の対象から外す） */
export const aboutHero = (i: Info): boolean => i.about.includes('hero');

const MATCH_NAME = (id: string): string => MATCHES[id]?.name || 'クラウン・マッチ';

/**
 * 今この人と話す話題を 1 つ選ぶ（dry＝選ぶだけで印はつけない）。
 * 優先：主人公が当事者の噂 → 主人公の成績 → 直近の競技 → 去った人 → 明日の予想 → ほかの人の話 → 館の暮らし → 身の上の話（仲の段階）
 * 日ごとに変わる話題は 1 日 1 回ずつ、身の上・館の話は大会で 1 回ずつ。
 */
export function pickTopic(s: GameState, npc: NpcId, dry = false): ChatPick | null {
  const nd = D.npcs[npc];
  if (!nd) return null;
  const m = memOf(s);
  const wing = s.actors.hero.house === 'prison' ? 'prison' : 'living';
  const time = timeOf(s);
  const me = shortName(s, 'hero');
  const f = friendOf(s, npc);
  const all = nd.topics;
  const dayKey = (k: string) => `${k}:${npc}:${s.day}`;
  const fresh = (k: string) => !m.daily.includes(dayKey(k));
  const out = (topic: Topic, key: string, vars: Record<string, string> = {}, extra?: LineT, data?: ChatPick['data']): ChatPick => {
    if (!dry) {
      if (key.startsWith('d:')) m.daily.push(dayKey(key));
      else m.used.push(`${npc}:${key}`);
    }
    return { npc, topic, vars: { you: me, ...vars }, key, extra, data };
  };
  const fits = (tp: Topic) => {
    const w = tp.when ?? {};
    // 決勝の日は、もう来ない夜や「今度」へ誘わない（決勝の朝に「談話室、夜は静か。来てもいいよ」と言っていた。2026-12-25 通し）
    if (s.day >= FINAL_DAY && (tp.kind === 'house' || tp.kind === 'self') && LATER_TALK.test(topicText(tp))) return false;
    if (w.time && !timeOk(s, w.time)) return false;
    if (w.time === 'morning' && !morningFits(s, npc, topicText(tp))) return false;
    // 館の暮らしの話は、館の棟を見てから。DAY1 のクラウン・マッチ前は、館の話・前日の話の入らない身の上の話だけ
    if ((w.house || tp.kind === 'house') && !seenHouse(s)) return false;
    if (!seenHouse(s) && !firstDayFits(tp)) return false;
    // DAY1 は棟が決まった後も「昨日」は無い。会ったその日に「君らしくない」とも言わない（2026-12-25 通し）
    if (s.day < 2 && /昨日|昨夜|昨晩|君らしくな|毎日見て|いつも出口/.test(topicText(tp))) return false;
    // DAY1 はまだ館で夜を越していない：メインマッチの後も、前の日・前の夜の話はしない（2026-12-19 本人）
    if (s.day < 2 && PAST_NIGHT.test(topicText(tp))) return false;
    if (w.meal && !hadMeal(s)) return false;
    if (w.pm && !prisonAhead(s)) return false;
    if (w.wing && w.wing !== wing) return false;
    // 初めて奈落棟を見た驚きは、初めて来た日の奈落マッチの前だけ（一晩過ごした翌日の昼に「番組で見たまんまだ」と言っていた。2026-12-25 通し）
    if (tp.id === 'h_pr1' && FIRST_PIT.test(topicText(tp)) && (!prisonAhead(s) || s.history.some((d) => d.prisonRanking?.includes(npc)))) return false;
    // 奈落マッチを控えた奈落棟では、「負けた日は寝るのが一番」「飲み物を取ってくる」と慰めない（この後に勝負がある。2026-12-25 通し）
    // 決勝の相手が、前夜に「応援してます」と慰めに来ない（2026-12-25 通し）
    if (tp.id === 'hero_bad' && aliveIds(s).length <= 2) return false;
    if (tp.id === 'hero_bad' && wing === 'prison' && prisonAhead(s) && REST_TALK.test(topicText(tp))) return false;
    if (w.late !== undefined && w.late !== s.day >= 4) return false;
    if (w.minDay && s.day < w.minDay) return false;
    if (w.slept && !(sleptLiving(s, npc) && sleptLiving(s, 'hero'))) return false;
    if (w.with && !s.actors[w.with as CharId]?.alive) return false;
    // 双子がそばにいる話は、2 人が同じ棟にいる間だけ
    if (w.with && twinOf(npc) === w.with && twinGap(s)) return false;
    return tierOk(s, npc, tp.tier);
  };
  const ofKind = (k: Kind) => all.filter((tp) => tp.kind === k && fits(tp));

  // 初対面の「組もう」の声かけ（アレン・ユリア）は 2026-12-17 本人の決定で外した。組むのはインサイトの中で、ほかの人と同じ形だけ
  // 0') 奈落マッチの票読み（マレーネ。2026-12-09 本人 M2）：クラウン・マッチの後〜奈落マッチの前に、今夜いちばん危ない人を読む。外れることもある
  // 1日に1人だけ（奈落棟の3人が順に「今夜は○○が一番危ない。自分も人の事は言えない」と言いに来た。12-25 の通し）
  if (prisonAhead(s) && fresh('d:vote') && !m.daily.some((k) => k.startsWith('d:vote:') && k.endsWith(`:${s.day}`))) {
    const tp = ofKind('vote')[0];
    const pool = aliveIds(s).filter((x) => x !== 'hero' && x !== npc && s.actors[x].house === 'prison');
    if (tp && pool.length >= 2) {
      // 周りからの好意が薄い人ほど危ないと読む（本当の結果は競技しだい）
      const warmth = (x: CharId) => aliveIds(s).filter((y) => y !== x && y !== 'hero').reduce((a, y) => a + rel(s, y as NpcId, x).like, 0) + Rng.derive(s.seed, `vote:${npc}:${s.day}:${x}`).next() * 40;
      const who = [...pool].sort((a, b) => warmth(a) - warmth(b) || a.localeCompare(b))[0];
      return out(tp, 'd:vote', { who: shortName(s, who) });
    }
  }
  // 1) 主人公が当事者の噂：「何してたの？」（友好度の段階で言い方が変わる。2026-12-05 本人）
  const sg = heroSighting(s, npc);
  if (sg && fresh('d:probe')) {
    const band = f >= FRIEND.tier.close ? 3 : f >= FRIEND.tier.open ? 2 : f >= FRIEND.tier.known ? 1 : 0;
    const tp = ofKind('probe').filter((x) => (x.tier ?? 0) <= f).sort((a, b) => (b.tier ?? 0) - (a.tier ?? 0))[0];
    if (tp) {
      if (!dry) s.flags[`probe:${npc}:${sg.info.id}`] = true;
      return out(tp, 'd:probe', { who: shortName(s, sg.other), where: sg.heroHost ? `${me}の部屋` : `${shortName(s, sg.other)}の部屋`, dir: seenGoing(shortName(s, sg.other), me, sg.heroHost) }, undefined, { other: sg.other, info: sg.info.id, tier: band });
    }
  }
  const lm = lastMain(s);
  const day1Morning = s.day === 1;
  // 奈落棟へ行く人数：今日の結果なら今の棟分けから（日によって人数が違う。前は 3 と決め打ちしていた）
  const nPrison = !lm ? 3 : lm.today ? Math.max(1, lm.ranking.filter((x) => s.actors[x]?.house === 'prison').length) : lm.prison.length || 3;
  // 2) 主人公の成績（直近の競技で上位・下位）
  // 同じ競技の話は 1 回だけ（その日の夕方に言われた言葉を、翌朝もう一度そのまま言われていた。2026-12-24）
  if (lm && fresh('d:hero') && !m.used.includes(`${npc}:hero${lm.day}`)) {
    const hr = resultOf(lm.ranking, 'hero', nPrison);
    // これから同じ奈落マッチに出る2人の間では「負けた日は寝るのが一番」と慰めない（12-25 通し）
    const samePit = hr === 'bad' && prisonAhead(s) && s.actors.hero.house === 'prison' && s.actors[npc].house === 'prison';
    if (hr !== 'mid') {
      const tp = ofKind('hero').find((x) => x.when?.hero === hr && !(samePit && /寝/.test(topicText(x))));
      if (tp && !dry) m.used.push(`${npc}:hero${lm.day}`);
      if (tp) return out(tp, 'd:hero', { match: MATCH_NAME(lm.id), when: lm.today ? '今日' : '昨日' });
    }
  }
  // 3) 直近の競技（その人の結果ごと。競技ごとの一言を足す）
  if (lm && fresh(`d:recap${lm.day}`) && !m.used.includes(`${npc}:recap${lm.day}`)) {
    // 奈落マッチを越えた人（その夜と翌朝、まだ奈落棟にいる）は「越えた」の話。「今夜の試合で取り返す」（bad）は奈落マッチの前だけ。
    const survived = lm.today ? !!s.today.prisonRanking?.includes(npc) : lm.prison.includes(npc);
    const res: string = survived ? 'prison' : resultOf(lm.ranking, npc, nPrison);
    // 下位だったが救いの鍵で助けられた人：負けの話は奈落棟が前提、真ん中の話は順位に合わない（7人中6位で「6位。……真ん中」。2026-12-25 通し）。順位の話はしない
    const saved = res === 'bad' && s.actors[npc].house !== 'prison';
    const found = saved ? undefined : ofKind('recap').find((x) => x.when?.res === res) ?? ofKind('recap').find((x) => x.when?.res === 'mid');
    // 残り2人になったら、奈落マッチはもう無い：「次は上で会おう」と受ける返事を出さない（決勝の朝に言っていた。2026-12-25 通し）
    const tp = found && survived && aliveIds(s).length <= 2 ? { ...found, replies: found.replies.filter((r) => r.id !== 'rc_next') } : found;
    if (tp && lm.ranking.includes(npc)) {
      if (!dry) m.used.push(`${npc}:recap${lm.day}`);
      // 順位の話（最初の 1 文）の続きは、その試合で本当に起きた事の感想（core/matchTalk.ts）。感想の無い競技は今までの文
      const im = recapImpression(s, npc, res, dry);
      const said: Topic = im ? { ...tp, lines: [tp.lines[0], ...im] } : tp;
      return out(said, `d:recap${lm.day}`, { match: MATCH_NAME(lm.id), when: lm.today ? '今日' : '昨日', rank: String(lm.ranking.indexOf(npc) + 1) }, im ? undefined : nd.flavor?.[lm.id]);
    }
  }
  // 4) 去った人（昨日の脱落者。好きだった人なら別の言い方）
  // 今夜また一人去った後は、前の日の人の話をしない（エミリーが去った夜に「ロザリーさん、いなくなりましたね」と言っていた。2026-12-25 通し）
  // 今日のクラウン・マッチの後も同じ（夕方になって「◯◯が脱落か」と、いま聞いたように話していた）
  const gone = s.today.prisonRanking?.length || s.today.mainRanking?.length ? undefined : s.history.find((h) => h.day === s.day - 1)?.eliminated.find((g) => g !== 'hero' && g !== npc);
  if (gone && !day1Morning && fresh('d:gone') && !m.used.includes(`${npc}:gone:${gone}`)) {
    const liked = rel(s, npc, gone).like >= 35, said = `${npc}:goneSay:${liked}`;
    const tp = ofKind('gone').find((x) => x.when?.like === (liked ? 'like' : 'wary')) ?? ofKind('gone')[0];
    // 言い方は人ごとに 1 つずつなので、同じ大会で同じ文をくり返さない（2026-12-24 ロザリーが二日続けて同じ感想を言っていた）
    if (tp && !m.used.includes(said)) {
      if (!dry) m.used.push(`${npc}:gone:${gone}`, said);
      return out(tp, 'd:gone', { gone: shortName(s, gone) });
    }
  }
  // 5) 明日の予想（何が来るか分からない。人数が減るほど言うことが変わる）。夜と午後だけ
  if (time !== 'morning' && fresh('d:next') && s.today.mainRanking?.length) {
    const left = aliveIds(s).length;
    const tp = ofKind('next')[0];
    if (tp) return out(tp, 'd:next', { day: String(s.day + 1), n: String(left) });
  }
  // 6) ほかの人の話（同じ棟にいる人。好き・警戒で分ける）。1 日 1 回
  if (fresh('d:gossip') && !day1Morning) {
    const rng = Rng.derive(s.seed, `achat:${npc}:${s.day}`);
    const others = aliveIds(s).filter((x) => x !== 'hero' && x !== npc && (s.actors[x].house === 'prison') === (s.actors[npc].house === 'prison')).sort();
    const liked = others.filter((x) => rel(s, npc, x).like >= 45 || allied(s, npc, x));
    const wary = others.filter((x) => rel(s, npc, x).wary >= 45 || rel(s, npc, x).hostility >= 30 || rel(s, npc, x).threat >= 50);
    const pool: [string, CharId][] = [...liked.map((x) => ['like', x] as [string, CharId]), ...wary.filter((x) => !liked.includes(x)).map((x) => ['wary', x] as [string, CharId])];
    if (pool.length) {
      const [k, who] = rng.pick(pool);
      const tp = ofKind('gossip').find((x) => x.when?.like === k);
      if (tp) return out(tp, 'd:gossip', { who: shortName(s, who) });
    }
  }
  // 7) 館の暮らし・身の上の話（大会で 1 回ずつ。仲の段階が低い物から）
  const unused = [...ofKind('house'), ...ofKind('self')].filter((tp) => !m.used.includes(`${npc}:${tp.id}`));
  if (!unused.length) return null;
  const rng = Rng.derive(s.seed, `achatSelf:${npc}:${s.day}:${m.used.length}`);
  const low = Math.min(...unused.map((x) => x.tier ?? 0));
  // 場所や時間に合う館の話を先に。無ければ、いちばん低い段の身の上の話から選ぶ
  const house = unused.filter((x) => x.kind === 'house');
  const pick = house.length ? rng.pick(house) : rng.pick(unused.filter((x) => (x.tier ?? 0) === low));
  return out(pick, pick.id);
}

/** 見かけた時の様子（「{dir}のを見た」に入る）。英語は相手に向かって言うので、主人公は you になる */
const seenGoing = (other: string, me: string, heroHost: boolean): string => {
  if (getLang() !== 'ja') return lineText(heroHost ? '{who}があなたの部屋に入っていく' : 'あなたが{who}の部屋に入っていく').replace('{who}', other);
  return heroHost ? `${other}が${me}の部屋に入っていく` : `${me}が${other}の部屋に入っていく`;
};

/** 返事のラベル（共通の返事は replies の表から） */
export const replyLabel = (r: Reply): string => r.label ?? D.replies[r.id] ?? r.id;

/** 台詞の差し込み。日本語以外では、差し込む言葉（今日・昨日・競技名）も訳し、順位は 1st・2nd の形にする */
export function fillChat(text: string, vars: Record<string, string>, npc?: NpcId): string {
  // 主人公の性別で言い方を変える台詞（男の主人公へのランスの口説き調など。npc/heroAlt.ts）
  const said = heroAlt(text);
  return fillNames((npc && getLang() === 'ja' ? chanSlot(npc, said) : said).replace(/\{(\w+)\}/g, (all, k: string) => slotWord(k, vars[k]) ?? all));
}
const slotWord = (k: string, v: string | undefined): string | undefined => (v === undefined || getLang() === 'ja' ? v : k === 'rank' ? rankWord(Number(v)) : lineText(v));

/** その人の一人称（台詞の点検用） */
export const firstPerson = (npc: NpcId): string => (['npc_06_kiryu', 'npc_07_tachibana', 'npc_08_dojima', 'npc_10_kujo', 'npc_17_allen', 'npc_18_lance', 'npc_25_rex', 'npc_23_sebastian'].includes(npc) ? '俺' : npc === 'npc_19_celine' ? 'わたし' : npc === 'npc_24_watt' ? '僕' : '私');

/** 話題が開くまでの残り（点検・開発者メニュー用）：その人の話題の数と、使った数 */
export function topicStock(s: GameState, npc: NpcId): { total: number; used: number } {
  const nd = D.npcs[npc];
  const m = memOf(s);
  return { total: nd?.topics.length ?? 0, used: m.used.filter((u) => u.startsWith(`${npc}:`)).length };
}

/** 真同盟・同盟の相手か（話の踏み込み方に使う） */
export const closeAlly = (s: GameState, npc: NpcId): boolean => isTrueAlly(s, npc) || !!allied(s, npc, 'hero');
export const npcName = (npc: NpcId): string => NPC_BY_ID[npc]?.short ?? npc;
