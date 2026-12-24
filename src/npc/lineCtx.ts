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
// パンデミック・アークの「〇〇、怪しいかも」と言い返し（arkc.*、2026-12-23）
import arkcPools from '../locales/ja/arkc_lines.json';
// 個室で 2 人で話す時の台詞（pt.*、2026-12-23）
import pairPools from '../locales/ja/pair_lines.json';
import { heroAlt } from './heroAlt';
import { displayName, twinOf } from '../data/characters';
// 1 人 1 ファイルの人ごとの台詞（data/persona/<id>.json の lines。2026-12-18）
import { isPersonaClose, PERSONA } from './persona';

type Vars = Record<string, string | number>;
/** 場面の札と塩。subj は話題の人（提案した人・報告した人など）の内部 ID */
export interface LineCtx { tags: string[]; salt?: string }
type CtxFn = (npc: string, vars: Vars) => LineCtx | null;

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
 * 台詞の書き手が {nameS} と書いた行でも、この人たちの口からは呼び捨てで出る
 */
export const BARE_CALLERS: ReadonlySet<string> = new Set(['npc_04_mido', 'npc_06_kiryu', 'npc_07_tachibana', 'npc_10_kujo', 'npc_11_kisaragi', 'npc_15_helena', 'npc_16_yulia', 'npc_17_allen', 'npc_18_lance', 'npc_19_celine', 'npc_25_rex', 'npc_23_sebastian']);
/** 双子の、相手の呼び方：ニヴェールは「お姉様」、ノワールは妹を呼び捨て。文に入った「〇〇さん」を直す（12-24） */
export function twinCall(npc: string, text: string): string {
  const o = twinOf(npc);
  if (!o) return text;
  const name = displayName(o, 'ja').short;
  if (npc !== 'npc_22_niveal') return text.split(`${name}さん`).join(name);
  return text.split(`${name}さーん`).join('お姉様ー').split(`${name}さん`).join('お姉様');
}
/** {nameS} の中身：話す人と相手の名前から（相手が主人公の「あなた」の時は何も付けない） */
export const callS = (npc: string, name: string, me = 'あなた'): string => (name === me || BARE_CALLERS.has(npc) ? name : twinCall(npc, `${name}さん`));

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
  // 主人公の性別で言い方を変える台詞（npc/heroAlt.ts）
  s = heroAlt(s);
  const name = vars.name;
  const all: Vars = { ...vars, nameS: name === undefined ? '' : callS(npc, String(name), me) };
  for (const [k, v] of Object.entries(all)) if (!k.startsWith('_')) s = s.split(`{${k}}`).join(String(v));
  return twinCall(npc, s);
}

/** 点検用：人ごとの束の一覧 */
export const PERSONA_POOLS: Readonly<Record<string, Record<string, string[]>>> = POOLS;
