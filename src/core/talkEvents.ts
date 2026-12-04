/**
 * 会話イベント（2026-12-04 本人の依頼。スレッド「会話イベントを点検して増やす」、設計は共有フォルダ talk_events_1204/）。
 * NPC が自分から主人公に近づいて、ほかの人のことで話を持ちかける。選んだ結果は友好度だけでなく、
 * 翌日の組む相手（緩い約束・NPC どうしの信頼）、狙う相手（敵意）、噂、頼まれごとに残る。
 *
 * - 型：打算（ランキング・ピース。calc）／評判（rep）／頼みごと（ask）／特殊条件（special）。
 * - 段：打算は誰とでも、評判・頼みごとは主人公との友好度 TALK.friendStage から（本人の決め：打算 → 友情 → 異性）。
 * - 1 日 1 つ（その日の出来事は朝に 1 回だけ選ぶ）。同じ人の同じ出来事は大会で 1 回。噂が本人に届いた時は、それを先に。
 * - 相手（{target}）は、その日の順位・ピース・NPC どうしの関係から選ぶ。主人公への補正は無い。
 * - 頼まれごと（errand）は、相手に話しかけた時に始まる場面（知らせる・探る・間に入る・話してみる・一緒に声をかける）。
 * 画面と流れは app/talkEvents.ts、台詞は data/talk_events.json。
 */
import data from '../data/talk_events.json';
import { HIDDEN, NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { SPEECH_STYLE } from '../npc/speech';
import { Rng } from './rng';
import { addRespect, friendOf } from './friendship';
import { addInfo, adjustRel, aliveNpcs, allied, learn, pledged, rel, shortName } from './state';
import { lifeFriend, lifeOf } from './life';
import { makePledge } from './aftermath';
import { allianceOf, alliances } from './bonds';
import { heroWing, pairTime, scenesOf, wingNpcs } from './lifeScenes';
import type { GameState } from './types';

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
};

export type Line = { s: string; t: string; e?: string };
type Row = [string, string, string, string, string];
interface EvChoice { id: string; label: string; cond?: string }
interface EvDef {
  type: 'calc' | 'rep' | 'ask' | 'special'; stage: 'calc' | 'friend' | 'love'; title: string; q: string; choices: EvChoice[];
  lines?: Partial<Record<NpcId, Record<string, string | string[]>>>;
  tone?: Record<string, Row | Row[]>;
}
const DATA = data as unknown as { events: Record<string, EvDef>; errand: Record<string, string | Row> };
export const TALK_EVENTS = DATA.events;

const STYLE_INDEX: Record<string, number> = { casual: 0, polite: 1, stern: 2, lady: 3, elder: 4 };
const toneOf = (row: Row, npc: CharId): string => row[STYLE_INDEX[SPEECH_STYLE[npc] ?? 'casual'] ?? 0] || row[0];

export interface TalkPlan {
  day: number; id: string; npc: NpcId; target?: CharId; target2?: CharId; third?: NpcId;
  /** 噂が本人に届いた時：言い出した人と、噂の種類 */
  teller?: NpcId; rumorKind?: Rumor['kind'];
  done?: boolean;
}
export interface Errand {
  kind: 'tip' | 'probe' | 'betray' | 'mediate' | 'meet' | 'helped' | 'report' | 'defendHeard';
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
  const own = ev?.lines?.[npc]?.[key];
  if (own !== undefined) return Array.isArray(own) ? own : [own];
  const tone = ev?.tone?.[key];
  if (!tone) return [];
  const rows = (Array.isArray(tone[0]) ? tone : [tone]) as Row[];
  return rows.map((r) => toneOf(r, npc));
}
export function errandLine(key: string, npc: CharId): string {
  const v = DATA.errand[key];
  if (!v) return '';
  return typeof v === 'string' ? v : toneOf(v as Row, npc);
}

/** {target} などを名前に置き換える */
export function fillTalk(s: GameState, text: string, p: Partial<TalkPlan> & { speaker?: CharId; a?: CharId; b?: CharId; foes?: string }): string {
  const nm = (id?: CharId) => (id ? (id === 'hero' ? s.hero.name : shortName(s, id)) : '');
  return text
    .replace(/\{target\}/g, nm(p.target)).replace(/\{target2\}/g, nm(p.target2)).replace(/\{third\}/g, nm(p.third))
    .replace(/\{teller\}/g, nm(p.teller)).replace(/\{speaker\}/g, nm(p.speaker ?? p.npc)).replace(/\{a\}/g, nm(p.a)).replace(/\{b\}/g, nm(p.b))
    .replace(/\{foes\}/g, p.foes ?? '');
}

// ---------------- 順位とピース ----------------

/** 直近のメインマッチの順位（今日の結果、無ければ前の日）。生きている人だけ */
export function latestRanking(s: GameState): CharId[] {
  const r = s.today.mainRanking?.length ? s.today.mainRanking : [...s.history].reverse().find((h) => h.mainRanking.length)?.mainRanking ?? [];
  return r.filter((id) => s.actors[id]?.alive);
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
  if (!ev || ev.type === 'special' || ev.stage === 'love') return null;
  const T = talkOf(s);
  if (T.done.includes(`${id}:${npc}`)) return null;
  const hasLines = !!ev.lines?.[npc] || !!ev.tone;
  if (!hasLines) return null;
  if (ev.stage === 'friend' && friendOf(s, npc) < TALK.friendStage) return null;
  const others = wingNpcs(s).filter((x) => x !== npc && sameWing(s, x, npc));
  const rk = latestRanking(s);
  const n = rk.length;
  const heroTop = n > 0 && rk[0] === 'hero';
  const like = (x: CharId) => rel(s, npc, x).like;
  switch (id) {
    case 'calc_top': {
      if (!n || heroTop) return null;
      const target = rk.find((x) => x !== npc && x !== 'hero' && others.includes(x as NpcId));
      if (!target || allied(s, npc, target) || like(target) >= 40) return null;
      const hr = rk.indexOf('hero');
      const target2 = hr >= 0 && hr <= 2 ? rk.find((x) => x !== npc && x !== 'hero' && x !== target && others.includes(x as NpcId)) : undefined;
      return { id, npc, target, target2, w: 1 + (per(npc)!.ambition - 50) / 50 };
    }
    case 'calc_join': {
      // 主人公が 1 位：組みたい人。乗っかりたい（ついていく・野心）人ほど来る。主人公を落としたい側にいる人は来ない
      if (!heroTop || pledged(s, npc, 'hero') || allied(s, npc, 'hero')) return null;
      if (T.aims.some((a) => a.target === 'hero' && a.by.includes(npc) && s.day - a.day <= 1)) return null;
      return { id, npc, w: 0.6 + (per(npc)!.followership + per(npc)!.ambition) / 150 };
    }
    case 'calc_warn': {
      const aim = T.aims.find((a) => a.target === 'hero' && s.day - a.day <= 1 && !a.by.includes(npc) && a.by.some((b) => b !== 'hero' && s.actors[b]?.alive));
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
      const low = (x: CharId) => rk.indexOf(x) >= Math.floor(n * TALK.lowHalf);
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
  if (T.plan?.day === s.day) return T.plan;
  if (!pairTime(s)) return undefined;
  spreadRumors(s);
  formFactions(s);
  const here = wingNpcs(s);
  // 噂が届いた人
  const r = T.rumors.find((x) => x.reached && x.kind !== 'defend' && !T.done.includes(`rumor:${x.about}:${x.day}`) && here.includes(x.about));
  if (r) {
    T.plan = { day: s.day, id: 'rumor_reached', npc: r.about, teller: r.teller, rumorKind: r.kind };
    T.done.push(`rumor:${r.about}:${r.day}`);
    return T.plan;
  }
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

/** その人に、まだ話していない会話イベントがあるか（自分から近づいてくる） */
export function talkWants(s: GameState, npc: NpcId): boolean {
  const p = todaysTalk(s);
  return !!p && !p.done && p.npc === npc && !!p.id && pairTime(s) && sameWing(s, npc, 'hero');
}

// ---------------- 選んだ結果 ----------------

export interface TalkResult { lines: Line[]; notes: string[] }

const say = (npc: NpcId, text: string, e = 'normal'): Line => ({ s: npc, t: text, e });

/** 選んだ結果を残し、返事の台詞と知らせを返す */
export function applyTalk(s: GameState, p: TalkPlan, choice: string): TalkResult {
  const T = talkOf(s);
  p.done = true;
  if (p.id !== 'rumor_reached' && !T.done.includes(`${p.id}:${p.npc}`)) T.done.push(`${p.id}:${p.npc}`);
  const n = p.npc;
  const out: TalkResult = { lines: [], notes: [] };
  const reply = (key: string, e = 'normal') => { for (const t of evLines(p.id, n, key)) out.lines.push(say(n, fillTalk(s, t, p), e)); };
  const friend = (d: number, who: NpcId = n) => lifeFriend(s, who, d, `talk:${p.id}:${p.day}:${who}`);
  const pledge = (who: NpcId, note: string) => { if (!pledged(s, 'hero', who)) makePledge(s, 'hero', who, note); out.notes.push(`pledge:${who}`); };
  const tg = p.target as NpcId | undefined;
  switch (`${p.id}.${choice}`) {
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
      if (sec) { learn(s, 'hero', sec.infoId, n, 0.9); out.lines.push({ s: 'narrator', t: fillTalk(s, errandLine('secretNarr', n), { speaker: n, a: sec.a, b: sec.b }) }); }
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
      const names = foes.map((f) => shortName(s, f)).join('と') || '誰か';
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
      if (sec) { learn(s, 'hero', sec.infoId, n, 0.9); out.lines.push({ s: 'narrator', t: fillTalk(s, errandLine('secretNarr', n), { speaker: n, a: sec.a, b: sec.b }) }); }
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
    // ---- 噂が本人に届く ----
    case 'rumor_reached.sorry':
      reply('sorry', 'sad'); adjustRel(s, n, 'hero', { hostility: -4 });
      break;
    case 'rumor_reached.deny': {
      const believed = (hid(n)?.suspicion ?? 5) < 5 || Rng.derive(s.seed, `talkDeny:${p.day}:${n}`).chance(0.35);
      reply(believed ? 'denyOk' : 'denyNo', believed ? 'normal' : 'anger');
      if (believed) { adjustRel(s, n, p.teller!, { trust: -5 }); adjustRel(s, n, 'hero', { like: 3 }); }
      else { adjustRel(s, n, 'hero', { hostility: 10, trust: -6 }); noteFoe(s, n, true, 'self'); out.notes.push('foes'); }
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
  return T.errands.find((e) => (e.kind === 'report' ? e.from === npc : e.target === npc)) ?? null;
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
      narr('helpedNarr'); tsay('helped', e.target, 'smile');
      lifeFriend(s, e.target, 3, key);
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

export const isTalkNpc = (id: CharId): id is NpcId => id !== 'hero' && !!NPC_BY_ID[id as NpcId];
