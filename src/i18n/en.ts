/**
 * 英語の文章をまとめて持つ所。大きい（数 MB）ので、英語にした時だけ i18n.ts の loadLang が読み込む（日本語で遊ぶ人には読ませない）。
 * - DICT：画面の文言（locales/en/*.json）。鍵は日本語の locales/ja/*.json と同じ
 * - LINES：台詞・物語・データの文（locales/en/lines/*.json）。鍵は日本語の原文そのもの。原文を直すと鍵が合わなくなり、
 *   訳し直しが要る文として scripts/locale/en.mjs の数に出る
 */
import CIN_EN from '../data/cin_questions_en.json';

const merge = (files: Record<string, Record<string, string>>): Record<string, string> => Object.assign({}, ...Object.values(files)) as Record<string, string>;

export const DICT = merge(import.meta.glob<Record<string, string>>('../locales/en/*.json', { eager: true, import: 'default' }));
export const LINES = merge(import.meta.glob<Record<string, string>>('../locales/en/lines/*.json', { eager: true, import: 'default' }));
/** クラウン・インサイトの英語の問題（matches/cin.ts が dataOf で引く） */
export const DATA: Record<string, unknown> = { cin: CIN_EN };
