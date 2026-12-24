/**
 * 2 周目から参加する 4 人（ノワール・ニヴェール・ユリウス・セバスチャン。2026-12-23）。
 * 解放（難易度ごとの優勝）・抽選・双子の同席と初日の同盟・双子の続きものの出来事の順番
 */
import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { SECOND_CAST, lockedCast, lockedSecond, secondUnlocksBy } from '../src/core/castUnlock';
import { CAST_SIZE, NPC_BY_ID, POOL_IDS, SECOND_IDS, TWINS, drawCast, twinOf, type NpcId } from '../src/data/characters';
import { newGame, rel } from '../src/core/state';
import { TWIN_START, twinGap } from '../src/core/twins';
import { TWIN_ALT, setTwinGapSource } from '../src/npc/heroAlt';
import { mealBeat } from '../src/core/mealScene';
import { lineText } from '../src/i18n/data';
import { allianceOf, allianceVerdict, joinAlliance, poachToHero } from '../src/core/bonds';
import { pickDefector } from '../src/core/allianceArc';
import { addFriend, friendNeed, isTrueAlly } from '../src/core/friendship';
import { buildCtx } from '../src/core/runner';
import { Rng } from '../src/core/rng';
import { PAIR_SCENES, applyPairExtras, pendingPairs, sceneMembers, todaysTrouble } from '../src/core/lifeScenes';
import { canDate } from '../src/core/dating';
import { seatsOf } from '../src/world/furniture';
import { gateLine } from '../src/core/day1proto';
import { PERSONA_POOLS, callS, personaLine } from '../src/npc/lineCtx';
import { PERSONA } from '../src/npc/persona';
import { displayName } from '../src/data/characters';
import gateLines from '../src/data/gate_lines.json';

const [NOIR, NIVEAL] = TWINS;
const shortOf = (id: NpcId) => displayName(id, 'ja').short;
const castWith = (...ids: NpcId[]) => [...ids, ...POOL_IDS.filter((n) => !SECOND_IDS.includes(n)).slice(0, CAST_SIZE - ids.length)];
const game = (cast: readonly string[], seed = 5) => newGame({ gender: 'm', name: 'アレックス', seed, cast });

describe('解放と抽選', () => {
  it('やさしいで優勝すると双子、ふつうでユリウス、むずかしいでセバスチャン。ほかの難易度では解放しない', () => {
    expect(Object.keys(SECOND_CAST).sort()).toEqual([...SECOND_IDS].sort());
    expect(secondUnlocksBy({}, [])).toEqual([]);
    expect(secondUnlocksBy({ easy: 1 }, []).sort()).toEqual([NOIR, NIVEAL].sort());
    expect(secondUnlocksBy({ normal: 1 }, [])).toEqual(['npc_02_julius']);
    expect(secondUnlocksBy({ hard: 2 }, [])).toEqual(['npc_23_sebastian']);
    expect(secondUnlocksBy({ easy: 1, normal: 1 }, [NOIR, NIVEAL])).toEqual(['npc_02_julius']);
  });
  it('解放するまでは、人数の穴うめでも出ない', () => {
    const locked = [...lockedCast([]), ...lockedSecond([])];
    for (let seed = 1; seed < 100; seed++) expect(drawCast(seed, locked).some((n) => SECOND_IDS.includes(n))).toBe(false);
  });
  it('解放した次の大会には必ず出て、その後は抽選になる', () => {
    let out = 0;
    for (let seed = 1; seed < 200; seed++) {
      const due = drawCast(seed, [], [NOIR, NIVEAL, 'npc_02_julius', 'npc_23_sebastian']);
      expect(due).toHaveLength(CAST_SIZE);
      for (const id of SECOND_IDS) expect(due).toContain(id);
      if (!drawCast(seed).includes('npc_23_sebastian')) out++;
    }
    expect(out).toBeGreaterThan(40);
  });
  it('双子は必ず 2 人そろって出る。人数はいつも同じ', () => {
    let seen = 0;
    for (let seed = 1; seed < 400; seed++) {
      const c = drawCast(seed);
      expect(c).toHaveLength(CAST_SIZE);
      expect(c.includes(NOIR)).toBe(c.includes(NIVEAL));
      if (c.includes(NOIR)) seen++;
    }
    expect(seen).toBeGreaterThan(80);
    expect(seen).toBeLessThan(320);
    expect(twinOf(NOIR)).toBe(NIVEAL);
    expect(twinOf('npc_02_julius')).toBeFalsy();
  });
});

describe('双子の始まり', () => {
  it('初日から 2 人の同盟を組み、好意と信頼が高い。形は joinAlliance で作った同盟と同じ', () => {
    const s = game(castWith(NOIR, NIVEAL));
    const a = allianceOf(s, NOIR)!;
    expect([...a.members].sort()).toEqual([NOIR, NIVEAL].sort());
    expect(rel(s, NOIR, NIVEAL).like).toBeGreaterThanOrEqual(TWIN_START.like - 10);
    expect(rel(s, NIVEAL, NOIR).trust).toBeGreaterThanOrEqual(TWIN_START.trust - 10);
    const other = joinAlliance(s, 'npc_02_kanzaki', 'npc_03_kurose');
    expect(Object.keys(a).sort()).toEqual(Object.keys(other).sort());
    const [x, y] = [s.infos[a.infoId], s.infos[other.infoId]];
    expect({ ...x, id: 0, text: 0, about: 0, source: 0 }).toEqual({ ...y, id: 0, text: 0, about: 0, source: 0 });
    expect(x.text).toContain(NPC_BY_ID[NOIR].short);
  });
  it('最初から真同盟。片方を誘うと 2 人そろって入り、片方だけの引き抜き・離脱は起きない（2026-12-24 本人）', () => {
    const s = game(castWith(NOIR, NIVEAL));
    expect(isTrueAlly(s, NOIR, NIVEAL)).toBe(true);
    expect(isTrueAlly(s, NOIR, 'npc_03_kurose')).toBe(false);
    expect(buildCtx(s, NOIR, 'cg', Rng.derive(1, 'x')).trueAllies).toEqual([NIVEAL]);
    // 腕も仲も無い間は、ほかの人と同じように断る。もう組んでいることは理由にしない
    rel(s, NOIR, 'hero').trust = 20;
    expect(allianceVerdict(s, 'hero', NOIR)).toMatchObject({ accept: false, reason: 'trust' });
    addFriend(s, 'hero', NOIR, friendNeed(NOIR));
    expect(allianceVerdict(s, 'hero', NOIR).accept).toBe(true);
    const a = joinAlliance(s, 'hero', NOIR);
    expect([...a.members].sort()).toEqual(['hero', NOIR, NIVEAL].sort());
    expect(allianceOf(s, NIVEAL)!.id).toBe(a.id);
    expect(s.alliances!.filter((x) => x.endedDay === undefined).length).toBe(1);
    expect(pickDefector(s, [{ members: [NOIR, NIVEAL, 'npc_02_kanzaki'] }])).not.toBe(NOIR);
  });
  it('よその同盟にいる双子を引き抜くと、2 人とも移る', () => {
    const s = game(castWith(NOIR, NIVEAL));
    joinAlliance(s, NOIR, 'npc_03_kurose');
    expect(allianceOf(s, 'npc_03_kurose')!.members.length).toBe(3);
    const a = poachToHero(s, NIVEAL, 0);
    expect([...a.members].sort()).toEqual(['hero', NOIR, NIVEAL].sort());
    expect(allianceOf(s, 'npc_03_kurose')).toBeUndefined();
  });
  it('双子がいない大会では何も起きない', () => {
    const s = game(castWith('npc_02_julius'));
    expect(s.alliances ?? []).toEqual([]);
  });
  it('性格の値は 2 人で同じ（2026-12-15 本人）', () => {
    expect(NPC_BY_ID[NOIR].personality).toEqual(NPC_BY_ID[NIVEAL].personality);
  });
  it('4 人とも恋人にはならない（仮の決め）', () => {
    for (const gender of ['m', 'f'] as const) {
      const s = newGame({ gender, name: 'アレックス', seed: 5, cast: castWith(...SECOND_IDS) });
      for (const id of SECOND_IDS) expect(canDate(s, id, 'hero'), `${gender} ${id}`).toBe(false);
    }
  });
});

describe('双子の続きもの（並べ直した一局 → 何か聞いた？ → 離れた席・もう一局）', () => {
  const ids = (s: ReturnType<typeof game>) => pendingPairs(s).map((p) => p.scene.id);
  const at = (s: ReturnType<typeof game>, day: number, phase: string) => { s.day = day; s.phase = phase as never; };
  const pick = (s: ReturnType<typeof game>, id: string, i: number) => {
    const sc = PAIR_SCENES.find((x) => x.id === id)!;
    applyPairExtras(s, { day: s.day, key: id, id, a: sc.a!, b: sc.b!, room: 'dining' }, sc, sc.options[i]);
  };
  it('夜に話を聞くまで、続きは起きない。聞いた次の日から起きる', () => {
    const s = game(castWith(NOIR, NIVEAL));
    at(s, 3, 'night');
    expect(ids(s)).toContain('twin_replay');
    expect(ids(s)).not.toContain('twin_asked');
    pick(s, 'twin_replay', 0);
    expect(ids(s)).not.toContain('twin_asked');
    at(s, 4, 'house');
    expect(ids(s)).toContain('twin_asked');
    expect(ids(s)).toContain('twin_rematch');
    expect(ids(s)).not.toContain('twin_apart');
  });
  it('姉に話すと次の日は席が離れ、もう一局の後は離れない。黙っていれば離れない', () => {
    const s = game(castWith(NOIR, NIVEAL));
    at(s, 2, 'night'); pick(s, 'twin_replay', 0);
    at(s, 3, 'house'); pick(s, 'twin_asked', 0);
    at(s, 4, 'house');
    expect(ids(s)).toContain('twin_apart');
    expect(ids(s)).not.toContain('twin_asked');
    pick(s, 'twin_rematch', 2);
    expect(ids(s)).not.toContain('twin_apart');
    const k = game(castWith(NOIR, NIVEAL));
    at(k, 2, 'night'); pick(k, 'twin_replay', 0);
    at(k, 3, 'house'); pick(k, 'twin_asked', 1);
    at(k, 5, 'house');
    expect(ids(k)).not.toContain('twin_apart');
    expect(ids(k)).not.toContain('twin_asked');
    expect(ids(k)).toContain('twin_rematch');
  });
});

describe('座って話す出来事の席', () => {
  it('書いてある席は実際にあり、出る人の数と同じで、重ならない', () => {
    const list = PAIR_SCENES.filter((x) => x.sit);
    expect(list.length).toBeGreaterThan(5);
    for (const sc of list) for (const [room, seats] of Object.entries(sc.sit!)) {
      expect(sc.rooms, sc.id).toContain(room);
      expect(new Set(seats).size, sc.id).toBe(sceneMembers(sc).length);
      for (const q of seats) expect(seatsOf(room).map((x) => x.id), `${sc.id} ${room}`).toContain(q);
    }
  });
});

describe('DAY6 クラウン・バンク・DAY9 ポーカー・決勝・結末の 4 人分', () => {
  const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
  it('1 周目の人が持つ場面を、全部持っている（ほかの人の台詞で代用しない）', () => {
    const tables = [read('src/data/pk_lines.json'), read('src/locales/ja/cbank_lines.json'), read('src/locales/ja/fin_lines.json')];
    for (const id of SECOND_IDS) {
      for (const tb of tables) for (const k of Object.keys(tb.npc_06_kiryu)) expect(tb[id]?.[k]?.length, `${id} ${k}`).toBeGreaterThan(0);
      expect(tables[1]._dodge[id], id).toBeTruthy();
      const bank = read('src/data/cbank.json');
      expect(bank.pace[id], id).toBeGreaterThanOrEqual(0);
      expect(bank.habit[id], id).toHaveLength(2);
      const night = read('src/data/ending_true.json');
      for (const g of ['gate', 'rival']) expect(night[g][id]?.left, `${id} ${g}`).toBeTruthy();
    }
  });
});

describe('相手の呼び方', () => {
  const NAMES: NpcId[] = [NOIR, NIVEAL, 'npc_02_julius'];
  it('双子は、ニヴェールが「お姉様」、ノワールは呼び捨て。ほかの人には「さん」', () => {
    expect(callS(NIVEAL, shortOf(NOIR))).toBe('お姉様');
    expect(callS(NOIR, shortOf(NIVEAL))).toBe(shortOf(NIVEAL));
    expect(callS(NIVEAL, 'レオン')).toBe('レオンさん');
    expect(personaLine('pt.about.none', NIVEAL, { x: shortOf(NOIR) })).toContain('お姉様のこと');
    expect(gateLine(NIVEAL, 'about_secret', { name: shortOf(NOIR) })).toBe('お姉様のことは内緒なの。');
  });
  it('ゲートの台詞で、名前が抜けない', () => {
    const table = gateLines as unknown as Record<string, Record<string, string[]>>;
    for (const n of NAMES) for (const [key, list] of Object.entries(table[n])) list.forEach((raw, i) => {
      if (/\{name(S)?\}/.test(raw)) expect(gateLine(n, key, { name: 'レオン' }, i), `${n}:${key}`).toContain('レオンさん');
    });
  });
  it('「さん」を付ける 3 人が、競技中の台詞で相手を呼び捨てにしない', () => {
    for (const n of NAMES) for (const [key, list] of Object.entries(PERSONA[n].lines ?? {}))
      for (const x of [list].flat()) expect(x, `${n}:${key}`).not.toMatch(/\{name\}(?!さ(ー)?ん)/);
  });
});

describe('双子の片方が近くにいない時の台詞', () => {
  /** 台詞の置き場所（差し替えの表そのものは除く） */
  const corpus = ['src/data', 'src/data/persona', 'src/locales/ja'].flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.json') && !/^(hero|twin)_alt/.test(f)).map((f) => JSON.stringify(JSON.parse(readFileSync(`${d}/${f}`, 'utf8'))))).join('\n')
    + readFileSync('src/npc/lines.ts', 'utf8').replace(/'/g, '"'); // 立ち話・頼みごとの台詞は lines.ts に直接書いてある
  afterEach(() => setTwinGapSource(() => null));

  it('表の元の文は、どれも実際の台詞にある。差し込み口は差し替えの後も同じ', () => {
    for (const g of ['away', 'gone'] as const) for (const [k, v] of Object.entries(TWIN_ALT[g])) {
      expect(corpus.includes(JSON.stringify(k)), k).toBe(true);
      expect(v.match(/\{[^}]+\}/g), k).toEqual(k.match(/\{[^}]+\}/g));
    }
  });

  it('同じ棟なら元の文、棟が分かれると away、脱落すると gone の文になる', () => {
    const s = game(castWith(NOIR, NIVEAL));
    setTwinGapSource(() => twinGap(s));
    const near = 'おはよう。お姉様、もう起きてた？';
    const out = 'お姉様と私、ふたりとも祝ってくれてありがとう。';
    expect(twinGap(s)).toBeNull();
    expect(lineText(near)).toBe(near);
    s.actors[NOIR].house = 'prison';
    expect(lineText(near)).toBe(TWIN_ALT.away[near]);
    expect(lineText(out)).toBe(out);
    s.actors[NIVEAL].house = 'prison';
    expect(lineText(near)).toBe(near);
    s.actors[NOIR].alive = false;
    expect(lineText(near)).toBe(TWIN_ALT.away[near]);
    expect(lineText(out)).toBe(TWIN_ALT.gone[out]);
  });

  it('双子の出ていない回では差し替えない', () => {
    expect(twinGap(game(castWith()))).toBeNull();
  });

  it('競技・会話の束（personaLine）も差し替わる', () => {
    setTwinGapSource(() => 'gone');
    for (const [npc, pool] of Object.entries(PERSONA_POOLS)) if (npc === NOIR || npc === NIVEAL) for (const [key, list] of Object.entries(pool)) {
      if (list.length !== 1 || !(list[0] in TWIN_ALT.gone || list[0] in TWIN_ALT.away) || key.includes('#')) continue;
      const got = personaLine(key, npc, { name: 'ダニー' });
      expect(got, key).not.toMatch(/お姉様(は呼ばなくて|と間違えた|の所に行く|には、これから)/);
    }
  });

  it('食事の「お姉様の席」「妹の分」は、相手が脱落しておらず、同じ食卓にいない時だけ', () => {
    const scenesSeen = (alive: boolean, at: NpcId[]) => {
      const seen = new Set<string>();
      for (let seed = 1; seed <= 60; seed++) {
        const s = game(castWith(NOIR, NIVEAL), seed);
        s.day = 4;
        s.actors.hero.house = 'prison';
        s.actors[NOIR].alive = alive;
        const b = mealBeat(s, at);
        if (b?.npc === NIVEAL && b.scene) seen.add(b.scene.id);
      }
      return seen;
    };
    expect(scenesSeen(true, [NIVEAL])).toContain('corner');
    expect(scenesSeen(false, [NIVEAL])).not.toContain('corner');
    expect(scenesSeen(true, [NIVEAL, NOIR])).not.toContain('corner');
  });

  it('ニヴェールの困りごと（姉のコーヒー）は、姉が同じ棟にいる間だけ', () => {
    const picked = (gone: boolean) => Array.from({ length: 80 }, (_, i) => {
      const s = game(castWith(NOIR, NIVEAL), i + 1);
      s.actors[NOIR].alive = !gone;
      return todaysTrouble(s, () => 'dining')?.npc;
    });
    expect(picked(false)).toContain(NIVEAL);
    expect(picked(true)).not.toContain(NIVEAL);
  });
});
