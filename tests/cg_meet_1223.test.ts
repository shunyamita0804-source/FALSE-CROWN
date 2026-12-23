/**
 * ゲートの会議と誘導（2026-12-23 本人の依頼）：
 * - 会議室で決めた割り振りが、その後の持ちかけ・返事・門の選択に引き継がれる
 * - 誘導は「乗る・迷う・断る」。迷った相手は、引っかかりに合う理由だけで動き、的外れなら身構える
 * - 受付の混み具合は、聞いた通りにだけ組んだ相手へ伝わる
 */
import { describe, expect, it } from 'vitest';
import type { CharId } from '../src/data/characters';
import { CG, GATES, boardOf, factsOf, whyFits, whysOf, type CgMove, type CgState, type CgWhy, type Gate } from '../src/matches/cg';
import { npcAt, pickOf, playGate, type GateLab } from './talk_lab';

const other = (g: Gate) => GATES.find((x) => x !== g)!;
/** 会議で決める（主人公と mates） */
const board = (lab: GateLab, terms: Record<string, Gate>) => lab.say('hero', { kind: 'propose', to: Object.keys(terms).filter((x) => x !== 'hero'), terms, board: true });

describe('会議で決めた事の引き継ぎ', () => {
  it('まだ届けていない食い違う話は取り下げ、同じ顔ぶれの前の約束は決め直しになる', () => {
    playGate(11, 0, (lab) => {
      const s = lab.s; const m = npcAt(1, 0); const x = npcAt(1, 1);
      s.live = true;
      // 相談の始めに考えていた、まだ届けていない案
      CG.submit(s, m, { t: 'offer', kind: 'propose', to: ['hero'], terms: { [m]: 'red', hero: 'blue' } });
      CG.submit(s, m, { t: 'offer', kind: 'suggest', to: 'hero', gate: 'blue' });
      CG.submit(s, m, { t: 'offer', kind: 'propose', to: [x], terms: { [m]: 'blue', [x]: 'white' } });
      CG.submit(s, m, { t: 'offer', kind: 'ask', to: x });
      expect(s.offers.filter((o) => !o.delivered)).toHaveLength(4);
      expect(board(lab, { hero: 'white', [m]: 'red' })).toBe(true);
      const left = s.offers.filter((o) => !o.delivered);
      expect(left.map((o) => o.kind)).toEqual(['ask']);
      expect(boardOf(s.offers, 0, 'hero', m)?.terms).toEqual({ hero: 'white', [m]: 'red' });
      // 決めた相手へ、別の行き先はもう持ちかけられない。もう一度会議で決め直すのはできる
      expect(CG.validate(s, m, { t: 'offer', kind: 'propose', to: ['hero'], terms: { [m]: 'red', hero: 'blue' } })).toBe(false);
      expect(CG.validate(s, m, { t: 'offer', kind: 'suggest', to: 'hero', gate: 'blue' })).toBe(false);
      for (const t of [{ hero: 'blue', [m]: 'red' }, { hero: 'red', [m]: 'blue' }, { hero: 'white', [m]: 'blue' }] as Record<string, Gate>[]) expect(board(lab, t)).toBe(true);
      expect(CG.view(s, 'hero').promises).toHaveLength(1);
      expect(boardOf(s.offers, 0, 'hero')?.terms).toEqual({ hero: 'white', [m]: 'blue' });
      s.live = false;
    });
  });

  it('会議で決めた相手に行き先を聞くと、決めた門を答える。会議の前に言った行き先は、違っていても嘘に数えない', () => {
    for (let seed = 1; seed <= 12; seed++) {
      let m!: CharId;
      const s = playGate(seed, 0, (lab) => {
        m = npcAt(seed, 0);
        lab.say(m, { kind: 'ask', to: 'hero' });
        const q = lab.s.offers[lab.s.offers.length - 1];
        q.replies.hero = 'yes'; q.answer = 'red';
        lab.say('hero', { kind: 'ask', to: m });
        board(lab, { hero: 'white', [m]: 'red' });
        lab.say(m, { kind: 'ask', to: npcAt(seed, 2) });
      }, { forcePick: () => ({ hero: 'white' }) });
      for (const h of CG.view(s, m).heard) if (h.round === 0 && h.from === 'hero' && h.kind === 'said') expect(h.matched).toBeUndefined();
      expect(CG.view(s, 'hero').told.filter((x) => x.round === 0 && x.to === m)).toHaveLength(0);
    }
    playGate(5, 1, (lab) => {
      const m = npcAt(3, 0);
      board(lab, { hero: 'white', [m]: 'blue' });
      lab.say('hero', { kind: 'ask', to: m });
      expect(lab.s.offers[lab.s.offers.length - 1].answer).toBe('blue');
    });
  });

  it('決めた門を選ぶ人が大半（必ずではない）', () => {
    let kept = 0; let n = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const m = npcAt(seed, 0); const g = GATES[seed % 3]; let ok = false;
      const s = playGate(seed * 3, seed % 3, (lab) => { ok = board(lab, { hero: other(g), [m]: g }); });
      if (!ok) continue;
      n++;
      if (pickOf(s, seed % 3, m) === g) kept++;
    }
    if (process.env.LAB_SHOW) console.log('会議で決めた門を守った', kept, '/', n);
    expect(kept / n).toBeGreaterThan(0.8);
    expect(kept / n).toBeLessThan(1);
  });
});

describe('誘導：乗る・迷う・断る', () => {
  it('理由は、引っかかりに合う物だけが効く', () => {
    const c = { red: { cap: 3, pts: 4 }, blue: { cap: 4, pts: 2 }, white: 1 };
    const f = { levels: { red: 'over', blue: 'room' } as const, counts: { red: 1, blue: 0, white: 1 }, split: ['red'] as Gate[], say: 'white' as Gate };
    expect(whyFits(c, 'crowd', 'desk', f, 'blue', 'red')).toBe(true);
    expect(whyFits(c, 'crowd', 'desk', { ...f, levels: { red: 'room', blue: 'over' } }, 'blue', 'red')).toBe(false);
    expect(whyFits(c, 'crowd', 'self', f, 'blue', 'red')).toBe(false);
    expect(whyFits(c, 'aim', 'desk', f, 'blue', 'red')).toBe(false);
    expect(whyFits(c, 'aim', 'self', f, 'blue', 'red')).toBe(true);
    expect(whyFits(c, 'aim', 'self', { ...f, say: 'red' }, 'blue', 'red')).toBe(false);
    expect(whyFits(c, 'stay', 'split', f, 'blue', 'red')).toBe(true);
    expect(whyFits(c, 'stay', 'talk', f, 'blue', 'red')).toBe(false);
    expect(whyFits(c, 'stay', 'talk', { ...f, counts: { red: 2, blue: 0, white: 0 } }, 'blue', 'red')).toBe(true);
  });

  it('聞いていない事は理由にできない。合う理由で動きやすくなり、的外れなら身構える', () => {
    const tally = { yes: 0, waver: 0, no: 0 }; const worry: Record<string, number> = {};
    let moved = 0; let sure = 0; let base = 0; let okN = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const r = seed % 4; const b = npcAt(seed, 1); const g = GATES[seed % 3]; let hit = false; let st: string = '';
      const s = playGate(seed * 10 + r, r, (lab) => {
        lab.say('hero', { kind: 'suggest', to: b, gate: g });
        const o = lab.s.offers[lab.s.offers.length - 1];
        st = o.replies[b] === 'yes' ? 'yes' : o.waver ? 'waver' : 'no';
        tally[st as 'yes']++;
        if (!o.waver) return;
        worry[o.waver] = (worry[o.waver] ?? 0) + 1;
        const f = factsOf(CG.view(lab.s, 'hero'), b);
        expect(whysOf(f)).not.toContain('desk');
        expect(CG.validate(lab.s, 'hero', { t: 'persuade', offer: o.id, why: 'desk' })).toBe(false);
        // 本人の今の門が分かっていれば、合う自分の行き先を話せる
        const mine = lab.intent(b);
        const say = GATES.find((x) => x !== mine && x !== g) ?? g;
        const mv: CgMove = { t: 'persuade', offer: o.id, why: 'self', say };
        expect(CG.validate(lab.s, 'hero', mv)).toBe(true);
        CG.submit(lab.s, 'hero', mv);
        lab.say('hero', { kind: 'ask', to: npcAt(seed, 4) });
        expect(CG.validate(lab.s, 'hero', mv)).toBe(false);
        hit = o.replies[b] === 'yes';
        if (o.waver !== 'aim') { expect(hit).toBe(false); expect(o.missed).toBe(true); expect(CG.view(lab.s, b).heard.some((h) => h.missed)).toBe(true); }
      });
      if (hit) { sure++; if (pickOf(s, r, b) === g) moved++; }
      const s0 = playGate(seed * 10 + r, r); if (hit) { okN++; if (pickOf(s0, r, b) === g) base++; }
    }
    if (process.env.LAB_SHOW) console.log('勧めへの返事', tally, worry, `納得した人がその門へ ${moved}/${sure}（何も言わない時 ${base}/${okN}）`);
    for (const k of ['yes', 'waver', 'no'] as const) expect(tally[k]).toBeGreaterThan(5);
    expect(moved / sure).toBeGreaterThan(base / okN);
  }, 120_000);
});

describe('受付の混み具合を見せる', () => {
  it('買った人だけが見せられ、見せた相手の材料になる', () => {
    playGate(21, 0, (lab) => {
      const s: CgState = lab.s; const m = npcAt(2, 0);
      expect(CG.validate(s, 'hero', { t: 'share', to: m })).toBe(false);
      CG.submit(s, 'hero', { t: 'desk' });
      lab.state.actors.hero.pieces = 3;
      CG.settle!(lab.state, s);
      CG.submit(s, 'hero', { t: 'share', to: m });
      const it = CG.view(s, m).intel.find((x) => x.round === 0)!;
      expect(it.from).toBe('hero');
      expect(it.levels).toEqual(CG.view(s, 'hero').intel[0].levels);
      expect(CG.validate(s, 'hero', { t: 'share', to: m })).toBe(false);
      const why: CgWhy[] = whysOf(factsOf(CG.view(s, m), npcAt(2, 1)));
      expect(why).toContain('desk');
    });
  });
});
