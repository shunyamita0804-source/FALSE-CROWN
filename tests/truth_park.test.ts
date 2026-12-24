/**
 * 文と実際のつじつまの点検：クラウン・パーク（DAY8）。
 * 会場での話（置いた番号・人数・ヒント・組み合わせ）を、話した本人が本当に知っている事・大画面の記録と、種を変えて突き合わせる。
 * 本人がわざとついた嘘（truth.lies に印がある物）は数えない。
 */
import { describe, expect, it } from 'vitest';
import { PARK, PARK_CONF, PARK_ITEM, parkRough, parkSeat, type ParkState } from '../src/matches/park';
import { inZone, zoneCells } from '../src/matches/park_ai';
import type { CharId } from '../src/data/characters';
import { POOL_IDS } from '../src/data/characters';
import { Rng } from '../src/core/rng';
import { buildCtx } from '../src/core/runner';
import { setLineCtx } from '../src/npc/lineCtx';
import { tn } from '../src/npc/speech';
import { freshState } from './helpers';

const GAMES = Number(process.env.TRUTH ?? 40);

function check(s: ParkState, id: number): string | null {
  const a = s.said.find((x) => x.id === id)!, me = parkSeat(s, a.by), o = a.it ? me.results[a.it] : undefined, lie = s.truth.lies[a.id];
  if (a.gain !== undefined) {
    const day = s.pub.board[a.pr! - 1];
    if (!!a.wet !== day.rain) return `${a.pr} ラウンドは${day.rain ? '雨' : '晴れ'}なのに、文は逆`;
    if (!lie) {
      const h = me.hist.find((x) => x.r === a.pr), real = s.truth.rows[a.pr! - 1].day[a.by]!;
      if (!h || h.t !== 'place' || h.it !== a.it || h.c !== a.c) return '置いていない所の話';
      if (o!.b !== a.gain) return `${a.gain} 人と言ったが ${o!.b} 人`;
      // 大画面の客とくらべられる数。晴れで、前売り券も組み合わせも無い日は、ぴったり同じになる
      if (!a.wet && me.ticketUsed !== a.pr && o!.gain === o!.b && day.day && day.day[a.by] !== parkRough(a.gain)) return `大画面は ${day.day[a.by]}、話は ${a.gain}（本当は ${real}）`;
    }
  }
  if (lie) return null;
  if (a.kind === 'num' && a.src === 'own' && (!o || o.c !== a.c)) return '置いていない番号';
  if (a.kind === 'num' && a.src === 'hear' && !s.said.some((x) => x.to === a.by && x.it === a.it && x.c === a.c)) return '聞いていない話';
  if (a.kind === 'zone' && a.src === 'own' && (!o || !inZone(a.z!, o.c) || a.good !== o.b / PARK_ITEM[a.it!].m > 0.6)) return '置いた所と違う方角';
  if (a.kind === 'zone' && a.src === 'hint') {
    const h = me.hints.filter((x) => x.k === 'item' && x.it === a.it);
    if (!h.some((x) => zoneCells(x.z!).filter((c) => !s.pub.ponds.includes(c)).every((c) => inZone(a.z!, c)))) return '届いていないヒント';
  }
  if (a.g && !me.hints.some((x) => x.k === 'group' && x.g === a.g && x.z === a.z)) return '届いていない種類のヒント';
  if (a.kind === 'combo' && !s.truth.combos.some((c) => c[0] === a.pair![0] && c[1] === a.pair![1] && c[2] === a.pair![2])) return '無い組み合わせ';
  if (a.kind === 'unk' && (o || me.hints.some((x) => x.k === 'item' && x.it === a.it))) return '知っているのに分からないと言った';
  return null;
}

describe('クラウン・パーク：話と実際のつじつま', () => {
  it(`${GAMES} 試合の話が、本人の知っている事と大画面に合っている`, () => {
    const found: string[] = [];
    let n = 0;
    for (let seed = 1; seed <= GAMES; seed++) {
      const rng = Rng.from(seed), ps: CharId[] = ['hero', ...Rng.from(seed * 7).shuffle([...POOL_IDS]).slice(0, 4)], g = freshState(seed);
      const s = PARK.init(ps, Rng.from(seed), { priority: ps }) as ParkState;
      let done = 0;
      for (let i = 0; i < 6000 && !PARK.done(s); i++) {
        const p = PARK.pending(s)[0];
        PARK.submit(s, p, PARK.ai(PARK.view(s, p), buildCtx(g, p, 'park', rng)));
        for (; done < s.said.length; done++) { n++; const w = check(s, s.said[done].id); if (w) found.push(`${seed}：${w} ${JSON.stringify(s.said[done])}`); }
      }
      expect(s.pub.board).toHaveLength(PARK_CONF.approved.rounds);
    }
    expect(n).toBeGreaterThan(GAMES * 50);
    expect(found.slice(0, 8), `${found.length} / ${n} 件`).toEqual([]);
  });
  it('雨の日の人数は「晴れなら」と断る。「少なかった」話を確かめたら「本当に少なかった」と答える', () => {
    setLineCtx(null);
    for (const id of POOL_IDS) {
      expect(tn('park.say.numr', id, { i: 'x', c: 3, g: 20 }), id).toMatch(/晴れ.*20人/);
      expect(tn('park.say.ctl', id), id).not.toMatch(/増えた/);
    }
    const s = PARK.init(['hero', ...POOL_IDS.slice(0, 4)], Rng.from(1), {}) as ParkState, me = parkSeat(s, POOL_IDS[0]);
    PARK.live!(s);
    me.results.wheel = { c: 1, b: 2, gain: 2, r: 1, rain: false };
    s.phase = 'talk'; s.talks = {};
    const say = { id: ++s.sayNo, r: 1, by: me.id, to: 'hero' as CharId, it: 'wheel', kind: 'num' as const, c: 1, src: 'own' as const };
    s.said.push(say); parkSeat(s, 'hero').heard.push({ ...say });
    PARK.submit(s, 'hero', { t: 'conf', to: me.id, id: say.id });
    expect(s.reply?.how).toBe('few');
  });
});
