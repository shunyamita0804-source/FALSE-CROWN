import { readdirSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/audio/audio', () => ({ Sound: { voice: () => undefined, stopVoice: () => undefined, se: () => undefined, bgm: () => undefined } }));
vi.mock('../src/assets/registry', () => {
  const list = (readdirSync('public/assets', { recursive: true }) as string[]).map((p) => p.replace(/\\/g, '/'));
  return { availableAssets: () => list };
});
import fame from '../src/data/fame.json';
import jobs from '../src/data/job_reactions.json';
import { fitHitokoto } from '../src/audio/hkFit';
import { fitClips, lineClip } from '../src/audio/voice';
import { isFullVoice } from '../src/audio/voiceScope';

// 2026-12-25 本人「えへへまでしかボイスが鳴ってない」（自己紹介の後のモニカの返し）。D-3264
interface Line { by: string; text: string; e?: string; v?: string }
const F = fame as unknown as {
  reactions: Record<string, { by: string; text: string; e?: string; reply?: string; re?: string; off?: boolean }[]>;
  generic: Record<string, Record<string, string>>;
  scenes: Record<string, { steps: { lines: Record<string, { text: string; e?: string; v?: string }> }[] }>;
};
const JOBS = (jobs as unknown as { intro: Record<string, Line[]> }).intro;
const all: Line[] = [
  ...Object.entries(F.reactions).flatMap(([who, rs]) => rs.filter((r) => !r.off).flatMap((r) => [{ by: r.by, text: r.text, e: r.e }, ...(r.reply ? [{ by: who, text: r.reply, e: r.re }] : [])])),
  ...Object.values(F.generic).flatMap((g) => Object.entries(g).map(([by, text]) => ({ by, text }))),
  ...Object.entries(F.scenes).flatMap(([who, sc]) => sc.steps.flatMap((st) => Object.entries(st.lines).map(([by, l]) => ({ by: by === '$subject' ? who : by, ...l })))),
  ...Object.values(JOBS).flat(),
];
const bare = (x: string) => x.replace(/[…、。！？!?〜~ー・\sっッ♡♪]/g, '');

describe('自己紹介の反応の声', () => {
  it('モニカとレックスの返しは、台詞の最後まで録音で鳴る', () => {
    for (const id of ['npc_26_monica', 'npc_25_rex']) {
      const l = F.scenes[id].steps.map((st) => st.lines.$subject).find(Boolean)!;
      expect(lineClip(id, l.text), `${id} ${l.text}`).not.toBeNull();
    }
  });
  it('自己紹介の反応と返しは、名前の入る文と無言のほかは全部が録音で鳴る（2027-01-02 の収録）', () => {
    const OUT = ['npc_08_dojima', 'npc_12_kuze'];      // もう大会に出ない人
    expect(all.filter((l) => !l.v && !OUT.includes(l.by) && !l.text.includes('{who}') && bare(l.text) && l.by !== 'hero' && !lineClip(l.by, l.text)).map((l) => `${l.by}「${l.text}」`)).toEqual([]);
  });
  // 今は全部録音があるので、録音が無かった時の選び方を全部の台詞で確かめる（文を直して録り直すまでの間に使われる）
  it('録音の無い反応に、出だしだけを読む声を重ねない', () => {
    let n = 0;
    for (const l of all) {
      if (l.v || l.by === 'hero') continue;
      for (const gender of ['m', 'f'] as const) {
        const clips = fitClips(l.by, 'n', gender);
        const fit = fitHitokoto({ text: l.text, expr: l.e, reply: true, wordless: true }, clips);
        for (const c of fit?.codes ?? []) {
          n++;
          const said = bare(clips.find((x) => x.code === c)!.text);
          expect(fit!.why, `${l.by}「${l.text}」`).toBe('feel');
          expect(bare(l.text).startsWith(said), `${l.by}「${l.text}」に「${said}」`).toBe(false);
        }
      }
    }
    expect(n).toBeGreaterThan(0);
  });
  it('主人公の職業への反応も、録れば全文の声で鳴る範囲に入っている', () => {
    for (const l of Object.values(JOBS).flat()) expect(isFullVoice(l.text), l.text).toBe(true);
  });
});
