// 出来事が固まる・つじつまが合わない件の直し（2026-12-30 本人の実機。DAY4 のロザリーとアレン、モニカの個室の場面）
import { describe, expect, it } from 'vitest';
import { asleep, noteAwake, wakeAt } from '../src/core/morning';
import { DRAMA_DATA } from '../src/core/drama';
import { newGame } from '../src/core/state';
import { startMorning } from '../src/core/tournament';
import { nightPeople, nightPlan } from '../src/core/nightOut';
import { noteRoam } from '../src/core/nightRoam';
import { CAM_KINDS, highlightsFor, tvOf } from '../src/core/tvshow';
import { morningLeft } from '../src/core/clock';
import { tickNpcs } from '../src/npc/brain';
import { homeOf } from '../src/world/rooms';
import { onStage, summonable } from '../src/world/presence';
import { placeIn } from '../src/world/sim';
import type { NpcId } from '../src/data/characters';

const MONICA = 'npc_26_monica' as NpcId, ROSALIE = 'npc_11_kisaragi' as NpcId, COCO = 'npc_03_kurose' as NpcId;
const CAST11 = ['npc_02_kanzaki', COCO, 'npc_04_mido', 'npc_09_asahina', ROSALIE, 'npc_15_helena', 'npc_16_yulia', 'npc_17_allen', 'npc_18_lance', MONICA, 'npc_20_marlene'];
function morning(minute: number) {
  const s = newGame({ gender: 'm', name: '試験 太郎', seed: 7, cast: CAST11 });
  s.phase = 'morning';
  s.day = 4;
  startMorning(s);
  s.phaseLeft = morningLeft(minute);
  s.simTime = 1_000_000;
  return s;
}

describe('留められた人の歩きかけ', () => {
  it('歩いている途中に留められても、その 1 マスを歩き切って立ち止まる（目の前の相手として話せる）', () => {
    const s = morning(580);
    for (const a of Object.values(s.actors)) { a.busyUntil = 1e12; a.nextThink = 1e12; }
    placeIn(s, 'hero', 'dining', { x: 20, y: 14 });
    placeIn(s, ROSALIE, 'dining', { x: 24, y: 14 });
    const a = s.actors[ROSALIE];
    const x = a.pos.x;
    a.step = { x: x + 1, y: a.pos.y, p: 0.3 } as never;
    s.simTime += 5000;
    expect(onStage(s, ROSALIE)).toBe(false);
    for (let i = 0; i < 60; i++) { s.simTime += 16; tickNpcs(s, 16, false); }
    expect(a.step).toBeUndefined();
    expect(a.pos.x).toBe(x + 1);
    expect(onStage(s, ROSALIE)).toBe(true);
  });
});

describe('朝、起きる時刻の前の人', () => {
  it('眠っている人は出来事に連れ出さない。部屋の外に出た人は起きた扱いになり、部屋へ戻っても「寝ているみたい」に戻らない', () => {
    const s = morning(430);
    expect(wakeAt(s, MONICA)).toBeGreaterThan(430);
    placeIn(s, 'hero', 'dining');
    expect(asleep(s, MONICA)).toBe(true);
    expect(summonable(s, MONICA, 'dining')).toBe(false);
    placeIn(s, MONICA, 'talk_room');
    noteAwake(s, MONICA);
    placeIn(s, MONICA, homeOf(s, MONICA));
    expect(asleep(s, MONICA)).toBe(false);
    expect(summonable(s, MONICA, 'dining')).toBe(true);
  });
});

describe('個室の場面の終わり方', () => {
  it('部屋を出される場面は、どの選択肢にも廊下に出てからの続きがある（主人公が自分から出る場面は、出る所まで書いてある）', () => {
    for (const sc of DRAMA_DATA.scenes.filter((x) => x.kind === 'visit')) {
      if (!sc.options.length) { expect(sc.exit, sc.id).toBe(true); continue; }
      for (const o of sc.options) {
        const at = o.lines.findIndex((l) => l.s === '>');
        expect(at, `${sc.id} ${o.label}`).toBeGreaterThan(-1);
        expect(o.lines.slice(at + 1).some((l) => l.s === 'narrator' && !l.if), `${sc.id} ${o.label} 締めの文`).toBe(true);
      }
    }
  });
  it('廊下での一言は、駆けつけうる人の全員分ある', () => {
    expect(Object.keys(DRAMA_DATA.tables.m2hall).sort()).toEqual(Object.keys(DRAMA_DATA.tables.m2run).sort());
  });
});

describe('朝の番組：夜に歩いていた NPC', () => {
  const night = (seed: number) => { const s = newGame({ gender: 'm', name: '試験 太郎', seed, cast: CAST11 }); s.day = 3; s.phase = 'curfew'; for (const a of Object.values(s.actors)) a.house = 'living'; return s; };
  it('眠った夜も、その夜に起きていた人（抜け出していたら会えた人）だけが、翌朝の廊下のカメラに映る', () => {
    let shown = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const s = night(seed);
      const up = nightPeople(nightPlan(s, null));
      noteRoam(s);
      noteRoam(s);
      const clips = tvOf(s).cam?.[3] ?? [];
      expect(clips.filter((c) => c.kind === 'roam').length).toBeLessThanOrEqual(1);
      s.day = 4;
      const cams = highlightsFor(s).filter((h) => CAM_KINDS.has(h.kind));
      for (const h of cams) for (const id of [h.a, h.b]) if (id) expect(up).toContain(id);
      if (cams.length) shown++;
    }
    expect(shown).toBeGreaterThan(35);
  });
  it('主人公が誰かの部屋を訪ねた夜は、主人公の映像の次に、別の NPC の映像が流れる（訪ねた相手は歩いていた人に出さない）', () => {
    let next = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const s = night(seed);
      const host = nightPeople(nightPlan(s, null))[0] ?? COCO;
      (tvOf(s).cam ??= {})[3] = [{ kind: 'visit', a: 'hero', b: host }];
      noteRoam(s);
      s.day = 4;
      const cams = highlightsFor(s).filter((h) => CAM_KINDS.has(h.kind));
      expect(cams[0]).toMatchObject({ kind: 'camVisit', a: host });
      if (cams[1]) { next++; expect([cams[1].a, cams[1].b]).not.toContain(host); expect(cams[1].a).not.toBe('hero'); }
      expect(cams.length).toBeLessThanOrEqual(2);
    }
    expect(next).toBeGreaterThan(25);
  });
  it('脱落した人は、夜の映像に出ない。昼に訪ねた記録は「昨夜の映像」にしない', () => {
    const s = night(5);
    noteRoam(s);
    s.facts.push({ t: 0, day: 3, phase: 'house', type: 'invite', actors: [COCO, ROSALIE], text: 'ココがロザリーの個室を訪ねた（入室）' });
    for (const c of tvOf(s).cam?.[3] ?? []) for (const id of [c.a, c.b]) if (id) s.actors[id].alive = false;
    s.day = 4;
    expect(highlightsFor(s).some((h) => CAM_KINDS.has(h.kind))).toBe(false);
  });
});
