/**
 * トラップ・ボックス：鍵が渡る時の駆け引き（2026-12-23 本人「鍵がスッと行き来している。にやっとする顔で受け取るのを見せたい」）。
 * - 受け取った顔（にやっ・ほっ・無表情・嫌そう）。どの顔も両方の陣営で出る。陣営で少しだけ出やすさが違い、人ごとの癖の方がずっと強い
 *   （顔だけで役は決まらない。ランスはいつもにやっとし、ヘレナはめったに顔に出さない）
 * - 周りの一言。言う人は自分の見込み（tbBeliefs＝公開の情報と自分の役・手札だけ）から話す
 * - 長く見せるのは、疑われている人に渡る時と終盤だけ
 * 画面にも競技の決まりにも依存しない（点・鍵・札は変えない）。
 */
import type { CharId } from '../data/characters';
import type { Rng } from '../core/rng';
import type { AiCtx } from './types';
import { TB_CONF, tbBeliefs, type TbKeyNote, type TbResult, type TbRole, type TbView } from './tb';

export type TbKeyFace = 'smirk' | 'relief' | 'blank' | 'sour';
export const TB_KEY_FACES: readonly TbKeyFace[] = ['smirk', 'relief', 'blank', 'sour'];
type Weights = Record<TbKeyFace, number>;
/** 人ごとの癖（掛け率）。無い人は 1。[にやっ, ほっ, 無表情, 嫌そう] */
const HABIT: Record<string, [number, number, number, number]> = {
  npc_02_kanzaki: [.5, .6, 2.6, .5], // ほとんど顔に出ない
  npc_03_kurose: [.5, 2, .5, 1.6], // ほっとするか、困る
  npc_04_mido: [1.2, .3, 1.8, .7],
  npc_05_shiraishi: [1.4, .7, 1.5, .4], // 観察を楽しむ
  npc_06_kiryu: [2.2, 1.2, .5, .5], // 燃える
  npc_07_tachibana: [.8, 1.1, .5, 2],
  npc_09_asahina: [.5, 2.4, .7, 1],
  npc_10_kujo: [2.4, .4, 1.3, .3],
  npc_11_kisaragi: [2.6, .1, 1, .2],
  npc_15_helena: [.12, .12, 5, .5], // めったに顔に出さない
  npc_16_yulia: [.7, .6, 2.2, .7],
  npc_17_allen: [1, 2.2, .5, .7],
  npc_18_lance: [14, .4, .2, .2], // いつもにやっとする
  npc_19_celine: [1.8, 1, .6, 1.4],
  npc_20_marlene: [.6, 1.6, 1.6, .5],
  npc_24_watt: [1, 1.8, .4, 1.6], // すぐ顔に出る
  npc_25_rex: [2, .5, .8, 1.3],
  npc_26_monica: [1.9, 1.5, .3, .9],
};
/** 受け取った顔の出やすさ */
export function tbKeyWeights(who: CharId, role: TbRole, ctx: Pick<AiCtx, 'personality' | 'stats'>, suspected: number): Weights {
  const p = ctx.personality;
  const acting = (ctx.stats.acting - 5) / 5; // −1〜1。演技がうまいほど陣営の差が消える
  const tell = Math.max(0, .22 - acting * .2);
  const sab = role === 'saboteur' ? 1 : 0;
  const w: Weights = {
    smirk: .9 * (1 + (sab ? tell : 0)) * (1 + ((p.scheming ?? 50) - 50) / 160),
    relief: 1 * (1 + (sab ? 0 : tell)) * (1 + ((p.honesty ?? 50) - 50) / 200),
    blank: 1,
    sour: (.55 + suspected * .5) * (1 - ((p.risk ?? 50) - 50) / 160),
  };
  const h = HABIT[who];
  if (h) TB_KEY_FACES.forEach((f, i) => { w[f] *= h[i]; });
  return w;
}
export function tbKeyFace(who: CharId, role: TbRole, ctx: Pick<AiCtx, 'personality' | 'stats'>, suspected: number, rng: Rng): TbKeyFace {
  // 主人公の顔は遊ぶ人の物。勝手に表情を作らない
  if (who === 'hero') return 'blank';
  const w = tbKeyWeights(who, role, ctx, suspected);
  let x = rng.next() * TB_KEY_FACES.reduce((a, f) => a + w[f], 0);
  for (const f of TB_KEY_FACES) { x -= w[f]; if (x < 0) return f; }
  return 'blank';
}
/** 顔 → 立ち絵の表情名。ココ・ダニー・モニカはふだんの絵が大きな笑顔なので、無表情は考える顔にする。ココ・ダニーの笑顔は大笑いなので、ほっとした顔はふだんの絵 */
const SMILER = new Set<string>(['npc_03_kurose', 'npc_07_tachibana', 'npc_26_monica']);
const LAUGHER = new Set<string>(['npc_03_kurose', 'npc_07_tachibana']);
export function tbKeyExpr(who: CharId, face: TbKeyFace): string {
  if (face === 'smirk') return 'smirk';
  if (face === 'sour') return 'wary';
  if (face === 'relief') return LAUGHER.has(who) ? 'normal' : 'smile';
  return SMILER.has(who) ? 'think' : 'normal';
}

/** 公開の情報だけで見て、疑われている人か（嘘がばれた・妨害者だと名乗った） */
export function tbOpenlySuspect(v: Pick<TbView, 'evidence' | 'declared' | 'game'>, who: CharId): boolean {
  return v.declared[who] === 'saboteur' || v.evidence.some((e) => e.game === v.game && e.from === who);
}
/** 長く見せるか：疑われている人に渡る時と、終盤（最後のラウンド・宝石があと1個） */
export function tbKeyLong(v: Pick<TbView, 'evidence' | 'declared' | 'game' | 'round' | 'gems' | 'players'>, to: CharId): boolean {
  return tbOpenlySuspect(v, to) || v.round === TB_CONF.approved.rounds - 1 || v.players.length - v.gems <= 1;
}

export interface TbNoteAsk { opener: CharId; to: CharId; seat: { id: CharId; view: TbView; ctx: AiCtx }[]; rng: Rng; last?: CharId }
/** 周りの一言：1人だけ。疑う人（いちばん疑っている人）→ 選ばれなかった人 → 信じて渡した人。誰も思う所が無ければ null */
export function tbKeyNote(q: TbNoteAsk): { who: CharId; note: TbKeyNote } | null {
  const { opener, to, rng } = q;
  const around = q.seat.filter((x) => x.id !== to && x.id !== 'hero' && x.id !== opener);
  const doubters: { who: CharId; note: TbKeyNote; w: number }[] = [];
  for (const x of around) {
    const b = tbBeliefs(x.view, x.ctx)[to] ?? 0;
    const named = x.view.declared[to] === 'saboteur';
    if (x.view.role === 'explorer') {
      if (named) doubters.push({ who: x.id, note: 'known', w: b + .3 });
      else if (b >= .5) doubters.push({ who: x.id, note: 'doubt', w: b });
      continue;
    }
    // 妨害者：相方らしい人に渡った時は、怪しまれないように疑ってみせる。探索者に渡った時は、たまに疑いを植える
    const act = .2 + (x.ctx.personality.scheming ?? 50) / 100 * .4;
    if (named && b >= .45) { if (rng.chance(act)) doubters.push({ who: x.id, note: 'known', w: .5 }); } else if (rng.chance(act * .35)) doubters.push({ who: x.id, note: 'doubt', w: .4 });
  }
  const pick = doubters.filter((d) => d.who !== q.last || doubters.length === 1).sort((a, b) => b.w - a.w)[0];
  if (pick && rng.chance(pick.note === 'known' ? .85 : .65)) return { who: pick.who, note: pick.note };
  // 自分の箱を勧めたのに、選ばれなかった
  const missed = around.filter((x) => x.id !== q.last && x.view.lines.some((l) => l.game === x.view.game && l.round === x.view.round && l.who === x.id && l.type === 'call' && l.call === 'openMe') && !x.view.openings.some((o) => o.game === x.view.game && o.round === x.view.round && o.owner === x.id));
  if (missed.length && rng.chance(.3)) return { who: rng.pick(missed).id, note: 'missed' };
  const from = q.seat.find((x) => x.id === opener);
  if (from && opener !== 'hero' && opener !== q.last && from.view.role === 'explorer' && (tbBeliefs(from.view, from.ctx)[to] ?? 1) <= .2 && rng.chance(.22)) return { who: opener, note: 'trust' };
  return null;
}
/** 一言の相手。「自分の箱は開けないのか」は、鍵が渡った人ではなく、箱を選んだ（鍵を使った）人へ言う */
export const tbNoteTo = (note: TbKeyNote, opener: CharId, to: CharId): CharId => (note === 'missed' ? opener : to);
type TbLine = TbView['lines'][number];
/** 名乗りの文を作る時の形。「探索者だ」への返事で妨害者だと名乗った人は、「私も」ではなく「私は」 */
export function tbReactLine(l: TbLine, lines: TbLine[]): TbLine {
  if (l.type !== 'declare' || l.side !== 'saboteur' || l.react === undefined) return l;
  return lines.find((x) => x.id === l.react)?.side === 'explorer' ? { ...l, react: undefined } : l;
}
/** 試合の後の一言：妨害者だと分かった人へ。いちばん信じていた探索者（騙された）か、いちばん疑っていた探索者（やっぱり） */
export function tbAfterNote(seat: { id: CharId; suspicion: Partial<Record<CharId, number>> }[], saboteurs: CharId[]): { who: CharId; to: CharId; kind: 'fooled' | 'knew' } | null {
  let best: { who: CharId; to: CharId; kind: 'fooled' | 'knew'; w: number } | null = null;
  for (const x of seat) {
    if (x.id === 'hero' || saboteurs.includes(x.id)) continue;
    for (const s of saboteurs) {
      const b = x.suspicion[s];
      // どちらとも思っていなかった人は「信じていた」「やっぱり」と言わない
      if (b === undefined || (b > .3 && b < .5)) continue;
      const w = Math.abs(b - .4);
      if (!best || w > best.w) best = { who: x.id, to: s, kind: b >= .5 ? 'knew' : 'fooled', w };
    }
  }
  return best && { who: best.who, to: best.to, kind: best.kind };
}
/** 試合の後の種明かし：探索者が偽って名乗った試合で、最後まで名乗らなかった妨害者（NPC）が、黙っていた理由を言う。{to} は偽って名乗った探索者 */
export function tbHeldNote(s: Pick<TbView, 'lines'>, r: Pick<TbResult, 'game' | 'roles'>): { who: CharId; to: CharId; kind: 'held' } | null {
  const named = s.lines.filter((l) => l.game === r.game && l.type === 'declare' && l.side === 'saboteur');
  const fake = named.find((l) => r.roles[l.who] === 'explorer');
  const who = (Object.keys(r.roles) as CharId[]).find((p) => p !== 'hero' && r.roles[p] === 'saboteur' && !named.some((l) => l.who === p));
  return fake && who ? { who, to: fake.who, kind: 'held' } : null;
}
