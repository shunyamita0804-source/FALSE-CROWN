/**
 * 人ごとの台詞（src/locales/ja/npc_lines.json）。
 *
 * 2026-12-03 本人「競技中の会話が一本調子。お題が進んでも同じ台詞で、NPC ごとの個性がなく全員同じ言い方」。
 * 口調の型（speech.ts の @polite など）だけでは、リチャード・ヴィクター・フェリックスが同じ台詞になる。
 * そこで、台詞の族（キーの末尾の .N を外した物。例 cin.fl.prop）ごとに、その人の言い回しの束を持たせる。
 *
 * - 束の鍵は `族` と `族#札`。札は場面の状況（何問目・段階・点差・前問の正誤・話題の人への信用や好意・約束・出入りの回数）。
 *   今の状況の札の束があればそちらを優先し（だいたい 3 回に 2 回）、無ければ `族` の束から選ぶ。
 * - 選び方は 族・人・差し込む値・場面の塩（問題と段階など）から決まる乱数。描き直しても同じ台詞のまま、
 *   お題が進むと別の台詞になる。
 * - その人の束が無い族は null（呼び出し側は口調の型の台詞か、元の台詞へ落ちる）。
 * - 日本語だけ。ほかの言語は今までどおり（英語は後から正式翻訳）。
 * - 台詞の中では、ふつうの差し込み（{name} {text} など）に加えて {nameS} が使える（相手の名前＋さん。
 *   相手が主人公で「あなた」と出る時は、さんを付けない）。
 * - 「_」で始まる値（_seed、_st など）は文には入れず、選び方と場面の札にだけ使う（チャットの 1 行ごとの種、その行の段階）。
 * - 一度選んだ台詞は、同じ種の間は覚えておく（チャットの履歴を描き直した時に、後から札が変わっても文が変わらないように）。
 *   競技が始まる・終わる時（setLineCtx）に忘れる。
 */
import pools from '../locales/ja/npc_lines.json';
// 個別チャット（インサイトの端末）の人ごとの言い回し。同じ形で、族の名前が重ならない（cin.pm.n.*）
import pmPools from '../locales/ja/pm_lines.json';
// 奈落マッチ速報の応援（bcc.*、2026-12-05）
import cheerPools from '../locales/ja/cheer_lines.json';
// ラスト・サバイバルの人ごとの台詞（ls.say.*、2026-12-14）
import lsPools from '../locales/ja/ls_lines.json';
// トラップ・ボックスの鍵の受け渡しの一言・名乗った妨害者への注意・試合の後（tb.key.*・tb.after.*、2026-12-23）
import tbPools from '../locales/ja/tb_lines.json';
// 決勝（DAY11）の人ごとの台詞（fin.say.*、2026-12-23）
import finPools from '../locales/ja/fin_lines.json';
// ロックダウン・アークの「〇〇、怪しいかも」と言い返し（arkc.*、2026-12-23）
import arkcPools from '../locales/ja/arkc_lines.json';
// 個室で 2 人で話す時の台詞（pt.*、2026-12-23）
import pairPools from '../locales/ja/pair_lines.json';
import { lineIf } from '../i18n/data';
import { getLang } from '../i18n/i18n';
import { displayName, heroGenderNow, heroNamesNow, twinOf } from '../data/characters';
// 1 人 1 ファイルの人ごとの台詞（data/persona/<id>.json の lines。2026-12-18）
import { isPersonaClose, PERSONA } from './persona';

type Vars = Record<string, string | number>;
/** 場面の札と塩。subj は話題の人（提案した人・報告した人など）の内部 ID */
export interface LineCtx { tags: string[]; salt?: string }
type CtxFn = (npc: string, vars: Vars) => LineCtx | null;

const CAST_IDS = ['npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido', 'npc_05_shiraishi', 'npc_06_kiryu', 'npc_07_tachibana', 'npc_09_asahina', 'npc_10_kujo', 'npc_11_kisaragi', 'npc_15_helena', 'npc_16_yulia', 'npc_17_allen', 'npc_18_lance', 'npc_19_celine', 'npc_20_marlene', 'npc_24_watt', 'npc_25_rex', 'npc_26_monica', 'npc_21_noir', 'npc_22_niveal', 'npc_02_julius', 'npc_23_sebastian'];

const POOLS: Record<string, Record<string, string[]>> = (() => {
  const out: Record<string, Record<string, string[]>> = {};
  for (const src of [pools, pmPools, cheerPools, lsPools, tbPools, arkcPools, pairPools, finPools] as unknown as Record<string, Record<string, string[]> | string>[]) {
    for (const [npc, fams] of Object.entries(src)) if (typeof fams === 'object') out[npc] = { ...(out[npc] ?? {}), ...fams };
  }
  for (const [npc, f] of Object.entries(PERSONA)) if (f.lines) out[npc] = { ...(out[npc] ?? {}), ...f.lines };
  return out;
})();
let ctxFn: CtxFn | null = null;
/** 選んだ台詞（種 → 台詞の元の文） */
const memo = new Map<string, string>();

/** 場面の札を返す関数を登録する（競技が始まる時。null で外す） */
export function setLineCtx(fn: CtxFn | null): void {
  ctxFn = fn;
  memo.clear();
}

/** キーから台詞の族（末尾の .数字 を外す） */
export const familyOf = (key: string): string => key.replace(/\.\d+$/, '');

const hash = (x: string): number => {
  let k = 2166136261;
  for (let i = 0; i < x.length; i++) k = Math.imul(k ^ x.charCodeAt(i), 16777619) >>> 0;
  return k >>> 0;
};

/**
 * 相手の名前を呼び捨てにする人（{nameS} にさんを付けない。2026-12-19 本人「レックスはさん付けしない、全員呼び捨て」。
 * 12-18 の人ごとの台詞の決め：マイク・ダニー・フェリックス・アレン・ランス・レックスは {name}、ほかは {nameS}）。
 * 12-21 本人：リチャード（npc_04_mido）も呼び捨ての組へ（決定カードで「リチャードは呼び捨てにする」）。
 * 12-24 通し点検（仮の決め）：ロザリー・ヘレナ・ユリア・セリーヌも呼び捨ての組へ。台詞の約9割が呼び捨てで、同じ競技の中で「さん」と混ざっていた。
 * エミリーは声のある行が「さん」なので、台詞の側を {nameS} に揃えた。
 * 12-24 人柄の点検（仮の決め）：ランス・セリーヌ・ダニー・アレンは、声のある場面で「くん」「ちゃん」「さん」と呼んでいるので、競技中もそろえて呼び捨ての組から外した（下の HONOR）。
 * 台詞の書き手が {nameS} と書いた行でも、この人たちの口からは呼び捨てで出る
 */
export const BARE_CALLERS: ReadonlySet<string> = new Set(['npc_04_mido', 'npc_06_kiryu', 'npc_10_kujo', 'npc_11_kisaragi', 'npc_15_helena', 'npc_16_yulia', 'npc_25_rex', 'npc_23_sebastian']);
/** 双子の、相手の呼び方：ニヴェールは「お姉様」、ノワールは妹を呼び捨て。文に入った「〇〇さん」を直す（12-24） */
function twinCall(npc: string, text: string): string {
  const o = twinOf(npc);
  if (!o) return text;
  let s = text;
  for (const name of [displayName(o, 'ja').short, `{short:${o}}`]) {
    s = npc === 'npc_22_niveal' ? s.split(`${name}さーん`).join('お姉様ー').split(`${name}さん`).join('お姉様') : s.split(`${name}さん`).join(name);
  }
  return s;
}

/** 相手によって「ちゃん」「くん」「さん」を使い分ける人の表（書いていない相手は「さん」）。主人公は性別で「ちゃん」「くん」 */
const HONOR: Readonly<Record<string, { chan: readonly string[]; kun: readonly string[]; /** 呼び捨て（文に書いてある呼び方は変えない） */ bare?: readonly string[]; /** 主人公は呼び捨て */ heroBare?: true }>> = {
  // マレーネ：年下には「ちゃん」「くん」、30代の半ばより上には「さん」
  npc_20_marlene: {
    chan: ['npc_03_kurose', 'npc_09_asahina', 'npc_05_shiraishi', 'npc_19_celine', 'npc_16_yulia', 'npc_26_monica', 'npc_21_noir', 'npc_22_niveal'],
    kun: ['npc_25_rex', 'npc_24_watt', 'npc_18_lance', 'npc_02_kanzaki', 'npc_02_julius', 'npc_17_allen', 'npc_06_kiryu'],
  },
  // モニカ：年の近い人には「ちゃん」「くん」。大人の人と、張り合う相手（セリーヌ）・苦手な相手（クロエ）には「さん」
  npc_26_monica: {
    chan: ['npc_03_kurose', 'npc_09_asahina', 'npc_16_yulia', 'npc_21_noir', 'npc_22_niveal'],
    kun: ['npc_25_rex', 'npc_24_watt', 'npc_18_lance', 'npc_02_kanzaki', 'npc_02_julius', 'npc_17_allen', 'npc_06_kiryu'],
  },
  // ランス：声のある場面（ロザリーさん・マレーネさん・フェリックスさん・ダニーさん）に合わせて、年上には「さん」
  npc_18_lance: {
    chan: ['npc_03_kurose', 'npc_09_asahina', 'npc_05_shiraishi', 'npc_19_celine', 'npc_16_yulia', 'npc_26_monica', 'npc_21_noir', 'npc_22_niveal'],
    kun: ['npc_25_rex', 'npc_24_watt', 'npc_02_kanzaki', 'npc_17_allen', 'npc_06_kiryu'],
  },
  // セリーヌ：若い男の人には「くん」、お財布になりそうな年上と苦手な女の人には「さん」
  npc_19_celine: {
    chan: ['npc_03_kurose', 'npc_09_asahina', 'npc_05_shiraishi', 'npc_16_yulia', 'npc_26_monica', 'npc_22_niveal'],
    kun: ['npc_25_rex', 'npc_24_watt', 'npc_18_lance', 'npc_02_kanzaki', 'npc_17_allen', 'npc_06_kiryu'],
  },
  // ダニー：楽屋の先輩のように、若い人には「ちゃん」「くん」、年の近い人より上には「さん」。主人公は呼び捨て
  npc_07_tachibana: {
    chan: ['npc_03_kurose', 'npc_09_asahina', 'npc_05_shiraishi', 'npc_19_celine', 'npc_16_yulia', 'npc_26_monica', 'npc_21_noir', 'npc_22_niveal'],
    kun: ['npc_25_rex', 'npc_24_watt', 'npc_18_lance', 'npc_02_kanzaki', 'npc_17_allen', 'npc_06_kiryu', 'npc_02_julius'],
    heroBare: true,
  },
  // アレン：番組で見てきた年上の人には「さん」、同じ年ごろの人と主人公は呼び捨て
  npc_17_allen: {
    chan: [], kun: [],
    bare: ['npc_06_kiryu', 'npc_18_lance', 'npc_25_rex', 'npc_24_watt', 'npc_03_kurose', 'npc_09_asahina', 'npc_19_celine', 'npc_16_yulia', 'npc_26_monica', 'npc_22_niveal'],
    heroBare: true,
  },
  // 声のある場面の「ちゃん」に合わせる：ココはエミリーに、ワットは推しのココに、エミリーはファンのココに
  npc_03_kurose: { chan: ['npc_09_asahina'], kun: [] },
  npc_24_watt: { chan: ['npc_03_kurose'], kun: [] },
  npc_09_asahina: { chan: ['npc_03_kurose'], kun: [] },
};
/** 「ちゃん」「くん」「さん」を使い分ける人の、相手の名前に付ける言葉。使い分けない人は undefined */
export function honorOf(npc: string, target: string, heroGender: 'm' | 'f' | undefined = heroGenderNow()): 'さん' | 'ちゃん' | 'くん' | '' | undefined {
  const h = HONOR[npc];
  if (!h) return undefined;
  // 相手で少しだけ変える人（ココ・ワット・エミリー）は、主人公には「さん」
  if (target === 'hero' && h.heroBare) return '';
  if (h.bare?.includes(target)) return '';
  if (target === 'hero' && !h.kun.length) return 'さん';
  if (target === 'hero') return heroGender === undefined ? 'さん' : heroGender === 'f' ? 'ちゃん' : 'くん';
  return h.chan.includes(target) ? 'ちゃん' : h.kun.includes(target) ? 'くん' : 'さん';
}
/** 台詞に名前だけが書いてあっても、必ず「ちゃん」「くん」「さん」を付ける人（文は呼び捨てで書いてある） */
const ALWAYS_HONOR = new Set(['npc_18_lance', 'npc_19_celine', 'npc_07_tachibana', 'npc_17_allen']);
const SUFFIX = '(さん|さーん|ちゃん|ちゃーん|くん|くーん)';
const reEsc = (x: string): string => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LONG = { さん: 'さーん', ちゃん: 'ちゃーん', くん: 'くーん' } as const;
let castNames: { id: string; re: RegExp; bare: RegExp }[] | null = null;
/**
 * 台詞の中の「〇〇さん・ちゃん・くん」を、その人の呼び方にそろえる（2026-12-24 本人「この人らしくない、があると困る」）。
 * 名前は差し込みなので、文の側では相手が誰でも「さん」と書いておき、使い分ける人（マレーネ・モニカ）と双子はここで直す。
 * 名前を差し込む前（{short:…}・{player}）でも、差し込んだ後でも効く
 */
export function fixCalls(npc: string, text: string): string {
  if (getLang() !== 'ja') return text;
  let s = twinCall(npc, text);
  const always = ALWAYS_HONOR.has(npc);
  if (!HONOR[npc] || (!always && !/(さん|さーん|ちゃ|く)/.test(s))) return s;
  const put = (target: string) => (_: string, name: string, was: string) => {
    const h = honorOf(npc, target);
    if (!h) return name + was; // 呼び捨ての相手でも、文に「さん」と書いてある所（初対面のあいさつや手紙）はそのまま
    return name + (was.includes('ー') ? LONG[h] : h);
  };
  castNames ??= CAST_IDS.map((id) => {
    const nm = `((?<![ァ-ヶー])${reEsc(displayName(id, 'ja').short)}|\\{short:${id}\\})`;
    return { id, re: new RegExp(nm + SUFFIX, 'g'), bare: new RegExp(`${nm}(?![ァ-ヶー]|さん|さーん|ちゃん|ちゃーん|くん|くーん|先生|様)`, 'g') };
  });
  for (const c of castNames) {
    if (c.id === npc) continue;
    s = s.replace(c.re, put(c.id));
    if (always) s = s.replace(c.bare, `$1${honorOf(npc, c.id)}`);
  }
  const hero = ['{player}', ...heroNamesNow().filter(Boolean)].map(reEsc).join('|');
  return s.replace(new RegExp(`(${hero})${SUFFIX}`, 'g'), put('hero'));
}
/** {nameS} の中身：話す人と相手の名前から（相手が主人公の「あなた」の時は何も付けない） */
export const callS = (npc: string, name: string, me = 'あなた'): string => {
  if (getLang() !== 'ja' || name === me || BARE_CALLERS.has(npc)) return name;
  const id = heroNamesNow().includes(name) ? 'hero' : CAST_IDS.find((x) => displayName(x, 'ja').short === name);
  return id && honorOf(npc, id) === '' ? name : fixCalls(npc, `${name}さん`);
};

/**
 * 差し込みを 1 つ埋める。「ちゃん」「くん」を必ず付ける人の台詞で、主人公の名前がそのまま入る時は呼び方も付ける
 * （主人公の名前は短い漢字のこともあり、差し込んだ後では普通の言葉と見分けられないので、ここで付ける）
 */
export function fillPerson(npc: string, text: string, key: string, value: string): string {
  if (getLang() !== 'ja' || !ALWAYS_HONOR.has(npc) || !heroNamesNow().includes(value)) return text.split(`{${key}}`).join(value);
  return text.replace(new RegExp(`\\{${reEsc(key)}\\}(?!さん|ちゃん|くん|\\{chan\\})`, 'g'), () => callS(npc, value)).split(`{${key}}`).join(value);
}

const HERO_BARE = /\{(?:player|you)\}(?!さん|さーん|ちゃん|ちゃーん|くん|くーん|\{chan\}|[[［])/g;
/** 主人公を「ちゃん」「くん」で呼ぶ人（マレーネ・モニカ・ランス・セリーヌ）か */
const callsHeroSoft = (npc: string): boolean => { const h = honorOf(npc, 'hero'); return h === 'ちゃん' || h === 'くん'; };
/** 名前を差し込む前の文で、名前だけの {player}・{you} に {chan}（性別で「ちゃん」「くん」）を足す */
export const chanSlot = (npc: string, src: string): string => (callsHeroSoft(npc) ? src.replace(HERO_BARE, '$&{chan}') : src);
/**
 * 差し込んだ後の文に、主人公の名前の「ちゃん」「くん」を足す。src は差し込む前の文（名前の場所の数が合う時だけ直す）。
 * 声は主人公の名前を読まない（字幕だけに出る）ので、録音のある文でも、字幕と声はずれない
 */
export function heroHonor(npc: string, shown: string, src: string | undefined): string {
  if (!src || !callsHeroSoft(npc) || chanSlot(npc, src) === src) return shown;
  const name = [...heroNamesNow()].filter(Boolean).sort((a, b) => b.length - a.length).find((x) => shown.includes(x));
  if (!name) return shown;
  const parts = shown.split(name);
  if (parts.length - 1 !== (src.match(/\{(?:player|you)\}/g) ?? []).length) return shown;
  return parts.reduce((x, y) => x + name + (/^(さん|さーん|ちゃん|ちゃーん|くん|くーん)/.test(y) ? '' : honorOf(npc, 'hero')) + y);
}

/** その人がこの族の束を持っているか */
export function hasPersonaLine(key: string, npc: string): boolean {
  const p = POOLS[npc];
  return !!p && (!!p[key] || !!p[familyOf(key)]);
}

/**
 * その人の言い回しを選ぶ。束が無ければ null。
 * @param me 「あなた」の表示（相手が主人公の時に {nameS} へさんを付けない）
 */
export function personaLine(key: string, npc: string, vars: Vars, me = 'あなた'): string | null {
  const p = POOLS[npc];
  if (!p) return null;
  const fam = familyOf(key);
  // 仲良し段で言い方が変わる人（ココの「分かりました」→「分かった」など）は `族#close` を丸ごと使う。
  // 番号に意味がある族（cin.think.0＝組んでいる／.1＝いない、cin.meet.chance.2＝冷たい時など）は `族.番号` の束を先に見る
  const close = isPersonaClose(npc);
  const exact = key !== fam ? (close && p[`${key}#close`]) || p[key] : undefined;
  const base = exact || (close && p[`${fam}#close`]) || p[fam];
  if (!base) return null;
  const ctx = ctxFn?.(npc, vars) ?? null;
  const seed = `${key}|${npc}|${Object.keys(vars).sort().map((k) => `${k}=${vars[k]}`).join(',')}|${ctx?.salt ?? ''}`;
  let s = memo.get(seed);
  if (s === undefined) {
    const h = hash(seed);
    const tagged = (ctx?.tags ?? []).flatMap((tg) => p[`${fam}#${tg}`] ?? []);
    const pool = tagged.length && (h % 3 !== 0 || !base.length) ? tagged : base.length ? base : tagged;
    if (!pool.length) return null;
    // `_pick`＝何番目を言うか（同じ人との会話で、続けて同じ文にならないよう順に回す時）
    s = pool[(typeof vars._pick === 'number' ? vars._pick : h >>> 3) % pool.length];
    if (memo.size > 4000) memo.clear();
    memo.set(seed, s);
  }
  // 主人公の性別で言い方を変える台詞（npc/heroAlt.ts）と、今の言語の訳。訳がまだ無ければ null（共通の文へ）
  const shown = lineIf(s);
  if (shown === undefined) return null;
  s = shown;
  const name = vars.name;
  const all: Vars = { ...vars, nameS: name === undefined ? '' : callS(npc, String(name), me) };
  for (const [k, v] of Object.entries(all)) if (!k.startsWith('_')) s = fillPerson(npc, s, k, String(v));
  // {with}・{x} などに主人公の「あなた」が入った時は、「さん」を付けない
  return getLang() === 'ja' ? fixCalls(npc, s.split(`${me}さん`).join(me)) : s;
}

/** 点検用：人ごとの束の一覧 */
export const PERSONA_POOLS: Readonly<Record<string, Record<string, string[]>>> = POOLS;
