/**
 * 友好度・真同盟（本人承認の仕様 2026-11-30）の受入確認のうち、自動で確かめられるもの。
 */
import { describe, expect, it } from 'vitest';
import { addFriend, friendRate, bandOf, canTrueAlly, daily, drainFriendUnlocks, formTrueAlliance, FRIEND, friendOf, initFriendship, isTrueAlly, stageRate } from '../src/core/friendship';
import { addInfo, adjustRel, learn, rngOf } from '../src/core/state';
import { buildCtx, newSlot } from '../src/core/runner';
import { ALL_IDS, NPC_IDS } from '../src/data/characters';
import { CG, type CgState } from '../src/matches/cg';
import { commit, evaluate, recordBetrayal, willPay } from '../src/npc/negotiation';
import { aboutTarget } from '../src/npc/social';
import { joinAlliance } from '../src/core/bonds';
import { loadGame, saveGame, setStorage, validate } from '../src/save/save';
import { freshState } from './helpers';

const K = 'npc_02_kanzaki';
const M = 'npc_04_mido';
/** 裏の性格で倍率のかかった増減（friendRate。2026-11-30） */
const scaled = (key: string, d: number) => Math.round(d * friendRate(K, key, d)) || Math.sign(d);

function memStore() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}

describe('友好度', () => {
  it('裏の性格で深まり方が違う：情が深く疑わない人は話で早く、疑い深い人は話で遅く行動で深まる。0 にはならない', () => {
    const E = 'npc_09_asahina';
    expect(friendRate(E, 'talk:d1', 2)).toBeGreaterThan(1.2);
    expect(friendRate(K, 'talk:d1', 2)).toBeLessThan(0.85);
    expect(friendRate(K, 'talk:d1', 2)).toBeGreaterThan(0.5);
    expect(friendRate(K, 'kept:x', 6)).toBeGreaterThan(friendRate(K, 'talk:d1', 2));
    expect(friendRate(K, 'asm:d1', 5)).toBe(1);
    const s = freshState(9);
    s.friend![K] = 50;
    addFriend(s, 'hero', K, 1, 'talk:d1');
    expect(friendOf(s, K)).toBe(51);
  });

  it('新しい大会では全員 0〜99 で始まり、100 には届かない。範囲外へ出ない', () => {
    const s = freshState(1);
    for (const id of NPC_IDS) {
      const v = friendOf(s, id);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(100);
    }
    addFriend(s, 'hero', K, 500);
    expect(friendOf(s, K)).toBe(100);
    addFriend(s, 'hero', K, -900);
    expect(friendOf(s, K)).toBe(0);
  });

  it('帯の境目：39 / 40 / 69 / 70 / 99 / 100', () => {
    expect([39, 40, 69, 70, 99, 100].map(bandOf)).toEqual([0, 1, 1, 2, 2, 3]);
  });

  it('同じ出来事（同じ鍵）では 1 回しか動かない。雑談の繰り返しで稼げない', () => {
    const s = freshState(2);
    const v0 = friendOf(s, K);
    for (let i = 0; i < 10; i++) addFriend(s, 'hero', K, FRIEND.gain.talk, daily(s, 'talk'));
    expect(friendOf(s, K)).toBe(v0 + scaled('talk', FRIEND.gain.talk));
    s.day = 2;
    addFriend(s, 'hero', K, FRIEND.gain.talk, daily(s, 'talk'));
    expect(friendOf(s, K)).toBe(v0 + scaled('talk', FRIEND.gain.talk) * 2);
  });

  it('ピースを渡しても友好度は動かない。裏切りで下がる（同じ件は 1 回）', () => {
    const s = freshState(3);
    s.actors.hero.pieces = 10;
    s.friend![K] = 50;
    const v0 = friendOf(s, K);
    commit(s, { kind: 'gift', from: 'hero', to: K, payNow: 3, payOnSuccess: 0, untilDay: 1 });
    expect(friendOf(s, K)).toBe(v0);
    recordBetrayal(s, K, 'hero', ['hero'], 'x');
    expect(friendOf(s, K)).toBe(v0 + scaled('betray', FRIEND.gain.betrayal));
  });

  it('相手の知らない情報を教えると少し上がる（タダでも売っても同じ。同じ話は 1 回、価値 0 は数えない）', () => {
    const s = freshState(3);
    const mk = (id: string, value: number) => { s.infos[id] = { id, kind: 'rumor', text: id, truth: true, about: ['npc_04_mido'], source: 'hero', value, tags: [] } as never; s.actors.hero.knows[id] = { conf: 1, from: 'self', day: 1 } as never; };
    mk('i1', 2); mk('i2', 2); mk('i0', 0);
    s.actors[K].pieces = 10;
    const v0 = friendOf(s, K);
    commit(s, { kind: 'info_sell', from: 'hero', to: K, payNow: 0, payOnSuccess: 0, infoId: 'i1', untilDay: 1 });
    expect(friendOf(s, K)).toBe(v0 + scaled('info', FRIEND.gain.infoFree));
    commit(s, { kind: 'info_sell', from: 'hero', to: K, payNow: -1, payOnSuccess: 0, infoId: 'i2', untilDay: 1 });
    expect(friendOf(s, K)).toBe(v0 + scaled('info', FRIEND.gain.infoFree) + scaled('info', FRIEND.gain.infoSold));
    commit(s, { kind: 'info_sell', from: 'hero', to: K, payNow: 0, payOnSuccess: 0, infoId: 'i0', untilDay: 1 });
    expect(friendOf(s, K)).toBe(v0 + scaled('info', FRIEND.gain.infoFree) + scaled('info', FRIEND.gain.infoSold));
  });

  it('主人公と組んだ同盟で、仲間との友好度が上がる（同じ同盟で 1 回）', () => {
    const s = freshState(4);
    const v0 = friendOf(s, K);
    joinAlliance(s, 'hero', K);
    joinAlliance(s, 'hero', K);
    expect(friendOf(s, K)).toBe(v0 + scaled('ally', FRIEND.gain.alliance));
  });

  it('40・70・100 をまたいだ時だけ、コマンドが増えた知らせが出る', () => {
    const s = freshState(5);
    drainFriendUnlocks();
    s.friend![K] = 38;
    addFriend(s, 'hero', K, 3);
    addFriend(s, 'hero', K, 3);
    const got = drainFriendUnlocks();
    expect(got.length).toBe(1);
    expect(got[0].unlocked).toEqual(['pieces']);
  });

  it('旧セーブ（友好度の無いセーブ）は、今までの関係から作る。全員同じ値にしない。借りや同盟は残る', () => {
    const s = freshState(6);
    adjustRel(s, K, 'hero', { like: 50, trust: 30 });
    adjustRel(s, M, 'hero', { hostility: 40 });
    joinAlliance(s, 'hero', K);
    s.deals.push({ id: 'loan1', day: 1, from: 'hero', to: M, kind: 'loan', payNow: -2, payOnSuccess: 2, untilDay: 2, status: 'active', witnesses: [], createdAt: 0 });
    delete s.friend;
    delete s.trueAllies;
    setStorage(memStore());
    saveGame(s);
    const back = loadGame()!.state;
    expect(back.friend).toBeDefined();
    expect(friendOf(back, K)).toBeGreaterThan(friendOf(back, M));
    expect(new Set(NPC_IDS.map((id) => friendOf(back, id))).size).toBeGreaterThan(1);
    expect(back.deals.find((d) => d.id === 'loan1')?.status).toBe('active');
    expect(back.alliances?.[0]?.members).toContain(K);
    expect(isTrueAlly(back, K)).toBe(false);
  });
});

describe('真同盟', () => {
  it('99 では結べず、100 で選べる。100 になっただけでは結ばれない', () => {
    const s = freshState(7);
    s.friend![K] = 99;
    expect(canTrueAlly(s, K)).toBe(false);
    expect(formTrueAlliance(s, K)).toBe(false);
    addFriend(s, 'hero', K, 1);
    expect(canTrueAlly(s, K)).toBe(true);
    expect(isTrueAlly(s, K)).toBe(false);
    expect(formTrueAlliance(s, K)).toBe(true);
    expect(isTrueAlly(s, K)).toBe(true);
    expect(canTrueAlly(s, K)).toBe(false);
  });

  it('結んだ後は、セーブして戻しても、日付が変わっても続き、友好度は 100 のまま（黙って解けない）', () => {
    const s = freshState(8);
    s.friend![K] = 100;
    formTrueAlliance(s, K);
    recordBetrayal(s, 'hero', K, [K], 'x');
    expect(friendOf(s, K)).toBe(100);
    s.day = 2;
    setStorage(memStore());
    saveGame(s);
    const back = loadGame()!.state;
    expect(isTrueAlly(back, K)).toBe(true);
    expect(friendOf(back, K)).toBe(100);
    initFriendship(back);
    expect(isTrueAlly(back, K)).toBe(true);
  });

  it('真同盟の相手は、後払いを払えるなら必ず払い、主人公を裏切る引き抜きを受けない', () => {
    const s = freshState(9);
    s.friend![K] = 100;
    formTrueAlliance(s, K);
    s.actors[K].pieces = 5;
    expect(willPay(s, K, 'hero', 5)).toBe(true);
    s.deals.push({ id: 'al', day: 1, from: K, to: 'hero', kind: 'alliance', payNow: 0, payOnSuccess: 0, untilDay: 3, status: 'active', witnesses: [], createdAt: 0 });
    s.actors[M].pieces = 12;
    const v = evaluate(s, { kind: 'poach', from: M, to: K, target: 'hero', payNow: 10, payOnSuccess: 0, untilDay: 1 });
    expect(v.accept).toBe(false);
  });

  it('真同盟の相手は作り話をしない。知っていて言えない時は「知らない」と偽らず、言えないと答える', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = freshState(seed);
      s.friend![K] = 100;
      formTrueAlliance(s, K);
      const ans = aboutTarget(s, K, 'hero', M, rngOf(s));
      expect(ans.fabricated ?? false).toBe(false);
      expect(ans.kind).toBe('none');
      // K と M の同盟の話（自分の同盟は明かさない）を知っている
      const i = addInfo(s, { kind: 'fact', text: 'K と M は同盟', truth: true, about: [K, M], source: K, value: 2, tags: ['alliance'] });
      learn(s, K, i.id, 'self', 1);
      expect(aboutTarget(s, K, 'hero', M, rngOf(s)).kind).toBe('secret');
    }
  });

  it('クラウン・ゲート：真同盟の相手は、聞かれたら本心の門を答え、約束した門を選ぶ', () => {
    let kept = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const state = freshState(seed);
      const b = NPC_IDS[seed % NPC_IDS.length];
      state.friend![b] = 100;
      formTrueAlliance(state, b);
      const slot = newSlot(state, 'cg', ALL_IDS, 'free');
      const s = slot.state as CgState;
      for (const p of s.players) CG.submit(s, p, { t: 'ready' });
      // 本人にとって割に合わない門（白）を約束させる
      CG.submit(s, 'hero', { t: 'offer', kind: 'propose', to: [b], terms: { hero: 'red', [b]: 'white' } });
      CG.submit(s, b, { t: 'reply', offer: s.offers[0].id, yes: true });
      const mv = CG.ai(CG.view(s, b), buildCtx(state, b, 'cg', rngOf(state)));
      const gate = mv.t === 'final' || mv.t === 'plan' ? mv.gate : mv.t === 'pick' ? mv.gate : null;
      if (gate === 'white') kept++;
    }
    expect(kept).toBe(12);
  });
});

describe('尊敬と雑談の質問', () => {
  it('パズルの順位：1 位は全員から友好度 +5・尊敬が上がる。最下位に近いと尊敬が下がる', async () => {
    const { rankToRespect, respectOf } = await import('../src/core/friendship');
    const s = freshState(11);
    const before = Object.fromEntries(NPC_IDS.map((id) => [id, [friendOf(s, id), respectOf(s, id)]]));
    rankToRespect(s, ['hero', ...NPC_IDS], 'asm');
    rankToRespect(s, ['hero', ...NPC_IDS], 'asm');
    for (const id of NPC_IDS) {
      expect(friendOf(s, id)).toBe(before[id][0] + 5);
      expect(respectOf(s, id)).toBe(before[id][1] + 15);
    }
    const s2 = freshState(12);
    const r0 = respectOf(s2, K);
    rankToRespect(s2, [...NPC_IDS, 'hero'], 'asm');
    expect(respectOf(s2, K)).toBe(r0 - 3);
  });

  it('質問は DAY n までに 1 人 n 問、1 日 1 問。同じ質問は二度出ない', async () => {
    const { nextQuestion, answerQuestion } = await import('../src/core/chatq');
    const s = freshState(13);
    const q1 = nextQuestion(s, K)!;
    expect(q1).toBeTruthy();
    answerQuestion(s, K, q1.id, 0);
    expect(nextQuestion(s, K)).toBeNull();
    s.day = 2;
    const q2 = nextQuestion(s, K)!;
    expect(q2.id).not.toBe(q1.id);
    answerQuestion(s, K, q2.id, 1);
    expect(nextQuestion(s, K)).toBeNull();
    s.day = 3;
    expect(nextQuestion(s, K)).toBeTruthy();
  });

  it('答えの受け止めは性格で決まり、友好度の動きは小さい（-2〜+3）', async () => {
    const { answerQuestion, CHAT_QUESTIONS } = await import('../src/core/chatq');
    const s = freshState(14);
    const v0 = friendOf(s, K);
    answerQuestion(s, K, CHAT_QUESTIONS[0].id, 0);
    const d = friendOf(s, K) - v0;
    expect(d).toBeGreaterThanOrEqual(-2);
    expect(d).toBeLessThanOrEqual(3);
  });
});

describe('仲の段階で効くものが変わる（本人の決定 2026-12-02。1 日の上限は無い）', () => {
  const N = 'npc_03_kurose' as const;
  const at = (v: number) => { const s = freshState(5); (s.friend ??= {})[N] = v; return s; };
  it('40 未満は会話も全部効く。40 から会話は半分。70 からは会話と差し入れでは上がらない', () => {
    expect(stageRate(39, 'talk:d1')).toBe(1);
    expect(stageRate(40, 'pair:d1')).toBe(0.5);
    expect(stageRate(69, 'lifeGift:d1')).toBe(1);
    expect(stageRate(70, 'chatq:q1')).toBe(0);
    expect(stageRate(70, 'lifeGift:d1')).toBe(0);
    const lo = at(20), mid = at(50), hi = at(80);
    const a = addFriend(lo, 'hero', N, FRIEND.gain.pair, 'pair:d1');
    const b = addFriend(mid, 'hero', N, FRIEND.gain.pair, 'pair:d1');
    expect(a).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(0);
    expect(addFriend(hi, 'hero', N, FRIEND.gain.pair, 'pair:d1')).toBe(0);
    // 効かなかった出来事は使い切らない（下がった後に、もう一度効く）
    hi.friend![N] = 30;
    expect(addFriend(hi, 'hero', N, FRIEND.gain.pair, 'pair:d1')).toBeGreaterThan(0);
  });
  it('70 からでも、行動（約束を守る・同盟・返済・救い）は効く。下がる分は段階に関係ない', () => {
    const s = at(80);
    expect(addFriend(s, 'hero', N, FRIEND.gain.kept, 'kept:x')).toBeGreaterThan(0);
    expect(addFriend(s, 'hero', N, FRIEND.gain.alliance, 'ally:x')).toBeGreaterThan(0);
    expect(addFriend(s, 'hero', N, -4, 'chatq:bad')).toBeLessThan(0);
  });
  it('1 日で 15 より多く上がる（日の上限は無い）', () => {
    const s = at(20);
    let n = 0;
    for (let i = 0; i < 5; i++) n += addFriend(s, 'hero', N, FRIEND.gain.kept, `kept:${i}`);
    expect(n).toBeGreaterThan(15);
  });
});
