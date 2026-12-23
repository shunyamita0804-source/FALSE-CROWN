/** 個室の話題（core/topics.ts・npc/topicPlay.ts）、出来事ごとの一言（core/afterEvents.ts）、陰口（core/gossip.ts）。2026-12-23 */
import { describe, expect, it } from 'vitest';
import { AFTER_TABLES, noteOutcome } from '../src/core/afterEvents';
import { takeAfter } from '../src/core/afterline';
import { addFriend, friendOf } from '../src/core/friendship';
import { noteGossip } from '../src/core/gossip';
import { GOSSIP_SCENES, pendingPairs } from '../src/core/lifeScenes';
import { addInfo, newGame, shortName } from '../src/core/state';
import { talkOf } from '../src/core/talkEvents';
import { TOPIC, compareAccounts, decideAccount, eventId, seenEvents, setAccount, topicsFor, truthOf, usesLeft } from '../src/core/topics';
import type { GameState } from '../src/core/types';
import { OLD_TIES } from '../src/core/wing';
import { NPC_BY_ID, POOL_IDS, type NpcId } from '../src/data/characters';
import { playTopic } from '../src/npc/topicPlay';
import pairLines from '../src/locales/ja/pair_lines.json';

const [CELINE, RICH, ROSA, LANCE] = ['npc_19_celine', 'npc_04_mido', 'npc_11_kisaragi', 'npc_18_lance'] as NpcId[];
const game = (need: NpcId[] = [CELINE, RICH, ROSA, LANCE], seed = 11): GameState => {
  const s = newGame({ gender: 'm', name: '試験', seed, cast: [...need, ...POOL_IDS.filter((n) => !need.includes(n))].slice(0, 11) });
  s.day = 3;
  return s;
};
/** 主人公が、2 人が個室へ入る所を見た */
const seeRoom = (s: GameState, a: NpcId, b: NpcId): string => {
  const i = addInfo(s, { kind: 'rumor', text: '個室', truth: true, about: [a, b], source: 'hero', value: 1, tags: ['sighting'], data: { host: a } });
  s.actors.hero.knows[i.id] = { conf: 1, from: 'self', day: s.day };
  return eventId(s.day, a, b);
};

describe('個室の話題', () => {
  it('見た 2 人には当事者の話題、関わりのない人には噂の話題が出る', () => {
    const s = game();
    seeRoom(s, CELINE, RICH);
    expect(topicsFor(s, CELINE).find((x) => x.kind === 'saw')?.ways).toEqual(['ask', 'probe']);
    expect(topicsFor(s, ROSA).find((x) => x.kind === 'rumor')?.ways).toEqual(['tell', 'trade']);
    expect(topicsFor(s, ROSA).some((x) => x.kind === 'saw')).toBe(false);
    s.day += TOPIC.keepDays + 1;
    expect(topicsFor(s, CELINE).some((x) => x.kind === 'saw')).toBe(false);
  });
  it('出すと回数が減り、同じ話題は 2 度出ない。答えはやり直しても変わらない', () => {
    const s = game();
    seeRoom(s, CELINE, RICH);
    const tp = topicsFor(s, CELINE).find((x) => x.kind === 'saw')!;
    const before = usesLeft(s, CELINE);
    const a = decideAccount(s, tp.ev!, CELINE, 'ask');
    expect(decideAccount(s, tp.ev!, CELINE, 'ask')).toEqual(a);
    const r = playTopic(s, CELINE, tp, 'ask');
    expect(r.said.length).toBeGreaterThan(0);
    expect(usesLeft(s, CELINE)).toBe(before - 1);
    expect(topicsFor(s, CELINE).some((x) => x.id === tp.id)).toBe(false);
  });
  it('ばれた嘘は話題になり、突きつけると友好度が下がって消える', () => {
    const s = game();
    // 本当の相手はロザリー。セリーヌは「リチャードとランス」にすり替えて話し、主人公は後で本当の所を自分の目で見た
    const real = addInfo(s, { kind: 'rumor', text: '本当', truth: true, about: [RICH, ROSA], source: 'hero', value: 1, tags: ['deal'] });
    const lie = addInfo(s, { kind: 'rumor', text: '嘘', truth: false, about: [RICH, LANCE], source: CELINE, value: 1, tags: ['deal'], data: { lie: true, lieOf: real.id } });
    s.actors.hero.knows[lie.id] = { conf: 1, from: CELINE, day: s.day };
    expect(topicsFor(s, CELINE).some((x) => x.kind === 'lie')).toBe(false);
    s.actors.hero.knows[real.id] = { conf: 1, from: 'self', day: s.day };
    const tp = topicsFor(s, CELINE).find((x) => x.kind === 'lie')!;
    expect(tp.title).toContain(shortName(s, RICH));
    expect(topicsFor(s, ROSA).some((x) => x.kind === 'lie')).toBe(false);
    s.friend[CELINE] = 30;
    playTopic(s, CELINE, tp, 'lie');
    expect(friendOf(s, CELINE)).toBeLessThan(30);
    expect(topicsFor(s, CELINE).some((x) => x.kind === 'lie')).toBe(false);
  });
  it('素直な人は嘘をつかず、はぐらかすだけ', () => {
    const honest = POOL_IDS.filter((n) => NPC_BY_ID[n].personality.honesty >= 80);
    expect(honest.length).toBeGreaterThan(3);
    for (let seed = 1; seed <= 30; seed++) {
      const [a, b] = [honest[seed % honest.length], honest[(seed + 1) % honest.length]];
      const s = game([a, b], seed);
      addFriend(s, 'hero', a, -100, 'x');
      s.deals.push({ id: 'd1', from: a, to: b, kind: 'pledge', day: s.day, createdAt: 1 } as never);
      seeRoom(s, a, b);
      expect(['T', 'D']).toContain(decideAccount(s, seenEvents(s)[0], a, 'ask').st);
    }
  });
  it('2 人の話が違えば食い違いになり、突きつけると友好度が下がる', () => {
    const s = game();
    const id = seeRoom(s, CELINE, RICH);
    s.deals.push({ id: 'd1', from: CELINE, to: RICH, kind: 'pledge', day: s.day, createdAt: 1 } as never);
    expect(truthOf(s, seenEvents(s)[0]).k).toBe('pact');
    setAccount(s, id, CELINE, { st: 'L', day: 3, cover: 0 });
    setAccount(s, id, RICH, { st: 'T', day: 3 });
    expect(compareAccounts(s, id)).toBe('gap');
    const tp = topicsFor(s, CELINE).find((x) => x.kind === 'gap')!;
    addFriend(s, 'hero', CELINE, 20, 'x');
    const f = friendOf(s, CELINE);
    // 下がり方は人で少し違う（friendship.ts の friendRate）。画面に出る数は、実際に動いた数
    const n = playTopic(s, CELINE, tp, 'hit').friend!.n;
    expect(n).toBeLessThan(0);
    expect(friendOf(s, CELINE)).toBe(f + n);
  });
});

describe('出来事ごとの最初の一言', () => {
  it('18 人全員に台詞があり、表の行き先はどれも使える', () => {
    for (const n of POOL_IDS) for (const c of ['yes', 'no', 'kind', 'cold', 'night', 'nightNo', 'mishap', 'mishapOk', 'bday', 'sneak', 'rumorSorry', 'rumorBad'] as const) {
      expect(AFTER_TABLES.LINES[n]?.[c]?.[0], `${n} ${c}`).toBeTruthy();
    }
    const s = game();
    noteOutcome(s, CELINE, 'nightNo', 'n');
    expect(takeAfter(s, CELINE)?.text).toBe(AFTER_TABLES.LINES[CELINE].nightNo![0]);
    expect(takeAfter(s, CELINE)).toBeNull();
  });
});

describe('不仲と陰口', () => {
  const PRINCIPLED = ['npc_07_tachibana', 'npc_09_asahina', 'npc_20_marlene', 'npc_03_kurose'];
  it('始まりの不仲は 6 組が今の顔ぶれで効く', () => {
    expect(OLD_TIES.filter((x) => x.kind === 'bad' && POOL_IDS.includes(x.a) && POOL_IDS.includes(x.b))).toHaveLength(6);
  });
  it('原則の人は言う側にならず、言われる人はその場の 2 人ではない。台詞も全員分ある', () => {
    const L = pairLines as unknown as Record<string, Record<string, string[]>>;
    for (const sc of GOSSIP_SCENES) {
      expect(PRINCIPLED).not.toContain(sc.a); expect(PRINCIPLED).not.toContain(sc.b);
      expect([sc.a, sc.b]).not.toContain(sc.gossip!.about);
      expect(sc.options.map((o) => o.gossip)).toEqual(['agree', 'defend', undefined]);
      expect(L[sc.a!]['pt.gossip.found'], sc.id).toBeTruthy();
      expect(L[sc.gossip!.about]['pt.gossip.name'], sc.id).toBeTruthy();
    }
  });
  it('乗ると噂に載り、本人に伝える話題が出る。続けては起きない', () => {
    const sc = GOSSIP_SCENES.find((x) => x.id === 'gossip_rosa')!;
    const s = game();
    for (const a of Object.values(s.actors)) a.house = 'living';
    s.phase = 'house';
    expect(pendingPairs(s).some((x) => x.scene.id === sc.id)).toBe(true);
    noteGossip(s, sc, sc.options[0]);
    expect(talkOf(s).rumors.at(-1)).toMatchObject({ about: ROSA, teller: CELINE, kind: 'agree' });
    expect(pendingPairs(s).some((x) => x.scene.gossip)).toBe(false);
    expect(topicsFor(s, LANCE).some((x) => x.kind === 'gossip')).toBe(false);
    const tp = topicsFor(s, ROSA).find((x) => x.kind === 'gossip')!;
    const like = s.actors[ROSA].rel[CELINE]?.like ?? 0;
    const r = playTopic(s, ROSA, tp, 'name');
    expect(r.friend?.n).toBe(2);
    expect(r.said[0].text).toContain(shortName(s, CELINE));
    expect(s.actors[ROSA].rel[CELINE]!.like).toBeLessThan(like);
    expect(topicsFor(s, ROSA).some((x) => x.kind === 'gossip')).toBe(false);
  });
  it('名前を伏せれば、言った 2 人との仲は動かない', () => {
    const sc = GOSSIP_SCENES.find((x) => x.id === 'gossip_rosa')!;
    const s = game();
    noteGossip(s, sc, sc.options[2]);
    expect(talkOf(s).rumors).toHaveLength(0);
    const like = s.actors[ROSA].rel[CELINE]?.like ?? 0;
    playTopic(s, ROSA, topicsFor(s, ROSA).find((x) => x.kind === 'gossip')!, 'hint');
    expect(s.actors[ROSA].rel[CELINE]?.like ?? 0).toBe(like);
  });
});
