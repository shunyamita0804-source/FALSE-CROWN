/** 台詞の場面と汎用ボイスの分類の対応（画面や音声の再生に依存しない部分） */
import table from '../data/voice.json';

/** 場面専用の追加ボイス（持っているキャラクターだけ）。自己紹介、勝利、敗北、脱落の確定、裏切りに気づいた時、開会式の合いの手、相手から話しかける時の呼びかけ（callout） */
// intro_reply・intro_reply2：自己紹介の後の決まった掛け合い（data/fame.json の scenes の v。2026-12-02 ロザリー・ヘレナ）
export type ExtraVoice = 'introduction' | 'victory' | 'defeat' | 'elimination' | 'betrayal' | 'ceremony' | 'callout' | 'intro_reply' | 'intro_reply2';
export type VoiceCategory = 'greeting' | 'hello' | 'understand' | 'accept' | 'refuse' | 'thinking' | 'surprise' | 'happy' | 'disappointed' | 'thanks';
const LINES = (table as unknown as { lines: Record<string, VoiceCategory> }).lines;

/** 台詞の場面キーから分類を引く。挨拶は時間帯と、どちらが話しかけたかで決める */
export function categoryForLine(key: string, ctx: { hour?: number; heroStarted?: boolean } = {}): VoiceCategory | null {
  if (key === 'greeting') {
    if (!ctx.heroStarted) return null;
    return ctx.hour !== undefined && ctx.hour < 10 ? 'greeting' : 'hello';
  }
  return LINES[key] ?? null;
}

