import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/audio/audio', () => ({ Sound: { voice: () => undefined, stopVoice: () => undefined } }));
vi.mock('../src/assets/registry', async () => {
  const { readdirSync } = await import('node:fs');
  const list = (readdirSync('public/assets', { recursive: true }) as string[]).map((p) => p.replace(/\\/g, '/'));
  return { availableAssets: () => list };
});
import { lineClip } from '../src/audio/voice';
import { hostClip } from '../src/audio/hostVoice';
import mates from '../src/data/ending_mates.json';
import trueEnd from '../src/data/ending_true.json';
import voiceLines from '../src/data/voice_lines.json';

/** エンディングとトゥルーエンドの台詞は、録ってあれば声が鳴る（2027-01-02 本人） */
describe('エンディングの声', () => {
  const C = (voiceLines as unknown as { characters: Record<string, { lines?: Record<string, unknown> }> }).characters;
  const texts = new Set<string>();
  const eat = (o: unknown): void => { if (typeof o === 'string') texts.add(o); else if (o && typeof o === 'object') Object.values(o).forEach(eat); };
  eat(mates); eat(trueEnd);
  it('録音のある結末の台詞は、全部鳴る', () => {
    let n = 0;
    for (const [id, c] of Object.entries(C)) for (const t of Object.keys(c.lines ?? {})) if (texts.has(t)) { n++; expect(lineClip(id, t), `${id} ${t}`).not.toBeNull(); }
    expect(n).toBeGreaterThan(20);
  });
  it('オブザーバーの結末の台詞も鳴る', () => {
    for (const t of ['十五年前の物だ。', 'お待ちしておりました、ユウ様。', '王冠を取った夜に、また会おう。']) expect(hostClip(t), t).not.toBeNull();
  });
});
