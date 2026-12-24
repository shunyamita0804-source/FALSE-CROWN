/**
 * 会話イベント（core/talkEvents.ts、data/talk_events.json。2026-12-04 本人の依頼）
 */
import { describe, expect, it } from 'vitest';
import { freshState } from './helpers';
import data from '../src/data/talk_events.json';
import { NPC_IDS } from '../src/data/characters';
import { pledged, rel } from '../src/core/state';
import {
  TALK_EVENTS, aloneWith, applyTalk, jobTalkFor, currentTalk, nightTalk, specialFor, candidateFor, choicesOf, doErrand, errandFor, evLines, fillTalk, formFactions, knownFoes, spreadRumors, talkOf, todaysTalk, type TalkPlan,
} from '../src/core/talkEvents';
import type { GameState } from '../src/core/types';

const RICH = 'npc_04_mido', LEON = 'npc_02_kanzaki', COCO = 'npc_03_kurose', VIC = 'npc_08_dojima', EMILY = 'npc_09_asahina';

function setup(seed = 7): GameState {
  const s = freshState(seed);
  s.day = 2;
  s.phase = 'house';
  for (const id of Object.keys(s.actors)) s.actors[id as 'hero'].house = 'living';
  return s;
}
const setFriend = (s: GameState, npc: string, v: number) => { (s.friend ??= {})[npc as 'npc_08_dojima'] = v; };

// 返事の鍵：選択肢の id と違う物（乗ったふり＝乗った時の返事、など）
const REPLY: Record<string, string[]> = {
  tip: ['join'], betray: ['accept'], deny: ['denyOk', 'denyNo'],
  'spec_heroLow.terms': ['termsCalc', 'termsWarm'], 'spec_prisonBack.couldnt': ['couldntOk', 'couldntNo'], 'spec_triangle.mediate': ['mediateOk', 'mediateNo'],
};

describe('データ', () => {
  it('出来事ごとに、言い出す人の切り出しと、全部の選択肢の返事がある（口調の型は 5 つ）', () => {
    for (const [id, ev] of Object.entries(TALK_EVENTS)) {
      expect(ev.choices.length, id).toBeGreaterThanOrEqual(3);
      expect(ev.choices.length, id).toBeLessThanOrEqual(4);
      const speakers = ev.tone ? NPC_IDS : (Object.keys(ev.lines ?? {}) as typeof NPC_IDS);
      for (const npc of speakers) {
        expect(evLines(id, npc, 'open').length, `${id}:${npc}`).toBeGreaterThan(0);
        for (const c of ev.choices) if (c.cond !== 'opposite' || evLines(id, npc, 'me').length) for (const k of REPLY[`${id}.${c.id}`] ?? REPLY[c.id] ?? [c.id]) expect(evLines(id, npc, k).length, `${id}:${npc}:${k}`).toBeGreaterThan(0);
      }
      for (const [k, v] of Object.entries(ev.tone ?? {})) {
        const rows = (Array.isArray(v[0]) ? v : [v]) as string[][];
        for (const r of rows) expect(r.length, `${id}.${k}`).toBe(5);
      }
    }
  });

  it('一人称が決めどおり（俺＝マイク・ダニー・ヴィクター・フェリックス、ほかは私）', () => {
    const ore = new Set(['npc_06_kiryu', 'npc_07_tachibana', 'npc_08_dojima', 'npc_10_kujo', 'npc_17_allen', 'npc_18_lance', 'npc_25_rex']);
    for (const ev of Object.values(data.events) as { lines?: Record<string, Record<string, string | string[]>> }[]) {
      for (const [npc, ls] of Object.entries(ev.lines ?? {})) {
        const text = Object.values(ls).flat().join('');
        if (ore.has(npc)) expect(text, npc).not.toMatch(/私(?!たち)/);
        else expect(text, npc).not.toMatch(/俺/);
      }
    }
  });
});

describe('打算（ランキング・メダル）', () => {
  it('1 位を落とそう：乗ると組む約束と狙う話が残り、相手への敵意が上がる。乗ったふりは相手に知らせる場面になる', () => {
    const s = setup();
    s.today.mainRanking = [LEON, COCO, 'hero', RICH, VIC, EMILY];
    const c = candidateFor(s, 'calc_top', RICH)!;
    expect(c.target).toBe(LEON);
    // 主人公が 3 位以内：矛先をそらす選択肢が出る
    expect(c.target2).toBe(COCO);
    const p: TalkPlan = { day: s.day, id: 'calc_top', npc: RICH, target: c.target, target2: c.target2 };
    expect(choicesOf(s, p).map((x) => x.id)).toEqual(['join', 'refuse', 'tip', 'redirect']);
    const before = rel(s, RICH, LEON).hostility;
    const r = applyTalk(s, p, 'tip');
    expect(r.lines.length).toBeGreaterThan(0);
    expect(r.lines.every((l) => !/\{/.test(l.t))).toBe(true);
    expect(pledged(s, 'hero', RICH)).toBeTruthy();
    expect(rel(s, RICH, LEON).hostility).toBeGreaterThan(before);
    const e = errandFor(s, LEON)!;
    expect(e.kind).toBe('tip');
    const done = doErrand(s, e);
    expect(done.lines.some((l) => l.s === LEON)).toBe(true);
    expect(errandFor(s, LEON)).toBe(null);
  });

  it('主人公が 1 位なら「落とそう」は来ず、「組みたい」が来る。野心の強い人が 2 人以上いれば落とす側の派閥ができる', () => {
    const s = setup(9);
    s.today.mainRanking = ['hero', LEON, COCO, RICH, VIC, EMILY];
    expect(candidateFor(s, 'calc_top', RICH)).toBe(null);
    expect(candidateFor(s, 'calc_join', COCO)).not.toBe(null);
    formFactions(s);
    const aim = talkOf(s).aims.find((a) => a.target === 'hero');
    if (aim) {
      expect(aim.by.length).toBeGreaterThanOrEqual(2);
      // 狙っている人は「組みたい」には来ない
      for (const b of aim.by) expect(candidateFor(s, 'calc_join', b as 'npc_04_mido')).toBe(null);
      // 狙われていると教えてもらい、名前を聞くと「聞いただけ」の敵視として残る
      const warner = NPC_IDS.find((x) => !aim.by.includes(x))!;
      setFriend(s, warner, 40);
      const p: TalkPlan = { day: s.day, id: 'calc_warn', npc: warner };
      applyTalk(s, p, 'names');
      const foes = knownFoes(s);
      expect(foes.length).toBeGreaterThan(0);
      expect(foes.every((f) => !f.sure)).toBe(true);
    }
  });
});

describe('評判と噂', () => {
  it('陰口に同調すると、日をまたいで本人に届くことがあり、届けばその人の「噂が本人に届く」が先に起きる', () => {
    let reached = false;
    for (let seed = 1; seed <= 12 && !reached; seed++) {
      const s = setup(seed);
      setFriend(s, RICH, 30);
      const p: TalkPlan = { day: s.day, id: 'rep_gripe', npc: RICH, target: LEON };
      applyTalk(s, p, 'agree');
      s.day = 3;
      spreadRumors(s);
      if (!talkOf(s).rumors[0].reached) continue;
      reached = true;
      const plan = todaysTalk(s)!;
      expect(plan.id).toBe('rumor_reached');
      expect(plan.npc).toBe(LEON);
      // 言い出したのが相手の時だけ「言い出したのは〇〇」を選べる
      expect(choicesOf(s, plan).map((c) => c.id)).toContain('blame');
      const opens = evLines('rumor_reached', LEON, 'open').map((t) => fillTalk(s, t, plan));
      expect(opens.join('')).toContain('リチャード');
      applyTalk(s, plan, 'defiant');
      expect(knownFoes(s).some((f) => f.npc === LEON && f.sure)).toBe(true);
    }
    expect(reached).toBe(true);
  });

  it('評判・頼みごとは友好度が足りない相手からは来ない（打算 → 友情の順）', () => {
    const s = setup();
    setFriend(s, VIC, 0);
    expect(candidateFor(s, 'rep_praise', VIC)).toBe(null);
  });
});

describe('頼みごと', () => {
  it('探りを入れて報告すると、言い出した人の恩になる', () => {
    const s = setup();
    setFriend(s, VIC, 30);
    setFriend(s, COCO, 50);
    const p: TalkPlan = { day: s.day, id: 'ask_probe', npc: VIC, target: COCO };
    applyTalk(s, p, 'accept');
    const r1 = doErrand(s, errandFor(s, COCO)!);
    expect(r1.notes).toContain('probeOk');
    const rep = errandFor(s, VIC)!;
    expect(rep.kind).toBe('report');
    const debt = rel(s, VIC, 'hero').debt;
    doErrand(s, rep);
    expect(rel(s, VIC, 'hero').debt).toBeGreaterThan(debt);
  });
});

describe('特殊条件（友情の版）', () => {
  const MIKE = 'npc_06_kiryu';
  it('口調の型の一人称と呼び方は、話し手で決まる（マイクは「俺」「お前」、リチャードは「私」「君」）', () => {
    const mike = evLines('spec_triangle', MIKE, 'open').join('') + evLines('spec_alone', MIKE, 'ally').join('');
    expect(mike).toContain('俺'); expect(mike).toContain('お前'); expect(mike).not.toMatch(/私|\{I\}|\{you\}/);
    const rich = evLines('spec_triangle', RICH, 'open').join('') + evLines('spec_alone', RICH, 'ally').join('');
    expect(rich).toContain('私'); expect(rich).toContain('君'); expect(rich).not.toMatch(/俺|お前/);
  });

  it('奈落から戻った人：助けを期待していた人が来て、救いの鍵を持っていたのに「立場じゃなかった」と言うと恨まれる', () => {
    for (const medal of [false, true]) {
      const s = setup(3);
      s.day = 3;
      s.history.push({ day: 2, main: '', mainRanking: [], mainScores: {}, prisonGame: 'x', prisonRanking: [VIC, EMILY, COCO], prisonScores: {}, eliminated: [COCO], rewards: {},
        ...(medal ? { rescueDay: { order: ['hero'], acted: ['hero'], uses: [], saved: [], declined: {}, done: true } } : {}) });
      for (const n of NPC_IDS) { setFriend(s, n, 0); rel(s, n, 'hero').like = 0; }
      setFriend(s, VIC, 30);
      const p = specialFor(s)!;
      expect(p.id).toBe('spec_prisonBack');
      expect(p.npc).toBe(VIC);
      expect(!!p.medal).toBe(medal);
      const h = rel(s, VIC, 'hero').hostility;
      const r = applyTalk(s, p, 'couldnt');
      expect(r.lines.length).toBe(1);
      if (medal) expect(rel(s, VIC, 'hero').hostility).toBeGreaterThan(h);
      else expect(rel(s, VIC, 'hero').hostility).toBeLessThanOrEqual(h);
      // 同じ日にもう一度は来ない
      expect(specialFor(s)?.id).not.toBe('spec_prisonBack');
    }
  });

  it('最下位の夜：メダルを貸すと手帳に残り、翌日に返しに来る（返すかは性格しだい）', () => {
    const s = setup(4);
    s.today.mainRanking = [LEON, 'hero', COCO, RICH, VIC, EMILY];
    setFriend(s, EMILY, 30);
    const p = specialFor(s)!;
    expect(p.id).toBe('spec_lowest');
    expect(choicesOf(s, p).map((c) => c.id)).toContain('lend');
    const mine = s.actors.hero.pieces;
    const r = applyTalk(s, p, 'lend');
    expect(s.actors.hero.pieces).toBe(mine - 1);
    expect(r.notes).toContain(`lend:${EMILY}`);
    expect(errandFor(s, EMILY)).toBe(null); // その日のうちには来ない
    s.day = 3;
    const e = errandFor(s, EMILY)!;
    expect(e.kind).toBe('repay');
    const done = doErrand(s, e);
    expect(done.lines.length).toBe(2);
  });

  it('主人公が最下位なら、温かい人か策士が声をかけてくる。条件を聞くと、策士は分け前を求める', () => {
    const s = setup(5);
    s.today.mainRanking = [LEON, COCO, RICH, VIC, EMILY, 'hero'];
    for (const n of NPC_IDS) setFriend(s, n, 20);
    const p = specialFor(s)!;
    expect(p.id).toBe('spec_heroLow');
    const r = applyTalk(s, p, 'terms');
    expect(r.lines.length).toBe(1);
    expect(pledged(s, 'hero', p.npc)).toBeTruthy();
  });

  it('三角関係：仲のいい相手を主人公に取られた気がする人が来る。譲ると、その人の信頼が上がる', () => {
    let seen = false;
    for (let seed = 1; seed <= 10 && !seen; seed++) {
      const s = setup(seed);
      for (const n of NPC_IDS) setFriend(s, n, 0);
      setFriend(s, EMILY, 45);
      setFriend(s, VIC, 10);
      rel(s, VIC, EMILY).like = 50;
      const p = specialFor(s);
      if (!p) continue;
      seen = true;
      expect(p.id).toBe('spec_triangle');
      expect(p.npc).toBe(VIC);
      expect(p.target).toBe(EMILY);
      const t = rel(s, VIC, 'hero').trust;
      applyTalk(s, p, 'step');
      expect(rel(s, VIC, 'hero').trust).toBeGreaterThan(t);
    }
    expect(seen).toBe(true);
  });

  it('二人きりの夜：夜、部屋に二人だけの時だけ起きる。本音で返すと、打ち明けられた話が手帳に残る', () => {
    let seen = false;
    for (let seed = 1; seed <= 10 && !seen; seed++) {
      const s = setup(seed);
      s.phase = 'night';
      for (const n of NPC_IDS) { setFriend(s, n, 30); s.actors[n].pos.room = 'elsewhere'; }
      const p = nightTalk(s);
      if (!p) continue;
      seen = true;
      expect(p.id).toBe('spec_alone');
      s.actors[p.npc].pos.room = s.actors.hero.pos.room;
      expect(aloneWith(s, p.npc)).toBe(true);
      expect(currentTalk(s, p.npc)).toBe(p);
      // ほかの人が入ってくると、二人きりではない
      const other = NPC_IDS.find((x) => x !== p.npc)!;
      s.actors[other].pos.room = s.actors.hero.pos.room;
      expect(currentTalk(s, p.npc)).not.toBe(p);
      s.actors[other].pos.room = 'elsewhere';
      // 冗談でかわした時の「おやすみ」は、22 時より前には言わない
      const late = structuredClone(s), early = structuredClone(s);
      early.phaseLeft = 1e9;
      expect(applyTalk(early, structuredClone(p), 'joke').lines.map((l) => l.t).join('')).not.toMatch(/おやすみ|寝るぞ/);
      late.phaseLeft = 1000;
      expect(applyTalk(late, structuredClone(p), 'joke').lines.length).toBeGreaterThan(0);
      const known = Object.keys(s.actors.hero.knows).length;
      const r = applyTalk(s, p, 'honest');
      expect(r.lines.length).toBeGreaterThanOrEqual(2);
      if (p.reveal !== 'none') expect(Object.keys(s.actors.hero.knows).length).toBeGreaterThan(known);
    }
    expect(seen).toBe(true);
  });
});

describe('派閥の画面と敵視の印', () => {
  it('左は同盟と約束の人、右は知っている敵視（集まりごと、聞いただけは確かさを分ける）、残りは中立', async () => {
    const { factionView, foeMark, noteFoe } = await import('../src/core/talkEvents');
    const { makePledge } = await import('../src/core/aftermath');
    const s = setup(11);
    makePledge(s, 'hero', COCO, 'test');
    talkOf(s).aims.push({ by: [RICH, VIC], target: 'hero', day: s.day });
    noteFoe(s, RICH, true, 'self');
    noteFoe(s, VIC, false, COCO);
    rel(s, RICH, 'hero').hostility = 20;
    rel(s, VIC, 'hero').hostility = 20;
    const v = factionView(s);
    expect(v.mine.map((m) => m.id)).toContain(COCO);
    expect(v.foes.length).toBe(1);
    expect(v.foes[0]).toEqual(expect.arrayContaining([{ id: RICH, sure: true }, { id: VIC, sure: false }]));
    expect(v.neutral).not.toContain(RICH);
    expect(v.neutral).toContain(LEON);
    expect(foeMark(s, RICH)).toBe('sure');
    expect(foeMark(s, VIC)).toBe('heard');
    expect(foeMark(s, LEON)).toBe(null);
  });
});

describe('異性 4-1「〇〇、ちょっと良いかも」（台詞は本人OK 2026-12-04）', () => {
  const ROSA = 'npc_11_kisaragi', MIKE = 'npc_06_kiryu', CHLOE = 'npc_05_shiraishi';
  it('ロザリーは早い段から、マイクは友好度 50 と打算・友情の出来事の後から。相手は気になっている異性', () => {
    const s = setup(21);
    setFriend(s, ROSA, 20);
    rel(s, ROSA, LEON).like = 40;
    const c = candidateFor(s, 'love_crush', ROSA)!;
    expect(c.target).toBe(LEON);
    setFriend(s, MIKE, 60);
    rel(s, MIKE, EMILY).like = 40;
    expect(candidateFor(s, 'love_crush', MIKE)).toBe(null);
    talkOf(s).done.push(`rep_praise:${MIKE}`);
    expect(candidateFor(s, 'love_crush', MIKE)?.target).toBe(EMILY);
    // エミリー・ヘレナは言い出さない
    setFriend(s, EMILY, 80);
    expect(candidateFor(s, 'love_crush', EMILY as 'npc_09_asahina')).toBe(null);
  });

  it('「こっちは？」は主人公が異性の時だけ、クロエには無い。探ると相手の答えを聞いて、伝えに戻る', () => {
    const s = setup(22);
    s.hero.gender = 'm';
    const p: TalkPlan = { day: s.day, id: 'love_crush', npc: ROSA, target: LEON };
    expect(choicesOf(s, p).map((c) => c.id)).toContain('me');
    expect(choicesOf(s, { ...p, npc: MIKE, target: EMILY }).map((c) => c.id)).not.toContain('me');
    expect(choicesOf(s, { ...p, npc: CHLOE, target: LEON }).map((c) => c.id)).not.toContain('me');
    rel(s, LEON, ROSA).like = 30;
    applyTalk(s, p, 'probe');
    const e = errandFor(s, LEON)!;
    expect(e.kind).toBe('loveProbe');
    const r = doErrand(s, e);
    expect(r.lines.some((l) => l.s === LEON)).toBe(true);
    const back = errandFor(s, ROSA)!;
    expect(back.kind).toBe('loveReport');
    const like = rel(s, ROSA, LEON).like;
    doErrand(s, back);
    expect(rel(s, ROSA, LEON).like).toBeGreaterThan(like);
  });
});

describe('職業にまつわる出来事（③）', () => {
  const JOBS = ['sales', 'student', 'stylist', 'neet', 'exec', 'elite', 'stylist2', 'neet2', 'artist', 'actor', 'host', 'oilheir'];
  it('12 の職業すべてに 1 本ずつ、持ちかける人 2 人以上の台詞と、全部の選択肢の結果がある', () => {
    for (const j of JOBS) {
      const ev = TALK_EVENTS[`job_${j}`];
      expect(ev?.type, j).toBe('job');
      expect(ev.by!.length, j).toBeGreaterThanOrEqual(2); // 抽選で顔ぶれが変わるので 3 人目を足した職業もある（12-09）
      for (const npc of ev.by!) for (const c of ev.choices) {
        expect(evLines(`job_${j}`, npc, c.id).length, `${j}:${npc}:${c.id}`).toBeGreaterThan(0);
        expect(ev.fx?.[npc]?.[c.id], `${j}:${npc}:${c.id}`).toBeTruthy();
      }
    }
  });

  it('主人公の職業の人が同じ棟にいれば、その日の出来事になる。本命がいなければ 2 人目。大会で 1 回だけ', () => {
    const s = setup(5);
    s.flags.heroJob = 'stylist';
    const p = todaysTalk(s)!;
    expect(p.id).toBe('job_stylist');
    expect(p.npc).toBe(COCO);
    applyTalk(s, p, 'advise');
    s.day = 3;
    expect(jobTalkFor(s)).toBe(undefined);
    const t = setup(5);
    t.flags.heroJob = 'stylist';
    t.actors[COCO].house = 'prison';
    expect(jobTalkFor(t)?.npc).toBe('npc_11_kisaragi');
  });

  it('石油王：手持ちがあれば貸せて、翌日に返しに来る。貸すと同じ棟のほかの人に警戒される（得だけにしない）', () => {
    const s = setup(6);
    s.flags.heroJob = 'oilheir';
    const p = jobTalkFor(s)!;
    expect(p.npc).toBe('npc_10_kujo');
    s.actors.hero.pieces = 2;
    expect(choicesOf(s, p).map((c) => c.id)).toEqual(['lend', 'deal', 'refuse']);
    const wary = rel(s, COCO, 'hero').wary;
    const r = applyTalk(s, p, 'lend');
    expect(s.actors.hero.pieces).toBe(1);
    expect(r.notes).toContain('lend:npc_10_kujo');
    expect(rel(s, COCO, 'hero').wary).toBeGreaterThan(wary);
    s.day = 3;
    expect(errandFor(s, 'npc_10_kujo')?.kind).toBe('repay');
    const t = setup(6);
    t.flags.heroJob = 'oilheir';
    t.actors.hero.pieces = 0;
    expect(choicesOf(t, jobTalkFor(t)!).map((c) => c.id)).toEqual(['broke', 'refuse']);
  });

  it('売り込み・役員の話に乗ると、明日組む約束になる。台詞に差し込み残りがない', () => {
    for (const [job, choice, npc] of [['sales', 'pitch', RICH], ['exec', 'deal', RICH], ['actor', 'play', 'npc_11_kisaragi']] as const) {
      const s = setup(8);
      s.flags.heroJob = job;
      const p = jobTalkFor(s)!;
      expect(p.npc, job).toBe(npc);
      const r = applyTalk(s, p, choice);
      expect(pledged(s, 'hero', npc), job).toBeTruthy();
      expect(r.lines.every((l) => !/\{(?!player)/.test(l.t)), job).toBe(true);
    }
  });
});

