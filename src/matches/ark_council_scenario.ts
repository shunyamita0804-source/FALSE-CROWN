/**
 * ARK 会議の試作用の場面づくり（開発者メニューとテスト用）。本番の ARK では探索の記憶から作る予定。
 * 探索3つの時間帯の足取りを乱数で作り、同じ部屋にいた人どうしの目撃・亡くなった人のすぐ近くの目撃・施設の記録・検査を置く。
 */
import { POOL_IDS, NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { Rng } from '../core/rng';
import { C_AREAS, type CFact, type CPerson, type CRole, type CSlot, type CouncilSetup, type CouncilState } from './ark_council';

export type CScene = 'heroAccused' | 'coverAsk' | 'free';
export interface CScenarioOpts {
  heroRole: CRole;
  scene: CScene;
  heroName: string;
  heroGender: 'm' | 'f';
  maxTopics?: number;
  cast?: NpcId[];
}
export function councilScenario(seed: number, o: CScenarioOpts): CouncilSetup {
  const rng = Rng.from(seed);
  const npcs = (o.cast ?? rng.shuffle([...POOL_IDS])).slice(0, 10) as NpcId[];
  const players: CharId[] = ['hero', ...npcs];
  const pool: CRole[] = ['spreader', 'spreader', 'insider', 'inspector', 'citizen', 'citizen', 'citizen', 'citizen', 'citizen', 'citizen', 'citizen'];
  pool.splice(pool.indexOf(o.heroRole), 1);
  rng.shuffle(pool);
  const role: Partial<Record<CharId, CRole>> = { hero: o.heroRole };
  npcs.forEach((id, i) => (role[id] = pool[i]));
  const dead = rng.pick(npcs.filter((id) => role[id] === 'citizen'));
  const spreaders = players.filter((id) => role[id] === 'spreader');
  const people: Partial<Record<CharId, CPerson>> = {};
  const deathArea = rng.pick(C_AREAS);
  for (const id of players) {
    const route = [rng.pick(C_AREAS), rng.pick(C_AREAS), rng.pick(C_AREAS)] as [string, string, string];
    people[id] = {
      role: role[id]!,
      alive: id !== dead,
      mates: role[id] === 'spreader' ? spreaders.filter((x) => x !== id) : [],
      route,
      gender: id === 'hero' ? o.heroGender : NPC_BY_ID[id as NpcId].gender,
    };
  }
  people[dead]!.route[2] = deathArea;
  const infector = rng.pick(spreaders);
  people[infector]!.route[2] = deathArea;
  const rel: CouncilState['rel'] = {};
  const set = (a: CharId, b: CharId, f: number, c: number) => ((rel[a] ??= {})[b] = { f: Math.round(Math.max(0, Math.min(100, f))), c: Math.round(Math.max(0, Math.min(100, c))) });
  for (const a of npcs) for (const b of players) if (a !== b) set(a, b, 50 + rng.gauss(0, 14), 50 + rng.gauss(0, 12));
  for (const a of spreaders) for (const b of spreaders) if (a !== b && a !== 'hero') set(a, b, 66 + rng.gauss(0, 6), 70);
  // 主人公を好いてくれている人が2〜3人いる
  const alive = npcs.filter((x) => x !== dead);
  for (const f of rng.shuffle([...alive]).slice(0, rng.int(2, 3))) set(f, 'hero', 72 + rng.int(0, 12), 64 + rng.int(0, 12));
  const facts: Omit<CFact, 'id'>[] = [];
  let forceTarget: CharId | undefined;
  let demoAskHero = false;
  let noRecord: CharId | undefined;
  if (o.scene === 'heroAccused') {
    people.hero!.route[2] = deathArea;
    const w = rng.pick(alive.filter((x) => people[x]!.role === 'citizen' || people[x]!.role === 'inspector'));
    people[w]!.route[2] = deathArea;
    facts.push({ kind: 'near', owner: w, who: 'hero', area: deathArea, slot: 2, other: dead });
    forceTarget = 'hero';
    noRecord = 'hero';
  } else if (o.scene === 'coverAsk') {
    const mate = people.hero!.mates.find((m) => m !== dead);
    const friend = mate ?? rng.pick(alive.filter((x) => people[x]!.role !== 'spreader' || o.heroRole === 'spreader'));
    set(friend, 'hero', 84, 74);
    (rel.hero ??= {})[friend] = { f: 78, c: 70 };
    const innocent = rng.chance(0.5) && !mate;
    if (innocent) {
      const other = rng.pick(C_AREAS.filter((a) => a !== deathArea));
      people[friend]!.route[2] = other;
      people.hero!.route[2] = other;
      facts.push({ kind: 'saw', owner: 'hero', who: friend, area: other, slot: 2 });
    } else people[friend]!.route[2] = deathArea;
    const w = rng.pick(alive.filter((x) => x !== friend && people[x]!.role !== 'spreader'));
    if (!innocent) {
      people[w]!.route[2] = deathArea;
      facts.push({ kind: 'near', owner: w, who: friend, area: deathArea, slot: 2, other: dead });
    } else facts.push({ kind: 'saw', owner: w, who: friend, area: deathArea, slot: 1 });
    forceTarget = friend;
    demoAskHero = true;
    noRecord = friend;
  }
  // 同じ部屋にいた人どうしの目撃（亡くなった人の部屋の終わりぎわは「すぐ近く」になりやすい）
  for (const slot of [0, 1, 2] as CSlot[])
    for (const a of players)
      for (const b of players) {
        if (a === b || a === dead || people[a]!.route[slot] !== people[b]!.route[slot] || b === dead) continue;
        if (facts.some((f) => f.owner === a && f.who === b && f.slot === slot)) continue;
        if (!rng.chance(0.6)) continue;
        const near = slot === 2 && people[a]!.route[2] === deathArea && rng.chance(b === infector ? 0.75 : 0.3);
        facts.push({ kind: near ? 'near' : 'saw', owner: a, who: b, area: people[a]!.route[slot], slot, other: near ? dead : undefined });
      }
  // 施設の記録（公開）：5件
  const recs = new Set<string>();
  for (let i = 0; i < 40 && recs.size < 5; i++) {
    const who = rng.pick(players.filter((x) => x !== dead));
    const slot = rng.int(0, 2) as CSlot;
    if (who === noRecord && slot === 2) continue;
    const k = `${who}:${slot}`;
    if (recs.has(k)) continue;
    recs.add(k);
    facts.push({ kind: 'record', owner: null, who, area: people[who]!.route[slot], slot });
  }
  // 検査官の検査：同じ部屋にいた1人
  const insp = players.find((x) => role[x] === 'inspector' && x !== dead);
  if (insp) {
    const seen = facts.filter((f) => f.owner === insp && f.kind !== 'record');
    const f = seen.length ? rng.pick(seen) : undefined;
    if (f) facts.push({ kind: 'scan', owner: insp, who: f.who, area: f.area, slot: f.slot, positive: role[f.who] === 'spreader' });
  }
  return {
    seed,
    heroName: o.heroName,
    players,
    dead: [dead],
    deathArea,
    supplies: [rng.int(14, 26), 56],
    people,
    facts,
    rel,
    maxTopics: o.maxTopics ?? 1,
    forceTarget,
    demoAskHero,
  };
}
