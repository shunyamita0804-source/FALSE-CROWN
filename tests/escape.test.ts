import { describe, expect, it } from 'vitest';
import { freshState } from './helpers';
import { ALL_IDS, POOL_NPCS, type NpcId } from '../src/data/characters';
import ESC_LINES from '../src/data/escape_lines.json';
import { ROOMS } from '../src/world/maps';
import { CELLS, gateOpen } from '../src/world/cells';
import { canEnter } from '../src/world/access';
import { collisionOf, enterDoor, moveActor, placeIn, setPathTo, setRouteTo } from '../src/world/sim';
import { LIVING_ROOMS, homeOf } from '../src/world/rooms';
import { Rng } from '../src/core/rng';
import { findPath } from '../src/world/path';
import { furnitureOf } from '../src/world/furniture';
import {
  CLOTH_FLAG, ESC, ESC_ITEM, clothTaken, copyKey, craftKeys, craftLacks, digBlock, digOnce, escapeAllowed, escapeMorning, fishKey, hangCloth, holeStage, lookoutVerdict,
  openGuardDoor, pickOnce, realKey, rollCall, setLookout, setMate, sealHole, shareWithMate, steal, stealable, stolenTotal, takeCloth, takeMold, takeReal, theftVictim, underOwner, unlockGate,
  escLines, type EscLineKey,
} from '../src/story/escape';
import { hasItem } from '../src/story/hiddenroute';

/**
 * 奈落棟の脱獄（2026-12-21 本人の案。story/escape.ts）。
 * 決まりの確かめ：手順の順番、本物の鍵の点呼、削る回数と 2 晩、布、見張り、盗みの上限、分け前、翌朝の気づき、抜け道の歩き。
 */
const npcs = ALL_IDS.filter((id) => id !== 'hero') as NpcId[];

/** 主人公と NPC 2 人が奈落棟の夜（主人公は 1 番の房） */
function prisonNight(seed = 3) {
  const s = freshState(seed);
  s.actors.hero.house = 'prison';
  for (const id of npcs.slice(0, 2)) s.actors[id].house = 'prison';
  for (const id of npcs.slice(2)) s.actors[id].house = 'living';
  for (const id of ['hero', ...npcs] as const) homeOf(s, id);
  placeIn(s, 'hero', 'prison_cells');
  for (const id of npcs.slice(0, 2)) placeIn(s, id, 'prison_cells');
  s.phase = 'night';
  return s;
}

describe('奈落棟の脱獄', () => {
  it('針金 → 排水溝の古い鍵 → 詰所の扉。針金が無いと鍵はすくえない', () => {
    const s = prisonNight();
    expect(fishKey(s)).toBe(false);
    expect(openGuardDoor(s)).toBe(false);
    expect(pickOnce(s, 'wire')).toBe(true);
    expect(pickOnce(s, 'wire')).toBe(false);
    expect(fishKey(s)).toBe(true);
    expect(s.flags.drainKeyTaken).toBe(true);
    expect(openGuardDoor(s)).toBe(true);
    expect(s.flags.escDoor).toBe(true);
  });

  it('石鹸に型は表と裏の 2 つまで。型の石鹸＋ろうそく＋針金で、型の番号の自作の鍵ができる', () => {
    const s = prisonNight();
    expect(takeMold(s, 1)).toBe(false);
    pickOnce(s, 'soap');
    expect(takeMold(s, 1)).toBe(true);
    expect(takeMold(s, 1)).toBe(false);
    expect(takeMold(s, 3)).toBe(true);
    expect(takeMold(s, 2)).toBe(false);
    expect(craftLacks(s).sort()).toEqual(['candle', 'wire']);
    pickOnce(s, 'candle');
    pickOnce(s, 'wire');
    expect(craftKeys(s)).toEqual([1, 3]);
    expect(hasItem(s, copyKey(1)) && hasItem(s, copyKey(3))).toBe(true);
    expect(hasItem(s, ESC_ITEM.candle) || hasItem(s, ESC_ITEM.moldSoap)).toBe(false);
  });

  it('本物の鍵を持ったまま消灯の点呼を迎えると、メダルをすべて没収され、鍵は戻される', () => {
    const s = prisonNight();
    s.actors.hero.pieces = 7;
    takeReal(s, 2);
    const r = rollCall(s);
    expect(r).toEqual({ lost: 7, keys: [2] });
    expect(s.actors.hero.pieces).toBe(0);
    expect(hasItem(s, realKey(2))).toBe(false);
    expect(rollCall(s)).toBeNull();
  });

  it('見張りは友好度 0 だと告げ口、低いと断る、十分なら協力', () => {
    const s = prisonNight();
    const a = npcs[0];
    s.friend = { ...(s.friend ?? {}), [a]: 0 } as typeof s.friend;
    expect(lookoutVerdict(s, a)).toBe('tattle');
    s.friend![a] = ESC.lookoutAccept;
    s.actors[a].rel.hero.trust = 0;
    expect(lookoutVerdict(s, a)).toBe('accept');
    s.friend![a] = ESC.lookoutAccept - 1;
    expect(lookoutVerdict(s, a)).toBe('refuse');
  });

  it('壁はバターナイフと見張りがそろって削れる。1 晩 10 回で区切り、同じ晩には進まず、2 晩目で開通', () => {
    const s = prisonNight();
    expect(digBlock(s)).toBe('knife');
    pickOnce(s, 'knife');
    expect(digBlock(s)).toBe('lookout');
    setLookout(s, npcs[0]);
    expect(digBlock(s)).toBeNull();
    for (let i = 1; i < ESC.digTaps; i++) expect(digOnce(s).session).toBe(false);
    const r = digOnce(s);
    expect(r).toMatchObject({ session: true, opened: false });
    expect(holeStage(s)).toBe(1);
    expect(digBlock(s)).toBe('tomorrow');
    s.phase = 'curfew';
    s.day += 1;
    expect(digBlock(s)).toBe('curfew');
    s.phase = 'night';
    setLookout(s, npcs[0]);
    for (let i = 1; i < ESC.digTaps; i++) digOnce(s);
    expect(digOnce(s).opened).toBe(true);
    expect(holeStage(s)).toBe(2);
    expect(digBlock(s)).toBe('open');
  });

  it('布で隠していない穴は翌朝見つかり、ふさがれてメダル全没収。布で隠せば残る', () => {
    const s = prisonNight();
    pickOnce(s, 'knife');
    setLookout(s, npcs[0]);
    for (let i = 0; i < ESC.digTaps; i++) digOnce(s);
    s.actors.hero.pieces = 5;
    s.day += 1;
    const r = escapeMorning(s, Rng.from(1), ['hero', npcs[0], npcs[1]]);
    expect(r.sealed).toEqual({ lost: 5, away: false });
    expect(holeStage(s)).toBe(0);
    expect(hasItem(s, ESC_ITEM.knife)).toBe(false);
    // 布あり
    const t = prisonNight();
    pickOnce(t, 'knife');
    expect(takeCloth(t, 'screen')).toBe(true);
    setLookout(t, npcs[0]);
    for (let i = 0; i < ESC.digTaps; i++) digOnce(t);
    expect(hangCloth(t)).toBe(true);
    t.actors.hero.pieces = 5;
    t.day += 1;
    expect(escapeMorning(t, Rng.from(1), ['hero']).sealed).toBeUndefined();
    expect(holeStage(t)).toBe(1);
    expect(t.actors.hero.pieces).toBe(5);
  });

  it('布はついたてと両端の壁の 3 か所。持てるのは 1 枚ずつで、外した布は戻らない（大会で 3 回まで）', () => {
    const s = prisonNight();
    expect(takeCloth(s, 'left')).toBe(true);
    expect(takeCloth(s, 'left')).toBe(false);
    expect(takeCloth(s, 'right')).toBe(false); // もう持っている
    expect(clothTaken(s, 'right')).toBe(false);
    // 同じ晩に取り上げられても、残りの布で隠せる
    sealHole(s);
    expect(hasItem(s, ESC_ITEM.cloth)).toBe(false);
    expect(takeCloth(s, 'right')).toBe(true);
    pickOnce(s, 'knife');
    setLookout(s, npcs[0]);
    for (let i = 0; i < ESC.digTaps; i++) digOnce(s);
    expect(hangCloth(s)).toBe(true);
    // 翌朝：外した所はそのまま。残りはついたての 1 枚だけ
    s.day += 1;
    escapeMorning(s, Rng.from(1), ['hero']);
    expect(s.flags.escHoleCovered).toBe(true);
    expect(takeCloth(s, 'left') || takeCloth(s, 'right')).toBe(false);
    expect(takeCloth(s, 'screen')).toBe(true);
    sealHole(s);
    for (const k of Object.keys(CLOTH_FLAG) as (keyof typeof CLOTH_FLAG)[]) expect(takeCloth(s, k), k).toBe(false);
  });

  it('前の版でついたての布を取った大会でも、両端の壁の布は取れる', () => {
    const s = prisonNight();
    s.claimed.push('esc:cloth');
    s.flags.escCloth = true;
    expect(takeCloth(s, 'screen')).toBe(false);
    expect(takeCloth(s, 'left')).toBe(true);
  });

  it('両端の壁の布は、立つ所まで歩いて行けて、絵の旗が張り替わる', () => {
    const s = prisonNight();
    const g = collisionOf(s, 'prison_cells');
    for (const side of ['left', 'right'] as const) {
      const i = ROOMS.prison_cells.inspects.find((x) => x.event === `esc_cloth_${side}`)!;
      expect(findPath(g, { x: 20, y: 9 }, i, undefined, 20000), side).not.toBeNull();
      expect(furnitureOf('prison_cells')!.props.find((p) => p.id === `esc_banner_${side}`)?.door?.flag).toBe(CLOTH_FLAG[side]);
    }
  });

  it('奈落棟を離れている晩が続くほど、布で隠した穴でも見つかりやすい（上限 60%）', () => {
    let found = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const s = prisonNight(seed);
      s.flags.escHole = 1;
      s.flags.escHoleCovered = true;
      s.flags.escAway = 9;
      s.day += 1;
      if (escapeMorning(s, Rng.from(seed), [npcs[0]]).sealed?.away) found++;
    }
    expect(found / 400).toBeGreaterThan(0.5);
    expect(found / 400).toBeLessThan(0.7);
  });

  it('床下：持ち分の半分まで、1 晩に合わせて 5 枚まで。生活棟で寝ている人の部屋の下だけ', () => {
    const s = prisonNight();
    const living = npcs.slice(2);
    for (const id of living) s.actors[id].pieces = 6;
    const i = LIVING_ROOMS.findIndex((_, k) => underOwner(s, k));
    expect(i).toBeGreaterThanOrEqual(0);
    const v = underOwner(s, i)!;
    expect(living).toContain(v);
    expect(stealable(s, v)).toBe(3);
    expect(steal(s, v, 9)).toBe(3);
    expect(stealable(s, v)).toBe(0);
    const w = living.find((x) => x !== v)!;
    expect(stealable(s, w)).toBe(2);
    expect(steal(s, w, 2)).toBe(2);
    expect(stolenTotal(s)).toBe(ESC.stealCap);
    expect(stealable(s, living.find((x) => x !== v && x !== w)!)).toBe(0);
    // 奈落棟の人の部屋の下では盗めない
    for (const id of npcs.slice(0, 2)) expect(LIVING_ROOMS.some((_, k) => underOwner(s, k) === id)).toBe(false);
  });

  it('房で分ける：1 枚以上なら不満なし、0 枚なら好感と信用が下がる', () => {
    const s = prisonNight();
    setMate(s, npcs[1]);
    s.actors.hero.pieces = 4;
    const like = s.actors[npcs[1]].rel.hero.like;
    expect(shareWithMate(s, 1)).toBe('ok');
    expect(s.actors[npcs[1]].rel.hero.like).toBe(like);
    expect(shareWithMate(s, 1)).toBeNull();
    const t = prisonNight();
    setMate(t, npcs[1]);
    const before = t.actors[npcs[1]].rel.hero;
    const [l0, t0] = [before.like, before.trust];
    expect(shareWithMate(t, 0)).toBe('grudge');
    expect(t.actors[npcs[1]].rel.hero.like).toBeLessThan(l0);
    expect(t.actors[npcs[1]].rel.hero.trust).toBeLessThan(t0);
  });

  it('翌朝、盗まれた人は昨夜の奈落棟の人みんなを疑い（信用が下がる）、朝の番組に出る', () => {
    const s = prisonNight();
    const v = npcs[4];
    s.actors[v].pieces = 6;
    const k = LIVING_ROOMS.findIndex((_, i) => underOwner(s, i) === v);
    expect(k).toBeGreaterThanOrEqual(0);
    steal(s, v, 2);
    const tr = s.actors[v].rel[npcs[0]].trust;
    s.day += 1;
    const r = escapeMorning(s, Rng.from(2), ['hero', npcs[0], npcs[1]]);
    expect(r.victims).toEqual([{ id: v, n: 2 }]);
    expect(s.actors[v].rel[npcs[0]].trust).toBe(tr - ESC.suspectTrust);
    expect(theftVictim(s, s.day - 1)).toBe(v);
  });

  it('消灯後、自作の鍵で開けた格子は開いたまま。穴が開通した夜だけ、主人公と相方が抜け道へ入れる', () => {
    const s = prisonNight();
    s.phase = 'curfew';
    const c1 = CELLS[0];
    expect(gateOpen(s, c1.room, c1.cell.id)).toBe(false);
    expect(unlockGate(s, 1)).toBe(false);
    pickOnce(s, 'wire');
    s.actors.hero.items[copyKey(1)] = 1;
    expect(unlockGate(s, 1)).toBe(true);
    expect(gateOpen(s, c1.room, c1.cell.id)).toBe(true);
    expect(canEnter(s, 'hero', 'esc_gap')).toBe(false);
    s.flags.escHole = 2;
    expect(escapeAllowed(s, 'hero')).toBe(true);
    expect(canEnter(s, 'hero', 'esc_gap')).toBe(true);
    expect(canEnter(s, npcs[0], 'esc_gap')).toBe(false);
    setMate(s, npcs[0]);
    expect(canEnter(s, npcs[0], 'esc_gap')).toBe(true);
    // 昼は通れない
    s.phase = 'night';
    expect(canEnter(s, 'hero', 'esc_gap')).toBe(false);
  });

  it('抜け道の部屋：扉で往復でき、調べる所とたまり場まで歩ける（消灯後・開通の夜）', () => {
    const s = prisonNight();
    s.phase = 'curfew';
    s.flags.escHole = 2;
    s.flags.escHoleWay = true;
    s.flags.escShaftWay = true;
    const hero = s.actors.hero;
    for (const id of ['esc_gap', 'esc_under']) {
      const room = ROOMS[id];
      for (const d of room.doors) {
        hero.pos = { room: id, x: d.tiles[0].x, y: d.tiles[0].y, dir: d.dir };
        hero.step = undefined;
        expect(enterDoor(s, hero, d), `${id}.${d.id}`).toBe(true);
        expect(collisionOf(s, d.to)[hero.pos.y][hero.pos.x], `${id}.${d.id} 壁の中`).toBe(false);
        const back = ROOMS[d.to].doors.find((x) => x.id === d.toDoor)!;
        expect(enterDoor(s, hero, back), `${id}.${d.id} 戻り`).toBe(true);
        expect(hero.pos.room).toBe(id);
      }
      const g = collisionOf(s, id);
      for (const ins of room.inspects) expect(g[ins.y][ins.x], `${id}:${ins.id}`).toBe(false);
      for (const sp of room.spots) expect(g[sp.y][sp.x], `${id}:spot`).toBe(false);
    }
    // 1 番の房から歩いて穴まで行ける
    placeIn(s, 'hero', 'prison_cells', { x: 10, y: 5 });
    expect(setRouteTo(s, hero, 'esc_under')).toBe(true);
    let ok = false;
    for (let i = 0; i < 8000 && !ok; i++) { moveActor(s, hero, 100, 6); ok = hero.pos.room === 'esc_under'; }
    expect(ok).toBe(true);
    expect(setPathTo(s, hero, 20, 8)).toBe(true);
  });
});

describe('脱獄の NPC の台詞（data/escape_lines.json）', () => {
  const KEYS: EscLineKey[] = ['lookYes', 'lookNo', 'lookTattle', 'lookDone', 'wake', 'mateYes', 'mateNo', 'lift', 'shareOk', 'shareGrudge', 'victim'];
  it('抽選の候補 22 人すべてに、全部の場面の台詞がある', () => {
    const table = ESC_LINES as unknown as Record<string, Record<string, string[]>>;
    expect(POOL_NPCS.length).toBe(22); // 2026-12-23 2 周目の 4 人を足した
    for (const n of POOL_NPCS) for (const k of KEYS) {
      expect(table[n.id]?.[k]?.length, `${n.id}:${k}`).toBeGreaterThan(0);
      expect(escLines(n.id, k)).toEqual(table[n.id][k]);
    }
    for (const k of KEYS) expect(escLines('npc_08_dojima', k).length, `generic:${k}`).toBeGreaterThan(0);
  });
});

describe('脱獄の隠し場所の印（12-21 本人：きっかけの後に出す）', () => {
  it('詰所の扉は古い鍵を拾った後、房の壁はすき間風の後に印が出る。家具の印は最初から', () => {
    const ins = (id: string) => ROOMS.prison_cells.inspects.find((i) => i.id === id)!;
    expect(ins('esc_guard_door').markIf).toBe('drainKeyTaken');
    expect(ins('esc_wall').markIf).toBe('escDraft');
    for (const id of ['cells_drain', 'esc_candle', 'esc_cloth', 'esc_cloth_left', 'esc_cloth_right']) expect(ins(id).markIf, id).toBeUndefined();
  });
});
