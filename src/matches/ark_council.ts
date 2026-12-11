/**
 * PANDEMIC ARK 会議の作り直し（2026-12-10 本人了承、docs/ark_council.md）。
 * 「真相の推理」ではなく「票を動かす場」：状況 → 議題（弁明・庇い・主張・反応）→ 根回し → 匿名投票 → 約束の破り。
 * NPC は自分の目撃・公開の発言と記録・性格・友好度/信用度だけで判断する。裏の役職・他人の投票は読まない。
 * 主人公への補正はない。結果を決め打ちしない（試作の forceTarget は画面確認用で、本番では使わない）。
 */
import { NPC_BY_ID, NEUTRAL_PERSONALITY, displayName, type CharId, type NpcId, type Personality } from '../data/characters';
import { Rng, type RngState } from '../core/rng';
import { councilText, type CouncilKey } from './ark_council_lines';
import { ARK2_AREAS } from './ark_deduction_layout';

export const C_AREAS: string[] = ARK2_AREAS.map((a) => a.name);

export type CRole = 'citizen' | 'inspector' | 'spreader' | 'insider';
export type CSlot = 0 | 1 | 2;
export const C_SLOT_WORD = ['始まってすぐ', '真ん中あたり', '終わりぎわ'] as const;
export const C_RULES = {
  situation: 15000,
  agenda: 130000,
  topic: 48000,
  topicMin: 30000,
  step: 3600,
  heroWait: 16000,
  nemawashi: 60000,
  vote: 45000,
  cards: 3,
  maxTopics: 3,
  maxClaims: 2,
} as const;
/** 根拠の重さ（疑いの動き）。記録・検査＞すぐ近くの目撃＞目撃＞根拠なし */
export const C_WEIGHT: Record<CGrounds, number> = { record: 24, scan: 26, near: 22, saw: 14, none: 5, passage: 30 };
/** 根拠のない庇いの重み（none の 5 を上書き。2026-12-11 調整、docs/ark_council.md の「疑いの晴れ方」） */
export const C_COVER_NONE = 8;
/**
 * 庇いの効き目は、庇った人の能力で決まる（2026-12-11 本人：論理が強ければ論理っぽく、交渉なら交渉っぽく、観察ならルートや様子から）。
 * 論理・交渉・観察のうち一番高い値 x で、根拠なしの庇いは (0.55 + 0.09x) 倍（能力 3→0.82、5→1.0、8→1.27、10→1.45）。
 * 目撃などの根拠がある庇いは根拠が主なので、(0.85 + 0.03x) 倍だけ。受けたふりの生ぬるい庇いは 0.3 倍。
 */
export type CCoverStyle = 'logic' | 'nego' | 'obs';
export function cCoverSkill(id: CharId): { style: CCoverStyle; v: number } {
  const st = id === 'hero' ? undefined : NPC_BY_ID[id as NpcId]?.stats;
  if (!st) return { style: 'logic', v: 5 };
  const list: [CCoverStyle, number][] = [['logic', st.logic ?? 5], ['nego', st.negotiation ?? 5], ['obs', st.observation ?? 5]];
  list.sort((a, b) => b[1] - a[1]);
  return { style: list[0][0], v: list[0][1] };
}
export const C_COVER_WEAK = 0.3;
/** 市民側が「庇って」を受けるかの基準（友好度・信用度・思いやり・義理・自分の疑いに足す。docs/ark_council.md） */
export const C_COVER_ACCEPT = 4;
/** 仲の良い相手には票を入れにくい：友好度 55 を超えた分 × この値を「追放したい度」から引く（市民側のみ） */
export const C_FRIEND_VOTE = 0.3;
/** 感染者・内通者が検査官を騙って「陽性」と言う確率（1会議に1回まで） */
export const C_FAKE_SCAN = 0.2;
/**
 * 議題になった人が「検査官は私。〇〇は陽性だった」と名乗る、最後の切り札（2026-12-11 本人）。
 * 追い詰められてからの名乗りは割り引いて聞く（陽性の重み ×C_SELF_CLAIM_K）。信じた人は本人の疑いを C_SELF_CLAIM_CLEAR 下げる。
 * 本物の検査官が生きていれば対抗され、2人のうち信用の低い方（たいてい名乗った本人）が強く疑われる
 */
export const C_SELF_CLAIM_K = 0.6;
export const C_SELF_CLAIM_CLEAR = 12;
export const C_LATE_CLAIM = 15;
/** 騙りから本物の対抗までの間（ミリ秒） */
export const C_COUNTER_DELAY = 1800;
export const C_GROUNDS_RANK: Record<CGrounds, number> = { record: 3, scan: 3, near: 2, saw: 2, none: 0, passage: 3 };

/** passage＝秘密通路を使うところを見た（感染者しか使えないので強い根拠。本番 ARK の探索の記憶から、2026-12-11） */
export type CGrounds = 'record' | 'scan' | 'near' | 'saw' | 'none' | 'passage';
export interface CFact {
  id: number;
  /** saw＝見た／near＝亡くなった人のすぐ近くにいた／scan＝検査／record＝施設の記録（公開） */
  kind: 'saw' | 'near' | 'scan' | 'record' | 'passage';
  owner: CharId | null;
  who: CharId;
  area: string;
  slot: CSlot;
  other?: CharId;
  positive?: boolean;
  fake?: boolean;
}
export type CLineKind = 'raise' | 'defend' | 'dodge' | 'deflect' | 'askCover' | 'cover' | 'refuse' | 'claim' | 'contradict' | 'counter' | 'close';
export interface CLine {
  id: number;
  at: number;
  from: CharId | 'system';
  kind: CLineKind;
  target?: CharId;
  other?: CharId;
  fact?: CFact;
  grounds: CGrounds;
  /** 議題の人への向き：+1＝疑いを強める、-1＝弱める、0＝どちらでもない */
  dir: 1 | -1 | 0;
  text: string;
  agree: CharId[];
  doubt: CharId[];
  contradicted?: boolean;
  /** 庇いの効き目の倍率（庇った人の能力・受けたふり）。無ければ 1 */
  power?: number;
  /** 根拠のない庇いの言い方（画面の札に出す） */
  style?: CCoverStyle | 'weak';
  /** 検査の話（scan）に、もう「検査官は私」と対抗が出た */
  countered?: boolean;
  /** 議題になった本人が「検査官は私」と名乗った（最後の切り札） */
  selfClaim?: boolean;
  /** 対抗した相手の名乗りが、追い詰められてからの名乗り（selfClaim）だった */
  late?: boolean;
}
export interface CTopic {
  target: CharId;
  raiser: CharId;
  slot: CSlot;
  area: string;
  lines: CLine[];
  startAt: number;
  before: number;
  after?: number;
  verdict?: 'up' | 'down' | 'flat';
  step: 'raise' | 'defense' | 'cover' | 'claims' | 'close' | 'done';
  nextAt: number;
  coverAsked?: CharId;
  coverBy?: CharId;
  claims: number;
  deflected?: CharId;
  raiseFact?: CFact;
  raiseGrounds: CGrounds;
  /** この議題で、腹黒い感染者・内通者が検査官を騙れる（議題の始めに1回だけ決める） */
  fakeScanOk?: boolean;
  /** 本物の検査官が、ひと呼吸おいてから対抗する（名乗りと対抗が同時に出ると、場面が伝わらない） */
  pendingCounter?: { by: CharId; line: number; at: number };
}
export type CDealKind = 'promise' | 'request' | 'alliance';
export interface CDeal {
  id: number;
  kind: CDealKind;
  from: CharId;
  to: CharId;
  vote: CharId;
  accepted: boolean | null;
  /** 投票先をそろえると約束した人 */
  binds: CharId[];
  at: number;
  text?: string;
  reply?: string;
}
export type CPrompt =
  | { kind: 'defense'; until: number }
  | { kind: 'coverAsk'; asker: CharId; until: number }
  | { kind: 'deal'; deal: number; until: number };
export interface CNotice { to: CharId; kind: 'betrayed' | 'betrayedSome'; who: CharId[]; vote: CharId; missing: number }
export interface CBreak { who: CharId; to: CharId; vote: CharId; voted: CharId | 'skip'; noticed: boolean }
export interface CPerson { role: CRole; alive: boolean; mates: CharId[]; route: [string, string, string]; gender: 'm' | 'f' }
export type CPhase = 'situation' | 'agenda' | 'nemawashi' | 'vote' | 'result';
export interface CouncilState {
  rng: RngState;
  t: number;
  phase: CPhase;
  phaseAt: number;
  agendaAt: number;
  heroName: string;
  round: number;
  players: CharId[];
  dead: CharId[];
  deathArea: string;
  supplies: [number, number];
  p: Partial<Record<CharId, CPerson>>;
  facts: CFact[];
  rel: Partial<Record<CharId, Partial<Record<CharId, { f: number; c: number }>>>>;
  susp: Partial<Record<CharId, Partial<Record<CharId, number>>>>;
  topics: CTopic[];
  maxTopics: number;
  forceTarget?: CharId;
  /** 試作の画面確認用：議題の人が主人公に「庇って」と頼む。本番では使わない */
  demoAskHero?: boolean;
  seq: number;
  prompt?: CPrompt;
  cards: number;
  deals: CDeal[];
  red?: { mate: CharId; options: CharId[]; pick?: CharId; line: string };
  ballots: Partial<Record<CharId, CharId | 'skip'>>;
  counts?: Partial<Record<CharId | 'skip', number>>;
  exiled?: CharId | null;
  notices: CNotice[];
  breaks: CBreak[];
  heroReact: Record<number, 'agree' | 'doubt'>;
  heroClaims: number;
  /** この会議で、誰かが検査官を騙った */
  fakeScan?: boolean;
}

// ---------- 小さな道具 ----------
const rngOf = (s: CouncilState) => new Rng(s.rng);
const clamp = (v: number, a = 0, b = 100) => Math.max(a, Math.min(b, v));
export const cAlive = (s: CouncilState) => s.players.filter((id) => s.p[id]?.alive);
export const cVirus = (r: CRole) => r === 'spreader' || r === 'insider';
const person = (id: CharId): Personality => (id === 'hero' ? NEUTRAL_PERSONALITY : NPC_BY_ID[id as NpcId]?.personality ?? NEUTRAL_PERSONALITY);
export const cName = (s: CouncilState, id: CharId | 'system' | undefined) => (!id || id === 'system' ? '' : id === 'hero' ? s.heroName : displayName(id).short);
export const cRel = (s: CouncilState, a: CharId, b: CharId) => {
  const row = (s.rel[a] ??= {});
  return (row[b] ??= { f: 50, c: 50 });
};
const susp = (s: CouncilState, o: CharId, t: CharId) => s.susp[o]?.[t] ?? 0;
const addSusp = (s: CouncilState, o: CharId, t: CharId, d: number) => {
  const row = (s.susp[o] ??= {});
  row[t] = clamp((row[t] ?? 0) + d, -100, 100);
};
const knows = (s: CouncilState, id: CharId) => s.facts.filter((f) => f.owner === id || f.owner === null);
/** 役職の相方（感染者どうし）。内通者は感染者を知らない */
const mateOf = (s: CouncilState, a: CharId, b: CharId) => !!s.p[a]?.mates.includes(b);
/** NPC 視点の「この人を追放したい度」。感染者・内通者は市民側を、相方以外から選ぶ */
export function cWant(s: CouncilState, o: CharId, t: CharId): number {
  const p = s.p[o]!;
  if (!cVirus(p.role)) return susp(s, o, t) - Math.max(0, cRel(s, o, t).f - 55) * C_FRIEND_VOTE;
  if (mateOf(s, o, t) || t === o) return -100;
  // 市民側の誰かに票を寄せたい。公開の場で疑われている人ほど乗りやすい（記録で守られている人は避ける）
  const pub = cPublicSusp(s, t);
  const record = s.facts.some((f) => f.kind === 'record' && f.who === t && f.slot === 2);
  return 12 + pub * 0.8 - (record ? 10 : 0) + susp(s, o, t) * 0.3;
}
/** 公開の場の疑い：生きている市民側の NPC の疑いの平均（議題の選び方・まとめに使う） */
export function cPublicSusp(s: CouncilState, t: CharId): number {
  const obs = cAlive(s).filter((o) => o !== t && o !== 'hero' && !cVirus(s.p[o]!.role));
  if (!obs.length) return 0;
  return obs.reduce((n, o) => n + susp(s, o, t), 0) / obs.length;
}
const slotOfRecord = (s: CouncilState, who: CharId, slot: CSlot) => s.facts.find((f) => f.kind === 'record' && f.who === who && f.slot === slot);

// ---------- 台詞 ----------
function vars(s: CouncilState, v: { t?: CharId; w?: CharId; a?: string; slot?: CSlot; v?: CharId }) {
  const tc = (id?: CharId) => (id ? cName(s, id) + (s.p[id]?.gender === 'f' ? 'ちゃん' : 'くん') : '');
  return {
    t: cName(s, v.t),
    tc: tc(v.t),
    w: cName(s, v.w),
    wc: tc(v.w),
    v: cName(s, v.v),
    vc: tc(v.v),
    d: cName(s, s.dead[0]),
    a: v.a ?? '',
    s: v.slot === undefined ? '' : C_SLOT_WORD[v.slot],
  };
}
function text(s: CouncilState, from: CharId, key: CouncilKey, v: Parameters<typeof vars>[1]) {
  return councilText(from, key, vars(s, v), rngOf(s));
}

// ---------- 作る ----------
export interface CouncilSetup {
  seed: number;
  heroName: string;
  round?: number;
  players: CharId[];
  dead: CharId[];
  deathArea: string;
  supplies: [number, number];
  people: Partial<Record<CharId, CPerson>>;
  facts: Omit<CFact, 'id'>[];
  rel: CouncilState['rel'];
  maxTopics?: number;
  forceTarget?: CharId;
  demoAskHero?: boolean;
  /** 前の会議から持ち越す疑い（本番 ARK の2回目以降。半分にして入れる） */
  susp0?: CouncilState['susp'];
}
export function councilCreate(c: CouncilSetup): CouncilState {
  const s: CouncilState = {
    rng: Rng.from(c.seed).state,
    t: 0,
    phase: 'situation',
    phaseAt: 0,
    agendaAt: 0,
    heroName: c.heroName,
    round: c.round ?? 1,
    players: c.players,
    dead: c.dead,
    deathArea: c.deathArea,
    supplies: c.supplies,
    p: c.people,
    facts: c.facts.map((f, i) => ({ ...f, id: i + 1 })),
    rel: c.rel,
    susp: {},
    topics: [],
    maxTopics: c.maxTopics ?? C_RULES.maxTopics,
    forceTarget: c.forceTarget,
    demoAskHero: c.demoAskHero,
    seq: c.facts.length + 1,
    cards: C_RULES.cards,
    deals: [],
    ballots: {},
    notices: [],
    breaks: [],
    heroReact: {},
    heroClaims: 0,
  };
  const rng = rngOf(s);
  for (const o of cAlive(s)) {
    if (o === 'hero') continue;
    for (const t of s.players) {
      if (t === o) continue;
      const r = cRel(s, o, t);
      let n = (50 - r.f) * 0.14 + (50 - r.c) * 0.1 + rng.gauss(0, 3) + (c.susp0?.[o]?.[t] ?? 0) * 0.5;
      for (const f of knows(s, o).filter((f) => f.who === t)) {
        if (f.kind === 'near') n += 30;
        if (f.kind === 'passage') n += 55;
        if (f.kind === 'saw' && f.slot === 2 && f.area === s.deathArea) n += 10;
        if (f.kind === 'scan') n += f.positive ? 60 : -40;
        if (f.kind === 'record' && f.slot === 2 && f.area !== s.deathArea) n -= 6;
      }
      addSusp(s, o, t, n);
    }
  }
  return s;
}

// ---------- 発言を出す・聞く ----------
function push(s: CouncilState, topic: CTopic | undefined, l: Omit<CLine, 'id' | 'at' | 'agree' | 'doubt'>): CLine {
  const line: CLine = { ...l, id: s.seq++, at: s.t, agree: [], doubt: [] };
  if (line.fact && line.fact.kind !== 'record' && line.fact.kind !== 'scan') {
    const rec = slotOfRecord(s, line.fact.who, line.fact.slot);
    if (rec && rec.area !== line.fact.area) line.contradicted = true;
  }
  if (topic) topic.lines.push(line);
  for (const o of cAlive(s)) if (o !== 'hero' && o !== line.from) absorb(s, o, line);
  if (topic) react(s, line);
  if (topic && line.contradicted) pointOut(s, topic, line);
  if (topic && line.grounds === 'scan' && line.fact?.fake && line.from !== 'system') npcCounter(s, topic, line);
  return line;
}
/** 検査官の騙り（scan の作り話）に、本物の検査官（市民側の NPC、生きている）が対抗する。本物が主人公なら、主人公の「主張する」から対抗できる */
function npcCounter(s: CouncilState, topic: CTopic, fake: CLine) {
  const real = cAlive(s).find((o) => o !== 'hero' && o !== fake.from && s.p[o]!.role === 'inspector');
  if (!real) return;
  const me = person(real);
  if (!rngOf(s).chance(clamp(0.6 + me.initiative / 400 + me.honesty / 400, 0, 0.95))) return;
  topic.pendingCounter = { by: real, line: fake.id, at: s.t + C_COUNTER_DELAY };
}
function counterLine(s: CouncilState, topic: CTopic, by: CharId, fake: CLine) {
  fake.countered = true;
  push(s, topic, { from: by, kind: 'counter', late: fake.selfClaim, target: fake.from as CharId, other: fake.target, fact: fake.fact, grounds: 'scan', dir: 0, text: text(s, by, 'counter_scan', { w: fake.from as CharId, t: fake.target, slot: topic.slot, a: topic.area }) });
}
/** 聞いた人の疑いと信用度を動かす。virus 役は信じない（戦略で動く）が、公開の食い違いには乗る */
function absorb(s: CouncilState, o: CharId, l: CLine) {
  if (!l.target || l.from === 'system') return;
  const from = l.from;
  const me = person(o);
  const virus = cVirus(s.p[o]!.role);
  const r = cRel(s, o, from);
  if (l.contradicted) {
    r.c = clamp(r.c - 18);
    if (!virus) {
      addSusp(s, o, from, 18);
      if (l.kind === 'cover') addSusp(s, o, l.target, 12);
    }
    return;
  }
  if (virus) return;
  if (l.kind === 'counter') {
    // 検査官が2人名乗った：聞く人は、信用度の高い方を信じる。信じなかった方を強く疑い、信じた方の結果に合わせて議題の人の疑いを戻す
    const liar = l.target;
    // 疑われてから名乗った方は「なぜ今？」で割り引く（C_LATE_CLAIM）
    const cFrom = cRel(s, o, from).c + (o === liar ? -100 : 0) + (l.late ? C_LATE_CLAIM : 0);
    const cLiar = cRel(s, o, liar).c;
    const believe = cFrom + rngOf(s).gauss(0, 6) >= cLiar;
    addSusp(s, o, believe ? liar : from, 22);
    addSusp(s, o, believe ? from : liar, -4);
    if (believe && l.other && l.fact?.kind === 'scan') addSusp(s, o, l.other, (l.fact.positive ? -1 : 1) * C_WEIGHT.scan * 0.8);
    return;
  }
  let k = clamp(r.c / 50, 0.2, 1.6) * (1 - me.suspicion / 250);
  if (l.fact && l.fact.kind !== 'record') {
    const mine = knows(s, o).filter((f) => f.who === l.fact!.who && f.slot === l.fact!.slot && f.kind !== 'scan');
    if (mine.some((f) => f.area !== l.fact!.area)) {
      // 自分の目で見た事と食い違う：話を信じず、話した人を疑う
      r.c = clamp(r.c - 12);
      addSusp(s, o, from, 10);
      return;
    }
    if (mine.some((f) => f.area === l.fact!.area)) k *= 1.5;
  }
  let base = C_WEIGHT[l.grounds];
  if (l.kind === 'cover' && l.grounds === 'none') base = C_COVER_NONE;
  if (l.kind === 'dodge') base = 4;
  if (l.kind === 'raise' && l.grounds === 'none') base = 6;
  if (from === l.target && l.grounds !== 'record') k *= 0.6;
  // 議題の人との仲（初日からの関係づくり）で、聞こえ方が続けて変わる。仲が良いほど悪い話は割り引き、かばう話は信じやすい。
  // 仲が悪いと悪い話を大きめに聞く（2026-12-11、前は友好度 65 以上で悪い話を 0.6 倍にするだけだった）
  const fT = cRel(s, o, l.target).f;
  if (l.dir > 0) base *= clamp(1 - (fT - 50) / 90, 0.6, 1.25);
  else if (l.dir < 0) base *= clamp(1 + (fT - 50) / 100, 0.8, 1.3);
  // 根拠のない庇いは「この人が言うなら」の重み：庇った人と議題の人の仲が深いほど、聞く人が庇った人と仲が良いほど効く
  // 庇いの効き目は庇った人の能力で決まる（power）。根拠のない庇いは、聞く人が庇った人と仲が良い（友好度 60 以上）と 1.2 倍
  if (l.selfClaim) base *= C_SELF_CLAIM_K;
  if (l.kind === 'cover') {
    base *= l.power ?? 1;
    if (l.grounds === 'none' && cRel(s, o, from).f >= 60) base *= 1.2;
  }
  addSusp(s, o, l.target, l.dir * base * k);
  if (l.selfClaim) addSusp(s, o, from, -C_SELF_CLAIM_CLEAR * k);
  if (l.kind === 'deflect' && l.other) addSusp(s, o, l.other, C_WEIGHT[l.grounds] * k * 0.8);
  if (l.kind === 'cover') {
    if (l.grounds === 'none' && cRel(s, o, from).f < 65) r.c = clamp(r.c - 6);
    if (C_GROUNDS_RANK[l.grounds] >= 2) r.c = clamp(r.c + 2);
  }
  if (l.kind === 'deflect' && l.grounds === 'none') r.c = clamp(r.c - 5);
}
/** 同意＝その発言の中身を信じる、の向き。本人の弁明（ごまかし・認める含む）は「疑いを弱める」向きで読む */
export const cReactDir = (l: CLine): 1 | -1 | 0 => (l.dir === 0 ? 0 : l.from === l.target ? -1 : l.dir);
/** NPC の同意／疑問（数だけ見せる）。黙っている人もいる */
function react(s: CouncilState, l: CLine) {
  const dir = cReactDir(l);
  if (!l.target || dir === 0) return;
  const rng = rngOf(s);
  for (const o of cAlive(s)) {
    if (o === 'hero' || o === l.from || o === l.target) continue;
    const me = person(o);
    if (!rng.chance(0.45 + me.initiative / 250)) continue;
    let lean: number;
    if (cVirus(s.p[o]!.role)) lean = (mateOf(s, o, l.target) ? -40 : cWant(s, o, l.target) - 10) * dir;
    else lean = (susp(s, o, l.target) - (dir < 0 ? 8 : 0)) * dir;
    if (l.contradicted || cRel(s, o, l.from as CharId).c < 32) l.doubt.push(o);
    else if (lean > 6) l.agree.push(o);
    else if (lean < -6) l.doubt.push(o);
  }
}
/** 公開の記録と食い違う話は、気づいた人が指摘する（疑い深い人ほど先に言う） */
function pointOut(s: CouncilState, topic: CTopic, l: CLine) {
  const who = cAlive(s)
    .filter((o) => o !== 'hero' && o !== l.from && o !== l.fact?.who && !(cVirus(s.p[o]!.role) && mateOf(s, o, l.from as CharId)))
    .sort((a, b) => person(b).suspicion - person(a).suspicion)[0];
  const rec = l.fact && slotOfRecord(s, l.fact.who, l.fact.slot);
  if (!who || !rec) return;
  push(s, topic, {
    from: who,
    kind: 'contradict',
    target: l.from as CharId,
    grounds: 'record',
    dir: 0,
    text: text(s, who, 'contradict', { t: l.from as CharId, w: rec.who, a: rec.area, slot: rec.slot }),
  });
}

// ---------- 議題 ----------
export function cTopic(s: CouncilState): CTopic | undefined {
  const t = s.topics.at(-1);
  return t && t.step !== 'done' ? t : undefined;
}
function pickTarget(s: CouncilState): CharId | undefined {
  const used = new Set(s.topics.map((t) => t.target));
  if (s.forceTarget && !used.size && s.p[s.forceTarget]?.alive) return s.forceTarget;
  const deflected = s.topics.at(-1)?.deflected;
  const list = cAlive(s)
    .filter((t) => !used.has(t))
    .map((t) => ({ t, n: cPublicSusp(s, t) + (t === deflected ? 10 : 0) }))
    .sort((a, b) => b.n - a.n);
  // 1つ目の議題は必ず立てる（決め手がなくても、誰かが一番怪しまれている）。2つ目からは疑いが集まっている時だけ
  return list[0] && (!used.size || list[0].n > 3) ? list[0].t : undefined;
}
function bestGrounds(s: CouncilState, o: CharId, t: CharId): { g: CGrounds; fact?: CFact } {
  const mine = knows(s, o).filter((f) => f.who === t && f.owner === o);
  const scan = mine.find((f) => f.kind === 'scan' && f.positive);
  if (scan) return { g: 'scan', fact: scan };
  const passage = mine.find((f) => f.kind === 'passage');
  if (passage) return { g: 'passage', fact: passage };
  const near = mine.find((f) => f.kind === 'near');
  if (near) return { g: 'near', fact: near };
  const saw = mine.find((f) => f.kind === 'saw' && f.slot === 2 && f.area === s.deathArea);
  if (saw) return { g: 'saw', fact: saw };
  return { g: 'none' };
}
function startTopic(s: CouncilState): boolean {
  const target = pickTarget(s);
  if (!target) return false;
  const rng = rngOf(s);
  // 言い出し：その人を一番疑っている NPC が、手持ちの根拠で議題にする
  const raisers = cAlive(s)
    .filter((o) => o !== target && o !== 'hero')
    .map((o) => {
      const b = bestGrounds(s, o, target);
      return { o, b, n: cWant(s, o, target) + C_GROUNDS_RANK[b.g] * 15 + rng.gauss(0, 4) };
    })
    .sort((a, b) => b.n - a.n);
  const top = raisers[0];
  if (!top) return false;
  let { g, fact } = top.b;
  const role = s.p[top.o]!.role;
  // 感染者・内通者は、記録で崩されない時だけ「すぐ近くで見た」と作り話をする
  if (cVirus(role) && g === 'none' && person(top.o).scheming >= 45 && !slotOfRecord(s, target, 2)) {
    fact = { id: s.seq++, kind: 'near', owner: top.o, who: target, area: s.deathArea, slot: 2, other: s.dead[0], fake: true };
    g = 'near';
  }
  const slot = fact?.slot ?? 2;
  const area = fact?.area ?? s.deathArea;
  const topic: CTopic = { target, raiser: top.o, slot, area, lines: [], startAt: s.t, before: cPublicSusp(s, target), step: 'raise', nextAt: s.t + 600, claims: 0, raiseFact: fact, raiseGrounds: g, fakeScanOk: !s.fakeScan && rng.chance(C_FAKE_SCAN) };
  s.topics.push(topic);
  return true;
}
const RAISE_KEY: Record<CGrounds, CouncilKey> = { scan: 'raise_scan', near: 'raise_near', saw: 'raise_saw', record: 'raise_saw', none: 'raise_none', passage: 'raise_passage' };

function stepTopic(s: CouncilState, topic: CTopic) {
  const pc = topic.pendingCounter;
  if (pc && s.t >= pc.at) {
    topic.pendingCounter = undefined;
    const fake = topic.lines.find((l) => l.id === pc.line);
    if (fake && !fake.countered && s.p[pc.by]?.alive) counterLine(s, topic, pc.by, fake);
    topic.nextAt = Math.max(topic.nextAt, s.t + 1200);
    return;
  }
  if (pc) return;
  if (s.t < topic.nextAt) return;
  const rng = rngOf(s);
  const next = (step: CTopic['step'], ms: number = C_RULES.step) => {
    topic.step = step;
    topic.nextAt = s.t + ms;
  };
  if (topic.step === 'raise') {
    const grounds = topic.raiseGrounds;
    const fact = topic.raiseFact;
    push(s, topic, {
      from: topic.raiser,
      kind: 'raise',
      target: topic.target,
      fact,
      grounds,
      dir: 1,
      text: text(s, topic.raiser, RAISE_KEY[grounds], { t: topic.target, a: topic.area, slot: topic.slot }),
    });
    if (topic.target === 'hero') {
      s.prompt = { kind: 'defense', until: s.t + C_RULES.heroWait };
      next('defense', C_RULES.heroWait + 1000);
    } else next('defense');
    return;
  }
  if (topic.step === 'defense') {
    if (topic.target === 'hero') {
      if (s.prompt?.kind === 'defense' && s.t < s.prompt.until) return;
      if (s.prompt?.kind === 'defense') heroDefend(s, 'dodge');
      return;
    }
    npcDefend(s, topic);
    return;
  }
  if (topic.step === 'cover') {
    if (topic.coverAsked === 'hero') {
      if (s.prompt?.kind === 'coverAsk' && s.t < s.prompt.until) return;
      if (s.prompt?.kind === 'coverAsk') heroCover(s, false);
      return;
    }
    if (topic.coverAsked) npcCover(s, topic, topic.coverAsked);
    next('claims');
    return;
  }
  if (topic.step === 'claims') {
    if (topic.claims >= C_RULES.maxClaims || s.t - topic.startAt > C_RULES.topic - 8000) {
      next('close', 2600);
      return;
    }
    const c = npcClaim(s, topic);
    if (!c) {
      // 言える人がいなくても、主人公が主張・反応する間は残す（最低 C_RULES.topicMin）
      if (s.t - topic.startAt < C_RULES.topicMin) next('claims', 2400);
      else next('close', 2600);
      return;
    }
    topic.claims++;
    next('claims', C_RULES.step + rng.int(0, 900));
    return;
  }
  if (topic.step === 'close') closeTopic(s, topic);
}
function closeTopic(s: CouncilState, topic: CTopic) {
  if (topic.step === 'done') return;
  s.prompt = undefined;
  topic.after = cPublicSusp(s, topic.target);
  const d = topic.after - topic.before;
  topic.verdict = d > 6 ? 'up' : d < -6 ? 'down' : 'flat';
  topic.step = 'done';
  topic.nextAt = s.t;
}

// ---------- 弁明 ----------
export type CDefense = 'fact' | 'dodge' | 'deflect' | 'cover' | 'claimInsp';
/** 主人公が弁明で言えること（事実を話す時に何を言うか、を画面に先に見せる） */
export function cHeroFact(s: CouncilState): { area: string; record: boolean; same: boolean } | undefined {
  const topic = cTopic(s);
  if (!topic) return undefined;
  const area = s.p.hero!.route[topic.slot];
  return { area, record: !!slotOfRecord(s, 'hero', topic.slot), same: area === topic.area };
}
/** 庇ってもらう候補：自分を好いてくれそうな2〜3人。感染者なら相方も入る */
export function cCoverCandidates(s: CouncilState, who: CharId): CharId[] {
  const topic = cTopic(s);
  const mates = s.p[who]!.mates.filter((m) => s.p[m]?.alive);
  const list = cAlive(s)
    .filter((x) => x !== who && x !== topic?.raiser && !mates.includes(x))
    .sort((a, b) => cRel(s, b, who).f * 0.6 + cRel(s, b, who).c * 0.4 - (cRel(s, a, who).f * 0.6 + cRel(s, a, who).c * 0.4))
    .slice(0, mates.length ? 2 : 3);
  return [...mates, ...list].slice(0, 3);
}
/** ほかの人を指す候補：その時間に同じ部屋にいたのを自分で見た人を先に */
export function cDeflectCandidates(s: CouncilState, who: CharId): { id: CharId; seen: boolean }[] {
  const topic = cTopic(s);
  if (!topic) return [];
  const seen = new Set(knows(s, who).filter((f) => f.owner === who && f.slot === topic.slot && f.area === topic.area && f.kind !== 'scan').map((f) => f.who));
  return cAlive(s)
    .filter((x) => x !== who && x !== topic.target && !s.p[who]!.mates.includes(x))
    .map((id) => ({ id, seen: seen.has(id) }))
    .sort((a, b) => Number(b.seen) - Number(a.seen) || cPublicSusp(s, b.id) - cPublicSusp(s, a.id))
    .slice(0, 4);
}
function defenseLine(s: CouncilState, topic: CTopic, who: CharId, choice: CDefense, other?: CharId) {
  const real = s.p[who]!.route[topic.slot];
  if (choice === 'fact') {
    const rec = slotOfRecord(s, who, topic.slot);
    const same = real === topic.area;
    const key: CouncilKey = same ? 'def_admit' : rec ? 'def_record' : 'def_fact';
    const fact: CFact = { id: s.seq++, kind: rec ? 'record' : 'saw', owner: who, who, area: real, slot: topic.slot };
    push(s, topic, { from: who, kind: 'defend', target: who, fact, grounds: rec && !same ? 'record' : 'none', dir: same ? 1 : -1, text: text(s, who, key, { a: real, slot: topic.slot, t: who }) });
    topic.step = 'claims';
    topic.nextAt = s.t + C_RULES.step;
    return;
  }
  if (choice === 'dodge') {
    push(s, topic, { from: who, kind: 'dodge', target: who, grounds: 'none', dir: 1, text: text(s, who, 'dodge', { a: topic.area, slot: topic.slot }) });
    topic.step = 'claims';
    topic.nextAt = s.t + C_RULES.step;
    return;
  }
  if (choice === 'deflect' && other) {
    const seen = knows(s, who).find((f) => f.owner === who && f.who === other && f.slot === topic.slot && f.area === topic.area);
    const fact: CFact = seen ?? { id: s.seq++, kind: 'saw', owner: who, who: other, area: topic.area, slot: topic.slot, fake: true };
    // 根拠なしで指す時（作り話ではなく「あの人の方が怪しい」）は事実を付けない
    const grounds: CGrounds = seen ? 'saw' : 'none';
    push(s, topic, { from: who, kind: 'deflect', target: who, other, fact: seen ? fact : undefined, grounds, dir: -1, text: text(s, who, seen ? 'deflect_saw' : 'deflect_none', { w: other, a: topic.area, slot: topic.slot }) });
    topic.deflected = other;
    topic.step = 'claims';
    topic.nextAt = s.t + C_RULES.step;
    return;
  }
  if (choice === 'claimInsp' && other) {
    // 最後の切り札：検査官を名乗り、ほかの人を「陽性」と言う。本物の検査官なら本当の結果を使う
    const real = s.p[who]!.role === 'inspector' ? knows(s, who).find((f) => f.owner === who && f.kind === 'scan' && f.positive && f.who === other) : undefined;
    const fact: CFact = real ?? { id: s.seq++, kind: 'scan', owner: who, who: other, area: topic.area, slot: topic.slot, positive: true, fake: true };
    if (fact.fake) s.fakeScan = true;
    const line = push(s, topic, { from: who, kind: 'claim', target: other, fact, grounds: 'scan', dir: 1, selfClaim: true, text: text(s, who, 'self_claim_scan', { w: other, a: topic.area, slot: topic.slot }) });
    // 赤い通信で口裏を合わせた相方は、同意で乗る
    for (const m of s.p[who]!.mates) {
      if (m === 'hero' || !s.p[m]?.alive) continue;
      line.doubt = line.doubt.filter((x) => x !== m);
      if (!line.agree.includes(m)) line.agree.push(m);
    }
    topic.deflected = other;
    topic.step = 'claims';
    topic.nextAt = s.t + C_RULES.step;
    return;
  }
  if (choice === 'cover' && other) {
    push(s, topic, { from: who, kind: 'askCover', target: who, other, grounds: 'none', dir: 0, text: text(s, who, 'ask_cover', { w: other, slot: topic.slot, a: topic.area }) });
    topic.coverAsked = other;
    topic.step = 'cover';
    if (other === 'hero') {
      s.prompt = { kind: 'coverAsk', asker: who, until: s.t + C_RULES.heroWait };
      topic.nextAt = s.t + 500;
    } else topic.nextAt = s.t + C_RULES.step;
  }
}
/** 主人公の最後の切り札「検査官を名乗る」：誰を陽性と言うか。本物の検査官なら本当の陽性の結果が先、それ以外は嘘 */
export function cHeroSelfClaimOptions(s: CouncilState): { id: CharId; lie: boolean }[] {
  const topic = cTopic(s);
  if (!topic || topic.target !== 'hero') return [];
  const insp = s.p.hero!.role === 'inspector';
  const pos = insp ? knows(s, 'hero').filter((f) => f.owner === 'hero' && f.kind === 'scan' && f.positive && s.p[f.who]?.alive).map((f) => f.who) : [];
  const rest = cAlive(s)
    .filter((x) => x !== 'hero' && !pos.includes(x) && !s.p.hero!.mates.includes(x))
    .sort((a, b) => cPublicSusp(s, b) - cPublicSusp(s, a))
    .slice(0, Math.max(1, 4 - pos.length));
  return [...pos.map((id) => ({ id, lie: false })), ...rest.map((id) => ({ id, lie: true }))];
}
export function heroDefend(s: CouncilState, choice: CDefense, other?: CharId): boolean {
  const topic = cTopic(s);
  if (!topic || topic.target !== 'hero' || topic.step !== 'defense') return false;
  if ((choice === 'deflect' || choice === 'cover' || choice === 'claimInsp') && !other) return false;
  s.prompt = undefined;
  defenseLine(s, topic, 'hero', choice, other);
  return true;
}
/** 追い詰められている：記録・検査・近くで見た、のどれかで出された上に、みんなの疑いがもう高い */
function cornered(s: CouncilState, topic: CTopic, who: CharId): boolean {
  return C_GROUNDS_RANK[topic.raiseGrounds] >= 2 && cPublicSusp(s, who) >= 12;
}
/** 最後の切り札を切る重み：感染者・内通者だけ。腹黒く押しが強いほど。会議で検査の騙りがもう出ていたら使わない。本物の検査官がもう名乗っていたら控える */
function lastCardWeight(s: CouncilState, who: CharId): number {
  if (!cVirus(s.p[who]!.role) || s.fakeScan) return 0;
  const me = person(who);
  if (me.scheming < 45) return 0;
  const realOut = s.topics.some((t) => t.lines.some((l) => l.grounds === 'scan' && !l.fact?.fake && l.from !== who && s.p[l.from as CharId]?.alive));
  return (me.scheming + me.dominance) * 0.45 * (realOut ? 0.25 : 1);
}
/** 「陽性」と言う相手：相方以外で、もう疑われている人 */
function lastCardTarget(s: CouncilState, who: CharId): CharId | undefined {
  return cAlive(s)
    .filter((x) => x !== who && !s.p[who]!.mates.includes(x))
    .sort((a, b) => cPublicSusp(s, b) - cPublicSusp(s, a))[0];
}
function npcDefend(s: CouncilState, topic: CTopic) {
  const who = topic.target;
  const me = person(who);
  const rng = rngOf(s);
  const guilty = s.p[who]!.route[topic.slot] === topic.area;
  const rec = slotOfRecord(s, who, topic.slot);
  if (rec && rec.area !== topic.area) return defenseLine(s, topic, who, 'fact');
  if (s.demoAskHero && who === s.forceTarget && s.p.hero?.alive) return defenseLine(s, topic, who, 'cover', 'hero');
  const allies = cCoverCandidates(s, who).filter((x) => cRel(s, x, who).f >= 58 || mateOf(s, who, x));
  const deflect = cDeflectCandidates(s, who);
  const virus = cVirus(s.p[who]!.role);
  const all: { c: CDefense; w: number; o?: CharId }[] = [
    { c: 'fact', w: guilty && virus ? 5 : me.honesty * (guilty ? 0.5 : 1) },
    { c: 'dodge', w: 30 + (100 - me.initiative) * 0.4 },
    { c: 'deflect', w: (me.scheming + me.dominance) * 0.5 * (deflect[0]?.seen ? 1.6 : 0.6), o: deflect[0]?.id },
    { c: 'cover', w: allies.length ? (me.warmth + me.followership) * 0.55 : 0, o: allies[0] },
    { c: 'claimInsp', w: cornered(s, topic, who) ? lastCardWeight(s, who) : 0, o: lastCardTarget(s, who) },
  ];
  const opts = all.filter((x) => x.w > 0 && (x.c === 'fact' || x.c === 'dodge' || x.o));
  const pick = rng.weighted(opts, (x) => x.w);
  defenseLine(s, topic, who, pick.c, pick.o);
}

// ---------- 庇い ----------
function coverGrounds(s: CouncilState, by: CharId, who: CharId, slot: CSlot): { g: CGrounds; fact?: CFact } {
  const mine = knows(s, by).filter((f) => f.who === who && f.owner === by);
  const scan = mine.find((f) => f.kind === 'scan' && !f.positive);
  if (scan) return { g: 'scan', fact: scan };
  const saw = mine.find((f) => (f.kind === 'saw' || f.kind === 'near') && f.slot === slot && f.area !== s.deathArea);
  if (saw) return { g: 'saw', fact: saw };
  return { g: 'none' };
}
/** 主人公が庇う時の根拠の候補（本当の目撃・検査、相方なら作り話） */
export function cHeroCoverOptions(s: CouncilState): { id: string; grounds: CGrounds; fake: boolean; area?: string; label: string }[] {
  const topic = cTopic(s);
  if (!topic || s.prompt?.kind !== 'coverAsk') return [];
  const who = s.prompt.asker;
  const out: { id: string; grounds: CGrounds; fake: boolean; area?: string; label: string }[] = [];
  const g = coverGrounds(s, 'hero', who, topic.slot);
  if (g.fact) out.push({ id: `f${g.fact.id}`, grounds: g.g, fake: false, area: g.fact.area, label: g.g === 'scan' ? `検査は陰性だった` : `${C_SLOT_WORD[topic.slot]}、${g.fact.area}で見た` });
  const mine = s.p.hero!.route[topic.slot];
  if (mine !== topic.area && !g.fact) out.push({ id: 'fake', grounds: 'saw', fake: true, area: mine, label: `（作り話）${C_SLOT_WORD[topic.slot]}、${mine}で一緒だった` });
  out.push({ id: 'none', grounds: 'none', fake: false, label: '根拠はないけど、信じる' });
  return out;
}
function coverLine(s: CouncilState, topic: CTopic, by: CharId, g: { g: CGrounds; fact?: CFact }, weak = false) {
  const who = topic.target;
  // 主人公の「根拠はないけど、信じる」は今まで通りの言い方。NPC は能力の色で話す
  const sk = cCoverSkill(by);
  const styled = by !== 'hero' && g.g === 'none';
  const style: CLine['style'] = weak ? 'weak' : styled ? sk.style : undefined;
  const key: CouncilKey = weak ? 'cover_weak' : g.g === 'scan' ? 'cover_scan' : g.g === 'saw' ? 'cover_saw' : styled ? (`cover_${sk.style}` as CouncilKey) : 'cover_none';
  const power = weak ? C_COVER_WEAK : by === 'hero' ? 1 : g.g === 'none' ? 0.55 + sk.v * 0.09 : 0.85 + sk.v * 0.03;
  push(s, topic, { from: by, kind: 'cover', target: who, fact: g.fact, grounds: weak ? 'none' : g.g, dir: -1, power, style, text: text(s, by, key, { t: who, a: g.fact?.area ?? topic.area, slot: topic.slot }) });
  topic.coverBy = by;
}
function npcCover(s: CouncilState, topic: CTopic, by: CharId) {
  const who = topic.target;
  const me = person(by);
  const rng = rngOf(s);
  let g = coverGrounds(s, by, who, topic.slot);
  const r = cRel(s, by, who);
  let ok: boolean;
  let weak = false;
  const role = s.p[by]!.role;
  if (mateOf(s, by, who)) {
    ok = true;
    // 腹黒い感染者は、相方を「検査官として、陰性だった」と騙って守ることもある（会議に1回まで。本物の検査官が対抗してくることがある）
    if (g.g === 'none' && me.scheming >= 60 && !s.fakeScan && rng.chance(0.4)) {
      g = { g: 'scan', fact: { id: s.seq++, kind: 'scan', owner: by, who, area: topic.area, slot: topic.slot, positive: false, fake: true } };
      s.fakeScan = true;
    } else if (g.g === 'none' && me.scheming >= 40) {
      const area = s.p[by]!.route[topic.slot] !== topic.area ? s.p[by]!.route[topic.slot] : rng.pick(C_AREAS.filter((a) => a !== topic.area));
      g = { g: 'saw', fact: { id: s.seq++, kind: 'saw', owner: by, who, area, slot: topic.slot, fake: true } };
    }
  } else if (role === 'inspector' && g.g === 'scan') {
    // 検査官は、陰性と検査した相手なら必ず名乗り出て庇う
    ok = true;
  } else if (cVirus(role)) {
    // 感染者・内通者は、市民側が追放されるのが得。基本は断る（2026-12-11 本人と相談）。
    // ただし腹黒い人は受けたふりをして、ほとんど効かない生ぬるい庇い方をする。自分が疑われている時は、信用を稼ぐために本気で庇うこともある
    const self = cPublicSusp(s, by);
    const n = (r.f - 50) * 0.3 + me.warmth * 0.1 + self * 0.8 - 20 + rng.gauss(0, 8);
    if (n > 0) ok = true;
    else if (me.scheming >= 50 && rng.chance(0.35 + me.scheming / 250)) ok = weak = true;
    else ok = false;
  } else {
    // 市民側：仲（友好度・信用度）が一番効く。思いやり・義理の厚い人（ダニー・エミリー・アレンなど）は、仲が浅くても受けやすい
    const n = (r.f - 50) * 0.6 + (r.c - 50) * 0.3 + (me.warmth - 50) * 0.3 + (me.loyalty - 50) * 0.1 - susp(s, by, who) * 0.6 + (g.g !== 'none' ? 25 : 0) + C_COVER_ACCEPT + rng.gauss(0, 8);
    ok = n > 0;
  }
  if (!ok) {
    push(s, topic, { from: by, kind: 'refuse', target: who, grounds: 'none', dir: 1, text: text(s, by, 'refuse_cover', { t: who }) });
    cRel(s, who, by).f = clamp(cRel(s, who, by).f - 6);
    return;
  }
  coverLine(s, topic, by, weak ? { g: 'none' } : g, weak);
}
/** 主人公への「庇って」の返事。option は cHeroCoverOptions の id */
export function heroCover(s: CouncilState, accept: boolean, option = 'none'): boolean {
  const topic = cTopic(s);
  if (!topic || s.prompt?.kind !== 'coverAsk') return false;
  const asker = s.prompt.asker;
  s.prompt = undefined;
  if (!accept) {
    push(s, topic, { from: 'hero', kind: 'refuse', target: asker, grounds: 'none', dir: 1, text: text(s, 'hero', 'refuse_cover', { t: asker }) });
    const r = cRel(s, asker, 'hero');
    r.f = clamp(r.f - 8);
  } else {
    const o = cHeroCoverOptions_raw(s, topic, asker).find((x) => x.id === option) ?? { id: 'none', grounds: 'none' as CGrounds, fake: false };
    const fact = o.id.startsWith('f')
      ? s.facts.find((f) => `f${f.id}` === o.id)
      : o.fake
        ? ({ id: s.seq++, kind: 'saw', owner: 'hero', who: asker, area: o.area!, slot: topic.slot, fake: true } as CFact)
        : undefined;
    coverLine(s, topic, 'hero', { g: o.grounds, fact });
    const r = cRel(s, asker, 'hero');
    r.f = clamp(r.f + 6);
    r.c = clamp(r.c + 4);
  }
  topic.step = 'claims';
  topic.nextAt = s.t + C_RULES.step;
  return true;
}
function cHeroCoverOptions_raw(s: CouncilState, topic: CTopic, asker: CharId) {
  const saved = s.prompt;
  s.prompt = { kind: 'coverAsk', asker, until: s.t };
  const o = cHeroCoverOptions(s);
  s.prompt = saved;
  void topic;
  return o;
}

// ---------- 主張 ----------
function npcClaim(s: CouncilState, topic: CTopic): CLine | undefined {
  const t = topic.target;
  const rng = rngOf(s);
  const spoken = new Set(topic.lines.map((l) => l.from));
  const cands: { o: CharId; key: CouncilKey; g: CGrounds; dir: 1 | -1; fact?: CFact; n: number }[] = [];
  for (const o of cAlive(s)) {
    if (o === 'hero' || o === t || spoken.has(o)) continue;
    const me = person(o);
    const virus = cVirus(s.p[o]!.role);
    const mate = mateOf(s, o, t);
    for (const f of knows(s, o).filter((f) => f.owner === o && f.who === t)) {
      if (f.kind === 'scan') {
        const dir = f.positive ? 1 : -1;
        if (virus && (mate ? dir > 0 : dir < 0)) continue;
        // 本物の検査官は、検査した人が議題になったら名乗り出る（陰性なら庇う）。いちばん先に話す
        cands.push({ o, key: f.positive ? 'claim_scan_pos' : 'claim_scan_neg', g: 'scan', dir, fact: f, n: 80 + me.initiative * 0.2 });
      } else if (f.kind === 'passage') {
        // 秘密通路を見た人は、時間帯が違っても言う（感染者しか使えない）
        if (virus) continue;
        cands.push({ o, key: 'claim_passage', g: 'passage', dir: 1, fact: f, n: 70 + me.initiative * 0.2 });
      } else if (f.slot === topic.slot) {
        const dir: 1 | -1 = f.area === topic.area ? 1 : -1;
        if (virus && (mate ? dir > 0 : dir < 0)) continue;
        cands.push({ o, key: dir > 0 ? 'claim_against' : 'claim_alibi', g: f.kind === 'near' ? 'near' : 'saw', dir, fact: f, n: 20 + me.initiative * 0.3 + rng.gauss(0, 6) });
      }
    }
    // 腹黒い感染者・内通者は、検査官を名乗って市民を「陽性」と言うことがある（1会議に1回まで）
    // （2026-12-11：前は主張の番ごと・人ごとに 35% を引き直していて、主人公が議題になった会議の半分以上で起きていた。
    //  議題の始めに1回だけ C_FAKE_SCAN で引き、会議に1回まで）
    if (virus && !mate && me.scheming >= 60 && topic.fakeScanOk && !s.fakeScan && !topic.lines.some((l) => l.grounds === 'scan'))
      cands.push({ o, key: 'claim_scan_pos', g: 'scan', dir: 1, fact: { id: s.seq++, kind: 'scan', owner: o, who: t, area: topic.area, slot: topic.slot, positive: true, fake: true }, n: 30 });
    // 相方への疑いをそらす作り話（記録とぶつかる危険もある）
    if (virus && mate && me.scheming >= 50 && !cands.some((c) => c.o === o))
      cands.push({ o, key: 'claim_alibi', g: 'saw', dir: -1, fact: { id: s.seq++, kind: 'saw', owner: o, who: t, area: s.p[o]!.route[topic.slot] === topic.area ? C_AREAS.find((a) => a !== topic.area)! : s.p[o]!.route[topic.slot], slot: topic.slot, fake: true }, n: 18 });
  }
  if (!cands.length) return undefined;
  cands.sort((a, b) => b.n - a.n);
  const c = cands[0];
  if (c.fact?.fake && c.g === 'scan') s.fakeScan = true;
  return push(s, topic, { from: c.o, kind: 'claim', target: t, fact: c.fact, grounds: c.g, dir: c.dir, text: text(s, c.o, c.key, { t, a: c.fact?.area, slot: topic.slot }) });
}
export interface CClaimOption { id: string; label: string; lie: boolean }
/** 主人公の「主張する」：今の議題の人について言えること（本当／嘘） */
/** 主人公の「検査官は私」の対抗：今の議題で、ほかの人が検査の結果を言っていて、まだ誰も対抗していない時 */
function heroCounterTargets(s: CouncilState, topic: CTopic): CLine[] {
  if (topic.lines.some((l) => l.from === 'hero' && l.kind === 'counter')) return [];
  return topic.lines.filter((l) => l.grounds === 'scan' && (l.kind === 'claim' || l.kind === 'cover' || l.kind === 'raise') && l.from !== 'hero' && !l.countered && s.p[l.from as CharId]?.alive);
}
export function cHeroClaimOptions(s: CouncilState): CClaimOption[] {
  const topic = cTopic(s);
  if (!topic || s.phase !== 'agenda') return [];
  const counters = heroCounterTargets(s, topic).map((l) => ({ id: `counter:${l.id}`, label: `検査官として：${cName(s, l.from)}は嘘をついている`, lie: s.p.hero!.role !== 'inspector' }));
  if (topic.target === 'hero') return counters;
  const t = topic.target;
  const out: CClaimOption[] = [...counters];
  for (const f of knows(s, 'hero').filter((f) => f.owner === 'hero' && f.who === t)) {
    if (f.kind === 'scan') out.push({ id: `f${f.id}`, label: `検査の結果：${f.positive ? '陽性' : '陰性'}`, lie: false });
    else if (f.kind === 'passage') out.push({ id: `f${f.id}`, label: `${C_SLOT_WORD[f.slot]}、${f.area}で秘密通路を使うのを見た`, lie: false });
    else if (f.slot === topic.slot) out.push({ id: `f${f.id}`, label: `${C_SLOT_WORD[f.slot]}、${f.area}で見た`, lie: false });
  }
  out.push({ id: 'lie_against', label: `${C_SLOT_WORD[topic.slot]}、${topic.area}で見た`, lie: true });
  const mine = s.p.hero!.route[topic.slot];
  if (mine !== topic.area) out.push({ id: 'lie_alibi', label: `${C_SLOT_WORD[topic.slot]}、${mine}で一緒だった`, lie: true });
  if (s.p.hero!.role !== 'inspector' || !knows(s, 'hero').some((f) => f.kind === 'scan' && f.who === t)) {
    out.push({ id: 'lie_scan_pos', label: '検査官として：陽性だった', lie: true });
    out.push({ id: 'lie_scan_neg', label: '検査官として：陰性だった', lie: true });
  }
  return out;
}
export function heroClaim(s: CouncilState, id: string): boolean {
  const topic = cTopic(s);
  if (!topic || s.phase !== 'agenda') return false;
  if (id.startsWith('counter:')) {
    const fake = heroCounterTargets(s, topic).find((l) => `counter:${l.id}` === id);
    if (!fake) return false;
    counterLine(s, topic, 'hero', fake);
    return true;
  }
  if (topic.target === 'hero' || topic.lines.some((l) => l.from === 'hero' && l.kind === 'claim')) return false;
  const t = topic.target;
  let fact: CFact | undefined;
  let key: CouncilKey;
  let g: CGrounds;
  let dir: 1 | -1;
  if (id.startsWith('f')) {
    fact = s.facts.find((f) => `f${f.id}` === id && f.owner === 'hero');
    if (!fact) return false;
    if (fact.kind === 'scan') {
      key = fact.positive ? 'claim_scan_pos' : 'claim_scan_neg';
      g = 'scan';
      dir = fact.positive ? 1 : -1;
    } else if (fact.kind === 'passage') {
      key = 'claim_passage';
      g = 'passage';
      dir = 1;
    } else {
      dir = fact.area === topic.area ? 1 : -1;
      key = dir > 0 ? 'claim_against' : 'claim_alibi';
      g = fact.kind === 'near' ? 'near' : 'saw';
    }
  } else if (id === 'lie_against') {
    fact = { id: s.seq++, kind: 'saw', owner: 'hero', who: t, area: topic.area, slot: topic.slot, fake: true };
    key = 'claim_against';
    g = 'saw';
    dir = 1;
  } else if (id === 'lie_alibi') {
    fact = { id: s.seq++, kind: 'saw', owner: 'hero', who: t, area: s.p.hero!.route[topic.slot], slot: topic.slot, fake: true };
    key = 'claim_alibi';
    g = 'saw';
    dir = -1;
  } else if (id === 'lie_scan_pos' || id === 'lie_scan_neg') {
    const pos = id === 'lie_scan_pos';
    fact = { id: s.seq++, kind: 'scan', owner: 'hero', who: t, area: topic.area, slot: topic.slot, positive: pos, fake: true };
    key = pos ? 'claim_scan_pos' : 'claim_scan_neg';
    g = 'scan';
    dir = pos ? 1 : -1;
  } else return false;
  push(s, topic, { from: 'hero', kind: 'claim', target: t, fact, grounds: g, dir, text: text(s, 'hero', key, { t, a: fact.area, slot: topic.slot }) });
  s.heroClaims++;
  return true;
}
/** 反応する：発言に同意／疑問（1発言に1回）。聞いている人の疑いが少しだけ動き、話した人との仲も動く */
export function heroReact(s: CouncilState, lineId: number, how: 'agree' | 'doubt'): boolean {
  const topic = cTopic(s);
  const l = topic?.lines.find((x) => x.id === lineId);
  if (!topic || !l || l.from === 'hero' || l.from === 'system' || s.heroReact[lineId] || !l.target || l.dir === 0) return false;
  s.heroReact[lineId] = how;
  (how === 'agree' ? l.agree : l.doubt).push('hero');
  const sign = how === 'agree' ? 1 : -1;
  for (const o of cAlive(s)) {
    if (o === 'hero' || cVirus(s.p[o]!.role)) continue;
    const k = clamp(cRel(s, o, 'hero').c / 50, 0.2, 1.6);
    addSusp(s, o, l.target, 0.3 * k * Math.max(6, C_WEIGHT[l.grounds]) * cReactDir(l) * sign);
  }
  const r = cRel(s, l.from as CharId, 'hero');
  r.f = clamp(r.f + (how === 'agree' ? 2 : -3));
  return true;
}

// ---------- 根回し ----------
const topWant = (s: CouncilState, o: CharId, not: CharId[] = []) =>
  cAlive(s)
    .filter((t) => t !== o && !not.includes(t))
    .sort((a, b) => cWant(s, o, b) - cWant(s, o, a))[0];
function accepts(s: CouncilState, p: CharId, asker: CharId, vote: CharId, kind: CDealKind): boolean {
  if (vote === p) return false;
  if (cVirus(s.p[p]!.role) && mateOf(s, p, vote)) return false;
  const me = person(p);
  const r = cRel(s, p, asker);
  const n =
    (r.f - 50) * 0.6 + (r.c - 50) * 0.5 + me.followership * 0.2 - me.independence * 0.15 + cWant(s, p, vote) * 0.8 - (kind === 'alliance' ? 15 : 0) + (cVirus(s.p[p]!.role) && !cVirus(s.p[vote]!.role) ? 10 : 0) - 4 + rngOf(s).gauss(0, 8);
  return n > 0;
}
function startNemawashi(s: CouncilState) {
  s.phase = 'nemawashi';
  s.phaseAt = s.t;
  s.prompt = undefined;
  const rng = rngOf(s);
  // NPC どうしの根回し（主人公には見えない）
  for (const o of cAlive(s)) {
    if (o === 'hero') continue;
    const me = person(o);
    if (me.initiative < 45 || !rng.chance(0.5 + me.initiative / 300)) continue;
    const v = topWant(s, o, s.p[o]!.mates);
    if (!v || cWant(s, o, v) < 8) continue;
    const friend = cAlive(s)
      .filter((x) => x !== o && x !== 'hero' && x !== v)
      .sort((a, b) => cRel(s, b, o).f - cRel(s, a, o).f)[0];
    if (!friend) continue;
    const ok = accepts(s, friend, o, v, 'request');
    s.deals.push({ id: s.seq++, kind: 'request', from: o, to: friend, vote: v, accepted: ok, binds: ok ? [friend] : [], at: s.t });
  }
  // 感染者どうしの赤い相方通信
  if (s.p.hero?.alive && cVirus(s.p.hero!.role)) {
    const mate = s.p.hero!.mates.find((m) => s.p[m]?.alive);
    if (mate) {
      const options = cAlive(s)
        .filter((t) => t !== 'hero' && t !== mate)
        .sort((a, b) => cWant(s, mate, b) - cWant(s, mate, a))
        .slice(0, 3);
      s.red = { mate, options, pick: options[0], line: text(s, mate, 'red_suggest', { v: options[0] }) };
    }
  }
  // 主人公への持ちかけ（主人公の札は減らない）。仲の良い人・票が欲しい人から1〜2件
  const askers = cAlive(s)
    .filter((o) => s.p.hero?.alive && o !== 'hero' && !(s.red && s.red.mate === o))
    .map((o) => ({ o, n: cRel(s, o, 'hero').f + person(o).initiative * 0.4 + rng.gauss(0, 10) }))
    .sort((a, b) => b.n - a.n)
    .slice(0, 2);
  askers.forEach(({ o }, i) => {
    const v = topWant(s, o, [...s.p[o]!.mates, 'hero']);
    if (!v) return;
    const kind: CDealKind = cRel(s, o, 'hero').f >= 68 && i === 0 ? 'alliance' : 'request';
    s.deals.push({ id: s.seq++, kind, from: o, to: 'hero', vote: v, accepted: null, binds: [], at: s.t + 6000 + i * 16000, text: text(s, o, kind === 'alliance' ? 'deal_alliance' : 'deal_request', { v }) });
  });
}
/** 主人公の「根回しする」：約束／お願い／同盟。約束の相手の入れたい人は、相手が言う */
export function heroDeal(s: CouncilState, kind: CDealKind, to: CharId, vote?: CharId): CDeal | undefined {
  if (s.phase !== 'nemawashi' || s.cards <= 0 || to === 'hero' || !s.p[to]?.alive) return undefined;
  if (s.deals.some((d) => d.from === 'hero' && d.to === to)) return undefined;
  s.cards--;
  if (kind === 'promise') {
    const v = topWant(s, to, [...s.p[to]!.mates, 'hero']) ?? to;
    const d: CDeal = { id: s.seq++, kind, from: 'hero', to, vote: v, accepted: true, binds: ['hero'], at: s.t, reply: text(s, to, 'promise_reply', { v }) };
    const r = cRel(s, to, 'hero');
    r.c = clamp(r.c + 6);
    r.f = clamp(r.f + 2);
    s.deals.push(d);
    return d;
  }
  if (!vote || vote === to) {
    s.cards++;
    return undefined;
  }
  const ok = accepts(s, to, 'hero', vote, kind);
  const d: CDeal = { id: s.seq++, kind, from: 'hero', to, vote, accepted: ok, binds: ok ? (kind === 'alliance' ? [to, 'hero'] : [to]) : [], at: s.t, reply: text(s, to, ok ? 'deal_accept' : 'deal_decline', { v: vote }) };
  if (!ok) cRel(s, to, 'hero').c = clamp(cRel(s, to, 'hero').c - 1);
  s.deals.push(d);
  return d;
}
export function heroDealReply(s: CouncilState, id: number, accept: boolean): boolean {
  const d = s.deals.find((x) => x.id === id && x.to === 'hero' && x.accepted === null);
  if (!d || s.phase !== 'nemawashi') return false;
  d.accepted = accept;
  d.binds = accept ? (d.kind === 'alliance' ? ['hero', d.from] : ['hero']) : [];
  const r = cRel(s, d.from, 'hero');
  r.f = clamp(r.f + (accept ? 4 : -3));
  if (s.prompt?.kind === 'deal' && s.prompt.deal === id) s.prompt = undefined;
  return true;
}
export function heroRedPick(s: CouncilState, v: CharId) {
  if (s.red && s.red.options.includes(v)) s.red.pick = v;
}
/** 今の主人公の約束（投票画面に全部出す） */
export function cHeroBindings(s: CouncilState): CDeal[] {
  return s.deals.filter((d) => d.accepted && d.binds.includes('hero') && s.p[d.vote]?.alive);
}

// ---------- 投票 ----------
export function heroVote(s: CouncilState, v: CharId | 'skip'): boolean {
  if (s.phase !== 'vote' || !s.p.hero?.alive || v === 'hero') return false;
  s.ballots.hero = v;
  return true;
}
function npcVote(s: CouncilState, o: CharId): CharId | 'skip' {
  const me = person(o);
  const rng = rngOf(s);
  const noise = 11 - (NPC_BY_ID[o as NpcId]?.stats?.observation ?? 6);
  const scored = cAlive(s)
    .filter((t) => t !== o && !mateOf(s, o, t))
    .map((t) => ({ t, n: cWant(s, o, t) + rng.gauss(0, Math.max(2, noise)) + (s.red && s.red.mate === o && s.red.pick === t ? 30 : 0) }))
    .sort((a, b) => b.n - a.n);
  const own = scored[0] && scored[0].n > 8 ? scored[0].t : 'skip';
  const binds = s.deals.filter((d) => d.accepted && d.binds.includes(o) && s.p[d.vote]?.alive);
  if (!binds.length) return own;
  const counterpart = (d: CDeal) => (d.from === o ? d.to : d.from);
  const d = binds.sort((a, b) => cRel(s, o, counterpart(b)).f - cRel(s, o, counterpart(a)).f)[0];
  if (cVirus(s.p[o]!.role) && mateOf(s, o, d.vote)) return own;
  const gap = own === 'skip' ? 0 : Math.max(0, cWant(s, o, own) - cWant(s, o, d.vote));
  const keep = 0.45 + me.honesty * 0.003 + me.loyalty * 0.002 + (cRel(s, o, counterpart(d)).f - 50) * 0.006 - me.scheming * 0.003 - gap * 0.004;
  return rng.chance(clamp(keep, 0.05, 0.97)) ? d.vote : own;
}
function resolveVote(s: CouncilState) {
  for (const o of cAlive(s)) if (o !== 'hero') s.ballots[o] = npcVote(s, o);
  const counts: Partial<Record<CharId | 'skip', number>> = {};
  for (const o of cAlive(s)) {
    const v = s.ballots[o] ?? 'skip';
    counts[v] = (counts[v] ?? 0) + 1;
  }
  s.counts = counts;
  const entries = Object.entries(counts).sort((a, b) => b[1]! - a[1]!);
  const tied = entries.length > 1 && entries[0][1] === entries[1][1];
  const top = entries[0]?.[0];
  s.exiled = top && top !== 'skip' && !tied ? (top as CharId) : null;
  // 約束の守り・破りの記録（公開しない）と、約束された本人の気づき（票数のずれから）
  const pairs: { promiser: CharId; promisee: CharId; vote: CharId }[] = [];
  for (const d of s.deals.filter((d) => d.accepted)) for (const b of d.binds) pairs.push({ promiser: b, promisee: b === d.from ? d.to : d.from, vote: d.vote });
  const seen = new Set<string>();
  const uniq = pairs.filter((x) => {
    const k = `${x.promiser}>${x.promisee}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  for (const x of uniq) {
    const voted = s.ballots[x.promiser] ?? 'skip';
    if (voted !== x.vote) s.breaks.push({ who: x.promiser, to: x.promisee, vote: x.vote, voted, noticed: false });
  }
  const byPromisee = new Map<CharId, typeof uniq>();
  for (const x of uniq) byPromisee.set(x.promisee, [...(byPromisee.get(x.promisee) ?? []), x]);
  for (const [X, list] of byPromisee) {
    if (!s.p[X]?.alive) continue;
    for (const v of new Set(list.map((x) => x.vote))) {
      const S = list.filter((x) => x.vote === v).map((x) => x.promiser);
      const expected = S.length + (s.ballots[X] === v ? 1 : 0);
      const missing = expected - (counts[v] ?? 0);
      if (missing <= 0) continue;
      const all = missing >= S.length;
      for (const y of S) {
        const r = cRel(s, X, y);
        if (all) {
          r.f = clamp(r.f - 12);
          r.c = clamp(r.c - 20);
        } else r.c = clamp(r.c - 6);
        const b = s.breaks.find((b) => b.who === y && b.to === X);
        if (b) b.noticed = true;
      }
      s.notices.push({ to: X, kind: all ? 'betrayed' : 'betrayedSome', who: S, vote: v, missing });
    }
  }
  if (s.exiled) s.p[s.exiled]!.alive = false;
}

// ---------- 進行 ----------
export function councilTick(s: CouncilState, dt: number) {
  const end = s.t + Math.max(0, dt);
  while (s.t < end) {
    s.t = Math.min(end, s.t + 200);
    if (s.phase === 'situation') {
      if (s.t - s.phaseAt >= C_RULES.situation) {
        s.phase = 'agenda';
        s.phaseAt = s.agendaAt = s.t;
        if (!startTopic(s)) startNemawashi(s);
      }
    } else if (s.phase === 'agenda') {
      const topic = cTopic(s);
      if (topic) {
        stepTopic(s, topic);
        if (s.t - topic.startAt > C_RULES.topic + (topic.target === 'hero' || topic.coverAsked === 'hero' ? C_RULES.heroWait : 0)) closeTopic(s, topic);
      } else {
        const last = s.topics.at(-1);
        if (last && s.t - last.nextAt < 2200) continue;
        const room = s.t - s.agendaAt < C_RULES.agenda - 20000;
        if (s.topics.length >= s.maxTopics || !room || !startTopic(s)) startNemawashi(s);
      }
    } else if (s.phase === 'nemawashi') {
      if (!s.prompt) {
        const d = s.deals.find((d) => d.to === 'hero' && d.accepted === null && d.at <= s.t);
        if (d) s.prompt = { kind: 'deal', deal: d.id, until: s.t + 14000 };
      } else if (s.prompt.kind === 'deal' && s.t >= s.prompt.until) heroDealReply(s, s.prompt.deal, false);
      if (s.t - s.phaseAt >= C_RULES.nemawashi) {
        for (const d of s.deals) if (d.to === 'hero' && d.accepted === null) d.accepted = false;
        s.prompt = undefined;
        s.phase = 'vote';
        s.phaseAt = s.t;
      }
    } else if (s.phase === 'vote') {
      if (s.t - s.phaseAt >= C_RULES.vote) {
        resolveVote(s);
        s.phase = 'result';
        s.phaseAt = s.t;
      }
    } else break;
  }
}
/** 試作の「次へ」：今の段の残り時間を飛ばす（主人公の入力待ちは飛ばさない） */
export function councilSkip(s: CouncilState) {
  const left = cPhaseLeft(s);
  if (s.phase === 'agenda') {
    const t = cTopic(s);
    if (t && !s.prompt) t.nextAt = Math.min(t.nextAt, s.t);
    councilTick(s, 400);
    return;
  }
  if (left > 0) councilTick(s, left + 200);
}
export function cPhaseLeft(s: CouncilState): number {
  const dur = s.phase === 'situation' ? C_RULES.situation : s.phase === 'agenda' ? C_RULES.agenda : s.phase === 'nemawashi' ? C_RULES.nemawashi : s.phase === 'vote' ? C_RULES.vote : 0;
  const at = s.phase === 'agenda' ? s.agendaAt : s.phaseAt;
  return Math.max(0, dur - (s.t - at));
}
/** 状況の3行（亡くなった人・物資・施設の記録） */
export function cSituation(s: CouncilState): string[] {
  const recs = s.facts.filter((f) => f.kind === 'record');
  const recText = recs.length
    ? recs
        .slice(0, 4)
        .map((f) => `${cName(s, f.who)}＝${C_SLOT_WORD[f.slot]}・${f.area}`)
        .join('　')
    : '記録なし';
  return [
    s.dead.length ? `${s.dead.map((d) => cName(s, d)).join('・')}さんが亡くなった（最後に${s.deathArea}の近く）` : '亡くなった人はいない',
    `物資　${s.supplies[0]} / ${s.supplies[1]}`,
    `施設の記録　${recText}`,
  ];
}
