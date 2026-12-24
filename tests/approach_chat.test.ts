import { describe, expect, it } from 'vitest';
import { phaseDuration, CLOCK } from '../src/core/clock';
import { aliveNpcs } from '../src/core/state';
import { tickNpcs } from '../src/npc/brain';
import { placeIn } from '../src/world/sim';
import { APPROACH, CHAT_DATA, chatHazard, dailyCap, npcGap, firstPerson, heroSighting, noteTalkClosed, pickTopic, reactOf, sociability } from '../src/core/approachChat';
import { addFriend, friendOf } from '../src/core/friendship';
import { addInfo, learn } from '../src/core/state';
import type { NpcId } from '../src/data/characters';
import type { GameState } from '../src/core/types';
import { freshState } from './helpers';

/**
 * NPC から話しかけてくる雑談（2026-12-05 本人「頻度を個性別に、少し上げて、友好度が高い人ほど話しかけてくる。会話の中身も増やす」）。
 * 頻度は性格と友好度で変わり、上限（1 人 1 日・同じ人の間・館全体の間・話し終えた後の一息）でうるさくならない。
 */
const NPCS = Object.keys(CHAT_DATA.npcs) as NpcId[];
const LEON = 'npc_02_kanzaki' as NpcId;
const DANNY = 'npc_07_tachibana' as NpcId;

/** DAY2 の午後（自由時間）、全員リビングに集めて、主人公は動かずに待つ */
function afternoon(seed: number, friend: Partial<Record<NpcId, number>> = {}): GameState {
  const s = freshState(seed);
  s.day = 2;
  s.phase = 'house';
  s.phaseLeft = phaseDuration('house') * 0.9;
  for (const id of aliveNpcs(s)) { s.actors[id].house = 'living'; placeIn(s, id, 'dining'); }
  s.actors.hero.house = 'living';
  placeIn(s, 'hero', 'dining');
  for (const [id, v] of Object.entries(friend)) addFriend(s, 'hero', id as NpcId, v - friendOf(s, id as NpcId));
  return s;
}

/** 実時間 ms だけ進めて、雑談の話しかけを数える（話しかけられたら、会話を閉じた扱い） */
function run(s: GameState, ms: number) {
  const hits: { npc: NpcId; t: number }[] = [];
  for (let t = 0; t < ms; t += 100) {
    s.simTime += 100;
    for (const e of tickNpcs(s, 100, false)) if (e.type === 'approach' && e.chat) { hits.push({ npc: e.npc as NpcId, t: s.simTime }); noteTalkClosed(s); }
  }
  return hits;
}

describe('話しかけてくる頻度', () => {
  it('話しかけやすさは性格で違う（ダニー・エミリーは高く、レオン・ヴィクター・ヘレナは低い）', () => {
    expect(sociability(DANNY)).toBeGreaterThan(0.8);
    expect(sociability('npc_09_asahina' as NpcId)).toBeGreaterThan(0.6);
    expect(sociability(LEON)).toBeLessThan(0.2);
    expect(sociability('npc_08_dojima' as NpcId)).toBeLessThan(0.4);
  });

  it('友好度が高いほど、1 日の上限が増える（4 まで）', () => {
    const s = afternoon(1);
    const low = dailyCap(s, LEON);
    addFriend(s, 'hero', LEON, 80);
    expect(dailyCap(s, LEON)).toBeGreaterThan(low);
    for (const id of NPCS) expect(dailyCap(s, id)).toBeLessThanOrEqual(APPROACH.maxPerDay);
  });

  it('午後の 8 分で何人か話しかけてくる。次の人までは 45 秒以上あき、1 人 1 日の上限を超えない', () => {
    let total = 0;
    for (const seed of [1, 2, 3]) {
      const s = afternoon(seed);
      const hits = run(s, 8 * 60_000);
      total += hits.length;
      for (let i = 1; i < hits.length; i++) expect(hits[i].t - hits[i - 1].t).toBeGreaterThanOrEqual(APPROACH.globalGap);
      const per: Record<string, number> = {};
      for (const h of hits) per[h.npc] = (per[h.npc] ?? 0) + 1;
      for (const [id, n] of Object.entries(per)) expect(n).toBeLessThanOrEqual(dailyCap(s, id as NpcId));
    }
    // 8 分（ゲーム内 約 2.8 時間）で 1 回も来ないことはない。多くても 8 分に 10 回（45 秒あき＋一息）
    expect(total / 3).toBeGreaterThanOrEqual(2);
    expect(total / 3).toBeLessThanOrEqual(10);
  });

  it('仲の良い人ほどよく来る（同じ人で友好度だけ変える：1 日の上限・来る間隔・思い立ちやすさ）', () => {
    const lo = afternoon(4, { [DANNY]: 10 });
    const hi = afternoon(4, { [DANNY]: 75 });
    expect(dailyCap(hi, DANNY)).toBeGreaterThan(dailyCap(lo, DANNY));
    expect(npcGap(hi, DANNY)).toBeLessThan(npcGap(lo, DANNY));
    expect(chatHazard(hi, DANNY, 100)).toBeGreaterThan(chatHazard(lo, DANNY, 100));
    // 性格の差：同じ友好度なら、話し好きのダニーは無口なレオンより来やすい
    expect(chatHazard(lo, DANNY, 100)).toBeGreaterThan(chatHazard(lo, LEON, 100));
  });

  it('主人公が歩いている間は声をかけない', () => {
    const s = afternoon(8);
    const hero = s.actors.hero;
    let n = 0;
    for (let t = 0; t < 4 * 60_000; t += 100) {
      s.simTime += 100;
      hero.step = { x: hero.pos.x, y: hero.pos.y, p: 0 };
      for (const e of tickNpcs(s, 100, false)) if (e.type === 'approach' && e.chat) n++;
    }
    expect(n).toBe(0);
  });

  it('消灯の 40 分前からは来ない', () => {
    const s = afternoon(9);
    s.phase = 'night';
    s.phaseLeft = 30 * 1000; // 23:30
    expect(CLOCK.curfew).toBe(24 * 60);
    expect(run(s, 60_000).length).toBe(0);
  });
});

describe('話題', () => {
  it('台本のある 18 人（2026-12-09 追加の 5 人、2026-12-17 ワットを足した。外したヴィクター・アルバートの台本も残す）全員に、全部の種類の話題がそろっている', () => {
    expect(NPCS.length).toBe(24); // 2026-12-17 レックス・モニカ、2026-12-23 2 周目の 4 人を足した
    for (const id of NPCS) {
      const tps = CHAT_DATA.npcs[id].topics;
      for (const k of ['self', 'house', 'recap', 'next', 'gone', 'gossip', 'hero', 'probe']) expect(tps.some((t) => t.kind === k), `${id} ${k}`).toBe(true);
      for (const r of ['good', 'mid', 'bad', 'prison']) expect(tps.some((t) => t.kind === 'recap' && t.when?.res === r), `${id} recap ${r}`).toBe(true);
      for (const t of [0, 50, 80]) expect(tps.some((x) => x.kind === 'probe' && (x.tier ?? 0) === t), `${id} probe ${t}`).toBe(true);
      expect(tps.filter((t) => t.kind === 'self').length).toBeGreaterThanOrEqual(8);
    }
  });

  it('台詞の一人称が人と合う・差し込みは決まった物だけ', () => {
    // chan：主人公への「ちゃん」「くん」（data/characters.ts の fillNames が性別で入れる）
    const vars = new Set(['you', 'chan', 'match', 'when', 'rank', 'gone', 'who', 'n', 'day', 'dir', 'where']);
    for (const id of NPCS) {
      const me = firstPerson(id);
      const nd = CHAT_DATA.npcs[id];
      const texts = [...nd.topics.flatMap((t) => [...t.lines.map((l) => l[0]), ...t.replies.flatMap((r) => r.react.map((l) => l[0]))]), ...Object.values(nd.flavor ?? {}).map((l) => l[0])];
      for (const tx of texts) {
        if (me === '俺') expect(tx.includes('私'), `${id}: ${tx}`).toBe(false);
        else if (me === '僕') expect(/俺|私/.test(tx), `${id}: ${tx}`).toBe(false); // ワット（2026-12-17）
        else expect(/俺|僕/.test(tx), `${id}: ${tx}`).toBe(false);
        for (const m of tx.matchAll(/\{(\w+)\}/g)) expect(vars.has(m[1]), `${id}: ${tx}`).toBe(true);
      }
    }
  });

  it('ランスの口説き調の返事は、男性の主人公には友達の調子に差し替わる（女性はそのまま）', () => {
    const tp = CHAT_DATA.npcs['npc_18_lance'].topics.find((x) => x.id === 's_camera')!;
    const r = tp.replies[0];
    expect(r.react[0][0]).toContain('キミと話してる時');
    expect(r.reactM?.length).toBeGreaterThan(0);
    expect(reactOf({ hero: { gender: 'm', name: 'a' } } as never, r)).toBe(r.reactM);
    expect(reactOf({ hero: { gender: 'f', name: 'a' } } as never, r)).toBe(r.react);
    for (const t of CHAT_DATA.npcs['npc_18_lance'].topics) for (const x of t.replies) for (const l of x.reactM ?? []) expect(l[0].includes('私'), l[0]).toBe(false);
  });

  it('ロザリーは女優の話をほとんどしない（モデルと普通の話が中心。2026-12-05 本人）', () => {
    const nd = CHAT_DATA.npcs['npc_11_kisaragi'];
    const all = JSON.stringify(nd);
    expect((all.match(/台本|芝居|舞台|女優|演技|役者|共演|幕/g) ?? []).length).toBeLessThanOrEqual(1);
  });

  it('身の上の話は大会で 1 回ずつ。日ごとの話題は日が変わればまた出る（天井が来にくい）', () => {
    const s = afternoon(10, { [DANNY]: 80 });
    // DAY3（「ここ来てから、もう二回泣いた」など、館で何日か過ごした話は DAY3 から。2026-12-06）
    s.day = 3;
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) { const p = pickTopic(s, DANNY); if (!p) break; expect(seen.has(p.key) && !p.key.startsWith('d:')).toBe(false); seen.add(p.key); }
    expect(seen.size).toBeGreaterThanOrEqual(8);
  });

  it('主人公が当事者の目撃は、主人公の手帳に入らず、見た人が「何してたの？」と聞く話題になる', () => {
    const s = afternoon(11);
    const K = 'npc_03_kurose' as NpcId;
    const C = 'npc_05_shiraishi' as NpcId;
    const info = addInfo(s, { kind: 'rumor', text: 'クロエが、主人公の個室に入っていった。', truth: true, about: ['hero', C], source: 'world', value: 1, tags: ['sighting'], data: { host: 'hero', guest: C } });
    learn(s, K, info.id, 'self', 1);
    expect(learn(s, 'hero', info.id, K, 1)).toBe(false);
    expect(s.actors.hero.knows[info.id]).toBeUndefined();
    expect(heroSighting(s, K)?.other).toBe(C);
    const p = pickTopic(s, K);
    expect(p?.topic.kind).toBe('probe');
    expect(p?.vars.dir).toContain('の部屋に入っていく');
    // 一度聞いたら、同じ件ではもう聞かない
    expect(heroSighting(s, K)).toBeNull();
  });
});
