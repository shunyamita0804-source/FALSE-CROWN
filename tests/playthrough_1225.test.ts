/**
 * 2026-12-25 オープニングから結末までの通しで見つけた、つながりの不具合の型。
 */
import { confQuestions, tvOf } from '../src/core/tvshow';
import { faceForTalk } from '../src/world/sim';
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NPC_BY_ID, type NpcId } from '../src/data/characters';
import { clockMinutes, CLOCK } from '../src/core/clock';
import { useNewDay1 } from '../src/core/day1proto';
import { afterOf, aloneToday, applyReaction, hapBefore, metAfterAbyss, noteCoop, pastWing, reactionFor, reactionOpen, recordMainAftermath, walkLine, practice, heroHabit, practiceInviter, barsPartner, finishBars } from '../src/core/aftermath';
import { factMem } from '../src/core/matchFacts';
import { IMPRESSIONS, takeImpression } from '../src/core/matchTalk';
import { askedInKey, sawNightKey, visitGreet, visitReply } from '../src/core/nightCircle';
import { candidateFor, doErrand, evLines, fillTalk, specialFor, talkOf } from '../src/core/talkEvents';
import { placeTitle, roomTitle } from '../src/world/rooms';
import { finishRipple, rippleDue } from '../src/core/ripple';
import { answerMourn, closeAbove } from '../src/core/prisonOut';
import { swapFace } from '../src/ui/loading';
import { canHaveMeal, haveMeal, mealKey } from '../src/app/meal';
import { livingNpcs } from '../src/core/lifeScenes';
import { takeCinRemark } from '../src/core/cin_social';
import { justTalked, noteTalkedWith } from '../src/core/sceneHold';
import { sellUnsure } from '../src/core/sellUnsure';
import { NIGHT_DATA, nightPlan } from '../src/core/nightEvents';
import { answerQuestion, CHAT_QUESTIONS, nextQuestion } from '../src/core/chatq';
import { wallPlan } from '../src/core/lsWall';
import LIFE_JSON from '../src/data/life_scenes.json';
import { leaveFarewell, missOf } from '../src/core/lifeLate';
import { noteAfter, sameDayWords, takeAfter } from '../src/core/afterline';
import AFTER_LINES from '../src/data/after_lines.json';
import { joinAlliance } from '../src/core/bonds';
import { eliminate } from '../src/core/tournament';
import { WING_SCENES } from '../src/core/wing';
import { wingLines } from '../src/core/wingEvents';
import { CHAT_DATA, pickTopic } from '../src/core/approachChat';
import { gatherLine } from '../src/core/gathertalk';
import { sceneAfterRow } from '../src/core/sceneAfter';
import { noteSceneEnd, SCENE_BREATH, sceneBreath } from '../src/core/sceneHold';
import { castScene, dramaOf, DRAMA_SCENES, stageOf, whenOk } from '../src/core/drama';
import { earliestDay, PAIR_SCENES, pendingPairs, scenesOf, timeFits, todaysPair, todaysTrouble, troubleOf } from '../src/core/lifeScenes';
import { sameWingLastNight, sleptLiving } from '../src/core/lastNight';
import { chooseProposal } from '../src/npc/brain';
import { Rng } from '../src/core/rng';
import { addInfo, adjustRel, infoLive, learn, newGame } from '../src/core/state';
import { accuse } from '../src/npc/negotiation';
import { mergeGreeter, mergeSaidKey } from '../src/core/lifeScenes';
import { morningFits } from '../src/core/approachChat';
import { rumorsFor, tradeBack } from '../src/core/topics';
import AFTER_JSON from '../src/data/life_after.json';
import LIFE_1216 from '../src/data/life_scenes_1216.json';
import { mealBeat } from '../src/core/mealScene';
import { rel } from '../src/core/state';
import { addFriend } from '../src/core/friendship';
import type { CharId, GameState } from '../src/core/types';
import { LIVING_TALK, linePool, say, type LineKey } from '../src/npc/lines';
import { tn } from '../src/npc/speech';

const IDS = Object.keys(NPC_BY_ID) as NpcId[];
const KEYS: LineKey[] = ['smalltalk', 'greeting', 'greetAgain'];

describe('時計の止まらない「選ぶ窓」は、段が替わったら閉じられる', () => {
  // インサイトの休憩で、相手の話に返事をしないまま次のお題へ進むと、返事の窓が画面の下に残り、後から出てきた
  it.each(['cinhall', 'parkhall', 'questhall', 'arkchasehall', 'cqhall'])('%s', (f) => {
    const src = readFileSync(`src/ui/games/${f}.ts`, 'utf8');
    const open = [...src.matchAll(/\{ ?pauses: false([^}]*)\}/g)].filter((m) => !/cancel|expire/.test(m[1]));
    expect(open.map((m) => src.slice(Math.max(0, m.index - 160), m.index))).toEqual([]);
  });
});

describe('奈落棟にいる人は、生活棟でしか言えない事を言わない', () => {
  it('どの人にも、奈落棟で言える文が残っている', () => {
    const bad = IDS.flatMap((id) => KEYS.filter((k) => { const p = linePool(id, k); return p.length && p.every((x) => LIVING_TALK.test(x)); }).map((k) => `${id} ${k}`));
    expect(bad).toEqual([]);
  });
  it('雑談・あいさつに、窓・リビング・遊戯室などの話が出ない', () => {
    const bad: string[] = [];
    for (const id of IDS) for (const k of KEYS) for (let i = 0; i < 12; i++) {
      const s = { day: 3, phase: 'night', phaseLeft: 1e5, seed: 11 + i, counter: i, lineHist: {}, today: {}, actors: { [id]: { house: 'prison' } } } as unknown as GameState;
      const x = say(s, id, k);
      if (LIVING_TALK.test(x)) bad.push(`${id} ${x}`);
    }
    expect(bad).toEqual([]);
  });
});

describe('いっしょに奈落マッチへ出た主人公に、どんな競技だったかを説明しない', () => {
  const opening = (heroIn: boolean, match: string) => {
    const got: string[] = [];
    for (let seed = 1; seed <= 30; seed++) {
      const s = useNewDay1(newGame({ gender: 'f', name: '試験 太郎', seed: seed * 97, castMode: 'random' }));
      const npc = (Object.keys(s.actors) as NpcId[]).filter((x) => (x as string) !== 'hero' && IMPRESSIONS[x]);
      const [a, b, c] = npc;
      s.day = 1; s.phase = 'night'; s.phaseLeft = (CLOCK.curfew - CLOCK.merge) * 1000;
      const out = heroIn ? ['hero', a, b, c] : [a, b, c];
      s.today.mainRanking = [...npc.filter((x) => !out.includes(x)), ...(heroIn ? [] : ['hero' as const]), ...out] as never;
      s.today.prisonRanking = out as never;
      for (const x of out) s.actors[x as NpcId].house = 'prison';
      s.actors[c].alive = false;
      factMem(s).prison = { day: 1, match, by: {} } as never;
      const r = takeImpression(s, a);
      if (r?.key === `abyss.${match}`) got.push(`${a}|${r.lines.map((x) => x[0]).join('|')}`);
    }
    return got;
  };
  it('出ていた主人公には感想だけ、出ていない主人公には説明から話す', () => {
    const same = opening(true, 'q05'), other = opening(false, 'q05');
    expect(same.length).toBeGreaterThan(0);
    expect(other.length).toBeGreaterThan(0);
    expect(same.every((x) => x.split('|').length === 2)).toBe(true);
    expect(other.every((x) => x.split('|').length === 3)).toBe(true);
  });
  it('二人組の競技は、組んだ相手かもしれないので話さない', () => {
    expect(opening(true, 'q03')).toEqual([]);
    expect(opening(false, 'q03').length).toBeGreaterThan(0);
  });
  it('感想の文は全員「説明 → 感想」の 2 文', () => {
    for (const [id, p] of Object.entries(IMPRESSIONS)) for (const [k, ls] of Object.entries(p.abyss)) if (/^[pq]\d/.test(k)) for (const [bs] of ls) expect(bs.length, `${id} ${k}`).toBe(2);
  });
});

describe('「昨日の夜、部屋に来た」は、前の夜に生活棟にいた人の話だけ', () => {
  const day = (prison: string[]) => {
    const s = newGame({ gender: 'f', name: '試験 太郎', seed: 77, castMode: 'random' });
    s.day = 2;
    s.history = [{ day: 1, main: 'cin', mainRanking: [], mainScores: {}, prisonGame: 'q05', prisonRanking: prison, prisonScores: {}, eliminated: [], rewards: {} }] as never;
    return s;
  };
  it('前の夜に奈落棟にいた人は false、DAY1 は全員 false', () => {
    expect(sleptLiving(day(['hero']), 'hero')).toBe(false);
    expect(sleptLiving(day(['npc_25_rex']), 'hero')).toBe(true);
    expect(sleptLiving({ ...day([]), day: 1 }, 'hero')).toBe(false);
  });
  it('前の夜に部屋へ来た・部屋にいたと言う出来事には、必ず条件が付いている', () => {
    const said = /(昨日|昨夜|\{ago0\})[^。]{0,8}(部屋に来|部屋に いた|部屋にいた|俺の部屋|わたしの部屋の前|僕の部屋)|昨日の夜さ、.*部屋に来/;
    const missing: string[] = [];
    for (const sc of DRAMA_SCENES) if (said.test(JSON.stringify(sc)) && !sc.when?.slept) missing.push(sc.id);
    for (const p of (LIFE_1216 as unknown as { pairs: { id: string; slept?: string[] }[] }).pairs) if (said.test(JSON.stringify(p)) && !p.slept) missing.push(p.id);
    expect(missing).toEqual([]);
  });
  it('「昨日」見聞きした・頼まれた出来事には、前の夜に同じ棟にいた条件が付いている', () => {
    // 前の日ずっと別の棟にいたのに「昨日、リチャードがモニカにきつい言い方をしていたのを思い出した」と出ていた
    const missing = DRAMA_SCENES.filter((sc) => JSON.stringify(sc).includes('{ago0}') && !sc.when?.near && !sc.when?.slept).map((sc) => sc.id);
    expect(missing).toEqual([]);
    expect(sameWingLastNight(day(['npc_10_kujo']), ['hero', 'npc_10_kujo'])).toBe(false);
    expect(sameWingLastNight(day(['npc_10_kujo', 'hero']), ['hero', 'npc_10_kujo'])).toBe(true);
    expect(sameWingLastNight(day([]), ['hero', 'npc_10_kujo'])).toBe(true);
  });
  it('頼んでいない仕返しは、主人公と相手が前の夜に別の棟なら起きない', () => {
    const sc = DRAMA_SCENES.find((x) => x.id === 'W5')!;
    const run = (prison: string[]) => {
      let n = 0;
      const { history } = day(prison);
      for (let i = 0; i < 20; i++) {
        const s = newGame({ gender: 'm', name: '試験 太郎', seed: i + 1, cast: ['npc_24_watt', 'npc_26_monica', ...sc.roles!.X.from!.filter((x) => x !== 'npc_26_monica')] as NpcId[] });
        s.day = 2; s.phase = 'house'; s.history = history;
        for (const a of Object.values(s.actors)) if (a) a.house = 'living';
        if (castScene(s, sc, {}, Rng.derive(i, 'near'))) n++;
      }
      return n;
    };
    expect(run([])).toBeGreaterThan(0);
    expect(run(['hero'])).toBe(0);
  });
  it('脱落の挨拶で、奈落棟に行かずに済んだ順位を「あと一つ」と決めつけない（7人中6位は、一つ上でも奈落棟だった）', () => {
    expect(readFileSync('src/data/elim_interview.json', 'utf8')).not.toMatch(/一つ上[^"]{0,6}奈落棟/);
  });
  it('前の夜に奈落棟にいた主人公には、レックスの作り話は起きない', () => {
    const sc = DRAMA_SCENES.find((x) => x.id === 'S5')!;
    const run = (prison: string[]) => {
      let n = 0;
      const { history } = day(prison);
      const X = sc.roles!.X.from!;
      for (let i = 0; i < 20; i++) {
        const cast = ['npc_25_rex', ...X, 'npc_24_watt'] as NpcId[];
        const s = newGame({ gender: 'f', name: '試験 太郎', seed: i + 1, cast });
        s.day = 2; s.phase = 'house'; s.history = history;
        for (const a of Object.values(s.actors)) if (a) a.house = 'living';
        if (castScene(s, sc, {}, Rng.derive(i, 'slept'))) n++;
      }
      return n;
    };
    expect(run([])).toBeGreaterThan(0);
    expect(run(['hero'])).toBe(0);
    expect(run(['npc_25_rex'])).toBe(0);
  });
});

describe('会話を終えると押した後', () => {
  it('前の台詞の後始末が、コマンドの並びを戻さない・次の台詞の続きを消さない', () => {
    const src = readFileSync('src/ui/talk.ts', 'utf8');
    const pump = src.slice(src.indexOf('const pumpBeats = '), src.indexOf('/** 1 つの文字列の中の改行ごとに'));
    expect(pump).toMatch(/if \(gen !== beatGen\) return;\s+beatQ\.length = 0;/);
    expect([...pump.matchAll(/^.*classList\.remove\('beat-wait'\).*$/gm)].every((m) => m[0].includes('if (!leaving)'))).toBe(true);
  });
});

describe('「女の子」の話は、同じ棟に別の女性がいる時だけ', () => {
  it('奈落棟が男だけの日には、アレンとレックスの言い合いは起きない', () => {
    const has = (inPrison: string[]) => {
      const s = newGame({ gender: 'm', name: '試験 太郎', seed: 5, cast: ['npc_17_allen', 'npc_25_rex', 'npc_16_yulia', 'npc_03_kurose', 'npc_04_mido', 'npc_05_shiraishi', 'npc_06_kiryu', 'npc_07_tachibana', 'npc_09_asahina', 'npc_24_watt', 'npc_26_monica'] });
      s.day = 7; s.phase = 'house';
      for (const a of Object.values(s.actors)) if (a) a.house = inPrison.includes(a.id) ? 'prison' : 'living';
      return pendingPairs(s).some((x) => x.scene.id === 'pair_allen_rex');
    };
    expect(has(['hero', 'npc_17_allen', 'npc_25_rex'])).toBe(false);
    expect(has(['hero', 'npc_17_allen', 'npc_25_rex', 'npc_16_yulia'])).toBe(true);
  });
});

describe('前の日の競技の話を翌日にする時は、「今日」「いま奈落棟にいる」と言わない', () => {
  // DAY4 の競技の後に「クラウン・ゲート（DAY3）、あなたが上に残れてよかった。私は奈落棟だけど」「今日は残れた」と出ていた
  const NOW = /奈落棟(だけ|だが|です|だよ|だ。|なの|なん|よ|ってのは|とは)|私は下だが/;
  const KEYS_WING = ['cs.open', 'cs2.open', 'sw.open.angry'];
  it('全員の言い方を、奈落棟にいた事を過去の形で言い直せる', () => {
    const rows = KEYS_WING.flatMap((k) => (AFTER_JSON as unknown as { lines: Record<string, string[]> }).lines[k]);
    for (const id of IDS) {
      const f = `src/data/persona/${id}.json`;
      if (!existsSync(f)) continue;
      const a = (JSON.parse(readFileSync(f, 'utf8')) as { after?: Record<string, string> }).after ?? {};
      rows.push(...Object.keys(a).filter((k) => KEYS_WING.includes(k.split('#')[0])).map((k) => a[k]));
    }
    expect(rows.length).toBeGreaterThan(60);
    expect(rows.map(pastWing).filter((x) => NOW.test(x))).toEqual([]);
  });
  it('当日はそのまま、翌日は「昨日の」を付けて話す', () => {
    const s = newGame({ gender: 'f', name: '試験 花子', seed: 3 });
    const n = Object.keys(s.actors).find((x) => x !== 'hero') as NpcId;
    s.day = 3; s.phase = 'house';
    s.actors.hero.house = 'living'; s.actors[n].house = 'prison';
    noteCoop(s, { key: 'x', match: 'クラウン・ゲート', a: n, b: 'hero', kind: 'kept', paid: 0 });
    recordMainAftermath(s, 'クラウン・ゲート');
    const say1 = () => { const r = reactionFor(s, n)!; return [r.role, reactionOpen(s, r)[0].t] as const; };
    const [role, text] = say1();
    expect(role).toBe('helpedHero');
    expect(text).not.toContain('昨日の');
    s.day = 4;
    expect(hapBefore(s, afterOf(s).haps[0])).toBe(true);
    const [, text2] = say1();
    expect(text2).toContain('昨日のクラウン・ゲート');
    expect(text2).not.toMatch(NOW);
  });
});

describe('朝の番組の後の会話', () => {
  it('その朝に流れた放送を「昨日の放送」と言わない', () => {
    const f = readFileSync('src/data/tvshow.json', 'utf8');
    expect(f.slice(f.indexOf('"fallout"')).match(/昨日の(放送|番組)[^"]*/g)).toBeNull();
  });
});

describe('「2人で話す」に応じた人', () => {
  it('話し込む場面に留められない（応じた直後に「やめになった」と出ない）', () => {
    const src = readFileSync('src/app/lifeScenes.ts', 'utf8');
    const hold = src.slice(src.indexOf('function holdIn('), src.indexOf('a.busyUntil = s.simTime + HOLD'));
    expect(hold).toMatch(/engaged\(npc\)[^\n]*a\.goal\?\.target === 'hero'\) return false/);
  });
});

describe('サバイバルのステージの会話', () => {
  it('返事まで済んだ会話は、開き直しても繰り返さない（信頼も二度上がらない）', () => {
    const src = readFileSync('src/ui/games/lshall.ts', 'utf8');
    expect(src).toMatch(/s\.upSaid\?\.\[kind\] !== s\.stage\) await showUp\(/);
    const show = src.slice(src.indexOf('async function showUp('), src.indexOf('async function upEvent('));
    expect(show.indexOf('said();')).toBeGreaterThan(0);
    expect(show.indexOf('said();')).toBeLessThan(show.indexOf('lsTrust('));
  });
});

describe('夜に自分から誘った人', () => {
  it('部屋に来た主人公を「部屋まで、何ですか」と迎えない', () => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: 4, cast: ['npc_24_watt', ...IDS.filter((x) => x !== 'npc_24_watt' && NPC_BY_ID[x] && !['npc_02_julius', 'npc_21_noir', 'npc_22_niveal', 'npc_23_sebastian'].includes(x)).slice(0, 10)] });
    s.day = 10; s.phase = 'night';
    s.flags[sawNightKey(s, 'npc_24_watt')] = 1;
    expect(visitGreet(s, 'npc_24_watt')[0]).toContain('部屋まで、何ですか');
    s.flags[askedInKey(s, 'npc_24_watt')] = true;
    expect(visitGreet(s, 'npc_24_watt')[0]).not.toContain('部屋まで');
  });
});

describe('奈落棟から戻った人の話', () => {
  it('奈落マッチの後の夜にもう話した人は、翌朝に「戻ってきました」と言わない', () => {
    const run = (met: boolean) => {
      const s = newGame({ gender: 'm', name: '試験 太郎', seed: 4 });
      const x = Object.keys(s.actors).find((k) => k !== 'hero') as NpcId;
      s.day = 9; s.phase = 'morning';
      s.actors.hero.house = 'living'; s.actors[x].house = 'living';
      s.friend = { ...s.friend, [x]: 60 };
      s.history.push({ day: 8, mainRanking: [], prisonRanking: [x, 'npc_25_rex'] } as unknown as GameState['history'][number]);
      if (met) s.flags[`heroTalk:8:${x}`] = CLOCK.prison + 60;
      return specialFor(s)?.id;
    };
    expect(run(false)).toBe('spec_prisonBack');
    expect(run(true)).not.toBe('spec_prisonBack');
  });
});

describe('奈落棟の昼の出来事', () => {
  it('昼（14:30〜）の出来事の地の文は「奈落マッチまで、あと少し」と言わない', () => {
    const src = readFileSync('src/data/wing.json', 'utf8');
    expect(src).not.toMatch(/奈落マッチまで、あと少し/);
  });
});

describe('親しい人が脱落した翌日に一人で過ごす人', () => {
  const setup = (seed: number) => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed });
    const [gone, m] = Object.keys(s.actors).filter((k) => k !== 'hero') as NpcId[];
    s.day = 6; s.phase = 'morning';
    s.actors[gone].alive = false; s.actors[gone].eliminatedDay = 5;
    for (const a of Object.values(s.actors)) a.house = 'living';
    adjustRel(s, m, gone, { like: 95 });
    return { s, m };
  };
  it('昼のあいだ、話し込む・はしゃぐ・困りごとの出来事に出さない（「今日は一人にして」の直後に笑って人を誘っていた）', () => {
    let seen = 0;
    for (let seed = 1; seed <= 24; seed++) {
      const { s, m } = setup(seed);
      expect(aloneToday(s)).toBe(m);
      const st = todaysPair(s);
      if (st) { seen++; expect(st.members ?? [st.a, st.b]).not.toContain(m); }
      expect(todaysTrouble(s, () => 'dining')?.npc).not.toBe(m);
      for (const sc of DRAMA_SCENES) {
        if (sc.when?.fallen) continue;
        const v = castScene(s, sc, {}, Rng.derive(seed, sc.id));
        if (v) expect(stageOf(sc, v), sc.id).not.toContain(m);
      }
      // 「一人でいたい」と言った直後に「次は一緒にやろう」と持ちかけない
      adjustRel(s, m, 'hero', { like: 90, trust: 90 });
      for (let i = 0; i < 8; i++) expect(chooseProposal(s, m, 'hero', Rng.derive(seed, `o${i}`))).toBeNull();
      s.phase = 'night';
      expect(aloneToday(s)).toBeNull();
    }
    expect(seen).toBeGreaterThan(3);
  });
  it('一人で過ごす人は朝に決まり、その日のうちに別の人へ替わらない（笑って話した後の 15:00 に「今日は一人でいたい」と言った）', () => {
    const { s, m } = setup(3);
    expect(aloneToday(s)).toBe(m);
    const gone = Object.values(s.actors).find((x) => !x.alive)!.id as NpcId;
    const other = Object.keys(s.actors).find((k) => k !== 'hero' && k !== m && k !== gone) as NpcId;
    s.phase = 'house';
    adjustRel(s, other, gone, { like: 100 });
    adjustRel(s, m, gone, { like: -60 });
    expect(aloneToday(s)).toBe(m);
    s.actors[m].house = 'prison';
    expect(aloneToday(s)).toBeNull();
  });
  it('その人は、最初に話した時に「一人でいたい」と言う（生き残りの礼や明日の約束の後回しにしない）。あとは明るいあいさつも世間話もしない', () => {
    const { s, m } = setup(4);
    afterOf(s).haps.push({ id: 'x1', day: 5, kind: 'survived', a: m, b: Object.values(s.actors).find((x) => !x.alive)!.id } as never);
    adjustRel(s, m, 'hero', { like: 90, trust: 90 });
    expect(reactionFor(s, m)?.role).toBe('mourn');
    s.phase = 'night';
    expect(reactionFor(s, m)?.role).not.toBe('mourn'); // 夜に初めて話した時は、いつもの話から
    const src = readFileSync('src/ui/talk.ts', 'utf8');
    expect(src).toMatch(/else if \(alone && !opts\.event\) hush\(\);/);
    expect(src).toMatch(/if \(alone\) \{ hush\(\); return; \}/);
  });
  it('今日の揉め事・良い出来事に出る人は、同じ日の「話し込む2人」に選ばない（同じ2人の知らせが2つ並んだ）', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const s = newGame({ gender: 'f', name: '試験 花子', seed });
      s.day = 4; s.phase = 'morning';
      const first = todaysPair(s);
      if (!first) continue;
      const cast = first.members ?? [first.a, first.b];
      scenesOf(s).staged = undefined;
      s.drama = { ...(s.drama ?? { queue: [], count: {}, log: [], victims: [], clues: [], proof: 0 }), today: { day: 4, id: 'x', wing: 'living', room: 'talk_room', vars: {}, cast } };
      const next = todaysPair(s);
      for (const n of next?.members ?? (next ? [next.a, next.b] : [])) expect(cast).not.toContain(n);
    }
  });
});

describe('朝の番組と「2人で話す」', () => {
  it('応じた人と自室へ歩いている間は、番組を始めない（始まると「やめになった」と出て、約束が消える）', () => {
    const src = readFileSync('src/app/tvshow.ts', 'utf8');
    const tick = src.slice(src.indexOf('export function showTick('), src.indexOf('void playShow();'));
    expect(tick).toMatch(/if \(pairing\(\) && m < TV\.showUntil[^)]*\) return;/);
    expect(tick.indexOf('pairing()')).toBeLessThan(tick.indexOf('ready(s,'));
  });
});

describe('人数を言う台詞', () => {
  it('残りが少ない日に「上から五人」「もう五人に話した」「十人分」と言う出来事を出さない（5 人になった DAY8 に「上から五人は、隣に座らなかった」と出た）', () => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: 5 });
    s.day = 8; s.phase = 'morning';
    const g1 = DRAMA_SCENES.find((x) => x.id === 'G1')!;
    expect(whenOk(s, g1)).toBe(true);
    for (const a of Object.values(s.actors).filter((x) => x.id !== 'hero').slice(4)) { a.alive = false; a.eliminatedDay = 3; }
    expect(whenOk(s, g1)).toBe(false);
    // 数を言う文がある出来事には、必ず人数の条件を付ける
    for (const sc of DRAMA_SCENES) if (/上から[五六七八]人|下から[三四五]番目/.test(JSON.stringify(sc))) expect(sc.when?.minAlive, sc.id).toBeGreaterThan(7);
    const life = JSON.parse(readFileSync('src/data/life_scenes.json', 'utf8')) as { troubles: Record<string, { minAlive?: number }> };
    for (const [id, x] of Object.entries(life.troubles)) if (/[七八九十]人分/.test(JSON.stringify(x))) expect(x.minAlive, id).toBeGreaterThan(8);
  });
});

describe('出来事の後に続く会話', () => {
  it('話している途中の相手に「さっきぶり！」とあいさつしない（最後に言った文を枠に残す）', () => {
    const src = readFileSync('src/ui/talk.ts', 'utf8');
    const i = src.indexOf('if (carried) {');
    expect(i).toBeGreaterThan(0);
    expect(i).toBeLessThan(src.lastIndexOf("line(talkedToday ? 'greetAgain' : 'greeting')"));
    expect(src.slice(i, i + 400)).toMatch(/\} else if \(pairMode\(\)/);
    expect(readFileSync('src/ui/screens.ts', 'utf8')).toMatch(/storyTail\.set\(/);
  });
  it('「最下位、きついよな」は、本当に最下位だった時だけ（最下位の人が脱落した翌朝、下から2番目の主人公に言わない）', () => {
    for (const last of [true, false]) {
      const s = newGame({ gender: 'm', name: '試験 太郎', seed: 8 });
      const ids = Object.keys(s.actors).filter((k) => k !== 'hero') as NpcId[];
      const gone = ids[0];
      s.day = 7; s.phase = 'morning';
      for (const a of Object.values(s.actors)) a.house = 'living';
      for (const id of ids) addFriend(s, 'hero', id, 60);
      const order = [...ids.slice(1), ...(last ? [gone, 'hero'] : ['hero', gone])] as CharId[];
      s.today.mainRanking = [];
      s.history.push({ day: 6, mainRanking: order, prisonRanking: [] } as never);
      s.actors[gone].alive = false; s.actors[gone].eliminatedDay = 5;
      const T = talkOf(s);
      let hit = false;
      for (let i = 0; i < 40; i++) {
        const e = specialFor(s);
        if (!e) break;
        if (e.id === 'spec_heroLow') { hit = true; break; }
        T.done.push(`${e.id}:${e.npc}`);
      }
      expect(hit).toBe(last);
    }
  });
});

describe('続けて起きる出来事', () => {
  it('同じ2人の出来事を、済んだ後でも同じ日にもう一度並べない（レックスとロザリーの同じやり取りが2つ続いた）', () => {
    let checked = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const s = newGame({ gender: 'f', name: '試験 花子', seed });
      s.day = 3; s.phase = 'house';
      for (const a of Object.values(s.actors)) a.house = 'living';
      const st = todaysPair(s);
      if (!st || st.members) continue;
      const pair = [st.a, st.b];
      // 先に揉め事の方が済んでいた時
      const s2 = newGame({ gender: 'f', name: '試験 花子', seed });
      s2.day = 3; s2.phase = 'house';
      for (const a of Object.values(s2.actors)) a.house = 'living';
      dramaOf(s2).beenDay = 3; dramaOf(s2).been = [pair];
      const other = todaysPair(s2);
      expect(pair.every((n) => (other?.members ?? [other?.a, other?.b]).includes(n))).toBe(false);
      // 先に話し込みの方が済んでいた時
      st.done = true;
      for (const sc of DRAMA_SCENES) {
        if (sc.when?.queue) continue;
        const v = castScene(s, sc, {}, Rng.derive(seed, sc.id));
        if (v) { checked++; expect(stageOf(sc, v).filter((n) => pair.includes(n)).length, sc.id).toBeLessThan(2); }
      }
    }
    expect(checked).toBeGreaterThan(50);
  });
  it('出来事が終わってから、次の出来事が勝手に始まるまで、館の時計で 12 分あける（奈落棟に着いた直後に4つ続いた）', () => {
    noteSceneEnd({ simTime: 100_000 });
    expect(sceneBreath({ simTime: 100_000 })).toBe(true);
    expect(sceneBreath({ simTime: 100_000 + SCENE_BREATH })).toBe(false);
    // 前のセーブの時計が残っていても、別のセーブを止めない
    expect(sceneBreath({ simTime: 5_000 })).toBe(false);
    for (const f of ['lifeScenes', 'drama', 'wingScenes', 'aftermath']) {
      const src = readFileSync(`src/app/${f}.ts`, 'utf8');
      expect(src, f).toMatch(/sceneBreath\(s\)/);
      expect(src, f).toMatch(/noteSceneEnd\((s|G\.state)\)/);
    }
  });
});

describe('地の文の時刻と日数', () => {
  it('夜（19:00〜）の出来事の地の文は「消灯の少し前」と言わない。「二日前から」は DAY3 から', () => {
    expect(readFileSync('src/data/wing.json', 'utf8')).not.toMatch(/消灯の少し前|消灯の合図まで/);
    for (const sc of DRAMA_SCENES) if (/[二2]日前から/.test(JSON.stringify(sc))) expect(sc.when?.minDay ?? 1, sc.id).toBeGreaterThan(2);
  });
});

describe('同じ言い方のくり返し', () => {
  it('同じ人を通して知った「私のことを話したの、あなたですよね」は1回だけ（19:21 と 20:40 に同じ責め方をした）', () => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: 3 });
    s.day = 8; s.phase = 'night';
    const [a, b, c] = Object.keys(s.actors).filter((k) => k !== 'hero') as NpcId[];
    s.ripple = { tells: [], due: [{ k: 'owner', npc: a, d: 8, info: 'i1', other: b }, { k: 'owner', npc: a, d: 8, info: 'i2', other: b }, { k: 'owner', npc: a, d: 8, info: 'i3', other: c }], done: [] } as never;
    const first = rippleDue(s, a)!;
    expect(first.other).toBe(b);
    finishRipple(s, first);
    expect(rippleDue(s, a)?.other).toBe(c); // 別の人から知った分は、別に言いに来る
    finishRipple(s, rippleDue(s, a)!);
    expect(rippleDue(s, a)).toBeNull();
  });
  it('「その話なら、もう聞いた」は、同じ人から1日1回まで（14:41 と 17:35 に同じ台詞を言った）', () => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: 3 });
    s.day = 5; s.phase = 'house';
    const [a, b, c, d] = Object.keys(s.actors).filter((k) => k !== 'hero') as NpcId[];
    s.ripple = { tells: [], due: [], done: [] } as never;
    const i = addInfo(s, { kind: 'deal', text: 'x', truth: true, about: [d], source: 'hero', value: 1, tags: [] });
    finishRipple(s, { k: 'resale', npc: a, d: 5, info: i.id, other: b });
    s.ripple!.tells.push({ i: 'i9', f: c, to: a, d: 5 } as never);
    expect(rippleDue(s, a)).toBeNull();
    expect(readFileSync('src/core/ripple.ts', 'utf8')).toMatch(/done\(s, `resale:day:\$\{s\.day\}:\$\{npc\}`\)\) return null/);
  });
  it('出来事の後の一言は、奈落棟で選んだ中身に合わせる（水を飲んだのに「紅茶は、おいしかった？」と言った）', () => {
    expect(sceneAfterRow('pair_rosalie_rex', true, 2)?.[1]).not.toMatch(/紅茶/);
    expect(sceneAfterRow('pair_mido_kisaragi', true, 1)?.[1]).not.toMatch(/グラス/);
    expect(sceneAfterRow('pair_marlene_monica', true, 2)?.[1]).not.toMatch(/からあげ/);
  });
});

describe('同じ言葉・同じ事の繰り返し', () => {
  it('「席が一つ空くと、場の値段が変わる」は、同じ人が翌朝もう一度言わない', () => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: 5 });
    for (const x of Object.values(s.actors)) x.house = 'living';
    const [who, out1, out2] = livingNpcs(s);
    const like = (a: NpcId, b: NpcId, v: number) => { if (a !== b) s.actors[a].rel[b].like = v; };
    for (const x of livingNpcs(s)) { like(x, out1, 0); like(x, out2, 0); }
    like(who, out1, 90); like(who, out2, 90);
    s.day = 7; s.actors[out1].alive = false; s.actors[out1].eliminatedDay = 6;
    expect(missOf(s)?.who).toBe(who);
    s.day = 8; s.actors[out2].alive = false; s.actors[out2].eliminatedDay = 7;
    expect(missOf(s)?.who).not.toBe(who);
  });
  it('「インサイトは散々だったな」は、同じチームの2人が続けて言わない', () => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: 5 });
    const [a, b, c] = livingNpcs(s);
    s.flags[`cinRemark:${a}`] = `${s.day}|mateLose||`;
    s.flags[`cinRemark:${b}`] = `${s.day}|mateLose||`;
    s.flags[`cinRemark:${c}`] = `${s.day}|mateStar||`;
    expect(takeCinRemark(s, a)?.kind).toBe('mateLose');
    expect(takeCinRemark(s, b)).toBeNull();
    expect(takeCinRemark(s, c)?.kind).toBe('mateStar');
  });
  it('ついさっきまで話していた人の「ずっと座り込んでいるらしい」は、30分たってから届く', () => {
    noteTalkedWith('npc_09_asahina', 100_000);
    expect(justTalked('npc_09_asahina', 105_000)).toBe(true);
    expect(justTalked('npc_09_asahina', 131_000)).toBe(false);
    expect(justTalked('npc_09_asahina', 5_000)).toBe(false); // 別の大会（時計が戻った）
    expect(justTalked('npc_16_yulia', 105_000)).toBe(false);
  });
  it('不確かな話を売る人が「知らねえ」「噂だけに資産を投入する気はない」と言わない（聞かされた側の文）', () => {
    for (const npc of IDS) {
      const usual = (JSON.parse(readFileSync('src/data/dialogue.json', 'utf8')) as { entries: { npcId: string; event: string; text: string }[] }).entries.find((l) => l.npcId === npc && l.event === 'info_uncertain')?.text ?? '';
      expect(sellUnsure(npc, usual), npc).not.toMatch(/知らねえ。|投入する|聞いとく|聞いておく|信じてないから|分からないんですね|なんだな/);
    }
  });
  it('「2人で話す」で歩いている間は、配給や部屋の出来事を割り込ませない（応じてくれた直後に「やめになった」）', () => {
    for (const f of ['aftermath', 'wingScenes', 'lifeScenes', 'drama']) {
      const src = readFileSync(`src/app/${f}.ts`, 'utf8');
      for (const line of src.split('\n').filter((x) => x.includes('sceneBreath(s)'))) expect(line, f).toContain('pairing()');
    }
  });
  it('奈落棟の配給を食べた午後は、15時を過ぎてももう一度食事をしない', () => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: 5 });
    s.actors.hero.house = 'prison'; s.actors.hero.pos.room = 'prison_cells';
    s.day = 7; s.phase = 'house'; s.phaseLeft = 60_000;
    expect(canHaveMeal(s)).toBe(true);
    haveMeal(s, []);
    expect(s.flags['mealHouse:7']).toBe(true); // 15:00 より前に食べても、午後の配給には「食べた」と伝わる
    delete s.flags[mealKey(s)];
    s.flags['rationAte:7'] = true;
    expect(canHaveMeal(s)).toBe(false);
    s.phase = 'night';
    expect(canHaveMeal(s)).toBe(true);
  });
});

describe('話す人の顔の入れ替え', () => {
  it('別の人の絵が届くまでは前の人の顔を見せない・同じ人の表情だけなら消さない', () => {
    const on: Record<string, () => void> = {};
    const im = {
      dataset: {} as Record<string, string>, style: { visibility: '' }, complete: true, src: '',
      getAttribute() { return this.src; }, addEventListener(k: string, f: () => void) { on[k] = f; },
    };
    const el = im as unknown as HTMLImageElement;
    swapFace(el, 'richard.webp', 'npc_04_mido');
    expect(im.style.visibility).toBe('');
    im.complete = false;
    swapFace(el, 'yulia.webp', 'npc_16_yulia');
    expect(im.style.visibility).toBe('hidden');
    on.load();
    expect(im.style.visibility).toBe('');
    swapFace(el, 'yulia_sad.webp', 'npc_16_yulia');
    expect(im.style.visibility).toBe('');
  });
});

describe('脱落した夜に「今は一人にしてくれ」と言った人', () => {
  it('その夜は、話し込む出来事に出ない・まだ始まっていない顔ぶれからも外れる（直後に「はっはっは、愉快だ」と笑い合った）', () => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: 3 });
    s.day = 6; s.phase = 'night';
    for (const x of Object.values(s.actors)) x.house = 'living';
    const st = todaysPair(s)!;
    expect(st).toBeTruthy();
    expect(answerMourn(s, st.a, 'comfort')).toBe('leaveMe');
    expect(aloneToday(s)).toBe(st.a);
    const next = todaysPair(s);
    expect(next?.members ?? [next?.a, next?.b]).not.toContain(st.a);
    s.day = 7; s.phase = 'night';
    expect(aloneToday(s)).toBeNull();
  });
});

describe('もう館にいない人の話', () => {
  it('脱落した2人の約束や噂は、引き換えにも、持ちかける話にも出さない（決勝前夜に、何日も前に脱落した2人の約束を持ちかけた）', () => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: 5 });
    s.day = 10; s.phase = 'night';
    const [a, b, c, d] = Object.keys(s.actors).filter((k) => k !== 'hero') as NpcId[];
    const put = (x: NpcId, y: NpcId) => addInfo(s, { kind: 'deal', text: `${x}と${y}`, truth: true, about: [x, y], source: x, value: 2, tags: [] });
    const i = put(b, c);
    learn(s, a, i.id, 'self', 1);
    expect(infoLive(s, i)).toBe(true);
    expect(tradeBack(s, a)?.id).toBe(i.id);
    learn(s, 'hero', i.id, a, 1);
    expect(rumorsFor(s, d).map((x) => x.id)).toContain(i.id);
    s.actors[b].alive = false; s.actors[c].alive = false;
    delete s.actors.hero.knows[i.id];
    expect(infoLive(s, i)).toBe(false);
    expect(tradeBack(s, a)).toBeNull();
    for (let seed = 1; seed <= 40; seed++) {
      const p = chooseProposal(s, a, 'hero', new Rng({ s: seed }), 'life');
      expect(p?.infoId).not.toBe(i.id);
    }
    // 話しかけての売り買いも同じ決まり（画面の側）
    const talk = readFileSync('src/ui/talk.ts', 'utf8');
    expect(talk.match(/infoLive\(s, i\)/g)?.length).toBe(2);
  });
  it('決勝の2人だけになったら、「今日は一人でいたい」人を置かない（言った直後に、2人の夕食が始まった）', () => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: 6 });
    const ids = Object.keys(s.actors).filter((k) => k !== 'hero') as NpcId[];
    s.day = 11; s.phase = 'morning';
    const [a, b, c, ...rest] = ids;
    for (const id of rest) { s.actors[id].alive = false; s.actors[id].eliminatedDay = 3; }
    s.actors[b].alive = false; s.actors[b].eliminatedDay = 10;
    for (const id of [a, c]) { s.actors[id].house = 'living'; s.actors[id].rel[b]!.like = 90; }
    expect(aloneToday(s)).not.toBeNull();
    for (const k of Object.keys(s.flags)) if (k.startsWith('mournWho')) delete s.flags[k];
    s.actors[c].alive = false; s.actors[c].eliminatedDay = 9;
    expect(aloneToday(s)).toBeNull();
  });
  it('先に夕食を済ませた夜は、2人の食卓の場面で、もう一度食べ始めた事にしない', () => {
    const src = readFileSync('src/app/lateNights.ts', 'utf8');
    expect(src).toMatch(/fed \? 'seatsAfter' : 'seatsNarr'/);
    expect(src).toMatch(/fed \? 'tableAfter' : 'tableNarr'/);
  });
});

describe('いる場所と文', () => {
  it('前室での話の知らせは「シャワー室の前」（男女が一緒にシャワー室にいるように読めた）', () => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: 3 });
    expect(placeTitle(s, 'shower_vestibule')).toMatch(/の前$/);
    expect(placeTitle(s, 'toilet_vestibule')).toMatch(/の前$/);
    expect(placeTitle(s, 'dining')).toBe(roomTitle(s, 'dining'));
  });
  it('言い出した人がその場にいない時は「一緒に声をかけた」と言わない（奈落棟のココと一緒に、生活棟で声をかけた）', () => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: 3 });
    const [a, b] = Object.keys(s.actors).filter((k) => k !== 'hero') as NpcId[];
    const line = () => doErrand(s, { kind: 'helped', from: a, target: b, day: s.day }).lines[0].t;
    s.actors.hero.pos.room = 'dining'; s.actors[b].pos.room = 'dining';
    s.actors[a].pos.room = 'prison_cells';
    expect(line()).not.toMatch(/一緒に/);
    s.actors[a].pos.room = 'dining';
    expect(line()).toMatch(/一緒に/);
  });
});

describe('クラウン・ゲートの公開', () => {
  it('4人目が入ったら顔を小さくして、人数の数字に重ならない（定員超過の「4 / 3」が顔に隠れた）', () => {
    expect(readFileSync('src/ui/games/cgreveal.ts', 'utf8')).toMatch(/toggle\('dense', counts\[g\] > 3/);
    const css = readFileSync('src/ui/games/cgreveal.css', 'utf8');
    const px = (sel: string, k: string) => Number(css.match(new RegExp(`${sel.replace(/\./g, '\\.')}[^{]*\\{[^}]*${k}: (\\d+)px`))?.[1]);
    // ノッチのある iPhone で門の中は縦213（高さ720で組んだ時）。8人で2段
    expect((px('.cgx-slot.dense .cgx-chip .face', 'width') + 30) * 2 + 8).toBeLessThanOrEqual(213);
  });
});

describe('奈落棟の一言と時刻', () => {
  it('奈落棟の空いた寝台の前で「お部屋、もう電気がつかない」と言わない', () => {
    for (const id of IDS.filter((x) => newGame({ gender: 'm', name: '試験 太郎', seed: 3 }).actors[x])) {
      const s = newGame({ gender: 'm', name: '試験 太郎', seed: 3 });
      const gone = (Object.keys(s.actors) as NpcId[]).find((x) => x !== ('hero' as never) && x !== id)!;
      s.day = 5; s.phase = 'morning';
      for (const a of Object.values(s.actors)) if (a.id !== 'hero' && a.id !== id) { a.alive = false; a.eliminatedDay = a.id === gone ? 4 : 1; }
      s.actors.hero.house = s.actors[id].house = 'prison';
      s.actors[id].rel[gone]!.like = 90;
      expect(missOf(s)?.text ?? '').not.toMatch(/部屋|食卓|みんな/);
    }
  });
  it('昼の出来事で「今ごろベッドで寝てんだろうな」と言わない（15:27 に言った）', () => {
    const menu = WING_SCENES.find((x) => x.id === 'wing_menu')!;
    for (const a of IDS) {
      const l = wingLines(menu.pre, { key: 'k', scene: menu, a, b: a, c: a } as never);
      expect(l.map((x) => x.t).join('')).not.toMatch(/寝てん|お風呂|食後の酒|@/);
    }
    const night = WING_SCENES.find((x) => x.when === 'night' && x.pre.some((l) => l.t === '@grumble'))!;
    expect(wingLines(night.pre, { key: 'k', scene: night, a: 'npc_17_allen', b: 'npc_17_allen', c: 'npc_17_allen' } as never).some((l) => /寝てん/.test(l.t))).toBe(true);
  });
});

describe('同じ夜の話・場所の食い違い（DAY4 の通し）', () => {
  it('寝たふりの夜の2人の話は、同じ一言を次の夜に繰り返さない。ほめた後にとがめる締めにしない', () => {
    const [a, b] = ['npc_25_rex', 'npc_16_yulia'] as CharId[];
    const facts = [{ key: 'gave', good: true, about: a }, { key: 'protest', good: false, about: b }];
    const said: string[] = [];
    const nights = [1, 2, 3, 4].map(() => {
      const l = wallPlan(facts, a, b, () => 30, said);
      said.push(...l.map((x) => `${x.who}:${x.key}`));
      return l;
    });
    expect(nights[0].map((x) => x.key)).toEqual(['f.gave', 'agree.plain', 'close.plain']);
    expect(new Set(said).size).toBe(said.length);
    expect(nights[1][0].key).toBe('f.protest');
    expect(nights[3]).toEqual([]);
  });
  it('競技の後に「今日は、一人でいたい」と言った人は、その夜の遊びの卓や深夜ラジオに出ない（18:20 に言って 22:08 に遊んでいた）', () => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: 4 });
    const ids = Object.keys(s.actors).filter((x) => x !== 'hero') as NpcId[];
    s.day = 5; s.phase = 'watch';
    const [who, gone] = ids;
    s.actors[gone].alive = false; s.actors[gone].eliminatedDay = 4;
    const said = () => applyReaction(s, { npc: who, role: 'mourn', key: `mourn:5:${who}`, gone } as never, null);
    said();
    s.phase = 'night';
    expect(aloneToday(s)).toBe(who);
    const p = nightPlan(s, 'bluff', { ignoreDone: true })!;
    expect(p).toBeTruthy();
    for (let d = 5; d < 25; d++) { s.day = d; s.flags[`aloneNight:${d}`] = who; expect(nightPlan(s, 'bluff', { ignoreDone: true })!.people).not.toContain(who); }
    // 朝に聞いた時は、夜には立ち直っている
    s.day = 30; s.phase = 'morning'; said(); s.phase = 'night';
    expect(aloneToday(s)).toBeNull();
  });
  it('雑談の質問は、別の人から今日か昨日に聞かれた物を後回しにする（2日続けて「メダルが余ったら」と聞かれた）', () => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: 4 });
    const ids = Object.keys(s.actors).filter((x) => x !== 'hero') as NpcId[];
    s.day = 5;
    const got: string[] = [];
    for (const id of ids.slice(0, CHAT_QUESTIONS.length)) { const q = nextQuestion(s, id)!; got.push(q.id); answerQuestion(s, id, q.id, 0); }
    expect(new Set(got).size).toBe(CHAT_QUESTIONS.length);
    // 全部聞かれた後でも、質問は止まらない
    expect(nextQuestion(s, ids[CHAT_QUESTIONS.length])).toBeTruthy();
  });
  it('休憩の返事の窓は、休憩が終わった後には開かない（次の休憩まで残っていた）', () => {
    const src = readFileSync('src/ui/games/cinhall.ts', 'utf8');
    expect(src.slice(src.indexOf('const restChoose ='), src.indexOf("t('cin.rest.c.title'"))).toMatch(/phase\(\) !== 'break' \? Promise\.resolve\(null\)/);
  });
  it('脱落した人が出た夜は、前の日にいなくなった人の「最初の日の言葉」を先に思い出さない', () => {
    const at = (today: boolean) => {
      const s = newGame({ gender: 'm', name: '試験 太郎', seed: 4 });
      const ids = Object.keys(s.actors).filter((x) => x !== 'hero') as NpcId[];
      s.day = 5; s.phase = 'night';
      const [who, a, b] = ids;
      s.actors[a].alive = false; s.actors[a].eliminatedDay = 3;
      if (today) { s.actors[b].alive = false; s.actors[b].eliminatedDay = 5; }
      s.actors[who].rel[a]!.like = 90;
      return reactionFor(s, who)?.role;
    };
    expect(at(false)).toBe('recall');
    expect(at(true)).toBeUndefined();
  });
  it('トラップ・ボックスの呼びかけには、主人公の言い方も全部ある（時間切れで代わりに言った時、鍵の名前がそのまま出た）', () => {
    for (const lang of ['ja', 'en']) {
      const d = JSON.parse(readFileSync(`src/locales/${lang}/tb.json`, 'utf8')) as Record<string, string>;
      const keys = Object.keys(d).filter((k) => /^tb\.(call|answer|say)\.\w+$/.test(k) && k !== 'tb.call.pick');
      expect(keys.filter((k) => !d[`${k}.hero`])).toEqual([]);
    }
  });
  it('別の人と組んだ事を打ち明けるのは競技の後か次の日。これから組むような言い方をしない（競技の後に「今日はユリアと組む」と言った）', () => {
    const d = JSON.parse(readFileSync('src/data/ripple.json', 'utf8')) as { people: Record<string, Record<string, [string, string]>>; generic: Record<string, [string, string]> };
    const lines = [...Object.values(d.people), d.generic].flatMap((p) => [p.switch?.[0], p.drift?.[0]]).filter((x): x is string => !!x);
    expect(lines.length).toBeGreaterThan(40);
    expect(lines.filter((x) => /今日は\{other\}(さん|君)?と組む(。|こと)|そっちで行く|そっちに行く|今日はそっち。|先に言っ/.test(x))).toEqual([]);
    expect(readFileSync('src/app/ripple.ts', 'utf8')).toMatch(/due\.d < s\.day \?/);
  });
  it('一人でいたい人に続けて話しかけても、同じ一文だけにならない', () => {
    const ui = JSON.parse(readFileSync('src/locales/ja/ui.json', 'utf8')) as Record<string, string>;
    expect(new Set(['talk.alone', 'talk.alone2', 'talk.alone3'].map((k) => ui[k])).size).toBe(3);
  });
  it('会場の案内は、出したままの物と同じ文を2段に並べない。格子越しの夜話は、離れた房の人とも起きるので「隣の房」と言わない', () => {
    expect(readFileSync('src/ui/hall.ts', 'utf8')).toMatch(/if \(l !== urge\) toastQueue\.push\(l\)/);
    expect((JSON.parse(readFileSync('src/locales/ja/ui.json', 'utf8')) as Record<string, string>)['after.barsNarr']).not.toMatch(/隣の房/);
  });
  it('話す2人は向き合う（招かれた部屋で、相手が背中を向けたまま話していた）。離れている人・座っている人は向きを変えない', () => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: 4 });
    const npc = Object.keys(s.actors).find((x) => x !== 'hero') as NpcId;
    const a = s.actors[npc];
    const h = s.actors.hero;
    const at = (x: number, y: number) => { h.pos = { room: 'dining', x: 10, y: 10, dir: 'down' }; a.pos = { room: 'dining', x, y, dir: 'up' }; a.seat = undefined; a.step = undefined; h.seat = undefined; h.step = undefined; faceForTalk(s, npc); return [a.pos.dir, h.pos.dir]; };
    expect(at(9, 10)).toEqual(['right', 'left']);
    expect(at(11, 11)).toEqual(['left', 'right']);
    expect(at(10, 9)).toEqual(['down', 'up']);
    expect(at(10, 15)).toEqual(['up', 'down']);
    expect(at(15, 10)).toEqual(['up', 'down']);
    expect(readFileSync('src/app/nightCircle.ts', 'utf8')).toMatch(/faceForTalk\(s, owner\)/);
  });
  it('告白部屋は「優勝できると思いますか」を2晩続けて聞かない', () => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: 4 });
    s.day = 9;
    const out = Object.keys(s.actors).filter((x) => x !== 'hero') as NpcId[];
    out.slice(0, -1).forEach((id, i) => { s.actors[id].alive = false; s.actors[id].eliminatedDay = i + 1; });
    s.actors.hero.house = 'prison'; s.actors[out.at(-1)!].house = 'living';
    s.history = [1, 2].map((day) => ({ day, main: 'cin', mainRanking: ['hero'], prisonRanking: [] })) as never;
    expect(confQuestions(s)).toContain('win');
    tvOf(s).conf[8] = [{ kind: 'win', stance: 'humble' }];
    const q = confQuestions(s);
    expect(q.length).toBeGreaterThan(0);
    expect(q).not.toContain('win');
  });
  it('これから奈落マッチで当たる相手に「負けた日は寝るのが一番」と慰めない', () => {
    expect(readFileSync('src/core/approachChat.ts', 'utf8')).toMatch(/!\(samePit && \/寝\/\.test\(topicText\(x\)\)\)/);
  });
  it('奈落マッチから戻った主人公への「おかえり」は1回だけ。前の夜に話した人・決勝の朝は言わない', () => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: 4 });
    const npc = Object.keys(s.actors).find((x) => x !== 'hero') as NpcId;
    s.day = 6;
    expect(metAfterAbyss(s, npc)).toBe(false);
    s.flags[`heroTalk:5:${npc}`] = 15 * 60;
    expect(metAfterAbyss(s, npc)).toBe(false);
    s.flags[`heroTalk:5:${npc}`] = 19 * 60 + 20;
    expect(metAfterAbyss(s, npc)).toBe(true);
    s.day = 11;
    expect(metAfterAbyss(s, npc)).toBe(true);
    expect(readFileSync('src/core/matchTalk.ts', 'utf8')).toMatch(/w === 'morning' && !s\.flags\[backGreeted\(s, npc\)\] && !metAfterAbyss\(s, npc\)/);
  });
  it('フォートで砦の結果を見ている間は、相談が始まっていても操作盤を重ねない', () => {
    const src = readFileSync('src/ui/games/fort.ts', 'utf8');
    expect(src).toMatch(/if \(this\.playing \|\| this\.reading \|\|/);
    expect(src).toMatch(/private leaveClose\(\): void \{\n    this\.reading = false;/);
  });
  it('試合の後、元チームの2人のやり取りは1組ずつ（何組もの吹き出しが同時に出て重ならない）', () => {
    const src = readFileSync('src/app/lifeScenes.ts', 'utf8');
    expect(src).toMatch(/if \(cinChatEnd > s\.simTime[^\n]*return;\n  const c = dueCinChat/);
    expect(src).toMatch(/cinChatEnd = s\.simTime \+ CHAT_REPLY \+ 4600/);
  });
  it('約束の乗り換えが見えるのは、会場に着いてから', () => {
    const src = readFileSync('src/app/game.ts', 'utf8');
    expect(src).toMatch(/await runGather\(g\);\n\s*if \(!prison\) switchPledges\(s\);/);
  });
  it('もう奈落棟にいる人は「次で奈落棟かも」と言わない', () => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: 4 });
    s.day = 7;
    for (const npc of IDS.filter((x) => s.actors[x])) {
      const all = () => evLines('spec_lowest', npc, 'open').map((x) => fillTalk(s, x, { id: 'spec_lowest', npc })).join('');
      s.actors[npc].house = 'prison';
      expect(all()).not.toMatch(/奈落棟/);
      s.actors[npc].house = 'living';
      expect(all()).toMatch(/奈落棟/);
    }
  });
  it('「おはよう」の話は、9:00 までの、その日はじめて話す時だけ。奈落棟で朝ごはんに誘わない', () => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: 4 });
    const npc = Object.keys(s.actors).find((x) => x !== 'hero') as NpcId;
    s.day = 7; s.phase = 'morning'; s.phaseLeft = 1e9; // 6:00
    const early = morningFits(s, npc, 'おはよう。早いね。');
    s.flags[`heroTalk:7:${npc}`] = 420;
    expect([early, morningFits(s, npc, 'おはよう。早いね。')]).toEqual([true, false]);
    s.actors.hero.house = 'prison';
    expect(morningFits(s, npc, '朝ごはん食べた？')).toBe(false);
    expect(readFileSync('src/ui/talk.ts', 'utf8')).toMatch(/const gm = !metToday && /);
  });
  it('奈落マッチの差が開いていた夜は「ほんの少しの差だった」と言わない', () => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: 4 });
    s.today.prisonRanking = ['hero', 'npc_25_rex', 'npc_05_shiraishi'] as CharId[];
    const at = (rex: number) => { s.today.prisonScores = { hero: 16, npc_25_rex: rex, npc_05_shiraishi: -1 } as never; return closeAbove(s, 'npc_05_shiraishi' as CharId); };
    expect(at(11)).toBe(false);
    expect(at(1)).toBe(true);
    s.today.prisonScores = undefined;
    expect(closeAbove(s, 'npc_05_shiraishi' as CharId)).toBe(true);
  });
  it('「遊戯室で、…」と始まる出来事は、その部屋でだけ起きる（リビングにいるのに遊戯室の話が始まった）', () => {
    const PLACE: Record<string, string> = { 遊戯室: 'game_room', 談話室: 'talk_room', 書斎: 'study', 食卓: 'dining', リビング: 'dining' };
    const bad: string[] = [];
    const walk = (o: unknown, id = ''): void => {
      if (Array.isArray(o)) { o.forEach((x) => walk(x, id)); return; }
      if (!o || typeof o !== 'object') return;
      const x = o as { id?: string; rooms?: string[]; pre?: { s: string; t: string }[] };
      const me = x.id ?? id;
      if (x.rooms && x.pre) for (const l of x.pre) {
        if (l.s !== 'narrator') continue;
        const at = Object.keys(PLACE).find((k) => new RegExp(`^(夜の)?${k}(で|に)、`).test(l.t));
        if (at && x.rooms.some((r) => r !== PLACE[at])) bad.push(`${me}: ${l.t.slice(0, 20)}`);
      }
      for (const v of Object.values(x)) walk(v, me);
    };
    for (const f of [LIFE_JSON, LIFE_1216]) walk(f);
    expect(bad).toEqual([]);
  });
});

describe('同じ話・同じ一言・同じ約束のくり返し', () => {
  it('もう知っている話を告げても、同じ文の「新しい情報」が主人公に届かない', () => {
    const s = newGame({ gender: 'f', name: '試験', seed: 5 });
    const info = addInfo(s, { kind: 'betrayal', text: '試しの話', truth: true, about: ['npc_24_watt'], source: 'world', value: 1, tags: [] });
    learn(s, 'hero', info.id, 'self', 1);
    const count = () => (s.notices ?? []).length;
    const n0 = count(), i0 = Object.keys(s.infos).length;
    accuse(s, 'hero', 'npc_05_shiraishi', 'npc_24_watt', info.text, false, true);
    expect(count()).toBe(n0);
    expect(Object.keys(s.infos).length).toBe(i0);
    expect(s.actors.npc_05_shiraishi.knows[info.id]?.from).toBe('hero');
    // 主人公が自分で言い出した話も、本人には届かない（相手には伝わる）
    accuse(s, 'hero', 'npc_05_shiraishi', 'npc_24_watt', '作り話', true, true);
    expect(count()).toBe(n0);
    expect(Object.keys(s.infos).length).toBe(i0 + 1);
  });
  it('合流の時間に声をかける人は、前に言った一言をくり返さない', () => {
    const s = newGame({ gender: 'f', name: '試験', seed: 5 });
    const [a, b] = livingNpcs(s);
    s.actors[a].house = 'prison'; s.actors[b].house = 'prison';
    const f = (n: string) => (n === a ? 60 : n === b ? 40 : 0);
    const g = mergeGreeter(s, f, () => false)!;
    expect(g.npc).toBe(a);
    s.flags[mergeSaidKey(g.npc, g.text)] = true;
    const g2 = mergeGreeter(s, f, () => false)!;
    expect(g2.npc).toBe(b);
    s.flags[mergeSaidKey(g2.npc, g2.text)] = true;
    expect(mergeGreeter(s, f, () => false)).toBeNull();
  });
  it('もう明日の約束がある相手とは、奈落棟で同じ約束をもう一度交わさない', () => {
    const src = readFileSync('src/app/aftermath.ts', 'utf8');
    const body = src.slice(src.indexOf('async function pactScene'), src.indexOf('function pactMade'));
    expect(body.match(/pledged\(s, (withNpc|n), 'hero'\)/g)?.length).toBe(2);
  });
});

describe('画面の端・下の窓に隠れる', () => {
  // 奈落棟の門の前など部屋の下の端で話すと、カメラが端で止まって2人とも会話の窓の後ろに隠れていた
  it('部屋の下の端で話す時も、会話の間だけカメラを上げて人を窓の上に出す', () => {
    const src = readFileSync('src/scenes/FieldScene.ts', 'utf8');
    expect(src).toMatch(/this\.liftBounds\(talking && /);
    expect(src).toMatch(/cam\.setBounds\(b\.x, b\.y, b\.width, b\.height \+ this\.talkLift\)/);
  });
  it('結果の表で、単位のある数（10ステージなど）は1行で入る幅があり、左の残高とくっつかない', () => {
    const css = readFileSync('src/style.css', 'utf8');
    const m = css.match(/\.rank-list\.with-unit \.rank[^{]*\{ grid-template-columns: ([^;]+);/);
    const last = Number(m?.[1].trim().split(/\s+/).at(-1)?.replace('px', ''));
    expect(last).toBeGreaterThanOrEqual(120);
  });
  it('寝室の一言は、左に重なる自分のゲージの板をよけて出る', () => {
    const src = readFileSync('src/ui/games/lsbed.ts', 'utf8');
    expect(Number(src.match(/const BUBBLE_LEFT = (\d+)/)?.[1])).toBeGreaterThanOrEqual(80);
    expect(src).toContain('Math.max(BUBBLE_LEFT');
  });
  it('会話の上の帯に、同じ約束の札を2つ並べない', () => {
    expect(readFileSync('src/ui/talk.ts', 'utf8')).toContain('new Set(deals.map((d) => dealLabel(d.kind)))');
  });
  it('会話の窓が開いている間と、スクリーンが横に外れている所では、カメラを上へ寄せない', () => {
    const src = readFileSync('src/scenes/FieldScene.ts', 'utf8');
    expect(src).toMatch(/if \(sb && !talking && inView && /);
  });
});

// 顔ぶれを抽選する（全体の一覧が書き換わる）ので、このファイルのいちばん最後に置く
describe('奈落マッチの読み', () => {
  it('「今夜は○○が一番危ない」と言いに来るのは、1日に1人だけ', () => {
    let two = 0, one = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const s = newGame({ gender: 'm', name: '試験 太郎', seed, castMode: 'random' });
      s.day = 4; s.phase = 'house';
      const ids = Object.keys(s.actors).filter((k) => k !== 'hero') as NpcId[];
      for (const id of ids) { s.actors[id].house = 'prison'; addFriend(s, 'hero', id, 30); }
      s.actors.hero.house = 'prison';
      s.today.mainRanking = [...ids, 'hero'];
      s.phaseLeft = 200_000;
      const n = ids.filter((id) => pickTopic(s, id)?.key === 'd:vote').length;
      if (n > 1) two++;
      if (n === 1) one++;
    }
    expect(two).toBe(0);
    expect(one).toBeGreaterThan(0);
  });
});

describe('決勝前夜までの通し（6回目）', () => {
  // 気持ちを伝えた14分後に「先日の件なら、忘れてはおらんよ」、組む約束の20分後に「この前の話、本気だからな」と言っていた
  it('出来事の一言は、その日のうちなら「この前」「先日」と言わない', () => {
    const s = newGame({ castMode: 'classic' } as never);
    s.day = 5;
    const n = Object.keys(s.actors).find((x) => x !== 'hero') as NpcId;
    noteAfter(s, n, { id: 'x', tone: 'light', lines: [['この前の話、本気だからな。']] });
    expect(takeAfter(s, n)?.sameDay).toBe(0);
    noteAfter(s, n, { id: 'y', tone: 'light', lines: [['この前の話、本気だからな。']] });
    s.day += 1;
    expect(takeAfter(s, n)?.sameDay).toBeUndefined();
    const all = Object.values(AFTER_LINES as unknown as Record<string, unknown>).flatMap((o) => (o && typeof o === 'object' && !Array.isArray(o) ? Object.values(o) : []))
      .map((v) => (Array.isArray(v) ? String(v[0]) : '')).filter((x) => /この前|先日/.test(x));
    expect(all.length).toBeGreaterThan(40);
    for (const x of all) for (const m of [10, 400]) expect(sameDayWords(x, m)).not.toMatch(/この前|先日/);
    expect(sameDayWords('先日の件なら、忘れてはおらんよ。', 14)).toBe('先ほどの件なら、忘れてはおらんよ。');
  });
  // 決勝前夜にもらった手紙に、先に脱落した2人の「同盟を組んでいる」が書いてあった
  it('置き土産の手紙に、もう館にいない人の同盟を書かない', () => {
    const make = (gone: boolean) => {
      const s = newGame({ castMode: 'classic' } as never);
      const [out, a, b] = Object.keys(s.actors).filter((x) => x !== 'hero') as NpcId[];
      (s.friend ??= {})[out] = 80;
      const al = joinAlliance(s, a, b);
      s.actors[out].knows[al.infoId!] = { conf: 1, from: 'self', day: 1 } as never;
      if (gone) eliminate(s, a);
      eliminate(s, out);
      return leaveFarewell(s, out);
    };
    expect(make(false)?.allianceInfo).toBeTruthy();
    expect(make(true)?.allianceInfo).toBeNull();
  });
  // 奈落棟には自分の部屋も扉も無いのに「部屋に戻ると、扉の下に手紙が挟まっていた」
  it('奈落棟で受け取る手紙は、寝台の枕元に置いてある', () => {
    const ja = JSON.parse(readFileSync('src/locales/ja/ui.json', 'utf8')) as Record<string, string>;
    expect(ja['late.letterFoundPrison']).not.toMatch(/部屋|扉/);
    expect(readFileSync('src/app/lifeLate.ts', 'utf8')).toMatch(/house === 'prison' \? 'late\.letterFoundPrison'/);
  });
  // 共用部屋へ出た時の案内が、戻った寝室の一言の上に重なって読めなかった（844×390）
  it('サバイバルの寝室へ戻った時・一言を読む時は、出ている案内を片づける', () => {
    const src = readFileSync('src/ui/games/lsbed.ts', 'utf8');
    expect(src.match(/async function back\(\) \{[\s\S]*?\n  \}/)?.[0]).toContain('clearToasts()');
    expect(src.match(/function openRead\(\) \{[\s\S]*?\n  \}/)?.[0]).toContain('clearToasts()');
  });
  // 決勝の題の出そろう前に進むと、相手の一言が消えないまま、駒を選ぶ窓の題と札にかぶさっていた
  it('決勝：消えない一言は、もう次の場面へ進んでいたら出さない', () => {
    const src = readFileSync('src/ui/games/fin.ts', 'utf8');
    const stay = [...src.matchAll(/\n( *this\.say\([^\n]*, true\);[^\n]*)/g)].filter((m) => !m[1].includes('key, true'));
    expect(stay.length).toBeGreaterThanOrEqual(4);
    for (const m of stay) expect(src.slice(Math.max(0, m.index - 80), m.index), m[1]).toMatch(/if \(q\.dead\) return;$/);
    for (const g of src.matchAll(/this\.next\(\); \}, \{ cls: 'fn-go'([^}]*)\}/g)) expect(g[1]).toContain('pointer-events:none');
  });
  // 着いた初日の昼に「エミリー、昨日だいぶへこんでたろ」と言っていた
  it('最下位だった人を心配する話は、その日の競技の後なら「昨日」と言わない', () => {
    const s = newGame({ castMode: 'classic' } as never);
    const [npc, target] = Object.keys(s.actors).filter((x) => x !== 'hero') as NpcId[];
    const src = '{target}、昨日だいぶへこんでたろ。';
    s.today.mainRanking = Object.keys(s.actors) as CharId[];
    expect(fillTalk(s, src, { id: 'calc_low', npc, target })).toContain('さっきだいぶ');
    s.today.mainRanking = [];
    expect(fillTalk(s, src, { id: 'calc_low', npc, target })).toContain('昨日だいぶ');
  });
});

describe('窓の決まりごとが、開く時に落ちない', () => {
  it('openLayer は Layer の項目を全部写す（onExpire を写し忘れ、段が替わっても「返す」の窓が残っていた）', () => {
    const src = readFileSync('src/ui/dom.ts', 'utf8');
    const body = /export interface Layer \{([\s\S]*?)\n\}/.exec(src)![1];
    const fields = [...body.matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]).filter((f) => f !== 'el');
    expect(fields).toContain('onExpire');
    const made = /const layer: Layer = \{([^\n]*)\};/.exec(src)![1];
    for (const f of fields) expect(made, f).toContain(`${f}: opts.${f}`);
  });
});

describe('インサイト：段が替わって閉じた会話の続きで、次の窓を開かない', () => {
  it('台詞を読むのを待った後の選ぶ窓は、会話が閉じていたら出さない（「返す」が閉じた直後に「組む」が開いた）', () => {
    const src = readFileSync('src/ui/games/cinhall.ts', 'utf8');
    // 押すのを待った直後に選ぶ窓を開く所は、必ず間に gone を見る
    expect(src).not.toMatch(/await beat\(api\);\n\s*(const|let) \w+ = await choose/);
    expect(src).toMatch(/const offerDeal = async \([^\n]*\n\s*if \(gone\(api\)\) return;/);
    expect(src).toMatch(/if \(gone\(api\) \|\| !wantsDeal\(npc\)\) return;\n\s*const kind = pitchesNow/);
    expect(readFileSync('src/ui/talk.ts', 'utf8')).toMatch(/const hallApi = \{[^\n]*closed: \(\) => closed/);
  });
});

describe('会ったその日に「昨日」「初日の」の話をしない（v0.258.1 の通し：DAY1 の夜に「それ、きのうの夜にもやってたよ」）', () => {
  const said = (sc: (typeof PAIR_SCENES)[number], prison: boolean) => {
    const p = prison ? sc.prison : undefined;
    return [...(p?.pre ?? sc.pre), ...(p?.options ?? sc.options).flatMap((o) => [{ t: o.label }, ...o.lines])].map((l) => l.t).join();
  };
  it('棟で居合わせる出来事と困りごとは、台詞の日付に合う日からだけ起きる', () => {
    const s = newGame({ castMode: 'classic' } as never);
    let held = 0;
    for (const sc of PAIR_SCENES) for (const wing of ['living', 'prison'] as const) {
      if (wing === 'prison' && !sc.prison) continue;
      const t = said(sc, wing === 'prison');
      s.day = 1;
      if (/昨日|きのう|昨夜|初日の/.test(t)) { held++; expect(timeFits(s, sc, wing), sc.id).toBe(false); }
      s.day = 2;
      if (/三日連続/.test(t)) expect(timeFits(s, sc, wing), sc.id).toBe(false);
    }
    expect(held).toBeGreaterThan(10);
    expect(earliestDay(troubleOf('npc_07_tachibana')!.pre.map((l) => l.t).join())).toBe(2);
    for (let seed = 1; seed <= 60; seed++) {
      const g = newGame({ castMode: 'classic', seed } as never);
      const npc = todaysTrouble(g, () => 'dining')?.npc;
      if (npc) expect(earliestDay(troubleOf(npc)!.pre.map((l) => l.t).join()), npc).toBe(1);
    }
  });
  it('「昨日の夜は◯◯って言ってた」は、前の夜に同じ棟にいた2人だけ', () => {
    const sc = PAIR_SCENES.find((x) => x.id === 'pair_tachibana_asahina')!;
    const s = newGame({ castMode: 'classic' } as never);
    s.day = 3;
    const down = (ids: string[]) => { s.history = [{ day: 2, prisonRanking: ids }] as never; return timeFits(s, sc, 'living'); };
    expect(down([])).toBe(true);
    expect(down([sc.a!])).toBe(false);
    expect(down([sc.a!, sc.b!])).toBe(true);
  });
  it('相手から話しかけてくる話も、集合前の一言も、DAY1 には「昨日」と言わない', () => {
    let n = 0;
    for (const npc of IDS) for (let seed = 1; seed <= 6; seed++) {
      const s = newGame({ gender: 'f', name: '試験 太郎', seed, castMode: 'random' });
      if (!s.actors[npc]) continue;
      expect(gatherLine(s, npc, 'observe', 'エマ'), npc).not.toMatch(/昨日/);
      s.today.mainRanking = Object.keys(s.actors).reverse() as CharId[];
      s.phase = 'night';
      const tp = pickTopic(s, npc, true)?.topic;
      if (!tp) continue;
      n++;
      expect(JSON.stringify([tp.lines, tp.replies]), `${npc} ${tp.id}`).not.toMatch(/昨日|昨夜|君らしくな/);
    }
    expect(n).toBeGreaterThan(20);
    expect(Object.keys(CHAT_DATA.npcs).length).toBeGreaterThan(10);
  });
});

describe('言葉と起きた事が合う（v0.258.1 の通し）', () => {
  it('「こ、この前は」を今日の言い方に直す時は、言いよどみの字もそろえる（「こ、さっきは」と言っていた）', () => {
    expect(sameDayWords('こ、この前は、断られちゃいましたね。', 10)).toBe('さ、さっきは、断られちゃいましたね。');
    expect(sameDayWords('こ、この前は、断られちゃいましたね。', 300)).toBe('き、今日は、断られちゃいましたね。');
    const texts = JSON.stringify(AFTER_LINES).match(/([ぁ-ん])、(この前|先日)/g) ?? [];
    for (const x of texts.filter((t) => t.startsWith('こ、') || t.startsWith('せ、'))) expect(sameDayWords(x, 10), x).not.toMatch(/^(こ、さ|せ、先ほど.*せ、こ)/);
  });
  it('「このまま一人に走られたら」と狙われるのは、順位が上の人だけ（奈落棟の11位の人が狙われていた）', () => {
    const src = readFileSync('src/core/talkEvents.ts', 'utf8');
    expect(src).toMatch(/rk\.indexOf\(target\) >= Math\.max\(3, Math\.ceil\(rk\.length \/ 2\)\)\) return null/);
  });
  it('奈落棟の不満の一言は、同じ人が2つの出来事で繰り返さない', () => {
    const s = newGame({ castMode: 'classic' } as never);
    const sc = WING_SCENES.find((x) => x.when !== 'house')!;
    const st = (key: string) => ({ key, a: 'npc_04_mido', b: 'npc_05_shiraishi', scene: sc }) as never;
    const line = [{ s: 'a', t: '@grumble' }];
    expect(wingLines(line, st('one'), s)[0].s).toBe('npc_04_mido');
    expect(wingLines(line, st('one'), s)[0].s).toBe('npc_04_mido');
    expect(wingLines(line, st('two'), s)[0].s).toBe('narrator');
  });
  it('今夜また一人去った後は、前の日に去った人の話を持ち出さない', () => {
    let before = 0;
    for (const npc of IDS) for (let seed = 1; seed <= 4; seed++) {
      const s = newGame({ gender: 'f', name: '試験 太郎', seed, castMode: 'random' });
      const ids = Object.keys(s.actors).filter((x) => x !== 'hero' && x !== npc) as CharId[];
      if (!s.actors[npc]) continue;
      s.day = 2;
      s.phase = 'night';
      s.history = [{ day: 1, eliminated: [ids[0]], prisonRanking: [ids[0]], mainRanking: [] }] as never;
      s.actors[ids[0]].alive = false;
      if (pickTopic(s, npc, true)?.key === 'd:gone') before++;
      s.today.prisonRanking = [ids[1], ids[2], ids[3]];
      expect(pickTopic(s, npc, true)?.key, npc).not.toBe('d:gone');
    }
    expect(before).toBeGreaterThan(5);
  });
});

describe('狙われている話を耳にできる人', () => {
  it('狙っている人と別の棟で寝た人は「今日キミを落とそうって話してた」と言わない', () => {
    const s = newGame({ gender: 'f', name: '試験 太郎', seed: 3, castMode: 'random' });
    const [a, b, c] = Object.keys(s.actors).filter((x) => x !== 'hero') as NpcId[];
    s.day = 6;
    s.phase = 'morning';
    (s.friend ??= {})[c] = 60;
    talkOf(s).aims.push({ target: 'hero', by: [a, b], day: 5 } as never);
    s.history = [{ day: 5, eliminated: [], prisonRanking: ['hero', c], mainRanking: [a, b, 'hero', c] }] as never;
    expect(candidateFor(s, 'calc_warn', c)).toBeNull();
    s.history = [{ day: 5, eliminated: [], prisonRanking: ['hero', c, a], mainRanking: [b, 'hero', c, a] }] as never;
    expect(candidateFor(s, 'calc_warn', c)).not.toBeNull();
  });
});

describe('昨日の夜の廊下の話', () => {
  it('前の夜を奈落棟で過ごした人は「昨日の夜、廊下で…」と言わない', () => {
    const s = newGame({ gender: 'f', name: '試験 太郎', seed: 3, castMode: 'random' });
    s.day = 4;
    s.phase = 'house';
    const id = 'npc_26_monica' as NpcId;
    const heard = () => Array.from({ length: 12 }, () => say(s, id, 'info_offer')).some((x) => x.includes('昨日の夜、廊下'));
    s.history = [{ day: 3, eliminated: [], prisonRanking: [id], mainRanking: [] }] as never;
    expect(heard()).toBe(false);
    s.history = [{ day: 3, eliminated: [], prisonRanking: [], mainRanking: [] }] as never;
    expect(heard()).toBe(true);
  });
});

describe('救いの鍵で助けられた人の順位の話', () => {
  it('下位だったのに「真ん中」と言わない', () => {
    let seen = 0;
    for (const npc of IDS) {
      const s = newGame({ gender: 'f', name: '試験 太郎', seed: 5, castMode: 'random' });
      if (!s.actors[npc]) continue;
      const others = (Object.keys(s.actors) as CharId[]).filter((x) => x !== 'hero' && x !== npc);
      s.day = 6;
      s.phase = 'night';
      for (const a of Object.values(s.actors)) a.house = [others[3], others[4]].includes(a.id) ? 'prison' : 'living';
      s.today.mainMatch = 'cbank';
      s.today.mainRanking = ['hero', ...others.slice(0, 4), npc, others[4]] as never;
      for (const x of others.slice(5)) s.actors[x].alive = false;
      const all = new Set<string>();
      for (let i = 0; i < 6; i++) { const t = pickTopic(s, npc); if (!t) break; all.add(`${t.key} ${JSON.stringify(t)}`); }
      if (all.size) seen++;
      expect([...all].filter((x) => x.startsWith('d:recap')), npc).toEqual([]);
    }
    expect(seen).toBeGreaterThan(3);
  });
});

describe('棟へ歩く時のつぶやき', () => {
  it('前の夜も上で寝た人は「今日はちゃんとしたベッドで」「上に戻れました」と言わない', () => {
    for (const id of ['npc_03_kurose', 'npc_05_shiraishi'] as NpcId[]) {
      const s = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => newGame({ gender: 'f', name: '試験 太郎', seed, castMode: 'random' })).find((x) => x.actors[id])!;
      s.day = 4;
      s.phase = 'house';
      s.actors[id].house = 'living';
      s.history = [{ day: 3, eliminated: [], prisonRanking: [], mainRanking: [] }] as never;
      expect(walkLine(s, id)).not.toMatch(/ちゃんとした|戻れ/);
      s.history = [{ day: 3, eliminated: [], prisonRanking: [id], mainRanking: [] }] as never;
      expect(walkLine(s, id)).toMatch(/ちゃんとした|戻れ/);
    }
  });
});

describe('下位どうしの誘い', () => {
  it('ちょうど真ん中の順位の人は「俺ら、仲良く下の方に並んでた」と言わない', () => {
    const s = newGame({ gender: 'f', name: '試験 太郎', seed: 4, castMode: 'random' });
    s.day = 7;
    s.phase = 'morning';
    const seven = (Object.keys(s.actors).filter((x) => x !== 'hero') as NpcId[]).slice(0, 6);
    for (const x of Object.keys(s.actors) as NpcId[]) if (x !== ('hero' as never) && !seven.includes(x)) s.actors[x].alive = false;
    const [a, b, c, mid, d, e] = seven;
    s.history = [{ day: 6, eliminated: [], prisonRanking: [], mainRanking: [a, b, c, mid, 'hero', d, e] }] as never;
    expect(candidateFor(s, 'calc_pact', mid)).toBeNull();
    expect(candidateFor(s, 'calc_pact', d)).not.toBeNull();
  });
});

describe('夜の訪問の受け答え', () => {
  it('去った人のことで落ち込んでいる夜は、「明日のこと」に「わくわくしてる」と答えない', () => {
    const s = newGame({ gender: 'f', name: '試験 太郎', seed: 2, castMode: 'random' });
    s.day = 5;
    s.phase = 'night';
    for (const id of (Object.keys(s.actors) as NpcId[]).filter((x) => x !== ('hero' as never))) {
      const usual = visitReply(s, id, 'tomorrow');
      s.flags['mournOut:5'] = id;
      expect(visitReply(s, id, 'tomorrow')).not.toBe(usual);
      expect(visitReply(s, id, 'tomorrow')).not.toMatch(/わくわく|楽しみ|俺が勝つ/);
      delete s.flags['mournOut:5'];
    }
  });
});

describe('奈落棟の献立の知らせ', () => {
  it('3人しかいない夜でも合う文にする（「何人かは黙ってうなずいていた」を出さない）', () => {
    expect(readFileSync('src/data/wing.json', 'utf8')).not.toMatch(/何人か/);
  });
});

describe('負けた日の慰め', () => {
  it('奈落マッチを控えた奈落棟で「寝るのが一番」「飲み物を取ってくる」と慰めない。昼に「負けた夜」と言わない', () => {
    expect(JSON.stringify(CHAT_DATA)).not.toMatch(/負けた夜は(しんどい|、無理|、一人)/);
    let bad = 0;
    for (let seed = 1; seed <= 25; seed++) {
      const s = newGame({ gender: 'm', name: '試験 太郎', seed, castMode: 'random' });
      s.day = 4;
      s.phase = 'house';
      s.phaseLeft = 100_000;
      expect(clockMinutes(s)).toBeLessThan(CLOCK.prison);
      const npcs = (Object.keys(s.actors) as CharId[]).filter((x) => x !== 'hero') as NpcId[];
      s.today.mainRanking = [...npcs, 'hero'];
      s.actors.hero.house = 'prison';
      for (const id of npcs) {
        s.actors[id].house = 'prison';
        (s.friend ??= {})[id] = 60;
        for (let i = 0; i < 40; i++) {
          const p = pickTopic(s, id);
          if (!p) break;
          if (p.topic.id !== 'hero_bad') continue;
          bad++;
          expect(JSON.stringify(p.topic), id).not.toMatch(/寝る|眠って|一杯|飲み物|お茶|缶コーヒー/);
        }
      }
    }
    expect(bad).toBeGreaterThan(0);
  });
});

describe('奈落棟の午後の話', () => {
  const pit = (id: NpcId, seed: number): GameState | null => {
    const s = newGame({ gender: 'f', name: '試験 太郎', seed, castMode: 'random' });
    if (!s.actors[id]) return null;
    s.day = 9;
    s.phase = 'house';
    s.phaseLeft = 100_000;
    const others = (Object.keys(s.actors) as CharId[]).filter((x) => x !== 'hero' && x !== id) as NpcId[];
    for (const x of others.slice(2)) s.actors[x].alive = false;
    s.today.mainRanking = [others[0], 'hero', others[1], id];
    for (const x of ['hero', id] as CharId[]) s.actors[x].house = 'prison';
    (s.friend ??= {})[id] = 60;
    return s;
  };
  it('今夜1対1で戦う相手と「明日、組もう」の話にならない', () => {
    let n = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const s = pit('npc_17_allen', seed);
      if (!s) continue;
      n++;
      expect(['spec_lowest', 'spec_heroLow']).not.toContain(specialFor(s)?.id);
    }
    expect(n).toBeGreaterThan(0);
  });
  it('一晩過ごした翌日や2回目に「番組で見たまんまだ」と驚かない', () => {
    const says = (prep: (s: GameState) => void) => {
      let hit = 0;
      for (let seed = 1; seed <= 12; seed++) {
        const s = pit('npc_17_allen', seed);
        if (!s) continue;
        prep(s);
        for (let i = 0; i < 40; i++) { const p = pickTopic(s, 'npc_17_allen'); if (!p) break; if (/番組で見たまんま/.test(JSON.stringify(p.topic.lines))) hit++; }
      }
      return hit;
    };
    expect(says(() => {})).toBeGreaterThan(0);
    expect(says((s) => { s.history = [{ day: 8, eliminated: [], prisonRanking: ['npc_17_allen'], mainRanking: [] }] as never; })).toBe(0);
    expect(says((s) => { s.phase = 'morning'; s.today.mainRanking = []; })).toBe(0);
  });
});

describe('夜のあいさつ', () => {
  it('どの人も、昼や夜に「おはよ」と言わない', () => {
    const s = newGame({ gender: 'f', name: '試験 太郎', seed: 1, castMode: 'random' });
    s.day = 5;
    for (const phase of ['house', 'night'] as const) {
      s.phase = phase;
      s.phaseLeft = 60_000;
      for (const id of IDS) for (let i = 0; i < 12; i++) expect(say(s, id, 'greeting'), `${phase} ${id}`).not.toMatch(/おっ?はよ|早いのね/);
    }
  });
});

describe('奈落棟で続けて過ごす日', () => {
  const two = (): { s: GameState; id: NpcId } => {
    const s = newGame({ gender: 'f', name: '試験 太郎', seed: 2, castMode: 'random' });
    const id = (Object.keys(s.actors) as CharId[]).find((x) => x !== 'hero') as NpcId;
    s.day = 4;
    s.phase = 'house';
    s.actors.hero.house = 'prison';
    for (const x of Object.keys(s.actors) as CharId[]) if (x !== 'hero') s.actors[x].house = x === id ? 'prison' : 'living';
    return { s, id };
  };
  it('練習で癖を見せ合った人は、次の日に同じ言葉で誘わない', () => {
    const { s, id } = two();
    expect(practiceInviter(s)).toBe(id);
    practice(s, id, '癖');
    s.day = 5;
    expect(practiceInviter(s)).toBeNull();
  });
  it('主人公に身構えている人は、練習に誘わない', () => {
    const { s, id } = two();
    rel(s, id, 'hero').wary = 80;
    expect(practiceInviter(s)).toBeNull();
  });
  it('決勝の相手が、前夜に「応援してます」と慰めに来ない', () => {
    const { s, id } = two();
    for (const x of Object.keys(s.actors) as CharId[]) if (x !== 'hero' && x !== id) s.actors[x].alive = false;
    s.day = 10;
    s.phase = 'night';
    s.today.mainRanking = [id, 'hero'];
    (s.friend ??= {})[id] = 60;
    for (let i = 0; i < 60; i++) expect(pickTopic(s, id)?.topic.id).not.toBe('hero_bad');
  });
  it('救いの鍵の話を次の日にする時は「昨日」を付ける', () => {
    expect(pastWing('……救いの鍵でクロエさんを救ったら')).toBe('……昨日、救いの鍵でクロエさんを救ったら');
  });
  it('格子越しの夜話は、続けて同じ人と繰り返さない', () => {
    const { s, id } = two();
    expect(barsPartner(s)).toBe(id);
    finishBars(s, id, 'share');
    s.day = 5;
    expect(barsPartner(s)).toBeNull();
    s.day = 6;
    expect(barsPartner(s)).toBe(id);
  });
  it('奈落棟の食事の場面に、苺・サラダ・おかわりが出ない', () => {
    for (const id of IDS) for (let seed = 1; seed <= 6; seed++) {
      const s = newGame({ gender: 'f', name: '試験 太郎', seed, castMode: 'random' });
      if (!s.actors[id]) continue;
      s.day = 6;
      s.phase = 'night';
      s.actors.hero.house = 'prison';
      s.actors[id].house = 'prison';
      for (let i = 0; i < 3; i++) expect(JSON.stringify(mealBeat(s, [id])?.scene ?? ''), id).not.toMatch(/苺|サラダ|おかわり/);
    }
  });
});

describe('決勝の日と、その前の夜（通しの残り、2026-12-25）', () => {
  /** 残り 2 人。相手は前の夜に奈落マッチを越えて、生活棟へ上がってきた */
  const last = (id: NpcId): GameState => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: 4, castMode: 'random' });
    s.actors[id] ??= structuredClone(s.actors[Object.keys(s.actors).find((x) => x !== 'hero') as NpcId]);
    for (const x of Object.keys(s.actors) as CharId[]) s.actors[x].alive = x === 'hero' || x === id;
    s.day = 11;
    s.phase = 'morning';
    s.phaseLeft = 200_000;
    s.actors.hero.house = 'living';
    s.actors[id].house = 'living';
    (s.friend ??= {})[id] = 60;
    s.history.push({ day: 10, main: 'fort', mainRanking: ['hero', id, 'npc_17_allen'], prisonRanking: [id, 'npc_17_allen'], eliminated: [] } as unknown as GameState['history'][number]);
    return s;
  };
  it('前の夜に相手から話しかけてきた事も、時刻で残る（決勝の朝に「戻ってきたよ」と言い直さない）', () => {
    // true で上書きすると、夜に会った事が分からなくなる
    for (const f of ['src/app/approachChat.ts', 'src/ui/talk.ts']) expect(readFileSync(f, 'utf8'), f).not.toMatch(/heroTalk:[^\]]*\] = true/);
    const s = last('npc_16_yulia');
    s.flags['heroTalk:10:npc_16_yulia'] = true;
    expect(specialFor(s)?.id).not.toBe('spec_prisonBack');
  });
  it.each(IDS)('%s：次の奈落マッチや、もう来ない夜の話をしない', (id) => {
    const s = last(id);
    let n = 0;
    for (let i = 0; i < 40; i++) {
      const p = pickTopic(s, id);
      if (!p) break;
      n++;
      const all = [...p.topic.lines.map((l) => l[0]), ...p.topic.replies.flatMap((r) => r.react.map((l) => l[0]))].join('\n');
      if (p.topic.kind === 'house' || p.topic.kind === 'self') expect(all).not.toMatch(/来てもいい|今夜|今度|明日/);
      if (p.topic.when?.res === 'prison') expect(p.topic.replies.map((r) => r.id)).not.toContain('rc_next');
    }
    expect(n).toBeGreaterThan(0);
  });
});

describe('話の時機と相手（通しの残り、2026-12-25）', () => {
  it('前の夜に去った人の話は、その日のクラウン・マッチの前まで', () => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: 4, castMode: 'random' });
    const [id, gone] = (Object.keys(s.actors) as CharId[]).filter((x) => x !== 'hero') as NpcId[];
    s.day = 7;
    s.phase = 'morning';
    s.phaseLeft = 200_000;
    s.actors[gone].alive = false;
    s.history.push({ day: 6, main: 'cbank', mainRanking: [], prisonRanking: [], eliminated: [gone] } as unknown as GameState['history'][number]);
    const kinds = (st: GameState): string[] => { const r: string[] = []; for (let i = 0; i < 30; i++) { const p = pickTopic(st, id); if (!p) break; r.push(p.topic.kind); } return r; };
    const eve = structuredClone(s);
    expect(kinds(s)).toContain('gone');
    eve.phase = 'house';
    eve.today.mainRanking = (Object.keys(eve.actors) as CharId[]).filter((x) => x !== gone);
    expect(kinds(eve)).not.toContain('gone');
  });
  it('練習で見られた癖は、選んだ門の色で変わり、同じ癖なら「また」と分かる', () => {
    const s = newGame({ gender: 'm', name: '試験 太郎', seed: 4, castMode: 'random' });
    const [a, b] = (Object.keys(s.actors) as CharId[]).filter((x) => x !== 'hero') as NpcId[];
    const key = (k: string) => k;
    afterOf(s).heroGate = { red: 3, white: 1 };
    expect(heroHabit(s, key)).toBe('after.habit.red');
    expect(practice(s, a, heroHabit(s, key)).again).toBe(false);
    expect(practice(s, b, heroHabit(s, key)).again).toBe(true);
    afterOf(s).heroGate = { blue: 5, red: 3 };
    expect(practice(s, b, heroHabit(s, key)).again).toBe(false);
  });
  it('食事の誘いを断る言葉は、本人の台詞だけ（「と断られた」を本人の名札で出さない）', () => {
    for (const id of IDS) expect(tn('mealp.talkNo', id), id).not.toMatch(/断られた|[「」]/);
  });
  it('ナイト・ブラフの申告は、だれの口調にも合う言い切りだけ', () => {
    for (const t of Object.values(NIGHT_DATA.bluff.claim)) expect(t).not.toMatch(/だ。$/);
  });
});
