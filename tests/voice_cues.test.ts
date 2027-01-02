import { describe, expect, it, vi } from 'vitest';
import announcer from '../src/data/announcer.json';
import cueTable from '../src/data/voice_cues.json';
import tut from '../src/data/tutorial_voice.json';
import host from '../src/data/host_voice.json';
import voice from '../src/data/voice.json';
import lines from '../src/data/voice_lines.json';
import { existsSync } from 'node:fs';
import { partTimes, sentenceTimes } from '../src/audio/voiceCue';
import { splitSentences } from '../src/ui/lineSeq';
import { readStarts, sentenceAt, subSentences } from '../src/ui/subSentences';

// lineSeq は音と画面の部品を読む（ここで使うのは文の分け方だけ）
vi.mock('../src/audio/audio', () => ({ Sound: {} }));
vi.mock('../src/ui/dom', () => ({ h: () => null }));

const CUES = (cueTable as unknown as { cues: Record<string, number[]> }).cues;
type C = { file: string; text: string };
const all: { path: string; text: string; split: (x: string) => string[] }[] = [];
for (const c of Object.values(announcer.lines as Record<string, C>)) all.push({ path: `${announcer.dir}/${c.file}`, text: c.text, split: splitSentences });
for (const [text, c] of Object.entries(host.lines as Record<string, { file: string }>)) all.push({ path: `${host.dir}/${c.file}`, text, split: splitSentences });
for (const m of Object.values(tut.matches as unknown as Record<string, { dir: string; steps: Record<string, C> }>)) for (const c of Object.values(m.steps)) all.push({ path: `${m.dir}/${c.file}`, text: c.text, split: subSentences });
for (const p of Object.values(voice.characters as unknown as Record<string, { dir: string; clips: Record<string, C>; extra?: Record<string, C> }>)) for (const c of [...Object.values(p.clips), ...Object.values(p.extra ?? {})]) all.push({ path: `${p.dir}/${c.file}`, text: c.text, split: splitSentences });
for (const p of Object.values(lines.characters as unknown as Record<string, { dir: string; lines?: Record<string, C> }>)) for (const [text, c] of Object.entries(p.lines ?? {})) all.push({ path: `${p.dir}/${c.file}`, text, split: splitSentences });

describe('声の文の切れ目（2026-12-22 本人：字幕が声より先に替わる・タップしても声が前の文のまま）', () => {
  it('2 文以上の声は、文の数と合う秒の表がある（声や文を変えたら scripts/voice/build_cues.py で作り直す）', () => {
    const bad = all.filter((x) => existsSync(`public/assets/${x.path}`) && x.split(x.text).length > 1 && CUES[x.path]?.length !== x.split(x.text).length - 1);
    expect(bad.map((x) => `${x.path} ${x.text}`)).toEqual([]);
  });
  it('秒は前から順に並ぶ', () => {
    for (const [k, v] of Object.entries(CUES)) for (let i = 0; i < v.length; i++) expect(v[i], k).toBeGreaterThanOrEqual(i ? v[i - 1] : 0);
  });
  it('表の秒を使い、まとめて出す文はその頭の秒になる', () => {
    const key = 'audio/voice/host_observer/01_opening.mp3';
    expect(CUES[key]).toBeUndefined();
    const url = `/FALSE-CROWN/assets/${Object.keys(CUES).find((k) => CUES[k].length === 2)}`;
    const cue = CUES[url.replace('/FALSE-CROWN/assets/', '')];
    expect(sentenceTimes(url, ['あ。', 'い。', 'う。'])).toEqual([0, ...cue]);
    expect(partTimes(url, ['あ。い。', 'う。'], splitSentences)).toEqual([0, cue[1]]);
  });
  it('表に無い声・文の数が合わない時は、文字数の割合で見積もる', () => {
    expect(sentenceTimes('/assets/none.mp3', ['ああああ。', 'いいいい。'], 4)).toEqual([0, 2]);
  });
  it('声の無い説明は、短い文でも読む時間を取る', () => {
    const text = 'はい。これはとても長い文なので、読むのに時間がかかります。';
    expect(readStarts(text)[1]).toBeGreaterThan(3 / text.length);
    expect(sentenceAt(text, 0.99, [0, 0.995])).toBe('はい。');
  });
});
