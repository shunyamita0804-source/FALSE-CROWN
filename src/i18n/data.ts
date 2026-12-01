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

/**
 * 競技の途中経過の文（「ラウンド 2 / 3」「休憩（次はラウンド 2）」など。昔からの競技は stage() が日本語で返す）を、
 * 日本語以外の時だけ置き換える。知らない言い回しは原文のまま。競技の画面とリビングのスクリーンの両方で使う。
 */
export function stageText(label: string): string {
  if (getLang() === 'ja') return label;
  return label
    .replace(/^(休憩|相談)（次は(.+)）$/, (_, k: string, x: string) => `${k === '相談' ? 'Talk' : 'Break'} (next: ${x.trim()})`)
    .replace(/出題セットの選択/g, 'Choosing the question set').replace(/目標の選択/g, 'Choosing the target').replace(/出題$/, 'Setting').replace(/手掛かり/g, 'Clue')
    .replace(/第 ?(\d+) ?回の答え合わせ/g, 'Round $1 reveal').replace(/第 ?(\d+) ?回/g, 'Round $1')
    .replace(/第 ?(\d+) ?巡/g, 'Turn $1')
    .replace(/(\d+) 巡目/g, 'Turn $1')
    .replace(/(\d+) 手目/g, 'Move $1')
    .replace(/(\d) 枚目をめくる/g, 'Flip card $1')
    .replace(/第 ?(\d+) ?問/g, 'Q$1')
    .replace(/推理/g, 'Guess').replace(/腕立て/g, 'Push-ups').replace(/^結果$/, 'Result')
    .replace(/ラウンド/g, 'Round').replace(/セット/g, 'Set').replace(/ステージ/g, 'Stage').replace(/ゲーム/g, 'Game')
    .replace(/記憶と回答/g, 'Memorize & answer').replace(/準備/g, 'Get ready').replace(/^終了$/, 'Finished')
    .replace(/　/g, ' · ');
}

/**
 * 昔からの競技・国旗の表のように、名前や説明を日本語のまま持っている物を、読む時に今の言語へ直す。
 * 日本語の時は元の文をそのまま返すので、競技の中身・セーブ・テストには影響しない。
 */
export function localizeProps<T extends object>(obj: T, keys: (keyof T)[]): T {
  for (const k of keys) {
    const d = Object.getOwnPropertyDescriptor(obj, k);
    if (!d || !('value' in d) || !d.configurable) continue;
    const v = d.value as unknown;
    if (typeof v === 'string') Object.defineProperty(obj, k, { get: () => lineText(v), enumerable: true, configurable: true });
    else if (Array.isArray(v) && v.every((x) => typeof x === 'string')) Object.defineProperty(obj, k, { get: () => (getLang() === 'ja' ? v : (v as string[]).map(lineText)), enumerable: true, configurable: true });
  }
  return obj;
}
