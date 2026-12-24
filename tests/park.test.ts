import { describe, expect, it } from 'vitest';
import { applyParkSocial } from '../src/core/match_social';
import { mainOpts } from '../src/core/day1proto';
import { Rng } from '../src/core/rng';
import { buildCtx } from '../src/core/runner';
import { POOL_IDS, type CharId } from '../src/data/characters';
import type { GameState } from '../src/core/types';
import {
  PARK, PARK_CONF, PARK_ITEM, PARK_ITEMS, PARK_LOTS, parkCrowdAt, parkDist, parkFree, parkJumpPrice, parkAskPrice, parkNear, parkRough, parkSeat, parkTalksLeft, parkTellSay,
  type ParkMove, type ParkState,
} from '../src/matches/park';
import { freshState } from './helpers';

const A = PARK_CONF.approved, P = PARK_CONF.provisional;
const FIVE: CharId[] = ['hero', 'npc_03_kurose', 'npc_02_kanzaki', 'npc_04_mido', 'npc_11_kisaragi'];
const init = (ps: CharId[] = FIVE, seed = 1, opts: Record<string, unknown> = {}) => PARK.init(ps, Rng.from(seed), { priority: ps, ...opts }) as ParkState;
const auto = (s: ParkState, g: GameState, rng: Rng, stop: () => boolean = () => false, hold: CharId[] = []) => {
  for (let i = 0; i < 6000 && !PARK.done(s) && !stop(); i++) {
    const p = PARK.pending(s).find((x) => !hold.includes(x));
    if (!p) return;
    const m = PARK.ai(PARK.view(s, p), buildCtx(g, p, 'park', rng));
    if (!PARK.validate(s, p, m)) throw Error(JSON.stringify([s.phase, p, m]));
    PARK.submit(s, p, m);
  }
};
/** 主人公が実際に遊ぶ形で、その段まで進める */
const liveTo = (phase: string, r: number, seed = 1, opts = {}) => {
  const s = init(FIVE, seed, opts), g = freshState(seed);
  PARK.live!(s);
  auto(s, g, Rng.from(seed), () => s.phase === phase && s.pub.r === r);
  expect([s.phase, s.pub.r]).toEqual([phase, r]);
  return s;
};

describe('クラウン・パークの決まり', () => {
  it('候補の誰が残っていても、5 人で 12 ラウンド最後まで進む', () => {
    for (let i = 0; i < 30; i++) {
      const r = Rng.from(50 + i), ps: CharId[] = [...(i % 2 ? ['hero' as CharId] : []), ...r.shuffle([...POOL_IDS]).slice(0, i % 2 ? 4 : 5)];
      const s = init(ps, i);
      auto(s, freshState(1), Rng.from(i));
      expect(PARK.done(s)).toBe(true);
      expect(s.pub.board).toHaveLength(A.rounds);
      expect(PARK.ranking(s).flat().sort()).toEqual([...ps].sort());
    }
  });
  it('その日に置いた物の客だけを足す。置いた物は動かず、同じ物は 1 個まで', () => {
    const s = init();
    auto(s, freshState(1), Rng.from(3));
    for (const p of s.players) {
      const me = parkSeat(s, p), placed = me.hist.filter((x) => x.t === 'place') as { it: string; c: number; r: number }[];
      expect(new Set(placed.map((x) => x.it)).size).toBe(placed.length);
      expect(new Set(placed.map((x) => x.c)).size).toBe(placed.length);
      expect(me.total).toBe(me.days.slice(1).reduce((a, b) => a + b, 0));
      for (let r = 1; r <= A.rounds; r++) if (!placed.some((x) => x.r === r)) expect(me.days[r]).toBe(0);
      expect(me.gold).toBeGreaterThanOrEqual(0);
    }
  });
  it('一番よいマスが最大で、離れるほど減る。空の気球はどこでも同じ', () => {
    const s = init();
    for (const it of PARK_ITEMS) {
      const best = s.truth.best[it.id];
      expect(parkFree(s.pub)).toContain(best);
      expect(parkCrowdAt(s.truth, it.id, best)).toBe(s.truth.peak[it.id]);
      for (const c of parkFree(s.pub)) if (c !== best) expect(parkCrowdAt(s.truth, it.id, c)).toBeLessThanOrEqual(s.truth.peak[it.id]);
      for (const c of parkFree(s.pub)) if (parkDist(c, best) >= 4) expect(parkCrowdAt(s.truth, it.id, c)).toBeLessThan(s.truth.peak[it.id] * 0.4);
    }
    expect(parkCrowdAt(s.truth, 'balloon', 1)).toBe(parkCrowdAt(s.truth, 'balloon', 20));
  });
  it('雨の日は屋外が減り屋内が増える。隣の組み合わせは置いた日に足される', () => {
    const s = init();
    auto(s, freshState(1), Rng.from(1), () => s.phase === 'place');
    const pair = s.truth.combos.find((c) => c[2] > 0)!, a = parkFree(s.pub).find((c) => parkNear(c).some((n) => parkFree(s.pub).includes(n)))!, b = parkNear(a).find((n) => parkFree(s.pub).includes(n))!;
    const me = parkSeat(s, 'hero');
    me.park[a] = pair[0]; me.own.push(pair[0]); me.gold = 999;
    s.pub.rain = true;
    PARK.submit(s, 'hero', { t: 'place', it: pair[1], c: b });
    auto(s, freshState(1), Rng.from(1), () => s.phase === 'open');
    const cr = me.last!;
    expect(cr.combos.some((c) => c.pair[2] === pair[2] && c.a === b)).toBe(true);
    if (PARK_ITEM[pair[1]].ind) expect(cr.rain).toBeGreaterThan(0); else expect(cr.rain).toBeLessThan(0);
  });
  it('大画面は 10 人単位で、最後の 2 ラウンドは伏せる', () => {
    const s = init();
    auto(s, freshState(1), Rng.from(8));
    s.pub.board.forEach((b, i) => {
      if (i + 1 >= A.hideFrom) { expect(b.tot).toBeNull(); expect(b.day).toBeNull(); }
      else for (const p of s.players) { expect(b.tot![p]).toBe(parkRough(s.truth.rows[i].tot[p]!)); expect(b.tot![p]! % 10).toBe(0); }
    });
  });
  it('同点は、アセンブルパズルの順位で決まる', () => {
    const s = init(FIVE, 1, { priority: ['npc_04_mido', 'hero', 'npc_11_kisaragi', 'npc_03_kurose', 'npc_02_kanzaki'] });
    for (const p of s.players) parkSeat(s, p).total = 100;
    expect(PARK.ranking(s).flat()).toEqual(['npc_04_mido', 'hero', 'npc_11_kisaragi', 'npc_03_kurose', 'npc_02_kanzaki']);
  });
});

describe('見えてはいけない情報', () => {
  it('試合の間の view に、答え・嘘の印・他人の持ち物・オークションの上限が入らない', () => {
    const s = init(), g = freshState(1), rng = Rng.from(5);
    const look = () => {
      for (const p of s.players) {
        const v = PARK.view(s, p), txt = JSON.stringify(v);
        if (s.phase === 'result' || s.phase === 'done') { expect(v.result).toBeTruthy(); continue; }
        expect(v.result).toBeUndefined();
        expect(txt).not.toMatch(/"(best|peak|wob|limit|lies|truth|seats)"/);
        // 人から聞いた話に、嘘だという印は付かない（自分のついた嘘だけ分かる）
        expect(JSON.stringify(v.seat)).not.toMatch(/"lie"/);
        expect(v.pub.board.length).toBeLessThanOrEqual(s.pub.r);
      }
    };
    for (let i = 0; i < 6000 && !PARK.done(s); i++) { look(); const p = PARK.pending(s)[0]; PARK.submit(s, p, PARK.ai(PARK.view(s, p), buildCtx(g, p, 'park', rng))); }
    expect(PARK.done(s)).toBe(true);
  });
  it('NPC の考えに、主人公だけを狙う・助ける分岐が無い（席の名前を入れ替えても同じ手になる）', async () => {
    const { readFileSync } = await import('node:fs');
    expect(readFileSync('src/matches/park_ai.ts', 'utf8')).not.toMatch(/'hero'/);
  });
});

describe('オークションとメダル', () => {
  it('5・9 ラウンド目の前に 4 品ずつ。直前に全員へ配り、落とせるのは 1 回に 1 人 1 つ', () => {
    const s = init();
    const lots = P.auctionAt.flatMap((r) => s.pub.lots[r]);
    expect(lots).toHaveLength(8);
    expect(new Set(lots).size).toBe(PARK_LOTS.length);
    auto(s, freshState(1), Rng.from(2));
    for (const r of P.auctionAt) { const w = s.pub.sold.filter((x) => x.r === r && x.who).map((x) => x.who); expect(new Set(w).size).toBe(w.length); }
  });
  it('主人公は決まった値だけ出せて、払うのは落とした時だけ。先頭の間は重ねて出せない', () => {
    const s = liveTo('auction', 5), me = parkSeat(s, 'hero'), g0 = me.gold, a = s.auction!;
    const v = parkAskPrice(a);
    expect(PARK.validate(s, 'hero', { t: 'bid', v: v + 1 })).toBe(false);
    expect(PARK.validate(s, 'hero', { t: 'bid', v: parkJumpPrice(a) })).toBe(true);
    PARK.submit(s, 'hero', { t: 'bid', v });
    expect(PARK.validate(s, 'hero', { t: 'bid', v: parkAskPrice(a) })).toBe(false);
    expect(me.gold).toBe(g0);
    for (const p of s.players) a.limit[p] = 0;
    while (!a.sold) PARK.submit(s, 'hero', { t: 'tick' });
    expect(me.gold).toBe(g0 - v);
    expect(me.own).toContain(a.lot);
    if (a.survey) { expect(PARK.validate(s, 'hero', { t: 'next' })).toBe(false); PARK.submit(s, 'hero', { t: 'survey', it: PARK_ITEMS.find((i) => !Object.values(me.park).includes(i.id))!.id }); }
    PARK.submit(s, 'hero', { t: 'next' });
    expect(s.auction!.out).toBe(true);
  });
  it('メダルは 1 枚 5 ゴールド。上限は無く、代金は手持ちから引かれる。ルールの文も同じ額', () => {
    const g = freshState(1);
    g.actors.hero.pieces = 4;
    const s = init(FIVE, 1, { bank: { hero: 4 } });
    for (let i = 0; i < 4; i++) PARK.submit(s, 'hero', { t: 'desk' });
    expect(PARK.validate(s, 'hero', { t: 'desk' })).toBe(false);
    expect(parkSeat(s, 'hero').gold).toBe(A.base + 20);
    expect(PARK.rules[6]).toContain('メダル1枚を5ゴールド');
    PARK.settle!(g, s);
    PARK.settle!(g, s);
    expect(g.actors.hero.pieces).toBe(0);
  });
});

describe('会話（主人公が遊ぶ時）', () => {
  const talkable = (s: ParkState) => FIVE.slice(1).find((p) => PARK.validate(s, 'hero', { t: 'ask', to: p, q: 'item', it: 'wheel' }))!;
  it('話せるのは 1 ラウンドに全員合わせて 5 回まで。聞いた話は端末に残る', () => {
    const s = liveTo('talk', 2), [a, b] = FIVE.slice(1), its = ['wheel', 'coaster', 'rest', 'bear'] as const;
    s.want = null;
    // 同じ人に続けて聞いてもよい
    for (const it of its) { PARK.submit(s, 'hero', { t: 'ask', to: a, q: 'item', it }); expect(s.reply!.says).toHaveLength(1); }
    expect(parkTalksLeft(s)).toBe(1);
    PARK.submit(s, 'hero', { t: 'ask', to: b, q: 'item', it: 'drop' });
    for (const p of FIVE.slice(1)) expect(PARK.validate(s, 'hero', { t: 'ask', to: p, q: 'item', it: 'drop' }), p).toBe(false);
    const real = s.said.filter((x) => x.to === 'hero' && (x.kind === 'num' || x.kind === 'zone'));
    for (const x of real) expect(parkSeat(s, 'hero').heard.some((h) => h.id === x.id || (h.by === x.by && h.it === x.it))).toBe(true);
    // 5 回使っても、席へ戻って次へ進める。次のラウンドでは回数が戻る
    for (const p of FIVE) if (PARK.pending(s).includes(p)) PARK.submit(s, p, { t: 'ready' });
    expect(s.pub.r).toBe(3);
    expect(parkTalksLeft(liveTo('talk', 3))).toBe(5);
  });
  it('相手から聞かれて答える分は回数に数えず、5 回使った後でも答えられる', () => {
    for (const mv of [{ t: 'refuse', soft: false }, { t: 'tell', it: 'wheel', how: 'cell' }] as const) {
      const s = liveTo('talk', 2), [a, b] = FIVE.slice(1);
      s.want = null;
      for (const it of ['wheel', 'coaster', 'rest', 'bear', 'drop'] as const) PARK.submit(s, 'hero', { t: 'ask', to: a, q: 'item', it });
      s.want = { who: b, it: 'wheel' };
      const m = { ...mv, to: b, ...(mv.t === 'tell' ? { c: parkFree(s.pub)[0] } : {}) } as ParkMove;
      expect(PARK.validate(s, 'hero', { ...m, to: a } as ParkMove)).toBe(false);
      expect(PARK.validate(s, 'hero', m)).toBe(true);
      PARK.submit(s, 'hero', m);
      expect(s.want).toBeNull();
      expect(parkTalksLeft(s)).toBe(0);
      expect(PARK.validate(s, 'hero', m)).toBe(false);
    }
  });
  it('会話の時間に時計は無い（待っていても進まない）', () => {
    const st = PARK.stage(liveTo('talk', 2));
    expect(st.hall).toBe(true);
    expect(st.time).toBeUndefined();
  });
  it('「全部聞く」は、相手が本当に置いた数より多くは話さない。同じラウンドに 2 回は聞けない', () => {
    const s = liveTo('talk', 6, 4), to = talkable(s), n = Object.keys(parkSeat(s, to).park).length;
    PARK.submit(s, 'hero', { t: 'ask', to, q: 'all' });
    expect(s.reply!.says!.length).toBeLessThanOrEqual(n);
    expect(PARK.validate(s, 'hero', { t: 'ask', to, q: 'all' })).toBe(false);
  });
  it('主人公が嘘をつかない相手（真同盟・恋人）は、主人公に嘘を言わない', () => {
    let lies = 0, says = 0;
    for (let i = 0; i < 25; i++) {
      const s = liveTo('talk', 5, 10 + i, { honest: { npc_11_kisaragi: ['hero'] }, rel: Object.fromEntries(FIVE.map((a) => [a, Object.fromEntries(FIVE.map((b) => [b, 95]))])) });
      for (const m of [{ q: 'all' as const }, { q: 'item' as const, it: 'coaster' }, { q: 'item' as const, it: 'bear' }]) { const mv = { t: 'ask', to: 'npc_11_kisaragi', ...m } as ParkMove; if (PARK.validate(s, 'hero', mv)) PARK.submit(s, 'hero', mv); }
      for (const x of s.said.filter((q) => q.to === 'hero' && q.by === 'npc_11_kisaragi')) { says++; if (s.truth.lies[x.id] && s.truth.lies[x.id] !== 'second') lies++; }
    }
    expect(says).toBeGreaterThan(20);
    expect(lies).toBe(0);
  });
  it('教える：本当・ぼかす・低く言う・番号を決めて言う。嘘だけに印が付く（見えるのは試合の後）', () => {
    const s = liveTo('talk', 3), me = parkSeat(s, 'hero'), to = talkable(s);
    me.results.wheel = { c: parkFree(s.pub)[0], b: 45, gain: 45, r: 1, rain: false };
    expect(parkTellSay(me, { t: 'tell', to, it: 'wheel', how: 'true' }, 3)!.lie).toBeUndefined();
    expect(parkTellSay(me, { t: 'tell', to, it: 'wheel', how: 'zone' }, 3)!.lie).toBeUndefined();
    expect(parkTellSay(me, { t: 'tell', to, it: 'wheel', how: 'low' }, 3)!.lie).toBe('num');
    expect(parkTellSay(me, { t: 'tell', to, it: 'wheel', how: 'cell', c: parkFree(s.pub)[0] }, 3)!.lie).toBeUndefined();
    expect(parkTellSay(me, { t: 'tell', to, it: 'wheel', how: 'cell', c: parkFree(s.pub)[5] }, 3)!.lie).toBe('num');
    PARK.submit(s, 'hero', { t: 'tell', to, it: 'wheel', how: 'cell', c: parkFree(s.pub)[5] });
    expect(s.reply!.how === 'ok' || s.reply!.how === 'doubt').toBe(true);
    expect(parkSeat(s, to).heard.some((x) => x.by === 'hero' && x.it === 'wheel')).toBe(true);
  });
  it('途中で保存して読み直しても、同じ結果になる', () => {
    const s = liveTo('talk', 4), c = JSON.parse(JSON.stringify(s)) as ParkState, to = talkable(s);
    for (const x of [s, c]) { PARK.submit(x, 'hero', { t: 'ask', to, q: 'item', it: 'wheel' }); PARK.submit(x, 'hero', { t: 'ready' }); for (const p of FIVE.slice(1)) if (PARK.pending(x).includes(p)) PARK.submit(x, p, { t: 'ready' }); }
    expect(JSON.stringify(c)).toBe(JSON.stringify(s));
  });
  it('時間切れの手は、どの段でも合法', () => {
    for (const [ph, r] of [['prep', 1], ['place', 1], ['open', 1], ['talk', 1], ['auction', 5]] as const) { const s = liveTo(ph, r); expect(PARK.validate(s, 'hero', PARK.defaultMove(s, 'hero')), ph).toBe(true); }
  });
});

describe('試合の外とのつながり', () => {
  it('友好度・真同盟・恋人・手持ちのメダルを、本編の値から渡す', () => {
    const g = freshState(3), ids = Object.keys(g.actors).filter((p) => p !== 'hero') as CharId[];
    g.friend = { ...(g.friend ?? {}), [ids[0]]: 80, [ids[1]]: 5 } as never;
    g.trueAllies = [ids[2]] as never;
    const o = mainOpts(g, 'park') as { rel: Record<string, Record<string, number>>; honest: Record<string, string[]>; bank: Record<string, number> };
    expect(o.rel[ids[0]].hero).toBe(80);
    // 友好度は他人が 0、NPC どうしは他人が 40 から。同じ目盛りに直して渡す
    expect(o.rel[ids[1]].hero).toBe(43);
    expect(o.rel.hero[ids[1]]).toBe(43);
    expect(o.rel[ids[2]].hero).toBe(95);
    expect(o.honest[ids[2]]).toEqual(['hero']);
    expect(o.bank.hero).toBe(g.actors.hero.pieces);
    for (const a of ids) for (const b of ids) if (a !== b) { expect(o.rel[a][b]).toBeGreaterThanOrEqual(0); expect(o.rel[a][b]).toBeLessThanOrEqual(100); }
  });
  it('友好度が 0 の主人公も、よそよそしい NPC と同じ扱いになる（主人公だけが不利にならない）', () => {
    let low = 0;
    const n = 150;
    for (let i = 0; i < n; i++) {
      const g = freshState(7000 + i), r = Rng.from(7000 + i);
      const npc = r.shuffle((Object.keys(g.actors) as CharId[]).filter((p) => p !== 'hero'));
      for (const p of npc.slice(4)) g.actors[p].alive = false;
      const ps = r.shuffle(['hero' as CharId, ...npc.slice(0, 4)]);
      g.friend = Object.fromEntries(npc.map((p) => [p, 0])) as never;
      const s = PARK.init(ps, Rng.from(i), mainOpts(g, 'park')) as ParkState;
      auto(s, g, Rng.from(i));
      if (PARK.ranking(s).flat().indexOf('hero') >= 3) low++;
    }
    // 5 人のうち下の 2 人に入るのは、公平なら 40%（直す前は 70% を超えた）
    expect(low / n).toBeLessThan(0.55);
  });
  it('信じて損をした嘘は信頼を下げ、役に立った話は上げる。1 日に 1 回だけ', () => {
    const s = init(), g = freshState(1), b = s.truth.best.wheel, far = parkFree(s.pub).find((c) => parkDist(c, b) >= 3)!;
    for (const p of FIVE) if (!g.actors[p]) return;
    parkSeat(s, 'hero').results.wheel = { c: far, b: 5, gain: 5, r: 3, rain: false };
    parkSeat(s, 'npc_02_kanzaki').results.wheel = { c: b, b: 50, gain: 50, r: 3, rain: false };
    s.said.push({ id: 1, r: 1, by: 'npc_04_mido', to: 'hero', kind: 'num', it: 'wheel', c: far, src: 'own' }, { id: 2, r: 1, by: 'npc_03_kurose', to: 'npc_02_kanzaki', kind: 'num', it: 'wheel', c: b, src: 'own' });
    s.truth.lies[1] = 'num';
    s.phase = 'done';
    const t = (x: CharId, y: CharId) => g.actors[x].rel[y]?.trust ?? 50, a0 = t('hero', 'npc_04_mido'), b0 = t('npc_02_kanzaki', 'npc_03_kurose');
    applyParkSocial(g, s);
    applyParkSocial(g, s);
    expect(t('hero', 'npc_04_mido')).toBe(a0 - 3);
    expect(t('npc_02_kanzaki', 'npc_03_kurose')).toBe(b0 + 1);
  });
});
