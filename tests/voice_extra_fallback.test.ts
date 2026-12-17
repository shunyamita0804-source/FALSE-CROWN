import { beforeEach, describe, expect, it, vi } from 'vitest';

// 本物の音は鳴らさず、鳴らした音源だけ記録する
const played: string[] = [];
vi.mock('../src/audio/audio', () => ({ Sound: { voice: (url: string) => played.push(url), stopVoice: () => undefined } }));

import lineTable from '../src/data/voice_lines.json';
import voiceTable from '../src/data/voice.json';

type Hk = Record<string, { file: string }>;
const LT = (lineTable as unknown as { characters: Record<string, { hitokoto?: Hk }> }).characters;
const VT = (voiceTable as unknown as { characters: Record<string, { dir: string; extra?: Record<string, { file: string }> }> }).characters;
const NEW3 = ['npc_24_watt', 'npc_25_rex', 'npc_26_monica'];
vi.mock('../src/assets/registry', async () => {
  const lt = (await import('../src/data/voice_lines.json')).default as unknown as { characters: Record<string, { hitokoto?: Hk }> };
  const vt = (await import('../src/data/voice.json')).default as unknown as { characters: Record<string, { dir: string; extra?: Record<string, { file: string }> }> };
  const files: string[] = [];
  for (const id of ['npc_24_watt', 'npc_25_rex', 'npc_26_monica']) for (const c of Object.values(lt.characters[id].hitokoto ?? {})) files.push(`audio/voice/${id}/${c.file}`);
  files.push(`${vt.characters.npc_06_kiryu.dir}/${vt.characters.npc_06_kiryu.extra!.victory.file}`);
  return { availableAssets: () => files };
});

import { playVoice, resetVoiceHistory } from '../src/audio/voice';

/** 12-17：ワット・レックス・モニカは勝ち・負け・裏切りの声を録っていないので、一言集の同じ気持ちの声で鳴らす */
describe('勝ち・負け・裏切りの声が無い人は一言集で代わりに鳴らす', () => {
  beforeEach(() => {
    played.length = 0;
    resetVoiceHistory();
  });

  it('新しい3人は勝ち・負け・裏切りの専用の声を持っていない（この直しの前提）', () => {
    for (const id of NEW3) for (const k of ['victory', 'defeat', 'betrayal']) expect(VT[id].extra?.[k], `${id} ${k}`).toBeUndefined();
  });

  it('新しい3人の順位発表と裏切りで、一言集の声が鳴る', () => {
    let now = 1000;
    for (const id of NEW3) {
      expect(LT[id].hitokoto, id).toBeTruthy();
      for (const k of ['victory', 'defeat', 'betrayal'] as const) {
        now += 20000;
        expect(playVoice(id, k, now), `${id} ${k}`).toBe(true);
        expect(played.at(-1)).toContain(`audio/voice/${id}/hitokoto/`);
      }
    }
  });

  it('専用の声を持っている人は、今までどおりその声', () => {
    expect(playVoice('npc_06_kiryu', 'victory', 1000)).toBe(true);
    expect(played.at(-1)).toContain(VT.npc_06_kiryu.extra!.victory.file);
  });
});
