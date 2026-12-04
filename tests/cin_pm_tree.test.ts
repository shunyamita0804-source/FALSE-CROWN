/**
 * 個別チャットの広がる会話（core/cin_pm_tree.ts・src/data/pm_tree.json）。
 */
import { describe, expect, it } from 'vitest';
import { TREE_DATA, treeCallback, treeFollow, treeOptions, treeReply, type TreeCtx } from '../src/core/cin_pm_tree';
import { t } from '../src/i18n/i18n';
import type { CharId } from '../src/data/characters';

const ctx = (x: Partial<TreeCtx> = {}): TreeCtx => ({ npc: 'npc_06_kiryu' as CharId, like: 30, trust: 60, romance: 50, honesty: 60, scheming: 40, dominance: 50, opp: true, mate: true, pair: () => 30, asked: new Set(), ...x });
const has = (k: string) => t(k, { name: 'X', team: 'A', k: 'X', w: 'X' }) !== k;

describe('個別チャットの広がる会話', () => {
  it('文と選択肢がすべてある。問いかけの先の節もある', () => {
    for (const [node, opts] of Object.entries(TREE_DATA.nodes)) {
      expect(opts.length, node).toBeGreaterThanOrEqual(2);
      for (const o of opts) {
        expect(has(`cin.pm.r.t.${o.id}`), o.id).toBe(true);
        expect(has(`cin.pm.tag.${o.tag}`), o.tag).toBe(true);
        for (const b of o.to) { for (const k of b.say) expect(has(`cin.pm.n.t.${k}`), k).toBe(true); if (b.ask) expect(TREE_DATA.nodes[b.ask], b.ask).toBeTruthy(); if (b.cb) expect(TREE_DATA.cbs[b.cb], b.cb).toBeTruthy(); }
      }
    }
    for (const brs of [...Object.values(TREE_DATA.follow), ...Object.values(TREE_DATA.cbs)]) for (const b of brs) { for (const k of b.say) expect(has(`cin.pm.n.t.${k}`), k).toBe(true); if (b.ask) expect(TREE_DATA.nodes[b.ask], b.ask).toBeTruthy(); }
    for (const [npc, ts] of Object.entries(TREE_DATA.talk)) for (const x of ts) expect(has(`cin.pm.n.t.${x}Q`), `${npc} ${x}`).toBe(true);
  });
  it('応援した後、その人がもう一言続けて、次の選択肢が開く', () => {
    const f = treeFollow('r.cheer', ctx(), { name: 'npc_03_kurose' }, 's');
    expect(f.lines.at(-1)?.act).toBe('n.t.crushHow');
    const os = treeOptions('n.t.crushHow', true);
    expect(os.length).toBe(3);
    const r = treeReply(os[1].act, ctx(), { name: 'npc_03_kurose' }, 's');
    expect(r.cbs).toContain('crushBroker');
  });
  it('異性にだけ出る選択肢がある', () => {
    expect(treeOptions('n.t.cbCrushBad', true).length).toBe(3);
    expect(treeOptions('n.t.cbCrushBad', false).length).toBe(2);
  });
  it('話に出た人との仲で、蒸し返しの中身が変わる', () => {
    const good = treeCallback('crushTried', ctx({ pair: () => 40 }), { name: 'npc_03_kurose' }, 's');
    expect(good.lines[0].key).toBe('cin.pm.n.t.cbCrushGood');
    const keys = new Set([0, 1, 2, 3, 4, 5, 6, 7].map((i) => treeCallback('crushTried', ctx({ pair: () => -10 }), { name: 'npc_03_kurose' }, `s${i}`).lines[0].key));
    expect(keys.has('cin.pm.n.t.cbCrushBad')).toBe(true);
  });
  it('雑談：その人の話題を順に振る（同じ話題は二度振らない）', () => {
    const a = treeFollow('r.chatWarm', ctx(), undefined, 's');
    expect(a.lines.at(-1)?.act).toBe('n.t.mGame');
    const b = treeFollow('r.chatWarm', ctx({ asked: new Set(['n.t.mGame']) }), undefined, 's');
    expect(b.lines.at(-1)?.act).toBe('n.t.mSleep');
  });
});

describe('関係の進み方：ブレーキ（B の土台）', () => {
  it('慎重な人ほどブレーキが強く、信頼で緩む', async () => {
    const { brakeOf } = await import('../src/core/cin_pm');
    const p = (initiative: number, romance: number) => ({ honesty: 50, scheming: 50, dominance: 50, initiative, loyalty: 50, morality: 50, greed: 50, romance });
    const r = (trust: number) => ({ like: 0, trust, wary: 0, hostility: 0, threat: 0 }) as never;
    expect(brakeOf({ p: p(20, 20), r: r(50) })).toBeGreaterThan(brakeOf({ p: p(80, 80), r: r(50) }));
    expect(brakeOf({ p: p(20, 20), r: r(80) })).toBeLessThan(brakeOf({ p: p(20, 20), r: r(50) }));
  });
  it('早すぎる誘いに引かれても、謝れば後で向こうから誘ってくる（夕食が決まる）', () => {
    const r = treeReply(treeOptions('n.t.tooSoon', true)[0].act, ctx(), undefined, 's');
    expect(r.cbs).toContain('slowInvite');
    const cb = treeCallback('slowInvite', ctx(), undefined, 's');
    expect(cb.lines.at(-1)?.act).toBe('n.t.slowInv');
    const yes = treeReply(treeOptions('n.t.slowInv', true)[0].act, ctx(), undefined, 's');
    expect(yes.fx).toContain('dinner');
  });
});
