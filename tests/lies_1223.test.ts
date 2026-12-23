import { describe, expect, it } from 'vitest';
import { addInfo, learn, nameOf, newGame, rel } from '../src/core/state';
import '../src/matches/registry';
import { principled } from '../src/core/allianceArc';
import { askOdds } from '../src/core/cin_call';
import { errandChances } from '../src/core/cin_errand';
import { denyAbout, exposedLies, lieAbout, lieChance, lieEase, lieMark, lieRateTo, markConfronted, mismatches } from '../src/core/lies';
import type { GameState, Info } from '../src/core/types';
import { NPC_BY_ID, type CharId, type NpcId } from '../src/data/characters';
import { answerAsk, choosePick, FH, type FhView } from '../src/matches/fh';
import { saidChecks, saidOff, saidRecord } from '../src/matches/fh_said';
import { aboutTarget } from '../src/npc/social';
import { Rng } from '../src/core/rng';

const COCO: NpcId = 'npc_03_kurose';
const RICHARD: NpcId = 'npc_04_mido';
const CHLOE: NpcId = 'npc_05_shiraishi';
const WATT: NpcId = 'npc_24_watt';
const DANNY: NpcId = 'npc_07_tachibana';
const CAST: NpcId[] = [COCO, RICHARD, CHLOE, WATT, DANNY, 'npc_09_asahina', 'npc_11_kisaragi', 'npc_16_yulia', 'npc_17_allen', 'npc_25_rex', 'npc_26_monica'];

const game = (seed = 1): GameState => {
  const s = newGame({ gender: 'm', name: 'テスト', seed, cast: CAST } as Parameters<typeof newGame>[0]);
  s.day = 2;
  return s;
};
const deal = (s: GameState, a: CharId, b: CharId, who: CharId): Info => {
  const i = addInfo(s, { kind: 'deal', text: `${nameOf(s, a)}と${nameOf(s, b)}が、何か約束を交わしていた。`, truth: true, about: [a, b], source: who, value: 1, tags: ['deal'] });
  learn(s, who, i.id, 'self', 0.9);
  return i;
};
/** リチャードがクロエの話で嘘をつく大会を探す */
const lied = (known: boolean): { s: GameState; real: Info | null; lie: Info } => {
  for (let seed = 1; seed < 60; seed++) {
    const s = game(seed);
    const real = known ? deal(s, CHLOE, WATT, RICHARD) : null;
    const lie = lieAbout(s, RICHARD, 'hero', CHLOE, real ? [real] : []);
    if (lie) return { s, real, lie };
  }
  throw new Error('嘘が出ない');
};

describe('NPC が主人公につく嘘（2026-12-23）', () => {
  it('ココは原則の人：生活でも競技でも、分かっていて嘘はつかない', () => {
    expect(principled(COCO)).toBe(true);
    const s = game();
    expect(lieRateTo(s, COCO, 'hero')).toBe(0);
    expect(lieRateTo(s, DANNY, 'hero')).toBe(0);
    const p = NPC_BY_ID[COCO].personality;
    expect(askOdds({ like: 0, trust: 40 }, { morality: p.morality, greed: p.greed, ally: false, deal: false, bond: 50, gotFromHero: false, solved: false, scheming: p.scheming, honesty: p.honesty, principled: true }).lie).toBe(0);
    const c = errandChances(p, 20, true, false, false);
    expect([c.lie, c.met, c.quiet]).toEqual([0, 0, 0]);
  });

  it('腹黒いほど多く、親しいほど減る。親しくても 0 にはならない', () => {
    const of = (id: NpcId, f: number) => lieChance(NPC_BY_ID[id].personality, f);
    expect(of(RICHARD, 0)).toBeGreaterThan(of(CHLOE, 0));
    expect(of(CHLOE, 0)).toBeGreaterThan(0.1);
    expect(of(RICHARD, 40)).toBeCloseTo(of(RICHARD, 0) / 2);
    expect(of(RICHARD, 100)).toBeGreaterThan(0.05);
    expect(lieEase(100)).toBeCloseTo(0.2);
    expect(lieChance(NPC_BY_ID[RICHARD].personality, 0, true)).toBeLessThan(0.1);
  });

  it('知っている話は、相手だけを別の人にすり替える。もとの話を自分の目で見ていれば嘘だと分かる', () => {
    const { s, real, lie } = lied(true);
    expect(lie.truth).toBe(false);
    expect(lie.about).toContain(CHLOE);
    expect(lie.about).not.toContain(WATT);
    expect(lie.about).not.toContain(RICHARD);
    expect(lie.text).not.toContain(nameOf(s, WATT));
    learn(s, 'hero', lie.id, RICHARD, 0.6);
    expect(lieMark(s, lie.id)).toBeNull();
    expect(exposedLies(s, RICHARD)).toEqual([]);
    learn(s, 'hero', real!.id, 'self', 1);
    expect(lieMark(s, lie.id)).toBe('exposed');
    expect(exposedLies(s, RICHARD).map((i) => i.id)).toEqual([lie.id]);
    expect(s.notices!.some((n) => n.infoId === lie.id && n.title === '嘘だった')).toBe(true);
    markConfronted(s, lie.id);
    expect(exposedLies(s, RICHARD)).toEqual([]);
  });

  it('同じ日に聞き直しても、答えは変わらない', () => {
    const { s, lie } = lied(false);
    expect(lieAbout(s, RICHARD, 'hero', CHLOE, [])!.id).toBe(lie.id);
    const a = aboutTarget(s, RICHARD, 'hero', CHLOE, Rng.from(3));
    expect(a.infos.map((i) => i.id)).toEqual([lie.id]);
    expect(a.fabricated).toBe(true);
  });

  it('話に出た本人に聞くと否定する。1 人なら「食い違い」、2 人とも否定すれば「嘘だった」', () => {
    const { s, lie } = lied(false);
    learn(s, 'hero', lie.id, RICHARD, 0.6);
    const [a, b] = lie.about as NpcId[];
    const d1 = aboutTarget(s, a, 'hero', b, Rng.from(1));
    expect(d1.infos[0].tags).toContain('denial');
    expect(d1.infos[0].truth).toBe(true);
    learn(s, 'hero', d1.infos[0].id, a, 0.6);
    expect(lieMark(s, lie.id)).toBe('disputed');
    expect(mismatches(s, RICHARD).map((i) => i.id)).toEqual([lie.id]);
    expect(denyAbout(s, a, b)).toBeNull();
    learn(s, 'hero', aboutTarget(s, b, 'hero', a, Rng.from(1)).infos[0].id, b, 0.6);
    expect(lieMark(s, lie.id)).toBe('exposed');
  });

  it('本当の話を、当の本人が嘘で否定することもある。その時は決めつけない', () => {
    let seen = 0;
    for (let seed = 1; seed < 60; seed++) {
      const s = game(seed);
      const real = deal(s, CHLOE, RICHARD, DANNY);
      learn(s, 'hero', real.id, DANNY, 0.6);
      const no = denyAbout(s, RICHARD, CHLOE);
      if (!no) continue;
      seen++;
      expect(no.truth).toBe(false);
      learn(s, 'hero', no.id, RICHARD, 0.6);
      expect(lieMark(s, real.id)).toBe('disputed');
      expect(lieMark(s, no.id)).toBe('disputed');
      // 自分の目で見た話なら、否定は嘘だと分かる
      s.actors.hero.knows[real.id].from = 'self';
      expect(lieMark(s, no.id)).toBe('exposed');
      expect(lieMark(s, real.id)).toBeNull();
    }
    expect(seen).toBeGreaterThan(5);
    const s = game();
    const mine = deal(s, CHLOE, COCO, DANNY);
    learn(s, 'hero', mine.id, DANNY, 0.6);
    expect(denyAbout(s, COCO, CHLOE)).toBeNull();
  });

  it('敵意のある相手には、今までどおり答えない', () => {
    const s = game();
    rel(s, RICHARD, 'hero').hostility = 60;
    expect(aboutTarget(s, RICHARD, 'hero', CHLOE, Rng.from(1)).kind).toBe('refuse');
  });
});

describe('フォールス・ハンド：答えと出す札', () => {
  it('分かっていて違う色を言った印は、本人にしか見えない', () => {
    const s = { round: 0, phase: 'talk', players: ['hero', RICHARD], priority: ['hero', RICHARD], hands: { hero: { red: 4, blue: 4, green: 4 }, [RICHARD]: { red: 4, blue: 4, green: 4 } }, used: {}, hidden: {}, outAt: {}, pairs: [], pick: {}, ready: {}, challenges: [], deals: [], log: [], extraDue: {}, claims: [{ round: 0, from: RICHARD, to: 'hero', color: 'red', asked: true, bluff: true }] } as unknown as Parameters<typeof FH.view>[0];
    expect(JSON.stringify(FH.view(s, 'hero'))).not.toContain('bluff');
    expect((FH.view(s, RICHARD) as FhView).claims[0].bluff).toBe(true);
  });
});

describe('フォールス・ハンド：聞いた色の答え合わせ（2026-12-23）', () => {
  const bout = (a: CharId, b: CharId, ca: string, cb: string, d?: string) => ({ a, b, ca, cb, winner: null, gain: {}, ...(d ? { deal: d } : {}) });
  const v = {
    claims: [
      { round: 0, from: RICHARD, to: 'hero', color: 'blue', asked: true },
      { round: 0, from: CHLOE, to: 'hero', color: 'red', asked: true },
      { round: 0, from: WATT, to: 'hero', color: null, asked: true },
      { round: 0, from: DANNY, to: RICHARD, color: 'red', asked: true },
      { round: 1, from: RICHARD, to: 'hero', color: 'red', asked: true },
    ],
    log: [
      { round: 0, bouts: [bout(RICHARD, 'hero', 'red', 'green'), bout(CHLOE, WATT, 'red', 'blue')], idle: [], out: [] },
      { round: 1, bouts: [bout('hero', RICHARD, 'blue', 'green', 'green')], idle: [], out: [] },
    ],
  } as unknown as Pick<FhView, 'claims' | 'log'>;

  it('聞いた相手の分だけを、実際に出した色と並べる', () => {
    const l = saidChecks(v, 'hero', 0);
    expect(l.map((c) => [c.who, c.said, c.shown, saidOff(c)])).toEqual([[RICHARD, 'blue', 'red', true], [CHLOE, 'red', 'red', false]]);
  });
  it('2 人で色を約束した時は、食い違いに数えない（約束を守ったかが別に出る）', () => {
    expect(saidOff(saidChecks(v, 'hero', 1)[0])).toBe(false);
    expect(saidRecord(v, 'hero', RICHARD)).toEqual({ off: 1, of: 1 });
  });
  it('原則の人は、答えた色をそのまま出す', () => {
    const p = NPC_BY_ID[COCO].personality;
    for (let k = 0; k < 40; k++) {
      const ctx = { self: COCO, personality: p, stats: NPC_BY_ID[COCO].stats, relation: () => ({ like: 0, trust: 40, wary: 30, debt: 0, hostility: 0, threat: 30 }), allies: [], noise: 1, depth: 2, rng: Rng.from(k + 1) } as unknown as Parameters<typeof choosePick>[1];
      const view = { me: COCO, partner: 'hero', round: 0, rounds: 9, hand: { red: 3, blue: 2, green: 3 }, left: { hero: 8, [COCO]: 8 }, used: { hero: { red: 1, blue: 1, green: 2 } }, hidden: {}, deals: [], claims: [] as unknown[], log: [], rows: [], players: ['hero', COCO] } as unknown as FhView;
      const said = answerAsk(view, ctx, 'hero');
      expect(choosePick({ ...view, deals: [{ id: 1, round: 0, from: 'hero', to: COCO, color: 'green', reply: 'yes' }] } as unknown as FhView, ctx)).toBe('green');
      if (!said) continue;
      view.claims.push({ round: 0, from: COCO, to: 'hero', color: said, asked: true });
      expect(choosePick(view, ctx)).toBe(said);
    }
  });
});
