/** 個室の私物・クローゼットの反応、夜の訪問で部屋を歩ける時間、主人公の着替え（2026-12-23 本人の依頼） */
import { describe, expect, it } from 'vitest';
import { freshState } from './helpers';
import { POOL_IDS, type NpcId } from '../src/data/characters';
import { friendOf } from '../src/core/friendship';
import { finishNight, nightVerdict, personOf } from '../src/core/life';
import { DESK_ITEMS, heroLook, LOOK, LOOK_ITEMS, LOOK_DROP_MAX, lookLearn, lookPerson, lookReply, nightGuestOf, nightGuestStory, setNightGuest } from '../src/core/roomLook';
import { bathGuideLong, bathStep, heroChanged, openOwnCloset } from '../src/core/heroBath';
import { heroWearingNight } from '../src/core/nightCircle';
import { CLOCK } from '../src/core/clock';
import { buildCollision } from '../src/world/maps';
import { ROOMS } from '../src/world/maps';
import { homeOf } from '../src/world/rooms';
import { canEnter } from '../src/world/access';
import { placeIn } from '../src/world/sim';
import { setLang, t } from '../src/i18n/i18n';
import type { GameState } from '../src/core/types';

const COCO = 'npc_03_kurose' as NpcId;
const set = (s: GameState, n: NpcId, v: number) => { (s.friend ??= {})[n] = v; };
/** 夜の時刻にする */
const at = (s: GameState, min: number) => { s.phase = 'night'; s.phaseLeft = (CLOCK.curfew - min) * 1000; };

describe('私物の台詞', () => {
  it('抽選の全員（2周目の4人も）に 6 つの物があり、1 回目と 2 回目・友好度で文が違う', () => {
    expect(Object.keys(LOOK.people).sort()).toEqual([...POOL_IDS].sort());
    const all: string[] = [];
    for (const id of POOL_IDS) {
      const p = lookPerson(id)!;
      expect(Object.keys(p.items), id).toEqual([...LOOK_ITEMS]);
      for (const x of Object.values(p.items)) {
        expect(x.a, id).not.toBe(x.b);
        expect(x.r, id).not.toBe(x.w);
        all.push(x.a, x.b, x.r, x.w);
      }
      all.push(...Object.values(p.say));
      expect(LOOK_ITEMS).toContain(p.info.item);
    }
    // 使い回しが無い（人ごと・物ごと）
    expect(all.filter((x, i) => all.indexOf(x) !== i)).toEqual([]);
    for (const x of all) expect(x, x).not.toMatch(/値踏み|脅威|——|→/);
  });

  it('クローゼットの中は、ほのめかすだけで閉める（主人公の一言は必ず切り上げる）', () => {
    for (const id of POOL_IDS) {
      const c = lookPerson(id)!.items.closet;
      expect(c.a, id).toMatch(/やめておこう|閉め|見なかった|見てない|内緒|見ないで|戻そう/);
    }
  });
});

describe('調べた時の反応', () => {
  it('1 つ目は軽く、2 つ目は止め、3 つ目で話へ。下がるのは止められた時とクローゼットだけで 1 回の訪問 2 まで', () => {
    const s = freshState();
    set(s, COCO, 20);
    const f0 = friendOf(s, COCO);
    const a = lookReply(s, COCO, 'd1');
    expect(a).toMatchObject({ step: 'light', warm: false, text: lookPerson(COCO)!.items.d1.r });
    expect(friendOf(s, COCO)).toBe(f0);
    const b = lookReply(s, COCO, 'closet');
    expect(b).toMatchObject({ step: 'stop', text: lookPerson(COCO)!.say.stopCloset });
    expect(f0 - friendOf(s, COCO)).toBe(LOOK_DROP_MAX);
    expect(lookReply(s, COCO, 'bag')).toMatchObject({ step: 'end', text: lookPerson(COCO)!.say.end });
    expect(f0 - friendOf(s, COCO)).toBe(LOOK_DROP_MAX);
  });

  it('友好度が高いと下がらず、物の話をしてくれる。同じ話は 2 度しない', () => {
    const s = freshState();
    set(s, COCO, 60);
    expect(lookReply(s, COCO, 'closet')).toMatchObject({ warm: true, text: lookPerson(COCO)!.items.closet.w, moved: 0 });
    expect(lookReply(s, COCO, 'closet').text).toBeNull();
    expect(lookReply(s, COCO, 'bag')).toMatchObject({ step: 'end', text: lookPerson(COCO)!.say.endWarm });
    expect(friendOf(s, COCO)).toBe(60);
  });

  it('消灯前と消灯後は別の訪問として数え直す', () => {
    const s = freshState();
    s.phase = 'night';
    lookReply(s, COCO, 'd1'); lookReply(s, COCO, 'd2');
    s.phase = 'curfew';
    expect(lookReply(s, COCO, 'd3').step).toBe('light');
  });

  it('主人公の一言は 2 回目から変わり、事情の分かる物は手帳に 1 度だけ残る', () => {
    const s = freshState();
    for (const id of Object.keys(s.actors).filter((x) => x !== 'hero' && lookPerson(x as NpcId)) as NpcId[]) {
      const p = lookPerson(id)!;
      expect(heroLook(s, id, 'bag')).toBe(p.items.bag.a);
      expect(heroLook(s, id, 'bag')).toBe(p.items.bag.b);
      const other = LOOK_ITEMS.find((x) => x !== p.info.item)!;
      expect(lookLearn(s, id, other)).toBe(false);
      expect(lookLearn(s, id, p.info.item)).toBe(true);
      expect(lookLearn(s, id, p.info.item)).toBe(false);
      expect(s.infos[`roomLook:${id}`]).toMatchObject({ kind: 'fact', truth: true, about: [id] });
      expect(s.infos[`roomLook:${id}`].text).not.toMatch(/\{/);
      expect(s.actors.hero.knows[`roomLook:${id}`]).toBeTruthy();
    }
  });
});

describe('部屋の中の調べる場所', () => {
  it('どの個室にも荷物・クローゼット・机・寝台があり、立つマスは歩ける', () => {
    const rooms = Object.values(ROOMS).filter((r) => r.id.startsWith('bedroom_'));
    expect(rooms.length).toBeGreaterThanOrEqual(12);
    for (const r of rooms) {
      const g = buildCollision(r);
      for (const k of ['bag', 'closet', 'desk', 'bed']) {
        const i = r.inspects.find((x) => x.id.startsWith(`${k}_`))!;
        expect(i, `${r.id}:${k}`).toBeTruthy();
        expect(g[i.y][i.x], `${r.id}:${k}`).toBe(false);
      }
    }
  });

  it('留守の部屋へは入れない（主のいない部屋を調べる場面は作らない）', () => {
    const s = freshState();
    s.phase = 'free' as GameState['phase'];
    const n = Object.keys(s.actors).find((x) => x !== 'hero') as NpcId;
    placeIn(s, n, 'dining');
    expect(canEnter(s, 'hero', homeOf(s, n))).toBe(false);
  });
});

describe('夜の訪問', () => {
  it('入れてもらった部屋の主と、扉の前で始まった話を覚える（その夜の消灯後だけ）', () => {
    const s = freshState();
    s.phase = 'curfew';
    const st = personOf(COCO)!.night.stories[0].id;
    setNightGuest(s, COCO, st);
    expect(nightGuestOf(s)).toBe(COCO);
    expect(nightGuestStory(s)).toBe(st);
    s.day += 1;
    expect(nightGuestOf(s)).toBeNull();
    s.day -= 1;
    setNightGuest(s, null);
    expect(nightGuestOf(s)).toBeNull();
  });

  it('部屋の中で友好度が下がっても、始まった話は止まらない', () => {
    const s = freshState();
    s.phase = 'curfew';
    const st = personOf(COCO)!.night.stories[0].id;
    set(s, COCO, 0);
    expect(nightVerdict(s, COCO).ok).toBe(false);
    expect(nightVerdict(s, COCO, st)).toMatchObject({ ok: true, story: { id: st } });
    expect(nightVerdict(s, COCO, '')).toMatchObject({ ok: true, story: null });
    finishNight(s, COCO, null, false);
    expect(nightVerdict(s, COCO, st).ok).toBe(false);
  });
});

describe('主人公の着替え', () => {
  it('個室へ戻る → クローゼット → シャワーの順に案内し、浴びて出ると部屋着', () => {
    const s = freshState();
    s.actors.hero.house = 'living';
    at(s, CLOCK.bath - 30);
    placeIn(s, 'hero', 'dining');
    expect(bathStep(s)).toBeNull();
    at(s, CLOCK.bath + 5);
    expect(bathStep(s)).toBe('room');
    placeIn(s, 'hero', homeOf(s, 'hero'));
    expect(bathStep(s)).toBe('closet');
    expect(openOwnCloset(s)).toBe('take');
    expect(openOwnCloset(s)).toBe('have');
    expect(bathStep(s)).toBe('shower');
    expect(heroWearingNight(s)).toBe(false);
    s.flags[`bathed:${s.day}:hero`] = 1;
    expect(heroWearingNight(s)).toBe(true);
    expect(bathStep(s)).toBeNull();
    expect(openOwnCloset(s)).toBe('worn');
  });

  it('着替えを忘れて浴びても、自分のクローゼットで着替えられる。浴びなくても消灯後は部屋着', () => {
    const s = freshState();
    s.actors.hero.house = 'living';
    at(s, CLOCK.bath + 20);
    placeIn(s, 'hero', 'dining');
    s.flags[`bathed:${s.day}:hero`] = 1;
    expect(heroChanged(s)).toBe(false);
    expect(bathStep(s)).toBe('changeRoom');
    placeIn(s, 'hero', homeOf(s, 'hero'));
    expect(bathStep(s)).toBe('changeCloset');
    expect(openOwnCloset(s)).toBe('change');
    expect(heroWearingNight(s)).toBe(true);
    const u = freshState();
    u.actors.hero.house = 'living';
    u.phase = 'curfew';
    expect(heroWearingNight(u)).toBe(true);
    expect(bathStep(u)).toBeNull();
    expect(openOwnCloset(u)).toBe('worn');
  });

  it('奈落棟では案内を出さず、着替えない', () => {
    const s = freshState();
    at(s, CLOCK.bath + 5);
    s.actors.hero.house = 'prison';
    expect(bathStep(s)).toBeNull();
    s.flags[`bathed:${s.day}:hero`] = 1;
    s.flags[`heroNw:${s.day}`] = 1;
    expect(heroWearingNight(s)).toBe(false);
  });

  it('くわしい案内は初めての夜だけ。文は日英ともある', async () => {
    const s = freshState();
    expect(bathGuideLong(s)).toBe(true);
    s.day += 1;
    expect(bathGuideLong(s)).toBe(false);
    for (const l of ['ja', 'en'] as const) {
      await setLang(l);
      for (const k of ['room', 'closet', 'shower', 'changeRoom', 'changeCloset']) for (const p of ['', 'short.']) expect(t(`look.guide.${p}${k}`)).not.toBe(`look.guide.${p}${k}`);
      for (const k of ['day', 'take', 'change', 'have', 'worn']) expect(t(`look.closet.${k}`)).not.toBe(`look.closet.${k}`);
    }
    await setLang('ja');
    expect(DESK_ITEMS.length).toBe(3);
  });
});
