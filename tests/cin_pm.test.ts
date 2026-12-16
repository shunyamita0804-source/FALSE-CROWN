/**
 * インサイトの個別チャット（2026-12-04 本人。core/cin_pm.ts・matches/cin.ts の pm / pmRead / pact）。
 * - 文は鍵と値で持つ（自由入力なし）。鍵は cin.pm.* だけ。既読は読んだ・返事をした時に付く。
 * - 票の約束（pact）は同じチームの人へ、その段階に 1 回。NPC は約束した相手の候補を支持し、投票する。
 * - 主人公の選択肢・NPC の返事・NPC から送る文の鍵は、どれも日本語の文がある。
 * - 夕食の約束をした相手は、その日の食事の誘いを必ず受ける。
 * 2026-12-16 本人の決定で個別チャットは使わない（cin.json options.privateChat=false）。仕組みは残すので、ここでは有効にして確かめる。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import CIN from '../src/data/cin.json';
import ja from '../src/locales/ja/chat.json';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { newSlot } from '../src/core/runner';
import { CIN_ENGINE as E, cinAi, type CinState, type CinView } from '../src/matches/cin';
import { heroOptions, npcInitiative, npcReply, personaOf, thread, unreadAll, unreadFrom, type PmScene, type PmWho } from '../src/core/cin_pm';
import { acceptsMeal } from '../src/app/meal';
import { buildCtx } from '../src/core/runner';
import { rel, rngOf } from '../src/core/state';
import { freshState } from './helpers';

const P = ALL_IDS.slice(0, 12) as CharId[];
const KEYS = new Set(Object.keys(ja as Record<string, string>));
const OPT = CIN.options as { privateChat?: boolean };
beforeAll(() => { OPT.privateChat = true; });
afterAll(() => { OPT.privateChat = false; });
function start(seed = 31) {
  const state = freshState(seed);
  const slot = newSlot(state, 'cin', P, 'main', { priority: [...P] });
  const s = slot.state as CinState;
  E.live?.(s);
  for (let g = 0; g < 400 && s.phase !== 'answer'; g++) {
    const p = E.pending(s)[0];
    if (!p) break;
    E.submit(s, p, E.defaultMove(s, p));
  }
  const mine = s.teams.find((x) => x.members.includes('hero'))!;
  const mates = mine.members.filter((m) => m !== 'hero');
  const other = s.teams.find((x) => x !== mine)!.members[0];
  return { state, s, mates, other };
}

function scene(s: CinState, over: Partial<PmScene> = {}): PmScene {
  return {
    me: 'hero', heroGender: 'm', team: (id) => s.team[id] as never, solving: true, stage: s.stage, qi: s.qi, phase: s.phase,
    candOf: () => 'りんご', myClue: '赤い', fakeClue: '青い', myAnswer: null, solvedTeam: () => false, dealt: () => false,
    gaveClue: () => false, gotClue: () => false, pactTo: () => false, pactFrom: () => false, dinner: null, secretFrom: null,
    leaked: false, canAskBuy: () => true, meeting: null, ...over,
  };
}
const who = (over: Partial<PmWho> = {}): PmWho => ({
  r: { like: 30, trust: 60, wary: 0, hostility: 0, threat: 0 } as never, hr: { like: 30, trust: 60, wary: 0 } as never, p: personaOf('leon' as CharId),
  bond: 50, knows: [], clue: '甘い', fake: '苦い', answer: null, cand: 'みかん', ...over,
});

describe('インサイト：個別チャット', () => {
  it('送る・既読・未読の数（鍵は cin.pm.* だけ）', () => {
    const { s, mates, other } = start();
    const [a] = mates;
    expect(E.validate(s, 'hero', { t: 'pm', to: a, key: 'cin.pm.h.chat', act: 'h.chat' })).toBe(true);
    expect(E.validate(s, 'hero', { t: 'pm', to: a, key: 'cin.talk.free' })).toBe(false);
    expect(E.validate(s, 'hero', { t: 'pm', to: 'hero', key: 'cin.pm.h.chat' })).toBe(false);
    E.submit(s, 'hero', { t: 'pm', to: a, key: 'cin.pm.h.chat', act: 'h.chat' });
    E.submit(s, other, { t: 'pm', to: 'hero', key: 'cin.pm.n.pitch', act: 'n.pitch' });
    expect(unreadAll(s, 'hero')).toBe(1);
    expect(unreadFrom(s, a, 'hero')).toBe(1);
    // 返事をすると、相手の物は読んだ扱い
    E.submit(s, a, { t: 'pm', to: 'hero', key: 'cin.pm.n.chat', re: 1 });
    expect(s.pms![0].read).toBe(true);
    E.submit(s, 'hero', { t: 'pmRead', from: other });
    expect(unreadFrom(s, 'hero', other)).toBe(0);
    expect(unreadFrom(s, 'hero', a)).toBe(1);
    expect(thread(s, 'hero', a)).toHaveLength(2);
    // 中身はほかの人には見えない
    const vb = E.view(s, mates[1] ?? other) as CinView;
    expect(vb.pms.some((x) => x.from === 'hero' && x.to === a)).toBe(false);
  });

  it('票の約束：同じチームへ段階に 1 回。NPC は約束した相手の候補に入れる', () => {
    const { state, s, mates, other } = start(41);
    const [a] = mates;
    expect(E.validate(s, a, { t: 'pact', back: other })).toBe(false);
    expect(s.sub).toBe('talk');
    expect(E.validate(s, a, { t: 'pact', back: 'hero' })).toBe(true);
    E.submit(s, a, { t: 'pact', back: 'hero' });
    expect(E.validate(s, a, { t: 'pact', back: 'hero' })).toBe(false);
    const v = E.view(s, a) as CinView;
    expect(v.pacts).toEqual([{ q: s.qi, stage: s.stage, who: a, back: 'hero' }]);
    // 主人公の候補があれば、NPC の相談の手はその支持（まだ支持していなければ）
    const mine = s.teams.find((x) => x.members.includes('hero'))!;
    const lane = (E.view(s, a) as CinView).lane;
    mine.cands.push({ id: 900, lane, text: 'りんご', by: 'hero', support: {}, stage: s.stage } as never);
    const mv = cinAi(E.view(s, a) as CinView, buildCtx(state, a, 'cin', rngOf(state)));
    expect(mv).toEqual({ t: 'support', cid: 900, conf: 2, lane });
  });

  it('主人公の選択肢と NPC の返事・NPC から送る文の鍵は、すべて文がある', () => {
    const { s, mates, other } = start(51);
    const scenes: PmScene[] = [
      scene(s), scene(s, { phase: 'break', solving: false }), scene(s, { solving: false, myAnswer: 'りんご' }),
      scene(s, { secretFrom: mates[0], dealt: () => true }),
    ];
    const missing = new Set<string>();
    const need = (k: string) => { if (!KEYS.has(k)) missing.add(k); };
    for (const sc of scenes) {
      for (const to of [mates[0], other]) {
        for (const o of heroOptions(s, sc, to)) {
          need(o.key);
          need(`cin.pm.tag.${o.tag}`);
          for (let i = 0; i < 12; i++) {
            const rep = npcReply(to, who({ r: { like: i * 8 - 20, trust: 30 + i * 6, wary: 0 } as never }), sc, o, `t${i}`);
            for (const l of rep.lines) need(l.key);
          }
        }
      }
      // NPC から送る物（返事の選択肢も）
      for (let i = 0; i < 200; i++) {
        const npc = i % 2 ? mates[0] : other;
        const p = npcInitiative({ npc, w: who({ r: { like: 40, trust: 70, wary: 0 } as never }), mate: npc === mates[0], crush: other, dislike: mates[1] ?? other, rival: other, gossip: other, secretWith: other, since: 1e9, unread: 0, sent: () => false }, sc, `i${i}`);
        if (!p) continue;
        need(p.line.key);
        if (p.extra) need(p.extra.key);
        const fake = { pms: [{ id: 1, q: 0, stage: 1, phase: sc.phase, from: npc, to: 'hero' as CharId, key: p.line.key, act: p.extra?.act ?? p.line.act, vars: p.line.vars }] };
        for (const o of heroOptions(fake, sc, npc)) { need(o.key); need(`cin.pm.tag.${o.tag}`); }
      }
    }
    expect([...missing]).toEqual([]);
  });

  it('モテる自覚のある人は、異性からの夕食の誘いにまず誠意を求め、受付へ呼ぶ', () => {
    const { s } = start(71);
    const sc = scene(s, { phase: 'break', solving: false });
    const inv = heroOptions(s, sc, 'npc_11_kisaragi' as CharId).find((o) => o.act === 'h.invite')!;
    expect(inv).toBeTruthy();
    const rep = npcReply('npc_11_kisaragi' as CharId, who(), sc, inv, 'p1');
    expect(rep.lines.map((l) => [l.key, l.act])).toEqual([['cin.pm.n.proveAsk', 'n.prove']]);
    expect(rep.effects.some((e) => e.t === 'dinner')).toBe(false);
    // もう誠意を見せた相手・同性からは、いつもどおり
    expect(npcReply('npc_11_kisaragi' as CharId, who({ proved: true }), sc, inv, 'p1').lines[0].key).not.toBe('cin.pm.n.proveAsk');
    expect(npcReply('npc_10_kujo' as CharId, who(), sc, inv, 'p1').lines[0].key).not.toBe('cin.pm.n.proveAsk');
    // 返事の選択肢：行く／やめる。行くと、受付へ（来る・来ない・鉢合わせのどれか）
    const fake = { pms: [{ id: 1, q: 0, stage: 1, phase: sc.phase, from: 'npc_11_kisaragi' as CharId, to: 'hero' as CharId, key: 'cin.pm.n.proveAsk', act: 'n.prove' }] };
    const opts = heroOptions(fake, sc, 'npc_11_kisaragi' as CharId);
    expect(opts.map((o) => o.act)).toEqual(['r.proveGo', 'r.proveNo']);
    const modes = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const r = npcReply('npc_11_kisaragi' as CharId, who({ admirer: 'npc_02_kanzaki' as CharId }), sc, opts[0], `g${i}`);
      const e = r.effects.find((x) => x.t === 'prove');
      expect(e).toBeTruthy();
      if (e?.t === 'prove') { modes.add(e.mode); if (e.mode === 'rival') expect(e.rival).toBe('npc_02_kanzaki'); }
    }
    expect([...modes].sort()).toEqual(['noshow', 'rival', 'show']);
  });

  it('夕食の約束をした相手は、誘いを必ず受ける', () => {
    const state = freshState(61);
    const id = P.find((x) => x !== 'hero')!;
    const r = rel(state, id, 'hero');
    r.like = -80; r.hostility = 80;
    state.flags[`mealPromise:${state.day}:${id}`] = true;
    for (let i = 0; i < 10; i++) expect(acceptsMeal(state, id)).toBe(true);
  });
});
