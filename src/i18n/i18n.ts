/**
 * 多言語対応。文章は src/locales/<言語>/*.json に置き、プログラムからはキーで参照する。
 * 未翻訳のキーは日本語にフォールバックする（日本語版を先に完成させ、英語は後から正式翻訳する方針）。
 * 言語を追加する時は locales/<言語>/ を作り、LANGS と DICTS に登録する。
 */
import jaTb from '../locales/ja/tb.json';
import enTb from '../locales/en/tb.json';
import jaUi from '../locales/ja/ui.json';
import enUi from '../locales/en/ui.json';
import jaQuest from '../locales/ja/quest.json';
import enQuest from '../locales/en/quest.json';
import jaSlides from '../locales/ja/slides.json';
import enSlides from '../locales/en/slides.json';
import jaChat from '../locales/ja/chat.json';
import enChat from '../locales/en/chat.json';
import jaCheer from '../locales/ja/cheer.json';
import enCheer from '../locales/en/cheer.json';
import jaGate from '../locales/ja/gate.json';
import enGate from '../locales/en/gate.json';
import jaFh from '../locales/ja/fh.json';
import enFh from '../locales/en/fh.json';
import jaCq from '../locales/ja/cq.json';
import enCq from '../locales/en/cq.json';
import jaLs from '../locales/ja/ls.json';
import enLs from '../locales/en/ls.json';
import jaCc from '../locales/ja/cc.json';
import enCc from '../locales/en/cc.json';
import jaCt from '../locales/ja/ct.json';
import enCt from '../locales/en/ct.json';
// インサイトの呼び出し・教えてもらう（2026-12-19）
import jaCinCall from '../locales/ja/cin_call.json';
import enCinCall from '../locales/en/cin_call.json';
// 奈落棟の脱獄（2026-12-21）
import jaEscape from '../locales/ja/escape.json';
import enEscape from '../locales/en/escape.json';
// 奈落マッチの結果の全画面
import jaAbyss from '../locales/ja/abyss.json';
import enAbyss from '../locales/en/abyss.json';
// ワード・ファントム（DAY8、2026-12-21）
import jaWp from '../locales/ja/wp.json';
import enWp from '../locales/en/wp.json';
import jaPk from '../locales/ja/pk.json';
import enPk from '../locales/en/pk.json';
// 嘘だったと分かる表示（2026-12-23）
import jaLies from '../locales/ja/lies.json';
import enLies from '../locales/en/lies.json';

export type Lang = 'ja' | 'en';
export const LANGS: { id: Lang; name: string }[] = [
  { id: 'ja', name: '日本語' },
  { id: 'en', name: 'English' },
];

const DICTS: Record<Lang, Record<string, string>> = {
  // クラウン・クエストの文は別のファイル（ui.json が大きくなりすぎたため。docs/quest.md）
  // チーム内の会話（問い詰め・個人チャット）も別のファイル（2026-12-04）。奈落マッチ速報の応援も別（cheer.json、2026-12-05）。クラウン・ゲートの仕上げの文も別（gate.json、2026-12-11）
  ja: { ...jaTb, ...(jaAbyss as Record<string, string>), ...(jaUi as Record<string, string>), ...(jaQuest as Record<string, string>), ...(jaSlides as Record<string, string>), ...(jaChat as Record<string, string>), ...(jaCheer as Record<string, string>), ...(jaGate as Record<string, string>), ...(jaFh as Record<string, string>), ...(jaCc as Record<string, string>), ...(jaCq as Record<string, string>), ...(jaLs as Record<string, string>), ...(jaCt as Record<string, string>), ...(jaCinCall as Record<string, string>), ...(jaEscape as Record<string, string>), ...(jaWp as Record<string, string>), ...(jaPk as Record<string, string>), ...(jaLies as Record<string, string>) },
  en: { ...enTb, ...(enAbyss as Record<string, string>), ...(enUi as Record<string, string>), ...(enQuest as Record<string, string>), ...(enSlides as Record<string, string>), ...(enChat as Record<string, string>), ...(enCheer as Record<string, string>), ...(enGate as Record<string, string>), ...(enFh as Record<string, string>), ...(enCc as Record<string, string>), ...(enCq as Record<string, string>), ...(enLs as Record<string, string>), ...(enCt as Record<string, string>), ...(enCinCall as Record<string, string>), ...(enEscape as Record<string, string>), ...(enWp as Record<string, string>), ...(enPk as Record<string, string>), ...(enLies as Record<string, string>) },
};

let lang: Lang = 'ja';
const listeners = new Set<() => void>();

export function getLang(): Lang {
  return lang;
}

export function setLang(l: Lang): void {
  lang = DICTS[l] ? l : 'ja';
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
  listeners.forEach((f) => f());
}

export function onLangChange(fn: () => void): void {
  listeners.add(fn);
}

/** 文言を取得する。{name} 形式の変数を置換する */
export function t(key: string, vars?: Record<string, string | number>): string {
  // 点検用（scripts/audit-english-run.cjs）：日本語で遊びながら、英語に無い文言の鍵を集める。ふだんは何もしない
  const miss = (globalThis as { __fcMiss?: Set<string> }).__fcMiss;
  if (miss && !(key in DICTS.en) && key in DICTS.ja) miss.add(`ui:${key}`);
  let s = DICTS[lang][key] ?? DICTS.ja[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  // 点検用：置き換え漏れ（{peer} などが残った文）の鍵を集める。ふだんは何もしない（2026-12-04 本人の実機で {peer} が出た）
  const holes = (globalThis as { __fcHoles?: Set<string> }).__fcHoles;
  if (holes && /\{[a-zA-Z]\w*\}/.test(s)) holes.add(`${key} → ${s.slice(0, 60)}`);
  return s;
}

/**
 * 話し手の口調に合わせた文言。`key@style` があればそれを、無ければ元のキーを使う（今の言語に無い型は元のキー）。
 * 型の中の {you} は、話し手が相手を呼ぶ言い方（あなた・君・お前・あんた）に置き換える。
 */
export function tStyled(key: string, style: string | undefined, vars?: Record<string, string | number>): string {
  const k = style ? `${key}@${style}` : key;
  const miss = (globalThis as { __fcMiss?: Set<string> }).__fcMiss;
  // 口調つきの鍵は、英語では元の鍵へ落ちる。元の鍵が英語にあれば漏れではない
  if (miss && style && k in DICTS.ja && !(key in DICTS.en)) { miss.add(`ui:${k}`); return t(k, vars); }
  return t(style && k in DICTS[lang] ? k : key, vars);
}

export function hasKey(key: string): boolean {
  return key in DICTS.ja;
}
