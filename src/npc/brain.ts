/**
 * NPC の自律行動（自由行動フェーズ）。
 * シミュレーション時間で動き、意思決定は一定間隔（暫定 3 秒）。候補の効用を
 * 0.38*生存 + 0.22*将来優位 + 0.13*メダル + 0.12*関係 + 0.10*個人目標 + 0.05*探索 - 0.22*危険 - 0.10*時間
 * で評価し、人格ごとの重みを掛ける。プレイヤーも他の NPC と同じ「相手候補」の 1 人として扱う。
 */
import { hardToday, passOnOk, rippleMeet } from '../core/ripple';
import { asleep, noteAwake } from '../core/morning';
import { sceneBreath } from '../core/sceneHold';
import { hiddenInCubicle, isCubicleRoom, isWashRoom, showerRoomFor, tickToilets, toiletRoomFor, washFull } from '../world/toilet';
import { homeOf, isCell, isPrivateRoom, ownerOfRoom } from '../world/rooms';
import { NPC_BY_ID, PROFILES, type CharId, type NpcId } from '../data/characters';
import { CONFIG, FINAL_DAY } from '../data/config';
import { CLOCK, clockMinutes, lifeSlot } from '../core/clock';
import { isWatchSeat, WATCH_SEATED_MAX, WATCH_SPOTS, watchLine } from '../core/broadcast';
import { watchCheerLine } from '../core/cheer';
import { t } from '../i18n/i18n';
import { Rng } from '../core/rng';
import { activeDeals, addInfo, adjustRel, aliveIds, aliveNpcs, allied, pledged, fact, infoLive, learn, nameOf, rel, rngOf, noTeam } from '../core/state';
import type { Actor, GameState, Info } from '../core/types';
import { activeClue } from '../story/clues';
import { canEnter, passFn } from '../world/access';
import { isRetired } from '../world/maps';
import { ROOMS, inspectsOf } from '../world/maps';
import { nearestFree, roomRoute } from '../world/path';
import { aloneToday, noteApproach, wantsApproach } from '../core/aftermath';
import { talkWants } from '../core/talkEvents';
import { HANGOUT_ODDS, LIVING_HANGOUT_ROOMS, PASS_THROUGH_ROOMS, PRISON_SPOTS, hangoutOf, watchHabit } from '../data/hangouts';
import { remarkPair } from './pairRemarks';
import { GIFT_MARK, carrying, noteErrand, npcBuy, npcHandOver, wantsErrand } from '../core/npcGift';
import { APPROACH, approachedRecently, noteAnyApproach, INVITES_PER_DAY, chatHazard, chatUrge, chatSeeks, inviteOdds, mayInvite, noteSeek, sociability, chatWants, heroStill, noteChat, noteHeroMotion } from '../core/approachChat';
import { actorsIn, collisionOf, distance, finishStep, homeSpot, moveActor, occupiedSet, ownStep, seatUsable, setPathTo, setRouteTo, speedOf } from '../world/sim';
import { justEntered } from '../world/presence';
import { conditionSpeed } from '../core/lifeScenes';
import { nightPeople } from '../core/nightOut';
import { circleRoomFor, circleUtility, isCircleSeat } from '../core/nightCircle';
import { MORNING_SHOWER, MORNING_SHOWER_TO, morningShowerAt, nightShowerAt, toiletLikely, toiletPerDay } from '../core/routine';
import { chatLines, fakeWhisper, pledgeLines, sayLines, whisper } from './chatter';
import { smallRoom, smallTalk, watchQuiet, watchTogether, tickSmalltalk } from './smalltalk';
import { tickMealAfter } from '../core/mealScene';
import { HALL_ROOM, hallPickSpot, hallWanderSpots } from '../world/hallspots';
import { hallWaiting } from '../core/hallwait';
import { reserveSeat, seatOf, seatTile, sitDown, standUp, sweepSeats, freeSeats } from '../world/seats';
import { testAppeal } from '../core/day1proto';
import { seatsOf, type Seat } from '../world/furniture';
import { absorb, accuse, commit, counterRounds, evaluate, perceivedStrength, type Proposal } from './negotiation';
import { wantedPartners } from './group';
import { addInvite, endInvite, invited, INVITE_TIME, inviteVerdict, isBedroom, isPrivate, othersPresent, ownerOf, visitVerdict, witnessEntry } from './social';
import { canQueue, goingToReception, recState, RECEPTION, reserveQueue, tickReception } from '../world/reception';

export interface BrainEvent {
  type: 'approach' | 'talk' | 'deal' | 'found' | 'rumor' | 'invite' | 'sight' | 'followEnd' | 'knock' | 'gift';
  /** 提案も出来事も無く、雑談の話題で話しかけてきた（core/approachChat.ts） */
  chat?: boolean;
  npc: NpcId;
  other?: CharId;
  proposal?: Proposal;
  text?: string;
}

const THINK = 3000;
const TALK_TIME = 12_000;
/** 用事が済んだ後、次の行動を決めるまでその場で過ごす時間 */
const PAUSE_MIN = 6000;
const PAUSE_MAX = 14_000;
/** 着いた場所で過ごす時間 */
// その場で過ごす長さ。2026-11-30 本人「みんなブワーって動いてて追いつけない」：歩く速さは変えず、着いた先で過ごす時間を延ばして
// 予定の切り替えを減らす（30〜80 秒 → 50〜120 秒。座れる所では座って過ごすので、止まって見えにくい）
// 2026-12-23 本人「NPC の動きがちょっと少ないように見えます」：50〜120 秒 → 40〜95 秒（30〜80 秒だと「追いつけない」と言われた値に戻るため、その間）
const STAY_MIN = 40_000;
const STAY_MAX = 95_000;
const SEARCH_TIME = 6000;
/** 食事で席に着いている長さ（ゲーム内の分）。食事の時間帯の終わりまでには立つ（本人の指示 2026-11-29：食事時間は着席して過ごす） */
const MEAL_MIN = 30;
const MEAL_MAX = 45;
/** ゲーム内の 1 分の実時間（ms） */
const GAME_MINUTE_MS = 1000 / CLOCK.minutesPerSecond / CLOCK.realRate;
const BATH_TIME = 20_000;
/** その場で過ごす時に、空いた椅子があれば座る割合 */
const SIT_CHANCE = 0.75;

function prof(id: NpcId) {
  return PROFILES[id];
}

/** その日の「同盟したい度合い」：競技前で、まだ味方が少ないほど高い */
function allianceNeed(state: GameState, id: NpcId): number {
  const n = activeDeals(state, id).filter((d) => (d.kind === 'alliance' || d.kind === 'pledge') && d.untilDay >= state.day).length;
  const pre = state.phase === 'morning' || state.phase === 'strategy' ? 1 : state.phase === 'house' ? 0.5 : 0.3;
  // 持ちたい協力関係の数：集団を作りたい人・ついて行きたい人ほど多く、自立した人は 1 件（集団行動の性格）
  const want = wantedPartners(id);
  return Math.max(0, (want - n) / want) * pre;
}

/** a から見た「b と話す」効用（0..100 尺度の合成） */
function talkUtility(state: GameState, a: NpcId, b: CharId): number {
  const w = prof(a).utilityWeights;
  const r = rel(state, a, b);
  const need = allianceNeed(state, a);
  const strength = perceivedStrength(state, b);
  const survival = need * (30 + strength * 30) * (allied(state, a, b) ? 0.2 : 1);
  const future = need * 20 + (state.actors[b].pieces > state.actors[a].pieces ? 6 : 0);
  // 売れる情報を持っているか（相手が知らない情報の数）
  const sellable = Object.keys(state.actors[a].knows).filter((k) => !state.actors[b].knows[k] && (state.infos[k]?.value ?? 0) >= 1 && state.infos[k]?.source !== 'public').length;
  const piece = Math.min(20, sellable * 6) * (NPC_BY_ID[a].personality.greed / 100);
  const relation = 20 + r.like * 0.4 + (r.trust - 40) * 0.3 + r.debt * 0.2;
  // DAY1 試作：アセンブルパズルの成績（パズルの実績）。重みは小さく、声のかかっている人ほど下がる（core/day1proto.ts）
  const test = testAppeal(state, a, b) * 18;
  const risk = r.hostility * 0.6 + Math.max(0, r.wary - 40) * 0.5;
  return 0.38 * survival * w.survival + 0.22 * future * w.futureAdvantage + 0.13 * piece * w.pieceValue + 0.12 * relation * w.relationship - 0.22 * risk * w.risk + test;
}

function reachable(state: GameState, a: Actor, room: string): number | null {
  if (a.pos.room === room) return 0;
  const route = roomRoute(a.pos.room, room, passFn(state, a.id));
  return route ? route.length : null;
}

/** 未調査の調査地点（立ち入れる部屋のみ） */
function unsearched(state: GameState, a: Actor): { room: string; id: string; x: number; y: number; event?: string }[] {
  const out: { room: string; id: string; x: number; y: number; event?: string }[] = [];
  for (const room of Object.values(ROOMS)) {
    if (room.area === 'secret' || isPrivateRoom(room.id) || isRetired(room.id)) continue;
    // 玄関ホールには基本だれも行かない（2026-12-05 本人）
    if (room.id === 'entrance_side') continue;
    if (!canEnter(state, a.id, room.id)) continue;
    for (const ins of inspectsOf(room, state.flags)) {
      if (a.searched.includes(ins.id)) continue;
      const clue = activeClue(state.flags, ins.event);
      if (!clue) continue;
      if (clue.fromDay && state.day < clue.fromDay) continue;
      if (clue.nightOnly && state.phase !== 'night') continue;
      out.push({ room: room.id, id: ins.id, x: ins.x, y: ins.y, event: ins.event });
    }
  }
  return out;
}

/** 個室の扉がある通路（生活棟の廊下、奈落棟の共同牢） */
const corridorOf = (privateRoomId: string): string => ROOMS[privateRoomId].doors[0].to;

/**
 * 就寝の支度の時刻を過ぎているか。21:00 からは入浴で個室へ戻る人が多く、21:20 には全員が戻り始める。
 * 奈落棟の部屋を割り当てられていて上の階にいる人は、道のりが長いので 21:00 に戻り始める。
 * lead は「消灯の何分前か」（人ごとに 50〜69 分前、2026-12-05）。id を省くと 50 分前で判定する。
 */
export function bedLead(state: GameState, id?: CharId): number {
  // 寝る前のトイレの個室の時間を延ばした（2026-12-05）ので、支度を 10〜29 分早める。人ごとにずらして、全員が同時にトイレに並ばないように
  if (!id) return 50;
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const lead = 50 + (h % 20);
  return isCell(homeOf(state, id)) && ROOMS[state.actors[id].pos.room]?.area !== 'prison' ? lead + 20 : lead;
}
export function bedtime(state: GameState, id?: CharId): boolean {
  return state.phase === 'night' && clockMinutes(state) >= CLOCK.curfew - bedLead(state, id);
}

/**
 * 過ごす場所を選ぶ：半分は、その部屋で落ち着いている人（主人公も）の近くへ行く。広いリビングの端と端に散ったままだと、
 * 顔を合わせる事も話す事も無かった（2026-12-23 本人「NPC 同士で動いたりがあんまりない」）。敵視している相手のそばは選ばない
 */
function companySpot(state: GameState, a: Actor, room: string, rng: Rng): { x: number; y: number } {
  const spots = awayFromDoors(room);
  const near = actorsIn(state, room).filter((o) => o.id !== a.id && !o.step && !o.path.length && rel(state, a.id, o.id).hostility < 40);
  if (!near.length || !rng.chance(0.5)) return rng.pick(spots);
  const o = rng.pick(near);
  const by = (p: { x: number; y: number }) => Math.abs(p.x - o.pos.x) + Math.abs(p.y - o.pos.y);
  return rng.pick([...spots].sort((p, q) => by(p) - by(q)).slice(0, 2));
}

function think(state: GameState, a: Actor, rng: Rng): void {
  const id = a.id as NpcId;
  const def = NPC_BY_ID[id];
  const w = prof(id).utilityWeights;
  const cands: { u: number; run: () => void }[] = [];
  const home = homeOf(state, id);
  // 朝、起きる時刻の前は個室で眠っている（人ごとにばらばら。core/morning.ts）
  if (asleep(state, id)) {
    a.nextThink = state.simTime + 3000;
    return;
  }
  // 就寝の支度：消灯の 40 分前からは、割り当てられた個室へ戻って過ごす
  if (bedtime(state, id) && canEnter(state, id, home)) {
    // まだ夜のシャワーを浴びていない人は、寝る前に浴びる（着替えを取ってから。浴びないまま昼の服で夜を過ごさない。2026-12-19 本人「ユリアが部屋着に着替えない」）。
    // 消灯の 25 分前を過ぎたら、もう浴びない（消灯で全員が部屋着になる）
    if (lateShower(state, a, id, home)) return;
    // 寝る前のトイレ（全員、1 回。core/routine.ts）。済んでから個室へ。前室の列までいっぱいなら見送る
    const wc = toiletRoomFor(state, id, def.gender);
    if (!state.flags[`wcn:${state.day}:${id}`] && canEnter(state, id, wc) && !washFull(state, wc) && reachable(state, a, wc) !== null) {
      state.flags[`wcn:${state.day}:${id}`] = 1;
      a.goal = { kind: 'goto', room: wc, note: 'toilet', until: state.simTime + TRAVEL_MAX };
      startGoal(state, a);
      return;
    }
    a.goal = { kind: 'rest', room: home, spot: homeSpot(state, id).spot, note: 'bed', until: state.simTime + 900_000 };
    startGoal(state, a);
    return;
  }
  // 他人の個室に用もなく残らない（招かれて話が済んだら出る。主人公に招かれている間は別）
  if (isPrivateRoom(a.pos.room) && a.pos.room !== home && !(ownerOfRoom(state, a.pos.room) === 'hero' && invited(state, 'hero', id))) {
    a.goal = { kind: 'goto', room: corridorOf(a.pos.room), until: state.simTime + 20_000 };
    startGoal(state, a);
    return;
  }
  // 受付室には、受付の用事が無ければ残らない（待機枠・受付位置・退出の道・入口の前をふさがない）
  if (a.pos.room === RECEPTION) {
    a.goal = { kind: 'goto', room: 'main_arena', until: state.simTime + 20_000 };
    startGoal(state, a);
    return;
  }
  const noise = CONFIG.difficulty[state.difficulty].noise * 4;
  const waiting = hallWaiting(state) && a.pos.room === HALL_ROOM;

  // 会話・交渉
  for (const o of aliveIds(state)) {
    if (o === id) continue;
    const b = state.actors[o];
    if ((a.talkCd[o] ?? 0) > state.simTime) continue;
    // トイレ・シャワーの個室の中の人には話しかけに行かない。水回り（前室・男女の中）にいる人にも、自分が水回りにいる時も話しに行かない
    //（12-06 の主人公の決まりを NPC どうしにも。中まで追って来て人が溜まり、出来事がやりづらかった。2026-12-19 本人）
    if (hiddenInCubicle(state, o) || isWashRoom(b.pos.room) || isWashRoom(a.pos.room)) continue;
    if (isPrivateRoom(b.pos.room)) {
      // 個室にいる相手：本人の部屋に 1 人でいるなら、訪ねて行くことがある（入れてもらえるかは相手しだい）
      if (state.phase === 'curfew' || bedtime(state) || asleep(state, o) || b.pos.room !== homeOf(state, o) || b.pos.room === a.pos.room || actorsIn(state, b.pos.room).length > 1) continue;
      const dc = reachable(state, a, corridorOf(b.pos.room));
      if (dc === null) continue;
      const uv = talkUtility(state, id, o) - 0.1 * (dc * 16) * w.time - 6;
      cands.push({ u: uv, run: () => { a.goal = { kind: 'talk', target: o, note: 'visit', until: state.simTime + 60_000 }; } });
      continue;
    }
    if (b.pos.room !== a.pos.room && b.goal?.note === 'bed') continue;
    // ゲームホールでは、主人公へ話しに行くのは同時に 1 人まで（本人の試遊の指摘 2026-12-03：主人公の周りに団子になる）
    if (o === 'hero' && b.pos.room === HALL_ROOM && aliveNpcs(state).some((x) => x !== id && state.actors[x].goal?.kind === 'talk' && state.actors[x].goal?.target === 'hero')) continue;
    // 受付室で並んでいる・受付中の人を追いかけない（受付室の中で立ち話をしない）
    if (b.pos.room === RECEPTION || a.pos.room === RECEPTION) continue;
    const dist = reachable(state, a, b.pos.room);
    if (dist === null) continue;
    // 遠くの相手をわざわざ追いかけない（近くにいる相手と話す）
    // 主導性の高い人は自分から話しかけに行く。自立志向の高い人は用がなければ行かない
    const u = talkUtility(state, id, o) - 0.1 * (dist * 16) * w.time - (b.pos.room === a.pos.room ? 0 : 3) + (def.personality.initiative - 50) / 12 - Math.max(0, def.personality.independence - 60) / 15;
    // 競技の出来事で、主人公に謝りたい・礼を言いたい・抗議したい人は、話しかけに行きたくなる（core/aftermath.ts。1 日の回数に上限）
    const urge = o === 'hero' && (wantsApproach(state, id) || talkWants(state, id)) ? 8 : 0;
    // パズル後のホール待機は、ほかにすることが無いので立ち話をしやすい（本人の指摘 2026-12-03）
    const waitTalk = waiting && o !== 'hero' ? 3 : 0;
    // 渡したい品を持っている相手には、会いに行きたくなる（core/npcGift.ts。主人公へは下の雑談の枠で行く）
    const gift = o !== 'hero' && !waiting && carrying(state, id, o) ? 18 : 0;
    cands.push({ u: u + urge + waitTalk + gift, run: () => { a.goal = { kind: 'talk', target: o, until: state.simTime + 60_000 }; } });
  }
  // 「ちょっといい？」の雑談：同じ部屋にいる主人公へ、話題を持って話しかけに行く（性格と友好度で来やすさが変わる。core/approachChat.ts）
  if ((a.talkCd.hero ?? 0) <= state.simTime && chatWants(state, id) && distance(a, state.actors.hero) <= APPROACH.maxDist) {
    cands.push({ u: chatUrge(state, id), run: () => { a.goal = { kind: 'talk', target: 'hero', note: 'chat', until: state.simTime + 25_000 }; } });
  }
  // 話し好きの人・仲の良い人は、別の部屋にいる主人公を探して話しに来る（1 人 1 日 1 回。2026-12-23 本人「主人公に話しかけてきたりがあんまりない」）
  if ((a.talkCd.hero ?? 0) <= state.simTime && chatSeeks(state, id) && canEnter(state, id, state.actors.hero.pos.room) && reachable(state, a, state.actors.hero.pos.room) !== null) {
    cands.push({ u: chatUrge(state, id) - 1, run: () => { noteSeek(state, id); a.goal = { kind: 'talk', target: 'hero', note: 'chat', until: state.simTime + 60_000 }; } });
  }
  // 自分の個室へ誘う（v10 の密談＋2026-12-05 本人「連れていく行動を少し増やす。中身は普通の情報交換を多めに」）。
  // ① 同盟を持ちかけたい相手（秘密好き・仕切りたがりほど）② 気の合う相手と情報交換（人目がある時、1 日に 1〜2 回まで）。応じるかは相手しだい
  const canHost = state.phase !== 'curfew' && !bedtime(state, id) && !isBedroom(a.pos.room) && isPrivateRoom(homeOf(state, id)) && canEnter(state, id, homeOf(state, id)) && reachable(state, a, homeOf(state, id)) !== null;
  if (canHost) {
    const need = allianceNeed(state, id) > 0.25;
    // 自分の個室に呼ぶのは、秘密好き（演技・道徳の低さ）と、自分を中心に集まりを作りたい人（支配欲）。自立志向の高い人は呼ばない
    const secrecy = Math.max(0, 0.15 + def.stats.acting * 0.03 + (100 - def.personality.morality) / 500 + (def.personality.dominance - 50) / 250 - Math.max(0, def.personality.independence - 60) / 150);
    const ikey = `pinv:${state.day}:${id}`;
    // 個室に連れて行って話すくらいは現実でもよくある（2026-12-05 本人）。話し好きは 1 日 4 回、ほかは 3 回まで
    const infoLeft = Number(state.flags[ikey] ?? 0) < (sociability(id) >= 0.6 ? 4 : 3);
    for (const o of aliveNpcs(state)) {
      if (o === id) continue;
      const b = state.actors[o];
      if (b.pos.room !== a.pos.room || (a.talkCd[o] ?? 0) > state.simTime || (b.busyUntil ?? 0) > state.simTime || b.goal?.kind === 'follow' || b.goal?.note?.startsWith('host:') || bedtime(state, o)) continue;
      const crowd = othersPresent(state, id, o);
      const r = rel(state, id, o);
      const deal = crowd && need && !allied(state, id, o) && rng.chance(secrecy);
      // 情報交換：少しでも気が合う相手なら誘う（人目がある時の方が誘いやすい）
      const swap = !deal && infoLeft && (r.like >= 5 || r.trust >= 5 || allied(state, id, o)) && r.hostility < 30 && rng.chance((crowd ? 0.4 : 0.2) + secrecy * 0.5);
      if (!deal && !swap) continue;
      const u = deal ? talkUtility(state, id, o) + 3 : Math.max(talkUtility(state, id, o) + 1.5, 7.5);
      cands.push({ u, run: () => {
        a.talkCd[o] = state.simTime + CONFIG.npc.talkCooldown;
        if (swap) state.flags[ikey] = Number(state.flags[ikey] ?? 0) + 1;
        const v = inviteVerdict(state, id, o, rng);
        fact(state, 'invite', [id, o], `${nameOf(state, id)}が${nameOf(state, o)}を個室での話に誘った（${v.accept ? '承諾' : '拒否'}）`);
        if (!v.accept || !addInvite(state, id, o)) {
          a.goal = { kind: 'wander', room: a.pos.room, spot: rng.pick(ROOMS[a.pos.room].spots), until: state.simTime + 4000 };
          return;
        }
        a.goal = { kind: 'goto', room: homeOf(state, id), note: `host:${o}`, until: state.simTime + INVITE_TIME };
        b.goal = { kind: 'follow', target: id, note: 'private', until: state.simTime + INVITE_TIME };
        b.path = [];
        b.route = [];
        // 同じ部屋で見ていた人の頭の上に一言（「〇〇と〇〇か」→「仲いいな」→「好きなのか？」。npc/pairRemarks.ts）
        remarkPair(state, id, o, actorsIn(state, a.pos.room).map((x) => x.id), rng);
      } });
    }
  }
  // 贈り物の買い物：冷蔵庫・ワゴン（奈落棟は看守の窓口）の前まで歩いて行く（core/npcGift.ts）
  if (wantsErrand(state, id)) {
    const at = shopSpot(state, id);
    if (at && canEnter(state, id, at.room) && reachable(state, a, at.room) !== null) cands.push({ u: 14, run: () => { a.goal = { kind: 'goto', room: at.room, spot: at.spot, note: 'shop', until: state.simTime + TRAVEL_MAX }; } });
  }
  // 探索
  const spots = unsearched(state, a);
  if (spots.length) {
    const s = spots.map((sp) => ({ sp, d: reachable(state, a, sp.room) })).filter((x) => x.d !== null).sort((x, y) => x.d! - y.d!)[0];
    if (s) {
      const u = 0.05 * 100 * w.exploration * (def.personality.explore / 100) * 4 + 0.10 * (def.personality.explore - 50) * 0.6 * w.personalGoal - 0.1 * s.d! * 8 * w.time;
      cands.push({ u, run: () => { a.goal = { kind: 'explore', room: s.sp.room, spot: { x: s.sp.x, y: s.sp.y }, note: s.sp.id, until: state.simTime + 60_000 }; } });
    }
  }
  // 溜まり場で過ごす（人ごとに行きやすい部屋・居場所がある。data/hangouts.ts、2026-12-05 本人）
  const hg = hangoutOf(id);
  if (a.house === 'prison' && canEnter(state, id, 'prison_cells') && reachable(state, a, 'prison_cells') !== null) {
    // 奈落棟：共同牢の中の居場所（食卓・自分の房・運動マット・看守の前の長椅子）
    const kinds = (['table', 'cell', 'mat', 'bench'] as const).filter((k) => k !== hg.prison);
    const k = rng.chance(HANGOUT_ODDS.main + HANGOUT_ODDS.sub) ? hg.prison : rng.pick(kinds);
    cands.push({ u: 6.5, run: () => {
      if (k === 'cell') a.goal = { kind: 'rest', room: homeOf(state, id), spot: homeSpot(state, id).spot, until: state.simTime + rng.int(50_000, 90_000) };
      else a.goal = { kind: 'wander', room: 'prison_cells', spot: PRISON_SPOTS[k], until: state.simTime + TRAVEL_MAX };
    } });
  } else {
    const r = rng.next();
    const others = LIVING_HANGOUT_ROOMS.filter((x) => x !== hg.main && x !== hg.sub);
    const pick = r < HANGOUT_ODDS.main ? hg.main : r < HANGOUT_ODDS.main + HANGOUT_ODDS.sub ? hg.sub : rng.pick(others);
    const home = homeOf(state, id);
    if (pick === 'home') {
      if (state.phase !== 'curfew' && canEnter(state, id, home) && reachable(state, a, home) !== null) {
        cands.push({ u: 6.5, run: () => { a.goal = { kind: 'rest', room: home, until: state.simTime + rng.int(50_000, 90_000) }; } });
      }
    } else if (canEnter(state, id, pick) && reachable(state, a, pick) !== null) {
      cands.push({ u: 6.5, run: () => { a.goal = { kind: 'wander', room: pick, spot: companySpot(state, a, pick, rng), until: state.simTime + TRAVEL_MAX }; } });
    } else {
      // 溜まり場に入れない時（棟分けの前など）は、前からの好きな部屋（玄関・ゲームホールは除く）
      const fav = def.favoriteRooms.filter((x) => !PASS_THROUGH_ROOMS.has(x) && canEnter(state, id, x) && reachable(state, a, x) !== null);
      if (fav.length) {
        const room = rng.pick(fav);
        cands.push({ u: 4.5, run: () => { a.goal = { kind: 'wander', room, spot: rng.pick(ROOMS[room].spots), until: state.simTime + TRAVEL_MAX }; } });
      }
    }
  }
  // いまいる部屋でそのまま過ごす（席や壁際など、部屋の待機地点へ行って留まる）。廊下では長居しない
  {
    const room = ROOMS[a.pos.room];
    const hall = room.id.includes('hallway') || room.id.includes('stairs');
    // トイレ・シャワーの内部では過ごさない（用事が済んだら出る。world/toilet.ts）
    // ゲームホールでは性格で立つ所を分ける（一匹狼は壁際、ほかはラウンジの近く。world/hallspots.ts）
    const roomSpots = room.id === HALL_ROOM ? hallWanderSpots(id) : room.spots;
    // ホール待機の間は長居させない（考え直して、立ち話に行くことがある）
    const stay = waiting && room.id === HALL_ROOM ? rng.int(9_000, 18_000) : TRAVEL_MAX;
    // 生活の時間は、通り道・用事の部屋（玄関ホール・ゲームホール・前室）に長居しない。自分の溜まり場なら居つきやすい
    const lifeNow = state.phase === 'house' || state.phase === 'watch' || state.phase === 'night';
    const stayU = hall ? 2 : lifeNow && PASS_THROUGH_ROOMS.has(room.id) && !waiting ? 0.5 : room.id === hg.main ? 8 : 6.5;
    if (roomSpots.length && !isCubicleRoom(room.id)) cands.push({ u: stayU, run: () => { a.goal = { kind: 'wander', room: room.id, spot: room.id === HALL_ROOM ? hallPickSpot(state, id, (xs) => rng.pick(xs)) : nearestSpot(a, roomSpots, rng), until: state.simTime + stay }; } });
  }
  // 受付室（ゲームホールの上の扉の先）：1 日 1 回まで受付に寄ることがある（遠いほど行きにくい）。
  // 待機枠は入室の前に予約する。3 枠とも埋まっている・休止中なら行かない（4 人目は並ばない）
  const dRcp = !state.flags[`rcp:${state.day}:${id}`] && canQueue(state) && canEnter(state, id, RECEPTION) ? reachable(state, a, RECEPTION) : null;
  if (dRcp !== null) {
    cands.push({ u: 5 + (def.personality.explore - 50) / 30 - 0.1 * dRcp * 8 * w.time, run: () => {
      if (typeof reserveQueue(state, id) !== 'number') return;
      a.goal = { kind: 'goto', room: RECEPTION, note: 'reception', until: state.simTime + 120_000 };
    } });
  }
  // 自分の個室で休む（昼間も、疲れやすい人や内向的な人ほど選ぶ）
  if (state.phase !== 'night' && state.phase !== 'curfew' && canEnter(state, id, homeOf(state, id)) && reachable(state, a, homeOf(state, id)) !== null) {
    cands.push({ u: 1.5 + (100 - def.personality.explore) / 40, run: () => { a.goal = { kind: 'rest', room: homeOf(state, id), until: state.simTime + rng.int(50_000, 90_000) }; } });
  }
  // トイレ（core/routine.ts、2026-12-05 本人了承）：起きてすぐと寝る前は全員（寝る前は下の就寝の支度で）。日中は人ごとの回数まで、
  // 食事の後・試合の前後に行きやすい。個室・洗面台は world/toilet.ts が動かす
  {
    const wc = toiletRoomFor(state, id, def.gender);
    const wkey = `wc:${state.day}:${id}`;
    const n = Number(state.flags[wkey] ?? 0);
    const m = clockMinutes(state);
    const wake = state.phase === 'morning' && !state.flags[`wcm:${state.day}:${id}`] && m < CLOCK.free;
    const day = toiletPerDay(id) - 2;
    if (state.phase !== 'curfew' && (wake || n < day) && canEnter(state, id, wc) && !washFull(state, wc) && reachable(state, a, wc) !== null) {
      const u = wake ? 24 : toiletLikely(m) ? 4.5 : 1.2 - n * 0.3;
      cands.push({ u, run: () => { if (wake) state.flags[`wcm:${state.day}:${id}`] = 1; else state.flags[wkey] = n + 1; a.goal = { kind: 'goto', room: wc, note: 'toilet', until: state.simTime + TRAVEL_MAX }; } });
    }
  }
  // シャワー（core/routine.ts、2026-12-05 本人了承）：全員、夕食の後の入浴の時間に浴びる（人ごとに少しずつずらす。出た人から部屋着）。
  // 朝も浴びる 5 人は、起きてから朝食の前に。タオル棚・個室・返却かごは world/toilet.ts が動かす
  {
    const sh = showerRoomFor(def.gender, a.house === 'prison');
    const nightKey = `sh:${state.day}:${id}`;
    const mornKey = `shm:${state.day}:${id}`;
    const { night, morn } = showerDue(state, id);
    // 夜は、まず自分の個室に戻って着替えを取ってから（2026-12-05 本人「個室に戻り着替えをとりシャワー室に行くリアルさ」）。
    // 個室に着いたら少し支度をして、それからシャワーへ。浴びて出てきた人から部屋着（core/nightCircle.ts の wearingNight）
    const prepKey = `shp:${state.day}:${id}`;
    const retryAt = Number(state.flags[`shr:${state.day}:${id}`] ?? 0);
    const clothes = night && !state.flags[prepKey] && a.house !== 'prison' && canEnter(state, id, home);
    if (clothes && reachable(state, a, home) !== null) {
      cands.push({ u: 40, run: () => { a.goal = { kind: 'goto', room: home, spot: homeSpot(state, id).spot, note: 'clothes', until: state.simTime + TRAVEL_MAX }; } });
    } else if ((night || morn) && state.simTime >= retryAt && (!night || !state.flags[prepKey] || state.simTime - Number(state.flags[prepKey]) >= CLOTHES_TIME) && canEnter(state, id, sh) && !washFull(state, sh) && reachable(state, a, sh) !== null) {
      // 着替えを持ったら、寄り道せずにシャワーへ
      cands.push({ u: night && state.flags[prepKey] ? 70 : 40, run: () => {
        state.flags[night ? nightKey : mornKey] = 1;
        if (night) state.flags[`bath:${state.day}:${id}`] = true;
        a.goal = { kind: 'goto', room: sh, note: 'shower', until: state.simTime + TRAVEL_MAX };
      } });
    }
  }
  // 奈落マッチ速報（18:00〜19:00、生活棟側）：見に行くかは人物しだい（参加者との関係、野心、好奇心）。何度も見に行くほど行きにくくなる
  if (state.phase === 'watch' && state.broadcast && !state.broadcast.players.includes(id) && a.goal?.note !== 'watching' && canEnter(state, id, 'dining') && reachable(state, a, 'dining') !== null) {
    const seen = Number(state.flags[`bcw:${state.day}:${id}`] ?? 0);
    const care = state.broadcast.players.reduce((n, p) => { const r = rel(state, id, p); return n + (r.like >= 40 || r.hostility >= 40 || r.threat >= 50 || r.debt >= 40 ? 1.5 : 0); }, 0);
    // 生活棟の人は基本みんな見に集まる。ロザリーはたまに覗くだけ、ユリウス（2 周目）は個室にこもる（data/hangouts.ts の WATCH_HABIT、2026-12-05 本人）
    const habit = watchHabit(id);
    const u = habit === 'never' ? -Infinity
      : habit === 'rare' ? 3 + care * 0.5 - seen * 4
      : 40 + care + (def.personality.ambition - 50) / 20 - seen * 1.5;
    if (u > -Infinity) cands.push({ u, run: () => { a.goal = { kind: 'goto', room: 'dining', spot: watchSpot(state, a), note: 'watch', until: state.simTime + TRAVEL_MAX }; } });
  }
  // 部屋着の時間（21:00〜消灯の 40 分前）：生活棟の人はリビングのソファか遊戯室、奈落棟の人は共同牢の食卓に集まって輪になる（core/nightCircle.ts）
  {
    const cr = state.actors[id].goal?.note === 'circle' ? null : circleRoomFor(state, id as NpcId, rng);
    const sitting = !!cr && a.pos.room === cr && !!a.seat && isCircleSeat(cr, a.seat.id);
    if (cr && !sitting && canEnter(state, id, cr) && reachable(state, a, cr) !== null) {
      const seats = freeSeats(state, cr, 'free').filter((x) => isCircleSeat(cr, x.id));
      const near = seats.length ? seatTile(rng.pick(seats)) : rng.pick(ROOMS[cr].spots);
      cands.push({ u: circleUtility(id as NpcId), run: () => { a.goal = { kind: 'wander', room: cr, spot: near, note: 'circle', until: state.simTime + TRAVEL_MAX }; } });
    }
  }
  // 生活の予定（v10）：朝食と夕食は食堂へ、入浴の時間は個室へ。取るかどうかは人物と状況しだい
  const slot = state.phase === 'curfew' ? null : lifeSlot(clockMinutes(state));
  // 奈落棟の人は奈落棟の食卓（共同牢の 4 人掛け）で食べる（2026-12-05 本人「奈落棟は奈落棟でご飯を食べる」）
  const mr = mealRoomOf(state, id);
  if ((slot === 'breakfast' || slot === 'dinner') && !state.flags[`ate:${state.day}:${slot}:${id}`] && canEnter(state, id, mr) && reachable(state, a, mr) !== null) {
    cands.push({ u: 30 + (def.personality.loyalty - 50) / 25 + (60 - def.personality.ambition) / 30, run: () => { a.goal = { kind: 'goto', room: mr, spot: mr === 'dining' ? rng.pick(MEAL_SPOTS) : PRISON_MEAL_SPOT, note: 'meal', until: state.simTime + TRAVEL_MAX }; } });
  }

  // 休息（夜は個室へ）
  if (state.phase === 'night' && canEnter(state, id, homeOf(state, id))) {
    cands.push({ u: 2 + (100 - def.personality.explore) / 25, run: () => { a.goal = { kind: 'rest', room: homeOf(state, id), until: state.simTime + 60_000 }; } });
  }
  let best = cands[0];
  let bv = -Infinity;
  for (const c of cands) {
    const v = c.u + rng.gauss(0, noise);
    if (v > bv) { bv = v; best = c; }
  }
  best.run();
  startGoal(state, a);
}

/** 朝食か夕食の時間帯が、もう終わっているか（朝食は 9:00〜20:00、夕食は 21:00 から後） */
const mealOver = (state: GameState): boolean => { const m = clockMinutes(state); return state.phase === 'curfew' || (m >= CLOCK.free && m < CLOCK.dinner) || m >= CLOCK.bath; };

/** 食事で席に着いている実時間（ms）。食事の時間帯の終わり（朝食 9:00、夕食 21:00）を越えない。最短でもゲーム内 8 分 */
export function mealStay(state: GameState, minutes: number): number {
  const now = clockMinutes(state);
  const end = now < CLOCK.main ? CLOCK.free : CLOCK.bath;
  return Math.round(Math.max(8, Math.min(minutes, end - now)) * GAME_MINUTE_MS);
}

/**
 * 食卓で食べた印をつけ、同じ食事の時間に食卓を囲んだ相手と少し打ち解ける（NPC も主人公も同じ決まり。1 組 1 食につき 1 回）。
 * 歩いているうちに時間帯を少し過ぎても、その食事として数える。
 */
export function shareMeal(state: GameState, id: CharId): void {
  const slot = clockMinutes(state) < CLOCK.main ? 'breakfast' : 'dinner';
  state.flags[`ate:${state.day}:${slot}:${id}`] = true;
  for (const o of actorsIn(state, state.actors[id].pos.room)) {
    if (o.id === id || !state.flags[`ate:${state.day}:${slot}:${o.id}`]) continue;
    const key = `dined:${state.day}:${slot}:${[id, o.id].sort().join('+')}`;
    if (state.flags[key]) continue;
    state.flags[key] = true;
    adjustRel(state, id, o.id, { like: 1 });
    adjustRel(state, o.id, id, { like: 1 });
  }
}

/** 観戦中の一言（モニターに出ている公開の内容だけを話題にする） */
function sayWatch(state: GameState, a: Actor, rng: Rng): void {
  // 推しのいる人は、半分くらい「〇〇、いけ！」のような応援の一言（core/cheer.ts、2026-12-05 本人）
  // 隣で見ている人と、ときどき一言ずつ（npc/smalltalk.ts、2026-12-24 本人）
  if (Rng.derive(state.seed, `watch2:${state.simTime}:${a.id}`).chance(0.35) && watchTogether(state, a)) return;
  const cheer = rng.chance(0.5) ? watchCheerLine(state, a.id) : '';
  if (cheer) { a.bubble = { text: cheer, until: state.simTime + 3800 }; return; }
  const text = watchLine(state, clockMinutes(state), (xs) => rng.pick(xs), (o) => NPC_BY_ID[o as NpcId]?.short ?? nameOf(state, o), t);
  if (text) a.bubble = { text, until: state.simTime + 3800 };
}

/** 移動にかけられる最長時間（着いたら、そこで過ごす時間に切り替える） */
const TRAVEL_MAX = 120_000;

/** 近い待機地点を選ぶ（いつも同じ場所にならないよう、近い 3 か所から選ぶ） */
function nearestSpot(a: Actor, spots: { x: number; y: number }[], rng: Rng): { x: number; y: number } {
  const near = spots.slice().sort((p, q) => Math.abs(p.x - a.pos.x) + Math.abs(p.y - a.pos.y) - (Math.abs(q.x - a.pos.x) + Math.abs(q.y - a.pos.y))).slice(0, 3);
  return rng.pick(near);
}

/** 主人公が自分の方へ向かってきている、またはすぐ隣にいるか */
/** 扉のすぐ近くにいるか。入口で立ち止まると後ろが詰まるので、ここでは主人公を待たない */
function nearDoor(a: Actor): boolean {
  const room = ROOMS[a.pos.room];
  if (!room) return false;
  return room.doors.some((d) => d.tiles.some((t) => Math.abs(t.x - a.pos.x) + Math.abs(t.y - a.pos.y) <= 3));
}

function heroComing(h: Actor, a: Actor): boolean {
  if (h.pos.room !== a.pos.room) return false;
  const dx = a.pos.x - h.pos.x;
  const dy = a.pos.y - h.pos.y;
  const d = Math.abs(dx) + Math.abs(dy);
  if (d <= 1) return true;
  if (d > 4) return false;
  const dir = h.intent ?? h.pos.dir;
  const vx = dir === 'left' ? -1 : dir === 'right' ? 1 : 0;
  const vy = dir === 'up' ? -1 : dir === 'down' ? 1 : 0;
  const along = dx * vx + dy * vy;
  const side = Math.abs(dx * vy) + Math.abs(dy * vx);
  return along >= 1 && side <= 1;
}

function startGoal(state: GameState, a: Actor): void {
  const g = a.goal;
  if (!g) return;
  if (g.kind === 'talk' && g.target) {
    const b = state.actors[g.target];
    setRouteTo(state, a, b.pos.room);
  } else if (g.room) {
    // 奈落棟の人が「自分の部屋で過ごす」時は、共同牢の入口ではなく自分の房まで行く
    if (g.kind === 'rest' && !g.spot && g.room === homeOf(state, a.id) && !isPrivateRoom(g.room)) g.spot = homeSpot(state, a.id).spot;
    setRouteTo(state, a, g.room, g.spot);
  }
}

/** 食事の席：リビング（dining）では食卓の 12 席（席 id が dining_ で始まる）。ほかの部屋は全部の席 */
export const isMealSeat = (room: string, s: Seat): boolean => (room !== 'dining' && room !== 'prison_cells') || s.id.startsWith('dining_');
/** 食事をする部屋：生活棟はリビング（dining）、奈落棟は共同牢の食卓（棟は完全に分かれている） */
export const mealRoomOf = (state: GameState, id: CharId): string => (state.actors[id]?.house === 'prison' ? 'prison_cells' : 'dining');
/** 共同牢の食卓のまん中（4 人掛けの席はこの近くから選ぶ） */
const PRISON_MEAL_SPOT = { x: 16, y: 14 };
/** 食事に向かう時の目当て（リビングの食卓のある左側のたまり場。食卓の席は着いてから近い順に取る） */
const MEAL_SPOTS = ROOMS.dining.spots.filter((p) => p.x < 28).length ? ROOMS.dining.spots.filter((p) => p.x < 28) : ROOMS.dining.spots;

/**
 * 着いた部屋で席を取り、その席の「立つ位置」へ向かう（先に予約してから歩く）。
 * 食事は必ず席を探し、その場で過ごす時はときどき座る。席が無ければ、これまで通り待機地点へ行く。
 */
function takeSeat(state: GameState, a: Actor, rng: Rng): void {
  const g = a.goal;
  if (!g || g.seat !== undefined || a.step || a.pos.room !== g.room) return;
  const meal = g.note === 'meal';
  if (g.note === 'watch') { takeWatchPlace(state, a, g, rng); return; }
  if (!meal && !(g.kind === 'wander' && g.note !== 'at')) return;
  g.seat = '-';
  if (!freeSeats(state, a.pos.room, 'free').length) return;
  const circle = g.note === 'circle';
  if (!meal && !circle && !rng.chance(SIT_CHANCE)) return;
  const can = seatUsable(state, a.id, a.pos.room);
  // 食事は食卓の椅子だけ（リビングのソファや読書席では食べない）。部屋着の時間の輪は、ソファ・遊戯室のテーブル・共同牢の食卓
  const seat = reserveSeat(state, a.id, a.pos.room, { near: g.spot ?? { x: a.pos.x, y: a.pos.y }, usable: meal ? (s) => can(s) && isMealSeat(a.pos.room, s) : circle ? (s) => can(s) && isCircleSeat(a.pos.room, s.id) : can });
  if (!seat) return;
  const t = seatTile(seat);
  g.seat = seat.id;
  g.spot = t;
  a.route = [];
  if (a.pos.x === t.x && a.pos.y === t.y) a.path = [];
  // 入口が人でふさがっていて今は道が無い時も、席は持ったまま、下の settleSeat で少し待って歩き直す
  else setPathTo(state, a, t.x, t.y);
}

/** ほかの観戦の人が取っていない、立って見る所（先に書いた所から）。全部埋まっていれば最後の所（近くの空いたマスに立つ） */
function watchSpot(state: GameState, a: Actor): { x: number; y: number } {
  const hero = state.actors.hero;
  const taken = Object.values(state.actors).filter((o) => o.id !== a.id && o.alive && (o.goal?.note === 'watch' || o.goal?.note === 'watching') && o.goal.spot).map((o) => o.goal!.spot!);
  if (hero.pos.room === 'dining') taken.push(hero.pos);
  const p = WATCH_SPOTS.find((q) => !taken.some((t) => Math.abs(t.x - q.x) + Math.abs(t.y - q.y) <= 1)) ?? WATCH_SPOTS[WATCH_SPOTS.length - 1];
  return { x: p.x, y: p.y };
}

/** 速報の観戦：リビングに着いたらソファの空席へ。座る人が多ければ、脇に立って見る（一列に並ばない。2026-12-26 本人） */
function takeWatchPlace(state: GameState, a: Actor, g: NonNullable<Actor['goal']>, rng: Rng): void {
  g.seat = '-';
  const can = seatUsable(state, a.id, 'dining');
  const seats = seatsOf('dining').filter((s) => isWatchSeat(s.id));
  const free = freeSeats(state, 'dining', 'free').filter((s) => isWatchSeat(s.id) && can(s));
  const seated = seats.length - freeSeats(state, 'dining', 'free').filter((s) => isWatchSeat(s.id)).length - (isWatchSeat(state.actors.hero.seat?.id ?? '') ? 1 : 0);
  const seat = free.length && seated < WATCH_SEATED_MAX ? reserveSeat(state, a.id, 'dining', rng.pick(free).id) : null;
  if (seat) { g.seat = seat.id; g.spot = seatTile(seat); } else g.spot = watchSpot(state, a);
  a.route = [];
  if (a.pos.x === g.spot.x && a.pos.y === g.spot.y) a.path = [];
  else setPathTo(state, a, g.spot.x, g.spot.y);
}

/** 観戦している時の向き：座席と正面はスクリーン（上）、脇に立つ人は横向き */
const watchDir = (a: Actor): Actor['pos']['dir'] => (a.seat ? 'up' : WATCH_SPOTS.find((p) => p.x === a.pos.x && p.y === a.pos.y)?.dir ?? 'up');

/**
 * クラウン・マッチの後、各棟へ歩いて行く時の行き先（core/tournament.ts の moveToHouses）。
 * 前は生活棟の全員が目当てのマスの無いまま「リビング」へ向かい、入口に着いた所で 3 分間（実時間）止まっていた
 * （2026-12-23 本人「メインマッチ終わった後リビングに来た時にみんな入り口に溜まってる」）。
 * 半分は人ごとの溜まり場（data/hangouts.ts）へ散らし、リビングの人も部屋じゅうの別々の地点へ向かわせる。奈落棟の人は自分の房まで。
 */
export function wingGoal(state: GameState, id: NpcId, order: number): NonNullable<Actor['goal']> {
  const rng = Rng.derive(state.seed, `wing:${state.day}:${id}`);
  const until = state.simTime + WING_WALK_MAX;
  if (state.actors[id].house === 'prison') return { kind: 'goto', room: homeOf(state, id), spot: homeSpot(state, id).spot, until, note: 'toWing' };
  const hg = hangoutOf(id);
  const r = rng.next();
  // 試合の直後は、部屋へこもる人より人の集まる所へ行く人を多く（個室が溜まり場の人も、半分はまずリビングに寄る）
  let room: string = r < HANGOUT_ODDS.main ? hg.main : r < HANGOUT_ODDS.main + HANGOUT_ODDS.sub ? hg.sub : 'dining';
  if (room === 'home') room = rng.chance(0.5) ? homeOf(state, id) : 'dining';
  if (!canEnter(state, id, room)) room = 'dining';
  // 散らばりすぎて、リビングへ来たら誰もいない事にならないよう、生活棟の人の半分はまずリビングへ
  const going = Object.values(state.actors).filter((o) => o.id !== id && o.house === 'living' && o.goal?.note === 'toWing');
  if (going.filter((o) => o.goal?.room === 'dining').length < Math.ceil((going.length + 1) / 2)) room = 'dining';
  const spots = awayFromDoors(room);
  return { kind: 'goto', room, spot: room === homeOf(state, id) ? homeSpot(state, id).spot : spots[(rng.int(0, spots.length - 1) + order) % spots.length], until, note: 'toWing' };
}
/** 部屋の待機地点のうち、扉のそば（4 マス以内）でない所。無ければ全部 */
export function awayFromDoors(room: string): { x: number; y: number }[] {
  const { spots, doors } = ROOMS[room];
  const tiles = doors.flatMap((d) => d.tiles);
  const out = spots.filter((p) => tiles.every((t) => Math.abs(t.x - p.x) + Math.abs(t.y - p.y) > 4));
  return out.length ? out : spots;
}
/** 棟へ歩く時間の上限（ふつうは 1 分ほどで着く） */
const WING_WALK_MAX = 180_000;

/** 棟に着いた（目当ての部屋に入った）人は、そのまま席か部屋の中の地点へ行って過ごす。入口で止まらない */
function settleWing(state: GameState, a: Actor): void {
  const g = a.goal;
  if (g?.note !== 'toWing' || a.pos.room !== g.room || a.step) return;
  a.goal = { kind: isPrivateRoom(g.room!) || a.house === 'prison' ? 'rest' : 'wander', room: g.room, spot: g.spot, until: state.simTime + TRAVEL_MAX };
}

/** 個室で着替えを用意する時間（シャワーの前） */
const CLOTHES_TIME = 5000;
/** 冷蔵庫・ワゴン・看守の窓口の前で品を選ぶ時間 */
const SHOP_TIME = 4000;
/** 部屋に入ってから、人にふさがれても席や地点へ歩き直し続ける時間と、歩き直す間隔 */
const WALK_IN_PATIENCE = 25_000;
const WALK_IN_WAIT = 400;
/** 部屋に入ってから待ち続けてよいか（初めて呼ばれた時刻を覚える） */
function patient(state: GameState, g: NonNullable<Actor['goal']>): boolean {
  if (g.since === undefined) g.since = state.simTime;
  return state.simTime - g.since < WALK_IN_PATIENCE;
}

/**
 * 別の部屋から着いた時、入口で止まらず、部屋の中の目当ての地点（spot）まで歩く。
 * 部屋を移る経路では spot が使われず、扉をくぐったマスで「着いた」ことになっていたため、
 * 食堂や個室の入口に人が固まっていた。席へ向かう人は takeSeat が席まで歩かせるので、ここでは扱わない。
 * spot に人が立っていれば、その近くの空いたマスへ行く（同じ地点に何人も集まらない）。
 */
function walkIn(state: GameState, a: Actor): void {
  const g = a.goal;
  if (!g || g.inside || a.pos.room !== g.room || a.step || a.route.length || a.path.length) return;
  if (!g.spot || (g.seat && g.seat !== '-') || g.kind === 'explore' || g.kind === 'talk' || g.kind === 'follow' || g.kind === 'approachHero') {
    g.inside = true;
    return;
  }
  // 席を使うかどうかがまだ決まっていない（takeSeat の前）時は待つ
  if ((g.note === 'meal' || g.note === 'watch' || (g.kind === 'wander' && g.note !== 'at')) && g.seat === undefined) return;
  const occ = occupiedSet(state, a.pos.room, a.id);
  const grid = collisionOf(state, a.pos.room);
  const here = Math.abs(a.pos.x - g.spot.x) + Math.abs(a.pos.y - g.spot.y);
  // 目当ての近くが埋まっていて代わりのマスを探す時は、扉のマスとその隣を選ばない（小さな部屋で入口に止まらないように。トイレ前室 2026-11-29）
  const avoid = new Set(occ);
  for (const d of ROOMS[a.pos.room]?.doors ?? []) for (const dt of d.tiles) for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) avoid.add(`${dt.x + dx},${dt.y + dy}`);
  const t = nearestFree(grid, g.spot, avoid);
  if ((here <= 1 && !nearDoor(a)) || (t.x === a.pos.x && t.y === a.pos.y)) {
    g.inside = true;
    return;
  }
  // 途中で人にふさがれて止まった時も、ここへ戻ってきて歩き直す。何度やっても着けなければ、その場で過ごす
  if (!patient(state, g)) {
    g.inside = true;
    return;
  }
  if (setPathTo(state, a, t.x, t.y) && a.path.length) {
    g.spot = t;
    return;
  }
  // 入口の前が人でふさがっていて道が無い：少し待って歩き直す
  a.busyUntil = state.simTime + WALK_IN_WAIT;
}

/** 部屋の中まで歩き終えたか（着いたことにしてよいか） */
const walkedIn = (a: Actor): boolean => !a.goal?.spot || !!a.goal.inside;

/**
 * 取った席に着いていれば座る。途中で人にふさがれて着けなかった時は、何度か歩き直す。
 * それでも着けない時は席を放して、立ったまま過ごす。そこで過ごし始めてよければ true（歩き直している間は false）
 */
function settleSeat(state: GameState, a: Actor): boolean {
  const g = a.goal;
  // 席を使うかどうかがまだ決まっていない（部屋に入ったばかり）
  if (g && g.seat === undefined && (g.note === 'meal' || g.note === 'watch' || (g.kind === 'wander' && g.note !== 'at'))) return false;
  if (!g?.seat || g.seat === '-') return true;
  if (sitDown(state, a.id)) return true;
  const mine = seatOf(state, a.id);
  if (mine && patient(state, g)) {
    const t = seatTile(mine.seat);
    if (setPathTo(state, a, t.x, t.y) && a.path.length) return false;
    // 道が人でふさがっている：少し待ってから歩き直す
    a.busyUntil = state.simTime + WALK_IN_WAIT;
    return false;
  }
  standUp(state, a.id);
  g.seat = '-';
  return true;
}

/** a が b に持ちかける提案を決める（a の知識と関係だけから） */
/**
 * a が b に持ちかける提案。mode が 'life'（生活中の自由時間）の時は、同盟や不可侵の代わりに「次は協力しよう」という
 * 緩い約束だけを持ちかける（本人の決定 2026-11-28：支払いや具体的な条件の付いた協力は、競技のルール説明の後）。
 */
export function chooseProposal(state: GameState, a: NpcId, b: CharId, rng: Rng, mode: 'life' | 'match' = 'life'): Proposal | null {
  // 責めた相手に言い返された日・親しい人の脱落で一人で過ごす日は、主人公に組む話を持ちかけない
  if (mode === 'life' && b === 'hero' && (hardToday(state, a) || aloneToday(state) === a)) return null;
  const def = NPC_BY_ID[a];
  const per = def.personality;
  const r = rel(state, a, b);
  const need = allianceNeed(state, a);
  const base: Omit<Proposal, 'kind'> = { from: a, to: b, payNow: 0, payOnSuccess: 0, untilDay: state.day };
  const opts: { u: number; p: Proposal }[] = [];
  if (mode === 'life') {
    if (!noTeam(state, a, b) && !pledged(state, a, b) && !allied(state, a, b) && r.hostility < 40) {
      const strength = perceivedStrength(state, b);
      let u = need * 50 + r.like * 0.5 + (r.trust - 40) * 0.6 + strength * 15 - r.wary * 0.3 + testAppeal(state, a, b) * 20;
      if (def.rules.requireRational) u += (strength - 0.5) * 40 - 8;
      opts.push({ u, p: { ...base, kind: 'pledge', untilDay: Math.min(state.day + 2, FINAL_DAY) } });
    }
  } else if (!allied(state, a, b) && r.hostility < 40) {
    const strength = perceivedStrength(state, b);
    let u = need * 50 + r.like * 0.5 + (r.trust - 40) * 0.6 + strength * 15 - r.wary * 0.3;
    if (def.rules.requireRational) u += (strength - 0.5) * 40 - 8;
    // 御堂：有力者を買収する（前金を積む）
    // 競技中は個人間のメダルのやり取り無し（本人の決定 2026-12-01）。前金での買収はしない
    opts.push({ u, p: { ...base, kind: 'alliance', payNow: 0, untilDay: state.day + (per.loyalty >= 70 ? 1 : 0) } });
    if (!allied(state, a, b, ['nonaggression'])) opts.push({ u: u * 0.6 + 6 + (r.threat - 30) * 0.2, p: { ...base, kind: 'nonaggression' } });
  }
  // 情報：相手が知らない情報を売る／共有する
  const mine = Object.keys(state.actors[a].knows)
    .map((k) => state.infos[k])
    .filter((i): i is Info => !!i && i.source !== 'public' && !state.actors[b].knows[i.id] && !i.about.includes(b) && passOnOk(state, a, i.id)
      // もう館にいない人の話は、情報にならない（2026-12-24 は同盟だけ、2026-12-25 に全部の話へ）
      && infoLive(state, i));
  if (mine.length) {
    const info = mine.sort((x, y) => y.value - x.value)[0];
    const price = Math.max(0, Math.min(PROFILES[a].basePrices.SELL_INFO, info.value) - (r.trust >= 70 ? 1 : 0) - (r.debt >= 40 ? 1 : 0));
    const share = r.like > 20 || per.greed < 30;
    // 救いの鍵で救ってもらった相手など、恩がある相手には売らずに渡す（救われたお礼の直後に有料の話を持ちかけない。12-21 代理通しの指摘）
    const free = (share && price <= 1) || r.debt >= 30;
    // 競技中は情報を売らない（メダルのやり取り無し）。分ける気がある時だけ無料で渡す
    if (mode === 'life' || free) opts.push({ u: 14 + info.value * 5 + per.greed * 0.12, p: { ...base, kind: 'info_sell', payNow: free ? 0 : -price, infoId: info.id } });
  }
  // 借金の申し込み（メダルが尽きた時だけ。競技中はしない。返す日が決勝より後にならないようにする）
  if (mode === 'life' && state.day < FINAL_DAY && state.actors[a].pieces === 0 && r.trust >= 55 && state.actors[b].pieces >= 3) opts.push({ u: 18, p: { ...base, kind: 'loan', payNow: -1, payOnSuccess: 1, untilDay: Math.min(state.day + 2, FINAL_DAY) } });
  if (!opts.length) return null;
  let best = opts[0];
  let bv = -Infinity;
  for (const o of opts) {
    const v = o.u + rng.gauss(0, 4);
    if (v > bv) { bv = v; best = o; }
  }
  // 主導性の高い人ほど、見込みが薄くても自分から持ちかける
  return bv > 8 - (per.initiative - 50) / 10 ? best.p : null;
}

function nearbyWitnesses(state: GameState, a: Actor, b: Actor): CharId[] {
  return actorsIn(state, a.pos.room)
    .filter((x) => x.id !== a.id && x.id !== b.id && distance(x, a) <= 7)
    .filter((x) => x.id === 'hero' || NPC_BY_ID[x.id as NpcId].stats.observation >= 7)
    .map((x) => x.id);
}

/** 雑談で噂を流す（低道徳・高演技の人物は虚偽を混ぜることがある） */
function gossip(state: GameState, a: NpcId, b: CharId, rng: Rng): void {
  const A = state.actors[a];
  const def = NPC_BY_ID[a];
  const r = rel(state, a, b);
  // 知っている裏切りや噂を共有（好感・信頼がある相手に）
  if (r.like + r.trust > 45) {
    const known = Object.keys(A.knows).map((k) => state.infos[k]).filter((i): i is Info => !!i && (i.kind === 'betrayal' || i.kind === 'deal' || i.kind === 'rumor') && !state.actors[b].knows[i.id] && !i.about.includes(b) && infoLive(state, i) && passOnOk(state, a, i.id));
    if (known.length) {
      const info = known[0];
      const conf = Math.min(0.8, (20 + 0.6 * rel(state, b, a).trust - 0.3 * rel(state, b, a).wary) / 100) * Math.min(1, (A.knows[info.id]?.conf ?? 0.5) * 0.75 + 0.25);
      absorb(state, b, info.id, a, Math.max(0.1, conf));
      return;
    }
  }
  // 虚偽の噂：脅威と感じる相手を孤立させる（御堂・白石・如月・九条など）
  if (def.personality.morality <= 45 && def.stats.acting >= 8 && rng.chance(0.25)) {
    const rivals = aliveIds(state).filter((x) => x !== a && x !== b && !allied(state, a, x));
    const target = rivals.sort((x, y) => rel(state, a, y).threat - rel(state, a, x).threat)[0];
    if (target && rel(state, a, target).threat > 40) {
      const believed = b === 'hero' ? true : evaluate(state, { kind: 'accuse', from: a, to: b, target, payNow: 0, payOnSuccess: 0, untilDay: state.day }).accept;
      accuse(state, a, b, target, t('tr.accuseRumor', { name: nameOf(state, target) }), true, believed);
    }
  }
}

/** NPC 同士の会話を解決する */
function interact(state: GameState, a: Actor, b: Actor, rng: Rng, events: BrainEvent[], priv = false): void {
  const ida = a.id as NpcId;
  const idb = b.id as NpcId;
  a.busyUntil = b.busyUntil = state.simTime + TALK_TIME;
  a.talkCd[idb] = b.talkCd[ida] = state.simTime + CONFIG.npc.talkCooldown;
  a.path = []; a.route = []; b.path = []; b.route = [];
  a.bubble = { text: '…', until: state.simTime + TALK_TIME };
  b.bubble = { text: '…', until: state.simTime + TALK_TIME };
  // 初回の有意な会話（1日1人1回）
  const key = `met_${state.day}_${[ida, idb].sort().join('_')}`;
  if (!state.flags[key]) {
    state.flags[key] = true;
    adjustRel(state, ida, idb, { like: 2, trust: 1 });
    adjustRel(state, idb, ida, { like: 2, trust: 1 });
  }
  fact(state, priv ? 'private_talk' : 'talk', [ida, idb], `${nameOf(state, ida)}と${nameOf(state, idb)}が${priv ? '個室で密談した' : `${ROOMS[a.pos.room].name}で話した`}`);
  // 個室の密談は、同席していない人には見えも聞こえもしない
  const witnesses = priv ? actorsIn(state, a.pos.room).filter((x) => x.id !== a.id && x.id !== b.id).map((x) => x.id) : nearbyWitnesses(state, a, b);
  if (witnesses.includes('hero')) events.push({ type: 'talk', npc: ida, other: idb });
  const p = chooseProposal(state, ida, idb, rng);
  let dealt: string | null = null;
  if (p) {
    let v = evaluate(state, p);
    let final = p;
    // 対案の往復は、言い出した側の交渉力で 1〜3 回（受ける側の判断は変わらない）
    for (let i = 0; i < counterRounds(ida) && !v.accept && v.counter; i++) {
      const next: Proposal = { ...final, ...v.counter };
      // 提案者が対案（追加の支払い）を受け入れるか：自分の必要度と手持ちで判断
      const extra = (next.payNow ?? 0) - final.payNow;
      const affordable = state.actors[ida].pieces >= Math.max(0, next.payNow);
      const willing = extra <= 0 || (affordable && extra <= 1 + Math.round(allianceNeed(state, ida) * 2) + (NPC_BY_ID[ida].rules.profitFirst ? 1 : 0));
      if (!willing) break;
      final = next;
      v = evaluate(state, final);
    }
    if (v.accept) {
      const d = commit(state, final, witnesses);
      if (d) {
        dealt = final.kind;
        a.bubble = { text: '🤝', until: state.simTime + TALK_TIME };
        b.bubble = { text: '🤝', until: state.simTime + TALK_TIME };
        if (witnesses.includes('hero')) events.push({ type: 'deal', npc: ida, other: idb });
      }
    } else {
      state.flags.npcRefusals = Number(state.flags.npcRefusals ?? 0) + 1;
    }
  }
  // 贈り物を渡す：両方の頭の上に同じ印。どちらが渡したかは、見た目にも記録にも残さない（2026-12-28 本人）。約束も交わした時は、約束は記録で分かるので、印は贈り物の方を出す
  const gave = a.pos.room !== HALL_ROOM && !!(npcHandOver(state, ida, idb) ?? npcHandOver(state, idb, ida));
  if (gave) {
    for (const x of [a, b]) x.bubble = { text: GIFT_MARK, until: state.simTime + TALK_TIME };
    if (witnesses.includes('hero')) {
      const [x, y] = [ida, idb].sort();
      events.push({ type: 'gift', npc: x, other: y });
    }
  }
  gossip(state, ida, idb, rng);
  if (rng.chance(0.5)) gossip(state, idb, ida, rng);
  // 情報の波紋：同じ話を聞いていた・内緒の話が回っていた・自分の話が回っていた、に気づく（core/ripple.ts）
  rippleMeet(state, ida, idb);
  a.goal = undefined;
  // ゲームホールの立ち話は、頭の上に一言（npc/chatter.ts）。約束を交わした時と内緒話は「…」だけ（🤝 は出さない：密約がすぐ分かってしまうため）
  if (!priv && a.pos.room === HALL_ROOM) {
    const r2 = Rng.derive(state.seed, `chat:${state.simTime}:${ida}:${idb}`);
    // 「次は協力しよう」（緩い約束）は人前で言う一言。同盟・取引などの中身のある約束だけ、顔を寄せて「…」
    if (dealt === 'pledge') sayLines(state, ida, idb, pledgeLines(ida, idb));
    else if (dealt || fakeWhisper(state, ida, r2)) whisper(state, ida, idb, TALK_TIME);
    else sayLines(state, ida, idb, chatLines(state, ida, idb, r2));
  } else if (!priv && !dealt && !gave && state.actors.hero.pos.room === a.pos.room && smallRoom(state, a.pos.room)) {
    // 生活の部屋でも、ただの話なら一言ずつ聞こえる。内緒話は「…」のまま（取引をした 2 人と、見た目では区別しきれない）
    if (!fakeWhisper(state, ida, Rng.derive(state.seed, `chat:${state.simTime}:${ida}:${idb}`))) smallTalk(state, a, b);
  }
}

/** 贈り物を買う所の前：冷蔵庫とワゴンの間（生活棟）・看守の窓口の前（奈落棟）。通れるマスに寄せる */
function shopSpot(state: GameState, id: NpcId): { room: string; spot: { x: number; y: number } } | null {
  const room = state.actors[id].house === 'prison' ? 'prison_cells' : 'dining';
  const rng = Rng.derive(state.seed, `shopSpot:${state.day}:${id}`);
  const names = room === 'dining' ? [rng.chance(0.5) ? 'living_fridge' : 'living_wagon'] : ['cells_canteen'];
  const at = ROOMS[room]?.inspects.find((i) => names.includes(i.id));
  if (!at) return null;
  return { room, spot: nearestFree(collisionOf(state, room), { x: at.x, y: at.y }, occupiedSet(state, room, id)) };
}

function searchSpot(state: GameState, a: Actor, events: BrainEvent[]): void {
  const g = a.goal!;
  const insId = g.note!;
  a.searched.push(insId);
  const ins = ROOMS[a.pos.room]?.inspects.find((i) => i.id === insId);
  const clue = activeClue(state.flags, ins?.event);
  if (clue) {
    if (!state.infos[clue.id]) addInfo(state, { id: clue.id, kind: 'clue', text: clue.text, truth: true, about: [], source: 'world', value: clue.value, tags: clue.tags });
    learn(state, a.id, clue.id, 'self', 1);
    events.push({ type: 'found', npc: a.id as NpcId, text: clue.id });
  }
  a.busyUntil = state.simTime + SEARCH_TIME;
  a.bubble = { text: '🔍', until: state.simTime + SEARCH_TIME };
  a.goal = undefined;
}

/**
 * 自由行動中の NPC を dt ミリ秒進める。heroBusy は、プレイヤーが会話中などで話しかけられない状態。
 * 戻り値はプレイヤーに関係する出来事（話しかけてきた、目撃した等）。
 */
/** 就寝の支度の時に、まだ夜のシャワーを浴びていなければ、着替えを取ってから浴びに行く（行けたら true） */
const LATE_SHOWER_UNTIL = CLOCK.curfew - 25;
function lateShower(state: GameState, a: Actor, id: NpcId, home: string): boolean {
  if (state.phase !== 'night' || a.house === 'prison' || state.flags[`bathed:${state.day}:${id}`] || clockMinutes(state) >= LATE_SHOWER_UNTIL) return false;
  if (state.simTime < Number(state.flags[`shr:${state.day}:${id}`] ?? 0)) return false;
  const prepKey = `shp:${state.day}:${id}`;
  if (!state.flags[prepKey]) {
    a.goal = { kind: 'goto', room: home, spot: homeSpot(state, id).spot, note: 'clothes', until: state.simTime + TRAVEL_MAX };
    startGoal(state, a);
    return true;
  }
  if (state.simTime - Number(state.flags[prepKey]) < CLOTHES_TIME) return false;
  const sh = showerRoomFor(NPC_BY_ID[id].gender, false);
  if (!canEnter(state, id, sh) || washFull(state, sh) || reachable(state, a, sh) === null) return false;
  state.flags[`sh:${state.day}:${id}`] = 1;
  state.flags[`bath:${state.day}:${id}`] = true;
  a.goal = { kind: 'goto', room: sh, note: 'shower', until: state.simTime + TRAVEL_MAX };
  startGoal(state, a);
  return true;
}

/** シャワーを浴びる時刻か（夜は全員、朝は朝も浴びる人。core/routine.ts） */
function showerDue(state: GameState, id: NpcId): { night: boolean; morn: boolean } {
  const m = clockMinutes(state);
  // 夜は、浴び終える（bathed）まで。向かう途中で出来事に呼ばれた・待ちきれずに出てきた人も、後でもう一度向かう
  //（前は向かい始めた印 sh だけを見ていたので、途中で用事が変わると浴びないまま昼の服で夜を過ごした。2026-12-19 本人「ユリアが着替えない」）
  const night = state.phase === 'night' && !state.flags[`bathed:${state.day}:${id}`] && m >= nightShowerAt(state, id);
  const morn = state.phase === 'morning' && MORNING_SHOWER.has(id) && !state.flags[`shm:${state.day}:${id}`] && m >= morningShowerAt(state, id) && m < MORNING_SHOWER_TO;
  return { night, morn };
}

/** 渡したい相手が同じ部屋にいる時、渡しに行くまでの平均の間（ミリ秒） */
const GIFT_WAIT = 20_000;
/** 同じ部屋にいて、いま渡しに行ける相手（水回り・ゲームホール・受付・食事中・寝に戻る途中は除く） */
function giftNear(state: GameState, a: Actor): NpcId | null {
  if (a.pos.room === HALL_ROOM || a.pos.room === RECEPTION || isWashRoom(a.pos.room)) return null;
  for (const o of actorsIn(state, a.pos.room)) {
    if (o.id === a.id || o.id === 'hero' || o.step || (o.busyUntil ?? 0) > state.simTime || o.goal?.kind === 'follow' || !lazyGoal(o)) continue;
    if (carrying(state, a.id as NpcId, o.id)) return o.id as NpcId;
  }
  return null;
}

/** 割り込んでよい過ごし方（その場で過ごす・好きな部屋へ・探索・休みに戻る途中・ただの移動・何もしていない）。通りがかりにも声をかける */
function lazyGoal(a: Actor): boolean {
  const g = a.goal;
  if (!g) return true;
  if (g.kind === 'wander') return !g.note || g.note === 'at';
  if (g.kind === 'explore' || g.kind === 'idle') return true;
  if (g.kind === 'rest') return !g.note || g.note === 'at';
  if (g.kind === 'goto') return !g.note;
  return false;
}

export function tickNpcs(state: GameState, dt: number, heroBusy: boolean): BrainEvent[] {
  const events: BrainEvent[] = [];
  const rng = rngOf(state);
  noteHeroMotion(state);
  // 席の表の点検（部屋を出た人、脱落した人の席を空ける）
  sweepSeats(state);
  // 受付室の待機枠と受付の進行（受付室の中の、受付の用事の人はここで歩く）
  tickReception(state, dt);
  // 同時刻の処理順は公平なローテーション
  const ids = aliveNpcs(state);
  const rot = Math.floor(state.simTime / THINK) % Math.max(1, ids.length);
  const order = ids.map((_, i) => ids[(i + rot) % ids.length]);
  // 夜の抜け出しの夜に起きている人（core/nightOut.ts）は、その場（談話室・遊戯室・玄関ホール・冷蔵庫の前・書斎）から動かない
  const nightUp = state.phase === 'curfew' && state.sneak?.day === state.day ? nightPeople(state.sneak.plan) : [];
  for (const id of order) {
    if (nightUp.includes(id as NpcId)) continue;
    const a = state.actors[id];
    if (a.bubble && a.bubble.until <= state.simTime) a.bubble = undefined;
    noteAwake(state, id);
    // 受付室で待っている・受付中・退出中の人は、受付の進行（world/reception.ts）が動かす
    if (a.pos.room === RECEPTION && (goingToReception(a) || recState(state).leaving[id] !== undefined)) continue;
    // 奈落マッチの間（生活棟側の 18:00〜19:00）、奈落棟の参加者は試合中なので動かない
    if (state.phase === 'watch' && state.broadcast?.players.includes(id)) continue;
    // 留められている間も、踏み出した 1 マスは歩き切る（足を上げたまま止まらない）
    if ((a.busyUntil ?? 0) > state.simTime) { finishStep(state, a, dt, speedOf(id)); continue; }
    const roomBefore = a.pos.room;
    const hadGoal = !!a.goal;
    // 主人公が話しかけようと近づいてきたら、立ち止まって待つ（待ち続けはしない。自分から主人公へ向かっている時と同行中は対象外）
    const hero = state.actors.hero;
    const toHero = (a.goal?.kind === 'talk' || a.goal?.kind === 'follow') && a.goal.target === 'hero';
    if (!heroBusy && !toHero && !nearDoor(a) && heroComing(hero, a)) {
      if ((a.waitCd ?? 0) <= state.simTime) {
        a.waitUntil = state.simTime + CONFIG.npc.waitForHero;
        a.waitCd = a.waitUntil + CONFIG.npc.waitForHeroCooldown;
      }
    } else if ((a.waitUntil ?? 0) > state.simTime && (toHero || distance(a, hero) > 5)) a.waitUntil = 0;
    const halt = (a.waitUntil ?? 0) > state.simTime;
    // 目当ての部屋に着いたら、空いた席を取ってそこへ向かう（食事、その場で過ごす時）
    settleWing(state, a);
    takeSeat(state, a, rng);
    // 同行中は、相手に置いていかれないよう相手と同じ速さで歩く
    moveActor(state, a, dt, a.goal?.kind === 'follow' && a.goal.target ? Math.max(speedOf(id), speedOf(a.goal.target)) : speedOf(id) * conditionSpeed(state, id), halt);
    ownStep(id);
    // 扉をくぐって目当ての部屋に入ったら、入口で止まらずに席か部屋の中の地点へ向かう
    if (!halt) {
      settleWing(state, a);
      takeSeat(state, a, rng);
      walkIn(state, a);
    }
    // 止まっている人が、主人公やほかの人と同じマスに重なっていたら、となりの空いたマスへ 1 歩ずれる
    // （部屋へ入った所・出来事の後の置き直しなどで重なり、絵が重なって見えた。12-21 代理通しの指摘）
    if (!heroBusy && !halt && !a.step && !a.path.length && !a.seat && !(a.route?.length)) {
      const other = actorsIn(state, a.pos.room).find((o) => o.id !== a.id && !o.step && o.pos.x === a.pos.x && o.pos.y === a.pos.y && (o.id === 'hero' || o.id < a.id));
      if (other && !(ROOMS[a.pos.room]?.ghost)) sidestep(state, a, a.pos.x, a.pos.y);
    }
    if (halt && !a.step) {
      // 待っている間は用事の期限を延ばし、主人公の方を向く
      if (a.goal) a.goal.until += dt;
      const dx = hero.pos.x - a.pos.x;
      const dy = hero.pos.y - a.pos.y;
      if (hero.pos.room === a.pos.room && Math.abs(dx) + Math.abs(dy) <= 2) a.pos.dir = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
      continue;
    }
    if (a.pos.room !== roomBefore && isBedroom(a.pos.room) && a.pos.room !== homeOf(state, id)) {
      // 他人の個室へ入った：廊下にいた人が見ているかもしれない
      const host = ownerOf(state, a.pos.room);
      const seen = witnessEntry(state, host, id, roomBefore, rng);
      if (seen.includes('hero')) events.push({ type: 'sight', npc: id, other: host });
    }
    const g = a.goal;
    // 観戦している人は、速報が終わるまで同じ所で見続ける（途中で席を立って並び直さない。少し覗くだけの人は切り上げる）
    if (g?.note === 'watching' && g.until < state.simTime && state.phase === 'watch' && state.broadcast && watchHabit(id) === 'always') g.until = state.simTime + 60_000;
    if (g && g.until < state.simTime) a.goal = undefined;
    // 主人公が水回り（前室・男女の中）に入ったら、話しかけに向かっていた人はやめる（中まで追って来ない。2026-12-06 本人の実機）
    if (a.goal?.kind === 'talk' && a.goal.target === 'hero' && isWashRoom(hero.pos.room)) {
      a.goal = undefined;
      a.path = [];
      a.route = [];
      a.talkCd.hero = Math.max(a.talkCd.hero ?? 0, state.simTime + 20_000);
    }
    // 同じ部屋でのんびり過ごしている人が、ふと主人公に話しかけに来る（考え直しの順番を待たない。core/approachChat.ts）
    if (!heroBusy && !sceneBreath(state) && a.pos.room === hero.pos.room && (a.talkCd.hero ?? 0) <= state.simTime && lazyGoal(a) && rng.chance(chatHazard(state, id as NpcId, dt)) && distance(a, hero) <= APPROACH.maxDist && chatWants(state, id as NpcId)) {
      a.goal = { kind: 'talk', target: 'hero', note: 'chat', until: state.simTime + 25_000 };
      a.path = [];
      a.route = [];
    }
    // 渡したい品を持っていて、相手が同じ部屋で手すきなら、のんびりしている途中でも渡しに行く（core/npcGift.ts）
    if (lazyGoal(a) && !bedtime(state, id)) {
      const to = giftNear(state, a);
      if (to && rng.chance(dt / GIFT_WAIT)) {
        // 歩いて行くのは、半分は受け取る側（呼ばれて来る）。いつも渡す側が歩くと、どちらからの贈り物か分かってしまう
        const [go, stay] = rng.chance(0.5) ? [a, state.actors[to]] : [state.actors[to], a];
        go.goal = { kind: 'talk', target: stay.id, until: state.simTime + 40_000 };
        go.path = [];
        go.route = [];
      }
    }
    // 就寝の支度：消灯の 40 分前に用事を切り上げ、20 分前にはどんな用事でも個室へ向かう
    if (bedtime(state, id) && a.goal?.note !== 'bed' && a.pos.room !== homeOf(state, id)) {
      const urgent = clockMinutes(state) >= CLOCK.curfew - bedLead(state, id) + 20;
      const bkey = `bed:${state.day}:${id}`;
      if (urgent || !state.flags[bkey]) {
        state.flags[bkey] = true;
        // 別の部屋にいる相手を追いかけて話しに行く途中なら、それも切り上げる（寝に戻る人を館の反対側まで追わない）
        const chasing = a.goal?.kind === 'talk' && !!a.goal.target && state.actors[a.goal.target]?.pos.room !== a.pos.room;
        // 寝る前のシャワー・トイレ・着替えを取りに戻る途中は切らない（切ると、すぐまた同じ用事を選び直して行き来する）
        const wash = a.goal?.note === 'shower' || a.goal?.note === 'toilet' || a.goal?.note === 'clothes';
        if (!wash && (urgent || chasing || !a.goal || a.goal.kind === 'wander' || (a.goal.kind === 'rest' && a.goal.note !== 'bath') || a.goal.kind === 'explore' || a.goal.kind === 'idle')) {
          if (a.goal?.kind === 'follow' && a.goal.target) endInvite(state, a.goal.target, id);
          a.goal = undefined;
          a.path = [];
          a.route = [];
          a.nextThink = state.simTime + (urgent ? 0 : rng.int(0, 20_000));
        }
      }
    }
    // 食事や入浴の時間になったら、のんびり過ごしている人は予定を考え直す（行くかどうかは本人しだい）
    const slotNow = state.phase === 'curfew' ? null : lifeSlot(clockMinutes(state));
    if (slotNow && !state.flags[`slot:${state.day}:${slotNow}:${id}`]) {
      state.flags[`slot:${state.day}:${slotNow}:${id}`] = true;
      if (a.goal && (a.goal.kind === 'wander' || (a.goal.kind === 'rest' && a.goal.note !== 'bath'))) {
        a.goal = undefined;
        a.path = [];
        a.route = [];
      }
      // 食事・入浴の時間になっても、全員が同時に動き出さない（出発を 0〜20 秒ずらす。2026-11-30）
      a.nextThink = state.simTime + rng.int(0, 20_000);
    }
    // シャワーの時刻になったら、のんびり過ごしている人は考え直す（個室で休んでいる間に朝の時間が過ぎて浴びそびれていた）
    if (a.goal && a.goal.note !== 'shower' && (a.goal.kind === 'wander' || a.goal.kind === 'explore' || (a.goal.kind === 'rest' && (!a.goal.note || a.goal.note === 'at')))) {
      const due = showerDue(state, id as NpcId);
      const qk = `shq:${state.day}:${id}:${due.night ? 'n' : 'm'}`;
      if ((due.night || due.morn) && !state.flags[qk]) {
        state.flags[qk] = true;
        a.goal = undefined;
        a.path = [];
        a.route = [];
        a.nextThink = Math.min(a.nextThink, state.simTime + rng.int(0, 3000));
      }
    }
    // 奈落マッチ速報が始まったら、のんびり過ごしている人は見に行くか考え直す（基本みんな見に集まる。2026-12-05 本人）
    if (state.phase === 'watch' && state.broadcast && a.house !== 'prison' && !state.flags[`bcq:${state.day}:${id}`]) {
      state.flags[`bcq:${state.day}:${id}`] = true;
      if (a.goal && (a.goal.kind === 'wander' || a.goal.kind === 'explore' || (a.goal.kind === 'rest' && !a.goal.note))) {
        a.goal = undefined;
        a.path = [];
        a.route = [];
        a.nextThink = state.simTime + rng.int(0, 15_000);
      }
    }
    // 行き先だけ決めて道を引いていない用事（話を終えて客が部屋を出る時など）：その場に立ち尽くさず、すぐ歩き出す
    // （2026-12-01 本人：2人で話した後、ココが主人公の個室に 20 秒ほど残り、次の 2 人の話に 3 人目として居合わせた）
    if (a.goal?.kind === 'goto' && a.goal.room && a.pos.room !== a.goal.room && !a.step && !a.path.length && !a.route.length && !halt) startGoal(state, a);
    if (a.goal?.kind === 'talk' && a.goal.target) {
      const b = state.actors[a.goal.target];
      if (!b.alive) a.goal = undefined;
      // 世間話に来た人は、相手が部屋を出たら追いかけない（npc/smalltalk.ts）
      else if (a.goal.note === 'small' && b.pos.room !== a.pos.room) a.goal = undefined;
      // 相手が受付室に入ったら追いかけない（受付室の中で立ち話をしない）
      else if (b.pos.room === RECEPTION && b.id !== 'hero') a.goal = undefined;
      // 相手がトイレ・シャワーの個室に入った（扉を閉めて使っている間）は話しかけない（2026-11-30 本人：シャワー中にマイクに話しかけられた）。
      // NPC どうしでは、相手が水回りに入ったら追いかけない（2026-12-19）
      else if (hiddenInCubicle(state, b.id) || (b.id !== 'hero' && isWashRoom(b.pos.room))) a.goal = undefined;
      // 相手が寝に戻り始めたら、別の部屋まで追いかけない（同じ部屋なら短く話して終わる）
      else if (b.pos.room !== a.pos.room && b.goal?.note === 'bed') a.goal = undefined;
      else if (!canEnter(state, id, b.pos.room)) {
        // 個室にいる相手を訪ねる：扉の前まで行ってノックする。入れてもらえなければ引き返す
        if (a.goal.note !== 'visit' || b.pos.room !== homeOf(state, b.id) || state.phase === 'curfew' || bedtime(state)) a.goal = undefined;
        else {
          const corridor = corridorOf(b.pos.room);
          if (a.pos.room !== corridor) {
            if (!a.route.length && !a.step && !setRouteTo(state, a, corridor)) a.goal = undefined;
          } else {
            const door = ROOMS[corridor].doors.find((d) => d.to === b.pos.room)!;
            const at = door.tiles.some((tl) => tl.x === a.pos.x && tl.y === a.pos.y);
            if (!at) {
              if (!a.path.length && !a.step && !a.route.length && !setPathTo(state, a, door.tiles[0].x, door.tiles[0].y)) a.goal = undefined;
            } else if (!a.step) {
              a.path = [];
              a.pos.dir = door.dir;
              if (b.id === 'hero') {
                if (!heroBusy) {
                  a.talkCd.hero = state.simTime + CONFIG.npc.approachHeroCooldown;
                  a.busyUntil = state.simTime + 8000;
                  a.goal = undefined;
                  events.push({ type: 'knock', npc: id, other: 'hero' });
                }
              } else {
                const v = visitVerdict(state, id, b.id as NpcId, rng);
                const ok = v.accept && addInvite(state, b.id, id);
                a.talkCd[b.id] = state.simTime + CONFIG.npc.talkCooldown;
                a.busyUntil = state.simTime + 1200;
                fact(state, 'invite', [id, b.id], `${nameOf(state, id)}が${nameOf(state, b.id)}の個室を訪ねた（${ok ? '入室' : '断られた'}）`, { min: clockMinutes(state) });
                if (state.actors.hero.pos.room === corridor) events.push({ type: 'knock', npc: id, other: b.id });
                if (!ok) a.goal = undefined;
              }
            }
          }
        }
      } else if (a.pos.room === b.pos.room) {
        const d = distance(a, b);
        // 主人公の真下（1 マス下）に着いてしまった時は、話し出す前に左右の隣へ 1 歩ずれる（絵が主人公に重なるため）
        const under = b.id === 'hero' && d <= 1 && a.pos.x === b.pos.x && a.pos.y === b.pos.y + 1 && !a.step ? heroSideTile(state, a, b) : null;
        if (d === 0 && b.id === 'hero' && !a.step && sidestep(state, a, b.pos.x, b.pos.y)) {
          // 主人公と同じマスに重なった（主人公が近づいてきた等）：となりのマスへずれてから話す（重なったまま話し始めない。2026-12-21）
        } else if (under) {
          if (!a.path.length) setPathTo(state, a, under.x, under.y);
        } else if (d <= 2) {
          a.path = [];
          if (b.id === 'hero') {
            // 雑談で来た人は、主人公が歩いている間は声をかけない（立ち止まるまで少し待ち、待ちきれなければやめる。歩けなくならないように）
            const chatOnly = a.goal.note === 'chat';
            if (sceneBreath(state) && !isPrivateRoom(a.pos.room)) {
              // 出来事が終わったばかり：何事もなかったように、ふつうの用件で声をかけない（2026-12-30 本人の実機：
              // モニカの悲鳴の場面の直後に、駆けつけたココのいつもの会話が始まった）
              a.goal = undefined;
              a.chatWait = undefined;
              a.talkCd.hero = state.simTime + 30_000;
            } else if (chatOnly && !heroStill(state)) {
              a.chatWait ??= state.simTime;
              if (state.simTime - a.chatWait > APPROACH.waitMs) { a.goal = undefined; a.chatWait = undefined; a.talkCd.hero = state.simTime + 40_000; }
            } else if (!heroBusy && !a.step && chatOnly && !justEntered(state, id)) {
              // 雑談で来た人は、話題の話をする（競技の出来事への反応があれば、talkTo の始めに先に流れる）
              a.chatWait = undefined;
              a.goal = undefined;
              a.talkCd.hero = state.simTime + CONFIG.npc.approachHeroCooldown;
              if (chatWants(state, id)) {
                noteChat(state, id);
                a.busyUntil = state.simTime + 1500;
                // 仲の良い人（友好度 20〜。誘うのに慣れた人は手前でも。core/approachChat.ts の inviteOdds）は、個室へ誘うことがある（人目がある時ほど。1 日 1 回まで。中身は同じ話題）
                const hk = `hinv:${state.day}:${id}`;
                const host = homeOf(state, id);
                const hn = `hinvN:${state.day}`;
                if (!state.flags[hk] && Number(state.flags[hn] ?? 0) < INVITES_PER_DAY && !bedtime(state, id) && !isBedroom(a.pos.room) && isPrivateRoom(host) && canEnter(state, id, host) && reachable(state, a, host) !== null && rng.chance(inviteOdds(state, id, othersPresent(state, id, 'hero')))) {
                  state.flags[hk] = true;
                  state.flags[hn] = Number(state.flags[hn] ?? 0) + 1;
                  events.push({ type: 'invite', npc: id, other: 'hero', chat: true });
                } else events.push({ type: 'approach', npc: id, other: 'hero', chat: true });
              }
            } else if (!heroBusy && !a.step && approachedRecently(state)) {
              // ほかの人が声をかけた・話し終えたばかり：続けざまには声をかけず、少し後にする
              a.goal = undefined;
              a.talkCd.hero = state.simTime + 30_000;
            } else if (!heroBusy && !a.step && !hero.step && !justEntered(state, 'hero') && !justEntered(state, id)) {
              // 主人公が扉を出入りした直後・1 歩の途中は声をかけない（出入りの瞬間に話が始まらない。2026-12-18）
              a.chatWait = undefined;
              const p = chooseProposal(state, id, 'hero', rng);
              a.talkCd.hero = state.simTime + CONFIG.npc.approachHeroCooldown;
              a.goal = undefined;
              const secrecy = 0.15 + NPC_BY_ID[id].stats.acting * 0.03 + (100 - NPC_BY_ID[id].personality.morality) / 500;
              if (p && p.kind === 'alliance' && mayInvite(state, id) && state.phase !== 'curfew' && !isBedroom(a.pos.room) && othersPresent(state, id, 'hero') && isPrivateRoom(homeOf(state, id)) && canEnter(state, id, homeOf(state, id)) && reachable(state, a, homeOf(state, id)) !== null && rng.chance(secrecy)) {
                // 人目があるので、同盟の話は自分の個室でしたい。主人公を誘う条件は雑談の誘いと同じ（mayInvite。満たさない人は、その場で切り出す）
                a.busyUntil = state.simTime + 1500;
                events.push({ type: 'invite', npc: id, other: 'hero' });
              } else if (p) {
                a.busyUntil = state.simTime + 1500;
                events.push({ type: 'approach', npc: id, other: 'hero', proposal: p });
              } else if (wantsApproach(state, id) || talkWants(state, id)) {
                // 提案は無いが、競技の出来事について話したい（反応は talkTo の始めに流れる）
                noteApproach(state);
                a.busyUntil = state.simTime + 1500;
                events.push({ type: 'approach', npc: id, other: 'hero' });
              } else if (chatWants(state, id)) {
                // 話題を持って話しかける（ちょっといい？）。数えるのは実際に声をかけた時
                noteChat(state, id);
                a.busyUntil = state.simTime + 1500;
                events.push({ type: 'approach', npc: id, other: 'hero', chat: true });
              }
            }
          } else if (a.goal.note === 'small') {
            // 世間話：歩いて来て「隣、いい？」から。相手が歩き出していたら、やめる
            if (!a.step) { if (!b.step) smallTalk(state, a, b, true); a.goal = undefined; }
          } else if ((b.busyUntil ?? 0) <= state.simTime && !a.step && !b.step) {
            const priv = isPrivate(state, id, b.id);
            interact(state, a, b, rng, events, priv);
            // 訪ねた先の個室で話が済んだら、部屋を出る
            if (isPrivateRoom(a.pos.room) && a.pos.room !== homeOf(state, id)) {
              endInvite(state, b.id, id);
              a.goal = { kind: 'goto', room: corridorOf(a.pos.room), until: state.simTime + 20_000 };
            }
          }
        } else if (!a.path.length && !a.step) {
          // 主人公へは、空いていれば左右の隣へ歩く（真下に立つと、人物の絵が主人公に重なって主人公が隠れる。12-21 通し：アレンが真下に立って話した）
          const side = b.id === 'hero' ? heroSideTile(state, a, b) : null;
          if (side) setPathTo(state, a, side.x, side.y);
          else {
            setPathTo(state, a, b.pos.x, b.pos.y);
            if (a.path.length) a.path.pop(); // 隣で止まる
          }
        }
      } else if (!a.route.length && !a.step) {
        if (!setRouteTo(state, a, b.pos.room)) a.goal = undefined;
      } else if (a.route.length && a.route[a.route.length - 1] !== b.pos.room) {
        setRouteTo(state, a, b.pos.room);
      }
    } else if (a.goal?.kind === 'follow' && a.goal.target) {
      // 同行（v10）：相手の後ろを歩く。扉や階段、立入制限は通常の移動と同じ
      const b = state.actors[a.goal.target];
      const host = a.goal.target;
      if (!b.alive) a.goal = undefined;
      else if (a.pos.room !== b.pos.room) {
        if (!a.step && (!a.route.length || a.route[a.route.length - 1] !== b.pos.room)) {
          a.path = [];
          if (!setRouteTo(state, a, b.pos.room)) {
            // たどり着けない（立入制限など）：同行をやめる
            endInvite(state, host, id);
            a.goal = undefined;
            if (host === 'hero') events.push({ type: 'followEnd', npc: id });
          }
        }
      } else {
        a.route = [];
        const d = distance(a, b);
        if (d > 2 && !a.path.length && !a.step) {
          if (setPathTo(state, a, b.pos.x, b.pos.y) && a.path.length) a.path.pop();
        } else if (d <= 1) a.path = [];
      }
    } else if (a.goal?.note?.startsWith('host:') && a.pos.room === homeOf(state, id) && !a.step) {
      // 自分の個室で、招いた相手を待つ。揃ったら密談する
      const guest = a.goal.note.slice(5) as CharId;
      const b = state.actors[guest];
      if (!b.alive) a.goal = undefined;
      else if (b.pos.room === a.pos.room && guest !== 'hero' && !b.step && (b.busyUntil ?? 0) <= state.simTime) {
        b.path = [];
        interact(state, a, b, rng, events, true);
        endInvite(state, id, guest);
        b.goal = { kind: 'goto', room: corridorOf(a.pos.room), until: state.simTime + 20_000 };
        a.goal = undefined;
      } else if (b.pos.room === a.pos.room && guest === 'hero' && !heroBusy && distance(a, b) <= 3 && !state.flags[`hosted:${state.day}:${id}:${Math.floor(a.goal.until / 1000)}`]) {
        // 主人公を招いた場合：部屋に来たら話を切り出す（1 度だけ）
        state.flags[`hosted:${state.day}:${id}:${Math.floor(a.goal.until / 1000)}`] = true;
        const p = chooseProposal(state, id, 'hero', rng);
        a.busyUntil = state.simTime + 1500;
        // 持ちかけが無ければ、話題を持ってきた雑談として話す（core/approachChat.ts）
        events.push({ type: 'approach', npc: id, other: 'hero', proposal: p ?? undefined, chat: !p || undefined });
      }
    } else if (a.goal?.note === 'watch' && a.pos.room === 'dining' && !a.step && !a.path.length && !a.route.length && walkedIn(a) && !a.goal.seat?.startsWith('sofa_') && watchShift(state, a, rng)) {
      // 主人公のすぐ下（手前）に着いてしまった：絵が主人公に重なるので、空いている観戦の場所へ移る（2026-12-21 DAY7 の速報でアレンが主人公を隠していた）
    } else if (a.goal?.note === 'watch' && a.pos.room === 'dining' && !a.step && !a.path.length && !a.route.length && walkedIn(a) && settleSeat(state, a)) {
      // モニターの前に着いた：しばらく観戦する（速報が終わる 19:00 には自由時間ごと終わる）
      const k = `bcw:${state.day}:${id}`;
      state.flags[k] = Number(state.flags[k] ?? 0) + 1;
      // 見に来た人は終わりまでほぼ見続ける（ロザリーは少し覗くだけ）
      const glance = watchHabit(id) === 'rare';
      a.goal = { kind: 'goto', room: 'dining', spot: { x: a.pos.x, y: a.pos.y }, note: 'watching', seat: a.seat?.id ?? '-', inside: true, until: state.simTime + (glance ? rng.int(20_000, 40_000) : rng.int(90_000, 180_000)) };
      a.pos.dir = watchDir(a);
      if (watchQuiet(state)) sayWatch(state, a, rng);
    } else if (a.goal?.note === 'watching' && a.pos.room === 'dining' && !a.step && !a.path.length) {
      // 観戦中：モニターの方を向き、ときどき短く話す。一緒に見ている人と少し打ち解ける（1 日 1 度）
      a.pos.dir = watchDir(a);
      if (!state.broadcast || state.phase !== 'watch') a.goal = undefined;
      else if (!a.bubble && rng.chance(dt / 11_000) && watchQuiet(state)) {
        sayWatch(state, a, rng);
        for (const o of actorsIn(state, 'dining')) {
          if (o.id === id || o.id === 'hero' || o.goal?.note !== 'watching' || distance(a, o) > 4) continue;
          const key = `bcmate:${state.day}:${[id, o.id].sort().join('+')}`;
          if (state.flags[key]) continue;
          state.flags[key] = true;
          adjustRel(state, id, o.id, { like: 1 });
          adjustRel(state, o.id, id, { like: 1 });
          break;
        }
      }
    } else if (a.goal?.note === 'meal' && a.pos.room === mealRoomOf(state, id) && !a.step && !a.seat && mealOver(state)) {
      // 寄り道などで、食事の時間帯が終わってから着いた：食べずに、ほかの過ごし方を選び直す
      if (seatOf(state, id)) standUp(state, id);
      a.goal = undefined;
    } else if (a.goal?.note === 'meal' && a.pos.room === mealRoomOf(state, id) && !a.step && !a.path.length && !a.route.length && walkedIn(a) && settleSeat(state, a)) {
      // 取った席に座って食べる（席が無ければ立ったまま）。食べ終わると立って、席を空ける
      a.busyUntil = state.simTime + mealStay(state, rng.int(MEAL_MIN, MEAL_MAX));
      a.bubble = { text: '🍽', until: a.busyUntil };
      shareMeal(state, id);
      a.goal = undefined;
    } else if ((a.goal?.note === 'out' || (a.goal?.kind === 'goto' && !a.goal.note)) && a.pos.room === a.goal.room && !a.step && !a.path.length && !a.route.length) {
      // 話を終えて個室から出た：廊下で立ち尽くさず、すぐ次の過ごし方を決めて歩き出す（下の「少しその場で過ごす」を飛ばす。2026-12-18 本人）
      a.goal = undefined;
      a.nextThink = state.simTime;
    } else if (a.goal?.note === 'clothes' && a.pos.room === homeOf(state, id) && !a.step && !a.path.length && !a.route.length) {
      // 着替えを取った（少し支度をしてからシャワーへ。2026-12-05 本人）
      state.flags[`shp:${state.day}:${id}`] = state.simTime;
      a.busyUntil = state.simTime + CLOTHES_TIME;
      a.goal = undefined;
    } else if (a.goal?.note === 'shop' && a.pos.room === a.goal.room && !a.step && !a.path.length && !a.route.length && walkedIn(a)) {
      // 冷蔵庫・ワゴン・窓口の前に着いた：贈る品を 1 つ買う（人にふさがれて近くまで行けなかった時は、その回はやめる）
      const near = !a.goal.spot || Math.abs(a.pos.x - a.goal.spot.x) + Math.abs(a.pos.y - a.goal.spot.y) <= 3;
      if (near) npcBuy(state, id);
      else noteErrand(state, id);
      a.pos.dir = 'up';
      a.busyUntil = state.simTime + SHOP_TIME;
      a.goal = undefined;
    } else if (a.goal?.note === 'bath' && a.pos.room === homeOf(state, id) && !a.step && !a.path.length && !a.route.length) {
      // 入浴は個室の中（画面には出さない）
      state.flags[`bath:${state.day}:${id}`] = true;
      a.busyUntil = state.simTime + BATH_TIME;
      a.goal = undefined;
    } else if (a.goal?.kind === 'explore' && a.goal.spot) {
      if (a.pos.room === a.goal.room && !a.moving && !a.step) {
        if (Math.abs(a.pos.x - a.goal.spot.x) + Math.abs(a.pos.y - a.goal.spot.y) <= 2) searchSpot(state, a, events);
        else if (!setPathTo(state, a, a.goal.spot.x, a.goal.spot.y)) a.goal = undefined;
      }
    }
    else if ((a.goal?.kind === 'wander' || a.goal?.kind === 'rest') && a.goal.note !== 'at' && a.goal.note !== 'bath' && a.pos.room === a.goal.room && !a.step && !a.path.length && !a.route.length && walkedIn(a) && settleSeat(state, a)) {
      // 着いた：しばらくそこで過ごす（待機、着席、休息）
      // 就寝の支度で個室へ戻った時、まだなら入浴も済ませる
      if (a.goal.note === 'bed' && !state.flags[`bath:${state.day}:${id}`]) {
        state.flags[`bath:${state.day}:${id}`] = true;
        a.busyUntil = state.simTime + BATH_TIME;
      }
      const circle = a.goal.note === 'circle';
      a.goal.note = 'at';
      // パズル後のホール待機は短めに区切り、考え直して立ち話へ行けるようにする（本人の指摘 2026-12-03）。部屋着の時間の輪は長め（ゲーム内 30〜60 分）
      a.goal.until = state.simTime + (circle ? rng.int(90_000, 170_000) : hallWaiting(state) && a.pos.room === HALL_ROOM ? rng.int(10_000, 24_000) : rng.int(STAY_MIN, STAY_MAX));
    }
    // 席に座っているのは、その場で過ごしている間だけ（用事ができたら立つ。食事中は上の busyUntil で止まっている）
    if (a.seat && a.goal?.note !== 'at' && a.goal?.note !== 'watching' && (a.busyUntil ?? 0) <= state.simTime) standUp(state, id);
    // 用事もなく予約だけ残っている席は放す
    else if (!a.seat && (!a.goal?.seat || a.goal.seat === '-') && seatOf(state, id)) standUp(state, id);
    // 用事が済んだら、すぐ次へ動かずに少しその場で過ごす
    if (hadGoal && !a.goal && a.nextThink < state.simTime) a.nextThink = state.simTime + rng.int(PAUSE_MIN, PAUSE_MAX);
    if (!a.goal && state.simTime >= a.nextThink && !a.step) {
      a.nextThink = state.simTime + THINK + rng.int(0, 1200);
      think(state, a, rng);
    }
  }
  if (events.some((e) => e.other === 'hero' && (e.type === 'approach' || e.type === 'invite'))) noteAnyApproach(state);
  tickSmalltalk(state, heroBusy);
  tickMealAfter(state);
  return events;
}

/** 日末：未接触者への警戒・敵対を最大 2 だけ初期方向へ緩和（重大な裏切りの記録は残る） */
export function dailyDecay(state: GameState): void {
  for (const a of aliveIds(state)) {
    for (const b of aliveIds(state)) {
      if (a === b) continue;
      const r = rel(state, a, b);
      if (r.wary > 30) r.wary = Math.max(30, r.wary - 2);
      if (r.hostility > 0) r.hostility = Math.max(0, r.hostility - 2);
    }
  }
}

/** プレイヤーが操作していない時間を早送りする（フェーズを飛ばす時） */
export function fastForward(state: GameState, ms: number): void {
  const step = 250;
  for (let t = 0; t < ms; t += step) {
    state.simTime += step;
    tickNpcs(state, step, true);
    tickToilets(state, step);
  }
}

/** 主人公と同じマスにいる人を、となりの通れるマスへ 1 歩ずらす（ずらせたら true） */
function sidestep(state: GameState, a: Actor, x: number, y: number): boolean {
  for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1]] as const) {
    if (setPathTo(state, a, x + dx, y + dy) && a.path.length) return true;
  }
  a.path = [];
  return false;
}

/** 主人公の左右の隣で、歩いて行ける空いたマス（近い方から）。無ければ null（12-21：真下に立つと絵が重なる） */
export function heroSideTile(state: GameState, a: Actor, hero: Actor): { x: number; y: number } | null {
  const grid = collisionOf(state, hero.pos.room);
  const occ = occupiedSet(state, hero.pos.room, a.id);
  const cands = [{ x: hero.pos.x - 1, y: hero.pos.y }, { x: hero.pos.x + 1, y: hero.pos.y }]
    .sort((p, q) => Math.abs(p.x - a.pos.x) + Math.abs(p.y - a.pos.y) - (Math.abs(q.x - a.pos.x) + Math.abs(q.y - a.pos.y)));
  for (const c of cands) if (grid[c.y]?.[c.x] === false && !occ.has(`${c.x},${c.y}`)) return c;
  return null;
}

/** 観戦の場所に着いた時、主人公のすぐ下（1 マス手前）に立っていたら、空いている別の観戦の場所へ歩き直す（1 度だけ）。歩き直したら true */
function watchShift(state: GameState, a: Actor, rng: Rng): boolean {
  const hero = state.actors.hero;
  if (hero.pos.room !== a.pos.room || a.pos.x !== hero.pos.x || a.pos.y !== hero.pos.y + 1) return false;
  const k = `bcwShift:${state.day}:${a.id}`;
  if (state.flags[k]) return false;
  state.flags[k] = true;
  const grid = collisionOf(state, a.pos.room);
  const occ = occupiedSet(state, a.pos.room, a.id);
  const free = WATCH_SPOTS.filter((p) => grid[p.y]?.[p.x] === false && !occ.has(`${p.x},${p.y}`) && !(p.x === hero.pos.x && p.y === hero.pos.y + 1));
  if (!free.length) return false;
  const spot = rng.pick([...free]);
  return setPathTo(state, a, spot.x, spot.y);
}

