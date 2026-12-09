import { describe, expect, it } from 'vitest';
import { applyRescue, autoRescue, currentHolder, declineRescue, forgoRescue, heldCount, issueMedal, medals, npcAcceptsRescue, npcChooseRescue, promiseRescue, provisional, rescueCandidates, rescueError, resolveNpcRescue, startRescueDay, swapVictim } from '../src/core/rescue';
import { aliveIds, rel } from '../src/core/state';
import { applyMainResult, eliminate, endDay } from '../src/core/tournament';
import type { GameState } from '../src/core/types';
import { ALL_IDS, NPC_IDS, type CharId } from '../src/data/characters';
import { scheduleFor } from '../src/data/config';
import { Rng } from '../src/core/rng';
import { freshState } from './helpers';

/** day 日目の順位発表直後の状態を作る。ranking を渡さなければ ID 順 */
function ranked(day: number, order?: CharId[], seed = 1): GameState {
  const s = freshState(seed);
  for (let d = 1; d < day; d++) {
    const alive = aliveIds(s);
    eliminate(s, alive.filter((p) => p !== 'hero').at(-1)!);
    s.day = d + 1;
  }
  const alive = aliveIds(s);
  const ranking = order ? [...order.filter((p) => alive.includes(p)), ...alive.filter((p) => !order.includes(p))] : alive;
  applyMainResult(s, ranking, {});
  return s;
}
const bond = (s: GameState, a: CharId, b: CharId, like = 90) => { const r = rel(s, a, b); r.like = like; r.trust = 80; };
const houses = (s: GameState) => ({ living: aliveIds(s).filter((p) => s.actors[p].house === 'living').length, prison: aliveIds(s).filter((p) => s.actors[p].house === 'prison').length });

describe('救いの鍵（v11）', () => {
  it('DAY1〜9 は 1 位に 1 枚ずつ発行され、DAY10・11 は発行されない', () => {
    for (let day = 1; day <= 9; day++) {
      const s = ranked(day);
      const m = issueMedal(s)!;
      expect(m.holder).toBe(s.today.mainRanking![0]);
      expect(issueMedal(s)).toBe(m);
      expect(medals(s).filter((x) => x.day === day)).toHaveLength(1);
    }
    const s10 = ranked(10);
    expect(issueMedal(s10)).toBeNull();
    expect(startRescueDay(s10)).toBeNull();
  });

  it('使うと指名した人と生活棟の最下位が入れ替わり、人数と順位報酬は変わらない', () => {
    for (let day = 1; day <= 9; day++) {
      const s = ranked(day);
      const before = houses(s);
      const pieces = Object.fromEntries(aliveIds(s).map((p) => [p, s.actors[p].pieces]));
      const d = startRescueDay(s)!;
      const holder = d.order[0];
      const { prison, lowestLiving } = provisional(s);
      const target = prison[0];
      const swapped = applyRescue(s, holder, target);
      expect(swapped).toBe(lowestLiving);
      expect(s.actors[target].house).toBe('living');
      expect(s.actors[swapped].house).toBe('prison');
      expect(s.actors[holder].house).toBe('living');
      expect(houses(s)).toEqual(before);
      expect(houses(s).prison).toBe(scheduleFor(day).prison);
      for (const p of aliveIds(s)) expect(s.actors[p].pieces).toBe(pieces[p]);
      expect(heldCount(s, holder)).toBe(0);
      expect(d.done).toBe(true);
    }
  });

  it('自分、生活棟の人には使えない。1 日に 2 度は使えない', () => {
    const s = ranked(1);
    const d = startRescueDay(s)!;
    const holder = d.order[0];
    const { living, prison } = provisional(s);
    expect(rescueError(s, holder, holder)).not.toBeNull();
    expect(rescueError(s, holder, living[3])).not.toBeNull();
    expect(rescueError(s, living[1], prison[0])).not.toBeNull();
    applyRescue(s, holder, prison[0]);
    expect(rescueError(s, holder, prison[1])).not.toBeNull();
    expect(() => applyRescue(s, holder, prison[1])).toThrow();
    expect(houses(s).prison).toBe(4);
  });

  it('使わなければ配属は順位のまま、救いの鍵は持ち越して次の日に使える', () => {
    const s = ranked(1);
    const d = startRescueDay(s)!;
    const holder = d.order[0];
    const snap = aliveIds(s).map((p) => s.actors[p].house);
    forgoRescue(s, holder);
    expect(d.done).toBe(true);
    expect(aliveIds(s).map((p) => s.actors[p].house)).toEqual(snap);
    expect(rescueCandidates(s, holder)).toEqual([]);
    expect(heldCount(s, holder)).toBe(1);
    // 次の日：別の人が 1 位。持ち越した人は 1 位の後に決める
    endDay(s);
    const alive = aliveIds(s);
    const other = alive.find((p) => p !== holder)!;
    const order = [other, ...alive.filter((p) => p !== other && p !== holder).slice(0, 3), holder, ...alive.filter((p) => p !== other && p !== holder).slice(3)];
    applyMainResult(s, order, {});
    const d2 = startRescueDay(s)!;
    expect(d2.order).toEqual([other, holder]);
    expect(currentHolder(s)).toBe(other);
    forgoRescue(s, other);
    expect(currentHolder(s)).toBe(holder);
    const target = rescueCandidates(s, holder)[0];
    applyRescue(s, holder, target);
    expect(medals(s).find((m) => m.day === 1)).toMatchObject({ status: 'used', usedDay: 2, target });
    expect(heldCount(s, other)).toBe(1);
  });

  it('同じ日に 2 人が使う：順位の高い人から。救われた人は戻されず、代わりに送られた人は後の人が救える', () => {
    const s = ranked(1);
    // 主人公が DAY1 に得た救いの鍵を持っている状態にする（NPC の 1 位が今日の 1 枚目）
    const ids = aliveIds(s);
    medals(s).push({ day: 0, holder: 'hero', status: 'held' });
    const order: CharId[] = [ids.find((p) => p !== 'hero')!, ...ids.filter((p) => p !== 'hero').slice(1, 5), 'hero', ...ids.filter((p) => p !== 'hero').slice(5)];
    applyMainResult(s, order, {});
    const d = startRescueDay(s)!;
    const npc = order[0];
    expect(d.order).toEqual([npc, 'hero']);
    // 主人公は NPC が決めるまで使えない
    const prison0 = provisional(s).prison;
    expect(rescueError(s, 'hero', prison0[0])).not.toBeNull();
    // NPC が奈落棟の 1 人を救う：生活棟の最下位（8 位）が代わりに奈落棟へ
    const lowest = provisional(s).lowestLiving!;
    expect(applyRescue(s, npc, prison0[0])).toBe(lowest);
    // 主人公の番：救われた人は候補に出ない。代わりに送られた人は救える
    expect(currentHolder(s)).toBe('hero');
    const cands = rescueCandidates(s, 'hero');
    expect(cands).toContain(lowest);
    expect(cands).not.toContain(prison0[0]);
    // 次に送られるのは、救われた人を除いた生活棟の最下位（7 位）
    const next = order[6];
    expect(swapVictim(s)).toBe(next);
    expect(applyRescue(s, 'hero', lowest)).toBe(next);
    expect(s.actors[prison0[0]].house).toBe('living');
    expect(s.actors[lowest].house).toBe('living');
    expect(s.actors[next].house).toBe('prison');
    expect(houses(s).prison).toBe(4);
    expect(d.uses.map((u) => u.holder)).toEqual([npc, 'hero']);
    expect(d.done).toBe(true);
  });

  it('生活棟の最下位が持ち主自身なら、使うと自分が奈落棟へ行く（NPC はそうは使わない）', () => {
    const s = ranked(1);
    const ids = aliveIds(s).filter((p) => p !== 'hero');
    medals(s).push({ day: 0, holder: 'hero', status: 'held' });
    applyMainResult(s, [...ids.slice(0, 7), 'hero', ...ids.slice(7)], {});
    const d = startRescueDay(s)!;
    forgoRescue(s, d.order[0]);
    expect(currentHolder(s)).toBe('hero');
    expect(swapVictim(s)).toBe('hero');
    const t = rescueCandidates(s, 'hero')[0];
    applyRescue(s, 'hero', t);
    expect(s.actors.hero.house).toBe('prison');
    expect(s.actors[t].house).toBe('living');
    // NPC の場合
    const s2 = ranked(1);
    const n = NPC_IDS[3];
    medals(s2).push({ day: 0, holder: n, status: 'held' });
    const rest = aliveIds(s2).filter((p) => p !== n);
    applyMainResult(s2, [...rest.slice(0, 7), n, ...rest.slice(7)], {});
    startRescueDay(s2);
    forgoRescue(s2, currentHolder(s2)!);
    for (const p of aliveIds(s2)) bond(s2, n, p);
    expect(npcChooseRescue(s2, n)).toBeNull();
  });

  it('DAY 9 の後は残った救いの鍵が失効し、DAY 10 には使えない', () => {
    const s = ranked(9);
    const d = startRescueDay(s)!;
    forgoRescue(s, d.order[0]);
    expect(medals(s).find((m) => m.day === 9)!.status).toBe('expired');
  });

  it('指名された本人は辞退でき、辞退した人はその持ち主からもう指名できない', () => {
    const s = ranked(1);
    const d = startRescueDay(s)!;
    const holder = d.order[0];
    const { prison } = provisional(s);
    declineRescue(s, prison[0], holder);
    expect(rescueCandidates(s, holder)).not.toContain(prison[0]);
    expect(rescueError(s, holder, prison[0])).not.toBeNull();
    applyRescue(s, holder, prison[1]);
    expect(s.actors[prison[1]].house).toBe('living');
  });

  it('NPC の持ち主は関係で決める：親しい人を救い、関係が薄ければ使わない', () => {
    const order: CharId[] = [...NPC_IDS, 'hero'];
    const s = ranked(1, order);
    startRescueDay(s);
    const holder = NPC_IDS[0];
    expect(npcChooseRescue(s, holder)).toBeNull();
    bond(s, holder, NPC_IDS[9]);
    expect(npcChooseRescue(s, holder)).toBe(NPC_IDS[9]);
    const d = autoRescue(s)!;
    expect(d.uses[0]).toMatchObject({ target: NPC_IDS[9], swapped: NPC_IDS[7] });
  });

  it('主人公は入れ替えられる側になると拒否できず、救われる側なら辞退できる', async () => {
    // 主人公が生活棟の最下位
    const o1: CharId[] = [...NPC_IDS.slice(0, 7), 'hero', ...NPC_IDS.slice(7)];
    const s1 = ranked(1, o1);
    startRescueDay(s1);
    bond(s1, NPC_IDS[0], NPC_IDS[10]);
    let asked = 0;
    await resolveNpcRescue(s1, NPC_IDS[0], async () => { asked++; return false; });
    expect(asked).toBe(0);
    expect(s1.actors.hero.house).toBe('prison');
    // 主人公が奈落棟の予定で、1 位が主人公を救おうとする
    const s2 = ranked(1, [...NPC_IDS, 'hero']);
    const d2 = startRescueDay(s2)!;
    bond(s2, NPC_IDS[0], 'hero');
    await resolveNpcRescue(s2, NPC_IDS[0], async () => false);
    expect(s2.actors.hero.house).toBe('prison');
    expect(d2.declined[NPC_IDS[0]]).toContain('hero');
    expect(d2.uses).toEqual([]);
    expect(heldCount(s2, NPC_IDS[0])).toBe(1);
    const s3 = ranked(1, [...NPC_IDS, 'hero']);
    startRescueDay(s3);
    bond(s3, NPC_IDS[0], 'hero');
    await resolveNpcRescue(s3, NPC_IDS[0], async () => true);
    expect(s3.actors.hero.house).toBe('living');
    expect(rel(s3, 'hero', NPC_IDS[0]).debt).toBeGreaterThan(0);
  });

  it('救われた人は恩義を、入れ替えられた人は敵意を持つ', () => {
    const s = ranked(2);
    const d = startRescueDay(s)!;
    const holder = d.order[0];
    const { prison } = provisional(s);
    const swapped = applyRescue(s, holder, prison[0]);
    expect(rel(s, prison[0], holder).debt).toBeGreaterThanOrEqual(30);
    expect(rel(s, swapped, holder).hostility).toBeGreaterThanOrEqual(25);
    expect(s.facts.some((f) => f.type === 'rescue')).toBe(true);
    expect(s.board.some((b) => b.text.includes('救いの鍵'))).toBe(true);
  });

  it('救済の約束を破ると、約束した相手の信頼を失い、裏切りとして記録される', () => {
    const s = ranked(1);
    const holder = s.today.mainRanking![0];
    const { prison } = provisional(s);
    promiseRescue(s, holder, prison[0]);
    const trust0 = rel(s, prison[0], holder).trust;
    startRescueDay(s);
    applyRescue(s, holder, prison[1]);
    expect(rel(s, prison[0], holder).trust).toBeLessThan(trust0);
    expect(Object.values(s.infos).some((i) => i.kind === 'betrayal' && i.about.includes(holder))).toBe(true);
    // 約束を守った場合は記録されない
    const s2 = ranked(1);
    promiseRescue(s2, holder, prison[0]);
    startRescueDay(s2);
    applyRescue(s2, holder, prison[0]);
    expect(Object.values(s2.infos).some((i) => i.kind === 'betrayal')).toBe(false);
  });

  it('保存して読み込んでも、使用済みの救いの鍵は使えず、順番も崩れない', () => {
    const s = ranked(1);
    const d = startRescueDay(s)!;
    applyRescue(s, d.order[0], provisional(s).prison[0]);
    const loaded = JSON.parse(JSON.stringify(s)) as GameState;
    expect(startRescueDay(loaded)!.done).toBe(true);
    expect(rescueError(loaded, d.order[0], provisional(loaded).prison[1])).not.toBeNull();
    expect(houses(loaded).prison).toBe(4);
  });

  it('古いセーブ（当日限りの記録）から、救いの鍵の記録を作り直す', () => {
    const s = ranked(2);
    const h = s.today.mainRanking![0];
    s.history.push({ day: 1, rescue: { holder: h, status: 'used', target: 'hero', swapped: NPC_IDS[0], declined: [] } } as never);
    s.history.push({ day: 1, rescue: { holder: h, status: 'forgone', declined: [] } } as never);
    delete s.medals;
    expect(medals(s)).toEqual([{ day: 1, holder: h, status: 'used', usedDay: 1, target: 'hero', swapped: NPC_IDS[0] }]);
  });

  it('強く嫌っている相手からの救済は断る', () => {
    const s = ranked(1);
    const d = startRescueDay(s)!;
    const target = provisional(s).prison[0] as (typeof NPC_IDS)[number];
    expect(npcAcceptsRescue(s, target, d.order[0])).toBe(true);
    rel(s, target, d.order[0]).hostility = 80;
    expect(npcAcceptsRescue(s, target, d.order[0])).toBe(false);
  });

  it('主人公への補正がない：関係を無作為に与えた時、主人公が救われる割合は他の参加者と同じ水準', () => {
    const saved: Record<string, number> = {};
    const eligible: Record<string, number> = {};
    for (let seed = 1; seed <= 600; seed++) {
      const rng = Rng.from(seed * 7919);
      const order = rng.shuffle([...ALL_IDS]);
      const s = ranked(1, order, seed);
      for (const a of ALL_IDS) for (const b of ALL_IDS) if (a !== b) { const r = rel(s, a, b); r.like = rng.int(-60, 90); r.trust = rng.int(0, 90); r.hostility = rng.int(0, 40); }
      for (const p of provisional(s).prison) eligible[p] = (eligible[p] ?? 0) + 1;
      const d = autoRescue(s);
      for (const u of d?.uses ?? []) saved[u.target] = (saved[u.target] ?? 0) + 1;
    }
    const rate = (id: string) => (saved[id] ?? 0) / Math.max(1, eligible[id] ?? 0);
    const npcRates = NPC_IDS.map(rate);
    const avg = npcRates.reduce((a, b) => a + b, 0) / npcRates.length;
    expect(avg).toBeGreaterThan(0.02);
    console.log('救済率 主人公', rate('hero').toFixed(3), 'NPC 平均', avg.toFixed(3), 'NPC 範囲', Math.min(...npcRates).toFixed(3), Math.max(...npcRates).toFixed(3));
    expect(rate('hero')).toBeGreaterThan(Math.min(...npcRates) - 0.08);
    expect(rate('hero')).toBeLessThan(Math.max(...npcRates) + 0.08);
  });
});
