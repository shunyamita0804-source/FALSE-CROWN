/**
 * クラウン・カンパニーの、台詞の頭の一言（競技中は一言集だけ。docs/comp.md「声」）。
 * 台詞の文に合う録音だけを鳴らし、合う物が無ければ無音（選び方は audio/hkFit.ts）。
 * comp_*（賛成・反対・命ごいなど）は、録って voice_lines.json に載ると、そのまま候補に入る。
 */
import { playFit, stopVoice } from '../../../audio/voice';
import type { CompPerson } from '../../../matches/comp_rule';
import { LIVE, keyOf } from './ctx';
import { feelKey } from './voicekeys';

/** 直前に話した人（地の文の後は null）。別の人の言葉を受けた時だけ、相づちや言い返しの声を使ってよい */
let prev: string | null = null;
/** 話の相手が替わった・主人公が答えを選んだ時に呼ぶ */
export const heard = (who: string | null): void => { prev = who; };

/** p の台詞の箱を1つ出した時に呼ぶ。同じ人が続けて話す2文目からは、出だしや返事の言葉が合う声だけ（笑い声やため息を文ごとに重ねない）。text は1文 */
export function speak(p: CompPerson | null | undefined, text: string, ex?: string): void {
  stopVoice(); // 前の箱の声を、次の人の台詞に重ねない
  const by = prev;
  prev = p?.who ?? null;
  if (!p || p.me) return;
  playFit(p.who, { text: text.replace(/<[^>]*>/g, ''), expr: ex, reply: by !== null && by !== p.who, strict: by === p.who || !feelKey(keyOf(text), ex), comp: true, gender: LIVE.gender });
}
