/**
 * 裏の性格（2026-11-30、docs/npc_hidden.md）。
 */
import { describe, expect, it } from 'vitest';
import { ALL_IDS, HIDDEN, HIDDEN_KEYS, HIDDEN_TRAITS, NPC_BY_ID, NPC_IDS, PROFILES, type NpcId, POOL_IDS } from '../src/data/characters';
import { newSlot, runToEnd } from '../src/core/runner';
import { adjustRel } from '../src/core/state';
import { joinAlliance, poachVerdict } from '../src/core/bonds';
import type { CgState } from '../src/matches/cg';
import { freshState } from './helpers';

const EMILY = 'npc_09_asahina' as NpcId, ALBERT = 'npc_12_kuze' as NpcId, VICTOR = 'npc_08_dojima' as NpcId, COCO = 'npc_03_kurose' as NpcId, RICHARD = 'npc_04_mido' as NpcId, FELIX = 'npc_10_kujo' as NpcId, MIKE = 'npc_06_kiryu' as NpcId;

describe('裏の性格', () => {
  it('11 人全員に 15 項目があり、1〜10。人格値（0〜100）はここから作る', () => {
    expect(HIDDEN_TRAITS.map((t) => t.key)).toEqual([...HIDDEN_KEYS]);
    for (const id of POOL_IDS) {
      for (const k of HIDDEN_KEYS) { expect(HIDDEN[id][k]).toBeGreaterThanOrEqual(1); expect(HIDDEN[id][k]).toBeLessThanOrEqual(10); }
      const p = NPC_BY_ID[id].personality;
      expect(p.loyalty).toBe(HIDDEN[id].promise * 10);
      expect(p.honesty).toBe(HIDDEN[id].honesty * 10);
      expect(PROFILES[id].personality.loyalty).toBe(p.loyalty);
    }
  });

  it('原則の人（エミリー・アルバート）は、初日のクラウン・ゲートで言った門・約束した門を変えない', () => {
    const said = { n: 0, same: 0 }, pr = { n: 0, kept: 0 };
    for (let seed = 1; seed <= 40; seed++) {
      const state = freshState(seed);
      const slot = newSlot(state, 'cg', ALL_IDS, 'free');
      runToEnd(state, slot);
      const s = slot.state as CgState;
      for (const o of s.offers) {
        const h = s.history[o.round];
        for (const me of [EMILY, ALBERT]) {
          if (o.kind === 'ask' && o.to[0] === me && o.answer && o.answer !== 'secret') { said.n++; if (h.picks[me] === o.answer) said.same++; }
          if (o.kind === 'propose' && me in o.terms! && Object.keys(o.terms!).every((x) => x === o.from || o.replies[x] === 'yes')) { pr.n++; if (h.picks[me] === o.terms![me]) pr.kept++; }
        }
      }
    }
    expect(said.n).toBeGreaterThan(50);
    expect(said.same / said.n).toBeGreaterThan(0.97);
    expect(pr.n).toBeGreaterThan(20);
    expect(pr.kept / pr.n).toBeGreaterThan(0.97);
  });

  it('引き抜き：0% の人はいない。欲の強い人はメダルで、原則の人は仲間割れと友好度で動く。長い同盟ほど固い', () => {
    // フェリックス（欲 8）：メダル 0 では動かず、10 なら動く
    const s = freshState(3);
    joinAlliance(s, FELIX, MIKE);
    s.friend![FELIX] = 50;
    expect(poachVerdict(s, FELIX, 0).accept).toBe(false);
    expect(poachVerdict(s, FELIX, 10).accept).toBe(true);
    // 日が経つほど固くなる
    s.day = 9;
    const late = [0, 2, 4, 6, 8, 10].find((p) => poachVerdict(s, FELIX, p).accept) ?? 99;
    s.day = 1;
    const early = [0, 2, 4, 6, 8, 10].find((p) => poachVerdict(s, FELIX, p).accept) ?? 99;
    expect(late).toBeGreaterThan(early);
    // ココ（原則に近い・仲間を売らない）：メダルを積んでも動かない
    const t = freshState(4);
    joinAlliance(t, COCO, EMILY);
    t.friend![COCO] = 60;
    expect(poachVerdict(t, COCO, 10)).toEqual({ accept: false, reason: 'never' });
    // 逃げ道：今の仲間に裏切られて仲が壊れ、主人公との仲がとても良い
    adjustRel(t, COCO, EMILY, { trust: -60, like: -50, wary: 60 });
    t.friend![COCO] = 95;
    expect(poachVerdict(t, COCO, 0).accept).toBe(true);
    void RICHARD; void VICTOR;
  });
});
