/**
 * 多言語対応。文章は src/locales/<言語>/*.json に置き、プログラムからはキーで参照する。
 * 未翻訳のキーは日本語にフォールバックする（日本語版を先に完成させ、英語は後から正式翻訳する方針）。
 * 言語を追加する時は locales/<言語>/ を作り、LANGS と DICTS に登録する。
 * 文章のファイルは置くだけで読み込む（ここへの登録は要らない。同じキーを 2 つのファイルに書かない。tests/i18n_files.test.ts）。
 * 人ごとの台詞の表（*_lines.json・ark_council.json）は、使う所が直接読み込むので除く。
 */
export type Lang = 'ja' | 'en';
export const LANGS: { id: Lang; name: string }[] = [
  { id: 'ja', name: '日本語' },
  { id: 'en', name: 'English' },
];

const merge = (files: Record<string, Record<string, string>>): Record<string, string> => Object.assign({}, ...Object.values(files)) as Record<string, string>;

const DICTS: Record<Lang, Record<string, string>> = {
  ja: merge(import.meta.glob<Record<string, string>>(['../locales/ja/*.json', '!../locales/ja/*_lines.json', '!../locales/ja/ark_council.json'], { eager: true, import: 'default' })),
  en: merge(import.meta.glob<Record<string, string>>(['../locales/en/*.json', '!../locales/en/*_lines.json'], { eager: true, import: 'default' })),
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
