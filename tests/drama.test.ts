/**
 * 揉め事と良い出来事（2026-12-23 本人、core/drama.ts・data/drama_1223.json）。
 * 台本の抜け（役の印の残り・表の不足・知らない条件）を、人・性別・棟・選択肢の全部の組で確かめ、大会を通した抽選の決まりも確かめる。
 */
import { describe, expect, it } from 'vitest';
import { newGame } from '../src/core/state';
import { existsSync } from 'node:fs';
import { fillNames, NPC_BY_ID, POOL_IDS, setHeroGenderSource, type NpcId } from '../src/data/characters';
import { afterDue } from '../src/core/afterline';
import {
  applyCall, applyDrama, castScene, ctxOf, DRAMA, DRAMA_DATA, DRAMA_SCENES, dramaById, dramaInviteToday, dramaOf, dramaSay, dramaText, dramaTurn, fadeAccuse, finishDrama, inTable, MONICA, nextBark, noteDramaAfter,
  optionOpen, prepareOption, queueDrama, REX, REX_TARGETS, stageOf, tableLines, todaysDrama, voices, WATT, wattStalks, type DramaCtx, type DramaScene, type DramaStage, type PlayLine,
} from '../src/core/drama';
import { heroWing, PAIR_SCENES, pairTime, todaysPair, wingNpcs, type PairScene } from '../src/core/lifeScenes';
import { noteSceneAfter, SCENE_AFTER, sceneAfterRow } from '../src/core/sceneAfter';
import { rel } from '../src/core/state';
import { drawDailyMains } from '../src/core/lineup';
import { FIRST_LOCKED_IDS } from '../src/core/castUnlock';
import { Rng } from '../src/core/rng';
import { ROOMS } from '../src/world/maps';
import { homeOf } from '../src/world/rooms';
import type { GameState } from '../src/core/types';

const ALL = POOL_IDS;
/** 出る人を顔ぶれに入れた大会 */
function game(seed: number, need: NpcId[], gender: 'm' | 'f', wing: 'living' | 'prison' = 'living', day = 3): GameState {
  const s = newGame({ gender, name: '試験', seed, cast: [...need, ...ALL.filter((n) => !need.includes(n))].slice(0, 11) });
  setHeroGenderSource(() => gender);
  s.day = day;
  s.phase = 'night';
  s.phaseLeft = 120_000;
  for (const a of Object.values(s.actors)) if (a) a.house = wing;
  s.today.mainRanking = ['hero', ...need.slice(0, 5)];
  return s;
}
/** 絵が無い表情（通常の顔に置き換わる） */
const noFace = new Set<string>();
const membersIn = (sc: PairScene): NpcId[] => sc.members ?? [sc.a!, sc.b!];
const BAD = /[{}\[\]|]|undefined|NaN/;
function check(lines: PlayLine[], tag: string): void {
  for (const l of lines) {
    const t = fillNames(l.t).replace(/\{player\}/g, '試験');
    expect(t.trim().length, `${tag} 空の行`).toBeGreaterThan(0);
    expect(t, `${tag} 印の残り`).not.toMatch(BAD);
    expect(l.s === 'narrator' || l.s === 'hero' || l.s === 'host_observer' || l.s in NPC_BY_ID, `${tag} 話し手 ${l.s}`).toBe(true);
    if (l.e && l.e !== 'normal' && l.s in NPC_BY_ID && !existsSync(`public/assets/characters/${l.s}/portrait_${l.e}.webp`)) noFace.add(`${l.s}:${l.e}`);
  }
}
/** その場面に出る役の、すべての組（役は多くて 2 つ） */
function casts(sc: DramaScene): Record<string, NpcId>[] {
  let out: Record<string, NpcId>[] = [{}];
  for (const [r, def] of Object.entries(sc.roles ?? {})) {
    let ids: readonly NpcId[] = def.from ?? [];
    if (def.by === 'wv' || (def.by === 'keep' && sc.id[0] === 'W')) ids = ['npc_03_kurose', MONICA];
    else if (def.by === 'rv' || def.by === 'keep') ids = REX_TARGETS.filter((n) => !def.not?.includes(n));
    else if (def.by === 'lover') ids = ['npc_03_kurose', 'npc_05_shiraishi', 'npc_11_kisaragi', 'npc_16_yulia', 'npc_19_celine', 'npc_06_kiryu', 'npc_17_allen', 'npc_18_lance', WATT, REX];
    out = out.flatMap((v) => ids.filter((n) => !Object.values(v).includes(n)).map((n) => ({ ...v, [r]: n })));
  }
  return out;
}

describe('台本', () => {
  it('部屋はその棟の物。続き先・表・人の id が実在する', () => {
    for (const sc of DRAMA_SCENES) {
      for (const r of sc.rooms.L ?? []) expect(ROOMS[r]?.area, `${sc.id}:${r}`).toBe('living');
      for (const r of sc.rooms.P ?? []) expect(ROOMS[r]?.area, `${sc.id}:${r}`).toBe('prison');
      for (const f of [...(sc.fx ?? []), ...sc.options.flatMap((o) => o.fx ?? [])]) {
        if (f[0] === 'next' || f[0] === 'else' || f[0] === 'visit') for (const id of String(f[1]).split('|')) expect(dramaById(id), `${sc.id}→${id}`).toBeTruthy();
      }
      if (sc.kind !== 'visit' && !sc.when?.free) expect(sc.options.length, sc.id).toBeGreaterThan(1);
      expect(sc.title, sc.id).toBeTruthy();
    }
    expect(new Set(DRAMA_SCENES.map((x) => x.id)).size).toBe(DRAMA_SCENES.length);
  });

  it('全部の場面を、出る人・性別・棟・選択肢・順位・予想の当たり外れの全部の組で流しても、印の残りや空の場面が無い', () => {
    let n = 0;
    for (const sc of DRAMA_SCENES) {
      const wings = sc.kind === 'visit' ? ['living'] as const : (['living', 'prison'] as const).filter((w) => (w === 'living' ? sc.rooms.L : sc.rooms.P)?.length && (!sc.when?.wing || sc.when.wing === w));
      for (const wing of wings) for (const gender of sc.when?.hero ? [sc.when.hero] : (['m', 'f'] as const)) for (const [ci, v0] of casts(sc).entries()) {
        const host = sc.kind === 'visit' ? { HO: DRAMA_SCENES.find((q) => q.options.some((o) => o.fx?.some((f) => f[0] === 'visit' && f[1] === sc.id)))!.when!.from![0] as NpcId } : {};
        const v = { V: 'npc_03_kurose' as NpcId, ...(sc.when?.fallen ? { D: 'npc_04_mido' as NpcId } : {}), ...v0, ...host };
        const main = sc.kind === 'visit' ? [v.HO as NpcId] : stageOf(sc, v);
        const need = [...new Set([...main, ...Object.values(v), WATT, REX, MONICA])] as NpcId[];
        const make = () => {
          const s = game(100 + ci, need.filter((x) => NPC_BY_ID[x]), gender, wing);
          if (sc.roles?.L) s.lover = { id: v0.L, missed: {}, solved: [], seen: [] } as never;
          dramaOf(s).guess = { kind: ['brain', 'lie', 'team'][ci % 3], day: 1 + (ci % 7), n: 1 + (ci % 3) };
          dramaOf(s).count[sc.id] = ci % 3;
          const x: DramaCtx = ctxOf({ day: s.day, id: sc.id, wing, room: (wing === 'prison' ? sc.rooms.P : sc.rooms.L)?.[0] ?? 'living_hallway', vars: { ...v }, since: s.day - 1 }, wingNpcs(s).slice(0, 8));
          return { s, x };
        };
        const say = (s: GameState, x: DramaCtx, lines: DramaScene['pre'], tag: string) => {
          const out = lines.flatMap((l) => (l.s === '+' || l.s === '>' ? [] : l.s === '*' ? voices(s, l.k!, l.n ?? 3, x, main) : dramaSay(s, l, x)));
          check(out, tag);
          return out;
        };
        const { s, x } = make();
        const tag = `${sc.id}/${wing}/${gender}/${JSON.stringify(v0)}`;
        expect(say(s, x, sc.pre, tag).length, tag).toBeGreaterThan(0);
        if (sc.q) check([{ s: 'narrator', t: dramaText(s, sc.q, x) }], tag);
        for (const [oi, o] of (sc.options.length ? sc.options : [undefined]).entries()) {
          const g = make();
          if (o) {
            if (!optionOpen(g.s, o, g.x.vars).ok && /\{[A-Z]\}/.test(o.label) && !Object.keys(v0).includes(/\{([A-Z])\}/.exec(o.label)![1])) continue;
            check([{ s: 'narrator', t: dramaText(g.s, o.label, g.x) }], `${tag}#${oi}`);
            prepareOption(g.s, o, g.x);
            const out = say(g.s, g.x, o.lines, `${tag}#${oi}`);
            const call = o.fx?.find((f) => f[0] === 'call');
            const visit = o.fx?.some((f) => f[0] === 'visit');
            if (!call && !visit) expect(out.length, `${tag}#${oi} 選んだ後の台詞`).toBeGreaterThan(0);
            if (call) for (const h of ALL.filter((id) => inTable(String(call[2]), id) && !main.includes(id) && !Object.values(v).includes(id) && g.s.actors[id])) {
              const c = make(); c.x.vars[String(call[1])] = h;
              check(tableLines(c.s, String(call[2]), h, c.x), `${tag}#${oi}@${h}`);
              applyCall(c.s, String(call[2]), h, c.x);
              expect(afterDue(c.s, h), `${tag}@${h} 呼んだ人の最初の一言`).toBeTruthy();
            }
          }
          applyDrama(g.s, [...(sc.fx ?? []), ...(o?.fx ?? [])], g.x, main);
          noteDramaAfter(g.s, [...(sc.after ?? []), ...(o?.after ?? [])], g.x);
          for (const [id, a] of Object.entries(g.s.afterLines ?? {})) check(a!.lines.map(([t, e]) => ({ s: id, t, e })), `${tag}#${oi} 最初の一言`);
          n++;
        }
      }
    }
    expect(n).toBeGreaterThan(1500);
    expect([...noFace].sort()).toEqual([]);
  }, 60_000);

  it('出来事の後、話した人の誰かに必ず「最初の一言」が残る（部屋へ行く選択は、部屋の場面の後に残る）', () => {
    const bare: string[] = [];
    for (const sc of DRAMA_SCENES) for (const [i, o] of (sc.options.length ? sc.options : [{ label: '', lines: [], fx: [], after: [] }]).entries()) {
      if (o.fx?.some((f) => f[0] === 'visit' || f[0] === 'call')) continue;
      if (![...(sc.after ?? []), ...(o.after ?? [])].length) bare.push(`${sc.id}#${i}`);
    }
    // 皆の前の話（M3）は、疑っている全員に別の一言（doubt）がもう付いている
    expect(bare.filter((x) => !/^M3f?#/.test(x))).toEqual([]);
  });

  it('最初の一言に「昨日」「さっき」を書かない（1〜3 日後に出るため、日がずれる）', () => {
    const bad: string[] = [];
    const scan = (tag: string, lines?: [string, string?][]) => { for (const [t] of lines ?? []) if (/昨日|きのう|さっき|今朝|昨夜|ゆうべ/.test(t)) bad.push(`${tag}: ${t}`); };
    for (const sc of DRAMA_SCENES) for (const a of [...(sc.after ?? []), ...sc.options.flatMap((o) => o.after ?? [])]) scan(sc.id, a.lines as never);
    for (const [k, T] of Object.entries(DRAMA_DATA.after)) for (const r of Object.values(T)) scan(k, r.lines as never);
    expect(bad).toEqual([]);
  });
});

/** 大会を 1 回通す（主人公は毎日の場面を全部見て、選択は乱数）。画面は使わない */
export function runTournament(seed: number, gender: 'm' | 'f', days = 8, first = false): { s: GameState; seen: { day: number; id: string; who: NpcId[]; slot: boolean }[]; old: NpcId[][] } {
  const rng = Rng.derive(seed, 'drama-sim');
  const s = newGame({ gender, name: '試験', seed, cast: first ? ALL.filter((n) => !FIRST_LOCKED_IDS.includes(n)) : rng.shuffle([...ALL]).slice(0, 11) });
  drawDailyMains(s);
  setHeroGenderSource(() => gender);
  const seen: { day: number; id: string; who: NpcId[]; slot: boolean }[] = [];
  const old: NpcId[][] = [];
  const play = (st: DramaStage, sc: DramaScene) => {
    const main = sc.kind === 'visit' ? [st.vars.HO] : stageOf(sc, st.vars);
    const x = ctxOf(st, main);
    seen.push({ day: s.day, id: sc.id, who: [...new Set([...main, ...(sc.id[0] === 'W' ? [WATT] : [])])], slot: !!st.slot });
    const open = sc.options.filter((o) => optionOpen(s, o, st.vars).ok);
    const o = open.length ? rng.pick(open) : undefined;
    if (o) prepareOption(s, o, x);
    const r = applyDrama(s, [...(sc.fx ?? []), ...(o?.fx ?? [])], x, main);
    finishDrama(s, st);
    noteDramaAfter(s, [...(sc.after ?? []), ...(o?.after ?? [])], x);
    s.simTime += 100_000;
    if (r.visit) play({ day: s.day, id: r.visit, wing: 'living', room: homeOf(s, main[0]), vars: { ...st.vars, HO: main[0] } }, dramaById(r.visit)!);
  };
  for (let day = 1; day <= days; day++) {
    s.day = day;
    s.today = {} as never;
    const alive = Object.values(s.actors).filter((a) => a?.alive).map((a) => a.id);
    for (const phase of ['morning', 'house', 'night'] as const) {
      s.phase = phase;
      s.phaseLeft = phase === 'night' ? 100_000 : 60_000;
      s.simTime += 200_000;
      if (phase === 'house') {
        const rank = rng.shuffle([...alive]);
        s.today.mainRanking = rank;
        rank.forEach((id, i) => { s.actors[id].house = i >= rank.length - Math.ceil(rank.length / 3) ? 'prison' : 'living'; });
      }
      if (day === 1 && phase === 'morning') { for (const id of alive) s.actors[id].house = 'living'; continue; }
      if (!pairTime(s)) continue;
      // 1 対 1 で話したことにする（M10 の条件）
      s.flags[`greet:${day}:${MONICA}`] = 1;
      const p = todaysPair(s);
      if (p && !p.done) { p.done = true; old.push(p.members ?? [p.a, p.b]); }
      for (let i = 0; i < 4; i++) {
        const st = todaysDrama(s);
        if (!st || st.done) break;
        play(st, dramaById(st.id)!);
      }
    }
    const out = rng.shuffle(alive.filter((id) => id !== 'hero' && s.actors[id].house === 'prison'))[0];
    if (out) { s.actors[out].alive = false; s.actors[out].eliminatedDay = day; }
  }
  return { s, seen, old };
}

describe('大会を通した抽選', () => {
  const runs = Array.from({ length: 120 }, (_, i) => runTournament(5000 + i * 7, i % 2 ? 'f' : 'm'));
  it('揉め事は上限まで。3 日続けて揉め事だけにならない（言いがかりの続きを除く）', () => {
    for (const { s } of runs) {
      const log = dramaOf(s).log;
      expect(log.filter((x) => x.kind === 'trouble' && !['M3', 'M3f', 'M4', 'M6', 'R6'].includes(x.id)).length).toBeLessThanOrEqual(DRAMA.maxTrouble);
      const h = log.filter((x) => x.kind !== 'light');
      for (let i = 2; i < h.length; i++) if (h.slice(i - 2, i + 1).every((x) => x.kind === 'trouble')) expect(h.slice(i - 2, i + 1).some((x) => x.id[0] === 'M' || x.id === 'R6'), JSON.stringify(h)).toBe(true);
    }
  });
  it('レックスに絡まれる人は 1 大会 2 人まで。同じ場面は決まった回数まで。1 日の専用の枠は 1 つ', () => {
    for (const { s, seen } of runs) {
      expect(new Set(dramaOf(s).victims).size).toBeLessThanOrEqual(DRAMA.maxVictims);
      const c: Record<string, number> = {};
      for (const x of seen) { c[x.id] = (c[x.id] ?? 0) + 1; expect(c[x.id], x.id).toBeLessThanOrEqual(dramaById(x.id)!.when?.times ?? (dramaById(x.id)!.kind === 'visit' ? 9 : 1)); }
      for (let d = 1; d <= 8; d++) expect(seen.filter((x) => x.day === d && x.slot).length).toBeLessThanOrEqual(1);
    }
  });
  it('顔ぶれにいるワット・レックス・モニカは、ほとんどの大会で一度は場面に出る。良い出来事も出る', () => {
    let have = 0, hit = 0, good = 0;
    for (const { s, seen } of runs) {
      for (const n of [WATT, REX, MONICA]) if (s.cast!.includes(n)) { have++; if (seen.some((x) => x.who.includes(n))) hit++; }
      good += dramaOf(s).log.filter((x) => x.kind === 'good').length;
    }
    // 棟が分かれる・早く脱落する分は出ない（ほかに、普段の一言と付きまといが毎日ある）
    expect(hit / have).toBeGreaterThan(0.65);
    expect(good / runs.length).toBeGreaterThan(1.5);
  });
  it('数を出す（DRAMA_SIM=1）', () => {
    if (!process.env.DRAMA_SIM) return;
    for (const first of [true, false]) {
      const rs0 = Array.from({ length: 600 }, (_, i) => runTournament(9000 + i * 7, i % 2 ? 'f' : 'm', 8, first));
      const row = (n: NpcId) => {
        const rs = rs0.filter((r) => r.s.cast!.includes(n));
        const oldN = rs.map((r) => r.old.filter((m) => m.includes(n)).length), all = rs.map((r, i) => oldN[i] + r.seen.filter((x) => x.who.includes(n)).length);
        const avg = (a: number[]) => (a.reduce((p, q) => p + q, 0) / a.length).toFixed(2), zero = (a: number[]) => `${((100 * a.filter((x) => !x).length) / a.length).toFixed(0)}%`;
        return `${NPC_BY_ID[n].name}\t前 ${avg(oldN)} 回・0回 ${zero(oldN)}\t後 ${avg(all)} 回・0回 ${zero(all)}`;
      };
      const cnt = (k: string) => (rs0.reduce((p, r) => p + dramaOf(r.s).log.filter((x) => x.kind === k).length, 0) / rs0.length).toFixed(2);
      const ids: Record<string, number> = {};
      for (const r of rs0) for (const x of r.seen) ids[x.id] = (ids[x.id] ?? 0) + 1;
      const acc = rs0.filter((r) => dramaOf(r.s).accuse);
      console.log(first ? '【初回の顔ぶれ】' : '【全員から抽選】', `\n${[WATT, REX, MONICA].map(row).join('\n')}\n揉め事 ${cnt('trouble')} 良い ${cnt('good')} 軽い ${cnt('light')} 全場面 ${(rs0.reduce((p, r) => p + r.seen.length, 0) / rs0.length).toFixed(2)}\n言いがかり ${acc.length} 件中 晴れた ${acc.filter((r) => dramaOf(r.s).accuse!.cleared).length}\n出ない場面: ${DRAMA_SCENES.filter((x) => !ids[x.id]).map((x) => x.id).join(' ')}\n${JSON.stringify(ids)}`);
    }
  }, 60_000);
});

describe('仕組み', () => {
  it('モニカの言いがかり：信用が下がり、疑いの一言が残る。晴らすと戻り、わびる。晴らさなければ 3 日で半分戻る', () => {
    const s = game(9, [MONICA, 'npc_03_kurose', 'npc_17_allen'], 'm');
    const x = ctxOf({ day: 3, id: 'M2', wing: 'living', room: 'dining', vars: {} }, []);
    const before = rel(s, 'npc_03_kurose', 'hero').trust;
    applyDrama(s, [['accuse', 1]], x, [MONICA]);
    const low = rel(s, 'npc_03_kurose', 'hero').trust;
    expect(low).toBeLessThan(before);
    expect(afterDue(s, 'npc_03_kurose')?.id).toBe('drama:doubt');
    const saved = JSON.parse(JSON.stringify(s)) as GameState;
    for (let i = 0; i < 6; i++) { saved.day++; fadeAccuse(saved); fadeAccuse(saved); }
    expect(rel(saved, 'npc_03_kurose', 'hero').trust).toBeGreaterThanOrEqual(low + (before - low) / 2 - 1);
    expect(rel(saved, 'npc_03_kurose', 'hero').trust).toBeLessThan(before);
    applyDrama(s, [['clear']], x, [MONICA]);
    expect(rel(s, 'npc_03_kurose', 'hero').trust).toBe(before);
    expect(afterDue(s, 'npc_03_kurose')?.id).toBe('drama:sorry');
  });
  it('証言が 2 つそろうと、皆の前の話（R6）が予約される。1 つでは起きない', () => {
    const s = game(11, [REX, 'npc_16_yulia'], 'm');
    const x = ctxOf({ day: 3, id: 'R5', wing: 'living', room: 'dining', vars: { V: 'npc_16_yulia' } }, []);
    applyDrama(s, [['proof', 1]], x, ['npc_16_yulia']);
    expect(dramaOf(s).queue.length).toBe(0);
    applyDrama(s, [['proof', 1]], x, ['npc_16_yulia']);
    expect(dramaOf(s).queue.map((q) => q.id)).toEqual(['R6']);
    s.day = 4; s.phase = 'house';
    s.simTime += 1e6;
    s.today = {} as never;
    expect(todaysDrama(s)?.id).toBe('R6');
  });
  it('出来事の誘いがある日は、その人のふつうの誘いを出さない目印が立つ（ほかの人は立たない）', () => {
    const s = game(13, [MONICA, 'npc_03_kurose'], 'm');
    const d = dramaOf(s);
    d.today = { day: 3, id: 'M1', wing: 'living', room: 'dining', vars: {}, slot: true };
    expect(dramaInviteToday(s, MONICA)).toBe(true);
    expect(dramaInviteToday(s, 'npc_03_kurose')).toBe(false);
    d.today.done = true;
    expect(dramaInviteToday(s, MONICA)).toBe(false);
  });
  it('ワットの付きまとい：ふだんはココかモニカ。連れ出した翌日までは休み、W7 の後は止まる', () => {
    const s = game(15, [WATT, 'npc_03_kurose', MONICA], 'm');
    expect(['npc_03_kurose', MONICA]).toContain(wattStalks(s));
    const x = ctxOf({ day: 3, id: 'W1', wing: 'living', room: 'living_hallway', vars: { V: 'npc_03_kurose' } }, []);
    applyDrama(s, [['rest']], x, [WATT]);
    expect(wattStalks(s)).toBeNull();
    s.day = 5;
    expect(wattStalks(s)).toBeTruthy();
    applyDrama(s, [['flag', 'dr_w7'], ['endw']], x, [WATT]);
    expect(wattStalks(s)).toBeNull();
  });
  it('棟が替わって起こせなくなった続き物は、予約に戻る', () => {
    const s = game(17, [WATT, 'npc_03_kurose', MONICA, REX], 'm', 'living');
    s.phase = 'morning';
    queueDrama(s, 'W3a', '0', { V: 'npc_03_kurose' });
    dramaOf(s).queue[0].when = '0';
    dramaOf(s).openDay = 3; dramaOf(s).openLate = false;
    const st = todaysDrama(s);
    expect(st?.id).toBe('W3a');
    s.actors.hero.house = 'prison';
    todaysDrama(s);
    expect(dramaOf(s).queue.some((q) => q.id === 'W3a') || dramaOf(s).today?.id === 'W3a').toBe(true);
  });
  it('普段の一言：1 日 3 回まで、全部の相手で印が残らない', () => {
    for (const who of [WATT, REX, MONICA]) for (const to of ALL.filter((n) => n !== who)) for (const g of ['m', 'f'] as const) {
      const s = game(21, [who, to], g);
      let n = 0;
      for (let i = 0; i < 6; i++) { const b = nextBark(s, who, to); if (!b) break; n++; check([{ s: 'narrator', t: b.a }, ...(b.b ? [{ s: 'narrator', t: b.b }] : [])], `${who}→${to}`); }
      expect(n).toBeLessThanOrEqual(3);
      if (who === MONICA || (who === REX && NPC_BY_ID[to].gender === 'f')) expect(n, `${who}→${to}`).toBeGreaterThan(0);
    }
  });
  it('セーブして読み直しても、予約と今日の場面が同じ', () => {
    const { s } = runTournament(777, 'm', 4);
    const t = JSON.parse(JSON.stringify(s)) as GameState;
    expect(t.drama).toEqual(s.drama);
    expect(todaysDrama(t)?.id).toBe(todaysDrama(s)?.id);
  });
  it('古いセーブ（drama が無い）でも、そのまま始まる', () => {
    const s = game(23, [WATT, REX, MONICA], 'm');
    delete s.drama;
    s.phase = 'house';
    expect(() => todaysDrama(s)).not.toThrow();
    expect(dramaTurn(s)).toEqual({ trouble: true, mustGood: false });
    expect(heroWing(s)).toBe('living');
    expect(castScene(s, dramaById('R1')!, {}, Rng.derive(1, 'x'))?.V).toBeTruthy();
  });
});

describe('既存の出来事の後の最初の一言（data/scene_after.json）', () => {
  const GONE = ['npc_08_dojima', 'npc_12_kuze'];
  const DAY = /昨日|今朝|さっき|ゆうべ|おととい|きのう/;
  it('今の顔ぶれの全部の選択肢に一言があり、その場にいた人が言う。絵が無い表情・日の言葉・印の残りが無い', () => {
    const bad: string[] = [];
    let n = 0;
    for (const sc of PAIR_SCENES) {
      const mem = membersIn(sc);
      if (mem.some((x) => GONE.includes(x))) continue;
      for (const [prison, opts] of [[false, sc.options], [true, sc.prison?.options]] as const) {
        opts?.forEach((o, i) => {
          const row = sceneAfterRow(sc.id, prison, i);
          if (!row) { if (!o.later) bad.push(`${sc.id} ${i} 無い`); return; }
          n++;
          if (!mem.includes(row[0])) bad.push(`${sc.id} ${i} 話す人`);
          if (row[2] !== 'normal' && !existsSync(`public/assets/characters/${row[0]}/portrait_${row[2]}.webp`)) bad.push(`${sc.id} ${i} 表情 ${row[0]}:${row[2]}`);
          if (DAY.test(row[1]) || BAD.test(fillNames(row[1]))) bad.push(`${sc.id} ${i} ${row[1]}`);
        });
      }
    }
    for (const id of POOL_IDS) expect(SCENE_AFTER.pool[id], id).toBeTruthy();
    expect(bad).toEqual([]);
    expect(n).toBeGreaterThan(680);
  });
  it('選ぶと一言が残る。自分の一言（later）がある人には重ねない。嫌な思いをした人は気まずい一言', () => {
    const s = game(5, ['npc_03_kurose', REX], 'm');
    const sc = PAIR_SCENES.find((x) => x.id === 'pair_coco_rex')!;
    noteSceneAfter(s, sc.id, false, membersIn(sc), 0, sc.options[0]);
    expect(afterDue(s, 'npc_03_kurose')?.lines[0][0]).toContain('ありがとう');
    expect(afterDue(s, REX)?.tone).toBe('awkward');
    const w = PAIR_SCENES.find((x) => x.options.some((o) => o.later && membersIn(x).includes(o.later.s)))!;
    const k = w.options.findIndex((o) => o.later && membersIn(w).includes(o.later.s));
    const g = game(6, membersIn(w), w.hero ?? 'm');
    noteSceneAfter(g, w.id, false, membersIn(w), k, w.options[k]);
    expect(afterDue(g, w.options[k].later!.s)).toBeUndefined();
  });
});
