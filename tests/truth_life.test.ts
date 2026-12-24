/**
 * 文と実際のつじつまの点検：館の夜（話の輪・個室の訪問・深夜ラジオ）、朝（あいさつ・独り言）、朝の番組のお便り。
 * 乱数の種を変えて何十回も作り、出た文が今の状態（順位・棟・時刻・残りの人）と合うかを見る。
 */
import { describe, expect, it } from 'vitest';
import { CLOCK } from '../src/core/clock';
import { aliveNpcs, newGame, rel } from '../src/core/state';
import { NPC_IDS, type CharId, type NpcId } from '../src/data/characters';
import { CIRCLE, talkPlan, visitReply } from '../src/core/nightCircle';
import { hostFor, leftToday, nightPlan, radioWord } from '../src/core/nightEvents';
import { asleep, chatPool, greetFits, morningOf } from '../src/core/morning';
import { VIEWERS, lettersFor } from '../src/core/tvViewers';
import { Rng } from '../src/core/rng';
import { freshState } from './helpers';

const GAMES = Number(process.env.TRUTH ?? 40);
const FIRST = [...freshState(1).cast];
const withCast = (seed: number, cast: readonly string[]) => newGame({ gender: 'm', name: '試験 太郎', seed, cast });
const seeds = Array.from({ length: GAMES }, (_, i) => i + 1);
/** 夜 22:00。その日の順位は種で並べる */
function night(seed: number, s = freshState(seed)) {
  s.phase = 'night';
  s.phaseLeft = (CLOCK.curfew - 22 * 60) * 1000;
  s.today.mainRanking = Rng.derive(seed, 'truth').shuffle(['hero' as CharId, ...aliveNpcs(s)]);
  return s;
}
/** 朝の m 分 */
function morning(seed: number, m: number) {
  const s = freshState(seed);
  s.day = 3; s.phase = 'morning';
  s.phaseLeft = (CLOCK.main - m) * 1000;
  return s;
}

describe('館の夜・朝・番組：文と実際のつじつま', () => {
  it('夜のリビング：「今日いちばん怖かった」のは、今日の試合で上の半分にいた人だけ', () => {
    let n = 0;
    for (const i of seeds) {
      const s = night(i), rk = s.today.mainRanking!;
      const last = rk.filter((x) => x !== 'hero').at(-1) as NpcId;
      const members = aliveNpcs(s).filter((x) => x !== last).slice(0, 3) as NpcId[];
      for (const m of members) rel(s, m, last).threat = 100;
      const p = talkPlan(s, 'lounge', members);
      if (p.topic !== 'rival') continue;
      n++;
      expect(rk.indexOf(p.t!)).toBeLessThan(Math.ceil(rk.length / 2));
    }
    expect(n).toBeGreaterThan(0);
  });

  it('個室の訪問：上位の人は「うまくいかなかった」と言わず、決勝前夜は「明日も一緒に残ろう」と言わない', () => {
    const lost = /悔しい|うまくいかなくて|思ったようにいかな|張りどころを間違え|読めませんでした/;
    const stay = /一緒に残|残りましょう|残ろう|生き残るぞ|残れよ|残って|また明日も/;
    for (const id of Object.keys(CIRCLE.visit.reply.match).filter((x) => x.startsWith('npc_')) as NpcId[]) {
      const s = withCast(1, [id, ...FIRST.filter((x) => x !== id)].slice(0, 11));
      expect(s.actors[id], id).toBeTruthy();
      s.today.mainRanking = [id, 'hero', ...aliveNpcs(s).filter((x) => x !== id)];
      expect(visitReply(s, id, 'match'), id).not.toMatch(lost);
      for (const a of Object.values(s.actors)) if (a !== s.actors[id] && a.id !== 'hero') a.alive = false;
      expect(visitReply(s, id, 'tomorrow'), id).not.toMatch(stay);
      expect(visitReply(s, id, 'tomorrow'), id).toMatch(/明日/);
    }
  });

  it('部屋着を見ただけの相手は「さっきの話の続き」と言わない', () => {
    for (const [id, p] of Object.entries(CIRCLE.visit.people)) for (const x of [p.seenLow, p.seenHigh]) expect(x, id).not.toMatch(/続き|話の途中|話し足り|さっきも話した/);
  });

  it('深夜ラジオ：双子の片方がいなくなった夜は、もう片方が言い出さず「一度きちんと勝負を」とも言わない', () => {
    const s = night(2, withCast(2, ['npc_21_noir', 'npc_22_niveal', ...FIRST.slice(0, 9)]));
    s.actors.npc_22_niveal.alive = false; s.actors.npc_22_niveal.eliminatedDay = s.day;
    for (const id of Object.keys(s.actors)) if (id !== 'hero' && id !== 'npc_22_niveal') s.actors[id as NpcId].house = 'living';
    expect(leftToday(s)).toContain('npc_22_niveal');
    const p = nightPlan(s, 'radio')!;
    expect(p.host).not.toBe('npc_21_noir');
    for (let i = 0; i < 6; i++) expect(radioWord(s, { ...p, x: 'npc_22_niveal' }, 'npc_21_noir', i)).not.toContain('一度きちんと');
    expect(hostFor('radio', [p.host])).toBe(p.host);
  });

  it('朝のあいさつ：7 時半を過ぎたら「早いな」と言わず、朝食の後は「朝飯で回復してくる」と言わない', () => {
    const s = morning(1, 8 * 60 + 40);
    for (const id of NPC_IDS) {
      if (!s.actors[id]) continue;
      s.flags[`ate:${s.day}:breakfast:${id}`] = true;
      const ok = (morningOf(id)?.greet ?? []).filter((x) => greetFits(s, id, x));
      for (const x of ok) expect(x, id).not.toMatch(/早いな|早いね|早えな|早いわね|朝飯/);
    }
  });

  it('朝の独り言：「まだ寝ている」は誰かが眠っている時だけ、「昨日の順位」は上位だった人だけ', () => {
    let slept = 0, awake = 0;
    for (const i of seeds) for (const m of [6 * 60 + 40, 8 * 60 + 50]) {
      const s = morning(i, m);
      const rk = Rng.derive(i, 'rk').shuffle(['hero' as CharId, ...aliveNpcs(s)]).slice(0, 4);
      for (const a of Object.values(s.actors)) if (!rk.includes(a.id)) a.alive = false;
      s.history.push({ day: 2, mainRanking: rk, prisonRanking: [], eliminated: [] } as never);
      for (const id of aliveNpcs(s) as NpcId[]) {
        const pool = chatPool(s, id), c = morningOf(id)!.chat;
        const others = aliveNpcs(s).some((x) => x !== id && asleep(s, x));
        if (others) slept++; else awake++;
        if (!others) expect(pool.some((x) => /まだ寝て(い)?る|誰か起きて/.test(x))).toBe(false);
        if (rk.indexOf(id) > 0) for (const x of c.top) expect(pool).not.toContain(x);
      }
    }
    expect(awake).toBeGreaterThan(0);
    expect(slept + awake).toBeGreaterThan(GAMES);
  });

  it('お便り：食堂で並ぶ二人の話は、同じ棟にいる二人だけ。まだ終わっていない競技の話をしない', () => {
    let n = 0;
    for (const i of seeds) {
      const s = morning(i, 8 * 60);
      const ids = aliveNpcs(s) as NpcId[];
      ids.forEach((id, k) => { s.actors[id].house = k % 2 ? 'prison' : 'living'; });
      rel(s, ids[0], ids[1]).like = 90; rel(s, ids[1], ids[0]).like = 90;
      rel(s, ids[0], ids[2]).like = 60; rel(s, ids[2], ids[0]).like = 60;
      for (const l of lettersFor(s, [])) if (l.topic === 'pairClose' || l.topic === 'pairTense') { n++; expect(s.actors[l.a!].house).toBe(s.actors[l.b!].house); }
    }
    expect(n).toBeGreaterThan(0);
    for (const L of Object.values(VIEWERS.letters)) for (const arr of Object.values(L)) for (const x of arr ?? []) expect(x).not.toContain('次の日の競技で');
  });
});
