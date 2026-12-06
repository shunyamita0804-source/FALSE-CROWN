/**
 * 個別チャット 12-05（本人の実機）：ココの「えへへ、連絡くれてうれしい」が 2 回続いた。
 * 同じお題で 2 回目の雑談は「また来たね」の返し（人ごと）。温かい返しは人ごとに 2 通り。
 */
import { describe, expect, it } from 'vitest';
import pm from '../src/locales/ja/pm_lines.json';
import ja from '../src/locales/ja/chat.json';
import en from '../src/locales/en/chat.json';
import type { CharId } from '../src/data/characters';
import '../src/core/runner';
import { heroOptions, npcReply, personaOf, type PmScene, type PmWho } from '../src/core/cin_pm';

const team = (id: CharId) => (id === 'hero' || id === 'npc_03_kurose' ? 'A' : 'B') as never;
const scene = (): PmScene => ({
  me: 'hero', heroGender: 'm', team, solving: true, stage: 1, qi: 0, phase: 'answer',
  candOf: () => null, myClue: null, fakeClue: null, myAnswer: null, solvedTeam: () => false, dealt: () => false,
  gaveClue: () => false, gotClue: () => false, pactTo: () => false, pactFrom: () => false, dinner: null, secretFrom: null,
  leaked: false, canAskBuy: () => false, meeting: null,
});
const who = (npc: CharId, chats: number): PmWho => ({
  r: { like: 60, trust: 80, wary: 0, hostility: 0, threat: 0 } as never, hr: { like: 60, trust: 80, wary: 0 } as never, p: personaOf(npc),
  bond: 60, knows: [], clue: null, fake: null, answer: null, cand: null, chats,
});
const chat = { id: 'chat', tag: 'chat', key: 'cin.pm.h.chat', act: 'h.chat' };

describe('個別チャット 12-05：雑談の返しを繰り返さない', () => {
  it('1 回目は温かい返し、2 回目は「また来たね」', () => {
    const seed = (i: number) => [...Array(40).keys()].map((k) => `c${i}:${k}`).find((s) => !npcReply('npc_03_kurose', who('npc_03_kurose', i), scene(), chat, s).ignore)!;
    const a = npcReply('npc_03_kurose', who('npc_03_kurose', 0), scene(), chat, seed(0));
    const b = npcReply('npc_03_kurose', who('npc_03_kurose', 1), scene(), chat, seed(1));
    expect(a.lines[0].key).toBe('cin.pm.n.chatWarm');
    expect(b.lines[0].key).toBe('cin.pm.n.chatAgain');
  });
  it('前の雑談に返さないまま 2 通目が届いたら「さっき返せてなかった」（12-06 本人）', () => {
    const w = { ...who('npc_03_kurose', 0), late: true };
    const seed = [...Array(40).keys()].map((k) => `l:${k}`).find((x) => !npcReply('npc_03_kurose', w, scene(), chat, x).ignore)!;
    expect(npcReply('npc_03_kurose', w, scene(), chat, seed).lines[0].key).toBe('cin.pm.n.chatLate');
    const P = pm as unknown as Record<string, Record<string, string[]>>;
    for (const [npc, fams] of Object.entries(P)) if (!npc.startsWith('_')) {
      expect(fams['cin.pm.n.chatLate']?.length, npc).toBeGreaterThan(0);
      expect(fams['cin.pm.n.chatAgain'].join(''), npc).not.toMatch(/来て|来た/);
    }
    expect((ja as Record<string, string>)['cin.pm.n.chatLate']).toBeTruthy();
    expect((en as Record<string, string>)['cin.pm.n.chatLate']).toBeTruthy();
  });
  it('「また来たね」には返事の選択肢がある。全員に人ごとの文と、日英の共通の文がある', () => {
    const ask = { id: 1, q: 0, stage: 1, phase: 'answer' as const, from: 'npc_03_kurose' as CharId, to: 'hero' as CharId, key: 'cin.pm.n.chatAgain', act: 'n.chat' };
    expect(heroOptions({ pms: [ask] }, scene(), 'npc_03_kurose').map((o) => o.id)).toEqual(['chatJust', 'chatNervous']);
    const P = pm as unknown as Record<string, Record<string, string[]>>;
    for (const [npc, fams] of Object.entries(P)) {
      if (npc.startsWith('_')) continue;
      expect(fams['cin.pm.n.chatAgain']?.length, npc).toBeGreaterThan(0);
      expect(fams['cin.pm.n.chatWarm']?.length, npc).toBeGreaterThanOrEqual(2);
    }
    expect((ja as Record<string, string>)['cin.pm.n.chatAgain']).toBeTruthy();
    expect((en as Record<string, string>)['cin.pm.n.chatAgain']).toBeTruthy();
  });
});
