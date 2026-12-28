/**
 * 水漏れの夜（2026-12-28 本人「主人公の部屋が水漏れで使えなくなる日がある、その日は同性の部屋で寝せてもらう」）。
 * DAY3〜6 の間に確率で起きる（日の決め方は core/chanceEvents.ts の 'leak'）。消灯と同時に始まり、廊下へ出て、自分で頼れる人の扉を叩く。
 * - 入れてくれるかは友好度と性格で決まる（leakNeed）。断られたら別の人へ。リビングのソファで寝ることもできる。
 * - 泊まった夜は、競技の話と異性の話の 2 本立て。話に出るのは、本当にあった順位・本当の気持ちだけ。
 * - 打ち明けた事は、相手の口の軽さによって、翌日ほかの人に漏れる（2026-12-28 本人「採用」）。
 * - 泊めてくれた人とは少し仲良くなる（2026-12-28 本人）。
 * 画面の流れは app/leakNight.ts、台詞は data/leak_night.json（元は tools/leak_night/）、説明は docs/leak_night.md。数はどれも仮の決め。
 */
import data from '../data/leak_night.json';
import { fillNames, HIDDEN, NPC_IDS, type CharId, type NpcId } from '../data/characters';
import { lineText } from '../i18n/data';
import { callS, fillPerson, fixCalls } from '../npc/lineCtx';
import { MATCHES } from '../matches/registry';
import { homeOf, isPrivateRoom } from '../world/rooms';
import { ROOMS } from '../world/maps';
import { genderOf } from '../world/access';
import { noteAfter } from './afterline';
import { chanceToday } from './chanceEvents';
import { heroPartners, partnersOf } from './dating';
import { addFriend, friendOf } from './friendship';
import { itemName, learnTaste, lifeOf, lovedItem } from './life';
import { loverPerson, MARRIED, npcPartnerOf } from './lover';
import { mainOf } from './lineup';
import { Rng } from './rng';
import { addInfo, adjustRel, aliveNpcs, allied, learn, markTell, rel, shortName } from './state';
import { t } from '../i18n/i18n';
import type { GameState, Info } from './types';

export const LEAK = {
  /** 扉を開けてくれる友好度：base −（情の深さ −5）×warmth ＋（疑い深さ −5）×suspicion − 同盟。0〜max に収める */
  need: { base: 25, warmth: 4, suspicion: 3, ally: 15, max: 45 },
  /** これ以上の敵意があれば、友好度が足りても断る */
  hostile: 40,
  /** 迎え方が変わる友好度（打ち解けた段と同じ） */
  close: 50,
  /** 好意がこれ以上なら「気になる人」と言う */
  crush: 25,
  /** 話し手が、自分の事を打ち明けてくれる友好度（素直な人は低くても話す） */
  openUp: 20, honest: 7,
  /** 友好度：泊めてもらった・その夜の受け答え（良い +1・悪い −1、合わせて talkMax まで） */
  stay: 2, talkMax: 2,
  /** 漏れる見込み：base ＋（7 − 約束を守る）×promise ＋（腹黒さ −5）×scheming ＋（素直さ −7）×honesty − 友好度 ÷ friend − 同盟 */
  loose: { base: 0.2, promise: 0.08, scheming: 0.03, honesty: 0.02, friend: 250, ally: 0.1, min: 0.03, max: 0.9 },
  /** 口が軽いと決まっている人（モニカ：人柄の一覧「口が軽い」） */
  blab: { npc_26_monica: 0.9 } as Partial<Record<NpcId, number>>,
  /** 口が軽そう・堅そうに見える境目 */
  looks: { loose: 0.4, tight: 0.15 },
  /** 怖いと言ったことが本人に伝わった時 */
  wary: { wary: 8, hostility: 4 },
} as const;

type Row = string[];
interface Person { order: string; ask: { label: string; friend: number }[]; lines: Record<string, Row | undefined> }
export const LEAK_DATA = data as unknown as { people: Partial<Record<NpcId, Person>> };
export const leakPerson = (n: CharId): Person | undefined => LEAK_DATA.people[n as NpcId];
const hid = (n: CharId, k: 'warmth' | 'suspicion' | 'promise' | 'scheming' | 'honesty'): number => Number((HIDDEN[n] as unknown as Record<string, number> | undefined)?.[k] ?? 5);

// ---------------- 起きる日と、その夜の段階 ----------------

/** 泊めてくれるかもしれない人：同じ性別で、生活棟の個室で寝ている人 */
export const leakHosts = (s: GameState): NpcId[] =>
  aliveNpcs(s).filter((n) => leakPerson(n) && s.actors[n].house !== 'prison' && genderOf(s, n) === genderOf(s, 'hero')) as NpcId[];

/** 今夜起きてよいか（主人公が生活棟の個室で寝る日で、同じ棟に同性がいる） */
export function leakPossible(s: GameState): boolean {
  const home = homeOf(s, 'hero');
  return s.actors.hero.alive && s.actors.hero.house !== 'prison' && isPrivateRoom(home) && ROOMS[home]?.area === 'living' && leakHosts(s).length > 0;
}

/** search＝泊まる所を探している、in＝部屋に入れてもらった、done＝話し終えた（sofa はソファで寝た） */
export type LeakStage = 'search' | 'in' | 'done';
export interface LeakState {
  day: number;
  stage: LeakStage;
  host?: NpcId;
  refused: NpcId[];
  /** 打ち明けた事 */
  love?: NpcId; wary?: NpcId;
  /** その夜の受け答えで動いた友好度 */
  talk: number;
  /** 翌朝の場面を見た */
  woke?: true;
  /** 漏れた相手（漏れなければ無し） */
  leakedTo?: NpcId;
}
export const leakOf = (s: GameState): LeakState | undefined => lifeOf(s).leak;
const setLeak = (s: GameState, x: LeakState): void => { lifeOf(s).leak = x; };

/** 今夜、これから水漏れが起きる（消灯の始まりで見る） */
export function leakDue(s: GameState): boolean {
  const c = chanceToday(s);
  return s.phase === 'curfew' && c?.id === 'leak' && !c.done && !leakOf(s) && leakPossible(s);
}
export function startLeak(s: GameState): void {
  setLeak(s, { day: s.day, stage: 'search', refused: [], talk: 0 });
  s.flags[`leakWet:${homeOf(s, 'hero')}`] = true;
}
const tonight = (s: GameState | null | undefined): LeakState | undefined => {
  const l = s?.life && leakOf(s);
  return l && l.day === s.day && s.phase === 'curfew' ? l : undefined;
};
export const leakStage = (s: GameState | null | undefined): LeakStage | null => tonight(s)?.stage ?? null;
/** 出来事の途中（ほかの誘い・声かけを止める） */
export const leakActive = (s: GameState | null | undefined): boolean => { const x = leakStage(s); return x === 'search' || x === 'in'; };

// ---------------- 扉を叩く ----------------

export function leakNeed(s: GameState, n: NpcId): number {
  const k = LEAK.need;
  const v = k.base - (hid(n, 'warmth') - 5) * k.warmth + (hid(n, 'suspicion') - 5) * k.suspicion - (allied(s, 'hero', n) ? k.ally : 0);
  return Math.max(0, Math.min(k.max, v));
}
export type LeakAnswer = 'yes' | 'no' | 'again' | 'gender';
export function leakAnswer(s: GameState, n: NpcId): LeakAnswer {
  if (genderOf(s, n) !== genderOf(s, 'hero')) return 'gender';
  if (tonight(s)?.refused.includes(n)) return 'again';
  if (!leakPerson(n)) return 'no';
  return rel(s, n, 'hero').hostility < LEAK.hostile && friendOf(s, n) >= leakNeed(s, n) ? 'yes' : 'no';
}
export function leakRefuse(s: GameState, n: NpcId): void {
  const l = leakOf(s);
  if (l && !l.refused.includes(n)) l.refused.push(n);
}
/** もう叩いていない扉が残っているか */
export const leakDoorsLeft = (s: GameState): boolean => leakHosts(s).some((n) => !leakOf(s)?.refused.includes(n));

export function leakEnter(s: GameState, n: NpcId): void {
  const l = leakOf(s)!;
  l.stage = 'in';
  l.host = n;
  s.flags[`leakFuton:${homeOf(s, n)}`] = true;
}

// ---------------- 台詞 ----------------

export interface LeakVars { x?: CharId; y?: CharId; h?: CharId; match?: string; today?: boolean }
/** 札の台詞（箱ごと）。その人に無い札は null */
export function leakLines(s: GameState, n: NpcId, key: string, v: LeakVars = {}): [text: string, expr: string][] | null {
  const row = leakPerson(n)?.lines[key];
  if (!row) return null;
  const expr = row[row.length - 1];
  return row.slice(0, -1).map((b) => [fill(s, n, b, v), expr]);
}
function fill(s: GameState, n: NpcId, text: string, v: LeakVars): string {
  const nm = (c?: CharId): string => (c ? shortName(s, c) : '');
  const vars: Record<string, string> = { match: v.match ? lineText(MATCHES[v.match]?.name ?? '') : '' };
  for (const [k, c] of [['x', v.x], ['y', v.y], ['h', v.h]] as const) { vars[k] = nm(c); vars[`${k}S`] = c ? callS(n, nm(c)) : ''; }
  let out = lineText(text);
  if (v.today) out = out.replace(/あの日/g, '今日');
  for (const [k, val] of Object.entries(vars)) out = fillPerson(n, out, k, val);
  return fillNames(fixCalls(n, out));
}

// ---------------- 競技の話 ----------------

export interface Played { day: number; id: string; ranking: CharId[]; today: boolean }
/** 主人公とその人が 2 人とも出たメインの競技（新しい順） */
export function playedWith(s: GameState, n: NpcId): Played[] {
  const all: Played[] = s.history.filter((h) => h.day < s.day).map((h) => ({ day: h.day, id: h.main, ranking: h.mainRanking, today: false }));
  if (s.today.mainRanking?.length) all.push({ day: s.day, id: mainOf(s, s.day), ranking: s.today.mainRanking, today: true });
  return all.filter((p) => MATCHES[p.id] && p.ranking.includes('hero') && p.ranking.includes(n)).sort((a, b) => b.day - a.day);
}
const at = (p: Played, c: CharId): number => p.ranking.indexOf(c) / Math.max(1, p.ranking.length - 1);
/** 主人公の答えた競技への返し方 */
export function matchReply(p: Played, n: NpcId): 'mUp' | 'mDn' | 'mHi' | 'mLo' {
  const me = at(p, 'hero'), you = at(p, n);
  if (me < 0.5 && you < 0.5) return 'mHi';
  if (me > 0.5 && you > 0.5) return 'mLo';
  return you < me ? 'mUp' : 'mDn';
}
/** その人自身の、いちばん良かった・悪かった競技（主人公の答えとは別の物） */
export function ownMatch(s: GameState, n: NpcId, not: Played): { key: 'mOwnB' | 'mOwnW'; p: Played } | null {
  const c = playedWith(s, n).filter((p) => p.id !== not.id).sort((a, b) => at(a, n) - at(b, n));
  if (!c.length) return null;
  const best = c[0], worst = c[c.length - 1];
  if (at(best, n) <= 0.34) return { key: 'mOwnB', p: best };
  return at(worst, n) >= 0.5 ? { key: 'mOwnW', p: worst } : null;
}
const others = (s: GameState, n: NpcId): NpcId[] => aliveNpcs(s).filter((x) => x !== n) as NpcId[];
/** その人がいちばん警戒している相手（恋人は除く） */
export function waryOf(s: GameState, n: NpcId): NpcId | null {
  const love = loversIn(s, n);
  return others(s, n).filter((x) => !love.includes(x)).sort((a, b) => rel(s, n, b).threat - rel(s, n, a).threat || a.localeCompare(b))[0] ?? null;
}
/** 主人公が「怖い人」として名前を出せる人（直近の競技の順位が上の人から 4 人。相手の答えの人は必ず入れる） */
export function waryChoices(s: GameState, n: NpcId, theirs: NpcId | null): NpcId[] {
  const last = playedWith(s, n)[0]?.ranking ?? [];
  const place = (x: NpcId): number => { const i = last.indexOf(x); return i < 0 ? 99 : i; };
  const list = others(s, n).sort((a, b) => place(a) - place(b) || a.localeCompare(b)).slice(0, 4);
  if (theirs && !list.includes(theirs)) list[list.length - 1] = theirs;
  return list;
}

// ---------------- 異性の話 ----------------

const loversIn = (s: GameState, n: NpcId): NpcId[] => {
  const one = npcPartnerOf(s, n);
  return [...new Set([...(one && s.actors[one]?.alive ? [one] : []), ...partnersOf(s, n)])].filter((x): x is NpcId => x !== 'hero');
};
const opposite = (s: GameState): NpcId[] => aliveNpcs(s).filter((x) => genderOf(s, x) !== genderOf(s, 'hero')) as NpcId[];

/** 主人公が付き合っている人 */
export const heroLoves = (s: GameState): NpcId[] => heroPartners(s).filter((x): x is NpcId => x !== 'hero' && !!s.actors[x]?.alive);
/** 主人公が「気になる人」として名前を出せる人（異性で独身。仲のいい順に 4 人まで） */
export const loveChoices = (s: GameState): NpcId[] =>
  opposite(s).filter((x) => !MARRIED.has(x)).sort((a, b) => friendOf(s, b) - friendOf(s, a) || a.localeCompare(b)).slice(0, 4);

export interface HostHeart { key: 'oPair' | 'oOut' | 'oCrush' | 'oNone' | 'oDodge'; x?: NpcId }
/** その人の本当の気持ち（打ち明けてくれるかは heartTold） */
export function hostHeart(s: GameState, n: NpcId): HostHeart {
  const has = (k: string): boolean => !!leakPerson(n)?.lines[k];
  const pair = loversIn(s, n)[0];
  if (pair && has('oPair')) return { key: 'oPair', x: pair };
  const top = opposite(s).filter((x) => !MARRIED.has(x)).sort((a, b) => rel(s, n, b).like - rel(s, n, a).like || a.localeCompare(b))[0];
  if (top && has('oCrush') && rel(s, n, top).like >= LEAK.crush) return { key: 'oCrush', x: top };
  if (has('oOut') && (MARRIED.has(n) || loverPerson(n)?.partner)) return { key: 'oOut' };
  const row = leakPerson(n)?.lines.oNone;
  if (row && (top || !row.some((l) => l.includes('{x')))) return { key: 'oNone', x: top };
  return { key: 'oDodge' };
}
/** 話してくれた分だけの気持ち（よく知らない相手には、素直な人しか話さない） */
export function heartTold(s: GameState, n: NpcId): HostHeart {
  return friendOf(s, n) >= LEAK.openUp || hid(n, 'honesty') >= LEAK.honest ? hostHeart(s, n) : { key: 'oDodge' };
}
/** 主人公が名前を出した人が、その人の相手・気になる人と同じか */
export const clashes = (s: GameState, n: NpcId, x: NpcId): boolean => {
  const h = hostHeart(s, n);
  return !!leakPerson(n)?.lines.lClash && (loversIn(s, n).includes(x) || (h.key === 'oCrush' && h.x === x));
};
/** 主人公がどう思われているか（主人公と x の友好度の段） */
export const feelKey = (s: GameState, x: NpcId): 'sH' | 'sM' | 'sL' => { const f = friendOf(s, x); return f >= 50 ? 'sH' : f >= 20 ? 'sM' : 'sL'; };

/** その人が x の好物を知っていて、主人公は知らない：教えてもらう（手帳の好みに残す） */
export function tasteFrom(s: GameState, n: NpcId, x: NpcId): string | null {
  const item = lovedItem(x);
  if (!item || lifeOf(s).known[x]?.[item] || rel(s, n, x).like < 15) return null;
  learnTaste(s, x, item);
  return itemName(item);
}
/** 主人公が知っている、x の好物 */
export function tasteKnown(s: GameState, x: NpcId): string | null {
  const item = lovedItem(x);
  return item && lifeOf(s).known[x]?.[item] === 'love' ? itemName(item) : null;
}
/** その人が知っていて主人公が知らない、x についての話（内緒と言われた話は出さない） */
export function gossipOf(s: GameState, n: NpcId, x: NpcId): Info | null {
  return Object.keys(s.actors[n].knows).map((id) => s.infos[id])
    .filter((i): i is Info => !!i?.text && i.about.includes(x) && !i.about.includes('hero') && !i.about.includes(n) && i.source !== 'public' && !['profile', 'result'].includes(i.kind)
      && i.value >= 1 && !i.tags.some((k) => ['secret', 'ripple', 'life'].includes(k)) && !s.actors.hero.knows[i.id] && i.about.every((c) => s.actors[c]?.alive))
    .sort((a, b) => b.value - a.value || a.id.localeCompare(b.id))[0] ?? null;
}

/** 打ち明けてもらった恋の話を、手帳の情報に残す（内緒の話。主人公がほかの人に話すと、本人に知られることがある。core/ripple.ts） */
export function learnHeart(s: GameState, n: NpcId, h: HostHeart): boolean {
  if (h.key === 'oNone' || h.key === 'oDodge' || MARRIED.has(n)) return false;
  const id = `leakLove:${n}`;
  const name = shortName(s, n);
  if (!s.infos[id]) addInfo(s, { id, kind: 'fact', text: t(`leak.info.${h.key}`, { name, x: h.x ? shortName(s, h.x) : '' }), truth: true, about: h.x ? [n, h.x] : [n], source: n, value: 2, tags: ['secret', 'love'] });
  const got = learn(s, 'hero', id, n, 1);
  if (got) markTell(s, n, 'hero', id, { secret: true });
  return got;
}

// ---------------- 友好度 ----------------

/** その夜の受け答え（良い +1・悪い −1）。動いた分を返す */
export function leakTalk(s: GameState, n: NpcId, d: 1 | -1, what: string): number {
  const l = leakOf(s)!;
  if (d > 0 && l.talk >= LEAK.talkMax) return 0;
  l.talk += d;
  return addFriend(s, 'hero', n, d, `leakTalk:d${s.day}:${what}`);
}
/** 話し終えた。泊めてもらった分の友好度 */
export function finishLeak(s: GameState): void {
  const l = leakOf(s)!;
  l.stage = 'done';
  const home = homeOf(s, 'hero');
  delete s.flags[`leakWet:${home}`];
  lifeOf(s).nightDay = s.day;
  if (!l.host) return;
  for (const k of ['leakFuton', 'leakFold']) delete s.flags[`${k}:${homeOf(s, l.host)}`];
  addFriend(s, 'hero', l.host, LEAK.stay, `leakStay:d${s.day}`);
}

// ---------------- 口の軽さと、翌日 ----------------

/** 打ち明けた事が漏れる見込み */
export function looseness(s: GameState, n: NpcId): number {
  const k = LEAK.loose;
  if (LEAK.blab[n] !== undefined) return LEAK.blab[n]!;
  const v = k.base + (7 - hid(n, 'promise')) * k.promise + (hid(n, 'scheming') - 5) * k.scheming + (hid(n, 'honesty') - 7) * k.honesty - friendOf(s, n) / k.friend - (allied(s, 'hero', n) ? k.ally : 0);
  return Math.max(k.min, Math.min(k.max, v));
}
/** 主人公から見た口の堅さ */
export const mouthLooks = (s: GameState, n: NpcId): 'loose' | 'mid' | 'tight' => {
  const v = looseness(s, n);
  return v >= LEAK.looks.loose ? 'loose' : v <= LEAK.looks.tight ? 'tight' : 'mid';
};

/**
 * 翌朝に 1 回：断った人の一言と、漏れたかどうか。
 * 漏れた時は、聞いた人・話に出た本人が、次に話しかけた時に切り出す。漏らした人は、主人公がそれを聞いた後に認める。
 */
export function leakMorning(s: GameState): void {
  const l = leakOf(s);
  if (!l || l.stage !== 'done' || s.day !== l.day + 1 || l.leakedTo || s.flags.leakMorning) return;
  s.flags.leakMorning = s.day;
  const put = (n: NpcId, key: string, v: LeakVars, next?: Parameters<typeof noteAfter>[2]['next']): boolean => {
    const x = s.actors[n]?.alive ? leakLines(s, n, key, v) : null;
    if (!x) return false;
    noteAfter(s, n, { id: `leak:${key}`, tone: 'awkward', lines: [[x.map((b) => b[0]).join(''), x[0][1]]], next });
    return true;
  };
  if (!l.host) for (const n of l.refused) put(n, 'sofa', {});
  const h = l.host;
  if (!h || !s.actors[h]?.alive || (!l.love && !l.wary)) return;
  const rng = Rng.derive(s.seed, `leakLoose:${l.day}`);
  if (!rng.chance(looseness(s, h))) return;
  const caught = leakLines(s, h, 'caught');
  const next = caught ? { npc: h as CharId, id: 'leak:caught', tone: 'awkward' as const, lines: [[caught.map((b) => b[0]).join(''), caught[0][1]] as [string, string]] } : undefined;
  if (l.love && s.actors[l.love]?.alive) {
    // 話す相手：その人と仲のいい順（話に出た本人は別に）
    const to = NPC_IDS.filter((n) => n !== h && n !== l.love && s.actors[n]?.alive && s.actors[n].house === s.actors[h].house).sort((a, b) => rel(s, h, b).like - rel(s, h, a).like || a.localeCompare(b))[0];
    if (to && put(to, 'heard', { h, x: l.love }, next)) l.leakedTo = to;
    if (put(l.love, friendOf(s, l.love) >= LEAK.close ? 'xL' : 'xC', { h }, next)) l.leakedTo ??= l.love;
  }
  if (l.wary && s.actors[l.wary]?.alive && l.wary !== l.love && l.wary !== l.leakedTo && put(l.wary, 'yR', { h }, next)) {
    l.leakedTo ??= l.wary;
    adjustRel(s, l.wary, 'hero', { ...LEAK.wary });
  }
}
