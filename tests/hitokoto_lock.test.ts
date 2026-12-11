import { existsSync } from 'fs';
import { describe, expect, it } from 'vitest';
import voiceLines from '../src/data/voice_lines.json';
import hk from '../src/data/hitokoto.json';

// 一言集は「録った時の文」を voice_lines.json の hitokoto.<鍵>.t に残す。
// 一言集（data/hitokoto.json）の文を変えたら、録り直すか録音を外すまでここで止まる。
const H = (hk as unknown as { characters: Record<string, Record<string, { t: string }>> }).characters;
const VL = (voiceLines as unknown as { characters: Record<string, { hitokoto?: Record<string, { file: string; gain: number; t?: string }> }> }).characters;

describe('一言集の録音', () => {
  it('録った一言は、字幕の文が録った時のままで、音源がある', () => {
    for (const [id, c] of Object.entries(VL)) {
      for (const [k, e] of Object.entries(c.hitokoto ?? {})) {
        expect(H[id]?.[k], `${id} ${k} は一言集にない`).toBeTruthy();
        expect(e.t, `${id} ${k} に録った文がない`).toBeTruthy();
        expect(H[id][k].t, `${id} ${k}`).toBe(e.t);
        expect(e.gain, `${id} ${k}`).toBeGreaterThan(0);
        expect(existsSync(`public/assets/audio/voice/${id}/${e.file}`), `${id} ${e.file}`).toBe(true);
      }
    }
  });
});
