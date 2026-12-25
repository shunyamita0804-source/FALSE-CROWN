/**
 * ラスト・サバイバルを、でたらめな手を混ぜて最後まで遊ばせる（試合が止まる不具合を探す。12-25 に報告が出せず止まる形が出た）。
 * どの場面でも、番の人の「時間切れの手」（defaultMove）は必ず出せる。出せないと、締切が来ても場面が進まない。
 * ふだんは 40 試合。LS_FUZZ=400 で多く回す。
 */
import { expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { buildCtx } from '../src/core/runner';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { type Bag, emptyBag, LS, LS_ITEMS, LS_THINGS, lsHas, lsSpots, lsTally, type LsCell, type LsMove, type LsState } from '../src/matches/ls';
import { freshState } from './helpers';

const P9 = ALL_IDS.slice(0, 9) as CharId[];
const GAMES = Number(process.env.LS_FUZZ ?? 40);
const ROOMS = ['water', 'food', 'supply', 'info', 'stay'] as const;

/** でたらめな手を1つ（出せるかどうかは validate で見る） */
function wild(s: LsState, id: CharId, rng: Rng): LsMove {
  const pick = <T,>(a: readonly T[]): T => a[Math.floor(rng.next() * a.length)];
  const int = (n: number) => Math.floor(rng.next() * n);
  const part = (src: Partial<Bag> | null): Bag => {
    const b = emptyBag();
    for (const it of LS_ITEMS) if (rng.chance(0.4)) b[it] = int((src?.[it] ?? 0) + 1);
    return b;
  };
  const me = s.p[id];
  /** 足元の物も混ぜて、適当に並べ直す（入らない物は足元へ） */
  const shuffled = (): LsCell[] => {
    const all = [...(me.lay ?? []).map((c) => c.k), ...(me.inRoom?.floor ?? []).map((x) => x.k)].sort(() => rng.next() - 0.5);
    let lay: LsCell[] = [];
    for (const k of all) { const c = lsSpots(k, lay)[0]; if (c) lay = [...lay, c]; }
    return lay;
  };
  const to = pick(P9);
  const yes = rng.chance(0.7);
  const open = (s.calls ?? []).find((c) => c.to === id && c.stage === s.stage && !c.res);
  if (open) return { t: 'callReply', id: open.id, yes, send: int(3) };
  if (s.phase === 'rooms' && me.room === 'info' && !me.out && rng.chance(0.7)) {
    return { t: 'call', to, kind: pick(['ally', 'info', 'gift', 'gift', 'gift', 'beg', 'swap', 'ask'] as const), item: pick(LS_ITEMS), n: 1 + int(2), want: pick(LS_ITEMS), wn: 1, send: 1, about: pick(P9), ask: pick(['help', 'hinder', 'drop'] as const) };
  }
  return pick<() => LsMove>([
    () => ({ t: 'plan', dest: pick(ROOMS) }), () => ({ t: 'yield', dest: pick(ROOMS) }), () => ({ t: 'ready' }), () => ({ t: 'unready' }),
    () => ({ t: 'enter', room: me.plan ?? 'stay' }), () => ({ t: 'enter', room: pick(ROOMS) }), () => ({ t: 'unlock', room: pick(['water', 'food', 'supply'] as const) }),
    () => ({ t: 'leave' }), () => ({ t: 'lay', lay: shuffled() }), () => ({ t: 'fill' }), () => ({ t: 'search', spot: int(9) }), () => ({ t: 'light' }), () => ({ t: 'nap' }),
    () => ({ t: 'use', item: pick(['thermos', 'fuse'] as const), to }), () => ({ t: 'wear', coat: pick(['coat1', 'coat2'] as const) }),
    () => ({ t: 'declare', n: part(me.got) }), () => ({ t: 'ask', to: pick([null, to]) }), () => ({ t: 'answer', from: to, yes }), () => ({ t: 'stash', target: to, act: pick(['table', 'blame', 'pass'] as const) }),
    () => ({ t: 'appeal', to: pick([null, to]), item: 'water', reason: pick(['gauge', 'debt', 'team'] as const) }), () => ({ t: 'side', from: to, pick: pick(['from', 'to'] as const) }),
    () => ({ t: 'eat' }), () => ({ t: 'snack', eat: part(me.bag) }), () => ({ t: 'nightSnack', eat: part(me.bag), later: yes }), () => ({ t: 'toss' }), () => ({ t: 'next' }),
    () => ({ t: 'chat', to: pick([null, to]), kind: pick(['pact', 'share', 'suspect'] as const) }), () => ({ t: 'chatReply', from: to, yes }),
    () => ({ t: 'cookVote', vote: pick(['vol', 'pass', to] as const) }), () => ({ t: 'cookReply', yes }), () => ({ t: 'cookDo', sabotage: yes }),
    () => ({ t: 'bed', bed: int(4) - 1 }), () => ({ t: 'bedReply', from: to, yes }), () => ({ t: 'visit', tone: int(4) - 1 }), () => ({ t: 'chill', team: int(3) }),
  ])();
}

it(`でたらめな手を混ぜても、どの場面も時間切れで進み、最後まで終わる（${GAMES} 試合）`, () => {
  for (let seed = 1; seed <= GAMES; seed++) {
    const g = freshState(seed);
    const rng = Rng.from(seed * 13 + 5);
    const s = LS.init(P9, Rng.from(seed), { priority: P9 }) as LsState;
    const rate = [0.15, 0.4, 0.7][seed % 3];
    for (let k = 0; k < 40000 && !LS.done(s); k++) {
      const pend = LS.pending(s);
      expect(pend.length, `番の人がいない：${s.phase} 種${seed}`).toBeGreaterThan(0);
      for (const id of pend) {
        const d = LS.defaultMove(s, id);
        if (!LS.validate(s, id, d)) throw new Error(`時間切れの手が出せない：種${seed} ステージ${s.stage} ${s.phase} ${id} ${JSON.stringify(d)}`);
      }
      if (s.phase !== 'forming' && rng.chance(rate)) {
        // 変電室にいる人を多めに選ぶ（通信は居る間が短く、普通に選ぶとほとんど起きない）
        const inInfo = P9.filter((x) => s.p[x].room === 'info' && !s.p[x].out);
        const id = inInfo.length && rng.chance(0.5) ? rng.pick(inInfo) : rng.pick(P9);
        for (let n = 0; n < 25; n++) {
          const m = wild(s, id, rng);
          if (LS.validate(s, id, m)) { LS.submit(s, id, m); break; }
        }
      }
      const p = LS.pending(s)[0];
      if (!p) continue;
      const m = LS.ai(LS.view(s, p), buildCtx(g, p, 'ls', rng)) as LsMove;
      LS.submit(s, p, LS.validate(s, p, m) ? m : LS.defaultMove(s, p));
      // マスの並びと、持っている数がいつも合っている
      if (s.phase !== 'forming') for (const id of P9) { const n = lsTally(s.p[id].lay ?? []); const off = LS_THINGS.find((t) => n[t] !== lsHas(s.p[id], t)); if (off && s.p[id].alive) throw new Error(`並びと数が合わない：種${seed} ${s.phase} ${id} ${off}`); }
    }
    expect(LS.done(s), `終わらない：種${seed} ${s.phase}`).toBe(true);
    for (const id of P9) for (const it of LS_ITEMS) expect(s.p[id].bag[it]).toBeGreaterThanOrEqual(0);
  }
}, 600000);
