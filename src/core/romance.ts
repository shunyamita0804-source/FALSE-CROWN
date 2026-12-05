/**
 * 人ごとの色恋の強さ（0〜1）。決めの元は data/arrow_night.json の styles.romance（アロー・ナイトの選び方と同じ値）。
 * 本人の決め（2026-12-02）：エミリー＝素直・純粋で色恋なし、ヘレナ＝男嫌いで色恋なし、クロエ＝異性より人として興味、ココ＝少し、ロザリー＝一番。
 * 男性（2026-12-05 本人）：リチャード＝一番強い（1.0）、ダニー＝次（0.8）、フェリックス・マイク・ヴィクター＝中くらい（0.5）、レオン・アルバート＝なし（0）。
 * 0 の人には、夜の話の色恋の一言・恋の相談などの色恋の場面を出さない（相談を受ける側・冷やかす側には出る）。
 */
import data from '../data/arrow_night.json';
import type { CharId } from '../data/characters';

const STYLES = (data as unknown as { styles: Record<string, { romance?: number }> }).styles;

/** 色恋の強さ（定義が無い人は 0.4） */
export const romanceOf = (id: CharId | string): number => STYLES[id]?.romance ?? 0.4;

/** 自分の色恋の場面に出る人か */
export const hasRomance = (id: CharId | string): boolean => romanceOf(id) > 0;
