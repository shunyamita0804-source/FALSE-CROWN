import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/audio/audio', () => ({ Sound: { voice: () => undefined, stopVoice: () => undefined } }));
vi.mock('../src/assets/registry', () => ({ availableAssets: () => ['audio/voice/npc_18_lance/lines/test_alt.mp3', 'audio/voice/npc_18_lance/lines/test_orig.mp3'] }));

import lineTable from '../src/data/voice_lines.json';
import { setHeroGenderSource } from '../src/data/characters';
import { lineClip } from '../src/audio/voice';

const ORIG = 'おやすみ〜。夢に俺、出てきてもいいよ。';
const ALT = 'おやすみ〜。明日の朝、寝ぐせチェックしたげるね。';
const lines = (lineTable as unknown as { characters: Record<string, { lines: Record<string, { file: string; gain: number }> }> }).characters.npc_18_lance.lines;

afterEach(() => setHeroGenderSource(() => undefined));

/** 12-17：主人公の性別で差し替えた個室の夜の台詞は、差し替えた文の声を録れば鳴る（元の文の声は鳴らさない） */
describe('性別で差し替えた台詞の声', () => {
  it('男の主人公：差し替えた文の声が録ってあればそれ、無ければ無音（元の文の声は鳴らさない）', () => {
    const keep = { orig: lines[ORIG], alt: lines[ALT] };
    lines[ORIG] = { file: 'test_orig.mp3', gain: 1 };
    setHeroGenderSource(() => 'm');
    delete lines[ALT];
    expect(lineClip('npc_18_lance', ORIG)).toBeNull();
    lines[ALT] = { file: 'test_alt.mp3', gain: 1 };
    expect(lineClip('npc_18_lance', ORIG)?.url).toContain('test_alt.mp3');
    // 女の主人公には差し替えが無いので、元の文の声
    setHeroGenderSource(() => 'f');
    expect(lineClip('npc_18_lance', ORIG)?.url).toContain('test_orig.mp3');
    if (keep.orig) lines[ORIG] = keep.orig; else delete lines[ORIG];
    if (keep.alt) lines[ALT] = keep.alt; else delete lines[ALT];
  });
});
