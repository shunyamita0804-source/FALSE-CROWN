/**
 * 出来事の後、その人に最初に話しかけた時の一言（2026-12-23 本人「普通に話しかけると何事もなかったみたいになることが現在でも多々ある。
 * 最初のセリフに、例えばセリーヌなら『ふふ、いくじなし♡』みたいな入り方。あとは普通に戻る」）。
 *
 * 使い方：出来事の選択が決まった所で noteAfter を呼ぶだけ。出すのは ui/talk.ts（あいさつの代わりに 1 文。その後はふつうのコマンド）。
 * - light（軽い）：1 回だけ。翌日まで。
 * - awkward（気まずい）：1 回だけ。2 日後まで。
 * - heavy（重い）：1 日 1 回、3 日間。lines を順に出し、尽きたら終わり（同じ文をくり返さない）。
 * 新しい出来事が起きたら新しい方を優先する。重い出来事の途中に軽い出来事が来た時だけ、軽い方を出した後に重い方へ戻る。
 */
import { clockMinutes } from './clock';
import type { GameState } from './types';
import type { CharId, NpcId } from '../data/characters';

export type AfterTone = 'light' | 'awkward' | 'heavy';
/** 台詞と表情。台詞は日本語の元の文（{you}・{player} などは出す時に埋める。英語は lineText） */
export type AfterText = [text: string, expr?: string];

export interface AfterLine {
  id: string;
  tone: AfterTone;
  day: number;
  lines: AfterText[];
  /** 出した回数と、最後に出した日 */
  used: number;
  shownDay?: number;
  /** 起きた時刻（分）。その日のうちに出す時の言い方に使う（古いセーブには無い） */
  at?: number;
  /** 主人公がこの一言を聞いた後に、ほかの人が切り出す一言（水漏れの夜：漏れた話を聞いてから、漏らした人が認める。core/leakNight.ts） */
  next?: { npc: CharId; id: string; tone: AfterTone; lines: AfterText[] };
  /** この後に戻る、続きの重い出来事 */
  under?: AfterLine;
}

/** 残しておく日数（起きた日を 0 として、この日まで） */
export const AFTER_DAYS: Record<AfterTone, number> = { light: 1, awkward: 2, heavy: 2 };

export function noteAfter(s: GameState, npc: CharId, a: { id: string; tone: AfterTone; lines: AfterText[]; next?: AfterLine['next'] }): void {
  const lines = a.lines.filter((x) => x[0]?.trim());
  if (npc === 'hero' || !s.actors[npc] || !lines.length) return;
  const box = (s.afterLines ??= {});
  const prev = openLine(s, npc);
  const next: AfterLine = { id: a.id, tone: a.tone, day: s.day, lines, used: 0, at: clockMinutes(s), ...(a.next ? { next: a.next } : {}) };
  if (a.tone === 'light' && prev?.tone === 'heavy') next.under = prev;
  else if (a.tone === 'light' && prev?.under) next.under = prev.under;
  box[npc as NpcId] = next;
}

const alive = (s: GameState, x: AfterLine): boolean =>
  s.day - x.day <= AFTER_DAYS[x.tone] && x.used < (x.tone === 'heavy' ? x.lines.length : 1);

/** まだ生きている分（期限切れ・出し終えた分は捨てる） */
function openLine(s: GameState, npc: CharId): AfterLine | undefined {
  const box = s.afterLines;
  let x = box?.[npc as NpcId];
  while (x && !alive(s, x)) x = x.under;
  if (box) { if (x) box[npc as NpcId] = x; else delete box[npc as NpcId]; }
  return x;
}

/**
 * 「この前」「先日」で始まる一言を、その日のうちに出す時の言い方（気持ちを伝えた 14 分後に「先日の件なら、忘れてはおらんよ」、
 * 組む約束の 20 分後に「この前の話、本気だからな」と言っていた。2026-12-25 通し）。2 時間までは「さっき」、その後は「今日」
 */
const SOON = 120;
export function sameDayWords(text: string, minutes: number): string {
  const soon = minutes <= SOON;
  // 言いよどみ（「こ、この前は」）は、言い替えた言葉の頭の字に合わせる
  const now = soon ? 'さ、さっき' : 'き、今日';
  return text.replace(/こ、この前/g, now).replace(/先日/g, soon ? '先ほど' : '今日').replace(/この前/g, soon ? 'さっき' : '今日');
}

/** 今日この人に話しかけた時に出す一言があるか（重い出来事は 1 日 1 回） */
export function afterDue(s: GameState, npc: CharId): AfterLine | undefined {
  const x = openLine(s, npc);
  return x && x.shownDay !== s.day ? x : undefined;
}

/** 一言を取り出す（出したことにする） */
export function takeAfter(s: GameState, npc: CharId): { text: string; expr: string; tone: AfterTone; id: string; sameDay?: number } | null {
  const x = afterDue(s, npc);
  if (!x) return null;
  const [text, expr = 'normal'] = x.lines[Math.min(x.used, x.lines.length - 1)];
  x.used++;
  x.shownDay = s.day;
  openLine(s, npc);
  if (x.next) noteAfter(s, x.next.npc, x.next);
  return { text, expr, tone: x.tone, id: x.id, ...(x.day === s.day ? { sameDay: Math.max(0, clockMinutes(s) - (x.at ?? 0)) } : {}) };
}
