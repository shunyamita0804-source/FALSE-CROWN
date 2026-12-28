/**
 * 生活パートのイベント第1弾（冷蔵庫・差し入れ・夜の訪問・トイレシャワーのハプニング）の決まり。
 */
import { describe, expect, it } from 'vitest';
import { freshState } from './helpers';
import { friendOf, respectOf } from '../src/core/friendship';
import { LIFE, ITEMS, applyMishap, mishapAnswer, mishapGather, mishapOpen, finishNight, nightRomance, fridgeOf, giveItem, knownTaste, lifeOf, lifeFriend, mishapPending, nightNeed, nightVerdict, personOf, sorryMishap, takeFromFridge, tasteOf } from '../src/core/life';
import { NPC_IDS, NPC_BY_ID, POOL_IDS } from '../src/data/characters';
import { canEnter } from '../src/world/access';
import { homeOf, knockable, livingRoomOf } from '../src/world/rooms';
import lifeJson from '../src/data/life.json';
import type { GameState } from '../src/core/types';

const V = 'npc_08_dojima';
const C = 'npc_03_kurose';
const E = 'npc_09_asahina';

function setFriend(s: GameState, npc: string, v: number) {
  (s.friend ??= {})[npc as 'npc_08_dojima'] = v;
}

describe('データ', () => {
  it('11 人全員に好物・差し入れの台詞・夜の第1話・断り方があり、品の ID は表にある', () => {
    const ids = new Set(ITEMS.map((i) => i.id));
    for (const id of POOL_IDS) {
      const p = personOf(id)!;
      expect(p, id).toBeTruthy();
      for (const x of [...p.love, ...p.like, ...p.dislike]) expect(ids.has(x), `${id}:${x}`).toBe(true);
      expect(p.love.length).toBeGreaterThan(0);
      for (const k of ['love', 'like', 'normal', 'dislike'] as const) expect(p.gift[k][0].length).toBeGreaterThan(0);
      expect(p.night.stories.length).toBeGreaterThan(0);
      expect(p.night.stories[0].options.length).toBe(2);
      expect(p.night.refuse[0].length).toBeGreaterThan(0);
    }
  });

  it('ハプニングの反応は全員分ある（女性 3 人＋男性 7 人、ほかはロザリー）', () => {
    const m = (lifeJson as { mishap: Record<string, unknown> }).mishap;
    for (const id of POOL_IDS) expect(m[id], id).toBeTruthy();
  });

  it('台詞の話し手は、その人・主人公・地の文だけ', () => {
    for (const id of POOL_IDS) {
      for (const st of personOf(id)!.night.stories) {
        for (const l of [...st.pre, ...st.post, ...(st.romance ?? []), ...st.options.flatMap((o) => o.lines)]) expect([id, 'hero', 'narrator']).toContain(l.s);
      }
    }
  });

  it('エミリー（19歳）は酒が苦手、ユリウスも酒が苦手、ヴィクターはビールが大好き', () => {
    expect(tasteOf(E, 'beer')).toBe('dislike');
    expect(tasteOf('npc_02_kanzaki', 'whisky')).toBe('dislike');
    for (const id of [E, 'npc_16_yulia', 'npc_02_kanzaki'] as const) for (const it of ['beer', 'wine', 'whisky', 'vintage_wine', 'vintage_whisky'] as const) expect(tasteOf(id, it), `${id}:${it}`).toBe('dislike');
    expect(tasteOf(V, 'beer')).toBe('love');
  });
});

describe('冷蔵庫', () => {
  it('1 つ 1 メダルで買う（2026-12-06）。1 日 4 つまで、持てるのは 2 つまで、メダルが無ければ買えない。翌日は買い直せる', () => {
    const s = freshState(3);
    const f = fridgeOf(s);
    const stocked = ITEMS.map((i) => i.id).filter((id) => (f.stock[id] ?? 0) > 0);
    expect(stocked.length).toBeGreaterThan(0);
    const id = stocked[0];
    for (const x of stocked) f.stock[x] = 9;
    s.actors.hero.pieces = 5;
    expect(takeFromFridge(s, id, true)).toBe('ok');
    expect(takeFromFridge(s, id, false)).toBe('ok');
    expect(takeFromFridge(s, id, true)).toBe('ok');
    expect(takeFromFridge(s, id, true)).toBe('full');
    expect(takeFromFridge(s, id, false)).toBe('ok');
    expect(takeFromFridge(s, id, false)).toBe('limit');
    expect(s.actors.hero.pieces).toBe(1);
    expect(lifeOf(s).bag.length).toBe(2);
    s.day += 1;
    lifeOf(s).bag.length = 0;
    s.actors.hero.pieces = 0;
    for (const x of Object.keys(fridgeOf(s).stock)) fridgeOf(s).stock[x as 'beer'] = 3;
    expect(takeFromFridge(s, Object.keys(fridgeOf(s).stock)[0] as 'beer', true)).toBe('poor');
    s.actors.hero.pieces = 5;
    s.day += 1;
    const f2 = fridgeOf(s);
    expect(f2.taken).toBe(0);
  });

  it('同じ日なら何度開いても同じ品が並ぶ（読み込み直しても変わらない）', () => {
    const a = freshState(5);
    const b = freshState(5);
    expect(Object.keys(fridgeOf(a).stock).sort()).toEqual(Object.keys(fridgeOf(b).stock).sort());
  });

  it('ケーキは翌日には傷んで消える。ビールは持ち越せる', () => {
    const s = freshState(4);
    lifeOf(s).bag.push({ id: 'cake', day: s.day }, { id: 'beer', day: s.day });
    s.day += 1;
    expect(lifeOf(s).bag.map((b) => b.id)).toEqual(['beer']);
  });
});

describe('差し入れ', () => {
  it('大好き +8・苦手 −2。1 人に 1 日 1 回', () => {
    const s = freshState(6);
    setFriend(s, V, 30);
    lifeOf(s).bag.push({ id: 'beer', day: s.day }, { id: 'cake', day: s.day });
    const r = giveItem(s, V, 'beer')!;
    expect(r.taste).toBe('love');
    // メダルで買った品の分は、性格で変えない（2026-12-06）
    expect(r.delta).toBe(LIFE.gift.love);
    expect(friendOf(s, V)).toBe(30 + r.delta);
    expect(giveItem(s, V, 'cake')).toBeNull();
    expect(lifeOf(s).known[V]?.beer).toBe('love');
    setFriend(s, E, 30);
    lifeOf(s).bag.push({ id: 'wine', day: s.day });
    const r2 = giveItem(s, E, 'wine')!;
    expect(r2.taste).toBe('dislike');
    expect(friendOf(s, E)).toBe(28);
  });

  it('苦手な物は、誰に・奈落棟で・続けて渡しても、友好度が 2 下がる。喜ぶ顔はしない（2026-12-28 本人）', () => {
    for (const id of POOL_IDS) {
      for (const item of personOf(id)!.dislike) {
        const s = freshState(6);
        // この回の抽選にいない人は、いる人の体を借りて確かめる
        s.actors[id] ??= { ...structuredClone(s.actors[V]), id };
        s.actors[id].house = 'prison';
        for (const day of [2, 3]) {
          s.day = day;
          setFriend(s, id, 30);
          lifeOf(s).bag.push({ id: item, day });
          const r = giveItem(s, id, item)!;
          expect(r.delta, `${id}:${item}`).toBe(-2);
          expect(['smile', 'smirk', 'blush'], `${id}:${item}`).not.toContain(r.expr);
          expect(knownTaste(s, id, item)).toBe('dislike');
        }
      }
    }
  });

  it('苦手な物が無いのはダニーだけ', () => {
    expect(POOL_IDS.filter((id) => !personOf(id)!.dislike.length)).toEqual(['npc_07_tachibana']);
  });

  it('生活で上がる友好度は 1 人 1 日 20 まで（品を渡す分）。会話や夜の話の分は 1 回 2 まで', () => {
    const s = freshState(7);
    setFriend(s, C, 20);
    const e = lifeFriend(s, C, 10, 'night:x');
    expect(e).toBeGreaterThan(0);
    expect(e).toBeLessThanOrEqual(2);
    lifeFriend(s, C, 15, 'lifeGift:a');
    lifeFriend(s, C, 15, 'lifeGift:b');
    const f1 = friendOf(s, C);
    expect(f1).toBeLessThanOrEqual(20 + LIFE.dailyCap + e);
    expect(f1).toBeGreaterThanOrEqual(20 + LIFE.dailyCap);
    s.day += 1;
    lifeFriend(s, C, 5, 'lifeGift:c');
    expect(friendOf(s, C)).toBe(f1 + 5);
  });
});

describe('夜の訪問', () => {
  it('友好度が足りないと断られ、同じ夜に同じ人は 2 度叩けない', () => {
    const s = freshState(8);
    s.phase = 'curfew';
    setFriend(s, C, 10);
    expect(nightVerdict(s, C)).toEqual({ ok: false, why: 'friend' });
  });

  it('足りれば第1話。夜の話で少し仲が深まる（2026-12-23）。その夜はもう訪ねられない', () => {
    const s = freshState(9);
    s.phase = 'curfew';
    setFriend(s, C, 30);
    const v = nightVerdict(s, C);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.story?.id).toBe('night_kurose_1');
    finishNight(s, C, v.story, false, { friend: 1 });
    expect(friendOf(s, C)).toBeGreaterThan(30);
    expect(friendOf(s, C)).toBeLessThanOrEqual(30 + 4); // 2026-12-23 本人：出来事でも 1〜2 ずつ動く（1 日 4 まで）
    expect(nightVerdict(s, C)).toEqual({ ok: false, why: 'done' });
    s.day += 1;
    const v2 = nightVerdict(s, C);
    expect(v2.ok && v2.story).toBe(null);
  });

  it('夜更かしの人（ヴィクター）は少し低い友好度でも入れてくれる。大好きな物をもらった日はさらに下がる', () => {
    const s = freshState(10);
    const v0 = nightNeed(s, V);
    expect(v0).toBeLessThan(LIFE.nightMin);
    lifeOf(s).gifted[`${s.day}:${V}`] = 'love';
    expect(nightNeed(s, V)).toBe(v0 - LIFE.nightFavBonus);
  });

  it('裏の性格：情の深い人は入れてくれやすく、疑い深い人は入れてくれにくい', () => {
    const s = freshState(15);
    const p = NPC_BY_ID[C].personality;
    const keep = { ...p };
    p.warmth = 90; p.suspicion = 10;
    const warm = nightNeed(s, C);
    p.warmth = 10; p.suspicion = 90;
    const cold = nightNeed(s, C);
    Object.assign(p, keep);
    expect(warm).toBeLessThan(cold);
  });

  it('消灯後、生活棟の主人公は廊下へ出られ、個室の扉を叩ける。夜の訪問を終えた夜は出られない', () => {
    const s = freshState(11);
    s.phase = 'curfew';
    expect(homeOf(s, 'hero')).toBe(livingRoomOf('hero'));
    expect(canEnter(s, 'hero', 'living_hallway')).toBe(true);
    expect(canEnter(s, 'hero', 'dining')).toBe(false);
    expect(canEnter(s, V, 'living_hallway')).toBe(false);
    s.actors.hero.pos.room = 'living_hallway';
    expect(knockable(s, livingRoomOf(V))).toBe(true);
    lifeOf(s).nightDay = s.day;
    expect(canEnter(s, 'hero', 'living_hallway')).toBe(false);
  });
});

describe('トイレ・シャワーのハプニング', () => {
  it('異性用は「それでも入る」を選んだ部屋だけ入れる', () => {
    const s = freshState(12);
    s.hero.gender = 'm';
    s.phase = 'morning';
    expect(canEnter(s, 'hero', 'toilet_female')).toBe(false);
    s.flags.trespass = 'toilet_female';
    expect(canEnter(s, 'hero', 'toilet_female')).toBe(true);
    expect(canEnter(s, 'hero', 'shower_female')).toBe(false);
  });

  it('人によって反応が違う：ロザリーは思わせぶりに流す（シャワーでは「一緒に浴びる？」）、ヘレナは大きく下がる、エミリー・ココは気にしない', () => {
    const s = freshState(13);
    for (const id of NPC_IDS) setFriend(s, id, 50);
    const R = 'npc_11_kisaragi';
    const r = applyMishap(s, 'toilet_female', R, false, [R]);
    expect(friendOf(s, R)).toBeGreaterThanOrEqual(46);
    expect(r.gossipTo.length).toBe(0);
    const s2 = freshState(13);
    const sh = applyMishap(s2, 'shower_female', R, true, [R]);
    expect(sh.lines[0].t).toContain('一緒に浴びる');
    expect(r.lines[0].t).not.toContain('一緒に浴びる');
    const Ch = 'npc_05_shiraishi';
    applyMishap(s, 'toilet_female', Ch, false, [Ch]);
    expect(friendOf(s, Ch)).toBeGreaterThanOrEqual(46);
    expect(friendOf(s, Ch)).toBeLessThan(50);
    for (const n of [E, C]) {
      const f0 = friendOf(s, n);
      applyMishap(s, 'toilet_female', n, false, [n]);
      expect(friendOf(s, n), n).toBeGreaterThanOrEqual(f0 - 2);
    }
  });

  it('台詞はトイレとシャワー、1 回目と 2 回目からで違う。全員分ある', () => {
    const m = (lifeJson as unknown as { mishap: Record<string, { scenes: Record<string, { r: { t: string }[]; x: { t: string } }>; now: Record<string, { t: string }[]> }> }).mishap;
    for (const id of POOL_IDS) {
      const seen = new Set<string>();
      for (const k of ['t1', 't2', 's1', 's2']) {
        expect(m[id].scenes[k].r.length, `${id} ${k}`).toBeGreaterThan(0);
        seen.add(m[id].scenes[k].r[0].t + m[id].scenes[k].x.t);
      }
      expect(seen.size, id).toBe(4);
      for (const k of ['sorry', 'joke']) { expect(m[id].now[k].length).toBe(2); expect(m[id].now[k][0].t).not.toBe(m[id].now[k][1].t); }
    }
    const s = freshState(15);
    const o1 = mishapOpen(s, 'toilet_female', E, false);
    expect(o1.scene).toBe('t1');
    s.day += 1;
    expect(mishapOpen(s, 'shower_female', E, true).scene).toBe('s2');
  });

  it('主人公の 3 択で返事と下がり方が変わる：すぐ謝ると半分、軽口は相手しだい（ロザリーは下がらず、ヘレナは 2 倍）', () => {
    const H = 'npc_15_helena';
    const R = 'npc_11_kisaragi';
    const run = (npc: typeof H | typeof R | 'npc_04_mido', pick: 'sorry' | 'excuse' | 'joke') => {
      const s = freshState(16);
      setFriend(s, npc, 60);
      const o = mishapOpen(s, 'shower_female', npc, true);
      const r = mishapAnswer(s, 'shower_female', npc, o.scene, [npc], pick);
      return { s, lost: 60 - friendOf(s, npc), text: r.lines[0].t, gather: r.gather };
    };
    const M = 'npc_04_mido';
    const ex = run(M, 'excuse'), so = run(M, 'sorry'), jo = run(M, 'joke');
    expect(so.lost).toBeLessThan(ex.lost);
    expect(jo.lost).toBeGreaterThan(ex.lost);
    expect(new Set([ex.text, so.text, jo.text]).size).toBe(3);
    expect(run(R, 'joke').lost).toBe(0);
    expect(run(R, 'excuse').lost).toBeGreaterThan(0);
    // その場で謝ったら、後から謝る件は残らない
    expect(mishapPending(so.s, M)).toBe(false);
    expect(mishapPending(ex.s, M)).toBe(true);
    // ヘレナ：シャワーは 1 回目から集合の説教。同じ棟の男性が並ばされて、少し下がる。トイレの 1 回目は説教なし
    expect(run(H, 'excuse').gather).toBe('B');
    expect(ex.gather).toBeUndefined();
    const s = freshState(17);
    expect(applyMishap(s, 'toilet_female', H, false, [H]).gather).toBeUndefined();
    const men = NPC_IDS.filter((n) => s.actors[n]?.alive && NPC_BY_ID[n].gender === 'm');
    for (const n of men) { setFriend(s, n, 50); s.actors[n].house = s.actors.hero.house; }
    const g = mishapGather(s, H, 'A');
    expect(g.lined.sort()).toEqual([...men].sort());
    expect(g.lines.length).toBeGreaterThanOrEqual(3 + Math.min(2, men.length));
    for (const n of men) expect(friendOf(s, n), n).toBeLessThan(50);
  });

  it('シャワーはトイレより重い。謝ると半分ほど戻り、2 回目は戻らない', () => {
    const Ch = 'npc_04_mido';
    const t = freshState(14);
    setFriend(t, Ch, 50);
    applyMishap(t, 'toilet_female', Ch, false, [Ch]);
    const s = freshState(14);
    setFriend(s, Ch, 50);
    applyMishap(s, 'shower_female', Ch, true, [Ch]);
    const low = friendOf(s, Ch);
    expect(low).toBeLessThan(friendOf(t, Ch));
    expect(mishapPending(s, Ch)).toBe(true);
    sorryMishap(s, Ch);
    const back = friendOf(s, Ch);
    expect(back).toBeGreaterThan(low);
    expect(back).toBeLessThan(50);
    expect(mishapPending(s, Ch)).toBe(false);
    s.day += 1;
    applyMishap(s, 'toilet_female', Ch, false, [Ch]);
    const after = friendOf(s, Ch);
    sorryMishap(s, Ch);
    expect(friendOf(s, Ch)).toBe(after);
  });
});

describe('夜の訪問の段階（本人の案 2026-11-30）', () => {
  it('全員に 20・50（10億円の使い道）・80（身の上の話）の話がある（距離感の段にそろえた、2026-12-06）', () => {
    for (const id of POOL_IDS) expect(personOf(id)!.night.stories.map((x) => x.min), id).toEqual([20, 50, 80]);
  });

  it('友好度が届くまで次の段の話は出ない。届けば 1 夜に 1 話ずつ進む', () => {
    const s = freshState(16);
    s.phase = 'curfew';
    setFriend(s, C, 52);
    const a = nightVerdict(s, C);
    expect(a.ok && a.story?.id).toBe('night_kurose_1');
    if (a.ok) finishNight(s, C, a.story, false);
    s.day += 1;
    setFriend(s, C, 52);
    const b = nightVerdict(s, C);
    expect(b.ok && b.story?.id).toBe('night_kurose_2');
    if (b.ok) finishNight(s, C, b.story, false);
    s.day += 1;
    setFriend(s, C, 79);
    const c = nightVerdict(s, C);
    expect(c.ok && c.story).toBe(null);
    setFriend(s, C, 80);
    const d = nightVerdict(s, C);
    expect(d.ok && d.story?.id).toBe('night_kurose_3');
  });

  it('恋愛っぽい一言は異性の時だけ。既婚の人（ダニー・アルバート）と、ヴィクター・リチャードには無い', () => {
    const s = freshState(17);
    const st = (id: string, n: number) => personOf(id as 'npc_08_dojima')!.night.stories[n];
    s.hero.gender = 'm';
    expect(nightRomance(s, C, st(C, 1)).length).toBeGreaterThan(0);
    expect(nightRomance(s, 'npc_02_kanzaki', st('npc_02_kanzaki', 1))).toEqual([]);
    s.hero.gender = 'f';
    expect(nightRomance(s, C, st(C, 1))).toEqual([]);
    expect(nightRomance(s, 'npc_02_kanzaki', st('npc_02_kanzaki', 2)).length).toBeGreaterThan(0);
    for (const id of ['npc_07_tachibana', 'npc_12_kuze', 'npc_08_dojima', 'npc_04_mido']) {
      for (const x of personOf(id as 'npc_08_dojima')!.night.stories) expect(x.romance, x.id).toBeUndefined();
    }
  });

});

describe('奈落棟の人への差し入れと頼まれごと（本人の案 2026-11-30）', () => {
  it('奈落棟の人への差し入れは効きが大きい', () => {
    const a = freshState(30);
    const b = freshState(30);
    for (const s of [a, b]) { setFriend(s, C, 30); lifeOf(s).bag.push({ id: 'cake', day: s.day }); }
    b.actors[C].house = 'prison';
    const ra = giveItem(a, C, 'cake')!;
    const rb = giveItem(b, C, 'cake')!;
    expect(rb.delta).toBeGreaterThan(ra.delta);
  });

  it('奈落棟へ移る仲のいい人が大好きな物を頼み、届けるとお礼の分が足される。翌日の集合を過ぎると消える', async () => {
    const { makeRequests, expireRequests } = await import('../src/core/life');
    const s = freshState(31);
    for (const id of NPC_IDS) setFriend(s, id, 20);
    setFriend(s, C, 50);
    s.actors[C].house = 'prison';
    s.actors[V].house = 'prison';
    const asks = makeRequests(s);
    expect(asks).toEqual([{ npc: C, item: 'cake' }]);
    expect(makeRequests(s)).toEqual([]);
    s.day += 1;
    lifeOf(s).bag.push({ id: 'cake', day: s.day });
    const r = giveItem(s, C, 'cake')!;
    expect(r.kept).toBe(true);
    expect(lifeOf(s).requests?.[C]).toBeUndefined();
    // 届けなかった頼みごとは、翌日の集合の後に消える
    s.actors[E].house = 'prison';
    setFriend(s, E, 60);
    makeRequests(s);
    expect(lifeOf(s).requests?.[E]).toBeTruthy();
    expireRequests(s);
    expect(lifeOf(s).requests?.[E]).toBeTruthy();
    s.day += 1;
    expireRequests(s);
    expect(lifeOf(s).requests?.[E]).toBeUndefined();
  });

  it('主人公が奈落棟にいる時は頼まれない', async () => {
    const { makeRequests } = await import('../src/core/life');
    const s = freshState(32);
    setFriend(s, C, 60);
    s.actors[C].house = 'prison';
    s.actors.hero.house = 'prison';
    expect(makeRequests(s)).toEqual([]);
  });
});
