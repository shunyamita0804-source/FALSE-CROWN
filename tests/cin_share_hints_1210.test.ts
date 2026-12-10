/**
 * インサイト：受け取ったヒントをチームに伝える（2026-12-10 本人「他チームから貰ったヒントや、受付で手に入れたヒントを共有できるシステムが無いように思う。
 * できるようにして」「報告の選択肢に足されるように」）と、NPC の交換の誘い（教えた・教わった後に「交換しない？」が出ない）。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { newSlot } from '../src/core/runner';
import { npcInitiative, type PmScene } from '../src/core/cin_pm';
import { CIN_ENGINE as E, type CinState, type CinView } from '../src/matches/cin';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];
function start(seed = 21) {
  const state = freshState(seed);
  const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
  const s = slot.state as CinState;
  E.live?.(s);
  for (let g = 0; g < 400 && s.phase !== 'answer'; g++) {
    const p = E.pending(s)[0];
    if (!p) break;
    E.submit(s, p, E.defaultMove(s, p));
  }
  const tm = s.teams.find((x) => x.members.includes('hero'))!;
  const others = s.players.filter((x) => x !== 'hero' && s.team[x] !== tm.id);
  return { state, s, tm, others };
}

describe('インサイト：受け取ったヒントの報告', () => {
  it('受け取ったヒントは選択肢に出て、1 ラウンド 1 回の報告の後でも全部伝えられる。同じ言葉は二度伝えない', () => {
    const { s, others } = start();
    const [a, b] = [others[0], others.find((x) => s.team[x] !== s.team[others[0]])!];
    E.submit(s, a, { t: 'xhint', to: 'hero', text: 'テストA', lane: 0, face: true });
    E.submit(s, b, { t: 'xhint', to: 'hero', text: 'テストB', lane: 0, face: true });
    let v = E.view(s, 'hero') as CinView;
    expect(v.received.map((x) => x.text)).toEqual(expect.arrayContaining(['テストA', 'テストB']));
    expect(v.received.find((x) => x.text === 'テストA')?.from).toBe(a);
    // ふつうの報告（言い換え・嘘）を先にしても、受け取った物はまだ伝えられる
    const other = v.reportChoices.find((x) => x !== 'テストA' && x !== 'テストB');
    if (other) { expect(E.validate(s, 'hero', { t: 'report', text: other, lane: 0 })).toBe(true); E.submit(s, 'hero', { t: 'report', text: other, lane: 0 }); }
    expect(E.validate(s, 'hero', { t: 'report', text: 'テストA', lane: 0 })).toBe(true);
    E.submit(s, 'hero', { t: 'report', text: 'テストA', lane: 0 });
    expect(E.validate(s, 'hero', { t: 'report', text: 'テストA', lane: 0 })).toBe(false);
    expect(E.validate(s, 'hero', { t: 'report', text: 'テストB', lane: 0 })).toBe(true);
    E.submit(s, 'hero', { t: 'report', text: 'テストB', lane: 0 });
    v = E.view(s, 'hero') as CinView;
    expect(v.received.every((x) => x.told)).toBe(true);
    expect(v.canReport).toBe(false);
    // 報告には、どのチームのヒントだったかが付く（別チームの人から聞いた）
    const rep = s.log.filter((x) => x.kind === 'report' && x.who === 'hero' && x.text === 'テストB').pop();
    expect(rep?.info).toBe(s.team[b]);
    expect(rep?.reason).toBe('heard');
  });

  it('ヒントをやり取りした相手からは、同じラウンドに「交換しない？」が来ない', () => {
    const base = { me: 'hero', heroGender: 'm', team: () => 'B', solving: true, stage: 1, qi: 0, phase: 'answer', candOf: () => null, myClue: 'x', fakeClue: null, myAnswer: null,
      solvedTeam: () => false, dealt: () => true, gaveClue: () => false, gotClue: () => false, pactTo: () => false, pactFrom: () => false, dinner: null, secretFrom: null, leaked: false, canAskBuy: () => false, meeting: null } as unknown as PmScene;
    const w = { p: { initiative: 90, greed: 90, romance: 10, dominance: 50, honesty: 50, scheming: 50 }, r: { like: 0, trust: 50, wary: 0 }, clue: 'y', cand: null } as never;
    const pick = (sc: PmScene) => {
      const kinds = new Set<string>();
      for (let i = 0; i < 400; i++) { const r = npcInitiative({ npc: 'npc_09_asahina', w, mate: false, unread: 0, since: 999_999, sent: () => false } as never, sc, `t${i}`); if (r) kinds.add(r.line.key); }
      return kinds;
    };
    expect(pick(base).has('cin.pm.n.tradeOffer')).toBe(true);
    expect(pick({ ...base, traded: () => true }).has('cin.pm.n.tradeOffer')).toBe(false);
  });
});
