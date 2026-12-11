import { beforeEach, describe, expect, it, vi } from 'vitest';

// 本物の音は鳴らさず、鳴らした音源だけ記録する
const played: string[] = [];
vi.mock('../src/audio/audio', () => ({ Sound: { voice: (url: string) => played.push(url), stopVoice: () => undefined } }));
vi.mock('../src/assets/registry', () => ({
  availableAssets: () => ['audio/voice/npc_06_kiryu/02_hello.mp3', 'audio/voice/npc_06_kiryu/lines/100.mp3'],
}));

import lineTable from '../src/data/voice_lines.json';
import { playLineVoice, playVoice, resetVoiceHistory } from '../src/audio/voice';

const AGAIN = 'また来たのか。いいぜ、何回でも。';
const K = (lineTable as unknown as { characters: Record<string, { dir: string; lines: Record<string, { file: string }> }> }).characters.npc_06_kiryu;

/**
 * 12-10 本人「マイクに続けて話しかけると、同じ字幕なのに声が出ない。最初の一言・あいさつは必ず出して」。
 * 原因は同じ声を 9 秒続けて鳴らさない間引き。会話の最初の一言は force で毎回鳴らす。ほかの台詞の間引きはそのまま
 */
describe('会話の最初のあいさつの声は毎回鳴る', () => {
  beforeEach(() => {
    played.length = 0;
    resetVoiceHistory();
  });

  it('マイクの仲良し段の「また来たのか」は 100.mp3（上のモックの前提）', () => {
    expect(`${K.dir}/${K.lines[AGAIN].file}`).toBe('audio/voice/npc_06_kiryu/lines/100.mp3');
  });

  it('間引きのままだと、続けて話しかけた 2 回目は鳴らない（今までの不具合の再現）', () => {
    // 会話の入口と出口は talk.ts が any（フルボイスの範囲に関係なく）で鳴らす
    expect(playLineVoice('npc_06_kiryu', AGAIN, 1000, { any: true })).toBe(true);
    expect(playLineVoice('npc_06_kiryu', AGAIN, 3000, { any: true })).toBe(false);
    expect(played.length).toBe(1);
  });

  it('force なら、続けて何回話しかけても毎回鳴る（台詞ごとの声・汎用の声とも）', () => {
    for (const now of [1000, 1300, 2000, 4000]) expect(playLineVoice('npc_06_kiryu', AGAIN, now, { force: true, any: true })).toBe(true);
    for (const now of [5000, 5200, 6000]) expect(playVoice('npc_06_kiryu', 'hello', now, { force: true })).toBe(true);
    expect(played.length).toBe(7);
  });

  it('force で鳴らした直後も、ほかの台詞の間引きは効く（うるさくならない）', () => {
    expect(playVoice('npc_06_kiryu', 'hello', 1000, { force: true })).toBe(true);
    expect(playVoice('npc_06_kiryu', 'hello', 1300)).toBe(false);
  });
});
