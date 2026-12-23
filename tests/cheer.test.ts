/**
 * 奈落マッチ速報の応援（core/cheer.ts）と、敗退者をめぐる当夜の出来事（core/prisonOut.ts）。2026-12-05 本人。
 */
import { describe, expect, it } from 'vitest';
import { heroCheer, heroCheers, jealousOf, joinCheer, npcFavorite, reactToCheer, seenCheers } from '../src/core/cheer';
import { answerMourn, boobyOf, cellReaction, consoler, lastReaction, memoryCircle, mournerTonight, outToday } from '../src/core/prisonOut';
import { addFriend, friendOf } from '../src/core/friendship';
import { aliveNpcs, rel } from '../src/core/state';
import type { GameState } from '../src/core/types';
import { NPC_BY_ID, type CharId, type NpcId } from '../src/data/characters';
import { tn } from '../src/npc/speech';
import { freshState } from './helpers';

/** 生活棟で奈落マッチ（4 人）を見ている日を作る */
function watchDay(seed = 3): { s: GameState; players: NpcId[]; watchers: NpcId[] } {
  const s = freshState(seed);
  const ids = aliveNpcs(s);
  const players = ids.slice(0, 4);
  const watchers = ids.slice(4);
  for (const p of players) s.actors[p].house = 'prison';
  for (const w of watchers) s.actors[w].house = 'living';
  s.actors.hero.house = 'living';
  s.phase = 'watch';
  s.broadcast = { day: s.day, match: 'p01', players: [...players], snaps: [], ranking: [...players], scores: {}, notes: [] };
  for (const w of watchers) {
    const a = s.actors[w];
    a.pos = { room: 'dining', x: 36, y: 7, dir: 'up' };
    a.goal = { kind: 'goto', room: 'dining', note: 'watching', until: 1e9 };
  }
  s.actors.hero.pos = { room: 'dining', x: 37, y: 8, dir: 'up' };
  return { s, players, watchers };
}

describe('応援：NPC の推し', () => {
  it('その日の間は同じ人を推す（出場者の中から、自分以外）', () => {
    const { s, players, watchers } = watchDay();
    for (const w of watchers) {
      const f = npcFavorite(s, w);
      expect(f === null || players.includes(f as NpcId)).toBe(true);
      expect(npcFavorite(s, w)).toBe(f);
    }
  });
  it('仲の良い出場者を推す（好意が大きく上なら）', () => {
    const { s, players, watchers } = watchDay(7);
    const w = watchers[0];
    rel(s, w, players[2]).like = 90;
    expect(npcFavorite(s, w)).toBe(players[2]);
  });
});

describe('応援：主人公の応援を見た人', () => {
  it('近くで見ていた人は覚えている。同じ推しの人は喜ぶ（1 日 1 度）', () => {
    const { s, players, watchers } = watchDay(5);
    const w = watchers[0];
    rel(s, w, players[1]).like = 95;
    expect(npcFavorite(s, w)).toBe(players[1]);
    const before = rel(s, w, 'hero').like;
    const r = heroCheers(s, players[1], watchers.map((id) => s.actors[id]));
    expect(heroCheer(s)).toBe(players[1]);
    expect(seenCheers(s, w)).toEqual([players[1]]);
    expect(r.find((x) => x.npc === w)?.kind).toBe('same');
    expect(rel(s, w, 'hero').like).toBe(before + 1);
    heroCheers(s, players[1], [s.actors[w]]);
    expect(rel(s, w, 'hero').like).toBe(before + 1);
    // 乗り換えも覚える（最新が最後）
    heroCheers(s, players[0], [s.actors[w]]);
    expect(seenCheers(s, w)).toEqual([players[1], players[0]]);
  });
  it('遠くにいる人は見ていない', () => {
    const { s, players, watchers } = watchDay(5);
    s.actors[watchers[0]].pos = { room: 'dining', x: 5, y: 15, dir: 'up' };
    heroCheers(s, players[0], [s.actors[watchers[0]]]);
    expect(seenCheers(s, watchers[0])).toEqual([]);
  });
});

describe('応援：「誰を応援してる？」の反応', () => {
  it('同じ推しは共感（少し上がる、12-23）、嫌っている相手は反感（下がる）', () => {
    const { s, players, watchers } = watchDay(9);
    const w = watchers[0];
    rel(s, w, players[0]).like = 95;
    rel(s, w, players[1]).hostility = 80;
    const f0 = friendOf(s, w);
    expect(reactToCheer(s, w, players[0], false)).toBe('same');
    const f1 = friendOf(s, w);
    expect(f1).toBeGreaterThan(f0);
    expect(f1).toBeLessThanOrEqual(f0 + 4); // 2026-12-23 本人：出来事でも 1〜2 ずつ動く（1 日 4 まで）
    const w2 = watchers[1];
    rel(s, w2, players[1]).hostility = 80;
    rel(s, w2, players[1]).like = -50;
    addFriend(s, 'hero', w2, 30);
    const g0 = friendOf(s, w2);
    expect(reactToCheer(s, w2, players[1], false)).toBe('rival');
    expect(friendOf(s, w2)).toBeLessThan(g0);
  });
  it('聞き返して合わせると、疑い深い人には見抜かれる', () => {
    const { s, players, watchers } = watchDay(9);
    const sus = watchers.find((id) => NPC_BY_ID[id].personality.suspicion >= 60);
    if (!sus) return;
    rel(s, sus, players[0]).like = 95;
    expect(reactToCheer(s, sus, players[0], true)).toBe('pander');
  });
  it('色恋の妬き：ロザリーは主人公（男性）が女性の出場者を推すと妬く。エミリーは妬かない', () => {
    const s = freshState(4);
    s.phase = 'watch';
    const f = aliveNpcs(s).find((id) => id !== 'npc_11_kisaragi' && id !== 'npc_09_asahina' && NPC_BY_ID[id].gender === 'f') as CharId;
    s.broadcast = { day: s.day, match: 'p01', players: [f], snaps: [], ranking: [f], scores: {}, notes: [] };
    s.friend = { ...(s.friend ?? {}), npc_11_kisaragi: 60, npc_09_asahina: 80 };
    s.flags[`cheerNpc:${s.day}:npc_11_kisaragi`] = '-';
    expect(jealousOf(s, 'npc_11_kisaragi', f)).toBe(true);
    expect(jealousOf(s, 'npc_09_asahina', f)).toBe(false);
  });
  it('男性の色恋（12-05 本人）：女性主人公が男性の出場者を推すと、リチャード（35）・ダニー（40）・マイク（45）は妬く。レオン・アルバートは妬かない', () => {
    const s = freshState(4);
    s.phase = 'watch';
    s.hero.gender = 'f';
    const m = aliveNpcs(s).find((id) => !['npc_04_mido', 'npc_07_tachibana', 'npc_06_kiryu', 'npc_02_kanzaki', 'npc_12_kuze'].includes(id) && NPC_BY_ID[id].gender === 'm') as CharId;
    s.broadcast = { day: s.day, match: 'p01', players: [m], snaps: [], ranking: [m], scores: {}, notes: [] };
    for (const id of ['npc_04_mido', 'npc_07_tachibana', 'npc_06_kiryu', 'npc_02_kanzaki', 'npc_12_kuze']) s.flags[`cheerNpc:${s.day}:${id}`] = '-';
    s.friend = { ...(s.friend ?? {}), npc_04_mido: 37, npc_07_tachibana: 37, npc_06_kiryu: 42, npc_02_kanzaki: 90, npc_12_kuze: 90 };
    expect(jealousOf(s, 'npc_04_mido', m)).toBe(true);
    expect(jealousOf(s, 'npc_07_tachibana', m)).toBe(false);
    expect(jealousOf(s, 'npc_06_kiryu', m)).toBe(false);
    s.friend = { ...s.friend, npc_07_tachibana: 41, npc_06_kiryu: 46 };
    expect(jealousOf(s, 'npc_07_tachibana', m)).toBe(true);
    expect(jealousOf(s, 'npc_06_kiryu', m)).toBe(true);
    expect(jealousOf(s, 'npc_02_kanzaki', m)).toBe(false);
    expect(jealousOf(s, 'npc_12_kuze', m)).toBe(false);
    s.hero.gender = 'm';
    expect(jealousOf(s, 'npc_04_mido', m)).toBe(false);
  });
  it('決めていない時に乗ると、相手の推しが主人公の応援になる', () => {
    const { s, players, watchers } = watchDay(2);
    joinCheer(s, watchers[0], players[3]);
    expect(heroCheer(s)).toBe(players[3]);
  });
  it('台詞は人ごとに違い、差し込みが残らない', () => {
    const lines = new Set<string>();
    for (const id of ['npc_02_kanzaki', 'npc_07_tachibana', 'npc_11_kisaragi', 'npc_15_helena']) {
      const v = tn('bcc.other', id, { x: 'ダニー', fav: 'ココ' });
      expect(v).not.toMatch(/\{/);
      lines.add(v);
    }
    expect(lines.size).toBe(4);
  });
});

describe('敗退者の当夜の出来事', () => {
  function outDay(seed = 6) {
    const d = watchDay(seed);
    const out = d.players[3];
    d.s.actors[out].alive = false;
    d.s.actors[out].eliminatedDay = d.s.day;
    d.s.today.prisonRanking = [...d.players];
    d.s.phase = 'night';
    return { ...d, out };
  }
  it('敗退者がいない日（救われた日）は何も起きない', () => {
    const { s } = watchDay();
    expect(outToday(s)).toBeNull();
  });
  it('1. 最下位を推していた人・仲の良かった人・嫌っていた人の一言', () => {
    const { s, players, watchers } = watchDay(8);
    const last = players[3];
    rel(s, watchers[0], last).like = 95;
    expect(lastReaction(s, watchers[0], last)).toBe(npcFavorite(s, watchers[0]) === last ? 'favLast' : 'sadLast');
    rel(s, watchers[1], last).like = -60;
    rel(s, watchers[1], last).hostility = 70;
    expect(lastReaction(s, watchers[1], last)).toBe('reliefLast');
  });
  it('2. 応援していた人が負けた：知っている人のうち一番仲の良い人が来る。知らなければ来ない', () => {
    const { s, out, watchers } = outDay();
    s.flags[`cheer:${s.day}:hero`] = out;
    expect(consoler(s, out)).toBeNull();
    s.flags[`cheerSeen:${s.day}:${watchers[0]}`] = out;
    s.flags[`cheerSeen:${s.day}:${watchers[1]}`] = out;
    s.friend = { ...(s.friend ?? {}), [watchers[0]]: 20, [watchers[1]]: 70 };
    expect(consoler(s, out)).toEqual({ npc: watchers[1], band: 'Hi' });
  });
  it('3. 落ち込む人：慰めは友好度が低いと届かない', () => {
    const { s, out, watchers } = outDay();
    rel(s, watchers[2], out).like = 80;
    expect(mournerTonight(s, out, null)).toBe(watchers[2]);
    expect(mournerTonight(s, out, watchers[2])).not.toBe(watchers[2]);
    s.friend = { ...(s.friend ?? {}), [watchers[2]]: 10 };
    expect(answerMourn(s, watchers[2], 'comfort')).toBe('leaveMe');
    s.friend = { ...(s.friend ?? {}), [watchers[2]]: 50 };
    expect(answerMourn(s, watchers[2], 'comfort')).toBe('comforted');
  });
  it('4. 思い出話は好きだった人が 2 人以上の時だけ', () => {
    const { s, out, watchers } = outDay();
    for (const w of watchers) rel(s, w, out).like = 0;
    rel(s, watchers[0], out).like = 50;
    expect(memoryCircle(s, out)).toEqual([]);
    rel(s, watchers[1], out).like = 40;
    expect(memoryCircle(s, out)).toEqual([watchers[0], watchers[1]]);
  });
  it('5・6. 奈落棟：すぐ上の人、主人公がすぐ上なら同じ牢の人の反応', () => {
    const { s, players, out } = outDay();
    s.actors.hero.house = 'prison';
    expect(boobyOf(s, out)?.npc).toBe(players[2]);
    s.today.prisonRanking = [players[0], players[1], 'hero', out];
    expect(boobyOf(s, out)?.npc).toBe('hero');
    s.friend = { ...(s.friend ?? {}), [players[0]]: 70, [players[1]]: 10, [players[2]]: 30 };
    expect(cellReaction(s)).toEqual({ npc: players[0], kind: 'saved' });
    s.friend = { ...(s.friend ?? {}), [players[0]]: 30 };
    expect(cellReaction(s)).toEqual({ npc: players[1], kind: 'next' });
  });
});
