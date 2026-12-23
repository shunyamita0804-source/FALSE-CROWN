import { describe, expect, it } from 'vitest';
import { aliveIds, adjustRel, newGame } from '../src/core/state';
import { placeIn } from '../src/world/sim';
import { highlightsFor, tvOf, TV_DATA, type HighlightKind } from '../src/core/tvshow';
import { VIEWERS, flowFor, lettersFor } from '../src/core/tvViewers';
import { REACT_POOLS, reactLine } from '../src/npc/reactBubble';
import { POOL_IDS, type NpcId } from '../src/data/characters';
import type { GameState } from '../src/core/types';

/** 朝の番組の視聴者の声（core/tvViewers.ts）と頭の上の反応（npc/reactBubble.ts、react_lines.json）。2026-12-10 夜 本人の指摘 */
const CAST = ['npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido', 'npc_05_shiraishi', 'npc_06_kiryu', 'npc_09_asahina', 'npc_11_kisaragi', 'npc_16_yulia', 'npc_17_allen', 'npc_18_lance', 'npc_19_celine'];
function day2(seed: number): GameState {
  const s = newGame({ gender: 'm', name: '試験 太郎', seed, cast: CAST });
  s.day = 2;
  for (const id of aliveIds(s)) { s.actors[id].house = 'living'; placeIn(s, id, 'dining'); }
  return s;
}
const TOPICS = Object.keys(VIEWERS.letters);
const TYPES = ['fan', 'anti', 'theory', 'neta'] as const;

describe('視聴者のお便り', () => {
  it('どの話題にも 4 つの型がそろい、文は具体的な長さ（36 字以上）。使う差し込みは {a}{b}{hero}{game} だけ', () => {
    for (const t of TOPICS) for (const ty of TYPES) {
      const arr = VIEWERS.letters[t][ty];
      expect(arr?.length, `${t}.${ty}`).toBeGreaterThan(0);
      for (const x of arr) {
        expect(x.replace(/\{\w+\}/g, '名前').length, `${t}.${ty}: ${x}`).toBeGreaterThanOrEqual(36);
        for (const m of x.matchAll(/\{(\w+)\}/g)) expect(['a', 'b', 'hero', 'game']).toContain(m[1]);
      }
    }
  });
  it('名場面の種類はどれも、お便りの話題か流れるコメントを持つ', () => {
    for (const k of Object.keys(TV_DATA.highlights).filter((x) => x !== '_note') as HighlightKind[]) {
      expect(VIEWERS.flow[k]?.length ?? 0, k).toBeGreaterThan(0);
    }
  });
  it('前日の出来事（裏切り・告白）があれば、それを話題に 2〜3 通。型は同じ朝に重ならない', () => {
    const s = day2(5);
    const ids = aliveIds(s).filter((x) => x !== 'hero') as NpcId[];
    tvOf(s).conf[1] = [{ kind: 'trust', who: ids[0] }];
    s.facts.push({ t: 0, day: 1, phase: 'main', type: 'betrayal', actors: [ids[1], ids[2]], text: '' });
    const ls = lettersFor(s, highlightsFor(s));
    expect(ls.length).toBeGreaterThanOrEqual(2);
    expect(ls.length).toBeLessThanOrEqual(3);
    expect(ls[0].topic).toBe('betray');
    expect(ls[0].a).toBe(ids[1]);
    expect(new Set(ls.map((l) => l.type)).size).toBe(ls.length);
  });
  it('関係から話題を拾う（主人公に気のある人・仲の良い二人）', () => {
    const s = day2(8);
    const ids = aliveIds(s).filter((x) => x !== 'hero') as NpcId[];
    adjustRel(s, ids[3], ids[4], { like: 60 });
    adjustRel(s, ids[4], ids[3], { like: 60 });
    adjustRel(s, ids[5], 'hero', { like: 70 });
    const topics = new Set<string>();
    for (let d = 2; d < 12; d++) { s.day = d; for (const l of lettersFor(s, [{ kind: 'quiet' }])) topics.add(l.topic); }
    expect(topics.has('heroFond') || topics.has('pairClose')).toBe(true);
  });
  it('流れるコメントは 12 件以上。名場面の物が入る', () => {
    const s = day2(3);
    const f = flowFor(s, { kind: 'mainTop', a: 'npc_03_kurose', game: 'x' });
    expect(f.length).toBeGreaterThanOrEqual(12);
    expect(f.some((x) => VIEWERS.flow.mainTop.includes(x))).toBe(true);
  });
});

describe('頭の上の反応（人ごとの言い方）', () => {
  const fams = Object.keys((REACT_POOLS._common as Record<string, string[]>));
  const npcs = Object.keys(REACT_POOLS).filter((k) => !k.startsWith('_'));
  it('候補の全員に、番組で出る反応がある（無い族は共通の文へ落ちる）', () => {
    for (const id of POOL_IDS) for (const f of fams) expect(reactLine(f, id, { x: '太郎' }, '1'), `${id} ${f}`).not.toBe('');
  });
  it('番組を見る人は、自分の言い方をほぼ全部持っている（共通の文に頼らない）', () => {
    for (const id of npcs.filter((x) => !['npc_11_kisaragi', 'npc_19_celine'].includes(x))) {
      const own = REACT_POOLS[id] as Record<string, string[]>;
      for (const f of fams) expect(own[f]?.length ?? 0, `${id} ${f}`).toBeGreaterThanOrEqual(2);
    }
  });
  it('吹き出しは 1 行で短い（名前を入れて 18 字まで）。差し込みは {x} だけ', () => {
    for (const id of ['_common', ...npcs]) for (const [f, arr] of Object.entries(REACT_POOLS[id] as Record<string, string[]>)) for (const t of arr) {
      expect([...t.replace(/\{x\}/g, '太郎太郎')].length, `${id} ${f}: ${t}`).toBeLessThanOrEqual(18);
      for (const m of t.matchAll(/\{(\w+)\}/g)) expect(m[1]).toBe('x');
    }
  });
  it('一人称が人に合っている（俺：マイク・ダニー・フェリックス・アレン・ランス、ほかは俺・僕を使わない）', () => {
    for (const id of npcs) {
      const all = Object.values(REACT_POOLS[id] as Record<string, string[]>).flat().join('\n');
      if (['npc_06_kiryu', 'npc_07_tachibana', 'npc_10_kujo', 'npc_17_allen', 'npc_18_lance', 'npc_25_rex', 'npc_23_sebastian'].includes(id)) expect(all, id).not.toMatch(/僕/);
      else if (id === 'npc_24_watt') expect(all, id).not.toMatch(/俺|私/); // ワットは僕（2026-12-17）
      else expect(all, id).not.toMatch(/俺|僕/);
    }
  });
  it('人によって言い方が違う', () => {
    const xs = new Set(npcs.map((id) => reactLine('tv.rankFirst', id, {}, '1')));
    expect(xs.size).toBeGreaterThanOrEqual(npcs.length - 1);
  });
});
