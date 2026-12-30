import { setPersonaClose } from '../npc/persona';
import { isClose } from '../core/friendship';
import { draftOpts } from '../matches/pairdraft';
import { settleDraftPromises } from '../npc/pairPledge';
import { heroInterviewScene, npcInterviewScene } from './elimInterview';
import { arkReceiptBusy } from '../world/ark_reception';
import { arkBriefing } from '../ui/arkarrival';
import { cgBriefing } from '../ui/cgarrival';
import { fhBriefing } from '../ui/fharrival';
import { tbBriefing } from '../ui/tbarrival';
import { wpBriefing } from '../ui/wparrival';
import { parkBriefing } from '../ui/parkarrival';
import { cinBriefing } from '../ui/cinarrival';
import { LATE_BRIEFING } from '../ui/latearrival';
import { cqBriefing } from '../ui/cqarrival';
import { lsBriefing } from '../ui/lsarrival';
import { ccBriefing } from '../ui/ccarrival';
/**
 * ゲーム全体の進行（1 日の流れ）と、フィールド・UI・ロジックの橋渡し。
 * 競技の勝敗、棟分け、脱落はすべて core/ のルールで決まり、ここは結果に従って画面と物語を進めるだけ。
 * 主人公専用の分岐は「プレイヤーが操作するか」「プレイヤーが脱落したら終局」だけで、勝敗への補正は一切ない。
 */
import { switchPledges } from '../core/ripple';
import { noteSource } from '../audio/voice';
import { actorsIn } from '../world/sim';
import { canHaveMeal, haveMeal, names as mealNames } from './meal';
import { mealPicker } from '../ui/mealpick';
import { OCCUPIED_TEXT, cubiclesOf, cubicleUse, heroInToilet, heroInWash, requestLeave, reserveCubicle, tickToilets } from '../world/toilet';
import { reserveSeat, seatTile, sitDown, standAll, standUp } from '../world/seats';
import { NO_RECEPTION_COUNTER, setMatchFurniture, setReceptionCounter } from '../world/furniture';
import { cellOf } from '../world/cells';
import { homeOf, isCell, isPrivateRoom, knockable, ownerOfRoom, roomTitle } from '../world/rooms';
import { BGM, Sound, type BgmId } from '../audio/audio';
import { announce, announceClip } from '../audio/announce';
import { engineOf, newSlot, resolveTies, runToEnd } from '../core/runner';
import { recordBroadcast, settleBroadcast } from '../core/broadcast';
import { broadcastShowing } from '../ui/broadcast';
import { addInfo, adjustRel, aliveIds, learn, log, nameOf, rngOf, shortName, transfer } from '../core/state';
import { medalIssued, npcRescuePromises } from '../core/rescue';
import { diceTableScreen, pushupScreen, subGamesScreen } from '../ui/subhub';
import { hiddenInspect, resumeHiddenRun } from '../ui/hiddenhub';
import { HOLD, HOLD_ID, type HoldState } from '../matches/hold';
import { noteMatchFacts } from '../core/matchFacts';
import { applyMainResult, noteFell, applyPrisonResult, championEnding, endDay, gatherAt, isFinalDay, mainMatchId, moveToHouses, prisonMatchId, returnToMainVenue, returnToPrisonVenue, startMorning } from '../core/tournament';
import { CONFIG, scheduleFor } from '../data/config';
import { escBed, escTick, escCurfew, escDinner, escEntered, escInspect, escMorningScene, escSoap, escSync } from './escape';
import { escapeMorning, type EscMorning } from '../story/escape';
import { INTRO } from '../core/introduction';
import { asmBriefing, asmBriefingEnd, asmScreenOff, releaseZoom } from '../ui/asmbrief';
import { assemblySlot, finishAssembly, innerSplits, isProto, mainOpts, PRIO_INSIDE, rememberCinTopics, splitByPriority, usesTiePriority } from '../core/day1proto';
import type { GameState, MatchSlot, Phase } from '../core/types';
import { arrangeGroups, newStrategy, strategyEnabled, type StrategyState } from '../core/strategy';
import type { CharId, NpcId } from '../data/characters';
import storyJson from '../data/story_events.json';
import { storyText, lineText } from '../i18n/data';
import endingsJson from '../data/endings.json';
import { t } from '../i18n/i18n';
import { clampPhaseLeft, CLOCK, clockMinutes, crossed, fmtClock, morningLeft, phaseDuration, lifeSlot } from '../core/clock';
import { isImplemented } from '../matches/registry';
import { remarkPair } from '../npc/pairRemarks';
import { inviteLine } from '../npc/smalltalk';
import { addInvite, clearSocial, dismissGuest, endInvite, followersOf, INVITE_TIME, isBedroom, observeAttitude, ownerOf, visitVerdict, witnessEntry } from '../npc/social';

/** その日のクラウン・マッチと奈落マッチが両方とも実装済みか */
const dayPlayable = (day: number) => { const s = G.state; return !!s && isImplemented(mainMatchId(s, day)) && (!prisonMatchId(s, day) || isImplemented(prisonMatchId(s, day)!)); };
import { pairTick } from '../ui/pairtalk';
import { fastForward, isMealSeat, shareMeal, tickNpcs, type BrainEvent } from '../npc/brain';
import { consumePledges, recordBetrayal, settlePlans } from '../npc/negotiation';
import { saveCheckpoint, saveGame, saveMeta, loadMeta, type Meta } from '../save/save';
import { markEnding, recordEnding } from '../core/records';
import { endingMark, isStoryEnding, planFromId } from '../core/ending';
import { crashed, saveFailed } from './recover';
import { stopsAfter } from '../config/playLimit';
import { ARK_ID, ARK_KEYS, arkFlag } from '../matches/ark_places';
import { QUEST_ID, type QuestState } from '../matches/quest';
import { questSig } from '../matches/quest_gen';
import { PLAZA_START, Q_PLAZA } from '../matches/quest_places';
import type { Target } from '../scenes/FieldScene';
import { activeClue } from '../story/clues';
import { alertDialog, anyModal, choose, clockPaused, confirmDialog, fade, fading, h, toast, topLayer } from '../ui/dom';
import { peopleRow } from '../ui/peoplecard';
import { bindWearSeen, fxPop, setConditionFaceResolver, setInOwnRoomResolver, setNightWearResolver } from '../ui/art';
import { zukanSeeWear } from './zukan';
import { NIGHT_HALL, canEnter, denyReason, genderOf, heroMayTrespass, wingBlocked } from '../world/access';
import { gateBefore, gateDenied, gateLeft, washLater, washLaterDue } from './washReact';
import { leakFuton, leakOpening, leakSofa, leakWake, leakWakeDue } from './leakNight';
import { leakActive, leakDue, leakStage } from '../core/leakNight';
import { inspectBedroom, nightVisitLeave, nightVisitTalk, nightVisiting, roomLookGuide, roomLookTick } from './roomLook';
import { checkMishap, talkBlockedInside, cubicleKnockWho, knockScene, nightKnock, nightOutAllowed, openFridge, openShop, prisonRequests } from './life';
import { expireRequests } from '../core/life';
import { wingTick } from './wingScenes';
import { soroeTick } from './wingMorning';
import { tourHolding, tourTick } from './wingTour';
import { unlockCastBy } from './castUnlock';
import { arrowHolding, arrowTick } from './arrowNight';
import { birthdayHolding, birthdayTick } from './birthday';
import { nightEventHolding, nightEventTick } from './nightEvents';
import { gatheringHolding, gatheringTick, gatherNightClose } from './gathering';
import { planGathering } from '../core/gathering';
import { askedInKey, circleDone, visitDue, wearingNight } from '../core/nightCircle';
import { nightCircleHolding, nightCircleTick } from './nightCircle';
import { isLover, loverCallDue, loverCallKey, loverPerson } from '../core/lover';
import { washHolding, washTick } from './washEvents';
import { inCubicle, noteSeen } from '../world/presence';
import { afterShow, confessionTick, goukonTick, showHoldAt, showTalk, showTalkDue, showTick, tvHolding } from './tvshow';

/** 夜の大きなイベントが始まる直前か最中。この間は NPC から主人公へ話しかけない */
const bigEventHold = (): boolean => nightEventHolding() || arrowHolding() || birthdayHolding() || nightCircleHolding() || washHolding() || tvHolding() || lateHolding() || callHolding() || chanceHolding() || gatheringHolding() || medHolding();
import { dramaInviteToday } from '../core/drama';
import { laterTalk, laterTalkDue, lifeSceneTick, sceneInteract, troubleScene } from './lifeScenes';
import { chooseAlarm, knockSleeper, morningTick, wakeToast } from './morning';
import { nightOutScenes } from './prisonOut';
import { callHolding, callInteract, callTick } from './callon';
import { medComing, medHolding, medInteract, medTick } from './mediate';
import { chanceHolding, chanceInteract, chanceTick } from './chance';
import { dramaHolding, hushed } from './drama';
import { dealMorningScene, flowMorning, reunionClose } from './lateVolume';
import { dealOffscreen, flowRate } from '../core/lateVolume';
import { finalEveClose, finalEveOpen, lateHolding, lateSkipHold, lateTick } from './lateNights';
import { wingMates, reserveLate } from '../core/lateNights';
import { farewellScene, missScene, nightMeetScene, sneakCallScene, sneakScene, sneakTick } from './lifeLate';
import { SNEAK, sneakOf } from '../core/sneak';
import { noteRoam } from '../core/nightRoam';
import { aftermathTick, mealAftermath, wingWalk } from './aftermath';
import { recordMainAftermath, recordPrisonAftermath } from '../core/aftermath';
import { heroWake } from '../core/morning';
import { applyJobStart, heroJob, prisonNightLine } from '../core/heroJob';
import { settleVouches } from '../core/talkEvents';
import { LATE, sneakAllowed } from '../core/lifeLate';
import { mergeTalk, mergeWanted, runMerge } from './merge';
import { hallWaiting } from '../core/hallwait';
import { beginHallWait, openWaitPanel } from './hallwait';
import { arrivalInteract, runArrival } from './arrival';
import { trueReady, trueStep } from '../core/trueEnding';
import { backToChoice, runTrueNight, startTrueNight } from './trueNight';
import { conditionOf, sceneTime, scenesOf, troubledNpc } from '../core/lifeScenes';
import { ROOMS, type DoorDef } from '../world/maps';
import { enterDoor, homeSpot, moveActor, placeIn, setPathTo, setRouteTo, speedOf } from '../world/sim';
import { HALL, hasRoom, isMeetingRoom, meetingLetter } from '../world/meeting';
import { openDesk } from '../ui/desk';
import { drainReceptionEvents, finishHeroService, QUEUE_TILES, queueIndex, RECEPTION, receptionStatus, releaseReception, reserveQueue, serveHeroNow, SERVICE_TILE } from '../world/reception';
import { hallGateMode } from '../world/hallgate';
import { CHANNEL } from './entitlement';
import { afterMatchAd } from './ads';
import { heroGoes, newGather, runGatherOffscreen } from '../core/gather';
import { gatherDoor, gatherNote, gatherTalk, runGather, type GatherCtx } from '../ui/gather';
import { matchIntro } from '../ui/matchintro';

/** 表示する文に元の文を覚えさせる（台詞ごとの声を引くため） */
const noted = (shown: string, src: string): string => { noteSource(shown, src); return shown; };

export interface StoryLine {
  speaker: string;
  text: string;
  /** この台詞の声（url は音源、gain は音量の補正）。ui/screens.ts の playStory を参照 */
  voice?: { url: string; gain?: number };
  /** この台詞の表情（normal smile anger sad surprise think wary smirk）。無ければ playStory の expr */
  expr?: string;
  /** 手紙の形で見せる（招待状。2026-12-18 本人）：宛名は左上、本文 text は全部まん中、差出人は右下。name に小さくふりがな ruby */
  letter?: { to: string; from: { name: string; ruby?: string; rest: string } };
}
interface StoryEvent {
  id: string;
  day: number;
  phase: string;
  mandatory: boolean;
  lines: StoryLine[];
}
const STORY: Record<string, StoryEvent> = Object.fromEntries((storyJson as unknown as { events: StoryEvent[] }).events.map((e) => [e.id, e]));
export const ENDINGS = (endingsJson as { endings: { id: string; title: string; lines: string[] }[] }).endings;

/** 画面側（ui/）が実装する機能。循環参照を避けるため起動時に登録する */
export interface Screens {
  playStory(lines: StoryLine[], opts?: { bg?: string; cg?: boolean; noBust?: boolean; keepBust?: boolean | string; onSkip?: () => void; plainHk?: boolean; over?: boolean }): Promise<void>;
  /** 一枚絵を会話の後ろに出す。返す関数で消す（ui/screens.ts の showCg） */
  showCg(url: string, over?: HTMLElement): () => void;
  hudShow(v: boolean): void;
  hudUpdate(): void;
  /** 競技中、上の帯の「次の予定」の欄に競技の時計を出す（null で元へ） */
  hudMatch(el: HTMLElement | null): void;
  hudLog(text: string): void;
  openMenu(): void;
  talkTo(npc: NpcId, opts?: { event?: BrainEvent; match?: MatchSlot; hallOpening?: boolean; pair?: boolean }): Promise<void>;
  playMatch(slot: MatchSlot): Promise<void>;
  rulesScreen(matchId: string, opts: { prison: boolean }): Promise<void>;
  rankingScreen(opts: RankingView): Promise<void>;
  eliminationScreen(id: CharId): Promise<void>;
  endingScreen(id: string): Promise<'title' | 'again'>;
  boardScreen(): Promise<void>;
  /** 翌日へ移る場面（朝の背景と「DAY n　朝」）。無い環境では出さない */
  dayCard?(day: number): Promise<void>;
  /** 遊べる日の上限に着いた時の画面（config/playLimit.ts） */
  playLimitScreen(day: number): Promise<void>;
  showInspect(text: string): Promise<void>;
  /** 救いの鍵：発行から確定配属の発表まで（v11） */
  rescueFlow(): Promise<void>;
  /** 開会式と、その後の配布（v11） */
  ceremony(opts: { review?: boolean; skippable?: boolean }): Promise<void>;
  opening(): Promise<{ motive: string | null; job: string | null; skipped: boolean }>;
  handout(): Promise<void>;
  /** 参加者の自己紹介（DAY 1、開会式の後。全員が揃ってから順番に） */
  introduction(opts?: { stay?: boolean }): Promise<void>;
  /** 競技の作戦時間（ルール説明の後、開始前の相談） */
  strategy(slot: MatchSlot, st: StrategyState): Promise<void>;
  /** 作戦時間：会議室に入った（相談に加わり、相談メニューを開く） */
  strategyRoom(roomId: string): Promise<void>;
  /** 作戦時間：会議室の扉を通ってよいか（相談中で招かれていない・定員なら理由を出して false） */
  canEnterStrategyRoom(roomId: string): boolean;
  /** 作戦時間：主人公が会議室から出た */
  heroLeftStrategyRoom(roomId: string): void;
  /** 作戦時間：会議室の卓に座った（閉じていた相談メニューを開き直す） */
  reopenStrategyMenu(): void;
}

export interface RankingView {
  title: string;
  /** 進行の声（announcer.json のキー）。無ければ「結果を発表いたします」か勝利の祝い */
  announce?: string;
  ranking: CharId[];
  scores: Partial<Record<CharId, number>>;
  rewards?: Partial<Record<CharId, number>>;
  /** 報酬を受け取った直後の残高（クラウン・マッチの結果だけ。決勝と奈落マッチでは出さない） */
  balances?: Partial<Record<CharId, number>>;
  /** 下位何人が奈落棟（または脱落） */
  cut: number;
  cutLabel: string;
  notes: string[];
  /** 得点の単位（ui.json のキー）。無ければ「点」 */
  unit?: string;
  prison?: boolean;
  /** 決勝の順位（優勝の祝いは戴冠の時に言う） */
  final?: boolean;
}

interface FieldLike {
  buildRoom(): void;
  target: Target;
  /** 夜の抜け出しで見つかった瞬間の画面の縁の赤いにじみ */
  sneakCaught?(): void;
  /** 映している部屋の背景が読み込み済みか（館内の案内で部屋を切り替えた時に待つ） */
  viewReady(): boolean;
  /** 正面玄関を開けて入った時の外の光（玄関ホールの絵のピクセル。ms のあいだ差して、消える。app/arrival.ts） */
  entryLight?(px: number, py: number, w: number, ms: number): void;
  /** 正面玄関の扉の開き具合（玄関ホールにいる間だけ。全開で朝の光が床に差す。app/arrival.ts）。絵が読めていなければ false */
  frontDoor?(state: 'closed' | 'half' | 'open'): void;
  /** 正面玄関の開いた扉の絵が読み込み済みか */
  frontDoorReady?(): boolean;
}

let freeEnd: (() => void) | null = null;
/** 自由時間の締切の直前に主人公と同行していた人（集合移動で一緒に向かう） */
let lastCompanions: CharId[] = [];
let running = false;
/** 前のコマの終わりの館の時刻（同じ大会・同じ日・同じ時間帯の間だけ使う） */
let lastClock: { span: string; min: number } | null = null;
/** 時間切れになってから、画面も出来事も無いまま過ぎた時間（ms） */
let settledMs = 0;
const SETTLE_MS = 200;
/** 時間切れの後、出来事が終わるのを待つ長さの上限（ms）。何かの取り残しで進めなくなるのを防ぐ */
let overMs = 0;
const OVER_MAX = 12_000;

/**
 * 主人公がリビングの食卓に座った時：食事の時間帯なら一緒に食べる（参加は任意。NPC と同じ決まりで、同じ食卓の相手と少し打ち解ける）。
 * 立てばいつでも離れられる。時計は止めない。
 */
/**
 * 会議室の卓：作戦時間は相談メニュー、競技の会場の時間は会場ごとの会議室の画面（ゲートは作戦ボード）を開く。
 * 扉から入った時に開く画面と同じ。閉じた後に座り直す・「卓で話す」を押すと、もう一度開く
 */
function openMeetingTable(): void {
  const s = G.state;
  const letter = meetingLetter(s?.actors.hero.pos.room);
  if (!s || !letter || anyModal()) return;
  if (G.strategy) G.ui.reopenStrategyMenu();
  else if (G.hall?.hooks.room) void G.hall.hooks.room(letter, 'seat');
}

function joinMeal(s: GameState): void {
  const hero = s.actors.hero;
  if (hero.pos.room !== 'dining' || s.phase === 'curfew') return;
  const slot = lifeSlot(clockMinutes(s));
  if (slot !== 'breakfast' && slot !== 'dinner') return;
  if (s.flags[`ate:${s.day}:${slot}:hero`]) return;
  shareMeal(s, 'hero');
  hero.bubble = { text: '🍽', until: s.simTime + 4000 };
  toast(t(slot === 'breakfast' ? 'meal.joinBreakfast' : 'meal.joinDinner'), 'info', 2600);
}

/** 食事をとる（配膳台・話しかけて誘う、の共通）。誘った人が受けるかは相手しだい。受けた人と同じ卓の席に着く */
let eating = false;
export async function eatMeal(invited: CharId[], agreed = false): Promise<void> {
  const s = G.state;
  // 暗転の間にもう一度頼まれても、2 回は食べない
  if (!s || eating || !canHaveMeal(s)) return;
  eating = true;
  G.heroBusy = true;
  let r: ReturnType<typeof haveMeal>;
  try {
    await fade(true, 250);
    r = haveMeal(s, invited, agreed);
    await fade(false, 250);
  } finally { eating = false; G.heroBusy = false; }
  Sound.se('confirm');
  const lines = [r.with.length ? t('mealev.with', { names: mealNames(s, r.with) }) : t('meal.alone')];
  if (r.declined.length) lines.unshift(t('mealp.declined', { names: mealNames(s, r.declined) }));
  await G.ui.showInspect(lines.join('\n'));
  log(s, t('meal.log'));
  // 誰かとご飯を食べた：初回ロックの参加者の解放（core/castUnlock.ts、2026-12-16）
  if (r.with.length) unlockCastBy('meal');
  // 卓を囲んだ人とのその日の話題・空いた席（app/aftermath.ts）
  await mealAftermath(r.with as NpcId[]);
}

export const G = {
  state: null as GameState | null,
  field: null as FieldLike | null,
  /** プレイヤーがフィールドを操作できる */
  fieldActive: false,
  fieldVisible: false,
  /** 描画の状況（実機での確認用。設定画面に表示する） */
  perf: { fps: 0, slow: 0, w: 0, h: 0 },
  /** 会話中など、NPC から話しかけられない状態 */
  heroBusy: false,
  /**
   * 画面を開かずに主人公を留めておく間（performance.now() の時刻まで）。FieldScene の見張り（画面が無いのに heroBusy のままなら 3 秒で解く）が解かない。
   * 2026-12-21：朝の番組の後の頭の上の反応（最大 7 秒、画面なし）の途中で見張りが heroBusy を解き、2 人の出来事が始まって、番組の後の一言と重なった
   */
  heroHoldUntil: 0,
  /** 扉を通った直後。方向キーを一度離すまで、歩いて扉に入り直さない */
  doorHold: false,
  meta: loadMeta() as Meta,
  ui: null as unknown as Screens,
  /** 終局してタイトルへ戻る時に呼ばれる */
  onExit: null as (() => void) | null,
  /** 演出中（自己紹介など）の動き。設定されている間は自由時間の処理の代わりにこれを毎コマ呼ぶ（時計は進めない） */
  cutscene: null as ((dt: number) => void) | null,
  /** 合流の時間（app/merge.ts）。会場から出られない */
  merge: false,
  /** オープニングの到着の場面（app/arrival.ts）。玄関ホールを歩いて会場へ */
  arrival: false,
  /** 時計を止めて 1 人で歩く場面の「行動ボタン・扉」の扱い。true を返したら扱い終えた（arrival と一緒に使う。app/trueNight.ts） */
  walkGuard: null as ((target: NonNullable<Target>, quiet: boolean) => boolean) | null,
  /** 自己紹介の途中：もう名乗った人（名札に名前を出す）。null なら全員の名前を出す（app/arrival.ts の arrivalName） */
  introKnown: null as Set<string> | null,
  /** 主人公をフィールドに描かない（到着で、正面玄関が開くまで主人公はまだ外にいる。app/arrival.ts） */
  heroHidden: false,
  /** 競技の作戦時間（ルール説明の後の相談。ui/strategy.ts）。null なら作戦時間ではない */
  strategy: null as import('../ui/strategy').StrategyCtx | null,
  /** 競技中の会場の時間（新しいクラウン・マッチ。ui/hall.ts）。null なら会場の時間ではない */
  hall: null as import('../ui/hall').HallCtx | null,
  /** 競技会場への集合移動中（ui/gather.ts）。null なら集合移動中ではない */
  gather: null as GatherCtx | null,
  /** 会場の時間の行き先の矢印（組んだ相手が受付で待っている時など）。who はその用事の相手 */
  guide: null as { to: string; label: string; who?: string } | null,
  /** カメラを向ける位置（マス単位）。null なら主人公を追う */
  camFocus: null as { x: number; y: number } | null,
  /** 主人公のいない部屋を映す（初めて棟に入った時の館内の案内。app/wingTour.ts）。null なら主人公のいる部屋 */
  viewRoom: null as string | null,

  /** 自由行動中のシミュレーションを進める（フィールドシーンから毎フレーム呼ばれる） */
  tick(dt: number): void {
    const s = G.state;
    roomLookGuide();
    if (s && G.cutscene && !document.hidden) {
      s.simTime += dt;
      G.cutscene(dt);
      return;
    }
    if (!s || !freeEnd || clockPaused() || document.hidden) return;
    s.simTime += dt;
    const curfew = s.phase === 'curfew';
    // 前のコマの終わりの時刻から比べる。食事・遊戯室・出来事が時計をまとめて進めた分も「またいだ予定」に入れる
    // （夕食の前から食事に誘うと、入浴や奈落マッチの知らせが一度も出ず、9:00・21:00 の曲も替わらなかった。2026-12-24）
    const span = `${s.seed}:${s.day}:${s.phase}`;
    const before = lastClock?.span === span ? Math.min(lastClock.min, clockMinutes(s)) : clockMinutes(s);
    // 開発版のみ：自由時間の残りを早く減らせる（NPC の行動速度や競技には影響しない）。消灯後は時計を進めない
    if (!curfew) s.phaseLeft = Math.max(0, s.phaseLeft - dt * CLOCK.realRate * flowRate(s, clockMinutes(s)) * (CHANNEL === 'dev' ? G.meta.settings.timeScale || 1 : 1));
    if (!curfew) clockEvents(s, before, clockMinutes(s));
    lastClock = { span, min: clockMinutes(s) };
    const hero = s.actors.hero;
    moveActor(s, hero, dt, speedOf('hero'));
    // 扉を通らずに部屋が変わった（集合・競技の後に移された等）時も、その部屋の曲にする（無音のままにしない）
    if (hero.pos.room !== bgmRoom && !G.hall && !G.strategy) setFieldBgm();
    // 9:00 になったら、朝の曲から部屋ごとの曲へ
    else if (s.phase === 'morning' && before < CLOCK.free && clockMinutes(s) >= CLOCK.free && !G.hall && !G.strategy) setFieldBgm();
    // 21:00 になったら、夜のリビングの曲へ
    else if (s.phase === 'night' && before < CLOCK.nightwear && clockMinutes(s) >= CLOCK.nightwear && !G.hall && !G.strategy) setFieldBgm();
    // 奈落マッチの速報中にリビングへ入った：まだリビングで合図を聞いていなければ鳴らす
    if (s.phase === 'watch' && hero.pos.room === 'dining' && !s.flags[`watchChime:${s.day}`] && !anyModal()) { s.flags[`watchChime:${s.day}`] = true; Sound.chime(0.8); }
    // 主人公が見ている人（出来事に呼び寄せる人を選ぶ時、さっき見た人は使わない。world/presence.ts）
    noteSeen(s);
    // トイレ・シャワーの個室の中では、NPC から話しかけられない（主人公は手がふさがっている扱い）
    // 困りごと・NPC どうしの話し込み（app/lifeScenes.ts）：その日の人を部屋に留め、近づくと場面
    // 初めて自分の棟に入った時の館内の案内（app/wingTour.ts）が始まったコマは、ほかの出来事を始めない（配給の場面などは案内の後）
    // 暗転の間は、どの出来事も始めない（続きの場面と重なる）
    if (!anyModal() && !fading() && !G.timeUp() && !tourTick()) { lifeSceneTick(); morningTick(); aftermathTick(); wingTick(); soroeTick(); birthdayTick(); arrowTick(); nightEventTick(); gatheringTick(nightEventHolding() || arrowHolding() || birthdayHolding() || nightCircleHolding() || washHolding() || tvHolding() || lateHolding() || callHolding() || medHolding() || chanceHolding() || leakActive(s)); nightCircleTick(); loverCallTick(); washTick(nightEventHolding() || gatheringHolding() || arrowHolding() || birthdayHolding() || nightCircleHolding() || tvHolding() || lateHolding());
      // リアリティ番組（app/tvshow.ts）：朝の番組・夕食の合コン・夜の告白部屋。ほかの夜の出来事の最中や水回りの中では始めない
      const otherHold = nightEventHolding() || gatheringHolding() || arrowHolding() || birthdayHolding() || nightCircleHolding() || washHolding() || heroInToilet(s) || heroInWash(s);
      showTick(); goukonTick(otherHold || lateHolding()); confessionTick(otherHold || lateHolding());
      // 終盤（残り4人以下）の1対1の場面（app/lateNights.ts）
      lateTick(otherHold || tvHolding());
      // 日の範囲の中で確率で起きる出来事（app/chance.ts）・NPC の方から誘いに来る（app/callon.ts、どちらも 2026-12-28 本人）
      const hold = otherHold || tvHolding() || lateHolding() || dramaHolding() || nightVisiting() || !!sneakOf(s) || G.merge || !!G.gather || leakActive(s);
      chanceTick(hold || callHolding() || medHolding());
      callTick(hold || chanceHolding() || medComing());
      // 組む誘いを断られた・断った後の仲介（app/mediate.ts、2026-12-28 本人）
      medTick(hold || chanceHolding() || callHolding()); }
    sneakTick(dt);
    // 奈落棟の脱獄の抜け道：相方が追いついたら縦穴を登れる（app/escape.ts）
    escTick(s);
    // 水回り（前室・男女の中）にいる間は、NPC から話しかけない（2026-12-06 本人の実機）
    const events = tickNpcs(s, dt, G.heroBusy || anyModal() || fading() || G.timeUp() || nightVisiting() || heroInToilet(s) || heroInWash(s) || tourHolding());
    tickToilets(s, dt);
    // 異性用の部屋に入った許可は、その部屋を出たら消す。中で誰かと居合わせたら反応のイベント（app/life.ts）
    // （扉の暗転の間に消さないよう、選んでから 3 秒は残す）
    if (s.flags.trespass && s.flags.trespass !== hero.pos.room && s.simTime - Number(s.flags.trespassAt ?? 0) > 3000) { delete s.flags.trespass; delete s.flags.trespassAt; }
    if (!anyModal() && !G.heroBusy && !fading() && !G.timeUp()) checkMishap();
    for (const e of events) onBrainEvent(e);
    pairTick();
    roomLookTick();
    receptionNotices();
    G.ui.hudUpdate();
    if (!curfew && s.phaseLeft <= 0) {
      // 締切：会話は切り上げる（成立済みの取引は残る）。確認中の画面は閉じるのを待つ
      const top = topLayer();
      if (top && (top.name === 'talk' || top.name === 'inspect') && top.onCancel) {
        top.onCancel();
        toast(t('clock.cutTalk'), 'info', 2600);
      }
      // 出来事の途中（扉の暗転・ノックの返事待ち・人を集めている間・台詞と台詞の間）では打ち切らず、終わるのを待つ。
      // 会話を切り上げた直後も、その会話の続き（食事の卓の話など）が開くことがあるので、少しの間なにも無いのを確かめてから進む（2026-12-24）
      const open = anyModal();
      settledMs = open || G.heroBusy || fading() ? 0 : settledMs + dt;
      overMs = open || performance.now() < G.heroHoldUntil ? 0 : overMs + dt;
      if (settledMs >= SETTLE_MS || overMs >= OVER_MAX) { settledMs = overMs = 0; freeEnd(); }
    } else settledMs = overMs = 0;
  },

  interact(target: Target, quiet = false): void {
    const s = G.state;
    if (!s || !target || !G.fieldActive || anyModal()) return;
    // 個室に出入りしている途中・こもっている人には話しかけない（扉はノックで。2026-12-18）
    if (target.kind === 'npc' && target.id !== 'hero' && inCubicle(s, target.id)) return;
    // オープニングの到着（玄関ホールからゲームホールへ歩く）：ゲームホールへの道の扉と芳名帳だけ（app/arrival.ts）
    if (G.arrival && !G.walkGuard && arrivalInteract(target, quiet)) return;
    // 時計を止めて 1 人で歩く場面（優勝の夜。app/trueNight.ts）：通れる扉と、調べた時の一言はその場面が決める
    if (G.walkGuard?.(target, quiet)) return;
    // 集合移動中：会場への道の扉だけ通れる。人には短い一言、ほかの物は「今は集合が先だ」
    if (G.gather && target.kind !== 'stand') {
      if (target.kind === 'npc') { void gatherTalk(target.id as NpcId); return; }
      if (target.kind !== 'door') { if (!quiet) gatherNote(); return; }
      if (!gatherDoor(target.door)) return;
    }
    // 夜の抜け出しの途中：物には触れない・座れない。扉と、その夜に起きている人だけ（core/sneak.ts・core/nightOut.ts）
    if (sneakOf(s) && target.kind !== 'door') {
      if (target.kind === 'npc') void nightMeetScene(target.id as NpcId);
      return;
    }
    if (target.kind === 'sit') {
      // 椅子に座る（立つ位置へ寄せてから座る。歩き出すと立つ）
      const hero = s.actors.hero;
      const t0 = seatTile(target.seat);
      if (reserveSeat(s, 'hero', hero.pos.room, target.seat.id)) {
        hero.pos = { ...hero.pos, x: t0.x, y: t0.y };
        if (!sitDown(s, 'hero')) standUp(s, 'hero');
        // 会議室の卓に着いたら、そのまま相談・作戦ボードを開く（座ると卓の操作が開く。2026-12-02 本人「座ると何もできない」）
        else if (isMeetingRoom(hero.pos.room)) openMeetingTable();
        else if (isMealSeat(hero.pos.room, target.seat)) joinMeal(s);
      }
    } else if (target.kind === 'table') {
      openMeetingTable();
    } else if (target.kind === 'hallAct') {
      (G.hall?.hooks.fieldAct?.() ?? G.hall?.hooks.seatAct?.())?.run();
    } else if (target.kind === 'stand') {
      standUp(s, 'hero');
    } else if (target.kind === 'bed') {
      void inspect('cell_bed', t('cell.bedText'), 'rest_bed');
    } else if (target.kind === 'npc' && nightVisiting()) {
      // 消灯後に入れてもらった部屋：話しかけると夜の話（app/roomLook.ts）
      void nightVisitTalk();
    } else if (target.kind === 'npc' && !G.hall && talkBlockedInside()) {
      // 異性用のトイレ・シャワーの中では、ふだんの会話を始めない（app/life.ts）
    } else if (target.kind === 'npc' && G.merge) {
      void mergeTalk(target.id as NpcId);
    } else if (target.kind === 'npc' && !G.hall && callInteract(target.id as NpcId)) {
      // 誘いに来ている人・行き先で待っている人（app/callon.ts）：ふつうの会話ではなく、その誘いの話になる
    } else if (target.kind === 'npc' && !G.hall && chanceInteract(target.id as NpcId)) {
      // 落とし物の持ち主・手紙の差出人を聞いて回っている間（app/chance.ts）
    } else if (target.kind === 'npc' && !G.hall && medInteract(target.id as NpcId)) {
      // 仲介に動いている人・仲介で話がついた相手（app/mediate.ts）
    } else if (target.kind === 'npc' && !G.hall && sceneInteract(target.id as NpcId)) {
      // 「！」を出して話し込んでいる人：ふつうの会話ではなく、その場面を始める（app/lifeScenes.ts・app/drama.ts）
    } else if (target.kind === 'npc' && !G.hall && laterTalkDue(target.id as NpcId)) {
      // 出来事の後、その人に話しかけた時の一言（app/lifeScenes.ts、2026-12-16 本人「後でユリアに話しかけた時に」）
      void laterTalk(target.id as NpcId);
    } else if (target.kind === 'npc' && !G.hall && showTalkDue(target.id as NpcId)) {
      // 朝の番組で「信用している」と言った相手：まず放送のことを切り出してくる（app/tvshow.ts、12-11 本人）
      void showTalk(target.id as NpcId);
    } else if (target.kind === 'npc' && !G.hall && sceneTime(s) && troubledNpc(s) === target.id && s.actors[target.id].pos.room === scenesOf(s).trouble?.room) {
      // 困りごとの場面は、その人が困っている部屋にいる時だけ（「扉を開けると…」の個室の困りごとが、番組で食堂へ集まった時に食堂で始まっていた。12-11）
      void troubleScene(target.id as NpcId);
    } else if (target.kind === 'npc' && !G.hall && washLaterDue(target.id as NpcId)) {
      void washLater(target.id as NpcId);
    } else if (target.kind === 'npc') {
      void G.ui.talkTo(target.id as NpcId, G.hall ? { match: G.hall.slot } : {});
    } else if (target.kind === 'door') {
      const d = target.door;
      if (nightVisiting()) { void nightVisitLeave(d); return; }
      // クラウン・マッチ前の待機（DAY1、core/hallwait.ts）：ゲームホールから出られない。会議室・受付室も使えない
      if (hallWaiting(s)) {
        if (!quiet) toast(t(isMeetingRoom(d.to) || d.to === RECEPTION ? 'wait.noRoom' : 'wait.noExit'), 'info', 2400);
        return;
      }
      if (G.strategy || G.hall || G.merge) {
        // 作戦時間・競技中の会場の時間は、会場から出られない（全員同じ）。
        // ただし、相談室を使う場面では、ホールと会議室 A・B・C の間の扉は通れる（相談は会議室の中で行う）
        const here = s.actors.hero.pos.room;
        const roomUse = !!G.strategy || !!G.hall?.hooks.room;
        const meetingDoor = (here === HALL && isMeetingRoom(d.to)) || (isMeetingRoom(here) && d.to === HALL);
        // 管理人の窓口を開く競技では、ホールと受付室の間の扉も通れる（core/desk.ts）
        if (G.hall?.slot.id === 'ark' && s.phase === 'rules' && !s.flags[`arkDistribution:${s.day}`] && d.to === RECEPTION && arkReceiptBusy(s, 'hero')) {
          s.flags[`arkHeroWaiting:${s.day}`] = true;
          toast('受付は1人ずつです。前の人が出るまでお待ちください。', 'info', 1800);
          return;
        }
        const deskDoor = !!G.hall?.hooks.desk && ((here === HALL && d.to === RECEPTION) || (here === RECEPTION && d.to === HALL));
        // 競技の会場が何部屋かに分かれている競技（クラウン・クエストの広場と A・B・C 室）
        const venueDoor = !!G.hall?.hooks.door?.(here, d.to);
        if (!deskDoor && !venueDoor && (!roomUse || !meetingDoor)) {
          if (!quiet) toast(t('strat.noExit'), 'info', 2200);
          return;
        }
        const letter = meetingLetter(d.to);
        if (letter && G.strategy && !G.ui.canEnterStrategyRoom(letter)) return;
        if (letter && G.hall?.hooks.canEnterRoom && !G.hall.hooks.canEnterRoom(letter)) return;
        if (letter && !hasRoom(s, d.to, 'hero')) { if (!quiet) toast(t('strat.full'), 'info', 2200); return; }
      }
      if (canEnter(s, 'hero', d.to, d.lock) && !leaveChecked && isBedroom(s.actors.hero.pos.room) && d.to !== s.actors.hero.pos.room) {
        // 個室を出る時：密談の相手と「解散する／同行を続ける」を選ぶ。他人の部屋なら、出たところで密談は終わる
        const here = s.actors.hero.pos.room;
        const guests = followersOf(s, 'hero').filter((x) => x.pos.room === here);
        const owner = ownerOfRoom(s, here);
        if (owner && owner !== 'hero' && s.actors[owner]?.goal?.note === 'host:hero') {
          endInvite(s, owner, 'hero');
          s.actors[owner].goal = undefined;
          toast(t('leaveRoom.visitEnd', { name: shortName(s, owner) }), 'info', 2600);
        } else if (guests.length) {
          G.heroBusy = true;
          void (async () => {
            const names = guests.map((x) => shortName(s, x.id)).join(t('eng.listSep'));
            const pick = await choose<'dismiss' | 'keep' | 'stay'>(t('leaveRoom.title'), t('leaveRoom.text', { names }), [
              { label: t('leaveRoom.dismiss'), value: 'dismiss', kind: 'primary' },
              { label: t('leaveRoom.keep'), value: 'keep' },
              { label: t('leaveRoom.stay'), value: 'stay' },
            ], { cancel: 'stay' });
            G.heroBusy = false;
            G.doorHold = true;
            if (G.state !== s || pick === 'stay') return;
            if (pick === 'dismiss') {
              for (const x of guests) dismissGuest(s, x.id);
              toast(t('leaveRoom.dismissed', { names }), 'info', 2400);
            } else {
              // 同行を続ける：招待（と同行の期限）を延ばす
              for (const x of guests) {
                addInvite(s, 'hero', x.id);
                if (x.goal?.kind === 'follow') x.goal.until = Math.max(x.goal.until, s.simTime + INVITE_TIME);
              }
            }
            leaveChecked = true;
            try { G.interact(target, true); } finally { leaveChecked = false; }
          })();
          return;
        }
      }
      if (canEnter(s, 'hero', d.to, d.lock)) {
        // 部屋の切り替え：短く暗転して行き先の名前を出し、明けるまで操作を受け付けない。
        // 着いた直後に押しっぱなしの方向で扉へ戻ってしまわないよう、方向キーを一度離すまで扉は反応しない
        const from = s.actors.hero.pos.room;
        const dest = ROOMS[d.to];
        G.heroBusy = true;
        G.doorHold = true;
        // 奈落マッチ会場へ入る時だけ、牢の鉄格子の扉が開く重い音（2026-12-06 本人）
        Sound.se(d.to === 'prison_arena' ? 'cellGate' : d.kind === 'iron' ? 'latch' : 'doorOpen');
        void (async () => {
          try {
            const destName = dest ? roomTitle(s, d.to) : '';
            await fade(true, 170, dest ? `${destName.startsWith(dest.floor) ? '' : dest.floor + '　'}${destName}` : '');
            if (G.state === s && enterDoor(s, s.actors.hero, d)) {
              if (dest?.area === 'secret') s.flags[`visited_${d.to}`] = true;
              // 会議室の出入り（作戦時間・会場の時間の相談）
              const leftLetter = meetingLetter(from);
              const enterLetter = meetingLetter(d.to);
              if (leftLetter) {
                if (G.strategy) G.ui.heroLeftStrategyRoom(leftLetter);
                else G.hall?.hooks.leaveRoom?.(leftLetter);
              }
              if (enterLetter) {
                if (G.strategy) void G.ui.strategyRoom(enterLetter);
                else if (G.hall?.hooks.room) void G.hall.hooks.room(enterLetter, 'door');
              }
              if (from === RECEPTION) releaseReception(s, 'hero');
              // 他人の個室へ入るところは、廊下にいた人に見られることがある
              if (isBedroom(d.to) && ownerOfRoom(s, d.to) && ownerOfRoom(s, d.to) !== 'hero') witnessEntry(s, ownerOf(s, d.to), 'hero', from, rngOf(s));
              setFieldBgm();
            }
            await new Promise((r) => setTimeout(r, 260));
            await fade(false, 240);
            if (G.state === s) gateLeft(from);
            // 奈落棟の脱獄の抜け道（建物の隙間・床下・房へ戻った時の分け前。app/escape.ts）
            if (G.state === s && (from.startsWith('esc_') || d.to.startsWith('esc_'))) await escEntered(from, d.to);
          } finally {
            G.heroBusy = false;
          }
        })();
      } else if (!quiet && knockable(s, d.to)) {
        void knockAt(d);
      } else if (!quiet && s.phase !== 'curfew' && ROOMS[d.to]?.gender && ROOMS[d.to].gender !== genderOf(s, 'hero') && heroMayTrespass(s, d.to) && !d.lock) {
        // 異性用のトイレ・シャワー：男性の主人公は女性用に「それでも入る」を選べる（中に人がいれば、その場で反応のイベント。app/life.ts）。
        // 女性の主人公は男性用には入れない（world/access.ts の canEnter。下の else で「こちらは男性用だ。」）
        void (async () => {
          const ok = await confirmDialog(t(ROOMS[d.to].gender === 'f' ? 'life.trespassF' : 'life.trespassM'), t('life.trespassText'), { ok: t('life.trespassOk'), cancel: t('life.trespassNo') });
          if (!ok || G.state !== s) return;
          // 前室にいる人のツッコミ（app/washReact.ts）を聞いてから、扉を通る
          G.heroBusy = true;
          try { await gateBefore(d.to); } finally { G.heroBusy = false; }
          if (G.state !== s) return;
          s.flags.trespass = d.to;
          s.flags.trespassAt = s.simTime;
          G.interact({ kind: 'door', door: d }, true);
        })();
      } else if (!quiet && leakStage(s) === 'search' && s.actors.hero.pos.room === NIGHT_HALL && d.to === SNEAK.room && !G.heroBusy) {
        // 水漏れの夜：リビングのソファで寝る（app/leakNight.ts）
        G.heroBusy = true;
        void leakSofa().finally(() => { G.heroBusy = false; });
      } else if (!quiet && s.phase === 'curfew' && s.actors.hero.pos.room === NIGHT_HALL && d.to === SNEAK.room && !leakActive(s) && sneakAllowed(s) && !G.heroBusy) {
        // 消灯後、廊下からリビングへ：こっそり抜け出す（決まりを伝えたら、そのまま扉を通って自分で歩く。app/lifeLate.ts）
        G.heroBusy = true;
        void sneakScene().then((go) => { G.heroBusy = false; if (go && G.state === s) G.interact({ kind: 'door', door: d }, true); }, () => { G.heroBusy = false; });
      } else {
        // 今日の割り当てでない棟へ入ろうとした：1 日 1 回、管理人に注意される（2026-12-01 本人の決定。歩いて触れただけでも）
        const wing = wingBlocked(s, d.to);
        if (wing && !s.flags[`wingWarn:${s.day}`] && !G.heroBusy) {
          s.flags[`wingWarn:${s.day}`] = true;
          Sound.se('locked');
          void G.ui.playStory([{ speaker: 'host_observer', text: t(wing === 'prison' ? 'wing.warnPrison' : wing === 'ground' ? 'wing.warnGround' : 'wing.warnLiving', { name: shortName(s, 'hero') }) }]);
          return;
        }
        // 歩いて扉に触れただけの時は何も出さない（行動ボタンを押した時だけ理由を伝える）
        const why = quiet ? '' : denyReason(s, d.to, d.lock);
        if (why) {
          Sound.se('locked');
          toast(why, 'info', 2200);
          if (!d.lock) gateDenied(d.to);
        }
      }
    } else if (target.kind === 'leave') {
      requestLeave(s);
    } else {
      void inspect(target.ins.id, target.ins.text, target.ins.event);
    }
  },

  openMenu(): void {
    // オープニングの到着の間は大会が始まっていないので、手帳は開かない
    if (!G.state || anyModal() || G.arrival || G.eventBusy()) return;
    G.ui.openMenu();
  },

  /** 自由時間を切り上げる（残り時間ぶん NPC は行動を続ける） */
  skipFree(): void {
    const s = G.state;
    if (!s || !freeEnd) return;
    // 朝の番組（8:00）がまだなら、そこで止めて番組を流し、終わってから続きを進める（12-10 本人）
    if (holdForShow(s, CLOCK.main, () => G.skipFree())) return;
    if (s.phase !== 'curfew') {
      const before = clockMinutes(s);
      fastForward(s, Math.max(0, s.phaseLeft));
      s.phaseLeft = 0;
      clockEvents(s, before, clockMinutes(s), true);
    }
    freeEnd();
  },

  /** 自由時間の途中の予定（夕食・入浴など）まで進める。自由時間は続く（残り時間ぶん NPC は行動を続ける） */
  skipTo(min: number): void {
    const s = G.state;
    if (!s || !freeEnd || s.phase === 'curfew') return;
    if (holdForShow(s, min, () => G.skipTo(min))) return;
    const before = clockMinutes(s);
    const d = Math.min(Math.max(0, s.phaseLeft), Math.max(0, (min - before) * 1000));
    if (d <= 0) return;
    fastForward(s, d);
    s.phaseLeft -= d;
    clockEvents(s, before, clockMinutes(s), true);
    toast(t('hud.skipDone', { time: fmtClock(clockMinutes(s)) }), 'info', 2400);
    save();
  },

  inFreePhase: () => !!freeEnd,
  /** 自由時間の残りが無くなり、次の場面へ移るのを待っている間か（歩けない・新しい出来事を始めない） */
  timeUp: (): boolean => !!freeEnd && !!G.state && G.state.phase !== 'curfew' && G.state.phaseLeft <= 0,
  /** 自由時間に、出来事が画面を開く直前・暗転の途中か（手帳やお知らせを開くと、場面の上に重なる。2026-12-24） */
  eventBusy: (): boolean => !!freeEnd && (G.heroBusy || fading() || G.timeUp()),
  save,

  /** 物語イベントを 1 度だけ再生する（裏ルートの画面から使う） */
  story: (id: string) => story(id),

  /** 自分で選んだ結末を記録し、自由時間を終える（結末の処理は step() の側で行う） */
  chooseEnding(id: string): void {
    const s = G.state;
    if (!s) return;
    s.flags.endingChoice = id;
    save();
    freeEnd?.();
  },

  /** 主人公を別の部屋へ移す（保守用の昇降機）。扉と同じ暗転と部屋名を出す */
  async warpHero(room: string): Promise<void> {
    const s = G.state;
    const dest = ROOMS[room];
    if (!s || !dest) return;
    G.heroBusy = true;
    try {
      const destName = roomTitle(s, room);
      await fade(true, 170, `${destName.startsWith(dest.floor) ? '' : dest.floor + '　'}${destName}`);
      placeIn(s, 'hero', room);
      if (dest.area === 'secret') s.flags[`visited_${room}`] = true;
      setFieldBgm();
      save();
      await new Promise((r) => setTimeout(r, 260));
      await fade(false, 240);
    } finally {
      G.heroBusy = false;
    }
  },
};

// 仲の良さで言い方が変わる人の行（data/persona の `#close`）を、今の状態の仲良し判定で選ぶ（2026-12-18）
setPersonaClose((npc) => !!G.state && isClose(G.state, npc as CharId));

// 夜（21:00〜）と消灯後の生活棟の NPC は、個室の夜の部屋着の立ち絵で出す（夜のギャップ、2026-12-05 本人。ui/art.ts）。
// 奈落棟の人は房のままなので対象外。日ごとにパターンが替わる
// 21:00 からは、シャワーを浴びた人から着替える（21:30 には全員。2026-12-05 本人「シャワー浴びた後に部屋着」）
// 部屋着を見た印（図鑑）。app/zukan.ts とは読み込みが輪になるので、呼ぶ時に引く
bindWearSeen((id, p) => zukanSeeWear(id, p));
setNightWearResolver((id) => {
  const s = G.state;
  if (!s) return null;
  // 部屋着の決まり（シャワーを浴びた人から 21:00、21:30 には全員。奈落棟は着替えない）は core/nightCircle.ts の wearingNight
  return wearingNight(s, id as NpcId) ? s.day : null;
});
// 困りごとの間の顔（眼鏡が無い・寝不足・腰。core/lifeScenes.ts の conditionOf。2026-12-21：眼鏡が無いと言いながら眼鏡の絵だった）
const CONDITION_FACE: Record<string, string> = { glasses: 'noglasses', sleepy: 'sleepy', back: 'back' };
setConditionFaceResolver((id) => {
  const s = G.state;
  if (!s || !id.startsWith('npc_')) return null;
  const c = conditionOf(s, id as CharId);
  return c ? CONDITION_FACE[c.kind] ?? null : null;
});
// 個室だけの服（ロザリーの C）：主人公がその人の個室にいて、本人も自分の個室にいる時
setInOwnRoomResolver((id) => {
  const s = G.state;
  const a = s?.actors[id as NpcId];
  if (!s || !a) return false;
  const home = homeOf(s, id as NpcId);
  return a.pos.room === home && s.actors.hero.pos.room === home;
});

/**
 * 「時間を進める」の先が朝の番組（8:00）より後で、その朝の番組がまだなら、8:00 まで進めて止める。
 * 番組は強制なので飛ばさない。番組が終わったら resume で選んだ所まで続けて進める（app/tvshow.ts の afterShow）。止めた時は true
 */
function holdForShow(s: GameState, target: number, resume: () => void): boolean {
  const at = showHoldAt(s);
  if (at === null || target <= at) return holdForLate(s, target);
  afterShow(() => { if (G.state === s && freeEnd) resume(); });
  forwardTo(s, at);
  toast(t('hud.skipShow', { time: fmtClock(target) }), 'info', 3600);
  save();
  return true;
}
/** 終盤の1対1の場面（app/lateNights.ts）がこの先にある：その時刻で止めて始める（同じ場面で止まるのは1回だけ） */
function holdForLate(s: GameState, target: number): boolean {
  const at = lateSkipHold(s, target);
  if (at === null) return false;
  forwardTo(s, at);
  toast(t('lnt.hold', { time: fmtClock(at) }), 'info', 2400);
  save();
  return true;
}
/** 自由時間を、その時刻まで進める */
function forwardTo(s: GameState, at: number): void {
  const before = clockMinutes(s);
  const d = Math.min(Math.max(0, s.phaseLeft), Math.max(0, (at - before) * 1000));
  if (d > 0) {
    fastForward(s, d);
    s.phaseLeft -= d;
    clockEvents(s, before, clockMinutes(s), true);
  }
}

/** 控えへ戻して読み込み直す直前から、もう書かない（画面を離れる時の保存が、戻した控えを上書きするため） */
let frozen = false;
export const freezeSave = (): void => { frozen = true; };

export function save(): void {
  // 練習卓（ui/practice.ts）は大会の写しで遊ぶので、保存しない
  if (G.state && !frozen && !G.state.flags.practiceSandbox && !saveGame(G.state)) saveFailed();
}

export function phaseName(p: Phase): string {
  return t(`phase.${p}`);
}

/**
 * 他の参加者の個室の扉を叩く。部屋の主が中にいれば、入れてくれるかを相手が決める（信頼、先客、時刻による）。
 * 入れてもらえたら、その場で部屋へ入る。
 */
async function knockAt(d: DoorDef): Promise<void> {
  const s = G.state!;
  const owner = ownerOfRoom(s, d.to);
  if (!owner || owner === 'hero' || G.heroBusy) return;
  // 消灯後：夜の訪問（仲のいい人なら入れてくれる。app/life.ts）
  if (s.phase === 'curfew') {
    G.heroBusy = true;
    try { await nightKnock(owner as NpcId, d.to); } finally { G.heroBusy = false; }
    return;
  }
  const name = shortName(s, owner);
  G.heroBusy = true;
  try {
    Sound.knock();
    await new Promise((r) => setTimeout(r, 900));
    if (G.state !== s) return;
    const o = s.actors[owner];
    // 個室の場面（モニカの悲鳴など）の直後：部屋にはいるが、開けてくれない（app/drama.ts）
    if (o.pos.room === d.to && hushed(s, owner as NpcId)) { toast(t('knock.hush', { name }), 'info', 2800); return; }
    // 朝、まだ眠っている人（起きてくるか、返事がないか。app/morning.ts）
    if (await knockSleeper(owner as NpcId)) return;
    if (o.pos.room !== d.to) {
      toast(t('knock.away', { name }), 'info', 2600);
      return;
    }
    // 困りごとで部屋にこもっている人は、扉ごしに困りごとの場面（app/lifeScenes.ts）
    if (troubledNpc(s) === owner) {
      G.heroBusy = false;
      await troubleScene(owner as NpcId);
      return;
    }
    const v = visitVerdict(s, 'hero', owner as NpcId, rngOf(s));
    if (!v.accept || !addInvite(s, owner, 'hero')) {
      toast(t(`knock.no.${v.reason === 'ok' ? 'full' : v.reason}`, { name }), 'info', 3200);
      o.talkCd.hero = Math.max(o.talkCd.hero ?? 0, s.simTime + 4000);
      return;
    }
    toast(t('knock.yes', { name }), 'good', 2400);
    // 部屋の主は、客が帰るまで部屋にいる
    o.goal = { kind: 'goto', room: d.to, note: 'host:hero', until: s.simTime + INVITE_TIME };
    o.path = [];
    o.route = [];
  } finally {
    G.heroBusy = false;
  }
  if (G.state === s && canEnter(s, 'hero', d.to, d.lock)) G.interact({ kind: 'door', door: d }, true);
}

/** 個室を出る時の確認を済ませた（同じ扉の通過で二度聞かない） */
let leaveChecked = false;

/** 個室への誘いの文（人ごとの言葉。npc/smalltalk.ts） */
const inviteText = (npc: NpcId, name: string, own?: string): string => {
  const line = own ?? inviteLine(npc);
  return line ? t('inviteIn.say', { name, line: lineText(line) }) : t('inviteIn.text', { name });
};

/** 個室への誘いの窓。受けると、相手は自分の個室へ向かって待つ（own＝その場面だけの誘いの言葉） */
function askHeroIn(npc: NpcId, own?: string): void {
  const s = G.state!;
  Sound.se('notice');
  const name = shortName(s, npc);
  G.heroBusy = true;
  void choose(t('inviteIn.title', { name }), h('div', { class: 'col', style: 'gap:8px' }, peopleRow([{ id: npc, state: 'self', label: t('inviteIn.st') }, { id: 'hero' }], 'companion'), h('div', null, inviteText(npc, name, own))), [{ label: t('inviteIn.yes'), value: true, kind: 'primary' }, { label: t('inviteIn.no'), value: false }], { cancel: false, pauses: false }).then((ok) => {
    G.heroBusy = false;
    const a = s.actors[npc];
    if (!ok || !a.alive || !addInvite(s, npc, 'hero')) return;
    observeAttitude(s, npc, 4);
    s.flags[askedInKey(s, npc)] = true;
    // 同じ部屋で見ていた人の頭の上に一言（「〇〇と〇〇か」。npc/pairRemarks.ts）
    remarkPair(s, npc, 'hero', actorsIn(s, a.pos.room).map((x) => x.id), rngOf(s));
    a.goal = { kind: 'goto', room: homeOf(s, npc), note: 'host:hero', until: s.simTime + INVITE_TIME };
    a.path = [];
    a.route = [];
    setRouteTo(s, a, homeOf(s, npc));
    toast(t('inviteIn.go', { name }), 'info', 3600);
  });
}

/** 消灯前、恋人が主人公のいる所まで来て、自分の部屋へ誘う（core/lover.ts の loverCallDue。1 晩に 1 回） */
export function loverCallTick(): void {
  const s = G.state;
  if (!s || s.phase !== 'night' || !s.lover?.id || anyModal() || G.heroBusy || bigEventHold() || heroInWash(s)) return;
  const lv = loverCallDue(s, clockMinutes(s));
  if (!lv || circleDone(s, `visit:${lv}`) || nightCircleHolding() || dramaInviteToday(s, lv)) return;
  const room = s.actors.hero.pos.room;
  const a = s.actors[lv];
  // もう恋人の部屋にいるなら、誘うまでもない。ほかの人の個室にいる間は探しに来ない
  if (room === homeOf(s, lv) || (isPrivateRoom(room) && room !== homeOf(s, 'hero'))) return;
  if (a.pos.room !== room) {
    if (isPrivateRoom(room) || a.goal?.note === 'loverCall') return;
    a.goal = { kind: 'goto', room, note: 'loverCall', until: s.simTime + 60_000 };
    a.path = [];
    a.route = [];
    setRouteTo(s, a, room);
    return;
  }
  s.flags[loverCallKey(s)] = 1;
  askHeroIn(lv, loverPerson(lv)?.nightCall);
}

export function onBrainEvent(e: BrainEvent): void {
  const s = G.state!;
  if (e.type === 'approach' && e.other === 'hero') {
    if (anyModal() || G.heroBusy || bigEventHold() || heroInWash(s)) return;
    Sound.se('notice');
    // 部屋着の時間に招かれて入った個室：相手から切り出す話の代わりに、軽い話の場面（消灯前の個室の訪問。app/nightCircle.ts）。
    // 済んだ後は自分から切り出さない（「おやすみ」の後に話を始めない）。いつもの会話は、行動ボタンで話しかければできる
    if (s.phase === 'night' && s.actors.hero.pos.room === homeOf(s, e.npc) && (visitDue(s, e.npc as NpcId) || circleDone(s, `visit:${e.npc}`))) return;
    void G.ui.talkTo(e.npc, { event: e });
  } else if (e.type === 'invite') {
    if (anyModal() || G.heroBusy || bigEventHold() || heroInWash(s)) return;
    // 恋人は、夜は消灯前の誘い（loverCallTick）だけにする
    if (s.phase === 'night' && isLover(s, e.npc)) return;
    // その日「部屋に来て」のイベントがある人からは、ふつうの誘いを重ねない（core/drama.ts、2026-12-23 本人）
    if (dramaInviteToday(s, e.npc)) return;
    askHeroIn(e.npc);
  } else if (e.type === 'knock' && e.other === 'hero') {
    // 自分の個室にいる時に、誰かが訪ねてきた。入れるかどうかは自分で決める
    if (anyModal() || G.heroBusy || bigEventHold()) return;
    const npc = e.npc;
    const name = shortName(s, npc);
    Sound.knock();
    G.heroBusy = true;
    void choose(t('knockIn.title', { name }), t('knockIn.text', { name }), [{ label: t('knockIn.yes'), value: true, kind: 'primary' }, { label: t('knockIn.no'), value: false }], { cancel: false, pauses: false }).then((ok) => {
      G.heroBusy = false;
      const a = s.actors[npc];
      a.busyUntil = 0;
      if (!ok) {
        adjustRel(s, npc, 'hero', { like: -1 });
        return;
      }
      if (!a.alive || !addInvite(s, 'hero', npc)) return;
      observeAttitude(s, npc, 2);
      a.talkCd.hero = 0;
      a.goal = { kind: 'talk', target: 'hero', until: s.simTime + 60_000 };
    });
  } else if (e.type === 'knock') {
    // 廊下で、誰かが他の人の部屋を訪ねているのが聞こえる
    Sound.knock(0.45);
  } else if (e.type === 'sight' && e.other) {
    G.ui.hudLog(t('log.sawEnter', { a: shortName(s, e.npc), b: shortName(s, e.other) }));
  } else if (e.type === 'followEnd') {
    G.ui.hudLog(t('log.followEnd', { a: shortName(s, e.npc) }));
  } else if (e.type === 'talk' && e.other) {
    G.ui.hudLog(t('log.sawTalk', { a: shortName(s, e.npc), b: shortName(s, e.other) }));
  } else if (e.type === 'deal' && e.other) {
    G.ui.hudLog(t('log.sawDeal', { a: shortName(s, e.npc), b: shortName(s, e.other) }));
  } else if (e.type === 'gift' && e.other) {
    G.ui.hudLog(t('log.sawGift', { a: shortName(s, e.npc), b: shortName(s, e.other) }));
  } else if (e.type === 'found' && s.actors[e.npc].pos.room === s.actors.hero.pos.room) {
    G.ui.hudLog(t('log.sawSearch', { a: shortName(s, e.npc) }));
  }
}

/** 3F リビングとトイレ・シャワー（前室・男女の中）は同じ曲を続けて鳴らす（本人の指示 2026-11-30） */
const LIVING_ROOM_BGM = /^(dining|toilet_(vestibule|male|female)|shower_(vestibule|male|female))$/;
/** 最後に BGM を合わせた時の主人公の部屋（扉を通らずに移った時も曲を合わせるため） */
let bgmRoom = '';

/** クラウン・マッチの曲（競技ごとの曲があればそれ。BGM 一覧 10） */
export function mainBgm(id: string): BgmId {
  const k = `match_${id}` as BgmId;
  return BGM[k]?.file ? k : 'match_main';
}

/** 場所に応じたフィールド BGM */
export function setFieldBgm(): void {
  const s = G.state;
  if (!s) return;
  const room = ROOMS[s.actors.hero.pos.room];
  bgmRoom = room.id;
  // オープニングの到着（玄関からゲームホールへ歩く間）は、到着の朝の曲のまま
  if (G.arrival) return;
  let id: BgmId = 'living';
  if (room.area === 'secret') id = 'hidden';
  // 奈落棟：朝・夕と夜で曲を分ける（2026-12-11）
  else if (room.area === 'prison') id = s.phase === 'night' || s.phase === 'curfew' ? 'prison_night' : 'prison';
  else if (s.phase === 'main') id = mainBgm(mainMatchId(s, s.day));
  else if (s.phase === 'strategy' || s.phase === 'rules') id = 'rules';
  else if (s.phase === 'gather') id = 'gather';
  else if (s.phase === 'curfew') id = 'night';
  // 負けて奈落棟へ歩いて行く間（ゲームホールから奈落棟に着くまで）
  else if (s.phase === 'house' && s.actors.hero.house === 'prison') id = 'to_prison';
  // 朝の曲は 9:00 の自由時間までだけ（起きて朝食を取るまで）。その後は部屋ごとの曲にする（2026-12-05、朝は 5 時間どの部屋も同じ曲だった）
  else if (s.phase === 'morning' && clockMinutes(s) < CLOCK.free) id = s.day % 2 === 0 ? 'morning2' : 'morning';
  // 夜のリビング（部屋着の時間 21:00〜24:00、生活棟の食堂・トイレ・シャワー。2026-12-11）
  else if (s.phase === 'night' && clockMinutes(s) >= CLOCK.nightwear && s.actors.hero.house === 'living' && LIVING_ROOM_BGM.test(room.id)) id = 'night_living';
  else if (LIVING_ROOM_BGM.test(room.id)) id = 'living_room';
  else if (isPrivateRoom(room.id) && !isCell(room.id)) id = 'room';
  else if (room.id === 'living_hallway') id = 'corridor';
  else if (room.id === 'talk_room') id = 'talk_room';
  // 書斎（2026-12-19 本人：ルール説明と同じ曲で場所に合っていなかった）
  else if (room.id === 'study') id = 'study';
  else if (room.id === 'entrance_side') id = 'entrance_hall';
  else if (room.id.endsWith('lounge')) id = 'lounge';
  else if (room.area === 'common' || room.area === 'ground') id = 'common';
  // 部屋を移る時は、少し長めに重ねて切り替える
  Sound.bgm(id, 1500);
}

// ---------------- 時計 ----------------

/** 予定の時刻をまたいだ時の通知。同じ通知を 2 度出さない（セーブからの再開でも同じ） */
function clockEvents(s: GameState, before: number, after: number, silent = false): void {
  for (const e of crossed(s.day, before, after, s.flags)) {
    s.flags[e.key] = true;
    if (silent) continue;
    // 自分に関係のない予定は知らせない（奈落棟にいる間の食事など）
    const inPrison = s.actors.hero.house === 'prison';
    if (inPrison && ['dinner', 'bath', 'breakfast'].includes(e.item.key)) continue;
    if (e.item.key === 'prison' && s.actors.hero.house !== 'prison' && e.notice) continue;
    if (e.notice) {
      Sound.se('tick');
      toast(t('clock.notice', { what: t(`sched.${e.item.key}`), n: e.notice }), 'info', 3600);
    } else if (!e.item.hard && t(`sched.at.${e.item.key}`) !== `sched.at.${e.item.key}`) {
      toast(`${fmtClock(e.item.at)}　${t(`sched.at.${e.item.key}`)}`, 'info', 3600);
    }
  }
}

// ---------------- 調査 ----------------


async function inspect(id: string, text: string, event?: string): Promise<void> {
  const s = G.state!;
  const hero = s.actors.hero;
  Sound.se('page');
  if (event === 'board') {
    await G.ui.boardScreen();
    // 掲示台の過去の記録（v05 の I04）。裏ルートの条件にはしない
    if (s.day >= 4 && freeEnd) { await story('I04'); s.flags.v04_board_record = true; }
    return;
  }
  // 作戦時間の相談室の入口（仮素材：大会競技場の左右の壁の入口）
  if (event?.startsWith('consult_')) {
    if (G.hall?.hooks.room) await G.hall.hooks.room(event.slice(8));
    else await G.ui.strategyRoom(event.slice(8));
    return;
  }
  // クラウン・クエストの会場の物（A の家具・金庫、C の天秤・ガラスの台。ui/games/questhall.ts）
  if (event?.startsWith('quest_')) {
    if (G.hall?.hooks.inspect) await G.hall.hooks.inspect(event);
    return;
  }
  // 受付室の受付台（world/reception.ts）
  if (event === 'reception_desk') {
    await receptionDesk();
    return;
  }
  // 競技中の会場の時間：ホールのスクリーンで、競技の操作画面（相場や盤面）を開く
  // クラウン・ハイスト（試作）：ホールの模型卓・操作卓から盤面（行動の選択）を開く
  if (event === 'hs_board') {
    if (G.hall) await G.hall.screen();
    return;
  }
  if (event === 'arena_screen' && G.hall) {
    await G.hall.screen();
    return;
  }
  // トイレ・シャワーの個室（world/toilet.ts）：空いていれば扉の前に立って入り、閉めて施錠する。使用中なら入れない（任意の生活行動）
  if (event?.startsWith('toilet_cubicle_') || event?.startsWith('shower_cubicle_')) {
    const room = hero.pos.room;
    const c = cubiclesOf(room).find((x) => x.id === event!.slice(event!.indexOf('_') + 1));
    if (!c) return;
    // 異性用の部屋で、ノックの台詞のある人が中にいる：行動ボタンは「ノック」で、押すと個室の出来事（app/life.ts、2026-12-06 本人）
    const kw = cubicleKnockWho(room, c.id);
    if (kw) { await knockScene(kw, room); return; }
    if (cubicleUse(s, room, c.id)) {
      Sound.se('locked');
      await G.ui.showInspect(lineText(OCCUPIED_TEXT));
      return;
    }
    // 扉の前のマスの隣から調べた時は、扉の前へ寄せてから（椅子に座る時と同じ）
    const occ = actorsIn(s, room).some((x) => x.id !== 'hero' && x.pos.x === c.front.x && x.pos.y === c.front.y);
    if (occ) return;
    // 奈落棟のシャワーの個室：やわらかい石鹸（app/escape.ts）
    if (event.startsWith('shower_cubicle_')) await escSoap(room);
    hero.pos = { ...hero.pos, x: c.front.x, y: c.front.y, dir: 'up' };
    hero.path = [];
    hero.step = undefined;
    reserveCubicle(s, 'hero', room, c.id, true);
    return;
  }
  // ゲームホールの鉄格子の門（world/hallgate.ts）：閉じている時は、入れない理由（立入制限・消灯）を出す
  if (event === 'hall_gate') {
    const m = hallGateMode(s);
    await G.ui.showInspect(m === 'open' ? t('hall.gateOpen') : m === 'closed' ? denyReason(s, 'prison_cells') : t('hall.gateMoving'));
    return;
  }
  // 配膳台：一緒に食べる人を選んで誘う（勝手に人を集めない。2026-11-30 本人の指摘）。朝の部・夜の部で 1 回ずつ。
  // 説明の文は一覧の上に出すので、先に文の窓は開かない
  if ((event === 'dining_meal' || event === 'prison_meal') && freeEnd && s.phase !== 'curfew') {
    if (!canHaveMeal(s)) { await G.ui.showInspect(t('mealp.done')); return; }
    const pick = await mealPicker(s);
    if (pick) {
      await eatMeal(pick);
      // 奈落棟の夕食：大画面でバターナイフをポケットへ（app/escape.ts）
      if (event === 'prison_meal' && s.phase === 'night') await escDinner();
    }
    return;
  }
  // リビングのモニター：奈落マッチのある日は、開催前・開催中（生活棟側の 18:00〜19:00）・終了後をスクリーンの中に映す（別の窓は開かない）
  if (event === 'living_monitor') {
    await G.ui.showInspect(t(freeEnd && broadcastShowing() ? 'bc.monitorLive' : 'bc.monitorIdle'));
    return;
  }
  // 冷蔵庫（リビングの飲料台）：品を選んで、ここで食べるか持っていく（app/life.ts）
  if (event === 'fridge') { await openFridge(); return; }
  if (event === 'wagon' || event === 'canteen') { await openShop(event); return; }
  // 奈落棟の脱獄（app/escape.ts・story/escape.ts、2026-12-21 本人の案）：排水溝・詰所の扉・ろうそく・布・房の奥の壁・格子・抜け道の部屋
  if (event && (event === 'drain_look' || event.startsWith('esc_')) && await escInspect(event)) return;
  // 共同牢の食卓の嘘つきダイス・運動の一角の腕立て勝負（ui/subhub.ts）：自由時間だけ。消灯後は眺めるだけ
  if (event === 'prison_dice' || event === 'prison_pushup') {
    if (freeEnd && s.phase !== 'curfew') await (event === 'prison_dice' ? diceTableScreen() : pushupScreen());
    else await G.ui.showInspect(lineText(text));
    return;
  }
  // 水漏れの夜：敷いてもらった布団と、水びたしの自分の寝台（app/leakNight.ts）
  if (event === 'leak_futon') { if (await leakFuton()) await nightVisitTalk(); return; }
  if (event === 'rest_bed' && leakActive(s) && ownerOfRoom(s, hero.pos.room) === 'hero') { await G.ui.showInspect(t('leak.bed')); return; }
  // 個室の荷物・机・寝台・クローゼット（人の部屋の物と、自分の着替え。app/roomLook.ts）
  if (await inspectBedroom(id)) return;
  // 寝台と机の出来事は、自分に割り当てられた個室でだけ起きる（他人の部屋では眺めるだけ）
  if ((event === 'rest_bed' || event === 'desk_map') && ownerOfRoom(s, hero.pos.room) !== 'hero' && !(id === 'cell_bed' && cellOf(s, 'hero')?.room === hero.pos.room)) event = undefined;
  await G.ui.showInspect(lineText(text));
  if (!hero.searched.includes(id)) hero.searched.push(id);
  const clue = activeClue(s.flags, event);
  if (clue && !(clue.fromDay && s.day < clue.fromDay) && !(clue.nightOnly && s.phase !== 'night')) {
    if (!s.infos[clue.id]) addInfo(s, { id: clue.id, kind: 'clue', text: clue.text, truth: true, about: [], source: 'world', value: clue.value, tags: clue.tags });
    if (learn(s, 'hero', clue.id, 'self', 1)) {
      fxPop('discovery', t('fx.discovery'));
      toast(t('toast.noted'), 'good');
      Sound.se('bookOpen');
    }
  }
  // 裏ルート（入口の謎、裏ゲーム、昇降機、資料、結末の選択）
  if (event && freeEnd && s.phase !== 'curfew' && await hiddenInspect(event)) return;
  // 奈落棟の自分の房（1 番）のふとん：初めて調べた時は針金が見つかる（app/escape.ts）
  if (event === 'rest_bed' && id === 'cell_bed' && await escBed()) return;
  if (event === 'rest_bed' && freeEnd) {
    const sleep = s.phase === 'curfew';
    // 眠る時はアラームの時刻を選ぶ（app/morning.ts）
    const ok = sleep ? await chooseAlarm() : await confirmDialog(t(sleep ? 'sleep.title' : 'rest.title'), sleep ? t('sleep.text') : t('rest.text', { time: fmtClock(clockMinutes(s) + s.phaseLeft / 1000) }), { ok: t(sleep ? 'sleep.ok' : 'rest.ok'), cancel: t('common.cancel') });
    if (ok) {
      await fade(true);
      G.skipFree();
      await fade(false);
    }
  } else if (event === 'sub_games' && freeEnd) {
    await subGamesScreen();

  } else if (event === 'shop') {
    toast(t('toast.notYet'), 'info');
  }
}

/**
 * 受付台を調べた：休止中なら理由。誰かが受付中・待っている人がいれば左の待機列へ（3 枠が埋まっていれば並ばない）。
 * 自分の番なら受付（いまある機能だけ：大会の掲示を見る）。未設計のお題選択・交換は足さない（docs/meeting.md）
 */
async function receptionDesk(): Promise<void> {
  const s = G.state!;
  const hero = s.actors.hero;
  // 競技が受付台を自分の画面にしている時（クラウン・ゲートの門を選ぶ大画面）：列に並ばず、すぐ開く
  const direct = G.hall?.hooks.reception;
  if (direct) { hero.path = []; hero.pos.dir = 'up'; await direct(); return; }
  if (receptionStatus(s) === 'closed') { await G.ui.showInspect(t('rcp.closed')); return; }
  // 誰も受付中でなく、受付室の中で先に待っている人もいなければ、立っている場所に関係なくすぐ受け付ける
  // （本人の指摘 2026-12-02：受付に誰もいないのに「待機列の 1 番目でお待ちください」と言われた。受付台の真ん中の 1 マス以外から調べると並ばされていた）
  if (!serveHeroNow(s)) {
    const i = queueIndex(s, 'hero');
    if (i >= 0) { await G.ui.showInspect(t('rcp.waiting', { n: i + 1 })); return; }
    const r = reserveQueue(s, 'hero');
    if (r === 'closed') { await G.ui.showInspect(t('rcp.closed')); return; }
    if (r === 'full') { await G.ui.showInspect(t('rcp.full')); return; }
    // 自分の待機枠へ歩く（スティックを倒すとやめて自分で歩ける）
    const q = QUEUE_TILES[r];
    if (q) setPathTo(s, hero, q.x, q.y);
    await G.ui.showInspect(t('rcp.queued', { n: r + 1 }));
    return;
  }
  if (hero.pos.x !== SERVICE_TILE.x || hero.pos.y !== SERVICE_TILE.y) setPathTo(s, hero, SERVICE_TILE.x, SERVICE_TILE.y);
  hero.pos.dir = 'up';
  // 競技の会場の時間：管理人の窓口（その競技が売るもの）
  const desk = G.hall?.hooks.desk;
  if (desk) {
    try { await openDesk(desk, () => hero.pieces); } finally { finishHeroService(s); G.ui.hudUpdate(); }
    return;
  }
  const pick = await choose<'board' | 'bye'>(t('rcp.title'), t('rcp.hello'), [
    { label: t('rcp.board'), value: 'board', kind: 'primary' },
    { label: t('rcp.bye'), value: 'bye' },
  ], { cancel: 'bye' });
  if (pick === 'board') await G.ui.boardScreen();
  finishHeroService(s);
}

/** 受付の知らせ（順番が来た・順番を外れた・休止になった） */
function receptionNotices(): void {
  for (const e of drainReceptionEvents()) {
    if (e.type === 'heroTurn') { Sound.se('tick'); toast(t('rcp.turn'), 'info', 2600); }
    else if (e.type === 'heroMissed') toast(t('rcp.missed'), 'info', 2600);
    else toast(t('rcp.closedNow'), 'info', 2600);
  }
}

/** 速報を見る：リビングのモニターの前へ行く（速報はスクリーンの中に映っている） */
const MONITOR_SPOT = { x: 35, y: 8 };
async function goWatch(): Promise<void> {
  const s = G.state!;
  if (s.actors.hero.pos.room !== 'dining') await G.warpHero('dining');
  placeIn(s, 'hero', 'dining', MONITOR_SPOT);
  s.actors.hero.pos.dir = 'up';
  s.actors.hero.path = [];
}

// ---------------- 物語 ----------------

function fill(text: string, vars: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? `{${k}}`);
}

/** イベントを 1 度だけ再生する（必須イベントは時計停止） */
async function story(id: string, vars: Record<string, string> = {}, repeat = false, bg?: string): Promise<void> {
  const s = G.state!;
  const ev = STORY[id];
  if (!ev) return;
  const key = repeat ? `${id}@${s.day}` : id;
  if (s.seen.includes(key)) return;
  s.seen.push(key);
  save();
  const v = { player: s.hero.name, ...vars };
  // announce：進行役の声（announcer.json のキー）を、その行の声として鳴らす（声の文と字幕は同じ。名前が入る行は声なし）
  await G.ui.playStory(ev.lines.map((l, i) => ({ speaker: fill(l.speaker, v), text: noted(fill(storyText(ev.id, i, l.text), v), l.text), voice: (l as { announce?: string }).announce ? announceClip((l as { announce?: string }).announce!) ?? undefined : undefined })), { bg });
}

// ---------------- フェーズ ----------------

function enter(phase: Phase): void {
  const s = G.state!;
  s.phase = phase;
  s.phaseLeft = 0;
  delete s.flags.phaseKey;
  sceneFresh = true;
  save();
}
/** 今の場面に入ったばかりか（場面の途中の状態を「始め」として控えない） */
let sceneFresh = false;

/** 場面の始めの状態を控える（save/save.ts の saveCheckpoint。「この場面の始めから」と、開けなくなったセーブの戻り先） */
function keepScene(s: GameState): void {
  if (!sceneFresh) return;
  sceneFresh = false;
  if (!s.flags.practiceSandbox && s.phase !== 'ending') saveCheckpoint(s);
}

/** フェーズの初期化を 1 度だけ行う（セーブからの再開時は繰り返さない） */
function first(): boolean {
  const s = G.state!;
  const key = `${s.day}:${s.phase}`;
  if (s.flags.phaseKey === key) return false;
  s.flags.phaseKey = key;
  return true;
}

function freePhase(): Promise<void> {
  const s = G.state!;
  G.fieldVisible = true;
  G.fieldActive = true;
  clampPhaseLeft(s);
  G.ui.hudShow(true);
  G.ui.hudUpdate();
  setFieldBgm();
  save();
  return new Promise((res) => {
    freeEnd = () => {
      freeEnd = null;
      // 締切の直前に同行していた仲間は、集合の時に一緒に会場へ向かう
      lastCompanions = followersOf(s, 'hero').map((a) => a.id);
      // 締切：同行と招待を解く（成立済みの取引は残る）
      clearSocial(s);
      G.fieldActive = false;
      s.actors.hero.path = [];
      res();
    };
    // 裏ゲームの途中で閉じていたら、続きから
    void resumeHiddenRun();
  });
}

/** 自由時間。自分で選んだ結末（脱出者など）が決まっていたら、そこで物語を閉じて true */
async function freeOrEnd(): Promise<boolean> {
  await freePhase();
  const s = G.state!;
  if (!s.flags.endingChoice) return false;
  await finish(String(s.flags.endingChoice));
  return true;
}

function showField(v: boolean): void {
  G.fieldVisible = v;
  G.fieldActive = false;
  G.ui.hudShow(false);
}

async function banner(text: string): Promise<void> {
  Sound.se('gong');
  await alertDialog(text, '', t('common.next'), true);
}

/**
 * DAY1 試作：アセンブルパズル（core/day1proto.ts）。説明 → 3 ラウンド → 最終順位の発表。
 * 途中で閉じても、保存したテストの試合から続ける。最終順位は大会中の同点時の優先順位として保存する。
 */
async function runAssembly(): Promise<void> {
  const s = G.state!;
  showField(false);
  Sound.bgm('match_main');
  if (!s.flags.asmRulesSeen) {
    // ホールで進行役の短い案内 → スクリーンに注目 → 拡大した説明画面（本人の指摘 2026-11-29）
    const inHall = s.actors.hero.pos.room === 'main_arena';
    if (inHall) { showField(true); await asmBriefing(); releaseZoom(); }
    await G.ui.rulesScreen('asm', { prison: false });
    if (inHall) await asmBriefingEnd();
    s.flags.asmRulesSeen = true;
    save();
  }
  const slot = assemblySlot(s);
  save();
  await G.ui.playMatch(slot);
  const order = finishAssembly(s);
  asmScreenOff();
  // パズルの後は、クラウン・マッチまでゲームホールで待機（本人の決定 2026-12-03、core/hallwait.ts）。発表の途中で閉じても待機から続ける
  if (s.day === 1) s.flags.hallWait = s.day;
  save();
  // 最終順位は、パズルの画面の中で全員の一覧として発表する（ui/games/asm.ts の asmFinale と、その後の表）。同じ順位の一覧が 3 枚続いていたので、ここの 1 枚は外した（2026-12-25）
  Sound.se('gong');
  // アセンブルパズルで 1 位：初回ロックの参加者の解放（core/castUnlock.ts、2026-12-16）
  if (order[0] === 'hero') unlockCastBy('puzzle1');
  showField(true);
  setFieldBgm();
}

/** 点ではない数で競うメイン：サバイバルは生き延びたステージ、パークは客の人数 */
const scoreUnit = (id: string): string | undefined => (id === 'ls' ? 'rank.stages' : id === 'park' ? 'rank.people' : undefined);

async function playAndRank(slot: MatchSlot): Promise<{ ranking: CharId[]; scores: Partial<Record<CharId, number>>; notes: string[] }> {
  const s = G.state!;
  const engine = engineOf(slot.id);
  if (slot.players.includes('hero')) await G.ui.playMatch(slot);
  else runToEnd(s, slot);
  const notes: string[] = [];
  // 同点：競技の主得点 → 既存の副得点（ここまでが engine.ranking）→ アセンブルパズルの優先順位（使える競技だけ）→ 今までの決定戦
  const prio = splitByPriority(s, slot.id, slot.kind, engine.ranking(slot.state));
  const scores = engine.scores(slot.state);
  const prioSplits = PRIO_INSIDE.includes(slot.id) && usesTiePriority(s, slot.id, slot.kind) ? innerSplits(engine, slot.state as { priority?: CharId[] }) : prio.splits;
  for (const g of prioSplits) notes.push(t('tie.priority', { order: g.map((p) => shortName(s, p)).join(' ＞ ') }));
  const ranking = await resolveTies(s, prio.groups, (tb) => G.ui.playMatch(tb), (e) => {
    const names = e.players.map((p) => shortName(s, p)).join(t('eng.listSep'));
    notes.push(e.lottery ? t('tie.lottery', { names }) : t('tie.resolved', { names, order: e.result.map((p) => shortName(s, p)).join(' ＞ ') }));
  });
  return { ranking, scores, notes };
}

/** プレイヤーが支払う側の成功報酬：支払うか、踏み倒すか（踏み倒せば相手に記録される） */
async function settleHeroPayments(): Promise<void> {
  const s = G.state!;
  for (const d of s.deals) {
    if (d.status !== 'active' || d.kind !== 'plan' || d.from !== 'hero' || d.paidLater !== false) continue;
    const can = s.actors.hero.pieces >= d.payOnSuccess;
    const pay = can && (await choose(t('pay.title'), t('pay.text', { name: nameOf(s, d.to), n: d.payOnSuccess, plan: d.plan?.label ?? '' }), [
      { label: t('pay.yes', { n: d.payOnSuccess }), value: true, kind: 'primary' },
      { label: t('pay.no'), value: false, kind: 'danger' },
    ]));
    if (pay && transfer(s, 'hero', d.to, d.payOnSuccess, '成功報酬')) {
      d.paidLater = true;
      d.status = 'fulfilled';
      Sound.se('coins');
    } else {
      d.status = 'broken';
      recordBetrayal(s, 'hero', d.to, [d.to], `${nameOf(s, 'hero')}は約束の成功報酬${d.payOnSuccess}メダルを支払わなかった。`, 1, 'nonpayment');
      if (!can) toast(t('pay.cannot'), 'bad');
    }
  }
}

async function finish(endingId: string): Promise<void> {
  const s = G.state!;
  // 優勝・負けの結末は、相方（恋人・真同盟）と優勝者で種類が決まる（core/ending.ts）
  const plan = isStoryEnding(endingId) ? planFromId(s, endingId) : null;
  // 謎を両方解いた端末で優勝した時は、授賞の後に「優勝の夜」が続く（app/trueNight.ts）
  if (plan?.winner === 'hero' && trueReady(G.meta, endingId)) { await startTrueNight(s); return; }
  if (plan) { endingId = plan.id; markEnding(G.meta, endingMark(plan)); }
  s.ending = endingId;
  s.phase = 'ending';
  // 見た結末と、難易度ごとの優勝の回数（2 周目の参加者の解放の条件。core/records.ts）
  recordEnding(G.meta, s, endingId);
  save();
  saveMeta(G.meta);
  showField(false);
  // 優勝・負けの結末の曲は場面ごとに ui/ending.ts が替える。裏ルートの結末は 1 枚の画面なので 1 曲だけ
  if (!plan) Sound.bgm('end_future');
  // 優勝した難易度の 2 周目の人の解放は、読み込み直してタイトルが出る時に知らせる（main.ts の boot）
  await G.ui.endingScreen(endingId);
}

/** 1 日の流れを、現在のフェーズから終局まで進める */
export async function runGame(): Promise<void> {
  if (running) return;
  running = true;
  try {
    // v11：競技のルールが全面的に変わった。旧版のセーブで競技が進行中なら、その競技の開始前へ戻す（報酬や支払いは競技後なので重複しない）
    const s0 = G.state;
    if (s0 && s0.flags.rules !== 'v11') {
      const had = !!s0.match;
      s0.match = null;
      s0.flags.rules = 'v11';
      if (had) await alertDialog(t('v11.title'), t('v11.text'), t('common.next'));
    }
    // 場面に入ってすぐ（まだ何も始めていない所）で閉じていたセーブも、始めの状態として控える
    sceneFresh = !!s0 && !s0.match && !s0.gather && s0.flags.phaseKey !== `${s0.day}:${s0.phase}`;
    for (;;) {
      const s = G.state;
      if (!s) break;
      // 優勝の夜（トゥルーエンドの道）の途中で閉じていた時は、その段から
      if (trueStep(s)) { await runTrueNight(s); break; }
      if (s.phase !== 'prologue' && s.phase !== 'morning' && s.phase !== 'ending' && !dayPlayable(s.day)) {
        showField(false);
        await alertDialog(t('wip.title'), t('wip.text', { day: s.day }), t('common.toTitle'));
        break;
      }
      // 上限に着いたセーブを「つづきから」開いた時は、夜の館に戻さず同じ画面だけ出す
      if (s.phase === 'curfew' && s.flags.playLimitReached === s.day && stopsAfter(s.day)) {
        showField(false);
        await fade(false);
        await G.ui.playLimitScreen(s.day);
        break;
      }
      if (s.phase === 'ending') {
        showField(false);
        // 記録を書く前に閉じていた時・優勝の回数を数える前の版で終えた大会は、ここで数える
        if (recordEnding(G.meta, s, s.ending ?? 'E_BAD')) { save(); saveMeta(G.meta); }
        if (await G.ui.endingScreen(s.ending ?? 'E_BAD') === 'again') await backToChoice(s);
        break;
      }
      if (s.flags.endingChoice) {
        // 結末を選んだ直後に閉じていた時
        await finish(String(s.flags.endingChoice));
        break;
      }
      keepScene(s);
      let cont: boolean;
      try {
        cont = await step(s);
      } catch (e) {
        // 止まったまま何も出ないことがないよう、読み込み直し・場面の始め・タイトルを選べるようにする（app/recover.ts）
        await crashed(s, e);
        break;
      }
      if (!cont) break;
    }
  } finally {
    running = false;
    freeEnd = null;
    showField(false);
    void fade(false);
    G.state = null;
    G.onExit?.();
  }
}

const dd = (n: number) => String(n).padStart(2, '0');
/** 朝の見回りと盗みの気づきの結果（暗転が明けてから見せる） */
let escNews: EscMorning | null = null;

async function step(s: GameState): Promise<boolean> {
  // 受付台の有無は保存した印に合わせる（競技の途中で閉じて再開した時、別の大会を開いた時）
  setReceptionCounter(!s.flags.rcpNoCounter);
  switch (s.phase) {
    case 'prologue': {
      showField(false);
      // オープニング（2026-12-03 本人 OK、2026-12-10 主人公だけに）：主人公の夜 → 到着の朝 → 玄関から歩いてゲームホールへ。
      // 2 回目以降（前に見た端末）は、見るか飛ばすかを選べる。最初に「飛ばす」を選んだ時だけ、玄関から歩く所も飛ばす
      let arrived = false;
      if (!s.flags.openingDone) {
        // オープニングと玄関の歩きの間に落としても、登録した名前と難易度は残す（「つづきから」でオープニングの始めへ）
        save();
        const watch = !G.meta.openingSeen || await choose(t('opening.again'), '', [{ label: t('opening.watch'), value: true, kind: 'secondary' as const }, { label: t('opening.skip'), value: false }], {});
        if (watch) {
          const r = await G.ui.opening();
          if (r.motive) s.flags.heroMotive = r.motive;
          if (r.job) s.flags.heroJob = r.job;
          // 玄関の扉を開けて入り、玄関ホールから自分で歩いてゲームホールへ（パッドと「調べる」の練習を兼ねる。2026-12-10 本人）。
          // 物語の場面を途中で飛ばしても、ここは飛ばさない。暗転したまま開会式へ（開会式の画面を出してから明ける）
          await runArrival(); arrived = true;
          showField(false);
          if (!G.meta.openingSeen) { G.meta.openingSeen = true; saveMeta(G.meta); }
        }
        // 職業はオープニングを飛ばしても選ぶ（会話イベントの台詞が変わる。2026-12-04 本人）
        if (!heroJob(s)) s.flags.heroJob = await (await import('../ui/opening')).chooseHeroJob(true);
        applyJobStart(s);
        s.flags.openingDone = true;
        save();
      }
      // 開会式（v11）：中央ホールに 12 人が集まり、進行役が大会の仕組みを段階的に説明する。時計は式が終わってから動き出す
      // 開会式の曲（説明の声の間は自動で音量が下がる。式の終わりにフェードアウトする）
      Sound.bgm('opening', 1200);
      const ceremony = G.ui.ceremony({ skippable: true });
      if (arrived) void fade(false, 500);
      await ceremony;
      if (!G.meta.ceremonySeen) { G.meta.ceremonySeen = true; saveMeta(G.meta); }
      await G.ui.handout();
      enter('morning');
      return true;
    }
    case 'morning': {
      // 2 日目以降：完全版の解放と、実装済みの範囲を確認する
      // 本編は全日程が無料（2026-12-04 本人：無料＋広告）。実装済みの範囲だけ確認する
      if (!dayPlayable(s.day)) {
        showField(false);
        await fade(false);
      }
      if (!dayPlayable(s.day)) {
        showField(false);
        await alertDialog(t('wip.title'), t('wip.text', { day: s.day }), t('common.toTitle'));
        return false;
      }
      if (first()) {
        // 奈落棟の脱獄：朝の見回り（穴）と、盗まれた人の気づき。昨夜の奈落棟の人は、朝もまだ奈落棟の割り当て（story/escape.ts）
        escNews = escapeMorning(s, rngOf(s), aliveIds(s).filter((id) => s.actors[id].house === 'prison'));
        startMorning(s);
        // DAY 1 は開会式の直後。全員が自己紹介の集合場所に集まる（そこから輪の位置へ歩く）
        if (s.day === 1) gatherAt(s, INTRO.venue.room);
        // 起きる時刻はアラームしだい（1 日目は開会式があるので 7:00。app/morning.ts）
        s.phaseLeft = morningLeft(s.day > 1 ? heroWake(s) : undefined);
        log(s, t('log.morning', { day: s.day }), 'day');
      }
      // 水漏れの夜の翌朝：泊めてもらった部屋で目を覚ましてから、自分の部屋へ（app/leakNight.ts）
      if (leakWakeDue()) { showField(false); await fade(false); await leakWake(); await fade(true); }
      showField(true);
      await fade(false);
      if (escNews) { const r = escNews; escNews = null; await escMorningScene(r); }
      // DAY 1：参加者の自己紹介。終わるまで時計は止まり、終わると各自が施設へ歩き出して自由時間になる
      if (s.day === 1 && !s.flags.introDone) {
        await G.ui.introduction({ stay: isProto(s) });
        if (!s.seen.includes('S01A')) s.seen.push('S01A');
      }
      // DAY1 試作：自己紹介の後、アセンブルの順位決定テスト（個人 3 ラウンド）→ 最終順位の発表 → 交流の自由時間
      if (s.day === 1 && isProto(s) && !s.assembly?.done) await runAssembly();
      // パズルの後：場面を切り替えて全員ゲームホールに。11:30〜12:00 はホールから出られない（core/hallwait.ts）
      if (hallWaiting(s) && !s.flags.hallWaitPlaced) await beginHallWait();
      // 開会式の後の「思い思いの方向へ歩き出していく」は、待機（ホールから出ない）と食い違うので流さない
      if (hallWaiting(s) && !s.seen.includes('S01A')) s.seen.push('S01A');
      await story(`S${dd(s.day)}A`);
      // 起きた時刻と、脱落の翌朝の空いた部屋（app/morning.ts、app/lifeLate.ts）
      if (!s.seen.includes(`wake@${s.day}`)) { s.seen.push(`wake@${s.day}`); wakeToast(); await missScene(); await dealMorningScene(); await flowMorning(); }
      const closeWait = hallWaiting(s) ? openWaitPanel(() => freeEnd?.()) : null;
      const ended = await freeOrEnd();
      closeWait?.();
      if (hallWaiting(s)) { delete s.flags.hallWait; delete s.flags.hallWaitPlaced; }
      if (ended) return false;
      // 決勝の朝：帰ってきた人たちとの再会は、見ないまま会場へ向かわせない（app/lateVolume.ts）
      if (isFinalDay(s.day)) await reunionClose();
      enter('gather');
      return true;
    }
    case 'gather':
    case 'gatherPrison': {
      // 集合移動（本人の依頼 2026-11-28）：集合案内の後、全員が今いる場所から会場へ歩く。時計と競技の制限時間は止まったまま
      const prison = s.phase === 'gatherPrison';
      const pid = prisonMatchId(s, s.day);
      const ids = prison ? aliveIds(s).filter((p) => s.actors[p].house === 'prison') : aliveIds(s);
      if (prison && (!pid || ids.length < 2)) { enter('prison'); return true; }
      // DAY1 は待機から続けて来るので、もう全員がゲームホールにいる。集合の案内と移動の時間（最大 1 分半、着いたまま待つだけだった）は出さず、並び直して競技の紹介へ（2026-12-25 通しの確認）
      if (!prison && s.day === 1 && !s.gather && ids.every((p) => s.actors[p].pos.room === 'main_arena')) {
        switchPledges(s);
        await fade(true, 300);
        clearSocial(s);
        for (const p of ids) s.actors[p].bubble = undefined;
        gatherAt(s, 'main_arena');
        s.flags[`gathered:${s.day}:main`] = true;
        enter('rules');
        return true;
      }
      if (!s.gather || s.gather.day !== s.day || s.gather.kind !== (prison ? 'prison' : 'main') || s.gather.done) {
        s.gather = newGather(s, prison ? 'prison' : 'main', prison ? 'prison_arena' : 'main_arena', ids, lastCompanions);
        lastCompanions = [];
      }
      const g = s.gather;
      // クラウン・マッチの集合の時：「次は協力しよう」の約束をした人が、もっと強い相手に乗り換えることがある（core/ripple.ts）。
      // 主人公が乗り換えられた時は、集合の時に見えるので手帳に残る（言い訳は結果発表の後）
      // 見えるのは会場に着いてから（出発の時に出すと、目の前にいる人が別の棟の人と話していた事になる。12-25 通し）
      if (!prison && !heroGoes(g)) switchPledges(s);
      if (heroGoes(g)) {
        showField(true);
        setFieldBgm();
        await fade(false);
        if (!prison && isFinalDay(s.day)) void announce('final');
        await runGather(g);
        if (!prison) switchPledges(s);
        // 合流の時間：生活棟と奈落棟の人が顔を合わせて話せる（app/merge.ts。本人の案 2026-11-30）
        // 集合期限・移動の省略で会場へ移った時は暗転したまま来る：明けてから合流の時間を始める（明けずに真っ暗のまま話す画面になっていた。2026-12-21）
        if (!prison && mergeWanted(isFinalDay(s.day))) { await fade(false); await runMerge(); }
      } else {
        // 奈落マッチの日の生活棟：奈落棟の参加者だけが会場へ向かい、生活棟の人はリビングで過ごす（主人公は歩かない）
        runGatherOffscreen(s, g);
      }
      s.flags[`gathered:${s.day}:${prison ? 'prison' : 'main'}`] = true;
      s.gather = undefined;
      // 奈落棟の人に頼まれた品は、この集合までに渡せなければ消える（下がりはしない）
      if (!prison) expireRequests(s);
      enter(prison ? 'prison' : 'rules');
      return true;
    }
    case 'rules': {
      if (first() && !s.flags[`gathered:${s.day}:main`]) gatherAt(s, 'main_arena');
      // 会場の外にいるまま始まった時・そのセーブを読み直した時は、ホールへ戻す（strategy・main も同じ）
      if (returnToMainVenue(s).length) save();
      showField(true);
      Sound.bgm('rules');
      await fade(false);
      // 進行の声：決勝の日は「最後の戦い」（集合移動を経た時は、集合案内の時に流している）
      if (!s.flags[`gathered:${s.day}:main`]) {
        if (isFinalDay(s.day)) void announce('final');
        await banner(t('banner.gather'));
      }
      // クラウン・マッチが準備中の日（本人の指示 2026-12-03）：競技の紹介・説明・作戦時間は出さず、棟分けだけ決めて結果発表へ
      if (mainMatchId(s, s.day) === HOLD_ID) {
        const slot = newSlot(s, HOLD_ID, aliveIds(s), 'main', mainOpts(s, HOLD_ID));
        const ranking = HOLD.ranking(slot.state as HoldState).flat();
        const scores = HOLD.scores(slot.state as HoldState);
        s.strategy = undefined;
        const res = applyMainResult(s, ranking, scores);
        s.match = null;
        s.flags.lastNotes = JSON.stringify([t('hold.note')]);
        s.flags.lastRewards = JSON.stringify(res.rewards);
        s.flags.lastBalances = JSON.stringify(res.balances);
        enter('reward');
        return true;
      }
      // 全員がそろったら、ゲームマスターが「何日目の何の試合か」を告げてから競技の説明へ（本人の依頼 2026-11-30）
      await matchIntro(s.day, isFinalDay(s.day) ? 'final' : 'main');
      if (mainMatchId(s, s.day) === ARK_ID) {
        if (!s.match || s.match.id !== ARK_ID || s.match.day !== s.day) s.match = newSlot(s, ARK_ID, aliveIds(s), 'main', mainOpts(s, ARK_ID));
        await arkBriefing(s.match);
      } else if (mainMatchId(s, s.day) === 'cg') {
        // クラウン・ゲート：ホールのスクリーンで説明から（端末の受け取りは 2026-12-16 本人の指示で廃止。ui/cgarrival.ts）
        if (!s.match || s.match.id !== 'cg' || s.match.day !== s.day) { npcRescuePromises(s); s.match = newSlot(s, 'cg', aliveIds(s), 'main', mainOpts(s, 'cg')); }
        await cgBriefing(s.match);
      } else if (mainMatchId(s, s.day) === 'cq') {
        if (!s.match || s.match.id !== 'cq' || s.match.day !== s.day) { npcRescuePromises(s); s.match = newSlot(s, 'cq', aliveIds(s), 'main', mainOpts(s, 'cq')); }
        await cqBriefing(s.match);
      } else if (mainMatchId(s, s.day) === 'ls') {
        // ラスト・サバイバル（DAY4 のクラウン・マッチ、2026-12-13 本人の設計書 OK。docs/ls.md）
        if (!s.match || s.match.id !== 'ls' || s.match.day !== s.day) { npcRescuePromises(s); s.match = newSlot(s, 'ls', aliveIds(s), 'main', mainOpts(s, 'ls')); }
        await lsBriefing(s.match);
      } else if (mainMatchId(s, s.day) === 'cc') {
        if (!s.match || s.match.id !== 'cc' || s.match.day !== s.day) { npcRescuePromises(s); s.match = newSlot(s, 'cc', aliveIds(s), 'main', mainOpts(s, 'cc')); }
        await ccBriefing(s.match);
      } else if (mainMatchId(s, s.day) === 'fh') {
        // フォールス・ハンド（DAY5 のクラウン・マッチ、docs/fh.md）：受付でカードを受け取ってから、大画面で説明
        if (!s.match || s.match.id !== 'fh' || s.match.day !== s.day) { npcRescuePromises(s); s.match = newSlot(s, 'fh', aliveIds(s), 'main', mainOpts(s, 'fh')); }
        await fhBriefing(s.match);
      } else if (mainMatchId(s, s.day) === 'tb') {
        if (!s.match || s.match.id !== 'tb' || s.match.day !== s.day) { npcRescuePromises(s); s.match = newSlot(s, 'tb', aliveIds(s), 'main', mainOpts(s, 'tb')); }
        await tbBriefing(s.match);
      } else if (mainMatchId(s, s.day) === 'wp') {
        // ワード・ファントム（DAY8・5 人、docs/wp.md）：大画面で説明 → 演台を置いて、全員が自分の演台へ歩く
        if (!s.match || s.match.id !== 'wp' || s.match.day !== s.day) { npcRescuePromises(s); s.match = newSlot(s, 'wp', aliveIds(s), 'main', mainOpts(s, 'wp')); }
        await wpBriefing(s.match);
      } else if (mainMatchId(s, s.day) === 'park') {
        // クラウン・パーク（DAY8・5 人、docs/park.md）：大画面で説明 → 演台を置いて、全員が自分の演台へ歩く
        if (!s.match || s.match.id !== 'park' || s.match.day !== s.day) { npcRescuePromises(s); s.match = newSlot(s, 'park', aliveIds(s), 'main', mainOpts(s, 'park')); }
        await parkBriefing(s.match);
      } else if (LATE_BRIEFING[mainMatchId(s, s.day)]) {
        // DAY6 クラウン・バンク（docs/cbank.md）と DAY9〜決勝（docs/late_days.md）：始まりと説明は競技ごとのファイル（ui/<id>arrival.ts）
        const id = mainMatchId(s, s.day);
        if (!s.match || s.match.id !== id || s.match.day !== s.day) { npcRescuePromises(s); s.match = newSlot(s, id, aliveIds(s), 'main', mainOpts(s, id)); }
        await LATE_BRIEFING[id](s.match);
      } else if (mainMatchId(s, s.day) === 'cin') await cinBriefing(); // クラウン・インサイト（DAY1）：ほかの競技と同じ題名の演出から
      else await G.ui.rulesScreen(mainMatchId(s, s.day), { prison: false });
      // ルール説明の後の作戦時間（試作、まず M01。本人の決定 2026-11-28）
      enter(strategyEnabled(mainMatchId(s, s.day)) && !isFinalDay(s.day) ? 'strategy' : 'main');
      return true;
    }
    case 'strategy': {
      // 作戦時間：ルール説明の後、競技の前に、会場（ホール）を歩いて相談する。古いセーブや作戦時間の無い競技はそのまま競技へ
      const id = mainMatchId(s, s.day);
      if (!strategyEnabled(id) || isFinalDay(s.day)) { enter('main'); return true; }
      if (!s.match || s.match.kind !== 'main' || s.match.day !== s.day) { npcRescuePromises(s); s.match = newSlot(s, id, aliveIds(s), 'main', mainOpts(s, id)); rememberCinOf(s.match); }
      if (!s.strategy || s.strategy.day !== s.day || s.strategy.match !== id) s.strategy = newStrategy(s, id);
      if (first()) {
        if (s.actors.hero.pos.room !== 'main_arena') gatherAt(s, 'main_arena');
        // 組分けの発表の後、組ごとに相談室の近くへ集まる（席を立つ）
        standAll(s, 'main_arena');
        arrangeGroups(s, s.match, (who, x, y) => placeIn(s, who, 'main_arena', { x, y }));
      }
      if (returnToMainVenue(s).length) save();
      Sound.bgm('rules');
      showField(true);
      await fade(false);
      if (!s.strategy.done) await G.ui.strategy(s.match, s.strategy);
      await fade(true);
      enter('main');
      return true;
    }
    case 'main': {
      if (returnToMainVenue(s).length) save();
      showField(false);
      void fade(false);
      const id = mainMatchId(s, s.day);
      Sound.bgm(mainBgm(id));
      if (!s.match || s.match.kind !== 'main' || s.match.day !== s.day) { npcRescuePromises(s); s.match = newSlot(s, id, aliveIds(s), 'main', mainOpts(s, id)); rememberCinOf(s.match); }
      const slot = s.match;
      // クラウン・クエスト：受付室の奥の扉の先の広場と A・B・C 室を開き、全員を広場の始まりの並びへ（docs/quest.md）
      if (id === QUEST_ID && s.flags.questPlaced !== s.day) {
        s.flags.questOpen = true;
        s.flags.questPlaced = s.day;
        slot.players.forEach((p, i) => { placeIn(s, p, Q_PLAZA, PLAZA_START[i % PLAZA_START.length]); s.actors[p].pos.dir = 'up'; });
      }
      if (id === ARK_ID && s.flags.arkPlaced !== s.day) {
        s.flags.arkOpen = true;
        s.flags.questOpen = true;
        s.flags.arkPlaced = s.day;
        // Walk through the existing reception door into the dedicated concourse.
        // Participants carry their tablets out of the briefing and walk through reception themselves.
      }
      // クラウン・テリトリーは卓の数だけ置く（1 卓の日は A だけ）
      setMatchFurniture(id === 'ct' && (slot.state as { tables?: unknown[] }).tables?.length === 1 ? 'ct1' : id);
      // 受付台を片付ける競技（data/match_furniture.json の noReceptionCounter。本人の指示 2026-12-03）
      if (NO_RECEPTION_COUNTER.includes(id)) s.flags.rcpNoCounter = true;
      setReceptionCounter(!s.flags.rcpNoCounter);
      const { ranking, scores, notes } = await playAndRank(slot);
      if (id === QUEST_ID) {
        // 競技の後：会場を閉じて全員ゲームホールへ。出た問題を覚えておく（次の周回で同じ問題を避ける）
        delete s.flags.questOpen;
        delete s.flags.questPlaced;
        gatherAt(s, 'main_arena');
        rememberQuest(slot.state as QuestState);
      }
      if (id === ARK_ID) {
        delete s.flags.arkOpen;
        delete s.flags.questOpen;
        delete s.flags.arkPlaced;
        ARK_KEYS.forEach((key) => { delete s.flags[arkFlag(key)]; });
        gatherAt(s, 'main_arena');
      }
      setMatchFurniture(null);
      delete s.flags.rcpNoCounter;
      setReceptionCounter(true);
      delete s.flags.ctLive;
      delete s.flags.ctLiveB;
      const engine = engineOf(id);
      settlePlans(s, id, (plan, actor, obs) => engine.checkPlan?.(slot.state, plan, actor, obs) ?? 'unknown');
      // 緩い約束は、2 人とも出た競技が終われば使い終える（約束破りにはしない）
      consumePledges(s, slot.players);
      s.strategy = undefined;
      const res = applyMainResult(s, ranking, scores);
      noteMatchFacts(s, slot);
      if (id === 'cbank') noteFell(s, (slot.state as { fallen?: CharId[] }).fallen ?? []);
      s.match = null;
      s.flags.lastNotes = JSON.stringify(notes);
      s.flags.lastRewards = JSON.stringify(res.rewards);
      s.flags.lastBalances = JSON.stringify(res.balances);
      enter('reward');
      return true;
    }
    case 'reward': {
      showField(false);
      const ranking = s.today.mainRanking ?? [];
      const nPrison = scheduleFor(s.day).prison;
      Sound.se('result');
      // 結果発表のジングル（Win&Lose1-3、本人の指示 2026-12-01）：主人公が奈落棟を免れたら Win、奈落棟へなら Lose。日ごとに 1〜3 を順に
      if (!isFinalDay(s.day)) Sound.bgm(`result_${ranking.slice(-nPrison).includes('hero') ? 'lose' : 'win'}${((s.day - 1) % 3) + 1}` as BgmId, 400);
      if (isFinalDay(s.day)) {
        // 決勝：奈落棟も夜もない。優勝者が決まり、その場で結末へ進む（主人公が負ければ、例外なく敗者の結末）
        const champ = ranking[0];
        await G.ui.rankingScreen({ title: t('rank.finalTitle'), ranking, scores: s.today.mainScores ?? {}, rewards: {}, cut: 0, cutLabel: '', notes: JSON.parse(String(s.flags.lastNotes ?? '[]')), final: true });
        await settleHeroPayments();
        Sound.se('gong');
        // 進行の声：主人公の優勝だけ祝う（負けた時は何も言わない）
        if (champ === 'hero') void announce('champion');
        await finish(champ === 'hero' ? championEnding(s) : 'E_BAD');
        return false;
      }
      await G.ui.rankingScreen({
        title: t('rank.mainTitle', { day: s.day }),
        ranking,
        scores: s.today.mainScores ?? {},
        unit: scoreUnit(mainMatchId(s, s.day)),
        rewards: JSON.parse(String(s.flags.lastRewards ?? '{}')),
        balances: JSON.parse(String(s.flags.lastBalances ?? '{}')),
        cut: nPrison,
        cutLabel: t(medalIssued(s.day) && !s.today.rescueDay?.done ? 'rank.toPrisonProv' : 'rank.toPrison'),
        notes: JSON.parse(String(s.flags.lastNotes ?? '[]')),
      });
      await G.ui.rescueFlow();
      // 進行の声：奈落棟へ移る人がいる日だけ
      if (nPrison > 0) void announce('prison_transfer');
      await settleHeroPayments();
      await story('S_MAIN_RESULT', {}, true);
      // 棟分けの後は、全員がゲームホールから各棟へ歩いて行く（つぶやきながら。app/aftermath.ts）
      if (first()) wingWalk(moveToHouses(s, true));
      // 主人公が奈落棟へ移った：初回ロックの参加者の解放（フェリックス、core/castUnlock.ts、2026-12-18）
      if (s.actors.hero?.house === 'prison') unlockCastBy('abyss');
      // 競技の結果から生まれる出来事を記録する（約束破り・協力・救いの鍵。core/aftermath.ts）
      const haps = recordMainAftermath(s, engineOf(mainMatchId(s, s.day)).name);
      // 「信用していい」と主人公が言った相手が約束を破った：言われた人からの主人公の信用も下がる（core/talkEvents.ts）
      settleVouches(s, haps.filter((h) => h.kind === 'broke').map((h) => ({ breaker: h.a, victim: h.b })));
      // 奈落棟へ移る仲のいい人が、翌日の集合で届けてほしい品を頼む（app/life.ts）
      await prisonRequests();
      // 広告（試合ごと。完成パック・開発版は出さない。app/ads.ts）
      await afterMatchAd('main');
      enter('house');
      return true;
    }
    case 'house': {
      const inPrison = s.actors.hero.house === 'prison';
      if (first()) s.phaseLeft = phaseDuration('house');
      showField(true);
      await fade(false);
      if (!s.seen.includes(`house@${s.day}`)) {
        s.seen.push(`house@${s.day}`);
        // 終盤は、同じ棟に残った人数に合わせた文にする（2026-12-24）
        const mates = wingMates(s), x = mates.length === 1 ? shortName(s, mates[0]) : '';
        const text = inPrison ? (x ? t('lnt.housePrisonTwo', { x }) : t('house.prisonText')) : x ? t('lnt.houseTwo', { x }) : mates.length ? t('house.livingText') : t('lnt.houseAlone');
        await alertDialog(t(inPrison ? 'house.prisonTitle' : 'house.livingTitle'), text, t('common.next'));
      }
      if (await freeOrEnd()) return false;
      enter('gatherPrison');
      return true;
    }
    case 'prison': {
      const id = prisonMatchId(s, s.day);
      const prisoners = aliveIds(s).filter((p) => s.actors[p].house === 'prison');
      if (!id || prisoners.length < 2) {
        enter('night');
        return true;
      }
      const heroIn = prisoners.includes('hero');
      if (!s.match || s.match.kind !== 'prison' || s.match.day !== s.day) {
        // 参加順は当日クラウン・マッチの順位が低い順（全員に同じ規則）
        // 2 人 1 組の試合は、始めに組み決め（matches/pairdraft.ts、2026-12-11 本人）
        s.match = newSlot(s, id, prisoners, 'prison', draftOpts(s.today.mainRanking, prisoners));
        if (heroIn && !s.flags[`gathered:${s.day}:prison`]) gatherAt(s, 'prison_arena', prisoners);
      }
      // 会場の外にいるまま始まった時は、会場へ戻す（クラウン・マッチの returnToMainVenue と同じ保険）
      if (heroIn && returnToPrisonVenue(s, prisoners).length) save();
      if (!heroIn) {
        // 生活棟側（本人の決定 2026-11-28）：18:00〜19:00 も自由時間。試合は先に最後まで進め、公開できる途中経過を
        // リビングのモニターに時刻どおり出す。結果は 19:00 の発表まで反映しない
        if (!s.broadcast || s.broadcast.day !== s.day) {
          s.broadcast = await recordBroadcast(s, s.match, (e) => {
            const names = e.players.map((p) => shortName(s, p)).join(t('eng.listSep'));
            return e.lottery ? t('tie.lottery', { names }) : t('tie.resolved', { names, order: e.result.map((p) => shortName(s, p)).join(' ＞ ') });
          });
        }
        enter('watch');
        return true;
      }
      showField(true);
      Sound.bgm('match_prison');
      await fade(false);
      // 「皆様、お揃いに…」「本日は、大会○日目です」「これより、奈落マッチを開始いたします」（旧 prison_start の声を部品に使う）
      await matchIntro(s.day, 'prison');
      await G.ui.rulesScreen(id, { prison: true });
      showField(false);
      const slot = s.match;
      const { ranking, scores, notes } = await playAndRank(slot);
      const engine = engineOf(id);
      settlePlans(s, id, (plan, actor, obs) => engine.checkPlan?.(slot.state, plan, actor, obs) ?? 'unknown');
      settleDraftPromises(s, slot.state, slot.players);
      consumePledges(s, slot.players);
      applyPrisonResult(s, ranking, scores);
      noteMatchFacts(s, slot);
      s.match = null;
      s.flags.lastNotes = JSON.stringify(notes);
      enter('elimination');
      return true;
    }
    case 'watch': {
      // 奈落マッチの間の生活棟（18:00〜19:00）。リビングのモニターで速報を見られる（見ない、途中でやめるのも自由）
      const b = s.broadcast;
      if (!b || b.day !== s.day) {
        // 記録が無い（古い形の途中など）：いつもどおり奈落マッチの処理へ戻す
        enter('prison');
        return true;
      }
      if (first()) {
        s.phaseLeft = phaseDuration('watch');
        // 生活棟でのんびり過ごしている人は、速報を見に行くか考え直す（行くかは本人しだい）
        for (const p of aliveIds(s)) {
          const a = s.actors[p];
          if (p === 'hero' || b.players.includes(p) || !a.goal) continue;
          if (a.goal.kind === 'wander' || a.goal.kind === 'idle' || (a.goal.kind === 'rest' && a.goal.note !== 'bath')) {
            a.goal = undefined;
            a.path = [];
            a.route = [];
            a.nextThink = s.simTime + Math.floor(rngOf(s).next() * 9000);
          }
        }
        // 奈落棟の参加者は試合中（会場から動かない）
        for (const p of b.players) {
          const a = s.actors[p];
          a.goal = undefined;
          a.path = [];
          a.route = [];
        }
      }
      showField(true);
      await fade(false);
      if (!s.seen.includes(`watch@${s.day}`)) {
        s.seen.push(`watch@${s.day}`);
        // 奈落マッチの始まりの合図（本人の指示 2026-11-30：リビングにいると注目されるように）。館内放送のチャイム。
        // リビングでは大きく、生活棟のほかの部屋では少し小さく聞こえる
        const here = ROOMS[s.actors.hero.pos.room];
        Sound.chime(here.id === 'dining' ? 1 : here.area === 'living' ? 0.55 : 0.35);
        if (here.id === 'dining') s.flags[`watchChime:${s.day}`] = true;
        const go = await choose(t('bc.startTitle'), t('bc.startText', { match: engineOf(b.match).name }), [
          { label: t('bc.goWatch'), value: true, kind: 'primary' },
          { label: t('bc.skipWatch'), value: false },
        ]);
        if (go) await goWatch();
      }
      if (await freeOrEnd()) return false;
      const done = settleBroadcast(s);
      s.flags.lastNotes = JSON.stringify(done?.notes ?? []);
      enter('elimination');
      return true;
    }
    case 'elimination': {
      showField(false);
      const ranking = s.today.prisonRanking ?? [];
      const out = ranking[ranking.length - 1];
      Sound.se('result');
      await G.ui.rankingScreen({
        title: t('rank.prisonTitle', { day: s.day }),
        ranking,
        scores: s.today.prisonScores ?? {},
        cut: 1,
        cutLabel: t('rank.eliminated'),
        // 奈落マッチの 1 位のメダル（core/tournament.ts の applyPrisonResult。2026-12-15）
        notes: [...JSON.parse(String(s.flags.lastNotes ?? '[]')), ...(ranking.length > 1 && CONFIG.economy.prisonWinReward > 0 ? [t('rank.prisonWin', { name: nameOf(s, ranking[0]), n: CONFIG.economy.prisonWinReward })] : [])],
        prison: true,
      });
      Sound.bgm('elimination');
      await G.ui.eliminationScreen(out);
      if (out === 'hero') {
        // 例外なく終局。救済はしない。館を出る前のインタビュー（この大会の振り返り・最後のひと言・見送り。app/elimInterview.ts、2026-12-11 本人）
        await heroInterviewScene();
        await finish('E_BAD');
        return false;
      }
      await story(`S${dd(s.day)}P`, { eliminated: nameOf(s, out) }, false, 'prison_night');
      // 脱落者インタビュー（館を出る前に番組のスタッフが話を聞く。声なし。app/elimInterview.ts、2026-12-11 本人）
      await npcInterviewScene(out);
      // 生き残った人を記録する（翌日以降の会話・食事・夜の訪問につながる。core/aftermath.ts）
      recordPrisonAftermath(s, out);
      // 置き土産（仲のよかった人から。app/lifeLate.ts）
      await farewellScene(out);
      await afterMatchAd('prison');
      enter('night');
      return true;
    }
    case 'night': {
      if (first()) {
        // 夜も棟は分かれたまま（2026-12-01 本人の決定）。奈落棟の人は奈落棟で夜を過ごす
        for (const id of aliveIds(s)) {
          const a = s.actors[id];
          a.goal = undefined;
          a.path = [];
          a.route = [];
          a.step = undefined;
          if (a.house === 'prison') placeIn(s, id, 'prison_cells');
          // 生活棟は、発表をリビングのスクリーンで見ていた所から続ける。リビングにいた人は立っていた所・座っていた席のまま。
          // 前は主人公だけ個室の前の廊下へ飛ばされていた（2026-12-26 本人「おかしい。リビングの、速報を見ている前に」）
          else if (a.pos.room !== 'dining') {
            if (id === 'hero') { placeIn(s, id, 'dining', MONITOR_SPOT); a.pos.dir = 'up'; } else placeIn(s, id, 'dining');
          }
        }
        s.phaseLeft = phaseDuration('night');
        // 奈落棟に NPC が2人だけの夜は、看守の取引が裏でも起きる（core/lateVolume.ts）
        dealOffscreen(s);
        reserveLate(s);
        // 今夜 NPC が集会を開くか（1 夜に大きな出来事は 1 つなので、ほかの夜の出来事より先に決める。core/gathering.ts）
        planGathering(s);
      }
      showField(true);
      await fade(false);
      // 奈落マッチの敗退者をめぐる当夜の出来事（app/prisonOut.ts、2026-12-05 本人）
      await nightOutScenes();
      // 決勝前夜：奈落棟に残った人が生活棟へ上がってくる。食卓・消灯前の話は時刻になると始まり、話していなければ消灯の前に廊下で（app/lateNights.ts）
      await finalEveOpen();
      if (await freeOrEnd()) return false;
      await finalEveClose();
      // 集会の中身を伝えに来る人が、まだ来ていなければ消灯の前に（app/gathering.ts）
      await gatherNightClose();
      await fade(true);
      enter('curfew');
      return true;
    }
    case 'curfew': {
      // 24:00 消灯：全員が自分の個室へ。寝台で眠ると翌朝 07:00 になる
      if (first()) {
        for (const id of aliveIds(s)) {
          const a = s.actors[id];
          a.goal = undefined;
          a.path = [];
          a.route = [];
          a.step = undefined;
          // 奈落棟の人は自分の房の中（寝台の脇）へ。前は共同牢のどこかに置かれ、房の扉が閉まっているのに外にいた（2026-12-06 本人の実機）
          const hs = homeSpot(s, id);
          placeIn(s, id, hs.room, hs.spot);
        }
      }
      showField(true);
      await fade(false);
      if (!s.seen.includes(`curfew@${s.day}`)) {
        s.seen.push(`curfew@${s.day}`);
        Sound.se('phase');
        void announce('curfew');
        // 施錠の音：奈落棟は鉄格子、生活棟は扉
        Sound.se(isCell(homeOf(s, 'hero')) ? 'locked' : 'doorClose');
        // 2 日目から：生活棟の個室で寝起きしていれば、廊下の先から抜け出せることも知らせる（前は自分で扉に触れた人しか気づかなかった）
        // 奈落棟の房で寝る夜は、生活棟の廊下やノックの話をしない（2026-12-21 DAY6 奈落棟で生活棟の説明が出ていた）
        const inCell = isCell(homeOf(s, 'hero'));
        const alone = !wingMates(s).length;
        const ctext = inCell ? t(alone ? 'lnt.curfewCell' : 'curfew.textPrison') : t(alone ? 'lnt.curfewAlone' : 'curfew.text');
        // 水漏れの夜は、抜け出しの案内と誘いを出さない（すぐ下で始まる。app/leakNight.ts）
        const leak = leakDue(s);
        await alertDialog(t('curfew.title'), !leak && !inCell && sneakAllowed(s) && nightOutAllowed() ? `${ctext}\n${t('curfew.sneakHint', { n: LATE.sneakFine })}` : ctext, t('common.next'));
        // 仲のいい人が、こっそり抜け出しに誘いに来る夜もある（app/lifeLate.ts）
        if (!leak && nightOutAllowed()) await sneakCallScene();
        // 脱獄犯の主人公：奈落棟に落ちた夜の独り言（2026-12-04 本人OK）
        const cage = prisonNightLine(s);
        if (cage) await G.ui.playStory([{ speaker: 'hero', text: cage, expr: 'sad' }]);
        // 奈落棟の脱獄：消灯の点呼（持ち出した本物の鍵）と、穴・格子の旗（app/escape.ts）
        await escCurfew();
      }
      escSync(s);
      await leakOpening();
      // 水漏れの夜の話を終えた直後に閉じて開き直した時は、そのまま朝へ
      if (leakStage(s) !== 'done' && await freeOrEnd()) return false;
      await fade(true);
      // 遊べる日の上限（config/playLimit.ts、2026-12-10 本人）：眠って翌朝へ移る前に止め、タイトルへ。
      // セーブは消灯の時点のまま残す。上限を外せば、同じセーブで眠ったところから翌朝へ進む
      if (stopsAfter(s.day)) {
        s.flags.playLimitReached = s.day;
        save();
        await G.ui.playLimitScreen(s.day);
        return false;
      }
      noteRoam(s); // 消灯後に歩いていた NPC（翌朝の番組の、廊下のカメラ）
      const notes = endDay(s);
      // 日付を進めたら、すぐ朝にして保存する（「DAY n　朝」の画面の間に閉じると、翌日の消灯から始まって 1 日飛んだ。2026-12-23）
      enter('morning');
      // 翌日へ移る場面：朝の廊下の背景（DAY1〜2 UI 第2便）に「DAY n　朝」。押すと飛ばせる
      if (G.ui.dayCard) await G.ui.dayCard(s.day);
      for (const n of notes) toast(n, 'info', 5000);
      // 07:00 起床の合図。奈落棟では鉄格子が開く
      Sound.se('alarm', { volume: 0.7 });
      if (isCell(homeOf(s, 'hero'))) Sound.se('latch', { volume: 0.8 });
      return true;
    }
    default:
      enter('morning');
      return true;
  }
}

/** クラウン・インサイトを始めたら、出したお題を覚えておく（次の遊びでは後回し。day1proto の rememberCinTopics） */
function rememberCinOf(slot: MatchSlot): void {
  if (slot.id !== 'cin') return;
  rememberCinTopics((slot.state as { topics?: string[] }).topics ?? []);
  // 端末の記録に直接書いたので、手元の写しも合わせる（合わせないと、次に G.meta を保存した時に消える）
  G.meta.cinPast = loadMeta().cinPast;
}

/** 出たクラウン・クエストの問題の印を覚えておく（新しい 10 件。次の周回で同じ問題を避ける。day1proto の questPast） */
function rememberQuest(q: QuestState): void {
  try {
    const m = G.meta;
    const sig = questSig(q.puzzle);
    m.questPast = [...(m.questPast ?? []).filter((x) => x !== sig), sig].slice(-10);
    saveMeta(m);
  } catch { /* 保存できない環境では覚えない */ }
}
