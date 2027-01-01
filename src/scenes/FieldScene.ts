import { fieldActorVisible } from '../world/fieldrules';
import { foeMark } from '../core/talkEvents';
import { hideWorldScreen, screenShowing, syncWorldPanels, clipWorldScreen, syncWorldScreen } from '../ui/worldscreen';
import { canvasImage, canvasImageMisses, canvasImageVer, worldCanvasDefs } from '../ui/worldcanvas';
import { fieldPops } from '../ui/fieldpop';
import { darkness } from '../ui/darkfx';
import { requestRender } from '../display/renderGate';
import { ALLY_COLORS, knownAlliances } from '../core/relationview';
import { Sound } from '../audio/audio';
import { isPrivateRoom, plateOf, refreshHomes } from '../world/rooms';
import { cellPlates, gateOpen, isCellRoom } from '../world/cells';
import Phaser from 'phaser';
import { G } from '../app/game';
import { arrivalName } from '../app/arrival';
import { splitSentences, unquote } from '../ui/lineSeq';
import { readLen } from '../core/sentences';
import { ellipseHoles, screenClip, type Hole } from './screenHoles';
import { placeBubble, wrapBubble, type Avoid } from './bubbleFit';
import { isMeetingRoom } from '../world/meeting';
import { assetFile, availableAssets, bodyScale, CHAR_FOOT, CHAR_H, CHAR_SCALE, CHAR_W, charFolder, isHeroJobFolder, TILE } from '../assets/registry';
import { SHEET_KEY } from './BootScene';
import { drawCharSheet, drawLightmap, drawProp, drawRoom, drawShadow } from '../assets/placeholders';
import { hashString } from '../core/rng';
import { shortName } from '../core/state';
import type { Actor, Dir } from '../core/types';
import { ALL_IDS, HERO_PALETTES, NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { fitCameraToReference, type LogicalView } from '../display/viewport';
import { getLang, t } from '../i18n/i18n';
import { fixCalls, heroHonor } from '../npc/lineCtx';
import { sourceOf } from '../audio/voice';
import { dataText, shownText } from '../i18n/data';
import { Input } from '../input/InputState';
import { anyModal, fading, layerNames } from '../ui/dom';
import { ROOMS, isPendingLock, doorApproach, inspectsOf, inspectMark, doorDir, propVisible, type DoorDef, type InspectDef, type RoomDef } from '../world/maps';
import { routeFor } from '../core/gather';
import { PROPS } from '../world/props';
import { doorGlowRect } from '../world/doorglow';
import { LAYER, indicatorOf, isPrisonWcRoom, cubicleLocked, cubiclesOf, doorProgress, heroCanLeave, heroInToilet, hiddenInCubicle, requestLeave, isCubicleRoom, toiletDepth, toiletPose, isWashRoom } from '../world/toilet';
import { hallGateOpenness, leafMatrix } from '../world/hallgate';
import { studyShelfOpenness } from '../world/studyshelf';
import { BACK_TOP, BENCH_BACK_CLIP, furnitureOf, receptionCounterOn, fridgeImage, fridgeView, mealArt, mealImage, seatDepth, type Facing, type FurnitureProp, type Seat } from '../world/furniture';
import { CLOCK, clockMinutes } from '../core/clock';
import { heroLovers } from '../core/lover';
import { releaseSeat, seatTile } from '../world/seats';
import { DIRS, actorsIn, collisionOf, drainDoorPasses, facingTile, nearbyAction, rescueTrapped, stepToward } from '../world/sim';
import { face4, keysVector, type Vec } from '../input/stick';
import { footLanded, WALK_LINGER_MS, WALK_START_PX, walkFrame } from '../world/walk';
import standAlign from '../data/stand_align.json';
import { reviewIds } from '../dev/review';
import { SPECIAL_WEAR, markWearSeen, nightPatternOf, nightWearPattern } from '../ui/art';
import { heroWearingNight } from '../core/nightCircle';
import { RECEPTION, deskSessionOn, receptionStatus } from '../world/reception';
import { SNEAK, SNEAK_CAMS, SNEAK_GOALS, camFan, camSees, sneakOf } from '../core/sneak';
import { sneakBuddyLines } from '../core/lifeLate';
import { NIGHT, NIGHT_ROOMS, nightPeople } from '../core/nightOut';
import { SNEAK_SIDE } from '../world/access';
import { CAM_ART, CAM_MOUNT_DY, camArtFor, camDepth, camOriginY, wallCamsOf } from '../world/wallcams';

const STAND_ALIGN = standAlign as Record<string, Record<string, { x: number; y: number; k: number }>>;
/** 確認用の素材（dev/review.ts）に替えた人物。STAND_ALIGN は旧の待機画像のための補正なので、替えた人には使わない */
const REVIEW_IDS = reviewIds();
/** 会話の窓が開いている間、主人公の足元を置く高さ（画面の上から。名札とボタンの帯がこの下に来る） */
const TALK_CLEAR = 0.64;
/** そのために上げる量の上限（会話の窓の高さまで。部屋の外の黒い所が窓の上に見えない） */
const TALK_LIFT_MAX = 0.25;

/** 仮素材テクスチャの解像度倍率（論理 64px/タイル に対して） */
const TEX = 1.5;
/** 今の状態で描く小さな絵（showIf の印が立っていない物は除く） */
const decalsOf = (room: RoomDef): NonNullable<RoomDef['decals']> => (room.decals ?? []).filter((d) => !d.showIf || !!G.state?.flags[d.showIf]);
/** 映す部屋：ふだんは主人公のいる部屋。館内の案内（app/wingTour.ts）の間だけ、案内している部屋 */
const shownRoom = (): string => (G.viewRoom && ROOMS[G.viewRoom] ? G.viewRoom : G.state!.actors.hero.pos.room);
const DIR_ROW: Record<Dir, number> = { down: 0, up: 1, left: 2, right: 3 };
/** 席の向き → 立ち絵の向き（斜めは左右に寄せる） */
/** 正式の着席の絵（sit.png）で、腰が乗る点のセル内の高さ（制作依頼の取り決め：x=48, y=90） */
const SIT_HIP_Y = 90;
/** 背を向けて座る椅子の背もたれの上端は、腰の位置からおよそこの高さ（px）上。前の絵を分ける高さに使う */
const FG_SPLIT_ABOVE_HIP = 30;
/** 斜めの着席の絵（sit_diag.png）のコマ：右下・左下・右上・左上 */
const SIT_DIAG: Partial<Record<Facing, number>> = { SE: 0, SW: 1, NE: 2, NW: 3 };
/** 斜めに 1 マス進む時の walk_diag@2x / stand_diag@2x の行（コマ）。右下・左下・右上・左上 */
function diagRow(dx: number, dy: number): number | undefined {
  if (!dx || !dy) return undefined;
  return dy > 0 ? (dx > 0 ? 0 : 1) : dx > 0 ? 2 : 3;
}
/** 横向きの席（Seat.edge あり）の座り位置。着席の絵 96×128 の px で、人ごとに絵を測って決める（seatAt）。
 *  rows＝すねの後ろの縁を測る行、min・max＝腰からすねまでの長さの範囲、under＝座面の縁の内側へ隠す分（ワールドの px）、
 *  back・deep＝背中の行と、背中からすねまでの最低の奥行き（長いコートの裾をすねと取り違えないため）、
 *  thigh＝太ももの下の縁をそろえる行（リチャードの絵。本人の合格 2026-12-26）、inset＝その縁を測る列（すねから腰の側へ）、drop＝下げる上限 */
const SIDE_SEAT = { rows: [106, 108, 110, 112], normal: 10, min: 3, max: 22, under: 3, back: 86, deep: 19, thigh: 99, inset: 5, drop: 9 } as const;
const SEAT_DIR: Record<Facing, Dir> = { N: 'up', S: 'down', E: 'right', W: 'left', NE: 'right', SE: 'right', NW: 'left', SW: 'left' };
/** 座っている人の名前の札・吹き出しの高さの基準（腰から上へ、セル内の px） */
const SEAT_HIP_Y = 82;


interface ActorView {
  id: CharId;
  shadow: Phaser.GameObjects.Image;
  sprite: Phaser.GameObjects.Sprite;
  label: Phaser.GameObjects.Text;
  bubble: Phaser.GameObjects.Text;
  /** 座った人の上半身を家具より手前に重ねる時の写し（Seat.over。同じ絵の上だけを切って描く） */
  over?: Phaser.GameObjects.Sprite;
  /** 同行の印（主人公に同行している相手だけ、名札の横に出す） */
  comp?: Phaser.GameObjects.Image;
  /** 同盟の色の印（主人公の知っている同盟だけ。名札の左に出す） */
  ally?: Phaser.GameObjects.Arc;
  /** 同盟の色の丸の正式素材（UI 第4便 alliance_dot_N）。届いていれば円の代わりに出す */
  allyImg?: Phaser.GameObjects.Image;
  /** 主人公を敵視していると知っている人の赤い印（2026-12-04） */
  foeImg?: Phaser.GameObjects.Image;
  /** 名前の札の下地（UI 第5便 person_name_normal / ally。9-slice） */
  plate?: Phaser.GameObjects.NineSlice;
  /** 「…」の吹き出しの正式素材（UI 第5便 v2 conversation_bubble_light）。文字の吹き出しの代わりに出す */
  bubbleImg?: Phaser.GameObjects.Image;
  /** 文字の吹き出しの板（2026-12-27 納品 J7、9-slice）。無ければ文字の下地の色で出す */
  bubblePlate?: Phaser.GameObjects.NineSlice;
  /** 文字の吹き出しの、話している人を指すしっぽ */
  tail?: Phaser.GameObjects.Graphics;
  /** 吹き出しをほかの人からずらした量（同じ文の間は動かしすぎない。scenes/bubbleFit.ts） */
  bubbleOff?: { text: string; dx: number; dy: number };
  /** 歩き始めてから進んだ距離（px）。歩行のコマ送りに使う */
  dist: number;
  /** 止まってからの経過時間（ms） */
  idle: number;
  lastX: number;
  lastY: number;
  /** 斜めに歩いた向き（walk_diag の行：右下 0・左下 1・右上 2・左上 3）と、その時の向き。向きが変わるまで斜めの待機で止まる */
  diag?: number;
  diagDir?: Dir;
}

export type Target = { kind: 'npc'; id: CharId } | { kind: 'inspect'; ins: InspectDef } | { kind: 'door'; door: DoorDef } | { kind: 'sit'; seat: Seat } | { kind: 'stand' } | { kind: 'table' } | { kind: 'hallAct' } | { kind: 'bed' } | { kind: 'leave' } | null;

/**
 * フィールド描画レイヤー。UI（DOM）とは別レイヤーで、端末の実解像度で描く。
 * 状態（位置・衝突・扉）はすべて world/ のデータにあり、ここは描画と入力の橋渡しだけを行う。
 */
/** リビングのモニターの位置（furniture.json に board が無い時だけ使う。x, y, 幅, 高さ） */
const MONITOR_RECT = [318, 82, 166, 98] as const;
/**
 * 館内の大型スクリーンの「いつもの画面」の絵（2026-12-06 本人：仮の「FALSE CROWN」の文字がチープ。ひび割れの王冠のロゴにし、文字もデザインする）。
 * スクリーンごとに縦横の比が違うので 1 枚ずつ（作り方は scripts/make-screen-logo.cjs）。スクリーンの無い部屋は null
 */
export function screenIdleArt(roomId: string): string | null {
  if (roomId === 'dining') return 'ui/screen/idle_living';
  if (roomId === 'main_arena') return 'ui/screen/idle_hall';
  if (roomId.startsWith('meeting_') && furnitureOf(roomId)?.board) return 'ui/screen/idle_meeting';
  return null;
}

/** 共同牢の奥の壁の、朝の番組を映す範囲（部屋の画素：横 x・縦 y・幅・高さ。仕切りの柱より上の石壁） */
const PRISON_PROJ = [900, 40, 920, 142] as const;

/**
 * 夜の抜け出しの正式素材（UI order9、2026-12-03 受領）。届いていない物は図形で描く。
 * 見回りロボット（props/sneak/robot_*）は 12-10 にやめて固定カメラにした。カメラの絵は props/camera/cam_<付け方>_<off|on>（建物② 12-10 依頼中）
 */
const SNEAK_ART = {
  ring: 'ui/sneak/sneak_goal_ring', snack: 'ui/sneak/sneak_goal_snack', voice: 'ui/sneak/sneak_goal_voice',
  alertBase: 'ui/sneak/sneak_alert_base', alertRing: 'ui/sneak/sneak_alert_ring', stun: 'ui/sneak/sneak_stun_fx', vignette: 'ui/sneak/sneak_caught_vignette',
  // UI 1203_6（夜の館の印、同日受領）：明かりの部屋の行き先の絵、聞き取りの印の地と緑の輪、起きている人の足元の光
  light: 'ui/sneak/sneak_goal_light', listenBase: 'ui/sneak/sneak_listen_base', listenRing: 'ui/sneak/sneak_listen_ring', meetGlow: 'ui/sneak/sneak_meet_glow',
} as const;
interface SneakArt {
  cams?: Phaser.GameObjects.Image[]; stuns?: Phaser.GameObjects.Image[]; alertBase?: Phaser.GameObjects.Image; alertRing?: Phaser.GameObjects.Image; listenRing?: Phaser.GameObjects.Image; listenBase?: Phaser.GameObjects.Image;
  marks: Map<string, Phaser.GameObjects.Image[]>; arc: Record<string, number>;
}

/**
 * 頭の上の吹き出しは 1 文ずつ出す（2026-12-21 通しの確認：インサイトの相談で「…4文字ですね。まずは…出し合いましょう」が
 * 1 つの吹き出しに横一列で並び、画面の幅を超えて両端が切れていた。台詞は 1 つの箱に 1 文の決まり）。
 * 出ている時間を文の長さで分け、順に切り替える。長く出し続ける吹き出しは 1 文あたり 2.2 秒以上で進めて最後の文で止める
 */
const bubbleSeen = new WeakMap<object, number>();
/** 吹き出しの「〇〇さん」を、話す人の呼び方にそろえる（1つの吹き出しにつき1回だけ。npc/lineCtx.ts） */
/** 遊べる家具の光（propHalo）が、絵のまわりへ広がる幅 */
const HALO_PAD = 32;
const calledOnce = new WeakSet<object>();
const calledRight = <B extends { text: string }>(id: string, b: B): B => {
  if (!calledOnce.has(b)) { calledOnce.add(b); if (getLang() === 'ja') b.text = fixCalls(id, heroHonor(id, b.text, sourceOf(b.text))); }
  return b;
};
const bubbleNow = (b: { text: string; from?: number; until: number }, now: number): string => wrapBubble(bubbleSentence({ ...b, text: shownText(b.text) }, now));
function bubbleSentence(b: { text: string; from?: number; until: number }, now: number): string {
  if (b.text.startsWith('§')) return b.text;
  // 頭の上の吹き出しは、それだけで台詞と分かるので外側の「」は付けない（ほかの吹き出しと形をそろえる）
  const text = unquote(b.text);
  if (text.length < 12) return text;
  const parts = splitSentences(text);
  if (parts.length < 2) return text;
  let start = bubbleSeen.get(b);
  if (start === undefined) { start = Math.max(now, b.from ?? now); bubbleSeen.set(b, start); }
  const total = b.until - start;
  const chars = parts.reduce((n, x) => n + x.length, 0);
  let t = now - start;
  for (let i = 0; i < parts.length - 1; i++) {
    const ms = total > 60_000 ? Math.max(2200, readLen(parts[i]) * 140) : (total * parts[i].length) / chars;
    if (t < ms) return parts[i];
    t -= ms;
  }
  return parts[parts.length - 1];
}

export class FieldScene extends Phaser.Scene {
  private view!: LogicalView;
  private roomId = '';
  private roomObjects: Phaser.GameObjects.GameObject[] = [];
  /** 館の固定カメラの絵（world/wallcams.ts。夜の抜け出しの間のリビングは updateSneak が首を振る絵を描くので隠す） */
  private wallCamObjs: Phaser.GameObjects.Image[] = [];
  private roomTextures: string[] = [];
  private loading = new Set<string>();
  /**
   * 読み込みに失敗した絵（部屋の絵がそろうのを待つ時は、済んだものとみなす）。
   * 前は二度と読みに行かず、リビングの小さな絵（照明・時計・額・ワゴン）の 1 枚が実機で一度読めなかっただけで、
   * 全部がその回の終わりまで消えていた（2026-12-18 本人の通しプレイ：ワゴンが消え、照明の台座が「カメラの跡」に見えた）。
   * 今は失敗した時刻と回数を覚え、少し置いてから 3 回まで読み直す（retryFailed）
   */
  private failed = new Map<string, { at: number; n: number }>();
  /** まだ読み直さない（失敗して間もない、または 3 回失敗した）絵か */
  private isFailed(k: string): boolean {
    const f = this.failed.get(k);
    return !!f && (f.n >= FieldScene.RETRY_MAX || performance.now() - f.at < FieldScene.RETRY_MS);
  }
  private static readonly RETRY_MS = 8000;
  private static readonly RETRY_MAX = 3;
  private retryMs = 0;
  /** 今の部屋の絵で、読み直してよくなった物があれば読みに行く（読めたら requestAssets の終わりで部屋を組み直す） */
  private retryFailed(dt: number): void {
    this.retryMs -= dt;
    if (this.retryMs > 0 || !this.failed.size || !this.roomId) return;
    this.retryMs = 2000;
    const again = this.roomKeys(this.roomId).filter((k) => this.failed.has(k) && !this.isFailed(k) && !this.textures.exists(k));
    if (again.length) this.requestAssets(again);
  }
  /**
   * 部屋の絵（背景・家具・扉など、その部屋に要る絵の全部）がそろうのを待っている部屋。そろったら一度に組み立てる。
   * 今までは背景 → 家具の順に読みながら組み立てていたので、入った後に物が後からぽんぽん出ていた（2026-12-04 本人の指摘。受付室のカウンターなど）
   */
  private pendingRoom = '';
  /** 部屋を組み立てる前で、何も描いていない（人も出さない） */
  private blank = false;
  /** 最近いた部屋（新しい順）と、扉に近づいて先読みした部屋。この部屋の絵は手放さない。ほかの部屋の絵は手放す（メモリと発熱を抑える） */
  private recentRooms: string[] = [];
  private prefetched: string[] = [];
  /** 部屋の絵として読み込んだキー（手放す対象。夜の抜け出しの絵などはここに入れない） */
  private roomLoaded = new Set<string>();
  private prefetchMs = 0;
  private actors = new Map<CharId, ActorView>();
  private lastFrameAt = 0;
  private marks: (Phaser.GameObjects.Image | Phaser.GameObjects.Text | Phaser.GameObjects.Graphics | Phaser.GameObjects.NineSlice)[] = [];
  /** 調べる印（UI 第5便 inspect_marker）。近づいて行動ボタンの対象になると光る絵に替える */
  private inspectMarks = new Map<string, Phaser.GameObjects.Image>();
  /** 扉・房の名札（人と重なったら薄くして、人の体を貫通して見えないようにする。2026-12-01 本人の指摘） */
  private plates: { lab: Phaser.GameObjects.Text; back: Phaser.GameObjects.NineSlice | null; a: number }[] = [];
  /** リビングのモニターの文字（仮表示） */
  private monitorText: Phaser.GameObjects.Text | null = null;
  /** 受付室の大画面と営業状態の表示（背景の暗い無地の面に重ねる文字） */
  private receptionView: { screen: Phaser.GameObjects.Text; status: Phaser.GameObjects.Text; last: string; maxW: number } | null = null;
  /** 館内スクリーンの画面の範囲（ワールドの px）。中身は ui/worldscreen.ts の DOM の板 */
  private screenBoard: { x: number; y: number; w: number; h: number } | null = null;
  /** 共同牢の奥の壁に映す投影の光（朝の番組の間だけ） */
  private projGlow: Phaser.GameObjects.Graphics | null = null;
  /** 会議室の大画面の光（映している間だけ見せる） */
  private screenGlow: Phaser.GameObjects.Image | null = null;
  /** 館内スクリーンのいつもの画面（ひび割れの王冠のロゴ。何も映していない間だけ見せる） */
  private screenIdle: Phaser.GameObjects.Image | null = null;
  /** リビングのスクリーンが「奈落マッチ速報 中継中」の文字を出す時（ロゴの代わり） */
  private monitorLive = false;
  /** 館内スクリーンを見せるため、カメラを主人公より上へ寄せている量（ワールドの px。なめらかに変える） */
  private screenBias = 0;
  /** ゲームホールの鉄格子の左右の扉（開き具合に合わせて絵を替える） */
  private hallGate: { left: Phaser.GameObjects.Image; right: Phaser.GameObjects.Image; step: number } | null = null;
  /** トイレの内部の個室の扉（開・閉）と空き・使用中の表示（world/toilet.ts） */
  private toiletView: { id: string; open: Phaser.GameObjects.Image; closed: Phaser.GameObjects.Image; leaf?: Phaser.GameObjects.Image; leafAt?: { closed: [number, number]; slide: [number, number] }; hung: boolean; vacant: Phaser.GameObjects.Image; occupied: Phaser.GameObjects.Image; state: string }[] = [];
  /** 奈落棟の房の格子の扉（開閉の途中の絵を順に見せる。idx は frames の何枚目か） */
  private cellDoors: { prop: FurnitureProp; img: Phaser.GameObjects.Image; shadow?: Phaser.GameObjects.Image; idx: number; at: number }[] = [];
  /** 旗で開く扉の、いま見えている絵の番号（部屋の描き直しをまたいで開く途中を続ける） */
  private flagDoorIdx = new Map<string, number>();
  private flagDoorRoom = '';
  /** 書斎の隠し本棚の可動棚（world/studyshelf.ts） */
  private shelf: { img: Phaser.GameObjects.Image; k: number } | null = null;
  /** 夜の抜け出しの絵（暗がり、見回りロボット、カメラの光、行き先の印。core/sneak.ts） */
  /** 停電の暗さ（ui/darkfx。主人公のまわりだけ見える） */
  private darkFx: { img: Phaser.GameObjects.Image; key: string; room: string } | null = null;
  /** 奈落棟の消灯後の暗さ（updatePrisonNight） */
  private prisonNightFx: { img: Phaser.GameObjects.Image; room: string } | null = null;
  private sneakFx: { dark: Phaser.GameObjects.Rectangle; night: (Phaser.GameObjects.Image | Phaser.GameObjects.Rectangle)[]; g: Phaser.GameObjects.Graphics; bot: Phaser.GameObjects.Graphics; top: Phaser.GameObjects.Graphics; labels: Map<string, Phaser.GameObjects.Text>; glows: Phaser.GameObjects.Image[]; room: string; art: SneakArt } | null = null;
  private flagsKey = '';
  private camTarget = new Phaser.Math.Vector2();
  /** 演出の注目（camFocus）が外れた直後、主人公へなめらかに戻す残り時間（ms）。急に振れないように */
  private camRelease = 0;
  target: Target = null;
  /** 集合移動中の目印（次に通る扉の上の矢印） */
  private guide: Phaser.GameObjects.Text | null = null;

  constructor() {
    super('Field');
  }

  create(): void {
    G.field = this;
    // 館内スクリーンの板は、描画の後（カメラの位置が決まった後）に合わせる
    this.game.events.on(Phaser.Core.Events.POST_RENDER, () => this.syncScreen());
    this.load.setBaseURL(import.meta.env.BASE_URL);
    // 読めなかった絵は覚えておき、部屋の組み立てをいつまでも待たない（その絵だけ描かずに進める）
    this.load.on(Phaser.Loader.Events.FILE_LOAD_ERROR, (file: Phaser.Loader.File) => {
      const f = this.failed.get(file.key);
      this.failed.set(file.key, { at: performance.now(), n: (f?.n ?? 0) + 1 });
    });
    // 読み直して読めた絵は、失敗の記録から外す
    this.load.on(Phaser.Loader.Events.FILE_COMPLETE, (key: string) => this.failed.delete(key));
    fitCameraToReference(this, (view) => {
      this.view = view;
      this.applyBounds();
      for (const v of this.actors.values()) this.setTextRes(v);
    });
    this.ensureCommonTextures();
  }

  private ensureCommonTextures(): void {
    if (!this.textures.exists('shadow')) this.textures.addCanvas('shadow', drawShadow(128, 56));
    if (!this.textures.exists('mark')) {
      const c = document.createElement('canvas');
      c.width = c.height = 48;
      const g = c.getContext('2d')!;
      const gr = g.createRadialGradient(24, 24, 0, 24, 24, 24);
      gr.addColorStop(0, 'rgba(255,240,180,0.95)');
      gr.addColorStop(0.3, 'rgba(240,216,144,0.5)');
      gr.addColorStop(1, 'rgba(240,216,144,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 48, 48);
      g.strokeStyle = 'rgba(255,250,220,0.9)';
      g.lineWidth = 2;
      g.beginPath(); g.moveTo(24, 8); g.lineTo(24, 40); g.moveTo(8, 24); g.lineTo(40, 24); g.stroke();
      this.textures.addCanvas('mark', c);
    }
    if (!this.textures.exists('arrow')) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d')!;
      g.beginPath(); g.moveTo(32, 10); g.lineTo(54, 44); g.lineTo(32, 36); g.lineTo(10, 44); g.closePath();
      g.fillStyle = 'rgba(244,222,150,0.95)';
      g.shadowColor = 'rgba(0,0,0,0.8)'; g.shadowBlur = 6;
      g.fill();
      g.lineWidth = 2; g.strokeStyle = 'rgba(40,28,8,0.9)'; g.stroke();
      this.textures.addCanvas('arrow', c);
    }
    if (!this.textures.exists('doorglow')) {
      // 扉が開いた時に、室内の明かりが床へ漏れる表現（扉の絵そのものは変えない）。
      // 上の辺（敷居）は幅の 3/4、下へ向かって少し広がる。表示の幅は開口部の幅 ÷ 0.75（world/doorglow.ts）
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d')!;
      for (let i = 0; i < 5; i++) {
        const inset = i * 4;
        const grad = g.createLinearGradient(0, 0, 0, 128);
        grad.addColorStop(0, 'rgba(255,255,255,0.36)');
        grad.addColorStop(0.45, 'rgba(255,255,255,0.13)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = grad;
        g.beginPath(); g.moveTo(16 + inset, 0); g.lineTo(112 - inset, 0); g.lineTo(128 - inset * 1.5, 128); g.lineTo(inset * 1.5, 128); g.closePath();
        g.fill();
      }
      this.textures.addCanvas('doorglow', c);
    }
  }

  /**
   * 正面玄関の扉の開き具合（オープニングの到着、app/arrival.ts）。閉＝背景の絵のまま、半開き・全開＝納品の絵を同じ位置に重ねる。
   * 全開の間は、朝の光が床に差す（納品の光の絵を加算で重ねる）。2026-12-10 納品（design_1210/納品_玄関の扉_1210/）。
   * 絵は周りを透明にした差分を切り抜いたもの（位置は玄関ホールの絵のピクセル）。部屋を出ると消える
   */
  private frontDoorImg: Phaser.GameObjects.Image | null = null;
  private frontLightImg: Phaser.GameObjects.Image | null = null;
  static readonly FRONT_DOOR = { x: 54, y: 196, w: 276, h: 233, light: { x: 54, y: 418, w: 517, h: 267, alpha: 0.85 } };
  static readonly FRONT_DOOR_KEYS = { half: 'asset:props/entrance_side/front_door_half', open: 'asset:props/entrance_side/front_door_open', light: 'asset:props/entrance_side/front_door_light' };
  frontDoorReady(): boolean {
    return this.roomId === 'entrance_side' && Object.values(FieldScene.FRONT_DOOR_KEYS).every((k) => this.textures.exists(k));
  }
  frontDoor(state: 'closed' | 'half' | 'open'): void {
    if (this.roomId !== 'entrance_side') return;
    const F = FieldScene.FRONT_DOOR;
    const K = FieldScene.FRONT_DOOR_KEYS;
    const alive = (o: Phaser.GameObjects.Image | null) => !!o && o.active;
    if (state === 'closed') {
      if (alive(this.frontDoorImg)) this.frontDoorImg!.setVisible(false);
    } else if (this.textures.exists(K[state])) {
      if (!alive(this.frontDoorImg)) {
        this.frontDoorImg = this.add.image(F.x, F.y, K[state]).setOrigin(0).setDisplaySize(F.w, F.h).setDepth(0.7);
        this.roomObjects.push(this.frontDoorImg);
      }
      this.frontDoorImg!.setTexture(K[state]).setDisplaySize(F.w, F.h).setVisible(true);
    }
    // 光：全開で差し（0.25 秒で明るく）、閉まり始めたら消す
    const on = state === 'open';
    if (on && !alive(this.frontLightImg) && this.textures.exists(K.light)) {
      const L = F.light;
      this.frontLightImg = this.add.image(L.x, L.y, K.light).setOrigin(0).setDisplaySize(L.w, L.h).setDepth(0.8).setAlpha(0).setBlendMode(Phaser.BlendModes.ADD);
      this.roomObjects.push(this.frontLightImg);
    }
    if (alive(this.frontLightImg)) {
      const img = this.frontLightImg!;
      this.tweens.killTweensOf(img);
      this.tweens.add({ targets: img, alpha: on ? F.light.alpha : 0, duration: on ? 250 : 380, ease: on ? 'Sine.easeOut' : 'Sine.easeIn' });
    }
  }

  /**
   * 正面玄関を開けて入った時の外の光（以前のオープニングの到着で使っていた、絵の無い光）。扉の下の端から床へ差し、ms の後に消える。
   * 12-10 に開いた扉の絵が届いてからは frontDoor を使う。絵が読めなかった時の代わりに残す
   */
  entryLight(px: number, py: number, w: number, ms: number): void {
    if (!this.textures.exists('entrylight')) {
      // 扉の光（doorglow）と同じ形で、下の端までに完全に消える長い光（doorglow を引き伸ばすと下の端が線や段に見えた）
      const c = document.createElement('canvas');
      c.width = 128; c.height = 256;
      const g = c.getContext('2d')!;
      for (let i = 0; i < 5; i++) {
        const inset = i * 4;
        const grad = g.createLinearGradient(0, 0, 0, 256);
        grad.addColorStop(0, 'rgba(255,255,255,0.34)');
        grad.addColorStop(0.4, 'rgba(255,255,255,0.12)');
        grad.addColorStop(0.85, 'rgba(255,255,255,0)');
        g.fillStyle = grad;
        g.beginPath(); g.moveTo(16 + inset, 0); g.lineTo(112 - inset, 0); g.lineTo(128 - inset * 1.5, 256); g.lineTo(inset * 1.5, 256); g.closePath();
        g.fill();
      }
      this.textures.addCanvas('entrylight', c);
    }
    const img = this.add.image(px, py, 'entrylight').setOrigin(0.5, 0).setDisplaySize(w / 0.75, 300).setDepth(0.8).setAlpha(0.95).setTint(0xfff1cf).setBlendMode(Phaser.BlendModes.ADD);
    this.roomObjects.push(img);
    this.tweens.add({ targets: img, alpha: 0, delay: ms, duration: 420, ease: 'Sine.easeIn', onComplete: () => img.destroy() });
  }

  /** 開いている扉（扉 ID → 明かりの表示と、閉じる時刻） */
  private doorFx = new Map<string, { img: Phaser.GameObjects.Image; until: number; iron: boolean; closing: boolean }>();

  /** 扉が開く。開いている間に続けて人が通った時は、閉じる時刻を延ばすだけにする */
  private openDoor(d: DoorDef, who: CharId): void {
    if (d.kind === 'open' || d.kind === 'stairs_up' || d.kind === 'stairs_down') return;
    const now = this.time.now;
    const cur = this.doorFx.get(d.id);
    if (cur && !cur.closing) { cur.until = now + 650; return; }
    // 光は扉の絵の開口部の敷居から、開口部の幅で床へ漏らす（2026-11-30 本人の指摘「光が扉のサイズに合ってない」。world/doorglow.ts）
    const gr = doorGlowRect(this.roomId, d);
    const len = Math.max(96, Math.min(200, gr.w * 0.9));
    const iron = d.kind === 'iron' || d.kind === 'black';
    const img = this.add.image(gr.x, gr.y, 'doorglow').setOrigin(0.5, 0).setDisplaySize(gr.w / 0.75, len)
      .setAngle({ up: 0, right: 90, down: 180, left: 270 }[d.dir]).setDepth(0.8).setAlpha(0).setTint(iron ? 0xb8ccff : 0xffd596).setBlendMode(Phaser.BlendModes.ADD);
    // 広い開口部（ゲームホールの奈落棟の門など）は明るくなりすぎないよう少し抑える。鉄の扉は床が暗い所にあり、そのままだと白く飛ぶ
    this.tweens.add({ targets: img, alpha: iron ? 0.5 : gr.w > 250 ? 0.7 : 1, duration: 180, ease: 'Sine.easeOut' });
    this.doorFx.set(d.id, { img, until: now + 650, iron, closing: false });
    if (who !== 'hero') Sound.se(iron ? 'latch' : 'doorOpen', { volume: 0.45 });
  }

  private updateDoors(): void {
    const s = G.state!;
    for (const p of drainDoorPasses()) {
      if (p.room !== this.roomId) continue;
      const d = ROOMS[p.room]?.doors.find((x) => x.id === p.door);
      if (d && !(d.lock && !s.flags[d.lock])) this.openDoor(d, p.who);
    }
    const now = this.time.now;
    for (const [id, fx] of this.doorFx) {
      if (fx.closing || now < fx.until) continue;
      fx.closing = true;
      Sound.se(fx.iron ? 'latch' : 'doorClose', { volume: 0.4 });
      this.tweens.add({ targets: fx.img, alpha: 0, duration: 240, ease: 'Sine.easeIn', onComplete: () => { fx.img.destroy(); if (this.doorFx.get(id) === fx) this.doorFx.delete(id); } });
    }
  }

  private setTextRes(v: ActorView): void {
    const res = Math.max(1, Math.ceil(this.view.zoom * 2) / 2);
    v.label.setResolution(res);
    v.bubble.setResolution(res);
  }

  /**
   * フィールドで使う絵のフォルダ。主人公は職業別の絵（hero_m_student など）があればそれ。
   * 職業別の絵は起動時には読まず（BootScene）、初めて要った時にここで読み始める。読み終わるまでは今の主人公の絵で描く
   */
  private heroSheets = new Map<string, 'loading' | 'ready' | 'failed'>();
  /** 絵のフォルダの歩き・待機・着席のシートを後から読む（読み終わったら st に 'ready'、無ければ 'failed'） */
  private loadSheets(folder: string, st: Map<string, 'loading' | 'ready' | 'failed'>): void {
    st.set(folder, 'loading');
    const re = new RegExp(`^characters/${folder}/(walk|stand|sit|sit_diag|walk_diag|stand_diag)@2x\\.(png|webp|jpg)$`);
    let n = 0;
    for (const file of availableAssets()) {
      const m = re.exec(file);
      if (m) { this.load.spritesheet(`${SHEET_KEY[m[1]]}:${folder}`, `assets/${file}`, { frameWidth: CHAR_W * 2, frameHeight: CHAR_H * 2 }); n++; }
    }
    if (!n) { st.set(folder, 'failed'); return; }
    // 歩く絵の無い服（恋人の特別な一着 night_d/ は立つ・座るだけ）は、待機の絵があれば使える
    this.load.once(Phaser.Loader.Events.COMPLETE, () => st.set(folder, this.textures.exists(`char:${folder}`) || this.textures.exists(`stand:${folder}`) ? 'ready' : 'failed'));
    this.load.start();
  }
  /**
   * 参加者の昼の服の絵は、この大会に出ていて生き残っている人の分だけ読む（2026-12-24 本人の依頼「できることを進めて」のメモリの点検）。
   * 前は起動の時に候補の全員（22 人と主人公の男女）を読んで最後まで持ち、出ない人の分で 90MB ほど GPU のメモリを使っていた。
   * 大会が始まった時（館内が映る前）に読み始め、出なくなった人の分は手放す
   */
  private castSheets = new Map<string, 'loading' | 'ready' | 'failed'>();
  private castKey = '';
  private syncCastSheets(): void {
    const s = G.state!;
    const base = `hero_${s.hero.gender}`;
    const job = charFolder('hero', s.hero.gender);
    // 職業別の主人公の絵が使えるようになるまでは、元の主人公の絵で描く（folderOf）
    const keepBase = job === base || this.heroSheets.get(job) !== 'ready';
    const cast = ALL_IDS.filter((id) => id !== 'hero' && s.actors[id]?.alive).map((id) => charFolder(id, s.hero.gender));
    const key = `${job}:${keepBase}:${cast.join()}`;
    if (key === this.castKey) return;
    this.castKey = key;
    const want = new Set(keepBase ? [...cast, base] : cast);
    for (const f of want) if (!this.castSheets.has(f)) this.loadCast(f);
    const used = new Set<string>();
    for (const v of this.actors.values()) { used.add(v.sprite.texture.key); if (v.over) used.add(v.over.texture.key); }
    for (const [map, keep] of [[this.castSheets, want], [this.heroSheets, new Set([job])]] as const) {
      for (const [f, st] of [...map]) {
        if (keep.has(f)) continue;
        const keys = Object.values(SHEET_KEY).map((k) => `${k}:${f}`);
        // 読んでいる途中・まだ絵に使っている物は、次のコマでやり直す
        if (st === 'loading' || keys.some((k) => used.has(k))) { this.castKey = ''; continue; }
        for (const k of keys) if (this.textures.exists(k)) this.textures.remove(k);
        map.delete(f);
      }
    }
  }
  private loadCast(folder: string): void {
    // 確認用の素材（dev/review.ts）は起動の時に読み終えている
    if (this.textures.exists(`char:${folder}`)) this.castSheets.set(folder, 'ready');
    else this.loadSheets(folder, this.castSheets);
  }
  /** その人の絵を読み終えているか（まだなら読み始める）。読む前に描くと、仮の絵がその後も残ってしまう */
  private sheetsReady(id: CharId): boolean {
    const g = G.state!.hero.gender;
    const f = id === 'hero' ? `hero_${g}` : charFolder(id, g);
    if (id === 'hero' && this.heroSheets.get(charFolder('hero', g)) === 'ready') return true;
    if (!this.castSheets.has(f)) this.loadCast(f);
    return this.castSheets.get(f) !== 'loading';
  }

  private folderOf(id: CharId): string {
    const s = G.state!;
    const folder = charFolder(id, s.hero.gender);
    if (id !== 'hero') return this.nightFolder(id, folder);
    let base = folder;
    if (isHeroJobFolder(folder)) {
      const st = this.heroSheets.get(folder);
      if (!st) this.loadSheets(folder, this.heroSheets);
      if (st !== 'ready') base = `hero_${s.hero.gender}`;
    }
    return heroWearingNight(s) ? this.heroNightFolder(base) : base;
  }
  /** 主人公の部屋着の絵（characters/<フォルダ>/night_a/、2026-12-21 依頼）。読み終わる前・絵が無い職業は昼の服のまま */
  private heroNightFolder(base: string): string {
    const nf = `${base}/night_a`;
    const st = this.nightSheets.get(nf);
    if (st === 'ready') return nf;
    if (!st) this.loadSheets(nf, this.nightSheets);
    return base;
  }

  /**
   * 部屋着の歩く小さい絵（2026-12-06 納品、characters/<人>/night_<a-c>/）。立ち絵と同じ夜の服（ui/art.ts の nightWearPattern）で、
   * シャワーを浴びて部屋着になった人から切り替える（core/nightCircle.ts の wearingNight）。絵は夜の時間に入ったら先に読んでおく
   * （preloadNightSheets）。読み終わる前・絵が無い人は昼の服の絵のまま
   */
  private nightSheets = new Map<string, 'loading' | 'ready' | 'failed'>();
  private nightFolder(id: CharId, folder: string): string {
    const p = nightWearPattern(id);
    if (!p) return folder;
    const nf = `${folder}/night_${p}`;
    const st = this.nightSheets.get(nf);
    if (st === 'ready') { markWearSeen(id, p); return nf; }
    if (!st) this.loadSheets(nf, this.nightSheets);
    return folder;
  }
  /** 夜（21:00〜）と消灯後は、生活棟の全員のその夜の服の絵を先に読む（着替えた瞬間に昼の服が一瞬見えないように） */
  private nightPreloaded = '';
  private preloadNightSheets(): void {
    const s = G.state;
    if (!s) return;
    if (s.phase !== 'night' && s.phase !== 'curfew') {
      // 部屋着を着るのは夜と消灯後だけ（core/nightCircle.ts）。前は次の夜まで持ち続け、昼の間も 1 晩分（60MB ほど）を使っていた
      if (this.nightSheets.size && this.time.now - this.nightEvictAt > 1000) { this.nightPreloaded = ''; this.evictNightSheets(new Set()); }
      return;
    }
    const key = `${s.day}`;
    if (this.nightPreloaded === key) {
      // 前の夜の絵をまだ着ている人がいて手放せなかった分は、1 秒おきにやり直す
      if (this.nightStale && this.time.now - this.nightEvictAt > 1000) this.evictNightSheets(this.nightKeep);
      return;
    }
    this.nightPreloaded = key;
    const tonight = new Set<string>();
    for (const id of ALL_IDS) {
      if (id === 'hero' || s.actors[id]?.house === 'prison') continue;
      const p = nightPatternOf(id, s.day);
      if (!p) continue;
      const nf = `${charFolder(id, s.hero.gender)}/night_${p}`;
      tonight.add(nf);
      if (!this.nightSheets.has(nf)) this.loadSheets(nf, this.nightSheets);
    }
    // 恋人の特別な一着（night_d/）：恋人の部屋の場面で着るので、恋人が生活棟にいる夜は先に読んでおく
    for (const lover of heroLovers(s)) if (s.actors[lover]?.house !== 'prison' && assetFile(`characters/${charFolder(lover, s.hero.gender)}/night_${SPECIAL_WEAR}/stand@2x`)) {
      const nf = `${charFolder(lover, s.hero.gender)}/night_${SPECIAL_WEAR}`;
      tonight.add(nf);
      if (!this.nightSheets.has(nf)) this.loadSheets(nf, this.nightSheets);
    }
    // 主人公も（生活棟の時だけ。部屋着の絵が無い職業は failed になり昼の服のまま）
    if (s.actors.hero?.house !== 'prison') {
      const nf = `${charFolder('hero', s.hero.gender)}/night_a`;
      tonight.add(nf);
      if (!this.nightSheets.has(nf)) this.loadSheets(nf, this.nightSheets);
    }
    this.nightKeep = tonight;
    this.evictNightSheets(tonight);
  }
  private nightKeep = new Set<string>();
  private nightStale = false;
  private nightEvictAt = 0;
  /**
   * 前の夜の部屋着の絵を手放す（2026-12-06：一度読んだ部屋着の絵を手放しておらず、夜を重ねるたびに 1 晩 60MB ほど GPU のメモリが増えていた）。
   * 今夜の服と、今だれかの絵に使っている物は残す。また要る時は loadSheets が読み直す（ブラウザの保存から読むので通信はしない）
   */
  private evictNightSheets(keep: Set<string>): void {
    this.nightEvictAt = this.time.now;
    this.nightStale = false;
    const used = new Set<string>();
    for (const v of this.actors.values()) { used.add(v.sprite.texture.key); if (v.over) used.add(v.over.texture.key); }
    for (const [nf, st] of [...this.nightSheets]) {
      if (keep.has(nf) || st === 'loading') continue;
      const keys = Object.values(SHEET_KEY).map((k) => `${k}:${nf}`);
      if (keys.some((k) => used.has(k))) { this.nightStale = true; continue; }
      for (const k of keys) if (this.textures.exists(k)) this.textures.remove(k);
      this.nightSheets.delete(nf);
    }
  }

  /** キャラクターのスプライトシート（正式素材があれば読み込み済みのもの、無ければ仮素材） */
  private charTexture(id: CharId): string {
    const s = G.state!;
    const folder = this.folderOf(id);
    const key = `char:${folder}`;
    if (this.textures.exists(key)) return key;
    // 歩く絵の無い服（night_d/）は待機の絵で作る（仮の絵を作ると、その後も仮の絵が歩く絵として残るため）
    if (this.textures.exists(`stand:${folder}`)) return `stand:${folder}`;
    const def = id === 'hero' ? null : NPC_BY_ID[id as NpcId];
    const pal = def ? def.palette : HERO_PALETTES[s.hero.gender];
    const gender = def ? def.gender : s.hero.gender;
    const sc = 2;
    const canvas = drawCharSheet(pal, gender, sc, hashString(folder));
    const tex = this.textures.addCanvas(key, canvas)!;
    for (let r = 0; r < 4; r++) for (let f = 0; f < 4; f++) tex.add(r * 4 + f, 0, f * CHAR_W * sc, r * CHAR_H * sc, CHAR_W * sc, CHAR_H * sc);
    return key;
  }

  /** 横向きの着席の絵の、腰からすねの後ろの縁までの長さ（shin、前向きが正）と、太ももの下の縁を座面の真ん中へ下げる分（drop）。等倍の px */
  private sideSit = new Map<string, { shin: number; drop: number }>();
  /** 席に座る人の腰の位置。横向きの席は、すねを座面の前の縁に、太ももを座面の手前と奥の真ん中に合わせる（腰の高さは絵ごとに違う） */
  private seatAt(seat: Seat, sitKey: string, bk: number): { x: number; y: number } {
    if (seat.edge === undefined || !this.textures.exists(sitKey)) return { x: seat.hip[0], y: seat.hip[1] };
    const east = seat.facing === 'E';
    const key = `${sitKey}:${east ? 'E' : 'W'}`;
    let m = this.sideSit.get(key);
    if (!m) {
      m = { shin: SIDE_SEAT.normal, drop: 0 };
      const fr = this.textures.getFrame(sitKey, DIR_ROW[east ? 'right' : 'left']);
      const c = document.createElement('canvas');
      c.width = fr.cutWidth; c.height = fr.cutHeight;
      const g = c.getContext('2d', { willReadFrequently: true });
      if (g) {
        g.drawImage(fr.source.image as CanvasImageSource, fr.cutX, fr.cutY, fr.cutWidth, fr.cutHeight, 0, 0, c.width, c.height);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        const k = c.width / CHAR_W;
        /** 後ろ側から i 列目・上から r 行目（絵の px）が塗られているか */
        const on = (i: number, r: number) => d[(r * c.width + (east ? i : c.width - 1 - i)) * 4 + 3]! > 128;
        /** その行の、いちばん後ろの縁（腰から前向きに） */
        const rear = (row: number): number | undefined => {
          for (let i = 0; i < c.width; i++) if (on(i, Math.round(row * k))) return i / k - CHAR_W / 2;
          return undefined;
        };
        const at = SIDE_SEAT.rows.map(rear).filter((q): q is number => q !== undefined).sort((a, b) => a - b);
        const shin = at.length ? at[Math.floor(at.length / 2)]! : SIDE_SEAT.normal;
        const back = rear(SIDE_SEAT.back) ?? -Infinity;
        m.shin = Math.max(SIDE_SEAT.min, Math.min(SIDE_SEAT.max, Math.max(shin, back + SIDE_SEAT.deep)));
        const col = Math.round((CHAR_W / 2 + m.shin - SIDE_SEAT.inset) * k);
        let r = c.height - 1;
        while (r >= 0 && !on(col, r)) r--;
        if (r >= 0) m.drop = Math.max(0, Math.min(SIDE_SEAT.drop, SIDE_SEAT.thigh - (r + 1) / k));
      }
      this.sideSit.set(key, m);
    }
    return { x: seat.edge + (east ? -1 : 1) * (m.shin * CHAR_SCALE * bk + SIDE_SEAT.under), y: seat.hip[1] + m.drop * CHAR_SCALE * bk };
  }

  /** 背を向けて座る席（N 向き）の、体を描いてよい下の端（ワールドの y）。前の絵（背もたれ・座面）の幅の広い所の下の縁。
   *  後ろ向きの着席の絵は腰の下に足まで描いてあるので、そのままだと椅子の脚の間から足がのぞき、体が椅子を突き抜けて見えた
   *  （2026-11-30 本人の実機の画像、遊戯室）。背もたれの下の縁より下は描かない（絵は加工しない。切り取りの範囲だけ） */
  private seatClip = new Map<string, number | null>();
  private seatClipY(roomId: string, seat: Seat): number | null {
    if (seat.facing !== 'N') return null;
    const key = `${roomId}:${seat.id}`;
    if (this.seatClip.has(key)) return this.seatClip.get(key)!;
    const p = furnitureOf(roomId)?.props.find((q) => q.id === seat.prop);
    let y: number | null = null;
    if (p?.fg && !this.textures.exists(`asset:${p.fg.img}`)) return null; // 絵の読み込み前は覚えない
    const tex = p?.fg ? this.textures.get(`asset:${p.fg.img}`) : undefined;
    const src = tex?.getSourceImage() as HTMLImageElement | HTMLCanvasElement | undefined;
    if (p && src && src.width > 0) {
      const c = document.createElement('canvas');
      c.width = src.width; c.height = src.height;
      const g = c.getContext('2d', { willReadFrequently: true });
      if (g) {
        g.drawImage(src, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        const kx = c.width / p.w;
        // 席の腰の左右 ±28px の範囲で、絵の行ごとの埋まり具合を見る（長椅子でも、その席の前だけを見る）
        const x0 = Math.max(0, Math.round((seat.hip[0] - 28 - p.x) * kx));
        const x1 = Math.min(c.width, Math.round((seat.hip[0] + 28 - p.x) * kx));
        const fill: number[] = [];
        for (let r = 0; r < c.height; r++) {
          let n = 0;
          for (let x = x0; x < x1; x++) if (d[(r * c.width + x) * 4 + 3] > 128) n++;
          fill.push(x1 > x0 ? n / (x1 - x0) : 0);
        }
        let last = -1;
        for (let r = 0; r < fill.length; r++) if (fill[r] >= 0.7) last = r;
        // 縁の行は半分透けているので、その1行上で切る（背もたれの下に服の線がはみ出さない）
        if (last >= 0) y = p.y + last / (c.height / p.h);
      }
    }
    // 背もたれの無い長椅子は、板の下のすき間から脚が見えて「板の前に立っている」ように見えた。お尻を板に付け、脚は板の向こう（2026-12-26 本人）
    if (p && /bench/.test(p.id)) y = Math.min(y ?? Infinity, seat.hip[1] + BENCH_BACK_CLIP);
    // 腰より上で切ると上半身が欠けるので、腰より下の時だけ使う
    if (y !== null && y <= seat.hip[1]) y = null;
    this.seatClip.set(key, y);
    return y;
  }

  private propTexture(type: string): string {
    const key = `prop:${type}`;
    if (!this.textures.exists(key)) this.textures.addCanvas(key, drawProp(type, TILE * TEX));
    return key;
  }

  /** 正式背景を必要になった時に読み込む（全マップを起動時に読むと初回が重いため） */
  private requestAssets(keys: string[]): void {
    let added = false;
    for (const key of keys) {
      if (this.textures.exists(key) || this.loading.has(key) || this.isFailed(key)) continue;
      const file = assetFile(key.slice('asset:'.length));
      if (!file) continue;
      this.loading.add(key);
      this.load.image(key, `assets/${file}`);
      added = true;
    }
    if (!added) return;
    this.load.once(Phaser.Loader.Events.COMPLETE, () => {
      for (const key of keys) this.loading.delete(key);
      const room = G.state && G.fieldVisible ? ROOMS[shownRoom()] : null;
      if (!room || this.roomId !== room.id) return;
      // 待っていた部屋の絵が全部そろった：ここで一度に組み立てる
      if (this.pendingRoom === room.id) {
        if (!this.missingKeys(this.roomKeys(room.id)).length) this.buildRoom();
        return;
      }
      const mine = this.roomKeys(room.id);
      if (keys.some((k) => mine.includes(k))) this.buildRoom();
    });
    this.load.start();
  }

  /**
   * その部屋を組み立てるのに要る絵（背景・左右の壁の続き・照明を消した絵・重ねる絵・家具・扉・小さな絵・個室の扉・会議室の画面の光）。
   * 正式の絵が無い部屋（仮の絵で描く部屋）は空
   */
  roomKeys(roomId: string): string[] {
    const s = G.state;
    const room = ROOMS[roomId];
    if (!s || !room || !assetFile(room.image)) return [];
    const files = [room.image, room.lightsOff, room.overlay && s.flags[room.overlay.flag] ? room.overlay.image : null, ...decalsOf(room).map((d) => d.image)];
    const keys = files.filter((x): x is string => !!x).map((x) => `asset:${x}`);
    // 正面玄関の開いた扉と朝の光（オープニングの到着だけで使う小さな絵）
    if (roomId === 'entrance_side') keys.push(...Object.values(FieldScene.FRONT_DOOR_KEYS));
    keys.push(...this.furnitureKeys(roomId));
    if (isCubicleRoom(roomId)) {
      const ind = indicatorOf(roomId);
      for (const c of cubiclesOf(roomId)) keys.push(`asset:${c.doorOpen}`, `asset:${c.doorClosed}`, ...(c.leaf ? [`asset:${c.leaf.image}`] : []));
      keys.push(`asset:${ind.vacant}`, `asset:${ind.occupied}`);
    }
    if (roomId.startsWith('meeting_') && furnitureOf(roomId)?.board) keys.push('asset:maps/1f/meeting_screen_glow');
    // 冷蔵庫・ワゴンの印に使うメダルの絵
    if (room.inspects.some((i) => FieldScene.MEDAL_SPOTS.has(i.event ?? ''))) keys.push(FieldScene.MEDAL_ICON);
    const idle = screenIdleArt(roomId);
    if (idle) keys.push(`asset:${idle}`);
    // 館の固定カメラ（小さい絵なので、カメラのある部屋では 5 向き×点灯・消灯とにじみを全部読む。夜の抜け出しで向きを切り替えるため）
    if (wallCamsOf(roomId).length) for (const m of ['back_s', 'back_se', 'back_sw', 'side_l', 'side_r', 'front_nw', 'front_ne']) keys.push(`asset:props/camera/cam_${m}_off`, `asset:props/camera/cam_${m}_on`);
    if (wallCamsOf(roomId).length) keys.push('asset:props/camera/cam_lamp_glow');
    return [...new Set(keys)].filter((k) => !!assetFile(k.slice('asset:'.length)));
  }

  /** まだ読み込んでいない絵（読み込みに失敗した絵は除く） */
  private missingKeys(keys: string[]): string[] {
    return keys.filter((k) => !this.textures.exists(k) && !this.failed.has(k));
  }

  /** 部屋の絵をまとめて読み始める（手放す対象として覚える） */
  private loadRoom(roomId: string): string[] {
    const keys = this.roomKeys(roomId);
    for (const k of keys) this.roomLoaded.add(k);
    const need = this.missingKeys(keys);
    if (need.length) this.requestAssets(need);
    return need;
  }

  /** 部屋に入った（組み立て終えた）：最近いた部屋に加え、ほかの部屋の絵を手放す */
  private roomShown(roomId: string): void {
    this.recentRooms = [roomId, ...this.recentRooms.filter((r) => r !== roomId)].slice(0, FieldScene.KEEP_RECENT + 1);
    this.prefetched = this.prefetched.filter((r) => r !== roomId);
    this.prefetchMs = 0;
    this.evictRooms();
  }

  /** 手放さずに持っておく部屋の数（今いる部屋のほかに、最近いた部屋・先読みした部屋） */
  private static readonly KEEP_RECENT = 3;
  private static readonly KEEP_PREFETCH = 3;

  /**
   * 今いる部屋・最近いた部屋・先読みした部屋のどれにも要らない部屋の絵を手放す（メモリと発熱を抑える。前は背景だけを 8 枚まで持ち、家具の絵は手放していなかった）。
   * 手放した絵は、またその部屋に入る時に読み直す（ブラウザの保存から読むので、通信はしない）
   */
  private evictRooms(): void {
    const keep = new Set<string>();
    // アークの会場は、大会で一番重い場面（扉・壁・灯りの絵を足して 100MB を超える）。ここにいる間は、すぐ前にいた部屋だけ残す
    const others = this.roomId === 'ark_exploration' ? this.recentRooms.slice(0, 2) : [...this.recentRooms, ...this.prefetched];
    for (const r of new Set([this.roomId, ...others])) for (const k of this.roomKeys(r)) keep.add(k);
    for (const k of [...this.roomLoaded]) {
      if (keep.has(k) || this.loading.has(k)) continue;
      if (this.textures.exists(k)) this.textures.remove(k);
      this.roomLoaded.delete(k);
    }
  }

  /** 扉に近づいたら、行き先の部屋の絵を裏で先に読んでおく（暗転の間に読み終わるように） */
  private prefetchNear(dt: number): void {
    this.prefetchMs -= dt;
    if (this.prefetchMs > 0) return;
    this.prefetchMs = 250;
    const s = G.state;
    const room = ROOMS[this.roomId];
    if (!s || !room) return;
    const hero = s.actors.hero;
    if (hero.pos.room !== room.id) return;
    for (const d of room.doors) {
      if (d.lock && !s.flags[d.lock]) continue;
      if (!ROOMS[d.to] || this.recentRooms.includes(d.to)) continue;
      const near = d.tiles.some((p) => Math.abs(p.x - hero.pos.x) + Math.abs(p.y - hero.pos.y) <= FieldScene.PREFETCH_TILES);
      if (!near || this.prefetched[0] === d.to) continue;
      this.prefetched = [d.to, ...this.prefetched.filter((r) => r !== d.to)].slice(0, FieldScene.KEEP_PREFETCH);
      this.loadRoom(d.to);
    }
  }

  /** 扉まで何マスに近づいたら先読みするか */
  private static readonly PREFETCH_TILES = 6;

  /** 集合移動中：次に通る扉に「会場へ」の矢印を出す（部屋を移るたびに付け直す） */
  private updateGuide(): void {
    const d = G.gather?.next ?? this.guideDoor();
    if (!d || !G.fieldVisible) {
      if (this.guide) { this.guide.destroy(); this.guide = null; }
      return;
    }
    const arrow = { up: '▲', down: '▼', left: '◀', right: '▶' }[d.dir];
    if (!this.guide) {
      this.guide = this.add.text(0, 0, '', { fontFamily: '"Noto Sans JP", "Hiragino Sans", sans-serif', fontSize: '22px', color: '#f1d88a', backgroundColor: 'rgba(8,12,28,0.82)', padding: { x: 9, y: 4 } }).setOrigin(0.5).setDepth(50);
      this.guide.setResolution(Math.max(1, Math.ceil(this.view.zoom * 2) / 2));
    }
    const word = G.gather?.next ? t('gather.arrow') : G.guide?.label ?? t('gather.arrow');
    let label = d.dir === 'left' || d.dir === 'right' ? `${arrow} ${word}` : `${word} ${arrow}`;
    const xs = d.tiles.map((p) => p.x);
    const ys = d.tiles.map((p) => p.y);
    const cx = ((Math.min(...xs) + Math.max(...xs)) / 2 + 0.5) * TILE;
    const cy = ((Math.min(...ys) + Math.max(...ys)) / 2 + 0.5) * TILE;
    // 扉の手前（部屋の内側）に、扉の方を指して出す
    const off = { up: [0, 1.05], down: [0, -1.4], left: [1.6, -0.6], right: [-1.6, -0.6] }[d.dir];
    const bob = Math.sin(performance.now() / 260) * 6;
    const vx = d.dir === 'left' ? -bob : d.dir === 'right' ? bob : 0;
    const vy = d.dir === 'up' ? -bob : d.dir === 'down' ? bob : 0;
    let gx = cx + off[0] * TILE + vx;
    let gy = cy + off[1] * TILE + vy;
    // オープニングの到着（玄関からゲームホールへ歩く間）：扉が画面の外なら、画面の端に出して扉の方を指す（迷わないように。2026-12-10）
    if (G.arrival) {
      const v = this.cameras.main.worldView;
      const mx = this.guide.width / 2 + 20;
      const my = this.guide.height / 2 + 60;
      const x = Math.min(Math.max(gx, v.x + mx), v.right - mx);
      const y = Math.min(Math.max(gy, v.y + my), v.bottom - my);
      if (x !== gx || y !== gy) {
        const dx = gx - x;
        const dy = gy - y;
        const a = Math.abs(dx) >= Math.abs(dy) ? (dx < 0 ? '◀' : '▶') : dy < 0 ? '▲' : '▼';
        label = a === '◀' ? `◀ ${word}` : a === '▶' ? `${word} ▶` : `${word} ${a}`;
        gx = x + (a === '◀' ? -Math.abs(vx || bob) : a === '▶' ? Math.abs(vx || bob) : 0);
        gy = y;
      }
    }
    label = shownText(label);
    if (this.guide.text !== label) this.guide.setText(label);
    // 到着の間は家具より上に出す（画面の端に寄せた時に家具に隠れないように）
    // 行き先の案内（G.guide）は人の後ろに隠れないよう人より手前に（2026-12-11 ARK の受付室への矢印が NPC に隠れていた）
    this.guide.setDepth(G.arrival || (G.guide && !G.gather?.next) ? 8650 : 50);
    this.guide.setPosition(gx, this.clearOfAct(gx, gy));
  }

  /** 案内の矢印が右下の行動ボタンの下に入る時は、ボタンの上へ逃がす（「座る」と「会場へ」が重なって読めなかった。12-25 通し） */
  private clearOfAct(gx: number, gy: number): number {
    const act = document.querySelector<HTMLElement>('.touch-act button')?.getBoundingClientRect();
    if (!act?.width || !this.guide) return gy;
    const c = this.game.canvas.getBoundingClientRect();
    const v = this.cameras.main.worldView;
    const k = v.width / c.width;
    const left = v.x + (act.left - c.left) * k;
    const top = v.y + (act.top - c.top) * k;
    const [hw, hh] = [this.guide.width / 2, this.guide.height / 2];
    const hit = gx + hw > left && gx - hw < left + act.width * k && gy + hh > top && gy - hh < top + act.height * k;
    return hit ? top - hh - 6 * k : gy;
  }

  /** 会場の時間の行き先（G.guide）へ向かう時に、次に通る扉。行き先の部屋に着いたら出さない */
  private guideDoor() {
    const g = G.guide;
    if (!g) return null;
    const st = G.state;
    if (!st) return null;
    const here = st.actors.hero.pos.room;
    if (here === g.to) return null;
    const r = routeFor(st, 'hero', here, g.to);
    if (!r || !r.length) return null;
    return ROOMS[here]?.doors.find((x) => x.to === r[0]) ?? null;
  }

  private clearRoom(): void {
    for (const o of this.roomObjects) o.destroy();
    this.roomObjects = [];
    this.hallGate = null;
    this.cellDoors = [];
    this.mealProps = [];
    this.toiletView = [];
    this.shelf = null;
    this.dropSneakFx();
    for (const m of this.marks) m.destroy();
    this.marks = [];
    this.plates = [];
    this.inspectMarks.clear();
    for (const fx of this.doorFx.values()) { this.tweens.killTweensOf(fx.img); fx.img.destroy(); }
    this.doorFx.clear();
    for (const k of this.roomTextures) if (this.textures.exists(k)) this.textures.remove(k);
    this.roomTextures = [];
    for (const v of this.actors.values()) {
      v.shadow.destroy(); v.sprite.destroy(); v.over?.destroy(); v.label.destroy(); v.plate?.destroy(); v.bubblePlate?.destroy(); v.bubbleImg?.destroy(); v.tail?.destroy(); v.bubble.destroy(); v.comp?.destroy(); v.ally?.destroy(); v.allyImg?.destroy(); v.foeImg?.destroy();
    }
    this.actors.clear();
  }

  private currentFlagsKey(room: RoomDef): string {
    const s = G.state!;
    const keys = new Set<string>();
    for (const p of room.props) { if (p.showIf) keys.add(p.showIf); if (p.hideIf) keys.add(p.hideIf); }
    for (const d of room.doors) if (d.lock) keys.add(d.lock);
    for (const i of room.inspects) { if (i.showIf) keys.add(i.showIf); if (i.hideIf) keys.add(i.hideIf); if (i.glowIf) keys.add(i.glowIf); if (i.markIf) keys.add(i.markIf); }
    for (const d of room.decals ?? []) if (d.showIf) keys.add(d.showIf);
    if (room.overlay) keys.add(room.overlay.flag);
    // 個室の名札（持ち主、空室、閉鎖中）が変わった時も描き直す
    const plates = room.doors.filter((d) => isPrivateRoom(d.to)).map((d) => { const p = plateOf(s, d.to)!; return `${p.owner ?? ''}/${p.away ?? ''}`; }).join(',');
    // 奈落棟の房：持ち主が変わった時も描き直す（格子の扉の開け閉めは描き直さず、updateCellDoors で動かす）
    if (isCellRoom(room.id)) refreshHomes(s);
    const cells = cellPlates(s, room.id).map((c) => c.owner ?? '').join(',');
    return [...keys].map((k) => (s.flags[k] ? 1 : 0)).join('') + (s.phase === 'night' ? 'n' : s.phase === 'curfew' ? 'c' : 'd') + plates + '|' + cells;
  }

  /** 建物改修の家具の絵のキー（後ろの絵、前の絵、扉の開閉） */
  private furnitureKeys(roomId: string): string[] {
    const f = furnitureOf(roomId);
    if (!f) return [];
    const gate = f.gate ? [f.gate.open.left, f.gate.open.right, f.gate.closed.left, f.gate.closed.right, f.gate.source.left, f.gate.source.right] : [];
    const shelf = f.shelf ? [f.shelf.passage, f.shelf.frame, f.shelf.moving, f.shelf.fore] : [];
    return [...f.props.flatMap((p) => [p.img, ...Object.values(p.meal ?? {}), ...Object.values(p.fridge ?? {}), p.fg?.img, p.door?.open, p.door?.closed, ...(p.door?.frames ?? []), ...(p.door?.shadow?.frames ?? [])]), ...gate, ...shelf].filter((x): x is string => !!x).map((x) => `asset:${x}`);
  }

  /**
   * 建物改修の家具を、背景の上に原寸の位置で置く（絵は加工しない）。
   * 分けた絵は、後ろの絵を家具の奥行き、前の絵をその少し手前に描く。座った人はその間に入る（furniture.ts の seatDepth）。
   * 房の扉は、開いているか閉じているかで絵を替える。
   */
  private addFurniture(roomId: string): void {
    const f = furnitureOf(roomId);
    if (!f) return;
    const need = [...new Set(this.furnitureKeys(roomId))].filter((k) => !this.textures.exists(k));
    if (need.length) { this.requestAssets(need); return; }
    const put = (key: string, p: FurnitureProp, depth: number) => {
      const img = this.add.image(p.x, p.y, `asset:${key}`).setOrigin(0).setDisplaySize(p.w, p.h).setDepth(depth);
      if (p.blend === 'add') img.setBlendMode(Phaser.BlendModes.ADD);
      if (p.pulse) this.tweens.add({ targets: img, alpha: 0.35, duration: 1100, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      this.roomObjects.push(img);
      return img;
    };
    for (const p of f.props) {
      if (p.door) {
        // 格子の扉：いまの状態の絵で置き、開け閉めが変わったら updateCellDoors が途中の角度を順に見せる
        const frames = p.door.frames ?? [p.door.closed, p.door.open];
        // 旗で開く扉（隠し通路）：旗が立つと部屋が描き直されるので、描き直す前に見えていた絵から送り直す
        if (this.flagDoorRoom !== roomId) { this.flagDoorIdx.clear(); this.flagDoorRoom = roomId; }
        const prev = p.door.flag ? this.flagDoorIdx.get(`${roomId}:${p.id}`) : undefined;
        const idx = prev ?? (this.gateOpen(roomId, p) ? frames.length - 1 : 0);
        const img = put(frames[idx], p, p.depth);
        const sh = p.door.shadow;
        const shadow = sh ? this.add.image(sh.x, sh.y, `asset:${sh.frames[idx]}`).setOrigin(0).setDisplaySize(sh.w, sh.h).setDepth(sh.depth) : undefined;
        if (shadow) this.roomObjects.push(shadow);
        this.cellDoors.push({ prop: p, img, shadow, idx, at: 0 });
        if (p.door.flag) this.flagDoorIdx.set(`${roomId}:${p.id}`, idx);
        continue;
      }
      // 前の絵に、机の縁と、こちらに背を向けて座る椅子（N 向き）が一緒に入っている家具（競技場の大机など）：
      // そのままだと、座った人が机の縁ごと前の絵に隠れる。前の絵を表示の時だけ上下に分け、上（机の縁）は人の後ろ、
      // 下（椅子の背もたれ）は人の前に描く。分ける高さは、その椅子の腰の位置から決める（絵は加工しない）
      const backSeats = p.fg && !p.layered ? f.seats.filter((q) => q.prop === p.id && q.facing === 'N' && q.hip[1] > p.y && q.hip[1] < p.y + p.h) : [];
      if (p.fg && backSeats.length) {
        const splitY = Math.min(...backSeats.map((q) => q.hip[1])) - FG_SPLIT_ABOVE_HIP;
        put(p.img, p, Math.min(p.depth, p.fg.depth - 4));
        const tex = this.textures.get(`asset:${p.fg.img}`).getSourceImage() as { width: number; height: number };
        const k = tex.height / p.h;
        const cut = Math.round((splitY - p.y) * k);
        put(p.fg.img, p, p.fg.depth - 3).setCrop(0, 0, tex.width, cut);
        put(p.fg.img, p, p.fg.depth).setCrop(0, cut, tex.width, tex.height - cut);
        continue;
      }
      if (p.meal || p.fridge) {
        // 食事の時間で絵を替える家具（リビングの食卓・配膳台）：いまの時刻の版で置き、updateMealArt が時刻に合わせて替える
        // 冷蔵庫も同じ仕組みで、開いている間・品切れの絵に替える
        const key = this.propArt(p);
        this.mealProps.push({ prop: p, img: put(key, p, p.fg ? Math.min(p.depth, p.fg.depth - 2) : p.depth), key });
      } else put(p.img, p, p.fg ? Math.min(p.depth, p.fg.depth - 2) : p.depth);
      if (p.fg) put(p.fg.img, p, p.fg.depth);
      // 背もたれの上の面は、座った人の手前（後ろの絵の下の部分を、前の絵と同じ奥行きでもう一度重ねる）
      const lip = p.fg ? BACK_TOP[p.img] : undefined;
      if (p.fg && lip) { const im = put(p.img, p, p.fg.depth - 0.01); im.setCrop(0, lip * (im.frame.height / p.h), im.frame.width, im.frame.height); }
    }
    // 受付係など、動かない係員（受付台の rear と foreground の間＝depth に立つ。待機の絵の正面 1 コマ。絵は加工しない）
    for (const st of f.staff ?? []) {
      // 奈落棟の看守は、消灯の点呼の後は詰所を離れる（奈落棟の脱獄の仮の決め、2026-12-21。story/escape.ts）
      if (st.id === 'guard' && G.state?.phase === 'curfew') continue;
      const folder = st.img.split('/')[1];
      const sit = st.pose === 'sit';
      const key = `${sit ? 'sit' : 'stand'}:${folder}`;
      if (!this.textures.exists(key)) continue;
      const img = this.add.image(st.feet[0], st.feet[1], key, DIR_ROW[SEAT_DIR[st.facing] ?? 'down'])
        .setOrigin(sit ? 0.5 : CHAR_FOOT.x / CHAR_W, (sit ? SIT_HIP_Y : CHAR_FOOT.y) / CHAR_H).setDisplaySize(CHAR_W * CHAR_SCALE, CHAR_H * CHAR_SCALE).setDepth(st.depth);
      this.roomObjects.push(img);
    }
    // ゲームホールの鉄格子の門：左右 2 枚の扉だけを描く（状態別の全体の絵とは同時に描かない。固定の枠は背景に描かれている）
    if (f.gate) {
      const g = f.gate;
      const mk = () => { const img = this.add.image(g.x, g.y, `asset:${g.open.left}`).setOrigin(0).setDisplaySize(g.w, g.h).setDepth(g.depth); this.roomObjects.push(img); return img; };
      this.hallGate = { left: mk(), right: mk(), step: -1 };
      this.updateHallGate();
    }
    // 書斎の隠し本棚（斜めの壁の直し v1、2026-12-02：奥の壁の左寄り）。納品 README の順：背景 → 通路 → 可動棚 → 左の壁の前景 → 固定枠。
    // 3 枚とも 1280×720 の画布で原点 (0,0)。可動棚は閉じた位置 (0,0) から開いた位置 (-220,0) へ横に動き、左の壁の前景の裏に隠れる。
    // 固定枠は足元 y=frameDepth の深さで人物と並べる（通路に入った人は枠の奥に見える）
    if (f.shelf) {
      const sh = f.shelf;
      const add = (key: string, depth: number, w = sh.w) => { const img = this.add.image(0, 0, `asset:${key}`).setOrigin(0).setDisplaySize(w, sh.h).setDepth(depth); this.roomObjects.push(img); return img; };
      add(sh.passage, 0.2);
      this.shelf = { img: add(sh.moving, 0.3), k: -1 };
      if (sh.fore) add(sh.fore, 0.4, sh.foreW ?? sh.w);
      add(sh.frame, sh.frameDepth ?? 0.45);
      this.updateShelf();
    }
  }

  /** 食事の時間で絵を替える家具（部屋を描き直すと空にする） */
  private mealProps: { prop: FurnitureProp; img: Phaser.GameObjects.Image; key: string }[] = [];

  private mealNow() { return G.state ? mealArt(clockMinutes(G.state), CLOCK) : null; }

  /** 食卓・配膳台の絵を、いまの時刻の食事の版に合わせる（朝食・夕食・食べ終わった皿・ふだん） */
  /** 時刻・状態で替わる家具の、いま置く絵 */
  private propArt(p: FurnitureProp): string {
    return p.fridge ? fridgeImage(p, this.fridgeState()) : mealImage(p, this.mealNow());
  }

  /** 冷蔵庫の状態：窓を開いている間は開いた絵、その日の在庫が全部無くなったら空の棚 */
  private fridgeState() {
    const f = G.state?.life?.fridge;
    const empty = !!f && f.day === G.state!.day && !Object.values(f.stock).some((n) => (n ?? 0) > 0);
    return { open: fridgeView.open, empty };
  }

  private updateMealArt(): void {
    if (!this.mealProps.length) return;
    for (const m of this.mealProps) {
      const key = this.propArt(m.prop);
      if (key === m.key || !this.textures.exists(`asset:${key}`)) continue;
      m.key = key;
      m.img.setTexture(`asset:${key}`).setDisplaySize(m.prop.w, m.prop.h);
    }
  }

  /** 隠し本棚の可動棚を、いまの開き具合の位置へ（マップの上の端より上は切って描かない） */
  private updateShelf(): void {
    const f = furnitureOf(this.roomId);
    const sh = this.shelf;
    if (!sh || !f?.shelf || !G.state) return;
    const k = studyShelfOpenness(G.state);
    if (k === sh.k) return;
    sh.k = k;
    const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
    const x = f.shelf.closed[0] + (f.shelf.open[0] - f.shelf.closed[0]) * e;
    const y = f.shelf.closed[1] + (f.shelf.open[1] - f.shelf.closed[1]) * e;
    sh.img.setPosition(x, y);
    const tex = this.textures.get(`asset:${f.shelf.moving}`).getSourceImage() as { width: number; height: number };
    const scale = tex.height / f.shelf.h;
    const cut = Math.max(0, Math.round(-y * scale));
    sh.img.setCrop(0, cut, tex.width, tex.height - cut);
  }

  /** 照明を消した背景（maps.ts の lightsOff）。null は消す絵の無い部屋 */
  private lightsOffImg: Phaser.GameObjects.Image | null = null;

  /** その部屋の照明を、いま消すか（受付室：受付が休止中の間） */
  private lightsOffNow(roomId: string): boolean {
    if (!G.state) return false;
    // 受付台を片付けている競技の間は、奥の扉へ通る部屋なので照明は点けたまま（world/furniture.ts）
    if (roomId === 'reception') return receptionCounterOn() && receptionStatus(G.state) === 'closed';
    return false;
  }

  /** 照明の点け消し：変わった時に 0.4 秒かけて消した背景を出し入れする */
  private updateLights(): void {
    const img = this.lightsOffImg;
    if (!img || !img.active) return;
    const want = this.lightsOffNow(this.roomId) ? 1 : 0;
    if (img.getData('want') === want) return;
    img.setData('want', want);
    this.tweens.killTweensOf(img);
    this.tweens.add({ targets: img, alpha: want, duration: 400, ease: 'Sine.easeInOut' });
  }

  private dropSneakFx(): void {
    const fx = this.sneakFx;
    if (!fx) return;
    fx.dark.destroy(); fx.g.destroy(); fx.bot.destroy(); fx.top.destroy();
    for (const n of fx.night) n.destroy();
    for (const l of fx.labels.values()) l.destroy();
    for (const n of fx.glows) n.destroy();
    const a = fx.art;
    for (const o of [...(a.cams ?? []), ...(a.stuns ?? []), a.alertBase, a.alertRing, a.listenRing, a.listenBase]) o?.destroy();
    for (const l of a.marks.values()) for (const o of l) o.destroy();
    this.sneakFx = null;
    for (const im of this.wallCamObjs) if (im.active) { im.setVisible(true); for (const o of (im.getData('led') as Phaser.GameObjects.Shape[]) ?? []) o.setVisible(true); }
  }

  /**
   * 停電の暗さ：主人公を中心にした大きな絵（真ん中が透けて、外ほど暗い）を1枚重ねる。懐中電灯は向きごとの絵（前へ光の帯）。
   * 1枚の絵を動かすだけなので、毎コマ描き直さない（電池と発熱）。
   */
  private updateDark(): void {
    const d = darkness();
    const hero = this.actors.get('hero');
    if (!d || d.room !== this.roomId || !hero) {
      if (this.darkFx) { this.darkFx.img.destroy(); this.darkFx = null; }
      return;
    }
    const dir = (G.state?.actors.hero?.pos.dir ?? 'down') as Dir;
    const key = d.light ? `fx:dark_${dir}` : 'fx:dark';
    if (!this.textures.exists(key)) {
      const N = 512;
      const c = this.textures.createCanvas(key, N, N)!;
      const ctx = c.getContext();
      // 外は暗いが真っ暗ではない（12-15 本人：探索しにくい程度）
      ctx.fillStyle = 'rgba(3,6,16,0.84)';
      ctx.fillRect(0, 0, N, N);
      ctx.globalCompositeOperation = 'destination-out';
      // 全体の絵は 6 倍に伸ばす（1 px ＝ 6 ワールド px）。主人公のまわりは半径約 2.2 マス
      const k = 6;
      const r0 = (TILE * 1.2) / k, r1 = (TILE * 2.6) / k;
      const gr = ctx.createRadialGradient(N / 2, N / 2, r0, N / 2, N / 2, r1);
      gr.addColorStop(0, 'rgba(0,0,0,1)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, N, N);
      if (d.light) {
        // 懐中電灯：向いている方へ約 6 マス、少し広がる光の帯（先ほど薄い）
        const ang = { right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 }[dir] ?? Math.PI / 2;
        const len = (TILE * 6.5) / k;
        const cg = ctx.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, len);
        cg.addColorStop(0, 'rgba(0,0,0,1)');
        cg.addColorStop(0.7, 'rgba(0,0,0,0.85)');
        cg.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.moveTo(N / 2, N / 2);
        ctx.arc(N / 2, N / 2, len, ang - 0.5, ang + 0.5);
        ctx.closePath();
        ctx.fill();
      }
      c.refresh();
    }
    if (this.darkFx && (this.darkFx.key !== key || this.darkFx.room !== this.roomId)) { this.darkFx.img.destroy(); this.darkFx = null; }
    if (!this.darkFx) {
      const img = this.add.image(0, 0, key).setDisplaySize(512 * 6, 512 * 6).setDepth(8390);
      this.darkFx = { img, key, room: this.roomId };
    }
    // 胸のあたり（足元より少し上）を中心に
    this.darkFx.img.setPosition(hero.sprite.x, hero.sprite.y - TILE * 0.6);
  }

  /**
   * 奈落棟の消灯後（12-21 本人「夕方と同じ明るさ」→夜らしく）：部屋全体を青黒く沈め、主人公のまわりだけ少し明るく残す。
   * 停電ほど暗くはしない（房の中・鉄格子・人の顔が見える程度。名札・吹き出し・案内はこの上に出る）。1 枚の絵を主人公に付いて動かすだけ
   */
  private updatePrisonNight(): void {
    const s = G.state;
    const hero = this.actors.get('hero');
    const on = !!s && !!hero && s.phase === 'curfew' && ROOMS[this.roomId]?.area === 'prison' && !darkness();
    if (!on) {
      if (this.prisonNightFx) { this.prisonNightFx.img.destroy(); this.prisonNightFx = null; }
      return;
    }
    const key = 'fx:prisonNight';
    if (!this.textures.exists(key)) {
      const N = 512;
      const c = this.textures.createCanvas(key, N, N)!;
      const ctx = c.getContext();
      ctx.fillStyle = 'rgba(4,8,24,0.58)';
      ctx.fillRect(0, 0, N, N);
      ctx.globalCompositeOperation = 'destination-out';
      // 絵は 12 倍に伸ばす（部屋の端にいても部屋全体を覆う）。主人公のまわり半径約 3.5 マスは少し明るい
      const k = 12;
      const gr = ctx.createRadialGradient(N / 2, N / 2, (TILE * 1.2) / k, N / 2, N / 2, (TILE * 3.6) / k);
      gr.addColorStop(0, 'rgba(0,0,0,0.55)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, N, N);
      c.refresh();
    }
    if (this.prisonNightFx && (this.prisonNightFx.room !== this.roomId || !this.prisonNightFx.img.active)) { this.prisonNightFx.img.destroy(); this.prisonNightFx = null; }
    if (!this.prisonNightFx) {
      const img = this.add.image(0, 0, key).setDisplaySize(512 * 12, 512 * 12).setDepth(8390);
      this.prisonNightFx = { img, room: this.roomId };
    }
    this.prisonNightFx.img.setPosition(hero!.sprite.x, hero!.sprite.y - TILE * 0.6);
  }

  /** 確認用：夜の抜け出しの絵が出ているか */
  sneakFxOn(): boolean { return !!this.sneakFx; }
  /** 確認用：固定カメラの向き（度）・止まっている残り・見つかりかけの度合い。spot は、いまどれかのカメラに映る床のマス */
  sneakProbe(): { cams: { a: number; stun: number; alert: number }[]; meter: number; stun: number; spot: { x: number; y: number } | null } | null {
    const s = G.state;
    const st = s ? sneakOf(s) : undefined;
    if (!s || !st) return null;
    const grid = collisionOf(s, SNEAK.room);
    let spot: { x: number; y: number } | null = null;
    // 映る床のうち、カメラから 3〜5 マスの所（近すぎず、遠すぎない）
    for (let i = 0; i < SNEAK_CAMS.length && !spot; i++) {
      const c = SNEAK_CAMS[i];
      for (const d of [4, 3, 5]) {
        const r = (st.cams[i].a * Math.PI) / 180;
        const p = { x: Math.round(c.x + Math.cos(r) * d), y: Math.round(c.y + Math.sin(r) * d) };
        if (grid[p.y]?.[p.x] === false && camSees(st, i, grid, p)) { spot = p; break; }
      }
    }
    return { cams: st.cams.map((c) => ({ a: c.a, stun: c.stun, alert: c.alert })), meter: st.meter, stun: Math.max(0, ...st.cams.map((c) => c.stun)), spot };
  }

  /**
   * 夜の抜け出し（core/sneak.ts）：リビングを暗くして、見回りロボットとカメラの光、行き先の印、見つかりかけの印を描く。
   * 絵は図形で描く（素材が届いたら差し替える）。カメラの光は家具・壁で切れる（陰に入れば映らないのが見て分かるように）。
   */
  private updateSneak(): void {
    const s = G.state;
    const st = s ? sneakOf(s) : undefined;
    const side = !!st && SNEAK_SIDE.includes(this.roomId);
    if (!s || !st || (this.roomId !== SNEAK.room && !side)) { this.dropSneakFx(); return; }
    if (this.sneakFx && this.sneakFx.room !== this.roomId) this.dropSneakFx();
    const room = ROOMS[this.roomId];
    const W = room.w * TILE, H = room.ph ?? room.h * TILE;
    const res = Math.max(1, Math.ceil(this.view.zoom * 2) / 2);
    if (!this.sneakFx) {
      const dark = this.add.rectangle(-W, -H, W * 3, H * 3, 0x030614, side ? 0.72 : 0.7).setOrigin(0).setDepth(8400);
      // ロボット本体は人と同じく足元の順で重ねる（ソファの後ろを通る時は、ソファに隠れる）
      const bot = this.add.graphics();
      const g = this.add.graphics().setDepth(8410);
      const top = this.add.graphics().setDepth(8420);
      this.sneakFx = { dark, night: [], g, bot, top, labels: new Map(), glows: [], room: this.roomId, art: { marks: new Map(), arc: {} } };
      this.requestAssets(Object.values(SNEAK_ART).map((k) => `asset:${k}`));
      if (side) {
        // リビングの下の部屋：起きている人の手元の灯り（絵が届くまでは、図形のぼかした光）
        const key = 'fx:nightGlow';
        if (!this.textures.exists(key)) {
          const c = this.textures.createCanvas(key, 256, 256)!;
          const ctx = c.getContext();
          const gr = ctx.createRadialGradient(128, 128, 0, 128, 128, 128);
          gr.addColorStop(0, 'rgba(255,214,150,0.85)'); gr.addColorStop(0.45, 'rgba(255,190,120,0.35)'); gr.addColorStop(1, 'rgba(255,170,100,0)');
          ctx.fillStyle = gr; ctx.fillRect(0, 0, 256, 256); c.refresh();
        }
        for (const n of nightPeople(st.plan)) {
          if (s.actors[n]?.pos.room !== this.roomId) continue;
          this.sneakFx.glows.push(this.add.image(0, 0, key).setName(n).setDisplaySize(TILE * 7, TILE * 7).setDepth(8401).setBlendMode(Phaser.BlendModes.ADD));
        }
      }
    }
    // 部屋の夜の絵（灯りの層）が出たら、人の灯りは足元の小さな光のたまり（UI 1203_6 の sneak_meet_glow）に替える。
    // 部屋の絵が無い間は、胸のあたりに大きなぼかした光（部屋が一様に暗いので、人の居場所を光で見せる）
    const meetKey = `asset:${SNEAK_ART.meetGlow}`;
    const fxg = this.sneakFx;
    if (side && fxg.night.length && this.textures.exists(meetKey) && fxg.glows.some((gl) => gl.texture.key !== meetKey)) {
      const ids = fxg.glows.map((gl) => gl.name);
      for (const gl of fxg.glows) gl.destroy();
      fxg.glows = ids.map((n) => this.add.image(0, 0, meetKey).setName(n).setDisplaySize(TILE * 1.9, TILE * 0.95).setDepth(8401).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.85));
    }
    for (const gl of fxg.glows) {
      const v = this.actors.get(gl.name as CharId);
      if (!v) continue;
      // 座っている人は椅子の上（腰）なので、足元の光は少し下へ
      // 足元の光は人の絵の下（人の絵を照らさず、床と椅子だけを温める）
      if (gl.texture.key === meetKey) gl.setPosition(v.sprite.x, v.sprite.y + (s.actors[gl.name as CharId]?.seat ? 34 : -4)).setDepth(v.sprite.depth - 0.5);
      else gl.setPosition(v.sprite.x, v.sprite.y - CHAR_H * CHAR_SCALE * 0.45);
    }
    const label = (id: string, text: string, x: number, y: number, on: boolean) => {
      const fx = this.sneakFx!;
      let l = fx.labels.get(id);
      if (!l && on) {
        l = this.add.text(x, y, shownText(text), { fontFamily: '"Noto Sans JP", "Hiragino Sans", sans-serif', fontSize: '18px', color: '#ffe9a8', stroke: '#0a0f24', strokeThickness: 4 }).setOrigin(0.5, 1).setDepth(8600).setResolution(res);
        fx.labels.set(id, l);
      }
      l?.setVisible(on);
    };
    // 夜の影（乗算）と灯り（加算）の絵（部屋の左上 (0,0) に原寸で重ねる。リビングは建物②の納品 2026-12-02、下の 4 部屋は 1203_6）。届くまでは一様に暗くする
    const fx0 = this.sneakFx;
    if (!fx0.night.length && room.night) {
      const keys = [`asset:${room.night.shade}`, `asset:${room.night.glow}`];
      if (keys.every((k) => this.textures.exists(k))) {
        fx0.night = [
          this.add.image(0, 0, keys[0]).setOrigin(0).setDisplaySize(W, H).setDepth(8400).setBlendMode(Phaser.BlendModes.MULTIPLY),
          this.add.image(0, 0, keys[1]).setOrigin(0).setDisplaySize(W, H).setDepth(8401).setBlendMode(Phaser.BlendModes.ADD),
        ];
        fx0.dark.setVisible(false);
      } else this.requestAssets(keys);
    }
    if (side) { this.sneakFx.g.clear(); this.sneakFx.top.clear(); this.sneakFx.bot.clear(); return; }
    // 壁のカメラは、首を振る絵（下で描く）に替える
    for (const im of this.wallCamObjs) if (im.visible) { im.setVisible(false); for (const o of (im.getData('led') as Phaser.GameObjects.Shape[]) ?? []) o.setVisible(false); }
    const { g, bot, top } = this.sneakFx;
    g.clear(); bot.clear(); top.clear();
    const now = this.time.now;
    const cx = (x: number) => (x + 0.5) * TILE, cy = (y: number) => (y + 0.7) * TILE;
    const grid = collisionOf(s, this.roomId);
    // 行き先の印（まだ済ませていない所だけ。ゆっくり明滅する輪）：冷蔵庫、書斎の入口の話し声、明かりのついた部屋の入口
    const marks: { id: string; text: string; x: number; y: number; warm?: boolean }[] = [];
    if (!st.found.includes('fridge')) marks.push({ id: 'fridge', text: t('late.goal.fridge'), ...SNEAK_GOALS.fridge.mark });
    if (st.plan?.study && !st.found.includes('study')) marks.push({ id: 'study', text: t('late.goal.study'), ...SNEAK_GOALS.study.mark });
    const doorOf: Record<string, string> = { talk_room: 'to_talk', game_room: 'to_game', entrance_side: 'stairs' };
    for (const r of NIGHT_ROOMS) {
      if (!st.plan?.rooms[r] || st.found.includes(r)) continue;
      const d = room.doors.find((x) => x.id === doorOf[r]);
      if (!d) continue;
      const t0 = d.tiles[0], t1 = d.tiles[d.tiles.length - 1];
      marks.push({ id: r, text: t('late.goal.lit'), x: (t0.x + t1.x) / 2, y: t0.y - 0.4, warm: true });
    }
    const shown = new Set(marks.map((m) => m.id));
    for (const id of this.sneakFx.labels.keys()) if (!shown.has(id)) label(id, '', 0, 0, false);
    const art = this.sneakFx.art;
    const has = (k: keyof typeof SNEAK_ART) => this.textures.exists(`asset:${SNEAK_ART[k]}`);
    for (const [id, l] of art.marks) if (!shown.has(id)) { for (const o of l) o.destroy(); art.marks.delete(id); }
    marks.forEach((m, i) => {
      label(m.id, m.text, cx(m.x), cy(m.y) - 34, true);
      // 輪は 2 秒で 1 往復の明滅（UI order9 の motion.md）
      const k = 0.5 + 0.5 * Math.sin(now / 318 + i);
      const col = m.warm ? 0xffc070 : 0xffe08a;
      if (has('ring')) {
        // 行き先の輪（床に置く金の輪）と、輪の中の絵（冷蔵庫＝夜食、書斎＝話し声。明かりの部屋の絵は UI 1203_6 で依頼中）
        let l = art.marks.get(m.id);
        const icon = m.id === 'fridge' ? 'snack' : m.id === 'study' ? 'voice' : m.warm ? 'light' : null;
        if (!l || (icon && l.length < 2 && has(icon))) {
          for (const o of l ?? []) o.destroy();
          l = [this.add.image(0, 0, `asset:${SNEAK_ART.ring}`).setDisplaySize(64, 64).setDepth(8410)];
          if (m.warm) l[0].setTint(0xffc890);
          if (icon && has(icon)) l.push(this.add.image(0, 0, `asset:${SNEAK_ART[icon]}`).setDisplaySize(30, 30).setDepth(8411));
          art.marks.set(m.id, l);
        }
        l[0].setPosition(cx(m.x), cy(m.y)).setAlpha(0.55 + 0.45 * k).setScale((64 / 112) * (0.94 + 0.08 * k));
        l[1]?.setPosition(cx(m.x), cy(m.y) - 3).setAlpha(0.8 + 0.2 * k);
        return;
      }
      g.lineStyle(4, col, 0.55 + 0.4 * k);
      g.strokeCircle(cx(m.x), cy(m.y), 20 + 6 * k);
      g.fillStyle(col, 0.18 + 0.12 * k);
      g.fillCircle(cx(m.x), cy(m.y), 18);
    });
    // 固定カメラ（2026-12-10 本人：見回りロボットをやめてカメラに一本化）。首振りの範囲（クロエ・ユリアが一緒の時だけ床に出る）
    const showReach = !!(st.buddy && sneakBuddyLines(st.buddy)?.safe);
    const px = (p: { x: number; y: number }) => new Phaser.Math.Vector2(cx(p.x), cy(p.y));
    const seeing = st.meter > 0.02 ? st.by ?? -1 : -1;
    SNEAK_CAMS.forEach((c, i) => {
      const cs = st.cams[i];
      if (!cs) return;
      const stunned = cs.stun > 0;
      const lens = { x: c.px, y: c.py + 14 };
      const artMount = camArtFor(c.mount, cs.a);
      if (this.textures.exists(`asset:props/camera/cam_${artMount}_off`)) { lens.x = c.px + CAM_ART[artMount].lens[0]; lens.y = c.py + CAM_MOUNT_DY + CAM_ART[artMount].lens[1]; }
      if (showReach) {
        const reach = camFan(grid, c, c.a0, 36, c.sweep + SNEAK.half);
        g.lineStyle(2, 0x8fd8ff, 0.45);
        g.strokePoints([px(c), ...reach.map(px)], true);
        g.fillStyle(0x8fd8ff, 0.06);
        g.fillPoints([px(c), ...reach.map(px)], true);
      }
      // カメラの光：扇形を細かい線に分けて家具・壁で切る。近いほど明るい 3 段（絵を使わず図形で。マスクを 5 枚使うと重いため）
      if (!stunned) {
        const hot = i === seeing ? Math.min(1, st.meter * 1.3) : 0;
        const col = cs.alert > 0 || hot > 0 ? Phaser.Display.Color.GetColor(255, Math.round(200 - 150 * hot), Math.round(140 - 110 * hot)) : 0xfff0b8;
        const fan = camFan(grid, c, cs.a);
        const base = px(c);
        for (const [k, a] of [[1, 0.1], [0.68, 0.09], [0.38, 0.1]] as const) {
          const pts = [base, ...fan.map((f) => {
            const d = Math.hypot(f.x - c.x, f.y - c.y), lim = c.range * k;
            const r = d > lim ? lim / d : 1;
            return px({ x: c.x + (f.x - c.x) * r, y: c.y + (f.y - c.y) * r });
          })];
          g.fillStyle(col, a + 0.12 * hot);
          g.fillPoints(pts, true);
        }
        g.lineStyle(2, col, 0.32 + 0.3 * hot);
        g.strokePoints([base, ...fan.map(px)], true);
        // 壁の上のレンズから床へ落ちる、うすい光の筋
        const l0 = px(fan[0]), l1 = px(fan[fan.length - 1]);
        g.fillStyle(col, 0.07 + 0.06 * hot);
        g.fillTriangle(lens.x, lens.y, (l0.x + base.x) / 2, (l0.y + base.y) / 2, (l1.x + base.x) / 2, (l1.y + base.y) / 2);
      }
      // カメラ本体：正式の絵（建物② 固定カメラ 1210 v1）。奥の壁のカメラは首の向きに近い絵（左下・下・右下）に切り替える。
      // ランプは状態で色が変わるので、消灯の絵の上に下で描く。絵が無い時は図形（壁の金具＋黒紺の筒＋金の帯＋レンズ）
      const key = `asset:props/camera/cam_${artMount}_off`;
      let lampAt: [number, number] | null = null;
      if (this.textures.exists(key)) {
        const my = c.py + CAM_MOUNT_DY;
        art.cams ??= [];
        art.cams[i] ??= this.add.image(0, 0, key).setOrigin(0.5, 0.25).setDepth(8406);
        art.cams[i].setTexture(key).setOrigin(0.5, camOriginY(artMount)).setPosition(c.px, my).setVisible(true);
        const A = CAM_ART[artMount];
        lampAt = [c.px + A.lamp[0], my + A.lamp[1]];
      } else {
        const rad = (cs.a * Math.PI) / 180;
        // 奥の壁のカメラは下を向いて見えるので、筒の向きは横の成分だけ傾ける
        const side = c.mount.startsWith('side');
        const dx = side ? Math.cos(rad) : Math.cos(rad) * 0.7, dy = side ? Math.sin(rad) * 0.5 + 0.25 : 0.75;
        const n = Math.hypot(dx, dy) || 1;
        const ux = dx / n, uy = dy / n;
        const bx = c.px, by = c.py;
        top.fillStyle(0x111522, 0.95);
        top.fillRect(bx - 4, by - 18, 8, 14);
        top.fillStyle(0xb8964e, 1);
        top.fillRect(bx - 9, by - 22, 18, 5);
        const fx = bx + ux * 16, fy = by + uy * 16;
        top.lineStyle(17, 0x1b2238, 1);
        top.lineBetween(bx - ux * 6, by - uy * 6, fx, fy);
        top.lineStyle(3, 0xc9a659, 1);
        top.lineBetween(bx + ux * 2 - uy * 8.5, by + uy * 2 + ux * 8.5, bx + ux * 2 + uy * 8.5, by + uy * 2 - ux * 8.5);
        top.fillStyle(0x05070d, 1);
        top.fillCircle(fx, fy, 7);
        top.fillStyle(0x6f8cc8, 0.7);
        top.fillCircle(fx - 2, fy - 2, 2.2);
        lens.x = fx; lens.y = fy;
      }
      // 灯り：赤のゆっくりした点滅＝録画中、黄の点滅＝こちらを探している、赤く強く＝映っている、桃色の点滅＝止まっている
      const led = stunned ? (Math.floor(now / 160) % 2 ? 0xff7ad0 : 0x70304f) : cs.alert > 0 ? (Math.floor(now / 120) % 2 ? 0xffd84a : 0x806a20) : i === seeing ? 0xff4038 : Math.floor(now / 700) % 2 ? 0xff5a4a : 0x6a2420;
      const [lx, ly] = lampAt ?? [c.px + (c.mount === 'side_r' ? -14 : c.mount === 'side_l' ? 14 : 12), c.py - 12];
      top.fillStyle(led, 0.35);
      top.fillCircle(lx, ly, lampAt ? 6 : 8);
      top.fillStyle(led, 1);
      top.fillCircle(lx, ly, lampAt ? 2.5 : 3.5);
      // 足止め中（ロザリーのポーズに見とれている）：カメラの横に桃色のハートとキラキラ
      art.stuns ??= [];
      if (stunned && has('stun')) {
        art.stuns[i] ??= this.add.image(0, 0, `asset:${SNEAK_ART.stun}`).setDisplaySize(64, 48).setDepth(8420);
        art.stuns[i].setVisible(true).setPosition(c.px, c.py + 46 - 3 * Math.sin(now / 200)).setAlpha(Math.floor(now / 240) % 2 ? 1 : 0.7);
      } else art.stuns[i]?.setVisible(false);
    });
    // 見つかりかけの印（主人公の頭の上。輪が一周すると見つかる）
    const hv = this.actors.get('hero');
    // 書斎の入口で聞き取っている間（緑の輪が一周すると聞き取れる）
    const listen = st.plan?.listen ?? 0;
    const listenOn = !!hv && listen > 0 && st.meter <= 0.02;
    const alertOn = !!hv && st.meter > 0.02;
    const ringArt = has('alertRing');
    if (hv && listenOn) {
      const hx = hv.sprite.x, hy = hv.sprite.y - CHAR_H * CHAR_SCALE - 26;
      const p = Math.min(1, listen / NIGHT.listenMs);
      if (has('listenBase') && has('listenRing')) {
        // 正式の印（耳の地＋緑の輪が上から時計回りに伸びる）
        art.listenBase ??= this.add.image(0, 0, `asset:${SNEAK_ART.listenBase}`).setDisplaySize(44, 44).setDepth(8420);
        art.listenRing ??= this.add.image(0, 0, this.sneakArc('fx:listenArcB', 0, SNEAK_ART.listenRing, null)).setDisplaySize(44, 44).setDepth(8421);
        this.sneakArc('fx:listenArcB', p, SNEAK_ART.listenRing, null);
        art.listenBase.setVisible(true).setPosition(hx, hy);
        art.listenRing.setVisible(true).setPosition(hx, hy);
      } else {
        top.fillStyle(0x0a0f24, 0.85);
        top.fillCircle(hx, hy, 19);
        top.lineStyle(1.5, 0xd8b45a, 1);
        top.strokeCircle(hx, hy, 19);
        if (ringArt) {
          art.listenRing ??= this.add.image(0, 0, this.sneakArc('fx:listenArc', 0, SNEAK_ART.alertRing, '#7dff9e')).setDisplaySize(40, 40).setDepth(8421);
          this.sneakArc('fx:listenArc', p, SNEAK_ART.alertRing, '#7dff9e');
          art.listenRing.setVisible(true).setPosition(hx, hy);
        } else {
          top.lineStyle(5, 0x7dff9e, 1);
          top.beginPath();
          top.arc(hx, hy, 13, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p, false);
          top.strokePath();
        }
        top.lineStyle(2, 0xffffff, 0.9);
        for (const rr of [5, 9]) { top.beginPath(); top.arc(hx - 4, hy, rr, -0.7, 0.7, false); top.strokePath(); }
      }
    } else { art.listenRing?.setVisible(false); art.listenBase?.setVisible(false); }
    // 見つかりかけの印（主人公の頭の上。赤い輪が上から時計回りに一周すると見つかる）
    if (hv && alertOn) {
      const hx = hv.sprite.x, hy = hv.sprite.y - CHAR_H * CHAR_SCALE - 26;
      if (has('alertBase') && ringArt) {
        art.alertBase ??= this.add.image(0, 0, `asset:${SNEAK_ART.alertBase}`).setDisplaySize(40, 40).setDepth(8420);
        art.alertRing ??= this.add.image(0, 0, this.sneakArc('fx:alertArc', 0, SNEAK_ART.alertRing, null)).setDisplaySize(40, 40).setDepth(8421);
        this.sneakArc('fx:alertArc', Math.min(1, st.meter), SNEAK_ART.alertRing, null);
        art.alertBase.setVisible(true).setPosition(hx, hy);
        art.alertRing.setVisible(true).setPosition(hx, hy);
      } else {
        top.fillStyle(0x0a0f24, 0.85);
        top.fillCircle(hx, hy, 17);
        top.lineStyle(5, 0xff4038, 1);
        top.beginPath();
        top.arc(hx, hy, 13, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, st.meter), false);
        top.strokePath();
        top.fillStyle(0xffffff, 1);
        top.fillRect(hx - 2, hy - 8, 4, 10);
        top.fillRect(hx - 2, hy + 4, 4, 4);
      }
    } else { art.alertBase?.setVisible(false); art.alertRing?.setVisible(false); }
  }

  /**
   * 頭の上の輪（UI order9 の sneak_alert_ring）を、上から時計回りに p だけ見せた絵を作る（80×80 の小さな画布を描き直す）。
   * color を渡すと輪の色を塗り替える（聞き取りの緑）。返り値はテクスチャのキー
   */
  private sneakArc(key: string, p: number, ring: string, color: string | null): string {
    const fx = this.sneakFx;
    const q = Math.round(p * 120) / 120;
    if (fx && fx.art.arc[key] === q && this.textures.exists(key)) return key;
    const src = this.textures.get(`asset:${ring}`).getSourceImage() as HTMLImageElement;
    const n = src.width || 80;
    const tex = (this.textures.exists(key) ? this.textures.get(key) : this.textures.createCanvas(key, n, n)) as Phaser.Textures.CanvasTexture;
    const ctx = tex.getContext();
    ctx.clearRect(0, 0, n, n);
    if (q > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(n / 2, n / 2);
      ctx.arc(n / 2, n / 2, n * 0.53, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * q, false);
      ctx.closePath();
      ctx.clip();
      ctx.drawImage(src, 0, 0, n, n);
      if (color) { ctx.globalCompositeOperation = 'source-in'; ctx.fillStyle = color; ctx.fillRect(0, 0, n, n); }
      ctx.restore();
    }
    tex.refresh();
    if (fx) fx.art.arc[key] = q;
    return key;
  }

  /** 見つかった瞬間：画面の縁に赤いにじみを一瞬出す（UI order9 の sneak_caught_vignette） */
  sneakCaught(): void {
    const key = `asset:${SNEAK_ART.vignette}`;
    if (!this.textures.exists(key)) { this.cameras.main.flash(260, 200, 30, 30); return; }
    const v = this.cameras.main.worldView;
    const img = this.add.image(v.centerX, v.centerY, key).setDisplaySize(v.width, v.height).setDepth(9500).setAlpha(0);
    this.tweens.add({ targets: img, alpha: 1, duration: 120, yoyo: true, hold: 420, onComplete: () => img.destroy() });
  }

  /** 受付室の表示：営業中／対応中／休止中（world/reception.ts の receptionStatus と同じ） */
  private updateReceptionView(): void {
    const v = this.receptionView;
    if (!v || !G.state) return;
    const st = receptionStatus(G.state);
    // 競技の会場の時間は「管理人の窓口」（core/desk.ts）
    const desk = deskSessionOn();
    const key = `${st}${desk ? ':desk' : ''}`;
    if (key === v.last) return;
    v.last = key;
    v.status.setText(t(`rcp.status.${st}`)).setColor(st === 'open' ? '#9fe0b0' : st === 'busy' ? '#f1d88a' : '#8f96ad');
    v.screen.setText(t(desk ? 'rcp.screen.desk' : `rcp.screen.${st}`)).setColor(st === 'closed' ? '#6f7fa8' : '#cfe2ff');
    // 画面の枠（建物 1203_2 で 360px に狭まった）からはみ出さないよう、長い文は縮める
    v.screen.setScale(1);
    if (v.screen.width > v.maxW) v.screen.setScale(v.maxW / v.screen.width);
  }

  /** 格子の扉の 1 コマの時間（ms）。7 枚（0〜90 度）で約 0.5 秒 */
  private static readonly CELL_DOOR_MS = 80;

  /** 房の格子の扉：開け閉めが変わったら、途中の角度の絵を 1 コマずつ送る（当たり判定は world/cells.ts の gateOpen のとおりで、絵だけが遅れて追う） */
  private updateCellDoors(): void {
    if (!this.cellDoors.length || !G.state) return;
    const now = this.time.now;
    for (const d of this.cellDoors) {
      const door = d.prop.door!;
      const frames = door.frames ?? [door.closed, door.open];
      const want = this.gateOpen(this.roomId, d.prop) ? frames.length - 1 : 0;
      // 隠し通路の石板（5 枚）は納品の animation_ms 900 に合わせてゆっくり送る
      if (want === d.idx || now - d.at < (door.flag ? 225 : FieldScene.CELL_DOOR_MS)) continue;
      d.idx += want > d.idx ? 1 : -1;
      d.at = now;
      if (door.flag) this.flagDoorIdx.set(`${this.roomId}:${d.prop.id}`, d.idx);
      d.img.setTexture(`asset:${frames[d.idx]}`).setDisplaySize(d.prop.w, d.prop.h);
      const sh = door.shadow;
      if (d.shadow && sh) d.shadow.setTexture(`asset:${sh.frames[d.idx]}`).setDisplaySize(sh.w, sh.h);
    }
  }

  /** 開き具合の段階（0 = 閉じた絵、GATE_STEPS = 開いた絵。途中は原画を納品の行列で傾けた絵） */
  private static readonly GATE_STEPS = 8;

  /** 鉄格子の扉の絵を、いまの開き具合に合わせる */
  private updateHallGate(): void {
    const f = furnitureOf(this.roomId);
    const hg = this.hallGate;
    if (!hg || !f?.gate || !G.state) return;
    const g = f.gate;
    const n = FieldScene.GATE_STEPS;
    const step = Math.round(hallGateOpenness(G.state) * n);
    if (step === hg.step) return;
    hg.step = step;
    for (const side of ['left', 'right'] as const) {
      let key: string;
      if (step === n) key = `asset:${g.open[side]}`;
      else if (step === 0) key = `asset:${g.closed[side]}`;
      else {
        key = `hallgate:${side}:${step}`;
        if (!this.textures.exists(key)) {
          const tex = this.textures.createCanvas(key, g.w, g.h);
          const src = this.textures.get(`asset:${g.source[side]}`).getSourceImage() as CanvasImageSource;
          if (tex && src) {
            const ctx = tex.getContext();
            ctx.setTransform(...leafMatrix(side, (g.openDeg * step) / n));
            ctx.drawImage(src, 0, 0, g.source.w, g.source.h);
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            tex.refresh();
          }
        }
      }
      hg[side].setTexture(key).setDisplaySize(g.w, g.h);
    }
  }

  /** 房の扉が開いているか（房の持ち主の出入りに合わせる。決まりは world/cells.ts） */
  private gateOpen(roomId: string, p: FurnitureProp): boolean {
    // 出入口の扉（リビング v3）：人が通って明かりが出ている間だけ開く（updateDoors の doorFx）
    if (p.door?.pass) { const fx = this.doorFx.get(p.door.pass); return !!fx && !fx.closing; }
    if (p.door?.flag) return !!G.state!.flags[p.door.flag];
    const cell = p.door?.cell ?? p.cell;
    return cell ? gateOpen(G.state!, roomId, cell) : p.door?.initial === 'open';
  }

  /** 部屋を描画し直す */
  /** スクリーンの範囲いっぱいに、いつもの画面（ロゴ）を貼る。絵がまだ無ければ null（文字のまま） */
  private addScreenIdle(roomId: string, b: { x: number; y: number; w: number; h: number }, depth: number): Phaser.GameObjects.Image | null {
    const art = screenIdleArt(roomId);
    const key = art ? `asset:${art}` : '';
    if (!art || !this.textures.exists(key)) return null;
    const img = this.add.image(b.x, b.y, key).setOrigin(0).setDisplaySize(b.w, b.h).setDepth(depth);
    this.marks.push(img);
    return img;
  }

  buildRoom(): void {
    const s = G.state;
    if (!s) return;
    const room = ROOMS[shownRoom()];
    // 部屋の絵（背景・家具・扉など）が全部そろうまで組み立てない。そろったら requestAssets の終わりで、ここへ戻って一度に組み立てる
    const need = this.loadRoom(room.id);
    if (need.length) {
      const same = this.roomId === room.id && !this.blank;
      this.pendingRoom = room.id;
      this.flagsKey = this.currentFlagsKey(room);
      // 同じ部屋の描き直し（重ねる絵が増えた時など）：そろうまで今の絵のまま見せておく
      if (same) return;
      this.clearRoom();
      this.roomId = room.id;
      this.blank = true;
      this.screenBoard = null;
      this.monitorText = null;
      this.screenIdle = null;
      this.receptionView = null;
      this.cameras.main.setBackgroundColor('#05060c');
      return;
    }
    this.pendingRoom = '';
    this.blank = false;
    this.clearRoom();
    this.roomId = room.id;
    this.flagsKey = this.currentFlagsKey(room);
    // 背景の原寸（会議室・受付室の 1280×720 は px、談話室・書斎は ph）。絵は原寸で描く
    const W = room.px?.[0] ?? room.w * TILE;
    const H = room.px?.[1] ?? room.ph ?? room.h * TILE;
    const formal = assetFile(room.image);
    const bgKey = `room:${room.id}`;
    if (formal) {
      // 正式背景（家具込みの一枚絵）。画像は加工せず等倍の縦横比で表示し、衝突・扉・調査地点はデータ側で持つ
      const key = `asset:${room.image}`;
      const ovKey = room.overlay && s.flags[room.overlay.flag] ? `asset:${room.overlay.image}` : null;
      const need = [key, ovKey, room.lightsOff ? `asset:${room.lightsOff}` : null].filter((k): k is string => !!k && !this.textures.exists(k));
      if (need.length) {
        this.requestAssets(need);
        this.cameras.main.setBackgroundColor('#05060c');
      }
      if (this.textures.exists(key)) {
        this.roomObjects.push(this.add.image(0, 0, key).setOrigin(0).setDisplaySize(W, H).setDepth(0));
        // 画面より狭い部屋は、横幅いっぱいに寄せて壁の外を見せない（maps.ts の closeUp）。寄せない狭い部屋（サバイバルの小部屋）だけ、
        // 絵の外が真っ黒な帯になる（2026-12-01 本人の指摘「マップの外の黒い領域が見える」）ので、背景の左右の端の列を外へ引き伸ばし、
        // 外へ行くほど暗く落とした帯を敷く（壁が暗がりへ続いて見える。絵そのものは加工しない）
        if (!room.closeUp) this.addEdgeFade(room.id, key, W, H);
        // 照明を消した背景：背景のすぐ上に重ね、消している間だけ見せる（updateLights）
        this.lightsOffImg = null;
        if (room.lightsOff && this.textures.exists(`asset:${room.lightsOff}`)) {
          this.lightsOffImg = this.add.image(0, 0, `asset:${room.lightsOff}`).setOrigin(0).setDisplaySize(W, H).setDepth(0.05).setAlpha(this.lightsOffNow(room.id) ? 1 : 0);
          this.roomObjects.push(this.lightsOffImg);
        }
        if (ovKey && this.textures.exists(ovKey)) this.roomObjects.push(this.add.image(0, 0, ovKey).setOrigin(0).setDisplaySize(W, H).setDepth(0.6));
        // 前景：手前の梁・柱など、人物がその奥へ入る所を、同じ背景の同じ位置から切り出して人物の上に重ねる（maps.ts の fore）。
        // 絵は加工せず、ずれなく重ねるので、人がいない時の見た目は背景だけの時と同じ
        const src = this.textures.get(key).getSourceImage() as { width: number; height: number };
        const sx = src.width / W;
        const sy = src.height / H;
        for (const f of room.fore ?? []) {
          const [x0, y0, x1, y1] = f.rect;
          this.roomObjects.push(this.add.image(0, 0, key).setOrigin(0).setDisplaySize(W, H)
            .setCrop(x0 * sx, y0 * sy, (x1 - x0) * sx, (y1 - y0) * sy).setDepth(f.depth));
        }
        this.addFurniture(room.id);
        this.addDecals(room);
        this.addWallCams(room);
        this.addToiletView(room);
      }
    } else {
      this.textures.addCanvas(bgKey, drawRoom(room, TILE * TEX, s.flags));
      this.roomTextures.push(bgKey);
      this.roomObjects.push(this.add.image(0, 0, bgKey).setOrigin(0).setDisplaySize(W, H).setDepth(0));
      for (const p of room.props) {
        if (!propVisible(p, s.flags)) continue;
        const def = PROPS[p.type];
        if (!def) continue;
        const img = this.add.image(p.x * TILE, p.y * TILE, this.propTexture(p.type)).setOrigin(0).setDisplaySize(def.w * TILE, def.h * TILE);
        const flat = p.type === 'emblem_floor' || p.type === 'carpet';
        img.setDepth(flat ? 0.5 : def.wall ? 1 : def.ceiling ? 8500 : (p.y + def.h) * TILE - 4);
        if (def.ceiling) img.setAlpha(0.92);
        this.roomObjects.push(img);
      }
      // 仮素材の時だけ、環境光と光源を重ねる（正式背景は絵の照明をそのまま使い、色を変えない）
      const lmKey = `light:${room.id}`;
      this.textures.addCanvas(lmKey, drawLightmap(room, 24, s.flags, s.phase === 'night'));
      this.roomTextures.push(lmKey);
      this.roomObjects.push(this.add.image(0, 0, lmKey).setOrigin(0).setDisplaySize(W, H).setDepth(8000));
    }
    // 出入口の目印（通れる扉だけ。隠し扉は解錠後に表示）
    for (const d of room.doors) {
      // 未接続の出入口（pending:）は矢印を出さず、名前に「準備中」を添えて薄く出す
      const pending = isPendingLock(d.lock);
      if (d.lock && !s.flags[d.lock] && !pending) continue;
      const v = DIRS[d.dir];
      // 札と矢印は扉の絵の中央に（2026-12-10 本人「それぞれ中央に揃えて」）。markX が無い上下の扉は、扉の絵（furniture の door）の横の中央。
      // マスの中央と絵の中央は 10〜35px ずれることがある（玄関ホールのリビングへの両開きなど）
      const leaf = d.markX === undefined && (d.dir === 'up' || d.dir === 'down') ? furnitureOf(room.id)?.props.find((p) => p.door?.pass === d.id) : undefined;
      const markX = d.markX ?? (leaf ? leaf.x + leaf.w / 2 : undefined);
      const cx = (markX !== undefined ? markX / TILE : d.tiles.reduce((a, t) => a + t.x, 0) / d.tiles.length + 0.5) + v.dx * 0.55;
      const cy = d.markY !== undefined ? d.markY / TILE : d.tiles.reduce((a, t) => a + t.y, 0) / d.tiles.length + 0.5 + v.dy * 0.55;
      const exitArrow = `fld:exit_arrow_${({ up: 'north', right: 'east', down: 'south', left: 'west' } as const)[d.dir]}`;
      if (!pending && this.textures.exists(exitArrow)) {
        // UI 第5便の出口の矢印（向きごとの絵。回さない）
        const m = this.add.image(cx * TILE, cy * TILE, exitArrow).setDisplaySize(30, 30).setDepth(8590).setAlpha(0.95);
        this.tweens.add({ targets: m, alpha: 0.5, x: m.x + v.dx * 6, y: m.y + v.dy * 6, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        this.marks.push(m);
      } else if (!pending) {
        const m = this.add.image(cx * TILE, cy * TILE, 'arrow').setDisplaySize(34, 34).setDepth(8590).setAlpha(0.75)
          .setAngle({ up: 0, right: 90, down: 180, left: 270 }[d.dir]);
        this.tweens.add({ targets: m, alpha: 0.3, x: m.x + v.dx * 6, y: m.y + v.dy * 6, duration: 900, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        this.marks.push(m);
      }
      // 絵の案内板に行き先が書いてある出入口（日本語）は、名前の札を重ねない
      if (!pending && (d.noPlate || (d.signArt && getLang() === 'ja'))) continue;
      // 行き先の名前を出入口に表示する（他の参加者の個室は持ち主の名前）
      // 個室の扉：部屋番号と持ち主の名前を、扉の脇にプログラムで表示する（背景画像には書き込まない）
      const plate = plateOf(s, d.to);
      const name = pending ? t('map.pending', { name: d.label }) : !plate ? d.label : `${plate.no}　${plate.owner === 'hero' ? t('door.mine') : plate.owner ? shortName(s, plate.owner) : plate.away ? t('door.away', { name: shortName(s, plate.away) }) : t('door.vacant')}`;
      const closed = pending || (!!plate && !plate.owner);
      const lx = cx * TILE + (d.dir === 'left' ? 26 : d.dir === 'right' ? -26 : 0);
      // 名前の札は扉の側（上の扉は扉の上、下の扉は壁の上）に出し、接近点に立つ人の足元に重ねない（2026-11-29 建物全体の点検）
      const ly = cy * TILE + (d.dir === 'up' ? -34 : d.dir === 'down' ? 30 : 0);
      const color = closed ? '#8f96ad' : plate?.owner === 'hero' ? '#f1d88a' : '#f3ead2';
      // 壁の名札に貼る扉（maps.ts の plate）：絵の真鍮の板の上に、人より奥の深さで描く
      // UI 第5便：個室の扉は扉の名札（自分の部屋・空室・それ以外の 3 種）、ほかの出入口は出口の札。絵が無ければ前の黒い箱
      const plateKey = plate ? `door_name_${plate.owner === 'hero' ? 'self' : closed ? 'vacant' : 'away'}` : 'exit_sign';
      const art = this.textures.exists(`fld:${plateKey}`);
      const lab = d.plate
        ? this.add.text(d.plate[0], d.plate[1], shownText(name), { fontFamily: '"Noto Sans JP", "Hiragino Sans", sans-serif', fontSize: '14px', color, ...(art ? { padding: { x: 14, y: 2 } } : { backgroundColor: 'rgba(22,14,6,0.88)', padding: { x: 6, y: 2 } }) })
          .setOrigin(0.5, 0.5).setDepth(d.plate[2]).setResolution(Math.max(1, Math.ceil(this.view.zoom * 2) / 2))
        : this.add.text(lx, ly, shownText(name), { fontFamily: '"Noto Sans JP", "Hiragino Sans", sans-serif', fontSize: plate ? '15px' : '17px', color, ...(art ? { padding: { x: plate ? 14 : 18, y: 3 } } : { backgroundColor: 'rgba(8,12,28,0.78)', padding: { x: 7, y: 3 } }) })
          .setOrigin(d.dir === 'left' ? 0 : d.dir === 'right' ? 1 : 0.5, 0.5).setDepth(8592).setResolution(Math.max(1, Math.ceil(this.view.zoom * 2) / 2));
      const back = art ? this.fieldPlate(lab, plateKey) : null;
      if (back) this.marks.push(back);
      this.marks.push(lab);
      this.plates.push({ lab, back, a: 1 });
    }
    // 奈落棟の房：持ち主の名前を、格子の前にプログラムで表示する（番号は格子の入口の上の番号札の絵。2026-12-21 から名札に番号を重ねない）
    for (const c of cellPlates(s, room.id)) {
      const name = c.owner === 'hero' ? t('door.mine') : c.owner ? shortName(s, c.owner) : t('door.vacant');
      // 上の列の房は、廊下より上（房の中の立つ位置が、外の立つ位置より上）。名札は格子の高さに出す
      const upper = c.y > (furnitureOf(room.id)?.cells.find((x) => x.id === c.cell)?.inside[1] ?? 0);
      const [lx, ly] = c.label ?? [c.x, c.y + (upper ? -56 : 48)];
      const plateKey = `door_name_${c.owner === 'hero' ? 'self' : !c.owner ? 'vacant' : 'away'}`;
      const art = this.textures.exists(`fld:${plateKey}`);
      const lab = this.add.text(lx, ly, name, { fontFamily: '"Noto Sans JP", "Hiragino Sans", sans-serif', fontSize: '15px', color: !c.owner ? '#8f96ad' : c.owner === 'hero' ? '#f1d88a' : '#f3ead2', ...(art ? { padding: { x: 14, y: 3 } } : { backgroundColor: 'rgba(8,12,28,0.78)', padding: { x: 6, y: 2 } }) })
        .setOrigin(0.5, 0.5).setDepth(8592).setResolution(Math.max(1, Math.ceil(this.view.zoom * 2) / 2));
      const back = art ? this.fieldPlate(lab, plateKey) : null;
      if (back) this.marks.push(back);
      this.marks.push(lab);
      this.plates.push({ lab, back, a: 1 });
    }
    // リビングのスクリーン（背景に描かれた 910×233 の暗い画面。furniture.json の board）。奈落マッチの間だけ「速報 中継中」を映す。
    // 速報の中身は、スクリーンの上に重ねる板（ui/broadcast.ts・ui/worldscreen.ts）に出す
    this.screenGlow = null;
    this.screenIdle = null;
    this.projGlow = null;
    if (room.id === 'dining' || room.id === 'main_arena') {
      const b = furnitureOf(room.id)?.board;
      const [x0, y0, w, hh] = b ? [b.x, b.y, b.width, b.height] : MONITOR_RECT;
      const txt = this.add.text(x0 + w / 2, y0 + hh / 2, '', { fontFamily: '"Noto Sans JP", "Hiragino Sans", sans-serif', fontSize: b ? '30px' : '18px', color: '#cfe2ff', align: 'center', lineSpacing: 8 })
        .setOrigin(0.5).setDepth(41).setResolution(Math.max(1, Math.ceil(this.view.zoom * 2) / 2));
      if (!b) {
        const g = this.add.graphics().setDepth(40);
        g.fillStyle(0x05070f, 1).fillRoundedRect(x0 - 8, y0 - 8, w + 16, hh + 16, 8);
        g.lineStyle(3, 0xb89b5e, 1).strokeRoundedRect(x0 - 8, y0 - 8, w + 16, hh + 16, 8);
        g.fillStyle(0x10203f, 1).fillRect(x0, y0, w, hh);
        this.marks.push(g);
      }
      this.marks.push(txt);
      this.monitorText = txt;
      this.screenBoard = { x: x0, y: y0, w, h: hh };
      this.screenIdle = this.addScreenIdle(room.id, this.screenBoard, 40.5);
    } else if (room.id.startsWith('meeting_') && furnitureOf(room.id)?.board) {
      // 会議室の壁の大画面（建物担当 12-03 納品。471×95）。クラウン・インサイトの間だけ、チームの判定を映す（ui/games/cinhall.ts）。
      // 映している間は画面の光の絵（meeting_screen_glow）を重ねる。いつもの文字は出さない
      const b = furnitureOf(room.id)!.board!;
      this.monitorText = null;
      this.screenBoard = { x: b.x, y: b.y, w: b.width, h: b.height };
      // いつもの画面（ロゴ）は画面の光（0.08）より上、人より下
      this.screenIdle = this.addScreenIdle(room.id, this.screenBoard, 0.09);
      const gk = 'asset:maps/1f/meeting_screen_glow';
      if (!this.textures.exists(gk)) this.requestAssets([gk]);
      else {
        this.screenGlow = this.add.image(0, 0, gk).setOrigin(0).setDepth(0.08).setAlpha(0);
        this.marks.push(this.screenGlow);
      }
    } else if (room.id === 'prison_cells') {
      // 共同牢にはスクリーンが無い。朝の番組の時間だけ、天井の投影機で奥の壁に映す（12-10 本人）。
      // 映している間だけ、壁の上に投影の光（加算のぼかした四角）を出す。いつもは何も見えない
      this.monitorText = null;
      const [x, y, w, hh] = PRISON_PROJ;
      this.screenBoard = { x, y, w, h: hh };
      const glow = this.add.graphics().setDepth(0.6).setBlendMode(Phaser.BlendModes.ADD).setVisible(false);
      for (let i = 0; i < 6; i++) { glow.fillStyle(0x9fb8ff, 0.05); glow.fillRoundedRect(x - 10 - i * 8, y - 8 - i * 6, w + 20 + i * 16, hh + 16 + i * 12, 14); }
      this.projGlow = glow;
      this.marks.push(glow);
    } else { this.monitorText = null; this.screenBoard = null; }
    // 受付室の大画面（470×82）と営業状態の面（110×37）：文字はプログラムで重ねる（絵には書き込まない）
    this.receptionView = null;
    if (room.id === RECEPTION) {
      const f = furnitureOf(room.id);
      const res = Math.max(1, Math.ceil(this.view.zoom * 2) / 2);
      const font = '"Noto Sans JP", "Hiragino Sans", sans-serif';
      if (f?.board && f.status) {
        const b = f.board;
        // 1 行だけ、画面の下寄りに書く（上寄りは横長の画面で HUD の帯に隠れる。営業状態は右の札に出す）
        const screen = this.add.text(b.x + b.width / 2, b.y + b.height * 0.66, '', { fontFamily: font, fontSize: '24px', color: '#cfe2ff', align: 'center' }).setOrigin(0.5).setDepth(41).setResolution(res);
        const q = f.status;
        const status = this.add.text(q.x + q.width / 2, q.y + q.height / 2, '', { fontFamily: font, fontSize: '19px', color: '#9fe0b0', align: 'center' }).setOrigin(0.5).setDepth(41).setResolution(res);
        this.marks.push(screen, status);
        this.receptionView = { screen, status, last: '', maxW: b.width * 0.92 };
        this.updateReceptionView();
      }
    }
    // 遊べる卓など、家具ごと光らせて目立たせる所
    for (const ins of inspectsOf(room, s.flags)) {
      const prop = ins.glow ? furnitureOf(room.id)?.props.find((p) => p.id === ins.glow) : undefined;
      if (!prop) continue;
      // 物の形にそった光を、物のすぐ後ろに置く（前は四角い枠の線で、床ごと光って見えた。2026-12-27 に卓の絵を抜き直した）
      const halo = this.propHalo(prop.img);
      if (!halo) continue;
      const m = HALO_PAD * (prop.w / halo.w);
      const g = this.add.image(prop.x - m, prop.y - m, halo.key).setOrigin(0).setDisplaySize(prop.w + m * 2, prop.h + m * 2).setDepth(prop.depth - 0.5);
      this.tweens.add({ targets: g, alpha: 0.4, duration: 1200, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      this.marks.push(g);
    }
    // 背景に描かれた物を光らせる所（オープニングの芳名帳。印が立っている間だけ）
    for (const ins of inspectsOf(room, s.flags)) {
      if (!ins.glowRect || (ins.glowIf && !s.flags[ins.glowIf])) continue;
      const [gx, gy, gw, gh] = ins.glowRect;
      const g = this.add.graphics().setDepth(gy + gh + 2).setBlendMode(Phaser.BlendModes.ADD);
      for (let i = 0; i < 4; i++) {
        g.lineStyle(10 - i * 2, 0xf1c86a, 0.16 + i * 0.12);
        g.strokeRoundedRect(gx + 4 - i * 3, gy + 4 - i * 3, gw - 8 + i * 6, gh - 8 + i * 6, 18);
      }
      g.fillStyle(0xf1c86a, 0.12);
      g.fillRoundedRect(gx + 6, gy + 6, gw - 12, gh - 12, 14);
      this.tweens.add({ targets: g, alpha: 0.35, duration: 1000, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      this.marks.push(g);
    }
    // 調査地点の目印
    for (const ins of inspectsOf(room, s.flags)) {
      if (ins.glow) continue;
      if (ins.markIf && !s.flags[ins.markIf]) continue;
      const [mx, my] = inspectMark(room, ins);
      if (FieldScene.MEDAL_SPOTS.has(ins.event ?? '') && this.textures.exists(FieldScene.MEDAL_ICON)) {
        // 冷蔵庫・ワゴン：メダルで買う所なので、メダルの印（2026-12-18 本人。前は冷蔵庫だけ雪の結晶、ワゴンは ▽ だった）
        const m = this.add.image(mx, my, this.medalMarker(false)).setDisplaySize(32, 32).setDepth(8600).setAlpha(0.95);
        this.tweens.add({ targets: m, y: my - 4, alpha: 0.7, duration: 1400, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        this.inspectMarks.set(ins.id, m);
        this.marks.push(m);
        continue;
      }
      if (this.textures.exists('fld:inspect_marker_normal')) {
        // UI 第5便の調べる印（▽）。ゆっくり上下させ、近づくと光る絵（inspect_marker_near）に替える
        const m = this.add.image(mx, my, 'fld:inspect_marker_normal').setDisplaySize(28, 28).setDepth(8600).setAlpha(0.95);
        this.tweens.add({ targets: m, y: my - 5, alpha: 0.7, duration: 1100, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        this.inspectMarks.set(ins.id, m);
        this.marks.push(m);
        continue;
      }
      const m = this.add.image(mx, my, 'mark').setDisplaySize(30, 30).setDepth(8600).setAlpha(0.8).setBlendMode(Phaser.BlendModes.ADD);
      this.tweens.add({ targets: m, alpha: 0.25, scale: m.scale * 0.7, duration: 1100, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      this.marks.push(m);
    }
    this.applyBounds();
    this.syncActors(0, true);
    const hero = this.actors.get('hero');
    if (G.viewRoom && G.camFocus) {
      // 館内の案内で別の部屋へ切り替えた：寄せる途中を見せず、案内の位置からすぐに映す
      this.camTarget.set(G.camFocus.x * TILE, G.camFocus.y * TILE);
      this.cameras.main.centerOn(this.camTarget.x, this.camTarget.y);
    } else if (hero) {
      this.camRelease = 0;
      this.screenBias = this.washLift();
      this.camTarget.set(hero.sprite.x, hero.sprite.y - 40 - this.screenBias);
      this.cameras.main.centerOn(this.camTarget.x, this.camTarget.y);
    }
    this.placeLabels();
    this.roomShown(room.id);
  }

  /**
   * 映している部屋が、絵のそろった状態で組み上がっているか（暗転を明ける前に待つ。ui/dom.ts の fade、館内の案内）。
   * 主人公の職業別の絵を読んでいる間も待つ（明けた後で主人公の絵が替わらないように）
   */
  viewReady(): boolean {
    const room = ROOMS[this.roomId];
    return !!room && this.roomId === shownRoom() && !this.blank && this.pendingRoom !== room.id && this.heroReady() && this.peopleReady();
  }

  /** 映している部屋にいる人の絵を読み終えたか */
  private peopleReady(): boolean {
    const s = G.state;
    return !s || actorsIn(s, this.roomId).every((a) => this.sheetsReady(a.id));
  }

  /** 主人公の職業別の絵を読み終えたか（読めなかった時も、待つのをやめる） */
  private heroReady(): boolean {
    const s = G.state;
    if (!s) return true;
    const folder = charFolder('hero', s.hero.gender);
    if (!isHeroJobFolder(folder)) return true;
    this.folderOf('hero');
    return this.heroSheets.get(folder) !== 'loading';
  }

  /** 背景の左右の端を外へ引き伸ばして暗く落とした帯（左右の壁の続きの絵が無い部屋の、黒い帯の代わり）。幅は EDGE_FADE */
  private static readonly EDGE_FADE = 420;
  private addEdgeFade(roomId: string, bgKey: string, W: number, H: number): void {
    const src = this.textures.get(bgKey).getSourceImage() as HTMLImageElement;
    const M = FieldScene.EDGE_FADE;
    for (const side of ['L', 'R'] as const) {
      const key = `edge:${roomId}:${side}`;
      if (!this.textures.exists(key)) {
        // 高さは絵の半分で足りる（ぼかした暗がりなので）。端の 4 列を帯の幅いっぱいに伸ばす
        const c = document.createElement('canvas');
        c.width = 64;
        c.height = Math.max(1, Math.round(src.height / 2));
        const g = c.getContext('2d')!;
        g.imageSmoothingEnabled = true;
        g.drawImage(src, side === 'L' ? 0 : src.width - 4, 0, 4, src.height, 0, 0, c.width, c.height);
        // 部屋に接する側は絵の色のまま、外へ向かって暗くする
        const grad = g.createLinearGradient(side === 'L' ? c.width : 0, 0, side === 'L' ? 0 : c.width, 0);
        grad.addColorStop(0, 'rgba(5,6,12,0.42)');
        grad.addColorStop(0.35, 'rgba(5,6,12,0.8)');
        grad.addColorStop(1, 'rgba(5,6,12,0.97)');
        g.fillStyle = grad;
        g.fillRect(0, 0, c.width, c.height);
        this.textures.addCanvas(key, c);
        this.roomTextures.push(key);
      }
      // 背景と 1px 重ねて、継ぎ目にすき間を作らない
      this.roomObjects.push(this.add.image(side === 'L' ? -M + 1 : W - 1, 0, key).setOrigin(0).setDisplaySize(M, H).setDepth(-0.1));
    }
  }

  /**
   * リビングで速報を見ている間・スクリーン向きのソファに座っている間の写し方（0＝ふだん、1＝引いた写し方）。
   * スクリーンの上の端からソファの下の端までが、上の帯の下に収まるまで少し引く。前は座ると主人公が画面の下で切れ、
   * 応援の札が得点に重なっていた（2026-12-26 本人の実機の画像）
   */
  private watchT = 0;
  private watchK = 1;
  /** 観戦の決まった構図へ寄せる強さ（会話の間は 0 へ戻す） */
  private watchPull = 0;
  private syncWatchView(on: boolean, dt: number): void {
    const want = on ? 1 : 0;
    if (this.watchT === want) return;
    const sb = this.screenBoard;
    if (on && sb && this.watchT === 0) {
      const sofa = Math.max(...(furnitureOf(this.roomId)?.props.filter((p) => p.id.startsWith('sofa_')).map((p) => p.y + p.h) ?? [0]));
      const need = sofa + 10 - (sb.y - 8);
      this.watchK = Math.min(1, Math.max(0.8, (this.view.height * (1 - this.hudBandRatio())) / need));
    }
    this.watchT += (want - this.watchT) * Math.min(1, dt / 260);
    if (Math.abs(want - this.watchT) < 0.004) this.watchT = want;
    this.applyBounds();
  }

  /** 会話の間だけ、部屋の下の端より下まで映す量（会話の窓の後ろに人が隠れない所まで上げる） */
  private talkLift = 0;
  private liftBounds(want: number, dt: number): void {
    if (!want && !this.talkLift) return;
    this.talkLift += (want - this.talkLift) * Math.min(1, dt / 180);
    if (Math.abs(want - this.talkLift) < 0.5) this.talkLift = want;
    this.applyBounds();
    if (!this.talkLift) return;
    const cam = this.cameras.main, b = cam.getBounds();
    cam.setBounds(b.x, b.y, b.width, b.height + this.talkLift);
  }

  /** 寄りで写すトイレ・シャワー：主人公を画面の下寄りに置き、奥の壁の「空き・使用中」の表示や男女の札を帯の下に見せる */
  private washLift(): number {
    const room = this.roomId ? ROOMS[this.roomId] : null;
    return room?.closeUp && isWashRoom(room.id) && this.cameras.main.zoom > this.view.zoom ? (this.view.height * this.view.zoom / this.cameras.main.zoom) * 0.22 : 0;
  }

  private applyBounds(): void {
    if (!this.roomId || !this.view) return;
    if (this.roomId !== 'dining') this.watchT = this.watchPull = 0; // 観戦の引いた写し方を、次の部屋へ持ち越さない
    const room = ROOMS[this.roomId];
    const W = room.px?.[0] ?? room.w * TILE;
    const H = room.px?.[1] ?? room.ph ?? room.h * TILE;
    const vw = this.view.width;
    const vh = this.view.height;
    const cam = this.cameras.main;
    // 上の帯（時刻・場所）の下に部屋全体を収める部屋（トイレの内部：奥の壁の上の空き・使用中の表示が帯に隠れないように）。
    // 帯の高さの分だけ少し引いて写す（人物と部屋の大きさの比は変わらない）
    if (room.closeUp) {
      const [x0, x1] = room.closeUp === true ? [0, W] : room.closeUp;
      const kc = vw / (x1 - x0);
      if (kc > 1) {
        if (cam.zoom !== this.view.zoom * kc) cam.setZoom(this.view.zoom * kc);
        const top = this.hudBandRatio() * (vh / kc);
        cam.setBounds(x0, -top, x1 - x0, Math.max(H + top, vh / kc));
        return;
      }
    }
    const band = room.belowHud ? this.hudBandRatio() : 0;
    const k0 = band > 0 && band < 0.4 ? 1 - band : 1;
    // fitH：部屋の高さ＋帯が画面に収まるところまで引く（引きすぎないよう 0.8 倍まで）
    const kFit = room.fitH && k0 < 1 && H > vh * (1 - band) / k0 ? Math.max(k0 * 0.8, (vh * (1 - band)) / H * 0.999) : k0;
    const kFill = room.fillH && band > 0 ? Math.max(kFit, Math.min(1.6, ((vh * (1 - band)) / H) * 0.999)) : kFit;
    const k = (room.zoomIn ? kFill * room.zoomIn : kFill) * (1 - (1 - this.watchK) * this.watchT);
    if (cam.zoom !== this.view.zoom * k) cam.setZoom(this.view.zoom * k);
    if (room.zoomIn) {
      // 寄せて追う部屋：上の帯の分だけ上に余白（奥の壁の扉と名札が帯に隠れない）。横は部屋の幅の中で追う
      const topZ = band * (vh / k);
      const bwZ = Math.max(W, vw / k);
      cam.setBounds((W - bwZ) / 2, -topZ, bwZ, Math.max(H + topZ, vh / k));
      return;
    }
    const bw = Math.max(W, vw / k);
    const bh = Math.max(H, vh / k);
    // 画面より狭い部屋は真ん中に置く
    // 画面より縦に長い部屋：帯の分だけ上に余白を足す（奥の壁の扉の名札が帯に隠れない。ラスト・サバイバルの共用部屋、12-14 本人の試遊）
    // 縦に収まる部屋でも、帯の下から部屋の上の端が始まるように（12-14 本人の実機：名札がまだ帯に隠れる。実機は縦に収まり、下の端そろえで上が帯の下に入っていた）
    const top = room.belowHud && (k < 1 || room.fillH) ? band * (vh / k) : 0;
    const fitTall = top && H + top <= vh / k;
    cam.setBounds((W - bw) / 2, top ? -top : k < 1 ? H - bh : (H - bh) / 2, bw, fitTall ? bh : top ? Math.max(bh, H + top) : bh);
  }

  /** 背景の上の小さな絵（トイレ前室の案内板など。maps.ts の decals）。原寸の位置に置き、絵は加工しない */
  private addDecals(room: RoomDef): void {
    const decals = decalsOf(room);
    if (!decals.length && !room.signs?.length) return;
    // 読めなかった絵は飛ばして、ほかの絵は描く（前は 1 枚でも読めないと、全部を描かずに戻っていた。2026-12-18）
    const need = decals.map((d) => `asset:${d.image}`).filter((k) => !this.textures.exists(k) && !this.failed.has(k));
    if (need.length) { this.requestAssets(need); return; }
    for (const d of decals) {
      if (!this.textures.exists(`asset:${d.image}`)) continue;
      const im = this.add.image(d.x, d.y, `asset:${d.image}`).setOrigin(0).setDisplaySize(d.w, d.h).setDepth(d.depth);
      if (d.blend === 'add') im.setBlendMode(Phaser.BlendModes.ADD);
      this.roomObjects.push(im);
    }
    // 案内板の文字（奈落棟の水回り：納品の板は無地で、記号と短い名前はゲームが描く）
    for (const l of room.signs ?? []) {
      const tx = this.add.text(l.x, l.y, dataText('rooms', l.text, l.text), { fontFamily: '"Hiragino Sans","Yu Gothic UI","Noto Sans JP",system-ui,sans-serif', fontSize: `${l.size ?? 17}px`, color: l.color ?? '#e9dcc0' }).setOrigin(0.5).setDepth(l.depth);
      tx.setResolution(Math.max(1, Math.ceil(this.view.zoom * 2) / 2));
      this.roomObjects.push(tx);
    }
    // 下敷き：背景（透明の穴あり）と underlay の前景を、原寸のまま 1 枚に重ねた絵を背景のすぐ上（人より奥）に敷く。
    // 穴と前景の境目は、拡大の補間で両方とも半透明になり、細い暗い線が透けるため（絵は同じ画素を重ねるだけで、加工しない）
    const under = (room.decals ?? []).filter((d) => d.underlay);
    if (under.length && this.textures.exists(`asset:${room.image}`)) {
      const key = `under:${room.id}`;
      if (!this.textures.exists(key)) {
        const bg = this.textures.get(`asset:${room.image}`).getSourceImage() as HTMLImageElement;
        const c = document.createElement('canvas');
        c.width = bg.width;
        c.height = bg.height;
        const g = c.getContext('2d')!;
        g.drawImage(bg, 0, 0);
        const sx = bg.width / (room.w * TILE);
        const sy = bg.height / (room.ph ?? room.h * TILE);
        for (const d of under) g.drawImage(this.textures.get(`asset:${d.image}`).getSourceImage() as HTMLImageElement, d.x * sx, d.y * sy, d.w * sx, d.h * sy);
        this.textures.addCanvas(key, c);
        this.roomTextures.push(key);
      }
      this.roomObjects.push(this.add.image(0, 0, key).setOrigin(0).setDisplaySize(room.w * TILE, room.ph ?? room.h * TILE).setDepth(0.05));
    }
  }

  /**
   * 館の固定カメラ（2026-12-10 本人。world/wallcams.ts）。正式の絵（建物② 固定カメラ 1210 v1、props/camera/cam_<向き>_off/_on）は
   * 96×96 を原寸で、金具の根元 (48,24) を壁に合わせる。録画中の赤いランプは _on と _off を切り替えて点滅し、加算のにじみ（cam_lamp_glow）を重ねる。
   * 絵が無い時は黒紺の筒＋金の帯＋レンズを描いた仮の絵
   */
  private addWallCams(room: RoomDef): void {
    this.wallCamObjs = [];
    const cams = wallCamsOf(room.id);
    if (!cams.length) return;
    for (const c of cams) {
      const off = `asset:props/camera/cam_${c.mount}_off`, on = `asset:props/camera/cam_${c.mount}_on`;
      if (this.textures.exists(off) && this.textures.exists(on)) {
        const my = c.py + CAM_MOUNT_DY;
        const im = this.add.image(c.px, my, off).setOrigin(0.5, camOriginY(c.mount)).setDepth(camDepth(c.mount, 1.2));
        const [lx, ly] = CAM_ART[c.mount].lamp;
        const leds: Phaser.GameObjects.GameObject[] = [];
        if (this.textures.exists('asset:props/camera/cam_lamp_glow')) {
          const glow = this.add.image(c.px + lx, my + ly, 'asset:props/camera/cam_lamp_glow').setDepth(camDepth(c.mount, 1.25)).setDisplaySize(40, 40).setBlendMode(Phaser.BlendModes.ADD);
          leds.push(glow);
          this.tweens.add({ targets: glow, alpha: 0.1, duration: 700, yoyo: true, repeat: -1, ease: 'Stepped' });
        }
        // 点灯の絵を消灯の絵の上に重ね、0.7 秒ずつ出し入れして点滅させる（2 枚はランプの所だけが違う）
        const lit = this.add.image(c.px, my, on).setOrigin(0.5, camOriginY(c.mount)).setDepth(camDepth(c.mount, 1.21));
        leds.push(lit);
        this.tweens.add({ targets: lit, alpha: 0, duration: 700, yoyo: true, repeat: -1, ease: 'Stepped' });
        this.roomObjects.push(im, ...(leds as Phaser.GameObjects.Image[]));
        this.wallCamObjs.push(im);
        im.setData('led', leds);
        continue;
      }
      const key = this.wallCamTexture(c.mount);
      const im = this.add.image(c.px, c.py, key).setDepth(1.2).setDisplaySize(64, 64);
      const lx = c.px + (c.mount === 'side_r' ? -14 : c.mount === 'side_l' ? 14 : 12), ly = c.py - 12;
      const led = this.add.circle(lx, ly, 3.5, 0xff4a3a, 1).setDepth(1.25);
      const glow = this.add.circle(lx, ly, 8, 0xff4a3a, 0.3).setDepth(1.24);
      this.tweens.add({ targets: [led, glow], alpha: 0.15, duration: 700, yoyo: true, repeat: -1, ease: 'Stepped' });
      this.roomObjects.push(im, led, glow);
      this.wallCamObjs.push(im);
      im.setData('led', [led, glow]);
    }
  }

  /** 仮のカメラの絵（付け方ごとに 1 枚。64×64 の 2 倍で描く） */
  private wallCamTexture(mount: string): string {
    const key = `fx:wallcam:${mount}`;
    if (this.textures.exists(key)) return key;
    const c = this.textures.createCanvas(key, 128, 128)!;
    const x = c.getContext();
    const deg = mount === 'back_s' ? 90 : mount === 'back_se' ? 55 : mount === 'back_sw' ? 125 : mount === 'side_r' ? 168 : 12;
    const r = (deg * Math.PI) / 180;
    // 壁の金具
    x.fillStyle = '#b8964e'; x.fillRect(46, 18, 36, 9);
    x.fillStyle = '#141a2a'; x.fillRect(58, 24, 12, 30);
    x.save();
    x.translate(64, 58);
    // 奥の壁のカメラは下向きに見える：横の傾きだけ付けて、縦に少し縮める
    x.rotate(r);
    x.scale(1, mount.startsWith('side') ? 1 : 0.92);
    const gr = x.createLinearGradient(0, -17, 0, 17);
    gr.addColorStop(0, '#3a4766'); gr.addColorStop(0.45, '#1b2238'); gr.addColorStop(1, '#0b0f1c');
    x.fillStyle = gr;
    x.beginPath(); x.roundRect(-20, -17, 58, 34, 15); x.fill();
    x.strokeStyle = '#c9a659'; x.lineWidth = 5;
    x.beginPath(); x.moveTo(4, -17); x.lineTo(4, 17); x.stroke();
    x.fillStyle = '#05070d'; x.beginPath(); x.arc(36, 0, 13, 0, Math.PI * 2); x.fill();
    x.strokeStyle = '#8a7340'; x.lineWidth = 3; x.stroke();
    x.fillStyle = 'rgba(120,150,210,0.75)'; x.beginPath(); x.arc(32, -4, 4, 0, Math.PI * 2); x.fill();
    x.restore();
    c.refresh();
    return key;
  }

  /**
   * トイレ・シャワーの内部：個室の扉 2 枚×開閉と、空き・使用中の表示。画像は加工せず、状態で片方だけ見せる。
   * レールに吊った引き戸（シャワー・奈落棟）は、板（leaf）1 枚を壁の手前で横へ動かし、閉・途中・開のすべてに使う
   */
  private addToiletView(room: RoomDef): void {
    if (!isCubicleRoom(room.id)) return;
    const cubs = cubiclesOf(room.id);
    const INDICATOR = indicatorOf(room.id);
    const keys = cubs.flatMap((c) => [c.doorOpen, c.doorClosed, ...(c.leaf ? [c.leaf.image] : [])]).concat([INDICATOR.vacant, INDICATOR.occupied]).map((k) => `asset:${k}`);
    const need = [...new Set(keys)].filter((k) => !this.textures.exists(k));
    if (need.length) { this.requestAssets(need); return; }
    for (const c of cubs) {
      const [dx, dy, dw, dh] = c.doorRect ?? [0, 0, 1280, 720];
      const full = (k: string) => this.add.image(dx, dy, `asset:${k}`).setOrigin(0).setDisplaySize(dw, dh).setDepth(LAYER.door);
      const ind = (k: string) => this.add.image(c.indicator[0], c.indicator[1], `asset:${k}`).setOrigin(0).setDisplaySize(INDICATOR.w, INDICATOR.h).setDepth(LAYER.indicator);
      const leaf = c.leaf ? this.add.image(c.leaf.closed[0], c.leaf.closed[1], `asset:${c.leaf.image}`).setOrigin(0).setDisplaySize(c.leaf.w, c.leaf.h).setDepth(c.hung ? LAYER.hung : LAYER.door).setVisible(false) : undefined;
      const v = { id: c.id, open: full(c.doorOpen), closed: full(c.doorClosed), leaf, leafAt: c.leaf ? { closed: c.leaf.closed, slide: c.leaf.slide } : undefined, hung: !!c.hung, vacant: ind(INDICATOR.vacant), occupied: ind(INDICATOR.occupied), state: '' };
      this.roomObjects.push(v.open, v.closed, v.vacant, v.occupied, ...(leaf ? [leaf] : []));
      this.toiletView.push(v);
    }
    this.updateToiletView(true);
  }

  /** 個室の扉と表示を、いまの利用の状態に合わせる。開け閉めの音は、この部屋にいる時だけ */
  private updateToiletView(first = false): void {
    if (!this.toiletView.length || !G.state) return;
    for (const v of this.toiletView) {
      const k = doorProgress(G.state, this.roomId, v.id);
      const open = k > 0;
      const locked = cubicleLocked(G.state, this.roomId, v.id);
      const moving = k > 0 && k < 1 && !!v.leaf;
      // レールに吊った引き戸は、閉・開も同じ板 1 枚を動かした位置で見せる
      const asLeaf = moving || v.hung;
      if (asLeaf) {
        v.leaf!.setPosition(v.leafAt!.closed[0] + v.leafAt!.slide[0] * k, v.leafAt!.closed[1] + v.leafAt!.slide[1] * k);
      }
      const st = `${open ? 'o' : 'c'}${locked ? 'L' : ''}${moving ? 'm' : ''}`;
      if (st === v.state) continue;
      if (!first && v.state) {
        // レールの引き戸は、転がる音が板の動きと重なるように、動き始めで鳴らす
        if (v.hung) { if (moving && !v.state.endsWith('m')) Sound.se('railDoor', { volume: 0.45 }); }
        else if (open && v.state[0] === 'c') Sound.se('doorOpen', { volume: 0.4 });
        else if (!open && v.state[0] === 'o') Sound.se('doorClose', { volume: 0.4 });
        if (locked && !v.state.includes('L')) Sound.se('latch', { volume: 0.35 });
      }
      v.state = st;
      v.leaf?.setVisible(asLeaf);
      v.open.setVisible(open && !asLeaf);
      v.closed.setVisible(!open && !asLeaf);
      // 奈落棟の水回りは「空き」の印を出さず、施錠中だけ表示する（2026-12-01 本人の指摘「チェックマークは仮の UI」）
      v.vacant.setVisible(!locked && !isPrisonWcRoom(this.roomId));
      v.occupied.setVisible(locked);
    }
  }

  private makeActor(a: Actor): ActorView {
    const s = G.state!;
    const key = this.charTexture(a.id);
    const shadow = this.add.image(0, 0, 'shadow').setDisplaySize(64 * CHAR_SCALE, 26 * CHAR_SCALE).setAlpha(0.75);
    const sprite = this.add.sprite(0, 0, key, 0).setOrigin(CHAR_FOOT.x / CHAR_W, CHAR_FOOT.y / CHAR_H).setDisplaySize(CHAR_W * CHAR_SCALE, CHAR_H * CHAR_SCALE);
    const name = a.id === 'hero' ? '' : NPC_BY_ID[a.id as NpcId].short;
    const style = { fontFamily: '"Hiragino Sans","Yu Gothic UI","Noto Sans JP",system-ui,sans-serif', fontSize: '15px', color: '#f2ecdc', stroke: '#05060c', strokeThickness: 4 };
    // UI 第5便の名前の札（person_name）があれば、文字の縁取りを細くして札の上に載せる（札は syncNamePlates で文字に合わせる）
    const plated = this.textures.exists('fld:person_name_normal');
    const label = this.add.text(0, 0, name, plated ? { ...style, strokeThickness: 2, padding: { x: 12, y: 3 } } : style).setOrigin(0.5, 1);
    // 頭の上の吹き出し（「…」など）。困りごと・話し込みに気づきやすいよう、明るい地の吹き出しにする（2026-11-30 本人の案）
    const bubble = this.add.text(0, 0, '', { ...style, fontSize: '24px', fontStyle: 'bold', color: '#3a2a10', strokeThickness: 0, backgroundColor: this.textures.exists('fld:bubble_cream') ? undefined : '#fff6df', align: 'center', padding: { left: 10, right: 10, top: 4, bottom: 4 } }).setOrigin(0.5, 1).setVisible(false);
    const v: ActorView = { id: a.id, shadow, sprite, label, bubble, dist: WALK_START_PX, idle: 1e9, lastX: NaN, lastY: NaN };
    void s;
    this.setTextRes(v);
    return v;
  }

  private syncActors(dt: number, snap = false): void {
    const s = G.state!;
    const here = new Set<CharId>();
    for (const a of actorsIn(s, this.roomId)) {
      if (!fieldActorVisible(a.id, this.roomId)) continue;
      if (a.id === 'hero' && G.heroHidden) continue;
      here.add(a.id);
      let v = this.actors.get(a.id);
      if (!v) {
        if (!this.sheetsReady(a.id)) continue;
        v = this.makeActor(a);
        this.actors.set(a.id, v);
      }
      let tx = a.pos.x;
      let ty = a.pos.y;
      if (a.step) {
        tx += (a.step.x - a.pos.x) * a.step.p;
        ty += (a.step.y - a.pos.y) * a.step.p;
      }
      // トイレの個室の出入り・使用中：絵の上の納品の経路の位置で描く（マスは扉の前のまま。world/toilet.ts）
      const pose = isCubicleRoom(this.roomId) ? toiletPose(s, a.id) : null;
      const px = pose ? pose.x : (tx + 0.5) * TILE;
      const py = pose ? pose.y : (ty + 1) * TILE - 10;
      // 人ごとの表示倍率（頭の大きさをそろえる。絵は加工しない。registry の BODY_SCALE）
      const bk = bodyScale(this.folderOf(a.id));
      // 座っている人：正式の着席の絵で、席の腰の位置に、席の向きで描く
      const seat = a.seat && a.seat.room === this.roomId ? furnitureOf(this.roomId)?.seats.find((q) => q.id === a.seat!.id) : undefined;
      // 着席の絵が無い人（進行役など）は、座らせずに席の脇に立った姿で描く（体を切って座ったように見せる仮処理はやめた。本人の指示 2026-11-29）
      const canSit = !!seat && (this.textures.exists(`sit:${this.folderOf(a.id)}`) || this.textures.exists(`sitd:${this.folderOf(a.id)}`));
      if (seat && canSit) {
        const folder = this.folderOf(a.id);
        const sitKey = `sit:${folder}`;
        const diagKey = `sitd:${folder}`;
        if (this.textures.exists(diagKey) && SIT_DIAG[seat.facing] !== undefined) {
          // 正式の着席の絵（斜め）
          if (v.sprite.texture.key !== diagKey) v.sprite.setTexture(diagKey);
          v.sprite.setFrame(SIT_DIAG[seat.facing]!).setOrigin(0.5, SIT_HIP_Y / CHAR_H);
          if (v.sprite.isCropped) v.sprite.setCrop();
        } else if (this.textures.exists(sitKey)) {
          // 正式の着席の絵（正面・後ろ・左・右。斜めの席は近い向き）
          if (v.sprite.texture.key !== sitKey) v.sprite.setTexture(sitKey);
          v.sprite.setFrame(DIR_ROW[SEAT_DIR[seat.facing] ?? 'down']).setOrigin(0.5, SIT_HIP_Y / CHAR_H);
          if (v.sprite.isCropped) v.sprite.setCrop();
        }
        v.sprite.setDisplaySize(CHAR_W * CHAR_SCALE * bk, CHAR_H * CHAR_SCALE * bk);
        const { x: sx, y: sy } = this.seatAt(seat, sitKey, bk);
        v.sprite.setPosition(sx, sy).setDepth(seatDepth(this.roomId, seat));
        const clipY = this.seatClipY(this.roomId, seat);
        if (clipY !== null) {
          const top = sy - v.sprite.originY * v.sprite.displayHeight;
          v.sprite.setCrop(0, 0, v.sprite.frame.width, Math.max(0, Math.min(v.sprite.frame.height, (clipY - top) / v.sprite.scaleY)));
        }
        if (seat.over) {
          // 上半身（seat.over.y より上）だけを、家具より手前にもう 1 枚重ねる（絵は加工しない。切り取りの範囲だけ）
          const o = (v.over ??= this.add.sprite(0, 0, v.sprite.texture.key));
          o.setTexture(v.sprite.texture.key, v.sprite.frame.name).setOrigin(v.sprite.originX, v.sprite.originY)
            .setDisplaySize(v.sprite.displayWidth, v.sprite.displayHeight).setPosition(sx, sy).setDepth(seat.over.depth).setVisible(true);
          const top = sy - v.sprite.originY * v.sprite.displayHeight;
          const rows = Math.max(0, Math.min(v.sprite.frame.height, (seat.over.y - top) / v.sprite.scaleY));
          o.setCrop(0, 0, v.sprite.frame.width, rows);
        } else v.over?.setVisible(false);
        v.shadow.setVisible(false);
        v.label.setPosition(sx, sy - (SEAT_HIP_Y - 8) * CHAR_SCALE * bk).setDepth(8700);
        if (a.bubble && a.bubble.until > s.simTime && (a.bubble.from ?? 0) <= s.simTime) v.bubble.setText(bubbleNow(calledRight(a.id, a.bubble), s.simTime)).setPosition(sx, sy - (SEAT_HIP_Y + 4) * CHAR_SCALE * bk - 10).setDepth(8701).setVisible(true);
        else v.bubble.setVisible(false);
        v.lastX = NaN;
        continue;
      }
      if (v.sprite.isCropped) v.sprite.setCrop();
      v.over?.setVisible(false);
      // 座っていた人が立った時は、足元の基準に戻す
      if (v.sprite.originY !== CHAR_FOOT.y / CHAR_H) v.sprite.setOrigin(CHAR_FOOT.x / CHAR_W, CHAR_FOOT.y / CHAR_H);
      v.shadow.setVisible(true);
      v.sprite.setPosition(px, py);
      v.shadow.setPosition(px, py - 2);
      // 歩行アニメーションは主人公と NPC で共通。進んだ距離でコマを送るので、移動速度と足の動きが常に一致する。
      // 1 マスと次の 1 マスの継ぎ目で一瞬だけ止まって見えないよう、止まってから少し経つまでは歩行のままにする。
      // 斜めも実際に進んだ長さで数える（縦と横を足すと、斜めだけ足が 1.4 倍速く動き、歩幅も足音も合わない）
      const moved = Number.isNaN(v.lastX) ? 0 : Math.hypot(px - v.lastX, py - v.lastY);
      const jumped = moved > TILE * 1.5;
      const stepFrom = v.dist;
      v.lastX = px;
      v.lastY = py;
      // 会話や説明の画面で館の時間が止まった時は、マスの途中（a.step あり）でも進まない。その間は片足を上げたまま固まらず、立ち姿にする
      if ((a.step || pose?.moving) && !jumped && moved > 0) {
        v.dist += moved;
        v.idle = 0;
      } else v.idle += dt;
      const walking = v.idle < (a.step || pose?.moving ? WALK_LINGER_MS * 2 : WALK_LINGER_MS);
      if (!walking || jumped) v.dist = WALK_START_PX;
      // 足音は、主人公の足が床に着いたコマに替わった時に鳴らす（どの場面で歩いても同じ。マスが替わった時に鳴らすと、斜めや歩き出しで足とずれる）
      else if (a.id === 'hero' && G.fieldVisible && !fading() && footLanded(stepFrom, v.dist)) Sound.se('step');
      const folder = this.folderOf(a.id);
      const standKey = `stand:${folder}`;
      const walkKey = `char:${folder}`;
      // 歩く絵の無い服（恋人の特別な一着 night_d/、場面の間は止まっている）：歩きの代わりに待機の絵
      const still = !this.textures.exists(walkKey) && this.textures.exists(standKey);
      const row = DIR_ROW[pose ? pose.dir : a.pos.dir];
      // 斜めの歩き・待機の絵（walk_diag@2x・stand_diag@2x）がある人：斜めに 1 マス進む間は斜めの歩き、
      // 止まった後も向きが変わるまでは斜めの待機。縦横に進んだ・向きを変えた（話しかけられた等）ら普通の絵に戻す
      const dWalkKey = `chard:${folder}`;
      const dStandKey = `standd:${folder}`;
      const hasDWalk = this.textures.exists(dWalkKey);
      if (!pose && a.step && (hasDWalk || this.textures.exists(dStandKey))) {
        const d = diagRow(a.step.x - a.pos.x, a.step.y - a.pos.y);
        v.diag = d;
        v.diagDir = d === undefined ? undefined : a.pos.dir;
      }
      // 縦横だけに押している（壁で進めない時も含む）なら、斜めの待機をやめてその向きの絵にする
      const iv = a.intentV;
      const straightPush = !!iv && !(Math.abs(iv.x) > 0.38 && Math.abs(iv.y) > 0.38);
      if (v.diag !== undefined && (pose || v.diagDir !== a.pos.dir || a.seat || (straightPush && !a.step))) v.diag = undefined;
      if (v.diag !== undefined && walking && hasDWalk) {
        if (v.sprite.texture.key !== dWalkKey) v.sprite.setTexture(dWalkKey);
        v.sprite.setFrame(v.diag * 4 + walkFrame(v.dist));
        v.sprite.setOrigin(CHAR_FOOT.x / CHAR_W, CHAR_FOOT.y / CHAR_H);
        v.sprite.setDisplaySize(CHAR_W * CHAR_SCALE * bk, CHAR_H * CHAR_SCALE * bk);
      } else if (v.diag !== undefined && walking && !still) {
        // 斜めの歩きの絵がまだ無い人（2026-12-18 フリーター男女・アイドル男）：上下の向きのまま斜めに滑って見えないよう、
        // 斜めに進む間は横向き（右下・右上は右、左下・左上は左）の歩きにする。止まったら斜めの待機（stand_diag）
        if (v.sprite.texture.key !== walkKey) v.sprite.setTexture(walkKey);
        v.sprite.setFrame(DIR_ROW[v.diag % 2 === 0 ? 'right' : 'left'] * 4 + walkFrame(v.dist));
        v.sprite.setOrigin(CHAR_FOOT.x / CHAR_W, CHAR_FOOT.y / CHAR_H);
        v.sprite.setDisplaySize(CHAR_W * CHAR_SCALE * bk, CHAR_H * CHAR_SCALE * bk);
      } else if (v.diag !== undefined && !walking && this.textures.exists(dStandKey)) {
        if (v.sprite.texture.key !== dStandKey) v.sprite.setTexture(dStandKey);
        v.sprite.setFrame(v.diag);
        v.sprite.setOrigin(CHAR_FOOT.x / CHAR_W, CHAR_FOOT.y / CHAR_H);
        v.sprite.setDisplaySize(CHAR_W * CHAR_SCALE * bk, CHAR_H * CHAR_SCALE * bk);
      } else if ((!walking || still) && this.textures.exists(standKey)) {
        if (v.sprite.texture.key !== standKey) v.sprite.setTexture(standKey);
        v.sprite.setFrame(row);
        // 待機画像は歩行画像と基準位置（頭部の中心、足元）や大きさが少し違うものがある。
        // 画像は変えず、描画の原点と表示倍率だけを合わせて、歩き出しと停止で位置が動かないようにする。
        const al = REVIEW_IDS.has(folder) ? undefined : STAND_ALIGN[folder]?.[a.pos.dir];
        if (al) {
          v.sprite.setOrigin(al.x / CHAR_W, al.y / CHAR_H);
          v.sprite.setDisplaySize(CHAR_W * CHAR_SCALE * al.k * bk, CHAR_H * CHAR_SCALE * al.k * bk);
        } else {
          v.sprite.setOrigin(CHAR_FOOT.x / CHAR_W, CHAR_FOOT.y / CHAR_H);
          v.sprite.setDisplaySize(CHAR_W * CHAR_SCALE * bk, CHAR_H * CHAR_SCALE * bk);
        }
      } else {
        if (v.sprite.texture.key !== walkKey) v.sprite.setTexture(walkKey);
        v.sprite.setFrame(row * 4 + (walking ? walkFrame(v.dist) : 1));
        v.sprite.setOrigin(CHAR_FOOT.x / CHAR_W, CHAR_FOOT.y / CHAR_H);
        v.sprite.setDisplaySize(CHAR_W * CHAR_SCALE * bk, CHAR_H * CHAR_SCALE * bk);
      }
      // トイレの内部：README の層（個室の中 100、共用部 300 の中で足元の順）。個室の中の人の名札と吹き出しは出さない
      const depth = isCubicleRoom(this.roomId) ? toiletDepth(s, a.id, py) : py;
      v.sprite.setDepth(depth);
      v.shadow.setDepth(depth - 0.0005);
      // 到着の場面（app/arrival.ts）は、自己紹介まで名札を ？？？ にする
      const want = a.id === 'hero' ? '' : arrivalName(a.id) ?? NPC_BY_ID[a.id as NpcId].short;
      if (v.label.text !== want) v.label.setText(want);
      v.label.setPosition(px, py - CHAR_H * CHAR_SCALE * bk + 14).setDepth(8700).setVisible(!pose?.inside);
      if (a.bubble && a.bubble.until > s.simTime && (a.bubble.from ?? 0) <= s.simTime && (!pose?.inside || a.bubble.door)) v.bubble.setText(bubbleNow(calledRight(a.id, a.bubble), s.simTime)).setPosition(px, py - CHAR_H * CHAR_SCALE * bk - 10).setDepth(8701).setVisible(true);
      else v.bubble.setVisible(false);
    }
    for (const [id, v] of this.actors) {
      if (!here.has(id)) {
        v.shadow.destroy(); v.sprite.destroy(); v.over?.destroy(); v.label.destroy(); v.plate?.destroy(); v.bubblePlate?.destroy(); v.bubbleImg?.destroy(); v.tail?.destroy(); v.bubble.destroy(); v.comp?.destroy(); v.ally?.destroy(); v.allyImg?.destroy(); v.foeImg?.destroy();
        this.actors.delete(id);
      }
    }
    this.syncInspectMarks();
    this.fitBubbles();
    this.syncBubbleArt();
    this.syncFieldPops();
    void snap;
  }

  /**
   * 頭の上の吹き出しを、読める所へずらす（2026-12-19 本人の指摘：奈落マッチの観戦中、スクリーンの前に立つ人の応援の吹き出しが、
   * スクリーンの名前・点数に重なって読めない。吹き出しどうしも重なっていた）。
   * ・リビング／ゲームホールのスクリーンに掛かる吹き出しは、その人の足元の下に出す
   * ・吹き出しどうしが重なる時は、後の方を少しずらす（足元の物は下へ）
   * ・頭の上の物は、ほかの人の名札・顔・体にも掛からない所へ（scenes/bubbleFit.ts。2026-12-23）
   */
  private padAt = -1e9;
  private padRects: { left: number; right: number; top: number; bottom: number }[] = [];
  private fitBubbles(): void {
    const vis = [...this.actors.values()].filter((v) => v.bubble.visible && v.bubble.text);
    if (!vis.length) return;
    const b = this.roomId === 'dining' || this.roomId === 'main_arena' ? furnitureOf(this.roomId)?.board : null;
    const PAD = 6;
    // 画面に重なる操作の輪・ボタン（DOM）の場所を、館内の座標に直す
    const cam = this.cameras.main;
    // 画面の上の場所は 0.5 秒ごとに測り直す（毎フレーム測ると描き直しのたびに配置の計算が走る）
    const now = performance.now();
    if (now - this.padAt > 500) {
      this.padAt = now;
      const cv = this.game.canvas.getBoundingClientRect();
      this.padRects = [...document.querySelectorAll<HTMLElement>('.touch-stick, .touch-act')].filter((e) => e.offsetParent).map((e) => {
        const r = e.getBoundingClientRect();
        return { left: (r.left - cv.left) / cv.width, right: (r.right - cv.left) / cv.width, top: (r.top - cv.top) / cv.height, bottom: (r.bottom - cv.top) / cv.height };
      });
    }
    const wv = cam.worldView;
    const pads = this.padRects.map((r) => ({ left: wv.x + r.left * wv.width, right: wv.x + r.right * wv.width, top: wv.y + r.top * wv.height, bottom: wv.y + r.bottom * wv.height }));
    type Box = { v: ActorView; x: number; y: number; w: number; h: number; below: boolean };
    const boxes: Box[] = vis.map((v) => {
      const w = v.bubble.displayWidth, h = v.bubble.displayHeight;
      // 置き場所は origin (0.5, 1)：x が中心、y が下の辺
      let y = v.bubble.y;
      let below = false;
      if (b) {
        const hit = v.bubble.x + w / 2 > b.x && v.bubble.x - w / 2 < b.x + b.width && y > b.y && y - h < b.y + b.height + PAD;
        if (hit) { y = v.sprite.y + 10 + h; below = true; }
      }
      // 画面の左右の端で切れないように、見えている範囲の中へ寄せる（チーム発表の吹き出しが左端で切れていた。2026-12-21 通しの確認）
      const view = this.cameras.main.worldView;
      let x = view.width > w + 8 ? Math.min(Math.max(v.bubble.x, view.x + w / 2 + 4), view.right - w / 2 - 4) : v.bubble.x;
      // 左下の移動の輪・右下の行動ボタンの下に隠れないように、横へ寄せる（2026-12-21 通しの確認：ココの「よかった……」の頭が輪に隠れていた）
      for (const r of pads) {
        if (y < r.top || y - h > r.bottom) continue;
        if (x - w / 2 < r.right && x + w / 2 > r.left) x = r.left < view.x + view.width / 2 ? Math.max(x, r.right + w / 2 + 4) : Math.min(x, r.left - w / 2 - 4);
      }
      return { v, x, y, w, h, below };
    });
    const overlap = (p: Box, q: Box) => Math.abs(p.x - q.x) < (p.w + q.w) / 2 + 2 && p.y - p.h < q.y + 2 && q.y - q.h < p.y + 2;
    // 足元の物は上から順に、頭の上の物は下から順に置いていく
    const placed: Box[] = [];
    const order = [...boxes].sort((p, q) => (p.below === q.below ? (p.below ? p.y - q.y : q.y - p.y) : p.below ? 1 : -1));
    const view = cam.worldView;
    // 上の帯（時計など）の下に隠れないように
    const top = view.y + 44 / cam.zoom;
    const range = { left: view.x + 4, right: view.right - 4, top, bottom: view.bottom };
    const people = this.bubbleAvoid();
    for (const bx of order) {
      if (bx.below) {
        for (let i = 0; i < 6; i++) {
          const o = placed.find((q) => overlap(bx, q));
          if (!o) break;
          bx.y = o.y + bx.h + 2;
        }
        if (bx.y - bx.h < top) bx.y = top + bx.h;
        bx.v.bubbleOff = undefined;
      } else {
        const avoid: Avoid[] = [
          ...people.filter((p) => p.id !== bx.v.id),
          ...placed.map((q) => ({ left: q.x - q.w / 2 - 3, right: q.x + q.w / 2 + 3, top: q.y - q.h - 3, bottom: q.y + 3, w: 6 })),
          ...pads.map((r) => ({ ...r, w: 6 })),
        ];
        const text = bx.v.bubble.text;
        const prev = bx.v.bubbleOff?.text === text ? bx.v.bubbleOff : undefined;
        const off = placeBubble(bx.x, bx.y, bx.w, bx.h, avoid, range, prev);
        bx.v.bubbleOff = { text, dx: off.dx, dy: off.dy };
        bx.x += off.dx;
        bx.y += off.dy;
        // どこへ置いても帯に掛かる時は、帯の下まで下げる
        if (bx.y - bx.h < top) bx.y = top + bx.h;
      }
      placed.push(bx);
      if (bx.y !== bx.v.bubble.y) bx.v.bubble.setY(bx.y);
      if (bx.x !== bx.v.bubble.x) bx.v.bubble.setX(bx.x);
    }
  }

  /** 吹き出しが避ける、この部屋の人の名札・顔・体（主人公も） */
  private bubbleAvoid(): (Avoid & { id: CharId })[] {
    const out: (Avoid & { id: CharId })[] = [];
    for (const v of this.actors.values()) {
      if (!v.sprite.visible) continue;
      const head = v.sprite.y - v.sprite.originY * v.sprite.displayHeight;
      const h = v.sprite.displayHeight;
      const x = v.sprite.x;
      if (v.label.visible && v.label.text) out.push({ id: v.id, left: v.label.x - v.label.displayWidth / 2, right: v.label.x + v.label.displayWidth / 2, top: v.label.y - v.label.displayHeight, bottom: v.label.y, w: 1.5 });
      out.push({ id: v.id, left: x - 26, right: x + 26, top: head + h * 0.1, bottom: head + h * 0.45, w: 1.5 });
      out.push({ id: v.id, left: x - 22, right: x + 22, top: head + h * 0.45, bottom: head + h * 0.8, w: 0.4 });
    }
    return out;
  }

  /**
   * 名前の札どうしが重ならないようにする。隣り合って立つと「ヴィクトリアヨウコ」のように文字がつながって読めないため、
   * 手前（画面の下）の人の札はそのままにし、重なる奥の人の札を 1 段ずつ上へずらす。
   */
  /** 主人公に同行している相手の名札の右に、同行の印（DAY1〜2 UI 納品 companion、48×48）を出す */
  private placeCompanionMarks(): void {
    const s = G.state;
    const ok = this.textures.exists('d12:companion');
    for (const v of this.actors.values()) {
      const g = s?.actors[v.id]?.goal;
      const on = ok && !!g && g.kind === 'follow' && g.target === 'hero' && v.label.visible && !!v.label.text;
      if (!on) { v.comp?.setVisible(false); continue; }
      v.comp ??= this.add.image(0, 0, 'd12:companion').setOrigin(0, 1).setDisplaySize(30, 30);
      v.comp.setPosition(v.label.x + v.label.displayWidth / 2 + 4, v.label.y + 2).setDepth(8700).setVisible(true);
    }
  }

  private allyCache: { at: number; colors: Map<CharId, string>; idx: Map<CharId, number>; foes: Map<CharId, 'sure' | 'heard'> } = { at: -1, colors: new Map(), idx: new Map(), foes: new Map() };
  /** 主人公の知っている同盟の人の名札の上に、同盟の色の丸を出す（手帳の同盟の図と同じ色。本人の要望 2026-11-30） */
  private placeAllyMarks(): void {
    const s = G.state;
    if (!s) return;
    const now = this.time.now;
    if (this.allyCache.at < 0 || now - this.allyCache.at > 600) {
      const colors = new Map<CharId, string>();
      const idx = new Map<CharId, number>();
      for (const g of knownAlliances(s)) if (g.sure && g.color >= 0) for (const m of g.members) { colors.set(m, ALLY_COLORS[g.color]); idx.set(m, g.color); }
      // 主人公を敵視している人（知っている人だけ。いなければ何も出さない）
      const foes = new Map<CharId, 'sure' | 'heard'>();
      for (const v of this.actors.values()) { const m = foeMark(s, v.id); if (m) foes.set(v.id, m); }
      this.allyCache = { at: now, colors, idx, foes };
    }
    for (const v of this.actors.values()) {
      const c = this.allyCache.colors.get(v.id);
      // 敵視の赤い印：確かめた人ははっきり、聞いただけの人は薄く「？」。同盟の印があればその左に並べる
      const foe = this.allyCache.foes.get(v.id);
      if (foe && v.label.visible && v.label.text) {
        v.foeImg ??= this.add.image(0, 0, this.foeBadge(foe));
        v.foeImg.setTexture(this.foeBadge(foe)).setDisplaySize(30, 30).setAlpha(foe === 'sure' ? 1 : 0.7)
          .setPosition(v.label.x - (c ? 17 : 0), v.label.y - v.label.displayHeight - 15).setDepth(8700).setVisible(!v.bubble.visible);
      } else v.foeImg?.setVisible(false);
      const on = !!c && v.label.visible && !!v.label.text;
      if (!on) { v.ally?.setVisible(false); v.allyImg?.setVisible(false); continue; }
      const col = Phaser.Display.Color.HexStringToColor(c!).color;
      // 頭の上に、同盟の色の丸に握手の印（2026-12-01 本人の要望：色の小さな丸だけでは分かりにくい）
      const tex = this.allyBadge(this.allyCache.idx.get(v.id) ?? 0, c!);
      v.allyImg ??= this.add.image(0, 0, tex);
      v.allyImg.setTexture(tex).setDisplaySize(30, 30).setPosition(v.label.x + (this.allyCache.foes.has(v.id) ? 17 : 0), v.label.y - v.label.displayHeight - 15).setDepth(8700).setVisible(!v.bubble.visible);
      v.ally ??= this.add.circle(0, 0, 7, col).setVisible(false);
      v.ally.setFillStyle(col).setVisible(false);
    }
  }

  /** 敵視の印の絵（赤い丸に「！」。聞いただけの人は薄い色に点線で「？」） */
  private foeBadge(kind: 'sure' | 'heard'): string {
    const key = `foe_badge_${kind}`;
    if (this.textures.exists(key)) return key;
    const S = 64;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const g = cv.getContext('2d')!;
    g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 3, 0, Math.PI * 2);
    g.fillStyle = kind === 'sure' ? '#c8352b' : '#8a3a34'; g.fill();
    g.lineWidth = 4; g.strokeStyle = '#0b0f1e'; g.stroke();
    if (kind === 'heard') { g.setLineDash([6, 5]); }
    g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 8, 0, Math.PI * 2);
    g.lineWidth = 2; g.strokeStyle = 'rgba(255,255,255,0.8)'; g.stroke();
    g.setLineDash([]);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    // 絵文字は端末で形が変わるので、文字で描く（確かめた＝「！」、聞いただけ＝「？」）
    g.font = 'bold 38px sans-serif'; g.fillStyle = '#fff';
    g.fillText(kind === 'sure' ? '!' : '?', S / 2, S / 2 + 2);
    this.textures.addCanvas(key, cv);
    return key;
  }

  /** 確認用：敵視の印の状態 */
  foeMarkFor(id: string): { visible: boolean; key: string } | null {
    const f = this.actors.get(id as CharId)?.foeImg;
    return f ? { visible: f.visible, key: f.texture.key } : null;
  }

  /** 同盟の印の絵（同盟の色の丸に握手。色ごとに 1 枚作って使い回す） */
  private allyBadge(idx: number, color: string): string {
    const key = `ally_badge_${idx}`;
    if (this.textures.exists(key)) return key;
    const S = 64;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const g = cv.getContext('2d')!;
    g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 3, 0, Math.PI * 2);
    g.fillStyle = color; g.fill();
    g.lineWidth = 4; g.strokeStyle = '#0b0f1e'; g.stroke();
    g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 8, 0, Math.PI * 2);
    g.lineWidth = 2; g.strokeStyle = 'rgba(255,255,255,0.75)'; g.stroke();
    g.font = '34px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('🤝', S / 2, S / 2 + 2);
    this.textures.addCanvas(key, cv);
    return key;
  }

  /**
   * 文字の札の下地（UI 第5便の 9-slice）。絵は表示の 2 倍なので、2 倍の大きさで作って 0.5 倍で出す。
   * 高さは札ごとに決まった値（名前 26・扉 24・出口 30）、横は文字（余白込み）に合わせて伸ばす。
   */
  /** 扉・房の名札に人が重なっている間は、名札を薄くする（名札が人の体の上に乗って、貫通して見えるのを防ぐ） */
  private updatePlates(dt: number): void {
    if (!this.plates.length) return;
    const bodies: Phaser.Geom.Rectangle[] = [];
    for (const v of this.actors.values()) if (v.sprite.visible && v.sprite.alpha > 0.1) bodies.push(v.sprite.getBounds());
    for (const p of this.plates) {
      const r = (p.back ?? p.lab).getBounds();
      const hit = bodies.some((b) => Phaser.Geom.Rectangle.Overlaps(r, b));
      const goal = hit ? 0.18 : 1;
      p.a += (goal - p.a) * Math.min(1, dt / 120);
      p.lab.setAlpha(p.a);
      p.back?.setAlpha(p.a);
    }
  }

  private fieldPlate(txt: Phaser.GameObjects.Text, key: string, ns?: Phaser.GameObjects.NineSlice): Phaser.GameObjects.NineSlice | null {
    const tex = `fld:${key}`;
    if (!this.textures.exists(tex)) return null;
    const [side, cap, hgt] = key.startsWith('person') ? [24, 8, 26] : key.startsWith('door') ? [18, 7, 24] : [18, 9, 30];
    const b = txt.getBounds();
    const w = Math.round(Math.max(b.width, side * 2 + 8));
    if (!ns || ns.texture.key !== tex) {
      ns?.destroy();
      ns = this.add.nineslice(0, 0, tex, undefined, w * 2, hgt * 2, side * 2, side * 2, cap * 2, cap * 2).setScale(0.5);
    } else if (Math.abs(ns.width - w * 2) > 0.5) ns.setSize(w * 2, hgt * 2);
    return ns.setPosition(b.centerX, b.centerY).setDepth(txt.depth - 0.01).setVisible(txt.visible && !!txt.text);
  }

  /**
   * 人の名前の札の下地を、名札の文字の位置に合わせる。
   * 同盟の仲間も同じ札（2026-12-18 本人：名前の左の小さな印が「××」に見えて分かりにくい。同盟の印は頭の上の握手の丸だけ）。
   * 金の縁の札 person_name_ally は使わない
   */
  private syncNamePlates(): void {
    if (!G.state || !this.textures.exists('fld:person_name_normal')) return;
    for (const v of this.actors.values()) {
      if (!v.label.text || !v.label.visible) { v.plate?.setVisible(false); continue; }
      if (v.label.padding.left !== 12) v.label.setPadding(12, 3, 12, 3);
      v.plate = this.fieldPlate(v.label, 'person_name_normal', v.plate) ?? undefined;
    }
  }

  /** 「…」の吹き出しは正式の絵（明るい地に濃い点、表示 44×36）で出す。ほかの文字（！や 🍽）は今までの文字の吹き出し。
   * '§stamp:<kind>' は ARK の探索のスタンプ（吹き出しの絵＋スタンプの絵、design_1211 ARK 探索 UI。2026-12-11） */
  private syncBubbleArt(): void {
    const tex = 'fld:conversation_bubble_light';
    for (const v of this.actors.values()) {
      const stamp = v.bubble.visible && v.bubble.text.startsWith('§stamp:') ? this.stampTexture(v.bubble.text.slice(7)) : null;
      const dots = v.bubble.visible && v.bubble.text === '…' && this.textures.exists(tex);
      v.bubble.setAlpha(dots || v.bubble.text.startsWith('§') ? 0 : 1);
      const said = !dots && !stamp && v.bubble.visible && !!v.bubble.text && !v.bubble.text.startsWith('§');
      this.syncBubblePlate(v, said);
      this.syncTail(v, said);
      if (!dots && !stamp) { v.bubbleImg?.setVisible(false); continue; }
      v.bubbleImg ??= this.add.image(0, 0, tex).setOrigin(0.5, 1);
      if (stamp) v.bubbleImg.setTexture(stamp).setDisplaySize(64, 72);
      else v.bubbleImg.setTexture(tex).setDisplaySize(44, 36);
      v.bubbleImg.setPosition(v.bubble.x, v.bubble.y + 4).setDepth(v.bubble.depth).setVisible(true);
    }
  }
  /** 文字の吹き出しの板：文字（余白込み）に合わせて伸ばす。絵は表示の 2 倍 */
  private syncBubblePlate(v: ActorView, on: boolean): void {
    const tex = 'fld:bubble_cream';
    if (!on || !this.textures.exists(tex)) { v.bubblePlate?.setVisible(false); return; }
    const b = v.bubble;
    const w = Math.max(40, Math.round(b.displayWidth) + 4) * 2, hgt = Math.max(36, Math.round(b.displayHeight) + 2) * 2;
    v.bubblePlate ??= this.add.nineslice(0, 0, tex, undefined, w, hgt, 34, 34, 34, 34).setOrigin(0.5, 1).setScale(0.5);
    if (Math.abs(v.bubblePlate.width - w) > 0.5 || Math.abs(v.bubblePlate.height - hgt) > 0.5) v.bubblePlate.setSize(w, hgt);
    v.bubblePlate.setPosition(b.x, b.y + 1).setDepth(b.depth - 0.01).setVisible(true);
  }
  /** 文字の吹き出しのしっぽ：吹き出しの下の辺から、話している人の頭へ（横へずらした時も、誰の台詞か分かる） */
  private syncTail(v: ActorView, on: boolean): void {
    const above = v.bubble.y < v.sprite.y - v.sprite.displayHeight * 0.5;
    // 足元の下に出した吹き出し（スクリーンに掛かる時）は、上向きのしっぽで本人を指す
    const top = v.bubble.y - v.bubble.displayHeight;
    if (on && !above && top >= v.sprite.y - 4) {
      v.tail ??= this.add.graphics();
      const hw = Math.max(0, v.bubble.displayWidth / 2 - 14);
      const tx = Math.min(Math.max(v.sprite.x, v.bubble.x - hw), v.bubble.x + hw);
      v.tail.clear().fillStyle(0xfbeedd, 1).fillTriangle(tx - 7, top + 1, tx + 7, top + 1, tx + Math.max(-10, Math.min(10, v.sprite.x - tx)), top - 10);
      v.tail.setDepth(v.bubble.depth).setVisible(true);
      return;
    }
    if (!on || !above) { v.tail?.setVisible(false); return; }
    v.tail ??= this.add.graphics();
    const half = Math.max(0, v.bubble.displayWidth / 2 - 14);
    const x = Math.min(Math.max(v.sprite.x, v.bubble.x - half), v.bubble.x + half);
    const y = v.bubble.y - 1;
    const len = Math.min(26, Math.max(9, v.label.y - v.label.displayHeight - 2 - y));
    v.tail.clear().fillStyle(0xf0dcc6, 1).fillTriangle(x - 7, y, x + 7, y, x + Math.max(-10, Math.min(10, v.sprite.x - x)), y + len);
    v.tail.setDepth(v.bubble.depth).setVisible(true);
  }
  /** スタンプの吹き出しの絵（吹き出し＋スタンプを1枚に重ねる）。絵が読めるまでは null */
  private stampTexture(kind: string): string | null {
    const key = `ark_stamp_bubble_${kind}`;
    if (this.textures.exists(key)) return key;
    // 12-13 から頭の上用の専用の絵（吹き出しとスタンプが 1 枚、128×144、design_1213）
    const base = `${import.meta.env.BASE_URL}assets/ui/ark/explore/`;
    const head = canvasImage(`${base}stamp_head_${kind}.png`);
    if (!head) return null;
    const tex = this.textures.createCanvas(key, 128, 144)!;
    tex.getContext().drawImage(head, 0, 0, 128, 144);
    tex.refresh();
    return key;
  }
  /** 頭の上の一瞬の演出（ui/fieldpop.ts）：光の絵を加算で広げて消し、文字（+1 など）を上へ漂わせる */
  private popViews = new Map<number, { img?: Phaser.GameObjects.Image; txt?: Phaser.GameObjects.Text }>();
  private syncFieldPops(): void {
    const now = performance.now();
    for (let i = fieldPops.length - 1; i >= 0; i--) {
      const p = fieldPops[i];
      const k = (now - p.at) / p.ms;
      const v = this.actors.get(p.actor);
      let pv = this.popViews.get(p.id);
      if (k >= 1 || !v) {
        pv?.img?.destroy();
        pv?.txt?.destroy();
        this.popViews.delete(p.id);
        fieldPops.splice(i, 1);
        continue;
      }
      if (!pv) this.popViews.set(p.id, (pv = {}));
      const x = v.sprite.x;
      const y = v.label.y - v.label.displayHeight - 8 + (p.dy ?? 0) - (p.rise ?? 20) * k;
      if (p.img && !pv.img) {
        const el = canvasImage(p.img);
        if (el) {
          const key = `fpop:${p.img}`;
          if (!this.textures.exists(key)) this.textures.addImage(key, el);
          pv.img = this.add.image(x, y, key).setBlendMode(Phaser.BlendModes.ADD).setDepth(8702);
        }
      }
      if (pv.img) {
        const sz = (p.size ?? 120) * (k < 0.25 ? 0.6 + 1.6 * k : 1);
        pv.img.setPosition(x, y).setDisplaySize(sz, sz).setAlpha(k < 0.25 ? 1 : 1 - (k - 0.25) / 0.75);
      }
      if (p.text && !pv.txt)
        pv.txt = this.add.text(x, y, shownText(p.text), { fontFamily: 'sans-serif', fontSize: '34px', fontStyle: 'bold', color: p.color ?? '#ffe9a6', stroke: '#2a1a05', strokeThickness: 6 }).setOrigin(0.5, 1).setDepth(8703).setResolution(2);
      if (pv.txt) pv.txt.setPosition(x + 40, y - 10 - 30 * k).setAlpha(k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4);
    }
    if (fieldPops.length) requestRender();
  }

  /** メダルで買う所（冷蔵庫・ワゴン）の「調べる」の印に使うメダルの絵（上の帯の所持メダルと同じ絵） */
  private static readonly MEDAL_ICON = 'asset:ui/icons/piece_gold';
  private static readonly MEDAL_SPOTS = new Set(['fridge', 'wagon']);
  /** メダルで買う所の印（紺の丸にメダル。近づくと金の縁が太く光る）。メダルの絵が読めてから作る */
  private medalMarker(near: boolean): string {
    const key = near ? 'medal_marker_near' : 'medal_marker';
    if (this.textures.exists(key)) return key;
    const S = 64;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d')!;
    g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 4, 0, Math.PI * 2);
    g.fillStyle = 'rgba(14,22,44,0.85)'; g.fill();
    g.lineWidth = near ? 4 : 2.5; g.strokeStyle = near ? '#f1d88a' : 'rgba(201,167,90,0.85)'; g.stroke();
    const icon = this.textures.get(FieldScene.MEDAL_ICON).getSourceImage() as HTMLImageElement;
    const M = 44;
    g.drawImage(icon, (S - M) / 2, (S - M) / 2, M, M);
    this.textures.addCanvas(key, c);
    return key;
  }

  /** 遊べる家具の後ろの光：家具の絵の形を金色にぼかした絵（まわりに HALO_PAD の余白）。家具の絵がまだ無ければ null */
  private propHalo(img: string): { key: string; w: number } | null {
    const src = `asset:${img}`, key = `halo:${img}`;
    if (!this.textures.exists(src)) return null;
    const art = this.textures.get(src).getSourceImage() as HTMLImageElement;
    if (!this.textures.exists(key)) {
      const c = document.createElement('canvas');
      c.width = art.width + HALO_PAD * 2; c.height = art.height + HALO_PAD * 2;
      const g = c.getContext('2d')!;
      for (const [blur, color] of [[24, 'rgba(255,214,110,0.9)'], [12, 'rgba(255,228,150,1)'], [5, 'rgba(255,244,200,1)']] as const) {
        g.shadowBlur = blur; g.shadowColor = color;
        g.drawImage(art, HALO_PAD, HALO_PAD);
      }
      this.textures.addCanvas(key, c);
    }
    return { key, w: art.width };
  }

  /** 調べる印：行動ボタンの対象になっている所だけ光る絵にする */
  private syncInspectMarks(): void {
    if (!this.inspectMarks.size) return;
    const near = this.target?.kind === 'inspect' ? this.target.ins.id : null;
    for (const [id, m] of this.inspectMarks) {
      if (m.texture.key.startsWith('medal_marker')) {
        const fk = this.medalMarker(id === near);
        if (m.texture.key !== fk) m.setTexture(fk).setDisplaySize(32, 32);
        continue;
      }
      const key = id === near && this.textures.exists('fld:inspect_marker_near') ? 'fld:inspect_marker_near' : 'fld:inspect_marker_normal';
      if (m.texture.key !== key) m.setTexture(key).setDisplaySize(28, 28);
    }
  }

  /** 確認用：同盟の色の印の状態 */
  allyMarkFor(id: string): { visible: boolean; color: number } | null {
    const a = this.actors.get(id as CharId);
    const c = a?.ally;
    if (a?.allyImg) return { visible: a.allyImg.visible, color: c?.fillColor ?? 0 };
    return c ? { visible: c.visible, color: c.fillColor } : null;
  }

  /** 確認用：同行の印の状態 */
  companionMarkFor(id: string): { visible: boolean; x: number; y: number } | null {
    const c = this.actors.get(id as CharId)?.comp;
    return c ? { visible: c.visible, x: Math.round(c.x), y: Math.round(c.y) } : null;
  }

  /**
   * 名札の重なりよけと、札に付く印（同行・味方）・札の下地。カメラを動かした後に呼ぶ（2026-12-04：前はカメラを動かす前に置いていたので、
   * カメラが寄っている途中は 1 コマ分ずれ、上の帯の下へ下げたはずの札が帯にかかっていた）
   */
  private placeLabels(): void {
    this.cameras.main.preRender(); // worldView を今のカメラの位置に合わせる（描画の前にも同じ計算が走る）
    this.spreadLabels();
    this.placeCompanionMarks();
    this.placeAllyMarks();
    this.syncNamePlates();
  }

  private spreadLabels(): void {
    // 手前の人（足元が下の人）から先に置く。手前の人の札は必ず本人の頭の上に残る
    const vs = [...this.actors.values()].filter((v) => v.label.text && v.label.visible).sort((a, b) => b.sprite.y - a.sprite.y || a.label.x - b.label.x);
    if (!vs.length) return;
    // 上の帯（HUD・自己紹介の見出し・会場の 1 行バー）に隠れる札は、その帯のすぐ下まで下げる（本人の指摘 2026-11-28・12-04）。
    // 帯は横の範囲ごとに見る（画面の左上の見出しの下にいない人の札まで下げない）
    const covers = this.topCovers();
    const pinned = new Set<ActorView>();
    for (const v of vs) {
      const w = v.label.displayWidth, hgt = v.label.displayHeight;
      for (const c of covers) {
        const l = v.label.x - w / 2, r = l + w;
        // 体まで帯に隠れている人（画面の外の人）の札は動かさない
        if (l < c.r && r > c.l && v.label.y - hgt < c.b && v.sprite.y > c.b + 12) {
          v.label.setY(Math.max(v.label.y, c.b + hgt));
          pinned.add(v);
        }
      }
    }
    // 重なる時のずらし方は、本人の頭の近くだけに限る（2026-12-04 本人の指摘：人が集まる所で札を何段も押し上げていたため、
    // 隣の人の体の横や誰もいない所に札が浮き、誰の名前か分からなくなっていた）。
    // 1 段上・左右に少し・その組み合わせを試し、どれも重なるなら元の位置のまま（手前の人の札が上に描かれる）
    const placed: { l: number; r: number; t: number; b: number }[] = [];
    let depth = 8700;
    for (const v of vs) {
      const w = v.label.displayWidth, hgt = v.label.displayHeight;
      const x0 = v.label.x, y0 = v.label.y;
      const nx = Math.min(26, w * 0.35);
      const cands: [number, number][] = pinned.has(v)
        ? [[0, 0], [-nx, 0], [nx, 0], [0, hgt - 1], [-nx, hgt - 1], [nx, hgt - 1]]
        : [[0, 0], [-nx, 0], [nx, 0], [0, -(hgt - 1)], [-nx, -(hgt - 1)], [nx, -(hgt - 1)]];
      const boxAt = (dx: number, dy: number) => ({ l: x0 + dx - w / 2, r: x0 + dx + w / 2, t: y0 + dy - hgt, b: y0 + dy });
      // 横は 4px 空ける（隣の名前とつながって読めないため）
      const hits = (bx: { l: number; r: number; t: number; b: number }) => placed.some((p) => bx.l < p.r + 4 && bx.r > p.l - 4 && bx.t < p.b - 2 && bx.b > p.t + 2);
      const free = cands.find(([dx, dy]) => !hits(boxAt(dx, dy)));
      const [dx, dy] = free ?? [0, 0];
      v.label.setPosition(x0 + dx, y0 + dy).setDepth(depth);
      depth -= 0.02; // 札の下地は札の 0.01 下（fieldPlate）。次の人の札はそのさらに下
      placed.push(boxAt(dx, dy));
    }
  }

  /** 画面の上に重なる帯（ワールド座標の矩形）。名札をこの下へよける */
  private topCovers(): { l: number; r: number; b: number }[] {
    const wv = this.cameras.main.worldView;
    const canvas = this.game.canvas.getBoundingClientRect();
    if (!canvas.height || !canvas.width) return [];
    const out: { l: number; r: number; b: number }[] = [];
    // 館内の大型スクリーンの板（ui/worldscreen.ts。絵より上の DOM）も、前に立つ人の札を隠すので同じに扱う（2026-12-21：ホールのチーム結成・リビングの速報で名札が消えていた）
    for (const el of document.querySelectorAll('.hud-band, .hall-waits > *, .intro-top > *, #world-screen.on .ws-inner')) {
      const r = el.getBoundingClientRect();
      if (!r.height || !r.width || r.top > canvas.top + canvas.height * 0.4) continue;
      out.push({
        l: wv.x + ((r.left - canvas.left) / canvas.width) * wv.width - 4,
        r: wv.x + ((r.right - canvas.left) / canvas.width) * wv.width + 4,
        b: wv.y + ((r.bottom - canvas.top) / canvas.height) * wv.height + 2,
      });
    }
    return out;
  }

  /** 机の上に描く絵（ui/worldcanvas.ts）。家具と同じ奥行きで描くので、手前に立つ人に覆われる */
  private worldCanvases = new Map<string, { img: Phaser.GameObjects.Image; tex: Phaser.Textures.CanvasTexture; key: string; room: string; at: number; /** 足りない絵があった時の、絵の届き具合（無ければ -1） */ ver: number; /** 最後に描いた時刻。控えを手放した後は 0 */ drawn: number }>();
  /** 描き終えた板の控え（2D キャンバス）を手放すまでの時間（ミリ秒）。動いている扉や霧は、続けて描く間は持ったままにする */
  private static readonly WCANVAS_KEEP = 1500;
  private wcanvasHooked = false;
  private syncWorldCanvases(): void {
    const now = performance.now();
    const defs = worldCanvasDefs();
    if (!this.wcanvasHooked) {
      // GPU 側の絵が消えて戻った時：控えは手放しているので、全部描き直す
      this.wcanvasHooked = true;
      (this.renderer as unknown as Phaser.Events.EventEmitter).on(Phaser.Renderer.Events.RESTORE_WEBGL, () => { for (const c of this.worldCanvases.values()) { c.key = ''; c.at = 0; } });
    }
    for (const [id, c] of this.worldCanvases) {
      const def = defs.get(id);
      if (!def || def.room !== this.roomId || c.room !== this.roomId) { c.img.destroy(); this.worldCanvases.delete(id); this.textures.remove(`wcanvas:${id}`); }
    }
    for (const [id, def] of defs) {
      if (def.room !== this.roomId) continue;
      let c = this.worldCanvases.get(id);
      // GPU に送った後の控えは要らない。持ったままだと、館内の絵と同じ量をもう一度使う（アークで 60〜130MB。2026-12-28）
      if (c?.drawn && now - c.drawn > FieldScene.WCANVAS_KEEP) { c.tex.canvas.width = c.tex.canvas.height = 0; c.drawn = 0; }
      if (c && now - c.at < (def.interval ?? 200)) continue;
      const content = def.get();
      if (!content) { if (c) { c.img.destroy(); this.worldCanvases.delete(id); this.textures.remove(`wcanvas:${id}`); } continue; }
      const { key } = content;
      if (!c) {
        const texKey = `wcanvas:${id}`;
        // 描く細かさ：base の 2 倍まで・2048px まで、そして画面に出る大きさ（ワールドの px × 館内の倍率、0.5 刻みで切り上げ）まで。
        // 2026-12-14 本人の実機「ARK で 2 回落ちた」：扉の板・枠は base をワールドの 2 倍にしたうえで 2 倍で描いていて（画面に要る細かさの約 2.5 倍）、
        // 板と枠だけでキャンバスが約 22M 画素あった。iPhone の Safari のメモリ切れを減らすため、見た目が変わらない所まで下げる
        const onScreen = Math.max(1, Math.ceil(Math.max(this.view?.zoom ?? 2, this.cameras.main.zoom) * 2) / 2) * Math.min(def.rect.w / def.base.w, def.rect.h / def.base.h);
        const RES = def.res ?? Math.min(2, 2048 / Math.max(def.base.w, def.base.h), onScreen);
        let tex = this.textures.exists(texKey) ? (this.textures.get(texKey) as Phaser.Textures.CanvasTexture) : null;
        if (!tex || tex.width !== Math.floor(def.base.w * RES) || tex.height !== Math.floor(def.base.h * RES)) {
          if (tex) this.textures.remove(texKey);
          tex = this.textures.createCanvas(texKey, Math.floor(def.base.w * RES), Math.floor(def.base.h * RES))!;
        }
        const img = this.add.image(def.rect.x, def.rect.y, texKey).setOrigin(0).setDisplaySize(def.rect.w, def.rect.h).setDepth(def.depth);
        c = { img, tex, key: '', room: this.roomId, at: 0, ver: -1, drawn: 0 };
        this.worldCanvases.set(id, c);
      }
      c.at = now;
      c.img.setPosition(def.rect.x, def.rect.y).setDisplaySize(def.rect.w, def.rect.h).setDepth(def.depth);
      if (c.key === key && (c.ver < 0 || c.ver === canvasImageVer())) continue;
      c.key = key;
      const g = c.tex.getContext();
      if (c.tex.canvas.width !== c.tex.width) { c.tex.canvas.width = c.tex.width; c.tex.canvas.height = c.tex.height; }
      const misses = canvasImageMisses(), ver = canvasImageVer();
      const RES = c.tex.width / def.base.w;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, c.tex.width, c.tex.height);
      g.setTransform(RES, 0, 0, RES, 0, 0);
      content.draw(g, def.base.w, def.base.h);
      g.setTransform(1, 0, 0, 1, 0, 0);
      c.ver = canvasImageMisses() > misses ? ver : -1;
      c.drawn = now;
      c.tex.refresh();
    }
  }

  /** 館内スクリーンの DOM の板を、背景の画面の位置に合わせる（カメラの後で呼ぶ。映す物が無ければ Phaser の文字を出す） */
  private syncScreen(): void {
    this.syncWorldCanvases();
    // フィールドが出ていない（競技・説明の画面など）：板を隠すだけ。画面の大きさは測らない（測ると、そのたびに画面の並べ直しが走る）
    if (!G.fieldVisible || !this.roomId || this.blank) { syncWorldPanels(this.roomId, null); syncWorldScreen(this.roomId, null, { w: 1, h: 1 }); return; }
    // 机の上の板（模型卓など。ui/worldscreen.ts の setWorldPanel）
    {
      const wv = this.cameras.main.worldView;
      const cr = this.game.canvas.getBoundingClientRect();
      const kx = cr.width / (wv.width || 1);
      const ky = cr.height / (wv.height || 1);
      syncWorldPanels(this.roomId, (x, y) => [cr.left + (x - wv.x) * kx, cr.top + (y - wv.y) * ky]);
    }
    const b = this.screenBoard;
    if (!b) { syncWorldScreen(this.roomId, null, { w: 1, h: 1 }); return; }
    const wv = this.cameras.main.worldView;
    const cr = this.game.canvas.getBoundingClientRect();
    const kx = cr.width / (wv.width || 1);
    const ky = cr.height / (wv.height || 1);
    syncWorldScreen(this.roomId, { left: cr.left + (b.x - wv.x) * kx, top: cr.top + (b.y - wv.y) * ky, width: b.w * kx, height: b.h * ky }, { w: b.w, h: b.h });
    const showing = screenShowing(this.roomId);
    if (showing) clipWorldScreen(screenClip(
      { left: cr.left + (b.x - wv.x) * kx, right: cr.left + (b.x + b.w - wv.x) * kx, top: cr.top + (b.y - wv.y) * ky, bottom: cr.top + (b.y + b.h - wv.y) * ky },
      this.screenFronts(b).map((q) => ({ left: cr.left + (q.left - wv.x) * kx, right: cr.left + (q.right - wv.x) * kx, top: cr.top + (q.top - wv.y) * ky, bottom: cr.top + (q.bottom - wv.y) * ky }))));
    if (this.projGlow?.active) this.projGlow.setVisible(showing);
    // 何も映していない間はロゴ。速報の「中継中」の文字を出す間と、ロゴの絵が無い時だけ文字
    this.monitorText?.setVisible(!showing && (this.monitorLive || !this.screenIdle));
    this.screenIdle?.setVisible(!showing && !this.monitorLive);
    this.screenGlow?.setAlpha(screenShowing(this.roomId) ? 1 : 0);
  }

  /** スクリーン b の前にある物（人の頭と体・名札・吹き出し）の形（ワールドの px）。板はこの形だけ抜いて、手前の物を隠さない */
  private screenFronts(b: { x: number; y: number; w: number; h: number }): Hole[] {
    const out: Hole[] = [];
    const add = (o: { visible: boolean; getBounds: () => Phaser.Geom.Rectangle } | undefined, pad = 0) => {
      if (!o?.visible) return;
      const r = o.getBounds();
      out.push({ left: r.left - pad, right: r.right + pad, top: r.top - pad, bottom: r.bottom + pad });
    };
    for (const v of this.actors.values()) {
      // スクリーンから遠い人は見ない（毎コマの計算を増やさない）
      if (v.sprite.y - 260 > b.y + b.h || Math.abs(v.sprite.x - (b.x + b.w / 2)) > b.w / 2 + 260) continue;
      if (v.bubble.visible && v.bubble.text) {
        add(v.bubble);
        // しっぽ（吹き出しの下の辺から頭の方へ）
        if (v.tail?.visible) out.push({ left: v.sprite.x - 10, right: v.sprite.x + 10, top: v.bubble.y - 2, bottom: v.bubble.y + 26 });
      }
      add(v.bubbleImg);
      if (v.label.visible && v.label.text) add(v.plate?.visible ? v.plate : v.label);
      if (v.comp?.visible) add(v.comp);
      if (v.allyImg?.visible) add(v.allyImg);
      if (!v.sprite.visible) continue;
      const h = v.sprite.displayHeight, x = v.sprite.x, top = v.sprite.y - v.sprite.originY * h;
      out.push(...ellipseHoles(x, top + h * 0.27, h * 0.2, h * 0.21), { left: x - h * 0.15, right: x + h * 0.15, top: top + h * 0.42, bottom: v.sprite.y });
    }
    return out;
  }

  /** 画面上端の帯（HUD）の下端の位置（ワールド座標）。帯が出ていなければ画面の上端 */
  /** 上の帯の下の端が、画面の高さのどこか（0〜1。帯が無ければ 0） */
  private hudBandRatio(): number {
    const band = document.querySelector('.hud-band');
    const canvas = this.game.canvas.getBoundingClientRect();
    if (!band || !canvas.height) return 0;
    const r = band.getBoundingClientRect();
    if (!r.height) return 0;
    // 競技の時計は帯の中（2026-12-03 から。前は帯の下にもう 1 本の帯があった）
    const bottom = r.bottom;
    return Math.max(0, (bottom - canvas.top + 4) / canvas.height);
  }

  private hudBottom(): number {
    const cam = this.cameras.main;
    const wv = cam.worldView;
    const canvas = this.game.canvas.getBoundingClientRect();
    if (!canvas.height) return wv.y;
    // 上の帯と、競技会場の 1 行バー（門を選ぶ・準備完了）の下端のうち低い方（画面の点検 2026-11-30：会場で名札がバーの下に隠れていた）
    let bottom = 0;
    for (const el of document.querySelectorAll('.hud-band, .hall-waits > *')) {
      const r = el.getBoundingClientRect();
      if (r.height && r.bottom > bottom) bottom = r.bottom;
    }
    if (!bottom) return wv.y;
    return wv.y + ((bottom - canvas.top) / canvas.height) * wv.height + 2;
  }

  /** プレイヤーの正面・周囲にある操作対象 */
  private findTarget(): Target {
    const s = G.state!;
    const hero = s.actors.hero;
    if (hero.step) return null;
    const f = facingTile(hero);
    const room = ROOMS[hero.pos.room];
    // 会議室の卓に座っている時（作戦時間・競技の会場の時間）：行動ボタンは「卓で話す」＝相談・作戦ボードを開く。
    // 前は座ると「立つ」しか出ず、何もできなかった（2026-12-02 本人）。立つのは歩き出せばよい
    if (hero.seat && isMeetingRoom(room.id) && (G.strategy || G.hall?.hooks.room)) return { kind: 'table' };
    // 会場が決める行動（小部屋の「調べる」など）は、右下の行動ボタンに出す
    if (G.hall?.hooks.fieldAct?.()) return { kind: 'hallAct' };
    // 座っている人は、帳簿上のマス（席の脇の立つ位置）ではなく、絵の腰の位置のマスで話しかける。
    // 立つ位置で判定すると、見た目では離れた所で「話す」が出て、すぐ前に立っても出なかった（2026-11-30 本人の実機の画像、リビングの食卓）
    const seatOf = (a: Actor) => (a.seat && !a.step && a.seat.room === room.id ? furnitureOf(room.id)?.seats.find((q) => q.id === a.seat!.id) : undefined);
    const at = (a: Actor) => {
      const st = seatOf(a);
      if (st) return { x: Math.floor(st.hip[0] / TILE), y: Math.floor(st.hip[1] / TILE) };
      return { x: a.step ? a.step.x : a.pos.x, y: a.step ? a.step.y : a.pos.y };
    };
    for (const a of actorsIn(s, room.id)) {
      if (a.id === 'hero' || hiddenInCubicle(s, a.id) || !fieldActorVisible(a.id, room.id)) continue;
      const p = at(a);
      if ((p.x === f.x && p.y === f.y) || (!seatOf(a) && a.pos.x === f.x && a.pos.y === f.y)) return { kind: 'npc', id: a.id };
    }
    for (const ins of inspectsOf(room, s.flags)) {
      const df = Math.abs(ins.x - f.x) + Math.abs(ins.y - f.y);
      const dh = Math.abs(ins.x - hero.pos.x) + Math.abs(ins.y - hero.pos.y);
      // 卓などの家具ごと調べられる所：家具に向いている時か、決めた立つ位置に立っている時だけ。
      // 立つ位置（家具の手前のマス）から 1 マス離れても出すと、家具から 2〜3 マス離れた何もない床で調べる文が出た
      // （2026-12-01 本人：リビングのソファの右で、読書席の楽譜の文が出た）
      if (ins.area) {
        const [x0, y0, x1, y1] = ins.area;
        if ((f.x >= x0 && f.x <= x1 && f.y >= y0 && f.y <= y1) || dh === 0) return { kind: 'inspect', ins };
        continue;
      }
      if (df <= 1 || dh <= 1) return { kind: 'inspect', ins };
    }
    // 隣にいる NPC（向きが合っていなくても話せる）
    for (const a of actorsIn(s, room.id)) {
      if (a.id === 'hero' || hiddenInCubicle(s, a.id) || !fieldActorVisible(a.id, room.id)) continue;
      const st = seatOf(a);
      const p = st ? at(a) : a.pos;
      if (Math.abs(p.x - hero.pos.x) + Math.abs(p.y - hero.pos.y) === 1) return { kind: 'npc', id: a.id };
      // 座っている人の席の立つ位置（椅子のすぐ脇）からも話せる
      if (st) { const t = seatTile(st); if (t.x === hero.pos.x && t.y === hero.pos.y) return { kind: 'npc', id: a.id }; }
    }
    // 向いている方向の 2 マス先にいる NPC にも声を掛けられる（机越しや、歩いている相手を呼び止める時）
    const f2 = { x: f.x + (f.x - hero.pos.x), y: f.y + (f.y - hero.pos.y) };
    for (const a of actorsIn(s, room.id)) {
      if (a.id === 'hero' || hiddenInCubicle(s, a.id) || !fieldActorVisible(a.id, room.id)) continue;
      const p = at(a);
      if ((p.x === f2.x && p.y === f2.y) || (!seatOf(a) && a.pos.x === f2.x && a.pos.y === f2.y)) return { kind: 'npc', id: a.id };
    }
    for (const d of room.doors) {
      if (doorDir(d) === hero.pos.dir && doorApproach(room, d).some((t) => t.x === hero.pos.x && t.y === hero.pos.y)) return { kind: 'door', door: d };
    }
    // 会場が決める「席に着く」（卓のまわりのどこからでも。話せる相手がいない時だけ）
    if (G.hall?.hooks.seatAct?.()) return { kind: 'hallAct' };
    // 椅子に座る、立つ、房の寝台で休む
    const na = nearbyAction(s);
    if (na) return na.kind === 'sit' ? { kind: 'sit', seat: na.seat } : { kind: na.kind };
    return null;
  }

  /**
   * 人とカメラの動きを表す値（display/renderGate.ts：この値が変わるコマは必ず描く。歩き・演出のなめらかさを保つ）
   */
  motionKey(): number {
    const cam = this.cameras.main;
    let h = Math.round(cam.scrollX * 100) * 31 + Math.round(cam.scrollY * 100) * 17 + Math.round(cam.zoom * 1000);
    for (const v of this.actors.values()) {
      const sp = v.sprite;
      h = (Math.imul(h, 31) + Math.round(sp.x * 10) * 7 + Math.round(sp.y * 10) * 13 + (sp.visible ? 1 : 0)) | 0;
      h = (Math.imul(h, 31) + String(sp.frame?.name ?? '').length * 3 + (typeof sp.frame?.name === 'number' ? sp.frame.name : 0)) | 0;
    }
    return h;
  }

  private pushKey = '';
  private prevHeld: Dir | undefined;
  private pushMs = 0;
  private trapMs = 0;
  /** 画面が何も開いていないのに「主人公は手がふさがっている」が続いた時間（取り残しの見張り） */
  private busyMs = 0;

  update(_time: number, delta: number): void {
    Input.update();
    const s = G.state;
    // 物語や説明の画面が出ている間に、これから出る人の絵を読んでおく
    if (s) this.syncCastSheets();
    if (!s || !G.fieldVisible) {
      if (this.roomId) { this.clearRoom(); this.roomId = ''; }
      this.blank = false;
      this.pendingRoom = '';
      hideWorldScreen();
      return;
    }
    const hero = s.actors.hero;
    this.preloadNightSheets();
    this.retryFailed(Math.min(delta, 100));
    if (shownRoom() !== this.roomId || this.flagsKey !== this.currentFlagsKey(ROOMS[shownRoom()])) this.buildRoom();
    const dt = Math.min(delta, 100);
    // 描画の状況を記録する（1 秒あたりのコマ数と、50ms を超えて遅れたコマの数）
    const now = performance.now();
    if (this.lastFrameAt) {
      const gap = now - this.lastFrameAt;
      G.perf.fps = G.perf.fps ? G.perf.fps * 0.95 + (1000 / Math.max(1, gap)) * 0.05 : 1000 / Math.max(1, gap);
      if (gap > 50) G.perf.slow++;
    }
    this.lastFrameAt = now;
    G.perf.w = this.scale.gameSize.width;
    G.perf.h = this.scale.gameSize.height;
    // 見張り：会話や確認の画面が無いのに、主人公が「手がふさがっている」ままの時は、3 秒で解く（扉の暗転やノックは 1 秒ほどで終わる）。
    // 何かの取り残しで、歩けないまま時間だけ進む（詰む）のを防ぐ（2026-11-29 本人の指摘）
    if (G.heroBusy && G.fieldActive && !anyModal() && now >= G.heroHoldUntil && !document.getElementById('fade')?.classList.contains('on')) {
      this.busyMs += dt;
      if (this.busyMs > 3000) { console.warn('[field] heroBusy が取り残されていたので解いた'); G.heroBusy = false; this.busyMs = 0; }
    } else this.busyMs = 0;
    // トイレの個室の出入り・使用中は操作を受け付けない（数秒で自動で出る。world/toilet.ts）
    const control = G.fieldActive && !anyModal() && !G.heroBusy && !fading() && !G.timeUp() && !heroInToilet(G.state);
    if (control) {
      // 移動：スティック（スマホ）かキーボードの方向キー。斜めにも 1 マスずつ進む。速さは一定
      const v: Vec | null = Input.stickVector() ?? keysVector(Input.isDown('up'), Input.isDown('down'), Input.isDown('left'), Input.isDown('right'));
      const held: Dir | undefined = v ? face4(v, hero.pos.dir) : undefined;
      const fresh = !!held && held !== this.prevHeld;
      this.prevHeld = held;
      // 押している向きは「意図」として渡し、1 マス歩き終えた瞬間に次の 1 マスへ途切れずに進ませる
      hero.intent = held;
      hero.intentV = v ?? undefined;
      if (!v) G.doorHold = false;
      if (v && held) {
        hero.path = [];
        hero.route = [];
        if (!hero.step) {
          const before = hero.pos.dir;
          if (!stepToward(s, hero, v)) {
            // 壁に向かって押した：扉なら通る（斜めに押した時は、縦横どちらかの成分が扉の向きなら通る）
            const room = ROOMS[hero.pos.room];
            const comps = new Set<Dir>([held]);
            if (Math.abs(v.x) > 0.38) comps.add(v.x > 0 ? 'right' : 'left');
            if (Math.abs(v.y) > 0.38) comps.add(v.y > 0 ? 'down' : 'up');
            const door = room.doors.find((d) => comps.has(doorDir(d)) && doorApproach(room, d).some((t) => t.x === hero.pos.x && t.y === hero.pos.y));
            if (door && !G.doorHold && (before === doorDir(door) || fresh || comps.size > 1)) {
              hero.pos.dir = doorDir(door);
              G.interact({ kind: 'door', door }, true);
            } else if (!door) {
              // 人に道を塞がれている：同じ方向へ押し続けると、相手と場所を入れ替わって通り抜ける（閉じ込められないようにする）
              const dd = DIRS[held];
              const tx = hero.pos.x + dd.dx;
              const ty = hero.pos.y + dd.dy;
              // 歩いている途中の人（そのマスへ入ろうとしている人、そのマスから出かけた人）も相手にする。
              // 話しに来る人が主人公の動きに合わせて歩き直し続けると、立ち止まらないので入れ替われず、閉じ込められていた（2026-11-29 本人の指摘）
              const blocker = actorsIn(s, room.id).find((a) => a.id !== 'hero' && !(furnitureOf(room.id)?.seatedOffPath && a.seat && !a.step) && ((a.pos.x === tx && a.pos.y === ty) || (a.step?.x === tx && a.step?.y === ty)));
              const key = blocker ? `${blocker.id}:${held}` : '';
              this.pushMs = key && key === this.pushKey ? this.pushMs + dt : 0;
              this.pushKey = key;
              // 壁・家具に囲まれたマスにいる（上下左右どれも歩けない）：少し押し続けたら、近くの歩ける床へ出す
              this.trapMs = blocker ? 0 : this.trapMs + dt;
              if (!blocker && this.trapMs >= 600) { this.trapMs = 0; rescueTrapped(s, 'hero'); }
              // 入れ替わるのは、相手の立っているマスが床（壁・家具・閉じた扉ではない）の時だけ。座っている人の椅子の上などへは入らない
              const floorAhead = collisionOf(s, room.id)[ty]?.[tx] === false;
              if (blocker && this.pushMs >= 300 && floorAhead) {
                if (blocker.seat) releaseSeat(s, blocker.id);
                blocker.pos.x = tx;
                blocker.pos.y = ty;
                blocker.step = { x: hero.pos.x, y: hero.pos.y, p: 0 };
                blocker.pos.dir = held === 'up' ? 'down' : held === 'down' ? 'up' : held === 'left' ? 'right' : 'left';
                blocker.path = [];
                hero.pos.dir = held;
                hero.step = { x: tx, y: ty, p: 0 };
                this.pushMs = 0;
              }
            }
          } else this.pushKey = '';
        }
      }
      if (Input.justPressed('a')) {
        const t = this.findTarget();
        if (t) G.interact(t);
      }
      if (Input.justPressed('start') || Input.justPressed('b')) G.openMenu();
    }
    // トイレ・シャワーの個室の中：行動ボタンは「出る」だけ（押すまで中にいる。world/toilet.ts requestLeave）
    const canLeave = G.fieldActive && !anyModal() && !G.heroBusy && !fading() && !G.timeUp() && heroCanLeave(G.state);
    // 同じ押下で入った直後に出ないよう、このコマの初めから個室の中だった時だけ（control は個室に入る前の値）
    if (!control && canLeave && Input.justPressed('a')) { requestLeave(s); Sound.se('click'); }
    if (!control) {
      hero.intent = undefined;
      hero.intentV = undefined;
      this.prevHeld = undefined;
      // 画面の切り替え（扉）や会話の間は、スティックの指を解除する。触れ直すまで動かない
      // 扉の暗転の時は、指を離すまで拾い直さない（会話などの画面が閉じた後は、置いたままの指で続けて歩ける）
      if (Input.stickActive()) Input.releaseStick(G.doorHold || !!document.getElementById('fade')?.classList.contains('on'));
    }
    G.tick(dt);
    if (shownRoom() !== this.roomId) this.buildRoom();
    // 部屋の絵がそろうのを待っている間は、人も札も出さない（そろってから一度に出す）
    if (this.blank) return;
    this.prefetchNear(dt);
    this.updateDoors();
    this.updateGuide();
    this.syncActors(dt);
    this.updatePlates(dt);
    this.updateToiletView();
    this.updateHallGate();
    this.updateCellDoors();
    this.updateMealArt();
    this.updateShelf();
    this.updateSneak();
    this.updateDark();
    this.updatePrisonNight();
    if (this.monitorText) {
      const st = G.state;
      const live = this.roomId === 'dining' && st?.phase === 'watch' && !!st.broadcast;
      const want = live ? t('bc.screenLive') : t('bc.screenIdle');
      this.monitorLive = live;
      if (this.monitorText.text !== want) this.monitorText.setText(want).setColor(live ? '#ffe9a8' : '#6f7fa8');
    }
    this.updateLights();
    this.updateReceptionView();
    this.target = control ? this.findTarget() : canLeave ? { kind: 'leave' } : null;
    // カメラは主人公に遅れなく付ける（遅れて追う方式は、主人公と背景の動きがずれてガタついて見えるため使わない）
    const hv = this.actors.get('hero');
    if (G.camFocus) {
      // 演出中（自己紹介など）：指定の位置へ、なめらかに寄せる
      const k = Math.min(1, dt / 220);
      this.camTarget.set(this.camTarget.x + ((G.camFocus.x * TILE) - this.camTarget.x) * k, this.camTarget.y + ((G.camFocus.y * TILE) - this.camTarget.y) * k);
      this.cameras.main.centerOn(this.camTarget.x, this.camTarget.y);
      this.camRelease = 500;
    } else if (hv && this.camRelease > 0) {
      // 演出の後：主人公へ寄せてから、ふだんの付き方に戻す
      this.camRelease -= dt;
      const tx = hv.sprite.x, ty = hv.sprite.y - 40;
      const k = Math.min(1, dt / 120);
      this.camTarget.set(this.camTarget.x + (tx - this.camTarget.x) * k, this.camTarget.y + (ty - this.camTarget.y) * k);
      if (this.camRelease <= 0 || Math.abs(tx - this.camTarget.x) + Math.abs(ty - this.camTarget.y) < 2) { this.camRelease = 0; this.camTarget.set(tx, ty); }
      this.cameras.main.centerOn(this.camTarget.x, this.camTarget.y);
    } else if (hv) {
      // 館内スクリーンに何か映っている部屋で、スクリーンの近くにいる時は、スクリーン全体が上の帯（HUD）の下に見えるよう少し上を映す。
      // ゲームホールは、ロゴだけの間も同じ（ロゴの上半分が帯に隠れていた。2026-12-23 全競技の見切れの点検）
      const sb = this.screenBoard;
      let want = 0;
      // 会話の窓が開いている間は寄せない（主人公と話している人が、下の窓の後ろに隠れていた。12-25 通し）。競技中は、画面の説明が先
      const talking = G.state?.phase !== 'main' && layerNames().some((n) => n === 'story' || n === 'talk');
      // リビングの観戦：速報の間、またはソファに座ってスクリーンを見ている間は、スクリーンとソファが両方入るまで引く
      const st = G.state;
      const sofa = !!st?.actors.hero.seat?.id.startsWith('sofa_');
      // 構図の真ん中：スクリーンの中心より少し左（右端の応援の札がスクリーンの得点に、左下の移動の輪が左のソファに、できるだけ掛からない所）
      const mid = sb ? sb.x + sb.w / 2 - 80 : 0;
      const off = Math.abs(hv.sprite.x - mid);
      const near = !!sb && off < 1100;
      this.syncWatchView(this.roomId === 'dining' && near && screenShowing(this.roomId) && (sofa || (st?.phase === 'watch' && !!st.broadcast)), dt);
      // 同じ部屋でも、スクリーンが横に外れている所（リビングの食卓の側など）では寄せない
      const inView = !!sb && Math.abs(hv.sprite.x - (sb.x + sb.w / 2)) < (this.cameras.main.worldView.width + sb.w) / 2 - 2 * TILE;
      if (sb && !talking && inView && (this.roomId === 'main_arena' || screenShowing(this.roomId)) && hv.sprite.y < sb.y + sb.h + 7 * TILE) {
        const wv = this.cameras.main.worldView;
        const top = sb.y - (this.hudBottom() - wv.y) - 8;
        want = Math.max(0, (hv.sprite.y - 40) - (top + wv.height / 2));
      }
      if (!talking) want = Math.max(want, this.washLift());
      this.screenBias += (want - this.screenBias) * Math.min(1, dt / 250);
      if (Math.abs(want - this.screenBias) < 0.5) this.screenBias = want;
      // 部屋の下の端で話す時：カメラが部屋の端で止まり、2人とも下の窓の後ろに隠れていた（ゲームホールの奈落棟の門の前など。12-25 通し）
      const cam = this.cameras.main, seen = cam.worldView.height, low = cam.getBounds().bottom - this.talkLift;
      this.liftBounds(talking && seen > 0 && low - seen < hv.sprite.y - 40 - seen / 2 ? Math.min(seen * TALK_LIFT_MAX, Math.max(0, hv.sprite.y - (low - seen * (1 - TALK_CLEAR)))) : 0, dt);
      const pullTo = talking ? 0 : this.watchT;
      this.watchPull += (pullTo - this.watchPull) * Math.min(1, dt / 320);
      if (Math.abs(pullTo - this.watchPull) < 0.004) this.watchPull = pullTo;
      // 近くにいる間は構図を動かさず、離れるにつれて主人公を追うカメラへ戻す
      const pull = sb ? (mid - hv.sprite.x) * Math.min(1, Math.max(0, (1100 - off) / 500)) * this.watchPull : 0;
      this.camTarget.set(hv.sprite.x + pull, hv.sprite.y - 40 - this.screenBias);
      this.cameras.main.centerOn(this.camTarget.x, this.camTarget.y);
    }
    this.placeLabels();
    void DIRS; void ALL_IDS;
  }
}
