import { describe, expect, it } from 'vitest';
import { autoAdvance } from '../src/core/autoplay';
import { allianceOf, allianceVerdict, alliances, poachVerdict } from '../src/core/bonds';
import { ARC, escapeBoost, invitePieceValue, openingBoost, pickDefector, principled } from '../src/core/allianceArc';
import { aliveIds } from '../src/core/state';
import { lifeOf } from '../src/core/life';
import { NPC_IDS, type NpcId } from '../src/data/characters';
import { freshState } from './helpers';

/** 9 日間の同盟の流れ（docs/alliance_arc.md） */
describe('9 日間の同盟の流れ', () => {
  it('初日から組める人がいる（友好度 15 で 2 人以上）。まだ組めない人もいるが、友好度 40 なら全員組める（2026-12-24）', () => {
    const s = freshState(1);
    s.phase = 'morning';
    let ok = 0;
    for (const n of NPC_IDS) {
      (s.friend ??= {})[n] = 15;
      if (allianceVerdict(s, 'hero', n).accept) ok++;
      s.friend[n] = 40;
      expect(allianceVerdict(s, 'hero', n).accept, n).toBe(true);
    }
    expect(ok).toBeGreaterThanOrEqual(2);
    expect(ok).toBeLessThanOrEqual(6);
  });

  it('序盤の後押しは 3 日目まで。情の深い人ほど大きい', () => {
    const s = freshState(1);
    s.day = 1;
    expect(openingBoost(s, 'npc_09_asahina')).toBeGreaterThan(openingBoost(s, 'npc_02_kanzaki'));
    s.day = 4;
    expect(openingBoost(s, 'npc_09_asahina')).toBe(0);
  });

  it('逃げ道：恩を重ねると後押しが増える（上限あり）。原則の人にもメダルはほとんど効かない', () => {
    const s = freshState(2);
    const n: NpcId = 'npc_12_kuze';
    const base = escapeBoost(s, n, () => false);
    const l = lifeOf(s);
    (l.scenes ??= {} as never).troubleSolved = [n];
    l.keptFor = [n];
    expect(escapeBoost(s, n, () => false)).toBeCloseTo(base + ARC.favor * 2);
    expect(principled(n)).toBe(true);
    expect(invitePieceValue(n)).toBeLessThan(0.05);
    expect(invitePieceValue('npc_04_mido')).toBeGreaterThan(invitePieceValue('npc_02_kanzaki'));
  });

  it('NPC どうしの同盟が日を追って組まれ、終盤は 10 メダルで多くの同盟を崩せる', async () => {
    let formedByDay3 = 0;
    let lateTries = 0;
    let lateOk = 0;
    // 主人公が 7 日目より前に脱落すると終盤を測れないので、種を 6 つにした（3 つだと、館の調べる所が 1 つ増えただけで乱数がずれて全部早く脱落した。2026-11-30 夜）
    // 本人が編集画面で能力を変えた（PR #215、2026-12-02）後は 3 日目までに組まれる回が 12 回中 8 回（前は 10 回）。
    // 6 回だと 3 回／4 回の境目で揺れるので 12 回に増やし、「半分より多い」を確かめる
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]) {
      const s = freshState(seed);
      s.phase = 'morning';
      for (let d = 2; d <= 9; d++) {
        const ok = await autoAdvance(s, d, 'morning', { free: true });
        if (!ok || !s.actors.hero.alive) break;
        const live = alliances(s).filter((a) => a.endedDay === undefined && !a.members.includes('hero'));
        if (d === 3 && live.length) formedByDay3++;
        if (d >= 7) {
          for (const n of aliveIds(s)) {
            if (n === 'hero' || !allianceOf(s, n) || principled(n)) continue;
            (s.friend ??= {})[n as NpcId] = 70;
            lateTries++;
            if (poachVerdict(s, n, 10).accept) lateOk++;
          }
        }
      }
    }
    expect(formedByDay3).toBeGreaterThanOrEqual(7);
    expect(lateTries).toBeGreaterThan(0);
    expect(lateOk / lateTries).toBeGreaterThanOrEqual(0.7);
  }, 120_000);

  it('終盤の離脱：原則の人は抜けない。終盤でなければ誰も抜けない', () => {
    const s = freshState(3);
    const all = [{ members: ['npc_03_kurose', 'npc_07_tachibana'] as NpcId[] }];
    expect(pickDefector(s, all)).toBeNull();
    for (const id of NPC_IDS.slice(4)) s.actors[id].alive = false;
    for (let d = 1; d <= 30; d++) {
      s.day = d;
      const p = pickDefector(s, [{ members: NPC_IDS.slice(0, 4) }]);
      if (p) expect(principled(p)).toBe(false);
    }
  });
});
