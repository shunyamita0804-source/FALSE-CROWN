import { describe, expect, it } from 'vitest';
import { CLOCK } from '../src/core/clock';
import { aliveNpcs } from '../src/core/state';
import { startMorning } from '../src/core/tournament';
import { NPC_IDS, type NpcId } from '../src/data/characters';
import { addFriend, friendOf } from '../src/core/friendship';
import { WASH, markWash, resolveWash, stuckLetsIn, tierLine, tierOf, washDone, washPlan, type WashId } from '../src/core/washEvents';
import { genderOf } from '../src/world/access';
import { newGame } from '../src/core/state';
import { POOL_IDS } from '../src/data/characters';

// 個室は 11 人分。追加 5 人を必ず入れた 11 人（2026-12-09）
const CAST11 = ['npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido', 'npc_09_asahina', 'npc_11_kisaragi', 'npc_15_helena', 'npc_16_yulia', 'npc_17_allen', 'npc_18_lance', 'npc_19_celine', 'npc_20_marlene'];

function at(seed: number, day: number, phase: 'night' | 'morning', minute: number, gender: 'm' | 'f' = 'm') {
  const s = newGame({ gender, name: '試験 太郎', seed, cast: CAST11 });
  s.phase = 'morning';
  startMorning(s);
  s.day = day;
  s.phase = phase;
  s.phaseLeft = ((phase === 'night' ? CLOCK.curfew : CLOCK.main) - minute) * 1000;
  s.hero.gender = gender;
  s.actors.hero.house = 'living';
  aliveNpcs(s).forEach((id) => { s.actors[id].house = 'living'; });
  return s;
}

const FIRST_I = new Set(['npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido', 'npc_05_shiraishi', 'npc_09_asahina', 'npc_11_kisaragi', 'npc_12_kuze', 'npc_15_helena', 'npc_16_yulia', 'npc_19_celine', 'npc_20_marlene']);
const ORE = new Set(['npc_06_kiryu', 'npc_07_tachibana', 'npc_08_dojima', 'npc_10_kujo', 'npc_17_allen', 'npc_18_lance']);

describe('シャワー・トイレの出来事（2026-12-05 本人「全て採用・日別で横展開」）', () => {
  it('口調の型で共通だった台詞も、1 周目の全員に人ごとの行がある（2026-12-18 本人「型ではなく人それぞれに」）', () => {
    const STYLES = ['polite', 'stern', 'casual', 'lady', 'elder'];
    const W = WASH as unknown as Record<string, Record<string, unknown>>;
    let maps = 0;
    for (const [ev, def] of Object.entries(W)) {
      if (ev === 'note') continue;
      for (const [fld, m] of Object.entries(def)) {
        if (!m || typeof m !== 'object' || Array.isArray(m)) continue;
        for (const [tier, by] of Object.entries(m as Record<string, unknown>)) {
          if (!by || typeof by !== 'object' || !STYLES.some((k) => k in (by as object))) continue;
          maps++;
          for (const id of POOL_IDS) expect((by as Record<string, string>)[id], `${ev}.${fld}.${tier} ${id}`).toBeTruthy();
        }
      }
    }
    expect(maps).toBe(41);
  });
  it('人ごとの台詞が全員分ある（異性の 2 つ・習慣・忘れ物）', () => {
    for (const id of POOL_IDS) {
      expect(WASH.sh_queue.habit[id], id).toBeTruthy();
      expect(WASH.sh_forgot.items[id], id).toBeTruthy();
      for (const k of ['r1', 'r2', 'praise', 'away', 'plain']) expect(WASH.x_bump.people[id]?.[k], `${id} ${k}`).toBeTruthy();
      for (const k of ['call1', 'call2', 'tell', 'help', 'no']) expect(WASH.x_stuck.people[id]?.[k], `${id} ${k}`).toBeTruthy();
    }
  });

  it('一人称が人と合っている（私の人に俺・あたし、俺の人に「私」が混ざらない）', () => {
    const per = (id: string): string[] => [
      WASH.sh_queue.habit[id], ...Object.values(WASH.x_bump.people[id] ?? {}), ...Object.values(WASH.x_stuck.people[id] ?? {}),
      ...['lines', 'pick', 'lose'].map((k) => WASH.sh_mirror[k][id] ?? ''),
    ].filter(Boolean) as string[];
    for (const id of POOL_IDS) {
      for (const t of per(id)) {
        if (FIRST_I.has(id)) expect(t, `${id}: ${t}`).not.toMatch(/俺|あたし/);
        if (ORE.has(id)) expect(t, `${id}: ${t}`).not.toMatch(/私(?!物)/);
      }
    }
  });

  it('DAY1 は全員まだ他人行儀の段、DAY2 から友好度で変わる', () => {
    const s1 = at(1, 1, 'night', CLOCK.bath + 10);
    for (const id of aliveNpcs(s1)) expect(tierOf(s1, id)).toBe('first');
    const s2 = at(1, 2, 'night', CLOCK.bath + 10);
    const id = aliveNpcs(s2)[0];
    const t2 = tierOf(s2, id);
    expect(['cool', 'mid', 'close']).toContain(t2);
  });

  it('段ごとの行が全員・全段で空にならない', () => {
    const fields: [WashId, string][] = [['sh_queue', 'open'], ['sh_queue', 'yieldRe'], ['sh_queue', 'takeRe'], ['sh_lukewarm', 'open'], ['sh_towel', 'open'], ['sh_towel', 'giveRe'], ['sh_towel', 'takeRe'], ['sh_forgot', 'thanks'], ['wc_broken', 'seen'], ['wc_paper', 'call'], ['wc_paper', 'thanks'], ['wc_sink', 'open'], ['wc_line', 'open'], ['wc_line', 'yieldRe']];
    for (const day of [1, 2, 3]) {
      const s = at(3, day, 'night', CLOCK.bath + 10);
      for (const id of NPC_IDS) for (const [e, f] of fields) expect(tierLine(s, WASH[e][f], id), `${day} ${id} ${e}.${f}`).not.toBe('');
    }
  });

  it('入浴の時間に前室に入ると出来事が選ばれ、シャワーは 1 日 1 つまで', () => {
    const s = at(5, 2, 'night', CLOCK.bath + 10);
    const men = aliveNpcs(s).filter((n) => genderOf(s, n) === 'm');
    // 順番待ち・最後のタオルは個室とタオル棚のある男女の中（2026-12-06）
    const p = washPlan(s, 'shower_male', men.slice(0, 1));
    expect(p).not.toBeNull();
    expect(['sh_queue', 'sh_towel']).toContain(p!.id);
    resolveWash(s, p!, 'yield');
    expect(washDone(s, 'shower')).toBe(true);
    expect(washPlan(s, 'shower_male', men.slice(0, 1))).toBeNull();
    // トイレは別に 1 つ起きる
    expect(washPlan(s, 'toilet_male', [])).not.toBeNull();
  });

  it('同じ出来事は続けず、まだ見ていない物から出る', () => {
    const seen = new Set<string>();
    const s = at(7, 2, 'night', CLOCK.nightwear + 30);
    for (let d = 2; d < 8; d++) {
      s.day = d;
      const p = washPlan(s, 'toilet_male', []);
      expect(p).not.toBeNull();
      expect(seen.has(p!.id), `day ${d} ${p!.id}`).toBe(false);
      seen.add(p!.id);
      markWash(s, p!);
      // 個室に誰もいない夜の男性トイレの中で起きうるのは 2 つ（壊れた個室・洗面台）。紙がないは、個室に人がこもっている時だけ（2026-12-18）
      if (seen.size >= 2) break;
    }
  });

  it('朝の鏡の取り合いは、その 2 人が同じ棟にいる時だけ', () => {
    const s = at(9, 2, 'morning', CLOCK.wake + 10);
    const p = washPlan(s, 'shower_vestibule', []);
    expect(p?.id).toBe('sh_mirror');
    s.actors.npc_11_kisaragi.house = 'prison';
    s.actors.npc_02_kanzaki.house = 'prison';
    expect(washPlan(s, 'shower_vestibule', [])).toBeNull();
  });

  it('鍵が壊れて出られない：ヘレナは誰も中に入れない、友好度が低いと入れない、高いと入れる', () => {
    const s = at(11, 3, 'night', CLOCK.nightwear + 30);
    expect(stuckLetsIn(s, 'npc_15_helena')).toBe(false);
    const coco = 'npc_03_kurose';
    expect(friendOf(s, coco)).toBeLessThan(25);
    expect(stuckLetsIn(s, coco)).toBe(false);
    addFriend(s, 'hero', coco, 30);
    expect(friendOf(s, coco)).toBeGreaterThanOrEqual(25);
    expect(stuckLetsIn(s, coco)).toBe(true);
    addFriend(s, 'hero', 'npc_15_helena', 100);
    expect(stuckLetsIn(s, 'npc_15_helena')).toBe(false);
  });

  it('湯上がりの鉢合わせ：男性主人公がヘレナをほめると逆効果、目をそらすと少しだけ戻る（12-23）', () => {
    const s = at(13, 3, 'night', CLOCK.nightwear + 30, 'm');
    const h = 'npc_15_helena';
    addFriend(s, 'hero', h, 30);
    const before = friendOf(s, h);
    resolveWash(s, { id: 'x_bump', kind: 'shower', room: 'shower_vestibule', a: h }, 'praise');
    expect(friendOf(s, h)).toBeLessThan(before);
    s.day = 4;
    const b2 = friendOf(s, h);
    resolveWash(s, { id: 'x_bump', kind: 'shower', room: 'shower_vestibule', a: h }, 'away');
    expect(friendOf(s, h)).toBeGreaterThan(b2);
    expect(friendOf(s, h)).toBeLessThanOrEqual(b2 + 4); // 2026-12-23 本人：出来事でも 1〜2 ずつ動く（1 日 4 まで）
    expect(Number(s.flags['x_bump:npc_15_helena'])).toBe(2);
  });

  it('起きる場所（2026-12-06 本人「紙をくれは前室で立ったままが不自然。ほかの NPC も」）：個室・洗面台・タオル棚の物は同じ性別の中、前室の物は前室、異性用の中では何も起きない', () => {
    const INNER = new Set(['sh_queue', 'sh_towel', 'wc_broken', 'wc_paper', 'wc_sink', 'wc_line']);
    const VEST = new Set(['sh_lukewarm', 'sh_mirror', 'sh_forgot', 'x_bump', 'x_stuck', 'lv_shower', 'lv_toilet']);
    const times: ['night' | 'morning', number][] = [['night', CLOCK.bath + 10], ['night', CLOCK.nightwear + 30], ['morning', CLOCK.wake + 10], ['morning', CLOCK.prep + 20]];
    let n = 0;
    for (const g of ['m', 'f'] as const) {
      const own = g === 'f' ? '_female' : '_male';
      const other = g === 'f' ? '_male' : '_female';
      for (let seed = 1; seed <= 12; seed++) {
        for (const [ph, min] of times) {
          const s = at(seed, 2 + (seed % 4), ph, min, g);
          aliveNpcs(s).forEach((id) => { s.flags[`bathed:${s.day}:${id}`] = 1; });
          for (const pre of ['', 'prison_']) {
            for (const k of ['toilet', 'shower']) {
              const vest = pre ? `prison_${k}` : `${k}_vestibule`;
              const inner = `${pre}${k}${own}`;
              const pv = washPlan(s, vest, aliveNpcs(s));
              if (pv) { n++; expect(VEST.has(pv.id), `${vest} ${pv.id}`).toBe(true); }
              const pi = washPlan(s, inner, aliveNpcs(s));
              if (pi) {
                n++;
                expect(INNER.has(pi.id), `${inner} ${pi.id}`).toBe(true);
                // 男女の中に出てくるのは主人公と同じ性別の人だけ（全員分）
                for (const x of [pi.a, pi.b].filter(Boolean) as NpcId[]) expect(genderOf(s, x), `${inner} ${pi.id} ${x}`).toBe(g);
              }
              expect(washPlan(s, `${pre}${k}${other}`, aliveNpcs(s)), `${pre}${k}${other}`).toBeNull();
            }
          }
        }
      }
    }
    expect(n).toBeGreaterThan(100);
  });

  it('紙がない人（全員分）は、主人公のいる部屋の個室の中にこもっていて、前の床に立っていない', async () => {
    const { placeInCubicle, cubicleOf, closedIn, hiddenInCubicle } = await import('../src/world/toilet');
    for (const g of ['m', 'f'] as const) {
      const s = at(3, 2, 'night', CLOCK.nightwear + 30, g);
      for (const id of aliveNpcs(s).filter((x) => genderOf(s, x) === g)) {
        for (const room of [`toilet${g === 'f' ? '_female' : '_male'}`, `prison_toilet${g === 'f' ? '_female' : '_male'}`]) {
          s.toilets = {};
          s.actors.hero.pos = { room, x: 2, y: 8, dir: 'up' };
          expect(placeInCubicle(s, id, room, 18_000), `${id} ${room}`).toBe(true);
          expect(cubicleOf(s, id)?.room).toBe(room);
          expect(closedIn(s, id)).toBe(true);
          expect(hiddenInCubicle(s, id)).toBe(true);
          s.actors[id].pos = { room: 'dining', x: 5, y: 5, dir: 'down' };
        }
      }
    }
  });

  it('ぬるいお湯は、主人公がその夜シャワーを浴びて前室へ出てきた時だけ（2026-12-10 本人「始まりがいきなり」）', () => {
    let before = 0;
    let after = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const s = at(seed, 2, 'night', CLOCK.nightwear + 30);
      for (const id of ['sh_forgot', 'x_bump', 'sh_mirror', 'lv_shower'] as const) s.flags[`washSeen:${id}`] = 9;
      if (washPlan(s, 'shower_vestibule', aliveNpcs(s))?.id === 'sh_lukewarm') before++;
      s.flags[`bathed:${s.day}:hero`] = 1;
      if (washPlan(s, 'shower_vestibule', aliveNpcs(s))?.id === 'sh_lukewarm') after++;
    }
    expect(before).toBe(0);
    expect(after).toBeGreaterThan(0);
  });
});
