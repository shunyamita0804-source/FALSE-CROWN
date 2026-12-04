/**
 * 新クラウン・インサイト（2026-12-03 本人の実機の指摘）：
 * - 頼まれて受付へ行った人は、会議室に戻る（back）まで投票へ進まない。
 * - 少し席を外した人の手番は見送り、投票は支持している候補。
 * - 会場の時間に別チームの人から主人公あての 1 文字は、会議室の前で会う（meet）まで届かない。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { buildCtx, newSlot } from '../src/core/runner';
import { rngOf } from '../src/core/state';
import { CIN_ENGINE as E, cinView, cinAi, type CinMove, type CinState, type CinView } from '../src/matches/cin';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];
function start() {
  const state = freshState(13);
  const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
  const s = slot.state as CinState;
  E.live?.(s);
  for (let g = 0; g < 400 && s.phase !== 'answer'; g++) {
    const p = E.pending(s)[0];
    if (!p) break;
    E.submit(s, p, E.defaultMove(s, p));
  }
  return { state, s };
}
/** 主人公以外の手を（CPU で）出し切る */
function npcs(state: ReturnType<typeof freshState>, s: CinState) {
  for (let g = 0; g < 400; g++) {
    const p = E.pending(s).find((x) => x !== 'hero');
    if (!p) break;
    let mv = E.ai(E.view(s, p), buildCtx(state, p, 'cin', rngOf(state))) as CinMove;
    if (!E.validate(s, p, mv)) mv = E.defaultMove(s, p) as CinMove;
    E.submit(s, p, mv);
  }
}

describe('インサイト：席を外す・受付から戻る・呼び出し', () => {
  it('受付へ行った仲間が戻るまで投票へ進まず、戻ると報告する', () => {
    const { state, s } = start();
    expect(s.phase).toBe('answer');
    const mate = s.teams.find((x) => x.members.includes('hero'))!.members.find((m) => m !== 'hero')!;
    E.submit(s, 'hero', { t: 'askbuy', to: mate });
    E.submit(s, mate, { t: 'buy' });
    expect((E.view(s, 'hero') as CinView).away).toEqual([mate]);
    // 留守の間は報告できない
    expect(E.validate(s, mate, { t: 'report', text: 'x' })).toBe(false);
    for (let r = 0; r < 3; r++) { npcs(state, s); if (E.pending(s).includes('hero')) E.submit(s, 'hero', { t: 'pass' }); }
    npcs(state, s);
    expect(s.sub).toBe('talk');
    expect(E.validate(s, mate, { t: 'back' })).toBe(true);
    E.submit(s, mate, { t: 'back' });
    const mv = E.ai(E.view(s, mate), buildCtx(state, mate, 'cin', rngOf(state))) as CinMove;
    expect(mv.t).toBe('report');
    E.submit(s, mate, mv);
    npcs(state, s);
    expect(s.sub).toBe('vote');
  });

  it('席を外した人の番は見送り、投票は支持している候補', () => {
    const { state, s } = start();
    E.submit(s, 'hero', { t: 'propose', text: 'テスト', conf: 2 });
    expect(E.validate(s, 'hero', { t: 'stepout' })).toBe(true);
    E.submit(s, 'hero', { t: 'stepout' });
    const v = E.view(s, 'hero') as CinView;
    expect(v.out).toBe(true);
    npcs(state, s);
    if (E.pending(s).includes('hero')) expect(cinAi(E.view(s, 'hero') as CinView, buildCtx(state, 'hero', 'cin', rngOf(state))).t).toBe('pass');
    for (let g = 0; g < 10 && s.sub === 'talk'; g++) { if (E.pending(s).includes('hero')) E.submit(s, 'hero', cinAi(E.view(s, 'hero') as CinView, buildCtx(state, 'hero', 'cin', rngOf(state)))); npcs(state, s); }
    expect(s.sub).toBe('vote');
    const vote = cinAi(E.view(s, 'hero') as CinView, buildCtx(state, 'hero', 'cin', rngOf(state)));
    const mine = s.teams.find((x) => x.members.includes('hero'))!.cands.find((c) => c.support.hero !== undefined);
    expect(vote).toMatchObject({ t: 'vote', cid: mine?.id ?? expect.anything() });
    expect(s.log.some((x) => x.kind === 'out' && x.who === 'hero')).toBe(true);
    E.submit(s, 'hero', { t: 'stepin' });
    expect((E.view(s, 'hero') as CinView).out).toBe(false);
  });

  it('別チームからの 1 文字は、会うまで届かない', () => {
    const { s } = start();
    const other = s.players.find((p) => s.team[p] !== s.team.hero)!;
    // 相手のチームを正解扱いにして 1 文字を渡せる形にする
    const tm = s.teams.find((x) => x.id === s.team[other])!;
    tm.status = 'solved';
    tm.adopted.push({ stage: 1, lane: 0, cid: null, text: 'x', ok: true });
    expect(E.validate(s, other, { t: 'gift', to: 'hero' })).toBe(true);
    E.submit(s, other, { t: 'gift', to: 'hero' });
    let v = cinView(s, 'hero', 0);
    expect(v.giftsIn).toHaveLength(0);
    expect(v.callers).toEqual([other]);
    E.submit(s, 'hero', { t: 'meet', from: other });
    v = cinView(s, 'hero', 0);
    expect(v.giftsIn).toHaveLength(1);
    expect(v.callers).toEqual([]);
  });

  it('ノックで会った別チームの人に、その場で答えを伝えられる（同じ相手には 1 問に 1 回・手番を使わない）', () => {
    const { s } = start();
    const other = s.players.find((p) => s.team[p] !== s.team.hero)!;
    const mate = s.players.find((p) => p !== 'hero' && s.team[p] === s.team.hero)!;
    expect(E.validate(s, 'hero', { t: 'xtell', to: mate, text: 'ねこ', face: true })).toBe(false);
    const mv: CinMove = { t: 'xtell', to: other, text: 'ねこ', face: true };
    expect(E.validate(s, 'hero', mv)).toBe(true);
    const acts = s.acts.hero ?? 0;
    E.submit(s, 'hero', mv);
    expect(s.acts.hero ?? 0).toBe(acts);
    expect(cinView(s, other, 0).tipsIn.map((x) => x.text)).toEqual(['ねこ']);
    expect(E.validate(s, 'hero', mv)).toBe(false);
  });

  it('提案は投票まで何度でも。自分の候補は 1 つで、ほかに支持がなければ入れ替わる', () => {
    const { s } = start();
    const tm = s.teams.find((x) => x.members.includes('hero'))!;
    E.submit(s, 'hero', { t: 'propose', text: 'りんご', conf: 2 });
    s.acts.hero = 0;
    expect(E.validate(s, 'hero', { t: 'propose', text: 'みかん', conf: 2 })).toBe(true);
    E.submit(s, 'hero', { t: 'propose', text: 'みかん', conf: 2 });
    const mine = tm.cands.filter((c) => c.by === 'hero');
    expect(mine.map((c) => c.text)).toEqual(['みかん']);
    expect(s.log.filter((x) => x.who === 'hero' && x.kind === 'propose').pop()?.prev).toBe('りんご');
    // 仲間が支持している候補は残る
    const mate = tm.members.find((m) => m !== 'hero')!;
    tm.cands.find((c) => c.text === 'みかん')!.support[mate] = 2;
    s.acts.hero = 0;
    E.submit(s, 'hero', { t: 'propose', text: 'ぶどう', conf: 2 });
    expect(tm.cands.filter((c) => c.by === 'hero').map((c) => c.text).sort()).toEqual(['ぶどう', 'みかん']);
    expect(new Set(tm.cands.map((c) => c.id)).size).toBe(tm.cands.length);
  });
});
