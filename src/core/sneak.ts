/**
 * 夜の抜け出し（歩く版。本人の決定 2026-12-02 に始まり、2026-12-03 に館内を回る形へ広げた：core/nightOut.ts）。
 * 2026-12-10 本人：見回りロボットはやめて、壁の固定カメラに一本化（映った映像は翌朝の番組で流れる。core/tvshow.ts の cam）。
 *
 * - 消灯後、廊下からリビングへ出て、暗いリビングを自分で歩く。奥の壁と右の壁に固定カメラがあり、ゆっくり首を振っている。
 *   カメラの光（扇形）に映り続けると見つかる。家具の陰に入れば映らない（当たり判定のあるマスが視線をさえぎる）。カメラの真下は死角。
 * - 映りかけると、そのカメラはピッと鳴って首振りを止め、こちらを追う（SNEAK.alert）。その間に陰へ入れば助かる。
 * - リビングの中のゴール：冷蔵庫（夜食。毎晩）と、書斎の入口（同盟の 2 人が話している夜だけ。立ち止まって聞き取る）。
 *   リビングの下の 3 部屋（談話室・遊戯室・玄関ホール）にはカメラは無い（個室・シャワー・トイレにも置かない。12-10 本人）。
 *   1 つ済ませるたびに首振りが速くなる。欲張るほど危ない。いつ廊下へ引き返してもよい。
 * - 見つかるとメダル LATE.sneakFine 枚の罰で、部屋へ戻される（その夜は夜の訪問もできない）。映像は翌朝の番組で流れる。
 *   廊下へ戻れば終わり（その夜はもう抜け出せないが、夜の訪問はできる。一緒に来た人とは、そのまま相手の部屋で話せる）。
 * - 一緒に来る人：ロザリー（ランス・セリーヌ）は 1 回だけカメラの前でポーズを取って、そのカメラを止める。
 *   クロエ（ユリア）は首振りの範囲を読む（床にカメラの届く範囲が出る）。ヘレナ（マレーネ）は首振りの遅い時間を選ぶ（首振りが遅くなる）。
 * - 主人公への補正は無い。首振りの始まりは日で決まる。ここは決まりと計算だけ（画面は scenes/FieldScene.ts、流れは app/lifeLate.ts）。
 */
import type { NpcId } from '../data/characters';
import { Rng } from './rng';
import type { GameState } from './types';
import type { P } from '../world/path';
import { lifeOf } from './life';
import { sneakBuddyLines } from './lifeLate';
import { NIGHT, nightPlan, type NightPlan } from './nightOut';
import { noteRoam } from './nightRoam';

/** リビングの中のゴール */
export const SNEAK_PLACES = ['fridge', 'study'] as const;
export type SneakPlace = (typeof SNEAK_PLACES)[number];

export const SNEAK = {
  /** 抜け出して歩く部屋 */
  room: 'dining',
  /** 首振りの速さの倍率。済ませたゴールの数（0・1・2〜）で上がる */
  pace: [1, 1.3, 1.6],
  /** ヘレナ（マレーネ）が一緒の時の倍率 */
  slow: 0.75,
  /** カメラの届く距離（マス。いちばん遠いカメラ。カメラごとの値は SNEAK_CAMS の range）と、扇形の半分の角度（度） */
  range: 11,
  half: 19,
  /** カメラの真下（壁ぎわ）の死角（マス）。ここより近いと映らない */
  under: 0.9,
  /** 映り続けて見つかるまで（ミリ秒。遠い時と、近い時）、映らなくなってから忘れるまで */
  fillFar: 1100,
  fillNear: 500,
  drain: 1500,
  /** 首を向け直す速さ（度/秒） */
  turn: 150,
  /** ロザリーのポーズで止まる時間（ミリ秒） */
  stun: 7000,
  /** 入ってすぐは見つからない時間（ミリ秒。入口で鉢合わせて何もできない、を防ぐ。部屋から戻った時も同じ） */
  grace: 1500,
  /** 映りかけ（見つかりかけの度合いがこれを超えた）で、首振りを止めてこちらを追う時間と、次に止まれるまで（ミリ秒） */
  alertAt: 0.15,
  alert: 1800,
  alertCd: 4000,
} as const;

/** 壁の付け方（絵の向き。建物② 固定カメラの依頼 12-10：奥の壁の左寄り・正面・右寄り、左右の壁） */
/** front_nw / front_ne：手前の壁の角に付いて部屋の奥を向く（12-11 建物② 納品。右手前の角＝nw、左手前の角＝ne） */
export type CamMount = 'back_s' | 'back_se' | 'back_sw' | 'side_l' | 'side_r' | 'front_nw' | 'front_ne';
/**
 * カメラ 1 台。x・y は床の上の付け根（視線の始まり。奥の壁ならその壁ぎわの床）のマス、px・py は絵を描く位置（部屋の画素）。
 * a0 は首振りの中心の向き（度。右が 0、下が 90）、sweep は片側の振れ幅、period は 1 往復のミリ秒
 */
export interface CamDef { id: string; x: number; y: number; px: number; py: number; mount: CamMount; a0: number; sweep: number; period: number; range: number }

/**
 * リビングのカメラ（56×18。奥の壁は縦 0〜5、床は縦 6〜14、右の壁の床は横 53 まで）。番号は翌朝の番組の「CAM 01」などに出る。
 * 2026-12-10 本人「ドアに食い込んでる」「中央・冷蔵庫の上・左・食卓まわりに多すぎ」「右のトイレの角と右手前の角に」→ 6 台を 5 台に置き直した：
 * 01 左奥の隅（ゲームホールの扉より左の柱の上。扉の枠に重ねない）・02 配膳台の上（書斎の入口と食卓の右を見る）・
 * 03 スクリーンの上（冷蔵庫とソファの側を見る）・04 右奥の隅・05 右手前の隅。
 * 2026-12-11 本人「角に付けるのが当たり前」・右の壁を薄い壁にした：04 は奥の壁と右の壁の角（01 の反転、斜め左下を見る）、
 * 05 は右の壁と手前の壁の角のすぐ上（シャワー室の扉の下）。手前の角から上を向く絵は無いので横向きの絵（正式の絵は依頼 ZIP）。
 * 冷蔵庫の真上と、左の壁（廊下の扉の上）のカメラはやめた。扉・額・照明との重なりは tests/wallcams.test.ts、床の映る割合は tests/life_late.test.ts
 */
export const SNEAK_CAMS: CamDef[] = [
  { id: '01', x: 2.3, y: 5.6, px: 100, py: 66, mount: 'back_se', a0: 32, sweep: 26, period: 8600, range: 15 },
  { id: '02', x: 16.6, y: 5.6, px: 1060, py: 70, mount: 'back_s', a0: 80, sweep: 34, period: 9400, range: 10.5 },
  { id: '03', x: 38.3, y: 5.6, px: 2480, py: 34, mount: 'back_s', a0: 140, sweep: 34, period: 8800, range: 13 },
  { id: '04', x: 53.4, y: 5.6, px: 3528, py: 66, mount: 'back_sw', a0: 148, sweep: 26, period: 7600, range: 15 },
  // 05：右の壁と手前の壁の角の柱の上（12-11 手前の角のカメラの絵で、横向きの代用をやめた）。見張る向きは部屋の奥の左
  { id: '05', x: 53.4, y: 14, px: 3544, py: 1003, mount: 'front_nw', a0: 210, sweep: 24, period: 8200, range: 13 },
]

/** 行き先のマス（冷蔵庫はそこに立ち止まると手に入る。書斎の入口は立ち止まって聞き取る） */
export const SNEAK_GOALS: Record<SneakPlace, { tiles: [number, number, number, number]; mark: P }> = {
  // 冷蔵庫（奥の壁のくぼみ、横 26〜29）の扉の前。右端（横 28）は先客が立つ所（core/nightOut.ts の NIGHT_SPOT）
  fridge: { tiles: [26, 6, 27, 6], mark: { x: 26.5, y: 6 } },
  study: { tiles: [19, 14, 20, 15], mark: { x: 19.5, y: 14.6 } },
};

/** カメラ 1 台の今の様子 */
export interface CamState {
  /** 首振りの位相（ラジアン）と、いまの向き（度） */
  ph: number;
  a: number;
  /** 首振りを止めてこちらを追っている残りと、次に止まれるまで（ミリ秒） */
  alert: number;
  alertCd: number;
  /** 止まっている残り（ミリ秒。ロザリーのポーズ） */
  stun: number;
}

export interface SneakState {
  day: number;
  cams: CamState[];
  buddy: NpcId | null;
  /** 済ませたゴール（冷蔵庫・書斎・会った人のいる部屋） */
  found: string[];
  /** その夜に起きている人（core/nightOut.ts） */
  plan?: NightPlan;
  /** リビングに入ってからの時間（ミリ秒。部屋から戻るたびに 0 から） */
  inRoom?: number;
  /** 見つかりかけの度合い（0〜1）と、いちばん高かった値（翌朝の番組で「怪しい影」を流すか） */
  meter: number;
  peak?: number;
  /** 最後にこちらを映したカメラ（番号の添字） */
  by?: number;
  /** ロザリーの足止めを使ったか */
  saved: boolean;
  /** リビングへ入ってからの時間（ミリ秒）。0 はまだ廊下 */
  t: number;
}

const freshCams = (s: GameState): CamState[] => {
  const rng = Rng.derive(s.seed, `sneakCam:${s.day}`);
  return SNEAK_CAMS.map((c) => {
    const ph = rng.next() * Math.PI * 2;
    return { ph, a: c.a0 + c.sweep * Math.sin(ph), alert: 0, alertCd: 0, stun: 0 };
  });
};

export const sneakOf = (s: GameState): SneakState | undefined => {
  const x = s.sneak;
  if (!x || x.day !== s.day || s.phase !== 'curfew') return undefined;
  // 見回りロボットの頃のセーブ（12-10 より前）：カメラの状態を作り直す
  if (!Array.isArray(x.cams) || x.cams.length !== SNEAK_CAMS.length) x.cams = freshCams(s);
  return x;
};

/** 抜け出しを始める（廊下で。まだリビングへは入っていない） */
export function startSneak(s: GameState, buddy: NpcId | null): SneakState {
  const st: SneakState = { day: s.day, cams: freshCams(s), buddy, found: [], plan: nightPlan(s, buddy), meter: 0, peak: 0, saved: false, t: 0, inRoom: 0 };
  s.sneak = st;
  noteRoam(s, st.plan); // その夜に起きている人は、翌朝の番組の廊下のカメラに映る
  return st;
}

/**
 * 抜け出しを終える（その夜はもう抜け出せない）。見つかった時は部屋へ戻されて、その夜は夜の訪問もできない。
 * 無事に廊下へ戻った時は、夜の訪問（個室での話）はまだできる（2026-12-03 本人：脱落があって機会が少ないので、抜け出しで個室の回数を使わない）
 */
export function endSneak(s: GameState, caught = false): void {
  delete s.sneak;
  if (caught) lifeOf(s).nightDay = s.day;
  s.flags[`sneak:${s.day}`] = true;
}

/** 首振りの速さの倍率 */
export const camPace = (st: SneakState): number => SNEAK.pace[Math.min(st.found.length, SNEAK.pace.length - 1)] * (st.buddy && sneakBuddyLines(st.buddy)?.slow ? SNEAK.slow : 1);

const angDiff = (a: number, b: number) => ((((a - b) % 360) + 540) % 360) - 180;

/** 視線が家具・壁にさえぎられずに届くか（付け根から hero の立つマスの手前まで調べる） */
function clearLine(grid: boolean[][], from: P, to: P): boolean {
  const dx = to.x - from.x, dy = to.y - from.y;
  const steps = Math.ceil(Math.hypot(dx, dy) / 0.2);
  for (let i = 1; i < steps; i++) {
    const x = Math.round(from.x + (dx * i) / steps), y = Math.round(from.y + (dy * i) / steps);
    if (x === Math.round(to.x) && y === Math.round(to.y)) break;
    if (grid[y]?.[x]) return false;
  }
  return true;
}

/** そのカメラに、いまその位置が映っているか（距離・扇形・真下の死角・家具の陰。止まっているカメラは映さない） */
export function camSees(st: SneakState, i: number, grid: boolean[][], hero: P): boolean {
  const c = SNEAK_CAMS[i], cs = st.cams[i];
  if (!c || !cs || cs.stun > 0) return false;
  const dx = hero.x - c.x, dy = hero.y - c.y;
  const d = Math.hypot(dx, dy);
  if (d > c.range || d < SNEAK.under) return false;
  if (Math.abs(angDiff((Math.atan2(dy, dx) * 180) / Math.PI, cs.a)) > SNEAK.half) return false;
  return clearLine(grid, c, hero);
}

/** いまその位置を映しているカメラ（添字。無ければ -1。近いカメラを先に） */
export function seenBy(st: SneakState, grid: boolean[][], hero: P): number {
  let best = -1, bd = Infinity;
  SNEAK_CAMS.forEach((c, i) => {
    if (!camSees(st, i, grid, hero)) return;
    const d = Math.hypot(hero.x - c.x, hero.y - c.y);
    if (d < bd) { bd = d; best = i; }
  });
  return best;
}

export type SneakEvent = { kind: 'caught'; cam: number } | { kind: 'saved'; cam: number } | { kind: 'alert'; cam: number } | { kind: 'found'; place: SneakPlace };

/** その夜のリビングの中のゴール（冷蔵庫は毎晩。書斎は密談の夜だけ） */
export const goalsOf = (st: SneakState): SneakPlace[] => SNEAK_PLACES.filter((p) => p === 'fridge' || !!st.plan?.study);

/** 行き先のマスの上にいるか（まだ済ませていない行き先） */
export function goalAt(st: SneakState, hero: P): SneakPlace | null {
  const x = Math.round(hero.x), y = Math.round(hero.y);
  for (const p of goalsOf(st)) {
    const [x0, y0, x1, y1] = SNEAK_GOALS[p].tiles;
    if (!st.found.includes(p) && x >= x0 && x <= x1 && y >= y0 && y <= y1) return p;
  }
  return null;
}

/** カメラの首を進める（止まっている間は動かない。こちらを追っている間は look の方を向く） */
function advance(st: SneakState, dt: number, look?: P): void {
  const pace = camPace(st);
  SNEAK_CAMS.forEach((c, i) => {
    const cs = st.cams[i];
    if (cs.stun > 0) { cs.stun = Math.max(0, cs.stun - dt); return; }
    cs.alertCd = Math.max(0, cs.alertCd - dt);
    let want: number;
    if (cs.alert > 0) {
      cs.alert = Math.max(0, cs.alert - dt);
      want = look ? (Math.atan2(look.y - c.y, look.x - c.x) * 180) / Math.PI : cs.a;
      // 首振りの範囲の外へは向かない（壁の中を見ることはない）
      const off = angDiff(want, c.a0);
      if (Math.abs(off) > c.sweep + SNEAK.half) want = c.a0 + Math.sign(off) * (c.sweep + SNEAK.half);
    } else {
      cs.ph += ((dt / c.period) * Math.PI * 2) * pace;
      want = c.a0 + c.sweep * Math.sin(cs.ph);
    }
    const diff = angDiff(want, cs.a);
    const max = (SNEAK.turn * dt) / 1000;
    cs.a += Math.abs(diff) <= max ? diff : Math.sign(diff) * max;
  });
}

/** 主人公がリビングの外（明かりの部屋）にいる間も、カメラは首を振り続ける。戻ってきた時は入ってすぐと同じく少しの間は見つからない */
export function sneakAway(s: GameState, dt: number): void {
  const st = sneakOf(s);
  if (!st || st.t <= 0) return;
  for (const cs of st.cams) cs.alert = 0;
  st.meter = 0;
  st.inRoom = 0;
  st.plan && (st.plan.listen = 0);
  advance(st, dt);
}

/**
 * 1 コマ進める（主人公がリビングにいる間だけ呼ぶ）。hero は主人公の位置（歩いている途中は小数）、still は立ち止まっているか。
 * 起きたことを 1 つ返す（見つかった・足止めした・行き先に着いた）。
 */
export function sneakStep(s: GameState, dt: number, grid: boolean[][], hero: P, still: boolean): SneakEvent | null {
  const st = sneakOf(s);
  if (!st) return null;
  st.t += dt;
  st.inRoom = (st.inRoom ?? 0) + dt;
  const armed = st.inRoom > SNEAK.grace;
  const was = armed ? seenBy(st, grid, hero) : -1;
  advance(st, dt, was >= 0 ? hero : undefined);
  const cam = armed ? seenBy(st, grid, hero) : -1;
  if (cam >= 0) {
    const c = SNEAK_CAMS[cam];
    const k = Math.min(1, Math.max(0, (Math.hypot(hero.x - c.x, hero.y - c.y) - 2) / (c.range - 2)));
    st.meter += dt / (SNEAK.fillNear + (SNEAK.fillFar - SNEAK.fillNear) * k);
    st.by = cam;
  } else st.meter = Math.max(0, st.meter - dt / SNEAK.drain);
  st.peak = Math.max(st.peak ?? 0, Math.min(1, st.meter));
  if (st.meter >= 1) {
    const by = st.by ?? 0;
    // ロザリーは 1 回だけ、カメラの前に出てポーズを取り、そのカメラを止める
    if (st.buddy && sneakBuddyLines(st.buddy)?.act && !st.saved) {
      st.saved = true;
      st.meter = 0;
      for (const cs of st.cams) cs.alert = 0;
      st.cams[by].stun = SNEAK.stun;
      return { kind: 'saved', cam: by };
    }
    st.meter = 1;
    return { kind: 'caught', cam: by };
  }
  // 映りかけ：ピッと鳴って、そのカメラが首振りを止めてこちらを追う（その間に陰へ入れば助かる）
  if (cam >= 0 && st.meter >= SNEAK.alertAt) {
    const cs = st.cams[cam];
    if (!cs.alert && !cs.alertCd) {
      cs.alert = SNEAK.alert;
      cs.alertCd = SNEAK.alert + SNEAK.alertCd;
      return { kind: 'alert', cam };
    }
  }
  const place = goalAt(st, hero);
  if (place === 'fridge' && still) { st.found.push(place); return { kind: 'found', place }; }
  if (place === 'study' && st.plan) {
    // 書斎の入口：立ち止まっている間だけ聞き取れる。動くと最初から
    st.plan.listen = still ? st.plan.listen + dt : 0;
    if (st.plan.listen >= NIGHT.listenMs) { st.found.push(place); st.plan.listen = 0; return { kind: 'found', place }; }
  } else if (st.plan) st.plan.listen = 0;
  return null;
}

/**
 * カメラの光の形（床の上の点。家具・壁に当たった所で切る）。画面の描画と確認用。a は向き（度）、n は細かさ
 */
export function camFan(grid: boolean[][], c: CamDef, a: number, n = 22, half: number = SNEAK.half): P[] {
  const out: P[] = [];
  for (let i = 0; i <= n; i++) {
    const r = ((a - half + (2 * half * i) / n) * Math.PI) / 180;
    let d = 0;
    while (d < c.range) {
      const nx = Math.round(c.x + Math.cos(r) * (d + 0.2)), ny = Math.round(c.y + Math.sin(r) * (d + 0.2));
      if (grid[ny]?.[nx] !== false) break;
      d += 0.2;
    }
    out.push({ x: c.x + Math.cos(r) * d, y: c.y + Math.sin(r) * d });
  }
  return out;
}
