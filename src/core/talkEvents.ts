/**
 * 会話イベント（2026-12-04 本人の依頼。スレッド「会話イベントを点検して増やす」、設計は共有フォルダ talk_events_1204/）。
 * NPC が自分から主人公に近づいて、ほかの人のことで話を持ちかける。選んだ結果は友好度だけでなく、
 * 翌日の組む相手（緩い約束・NPC どうしの信頼）、狙う相手（敵意）、噂、頼まれごとに残る。
 *
 * - 型：打算（ランキング・メダル。calc）／評判（rep）／頼みごと（ask）／特殊条件（special）。
 * - 段：打算は誰とでも、評判・頼みごとは主人公との友好度 TALK.friendStage から（本人の決め：打算 → 友情 → 異性）。
 * - 1 日 1 つ（その日の出来事は朝に 1 回だけ選ぶ）。同じ人の同じ出来事は大会で 1 回。噂が本人に届いた時は、それを先に。
 * - 相手（{target}）は、その日の順位・メダル・NPC どうしの関係から選ぶ。主人公への補正は無い。
 * - 頼まれごと（errand）は、相手に話しかけた時に始まる場面（知らせる・探る・間に入る・話してみる・一緒に声をかける）。
 * 画面と流れは app/talkEvents.ts、台詞は data/talk_events.json。
 */
import { noteOutcome, noteTalkOutcome } from './afterEvents';
import { heroAlt } from '../npc/heroAlt';
import data from '../data/talk_events.json';
import { HIDDEN, NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { ME, SPEECH_STYLE, YOU } from '../npc/speech';
import { personaOne, personaText } from '../npc/persona';
import { Rng } from './rng';
import { FRIEND, addFriend, addRespect, friendOf, isTrueAlly, pieceGiftGain } from './friendship';
import { dropLover, isLover, loverType, worryHeard, worrySolved } from './lover';
import { heroHonestNpc, rivalDay } from './rival';
import { DATING, clashFor, dateAskFor, datingDaily, datingStore, endDating, isDevoted, startDating } from './dating';
import { addInfo, adjustRel, aliveNpcs, allied, learn, matchAhead, noTeam, pledged, rel, shortName, transfer, markTell } from './state';
import { LIFE, canGift, giveItem, lifeFriend, lifeOf, tasteOf } from './life';
import { aloneToday, makePledge, metAfterAbyss } from './aftermath';
import { allianceOf, alliances } from './bonds';
import { sameWingLastNight } from './lastNight';
import { heroWing, pairTime, scenesOf, wingNpcs } from './lifeScenes';
import { birthdayPlanToday, birthdayReplan } from './birthday';
import type { GameState } from './types';
import { ARROW } from './arrowNight';
import { clockMinutes } from './clock';
import { callS } from '../npc/lineCtx';
import { lineText } from '../i18n/data';

/** 調整値（仮の値） */
export const TALK = {
  /** 評判・頼みごとの段に入る友好度（主人公との） */
  friendStage: 25,
  /** 1 日の会話イベント（噂が本人に届いた時は別に 1 つ） */
  perDay: 1,
  /** 噂が本人に届く見込み（1 日ごと）。言われた人が言い出した人と仲がいいほど、言い出した人が策士なほど上がる */
  rumorBase: 0.2,
  /** かばったことが本人に伝わる見込み */
  defendReach: 0.5,
  /** 「乗ったふり」がばれる見込み */
  tipLeak: 0.35,
  /** 下位とみなす順位（人数に対する割合） */
  lowHalf: 0.5,
  /** 主人公を落とそうとする派閥の人数の上限 */
  factionMax: 3,
  /** 最下位の夜：声をかけてくる人の、主人公との友好度 */
  lowestFriend: 20,
  /** 最下位の主人公に声をかける人の友好度 */
  heroLowFriend: 15,
  /** 奈落から戻った人が、助けを期待していた友好度 */
  prisonBackFriend: 20,
  /** 三角関係：取られた気がする相手との仲／その相手と主人公の友好度 */
  triangleLike: 35,
  triangleFriend: 35,
  /** 二人きりの夜が起きる見込み（夜ごと） */
  aloneChance: 0.5,
  /** 二人きりの夜：同盟を打ち明ける友好度 */
  aloneAlly: 50,
  /** 異性の段に入る友好度（早い段から入る人は loveEarly） */
  loveStage: 50,
  loveEarly: 15,
  /** 気になる相手とみなす好意 */
  crushLike: 25,
};

/** いきなり異性の段から入れる人（ロザリー・ココ・リチャード。2026-12-04 本人OK） */
const LOVE_EARLY = new Set<string>(['npc_11_kisaragi', 'npc_03_kurose', 'npc_04_mido', 'npc_18_lance', 'npc_19_celine']);
const genderOfNpc = (id: CharId): 'm' | 'f' | undefined => (id === 'hero' ? undefined : NPC_BY_ID[id as NpcId]?.gender);

export type Line = { s: string; t: string; e?: string };
type Row = [string, string, string, string, string];
interface EvChoice { id: string; label: string; cond?: string }
interface EvDef {
  type: 'calc' | 'rep' | 'ask' | 'special' | 'love' | 'job'; stage: 'calc' | 'friend' | 'love'; title: string; q: string; choices: EvChoice[];
  lines?: Partial<Record<NpcId, Record<string, string | string[]>>>;
  tone?: Record<string, Row | Row[]>;
  /** 職業の出来事：主人公の職業、持ちかける人（先頭が本命）、選んだ時の結果 */
  job?: string; by?: NpcId[]; fx?: Partial<Record<NpcId, Record<string, JobFx>>>;
}
/** 職業の出来事の結果（その人 → 主人公）。data/talk_events.json の fx */
interface JobFx {
  friend?: number; respect?: number; trust?: number; like?: number; wary?: number; hostility?: number;
  /** 明日組む約束（中身） */
  pledge?: string;
  /** 同じ棟のほかの人の好意／警戒 */
  wing?: number; wingWary?: number;
  /** その人（同じ棟にいれば）の主人公への好意 */
  rival?: [NpcId, number];
  /** 話し手の知っている同盟を聞く */
  secret?: boolean;
  /** 今の 2 位（主人公でなければ）に気をつけろ、という手がかり */
  warn2?: boolean;
  /** メダルを 1 枚貸す（翌日、返しに来るかは人しだい） */
  lend?: boolean;
  e?: string;
}
const DATA = data as unknown as { events: Record<string, EvDef>; errand: Record<string, string | Row> };
export const TALK_EVENTS = DATA.events;

const STYLE_INDEX: Record<string, number> = { casual: 0, polite: 1, stern: 2, lady: 3, elder: 4 };
/** 口調の型の行の {I} は、その人の一人称（npc/speech.ts の ME。2026-12-18 レックス＝俺・ワット＝僕・セリーヌ＝わたしが抜けていた） */
const toneOf = (row: Row, npc: CharId): string => (row[STYLE_INDEX[SPEECH_STYLE[npc] ?? 'casual'] ?? 0] || row[0])
  .replace(/\{I\}/g, ME(npc)).replace(/\{you\}/g, YOU[npc] ?? 'あなた');

export interface TalkPlan {
  day: number; id: string; npc: NpcId; target?: CharId; target2?: CharId; third?: NpcId;
  /** 噂が本人に届いた時：言い出した人と、噂の種類 */
  teller?: NpcId; rumorKind?: Rumor['kind'];
  /** 奈落から戻った人：主人公がその日救いの鍵を持っていたか／二人きりの夜：打ち明ける中身 */
  medal?: boolean; reveal?: 'wary' | 'plan' | 'ally' | 'none'; infoId?: string;
  done?: boolean;
}
export interface Errand {
  kind: 'tip' | 'probe' | 'betray' | 'mediate' | 'meet' | 'helped' | 'report' | 'defendHeard' | 'repay' | 'loveProbe' | 'loveReport';
  from: NpcId; target: NpcId; day: number;
  /** 探った結果（report の時） */
  ok?: boolean;
}
export interface Rumor { about: NpcId; teller: NpcId; kind: 'badmouth' | 'agree' | 'defend'; day: number; reached?: boolean }
/** 狙う話（派閥の種）。by が target を落とそうとしている */
export interface Aim { by: CharId[]; target: CharId; day: number }
/** 主人公が知っている、主人公を敵視している人（sure：自分で確かめた／聞いただけ） */
export interface Foe { npc: NpcId; day: number; sure: boolean; from: CharId | 'self' }

export interface TalkState {
  plan?: TalkPlan;
  /** 済んだ出来事（`出来事:人`） */
  done: string[];
  errands: Errand[];
  rumors: Rumor[];
  /** 「信用していいと思う」と言った相手（後で裏切られると、主人公の信用が下がる） */
  vouch: { speaker: NpcId; target: CharId; day: number }[];
  aims: Aim[];
  foes: Foe[];
  /** 「様子を見たい」：翌日もう一度だけ */
  again?: { npc: NpcId; id: string; day: number };
  /** 二人きりの夜（昼の出来事とは別に、夜ごとに 1 つ） */
  night?: TalkPlan;
}

export function talkOf(s: GameState): TalkState {
  const l = lifeOf(s) as ReturnType<typeof lifeOf> & { talk?: TalkState };
  l.talk ??= { done: [], errands: [], rumors: [], vouch: [], aims: [], foes: [] };
  const t = l.talk;
  t.done ??= []; t.errands ??= []; t.rumors ??= []; t.vouch ??= []; t.aims ??= []; t.foes ??= [];
  return t;
}

// ---------------- 台詞 ----------------

/** その人の台詞（lines に無ければ 5 つの口調の型）。配列は複数行 */
export function evLines(id: string, npc: NpcId, key: string): string[] {
  const ev = DATA.events[id];
  // その人の行：data/persona/<id>.json の talk（`<イベント>.<鍵>`）→ このファイルの lines → 口調の型
  const own = personaText(npc, 'talk', `${id}.${key}`) ?? ev?.lines?.[npc]?.[key];
  if (own !== undefined) return (Array.isArray(own) ? own : [own]).map((t) => t.replace(/\{I\}/g, ME(npc)).replace(/\{you\}/g, YOU[npc] ?? 'あなた'));
  const tone = ev?.tone?.[key];
  if (!tone) return [];
  const rows = (Array.isArray(tone[0]) ? tone : [tone]) as Row[];
  return rows.map((r) => toneOf(r, npc));
}
export function errandLine(key: string, npc: CharId): string {
  const v = DATA.errand[key];
  if (!v) return '';
  const own = typeof v === 'string' ? undefined : personaOne(npc, 'talk', `errand.${key}`);
  if (own !== undefined) return own.replace(/\{I\}/g, ME(npc)).replace(/\{you\}/g, YOU[npc] ?? 'あなた');
  return typeof v === 'string' ? v : toneOf(v as Row, npc);
}

/**
 * 朝に起きた会話イベントでは、「明日」を「今日」にする。台詞は「次のクラウン・マッチ」の話で、夜に話す前提で書いてあるが、
 * その日の出来事は朝に決まる事が多く、昼に競技があるのに「明日、組もう」と言っていた（2026-12-24 DAY8 の朝）。
 * 「明日の朝、もう一回聞く」は「後で」に、返すのが次の日と決まっている貸し借りと「明日も」「明日から」はそのまま
 */
export function dayWord(s: GameState, text: string): string {
  if (!matchAhead(s) || !text.includes('明日')) return text;
  return text.split(/(?<=[。！？\n])/).map((x) => (/返す/.test(x) ? x : x.replace(/明日の朝に?/g, '後で').replace(/明日(?!も|から)/g, '今日'))).join('');
}

/** {target} などを名前に置き換える */
export function fillTalk(s: GameState, text: string, p: Partial<TalkPlan> & { speaker?: CharId; a?: CharId; b?: CharId; foes?: string }): string {
  const nm = (id?: CharId) => (id ? (id === 'hero' ? s.hero.name : shortName(s, id)) : '');
  // もう奈落棟にいる人は「次で奈落棟かも」と言わない（12-25 通し）
  if (p.id === 'spec_lowest' && p.npc && s.actors[p.npc]?.house === 'prison') text = text.replace(/奈落棟/g, '脱落');
  // 「昨日だいぶへこんでたろ」は、朝に話す時の文。今日の競技の後なら「さっき」（DAY1 の昼に「昨日」と言っていた。12-25 通し）
  if (p.id === 'calc_low' && s.today.mainRanking?.length) text = text.replace(/昨日/g, 'さっき');
  return heroAlt(dayWord(s, text))
    .replace(/\{target\}/g, nm(p.target)).replace(/\{target2\}/g, nm(p.target2)).replace(/\{third\}/g, nm(p.third))
    .replace(/\{teller\}/g, nm(p.teller)).replace(/\{speaker\}/g, nm(p.speaker ?? p.npc)).replace(/\{a\}/g, nm(p.a)).replace(/\{b\}/g, nm(p.b))
    .replace(/\{foes\}/g, p.foes ?? '');
}

// ---------------- 順位とメダル ----------------

/** 直近のクラウン・マッチの順位（今日の結果、無ければ前の日）。生きている人だけ */
const rawRanking = (s: GameState): CharId[] => (s.today.mainRanking?.length ? s.today.mainRanking : [...s.history].reverse().find((h) => h.mainRanking.length)?.mainRanking ?? []);
export function latestRanking(s: GameState): CharId[] {
  return rawRanking(s).filter((id) => s.actors[id]?.alive);
}
export const rankOf = (s: GameState, id: CharId): number => { const i = latestRanking(s).indexOf(id); return i < 0 ? 99 : i; };

// ---------------- 起きる条件 ----------------

const per = (id: CharId) => NPC_BY_ID[id as NpcId]?.personality;
/** 裏の性格（1〜10） */
const hid = (id: CharId) => HIDDEN[id];
const sameWing = (s: GameState, a: CharId, b: CharId) => (s.actors[a]?.house === 'prison') === (s.actors[b]?.house === 'prison');

export interface TalkCand { id: string; npc: NpcId; target?: CharId; target2?: CharId; third?: NpcId; w: number }

/** その人がその出来事を持ちかけられるか（相手も決める）。無理なら null */
export function candidateFor(s: GameState, id: string, npc: NpcId): TalkCand | null {
  const ev = DATA.events[id];
  if (!ev || ev.type === 'special' || ev.type === 'job') return null;
  const T = talkOf(s);
  if (T.done.includes(`${id}:${npc}`)) return null;
  const hasLines = !!ev.lines?.[npc] || !!ev.tone;
  if (!hasLines) return null;
  if (ev.stage === 'friend' && friendOf(s, npc) < TALK.friendStage) return null;
  // 異性の段：打算・友情の出来事を 1 つ済ませ、友好度 TALK.loveStage から。ロザリー・ココ・リチャードは早い段から（本人の決め）
  if (ev.stage === 'love') {
    const early = LOVE_EARLY.has(npc);
    if (friendOf(s, npc) < (early ? TALK.loveEarly : TALK.loveStage)) return null;
    if (!early && !T.done.some((k) => k.endsWith(`:${npc}`) && !k.startsWith('love_') && !k.startsWith('spec_alone'))) return null;
  }
  const others = wingNpcs(s).filter((x) => x !== npc && sameWing(s, x, npc));
  const rk = latestRanking(s);
  const n = rk.length;
  const heroTop = n > 0 && rk[0] === 'hero';
  const like = (x: CharId) => rel(s, npc, x).like;
  // 奈落マッチの前の奈落棟では、「明日、組もう・狙おう・助けよう」の話を持ちかけない：今夜この中のだれかが消えるのに合わない
  if (['calc_top', 'calc_join', 'calc_low', 'calc_pact'].includes(id) && s.actors.hero.house === 'prison' && (s.phase === 'house' || s.phase === 'gatherPrison')) return null;
  switch (id) {
    case 'calc_top': {
      if (!n || heroTop) return null;
      const target = rk.find((x) => x !== npc && x !== 'hero' && others.includes(x as NpcId));
      // 「このまま一人に走られたら」は、上にいる人の話。奈落棟では、同じ棟の中の一番が11位の人でも言っていた（2026-12-25 通し）
      if (target && rk.indexOf(target) >= Math.max(3, Math.ceil(rk.length / 2))) return null;
      // 主人公の恋人・真同盟の相手を落とす話は、主人公には持ちかけない（2026-12-24）
      if (!target || isTrueAlly(s, target) || allied(s, npc, target) || like(target) >= 40) return null;
      const hr = rk.indexOf('hero');
      const target2 = hr >= 0 && hr <= 2 ? rk.find((x) => x !== npc && x !== 'hero' && x !== target && others.includes(x as NpcId)) : undefined;
      return { id, npc, target, target2, w: 1 + (per(npc)!.ambition - 50) / 50 };
    }
    case 'calc_join': {
      // 主人公が 1 位：組みたい人。乗っかりたい（ついていく・野心）人ほど来る。主人公を落としたい側にいる人は来ない
      if (!heroTop || noTeam(s, npc, 'hero') || pledged(s, npc, 'hero') || allied(s, npc, 'hero')) return null;
      if (T.aims.some((a) => a.target === 'hero' && a.by.includes(npc) && s.day - a.day <= 1)) return null;
      return { id, npc, w: 0.6 + (per(npc)!.followership + per(npc)!.ambition) / 150 };
    }
    case 'calc_warn': {
      // 狙っている人と前の夜に同じ棟にいた人だけが耳にできる（2026-12-25 通し：奈落棟に主人公と2人きりだった人が、館の「今日落とそうという話」を知っていた）
      const aim = T.aims.find((a) => a.target === 'hero' && s.day - a.day <= 1 && !a.by.includes(npc) && a.by.some((b) => b !== 'hero' && s.actors[b]?.alive && sameWingLastNight(s, [npc, b])));
      if (!aim) return null;
      return { id, npc, w: 1.5 };
    }
    case 'calc_low': {
      if (n < 3) return null;
      const target = [...rk].reverse().find((x) => x !== npc && x !== 'hero' && others.includes(x as NpcId));
      if (!target || like(target) < 0) return null;
      return { id, npc, target, w: 1 };
    }
    case 'calc_pact': {
      if (n < 4) return null;
      // ちょうど真ん中の人は入れない（2026-12-25 通し：7人中4位の人が「俺ら、下の方に並んでた」の後で「真ん中」と言った）
      const low = (x: CharId) => rk.indexOf(x) >= Math.ceil(n * TALK.lowHalf);
      if (!low('hero') || !low(npc) || Math.abs(rk.indexOf('hero') - rk.indexOf(npc)) > 2) return null;
      if (pledged(s, npc, 'hero') || allied(s, npc, 'hero')) return null;
      const third = others.find((x) => low(x) && rel(s, npc, x).like >= 0 && !allied(s, 'hero', x));
      return { id, npc, third, w: 1.2 };
    }
    case 'rep_praise': {
      const target = [...others].sort((a, b) => like(b) - like(a))[0];
      if (!target || like(target) < 20) return null;
      return { id, npc, target, w: 1 };
    }
    case 'rep_gripe': {
      const target = [...others].sort((a, b) => (like(a) - rel(s, npc, a).hostility) - (like(b) - rel(s, npc, b).hostility))[0];
      if (!target || (like(target) > -5 && rel(s, npc, target).hostility < 15)) return null;
      return { id, npc, target, w: 1 };
    }
    case 'rep_ask': {
      const cand = others.filter((x) => { const r = rel(s, npc, x); return r.trust >= 30 && r.trust <= 65 && r.like >= 0 && !allied(s, npc, x); });
      if (!cand.length) return null;
      const target = Rng.derive(s.seed, `talkAsk:${s.day}:${npc}`).pick(cand.sort());
      return { id, npc, target, w: 1 };
    }
    case 'ask_probe': {
      const target = [...others].sort((a, b) => rel(s, npc, b).wary - rel(s, npc, a).wary)[0];
      if (!target || rel(s, npc, target).wary < 15) return null;
      return { id, npc, target, w: 1 };
    }
    case 'love_crush': {
      // 恋人、主人公が気持ちを伝えた相手、主人公と仲の良い恋人候補は、ほかの人への恋の相談をしない（2026-12-24）
      if (isLover(s, npc) || worryHeard(s, npc) || worrySolved(s, npc) || (loverType(s, npc) && friendOf(s, npc) >= FRIEND.tier.close)) return null;
      // 気になっている異性（同じ棟）。いなければ起きない
      const g = genderOfNpc(npc);
      const target = [...others].filter((x) => genderOfNpc(x) && genderOfNpc(x) !== g && like(x) >= TALK.crushLike && !allied(s, npc, x) && !isLover(s, x))
        .sort((a, b) => like(b) - like(a) || a.localeCompare(b))[0];
      if (!target) return null;
      return { id, npc, target, w: 1.2 };
    }
    case 'ask_pester': {
      const target = others.find((x) => rel(s, x, npc).like - like(x) >= 15);
      if (!target) return null;
      return { id, npc, target, w: 1 };
    }
  }
  return null;
}

/** 選択肢の出る条件 */
export function choiceOk(s: GameState, p: TalkPlan, c: EvChoice): boolean {
  switch (c.cond) {
    case 'heroTop': return !!p.target2;
    case 'third': return !!p.third;
    case 'secret': return !!secretOf(s, p.npc);
    case 'agree': return p.rumorKind === 'agree';
    // 「こっちは候補に入ってないの？」：主人公が異性で、その人の台詞がある時だけ
    case 'opposite': return genderOfNpc(p.npc) !== s.hero.gender && evLines(p.id, p.npc, 'me').length > 0;
    case 'pieces': return s.actors.hero.pieces >= 1;
    case 'noPieces': return s.actors.hero.pieces < 1;
    case 'gift': return canGift(s, p.npc);
    default: return true;
  }
}
export function choicesOf(s: GameState, p: TalkPlan): EvChoice[] {
  return (DATA.events[p.id]?.choices ?? []).filter((c) => choiceOk(s, p, c));
}

/** 話し手が知っていて、主人公が知らない同盟（取引の材料） */
export function secretOf(s: GameState, npc: NpcId): { infoId: string; a: CharId; b: CharId } | null {
  for (const al of alliances(s)) {
    if (al.endedDay !== undefined || !al.infoId || al.members.includes('hero')) continue;
    if (!s.actors[npc].knows[al.infoId] && !al.members.includes(npc)) continue;
    if (s.actors.hero.knows[al.infoId]) continue;
    const live = al.members.filter((m) => s.actors[m]?.alive);
    if (live.length < 2) continue;
    return { infoId: al.infoId, a: live[0], b: live[1] };
  }
  return null;
}

// ---------------- 1 日の出来事を選ぶ ----------------

/**
 * その日の会話イベント（まだ決めていなければ決める）。噂が本人に届いた人がいればそれを先に。
 * 主人公と同じ棟の自由時間だけ（合流の時間・競技の間・消灯後は無し）
 */
export function todaysTalk(s: GameState): TalkPlan | undefined {
  const T = talkOf(s);
  if (T.plan?.day === s.day) {
    // 決めた後に棟分けで人が入れ替わった（朝に決めて、昼のマッチで話し手や祝われる人が別の棟へ移った）。
    // 別の棟の人のことを持ちかけない：誕生日会は今いる顔ぶれで決め直し、ほかはその日は流す
    const p = T.plan;
    if (!p.done && p.id && pairTime(s)) {
      const here = wingNpcs(s);
      const gone = !here.includes(p.npc) || (p.id === 'birthday' && (!p.target || !here.includes(p.target as NpcId)));
      if (gone) {
        if (p.id === 'birthday' && birthdayReplan(s)) {
          const bd = birthdayPlanToday(s);
          if (bd) return (T.plan = { day: s.day, id: 'birthday', npc: bd.org!, target: bd.who });
        }
        p.done = true;
      }
    }
    return T.plan;
  }
  if (!pairTime(s)) return undefined;
  spreadRumors(s);
  formFactions(s);
  datingDaily(s);
  const here = wingNpcs(s);
  // 噂が届いた人
  const r = T.rumors.find((x) => x.reached && x.kind !== 'defend' && !T.done.includes(`rumor:${x.about}:${x.day}`) && here.includes(x.about));
  if (r) {
    T.plan = { day: s.day, id: 'rumor_reached', npc: r.about, teller: r.teller, rumorKind: r.kind };
    T.done.push(`rumor:${r.about}:${r.day}`);
    return T.plan;
  }
  // サプライズの誕生日会（大会で 1 回。言い出し役が持ちかける。core/birthday.ts）
  const bd = birthdayPlanToday(s);
  if (bd) return (T.plan = { day: s.day, id: 'birthday', npc: bd.org!, target: bd.who });
  // 特殊条件（奈落から戻った人 → 最下位の夜 → 三角関係）
  const sp = specialFor(s);
  if (sp) return (T.plan = sp);
  // 主人公の職業にまつわる出来事（大会で 1 回。決まった人が同じ棟にいる日）
  const jb = jobTalkFor(s);
  if (jb) return (T.plan = jb);
  // 「様子を見たい」と言った人の、もう一度
  if (T.again && T.again.day < s.day && here.includes(T.again.npc)) {
    const c = candidateFor(s, T.again.id, T.again.npc);
    T.again = undefined;
    if (c) return (T.plan = { day: s.day, id: c.id, npc: c.npc, target: c.target, target2: c.target2, third: c.third });
  }
  const cands: TalkCand[] = [];
  for (const npc of here) for (const id of Object.keys(DATA.events)) { const c = candidateFor(s, id, npc); if (c) cands.push(c); }
  if (!cands.length) { T.plan = { day: s.day, id: '', npc: here[0], done: true }; return undefined; }
  const rng = Rng.derive(s.seed, `talk:${s.day}:${heroWing(s)}`);
  const sum = cands.reduce((a, c) => a + Math.max(0.05, c.w), 0);
  let x = rng.next() * sum;
  let pick = cands[0];
  for (const c of cands.sort((a, b) => a.npc.localeCompare(b.npc) || a.id.localeCompare(b.id))) { x -= Math.max(0.05, c.w); if (x <= 0) { pick = c; break; } }
  T.plan = { day: s.day, id: pick.id, npc: pick.npc, target: pick.target, target2: pick.target2, third: pick.third };
  return T.plan;
}

/** 誕生日会の相談は、会の時刻（21:30）の 30 分前まで。「夜、リビングでな」と夜遅くに持ちかけない（2026-12-24） */
const tooLateToAsk = (s: GameState, p: TalkPlan): boolean => p.id === 'birthday' && s.phase === 'night' && clockMinutes(s) > ARROW.from - 30;

/** その人に、まだ話していない会話イベントがあるか（自分から近づいてくる） */
export function talkWants(s: GameState, npc: NpcId): boolean {
  const n = nightTalk(s);
  if (n && !n.done && n.npc === npc && aloneWith(s, npc)) return true;
  const p = todaysTalk(s);
  if (aloneToday(s) === npc) return false;
  return !!p && !p.done && p.npc === npc && !!p.id && !tooLateToAsk(s, p) && pairTime(s) && sameWing(s, npc, 'hero');
}

/** その人に話しかけた時に流す出来事（二人きりの夜が先。周りに人がいれば昼の出来事） */
export function currentTalk(s: GameState, npc: NpcId): TalkPlan | undefined {
  const n = nightTalk(s);
  if (n && !n.done && n.npc === npc && aloneWith(s, npc)) return n;
  const p = todaysTalk(s);
  return p && !p.done && p.npc === npc && p.id && !tooLateToAsk(s, p) ? p : undefined;
}

// ---------------- 特殊条件 ----------------

const yesterday = (s: GameState) => s.history.find((h) => h.day === s.day - 1);

/** 特殊条件の出来事のうち、今日起きる物（優先の高い順に 1 つ）。友情の版だけ（色恋の版は本人の確認待ち） */
export function specialFor(s: GameState): TalkPlan | undefined {
  const T = talkOf(s);
  const here = wingNpcs(s);
  const done = (key: string) => T.done.includes(key);
  // 奈落から戻った人：昨日の奈落マッチを生き残って主人公の棟へ戻った人。主人公は奈落棟にいなかった（助けに来なかった）
  const h = yesterday(s);
  if (h?.prisonRanking.length && !h.prisonRanking.includes('hero')) {
    const saved = new Set((h.rescueDay?.uses ?? []).filter((u) => u.holder === 'hero').map((u) => u.target));
    if (h.rescue?.holder === 'hero' && h.rescue.target) saved.add(h.rescue.target);
    const medal = !!h.rescueDay?.order.includes('hero') || h.rescue?.holder === 'hero';
    // 決勝前夜のように、奈落マッチの後の夜にもう話した人は「戻ってきました」と言い直さない（2026-12-25）
    const back = here.filter((x) => h.prisonRanking.includes(x) && !metAfterAbyss(s, x) && !saved.has(x) && !done(`spec_prisonBack:${x}:${s.day}`)
      && (friendOf(s, x) >= TALK.prisonBackFriend || rel(s, x, 'hero').like >= TALK.prisonBackFriend))
      .sort((a, b) => friendOf(s, b) - friendOf(s, a) || a.localeCompare(b));
    if (back[0]) { T.done.push(`spec_prisonBack:${back[0]}:${s.day}`); return { day: s.day, id: 'spec_prisonBack', npc: back[0], medal }; }
  }
  // 正直な宿敵：裏切られた翌日に、正面から宣言しに来る（アレン・ユリア。core/rival.ts）
  const rv = here.find((x) => heroHonestNpc(x) && (rivalDay(s, x) ?? 99) < s.day && !done(`spec_rival:${x}`));
  if (rv) { T.done.push(`spec_rival:${rv}`); return { day: s.day, id: 'spec_rival', npc: rv }; }
  // 二股の鉢合わせ（主人公が当事者。core/dating.ts）→ 表の付き合いの誘い（ランス 40〜・セリーヌ 50〜）
  const cl = clashFor(s, here);
  if (cl) { cl.done = true; return { day: s.day, id: cl.cheater === 'hero' ? 'spec_clashHero' : 'spec_clash', npc: cl.by, target: cl.target }; }
  const da = dateAskFor(s, here);
  if (da && !done(`spec_date:${da}:${s.day}`)) { T.done.push(`spec_date:${da}:${s.day}`); return { day: s.day, id: 'spec_date', npc: da }; }
  // セリーヌがメダルをねだる（2026-12-09 本人「1 日 1 回ほど」。払う・断る・はぐらかす）と、2 回以上払った後の忠告
  const beg = begFor(s, here, done);
  if (beg) return beg;
  const rk = latestRanking(s);
  const n = rk.length;
  // 奈落マッチを控えた奈落棟では「明日、組もう」の話にしない（DAY9 の昼、今夜1対1で戦う相手に「明日、組もう」と言えた。2026-12-25 通し）
  const pitWait = s.actors.hero.house === 'prison' && (s.phase === 'house' || s.phase === 'gatherPrison');
  if (n >= 4 && !pitWait) {
    const bottom = (x: CharId) => rk.indexOf(x) >= n - 2;
    // 主人公が最下位：手を差し伸べる人（温かい人、または組みやすい相手と見る策士）
    // 「最下位、きついよな」は、本当に最下位だった時だけ（最下位の人が脱落した翌朝、6 人中 5 位の主人公に言っていた。12-25 の通し）
    if (rawRanking(s).at(-1) === 'hero') {
      const helper = here.filter((x) => !done(`spec_heroLow:${x}`) && !bottom(x) && friendOf(s, x) >= TALK.heroLowFriend && !pledged(s, x, 'hero')
        && ((hid(x)?.warmth ?? 5) >= 6 || (hid(x)?.scheming ?? 5) >= 7))
        .sort((a, b) => friendOf(s, b) - friendOf(s, a) || a.localeCompare(b))[0];
      if (helper) return { day: s.day, id: 'spec_heroLow', npc: helper };
    } else if (!bottom('hero')) {
      const low = here.filter((x) => bottom(x) && !done(`spec_lowest:${x}`) && friendOf(s, x) >= TALK.lowestFriend)
        .sort((a, b) => rk.indexOf(b) - rk.indexOf(a))[0];
      if (low) return { day: s.day, id: 'spec_lowest', npc: low };
    }
  }
  // 三角関係（友情の版）：仲のいい相手を、主人公に取られた気がしている
  for (const x of here) {
    if (done(`spec_triangle:${x}`) || friendOf(s, x) >= 50) continue;
    const y = here.filter((z) => z !== x && rel(s, x, z).like >= TALK.triangleLike && friendOf(s, z) >= TALK.triangleFriend && friendOf(s, z) > friendOf(s, x))
      .sort((a, b) => rel(s, x, b).like - rel(s, x, a).like || a.localeCompare(b))[0];
    if (y && Rng.derive(s.seed, `talkTri:${s.day}:${x}`).chance(0.5)) return { day: s.day, id: 'spec_triangle', npc: x, target: y };
  }
  return undefined;
}

/** メダルをねだる人（セリーヌ）と、払いすぎを忠告する人（世話焼き・合理の人）。2026-12-09 本人 */
export const BEG = { by: 'npc_19_celine' as NpcId, warners: ['npc_20_marlene', 'npc_15_helena'] as NpcId[], chance: 0.55, warnAfter: 2 };

/** その人が主人公にねだって受け取ったメダルの枚数（大会を通して） */
export const begGiven = (s: GameState): number => Number(s.flags.begGiven ?? 0);

function begFor(s: GameState, here: NpcId[], done: (k: string) => boolean): TalkPlan | undefined {
  const c = BEG.by;
  if (!here.includes(c) || !s.actors[c]?.alive) return undefined;
  if (begGiven(s) >= BEG.warnAfter && !done('spec_begWarn')) {
    const w = BEG.warners.filter((x) => here.includes(x) && s.actors[x]?.alive).sort((a, b) => friendOf(s, b) - friendOf(s, a) || a.localeCompare(b))[0];
    if (w) { T_done(s, 'spec_begWarn'); return { day: s.day, id: 'spec_begWarn', npc: w, target: c }; }
  }
  if (done(`spec_beg:${s.day}`) || isDevoted(s, c)) return undefined;
  T_done(s, `spec_beg:${s.day}`);
  if (!Rng.derive(s.seed, `beg:${s.day}`).chance(BEG.chance)) return undefined;
  return { day: s.day, id: s.hero.gender === 'f' ? 'spec_begF' : 'spec_beg', npc: c };
}
const T_done = (s: GameState, k: string) => { const T = talkOf(s); if (!T.done.includes(k)) T.done.push(k); };

/**
 * 主人公の職業にまつわる出来事（2026-12-04 本人「一覧どおり全部」の③）。1 職業 1 本、大会で 1 回。
 * 持ちかけるのは決まった人（本命がいなければ 2 人目）。同じ棟で、生きていて、まだ済んでいない時だけ
 */
export function jobTalkFor(s: GameState): TalkPlan | undefined {
  const job = s.flags.heroJob;
  if (typeof job !== 'string') return undefined;
  const id = `job_${job}`;
  const ev = DATA.events[id];
  if (!ev?.by) return undefined;
  const T = talkOf(s);
  if (T.done.some((k) => k.startsWith(`${id}:`))) return undefined;
  const here = wingNpcs(s);
  const npc = ev.by.find((x) => here.includes(x) && s.actors[x]?.alive && ev.lines?.[x]);
  return npc ? { day: s.day, id, npc } : undefined;
}

/** 主人公のいる部屋に、その人のほかに誰もいない */
export function aloneWith(s: GameState, npc: NpcId): boolean {
  const room = s.actors.hero.pos.room;
  return aliveNpcs(s).every((x) => x === npc || s.actors[x].pos.room !== room);
}

/** 二人きりの夜（夜の自由時間に 1 回だけ選ぶ）。打ち明ける中身は主人公との友好度の段で変わる */
export function nightTalk(s: GameState): TalkPlan | undefined {
  const T = talkOf(s);
  if (s.phase !== 'night' || !pairTime(s)) return undefined;
  if (T.night?.day === s.day) return T.night.id ? T.night : undefined;
  const rng = Rng.derive(s.seed, `talkNight:${s.day}:${heroWing(s)}`);
  const stageOf = (x: NpcId) => (friendOf(s, x) >= TALK.aloneAlly ? 'ally' : friendOf(s, x) >= TALK.friendStage ? 'plan' : 'wary');
  const cands = wingNpcs(s).filter((x) => !T.done.includes(`spec_alone:${x}:${stageOf(x)}`) && friendOf(s, x) >= 5).sort();
  if (!cands.length || !rng.chance(TALK.aloneChance)) { T.night = { day: s.day, id: '', npc: cands[0] ?? wingNpcs(s)[0], done: true }; return undefined; }
  const npc = rng.pick(cands);
  const stage = stageOf(npc);
  T.done.push(`spec_alone:${npc}:${stage}`);
  let plan: TalkPlan = { day: s.day, id: 'spec_alone', npc, reveal: 'none' };
  const others = wingNpcs(s).filter((x) => x !== npc);
  if (stage === 'ally') {
    const al = allianceOf(s, npc);
    const mate = al?.members.find((m) => m !== npc && m !== 'hero' && s.actors[m]?.alive);
    if (al?.infoId && mate && !al.members.includes('hero')) plan = { ...plan, reveal: 'ally', target: mate, infoId: al.infoId };
  }
  if (plan.reveal === 'none' && stage !== 'wary') {
    // 明日組むつもりの相手：約束している人、いなければ一番仲のいい人
    const mate = others.find((x) => pledged(s, npc, x)) ?? [...others].sort((a, b) => rel(s, npc, b).like - rel(s, npc, a).like || a.localeCompare(b))[0];
    if (mate && rel(s, npc, mate).like >= 10) plan = { ...plan, reveal: 'plan', target: mate };
  }
  if (plan.reveal === 'none') {
    const w = [...others].sort((a, b) => rel(s, npc, b).wary - rel(s, npc, a).wary || a.localeCompare(b))[0];
    if (w && rel(s, npc, w).wary >= 10) plan = { ...plan, reveal: 'wary', target: w };
  }
  return (T.night = plan);
}

// ---------------- 選んだ結果 ----------------

export interface TalkResult { lines: Line[]; notes: string[] }

const say = (npc: NpcId, text: string, e = 'normal'): Line => ({ s: npc, t: text, e });

/** 選んだ結果を残し、返事の台詞と知らせを返す */
export function applyTalk(s: GameState, p: TalkPlan, choice: string): TalkResult {
  const T = talkOf(s);
  p.done = true;
  if (p.id !== 'rumor_reached' && p.id !== 'spec_prisonBack' && p.id !== 'spec_alone' && !T.done.includes(`${p.id}:${p.npc}`)) T.done.push(`${p.id}:${p.npc}`);
  const n = p.npc;
  const out: TalkResult = { lines: [], notes: [] };
  const reply = (key: string, e = 'normal') => { for (const t of evLines(p.id, n, key)) out.lines.push(say(n, fillTalk(s, t, p), e)); };
  const friend = (d: number, who: NpcId = n) => lifeFriend(s, who, d, `talk:${p.id}:${p.day}:${who}`);
  const pledge = (who: NpcId, note: string) => {
    if (!pledged(s, 'hero', who)) {
      const d = makePledge(s, 'hero', who, note);
      // 朝に交わした約束は、その日の競技から効く
      if (matchAhead(s)) { d.startsDay = s.day; d.untilDay = s.day + 1; }
    }
    out.notes.push(`pledge:${who}`);
  };
  const tg = p.target as NpcId | undefined;
  // 次に話しかけた時の最初の一言（core/afterEvents.ts）
  noteTalkOutcome(s, n, p.id, choice);
  const fx = DATA.events[p.id]?.type === 'job' ? DATA.events[p.id].fx?.[n]?.[choice] : undefined;
  if (fx) {
    reply(choice, fx.e ?? 'normal');
    if (fx.friend) friend(fx.friend);
    if (fx.respect) addRespect(s, n, fx.respect, `talk:${p.id}:${n}`);
    const d = { trust: fx.trust, like: fx.like, wary: fx.wary, hostility: fx.hostility };
    if (Object.values(d).some((v) => v)) adjustRel(s, n, 'hero', Object.fromEntries(Object.entries(d).filter(([, v]) => v)));
    if (fx.pledge) pledge(n, fx.pledge);
    for (const x of wingNpcs(s)) {
      if (x === n) continue;
      if (fx.wing) adjustRel(s, x, 'hero', { like: fx.wing });
      if (fx.wingWary) adjustRel(s, x, 'hero', { wary: fx.wingWary });
    }
    if (fx.rival && wingNpcs(s).includes(fx.rival[0]) && s.actors[fx.rival[0]]?.alive) adjustRel(s, fx.rival[0], 'hero', { like: fx.rival[1] });
    if (fx.secret) {
      const sec = secretOf(s, n);
      if (sec) { learn(s, 'hero', sec.infoId, n, 0.9); markTell(s, n, 'hero', sec.infoId, { secret: true }); out.lines.push({ s: 'narrator', t: fillTalk(s, errandLine('secretNarr', n), { speaker: n, a: sec.a, b: sec.b }) }); }
    }
    if (fx.warn2) {
      const second = latestRanking(s)[1];
      if (second && second !== 'hero' && second !== n) {
        const info = addInfo(s, { kind: 'clue', text: `${shortName(s, n)}の読み：今の 2 位の${shortName(s, second)}が、最初に裏切るかもしれない（DAY ${s.day}）`, truth: true, about: [second], source: n, value: 1, tags: ['job'] });
        learn(s, 'hero', info.id, n, 0.6);
      }
    }
    if (fx.lend && transfer(s, 'hero', n, 1, '貸したメダル')) {
      adjustRel(s, n, 'hero', { debt: 15 });
      T.errands.push({ kind: 'repay', from: n, target: n, day: s.day });
      const info = addInfo(s, { kind: 'fact', text: `DAY ${s.day}：${shortName(s, n)}にメダルを1枚貸した`, truth: true, about: [n, 'hero'], source: 'hero', value: 1, tags: ['loan'] });
      learn(s, 'hero', info.id, 'self', 1);
      out.notes.push(`lend:${n}`);
    }
    return out;
  }
  switch (`${p.id}.${choice}`) {
    // ---- 正直な宿敵 ----
    case 'spec_rival.sorry':
      reply('sorry', 'sad');
      break;
    case 'spec_rival.accept':
      reply('accept', 'smirk');
      addRespect(s, n, 3, `talk:${p.id}:${n}`);
      break;
    case 'spec_rival.silent':
      reply('silent', 'wary');
      break;
    // ---- 表の付き合い・二股の鉢合わせ（core/dating.ts） ----
    case 'spec_date.yes':
      startDating(s, 'hero', n);
      adjustRel(s, n, 'hero', { like: 6, trust: 3 });
      reply('yes', n === 'npc_19_celine' ? 'sp_devil' : 'sp_smitten');
      out.notes.push(`dating:${n}`);
      break;
    case 'spec_date.later':
      datingStore(s).declined[n] = s.day;
      reply('later', 'smirk');
      break;
    case 'spec_date.no':
      datingStore(s).declined[n] = s.day + 2;
      adjustRel(s, n, 'hero', { like: -2 });
      reply('no', 'sad');
      break;
    case 'spec_clash.claim':
      adjustRel(s, n, 'hero', { hostility: 8 });
      reply('claim', 'angry');
      break;
    case 'spec_clash.unaware':
      adjustRel(s, n, 'hero', { hostility: -10 });
      if (tg && tg !== ('hero' as NpcId)) adjustRel(s, n, tg, { like: -5 });
      reply('unaware', 'sad');
      break;
    case 'spec_clash.leave':
      if (tg) endDating(s, 'hero', tg);
      adjustRel(s, n, 'hero', { hostility: -DATING.jealousHostility, like: 5 });
      reply('leave', 'surprise');
      break;
    case 'spec_clashHero.drop':
      if (tg) {
        endDating(s, 'hero', tg);
        if (tg !== ('hero' as NpcId)) adjustRel(s, tg, 'hero', { like: -10 });
        // 相手が恋人なら、恋人も真同盟も終わる（友好度も下がる）。黙って元の仲には戻らない
        if (dropLover(s, tg)) { lifeFriend(s, tg, -40, `clashDrop:${s.day}:${tg}`); out.notes.push(`unlover:${tg}`); }
      }
      adjustRel(s, n, 'hero', { like: 3 });
      reply('drop', 'sad');
      break;
    case 'spec_clashHero.both':
      adjustRel(s, n, 'hero', { like: -10, hostility: 10 });
      reply('both', 'angry');
      break;
    case 'spec_clashHero.fling':
      adjustRel(s, n, 'hero', { hostility: 5 });
      if (tg && tg !== ('hero' as NpcId)) adjustRel(s, tg, 'hero', { like: -12 });
      reply('fling', 'wary');
      break;
    // ---- メダルをねだる（セリーヌ） ----
    case 'spec_beg.give': case 'spec_begF.give':
      if (transfer(s, 'hero', n, 1, 'ねだられて渡したメダル')) {
        s.flags.begGiven = begGiven(s) + 1;
        addFriend(s, 'hero', n, pieceGiftGain(1, s.actors[n].pieces - 1), `begGift:d${s.day}`);
        adjustRel(s, n, 'hero', { like: 4 });
        out.notes.push(`beg:${n}`);
      }
      // 受け取った後は「罠にはめた」顔（メダルを手に、見下ろすずるい笑み。2026-12-10 本人）。女性主人公にはねだり方が違うので、にやり
      reply('give', p.id === 'spec_beg' ? 'ev_medal_trap' : 'smirk');
      break;
    case 'spec_beg.dodge': case 'spec_begF.dodge':
      reply('dodge', 'smirk');
      break;
    case 'spec_beg.refuse': case 'spec_begF.refuse':
      reply('refuse', 'wary');
      adjustRel(s, n, 'hero', { like: -3 });
      addRespect(s, n, 2, `talk:${p.id}:${n}:${s.day}`);
      break;
    case 'spec_beg.empty': case 'spec_begF.empty':
      reply('empty', 'normal');
      adjustRel(s, n, 'hero', { like: -1 });
      break;
    case 'spec_begWarn.listen':
      reply('listen', 'smile');
      friend(2);
      adjustRel(s, n, 'hero', { trust: 3 });
      s.flags.begWarned = s.day;
      break;
    case 'spec_begWarn.defend':
      reply('defend', 'sad');
      adjustRel(s, n, 'hero', { like: -1 });
      break;
    case 'spec_begWarn.ask':
      reply('ask', 'think');
      friend(1);
      break;
    // ---- 1 位を落とそう ----
    case 'calc_top.join': case 'calc_top.tip':
      reply('join', 'smile');
      pledge(n, `${shortName(s, tg!)}を落とす`);
      adjustRel(s, n, tg!, { hostility: 10, threat: 5 });
      adjustRel(s, n, 'hero', { trust: 5 });
      T.aims.push({ by: [n, 'hero'], target: tg!, day: s.day });
      friend(2);
      if (choice === 'tip') T.errands.push({ kind: 'tip', from: n, target: tg!, day: s.day });
      break;
    case 'calc_top.refuse':
      reply('refuse');
      adjustRel(s, n, 'hero', { wary: 3 });
      break;
    case 'calc_top.redirect':
      reply('redirect', 'think');
      adjustRel(s, n, p.target2!, { hostility: 8, threat: 4 });
      T.aims.push({ by: [n], target: p.target2!, day: s.day });
      break;
    // ---- 1 位と組みたい ----
    case 'calc_join.welcome':
      reply('welcome', 'smile'); pledge(n, '1 位と組む'); friend(2);
      break;
    case 'calc_join.cond': {
      reply('cond');
      const sec = secretOf(s, n);
      if (sec) { learn(s, 'hero', sec.infoId, n, 0.9); markTell(s, n, 'hero', sec.infoId, { secret: true }); out.lines.push({ s: 'narrator', t: fillTalk(s, errandLine('secretNarr', n), { speaker: n, a: sec.a, b: sec.b }) }); }
      pledge(n, '1 位と組む');
      break;
    }
    case 'calc_join.solo':
      reply('solo', 'sad');
      adjustRel(s, n, 'hero', { like: -2 });
      // 野心のある人は、断られると落とす側へ回りやすい
      if (per(n)!.ambition >= 60) adjustRel(s, n, 'hero', { threat: 10 });
      break;
    // ---- 狙われている ----
    case 'calc_warn.names': {
      const aim = T.aims.find((a) => a.target === 'hero' && s.day - a.day <= 1 && !a.by.includes(n));
      const foes = (aim?.by ?? []).filter((b): b is NpcId => b !== 'hero' && b !== n && !!s.actors[b]?.alive);
      for (const f of foes) noteFoe(s, f, false, n);
      const names = foes.map((f) => callS(n, shortName(s, f))).join('と') || lineText('誰か');
      for (const t of evLines(p.id, n, 'names')) out.lines.push(say(n, fillTalk(s, t, { ...p, foes: names }), 'wary'));
      friend(2);
      if (foes.length) out.notes.push('foes');
      break;
    }
    case 'calc_warn.gather':
      reply('gather', 'smile'); pledge(n, '主人公の側につく'); friend(3);
      break;
    case 'calc_warn.ignore':
      reply('ignore');
      addRespect(s, n, 2, `talk:warn:${p.day}:${n}`);
      break;
    // ---- 最下位を助けよう ----
    case 'calc_low.help':
      reply('help', 'smile');
      pledge(tg!, `${shortName(s, tg!)}を助ける`);
      adjustRel(s, tg!, 'hero', { debt: 15, like: 5 });
      adjustRel(s, n, 'hero', { trust: 4 });
      friend(3);
      T.errands.push({ kind: 'helped', from: n, target: tg!, day: s.day });
      break;
    case 'calc_low.sell':
      reply('sell', per(n)!.morality >= 60 ? 'sad' : 'normal');
      adjustRel(s, tg!, 'hero', { debt: 15 });
      if ((hid(n)?.warmth ?? 5) >= 6) adjustRel(s, n, 'hero', { like: -3 }); else adjustRel(s, n, 'hero', { trust: 2 });
      break;
    case 'calc_low.pass':
      reply('pass');
      break;
    // ---- 下の方同士で組もう ----
    case 'calc_pact.yes':
      reply('yes', 'smile'); pledge(n, '下位どうしで組む'); friend(2);
      break;
    case 'calc_pact.third':
      reply('third', 'smile'); pledge(n, '下位どうしで組む');
      if (p.third) { pledge(p.third, '下位どうしで組む'); adjustRel(s, n, p.third, { trust: 4, like: 2 }); adjustRel(s, p.third, n, { trust: 4, like: 2 }); }
      friend(2);
      break;
    case 'calc_pact.wait':
      reply('wait');
      T.again = { npc: n, id: p.id, day: s.day };
      T.done.splice(T.done.indexOf(`${p.id}:${n}`), 1);
      break;
    // ---- いい奴だよな ----
    case 'rep_praise.agree':
      reply('agree', 'smile'); adjustRel(s, n, tg!, { like: 4 }); friend(2);
      break;
    case 'rep_praise.warn':
      reply('warn', 'surprise');
      adjustRel(s, n, tg!, { trust: -8, wary: 6 });
      T.rumors.push({ about: tg!, teller: n, kind: 'badmouth', day: s.day });
      break;
    case 'rep_praise.unknown':
      reply('unknown', 'smile');
      T.errands.push({ kind: 'meet', from: n, target: tg!, day: s.day });
      break;
    // ---- うざくない？ ----
    case 'rep_gripe.agree':
      reply('agree', 'smirk'); friend(2); adjustRel(s, n, tg!, { like: -3 });
      T.rumors.push({ about: tg!, teller: n, kind: 'agree', day: s.day });
      break;
    case 'rep_gripe.defend':
      reply('defend', 'wary'); adjustRel(s, n, 'hero', { like: -1 }); adjustRel(s, n, tg!, { hostility: -3 });
      T.rumors.push({ about: tg!, teller: n, kind: 'defend', day: s.day });
      break;
    case 'rep_gripe.direct': {
      reply('direct', 'think');
      addRespect(s, n, 2, `talk:direct:${p.day}:${n}`);
      // 本人に言いに行く：うまく収まるか、こじれるか（その 2 人の性格しだい）
      const ok = Rng.derive(s.seed, `talkDirect:${p.day}:${n}`).chance(0.3 + (hid(tg!)?.warmth ?? 5) / 20);
      const d = ok ? { like: 6, hostility: -6 } : { like: -5, hostility: 5 };
      adjustRel(s, n, tg!, d); adjustRel(s, tg!, n, d);
      (scenesOf(s).echo ??= []).push({ day: s.day + 1, npc: n, t: ok ? '言ってみたら、案外通じた' : '言ったら、こじれた……' });
      break;
    }
    case 'rep_gripe.drop':
      reply('drop');
      break;
    // ---- どう思う？ ----
    case 'rep_ask.trust':
      reply('trust', 'smile'); adjustRel(s, n, tg!, { trust: 10, like: 3 }); T.vouch.push({ speaker: n, target: tg!, day: s.day }); friend(1);
      break;
    case 'rep_ask.beware':
      reply('beware', 'wary'); adjustRel(s, n, tg!, { trust: -10, wary: 8 });
      break;
    case 'rep_ask.me':
      reply('me', 'smile'); pledge(n, '組む'); adjustRel(s, n, tg!, { trust: -3 }); friend(2);
      break;
    case 'rep_ask.unknown':
      reply('unknown');
      break;
    // ---- 探りを入れてきて ----
    case 'ask_probe.accept': case 'ask_probe.betray':
      reply('accept', 'smile');
      T.errands.push({ kind: choice === 'accept' ? 'probe' : 'betray', from: n, target: tg!, day: s.day });
      break;
    case 'ask_probe.trade': {
      reply('trade');
      const sec = secretOf(s, n);
      if (sec) { learn(s, 'hero', sec.infoId, n, 0.9); markTell(s, n, 'hero', sec.infoId, { secret: true }); out.lines.push({ s: 'narrator', t: fillTalk(s, errandLine('secretNarr', n), { speaker: n, a: sec.a, b: sec.b }) }); }
      T.errands.push({ kind: 'probe', from: n, target: tg!, day: s.day });
      break;
    }
    case 'ask_probe.refuse':
      reply('refuse'); adjustRel(s, n, 'hero', { wary: 2 });
      break;
    // ---- しつこい ----
    case 'ask_pester.mediate':
      reply('mediate', 'smile');
      T.errands.push({ kind: 'mediate', from: n, target: tg!, day: s.day });
      break;
    case 'ask_pester.say':
      reply('say', 'think');
      adjustRel(s, n, tg!, { like: -4 }); adjustRel(s, tg!, n, { like: -6 });
      addRespect(s, n, 2, `talk:say:${p.day}:${n}`);
      break;
    case 'ask_pester.kind':
      reply('kind'); adjustRel(s, n, tg!, { like: 4 });
      break;
    // ---- 最下位の夜 ----
    case 'spec_lowest.team':
      reply('team', 'smile'); pledge(n, '下位から這い上がる'); adjustRel(s, n, 'hero', { debt: 10, trust: 4 }); friend(3);
      break;
    case 'spec_lowest.lend': {
      reply('lend', 'smile');
      if (transfer(s, 'hero', n, 1, '貸したメダル')) {
        adjustRel(s, n, 'hero', { debt: 15, like: 3 }); friend(2);
        T.errands.push({ kind: 'repay', from: n, target: n, day: s.day });
        const info = addInfo(s, { kind: 'fact', text: `DAY ${s.day}：${shortName(s, n)}にメダルを1枚貸した`, truth: true, about: [n, 'hero'], source: 'hero', value: 1, tags: ['loan'] });
        learn(s, 'hero', info.id, 'self', 1);
        out.notes.push(`lend:${n}`);
      }
      break;
    }
    case 'spec_lowest.listen':
      reply('listen', 'smile'); adjustRel(s, n, 'hero', { like: 3 }); friend(2);
      break;
    case 'spec_lowest.refuse':
      reply('refuse', 'sad'); adjustRel(s, n, 'hero', { like: -3 });
      break;
    // ---- 最下位の夜（主人公が声をかけられる側）----
    case 'spec_heroLow.accept':
      reply('accept', 'smile'); pledge(n, '最下位から組む'); friend(2);
      break;
    case 'spec_heroLow.terms': {
      // 策士は条件をつける（次の分け前）。温かい人は条件なし
      const calc = (hid(n)?.scheming ?? 5) >= (hid(n)?.warmth ?? 5);
      reply(calc ? 'termsCalc' : 'termsWarm', calc ? 'smirk' : 'smile');
      pledge(n, calc ? '最下位から組む（分け前を多めに）' : '最下位から組む');
      adjustRel(s, n, 'hero', calc ? { trust: 3 } : { like: 3 });
      friend(calc ? 1 : 3);
      break;
    }
    case 'spec_heroLow.refuse':
      reply('refuse'); adjustRel(s, n, 'hero', { like: -1 });
      if ((per(n)?.pride ?? 50) >= 60) addRespect(s, n, 2, `talk:heroLow:${p.day}:${n}`);
      break;
    // ---- 奈落から戻った人 ----
    case 'spec_prisonBack.sorry':
      reply('sorry', 'sad'); adjustRel(s, n, 'hero', { hostility: -4, like: 2 }); friend(1);
      break;
    case 'spec_prisonBack.promise':
      reply('promise'); pledge(n, '次は助ける'); adjustRel(s, n, 'hero', { trust: 4, hostility: -2 });
      break;
    case 'spec_prisonBack.couldnt':
      reply(p.medal ? 'couldntNo' : 'couldntOk', p.medal ? 'anger' : 'sad');
      adjustRel(s, n, 'hero', p.medal ? { hostility: 8, trust: -6 } : { trust: 2, hostility: -2 });
      break;
    case 'spec_prisonBack.gift': {
      // 袋の中で、その人の一番好きな物を渡す
      const order: Record<string, number> = LIFE.gift;
      const bag = [...lifeOf(s).bag].sort((a, b) => order[tasteOf(n, b.id)] - order[tasteOf(n, a.id)]);
      const g = bag[0] ? giveItem(s, n, bag[0].id) : null;
      // 苦手な物だった時は、お礼を言わず、わだかまりも解けない
      if (g?.taste !== 'dislike') reply('gift', 'smile');
      if (g) out.lines.push(say(n, g.text, g.expr));
      if (g?.taste !== 'dislike') adjustRel(s, n, 'hero', { hostility: -5 });
      break;
    }
    // ---- 二人きりの夜 ----
    case 'spec_alone.honest': case 'spec_alone.listen': {
      reveal(s, p, out);
      if (choice === 'honest') {
        const mine = allianceOf(s, 'hero');
        const mate = mine?.members.find((m) => m !== 'hero' && m !== n && s.actors[m]?.alive);
        out.lines.push({ s: 'narrator', t: fillTalk(s, errandLine(mate ? 'aloneHonestNarr' : 'aloneHonestNarrNone', n), { speaker: n, a: mate }) });
        if (mine?.infoId && mate) learn(s, n, mine.infoId, 'hero', 0.9);
        adjustRel(s, n, 'hero', { trust: 6, like: 2 }); adjustRel(s, 'hero', n, { trust: 4 });
        reply('honest', 'smile'); friend(3);
      } else { reply('listen', 'smile'); friend(2); }
      break;
    }
    case 'spec_alone.joke':
      reply('joke', 'smile'); adjustRel(s, n, 'hero', { like: 1 });
      // まだ宵のうち（22 時より前）は「おやすみ」で締めない
      if (clockMinutes(s) < 22 * 60) out.lines = out.lines.map((l) => ({ ...l, t: l.t.replace(/\s*(おやすみ(なさい)?|寝るぞ)[〜。]*$/, '') }));
      break;
    // ---- 三角関係（友情の版）----
    case 'spec_triangle.step':
      reply('step', 'smile'); adjustRel(s, n, 'hero', { like: 5, trust: 4 }); adjustRel(s, tg!, 'hero', { like: -2 }); friend(2);
      break;
    case 'spec_triangle.stand':
      reply('stand', 'sad'); adjustRel(s, n, 'hero', { hostility: 6, like: -3 });
      if ((per(n)?.pride ?? 50) >= 60) adjustRel(s, n, 'hero', { threat: 4 });
      break;
    case 'spec_triangle.mediate': {
      // うまくいくかは、言い出した人の温かさと誇りしだい
      const ok = Rng.derive(s.seed, `talkTriMed:${p.day}:${n}`).chance(0.35 + (hid(n)?.warmth ?? 5) / 20 - ((per(n)?.pride ?? 50) - 50) / 200);
      reply(ok ? 'mediateOk' : 'mediateNo', ok ? 'smile' : 'wary');
      if (ok) { adjustRel(s, n, 'hero', { like: 4 }); adjustRel(s, n, tg!, { like: 3 }); adjustRel(s, tg!, n, { like: 3 }); friend(3); }
      else adjustRel(s, n, 'hero', { like: -2 });
      (scenesOf(s).echo ??= []).push({ day: s.day + 1, npc: n, t: ok ? '三人で話すのも、悪くなかった' : '三人は、まだちょっと気まずい' });
      break;
    }
    case 'spec_triangle.ignore':
      reply('ignore'); adjustRel(s, n, 'hero', { wary: 3, like: -1 });
      break;
    // ---- 異性 4-1「〇〇、ちょっと良いかも」----
    case 'love_crush.support': {
      reply('support', 'smile'); friend(2);
      // 翌日その人が相手に近づく。相手の気持ちしだいで 2 人が近づくか、空振り
      adjustRel(s, n, tg!, { like: 6 });
      const ok = rel(s, tg!, n).like >= 20;
      if (ok) adjustRel(s, tg!, n, { like: 4 });
      else adjustRel(s, n, tg!, { like: -2 });
      (scenesOf(s).echo ??= []).push({ day: s.day + 1, npc: n, t: ok ? `${shortName(s, tg!)}と、少し話せた` : '……空振りだった' });
      break;
    }
    case 'love_crush.stop':
      reply('stop', 'sad'); adjustRel(s, n, tg!, { like: -8 });
      // 主人公が異性なら、その人の主人公への好意が少し上がる（自分に振り向かせる入口）
      if (genderOfNpc(n) !== s.hero.gender) adjustRel(s, n, 'hero', { like: 3 });
      friend(1);
      break;
    case 'love_crush.probe':
      reply('probe', 'smile');
      T.errands.push({ kind: 'loveProbe', from: n, target: tg!, day: s.day });
      break;
    case 'love_crush.me':
      reply('me', 'surprise');
      // 友好度と色恋の強さしだいで、照れるだけか、本気にするか
      adjustRel(s, n, 'hero', { like: friendOf(s, n) >= 50 ? 5 : 2 });
      if (friendOf(s, n) >= 50) adjustRel(s, n, tg!, { like: -3 });
      friend(2);
      break;
    // ---- 噂が本人に届く ----
    case 'rumor_reached.sorry':
      reply('sorry', 'sad'); adjustRel(s, n, 'hero', { hostility: -4 });
      break;
    case 'rumor_reached.deny': {
      const believed = (hid(n)?.suspicion ?? 5) < 5 || Rng.derive(s.seed, `talkDeny:${p.day}:${n}`).chance(0.35);
      reply(believed ? 'denyOk' : 'denyNo', believed ? 'normal' : 'anger');
      if (believed) { adjustRel(s, n, p.teller!, { trust: -5 }); adjustRel(s, n, 'hero', { like: 3 }); }
      else { adjustRel(s, n, 'hero', { hostility: 10, trust: -6 }); noteFoe(s, n, true, 'self'); out.notes.push('foes'); noteOutcome(s, n, 'rumorBad', 'talk:deny'); }
      break;
    }
    case 'rumor_reached.blame':
      reply('blame', 'wary');
      adjustRel(s, n, p.teller!, { hostility: 12, trust: -8 });
      // 名前を出されたことは、いずれ言い出した人にも伝わる
      adjustRel(s, p.teller!, 'hero', { hostility: 8, trust: -6 });
      break;
    case 'rumor_reached.defiant':
      reply('defiant', 'anger');
      adjustRel(s, n, 'hero', { hostility: 15 });
      noteFoe(s, n, true, 'self'); out.notes.push('foes');
      break;
  }
  return out;
}

/** 二人きりの夜：打ち明けられた中身を、台詞と手帳に */
function reveal(s: GameState, p: TalkPlan, out: TalkResult): void {
  const n = p.npc;
  const kind = p.reveal ?? 'none';
  for (const t of evLines(p.id, n, kind)) out.lines.push({ s: n, t: fillTalk(s, t, p), e: kind === 'wary' ? 'wary' : 'think' });
  if (kind === 'ally' && p.infoId) learn(s, 'hero', p.infoId, n, 0.95);
  else if (kind === 'plan' || kind === 'wary') {
    const text = kind === 'plan' ? `${shortName(s, n)}は、明日${shortName(s, p.target!)}と組むつもりらしい（DAY ${s.day} の夜、本人から）` : `${shortName(s, n)}は、${shortName(s, p.target!)}を信用していない（DAY ${s.day} の夜、本人から）`;
    const info = addInfo(s, { kind: kind === 'plan' ? 'clue' : 'profile', text, truth: true, about: [n, p.target!], source: n, value: 1, tags: ['night'] });
    learn(s, 'hero', info.id, n, 0.85);
  }
  if (kind !== 'none') out.notes.push('probeOk');
}

/** 奈落から戻った人の、助けられなかった恨み（何を選んでも一度は残る。誇りの高い人ほど強い） */
export function prisonBackHit(s: GameState, p: TalkPlan): void {
  adjustRel(s, p.npc, 'hero', { hostility: 3 + Math.round(Math.max(0, (per(p.npc)?.pride ?? 50) - 40) / 10) });
}

/** 噂が届いた人の、届いた時の悪い印象（場面の前に下げておく：何を選んでも一度は下がる） */
export function rumorHit(s: GameState, p: TalkPlan): void {
  const r = talkOf(s).rumors.find((x) => x.about === p.npc && x.teller === p.teller && x.reached);
  if (!r) return;
  adjustRel(s, p.npc, 'hero', { like: r.kind === 'badmouth' ? -8 : -5, trust: -5 });
  lifeFriend(s, p.npc, r.kind === 'badmouth' ? -4 : -3, `talk:rumorHit:${r.day}:${p.npc}`);
}

// ---------------- 噂の広がりと派閥 ----------------

/** 1 日 1 回：主人公の陰口が本人に届くか、かばったことが伝わるか */
export function spreadRumors(s: GameState): void {
  const T = talkOf(s);
  const key = `talkSpread:${s.day}`;
  if (s.flags[key]) return;
  s.flags[key] = true;
  for (const r of T.rumors) {
    if (r.reached || r.day >= s.day || !s.actors[r.about]?.alive || !s.actors[r.teller]?.alive) continue;
    const rng = Rng.derive(s.seed, `talkRumor:${s.day}:${r.about}:${r.teller}`);
    if (r.kind === 'defend') {
      if (rng.chance(TALK.defendReach)) { r.reached = true; T.errands.push({ kind: 'defendHeard', from: r.teller, target: r.about, day: s.day }); }
      continue;
    }
    const close = rel(s, r.teller, r.about).like;
    const p = TALK.rumorBase + (hid(r.teller)?.scheming ?? 5) / 30 + (close >= 20 ? 0.25 : 0) - (r.kind === 'agree' ? 0.05 : 0);
    if (rng.chance(Math.min(0.8, p))) r.reached = true;
  }
}

/**
 * 1 日 1 回：主人公が 1 位の時、落とそうとする側が育つ（本人の案 2026-12-04：組みたい人が増えるのと同時に、敵対勢力もできうる）。
 * 野心・支配欲が強く、主人公と仲の浅い人が集まる。2 人以上そろった時だけ派閥になる
 */
export function formFactions(s: GameState): void {
  const T = talkOf(s);
  const key = `talkFaction:${s.day}`;
  if (s.flags[key]) return;
  s.flags[key] = true;
  const rk = latestRanking(s);
  if (rk[0] !== 'hero') return;
  const score = (x: NpcId) => { const pp = per(x)!; return (pp.ambition + pp.dominance) / 2 + rel(s, x, 'hero').threat / 2 - friendOf(s, x) * 0.8 - (allied(s, x, 'hero') || pledged(s, x, 'hero') ? 100 : 0); };
  // 多すぎると全員が敵になって面白くないので、強い順に TALK.factionMax 人まで
  const anti = aliveNpcs(s).filter((x) => sameWing(s, x, 'hero') && score(x) >= 45).sort((a, b) => score(b) - score(a) || a.localeCompare(b)).slice(0, TALK.factionMax);
  if (anti.length < 2) return;
  for (const a of anti) {
    adjustRel(s, a, 'hero', { threat: 8, hostility: 4 });
    for (const b of anti) if (a < b && !pledged(s, a, b)) makePledge(s, a, b, `${s.hero.name}を落とす`);
  }
  T.aims.push({ by: anti, target: 'hero', day: s.day });
}

/** 主人公を敵視している人として覚える（確かめた物は上書きしない） */
export function noteFoe(s: GameState, npc: NpcId, sure: boolean, from: CharId | 'self'): void {
  const T = talkOf(s);
  const cur = T.foes.find((f) => f.npc === npc);
  if (cur) { if (sure && !cur.sure) { cur.sure = true; cur.from = from; cur.day = s.day; } return; }
  T.foes.push({ npc, day: s.day, sure, from });
  if (!sure) {
    // 人から聞いた話は、情報として手帳にも残す（確かさは低め）
    const info = addInfo(s, { kind: 'rumor', text: `${shortName(s, npc)}が、あなたを落とそうとしているらしい（DAY ${s.day}）`, truth: true, about: [npc, 'hero'], source: from === 'self' ? npc : from, value: 1, tags: ['foe'] });
    learn(s, 'hero', info.id, from === 'self' ? 'self' : from, 0.6);
  }
}

/** 主人公が知っている、主人公を敵視している人（敵意が冷めた人・脱落した人は外す） */
export function knownFoes(s: GameState): Foe[] {
  return talkOf(s).foes.filter((f) => s.actors[f.npc]?.alive && rel(s, f.npc, 'hero').hostility + rel(s, f.npc, 'hero').threat >= 10);
}

// ---------------- 頼まれごと ----------------

/** その人に話しかけた時に始まる頼まれごと（相手の側、または報告） */
export function errandFor(s: GameState, npc: NpcId): Errand | null {
  const T = talkOf(s);
  // 古い頼まれごと（2 日より前）は消える
  T.errands = T.errands.filter((e) => s.day - e.day <= 2 && s.actors[e.from]?.alive && s.actors[e.target]?.alive);
  return T.errands.find((e) => (e.kind === 'report' || e.kind === 'loveReport' ? e.from === npc : e.target === npc) && (e.kind !== 'repay' || e.day < s.day)) ?? null;
}

/** 頼まれごとを済ませる：台詞と、残るもの */
export function doErrand(s: GameState, e: Errand): TalkResult {
  const T = talkOf(s);
  T.errands = T.errands.filter((x) => x !== e);
  const out: TalkResult = { lines: [], notes: [] };
  const narr = (key: string) => out.lines.push({ s: 'narrator', t: fillTalk(s, errandLine(key, e.target), { speaker: e.from, target: e.target }) });
  const tsay = (key: string, who: NpcId, em = 'normal') => out.lines.push({ s: who, t: fillTalk(s, errandLine(key, who), { speaker: e.from, target: e.target }), e: em });
  const key = `talkErr:${e.kind}:${e.day}:${e.from}:${e.target}`;
  switch (e.kind) {
    case 'tip': {
      narr('tipNarr'); tsay('tip', e.target, 'surprise');
      adjustRel(s, e.target, 'hero', { trust: 8, debt: 10 });
      adjustRel(s, e.target, e.from, { hostility: 10, wary: 10 });
      lifeFriend(s, e.target, 3, key);
      if (Rng.derive(s.seed, key).chance(TALK.tipLeak)) {
        // 乗ったふりがばれた：言い出した人から見て、主人公は裏切り者
        adjustRel(s, e.from, 'hero', { hostility: 15, trust: -10 });
        noteFoe(s, e.from, false, e.target);
        out.notes.push('foes');
      }
      break;
    }
    case 'probe': {
      narr('probeNarr');
      const opens = friendOf(s, e.target) >= 40 || rel(s, e.target, 'hero').trust >= 55;
      if (opens) {
        tsay('probeOk', e.target, 'think');
        const al = allianceOf(s, e.target);
        if (al?.infoId && !al.members.includes('hero')) learn(s, 'hero', al.infoId, e.target, 0.9);
        out.notes.push('probeOk');
      } else tsay('probeNo', e.target, 'smirk');
      T.errands.push({ kind: 'report', from: e.from, target: e.target, day: s.day, ok: opens });
      break;
    }
    case 'betray':
      narr('betrayNarr'); tsay('betray', e.target, 'surprise');
      adjustRel(s, e.target, 'hero', { trust: 8 }); adjustRel(s, e.target, e.from, { wary: 12, hostility: 6 });
      lifeFriend(s, e.target, 2, key);
      if (Rng.derive(s.seed, key).chance(TALK.tipLeak)) { adjustRel(s, e.from, 'hero', { hostility: 12, trust: -10 }); noteFoe(s, e.from, false, e.target); out.notes.push('foes'); }
      break;
    case 'report': {
      narr(e.ok ? 'reportNarr' : 'reportNoNarr');
      tsay(e.ok ? 'reportOk' : 'reportNo', e.from, e.ok ? 'smile' : 'normal');
      adjustRel(s, e.from, 'hero', { debt: e.ok ? 12 : 4, trust: 3 });
      lifeFriend(s, e.from, e.ok ? 3 : 1, key);
      const al = allianceOf(s, e.target);
      if (e.ok && al?.infoId) learn(s, e.from, al.infoId, 'hero', 0.8);
      break;
    }
    case 'mediate':
      narr('mediateNarr'); tsay('mediate', e.target, 'sad');
      adjustRel(s, e.target, e.from, { like: -2 }); adjustRel(s, e.target, 'hero', { like: -3 });
      adjustRel(s, e.from, 'hero', { debt: 10 });
      lifeFriend(s, e.from, 3, key);
      break;
    case 'meet':
      narr('meetNarr'); tsay('meet', e.target, 'smile');
      adjustRel(s, e.target, 'hero', { like: 3 });
      lifeFriend(s, e.target, 3, key);
      break;
    case 'helped':
      // 言い出した人が、いま別の部屋や奈落棟にいたら、「一緒に」とは言わない（奈落棟のココと一緒に、生活棟で声をかけていた。12-25 通し）
      narr(s.actors[e.from].pos.room === s.actors.hero.pos.room ? 'helpedNarr' : 'helpedAloneNarr'); tsay('helped', e.target, 'smile');
      lifeFriend(s, e.target, 3, key);
      break;
    case 'repay': {
      // 貸したメダルを返すかは性格しだい（真面目・温かい・主人公と仲がいい）
      narr('repayNarr');
      const pays = s.actors[e.target].pieces >= 1 && ((per(e.target)?.morality ?? 50) >= 50 || (hid(e.target)?.warmth ?? 5) >= 6 || friendOf(s, e.target) >= 50);
      if (pays) { transfer(s, e.target, 'hero', 1, '借りたメダルを返す'); tsay('repayOk', e.target, 'smile'); adjustRel(s, 'hero', e.target, { trust: 5 }); lifeFriend(s, e.target, 2, key); out.notes.push(`repaid:${e.target}`); }
      else { tsay('repayNo', e.target, 'sad'); adjustRel(s, 'hero', e.target, { trust: -5 }); }
      break;
    }
    case 'loveProbe': {
      // 相手の気持ちを聞く（相手から言い出した人への好意で答えが決まる）。結果を伝えに戻る
      narr('loveProbeNarr');
      const yes = rel(s, e.target, e.from).like >= 20;
      tsay(yes ? 'loveYes' : 'loveNo', e.target, yes ? 'smile' : 'normal');
      T.errands.push({ kind: 'loveReport', from: e.from, target: e.target, day: s.day, ok: yes });
      break;
    }
    case 'loveReport':
      narr(e.ok ? 'loveReportYesNarr' : 'loveReportNoNarr');
      adjustRel(s, e.from, 'hero', { debt: 10, trust: 3 });
      adjustRel(s, e.from, e.target, { like: e.ok ? 5 : -5 });
      lifeFriend(s, e.from, 3, key);
      break;
    case 'defendHeard':
      tsay('defendHeard', e.target, 'smile');
      adjustRel(s, e.target, 'hero', { like: 5, trust: 3 });
      lifeFriend(s, e.target, 3, key);
      break;
  }
  return out;
}

/** 「信用していい」と言った相手が、言われた人との約束を破った：主人公の言葉も信用を失う（core/aftermath.ts の記録から） */
export function settleVouches(s: GameState, broke: { breaker: CharId; victim: CharId }[]): void {
  const T = talkOf(s);
  for (const b of broke) {
    const v = T.vouch.find((x) => x.speaker === b.victim && x.target === b.breaker);
    if (!v) continue;
    T.vouch = T.vouch.filter((x) => x !== v);
    adjustRel(s, v.speaker, 'hero', { trust: -10 });
    (scenesOf(s).echo ??= []).push({ day: s.day + 1, npc: v.speaker, t: '信じろと言ったのは、君だ' });
  }
}

// ---------------- 派閥の画面（手帳）----------------

export interface FactionView {
  /** 自分の側：同盟の仲間と、明日組む約束をした人 */
  mine: { id: NpcId; why: 'alliance' | 'pledge' }[];
  /** どちらでもない人（主人公の知る限り） */
  neutral: NpcId[];
  /** 対立する側：知っている「落とそう」の集まりごとに縦に分ける。sure＝自分で確かめた／聞いただけ */
  foes: { id: NpcId; sure: boolean }[][];
}

/**
 * 派閥の画面の中身（2026-12-04 本人の案：左＝自分の側・真ん中＝中立・右＝対立側。聞いた話も確かさを分けて出す）。
 * 主人公が知っていることだけ（同盟の手の印と同じ考え方）。生き残っている人だけ
 */
export function factionView(s: GameState): FactionView {
  const alive = aliveNpcs(s);
  const al = allianceOf(s, 'hero');
  const mine: FactionView['mine'] = [];
  for (const x of alive) {
    if (al?.members.includes(x)) mine.push({ id: x, why: 'alliance' });
    else if (pledged(s, 'hero', x)) mine.push({ id: x, why: 'pledge' });
  }
  const foes = knownFoes(s).filter((f) => !mine.some((m) => m.id === f.npc));
  const groups: FactionView['foes'] = [];
  const placed = new Set<NpcId>();
  // 同じ「落とそう」の集まりにいる人は、同じ枠に
  for (const a of talkOf(s).aims) {
    if (a.target !== 'hero') continue;
    const g = foes.filter((f) => a.by.includes(f.npc) && !placed.has(f.npc));
    if (!g.length) continue;
    g.forEach((f) => placed.add(f.npc));
    groups.push(g.map((f) => ({ id: f.npc, sure: f.sure })));
  }
  const rest = foes.filter((f) => !placed.has(f.npc));
  if (rest.length) groups.push(rest.map((f) => ({ id: f.npc, sure: f.sure })));
  const taken = new Set<NpcId>([...mine.map((m) => m.id), ...foes.map((f) => f.npc)]);
  return { mine, neutral: alive.filter((x) => !taken.has(x)), foes: groups };
}

/** 頭の上の印：主人公を敵視していると知っている人（確かめた／聞いただけ）。知らなければ null */
export function foeMark(s: GameState, npc: CharId): 'sure' | 'heard' | null {
  const f = knownFoes(s).find((x) => x.npc === npc);
  return f ? (f.sure ? 'sure' : 'heard') : null;
}

export const isTalkNpc = (id: CharId): id is NpcId => id !== 'hero' && !!NPC_BY_ID[id as NpcId];
