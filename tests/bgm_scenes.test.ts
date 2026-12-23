import { existsSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import table from '../src/data/bgm.json';

const DIR = 'public/assets/audio/bgm';
const scenes = Object.entries(table.scenes as Record<string, { file: string; title: string; by: string; gain?: number }>);
const credits = table.credits as Record<string, { pages?: Record<string, string> }>;

describe('BGM の表', () => {
  it('場面の音源が全部あり、表に無い音源が残っていない', () => {
    const used = new Set(scenes.map(([, s]) => s.file).filter(Boolean));
    expect([...used].filter((f) => !existsSync(`${DIR}/${f}`))).toEqual([]);
    expect(readdirSync(DIR).filter((f) => /\.(mp3|m4a|ogg)$/.test(f) && !used.has(f))).toEqual([]);
  });

  it('DAY9〜DAY11 と結末の曲は、配布元・出典ページ・音量の倍率がそろっている', () => {
    const ids = ['match_pk', 'match_fort', 'match_fin_hb', 'match_fin_mon', 'match_fin_rush', 'end_award', 'end_leave', 'end_future', 'end_lover', 'end_loss', 'end_bitter', 'end_bad'];
    const byId = new Map(scenes);
    for (const id of ids) {
      const s = byId.get(id);
      expect(s?.file, id).toBeTruthy();
      expect(credits[s!.by]?.pages?.[s!.title], `${id} の出典`).toMatch(/^https:\/\//);
      expect(s!.gain, `${id} の倍率`).toBeGreaterThan(0);
    }
    expect(new Set(ids.map((id) => byId.get(id)!.file)).size, '同じ曲を2つの場面に使わない').toBe(ids.length);
  });
});
