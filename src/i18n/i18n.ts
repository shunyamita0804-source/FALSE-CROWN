/**
 * 多言語対応。文章は src/locales/<言語>/*.json に置き、プログラムからはキーで参照する。
 * 未翻訳のキーは日本語にフォールバックする（日本語版を先に完成させ、英語は後から正式翻訳する方針）。
 * 言語を追加する時は locales/<言語>/ と、それをまとめる i18n/<言語>.ts を作り、LANGS と loadLang に登録する。
 * 文章のファイルは置くだけで読み込む（ここへの登録は要らない。同じキーを 2 つのファイルに書かない。tests/i18n_files.test.ts）。
 * 人ごとの台詞の表（*_lines.json・ark_council.json）は、使う所が直接読み込むので除く。
 */
export type Lang = 'ja' | 'en';
export const LANGS: { id: Lang; name: string }[] = [
  { id: 'ja', name: '日本語' },
  { id: 'en', name: 'English' },
];

const merge = (files: Record<string, Record<string, string>>): Record<string, string> => Object.assign({}, ...Object.values(files)) as Record<string, string>;

const JA: Record<string, string> = merge(import.meta.glob<Record<string, string>>(['../locales/ja/*.json', '!../locales/ja/*_lines.json', '!../locales/ja/ark_council.json'], { eager: true, import: 'default' }));
/** 読み込んだ言語の文章。日本語は初めから、ほかの言語は選んだ時に読み込む（loadLang） */
interface Pack { dict: Record<string, string>; lines: Record<string, string>; data?: Record<string, unknown> }
const PACKS: Partial<Record<Lang, Pack>> = { ja: { dict: JA, lines: {} } };

let lang: Lang = 'ja';
const listeners = new Set<() => void>();

export function getLang(): Lang {
  return lang;
}

/** 言語の文章を読み込む。もう読み込んであれば何もしない */
export async function loadLang(l: Lang): Promise<void> {
  if (PACKS[l]) return;
  if (l === 'en') { const m = await import('./en'); PACKS.en = { dict: m.DICT, lines: m.LINES, data: m.DATA }; }
}

/** その言語のために作り直したデータ（訳ではない物）。その言語を読み込んでいなければ undefined */
export const dataOf = <T>(l: Lang, id: string): T | undefined => PACKS[l]?.data?.[id] as T | undefined;

/** 言語を切り替える。文章の読み込みが要る時は、読み終わってから切り替わる（読めなければ今の言語のまま） */
export async function setLang(l: Lang): Promise<void> {
  if (!PACKS[l]) await loadLang(l);
  lang = PACKS[l] ? l : 'ja';
  if (typeof document !== 'undefined') document.documentElement.lang = lang;
  listeners.forEach((f) => f());
}

/** 今の言語での、日本語の原文 ja の訳（data.ts の lineText が使う）。訳が無ければ undefined */
/** 今の言語で訳のある原文の一覧 */
export const lineKeys = (): string[] => Object.keys(PACKS[lang]?.lines ?? {});
export const lineOf = (ja: string): string | undefined => PACKS[lang]?.lines[ja];

/**
 * 出した訳 → 日本語の原文（最近の分だけ）。声は日本語のままなので、英語の台詞に合う声を原文で選ぶ（audio/voice.ts の voiceSource）。
 * 名前や数は訳した後で埋まるので、差し込み口のある訳は型で照らす
 */
const shownFrom = new Map<string, { ja: string; re?: RegExp }>();
const SAID = /[。！？…]/, FILL = /\{[^{}]+\}/;
export function noteShown(shown: string, ja: string): void {
  if (lang === 'ja' || shown === ja || shown.length > 240 || !SAID.test(ja)) return;
  shownFrom.delete(shown);
  if (shownFrom.size > 1200) for (const k of [...shownFrom.keys()].slice(0, 600)) shownFrom.delete(k);
  shownFrom.set(shown, { ja });
}
export function jaOf(shown: string): string | undefined {
  const hit = shownFrom.get(shown);
  if (hit) return hit.ja;
  for (const [en, e] of [...shownFrom].reverse()) {
    if (FILL.test(en)) {
      e.re ??= new RegExp(`^${en.split(/\{[^{}]+\}/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.{0,40}?')}$`, 's');
      if (en.replace(/\{[^{}]+\}/g, '').length >= 6 && e.re.test(shown)) return e.ja;
    // 台詞は一文ずつ出る。文の数が同じなら、同じ順番の文を原文とする
    } else if (shown.length > 8 && en.length > shown.length && en.includes(shown)) {
      const [a, b] = [en.match(/.*?[.!?]+(?=\s|$)\s*/gs), e.ja.match(/[^。！？]*[。！？]+/g)], i = a?.findIndex((x) => x.trim() === shown.trim()) ?? -1;
      if (i === 0 || (i > 0 && a!.length === b?.length)) return b?.[i] ?? e.ja;
    }
  }
  return undefined;
}

export function onLangChange(fn: () => void): void {
  listeners.add(fn);
}

/** 文言を取得する。{name} 形式の変数を置換する */
export function t(key: string, vars?: Record<string, string | number>): string {
  // 点検用（scripts/audit-english-run.cjs）：日本語で遊びながら、英語に無い文言の鍵を集める。ふだんは何もしない
  const miss = (globalThis as { __fcMiss?: Set<string> }).__fcMiss;
  if (miss && PACKS.en && !(key in PACKS.en.dict) && key in JA) miss.add(`ui:${key}`);
  let s = PACKS[lang]?.dict[key] ?? JA[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  if (lang !== 'ja' && JA[key]) noteShown(s, JA[key]);
  // 点検用：置き換え漏れ（{peer} などが残った文）の鍵を集める。ふだんは何もしない（2026-12-04 本人の実機で {peer} が出た）
  const holes = (globalThis as { __fcHoles?: Set<string> }).__fcHoles;
  if (holes && /\{[a-zA-Z]\w*\}/.test(s)) holes.add(`${key} → ${s.slice(0, 60)}`);
  return s;
}

/** 「4月」などの「4」に入る言葉。英語は月の名前（訳の側に「月」は書かない） */
export const monthWord = (m: number): string | number => (lang === 'ja' ? m : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1] ?? m);

/**
 * 話し手の口調に合わせた文言。`key@style` があればそれを、無ければ元のキーを使う（今の言語に無い型は元のキー）。
 * 型の中の {you} は、話し手が相手を呼ぶ言い方（あなた・君・お前・あんた）に置き換える。
 */
export function tStyled(key: string, style: string | undefined, vars?: Record<string, string | number>): string {
  const k = style ? `${key}@${style}` : key;
  const miss = (globalThis as { __fcMiss?: Set<string> }).__fcMiss;
  // 口調つきの鍵は、英語では元の鍵へ落ちる。元の鍵が英語にあれば漏れではない
  if (miss && style && k in JA && PACKS.en && !(key in PACKS.en.dict)) { miss.add(`ui:${k}`); return t(k, vars); }
  return t(style && k in (PACKS[lang]?.dict ?? JA) ? k : key, vars);
}

export function hasKey(key: string): boolean {
  return key in JA;
}
