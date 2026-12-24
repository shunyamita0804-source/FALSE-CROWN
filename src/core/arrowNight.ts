/**
 * 生活イベント「アロー・ナイト」（仮の名前。docs/arrow_night.md、台詞は data/arrow_night.json）。
 *
 * 2026-12-03 本人の提案：世界の中のバラエティ番組で流行っている「選び合い」の遊び道具を、エミリーが家から持ってくる。
 * 夜の食卓に男女が向かい合って座る。お題は 4 問で、奇数問は男性、偶数問は女性が、向かいの誰か 1 人のボタンを押す（本人 12-03 22:23）。
 * せーので、選んだ人の席から相手の席へ点が「ピッピッピッ」と進む。片側 4 本だけなので一斉に進めても読める。
 * 誰が誰を選んだかは全員に見える（片思いもその後の会話のネタになる。本人 12-03 22:22）。
 * 両思いは、続く 2 問（1・2 問目、3・4 問目）で互いに選び合った組。3・4 問目は同じ「恋人にするなら」を男女で答える。
 *
 * 起きる条件（本人了承 12-03「特殊イベントいい感じ」＝叩きのおすすめ 3 点）
 * - 夜（19:00〜24:00 のうち ARROW.from〜ARROW.to）、主人公のいる棟の人が男女とも 2 人以上、人数の差が 2 人以内。
 * - 生活棟：エミリーが生活棟にいて、主人公がリビングにいる（ボード版）。
 * - 奈落棟：エミリーが奈落棟にいればボード版、いなければココかダニーが言い出す「手作り版」（紙のお題と指さし）。主人公は共同牢にいる。
 * - 生活棟・奈落棟それぞれ大会で 1 回まで。断ったら、別の夜にもう一度誘われる。
 * - 片側 5 人の時は 1 人が端に立つ（司会か見物）。エミリーがその側にいればエミリーが司会。主人公は必ず座る。
 *
 * NPC の選び方（主人公を特別扱いしない。結果は固定しない）：
 *   点 = 好意・信頼（お題ごとの重み）＋色恋の強さ × お題の色恋の重み × 好意 ＋ 少しのゆらぎ
 *   ヘレナは男性を「一番ましな人」（好意 − 警戒）で選ぶ。ロザリーは最後のお題（恋人）で腹黒さに応じて場をかき回すことがある。
 *
 * 全員の前で選ぶので、片思いの矢印も関係を少し動かす（選ばれた人は選んだ人へ少し好意。主人公の矢印は友好度）。
 * 誰が誰を選んだかは手帳の情報（tags arrow）に残り、翌日以降の会話のネタになる。
 */
import { partyTonight } from './birthday';
import { JOB_AFF, jobAffinity } from './heroJob';
import data from '../data/arrow_night.json';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { addFriend } from './friendship';
import { clockMinutes } from './clock';
import { addInfo, adjustRel, aliveIds, learn, rel, shortName } from './state';
import { Rng } from './rng';
import type { GameState, House } from './types';

export type ArrowLine = { t: string; v: string };
export interface ArrowPrompt { id: string; r: 1 | 2 | 3; text: string; read: string; w: { trust: number; like: number; romance: number } }
/**
 * 周りのリアクション（2026-12-22 本人「全員分用意して、男性陣・女性陣から2人ぐらいはリアクションの台詞を言う」）。
 * picked／pickedL＝選ばれた（L は「恋人にするなら」）、popular＝2 本以上来た、missed＝自分が選んだ人が別の人を選んだ、
 * same＝ほかの人と同じ相手を選んだ、watch／watchL＝ほかの人の選択を見て、tease＝ほかの 2 人の両思いを知らせる、end＝終わった後の感想。
 * 台詞に名前は入れない（そのまま録音できるように）。誰の事かは台詞の窓の名前の横に出す（arrowAboutText）
 */
export type ReactKey = 'fromHero' | 'none' | 'mutual' | 'picked' | 'pickedL' | 'popular' | 'missed' | 'same' | 'watch' | 'watchL' | 'tease' | 'end';
interface ArrowStyle { romance: number; lines: Partial<Record<'join' | 'pick1' | 'pick3' | ReactKey, ArrowLine>> }
export type HostKey = 'invite' | 'explain' | 'hostSelf' | 'round1' | 'round2' | 'round3' | 'round4' | 'turnM' | 'turnF' | 'press' | 'seeno' | 'mutual' | 'end';
export const ARROW_DATA = data as unknown as {
  prompts: ArrowPrompt[];
  host: Record<HostKey, ArrowLine>;
  /** エミリーがいない生活棟で、エミリーのケースを使って司会をする人の台詞（声なし） */
  hostBy: Partial<Record<NpcId, Partial<Record<HostKey, ArrowLine>>>>;
  hand: Partial<Record<NpcId, ArrowLine>>;
  standby: Partial<Record<NpcId, ArrowLine>>;
  handRead: ArrowLine;
  handSeeno: ArrowLine;
  styles: Partial<Record<NpcId, ArrowStyle>>;
  /** 手作り版（紙と指さし。ボタンの機械が無い）での言い替え */
  handLines: Partial<Record<NpcId, ArrowStyle['lines']>>;
};

export const EMILY = 'npc_09_asahina' as NpcId;
const HELENA = 'npc_15_helena' as NpcId;
const ROSALIE = 'npc_11_kisaragi' as NpcId;
/** 手作り版を言い出す人（この順で、奈落棟にいる人） */
const HAND_LEADERS = ['npc_03_kurose', 'npc_07_tachibana'] as NpcId[];
/**
 * 生活棟でボタンの箱を使う司会（この順で、生活棟にいる人）。エミリーが持ち込んだ物だが、エミリーが奈落棟や脱落でいない夜は、
 * リビングに置いていったケースをココかダニーが使う（2026-12-04 本人「ココでも可」。決まった 1 人がいないと起きない形にしない）
 */
export const BOARD_LEADERS = [EMILY, 'npc_03_kurose', 'npc_07_tachibana'] as NpcId[];

/** 調整値（仮。遊んでから直す） */
export const ARROW = {
  /** 誘われる時刻（分）。夕食の後から消灯の少し前まで */
  from: 21 * 60 + 30,
  to: 23 * 60,
  /** 起きる日の上限（人数が減った終盤は起こさない） */
  lastDay: 8,
  /** 片側の席の数 */
  seats: 4,
  /** 主人公がボタンを押せる時間（ms） */
  pressMs: 10_000,
  /** 主人公が矢印を出した相手への友好度（1〜4 問目） */
  friendPick: [2, 2, 3, 3],
  /** 両思いの上乗せ（前半の組・後半の組） */
  friendMutual: [3, 4],
  /** 矢印を向けられた人から、向けた人への好意（主人公も NPC も同じ） */
  flattered: 1,
  /** NPC どうしの両思い */
  npcMutual: 3,
  /** やきもち（最後のお題で、自分が矢印を出した好きな相手が、主人公に矢印を出した人から主人公へ。両思いならもう少し） */
  jealous: -2,
  jealousMutual: -3,
  /** やきもちを焼く好意の下限 */
  jealousLike: 40,
  /** 奈落棟で遊んだ時の団結 */
  unity: 6,
  /** ゆらぎの大きさ */
  noise: 0.18,
} as const;

export interface ArrowSetup {
  wing: House;
  mode: 'board' | 'hand';
  /** 進行役（お題を読む人）。ボード版はエミリー、手作り版はココかダニー */
  leader: NpcId;
  /** 上の列（主人公の向かい）と下の列（主人公の側）。左から席 1〜4 */
  top: CharId[];
  bottom: CharId[];
  /** 端に立つ人（司会か見物） */
  standing: NpcId | null;
  /** お題 4 問（1・2 問目は軽いお題を 1 つずつ、3・4 問目は同じ「恋人にするなら」）。奇数問は男性、偶数問は女性が選ぶ */
  prompts: ArrowPrompt[];
  key: string;
}

const genderOf = (s: GameState, id: CharId): 'm' | 'f' => (id === 'hero' ? s.hero.gender : NPC_BY_ID[id as NpcId].gender);
const doneKey = (wing: House) => `arrow:${wing}`;
const declineKey = (s: GameState) => `arrowNo:${s.day}`;

/** 棟の今の顔ぶれ（主人公を含む） */
function wingMembers(s: GameState, wing: House): CharId[] {
  return aliveIds(s).filter((id) => s.actors[id].house === wing);
}

/** いま誘われる条件がそろっているか（時刻と部屋は見ない）。そろっていれば席の割り当て */
export function arrowSetup(s: GameState, opts: { ignoreDone?: boolean } = {}): ArrowSetup | null {
  const wing = s.actors.hero.house;
  if (!wing || !s.actors.hero.alive || s.day > ARROW.lastDay) return null;
  if (!opts.ignoreDone && (s.flags[doneKey(wing)] || s.flags[declineKey(s)])) return null;
  // 誕生日会の夜は起こさない（1 夜に大きな出来事は 1 つ）
  if (!opts.ignoreDone && (partyTonight(s) || s.flags[`big:${s.day}`])) return null;
  const members = wingMembers(s, wing);
  const emilyHere = members.includes(EMILY);
  let mode: 'board' | 'hand';
  let leader: NpcId;
  const boardLeader = wing === 'living' ? BOARD_LEADERS.find((n) => members.includes(n)) : undefined;
  if (emilyHere) { mode = 'board'; leader = EMILY; }
  else if (boardLeader) { mode = 'board'; leader = boardLeader; }
  else if (wing === 'prison') {
    const l = HAND_LEADERS.find((n) => members.includes(n));
    if (!l) return null;
    mode = 'hand'; leader = l;
  } else return null;
  const men = members.filter((id) => genderOf(s, id) === 'm');
  const women = members.filter((id) => genderOf(s, id) === 'f');
  if (men.length < 2 || women.length < 2 || Math.abs(men.length - women.length) > 2) return null;
  const rng = Rng.derive(s.seed, `arrow:${s.day}:${wing}`);
  // 片側 5 人：1 人が端に立つ。エミリーがその側にいれば司会、いなければ乗り気の薄い人（追従性の低い人）
  let standing: NpcId | null = null;
  const trim = (side: CharId[]): CharId[] => {
    if (side.length <= ARROW.seats) return side;
    const npcs = side.filter((id): id is NpcId => id !== 'hero');
    standing = npcs.includes(leader) && mode === 'board' ? leader
      : [...npcs].sort((a, b) => (NPC_BY_ID[a].personality.followership ?? 50) - (NPC_BY_ID[b].personality.followership ?? 50) || a.localeCompare(b))[0];
    return side.filter((id) => id !== standing);
  };
  const mSeat = trim(men);
  const wSeat = trim(women);
  if (mSeat.length > ARROW.seats || wSeat.length > ARROW.seats) return null;
  const mine = s.hero.gender === 'm' ? mSeat : wSeat;
  const other = s.hero.gender === 'm' ? wSeat : mSeat;
  // 席順はその夜で決まる（主人公の席もばらばら）
  const pick = (r: number) => ARROW_DATA.prompts.filter((p) => p.r === r);
  return {
    wing, mode, leader, standing,
    top: rng.shuffle([...other]),
    bottom: rng.shuffle([...mine]),
    prompts: [...rng.shuffle([...pick(1), ...pick(2)]).slice(0, 2), ...Array(2).fill(rng.pick(pick(3)))],
    key: `${s.day}:${wing}`,
  };
}

/** 時刻の窓の中か */
export const arrowTime = (s: GameState): boolean => s.phase === 'night' && clockMinutes(s) >= ARROW.from && clockMinutes(s) < ARROW.to;

/** 主人公がいるべき部屋（生活棟はリビング、奈落棟は共同牢） */
export const arrowRoom = (wing: House): string => (wing === 'living' ? 'dining' : 'prison_cells');

/** 1 人が向かいの誰を選ぶか（null＝押さない） */
export function npcChoice(s: GameState, chooser: NpcId, targets: CharId[], p: ArrowPrompt, rng: Rng): CharId | null {
  if (!targets.length) return null;
  const st = ARROW_DATA.styles[chooser];
  const romance = st?.romance ?? 0.4;
  const pers = NPC_BY_ID[chooser].personality;
  // ロザリー：最後のお題（恋人）で、腹黒さに応じて「場をかき回す」（いちばん意外な人へ）
  if (chooser === ROSALIE && p.r === 3 && rng.chance((pers.scheming ?? 50) / 250)) {
    return [...targets].sort((a, b) => rel(s, chooser, a).like - rel(s, chooser, b).like)[0];
  }
  let best: CharId | null = null;
  let bestV = -Infinity;
  for (const t of targets) {
    const r = rel(s, chooser, t);
    const like = r.like / 100;
    const trust = r.trust / 100;
    let v: number;
    if (chooser === HELENA && genderOf(s, t) === 'm') v = like - r.wary / 100 - r.hostility / 100; // 消去法
    else v = p.w.like * like + p.w.trust * trust + p.w.romance * romance * Math.max(0, like);
    // 主人公の職業の好き嫌い（core/heroJob.ts の JOB_AFF。♥の人は恋のお題でもう少し）
    if (t === 'hero') {
      const a = jobAffinity(s, chooser);
      v += a.v * JOB_AFF.arrow + (a.heart && a.v > 0 ? a.v * JOB_AFF.heart * romance * p.w.romance : 0);
    }
    v += rng.gauss(0, ARROW.noise);
    if (v > bestV) { bestV = v; best = t; }
  }
  return best;
}

export interface ArrowRound {
  prompt: ArrowPrompt;
  /** 席の人 → 選んだ人（null＝押さなかった） */
  picks: Partial<Record<CharId, CharId | null>>;
  /** 両思いの組 */
  mutual: [CharId, CharId][];
}

/** 男性の席・女性の席 */
export function arrowSides(s: GameState, st: ArrowSetup): { men: CharId[]; women: CharId[] } {
  const topMen = st.top.length ? genderOf(s, st.top[0]) === 'm' : s.hero.gender !== 'm';
  return topMen ? { men: st.top, women: st.bottom } : { men: st.bottom, women: st.top };
}

/** その問で選ぶ側（奇数問＝男性、偶数問＝女性。q は 0 から） */
export const arrowTurn = (q: number): 'm' | 'f' => (q % 2 === 0 ? 'm' : 'f');
export const arrowChoosers = (s: GameState, st: ArrowSetup, q: number): CharId[] => (arrowTurn(q) === 'm' ? arrowSides(s, st).men : arrowSides(s, st).women);

/** 席に着いた回数。途中で閉じて開き直すと最初からなので、2 回目からは NPC の選び方を引き直す（見てから合わせて両思いにできないように） */
export const arrowTryKey = (st: ArrowSetup): string => `arrowTry:${st.key}`;

/** 1 問の NPC の選択（選ぶ側だけ。主人公の選択には左右されない。主人公の分は null のまま） */
export function npcPicks(s: GameState, st: ArrowSetup, q: number): Partial<Record<CharId, CharId | null>> {
  const p = st.prompts[q];
  const again = Number(s.flags[arrowTryKey(st)] ?? 0);
  const rng = Rng.derive(s.seed, `arrow:${st.key}:r${q}${again > 1 ? `:t${again}` : ''}`);
  const picks: Partial<Record<CharId, CharId | null>> = {};
  for (const id of arrowChoosers(s, st, q)) {
    const across = st.top.includes(id) ? st.bottom : st.top;
    picks[id] = id === 'hero' ? null : npcChoice(s, id as NpcId, across, p, rng);
  }
  return picks;
}

/** 選択がそろった 1 問。偶数問（q が奇数）では、直前の問と合わせて両思いの組を出す */
export function finishRound(st: ArrowSetup, q: number, picks: Partial<Record<CharId, CharId | null>>, prev?: ArrowRound): ArrowRound {
  const mutual: [CharId, CharId][] = [];
  if (prev && q % 2 === 1) {
    for (const [a, b] of Object.entries(prev.picks) as [CharId, CharId | null][]) if (b && picks[b] === a) mutual.push([a, b]);
  }
  return { prompt: st.prompts[q], picks, mutual };
}

/** 1 問の NPC の選択を決め、主人公の選択と合わせる（偶数問は prev を渡すと両思いも出す） */
export function playRound(s: GameState, st: ArrowSetup, q: number, heroPick: CharId | null, prev?: ArrowRound): ArrowRound {
  const picks = npcPicks(s, st, q);
  if ('hero' in picks) picks.hero = heroPick;
  return finishRound(st, q, picks, prev);
}

/** 4 問をまとめて進める（テスト・自動進行用） */
export function playAll(s: GameState, st: ArrowSetup, heroPick: (q: number) => CharId | null): ArrowRound[] {
  const out: ArrowRound[] = [];
  st.prompts.forEach((_, q) => out.push(playRound(s, st, q, heroPick(q), out[q - 1])));
  return out;
}

/** 1 問で、それぞれが受け取った矢印の本数 */
export function arrowCounts(rd: ArrowRound): Map<CharId, number> {
  const got = new Map<CharId, number>();
  for (const v of Object.values(rd.picks)) if (v) got.set(v, (got.get(v) ?? 0) + 1);
  return got;
}

/** 1 つのリアクション：誰が・どの種類の台詞を・誰の事で言うか */
export interface ArrowReact { id: NpcId; key: ReactKey; a?: CharId; b?: CharId; n?: number }
/** 話した回数（少ない人から順に話す。進行役は合図でずっと話しているので後回し）と、言い終えた台詞 */
export interface ArrowVoices { spoke: Map<CharId, number>; used: Set<string> }
export function newVoices(st: ArrowSetup): ArrowVoices {
  return { spoke: new Map<CharId, number>([[st.leader, 3]]), used: new Set() };
}
const canSay = (v: ArrowVoices, id: CharId, key: ReactKey): boolean => id !== 'hero' && !v.used.has(`${id}:${key}`) && !!styleLine(id, key);
export function markSaid(v: ArrowVoices, id: CharId, key: string): void {
  v.spoke.set(id, (v.spoke.get(id) ?? 0) + 1);
  v.used.add(`${id}:${key}`);
}
/** まだ話していない人を先に（同じなら引いた順）。st の全員のうち NPC だけ */
export function quietFirst(v: ArrowVoices, ids: (CharId | null)[], rng: Rng): NpcId[] {
  const npcs = ids.filter((id): id is NpcId => !!id && id !== 'hero');
  return rng.shuffle([...npcs]).sort((x, y) => (v.spoke.get(x) ?? 0) - (v.spoke.get(y) ?? 0));
}

/** その人が、いまの 1 問について言える事（言いたい順）。どれも画面で起きた事そのまま */
function reactsOf(st: ArrowSetup, id: NpcId, rounds: ArrowRound[], q: number, rng: Rng): ArrowReact[] {
  const rd = rounds[q];
  const lover = rd.prompt.r === 3;
  const out: ArrowReact[] = [];
  const mine = rd.picks[id];
  const from = (Object.entries(rd.picks) as [CharId, CharId | null][]).filter(([, b]) => b === id).map(([a]) => a);
  for (const [a, b] of rd.mutual) if (a !== id && b !== id) out.push({ id, key: 'tease', a, b });
  if (id in rd.picks) {
    const rival = (Object.entries(rd.picks) as [CharId, CharId | null][]).find(([a, b]) => a !== id && !!b && b === mine);
    if (rival) out.push({ id, key: 'same', a: rival[0], b: mine! });
  } else if (id !== st.standing) {
    // 選ばれる側
    if (from.includes('hero')) out.push({ id, key: 'fromHero', a: 'hero' });
    if (from.length >= 2) out.push({ id, key: 'popular', n: from.length });
    else if (from.length === 1 && from[0] !== 'hero') out.push({ id, key: lover ? 'pickedL' : 'picked', a: from[0] });
    // 前の問で自分が選んだ人が、この問で別の人を選んだ
    const want = q % 2 === 1 ? rounds[q - 1]?.picks[id] : null;
    const went = want ? rd.picks[want] : null;
    if (want && went && went !== id) out.push({ id, key: 'missed', b: want });
    if (!from.length) out.push({ id, key: 'none' });
  }
  // ほかの人の選択を見て（自分が関わらない組）
  const others = rng.shuffle((Object.entries(rd.picks) as [CharId, CharId | null][]).filter(([a, b]) => b && a !== id && b !== id));
  if (others.length) out.push({ id, key: lover ? 'watchL' : 'watch', a: others[0][0], b: others[0][1]! });
  return out;
}

/** 両思いが出た時の言い手（進行役の合図・当人・ほかの人の知らせ） */
export interface MutualPlan { host: boolean; own: ArrowReact[]; tease: ArrowReact[] }
/**
 * 両思いの知らせ方（2026-12-22 本人：進行役が自分の両思いを司会の台詞で言い、続けて自分の反応も言うのはおかしい）。
 * - 進行役が当人でなければ、進行役が「両思い、出た」と言う。
 * - 進行役が当人なら合図は言わず、当人の反応だけ。ほかにも組があれば、その組は別の人が知らせる。
 * - 当人の反応：1 組なら 2 人とも、2 組以上なら 1 組につき 1 人（長くしない）。
 */
export function mutualPlan(st: ArrowSetup, rd: ArrowRound, v: ArrowVoices, rng: Rng): MutualPlan {
  const own: ArrowReact[] = [];
  const tease: ArrowReact[] = [];
  const parties = new Set<CharId>(rd.mutual.flat());
  const host = !!rd.mutual.length && !parties.has(st.leader);
  for (const [a, b] of rd.mutual) {
    const mine = quietFirst(v, [a, b], rng).filter((id) => canSay(v, id, 'mutual'));
    // 進行役の組は、進行役の反応を必ず入れる
    if ([a, b].includes(st.leader)) mine.sort((x, y) => Number(y === st.leader) - Number(x === st.leader));
    for (const id of mine.slice(0, rd.mutual.length > 1 ? 1 : 2)) own.push({ id, key: 'mutual', a: id === a ? b : a });
    if (parties.has(st.leader) && ![a, b].includes(st.leader)) {
      const w = quietFirst(v, [...st.top, ...st.bottom, st.standing], rng).find((id) => !parties.has(id) && canSay(v, id, 'tease') && !tease.some((t) => t.id === id));
      if (w) tease.push({ id: w, key: 'tease', a, b });
    }
  }
  return { host, own, tease };
}

/**
 * 1 問が終わった後のリアクション：男性 1 人・女性 1 人（2 人くらい。全員だと長い）。まだ話していない人から順に回す。
 * 主人公に選ばれた人は、その性別の番で必ず話す。両思いの当人は別（mutualPlan）なので入れない。teased＝mutualPlan で両思いを知らせた人の分
 */
export function reactPlan(s: GameState, st: ArrowSetup, rounds: ArrowRound[], q: number, v: ArrowVoices, rng: Rng, teased: ArrowReact[] = []): ArrowReact[] {
  const rd = rounds[q];
  // この問でもう話した人（両思いの当人と、別の組を知らせた人）は入れない
  const parties = new Set<CharId>([...rd.mutual.flat(), ...teased.map((r) => r.id)]);
  const out: ArrowReact[] = [];
  const target = rd.picks.hero ?? null;
  const all = [...st.top, ...st.bottom, st.standing];
  const sides = (['m', 'f'] as const).map((g) => all.filter((id): id is NpcId => !!id && id !== 'hero' && !parties.has(id) && genderOf(s, id) === g));
  // 主人公が選んだ人の側から話す
  if (target && sides[1].includes(target as NpcId)) sides.reverse();
  for (const side of sides) {
    const order = quietFirst(v, side, rng);
    if (target && order.includes(target as NpcId)) order.sort((x, y) => Number(y === target) - Number(x === target));
    for (const id of order) {
      const said = (r: ArrowReact) => out.some((o) => o.key === r.key || (r.key.startsWith('watch') && o.a === r.a && o.b === r.b));
      const list = reactsOf(st, id, rounds, q, rng).filter((r) => canSay(v, id, r.key) && !(r.key === 'tease' && teased.length));
      // 同じ種類の台詞が続かないように。両思いの知らせ（tease）は 1 回だけ
      const r = (id === target && list.find((x) => x.key === 'fromHero')) || list.find((x) => !said(x)) || list.find((x) => x.key !== 'tease');
      if (!r) continue;
      out.push(r);
      break;
    }
  }
  return out;
}

/** 終わった後の感想：男女 1 人ずつ（話していない人から。進行役は自分の締めがあるので入れない） */
export function endPlan(s: GameState, st: ArrowSetup, v: ArrowVoices, rng: Rng): ArrowReact[] {
  const order = quietFirst(v, [...st.top, ...st.bottom, st.standing].filter((id) => id !== st.leader), rng).filter((id) => canSay(v, id, 'end'));
  return (['m', 'f'] as const).map((g) => order.find((id) => genderOf(s, id) === g)).filter((id): id is NpcId => !!id).map((id) => ({ id, key: 'end' as const }));
}

/** 台詞の窓の、名前の横に出す「誰の事か」（台詞に名前を入れない代わり） */
export function arrowAboutText(s: GameState, r: ArrowReact): string {
  const nm = (x?: CharId) => (x === 'hero' ? s.hero.name : x ? shortName(s, x) : '');
  switch (r.key) {
    case 'fromHero': case 'picked': case 'pickedL': return `${nm(r.a)}に選ばれた`;
    case 'popular': return `${r.n}人に選ばれた`;
    case 'missed': return `選んだ${nm(r.b)}は、別の人を選んだ`;
    case 'same': return `${nm(r.a)}と同じく、${nm(r.b)}を選んだ`;
    case 'watch': case 'watchL': return `${nm(r.a)} → ${nm(r.b)} を見て`;
    case 'tease': return `${nm(r.a)}と${nm(r.b)}が両思い`;
    case 'mutual': return `${nm(r.a)}と両思い`;
    case 'none': return '誰からも選ばれなかった';
    default: return '';
  }
}

/** 2 問の結果をまとめて当てる（友好度・好意・やきもち・記録・団結）。全員の前で選ぶので、片思いの矢印も見えている */
export function resolveArrow(s: GameState, st: ArrowSetup, rounds: ArrowRound[]): void {
  s.flags[doneKey(st.wing)] = s.day;
  const seated = [...st.top, ...st.bottom];
  const watchers = [...seated, ...(st.standing ? [st.standing] : [])];
  rounds.forEach((rd, i) => {
    const tag = `arrow:${st.key}:r${i}`;
    for (const [a, b] of Object.entries(rd.picks) as [CharId, CharId | null][]) {
      if (!b) continue;
      // 矢印を向けられた人は、向けた人へ少し好意（主人公も NPC も同じ）
      adjustRel(s, b, a, { like: ARROW.flattered });
      if (a === 'hero') addFriend(s, 'hero', b, ARROW.friendPick[i] ?? 2, tag);
    }
    for (const [a, b] of rd.mutual) {
      if (a === 'hero' || b === 'hero') addFriend(s, 'hero', a === 'hero' ? b : a, ARROW.friendMutual[Math.floor(i / 2)] ?? 3, `${tag}:m`);
      else { adjustRel(s, a, b, { like: ARROW.npcMutual }); adjustRel(s, b, a, { like: ARROW.npcMutual }); }
    }
    // やきもち（最後の組：恋人にするなら）：自分が矢印を出した好きな相手が、主人公へ矢印を出していた
    if (rd.prompt.r === 3 && i % 2 === 1) {
      const both = { ...rounds[i - 1]?.picks, ...rd.picks };
      for (const y of seated) {
        const partner = both[y];
        if (y === 'hero' || !partner || partner === 'hero' || both[partner] !== 'hero') continue;
        if (rel(s, y, partner).like < ARROW.jealousLike) continue;
        adjustRel(s, y, 'hero', { like: both.hero === partner ? ARROW.jealousMutual : ARROW.jealous });
      }
    }
  });
  // 記録：その場の全員が見た事実（手帳の情報に残る。翌日以降の会話のネタ）
  const lines: string[] = [];
  for (const rd of rounds) for (const [a, b] of rd.mutual) lines.push(`${shortName(s, a)}と${shortName(s, b)}が両思い`);
  const picks = rounds.map((rd) => {
    const ps = (Object.entries(rd.picks) as [CharId, CharId | null][]).filter(([, b]) => b).map(([a, b]) => `${shortName(s, a)}→${shortName(s, b!)}`);
    return `「${rd.prompt.text}」は ${ps.join('・') || 'なし'}`;
  });
  const text = `アロー・ナイト（DAY${s.day}）：${lines.length ? lines.join('、') : '両思いはなし'}。${picks.join('。')}。`;
  const about = [...new Set(rounds.flatMap((rd) => rd.mutual.flat()))];
  const info = addInfo(s, { kind: 'fact', text, truth: true, about: about.length ? about : seated.slice(0, 2), source: 'public', value: 1, tags: ['arrow', 'sighting'], data: { rounds: rounds.map((rd) => ({ prompt: rd.prompt.id, picks: rd.picks })) } });
  for (const w of watchers) learn(s, w, info.id, w === 'hero' ? 'self' : 'public', 1);
  // 奈落棟：団結が上がる
  if (st.wing === 'prison' && s.wing) s.wing.unity = Math.min(100, s.wing.unity + ARROW.unity);
}

/** 断った：その夜はもう誘われない（別の夜にもう一度） */
export function declineArrow(s: GameState): void { s.flags[declineKey(s)] = true; }

/** 席の人の台詞（その人の台詞が無ければ null） */
export function styleLine(id: CharId, k: keyof ArrowStyle['lines'], hand = false): ArrowLine | null {
  if (id === 'hero') return null;
  const alt = hand ? ARROW_DATA.handLines[id as NpcId]?.[k] : null;
  if (alt) return alt;
  return ARROW_DATA.styles[id as NpcId]?.lines[k] ?? null;
}

/** ボタンの箱の司会の台詞（エミリーは声つきの本来の台詞、ほかの人は hostBy、無ければエミリーの文を声なしで） */
export function hostLine(leader: NpcId, k: HostKey): ArrowLine {
  if (leader === EMILY) return ARROW_DATA.host[k];
  return ARROW_DATA.hostBy[leader]?.[k] ?? { t: ARROW_DATA.host[k].t, v: '' };
}
