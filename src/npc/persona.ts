/**
 * 人ごとの台詞のファイル（src/data/persona/<人の id>.json）。
 *
 * 2026-12-18 本人「口調の型ではなく人それぞれに。2周目以外の全員」「これから作る競技・奈落棟・2周目のキャラも同じ。
 * スムーズにできるように」。口調の型（SPEECH_STYLE の 5 つ）の共通の文は、同じ型の人がみな同じ台詞になる。
 * そこで、その人の言い回しを 1 人 1 ファイルにまとめ、読む側は「その人の行 → 無ければ口調の型」の順に引く。
 * 新しいキャラはファイルを 1 つ足せば、ここに入っている場面すべてに出る（足りない行は tests/persona_cover.test.ts が数える）。
 *
 * 節（ns）と鍵：
 * - after：生活の後の場面（life_after.json の lines の鍵。tb.open.refund など）
 * - talk：会話イベント（talk_events.json の `<イベント id>.<鍵>`、使いの返事は `errand.<鍵>`）。複数行は配列
 * - job：主人公の職業への一言（`first.<職業>`・`firstShort`・`visit.<職業>`）
 * - trouble：困りごとの相談の手がかり（鍵は困っている人の id）
 * - lines：口調の型の文言（会話の札・競技中の台詞）の言い回しの束。npc_lines.json と同じ形で、lineCtx.ts が一緒に読む
 */
import { getLang } from '../i18n/i18n';
import { lineIf } from '../i18n/data';

type Text = string | string[];
type PersonaFile = Partial<Record<'after' | 'talk' | 'job' | 'trouble', Record<string, Text>>> & {
  /** 口調の型の文言（ui.json などの `鍵@型`）の代わりの言い回しの束。形は npc_lines.json と同じ（族 → 台詞の配列、`族#札`）。lineCtx.ts が読む */
  lines?: Record<string, string[]>;
};

const files = import.meta.glob<{ default: PersonaFile }>('../data/persona/*.json', { eager: true });
export const PERSONA: Record<string, PersonaFile> = {};
for (const [path, mod] of Object.entries(files)) PERSONA[path.replace(/^.*\/|\.json$/g, '')] = mod.default;

/**
 * 仲の良さで言い方が変わる人（2026-12-18 本人「ココは友好度が低ければ『分かりました』、上がれば『分かった』」）。
 * 鍵に `#close` を付けた行があれば、主人公と仲良し（friendship.ts の isClose）の時はそちらを使う。
 * 判定は状態を持つ画面側が setPersonaClose で渡す（ここから core の状態を読まないため）
 */
let closeFn: ((npc: string) => boolean) | null = null;
export const setPersonaClose = (fn: ((npc: string) => boolean) | null): void => { closeFn = fn; };
/** 今その人と仲良し段か（判定が渡されていなければ false） */
export const isPersonaClose = (npc: string): boolean => closeFn?.(npc) ?? false;

/** その人の行（無ければ undefined。配列は複数行） */
export const personaText = (npc: string, ns: keyof PersonaFile, key: string): Text | undefined => {
  const m = PERSONA[npc]?.[ns] as Record<string, Text> | undefined;
  if (!m) return undefined;
  const close = m[`${key}#close`];
  const v = close !== undefined && closeFn?.(npc) ? close : m[key];
  // 英語の時、その人の行にまだ訳が無ければ「行が無い」ことにして、訳のある口調の型の文へ回す
  if (v !== undefined && getLang() !== 'ja' && [v].flat().some((x) => lineIf(x) === undefined)) return undefined;
  return v;
};
/** 1 行だけ欲しい所（配列なら最初の行） */
export const personaOne = (npc: string, ns: keyof PersonaFile, key: string): string | undefined => {
  const v = personaText(npc, ns, key);
  return Array.isArray(v) ? v[0] : v;
};
