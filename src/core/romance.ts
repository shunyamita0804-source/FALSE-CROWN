/**
 * 人ごとの色恋の強さ（0〜1）。決めの元は data/arrow_night.json の styles.romance（アロー・ナイトの選び方と同じ値）。
 * 本人の決め（2026-12-02）：エミリー＝素直・純粋で色恋なし、ヘレナ＝男嫌いで色恋なし、クロエ＝異性より人として興味、ココ＝少し、ロザリー＝一番。
 * 男性（2026-12-05 本人）：リチャード＝一番強い（1.0）、ダニー＝次（0.8）、フェリックス・マイク・ヴィクター＝中くらい（0.5）、レオン・アルバート＝なし（0）。
 * 0 の人には、夜の話の色恋の一言・恋の相談などの色恋の場面を出さない（相談を受ける側・冷やかす側には出る）。
 */
import data from '../data/arrow_night.json';
import type { CharId, NpcId } from '../data/characters';
import type { GameState } from './types';

const STYLES = (data as unknown as { styles: Record<string, { romance?: number }> }).styles;

/** 色恋の強さ（定義が無い人は 0.4） */
export const romanceOf = (id: CharId | string): number => STYLES[id]?.romance ?? 0.4;

/** 自分の色恋の場面に出る人か */
export const hasRomance = (id: CharId | string): boolean => romanceOf(id) > 0;

/**
 * 色恋の向け先（2026-12-16 本人）：ランスが初回ロックでいない大会でも恋のライバルがいるように、
 * マイクはココ・ユリア・クロエ・ロザリーへ、リチャードはロザリーに加えてココ・ユリアへ寄っていく。ランスは誰にでも。
 * アレンは色恋 1・優勝が第一・友情に熱いので入れない（本人）。オタク（ココのファン）は NPC id が決まってから足す。
 * NPC どうしの初めの好意に足すだけ（主人公への補正はしない）。
 */
export const LEANS: Partial<Record<NpcId, { to: NpcId[]; like: number }>> = {
  npc_06_kiryu: { to: ['npc_03_kurose', 'npc_16_yulia', 'npc_05_shiraishi', 'npc_11_kisaragi'], like: 12 },
  npc_04_mido: { to: ['npc_11_kisaragi', 'npc_03_kurose', 'npc_16_yulia'], like: 12 },
  npc_18_lance: { to: ['npc_03_kurose', 'npc_11_kisaragi', 'npc_19_celine', 'npc_16_yulia', 'npc_05_shiraishi'], like: 8 },
};
/**
 * ユリアの裏の設定（2026-12-16 本人。台詞では直接言わない）：彼氏がいたことがない。家が荒れていて、つるんでいた仲間の男たちに
 * 体目当てで迫られることが多く、大人になってもそういう男が寄ってくる。だから寄ってくる男には初めから少し身構える。
 * 主人公に好意を持つのは「誠実に見えた」からで、数字の補正ではなく台詞と出来事で見せる（主人公補正なし）。
 */
export const GUARDED: Partial<Record<NpcId, { from: NpcId[]; like: number; wary: number }>> = {
  npc_16_yulia: { from: ['npc_06_kiryu', 'npc_04_mido', 'npc_18_lance'], like: -6, wary: 10 },
};
/** NPC と付き合わない人（ユリアは主人公にだけ。core/dating.ts の canDate） */
export const NO_NPC_DATING: ReadonlySet<string> = new Set(['npc_16_yulia']);

/** 大会の始めに、色恋の向け先と身構えを初めの関係へ足す（core/state.ts の newGame） */
export function applyLeans(s: GameState): void {
  const bump = (a: NpcId, b: NpcId, d: { like?: number; wary?: number }) => {
    const r = s.actors[a]?.rel[b];
    if (!r) return;
    if (d.like) r.like = Math.max(-100, Math.min(100, r.like + d.like));
    if (d.wary) r.wary = Math.max(0, Math.min(100, r.wary + d.wary));
  };
  for (const [a, v] of Object.entries(LEANS) as [NpcId, { to: NpcId[]; like: number }][]) for (const b of v.to) bump(a, b, { like: v.like });
  for (const [a, v] of Object.entries(GUARDED) as [NpcId, { from: NpcId[]; like: number; wary: number }][]) for (const b of v.from) bump(a, b, { like: v.like, wary: v.wary });
}
