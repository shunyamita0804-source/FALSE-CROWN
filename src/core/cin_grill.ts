/**
 * インサイトの「問い詰める」（2026-12-04 本人「チーム内の人が他の人と話してたとか、問いかけれるように。チャットでそういう会話も」）。
 *
 * 仲間の怪しい動き（matches/cin.ts の CinSight：扉の前・受付・休憩中の密会・違ったヒント）を、チームのチャットで問いただす。
 * 返事は、本当にやましいことがあるか（cinGuilt）・聞かれた人の聞いた人への信頼と好意・素直さ・腹黒さ・支配欲・聞き方で決まる。
 * - やましくない人：説明する。強く問い詰めると気を悪くすることがある。
 * - やましい人：認める（受け取った物はチームに打ち明ける）／否定する／はぐらかす（聞いた人にも怪しい所があれば逆に問い返す）／気を悪くしたふり。
 * 聞いた人の受け止め（納得・疑いが残る・礼・引き下がる・謝る）と、関係の動きもここで決める。描画から独立（tests/cin_grill.test.ts）。
 */
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { cinGuilt, type CinGuilt, type CinSight, type CinState, type GrillReact, type GrillReply } from '../matches/cin';
import { adjustRel, rel } from './state';
import type { GameState } from './types';

export type GrillTone = 'soft' | 'hard';
export interface GrillIn {
  guilt: CinGuilt;
  tone: GrillTone;
  /** 聞かれた人から聞いた人への信頼（0〜100）と好意（-100〜100） */
  trust: number;
  like: number;
  /** 聞かれた人の性格（0〜100） */
  honesty: number;
  scheming: number;
  dominance: number;
  /** 聞いた人にも怪しい所がある（逆に問い返せる） */
  counter: boolean;
  /** 噂で聞いただけの件 */
  rumor: boolean;
  /** 0〜1 の決まった乱数 2 つ */
  roll: number;
  roll2: number;
}

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/** 認める見込み（やましい人だけ） */
export function admitChance(x: GrillIn): number {
  const got = x.guilt.what === 'tip' || x.guilt.what === 'gift' || x.guilt.what === 'xhint';
  return clamp(0.12 + x.honesty / 250 + (x.trust - 50) / 150 + x.like / 400 + (x.tone === 'hard' ? 0.18 : 0) - x.scheming / 350
    + (got ? 0.15 : 0) + (x.guilt.what === 'deal' ? 0.05 : 0) - (x.rumor ? 0.1 : 0), 0.05, 0.9);
}

export function grillReply(x: GrillIn): GrillReply {
  if (!x.guilt.guilty) {
    if (x.tone === 'soft') return 'explain';
    const p = clamp(0.2 + x.dominance / 250 + (50 - x.trust) / 200 + (x.rumor ? 0.1 : 0), 0.05, 0.7);
    return x.roll < p ? 'offended' : 'explain';
  }
  if (x.roll < admitChance(x)) return 'admit';
  if (x.tone === 'hard' && x.dominance >= 60 && x.roll2 < 0.5) return 'offended';
  if (x.counter && x.roll2 < 0.6) return 'deflect';
  return x.scheming >= 55 || x.roll2 < 0.7 ? 'deny' : 'deflect';
}

/** 聞いた人の受け止め。askerTrust は聞いた人から聞かれた人への信頼 */
export function grillReact(reply: GrillReply, guilt: CinGuilt, askerTrust: number, roll: number): GrillReact {
  if (reply === 'admit') return guilt.what === 'gave' || guilt.what === 'lie' ? 'doubt' : 'thanks';
  if (reply === 'explain') return 'accept';
  if (reply === 'offended') return guilt.guilty ? 'doubt' : 'sorry';
  if (reply === 'deflect') return 'drop';
  return askerTrust + roll * 20 >= 62 ? 'accept' : 'doubt';
}

/** 打ち明けた中身（認めた時だけ。チャットの文に入る） */
export function grillInfo(reply: GrillReply, guilt: CinGuilt): { info?: string; text?: string; other?: CharId } {
  if (reply === 'admit') {
    const text = guilt.what === 'gift' ? `${guilt.n ?? 0}:${guilt.ch ?? ''}` : guilt.text;
    return { info: guilt.what, ...(text ? { text } : {}), ...(guilt.other ? { other: guilt.other } : {}) };
  }
  return {};
}

const hashN = (x: string) => { let k = 7; for (const c of x) k = (k * 31 + c.charCodeAt(0)) >>> 0; return k; };
const roll01 = (x: string) => (hashN(x) % 1000) / 1000;
const persona = (id: CharId) => {
  const p = id === 'hero' ? undefined : NPC_BY_ID[id as NpcId]?.personality;
  return { honesty: p?.honesty ?? 50, scheming: p?.scheming ?? 50, dominance: p?.dominance ?? 50 };
};

/** 聞いた人にも怪しい所があるか（同じ問題で、聞かれた人が見た、聞いた人の件） */
export function hasCounter(S: CinState, asker: CharId, target: CharId): boolean {
  return (S.sights ?? []).some((x) => x.who === asker && x.q === S.qi && x.by.includes(target));
}

export interface GrillOutcome { reply: GrillReply; react: GrillReact; info?: string; text?: string; other?: CharId; guilt: CinGuilt }

/** NPC が答える時の返事一式（聞いた人は主人公でも NPC でも） */
export function grillAnswer(s: GameState, S: CinState, asker: CharId, sight: CinSight & { rumor?: boolean }, tone: GrillTone): GrillOutcome {
  const target = sight.who;
  const guilt = cinGuilt(S, sight);
  const r = rel(s, target, asker);
  const ps = persona(target);
  const counter = hasCounter(S, asker, target);
  const seed = `${asker}>${target}:${sight.id}:${S.qi}:${S.stage}`;
  const reply = grillReply({ guilt, tone, trust: r.trust, like: r.like, ...ps, counter, rumor: !!sight.rumor, roll: roll01(`${seed}:a`), roll2: roll01(`${seed}:b`) });
  const react = grillReact(reply, guilt, rel(s, asker, target).trust, roll01(`${seed}:c`));
  return { reply, react, guilt, ...grillInfo(reply, guilt), ...(reply === 'deflect' && counter ? { info: 'counter' } : {}) };
}

/** 主人公が聞かれた時の答え（本当のこと・否定・はぐらかす）を返事一式に */
export function heroAnswer(s: GameState, S: CinState, asker: CharId, sight: CinSight, pick: 'truth' | 'deny' | 'deflect'): GrillOutcome {
  const guilt = cinGuilt(S, sight);
  const reply: GrillReply = pick === 'truth' ? (guilt.guilty ? 'admit' : 'explain') : pick;
  const react = grillReact(reply, guilt, rel(s, asker, 'hero').trust, roll01(`${asker}>hero:${sight.id}:${S.qi}:${S.stage}:c`));
  return { reply, react, guilt, ...grillInfo(reply, guilt), ...(reply === 'deflect' && hasCounter(S, asker, 'hero') ? { info: 'counter' } : {}) };
}

/**
 * 関係の動き。聞かれた人→聞いた人（気を悪くした・強く疑われた）、聞いた人→聞かれた人（疑いが残る・打ち明けてくれた）、
 * 聞いていた仲間→聞かれた人（裏で教えていた・嘘だった・はぐらかした）
 */
export function applyGrill(s: GameState, members: CharId[], asker: CharId, target: CharId, tone: GrillTone, o: GrillOutcome): void {
  const others = members.filter((m) => m !== asker && m !== target);
  const has = (id: CharId) => id === 'hero' || !!s.actors[id];
  if (!has(asker) || !has(target)) return;
  if (o.reply === 'offended') adjustRel(s, target, asker, { like: -3, trust: -2 });
  else if (tone === 'hard' && !o.guilt.guilty) adjustRel(s, target, asker, { like: -1 });
  if (o.reply === 'admit') adjustRel(s, target, asker, { trust: 1 });
  if (o.react === 'doubt') adjustRel(s, asker, target, { wary: 2 });
  if (o.react === 'thanks') adjustRel(s, asker, target, { like: 1, trust: 2 });
  for (const m of others) {
    if (!has(m)) continue;
    if (o.reply === 'admit' && (o.guilt.what === 'gave' || o.guilt.what === 'lie')) adjustRel(s, m, target, { wary: 2 });
    else if (o.reply === 'admit' && (o.guilt.what === 'tip' || o.guilt.what === 'gift' || o.guilt.what === 'xhint')) adjustRel(s, m, target, { like: 1 });
    else if (o.reply === 'deflect') adjustRel(s, m, target, { wary: 1 });
  }
}
