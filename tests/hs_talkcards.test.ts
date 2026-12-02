/**
 * 全競技共通の会話の札（設計メモ 2026-12-01）のクラウン・ハイスト分：
 * 聞く・伝える（見たこと・行き先）、第三者（2 人で囮を頼む）、相手の陣営（密告・見逃し）、
 * 会議室の対案（強さで上手さが変わる）・押し返す・証人。
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { buildCtx } from '../src/core/runner';
import { rngOf } from '../src/core/state';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { _hs, ADJ, altCandidates, canOffer, deliveredCount, HS, hsReactions, rulesFor, type HsOffer, type HsState, type HsView, type Zone } from '../src/matches/hs';
import { freshState } from './helpers';
import { playWith, playersOf } from './hs_sim';

const P = ALL_IDS.slice(0, 12) as CharId[];
const init = (seed = 1) => HS.init(P, Rng.from(seed), { priority: P }) as HsState;
const sideOf = (s: HsState, side: 'guard' | 'intruder') => s.players.filter((p) => s.side[p] === side && p !== 'hero');
/** NPC にその場で答えさせる */
function npcMove(state: ReturnType<typeof freshState>, s: HsState, p: CharId) {
  const mv = HS.ai(HS.view(s, p), buildCtx(state, p, 'hs', rngOf(state)));
  HS.submit(s, p, mv);
  return mv;
}

describe('会話の札：クラウン・ハイスト', () => {
  it('出せる札：相手の陣営へは侵入 → 警備の密告と見逃しだけ。第三者の札は侵入者について、相手と自分は入れない', () => {
    const s = init(3);
    const [g1, g2] = sideOf(s, 'guard');
    const [i1, i2, i3] = sideOf(s, 'intruder');
    const nz = ADJ[s.pos[i2]].find((x) => x !== 'XW' && x !== 'XE')!;
    expect(canOffer(s, i1, { kind: 'inform', to: g1, about: i2, zone: nz })).toBe(true);
    expect(canOffer(s, i1, { kind: 'inform', to: g1, about: i2, zone: s.pos[i2] })).toBe(false);
    expect(canOffer(s, i1, { kind: 'spare', to: g1 })).toBe(true);
    expect(canOffer(s, i1, { kind: 'open', to: g1, zone: 'VW' })).toBe(false);
    expect(canOffer(s, g1, { kind: 'inform', to: i1, about: i2, zone: s.pos[i2] })).toBe(false);
    expect(canOffer(s, g1, { kind: 'askSeen', to: g2, about: i1 })).toBe(true);
    expect(canOffer(s, g1, { kind: 'askSeen', to: g2, about: g2 })).toBe(false);
    expect(canOffer(s, i1, { kind: 'askSeen', to: i2, about: i2 })).toBe(false);
    expect(canOffer(s, i1, { kind: 'tellSeen', to: i2, about: i3 })).toBe(false);
    expect(canOffer(s, i1, { kind: 'tellSeen', to: i2, about: i3, seen: 'carry' })).toBe(true);
    expect(canOffer(s, g1, { kind: 'askPlan', to: g2 })).toBe(false);
    // 密告の区域は、その人が次の手で行ける所だけ
    const far = (['VW', 'VC', 'VE', 'W', 'E', 'C'] as Zone[]).find((z) => z !== s.pos[i2] && !ADJ[s.pos[i2]].includes(z))!;
    expect(canOffer(s, i1, { kind: 'inform', to: g1, about: i2, zone: far })).toBe(false);
  });

  it('見たことを聞く：同じ区域で見た人は答え、聞いた人の「聞いた話」に入る（警備の推し量りに使う）', () => {
    const state = freshState(4);
    const s = init(4);
    const [g1, g2] = sideOf(s, 'guard');
    const q = sideOf(s, 'intruder')[0];
    s.pos[g2] = s.pos[q];
    s.carry[q] = 'VW1';
    HS.submit(s, g1, { t: 'offer', kind: 'askSeen', to: g2, about: q });
    const o = s.offers[s.offers.length - 1];
    let said = false;
    for (let k = 0; k < 20 && !said; k++) {
      o.reply = 'pending'; delete o.answer;
      npcMove(state, s, g2);
      said = o.reply === 'yes';
    }
    expect(said).toBe(true);
    expect(['carry', 'empty']).toContain(o.answer);
    expect((HS.view(s, g1) as HsView).known?.[q]).toBe(o.answer === 'carry');
  });

  it('密告：信じた警備はその区域を見張る。外れると印が付き、その人の次の密告はほぼ信じない', () => {
    const state = freshState(5);
    let believed = 0;
    let later = 0;
    let tries = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const s = init(seed);
      const g = sideOf(s, 'guard')[0];
      const [i1, i2] = sideOf(s, 'intruder');
      const z = ADJ[s.pos[i2]].find((x) => x !== 'XW' && x !== 'XE')!;
      HS.submit(s, i1, { t: 'offer', kind: 'inform', to: g, about: i2, zone: z });
      const o = s.offers[s.offers.length - 1];
      npcMove(state, s, g);
      if (o.reply !== 'yes') continue;
      believed++;
      expect((HS.view(s, g) as HsView).plans?.[i2]).toBe(z);
      // i2 は待つ（言われた区域へは行かない）→ 外れ
      for (const p of s.players) if (!s.ready[p]) { HS.submit(s, p, { t: 'act', a: { k: 'wait' } }); HS.submit(s, p, { t: 'ready' }); }
      expect(o.wrong).toBe(true);
      expect(s.events.some((e) => e.kind === 'lied' && e.a === i1 && e.b === g)).toBe(true);
      for (let k = 0; k < 30 && s.phase === 'result'; k++) { const p = HS.pending(s)[0]; if (!p) break; HS.submit(s, p, HS.defaultMove(s, p)); }
      const z2 = ADJ[s.pos[i2]].find((x) => x !== 'XW' && x !== 'XE')!;
      if (!canOffer(s, i1, { kind: 'inform', to: g, about: i2, zone: z2 })) continue;
      HS.submit(s, i1, { t: 'offer', kind: 'inform', to: g, about: i2, zone: z2 });
      const o2 = s.offers[s.offers.length - 1];
      npcMove(state, s, g);
      tries++;
      if (o2.reply === 'yes') later++;
    }
    expect(believed).toBeGreaterThan(3);
    expect(tries).toBeGreaterThan(0);
    expect(later / tries).toBeLessThan(0.3);
  });

  it('見逃し：信じた密告が無ければ断る。引き受けた警備は、その手はその人を捜索しない', () => {
    const state = freshState(6);
    const s0 = init(6);
    const g0 = sideOf(s0, 'guard')[0];
    const i0 = sideOf(s0, 'intruder')[0];
    HS.submit(s0, i0, { t: 'offer', kind: 'spare', to: g0 });
    npcMove(state, s0, g0);
    expect(s0.offers[0].reply).toBe('no');
    let spared = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const s = init(seed);
      const g = sideOf(s, 'guard')[0];
      const [i1, i2] = sideOf(s, 'intruder');
      s.pos[i1] = s.pos[g];
      HS.submit(s, i1, { t: 'offer', kind: 'inform', to: g, about: i2, zone: ADJ[s.pos[i2]].find((x) => x !== 'XW' && x !== 'XE')! });
      HS.submit(s, g, { t: 'reply', offer: s.offers[0].id, r: 'yes' });
      HS.submit(s, i1, { t: 'offer', kind: 'spare', to: g });
      const sp = s.offers[1];
      npcMove(state, s, g);
      if (sp.reply !== 'yes') continue;
      spared++;
      expect((HS.view(s, i1) as HsView).spared).toContain(g);
      const a = HS.ai(HS.view(s, g), buildCtx(state, g, 'hs', rngOf(state)));
      if (a.t === 'plan' || a.t === 'final') expect(a.a.k === 'search' && a.a.target === i1).toBe(false);
    }
    expect(spared).toBeGreaterThan(0);
  });

  it('2 人で第三者に囮を頼む：乗った NPC は、その人に囮を頼みに行く（言い出した人の名前つき）', () => {
    const state = freshState(7);
    let agreed = 0;
    for (let seed = 1; seed <= 40 && agreed < 3; seed++) {
      const s = init(seed);
      const [i1, i2, i3] = sideOf(s, 'intruder');
      s.pos[i3] = s.pos[i2];
      const z = ADJ[s.pos[i3]].find((x) => x !== 'XW' && x !== 'XE')!;
      HS.submit(s, i1, { t: 'offer', kind: 'decoyAbout', to: i2, about: i3, zone: z });
      const o = s.offers[s.offers.length - 1];
      npcMove(state, s, i2);
      if (o.reply !== 'yes') continue;
      agreed++;
      const d = s.offers.find((x) => x.kind === 'decoy' && x.from === i2 && x.to === i3);
      expect(d?.zone).toBe(z);
      expect(d?.backer).toBe(i1);
    }
    expect(agreed).toBeGreaterThan(0);
  });

  it('対案：場所を 1 か所だけ変えた案。乗れば話が変わり、押し返すと相手はもう対案を出さない', () => {
    const s = init(8);
    const [i1, i2] = sideOf(s, 'intruder');
    s.pos[i1] = 'W'; s.pos[i2] = 'W';
    HS.submit(s, i1, { t: 'offer', kind: 'together', to: i2, zone: 'VW' });
    const o = s.offers[0];
    const alts = altCandidates(s, o);
    expect(alts.length).toBeGreaterThan(0);
    expect(alts.every((c) => c.zone && c.zone !== 'VW')).toBe(true);
    // 候補にない対案は出せない
    expect(HS.validate(s, i2, { t: 'reply', offer: o.id, r: 'alt', alt: { zone: 'VE' } })).toBe(false);
    HS.submit(s, i2, { t: 'reply', offer: o.id, r: 'alt', alt: alts[0] });
    expect(HS.pending(s)).toContain(i1);
    HS.submit(s, i1, { t: 'alt', offer: o.id, yes: false, push: true });
    expect(o.reply).toBe('pending');
    expect(o.push).toBe(true);
    expect(HS.validate(s, i2, { t: 'reply', offer: o.id, r: 'alt', alt: alts[0] })).toBe(false);
    HS.submit(s, i2, { t: 'reply', offer: o.id, r: 'yes' });
    expect(o.zone).toBe('VW');
    // 乗った時は話が対案に変わる
    const s2 = init(9);
    const [a, b] = sideOf(s2, 'intruder');
    s2.pos[a] = 'W'; s2.pos[b] = 'W';
    HS.submit(s2, a, { t: 'offer', kind: 'together', to: b, zone: 'VW' });
    const p = s2.offers[0];
    const c = altCandidates(s2, p)[0];
    HS.submit(s2, b, { t: 'reply', offer: p.id, r: 'alt', alt: c });
    HS.submit(s2, a, { t: 'alt', offer: p.id, yes: true });
    expect(p.reply).toBe('yes');
    expect(p.zone).toBe(c.zone);
  });

  it('対案の上手さは強さで変わる：戦略の高い NPC ほど、深く読んだ時の一番よい対案を選ぶ', () => {
    const state = freshState(10);
    const hit = { lo: 0, hi: 0, nlo: 0, nhi: 0 };
    for (let seed = 1; seed <= 150; seed++) {
      const s = init(seed);
      const [a, b] = sideOf(s, 'intruder');
      const gs = sideOf(s, 'guard');
      s.pos[a] = 'C'; s.pos[b] = 'C';
      // 警備を金庫のどこかに置いて、行き先ごとの値打ちに差をつける
      (['VW', 'VC', 'VE'] as Zone[]).forEach((z, i) => { if (gs[i] && (seed + i) % 2) s.pos[gs[i]] = z; });
      const kind = seed % 2 ? 'together' : 'open';
      const o: HsOffer = { id: 999, turn: 0, from: a, to: b, kind, zone: kind === 'open' ? 'VC' : 'W', delivered: true, reply: 'pending', room: ['hero'] };
      const v = HS.view(s, b) as HsView;
      const cands = altCandidates(s, o);
      if (cands.length < 2) continue;
      for (const lvl of ['lo', 'hi'] as const) {
        const base = buildCtx(state, b, 'hs', Rng.from(`${seed}:${lvl}`));
        const ctx = { ...base, stats: { ...base.stats, strategy: lvl === 'hi' ? 10 : 1, negotiation: 10 }, personality: { ...base.personality, initiative: 100 } };
        // 深く読んだ時の一番よい対案
        const top = Math.max(...cands.map((c) => _hs.altValue(v, ctx, o, c, 2)));
        for (let k = 0; k < 4; k++) {
          const alt = _hs.altFor(v, { ...ctx, rng: Rng.from(`${seed}:${lvl}:${k}`) }, o, 5);
          if (!alt) continue;
          const good = _hs.altValue(v, ctx, o, alt, 2) >= top - 1e-9;
          if (lvl === 'hi') { hit.nhi++; if (good) hit.hi++; } else { hit.nlo++; if (good) hit.lo++; }
        }
      }
    }
    console.log('一番よい対案を選んだ割合（弱い／強い）', +(hit.lo / hit.nlo).toFixed(2), +(hit.hi / hit.nhi).toFixed(2), hit.nlo, hit.nhi);
    expect(hit.nlo).toBeGreaterThan(5);
    expect(hit.nhi).toBeGreaterThan(5);
    expect(hit.hi / hit.nhi).toBeGreaterThan(hit.lo / hit.nlo + 0.1);
  });

  it('会議室の約束：破ると証人が付いた「破った」の記録が残る', () => {
    const s = init(11);
    const [i1, i2, i3] = sideOf(s, 'intruder');
    s.pos[i1] = 'W'; s.pos[i2] = 'W';
    HS.submit(s, i1, { t: 'offer', kind: 'together', to: i2, zone: 'VW', room: [i1, i2, i3] });
    HS.submit(s, i2, { t: 'reply', offer: s.offers[0].id, r: 'yes' });
    for (const p of s.players) if (!s.ready[p]) { HS.submit(s, p, { t: 'act', a: { k: 'wait' } }); HS.submit(s, p, { t: 'ready' }); }
    const e = s.events.find((x) => x.kind === 'broken' && x.a === i2);
    expect(e?.wit).toEqual([i3]);
  });

  it('言った行き先どおりに動く：伝えた・聞かれて本心で答えた NPC は、ほぼその区域へ行く', () => {
    let told = 0; let kept = 0; let asked = 0; let askKept = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const s = playWith(playersOf(12), seed);
      for (const o of s.offers) {
        const L = s.log[o.turn];
        if (!L) continue;
        if (o.kind === 'tellPlan' && !L.held.includes(o.from) && !L.captures.some((c) => c.who === o.from)) { told++; if (L.to[o.from] === o.zone) kept++; }
        if (o.kind === 'askPlan' && o.reply === 'yes' && o.keep && !L.held.includes(o.to) && !L.captures.some((c) => c.who === o.to)) { asked++; if (L.to[o.to] === o.answer) askKept++; }
      }
    }
    expect(told).toBeGreaterThan(50);
    expect(kept / told).toBeGreaterThan(0.85);
    expect(asked).toBeGreaterThan(50);
    expect(askKept / asked).toBeGreaterThan(0.8);
  }, 120000);

  it('「運んでいそう」は公開の情報だけ：残りが減った金庫にその手にいた人は、取っていなくても入る', () => {
    const s = init(21);
    const [i1, i2] = sideOf(s, 'intruder');
    for (const g of sideOf(s, 'guard')) s.pos[g] = 'E';
    if (s.side.hero === 'guard') s.pos.hero = 'E';
    s.pos[i1] = 'VW'; s.pos[i2] = 'VW';
    s.vault.VW.open = true;
    for (const p of s.players) if (!s.ready[p]) { HS.submit(s, p, { t: 'act', a: p === i1 ? { k: 'take' } : { k: 'wait' } }); HS.submit(s, p, { t: 'ready' }); }
    expect(s.carry[i1]).toBeTruthy();
    expect(s.carry[i2]).toBeNull();
    const g = sideOf(s, 'guard')[0];
    const v = HS.view(s, g) as HsView;
    expect(v.suspect[i1]).toBe(true);
    expect(v.suspect[i2]).toBe(true);
    // 同じ区域にいる人には、運んでいるかがそのまま見える（推し量りは出ない）
    const w = HS.view(s, i2) as HsView;
    expect(w.carry[i1]).toBeTruthy();
    expect(w.suspect[i1]).toBe(false);
  });

  it('結果の後の一言：外れた密告・守られなかった約束・言った所と違う行き先を、関わった人が口にする', () => {
    const s = init(22);
    const hero = 'hero' as CharId;
    s.side[hero] = 'intruder';
    const g = sideOf(s, 'guard')[0];
    const [i1, i2] = sideOf(s, 'intruder');
    s.pos[hero] = 'W'; s.pos[i1] = 'W'; s.pos[i2] = 'W';
    HS.submit(s, hero, { t: 'offer', kind: 'inform', to: g, about: i2, zone: 'VW' });
    HS.submit(s, g, { t: 'reply', offer: s.offers[0].id, r: 'yes' });
    HS.submit(s, hero, { t: 'offer', kind: 'together', to: i1, zone: 'VW' });
    HS.submit(s, i1, { t: 'reply', offer: s.offers[1].id, r: 'yes' });
    for (const p of s.players) if (!s.ready[p]) { HS.submit(s, p, { t: 'act', a: { k: 'wait' } }); HS.submit(s, p, { t: 'ready' }); }
    const rs = hsReactions(HS.view(s, hero) as HsView, 0, { max: 3, cold: () => false });
    expect(rs.find((r) => r.who === g)).toMatchObject({ key: 'r_tip_wrong', about: i2, zone: 'VW' });
    expect(rs.find((r) => r.who === i1)?.key).toBe('r_mybreak_sorry');
  });

  it('CPU だけの 120 局：新しい札を使い、侵入の勝ちは今までと大きく変わらない', () => {
    const N = 120;
    const kinds: Record<string, number> = {};
    let win = 0;
    let alt = 0;
    for (let seed = 1; seed <= N; seed++) {
      const s = playWith(playersOf(12), seed);
      if (deliveredCount(s) >= rulesFor(12).win) win++;
      for (const o of s.offers) { kinds[o.kind] = (kinds[o.kind] ?? 0) + 1; if (o.altReply) alt++; }
    }
    console.log('侵入の勝ち', +(win / N).toFixed(2), '札の数', kinds, '対案', alt);
    for (const k of ['askPlan', 'askSeen', 'tellPlan', 'tellSeen', 'decoyAbout', 'inform', 'spare']) expect(kinds[k] ?? 0).toBeGreaterThan(0);
    expect(alt).toBeGreaterThan(0);
    // 設計メモの目安は 45〜60%（600 局では 0.50。120 局では上下に 0.05 ほど揺れる）
    expect(win / N).toBeGreaterThan(0.4);
    expect(win / N).toBeLessThan(0.6);
  }, 120000);
});
