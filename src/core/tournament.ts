/**
 * 大会の進行ルール（描画から独立）。
 * 棟分けは当日クラウン・マッチの順位だけで決まり、奈落マッチの最下位 1 人だけが脱落する。
 * メダル 0 でも脱落しない。メダルで得点・免除は買えない。
 */
import { addRespect, rankToRespect, RESPECT } from './friendship';
import { t } from '../i18n/i18n';
import { homeOf } from '../world/rooms';
import { type CharId, type NpcId } from '../data/characters';
import { CONFIG, FINAL_DAY, scheduleFor } from '../data/config';
import { expireDeals } from '../npc/negotiation';
import { notify, npcAllianceTick, onEliminated, overdueTick, resolveRequests } from './bonds';
import { dailyDecay, wingGoal } from '../npc/brain';
import { ROOMS } from '../world/maps';
import { placeHome, placeIn } from '../world/sim';
import { releaseSeat } from '../world/seats';
import { lineSpot } from '../world/lineup';
import { mainOf, prisonOf } from './lineup';
import { startWingNight } from './wing';
import { endReasonFor } from './aftermath';
import { MATCHES } from '../matches/registry';
import { aliveIds, fact, log, nameOf, publish, rel, shortName, transfer } from './state';
import type { DayRecord, GameState } from './types';

/** 記録に書く競技の名前：旧競技は番号（M02 など）、新しい競技（アセンブルパズル・クラウン・ゲートなど）は名前 */
const matchLabel = (id: string): string => (/^[mph]\d\d$/.test(id) ? id.toUpperCase() : MATCHES[id]?.name ?? id.toUpperCase());

/** その日のクラウン・マッチ（大会の始めに決めた割り当て。古いセーブは日程表のまま） */
export function mainMatchId(state: GameState, day: number): string {
  return mainOf(state, day);
}

/** その日の奈落マッチ（決勝の日は null） */
export function prisonMatchId(state: GameState, day: number): string | null {
  return prisonOf(state, day);
}

/** クラウン・マッチの確定順位から棟分けと報酬を適用する */
export function applyMainResult(state: GameState, ranking: CharId[], scores: Partial<Record<CharId, number>>): { living: CharId[]; prison: CharId[]; rewards: Partial<Record<CharId, number>>; balances: Partial<Record<CharId, number>> } {
  const sch = scheduleFor(state.day);
  if (ranking.length !== aliveIds(state).length) throw new Error('順位の人数が生存者数と一致しません');
  const nPrison = sch.prison;
  const living = ranking.slice(0, ranking.length - nPrison);
  const prison = ranking.slice(ranking.length - nPrison);
  const table = state.day === 1 ? CONFIG.economy.m01Rewards : CONFIG.economy.laterRewards;
  const rewards: Partial<Record<CharId, number>> = {};
  const claimKey = `reward_main_${state.day}`;
  if (!state.claimed.includes(claimKey)) {
    state.claimed.push(claimKey);
    living.forEach((id, i) => {
      const r = table[i] ?? 0;
      rewards[id] = r;
      if (r > 0) transfer(state, 'host', id, r, t('tr.mainReward', { day: state.day }));
    });
    // 奈落棟へ行く人の獲得は 0（結果画面で「+0」と出すため、明示して入れておく）
    for (const id of prison) rewards[id] = 0;
  }
  // 報酬を受け取った直後の残高（結果画面用）。このあと救いの鍵で棟が変わっても、報酬と残高は変えない
  const balances: Partial<Record<CharId, number>> = {};
  for (const id of ranking) balances[id] = state.actors[id].pieces;
  for (const id of living) state.actors[id].house = 'living';
  for (const id of prison) state.actors[id].house = 'prison';
  // 棟分けに合わせて個室を割り当て直す（奈落棟は順位の良い順に空き部屋へ。生活棟へ戻った人は元の部屋）
  for (const id of [...living, ...prison]) homeOf(state, id);
  // 奈落棟の夜の団結と、生活棟への対抗心を作り直す（core/wing.ts）
  if (nPrison) startWingNight(state);
  state.today.mainRanking = ranking;
  state.today.mainScores = scores;
  publish(state, {
    kind: 'result',
    text: t('tr.mainRanking', { day: state.day, list: ranking.map((id, i) => `${i + 1}.${nameOf(state, id)}`).join(' ') }),
    truth: true,
    about: ranking,
    value: 0,
    tags: ['result', 'main'],
  });
  state.board.push({ day: state.day, text: nPrison ? t('tr.boardMain', { day: state.day, match: matchLabel(mainOf(state, state.day)) }) + t('tr.prisonLabel') + prison.map((id) => nameOf(state, id)).join(t('tr.listSep')) : `DAY${state.day} 決勝「${mainOf(state, state.day).toUpperCase()}」　優勝：${nameOf(state, ranking[0])}` });
  fact(state, 'main_result', ranking, `DAY${state.day} メイン結果`, { ranking, scores });
  return { living, prison, rewards, balances };
}

/**
 * 棟分けの後：全員がゲームホールから、それぞれの棟へ歩いて行く（2026-12-01 本人の決定。会場から各棟への動線を使う）。
 * 主人公は会場に残り、自分で歩いて棟へ向かう（違う棟へは入れない。world/access.ts）。
 * walk=false（自動の試行・古い流れ）は、今までどおり棟の初期位置へ置く。返すのは歩き出した NPC
 */
export function moveToHouses(state: GameState, walk = false): CharId[] {
  const walkers: CharId[] = [];
  for (const id of aliveIds(state)) {
    const a = state.actors[id];
    a.goal = undefined;
    a.path = [];
    a.route = [];
    if (walk) {
      if (a.pos.room !== 'main_arena') placeIn(state, id, 'main_arena');
      if (id === 'hero') continue;
      // 行き先は人ごと（npc/brain.ts の wingGoal）。全員が同時に扉へ押し寄せないよう、少しずつずらして歩き出す
      a.goal = wingGoal(state, id as NpcId, walkers.length);
      a.busyUntil = state.simTime + walkers.length * 450;
      walkers.push(id);
      continue;
    }
    // 奈落棟へ送られた人は、割り当てられた房の前から始める
    if (a.house === 'prison') placeHome(state, id);
    else placeIn(state, id, 'dining');
  }
  return walkers;
}

/** 奈落マッチの結果から脱落者（最下位 1 人）を確定する */
export function applyPrisonResult(state: GameState, ranking: CharId[], scores: Partial<Record<CharId, number>>): CharId {
  const out = ranking[ranking.length - 1];
  // 奈落マッチの 1 位にメダル（2026-12-15 本人の配分。奈落棟から立て直す道。2 人以上の試合だけ）
  const win = ranking[0];
  const claimKey = `reward_prison_${state.day}`;
  if (win && win !== out && CONFIG.economy.prisonWinReward > 0 && !state.claimed.includes(claimKey)) {
    state.claimed.push(claimKey);
    transfer(state, 'host', win, CONFIG.economy.prisonWinReward, t('tr.prisonReward', { day: state.day }));
  }
  state.today.prisonRanking = ranking;
  state.today.prisonScores = scores;
  eliminate(state, out);
  return out;
}

export function eliminate(state: GameState, id: CharId): void {
  const a = state.actors[id];
  if (!a.alive) return;
  a.alive = false;
  a.eliminatedDay = state.day;
  a.goal = undefined;
  a.path = [];
  a.route = [];
  // 座っていた席、取っていた席を空ける（椅子は空席として残る）
  releaseSeat(state, id);
  // 脱落者のメダルは主催者が回収
  const p = a.pieces;
  a.pieces = 0;
  fact(state, 'eliminated', [id], `${nameOf(state, id)}が脱落（メダル${p}は主催者が回収）`, { pieces: p });
  // 脱落者との約束は無効。終わった理由を残す（手帳の約束に「〇〇の脱落で終了」と出る。core/aftermath.ts）
  let heroEnded = 0;
  for (const d of state.deals) if ((d.status === 'active' || d.status === 'overdue') && (d.from === id || d.to === id)) {
    d.status = 'expired';
    d.endReason = endReasonFor(state, id);
    if (d.from === 'hero' || d.to === 'hero') heroEnded += 1;
  }
  // 奈落棟の人に頼まれていた品も、届け先がいなくなった
  const req = state.life?.requests?.[id as never];
  if (req) { delete state.life!.requests![id as never]; heroEnded += 1; }
  if (heroEnded && id !== 'hero') notify(state, { kind: 'report', title: t('after.endedTitle'), text: t('after.endedText', { name: shortName(state, id), n: heroEnded }), from: 'self', people: [id] });
  publish(state, { kind: 'result', text: t('tr.elimInfo', { day: state.day, name: nameOf(state, id) }), truth: true, about: [id], value: 0, tags: ['result', 'eliminated'] });
  state.board.push({ day: state.day, text: t('tr.elimBoard', { day: state.day, name: nameOf(state, id) }) });
  // 残された記録：脱落者が知っていた手掛かりは旧書庫の記録棚から回収できる
  state.flags[`records_${id}`] = true;
  if (id === 'hero') state.flags.heroEliminated = true;
  // 生活中の同盟・計略の依頼から外す（core/bonds.ts）
  onEliminated(state, id);
}

/** 1 日の終わり：履歴を残し、翌朝へ */
export function endDay(state: GameState): string[] {
  const rec: DayRecord = {
    day: state.day,
    main: mainOf(state, state.day),
    mainRanking: state.today.mainRanking ?? [],
    mainScores: state.today.mainScores ?? {},
    prisonGame: prisonOf(state, state.day),
    prisonRanking: state.today.prisonRanking ?? [],
    prisonScores: state.today.prisonScores ?? {},
    eliminated: Object.values(state.actors).filter((a) => a.eliminatedDay === state.day).map((a) => a.id),
    rewards: {},
    rescue: state.today.rescue,
    rescueDay: state.today.rescueDay,
  };
  state.history.push(rec);
  // 競技の順位で、主人公への尊敬が動く（クラウン・マッチの上位・奈落マッチを勝ち抜いた）
  if (rec.mainRanking.length) rankToRespect(state, rec.mainRanking, 'main', scheduleFor(rec.day).prison);
  if (rec.prisonRanking.length && rec.prisonRanking.includes('hero') && !rec.eliminated.includes('hero')) for (const id of Object.keys(state.actors)) if (id !== 'hero') addRespect(state, id as CharId, RESPECT.prisonWin, `prison:d${state.day}`);
  // 夜：引き受けた計略の依頼を実行し、NPC 同士の同盟が動く。主人公の借金の期限切れは延滞に（core/bonds.ts）
  resolveRequests(state);
  npcAllianceTick(state);
  overdueTick(state);
  const notes = expireDeals(state).map((n) => n.text);
  dailyDecay(state);
  state.day += 1;
  state.today = {};
  // 棟は翌日のクラウン・マッチの集合まで分かれたまま（2026-12-01 本人の決定。奈落棟の人は朝も奈落棟で過ごす）
  for (const id of aliveIds(state)) {
    const a = state.actors[id];
    a.goal = undefined;
    a.talkCd = {};
    if (id === 'hero' || a.house === 'prison') placeHome(state, id);
    else placeIn(state, id, 'dining');
  }
  log(state, t('tr.morning', { day: state.day }), 'day');
  return notes;
}

/** 朝：全員を共用部へ配置 */
export function startMorning(state: GameState): void {
  for (const id of aliveIds(state)) {
    const a = state.actors[id];
    // 棟の割り当ては翌日のクラウン・マッチの集合まで残す（奈落棟の人は朝も奈落棟。2026-12-01 本人の決定）
    // 07:00 起床：全員が自分の個室から 1 日を始める（v10）
    a.goal = undefined;
    a.path = [];
    a.route = [];
    a.step = undefined;
    placeHome(state, id);
  }
}

/**
 * 全員を 1 つの部屋へ集める。全員が立つ（本人の指示 2026-11-29：集合・ルール説明では席に着かない）。
 * 会場に立ち位置の列（world/lineup.ts）があれば、審判台の方を向いてそこに並ぶ。無ければ部屋の待機地点。
 */
export function gatherAt(state: GameState, room: string, ids: CharId[] = aliveIds(state)): void {
  const spots = ROOMS[room].spots;
  ids.forEach((id, i) => {
    releaseSeat(state, id);
    const line = lineSpot(room, ids, id);
    placeIn(state, id, room, line ?? spots[i % spots.length]);
    if (line) state.actors[id].pos.dir = 'up';
  });
}

/** 生活で使う 1F の部屋。クラウン・マッチの間は使わない */
const DAILY_GROUND = new Set(['main_hall', 'entrance', 'shop', 'infirmary']);
/** クラウン・マッチの会場の外の部屋か（個室・廊下・リビング・奈落棟・玄関など）。ホール・受付室・会議室・競技ごとの会場は外ではない */
export function outsideMainVenue(roomId: string): boolean {
  const room = ROOMS[roomId];
  // 競技の画面を開く時に作る部屋（サバイバルの部屋など）は、読み直した直後はまだ無い
  if (!room) return false;
  return room.area === 'living' || room.area === 'prison' || room.area === 'common' || DAILY_GROUND.has(roomId);
}

/**
 * クラウン・マッチが始まっているのに会場の外にいる人を、ゲームホールの立ち位置へ戻す（2026-12-22 本人の試遊：
 * 個室にいるまま競技が始まり、扉も通れず進めなくなった）。会場にいる人は動かさない。戻した人を返す
 */
export function returnToMainVenue(state: GameState): CharId[] {
  const ids = aliveIds(state);
  const back = ids.filter((id) => outsideMainVenue(state.actors[id].pos.room));
  const spots = ROOMS.main_arena.spots;
  for (const id of back) {
    const a = state.actors[id];
    const line = lineSpot('main_arena', ids, id);
    placeIn(state, id, 'main_arena', line ?? spots[ids.indexOf(id) % spots.length]);
    if (line) a.pos.dir = 'up';
    // 受付へ向かう途中の人は、ホールから歩き直す（受付の順番は残す）
    if (a.goal?.note !== 'reception') a.goal = undefined;
  }
  return back;
}

/**
 * 奈落マッチに出る人が会場（prison_arena）の外にいたら、立ち位置へ戻す（クラウン・マッチの returnToMainVenue と同じ保険）。
 * 戻した人を返す
 */
export function returnToPrisonVenue(state: GameState, players: CharId[]): CharId[] {
  const spots = ROOMS.prison_arena.spots;
  const back = players.filter((id) => state.actors[id].alive && state.actors[id].pos.room !== 'prison_arena');
  for (const id of back) {
    const line = lineSpot('prison_arena', players, id);
    placeIn(state, id, 'prison_arena', line ?? spots[players.indexOf(id) % spots.length]);
    if (line) state.actors[id].pos.dir = 'up';
    state.actors[id].goal = undefined;
  }
  return back;
}

/** 決勝の日か（最後の 2 人が M11 で戦う日。奈落マッチも夜もなく、その場で大会が終わる） */
export const isFinalDay = (day: number) => day >= FINAL_DAY;

/** 優勝後の結末を決める数値（すべて暫定。仕様 v05/01） */
export const ENDING_RULE = { loneBetrayals: 4, bondDeals: 4, bondPeople: 3, bondTrust: 70 };

/**
 * 通常の優勝の結末。主人公が自分から破り、相手に知られた約束が 4 つ以上なら「孤独な王」。
 * そうでなく、果たした約束が 4 つ以上で、3 人以上から信頼 70 以上を得ていれば「信頼の証」。それ以外は「王者」。
 * 脱落した人との関係は、脱落したときの値をそのまま使う。
 */
export function championEnding(state: GameState): 'E_TRUE' | 'E_WIN' | 'E_LONE' | 'E_BOND' {
  // 裏ルートで解放の準備まで済ませていれば、どの優勝の結末よりも「偽りの王冠」が先（v05）
  if (state.flags.h08_cleared && state.flags.RESCUE_READY) return 'E_TRUE';
  const broken = Number(state.flags.betrayals_hero ?? 0);
  if (broken >= ENDING_RULE.loneBetrayals) return 'E_LONE';
  const kept = state.deals.filter((d) => d.status === 'fulfilled' && (d.from === 'hero' || d.to === 'hero')).length;
  const trusting = Object.values(state.actors).filter((a) => a.id !== 'hero' && rel(state, a.id, 'hero').trust >= ENDING_RULE.bondTrust).length;
  if (kept >= ENDING_RULE.bondDeals && trusting >= ENDING_RULE.bondPeople) return 'E_BOND';
  return 'E_WIN';
}
