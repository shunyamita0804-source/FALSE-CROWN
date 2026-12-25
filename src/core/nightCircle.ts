/**
 * 部屋着の時間（21:00〜消灯前）の小さな出来事 4 つ（2026-12-05 本人「部屋着の時間に増やすことの提案は全て賛成」）。
 * - 夜のリビング（lounge）：部屋着の NPC がソファで 2〜3 人の輪になって話す。加わる／少し離れて聞く。話題は
 *   その日いちばん警戒している相手・誰が誰を気にしているか・大会への不満。聞いた話は手帳の「情報」に残り、翌日から使える
 * - 夜の遊び（cards）：遊戯室でハイ＆ロー 3 回勝負。賭けるなら 1 メダル、賭けた人の中で一番当てた人が総取り。
 *   競技ではないので「競技中の個人間メダル禁止」には当たらない。勝ち負けで関係が少し動く
 * - 消灯前の個室の訪問（visit）：部屋着の相手の部屋で、軽い話を 1 つ。込み入った話（身の上・告白）は今まで通り消灯後
 * - 奈落棟の夜（prison）：共同牢の食卓の輪。生活棟への対抗心・暮らしの不満を話し、すり切れたトランプでパンを賭ける。団結が上がる
 * どれも 1 晩に 1 回ずつ（訪問は相手ごとに 1 回）。大きな出来事（ナイト・ブラフ等）が起きている部屋・時間には起きない。
 * 台詞は data/night_circle.json（声なし）、流れは app/nightCircle.ts。結果を決め打ちしない（札は種から、NPC の読みは性格から）。
 */
import { heroChanged } from './heroBath';
import { heroAlt } from '../npc/heroAlt';
import data from '../data/night_circle.json';
import { HIDDEN, type CharId, type NpcId } from '../data/characters';
import { SPEECH_STYLE, YOU } from '../npc/speech';
import { FRIEND, addFriend, addRespect, friendOf } from './friendship';
import { addInfo, adjustRel, aliveIds, aliveNpcs, learn, rel, shortName, transfer } from './state';
import { heroWing, wingNpcs } from './lifeScenes';
import { rankEdge } from './tvshow';
import { CLOCK, clockMinutes } from './clock';
import { isLover, loverCallKey } from './lover';
import { Rng } from './rng';
import type { GameState } from './types';
import { genderOf } from '../world/access';

export type CircleKind = 'lounge' | 'cards' | 'prison';
export type TopicId = 'rival' | 'love' | 'gripe';

/** 輪ができる時間：部屋着になってから、就寝の支度（消灯の 40〜60 分前）まで */
export const CIRCLE_FROM = CLOCK.nightwear;
export const CIRCLE_TO = CLOCK.curfew - 40;
/** 個室の訪問で軽い話ができるのは、部屋着になってから消灯まで */
export const VISIT_FROM = CLOCK.nightwear;

/** 輪ができる部屋 */
export const CIRCLE_ROOM: Record<CircleKind, string> = { lounge: 'dining', cards: 'game_room', prison: 'prison_cells' };
export const circleKindOf = (s: GameState, room: string): CircleKind | null => {
  const prison = heroWing(s) === 'prison';
  if (prison) return room === 'prison_cells' ? 'prison' : null;
  return room === 'dining' ? 'lounge' : room === 'game_room' ? 'cards' : null;
};

type Hidden = Record<string, number>;
const v = (id: CharId, k: string): number => ((HIDDEN[id] ?? {}) as Hidden)[k] ?? 5;
export const styleOf = (id: CharId): string => SPEECH_STYLE[id] ?? 'casual';

type ByStyle = Record<string, string>;
type Choice = { id: 'agree' | 'other'; label: string; line: string; react: string };
type Topic = { open: ByStyle; reply: ByStyle; choices: Choice[]; info: string };
export const CIRCLE = data as unknown as {
  lounge: { intro: string; join: string; listen: string; pass: string; caught: string; joinLine: string; silent: string; topics: Record<TopicId, Topic> };
  cards: Record<string, string> & { invite: ByStyle; win: ByStyle; lose: ByStyle };
  visit: { greet: ByStyle; people: Record<string, Record<VisitGreet, string>>; replyWarm: Record<VisitTopic, ByStyle>; byeWarm: ByStyle; q: string; topics: { id: VisitTopic; label: string }[]; hero: Record<VisitTopic, string>; reply: Record<VisitTopic, ByStyle>; /** 今日の試合で上位だった人の「今日の試合」 */ matchTop: ByStyle; /** 決勝前夜（残り 2 人）の「明日のこと」 */ mourn: ByStyle; eve: ByStyle; good: string; plain: string; bye: ByStyle; close: string };
  prison: { intro: string; topics: Record<'rival' | 'gripe', Topic>; cards: string; play: string; watch: string; breadWin: string; breadLose: string };
};
export type VisitTopic = 'match' | 'tomorrow' | 'small';

/** 話し方ごとの行。人の id の行（男女で変える物は <id>_f / <id>_m）を先に、無ければ口調の型（<style>_f / <style>_m を先に見る）。2026-12-18 本人「型ではなく人それぞれに」 */
export function byStyle(s: GameState, m: ByStyle, id: CharId): string {
  const st = styleOf(id);
  return m[`${id}_${genderOf(s, id)}`] ?? m[id] ?? m[`${st}_${genderOf(s, id)}`] ?? m[st] ?? m.casual ?? m[`casual_${genderOf(s, id)}`] ?? Object.values(m)[0] ?? '';
}

/** 部屋着でいるか（生活棟の人だけ。シャワーを浴びた人から 21:00 に、21:30 には全員。消灯後も）。ui/art.ts の夜のギャップと同じ決まり */
export function wearingNight(s: GameState, id: CharId): boolean {
  const a = s.actors[id];
  if (!a || id === 'hero' || a.house === 'prison') return false;
  if (s.phase === 'curfew') return true;
  if (s.phase !== 'night') return false;
  // シャワーを浴びて出てきた人だけ（個室に着替えを取りに戻り→シャワー→部屋着。2026-12-05 本人。時刻だけで全員を着替えさせない）
  return !!s.flags[`bathed:${s.day}:${id}`];
}

/**
 * 主人公が部屋着でいるか（2026-12-21 本人「じゃあ全部作ろう」。それまで主人公だけ夜も昼の服で歩いていた）。
 * NPC と同じ決まり：生活棟にいて、着替えを取ってシャワーを浴びたら（core/heroBath.ts、2026-12-23 本人）、消灯後は浴びていなくても。奈落棟は着替えない。
 * 絵は characters/<主人公の絵のフォルダ>/night_a/。絵が無い職業は昼の服のまま（FieldScene.folderOf）
 */
export function heroWearingNight(s: GameState): boolean {
  const a = s.actors.hero;
  if (!a || a.house === 'prison') return false;
  if (s.phase === 'curfew') return true;
  return s.phase === 'night' && heroChanged(s);
}

/** NPC が輪に集まりに行く時間か（棟ごと。奈落棟は部屋着に着替えないので時刻だけ） */
export function circleTime(s: GameState): boolean {
  if (s.phase !== 'night') return false;
  const m = clockMinutes(s);
  return m >= CIRCLE_FROM && m < CIRCLE_TO;
}

/** NPC が輪に行くなら、その部屋（生活棟はリビングか遊戯室、奈落棟は共同牢の食卓）。部屋着になっていない人は行かない */
export function circleRoomFor(s: GameState, id: NpcId, rng: Rng): string | null {
  if (!circleTime(s)) return null;
  const a = s.actors[id];
  if (!a?.alive) return null;
  if (a.house === 'prison') return 'prison_cells';
  if (!wearingNight(s, id)) return null;
  // 勝負ごとが好きな人ほど遊戯室へ
  return rng.chance(Math.min(0.7, 0.15 + v(id, 'risk') * 0.05)) ? 'game_room' : 'dining';
}

/** 輪に座る席（リビングはソファだけ、遊戯室はテーブル、共同牢は食卓と長椅子） */
export function isCircleSeat(room: string, seatId: string): boolean {
  if (room === 'dining') return seatId.startsWith('sofa_');
  if (room === 'prison_cells') return seatId.startsWith('dining_') || seatId.startsWith('talk_bench');
  return true;
}

/** 輪へ行く気の強さ（思考の候補の重み。部屋で過ごす 7・探索などより少し上で、温かい人ほど集まり、一匹狼は行かないこともある） */
export function circleUtility(id: NpcId): number {
  return 10 + (v(id, 'warmth') - 5) * 0.5 + (v(id, 'followership') - 5) * 0.2 - (v(id, 'independence') - 5) * 0.3;
}

export const doneKey = (s: GameState, kind: CircleKind | `visit:${string}`): string => `circle:${kind}:${s.day}`;
export const circleDone = (s: GameState, kind: CircleKind | `visit:${string}`): boolean => !!s.flags[doneKey(s, kind)];
export const markCircle = (s: GameState, kind: CircleKind | `visit:${string}`): void => { s.flags[doneKey(s, kind)] = true; };

/** いまその部屋で輪になっている人（主人公と同じ棟・部屋着・座っているか、留まっている人）。2 人に満たなければ空 */
export function circleMembers(s: GameState, room: string): NpcId[] {
  const kind = circleKindOf(s, room);
  if (!kind || !circleTime(s)) return [];
  const here = wingNpcs(s).filter((id) => {
    const a = s.actors[id];
    if (a.pos.room !== room || a.step || a.path.length || a.route.length) return false;
    if (kind !== 'prison' && !wearingNight(s, id)) return false;
    return !!a.seat || a.goal?.note === 'at';
  });
  return here.length >= 2 ? here.slice(0, kind === 'lounge' ? 3 : 4) : [];
}

// ---------------- 話の輪（リビング・奈落棟） ----------------

export interface TalkPlan { topic: TopicId; a: NpcId; b: NpcId; t?: CharId; lover?: NpcId; loved?: NpcId }

/** 話題を選ぶ（その日・その顔ぶれで決まる）。話し手 a と相づちの b */
export function talkPlan(s: GameState, kind: 'lounge' | 'prison', members: NpcId[]): TalkPlan {
  const rng = Rng.derive(s.seed, `circle:${kind}:${s.day}`);
  const ms = [...members].sort();
  const a = ms[rng.int(0, ms.length - 1)];
  const b = ms.find((n) => n !== a)!;
  const others = aliveNpcs(s).filter((n) => !members.includes(n));
  // いちばん警戒している相手（奈落棟は生活棟の人から）
  const pool = (kind === 'prison' ? others.filter((n) => s.actors[n].house !== 'prison') : others);
  // 生活棟の話は「今日いちばん怖かったのは」なので、今日の試合で上の半分にいた人から（下の方で終わった人を怖がらない。2026-12-25）
  const today = s.today.mainRanking ?? [];
  const feared = (n: CharId): boolean => kind === 'prison' || (today.includes(n) && today.indexOf(n) < Math.ceil(today.length / 2));
  const rival = pool.filter(feared).sort((x, y) => rel(s, a, y).threat - rel(s, a, x).threat || x.localeCompare(y))[0];
  const topics: TopicId[] = [];
  if (rival) topics.push('rival');
  // 誰が誰を気にしているか（生活棟の、輪にいない 2 人。気持ちが 25 以上ある時だけ）
  let lover: NpcId | undefined;
  let loved: NpcId | undefined;
  if (kind === 'lounge') {
    let best = 24;
    const wing = wingNpcs(s).filter((n) => !members.includes(n));
    for (const x of wing) for (const y of wing) {
      if (x === y || genderOf(s, x) === genderOf(s, y)) continue;
      const l = rel(s, x, y).like;
      if (l > best) { best = l; lover = x; loved = y; }
    }
    if (lover) topics.push('love');
  }
  topics.push('gripe');
  const topic = topics[rng.int(0, topics.length - 1)];
  return { topic, a, b, t: topic === 'rival' ? rival : undefined, lover, loved };
}

export function fillCircle(s: GameState, text: string, p: Partial<TalkPlan> & { names?: string; h?: CharId; n?: CharId; w?: CharId }, speaker?: CharId): string {
  return heroAlt(text)
    .replace(/\{a\}/g, p.a ? shortName(s, p.a) : '')
    .replace(/\{t\}/g, p.t ? shortName(s, p.t) : '')
    .replace(/\{b\}/g, p.lover ? shortName(s, p.lover) : '')
    .replace(/\{c\}/g, p.loved ? shortName(s, p.loved) : '')
    .replace(/\{h\}/g, p.h ? shortName(s, p.h) : '')
    .replace(/\{n\}/g, p.n ? shortName(s, p.n) : '')
    .replace(/\{w\}/g, p.w ? shortName(s, p.w) : '')
    .replace(/\{names\}/g, p.names ?? '')
    .replace(/\{you\}/g, (speaker && YOU[speaker]) ?? '{player}');
}
export const namesOf = (s: GameState, ids: CharId[]): string => ids.map((n) => shortName(s, n)).join('と');

/** 聞いた話を手帳の「情報」に残す（翌日から会話の売り買い・相談に使える） */
function keepInfo(s: GameState, kind: 'lounge' | 'prison', p: TalkPlan, members: NpcId[]): void {
  const T = (kind === 'lounge' ? CIRCLE.lounge.topics : CIRCLE.prison.topics) as Record<string, Topic>;
  const tp = T[p.topic];
  if (!tp) return;
  const text = fillCircle(s, tp.info, p);
  const truth = p.topic === 'love' ? rel(s, p.lover!, p.loved!).like >= 40 : true;
  const about = [p.a, ...(p.t ? [p.t] : []), ...(p.lover ? [p.lover, p.loved!] : [])] as CharId[];
  const info = addInfo(s, { kind: p.topic === 'love' ? 'rumor' : 'profile', text, truth, about, source: p.a, value: p.topic === 'gripe' ? 1 : 2, tags: ['night', 'circle', kind, p.topic] });
  for (const w of ['hero', ...members] as CharId[]) learn(s, w, info.id, w === 'hero' ? p.a : 'public', p.topic === 'love' ? 0.6 : 0.9);
}

/** 少し離れて聞いた：一番疑り深い人に気づかれると、話は止まる（情報は残らず、少し気まずい） */
export function listenCaught(s: GameState, members: NpcId[]): NpcId | null {
  const rng = Rng.derive(s.seed, `circleListen:${s.day}:${members.join(',')}`);
  const n = [...members].sort((x, y) => v(y, 'suspicion') - v(x, 'suspicion') || x.localeCompare(y))[0];
  return rng.chance(0.1 + v(n, 'suspicion') * 0.04) ? n : null;
}

export type TalkPick = 'agree' | 'other' | 'silent' | 'listen' | 'caught';
/** 話の輪の結果（関係・団結・情報） */
export function resolveTalk(s: GameState, kind: 'lounge' | 'prison', members: NpcId[], p: TalkPlan, pick: TalkPick): void {
  markCircle(s, kind);
  if (pick === 'caught') {
    for (const n of members) adjustRel(s, n, 'hero', { like: -1, wary: 2 });
    return;
  }
  keepInfo(s, kind, p, members);
  if (pick === 'listen') return;
  // 輪に加わった：顔ぶれと少し打ち解ける
  for (const n of members) addFriend(s, 'hero', n, 1, `circle:${kind}:${s.day}:${n}`);
  if (pick === 'agree') {
    addFriend(s, 'hero', p.a, 2, `circleAgree:${s.day}`);
    if (p.topic === 'love') for (const n of members) if (v(n, 'honesty') >= 7 && n !== p.a) adjustRel(s, n, 'hero', { like: -1 });
  } else if (pick === 'other') {
    if (p.topic === 'love') {
      adjustRel(s, p.a, 'hero', { like: -1 });
      for (const n of members) if (v(n, 'honesty') >= 6 && n !== p.a) { adjustRel(s, n, 'hero', { like: 2, trust: 1 }); addRespect(s, n, 1, `circleHonest:${s.day}`); }
    } else if (p.topic === 'rival' && p.t) {
      addRespect(s, p.a, 1, `circleOther:${s.day}`);
    } else {
      for (const n of members) if (v(n, 'dominance') >= 6) addRespect(s, n, 1, `circleOther:${s.day}`);
    }
  }
  if (kind === 'prison' && s.wing) {
    const d = pick === 'agree' ? 4 : pick === 'other' ? (p.topic === 'rival' ? -2 : 2) : 2;
    s.wing.unity = Math.max(0, Math.min(100, s.wing.unity + d));
  }
}

// ---------------- ハイ＆ロー（遊戯室・奈落棟） ----------------

const CARD_NAMES = ['', 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const cardName = (n: number): string => CARD_NAMES[n] ?? String(n);

export interface HiLo {
  /** 4 枚（1 枚目を見て 2 枚目を当てる、を 3 回） */
  cards: number[];
  /** NPC の読み（true＝上） */
  npcCalls: Map<NpcId, boolean[]>;
}
/** 札と NPC の読み（種から決まる。NPC は確率の高い方を読むが、勝負好きは逆張りすることがある） */
export function dealHiLo(s: GameState, kind: 'cards' | 'prison', players: NpcId[]): HiLo {
  const rng = Rng.derive(s.seed, `hilo:${kind}:${s.day}`);
  const cards: number[] = [];
  while (cards.length < 4) cards.push(rng.int(1, 13));
  const npcCalls = new Map<NpcId, boolean[]>();
  for (const n of players) {
    npcCalls.set(n, [0, 1, 2].map((i) => {
      const safe = cards[i] <= 7;
      return rng.chance(0.08 + v(n, 'risk') * 0.025) ? !safe : safe;
    }));
  }
  return { cards, npcCalls };
}
/** 1 回の当たり（同じ数は誰も当たらない） */
export const hiloRight = (cards: number[], i: number, high: boolean): boolean => cards[i + 1] !== cards[i] && (cards[i + 1] > cards[i]) === high;

/** メダルを賭ける NPC（手持ちがあって、勝負好き） */
export function cardBettors(s: GameState, players: NpcId[]): NpcId[] {
  return players.filter((n) => s.actors[n].pieces >= 1 && v(n, 'risk') >= 6);
}

export interface HiLoEnd { scores: Map<CharId, number>; winner: CharId | null; potWinner: CharId | null; pot: number }
/** 結果：一番多く当てた人（並んだら引き分け）。賭けた人どうしで一番の人が総取り（並んだら戻す） */
export function resolveHiLo(s: GameState, kind: 'cards' | 'prison', players: NpcId[], deal: HiLo, heroCalls: boolean[] | null, heroBet: boolean): HiLoEnd {
  markCircle(s, kind === 'cards' ? 'cards' : 'prison');
  const scores = new Map<CharId, number>();
  if (heroCalls) scores.set('hero', heroCalls.filter((h, i) => hiloRight(deal.cards, i, h)).length);
  for (const n of players) scores.set(n, (deal.npcCalls.get(n) ?? []).filter((h, i) => hiloRight(deal.cards, i, h)).length);
  const top = (ids: CharId[]): CharId | null => {
    const best = Math.max(...ids.map((x) => scores.get(x) ?? 0));
    const at = ids.filter((x) => (scores.get(x) ?? 0) === best);
    return at.length === 1 ? at[0] : null;
  };
  const winner = top([...scores.keys()]);
  let potWinner: CharId | null = null;
  let pot = 0;
  if (kind === 'cards') {
    const bettors: CharId[] = [...cardBettors(s, players), ...(heroBet && heroCalls && s.actors.hero.pieces >= 1 ? ['hero' as CharId] : [])];
    if (bettors.length >= 2) {
      potWinner = top(bettors);
      if (potWinner) {
        for (const b of bettors) if (b !== potWinner && transfer(s, b, potWinner, 1, `遊戯室のハイ＆ロー（DAY${s.day}）`)) pot++;
        pot++;
      }
    }
  }
  if (heroCalls) {
    // 一緒に遊んだ：少し打ち解ける。勝てば勝負好きから一目置かれ、負けず嫌いの負けた人は少しむっとする
    for (const n of players) addFriend(s, 'hero', n, 1, `${kind}:${s.day}:${n}`);
    if (winner === 'hero') for (const n of players) {
      if (v(n, 'risk') >= 6) addRespect(s, n, 1, `hilo:${s.day}`);
      if (v(n, 'pride') >= 7 && potWinner === 'hero') adjustRel(s, n, 'hero', { like: -1 });
    }
    if (kind === 'prison' && s.wing) s.wing.unity = Math.min(100, s.wing.unity + 1);
    if (kind === 'prison' && winner) s.flags[`bread:${s.day + 1}`] = winner;
  }
  if (winner && winner !== 'hero' && kind === 'cards') {
    const info = addInfo(s, { kind: 'fact', text: `DAY${s.day}：遊戯室のハイ＆ローで${shortName(s, winner)}が勝った${potWinner ? `（${shortName(s, potWinner)}が${pot}メダル）` : ''}`, truth: true, about: [winner], source: 'public', value: 0, tags: ['night', 'cards'] });
    learn(s, 'hero', info.id, 'self', 1);
  }
  return { scores, winner, potWinner, pot };
}

// ---------------- 消灯前の個室の訪問 ----------------

/** 招かれて入った相手の部屋で、軽い話の場面を出すか（部屋着の時間・相手は部屋着・その夜まだ） */
export function visitDue(s: GameState, owner: NpcId): boolean {
  if (s.phase !== 'night' || clockMinutes(s) < VISIT_FROM) return false;
  // 恋人の方から誘った夜は、シャワーがまだでも部屋の場面にする（ふつうの会話だけで終わっていた。2026-12-24）
  const called = isLover(s, owner) && !!s.flags[loverCallKey(s)];
  if ((!called && !wearingNight(s, owner)) || circleDone(s, `visit:${owner}`)) return false;
  return s.actors[owner].pos.room === s.actors.hero.pos.room;
}
/** 話題が相手に合うか（勝負の話＝負けず嫌い・野心、明日の話＝計算高い・慎重、他愛ない話＝温かい人） */
export function visitFit(owner: NpcId, topic: VisitTopic): boolean {
  const score = { match: v(owner, 'pride') + v(owner, 'ambition'), tomorrow: v(owner, 'rational') + v(owner, 'scheming'), small: v(owner, 'warmth') * 2 };
  const best = (Object.keys(score) as VisitTopic[]).sort((a, b) => score[b] - score[a] || a.localeCompare(b))[0];
  return best === topic || score[topic] >= 14;
}
export type VisitGreet = 'low' | 'mid' | 'high' | 'seenLow' | 'seenHigh' | 'deep';
/** その夜、その人の方から「部屋で話さないか」と誘い、主人公が応じたか（app/game.ts の askHeroIn が付ける） */
export const askedInKey = (s: GameState, id: CharId): string => `askedIn:${s.day}:${id}`;
/** その夜、もう部屋着の姿を見たか（同じ部屋に居合わせた・話した。app/nightCircle.ts の tick が付ける） */
export const sawNightKey = (s: GameState, id: CharId): string => `sawNight:${s.day}:${id}`;
export function markSawNight(s: GameState): void {
  const room = s.actors.hero.pos.room;
  for (const [id, a] of Object.entries(s.actors)) {
    if (id === 'hero' || !a.alive || a.pos.room !== room) continue;
    if (wearingNight(s, id as NpcId) && !s.flags[sawNightKey(s, id as NpcId)]) s.flags[sawNightKey(s, id as NpcId)] = 1;
  }
}
/** 友好度の段（2026-12-06 の距離感：20 未満＝他人、20〜＝顔見知り、50〜＝打ち解けた段で仲良しの言い方、80〜＝深い一言が足される） */
export function visitTier(s: GameState, owner: NpcId): 'low' | 'mid' | 'high' {
  const f = friendOf(s, owner);
  return f >= FRIEND.tier.open ? 'high' : f >= FRIEND.tier.known ? 'mid' : 'low';
}
/**
 * 訪問の出だし（2026-12-05 本人の実機指摘：友好度 92 なのに初対面のような台詞、もうリビングで部屋着を見ているのに「この格好を見られるのは特別」）。
 * 人ごとの台詞（data/night_circle.json の visit.people）。無い人は話し方ごとの前の台詞
 */
export function visitGreet(s: GameState, owner: NpcId): string[] {
  const P = CIRCLE.visit.people[owner];
  if (!P) return [byStyle(s, CIRCLE.visit.greet, owner)];
  const tier = visitTier(s, owner);
  const seen = !!s.flags[sawNightKey(s, owner)];
  // 自分から誘った人は、待っていた言い方で迎える（誘っておいて「部屋まで、何ですか」と言っていた。2026-12-25）
  const first = s.flags[askedInKey(s, owner)] ? (tier === 'high' ? P.high : P.mid) : seen ? (tier === 'high' ? P.seenHigh : P.seenLow) : P[tier];
  return friendOf(s, owner) >= FRIEND.tier.close && P.deep ? [first, P.deep] : [first];
}
/** 打ち解けた段（友好度 50〜）なら、返事と別れの言葉も親しい言い方に */
export const visitWarm = (s: GameState, owner: NpcId): boolean => friendOf(s, owner) >= FRIEND.tier.open;
/** 話題への返事。今日の試合で上位だった人は悔しがらず、決勝前夜は「明日も一緒に残ろう」と言わない（2026-12-25） */
export function visitReply(s: GameState, owner: NpcId, topic: VisitTopic): string {
  const V = CIRCLE.visit;
  if (topic === 'tomorrow' && aliveIds(s).length <= 2) return byStyle(s, V.eve, owner);
  if (topic === 'tomorrow' && s.flags[`mournOut:${s.day}`] === owner) return byStyle(s, V.mourn, owner);
  const warm = visitWarm(s, owner);
  const rank = s.today.mainRanking ?? [];
  const won = rank.includes(owner) && rank.indexOf(owner) < rankEdge(rank.length);
  if (topic === 'match' && !warm && won) return byStyle(s, V.matchTop, owner);
  return byStyle(s, (warm ? V.replyWarm : V.reply)[topic], owner);
}
export function resolveVisit(s: GameState, owner: NpcId, topic: VisitTopic): boolean {
  markCircle(s, `visit:${owner}`);
  const fit = visitFit(owner, topic);
  addFriend(s, 'hero', owner, fit ? 3 : 1, `nightVisit:${s.day}:${owner}`);
  return fit;
}
