/**
 * クラウン・ゲート（試作）の「会場の時間」（ui/hall.ts の競技ごとの部品）。各ラウンドの相談の 60 秒は、ホールを歩いて話す。
 *
 * - 会話のコマンド：行き先を聞く／協力を提案する（顔と門のボタンで、各人の門を決める。「私は赤、あなたは青」も可）／
 *   別の門を勧める／（会話を終える は talk.ts）。NPC から持ちかけられた話があれば「持ちかけられた話に答える」。
 * - 複数人への提案：近くにいる人を加えられる。各人がその場で答え、承諾の状態が図で分かる。
 * - NPC は方針（誰に何を持ちかけるか）を決めた後、相手の所へ歩いて話す。主人公への話は主人公の所へ来て話しかける。
 *   NPC 同士の話の中身は聞こえない（誰と誰が話したかは見える）。
 * - 承諾しても行動は強制しない。NPC は聞いた話・約束を材料に、締切までに自分で考え直す。
 * - 選択（スクリーンで選ぶ）は締切まで変えられ、閉じても残る。未選択は締切で白。
 */
import { tn } from '../../npc/speech';
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import { gateLine, gateName } from '../../core/day1proto';
import { firstVenueWord } from '../../core/gathertalk';
import { buildCtx, stepNpcs } from '../../core/runner';
import { rel, rngOf, shortName } from '../../core/state';
import type { MatchSlot } from '../../core/types';
import { ALL_IDS, NPC_BY_ID, type CharId, type NpcId } from '../../data/characters';
import { cgReactions } from '../../matches/cginfo';
import { isCold } from '../../matches/talkcore';
import { t } from '../../i18n/i18n';
import { boardOf, boardVerdict, canOffer, CAPPED, capOf, factsOf, matesOf, membersOf, ptsOf, CG, CG_DEAL, CG_DESK, CG_ROUNDS, DEFAULT_GATE, GATES, paidDealOf, refusesTeam, shunsOf, whysOf, type CgMove, type CgOffer, type CgState, type CgView, type CgWhy, type Gate } from '../../matches/cg';
import { willGoDesk, type Claim } from '../../matches/cgmeet';
import { newMemory, openGateMeeting, type MeetHelp, type MeetResult } from './cgmeet';
import { moodOf, murmurKey } from '../../matches/talkcore';
import { TALK_PROTO } from '../../dev/talkproto';
import { RECEPTION, recState, reserveQueue, SERVICE_TILE } from '../../world/reception';
import { openDesk } from '../desk';
import { doorApproach } from '../../world/maps';
import { consultScore, roomById, STRATEGY_ROOMS, type StrategyRoom } from '../../core/strategy';
import { ROOMS } from '../../world/maps';
import { distToMeeting, hallDoorOf, isMeetingRoom, MEETING_MAPS, walkOutOfMeeting, walkToMeeting } from '../../world/meeting';
import { intelLine, intelView, myTotalText, openCgInfo } from './cginfo';
import { collisionOf, dirTo, enterDoor, moveActor, occupiedSet, placeIn, setPathTo, setRouteTo, speedOf } from '../../world/sim';
import { GATHER_HERO, GATHER_ROWS, HALL_SCREEN } from '../../world/hallspots';
import { releaseZoom, screenZoom } from '../asmbrief';
import { numStepper } from '../stepper';
import { face, portraitUrl } from '../art';
import { button, choose, clear, closeLayer, closeX, fade, h, openLayer, toast, topLayer, type Layer } from '../dom';
import { setScreenProvider } from '../worldscreen';
import { nearHero, type HallCommand, type HallHooks, type HallTalkApi } from '../hall';
import type { MatchUi } from '../matchui';
import { promiseDiagram, swornGate } from './cg';
import { mannerRow } from '../talkcard';
import type { Manner } from '../../core/talkjudge';
import { isTrueAlly } from '../../core/friendship';

/**
 * 門の依頼の画面：相手・ラウンド・門・メダル数を、払う前に全部見せる。返り値は門とメダル数（やめたら null）。
 * fixedGate は門を変えられない時（頼まれた側が値段だけ言い直す）、minPieces は最低の数。
 */
function requestEditor(o: { who: CharId; name: string; round: number; have: number; gate?: Gate; pieces?: number; fixedGate?: boolean; minPieces?: number; heroDoer?: boolean; mb?: { m: Manner } }): Promise<{ gate: Gate; pieces: number } | null> {
  return new Promise((resolve) => {
    let layer: Layer;
    let gate: Gate | undefined = o.gate;
    const min = o.minPieces ?? 0;
    // 自分が払う時は所持まで。自分がもらう時は上限まで
    const max = o.heroDoer ? CG_DEAL.maxPieces : Math.min(CG_DEAL.maxPieces, o.have);
    let n = Math.max(min, Math.min(max, o.pieces ?? (o.heroDoer ? min : Math.min(1, max))));
    const body = h('div', { class: 'req-edit' });
    const done = (v: { gate: Gate; pieces: number } | null) => { closeLayer(layer); resolve(v); };
    const draw = () => {
      clear(body);
      body.append(h('div', { class: 'req-who' }, face(o.who), h('b', null, o.name), h('span', { class: 'dim small' }, t('cg.roundN', { n: o.round + 1, max: CG_ROUNDS }))));
      body.append(h('div', { class: 'req-lbl' }, o.heroDoer ? t('req.inGate') : t('req.gate', { name: o.name })), h('div', { class: 'req-gates' }, GATES.map((g) => button(gateName(g), () => { if (o.fixedGate) return; gate = g; Sound.se('chip'); draw(); }, { small: true, disabled: o.fixedGate && g !== gate, cls: `cg-gbtn g-${g}${gate === g ? ' on' : ''}` }))));
      // 競技中の個人間のメダルのやり取りは無し（2026-12-01）：上限が 0 の間はメダルの段を出さない
      if (CG_DEAL.maxPieces > 0) body.append(h('div', { class: 'req-lbl' }, t('req.pieces'), h('span', { class: 'dim small' }, `　${t('req.have', { n: o.have })}`)),
        h('div', { class: 'req-step' }, numStepper({ min, max, value: n, none: t('req.none'), onStep: (d) => { n = Math.max(min, Math.min(max, n + d)); Sound.se('chip'); draw(); } }).el));
      // 払う前の確かめ：相手・ラウンド・門・メダル
      body.append(h('div', { class: 'req-sum' },
        h('span', null, h('small', null, t('req.sumWho')), h('b', null, o.name)),
        h('span', null, h('small', null, t('req.sumRound')), h('b', null, String(o.round + 1))),
        h('span', null, h('small', null, t('req.sumGate')), gate ? h('b', { class: `cg-dot g-${gate}` }, gateName(gate)) : h('b', null, '—')),
        CG_DEAL.maxPieces > 0 ? h('span', null, h('small', null, t('req.sumPieces')), h('b', null, n ? t('req.prepaid', { n }) : t('req.free'))) : null));
      body.append(h('div', { class: 'dim small' }, t(CG_DEAL.maxPieces > 0 ? 'req.note' : 'req.noteFree')));
      if (o.mb) body.append(mannerRow(() => o.mb!.m, (m) => { o.mb!.m = m; }));
      const label = o.heroDoer ? t('req.askBtn', { n }) : n ? t('req.sendPaid', { n }) : t('req.sendFree');
      body.append(h('div', { class: 'row', style: 'gap:8px;justify-content:center;flex-wrap:wrap' },
        button(t('common.cancel'), () => done(null), { kind: 'ghost' }),
        button(label, () => gate && done({ gate, pieces: n }), { kind: 'primary', disabled: !gate || (!o.heroDoer && n > o.have) })));
    };
    draw();
    layer = openLayer(h('div', { class: 'overlay' }, h('div', { class: 'panel dialog req-panel' }, h('div', { class: 'panel-title' }, t('req.title')), body)), { pausesClock: false, name: 'choose', onCancel: () => done(null) });
  });
}

/**
 * 受付室の大画面で門を選ぶ（2026-12-16 本人：「門を選ぶのは受付室に固定。受付嬢に話すと大画面に今の門の情報が出て、
 * その下に大きめの赤・青・白のボタン」）。押すとその門で登録（決定）。締切まで何度でも押し直せる。
 * 登録を取り消しても、締切ではその門のまま（全員の決定で残り 10 秒になるのを止めたい時だけ）。未登録のまま締切なら白。
 */
function gatePickScreen(o: { view: () => CgView; live: () => boolean; left: () => number; press: (g: Gate) => boolean; undo: () => void; desk?: () => Promise<void>; plan?: () => Gate | undefined }): Promise<void> {
  return new Promise((resolve) => {
    let layer: Layer;
    let closed = false;
    const body = h('div', { class: 'cgr-body' });
    const timeEl = h('b', { class: 'cgr-time' });
    let iv: ReturnType<typeof setInterval> | undefined;
    const close = () => { if (closed) return; closed = true; if (iv) clearInterval(iv); closeLayer(layer); resolve(); };
    const tick = () => {
      const sec = Math.max(0, Math.ceil(o.left() / 1000));
      timeEl.textContent = t('cgr.left', { m: Math.floor(sec / 60), s: String(sec % 60).padStart(2, '0') });
      timeEl.classList.toggle('low', sec <= 15);
    };
    const draw = () => {
      const v = o.view();
      const c = v.conf[v.round];
      const mine = v.myPick;
      const decided = !!v.ready[v.self as CharId];
      const plan = o.plan?.();
      clear(body);
      body.append(
        h('div', { class: 'cgr-clerk' }, h('img', { class: 'face lg desk-face', src: portraitUrl('reception_clerk'), alt: '' }), h('span', null, t(mine ? 'cgr.helloAgain' : 'cgr.hello'))),
        h('div', { class: 'cgr-screen' },
          h('div', { class: 'cgr-head' }, h('span', null, 'CROWN GATE'), h('b', null, t('cgw.round', { n: v.round + 1, max: v.rounds })), timeEl),
          h('div', { class: 'cgr-gates' }, GATES.map((g) => {
            const cap = capOf(c, g);
            return h('div', { class: `cgr-gate g-${g}${mine === g ? ' mine' : ''}` },
              h('div', { class: 'cgr-name' }, gateName(g)),
              h('div', { class: 'cgr-pts' }, h('b', null, String(ptsOf(c, g))), h('small', null, t('cg.ptsUnit'))),
              h('div', { class: 'cgr-cap' }, cap === Infinity ? t('cgs.free') : t('cgs.cap', { n: cap })),
              plan === g ? h('div', { class: 'cgr-plan' }, t('cgm.planned')) : null);
          }))),
        h('div', { class: 'cgr-btns' }, GATES.map((g) => {
          const b = h('button', { class: `cgr-btn g-${g}${mine === g ? ' on' : ''}`, type: 'button', 'data-gate': g }, h('i'), h('b', null, gateName(g)), mine === g ? h('small', null, t(decided ? 'cgr.mine' : 'cgr.mineUndo')) : null);
          b.addEventListener('click', () => {
            if (!o.live()) { close(); return; }
            if (mine === g && decided) { Sound.se('chip'); return; }
            if (!o.press(g)) return;
            Sound.se('cgxPress');
            toast(t('cgr.done', { gate: gateName(g) }), 'good', 2600);
            draw();
            // 押した門が光るのを見せてから閉じる（選び直す時は、もう一度受付係に話す）
            window.setTimeout(close, 650);
          });
          return b;
        })),
        h('div', { class: 'cgr-foot' },
          h('span', { class: 'cgr-status' }, mine ? t(decided ? 'cgr.stDecided' : 'cgr.stUndone', { gate: gateName(mine) }) : t('cgr.stNone', { gate: gateName(DEFAULT_GATE) })),
          decided ? button(t('cgr.undo'), () => { o.undo(); Sound.se('back'); draw(); }, { small: true, kind: 'ghost' }) : null,
          o.desk ? button(t('cgr.desk', { n: CG_DESK.cost }), () => { close(); void o.desk!(); }, { small: true, kind: 'ghost' }) : null));
      tick();
    };
    draw();
    layer = openLayer(h('div', { class: 'overlay cgr-overlay' }, h('div', { class: 'panel dialog cgr has-x' }, closeX(t('common.close'), () => close(), 'panel-x'), body)), { pausesClock: false, name: 'hallScreen', onCancel: close });
    iv = setInterval(() => { if (!o.live()) { close(); return; } tick(); }, 400);
  });
}

/** ゲームホールの大型スクリーンに映す、今のラウンドの門（ホールの壁の画面。2026-12-12 本人「フルスクリーンには今のラウンドの門の情報を常に」） */
function gateWall(v: CgView): HTMLElement {
  const c = v.conf[v.round];
  return h('div', { class: 'cgw' },
    h('div', { class: 'cgw-head' }, h('span', null, 'CROWN GATE'), h('b', null, t('cgw.round', { n: v.round + 1, max: v.rounds }))),
    h('div', { class: 'cgw-gates' }, GATES.map((g) => {
      const cap = capOf(c, g);
      return h('div', { class: `cgw-gate g-${g}` },
        h('div', { class: 'cgw-name' }, gateName(g)),
        h('div', { class: 'cgw-pts' }, h('b', null, String(ptsOf(c, g))), h('small', null, t('cg.ptsUnit'))),
        h('div', { class: 'cgw-cap' }, cap === Infinity ? t('cgs.free') : t('cgs.cap', { n: cap })));
    })));
}

/**
 * 公開の前に、全員をゲームホールの大型スクリーンの前へ集める（2026-12-12 本人「結果は必ず全員ゲームホールのフルスクリーン前に強制移動で
 * 今まで通りの発表の仕方」）。暗転 → 主人公は真ん中の一番前、NPC は後ろの 2 列でスクリーンを向く → スクリーンが全画面へ広がる。
 * 戻ったら公開（playGateReveal）を開き、そのあと releaseZoom() で幕を消す（呼び出し側）
 */
export async function gatherForReveal(v: CgView): Promise<void> {
  const s = G.state!;
  const HALL = 'main_arena';
  // 締切の描き直しは会場（ホール）を閉じる前に来る。会場が閉じて競技の画面が開くのを待ってから（先に動かすと、会場の後始末で戻される）
  for (let i = 0; i < 40 && (G.hall || !document.querySelector('.layer.match')); i++) await new Promise((r) => setTimeout(r, 50));
  const matchEl = document.querySelector<HTMLElement>('.layer.match');
  if (matchEl) matchEl.style.visibility = 'hidden';
  G.fieldVisible = true;
  await fade(true, 300);
  const npcs = v.players.filter((p) => p !== 'hero' && s.actors[p]?.alive).sort((p, q) => ALL_IDS.indexOf(p) - ALL_IDS.indexOf(q));
  const put = (id: CharId, at: { x: number; y: number }) => {
    const a = s.actors[id];
    if (!a) return;
    placeIn(s, id, HALL, at);
    a.pos.dir = 'up';
    a.goal = undefined;
    a.bubble = undefined;
    a.busyUntil = 0;
  };
  if (v.players.includes('hero')) put('hero', GATHER_HERO);
  npcs.forEach((id, i) => put(id, { x: GATHER_ROWS[i % GATHER_ROWS.length][0], y: GATHER_ROWS[i % GATHER_ROWS.length][1] }));
  setScreenProvider(HALL, () => ({ key: `cg-close:${v.round}`, build: () => gateWall(v) }));
  G.fieldVisible = true;
  G.camFocus = { x: HALL_SCREEN.x, y: HALL_SCREEN.y };
  await fade(false, 300);
  await new Promise((r) => setTimeout(r, 1100));
  try {
    // 題名は競技名でなく「結果発表」（12-30 本人：競技名が出ると、説明が始まるのかと思う）
    await screenZoom(t('cgw.reveal'), 'in', { order: t('cgw.round', { n: v.round + 1, max: v.rounds }), sub: '' });
  } finally {
    G.camFocus = null;
    G.fieldVisible = false;
    setScreenProvider(HALL, null);
    if (matchEl) matchEl.style.visibility = '';
  }
}

/** 公開の全画面が開いた後に、広がったスクリーンの幕を消す */
export const endRevealZoom = releaseZoom;

/** クラウン・ゲートの会場の時間の部品を作る（ラウンドごとに作り直す） */
export function cgHall(slot: MatchSlot, ui: MatchUi): HallHooks {
  const s = G.state!;
  const st = () => slot.state as CgState;
  const view = (p: CharId = 'hero') => CG.view(st(), p) as CgView;
  const round = st().round;
  const npcs = slot.players.filter((p): p is NpcId => p !== 'hero' && !!s.actors[p]?.alive);
  const live = () => st().phase === 'talk' && st().round === round;
  // ホールの大型スクリーン：相談の間は、今のラウンドの門をずっと映す（会場の時間が終わったら外す）
  setScreenProvider('main_arena', () => (live() ? { key: `cg-wall:${slot.id}:${round}`, build: () => gateWall(view()) } : null));
  /** 締切の前の催促（未選択の時だけ、1 ラウンドに 1 度音と知らせを出す） */
  let urged = false;
  /** 「組む」を断られた人（同じラウンドに何度も頼み直さない） */
  const refused = { has: (id: NpcId) => !!st().heroRefused?.[round]?.includes(id), add: (id: NpcId) => { ((st().heroRefused ??= {})[round] ??= []).push(id); } };
  /** このラウンドに話しかけに来た回数（多すぎると歩けない。2026-11-29 本人の指摘） */
  let came = 0;
  const offersNow = () => st().offers.filter((o) => o.round === round);
  /** まだ届けていない、NPC から主人公への話 */
  const toHero = (npc: CharId) => offersNow().filter((o) => o.from === npc && o.to.includes('hero') && !o.delivered);
  const toNpc = (npc: CharId) => offersNow().filter((o) => o.from === npc && !o.to.includes('hero') && !o.delivered);
  /** 考え直しが要る人（話を聞いた・約束した） */
  const dirty = new Set<NpcId>();
  /** 会議室：主人公が誘った人（会議室へ歩いて行き、卓で作戦を立てる） */
  let room: { id: string; members: NpcId[] } | null = null;
  let redo = 0;
  const hashOf = (id: string) => { let x = round + 11; for (const c of id) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x; };
  const chat = new Map<NpcId, NpcId | null>();
  /** 管理人の窓口へ混み具合の目安を買いに行っている NPC（受付が済んだ時点の様子を聞く） */
  const trips = new Set<NpcId>();
  const total = () => CG.stage(st()).time ?? 60_000;
  const leftMs = () => Math.max(0, total() - ui.elapsed());
  const inHall = (id: CharId) => s.actors[id]?.pos.room === 'main_arena';
  /** 窓口へ向かわせる。間に合わない・列が満員なら行かない（行かなかった印を残す） */
  const startTrip = (id: NpcId) => {
    const a = s.actors[id];
    if (leftMs() < CG_DESK.npcMinLeftSec * 1000 || !inHall(id) || typeof reserveQueue(s, id) !== 'number') { npcMove(id, { t: 'desk', skip: true }); return; }
    a.goal = { kind: 'goto', room: RECEPTION, note: 'reception', until: s.simTime + total() };
    if (!setRouteTo(s, a, RECEPTION)) { a.goal = undefined; recState(s).queue = recState(s).queue.map((x) => (x === id ? null : x)); npcMove(id, { t: 'desk', skip: true }); return; }
    trips.add(id);
  };
  const goals = new Map<NpcId, { x: number; y: number }>();
  /**
   * 門の登録に受付室へ行く NPC（2026-12-16：門は受付室の大画面で押す）。決めた時点で登録は済んでいて、歩くのは見た目だけ
   * （着くのが締切に間に合わなくても、選んだ門はそのまま）。誰が受付へ行ったかはホールから見える。
   * go＝受付へ向かう → at＝受付台の前へ → back＝押してホールへ戻る
   */
  const regTrips = new Map<NpcId, 'go' | 'at' | 'back'>();
  /** 登録に出る前に立っていた所。戻ったらそこへ帰る（扉の前に全員が固まって残っていた、2026-12-24） */
  const regFrom = new Map<NpcId, { x: number; y: number }>();
  /**
   * 受付室から出てきた人を、扉のマスから少し離れた所まで下がらせる。下がらせた時は true。
   * 2026-12-21 の通し：受付から戻った NPC が扉の 4 マスにそのまま立ち止まり、主人公が受付室に入れなくなった（門を選べない）
   */
  const recDoor = ROOMS.main_arena.doors.find((d) => d.to === RECEPTION);
  const clearRecDoor = (id: NpcId): boolean => {
    const a = s.actors[id];
    if (!recDoor || a.pos.room !== 'main_arena' || a.step || a.path.length) return false;
    const below = recDoor.tiles.some((tl) => tl.x === a.pos.x && Math.abs(tl.y - a.pos.y) <= 1);
    if (!below) return false;
    const base = recDoor.tiles[hashOf(id) % recDoor.tiles.length];
    const k = hashOf(id) % 3;
    for (const dy of [3 + k, 4 + k, 2 + k]) for (const dx of [0, -1, 1, -2, 2]) if (setPathTo(s, a, base.x + dx, base.y + dy)) return true;
    return false;
  };
  const regSpot = (id: NpcId) => ({ x: SERVICE_TILE.x + ((hashOf(id) % 2) ? 2 : -2), y: SERVICE_TILE.y + 1 });
  const startReg = (id: NpcId) => {
    const a = s.actors[id];
    if (!a || leftMs() < REG_MIN_LEFT_MS || !inHall(id) || regTrips.has(id) || trips.has(id) || partners().has(id) || room?.members.includes(id) || [...npcMeets.values()].some((x) => x.members.includes(id))) return;
    a.goal = { kind: 'goto', room: RECEPTION, note: 'cgReg', until: s.simTime + total() };
    a.path = [];
    if (!setRouteTo(s, a, RECEPTION)) { a.goal = undefined; return; }
    regTrips.set(id, 'go');
    regFrom.set(id, { x: a.pos.x, y: a.pos.y });
  };
  const regMove = (id: NpcId, dt: number) => {
    const a = s.actors[id];
    const ph = regTrips.get(id)!;
    const idle = !a.step && !a.path.length && !a.route.length;
    if (ph === 'go' && a.pos.room === RECEPTION && !a.step) {
      regTrips.set(id, 'at');
      a.route = [];
      const sp = regSpot(id);
      if (!setPathTo(s, a, sp.x, sp.y)) a.path = [];
    } else if (ph === 'at' && idle) {
      // 受付台の前で門のボタンを押す（何色かは見えない）
      a.pos.dir = 'up';
      a.busyUntil = s.simTime + 1400;
      regTrips.set(id, 'back');
    } else if (ph === 'back') {
      if ((a.busyUntil ?? 0) > s.simTime) return;
      if (a.pos.room === RECEPTION) { if (idle) setRouteTo(s, a, 'main_arena'); }
      else if (inHall(id) && idle) {
        const home = regFrom.get(id);
        regFrom.delete(id);
        if (home && setPathTo(s, a, home.x, home.y)) return;
        if (!clearRecDoor(id)) { regTrips.delete(id); a.goal = undefined; return; } }
    } else if (ph === 'go' && idle && a.pos.room !== RECEPTION && !setRouteTo(s, a, RECEPTION)) { regTrips.delete(id); a.goal = undefined; return; }
    moveActor(s, a, dt, speedOf(id));
  };
  /** 「会議室へ行こう」の後、主人公も会議室の扉の前まで歩き、着いたら入る（方向キーを倒すと、やめて自分で歩ける） */
  let heroWalk: { letter: string; x: number; y: number; until: number } | null = null;
  const walkHeroToRoom = (letter: string) => {
    const hero = s.actors.hero;
    const door = hallDoorOf(letter);
    if (!door || hero.pos.room !== 'main_arena') return;
    const spots = doorApproach(ROOMS.main_arena, door);
    for (const sp of spots) if (setPathTo(s, hero, sp.x, sp.y)) { heroWalk = { letter, x: sp.x, y: sp.y, until: s.simTime + 20_000 }; return; }
  };

  /**
   * 話しに来た人に四方を囲まれて歩けない時は、まわりの人が少し下がる（2026-12-23 の通し：ラウンドの始めは後ろに人が並んでいて、
   * 話しに来た 2 人が左右で待つと、主人公がスクリーンの前から出られなかった）。aside は下がっている間（ミリ秒の時刻まで）
   */
  const aside = new Map<NpcId, number>();
  let hemmed = 0;
  const makeWay = (dt: number) => {
    const h = s.actors.hero;
    if (h.step || h.pos.room !== 'main_arena') { hemmed = 0; return; }
    const grid = collisionOf(s, 'main_arena');
    const taken = occupiedSet(s, 'main_arena', 'hero');
    const free = (x: number, y: number) => grid[y]?.[x] === false && !taken.has(`${x},${y}`);
    const shut = !([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).some(([x, y]) => free(h.pos.x + x, h.pos.y + y));
    hemmed = shut || (heroWalk && !h.path.length && (h.pos.x !== heroWalk.x || h.pos.y !== heroWalk.y)) ? hemmed + dt : 0;
    if (hemmed < 500) return;
    hemmed = 0;
    const far = (q: { x: number; y: number }) => Math.abs(q.x - h.pos.x) + Math.abs(q.y - h.pos.y);
    // 外側の人から順に、主人公から 3 マス以上離れた空いた所へ
    for (const id of npcs.filter((x) => inHall(x) && !s.actors[x].step && far(s.actors[x].pos) <= 2).sort((a, b) => far(s.actors[b].pos) - far(s.actors[a].pos))) {
      const a = s.actors[id];
      const spots: { x: number; y: number }[] = [];
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const q = { x: a.pos.x + dx, y: a.pos.y + dy }; if (free(q.x, q.y) && far(q) >= 3) spots.push(q); }
      spots.sort((p, q) => Math.abs(p.x - a.pos.x) + Math.abs(p.y - a.pos.y) - Math.abs(q.x - a.pos.x) - Math.abs(q.y - a.pos.y));
      if (spots.slice(0, 6).some((q) => setPathTo(s, a, q.x, q.y) && a.path.length)) aside.set(id, s.simTime + 4000);
    }
  };

  /** NPC の手を、本人の view だけで決めて出す（runner と同じ手順） */
  const npcMove = (p: NpcId, mv: CgMove) => {
    if (!live() || !CG.validate(st(), p, mv)) return false;
    CG.submit(st(), p, mv);
    CG.settle?.(s, st());
    return true;
  };
  const think = (p: NpcId): CgMove => CG.ai(view(p), buildCtx(s, p, 'cg', rngOf(s)));
  /** 届いた話への返事など、手番の NPC を進める（会場の時間でも返事はその場で） */
  const settle = () => { stepNpcs(s, slot); };
  /** 考え直す：最終の門を選び直す（準備完了かどうかは変えない） */
  const reconsider = (p: NpcId) => {
    const mv = think(p);
    if (mv.t === 'final' || mv.t === 'plan') npcMove(p, { t: 'pick', gate: mv.gate });
  };

  const deliver = (o: CgOffer) => {
    if (!npcMove(o.from as NpcId, { t: 'deliver', offer: o.id })) return;
    settle();
    dirty.add(o.from as NpcId);
    for (const x of o.to) if (x !== 'hero') dirty.add(x as NpcId);
  };

  const releaseDone = () => {
    if (!ui.release || !live()) return;
    const el = ui.elapsed();
    const wait = new Set(CG.waiting?.(st()) ?? []);
    for (const id of npcs) {
      if (!wait.has(id) || (s.actors[id].busyUntil ?? 0) > s.simTime) continue;
      // 決める時刻は開始までの長さに合わせて伸ばす（60 秒の時の 10〜22 秒を、180 秒なら 30〜66 秒に）
      // 主人公がもう登録していれば、待たせないよう早めに決める（登録の後に 90 秒ほど待っていた、2026-12-24）
      const k = Math.max(1, ((CG.stage(st()).time ?? 60_000) / 60_000) * (view().ready.hero ? 0.4 : 1));
      const min = (10_000 + (hashOf(id) % 13) * 1000) * k;
      if (el < min) continue;
      if (el < min + 12_000 * k && (toNpc(id).length || toHero(id).length)) continue;
      // 準備完了の前に、聞いた話と約束を材料に考え直して確定する
      if (trips.has(id) || errands.has(id) || gathering?.includes(id)) continue;
      const mv = think(id);
      if (mv.t === 'desk') { startTrip(id); continue; }
      if (mv.t === 'final') npcMove(id, mv);
      else ui.release(id);
      dirty.delete(id);
      if (st().ready[id]) startReg(id);
      if (!live()) return;
    }
  };

  const move = (dt: number) => {
    if (!live()) return;
    // 全員が決定した：残りを 10 秒にして締切へ（2026-12-12 本人「確定したらカウントダウン10秒から」）。10 秒の間は取り消し・選び直しができる
    if (st().allSet && slot.stageLeft > ALL_SET_MS) {
      slot.stageLeft = ALL_SET_MS;
      Sound.se('notice');
      toast(t('cg.allSet', { n: ALL_SET_MS / 1000 }), 'info', 4000);
    }
    // 真同盟の相手と約束した門：主人公の選択をその門にそろえる（約束と食い違う選択のまま締切にならないように）
    const sw = swornGate(view());
    if (sw && view().myPick !== sw.gate && CG.validate(st(), 'hero', { t: 'pick', gate: sw.gate })) {
      submit({ t: 'pick', gate: sw.gate });
      toast(t('ta.autoPick', { name: shortName(s, sw.who), gate: gateName(sw.gate) }), 'info', 3000);
    }
    const hero = s.actors.hero.pos;
    if (heroWalk) {
      const hh = s.actors.hero;
      // 方向キーを倒した（自分で歩く）・部屋を出た・長く着かない時はやめる
      if (hh.pos.room !== 'main_arena' || hh.intent || s.simTime > heroWalk.until) heroWalk = null;
      else if (!hh.step && !hh.path.length) {
        // 人に道をふさがれると主人公の道は消える（world/sim.ts）。自分で歩き出していなければ、道を探し直す
        if (hh.pos.x !== heroWalk.x || hh.pos.y !== heroWalk.y) setPathTo(s, hh, heroWalk.x, heroWalk.y);
        else if (!topLayer() && !G.heroBusy) {
          const door = hallDoorOf(heroWalk.letter);
          heroWalk = null;
          if (door) G.interact({ kind: 'door', door }, true);
        }
      }
    }
    // 締切が近いのに未登録：受付室への道を示す
    const at = s.actors.hero.pos.room;
    G.guide = !view().myPick && leftMs() <= URGE_MS && at !== RECEPTION ? { to: RECEPTION, label: t('cgr.guide') }
      // 会議の途中で受付へ聞きに行く・聞いて戻る
      : heroErrand && room && !ownIntel('hero') && at !== RECEPTION ? { to: RECEPTION, label: t('cgm.guideDesk') }
        : heroErrand && room && ownIntel('hero') && at !== MEETING_MAPS[room.id] ? { to: MEETING_MAPS[room.id], label: t('cgm.guideBack') } : null;
    tickErrands();
    makeWay(dt);
    releaseDone();
    // NPC どうしの会議：組んだ（提案に乗った）NPC どうしは、空いている会議室でしばらく話す。時間が来たら解散
    for (const [rid, x] of [...npcMeets]) {
      // 主人公と組んだ人は、主人公の会議が先（NPC どうしの会議からは抜ける）
      x.members = x.members.filter((m) => !partners().has(m));
      if (x.until <= s.simTime || x.members.length < 2) npcMeets.delete(rid);
    }
    for (const o of offersNow()) {
      if (o.kind !== 'propose' || meetsDone.has(o.id) || !o.delivered || o.from === 'hero' || o.to.includes('hero')) continue;
      const mem = membersOf(o).filter((m) => m === o.from || o.replies[m] === 'yes') as NpcId[];
      if (o.to.some((m) => o.replies[m] === 'pending')) continue;
      meetsDone.add(o.id);
      if (mem.length < 2 || mem.some((m) => partners().has(m) || trips.has(m) || !inHall(m)) || leftMs() < 40_000) continue;
      const busy = busyRooms();
      const free = STRATEGY_ROOMS.find((r) => !busy.has(r.id) && !npcMeets.has(r.id));
      if (free) npcMeets.set(free.id, { members: mem, until: s.simTime + NPC_MEET_MS });
    }
    redo -= dt;
    if (redo <= 0 && dirty.size) {
      redo = 800;
      for (const id of [...dirty]) { dirty.delete(id); reconsider(id); }
    }
    for (const id of npcs) {
      const a = s.actors[id];
      if (regTrips.has(id)) { regMove(id, dt); continue; }
      const asideUntil = aside.get(id);
      if (asideUntil !== undefined) { if (s.simTime > asideUntil || !inHall(id)) aside.delete(id); else { moveActor(s, a, dt, speedOf(id)); continue; } }
      // 管理人の窓口への行き帰り（受付室の中は world/reception.ts の tickReception が歩かせる）
      const note = a.goal?.note;
      if (trips.has(id) || note === 'reception' || note === 'reception_done') {
        if (trips.has(id) && (recState(s).leaving[id] !== undefined || note === 'reception_done')) {
          // 受付が済んだ：この時点の様子を聞いた（代金は管理人へ）
          trips.delete(id);
          delete s.flags[`rcp:${s.day}:${id}`];
          npcMove(id, { t: 'desk', left: leftMs() });
          dirty.add(id);
        }
        if (note === 'reception_done' && inHall(id) && !a.step && !a.path.length && !a.route.length && !clearRecDoor(id)) { a.goal = undefined; continue; }
        if (a.pos.room !== RECEPTION || note === 'reception_done') moveActor(s, a, dt, speedOf(id));
        continue;
      }
      // 会議室：誘われた人は会議室へ。NPC どうしの会議の人は、終わるまで会議室。話が済んだ人・誘われていない人は、ホールへ戻る
      if (room?.members.includes(id)) { if ((a.busyUntil ?? 0) <= s.simTime) walkToMeeting(s, a, room.id, dt); continue; }
      const nm = [...npcMeets.entries()].find(([, x]) => x.members.includes(id));
      if (nm) { walkToMeeting(s, a, nm[0], dt); continue; }
      if (isMeetingRoom(a.pos.room)) { walkOutOfMeeting(s, a, dt); continue; }
      if (a.pos.room !== 'main_arena') continue;
      if ((a.busyUntil ?? 0) > s.simTime) { if (a.step) moveActor(s, a, dt, speedOf(id)); continue; }
      let goal: { x: number; y: number } | null = null;
      let faceTo: { x: number; y: number } | null = null;
      if (toHero(id).length && came < MAX_APPROACH && inHall('hero')) {
        faceTo = hero;
        // 主人公が歩いている間は、近くでは追いかけない（前に回り込んで道をふさがない）。止まったら、横へ来る
        const h = s.actors.hero;
        const d = Math.abs(a.pos.x - hero.x) + Math.abs(a.pos.y - hero.y);
        if ((h.step || h.moving) && d <= 4) { if (!a.step) { a.path = []; a.pos.dir = dirTo(a.pos.x, a.pos.y, hero.x, hero.y); } moveActor(s, a, dt, speedOf(id)); continue; }
        // 2 マス以内まで来たら、そこで待つ（すぐ横に詰めて、通り道や操作卓をふさがない）
        if (d <= 2) { if (!a.step) { a.path = []; a.pos.dir = dirTo(a.pos.x, a.pos.y, hero.x, hero.y); } moveActor(s, a, dt, speedOf(id)); continue; }
        goal = { x: hero.x + (a.pos.x <= hero.x ? -1 : 1), y: hero.y };
      } else {
        const o = toNpc(id).find((x) => inHall(x.to[0]));
        if (o) {
          const b = s.actors[o.to[0]].pos;
          goal = { x: b.x + (a.pos.x <= b.x ? -1 : 1), y: b.y };
          faceTo = b;
          if (Math.abs(a.pos.x - b.x) + Math.abs(a.pos.y - b.y) <= 1) {
            // 複数人への提案は、最初の相手の所で、そばの人にもまとめて話したことにする
            deliver(o);
            chat.set(id, null);
            a.busyUntil = s.simTime + 2500;
            // 話している 2 人の頭の上に「…」（中身は聞こえないが、話していることは見える。2026-12-12 本人）
            a.bubble = { text: '…', until: s.simTime + 2500 };
            for (const x of o.to) if (x !== 'hero') s.actors[x].bubble = { text: '…', until: s.simTime + 2500 };
            for (const x of o.to) if (x !== 'hero') s.actors[x].busyUntil = Math.max(s.actors[x].busyUntil ?? 0, s.simTime + 2500);
            a.pos.dir = dirTo(a.pos.x, a.pos.y, b.x, b.y);
            continue;
          }
        } else if (!chat.has(id)) {
          const others = npcs.filter((x) => x !== id);
          chat.set(id, others.length && hashOf(id) % 3 !== 0 ? others[hashOf(id) % others.length] : null);
        } else {
          const to = chat.get(id);
          if (to && !inHall(to)) chat.set(id, null);
          else if (to) {
            const b = s.actors[to].pos;
            goal = { x: b.x + (a.pos.x <= b.x ? -1 : 1), y: b.y };
            faceTo = b;
            if (Math.abs(a.pos.x - b.x) + Math.abs(a.pos.y - b.y) <= 1) {
              chat.set(id, null);
              a.busyUntil = s.simTime + 2000;
              a.bubble = { text: '…', until: s.simTime + 2000 };
              s.actors[to].bubble = { text: '…', until: s.simTime + 2000 };
              a.pos.dir = dirTo(a.pos.x, a.pos.y, b.x, b.y);
              continue;
            }
          }
        }
      }
      if (goal) {
        const prev = goals.get(id);
        const at = a.pos.x === goal.x && a.pos.y === goal.y;
        if (!at && !a.step && (!a.path.length || !prev || Math.abs(prev.x - goal.x) + Math.abs(prev.y - goal.y) > 1)) {
          if (setPathTo(s, a, goal.x, goal.y)) goals.set(id, goal);
          else if (faceTo) setPathTo(s, a, faceTo.x, faceTo.y + (a.pos.y <= faceTo.y ? -1 : 1));
        }
        if (at && !a.step && faceTo) a.pos.dir = dirTo(a.pos.x, a.pos.y, faceTo.x, faceTo.y);
      }
      moveActor(s, a, dt, speedOf(id));
    }
  };

  const approach = (exclude: NpcId[] = []): NpcId | null => {
    if (!live()) return null;
    // まだ門を選んでいない主人公には、締切の前は話しかけに来ない（選ぶ時間を会話でふさがない。2026-11-29 実機の指摘）
    if (!view().myPick && ui.elapsed() > (CG.stage(st()).time ?? 60_000) - NO_TALK_BEFORE_END) return null;
    if (came >= MAX_APPROACH) return null;
    for (const id of npcs) if (!exclude.includes(id) && toHero(id).length && (s.actors[id].busyUntil ?? 0) <= s.simTime && nearHero(id, 2)) { came++; return id; }
    return null;
  };

  const submit = (m: CgMove) => ui.submit(m);
  const offerFrom = (before: number) => st().offers[before];
  const replyLine = (o: CgOffer, who: CharId) => {
    const tone = o.tone[who] ?? (o.replies[who] === 'yes' ? 'propose_yes' : 'propose_no');
    if (o.kind === 'ask') {
      const a = o.answer;
      return a && a !== 'secret' ? gateLine(who, 'ask_say', { gate: gateName(a) }, o.id) : gateLine(who, a === 'secret' ? 'ask_secret' : 'ask_vague', {}, o.id);
    }
    return gateLine(who, tone, {}, o.id);
  };
  /**
   * このラウンドに主人公と組んだ人（主人公の「組む」に乗った人・主人公が乗った相手の提案の顔ぶれ）。
   * 「会議を行う」は、この人たちとだけ（2026-12-11 本人：組んだら会議を行う）
   */
  const partners = (): Set<NpcId> => {
    return new Set(matesOf(st()) as NpcId[]);
  };
  /**
   * 会議で持ち寄る話：その人がこのラウンドに聞いた相手（本人から・又聞き）。
   * 実際に答えるのは matches/cg.ts の answerAbout（嘘・言わないもある）。主人公は聞いた話しか持ち寄れない
   */
  const knownBy = (m: NpcId): CharId[] => {
    const xs = new Set<CharId>();
    for (const hd of view(m).heard) {
      if (hd.round !== round || !hd.gate || hd.gate === 'secret') continue;
      const x = hd.kind === 'rumor' ? hd.about : hd.kind === 'said' || hd.kind === 'terms' ? hd.from : undefined;
      if (x && x !== 'hero' && x !== m) xs.add(x);
    }
    return [...xs];
  };
  const pooled = (m: CharId) => offersNow().filter((o) => o.from === 'hero' && o.kind === 'askAbout' && o.to[0] === m && o.replies[m] !== 'pending');
  /** 卓に着いた人に、聞いた話を出してもらう（1 人 1 回。同じ人についての問いは 1 ラウンド 1 回の決まりのまま） */
  const pool = (m: NpcId) => {
    if (!live()) return;
    let asked = false;
    for (const x of knownBy(m)) {
      const req = { kind: 'askAbout' as const, to: m as CharId, about: x };
      if (!canOffer(st(), 'hero', req)) continue;
      submit({ t: 'offer', ...req });
      asked = true;
    }
    if (asked) { settle(); dirty.add(m); }
  };

  let menuClose: (() => void) | null = null;
  const exitRoom = () => {
    const hero = s.actors.hero;
    const door = ROOMS[hero.pos.room]?.doors.find((d) => d.to === 'main_arena');
    if (!door) return;
    Sound.se('doorOpen');
    enterDoor(s, hero, door);
    if (!heroErrand) room = null;
  };
  /** NPC どうしの会議（組んだ 2〜3 人が空いている会議室へ行き、しばらく話して戻る。2026-12-12 本人「NPC どうしも組んで会議を開く」） */
  const npcMeets = new Map<string, { members: NpcId[]; until: number }>();
  const meetsDone = new Set<number>();
  const busyRooms = () => new Set<string>([...npcMeets.keys(), ...(room ? [room.id] : [])]);
  /** 会議を開く：組んだ仲間の全員を、空いている会議室へ（主人公も扉から入る）。返り値は部屋（満室なら null） */
  const startMeeting = (): StrategyRoom | null => {
    if (!room) {
      const busy = busyRooms();
      const free = STRATEGY_ROOMS.filter((r) => !busy.has(r.id));
      const mates = [...partners()];
      const d = (id: CharId, r: StrategyRoom) => distToMeeting(s, id, r.id);
      const r = [...free].sort((a, b) => d('hero', a) + mates.reduce((x, m) => x + d(m, a), 0) - d('hero', b) - mates.reduce((x, m) => x + d(m, b), 0))[0];
      if (!r) return null;
      room = { id: r.id, members: [] };
    }
    for (const m of partners()) if (!room.members.includes(m) && !errands.has(m)) room.members.push(m);
    return roomById(room.id) ?? null;
  };
  /**
   * 会議室へ行こう（2026-12-16 本人：組んだ相手との会話から。押すと、組んだ仲間と主人公の 2〜3 人で会議室へ歩いて行く）。
   * 仲間の返事を見せてから会話を閉じ、主人公も扉の前まで歩いて入る。会議の画面は、席に座ってから
   */
  const goMeet = (npc: NpcId, api: HallTalkApi) => {
    if (!live() || !partners().size) return;
    const r = startMeeting();
    if (!r) { Sound.se('error'); toast(t('cg.roomsFull'), 'bad', 3600); return; }
    Sound.se('confirm');
    api.say(gateLine(npc, knownBy(npc).length ? 'meet_yes' : 'meet_empty', {}, round + hashOf(npc)));
    toast(t('cg.meetGo', { names: [...partners()].map((m) => shortName(s, m)).join(t('eng.listSep')), room: r.name, where: t(`strat.where.${r.id}`) }), 'info', 4200);
    window.setTimeout(() => {
      if (!live()) return;
      if (topLayer()?.name === 'talk') api.close();
      walkHeroTo(r.id);
    }, 1500);
  };
  const walkHeroTo = (letter: string) => walkHeroToRoom(letter);
  /**
   * 会議室：扉から入った時は、まだ画面を開かない（2026-12-16 本人「会議室に行って席に座るとこの画面になるように」）。
   * 席に座った（卓の行動ボタンも同じ）時に、仲間がいれば会議の画面を開く（仲間もここへ来る）。NPC が会議中なら、話は聞こえない
   */
  const openRoom = async (roomId: string, via?: 'door' | 'seat') => {
    const r = roomById(roomId);
    if (!r) return;
    const busy = npcMeets.get(roomId);
    if (busy && room?.id !== roomId) { toast(t('cg.roomBusy', { names: busy.members.map((m) => shortName(s, m)).join(t('eng.listSep')) }), 'info', 3600); return; }
    if (!partners().size) { toast(t('cg.roomNoTeam'), 'info', 3600); return; }
    if (room && room.id !== roomId) room = null;
    if (!room) room = { id: roomId, members: [] };
    startMeeting();
    if (via === 'door') { toast(t('cg.roomSit'), 'info', 3600); return; }
    const res = await openMeeting(roomId);
    if (!live()) return;
    if (res === 'done' || res === 'gather' || res === 'desk') exitRoom();
    if (res === 'desk') toast(t('cgm.waiting', { names: (room?.members ?? []).map((m) => shortName(s, m)).join(t('eng.listSep')) }), 'info', 4200);
  };

  // ---- 会議（2026-12-12 本人：組んだ仲間と会議室へ。自分と仲間の情報を並べ、食い違いを見て、今の点も見ながら誰がどの門か決める。
  //      仲間からは「私が白、あなたが赤」の案や「私が X を白へ誘導する」の手助けが出る） ----
  /** 主人公がこのラウンドに聞いた話（本人から・又聞き） */
  const heroClaims = (): Claim[] => view().heard.filter((hd) => hd.round === round && hd.gate && hd.gate !== 'secret' && (hd.kind === 'said' || hd.kind === 'terms' || hd.kind === 'rumor'))
    .map((hd) => ({ about: (hd.kind === 'rumor' ? hd.about : hd.from) as CharId, gate: hd.gate as Gate, src: 'hero' as CharId, teller: hd.from }));
  /** 仲間が会議で出した話（持ち寄り。嘘・言い間違いもある）。誰から聞いたかは、本人の聞いた話の記録から */
  const mateClaims = (m: CharId): Claim[] => {
    const heard = view(m).heard.filter((hd) => hd.round === round);
    return pooled(m).filter((o) => o.answer && o.answer !== 'secret').map((o) => {
      const own = heard.some((hd) => hd.from === o.about && (hd.kind === 'said' || hd.kind === 'terms') && hd.gate === o.answer);
      const rumor = own ? undefined : heard.filter((hd) => hd.kind === 'rumor' && hd.about === o.about).pop();
      return { about: o.about!, gate: o.answer as Gate, src: m, teller: rumor?.from ?? o.about! };
    });
  };
  /** 会議の間に覚えておく事（このラウンドの間、開き直しても続きから） */
  const mem = newMemory();
  /** 仲間の報告：相手が乗ったか・迷っていたか・断ったか（届いていなければ wait）。腹黒い人は、断られても「乗った」と言うことがある */
  const helpReport = (hp: MeetHelp): 'wait' | 'ok' | 'mid' | 'ng' => {
    const o = st().offers.find((y) => y.id === hp.offer);
    if (!o || !o.delivered || o.replies[hp.x] === 'pending') return 'wait';
    if (o.replies[hp.x] === 'yes') return 'ok';
    if (o.waver && !o.missed) return 'mid';
    const P = buildCtx(s, hp.m, 'cg', rngOf(s)).personality;
    return P.honesty < 45 && P.scheming >= 60 && hashOf(hp.m) % 2 === 0 ? 'ok' : 'ng';
  };
  /** 会議室で決めた割り振り（決め直したら最後の物） */
  const boardNow = () => boardOf(st().offers, round, 'hero')?.terms as Record<string, Gate> | undefined;
  /** その人が自分で受付に聞いた、このラウンドの混み具合 */
  const ownIntel = (p: CharId) => view(p).intel.find((x) => x.round === round && x.levels && !x.from);

  // ---- 会議の途中で席を立つ用事（受付へ聞きに行く・手分けして聞きに行く） ----
  /** 頼まれて受付へ行く仲間（out＝会議室から出る所、go＝受付への行き帰り、back＝会議室へ戻る） */
  const errands = new Map<NpcId, 'out' | 'go' | 'back'>();
  /** 主人公が受付へ行っている間、仲間は会議室で待つ */
  let heroErrand = false;
  /** 手分けして聞きに行っている仲間 */
  let gathering: NpcId[] | null = null;
  const canSendDesk = (m: NpcId) => live() && leftMs() > ERRAND_MIN_MS && !trips.has(m) && !errands.has(m) && !st().ready[m] && !ownIntel(m) && CG.validate(st(), m, { t: 'desk' });
  const sendDesk = (m: NpcId) => {
    if (!canSendDesk(m) || !willGoDesk(m, s.actors[m].pieces, CG_DESK.cost)) return false;
    if (room) room.members = room.members.filter((x) => x !== m);
    errands.set(m, 'out');
    toast(t('cgm.sent', { name: shortName(s, m) }), 'info', 3600);
    return true;
  };
  /** 用事の進み具合（毎フレーム） */
  const tickErrands = () => {
    for (const [m, ph] of [...errands]) {
      if (ph === 'out' && inHall(m)) { startTrip(m); errands.set(m, trips.has(m) ? 'go' : 'back'); }
      else if (ph === 'go' && !trips.has(m) && inHall(m) && !s.actors[m].goal) errands.set(m, 'back');
      else if (ph === 'back') {
        if (!room || !partners().has(m)) { errands.delete(m); continue; }
        if (!room.members.includes(m)) room.members.push(m);
        if (s.actors[m].pos.room !== MEETING_MAPS[room.id]) continue;
        errands.delete(m);
        // 主人公が会議室で待っていた：そのまま会議の続きへ
        if (s.actors.hero.pos.room === MEETING_MAPS[room.id] && !topLayer() && !G.heroBusy) void openRoom(room.id);
      }
    }
    if (heroErrand && leftMs() < REGROUP_MIN_MS) { heroErrand = false; if (s.actors.hero.pos.room !== MEETING_MAPS[room?.id ?? '']) room = null; }
    if (gathering && !topLayer() && !G.heroBusy) {
      const busy = gathering.some((m) => toNpc(m).some((o) => o.kind === 'ask'));
      if (!busy || leftMs() <= REGROUP_MS) {
        gathering = null;
        const r = leftMs() > REGROUP_MIN_MS ? startMeeting() : null;
        if (r) { Sound.se('notice'); toast(t('cgm.regroup', { names: room!.members.map((m) => shortName(s, m)).join(t('eng.listSep')), room: r.name, where: t(`strat.where.${r.id}`) }), 'info', 5200); }
      }
    }
  };
  /** 手分け：まだ行き先を聞けていない人を、仲間へ順に割り振る（1 人 3 人まで。残りは主人公） */
  const splitUp = (mates: NpcId[]): Record<string, CharId[]> => {
    const out: Record<string, CharId[]> = Object.fromEntries(mates.map((m) => [m, []]));
    const near = (m: NpcId, x: CharId) => Math.abs(s.actors[m].pos.x - s.actors[x].pos.x) + Math.abs(s.actors[m].pos.y - s.actors[x].pos.y);
    const left = npcs.filter((x) => !partners().has(x) && !mem.shown.some((c) => c.about === x) && inHall(x)) as CharId[];
    let i = 0;
    while (left.length > 2 && i < mates.length * 3) {
      const m = mates[i++ % mates.length];
      const xs = left.filter((x) => canOffer(st(), m, { kind: 'ask', to: x })).sort((a, b) => near(m, a) - near(m, b));
      if (!xs.length) continue;
      if (npcMove(m, { t: 'offer', kind: 'ask', to: xs[0] })) { out[m].push(xs[0]); left.splice(left.indexOf(xs[0]), 1); }
    }
    gathering = [...mates];
    return out;
  };

  /** 会議の画面を開く（ui/games/cgmeet.ts）。返り値は、どう終わったか */
  const openMeeting = async (roomId: string): Promise<MeetResult> => {
    const nm = (id: CharId) => (id === 'hero' ? t('cg.me') : shortName(s, id));
    const inRoom = (m: NpcId) => s.actors[m].pos.room === MEETING_MAPS[roomId];
    heroErrand = false;
    gathering = null;
    G.heroBusy = true;
    try {
      return await openGateMeeting({
        view: () => view(), round, live, left: leftMs, nm, mem,
        ctxOf: (m) => buildCtx(s, m as NpcId, 'cg', rngOf(s)),
        arrived: () => (room?.members ?? []).filter(inRoom),
        coming: () => (room?.members ?? []).filter((m) => !inRoom(m)),
        heroClaims, mateClaims, pool,
        // 主人公が聞いた話を、卓で仲間にも伝える（本当のことだけ。1 人につき 1 ラウンド 1 回の決まりのまま）
        tell: (m, c) => {
          const req = { kind: 'tell' as const, to: m as CharId, about: c.about, gate: c.gate };
          if (c.about === m || !live() || !canOffer(st(), 'hero', req)) return;
          submit({ t: 'offer', ...req });
          settle();
          dirty.add(m);
        },
        deskOf: (p) => ownIntel(p)?.levels,
        shareDesk: (from, to) => {
          const mv = { t: 'share' as const, to };
          if (!live() || !CG.validate(st(), from, mv)) return;
          if (from === 'hero') submit(mv); else npcMove(from as NpcId, mv);
          if (to !== 'hero') dirty.add(to as NpcId);
        },
        verdict: (m, terms) => boardVerdict(view(m), buildCtx(s, m, 'cg', rngOf(s)), 'hero', terms),
        part: (m) => {
          const S = st();
          (S.heroSplit ??= {})[round] = [...(S.heroSplit[round] ?? []).filter((x) => x !== m), m];
          if (S.heroTeam?.[round]) S.heroTeam[round] = S.heroTeam[round].filter((x) => x !== m);
          refused.add(m);
          if (room) room.members = room.members.filter((x) => x !== m);
          mem.helps = mem.helps.filter((d) => d.m !== m);
          dirty.add(m);
        },
        propose: (terms) => {
          const to = Object.keys(terms).filter((m) => m !== 'hero') as CharId[];
          const cur = boardNow();
          if (cur && Object.keys(cur).length === to.length + 1 && Object.keys(terms).every((m) => cur[m] === terms[m])) return true;
          const req = { kind: 'propose' as const, to, terms: { ...terms }, board: true };
          if (!live() || !canOffer(st(), 'hero', req)) return false;
          submit({ t: 'offer', ...req });
          for (const x of to) dirty.add(x as NpcId);
          return true;
        },
        decided: () => boardNow() ?? null,
        free: (m, x) => canOffer(st(), m, { kind: 'suggest', to: x, gate: 'white' }),
        askHelp: (m, x, to) => {
          const before = st().offers.length;
          if (!npcMove(m, { t: 'offer', kind: 'suggest', to: x, gate: to })) return false;
          const o = offerFrom(before);
          if (o) mem.helps.push({ m, x, to, offer: o.id });
          return !!o;
        },
        helpReport, sendDesk, canSendDesk,
        heroCanDesk: () => live() && !ownIntel('hero') && leftMs() > ERRAND_MIN_MS && s.actors.hero.pieces >= CG_DESK.cost,
        heroDesk: () => { heroErrand = true; },
        gather: splitUp,
        // 返事は話す人の口調で（2026-12-04 本人：ココが「いいだろう」と言っていた）
        verdictLine: (m, x) => (x.verdict === 'yes' ? (x.flaw ? tn('cg.board.v.flaw', m, { gate: gateName(x.flaw) }) : tn('cg.board.v.yes', m))
          : tn(`cg.board.${x.verdict}.${x.reason ?? 'loss'}`, m, { gate: x.gate ? gateName(x.gate) : '', about: x.about ? nm(x.about) : '' })),
        onOpen: (c) => { menuClose = c; },
      });
    } finally { menuClose = null; G.heroBusy = false; }
  };

  /**
   * 届いた提案（別案を含む）に答える。origin は、主人公が出した提案への別案の時の元の提案。
   * その時は「押し返す（最初の案でどうか）」を選べる（1 つの話に 1 回まで。設計メモ 2.2）
   */
  const answerPropose = async (o: CgOffer, api: HallTalkApi, origin: CgOffer | undefined = st().offers.find((x) => x.counter === o.id && x.from === 'hero')) => {
    api.say(gateLine(o.from, o.counter ? 'propose_counter' : 'propose_q', {}, o.id));
    const fig = h('div', { class: 'cg-propose-fig' }, Object.keys(o.terms!).map((m) => h('div', { class: 'cg-term' }, face(m), h('span', { class: 'nm' }, m === 'hero' ? t('cg.me') : shortName(s, m as CharId)), h('span', { class: 'cg-arrow' }, '→'), h('span', { class: `cg-dot g-${o.terms![m]}` }, gateName(o.terms![m])))));
    // 真同盟の相手と決めた門と食い違う約束は、引き受けられない（理由を出して、断るは選べる）
    const sw = swornGate(view());
    const clash = !!sw && sw.who !== o.from && o.terms!.hero !== sw.gate;
    // 組めるのは 1 ラウンドに 2 人まで（この話に乗ると、顔ぶれの新しい人が仲間に加わる）
    const fresh = Object.keys(o.terms!).filter((m) => m !== 'hero' && !partners().has(m as NpcId));
    const teamOver = partners().size + fresh.length > TEAM_MAX;
    const shunWarn = shunNote(o.from);
    // 会議室で決めた門と違う話に乗ると、仲間との約束を破ることになる
    const bd = boardNow();
    const boardWarn = bd && !o.board && o.terms!.hero !== bd.hero ? t('cgm.clash', { names: Object.keys(bd).filter((m) => m !== 'hero').map((m) => shortName(s, m as CharId)).join(t('eng.listSep')), gate: gateName(bd.hero) }) : null;
    const canPush = !!origin && !origin.push && origin.from === 'hero' && canOffer(st(), 'hero', { kind: 'propose', to: origin.to, terms: origin.terms!, push: true });
    const r = await choose<'yes' | 'push' | 'no'>(t('cg.proposeIn', { name: shortName(s, o.from) }), h('div', null, fig, boardWarn ? h('div', { class: 'cg-warn' }, boardWarn) : null, shunWarn ? h('div', { class: 'cg-warn' }, shunWarn) : null, h('div', { class: 'dim small' }, canPush ? `${t('cg.notForced')}　${t('cg.pushNote')}` : t('cg.notForced'))), [
      { label: t('cg.accept'), value: 'yes', kind: 'primary', disabled: clash || teamOver, hint: clash ? t('ta.lockAccept', { name: shortName(s, sw!.who) }) : teamOver ? t('cg.teamFull', { n: TEAM_MAX }) : undefined },
      ...(canPush ? [{ label: t('cg.push'), value: 'push' as const }] : []),
      { label: t('cg.decline'), value: 'no' },
    ], { pauses: false, cancel: 'no' });
    const ok = r === 'yes';
    if (!live() || !CG.validate(st(), 'hero', { t: 'reply', offer: o.id, yes: ok })) return;
    submit({ t: 'reply', offer: o.id, yes: ok });
    dirty.add(o.from as NpcId);
    // 会議で別々に動くと決めた相手でも、後からの提案に乗れば、また仲間になる
    const sp = st().heroSplit;
    if (ok && sp?.[round]) sp[round] = sp[round].filter((m) => !membersOf(o).includes(m));
    if (r !== 'push' || !origin) { api.say(gateLine(o.from, ok ? 'propose_yes' : 'heard', {}, o.id)); return; }
    // 押し返す：最初の案をもう一度（相手の性格で、飲む・突っぱねる）
    const before = st().offers.length;
    submit({ t: 'offer', kind: 'propose', to: origin.to, terms: origin.terms!, push: true });
    const p = st().offers.find((x) => x.id === offerFrom(before)?.id);
    if (!p) return;
    for (const x of p.to) dirty.add(x as NpcId);
    Sound.se(p.to.every((x) => p.replies[x] === 'yes') ? 'confirm' : 'chip');
    api.say(p.to.map((x) => `${p.to.length > 1 ? `${shortName(s, x)}「` : ''}${replyLine(p, x)}${p.to.length > 1 ? '」' : ''}`).join('\n'));
  };
  /** 「x とは組まない」と主人公が引き受けている時の注意（受けることはできる。約束を破ることになる） */
  const shunNote = (x: CharId) => {
    const partners = shunsOf(view(), 'hero', x).filter((p) => p !== x);
    return partners.length ? t('cg.shunWarn', { partner: shortName(s, partners[0]), name: shortName(s, x) }) : null;
  };

  const heroPieces = () => s.actors.hero.pieces;
  /** 依頼が成立したか（前払いまで済んだか）を知らせる */
  const reportDeal = (o: CgOffer) => {
    const x = st().offers.find((y) => y.id === o.id)!;
    const other = x.from === 'hero' ? x.to[0] : x.from;
    if (x.void) { Sound.se('error'); toast(t(x.void === 'funds' ? 'req.void' : 'req.voidTaken'), 'bad', 3200); return false; }
    if (!x.paid) return false;
    Sound.se('confirm');
    const n = x.pieces ?? 0;
    if (x.doer === 'hero') toast(n ? t('req.got', { name: shortName(s, other), n }) : t('req.gotFree', { gate: gateName(x.gate!) }), 'good', 3200);
    else toast(n ? t('req.done', { name: shortName(s, other), n }) : t('req.doneFree', { name: shortName(s, other), gate: gateName(x.gate!) }), 'good', 3200);
    G.ui.hudUpdate();
    return true;
  };
  /** 自分が入る側の依頼で、受けられない理由（このラウンドの有料の依頼は 1 件まで） */
  const heroTaken = (o: CgOffer) => (o.pieces ?? 0) > 0 && !!paidDealOf(st().offers, 'hero', round, o.id);
  /** 先に約束した門と食い違うか（受けることはできる。どちらかを破ることになると知らせる） */
  const heroClash = (gate: Gate) => view().promises.find((p) => p.round === round && 'hero' in p.terms && (p.from === 'hero' || p.replies.hero === 'yes') && p.terms.hero !== gate && Object.keys(p.terms).some((m) => m !== 'hero' && (m === p.from || p.replies[m] === 'yes')));

  /** 主人公が頼んだ（または値段を言い直した）依頼への、相手の返事を見せる。値段を言われたら、その場で答える */
  const followRequest = async (o: CgOffer, npc: NpcId, api: HallTalkApi) => {
    const x = st().offers.find((y) => y.id === o.id)!;
    const reply = x.replies[npc];
    const tone = x.tone[npc] ?? (reply === 'yes' ? 'req_yes' : 'req_no');
    if (reply === 'yes') { api.say(gateLine(npc, tone, { gate: gateName(x.gate!), n: x.pieces ?? 0 }, x.id)); reportDeal(x); return; }
    const c = x.counter ? st().offers.find((y) => y.id === x.counter) : null;
    if (!c || c.replies.hero !== 'pending') { api.say(gateLine(npc, tone, { gate: gateName(x.gate!) }, x.id)); return; }
    // 「それなら、2 メダルくれる？」
    api.say(gateLine(npc, 'req_price', { n: c.pieces ?? 0, gate: gateName(c.gate!) }, c.id));
    await answerPrice(c, npc, api);
  };

  /** 相手が言った値段（相手が門に入る、主人公が払う）に答える：払って頼む／条件を変える／断る */
  const answerPrice = async (c: CgOffer, npc: NpcId, api: HallTalkApi) => {
    const n = c.pieces ?? 0;
    const short = heroPieces() < n;
    const fig = h('div', { class: 'req-sum' },
      h('span', null, h('small', null, t('req.sumWho')), h('b', null, shortName(s, npc))),
      h('span', null, h('small', null, t('req.sumRound')), h('b', null, String(round + 1))),
      h('span', null, h('small', null, t('req.sumGate')), h('b', { class: `cg-dot g-${c.gate}` }, gateName(c.gate!))),
      h('span', null, h('small', null, t('req.sumPieces')), h('b', null, t('req.prepaid', { n }))));
    const r = await choose<'pay' | 'change' | 'no'>(t('req.priceIn', { name: shortName(s, npc) }), h('div', null, fig, h('div', { class: 'dim small' }, `${t('req.have', { n: heroPieces() })}　${t('req.note')}`)), [
      { label: t('req.sendPaid', { n }), value: 'pay', kind: 'primary', disabled: short, hint: short ? t('req.short', { n: heroPieces() }) : undefined },
      { label: t('req.change'), value: 'change', disabled: !canOffer(st(), 'hero', { kind: 'request', to: npc, gate: c.gate!, doer: npc, pieces: 0 }) },
      { label: t('req.decline'), value: 'no' },
    ], { pauses: false, cancel: 'no' });
    if (!live()) return;
    if (r === 'pay') {
      if (!CG.validate(st(), 'hero', { t: 'reply', offer: c.id, yes: true })) return;
      submit({ t: 'reply', offer: c.id, yes: true });
      dirty.add(npc);
      api.say(gateLine(npc, 'req_yes', { gate: gateName(c.gate!) }, c.id));
      reportDeal(c);
      return;
    }
    submit({ t: 'reply', offer: c.id, yes: false });
    if (r === 'change') await askRequest(npc, api, { gate: c.gate, pieces: Math.min(heroPieces(), n) });
    else api.say(gateLine(npc, 'heard', {}, c.id));
  };

  /** 主人公から頼む：門とメダルを決めて出す */
  const askRequest = async (npc: NpcId, api: HallTalkApi, init: { gate?: Gate; pieces?: number } = {}) => {
    const mb = { m: 'equal' as Manner };
    const pick = await requestEditor({ who: npc, name: shortName(s, npc), round, have: heroPieces(), gate: init.gate, pieces: init.pieces, mb });
    if (!pick || !live()) return;
    const req = { kind: 'request' as const, to: npc as CharId, gate: pick.gate, doer: npc as CharId, pieces: pick.pieces, ...(mb.m !== 'equal' ? { manner: mb.m } : {}) };
    if (!canOffer(st(), 'hero', req) || pick.pieces > heroPieces()) { toast(t('req.limit'), 'bad'); return; }
    const before = st().offers.length;
    submit({ t: 'offer', ...req });
    const o = offerFrom(before);
    if (!o) return;
    dirty.add(npc);
    await followRequest(o, npc, api);
  };

  /** 相手からの頼み（主人公が門に入る、相手が払う）に答える：受ける／条件を変える（値段を言う）／断る */
  const answerRequest = async (o: CgOffer, api: HallTalkApi) => {
    const npc = o.from as NpcId;
    const n = o.pieces ?? 0;
    api.say(gateLine(npc, 'req_q', { gate: gateName(o.gate!), n }, o.id));
    const taken = heroTaken(o);
    const clash = heroClash(o.gate!);
    const sw = swornGate(view());
    const swClash = !!sw && sw.who !== npc && sw.gate !== o.gate;
    const fig = h('div', { class: 'req-sum' },
      h('span', null, h('small', null, t('req.sumWho')), h('b', null, shortName(s, npc))),
      h('span', null, h('small', null, t('req.sumRound')), h('b', null, String(round + 1))),
      h('span', null, h('small', null, t('req.inGate')), h('b', { class: `cg-dot g-${o.gate}` }, gateName(o.gate!))),
      CG_DEAL.maxPieces > 0 ? h('span', null, h('small', null, t('req.sumPieces')), h('b', null, n ? t('req.prepaid', { n }) : t('req.free'))) : null);
    const warn = clash ? h('div', { class: 'cg-warn' }, t('req.clash', { name: shortName(s, (Object.keys(clash.terms).find((m) => m !== 'hero') ?? npc) as CharId), gate: gateName(clash.terms.hero) })) : null;
    const r = await choose<'yes' | 'change' | 'no'>(t('req.in', { name: shortName(s, npc) }), h('div', null, fig, warn, h('div', { class: 'dim small' }, t(CG_DEAL.maxPieces > 0 ? 'req.note' : 'req.noteFree'))), [
      { label: n ? t('req.accept', { n }) : t('req.acceptFree'), value: 'yes', kind: 'primary', disabled: taken || swClash, hint: taken ? t('req.takenMe') : swClash ? t('ta.lockAccept', { name: shortName(s, sw!.who) }) : undefined },
      ...(CG_DEAL.maxPieces > 0 ? [{ label: t('req.change'), value: 'change' as const, disabled: n >= CG_DEAL.maxPieces || taken || swClash, hint: taken ? t('req.takenMe') : swClash ? t('ta.lockAccept', { name: shortName(s, sw!.who) }) : n >= CG_DEAL.maxPieces ? t('why.maxPay', { n: CG_DEAL.maxPieces }) : undefined }] : []),
      { label: t('req.decline'), value: 'no' },
    ], { pauses: false, cancel: 'no' });
    if (!live() || !CG.validate(st(), 'hero', { t: 'reply', offer: o.id, yes: r === 'yes' })) return;
    submit({ t: 'reply', offer: o.id, yes: r === 'yes' });
    dirty.add(npc);
    if (r === 'yes') { api.say(gateLine(npc, 'req_pay', {}, o.id)); reportDeal(o); return; }
    if (r === 'no') { api.say(gateLine(npc, 'heard', {}, o.id)); return; }
    // 条件を変える：門はそのまま、いくらなら受けるかを言う（相手が払うかを決める）
    const pick = await requestEditor({ who: npc, name: shortName(s, npc), round, have: heroPieces(), gate: o.gate, pieces: n + 1, fixedGate: true, minPieces: n + 1, heroDoer: true });
    if (!pick || !live()) return;
    const req = { kind: 'request' as const, to: npc as CharId, gate: o.gate!, doer: 'hero' as CharId, pieces: pick.pieces };
    if (!canOffer(st(), 'hero', req)) { toast(t('req.limit'), 'bad'); return; }
    const before = st().offers.length;
    submit({ t: 'offer', ...req });
    const c = offerFrom(before);
    if (!c) return;
    const x = st().offers.find((y) => y.id === c.id)!;
    api.say(gateLine(npc, x.tone[npc] ?? 'req_nopay', { gate: gateName(x.gate!) }, x.id));
    if (x.replies[npc] === 'yes') reportDeal(x);
  };

  /** その人から主人公への話に答える（話しかけられた時と、会話の「答える」） */
  const answerOffers = async (npc: NpcId, api: HallTalkApi) => {
    for (const o of toHero(npc)) deliver(o);
    for (const o of view().inbox.filter((x) => x.from === npc)) {
      if (!live()) return;
      if (o.kind === 'ask') {
        // 相手の問いは選択の画面の中にも出す（選ぶ間は会話の箱が隠れて、何を聞かれたか見えなかった。2026-12-21）
        const q = gateLine(npc, 'ask_q', {}, o.id);
        api.say(q);
        // 真同盟の相手には嘘をつけない：言えるのは今の門（未選択なら「まだ決めていない」）か「言えない」だけ
        const sworn = isTrueAlly(s, npc);
        const mine = view().myPick;
        const ans = await choose<Gate | null | 'secret'>(t('cg.askIn', { name: shortName(s, npc) }), `「${q}」\n${sworn ? `${t('cg.askInNote')}\n${t('ta.noLie')}` : t('cg.askInNote')}`, [
          ...GATES.map((g) => ({ label: t('cg.sayGate', { gate: gateName(g) }), value: g as Gate | null | 'secret', kind: g === mine ? ('primary' as const) : undefined, disabled: sworn && g !== mine, hint: sworn && g !== mine ? t('why.sworn') : undefined })),
          { label: t('cg.sayUndecided'), value: null, disabled: sworn && !!mine, hint: sworn && !!mine ? t('why.sworn') : undefined },
          { label: t('cg.saySecret'), value: 'secret' },
        ], { pauses: false, cancel: 'secret' });
        if (!live()) return;
        submit({ t: 'reply', offer: o.id, yes: ans !== 'secret', answer: ans });
        dirty.add(npc);
        api.say(gateLine(npc, 'heard', {}, o.id));
      } else if (o.kind === 'suggest') {
        const q = gateLine(npc, 'suggest_q', { gate: gateName(o.gate!) }, o.id);
        api.say(q);
        const ok = await choose(t('cg.suggestIn', { name: shortName(s, npc), gate: gateName(o.gate!) }), `「${q}」\n${t('cg.suggestFree')}`, [{ label: t('cg.suggestOk'), value: true }, { label: t('cg.suggestNo'), value: false }], { pauses: false, cancel: false });
        if (!live()) return;
        submit({ t: 'reply', offer: o.id, yes: ok });
        // 勧めに乗った／聞き流した時の返し（前は「使える話だ」など、こちらが何か教えた時の返事が出ていた）
        api.say(gateLine(npc, ok ? 'suggest_taken' : 'suggest_passed', {}, o.id));
      } else if (o.kind === 'request') await answerRequest(o, api);
      else if (o.kind === 'askAbout') {
        const x = o.about!;
        const q = gateLine(npc, 'about_q', { name: shortName(s, x) }, o.id);
        api.say(q);
        const sworn = isTrueAlly(s, npc);
        const known = heardAbout(x)?.gate ?? null;
        const ans = await choose<Gate | null | 'secret'>(t('cg.aboutIn', { name: shortName(s, npc), x: shortName(s, x) }), `「${q}」\n${sworn ? `${t('cg.askInNote')}\n${t('ta.noLie')}` : t('cg.askInNote')}`, [
          ...GATES.map((g) => ({ label: t('cg.sayGate', { gate: gateName(g) }), value: g as Gate | null | 'secret', kind: g === known ? ('primary' as const) : undefined, disabled: sworn && g !== known, hint: sworn && g !== known ? t('why.sworn') : undefined })),
          { label: t('cg.sayHeardNone'), value: null, disabled: sworn && !!known, hint: sworn && !!known ? t('why.sworn') : undefined },
          { label: t('cg.saySecret'), value: 'secret' },
        ], { pauses: false, cancel: 'secret' });
        if (!live()) return;
        submit({ t: 'reply', offer: o.id, yes: ans !== 'secret', answer: ans });
        dirty.add(npc);
        api.say(gateLine(npc, 'heard', {}, o.id));
      } else if (o.kind === 'tell' || o.kind === 'warn') {
        // 伝えられた話：聞くだけ（信じるかどうかは主人公が決める。一覧に残る）
        const key = o.kind === 'warn' ? 'warn_q' : o.about === npc ? 'tell_self' : 'tell_other';
        api.say(gateLine(npc, key, { name: o.about ? shortName(s, o.about) : '', gate: o.gate ? gateName(o.gate) : '' }, o.id));
        submit({ t: 'reply', offer: o.id, yes: true });
      } else if (o.kind === 'steer' || o.kind === 'shun') {
        const x = o.about!;
        const vars = { name: shortName(s, x), gate: o.gate ? gateName(o.gate) : '' };
        api.say(gateLine(npc, o.kind === 'steer' ? 'steer_q' : 'shun_q', vars, o.id));
        const ok = await choose(t(o.kind === 'steer' ? 'cg.steerIn' : 'cg.shunIn', { name: shortName(s, npc) }), t(o.kind === 'steer' ? 'cg.steerText' : 'cg.shunText', { x: vars.name, gate: vars.gate }), [
          { label: t(o.kind === 'steer' ? 'cg.steerOk' : 'cg.shunOk'), value: true, kind: 'primary' },
          { label: t('cg.decline'), value: false },
        ], { pauses: false, cancel: false });
        if (!live()) return;
        submit({ t: 'reply', offer: o.id, yes: ok });
        dirty.add(npc);
        api.say(gateLine(npc, ok ? 'tell_ok' : 'heard', {}, o.id));
        if (ok && o.kind === 'steer') toast(t('cg.steerHint', { x: vars.name, gate: vars.gate }), 'info', 4500);
      } else await answerPropose(o, api);
    }
  };

  // ---- 会話（2026-12-02 前の形に戻した。札の部品 ui/talkcard.ts はほかの競技で使う） ----
  /** その人について、主人公がこのラウンドに聞いた話（最後のもの） */
  const heardAbout = (x: CharId) => {
    const v = view();
    const own = v.heard.filter((hd) => hd.round === round && hd.from === x && (hd.kind === 'said' || hd.kind === 'terms') && hd.gate && hd.gate !== 'secret');
    if (own.length) return { gate: own[own.length - 1].gate as Gate, teller: x };
    const rum = v.heard.filter((hd) => hd.round === round && hd.kind === 'rumor' && hd.about === x && hd.gate && hd.gate !== 'secret');
    return rum.length ? { gate: rum[rum.length - 1].gate as Gate, teller: rum[rum.length - 1].from } : null;
  };

  /** 迷っている相手に、理由を 1 つ話す（話せるのは、自分が本当に聞いた事だけ。自分の行き先は嘘も言える） */
  const persuade = async (o: CgOffer, npc: NpcId, line: string) => {
    if (!live()) return;
    const f = factsOf(view(), npc);
    const lv = f.levels;
    const say = (w: CgWhy) => {
      if (w === 'desk' && lv) return CAPPED.map((g) => t('cgm.why.deskOne', { gate: gateName(g), lv: t(`cgm.lv.${lv[g as 'red' | 'blue']}`) })).join(t('eng.listSep'));
      if (w === 'talk') return GATES.filter((g) => f.counts[g]).map((g) => t('cgm.why.talkOne', { gate: gateName(g), n: f.counts[g] })).join(t('eng.listSep'));
      if (w === 'split') return t('cgm.why.splitOne', { gates: f.split.map(gateName).join(t('cgm.or')) });
      return t('cgm.why.selfOne');
    };
    const w = await choose<CgWhy>(t('cgm.why.title', { name: shortName(s, npc) }), `「${line}」\n${t('cgm.why.note')}`, [
      ...whysOf(f).map((x) => ({ label: t(`cgm.why.${x}`), value: x, hint: say(x) })),
      { label: t('cgm.why.none'), value: 'none' as CgWhy },
    ], { pauses: false, cancel: 'none' });
    if (!live()) return;
    let mine: Gate | undefined;
    if (w === 'self') {
      const sworn = isTrueAlly(s, npc);
      const cur = view().myPick ?? boardNow()?.hero;
      const g = await choose<Gate | null>(t('cgm.why.selfTitle'), t('cg.askInNote'), [...GATES.map((x) => ({ label: t('cg.sayGate', { gate: gateName(x) }), value: x as Gate | null, kind: x === cur ? ('primary' as const) : undefined, disabled: sworn && !!cur && x !== cur, hint: sworn && !!cur && x !== cur ? t('why.sworn') : undefined })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
      if (!g || !live()) return;
      mine = g;
    }
    const mv = { t: 'persuade' as const, offer: o.id, why: w, ...(mine ? { say: mine } : {}) };
    if (w === 'none' || !CG.validate(st(), 'hero', mv)) return;
    submit(mv);
    settle();
  };

  // 2026-12-02 本人：「誰に・何を」の札は難しい → 前の形に戻す。行き先を聞く／協力を提案する（各人の門を赤・青・白で選ぶ）だけ。
  // 4 つの見出しは使わず、ボタンを直に並べる。NPC から来る話（聞く・伝える・勧める等）は「持ちかけられた話に答える」で受ける。
  const talk = (npc: NpcId): HallCommand[] => {
    const out: HallCommand[] = [];
    if (toHero(npc).length || view().inbox.some((o) => o.from === npc)) out.push({ label: t('cg.cmdAnswer'), icon: 'contract', run: (api) => answerOffers(npc, api) });
    out.push({
      label: t('cg.cmdAsk'), icon: 'cmd_gate_ask',
      run: (api) => {
        const prev = offersNow().find((o) => o.from === 'hero' && o.kind === 'ask' && o.to[0] === npc);
        if (prev) { api.say(`${gateLine(npc, 'ask_again', {}, prev.id)}\n${replyLine(prev, npc)}`); return; }
        const before = st().offers.length;
        submit({ t: 'offer', kind: 'ask', to: npc });
        const o = offerFrom(before);
        if (o) { dirty.add(npc); api.say(replyLine(st().offers.find((x) => x.id === o.id)!, npc)); }
      },
    });
    // 組む（2026-12-12 本人の選択）：このラウンドの仲間になるだけ。誰がどの門かは会議室で決める。1 ラウンドに 2 人まで（自分を入れて 3 人）
    const mates = partners();
    // 組んだ相手には「会議室へ行こう」（2026-12-16 本人：会議は常時のボタンではなく、組んだ相手との会話から）
    if (mates.has(npc) && !isMeetingRoom(s.actors.hero.pos.room)) out.push({ label: t('cg.cmdMeet'), icon: 'cmd_gate_request', disabled: !live(), hint: live() ? undefined : t('desk.cg.closed'), run: (api) => goMeet(npc, api) });
    if (!mates.has(npc)) {
      const full = mates.size >= TEAM_MAX;
      const no = refused.has(npc);
      out.push({
        label: t('cg.cmdTeam'), icon: 'cmd_gate_coop', disabled: !live() || full || no,
        hint: !live() ? t('desk.cg.closed') : full ? t('cg.teamFull', { n: TEAM_MAX }) : no ? t('cg.teamRefused', { name: shortName(s, npc) }) : undefined,
        run: (api) => {
          if (!live() || partners().size >= TEAM_MAX) return;
          const rl = rel(s, npc, 'hero');
          // 信用度：この競技で、主人公が言った門と実際の門が食い違った回数だけ、組んでもらいにくい
          const rec = view(npc).record.hero;
          const broke = rec ? rec.said - rec.matched : 0;
          const yes = isTrueAlly(s, npc) || !(rl.hostility >= 40 || rl.wary >= 65 || consultScore(s, slot, npc, 'hero') - broke * 4 + rngOf(s).gauss(0, 4) < -2);
          // 「あの人とは組むな」と先に頼まれている人は、その約束を守るなら、ここで断る（組んだ後の会議で全部の案を断らない。12-30）
          if (yes && refusesTeam(view(npc), buildCtx(s, npc, 'cg', rngOf(s)), 'hero')) { refused.add(npc); Sound.se('chip'); api.say(gateLine(npc, 'shun_refuse', {}, round + hashOf(npc))); return; }
          if (!yes) { refused.add(npc); Sound.se('chip'); api.say(gateLine(npc, broke ? 'team_distrust' : 'team_no', {}, round + hashOf(npc))); return; }
          const S = st();
          if (S.heroSplit?.[round]) S.heroSplit[round] = S.heroSplit[round].filter((x) => x !== npc);
          (S.heroTeam ??= {})[round] = [...(S.heroTeam[round] ?? []), npc];
          dirty.add(npc);
          Sound.se('confirm');
          api.say(gateLine(npc, 'team_yes', {}, round + hashOf(npc)));
          toast(t('cg.teamToast', { name: shortName(s, npc), n: partners().size, max: TEAM_MAX }), 'good', 3200);
        },
      });
    }
    // 誘導する（2026-12-12 本人：誘導の持ちかけはホールで。相手が乗るかは、話し手の信用度と相手の読みしだい）
    const steered = offersNow().find((o) => o.from === 'hero' && o.kind === 'suggest' && o.to[0] === npc);
    out.push({
      label: t('cg.cmdSteer'), icon: 'cmd_gate_request', disabled: !live() || !!steered,
      hint: !live() ? t('desk.cg.closed') : steered ? t('cg.steerDone', { name: shortName(s, npc) }) : undefined,
      run: async (api) => {
        const g = await choose<Gate | null>(t('cg.steerTitle', { name: shortName(s, npc) }), t('cg.steerNote'), [...GATES.map((x) => ({ label: t('cg.steerTo', { gate: gateName(x) }), value: x as Gate | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
        if (!g || !live() || !canOffer(st(), 'hero', { kind: 'suggest', to: npc, gate: g })) return;
        const before = st().offers.length;
        submit({ t: 'offer', kind: 'suggest', to: npc, gate: g });
        const o = offerFrom(before);
        if (!o) return;
        settle();
        dirty.add(npc);
        const now = () => st().offers.find((y) => y.id === o.id)!;
        const answer = () => {
          const x = now();
          Sound.se(x.replies[npc] === 'yes' ? 'confirm' : 'chip');
          const line = gateLine(npc, x.tone[npc] ?? (x.replies[npc] === 'yes' ? 'suggest_ok' : 'suggest_meh'), { gate: gateName(g) }, x.id);
          api.say(line, x.waver && !x.why ? 'think' : x.missed ? 'wary' : undefined);
          return line;
        };
        const line = answer();
        // 迷っている：引っかかっている点に合う理由を話せば動く。的外れだと、かえって警戒される
        if (now().waver) { await api.next?.(); await persuade(o, npc, line); if (now().why) { dirty.add(npc); answer(); } }
      },
    });
    return out;
  };

  const hooks: HallHooks = {
    greet(npc) {
      const gs = G.state!, key = `cgHello:${gs.day}:${npc}`, past = st().round - 1;
      if (past >= 0) {
        // 前のラウンドで話が食い違った相手は、最初の一言でそれに触れる（公開の画面の 3 人で言わなかった人だけ・1 ラウンド 1 回。2026-12-24）
        const rk = `cgAfter:${gs.day}:${past}:${npc}`;
        const r = gs.flags[rk] ? undefined : cgReactions(view(), past, { max: 99, cold: (q) => isCold(NPC_BY_ID[q as NpcId]?.personality ?? { scheming: 0 }) }).slice(3).find((x) => x.who === npc);
        gs.flags[rk] = true;
        if (r && ['r_mybreak_cold', 'r_mybreak_sorry', 'r_changed', 'r_lied', 'r_broken', 'r_tricked', 'r_thanks'].includes(r.key)) {
          gs.flags[key] = true;
          return { text: gateLine(npc, r.key, { gate: r.gate ? gateName(r.gate) : '' }, past), expr: r.key === 'r_thanks' ? 'smile' : r.key === 'r_mybreak_sorry' ? 'sad' : 'think' };
        }
      }
      if (gs.flags[key]) return null;
      gs.flags[key] = true;
      return firstVenueWord(gs, npc, shortName(gs, 'hero'));
    },
    // 本人の指示（引き継ぎ書 2026-11-30）：「相談時間」ではなく「開始まで○分○秒」
    // ラウンドと、あなたの今の合計点・順位（本人の指示 2026-11-30「合計ポイントも常に見れるように」）
    title: () => `${t('cg.roundN', { n: st().round + 1, max: CG_ROUNDS })}　${myTotalText(view())}`,
    timeText: (left) => {
      const sec = Math.max(0, Math.ceil(left / 1000));
      return t('cg.untilStart', { m: Math.floor(sec / 60), s: String(sec % 60).padStart(2, '0') });
    },
    // 門を選ぶのは受付室の大画面だけ（2026-12-16 本人）。会場にスクリーン（門を選ぶ）のボタンは出さない
    screenHidden: () => true,
    // ホールの大型スクリーンを調べても、門は選べない（受付へ案内する）
    screenGuard: () => { Sound.se('chip'); toast(t('cgr.atReception'), 'info', 3000); return false; },
    // ひとりごと（試作）：公開されている結果から、その人の気分を出す
    murmur: (p) => {
      if (!TALK_PROTO.on) return null;
      const S = st();
      const hist = S.history;
      const last = hist[hist.length - 1];
      const order = [...S.players].sort((a, b) => S.totals[b] - S.totals[a]);
      const on = (o: CgOffer, q: CharId) => o.from === q || o.replies[q] === 'yes';
      const betrayed = !!last && S.offers.some((o) => o.kind === 'propose' && o.round === hist.length - 1 && !!o.terms && p in o.terms && on(o, p) && last.picks[p] === o.terms[p]
        && (Object.keys(o.terms) as CharId[]).some((q) => q !== p && on(o, q) && last.picks[q] !== o.terms![q]));
      return t(murmurKey(moodOf({ gains: hist.map((x) => x.gain[p] ?? 0), betrayed, rank: order.indexOf(p), n: S.players.length, dangerN: 4 }), p, hist.length));
    },
    // 始めの 20 秒は話しかけに来ない。会話の後も 15 秒あける。1 ラウンドに来るのは MAX_APPROACH 回まで
    quietStart: 20_000,
    quietGap: 15_000,
    urge: (left) => {
      if (view().myPick || left > URGE_MS || left <= 0) return null;
      const sec = Math.ceil(left / 1000);
      if (!urged) { urged = true; Sound.se('error'); }
      return t('cg.urge', { n: sec });
    },
    // 常時のコマンドは「情報」だけ（2026-12-16 本人）。右上の門の札・会議を開く・門を選ぶは無くし、門の条件はホールの大型スクリーンで見る。
    // 「情報」は右下の行動ボタンの左に置く（床の上の空いた所。右上にはみ出さない）
    sideStack: { bottom: true },
    notes: (queued = []) => {
      const v = view();
      const lines: string[] = [];
      const intel = v.intel.find((x) => x.round === round && x.levels);
      if (intel) lines.push(intelLine(intel));
      // 未選択は帯の「あなたの選択：未選択」で分かるので、案内には出さない（2026-11-30 本人の指摘：帯が大きすぎる）
      if (came < MAX_APPROACH) for (const id of npcs) if (toHero(id).length && !queued.includes(id)) lines.push(t('cg.coming', { name: shortName(s, id) }));
      const bd = boardNow();
      if (bd) lines.push(t('cgm.note', { list: Object.keys(bd).map((m) => t('cgm.noteOne', { name: m === 'hero' ? t('cg.me') : shortName(s, m as CharId), gate: gateName(bd[m]) })).join(t('eng.listSep')) }));
      const pr = v.promises.filter((p) => p.round === round && !p.board);
      if (pr.length) lines.push(t('cg.notePromises', { n: pr.length }));
      if (room) lines.push(t('cg.noteRoom', { room: roomById(room.id)?.name ?? '', names: room.members.map((m) => shortName(s, m)).join(t('eng.listSep')) }));
      return lines;
    },
    move,
    approach,
    room: openRoom,
    leaveRoom: () => { menuClose?.(); if (!heroErrand) room = null; },
    // 受付係に話す：列に並ばず、すぐ門を選ぶ大画面（混み具合の目安はその画面の下から、いつもの窓口へ）
    reception: () => gatePickScreen({
      plan: () => boardNow()?.hero,
      view: () => view(),
      live,
      left: leftMs,
      press: (g) => {
        if (!live()) return false;
        const sw = swornGate(view());
        if (sw && sw.gate !== g) { Sound.se('error'); toast(t('ta.lockPick', { name: shortName(s, sw.who), gate: gateName(sw.gate) }), 'bad', 2600); return false; }
        if (view().ready.hero) submit({ t: 'unready' });
        submit({ t: 'pick', gate: g });
        if (view().myPick !== g) return false;
        submit({ t: 'ready' });
        return true;
      },
      undo: () => { if (live() && view().ready.hero) submit({ t: 'unready' }); },
      desk: async () => {
        const d = hooks.desk;
        if (!d) return;
        await openDesk(d, () => s.actors.hero.pieces);
        G.ui.hudUpdate();
      },
    }),
    // 管理人の窓口（受付室）：混み具合の目安（本人の選択 2026-12-01。core/desk.ts・ui/desk.ts）
    desk: {
      items: () => {
        const mine = view().intel.find((x) => x.round === round && !x.skip && !x.from);
        const have = s.actors.hero.pieces;
        return [{
          id: 'crowd', label: t('desk.cg.crowd'), detail: t('desk.cg.crowdDetail'), cost: CG_DESK.cost,
          disabled: !live() ? t('desk.cg.closed') : mine ? t('desk.cg.bought') : have < CG_DESK.cost ? t('desk.short', { n: have }) : undefined,
        }];
      },
      buy: (id) => {
        if (id !== 'crowd' || !live() || s.actors.hero.pieces < CG_DESK.cost || !CG.validate(st(), 'hero', { t: 'desk' })) return null;
        submit({ t: 'desk', left: leftMs() });
        const rec = view().intel.find((x) => x.round === round && !x.from);
        return rec?.paid && rec.levels ? intelView(rec) : null;
      },
    },
    wants: (npc) => live() && (toHero(npc).length > 0 || view().inbox.some((o) => o.from === npc)),
    // 作戦の記録の代わりに「情報・約束」（同じ競技の状態から作る。別の記録は持たない）
    info: () => openCgInfo(() => view(), (id) => shortName(s, id)),
    talk,
    opening: (npc, api) => answerOffers(npc, api),
    // 「話したそう」な人に主人公から話しかけた時も、「どうも。」と答えるボタンを挟まず、その話から始める（2026-12-24）
    hasOpening: (npc) => toHero(npc).length > 0 || view().inbox.some((o) => o.from === npc),
    ready: () => submit({ t: 'ready' }),
    dispose: () => {
      setScreenProvider('main_arena', null);
      G.guide = null;
      heroWalk = null;
      for (const id of regTrips.keys()) { const a = s.actors[id]; if (a?.goal?.note === 'cgReg') { a.goal = undefined; a.path = []; a.route = []; } }
      regTrips.clear();
    },
    isReady: () => !!st().ready.hero,
    unready: () => submit({ t: 'unready' }),
    waitingFor: () => st().players.filter((p) => p !== 'hero' && !st().ready[p]).length,
    waitingText: (n) => (n > 0 ? t('cgr.waiting', { n, gate: view().myPick ? gateName(view().myPick!) : '' }) : t('cgr.allSet')),
  };
  return hooks;
}

/** 会議の途中で受付へ行ける、締切までの残り（往復と、戻ってからの相談の分） */
const ERRAND_MIN_MS = 75_000;
/** 手分けの後、聞き終わっていなくても集まる時刻（締切までの残り）と、もう集まらない残り */
const REGROUP_MS = 120_000;
const REGROUP_MIN_MS = 30_000;
/** NPC どうしの会議の長さ（会議室にいる時間、ミリ秒） */
const NPC_MEET_MS = 22_000;
/** 1 ラウンドに主人公が組める人数（自分を入れて 3 人。赤 2・青 3 の定員で、4 人組は自分たちだけであふれやすい） */
const TEAM_MAX = 2;
/** 全員が決定した後、公開までの秒数（ms） */
const ALL_SET_MS = 10_000;
/** 1 ラウンドに NPC が話しかけに来る回数の上限（ほかの話は、こちらから話しかければ「答える」で聞ける） */
const MAX_APPROACH = 3;
/** 未登録の時に催促を始める残り時間（受付室まで歩く分、前の 15 秒より早めに。2026-12-16） */
const URGE_MS = 40_000;
/** NPC が登録に受付室へ歩いて行くのは、締切まで残りがこれ以上ある時だけ（間に合わない往復はしない） */
const REG_MIN_LEFT_MS = 20_000;
/** 未選択の主人公に話しかけに来なくなる、締切までの時間 */
const NO_TALK_BEFORE_END = 20_000;

export { promiseDiagram };
