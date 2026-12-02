import { describe, expect, it } from 'vitest';
import { LATE, eveRival, finishEve, leaveFarewell, missOf, patrolAt, safePlace, sneakAllowed, sneakOut, SNEAK_PLACES } from '../src/core/lifeLate';
import { joinAlliance } from '../src/core/bonds';
import { lifeOf } from '../src/core/life';
import { eliminate } from '../src/core/tournament';
import { friendOf } from '../src/core/friendship';
import { NPC_IDS, type NpcId, POOL_IDS } from '../src/data/characters';
import lateJson from '../src/data/life_late.json';
import { freshState } from './helpers';
import { nightOut } from '../src/world/access';
import { assignCell } from '../src/world/cells';

describe('生活の後半（置き土産・空いた部屋・決勝前夜・夜の抜け出し）', () => {
  it('台詞が全員分ある。名前を直書きしない', () => {
    const d = lateJson as { people: Record<string, { letter: { lo: string; hi: string }; miss: string; eve: Record<string, string> }> };
    for (const n of POOL_IDS) {
      const p = d.people[n];
      expect(p, n).toBeTruthy();
      for (const x of [p.letter.lo, p.letter.hi, p.miss, ...Object.values(p.eve)]) expect(x.length).toBeGreaterThan(5);
      expect(p.miss).toContain('{gone}');
    }
  });

  it('置き土産：友好度 40 未満は無し、70 以上は品と、知っていた同盟', () => {
    const s = freshState(1);
    const out: NpcId = 'npc_03_kurose';
    (s.friend ??= {})[out] = 30;
    expect(leaveFarewell(s, out)).toBeNull();
    const s2 = freshState(1);
    (s2.friend ??= {})[out] = 80;
    const a = joinAlliance(s2, 'npc_06_kiryu', 'npc_08_dojima');
    s2.actors[out].knows[a.infoId!] = { conf: 1, from: 'self' } as never;
    lifeOf(s2).bag = [];
    eliminate(s2, out);
    const f = leaveFarewell(s2, out)!;
    expect(f.item).toBe('cake');
    expect(f.allianceInfo).toBeTruthy();
    // 元の同盟の情報そのものではなく、書いた日と確かさつきの手紙の写しを知る（今の同盟を確実に暴かない）
    expect(s2.actors.hero.knows[a.infoId!]).toBeFalsy();
    const copy = Object.entries(s2.actors.hero.knows).map(([id, k]) => ({ k, info: s2.infos[id] })).find((x) => x.info?.tags.includes('letter'))!;
    expect(copy).toBeTruthy();
    expect(copy.k.conf).toBeLessThanOrEqual(0.6);
    expect(copy.info.text).toContain(`DAY ${s2.day}`);
    expect(f.allianceInfo).toContain('確か');
    expect(leaveFarewell(s2, out)).toBeNull();
  });

  it('空いた部屋：脱落の翌朝、好意の高い人がつぶやく（1 日 1 回）', () => {
    const s = freshState(2);
    eliminate(s, 'npc_09_asahina');
    s.day += 1;
    s.actors.npc_03_kurose.rel.npc_09_asahina = { ...s.actors.npc_03_kurose.rel.npc_09_asahina, like: 90 };
    const m = missOf(s)!;
    expect(m.who).toBe('npc_03_kurose');
    expect(missOf(s)).toBeNull();
  });

  it('決勝前夜：最後の 2 人の夜だけ。握手で友好度', () => {
    const s = freshState(3);
    expect(eveRival(s, 11)).toBeNull();
    for (const n of NPC_IDS.slice(1)) eliminate(s, n);
    s.day = 10;
    const r = eveRival(s, 11)!;
    expect(r).toBe(NPC_IDS[0]);
    const f0 = friendOf(s, r);
    finishEve(s, r, 'shake');
    expect(friendOf(s, r)).toBeGreaterThan(f0);
    expect(eveRival(s, 11)).toBeNull();
  });

  it('夜の抜け出し：見回りに当たると罰（ロザリーがいれば見逃される）。クロエの教える場所は見回りがいない', () => {
    for (let day = 2; day < 9; day++) {
      const s = freshState(day);
      s.day = day;
      s.phase = 'curfew';
      s.actors.hero.pieces = 5;
      expect(sneakAllowed(s)).toBe(true);
      expect(safePlace(s)).not.toBe(patrolAt(s));
      const r = sneakOut(s, patrolAt(s), null);
      expect(r.caught).toBe(true);
      expect(s.actors.hero.pieces).toBe(5 - LATE.sneakFine);
      expect(sneakAllowed(s)).toBe(false);
      const s2 = freshState(day);
      s2.day = day;
      s2.phase = 'curfew';
      const r2 = sneakOut(s2, patrolAt(s2), 'npc_11_kisaragi');
      expect(r2.saved).toBe(true);
      // 見回りを言いくるめる台詞がある人（マルタ、ノーラ）も見逃してもらえる。クロエは見逃してもらえない（代わりに安全な場所を教える）
      for (const [buddy, saved] of [['npc_13_marta', true], ['npc_14_nora', true], ['npc_05_shiraishi', false]] as const) {
        const s4 = freshState(day);
        s4.day = day;
        s4.phase = 'curfew';
        s4.actors.hero.pieces = 5;
        const r4 = sneakOut(s4, patrolAt(s4), buddy);
        expect(r4.saved, buddy).toBe(saved);
        expect(s4.actors.hero.pieces, buddy).toBe(saved ? 5 : 5 - LATE.sneakFine);
      }
      const s3 = freshState(day);
      s3.day = day;
      const ok = SNEAK_PLACES.find((p) => p !== patrolAt(s3))!;
      expect(sneakOut(s3, ok, null).caught).toBe(false);
    }
  });

  it('消灯の案内で抜け出しを知らせるのは、2 日目から、生活棟の個室で寝起きしている時だけ', () => {
    const s = freshState(3);
    s.phase = 'curfew';
    s.day = 1;
    expect(sneakAllowed(s) && nightOut(s)).toBe(false);
    s.day = 2;
    expect(sneakAllowed(s) && nightOut(s)).toBe(true);
    s.actors.hero.house = 'prison';
    assignCell(s, 'hero');
    expect(sneakAllowed(s) && nightOut(s)).toBe(false);
  });
});
