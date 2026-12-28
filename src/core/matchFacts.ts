/**
 * 競技で本当に起きた事を、棟の会話のために人ごとに覚えておく（2026-12-24 本人
 * 「生活棟とか奈落棟での会話はメインマッチの感想とか奈落マッチの感想とかから入ったり」）。
 *
 * - 競技の記録（slot.state）は終わると捨てるので、捨てる前に 1 回だけ、感想のもとになる事実を小さく取り出す。
 * - 入れるのは、その人が自分で経験した事か、試合の後の答え合わせで全員に見える事だけ。
 *   競技の中で本人しか知らない事（誰にも見せていない手の内）は、本人の事として以外は入れない。
 * - 競技を足す時は、下の FACTS に競技の id で 1 つ足し、台詞を tools/match_talk/ に書く。
 *   足さなくても動く（感想は順位のものだけになる）。
 */
import type { CharId } from '../data/characters';
import { lifeOf } from './life';
import { noteMoments } from './moments';
import type { GameState, MatchSlot } from './types';
import { arkcBlack, arkcLogs, isArkChase, type ArkcState } from '../matches/ark_chase';
import { parkDist } from '../matches/park_ai';
import type { CinState } from '../matches/cin';
import type { CgState } from '../matches/cg';
import type { LsState } from '../matches/ls';
import type { CompState } from '../matches/comp';
import type { CbankState } from '../matches/cbank';
import type { TbState } from '../matches/tb';
import type { ParkState } from '../matches/park';
import type { PkState } from '../matches/pk';
import { fortBouts, fortCaught, type FortState } from '../matches/fort';

/** k＝何があったか（台詞の鍵）、x＝相手、n＝数 */
export interface Fact { k: string; x?: CharId; n?: number }
export interface FactBook { day: number; match: string; of: Partial<Record<CharId, Fact[]>> }
interface FactMem { main?: FactBook; prison?: FactBook }

type Add = (who: CharId, k: string, x?: CharId, n?: number) => void;
type Read = (s: never, players: CharId[], add: Add) => void;

/** 並びは話したい順（先に入れた物から話す） */
const FACTS: Record<string, Read> = {
  // DAY1 クラウン・インサイト：チームの得点・採用された正解・後で嘘と分かった報告・別チームからの 1 文字
  cin: ((s: CinState, players, add) => {
    const sum = s.teams.map((tm) => tm.gained.reduce((a, b) => a + b, 0));
    const best = Math.max(...sum), worst = Math.min(...sum);
    for (const p of players) {
      const lie = s.reports.find((r) => r.who !== p && r.who !== 'hero' && r.team === s.team[p] && r.truth === false && !r.duped);
      if (lie) add(p, 'fooled', lie.who);
      const gift = (s.gifts ?? []).find((g) => g.to === p && g.from !== p && g.from !== 'hero');
      if (gift) add(p, 'gift', gift.from);
      if (s.creditLog.filter((e) => e.kind === 'acceptedCorrect' && e.who === p).length >= 2) add(p, 'star');
      const ti = s.teams.findIndex((tm) => tm.id === s.team[p]);
      if (ti >= 0 && best > worst) { if (sum[ti] === best) { if (sum.filter((n) => n === best).length === 1) add(p, 'teamTop'); } else if (sum[ti] === worst) add(p, 'teamLow'); }
    }
  }) as Read,

  // DAY2 ロックダウン・アーク（追いかけっこ版）：終わると役職と「誰が誰を感染させたか」が全員に開示される
  ark: ((s: ArkcState, players, add) => {
    if (!isArkChase(s)) return;
    const past = s.past ?? [], logs = arkcLogs(s);
    for (const p of players) {
      const mine = past.map((g) => g.roles[p]).filter((r) => !!r);
      const by = mine.filter((r) => !r.alive && r.by && r.by !== p).map((r) => r.by!);
      const hit = past.flatMap((g) => Object.entries(g.roles).filter(([, r]) => r && r.by === p && !r.alive).map(([id]) => id as CharId)).filter((x) => x !== p);
      if (hit.includes('hero')) add(p, 'infHero', 'hero');
      if (by.includes('hero')) add(p, 'heroInf', 'hero');
      if (hit.length >= 2) add(p, 'inf', undefined, hit.length);
      const save = logs.find((e) => e.kind === 'save' && e.by === p && e.target && e.target !== p && e.target !== 'hero');
      if (save) add(p, 'doc', save.target);
      const died = by.find((x) => x !== 'hero');
      if (died) add(p, 'died', died);
      if (mine.some((r) => r.role === 'accomplice') && logs.some((e) => e.kind === 'lock' && e.by === p)) add(p, 'lock');
      const white = mine.filter((r) => !arkcBlack(r.role));
      if (white.length && white.every((r) => r.alive)) add(p, 'lived');
    }
  }) as Read,

  // DAY3 クラウン・ゲート：毎ラウンド、全員の選んだ門が大画面に出る
  cg: ((s: CgState, players, add) => {
    for (const p of players) {
      const over = s.history.filter((r) => r.picks[p] !== 'white' && r.over[r.picks[p]]);
      if (p !== 'hero' && over.some((r) => r.picks.hero === r.picks[p])) add(p, 'crashHero', 'hero');
      if (over.length >= 2) add(p, 'crash', undefined, over.length);
      else if (over.length === 1) {
        const x = players.find((q) => q !== p && q !== 'hero' && over[0].picks[q] === over[0].picks[p]);
        if (x) add(p, 'crashWith', x);
      }
      if (s.history.some((r) => r.picks[p] !== 'white' && r.counts[r.picks[p]] === 1)) add(p, 'solo');
      if (s.history.filter((r) => r.picks[p] === 'white' && !r.auto.includes(p)).length * 2 > s.history.length) add(p, 'white');
    }
  }) as Read,

  // DAY4 ラスト・サバイバル：チームの中で起きた事（倒れた・一緒に寝た・分けてくれた）は、同じチームの人が見ている
  ls: ((s: LsState, players, add) => {
    for (const p of players) {
      const me = s.p[p], team = s.teams.find((x) => x.ids.includes(p));
      if (!me || !team) continue;
      const beds = s.events.flat().filter((e) => e?.kind === 'bedShare' && (e.who === p || e.to === p)).map((e) => (e.who === p ? e.to! : e.who!));
      if (beds.includes('hero')) add(p, 'bedHero', 'hero');
      if (!me.alive) add(p, 'died', undefined, me.died);
      const fell = team.ids.filter((x) => x !== p && !s.p[x].alive);
      if (me.alive && fell.length) add(p, 'left', fell.find((x) => x !== 'hero') ?? 'hero');
      const bed = beds.find((x) => x !== 'hero');
      if (bed) add(p, 'bed', bed);
      if (me.alive && !fell.length) add(p, 'allLived');
      if (p !== 'hero' && me.alive && s.p.hero?.alive && team.ids.includes('hero')) add(p, 'withHero', 'hero');
    }
  }) as Read,

  // DAY5 クラウン・カンパニー：クビ・社長の交代・犬は全員の前で決まる。金庫から抜いた分は、本人が自分の事だけ話す
  comp: ((s: CompState, players, add) => {
    const g = s.g; if (!g) return;
    const at = (who: CharId) => g.people.find((p) => p.who === who), hero = at('hero'), end = g.people.find((p) => p.role === 'pres');
    for (const who of players) {
      const p = at(who); if (!p) continue;
      if (who !== 'hero' && hero) {
        if (p.pal) add(who, 'pal', 'hero');
        // n＝1 は 1 年ずっと社長（途中からなら「一年」とは言わない。core/matchTalk.ts WHOLE_YEAR）
        if (hero === end) add(who, 'heroBoss', 'hero', hero.role0 === 'pres' && !g.ch.length ? 1 : 0);
      }
      if (!p.role) add(who, 'fired');
      else if (p.hist.length) add(who, 'back');
      if (p === end) add(who, p.role0 === 'pres' && !g.ch.length ? 'boss' : 'rise');
      else if (g.ch.some((c) => c.a === p.i)) add(who, 'down');
      if (p.role && g.dogI === p.i) add(who, 'dog');
      if ((p.hidn ?? 0) > 19) add(who, 'hid', undefined, Math.round(p.hidn!));
    }
  }) as Read,

  // DAY6 クラウン・バンク：試合の後の答え合わせで、盗んだ額・落ちた人・嘘の話が全員に出る
  cbank: ((s: CbankState, players, add) => {
    for (const p of players) {
      const runs = s.log.filter((x) => x.who === p);
      const took = runs.filter((x) => x.took > 0 && !x.fell);
      if (p !== 'hero') {
        if (s.log.some((x) => x.who === 'hero' && x.fell && x.votes.includes(p))) add(p, 'caughtHero', 'hero');
        if (s.claims.some((c) => c.by === 'hero' && c.about === p && c.false && (c.k === 'accuse' || c.k === 'missing'))) add(p, 'heroLie', 'hero');
        if (s.log.some((x) => x.who === 'hero' && x.took > 0 && !x.fell) && !s.fallen.includes('hero')) add(p, 'heroStole', 'hero');
      }
      if (s.fallen.includes(p)) {
        const rec = runs.find((x) => x.fell);
        add(p, 'fell', rec?.votes.find((x) => x !== 'hero' && x !== p));
      } else if (took.length) add(p, 'stole', undefined, took.length);
      else if (runs.length) add(p, 'honest');
      const got = s.log.find((x) => x.fell && x.who !== p && x.who !== 'hero' && x.votes.includes(p));
      if (got) add(p, 'caught', got.who);
    }
  }) as Read,

  // DAY7 トラップ・ボックス：ゲームごとに陣営が明かされ、開けた箱は全員が見ている
  tb: ((s: TbState, players, add) => {
    for (const p of players) {
      const boom = s.openings.find((o) => o.opener === p && o.kind === 'bomb' && s.results.find((r) => r.game === o.game)?.roles[p] === 'explorer');
      for (const r of s.results) {
        if (p !== 'hero' && r.roles.hero === 'saboteur' && r.roles[p] === 'explorer' && r.winner === 'saboteur') add(p, 'heroSab', 'hero');
      }
      if (boom) add(p, 'boom', boom.owner);
      const sab = s.results.filter((r) => r.roles[p] === 'saboteur');
      if (sab.some((r) => r.winner === 'saboteur')) add(p, 'sabWin');
      else if (sab.length) add(p, 'sabLose');
      if (s.openings.filter((o) => o.opener === p && o.kind === 'gem').length >= 3) add(p, 'gems');
      const fool = s.evidence.find((e) => e.to === p && e.from !== 'hero');
      if (fool) add(p, 'lied', fool.from);
    }
  }) as Read,

  // DAY8 クラウン・パーク：試合の後の答え合わせで、一番よく入る場所と、聞いた話の嘘が分かる
  park: ((s: ParkState, players, add) => {
    for (const p of players) {
      const hurt = s.said.filter((a) => {
        const lie = a.it ? s.truth.lies[a.id] : undefined, used = a.it ? s.seats[p]?.results[a.it] : undefined;
        return a.to === p && !!lie && lie !== 'second' && a.kind === 'num' && !!used && used.r > a.r && parkDist(used.c, a.c!) <= 1;
      });
      if (p !== 'hero' && hurt.some((a) => a.by === 'hero')) add(p, 'heroLie', 'hero');
      const by = hurt.find((a) => a.by !== 'hero');
      if (by) add(p, 'lied', by.by);
      const best = s.truth.rows.some((r) => { const v = r?.day?.[p]; return v !== undefined && v > 0 && players.every((q) => q === p || (r.day[q] ?? 0) < v); });
      if (s.pub.sold.some((x) => x.who === p)) add(p, 'lot');
      else if (s.pub.sold.length) add(p, 'noLot');
      if (best) add(p, 'bestDay');
      if (s.truth.rain.some((w, r) => w && r >= 1 && r <= s.pub.r)) add(p, 'rain');
    }
  }) as Read,

  // DAY9 クラウン・ホールデム：賭けと、チップの動きは全員に見える
  pk: ((s: PkState, players, add) => {
    for (const p of players) {
      const all = s.log.filter((x) => x.who === p && x.allin).map((x) => x.hand);
      const res = (h: number) => s.results.find((r) => r.hand === h);
      if (p !== 'hero') {
        if (s.results.some((r) => r.winners.includes('hero') && r.shown[p] && r.shown.hero && (r.delta[p] ?? 0) < 0)) add(p, 'heroBeat', 'hero');
        if (s.results.some((r) => r.winners.includes(p) && r.shown[p] && r.shown.hero && (r.delta.hero ?? 0) < 0)) add(p, 'beatHero', 'hero');
      }
      if (s.out[p]) add(p, 'out');
      if (all.some((h) => res(h)?.winners.includes(p))) add(p, 'allinWin');
      else if (all.length && !s.out[p]) add(p, 'allinLose');
      if (!all.length && !s.out[p]) add(p, 'quiet');
    }
  }) as Read,

  // DAY10 クラウン・フォート：開けた砦の人数は全員に見える
  fort: ((s: FortState, players, add) => {
    // 開くまでに本当の数へ言い直していれば、嘘とは言わない（画面の一言と同じ。matches/fort.ts fortCaught）
    const bouts = fortBouts(s), all = bouts.flatMap((b) => b.results);
    const lied = (by: CharId, to: CharId) => bouts.some((b) => b.results.some((r) => fortCaught(b.claims, by, r.fort, [to]).length > 0));
    for (const p of players) {
      if (p !== 'hero' && lied('hero', p)) add(p, 'heroLie', 'hero');
      if (p !== 'hero' && all.some((r) => r.cancel.includes(p) && r.cancel.includes('hero'))) add(p, 'clashHero', 'hero');
      const c = all.find((r) => r.cancel.includes(p) && r.cancel.some((x) => x !== p && x !== 'hero'));
      if (c) add(p, 'clash', c.cancel.find((x) => x !== p && x !== 'hero'));
      const by = players.find((x) => x !== p && x !== 'hero' && lied(x, p));
      if (by) add(p, 'lied', by);
      const n = all.filter((r) => r.winner === p).length;
      if (n >= 2) add(p, 'took', undefined, n);
      else if (!n) add(p, 'none');
    }
  }) as Read,
};
export const FACT_MATCHES: readonly string[] = Object.keys(FACTS);

export function factMem(s: GameState): FactMem {
  const l = lifeOf(s) as ReturnType<typeof lifeOf> & { facts?: FactMem };
  return (l.facts ??= {});
}

/** 競技が終わった時に 1 回（記録を捨てる前）。奈落マッチは、順位が発表されてから話題になる（core/matchTalk.ts） */
export function noteMatchFacts(s: GameState, slot: MatchSlot): void {
  if (slot.kind !== 'main' && slot.kind !== 'prison') return;
  const of: FactBook['of'] = {};
  const add: Add = (who, k, x, n) => {
    if (!s.actors[who]) return;
    const list = (of[who] ??= []);
    if (list.some((f) => f.k === k)) return;
    list.push({ k, ...(x ? { x } : {}), ...(n ? { n } : {}) });
  };
  // 感想のための読み取りで、大会の進行を止めない
  try { FACTS[slot.id]?.(slot.state as never, slot.players, add); } catch (e) { console.warn('matchFacts', slot.id, e); }
  factMem(s)[slot.kind] = { day: s.day, match: slot.id, of };
  // 大会を通して残す分（終盤の振り返りと決勝の朝）
  noteMoments(s, slot);
}

/** その日の、その人の事実（無ければ空） */
export function factsOf(s: GameState, kind: 'main' | 'prison', day: number, who: CharId): Fact[] {
  const b = factMem(s)[kind];
  return b && b.day === day ? b.of[who] ?? [] : [];
}
