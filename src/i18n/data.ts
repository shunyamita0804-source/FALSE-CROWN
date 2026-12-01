/**
 * データ（src/data/*.json）に書かれた文章の翻訳。日本語の原文はデータ側に置いたまま、
 * 各言語の訳を src/locales/<言語>/data/<表>.json の lines に「キー → 文」で置く。
 * 訳の無いキーは日本語の原文をそのまま返す（日本語版を先に完成させ、英語は順に足していく）。
 * 表を足す時は TABLES に登録し、呼ぶ所で dataText('表', キー, 原文) とする。
 */
import { getLang, type Lang } from './i18n';
import enStory from '../locales/en/data/story.json';
import enIntro from '../locales/en/data/intro.json';
import enAnnouncer from '../locales/en/data/announcer.json';
import enTutorial from '../locales/en/data/tutorial.json';
import enRooms from '../locales/en/data/rooms.json';
import enDialogue from '../locales/en/data/dialogue.json';
import enFame from '../locales/en/data/fame.json';
import enLines from '../locales/en/data/lines.json';

type Table = { lines: Record<string, string> };
const TABLES: Partial<Record<Lang, Record<string, Table>>> = {
  en: { story: enStory as Table, intro: enIntro as Table, announcer: enAnnouncer as Table, tutorial: enTutorial as Table, rooms: enRooms as Table, dialogue: enDialogue as Table, fame: enFame as Table },
};

const JP = /[\u3040-\u30ff\u4e00-\u9fff]/;
const noteMiss = (kind: string, key: string, hit: boolean): void => {
  const miss = (globalThis as { __fcMiss?: Set<string> }).__fcMiss;
  if (miss && !hit) miss.add(`${kind}:${key}`);
};
export function dataText(table: string, key: string, ja: string): string {
  const lang = getLang();
  noteMiss(`data.${table}`, `${key}\t${ja}`, !JP.test(ja) || !!TABLES.en?.[table]?.lines[key]);
  if (lang === 'ja') return ja;
  return TABLES[lang]?.[table]?.lines[key] ?? ja;
}

/**
 * 原文そのものを鍵にした訳（生活の台詞など、置き場所がばらばらの文）。{player} や {short:…} を埋める前の文で引く。
 * 訳が無ければ原文を返す。日本語の時は何もしない。
 */
const LINES: Partial<Record<Lang, Record<string, string>>> = { en: (enLines as Table).lines };
export function lineText(ja: string): string {
  const lang = getLang();
  noteMiss('line', ja, !JP.test(ja) || ja in (LINES.en ?? {}));
  if (lang === 'ja') return ja;
  return LINES[lang]?.[ja] ?? ja;
}

/** ストーリーの 1 行（出来事の id と行の番号で引く） */
export const storyText = (eventId: string, i: number, ja: string): string => dataText('story', `${eventId}.${i}`, ja);

/** 人物の職業（自己紹介・会話の名札・人物メモ） */
export const jobText = (id: string, ja: string): string => dataText('intro', `job.${id}`, ja);
