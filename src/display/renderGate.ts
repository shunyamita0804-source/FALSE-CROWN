import Phaser from 'phaser';

/**
 * 描き直しの間引き（電池の減りと発熱を抑える。2026-12-04 本人の実機：試遊中に電池の減りが早く、本体が熱くなる）。
 *
 * これまでは、画面に何の変化が無くても（会話・メニュー・競技の画面の裏、タイトル、立ち止まっている間も）
 * キャンバス全体を毎コマ（1 秒に 60 回）描き直していた。ゲームの進行（update）は今まで通り毎コマ回し、
 * 描き直しだけを「見た目が変わったコマ」に絞る。
 *
 * - 人やカメラが動いている：毎コマ描く（歩き・演出のなめらかさは変えない）
 * - 光の明滅など、ゆっくりした飾りの変化だけ：30 コマ／秒（画面の上に会話・メニューなどが開いている間は 15 コマ／秒）
 * - 何も変わらない、または不透明な画面（競技・説明・結果など）でフィールドが全く見えない：描かない
 *   （取りこぼしの保険に 1 秒に 1 回だけ描く。不透明な画面が閉じたコマは必ず描く）
 *
 * 描かないコマでも、ゲームの PRE_RENDER / POST_RENDER の知らせは出す（館内スクリーンの位置合わせなどが使う）。
 */
export interface RenderGateHooks {
  /** 人やカメラの動きを表す値。前のコマと違えば「動いている」とみなして毎コマ描く */
  motionKey: () => number;
  /**
   * 画面の上に何が開いているか。none＝何も無い、dim＝会話・メニュー・確認など（フィールドが透けて見える）、
   * opaque＝フィールドが全く見えない画面（競技・説明・結果など、不透明な背景の画面）
   */
  covered: () => 'none' | 'dim' | 'opaque';
}

export interface RenderGateStats {
  /** 描いたコマ／回したコマ（起動からの通算） */
  drawn: number;
  steps: number;
  /** 描いた理由ごとの回数（確認用） */
  why: Record<'forced' | 'floor' | 'motion' | 'texture' | 'ambient', number>;
  /** 判定（見た目の変化の確かめ）とゲームの進行（update）にかかった時間の通算（ミリ秒） */
  gateMs: number;
  updateMs: number;
}

export const renderStats: RenderGateStats = { drawn: 0, steps: 0, why: { forced: 0, floor: 0, motion: 0, texture: 0, ambient: 0 }, gateMs: 0, updateMs: 0 };

let forced = 0;
/** 次のコマを必ず描かせる（形の変わらない画像の中身を描き替えた時など） */
export function requestRender(frames = 1): void {
  forced = Math.max(forced, frames);
}

let smooth = false;
/** このコマの変化は、飾りだけでも間を空けずに描かせる（なめらかに動く演出の間、毎コマ呼ぶ）。見た目が前と同じコマは描かない */
export function requestSmooth(): void {
  smooth = true;
}

const NUM_PROPS = ['x', 'y', 'scaleX', 'scaleY', 'rotation', 'alpha', 'depth', 'originX', 'originY', 'width', 'height', 'tintTopLeft', 'tintBottomRight', 'fillColor', 'fillAlpha', 'strokeColor', 'strokeAlpha', 'lineWidth', 'scrollFactorX', 'scrollFactorY', 'tint', 'tintMode', 'radius'] as const;

// 文字列の簡単な散らし（FNV-1a の一部）
function mixStr(h: number, s: string): number {
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h;
}
function mixNum(h: number, n: number): number {
  // 小数も含めて区別する（座標の細かな動きを取りこぼさない）
  return Math.imul(h ^ ((n * 1000) | 0), 16777619) ^ (n > 1e6 || n < -1e6 ? (n / 1e6) | 0 : 0);
}

type AnyObj = Phaser.GameObjects.GameObject & Record<string, unknown>;

function hashObject(h: number, o: AnyObj): number {
  const visible = o.visible !== false;
  h = mixNum(h, visible ? 1 : 0);
  if (!visible) return h;
  for (const k of NUM_PROPS) {
    const v = o[k];
    // 透明度は画面に出る細かさ（1/255）で比べる。ゆっくり近づき続けて止まらない値（0.99999…）で描き続けないように
    if (typeof v === 'number') h = mixNum(h, k === 'alpha' || k === 'fillAlpha' || k === 'strokeAlpha' ? Math.round(v * 255) : v);
  }
  if (typeof o.blendMode === 'number') h = mixNum(h, o.blendMode);
  else if (typeof o.blendMode === 'string') h = mixStr(h, o.blendMode);
  // 切り抜き（setCrop）
  const crop = o._crop as { x: number; y: number; width: number; height: number } | undefined;
  if (o.isCropped && crop) { h = mixNum(h, crop.x); h = mixNum(h, crop.y); h = mixNum(h, crop.width); h = mixNum(h, crop.height); }
  if (o.flipX) h = mixNum(h, 7);
  if (o.flipY) h = mixNum(h, 11);
  const tex = o.texture as { key?: string } | undefined;
  if (tex?.key) h = mixStr(h, tex.key);
  const frame = o.frame as { name?: string | number; cutX?: number; cutY?: number; cutWidth?: number; cutHeight?: number } | undefined;
  if (frame) {
    h = mixStr(h, String(frame.name));
    h = mixNum(h, (frame.cutX ?? 0) + (frame.cutY ?? 0) * 7 + (frame.cutWidth ?? 0) * 13 + (frame.cutHeight ?? 0) * 17);
  }
  if (typeof o.text === 'string') h = mixStr(h, o.text);
  const style = o.style as { color?: string; backgroundColor?: string; fontSize?: string; stroke?: string } | undefined;
  if (style && typeof style.color === 'string') h = mixStr(h, `${style.color}|${style.backgroundColor ?? ''}|${style.fontSize ?? ''}|${style.stroke ?? ''}`);
  // 図形を描く Graphics：命令の中身（数）を全部混ぜる
  const cmd = o.commandBuffer as unknown[] | undefined;
  if (Array.isArray(cmd)) {
    h = mixNum(h, cmd.length);
    for (const c of cmd) h = typeof c === 'number' ? mixNum(h, c) : h;
  }
  const mask = o.mask as { geometryMask?: AnyObj } | undefined;
  if (mask?.geometryMask) h = hashObject(h, mask.geometryMask);
  // 入れ物（Container）の中身
  const list = (o as unknown as { list?: AnyObj[] }).list;
  if (Array.isArray(list)) for (const c of list) h = hashObject(h, c);
  return h;
}

function hashScene(h: number, scene: Phaser.Scene): number {
  if (!scene.sys.isActive() || !scene.sys.isVisible()) return mixNum(h, 3);
  for (const cam of scene.cameras.cameras) {
    h = mixNum(h, cam.scrollX); h = mixNum(h, cam.scrollY); h = mixNum(h, cam.zoom); h = mixNum(h, (cam as unknown as { rotation?: number }).rotation ?? 0);
    h = mixNum(h, cam.alpha); h = mixNum(h, cam.x); h = mixNum(h, cam.y); h = mixNum(h, cam.width); h = mixNum(h, cam.height);
    h = mixNum(h, cam.visible ? 1 : 0);
    const fx = cam as unknown as { fadeEffect?: { isRunning: boolean; alpha: number; isComplete?: boolean }; flashEffect?: { isRunning: boolean; alpha: number }; shakeEffect?: { isRunning: boolean } };
    if (fx.fadeEffect) { h = mixNum(h, fx.fadeEffect.alpha); h = mixNum(h, fx.fadeEffect.isRunning ? 1 : 0); h = mixNum(h, fx.fadeEffect.isComplete ? 1 : 0); }
    if (fx.flashEffect?.isRunning) { h = mixNum(h, fx.flashEffect.alpha); }
    if (fx.shakeEffect?.isRunning) return NaN; // 揺れの間は毎コマ描く
  }
  for (const o of scene.children.list as AnyObj[]) h = hashObject(h, o);
  return h;
}

export function installRenderGate(game: Phaser.Game, hooks: RenderGateHooks): void {
  let lastSig = NaN;
  let lastMotion = NaN;
  let lastDraw = -1e9;
  let dirtyTextures = false;
  let lastCover: 'none' | 'dim' | 'opaque' = 'none';
  // 画像の中身の描き替え（名札・光の形など）や、新しい画像の追加は、形の値に出ないので印を付ける
  const canvasProto = Phaser.Textures.CanvasTexture.prototype as unknown as { refresh: (...a: unknown[]) => unknown };
  const refresh = canvasProto.refresh;
  canvasProto.refresh = function (this: unknown, ...a: unknown[]) { dirtyTextures = true; return refresh.apply(this, a); };
  game.textures.on(Phaser.Textures.Events.ADD, () => { dirtyTextures = true; });
  game.scale.on(Phaser.Scale.Events.RESIZE, () => requestRender(2));

  const shouldDraw = (time: number): boolean => {
    let sig = mixNum(2166136261, game.scale.gameSize.width);
    sig = mixNum(sig, game.scale.gameSize.height);
    for (const sc of game.scene.scenes) sig = hashScene(sig, sc);
    const motion = hooks.motionKey();
    const moved = motion !== lastMotion;
    lastMotion = motion;
    const changed = Number.isNaN(sig) || sig !== lastSig || dirtyTextures;
    lastSig = sig;
    const since = time - lastDraw;
    const W = renderStats.why;
    const cover = hooks.covered();
    // 不透明な画面が閉じた（フィールドがまた見える）コマは、すぐ今の姿を描く
    if (cover !== lastCover && lastCover === 'opaque') forced = Math.max(forced, 1);
    lastCover = cover;
    const flowing = smooth;
    smooth = false;
    if (forced > 0) { forced--; W.forced++; return true; }
    if (cover === 'opaque') return since >= 1000 && !!++W.floor;
    if (!changed) return since >= 1000 && !!++W.floor;
    if (moved || flowing) return !!++W.motion;
    if (dirtyTextures) return !!++W.texture;
    // 飾りの変化だけ：間を空けて描く。ちょうど 60 コマの端末で 2 コマに 1 回になるよう、少し手前で許す
    return since >= (cover === 'dim' ? 1000 / 15 : 1000 / 30) - 4 && !!++W.ambient;
  };

  const g = game as unknown as {
    pendingDestroy: boolean; isPaused: boolean; runDestroy: () => void;
    events: Phaser.Events.EventEmitter; scene: Phaser.Scenes.SceneManager; renderer: Phaser.Renderer.WebGL.WebGLRenderer | Phaser.Renderer.Canvas.CanvasRenderer;
    step: (time: number, delta: number) => void;
  };
  const E = Phaser.Core.Events;
  g.step = function (time: number, delta: number): void {
    if (g.pendingDestroy) return g.runDestroy();
    if (g.isPaused) return;
    const ev = g.events;
    ev.emit(E.PRE_STEP, time, delta);
    ev.emit(E.STEP, time, delta);
    const t0 = performance.now();
    g.scene.update(time, delta);
    const t1 = performance.now();
    ev.emit(E.POST_STEP, time, delta);
    const renderer = g.renderer;
    renderStats.steps++;
    const draw = !!renderer && shouldDraw(time);
    renderStats.updateMs += t1 - t0;
    renderStats.gateMs += performance.now() - t1;
    if (!draw) {
      ev.emit(E.PRE_RENDER, renderer, time, delta);
      ev.emit(E.POST_RENDER, renderer, time, delta);
      return;
    }
    dirtyTextures = false;
    lastDraw = time;
    renderStats.drawn++;
    renderer.preRender();
    ev.emit(E.PRE_RENDER, renderer, time, delta);
    g.scene.render(renderer as never);
    renderer.postRender();
    ev.emit(E.POST_RENDER, renderer, time, delta);
  };
}
