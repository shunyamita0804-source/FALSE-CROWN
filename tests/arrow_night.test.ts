/**
 * アロー・ナイト（仮、core/arrowNight.ts、docs/arrow_night.md）
 */
import { describe, expect, it } from 'vitest';
import { freshState } from './helpers';
import { aliveNpcs, rel } from '../src/core/state';
import { ARROW, ARROW_DATA, arrowAboutText, arrowCounts, endPlan, markSaid, mutualPlan, newVoices, reactPlan, styleLine, type ArrowRound, type ReactKey, arrowSetup, arrowSides, arrowTurn, declineArrow, hostLine, npcChoice, playAll, playRound, resolveArrow } from '../src/core/arrowNight';
import { friendOf } from '../src/core/friendship';
import { Rng } from '../src/core/rng';
import { NPC_BY_ID, RETIRED_IDS, type CharId, type NpcId } from '../src/data/characters';
import type { GameState } from '../src/core/types';

const EM = 'npc_09_asahina' as NpcId;
const DN = 'npc_07_tachibana' as NpcId;
const HL = 'npc_15_helena' as NpcId;

/** 主人公（男）の棟に、男 m 人（主人公を含む）・女 f 人を入れる。ほかは別の棟 */
function wingOf(seed: number, wing: 'living' | 'prison', m: number, f: number, opts: { emily?: boolean; must?: NpcId[] } = {}): GameState {
  const s = freshState(seed);
  s.day = 2;
  const npcs = aliveNpcs(s);
  const must = opts.must ?? [];
  const men = [...must.filter((x) => NPC_BY_ID[x].gender === 'm'), ...npcs.filter((x) => NPC_BY_ID[x].gender === 'm' && !must.includes(x))].slice(0, m - 1);
  const wantEmily = opts.emily ?? true;
  const wpool = npcs.filter((x) => NPC_BY_ID[x].gender === 'f' && x !== EM && !must.includes(x));
  const women = [...(wantEmily && npcs.includes(EM) ? [EM] : []), ...must.filter((x) => NPC_BY_ID[x].gender === 'f'), ...wpool].slice(0, f);
  const members = [...men, ...women];
  for (const id of npcs) s.actors[id].house = members.includes(id) ? wing : wing === 'living' ? 'prison' : 'living';
  s.actors.hero.house = wing;
  return s;
}

describe('起きる条件', () => {
  it('生活棟 4：4、エミリーがいればボード版。主人公は必ず座る', () => {
    const s = wingOf(1, 'living', 4, 4);
    if (!aliveNpcs(s).includes(EM)) return;
    const st = arrowSetup(s)!;
    expect(st).not.toBeNull();
    expect(st.mode).toBe('board');
    expect(st.leader).toBe(EM);
    expect(st.top.length).toBe(4);
    expect(st.bottom).toContain('hero');
    expect(st.standing).toBeNull();
    expect(st.prompts.map((p) => p.r === 3)).toEqual([false, false, true, true]);
    expect(st.prompts[0].id).not.toBe(st.prompts[1].id);
  });
  it('5：3 では多い側の 1 人（主人公以外）が端に立つ', () => {
    const s = wingOf(2, 'living', 5, 3);
    if (!aliveNpcs(s).includes(EM)) return;
    const st = arrowSetup(s)!;
    expect(st.standing).not.toBeNull();
    expect(st.standing).not.toBe('hero');
    expect(NPC_BY_ID[st.standing!].gender).toBe('m');
    expect(st.bottom.length).toBe(4);
    expect(st.bottom).toContain('hero');
    expect(st.top.length).toBe(3);
  });
  it('女性の主人公で 3：5、エミリーが多い側ならエミリーが司会', () => {
    const s = wingOf(12, 'living', 1, 0);
    s.hero.gender = 'f';
    const npcs = aliveNpcs(s);
    if (!npcs.includes(EM)) return;
    const men = npcs.filter((x) => NPC_BY_ID[x].gender === 'm').slice(0, 3);
    const women = npcs.filter((x) => NPC_BY_ID[x].gender === 'f').slice(0, 4);
    if (women.length < 4 || !women.includes(EM)) return;
    for (const id of npcs) s.actors[id].house = [...men, ...women].includes(id) ? 'living' : 'prison';
    const st = arrowSetup(s)!;
    expect(st.standing).toBe(EM);
    expect(st.bottom).toContain('hero');
  });
  it('エミリーが生活棟にいなければ、ココかダニーがエミリーのケースで司会（12-04 本人）。3 人ともいなければ起きない', () => {
    const KO = 'npc_03_kurose' as NpcId;
    const s = wingOf(3, 'living', 4, 4, { emily: false, must: [KO] });
    const st = arrowSetup(s)!;
    expect(st.mode).toBe('board');
    expect(st.leader).toBe(KO);
    expect(hostLine(KO, 'invite').t).toContain('{short:npc_09_asahina}ちゃんのケース');
    const s2 = wingOf(3, 'living', 4, 4, { emily: false, must: [DN] });
    s2.actors[KO].house = 'prison';
    expect(arrowSetup(s2)?.leader).toBe(DN);
    s2.actors[DN].house = 'prison';
    s2.actors.npc_06_kiryu.house = 'living';
    const men = aliveNpcs(s2).filter((x) => s2.actors[x].house === 'living' && NPC_BY_ID[x].gender === 'm').length + 1;
    const women = aliveNpcs(s2).filter((x) => s2.actors[x].house === 'living' && NPC_BY_ID[x].gender === 'f').length;
    if (men >= 2 && women >= 2 && Math.abs(men - women) <= 2) expect(arrowSetup(s2)).toBeNull();
  });
  it('人数の差が 3 以上、または片方が 1 人なら起きない', () => {
    expect(arrowSetup(wingOf(4, 'living', 5, 2))).toBeNull();
    expect(arrowSetup(wingOf(5, 'living', 1 + 1, 1))).toBeNull();
  });
  it('奈落棟でエミリーがいなければ、ダニーかココの手作り版', () => {
    const s = wingOf(6, 'prison', 2, 2, { emily: false, must: [DN] });
    const st = arrowSetup(s)!;
    expect(st.mode).toBe('hand');
    expect(['npc_03_kurose', DN]).toContain(st.leader);
  });
  it('棟ごとに 1 回まで。断った夜はもう誘われない', () => {
    const s = wingOf(7, 'living', 4, 4);
    if (!aliveNpcs(s).includes(EM)) return;
    declineArrow(s);
    expect(arrowSetup(s)).toBeNull();
    s.day = 3;
    const st = arrowSetup(s)!;
    expect(st).not.toBeNull();
    resolveArrow(s, st, playAll(s, st, () => null));
    s.day = 4;
    expect(arrowSetup(s)).toBeNull();
  });
});

describe('選び方と結果', () => {
  it('NPC は向かいの人だけを選ぶ。主人公が選んだ相手とは少し仲が深まり（12-23）、誰が誰を選んだかが記録に残る', () => {
    const s = wingOf(8, 'living', 4, 4);
    if (!aliveNpcs(s).includes(EM)) return;
    const st = arrowSetup(s)!;
    const target = st.top[0];
    const before = friendOf(s, target);
    const rounds = playAll(s, st, (q) => (arrowTurn(q) === 'm' ? target : null));
    for (const rd of rounds) for (const [a, b] of Object.entries(rd.picks)) {
      if (!b) continue;
      expect(st.top.includes(a as CharId) ? st.bottom : st.top).toContain(b);
    }
    resolveArrow(s, st, rounds);
    expect(friendOf(s, target)).toBeGreaterThan(before);
    expect(friendOf(s, target)).toBeLessThanOrEqual(before + 4); // 2026-12-23 本人：出来事でも 1〜2 ずつ動く（1 日 4 まで）
    const info = Object.values(s.infos).find((i) => i.tags.includes('arrow'))!;
    expect(info.text).toMatch(/→/);
  });
  it('やきもち：最後の組で、好きな相手が主人公に矢印を出すと、その人から主人公への好意が下がる', () => {
    const s = wingOf(13, 'living', 4, 4);
    if (!aliveNpcs(s).includes(EM)) return;
    const st = arrowSetup(s)!;
    const partner = st.top.find((x) => x !== EM) as NpcId;
    const y = st.bottom.find((x) => x !== 'hero') as NpcId;
    Object.assign(rel(s, y, partner), { like: 70 });
    const before = rel(s, y, 'hero').like;
    const m = playRound(s, st, 2, null);
    m.picks[y] = partner;
    const f = playRound(s, st, 3, null, m);
    f.picks[partner] = 'hero';
    resolveArrow(s, st, [m, { ...f, mutual: [] }]);
    expect(rel(s, y, 'hero').like).toBeLessThan(before);
  });
  it('奇数問は男性、偶数問は女性だけが選ぶ。両思いは続く 2 問で互いに選び合った組', () => {
    const s = wingOf(11, 'living', 4, 4);
    if (!aliveNpcs(s).includes(EM)) return;
    const st = arrowSetup(s)!;
    const { men, women } = arrowSides(s, st);
    expect(men).toContain('hero');
    const rounds = playAll(s, st, (q) => (arrowTurn(q) === 'm' ? women[0] : null));
    expect(Object.keys(rounds[0].picks).sort()).toEqual([...men].sort());
    expect(Object.keys(rounds[1].picks).sort()).toEqual([...women].sort());
    expect(rounds[0].mutual).toEqual([]);
    for (const [a, b] of rounds[1].mutual) { expect(rounds[0].picks[a]).toBe(b); expect(rounds[1].picks[b]).toBe(a); }
    const total = [...arrowCounts(rounds[1]).values()].reduce((x, y) => x + y, 0);
    expect(total).toBe(Object.values(rounds[1].picks).filter(Boolean).length);
  });
  it('好意の強い相手を選びやすい（主人公も同じ式）', () => {
    const s = wingOf(9, 'living', 4, 4);
    if (!aliveNpcs(s).includes(EM)) return;
    const st = arrowSetup(s)!;
    const chooser = st.top.find((x) => x !== EM && x !== HL && x !== 'npc_11_kisaragi') as NpcId;
    if (!chooser) return;
    Object.assign(rel(s, chooser, 'hero'), { like: 90, trust: 80 });
    for (const t of st.bottom) if (t !== 'hero') Object.assign(rel(s, chooser, t), { like: -10, trust: 20 });
    const lover = ARROW_DATA.prompts.find((p) => p.r === 3)!;
    let n = 0;
    for (let i = 0; i < 50; i++) if (npcChoice(s, chooser, st.bottom, lover, Rng.from(i)) === 'hero') n++;
    expect(n).toBeGreaterThan(40);
  });
  it('奈落棟で遊ぶと団結が上がる', () => {
    const s = wingOf(10, 'prison', 2, 2, { emily: false, must: [DN] });
    s.wing = { day: 2, members: [], unity: 30, rivalry: {}, slots: [], seen: [], log: [] } as unknown as GameState['wing'];
    const st = arrowSetup(s)!;
    resolveArrow(s, st, playAll(s, st, () => null));
    expect(s.wing!.unity).toBe(30 + ARROW.unity);
  });
  it('台詞：席に着く 12 人＋候補の全員に 6 場面の台詞がある（エミリーの参加の一言を含む）、ターンの合図と 4 問の合図もある', () => {
    for (const k of ['round1', 'round2', 'round3', 'round4'] as const) expect(ARROW_DATA.host[k]?.t).toBeTruthy();
    expect(ARROW_DATA.host.turnM?.t).toBeTruthy();
    expect(ARROW_DATA.host.turnF?.t).toBeTruthy();
    for (const id of Object.keys(NPC_BY_ID) as NpcId[]) {
      const st = ARROW_DATA.styles[id];
      expect(st, id).toBeTruthy();
      for (const k of ['join', 'pick1', 'pick3', 'fromHero', 'mutual', 'none'] as const) expect(st!.lines[k]?.t, `${id} ${k}`).toBeTruthy();
    }
  });
});

describe('周りのリアクション（2026-12-22 本人：全員分用意して、毎回 男女から 2 人ぐらい）', () => {
  const KEYS: ReactKey[] = ['picked', 'pickedL', 'popular', 'missed', 'same', 'watch', 'watchL', 'tease', 'end'];
  const all = (Object.keys(NPC_BY_ID) as NpcId[]).filter((id) => !(RETIRED_IDS as readonly string[]).includes(id));
  const g = (id: CharId) => (id === 'hero' ? 'm' : NPC_BY_ID[id as NpcId].gender);
  it('抽選に入る全員に、9 種類のリアクションがある。名前は入れない（録音できる形）', () => {
    expect(all.length).toBeGreaterThanOrEqual(18);
    for (const id of all) for (const k of KEYS) {
      const l = styleLine(id, k);
      expect(l?.t, `${id} ${k}`).toBeTruthy();
      expect(l!.t).not.toMatch(/\{/);
    }
  });
  it('手作り版（機械が無い）では、機械・押すの話をしない', () => {
    for (const id of all) for (const k of ['join', 'pick1', 'pick3', 'fromHero', 'mutual', 'none', ...KEYS] as const) expect(styleLine(id, k, true)!.t, `${id} ${k}`).not.toMatch(/機械|誤作動|ボタン|押す|押し|ポチ/);
  });
  it('1 問ごとに男女 1 人ずつまで。起きた事に合う台詞だけで、4 問でなるべく多くの人が話す', () => {
    let spoken = 0, seats = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const s = wingOf(seed, 'living', 4, 4);
      const st = arrowSetup(s);
      if (!st) continue;
      const v = newVoices(st);
      const rounds = playAll(s, st, (q) => (arrowTurn(q) === 'm' ? st.top[seed % st.top.length] : null));
      const talked = new Set<CharId>();
      rounds.forEach((rd, q) => {
        const so = rounds.slice(0, q + 1);
        const out = reactPlan(s, st, so, q, v, Rng.from(seed * 10 + q));
        expect(out.length).toBeLessThanOrEqual(2);
        expect(new Set(out.map((r) => g(r.id))).size).toBe(out.length);
        expect(out.filter((r) => r.key === 'tease').length).toBeLessThanOrEqual(1);
        const cnt = arrowCounts(rd);
        for (const r of out) {
          expect(rd.mutual.flat()).not.toContain(r.id);
          if (r.key === 'fromHero') expect(rd.picks.hero).toBe(r.id);
          if (r.key === 'picked' || r.key === 'pickedL') { expect(rd.picks[r.a!]).toBe(r.id); expect(cnt.get(r.id)).toBe(1); }
          if (r.key === 'popular') expect(cnt.get(r.id)).toBe(r.n);
          if (r.key === 'none') expect(cnt.get(r.id) ?? 0).toBe(0);
          if (r.key === 'same') { expect(rd.picks[r.id]).toBe(r.b); expect(rd.picks[r.a!]).toBe(r.b); }
          if (r.key === 'watch' || r.key === 'watchL') { expect(rd.picks[r.a!]).toBe(r.b); expect([r.a, r.b]).not.toContain(r.id); }
          if (r.key === 'missed') { expect(rounds[q - 1].picks[r.id]).toBe(r.b); expect(rd.picks[r.b!]).not.toBe(r.id); }
          expect(arrowAboutText(s, r)).toBeTruthy();
          markSaid(v, r.id, r.key);
          talked.add(r.id);
        }
      });
      for (const r of endPlan(s, st, v, Rng.from(seed))) talked.add(r.id);
      // 進行役は合図でずっと話しているので数えない
      const npcs = [...st.top, ...st.bottom].filter((x) => x !== 'hero' && x !== st.leader);
      spoken += npcs.filter((x) => talked.has(x)).length;
      seats += npcs.length;
    }
    expect(seats).toBeGreaterThan(50);
    expect(spoken / seats).toBeGreaterThan(0.85);
  });
  it('進行役が両思いの当人なら、司会の「両思い、出た」は言わない。ほかの組は別の人が知らせる', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const s = wingOf(seed, 'living', 4, 4);
      const st = arrowSetup(s);
      if (!st || !st.top.includes(st.leader)) continue;
      const others = st.top.filter((x) => x !== st.leader);
      const mine = st.bottom.filter((x) => x !== 'hero');
      const rd = (mutual: [CharId, CharId][]) => ({ prompt: st.prompts[1], picks: {}, mutual }) as ArrowRound;
      const one = mutualPlan(st, rd([[st.leader, 'hero']]), newVoices(st), Rng.from(seed));
      expect(one.host).toBe(false);
      expect(one.own.map((r) => r.id)).toEqual([st.leader]);
      expect(one.tease).toEqual([]);
      const two = mutualPlan(st, rd([[st.leader, mine[0]], [others[0], mine[1]]]), newVoices(st), Rng.from(seed));
      expect(two.host).toBe(false);
      expect(two.own.length).toBe(2);
      expect(two.tease.length).toBe(1);
      expect([st.leader, mine[0], others[0], mine[1], 'hero']).not.toContain(two.tease[0].id);
      const no = mutualPlan(st, rd([[others[0], mine[1]]]), newVoices(st), Rng.from(seed));
      expect(no.host).toBe(true);
      expect(no.own.length).toBe(2);
      expect(no.tease).toEqual([]);
      return;
    }
    throw new Error('進行役が座る夜が見つからない');
  });
});
