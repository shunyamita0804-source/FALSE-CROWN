/**
 * 仲介：組む誘いを断られた時、同盟の仲間・真同盟の相手・恋人に口をきいてもらう。逆に、主人公が断った人のために、仲の良い人が頼みに来る（2026-12-28 本人）。
 * ここは決まりだけ（誰に頼めるか・通りやすさ・結果の当て方）。歩かせる・聞くのは app/mediate.ts、台詞は data/mediate.json（元は tools/mediate/）、説明は docs/mediate.md。
 *
 * 通るかどうかは、仲介役と相手の仲で決まる（主人公との仲は少しだけ）。使えるのは生活棟・奈落棟の自由な時間だけで、競技の中では使えない。
 */
import { twinOf, NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { FINAL_DAY } from '../data/config';
import { absorb, commit } from '../npc/negotiation';
import { inCubicle } from '../world/presence';
import { joinAlliance, otherAlliance, sameAlliance } from './bonds';
import { callTime, canCall } from './callon';
import { addFriend, addRespect, isTrueAlly, teamWeight } from './friendship';
import { hallWaiting } from './hallwait';
import { wingNpcs } from './lifeScenes';
import { isLover, npcPartnerOf } from './lover';
import { medAfter, medOf, type Errand, type MedKind, type MedOpen } from './mediatePact';
import { medalIssued } from './rescue';
import { Rng } from './rng';
import { adjustRel, noTeam, pledged, rel, transfer } from './state';
import type { GameState, Info } from './types';

/** 調整値（仮の決め 2026-12-28）。時間は館の時計の通算（ミリ秒） */
export const MEDIATE = {
  /** 断られてから頼める日数（0＝その日だけ）・話がついてから組みに行ける日数 */
  refusedDays: 1, openDays: 1,
  /** 通る線：同盟・次の競技だけ。sure＝仲介役が「見込みがある」と言う線 */
  ally: 0.4, pledge: 0.12, sure: 0.35,
  /** 話を盛る人の上乗せ・やきもちの引き分・その日の運の幅 */
  boast: 0.25, jealous: 0.3, luck: 0.15,
  /** 礼を求める人の成功報酬（メダル） */
  fee: 2,
  /** 相手と話す長さ・会えずに諦めるまで・主人公を探す長さ */
  talk: 7000, seek: 130_000, back: 120_000,
  /** 頼みに来るまでの間・来る割合 */
  after: 90_000, chance: 0.75,
  /** 主人公が付ける条件のメダル */
  cond: 1,
} as const;
/** 礼を求める人・話を盛る人（docs/persona_cards.md） */
export const FEE: readonly NpcId[] = ['npc_04_mido', 'npc_10_kujo', 'npc_25_rex', 'npc_19_celine'] as NpcId[];
export const BOAST: readonly NpcId[] = ['npc_18_lance', 'npc_26_monica', 'npc_24_watt', 'npc_23_sebastian', 'npc_11_kisaragi'] as NpcId[];

const FREE = new Set(['morning', 'house', 'watch', 'night']);
/** 仲介を使える時間か（生活棟・奈落棟の自由時間だけ） */
export const medTime = (s: GameState): boolean => FREE.has(s.phase) && s.day < FINAL_DAY && !hallWaiting(s);
const near = (s: GameState, id: NpcId): boolean => !!s.actors[id]?.alive && s.actors[id].house === s.actors.hero.house;
/** 主人公のために動いてくれる人（同盟の仲間・真同盟・恋人） */
export const isBacker = (s: GameState, id: NpcId): boolean => sameAlliance(s, 'hero', id) || isTrueAlly(s, id) || isLover(s, id);
export const backers = (s: GameState): NpcId[] => wingNpcs(s).filter((n) => near(s, n) && isBacker(s, n));

// ---------------- 主人公から頼む ----------------

const settled = (s: GameState, who: NpcId, kind: MedKind): boolean => sameAlliance(s, 'hero', who) || noTeam(s, 'hero', who) || (kind === 'pledge' && !!pledged(s, 'hero', who));

/** 主人公の誘いを断った（ふつうの生活の中だけ）。頼める人がいれば、その人たちを返す（1 日 1 回だけ知らせるのは呼ぶ側） */
export function noteRefused(s: GameState, who: NpcId, kind: MedKind): NpcId[] {
  if (!medTime(s) || settled(s, who, kind)) return [];
  const m = medOf(s), old = m.refused.find((x) => x.who === who);
  m.refused = m.refused.filter((x) => x.who !== who);
  // 同盟も約束も断られた人は、同盟の方を覚えておく
  m.refused.push({ who, day: s.day, kind: old?.day === s.day && old.kind === 'ally' ? 'ally' : kind });
  return m.asked === s.day ? [] : backers(s).filter((n) => n !== who);
}

/** この人に、だれへの口利きを頼めるか */
export function medTargets(s: GameState, med: NpcId): NpcId[] {
  if (!medTime(s) || !near(s, med) || !isBacker(s, med)) return [];
  const m = medOf(s);
  return m.refused.filter((x) => s.day - x.day <= MEDIATE.refusedDays && x.who !== med && near(s, x.who) && !settled(s, x.who, x.kind) && !m.open.some((o) => o.who === x.who)).map((x) => x.who);
}
/** 頼めない理由（頼めるなら null） */
export function medBlocked(s: GameState): 'used' | 'busy' | null {
  const m = medOf(s);
  return m.cur ? 'busy' : m.asked === s.day ? 'used' : null;
}

/** 仲介役と相手の仲（相手が仲介役をどう思っているか）。0 より下は、話を聞いてもらえない */
export function tie(s: GameState, med: NpcId, who: NpcId): number {
  const r = rel(s, who, med);
  return (r.trust - 32) / 25 + (r.like - 14) / 40 + (sameAlliance(s, med, who) ? 0.5 : 0) + (twinOf(med) === who ? 1 : 0) + (npcPartnerOf(s, med) === who ? 0.6 : 0);
}
/** 仲介役が引き受けないほど、2 人の仲が悪い */
export function medCant(s: GameState, med: NpcId, who: NpcId): boolean {
  const a = rel(s, med, who), b = rel(s, who, med);
  return a.hostility >= 40 || a.wary >= 70 || b.hostility >= 40 || b.wary >= 70;
}
export const cantToday = (s: GameState, med: NpcId, who: NpcId): boolean => medOf(s).cant[`${med}:${who}`] === s.day;
export function noteCant(s: GameState, med: NpcId, who: NpcId): void { medOf(s).cant[`${med}:${who}`] = s.day; }

/** 頼んだら礼を求められるか（恋人・真同盟からは取らない。メダルを配る前の日も無し） */
export const feeOf = (s: GameState, med: NpcId): number => (FEE.includes(med) && medalIssued(s.day) && !isLover(s, med) && !isTrueAlly(s, med) ? MEDIATE.fee : 0);
/** 恋人に、恋人と同じ性別の人への口利きを頼んだ */
export const jealousOf = (s: GameState, med: NpcId, who: NpcId): boolean => isLover(s, med) && NPC_BY_ID[med].gender === NPC_BY_ID[who].gender && NPC_BY_ID[med].gender !== s.hero.gender;

/** 通りやすさ。boast を抜いた値も、後で「正直に言う」時に使う */
export function medScore(s: GameState, med: NpcId, who: NpcId, jeal = false): number {
  const luck = (Rng.derive(s.seed, `mediate:${s.day}:${med}:${who}`).next() * 2 - 1) * MEDIATE.luck;
  return tie(s, med, who) + teamWeight(s, who) * 0.3 - (jeal ? MEDIATE.jealous : 0) + luck;
}
/** その通りやすさで、どこまで話がつくか */
export function medResult(s: GameState, med: NpcId, who: NpcId, score: number): MedKind | 'no' {
  const r = rel(s, who, 'hero');
  if (tie(s, med, who) < 0 || r.hostility >= 40 || r.wary >= 70) return 'no';
  // 別の同盟にいる人は、同盟までは受けない
  if (score >= MEDIATE.ally && !otherAlliance(s, who)) return 'ally';
  return score >= MEDIATE.pledge && !pledged(s, 'hero', who) ? 'pledge' : 'no';
}

/** 頼んだ：仲介役が相手の所へ向かう */
export function startErrand(s: GameState, med: NpcId, who: NpcId): Errand {
  const m = medOf(s), jeal = jealousOf(s, med, who);
  m.asked = s.day;
  m.askedWho = who;
  if (jeal) addFriend(s, 'hero', med, -2, `mediate:jealous:${s.day}`);
  return (m.cur = { side: 'hero', med, who, kind: m.refused.find((x) => x.who === who)?.kind ?? 'ally', day: s.day, phase: s.phase, wing: String(s.actors.hero.house), step: 'go', until: s.simTime + MEDIATE.seek, fee: feeOf(s, med), jeal });
}
/** 相手と話し終えた：結果を決める（主人公にはまだ見せない） */
export function settleErrand(s: GameState, e: Errand): void {
  if (e.side === 'npc') { e.result = condTaken(s, e) ? 'pledge' : 'no'; return; }
  const base = medScore(s, e.med, e.who, e.jeal), brag = BOAST.includes(e.med) && !e.jeal;
  e.score = base;
  e.result = medResult(s, e.med, e.who, base + (brag ? MEDIATE.boast : 0));
  e.boast = brag && e.result !== 'no';
}
/** 主人公が結果を聞いた。払った礼の枚数を返す */
export function closeErrand(s: GameState, e: Errand): number {
  const m = medOf(s);
  m.cur = undefined;
  if (e.side === 'npc') return 0;
  // 会えなかった時は、今日の 1 回に数えない
  if (e.result === 'miss' || !e.result) { m.asked = 0; m.askedWho = undefined; return 0; }
  if (e.result === 'no') { m.refused = m.refused.filter((x) => x.who !== e.who); return 0; }
  const pay = Math.min(e.fee ?? 0, s.actors.hero.pieces);
  if (pay) transfer(s, 'hero', e.med, pay, '仲介の礼');
  m.open = m.open.filter((x) => x.who !== e.who);
  m.open.push({ who: e.who, med: e.med, kind: e.result, day: s.day, boast: e.boast, score: e.score ?? 0 });
  return pay;
}
/** 途中でやめる（時間・棟が替わった・脱落）。話が済んでいたら結果は生きる */
export const dropErrand = (s: GameState): Errand | undefined => { const m = medOf(s), e = m.cur; m.cur = undefined; if (e?.side === 'hero' && !e.result) { m.asked = 0; m.askedWho = undefined; } return e; };

/** 話がついて、主人公が来るのを待っている人 */
export function openFor(s: GameState, who: NpcId): MedOpen | undefined {
  const o = medOf(s).open.find((x) => x.who === who);
  return o && medTime(s) && near(s, who) && s.day - o.day <= MEDIATE.openDays && !settled(s, who, o.kind) ? o : undefined;
}
/** 主人公の答え。join＝組む（honest＝盛られた話を正した）。組めたら true */
export function answerOpen(s: GameState, o: MedOpen, how: 'join' | 'oath' | 'honest' | 'leave'): boolean {
  const m = medOf(s);
  m.open = m.open.filter((x) => x !== o);
  m.refused = m.refused.filter((x) => x.who !== o.who);
  if (how === 'leave') {
    adjustRel(s, o.who, 'hero', { like: -3 });
    if (s.actors[o.med]?.alive) addFriend(s, 'hero', o.med, -2, `mediate:leave:${s.day}`);
    return false;
  }
  if (how === 'honest') {
    addRespect(s, o.who, 3, `mediate:honest:${s.day}`);
    // 盛った分を抜いても、その組み方の線を越えているか
    if (o.score < (o.kind === 'ally' ? MEDIATE.ally : MEDIATE.pledge)) return false;
  }
  if (how === 'oath') m.oaths = [...m.oaths.filter((x) => x.who !== o.who), { who: o.who, day: s.today.mainRanking ? s.day + 1 : s.day }];
  if (o.kind === 'ally') joinAlliance(s, 'hero', o.who);
  else if (!pledge(s, 'hero', o.who)) return false;
  m.pacts = [...m.pacts.filter((x) => x.who !== o.who), { who: o.who, med: o.med, kind: o.kind, day: s.day, side: 'hero' }];
  return true;
}
const pledge = (s: GameState, from: CharId, to: CharId): boolean => !!commit(s, { kind: 'pledge', from, to, payNow: 0, payOnSuccess: 0, untilDay: Math.min(s.day + 2, FINAL_DAY) });

/** 盛られた話に合わせた相手が、その日のクラウン・マッチで奈落棟へ落ち、主人公は残った */
export function checkOaths(s: GameState): void {
  const m = medOf(s);
  if (!m.oaths.length || (s.phase !== 'watch' && s.phase !== 'night' && m.oaths.every((x) => x.day >= s.day))) return;
  for (const o of m.oaths) {
    if (o.day !== s.day || !s.today.mainRanking || !s.actors[o.who]?.alive || s.actors[o.who].house !== 'prison' || s.actors.hero.house !== 'living') continue;
    adjustRel(s, o.who, 'hero', { trust: -8 });
    addFriend(s, 'hero', o.who, -2, `mediate:oath:${s.day}`);
    medAfter(s, o.who, 'oath', undefined, 'awkward');
  }
  m.oaths = m.oaths.filter((x) => x.day > s.day);
}

// ---------------- NPC の側から頼みに来る ----------------

/** 主人公が誘いを断った。後で、その人と仲の良い人が頼みに来るかもしれない */
export function noteHeroRefused(s: GameState, who: NpcId, kind: MedKind): void {
  if (!medTime(s)) return;
  const m = medOf(s);
  // 1 度頼みに来た人のためには、もう来ない
  if (m.heroNo.some((x) => x.who === who)) return;
  m.heroNo.push({ who, day: s.day, at: s.simTime, kind });
}

/** 今、頼みに来る人がいれば決める */
export function planPlea(s: GameState): Errand | null {
  const m = medOf(s);
  if (m.cur || m.came === s.day || !medTime(s) || !callTime(s)) return null;
  for (const x of m.heroNo) {
    if (x.at < 0 || s.day - x.day > 1 || (s.day === x.day && s.simTime - x.at < MEDIATE.after)) continue;
    if (!near(s, x.who) || pledged(s, 'hero', x.who) || settled(s, x.who, 'pledge')) continue;
    const meds = backers(s).filter((n) => n !== x.who && canCall(s, n) && !medCant(s, n, x.who) && tie(s, x.who, n) >= 0).sort((a, b) => tie(s, x.who, b) - tie(s, x.who, a));
    if (!meds.length) continue;
    const go = Rng.derive(s.seed, `plea:${x.day}:${x.who}`).chance(MEDIATE.chance);
    x.at = -1; // 来ても来なくても、1 度だけ
    if (!go) continue;
    return (m.cur = { side: 'npc', med: meds[0], who: x.who, kind: 'pledge', day: s.day, phase: s.phase, wing: String(s.actors.hero.house), step: 'back', until: s.simTime + MEDIATE.back });
  }
  return null;
}
/** 声をかけた（この日はもう来ない） */
export function notePlea(s: GameState): void { medOf(s).came = s.day; }

/** 主人公が知らず、その人が確かに知っている話（条件に出せる情報） */
export function condInfo(s: GameState, who: NpcId): Info | undefined {
  const mine = s.actors.hero.knows;
  return Object.entries(s.actors[who].knows).filter(([id, k]) => k.conf >= 0.5 && !mine[id]).map(([id]) => s.infos[id])
    .filter((i): i is Info => !!i?.text && i.source !== 'public' && !i.about.includes('hero') && !i.about.includes(who) && i.kind !== 'profile' && i.kind !== 'result' && !(i.tags ?? []).includes('life'))
    .sort((a, b) => b.value - a.value)[0];
}
export const condMedal = (s: GameState, who: NpcId): boolean => medalIssued(s.day) && s.actors[who].pieces > MEDIATE.cond;
/** 相手が条件をのむか（欲の強い人ほどメダルを渋り、疑い深い人ほど話すのを渋る） */
function condTaken(s: GameState, e: Errand): boolean {
  const p = NPC_BY_ID[e.who].personality, r = rel(s, e.who, 'hero');
  if (e.cond === 'medal' ? !condMedal(s, e.who) : !condInfo(s, e.who)) return false;
  const want = 0.75 + r.like / 100 + (r.trust - 40) / 100 - (e.cond === 'medal' ? p.greed : p.suspicion) / 180;
  return Rng.derive(s.seed, `cond:${s.day}:${e.who}`).next() < want;
}
/** 主人公が受けた（条件が通った時は、その品も渡る）。渡った話を返す */
export function takePlea(s: GameState, e: Errand, paid: boolean): Info | undefined {
  const m = medOf(s);
  m.cur = undefined;
  if (!pledge(s, e.who, 'hero')) return undefined;
  let got: Info | undefined;
  if (paid && e.cond === 'medal') transfer(s, e.who, 'hero', MEDIATE.cond, '仲介の条件');
  if (paid && e.cond === 'info') { got = condInfo(s, e.who); if (got) absorb(s, 'hero', got.id, e.who, 0.8); }
  m.pacts = [...m.pacts.filter((x) => x.who !== e.who), { who: e.who, med: e.med, kind: 'pledge', day: s.day, side: 'npc' }];
  adjustRel(s, e.who, 'hero', { trust: 3, like: 4 });
  addFriend(s, 'hero', e.med, 2, `mediate:plea:${s.day}`);
  medAfter(s, e.who, 'thx', undefined, 'light');
  return got;
}
/** 主人公が断った：頼みに来た人との仲が少し下がる */
export function refusePlea(s: GameState, e: Errand): void {
  medOf(s).cur = undefined;
  addFriend(s, 'hero', e.med, -2, `mediate:pleaNo:${s.day}`);
  adjustRel(s, e.who, 'hero', { like: -2 });
}

/** 日が替わった・組めた・脱落した人の分を片づける */
export function tidyMediate(s: GameState): void {
  const m = medOf(s);
  m.refused = m.refused.filter((x) => s.day - x.day <= MEDIATE.refusedDays && s.actors[x.who]?.alive && !sameAlliance(s, 'hero', x.who));
  m.open = m.open.filter((x) => s.day - x.day <= MEDIATE.openDays && s.actors[x.who]?.alive && !settled(s, x.who, x.kind));
}
/** 今日もう口をきいてもらった相手か（計略の「勧誘を頼む」と重ねない） */
export const mediatedToday = (s: GameState, who: CharId): boolean => { const m = medOf(s); return (m.asked === s.day && m.askedWho === who) || m.open.some((x) => x.who === who); };
/** 相手が歩いて話しに行ける状態か */
export const reachable = (s: GameState, id: NpcId): boolean => near(s, id) && !inCubicle(s, id);
