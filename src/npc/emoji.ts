/**
 * チャット（チームのグループチャット・個別チャット）の絵文字（2026-12-04 本人「ココやエミリーは可愛い絵文字をつけてくる。ロザリーは♡か絵文字なし。
 * フェリックスもしゃれた絵文字、マイクはゲームの絵文字」）。
 * 文の終わりに付ける。付けるかどうか・どれにするかは、人と文で決まる（同じ文には毎回同じ）。頭の上の吹き出し（話し言葉）には付けない。
 * 日本語の時だけ（英語版は文の長さが変わるので、今は付けない）。
 */
import { heroGenderNow, type CharId } from '../data/characters';

type Tone = 'pos' | 'neg' | 'neu';
interface Style { rate: number; pos: string[]; neg: string[]; neu: string[]; /** この好意（主人公へ）に届くまでは付けない */ warmAt?: number }

const STYLES: Partial<Record<CharId, Style>> = {
  // ココ：かわいい、よく付ける
  npc_03_kurose: { rate: 0.75, pos: ['✨', '💕', '🫶', '🎀', '🥰'], neg: ['🥺', '😭', '💦'], neu: ['👀', '🙌', '✨', '🎀'] },
  // エミリー：やわらかい
  npc_09_asahina: { rate: 0.6, pos: ['🌸', '😊', '🍀', '✨'], neg: ['🥲', '💦'], neu: ['📝', '🌸', '😊'] },
  // ロザリー：♡ か、何も付けない。人気者で余裕がある人なので、♡ はかなり親しくなってから、たまに（2026-12-04 本人「メロメロになりすぎ。下手に出てほしくない」）
  npc_11_kisaragi: { rate: 0.2, pos: ['♡'], neg: [], neu: [], warmAt: 50 },
  // フェリックス：しゃれた（賭け事）
  npc_10_kujo: { rate: 0.4, pos: ['🥂', '😏', '🃏'], neg: ['🎲', '♠️'], neu: ['🃏', '🎲', '😏'] },
  // マイク：ゲーム
  npc_06_kiryu: { rate: 0.55, pos: ['🎮', '👍', '🔥'], neg: ['💀', '😤'], neu: ['🎮', '👾', '🕹️'] },
  // ダニー：芸人
  npc_07_tachibana: { rate: 0.35, pos: ['😂', '🙌'], neg: ['💦', '🙏'], neu: ['😅'] },
  // 2026-12-09 本人OK の話し方：アレン 👍🔥・ユリア ほぼ付けない・ランス 😏✨・セリーヌ 🥺💕（男にだけ甘える）・マレーネ おばさん構文 😊🍙
  npc_17_allen: { rate: 0.5, pos: ['👍', '🔥', '💪'], neg: ['😤', '💦'], neu: ['👍', '📝'] },
  npc_16_yulia: { rate: 0.08, pos: ['🙂'], neg: [], neu: [] },
  npc_18_lance: { rate: 0.6, pos: ['😏', '✨', '😘'], neg: ['😅', '💦'], neu: ['😏', '✨'] },
  npc_19_celine: { rate: 0.65, pos: ['💕', '🥺', '♡'], neg: ['🥺', '💔'], neu: ['💕', '👀'] },
  npc_20_marlene: { rate: 0.7, pos: ['😊', '🍙', '👍', '✨'], neg: ['💦', '😢'], neu: ['😊', '🍙', '☕'] },
  // ワット（2026-12-17 仮）：🙏💦✨（男には下手に出る）。ココ宛ての ✨連打と🎀は文の中に書く
  npc_24_watt: { rate: 0.55, pos: ['✨', '🙏', '🙏✨'], neg: ['💦', '🙏💦'], neu: ['🙏', '💦', '✨'] },
  // レックス（2026-12-17 仮）：絵文字はほぼ使わない。使う時は👊🔥
  npc_25_rex: { rate: 0.2, pos: ['👊', '🔥'], neg: ['💢'], neu: ['👊'] },
  // モニカ（2026-12-17 仮）：表は🎀💚✨の連打。機嫌が悪いと🥺か、何も付けない
  npc_26_monica: { rate: 0.85, pos: ['🎀', '💚', '✨', '🎀💚'], neg: ['🥺', '💔'], neu: ['🎀', '💚', '👀'] },
  // 2 周目の 4 人（2026-12-23 仮）：ノワール・ユリウスは付けない、ニヴェールは白い物、セバスチャンはたまに
  npc_22_niveal: { rate: 0.35, pos: ['🤍', '😏'], neg: ['🥀'], neu: ['🤍', '👀'] },
  npc_23_sebastian: { rate: 0.2, pos: ['👍', '😄'], neg: ['🤔'], neu: ['📖'] },
};

/** 主人公と同性の時の付け方（2026-12-09 本人OK「セリーヌは男にだけ甘える」、2026-12-23「ランスが男の主人公を口説く」の直し）。投げキス・ハートを付けない */
const SAME_SEX: Partial<Record<CharId, { hero: 'm' | 'f'; st: Style }>> = {
  npc_18_lance: { hero: 'm', st: { rate: 0.6, pos: ['😏', '✨', '👍'], neg: ['😅', '💦'], neu: ['😏', '✨'] } },
  npc_19_celine: { hero: 'f', st: { rate: 0.25, pos: ['✨'], neg: ['💦'], neu: ['👀'] } },
};
const styleOf = (who: CharId): Style | undefined => (SAME_SEX[who] && SAME_SEX[who].hero === heroGenderNow() ? SAME_SEX[who].st : STYLES[who]);

const NEG = /(No|Sad|Unfair|Hurt|Cold|Leaked|NoShow|Lose|broke|pile|stakes|many|\.ng|firm|deny|refuse|offended|dislike|jealous)/;
const POS = /(Yes|Thanks|Glad|Done|Give|Kept|Tested|Win|\.ok|share|Warm|crush|invite|Date|cheer|Melt|Relief|Laugh)/;
const hashN = (x: string) => { let k = 7; for (const c of x) k = (k * 31 + c.charCodeAt(0)) >>> 0; return k; };

function toneOf(key: string | undefined, text: string): Tone {
  if (key) {
    if (NEG.test(key)) return 'neg';
    if (POS.test(key)) return 'pos';
  }
  if (/[！!]$/.test(text) || /ありがと|うれし|助か|よかった|いいね/.test(text)) return 'pos';
  if (/ごめん|すみません|困る|無理|信用できない|納得/.test(text)) return 'neg';
  return 'neu';
}

/** 文の終わりに、その人らしい絵文字を付ける（付けないこともある） */
export function withEmoji(text: string, who: CharId, key?: string, lang = 'ja', like?: number): string {
  const st = styleOf(who);
  if (!st || lang !== 'ja' || !text) return text;
  if (st.warmAt !== undefined && (like ?? 0) < st.warmAt) return text;
  const h = hashN(`${who}:${key ?? ''}:${text}`);
  if ((h % 100) / 100 >= st.rate) return text;
  const tone = toneOf(key, text);
  const set = st[tone].length ? st[tone] : tone === 'neg' ? [] : st.neu;
  if (!set.length) return text;
  if (/[\u{1F000}-\u{1FFFF}\u2600-\u27BF♡]\uFE0F?$/u.test(text)) return text; // もう付いている
  const e = set[(h >>> 7) % set.length];
  // 「」で閉じた文は、閉じかっこの内側に付ける
  return text.endsWith('」') ? `${text.slice(0, -1)}${e}」` : `${text}${e}`;
}
