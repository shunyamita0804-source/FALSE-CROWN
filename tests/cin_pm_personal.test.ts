/**
 * インサイトの個別チャットの私的な話（2026-12-04 本人）。
 * - 相談中（自分のチームが解いている間）は、NPC から届くのは試合の話だけ（取引・ヒントの交換・票の約束など）。私的な話は休憩と最終回答の後。
 * - 私的な話の選択肢（雑談・食事の誘い）は相談中も出る。振ると、性格しだいで「試合中でしょ、後でね」と後回しにされる。
 */
import { describe, expect, it } from 'vitest';
import ja from '../src/locales/ja/chat.json';
import type { CharId } from '../src/data/characters';
import { heroOptions, isPersonalKind, npcInitiative, npcReply, personaOf, putsOff, type PmInit, type PmScene, type PmWho } from '../src/core/cin_pm';

const team = (id: CharId) => (id === 'hero' || id === 'npc_09_asahina' ? 'A' : 'B') as never;
const scene = (over: Partial<PmScene> = {}): PmScene => ({
  me: 'hero', heroGender: 'm', team, solving: true, stage: 1, qi: 0, phase: 'answer',
  candOf: () => 'りんご', myClue: '赤い', fakeClue: '青い', myAnswer: null, solvedTeam: () => false, dealt: () => false,
  gaveClue: () => false, gotClue: () => false, pactTo: () => false, pactFrom: () => false, dinner: null, secretFrom: null,
  leaked: false, canAskBuy: () => true, meeting: null, ...over,
});
const who = (npc: CharId, over: Partial<PmWho> = {}): PmWho => ({
  r: { like: 60, trust: 80, wary: 0, hostility: 0, threat: 0 } as never, hr: { like: 60, trust: 80, wary: 0 } as never, p: personaOf(npc),
  bond: 60, knows: [], clue: '甘い', fake: '苦い', answer: null, cand: 'みかん', ...over,
});
const NPCS = ['npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido', 'npc_06_kiryu', 'npc_09_asahina', 'npc_10_kujo', 'npc_11_kisaragi', 'npc_12_kuze'] as CharId[];

describe('インサイト：個別チャットの私的な話', () => {
  it('相談中に NPC から届くのは試合の話だけ', () => {
    for (const npc of NPCS) {
      for (let i = 0; i < 300; i++) {
        const x: PmInit = { npc, w: who(npc), mate: team(npc) === team('hero'), crush: 'npc_06_kiryu', dislike: 'npc_04_mido', rival: 'npc_10_kujo', gossip: 'npc_12_kuze', secretWith: null, since: 1e9, unread: 0, sent: () => false };
        const p = npcInitiative(x, scene(), `t${i}`);
        if (!p) continue;
        const kind = (p.extra ?? p.line).act ?? p.line.key;
        expect(isPersonalKind(kind.replace(/^n\.(t\.)?/, '').replace(/^cin\.pm\.n\.(t\.)?/, '').replace(/Q$/, ''))).toBe(false);
      }
    }
  });
  it('最終回答の後は私的な話も届く', () => {
    let personal = 0;
    for (const npc of NPCS) for (let i = 0; i < 300; i++) {
      const x: PmInit = { npc, w: who(npc), mate: false, crush: 'npc_06_kiryu', dislike: 'npc_04_mido', rival: 'npc_10_kujo', gossip: 'npc_12_kuze', secretWith: null, since: 1e9, unread: 0, sent: () => false };
      const p = npcInitiative(x, scene({ solving: false }), `a${i}`);
      if (p && /crush|dislike|rumor|jealous|invite|chat|dateTalk|friendTalk/.test(p.line.act ?? '')) personal++;
    }
    expect(personal).toBeGreaterThan(0);
  });
  it('私的な話の選択肢（雑談・誘い）は相談中も出る', () => {
    const ids = heroOptions({ pms: [] }, scene(), 'npc_06_kiryu').map((o) => o.id);
    expect(ids).toContain('chat');
    expect(ids).toContain('invite');
  });
  it('相談中に振ると、性格しだいで後回し（全員ではない）。後回しの文がある', () => {
    let later = 0, went = 0;
    for (const npc of NPCS) for (let i = 0; i < 40; i++) {
      const r = npcReply(npc, who(npc, { r: { like: 10, trust: 55, wary: 0, hostility: 0, threat: 0 } as never }), scene(), { id: 'chat', tag: 'chat', key: 'cin.pm.h.chat', act: 'h.chat' }, `c${i}`);
      if (r.effects.some((e) => e.t === 'later')) later++; else if (!r.ignore) went++;
    }
    expect(later).toBeGreaterThan(0);
    expect(went).toBeGreaterThan(0);
    for (const k of ['later', 'laterInvite', 'laterBack', 'laterBackInvite']) expect((ja as Record<string, string>)[`cin.pm.n.${k}`]).toBeTruthy();
    // 仕切りたがり（リチャード）は、色恋に大胆な人より後回しにしやすい
    const rate = (npc: CharId) => Array.from({ length: 400 }, (_, i) => putsOff(who(npc, { r: { like: 10, trust: 55, wary: 0, hostility: 0, threat: 0 } as never }), `p${i}`)).filter(Boolean).length;
    expect(rate('npc_04_mido' as CharId)).toBeGreaterThan(rate('npc_11_kisaragi' as CharId));
  });
  it('休憩中に振った私的な話は後回しにしない', () => {
    for (const npc of NPCS) for (let i = 0; i < 20; i++) {
      const r = npcReply(npc, who(npc), scene({ phase: 'break', solving: false }), { id: 'chat', tag: 'chat', key: 'cin.pm.h.chat', act: 'h.chat' }, `b${i}`);
      expect(r.effects.some((e) => e.t === 'later')).toBe(false);
    }
  });
});
