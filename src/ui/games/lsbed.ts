/**
 * クラウン・サバイバル「～極寒の生存～」の寝室（2026-12-14 段階①）。
 * - 食事の後、チームの3人が寝室へ。布団は 1〜3 枚（厚い・薄い）。空いた布団の前で「横になる」、1人寝ている布団には「一緒に寝たい」と頼める（断られたら1回だけ食い下がれる）。
 *   床の畳でも寝られる。2人で寝ると体温がよく戻り、1人だと休養がよく戻る。
 * - 寝顔は顔の絵を枕に重ねる（人ごとの寝姿は描かない）。布団・暖房は依頼ZIP「建物② B・B2」の正式な絵（futon・pillow・cover_*_0/1/2・tatami_cloth・blanket・heater_on/glow、assets/ui/ls/field/bedroom/）。
 * - 先に横になると、まだ起きている2人の話し声が聞こえる（寝たふり。前の仮眠室の「壁ごしの声」をここへ移した）。
 * 背景・手前の壁・出口は依頼ZIP「建物 A」の bedroom（12×8、畳は A2 で1枚ずつに直した v2）。
 */
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import type { CharId } from '../../data/characters';
import { requestRender } from '../../display/renderGate';
import { t } from '../../i18n/i18n';
import { lsCanBed, lsTeamOf, lsValid, type LsMove, type LsState } from '../../matches/ls';
import { setFieldRules } from '../../world/fieldrules';
import { ROOMS } from '../../world/maps';
import { placeIn, setPathTo } from '../../world/sim';
import { faceSource } from '../art';
import { button, choose, closeLayer, fade, h, openLayer, type Layer } from '../dom';
import { canvasImage, setWorldCanvas } from '../worldcanvas';
import { lsArt, put } from './lsart';

export const LS_BED = 'ls_bed';
const W = 12;
const H = 8;
const T = 64;
/** 出入口（下の壁の真ん中） */
const EXIT = { x: 6, y: 6 };
/** 布団の区画（2×3 マス）の左上 x。y は 2〜4。立つ所は y=5 */
const SLOT_X = [2, 5, 8];
const SLOT_Y = 2;
/** 畳で寝る所（手前の床の左右） */
const TATAMI = [{ x: 1, y: 5 }, { x: 10, y: 5 }, { x: 1, y: 6 }];
/** 畳で寝る人の布を敷く所（左右の空いた畳、論理 px の左端） */
const FLOOR_X = [10, 642];
/** 掛け布団は顔の下から（絵の上端の盛り上がりを少し下げて縮める） */
const COVER_DY = 22;
const COVER_SY = 0.9;
/** 寝室の絵（建物 A の bedroom・建物② B の布団） */
const art = (name: string) => lsArt('bedroom', name);

export interface LsBedHost {
  s: LsState;
  /** 主人公の手を出す（出せたら true） */
  submit: (m: LsMove) => boolean;
  name: (id: CharId) => string;
  /** 頭の上の吹き出し */
  say: (id: CharId, text: string) => void;
  /** 人ごとの口調の台詞（ls.say.<key>） */
  tl: (key: string, id: CharId, vars?: Record<string, string | number>) => string;
  /** 寝たふりで聞こえる2人の話（3行ほど） */
  whisper: (a: CharId, b: CharId) => string[];
  /** 持ち時間の残り（ミリ秒） */
  left: () => number;
}

export function lsBedroom(host: LsBedHost) {
  const s = host.s;
  const game = G.state!;
  let on = false;
  let disposed = false;
  let hud: { layer: Layer; el: HTMLElement; key: string } | null = null;
  /** 横になって布団（畳）に描かれている人 */
  const lying = new Set<CharId>();
  /** NPC が寝る所を決めてよい時刻（部屋に入って見回す間・寝たふりの話の間） */
  const readyAt = new Map<CharId, number>();
  let holdUntil = 0;
  let whispered = false;
  let feign: { layer: Layer } | null = null;
  const prompted = new Set<string>();
  const team = () => lsTeamOf(s, 'hero');
  const alive = () => (team()?.ids ?? []).filter((id) => s.p[id].alive);
  const mates = () => alive().filter((id) => id !== 'hero');

  ROOMS[LS_BED] = {
    id: LS_BED, name: t('ls.room.bedroom'), floor: '1F', area: 'ground', theme: 'arena', w: W, h: H, belowHud: true,
    image: 'ui/cc/prototype', ghost: true, walk: [[1, 5, W - 2, H - 2]], block: [], doors: [], props: [], inspects: [], ambient: 1, spots: [{ x: EXIT.x, y: EXIT.y }],
  } as unknown as (typeof ROOMS)[string];
  setWorldCanvas('ls-bed', {
    room: LS_BED,
    rect: { x: 0, y: 0, w: W * T, h: H * T },
    base: { w: W * T, h: H * T },
    depth: 0.1,
    get: () => ({ key: drawKey(), draw: (c, w, hh) => draw(c, w, hh) }),
  });

  // ---- 絵 ----
  const bedsNow = () => team()?.beds ?? [];
  function drawKey(): string {
    if (!on) return 'off';
    return `${s.stage}:${bedsNow().map((b) => `${b.good ? 1 : 0}${b.people.join('+')}`).join('/')}:${[...lying].join(',')}:${alive().map((id) => `${s.p[id].bag.blanket}${s.p[id].bag.heater}`).join('')}`;
  }
  function draw(c: CanvasRenderingContext2D, w: number, hh: number) {
    if (!put(c, art('background'), 0, 0, w, hh)) { c.fillStyle = '#8c8668'; c.fillRect(0, 0, w, hh); }
    const beds = bedsNow();
    const owners = (i: number) => beds[i]?.people ?? [];
    for (let i = 0; i < SLOT_X.length; i++) {
      const b = beds[i];
      const x = SLOT_X[i] * T;
      const y = SLOT_Y * T;
      if (!b) continue;
      const q = b.good ? 'good' : 'poor';
      put(c, art(`futon_${q}`), x, y, 128, 192);
      const inBed = owners(i).filter((id) => lying.has(id));
      const n = Math.min(2, inBed.length);
      // 枕（2人の時は小さく2つ）→ 掛け布団 → 毛布 → 寝顔（あごが布団の縁にかかる）
      if (n >= 2) { put(c, art(`pillow_${q}`), x - 4, y + 13, 92, 138); put(c, art(`pillow_${q}`), x + 40, y + 13, 92, 138); }
      else put(c, art(`pillow_${q}`), x, y, 128, 192);
      if (n === 0) { put(c, art(`cover_${q}_0`), x, y, 128, 192); }
      else {
        put(c, art(`cover_${q}_${n}`), x, y + COVER_DY, 128, 192 * COVER_SY);
        if (inBed.some((id) => s.p[id].bag.blanket > 0)) put(c, art(`blanket_${n}`), x, y + COVER_DY, 128, 192 * COVER_SY);
        const spots = n >= 2 ? [x + 42, x + 86] : [x + 64];
        inBed.slice(0, 2).forEach((id, k) => drawFace(c, id, spots[k], y + 54, n >= 2 ? 19 : 22));
      }
      if (inBed.some((id) => s.p[id].bag.heater > 0)) drawHeater(c, x + 128 + 2, y + 120);
      // 札（厚い・薄い）
      tag(c, t(b.good ? 'ls.sleep.tagGood' : 'ls.sleep.tagPoor'), x + 64, y + 180);
    }
    // 畳で寝ている人（薄い布1枚）：左右の空いた所。3人目は左の布に2人で
    const floor = alive().filter((id) => lying.has(id) && s.p[id].bed === -1);
    const sides: CharId[][] = [[], []];
    floor.forEach((id, k) => sides[k === 1 ? 1 : 0].push(id));
    sides.forEach((ids, k) => {
      if (!ids.length) return;
      const x = FLOOR_X[k];
      const y = SLOT_Y * T;
      const m = Math.min(2, ids.length);
      put(c, art(`tatami_cloth_${m}`), x, y + COVER_DY, 116, 192 * COVER_SY);
      const spots = m >= 2 ? [x + 37, x + 79] : [x + 58];
      ids.slice(0, 2).forEach((id, j) => drawFace(c, id, spots[j], y + 54, m >= 2 ? 18 : 21));
      if (ids.some((id) => s.p[id].bag.heater > 0)) drawHeater(c, k === 0 ? x + 84 : x - 30, y + 150);
    });
    put(c, art('front_wall'), 0, hh - T, w, T);
    put(c, art('door_exit'), 346, hh - T - 4, 76, 68);
  }
  /** 暖房（建物② B2 の古い丸い石油ストーブ・にじみは加算）。x,y は左上、大きさは 40×60 に縮めて布団の横へ */
  function drawHeater(c: CanvasRenderingContext2D, x: number, y: number) {
    const glow = art('heater_glow');
    if (glow) { c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.8; c.drawImage(glow, x + 20 - 60, y + 36 - 60, 120, 120); c.restore(); }
    if (!put(c, art('heater_on'), x, y - 4, 40, 60)) { c.fillStyle = '#3c3f44'; c.fillRect(x, y, 36, 46); }
  }
  function drawFace(c: CanvasRenderingContext2D, id: CharId, cx: number, cy: number, r: number) {
    const src = faceSource(id);
    const im = canvasImage(src.url);
    c.save();
    c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.closePath();
    c.fillStyle = '#d8c7b0'; c.fill();
    if (im) {
      c.clip();
      const b = src.box(im.naturalWidth, im.naturalHeight);
      c.drawImage(im, b.x, b.y, b.size, b.size, cx - r, cy - r, r * 2, r * 2);
    }
    c.restore();
    c.strokeStyle = 'rgba(40,30,20,0.5)'; c.lineWidth = 2; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.stroke();
  }
  function tag(c: CanvasRenderingContext2D, text: string, x: number, y: number) {
    c.font = '14px sans-serif';
    const tw = c.measureText(text).width + 14;
    c.fillStyle = 'rgba(10,14,18,0.78)'; c.fillRect(x - tw / 2, y - 11, tw, 22);
    c.fillStyle = '#e6ecf0'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, x, y); c.textBaseline = 'alphabetic';
  }

  // ---- 入る・出る ----
  async function enter() {
    if (on || disposed) return;
    await fade(true, 300);
    // 暗転の間に競技が終わった・寝る場面が終わった時は入らない
    if (disposed || s.phase !== 'sleep') { await fade(false, 200); return; }
    on = true;
    lying.clear();
    prompted.clear();
    whispered = false;
    holdUntil = 0;
    placeIn(game, 'hero', LS_BED, { ...EXIT });
    game.actors.hero.pos.dir = 'up';
    mates().forEach((id, k) => {
      placeIn(game, id, LS_BED, { x: EXIT.x + (k === 0 ? -1 : 1), y: EXIT.y });
      const a = game.actors[id];
      a.pos.dir = 'up'; a.path = []; a.step = undefined; a.goal = undefined;
      // 見回してから決める（主人公が先に横になれば、寝たふりの話が聞こえる）
      readyAt.set(id, s.t + 3500 + k * 2200);
    });
    // 戻ってきた時にもう寝ている人（保存から）
    for (const id of alive()) if (s.p[id].bed !== undefined) lying.add(id);
    setFieldRules({ room: LS_BED, canStep: (id) => !(id === 'hero' && (lying.has('hero') || !!feign)), visible: (id) => alive().includes(id) && !lying.has(id) });
    const el = h('div', { class: 'ls-rhud' });
    hud = { layer: openLayer(el, { name: 'lsBedHud', modal: false, pausesClock: false }), el, key: '' };
    Sound.se('doorOpen');
    paint(true);
    requestRender();
    await fade(false, 300);
  }
  function leave() {
    if (!on) return;
    on = false;
    endFeign();
    if (hud) closeLayer(hud.layer);
    hud = null;
    lying.clear();
    readyAt.clear();
  }

  // ---- 毎フレーム ----
  /** NPC が寝る所を決めてよいか（stepNpcs から） */
  const npcReady = (id: CharId) => on && s.t >= (readyAt.get(id) ?? 0) && s.t >= holdUntil;
  function tick() {
    if (!on) return;
    const p = s.p.hero;
    if (p.alive && p.bed !== undefined && !lying.has('hero')) { lying.add('hero'); Sound.se('chip'); }
    // 先に横になった：まだ起きている2人の話し声（ステージに1回）
    const m = mates();
    if (!whispered && lying.has('hero') && m.length === 2 && m.every((id) => s.p[id].bed === undefined && !(team()?.bedAsks ?? []).some((x) => x.from === id))) {
      whispered = true;
      startFeign(m[0], m[1]);
    }
    // 頼まれた（主人公が寝ている布団へ）
    const g = team();
    const ask = (g?.bedAsks ?? []).find((x) => x.to === 'hero');
    if (ask && !feign) {
      const key = `${s.stage}:${ask.from}:${s.p[ask.from].bedTries ?? 0}`;
      if (!prompted.has(key)) { prompted.add(key); void askHero(ask.from); }
    }
    paint();
  }
  /** 仲間（NPC）：決めた布団の前へ歩いて横になる。頼んでいる間はその布団の前で待つ */
  function npcMove(id: CharId) {
    if (!on) return;
    const a = game.actors[id];
    if (a.pos.room !== LS_BED || lying.has(id)) return;
    const p = s.p[id];
    const asking = (team()?.bedAsks ?? []).find((x) => x.from === id);
    const bi = p.bed !== undefined ? p.bed : asking ? asking.bed : null;
    if (bi === null) return;
    const people = bi >= 0 ? (bedsNow()[bi]?.people ?? []) : [];
    const floor = alive().filter((x) => s.p[x].bed === -1);
    const to = bi >= 0 ? { x: SLOT_X[bi] + Math.max(0, people.indexOf(id)), y: 5 } : TATAMI[Math.max(0, floor.indexOf(id)) % TATAMI.length];
    if (a.pos.x === to.x && a.pos.y === to.y && !a.step) {
      if (p.bed !== undefined) { lying.add(id); Sound.se('chip'); requestRender(); }
      else a.pos.dir = 'up';
    } else if (!a.path.length && !a.step) setPathTo(game, a, to.x, to.y);
  }

  // ---- 主人公の手 ----
  function pick(bed: number) {
    const g = team();
    if (!g || !lsCanBed(s, 'hero', bed)) { Sound.se('error'); return; }
    const owner = bed >= 0 ? g.beds?.[bed]?.people[0] : undefined;
    if (!host.submit({ t: 'bed', bed })) return;
    if (owner) { host.say('hero', host.tl('bed.ask', 'hero', { name: host.name(owner) })); Sound.se('select'); }
    else if (bed === -1) host.say('hero', t('ls.sleep.tatamiSay'));
    paint(true);
    requestRender();
  }
  async function askHero(from: CharId) {
    host.say(from, host.tl('bed.ask', from, { name: host.name('hero') }));
    const yes = await choose<boolean>(t('ls.sleep.asked', { name: host.name(from) }), h('div', { class: 'dim small' }, t('ls.sleep.askedNote')), [
      { label: t('ls.sleep.yes'), value: true, kind: 'primary', hint: t('ls.sleep.yesSub') },
      { label: t('ls.sleep.no'), value: false, hint: t('ls.sleep.noSub') },
    ], { pauses: false, cancel: false });
    if (!on || !lsValid(s, 'hero', { t: 'bedReply', from, yes })) return;
    host.submit({ t: 'bedReply', from, yes });
    Sound.se(yes ? 'confirm' : 'chip');
    paint(true);
  }
  /** 右下の丸い行動ボタン：布団の前で「横になる」「一緒に寝たい」 */
  function fieldAct(): { act: string; prompt: string; run: () => void } | null {
    if (!on || feign || s.phase !== 'sleep') return null;
    const p = s.p.hero;
    const g = team();
    if (!p.alive || p.bed !== undefined || !g || (g.bedAsks ?? []).some((x) => x.from === 'hero')) return null;
    const a = game.actors.hero.pos;
    const i = bedsNow().findIndex((_, k) => Math.abs(a.x - (SLOT_X[k] + 0.5)) <= 1.1 && a.y >= 4.5);
    if (i < 0) return null;
    const b = bedsNow()[i];
    if (!b.people.length) return { act: t('ls.sleep.lie'), prompt: t(b.good ? 'ls.sleep.promptGood' : 'ls.sleep.promptPoor'), run: () => pick(i) };
    if (b.people.length === 1 && lsCanBed(s, 'hero', i)) return { act: t('ls.sleep.withBtn'), prompt: t('ls.sleep.promptWith', { name: host.name(b.people[0]) }), run: () => pick(i) };
    return null;
  }
  const canTatami = () => on && s.phase === 'sleep' && !feign && s.p.hero.alive && s.p.hero.bed === undefined && !(team()?.bedAsks ?? []).some((x) => x.from === 'hero');

  // ---- 寝たふり（まだ起きている2人の話） ----
  function startFeign(a: CharId, b: CharId) {
    const lines = host.whisper(a, b);
    if (!lines.length) return;
    holdUntil = s.t + 2400 + lines.length * 3200;
    const text = h('div', { class: 'ls-wall-line' }, '……');
    const el = h('div', { class: 'ls-overlay ls-wall' }, h('div', { class: 'ls-wall-box' },
      h('div', { class: 'ls-wall-head' }, t('ls.sleep.feignHead')),
      h('div', { class: 'ls-wall-note' }, t('ls.sleep.feignNote', { a: host.name(a), b: host.name(b) })),
      text,
      button(t('ls.sleep.feignEnd'), () => endFeign(), { kind: 'primary' })));
    feign = { layer: openLayer(el, { name: 'lsWall', pausesClock: false, onCancel: () => endFeign() }) };
    const shown: string[] = [];
    lines.forEach((line, k) => window.setTimeout(() => {
      if (!feign) return;
      shown.push(line);
      text.replaceChildren(...shown.slice(-3).map((x, i, arr) => h('div', { class: i === arr.length - 1 ? 'now' : 'old' }, x)));
    }, 1400 + k * 3200));
    window.setTimeout(() => { if (feign) endFeign(); }, 1400 + lines.length * 3200 + 1600);
  }
  function endFeign() {
    if (!feign) return;
    closeLayer(feign.layer);
    feign = null;
    holdUntil = 0;
  }

  // ---- 左上の札 ----
  function paint(force = false) {
    if (!hud) return;
    const p = s.p.hero;
    const g = team();
    const sec = Math.max(0, Math.ceil(host.left() / 1000));
    const asking = (g?.bedAsks ?? []).find((x) => x.from === 'hero');
    const key = `${sec}:${p.bed}:${asking?.bed ?? ''}:${drawKey()}`;
    if (!force && key === hud.key) return;
    hud.key = key;
    const status = !p.alive ? '' : p.bed !== undefined ? t(p.bed === -1 ? 'ls.sleep.onTatami' : 'ls.sleep.lying') : asking ? t('ls.sleep.asking', { name: host.name(asking.to) }) : t('ls.sleep.note');
    const rows = bedsNow().map((b) => h('div', { class: 'ls-rhud-status' }, `${t(b.good ? 'ls.sleep.tagGood' : 'ls.sleep.tagPoor')}：${b.people.length ? b.people.map(host.name).join('・') : t('ls.sleep.free')}`));
    hud.el.replaceChildren(h('div', { class: 'ls-rhud-info' },
      h('div', { class: 'ls-rhud-head' }, h('b', null, t('ls.room.bedroom')), h('span', { class: `ls-rhud-time${sec <= 10 ? ' low' : ''}` }, t('ls.rm.left', { n: sec }))),
      h('div', { class: 'ls-rhud-status' }, status),
      ...rows));
  }

  function dispose() {
    disposed = true;
    leave();
    setWorldCanvas('ls-bed', null);
    delete ROOMS[LS_BED];
  }
  /** 開発版の自動確認用：布団の前へ飛んで決める（-1 は畳） */
  function devPick(bed: number) {
    if (!on) return;
    const a = game.actors.hero;
    if (bed >= 0) { a.pos.x = SLOT_X[bed]; a.pos.y = 5; a.path = []; a.step = undefined; }
    pick(bed);
  }
  return { enter, leave, tick, npcMove, npcReady, fieldAct, canTatami, tatami: () => pick(-1), dispose, devPick, active: () => on, lying: (id: CharId) => lying.has(id) };
}
