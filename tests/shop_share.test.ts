/**
 * メダルの使い道の 2 本目（2026-12-06 本人案「メダルを優勝の鍵に」）：ワゴン・奈落棟の売店の品、メダルを分けてもらう・相手から渡してくる。
 */
import { describe, expect, it } from 'vitest';
import { freshState } from './helpers';
import { addFriend, formTrueAlliance, friendOf } from '../src/core/friendship';
import { FRIDGE_ITEMS, ITEMS, LIFE, buyItem, fridgeOf, giveItem, itemDef, lifeOf, personOf, shopItems, shopLine, shopOf, tasteOf, wagonLineup, type ItemId } from '../src/core/life';
import { SHARE, askShare, shareLines, shareVerdict, spontaneousShare, takeSpontaneous } from '../src/core/pieceShare';
import { POOL_IDS, type NpcId } from '../src/data/characters';
import lifeJson from '../src/data/life.json';

const R = 'npc_11_kisaragi' as NpcId;
const D = 'npc_07_tachibana' as NpcId;

describe('ワゴン・奈落棟の売店', () => {
  it('品は 3 か所に分かれ、冷蔵庫にはワゴン・売店の品が並ばない。値段はワゴン 2〜3・売店 1〜2', () => {
    expect(shopItems('wagon').length).toBe(14);
    expect(shopItems('canteen').length).toBe(9);
    for (const i of shopItems('wagon')) expect([2, 3]).toContain(i.price);
    for (const i of shopItems('canteen')) expect([1, 2]).toContain(i.price);
    const s = freshState(3);
    for (let d = 1; d < 8; d++) {
      s.day = d;
      for (const id of Object.keys(fridgeOf(s).stock)) expect(FRIDGE_ITEMS.some((i) => i.id === id), id).toBe(true);
    }
  });

  it('ワゴン・売店は毎朝 6 種類が 1 つずつ並び、同じ日は同じ並び', () => {
    const s = freshState(5);
    s.day = 2;
    const w = Object.keys(shopOf(s, 'wagon').stock);
    expect(w.length).toBe(LIFE.wagonKinds);
    expect(Object.keys(shopOf(s, 'wagon').stock)).toEqual(w);
    for (const id of w) expect(itemDef(id as ItemId).shop).toBe('wagon');
    expect(Object.keys(shopOf(s, 'canteen').stock).length).toBe(LIFE.canteenKinds);
    s.day = 3;
    expect(shopOf(s, 'wagon').day).toBe(3);
  });

  it('ワゴンは、続く 3 日のどこを取っても 14 品が全部並ぶ。見なかった日があっても同じ品（2026-12-28 本人）', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const days = Array.from({ length: 11 }, (_, i) => wagonLineup(seed, i + 1));
      for (const d of days) expect(new Set(d).size).toBe(LIFE.wagonKinds);
      for (let i = 0; i + 3 <= days.length; i++) expect(new Set(days.slice(i, i + 3).flat()).size, `${seed}:${i}`).toBe(shopItems('wagon').length);
    }
    const s = freshState(5);
    s.day = 7;
    expect(Object.keys(shopOf(s, 'wagon').stock).sort()).toEqual([...wagonLineup(s.seed, 7)].sort());
    // 前の版で並んだその日の品は、続きから始めても変わらない
    const old = { day: 7, stock: { rose: 1, chess: 0 }, taken: 1 };
    lifeOf(s).shops = { wagon: old };
    expect(shopOf(s, 'wagon')).toBe(old);
  });

  it('買うと値段のメダルが減って袋に入る。足りない・袋がいっぱい・売り切れ・売店は 1 日 3 つまで', () => {
    const s = freshState(7);
    s.day = 2;
    const [a, b] = Object.keys(shopOf(s, 'wagon').stock) as ItemId[];
    s.actors.hero.pieces = 10;
    expect(buyItem(s, 'wagon', a)).toBe('ok');
    expect(s.actors.hero.pieces).toBe(10 - itemDef(a).price!);
    expect(lifeOf(s).bag.map((x) => x.id)).toEqual([a]);
    expect(buyItem(s, 'wagon', a)).toBe('empty');
    s.actors.hero.pieces = 1;
    expect(buyItem(s, 'wagon', b)).toBe('poor');
    s.actors.hero.pieces = 10;
    expect(buyItem(s, 'wagon', b)).toBe('ok');
    const c = Object.keys(shopOf(s, 'canteen').stock)[0] as ItemId;
    expect(buyItem(s, 'canteen', c)).toBe('full');
    lifeOf(s).bag = [];
    const cs = Object.keys(shopOf(s, 'canteen').stock) as ItemId[];
    for (const id of cs.slice(0, 2)) { expect(buyItem(s, 'canteen', id)).toBe('ok'); lifeOf(s).bag = []; }
    expect(buyItem(s, 'canteen', cs[2])).toBe('ok'); lifeOf(s).bag = [];
    expect(buyItem(s, 'canteen', cs[3])).toBe('limit');
  });

  it('ワゴンの大好きな品は +12 で、その人だけの一言。好きは +6。売店の品は奈落棟の人に 1.5 倍', () => {
    const s = freshState(9);
    s.day = 2;
    lifeOf(s).bag.push({ id: 'rose', day: 2 });
    const f0 = friendOf(s, R);
    const r = giveItem(s, R, 'rose')!;
    expect(r.taste).toBe('love');
    expect(friendOf(s, R) - f0).toBe(LIFE.giftSpecial.love);
    expect(r.text).toBe(shopLine('rose', R)![0]);
    // 好き：ダニーと瓶入りプリン
    lifeOf(s).bag.push({ id: 'jar_pudding', day: 2 });
    const d0 = friendOf(s, D);
    giveItem(s, D, 'jar_pudding');
    expect(friendOf(s, D) - d0).toBe(LIFE.giftSpecial.like);
    // 奈落棟の人に、売店の便箋（ダニーの大好き）
    s.day = 3;
    s.actors[D].house = 'prison';
    lifeOf(s).bag.push({ id: 'letters', day: 3 });
    const d1 = friendOf(s, D);
    const g = giveItem(s, D, 'letters')!;
    expect(g.taste).toBe('love');
    expect(friendOf(s, D) - d1).toBe(Math.round(LIFE.gift.love * LIFE.prisonGift));
  });

  it('データ：大好きな品には全部その人の一言がある。ワゴン・売店の品の「好き」「ふつう」の返事が全員にあり、品の名前を入れる', () => {
    const any = (lifeJson as unknown as { giftAny: Record<string, Record<string, [string, string]>> }).giftAny;
    for (const id of POOL_IDS) {
      const p = personOf(id as NpcId)!;
      for (const it of p.love) if (itemDef(it).shop) expect(shopLine(it, id as NpcId), `${id}:${it}`).toBeTruthy();
      expect(any[id]?.like?.[0], id).toMatch(/\{item\}/);
      expect(any[id]?.normal?.[0], id).toMatch(/\{item\}/);
    }
    // ワゴンの品は、それぞれ大好きか好きな人が 1 人以上いる
    for (const i of shopItems('wagon')) expect(POOL_IDS.some((n) => ['love', 'like'].includes(tasteOf(n as NpcId, i.id))), i.id).toBe(true);
    expect(ITEMS.length).toBe(FRIDGE_ITEMS.length + 23);
  });
});

describe('メダルを分けてもらう・相手から渡してくる', () => {
  it('全員に頼んだ時の 3 通りと、自分から渡す時の台詞がある', () => {
    for (const id of POOL_IDS) {
      const L = shareLines(id as NpcId)!;
      expect(L, id).toBeTruthy();
      for (const k of ['yes', 'no', 'poor', 'give'] as const) expect(L[k][0].length, `${id}:${k}`).toBeGreaterThan(0);
      expect(L.yes[0]).toMatch(/\{n\}/);
      expect(L.give[0]).toMatch(/\{n\}/);
    }
  });

  it('手持ちが少ない人は「余裕がない」。1 人 1 日 1 回。もらっても友好度は動かない', () => {
    const s = freshState(11);
    s.day = 2;
    s.actors[D].pieces = SHARE.reserve;
    expect(shareVerdict(s, D).kind).toBe('poor');
    s.actors[D].pieces = 12;
    const f0 = friendOf(s, D);
    const h0 = s.actors.hero.pieces;
    const r = askShare(s, D);
    expect(['yes', 'no']).toContain(r.kind);
    if (r.kind === 'yes') expect(s.actors.hero.pieces).toBe(h0 + r.n);
    expect(friendOf(s, D)).toBe(f0);
    expect(askShare(s, D).kind).toBe('again');
  });

  it('仲が良いほど・同盟ほどくれやすく、真同盟は必ずくれる。何度も頼むと好感が下がる', () => {
    let low = 0, high = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const a = freshState(seed); a.day = 2; a.actors[D].pieces = 10;
      if (shareVerdict(a, D).kind === 'yes') low++;
      const b = freshState(seed); b.day = 2; b.actors[D].pieces = 10;
      addFriend(b, 'hero', D, 70);
      if (shareVerdict(b, D).kind === 'yes') high++;
    }
    expect(high).toBeGreaterThan(low);
    const s = freshState(13); s.day = 2; s.actors[D].pieces = 10;
    addFriend(s, 'hero', D, 100);
    formTrueAlliance(s, D);
    expect(shareVerdict(s, D).kind).toBe('yes');
    const t = freshState(14); t.actors[R].pieces = 30;
    const like0 = t.actors[R].rel.hero.like;
    for (let d = 1; d <= SHARE.pesterFrom; d++) { t.day = d; askShare(t, R); }
    expect(t.actors[R].rel.hero.like).toBeLessThan(like0);
  });

  it('自分から渡してくるのは、仲の良い人・同盟の仲間で、主人公の手持ちが少ない時か奈落棟にいる時だけ。2 日あける', () => {
    const s = freshState(15);
    s.day = 3;
    s.actors.hero.pieces = 8;
    for (const n of POOL_IDS) if (s.actors[n]) { addFriend(s, 'hero', n as NpcId, 90); s.actors[n].pieces = 12; }
    for (const n of POOL_IDS) if (s.actors[n]) expect(spontaneousShare(s, n as NpcId)).toBe(0);
    s.actors.hero.pieces = 1;
    const givers = POOL_IDS.filter((n) => s.actors[n] && spontaneousShare(s, n as NpcId) > 0);
    expect(givers.length).toBeGreaterThan(0);
    const g = givers[0] as NpcId;
    const n = spontaneousShare(s, g);
    expect(takeSpontaneous(s, g, n)).toBe(n);
    expect(spontaneousShare(s, g)).toBe(0);
    s.day = 4;
    expect(spontaneousShare(s, g)).toBe(0);
    // 仲の浅い人は渡してこない
    const u = freshState(16); u.day = 3; u.actors.hero.pieces = 0;
    for (const n of POOL_IDS) if (u.actors[n]) { u.actors[n].pieces = 12; expect(spontaneousShare(u, n as NpcId)).toBe(0); }
  });
});
