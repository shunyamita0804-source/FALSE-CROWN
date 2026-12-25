/**
 * ラスト・サバイバル（docs/ls.md）の会場。競技の間だけ共用部屋を ROOMS に足し、終わったら消す（共通の world は変えない）。
 *
 * - チーム結成はゲームホール（四択の回廊と同じ：近づいて誘う／届いた誘いに答える）。3チームそろったら仮想空間へ。
 * - 共用部屋：上の壁に左から 給水所・食糧庫・次の部屋（夜は寝室）・備品室・情報室。中央に卓と3席、左にキッチン、右にトイレの入口。
 * - 卓の場面（会議・申告・見せて・訴える・分配・食事）は卓の窓（ui/games/ls.ts）を重ねる。席を立つ場面（小部屋・次の部屋）は歩く。
 * - 小部屋へは扉の前で上へ歩くと入る（開けるボタンなし）。中は窓で見せる（段階①の仮）。
 * - 3チームは同じ場面を同時に進む。ほかのチームは見えない所で同じ持ち時間の中で決める。
 * - 共用部屋で仲間に近づくと「話す」「密談」（12-13 本人の確認。段階②で密談は 手を組む・本当の量を教え合う・3人目を疑う の3択）。
 * - 段階②：調理の担当（卓）→ 担当はキッチン（左）へ歩いて作る（主人公なら大きい画面で ふつう／わざと失敗）。
 *   トイレ（左の壁、キッチンの下）：ひとりになれる唯一の場所。入ったのは全員に見える。寝室で先に横になると、まだ起きている2人の話し声が字幕で聞こえる（lsbed.ts）。
 *   ゲージが下がると口調が弱る（不安＝短く、危ない＝途切れる）。
 */
import { wallPlan, type WallFact } from '../../core/lsWall';
import { G, save } from '../../app/game';
import { Sound } from '../../audio/audio';
import { buildCtx } from '../../core/runner';
import { friendOf } from '../../core/friendship';
import { rngOf, shortName } from '../../core/state';
import type { Dir, MatchSlot } from '../../core/types';
import type { CharId, NpcId } from '../../data/characters';
import { requestRender } from '../../display/renderGate';
import { bubbleMs } from '../../core/sentences';
import { getLang, t } from '../../i18n/i18n';
import { Input } from '../../input/InputState';
import { ccGroup } from '../../matches/cc';
import { bagAll, bagSum, emptyBag, fixBag, LS, LS_ITEMS, LS_OPEN, lsFormFill, LS_CAP, LS_CARRY, LS_TODAY, LS_USE, lsItemGain, LS_CONF, lsTrust, lsFill, lsWeakSpeech, LS_NAME, LS_STAGES, lsAlive, lsCanSnack, lsCanTalk, lsCanToilet, lsDanger, lsPending, lsFormingMs, lsPhaseMs, lsSubmit, lsTalk, lsTeamOf, lsThird, lsTick, lsTimeout, lsInfoStay, lsValid, lsView, LS_LIGHT, lsGiveLight, LS_GOGGLES, lsGiveGoggles, lsKeyReady, lsSlotOf, lsReservedBy, lsStashOpen, lsSeized, LS_HIDDEN, type LsHidden, type LsSlot, type Bag, type LsDest, type LsItem, type LsLockable, type LsEvent, type LsMove, type LsTell, type LsPhase, type LsRoom, type LsState, type LsTalkKind } from '../../matches/ls';
import { lsAcceptTalk, lsToiletEat, lsTrustOf, lsWillYield, lsYieldDest } from '../../matches/ls_npc';
import { tn } from '../../npc/speech';
import { setFieldRules } from '../../world/fieldrules';
import { ROOMS } from '../../world/maps';
import { collisionOf, dirTo, moveActor, placeIn, setPathTo, speedOf } from '../../world/sim';
import { FURNITURE, setReceptionCounter, type RoomFurniture, type Seat } from '../../world/furniture';
import { releaseReception, setDeskSession } from '../../world/reception';
import type { DeskHooks } from '../desk';
import { releaseSeat, reserveSeat, sitDown } from '../../world/seats';
import { button, choose, closeLayer, fade, fmtTime, h, openLayer, toast, topLayer, type Layer } from '../dom';
import { deskBlock, deskPay, npcWantsDesk } from '../../core/desk';
import { assetUrl } from '../../assets/registry';
import { face, faceUrl, portraitUrl } from '../art';
import { redButton } from '../redbtn';
import type { HallCommand, HallHooks, HallTalkApi } from '../hall';
import type { MatchUi } from '../matchui';
import { releaseCanvasImages, setWorldCanvas } from '../worldcanvas';
import { setScreenProvider } from '../worldscreen';
import { hslice, lsArt, lsExitAct, put, tinted, type LsFieldAct } from './lsart';
import { alarmIcon, hidArt, hidIcon, hidName, slotName, bagIcon, bagOpenIcon, eventText, lsG4, type LsG4, itemArtBig, LS_BAG_COLORS, gaugeBars, itemIcon, itemName, itemsText, lsBoard, lsChatLog, lsMorph, lsOverlaps, roomName, type LsChatLine, type LsChoice } from './ls';
import { lsShowGain, lsShowVitals, type VitalStep } from './lsvital';
import { lsDeathScene, lsFinale, lsStageSplash } from './lsscene';
import { lsRooms, LS_ROOM_ID, type LsSmallRoom } from './lsroom';
import { lsInfoRoom, LS_INFO_ROOM } from './lsinfo';
import { setDarkness } from '../darkfx';
import { LS_BED, LS_BED_EXIT, lsBedroom } from './lsbed';
import { lsKey, lsRelTags } from './lssay';

export const LS_COMMON = 'ls_common';
/** キッチンとトイレの大画面の絵（12-14 納品 FALSE_CROWN_UI_ls_kitchen_wc_v2、論理 1136×470） */
const CK = (name: string) => `${import.meta.env.BASE_URL}assets/ui/ls/kitchen/${name}.webp`;
const ckArt = (name: string, cls: string) => h('img', { class: cls, src: CK(name), alt: '' }) as HTMLImageElement;
/** 扉の x（マス）。左から 給水所・食糧庫・次の部屋（夜は寝室）・備品室・情報室（12-14 極寒：仮眠室→備品室） */
const DOOR_X: Record<LsRoom | 'next', number> = { water: 3, food: 7, next: 10, supply: 13, info: 17 };
const DOOR_ORDER: (LsRoom | 'next')[] = ['water', 'food', 'next', 'supply', 'info'];
/** 扉の絵（12-14 建物 A の寒い版。部屋 id と同じ名前） */
const DOOR_ART: Partial<Record<LsRoom | 'next', string>> = {};
/** 卓の席（3人） */
const SEATS = [{ x: 8, y: 7 }, { x: 10, y: 9 }, { x: 12, y: 7 }];
/** 卓の上の器（左・手前・右の席の前、左上の論理 px） */
const BOWLS: [number, number][] = [[590, 458], [654, 466], [718, 458]];
/** 食後（次の部屋の前）に過ごす所。席の順に、離れた所（固まらない） */
const IDLE_SPOTS = [{ x: 5, y: 8 }, { x: 10, y: 10 }, { x: 15, y: 8 }];
const TABLE_PHASES = ['meet', 'declare', 'talk', 'answer', 'give', 'appeal', 'side', 'cook', 'cookAsk', 'kitchen', 'meal'];
/** 卓の真ん中（主人公がここに近づくと会議が始まる） */
const TABLE_C = { x: 10, y: 7.5 };
/** 会話の画面に帯として出す出来事 */
const CHAT_SYS = new Set(['infoLie', 'scoutLie', 'stashAct', 'alarm', 'power', 'noPower', 'thermos', 'fuel', 'box', 'boxEmpty', 'defied', 'lockedOut', 'short', 'underHand', 'wear', 'showAsk', 'shown', 'stash', 'clean', 'refused', 'appeal', 'withheld', 'sided', 'protestWon', 'protestLost', 'yielded', 'cookBy', 'cookRec', 'cookRefused', 'noCook', 'meal', 'toilet', 'died', 'bagOpened', 'pactBroken', 'pactKept', 'ate', 'ateStash']);
/** キッチン（左の壁）の前・トイレ（左の壁の下）の入口（マス）。キッチンの台（絵の x 0〜112・y 280〜552）は横 1・縦 4〜8 をふさぐ（12-14 本人：当たり判定が緩く貫通していた） */
const KITCHEN = { x: 2, y: 6 };
/** 寝室の扉は右の壁、トイレは左の壁のキッチンの下（12-14 本人「キッチンの隣にトイレ、部屋の右に寝室」） */
const BED_DOOR = { x: 18, y: 7 };
const WC = { x: 1, y: 12 };
/** 共用部屋の絵の高さ。背景の絵は 896（14マス）。12-15 本人「下をもう少し広く」で床を2マス足した（背景の床の4マスを写して継ぐ） */
const COMMON_H = 1024;
const clamp100 = (v: number) => Math.max(0, Math.min(100, v));

export function lsHall(slot: MatchSlot, ui: MatchUi): HallHooks {
  const game = G.state!;
  const s = slot.state as LsState;
  const npcs = s.players.filter((x): x is NpcId => x !== 'hero');
  const name = (id: CharId) => shortName(game, id);
  const ctx = (id: CharId) => buildCtx(game, id, 'ls', rngOf(game));
  let dead = false;
  /** 寝室から朝へ出る前の間（最後のつぶやき） */
  let nightWait: Promise<void> | null = null;
  let busy = false;
  // 停電（12-15）：主人公のチームが停電のステージは、共用部屋・小部屋・変電室が暗い（主人公のまわりだけ見える。懐中電灯で前方）
  setDarkness(() => {
    if (!arenaOn || dead || !heroAlive() || !heroTeam()?.dark || s.phase === 'forming' || s.phase === 'done') return null;
    const room = game.actors.hero?.pos.room;
    if (room !== LS_COMMON && room !== LS_INFO_ROOM && !Object.values(LS_ROOM_ID).includes(room)) return null;
    return { room, light: (s.p.hero.light ?? 0) > 0 };
  });
  // NPC の受付：性格しだいで懐中電灯（1枚）・探知ゴーグル（2枚）と交換（持っていることは周りに見えない。主人公のチームの仲間は受付の時間に一言で言う）
  if (!s.lightDone) {
    for (const id of npcs) {
      const p = s.p[id];
      if (!p) continue;
      if (p.light === undefined && npcWantsDesk(game, id, LS_LIGHT.cost, 0.3) && deskPay(game, id, LS_LIGHT.cost, 'ls:light')) lsGiveLight(s, id);
      if (!(p.hid?.goggles ?? 0) && npcWantsDesk(game, id, LS_GOGGLES.cost, 0.2) && deskPay(game, id, LS_GOGGLES.cost, 'ls:goggles')) lsGiveGoggles(s, id);
    }
    s.lightDone = true;
    save();
  }
  let board: Layer | undefined;
  let boardEl: HTMLElement | undefined;
  let boardKey = '';
  let arenaOn = false;
  /**
   * 受付室から仮想空間へ入る時の演出（12-14 本人「部屋の下から扉が開いて、みんなが上に歩いて出てくる。受付の部屋から上に入ってきた感じに」）。
   * 共用部屋の手前の壁（一番下の段）の真ん中に引き戸。entering の間だけ一番下の段を歩ける。enterHidden は扉の外にいてまだ見えない人
   */
  let entering = false;
  let doorToastAt = 0;
  let bottomOpen = 0;
  const enterHidden = new Set<CharId>();
  let lastSave = s.t;
  /** 場面の切り替わりの印（stage:phase） */
  let sceneKey = '';
  /** NPC が次に手を出す時刻（s.t） */
  const nextAt = new Map<CharId, number>();
  /** 共用部屋の中の NPC の動き（扉へ歩く→部屋の中→卓へ戻る） */
  const walk = new Map<CharId, { state: 'toDoor' | 'inside' | 'back' | 'toWc' | 'wc'; room: LsDest; until: number; ret?: 'back'; eat?: Bag; key?: boolean }>();
  /** 主人公がトイレの中・キッチンの大きい画面 */
  let inWc = false;
  /** キッチンへ向かう NPC の担当（手を出す時刻） */
  let cookAt = 0;
  /** 今しゃべっている台詞（卓の窓とフィールドの吹き出し） */
  const lines = new Map<CharId, { text: string; until: number }>();
  /** チームの出来事を台詞にしたところ */
  let seenEvents = 0;
  const formNext = new Map<CharId, number>();
  /**
   * 2026-12-14 本人：部屋に入っていきなり卓は嫌。アップ絵の会話（event）→ 共用部屋を歩く・トイレだけ（walk）→ 卓に近づくと会議（table）
   * → 行き先が重なったら話し合い（talk）→ 全員が決めた（done）。
   */
  let gather: 'event' | 'walk' | 'table' | 'talk' | 'done' | 'morning' = 'done';
  /**
   * 部屋から戻った後（報告の前）：主人公が卓まで歩いて座り、仲間も全員座ってから報告を始める（12-16 本人：変電室から出ていきなり会議にしない・
   * 最後の人が部屋を出た瞬間に始めない）。1＝主人公が卓へ歩いている、2＝座って仲間を待っている
   */
  let backWalk: 0 | 1 | 2 = 0;
  let backAt = 0;
  /** 報告の前に全員が座った時刻（座るのを見せてから報告を開く） */
  let seatedAt = 0;
  /** 主人公が「座る」を押して、丸椅子へ歩いている（スティックを動かせば止まる） */
  let seatGo = false;
  /** 卓に着いて待っている間：仲間の用が済んだ時刻・「戻るのを待っている」を出したステージ */
  let settleAt = 0;
  let waitSince = 0;
  let waitToldStage = -1;
  let gatherAt = 0;
  /** 会話の画面の発言（このステージの分） */
  let chat: LsChatLine[] = [];
  let chatStage = -1;
  /** 会場が出す選択肢（行き先が重なった時の話し合い） */
  let choices: { ask: string; items: LsChoice[]; note?: string; title?: string } | null = null;
  let choiceSeq = 0;
  const setChoices = (c: typeof choices) => { choices = c; choiceSeq++; paintBoard(true); };
  const pushChat = (l: LsChatLine) => {
    if (chatStage !== s.stage) { chat = []; chatStage = s.stage; }
    const last = chat[chat.length - 1];
    if (last && last.who === l.who && last.text === l.text && last.kind === l.kind) return;
    chat.push(l);
    if (chat.length > 60) chat.splice(0, chat.length - 60);
  };
  /** 会話の画面が出ている場面（会議の話し合いを含む） */
  const chatOn = () => (TABLE_PHASES.includes(s.phase) && s.phase !== 'meet') || gather === 'talk';
  const hashOf = (id: string, salt = 0) => { let x = salt * 7 + s.stage * 13; for (const c of `${id}|${s.phase}`) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x; };
  const heroTeam = () => lsTeamOf(s, 'hero');
  const heroAlive = () => !!s.p.hero?.alive;
  const arena = () => s.phase !== 'forming' && s.phase !== 'done';
  const mates = () => heroTeam()?.ids.filter((id) => id !== 'hero') ?? [];

  // ---- 部屋（競技の間だけ） ----
  ROOMS[LS_COMMON] = {
    id: LS_COMMON, name: "共用部屋", floor: '1F', area: 'ground', theme: 'arena', w: 20, h: 16, belowHud: true, fitH: true, zoomIn: 1.4,
    image: 'ui/cc/prototype', ghost: true, walk: [[1, 4, 18, 14], [9, 15, 10, 15]], block: [[9, 7, 11, 8], [1, 4, 1, 8]], doors: [], props: [], inspects: [], ambient: 1, spots: [{ x: 10, y: 9 }],
  } as unknown as (typeof ROOMS)[string];
  // 卓の丸椅子 3 つ（12-14 本人：椅子が無いのに「座って待つ」はおかしい）。席の向きは卓のほう、腰は丸椅子の座面
  FURNITURE[LS_COMMON] = {
    bg: '', props: [], colliders: [], cells: [], anchors: [], exits: [], walkable: [],
    seats: SEATS.map((q, i): Seat => ({ id: `ls_seat_${i}`, prop: `ls_stool_${i}`, hip: [q.x * 64 + 32, (q.y + 1) * 64 - 34], facing: i === 0 ? 'E' : i === 2 ? 'W' : 'N', a: [q.x * 64 + 32, q.y * 64 + 32] })),
  } as unknown as RoomFurniture;
  setWorldCanvas('ls-common', {
    room: LS_COMMON,
    rect: { x: 0, y: 0, w: 1280, h: COMMON_H },
    base: { w: 1280, h: COMMON_H },
    depth: 0.1,
    get: () => {
      const g = heroTeam();
      const used = g ? Object.keys(g.used).join(',') : '';
      const open = DOOR_ORDER.filter(doorOpen).join(',');
      return { key: `${s.stage}:${s.phase}:${used}:${open}:${wcBusy() ? 1 : 0}:${wcOpen() ? 1 : 0}:${bedOpen() ? 1 : 0}:${(g?.locks ?? []).join(',')}:${Math.round(bottomOpen * 12)}:${dishOnTable && s.phase === 'meal' ? 1 : 0}`, draw: (c, w, H) => drawCommon(c, w, H) };
    },
  });
  // キッチンの火・湯気（調理中だけ。小さいキャンバスで 0.2 秒ごとに描き直す）
  setWorldCanvas('ls-kitchen-fx', {
    room: LS_COMMON,
    rect: { x: 0, y: 200, w: 128, h: 160 },
    base: { w: 128, h: 160 },
    depth: 0.11,
    get: () => {
      const pot = potShown();
      if (!pot) return null;
      const fire = cooking();
      const f = fire ? Math.floor(performance.now() / 200) : -1;
      if (fire) requestRender();
      return { key: `${f}`, draw: (c) => drawKitchenFx(c, fire, f) };
    },
  });
  /** 段階③：このステージ、自分のチームの設備がロックされているか */
  const locked = (f: LsLockable) => (heroTeam()?.locks ?? []).includes(f);
  /** 扉の前に人が立っている間は扉を開けて見せる（入る・出る瞬間） */
  function doorOpen(d: LsRoom | 'next'): boolean {
    const lk = d !== 'next' && locked(d as LsLockable);
    const g = heroTeam();
    if (!g) return false;
    return g.ids.some((id) => {
      const a = game.actors[id];
      if (!a || a.pos.room !== LS_COMMON || !s.p[id]?.alive) return false;
      const w = walk.get(id);
      if (id !== 'hero' && w?.state === 'inside') return false;
      // ロックの扉はマスターキーで開ける人の前だけ開く（12-15）
      if (lk && (id === 'hero' || !(w?.key && w.room === d))) return false;
      return Math.abs(a.pos.x - DOOR_X[d]) <= 0.6 && a.pos.y <= 4.2 && (id !== 'hero' || heroDoorOk(d));
    });
  }
  /**
   * 主人公がいまその扉から入れるか。入れない扉は開かず、扉の前（いちばん上の段）へも行けない＝行き止まり
   *（12-14 本人の試遊：入れない扉へ上に歩くと、開いて押し戻されるのを繰り返してガタガタした）
   */
  function heroDoorOk(d: LsRoom | 'next'): boolean {
    if (!heroAlive() || busy) return false;
    if (d === 'next') return gather === 'morning' && s.phase === 'meet';
    const p = s.p.hero;
    // マスターキー（12-15）：ロックの扉の前で「解除する」が出る（12-25：先に「残る」を選んでいなくてもよい）
    if (lsKeyReady(s, 'hero', d)) return true;
    return s.phase === 'rooms' && !p.room && !p.out && !locked(d as LsLockable) && !heroTeam()?.used[d as LsRoom] && !lsReservedBy(s, 'hero', d);
  }
  /** 寝室の扉：夜（食事の後）に誰かが前に立つと開く */
  const bedOpen = () => (s.phase === 'next' || s.phase === 'sleep') && (heroTeam()?.ids.some((id) => { const a = game.actors[id]; return !!a && a.pos.room === LS_COMMON && s.p[id]?.alive && Math.abs(a.pos.x - BED_DOOR.x) <= 0.6 && Math.abs(a.pos.y - BED_DOOR.y) <= 1.2; }) ?? false);
  const wcBusy = () => inWc || (heroTeam()?.ids.some((id) => walk.get(id)?.state === 'wc') ?? false);
  const wcOpen = () => heroTeam()?.ids.some((id) => { const a = game.actors[id]; return !!a && a.pos.room === LS_COMMON && Math.abs(a.pos.x - WC.x) <= 0.6 && Math.abs(a.pos.y - WC.y) <= 0.6 && walk.get(id)?.state === 'toWc'; }) ?? false;
  /** 鍋はコンロの上に（調理の場面の間） */
  // 食事の間は、鍋は運ばれて卓の上（キッチンには残さない）。作らなかった時は鍋がキッチンに残る
  const potShown = () => s.phase === 'cook' || s.phase === 'cookAsk' || s.phase === 'kitchen' || (s.phase === 'meal' && heroTeam()?.meal === 'none' && (heroTeam()?.pot ?? 0) > 0);
  /** 担当がキッチンに立っている間は火と湯気 */
  const cooking = () => {
    const g = heroTeam();
    if (s.phase !== 'kitchen' || !g?.cook || g.meal) return false;
    const a = game.actors[g.cook];
    return !!a && Math.abs(a.pos.x - KITCHEN.x) <= 0.6 && Math.abs(a.pos.y - KITCHEN.y) <= 0.6;
  };
  function drawKitchenFx(c: CanvasRenderingContext2D, fire: boolean, f: number) {
    // 部品の位置は共用部屋の座標から、このキャンバスの左上 (0,200) を引く
    if (fire) {
      const glow = lsArt('common', 'kitchen_glow');
      if (glow) { c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.22; c.drawImage(glow, 13, 72, 96, 96); c.restore(); }
      put(c, lsArt('common', `kitchen_flame_${(f % 2) + 1}`), 39, 120, 44, 24);
    }
    put(c, lsArt('common', 'kitchen_pot'), 37, 92, 48, 40);
    if (fire || (s.phase === 'meal' && heroTeam()?.meal)) {
      c.save();
      c.globalAlpha = 0.55;
      put(c, lsArt('common', `kitchen_steam_${((fire ? f : 0) % 3) + 1}`), 29, 8, 64, 96);
      c.restore();
    }
  }
  function drawCommon(c: CanvasRenderingContext2D, w: number, H: number) {
    const g = heroTeam();
    // 背景（床・壁）。絵が届くまでは仮の色
    const bg = lsArt('common', 'background');
    if (bg) {
      // 背景は 20×16 マス（12-15 納品 ls_entry_doors_cold_v2 の background_16、2倍の PNG）
      c.drawImage(bg, 0, 0, w, H);
    } else {
      c.fillStyle = '#2b333b';
      c.fillRect(0, 0, w, 250);
      c.fillStyle = '#3e454b';
      c.fillRect(0, 250, w, H - 250);
    }
    // 作業台（立って囲む）
    put(c, lsArt('common', 'ls_table_shadow'), 566, 440, 212, 140);
    put(c, lsArt('common', 'ls_table'), 566, 440, 212, 130);
    // 運ばれてきた鍋と、各自の器（食事の間だけ。失敗した時は焦げた鍋）
    if (dishOnTable && s.phase === 'meal') {
      put(c, lsArt('common', heroTeam()?.meal === 'fail' ? 'ls_pot_table_fail' : 'ls_pot_table'), 640, 420, 64, 52);
      for (const [bx, by] of BOWLS) put(c, lsArt('common', 'ls_bowl'), bx, by, 36, 27);
    }
    // 丸椅子（12-15 納品 ls_dining_v1。影は別の絵）
    for (const q of SEATS) {
      const x = q.x * 64 + 4, y = (q.y + 1) * 64 - 66;
      if (!put(c, lsArt('common', 'ls_stool_shadow'), x, y + 48, 56, 20)) {
        c.fillStyle = 'rgba(0,0,0,0.28)';
        c.beginPath(); c.ellipse(q.x * 64 + 34, (q.y + 1) * 64 - 8, 30, 8, 0, 0, Math.PI * 2); c.fill();
      }
      put(c, lsArt('common', 'ls_stool'), x, y, 56, 60);
    }
    // 扉5つ・ランプ・名札・使用済みの札
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    for (const d of DOOR_ORDER) {
      const x = DOOR_X[d] * 64 + 32;
      const used = d !== 'next' && !!g?.used[d as LsRoom];
      // 段階③：このステージにロックされている部屋（鍵の札・ランプ消灯。入れない）
      const closed = d !== 'next' && locked(d as LsLockable);
      put(c, lsArt('common', `door_${DOOR_ART[d] ?? d}_${doorOpen(d) ? 'open' : 'closed'}`), x - 72, 52, 144, 200);
      const lamp = closed || d === 'next' ? 'off' : used ? 'used' : 'free';
      if (lamp !== 'off') {
        const glow = tinted(lsArt('common', 'lamp_glow'), lamp === 'used' ? '#ff3b30' : '#4cd964');
        if (glow) { c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.45; c.drawImage(glow, x + 54 - 32, 66 - 32, 64, 64); c.restore(); }
      }
      put(c, lsArt('common', `lamp_${lamp}`), x + 42, 54, 24, 24);
      // 名札（文字はゲームが書く）。扉の上の壁だと、主人公が下にいる時に画面の上の帯に隠れて見えない（12-14 本人「名札が見えない」）
      // → 生活棟と同じく扉の中央に貼る（扉が少しでも見えていれば名札も見える）
      c.font = 'bold 19px sans-serif';
      const name = roomName(d);
      const nw = Math.max(104, c.measureText(name).width + 30);
      if (!hslice(c, lsArt('common', 'plate_name'), 32, x - nw / 2, 128, nw, 32)) { c.fillStyle = '#d8d2c2'; c.fillRect(x - nw / 2, 128, nw, 32); }
      c.fillStyle = '#2a2622';
      c.fillText(name, x, 145);
      // 使用済みの赤い札・調整中の貼り紙
      if (used || closed) {
        if (!put(c, lsArt('common', closed ? 'tag_closed' : 'tag_used'), x - 40, 176, 80, 28)) { c.fillStyle = closed ? '#c9a640' : '#8a2f2f'; c.fillRect(x - 40, 176, 80, 28); }
        c.font = 'bold 16px sans-serif';
        c.fillStyle = closed ? '#3a2f12' : '#fff';
        c.fillText(closed ? t('ls.rooms.tagClosed') : t('ls.rooms.used'), x, 192);
      }
    }
    // キッチン（左の壁ぎわ）。鍋と火は ls-kitchen-fx
    // 段階③：キッチンがロックされたステージは黒焦げの差分（同じ位置・寸法。調理できない）
    put(c, lsArt('common', locked('kitchen') ? 'kitchen_counter_burnt' : 'kitchen_counter'), 0, 280, 112, 272);
    // 寝室の扉（右の壁）とトイレ（左の壁、キッチンの下）。横の壁の扉は全棟共通で「扉の厚みの板」、開くと部屋の側へ斜めに回る
    //（2026-12-13 本人ルール、tools/sidedoor。12-14 本人「リビングからトイレやシャワーへ行く扉と同じ形に」）。夜は寝室の上のランプが緑
    const night = s.phase === 'next' || s.phase === 'sleep';
    put(c, lsArt('common', `door_bed_rside_${bedOpen() ? 'open' : 'closed'}`), 1208, 228, 80, 312);
    if (night) {
      const glow = tinted(lsArt('common', 'lamp_glow'), '#4cd964');
      if (glow) { c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.45; c.drawImage(glow, 1239 - 32, 175 - 32, 64, 64); c.restore(); }
    }
    put(c, lsArt('common', night ? 'lamp_free' : 'lamp_off'), 1227, 163, 24, 24);
    // 横の壁の扉は分かりにくいので、壁から突き出した大きい看板と名札（12-15 本人。絵は ls_entry_doors_cold_v2）
    // 12-15 本人「看板を壁にぴったり」：看板の金具が扉の板（壁ぎわ）に付く位置。寝室の板は x 1251〜、トイレの板は 〜x 28
    sideSign(c, 'bed_sign_big', 1172, 228, 1155, 308, t('ls.room.bedroom'));
    sideSign(c, 'wc_sign_big', 28, 552, 30, 632, t('ls.wc.sign'));
    put(c, lsArt('common', `door_wc_lside_${wcOpen() ? 'open' : 'closed'}`), -8, 548, 80, 312);
    const busy = wcBusy();
    if (busy) {
      const glow = tinted(lsArt('common', 'lamp_glow'), '#ff3b30');
      if (glow) { c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.45; c.drawImage(glow, 96 - 32, 540 - 32, 64, 64); c.restore(); }
    }
    put(c, lsArt('common', busy ? 'lamp_used' : 'lamp_off'), 84, 528, 24, 24);
    // 段階③：トイレが使えないステージは「使用不可」の札
    if (locked('toilet')) {
      if (!put(c, lsArt('common', 'tag_closed'), 56, 674, 80, 28)) { c.fillStyle = '#c9a640'; c.fillRect(56, 674, 80, 28); }
      c.font = 'bold 15px sans-serif';
      c.fillStyle = '#3a2f12';
      c.fillText(t('ls.rooms.tagOff'), 96, 689, 74);
    }
    drawBottomDoor(c);
    c.textBaseline = 'alphabetic';
  }
  /** 横の壁の看板（80×80）と名札（96×34、文字はゲームが書く） */
  function sideSign(c: CanvasRenderingContext2D, art: string, sx: number, sy: number, px: number, py: number, text: string) {
    put(c, lsArt('common', art), sx, sy, 80, 80);
    if (!put(c, lsArt('common', 'side_sign_plate'), px, py, 96, 34)) { c.fillStyle = '#d8d2c2'; c.fillRect(px, py, 96, 34); }
    let fs = 21;
    c.font = `bold ${fs}px sans-serif`;
    while (fs > 12 && c.measureText(text).width > 80) { fs--; c.font = `bold ${fs}px sans-serif`; }
    c.fillStyle = '#2a2622';
    c.fillText(text, px + 48, py + 18);
  }
  /** 手前の壁と、受付室から入ってくる引き戸（真ん中の 2 マス。開くと左右の壁の中へ滑る）。絵は ls_entry_doors_cold_v2 */
  function drawBottomDoor(c: CanvasRenderingContext2D) {
    const y0 = COMMON_H - 34, y1 = COMMON_H, d0 = 568, d1 = 712, half = (d1 - d0) / 2;
    const band = lsArt('common', 'common_front_wall');
    const lf = lsArt('common', 'common_slide_left'), rt = lsArt('common', 'common_slide_right');
    if (band && lf && rt) {
      c.drawImage(band, 0, y0, 1280, y1 - y0);
      c.save();
      c.beginPath();
      c.rect(d0, y0, d1 - d0, y1 - y0);
      c.clip();
      const off = bottomOpen * half;
      c.drawImage(lf, d0 - off, y0, half, y1 - y0);
      c.drawImage(rt, d0 + half + off, y0, half, y1 - y0);
      c.restore();
      put(c, lsArt('common', 'common_slide_frame'), 560, 984, 160, 40);
      return;
    }
    const wall = c.createLinearGradient(0, y0, 0, y1);
    wall.addColorStop(0, '#d7e2ea');
    wall.addColorStop(0.18, '#8693a0');
    wall.addColorStop(1, '#4b5660');
    c.fillStyle = wall;
    c.fillRect(0, y0, 1280, y1 - y0);
    // 開口部の奥（受付室へ続く暗がり）
    const dark = c.createLinearGradient(0, y0, 0, y1);
    dark.addColorStop(0, '#1b2530');
    dark.addColorStop(1, '#030507');
    c.fillStyle = dark;
    c.fillRect(d0, y0, d1 - d0, y1 - y0);
    // 引き戸 2 枚（開き具合 bottomOpen）
    c.save();
    c.beginPath();
    c.rect(d0, y0, d1 - d0, y1 - y0);
    c.clip();
    const off = bottomOpen * half;
    for (const [x, sgn] of [[d0 - off, -1], [d0 + half + off, 1]] as const) {
      const g = c.createLinearGradient(0, y0, 0, y1);
      g.addColorStop(0, '#e6eef4');
      g.addColorStop(0.2, '#9aa7b2');
      g.addColorStop(1, '#5c6873');
      c.fillStyle = g;
      c.fillRect(x, y0, half, y1 - y0);
      c.fillStyle = 'rgba(20, 28, 36, 0.55)';
      c.fillRect(sgn < 0 ? x + half - 3 : x, y0, 3, y1 - y0);
      c.fillStyle = '#2f3840';
      c.fillRect(sgn < 0 ? x + half - 16 : x + 12, y0 + 12, 4, 14);
    }
    c.restore();
    // 枠
    c.fillStyle = '#39434c';
    c.fillRect(d0 - 8, y0 - 4, 8, y1 - y0 + 4);
    c.fillRect(d1, y0 - 4, 8, y1 - y0 + 4);
  }

  // ---- 寝室（食事の後の夜。lsbed.ts） ----
  const bed = lsBedroom({
    s,
    submit: (m) => { if (!lsValid(s, 'hero', m)) return false; ui.submit(m); afterMove(); return true; },
    name: (id) => name(id),
    say: (id, text) => say(id, text),
    tl: (key, id, vars) => tl(key, id, vars),
    line: (key, id, vars) => tn(`ls.say.${key}`, id, vars),
    whisper: (a, b) => wallScript(a, b),
    left: () => { const lim = lsPhaseMs(s, 'hero'); return lim ? lim - (s.t - s.phaseAt) : 1; },
    rel: (id, o) => rel(id, o),
    save: () => save(),
  });

  // ---- 小部屋（歩いて探す。lsroom.ts） ----
  const rooms = lsRooms({
    s,
    submit: (m) => ui.submit(m),
    after: () => afterMove(),
    backToCommon: (room: LsSmallRoom) => {
      placeIn(game, 'hero', LS_COMMON, { x: DOOR_X[room], y: 5 });
      game.actors.hero.pos.dir = 'down';
      applyRules();
      requestRender();
      heroBack(room);
    },
    left: () => { const lim = lsPhaseMs(s, 'hero'); return lim ? lim - (s.t - s.phaseAt) : 1; },
    bag: () => openBag(),
    closeBag: () => closeBags(),
  });
  // ---- 変電室（端末。lsinfo.ts。12-14 段階②） ----
  const info = lsInfoRoom({
    s,
    submit: (m) => ui.submit(m),
    after: () => afterMove(),
    backToCommon: () => {
      placeIn(game, 'hero', LS_COMMON, { x: DOOR_X.info, y: 5 });
      game.actors.hero.pos.dir = 'down';
      applyRules();
      requestRender();
      heroBack('info');
    },
    left: () => { const lim = lsPhaseMs(s, 'hero'); return lim ? lim - (s.t - s.phaseAt) : 1; },
    bag: () => openBag(),
    closeBag: () => closeBags(),
    name,
    line: (key, id, vars) => tn(`ls.say.${key}`, id, vars),
    rel: (id, o) => rel(id, o),
    regard: (id) => {
      const v = lsTrustOf(lsView(s, id), ctx(id), 'hero');
      return { trust: v >= 60 ? 'high' : v < 25 ? 'low' : 'mid', friend: id === 'hero' || !G.state ? 0 : friendOf(G.state, id) };
    },
  });
  /** 原案500（帰室時の反応）：先に戻っていた仲間の1人が、戻った主人公に一言（見て分かることだけ） */
  function heroBack(room: LsRoom) {
    const g = heroTeam();
    if (dead || !g || s.phase !== 'rooms') return;
    const sp = lsAlive(s, g).find((x) => x !== 'hero' && (s.p[x].out || s.p[x].room === 'stay') && hashOf(x, 20) % 2 === 0);
    if (!sp) return;
    window.setTimeout(() => !dead && say(sp, tl(lsKey('back', lsDanger(s.p.hero.g) === 'danger' && 'danger', room === 'info' && 'info', ...rel(sp, 'hero').filter((x) => x === 'lover' || x === 'close' || x === 'distrust')), sp, { room: roomName(room) })), 900);
  }
  /** 小部屋か変電室の中（共用部屋の操作を止める） */
  const inSide = () => rooms.active() || info.active();

  // ---- 台詞 ----
  /** 寝る所のやり取り（一緒に寝る返事・断り・外された人）：この返事で朝へ切り替わる事もあるので、待たせず寝室の中で言わせる。押すまで消えない（lsbed の night） */
  const bedSay = (id: CharId, text: string): void => { if (bed.active()) bed.speak(id, text, 3400, undefined, true); else say(id, text); };
  const say = (id: CharId, text: string, least = 3200): void => {
    if (id === 'hero' || !text) return;
    const ms = bubbleMs(text, least);
    // 寝室で最後のつぶやきを聞いている間に始まった次のステージの一言は、共用部屋に戻ってから
    if (nightWait) { void nightWait.then(() => window.setTimeout(() => !dead && say(id, text, ms), 900)); return; }
    if (bed.active() && s.phase !== 'sleep') { window.setTimeout(() => !dead && say(id, text, ms), 300); return; } // 朝へ切り替わった直後（まだ間に入る前）
    // 寝室の中は寝室の絵の吹き出しに（横になっている人は顔の上）
    if (bed.active()) { bed.speak(id, text, least); return; } // 寝室は全文を一度に出すので延ばさない
    // 同じ文を2人が同時に言わない（口調の型が同じ人どうし）。後の人は黙る
    for (const [o, l] of lines) if (o !== id && l.text === text && l.until > game.simTime) return;
    if (chatOn()) pushChat({ who: id, text });
    // 同じ人の前の一言がまだ出ている間は、消えてから次を出す（「好きに見るといい」が半分で次の一言に替わっていた。2026-12-24 本人）
    const cur = lines.get(id);
    if (cur && cur.until > game.simTime && cur.text !== text) {
      const q = queued.get(id) ?? [];
      queued.set(id, [...q, { text, ms, stage: s.stage }].slice(-2)); // たまったら古い物から流す
      return;
    }
    showLine(id, text, ms);
  };
  const queued = new Map<CharId, { text: string; ms: number; stage: number }[]>();
  function showLine(id: CharId, text: string, ms: number) {
    lines.set(id, { text, until: game.simTime + ms });
    const a = game.actors[id];
    if (a) a.bubble = { text, until: game.simTime + ms };
  }
  /** 待たせていた一言を出す。寝室へ移った後・次のステージ・倒れた人の分は出さない */
  function drainLines() {
    if (!queued.size) return;
    if (bed.active()) { queued.clear(); return; }
    for (const [id, q] of [...queued]) {
      if ((lines.get(id)?.until ?? 0) > game.simTime) continue;
      const x = q.shift();
      if (!q.length) queued.delete(id);
      if (x && x.stage === s.stage && s.p[id]?.alive) showLine(id, x.text, x.ms);
    }
  }
  /**
   * 弱った口調（設計書 8 章）：不安＝最初の一文だけ・「！」を落とす、危ない＝途切れる（「……」で始まって終わる）。
   * 人ごとの言い回し（④の #weak・#dying の札）が入るまでの共通の形。最後の一言は元から途切れているのでそのまま。
   */
  const tl = (key: string, id: CharId, vars?: Record<string, string | number>) => {
    const text = tn(`ls.say.${key}`, id, vars);
    if (id === 'hero' || key.startsWith('last.') || !s.p[id]?.alive || !arena()) return text;
    // 頼みごと（行かせて・限界）は、弱っていても頼みの文まで言う（1文目だけだと「給水所の数字が危ない。」で頼みが消えていた。12-16 通し）
    // 報告への感想も同じ（1文目だけだと「ココの水3。」で、少ないのか助かるのかが消えていた。2026-12-24）
    if (/^(ev\.(start\.need|end\.low)|react\.|share)/.test(key)) return lsDanger(s.p[id].g) === 'safe' ? text : text.replace(/！/g, '。').replace(/!+/g, '.');
    return lsWeakSpeech(text, lsDanger(s.p[id].g));
  };
  /** 「バッグを見せ合う」で相手が言う数：見せた中身そのもの（二重底の1つは言わない。前は、誰でもいつも「乾パン、あと二つ」と言っていた。2026-12-25） */
  const shareLine = (id: CharId) => {
    const e = [...(s.events[s.p[id].team] ?? [])].reverse().find((x) => x.kind === 'share' && x.stage === s.stage && (x.who === id || x.to === id));
    const bag = fixBag(e ? (e.who === id ? e.bag : e.bag2) : s.p[id].bag);
    return bagSum(bag) > 0 ? tl('share', id, { items: itemsText(bag) }) : tl('share.none', id);
  };
  /** 話し手から相手への間柄の札（lssay.ts） */
  const rel = (id: CharId, o: CharId) => lsRelTags(s, game, ctx, id, o);
  const lineOf = (id: CharId) => {
    const l = lines.get(id);
    return l && l.until > game.simTime ? l.text : null;
  };
  const w0 = (id: CharId) => { const w = walk.get(id); return !!w && (w.state === 'toWc' || w.state === 'wc'); };
  /**
   * 丸椅子の割り当て（チームの並び → 椅子の番号）。12-16 本人：空いている椅子に座る・重ならない。
   * 主人公が卓に来た時に、近い空いた椅子を主人公の席にして、仲間は残りの椅子へ歩く。
   */
  const seatPerm = [0, 1, 2];
  const seatI = (id: CharId) => {
    const g = heroTeam();
    const k = g ? g.ids.indexOf(id) : -1;
    return k < 0 ? 0 : seatPerm[k] ?? k;
  };
  /** 仲間が座っている・その椅子のマスに立っている椅子（主人公の分は除く） */
  const seatTaken = (j: number) => (heroTeam()?.ids ?? []).some((id) => id !== 'hero' && s.p[id]?.alive && seatI(id) === j && (!!game.actors[id]?.seat || (game.actors[id]?.pos.x === SEATS[j].x && game.actors[id]?.pos.y === SEATS[j].y)));
  /** 主人公からいちばん近い空いた椅子（距離つき） */
  function freeSeatNear(): { j: number; d: number } | null {
    const hp = game.actors.hero?.pos;
    if (!hp || hp.room !== LS_COMMON) return null;
    let best: { j: number; d: number } | null = null;
    for (let j = 0; j < SEATS.length; j++) {
      if (j !== seatI('hero') && seatTaken(j)) continue;
      const d = Math.hypot(hp.x - SEATS[j].x, hp.y - SEATS[j].y);
      if (!best || d < best.d) best = { j, d };
    }
    return best;
  }
  /** 卓へ歩かないまま時間が来た：空いた丸椅子まで自分で歩く（離れた所に立ったまま報告の卓が開いていた。2026-12-24）。スティックを動かせば止まる */
  function walkHeroToSeat() {
    const hero = game.actors.hero;
    const f = freeSeatNear();
    if (!f || hero.seat || inWc) return;
    setPathTo(game, hero, SEATS[f.j].x, SEATS[f.j].y);
  }
  /** その丸椅子を主人公の席にする（そこへ戻るはずだった仲間とは席を入れ替える） */
  function assignHeroSeat(j: number) {
    const hk = heroTeam()?.ids.indexOf('hero') ?? -1;
    if (hk < 0 || seatPerm[hk] === j) return;
    const mk = seatPerm.indexOf(j);
    if (mk >= 0) seatPerm[mk] = seatPerm[hk];
    seatPerm[hk] = j;
  }
  /** 小部屋から戻って、これから卓に着く所（報告の前） */
  const toSit = () => arenaOn && !dead && heroAlive() && !inWc && !game.actors.hero?.seat && game.actors.hero?.pos.room === LS_COMMON && ((s.phase === 'rooms' && !!s.p.hero.out) || (s.phase === 'declare' && backWalk === 1));
  const nearTable = (r: number) => { const p = game.actors.hero.pos; return Math.hypot(p.x - TABLE_C.x, p.y - TABLE_C.y) <= r; };
  /**
   * 右下の丸い行動ボタンの「座る」（2026-12-24 本人の録画：停電の中で椅子のすぐ横に立っても何も出ず、卓のまわりを回っていた）。
   * 卓のまわりならどこに立っていても、どちらを向いていても出す。押すと空いた丸椅子まで歩いて座る（瞬間移動はさせない）
   */
  function seatAct(): { act: string; prompt: string; run: () => void } | null {
    if (busy || seatGo || kitchenOpen || !toSit() || !nearTable(3.7) || !freeSeatNear()) return null;
    return { act: t('act.sit'), prompt: t('prompt.sit'), run: goSeat };
  }
  function goSeat() {
    const hero = game.actors.hero;
    const f = freeSeatNear();
    if (!f || hero.seat) return;
    assignHeroSeat(f.j);
    seatGo = setPathTo(game, hero, SEATS[f.j].x, SEATS[f.j].y);
    if (!seatGo) claimHeroSeat(1.6);
  }
  /** 丸椅子へ歩いている間（毎フレーム）：着いたら座る。自分で動かしたらやめる */
  function stepSeatGo() {
    if (!seatGo) return;
    const hero = game.actors.hero;
    if (!toSit() || heroPushing()) { seatGo = false; return; }
    if (hero.step || hero.path.length) return;
    seatGo = false;
    sitAt('hero');
    if (!hero.seat) claimHeroSeat(1.6); // 途中で仲間とぶつかって止まった
  }
  /**
   * 主人公が卓に座って待っている間（2026-12-24 本人の録画：3人とも卓にいるのに、残り時間が切れるまで会議が始まらなかった）。
   * 席に戻った仲間は考える間を短くし、自分のチームの用が全部済んだら、ほかのチームの決定を早送りして報告へ。
   * 主人公に話がある仲間がいる時は、先にその話を聞く（会場の talkNow で向こうから話しかけてくる）
   */
  function hurryTable() {
    if (s.phase !== 'rooms' || !heroAlive() || !s.p.hero.out || !game.actors.hero?.seat || inWc || topLayer()) { settleAt = 0; waitSince = 0; return; }
    const al = mates().filter((id) => s.p[id]?.alive);
    const pend = lsPending(s);
    for (const id of al) if (pend.includes(id) && s.p[id].out && atSeat(id)) nextAt.set(id, Math.min(nextAt.get(id) ?? 0, s.t + 500));
    const away = al.find((id) => pend.includes(id) && !atSeat(id));
    if (!away) waitSince = 0;
    else if (!waitSince) waitSince = s.t;
    else if (s.t - waitSince > 1200 && waitToldStage !== s.stage) { waitToldStage = s.stage; toast(t('ls.back.wait', { name: name(away) }), 'info', 3200); }
    if (pend.includes('hero') || al.some((id) => pend.includes(id))) { settleAt = 0; return; }
    if (!settleAt) settleAt = s.t;
    else if (s.t - settleAt >= 250) { settleAt = s.t + 2000; fastForward(); }
  }
  /** 会話の窓が開いている（相手の返事を読み終える前に、報告の画面をかぶせない） */
  // バッグを見せ合う画面を見ている間も、話の途中（報告の画面を上に重ねない）
  const talkOpen = () => !!shareClose || ['talk', 'choose', 'confirm'].includes(topLayer()?.name ?? '');
  /** 主人公を近い空いた椅子に座らせる（その椅子を主人公の席にして、仲間の割り当てを入れ替える） */
  function claimHeroSeat(maxD: number): boolean {
    const g = heroTeam();
    const hero = game.actors.hero;
    if (!g || !hero || hero.pos.room !== LS_COMMON) return false;
    if (hero.seat) return true;
    const f = freeSeatNear();
    if (!f || (f.d > maxD && !nearTable(1.8))) return false;
    assignHeroSeat(f.j);
    hero.path = []; hero.step = undefined;
    placeIn(game, 'hero', LS_COMMON, SEATS[f.j]);
    sitAt('hero');
    seatTeam();
    return true;
  }
  const atSeat = (id: CharId) => {
    const g = heroTeam();
    const i = g ? g.ids.indexOf(id) : -1;
    const a = game.actors[id];
    return i >= 0 && !a.step && !a.path.length && a.pos.x === SEATS[seatI(id)].x && a.pos.y === SEATS[seatI(id)].y;
  };
  /** 主人公のチームの NPC が、卓に戻った後の過ごし方を決めた（トイレへ歩く・主人公への密談は近づいて話す） */
  function onNpcChat(id: CharId, m: Extract<LsMove, { t: 'chat' }>) {
    if (m.toilet) walk.set(id, { state: 'toWc', room: 'stay', until: 0 });
    if (m.to && m.to !== 'hero') nextAt.set(m.to, Math.max(nextAt.get(m.to) ?? 0, s.t + 1500));
  }

  /** チームの新しい出来事を台詞にする（実際にあったことだけに触れる） */
  function voiceEvents() {
    const g = heroTeam();
    if (!g) return;
    const ti = s.p.hero.team;
    const evs = s.events[ti] ?? [];
    for (; seenEvents < evs.length; seenEvents++) {
      const e = evs[seenEvents];
      if (e.vis && !e.vis.includes('hero')) continue;
      const other = (not: CharId[]) => lsAlive(s, g).find((x) => x !== 'hero' && !not.includes(x));
      // 会話の画面：出来事の帯（分け方は1人1枚の札にまとめる）
      if (e.stage === s.stage) {
        if ((e.kind === 'gave' || e.kind === 'withheld') && e.who) {
          if (!chat.some((l) => l.kind === 'give' && l.from === e.who)) pushChat({ who: null, text: eventText(e, name) ?? '', kind: 'give', from: e.who });
          if (e.kind === 'withheld') pushChat({ who: null, text: eventText(e, name) ?? '', kind: 'sys' });
        } else if (CHAT_SYS.has(e.kind)) { const tx = eventText(e, name); if (tx) pushChat({ who: null, text: tx, kind: 'sys' }); }
      }
      switch (e.kind) {
        case 'medicine': if (e.who === 'hero' && e.stage === s.stage) { const tx = eventText(e, name); if (tx) toast(tx, 'info', 3000); } break;
        case 'power': if (e.stage === s.stage && e.n) Sound.se('lsBreaker'); break;
        case 'box': { const sp = other([]); if (sp) say(sp, tl('boxFull', sp)); break; }
        case 'boxEmpty': { const sp = other([]); if (sp) say(sp, tl('boxEmpty', sp)); Sound.se('error'); break; }
        case 'defied': { const sp = other([e.who!]); if (sp) say(sp, tl(lsKey('react.defied', ...rel(sp, e.who!)), sp, { room: roomName(s.p[e.who!].plan ?? 'stay') })); break; }
        case 'lockedOut': if (e.who) say(e.who, tl('locked', e.who)); break;
        case 'showAsk': if (e.who) say(e.who, tl('ask', e.who)); break;
        case 'shown': if (e.who) { say(e.who, tl('show', e.who)); if (heroAlive() && e.to === 'hero') window.setTimeout(() => !dead && !deathOpen && heroAlive() && showBagOf(e.who!, e), 900); } break;
        case 'refused': if (e.who) say(e.who, tl('refuse', e.who)); break;
        case 'infoLie': if (e.to && e.to !== 'hero' && e.who && !e.n) say(e.to, tl('infoLie', e.to, { name: name(e.who) })); Sound.se('error'); break;
        case 'stash': { const sp = e.to && e.to !== 'hero' ? e.to : other([e.who!]); if (sp) say(sp, tl('stash', sp)); Sound.se('error'); break; }
        case 'clean': if (e.to) say(e.to, tl('clean', e.to)); if (e.who) setTimeout(() => !dead && say(e.who!, tl('suspected', e.who!)), 1600); break;
        case 'appeal': if (e.who) say(e.who, tl(`appeal.${e.reason ?? 'team'}`, e.who, { item: t(`ls.item.${e.item ?? 'water'}`) })); break;
        case 'gave': if (e.to) say(e.to, tl(lsKey('thanks', ...(e.who ? rel(e.to, e.who) : [])), e.to)); break;
        case 'withheld': if (e.who) say(e.who, tl(lsKey('giveNo', lsDanger(s.p[e.who].g) !== 'safe' && 'need', ...(e.to ? rel(e.who, e.to) : [])), e.who)); break;
        // 原案500：人前で口にした（見ていた1人の一言）・知っている数より多く口にした
        case 'ate': { if (!e.who) break; const sp = other([e.who]); if (sp && hashOf(sp, 3) % 3 === 0) say(sp, tl(lsKey('ate.see', lsDanger(s.p[e.who].g) !== 'safe' && 'need', s.stage >= LS_STAGES && 'last', ...rel(sp, e.who)), sp, { name: name(e.who) })); break; }
        case 'ateStash': { if (!e.who) break; const sp = other([e.who]); if (sp) say(sp, tl(lsKey('ate.over', ...rel(sp, e.who)), sp, { name: name(e.who) })); break; }
        // 上着を着た・カイロを使った（本人のつぶやき、主人公なら仲間の一言）
        case 'wear': { if (!e.who) break; if (e.who !== 'hero') { if (hashOf(e.who, 4) % 2 === 0) say(e.who, tl('wear.self', e.who)); break; } const sp = other([]); if (sp) say(sp, tl(lsKey('wear.see', lsDanger(s.p[sp].g) !== 'safe' && s.p[sp].g.t < 40 && 'envy', ...rel(sp, 'hero')), sp)); break; }
        case 'warm': { if (!e.who) break; if (e.who !== 'hero') { say(e.who, tl(lsKey('warm.self', s.p[e.who].g.t < 25 && 'danger'), e.who)); break; } const sp = other([]); if (sp && hashOf(sp, 6) % 2 === 0) say(sp, tl(lsKey('warm.see', s.p[sp].g.t < 35 && 'ask', ...rel(sp, 'hero')), sp)); break; }
        // 卓で内緒話をしていた2人（3人目に見えた）。主人公が2人のどちらかなら、3人目の一言
        case 'whisper': { const third = lsAlive(s, g).find((x) => x !== e.who && x !== e.to); if (third && third !== 'hero' && (e.who === 'hero' || e.to === 'hero')) say(third, tl(lsKey('whisper.see', ...rel(third, 'hero')), third)); break; }
        case 'pactKept': if (e.to && e.to !== 'hero' && e.who === 'hero') say(e.to, tl('pactKept', e.to)); break;
        // 申告した数を卓に出せなかった
        case 'short': { if (!e.who) break; if (e.who !== 'hero') say(e.who, tl('short.self', e.who)); const sp = other([e.who]); if (sp) window.setTimeout(() => !dead && say(sp, tl(lsKey('short.see', ...rel(sp, e.who!)), sp, { name: name(e.who!) })), 1500); break; }
        // 倒れた人のリュックが開いた（中身は残った人で分ける）。報告より多く入っていたら、それにも触れる
        case 'bagOpened': { if (!e.who) break; const sp = other([e.who]); if (sp) window.setTimeout(() => !dead && say(sp, tl(lsKey('inherit', (e.n ?? 0) > 0 && 'hidden', ...rel(sp, e.who!)), sp, { name: name(e.who!) })), 2600); break; }
        // 調理できなかった（キッチンが使えない・食材がない）
        case 'noCook': { const sp = other([]); if (sp) say(sp, tl(lsKey('cook.cannot', (heroTeam()?.locks ?? []).includes('kitchen') ? 'locked' : (e.n ?? 0) > 0 ? 'nobody' : 'none'), sp)); break; }
        case 'chilled':
          Sound.se('lsWind');
          // 共用部屋の温度が下げられた：全員の体温が落ちるのを大画面で（寝室の分は朝にまとめて）
          if (e.stage === s.stage && e.gauges && heroAlive()) window.setTimeout(() => { if (!dead && !deathOpen) void lsShowVitals([{ head: t('ls.vital.chill'), why: [t('ls.vital.why.common')], rows: e.gauges!.map((x) => ({ id: x.id, before: lsG4(x.b), after: lsG4(x.a) })) }]); }, 700);
          break;
        // 仲間に魔法瓶の温かい飲み物を分けてもらった
        case 'thermos': if (e.to === 'hero' && e.who !== 'hero' && e.gauges) void lsShowGain(t('ls.ev.thermosTo', { name: name(e.who!), to: name('hero') }), e.gauges.map((x) => ({ id: x.id, before: lsG4(x.b), after: lsG4(x.a) }))); break;
        // 段階③：食後に体調を崩した（誰が混ぜたかは出ない）。本人のつぶやきと、見ていた1人の一言
        case 'sick': {
          Sound.se('lsShiver');
          if (e.who && e.who !== 'hero') say(e.who, tl('sick', e.who));
          const seen = lsAlive(s, g).find((id) => id !== 'hero' && id !== e.who);
          // 見ていた人：親しければ心配、作った人を疑っていれば作った人に聞く、ほかは様子を見る（誰が混ぜたかは誰にも分からない）
          const cook = g.cook && g.cook !== e.who && g.cook !== seen ? g.cook : null;
          if (seen && e.who) window.setTimeout(() => say(seen, tl(lsKey('sickSeen', ...rel(seen, e.who!).filter((x) => x === 'close' || x === 'lover'), cook && rel(seen, cook).includes('distrust') && 'askCook', hashOf(seen, 7) % 2 === 0 && 'calm'), seen, { name: name(e.who!), cook: cook ? name(cook) : '' })), 1600);
          break;
        }
        // 仲間が倒れた：残った仲間の一言（間柄で変わる）
        case 'died': {
          Sound.se('lsCollapse');
          if (!e.who || e.who === 'hero') break;
          const sp = other([e.who]);
          if (sp) window.setTimeout(() => !dead && say(sp, tl(lsKey('died', ...rel(sp, e.who!), hashOf(sp, 9) % 2 === 0 && 'calc'), sp, { name: name(e.who!) })), 1400);
          break;
        }
        case 'meal': {
          Sound.se('lsDishes');
          const cook = e.who;
          // 作った人：失敗したら謝る（主人公は自分で）
          if (cook && cook !== 'hero' && e.reason === 'gauge') say(cook, tl('cookSorry', cook));
          for (const id of lsAlive(s, g)) {
            if (id === 'hero' || id === cook || hashOf(id) % 2 !== 0) continue;
            const r = cook ? rel(id, cook) : [];
            const key = e.reason === 'gauge' ? (hashOf(id, 5) % 2 ? 'mealFew' : lsKey('mealFail', r.includes('distrust') && 'doubt', (r.includes('close') || r.includes('lover')) && 'soft'))
              : lsKey('mealOk', cook && hashOf(id, 8) % 2 === 0 && 'cook', lsAlive(s, g).length <= 2 && 'few');
            window.setTimeout(() => !dead && say(id, tl(key, id, { name: cook ? name(cook) : '' })), cook && cook !== 'hero' && e.reason === 'gauge' ? 1700 : 0);
          }
          break;
        }
        case 'pactBroken': if (e.to) say(e.to, tl('pactBroken', e.to)); break;
        case 'cookBy': if (e.who && e.who !== 'hero') say(e.who, tl(s.p[e.who].cv === 'vol' ? 'cookVol' : 'cookYes', e.who)); break;
        case 'cookRefused': if (e.who) say(e.who, tl('cookNo', e.who)); break;
        case 'toilet': {
          if (!e.who || e.who === 'hero') break;
          const sp = other([e.who]);
          if (sp && ((s.p[e.who].wc ?? 0) >= 2 || ((e.n ?? 0) > 0 && hashOf(sp, s.stage) % 2 === 0))) setTimeout(() => !dead && say(sp, tl((s.p[e.who!].wc ?? 0) >= 2 ? 'wcLong' : 'wcShrink', sp)), 2200);
          break;
        }
        case 'share':
          if (e.who && e.who !== 'hero' && e.to === 'hero') say(e.who, shareLine(e.who));
          if (e.who === 'hero' || e.to === 'hero') showShare(e);
          break;
        // 抗議の決着：3人目の一言・渡した人／通らなかった人の一言
        case 'sided': if (e.who && e.who !== 'hero' && e.to) say(e.who, tl(e.about && s.p[e.to]?.appeal?.to === e.about ? 'side.from' : 'side.to', e.who, { name: name(e.to) })); break;
        case 'protestWon': if (e.to && e.to !== 'hero') setTimeout(() => !dead && say(e.to!, tl('protest.give', e.to!, { item: itemName(e.item ?? 'water') })), 1200); break;
        case 'protestLost': if (e.who && e.who !== 'hero') setTimeout(() => !dead && say(e.who!, tl('protest.lost', e.who!)), 1200); break;
        case 'yielded': if (e.to && e.to !== 'hero' && e.who === 'hero') say(e.to, tl('dup.thanks', e.to)); break;
        // 寝室：一緒に寝るのを受けた・断った・外された（12-14 極寒）
        // 寝室の中の一言は寝室の絵の吹き出しに（横になっている人は顔の上）
        case 'bedShare': if (e.to && e.to !== 'hero') bedSay(e.to, tl(lsKey('bed.yes', ...rel(e.to, e.who!), hashOf(e.to, 10) % 2 === 0 && 'reason'), e.to, { name: name(e.who!) })); break;
        case 'bedRefused': if (e.who && e.who !== 'hero') bedSay(e.who, tl(lsKey('bed.no', ...rel(e.who, e.to!).filter((x) => x === 'distrust' || x === 'rival'), hashOf(e.who, 11) % 2 === 0 && 'space'), e.who, { name: name(e.to!) })); break;
        case 'leftOut': {
          if (!e.who || e.who === 'hero') break;
          // 外された人：2人のどちらかと親しければ焼きもち、信用していなければ疑い、ほかは寒さか割り切り
          const pair = lsAlive(s, g).filter((x) => x !== e.who);
          const r = pair.flatMap((x) => rel(e.who!, x));
          bedSay(e.who, tl(lsKey('bed.left', (r.includes('close') || r.includes('lover')) && 'jealous', r.includes('distrust') && 'doubt', hashOf(e.who, 12) % 2 === 0 ? 'cold' : 'calm'), e.who));
          break;
        }
        case 'heater': if (e.who) { const sp = lsAlive(s, g).find((x) => x !== 'hero' && x !== e.who); if (sp) window.setTimeout(() => !dead && say(sp, tl('heater.thanks', sp, { name: name(e.who!) })), 1800); } break;
        // 外された人が2人の足元で一言（主人公も。2人の頭の上に出す）
        case 'visit': bed.onVisit(e); break;
        default: break;
      }
    }
  }
  /** 申告が公開された時の反応（仲間ひとりずつに、誰か1人がひとこと） */
  function reactDeclares() {
    const g = heroTeam();
    if (!g) return;
    // 収穫の報告：数を出し終わったら、1人ずつ部屋の色の吹き出しで（12-14 本人）
    pushChat({ who: null, text: t('ls.report.open'), kind: 'sys' });
    for (const id of g.ids) if (s.p[id].alive && s.p[id].decl) pushChat({ who: id, text: '', kind: 'report', from: id });
    const al = lsAlive(s, g);
    for (const id of al) {
      const p = s.p[id];
      if (!p.decl || !(p.room === 'water' || p.room === 'food')) continue;
      const water = p.room === 'water';
      const sp = al.find((x) => x !== id && x !== 'hero');
      if (!sp) continue;
      // 幅は撤去（12-14 極寒）。少ない・多いの感じ方だけ（水は2本以下、食料は0で「少ない」）。
      // 食糧庫は乾パン・缶詰・調理する物をまとめて「食料」（12-14 本人：「乾パン0？」より「食料0？」）
      const n = water ? p.decl.water : p.decl.bread + p.decl.can + p.decl.cook;
      say(sp, tl(n <= (water ? 2 : 0) ? 'react.low' : 'react.good', sp, { n: getLang() === 'ja' ? `${name(id)}の${t(water ? 'ls.item.water' : 'ls.word.food')}${n}` : `${name(id)}'s ${t(water ? 'ls.item.water' : 'ls.word.food')} ${n}` }));
    }
  }
  /** 原案500（寝室への移動）：夕食の後、仲間の1人が寝室の話をする（眠い・寒い・言い合いの後） */
  function toBedLine() {
    const g = heroTeam();
    if (dead || !g || s.phase !== 'next') return;
    const sp = lsAlive(s, g).find((x) => x !== 'hero' && hashOf(x, 19) % 2 === 0) ?? lsAlive(s, g).find((x) => x !== 'hero');
    if (!sp) return;
    const p = s.p[sp];
    const fought = (s.events[s.p.hero.team] ?? []).some((e) => e.stage === s.stage && (e.kind === 'protestWon' || e.kind === 'withheld' || e.kind === 'pactBroken' || e.kind === 'stash'));
    window.setTimeout(() => !dead && s.phase === 'next' && say(sp, tl(lsKey('tobed', p.g.r < 35 && 'tired', p.g.t < 35 && 'cold', fought && 'after', s.stage === LS_STAGES - 1 && 'late'), sp)), 2400);
  }
  /** 最後の一言（関係と直前の行動で変わる） */
  function lastWords(id: CharId): string {
    const gave = [...s.debts].reverse().find((d) => d.to === id && d.kind === 'gave');
    const withheld = [...s.debts].reverse().find((d) => d.to === id && (d.kind === 'withheld' || d.kind === 'pactBroken'));
    const opened = (s.events[s.p[id].team] ?? []).find((e) => e.kind === 'bagOpened' && e.who === id && e.stage === s.p[id].died);
    if (opened?.n) return tl('last.self', id);
    if (gave) return tl('last.thanks', id, { name: gave.from === 'hero' ? t('cin.me') === '私' ? 'あなた' : name(gave.from) : name(gave.from) });
    if (withheld) return tl('last.grudge', id, { name: withheld.from === 'hero' ? 'あなた' : name(withheld.from) });
    // 原案500（失格本人の反応）：仲間が 2 人とも残っていれば託す一言（「残った 2 人」と言うので 1 人の時は出さない）、ほかは悔しさか、何がいけなかったのか
    const team = s.teams[s.p[id].team];
    const left = team ? lsAlive(s, team).filter((x) => x !== id) : [];
    return tl(lsKey('last.plain', left.length > 1 && hashOf(id, 14) % 2 === 0 && 'team', hashOf(id, 15) % 2 === 0 ? 'why' : 'regret'), id);
  }

  // ---- 卓の窓 ----
  function closeBoard() {
    if (board) closeLayer(board);
    board = undefined;
    boardEl = undefined;
    boardKey = '';
  }
  function openBoard() {
    if (dead || board || inSide() || busy) return;
    for (const c of [...peekPanes]) c();
    boardEl = h('div', { class: 'ls-overlay' });
    board = openLayer(boardEl, { name: 'lsBoard', pausesClock: false, onCancel: () => closeBoard() });
    paintBoard(true);
  }
  function paintBoard(force = false) {
    if (!boardEl) return;
    const v = lsView(s, 'hero');
    const ls = [...lines.entries()].filter(([, l]) => l.until > game.simTime).map(([id, l]) => `${id}:${l.text}`).join('|');
    const lim = lsPhaseMs(s, 'hero');
    const time = lim ? fmtTime(Math.max(0, lim - (s.t - s.phaseAt))) : '';
    const key = `${s.seq}|${ls}|${JSON.stringify(ui.local)}|${chat.length}|${choiceSeq}|${time}`;
    if (!force && key === boardKey) return;
    boardKey = key;
    const nb = lsBoard(v, boardOpts(time));
    // 置き換えずに違う所だけ直す（新しい発言のたびに画面が消えたり映ったりしていた。12-14 本人）。チャットは新しい行が出たら下へ
    const old = boardEl.firstElementChild;
    const log0 = old?.querySelector('.ls-c-log');
    const atEnd = !log0 || log0.scrollHeight - log0.scrollTop - log0.clientHeight < 40;
    if (old && old.className === nb.className) lsMorph(old, nb);
    else boardEl.replaceChildren(nb);
    const log = boardEl.querySelector('.ls-c-log');
    if (log && (atEnd || log !== log0)) requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });
  }
  function boardOpts(time: string) {
    return { act, name, local: ui.local, rerender: () => paintBoard(true), line: lineOf, inHall: true, close: closeBoard, kitchen: () => void heroKitchen(), chat: chatStage === s.stage ? chat : [], time, choices, decide, team: () => openTeam(), bag: () => openBag(), fullChat: () => openChatFull() };
  }
  /** チャットの全画面（そのステージの発言を全部） */
  function openChatFull() {
    Sound.se('select');
    openPane((close) => {
      const v = lsView(s, 'hero');
      const log = lsChatLog(v, chatStage === s.stage ? chat : [], boardOpts(''));
      requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });
      return [h('h2', null, t('ls.chat.full'), button('×', close, { small: true, kind: 'ghost', cls: 'ls-x' })), log];
    }, 'ls-chatfull');
  }
  function act(m: LsMove) {
    if (dead || !lsValid(s, 'hero', m)) { Sound.se('error'); return; }
    ui.submit(m);
    const said = heroLine(m);
    if (said) pushChat({ who: 'hero', text: said });
    Sound.se(m.t === 'ready' || m.t === 'declare' || m.t === 'give' ? 'confirm' : 'select');
    afterMove();
    paintBoard(true);
  }
  /** 主人公の選んだことを、会話の画面に自分の発言として残す */
  function heroLine(m: LsMove): string | null {
    switch (m.t) {
      case 'ask': return m.to ? t('ls.me.show', { name: name(m.to) }) : t('ls.me.believe');
      case 'answer': return t(m.yes ? 'ls.me.showYes' : 'ls.me.showNo');
      case 'give': return t('ls.me.give');
      case 'appeal': return m.to ? t(`ls.me.protest.${m.reason ?? 'team'}`, { name: name(m.to), item: itemName(m.item ?? 'water') }) : t('ls.me.accept');
      case 'side': return t(m.pick === 'from' ? 'ls.me.sideFrom' : 'ls.me.sideTo', { name: name(m.pick === 'from' ? m.from : ((heroTeam()?.protests ?? []).find((x) => x.from === m.from)?.to ?? m.from)) });
      case 'cookVote': if (locked('kitchen')) return m.vote === 'vol' ? t('ls.me.fuel') : null; return m.vote === 'vol' ? t('ls.me.cookVol') : m.vote === 'pass' ? t('ls.me.cookPass') : t('ls.me.cookRec', { name: name(m.vote) });
      case 'cookReply': return t(m.yes ? 'ls.me.cookYes' : 'ls.me.cookNo');
      case 'snack': return null;
      default: return null;
    }
  }
  function npcAct(id: CharId, m: LsMove): boolean {
    if (!lsValid(s, id, m)) return false;
    lsSubmit(s, id, m);
    afterMove();
    return true;
  }
  function afterMove() {
    // 主人公が卓に戻った（または残った）：過ごし方は歩いて決める（密談は話しかけて、トイレは左の壁へ）。エンジンには「何もしない」を出しておく
    if (s.phase === 'rooms' && heroAlive() && s.p.hero.out && !s.p.hero.chat && lsValid(s, 'hero', { t: 'chat', to: null })) lsSubmit(s, 'hero', { t: 'chat', to: null });
    voiceEvents();
    save();
  }

  // ---- 場面の切り替わり ----
  function onScene() {
    const key = `${s.stage}:${s.phase}`;
    if (key === sceneKey) return;
    const prev = sceneKey;
    sceneKey = key;
    nextAt.clear();
    ui.local = {};
    const heroIds = new Set(heroTeam()?.ids ?? []);
    for (const id of npcs) {
      // 主人公のチームは考える間（1.5〜5秒）、ほかのチームは見えない所で早めに
      const base = heroIds.has(id) ? 1500 + (hashOf(id) % 8) * 450 : 400 + (hashOf(id) % 6) * 250;
      nextAt.set(id, s.t + base);
    }
    if (prev.endsWith(':appeal')) acceptLines();
    // 12-16 本人：抗議で物が動いた後は、最後の分け方をもう一度見せる
    if (prev.endsWith(':side') && heroAlive() && allocShown !== s.stage && (s.events[s.p.hero.team] ?? []).some((e) => e.stage === s.stage && e.kind === 'protestWon')) { allocShown = s.stage; showFinalAlloc(); }
    if (s.phase !== 'sleep' && bed.active()) {
      // 朝：寝室から共用部屋へ（夜に倒れた人・最後のステージの後も。寝室の部屋は競技が終わると消えるので残さない）
      // 最後のつぶやき・足元の一言を聞かせてから
      const out = () => {
        if (!bed.active()) return;
        bed.leave();
        // 朝：寝室の扉から共用部屋へ出てくる（12-14 本人：寝室から出たら次の部屋の扉へ歩いて進む）
        for (const [i, id] of (heroTeam()?.ids ?? []).entries()) if (game.actors[id]?.pos.room === LS_BED) { placeIn(game, id, LS_COMMON, { x: BED_DOOR.x - 1 - (i % 2), y: BED_DOOR.y - 1 + i }); game.actors[id].pos.dir = 'left'; }
        applyRules();
      };
      // 12-16 本人：主人公が夜に倒れた時は待たせない（すぐ「倒れた」→結果へ）
      // 最後のステージの夜も、返事やつぶやきを読んでから結果へ（主人公が残っている時）
      // 出ている途中の一言だけは、倒れた時も読んでから（2026-12-25）
      if (!heroAlive() && !bed.unread()) out();
      else nightWait = bed.night().then(() => { if (!dead) out(); });
    }
    if (s.phase === 'meet' && prev && !prev.startsWith(`${s.stage}:`)) void newStage();
    else if (s.phase === 'done' && prev) void ending(prev.endsWith(':sleep'));
    else if (s.phase === 'sleep') { closeBoard(); walk.clear(); if (heroAlive()) void bed.enter(); }
    else if (s.phase === 'rooms') { closeBoard(); walk.clear(); gather = 'done'; setChoices(null); if (heroAlive() && prev.endsWith(':meet')) void planReview(); }
    else if (s.phase === 'talk') { reactDeclares(); seatTeam(); maybeBoard(); }
    else if (s.phase === 'give') {
      // 12-15 本人：疑う／信じるの後は、自分の分配の番がはっきり来る（時間切れで勝手に分けない）
      if (heroAlive() && !s.p.hero.gave) { Sound.se('notice'); toast(t('ls.give.turn')); }
      maybeBoard();
    }
    else if (s.phase === 'next') {
      closeBoard();
      dishOnTable = false;
      carrying = null;
      // 12-15 本人：食事でみんなのゲージがどれだけ上がったかを大画面で
      const mb = mealBefore;
      mealBefore = null;
      void (mb && heroAlive() ? lsShowVitals(mealSteps(mb)) : Promise.resolve()).then(() => upEvent('end')).then(() => { afterMealToilet(); toBedLine(); });
    }
    else if (s.phase === 'kitchen') { mealBefore = new Map((heroTeam() ? lsAlive(s, heroTeam()!) : []).map((id) => [id, lsG4(s.p[id].g)])); cookAt = s.t + 5200; closeBoard(); if (heroTeam()?.cook === 'hero') toast(t('ls.cook.goKitchen')); else if (heroTeam()?.cook) toast(t('ls.cook.watch', { name: name(heroTeam()!.cook!) })); }
    else if (s.phase === 'meal') { closeBoard(); void mealScene(); }
    else if (s.phase === 'declare' && prev.endsWith(':rooms') && heroAlive()) {
      closeBoard();
      backWalk = game.actors.hero.seat ? 2 : 1;
      backAt = s.t;
      seatedAt = 0;
      seatTeam();
      if (backWalk === 1 && !seatGo) toast(t('ls.back.toTable'), 'info', 3200);
    }
    else maybeBoard();
  }
  /**
   * 食事の後は NPC もトイレへ（12-14 本人：本当のトイレか、つまみ食いか分からなくする）。
   * 隠し持ちを口にしたい人はその分を、そうでない人も半分くらいはただ行く。入ったこととリュックのしぼみだけが見える。
   */
  function afterMealToilet() {
    if (dead || s.phase !== 'next') return;
    for (const [k, id] of mates().entries()) {
      if (!s.p[id].alive || walk.has(id)) continue;
      const eat = lsToiletEat(lsView(s, id), ctx(id));
      if (!eat && hashOf(id, 11) % 100 >= 50) continue;
      const e = eat ?? emptyBag();
      if (!lsCanToilet(s, id, e)) continue;
      setTimeout(() => { if (!dead && s.phase === 'next' && !walk.has(id)) { walk.set(id, { state: 'toWc', room: 'stay', until: 0, eat: e }); requestRender(); } }, 600 + k * 2600);
    }
  }
  /** 分け方を受け入れた仲間のひとこと（抗議の場面が終わった時） */
  function acceptLines() {
    const g = heroTeam();
    if (!g?.gives?.length) return;
    for (const id of lsAlive(s, g)) if (id !== 'hero' && s.p[id].appeal === null && g.gives.some((x) => x.from !== id)) say(id, tl('accept', id));
  }
  /** 食事（12-14 本人）：卓の画面は閉じたまま、3人が卓で食べる。頭の上に 🍽（生活棟と同じ）。鍋は自動で等分、数の入力はない */
  // ---- 食事（12-15 本人：作った人が鍋を手に持って卓へ運び、全員が席に着いてから、水を何本飲むか決めて食べる） ----
  let carrying: CharId | null = null;
  let dishOnTable = false;
  /** 食事の場面の間は、食事の持ち時間を進めない（運ぶ・席に着くのを待つ） */
  let mealHold = false;
  /** 調理の前のゲージ（食事の後に、上がり方を大画面で） */
  let mealBefore: Map<CharId, LsG4> | null = null;
  const dishDef = {
    room: LS_COMMON, rect: { x: 0, y: 0, w: 92, h: 96 }, base: { w: 92, h: 96 }, depth: 1, interval: 0,
    get: () => {
      const a = carrying ? game.actors[carrying] : null;
      if (!a || a.pos.room !== LS_COMMON || s.phase !== 'meal') return null;
      let tx = a.pos.x;
      let ty = a.pos.y;
      if (a.step) { tx += (a.step.x - a.pos.x) * a.step.p; ty += (a.step.y - a.pos.y) * a.step.p; }
      const py = (ty + 1) * 64 - 10;
      dishDef.rect.x = (tx + 0.5) * 64 - 46;
      dishDef.rect.y = py - 128;
      dishDef.depth = py + 2;
      // 両手で抱えた鍋（ls_dining_v1）と湯気
      const f = Math.floor(performance.now() / 260) % 3;
      requestRender();
      return { key: `pot${f}`, draw: (c: CanvasRenderingContext2D) => {
        c.save(); c.globalAlpha = 0.6; put(c, lsArt('common', `kitchen_steam_${f + 1}`), 22, 0, 48, 56); c.restore();
        put(c, lsArt('common', 'ls_pot_carry'), 8, 34, 76, 62);
      } };
    },
  };
  setWorldCanvas('ls-dish', dishDef);
  // これから座る丸椅子の光（「座る」で歩いていく椅子。停電の暗さの上に出す。2026-12-24）
  const seatMark = {
    room: LS_COMMON, rect: { x: 0, y: 0, w: 120, h: 72 }, base: { w: 120, h: 72 }, depth: 0.2, interval: 150,
    get: () => {
      const f = toSit() ? freeSeatNear() : null;
      if (!f) return null;
      seatMark.rect.x = SEATS[f.j].x * 64 + 32 - 60;
      seatMark.rect.y = (SEATS[f.j].y + 1) * 64 - 16 - 36;
      const dark = !!heroTeam()?.dark;
      seatMark.depth = dark ? 8391 : 0.2;
      return { key: dark ? 'dark' : 'lit', draw: (c: CanvasRenderingContext2D) => {
        c.clearRect(0, 0, 120, 72);
        c.save();
        c.translate(60, 36);
        c.scale(1, 0.56);
        const gr = c.createRadialGradient(0, 0, 6, 0, 0, 56);
        gr.addColorStop(0, 'rgba(255,214,120,0.10)');
        gr.addColorStop(0.62, 'rgba(255,206,104,0.42)');
        gr.addColorStop(1, 'rgba(255,196,80,0)');
        c.fillStyle = gr;
        c.beginPath(); c.arc(0, 0, 56, 0, Math.PI * 2); c.fill();
        c.restore();
      } };
    },
  };
  setWorldCanvas('ls-seat-mark', seatMark);
  (window as unknown as { __lsDish?: () => unknown }).__lsDish = () => ({ carrying, dishOnTable, rect: dishDef.rect, depth: dishDef.depth });
  /** 主人公が卓のそばまで来ていれば、自分の丸椅子に座る（コマンドで移さない。卓のまわりからだけ） */
  function heroSitIfNear(): boolean {
    const g = heroTeam();
    const hero = game.actors.hero;
    if (!g || hero.seat) return !!hero.seat;
    if (hero.pos.room !== LS_COMMON || heroPushing() || hero.step) return false;
    return claimHeroSeat(1.5) && !!hero.seat;
  }
  const until = async (ok: () => boolean, ms: number) => { const t0 = performance.now(); while (!dead && s.phase === 'meal' && !ok() && performance.now() - t0 < ms) await sleep(120); };
  async function mealScene() {
    const g = heroTeam();
    if (!g || !heroAlive()) return;
    const e = (s.events[s.p.hero.team] ?? []).find((x) => x.stage === s.stage && x.kind === 'meal');
    const cook = g.meal && g.meal !== 'none' && g.cook && s.p[g.cook]?.alive ? g.cook : null;
    dishOnTable = false;
    mealHold = true;
    seatTeam();
    // 主人公がキッチンへ行かないまま時間が来た時は、離れた所で急に鍋を持たせず、できた鍋を卓に置く
    const hp0 = game.actors.hero.pos;
    const awayCook = cook === 'hero' && Math.hypot(hp0.x - KITCHEN.x, hp0.y - KITCHEN.y) > 2.5;
    if (cook) {
      // 作った人が鍋を手に持って、自分の席まで運ぶ
      carrying = awayCook ? null : cook;
      requestRender();
      if (awayCook) { /* 運ぶ場面は無し */ } else if (cook === 'hero') {
        toast(t('ls.meal.carryHero'));
        await until(() => heroSitIfNear(), 120_000);
      } else {
        await until(() => { const a = game.actors[cook]; return !a || (a.pos.x === SEATS[seatI(cook)].x && a.pos.y === SEATS[seatI(cook)].y && !a.step); }, 12_000);
      }
      if (dead || s.phase !== 'meal') { carrying = null; mealHold = false; return; }
      carrying = null;
      dishOnTable = true;
      Sound.se('lsDishes');
      const tx = e ? eventText(e, name) : null;
      if (tx) toast(tx);
    } else toast(t(g.pot > 0 ? 'ls.meal.carry' : 'ls.meal.none', { n: g.pot }));
    requestRender();
    // 全員が席に着いてから食べる（主人公は自分で卓へ歩く）
    if (!game.actors.hero.seat && !heroSitIfNear()) toast(t('ls.meal.sit'));
    await until(() => heroSitIfNear(), 120_000);
    await until(() => lsAlive(s, g).every((id) => id === 'hero' || !!game.actors[id]?.seat), 8000);
    // 抗議のあとの分け方を読み終えるまで、食事の画面を上に重ねない（鍋が空の時、すぐ重なっていた。2026-12-24）
    await until(() => !allocHold, 60_000);
    if (dead || s.phase !== 'meal') { mealHold = false; return; }
    for (const id of lsAlive(s, g)) { const a = game.actors[id]; if (a) a.bubble = { text: '🍽', until: game.simTime + 3000 }; }
    await mealEat(cook ? e : undefined);
  }
  /** 食べる大画面の「食べた後のあなた」：水分・満腹の今→後（12-16 本人「食事の画面が分かりにくい」） */
  function mealPreview(pick: Bag): HTMLElement {
    // 鍋の分は調理の時にもう入っている（ls.ts cookDo）。ここはリュックから足す分だけ
    const g = s.p.hero.g;
    const add = { w: 0, f: 0 };
    for (const it of ['water', 'bread', 'can'] as const) { if (!pick[it]) continue; const x = lsItemGain(it, s.stage); if (x.key === 'w' || x.key === 'f') add[x.key] += x.v * pick[it]; }
    const row = (k: 'w' | 'f') => {
      const now = Math.round(g[k]), after = Math.round(clamp100(g[k] + add[k]));
      return h('div', { class: `ls-meal-pv${after > now ? ' up' : ''}` }, h('span', null, t(`ls.g.${k}`)), h('b', null, String(now)), h('i', null, '→'), h('b', null, String(after)), after > now ? h('em', null, `+${after - now}`) : h('em', { class: 'dim' }, k === 'w' ? t('ls.meal.noDrink') : '±0'));
    };
    return h('div', { class: 'ls-meal-preview' }, h('small', null, t('ls.meal.after')), row('w'), row('f'));
  }
  /** 食べる大画面：鍋の分と、リュックから水を何本飲むか（乾パン・缶詰も） */
  function mealEat(e?: LsEvent): Promise<void> {
    return new Promise((res) => {
      if (!lsValid(s, 'hero', { t: 'eat', eat: emptyBag() })) { mealHold = false; res(); return; }
      const p = s.p.hero;
      const pick = emptyBag();
      const V = LS_CONF.approved.value;
      let sent = false;
      const send = (eat: Bag) => {
        if (sent) return;
        sent = true;
        mealHold = false;
        const m: LsMove = { t: 'eat', eat: { ...eat } };
        if (lsValid(s, 'hero', m)) { ui.submit(m); if (bagSum(eat) > 0) Sound.se(eat.water > 0 ? 'lsDrink' : 'lsEat'); afterMove(); }
        else if (lsValid(s, 'hero', { t: 'eat', eat: emptyBag() })) { ui.submit({ t: 'eat', eat: emptyBag() }); afterMove(); }
        res();
      };
      // ×・戻るで閉じた時は、リュックからは何も足さずに食べる
      const paint = openPane((close) => {
        const rows = (['water', 'bread', 'can'] as const).filter((it) => p.bag[it] > 0).map((it) => h('div', { class: 'ls-decl' }, itemIcon(it), h('span', null, itemName(it)),
          button('－', () => { if (pick[it] > 0) { pick[it]--; paint(); } }, { small: true, disabled: pick[it] <= 0, cls: 'ls-step-btn minus' }),
          h('b', null, String(pick[it])),
          button('＋', () => { if (pick[it] < p.bag[it]) { pick[it]++; paint(); } }, { small: true, disabled: pick[it] >= p.bag[it], cls: 'ls-step-btn plus' }),
          h('small', null, `/ ${p.bag[it]}`)));
        const over = LS_USE.some((it) => pick[it] > p.known[it]);
        const per = e ? Math.round(((e.n ?? 0) * (e.reason === 'gauge' ? V.cookFail : V.cook)) / Math.max(1, lsAlive(s, heroTeam()!).length)) : 0;
        return [h('h2', null, t('ls.meal.head'), button('×', close, { small: true, kind: 'ghost', cls: 'ls-x' })),
          h('div', { class: 'ls-meal-body' },
            h('div', { class: 'ls-meal-dish' }, e ? h('img', { src: `${import.meta.env.BASE_URL}assets/ui/ls/field/common/${heroTeam()?.meal === 'fail' ? 'ls_pot_table_fail' : 'ls_pot_table'}.webp`, alt: '' }) : null,
              h('b', null, e ? (eventText(e, name) ?? '') : t('ls.meal.noDish')),
              e ? h('small', null, t(e.reason === 'gauge' ? 'ls.meal.fail' : 'ls.meal.ok', { n: per })) : null),
            h('div', { class: 'ls-meal-pick' }, h('b', null, t('ls.meal.water')), ...(rows.length ? rows : [h('span', { class: 'dim' }, t('ls.meal.noWater'))]),
              mealPreview(pick),
              h('small', null, t('ls.meal.eatNote')), over ? h('small', { class: 'bad' }, t('ls.meal.over')) : null,
              button(t(pick.water > 0 ? 'ls.meal.goWater' : 'ls.meal.go', { n: pick.water }), () => { const eat = { ...pick }; sent = false; send(eat); close(); }, { kind: 'primary', cls: 'ls-meal-go' })))];
      }, 'ls-pane-big ls-meal-pane', () => send(emptyBag()));
    });
  }
  function maybeBoard() {
    if (s.phase === 'meet' && gather !== 'table' && gather !== 'talk') return;
    if (s.phase === 'declare' && backWalk) return;
    if (s.phase === 'kitchen' || s.phase === 'meal') return;
    if (heroAlive() && TABLE_PHASES.includes(s.phase)) {
      if (s.phase === 'declare') seatTeam();
      openBoard();
      paintBoard(true);
    }
  }
  /** 新しい部屋に入ってきた所：3人とも奥の扉（次の部屋）の前に並ぶ。仲間は卓へ歩き、主人公は自分で卓へ（12-14 本人：来た感） */
  function arrive() {
    const g = heroTeam();
    if (!g) return;
    for (const [i, id] of g.ids.entries()) {
      if (!s.p[id].alive) continue;
      placeIn(game, id, LS_COMMON, { x: DOOR_X.next - 1 + i, y: 5 });
      const a = game.actors[id];
      a.pos.dir = 'down';
      a.path = [];
      a.step = undefined;
      a.goal = undefined;
    }
  }
  /** 主人公が自分の席の近くにいる */
  const heroNearSeat = (r = 1.3) => {
    const g = heroTeam();
    const hp = game.actors.hero.pos;
    if (!g || !g.ids.includes('hero') || hp.room !== LS_COMMON) return false;
    if (game.actors.hero.seat) return true;
    const f = freeSeatNear();
    return !!f && f.d <= r;
  };
  /** 卓に座らせる（席を立っている人は席へ） */
  const heroPushing = () => (['up', 'down', 'left', 'right'] as const).some((d) => Input.isDown(d)) || !!Input.stickVector();
  /** 丸椅子に座る（歩き出すと立つ：world/sim.ts） */
  function sitAt(id: CharId) {
    const i = seatI(id);
    const a = game.actors[id];
    if (!a || a.seat || a.step || a.pos.room !== LS_COMMON || a.pos.x !== SEATS[seatI(id)].x || a.pos.y !== SEATS[seatI(id)].y) return;
    if (reserveSeat(game, id, LS_COMMON, `ls_seat_${i}`) && !sitDown(game, id)) releaseSeat(game, id);
  }
  /** 卓の場面で自分の席のマスに着いた仲間を座らせる（毎フレーム） */
  function sitArrived() {
    const g = heroTeam();
    if (!g) return;
    // 小部屋から戻った仲間は、立ったまま待たずに自分の丸椅子に座る（歩き出すと立つ。2026-12-24）
    if (s.phase === 'rooms') { for (const id of mates()) if (s.p[id]?.alive && s.p[id].out && walk.get(id)?.state === 'back' && atSeat(id)) sitAt(id); return; }
    if (!TABLE_PHASES.includes(s.phase)) return;
    // 主人公も、卓に着いた後に自分の丸椅子のマスで止まっていれば座る（歩き出すと立つ）
    g.ids.forEach((id) => { if ((id !== 'hero' || (gather !== 'walk' && gather !== 'morning' && gather !== 'event')) && s.p[id]?.alive && !game.actors[id]?.path.length && !(id === 'hero' && heroPushing())) sitAt(id); });
  }
  function seatTeam(teleport = false) {
    const g = heroTeam();
    if (!g) return;
    for (const id of g.ids) {
      if (!s.p[id].alive) continue;
      const a = game.actors[id];
      if (teleport || a.pos.room !== LS_COMMON) placeIn(game, id, LS_COMMON, SEATS[seatI(id)]);
      else if (id !== 'hero' && (a.pos.x !== SEATS[seatI(id)].x || a.pos.y !== SEATS[seatI(id)].y)) setPathTo(game, a, SEATS[seatI(id)].x, SEATS[seatI(id)].y);
      a.goal = undefined;
    }
  }
  /** 新しいステージ：倒れた人の最後の一言 → 席に着いて会議 */
  async function newStage() {
    busy = true;
    closeBoard();
    if (nightWait) { await nightWait; nightWait = null; }
    if (dead) return;
    await nightScenes(s.stage - 1);
    if (dead) return;
    if (!heroAlive()) { busy = false; fastForward(true); return; }
    if (heroAlive() && game.actors.hero.pos.room === LS_COMMON) {
      // 12-14 本人：朝は共用部屋の「次の部屋」の扉から出て、次の共用部屋の手前の引き戸から入ってくる（進んでいる感じ）。
      // 主人公が扉へ歩くまで、次のステージの時間は進めない（仲間は扉の左右で待つ）
      gather = 'morning';
      busy = false;
      applyRules();
      toast(t('ls.morning.go'), 'info', 3200);
      return;
    }
    await fade(true, 260);
    if (dead) return;
    arrive();
    applyRules();
    await stageSplash();
    await fade(false, 260);
    if (dead) return;
    busy = false;
    await alarmBand();
    await upEvent('start');
  }
  /** 朝：主人公が「次の部屋」の扉に入った → 暗転 → 次の共用部屋の手前の引き戸から全員が歩いて入る → ステージの始めの会話 */
  async function goMorning() {
    if (busy || gather !== 'morning') return;
    busy = true;
    Sound.se('lsHeavyDoor');
    await fade(true, 320);
    if (dead) return;
    const team = (heroTeam()?.ids ?? []).filter((id) => s.p[id]?.alive).sort((a, b) => Number(b === 'hero') - Number(a === 'hero'));
    for (const [k, id] of team.entries()) {
      const a = game.actors[id];
      releaseSeat(game, id); // 前のステージの丸椅子に座ったままだと、絵が椅子に残って別の人と重なる（12-15 本人の写真）
      a.pos = { room: LS_COMMON, x: k % 2 === 0 ? 10 : 9, y: 15, dir: 'up' };
      a.path = []; a.step = undefined; a.goal = undefined;
      enterHidden.add(id);
    }
    entering = true;
    gather = 'event';
    applyRules();
    await stageSplash();
    await fade(false, 300);
    if (dead) return;
    await walkIn(team);
    entering = false;
    enterHidden.clear();
    applyRules();
    busy = false;
    await alarmBand();
    await upEvent('start');
  }
  const stageSplash = () => lsStageSplash(s.stage, (heroTeam()?.ids ?? []).filter((id) => s.p[id]?.alive).sort((a, b) => Number(b === 'hero') - Number(a === 'hero')));
  /** 食事で上がった分（傷んだ物に当たった人は、その後で下がる） */
  function mealSteps(mb: Map<CharId, LsG4>): VitalStep[] {
    const g = heroTeam();
    const sick = (s.events[s.p.hero.team] ?? []).find((e) => e.stage === s.stage && e.kind === 'sick' && e.gauges)?.gauges ?? [];
    const rows = [...mb.entries()].filter(([id]) => s.p[id]?.alive).map(([id, before]) => {
      const now = lsG4(s.p[id].g);
      const x = sick.find((q) => q.id === id);
      const after = x ? { ...now, f: clamp100(now.f + x.b.f - x.a.f), r: clamp100(now.r + x.b.r - x.a.r) } : now;
      // つまみ食いした人の上がり方で、こっそり食べた事が分かってしまわないように
      if (g?.sneak && g.cook === id && id !== 'hero') after.f = Math.max(before.f, after.f - LS_CONF.provisional.sneak);
      return { id, before, after, now };
    });
    const ill = rows.filter((r) => sick.some((q) => q.id === r.id));
    return [
      // 鍋も手持ちも無かった時まで「みんなで食べた」と出さない
      { head: t(rows.some((r) => r.after.f > r.before.f || r.after.w > r.before.w) ? 'ls.gain.meal' : 'ls.gain.mealNone'), rows },
      ...(ill.length ? [{ head: t('ls.vital.sick'), why: [t('ls.vital.why.sick')], rows: ill.map((r) => ({ id: r.id, before: r.after, after: r.now })) }] : []),
    ];
  }
  /**
   * 夜の大画面（2026-12-23 本人：ゲージの上がり下がりを大画面で）：眠って戻った分 → 冷え込みで減った分。仲間の分も並べる。
   * 主人公が倒れた夜は、自分の減りだけを短く（12-16 本人：待たせない）
   */
  function nightSteps(stage: number): VitalStep[] {
    const evs = (s.events[s.p.hero.team] ?? []).filter((e) => e.stage === stage);
    const all = evs.find((e) => e.kind === 'decay')?.gauges ?? [];
    const mine = all.find((x) => x.id === 'hero');
    if (!mine) return [];
    const fell = Math.min(mine.a.w, mine.a.f, mine.a.r, mine.a.t) <= 0;
    const list = fell ? [mine] : all;
    const has = (k: LsEvent['kind']) => evs.some((e) => e.kind === k);
    const slept = evs.filter((e) => e.kind === 'slept' && e.who && e.sleep);
    const up: VitalStep = {
      head: t('ls.gain.sleep'),
      why: [
        ...(evs.some((e) => e.kind === 'chilled' && e.where === 'bed') ? [t('ls.vital.why.bed')] : []),
        ...(has('noPower') ? [t('ls.vital.why.noPower')] : has('heater') ? [t('ls.vital.why.heater')] : []),
      ],
      rows: list.flatMap((x) => {
        const z = slept.find((e) => e.who === x.id)?.sleep;
        const after = lsG4(x.b);
        return z ? [{ id: x.id, before: { ...after, r: z.r0 ?? after.r, t: z.t0 ?? after.t }, after, note: t(`ls.sleep.where.${z.where}${z.two ? '2' : ''}`) }] : [];
      }),
    };
    const me = s.p.hero;
    const down: VitalStep = {
      head: t('ls.vital.night'),
      why: [
        ...(evs.some((e) => e.kind === 'alarm' && e.alarm === 'storm') ? [t('ls.vital.why.storm')] : []),
        ...(evs.some((e) => e.kind === 'decay' && e.rested?.includes('hero')) ? [t('ls.vital.why.stay')] : []),
        ...(me.wear ? [t('ls.vital.why.coat')] : []),
      ].slice(0, 2),
      rows: list.map((x) => ({ id: x.id, before: lsG4(x.b), after: lsG4(x.a) })),
    };
    return fell ? [down] : [up, down];
  }
  /** 夜の終わり：ゲージの上がり下がり → 倒れた人（主人公が倒れた時は主人公だけ。一人残った仲間を眺めさせない。12-16 本人） */
  async function nightScenes(stage: number) {
    const g = heroTeam();
    const fallen = g ? g.ids.filter((id) => !s.p[id].alive && s.p[id].died === stage) : [];
    // 開いたままの窓（行き先の一覧・収穫・リュック）は、全画面の場面より手前に出るので閉じる
    for (const c of [...openPanes]) c();
    await lsShowVitals(nightSteps(stage));
    for (const id of fallen.includes('hero') ? ['hero' as CharId] : fallen) await deathScene(id);
  }
  /** 競技の終わり：最後の夜を見せてから、結果発表 */
  let ended = false;
  async function ending(fromNight: boolean) {
    if (ended) return;
    ended = true;
    if (nightWait) { await nightWait; nightWait = null; }
    if (dead) return;
    if (fromNight) await nightScenes(s.stage);
    const v = lsView(s, 'hero');
    if (v.ranking?.length && v.fell) await lsFinale(v.ranking, v.fell, name, v.left ?? {});
  }
  let deathOpen = 0;
  function deathScene(id: CharId): Promise<void> {
    deathOpen++;
    const e = (s.events[s.p[id].team] ?? []).find((x) => x.kind === 'bagOpened' && x.who === id);
    return lsDeathScene({
      id, name: name(id), stage: s.p[id].died ?? s.stage,
      ...(id === 'hero' ? {} : { words: lastWords(id), bag: e ? bagOpenIcon(id) : null, bagText: e ? eventText(e, name) ?? '' : '' }),
    }).finally(() => { deathOpen--; });
  }

  // ---- 仮想空間へ（チームがそろった時） ----
  // ---- チームが決まった後：受付室の奥から仮想空間へ（12-14 本人の試遊） ----
  const heroFormed = () => s.phase !== 'forming' || ccGroup(s.formation, 'hero').length >= 3;
  const formedIds = (): CharId[] => (s.phase === 'forming' ? ccGroup(s.formation, 'hero') : heroTeam()?.ids ?? []) as CharId[];
  let formedShown = false;
  let formReadUntil = 0;
  /** 受付室の奥（受付台を片付けた後の奥の壁の扉の前） */
  const atBack = () => { const a = game.actors.hero.pos; return a.room === 'reception' && a.y <= 3.4 && Math.abs(a.x - 9.5) <= 3; };
  function lobbyCheck() {
    if (!heroFormed() || busy || dead) return;
    // 3人目が「組む」と答えた言葉を読む間は、チームの全画面を待つ（会話を閉じればすぐ出る）
    if (!formedShown && s.t < formReadUntil && topLayer()?.name === 'talk') return;
    if (!formedShown) { formedShown = true; showFormed(); return; }
    if (!s.rcp && !openPanes.size) { rcpStart(); return; }
    if (s.rcp && !s.rcp.done) { rcpTick(); if (atBack() && s.t > rcpWarnAt) { rcpWarnAt = s.t + 4000; toast(t('ls.rcp.wait')); } return; }
    if (!atBack()) return;
    if (s.phase === 'forming') { lsFormFill(s); afterMove(); }
    if (s.phase !== 'forming' && !arenaOn) void enterVoid();
  }

  // ---- 受付の時間（12-15 本人の流れ：チーム発表→受付でメダルを道具と交換→受付台と受付係が消える→受付室の奥の扉から仮想空間） ----
  // 相談は会議にせず、仲間の一言（メダルは一人ひとりの物で、競技中はやり取りできない）
  const RCP_MS = 45_000;
  let rcpEl: HTMLElement | undefined;
  let rcpWarnAt = 0;
  const rcpOn = () => !!s.rcp && !s.rcp.done && !arenaOn;
  function rcpStart() {
    s.rcp = { until: s.t + RCP_MS, done: false };
    delete game.flags.rcpNoCounter;
    setReceptionCounter(true);
    setDeskSession(true);
    save();
    Sound.se('notice');
    anno(t('ls.rcp.anno'), t('ls.rcp.annoSub', { light: LS_LIGHT.cost, goggles: LS_GOGGLES.cost }), 'ls-anno-rcp');
    rcpBand();
  }
  /** 受付の時間の帯（上の帯の下）：残り時間・交換を終えるボタン・仲間の一言 */
  function rcpBand() {
    rcpEl?.remove();
    const left = h('b', { class: 'ls-rcp-left' });
    const mates = h('div', { class: 'ls-rcp-mates' });
    rcpEl = h('div', { class: 'ls-rcp' },
      h('div', { class: 'ls-rcp-head' },
        h('img', { src: hidArt('flashlight'), alt: '' }), h('img', { src: hidArt('goggles'), alt: '' }),
        // 交換の品と枚数は知らせ（anno）と受付のカウンターで見せる。帯は短く（左上の案内に重ならないように。12-21 代理通しの指摘）
        h('div', null, h('b', null, t('ls.rcp.anno'))),
        left,
        button(t('ls.rcp.end'), () => void rcpEndAsk(), { small: true })));
    rcpEl.append(mates);
    document.body.append(rcpEl);
    rcpTick();
    // 仲間の一言（一人ずつ）
    const mateIds = (formedIds().filter((id) => id !== 'hero') as NpcId[]);
    mateIds.forEach((id, k) => setTimeout(() => {
      if (!rcpEl || !rcpOn()) return;
      const row = h('div', { class: 'ls-rcp-mate' }, h('img', { src: faceUrl(id), alt: '' }), h('b', null, name(id)), h('span', null, `「${rcpLine(id)}」`));
      mates.append(row);
      Sound.se('select');
      setTimeout(() => { row.classList.add('gone'); setTimeout(() => row.remove(), 450); }, 7000);
    }, 3600 + k * 1500));
  }
  function rcpLine(id: NpcId): string {
    const p = s.p[id];
    const light = (p?.light ?? 0) > 0, gog = (p?.hid?.goggles ?? 0) > 0;
    // 用心深い人は、何と換えたかを言わないこともある（持ち物は周りに見えない）
    if ((light || gog) && hashOf(id, s.stage + 31) % 4 === 0) return tn('ls.rcp.say.secret', id);
    return tn(`ls.rcp.say.${light && gog ? 'both' : gog ? 'goggles' : light ? 'light' : 'none'}`, id);
  }
  function rcpTick() {
    if (!s.rcp || s.rcp.done) return;
    const ms = Math.max(0, s.rcp.until - s.t);
    const el = rcpEl?.querySelector('.ls-rcp-left');
    if (el) el.textContent = t('ls.rcp.left', { t: fmtTime(ms) });
    // 時間切れ：窓口の画面などを閉じてから締め切る
    if (ms <= 0 && !topLayer()) void rcpClose();
  }
  async function rcpEndAsk() {
    if (!rcpOn() || busy) return;
    const ok = await choose<boolean>(t('ls.rcp.end'), t('ls.rcp.endAsk'), [
      { label: t('ls.rcp.endYes'), value: true, kind: 'primary' },
      { label: t('common.cancel'), value: false },
    ], { pauses: false, cancel: false });
    if (ok) void rcpClose();
  }
  /** 受付を締め切る：受付台と受付係が消え、奥の扉が開く */
  async function rcpClose() {
    if (!s.rcp || s.rcp.done) return;
    s.rcp.done = true;
    busy = true;
    try {
      rcpEl?.remove(); rcpEl = undefined;
      Sound.se('notice');
      anno(t('ls.rcp.closed'), '', 'ls-anno-rcp');
      await new Promise((r) => setTimeout(r, 900));
      await fade(true, 280);
      releaseReception(game, 'hero');
      setDeskSession(false);
      game.flags.rcpNoCounter = true;
      setReceptionCounter(false);
      save();
      await new Promise((r) => setTimeout(r, 200));
      await fade(false, 320);
      Sound.se('latch');
      anno(t('ls.rcp.go'), t('ls.rcp.goSub'), 'ls-anno-rcp');
    } finally { busy = false; }
  }
  /** 画面の真ん中に出る知らせ（何の時間か分かるように。3秒で消える） */
  function anno(title: string, sub: string, cls = '') {
    document.querySelector('.ls-anno')?.remove();
    const el = h('div', { class: `ls-anno ${cls}` }, h('b', null, title), sub ? h('div', null, ...sub.split('\n').map((x) => h('div', null, x))) : null);
    document.body.append(el);
    void el.offsetWidth;
    el.classList.add('on');
    setTimeout(() => { el.classList.remove('on'); setTimeout(() => el.remove(), 400); }, 3200);
  }
  /** 受付の窓口：懐中電灯（1枚）・探知ゴーグル（2枚）。何を受け取ったかは周りに知らされない */
  const desk: DeskHooks = {
    hello: () => t('ls.rcp.hello'),
    items: () => {
      const me = s.p.hero;
      if (!rcpOn() || !me) return [];
      const why = (cost: number, have: boolean) => (have ? t('ls.rcp.have') : deskBlock(game, 'hero', cost) === 'short' ? t('desk.short', { n: game.actors.hero.pieces }) : undefined);
      return [
        { id: 'light', label: t('ls.rcp.light'), detail: t('ls.rcp.lightDetail'), cost: LS_LIGHT.cost, disabled: why(LS_LIGHT.cost, me.light !== undefined) },
        { id: 'goggles', label: t('ls.rcp.goggles'), detail: t('ls.rcp.gogglesDetail'), cost: LS_GOGGLES.cost, disabled: why(LS_GOGGLES.cost, (me.hid?.goggles ?? 0) > 0) },
      ];
    },
    buy: (id) => {
      if (!rcpOn()) return null;
      const gog = id === 'goggles';
      const cost = gog ? LS_GOGGLES.cost : LS_LIGHT.cost;
      if (deskBlock(game, 'hero', cost) || !deskPay(game, 'hero', cost, `ls:${id}`)) return null;
      if (gog) lsGiveGoggles(s, 'hero'); else lsGiveLight(s, 'hero');
      save();
      return h('div', { class: 'ls-rcp-got' },
        h('img', { src: hidArt(gog ? 'goggles' : 'flashlight'), alt: '' }),
        h('b', null, t('ls.rcp.got', { item: t(gog ? 'ls.rcp.goggles' : 'ls.rcp.light') })),
        h('div', { class: 'dim small' }, t(gog ? 'ls.rcp.gogglesDetail' : 'ls.rcp.lightDetail')));
    },
  };
  /** チームが決まった時の全画面（右上の×で閉じる。あとは「チーム」ボタンでいつでも） */
  function showFormed() {
    Sound.se('confirm');
    closeTalk();
    openPane((close) => [
      h('div', { class: 'ls-formed-head' }, h('h2', null, t('ls.formed.title')), button('×', close, { small: true, kind: 'ghost', cls: 'ls-x' })),
      h('div', { class: 'ls-formed-row' }, ...formedIds().map((id) => h('div', { class: `ls-formed-card${id === 'hero' ? ' me' : ''}` }, h('img', { src: portraitUrl(id, 'normal'), alt: '' }), h('b', null, name(id))))),
      h('p', { class: 'ls-formed-go' }, t(s.rcp?.done ? 'ls.formed.go' : 'ls.formed.rcp')),
    ], 'ls-formed');
  }
  /**
   * ゲームホールの大型スクリーン（フルスクリーン）に、今のチームを映す（12-14 本人：結成中のチームがスクリーンに出ていない）。
   * 主人公のチームを先頭、3人そろったチーム→2人→まだ一人の人の順。スクリーンを調べると、同じ板を大きく開く（右上の×で閉じる）
   */
  function boardGroups(): CharId[][] {
    const gs = s.phase === 'forming' ? s.formation.groups : s.teams.map((x) => x.ids);
    return [...gs].sort((a, b) => Number(b.includes('hero')) - Number(a.includes('hero')) || b.length - a.length);
  }
  function teamWall(big = false): HTMLElement {
    const gs = boardGroups();
    const groups = gs.filter((g) => g.length >= 2);
    const solo = gs.filter((g) => g.length === 1).flat();
    // 壁のスクリーンの中（縮めて重ねる板）は名前だけ。丸い顔の絵（大きな元絵を拡大して切り抜く）を縮めた板の中に置くと、
    // 板が動いた後に黒い四角が残った（12-14 ブラウザ確認）。顔は調べた時の大きな板にだけ出す
    const person = (id: CharId) => h('div', { class: `lsw-p${id === 'hero' ? ' me' : ''}` }, big ? face(id, 'lsw-face') : null, h('em', null, name(id)));
    return h('div', { class: `lsw${big ? ' big' : ''}` },
      h('div', { class: 'lsw-head' }, h('span', null, 'LAST SURVIVAL'), h('b', null, t('ls.wall.title'))),
      h('div', { class: 'lsw-teams' }, ...groups.map((g) => h('div', { class: `lsw-team${g.includes('hero') ? ' me' : ''}${g.length >= 3 ? ' done' : ''}` },
        h('small', null, g.length >= 3 ? t('ls.wall.done') : t('ls.wall.open', { n: 3 - g.length })),
        h('div', { class: 'lsw-faces' }, ...g.map(person))))),
      solo.length ? h('div', { class: 'lsw-solo' }, h('small', null, t('ls.wall.solo')), h('div', { class: 'lsw-faces' }, ...solo.map(person))) : null);
  }
  const wallKey = () => boardGroups().map((g) => g.join('+')).join('|');
  setScreenProvider('main_arena', () => (!dead && !arenaOn ? { key: `ls-wall:${wallKey()}`, build: () => teamWall() } : null));
  function openWall() {
    Sound.se('select');
    closeTalk();
    let key = wallKey();
    const paint = openPane((close) => [
      h('div', { class: 'ls-formed-head' }, h('h2', null, t('ls.wall.title')), button('×', close, { small: true, kind: 'ghost', cls: 'ls-x' })),
      teamWall(true),
    ], 'ls-wallpane');
    // 開いている間も、組み替わったら描き直す
    const iv = window.setInterval(() => {
      if (!document.querySelector('.ls-wallpane')) { clearInterval(iv); return; }
      const k = wallKey();
      if (k !== key) { key = k; paint(); }
    }, 500);
  }
  async function enterVoid() {
    busy = true;
    closeTalk();
    await fade(true, 300);
    if (dead) return;
    // 仮想空間に入る一枚絵（ゲームホールがほどけて古い施設の廊下へ）と光の帯。約1.6秒
    const v = h('div', { class: 'ls-void' }, h('i'), h('b', null, t('ls.void.enter')));
    document.body.append(v);
    void v.offsetWidth;
    v.classList.add('on');
    Sound.se('latch');
    for (const id of s.players) placeIn(game, id, LS_COMMON, { x: 10, y: 9 });
    // 主人公のチームは手前の引き戸の外で待つ（見えない）。主人公を先頭に
    const team = (heroTeam()?.ids ?? []).filter((id) => s.p[id]?.alive).sort((a, b) => Number(b === 'hero') - Number(a === 'hero'));
    for (const [k, id] of team.entries()) {
      const a = game.actors[id];
      releaseSeat(game, id); // 前のステージの丸椅子に座ったままだと、絵が椅子に残って別の人と重なる（12-15 本人の写真）
      a.pos = { room: LS_COMMON, x: k % 2 === 0 ? 10 : 9, y: 15, dir: 'up' };
      a.path = []; a.step = undefined; a.goal = undefined;
      enterHidden.add(id);
    }
    entering = true;
    applyRules();
    arenaOn = true;
    await new Promise((r) => setTimeout(r, 1600));
    v.classList.remove('on');
    setTimeout(() => v.remove(), 360);
    await fade(false, 360);
    if (dead) return;
    await walkIn(team);
    entering = false;
    enterHidden.clear();
    applyRules();
    busy = false;
    sceneKey = '';
    if (s.phase === 'meet') gather = 'event';
    onScene();
    if (s.phase === 'meet') { if (s.stage === 1) await commonTour(); await alarmBand(); await upEvent('start'); }
  }
  /** 引き戸が開き、一人ずつ上へ歩いて入ってくる → 全員入ったら閉まる */
  async function walkIn(team: CharId[]) {
    const ease = async (from: number, to: number, ms: number) => {
      const t0 = performance.now();
      for (;;) {
        const k = Math.min(1, (performance.now() - t0) / ms);
        bottomOpen = from + (to - from) * (1 - (1 - k) * (1 - k));
        requestRender();
        if (k >= 1 || dead) return;
        await new Promise((r) => requestAnimationFrame(() => r(null)));
      }
    };
    Sound.se('doorOpen');
    await ease(0, 1, 520);
    const spots = [{ x: 10, y: 12 }, { x: 7, y: 12 }, { x: 13, y: 12 }]; // 卓（丸椅子）から離して止まる。近いとすぐ会議が始まる
    const started = new Set<CharId>();
    const t0 = performance.now();
    let last = t0;
    while (!dead) {
      const now = performance.now();
      const dt = Math.min(50, now - last);
      last = now;
      for (const [k, id] of team.entries()) {
        const a = game.actors[id];
        if (!started.has(id) && now - t0 >= k * 520) {
          started.add(id);
          enterHidden.delete(id);
          setPathTo(game, a, spots[k % spots.length].x, spots[k % spots.length].y);
        }
        if (started.has(id)) moveActor(game, a, dt, speedOf(id));
      }
      requestRender();
      const done = started.size === team.length && team.every((id) => { const a = game.actors[id]; return !a.step && !a.path.length; });
      if (done || now - t0 > 6000) break;
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    }
    for (const id of team) game.actors[id].pos.dir = dirTo(game.actors[id].pos.x, game.actors[id].pos.y, TABLE_C.x, TABLE_C.y);
    Sound.se('doorClose');
    await ease(1, 0, 420);
  }
  function closeTalk() {
    for (let i = 0; i < 4; i++) {
      const top = topLayer();
      if (!top || !['talk', 'choose', 'confirm'].includes(top.name) || !top.onCancel) break;
      top.onCancel();
    }
  }
  function applyRules() {
    const g = heroTeam();
    setFieldRules({
      room: LS_COMMON,
      // 一番下の段（受付室からの引き戸）は入ってくる時だけ
      canStep: (id, _from, to) => {
        if (entering) return true;
        if (busy || inSide() || inWc || kitchenOpen || to.y >= 15) return false;
        // 主人公：いちばん上の段（扉の前）は、いま入れる扉の前だけ
        if (id === 'hero' && to.y <= 4) { const d = DOOR_ORDER.find((x) => Math.abs(to.x - DOOR_X[x]) <= 1); return !!d && heroDoorOk(d) && !(d !== 'next' && lsKeyReady(s, 'hero', d)); }
        return true;
      },
      // 見えるのは主人公のチームで、生きていて、小部屋の中にいない人だけ
      visible: (id) => !!g?.ids.includes(id) && !!s.p[id]?.alive && !enterHidden.has(id) && walk.get(id)?.state !== 'inside' && walk.get(id)?.state !== 'wc' && !(id === 'hero' && inWc),
    });
    requestRender();
  }

  // ---- 小部屋（主人公） ----
  async function heroEnter(room: LsDest) {
    if (busy || inSide() || s.phase !== 'rooms') return;
    const g = heroTeam()!;
    const p = s.p.hero;
    if (room !== 'stay' && room !== 'info' && lsKeyReady(s, 'hero', room as LsRoom)) { await heroUnlock(room as LsSmallRoom); return; }
    if (p.room || p.out) { toast(t('ls.rooms.done')); return; }
    if (room !== 'stay' && locked(room as LsLockable)) { toast(t('ls.rooms.lockedRoom')); Sound.se('lsMetal'); return; }
    if (room !== 'stay' && g.used[room as LsRoom]) { toast(tn('ls.say.locked', 'hero')); Sound.se('error'); return; }
    if (!lsValid(s, 'hero', { t: 'enter', room })) return;
    Sound.se('doorOpen');
    ui.submit({ t: 'enter', room });
    afterMove();
    if (room === 'stay') return;
    busy = true;
    if (room === 'info') await info.enter();
    else await rooms.enter(room as LsSmallRoom);
    busy = false;
  }

  /** マスターキーで開けて入る（12-15）。聞いてから。やめたら扉の前から一歩下がる */
  async function heroUnlock(room: LsSmallRoom) {
    busy = true;
    const yes = await choose<boolean>(t('ls.key.ask', { room: roomName(room) }), h('div', { class: 'col', style: 'gap:6px' }, hidIcon('key'), h('div', { class: 'dim small' }, s.p.hero.plan && s.p.hero.plan !== 'stay' ? t('ls.key.noteDefy', { room: roomName(s.p.hero.plan) }) : t('ls.key.note'))), [
      { label: t('ls.key.open'), value: true, kind: 'primary' },
      { label: t('ls.key.cancel'), value: false },
    ], { pauses: true, cancel: false });
    if (dead) return;
    const m: LsMove = { t: 'unlock', room };
    if (yes && !s.p.hero.room && !s.p.hero.out && lsValid(s, 'hero', { t: 'enter', room: 'stay' })) { ui.submit({ t: 'enter', room: 'stay' }); afterMove(); }
    if (!yes || !lsValid(s, 'hero', m)) { game.actors.hero.pos.y = 5; busy = false; return; }
    Sound.se('arkcUnlock');
    ui.submit(m);
    afterMove();
    await new Promise((r) => setTimeout(r, 420));
    Sound.se('doorOpen');
    await rooms.enter(room);
    busy = false;
  }

  // ---- 12-15 ステージの異変：入った時に上の帯の下へ「警報：〇〇」と警報の音。そのステージの間は小さく残す ----
  let alarmEl: HTMLElement | null = null;
  let alarmStage = 0;
  function alarmClear() { alarmEl?.remove(); alarmEl = null; }
  /**
   * 1ステージ目の始め：共用部屋の案内（12-15 本人「最初はどこに何があるか分からないので対策を」）。
   * カメラが扉・キッチン・卓・トイレ・寝室を順に映して名前と使い道を出す。下のボタンで飛ばせる。画面を押すと次へ
   */
  async function commonTour() {
    if (dead || !heroAlive()) return;
    const steps: { x: number; y: number; k: string }[] = [
      { x: DOOR_X.water, y: 2, k: 'water' }, { x: DOOR_X.food, y: 2, k: 'food' }, { x: DOOR_X.supply, y: 2, k: 'supply' },
      { x: DOOR_X.info, y: 2, k: 'info' }, { x: DOOR_X.next, y: 2, k: 'next' }, { x: KITCHEN.x + 1, y: KITCHEN.y, k: 'kitchen' },
      { x: TABLE_C.x, y: TABLE_C.y, k: 'table' }, { x: WC.x + 1, y: WC.y - 1, k: 'wc' }, { x: BED_DOOR.x - 1, y: BED_DOOR.y, k: 'bed' },
    ];
    busy = true;
    let skip = false;
    let poke: (() => void) | null = null;
    const nm = h('b', null, '');
    const sub = h('small', null, '');
    const cnt = h('i', null, '');
    const el = h('div', { class: 'ls-tour' },
      h('div', { class: 'ls-tour-cap' }, cnt, nm, sub),
      button(t('ls.tour.skip'), () => { skip = true; poke?.(); }, { small: true, kind: 'ghost', cls: 'ls-tour-skip' }));
    el.addEventListener('pointerdown', (e) => { if (!(e.target as HTMLElement).closest('.ls-tour-skip')) poke?.(); });
    document.body.append(el);
    void el.offsetWidth;
    el.classList.add('on');
    for (const [i, st] of steps.entries()) {
      if (skip || dead) break;
      G.camFocus = { x: st.x, y: st.y };
      tourMark = st.k;
      cnt.textContent = `${i + 1}/${steps.length}`;
      nm.textContent = t(`ls.tour.${st.k}`);
      sub.textContent = t(`ls.tour.${st.k}Sub`);
      Sound.se('select');
      await new Promise<void>((r) => { const tm = window.setTimeout(r, 1900); poke = () => { window.clearTimeout(tm); r(); }; });
      poke = null;
    }
    tourMark = '';
    G.camFocus = null;
    if (!dead) toast(t('ls.tour.map'), 'info', 3200);
    el.classList.remove('on');
    window.setTimeout(() => el.remove(), 300);
    busy = false;
  }

  // ---- 共用部屋の小さな見取り図（右上。いつも出す。主人公・仲間の位置と、探索の時は行く扉を光らせる） ----
  let mapEl: HTMLCanvasElement | null = null;
  let mapAt = 0;
  let tourMark = '';
  const MAP_T = 6;
  function miniMap(now: number) {
    const hp = game.actors.hero?.pos;
    const show = arenaOn && !dead && heroAlive() && s.phase !== 'forming' && s.phase !== 'done' && hp?.room === LS_COMMON && !rooms.active() && !info.active() && !bed.active() && !topLayer() && !openPanes.size && !document.querySelector('.ls-board, .dlg-screen');
    // 警報の帯（小さくなった後）も、画面を開いている間は隠す（チームの画面の名前に重なっていた）
    alarmEl?.classList.toggle('under', !!topLayer() || openPanes.size > 0);
    // 「◯◯が話したそう」の札が左上に出ている間は、警報の帯をその下の段へ（札の名前が隠れて気づけなかった。2026-12-24 本人の録画）
    alarmEl?.classList.toggle('low', !!document.querySelector('.hall-waits .hall-wait-chip'));
    if (!show) { mapEl?.remove(); mapEl = null; return; }
    if (mapEl && now - mapAt < 150) return;
    mapAt = now;
    // 主人公が見取り図の下（左上）に来たら薄くする（キッチンが隠れない）
    mapEl?.classList.toggle('dim', hp!.x < 7 && hp!.y < 13);
    const W = 20, H = COMMON_H / 64;
    if (!mapEl) {
      mapEl = h('canvas', { class: 'ls-minimap', 'aria-hidden': 'true' }) as HTMLCanvasElement;
      mapEl.width = W * MAP_T * 2; mapEl.height = H * MAP_T * 2;
      document.body.append(mapEl);
    }
    const c = mapEl.getContext('2d');
    if (!c) return;
    const T = MAP_T * 2;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, mapEl.width, mapEl.height);
    c.fillStyle = 'rgba(12,18,30,0.78)'; c.fillRect(0, 0, W * T, H * T);
    c.fillStyle = 'rgba(70,92,120,0.55)'; c.fillRect(T, T * 1.6, (W - 2) * T, (H - 3.1) * T);
    c.strokeStyle = 'rgba(200,220,240,0.55)'; c.lineWidth = 2; c.strokeRect(T, T * 1.6, (W - 2) * T, (H - 3.1) * T);
    const hpPlan = s.phase === 'rooms' && !s.p.hero.room ? s.p.hero.plan : undefined;
    const blink = Math.floor(now / 400) % 2 === 0;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = `bold ${Math.round(T * 1.5)}px sans-serif`;
    const mark = (x: number, y: number, label: string, on: boolean, ok = true) => {
      c.fillStyle = on ? (blink ? '#ffcf5a' : '#d8902a') : ok ? 'rgba(220,200,150,0.9)' : 'rgba(120,120,130,0.8)';
      c.fillRect(x * T - T * 1, y * T - T * 0.9, T * 2, T * 1.8);
      c.fillStyle = '#111';
      c.fillText(label, x * T, y * T + 1);
    };
    for (const d of DOOR_ORDER) mark(DOOR_X[d] + 0.5, 1.4, t(`ls.map.${d}`), hpPlan === d || tourMark === d, heroDoorOk(d) || s.phase !== 'rooms');
    mark(KITCHEN.x - 0.1, KITCHEN.y + 0.5, t('ls.map.kitchen'), tourMark === 'kitchen');
    mark(WC.x + 0.4, WC.y + 0.5, t('ls.map.wc'), tourMark === 'wc');
    mark(BED_DOOR.x + 1, BED_DOOR.y + 0.5, t('ls.map.bed'), tourMark === 'bed' || (s.phase === 'sleep'));
    // 卓
    c.fillStyle = tourMark === 'table' || (toSit() && blink) ? '#ffcf5a' : 'rgba(150,110,70,0.95)';
    c.beginPath(); c.ellipse((TABLE_C.x + 0.5) * T, (TABLE_C.y + 0.5) * T, T * 1.6, T * 0.9, 0, 0, Math.PI * 2); c.fill();
    // 人（仲間は白、主人公は赤い輪）
    for (const id of mates()) {
      const a = game.actors[id];
      if (!s.p[id]?.alive || a?.pos.room !== LS_COMMON || enterHidden.has(id) || walk.get(id)?.state === 'inside' || walk.get(id)?.state === 'wc') continue;
      c.fillStyle = '#e8eef6'; c.beginPath(); c.arc((a.pos.x + 0.5) * T, (a.pos.y + 0.5) * T, T * 0.55, 0, Math.PI * 2); c.fill();
    }
    c.fillStyle = '#ff5a4a'; c.strokeStyle = '#fff'; c.lineWidth = 2;
    c.beginPath(); c.arc((hp!.x + 0.5) * T, (hp!.y + 0.5) * T, T * 0.7, 0, Math.PI * 2); c.fill(); c.stroke();
  }

  async function alarmBand() {
    if (dead || !heroAlive()) return;
    const evs = (s.events[s.p.hero.team] ?? []).filter((e) => e.stage === s.stage && e.kind === 'alarm' && e.alarm);
    if (!evs.length) return;
    alarmClear();
    alarmStage = s.stage;
    const rows = evs.map((e) => {
      const a = e.alarm!;
      const sub = a === 'nowater' ? t('ls.alarm.sub.nowater', { name: e.to ? name(e.to) : '' }) : a === 'blackout' && e.n ? t('ls.alarm.sub.blackoutSabo') : t(`ls.alarm.sub.${a}`);
      return h('div', { class: `ls-alarm-row ${a}` }, alarmIcon(a), h('b', null, t('ls.alarm.head', { name: t(`ls.alarm.${a}`) })), h('small', null, sub));
    });
    const band = assetUrl('ui/ls/hud/ls_alarm_band');
    alarmEl = h('div', { class: `ls-alarm${band ? ' art' : ''}`, style: band ? `--band:url("${band}")` : '' }, ...rows);
    document.body.append(alarmEl);
    void alarmEl.offsetWidth;
    alarmEl.classList.add('on');
    Sound.se('lsAlarm');
    if (evs.some((e) => e.alarm === 'blackout')) {
      window.setTimeout(() => !dead && Sound.se('lsPowerOff'), 900);
      // 懐中電灯を持っていれば、すぐつける
      if ((s.p.hero.light ?? 0) > 0) window.setTimeout(() => { if (!dead) { Sound.se('toggle'); toast(t('ls.dark.light'), 'info', 2400); } }, 2000);
    }
    const el = alarmEl;
    window.setTimeout(() => { if (alarmEl === el) el.classList.add('mini'); }, 4200);
    // 警報を聞かせてから会話へ。その間は場面を進めない
    busy = true;
    await new Promise((r) => setTimeout(r, 1400));
    busy = false;
  }

  // ---- 毎フレーム ----
  // ---- 寒さの縁（UI 4 の ls_cold_edge_1〜3）：10ステージでは 1〜3＝1・4〜6＝2・7〜10＝3（全体の3割・6割で上がる）、主人公の体温が低いと 1 段濃く ----
  let coldEl: HTMLElement | null = null;
  let coldLv = -1;
  function coldEdge() {
    const p = s.p.hero;
    let lv = 0;
    if (arenaOn && !dead && p?.alive && s.phase !== 'forming') {
      lv = s.stage <= Math.round(LS_STAGES * 0.3) ? 1 : s.stage <= Math.round(LS_STAGES * 0.6) ? 2 : 3;
      if ((p.g.t ?? 100) < 25) lv = Math.min(3, lv + 1);
    }
    if (lv === coldLv) return;
    // 体温が下がって霜が1段濃くなった時、震える息（12-14 SE）
    if (lv > coldLv && coldLv > 0 && (p?.g.t ?? 100) < 25) Sound.se('lsShiver', { volume: 0.8 });
    coldLv = lv;
    if (!lv) { coldEl?.remove(); coldEl = null; return; }
    if (!coldEl) { coldEl = h('div', { class: 'ls-cold-edge', 'aria-hidden': 'true' }); document.body.append(coldEl); }
    coldEl.dataset.lv = String(lv);
  }

  /**
   * 場面ごとの曲と環境音（12-14 本人：場面ごとの4曲）。共用部屋と卓・小部屋の探索・変電室・寝室の夜。
   * 結成の間（ゲームホール）はいつもの競技の曲のまま。外の風は共用部屋・小部屋・寝室で小さく、変電室は電気のうなり
   */
  function sceneAudio() {
    if (!arenaOn || s.phase === 'forming' || s.phase === 'done') return;
    const night = bed.active() || (s.phase === 'sleep' && game.actors.hero?.pos.room === LS_BED);
    const id = info.active() ? 'ls_substation' : rooms.active() ? 'ls_search' : night ? 'ls_night' : 'ls_common';
    Sound.bgm(id, 1500);
    if (info.active()) Sound.amb('lsAmbHum', 0.55);
    else Sound.amb('lsAmbWind', night ? 0.5 : rooms.active() ? 0.25 : 0.35);
  }
  function move(dt: number) {
    if (dead) return;
    dt = Math.min(100, Math.max(0, dt));
    slot.stageLeft = 3_600_000;
    coldEdge();
    miniMap(performance.now());
    sceneAudio();
    if (busy) return;
    const wasForming = s.phase === 'forming';
    lsTick(s, dt);
    if (wasForming && s.phase !== 'forming') { afterMove(); return; } // 結成の時間切れで自動のチーム
    if (s.phase === 'forming') { moveForming(dt); lobbyCheck(); return; }
    // 12-14 本人：チームが決まったら受付室へ歩き、受付台を片付けた奥へ進むと仮想空間（共用部屋）。ほかのチームを待たない
    if (!arenaOn) { lobbyCheck(); return; }
    if (alarmEl && (alarmStage !== s.stage || s.phase === 'done')) alarmClear();
    onScene();
    if (busy) return; // 夜の一言を読んでいる間に、同じ回の続きで次のステージの集合を始めない
    // ステージの始め：アップ絵の会話の後は歩ける（トイレだけ）。卓に近づくか30秒で会議。それまで会議の持ち時間は進めない
    if (s.phase === 'meet' && heroAlive() && (gather === 'event' || gather === 'walk' || gather === 'morning')) {
      s.phaseAt = s.t;
      const hp = game.actors.hero.pos;
      if (gather === 'walk' && !inWc && (heroNearSeat() || (hp.room === LS_COMMON && Math.hypot(hp.x - TABLE_C.x, hp.y - TABLE_C.y) <= 1.6) || s.t - gatherAt >= (LS_CONF.provisional.ms as Record<string, number>).gather)) startTable();
    }
    drainLines();
    if (s.phase === 'declare' && backWalk) {
      if (!heroAlive()) backWalk = 0;
      else {
        s.phaseAt = s.t;
        for (const id of mates()) nextAt.set(id, Math.max(nextAt.get(id) ?? 0, s.t + 900 + (hashOf(id, 5) % 4) * 300));
        const gms = (LS_CONF.provisional.ms as Record<string, number>).gather;
        // 卓のそばで手を離せば、空いた丸椅子まで歩いて座る（「座る」を押してもよい）
        if (backWalk === 1 && !inWc && !seatGo && !game.actors.hero.seat && !game.actors.hero.step && !heroPushing() && (nearTable(1.8) || (freeSeatNear()?.d ?? 9) <= 1.6)) goSeat();
        if (backWalk === 1 && game.actors.hero.seat) { backWalk = 2; backAt = s.t; }
        else if (backWalk === 1 && s.t - backAt >= gms) { backWalk = 2; backAt = s.t; walkHeroToSeat(); }
        else if (backWalk === 2 && !game.actors.hero.seat && !game.actors.hero.step && !game.actors.hero.path.length) claimHeroSeat(0.6);
        const seated = mates().every((id) => !s.p[id]?.alive || !!game.actors[id]?.seat) && (!!game.actors.hero.seat || heroPushing());
        if (!seated) seatedAt = 0;
        else if (!seatedAt) seatedAt = s.t;
        // 全員が座った所を一瞬見せてから開く。まだ会話の窓を読んでいる間は待つ（最長20秒）
        if (backWalk === 2 && ((seated && s.t - seatedAt >= 350) || s.t - backAt >= 12_000) && (!talkOpen() || s.t - backAt >= 20_000)) { backWalk = 0; s.phaseAt = s.t; maybeBoard(); }
      }
    }
    if (s.phase === 'meal' && mealHold && heroAlive()) s.phaseAt = s.t;
    if (allocHold) s.phaseAt = s.t;
    // 締切（主人公のチームの持ち時間）
    const limit = lsPhaseMs(s);
    const base = (LS_CONF.provisional.ms as Record<string, number>).rooms;
    if (limit && s.t - s.phaseAt >= limit && s.phase !== 'next') {
      if (rooms.active() && s.phase === 'rooms') void rooms.leave();
      else if (info.active() && s.phase === 'rooms') void info.leave();
      else if ((s.phase === 'sleep' || (s.phase === 'give' && !s.p.hero.gave)) && heroAlive()) {
        // 寝室：主人公が寝る（行動する）まで夜は終わらない。ほかの人だけ締める（12-14 本人：残り秒はいらない）
        const before = s.seq;
        // 同じチームの仲間も、寝室では急がせない（外にいる間に時間が過ぎると、戻って寝た瞬間に全員が決まり、見に来る場面も飛んで朝になっていた。2026-12-25 本人）
        const ours = s.phase === 'sleep' && !bed.stuck() ? heroTeam()?.ids ?? [] : [];
        lsTimeout(s, (id) => id === 'hero' || ours.includes(id));
        if (s.seq !== before) afterMove();
      } else {
        // 申告を直している途中で時間が来たら、画面に出ている数で申告する（黙って本当の数に戻すと、隠すつもりの物まで卓に出てしまう）
        const { decl, tell } = (s.phase === 'declare' ? ui.local : {}) as { decl?: Bag; tell?: { scout: LsTell; trick: LsTell } };
        const onScreen: LsMove | null = decl ? { t: 'declare', n: { ...decl }, ...(tell ? { info: { ...tell } } : {}) } : null;
        if (onScreen && lsValid(s, 'hero', onScreen)) { act(onScreen); Object.assign(ui.local, { decl: undefined, tell: undefined }); }
        lsTimeout(s);
        afterMove();
      }
    } else if (s.phase === 'rooms' && limit > base && s.t - s.phaseAt >= base) {
      // 変電室の主人公だけ 120 秒。ほかの部屋の人は 90 秒で締める（主人公が小部屋なら、いつもの出方で出る）
      if (rooms.active()) void rooms.leave();
      else {
        const before = s.seq;
        lsTimeout(s, (id) => id === 'hero' && lsInfoStay(s, 'hero'));
        if (s.seq !== before) afterMove();
      }
    }
    stepSeatGo();
    hurryTable();
    stepNpcs();
    moveTeam(dt);
    sitArrived();
    chatter();
    shownCheck();
    if (rooms.active()) rooms.move(dt);
    else if (info.active()) info.move(dt);
    else if (bed.active()) { bed.tick(); if (s.phase === 'sleep') heroControls(); }
    else heroControls();
    if (s.phase === 'done') { closeBoard(); return; }
    if (board) paintBoard();
    if (s.t - lastSave > 5000) { lastSave = s.t; save(); }
  }
  /** NPC の手（卓の場面は考える間をあけて。小部屋は歩いて扉に着いた時） */
  function stepNpcs() {
    const pend = lsPending(s);
    const heroIds = heroTeam()?.ids ?? [];
    for (const id of pend) {
      if (id === 'hero') continue;
      const ringing = (s.calls ?? []).some((c) => c.to === id && c.stage === s.stage && !c.res);
      if (s.phase === 'rooms' && heroIds.includes(id) && !s.p[id].out) continue; // 部屋への出入りは歩きで出す
      if (s.phase === 'rooms' && heroIds.includes(id) && walk.get(id)?.state === 'back' && !atSeat(id)) continue; // 席に戻ってから
      if (s.phase === 'rooms' && heroIds.includes(id) && walk.get(id)?.key) continue; // 鍵の扉へ歩いている・中
      if (s.phase === 'kitchen' && heroIds.includes(id)) continue; // キッチンへ歩いてから作る
      if (s.phase === 'next' && heroIds.includes(id)) continue; // 主人公についてくる
      if (s.phase === 'sleep' && heroIds.includes(id) && heroAlive() && !bed.npcReady(id)) continue; // 寝室を見回してから・寝たふりの話の間は待つ
      // 会議：主人公が卓に着くまで待つ。札は出すが、決めるのは主人公の「決める」の時（重なったら話し合い）
      const heldMeet = s.phase === 'meet' && heroIds.includes(id) && heroAlive() && !s.p.hero.ready;
      if (heldMeet && gather !== 'table') continue;
      // 他チームの人の変電室：入ってすぐ全部済ませず、中にいる間に少しずつ（主人公が変電室にいれば着信が届くように）。主人公が卓で待てば早めに
      // （着信には待たずに出る。主人公からの呼び出しが「呼び出し中」のまま止まらないように）
      if (!ringing && s.phase === 'rooms' && !heroIds.includes(id) && s.p[id].room === 'info' && !s.p[id].out && heroAlive() && !s.p.hero.out && s.t < s.phaseAt + 12_000 + (hashOf(id, 11) % 7) * 9_000) continue;
      if ((nextAt.get(id) ?? 0) > s.t && !(s.phase === 'sleep' && bed.arrived(id))) continue;
      const v = lsView(s, id);
      let m = LS.ai(v, ctx(id)) as LsMove;
      if (!lsValid(s, id, m)) m = LS.defaultMove(s, id);
      // 会話で部屋を頼んだ人は、その部屋の札を先に出す（ほかの仲間は、その札を見てから選ぶ）
      if (heldMeet && m.t === 'plan') {
        const asked = (x: CharId) => { const q = plea.get(x); return q && q.stage === s.stage && s.p[x]?.alive && !s.p[x].plan ? q.room : null; };
        const mine = asked(id);
        if (mine && lsValid(s, id, { t: 'plan', dest: mine })) m = { t: 'plan', dest: mine };
        else if (!mine && heroIds.some((x) => x !== 'hero' && x !== id && asked(x))) { nextAt.set(id, s.t + 400); continue; }
      }
      if (heldMeet && m.t !== 'plan') { nextAt.set(id, s.t + 4000); continue; }
      if (m.t === 'pulse') { nextAt.set(id, s.t + 800); continue; }
      // マスターキー（12-15）：主人公のチームの人は、卓からロックの扉まで歩いて開ける
      if (m.t === 'unlock' && heroIds.includes(id)) {
        walk.set(id, { state: 'toDoor', room: m.room, until: 0, key: true });
        setPathTo(game, game.actors[id], DOOR_X[m.room], 4);
        continue;
      }
      const ok = npcAct(id, m);
      if (ok && heroIds.includes(id) && m.t === 'plan') say(id, tl(lsKey(`plan.${m.dest}`, m.dest !== 'info' && m.dest !== 'stay' && lsDanger(s.p[id].g) !== 'safe' && 'low'), id));
      if (ok && heroIds.includes(id) && m.t === 'chat') onNpcChat(id, m);
      // 同じ場面でもう1手（会議の札→決定）は少し間をあける
      nextAt.set(id, s.t + (heroIds.includes(id) ? 900 + (hashOf(id, 3) % 5) * 300 : 200));
      if (`${s.stage}:${s.phase}` !== sceneKey) return;
    }
  }
  /** 主人公のチームの NPC が歩く（小部屋へ・卓へ・次の部屋へ） */
  function moveTeam(dt: number) {
    const g = heroTeam();
    if (!g) return;
    for (const [i, id] of g.ids.entries()) {
      if (id === 'hero' || !s.p[id].alive) continue;
      const a = game.actors[id];
      const p = s.p[id];
      if (s.phase === 'sleep') bed.npcMove(id);
      else if (gather === 'morning' && s.phase === 'meet') {
        // 朝：「次の部屋」の扉の左右で主人公を待つ
        if (!a.path.length && !a.step) {
          const k = g.ids.filter((x) => x !== 'hero' && s.p[x].alive).indexOf(id);
          const to = { x: DOOR_X.next + (k === 0 ? -2 : 2), y: 5 };
          if (a.pos.x !== to.x || a.pos.y !== to.y) setPathTo(game, a, to.x, to.y);
          else a.pos.dir = dirTo(a.pos.x, a.pos.y, game.actors.hero.pos.x, game.actors.hero.pos.y);
        }
      }
      else if (s.phase === 'rooms' && !w0(id)) {
        let w = walk.get(id);
        if (!w && (nextAt.get(id) ?? 0) <= s.t && !p.room) {
          const m = LS.ai(lsView(s, id), ctx(id)) as LsMove;
          const room = m.t === 'enter' ? m.room : 'stay';
          if (room === 'stay') { npcAct(id, { t: 'enter', room: 'stay' }); say(id, tl('plan.stay', id)); walk.set(id, { state: 'back', room, until: 0 }); }
          else { w = { state: 'toDoor', room, until: 0 }; walk.set(id, w); setPathTo(game, a, DOOR_X[room as LsRoom], 4); }
        }
        // 主人公が卓に座って待っていれば、中の仲間はやることを済ませてすぐ戻る（12-14 本人。打ち切りではない：出る時に残りの手を全部出す）
        if (w?.state === 'inside' && s.p.hero.out && heroNearSeat(1.1)) w.until = Math.min(w.until, s.t + 1500 + (hashOf(id, 9) % 3) * 700);
        if (w?.state === 'toDoor') {
          const tx = DOOR_X[w.room as LsRoom];
          if (Math.abs(a.pos.x - tx) <= 0.6 && a.pos.y <= 4.6 && !a.step) {
            const mv: LsMove = w.key ? { t: 'unlock', room: w.room as LsRoom } : { t: 'enter', room: w.room };
            if (lsValid(s, id, mv)) {
              npcAct(id, mv);
              // 卓にいた主人公には、鍵を開けて入るのが見える
              if (w.key) { Sound.se('arkcUnlock'); if (heroAlive() && s.p.hero.out && game.actors.hero.pos.room === LS_COMMON) toast(t('ls.key.seen', { name: name(id), room: roomName(w.room) }), 'info', 3600); }
              w.state = 'inside';
              // 部屋の中で探す時間（12-14 極寒：90秒・9か所に合わせて主人公と同じくらい。主人公が卓で待てば早めに戻る）
              w.until = s.t + 45_000 + (hashOf(id) % 6) * 7000;
              Sound.se('doorOpen');
              requestRender();
            } else if (w.key) {
              // 鍵が使えなくなった（誰かが先に入った）：席へ戻る
              w.key = false;
              w.state = 'back';
              setPathTo(game, a, SEATS[seatI(id)].x, SEATS[seatI(id)].y);
            } else {
              // 使用済み：締め出された。空いている部屋を考え直す
              say(id, tl('locked', id));
              walk.delete(id);
              nextAt.set(id, s.t + 1800);
            }
          } else if (!a.path.length && !a.step) setPathTo(game, a, tx, 4);
        } else if (w?.state === 'inside' && s.t >= w.until) {
          // 中でやったこと（汲む・調べる・横になる）をまとめて出してから出る
          for (let k = 0; k < 30 && !p.out; k++) {
            const m = LS.ai(lsView(s, id), ctx(id)) as LsMove;
            if (!npcAct(id, m)) { npcAct(id, { t: 'leave', eat: emptyBag() }); break; }
          }
          w.state = 'back';
          a.pos.x = DOOR_X[w.room as LsRoom];
          a.pos.y = 4;
          setPathTo(game, a, SEATS[seatI(id)].x, SEATS[seatI(id)].y);
          // 席に着いたら、過ごし方（密談・トイレ）を決める
          nextAt.set(id, s.t + 2500 + (hashOf(id, 7) % 4) * 600);
          requestRender();
        } else if (w?.state === 'back' && !a.path.length && !a.step && (a.pos.x !== SEATS[seatI(id)].x || a.pos.y !== SEATS[seatI(id)].y)) setPathTo(game, a, SEATS[seatI(id)].x, SEATS[seatI(id)].y);
      } else if (w0(id)) {
        // トイレへ歩く・中にいる・戻る（どの場面でも）
        const w = walk.get(id)!;
        if (w.state === 'toWc' && !a.path.length && !a.step) {
          if (Math.abs(a.pos.x - WC.x) <= 0.6 && Math.abs(a.pos.y - WC.y) <= 0.6) { w.state = 'wc'; w.until = s.t + 4500; Sound.se('doorOpen'); if (w.eat && lsValid(s, id, { t: 'toilet', eat: w.eat })) npcAct(id, { t: 'toilet', eat: w.eat }); requestRender(); }
          else setPathTo(game, a, WC.x, WC.y);
        } else if (w.state === 'wc' && s.t >= w.until) {
          walk.delete(id);
          Sound.se('latch');
          setPathTo(game, a, SEATS[seatI(id)].x, SEATS[seatI(id)].y);
          requestRender();
        }
      } else if (s.phase === 'kitchen' && heroTeam()?.cook === id) {
        // 担当はキッチンへ歩いて、少し作ってから決める（仲間は卓から見ている）
        if (Math.abs(a.pos.x - KITCHEN.x) > 0.6 || Math.abs(a.pos.y - KITCHEN.y) > 0.6) { if (!a.path.length && !a.step) setPathTo(game, a, KITCHEN.x, KITCHEN.y); }
        else {
          a.pos.dir = 'left';
          if (s.t >= cookAt && lsPending(s).includes(id)) {
            let m = LS.ai(lsView(s, id), ctx(id)) as LsMove;
            if (!lsValid(s, id, m)) m = LS.defaultMove(s, id);
            npcAct(id, m);
          }
        }
      } else if (s.phase === 'next') {
        // ふだんは自分の席のまわりで過ごす（一人ずつ話しかけられるように。12-14 本人：固まってついて来て声をかけられない）。
        // 主人公が中央の扉の前まで来たら、扉の左右に並ぶ（2人が同じ所を目指して重ならないように、仲間の順で左・右）
        const hero = game.actors.hero;
        if (!heroAlive()) {
          if ((nextAt.get(id) ?? 0) <= s.t && !p.next) npcAct(id, { t: 'next' });
        } else if (!a.path.length && !a.step) {
          const k = g.ids.filter((x) => x !== 'hero' && s.p[x].alive).indexOf(id);
          const atDoor = hero.pos.room === LS_COMMON && hero.pos.x >= BED_DOOR.x - 3 && Math.abs(hero.pos.y - BED_DOOR.y) <= 2.5;
          const to = atDoor ? { x: BED_DOOR.x - 1 - (k === 0 ? 0 : 1), y: BED_DOOR.y + (k === 0 ? -1 : 1) } : IDLE_SPOTS[i];
          if (a.pos.x !== to.x || a.pos.y !== to.y) setPathTo(game, a, to.x, to.y);
          else if (!atDoor) a.pos.dir = dirTo(a.pos.x, a.pos.y, hero.pos.x, hero.pos.y);
        }
      } else if (TABLE_PHASES.includes(s.phase)) {
        if (!a.path.length && !a.step && (a.pos.x !== SEATS[seatI(id)].x || a.pos.y !== SEATS[seatI(id)].y) && a.pos.room === LS_COMMON) setPathTo(game, a, SEATS[seatI(id)].x, SEATS[seatI(id)].y);
        if (!a.step && a.pos.x === SEATS[seatI(id)].x && a.pos.y === SEATS[seatI(id)].y) a.pos.dir = dirTo(a.pos.x, a.pos.y, 10, 7.5);
      }
      moveActor(game, a, dt, speedOf(id) * (lsDanger(p.g) === 'danger' ? 0.6 : lsDanger(p.g) === 'uneasy' ? 0.85 : 1));
    }
  }
  /**
   * 12-16 本人：卓で待つ間・夜の前の、仲間どうしの雑談（頭の上の吹き出し）。1ステージ2回まで。
   * 部屋から戻って卓にいる仲間が2人いれば、1人が話しかけてもう1人が返す
   */
  let chatterAt = 0;
  let chatterN = 0;
  let chatterStage = -1;
  function chatter() {
    if (!heroAlive() || busy || topLayer() || inSide() || bed.active()) return;
    if (s.phase !== 'rooms' && s.phase !== 'next') return;
    if (chatterStage !== s.stage) { chatterStage = s.stage; chatterN = 0; chatterAt = s.t + 9000; }
    if (chatterN >= 2 || s.t < chatterAt || game.actors.hero?.pos.room !== LS_COMMON) return;
    const here = mates().filter((id) => {
      if (!s.p[id]?.alive || game.actors[id]?.pos.room !== LS_COMMON || w0(id)) return false;
      if (s.phase === 'next') return true;
      const w = walk.get(id);
      return s.p[id].out && (!w || w.state === 'back') && atSeat(id);
    });
    if (here.length < 2) return;
    const k = `${s.stage}:${chatterN}`;
    const a = here[hashOf(`chat${k}`, 1) % here.length];
    const b = here.find((x) => x !== a)!;
    say(a, tl('chat.open', a, { _k: k }), 5200);
    window.setTimeout(() => { if (!dead && s.p[b]?.alive) say(b, tl('chat.reply', b, { _k: k }), 4000); }, 2600);
    chatterN++;
    chatterAt = s.t + 16_000 + (hashOf(`chat${k}`, 2) % 6) * 1000;
  }
  /** 今その扉から入れない理由（入れる時は null） */
  const wcWhy = () => ((s.p.hero.wc ?? 0) >= LS_CONF.provisional.wcMax ? t('ls.wc.max') : locked('toilet') ? t('ls.wc.locked') : !lsCanToilet(s, 'hero', emptyBag()) ? t('ls.wc.notNow') : null);
  const atWc = (a: { x: number; y: number }) => a.x <= WC.x + 0.2 && Math.abs(a.y - WC.y) <= 1.2;
  const atBedDoor = (a: { x: number; y: number }) => a.x >= BED_DOOR.x - 0.2 && Math.abs(a.y - BED_DOOR.y) <= 1.2;
  /**
   * 共用部屋の扉（12-24 本人：移動の操作に触れただけで部屋を出入りしてしまう → どの部屋も、扉の前で右下の丸い行動ボタンを押した時だけ）。
   * 仲間がすぐそばにいる時は、扉の方を向いている時だけ（「話す」と取り合わない）
   */
  function commonDoorAct(): LsFieldAct | null {
    const a = game.actors.hero.pos;
    if (a.room !== LS_COMMON || inWc || kitchenOpen || (bed.active() && s.phase !== 'sleep')) return null;
    const free = (dir: Dir) => a.dir === dir || !mates().some((id) => { const m = game.actors[id]; return m?.pos.room === LS_COMMON && s.p[id]?.alive && walk.get(id)?.state !== 'inside' && walk.get(id)?.state !== 'wc' && Math.abs(m.pos.x - a.x) + Math.abs(m.pos.y - a.y) <= 2; });
    const go = (room: string, run: () => void): LsFieldAct => ({ act: t('act.enter'), prompt: t('ls.door.in', { room }), icon: 'cmd_knock', run });
    if (atWc(a)) return free('left') && !wcWhy() ? go(t('ls.wc.name'), () => void heroToilet()) : null;
    if (atBedDoor(a)) {
      if (!free('right')) return null;
      if (s.phase === 'sleep') return bed.active() ? go(t('ls.room.bedroom'), () => void nightBack()) : null;
      return s.phase === 'next' ? go(t('ls.room.bedroom'), () => void goNext()) : null;
    }
    // ロックの扉は閉まったまま（1段手前で止まる）なので、そこで「解除する」を出す
    const near = DOOR_ORDER.find((x) => Math.abs(a.x - DOOR_X[x]) <= 1.1);
    const d = near && a.y <= (near !== 'next' && lsKeyReady(s, 'hero', near) ? 5.1 : 4.6) ? near : undefined;
    if (!d || !free('up') || !heroDoorOk(d)) return null;
    if (d !== 'next' && lsKeyReady(s, 'hero', d)) return { act: t('ls.key.act'), prompt: t('ls.key.prompt', { room: roomName(d) }), icon: 'cmd_knock', run: () => void heroEnter(d) };
    return d === 'next' ? { act: t('ls.door.go'), prompt: t('ls.door.goNext'), icon: 'cmd_knock', run: () => void goMorning() } : go(roomName(d), () => void heroEnter(d));
  }
  /** 寝室の出口（横になる前だけ）。下を向いていれば「横になる」より先、ほかを向いていれば後 */
  function bedExitAct(): LsFieldAct | null {
    const a = game.actors.hero.pos;
    if (s.phase !== 'sleep' || bed.lying('hero') || bed.feigning() || s.p.hero.bed !== undefined) return null;
    return a.y >= LS_BED_EXIT.y - 0.05 && Math.abs(a.x - LS_BED_EXIT.x) <= 1 ? lsExitAct(() => void nightOut(), t('ls.door.outPrompt')) : null;
  }
  let actRoom = '';
  let actFrom = 0;
  /** 右下の丸い行動ボタン。部屋が変わった直後は少しの間きかない（「入る」の連打で、そのまま出たり横になったりしない） */
  function fieldAct(): LsFieldAct | null {
    const hero = game.actors.hero;
    if (busy || !hero) return null;
    if (!arenaOn || !heroAlive()) return null;
    if (hero.pos.room !== actRoom) { actRoom = hero.pos.room; actFrom = performance.now() + 450; }
    if (performance.now() < actFrom) return { act: '', prompt: '', run: () => {} };
    if (bed.active() && hero.pos.room === LS_BED) {
      if (bed.settling()) return { act: '', prompt: '', run: () => {} };
      const out = bedExitAct();
      return out && hero.pos.dir === 'down' ? out : bed.fieldAct() ?? out;
    }
    if (rooms.active()) return rooms.fieldAct();
    if (info.active()) return info.fieldAct();
    return kitchenAct() ?? commonDoorAct();
  }
  /** 主人公：入れない扉へ歩いた時に、なぜ入れないかを時々だけ出す（入るのは commonDoorAct のボタン） */
  function heroControls() {
    if (!heroAlive() || topLayer() || busy) return;
    const hero = game.actors.hero;
    if (hero.pos.room !== LS_COMMON) return;
    // トイレ：左の壁（キッチンの下）の入口
    const left = Input.isDown('left') || (Input.stickVector()?.x ?? 0) < -0.3;
    if (left && atWc(hero.pos)) { const why = wcWhy(); if (why) doorToast(why); return; }
    // 寝室：右の壁の扉（夜だけ）
    const right = Input.isDown('right') || (Input.stickVector()?.x ?? 0) > 0.3;
    if (right && atBedDoor(hero.pos)) { if (s.phase !== 'sleep' && s.phase !== 'next') doorToast(t('ls.rooms.bedLater')); return; }
    const up = Input.isDown('up') || (Input.stickVector()?.y ?? 0) < -0.3;
    if (!up || hero.pos.y > 5.05) return;
    const d = DOOR_ORDER.find((x) => Math.abs(hero.pos.x - DOOR_X[x]) <= 1.1);
    if (!d) return;
    if (!heroDoorOk(d)) {
      // 行き止まり：押し戻さず、なぜ入れないかを時々だけ出す
      if (s.phase === 'sleep' || performance.now() - doorToastAt < 2600) return;
      doorToastAt = performance.now();
      const p = s.p.hero;
      if (gather === 'morning') { toast(t('ls.morning.go')); return; }
      if (d === 'next') toast(t(s.phase === 'next' ? 'ls.next.useSide' : 'ls.rooms.notYet'));
      else if (s.phase === 'rooms' && !p.room && !p.out && locked(d as LsLockable)) { toast(t('ls.rooms.lockedRoom')); Sound.se('lsMetal'); }
      else if (s.phase === 'rooms' && !p.room && !p.out && lsReservedBy(s, 'hero', d)) toast(t('ls.rooms.reserved', { name: name(lsReservedBy(s, 'hero', d)!), room: roomName(d) }));
      else if (s.phase === 'rooms' && !p.room && !p.out) toast(tn('ls.say.locked', 'hero'));
      else toast(t(p.out ? 'ls.rooms.done' : 'ls.rooms.notYet'));
    }
  }
  const doorToast = (text: string) => { if (performance.now() - doorToastAt < 2600) return; doorToastAt = performance.now(); toast(text); };
  /**
   * 夜中の徘徊（12-14 本人）：横になる前なら寝室の出口から共用部屋へ出られる（トイレ・こっそり口にする）。
   * 寝ないと朝にならない。出るのも戻るのも、扉の前で行動ボタン（bedExitAct・commonDoorAct）
   */
  async function nightOut() {
    if (busy) return;
    busy = true;
    Sound.se('doorOpen');
    await fade(true, 260);
    if (dead || s.phase !== 'sleep') { busy = false; await fade(false, 200); return; }
    placeIn(game, 'hero', LS_COMMON, { x: BED_DOOR.x - 1, y: BED_DOOR.y });
    game.actors.hero.pos.dir = 'left';
    busy = false;
    applyRules();
    await fade(false, 260);
    toast(t('ls.night.out'));
  }
  async function nightBack() {
    if (busy || inWc) return;
    busy = true;
    await bed.back();
    busy = false;
  }
  async function goNext() {
    if (busy || s.phase !== 'next') return;
    const g = heroTeam()!;
    busy = true;
    Sound.se('lsHeavyDoor');
    // 声かけ：まだ口にしていない仲間がいれば（止めはしない）
    await fade(true, 320);
    if (dead) return;
    for (const id of g.ids) {
      if (!s.p[id].alive || s.p[id].next) continue;
      // NPC は次の部屋の前にトイレへ寄ることがある（入ったのは見えている）
      const m = id === 'hero' ? null : (LS.ai(lsView(s, id), ctx(id)) as LsMove);
      if (m && m.t === 'next' && lsValid(s, id, m)) lsSubmit(s, id, m);
      else if (lsValid(s, id, { t: 'next' })) lsSubmit(s, id, { t: 'next' });
    }
    // ほかのチームも同じ時に進む
    for (const id of lsPending(s)) if (lsValid(s, id, { t: 'next' })) lsSubmit(s, id, { t: 'next' });
    afterMove();
    busy = false;
    if ((s.phase as string) === 'done') { await fade(false, 200); return; }
    onScene();
  }

  // ---- チーム結成（ゲームホール。四択の回廊と同じ） ----
  /** 結成中に歩いて向かう所（ホールの中をばらばらに歩く。12-14 本人：NPC が全く動かない） */
  const formGoal = new Map<CharId, { x: number; y: number; at: number }>();
  function formWander(id: CharId) {
    const a = game.actors[id];
    const grid = collisionOf(game, 'main_arena');
    const grp = ccGroup(s.formation, id);
    const lead = grp.find((x) => x !== 'hero' && x !== id && grp.indexOf(x) < grp.indexOf(id));
    const taken = [...formGoal.entries()].filter(([k]) => k !== id).map(([, g]) => g);
    const free = (x: number, y: number) => grid[y]?.[x] === false && !taken.some((g) => Math.abs(g.x - x) + Math.abs(g.y - y) < 2) && Math.abs(game.actors.hero.pos.x - x) + Math.abs(game.actors.hero.pos.y - y) >= 2;
    let to: { x: number; y: number } | null = null;
    // 組んだ人は、先に組んだ人のそばへ（チームで固まって立つ）
    const lg = lead ? formGoal.get(lead) : undefined;
    if (lg) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [1, 1], [-1, 1]]) if (grid[lg.y + dy]?.[lg.x + dx] === false && !taken.some((g) => g !== lg && g.x === lg.x + dx && g.y === lg.y + dy)) { to = { x: lg.x + dx, y: lg.y + dy }; break; }
    for (let k = 0; !to && k < 40; k++) {
      const x = 2 + Math.floor(Math.random() * 29);
      const y = 6 + Math.floor(Math.random() * 8);
      if (free(x, y)) to = { x, y };
    }
    if (!to) return;
    formGoal.set(id, { ...to, at: s.t + (lead ? 3000 : 7000 + Math.random() * 6000) });
    setPathTo(game, a, to.x, to.y);
  }
  /** 主人公を誘いに歩いている NPC（そばまで来てから誘う。誘いの持ち時間 12 秒の間に、遠くから歩いて来て切れないように） */
  const formAsk = new Map<CharId, number>();
  const nextToHero = (a: { pos: { x: number; y: number } }) => {
    const hp = game.actors.hero.pos;
    const grid = collisionOf(game, 'main_arena');
    const cand = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1]].map(([dx, dy]) => ({ x: hp.x + dx, y: hp.y + dy })).filter((q) => grid[q.y]?.[q.x] === false);
    return cand.sort((p, q) => Math.hypot(p.x - a.pos.x, p.y - a.pos.y) - Math.hypot(q.x - a.pos.x, q.y - a.pos.y))[0] ?? null;
  };
  function moveForming(dt: number) {
    const f = s.formation;
    const hero = game.actors.hero;
    for (const id of npcs) {
      const a = game.actors[id];
      const asking = formAsk.get(id);
      if (asking !== undefined) {
        const near = a.pos.room === hero.pos.room && Math.abs(a.pos.x - hero.pos.x) + Math.abs(a.pos.y - hero.pos.y) <= 2;
        const m: LsMove = { t: 'form', move: { t: 'invite', to: 'hero' } };
        if (near || s.t > asking) {
          formAsk.delete(id);
          if (near && lsValid(s, id, m)) { LS.submit(s, id, m); afterMove(); if (s.phase !== 'forming') return; }
        } else if (!a.step && !a.path.length) { const q = nextToHero(a); if (q) setPathTo(game, a, q.x, q.y); }
      } else if ((formNext.get(id) ?? 0) <= s.t) {
        formNext.set(id, s.t + 5000 + (hashOf(id) % 5) * 500);
        const m = LS.ai(lsView(s, id), ctx(id)) as LsMove;
        if (m.t === 'form' && m.move.t === 'invite' && m.move.to === 'hero' && lsValid(s, id, m) && heroAlive() && formAsk.size === 0) {
          // 主人公のそばまで歩いてから誘う（同時に 1 人だけ）
          formAsk.set(id, s.t + 20000);
          const q = nextToHero(a);
          if (q) setPathTo(game, a, q.x, q.y);
        } else if (m.t === 'form' && !(m.move.t === 'invite' && m.move.to === 'hero') && lsValid(s, id, m)) {
          const before = ccGroup(s.formation, id).length;
          LS.submit(s, id, m);
          afterMove();
          if (s.phase !== 'forming') return;
          // NPC どうしで組んだら知らせる（誰がもう組んだか分かるように）
          const g2 = ccGroup(s.formation, id);
          if (g2.length > before && !g2.includes('hero')) toast(t('ls.form.paired', { names: g2.map(name).join('・') }), 'info', 2600);
        }
      }
      const inviting = formAsk.has(id) || f.invites.some((i) => i.from === id && i.to === 'hero');
      if (!inviting && a.pos.room === 'main_arena' && !a.step && !a.path.length && (formGoal.get(id)?.at ?? 0) <= s.t) formWander(id);
      moveActor(game, a, dt, speedOf(id) * (inviting ? 1 : 0.8));
    }
  }
  const formAct = (m: LsMove) => {
    if (!lsValid(s, 'hero', m)) return false;
    LS.submit(s, 'hero', m);
    afterMove();
    return true;
  };

  // ---- 会話（共用部屋：話す・耳打ち） ----
  /**
   * 話しかけた時のあいさつ（2026-12-14 本人：生活棟の「さっきぶり」がそのまま出ていた）。
   * 今の様子（結成中・戻ってきた・弱っている・主人公を信用していない）から、人ごとの言い方で（locales/ja/ls_lines.json）。
   */
  function greet(npc: NpcId): { text: string; expr?: string } | null {
    if (s.phase === 'forming') {
      // 組む気のある人は乗り気の言い方、無い人は様子見の言い方（「組もうぜ」と言ってから断らないように）
      const warm = lsValid(s, 'hero', { t: 'form', move: { t: 'invite', to: npc } }) && willJoin(npc);
      return { text: tn(`ls.say.${lsKey('greet.form', warm && 'warm')}`, npc), expr: warm ? 'smile' : 'normal' };
    }
    const p = s.p[npc];
    if (!arena() || !p?.alive || !heroTeam()?.ids.includes(npc)) return null;
    const d = lsDanger(p.g);
    if (d === 'danger') return { text: tn('ls.say.greet.danger', npc), expr: 'sad' };
    if (lsTrustOf(lsView(s, npc), ctx(npc), 'hero') < 30) return { text: tn('ls.say.greet.cold', npc), expr: 'wary' };
    if (d === 'uneasy') return { text: tn('ls.say.greet.uneasy', npc), expr: 'normal' };
    if (s.phase === 'rooms' && p.out && s.p.hero.out) return { text: tn('ls.say.greet.back', npc), expr: 'normal' };
    // 原案500（通常会話・感謝と恩返し・仲間の状態を心配）：主人公が危ない・この競技で受けた恩や恨み・間柄で、最初の一言を変える
    const r = rel(npc, 'hero');
    // 「さっきのこと」と言うので、このステージの出来事だけ
    const debt = [...s.debts].reverse().find((x) => x.from === 'hero' && x.to === npc && x.stage === s.stage);
    if (lsDanger(s.p.hero.g) === 'danger' && !r.includes('distrust')) return { text: tn(`ls.say.${lsKey('greet.worry', ...r)}`, npc), expr: 'sad' };
    if (debt && (debt.kind === 'withheld' || debt.kind === 'pactBroken')) return { text: tn('ls.say.greet.grudge', npc), expr: 'wary' };
    if (debt && (debt.kind === 'gave' || debt.kind === 'pactKept')) return { text: tn('ls.say.greet.owed', npc), expr: 'smile' };
    const k = lsKey('greet.fine', ...r, s.stage === 1 && 'new');
    return { text: tn(`ls.say.${k}`, npc), expr: k.endsWith('.lover') || k.endsWith('.close') || k.endsWith('.grown') ? 'smile' : 'normal' };
  }
  function talk(npc: NpcId): HallCommand[] {
    if (s.phase === 'forming') {
      const incoming = s.formation.invites.some((i) => i.from === npc && i.to === 'hero');
      if (incoming) return [
        { label: '一緒に組む', run: (api) => { formAct({ t: 'form', move: { t: 'reply', from: npc, yes: true } }); api.close(); } },
        { label: '断る', run: (api) => { formAct({ t: 'form', move: { t: 'reply', from: npc, yes: false } }); api.close(); } },
      ];
      return [
        { label: 'チームに誘う', disabled: !lsValid(s, 'hero', { t: 'form', move: { t: 'invite', to: npc } }), run: (api) => inviteNow(npc, api) },
      ];
    }
    if (!heroTeam()?.ids.includes(npc) || !s.p[npc]?.alive || !heroAlive()) return [];
    const canPact = lsCanTalk(s, 'hero', npc);
    const done = s.pacts.some((x) => x.stage === s.stage && ((x.a === 'hero' && x.b === npc) || (x.a === npc && x.b === 'hero')));
    return [
      { label: t('ls.cmd.talk'), icon: 'cmd_chat', run: (api) => talkTo(npc, api) },
      { label: t('ls.cmd.whisper'), icon: 'cmd_promise_check', disabled: !canPact, hint: done ? t('ls.whisper.why.done') : !canPact ? t('ls.whisper.why.late') : t('ls.talkk.head'), run: (api) => whisper(npc, api) },
    ];
  }
  /**
   * 結成中に誘われた NPC が組むか。返事はその場で（12-14 本人：アレンが「考えておく」と言って返事が後になった）。
   * 決め方は NPC どうしの誘いの返事と同じ（cc.ts ccAi：信頼＋友好−独立心が低いと 6 割で断る）。一度決めたら、話しかけ直しても変えない
   */
  function willJoin(npc: NpcId): boolean {
    // 答えはセーブに残す（開き直して頼み直すと、引き直しになっていた）
    const told = (s.formation.toHero ??= {});
    let yes = told[npc];
    if (yes === undefined) {
      const c = ctx(npc);
      const cold = c.relation('hero').trust + (c.friendship?.('hero') ?? 40) * 0.3 - c.personality.independence * 0.15 < 35;
      yes = !cold || !c.rng.chance(0.6);
      told[npc] = yes;
    }
    return yes;
  }
  function inviteNow(npc: NpcId, api: HallTalkApi) {
    if (!formAct({ t: 'form', move: { t: 'invite', to: npc } })) return;
    const yes = willJoin(npc);
    const reply: LsMove = { t: 'form', move: { t: 'reply', from: 'hero', yes } };
    if (!lsValid(s, npc, reply)) return;
    const before = ccGroup(s.formation, 'hero').length;
    LS.submit(s, npc, reply);
    afterMove();
    const joined = yes && ccGroup(s.formation, 'hero').length > before;
    Sound.se(joined ? 'confirm' : 'back');
    if (joined) formReadUntil = s.t + 2600;
    api.say(tn(joined ? 'ls.say.form.yes' : 'ls.say.form.no', npc), joined ? 'smile' : 'normal');
  }
  function talkTo(npc: NpcId, api: HallTalkApi) {
    const p = s.p[npc];
    const d = lsDanger(p.g);
    // 行き先が決まっていればそれを、無ければ様子を（返事は本当とは限らない：ゲージの低い人は強がることがある）
    if (s.phase === 'rooms' && p.plan && !p.room) api.say(tl('talk.where', npc, { room: roomName(p.plan) }));
    else api.say(tl(d === 'danger' ? 'talk.danger' : d === 'uneasy' && hashOf(npc) % 3 ? 'talk.uneasy' : 'talk.fine', npc));
  }
  /** 密談：手を組む・本当の量を教え合う・3人目を疑う（3人目が卓にいれば、ひそひそ話しているのは見える） */
  async function whisper(npc: NpcId, api: HallTalkApi) {
    if (!lsCanTalk(s, 'hero', npc)) return;
    const third = lsThird(s, 'hero', npc);
    const q = third ? s.p[third] : null;
    const away = !!q && s.phase === 'rooms' && !!q.room && q.room !== 'stay' && !q.out;
    const tn3 = third ? name(third) : '';
    const kind = await choose<LsTalkKind | null>(t('ls.talkk.head'), h('div', { class: 'dim small' }, third ? t(away ? 'ls.talkk.unseen' : 'ls.talkk.seen', { name: tn3 }) : ''), [
      { label: t('ls.talkk.pact'), value: 'pact', kind: 'primary', hint: t('ls.talkk.pactHint') },
      { label: t('ls.talkk.share'), value: 'share', hint: t('ls.talkk.shareHint') },
      { label: t('ls.talkk.suspect', { name: tn3 }), value: 'suspect', disabled: !third, hint: t('ls.talkk.suspectHint', { name: tn3 }) },
      { label: t('common.close'), value: null },
    ], { pauses: false, cancel: null });
    if (!kind || dead || !lsCanTalk(s, 'hero', npc, kind)) return;
    api.say(tl(kind === 'pact' ? 'pactAsk' : kind === 'share' ? 'shareAsk' : 'suspectAsk', 'hero', { name: tn3 }));
    const yes = lsAcceptTalk(lsView(s, npc), ctx(npc), 'hero', kind, third ?? undefined);
    if (yes && lsTalk(s, 'hero', npc, kind)) {
      afterMove();
      Sound.se('confirm');
      api.say(kind === 'share' ? shareLine(npc) : tl(kind === 'pact' ? 'pactYes' : 'suspectYes', npc, { name: tn3 }));
    } else { Sound.se('chip'); api.say(tl(kind === 'pact' ? 'pactNo' : 'talkNo', npc)); }
  }
  /** NPC から密談を持ちかけに来る（卓に戻った後。エンジンの持ちかけ s.offers） */
  function approach(exclude: NpcId[] = []): NpcId | null {
    if (s.phase === 'forming') return (s.formation.invites.find((i) => i.to === 'hero' && !exclude.includes(i.from as NpcId))?.from as NpcId) ?? null;
    if (!heroAlive() || s.phase !== 'rooms' || !s.p.hero.out || inWc) return null;
    for (const o of s.offers ?? []) {
      if (o.to !== 'hero' || exclude.includes(o.from as NpcId) || pendingPact.has(o.from) || !atSeat(o.from)) continue;
      pendingPact.add(o.from);
      return o.from as NpcId;
    }
    return null;
  }
  const pendingPact = new Set<CharId>();
  /** 主人公への話がまだ残っている人（時間切れで流れた話の「話したそう」を、次のステージまで出し続けない） */
  const offerOpen = (id: CharId) => {
    const on = s.phase === 'rooms' && (s.offers ?? []).some((o) => o.from === id && o.to === 'hero');
    if (!on) pendingPact.delete(id);
    return on && pendingPact.has(id);
  };
  async function opening(npc: NpcId, api: HallTalkApi) {
    if (s.phase === 'forming') {
      if (s.formation.invites.some((i) => i.from === npc && i.to === 'hero')) api.say(tl('invite', npc));
      return;
    }
    const o = (s.offers ?? []).find((x) => x.from === npc && x.to === 'hero');
    pendingPact.delete(npc);
    if (!o) return;
    const third = lsThird(s, npc, 'hero');
    const tn3 = third ? name(third) : '';
    api.say(tl(o.kind === 'pact' ? 'pactAsk' : o.kind === 'share' ? 'shareAsk' : 'suspectAsk', npc, { name: tn3 }));
    const hint = o.kind === 'pact' ? t('ls.talkk.pactHint') : o.kind === 'share' ? t('ls.talkk.shareHint') : t('ls.talkk.suspectHint', { name: tn3 });
    const yes = await choose<boolean>(`${t('ls.cmd.whisper')}：${o.kind === 'suspect' ? t('ls.talkk.suspect', { name: tn3 }) : t(`ls.talkk.${o.kind}`)}`, h('div', { class: 'dim small' }, hint), [{ label: o.kind === 'pact' ? tl('pactYes', 'hero') : t(o.kind === 'share' ? 'ls.share.yes' : 'ls.cook.yes'), value: true, kind: 'primary' }, { label: tl(o.kind === 'pact' ? 'pactNo' : 'talkNo', 'hero'), value: false }], { pauses: false, cancel: false });
    if (dead || !lsValid(s, 'hero', { t: 'chatReply', from: npc, yes })) return;
    ui.submit({ t: 'chatReply', from: npc, yes });
    afterMove();
    Sound.se(yes ? 'confirm' : 'chip');
    if (yes && o.kind === 'share') api.say(shareLine(npc));
    // 卓に座って答えた時は、聞く言葉が残っていなければ会話を閉じて、そのまま報告へ（×を押すまで会議が始まらなかった。2026-12-24）
    else if (game.actors.hero.seat) api.close();
  }

  // ---- トイレ（左の壁のキッチンの下。ひとりになれる唯一の場所） ----
  async function heroToilet() {
    if (busy || inWc || !heroAlive()) return;
    const why = wcWhy();
    if (why) { toast(why); return; }
    busy = true;
    closeBoard();
    Sound.se('doorOpen');
    await fade(true, 200);
    inWc = true;
    applyRules();
    await fade(false, 200);
    busy = false;
    const eat = await new Promise<Bag>((res) => {
      // 12-14 本人：あまり綺麗ではない和式の便器を背景に、赤い丸ボタン「こっそり食べる」→ バッグから選んで口にする（見られない）
      const p = s.p.hero;
      const pick = emptyBag();
      let picking = false;
      const side = h('div', { class: 'ls-wc-side' });
      // 12-14 納品のトイレの中（和式・論理 1136×470）。入ると扉のスライド鍵が閉まる
      const lock = ckArt('ls_wc_lock_open', 'ls-wc-lock');
      const stage = h('div', { class: 'ls-big-stage ls-wc' }, ckArt('ls_wc_bg', 'ls-big-bg'), lock, side);
      const el = h('div', { class: 'ls-overlay ls-big-bg-dim ls-wc-room' }, h('div', { class: 'ls-big' }, h('h2', null, t('ls.wc.name'), h('small', null, t('ls.wc.note2'))), stage));
      let left = false;
      const leave = () => { if (left) return; left = true; lock.src = CK('ls_wc_lock_open'); window.setTimeout(() => { closeLayer(layer); res(pick); }, 260); };
      const layer = openLayer(el, { name: 'lsWc', pausesClock: false, onCancel: leave });
      window.setTimeout(() => { lock.src = CK('ls_wc_lock_locked'); Sound.se('latch'); }, 350);
      const render = () => {
        const out = button(t('ls.wc.leave'), leave, { kind: picking ? undefined : 'secondary', cls: 'ls-wc-out' });
        if (!picking) {
          const rb = redButton(t('ls.wc.sneak'), { size: 170, icon: 'sneak', cls: 'ls-wc-red' });
          rb.setDisabled(p.bag.water + p.bag.bread <= 0);
          rb.el.addEventListener('click', () => { Sound.se('select'); picking = true; render(); });
          side.replaceChildren(h('div', { class: 'ls-wc-bag' }, bagIcon('hero', lsFill(p.bag), undefined), h('small', null, itemsText(p.bag))), rb.el, out);
          return;
        }
        const rows = (['water', 'bread'] as const).filter((it) => p.bag[it] > 0).map((it) => h('div', { class: 'ls-decl' }, itemIcon(it), h('span', null, itemName(it)),
          button('－', () => { if (pick[it] > 0) { pick[it]--; render(); } }, { small: true, disabled: pick[it] <= 0, cls: 'ls-step-btn minus' }),
          h('b', null, String(pick[it])),
          button('＋', () => { if (pick[it] < p.bag[it]) { pick[it]++; render(); } }, { small: true, disabled: pick[it] >= p.bag[it], cls: 'ls-step-btn plus' }),
          h('small', null, `/ ${p.bag[it]}`)));
        side.replaceChildren(h('div', { class: 'ls-wc-pick' }, h('b', null, t('ls.wc.pickHead')), ...(rows.length ? rows : [h('span', { class: 'dim' }, t('ls.none'))]), h('small', null, t('ls.wc.pickNote'))),
          button(t(pick.bread <= 0 && pick.water > 0 ? 'ls.wc.drinkLeave' : 'ls.wc.eatLeave'), leave, { kind: 'primary', disabled: pick.water + pick.bread <= 0, cls: 'ls-wc-out' }), out);
      };
      render();
    });
    if (dead) return;
    // 中で口にした物（出る時にまとめて。入ったことは全員に見える）
    const m: LsMove = { t: 'toilet', eat };
    const wcBefore = lsG4(s.p.hero.g);
    if (lsValid(s, 'hero', m)) ui.submit(m);
    afterMove();
    Sound.se('lsFlush');
    window.setTimeout(() => !dead && Sound.se('latch'), 700);
    await fade(true, 160);
    inWc = false;
    const hero = game.actors.hero;
    hero.pos.x = WC.x + 1;
    hero.pos.y = WC.y;
    hero.pos.dir = 'right';
    applyRules();
    await fade(false, 160);
    if (bagSum(eat) > 0) await lsShowGain(t('ls.gain.wc'), [{ id: 'hero', before: wcBefore, after: lsG4(s.p.hero.g) }]);
    maybeBoard();
  }

  // ---- キッチン（左の壁）：主人公が担当になった時の大きい画面 ----
  let kitchenOpen = false;
  /** キッチンの前まで歩いてきたら、右下の丸い行動ボタンで「調理する」（12-14 本人：コマンドで移動しない） */
  function kitchenAct(): { act: string; prompt: string; run: () => void } | null {
    if (s.phase !== 'kitchen' || kitchenOpen || heroTeam()?.cook !== 'hero' || heroTeam()?.meal) return null;
    const a = game.actors.hero?.pos;
    if (!a || a.room !== LS_COMMON || Math.abs(a.x - KITCHEN.x) > 1.2 || Math.abs(a.y - KITCHEN.y) > 1.6) return null;
    return { act: t('ls.cook.act'), prompt: t('ls.cook.prompt'), run: () => void heroKitchen() };
  }
  async function heroKitchen() {
    if (kitchenOpen || dead || s.phase !== 'kitchen' || heroTeam()?.cook !== 'hero' || heroTeam()?.meal) return;
    kitchenOpen = true;
    closeBoard();
    busy = true;
    await fade(true, 200);
    const hero = game.actors.hero;
    // 12-14 本人：コマンドで移動しない。キッチンの前まで歩いてきてから（向きだけ）
    hero.pos.dir = 'left';
    hero.path = [];
    hero.step = undefined;
    requestRender();
    await fade(false, 200);
    busy = false;
    const g = heroTeam()!;
    const alive = Math.max(1, lsAlive(s, g).length);
    const V = LS_CONF.approved.value;
    const okN = Math.round((g.pot * V.cook) / alive);
    const badN = Math.round((g.pot * V.cookFail) / alive);
    // 12-14 納品のキッチンの大画面（コンロ・鍋4状態・炎・湯気・煙・つまみ・つまみ食いのスプーン、論理 1136×470）
    await new Promise<null>((res) => {
      // 段階③：傷んだ食材を持っていれば、仲間1人の皿に混ぜられる（誰が混ぜたかは出ない。体調を崩したのは全員に見える）
      let spoil: CharId | null = null;
      const spoilRow = h('div', { class: 'ls-ck-spoil' });
      if ((s.p.hero.bag.spoiled ?? 0) > 0) {
        const mates = lsAlive(s, g).filter((id) => id !== 'hero');
        const paintSpoil = () => spoilRow.replaceChildren(h('span', { class: 'lbl' }, itemIcon('spoiled'), t('ls.kitchen.spoil')), ...mates.map((id) => {
          const b = h('button', { class: `ls-ck-chip${spoil === id ? ' on' : ''}`, type: 'button' }, face(id, 'ls-face-xs'), h('small', null, name(id)));
          b.addEventListener('click', () => { spoil = spoil === id ? null : id; Sound.se('select'); paintSpoil(); });
          return b;
        }));
        paintSpoil();
      }
      const ok = redButton(t('ls.kitchen.ok'), { size: 150, icon: 'cook', cls: 'ls-kit-red' });
      const bad = redButton(t('ls.kitchen.bad'), { size: 150, icon: 'sneak', cls: 'ls-kit-red' });
      const pot = ckArt('ls_ck_pot_raw', 'ls-ck-pot');
      const flame = ckArt('ls_ck_flame_1', 'ls-ck-flame');
      const glow = ckArt('ls_ck_flame_glow', 'ls-ck-glow');
      const steam = ckArt('ls_ck_steam_1', 'ls-ck-steam');
      const knob = ckArt('ls_ck_knob_off', 'ls-ck-knob');
      const spoon = ckArt('ls_ck_spoon', 'ls-ck-spoon');
      const stage = h('div', { class: 'ls-big-stage ls-ck' }, ckArt('ls_ck_bg', 'ls-big-bg'), glow, flame, steam, pot, knob, ckArt('ls_ck_knob_off', 'ls-ck-knob2'), spoon,
        h('div', { class: 'ls-ck-side' },
          h('div', { class: 'ls-ck-note' }, t('ls.kitchen.note', { n: g.pot, alive })),
          h('div', { class: 'ls-kit-row' },
            h('div', { class: 'ls-kit-opt' }, ok.el, h('small', null, t('ls.kitchen.okSub', { n: okN }))),
            h('div', { class: 'ls-kit-opt' }, bad.el, h('small', null, t('ls.kitchen.badSub', { n: badN, sneak: LS_CONF.provisional.sneak })))),
          h('div', { class: 'ls-ck-note dim' }, t('ls.kitchen.badNote')), spoilRow));
      const el = h('div', { class: 'ls-overlay ls-big-bg-dim' }, h('div', { class: 'ls-big' }, h('h2', null, t('ls.kitchen.head')), stage));
      const layer = openLayer(el, { name: 'lsKitchen', pausesClock: false, onCancel: () => {} });
      let chosen = false;
      let fxT = 0;
      const fx = (on: 'cook' | 'ok' | 'fail' | 'off') => {
        clearInterval(fxT);
        stage.dataset.fx = on;
        let k = 0;
        if (on === 'off') return;
        fxT = window.setInterval(() => {
          k++;
          if (on === 'cook') flame.src = CK(`ls_ck_flame_${(k % 3) + 1}`);
          if (on === 'fail') steam.src = CK(`ls_ck_smoke_${(k % 2) + 1}`);
          else steam.src = CK(`ls_ck_steam_${(k % 3) + 1}`);
        }, 140);
      };
      const done = (v: null) => { clearInterval(fxT); clearInterval(tick); closeLayer(layer); res(v); };
      const cook = async (sab: boolean) => {
        if (chosen) return;
        chosen = true;
        Sound.se('confirm');
        ok.setDisabled(true);
        bad.setDisabled(true);
        // つまみ → 火 → 煮える（わざと失敗はスプーンでこっそり一口）
        knob.src = CK('ls_ck_knob_on');
        Sound.se('lsIgnite');
        pot.src = CK('ls_ck_pot_cooking');
        fx('cook');
        window.setTimeout(() => !dead && Sound.se('lsPot'), 500);
        if (sab) { stage.classList.add('sneak'); await sleep(1100); stage.classList.remove('sneak'); await sleep(500); }
        else await sleep(1600);
        if (dead) { done(null); return; }
        const cm: LsMove = { t: 'cookDo', sabotage: sab, spoil };
        if (lsValid(s, 'hero', cm)) { ui.submit(cm); afterMove(); }
        const fail = heroTeam()?.meal === 'fail';
        knob.src = CK('ls_ck_knob_off');
        Sound.se(fail ? 'lsBurn' : 'lsLid');
        pot.src = CK(fail ? 'ls_ck_pot_fail' : 'ls_ck_pot_ok');
        fx(fail ? 'fail' : 'ok');
        stage.classList.add(fail ? 'res-fail' : 'res-ok');
        await sleep(1400);
        done(null);
      };
      ok.el.addEventListener('click', () => void cook(false));
      bad.el.addEventListener('click', () => void cook(true));
      // 時間切れはふつうに作る（エンジンの既定）
      const tick = window.setInterval(() => { if (!chosen && (dead || s.phase !== 'kitchen' || heroTeam()?.meal)) done(null); }, 300);
    });
    kitchenOpen = false;
    if (dead) return;
    seatTeam();
    maybeBoard();
  }

  let allocShown = 0;
  let allocHold = false;
  /** 抗議の決着の後の、このステージの最後の分け方（分けてもらった物＋抗議で動いた物）。閉じるまで次の場面の時間は進めない */
  function showFinalAlloc() {
    const g = heroTeam();
    if (!g) return;
    const ev0 = (s.events[s.p.hero.team] ?? []).filter((e) => e.stage === s.stage);
    const got = new Map<CharId, Bag>(lsAlive(s, g).map((id) => [id, emptyBag()]));
    for (const x of g.gives ?? []) for (const [to, b] of Object.entries(x.alloc)) { const m = got.get(to as CharId); if (m) for (const it of LS_ITEMS) m[it] += fixBag(b)[it]; }
    const moved: string[] = [];
    for (const e of ev0) {
      if (e.kind !== 'protestWon' || !e.who || !e.to || !e.item) continue;
      const a = got.get(e.who), b = got.get(e.to);
      if (a) a[e.item]++;
      if (b && b[e.item] > 0) b[e.item]--;
      moved.push(t('ls.ev.protestWon', { name: name(e.to), to: name(e.who), item: itemName(e.item) }));
    }
    allocHold = true;
    Sound.se('confirm');
    openPane((close) => [
      h('div', { class: 'ls-formed-head' }, h('h2', null, t('ls.alloc.title')), button('×', close, { small: true, kind: 'ghost', cls: 'ls-x' })),
      ...moved.map((x) => h('div', { class: 'ls-pane-note' }, x)),
      h('div', { class: 'ls-plan-row' }, ...[...got.entries()].map(([id, b]) => h('div', { class: `ls-plan-card${id === 'hero' ? ' me' : ''}` },
        h('img', { src: portraitUrl(id, 'normal'), alt: '' }), h('b', null, name(id)),
        h('div', { class: 'ls-alloc-items' }, ...(bagSum(b) ? LS_ITEMS.filter((it) => b[it] > 0).map((it) => itemIcon(it, b[it])) : [h('span', { class: 'dim' }, t('ls.none'))]))))),
      button(t('ls.plan.go'), close, { kind: 'primary', cls: 'ls-plan-go' }),
    ], 'ls-formed ls-plan', () => { allocHold = false; s.phaseAt = s.t; });
  }
  /**
   * 会議の後：誰がどこへ行くかの確かめの画面（12-16 本人）。全員が席を立つ。閉じるまで時間は進めない
   */
  async function planReview() {
    const g = heroTeam();
    if (!g || dead) return;
    busy = true;
    for (const id of g.ids) if (s.p[id]?.alive && game.actors[id]?.seat) releaseSeat(game, id);
    requestRender();
    await new Promise<void>((res) => {
      openPane((close) => [
        h('div', { class: 'ls-formed-head' }, h('h2', null, t('ls.plan.title', { n: s.stage })), button('×', close, { small: true, kind: 'ghost', cls: 'ls-x' })),
        h('div', { class: 'ls-plan-row' }, ...g.ids.filter((id) => s.p[id]?.alive).map((id) => {
          const d = s.p[id].plan ?? 'stay';
          return h('div', { class: `ls-plan-card${id === 'hero' ? ' me' : ''} ${d}` }, h('img', { src: portraitUrl(id, 'normal'), alt: '' }), h('b', null, name(id)), h('span', { class: `ls-plan-dest ${d}` }, roomName(d)));
        })),
        h('p', { class: 'ls-pane-note' }, t('ls.plan.note')),
        button(t('ls.plan.go'), close, { kind: 'primary', cls: 'ls-plan-go' }),
      ], 'ls-formed ls-plan', () => res());
    });
    busy = false;
    s.phaseAt = s.t;
  }

  // ---- ステージの始め：歩く → 卓に着くと会議（2026-12-14 本人） ----
  /** 卓に着いた：会議の持ち時間はここから。主人公も席へ */
  function startTable() {
    const g = heroTeam();
    if (!g || gather !== 'walk') return;
    gather = 'table';
    s.phaseAt = s.t;
    // 卓のそばまで歩いてきた時だけ、近い空いた丸椅子に座る（離れた所からは移さない。12-14 本人：コマンドやいきなりの移動はしない。12-16：空いている椅子へ）
    claimHeroSeat(4.1);
    seatTeam();
    for (const id of mates()) nextAt.set(id, s.t + 900 + (hashOf(id) % 4) * 600);
    Sound.se('select');
    maybeBoard();
  }
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  /** 状況の画面の「決める」：重なっていなければ全員の札を確定。重なっていたら会話の画面で話し合い */
  function decide() {
    if (dead || s.phase !== 'meet' || !s.p.hero.plan || s.p.hero.ready || gather === 'talk') return;
    // まだ札を出していない仲間は今決める
    for (const id of mates()) {
      if (!s.p[id].alive || s.p[id].plan) continue;
      let m = LS.ai(lsView(s, id), ctx(id)) as LsMove;
      if (m.t !== 'plan' || !lsValid(s, id, m)) m = { t: 'plan', dest: 'stay' };
      npcAct(id, m);
    }
    Sound.se('confirm');
    const dup = lsOverlaps(lsView(s, 'hero'))[0];
    if (!dup) { readyAll(); return; }
    void overlapTalk(dup.room, dup.ids);
  }
  function readyAll() {
    if (dead || s.phase !== 'meet') return;
    for (const id of mates()) if (s.p[id].alive && lsValid(s, id, { t: 'ready' })) npcAct(id, { t: 'ready' });
    gather = 'done';
    choices = null;
    if (lsValid(s, 'hero', { t: 'ready' })) act({ t: 'ready' });
  }
  /** 譲ってもらった・分けてもらったことがあるか（前の言い分が本当か） */
  const owedBy = (from: CharId, to: CharId) => (s.events[s.p.hero.team] ?? []).some((e) => (e.kind === 'yielded' || e.kind === 'gave') && e.who === from && e.to === to);
  /** 行き先が重なった時の話し合い（会話の画面）。重なった人が言い分を言い、3人目が一言。主人公は 譲る／理由を言って譲らない（3人目なら どちらに行ってもらうか） */
  async function overlapTalk(room: LsDest, ids: CharId[]) {
    const g = heroTeam();
    if (!g) return;
    gather = 'talk';
    s.phaseAt = s.t;
    const title = t('ls.dup.title', { room: roomName(room) });
    const k = room === 'water' ? 'w' : room === 'food' ? 'f' : 'r';
    const byNeed = [...ids].sort((a, b) => s.p[a].g[k] - s.p[b].g[k]);
    const third = lsAlive(s, g).find((x) => !ids.includes(x)) ?? null;
    pushChat({ who: null, text: t('ls.dup.sys', { names: ids.map(name).join('と'), room: roomName(room) }), kind: 'sys' });
    setChoices({ title, ask: '', items: [] });
    openBoard();
    for (const id of ids) {
      if (id === 'hero') continue;
      await sleep(900);
      if (dead || gather !== 'talk') return;
      say(id, tl(lsDanger(s.p[id].g) === 'safe' && s.p[id].g[k] >= 45 ? 'dup.claim.ok' : 'dup.claim.low', id, { room: roomName(room) }), 6000);
      paintBoard(true);
    }
    if (third && third !== 'hero') {
      await sleep(1100);
      if (dead || gather !== 'talk') return;
      say(third, tl('dup.third', third, { name: name(byNeed[0]) }), 6000);
      paintBoard(true);
    }
    await sleep(500);
    if (dead || gather !== 'talk') return;
    if (ids.includes('hero')) {
      const others = ids.filter((x) => x !== 'hero');
      const owed = others.some((o) => owedBy('hero', o));
      setChoices({ title, ask: t('ls.dup.askHero'), note: t('ls.dup.rule'), items: [
        { label: t('ls.dup.yield'), sub: t('ls.dup.yieldSub'), primary: true, run: () => yieldPick(room, title) },
        { label: t('ls.dup.keepDebt'), sub: owed ? t('ls.dup.keepDebtOk') : t('ls.dup.keepDebtNo'), run: () => void heroKeeps(room, others, 'debt', title) },
        { label: t('ls.dup.keepTeam'), sub: t('ls.dup.keepTeamSub'), run: () => void heroKeeps(room, others, 'team', title) },
      ] });
    } else {
      setChoices({ title, ask: t('ls.dup.askThird'), note: t('ls.dup.rule'), items: [
        ...ids.map((id) => ({ label: t('ls.dup.letGo', { name: name(id) }), sub: id === byNeed[0] ? t('ls.dup.lowSub') : undefined, run: () => void thirdPicks(room, ids, id, title) })),
        { label: t('ls.dup.noComment'), run: () => void thirdPicks(room, ids, null, title) },
      ] });
    }
  }
  /** 重なりが残った時、ゲージで決まる順（resolveMeet と同じ：その部屋のゲージが低い人が入る）で主人公が負けるか */
  function heroLosesDup(room: LsDest, ids: CharId[]): boolean {
    const need = (id: CharId) => (room === 'water' ? s.p[id].g.w : room === 'food' ? s.p[id].g.f : room === 'supply' ? s.p[id].g.t : 999);
    const order = [...ids].sort((a, b) => need(a) - need(b) || s.priority.indexOf(a) - s.priority.indexOf(b));
    return order[0] !== 'hero';
  }
  const takenBy = (not: CharId) => (heroTeam()?.ids ?? []).filter((x) => x !== not && s.p[x].alive).map((x) => s.p[x].plan).filter((x): x is LsDest => !!x);
  function yieldPick(room: LsDest, title: string) {
    const taken = takenBy('hero');
    const opts = (['water', 'food', 'supply', 'stay'] as LsDest[]).filter((d) => d !== room && (d === 'stay' || (!taken.includes(d) && !locked(d as LsLockable))));
    setChoices({ title, ask: t('ls.dup.where'), items: opts.map((d) => ({ label: roomName(d), run: () => void heroYield(d) })) });
  }
  async function heroYield(dest: LsDest) {
    if (dead || !lsValid(s, 'hero', { t: 'yield', dest })) { finishTalk(); return; }
    ui.submit({ t: 'yield', dest });
    pushChat({ who: 'hero', text: t('ls.me.yield', { room: roomName(dest) }) });
    afterMove();
    setChoices({ title: choices?.title, ask: '', items: [] });
    await sleep(1500);
    finishTalk();
  }
  /** NPC が譲るなら、空いている部屋へ札を替える */
  function npcYield(id: CharId, room: LsDest): boolean {
    const dest = lsYieldDest(lsView(s, id), takenBy(id).concat(room, LS_OPEN.filter((r) => locked(r as LsLockable))));
    if (!npcAct(id, { t: 'yield', dest })) return false;
    say(id, tl('dup.yield', id, { room: roomName(dest) }), 6000);
    return true;
  }
  async function heroKeeps(room: LsDest, others: CharId[], reason: 'debt' | 'team', title: string) {
    pushChat({ who: 'hero', text: t(`ls.me.keep.${reason}`) });
    setChoices({ title, ask: '', items: [] });
    for (const id of others) {
      await sleep(1000);
      if (dead || gather !== 'talk') return;
      if (!(lsWillYield(lsView(s, id), ctx(id), 'hero', room, reason) && npcYield(id, room))) say(id, tl('dup.keep', id), 6000);
      paintBoard(true);
    }
    await sleep(900);
    finishTalk();
  }
  async function thirdPicks(room: LsDest, ids: CharId[], pick: CharId | null, title: string) {
    pushChat({ who: 'hero', text: pick ? t('ls.me.letGo', { name: name(pick), room: roomName(room) }) : t('ls.me.noComment') });
    setChoices({ title, ask: '', items: [] });
    const k = room === 'water' ? 'w' : room === 'food' ? 'f' : 'r';
    // 頼まれた時は頼まれなかった方が、何も言わなければゲージに余裕のある方が考える
    const asked = pick ? ids.filter((x) => x !== pick) : [[...ids].sort((a, b) => s.p[b].g[k] - s.p[a].g[k])[0]];
    for (const id of asked) {
      await sleep(1000);
      if (dead || gather !== 'talk') return;
      const other = pick ?? ids.find((x) => x !== id)!;
      const v = lsView(s, id);
      const yes = lsWillYield(v, ctx(id), other, room, pick ? 'ask' : null) || (!!pick && lsTrustOf(v, ctx(id), 'hero') >= 62);
      if (!(yes && npcYield(id, room))) say(id, tl('dup.keep', id), 6000);
      paintBoard(true);
    }
    await sleep(900);
    finishTalk();
  }
  function finishTalk() {
    if (dead || s.phase !== 'meet' || gather !== 'talk') return;
    const rest = lsOverlaps(lsView(s, 'hero'));
    if (rest.length) pushChat({ who: null, text: t('ls.dup.byGauge', { room: roomName(rest[0].room) }), kind: 'sys' });
    paintBoard(true);
    // 12-16 本人：譲らずに負けた主人公は、残った部屋から選び直す（選んだ部屋が会議で決まった部屋＝背いたことにならない）
    const mine = rest.find((d) => d.ids.includes('hero'));
    if (mine && heroLosesDup(mine.room, mine.ids)) {
      const room = mine.room;
      const taken = new Set(takenBy('hero').filter((d) => d !== room));
      taken.add(room);
      const opts = (['water', 'food', 'supply', 'info', 'stay'] as LsDest[]).filter((d) => d === 'stay' || (!taken.has(d) && !locked(d as LsLockable)));
      setTimeout(() => {
        if (dead || s.phase !== 'meet' || gather !== 'talk') return;
        Sound.se('notice');
        setChoices({ title: choices?.title ?? t('ls.dup.lostTitle'), ask: t('ls.dup.lostAsk', { room: roomName(room) }), note: t('ls.dup.lostNote'), items: opts.map((d) => ({
          label: roomName(d),
          sub: d === 'stay' ? t('ls.room.stayLong') : t(`ls.room.${d}Sub`),
          run: () => {
            if (dead || s.phase !== 'meet') return;
            if (lsValid(s, 'hero', { t: 'plan', dest: d })) act({ t: 'plan', dest: d });
            pushChat({ who: 'hero', text: t('ls.me.replan', { room: roomName(d) }) });
            setChoices({ title: choices?.title, ask: '', items: [] });
            paintBoard(true);
            setTimeout(() => readyAll(), 900);
          },
        })) });
        paintBoard(true);
      }, 1600);
      return;
    }
    setTimeout(() => readyAll(), rest.length ? 1800 : 1000);
  }

  // ---- アップ絵の会話（ステージの始めと終わり。2026-12-14 本人：一通り終わったら寂しいのでまたアップ絵の会話→次へ） ----
  type UpPick = { kind: 'warm' | 'self' | 'plain'; label: string };
  interface UpScript { tag: string; speaker: CharId; lines: { who: CharId; text: string; expr: string }[]; picks: UpPick[]; vars: Record<string, string>; re?: string }
  /** いちばん欲しい部屋（休養は眠りでしか戻らないので、水分・満腹・体温から） */
  const needRoom = (id: CharId): LsDest => { const g = s.p[id].g; return g.w <= g.f && g.w <= g.t ? 'water' : g.f <= g.t ? 'food' : 'supply'; };
  const exprFor = (id: CharId) => { const d = lsDanger(s.p[id].g); return d === 'danger' ? 'pale' : d === 'uneasy' ? 'tired' : 'normal'; };
  function upPicks(topic: string, vars: Record<string, string>): UpPick[] {
    return (['warm', 'self', 'plain'] as const).map((kind) => ({ kind, label: t(`ls.up.pick.${topic}.${kind}`, vars) }));
  }
  /**
   * 12-16 本人：ふだんの話（日常会話）。ステージの始め・終わりの会話が「給水所に行かせて」ばかりだったので、人ごとの話題を足す。
   * 話題は1試合に1回ずつ（使った話題は使わない）。打ち明け話（confide）は主人公を信頼している人だけ、ステージ4から、1試合に1人
   */
  const DAILY = ['cold', 'food', 'sleep', 'home', 'outside', 'others', 'count', 'habit', 'past', 'team', 'smell'] as const;
  const usedDaily = new Set<string>();
  /** 「◯◯に行かせて」「もう限界」を最後に言ったステージ（人ごと）。同じ人が続けて言わない（12-16 試遊の通し：ココが3ステージ続けて給水所） */
  const needSaid = new Map<CharId, number>();
  /** 会話で「この部屋に行かせて」と頼んだ人の、会議での行き先（任せると答えたのに別の部屋を選んでいた。2026-12-24） */
  const plea = new Map<CharId, { stage: number; room: LsDest }>();
  /** 部屋へ行けば戻せるゲージ（休養は入れない。休養だけが低い人が「給水所に行かないと持たない」と言っていた。2026-12-25） */
  const minNeed = (id: CharId) => Math.min(s.p[id].g.w, s.p[id].g.f, s.p[id].g.t);
  const needDanger = (id: CharId) => lsDanger({ ...s.p[id].g, r: 100 });
  const needOk = (id: CharId) => minNeed(id) < 12 || (needSaid.get(id) ?? -9) < s.stage - 1;
  let confided = false;
  function dailyScript(al: CharId[], when: 'start' | 'end', force?: 'half' | 'deep'): UpScript | null {
    const seed = hashOf(`daily${when}${al.join('')}${heroTeam()?.ids.join('') ?? ''}`, s.stage);
    // 打ち明け話：信頼している仲間が1人いれば（1試合に1回）
    const trusted = al.filter((id) => lsTrustOf(lsView(s, id), ctx(id), 'hero') >= 60);
    // 嘘・約束破り・出し惜しみがあったチームで「言うことと動きが一致している」とは言わない
    const rough = s.debts.some((d) => ['lie', 'withheld', 'pactBroken', 'refused'].includes(d.kind) && !!heroTeam()?.ids.includes(d.from));
    let theme: string | null = force ?? null;
    let speaker = al[seed % al.length];
    if (!theme && !confided && s.stage >= 4 && trusted.length && seed % 3 === 0) { theme = 'confide'; speaker = trusted[seed % trusted.length]; confided = true; }
    if (!theme) {
      const rest = DAILY.filter((x) => !usedDaily.has(x) && !(when === 'end' && x === 'sleep') && !(x === 'team' && rough) && !(x === 'count' && s.stage >= 10));
      if (!rest.length) return null;
      theme = rest[seed % rest.length];
    }
    usedDaily.add(theme);
    const vars: Record<string, string> = { n: String(s.stage) };
    const lines = [{ who: speaker, text: tl(`ev.daily.${theme}`, speaker, vars), expr: theme === 'confide' || theme === 'home' ? 'sad' : theme === 'team' || theme === 'food' || theme === 'outside' ? 'smile' : exprFor(speaker) }];
    if (theme === 'confide') lines.push({ who: speaker, text: tl('ev.daily.confide2', speaker, vars), expr: 'normal' });
    else {
      const other = al.find((x) => x !== speaker);
      if (other) lines.push({ who: other, text: tl('ev.daily.chime', other, { _t: theme }), expr: exprFor(other) });
    }
    // 打ち明け話は話し手が2行（1行目の後に主人公の返事）。ほかはもう一人の合いの手
    return { tag: t(when === 'start' ? 'ls.up.start' : 'ls.up.end', { n: s.stage }), speaker, lines, picks: upPicks(`daily.${theme}`, vars), vars, re: 'ev.re.daily' };
  }
  function startScript(al: CharId[]): UpScript {
    const g = heroTeam()!;
    const fallen = g.ids.filter((id) => !s.p[id].alive && s.p[id].died === s.stage - 1);
    const byLow = [...al].sort((a, b) => minNeed(a) - minNeed(b));
    let topic = 'fine';
    let speaker = al[hashOf('up', 1) % al.length];
    const vars: Record<string, string> = {};
    // 原案500（到着：ロック・最終局面・残りの人数・前の夜の布団・部屋の冷え）
    const locks = g.locks ?? [];
    const lastBeds = g.lastNight?.beds ?? [];
    const heroPair = lastBeds.find((b) => b.people.length >= 2 && b.people.includes('hero'));
    const pairMate = heroPair?.people.find((x) => x !== 'hero' && al.includes(x));
    const leftMate = heroPair ? al.find((x) => !heroPair.people.includes(x)) : undefined;
    const chilled = (s.events[s.p.hero.team] ?? []).some((e) => e.kind === 'chilled' && e.where === 'bed' && e.stage === s.stage - 1);
    let sub: (string | false)[] = [];
    if (s.stage === 1) topic = 'first';
    else if (fallen.length) { topic = 'loss'; vars.name = name(fallen[0]); sub = rel(speaker, fallen[0]); }
    // 12-16 本人：「給水所に行かせて」ばかりだった→危ない時はいつも、弱っている時は3回に1回だけ。ほかはふだんの話
    // 行きたい部屋がロックされている時は、行かせてと言わずロックの話をする
    else if (needOk(byLow[0]) && !locks.includes(needRoom(byLow[0]) as LsLockable) && (needDanger(byLow[0]) === 'danger' || (needDanger(byLow[0]) !== 'safe' && hashOf('need', s.stage) % 3 === 0))) { topic = 'need'; speaker = byLow[0]; vars.room = roomName(needRoom(speaker)); plea.set(speaker, { stage: s.stage, room: needRoom(speaker) }); needSaid.set(speaker, s.stage); }
    else if (locks.length) {
      topic = 'lock';
      const f = locks.includes('water') ? 'water' : locks.includes('food') ? 'food' : locks[0];
      vars.room = t(`ls.fac.${f}`);
      const stock = (f === 'water' && s.p[speaker].bag.water >= 2) || (f === 'food' && s.p[speaker].bag.bread + s.p[speaker].bag.can >= 2);
      sub = [locks.length >= 2 && 'many', stock && 'stock', f];
    } else if (s.stage >= LS_STAGES) topic = 'final';
    else if (s.stage === Math.ceil(LS_STAGES / 2) && !usedDaily.has('half')) return dailyScript(al, 'start', 'half')!;
    else if (s.stage === LS_STAGES - 2 && !usedDaily.has('deep')) return dailyScript(al, 'start', 'deep')!;
    else if (pairMate && hashOf(pairMate, 16) % 2 === 0) { topic = 'slept'; speaker = pairMate; vars.name = name('hero'); sub = rel(speaker, 'hero'); }
    else if (leftMate && hashOf(leftMate, 17) % 2 === 0) { topic = 'left'; speaker = leftMate; vars.name = name(pairMate ?? 'hero'); sub = rel(speaker, 'hero'); }
    else if (chilled) topic = 'chilled';
    else if (g.box === 'empty' && hashOf('box', s.stage) % 2 === 0) topic = 'boxEmpty';
    else if (g.box === 'full' && hashOf('box', s.stage) % 3 === 0) topic = 'box';
    else if (lsAlive(s, g).length === 2 && hashOf('two', s.stage) % 2 === 0) topic = 'two';
    if (topic === 'fine') { const d = dailyScript(al, 'start'); if (d) return d; }
    const lines = [{ who: speaker, text: tl(lsKey(`ev.start.${topic}`, ...sub), speaker, vars), expr: topic === 'loss' ? 'sad' : topic === 'slept' ? 'smile' : topic === 'left' || topic === 'chilled' ? 'wary' : exprFor(speaker) }];
    const other = al.find((x) => x !== speaker);
    if (other) lines.push({ who: other, text: tl(['need', 'loss', 'boxEmpty', 'lock', 'chilled', 'left'].includes(topic) ? 'ev.chime.grim' : topic === 'final' ? 'ev.chime.final' : 'ev.chime.up', other), expr: exprFor(other) });
    return { tag: t('ls.up.start', { n: s.stage }), speaker, lines, picks: upPicks(topic, vars), vars };
  }
  function endScript(al: CharId[]): UpScript {
    const ev = (s.events[s.p.hero.team] ?? []).filter((e) => e.stage === s.stage);
    const find = (f: (e: (typeof ev)[number]) => boolean) => ev.find((e) => f(e));
    let topic = 'fine';
    let speaker = al[hashOf('up', 2) % al.length];
    const vars: Record<string, string> = {};
    const mate = (id?: CharId) => !!id && al.includes(id);
    const took = find((e) => e.kind === 'protestWon' && e.who === 'hero' && mate(e.to));
    const held = find((e) => e.kind === 'withheld' && e.who === 'hero' && mate(e.to)) ?? find((e) => e.kind === 'pactBroken' && e.who === 'hero' && mate(e.to));
    const lost = find((e) => e.kind === 'protestWon' && e.to === 'hero' && mate(e.who));
    const backed = find((e) => e.kind === 'sided' && e.who === 'hero' && mate(e.to));
    const gave = find((e) => e.kind === 'gave' && e.who === 'hero' && mate(e.to) && !!e.bag && e.bag.water + e.bag.bread > 0);
    const yielded = find((e) => e.kind === 'yielded' && e.who === 'hero' && mate(e.to));
    const meal = find((e) => e.kind === 'meal' && !!e.who && e.reason === 'gauge');
    const low = [...al].sort((a, b) => minNeed(a) - minNeed(b))[0];
    // 原案500（食後の異変・予定変更の目撃・リュックの確認の後・夕食の感想）
    const sick = find((e) => e.kind === 'sick' && !!e.who && (e.who === 'hero' || mate(e.who)));
    const defied = find((e) => e.kind === 'defied' && e.who === 'hero');
    const cleared = find((e) => e.kind === 'clean' && e.who === 'hero' && mate(e.to));
    const cooked = find((e) => e.kind === 'meal' && e.who === 'hero' && e.reason !== 'gauge');
    if (sick) { topic = 'sick'; speaker = sick.who !== 'hero' ? sick.who! : speaker; vars.name = name(sick.who!); }
    else if (took) { topic = 'grudge'; speaker = took.to!; vars.what = t('ls.what.protest', { item: itemName(took.item ?? 'water').toLowerCase() }); }
    else if (held) { topic = 'grudge'; speaker = held.to!; vars.what = t(held.kind === 'withheld' ? 'ls.what.withheld' : 'ls.what.pact'); }
    else if (lost) { topic = 'took'; speaker = lost.who!; vars.item = itemName(lost.item ?? 'water'); }
    else if (defied && hashOf('defied', 3) % 2 === 0) { topic = 'defied'; vars.room = roomName(s.p.hero.plan ?? 'stay'); speaker = al.find((x) => rel(x, 'hero').includes('distrust')) ?? speaker; }
    else if (cleared) { topic = 'clean'; speaker = cleared.to!; }
    else if (backed) { topic = 'thanks'; speaker = backed.to!; vars.what = t('ls.what.side'); }
    else if (gave) { topic = 'thanks'; speaker = gave.to!; vars.what = t('ls.what.gave', { item: itemName(gave.bag!.water ? 'water' : 'bread').toLowerCase() }); }
    else if (yielded) { topic = 'thanks'; speaker = yielded.to!; vars.what = t('ls.what.yield', { room: roomName(yielded.room ?? 'water').toLowerCase() }); }
    else if (cooked) topic = 'cooked';
    else if (meal && mate(meal.who) && meal.who !== 'hero') { topic = 'mealFail'; speaker = al.find((x) => x !== meal.who) ?? speaker; vars.name = name(meal.who!); }
    else if (s.stage < LS_STAGES && needSaid.get(low) !== s.stage && (minNeed(low) < 12 || (needDanger(low) === 'danger' && needOk(low)) || (needDanger(low) !== 'safe' && needOk(low) && hashOf('low', s.stage) % 2 === 0))) { topic = 'low'; speaker = low; vars.room = roomName(needRoom(low)); plea.set(low, { stage: s.stage + 1, room: needRoom(low) }); needSaid.set(low, s.stage); }
    if (topic === 'fine') { const d = dailyScript(al, 'end'); if (d) return d; }
    // 最後のステージの夕食の後に「この調子なら次も」とは言わない
    if (topic === 'fine' && s.stage >= LS_STAGES) return { tag: t('ls.up.end', { n: s.stage }), speaker, lines: [{ who: speaker, text: tl('ev.start.final', speaker, vars), expr: exprFor(speaker) }], picks: upPicks('final', vars), vars };
    const expr = topic === 'grudge' || topic === 'defied' ? 'wary' : topic === 'thanks' || topic === 'cooked' ? 'smile' : topic === 'clean' ? 'sad' : topic === 'sick' ? (sick?.who === speaker ? 'pale' : 'sad') : exprFor(speaker);
    // 体調を崩した本人が主人公なら、仲間が気づかう形（self）。仲間なら本人のつぶやき
    const key = topic === 'sick' ? lsKey('ev.end.sick', sick?.who === 'hero' && 'hero') : lsKey(`ev.end.${topic}`, ...(topic === 'thanks' || topic === 'grudge' || topic === 'defied' ? rel(speaker, 'hero') : []));
    return { tag: t('ls.up.end', { n: s.stage }), speaker, lines: [{ who: speaker, text: tl(key, speaker, vars), expr }], picks: upPicks(topic === 'sick' && sick?.who === 'hero' ? 'end.sickHero' : `end.${topic}`, vars), vars };
  }
  /**
   * アップ絵の会話。いつもの会話の画面（playStory：左にアップ絵・下に台詞の枠、後ろはフィールド）と、いつもの選択の窓（choose）。
   * 話し手の一言 → 主人公の返事3つ（やさしい返事は信頼が少し上がる）→ 話し手の返し → もう一人の一言。
   * 前は専用の窓で、もう一人の一言の後に話し手の一言をもう一度出してから選ばせていた（12-14 本人：同じ「給水所に行きたい」が2回出る）
   */
  async function showUp(sc: UpScript, said: () => void): Promise<void> {
    const line = (l: { who: CharId; text: string; expr: string }) => ({ speaker: l.who, text: l.text, expr: l.expr });
    // 話し手が続けて2行言う時（打ち明け話）は、2行とも聞いてから返事を選ぶ
    const lead = sc.lines.filter((l, i) => i === 0 || (i === 1 && l.who === sc.speaker));
    const rest = sc.lines.slice(lead.length);
    const first = lead[lead.length - 1];
    toast(`${t('eng.ls.stage', { n: s.stage })} / ${LS_STAGES}　${sc.tag}`, 'info', 2600);
    await G.ui.playStory(lead.map(line), { plainHk: true });
    if (dead) return;
    const pick = await choose<UpPick>(name(sc.speaker), first.text, sc.picks.map((p, k) => ({ label: p.label, value: p, kind: k === 0 ? 'primary' as const : 'secondary' as const })), { cancel: sc.picks[sc.picks.length - 1] });
    if (dead) return;
    Sound.se('select');
    said();
    if (pick.kind === 'warm') lsTrust(s, sc.speaker, 'hero', 2);
    await G.ui.playStory([
      { speaker: 'hero', text: pick.label },
      { speaker: sc.speaker, text: tl(`${sc.re ?? 'ev.re'}.${pick.kind}`, sc.speaker, sc.vars), expr: pick.kind === 'warm' ? 'smile' : exprFor(sc.speaker) },
      ...rest.map(line),
    ], { plainHk: true });
  }
  async function upEvent(kind: 'start' | 'end') {
    if (dead) return;
    const g = heroTeam();
    const al = g ? lsAlive(s, g).filter((x) => x !== 'hero') : [];
    if (!heroAlive() || !al.length) {
      // 原案500（一人になった後）：主人公ひとりの到着は、自分のつぶやきだけ
      if (kind === 'start' && heroAlive() && s.stage > 1) say('hero', t(`ls.mono.alone.${s.stage >= LS_STAGES ? 'final' : hashOf('hero', 18) % 3}`), 4200);
      if (kind === 'start') { gather = 'table'; maybeBoard(); }
      return;
    }
    if (kind === 'start' && s.phase !== 'meet') return; // 始めの会話の前に場面が進んでいた（止まらないように）
    if (kind === 'start') gather = 'event';
    busy = true;
    closeBoard();
    // 話の間は、立っている人が主人公の方を、主人公が話し手の方を向く（背中を向けたまま話していた）
    const talkTo0 = game.actors.hero.pos;
    for (const id of al) { const a = game.actors[id]; if (a && !a.seat && !a.step && !a.path.length && a.pos.room === talkTo0.room) a.pos.dir = dirTo(a.pos.x, a.pos.y, talkTo0.x, talkTo0.y); }
    const near0 = al.map((id) => game.actors[id]?.pos).filter((q) => q?.room === talkTo0.room)[0];
    if (near0 && !game.actors.hero.seat) talkTo0.dir = dirTo(talkTo0.x, talkTo0.y, near0.x, near0.y);
    // 返事まで済んだ会話は、閉じて開き直しても繰り返さない（同じお礼を何度も言われ、そのたびに信頼が上がっていた。2026-12-25）
    if (s.upSaid?.[kind] !== s.stage) await showUp(kind === 'start' ? startScript(al) : endScript(al), () => { s.upSaid = { ...s.upSaid, [kind]: s.stage }; });
    busy = false;
    if (dead) return;
    if (kind === 'start' && s.phase === 'meet') {
      gather = 'walk';
      gatherAt = s.t;
      applyRules();
      toast(t('ls.gather.toast'));
    }
  }

  // ---- 仮眠室の壁ごしの声（2026-12-14 本人：よく分からなかった→作り直し） ----
  /**
   * 寝たふり（寝室で先に横になった時）に聞こえる、まだ起きている2人の話（前の仮眠室の「壁ごしの声」）。実際にあったこと（主人公が譲った・分けた・
   * 自分に多く残した・抗議した・見せるのを断った・隠していた・トイレに何度も・会議と違う部屋）を1つ取り上げて3行ほど。言い方は2人から主人公への信頼で変わる。
   * 2人が密談した時は声が小さくなって聞き取れない。
   */
  function wallScript(a0: CharId, b0: CharId): string[] {
    const ti = s.p.hero.team;
    const hn = name('hero');
    const say2 = (id: CharId, key: string, vars: Record<string, string | number> = {}) => `${name(id)}：${tn(`ls.say.wall.${key}`, id, { name: hn, ...vars })}`;
    const hushed = s.pacts.some((x) => x.stage === s.stage && ((x.a === a0 && x.b === b0) || (x.a === b0 && x.b === a0)));
    if (hushed) return [say2(a0, 'hush'), t('ls.wall.whisper')];
    // 取り上げる出来事（新しい順）。about＝その出来事に関わった仲間（その人が話し出す）
    const evs = (s.events[ti] ?? []).filter((e) => e.stage >= s.stage - 1).reverse();
    const facts: WallFact[] = [];
    for (const e of evs) {
      if (e.who !== 'hero') continue;
      if (e.kind === 'yielded' && e.to) facts.push({ key: 'yield', good: true, about: e.to, vars: { room: roomName(e.room ?? 'water') } });
      else if (e.kind === 'gave' && e.to && e.to !== 'hero' && e.bag && e.bag.water + e.bag.bread > 0) facts.push({ key: 'gave', good: true, about: e.to, vars: { item: itemName(e.bag.water ? 'water' : 'bread') } });
      else if (e.kind === 'sided' && e.to && e.to !== 'hero') facts.push({ key: 'side', good: true, about: e.to });
      else if (e.kind === 'appeal' && e.to) facts.push({ key: 'protest', good: false, about: e.to });
      else if (e.kind === 'withheld' && e.to) facts.push({ key: 'kept', good: false, about: e.to });
      else if (e.kind === 'refused') facts.push({ key: 'refused', good: false });
      else if (e.kind === 'stash') facts.push({ key: 'stash', good: false });
      else if (e.kind === 'defied') facts.push({ key: 'defied', good: false });
    }
    if ((s.p.hero.wc ?? 0) >= 2) facts.push({ key: 'wc', good: false });
    const lines = wallPlan(facts, a0, b0, (id) => lsTrustOf(lsView(s, id), ctx(id), 'hero'), s.wallSaid ?? []);
    s.wallSaid = [...(s.wallSaid ?? []), ...lines.map((l) => `${l.who}:${l.key}`)];
    return lines.map((l) => say2(l.who, l.key, l.vars ?? {}));
  }

  // ---- いつでも開ける「チーム」「バッグ」（12-14 本人） ----
  /** 開いている小窓（倒れた時などに閉じる：上に重なって「閉じる」が押せなくなるため） */
  const openPanes = new Set<() => void>();
  /** 見るだけの画面（チーム・バッグ）。卓の画面が後から開く時は先に閉じる（下に残ると×が卓の画面に隠れて押せない。12-15 本人） */
  const peekPanes = new Set<() => void>();
  let lastPaneClose: (() => void) | null = null;
  function openPane(build: (close: () => void) => HTMLElement[], cls = '', onClose?: () => void) {
    const box = h('div', { class: `ls-pane ${cls}` });
    const el = h('div', { class: 'ls-overlay' }, box);
    let closed = false;
    const close = () => { if (closed) return; closed = true; openPanes.delete(close); peekPanes.delete(close); closeLayer(layer); onClose?.(); };
    lastPaneClose = close;
    const layer = openLayer(el, { name: 'lsPane', pausesClock: false, onCancel: close });
    openPanes.add(close);
    const paint = () => box.replaceChildren(...build(() => close()));
    paint();
    return paint;
  }
  /**
   * チーム：3人の水分・満腹・休養（自分は数字、仲間は棒）、リュックの膨らみと、みんなが知っている中身、今どこにいるか、
   * あなたへの信頼（3段。数字は出さない）、手を組んでいる・借り・トイレの回数（12-14 本人：画面を大きく・情報を足す）
   */
  function openTeam() {
    Sound.se('select');
    openPane((close) => {
      const g = heroTeam();
      const hv = lsView(s, 'hero');
      const where = (id: CharId) => {
        const p = s.p[id];
        if (!p.alive) return t('ls.team.down', { n: p.died });
        const w = walk.get(id);
        if (w?.state === 'wc' || w?.state === 'toWc') return t('ls.team.atWc');
        if (s.phase === 'rooms') return p.room && !p.out ? t('ls.team.inRoom', { room: roomName(p.room) }) : p.out ? t('ls.team.atTable') : p.plan ? t('ls.team.going', { room: roomName(p.plan) }) : '';
        if (s.phase === 'meet') return p.plan ? t('ls.team.going', { room: roomName(p.plan) }) : t('ls.team.deciding');
        if (s.phase === 'kitchen' && g?.cook === id) return t('ls.team.cooking');
        return TABLE_PHASES.includes(s.phase) ? t('ls.team.atTable') : '';
      };
      const trustTag = (id: CharId) => {
        const v = lsTrustOf(lsView(s, id), ctx(id), 'hero');
        const k = v >= 60 ? 'high' : v < 25 ? 'low' : 'mid'; // 卓の判断と同じ目安（62 で頼みを聞く・30 未満で冷たいあいさつ）
        return h('span', { class: `ls-tm-trust ${k}` }, h('small', null, t('ls.team.trust')), h('b', null, t(`ls.team.trust_${k}`)));
      };
      const row = (id: CharId) => {
        const p = s.p[id];
        const me = id === 'hero';
        const tags = [
          !me && hv.pacts.includes(id) ? t('ls.team.pact') : '',
          !me && owedBy(id, 'hero') ? t('ls.team.owedMe', { name: name(id) }) : '',
          !me && owedBy('hero', id) ? t('ls.team.owedThem', { name: name(id) }) : '',
          p.wc ? t('ls.team.wc', { n: p.wc }) : '',
        ].filter(Boolean);
        const known = (['water', 'bread', 'cook'] as const).filter((it) => p.known[it] > 0).map((it) => itemIcon(it, p.known[it]));
        return h('div', { class: `ls-tm-row${me ? ' me' : ''}${p.alive ? '' : ' gone'}` },
          h('div', { class: 'ls-tm-who' }, h('img', { class: 'ls-tm-face', src: portraitUrl(id, p.alive ? (lsDanger(p.g) === 'danger' ? 'pale' : 'normal') : 'normal'), alt: '' }), h('div', null, h('b', null, name(id)), h('small', null, where(id)))),
          p.alive ? gaugeBars(p.g, me) : h('div', { class: 'ls-tm-gone' }, t('ls.team.goneNote')),
          h('div', { class: 'ls-tm-bag' }, p.alive ? bagIcon(id, lsFill(p.bag), p.hand) : null,
            h('div', null, h('small', null, t('ls.team.known')), h('div', { class: 'ls-tm-known' }, ...(known.length ? known : [h('span', { class: 'dim' }, t('ls.team.none'))])))),
          h('div', { class: 'ls-tm-rel' }, me || !p.alive ? null : trustTag(id), ...tags.map((x) => h('span', { class: 'ls-tm-tag' }, x))));
      };
      return [h('h2', null, t('ls.cmd.team'), h('span', { class: 'ls-tm-stage' }, `${t('eng.ls.stage', { n: s.stage })} / ${LS_STAGES}　${t(`ls.ph.${s.phase}`)}`), button('×', close, { small: true, kind: 'ghost', cls: 'ls-x' })),
        h('div', { class: 'ls-tm-head' }, h('span'), h('span', null, t('ls.team.hGauge')), h('span', null, t('ls.team.hBag')), h('span', null, t('ls.team.hRel'))),
        ...(g?.ids ?? []).map(row),
        h('div', { class: 'ls-pane-note' }, t('ls.team.note2'))];
    }, 'ls-pane-big ls-team');
    if (lastPaneClose) peekPanes.add(lastPaneClose);
  }
  /** 中身の絵（リアルな物。乾パンは缶と袋、調理する物は肉・魚・卵を順に。ほかは1枚） */
  const ITEM_BIG: Partial<Record<LsItem, string[]>> = { water: ['ls_item_water'], bread: ['ls_item_bread_can', 'ls_item_bread_bag'], cook: ['ls_item_cook_meat', 'ls_item_cook_fish', 'ls_item_cook_egg'] };
  const bigArt = (it: LsItem, k: number) => { const l = ITEM_BIG[it]; return l ? `${import.meta.env.BASE_URL}assets/ui/ls/${l[k % l.length]}.webp` : itemArtBig(it); };
  /**
   * バッグ：開いたリュックの中に、持っている物をそのまま並べる（12-14 本人：アタッシュケースの持ち物画面のように、リアルなペットボトルや食料を置く）。
   * 物を押すと右に名前・効き目・みんなが知っている数と赤い丸。水・乾パン・缶詰は「口にする」、カイロは「使う」、上着は「着る」（人前なので見える）。
   * 毛布・暖房はその夜だけの物でリュックの外（下の列）。
   */
  /** 開いているバッグ・二重底の画面を閉じる（小部屋の時間切れで外へ出る時） */
  const bagPanes = new Set<() => void>();
  const closeBags = () => { for (const c of [...bagPanes]) c(); };
  function openBag() {
    Sound.se('select');
    let sel: LsItem | null = null;
    /** ポケット（隠しアイテム・懐中電灯）で選んだ物（12-15） */
    let selH: LsHidden | 'flashlight' | null = null;
    const paint = openPane((close) => {
      const p = s.p.hero;
      const pocket: (LsHidden | 'flashlight')[] = [...((p.light ?? 0) > 0 ? ['flashlight' as const] : []), ...LS_HIDDEN.filter((x) => (p.hid?.[x] ?? 0) > 0)];
      if (selH && !pocket.includes(selH)) selH = null;
      const items: LsItem[] = LS_CARRY.flatMap((it) => Array.from({ length: p.bag[it] }, () => it));
      const today = LS_TODAY.filter((it) => p.bag[it] > 0);
      // 12-16 本人：開いた時に右の説明を勝手に出さない。物を押すと赤い枠で選ばれ、右に説明と実行のボタン
      if (sel && !p.bag[sel]) sel = null;
      const seen: Partial<Record<LsItem, number>> = {};
      const slots = Array.from({ length: LS_CAP }, (_, k) => {
        const it = items[k];
        const pos = `left:${[25, 50, 75][k % 3]}%;top:${k < 3 ? 35.58 : 72.12}%`;
        if (!it) return h('div', { class: 'ls-bagv-slot empty', style: pos });
        const art = bigArt(it, (seen[it] = (seen[it] ?? 0) + 1) - 1);
        return h('button', { type: 'button', style: pos, class: `ls-bagv-slot ${it}${sel === it && !selH ? ' on' : ''}`, onclick: () => { sel = it; selH = null; Sound.se('click'); paint(); } }, h('img', { src: art, alt: itemName(it) }));
      });
      // 12-14 納品のリュック（大）：body（人ごとの色を乗算）→ inner → 空き・選択の光・物 → detail。6か所の中心は README の表示座標
      // 12-25 本人：二重底を手に入れたらバッグが変わる。革の色と、底の帯（中の物と「底を開ける」）。見えるのは自分の画面だけ
      const deep = (p.hid?.secret ?? 0) > 0;
      const c = deep ? '#7a5136' : (LS_BAG_COLORS.hero ?? ['#3a5f9e'])[0];
      const inDeep = deep ? lsSlotOf(p) : null;
      const bottom = deep ? h('button', { type: 'button', class: 'ls-bagv-bottom', onclick: () => { close(); openSecret(true); } },
        h('i', null, inDeep ? ((LS_ITEMS as string[]).includes(inDeep) ? itemIcon(inDeep as LsItem) : hidIcon(inDeep as LsHidden)) : null), h('span', null, inDeep ? t('ls.secret.in', { item: slotName(inDeep) }) : t('ls.secret.empty')), h('b', null, t(inDeep ? 'ls.bag.secretSwap' : 'ls.bag.secretPut'))) : null;
      const BAG = (n: string) => `url("${import.meta.env.BASE_URL}assets/ui/ls/bag/${n}.webp")`;
      const bag = h('div', { class: 'ls-bagv-bag', style: `--bag:${c};--body:${BAG('ls_inv_bag_body')}` },
        h('i', { class: 'ls-bagv-body-l' }), h('i', { class: 'ls-bagv-inner-l', style: `background-image:${BAG('ls_inv_bag_inner')}` }),
        ...slots, h('i', { class: 'ls-bagv-detail-l', style: `background-image:${BAG('ls_inv_bag_detail')}` }));
      const hand = bagSum(p.hand) ? h('div', { class: 'ls-bagv-hand' }, h('small', null, t('ls.bag.hand')), ...LS_CARRY.filter((it) => p.hand[it] > 0).map((it) => itemIcon(it, p.hand[it]))) : null;
      const tonight = today.length ? h('div', { class: 'ls-bagv-hand' }, h('small', null, t('ls.bag.tonight')), ...today.map((it) => h('button', { type: 'button', class: `ls-bagv-today${sel === it ? ' on' : ''}`, onclick: () => { sel = it; Sound.se('click'); paint(); } }, itemIcon(it, p.bag[it])))) : null;
      const worn = p.wear ? h('div', { class: 'ls-bagv-hand' }, h('small', null, t('ls.bag.wearing')), itemIcon(p.wear === 2 ? 'coat2' : 'coat1')) : null;
      const pk = pocket.length ? h('div', { class: 'ls-bagv-hand' }, h('small', null, t('ls.bag.pocket')), ...pocket.map((x) => h('button', { type: 'button', class: `ls-bagv-today${selH === x ? ' on' : ''}`, onclick: () => { selH = x; Sound.se('click'); paint(); } }, hidIcon(x, x === 'flashlight' ? undefined : p.hid?.[x])))) : null;
      let detail: HTMLElement;
      if (selH) detail = pocketDetail(selH, close, paint);
      else if (!sel) detail = items.length || today.length || pocket.length ? h('div', { class: 'ls-bagv-detail empty' }, h('small', null, t('ls.bag.pickNote')))
        : h('div', { class: 'ls-bagv-detail empty' }, h('b', null, t('ls.bag.empty')), h('small', null, t('ls.bag.emptyNote')));
      else {
        const it = sel;
        const one = { ...emptyBag(), [it]: 1 } as Bag;
        const coat = it === 'coat1' || it === 'coat2';
        const usable = LS_USE.includes(it);
        const over = it !== 'cook' && p.known[it] < 1;
        let rb: ReturnType<typeof redButton> | null = null;
        if (usable) {
          rb = redButton(t(it === 'kairo' ? 'ls.bag.useRed' : 'ls.bag.eatRed'), { size: 140, cls: 'ls-bagv-red' });
          // 夜中に寝室を抜けて共用部屋：みんな寝ているので、こっそり（見られない）
          const night = s.phase === 'sleep' && game.actors.hero.pos.room === LS_COMMON;
          // 小部屋の中（12-25 本人：小部屋でもバッグを開ける）：1人なので、その場で口にできる
          const room: LsMove = { t: 'roomEat', eat: one };
          const inRoom = inSide();
          rb.setDisabled(inRoom ? !lsValid(s, 'hero', room) : night ? !lsValid(s, 'hero', { t: 'nightSnack', eat: one }) : !lsCanSnack(s, 'hero', one));
          rb.el.onclick = () => {
            if (inRoom) {
              if (dead || !lsValid(s, 'hero', room)) { Sound.se('error'); return; }
              const before = lsG4(s.p.hero.g);
              ui.submit(room);
              afterMove();
              Sound.se('lsEat');
              void lsShowGain(t('ls.gain.room'), [{ id: 'hero', before, after: lsG4(s.p.hero.g) }]);
              paint();
            } else if (night ? nightSnack(one) : snack(one)) paint();
          };
        } else if (coat) {
          const better = (p.wear ?? 0) < (it === 'coat2' ? 2 : 1);
          rb = redButton(t('ls.bag.wearRed'), { size: 140, cls: 'ls-bagv-red' });
          rb.setDisabled(!better || !lsValid(s, 'hero', { t: 'wear', coat: it }));
          rb.el.onclick = () => { const m: LsMove = { t: 'wear', coat: it }; if (dead || !lsValid(s, 'hero', m)) { Sound.se('error'); return; } ui.submit(m); Sound.se('lsCoat'); afterMove(); paintBoard(true); paint(); };
        } else if (it === 'spoiled') {
          // 段階③：傷んだ食材は食べられない。捨てられる（リュックの中で捨てれば誰にも見えない）
          rb = redButton(t('ls.bag.tossRed'), { size: 140, cls: 'ls-bagv-red' });
          rb.setDisabled(!lsValid(s, 'hero', { t: 'toss' }));
          rb.el.onclick = () => { const m: LsMove = { t: 'toss' }; if (dead || !lsValid(s, 'hero', m)) { Sound.se('error'); return; } ui.submit(m); Sound.se('lsRustle'); afterMove(); if (!s.p.hero.bag.spoiled) sel = null; paint(); };
        }
        const gain = lsItemGain(it, s.stage);
        const eff = it === 'spoiled' ? t('ls.bag.effSpoiled', { f: LS_CONF.approved.spoiled.f, r: LS_CONF.approved.spoiled.r }) : it === 'cook' ? t('ls.bag.effCook', { n: gain.v }) : coat ? t('ls.bag.effCoat', { n: Math.round((it === 'coat2' ? LS_CONF.approved.coat.coat2 : LS_CONF.approved.coat.coat1) * 100) })
          : LS_TODAY.includes(it) ? t(it === 'heater' ? 'ls.bag.effHeater' : 'ls.bag.effBlanket', { n: gain.v }) : t('ls.bag.effGen', { g: t(`ls.g.${gain.key}`), n: gain.v });
        detail = h('div', { class: 'ls-bagv-detail' },
          h('img', { class: 'ls-bagv-big', src: bigArt(it, 0), alt: '' }),
          h('b', null, `${itemName(it)} × ${p.bag[it]}`),
          h('div', { class: 'ls-bagv-eff' }, eff),
          it === 'spoiled' ? h('small', null, t('ls.bag.spoiledNote')) : it === 'cook' ? h('small', null, t('ls.bag.cookNote')) : LS_TODAY.includes(it) ? h('small', null, t('ls.bag.todayNote')) : h('small', { class: over ? 'ls-pane-warn' : '' }, h('i', { class: `ls-inv-mark${over ? ' hidden' : ''}` }), over ? t(coat ? 'ls.bag.hiddenCoat' : 'ls.bag.hidden') : t('ls.bag.known', { n: p.known[it] })),
          rb?.el ?? null,
          usable && rb && inSide() && !lsValid(s, 'hero', { t: 'roomEat', eat: one }) ? h('small', { class: 'dim' }, t('ls.bag.noteRoom')) : null);
      }
      return [h('h2', null, t(deep ? 'ls.bag.deepName' : 'ls.cmd.bag'), h('span', { class: 'ls-tm-stage' }, t('ls.bag.count', { n: items.length, max: LS_CAP })), button('×', close, { small: true, kind: 'ghost', cls: 'ls-x' })),
        h('div', { class: 'ls-bagv-body' }, h('div', { class: 'ls-bagv-left' }, bag, bottom, hand, tonight, worn, pk), detail),
        h('div', { class: 'ls-pane-note' }, t(inSide() ? 'ls.bag.noteAlone' : 'ls.bag.note'))];
    }, 'ls-pane-big ls-bagv', () => bagPanes.clear());
    if (lastPaneClose) { peekPanes.add(lastPaneClose); bagPanes.add(lastPaneClose); }
  }
  /** ポケットの物の説明と、使う所（12-15 隠しアイテム。魔法瓶は飲む・分ける、二重底は底を開ける） */
  function pocketDetail(x: LsHidden | 'flashlight', close: () => void, paint: () => void): HTMLElement {
    const p = s.p.hero;
    const H = LS_CONF.provisional.hidden;
    const src = hidArt(x);
    const out = h('div', { class: 'ls-bagv-detail' },
      src ? h('img', { class: 'ls-bagv-big', src, alt: '' }) : hidIcon(x),
      h('b', null, x === 'flashlight' || (p.hid?.[x] ?? 0) <= 1 ? hidName(x) : `${hidName(x)} × ${p.hid?.[x]}`),
      h('div', { class: 'ls-bagv-eff ls-hid-note' }, t(`ls.hid.note.${x}`, { t: H.thermos.t, w: H.thermos.w })));
    if (x === 'thermos') {
      const rb = redButton(t('ls.bag.thermosRed'), { size: 120, cls: 'ls-bagv-red' });
      rb.setDisabled(!lsValid(s, 'hero', { t: 'use', item: 'thermos' }));
      rb.el.onclick = () => useThermos(undefined, paint);
      out.append(rb.el);
      const mates = (heroTeam() ? lsAlive(s, heroTeam()!) : []).filter((id) => id !== 'hero');
      const give = mates.filter((id) => lsValid(s, 'hero', { t: 'use', item: 'thermos', to: id }));
      if (give.length) out.append(h('div', { class: 'ls-hid-give' }, ...give.map((id) => button(t('ls.bag.thermosGive', { name: name(id) }), () => useThermos(id, paint), { small: true }))));
    } else if (x === 'secret') {
      const sl = lsSlotOf(p);
      out.append(h('small', null, sl ? t('ls.secret.in', { item: slotName(sl) }) : t('ls.secret.empty')));
      const rb = redButton(t('ls.bag.secretRed'), { size: 120, cls: 'ls-bagv-red' });
      rb.el.onclick = () => { close(); openSecret(true); };
      out.append(rb.el);
    }
    return out;
  }
  function useThermos(to: CharId | undefined, paint: () => void) {
    const m: LsMove = to ? { t: 'use', item: 'thermos', to } : { t: 'use', item: 'thermos' };
    if (dead || !lsValid(s, 'hero', m)) { Sound.se('error'); return; }
    const who = to ?? 'hero';
    const before = lsG4(s.p[who].g);
    ui.submit(m);
    Sound.se('lsDrink');
    void lsShowGain(t('ls.gain.eat'), [{ id: who, before, after: lsG4(s.p[who].g) }]);
    afterMove();
    paintBoard(true);
    paint();
  }
  /**
   * 二重底（12-15 本人：リュックを開いた全画面で、何を隠すかを操作。リアルに）。
   * 底板（flap）を上へずらすと、隠し場所の枠が見える。右の一覧から1つ選んで入れる／出す。納品 U2 の原点 (0,0)・2000×1040 を共有
   */
  function openSecret(startOpen = false) {
    const BAG = (n: string) => `url("${import.meta.env.BASE_URL}assets/ui/ls/bag/${n}.webp")`;
    let open = startOpen;
    Sound.se('lsRustle');
    const paint = openPane((close) => {
      const p = s.p.hero;
      const sl = lsSlotOf(p);
      const c = '#7a5136';
      const slotImg = sl ? ((LS_ITEMS as string[]).includes(sl) ? bigArt(sl as LsItem, 0) : hidArt(sl as LsHidden)) : null;
      const flap = h('i', { class: `ls-sec-flap${open ? ' open' : ''}`, style: `background-image:${BAG('ls_inv_secret_flap')}` });
      const bag = h('div', { class: 'ls-bagv-bag ls-sec-bag', style: `--bag:${c};--body:${BAG('ls_inv_bag_body')}` },
        h('i', { class: 'ls-bagv-body-l' }), h('i', { class: 'ls-bagv-inner-l', style: `background-image:${BAG('ls_inv_bag_inner')}` }),
        h('i', { class: 'ls-sec-bg', style: `background-image:${BAG('ls_inv_secret_bg')}` }),
        h('i', { class: 'ls-sec-slot', style: `background-image:${BAG('ls_inv_secret_slot')}` }, slotImg ? h('img', { src: slotImg, alt: '' }) : null),
        flap,
        h('i', { class: 'ls-bagv-detail-l', style: `background-image:${BAG('ls_inv_bag_detail')}` }));
      // 底板をタップで開け閉め（0.24 秒で上へ 230 px、閉じる 0.20 秒）
      const hit = h('button', { type: 'button', class: 'ls-sec-hit', 'aria-label': t('ls.bag.secretRed') });
      hit.onclick = () => { open = !open; Sound.se(open ? 'lsLocker' : 'latch'); paint(); };
      bag.append(hit);
      const cands: LsSlot[] = [...LS_CARRY.filter((it) => p.bag[it] > 0), ...LS_HIDDEN.filter((x) => x !== 'secret' && (p.hid?.[x] ?? 0) > 0)] as LsSlot[];
      const icon = (x: LsSlot) => ((LS_ITEMS as string[]).includes(x) ? itemIcon(x as LsItem, p.bag[x as LsItem]) : hidIcon(x as LsHidden, p.hid?.[x as LsHidden]));
      const put = (x: LsSlot | null) => {
        const m: LsMove = { t: 'slot', item: x };
        if (dead || !lsValid(s, 'hero', m)) { Sound.se('error'); return; }
        ui.submit(m);
        Sound.se(x ? 'lsTake' : 'lsRustle');
        afterMove();
        paint();
      };
      const right = h('div', { class: 'ls-bagv-detail ls-sec-side' },
        h('b', null, sl ? t('ls.secret.in', { item: slotName(sl) }) : t('ls.secret.empty')),
        h('small', null, t('ls.secret.note')),
        open ? h('div', { class: 'ls-sec-list' }, h('small', { class: 'dim' }, t('ls.secret.pick')),
          ...cands.map((x) => h('button', { type: 'button', class: `ls-sec-cand${sl === x ? ' on' : ''}`, onclick: () => put(sl === x ? null : x) }, icon(x), h('span', null, slotName(x))))) : h('small', { class: 'dim' }, t('ls.secret.tap')),
        open && sl ? button(t('ls.secret.take'), () => put(null), { small: true }) : null,
        button(t('ls.secret.back'), () => { close(); openBag(); }, { kind: 'primary' }));
      return [h('h2', null, t('ls.secret.head'), button('×', close, { small: true, kind: 'ghost', cls: 'ls-x' })),
        h('div', { class: 'ls-bagv-body' }, h('div', { class: 'ls-bagv-left' }, bag), right)];
    }, 'ls-pane-big ls-bagv ls-sec', () => bagPanes.clear());
    if (lastPaneClose) bagPanes.add(lastPaneClose);
  }
  /** リュックの画面：報告の場面が終わったら（調理・夜・次のステージ）自動で閉じる */
  let shownClose: (() => void) | null = null;
  let shownStage = 0;
  /** バッグを見せ合う画面：場面が替わったら閉じる（報告の画面の上に残さない） */
  let shareClose: (() => void) | null = null;
  let sharePhase = '';
  const SHOWN_PHASES: LsPhase[] = ['talk', 'answer', 'give', 'appeal', 'side'];
  function shownCheck() {
    if (shareClose && sharePhase !== `${s.stage}:${s.phase}` && !(s.phase === 'declare' && backWalk)) shareClose();
    if (shownClose && (s.stage !== shownStage || !SHOWN_PHASES.includes(s.phase))) { const c = shownClose; shownClose = null; c(); }
  }
  /**
   * 「見せて」に応じた人のリュックを開く（12-25 本人：今回の収穫だけでなく、前からの持ち物も入っている物を全部）。
   * 物ごとに短い札を付ける：未報告（赤）・前から・報告ずみ（もう卓に出ているので、リュックの絵には描かない）
   */
  function showBagOf(id: CharId, e: Pick<LsEvent, 'bag' | 'bag2' | 'open' | 'hids'>) {
    const put = fixBag(e.bag), un = fixBag(e.bag2), open = fixBag(e.open);
    type Tag = 'un' | 'open' | 'put';
    const list = (b: Bag, tag: Tag) => LS_ITEMS.flatMap((it) => Array.from({ length: b[it] }, () => ({ it, tag })));
    const items = [...list(un, 'un'), ...list(open, 'open')].slice(0, LS_CAP);
    const bad = bagAll(un) > 0;
    const rule = !bad ? 'ls.shown.cleanRule' : bagAll(lsSeized(un)) ? 'ls.shown.rule' : un.cook ? 'ls.shown.rulePot' : null;
    const tagEl = (tag: Tag) => h('em', { class: `ls-shown-tag ${tag}` }, t(`ls.shown.tag.${tag}`));
    Sound.se('lsRustle');
    shownStage = s.stage;
    openPane((close) => {
      shownClose = close;
      const bag = bagArtOf(id, items.map((x) => ({ it: x.it, tag: tagEl(x.tag), over: x.tag === 'un' })));
      const cells = (b: Bag, tag: Tag) => LS_ITEMS.filter((it) => b[it] > 0).map((it) => h('div', { class: `ls-shown-it ${tag}` }, itemIcon(it, b[it]), h('span', null, itemName(it)), tagEl(tag)));
      const rows = [...cells(un, 'un'), ...cells(open, 'open'), ...cells(put, 'put'), ...hids(e.hids)];
      const detail = h('div', { class: 'ls-bagv-detail ls-shown' },
        h('div', { class: 'ls-shown-list' }, ...(rows.length ? rows : [h('span', { class: 'dim' }, t('ls.shown.left'))])),
        h('div', { class: `ls-shown-verdict${bad ? ' bad' : ''}` }, t(bad ? 'ls.shown.stash' : 'ls.shown.clean')),
        rule ? h('div', { class: 'ls-shown-note' }, t(rule, { name: name(id) })) : null,
        ...stashActs(id, close));
      return [h('h2', { class: 'ls-shown-h' }, face(id, 'ls-face-s'), t('ls.shown.head', { name: name(id) }), button('×', close, { small: true, kind: 'ghost', cls: 'ls-x' })),
        h('div', { class: 'ls-bagv-body' }, h('div', { class: 'ls-bagv-left' }, bag), detail)];
    }, 'ls-pane-big ls-bagv ls-shown-pane');
  }
  /** 開いたバッグの絵。物ごとに札を付ける（見せて・見せ合う） */
  function bagArtOf(id: CharId, items: { it: LsItem; tag: HTMLElement; over?: boolean }[]): HTMLElement {
    const seen: Partial<Record<LsItem, number>> = {};
    const slots = Array.from({ length: LS_CAP }, (_, k) => {
      const x = items[k];
      const pos = `left:${[25, 50, 75][k % 3]}%;top:${k < 3 ? 35.58 : 72.12}%`;
      if (!x) return h('div', { class: 'ls-bagv-slot empty', style: pos });
      return h('div', { style: pos, class: `ls-bagv-slot ${x.it}${x.over ? ' over' : ''}` }, h('img', { src: bigArt(x.it, (seen[x.it] = (seen[x.it] ?? 0) + 1) - 1), alt: itemName(x.it) }), x.tag);
    });
    const [c] = LS_BAG_COLORS[id] ?? ['#3a5f9e', '#ccc'];
    const BAG = (n: string) => `url("${import.meta.env.BASE_URL}assets/ui/ls/bag/${n}.webp")`;
    return h('div', { class: 'ls-bagv-bag', style: `--bag:${c};--body:${BAG('ls_inv_bag_body')}` },
      h('i', { class: 'ls-bagv-body-l' }), h('i', { class: 'ls-bagv-inner-l', style: `background-image:${BAG('ls_inv_bag_inner')}` }),
      ...slots, h('i', { class: 'ls-bagv-detail-l', style: `background-image:${BAG('ls_inv_bag_detail')}` }));
  }
  /** 12-25 バッグを見せ合う（密談）：2人のバッグを並べて開く。左が相手、右が自分（相手に見えている物）。物ごとに 今回・前から */
  function showShare(e: LsEvent) {
    const mate = (e.who === 'hero' ? e.to : e.who)!;
    const side = (id: CharId) => {
      const first = e.who === id;
      const all = fixBag(first ? e.bag : e.bag2);
      const fresh = fixBag(first ? e.fresh : e.fresh2);
      const list = (n: (it: LsItem) => number, tag: 'new' | 'old') => LS_ITEMS.flatMap((it) => Array.from({ length: Math.max(0, n(it)) }, () => ({ it, tag: h('em', { class: `ls-shown-tag ${tag}` }, t(`ls.share.${tag}`)) })));
      const items = [...list((it) => fresh[it], 'new'), ...list((it) => all[it] - fresh[it], 'old')];
      const hid = hids(first ? e.hids : e.hids2);
      return h('div', { class: 'ls-share-side' },
        h('div', { class: 'ls-share-who' }, face(id, 'ls-face-s'), h('b', null, id === 'hero' ? t('ls.share.mine', { name: name(mate) }) : t('ls.share.theirs', { name: name(id) }))),
        bagArtOf(id, items.slice(0, LS_CAP)),
        h('div', { class: 'ls-share-hids' }, ...(hid.length ? hid : items.length ? [] : [h('span', { class: 'dim' }, t('ls.share.empty'))])));
    };
    Sound.se('lsRustle');
    const st = `${s.stage}:${s.phase}`;
    openPane((close) => {
      shareClose = close;
      sharePhase = st;
      return [h('h2', { class: 'ls-shown-h' }, t('ls.share.head'), button('×', close, { small: true, kind: 'ghost', cls: 'ls-x' })),
        h('div', { class: 'ls-share-body' }, side(mate), side('hero')),
        h('div', { class: 'ls-share-foot' }, h('span', null, t('ls.share.note')), button(t('ls.shown.close'), close, { kind: 'primary' }))];
    }, 'ls-pane-big ls-bagv ls-share-pane', () => { shareClose = null; });
  }
  /** 見せて・見せ合うで見えた隠しアイテム（鍵・魔法瓶など）。札は付けない */
  const hids = (xs: LsHidden[] = []) => xs.map((x) => h('div', { class: 'ls-shown-it' }, hidIcon(x), h('span', null, hidName(x))));
  /**
   * 12-16 本人：見せてで隠し持ちが出た時、見つけた主人公の手。12-25 本人：未報告の分は決まりで仲間へ回る（本人は受け取れない）。
   * 決まりどおり回してもらう・みんなの前で責める（信用も下げる）・見逃す（物を返して借りにする）。手を打たずに閉じても、物は仲間へ回る
   */
  function stashActs(id: CharId, close: () => void): HTMLElement[] {
    if (!lsStashOpen(s, 'hero', id)) return [button(t('ls.shown.close'), close, { kind: 'primary' })];
    const go = (a: 'table' | 'blame' | 'pass') => {
      const m: LsMove = { t: 'stash', target: id, act: a };
      if (dead || !lsValid(s, 'hero', m)) { Sound.se('error'); return; }
      close();
      pushChat({ who: 'hero', text: t(`ls.me.stash.${a}`, { name: name(id) }) });
      ui.submit(m);
      afterMove();
      window.setTimeout(() => { if (!dead && s.p[id]?.alive) say(id, tl(lsKey(`stash.${a}`, ...rel(id, 'hero').filter((x) => x === 'close' || x === 'lover' || x === 'distrust')), id)); paintBoard(true); }, 700);
    };
    const passOk = lsValid(s, 'hero', { t: 'stash', target: id, act: 'pass' });
    const act = (a: 'table' | 'blame' | 'pass', sub: string, primary = false, off = false) =>
      button(h('span', { class: 'ls-choice' }, h('b', null, t(`ls.shown.act.${a}`)), h('small', null, t(sub))), () => go(a), { ...(primary ? { kind: 'primary' as const } : {}), disabled: off });
    return [h('div', { class: 'ls-shown-acts' },
      act('table', 'ls.shown.act.tableSub', true), act('blame', 'ls.shown.act.blameSub'),
      act('pass', passOk ? 'ls.shown.act.passSub' : 'ls.shown.act.passNo', false, !passOk))];
  }
  /** 主人公が口にした時のゲージの上がり方（12-15 本人：大画面で） */
  function gainAfter(head: string, run: () => void) {
    const before = lsG4(s.p.hero.g);
    run();
    void lsShowGain(head, [{ id: 'hero', before, after: lsG4(s.p.hero.g) }]);
  }
  function nightSnack(eat: Bag): boolean {
    const m: LsMove = { t: 'nightSnack', eat };
    if (dead || !lsValid(s, 'hero', m)) { Sound.se('error'); return false; }
    gainAfter(t('ls.gain.eat'), () => ui.submit(m));
    Sound.se(eat.water > 0 ? 'lsDrink' : eat.kairo > 0 && !eat.bread && !eat.can ? 'lsKairo' : eat.can > 0 ? 'lsCanOpen' : 'lsEat');
    afterMove();
    return true;
  }
  function snack(eat: Bag): boolean {
    const m: LsMove = { t: 'snack', eat };
    if (dead || !lsValid(s, 'hero', m)) { Sound.se('error'); return false; }
    gainAfter(t('ls.gain.eat'), () => ui.submit(m));
    Sound.se(eat.water > 0 ? 'lsDrink' : eat.kairo > 0 && !eat.bread && !eat.can ? 'lsKairo' : eat.can > 0 ? 'lsCanOpen' : 'lsEat');
    afterMove();
    paintBoard(true);
    return true;
  }

  // ---- 後片付け ----
  function clean() {
    if (dead) return;
    dead = true;
    coldEl?.remove();
    coldEl = null;
    mapEl?.remove();
    mapEl = null;
    G.camFocus = null;
    Sound.amb(null);
    closeBoard();
    for (const c of [...openPanes]) c();
    rcpEl?.remove();
    document.querySelector('.ls-anno')?.remove();
    if (s.rcp && !s.rcp.done) setDeskSession(false);
    rooms.dispose();
    info.dispose();
    bed.dispose();
    setFieldRules(null);
    setScreenProvider('main_arena', null);
    setWorldCanvas('ls-common', null);
    setDarkness(null);
    alarmClear();
    setWorldCanvas('ls-dish', null);
    setWorldCanvas('ls-seat-mark', null);
    // 共用部屋・寝室・施設の絵は会場を出たら使わないので手放す
    releaseCanvasImages((u) => u.includes('/assets/ui/ls/'));
    for (const [i, id] of s.players.entries()) if (game.actors[id]?.pos.room === LS_COMMON || game.actors[id]?.pos.room === LS_BED) placeIn(game, id, 'main_arena', { x: 8 + (i % 5) * 2, y: 8 + Math.floor(i / 5) * 2 });
    delete ROOMS[LS_COMMON];
    delete FURNITURE[LS_COMMON];
    for (const id of s.players) if (game.actors[id]) game.actors[id].bubble = undefined;
  }

  // 再開（保存から）：仮想空間の途中なら、そのまま共用部屋へ
  if (arena()) {
    queueMicrotask(() => {
      if (dead) return;
      for (const id of s.players) if (game.actors[id].pos.room !== LS_COMMON) placeIn(game, id, LS_COMMON, { x: 10, y: 9 });
      seatTeam(true);
      applyRules();
      if (!rooms.resume()) info.resume();
      arenaOn = true;
      seenEvents = (s.events[s.p.hero.team] ?? []).length;
      // 会話の画面は、このステージの出来事から作り直す（発言は残っていない）
      for (const e of (s.events[s.p.hero.team] ?? []).filter((x) => x.stage === s.stage && CHAT_SYS.has(x.kind) && (!x.vis || x.vis.includes('hero')))) { const tx = eventText(e, name); if (tx) pushChat({ who: null, text: tx, kind: 'sys' }); }
      if (s.phase === 'meet') gather = s.p.hero.ready ? 'done' : 'table';
      onScene();
    });
  }
  // 開発版のみ：画面の自動確認から、今の場面の残りを早送りする
  if (import.meta.env.VITE_CHANNEL !== 'product') (window as unknown as { __lsSkip?: () => void }).__lsSkip = () => fastForward(!heroAlive());
  if (import.meta.env.VITE_CHANNEL !== 'product') (window as unknown as { __lsRoom?: (k: string, spot?: number) => void }).__lsRoom = (k, spot) => rooms.devAct(k, spot);
  if (import.meta.env.VITE_CHANNEL !== 'product') (window as unknown as { __lsInfo?: (sc: Parameters<typeof info.devAct>[0]) => void }).__lsInfo = (sc) => info.devAct(sc);
  if (import.meta.env.VITE_CHANNEL !== 'product') (window as unknown as { __lsBed?: (bed: number) => void }).__lsBed = (b) => bed.devPick(b);
  if (import.meta.env.VITE_CHANNEL !== 'product') Object.assign(window, { __lsBedNotes: () => bed.devNotes(), __lsBedLying: (id: CharId) => bed.lying(id) });
  if (import.meta.env.VITE_CHANNEL !== 'product') (window as unknown as { __lsGather?: () => string }).__lsGather = () => gather;
  if (import.meta.env.VITE_CHANNEL !== 'product') (window as unknown as { __lsShown?: typeof showBagOf }).__lsShown = showBagOf;
  if (import.meta.env.VITE_CHANNEL !== 'product') (window as unknown as { __lsShare?: typeof showShare }).__lsShare = showShare;
  if (import.meta.env.VITE_CHANNEL !== 'product') (window as unknown as { __lsAlarm?: () => Promise<void> }).__lsAlarm = () => alarmBand();
  if (import.meta.env.VITE_CHANNEL !== 'product') (window as unknown as { __lsNpc?: (id: CharId) => unknown }).__lsNpc = (id: CharId) => {
    const m = LS.ai(lsView(s, id), ctx(id)) as LsMove;
    return { pend: lsPending(s).includes(id), next: nextAt.get(id), t: s.t, scene: sceneKey, now: `${s.stage}:${s.phase}`, move: m, valid: lsValid(s, id, m), busy, team: s.p[id].team, hero: s.p.hero.team, walk: walk.get(id) };
  };

  /** 主人公の番が終わった後、ほかの人の決定を早送り（倒れた後は結果まで） */
  function fastForward(all = false) {
    for (let k = 0; k < 4000 && !dead && s.phase !== 'done'; k++) {
      const key = `${s.stage}:${s.phase}`;
      const pend = lsPending(s);
      if (!pend.length) break;
      if (!all && pend.includes('hero')) break;
      const id = pend.find((x) => x !== 'hero') ?? pend[0];
      let m = LS.ai(lsView(s, id), ctx(id)) as LsMove;
      if (!lsValid(s, id, m) || m.t === 'pulse') m = LS.defaultMove(s, id);
      if (!lsValid(s, id, m)) { lsTimeout(s); }
      else lsSubmit(s, id, m);
      if (!all && `${s.stage}:${s.phase}` !== key) break;
    }
    // 小部屋の中の NPC は、出たことにして卓へ
    for (const [id, w] of walk) if (w.state === 'inside' && s.p[id].out) { w.state = 'back'; }
    afterMove();
    onScene();
    paintBoard(true);
  }

  /** 次のステージに進んだ後の、夜の場面・朝の「次の部屋」へ歩く間 */
  const betweenDays = () => arena() && s.phase === 'meet' && s.stage > 1 && (!!nightWait || gather === 'morning');
  const heroWaiting = () => arena() && (!heroAlive() || (!lsPending(s).includes('hero') && s.phase !== 'next' && !(s.phase === 'rooms' && !s.p.hero.out)));

  return {
    title: () => (rcpOn() ? t('ls.rcp.title', { name: LS_NAME }) : s.phase !== 'forming' && !arenaOn && !dead && heroAlive() ? t('ls.titleGo') : s.phase === 'forming' ? t('ls.titleForming', { name: LS_NAME })
      // 夜の場面と朝の移動の間は、もう次のステージに進んでいても「行き先の会議 1:00」と出さない
      : t('ls.title', { name: LS_NAME, n: betweenDays() ? Math.max(1, s.stage - 1) : s.stage, max: LS_STAGES, ph: t(`ls.ph.${gather === 'morning' ? 'morning' : betweenDays() ? 'sleep' : s.phase}`) })),
    timeText: () => {
      if (rcpOn()) return fmtTime(Math.max(0, s.rcp!.until - s.t));
      if (s.phase === 'forming') return fmtTime(Math.max(0, lsFormingMs() - s.t));
      if (s.phase === 'meet' && gather === 'walk') return fmtTime(Math.max(0, (LS_CONF.provisional.ms as Record<string, number>).gather - (s.t - gatherAt)));
      // 仮想空間へ歩いている間と、入ってから卓に着くまでの場面では、会議の残り時間（0:00）を出さない
      if (s.phase === 'sleep' || betweenDays() || !arenaOn || (s.phase === 'meet' && gather === 'event')) return '';
      const lim = lsPhaseMs(s, 'hero');
      return lim ? fmtTime(Math.max(0, lim - (s.t - s.phaseAt))) : '';
    },
    notes: () => {
      if (heroFormed() && !arenaOn) return [t(rcpOn() ? 'ls.rcp.note' : s.rcp?.done ? 'ls.formed.go' : 'ls.formed.rcp', { light: LS_LIGHT.cost, goggles: LS_GOGGLES.cost })];
      if (s.phase === 'forming') return [t('ls.formed.how'), ...s.formation.invites.filter((i) => i.to === 'hero').map((i) => `${name(i.from)}からチームへの誘い`)];
      if (!heroAlive()) return [t('ls.dead.note')];
      // 手順の説明は出さない（12-14 本人の試遊：見て分かる作りに）。行き先だけ
      if (s.phase === 'rooms' && !s.p.hero.room && s.p.hero.plan) return [`→ ${roomName(s.p.hero.plan)}`];
      if (gather === 'morning') return [`→ ${roomName('next')}`];
      return [];
    },
    screenLabel: t('ls.btn.table'),
    screenHidden: () => true,
    // スクリーンを調べた時：競技の共通の画面（名前が右端に並ぶだけで戻る手段も無かった）は開かず、今のチームの板を開く
    screenGuard: () => { if (!arenaOn && !dead) openWall(); return false; },
    noReady: true,
    ready: () => {},
    move,
    // 寝室では自分から話しかけてこない（布団を選ぶ・寝たふりの邪魔をしない）
    get autoTalk() { return s.phase !== 'sleep'; },
    fieldAct,
    approach,
    wants: (id) => (s.phase === 'forming' ? s.formation.invites.some((i) => i.from === id && i.to === 'hero') : offerOpen(id)),
    // 同じ卓に座れば、話のある仲間は向こうから話しかけてくる（返事をしないと報告が始まらないので、気づかないまま待たせない）
    talkNow: (id) => !!game.actors.hero.seat && !inWc && offerOpen(id),
    seatAct,
    talk,
    greet,
    opening,
    murmur: (id) => {
      if (!arena() || !heroTeam()?.ids.includes(id) || !s.p[id]?.alive || TABLE_PHASES.includes(s.phase)) return null;
      // 寝室の一言は寝室の絵の吹き出しに出す（重なって読めない）。まだ出ている台詞もつぶやきで消さない
      if (bed.active() || queued.has(id) || (lines.get(id)?.until ?? 0) > game.simTime) return null;
      const p = s.p[id];
      if (lsDanger(p.g) === 'safe') return null;
      const m = Math.min(p.g.w, p.g.f, p.g.t, p.g.r);
      const low = m === p.g.t ? 'cold' : m === p.g.w ? 'thirst' : m === p.g.f ? 'hungry' : 'tired';
      // 原案500（不足・危険の呟き）：2つ以上が弱っていれば「どれから」、危ない時は強い言い方
      if ([p.g.w, p.g.f, p.g.t, p.g.r].filter((x) => x < 30).length >= 2 && hashOf(id, 13) % 2 === 0) return tl('mur.multi', id);
      return tl(lsKey(`mur.${low}`, lsDanger(p.g) === 'danger' && 'danger'), id);
    },
    extras: [
      { label: t('ls.cmd.team'), show: () => (arena() ? heroAlive() && !inSide() && !inWc : s.phase !== 'done' && heroFormed() && !arenaOn), run: async () => (arena() && arenaOn ? openTeam() : showFormed()) },
      { label: t('ls.cmd.bag'), show: () => arena() && heroAlive() && !inSide() && !inWc, run: async () => openBag() },
      { label: t('ls.btn.table'), show: () => arena() && heroAlive() && TABLE_PHASES.includes(s.phase) && !(s.phase === 'meet' && gather !== 'table' && gather !== 'talk') && !(s.phase === 'declare' && backWalk) && !bed.active() && !board, run: async () => openBoard() },
      { label: t('ls.rooms.stay'), show: () => arena() && heroAlive() && s.phase === 'rooms' && !s.p.hero.room, run: async () => { await heroEnter('stay'); } },
      { label: t('ls.sleep.tatami'), show: () => bed.canTatami(), run: async () => bed.tatami() },
    ],
    // 受付の時間だけ受付台の窓口が開く（ある間は、ホールと受付室のあいだの扉も通れる）
    get desk() { return rcpOn() ? desk : undefined; },
    // チームが決まったら、ホールと受付室のあいだを通れる（受付室の奥から仮想空間へ）
    door: (from, to) => !arenaOn && heroFormed() && ((from === 'main_arena' && to === 'reception') || (from === 'reception' && to === 'main_arena')),
    idleSkip: () => {
      if (!heroWaiting() || busy || inSide() || s.phase === 'sleep') return null; // 寝室は30秒で終わる（左上の札と重なるので出さない）
      // 帯は出さない（12-14 本人の試遊）。待つだけの時は、数え終わったら黙ってほかの人の決定を早送りする
      if (!heroAlive()) return { key: `lsdead:${s.stage}`, what: t('ls.skip.result'), how: t('ls.skip.how'), go: () => fastForward(true), silent: true };
      return { key: `ls:${s.stage}:${s.phase}`, what: t('ls.skip.next'), how: t('ls.skip.how'), go: () => fastForward(), silent: true };
    },
    // 倍率ではなく速さ（タイル/秒）を返す。弱っている時だけ遅く（2026-12-13 倍率をそのまま返していて 1 タイル/秒になっていた）
    heroSpeed: () => speedOf('hero') * (s.phase === 'forming' ? 1 : lsDanger(s.p.hero.g) === 'danger' ? 0.65 : lsDanger(s.p.hero.g) === 'uneasy' ? 0.85 : 1),
    // 最後のステージの夜：寝室の返事・つぶやきを読み終わるまで会場を片付けない
    holding: () => !dead && s.phase === 'done' && bed.active(),
    dispose: clean,
    finish: clean,
  };
}

export { bagIcon };
