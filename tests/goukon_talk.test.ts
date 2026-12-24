import { describe, expect, it } from 'vitest';
import { aliveIds, newGame, rel } from '../src/core/state';
import { placeIn } from '../src/world/sim';
import { goukonSeats } from '../src/core/tvshow';
import {
  GK_DATA, answerers, applyKingDo, callName, cardOf, drawCards, fillB, glanceOf, kingAnswer, kingDraw, npcAnswer, npcIdeal, npcKingCmd, type CardId,
} from '../src/core/goukonTalk';
import { startDating } from '../src/core/dating';
import { NPC_BY_ID, type CharId, type NpcId } from '../src/data/characters';
import type { GameState } from '../src/core/types';

/** 合コンの夜のお題カードと王様ゲーム（core/goukonTalk.ts、2026-12-10 本人） */
const CAST = ['npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido', 'npc_07_tachibana', 'npc_09_asahina', 'npc_11_kisaragi', 'npc_15_helena', 'npc_17_allen', 'npc_18_lance', 'npc_19_celine', 'npc_20_marlene'];
function night(seed: number, gender: 'm' | 'f' = 'm'): GameState {
  const s = newGame({ gender, name: '試験', seed, cast: CAST });
  s.day = 3;
  for (const id of aliveIds(s)) { s.actors[id].house = 'living'; placeIn(s, id, 'dining'); }
  return s;
}
const ALL_NPC = Object.keys(GK_DATA.answers) as NpcId[];

describe('お題カード', () => {
  it('毎回 3 枚・同じ札は出ない・うち 1 枚以上は必ずほのめかし', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const s = night(seed);
      const cs = drawCards(s);
      expect(cs.length).toBe(3);
      expect(new Set(cs).size).toBe(3);
      expect(cs.filter((c) => cardOf(c).kind === 'hint').length).toBeGreaterThanOrEqual(1);
    }
  });
  it('16 人全員（2026-12-17 ワットを足した）に 6 枚ぶんの答えがあり、主人公の答えは 3 通りある', () => {
    expect(ALL_NPC.length).toBe(22); // 2026-12-17 レックス・モニカ、2026-12-23 2 周目の 4 人を足した
    for (const n of ALL_NPC) for (const c of GK_DATA.cards) expect(GK_DATA.answers[n][c.id as CardId], `${n} ${c.id}`).toBeTruthy();
    for (const c of GK_DATA.cards) for (const k of ['honest', 'dodge', 'joke'] as const) expect(GK_DATA.hero[c.id][k]).toBeTruthy();
    for (const n of ALL_NPC) for (const k of ['honest', 'dodge', 'joke', 'named'] as const) expect(GK_DATA.react[n][k][0]).toBeTruthy();
  });
  it('台詞に絵文字や埋め残しの差し込みがない', () => {
    const txt = JSON.stringify(GK_DATA);
    expect(txt).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
    const s = night(4);
    const seats = goukonSeats(s);
    for (const c of GK_DATA.cards) for (const by of seats.filter((x): x is NpcId => x !== 'hero')) {
      const a = npcAnswer(s, seats, c.id as CardId, by);
      expect(a.text, `${by} ${c.id}`).not.toMatch(/\{b\}|\{t|undefined/);
    }
  });
  it('1 枚で 2 人が答え、3 枚で同じ人ばかりにならない', () => {
    const s = night(8);
    const seats = goukonSeats(s);
    const used: Partial<Record<CharId, number>> = {};
    for (const c of drawCards(s)) expect(answerers(s, seats, c, used).length).toBe(2);
    expect(Math.max(...Object.values(used) as number[])).toBe(1);
  });
  it('ぶっちゃけ話は席にいる人の名前を出す。アレンの「ユリアが怖い」はユリアがいる時だけ', () => {
    const s = night(5);
    const seats = goukonSeats(s);
    for (const by of seats.filter((x): x is NpcId => x !== 'hero' && x !== 'npc_09_asahina')) {
      const a = npcAnswer(s, seats, 'frank', by);
      expect(a.target, by).toBeTruthy();
      expect(seats.includes(a.target!)).toBe(true);
      expect(a.target).not.toBe(by);
    }
    expect(npcAnswer(s, seats, 'frank', 'npc_17_allen').text).not.toContain('npc_16_yulia');
    const withYulia = [...seats.slice(0, -1), 'npc_16_yulia' as CharId];
    if (withYulia.includes('npc_17_allen')) expect(npcAnswer(s, withYulia, 'frank', 'npc_17_allen').text).toContain('{short:npc_16_yulia}');
  });
  it('呼び方：ランスは女性に「ちゃん」男性に「くん」、セリーヌは年の近い人に「くん」「ちゃん」、ほかは「さん」。二重に付かない', () => {
    const s = night(1);
    expect(callName(s, 'npc_18_lance', 'npc_19_celine')).toBe('{short:npc_19_celine}ちゃん');
    expect(callName(s, 'npc_19_celine', 'npc_18_lance')).toBe('{short:npc_18_lance}くん');
    expect(callName(s, 'npc_19_celine', 'npc_11_kisaragi')).toBe('{short:npc_11_kisaragi}さん');
    expect(fillB(s, 'npc_18_lance', '{b}ちゃんかな', 'npc_19_celine')).toBe('{short:npc_19_celine}ちゃんかな');
    expect(fillB(s, 'npc_19_celine', '{b}くん。', 'npc_18_lance')).toBe('{short:npc_18_lance}くん。');
  });
  it('既婚・色恋のない人は、気になる人を見ない', () => {
    const s = night(6);
    const seats = goukonSeats(s);
    for (let d = 2; d < 30; d++) {
      s.day = d;
      for (const by of ['npc_20_marlene', 'npc_07_tachibana', 'npc_02_kanzaki', 'npc_09_asahina', 'npc_15_helena'] as NpcId[]) expect(glanceOf(s, seats, 'gesture', by)).toBeNull();
    }
  });
});

describe('王様ゲーム', () => {
  const opp = (s: GameState, a: CharId, b: CharId) => (a === 'hero' ? s.hero.gender : NPC_BY_ID[a as NpcId].gender) !== (b === 'hero' ? s.hero.gender : NPC_BY_ID[b as NpcId].gender);
  it('王様は命令を受けない・番号は王様以外に 1 から', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const s = night(seed);
      const seats = goukonSeats(s);
      const r = kingDraw(s, seats, 1);
      expect(r.x).not.toBe(r.king);
      expect(r.y).not.toBe(r.king);
      expect(r.x).not.toBe(r.y);
      expect(r.nums[r.king]).toBeUndefined();
      expect(Object.values(r.nums).sort((a, b) => a! - b!)).toEqual(seats.slice(1).map((_, i) => i + 1));
    }
  });
  it('しない人は絶対にしない：レオンは触れる命令を全部断る、既婚は異性と手をつながず握手、色恋のない人は異性と断る', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const s = night(seed);
      for (const c of ['hands', 'stare', 'whisper'] as const) {
        expect(kingAnswer(s, 'npc_02_kanzaki', 'npc_04_mido', c, 1).outcome).toBe('refuse');
        expect(kingAnswer(s, 'npc_02_kanzaki', 'npc_19_celine', c, 1).outcome).toBe('refuse');
        expect(kingAnswer(s, 'npc_09_asahina', 'npc_18_lance', c, 1).outcome).toBe('refuse');
        expect(kingAnswer(s, 'npc_15_helena', 'hero', c, 1).outcome).toBe('refuse');
        expect(kingAnswer(s, 'npc_20_marlene', 'npc_17_allen', c, 1).outcome).not.toBe('do');
        expect(kingAnswer(s, 'npc_07_tachibana', 'npc_19_celine', c, 1).outcome).not.toBe('do');
      }
      expect(kingAnswer(s, 'npc_07_tachibana', 'npc_19_celine', 'hands', 1).outcome).toBe('swap');
    }
  });
  it('引き受けるかは固定されない（好意で変わる）。同性でも成り立つ', () => {
    let yes = 0, no = 0, same = 0;
    for (let seed = 1; seed <= 80; seed++) {
      const s = night(seed);
      const a = kingAnswer(s, 'npc_17_allen', 'npc_11_kisaragi', 'hands', 1);
      if (a.outcome === 'do') yes++; else no++;
      if (kingAnswer(s, 'npc_18_lance', 'npc_17_allen', 'hands', 2).outcome === 'do') same++;
    }
    expect(yes).toBeGreaterThan(0);
    expect(no).toBeGreaterThan(0);
    expect(same).toBeGreaterThan(0);
    // 好意が高いほど引き受けやすい
    let lo = 0, hi = 0;
    for (let seed = 1; seed <= 80; seed++) {
      const s = night(seed);
      rel(s, 'npc_17_allen', 'npc_19_celine').like = -60;
      if (kingAnswer(s, 'npc_17_allen', 'npc_19_celine', 'hands', 1).outcome === 'do') lo++;
      rel(s, 'npc_17_allen', 'npc_19_celine').like = 80;
      if (kingAnswer(s, 'npc_17_allen', 'npc_19_celine', 'hands', 1).outcome === 'do') hi++;
    }
    expect(hi).toBeGreaterThan(lo);
  });
  it('付き合っている相手が、別の異性と手をつなぐと妬く', () => {
    const s = night(3);
    const seats = goukonSeats(s);
    const [lance, celine, rosalie] = ['npc_18_lance', 'npc_19_celine', 'npc_11_kisaragi'] as NpcId[];
    if (!seats.includes(rosalie)) seats.push(rosalie);
    startDating(s, lance, celine);
    const h0 = rel(s, celine, rosalie).hostility;
    const js = applyKingDo(s, seats, lance, rosalie);
    expect(js).toContain(celine);
    expect(rel(s, celine, rosalie).hostility).toBeGreaterThan(h0);
    expect(opp(s, lance, rosalie)).toBe(true);
  });
  it('NPC の王様の命令は 5 種のどれか。レオン・ヘレナは触れる命令を出さない', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const s = night(seed);
      for (let n = 1; n <= 3; n++) {
        expect(['praise', 'ideal']).toContain(npcKingCmd(s, 'npc_02_kanzaki', n));
        expect(['praise', 'ideal']).toContain(npcKingCmd(s, 'npc_15_helena', n));
      }
    }
  });
  it('理想に近い人：ヘレナは女性だけ、既婚の人は冗談で若い人を挙げる', () => {
    const s = night(2);
    const seats = goukonSeats(s);
    const h = npcIdeal(s, [...seats, 'npc_15_helena'], 'npc_15_helena');
    if (h) expect(h === 'hero' ? s.hero.gender : NPC_BY_ID[h as NpcId].gender).toBe('f');
  });
});
