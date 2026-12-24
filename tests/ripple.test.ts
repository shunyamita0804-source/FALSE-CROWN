/**
 * 情報の波紋（2026-12-06 本人案「メダルを優勝の鍵に」の 4 本目。core/ripple.ts）。
 * 売り回し・誰にでも話す・内緒の話が漏れる・本人に届く・乗り換え。主人公も NPC も同じ決まり。友好度は動かさない。
 */
import { describe, expect, it } from 'vitest';
import { freshState } from './helpers';
import { addInfo, adjustRel, learn, markTell, rel } from '../src/core/state';
import { RIPPLE, answerRipple, blabberKnown, finishRipple, hardToday, passOnOk, rippleDue, rippleLines, rippleMeet, rippleWantsApproach, switchPledges, switchType, tellOf } from '../src/core/ripple';
import { chooseProposal } from '../src/npc/brain';
import { Rng } from '../src/core/rng';
import { commit, evaluate } from '../src/npc/negotiation';
import { friendOf } from '../src/core/friendship';
import { makePledge } from '../src/core/aftermath';
import rippleJson from '../src/data/ripple.json';
import type { CharId, NpcId } from '../src/data/characters';
import type { GameState } from '../src/core/types';

const RICH = 'npc_04_mido' as NpcId; // 腹黒さ 8・欲 9・約束 3
const DANNY = 'npc_07_tachibana' as NpcId; // 腹黒さ 1・欲 1・約束 10
const EMILY = 'npc_09_asahina' as NpcId;
const LEON = 'npc_02_kanzaki' as NpcId;
const VIC = 'npc_08_dojima' as NpcId;
const FELIX = 'npc_10_kujo' as NpcId;

function game(seed = 7): GameState {
  const s = freshState(seed);
  for (const id of [RICH, DANNY, EMILY, LEON, VIC, FELIX]) { if (s.actors[id]) s.actors[id].alive = true; }
  return s;
}
const info = (s: GameState, about: CharId[] = [], text = '試しの話') => addInfo(s, { kind: 'rumor', text, truth: true, about, source: 'world', value: 2, tags: [] });

/** 起きるまで日を進めて会わせる（その 2 人・その日に 1 回だけ判定するため） */
function meetUntil(s: GameState, a: CharId, b: CharId, ok: () => boolean): boolean {
  for (let d = 1; d <= 40 && !ok(); d++) { s.day = d; rippleMeet(s, a, b); }
  return ok();
}

describe('話した記録', () => {
  it('人から聞いた時だけ「誰が誰に話したか」を残す（自分で見た・公表は残さない）', () => {
    const s = game();
    const i = info(s);
    learn(s, DANNY, i.id, 'self', 1);
    learn(s, EMILY, i.id, 'public', 1);
    expect(s.ripple?.tells.length ?? 0).toBe(0);
    learn(s, RICH, i.id, DANNY, 0.8);
    expect(tellOf(s, i.id, RICH)?.f).toBe(DANNY);
  });

  it('主人公が売ると「売った」と「あなたにだけ」の印が付き、友好度は動かない', () => {
    const s = game();
    const i = info(s);
    learn(s, 'hero', i.id, 'self', 1);
    s.actors[EMILY].pieces = 10;
    const f0 = friendOf(s, EMILY);
    commit(s, { kind: 'info_sell', from: 'hero', to: EMILY, payNow: -1, payOnSuccess: 0, infoId: i.id, untilDay: s.day, only: true });
    const r = tellOf(s, i.id, EMILY, 'hero');
    expect(r?.paid).toBe(true);
    expect(r?.only).toBe(true);
    expect(friendOf(s, EMILY)).toBe(f0);
  });
});

describe('え、あの人が？（売り回し）', () => {
  it('買った話を売り回すのは、腹黒さか欲が高い人だけ。「あなたにだけ」は約束を守る人なら回さない', () => {
    const s = game();
    const i = info(s);
    learn(s, 'hero', i.id, 'self', 1);
    learn(s, RICH, i.id, 'hero', 1); markTell(s, 'hero', RICH, i.id, { paid: true });
    learn(s, DANNY, i.id, 'hero', 1); markTell(s, 'hero', DANNY, i.id, { paid: true });
    expect(passOnOk(s, RICH, i.id)).toBe(true);
    expect(passOnOk(s, DANNY, i.id)).toBe(false);
    const j = info(s, [], '別の話');
    learn(s, EMILY, j.id, 'hero', 1); markTell(s, 'hero', EMILY, j.id, { only: true });
    expect(passOnOk(s, EMILY, j.id)).toBe(false);
  });

  it('回された人と話すと「その話、○○から聞いたよ」。流すと手帳に「○○は話を回していた」が残る', () => {
    const s = game();
    const i = info(s);
    learn(s, 'hero', i.id, 'self', 1);
    learn(s, RICH, i.id, 'hero', 1);
    learn(s, EMILY, i.id, RICH, 0.7);
    const due = rippleDue(s, EMILY);
    expect(due?.k).toBe('resale');
    expect(due?.other).toBe(RICH);
    // 売り回しは、主人公から話しかけた時だけ（自分から言いに来ない）
    expect(rippleWantsApproach(s, EMILY)).toBe(false);
    finishRipple(s, due!);
    expect(s.actors.hero.knows[`rp_resale_${RICH}`]).toBeTruthy();
    expect(rippleDue(s, EMILY)).toBeNull();
  });

  it('同じ人からは1回だけ。2人目から聞いた時は、もう知っているので気づきの知らせを出さない（12-25 の通し：1日に3回出た）', () => {
    const s = game();
    const [i, j] = [info(s), info(s, [], '別の話')];
    for (const x of [i, j]) { learn(s, 'hero', x.id, 'self', 1); learn(s, RICH, x.id, 'hero', 1); learn(s, EMILY, x.id, RICH, 0.7); }
    learn(s, DANNY, i.id, RICH, 0.7);
    expect(finishRipple(s, rippleDue(s, EMILY)!)).toBe(true);
    expect(rippleDue(s, EMILY)).toBeNull();
    const second = rippleDue(s, DANNY);
    expect(second?.k).toBe('resale');
    expect(finishRipple(s, second!)).toBe(false);
  });
});

describe('誰にでも言うんだ', () => {
  it('同じ話を聞いた 2 人が話すと気づく。「あなたにだけ」なら重く、噂が広まり、その人の話は安くなる', () => {
    const s = game();
    const i = info(s);
    learn(s, 'hero', i.id, 'self', 1);
    learn(s, EMILY, i.id, 'hero', 1); markTell(s, 'hero', EMILY, i.id, { only: true });
    learn(s, DANNY, i.id, 'hero', 1);
    const tE = rel(s, EMILY, 'hero').trust, tD = rel(s, DANNY, 'hero').trust;
    const fE = friendOf(s, EMILY);
    expect(meetUntil(s, EMILY, DANNY, () => !!rippleDue(s, EMILY))).toBe(true);
    expect(rippleDue(s, EMILY)).toMatchObject({ k: 'blab', only: true, other: DANNY });
    expect(rippleDue(s, DANNY)).toMatchObject({ k: 'blab', other: EMILY });
    expect(rippleDue(s, DANNY)?.only).toBeUndefined();
    expect(tE - rel(s, EMILY, 'hero').trust).toBeGreaterThan(tD - rel(s, DANNY, 'hero').trust);
    expect(friendOf(s, EMILY)).toBe(fE);
    expect(blabberKnown(s, EMILY, 'hero')).toBe(true);
    expect(rippleWantsApproach(s, EMILY)).toBe(true);
    // 噂を知っている人は、主人公の話を安くしか買わない
    const j = info(s, [], '新しい話');
    learn(s, 'hero', j.id, 'self', 1);
    adjustRel(s, EMILY, 'hero', { trust: 60 });
    adjustRel(s, LEON, 'hero', { trust: rel(s, EMILY, 'hero').trust - rel(s, LEON, 'hero').trust });
    const ask = (to: NpcId) => evaluate(s, { kind: 'info_sell', from: 'hero', to, payNow: -9, payOnSuccess: 0, infoId: j.id, untilDay: s.day });
    expect(blabberKnown(s, LEON, 'hero')).toBe(false);
    expect(ask(EMILY).score).toBeLessThan(ask(LEON).score + 9 * (1 - RIPPLE.blabPrice) + 0.001);
  });

  it('NPC が同じ話を 2 人に売っても同じ決まり（主人公への場面は出ない）', () => {
    const s = game();
    const i = info(s);
    learn(s, FELIX, i.id, 'self', 1);
    learn(s, EMILY, i.id, FELIX, 1);
    learn(s, DANNY, i.id, FELIX, 1);
    const t0 = rel(s, EMILY, FELIX).trust;
    expect(meetUntil(s, EMILY, DANNY, () => blabberKnown(s, EMILY, FELIX))).toBe(true);
    expect(rel(s, EMILY, FELIX).trust).toBeLessThan(t0);
    expect(rippleDue(s, EMILY)).toBeNull();
  });
});

describe('言わないって言ったよね・秘密が本人に届く', () => {
  it('内緒で打ち明けられた話を主人公が回し、打ち明けた本人が回った先と話すと気づく', () => {
    const s = game();
    const i = info(s, [LEON], 'ヴィクターの打ち明け話');
    learn(s, 'hero', i.id, VIC, 1); markTell(s, VIC, 'hero', i.id, { secret: true });
    learn(s, DANNY, i.id, 'hero', 1);
    const t0 = rel(s, VIC, 'hero').trust;
    expect(meetUntil(s, VIC, DANNY, () => !!rippleDue(s, VIC))).toBe(true);
    expect(rippleDue(s, VIC)).toMatchObject({ k: 'leak', other: DANNY });
    expect(rel(s, VIC, 'hero').trust).toBeLessThan(t0);
  });

  it('誰かの話を回すと、回した先から本人に届き、本人は自分に話した人を責める', () => {
    const s = game();
    const i = info(s, [EMILY], 'エミリーの話');
    learn(s, 'hero', i.id, 'self', 1);
    learn(s, DANNY, i.id, 'hero', 1);
    adjustRel(s, DANNY, EMILY, { like: 60 });
    expect(meetUntil(s, DANNY, EMILY, () => !!rippleDue(s, EMILY))).toBe(true);
    expect(rippleDue(s, EMILY)).toMatchObject({ k: 'owner', other: DANNY });
    expect(s.actors[EMILY].knows[i.id]).toBeTruthy();
  });

  it('NPC が回した時は、その NPC が責められる', () => {
    const s = game();
    const i = info(s, [EMILY], 'エミリーの話');
    learn(s, FELIX, i.id, 'self', 1);
    learn(s, DANNY, i.id, FELIX, 1);
    adjustRel(s, DANNY, EMILY, { like: 60 });
    const t0 = rel(s, EMILY, FELIX).trust;
    expect(meetUntil(s, DANNY, EMILY, () => !!s.actors[EMILY].knows[i.id])).toBe(true);
    expect(rel(s, EMILY, FELIX).trust).toBeLessThan(t0);
    expect(rippleDue(s, EMILY)).toBeNull();
  });
});

describe('乗り換え（さっき組もうって言ってたのに／ちょっと仲良かったのに）', () => {
  it('乗り換える型：約束を守る値が低い人は気まぐれ、合理性が高く情の薄い人は drift、約束を守る人はしない', () => {
    expect(switchType(RICH)).toBe('fickle');
    expect(switchType(LEON)).toBe('drift');
    expect(switchType(DANNY)).toBeNull();
    expect(switchType(EMILY)).toBeNull();
    expect(switchType('hero')).toBeNull();
  });

  it('集合の時に強い相手へ乗り換えると、主人公との約束は破れ、手帳に残り、言い訳は結果発表の後', () => {
    let hit: GameState | null = null;
    for (let seed = 1; seed < 60 && !hit; seed++) {
      const s = game(seed);
      s.day = 2;
      const others = Object.keys(s.actors).filter((x) => x !== 'hero' && x !== RICH && s.actors[x as CharId].alive) as CharId[];
      s.history = [{ day: 1, mainRanking: [...others, RICH, 'hero'] } as unknown as GameState['history'][number]];
      const d = makePledge(s, RICH, 'hero', '');
      d.startsDay = 2;
      if (switchPledges(s).includes(RICH)) hit = s;
    }
    expect(hit).not.toBeNull();
    const s = hit!;
    expect(s.deals.some((d) => d.kind === 'pledge' && d.from === RICH && d.to === 'hero' && d.status === 'broken')).toBe(true);
    expect(Object.keys(s.actors.hero.knows).some((k) => s.infos[k]?.tags.includes('switch'))).toBe(true);
    // 集合の時（結果の前）はまだ言い訳に来ない
    expect(rippleDue(s, RICH)).toBeNull();
    s.today.mainRanking = ['hero'];
    expect(rippleDue(s, RICH)).toMatchObject({ k: 'switch' });
    // 同じ日に 2 度は判定しない
    expect(switchPledges(s)).toEqual([]);
  });
});

describe('台詞', () => {
  it('人ごとに全部の場面の台詞があり、取引を持ちかける人には払う／払わないの返事がある', () => {
    const data = rippleJson as unknown as { people: Record<string, Record<string, unknown>>; generic: Record<string, unknown> };
    const keys = ['resale', 'blab', 'blabOnly', 'leak', 'owner', 'sorry', 'defy', 'switch', 'drift'];
    for (const [id, p] of [...Object.entries(data.people), ['generic', data.generic] as const]) {
      for (const k of keys) {
        const l = p[k] as [string, string];
        expect(Array.isArray(l) && l[0].length > 0, `${id}.${k}`).toBe(true);
        expect(['normal', 'smile', 'anger', 'sad', 'wary', 'smirk', 'surprise', 'think']).toContain(l[1]);
      }
      expect(['angry', 'deal', 'sad']).toContain(p.ownerMood);
      if (p.ownerMood === 'deal') { expect(p.ownerPay, id).toBeTruthy(); expect(p.ownerRefuse, id).toBeTruthy(); expect(String((p.owner as string[])[0])).toContain('{n}'); }
    }
    // ノーラ・マルタは参加者から外したので書かない（generic に落ちる）
    expect(data.people.npc_13_marta).toBeUndefined();
    expect(data.people.npc_14_nora).toBeUndefined();
    expect(rippleLines('npc_14_nora' as NpcId)).toBe(data.generic);
  });
});

describe('言い返した相手', () => {
  it('その日は、相手から組む話を持ちかけてこない（「何も話さない」の直後に「組もう」と言わない）。次の日は戻る', () => {
    const offers = (s: GameState) => Array.from({ length: 60 }, (_, i) => chooseProposal(s, EMILY, 'hero', Rng.derive(i + 1, 'offer'))).filter(Boolean).length;
    const s = game();
    s.day = 3; s.phase = 'morning';
    adjustRel(s, EMILY, 'hero', { like: 80, trust: 80 });
    expect(offers(s)).toBeGreaterThan(0);
    answerRipple(s, { k: 'owner', npc: EMILY, d: 3 }, 'defy');
    expect(hardToday(s, EMILY)).toBe(true);
    expect(offers(s)).toBe(0);
    s.day = 4;
    expect(hardToday(s, EMILY)).toBe(false);
    const t = game(); t.day = 3;
    answerRipple(t, { k: 'owner', npc: EMILY, d: 3 }, 'sorry');
    expect(hardToday(t, EMILY)).toBe(false);
  });
  it('その日は、にこやかに「その話、○○から聞いたよ」と言わない', () => {
    const s = game();
    const i = info(s);
    learn(s, 'hero', i.id, 'self', 1); learn(s, RICH, i.id, 'hero', 1); learn(s, EMILY, i.id, RICH, 0.7);
    answerRipple(s, { k: 'owner', npc: EMILY, d: s.day }, 'defy');
    expect(rippleDue(s, EMILY)).toBeNull();
    s.day += 1;
    expect(rippleDue(s, EMILY)?.k).toBe('resale');
  });
});
