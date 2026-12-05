import { describe, expect, it } from 'vitest';
import { notices, unreadNotices } from '../src/core/bonds';
import { addInfo, learn } from '../src/core/state';
import { freshState } from './helpers';

describe('お知らせの整理（2026-11-30 本人「通知が多くて追いつけない」）', () => {
  it('自分で見かけた、自分に関わらない人の動きは、その日 1 件の「見かけたこと」にまとまり、未読の数に入らない', () => {
    const s = freshState(1);
    for (let i = 0; i < 12; i++) {
      const info = addInfo(s, { kind: i % 2 ? 'deal' : 'rumor', text: i < 10 ? `A と B が何か約束していた ${i % 3}` : 'C が D の個室に入っていった', truth: true, about: ['npc_02_kanzaki', 'npc_04_mido'], source: 'world', value: 1, tags: i % 2 ? ['deal'] : ['sighting'] });
      learn(s, 'hero', info.id, 'self', 1);
    }
    const seen = notices(s).filter((n) => n.kind === 'seen');
    expect(seen.length).toBe(1);
    expect(seen[0].lines!.reduce((a, l) => a + l.n, 0)).toBe(12);
    expect(seen[0].lines!.length).toBe(4);
    expect(unreadNotices(s).length).toBe(0);
  });
  it('人から聞いた情報・自分のことが書かれた情報は、1 件ずつ知らせる', () => {
    const s = freshState(2);
    const a = addInfo(s, { kind: 'rumor', text: '噂', truth: true, about: ['npc_02_kanzaki'], source: 'npc_04_mido', value: 1, tags: ['sighting'] });
    learn(s, 'hero', a.id, 'npc_04_mido', 0.5);
    const b = addInfo(s, { kind: 'rumor', text: '主人公が組んでいるという噂', truth: true, about: ['hero', 'npc_02_kanzaki'], source: 'npc_04_mido', value: 1, tags: ['alliance'] });
    learn(s, 'hero', b.id, 'npc_04_mido', 0.5);
    expect(unreadNotices(s).length).toBe(2);
    expect(notices(s).find((n) => n.infoId === b.id)?.mine).toBe(true);
    // 主人公が当事者の目撃（主人公の個室に入った・入られた）は、本人は知っているので知らせない（2026-12-05 本人）
    const c = addInfo(s, { kind: 'rumor', text: '主人公が見られていた', truth: true, about: ['hero', 'npc_02_kanzaki'], source: 'world', value: 1, tags: ['sighting'] });
    learn(s, 'hero', c.id, 'self', 1);
    expect(unreadNotices(s).length).toBe(2);
  });
});
