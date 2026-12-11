/**
 * 本番 PANDEMIC ARK の探索から、新しい会議（ark_council.ts）の材料を作る（2026-12-11 本人「ARK を全部本番へ」）。
 *
 * 探索で各自が得た情報 → 会議の「事実」（CFact）：
 * - 目撃（sighting・棚の操作・隠れ）→ saw。同じ人・同じ時間帯は 1 件にまとめ、亡くなった人の部屋を優先
 * - 接近（contact）の相手がこのラウンドに亡くなった → near（「{d}のすぐそばにいた」）
 * - 秘密通路の出入りを見た → passage（感染者しか使えないので強い根拠）
 * - 検査官の検査（全ラウンド分、相手が生きている物）→ scan
 * - 所在確認スイッチ・公開納品（施設の確定記録、全員が知っている）→ record
 * 時間帯（始まってすぐ／真ん中あたり／終わりぎわ）は探索 3 分を 1 分ずつに分ける。
 * NPC は自分の記憶と公開の記録しか知らない（他人の役職・投票は読まない）。
 */
import type { CharId, NpcId } from '../data/characters';
import { NPC_BY_ID } from '../data/characters';
import type { CFact, CPerson, CSlot, CouncilSetup, CouncilState } from './ark_council';
import { ark2AreaDef, type Ark2Area } from './ark_deduction_layout';
import type { Ark2State } from './ark_deduction';

const EXPLORE = 180000;
const nameOf = (a: Ark2Area | undefined) => (a ? ark2AreaDef(a)?.name ?? String(a) : '');

/** そのラウンドの探索が始まった時刻（古いセーブは会議の前の時刻から逆算） */
export function arkExploreStart(s: Ark2State, round = s.round): number {
  return s.exploreAt?.[round] ?? Math.max(0, s.phaseAt - EXPLORE);
}
export function arkSlotOf(s: Ark2State, at: number, round = s.round): CSlot {
  const k = Math.floor((at - arkExploreStart(s, round)) / (EXPLORE / 3));
  return Math.max(0, Math.min(2, k)) as CSlot;
}

/** 時間帯ごとに、一番長くいた部屋（足取り trail から） */
function routeOf(s: Ark2State, id: CharId): [string, string, string] {
  const p = s.p[id]!;
  const start = arkExploreStart(s);
  const trail = (p.trail ?? []).filter((t) => t.round === s.round);
  const out: string[] = [];
  for (let k = 0; k < 3; k++) {
    const a = start + (k * EXPLORE) / 3;
    const b = a + EXPLORE / 3;
    const time = new Map<Ark2Area, number>();
    for (let i = 0; i < trail.length; i++) {
      const from = Math.max(a, trail[i].at);
      const to = Math.min(b, trail[i + 1]?.at ?? b);
      if (to > from) time.set(trail[i].area, (time.get(trail[i].area) ?? 0) + (to - from));
    }
    let best: Ark2Area | undefined;
    for (const [area, n] of time) if (!best || n > time.get(best)!) best = area;
    // その時間帯の足取りが無ければ、直前にいた部屋
    if (!best) best = [...trail].reverse().find((t) => t.at <= a)?.area ?? trail[0]?.area;
    out.push(best ? nameOf(best) : out.at(-1) ?? 'ラウンジ');
  }
  return out as [string, string, string];
}

export interface ArkCouncilOpts {
  heroName: string;
  heroGender: 'm' | 'f';
  /** 前の会議から持ち越す疑い */
  susp0?: CouncilState['susp'];
}

export function arkCouncilSetup(s: Ark2State, o: ArkCouncilOpts): CouncilSetup {
  const result = s.results.find((r) => r.round === s.round);
  const dead = result?.deaths ?? [];
  const deathAreas = dead.map((d) => result?.deathAreas?.[d]).filter(Boolean) as Ark2Area[];
  const deathArea = nameOf(deathAreas[0]) || 'ラウンジ';
  const spreaders = s.players.filter((id) => s.p[id]?.role === 'spreader');
  const people: Partial<Record<CharId, CPerson>> = {};
  for (const id of s.players) {
    const p = s.p[id]!;
    people[id] = {
      role: p.role,
      alive: p.alive,
      mates: p.role === 'spreader' ? spreaders.filter((x) => x !== id) : [],
      route: routeOf(s, id),
      gender: id === 'hero' ? o.heroGender : NPC_BY_ID[id as NpcId]?.gender ?? 'm',
    };
  }
  const facts: Omit<CFact, 'id'>[] = [];
  const key = new Set<string>();
  const add = (f: Omit<CFact, 'id'>) => {
    const k = `${f.owner}:${f.who}:${f.slot}:${f.kind === 'saw' ? 'saw' : f.kind}`;
    if (key.has(k)) return;
    key.add(k);
    facts.push(f);
  };
  // 秘密通路・すぐ近く（強い物）を先に入れ、目撃はその後（同じ人・同じ時間帯の目撃は1件）
  for (const owner of s.players) {
    const p = s.p[owner]!;
    if (!p.alive) continue;
    const mem = p.memories.filter((m) => m.round === s.round && m.who !== owner);
    for (const m of mem)
      if (m.kind === 'passage_enter' || m.kind === 'passage_exit') add({ kind: 'passage', owner, who: m.who, area: nameOf(m.area), slot: arkSlotOf(s, m.at) });
    for (const m of mem)
      if (m.kind === 'contact' && m.target && dead.includes(m.target)) add({ kind: 'near', owner, who: m.who, area: nameOf(m.area), slot: arkSlotOf(s, m.at), other: m.target });
    // 亡くなった人の部屋での目撃を先に（「{d}が倒れた部屋」の根拠になる）
    const saw = mem.filter((m) => m.kind !== 'passage_enter' && m.kind !== 'passage_exit' && m.source !== 'facility' && !dead.includes(m.who));
    saw.sort((a, b) => Number(nameOf(b.area) === deathArea) - Number(nameOf(a.area) === deathArea) || b.at - a.at);
    for (const m of saw) add({ kind: 'saw', owner, who: m.who, area: nameOf(m.area), slot: arkSlotOf(s, m.at) });
    // 研究室の入室記録など、施設から自分だけが得た記録は目撃として扱う
    for (const m of mem.filter((m) => m.source === 'facility' && !dead.includes(m.who))) add({ kind: 'saw', owner, who: m.who, area: nameOf(m.area), slot: arkSlotOf(s, m.at) });
    // 検査（前のラウンドの物も。相手が生きている物）
    for (const sc of p.scans)
      if (s.p[sc.target]?.alive)
        add({ kind: 'scan', owner, who: sc.target, area: nameOf(sc.area), slot: sc.round === s.round ? arkSlotOf(s, sc.at) : 0, positive: sc.positive });
  }
  // 施設の確定記録（全員が知っている）
  for (const e of (s.publicEvents ?? []).filter((e) => e.round === s.round)) {
    if (!s.p[e.from]?.alive && !dead.includes(e.from)) continue;
    add({ kind: 'record', owner: null, who: e.from, area: nameOf(e.area), slot: arkSlotOf(s, e.at) });
  }
  // 関係：友好度（f）と信用度（c、競技の信頼）
  const rel: CouncilState['rel'] = {};
  for (const a of s.players)
    for (const b of s.players) {
      if (a === b) continue;
      const pa = s.p[a]!;
      const c = pa.trust[b] ?? 50;
      const f = pa.friend?.[b] ?? c;
      (rel[a] ??= {})[b] = { f: Math.round(Math.max(0, Math.min(100, f))), c: Math.round(Math.max(0, Math.min(100, c))) };
    }
  return {
    seed: (s.rng.s ^ (s.round * 7919)) >>> 0 || 1,
    heroName: o.heroName,
    round: s.round,
    players: [...s.players],
    dead: [...dead],
    deathArea,
    supplies: [s.collected, s.target],
    people,
    facts,
    rel,
    susp0: o.susp0,
  };
}

/** 会議の後、関係の変化（約束破りに気づいた・約束した）を競技の信頼と友好度に戻す（次の会議に持ち越す） */
export function arkCouncilWriteBack(s: Ark2State, c: CouncilState): void {
  for (const a of s.players) {
    const pa = s.p[a];
    if (!pa) continue;
    for (const b of s.players) {
      if (a === b) continue;
      const r = c.rel[a]?.[b];
      if (!r) continue;
      pa.trust[b] = r.c;
      (pa.friend ??= {})[b] = r.f;
    }
  }
}
