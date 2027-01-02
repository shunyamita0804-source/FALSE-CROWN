// オブザーバーの放送の声（data/host_voice.json）が、画面に出る文から引けるか
import { describe, expect, it, vi } from 'vitest';
vi.mock('virtual:asset-list', async () => {
  const { readdirSync } = await import('node:fs');
  return { default: (readdirSync('public/assets', { recursive: true }) as string[]).map((p) => p.replace(/\\/g, '/')) };
});
import { existsSync, readFileSync } from 'node:fs';
import { hostClip } from '../src/audio/hostVoice';
import { POOL_IDS, NPC_BY_ID } from '../src/data/characters';
import table from '../src/data/host_voice.json';

const shownOut = (name: string) => `本日の脱落者は${name}です。`;
describe('オブザーバーの放送の声', () => {
  it('表の音源が全部ある', () => {
    expect(Object.values(table.lines).filter((c) => !existsSync(`public/assets/${table.dir}/${c.file}`))).toEqual([]);
  });
  it('脱落の発表は、今の候補の全員に、別々の声が鳴る', () => {
    expect(readFileSync('src/data/story_events.json', 'utf8')).toContain('本日の脱落者は');
    const url = POOL_IDS.map((id) => [id, hostClip(shownOut(NPC_BY_ID[id].short))?.url]);
    const none = url.filter(([, u]) => !u).map(([id]) => id);
    expect(none).toEqual([]);
    expect(new Set(url.map(([, u]) => u)).size).toBe(POOL_IDS.length);
  });
});
