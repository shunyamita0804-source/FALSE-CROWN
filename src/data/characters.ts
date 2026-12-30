/**
 * 参加者の定義（仕様書 01_GAME_CORE.md「NPC一覧」）。
 * 能力値は仕様の確定値、人格値（0〜100）と配色は暫定（docs/decisions.md）。
 * 表示名（姓名・呼び名・読み）は npc_names.json に分けてある。内部ID は名前を変えても変えない（docs/npc_rename.md）。
 */
import profilesJson from './npc_profiles.json';
import hiddenJson from './npc_hidden.json';
import namesJson from './npc_names.json';
import { getLang } from '../i18n/i18n';
import { lineText } from '../i18n/data';

export type HeroId = 'hero';
export type NpcId =
  | 'npc_02_kanzaki'
  | 'npc_03_kurose'
  | 'npc_04_mido'
  | 'npc_05_shiraishi'
  | 'npc_06_kiryu'
  | 'npc_07_tachibana'
  | 'npc_08_dojima'
  | 'npc_09_asahina'
  | 'npc_10_kujo'
  | 'npc_11_kisaragi'
  | 'npc_12_kuze'
  | 'npc_15_helena'
  | 'npc_16_yulia'
  | 'npc_17_allen'
  | 'npc_18_lance'
  | 'npc_19_celine'
  | 'npc_20_marlene'
  | 'npc_02_julius'
  | 'npc_21_noir'
  | 'npc_22_niveal'
  | 'npc_23_sebastian'
  | 'npc_24_watt'
  | 'npc_25_rex'
  | 'npc_26_monica';
export type CharId = HeroId | NpcId;

/**
 * 能力（1〜10）。npc_profiles.json の ability が唯一の出所。
 * 手帳に出すのは論理・記憶・観察・戦略・交渉・運の 6 つ（段階表示）。acting（本心を隠す力）は表示しない内部の値。
 * 通常の NPC は 5 能力（論理・記憶・観察・戦略・交渉）の合計 35・運 5。強者（tier: strong）はこれを超えてよい。
 */
export interface Stats {
  logic: number;
  strategy: number;
  memory: number;
  negotiation: number;
  acting: number;
  observation: number;
  luck: number;
}

export interface Personality {
  greed: number;
  loyalty: number;
  ambition: number;
  morality: number;
  risk: number;
  explore: number;
  /** 支配欲：自分を中心とした集団を作りたがる */
  dominance: number;
  /** 自立志向：集団に依存せず、必要な協力だけ選ぶ */
  independence: number;
  /** 主導性：自分から勧誘、提案、役割分担を行う */
  initiative: number;
  /** 追従性：信頼や実績のある相手の提案に乗りやすい */
  followership: number;
  // ---- 裏の性格（2026-11-30、npc_hidden.json の 1〜10 を 0〜100 にしたもの。プレイヤーには見せない）----
  /** 素直さ：聞かれたら本心を言い、言った通りに動く */
  honesty: number;
  /** 腹黒さ：嘘・誘導・偽の噂・裏切りを計算に入れる */
  scheming: number;
  /** 合理性：損得で決める（情・仲より得点。迷いの揺れも小さい） */
  rational: number;
  /** 情の深さ：友好度に流される度合い */
  warmth: number;
  /** 尊敬されたい：強い動きで一目置かれたい */
  pride: number;
  /** 疑い深さ：人の話をうのみにしない。仲は行動で深まる */
  suspicion: number;
}

export interface Palette {
  hair: string;
  skin: string;
  coat: string;
  accent: string;
  pants: string;
}

export interface CharacterDef {
  id: NpcId;
  /** 表示用の姓名（npc_names.json から、言語ごと） */
  readonly name: string;
  /** 呼び名（会話・ログ・部屋の札・名簿） */
  readonly short: string;
  /** 読み（自己紹介の字幕） */
  readonly kana: string;
  gender: 'm' | 'f';
  age: number;
  /** 通常の参加者か、将来追加する強者か（調整基準が違う） */
  tier: 'normal' | 'strong';
  job: string;
  stats: Stats;
  personality: Personality;
  /** 図鑑・手帳に出す紹介文。職業と一言くらいの短さで、人によって長さに差をつけない（2026-12-06 本人：ロザリー・ココが長すぎた） */
  profile: string;
  /** 物語上の秘密（ストーリー用、NPC の推論には使わない） */
  secret: string;
  palette: Palette;
  /** 好む場所（自律行動の重み） */
  favoriteRooms: string[];
  /** 交渉の固有ルール */
  rules: { refuseBetrayFriends?: boolean; requireRational?: boolean; profitFirst?: boolean; keepsContracts?: boolean };
}


type CharacterBase = Omit<CharacterDef, 'name' | 'short' | 'kana' | 'stats' | 'personality' | 'tier'>;

const BASE: CharacterBase[] = [
  {
    id: 'npc_02_kanzaki', gender: 'm', age: 28, job: '数学者',
    profile: '眼鏡をかけた若き数学者。合理性を重んじ、パズルや数字に強い。',
    secret: '大会の採点に使う数理モデルを組んだ一人だった。',
    palette: { hair: '#b9a07a', skin: '#f0d3bc', coat: '#1f2740', accent: '#b8c6e0', pants: '#3a3836' },
    favoriteRooms: ['study', 'game_room'],
    rules: { requireRational: true },
  },
  {
    id: 'npc_03_kurose', gender: 'f', age: 21, job: 'インフルエンサー',
    profile: 'SNS と配信で人気のインフルエンサー。見た目より根性がある。',
    secret: '大会の主催者が出資する会社の広告モデルをしていた。',
    palette: { hair: '#e8c4b4', skin: '#f8e2d6', coat: '#f2a6bc', accent: '#ffffff', pants: '#f6c6d4' },
    favoriteRooms: ['dining', 'main_arena'],
    rules: { refuseBetrayFriends: true },
  },
  {
    id: 'npc_04_mido', gender: 'm', age: 45, job: '経営者',
    profile: '強欲な経営者。派閥を作り、高額の取引で人を動かす。',
    secret: 'CROWN計画の研究に出資していた。',
    palette: { hair: '#3a2c22', skin: '#e8c6a8', coat: '#5a1f24', accent: '#d8b25a', pants: '#2a1a1a' },
    favoriteRooms: ['dining', 'main_arena'],
    rules: { profitFirst: true },
  },
  {
    id: 'npc_05_shiraishi', gender: 'f', age: 24, job: '心理学研究者',
    profile: '誰にでも親しげに話しかける心理学研究者。人の心理を見抜く力に長けている。',
    secret: '「裏切り」の研究をしている。',
    palette: { hair: '#e6e2dc', skin: '#f6e0d2', coat: '#dfe6ee', accent: '#7aa0c8', pants: '#8c96a8' },
    favoriteRooms: ['dining'],
    rules: {},
  },
  {
    id: 'npc_06_kiryu', gender: 'm', age: 21, job: 'プロゲーマー',
    profile: '負けず嫌いのプロゲーマー。一度仲間と認めた相手には忠実。',
    secret: '過去の大会のゲーム資料を持っている。',
    palette: { hair: '#2b2b33', skin: '#f0d0b8', coat: '#202a24', accent: '#4fd08a', pants: '#1a1f1c' },
    favoriteRooms: ['game_room', 'main_arena', 'dining'],
    rules: {},
  },
  {
    id: 'npc_07_tachibana', gender: 'm', age: 34, job: '芸人',
    profile: '売れないピン芸人。場を和ませて話をまとめる。人を信じやすく、騙されることも多々ある。',
    secret: '昔の相方が過去の大会に出たまま戻らず、その行方を探している。',
    palette: { hair: '#1a1614', skin: '#efd0b4', coat: '#c9a227', accent: '#c4262e', pants: '#b8941f' },
    favoriteRooms: ['dining', 'study', 'main_arena'],
    rules: { keepsContracts: true },
  },
  {
    id: 'npc_08_dojima', gender: 'm', age: 52, job: '元刑事',
    profile: '慎重で観察眼の鋭い元刑事。施設のあちこちを調べて回る。',
    secret: '過去の失踪事件を追っている。',
    palette: { hair: '#6a6660', skin: '#deb898', coat: '#4a4038', accent: '#a89878', pants: '#2e2a26' },
    favoriteRooms: ['main_arena', 'dining'],
    rules: {},
  },
  {
    id: 'npc_09_asahina', gender: 'f', age: 19, job: '大学生',
    profile: '人懐っこい大学生。一度聞いた話は決して忘れない。',
    secret: '兄が過去の大会に参加していた。',
    palette: { hair: '#b8743a', skin: '#f8e0cc', coat: '#e8b8b0', accent: '#f0e0a0', pants: '#5a4a6a' },
    favoriteRooms: ['dining'],
    rules: {},
  },
  {
    id: 'npc_10_kujo', gender: 'm', age: 35, job: 'ギャンブラー',
    profile: 'ブラフを好むギャンブラー。元はプロ雀士。危険な賭けほど楽しむ。',
    secret: '過去の大会の参加者だった。',
    palette: { hair: '#101014', skin: '#e8ccb4', coat: '#2a2440', accent: '#9a6ad0', pants: '#18161e' },
    favoriteRooms: ['game_room', 'dining', 'talk_room'],
    rules: {},
  },
  {
    id: 'npc_11_kisaragi', gender: 'f', age: 29, job: '女優・モデル',
    profile: '女優・モデルで、参加者で一番の有名人。いつも余裕があり、華麗に振る舞う。',
    secret: '主催者から秘密の依頼を受けている。',
    palette: { hair: '#d8b46a', skin: '#f8dccc', coat: '#6a1a38', accent: '#e8c0d0', pants: '#2a1020' },
    favoriteRooms: ['dining'],
    rules: { profitFirst: true },
  },
  {
    id: 'npc_12_kuze', gender: 'm', age: 62, job: '元大学教授',
    profile: '大学を退職した博識な元教授。古い書物や建物の構造に強い興味を示す。',
    secret: 'CROWN計画の創設者の一人。',
    palette: { hair: '#d8d4cc', skin: '#e8ccb0', coat: '#3a3a30', accent: '#b8a878', pants: '#2a2a24' },
    favoriteRooms: ['study', 'main_arena'],
    rules: {},
  },
  {
    id: 'npc_15_helena', gender: 'f', age: 32, job: '理科の教師',
    profile: '理科の教師。理屈と数字で物事を見て、感情論を嫌う。',
    secret: 'かつては研究者だったが、男性の上司に研究の成果を奪われ、研究の道を離れた。',
    palette: { hair: '#141418', skin: '#f4dccb', coat: '#4a5878', accent: '#c8283a', pants: '#3a4560' },
    favoriteRooms: ['study', 'talk_room'],
    rules: {},
  },
  {
    id: 'npc_16_yulia', gender: 'f', age: 22, job: 'フリーター',
    profile: '勘の鋭いフリーター。口数は少ないが、言うことは核心を突く。',
    secret: '家の事情で、高校に十分通えなかった。',
    palette: { hair: '#a8492e', skin: '#f6dccb', coat: '#2a2a2e', accent: '#c0c0c8', pants: '#1c1c22' },
    favoriteRooms: ['talk_room', 'study'],
    rules: {},
  },
  {
    id: 'npc_17_allen', gender: 'm', age: 23, job: 'フリーター',
    profile: 'この手の番組が大好きなフリーター。熱くて、まっすぐ。',
    secret: '局に何十回も電話して、招待状を手に入れた。',
    palette: { hair: '#9a4f2c', skin: '#f2d6c0', coat: '#8e3a32', accent: '#e8e2da', pants: '#3a3a3e' },
    favoriteRooms: ['game_room', 'dining'],
    rules: {},
  },
  {
    id: 'npc_18_lance', gender: 'm', age: 21, job: '美容師',
    profile: '女の子に目がない美容師。軽く見えて、本音は見せない。',
    secret: '本当は自分の店を持ちたい。',
    palette: { hair: '#a09488', skin: '#f2d8c4', coat: '#2a1e22', accent: '#c86a80', pants: '#1e1a1c' },
    favoriteRooms: ['dining', 'main_arena'],
    rules: {},
  },
  {
    id: 'npc_19_celine', gender: 'f', age: 20, job: '大学生・キャバ嬢',
    profile: '大学生でキャバ嬢。男を転がすのが得意な小悪魔。',
    secret: '本当は、誰かにちゃんと選ばれたいと思っている。',
    palette: { hair: '#ecc878', skin: '#fae2d4', coat: '#f0e8e0', accent: '#2e6a48', pants: '#4a6a9a' },
    favoriteRooms: ['dining'],
    rules: {},
  },
  {
    id: 'npc_20_marlene', gender: 'f', age: 44, job: '主婦',
    profile: '世話焼きの主婦。のんびり見えて、票を読むのは誰より冷静。',
    secret: '夫の会社が倒産し、家族のために参加した。',
    palette: { hair: '#7a5236', skin: '#f2d4bc', coat: '#5e6048', accent: '#e8dcc8', pants: '#4a3a2e' },
    favoriteRooms: ['dining'],
    rules: { keepsContracts: true },
  },
  {
    id: 'npc_24_watt', gender: 'm', age: 26, job: 'フィギュアの原型師',
    profile: 'ココの古参ファン。フィギュアの原型師。男には腰が低く、女性が絡むと止まらない。',
    secret: 'いじめられていた学生時代、ココの配信だけが居場所だった。',
    palette: { hair: '#4a3426', skin: '#f2d4bc', coat: '#5a86b4', accent: '#f2a6bc', pants: '#3e5a86' },
    favoriteRooms: ['game_room', 'study'],
    rules: {},
  },
  // 2026-12-17 本人：レックス（女性に強引に迫る悪役に徹する）とモニカ（表は愛嬌・裏は激怒、自分から男に行き言いふらす）。資料 new_cast_1217/
  {
    id: 'npc_25_rex', gender: 'm', age: 27, job: '解体工',
    profile: '何でも力ずくで物事を解決しようとする。短気で、怒ると手がつけられない。',
    secret: '元カノを「捨てた」と言い張るが、本当は彼女の方が地元を出て逃げた。',
    palette: { hair: '#e6c45a', skin: '#b5835c', coat: '#1c1c20', accent: '#d8b25a', pants: '#7a7250' },
    favoriteRooms: ['dining', 'game_room'],
    rules: {},
  },
  {
    id: 'npc_26_monica', gender: 'f', age: 21, job: '地下アイドル',
    profile: '愛嬌たっぷりの地下アイドル。周りに話を盛って伝えることが多々ある。',
    secret: 'センターになれず、内緒の恋を言いふらしてグループを解散させた。',
    palette: { hair: '#a8d4b8', skin: '#fae4d8', coat: '#f4f2ee', accent: '#1a1a1e', pants: '#24242a' },
    favoriteRooms: ['dining', 'talk_room'],
    rules: {},
  },
  // 2 周目から参加する 4 人（2026-12-23 組み込み。難易度ごとの優勝で解放＝core/castUnlock.ts SECOND_CAST）。
  // 人物の決まりと出来事は docs/second_cast.md。並びは最後（個室と名簿の並びが、前からいる人でずれないように）
  {
    id: 'npc_21_noir', gender: 'f', age: 22, job: 'チェスプレイヤー',
    profile: 'チェス世界1位の双子の姉。無駄を嫌い、必要なことしか口にしない。',
    secret: '世界一を決めた妹との一局で、本当に勝ったのか今も疑っている。',
    palette: { hair: '#17161c', skin: '#f6e2d8', coat: '#1c1a22', accent: '#a9c8e0', pants: '#141218' },
    favoriteRooms: ['game_room', 'study'],
    rules: {},
  },
  {
    id: 'npc_22_niveal', gender: 'f', age: 22, job: 'チェスプレイヤー',
    profile: 'チェス世界2位の双子の妹。笑顔で挑発し、相手の動揺を楽しむ。',
    secret: '世界一を決めた一局で、姉にわざと負けた。',
    palette: { hair: '#e6e6ec', skin: '#f8e6de', coat: '#f0eef2', accent: '#a9c8e0', pants: '#e8e6ec' },
    favoriteRooms: ['talk_room', 'game_room'],
    rules: {},
  },
  {
    id: 'npc_02_julius', gender: 'm', age: 27, job: '元・国家機関の暗号解読官',
    profile: '元・国家機関の暗号解読官。表情は薄く、根拠のない話には決して乗らない。',
    secret: '友人の手紙の暗号を解いて、その友人を失った。',
    palette: { hair: '#b9bcc4', skin: '#f0d8c8', coat: '#18181e', accent: '#e8e8ee', pants: '#141418' },
    favoriteRooms: ['study', 'talk_room'],
    rules: { requireRational: true },
  },
  {
    id: 'npc_23_sebastian', gender: 'm', age: 38, job: 'クイズ王',
    profile: 'あらゆるクイズ番組で優勝してきた頭脳番組の王。余裕の笑みで場を支配する。',
    secret: '生まれつきの天才ではない。毎晩、寝る時間を削って勉強している。',
    palette: { hair: '#d8b46a', skin: '#f0d0b4', coat: '#22304e', accent: '#b8323a', pants: '#1c2434' },
    favoriteRooms: ['dining', 'study'],
    rules: {},
  },
];

// ---- 表示名（内部ID → 名前）。改名は npc_names.json だけで行う ----
export interface DisplayName { name: string; short: string; kana: string }
type NameEntry = { status?: string; [lang: string]: Partial<DisplayName> | string | undefined };
interface NamesJson { hero: Record<string, Partial<Record<'m' | 'f', string>>>; characters: Record<string, NameEntry> }
const NAMES = namesJson as unknown as NamesJson;

/** その言語での表示名。未設定の項目は日本語の表示名を使う */
export function displayName(id: string, lang: string = getLang()): DisplayName {
  const e = NAMES.characters[id];
  const ja = (e?.ja ?? {}) as Partial<DisplayName>;
  const lo = (e?.[lang] ?? {}) as Partial<DisplayName>;
  const name = lo.name || ja.name || id;
  return { name, short: lo.short || ja.short || name, kana: lo.kana ?? (lang === 'ja' ? ja.kana ?? '' : '') };
}

/** 改名の状態（original＝旧名のまま、renamed＝差し替え済み） */
export function nameStatus(id: string): string {
  return NAMES.characters[id]?.status ?? 'original';
}

export const NAMED_IDS = Object.keys(NAMES.characters);

/**
 * 文中の名前の差し込み。{name:npc_02_kanzaki}（姓名）、{short:…}（呼び名）、{kana:…}（読み）を、いまの表示名に置き換える。
 * 名前を文に直接書くと改名の時に漏れるので、データの文章ではこの書き方を使う。
 * 日本語の文中の {name:…} は空白を詰める（画面の名札など .name は空白入りのまま）。
 */
let heroGenderOf: () => 'm' | 'f' | undefined = () => undefined;
/** 主人公の性別の出どころ（{chan} の置き換えに使う。app から一度だけ登録） */
export function setHeroGenderSource(fn: () => 'm' | 'f' | undefined): void { heroGenderOf = fn; }
/** いまの主人公の性別（分からない間は undefined）。台詞の出し分け（npc/heroAlt.ts）に使う */
export const heroGenderNow = (): 'm' | 'f' | undefined => heroGenderOf();
let heroNamesOf: () => string[] = () => [];
/** 主人公の名前（フルネームと呼び名）の出どころ。呼び方（さん・ちゃん・くん）をそろえるのに使う。app から一度だけ登録 */
export function setHeroNameSource(fn: () => string[]): void { heroNamesOf = fn; }
export const heroNamesNow = (): string[] => heroNamesOf();

/** {player}・{you} を主人公の名前にする。話し手ごとの「あなた・お前」は、ここへ来る前に各場面が埋めている */
export const heroMarks = (text: string, hero: string): string => text.replace(/\{(?:player|you)\}/g, () => hero);

export function fillNames(text: string, lang: string = getLang()): string {
  // 日本語以外：名前を差し込む前の文を訳にする（もう訳した文はそのまま）
  if (lang !== 'ja' && lang === getLang()) text = lineText(text);
  // {chan}：主人公を「〇〇ちゃん／〇〇くん」と呼ぶ人（ランス）の敬称。英語では付けない
  if (text.includes('{chan}')) text = text.replace(/\{chan\}/g, lang === 'ja' ? (heroGenderOf() === 'f' ? 'ちゃん' : 'くん') : '');
  return text.replace(/\{(name|short|kana):([a-z0-9_]+)\}/g, (all, k: keyof DisplayName, id: string) => {
    if (!(id in NAMES.characters)) return all;
    const v = displayName(id, lang)[k];
    // 日本語の文中では姓と名の間の空白を詰める（「神崎 怜」→「神崎怜」）。カタカナの名前は表に「・」で書く
    return k === 'name' && lang === 'ja' ? v.replace(/[\s\u3000]+/g, '') : v;
  });
}

/** 音声で名乗っている名前が、いまの表示名（日本語、空白を詰めた姓名）と同じか。違えば録り直し前の古い音声 */
export function saysCurrentName(id: string, spokenName: string): boolean {
  if (!(id in NAMES.characters)) return true;
  const strip = (x: string) => x.replace(/[\s\u3000・]+/g, '');
  return strip(displayName(id, 'ja').name) === strip(spokenName);
}

// 仕様 v03 の 02_NPC_PROFILES.json を正とし、能力・人格値・基準価格・秘密の解放条件はここから読む（能力と性格の出所は 1 か所）
interface ProfileJson {
  id: string;
  tier?: 'normal' | 'strong';
  ability: Stats;
  /** 読み込み時に npc_hidden.json から作る（JSON には書かない） */
  personality: { greed: number; loyalty: number; ambition: number; morality: number; risk: number; exploration: number; dominance: number; independence: number; initiative: number; followership: number };
  basePrices: { ALLIANCE: number; SELL_INFO: number; RECRUIT: number; PLAN: number };
  secretDay: number;
  secretTrust: number;
  secretEvidenceKey: string;
  goal: string;
  utilityWeights: Record<'survival' | 'futureAdvantage' | 'pieceValue' | 'relationship' | 'personalGoal' | 'exploration' | 'risk' | 'time', number>;
  reputationWeight: number;
}
export const PROFILE_VERSION = (profilesJson as { version: number }).version;
export const PROFILES: Record<string, ProfileJson> = Object.fromEntries((profilesJson as unknown as { profiles: ProfileJson[] }).profiles.map((p) => [p.id, p]));

// ---------------- 裏の性格（1〜10、本人が編集する表） ----------------

export const HIDDEN_KEYS = ['honesty', 'promise', 'scheming', 'rational', 'ambition', 'risk', 'greed', 'suspicion', 'warmth', 'pride', 'initiative', 'dominance', 'independence', 'followership', 'explore'] as const;
export type HiddenKey = (typeof HIDDEN_KEYS)[number];
export type Hidden = Record<HiddenKey, number>;
export const HIDDEN_TRAITS = (hiddenJson as unknown as { traits: { key: HiddenKey; label: string; help: string; group: string }[] }).traits;
export const HIDDEN: Record<string, Hidden> = (hiddenJson as unknown as { characters: Record<string, Hidden> }).characters;

/** 1〜10 の裏の性格から、判断に使う 0〜100 の人格値を作る。道徳は「素直さ」と「腹黒さの逆」の平均、忠誠は「約束を守る」 */
export function hiddenToPersonality(h: Hidden): Personality {
  const c = (v: number) => Math.max(1, Math.min(10, Math.round(v))) * 10;
  return {
    greed: c(h.greed), loyalty: c(h.promise), ambition: c(h.ambition), morality: Math.round((c(h.honesty) + (110 - c(h.scheming))) / 2),
    risk: c(h.risk), explore: c(h.explore), dominance: c(h.dominance), independence: c(h.independence), initiative: c(h.initiative), followership: c(h.followership),
    honesty: c(h.honesty), scheming: c(h.scheming), rational: c(h.rational), warmth: c(h.warmth), pride: c(h.pride), suspicion: c(h.suspicion),
  };
}

/** 主人公の代わりに CPU が動く時・知らない相手の人格（全部まんなか） */
export const NEUTRAL_PERSONALITY: Personality = hiddenToPersonality(Object.fromEntries(HIDDEN_KEYS.map((k) => [k, 5])) as Hidden);

/**
 * 参加者の候補（2026-12-02 にマルタとアナウンサーのノーラを候補から外し、2026-12-06 本人の指示で 2 人をゲームから削除した）。
 * 2 人の台詞・数値・絵・声は resources/held_cast/ に退避してある（戻し方は同じ場所の README）。
 * 新しいヘレナ（npc_15_helena）は 2026-12-02 に絵が届いて候補に入った（候補 12 人から 11 人を抽選）。
 */

/** 定義のある全員（古いセーブの顔ぶれを読む時にも使う） */
const ALL_DEFS: CharacterDef[] = BASE.map((b) => {
  const p = PROFILES[b.id];
  if (!p) throw new Error(`npc_profiles.json に ${b.id} がない`);
  const h = HIDDEN[b.id];
  if (!h) throw new Error(`npc_hidden.json に ${b.id} がない`);
  const personality = hiddenToPersonality(h);
  const { explore, greed, loyalty, ambition, morality, risk, dominance, independence, initiative, followership } = personality;
  p.personality = { greed, loyalty, ambition, morality, risk, exploration: explore, dominance, independence, initiative, followership };
  const def = { ...b, tier: p.tier ?? 'normal', stats: { ...p.ability }, personality } as CharacterDef;
  for (const k of ['name', 'short', 'kana'] as const) {
    Object.defineProperty(def, k, { get: () => displayName(b.id)[k], enumerable: true });
  }
  return def;
});
/**
 * 本編から外した人（2026-12-09 本人：ヴィクターとアルバートを外し、追加の 5 人を入れる）。定義と台詞は古いセーブのために残すが、
 * 抽選・図鑑には出さない
 */
export const RETIRED_IDS: readonly NpcId[] = ['npc_08_dojima', 'npc_12_kuze'];
/** 候補の全員（参加者の抽選の元）。2026-12-09 から 15 人、12-17 にワット・レックス・モニカで 18 人、12-23 に 2 周目の 4 人で 22 人（解放するまでは抽選に入らない） */
export const POOL_NPCS: CharacterDef[] = ALL_DEFS.filter((n) => !RETIRED_IDS.includes(n.id));
export const POOL_IDS: NpcId[] = POOL_NPCS.map((n) => n.id);

/** 2 周目から参加する人（難易度ごとの優勝で解放） */
export const SECOND_IDS: readonly NpcId[] = ['npc_21_noir', 'npc_22_niveal', 'npc_02_julius', 'npc_23_sebastian'];
export const isSecondCast = (id: string): boolean => (SECOND_IDS as readonly string[]).includes(id);
/** 双子。必ず 2 人そろって出る（片方だけの大会は作らない） */
export const TWINS: readonly [NpcId, NpcId] = ['npc_21_noir', 'npc_22_niveal'];
export const twinOf = (id: string): NpcId | null => (id === TWINS[0] ? TWINS[1] : id === TWINS[1] ? TWINS[0] : null);

/** 定義のある全員（今回の参加者でない人も引ける） */
export const NPC_BY_ID: Record<NpcId, CharacterDef> = Object.fromEntries(ALL_DEFS.map((n) => [n.id, n])) as Record<NpcId, CharacterDef>;

/** 1 回のゲームに出る NPC の人数（主人公を入れて 12 人） */
export const CAST_SIZE = 11;
/**
 * 抽選しない時の顔ぶれ（テスト・開発者メニュー・古いセーブ）。2026-12-09 の入れ替え前の先頭 11 人（レオン〜アルバート）のまま。
 * 個室の ID（ROOM_SLOTS）と並びが合い、古いセーブも同じ顔ぶれで続けられる。新しい大会の顔ぶれは drawCast（POOL_IDS から抽選）
 */
export const DEFAULT_CAST: NpcId[] = ['npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido', 'npc_05_shiraishi', 'npc_06_kiryu', 'npc_07_tachibana', 'npc_08_dojima', 'npc_09_asahina', 'npc_10_kujo', 'npc_11_kisaragi', 'npc_12_kuze'];

/**
 * 今回のゲームの参加者（2026-12-01 本人：ゲームを始めるたびに候補から 12 人が決まる）。
 * NPCS・NPC_IDS・ALL_IDS は「今回の顔ぶれ」で、setCast で中身を入れ替える（同じ配列のまま中身だけ変えるので、読み込んだ側はそのまま使える）。
 * 並びは候補の表の順（部屋の割り当て・名簿の順に使う）。
 */
export const NPCS: CharacterDef[] = [];
export const NPC_IDS: NpcId[] = [];
export const ALL_IDS: CharId[] = [];

/** 今回の顔ぶれを決める。定義にない ID は捨て、表の順に並べる（削除した人がいる古いセーブは、その人を除いて続ける） */
export function setCast(ids: readonly string[]): NpcId[] {
  const want = new Set(ids);
  const cast = ALL_DEFS.map((n) => n.id).filter((id) => want.has(id));
  NPCS.splice(0, NPCS.length, ...cast.map((id) => NPC_BY_ID[id]));
  NPC_IDS.splice(0, NPC_IDS.length, ...cast);
  ALL_IDS.splice(0, ALL_IDS.length, 'hero', ...cast);
  for (const fn of castListeners) fn();
  return cast.slice();
}
const castListeners: (() => void)[] = [];
/** 顔ぶれが変わった時に作り直す表（裏ゲームの資料など）。登録した時にも 1 回呼ぶ */
export function onCastChange(fn: () => void): void {
  castListeners.push(fn);
  fn();
}
setCast(DEFAULT_CAST);

/** 今回の参加者か（候補にいても今回出ていない人は false） */
export const inCast = (id: string): boolean => id === 'hero' || (NPC_IDS as string[]).includes(id);

/**
 * 毎回必ず出る人。2026-12-03 からオープニングの 3 人を固定していたが、2026-12-06 本人「オープニングも今後全員分取って、
 * ランダムで全員出るように。3 人だけ固定は変なので一旦消して」で空にした。オープニングはその周にいない人の場面を飛ばす（ui/opening.ts）ので、
 * 全員分の場面がそろうまでは、抽選で外れた人の場面が出ない周がある
 */
export const ALWAYS_IDS: readonly NpcId[] = [];

/**
 * 候補から CAST_SIZE 人を抽選する（シードで決まる。並びは候補の表の順）。
 * locked＝まだ解放していない人（core/castUnlock.ts の初回ロック、2026-12-16）。抽選から外す。
 * ロックを外すと人数が足りない時は、足りない分だけロック中の人から抽選で埋める（2026-12-18 から候補 18 人−ロック 7 人＝11 人でちょうど＝初回は抽選なしの固定 11 人）
 * must＝必ず入れる人（2 周目の人は、解放した次の大会に必ず出る。2026-12-23）。双子は片方が当たればもう片方も入る（席が 1 つしか残っていなければ 2 人とも見送る）
 */
export function drawCast(seed: number, locked: readonly string[] = [], must: readonly string[] = []): NpcId[] {
  let x = (seed ^ 0x9e3779b9) >>> 0;
  const next = () => { x = (Math.imul(x ^ (x >>> 15), 0x2c1b3c6d) + 0x297a2d39) >>> 0; x = (x ^ (x >>> 12)) >>> 0; return x / 4294967296; };
  const shuffle = (a: NpcId[]) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const free = shuffle(POOL_IDS.filter((id) => !ALWAYS_IDS.includes(id) && !locked.includes(id)));
  // 足りない時の穴うめに、まだ解放していない 2 周目の人は使わない
  const fill = shuffle(POOL_IDS.filter((id) => !ALWAYS_IDS.includes(id) && locked.includes(id) && !isSecondCast(id)));
  const pick = new Set<NpcId>();
  const add = (id: NpcId) => {
    const unit = [id, ...(twinOf(id) ? [twinOf(id)!] : [])].filter((n) => !pick.has(n));
    if (pick.size + unit.length <= CAST_SIZE) for (const n of unit) pick.add(n);
  };
  for (const id of [...ALWAYS_IDS, ...POOL_IDS.filter((n) => must.includes(n)), ...free, ...fill]) add(id);
  return POOL_IDS.filter((id) => pick.has(id));
}

/**
 * 生活棟の個室の場所（扉の位置）。部屋の ID は昔の持ち主の名前のまま（セーブの互換のため）で、
 * 今回の参加者の並び順に 1 室ずつ割り当てる（主人公は 301 号室のまま）。
 */
export const ROOM_SLOTS: readonly string[] = [
  'hero', 'npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido', 'npc_05_shiraishi', 'npc_06_kiryu',
  'npc_07_tachibana', 'npc_08_dojima', 'npc_09_asahina', 'npc_10_kujo', 'npc_11_kisaragi', 'npc_12_kuze',
];
/** その人の生活棟の部屋（今回の参加者の並び順で決まる） */
export function slotRoomOf(id: string): string {
  const i = ALL_IDS.indexOf(id as CharId);
  return `bedroom_${ROOM_SLOTS[i >= 0 ? i : 0]}`;
}

export const HOST = {
  id: 'host_observer',
  get name(): string { return getLang() === 'en' ? 'Observer' : 'オブザーバー'; },
  profile: '白い仮面に黒い正装。大会の公平な審判であり、CROWN計画の責任者。',
};

export const HERO_PALETTES: Record<'m' | 'f', Palette> = {
  m: { hair: '#2a2420', skin: '#f0d2b8', coat: '#20263a', accent: '#d8b25a', pants: '#1a1d28' },
  f: { hair: '#2e1f1c', skin: '#f6dac8', coat: '#2a2236', accent: '#d8b25a', pants: '#1c1826' },
};

/** 主人公の名前の初期値（名前の入力欄に入る。npc_names.json の hero） */
export const DEFAULT_HERO_NAMES = {
  get m(): string {
    return NAMES.hero[getLang()]?.m || NAMES.hero.ja?.m || '';
  },
  get f(): string {
    return NAMES.hero[getLang()]?.f || NAMES.hero.ja?.f || '';
  },
};
