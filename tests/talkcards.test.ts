/**
 * 全競技共通の会話の札（設計メモ 2026-12-01）のクラウン・ゲート分：
 * 第三者についての札（［誰］はどこへ？／［誰］は［門］らしい／当てにならない／2 人で誘導／組まないで）と押し返す。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { buildCtx, newSlot } from '../src/core/runner';
import { rngOf } from '../src/core/state';
import { CG, GATES, shunsOf, type CgState, type Gate } from '../src/matches/cg';
import { cgInfoCards } from '../src/matches/cginfo';
import { freshState, simulate } from './helpers';

const NPCS = ALL_IDS.filter((x) => x !== 'hero') as CharId[];

function talkPhase(seed = 3) {
  const state = freshState(seed);
  const slot = newSlot(state, 'cg', ALL_IDS, 'free', { priority: [...ALL_IDS] });
  const s = slot.state as CgState;
  for (const p of s.players) CG.submit(s, p, { t: 'ready' });
  return { state, s };
}
/** NPC にその場で返事をさせる（主人公と同じ決まり） */
function npcReply(state: ReturnType<typeof freshState>, s: CgState, p: CharId) {
  const v = CG.view(s, p);
  const mv = CG.ai(v, buildCtx(state, p, 'cg', rngOf(state)));
  CG.submit(s, p, mv);
  return mv;
}

describe('会話の札：第三者についての話（クラウン・ゲート）', () => {
  it('出せる札の決まり：誰についての話か、相手本人・自分について言えるのは「私は［門］」だけ、同じ札は 1 ラウンド 1 回', () => {
    const { s } = talkPhase();
    const [a, b, c] = NPCS;
    expect(CG.validate(s, 'hero', { t: 'offer', kind: 'askAbout', to: a, about: b })).toBe(true);
    expect(CG.validate(s, 'hero', { t: 'offer', kind: 'askAbout', to: a, about: a })).toBe(false);
    expect(CG.validate(s, 'hero', { t: 'offer', kind: 'askAbout', to: a, about: 'hero' })).toBe(false);
    expect(CG.validate(s, 'hero', { t: 'offer', kind: 'tell', to: a, about: 'hero', gate: 'red' })).toBe(true);
    expect(CG.validate(s, 'hero', { t: 'offer', kind: 'steer', to: a, about: 'hero', gate: 'red' })).toBe(false);
    expect(CG.validate(s, 'hero', { t: 'offer', kind: 'steer', to: a, about: b, gate: 'purple' as Gate })).toBe(false);
    CG.submit(s, 'hero', { t: 'offer', kind: 'shun', to: a, about: b });
    expect(CG.validate(s, 'hero', { t: 'offer', kind: 'shun', to: a, about: b })).toBe(false);
    expect(CG.validate(s, 'hero', { t: 'offer', kind: 'shun', to: a, about: c })).toBe(true);
  });

  it('伝えた話：信じた相手の「聞いた話」に入り、自分について言った門は「言ったこと」に数える', () => {
    const { state, s } = talkPhase(5);
    const [a, b] = NPCS;
    CG.submit(s, 'hero', { t: 'offer', kind: 'tell', to: a, about: 'hero', gate: 'blue' });
    CG.submit(s, 'hero', { t: 'offer', kind: 'tell', to: a, about: b, gate: 'red' });
    npcReply(state, s, a);
    npcReply(state, s, a);
    const v = CG.view(s, a);
    const told = s.offers.filter((o) => o.kind === 'tell');
    for (const o of told) {
      const inHeard = v.heard.some((h) => h.offer === o.id);
      expect(inHeard).toBe(o.replies[a] === 'yes');
    }
    expect(CG.view(s, 'hero').told.some((x) => x.to === a && x.gate === 'blue')).toBe(true);
  });

  it('直接聞いた門と食い違う伝聞は、必ず疑う（嘘の見抜きの土台）', () => {
    const { state, s } = talkPhase(6);
    const [a, b] = NPCS;
    // a は b 本人から「赤」と聞いている
    CG.submit(s, a, { t: 'offer', kind: 'ask', to: b });
    CG.submit(s, b, { t: 'reply', offer: s.offers[0].id, yes: true, answer: 'red' });
    CG.submit(s, 'hero', { t: 'offer', kind: 'tell', to: a, about: b, gate: 'white' });
    npcReply(state, s, a);
    const o = s.offers[s.offers.length - 1];
    expect(o.replies[a]).toBe('no');
    expect(o.tone[a]).toBe('tell_doubt');
  });

  it('2 人で誘導：乗った NPC は、狙う人にその門を勧めに行く', () => {
    let agreed = 0;
    for (let seed = 1; seed <= 30 && !agreed; seed++) {
      const { state, s } = talkPhase(seed);
      for (const a of NPCS.slice(0, 6)) {
        const b = NPCS.find((x) => x !== a)!;
        CG.submit(s, 'hero', { t: 'offer', kind: 'steer', to: a, about: b, gate: 'white' });
        const o = s.offers[s.offers.length - 1];
        npcReply(state, s, a);
        if (o.replies[a] !== 'yes') continue;
        agreed++;
        expect(s.offers.some((x) => x.kind === 'suggest' && x.from === a && x.to[0] === b && x.gate === 'white')).toBe(true);
        break;
      }
    }
    expect(agreed).toBeGreaterThan(0);
  });

  it('組まないで：引き受けた NPC は、その人の提案を断りやすい（必ずではない）', () => {
    let refused = 0;
    let tried = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const { state, s } = talkPhase(seed);
      const [a, b] = NPCS;
      CG.submit(s, 'hero', { t: 'offer', kind: 'shun', to: a, about: b });
      const sh = s.offers[s.offers.length - 1];
      // 引き受けた時だけ数える（返事を「はい」に固定して、断りの効き目を見る）
      CG.submit(s, a, { t: 'reply', offer: sh.id, yes: true });
      expect(shunsOf(CG.view(s, a), a, b)).toEqual(['hero']);
      CG.submit(s, b, { t: 'offer', kind: 'propose', to: [a], terms: { [b]: 'red', [a]: 'blue' } });
      npcReply(state, s, a);
      const o = s.offers[s.offers.length - 1];
      tried++;
      if (o.tone[a] === 'shun_refuse') refused++;
    }
    expect(refused).toBeGreaterThan(tried * 0.3);
    expect(refused).toBeLessThanOrEqual(tried);
  });

  it('押し返す：別案を押し返した提案には、別案を出さずに飲むか断る', () => {
    const { state, s } = talkPhase(8);
    const a = NPCS[0];
    CG.submit(s, 'hero', { t: 'offer', kind: 'propose', to: [a], terms: { hero: 'red', [a]: 'white' } });
    CG.submit(s, 'hero', { t: 'offer', kind: 'propose', to: [a], terms: { hero: 'red', [a]: 'white' }, push: true });
    const p = s.offers[s.offers.length - 1];
    expect(p.push).toBe(true);
    npcReply(state, s, a);
    npcReply(state, s, a);
    expect(['push_yes', 'push_no', 'push_annoyed', 'propose_wary', 'propose_no', 'shun_refuse']).toContain(p.tone[a]);
    expect(p.counter).toBeUndefined();
    // 3 回目は出せない（1 つの話に 1 回）
    expect(CG.validate(s, 'hero', { t: 'offer', kind: 'propose', to: [a], terms: { hero: 'red', [a]: 'white' }, push: true })).toBe(false);
  });

  it('情報・約束の一覧：当てにならない話と、第三者を狙う相談が載る（公開の後、誘導は狙った人の門で結果が分かる）', () => {
    const { s } = talkPhase(9);
    const [a, b] = NPCS;
    CG.submit(s, a, { t: 'offer', kind: 'warn', to: 'hero', about: b });
    CG.submit(s, 'hero', { t: 'reply', offer: s.offers[0].id, yes: true });
    CG.submit(s, 'hero', { t: 'offer', kind: 'steer', to: a, about: b, gate: 'white' });
    CG.submit(s, a, { t: 'reply', offer: s.offers[1].id, yes: true });
    const cards = cgInfoCards(CG.view(s, 'hero'), 0);
    expect(cards.find((c) => c.kind === 'warn')?.who).toBe(b);
    expect(cards.find((c) => c.kind === 'plot')?.status).toBe('agreed');
    CG.submit(s, b, { t: 'pick', gate: 'white' });
    for (const p of s.players) if (!s.ready[p]) CG.submit(s, p, { t: 'ready' });
    const after = cgInfoCards(CG.view(s, 'hero'), 0);
    expect(after.find((c) => c.kind === 'plot')?.status).toBe('matched');
  });

  it('CPU だけの試行：NPC も第三者の札を使い、門の偏りは今までと変わらない', () => {
    const N = 30;
    const kinds: Record<string, number> = {};
    const yes: Record<string, number> = {};
    const gates: Record<Gate, number> = { red: 0, blue: 0, white: 0 };
    let over = 0;
    let rounds = 0;
    for (let seed = 1; seed <= N; seed++) {
      const { slot } = simulate('cg', seed, ALL_IDS, { priority: [...ALL_IDS] });
      const s = slot.state as CgState;
      for (const o of s.offers) {
        kinds[o.kind] = (kinds[o.kind] ?? 0) + 1;
        if (o.to.some((x) => o.replies[x] === 'yes')) yes[o.kind] = (yes[o.kind] ?? 0) + 1;
      }
      for (const h of s.history) { rounds++; for (const g of GATES) gates[g] += h.counts[g]; if (h.over.red) over++; if (h.over.blue) over++; }
    }
    const tot = gates.red + gates.blue + gates.white;
    console.log('札の数', kinds, '受けた数', yes, '門の割合', Object.fromEntries(GATES.map((g) => [g, +(gates[g] / tot).toFixed(2)])), 'あふれ/門', +(over / (rounds * 2)).toFixed(2));
    for (const k of ['askAbout', 'tell', 'warn', 'steer', 'shun']) expect(kinds[k] ?? 0).toBeGreaterThan(0);
    for (const g of GATES) expect(gates[g] / tot).toBeGreaterThan(0.15);
    expect(over / (rounds * 2)).toBeLessThan(0.7);
  });
});

describe('公開の後の一言（結果の手応え）', () => {
  it('ばれた嘘・破られた約束・誘導の結果を、関わった人が口にする', async () => {
    const { cgReactions } = await import('../src/matches/cginfo');
    const { s } = talkPhase(12);
    const [a, b, c] = NPCS;
    // 主人公は a に「青へ行く」と言い、実際は赤へ行く（嘘）
    CG.submit(s, 'hero', { t: 'offer', kind: 'tell', to: a, about: 'hero', gate: 'blue' });
    CG.submit(s, a, { t: 'reply', offer: s.offers[0].id, yes: true });
    // b と「c を白へ誘導」し、c は白へ行く
    CG.submit(s, 'hero', { t: 'offer', kind: 'steer', to: b, about: c, gate: 'white' });
    CG.submit(s, b, { t: 'reply', offer: s.offers[1].id, yes: true });
    CG.submit(s, 'hero', { t: 'pick', gate: 'red' });
    CG.submit(s, c, { t: 'pick', gate: 'white' });
    for (const p of s.players) if (!s.ready[p]) CG.submit(s, p, { t: 'ready' });
    const rs = cgReactions(CG.view(s, 'hero'), 0, { max: 3 });
    expect(rs.find((r) => r.who === a)?.key).toBe('r_lied');
    expect(rs.find((r) => r.who === b)).toMatchObject({ key: 'r_steer_ok', about: c, gate: 'white' });
    // 1 人 1 言
    expect(new Set(rs.map((r) => r.who)).size).toBe(rs.length);
  });
});
