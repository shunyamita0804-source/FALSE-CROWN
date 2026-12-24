/**
 * 友好度・真同盟（本人承認の仕様 2026-11-30）の受入確認のうち、自動で確かめられるもの。
 */
import { describe, expect, it } from 'vitest';
import { addFriend, friendRate, bandOf, canTrueAlly, daily, drainFriendMoods, drainFriendUnlocks, formTrueAlliance, FRIEND, friendNeed, friendOf, initFriendship, isTrueAlly, keptTrust, pieceGiftGain, rankToRespect, RESPECT, respectAccepts, respectNeed, respectOf, respectReady, trustGain } from '../src/core/friendship';
import { addInfo, adjustRel, learn, newGame, rel, rngOf } from '../src/core/state';
import { buildCtx, newSlot } from '../src/core/runner';
import { ALL_IDS, NPC_IDS, POOL_IDS, twinOf } from '../src/data/characters';
import { CG, type CgState } from '../src/matches/cg';
import { commit, evaluate, recordBetrayal, willPay } from '../src/npc/negotiation';
import { aboutTarget } from '../src/npc/social';
import { allianceVerdict, joinAlliance } from '../src/core/bonds';
import { loadGame, saveGame, setStorage, validate } from '../src/save/save';
import { freshState } from './helpers';

const K = 'npc_02_kanzaki';
const M = 'npc_04_mido';

function memStore() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}

describe('友好度', () => {
  it('出来事では 1 回 2 まで・1 日 4 まで上がり、使い切った後は相手の様子の一言が出る（1 人 1 日 1 回）。下がる方も動く（2026-12-23 本人）', () => {
    const s = freshState(9);
    s.friend![K] = 30;
    drainFriendMoods();
    let sum = 0;
    for (let i = 0; i < 6; i++) { const d = addFriend(s, 'hero', K, 6, `talk:d${i}`); expect(d).toBeLessThanOrEqual(FRIEND.event.max); sum += d; }
    expect(sum).toBe(FRIEND.event.dayMax);
    expect(addFriend(s, 'hero', K, 6, 'night:x')).toBe(0);
    expect(friendOf(s, K)).toBe(30 + FRIEND.event.dayMax);
    expect(drainFriendMoods()).toEqual([K]);
    const down = addFriend(s, 'hero', K, -4, 'chatq:bad');
    expect(down).toBeLessThan(0);
    expect(down).toBeGreaterThanOrEqual(FRIEND.event.min);
    s.day += 1;
    expect(addFriend(s, 'hero', K, 6, 'talk:next')).toBeGreaterThan(0);
    expect(friendRate(K, 'kept:x', -6)).toBeGreaterThan(0.8);
  });

  it('救いの鍵・メダルで買った品・メダル・信用度は、出来事の上限に入らない。性格では変えない', () => {
    const s = freshState(9);
    expect(addFriend(s, 'hero', K, 8, 'lifeGift:d1')).toBe(8);
    expect(addFriend(s, 'hero', K, 4, 'pieceGift:d1')).toBe(4);
    expect(addFriend(s, 'hero', K, 20, 'rescue:1:hero')).toBe(20);
    expect(addFriend(s, 'hero', K, 3, 'trust:cin:d1')).toBe(3);
    expect(addFriend(s, 'hero', K, 3, 'trust:cin:d1')).toBe(0);
  });

  it('新しい大会では全員 0 で始まる（アセンブルパズルの順位でも動かない）', () => {
    const s = freshState(1);
    for (const id of NPC_IDS) expect(friendOf(s, id)).toBe(0);
  });

  it('範囲外へ出ない', () => {
    const s = freshState(1);
    addFriend(s, 'hero', K, 500);
    expect(friendOf(s, K)).toBe(100);
    addFriend(s, 'hero', K, -900);
    expect(friendOf(s, K)).toBe(0);
  });

  it('帯の境目（距離感の段）：19 / 20 / 49 / 50 / 99 / 100', () => {
    expect([19, 20, 49, 50, 99, 100].map(bandOf)).toEqual([0, 1, 1, 2, 2, 3]);
  });

  it('同じ出来事（同じ鍵）では 1 回しか動かない', () => {
    const s = freshState(2);
    for (let i = 0; i < 10; i++) addFriend(s, 'hero', K, 8, daily(s, 'lifeGift'));
    expect(friendOf(s, K)).toBe(8);
    s.day = 2;
    addFriend(s, 'hero', K, 8, daily(s, 'lifeGift'));
    expect(friendOf(s, K)).toBe(16);
  });

  it('メダルを渡すと上がる（1・2・3 個で +4・+7・+9、手持ちの少ない相手には 1.5 倍、1 人 1 日 1 回）。受け取った側は動かない。裏切りで下がる', () => {
    expect([1, 2, 3].map((n) => pieceGiftGain(n, 10))).toEqual([4, 7, 9]);
    expect(pieceGiftGain(2, 1)).toBe(11);
    const s = freshState(3);
    s.actors.hero.pieces = 10;
    s.actors[K].pieces = 10;
    s.friend![K] = 50;
    commit(s, { kind: 'gift', from: 'hero', to: K, payNow: 2, payOnSuccess: 0, untilDay: 1 });
    expect(friendOf(s, K)).toBe(57);
    commit(s, { kind: 'gift', from: 'hero', to: K, payNow: 2, payOnSuccess: 0, untilDay: 1 });
    expect(friendOf(s, K)).toBe(57);
    s.actors[M].pieces = 10;
    const m0 = friendOf(s, M);
    commit(s, { kind: 'gift', from: M, to: 'hero', payNow: 2, payOnSuccess: 0, untilDay: 1 });
    expect(friendOf(s, M)).toBe(m0);
    recordBetrayal(s, K, 'hero', ['hero'], 'x');
    expect(friendOf(s, K)).toBeLessThan(57);
  });

  it('相手の知らない情報を教えても、売っても、友好度は動かない（展開を生む物。2026-12-06 本人）', () => {
    const s = freshState(3);
    const mk = (id: string, value: number) => { s.infos[id] = { id, kind: 'rumor', text: id, truth: true, about: ['npc_04_mido'], source: 'hero', value, tags: [] } as never; s.actors.hero.knows[id] = { conf: 1, from: 'self', day: 1 } as never; };
    mk('i1', 2); mk('i2', 2);
    s.actors[K].pieces = 10;
    commit(s, { kind: 'info_sell', from: 'hero', to: K, payNow: 0, payOnSuccess: 0, infoId: 'i1', untilDay: 1 });
    commit(s, { kind: 'info_sell', from: 'hero', to: K, payNow: -1, payOnSuccess: 0, infoId: 'i2', untilDay: 1 });
    expect(friendOf(s, K)).toBe(0);
  });

  it('同盟を組んでも友好度は動かない', () => {
    const s = freshState(4);
    joinAlliance(s, 'hero', K);
    expect(friendOf(s, K)).toBe(0);
  });

  it('50・100 をまたいだ時だけ、コマンドが増えた知らせが出る', () => {
    const s = freshState(5);
    drainFriendUnlocks();
    s.friend![K] = 48;
    addFriend(s, 'hero', K, 3);
    addFriend(s, 'hero', K, 3);
    const got = drainFriendUnlocks();
    expect(got.length).toBe(1);
    expect(got[0].unlocked).toEqual(['consult']);
  });

  it('旧セーブ（友好度の無いセーブ）は全員 0 から。借りや同盟は残る', () => {
    const s = freshState(6);
    adjustRel(s, K, 'hero', { like: 50, trust: 30 });
    joinAlliance(s, 'hero', K);
    s.deals.push({ id: 'loan1', day: 1, from: 'hero', to: M, kind: 'loan', payNow: -2, payOnSuccess: 2, untilDay: 2, status: 'active', witnesses: [], createdAt: 0 });
    delete s.friend;
    delete s.trueAllies;
    setStorage(memStore());
    saveGame(s);
    const back = loadGame()!.state;
    expect(back.friend).toBeDefined();
    for (const id of NPC_IDS) expect(friendOf(back, id)).toBe(0);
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
  it('パズルの順位：1 位 15、2 位から 10・9・8…（人ごとの上がりやすさが掛かる）。友好度は動かず、下位の減点も無い', () => {
    const s = freshState(11);
    
    rankToRespect(s, ['hero', ...NPC_IDS], 'asm');
    rankToRespect(s, ['hero', ...NPC_IDS], 'asm');
    for (const id of NPC_IDS) {
      expect(friendOf(s, id)).toBe(0);
      expect(respectOf(s, id)).toBe(Math.round(15 * (RESPECT.rate[id] ?? 1)));
    }
    const s2 = freshState(12);
    rankToRespect(s2, [NPC_IDS[0], 'hero', ...NPC_IDS.slice(1)], 'asm');
    expect(respectOf(s2, 'npc_03_kurose')).toBe(10);
    const s3 = freshState(12);
    rankToRespect(s3, [...NPC_IDS, 'hero'], 'asm');
    expect(respectOf(s3, K)).toBe(0);
  });

  it('クラウン・マッチ：1 位 +25。奈落棟へ行く順位は 0。全部 1 位なら DAY3 の終わりに 90（上がりやすさ 1 の人）', () => {
    const s = freshState(15);
    const C = 'npc_03_kurose';
    
    rankToRespect(s, ['hero', ...NPC_IDS], 'asm');
    for (let d = 1; d <= 3; d++) { s.day = d; rankToRespect(s, ['hero', ...NPC_IDS], 'main', 4); }
    expect(respectOf(s, C)).toBe(90);
    const s2 = freshState(16);
    rankToRespect(s2, [...NPC_IDS, 'hero'], 'main', 4);
    expect(respectOf(s2, C)).toBe(0);
  });

  it('組む・同盟に要る尊敬：DAY1 12・DAY2 30・DAY3 50・以降 65。パズル 1 位なら DAY1 はほぼ全員が受ける。男性の主人公にヘレナは倍', () => {
    const s = freshState(17);
    expect([1, 2, 3, 4, 7].map((d) => { s.day = d; return respectNeed(s); })).toEqual([12, 30, 50, 65, 65]);
    s.day = 1;
    s.hero.gender = 'm';
    expect(respectNeed(s, 'npc_15_helena')).toBe(24);
    (s.respect ??= {})['npc_03_kurose'] = 15;
    expect(respectReady(s, 'npc_03_kurose')).toBe(true);
    let ok = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const x = freshState(seed);
      (x.respect ??= {})['npc_03_kurose'] = 15;
      if (respectAccepts(x, 'npc_03_kurose', 'cinDeal')) ok++;
    }
    expect(ok).toBeGreaterThan(150);
    expect(ok).toBeLessThan(200);
    (s.respect ??= {})['npc_03_kurose'] = 10;
    expect(respectAccepts(s, 'npc_03_kurose', 'cinDeal')).toBe(false);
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

  it('答えの受け止めは性格で決まり、友好度は −2〜+2 で動く', async () => {
    const { answerQuestion, CHAT_QUESTIONS } = await import('../src/core/chatq');
    const s = freshState(14);
    const v0 = friendOf(s, K);
    answerQuestion(s, K, CHAT_QUESTIONS[0].id, 0);
    const d = friendOf(s, K) - v0;
    expect(d).toBeGreaterThanOrEqual(-2);
    expect(d).toBeLessThanOrEqual(FRIEND.event.max);
  });
});

describe('競技の信用度（2026-12-06 本人）', () => {
  it('信用度 80 以上で +3、95 以上で +5。約束を守り合った競技は 1 つの競技で 1 人に 1 回 +3', () => {
    expect([79, 80, 94, 95].map(trustGain)).toEqual([0, 3, 3, 5]);
    const s = freshState(18);
    expect(keptTrust(s, 'hero', K, 'gate')).toBe(FRIEND.trust.highGain);
    expect(keptTrust(s, K, 'hero', 'gate')).toBe(0);
    s.day = 2;
    expect(keptTrust(s, 'hero', K, 'gate')).toBe(FRIEND.trust.highGain);
  });
});

describe('距離感の段（2026-12-06）', () => {
  it('他人 0〜19／顔見知り 20〜49／打ち解けた 50〜79／親しい 80〜', async () => {
    const { distTier } = await import('../src/core/friendship');
    const s = freshState(21);
    const out = [0, 19, 20, 49, 50, 79, 80, 100].map((v) => { s.friend![K] = v; return distTier(s, K); });
    expect(out).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
  });
  it('出来事で上がらなかった分は、見えない好感が半分だけ動く（同じ出来事は 1 回だけ）', () => {
    const s = freshState(22);
    for (let i = 0; i < 6; i++) addFriend(s, 'hero', K, 2, `talk:${i}`); // その日の分を使い切る
    const f0 = friendOf(s, K);
    const like0 = s.actors[K].rel.hero.like;
    expect(addFriend(s, 'hero', K, 6, 'talk:x')).toBe(0);
    expect(s.actors[K].rel.hero.like).toBe(like0 + 3);
    addFriend(s, 'hero', K, 6, 'talk:x');
    expect(s.actors[K].rel.hero.like).toBe(like0 + 3);
    expect(friendOf(s, K)).toBe(f0);
  });
});

describe('組めるか：尊敬度か友好度のどちらか（2026-12-24 本人）', () => {
  it('全員、要る友好度は 20〜50。情の深い人は低く、疑い深い人は高い', () => {
    for (const n of POOL_IDS) { expect(friendNeed(n), n).toBeGreaterThanOrEqual(20); expect(friendNeed(n), n).toBeLessThanOrEqual(50); }
    expect(friendNeed('npc_09_asahina')).toBeLessThan(friendNeed('npc_19_celine'));
  });
  it('腕がまったく無くても、仲が良ければ全員が同盟を受ける。両方とも低ければ断る', () => {
    for (const n of POOL_IDS) {
      const s = newGame({ gender: 'm', name: 'アレックス', seed: 3, cast: [n, ...(twinOf(n) ? [twinOf(n)!] : []), ...NPC_IDS.filter((x) => x !== n)].slice(0, 11) });
      s.day = 5;
      Object.assign(rel(s, n, 'hero'), { trust: 35, like: 0, wary: 30, hostility: 0 });
      s.friend![n] = 0;
      expect(allianceVerdict(s, 'hero', n).accept, `${n} 低い`).toBe(false);
      s.friend![n] = friendNeed(n);
      expect(respectOf(s, n)).toBe(0);
      expect(allianceVerdict(s, 'hero', n).accept, `${n} 仲が良い`).toBe(true);
      rel(s, n, 'hero').hostility = 50;
      expect(allianceVerdict(s, 'hero', n).accept, `${n} 嫌われている`).toBe(false);
    }
  });
  it('男性の主人公でも、ヘレナが要る尊敬は 100 を超えない', () => {
    const s = freshState(1); s.hero.gender = 'm'; s.day = 6;
    expect(respectNeed(s, 'npc_15_helena')).toBeLessThanOrEqual(90);
  });
  it('普通の会話は 1 人 1 日 1 回 +1。出来事の 1 日 +4 の中で数える', () => {
    const s = freshState(1); const n = 'npc_03_kurose' as const; s.friend![n] = 0;
    for (let i = 0; i < 5; i++) addFriend(s, 'hero', n, FRIEND.gain.talk, daily(s, 'talk'));
    expect(friendOf(s, n)).toBe(1);
    for (let i = 0; i < 5; i++) addFriend(s, 'hero', n, 2, `ev${i}`);
    expect(friendOf(s, n)).toBe(4);
  });
  it('主人公の嘘がばれると、だまされた人の尊敬だけが 10 下がる（1 日 1 回）', () => {
    const s = freshState(1); const [a, b] = ['npc_03_kurose', 'npc_06_kiryu'] as const;
    s.respect = { [a]: 40, [b]: 40 };
    recordBetrayal(s, 'hero', a, [a], 'x', 1, 'lie'); recordBetrayal(s, 'hero', a, [a], 'y', 1, 'lie');
    recordBetrayal(s, a, 'hero', ['hero'], 'z', 1, 'lie');
    expect([respectOf(s, a), respectOf(s, b)]).toEqual([30, 40]);
  });
});
