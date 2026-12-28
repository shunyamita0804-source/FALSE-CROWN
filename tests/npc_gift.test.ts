import { describe, expect, it } from 'vitest';
import GIFT from '../src/data/npc_gift.json';
import en from '../src/locales/en/lines/talk.json';
import { phaseDuration } from '../src/core/clock';
import { addFriend, friendOf } from '../src/core/friendship';
import { FRIDGE_ITEMS, ITEMS, LIFE, fillItem, fridgeOf, lifeOf, shopOf, tasteOf } from '../src/core/life';
import { GIFT_MARK, NPC_GIFT, carrying, feelOf, giftForHero, heroWhy, npcBag, npcBuy, npcHandOver, takeHeroGift } from '../src/core/npcGift';
import { adjustRel, aliveNpcs, rel } from '../src/core/state';
import type { GameState } from '../src/core/types';
import type { NpcId } from '../src/data/characters';
import { tickNpcs } from '../src/npc/brain';
import { placeIn } from '../src/world/sim';
import { freshState } from './helpers';

/** NPC からの贈り物（2026-12-28 本人。D-3282） */
function day3(seed = 5): GameState {
  const s = freshState(seed);
  s.day = 3;
  s.phase = 'house';
  s.phaseLeft = phaseDuration('house') * 0.5;
  for (const id of aliveNpcs(s)) { s.actors[id].house = 'living'; s.actors[id].pieces = 8; placeIn(s, id, 'dining'); }
  s.actors.hero.house = 'living';
  placeIn(s, 'hero', 'dining');
  return s;
}
/** a が b だけを気にしている */
function fond(s: GameState, a: NpcId, b: NpcId): void {
  for (const o of aliveNpcs(s)) if (o !== a) adjustRel(s, a, o, { like: -100 });
  adjustRel(s, a, b, { like: 200 });
}
const total = (st: Partial<Record<string, number>>) => Object.values(st).reduce<number>((n, x) => n + (x ?? 0), 0);

describe('NPC の買い物', () => {
  it('主人公と同じ在庫から同じ値段で買い、品も自分のメダルも減る。持てるのは主人公と同じ 2 つまで', () => {
    const s = day3();
    const [a, b, c, d] = aliveNpcs(s);
    s.actors[a].pieces = 30;
    fond(s, a, b);
    for (const o of [c, d]) adjustRel(s, a, o, { like: 200 });
    const before = total(fridgeOf(s).stock) + total(shopOf(s, 'wagon').stock);
    for (let i = 0; i < 4; i++) npcBuy(s, a);
    const bag = npcBag(s, a);
    expect(LIFE.bagMax).toBe(2);
    expect(bag.length).toBe(LIFE.bagMax);
    expect(new Set(bag.map((x) => x.to)).size, '同じ相手の分を 2 つ持たない').toBe(2);
    expect(total(fridgeOf(s).stock) + total(shopOf(s, 'wagon').stock)).toBe(before - 2);
    const price = bag.reduce((n, x) => n + (ITEMS.find((i) => i.id === x.id)!.price ?? LIFE.fridgePrice), 0);
    expect(s.actors[a].pieces).toBe(30 - price);
  });

  it('手持ちが少ない人は買わない。気になる人も礼をしたい人もいなければ買わない', () => {
    const s = day3();
    const [a, b] = aliveNpcs(s);
    fond(s, a, b);
    s.actors[a].pieces = NPC_GIFT.reserve;
    expect(npcBuy(s, a)).toBeNull();
    const s2 = day3();
    for (const o of aliveNpcs(s2)) if (o !== a) adjustRel(s2, a, o, { like: -100 });
    expect(aliveNpcs(s2).some((o) => o !== a && rel(s2, a, o).like > 0)).toBe(false);
    s2.life = undefined;
    const got = npcBuy(s2, a);
    if (got) expect(['npc_24_watt', 'npc_21_noir', 'npc_22_niveal']).toContain(a);
  });

  it('奈落棟の人は看守の窓口の品だけ。酒は、主人公にも 19 歳のエミリーにも渡さない', () => {
    for (let seed = 1; seed < 40; seed++) {
      const s = day3(seed);
      const [a, b] = aliveNpcs(s);
      for (const x of [a, b]) s.actors[x].house = 'prison';
      fond(s, a, b);
      const got = npcBuy(s, a);
      if (got) expect(ITEMS.find((i) => i.id === got.id)!.shop).toBe('canteen');
      const t = day3(seed);
      const e = 'npc_09_asahina' as NpcId;
      const g = aliveNpcs(t).find((x) => x !== e)!;
      fond(t, g, e);
      const em = t.actors[e]?.alive ? npcBuy(t, g) : null;
      if (em?.to === e) expect(ITEMS.find((i) => i.id === em.id)!.alcohol).toBeFalsy();
      const h = day3(seed);
      for (const o of aliveNpcs(h)) if (o !== g) adjustRel(h, g, o, { like: -100 });
      addFriend(h, 'hero', g, 60, 'rescue');
      const hg = npcBuy(h, g);
      if (hg?.to === 'hero') expect(ITEMS.find((i) => i.id === hg.id)!.alcohol).toBeFalsy();
    }
  });
});

describe('NPC どうしで渡す', () => {
  it('会うと渡し、両方の頭の上に同じ印が出る。見えた記録の名前の順は、どちらが渡しても同じ', () => {
    const seen: string[] = [];
    for (const flip of [false, true]) {
      const s = day3(9);
      const [x, y] = aliveNpcs(s);
      const [a, b] = flip ? [y, x] : [x, y];
      for (const o of aliveNpcs(s)) if (o !== a && o !== b) placeIn(s, o, 'study');
      npcBag(s, a).push({ id: 'coffee', day: s.day, to: b });
      let done = false;
      for (let t = 0; t < 240_000 && !done; t += 100) {
        s.simTime += 100;
        // 主人公は 2 人のそばにいる（離れていると、見えた記録は出ない）
        s.actors.hero.pos = { ...s.actors[b].pos };
        const ev = tickNpcs(s, 100, true);
        if (npcBag(s, a).length) continue;
        done = true;
        expect(s.actors[a].bubble?.text).toBe(GIFT_MARK);
        expect(s.actors[b].bubble?.text).toBe(GIFT_MARK);
        for (const e of ev) if (e.type === 'gift') seen.push(`${e.npc}>${e.other}`);
      }
      expect(done, '同じ部屋にいれば渡す').toBe(true);
      expect(npcBag(s, a).length).toBe(0);
    }
    expect(seen.length).toBe(2);
    expect(seen[0]).toBe(seen[1]);
  });

  it('好きな物なら好感が上がり、苦手な物なら下がる', () => {
    const s = day3();
    const coco = aliveNpcs(s).find((n) => tasteOf(n, 'chips') === 'dislike')!;
    const a = aliveNpcs(s).find((n) => n !== coco)!;
    const like = rel(s, coco, a).like;
    npcBag(s, a).push({ id: 'chips', day: s.day, to: coco });
    npcHandOver(s, a, coco);
    expect(rel(s, coco, a).like).toBe(like + NPC_GIFT.rel.dislike);
  });

  it('渡せないまま日が過ぎた品・傷んだ品・相手がもういない品は、袋から消える', () => {
    const s = day3();
    const [a, b, c] = aliveNpcs(s);
    npcBag(s, a).push({ id: 'cake', day: s.day - 1, to: b }, { id: 'coffee', day: s.day, to: c });
    expect(carrying(s, a, b)).toBeUndefined();
    s.actors[c].alive = false;
    expect(carrying(s, a, c)).toBeUndefined();
  });
});

describe('主人公に渡す', () => {
  const setup = () => { const s = day3(); const a = aliveNpcs(s)[0]; addFriend(s, 'hero', a, 60, 'rescue'); npcBag(s, a).push({ id: 'chocolate', day: s.day, to: 'hero' }); return { s, a }; };

  it('受け取ると、その人の友好度が +1（本人）。主人公の袋には入らず、その日はもう誰からも来ない', () => {
    const { s, a } = setup();
    const f = friendOf(s, a), bag = lifeOf(s).bag.length;
    expect(giftForHero(s, a)?.item).toBe('chocolate');
    expect(takeHeroGift(s, a)).toBe(1);
    expect(friendOf(s, a)).toBe(f + 1);
    expect(lifeOf(s).bag.length).toBe(bag);
    const b = aliveNpcs(s)[1];
    addFriend(s, 'hero', b, 60, 'rescue');
    npcBag(s, b).push({ id: 'coffee', day: s.day, to: 'hero' });
    expect(giftForHero(s, b)).toBeNull();
  });

  it('敵視している人や、親しくも尊敬もしていない人は渡さない', () => {
    const { s, a } = setup();
    adjustRel(s, a, 'hero', { hostility: 60 });
    expect(giftForHero(s, a)).toBeNull();
    expect(heroWhy(day3(), a)).toBeNull();
  });
});

describe('言葉', () => {
  const PEOPLE = Object.entries(GIFT.people) as [NpcId, Record<string, string | [string, string]>][];
  const textOf = (v: string | [string, string]) => (Array.isArray(v) ? v[0] : v);

  it('22 人それぞれに、渡す言葉 4 つと受け取った時の一文 4 つ。同じ文は無く、英訳もある', () => {
    expect(PEOPLE.length).toBe(22);
    const all = PEOPLE.flatMap(([, L]) => ['thanks', 'won', 'respect', 'fond', 'hand', 'choco', 'cold', 'warm'].map((k) => textOf(L[k])));
    expect(all.every(Boolean)).toBe(true);
    expect(new Set(all).size).toBe(all.length);
    for (const x of all) expect((en as Record<string, string>)[x], x).toBeTruthy();
  });

  it('品の名前の後は必ず区切り（「毛布をもう一枚を」のような文にならない）。かっこ書きは口に出さない', () => {
    for (const [id, L] of PEOPLE) for (const k of ['thanks', 'won', 'respect', 'fond']) expect(textOf(L[k]), `${id} ${k}`).toMatch(/\{item\}[、。]/);
    for (const i of ITEMS) expect(fillItem('{item}、どうぞ。', i.id, true)).not.toMatch(/[（(]/);
  });

  it('温かい・冷たい・溶ける、は合う品だけ', () => {
    expect(feelOf('soup')).toBe('warm');
    expect(feelOf('cake')).toBe('cold');
    expect(feelOf('ration_choco')).toBe('choco');
    expect(FRIDGE_ITEMS.map((i) => feelOf(i.id))).not.toContain('warm');
    for (const id of ['rose', 'soap', 'chess', 'coffee'] as const) expect(feelOf(id)).toBe('hand');
  });
});
