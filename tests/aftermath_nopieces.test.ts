/**
 * 競技中の個人間のメダルが無くなった後（2026-12-01）も、競技の約束破りが生活に残ること。
 * ゲート・ハイスト・アウトブレイクの約束が、同じ記録（core/aftermath.ts の noteCoop）へつながる。
 */
import { describe, expect, it } from 'vitest';
import { afterOf, afterPairLines, applyReaction, reactionChoices, reactionFor, reactionOpen, recordMainAftermath } from '../src/core/aftermath';
import { applyHeistSocial } from '../src/core/heist_social';
import { NPC_IDS, type CharId, type NpcId } from '../src/data/characters';
import { OB, settleOb, type ObState } from '../src/matches/ob';
import { Rng } from '../src/core/rng';
import type { HsState } from '../src/matches/hs';
import type { GameState } from '../src/core/types';
import { freshState } from './helpers';

const tr = (k: string) => k;
const A = 'npc_06_kiryu' as NpcId;
const B = 'npc_03_kurose' as NpcId;

function day2(seed = 1): GameState {
  const s = freshState(seed);
  s.day = 2;
  s.phase = 'reward';
  for (const n of NPC_IDS) if (s.actors[n]) s.actors[n].house = 'living';
  s.actors.hero.house = 'living';
  return s;
}

describe('メダルの無い約束破り', () => {
  it('相手が破った：反応が起き、メダルの話をせず、補償の代わりに埋め合わせを選べる', () => {
    const s = day2();
    afterOf(s).coop.push({ key: 'x', day: 2, match: '', a: A, b: 'hero', kind: 'broke', breaker: A, paid: 0 });
    recordMainAftermath(s, 'クラウン・ハイスト');
    const r = reactionFor(s, A)!;
    expect(r.role).toBe('theyBroke');
    const open = reactionOpen(s, r).map((l) => l.t).join('');
    expect(open).toContain('クラウン・ハイスト');
    expect(open).not.toContain('メダル');
    expect(reactionChoices(s, r, tr).map((c) => c.id)).toEqual(['forgive', 'makeup', 'distance', 'expose']);
    const res = applyReaction(s, r, 'makeup');
    expect(res.lines.length).toBe(1);
    expect(res.lines[0].t).not.toContain('メダル');
  });

  it('主人公が破った：謝る・次は守ると約束する・言い返す。約束は手帳の緩い約束に残る', () => {
    const s = day2();
    afterOf(s).coop.push({ key: 'y', day: 2, match: '', a: 'hero', b: A, kind: 'broke', breaker: 'hero', paid: 0 });
    recordMainAftermath(s, 'クラウン・ゲート');
    const r = reactionFor(s, A)!;
    expect(r.role).toBe('heroBroke');
    expect(reactionOpen(s, r).map((l) => l.t).join('')).not.toContain('メダル');
    expect(reactionChoices(s, r, tr).map((c) => c.id)).toEqual(['sorry', 'promise', 'retort']);
    applyReaction(s, r, 'promise');
    expect(s.deals.some((d) => d.kind === 'pledge' && d.from === 'hero' && d.to === A)).toBe(true);
  });

  it('NPC 同士の場面でも、メダルの台詞を言わない', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = day2(seed);
      afterOf(s).coop.push({ key: 'z', day: 2, match: '', a: A, b: B, kind: 'broke', breaker: A, paid: 0 });
      recordMainAftermath(s, 'クラウン・ゲート');
      const h = afterOf(s).haps.find((x) => x.kind === 'broke')!;
      for (const l of afterPairLines(s, h)) expect(l.t, `${seed}:${l.t}`).not.toContain('メダル');
    }
  });
});

describe('競技の約束が生活の記録へつながる', () => {
  it('クラウン・ハイスト：破った・守ったが記録され、結果発表で出来事になる', () => {
    const s = day2();
    const hs = { events: [
      { kind: 'broken', a: A, b: 'hero', turn: 1, paid: 0 },
      { kind: 'kept', a: B, b: 'hero', turn: 1, paid: 0 },
    ] } as unknown as HsState;
    applyHeistSocial(s, hs);
    applyHeistSocial(s, hs); // 何度呼んでも同じ
    const coop = afterOf(s).coop;
    expect(coop.filter((c) => c.kind === 'broke' && c.breaker === A).length).toBe(1);
    expect(coop.filter((c) => c.kind === 'kept').length).toBe(1);
    recordMainAftermath(s, 'クラウン・ハイスト');
    expect(reactionFor(s, A)?.role).toBe('theyBroke');
  });

  it('クラウン・アウトブレイク：一緒に回収・支援の約束を、公開された行き先で判定する', () => {
    const s = day2();
    const players: CharId[] = ['hero', A, B, ...NPC_IDS.filter((n) => n !== A && n !== B && s.actors[n]).slice(0, 5)];
    const st = OB.init(players, Rng.from(3), {}) as ObState;
    st.offers.push(
      { id: 901, round: 1, from: 'hero', to: A, kind: 'together', area: 'park', delivered: true, reply: 'yes' },
      { id: 902, round: 1, from: B, to: 'hero', kind: 'askSupport', delivered: true, reply: 'yes' },
      { id: 903, round: 2, from: 'hero', to: B, kind: 'together', area: 'cinema', delivered: true, reply: 'yes' },
    );
    st.log.push({ round: 1, dest: { hero: 'park', [A]: 'market', [B]: 'park' }, supportTo: {}, counts: { park: 2, cinema: 0, market: 1, station: 0 }, gain: {}, auto: [] });
    settleOb(s, st);
    settleOb(s, st);
    const coop = afterOf(s).coop;
    // A は約束の施設へ来なかった。主人公は B を支援しなかった。ラウンド 2 はまだ公開されていないので記録しない
    expect(coop.find((c) => c.key.endsWith(':901'))).toMatchObject({ kind: 'broke', breaker: A });
    expect(coop.find((c) => c.key.endsWith(':902'))).toMatchObject({ kind: 'broke', breaker: 'hero' });
    expect(coop.some((c) => c.key.endsWith(':903'))).toBe(false);
    expect(coop.length).toBe(2);
  });
});
