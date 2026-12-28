/**
 * 棟の会話を、試合の感想と「いま起きている事」から始める（2026-12-24 本人「生活棟とか奈落棟での会話はメインマッチの感想とか
 * 奈落マッチの感想とかから入ったりリアルタイムで進行していることを取り入れたりしてリアルな感じを演出させてください。
 * AIで思考させることはできないため、大量に用意をしておき、適切なタイミングで出すように」）。
 *
 * - 台詞は data/match_impressions.json（元は tools/match_talk/*.txt）。競技の id が無い時は、その競技の感想だけ出ない（ほかは動く）。
 * - 出すのは本当に起きた事だけ：競技の中の事は core/matchFacts.ts、順位は s.today・s.history、速報は画面に出た分だけ（broadcastAt）。
 *   見ていない事は話さない（速報の順位は、モニターのある部屋にいる時だけ）。
 * - 同じ人は、同じ大会で同じ文を二度言わない。1 人につき、時間の区切り（window）ごとに最初の会話は感想から、2 回目からはときどき。
 * - 出す所：会話の最初の一言（ui/talk.ts）、相手から来る雑談の「試合の話」（core/approachChat.ts）、NPC どうしの立ち話（npc/smalltalk.ts）。
 */
import DATA from '../data/match_impressions.json';
import { fillNames, twinOf, type CharId, type NpcId } from '../data/characters';
import { lineText } from '../i18n/data';
import { heroAlt } from '../npc/heroAlt';
import { callS, fillPerson, fixCalls } from '../npc/lineCtx';
import { MATCHES } from '../matches/registry';
import { actorsIn } from '../world/sim';
import { ROOMS } from '../world/maps';
import { isPrivateRoom } from '../world/rooms';
import { isWashRoom } from '../world/toilet';
import { backGreeted, metAfterAbyss } from './aftermath';
import { broadcastAt } from './broadcast';
import { CLOCK, clockMinutes } from './clock';
import { lifeOf } from './life';
import { mainOf } from './lineup';
import { MATCH_CALL } from './matchCall';
import { factMem, factsOf, type Fact } from './matchFacts';
import { Rng } from './rng';
import { aliveIds, allied, rel, shortName } from './state';
import type { GameState } from './types';

/** 台詞の箱（1 つに 1 文）と表情 */
type Line = [boxes: string[], expr: string];
type Bag = Record<string, Line[]>;
interface Person { main: Record<string, Bag>; abyss: Bag; hero: Bag; now: Bag; small: Record<string, [q: string, warm: string, cold: string]> }
const NPCS = (DATA as unknown as { npcs: Record<string, Person> }).npcs;
export const IMPRESSIONS = NPCS;

/** 調整値（仮の決め） */
export const IMPRESS = {
  /** 朝、最初の会話を（あいさつでなく）感想から始める割合 */
  morning: 0.55,
  /** 同じ時間の区切りで 2 回目からの会話を、感想・いまの事から始める割合 */
  again: 0.45,
  /** 上位・下位とみなす割合 */
  edge: 0.3,
  /** 親しい人とみなす好意 */
  like: 45,
  /** 「人が多い」とみなす人数（主人公を含む） */
  crowd: 7,
} as const;

/** after＝競技の後〜奈落マッチの前、watch＝速報の時間、night＝奈落マッチの後、morning＝次の日の競技の前 */
export type Window = 'after' | 'watch' | 'night' | 'morning';
export interface Impression { key: string; lines: [text: string, expr: string][]; window: Window }

interface Mem { used: string[]; open: Record<string, number> }
const memOf = (s: GameState): Mem => {
  const l = lifeOf(s) as ReturnType<typeof lifeOf> & { impress?: Mem };
  return (l.impress ??= { used: [], open: {} });
};

export function windowOf(s: GameState): Window | null {
  if (s.today.prisonRanking?.length) return s.phase === 'night' ? 'night' : null;
  if (s.phase === 'watch') return 'watch';
  if (s.today.mainRanking?.length) return s.phase === 'house' && clockMinutes(s) < CLOCK.prison ? 'after' : null;
  return s.day >= 2 && (s.phase === 'morning' || s.phase === 'gather') ? 'morning' : null;
}

/** 直近のメインの競技（今日の結果、無ければ昨日）。それより前の話はしない */
export function lastMain(s: GameState): { day: number; id: string; ranking: CharId[]; prison: CharId[]; today: boolean } | null {
  if (s.today.mainRanking?.length) return { day: s.day, id: mainOf(s, s.day), ranking: s.today.mainRanking, prison: s.today.prisonRanking ?? [], today: true };
  const h = s.history.find((x) => x.day === s.day - 1);
  return h?.mainRanking.length ? { day: h.day, id: h.main, ranking: h.mainRanking, prison: h.prisonRanking, today: false } : null;
}

/** 順位の段：t＝上位 m＝中ほど l＝下位 */
export function placeOf(ranking: CharId[], id: CharId): 't' | 'm' | 'l' | null {
  const i = ranking.indexOf(id), n = ranking.length;
  if (i < 0) return null;
  const edge = Math.max(1, Math.round(n * IMPRESS.edge));
  return i < edge ? 't' : i >= n - edge ? 'l' : 'm';
}

/** 次の朝には言えない言葉（その日のうちだけの言い方） */
export const TODAY_ONLY = /今日|今夜|今晩|さっき|明日|今ごろ|今は|まだ|本日|夕食|もうすぐ|そろそろ/;
/** 奈落マッチの後には言えない言葉（これから奈落マッチがあるように聞こえる） */
export const BEFORE_ABYSS = /今夜|今晩|これから/;
/** 途中から社長になった人には言えない言葉 */
export const WHOLE_YEAR = /一年|十二か月/;
/** 奈落棟には無い物・できない事 */
export const LIVING_ONLY = /部屋|談話室|管理人|リビング|食堂|ソファ|グラス|乾杯|酒|お茶|紅茶|コーヒー|スープ|料理|炊|一杯/;

/** 会話の中での競技の呼び名と、文の中にもう競技の話だと分かる言葉があるか。無い競技は正式な名前で呼ぶ */
const CALLED: Record<string, [name: string, known: RegExp]> = {
  cin: [MATCH_CALL.cin, /インサイト/], ark: [MATCH_CALL.ark, /アーク|感染|ワクチン/], cg: [MATCH_CALL.cg, /ゲート|門/], ls: [MATCH_CALL.ls, /サバイバル|布団|倒れ/], comp: [MATCH_CALL.comp, /カンパニー|会社|社長|クビ/], cbank: [MATCH_CALL.cbank, /バンク|盗/],
  tb: [MATCH_CALL.tb, /ボックス|箱|爆弾|宝石|妨害者/], park: [MATCH_CALL.park, /パーク|遊園地|競り|オークション/], pk: [MATCH_CALL.pk, /ポーカー|ホールデム/], fort: [MATCH_CALL.fort, /フォート|砦/],
};
/** 順位だけを言う最初の一文（順位をもう話した後の感想では省く） */
const RANK_ONLY = /上位|上の方|上だ|上で終え|真ん中|まんなか|中くらい|中ほど|中位|だめだ|だめで|だめ。|負けた|負けちゃ|下の方|最下位|一番(上|下|だ|よ|！)|いちばん(上|下|！)/;

interface Cand { path: string; bag: Bag | undefined; key: string; w: number; x?: CharId; n?: number; match?: string; ng?: RegExp[]; /** 頭から省く文の数（相手がもう知っている説明） */ skip?: number }

const fits = (boxes: string[], ng: RegExp[]): boolean => !boxes.some((b) => ng.some((r) => r.test(b)));

/** まだ言っていない文だけにした候補（1 文ごと） */
function open(s: GameState, npc: NpcId, cands: Cand[]): { c: Cand; i: number; id: string }[] {
  const used = new Set(memOf(s).used);
  const living = s.actors[npc].house !== 'prison';
  return cands.flatMap((c) => (c.bag?.[c.key] ?? []).flatMap(([boxes], i) => {
    const id = `${npc}:${c.path}.${c.key}.${i}`;
    const ng = [...(c.ng ?? []), ...(living || c.path === 'abyss' || c.key === 'dinA' ? [] : [LIVING_ONLY])];
    return used.has(id) || !fits(boxes, ng) ? [] : [{ c, i, id }];
  }));
}

function take(s: GameState, npc: NpcId, cands: Cand[], salt: string, dry: boolean): { key: string; lines: [string, string][] } | null {
  const mem = memOf(s);
  const all = open(s, npc, cands);
  if (!all.length) return null;
  // 先に話の種類（候補）を重みで選び、その中の 1 文を選ぶ：文の多い種類にかたよらない
  const rng = Rng.derive(s.seed, `impress:${salt}:${s.day}:${npc}:${mem.used.length}`);
  const kinds = [...new Set(all.map((x) => x.c))];
  let r = rng.next() * kinds.reduce((a, c) => a + c.w, 0);
  const kind = kinds.find((c) => (r -= c.w) < 0) ?? kinds[kinds.length - 1];
  const hit = rng.pick(all.filter((x) => x.c === kind));
  if (!dry) mem.used.push(hit.id);
  const [boxes, expr] = kind.bag![kind.key][hit.i];
  return { key: `${kind.path}.${kind.key}`, lines: boxes.slice(kind.skip ?? 0).map((b) => [fill(s, npc, b, kind), expr]) };
}

function fill(s: GameState, npc: CharId, text: string, v: { x?: CharId; n?: number; match?: string }): string {
  const me = shortName(s, 'hero');
  const x = v.x ? shortName(s, v.x) : '';
  const vars: Record<string, string> = { you: me, youS: callS(npc, me), x, xS: x && callS(npc, x), n: String(v.n ?? ''), match: lineText(v.match ?? '') };
  return fillNames(fixCalls(npc, Object.entries(vars).reduce((t, [k, val]) => fillPerson(npc, t, k, val), heroAlt(lineText(text)))));
}

const liked = (s: GameState, a: CharId, b: CharId): boolean => rel(s, a, b).like >= IMPRESS.like || !!allied(s, a, b);
/** 話に出してよい相手（今も残っている人か主人公。去った人の話は gone・outL の役目） */
const canName = (s: GameState, f: Fact): boolean => !f.x || (!!s.actors[f.x]?.alive);

/** 直近のメインの競技の感想（自分に起きた事 → 順位）。only＝順位の段を合わせる時 */
function mainCands(s: GameState, npc: NpcId, w: Window, place?: 't' | 'm' | 'l'): Cand[] {
  const lm = lastMain(s);
  const bag = lm && NPCS[npc]?.main[lm.id];
  if (!lm || !bag) return [];
  const at = placeOf(lm.ranking, npc);
  if (!at) return [];
  const ng = [...(lm.today ? [] : [TODAY_ONLY]), ...(w === 'night' || w === 'watch' ? [BEFORE_ABYSS] : [])];
  const path = `main.${lm.id}`;
  return [
    { path, bag, key: place ?? at, w: 3, ng },
    // 先に並んでいる事実ほど話したい事（core/matchFacts.ts）
    ...factsOf(s, 'main', lm.day, npc).filter((f) => canName(s, f)).map((f, i): Cand => ({ path, bag, key: f.k, w: Math.max(1, 4 - i), x: f.x, n: f.n, ng: f.k === 'heroBoss' && !f.n ? [...ng, WHOLE_YEAR] : ng })),
  ];
}

/** 主人公の結果への一言 */
function heroCands(s: GameState, npc: NpcId, w: Window): Cand[] {
  const lm = lastMain(s);
  if (!lm) return [];
  const bag = NPCS[npc]?.hero, path = 'hero', out: Cand[] = [];
  const i = lm.ranking.indexOf('hero');
  const mine = s.actors.hero.house === 'prison', theirs = s.actors[npc].house === 'prison';
  if (lm.today && w !== 'watch') {
    const match = MATCHES[lm.id]?.name ?? 'クラウン・マッチ';
    if (i === 0) out.push({ path, bag, key: 'top', w: 5, match, ng: w === 'night' ? [BEFORE_ABYSS] : [] });
    else if (!mine && i >= Math.ceil(lm.ranking.length / 2)) out.push({ path, bag, key: 'low', w: 2, match });
    if (w === 'after' && mine && theirs) out.push({ path, bag, key: 'out', w: 3 });
  }
  // 奈落マッチから戻った主人公に、出ていなかった人から（棟が分かれているので、たいてい次の日の合流の時間）
  // その日の最初の一言だけ。昨夜もう会った人・決勝前夜から先は言わない（core/aftermath.ts metAfterAbyss）
  const back = w === 'morning' && !s.flags[backGreeted(s, npc)] && !metAfterAbyss(s, npc);
  if (back && lm.prison.includes('hero') && !lm.prison.includes(npc)) out.push({ path, bag, key: 'back', w: 6, ng: [TODAY_ONLY] });
  return out;
}

/** 奈落マッチの感想・これから出る人の話・脱落した人の話 */
function abyssCands(s: GameState, npc: NpcId, w: Window): Cand[] {
  const lm = lastMain(s);
  if (!lm) return [];
  const bag = NPCS[npc]?.abyss, path = 'abyss', out: Cand[] = [];
  if (w === 'after' || w === 'watch') {
    if (s.actors[npc].house === 'prison') { if (w === 'after') out.push({ path, bag, key: 'preA', w: 3 }); return out; }
    const m = clockMinutes(s);
    const b = s.broadcast?.day === s.day ? s.broadcast : null;
    const at = w === 'watch' && b && s.actors[npc].pos.room === 'dining' ? broadcastAt(b, m) : null;
    if (at?.final) return [{ path, bag, key: 'fin', w: 8 }];
    const st = at?.snap?.standings;
    // 点が並んでいるうちは、先頭・最下位と言わない
    if (st && st.length > 1 && st[0].v > st[1].v && st[0].id !== npc) out.push({ path, bag, key: 'lead', w: 5, x: st[0].id });
    if (st && st.length > 1 && st[st.length - 1].v < st[st.length - 2].v) out.push({ path, bag, key: 'last', w: 5, x: st[st.length - 1].id });
    // 「もうすぐ速報」は、始まる前だけ
    if (m >= CLOCK.prison - 20 && m < CLOCK.prison) out.push({ path, bag, key: 'wait', w: 5 });
    const go = aliveIds(s).filter((x) => x !== 'hero' && x !== npc && x !== twinOf(npc) && s.actors[x].house === 'prison');
    if (go.length) {
      const near = go.filter((x) => liked(s, npc, x));
      out.push({ path, bag, key: 'preL', w: near.length ? 3 : 1.5, x: Rng.derive(s.seed, `impress:go:${s.day}:${npc}`).pick(near.length ? near : go) });
    }
    return out;
  }
  if (!lm.prison.length) return out;
  const ng = lm.today ? [] : [TODAY_ONLY];
  const gone = lm.prison.find((x) => x !== 'hero' && !s.actors[x]?.alive);
  if (lm.prison.includes(npc)) {
    const book = factMem(s).prison;
    // 1 文目は「どんな競技だったか」の説明（全員この形）。同じ奈落マッチに出ていた主人公には、説明を省いて感想だけ話す。
    // 二人組の競技（q03）は、組んだ相手が主人公かもしれないので話さない（2026-12-25 通し：いっしょに出たロザリーが「数字の札で数を作る競技よ」と教えてきた）
    const together = lm.prison.includes('hero');
    if (book?.day === lm.day && !(together && book.match === 'q03')) out.push({ path, bag, key: book.match, w: 4, ng, skip: together ? 1 : 0 });
    const i = lm.prison.indexOf(npc), left = lm.prison.filter((x) => s.actors[x]?.alive);
    out.push({ path, bag, key: i === 0 ? 'win' : left.length >= 3 && left[left.length - 1] === npc ? 'edge' : 'ok', w: 3, ng });
    if (lm.prison.includes('hero')) out.push({ path, bag, key: 'heroWith', w: 3, ng });
    if (gone && gone !== twinOf(npc)) out.push({ path, bag, key: 'gone', w: 2, x: gone, ng });
  } else if (gone && gone !== twinOf(npc)) out.push({ path, bag, key: liked(s, npc, gone) ? 'outL' : 'outN', w: 4, x: gone, ng });
  return out;
}

/** いま館で起きている事（時刻・人数・部屋の人の多さ） */
function nowCands(s: GameState, npc: NpcId, w: Window): Cand[] {
  const bag = NPCS[npc]?.now, path = 'now', out: Cand[] = [];
  const m = clockMinutes(s), prison = s.actors[npc].house === 'prison';
  const add = (key: string, w0: number, n?: number) => out.push({ path, bag, key, w: w0, n });
  if (w === 'night') {
    if (m >= CLOCK.dinner - 25 && m < CLOCK.dinner) add(prison ? 'dinA' : 'din', 3);
    if (!prison && m >= CLOCK.bath && m < CLOCK.nightwear) add('bath', 3);
    if (m >= CLOCK.curfew - 45) add('late', 4);
  }
  if (w === 'morning' && s.phase === 'morning') {
    if (s.day >= 3) add('few', 2, aliveIds(s).length);
    if (m >= CLOCK.show - 30 && m < CLOCK.show) add('show', 3);
    if (m >= CLOCK.prep) add('noon', 4);
  }
  const room = s.actors.hero.pos.room;
  if (s.phase !== 'gather' && ROOMS[room] && !isPrivateRoom(room) && !isWashRoom(room) && s.actors[npc].pos.room === room) {
    const n = actorsIn(s, room).length;
    if (n >= IMPRESS.crowd) add('crowd', 1);
    else if (n === 2) add('alone', 1.5);
  }
  return out;
}

/** 会話の最初の一言。無ければ null（いつものあいさつ）。dry＝選ぶだけで、言ったことにしない */
export function takeImpression(s: GameState, npc: NpcId, dry = false): Impression | null {
  const w = windowOf(s);
  if (!w || !NPCS[npc] || !s.actors[npc]?.alive) return null;
  const mem = memOf(s), slot = `${s.day}:${w}:${npc}`, nth = mem.open[slot] ?? 0;
  const chance = nth ? IMPRESS.again : w === 'morning' ? IMPRESS.morning : 1;
  if (!dry) mem.open[slot] = nth + 1;
  if (Rng.derive(s.seed, `impress:roll:${slot}:${nth}`).next() >= chance) return null;
  const talk = [...mainCands(s, npc, w), ...heroCands(s, npc, w), ...abyssCands(s, npc, w)];
  const now = nowCands(s, npc, w);
  // 最初は試合の話を中心に、2 回目からは「いまの事」を多めに
  const got = take(s, npc, [...talk, ...now.map((c) => ({ ...c, w: c.w * (nth ? 3 : 0.5) }))], 'open', dry);
  if (!got) return null;
  // 次の日に、何の話か分からない文から始めない
  const [kind, id] = got.key.split('.');
  if (w === 'morning' && (kind === 'main' || (kind === 'abyss' && /^([pq]\d|win|edge|ok)/.test(id)))) {
    const [name, known] = kind === 'main' ? CALLED[id] ?? [MATCHES[id]?.name ?? '', /$^/] : ['奈落マッチ', /奈落/];
    const told = `${npc}:lead.${s.day}`;
    if (!mem.used.includes(told) && !got.lines.some((l) => known.test(l[0]))) {
      if (!dry) mem.used.push(told);
      got.lines.unshift([fill(s, npc, NPCS[npc].now.lead[0][0][0], { match: name }), 'normal']);
    }
  }
  return { ...got, window: w };
}

/** 相手から来る雑談の「試合の話」に続ける感想（順位の話のすぐ後。core/approachChat.ts） */
export function recapImpression(s: GameState, npc: NpcId, res: string, dry = false): [string, string][] | null {
  const w = windowOf(s);
  if (!w) return null;
  const cands = res === 'prison'
    ? abyssCands(s, npc, w).filter((c) => !['heroWith', 'gone', 'outL', 'outN'].includes(c.key))
    : mainCands(s, npc, w, res === 'good' ? 't' : res === 'bad' ? 'l' : 'm');
  const got = take(s, npc, cands, 'recap', dry);
  if (!got) return null;
  return got.lines.length > 1 && /\.[tml]$/.test(got.key) && RANK_ONLY.test(got.lines[0][0]) ? got.lines.slice(1) : got.lines;
}

// ---------------- NPC どうしの立ち話 ----------------

/** a が b に話しかける話題（本当に起きた事だけ）。返りの x は話に出る人 */
export function pairImpressions(s: GameState, a: CharId, b: CharId): { key: string; x?: CharId }[] {
  const lm = lastMain(s);
  if (!lm || !NPCS[a] || !NPCS[b]) return [];
  const out: { key: string; x?: CharId }[] = [];
  const m = clockMinutes(s);
  const gone = lm.prison.find((x) => x !== 'hero' && x !== twinOf(a) && x !== twinOf(b) && !s.actors[x]?.alive);
  if (gone) out.push({ key: 'gone', x: gone });
  if (lm.prison.includes(a) && lm.prison.includes(b)) out.push({ key: 'done' });
  // 競技の話はその日のうち（夜の部屋着の時間からは、いつもの話に戻す）
  if (!lm.today || m >= CLOCK.nightwear + 30) return out;
  if (lm.ranking[0] === b) out.push({ key: 'cong' });
  if (lm.ranking[0] === a) out.push({ key: 'brag' });
  if (placeOf(lm.ranking, b) === 'l' && placeOf(lm.ranking, a) !== 'l') out.push({ key: 'cheer' });
  if (NPCS[a].small[lm.id] && lm.ranking.includes(a) && lm.ranking.includes(b)) out.push({ key: lm.id });
  const PAIR: Record<string, Record<string, string>> = {
    cin: { fooled: 'fooled' }, ark: { died: 'arkInf' }, cg: { crashWith: 'crash' }, ls: { bed: 'bed' }, cbank: { caught: 'caught' },
    tb: { boom: 'boom', lied: 'lied' }, park: { lied: 'lied' }, fort: { clash: 'clash', lied: 'lied' },
  };
  for (const f of factsOf(s, 'main', lm.day, a)) if (f.x === b && PAIR[lm.id]?.[f.k]) out.push({ key: PAIR[lm.id][f.k] });
  return out;
}

/** 速報のモニターの前で、並んで見ている 2 人の一言（途中経過が出ている間だけ。app の速報の吹き出しから） */
export const watchPairOpen = (s: GameState, a: CharId, b: CharId): boolean =>
  s.phase === 'watch' && s.broadcast?.day === s.day && !!NPCS[a] && !!NPCS[b] && !broadcastAt(s.broadcast, clockMinutes(s)).final;

/** 立ち話の文（聞く側 0・打ち解けた返事 1・素っ気ない返事 2） */
export const pairLine = (s: GameState, who: CharId, key: string, i: 0 | 1 | 2, x?: CharId): string => fill(s, who, NPCS[who].small[key][i], { x });
