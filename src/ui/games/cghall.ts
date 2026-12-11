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
import { buildCtx, stepNpcs } from '../../core/runner';
import { rel, rngOf, shortName } from '../../core/state';
import type { MatchSlot } from '../../core/types';
import type { CharId, NpcId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { boardVerdict, canOffer, membersOf, CG, CG_DEAL, CG_DESK, CG_ROUNDS, GATES, paidDealOf, shunsOf, type BoardVerdict, type CgMove, type CgOffer, type CgState, type CgView, type Gate } from '../../matches/cg';
import { moodOf, murmurKey } from '../../matches/talkcore';
import { TALK_PROTO } from '../../dev/talkproto';
import { RECEPTION, recState, reserveQueue } from '../../world/reception';
import { consultScore, roomById, STRATEGY_ROOMS, type StrategyRoom } from '../../core/strategy';
import { say } from '../../npc/lines';
import { ROOMS } from '../../world/maps';
import { distToMeeting, isMeetingRoom, MEETING_CAPACITY, MEETING_MAPS, walkOutOfMeeting, walkToMeeting } from '../../world/meeting';
import { intelLine, intelView, myTotalText, openCgInfo } from './cginfo';
import { dirTo, enterDoor, moveActor, setPathTo, setRouteTo, speedOf } from '../../world/sim';
import { face, icon, stepButton } from '../art';
import { button, choose, clear, closeLayer, closeX, h, openLayer, toast, type Layer } from '../dom';
import { nearHero, type HallCommand, type HallHooks, type HallTalkApi } from '../hall';
import type { MatchUi } from '../matchui';
import { promiseDiagram, swornGate } from './cg';
import { mannerRow } from '../talkcard';
import type { Manner } from '../../core/talkjudge';
import { isTrueAlly } from '../../core/friendship';

/** 協力の提案の画面：顔と門のボタンで、各人の門を決める。返り値は各人の門（やめたら null） */
function proposeEditor(members: CharId[], extra: CharId[], name: (id: CharId) => string, init?: Record<string, Gate>, mb?: { m: Manner }): Promise<Record<string, Gate> | null> {
  return new Promise((resolve) => {
    let layer: Layer;
    const terms: Record<string, Gate> = { ...(init ?? {}) };
    const list = [...members];
    const body = h('div', { class: 'cg-edit' });
    const done = (v: Record<string, Gate> | null) => { closeLayer(layer); resolve(v); };
    const draw = () => {
      clear(body);
      for (const m of list) {
        body.append(h('div', { class: 'cg-edit-row' }, face(m), h('b', { class: 'nm' }, m === 'hero' ? t('cg.me') : name(m)),
          GATES.map((g) => {
            const b = button(gateName(g), () => { terms[m] = g; Sound.se('chip'); draw(); }, { small: true, cls: `cg-gbtn g-${g}${terms[m] === g ? ' on' : ''}` });
            return b;
          }),
          m !== 'hero' && !members.includes(m) ? button('✕', () => { list.splice(list.indexOf(m), 1); delete terms[m]; draw(); }, { small: true, kind: 'ghost' }) : null));
      }
      const addable = extra.filter((x) => !list.includes(x));
      const foot = h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap;justify-content:center' },
        addable.length && list.length < 4 ? button(t('cg.addPerson'), async () => {
          const who = await choose<CharId | null>(t('cg.addPerson'), t('cg.addNote'), [...addable.map((x) => ({ label: name(x), value: x as CharId | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
          if (who) { list.push(who); draw(); }
        }, { small: true }) : null,
        button(t('common.cancel'), () => done(null), { kind: 'ghost' }),
        button(t('cg.send'), () => done(Object.fromEntries(list.map((m) => [m, terms[m]]))), { kind: 'primary', disabled: !list.every((m) => terms[m]) }));
      body.append(h('div', { class: 'dim small' }, t('cg.editNote')), ...(mb ? [mannerRow(() => mb.m, (m) => { mb.m = m; })] : []), foot);
    };
    draw();
    layer = openLayer(h('div', { class: 'overlay' }, h('div', { class: 'panel dialog cg-edit-panel' }, h('div', { class: 'panel-title' }, t('cg.proposeTitle')), body)), { pausesClock: false, name: 'choose', onCancel: () => done(null) });
  });
}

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
        h('div', { class: 'req-step' },
          stepButton('minus', () => { if (n > min) { n--; Sound.se('chip'); draw(); } }, { disabled: n <= min }),
          h('b', { class: 'req-n' }, icon('piece_gold', 'ci-ic'), n ? String(n) : t('req.none')),
          stepButton('plus', () => { if (n < max) { n++; Sound.se('chip'); draw(); } }, { disabled: n >= max })));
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

/** クラウン・ゲートの会場の時間の部品を作る（ラウンドごとに作り直す） */
export function cgHall(slot: MatchSlot, ui: MatchUi): HallHooks {
  const s = G.state!;
  const st = () => slot.state as CgState;
  const view = (p: CharId = 'hero') => CG.view(st(), p) as CgView;
  const round = st().round;
  const npcs = slot.players.filter((p): p is NpcId => p !== 'hero' && !!s.actors[p]?.alive);
  const live = () => st().phase === 'talk' && st().round === round;
  /** 締切の前の催促（未選択の時だけ、1 ラウンドに 1 度音と知らせを出す） */
  let urged = false;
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
      const k = Math.max(1, (CG.stage(st()).time ?? 60_000) / 60_000);
      const min = (10_000 + (hashOf(id) % 13) * 1000) * k;
      if (el < min) continue;
      if (el < min + 12_000 * k && (toNpc(id).length || toHero(id).length)) continue;
      // 準備完了の前に、聞いた話と約束を材料に考え直して確定する
      if (trips.has(id)) continue;
      const mv = think(id);
      if (mv.t === 'desk') { startTrip(id); continue; }
      if (mv.t === 'final') npcMove(id, mv);
      else ui.release(id);
      dirty.delete(id);
      if (!live()) return;
    }
  };

  const move = (dt: number) => {
    if (!live()) return;
    // 真同盟の相手と約束した門：主人公の選択をその門にそろえる（約束と食い違う選択のまま締切にならないように）
    const sw = swornGate(view());
    if (sw && view().myPick !== sw.gate && CG.validate(st(), 'hero', { t: 'pick', gate: sw.gate })) {
      submit({ t: 'pick', gate: sw.gate });
      toast(t('ta.autoPick', { name: shortName(s, sw.who), gate: gateName(sw.gate) }), 'info', 3000);
    }
    const hero = s.actors.hero.pos;
    releaseDone();
    redo -= dt;
    if (redo <= 0 && dirty.size) {
      redo = 800;
      for (const id of [...dirty]) { dirty.delete(id); reconsider(id); }
    }
    for (const id of npcs) {
      const a = s.actors[id];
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
        if (note === 'reception_done' && inHall(id) && !a.step && !a.path.length && !a.route.length) { a.goal = undefined; continue; }
        if (a.pos.room !== RECEPTION || note === 'reception_done') moveActor(s, a, dt, speedOf(id));
        continue;
      }
      // 会議室：誘われた人は会議室へ。話が済んだ人・誘われていない人は、ホールへ戻る
      if (room?.members.includes(id)) { if ((a.busyUntil ?? 0) <= s.simTime) walkToMeeting(s, a, room.id, dt); continue; }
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
  /** 近くにいて、提案に加えられる人 */
  const nearby = (except: CharId[]) => npcs.filter((x) => !except.includes(x) && nearHero(x, 4));
  /**
   * このラウンドに主人公と組んだ人（主人公の「組む」に乗った人・主人公が乗った相手の提案の顔ぶれ）。
   * 「会議を行う」は、この人たちとだけ（2026-12-11 本人：組んだら会議を行う）
   */
  const partners = (): Set<NpcId> => {
    const out = new Set<NpcId>();
    for (const o of offersNow()) {
      if (o.kind !== 'propose') continue;
      const mem = membersOf(o);
      const inn = (m: CharId) => m === o.from || o.replies[m] === 'yes';
      if (!mem.includes('hero') || !inn('hero')) continue;
      for (const m of mem) if (m !== 'hero' && inn(m)) out.add(m as NpcId);
    }
    return out;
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

  /** 誘う部屋：もう使っている部屋があればそこ。無ければ、2 人の歩く距離が短い部屋 */
  const roomFor = (npc: NpcId): StrategyRoom | null => {
    if (room) return room.members.length >= Math.min(3, MEETING_CAPACITY - 1) ? null : roomById(room.id) ?? null;
    const d = (id: CharId, r: StrategyRoom) => distToMeeting(s, id, r.id);
    return [...STRATEGY_ROOMS].sort((a, b) => d('hero', a) + d(npc, a) - d('hero', b) - d(npc, b))[0] ?? null;
  };
  /**
   * 会議室へ誘う（ホールで話しかけた時と、会議室の卓の「人を呼ぶ」で同じ判断）。
   * 話を聞くだけなら損は無いので、たいていは来る。断るのは、主人公を警戒している人・嫌っている人
   */
  const inviteToRoom = (npc: NpcId): StrategyRoom | 'full' | 'no' => {
    const r = roomFor(npc);
    if (!r) return 'full';
    const rl = rel(s, npc, 'hero');
    if (rl.hostility >= 40 || rl.wary >= 65 || consultScore(s, slot, npc, 'hero') + rngOf(s).gauss(0, 4) < -2) return 'no';
    room ??= { id: r.id, members: [] };
    room.members.push(npc);
    return r;
  };
  /** 卓へ呼べる人：ホールにいて、まだ誘っていない人 */
  const callable = () => npcs.filter((x) => !room?.members.includes(x) && inHall(x) && !trips.has(x));
  let menuClose: (() => void) | null = null;
  let reopen: (() => void) | null = null;
  const exitRoom = () => {
    const hero = s.actors.hero;
    const door = ROOMS[hero.pos.room]?.doors.find((d) => d.to === 'main_arena');
    if (!door) return;
    Sound.se('doorOpen');
    enterDoor(s, hero, door);
    reopen = null;
    room = null;
  };
  /** 会議室に入った：誘った人が着いたら、卓で作戦を立てる（作戦ボード） */
  const openRoom = async (roomId: string) => {
    const r = roomById(roomId);
    if (!r || !room || room.id !== roomId) { toast(t('cg.roomEmpty', { room: r?.name ?? '' }), 'info', 3600); return; }
    const arrived = () => (room?.members ?? []).filter((m) => s.actors[m].pos.room === MEETING_MAPS[roomId]);
    const coming = () => (room?.members ?? []).filter((m) => s.actors[m].pos.room !== MEETING_MAPS[roomId]);
    reopen = () => { if (!menuClose && s.actors.hero.pos.room === MEETING_MAPS[roomId]) void openRoom(roomId); };
    const res = await openBoard(arrived(), { name: r.name, arrived, coming, leave: exitRoom, onOpen: (c) => { menuClose = c; } });
    menuClose = null;
    if (res === 'done') toast(t('cg.board.sayDone'), 'good', 2600); else if (res === 'fail') toast(t('cg.board.sayFail'), 'info', 2600);
  };

  /**
   * 作戦ボード：卓に 1 枚の作戦（誰が・どの門）を置き、全員が「乗る」と言えば成立。
   * NPC は、乗る／ここを変えたい（1 か所だけ直した案）／降りる、を理由つきで答える（判断は matches/cg.ts の boardVerdict）。
   * 3 巡でまとまらなければ流れる。成立した案は、ふつうの協力の約束として残る。
   */
  const BOARD_ROUNDS = 3;
  const openBoard = (first: NpcId[], inRoom?: { name: string; arrived: () => NpcId[]; coming: () => NpcId[]; leave: () => void; onOpen: (close: () => void) => void }): Promise<'done' | 'fail' | 'cancel'> => new Promise((resolve) => {
    let layer: Layer;
    let members: CharId[] = ['hero', ...first];
    let terms: Record<string, Gate> = {};
    let verdicts: Record<string, BoardVerdict> | null = null;
    let round = 0;
    let phase: 'edit' | 'asked' | 'done' | 'fail' = 'edit';
    let callMsg = '';
    const nm = (id: CharId) => (id === 'hero' ? t('cg.me') : shortName(s, id));
    const body = h('div', { class: 'cg-edit cgb' });
    let closed = false;
    let iv: ReturnType<typeof setInterval> | undefined;
    const close = (r: 'done' | 'fail' | 'cancel') => { if (closed) return; closed = true; if (iv) clearInterval(iv); closeLayer(layer); if (inRoom) G.heroBusy = false; resolve(r); };
    const ask = () => {
      if (!live()) { close('cancel'); return; }
      round++;
      verdicts = {};
      for (const m of members) if (m !== 'hero') verdicts[m] = boardVerdict(view(m as NpcId), buildCtx(s, m, 'cg', rngOf(s)), 'hero', terms);
      const all = members.filter((m) => m !== 'hero');
      if (all.every((m) => verdicts![m].verdict === 'yes')) {
        phase = 'done';
        const req = { kind: 'propose' as const, to: all, terms: { ...terms }, board: true };
        if (canOffer(st(), 'hero', req)) { submit({ t: 'offer', ...req }); for (const x of all) dirty.add(x as NpcId); }
      } else phase = round >= BOARD_ROUNDS ? 'fail' : 'asked';
      Sound.se(phase === 'done' ? 'confirm' : 'chip');
      draw();
    };
    // 返事は話す人の口調で（2026-12-04 本人：ココが「いいだろう」と言っていた）
    const lineOf = (m: CharId, x: BoardVerdict): string => {
      const g = x.gate ? gateName(x.gate) : '';
      const say = (key: string, vars?: Record<string, string>) => (m === 'hero' ? t(key, vars) : tn(key, m, vars));
      if (x.verdict === 'yes') return x.flaw ? say('cg.board.v.flaw', { gate: gateName(x.flaw) }) : say('cg.board.v.yes');
      return say(`cg.board.${x.verdict}.${x.reason ?? 'loss'}`, { gate: g, about: x.about ? nm(x.about) : '' });
    };
    /** 変えたい案の、変わる所（1 か所） */
    const changeOf = (x: BoardVerdict): string => {
      if (!x.alt) return '';
      const gone = members.find((m) => !(m in x.alt!));
      if (gone) return t('cg.board.chDrop', { name: nm(gone) });
      const who = members.find((m) => x.alt![m] !== terms[m]);
      return who ? t('cg.board.chGate', { name: nm(who), gate: gateName(x.alt[who]) }) : '';
    };
    const shared = new Set<CharId>();
    /** 会議の卓では、組んだ時に決めた門を最初から並べておく（同じ分け方をもう一度押させない） */
    const agreed = (m: CharId) => {
      for (const o of [...offersNow()].reverse()) {
        if (o.kind !== 'propose' || !o.terms || !(m in o.terms) || !('hero' in o.terms)) continue;
        const inn = (x: CharId) => x === o.from || o.replies[x] === 'yes';
        if (inn('hero') && inn(m)) return o.terms;
      }
      return null;
    };
    const fill = () => { if (!inRoom) return; for (const m of members) if (!terms[m]) { const a = agreed(m === 'hero' ? (members.find((x) => x !== 'hero') ?? m) : m); if (a?.[m]) terms[m] = a[m]; } };
    /** 会議：卓に着いた人が、手分けして聞いた話を持ち寄る（作戦の案より先に見せる） */
    const poolView = () => {
      for (const m of members) if (m !== 'hero' && !shared.has(m)) { shared.add(m); pool(m as NpcId); }
      const rows = members.filter((m) => m !== 'hero').flatMap((m) => pooled(m).map((o) => {
        const x = shortName(s, o.about!);
        const a = o.answer;
        const line = a === 'secret' ? gateLine(m, 'about_secret', { name: x }, o.id) : a ? gateLine(m, 'about_say', { name: x, gate: gateName(a) }, o.id) : gateLine(m, 'about_none', { name: x }, o.id);
        return h('div', { class: `cgm-row${a && a !== 'secret' ? ` g-${a}` : ''}` }, h('span', { class: 'cgm-face' }, face(m)), h('b', { class: 'cgm-x' }, a && a !== 'secret' ? t('cgx.meet.tag', { name: x, gate: gateName(a) }) : x), h('span', { class: 'cgm-line' }, t('cgx.meet.said', { who: nm(m), line })));
      }));
      return h('div', { class: 'cgm-pool' },
        h('div', { class: 'cgm-head' }, t('cgx.meet.head')),
        rows.length ? h('div', { class: 'cgm-rows' }, rows) : h('div', { class: 'cgm-none' }, members.length < 2 ? t('cgx.meet.wait') : t('cgx.meet.none')),
        rows.length ? h('div', { class: 'cgm-note' }, t('cgx.meet.note')) : null);
    };
    const draw = () => {
      clear(body);
      const locked = phase === 'done' || phase === 'fail';
      if (inRoom) { if (phase === 'edit' && !verdicts) fill(); body.append(poolView()); }
      body.append(h('div', { class: 'dim small' }, phase === 'done' ? t('cg.board.done') : phase === 'fail' ? t('cg.board.fail') : `${t('cg.board.note')}　${t('cg.board.round', { n: Math.min(BOARD_ROUNDS, round + (phase === 'edit' ? 1 : 0)), max: BOARD_ROUNDS })}`));
      for (const m of members) {
        const x = verdicts?.[m];
        body.append(h('div', { class: `cgb-item${x ? ` v-${x.verdict}` : ''}` },
          h('div', { class: 'cg-edit-row' }, h('span', { class: 'cgb-seat' }, face(m)), h('b', { class: 'nm' }, nm(m)),
            GATES.map((g) => button(gateName(g), () => { if (locked) return; terms[m] = g; verdicts = null; phase = 'edit'; Sound.se('chip'); draw(); }, { small: true, disabled: locked, cls: `cg-gbtn g-${g}${terms[m] === g ? ' on' : ''}` })),
            m !== 'hero' && members.length > 2 && !locked ? button(t('cg.board.drop'), () => { members = members.filter((y) => y !== m); delete terms[m]; verdicts = null; phase = 'edit'; draw(); }, { small: true, kind: 'ghost' }) : null),
          x ? h('div', { class: 'cgb-say' }, h('span', { class: `cgb-tag v-${x.verdict}` }, t(`cg.board.tag.${x.verdict}`)), h('span', { class: 'cgb-line' }, lineOf(m, x)),
            x.verdict === 'alt' && x.alt && phase === 'asked' ? [h('small', { class: 'gold' }, changeOf(x)), button(t('cg.board.adopt'), () => { terms = { ...x.alt! }; members = members.filter((y) => y in terms); ask(); }, { small: true, kind: 'primary' })] : null) : null));
      }
      // 会議室では、着いた人が卓に着く。ホールでは、近くの人を加えられる
      const addable = (inRoom ? inRoom.arrived() : nearby(members)).filter((x) => !members.includes(x));
      const coming = inRoom?.coming() ?? [];
      if (coming.length) body.append(h('div', { class: 'strat-coming dim small' }, t('strat.coming', { names: coming.map((x) => shortName(s, x)).join(t('eng.listSep')) })));
      if (inRoom && members.length < 2) body.append(h('div', { class: 'dim small' }, t('strat.roomWait')));
      const ready = members.length >= 2 && members.every((m) => terms[m]);
      body.append(h('div', { class: 'cgb-divider' }));
      if (callMsg) body.append(h('div', { class: 'gold small' }, callMsg));
      // 会議室の卓から、ホールにいる人を呼ぶ（2026-12-02 本人：「3 人で会話できないの？」。卓は主人公を入れて 4 人まで）
      const canCall = !!inRoom && !locked && !verdicts && (room?.members.length ?? 0) < Math.min(3, MEETING_CAPACITY - 1) && callable().length > 0;
      body.append(h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap;justify-content:center' },
        canCall ? button(t('strat.cmdCall'), async () => {
          const who = await choose<NpcId | null>(t('strat.callTitle'), t('cg.callText'), [...callable().map((x) => ({ label: nm(x), value: x as NpcId | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
          if (!who || closed || !live()) return;
          const r = inviteToRoom(who);
          if (r === 'full') callMsg = t('strat.full');
          else if (r === 'no') { callMsg = t('strat.callNo', { name: shortName(s, who) }); Sound.se('chip'); }
          else { callMsg = t('strat.callYes', { name: shortName(s, who) }); Sound.se('confirm'); }
          draw();
        }, { small: true }) : null,
        !locked && addable.length && members.length < 4 ? button(t('cg.addPerson'), async () => {
          const who = await choose<CharId | null>(t('cg.addPerson'), t('cg.addNote'), [...addable.map((x) => ({ label: nm(x), value: x as CharId | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
          if (who) { members.push(who); verdicts = null; phase = 'edit'; draw(); }
        }, { small: true }) : null,
        inRoom ? button(t('strat.leaveRoom'), () => { close(phase === 'done' ? 'done' : phase === 'fail' ? 'fail' : 'cancel'); inRoom.leave(); }, { kind: 'ghost' }) : null,
        !locked ? button(t('cg.board.ask'), ask, { kind: 'primary', disabled: !ready || phase === 'asked' }) : null));
    };
    draw();
    const onCancel = () => close(phase === 'done' ? 'done' : phase === 'fail' ? 'fail' : 'cancel');
    layer = openLayer(h('div', { class: 'overlay' }, h('div', { class: 'panel dialog cg-edit-panel cgb-panel has-x' }, closeX(inRoom ? t('strat.closeMenu') : t('common.cancel'), () => onCancel(), 'panel-x'), h('div', { class: 'panel-title' }, inRoom ? `${inRoom.name}　${t('cgx.meet.title')}` : t('cg.board.title')), body)), { pausesClock: false, name: inRoom ? 'hallRoom' : 'choose', onCancel });
    if (inRoom) {
      G.heroBusy = true;
      inRoom.onOpen(onCancel);
      // 着いた人は卓に着く（案を出す前だけ。出した後は顔ぶれを変えない）
      let key = '';
      iv = setInterval(() => {
        if (closed) return;
        if (!live()) { onCancel(); return; }
        const k = `${inRoom.arrived().join(',')}|${inRoom.coming().join(',')}`;
        if (k === key) return;
        key = k;
        if (phase === 'edit' && !verdicts) { for (const x of inRoom.arrived()) if (!members.includes(x) && members.length < 4) members.push(x); }
        if (phase === 'edit') draw();
      }, 700);
    }
  });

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
    const shunWarn = shunNote(o.from);
    const canPush = !!origin && !origin.push && origin.from === 'hero' && canOffer(st(), 'hero', { kind: 'propose', to: origin.to, terms: origin.terms!, push: true });
    const r = await choose<'yes' | 'push' | 'no'>(t('cg.proposeIn', { name: shortName(s, o.from) }), h('div', null, fig, shunWarn ? h('div', { class: 'cg-warn' }, shunWarn) : null, h('div', { class: 'dim small' }, canPush ? `${t('cg.notForced')}　${t('cg.pushNote')}` : t('cg.notForced'))), [
      { label: t('cg.accept'), value: 'yes', kind: 'primary', disabled: clash, hint: clash ? t('ta.lockAccept', { name: shortName(s, sw!.who) }) : undefined },
      ...(canPush ? [{ label: t('cg.push'), value: 'push' as const }] : []),
      { label: t('cg.decline'), value: 'no' },
    ], { pauses: false, cancel: 'no' });
    const ok = r === 'yes';
    if (!live() || !CG.validate(st(), 'hero', { t: 'reply', offer: o.id, yes: ok })) return;
    submit({ t: 'reply', offer: o.id, yes: ok });
    dirty.add(o.from as NpcId);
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
      ...(CG_DEAL.maxPieces > 0 ? [{ label: t('req.change'), value: 'change' as const, disabled: n >= CG_DEAL.maxPieces || taken || swClash }] : []),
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
        api.say(gateLine(npc, 'ask_q', {}, o.id));
        // 真同盟の相手には嘘をつけない：言えるのは今の門（未選択なら「まだ決めていない」）か「言えない」だけ
        const sworn = isTrueAlly(s, npc);
        const mine = view().myPick;
        const ans = await choose<Gate | null | 'secret'>(t('cg.askIn', { name: shortName(s, npc) }), sworn ? `${t('cg.askInNote')}\n${t('ta.noLie')}` : t('cg.askInNote'), [
          ...GATES.map((g) => ({ label: t('cg.sayGate', { gate: gateName(g) }), value: g as Gate | null | 'secret', kind: g === mine ? ('primary' as const) : undefined, disabled: sworn && g !== mine })),
          { label: t('cg.sayUndecided'), value: null, disabled: sworn && !!mine },
          { label: t('cg.saySecret'), value: 'secret' },
        ], { pauses: false, cancel: 'secret' });
        if (!live()) return;
        submit({ t: 'reply', offer: o.id, yes: ans !== 'secret', answer: ans });
        dirty.add(npc);
        api.say(gateLine(npc, 'heard', {}, o.id));
      } else if (o.kind === 'suggest') {
        api.say(gateLine(npc, 'suggest_q', { gate: gateName(o.gate!) }, o.id));
        const ok = await choose(t('cg.suggestIn', { name: shortName(s, npc), gate: gateName(o.gate!) }), t('cg.suggestFree'), [{ label: t('cg.suggestOk'), value: true }, { label: t('cg.suggestNo'), value: false }], { pauses: false, cancel: false });
        if (!live()) return;
        submit({ t: 'reply', offer: o.id, yes: ok });
        api.say(gateLine(npc, 'heard', {}, o.id));
      } else if (o.kind === 'request') await answerRequest(o, api);
      else if (o.kind === 'askAbout') {
        const x = o.about!;
        api.say(gateLine(npc, 'about_q', { name: shortName(s, x) }, o.id));
        const sworn = isTrueAlly(s, npc);
        const known = heardAbout(x)?.gate ?? null;
        const ans = await choose<Gate | null | 'secret'>(t('cg.aboutIn', { name: shortName(s, npc), x: shortName(s, x) }), sworn ? `${t('cg.askInNote')}\n${t('ta.noLie')}` : t('cg.askInNote'), [
          ...GATES.map((g) => ({ label: t('cg.sayGate', { gate: gateName(g) }), value: g as Gate | null | 'secret', kind: g === known ? ('primary' as const) : undefined, disabled: sworn && g !== known })),
          { label: t('cg.sayHeardNone'), value: null, disabled: sworn && !!known },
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
    out.push({
      label: t('cg.cmdPropose'), icon: 'cmd_gate_coop',
      disabled: !canOffer(st(), 'hero', { kind: 'propose', to: [npc], terms: { hero: 'red', [npc]: 'red' } }),
      run: async (api) => {
        const terms = await proposeEditor(['hero', npc], nearby([npc]), (id) => shortName(s, id));
        if (!terms || !live()) return;
        const to = Object.keys(terms).filter((x) => x !== 'hero') as CharId[];
        if (!canOffer(st(), 'hero', { kind: 'propose', to, terms })) { api.say(gateLine(npc, 'ask_again')); return; }
        const before = st().offers.length;
        submit({ t: 'offer', kind: 'propose', to, terms });
        const o = st().offers.find((x) => x.id === offerFrom(before)?.id);
        if (!o) return;
        for (const x of to) dirty.add(x as NpcId);
        Sound.se(o.to.every((x) => o.replies[x] === 'yes') ? 'confirm' : 'chip');
        api.say(to.map((x) => `${to.length > 1 ? `${shortName(s, x)}「` : ''}${replyLine(o, x)}${to.length > 1 ? '」' : ''}`).join('\n'));
        // 別案が出たら、その場で答える（受ける・押し返す・断る）
        for (const x of to) {
          const c = o.counter ? st().offers.find((y) => y.id === o.counter) : null;
          if (c && c.from === x && c.replies.hero === 'pending') await answerPropose(c, api, o);
        }
      },
    });
    // 会議を行う：組んだ相手と会議室へ行き、手分けして聞いた話を持ち寄る（2026-12-11 本人の形）
    out.push({
      label: t('cg.card.room'), icon: 'cmd_gate_request', disabled: !live() || !!room?.members.includes(npc),
      run: (api) => {
        if (!partners().has(npc)) { api.say(gateLine(npc, 'meet_need', {}, round)); toast(t('cgx.meetNeed'), 'info', 3600); return; }
        const r = inviteToRoom(npc);
        if (r === 'full') { api.say(t('strat.full')); return; }
        if (r === 'no') { api.say(say(s, npc, 'consult_no')); return; }
        api.say(`${gateLine(npc, knownBy(npc).length ? 'meet_yes' : 'meet_empty', {}, round)}\n${t('strat.walkThere', { room: r.name, where: t(`strat.where.${r.id}`) })}`);
      },
    });
    return out;
  };

  return {
    // 本人の指示（引き継ぎ書 2026-11-30）：「相談時間」ではなく「開始まで○分○秒」
    // ラウンドと、あなたの今の合計点・順位（本人の指示 2026-11-30「合計ポイントも常に見れるように」）
    title: () => `${t('cg.roundN', { n: st().round + 1, max: CG_ROUNDS })}　${myTotalText(view())}`,
    timeText: (left) => {
      const sec = Math.max(0, Math.ceil(left / 1000));
      return t('cg.untilStart', { m: Math.floor(sec / 60), s: String(sec % 60).padStart(2, '0') });
    },
    // 「門を選ぶ」は相談の間ずっと帯の主なボタン（2026-11-29 実機の指摘：選ぶ画面への道が分かりにくかった）
    screenLabel: t('cg.pickBtn'),
    screenPrimary: true,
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
    // 始めの 20 秒は話しかけに来ない（まず門を選べる）。会話の後も 15 秒あける。1 ラウンドに来るのは MAX_APPROACH 回まで
    quietStart: 20_000,
    quietGap: 15_000,
    pick: () => {
      const g = view().myPick;
      return { label: t('cg.pickChip', { gate: g ? gateName(g) : t('cg.pickNone') }), cls: g ? `g-${g}` : 'none' };
    },
    urge: (left) => {
      if (view().myPick || left > URGE_MS || left <= 0) return null;
      const sec = Math.ceil(left / 1000);
      if (!urged) { urged = true; Sound.se('error'); }
      return t('cg.urge', { n: sec });
    },
    readyText: t('cg.readyText'),
    readyGuard: async () => {
      if (view().myPick) return 'ok';
      const r = await choose<'screen' | 'white' | 'cancel'>(t('cg.noPickTitle'), t('cg.noPickText'), [
        { label: t('cg.pickBtn'), value: 'screen', kind: 'primary' },
        { label: t('cg.pickWhiteReady'), value: 'white' },
        { label: t('common.cancel'), value: 'cancel' },
      ], { pauses: false, cancel: 'cancel' });
      if (r === 'white') { submit({ t: 'pick', gate: 'white' }); return 'ok'; }
      return r;
    },
    notes: (queued = []) => {
      const v = view();
      const lines: string[] = [];
      const intel = v.intel.find((x) => x.round === round && x.levels);
      if (intel) lines.push(intelLine(intel));
      // 未選択は帯の「あなたの選択：未選択」で分かるので、案内には出さない（2026-11-30 本人の指摘：帯が大きすぎる）
      if (came < MAX_APPROACH) for (const id of npcs) if (toHero(id).length && !queued.includes(id)) lines.push(t('cg.coming', { name: shortName(s, id) }));
      const pr = v.promises.filter((p) => p.round === round);
      if (pr.length) lines.push(t('cg.notePromises', { n: pr.length }));
      if (room) lines.push(t('cg.noteRoom', { room: roomById(room.id)?.name ?? '', names: room.members.map((m) => shortName(s, m)).join(t('eng.listSep')) }));
      return lines;
    },
    move,
    approach,
    room: openRoom,
    leaveRoom: () => { menuClose?.(); reopen = null; room = null; },
    reopenRoom: () => reopen?.(),
    // 管理人の窓口（受付室）：混み具合の目安（本人の選択 2026-12-01。core/desk.ts・ui/desk.ts）
    desk: {
      items: () => {
        const mine = view().intel.find((x) => x.round === round && !x.skip);
        const have = s.actors.hero.pieces;
        return [{
          id: 'crowd', label: t('desk.cg.crowd'), detail: t('desk.cg.crowdDetail'), cost: CG_DESK.cost,
          disabled: !live() ? t('desk.cg.closed') : mine ? t('desk.cg.bought') : have < CG_DESK.cost ? t('desk.short', { n: have }) : undefined,
        }];
      },
      buy: (id) => {
        if (id !== 'crowd' || !live() || s.actors.hero.pieces < CG_DESK.cost || !CG.validate(st(), 'hero', { t: 'desk' })) return null;
        submit({ t: 'desk', left: leftMs() });
        const rec = view().intel.find((x) => x.round === round);
        return rec?.paid && rec.levels ? intelView(rec) : null;
      },
    },
    wants: (npc) => live() && (toHero(npc).length > 0 || view().inbox.some((o) => o.from === npc)),
    // 作戦の記録の代わりに「情報・約束」（同じ競技の状態から作る。別の記録は持たない）
    info: () => openCgInfo(() => view(), (id) => shortName(s, id)),
    talk,
    opening: (npc, api) => answerOffers(npc, api),
    ready: () => submit({ t: 'ready' }),
    isReady: () => !!st().ready.hero,
    unready: () => submit({ t: 'unready' }),
    waitingFor: () => st().players.filter((p) => p !== 'hero' && !st().ready[p]).length,
  };
}

/** 1 ラウンドに NPC が話しかけに来る回数の上限（ほかの話は、こちらから話しかければ「答える」で聞ける） */
const MAX_APPROACH = 3;
/** 未選択の時に催促を始める残り時間 */
const URGE_MS = 15_000;
/** 未選択の主人公に話しかけに来なくなる、締切までの時間 */
const NO_TALK_BEFORE_END = 20_000;

export { promiseDiagram };
