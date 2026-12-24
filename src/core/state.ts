import { newBgSet } from '../story/bgpuzzle';
import { ALL_IDS, DEFAULT_CAST, NPC_BY_ID, drawCast, setCast, slotRoomOf, type CharId, type NpcId } from '../data/characters';
import { t } from '../i18n/i18n';
import { CONFIG, FINAL_DAY, type Difficulty } from '../data/config';
import { drawLineup } from './lineup';
import { initFriendship } from './friendship';
import { applyLeans } from './romance';
import { applyTwins } from './twins';
import { applyOldTies } from './wing';
import { Rng } from './rng';
import { clockMinutes } from './clock';
import { lieMark, liesTouched } from './lieMarks';
import type { Actor, Deal, Fact, GameState, Info, Known, Relation, RippleState } from './types';

export const SAVE_VERSION = 3;

export function defaultRelation(): Relation {
  return { like: 0, trust: 40, wary: 30, debt: 0, hostility: 0, threat: 30 };
}

function makeActor(id: CharId): Actor {
  const room = slotRoomOf(id);
  return {
    id,
    alive: true,
    pieces: CONFIG.economy.initialPieces,
    silver: 0,
    house: null,
    pos: { room, x: 10, y: 8, dir: 'down' },
    path: [],
    route: [],
    moving: false,
    rel: {},
    knows: {},
    items: {},
    nextThink: 0,
    talkCd: {},
    searched: [],
  };
}

/**
 * 新しいゲーム。castMode 'random' なら候補から参加者を抽選する（本番の「はじめから」）。
 * 指定がなければ決まった顔ぶれ（DEFAULT_CAST。テスト・開発者メニュー）。cast で直接指定もできる。
 */
export function newGame(opts: { gender: 'm' | 'f'; name: string; seed?: number; difficulty?: Difficulty; cast?: readonly string[]; castMode?: 'random' | 'default'; /** まだ解放していない人（抽選から外す。core/castUnlock.ts） */ locked?: readonly string[]; /** 抽選に必ず入れる人（解放したばかりの 2 周目の人） */ must?: readonly string[] }): GameState {
  const seed = opts.seed ?? (Date.now() ^ Math.floor(Math.random() * 1e9)) >>> 0;
  const cast = setCast(opts.cast ?? (opts.castMode === 'random' ? drawCast(seed, opts.locked, opts.must) : DEFAULT_CAST));
  const rng = Rng.derive(seed, 'init');
  const actors = Object.fromEntries(ALL_IDS.map((id) => [id, makeActor(id)])) as Record<CharId, Actor>;
  // 初期関係：全員同じ基準値。プレイヤー専用の補正はしない
  for (const a of ALL_IDS) {
    for (const b of ALL_IDS) {
      if (a === b) continue;
      const r = defaultRelation();
      // v03: 初対面の数値にシード付き ±5（恩義・敵対を除く）
      r.like += rng.int(-5, 5);
      r.trust += rng.int(-5, 5);
      r.wary += rng.int(-5, 5);
      r.threat += rng.int(-5, 5);
      actors[a].rel[b] = r;
    }
  }
  const state: GameState = {
    version: SAVE_VERSION,
    seed,
    cast,
    rng: { s: Rng.derive(seed, 'main').state.s },
    difficulty: opts.difficulty ?? 'normal',
    hero: { gender: opts.gender, name: opts.name },
    day: 1,
    phase: 'prologue',
    phaseLeft: 0,
    simTime: 0,
    actors,
    deals: [],
    infos: {},
    facts: [],
    flags: { rules: 'v11', bgSet: newBgSet(seed) },
    seen: [],
    claimed: [],
    history: [],
    match: null,
    today: {},
    counter: 0,
    lineHist: {},
    relEvents: [],
    board: [],
    log: [],
    lineup: drawLineup(seed),
  };
  applyOldTies(state);
  applyLeans(state);
  applyTwins(state);
  initFriendship(state);
  return state;
}

/** そのゲームの参加者を、いまの顔ぶれにする（続きから・読み込みの時）。古いセーブは actors にいる人から作る */
export function adoptCast(state: GameState): void {
  state.cast ??= Object.keys(state.actors).filter((id) => id !== 'hero' && id in NPC_BY_ID) as NpcId[];
  setCast(state.cast);
}

export function rngOf(state: GameState): Rng {
  return new Rng(state.rng);
}

export function uid(state: GameState, prefix: string): string {
  state.counter += 1;
  return `${prefix}_${state.day}_${state.counter}`;
}

export function rel(state: GameState, a: CharId, b: CharId): Relation {
  const actor = state.actors[a];
  let r = actor.rel[b];
  if (!r) {
    r = defaultRelation();
    actor.rel[b] = r;
  }
  return r;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function adjustRel(state: GameState, a: CharId, b: CharId, d: Partial<Relation>): void {
  if (a === b) return;
  const r = rel(state, a, b);
  if (d.like) r.like = clamp(r.like + d.like, -100, 100);
  if (d.trust) r.trust = clamp(r.trust + d.trust, 0, 100);
  if (d.wary) r.wary = clamp(r.wary + d.wary, 0, 100);
  if (d.debt) r.debt = clamp(r.debt + d.debt, 0, 100);
  if (d.hostility) r.hostility = clamp(r.hostility + d.hostility, 0, 100);
  if (d.threat) r.threat = clamp(r.threat + d.threat, 0, 100);
}

export function aliveIds(state: GameState): CharId[] {
  return ALL_IDS.filter((id) => state.actors[id].alive);
}

/** 決勝（1対1）しか残っていない：もう誰かと組める競技が無いので、協力・同盟の打診を出さない（2026-12-24） */
export const teamsOver = (state: GameState): boolean => state.day >= FINAL_DAY || (state.day === FINAL_DAY - 1 && !!state.today.mainRanking?.length);
/** この 2 人は、もう同じ競技で組めない：決勝だけが残っている時と、このあと奈落マッチで 1 対 1 で戦う 2 人（片方が今日で去る） */
export const noTeam = (state: GameState, a: CharId, b: CharId): boolean => teamsOver(state)
  || (['house', 'gatherPrison', 'prison'].includes(state.phase) && state.actors[a].house === 'prison' && state.actors[b].house === 'prison' && aliveIds(state).filter((x) => state.actors[x].house === 'prison').length === 2);

export function aliveNpcs(state: GameState): NpcId[] {
  return aliveIds(state).filter((id): id is NpcId => id !== 'hero');
}

export function nameOf(state: GameState, id: CharId | string): string {
  if (id === 'hero') return state.hero.name;
  if (id in NPC_BY_ID) return NPC_BY_ID[id as NpcId].name;
  if (id === 'host' || id === 'host_observer') return t('name.host');
  // 裏ゲームの相手（参加者ではない）
  if (id === 'dealer') return t('name.dealer');
  if (id === 'mask') return t('name.mask');
  return String(id);
}

export function shortName(state: GameState, id: CharId | string): string {
  if (id === 'hero') return state.hero.name.split(/\s+/).pop() ?? state.hero.name;
  if (id in NPC_BY_ID) return NPC_BY_ID[id as NpcId].short;
  return nameOf(state, id);
}

export function log(state: GameState, text: string, kind?: string): void {
  state.log.push({ t: state.simTime, day: state.day, text, kind });
  if (state.log.length > 300) state.log.splice(0, state.log.length - 300);
}

export function fact(state: GameState, type: string, actors: CharId[], text: string, data?: Record<string, unknown>): Fact {
  const f: Fact = { t: state.simTime, day: state.day, phase: state.phase, type, actors, text, data };
  state.facts.push(f);
  return f;
}

// ---------------- 情報 ----------------

/** 話題の人が全員まだ館にいるか。もういない人の約束や噂は、売り買いにも立ち話にも出さない（2026-12-25 通し：決勝前夜に、何日も前に脱落した2人の約束を持ちかけてきた） */
export const infoLive = (state: GameState, i: Info): boolean => i.about.every((x) => state.actors[x]?.alive !== false);

export function addInfo(state: GameState, info: Omit<Info, 'id' | 'day'> & { id?: string }): Info {
  const id = info.id ?? uid(state, 'info');
  const full: Info = { ...info, id, day: state.day };
  state.infos[id] = full;
  return full;
}

export function learn(state: GameState, who: CharId, infoId: string, from: Known['from'], conf: number): boolean {
  const a = state.actors[who];
  const cur = a.knows[infoId];
  if (cur && cur.conf >= conf) return false;
  // 主人公が当事者の目撃（「ココが主人公の個室に入っていった」など）は、本人は知っている。手帳・お知らせ・売買・伝聞のどれにも出さない（2026-12-05 本人）
  if (who === 'hero' && state.infos[infoId]?.about.includes('hero') && state.infos[infoId]?.tags.includes('sighting')) return false;
  a.knows[infoId] = { conf: Math.max(cur?.conf ?? 0, conf), from: cur?.from ?? from, day: cur?.day ?? state.day };
  // 誰から聞いたか（人から聞いた時だけ）。あとで「その話、○○から聞いたよ」などに使う（core/ripple.ts）
  if (!cur && from !== 'self' && from !== 'public' && from !== who && state.actors[from]) recordTell(state, from, who, infoId);
  if (who === 'hero' && !cur) {
    const info = state.infos[infoId];
    if (info) log(state, t('tr.noted', { text: info.text }), 'info');
    // 「新しい情報」の通知（押すと内容・情報源・入手日。ui/notices.ts）。公表・人物の紹介・結果・自分の同盟の記録は通知しない
    if (info && from !== 'public' && !['profile', 'result'].includes(info.kind) && !info.tags.includes('life')) {
      const list = (state.notices ??= []);
      const at = clockMinutes(state);
      // 自分の目で見かけた、自分に関わらない人の動き（○○が個室に入った・何か約束していた・相談室に入った）は、
      // 1 件ずつ知らせず、その日の「見かけたこと」1 件にまとめる（2026-11-30 本人「通知が多くて追いつけない」）
      const seen = from === 'self' && !info.about.includes('hero') && (info.tags.includes('sighting') || info.kind === 'deal');
      if (seen) {
        let dg = list.find((n) => n.kind === 'seen' && n.day === state.day);
        if (!dg) {
          dg = { id: uid(state, 'ntc'), kind: 'seen', day: state.day, at, title: t('ntc.seenTitle'), text: '', from: 'self', read: false, lines: [] };
          list.push(dg);
        }
        const ln = dg.lines!.find((x) => x.text === info.text);
        if (ln) { ln.n++; ln.at = at; } else dg.lines!.push({ text: info.text, n: 1, at });
        dg.at = at;
        dg.read = false;
        dg.text = dg.lines!.slice(-1)[0].text;
        // 新しく見かけたものが一番上に来るよう、まとめを一覧の最後（最新）へ移す
        list.splice(list.indexOf(dg), 1);
        list.push(dg);
      } else {
        list.push({ id: uid(state, 'ntc'), kind: 'info', day: state.day, at, title: t('ntc.newInfo'), text: info.text, from, infoId, mine: info.about.includes('hero') || undefined, read: false });
      }
      if (list.length > 200) list.splice(0, list.length - 200);
      // 前に聞いた話と合わない（core/lieMarks.ts）
      for (const x of liesTouched(state, infoId)) {
        const teller = a.knows[x.id].from;
        list.push({ id: uid(state, 'ntc'), kind: 'info', day: state.day, at, title: t(lieMark(state, x.id) === 'exposed' ? 'lie.ntcExposed' : 'lie.ntcDisputed'), text: t('lie.ntcText', { name: shortName(state, teller), text: x.text }), from: teller, infoId: x.id, read: false });
      }
    }
  }
  return !cur;
}

/** 話した記録の上限（古いものから消す） */
const TELL_MAX = 600;

export function rippleOf(state: GameState): RippleState {
  return (state.ripple ??= { tells: [], due: [], done: [] });
}

/** from が to に infoId を話した記録を足す（learn の中から呼ぶ） */
export function recordTell(state: GameState, from: CharId, to: CharId, infoId: string): void {
  const r = rippleOf(state);
  r.tells.push({ i: infoId, f: from, to, d: state.day });
  if (r.tells.length > TELL_MAX) r.tells.splice(0, r.tells.length - TELL_MAX);
}

/** 最後に記録した from→to の話に、売った・「あなたにだけ」・内緒の話の印を付ける（記録が無ければ足す） */
export function markTell(state: GameState, from: CharId, to: CharId, infoId: string, mark: { paid?: boolean; only?: boolean; secret?: boolean }): void {
  const r = rippleOf(state);
  let rec = [...r.tells].reverse().find((x) => x.i === infoId && x.f === from && x.to === to);
  if (!rec) { recordTell(state, from, to, infoId); rec = r.tells[r.tells.length - 1]; }
  if (mark.paid) rec.paid = true;
  if (mark.only) rec.only = true;
  if (mark.secret) rec.secret = true;
}

export function knows(state: GameState, who: CharId, infoId: string): boolean {
  return !!state.actors[who].knows[infoId];
}

/** 全員に公開情報として配る（脱落者を除く） */
export function publish(state: GameState, info: Omit<Info, 'id' | 'day' | 'source'> & { id?: string }): Info {
  const i = addInfo(state, { ...info, source: 'public' });
  for (const id of aliveIds(state)) learn(state, id, i.id, 'public', 1);
  return i;
}

// ---------------- メダル ----------------

/** 原子的なメダル移動。残高不足なら何もせず false */
export function transfer(state: GameState, from: CharId | 'host', to: CharId | 'host', amount: number, reason: string): boolean {
  if (amount < 0) return transfer(state, to, from, -amount, reason);
  if (amount === 0) return true;
  if (from !== 'host') {
    const a = state.actors[from];
    if (a.pieces < amount) return false;
    a.pieces -= amount;
  }
  if (to !== 'host') state.actors[to].pieces += amount;
  fact(state, 'transfer', [from, to].filter((x) => x !== 'host') as CharId[], `${reason}`, { from, to, amount });
  return true;
}

export function activeDeals(state: GameState, a?: CharId, b?: CharId): Deal[] {
  return state.deals.filter(
    (d) => d.status === 'active' && (!a || d.from === a || d.to === a) && (!b || d.from === b || d.to === b),
  );
}

/** 2人の間に有効な同盟/不可侵があるか */
export function allied(state: GameState, a: CharId, b: CharId, kinds: Deal['kind'][] = ['alliance']): Deal | undefined {
  return state.deals.find(
    (d) => d.status === 'active' && kinds.includes(d.kind) && ((d.from === a && d.to === b) || (d.from === b && d.to === a)) && d.untilDay >= state.day,
  );
}

/** 生活の中で組んだ同盟（core/bonds.ts）の仲間。脱落した人は入らない。bonds.ts を読むと循環する所（競技・救いの鍵）から使う */
export const lifeAllies = (state: GameState, id: CharId): CharId[] =>
  (state.alliances?.find((a) => a.endedDay === undefined && a.members.includes(id))?.members ?? []).filter((m) => m !== id && state.actors[m]?.alive);

/** その日のクラウン・マッチがまだこれから（朝の自由時間） */
export const matchAhead = (state: GameState): boolean => state.phase === 'morning' && !state.today.mainRanking?.length;

/** 朝に「明日の競技」と言わない：その日の競技がこれからなら「今日の競技」と言う */
export const matchDayWord = (state: GameState, text: string): string =>
  (matchAhead(state) ? text.replace(/明日(の(?:競技|試合|クラウン・マッチ))/g, '今日$1') : text);

/** 2 人の間に有効な緩い約束（「次は協力しよう」）があるか */
export function pledged(state: GameState, a: CharId, b: CharId): Deal | undefined {
  return allied(state, a, b, ['pledge']);
}

export function piecesOf(state: GameState, id: CharId): number {
  return state.actors[id].pieces;
}
