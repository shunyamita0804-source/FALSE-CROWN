/**
 * 全競技共通の会話の札（設計メモ 2026-12-01 の 3.3）のクラウン・アウトブレイク分：
 * ［誰］をどう思う？（askThink）・［誰］は感染していると思う（accuse）・［誰］を支援しないで（isolate）。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { buildCtx, newSlot } from '../src/core/runner';
import { rngOf } from '../src/core/state';
import { _ob, OB, viewOf, type ObState } from '../src/matches/ob';
import { freshState, simulate } from './helpers';

function setup(seed = 1) {
  const state = freshState(seed);
  const slot = newSlot(state, 'ob', ALL_IDS, 'free');
  const s = slot.state as ObState;
  for (const p of s.players) OB.submit(s, p, { t: 'ready' });
  return { state, s };
}
const npcReply = (state: ReturnType<typeof freshState>, s: ObState, p: CharId) => {
  const mv = OB.ai(viewOf(s, p), buildCtx(state, p, 'ob', rngOf(state)));
  OB.submit(s, p, mv);
  return mv;
};
const npcs = (s: ObState) => s.players.filter((p) => p !== 'hero');

describe('会話の札：クラウン・アウトブレイク', () => {
  it('出せる札：第三者の札は、相手と自分以外の人について。同じ話は 1 ラウンド 1 回', () => {
    const { s } = setup(2);
    const [a, b, c] = npcs(s);
    expect(OB.validate(s, 'hero', { t: 'offer', kind: 'accuse', to: a, about: b })).toBe(true);
    expect(OB.validate(s, 'hero', { t: 'offer', kind: 'accuse', to: a, about: a })).toBe(false);
    expect(OB.validate(s, 'hero', { t: 'offer', kind: 'askThink', to: a, about: 'hero' })).toBe(false);
    expect(OB.validate(s, 'hero', { t: 'offer', kind: 'isolate', to: a })).toBe(false);
    expect(OB.validate(s, 'hero', { t: 'offer', kind: 'askStatus', to: a, about: b })).toBe(false);
    OB.submit(s, 'hero', { t: 'offer', kind: 'isolate', to: a, about: b });
    expect(OB.validate(s, 'hero', { t: 'offer', kind: 'isolate', to: a, about: b })).toBe(false);
    expect(OB.validate(s, 'hero', { t: 'offer', kind: 'isolate', to: a, about: c })).toBe(true);
  });

  it('［誰］は感染していると思う：聞いた人の記録に伝聞で残り、信じる相手ほどその人を疑う', () => {
    const { state, s } = setup(3);
    const [a, b] = npcs(s);
    const before = _ob.believe(viewOf(s, a), buildCtx(state, a, 'ob', rngOf(state))).infected[b];
    // 信頼の厚い相手から聞いた
    state.actors[a].rel.hero = { ...(state.actors[a].rel.hero ?? {}), trust: 90, like: 60 } as never;
    OB.submit(s, 'hero', { t: 'offer', kind: 'accuse', to: a, about: b });
    const n = viewOf(s, a).notes.find((x) => x.about === b && x.src === 'heard');
    expect(n?.value).toBe('infected');
    expect(n?.from).toBe('hero');
    const after = _ob.believe(viewOf(s, a), buildCtx(state, a, 'ob', rngOf(state))).infected[b];
    expect(after).toBeGreaterThan(before);
  });

  it('［誰］をどう思う？：答えは聞いた人の記録に伝聞で残る（言わないこともある）', () => {
    let said = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const { state, s } = setup(seed);
      const [a, b] = npcs(s);
      OB.submit(s, 'hero', { t: 'offer', kind: 'askThink', to: a, about: b });
      npcReply(state, s, a);
      const o = s.offers[s.offers.length - 1];
      expect(o.reply).not.toBe('pending');
      if (o.answer === 'infected' || o.answer === 'clean') {
        said++;
        expect(viewOf(s, 'hero').notes.some((x) => x.about === b && x.src === 'heard' && x.value === o.answer && x.from === a)).toBe(true);
      }
    }
    expect(said).toBeGreaterThan(0);
  });

  it('［誰］を支援しないで：引き受けた人は、その人からの支援の頼みを断りやすい', () => {
    let refused = 0;
    let tried = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const { state, s } = setup(seed);
      const [a, b] = npcs(s);
      OB.submit(s, 'hero', { t: 'offer', kind: 'isolate', to: a, about: b });
      OB.submit(s, a, { t: 'reply', offer: s.offers[0].id, reply: 'yes' });
      OB.submit(s, b, { t: 'offer', kind: 'askSupport', to: a });
      npcReply(state, s, a);
      tried++;
      if (s.offers[1].tone === 'iso_refuse') refused++;
    }
    expect(refused).toBeGreaterThan(tried * 0.2);
  });

  it('CPU だけの 60 回：NPC も第三者の札を使い、開始時の感染者が 1 位になる割合は大きく変わらない', () => {
    const N = 60;
    const kinds: Record<string, number> = {};
    let carrierTop = 0;
    for (let seed = 1; seed <= N; seed++) {
      const { slot, scores } = simulate('ob', seed);
      const s = slot.state as ObState;
      for (const o of s.offers) kinds[o.kind] = (kinds[o.kind] ?? 0) + 1;
      const top = Math.max(...Object.values(scores));
      if (s.players.some((p) => s.role[p] === 'carrier' && scores[p] === top)) carrierTop++;
    }
    console.log('札の数', kinds, '感染者が 1 位', +(carrierTop / N).toFixed(2));
    for (const k of ['askThink', 'accuse', 'isolate']) expect(kinds[k] ?? 0).toBeGreaterThan(0);
    // 札を入れる前の同じ 60 回の値は docs/talk_cards.md
    expect(carrierTop / N).toBeLessThan(0.6);
  }, 120000);
});
