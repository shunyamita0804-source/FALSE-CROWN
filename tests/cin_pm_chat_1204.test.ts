/**
 * インサイトの個別チャット 12-04 第2便（本人の実機の指摘）。
 * - 「ここだけの話、聞いた話がある」に中身が無く、返事が噛み合わなかった → 誰と誰の約束かを文に入れ、相手は「誰から聞いたの？」と続ける
 * - 「今いい？聞きたいことがあって」に「話せてうれしい／まあまあかな」しか無かった → 届いた文に合う返事
 * - 「実は私、とこっそり約束してるの」（名前の抜け）→ 名前の無い秘密は送らない
 * - 嘘のヒントがほかのチームの本物と同じ「動物」になった → 嘘には正解に当てはまらない言葉だけを使う
 * - ロザリーは余裕のある口調（同じ返事の連発をしない・♡は親しくなってから）
 */
import { describe, expect, it } from 'vitest';
import ja from '../src/locales/ja/chat.json';
import en from '../src/locales/en/chat.json';
import pm from '../src/locales/ja/pm_lines.json';
import type { CharId } from '../src/data/characters';
import '../src/core/runner';
import { heroOptions, npcInitiative, npcReply, personaOf, type PmInit, type PmScene, type PmWho } from '../src/core/cin_pm';
import type { CinPm } from '../src/matches/cin';
import { lieTags } from '../src/matches/cin';
import { withEmoji } from '../src/npc/emoji';

const team = (id: CharId) => (id === 'hero' || id === 'npc_09_asahina' ? 'A' : id === 'npc_11_kisaragi' ? 'C' : 'B') as never;
const scene = (over: Partial<PmScene> = {}): PmScene => ({
  me: 'hero', heroGender: 'm', team, solving: false, stage: 1, qi: 0, phase: 'answer',
  candOf: () => 'りんご', myClue: '赤い', fakeClue: '青い', myAnswer: null, solvedTeam: () => false, dealt: () => false,
  gaveClue: () => false, gotClue: () => false, pactTo: () => false, pactFrom: () => false, dinner: null, secretFrom: null,
  leaked: false, canAskBuy: () => true, meeting: null, ...over,
});
const who = (npc: CharId, over: Partial<PmWho> = {}): PmWho => ({
  r: { like: 60, trust: 80, wary: 0, hostility: 0, threat: 0 } as never, hr: { like: 60, trust: 80, wary: 0 } as never, p: personaOf(npc),
  bond: 60, knows: [], clue: '甘い', fake: '苦い', answer: null, cand: 'みかん', ...over,
});
const J = ja as Record<string, string>;
const E = en as Record<string, string>;
const pm1 = (o: Partial<CinPm>): CinPm => ({ id: 1, q: 0, stage: 1, phase: 'answer', from: 'npc_03_kurose', to: 'hero', key: 'cin.pm.n.chat', ...o });

describe('インサイト：個別チャット 12-04 第2便', () => {
  it('聞いた話を話す：誰と誰の約束かが選択肢に入り、相手は誰から聞いたかを聞く', () => {
    const secret = pm1({ from: 'npc_06_kiryu', key: 'cin.pm.n.secret', act: 'n.secret', vars: { name: 'npc_04_mido' }, read: true });
    const reply = pm1({ id: 2, from: 'hero', to: 'npc_06_kiryu', key: 'cin.pm.h.secretKeep', act: 'r.secretKeep', re: 1 });
    const S = { pms: [secret, reply] };
    const opts = heroOptions(S, scene({ secretFrom: 'npc_06_kiryu' }), 'npc_03_kurose');
    const leak = opts.find((o) => o.id === 'leak');
    expect(leak?.vars).toEqual({ a: 'npc_06_kiryu', b: 'npc_04_mido' });
    expect(J['cin.pm.h.leak']).toContain('{a}');
    expect(J['cin.pm.h.leak']).toContain('{b}');
    // 話の中の本人には出さない
    expect(heroOptions(S, scene({ secretFrom: 'npc_06_kiryu' }), 'npc_04_mido').some((o) => o.id === 'leak')).toBe(false);
    const r = npcReply('npc_03_kurose', who('npc_03_kurose'), scene({ secretFrom: 'npc_06_kiryu' }), leak!, 's1');
    expect(r.lines.at(-1)?.act).toBe('n.leakWho');
    expect(r.effects.some((e) => e.t === 'leak')).toBe(true);
    const ask = pm1({ id: 3, from: 'npc_03_kurose', key: 'cin.pm.n.leakWhoQ', act: 'n.leakWho', vars: leak!.vars });
    const ids = heroOptions({ pms: [ask] }, scene(), 'npc_03_kurose').map((o) => o.id);
    expect(ids).toEqual(['leakHide', 'leakSource', 'leakRumor']);
  });
  it('秘密の中身が分からない時は、聞いた話の選択肢を出さない', () => {
    const secret = pm1({ from: 'npc_06_kiryu', key: 'cin.pm.n.secret', act: 'n.secret', vars: { name: '' } });
    expect(heroOptions({ pms: [secret] }, scene({ secretFrom: 'npc_06_kiryu' }), 'npc_03_kurose').some((o) => o.id === 'leak')).toBe(false);
  });
  it('名前の無い秘密は送らない', () => {
    for (let i = 0; i < 400; i++) {
      const x: PmInit = { npc: 'npc_11_kisaragi', w: who('npc_11_kisaragi'), mate: false, crush: null, dislike: null, rival: null, gossip: null, secretWith: null, since: 1e9, unread: 0, sent: () => false };
      const p = npcInitiative(x, scene(), `s${i}`);
      expect(p?.line.act).not.toBe('n.secret');
    }
  });
  it('雑談の返事は届いた文に合う', () => {
    const opts = (key: string) => heroOptions({ pms: [pm1({ key: `cin.pm.n.${key}`, act: 'n.chat' })] }, scene(), 'npc_03_kurose').map((o) => o.id);
    expect(opts('chatOpen')).toEqual(['openYes', 'openLater']);
    expect(opts('chatOpenWarm')).toEqual(['openYes', 'openLater']);
    expect(opts('chatCold')).toEqual(['chatSorry', 'chatJust']);
    expect(opts('chat')).toEqual(['chatFine', 'chatNervous']);
    // 「いいよ、どうしたの？」の後は、何か返ってくる
    const r = npcReply('npc_09_asahina', who('npc_09_asahina'), scene(), { id: 'openYes', tag: 'chat', key: 'cin.pm.r.openYes', act: 'r.openYes' }, 'o1');
    expect(r.lines.length).toBeGreaterThan(0);
  });
  it('新しい文はすべて日英にある', () => {
    const keys = ['h.leak', 'h.how', ...['leakHide', 'leakSource', 'leakRumor', 'openYes', 'openLater', 'chatFine', 'chatNervous', 'chatJust', 'chatSorry', 'howGood', 'howBad', 'howSecret'].map((k) => `r.${k}`),
      ...['leakHeard', 'leakFrown', 'leakUse', 'leakWhoQ', 'leakHideRe', 'leakSourceRe', 'leakRumorRe', 'openNothing', 'openLaterRe', 'chatFineRe', 'chatNervousRe', 'chatJustRe', 'chatSorryRe', 'howDone', 'howStuck', 'howCool', 'howGoodRe', 'howBadRe', 'howSecretRe'].map((k) => `n.${k}`), 'sys.owe'];
    for (const k of keys) { expect(J[`cin.pm.${k}`], k).toBeTruthy(); expect(E[`cin.pm.${k}`], k).toBeTruthy(); }
  });
  it('嘘のヒントは正解に当てはまらない言葉（全候補に共通する言葉は使わない）', () => {
    const cands = [
      { tags: ['動物', 'アフリカにいる', '動物園にいる', '大きい'] },
      { tags: ['動物', 'アフリカにいる', '速い'] },
      { tags: ['動物', '動物園にいる', '白黒'] },
      { tags: ['動物', '寒い所', '白黒'] },
    ];
    const lies = lieTags(cands, ['アフリカにいる']);
    expect(lies).not.toContain('動物');
    expect(lies).not.toContain('大きい');
    expect(lies).toEqual(expect.arrayContaining(['寒い所', '白黒']));
  });
  it('ロザリー：同じ返事を繰り返さない・へりくだらない・♡は親しくなってから', () => {
    const R = (pm as Record<string, Record<string, string[]>>).npc_11_kisaragi;
    expect(R['cin.pm.n.answerThanks'].length).toBeGreaterThanOrEqual(3);
    const all = Object.values(R).flat().join('\n');
    expect(all).not.toContain('あら、いいの？ありがとう');
    expect(all).not.toContain('私のことは？');
    expect(all).not.toContain('うれしいわ♡');
    for (let i = 0; i < 50; i++) expect(withEmoji(`いいわ${i}`, 'npc_11_kisaragi', 'cin.pm.n.dealYes', 'ja', 10)).toBe(`いいわ${i}`);
  });
});
