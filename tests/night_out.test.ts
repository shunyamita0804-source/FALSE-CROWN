import { describe, expect, it } from 'vitest';
import { NIGHT, NIGHT_ROOMS, NIGHT_SPOT, meetAtNight, nightPeople, nightPerson, nightPlan, placeOf, studyOutcome, nightTier } from '../src/core/nightOut';
import { SNEAK, SNEAK_GOALS, startSneak, sneakOf } from '../src/core/sneak';
import { LATE, sneakAllowed, sneakBuddyLines, sneakCaller } from '../src/core/lifeLate';
import { collisionOf, placeIn } from '../src/world/sim';
import { seatActor, seatTile } from '../src/world/seats';
import { seatsOf } from '../src/world/furniture';
import { joinAlliance } from '../src/core/bonds';
import { lifeOf } from '../src/core/life';
import { tickNpcs } from '../src/npc/brain';
import { POOL_IDS, NPC_BY_ID, type NpcId } from '../src/data/characters';
import nightJson from '../src/data/night_out.json';
import namesJson from '../src/data/npc_names.json';
import { freshState } from './helpers';
import type { GameState } from '../src/core/types';

const curfew = (seed = 3, day = 3): GameState => {
  const s = freshState(seed);
  s.day = day;
  s.phase = 'curfew';
  for (const id of Object.keys(s.actors)) if (id !== 'hero') s.actors[id as NpcId].house = 'living';
  s.actors.hero.house = 'living';
  return s;
};
const setF = (s: GameState, n: NpcId, v: number) => { (s.friend ??= {})[n] = v; };

describe('夜に館内を歩いて回る（夜の抜け出しの作り直し、core/nightOut.ts）', () => {
  it('台詞：参加者の候補ごとに会う場所と 3 段の台詞がある。名前を直書きしない。色っぽい一言はロザリーとココだけ', () => {
    const d = nightJson as { people: Record<string, { place: string; lo: string[][]; mid: string[][]; hi: string[][]; spy: string[]; romance?: string[] }> };
    const shorts = Object.values((namesJson as { characters: Record<string, { ja: { short: string } }> }).characters).map((c) => c.ja.short);
    for (const n of POOL_IDS) {
      const p = d.people[n];
      expect(p, n).toBeTruthy();
      expect(['fridge', ...NIGHT_ROOMS]).toContain(p.place);
      expect(p.lo.length, n).toBe(1);
      expect(p.mid.length, n).toBe(2);
      expect(p.hi.length, n).toBe(3);
      for (const [text, expr] of [...p.lo, ...p.mid, ...p.hi, p.spy, ...(p.romance ? [p.romance] : [])]) {
        expect(text.length).toBeGreaterThan(5);
        expect(['normal', 'smile', 'smirk', 'think', 'wary', 'sad', 'surprise', 'anger']).toContain(expr);
        // モニカは自分を名前で呼ぶ（一人称。2026-12-17）
        for (const sh of shorts) if (!(n === 'npc_26_monica' && sh === namesJson.characters.npc_26_monica.ja.short)) expect(text.includes(sh), `${n}: ${sh}`).toBe(false);
      }
      // 抜け出しに誘える（個室で誘う）
      expect(sneakBuddyLines(n)?.invite, n).toBeTruthy();
    }
    // 2026-12-09：色恋の強いランス・セリーヌも（色恋の度合い 3）
    expect(Object.keys(d.people).filter((n) => d.people[n].romance).sort()).toEqual(['npc_03_kurose', 'npc_11_kisaragi', 'npc_18_lance', 'npc_19_celine']);
    // どこも、候補の中で会える人が 3〜4 人（2026-12-09 15 人に）
    // 2026-12-17 18 人に（4 か所に 4〜5 人）
    for (const r of ['fridge', ...NIGHT_ROOMS]) { const k = POOL_IDS.filter((n) => d.people[n].place === r).length; expect(k, r).toBeGreaterThanOrEqual(3); expect(k, r).toBeLessThanOrEqual(6); } // 2026-12-23 候補が 22 人になり、冷蔵庫は 6 人
  });

  it('その夜に起きている人：日で決まる。明かりは 2 か所まで。奈落棟の人と一緒に来た人は出ない', () => {
    const s = curfew();
    const a = nightPlan(s, null), b = nightPlan(s, null);
    expect(a).toEqual(b);
    let lit = 0, fridge = 0, study = 0;
    for (let day = 2; day <= 40; day++) {
      const x = curfew(7, day);
      // 奈落棟の人
      x.actors.npc_09_asahina.house = 'prison';
      x.actors.npc_10_kujo.house = 'prison';
      const p = nightPlan(x, 'npc_11_kisaragi');
      const people = nightPeople(p);
      expect(people).not.toContain('npc_09_asahina');
      expect(people).not.toContain('npc_10_kujo');
      expect(people).not.toContain('npc_11_kisaragi');
      expect(new Set(people).size).toBe(people.length);
      const places = Object.keys(p.rooms).length + (p.study ? 1 : 0);
      expect(places).toBeLessThanOrEqual(NIGHT.lit);
      lit += places; fridge += p.fridge ? 1 : 0; study += p.study ? 1 : 0;
      for (const r of NIGHT_ROOMS) if (p.rooms[r]) expect(nightPerson(p.rooms[r]!)!.place).toBe(r);
    }
    expect(lit).toBe(39 * NIGHT.lit);
    expect(fridge).toBeGreaterThan(5);
    expect(study).toBe(0); // 同盟がまだ無い
  });

  it('書斎の密談：主人公の知らない、生活棟の 2 人の同盟がある夜だけ候補になる', () => {
    let seen = 0;
    for (let day = 2; day <= 20; day++) {
      const s = curfew(11, day);
      joinAlliance(s, 'npc_02_kanzaki', 'npc_06_kiryu');
      const p = nightPlan(s, null);
      if (p.study) { seen++; expect(p.study.pair.sort()).toEqual(['npc_02_kanzaki', 'npc_06_kiryu']); }
    }
    expect(seen).toBeGreaterThan(3);
  });

  it('置き場所：席か床の上で、主人公が隣に立って話しかけられる。冷蔵庫の先客は夜食を取るマスをふさがない', () => {
    const s = curfew();
    const free = (room: string, x: number, y: number) => collisionOf(s, room)[y]?.[x] === false;
    const side = (room: string, p: { x: number; y: number }) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => free(room, p.x + dx, p.y + dy));
    for (const [where, room] of [['talk_room', 'talk_room'], ['game_room', 'game_room'], ['study', 'study'], ['fridge', 'dining'], ['entrance_side', 'entrance_side']] as const) {
      const spot = NIGHT_SPOT[where];
      if (spot.seats) {
        for (const id of spot.seats) {
          const seat = seatsOf(room).find((x) => x.id === id);
          expect(seat, `${room} ${id}`).toBeTruthy();
          const t = seatTile(seat!);
          expect(free(room, t.x, t.y), `${room} ${id}`).toBe(true);
          expect(side(room, t), `${room} ${id}`).toBe(true);
        }
        expect(seatActor(s, 'npc_02_kanzaki', room, spot.seats[0])).toBe(true);
      } else {
        expect(free(room, spot.tile!.x, spot.tile!.y), where).toBe(true);
        expect(side(room, spot.tile!), where).toBe(true);
        placeIn(s, 'npc_03_kurose', room, spot.tile);
        expect(s.actors.npc_03_kurose.pos).toMatchObject({ room, x: spot.tile!.x, y: spot.tile!.y });
      }
    }
    const [x0, y0, x1, y1] = SNEAK_GOALS.fridge.tiles;
    const f = NIGHT_SPOT.fridge.tile!;
    expect(f.x >= x0 && f.x <= x1 && f.y >= y0 && f.y <= y1).toBe(false);
  });

  it('友好度で 3 段に変わる：20 未満は追い返され、20〜49 は好物か夜食、50 以上は同盟か警戒している相手（2026-12-06 の距離感の境目）。1 晩 1 回', () => {
    const s = curfew();
    const plan = nightPlan(s, null);
    plan.rooms = { talk_room: 'npc_09_asahina', game_room: 'npc_02_kanzaki', entrance_side: 'npc_11_kisaragi' };
    plan.fridge = 'npc_04_mido';
    // lo
    setF(s, 'npc_09_asahina', 10);
    const lo = meetAtNight(s, plan, 'npc_09_asahina')!;
    expect(lo.tier).toBe(0);
    expect(lo.lines.length).toBe(1);
    expect(lo.gift.kind).toBe('none');
    expect(meetAtNight(s, plan, 'npc_09_asahina')).toBeNull();
    // mid：好物を教えてくれる
    setF(s, 'npc_02_kanzaki', 35);
    const mid = meetAtNight(s, plan, 'npc_02_kanzaki')!;
    expect(mid.tier).toBe(1);
    expect(mid.gift).toEqual({ kind: 'taste', item: 'coffee' });
    expect(lifeOf(s).known.npc_02_kanzaki?.coffee).toBe('love');
    // hi：自分の同盟を打ち明ける（主人公が知らない時）。異性ならロザリーは色っぽい一言を足す
    joinAlliance(s, 'npc_11_kisaragi', 'npc_06_kiryu');
    setF(s, 'npc_11_kisaragi', 60);
    const hi = meetAtNight(s, plan, 'npc_11_kisaragi')!;
    expect(hi.tier).toBe(2);
    expect(hi.lines.length).toBe(4);
    expect(hi.gift.kind).toBe('ally');
    // 同盟を知った後の 70 以上は、いちばん警戒している相手
    const s2 = curfew(4);
    s2.hero.gender = 'f';
    const p2 = nightPlan(s2, null);
    p2.rooms = { entrance_side: 'npc_11_kisaragi' };
    setF(s2, 'npc_11_kisaragi', 90);
    const w = meetAtNight(s2, p2, 'npc_11_kisaragi')!;
    expect(w.gift.kind).toBe('wary');
    expect(w.lines.length).toBe(3); // 同性なので色っぽい一言は無い
    if (w.gift.kind === 'wary') {
      const info = Object.values(s2.infos).find((x) => x.tags.includes('wary'))!;
      expect(s2.actors.hero.knows[info.id].conf).toBe(NIGHT.trustConf);
    }
    // リチャード（冷蔵庫の先客）は、友好度が低いと口止めに夜食を取る
    lifeOf(s).bag.push({ id: 'pudding', day: s.day });
    setF(s, 'npc_04_mido', 10);
    const toll = meetAtNight(s, plan, 'npc_04_mido')!;
    expect(toll.gift).toEqual({ kind: 'toll', item: 'pudding' });
    expect(lifeOf(s).bag.some((b) => b.id === 'pudding')).toBe(false);
    expect(nightTier(s, 'npc_04_mido')).toBe(0);
  });

  it('書斎の密談：入口で聞くと 0.7 で知る。どちらかと 70 以上なら出てきて 0.9 で教えてくれる。中へ入ると話をやめる', () => {
    const mk = (fa: number, fb: number) => {
      const s = curfew(5);
      const al = joinAlliance(s, 'npc_02_kanzaki', 'npc_06_kiryu');
      const plan = nightPlan(s, null);
      plan.study = { pair: ['npc_02_kanzaki', 'npc_06_kiryu'], infoId: al.infoId };
      setF(s, 'npc_02_kanzaki', fa); setF(s, 'npc_06_kiryu', fb);
      return { s, plan, id: al.infoId };
    };
    {
      const { s, plan, id } = mk(30, 30);
      const r = studyOutcome(s, plan, true);
      expect(r.info).toBeTruthy(); expect(r.trusted).toBeNull();
      expect(s.actors.hero.knows[id].conf).toBe(NIGHT.listenConf);
    }
    {
      const { s, plan, id } = mk(30, 30);
      const r = studyOutcome(s, plan, false);
      expect(r.info).toBeNull();
      expect(s.actors.hero.knows[id]).toBeUndefined();
    }
    {
      const { s, plan, id } = mk(30, 85);
      const r = studyOutcome(s, plan, false);
      expect(r.trusted).toBe('npc_06_kiryu');
      expect(r.line?.[0]).toBeTruthy();
      expect(s.actors.hero.knows[id].conf).toBe(NIGHT.trustConf);
    }
  });

  it('起きている人は、消灯の間その場から動かない（NPC の動き）', () => {
    const s = curfew();
    const st = startSneak(s, null);
    st.plan!.rooms = { talk_room: 'npc_09_asahina' };
    st.plan!.fridge = undefined; st.plan!.study = undefined;
    seatActor(s, 'npc_09_asahina', 'talk_room', NIGHT_SPOT.talk_room.seats![0]);
    const before = { ...s.actors.npc_09_asahina.pos };
    for (let i = 0; i < 200; i++) { s.simTime += 500; tickNpcs(s, 500, false); }
    expect(s.actors.npc_09_asahina.pos).toEqual(before);
    expect(placeOf(sneakOf(s)!.plan, 'npc_09_asahina')).toBe('talk_room');
    void SNEAK;
  });

  it('向こうから誘いに来る：いたずら好きな人だけ、友好度 55 以上、生活棟の人、日で決まる', () => {
    let came = 0;
    const who = new Set<string>();
    for (let day = 2; day <= 60; day++) {
      const s = curfew(9, day);
      for (const n of POOL_IDS) setF(s, n, 60);
      expect(sneakAllowed(s)).toBe(true);
      const c = sneakCaller(s);
      expect(c).toBe(sneakCaller(s));
      if (c) { came++; who.add(c); expect(sneakBuddyLines(c)?.call).toBeTruthy(); }
    }
    expect(came).toBeGreaterThan(8);
    expect(came).toBeLessThan(30);
    for (const w of who) expect(['npc_03_kurose', 'npc_06_kiryu', 'npc_07_tachibana', 'npc_10_kujo', 'npc_11_kisaragi']).toContain(w);
    // 仲が足りなければ来ない。奈落棟の人も来ない
    for (let day = 2; day <= 30; day++) {
      const s = curfew(9, day);
      for (const n of POOL_IDS) { setF(s, n, LATE.callMin - 1); }
      expect(sneakCaller(s)).toBeNull();
      for (const n of POOL_IDS) { setF(s, n, 90); if (s.actors[n]) s.actors[n].house = 'prison'; }
      expect(sneakCaller(s)).toBeNull();
    }
    void NPC_BY_ID;
  });
});
