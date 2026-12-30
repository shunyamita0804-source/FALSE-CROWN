/**
 * ラスト・サバイバルの変電室（12-14 段階②。旧・情報室、本人が改名）。
 * - 部屋は 13×9（建物 A の info の背景）。奥の壁ぎわに端末の机（建物② B の pc）。机の前で右下の丸い行動ボタン「端末を使う」。
 * - 持ち時間は 120 秒（本人：公式に 120 秒。ほかの部屋は 90 秒のまま）。
 * - 端末（UI 5 の term_*）：偵察（入った時の他チームの3ゲージ、数字なし）・物資の見込み（自分のチームの部屋に入っていた量の幅）・
 *   通信（他チームの人と1対1。協力・情報交換・あげる・ちょうだい・交換・依頼＝助けて/分けないで/落として。1ステージ4回まで、1度に1本）・
 *   温度（どこかのチームの寝室か共用部屋を冷やす。1ステージ1回・自分のチームも選べる・誰がやったかは誰にも出ない）・個人メモ（ステージごと）。
 * - 着信：変電室にいる間だけ、他チームの人から通信が来る（term_call）。
 */
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import { requestRender } from '../../display/renderGate';
import { t } from '../../i18n/i18n';
import type { CharId } from '../../data/characters';
import { bagSum, emptyBag, lsAlive, lsDanger, lsValid, LS_CELLS, LS_CONF, LS_ITEMS, LS_STAGES, lsUsed, LS_LOCKABLE, LS_TERM_FNS, type LsLockable, type LsTermFn, type LsChillWhere, type Bag, type LsCall, type LsCallKind, type LsAskKind, type LsItem, type LsMemo, type LsMove, type LsScout, type LsState } from '../../matches/ls';
import { setFieldRules } from '../../world/fieldrules';
import { ROOMS } from '../../world/maps';
import { placeIn } from '../../world/sim';
import { face } from '../art';
import { button, closeLayer, fade, h, openLayer, toast, type Layer } from '../dom';
import { redButton } from '../redbtn';
import { setWorldCanvas } from '../worldcanvas';
import { lsHasEvent, lsOpenEvent } from './lsevent';
import { alarmIcon, hidArt, itemIcon, itemName, itemsText, roomName, thingName } from './ls';
import { canvasImage } from '../worldcanvas';
import { frontDoor, lsExitAct, put, type LsFieldAct } from './lsart';
import { lsKey } from './lssay';

export const LS_INFO_ROOM = 'ls_info';
const W = 13;
const H = 9;
const T = 64;
/** 出口（下の壁の真ん中）と、端末の机の前に立つ所 */
const EXIT = { x: 6, y: 7 };
const DESK = { x: 6, y: 4 };
const I = LS_CONF.provisional.info as { maxCalls: number; maxN: number; ms: number };

const FIELD = (name: string) => canvasImage(`${import.meta.env.BASE_URL}assets/ui/ls/field/info/${name}.webp`);
export const TERM = (name: string) => `${import.meta.env.BASE_URL}assets/ui/ls/term/${name}.webp`;
const img = (name: string, cls = '') => h('img', { class: cls, src: TERM(name), alt: '' });

export interface LsInfoHost {
  s: LsState;
  submit: (m: LsMove) => void;
  after: () => void;
  /** 部屋を出た後、共用部屋の扉の前へ戻す */
  backToCommon: () => void;
  /** 主人公の持ち時間の残り（ミリ秒） */
  left: () => number;
  /** バッグの画面（12-25 本人：変電室でも開ける。時計は止めない） */
  bag: () => void;
  closeBag: () => void;
  name: (id: CharId) => string;
  /** 人ごとの口調の台詞（ls.say.<key>） */
  line: (key: string, id: CharId, vars?: Record<string, string | number>) => string;
  /** 話し手から相手への間柄の札（lssay.ts） */
  rel: (id: CharId, o: CharId) => string[];
  /** 相手から主人公への信頼（卓の札と同じ3段）と友好度（12-16 本人：通信の一覧に今の値を出す） */
  regard: (id: CharId) => { trust: 'high' | 'mid' | 'low'; friend: number };
}

type Screen = 'top' | 'scout' | 'supply' | 'comms' | 'chill';
/** 通信を組み立てる途中（相手・種類・物・数） */
interface Draft { mode?: 'gift' | 'beg' | 'swap'; to?: CharId; kind?: LsCallKind | 'trade'; item?: LsItem; n: number; want?: LsItem; wn: number; trick: boolean; about?: CharId; ask?: LsAskKind }

export function lsInfoRoom(host: LsInfoHost) {
  const s = host.s;
  const game = G.state!;
  let inside: { layer: Layer; el: HTMLElement; key: string } | null = null;
  /** 出口のそば（扉が開く） */
  const nearExit = () => { const a = game.actors.hero?.pos; return !!inside && !!a && a.y >= EXIT.y - 1.2 && Math.abs(a.x - EXIT.x) <= 1.6; };
  let leaving = false;
  /** 部屋の出来事の窓（12-30。端末より先に気づく） */
  let evWin: { finish: () => void; tick: () => void } | null = null;
  let term: { layer: Layer; el: HTMLElement; screen: Screen; draft: Draft; key: string; memo: Layer | null; memoStage: number } | null = null;
  /** 通信の返事を見せるまでの間（呼び出し中…）。call.id → 見せてよい時刻 */
  const reveal = new Map<number, number>();
  /** この訪問の記録（右の欄） */
  let visitLog: string[] = [];
  let ringAt = 0;
  const hero = () => s.p.hero;
  const myTeam = () => hero().team;
  const teamLetter = (ti: number) => 'ABC'[ti] ?? String(ti + 1);
  const teamLabel = (ti: number) => (ti === myTeam() ? t('ls.term.teamMine', { n: teamLetter(ti) }) : t('ls.term.team', { n: teamLetter(ti) }));

  // ---- 部屋の形 ----
  ROOMS[LS_INFO_ROOM] = {
    id: LS_INFO_ROOM, name: roomName('info'), floor: '1F', area: 'ground', theme: 'arena', w: W, h: H, belowHud: true, fillH: true,
    image: 'ui/cc/prototype', ghost: true, walk: [[1, 3, W - 2, H - 2]], block: [[5, 3, 7, 3]], doors: [], props: [], inspects: [], ambient: 1, spots: [{ x: EXIT.x, y: EXIT.y }],
  } as unknown as (typeof ROOMS)[string];
  setWorldCanvas('ls-info', {
    room: LS_INFO_ROOM,
    rect: { x: 0, y: 0, w: W * T, h: H * T },
    base: { w: W * T, h: H * T },
    depth: 0.1,
    get: () => ({ key: `info:${nearExit() ? 1 : 0}:${term ? 1 : 0}:${incoming() ? Math.floor(performance.now() / 500) % 2 : 0}`, draw: (c, w, hh) => draw(c, w, hh) }),
  });
  function draw(c: CanvasRenderingContext2D, w: number, hh: number) {
    if (!put(c, FIELD('background'), 0, 0, w, hh)) { c.fillStyle = '#2b333b'; c.fillRect(0, 0, w, hh); }
    // 端末の机（192×160、脚の下を 3 段目の下端にそろえる）。使っている間・着信の間は画面が光る
    const on = !!term || !!incoming();
    if (on) {
      const glow = FIELD('pc_glow');
      if (glow) { c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = incoming() && !term ? (Math.floor(performance.now() / 500) % 2 ? 0.55 : 0.25) : 0.4; c.drawImage(glow, 6 * T + 32 - 128, 70, 256, 192); c.restore(); }
      if (incoming() && !term) requestRender();
    }
    put(c, FIELD(on ? 'pc_on' : 'pc_off'), 6 * T + 32 - 96, 4 * T - 160, 192, 160);
    // 手前の壁と出口
    put(c, FIELD('front_wall'), 0, hh - T, w, T);
    frontDoor(c, EXIT.x * T + 32, hh - T, hh, nearExit() ? 1 : 0, t('ls.room.toCommon'));
  }

  // ---- 入る・出る ----
  async function enter() {
    await fade(true, 260);
    if (!ROOMS[LS_INFO_ROOM]) { await fade(false, 200); return; }
    placeIn(game, 'hero', LS_INFO_ROOM, { x: EXIT.x, y: EXIT.y - 1 });
    game.actors.hero.pos.dir = 'up';
    const el = h('div', { class: 'ls-rhud ls-rhud-room' });
    const layer = openLayer(el, { name: 'lsRoomHud', modal: false, pausesClock: false });
    inside = { layer, el, key: '' };
    visitLog = [];
    setFieldRules({ room: LS_INFO_ROOM, canStep: () => !!inside && !term && !evWin && !leaving, visible: () => true });
    remember();
    paint(true);
    requestRender();
    await fade(false, 220);
  }
  /** 部屋を出る。sabo があれば故障工作（端末が落ちて、そのまま出る） */
  async function leave(sabo?: LsTermFn) {
    if (!inside || leaving) return;
    leaving = true;
    evWin?.finish();
    closeTerm(true);
    host.closeBag();
    // 出る時、返事をしていない着信は断る（変電室にいないと受けられない）
    for (let inc = incoming(); inc; inc = incoming()) {
      const m: LsMove = { t: 'callReply', id: inc.id, yes: false };
      if (!lsValid(s, 'hero', m)) break;
      host.submit(m);
    }
    const m: LsMove = sabo ? { t: 'sabo', fn: sabo } : { t: 'leave' };
    const left = (hero().inRoom?.floor ?? []).map((x) => thingName(x.k));
    if (lsValid(s, 'hero', m)) { host.submit(m); host.after(); }
    if (left.length) window.setTimeout(() => toast(t('ls.gb.leftRoom', { items: [...new Set(left)].join('・') })), 700);
    if (sabo) { Sound.se('lsBreaker'); window.setTimeout(() => Sound.se('lsPowerOff'), 350); await new Promise((r) => window.setTimeout(r, 900)); }
    Sound.se('latch');
    closeLayer(inside.layer);
    inside = null;
    await fade(true, 220);
    host.backToCommon();
    leaving = false;
    await fade(false, 220);
  }
  /** 入った時の偵察・見込み・記録を個人メモへ（ステージごとに1つ） */
  function remember() {
    const r = hero().inRoom;
    if (!r?.snap) return;
    // 段階③：壊れている機能の分は見えないので残さない
    const off = r.broken ?? [];
    const memo: LsMemo = { snap: off.includes('scout') ? [] : structuredClone(r.snap), est: off.includes('supply') ? {} : { ...(r.est ?? {}) }, log: [...(r.log ?? [])], next: off.includes('supply') ? undefined : r.next === null ? null : [...(r.next ?? [])] };
    (s.memo ??= {})[s.stage] = memo;
  }

  // ---- 毎フレーム ----
  function move(_dt: number) {
    if (!inside || leaving) return;
    const p = hero();
    if (!p.inRoom || p.out || s.phase !== 'rooms') { void leave(); return; }
    if (host.left() <= 0) { void leave(); return; }
    // 着信の音（端末の前にいなくても鳴る。2.4 秒ごと）
    const inc = incoming();
    if (inc && performance.now() - ringAt > 2400) { ringAt = performance.now(); Sound.se('lsRing'); requestRender(); }
    evWin?.tick();
    paint();
    if (term) paintTerm();
  }
  const nearDesk = () => { const a = game.actors.hero.pos; return Math.abs(a.x - DESK.x) <= 1.1 && a.y <= DESK.y + 0.6; };
  function fieldAct(): LsFieldAct | null {
    if (!inside || leaving || term || evWin || !hero().inRoom) return null;
    const a = game.actors.hero.pos;
    if (a.y >= EXIT.y && Math.abs(a.x - EXIT.x) <= 1) return lsExitAct(() => void leave());
    if (!nearDesk()) return null;
    return { act: t('ls.term.use'), prompt: t('ls.term.prompt'), run: () => (lsHasEvent(s) ? openEvent() : openTerm()) };
  }
  function openEvent() {
    if (!inside || evWin) return;
    evWin = lsOpenEvent({
      s, submit: (m) => { host.submit(m); host.after(); },
      timeTag: () => { const sec = Math.max(0, Math.ceil(host.left() / 1000)); return h('span', { class: `ls-rhud-time${sec <= 10 ? ' low' : ''}` }, t('ls.rm.left', { n: sec })); },
      closed: () => { evWin = null; },
      // 入らない物は足元に残る（ほかの部屋と同じ）：バッグを開いて、片づけるか選ぶかを見せる
      done: (fl) => {
        const f = hero().inRoom?.floor ?? [];
        if (f.length > fl) { toast(t('ls.gb.noFit', { item: thingName(f[f.length - 1].k) })); window.setTimeout(() => { if (inside && !leaving && !term) host.bag(); }, 500); }
        paint(true);
        requestRender();
      },
    });
  }
  function paint(force = false) {
    if (!inside) return;
    const sec = Math.max(0, Math.ceil(host.left() / 1000));
    const inc = incoming();
    const key = `${sec}:${inc?.id ?? 0}:${hero().ic?.calls ?? 0}:${hero().ic?.chill ? 1 : 0}:${bagSum(hero().bag)}`;
    if (!force && key === inside.key) return;
    inside.key = key;
    // 12-14 本人の試遊：説明と残り秒（上の帯にある）は出さない。着信だけ知らせる
    const info = inc ? h('div', { class: 'ls-rhud-info ls-rhud-min' }, h('div', { class: 'ls-rhud-status' }, t('ls.term.ringing', { name: host.name(inc.from) }))) : h('span');
    const acts = h('div', { class: 'ls-rhud-acts' }, button(t('ls.cmd.bag'), () => host.bag()));
    // 「部屋を出る」のボタンは置かない（12-14 本人）。扉まで歩いて、右下の丸い行動ボタン「外へ出る」（12-24 本人）
    inside.el.replaceChildren(info, acts);
  }

  // ---- 通信の状態 ----
  const calls = (): LsCall[] => (s.calls ?? []).filter((c) => c.stage === s.stage && (c.from === 'hero' || c.to === 'hero'));
  /** 返事を待っている自分あての着信 */
  const incoming = (): LsCall | null => (s.phase === 'rooms' && inside ? calls().find((c) => c.to === 'hero' && !c.res) ?? null : null);
  /** 自分が出して、返事を見せる前・返事待ちの通信 */
  // 出した通信：返事が来るまでと、返事を見て「OK」を押すまで（reveal に残っている間）は、その画面のまま
  const outgoing = (): LsCall | null => calls().find((c) => c.from === 'hero' && c.stage === s.stage && (!c.res || reveal.has(c.id))) ?? null;
  const callsLeft = () => I.maxCalls - (hero().ic?.calls ?? 0);
  /** 通信できる相手（他チームの生きている人） */
  const targets = () => s.players.filter((id) => id !== 'hero' && s.p[id].alive && s.p[id].team >= 0 && s.p[id].team !== myTeam());
  const isAlly = (id: CharId) => (s.allies ?? []).some((x) => (x.a === 'hero' && x.b === id) || (x.b === 'hero' && x.a === id));

  // ---- 端末 ----
  function openTerm() {
    if (!inside || term) return;
    Sound.se('lsTermBoot');
    const el = h('div', { class: 'ls-overlay ls-term-ov' });
    const layer = openLayer(el, { name: 'lsTerm', pausesClock: false, onCancel: () => back() });
    term = { layer, el, screen: 'top', draft: { n: 1, wn: 1, trick: false }, key: '', memo: null, memoStage: s.stage };
    el.append(h('div', { class: 'ls-term boot' }, img('term_boot_1', 'ls-term-boot b1'), img('term_boot_2', 'ls-term-boot b2'), img('term_boot_3', 'ls-term-boot b3')));
    window.setTimeout(() => { if (term) paintTerm(true); }, 400);
    paint(true);
    requestRender();
  }
  function closeTerm(quiet = false) {
    if (!term) return;
    if (term.memo) closeLayer(term.memo);
    closeLayer(term.layer);
    term = null;
    if (!quiet) Sound.se('lsPowerOff');
    paint(true);
    requestRender();
  }
  function go(screen: Screen) {
    if (!term) return;
    term.screen = screen;
    if (screen === 'comms' && !term.draft.to) term.draft = { n: 1, wn: 1, trick: false };
    Sound.se('lsTermKey');
    paintTerm(true);
  }
  function back() {
    if (!term) return;
    if (term.memo) { closeLayer(term.memo); term.memo = null; return; }
    if (term.screen === 'comms' && term.draft.kind) { term.draft.kind = undefined; paintTerm(true); return; }
    if (term.screen === 'comms' && term.draft.to) { term.draft.to = undefined; paintTerm(true); return; }
    if (term.screen !== 'top') { go('top'); return; }
    closeTerm();
  }
  const tbtn = (label: string, run: () => void, o: { icon?: string; off?: boolean; cls?: string } = {}) => {
    const b = h('button', { class: `ls-tbtn${o.cls ? ` ${o.cls}` : ''}`, type: 'button', disabled: !!o.off }, o.icon ? img(o.icon, 'ic') : null, h('span', null, label));
    b.addEventListener('click', (e) => { e.stopPropagation(); if (!o.off) run(); });
    return b;
  };

  function paintTerm(force = false) {
    if (!term) return;
    const sec = Math.max(0, Math.ceil(host.left() / 1000));
    const now = performance.now();
    const pend = [...reveal.values()].some((x) => x > now) ? 1 : 0;
    const key = `${term.screen}|${JSON.stringify(term.draft)}|${JSON.stringify(calls())}|${hero().ic?.chill ? 1 : 0}|${bagSum(hero().bag)}|${pend}|${visitLog.length}`;
    // 残り秒だけが変わった時は数字だけ書き換える（毎秒描き直すと、下へスクロールしても上へ戻ってしまう。12-15 本人）
    if (!force && key === term.key) {
      const tm = term.el.querySelector<HTMLElement>('.ls-term-bar .time');
      if (tm) { tm.textContent = t('ls.term.left', { n: sec }); tm.classList.toggle('low', sec <= 10); }
      return;
    }
    const keep = term.key.split('|')[0] === term.screen ? [...term.el.querySelectorAll<HTMLElement>('.ls-term-left, .ls-term-right')].map((x) => x.scrollTop) : [];
    term.key = key;
    const sc = term.screen;
    const bar = h('div', { class: 'ls-term-bar' },
      h('b', null, 'FALSE CROWN'), h('span', null, t('ls.term.where', { n: s.stage, max: LS_STAGES })),
      h('span', { class: 'sp' }), h('span', { class: `time${sec <= 10 ? ' low' : ''}` }, t('ls.term.left', { n: sec })));
    const head = h('div', { class: 'ls-term-head' }, h('h2', null, t(`ls.term.title.${sc}`)), h('span', { class: 'sp' }),
      tbtn(t('ls.term.back'), () => back(), { icon: 'term_ic_back', off: sc === 'top' }),
      tbtn('TOP', () => go('top'), { icon: 'term_ic_top', off: sc === 'top' }),
      tbtn(t('ls.term.memo'), () => openMemo(), { icon: 'term_ic_memo' }));
    const main = h('div', { class: 'ls-term-main' }, h('div', { class: 'ls-term-left' }, ...screenBody(sc)), h('div', { class: 'ls-term-right' }, ...rightBody()));
    const p = hero();
    const bagTxt = LS_ITEMS.filter((it) => p.bag[it] > 0).map((it) => `${itemName(it)}×${p.bag[it]}`).join('　') || t('ls.term.bagEmpty');
    const foot = h('div', { class: 'ls-term-foot' },
      h('span', null, `${t('ls.bag')} ${lsUsed(p.lay ?? [])}/${LS_CELLS}${t('ls.gb.unit')}　${bagTxt}`), h('span', { class: 'sp' }),
      h('span', null, t('ls.term.callsLeft', { n: callsLeft(), max: I.maxCalls })),
      tbtn(t('ls.term.power'), () => closeTerm(), { icon: 'term_ic_power', cls: 'power' }));
    const box = h('div', { class: 'ls-term' }, bar, head, main, foot);
    const inc = incoming();
    if (inc) box.append(callCard(inc));
    term.el.replaceChildren(box);
    if (keep.length) box.querySelectorAll<HTMLElement>('.ls-term-left, .ls-term-right').forEach((x, i) => { x.scrollTop = keep[i] ?? 0; });
  }

  function screenBody(sc: Screen): HTMLElement[] {
    switch (sc) {
      case 'top': return [...fuseBody(), h('div', { class: 'ls-term-tiles' },
        tile('scout', 'term_ic_scout', t('ls.term.tile.scout'), t('ls.term.tile.scoutSub'), () => go('scout'), fnState('scout')),
        tile('supply', 'term_ic_supply', t('ls.term.tile.supply'), t('ls.term.tile.supplySub'), () => go('supply'), fnState('supply')),
        tile('comms', 'term_ic_comms', t('ls.term.tile.comms'), t('ls.term.tile.commsSub', { n: callsLeft() }), () => go('comms'), fnState('comms') || (callsLeft() <= 0 ? 'used' : '')),
        tile('chill', 'term_ic_sabotage', t('ls.term.tile.chill'), t('ls.term.tile.chillSub'), () => go('chill'), fnState('chill')))];
      case 'scout': return scoutBody(hero().inRoom?.snap ?? s.memo?.[s.stage]?.snap ?? []);
      case 'supply': {
        // 次のステージの設備（確かな事実）を先に。見込み（幅）はその下
        const [note, ...est] = supplyBody(hero().inRoom?.est ?? s.memo?.[s.stage]?.est ?? {});
        return [note, ...nextBody(hero().inRoom ? hero().inRoom!.next : s.memo?.[s.stage]?.next), ...alarmBody(), ...est];
      }
      case 'comms': return commsBody();
      case 'chill': return chillBody();
    }
  }
  /** 予備ヒューズ（隠しアイテム）：停電か、壊れた機能がある時に入れられる。直したことは全チームに知らされる */
  function fuseBody(): HTMLElement[] {
    const m: LsMove = { t: 'use', item: 'fuse' };
    if (!lsValid(s, 'hero', m)) return [];
    return [h('div', { class: 'ls-term-fuse' }, h('img', { src: hidArt('fuse'), alt: '' }), h('div', null, h('b', null, t('ls.term.fuse')), h('small', null, t('ls.term.fuseNote'))),
      tbtn(t('ls.term.fuse'), () => { if (!lsValid(s, 'hero', m)) return; host.submit(m); host.after(); Sound.se('lsBreaker'); visitLog.push(t('ls.term.fuse')); paintTerm(true); }, { cls: 'on' }))];
  }
  /** 段階③：端末の機能が壊れているか（原因は出さない） */
  const fnState = (f: LsTermFn): '' | 'broken' => ((hero().inRoom?.broken ?? []).includes(f) ? 'broken' : '');
  function tile(_id: string, icon: string, title: string, sub: string, run: () => void, state: '' | 'used' | 'broken' | boolean = '') {
    const st = state === true ? 'used' : state || '';
    const broken = !!st;
    const b = h('button', { class: `ls-term-tile${broken ? ' broken' : ''}${st === 'broken' ? ' fault' : ''}`, type: 'button' }, img(icon, 'ic'), h('b', null, title), h('small', null, st === 'broken' ? t('ls.term.faultSub') : sub),
      h('em', null, st === 'broken' ? t('ls.term.fault') : st === 'used' ? t('ls.term.used') : t('ls.term.ok')));
    b.addEventListener('click', (e) => { e.stopPropagation(); if (!broken) run(); else Sound.se('error'); });
    return b;
  }
  /** 偵察：入った時の他チームの3ゲージ（数字なし）・防寒着 */
  function scoutBody(snap: LsScout[]): HTMLElement[] {
    const rows: HTMLElement[] = [h('div', { class: 'ls-term-th' }, h('span', null, t('ls.term.who')), ...(['w', 'f', 't'] as const).map((k) => h('span', null, t(`ls.g.${k}`))))];
    const teams = [...new Set(snap.map((x) => x.team))].sort();
    for (const ti of teams) {
      rows.push(h('div', { class: 'ls-term-team' }, teamLabel(ti)));
      for (const x of snap.filter((y) => y.team === ti)) {
        rows.push(h('div', { class: `ls-term-row${x.alive ? '' : ' dead'}` },
          h('span', { class: 'nm' }, face(x.id, 'ls-face-xs'), host.name(x.id), isAlly(x.id) ? h('i', { class: 'ally' }, t('ls.term.allyTag')) : null),
          ...(x.alive ? (['w', 'f', 't'] as const).map((k) => h('span', { class: `bar g-${k}` }, h('i', { style: `width:${Math.max(0, Math.min(100, x.g[k]))}%` })))
            : [h('span', { class: 'gone' }, t('ls.term.down'))]),
          x.alive && x.wear ? h('small', { class: 'coat' }, itemName(x.wear === 2 ? 'coat2' : 'coat1')) : null));
      }
    }
    if (!snap.length) rows.push(h('div', { class: 'ls-term-none' }, t('ls.term.noData')));
    return [h('div', { class: 'ls-term-list' }, ...rows)];
  }
  /** 物資の見込み：このステージ、自分のチームの3部屋に入っていた量（本当の数は幅の中） */
  function supplyBody(est: Partial<Record<LsItem, [number, number]>>): HTMLElement[] {
    const groups: [string, LsItem[]][] = [['water', ['water']], ['food', ['bread', 'can', 'cook']], ['supply', ['kairo', 'coat1', 'coat2', 'blanket', 'heater']]];
    const out: HTMLElement[] = [h('div', { class: 'ls-term-note' }, t('ls.term.supplyNote'))];
    for (const [room, items] of groups) {
      out.push(h('div', { class: 'ls-term-team' }, roomName(room as 'water')));
      out.push(h('div', { class: 'ls-term-est' }, ...items.map((it) => {
        const r = est[it];
        return h('span', { class: 'cell' }, itemIcon(it), h('b', null, itemName(it)), h('em', null, r ? (r[0] === r[1] ? String(r[0]) : `${r[0]}〜${r[1]}`) : '—'));
      })));
    }
    return out;
  }
  /** 段階③：次のステージの自チームの設備（事前に決まった事実。最終ステージは出さない） */
  function nextBody(next: LsLockable[] | null | undefined): HTMLElement[] {
    if (next === undefined) return [];
    const head = h('div', { class: 'ls-term-team' }, t('ls.term.nextTitle'));
    if (next === null) return [head, h('div', { class: 'ls-term-none' }, t('ls.term.nextLast'))];
    return [head, h('div', { class: 'ls-term-fac' }, ...LS_LOCKABLE.map((f) => {
      const lock = next.includes(f);
      return h('span', { class: `cell${lock ? ' lock' : ''}` }, img(lock ? 'term_st_lock' : 'term_st_ok', 'st'), h('b', null, t(`ls.fac.${f}`)), h('em', null, t(lock ? 'ls.term.facLock' : 'ls.term.facOk')));
    }))];
  }

  /** 次のステージの異変と、鍵が開いた記録（誰かは出ない。12-15） */
  function alarmBody(): HTMLElement[] {
    const r = hero().inRoom;
    if (!r) return [];
    const out: HTMLElement[] = [];
    if (s.stage < LS_STAGES && r.nextAlarm !== undefined) out.push(h('div', { class: `ls-term-alarm${r.nextAlarm ? ' on' : ''}` }, r.nextAlarm ? alarmIcon(r.nextAlarm) : null, h('b', null, r.nextAlarm ? t('ls.term.nextAlarm', { name: t(`ls.alarm.${r.nextAlarm}`) }) : t('ls.term.nextAlarmNone'))));
    for (const k of r.keys ?? []) out.push(h('div', { class: 'ls-term-keylog' }, t('ls.term.keyLog', { n: k.stage, team: teamLabel(k.team), room: roomName(k.room) })));
    return out;
  }

  // ---- 通信 ----
  function commsBody(): HTMLElement[] {
    const d = term!.draft;
    const og = outgoing();
    if (og) return [callStatus(og)];
    if (callsLeft() <= 0) return [h('div', { class: 'ls-term-none' }, t('ls.term.noCalls'))];
    if (!d.to) {
      const list = targets();
      return [h('div', { class: 'ls-term-note' }, t('ls.term.pickWho')), h('div', { class: 'ls-term-list' }, ...[...new Set(list.map((id) => s.p[id].team))].sort().flatMap((ti) => [
        h('div', { class: 'ls-term-team' }, teamLabel(ti)),
        ...list.filter((id) => s.p[id].team === ti).map((id) => {
          const busy = (s.calls ?? []).some((c) => c.stage === s.stage && !c.res && (c.to === id || c.from === id));
          // 段階③：相手チームの端末の通信が壊れていると届かない（原因は出さない）
          const deaf = (s.teams[s.p[id].team]?.term ?? []).includes('comms');
          const rg = host.regard(id);
          const b = h('button', { class: 'ls-term-row pick', type: 'button', disabled: busy || deaf }, h('span', { class: 'nm' }, face(id, 'ls-face-xs'), host.name(id), isAlly(id) ? h('i', { class: 'ally' }, t('ls.term.allyTag')) : null),
            h('span', { class: 'ls-term-regard' }, h('span', { class: `tr ${rg.trust}` }, t('ls.term.regardTrust', { v: t(`ls.team.trust_${rg.trust}`) })), h('span', { class: 'fr' }, t('ls.term.regardFriend', { n: rg.friend }))),
            h('small', null, busy ? t('ls.term.busy') : deaf ? t('ls.term.deaf') : ''));
          b.addEventListener('click', (e) => { e.stopPropagation(); d.to = id; Sound.se('lsTermKey'); paintTerm(true); });
          return b;
        })])), h('div', { class: 'ls-term-none' }, list.length ? '' : t('ls.term.nobody'))];
    }
    if (!d.kind) {
      const k = (kind: LsCallKind | 'trade', icon: string, off = false) => tile(kind, icon, t(`ls.term.kind.${kind}`), t(`ls.term.kind.${kind}Sub`), () => { d.kind = kind; Sound.se('lsTermKey'); paintTerm(true); }, off);
      return [h('div', { class: 'ls-term-note' }, h('span', { class: 'nm' }, face(d.to, 'ls-face-xs'), host.name(d.to), `（${teamLabel(s.p[d.to].team)}）`)),
        h('div', { class: 'ls-term-tiles four' }, k('ally', 'term_ic_coop', isAlly(d.to)), k('info', 'term_ic_info'), k('trade', 'term_ic_trade'), k('ask', 'term_ic_ask'))];
    }
    return [draftForm(d)];
  }
  /** 中身を決めて送る */
  function draftForm(d: Draft): HTMLElement {
    const to = d.to!;
    const p = hero();
    const box = h('div', { class: 'ls-term-form' });
    const stepper = (n: number, max: number, set: (v: number) => void) => h('span', { class: 'ls-term-step' },
      tbtn('－', () => { if (n > 1) { set(n - 1); paintTerm(true); } }, { off: n <= 1 }), h('b', null, String(n)), tbtn('＋', () => { if (n < max) { set(n + 1); paintTerm(true); } }, { off: n >= max }));
    const itemPick = (cur: LsItem | undefined, list: LsItem[], set: (it: LsItem) => void) => h('div', { class: 'ls-term-items' }, ...list.map((it) => {
      const b = h('button', { class: `ls-term-item${cur === it ? ' on' : ''}`, type: 'button' }, itemIcon(it), h('small', null, itemName(it)));
      b.addEventListener('click', (e) => { e.stopPropagation(); set(it); Sound.se('select'); paintTerm(true); });
      return b;
    }));
    let move: LsMove | null = null;
    let say = '';
    const vars = { name: host.name(to) };
    if (d.kind === 'ally') {
      move = { t: 'call', to, kind: 'ally' };
      say = t('ls.term.me.ally', vars);
    } else if (d.kind === 'info') {
      move = { t: 'call', to, kind: 'info' };
      say = t('ls.term.me.info', vars);
    } else if (d.kind === 'trade') {
      // あげる・ちょうだい・交換（物が無ければ「ちょうだい」だけ）
      const have = LS_ITEMS.filter((it) => p.bag[it] > 0);
      if (!d.mode) d.mode = 'beg';
      box.append(h('div', { class: 'ls-term-tabs' },
        ...(['gift', 'beg', 'swap'] as const).map((m) => tbtn(t(`ls.term.kind.${m}`), () => { d.mode = m; d.item = undefined; d.want = undefined; d.n = 1; d.wn = 1; d.trick = false; paintTerm(true); }, { cls: d.mode === m ? 'on' : '', off: m !== 'beg' && !have.length }))));
      const tm = d.mode;
      if (tm === 'gift') {
        box.append(h('div', { class: 'ls-term-lbl' }, t('ls.term.giveWhat')), itemPick(d.item, have, (it) => { d.item = it; d.n = 1; }));
        if (d.item) box.append(h('div', { class: 'ls-term-lbl' }, t('ls.term.howMany')), stepper(d.n, Math.min(I.maxN, p.bag[d.item]), (v) => { d.n = v; }));
        if (d.item) { move = { t: 'call', to, kind: 'gift', item: d.item, n: d.n }; say = t('ls.term.me.gift', { ...vars, item: itemName(d.item), n: d.n }); }
      } else if (tm === 'beg') {
        box.append(h('div', { class: 'ls-term-lbl' }, t('ls.term.wantWhat')), itemPick(d.item, LS_ITEMS.filter((it) => it !== 'cook' && it !== 'spoiled'), (it) => { d.item = it; d.n = 1; }));
        if (d.item) box.append(h('div', { class: 'ls-term-lbl' }, t('ls.term.howMany')), stepper(d.n, I.maxN, (v) => { d.n = v; }));
        if (d.item) { move = { t: 'call', to, kind: 'beg', item: d.item, n: d.n }; say = t('ls.term.me.beg', { ...vars, item: itemName(d.item), n: d.n }); }
      } else {
        box.append(h('div', { class: 'ls-term-lbl' }, t('ls.term.giveWhat')), itemPick(d.item, have, (it) => { d.item = it; d.n = 1; if (d.want === it) d.want = undefined; }));
        if (d.item) box.append(stepper(d.n, Math.min(I.maxN, p.bag[d.item]), (v) => { d.n = v; }));
        box.append(h('div', { class: 'ls-term-lbl' }, t('ls.term.forWhat')), itemPick(d.want, LS_ITEMS.filter((it) => it !== 'cook' && it !== 'spoiled' && it !== d.item), (it) => { d.want = it; d.wn = 1; }));
        if (d.want) box.append(stepper(d.wn, I.maxN, (v) => { d.wn = v; }));
        if (d.item && d.want) {
          // だます：受け取るだけで送らない（相手には送ったように見える）
          box.append(h('label', { class: 'ls-term-trick' }, (() => { const c = h('input', { type: 'checkbox' }) as HTMLInputElement; c.checked = d.trick; c.addEventListener('change', () => { d.trick = c.checked; paintTerm(true); }); return c; })(), h('span', null, t('ls.term.trick'))));
          move = { t: 'call', to, kind: 'swap', item: d.item, n: d.n, want: d.want, wn: d.wn, send: d.trick ? 0 : d.n };
          say = t('ls.term.me.swap', { ...vars, item: itemName(d.item), n: d.n, want: itemName(d.want), wn: d.wn });
        }
      }
    } else if (d.kind === 'ask') {
      const mates = lsAlive(s, s.teams[s.p[to].team]).filter((x) => x !== to);
      box.append(h('div', { class: 'ls-term-lbl' }, t('ls.term.aboutWho')), h('div', { class: 'ls-term-items' }, ...mates.map((id) => {
        const b = h('button', { class: `ls-term-item${d.about === id ? ' on' : ''}`, type: 'button' }, face(id, 'ls-face-xs'), h('small', null, host.name(id)));
        b.addEventListener('click', (e) => { e.stopPropagation(); d.about = id; Sound.se('select'); paintTerm(true); });
        return b;
      })));
      box.append(h('div', { class: 'ls-term-lbl' }, t('ls.term.askWhat')), h('div', { class: 'ls-term-tabs' }, ...(['help', 'hinder', 'drop'] as const).map((a) =>
        tbtn(t(`ls.term.ask.${a}`), () => { d.ask = a; paintTerm(true); }, { cls: d.ask === a ? 'on' : '' }))));
      if (d.about && d.ask) {
        move = { t: 'call', to, kind: 'ask', about: d.about, ask: d.ask };
        say = t(`ls.term.me.ask.${d.ask}`, { ...vars, about: host.name(d.about) });
      }
    }
    const ok = !!move && lsValid(s, 'hero', move);
    // 送れない時は理由を出す（着信が先・相手が別の通話中。ボタンが暗いだけだと詰んだように見える）
    const busyMe = (s.calls ?? []).some((c) => c.stage === s.stage && !c.res && (c.to === 'hero' || c.from === 'hero'));
    const busyTo = (s.calls ?? []).some((c) => c.stage === s.stage && !c.res && (c.to === to || c.from === to));
    const why = move && !ok ? (busyMe ? t('ls.term.whyIncoming') : busyTo ? t('ls.term.whyBusy', vars) : '') : '';
    const sayEl = h('div', { class: 'ls-term-say' }, say ? `「${say}」` : t('ls.term.fill'), why ? h('small', { class: 'why' }, why) : null);
    const send = tbtn(t('ls.term.send'), () => {
      if (!move || !lsValid(s, 'hero', move)) { Sound.se('error'); return; }
      const before = (s.calls ?? []).length;
      host.submit(move);
      host.after();
      const c = (s.calls ?? [])[before];
      if (c) reveal.set(c.id, performance.now() + 1800 + Math.random() * 1400);
      visitLog.push(t('ls.term.log.sent', { name: host.name(to), say }));
      Sound.se('lsConnect');
      term!.draft = { n: 1, wn: 1, trick: false };
      paintTerm(true);
    }, { cls: 'send', off: !ok });
    // 送るボタンは台詞の横に（縦に積むと iPhone の高さで下に隠れる）
    box.append(h('div', { class: 'ls-term-go' }, sayEl, send));
    return box;
  }
  /** 出した通信：呼び出し中 → 返事 */
  function callStatus(c: LsCall): HTMLElement {
    const waiting = !c.res || (reveal.get(c.id) ?? 0) > performance.now();
    if (waiting) { window.setTimeout(() => term && paintTerm(true), 400); return h('div', { class: 'ls-term-wait' }, face(c.to, 'ls-face-m'), h('b', null, host.name(c.to)), h('span', { class: 'dots' }, t('ls.term.calling'))); }
    return h('div', { class: 'ls-term-wait' }, face(c.to, 'ls-face-m'), h('b', null, host.name(c.to)), h('div', { class: 'reply' }, `「${replyLine(c)}」`), h('div', { class: 'result' }, resultText(c)),
      tbtn(t('ls.term.ok2'), () => { reveal.delete(c.id); paintTerm(true); }));
  }
  /** 相手の返事（人ごとの口調） */
  function replyLine(c: LsCall): string {
    // 原案500（通信の返事）：断る理由（信用できない・自分も足りない・今の仲間を優先）で言い方を変える
    if (c.res !== 'yes') {
      const r = host.rel(c.to, c.from);
      const need = (c.kind === 'beg' || c.kind === 'swap') && Math.min(s.p[c.to].g.w, s.p[c.to].g.f, s.p[c.to].g.t) < 40;
      return host.line(lsKey('call.no', r.includes('distrust') && 'distrust', c.kind === 'ally' && 'ally', need && 'need', c.kind === 'ask' && 'ask'), c.to);
    }
    if (c.kind === 'beg' && c.n && (c.back ?? 0) > 0 && (c.back ?? 0) < c.n) return host.line('call.yes.beg.part', c.to, { n: c.back ?? 0, item: c.item ? itemName(c.item) : '' });
    const kind = c.kind === 'ask' ? `ask.${c.ask}` : c.kind;
    return host.line(`call.yes.${kind}`, c.to, { items: c.claim ? itemsText(c.claim) || t('ls.term.nothing') : t('ls.term.nothing'), n: c.back ?? 0, item: c.item ? itemName(c.item) : '', want: c.want ? itemName(c.want) : '', about: c.about ? host.name(c.about) : '' });
  }
  /** 実際に動いた物（自分には本当の数が分かる） */
  function resultText(c: LsCall): string {
    if (c.res !== 'yes') return t('ls.term.res.no');
    switch (c.kind) {
      case 'ally': return t('ls.term.res.ally', { name: host.name(c.to) });
      case 'info': return t('ls.term.res.info');
      case 'gift': return t('ls.term.res.gift', { item: itemName(c.item!), n: c.gave ?? 0 });
      case 'beg': return (c.got ?? 0) > 0 ? t('ls.term.res.got', { item: itemName(c.item!), n: c.got ?? 0 }) : t('ls.term.res.gotNone');
      case 'swap': return `${t('ls.term.res.gift', { item: itemName(c.item!), n: c.gave ?? 0 })}　${(c.got ?? 0) > 0 ? t('ls.term.res.got', { item: itemName(c.want!), n: c.got ?? 0 }) : t('ls.term.res.gotNone')}`;
      case 'ask': return t('ls.term.res.ask');
    }
  }

  // ---- 着信 ----
  function callCard(c: LsCall): HTMLElement {
    const p = hero();
    const v = { item: c.item ? itemName(c.item) : '', n: c.n ?? 0, want: c.want ? itemName(c.want) : '', wn: c.wn ?? 0, about: c.about ? host.name(c.about) : '', name: host.name(c.from) };
    const kind = c.kind === 'ask' ? `ask.${c.ask}` : c.kind;
    const reply = (yes: boolean, extra: Partial<{ send: number; claim: Bag }> = {}) => {
      const m: LsMove = { t: 'callReply', id: c.id, yes, ...extra };
      if (!lsValid(s, 'hero', m)) { Sound.se('error'); return; }
      host.submit(m);
      host.after();
      visitLog.push(t(yes ? 'ls.term.log.yes' : 'ls.term.log.no', { name: host.name(c.from), what: t(`ls.term.kindShort.${c.kind}`) }));
      Sound.se('lsConnect');
      paintTerm(true);
      paint(true);
    };
    const opts: HTMLElement[] = [];
    switch (c.kind) {
      case 'info': {
        const truth = { ...p.bag };
        const half = emptyBag();
        for (const it of LS_ITEMS) half[it] = Math.floor(p.bag[it] / 2);
        opts.push(tbtn(t('ls.term.in.truth'), () => reply(true, { claim: truth })), tbtn(t('ls.term.in.less'), () => reply(true, { claim: half })));
        break;
      }
      case 'beg': {
        const have = p.bag[c.item!] ?? 0;
        opts.push(tbtn(t('ls.term.in.give', { n: Math.min(have, c.n!) }), () => reply(true, { send: Math.min(have, c.n!) }), { off: have <= 0 }));
        opts.push(tbtn(t('ls.term.in.pretend'), () => reply(true, { send: 0 })));
        break;
      }
      case 'swap': {
        const have = p.bag[c.want!] ?? 0;
        opts.push(tbtn(t('ls.term.in.swap'), () => reply(true, { send: Math.min(have, c.wn!) }), { off: have <= 0 }));
        opts.push(tbtn(t('ls.term.in.pretend'), () => reply(true, { send: 0 })));
        break;
      }
      default:
        opts.push(tbtn(t(`ls.term.in.yes.${c.kind}`), () => reply(true)));
    }
    opts.push(tbtn(t('ls.term.in.no'), () => reply(false), { cls: 'no' }));
    return h('div', { class: 'ls-term-call' },
      h('div', { class: 'who' }, face(c.from, 'ls-face-m'), h('div', null, h('small', null, t('ls.term.incoming', { team: teamLabel(s.p[c.from].team) })), h('b', null, host.name(c.from)))),
      h('div', { class: 'say' }, `「${host.line(lsKey(`call.ask.${kind}`, (c.kind === 'beg' || c.kind === 'ally') && lsDanger(s.p[c.from].g) === 'danger' && 'dying', ...host.rel(c.from, 'hero').filter((x) => x === 'lover' || x === 'close' || x === 'grown' || x === 'rival')), c.from, v)}」`),
      h('div', { class: 'opts' }, ...opts));
  }

  // ---- 温度 ----
  function chillBody(): HTMLElement[] {
    const d = term!.draft as Draft & { cTeam?: number; cWhere?: LsChillWhere; tab?: 'chill' | 'sabo'; sFn?: LsTermFn };
    // 妨害：温度を下げる・故障工作（段階③。次のステージの自チームの端末の機能を1つ壊す。実行すると端末が落ちて部屋を出る）
    const tabs = h('div', { class: 'ls-term-tabs mode' }, ...(['chill', 'sabo'] as const).map((k) => tbtn(t(`ls.term.sab.${k}`), () => { d.tab = k; Sound.se('lsTermKey'); paintTerm(true); }, { cls: (d.tab ?? 'chill') === k ? 'on' : '' })));
    if (fnState('chill') === 'broken') return [h('div', { class: 'ls-term-none' }, t('ls.term.faultSub'))];
    if (d.tab === 'sabo') return [tabs, ...saboBody(d)];
    if (hero().ic?.chill) return [tabs, h('div', { class: 'ls-term-none' }, t('ls.term.chillDone'))];
    const out: HTMLElement[] = [tabs, h('div', { class: 'ls-term-note' }, t('ls.term.chillNote'))];
    out.push(h('div', { class: 'ls-term-lbl' }, t('ls.term.chillWho')), h('div', { class: 'ls-term-tabs col' }, ...s.teams.map((g, ti) => {
      const alive = lsAlive(s, g);
      const b = tbtn('', () => { d.cTeam = ti; Sound.se('select'); paintTerm(true); }, { cls: d.cTeam === ti ? 'on' : '', off: !alive.length });
      // 1行目にチーム名、2行目に名前（小さめ）。3行に折れて下の「どの部屋を」の帯にもぐらないように
      b.querySelector('span')?.replaceChildren(h('b', null, teamLabel(ti)), h('small', null, alive.map(host.name).join('・')));
      return b;
    })));
    const where = h('div', { class: 'ls-term-form' }, h('div', { class: 'ls-term-lbl' }, t('ls.term.chillWhere')), h('div', { class: 'ls-term-tabs' }, ...(s.stage < LS_STAGES ? ['bed', 'common', 'dark'] as const : ['bed', 'common'] as const).map((w) =>
      tbtn(t(`ls.term.where.${w}`), () => { d.cWhere = w; Sound.se('select'); paintTerm(true); }, { cls: d.cWhere === w ? 'on' : '' }))));
    const m: LsMove | null = d.cTeam !== undefined && d.cWhere ? { t: 'chill', team: d.cTeam, where: d.cWhere } : null;
    const red = redButton(t('ls.term.chillGo'), { size: 120, cls: 'ls-term-red' });
    red.setDisabled(!m || !lsValid(s, 'hero', m));
    red.el.addEventListener('click', () => {
      if (!m || !lsValid(s, 'hero', m)) return;
      host.submit(m);
      host.after();
      Sound.se('lsBreaker');
      visitLog.push(t('ls.term.log.chill', { team: teamLabel(m.team), where: t(`ls.term.where.${m.where}`) }));
      paintTerm(true);
    });
    // 場所と赤いボタンを横に並べる（縦に積むと iPhone の高さで赤いボタンが下にはみ出す）
    out.push(h('div', { class: 'ls-term-go flat' }, where, red.el));
    return out;
  }

  function saboBody(d: { sFn?: LsTermFn }): HTMLElement[] {
    if (s.stage >= LS_STAGES) return [h('div', { class: 'ls-term-none' }, t('ls.term.saboLast'))];
    const traded = (s.calls ?? []).some((c) => c.stage === s.stage && (c.from === 'hero' || c.to === 'hero') && c.res === 'yes' && (c.kind === 'gift' || c.kind === 'beg' || c.kind === 'swap'));
    if (traded) return [h('div', { class: 'ls-term-none' }, t('ls.term.saboTraded'))];
    const out: HTMLElement[] = [h('div', { class: 'ls-term-note' }, t('ls.term.saboNote'))];
    out.push(h('div', { class: 'ls-term-tabs' }, ...LS_TERM_FNS.map((f) => tbtn(t(`ls.term.tile.${f}`), () => { d.sFn = f; Sound.se('select'); paintTerm(true); }, { cls: d.sFn === f ? 'on' : '' }))));
    const m: LsMove | null = d.sFn ? { t: 'sabo', fn: d.sFn } : null;
    const red = redButton(t('ls.term.saboGo'), { size: 120, cls: 'ls-term-red' });
    red.setDisabled(!m || !lsValid(s, 'hero', m));
    red.el.addEventListener('click', () => { if (m && lsValid(s, 'hero', m)) void leave(m.fn); });
    out.push(h('div', { class: 'ls-term-go flat' }, h('div', { class: 'ls-term-none' }, t('ls.term.saboWarn')), red.el));
    return out;
  }

  // ---- 右の欄：この訪問の記録・前のステージの温度の記録 ----
  function rightBody(): HTMLElement[] {
    const log = hero().inRoom?.log ?? s.memo?.[s.stage]?.log ?? [];
    const own = hero().inRoom?.own ?? [];
    return [h('h3', null, t('ls.term.logTitle')),
      ...(visitLog.length ? visitLog.slice(-6).map((x) => h('div', { class: 'ls-term-logline' }, x)) : [h('div', { class: 'ls-term-none' }, t('ls.term.logNone'))]),
      h('h3', null, t('ls.term.prevTitle')),
      ...(s.stage <= 1 ? [h('div', { class: 'ls-term-none' }, t('ls.term.prevFirst'))]
        : log.length ? log.map((x) => h('div', { class: 'ls-term-logline' }, t('ls.term.prevLine', { team: teamLabel(x.team), where: t(`ls.term.where.${x.where}`) })))
          : [h('div', { class: 'ls-term-none' }, t('ls.term.prevNone'))]),
      // 12-25：自分のチームの端末の記録（仲間の報告が本当だったかが分かる）
      h('h3', null, t('ls.term.ownTitle')),
      ...(own.length ? own.slice(-4).map((x) => h('div', { class: 'ls-term-logline' }, t('ls.term.ownLine', { n: x.stage, name: host.name(x.who), team: teamLabel(x.team), where: t(`ls.term.where.${x.where}`) })))
        : [h('div', { class: 'ls-term-none' }, t('ls.term.ownNone'))]),
      h('div', { class: 'ls-term-none' }, t('ls.term.memoNote'))];
  }

  // ---- 個人メモ（ステージごと。自分だけ） ----
  function openMemo() {
    if (!term || term.memo) return;
    Sound.se('bookOpen');
    const el = h('div', { class: 'ls-overlay ls-memo-ov' });
    term.memo = openLayer(el, { name: 'lsMemo', pausesClock: false, onCancel: () => closeMemo() });
    term.memoStage = s.memo?.[s.stage] ? s.stage : Math.max(1, ...Object.keys(s.memo ?? {}).map(Number));
    paintMemo();
  }
  function closeMemo() {
    if (!term?.memo) return;
    closeLayer(term.memo);
    term.memo = null;
    Sound.se('bookClose');
  }
  function paintMemo() {
    if (!term?.memo) return;
    const st = term.memoStage;
    const m = s.memo?.[st];
    const tabs = h('div', { class: 'ls-memo-tabs' }, ...Array.from({ length: LS_STAGES }, (_, i) => i + 1).map((n) => {
      const b = h('button', { class: `ls-memo-tab${n === st ? ' on' : ''}`, type: 'button', disabled: !s.memo?.[n] }, `S${n}`);
      b.addEventListener('click', (e) => { e.stopPropagation(); term!.memoStage = n; Sound.se('page'); paintMemo(); });
      return b;
    }));
    const body: HTMLElement[] = [];
    if (!m) body.push(h('div', { class: 'ls-term-none' }, t('ls.term.memoEmpty')));
    else {
      body.push(h('h3', null, t('ls.term.title.scout')), ...scoutBody(m.snap ?? []));
      body.push(h('h3', null, t('ls.term.title.supply')), ...supplyBody(m.est ?? {}).slice(1), ...nextBody(m.next));
      const mine = (s.calls ?? []).filter((c) => c.stage === st && (c.from === 'hero' || c.to === 'hero') && c.res);
      body.push(h('h3', null, t('ls.term.title.comms')), ...(mine.length ? mine.map((c) => h('div', { class: 'ls-term-logline' }, `${c.from === 'hero' ? `→ ${host.name(c.to)}` : `← ${host.name(c.from)}`}　${t(`ls.term.kindShort.${c.kind}`)}　${c.from === 'hero' ? resultText(c) : t(c.res === 'yes' ? 'ls.term.res.yesShort' : 'ls.term.res.no')}`)) : [h('div', { class: 'ls-term-none' }, t('ls.term.logNone'))]));
    }
    const panel = h('div', { class: 'ls-memo' }, h('div', { class: 'ls-memo-head' }, h('h2', null, t('ls.term.memoTitle')), h('span', { class: 'sp' }), tbtn(t('ls.term.close'), () => closeMemo())),
      tabs, h('div', { class: 'ls-term-note' }, t('ls.term.memoNote2')), h('div', { class: 'ls-memo-body' }, ...body));
    term.memo.el.replaceChildren(panel);
  }

  /** 保存から再開した時：変電室の中にいたら、そのまま中から */
  function resume(): boolean {
    const p = hero();
    if (s.phase !== 'rooms' || !p.alive || p.out || !p.inRoom || p.room !== 'info') return false;
    void enter();
    return true;
  }
  function dispose() {
    closeTerm(true);
    host.closeBag();
    if (inside) closeLayer(inside.layer);
    inside = null;
    setWorldCanvas('ls-info', null);
    delete ROOMS[LS_INFO_ROOM];
  }
  /** 開発版の自動確認用：机の前まで飛んで端末を開き、画面を切り替える */
  function devAct(screen: Screen | 'memo' = 'top') {
    if (!inside) return;
    const a = game.actors.hero;
    a.pos.x = DESK.x; a.pos.y = DESK.y; a.path = []; a.step = undefined; a.pos.dir = 'up';
    if (!term) openTerm();
    window.setTimeout(() => { if (!term) return; if (screen === 'memo') openMemo(); else go(screen); }, 500);
  }
  return { enter, leave, move, resume, dispose, devAct, fieldAct, active: () => !!inside, termOpen: () => !!term };
}
