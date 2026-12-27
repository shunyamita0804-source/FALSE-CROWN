/**
 * クラウン・バンク（docs/cbank.md）の大画面の中継と、主人公が受付室の奥を歩く場面。
 * canvas に部屋と小さい絵、その上に独り言・アップの絵・帳簿を重ねる。画面は 844×390 の台紙で作り、cbank.ts が全体を拡大する。
 *
 * 見せ方（2026-12-23 本人「バラエティ版の方が良かった」「コメントは中身をバラエティっぽくしないで戻す」）：
 * 寄り・切り返し・見ている人の顔と一言・落ちる時の叫びは入れる。見ている人の一言は、その場で本当に言いそうな短い言葉だけ。
 * 番組風の字幕・ツッコミ・オチは入れない。落ちた後は、開いた床だけを静かに映す。
 */
import { Sound, type SeName } from '../../audio/audio';
import { assetUrl, charFolder } from '../../assets/registry';
import type { CharId } from '../../data/characters';
import type { CbankLedger, CbankRec } from '../../matches/cbank';
import { t } from '../../i18n/i18n';
import { footLanded, WALK_START_PX, walkFrame } from '../../world/walk';
import { h } from '../dom';
import { faceUrl, portraitUrl } from '../art';
import { swapFace } from '../loading';

export const CBK_W = 844, CBK_H = 390;

// ---------- 時間。画面の上に別の窓が開いている間・裏に回っている間は止まる ----------
export interface CbkClock {
  /** 待つ。押すと飛ばせる（skip を false にすると飛ばせない） */
  wait(ms: number, skip?: boolean): Promise<void>;
  /** 台詞・知らせを読む間：押すまで待つ（mark＝「押して次へ」の印）。早送りの間だけ、ms 後に自動で進む */
  read(ms: number, mark?: HTMLElement, auto?: boolean): Promise<void>;
  tween(ms: number, fn: (k: number) => void, ease?: keyof typeof EASE): Promise<void>;
  hurry(): void;
  onFrame(f: (dt: number) => void): () => void;
  now(): number;
  rate: number;
  stop(): void;
}
const EASE = { io: (k: number) => (k < 0.5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2), out: (k: number) => 1 - (1 - k) ** 3, in: (k: number) => k * k, lin: (k: number) => k };
/** 確認の台本が付ける速さ（ふだんは 1） */
const devRate = () => (window as unknown as { __cbkRate?: number }).__cbkRate ?? 1;
export function cbkClock(paused: () => boolean): CbkClock {
  let vt = 0, last = performance.now(), skip = false, dead = false;
  const jobs = new Set<(now: number) => void>(), frames = new Set<(dt: number) => void>();
  const clock: CbkClock = {
    rate: 1,
    now: () => vt,
    hurry: () => { skip = true; },
    wait: (ms, can = true) => new Promise((r) => { skip = false; const t0 = vt, f = (n: number) => { if ((can && skip) || n - t0 >= ms) { skip = false; jobs.delete(f); r(); } }; jobs.add(f); }),
    read: (ms, mark, auto = false) => new Promise((r) => {
      skip = false; const t0 = vt, w0 = performance.now(); if (mark) mark.hidden = false;
      const f = (n: number) => {
        // 出た直後の押しは、前の場面への押しなので数えない
        if (skip && performance.now() - w0 < 250) skip = false;
        if (!skip && !((auto || clock.rate > 1 || devRate() > 1) && n - t0 >= ms)) return;
        skip = false; if (mark) mark.hidden = true; jobs.delete(f); r();
      };
      jobs.add(f);
    }),
    tween: (ms, fn, ease = 'io') => new Promise((r) => { const t0 = vt, f = (n: number) => { const k = Math.min(1, (n - t0) / Math.max(1, ms)); fn(EASE[ease](k)); if (k >= 1) { jobs.delete(f); r(); } }; jobs.add(f); }),
    onFrame: (f) => { frames.add(f); return () => { frames.delete(f); }; },
    stop: () => { dead = true; jobs.clear(); frames.clear(); },
  };
  const loop = (now: number) => {
    if (dead) return;
    const d = paused() ? 0 : Math.min(50, now - last) * clock.rate * devRate();
    last = now; vt += d;
    for (const f of [...jobs]) f(vt);
    for (const f of [...frames]) f(d);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  return clock;
}

// ---------- 絵 ----------
const IMG = new Map<string, HTMLImageElement | Promise<HTMLImageElement | null>>();
/** 絵を取り寄せる。無い絵は null（描かずに進む） */
function load(path: string): Promise<HTMLImageElement | null> {
  const hit = IMG.get(path);
  if (hit) return Promise.resolve(hit);
  const url = assetUrl(path);
  if (!url) return Promise.resolve(null);
  const p = new Promise<HTMLImageElement | null>((r) => { const i = new Image(); i.onload = () => { IMG.set(path, i); r(i); }; i.onerror = () => { IMG.delete(path); r(null); }; i.src = url; });
  IMG.set(path, p);
  return p;
}
/** 競技が終わったら絵を手放す（持ったままだと、部屋と人の絵の分のメモリが大会の最後まで残る） */
export const releaseCbkArt = (): void => IMG.clear();
const im = (path: string): HTMLImageElement | null => { const i = IMG.get(path); return i instanceof HTMLImageElement ? i : null; };

export type RoomId = 'recep' | 'doors' | 'vault' | 'b';
const ROOM: Record<RoomId, { bg: string; w: number; h: number }> = {
  recep: { bg: 'cbank/r_recep', w: 1280, h: 720 }, doors: { bg: 'cbank/r_doors', w: 1280, h: 720 }, vault: { bg: 'cbank/r_a', w: 1536, h: 1024 }, b: { bg: 'cbank/r_b', w: 1536, h: 1024 },
};
const PROPS = { desk: 'props/vault/reading_desk', safes: [1, 2, 3].map((n) => ['closed', 'gold', 'empty'].map((k) => `cbank/safe${n}_${k}`)), trap: [0, 1, 2, 3, 4].map((n) => `cbank/trap_${n}`), doorsOpen: 'cbank/r_doors_open', coin: 'ui/v11/life/item_gold_coin', a: 'cbank/plaque_a', b: 'cbank/plaque_b' };
/** 扉（A・B）の場所。扉の前の部屋の絵の座標 */
const DOOR = [{ x: 386, y: 62, w: 162, h: 219 }, { x: 741, y: 62, w: 163, h: 219 }];
export const DOOR_X = [467, 822];
/** B の3段の金庫の場所 */
export const SAFE_X = [496, 768, 1040];
/** A の部屋の、大きな金庫の扉の前と、右の柱にある投入口 */
export const VAULT = { x: 830, y: 316 };
/** A の部屋の、丸い扉の横の中央 */
export const VAULT_DOOR_X = 775;
export const SLOT = { x: 960, y: 193 };
/** 受付室の床の落とし穴（扉の正面）。b＝穴の手前のふち */
const HOLE = { x: 545, y: 346, w: 190, h: 162, b: 502 };
export const STAND = { x: 640, y: 432 };
const BODY = 0.65;

export type Dir = 'down' | 'up' | 'left' | 'right';
interface Actor { id: CharId; x: number; y: number; dir: Dir; walk: boolean; ph: number; /** 歩いた長さ（足の動きと足音） */ dist: number; s: number; oy: number; sink: boolean; fade: number }
interface Coin { x0: number; y0: number; x: number; y: number; to: { x: number; y: number }; t: number; d: number; h: number }

export interface CbkEnv {
  clock: CbkClock;
  gender: 'm' | 'f';
  name: (id: CharId) => string;
  /** 人ごとの台詞（場面の名前で1つ選ぶ） */
  line: (id: CharId, key: string, vars?: Record<string, string | number>) => string;
  vo: (id: CharId, scene: string, text: string, expr?: string) => void;
}
export type CbkScene = ReturnType<typeof createCbkScene>;

export function createCbkScene(env: CbkEnv) {
  const { clock } = env, { wait, tween } = clock;
  const nx = h('div', { class: 'cbk-nx live' }, '▼'); nx.hidden = true;
  const read = (ms: number) => clock.read(ms, nx);
  const se = (n: SeName, volume = 1) => Sound.se(n, { volume });
  /** 心臓の音（短い低音を2つ） */
  const beat = () => { Sound.beep(130, { dur: 0.16, volume: 2.4, type: 'sine', slideTo: 55 }); Sound.beep(112, { dur: 0.2, volume: 2, type: 'sine', slideTo: 48, at: 0.23 }); };

  const cv = h('canvas', { class: 'cbk-cv' }) as HTMLCanvasElement, cx = cv.getContext('2d')!;
  const rec = h('b'), where = h('span'), who = h('span'), potn = h('b', null, '0'), pocn = h('b', null, '0');
  const pot = h('span', null, h('img', { src: assetUrl('ui/icons/sl_safe') ?? '', alt: '' }), t('cbank.hud.vault'), potn), pocket = h('span', { class: 'cbk-pocket' }, t('cbank.hud.pocket'), pocn);
  const lt = h('div', { class: 'cbk-lt' }, rec, where), lr = h('div', { class: 'cbk-lr' }, who, pot, pocket);
  const cutImg = h('img', { alt: '' }) as HTMLImageElement, cut = h('div', { class: 'cbk-cut' }, h('div', null, cutImg)), cutsay = h('div', { class: 'cbk-box cbk-cutsay' }), ledc = h('div', { class: 'cbk-ledc' });
  const obs = h('div', { class: 'cbk-obs' }), scream = h('div', { class: 'cbk-scream' }), mono = h('div', { class: 'cbk-box cbk-mono' }), telop = h('div', { class: 'cbk-box cbk-telop' }), eyes = h('div', { class: 'cbk-eyes' });
  const ff = h('button', { type: 'button', class: 'cbk-ff', onclick: () => { clock.rate = clock.rate > 1 ? 1 : 3; ff.classList.toggle('on', clock.rate > 1); clock.hurry(); } }, t('cbank.ff'));
  const el = h('div', { class: 'cbk-live', onpointerdown: (e: Event) => { if (!(e.target as HTMLElement).closest('button')) clock.hurry(); } }, cv, h('div', { class: 'cbk-shade' }), eyes, cut, lt, lr, cutsay, ledc, obs, mono, telop, scream, ff, nx);
  const show = (e: HTMLElement, on: boolean) => { e.hidden = !on; };

  /** 舞台の外へはみ出して描く幅（左・右・上下） */
  const out = { l: 0, r: 0, y: 0 };
  const S = { room: 'recep' as RoomId, cam: { x: 640, y: 360, z: 0.8 }, act: null as Actor | null, door: [0, 0], safe: [0, 0, 0], pile: [1, 1, 1], trap: 0, dark: 0, spot: 0, coins: [] as Coin[], view: { x: 0, y: 0, z: 1 }, shake: 0 };
  const sheet = (id: CharId, k: 'stand' | 'walk') => `characters/${charFolder(id, env.gender)}/${k}@2x`;

  // ---- 描く ----
  function person(a: Actor): void {
    const i = im(sheet(a.id, a.walk ? 'walk' : 'stand')) ?? im(sheet(a.id, 'stand'));
    if (!i || a.fade <= 0) return;
    const col = { down: 0, up: 1, left: 2, right: 3 }[a.dir], s = BODY * a.s;
    cx.save(); cx.globalAlpha = a.fade;
    if (!a.sink) { cx.fillStyle = 'rgba(8,6,16,.36)'; cx.beginPath(); cx.ellipse(a.x, a.y + 1, 34, 9, 0, 0, 7); cx.fill(); }
    cx.translate(a.x, a.y + a.oy); cx.scale(s, s * (a.walk ? 1 : 1 + Math.sin(a.ph * 2.4) * 0.006));
    cx.drawImage(i, (a.walk ? walkFrame(a.dist) : col) * 192, (a.walk ? col : 0) * 256, 192, 256, -96, -240, 192, 256);
    cx.restore();
  }
  /** 扉の奥の部屋と、床にこぼれる明かり */
  function doorway(k: number, d: number): void {
    const g = im(PROPS.doorsOpen);
    if (d <= 0 || !g) return;
    const r = DOOR[k], c = k ? '190,30,34' : '232,176,84', R = ROOM.doors, sx = g.width / R.w, sy = g.height / R.h;
    cx.drawImage(g, r.x * sx, r.y * sy, r.w * sx, r.h * sy, r.x, r.y, r.w, r.h);
    cx.save(); const f = cx.createRadialGradient(r.x + r.w / 2, r.y + r.h + 20, 8, r.x + r.w / 2, r.y + r.h + 20, 190); f.addColorStop(0, `rgba(${c},${0.42 * d})`); f.addColorStop(1, `rgba(${c},0)`);
    cx.translate(0, (r.y + r.h) * 0.62); cx.scale(1, 0.38); cx.fillStyle = f; cx.fillRect(r.x - 130, r.y + r.h - 10, r.w + 260, 420); cx.restore();
    // 開ききる所で、開いた扉の絵（板・奥・床の光）へ入れ替える。A は左半分、B は右半分
    const full = opened(d);
    if (full > 0) { cx.save(); cx.globalAlpha = full; cx.drawImage(g, k ? g.width / 2 : 0, 0, g.width / 2, g.height, k ? R.w / 2 : 0, 0, R.w / 2, R.h); cx.restore(); }
  }
  const opened = (d: number) => Math.max(0, Math.min(1, (d - 0.82) / 0.18));
  // 扉の板：右の柱が蝶つがい。厚みのある板1枚が、部屋の側（手前）へ開く
  function leaf(k: number, d: number): void {
    const g = im(ROOM.doors.bg);
    if (d <= 0 || !g) return;
    const r = DOOR[k], a = d * 1.42, w = Math.cos(a), sk = Math.sin(a) * 0.34, th = 1 / Math.max(0.3, w);
    cx.save(); cx.globalAlpha = 1 - opened(d); cx.translate(r.x + r.w, r.y); cx.transform(w, -sk, 0, 1, 0, 0);
    cx.fillStyle = '#3a1c0c'; cx.fillRect(-r.w - 7 * th, 0, 9 * th, r.h);
    cx.drawImage(g, r.x, r.y, r.w, r.h, -r.w, 0, r.w, r.h); cx.fillStyle = `rgba(0,0,0,${0.4 * d})`; cx.fillRect(-r.w, 0, r.w, r.h); cx.restore();
  }
  /** 受付室の床の落とし穴。閉じている時も床の印として見えていて、2枚の床板が下へ折れて開く */
  function hole(k: number): void {
    const g = im(PROPS.trap[Math.round(k * (PROPS.trap.length - 1))]);
    if (g) cx.drawImage(g, HOLE.x, HOLE.y, HOLE.w, HOLE.h);
  }
  function safes(): void {
    SAFE_X.forEach((x, i) => {
      const o = S.safe[i], w = 216, H = 155, y = 338 - H, [closed, gold, empty] = PROPS.safes[i], img = im(o ? empty : closed), full = im(gold);
      if (!img) return;
      cx.fillStyle = 'rgba(0,0,0,.45)'; cx.fillRect(x - w / 2 + 6, 334, w - 12, 9); cx.drawImage(img, x - w / 2, y, w, H);
      if (o) {
        // 中は金貨の山（取ると減る）
        if (full && S.pile[i] > 0) { cx.save(); cx.globalAlpha = S.pile[i]; cx.drawImage(full, x - w / 2, y, w, H); cx.restore(); }
        const g = cx.createRadialGradient(x + 36, y + 80, 4, x + 36, y + 80, 90); g.addColorStop(0, `rgba(255,204,96,${0.26 * S.pile[i]})`); g.addColorStop(1, 'rgba(255,204,96,0)'); cx.fillStyle = g; cx.fillRect(x - 60, y - 20, 200, 200);
      }
      cx.fillStyle = o ? '#f0c860' : '#c8b48a'; cx.font = '700 26px "Hiragino Mincho ProN","Yu Mincho","Noto Serif JP",serif'; cx.textAlign = 'center'; cx.shadowColor = '#000'; cx.shadowBlur = 6;
      cx.fillText(t('cbank.tier', { n: i + 1 }), x, Math.max(y - 14, S.view.y + 38 / S.view.z + 24)); cx.shadowBlur = 0;
    });
  }
  function desk(): void {
    const d = im(PROPS.desk);
    if (!d) return;
    cx.fillStyle = 'rgba(0,0,0,.3)'; cx.beginPath(); cx.ellipse(640, 372, 74, 9, 0, 0, 7); cx.fill(); cx.drawImage(d, 566, 294, 148, 81);
    cx.save(); cx.translate(640, 306); cx.fillStyle = '#efe2c0'; cx.strokeStyle = '#6a4a22'; cx.lineWidth = 2; cx.beginPath(); cx.moveTo(-34, -8); cx.lineTo(34, -8); cx.lineTo(40, 11); cx.lineTo(-40, 11); cx.closePath(); cx.fill(); cx.stroke();
    cx.strokeStyle = '#a8946a'; cx.lineWidth = 1; cx.beginPath(); cx.moveTo(0, -8); cx.lineTo(0, 11);
    for (let i = 0; i < 3; i++) { cx.moveTo(-30, -3 + i * 5); cx.lineTo(-6, -3 + i * 5); cx.moveTo(6, -3 + i * 5); cx.lineTo(31, -3 + i * 5); }
    cx.stroke(); cx.restore();
  }
  function draw(): void {
    const W = cv.width, H = cv.height, R = ROOM[S.room], g = im(R.bg), k = W / (CBK_W + out.l + out.r), c = S.cam, a = S.act;
    cx.setTransform(1, 0, 0, 1, 0, 0); cx.fillStyle = '#05060c'; cx.fillRect(0, 0, W, H);
    const vw = CBK_W / c.z, vh = CBK_H / c.z;
    let x = c.x - vw / 2, y = c.y - vh / 2;
    // 部屋の外の黒が見えないように止める（はみ出して描く分も数える）
    const keep = (v: number, size: number, room: number, a0: number, a1: number) => (size + (a0 + a1) / c.z > room ? (room - size + (a0 - a1) / c.z) / 2 : Math.max(a0 / c.z, Math.min(room - size - a1 / c.z, v)));
    x = keep(x, vw, R.w, out.l, out.r); y = keep(y, vh, R.h, out.y, out.y);
    if (S.shake > 0) { x += (Math.random() - 0.5) * S.shake; y += (Math.random() - 0.5) * S.shake; }
    const z = c.z * k;
    cx.setTransform(z, 0, 0, z, out.l * k - x * z, out.y * k - y * z); S.view = { x, y, z: c.z };
    if (g) cx.drawImage(g, 0, 0, R.w, R.h);
    if (S.room === 'recep') {
      hole(S.trap);
      if (a) { cx.save(); if (a.sink) { cx.beginPath(); cx.rect(0, -200, 1280, HOLE.b + 200); cx.clip(); } person(a); cx.restore(); }
    } else if (S.room === 'doors') {
      doorway(0, S.door[0]); doorway(1, S.door[1]);
      [PROPS.a, PROPS.b].forEach((n, i) => { const q = im(n); if (q && !S.door[i]) cx.drawImage(q, DOOR[i].x + DOOR[i].w / 2 - 34, 122, 68, 68); });
      const inn = !!a && a.y < 292;
      if (a && inn) { cx.save(); cx.beginPath(); for (const r of DOOR) cx.rect(r.x + 3, r.y, r.w - 6, r.h + 30); cx.rect(0, 286, 1280, 500); cx.clip(); person(a); cx.restore(); }
      leaf(0, S.door[0]); leaf(1, S.door[1]);
      if (a && !inn && a.y < 360) { person(a); desk(); } else { desk(); if (a && !inn) person(a); }
    } else { if (S.room === 'b') safes(); if (a) person(a); }
    const coin = im(PROPS.coin);
    if (coin) for (const q of S.coins) if (q.t > 0) { const f = Math.abs(Math.cos(q.t * 9 + q.x0)); cx.drawImage(coin, q.x - 10 * f, q.y - 10, 20 * f, 20); }
    cx.setTransform(k, 0, 0, k, out.l * k, out.y * k);
    const all = () => cx.fillRect(-out.l, -out.y, CBK_W + out.l + out.r, CBK_H + out.y * 2);
    if (S.spot > 0 && a) { const px = (a.x - x) * c.z, py = (a.y - 60 - y) * c.z, q = cx.createRadialGradient(px, py, 60, px, py, 330); q.addColorStop(0, 'rgba(0,0,0,0)'); q.addColorStop(1, `rgba(0,0,6,${S.spot})`); cx.fillStyle = q; all(); }
    if (S.dark > 0) { cx.fillStyle = `rgba(0,0,0,${S.dark})`; all(); }
  }
  clock.onFrame((ms) => {
    if (el.hidden) return;
    const dt = ms / 1000;
    S.shake = Math.max(0, S.shake - dt * 22);
    for (const c of S.coins) { c.t += dt; if (c.t < 0) continue; const k = Math.min(1, c.t / c.d); c.x = c.x0 + (c.to.x - c.x0) * k; c.y = c.y0 + (c.to.y - c.y0) * k - Math.sin(k * Math.PI) * c.h; }
    S.coins = S.coins.filter((c) => c.t < c.d);
    if (S.act) S.act.ph += dt;
    draw();
  });

  // ---- 動き ----
  const cam = (x: number, y: number, z: number, ms = 0, ease: 'io' | 'lin' = 'io'): Promise<void> => {
    const c = S.cam, f = { ...c };
    if (!ms) { Object.assign(c, { x, y, z }); return Promise.resolve(); }
    return tween(ms, (k) => { c.x = f.x + (x - f.x) * k; c.y = f.y + (y - f.y) * k; c.z = f.z + (z - f.z) * k; }, ease);
  };
  async function walk(x: number, y: number, sp = 190): Promise<void> {
    const a = S.act!, x0 = a.x, y0 = a.y, dx = x - x0, dy = y - y0, L = Math.hypot(dx, dy);
    if (L < 2) return;
    a.dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down'; a.walk = true;
    let at = 0;
    foot(a, 0, true);
    await tween((L / sp) * 1000, (k) => { a.x = x0 + dx * k; a.y = y0 + dy * k; foot(a, L * k - at); at = L * k; }, 'lin');
    a.walk = false;
  }
  /** 歩いた長さだけ足を動かし、足が床に着いたコマで足音を鳴らす。歩き出しは足を上げたコマから */
  function foot(a: Actor, len: number, start = false): void {
    const from = start ? WALK_START_PX : a.dist;
    a.dist = from + len;
    if (footLanded(from, a.dist)) se('step', 0.8);
  }
  const turn = (d: Dir) => { S.act!.dir = d; };
  const fade = (to: number, ms = 220) => { const f = S.dark; return tween(ms, (k) => { S.dark = f + (to - f) * k; }, 'lin'); };
  async function room(n: RoomId, at: { x: number; y: number; dir: Dir }, c: { x: number; y: number; z: number }): Promise<void> {
    await fade(1, 180);
    S.room = n; S.coins = []; S.spot = 0; Object.assign(S.act!, { walk: false, s: 1, oy: 0, sink: false, fade: 1 }, at); Object.assign(S.cam, c); where.textContent = t(`cbank.room.${n}`);
    await fade(0, 220);
  }
  const openDoor = (i: number, to = 1, ms = 520) => { se(to ? (i ? 'creak' : 'doorOpen') : 'doorClose', 0.8); const f = S.door[i]; return tween(ms, (k) => { S.door[i] = f + (to - f) * k; }); };
  const coinsTo = (from: { x: number; y: number }, to: { x: number; y: number }, n: number, height: number) => { for (let i = 0; i < n; i++) S.coins.push({ x0: from.x + (Math.random() - 0.5) * 30, y0: from.y, x: from.x, y: from.y, to: { x: to.x + (Math.random() - 0.5) * 16, y: to.y }, t: -i * 0.05, d: 0.5, h: height + Math.random() * 30 }); };
  const count = (e: HTMLElement, from: number, to: number, ms: number) => tween(ms, (k) => { e.textContent = String(Math.round(from + (to - from) * k)); }, 'out');
  const potTo = (v: number, ms = 700) => count(potn, Number(potn.textContent) || 0, v, ms);

  // ---- 重ねる物 ----
  const say = (text: string) => { telop.textContent = text; show(telop, !!text); };
  /** 独り言：頭の上に出す。押すまで残す */
  async function think(text: string): Promise<void> {
    if (!text) return;
    mono.textContent = text; show(mono, true);
    const a = S.act!, v = S.view, px = (a.x - v.x) * v.z, py = (a.y - 152 - v.y) * v.z, w = Math.min(440, mono.offsetWidth), top = py - mono.offsetHeight - 6, side = top < 38;   // 頭が上に寄っている時は、顔にかぶらないよう横に出す
    mono.style.left = `${Math.max(12, Math.min(CBK_W - w - 12, side ? px + 52 * S.cam.z : px - w / 2))}px`; mono.style.top = `${side ? Math.max(38, py + 14) : top}px`;
    await read(900 + text.length * 84); show(mono, false);
  }
  /** アップの絵（部屋をぼかした暗い背景） */
  const face = (id: CharId, ex: string, left = false) => { cut.className = `cbk-cut${left ? ' l' : ''}`; cutsay.classList.toggle('l', left); cut.style.setProperty('--bg', `url("${assetUrl(ROOM[S.room].bg)}")`); swapFace(cutImg, portraitUrl(id, ex), id); show(cut, true); cut.style.animation = 'none'; void cut.offsetWidth; cut.style.animation = ''; };
  /** アップの台詞。中継では押すまで残す（自分の番は時間を計っているので、長さに合わせて進む） */
  const faceSay = async (text: string) => { say(''); cutsay.textContent = text; show(cutsay, true); await wait(950 + text.length * 84); };
  const faceHold = async (text: string) => { say(''); cutsay.textContent = text; show(cutsay, true); await read(950 + text.length * 84); };
  const faceOff = () => { show(cut, false); show(cutsay, false); };
  /** 下に並ぶ、見ている人の顔。react＝1〜2人が、その場で思わず言う一言 */
  function setObs(ids: CharId[]): void { obs.replaceChildren(...ids.map((p) => h('div', { 'data-i': p }, h('img', { src: faceUrl(p), alt: '' })))); show(obs, ids.length > 0); }
  let reactN = 0;
  function react(key: string, n = 1): void {
    const me = ++reactN, all = [...obs.children] as HTMLElement[], used: number[] = [];
    for (const d of all) { d.querySelector('b')?.remove(); d.className = ''; }
    for (const d of all.filter((x) => x.dataset.i !== 'hero').sort(() => Math.random() - 0.5)) {
      const at = all.indexOf(d), id = d.dataset.i as CharId, text = env.line(id, key);
      if (used.length >= n) break;
      if (!text || used.some((u) => Math.abs(u - at) < 3)) continue;
      used.push(at); d.className = `on${at < 2 ? ' l' : at > all.length - 3 ? ' r' : ''}`; d.append(h('b', null, text));
      if (used.length === 1) env.vo(id, key, text);
    }
    void tween(2400, () => undefined, 'lin').then(() => { if (me === reactN) for (const d of all) { d.querySelector('b')?.remove(); d.className = ''; } });
  }
  /** 見ている人の顔の差し込み。1人が一言つぶやく */
  async function watching(ids: CharId[], ms: number, key = ''): Promise<void> {
    const three = [...ids].sort(() => Math.random() - 0.5).slice(0, 3), who = three.findIndex((p) => p !== 'hero');
    if (who < 0) return;
    const word = key ? env.line(three[who], key) : '';
    eyes.replaceChildren(...three.map((p, i) => h('div', null, h('img', { src: portraitUrl(p, ['wary', 'surprise', 'think'][i]), alt: '' }), i === who && key ? h('b', null, word) : null)));
    // 顔が読み込めてから出す（回線が遅いと、暗い枠だけが先に見えてしまう）
    await Promise.race([Promise.all([...eyes.querySelectorAll('img')].map((g) => g.decode().catch(() => undefined))), new Promise((r) => setTimeout(r, 1200))]);
    if (key) env.vo(three[who], key, word, ['wary', 'surprise', 'think'][who]); const keep = where.textContent; where.textContent = t('cbank.room.hall');
    show(eyes, true); await wait(ms); show(eyes, false); where.textContent = keep;
  }
  /** 帳簿の大写し：書いていく所を見せる */
  async function write(led: CbankLedger[], id: CharId, wrote: number): Promise<void> {
    const me = h('em'), rows = led.filter((l) => l.who && !l.void).slice(-3);
    ledc.style.setProperty('--led', `url("${assetUrl('cbank/ledger') ?? ''}")`);
    ledc.replaceChildren(h('div', { class: 'pl' }, h('h4', null, t('cbank.ledger')), ...rows.map((l) => h('p', null, h('span', null, env.name(l.who!)), h('em', null, String(l.wrote))))), h('div', { class: 'pr' }, h('p', { class: 'me' }, h('span', null, env.name(id)), me)));
    show(ledc, true); se('lsRustle', 0.6); await wait(650);
    for (const ch of String(wrote)) { se('cardSlide', 0.8); me.textContent += ch; await wait(330, false); }
    await wait(900);
  }
  const clear = () => { faceOff(); say(''); for (const e of [mono, ledc, eyes, pocket, scream]) show(e, false); setObs([]); };

  // ---- 場面 ----
  /** 部屋に入る前の準備（絵を取り寄せて、暗い画面から始める） */
  async function begin(id: CharId, cls: string, at?: { x: number; y: number; dir: Dir }): Promise<void> {
    await Promise.all([...Object.values(ROOM).map((r) => r.bg), ...Object.values(PROPS).flat(2), 'cbank/ledger', sheet(id, 'stand'), sheet(id, 'walk')].map(load));
    for (const e of ['smirk', 'smile', 'surprise']) new Image().src = portraitUrl(id, e);
    Object.assign(S, { room: 'recep', door: [0, 0], safe: [0, 0, 0], pile: [1, 1, 1], trap: 0, dark: 1, coins: [], spot: 0, shake: 0, act: { id, x: 640, y: 560, dir: 'up', walk: false, ph: 0, dist: WALK_START_PX, s: 1, oy: 0, sink: false, fade: 1, ...at } });
    Object.assign(S.cam, { x: 640, y: 400, z: 1 }); clear(); clock.rate = 1; ff.classList.remove('on');
    el.className = `cbk-live ${cls}`; where.textContent = t('cbank.room.recep'); show(el, true); draw();
  }
  async function end(): Promise<void> { Sound.stopVoice(); clear(); await fade(1, 260); show(el, false); clock.rate = 1; }

  /** 1人分の中継。replay＝だれも見ていなかった場面を、試合の後で見る */
  async function live(r: CbankRec, watchers: CharId[], replay = false): Promise<void> {
    const id = r.who, nm = env.name(id), B = r.act.door === 'B', dx = DOOR_X[B ? 1 : 0], ox = DOOR_X[B ? 0 : 1];
    await begin(id, replay ? 'rep' : 'air'); S.spot = 0.12;
    rec.textContent = replay ? t('cbank.live.replay', { n: r.round, m: r.lap }) : t('cbank.live.on'); who.textContent = nm; potn.textContent = String(r.potSee);
    setObs(watchers); void Sound.bgm('ev_tense', 500); await fade(0, 500);
    void cam(640, 330, 1.05, 1500); await walk(640, 210, 200); await walk(640, 150, 160);
    // 扉の前：立ち止まり、まわりを確かめて、独り言
    await room('doors', { x: 640, y: 640, dir: 'up' }, { x: 640, y: 400, z: 0.86 });
    void cam(640, 292, 0.9, 1500); await walk(640, 455, 190); await wait(400); turn('left'); await wait(430); turn('right'); await wait(430); turn('down'); await wait(300);
    const door = env.line(id, 'door'); env.vo(id, 'door', door, 'think'); await think(door);
    void tween(900, (k) => { S.spot = 0.12 + 0.4 * k; });
    if (r.act.feint) { void cam(B ? 540 : 750, 272, 1.15, 900); await walk(ox, 330, 150); turn('up'); se('locked', 0.5); await wait(1100); turn('down'); await wait(600); await walk((ox + dx) / 2, 408, 130); await wait(250); }
    void cam(dx, 262, 1.26, 1200); await walk(dx, 332, 150); turn('up'); beat(); await wait(700); turn(B ? 'left' : 'down'); await wait(500); turn('up'); await wait(700);
    await openDoor(B ? 1 : 0); await wait(300); await walk(dx, 262, 110); await wait(450);
    if (B) { await watching(watchers, 1900, 'seeB'); await inB(r, id); } else await inA(r, id);
    // 帳簿に書く。盗んだ後なら、ここが一番いやらしい所
    S.door = [0, 0]; S.door[B ? 1 : 0] = 1;
    await room('doors', { x: dx, y: 296, dir: 'down' }, { x: 660, y: 330, z: 1.12 }); S.spot = 0.2; void openDoor(B ? 1 : 0, 0); await walk(dx, 400, 170); await walk(640, 420, 180); turn('up'); await wait(350);
    if (B) face(id, 'smile', true);
    await write(r.ledger, id, r.wrote);
    if (B) { cutImg.src = portraitUrl(id, 'smirk'); await faceHold(env.line(id, 'aLie')); react('seeLie', 2); await wait(1500); }
    show(ledc, false); faceOff();
    // 受付室へ戻る。何もなかった顔で、床の枠の中に立つ
    await room('recep', { x: 640, y: 160, dir: 'down' }, { x: 640, y: 300, z: 1.02 }); S.spot = 0.12; void cam(640, 380, 1.18, 1700); await walk(640, 300, 190); await walk(STAND.x, STAND.y, 130); turn('down');
    const back = env.line(id, r.tone, { n: r.wrote }); env.vo(id, 'back', back); await think(back);
    if (replay) { await wait(1300); return end(); }
    await verdict(r);
    return end();
  }
  /** 映されていた人の結果：B なら床が開く。A ならお詫び */
  async function verdict(r: CbankRec): Promise<void> {
    if (r.fell) { await fall(r); return; }
    await wait(900); se('tick', 0.8); say(t('cbank.live.innocent', { name: env.name(r.who), n: r.sorry ?? 0 })); void potTo(r.potOut); await read(2400);
  }
  async function inA(r: CbankRec, id: CharId): Promise<void> {
    await room('vault', { x: 773, y: 640, dir: 'up' }, { x: 773, y: 400, z: 0.9 }); void cam(800, 290, 1.1, 1900); await walk(773, 420, 190); await walk(VAULT.x, VAULT.y, 180); turn('up'); void cam(VAULT.x, 230, 1.35, 900); await wait(600);
    se('cgxSafe', 0.7); await wait(500);
    if (r.dep) { se('coins', 0.8); coinsTo({ x: VAULT.x + 14, y: VAULT.y - 60 }, SLOT, Math.max(2, Math.round(r.dep / 5)), 46); void potTo(r.potSee + r.dep); react('seeA', 1); }
    await wait(1000); turn('down'); const aIn = env.line(id, 'aIn'); env.vo(id, 'a', aIn); await think(aIn);
  }
  async function inB(r: CbankRec, id: CharId): Promise<void> {
    S.safe = [0, 0, 0]; S.pile = r.potSee ? [1, 1, 1] : [0, 0, 0];
    await room('b', { x: 768, y: 720, dir: 'up' }, { x: 768, y: 420, z: 0.86 });
    void cam(620, 330, 1.05, 1500); await walk(700, 440, 190); turn('left'); await wait(400); turn('right'); await wait(500);
    const n = r.act.tiers;
    for (let k = 0; k < n; k++) {
      const x = SAFE_X[k];
      if (k) void cam(x, 290, 1.1, 800);
      await walk(x + 6, 412, 170); turn('up'); void cam(x + 30, 264, 1.42, 700);
      for (let i = 0; i < (k ? 2 : 4); i++) { se('latch', 0.7); await wait(300); }
      se('lsHeavyDoor', 0.8); S.safe[k] = 1; await wait(650);
      // にやり
      turn('down'); face(id, 'smirk'); const bIn = env.line(id, k === 0 ? 'bIn' : k === 2 ? 'bAll' : 'bTake'); env.vo(id, k ? 'take' : 'b', bIn, 'smirk'); await faceHold(bIn); show(cutsay, false);
      se('coins', 0.8); coinsTo({ x: x + 34, y: 278 }, { x: x + 4, y: 350 }, 8, 60); void tween(1100, (q) => { S.pile[k] = r.potSee ? 1 - q : 0; }); void potTo(k === 2 ? 0 : r.potSee - Math.round((r.potSee * (k + 1)) / 3), 1100); react('seeTake', k ? 2 : 1); await wait(1400);
      if (k === n - 1) { if (k < 2) await faceHold(env.line(id, 'bStop')); faceOff(); break; }
      // 帰りかけて、止まる。振り返って、次の段へ戻る
      faceOff(); void cam(x + 90, 350, 0.98, 1100); await walk(x + 40, 520, 150); await wait(450); beat(); turn('left'); await wait(500); turn('up'); await wait(900); face(id, 'smirk'); await faceHold(env.line(id, 'bMore')); faceOff();
    }
    await wait(200);
  }
  /** 落とし穴：静かな間、音、床が開く、驚いた顔、落ちる、開いた床だけが残る */
  async function fall(r: CbankRec): Promise<void> {
    const a = S.act!;
    Sound.bgm(null, 300); say(''); void cam(640, 396, 1.3, 2600); await wait(700, false); turn('left'); await wait(520, false); turn('down'); await wait(1300, false);
    se('locked'); await wait(900, false);
    se('cellGate'); a.sink = true; void tween(170, (k) => { S.trap = k; }, 'in'); face(a.id, 'surprise'); const cry = env.line(a.id, 'scream'); env.vo(a.id, 'fall', cry, 'surprise'); await wait(780, false); faceOff();
    scream.textContent = cry; show(scream, true); scream.style.animation = 'none'; void scream.offsetWidth; scream.style.animation = '';
    await tween(520, (k) => { a.oy = 230 * k; a.s = 1 - 0.55 * k; }, 'in'); a.fade = 0; await wait(900, false); se('lsCollapse', 0.4); show(scream, false); react('seeFall', 2);
    void potTo(r.potOut); await wait(2500); se('cellGate', 0.5); await tween(420, (k) => { S.trap = 1 - k; }); await wait(500);
  }

  show(el, false); clear();
  return {
    el, S, read, cam, walk, foot, turn, room, openDoor, coinsTo, potTo, count, face, faceSay, faceOff, think, begin, end, fade, live, verdict, setObs, react, watching, clear, write, ledc, show, where, beat, se, say, potn, pocn, who, rec, pocket,
    /** 描く大きさ（端末の画素に合わせる） */
    size(k: number, o = { l: 0, r: 0, y: 0 }) { Object.assign(out, o); cv.width = Math.round((CBK_W + o.l + o.r) * k); cv.height = Math.round((CBK_H + o.y * 2) * k); if (!el.hidden) draw(); },
  };
}
