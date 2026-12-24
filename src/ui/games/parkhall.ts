/**
 * クラウン・パーク（park、docs/park.md）の会場の時間。開園前（prep）と、毎ラウンドの会話の時間（talk）。
 *
 * - 自分の演台を離れて、誰とでも話せる（1ラウンドに全員合わせて5回まで。会話の時間に時計は無く、「席に戻る」で進む）。聞く・教える・前に聞いた話をたしかめる。
 * - NPC どうしも歩み寄って話す（中身は主人公には聞こえない。誰と誰が話したかだけ見える）。
 * - メダルは受付の窓口でゴールドに換える（1枚の額は park.json の medalGold）（競技者どうしのやり取りは無い）。
 * - 「席に戻る」は演台まで歩いて戻り、着いたら次のラウンドへ進む。
 * - 相手の答えは競技の中（matches/park_ai.ts）が、その人の知っている事だけで決める。ここは台詞にするだけ。
 */
import { Input } from '../../input/InputState';
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import { shortName } from '../../core/state';
import type { MatchSlot } from '../../core/types';
import type { CharId, NpcId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import {
  PARK, PARK_CONF, PARK_ITEM, parkFancy, parkKnow, parkMood, parkTalksLeft, parkTellSay, parkUntold,
  type ParkItemId, type ParkMove, type ParkSay, type ParkState, type ParkView, type ParkWant,
} from '../../matches/park';
import { Rng } from '../../core/rng';
import { wpAtStand, wpStandOf } from '../../matches/wp_podium';
import { tn as tn0 } from '../../npc/speech';
import { RECEPTION, SERVICE_TILE } from '../../world/reception';
import { dirTo, moveActor, setPathTo, setRouteTo, speedOf } from '../../world/sim';
import { openDesk } from '../desk';
import { choose, h, toast, topLayer } from '../dom';
import { nearHero, type HallCommand, type HallHooks, type HallTalkApi } from '../hall';
import type { MatchUi } from '../matchui';
import { setScreenProvider } from '../worldscreen';
import { itemName, itemShort, parkLots, parkRecords, parkTold, parkWall, pickCell, pickItem, sayText, zoneText } from './park';

const A = PARK_CONF.approved, P = PARK_CONF.provisional;
const HALL = 'main_arena';
/** 受付台の前で換えている時間・2人が話している時間 */
const DESK_MS = 1800, CHAT_MS = 9000;

type Mode = { k: 'stay' } | { k: 'chat'; to: NpcId; until: number } | { k: 'desk'; ph: 'go' | 'at' | 'back' };

export function parkHall(slot: MatchSlot, ui: MatchUi): HallHooks {
  const s = G.state!;
  const st = () => slot.state as ParkState;
  const stage0 = st().stage, prep = st().phase === 'prep';
  const view = () => PARK.view(st(), 'hero') as ParkView;
  const live = () => st().stage === stage0 && (st().phase === 'prep' || st().phase === 'talk');
  const talking = () => live() && st().phase === 'talk' && !st().ready.hero;
  const npcs = slot.players.filter((p): p is NpcId => p !== 'hero' && !!s.actors[p]?.alive);
  const nm = (p: CharId) => shortName(s, p);
  const stand = (p: CharId) => wpStandOf(st().players, p);
  const atStand = (p: CharId) => !!s.actors[p] && wpAtStand(st().players, p, s.actors[p].pos);
  const inHall = (p: CharId) => s.actors[p]?.pos.room === HALL;
  const can = (m: ParkMove) => live() && PARK.validate(st(), 'hero', m);
  const send = (m: ParkMove) => { if (!can(m)) return false; ui.submit(m); return true; };
  const news: string[] = [];
  /** その人の言い方で。ラウンドが変われば、同じ場面でも別の言い方になる（_ で始まる値は文に差し込まれない） */
  const tn = (key: string, npc: string, vars: Record<string, string | number> = {}) => tn0(key, npc, { ...vars, _r: st().pub.r });
  const mode = new Map<NpcId, Mode>();
  const modeOf = (id: NpcId): Mode => mode.get(id) ?? { k: 'stay' };
  const bubble = (id: CharId, text: string, ms = 2400) => { const a = s.actors[id]; if (a) a.bubble = { text, until: s.simTime + ms }; };

  // ---------- 歩く ----------
  const goals = new Map<NpcId, { x: number; y: number }>();
  const walkNear = (id: NpcId, b: { x: number; y: number }) => {
    const a = s.actors[id], goal = { x: b.x + (a.pos.x <= b.x ? -1 : 1), y: b.y }, prev = goals.get(id);
    if (a.step || (a.path.length && prev && Math.abs(prev.x - goal.x) + Math.abs(prev.y - goal.y) <= 1)) return;
    if (setPathTo(s, a, goal.x, goal.y)) goals.set(id, goal);
    else if (setPathTo(s, a, b.x, b.y + (a.pos.y <= b.y ? -1 : 1))) goals.set(id, { x: b.x, y: b.y });
  };
  const toStand = (id: NpcId) => {
    const a = s.actors[id], sp = stand(id);
    if (!sp || a.step || a.path.length || a.route.length) return;
    if (a.pos.room !== HALL) { setRouteTo(s, a, HALL, sp); return; }
    if (a.pos.x === sp.x && a.pos.y === sp.y) { a.pos.dir = sp.dir; return; }
    setPathTo(s, a, sp.x, sp.y);
  };
  const deskSpot = (id: NpcId) => ({ x: SERVICE_TILE.x + (npcs.indexOf(id) % 2 ? 1 : -1), y: SERVICE_TILE.y + 1 });
  /** メダルを換えた人は、受付まで行って戻る（何枚換えたかは見えない） */
  const deskTrip = (id: NpcId) => {
    const a = s.actors[id];
    a.path = [];
    a.goal = { kind: 'goto', room: RECEPTION, note: 'parkDesk', until: s.simTime + 180_000 };
    if (!setRouteTo(s, a, RECEPTION, deskSpot(id))) { a.goal = undefined; return; }
    mode.set(id, { k: 'desk', ph: 'go' });
    if (inHall('hero')) news.push(t('park.note.desk', { name: nm(id) }));
  };
  const deskMove = (id: NpcId, m: Extract<Mode, { k: 'desk' }>) => {
    const a = s.actors[id], idle = !a.step && !a.path.length && !a.route.length;
    if (m.ph === 'go') {
      if (!idle) return;
      const sp = deskSpot(id);
      if (a.pos.room !== RECEPTION ? !setRouteTo(s, a, RECEPTION, sp) : (a.pos.x === sp.x && a.pos.y === sp.y) || !setPathTo(s, a, sp.x, sp.y)) { m.ph = 'at'; a.pos.dir = 'up'; a.busyUntil = s.simTime + DESK_MS; }
    } else if (m.ph === 'at') {
      if ((a.busyUntil ?? 0) > s.simTime) return;
      m.ph = 'back';
      a.goal = undefined;
    } else if (atStand(id) && idle) mode.set(id, { k: 'stay' });
    else toStand(id);
  };

  // ---------- NPC どうしの会話（姿だけ） ----------
  /** まだ歩いていない組。同じ2人は1回だけ見せる */
  const queue: { a: NpcId; b: NpcId; it: ParkItemId }[] = [];
  let nextChat = 0;
  const seen = new Set<string>();
  const chatTick = () => {
    if (s.simTime < nextChat || !queue.length) return;
    const i = queue.findIndex((q) => [q.a, q.b].every((x) => modeOf(x).k === 'stay' && inHall(x) && st().want?.who !== x && !(G.heroBusy && nearHero(x, 2))));
    if (i < 0) return;
    const [q] = queue.splice(i, 1), until = s.simTime + CHAT_MS + 6000;
    mode.set(q.a, { k: 'chat', to: q.b, until });
    mode.set(q.b, { k: 'chat', to: q.a, until });
    nextChat = s.simTime + 7000;
    news.push(t('park.note.pair', { a: nm(q.a), b: nm(q.b), i: itemShort(q.it) }));
  };
  const met = new Set<NpcId>();
  const chatMove = (id: NpcId, m: Extract<Mode, { k: 'chat' }>) => {
    const a = s.actors[id], b = s.actors[m.to].pos, d = Math.abs(a.pos.x - b.x) + Math.abs(a.pos.y - b.y);
    if (s.simTime > m.until) { mode.set(id, { k: 'stay' }); met.delete(id); return; }
    if (d <= 1 && !a.step) {
      a.path = [];
      a.pos.dir = dirTo(a.pos.x, a.pos.y, b.x, b.y);
      if (!met.has(id)) { met.add(id); m.until = Math.min(m.until, s.simTime + CHAT_MS); if (npcs.indexOf(id) < npcs.indexOf(m.to)) bubble(id, t('park.note.chat'), 2600); }
    // 片方だけが歩く（2人が同時に寄ると、すれ違い続ける）
    } else if (npcs.indexOf(id) < npcs.indexOf(m.to)) walkNear(id, b);
  };

  let bought = st().charges.length;
  const move = (dt: number) => {
    if (!live()) return;
    if (st().phase === 'talk') {
      for (const q of st().pairs) {
        const a = q.a as NpcId, b = q.b as NpcId, key = [a, b].sort().join();
        if (!seen.has(key) && npcs.includes(a) && npcs.includes(b)) { seen.add(key); queue.push({ a, b, it: q.it }); }
      }
      chatTick();
    }
    const c = st().charges;
    for (; bought < c.length; bought++) if (c[bought].who !== 'hero' && modeOf(c[bought].who as NpcId).k !== 'desk') deskTrip(c[bought].who as NpcId);
    const hero = s.actors.hero.pos;
    for (const id of npcs) {
      const a = s.actors[id], m = modeOf(id);
      if (m.k === 'desk') deskMove(id, m);
      else if (m.k === 'chat') chatMove(id, m);
      else if (st().want?.who === id && inHall('hero') && inHall(id) && !st().ready.hero) {
        const d = Math.abs(a.pos.x - hero.x) + Math.abs(a.pos.y - hero.y);
        if (d <= 2) { if (!a.step) { a.path = []; a.pos.dir = dirTo(a.pos.x, a.pos.y, hero.x, hero.y); } } else walkNear(id, hero);
      } else if (!(G.heroBusy && nearHero(id, 2))) toStand(id);
      moveActor(s, a, dt, speedOf(id));
    }
    if (backToSeat && heroAt()) { const h0 = s.actors.hero; if (!h0.step && !h0.path.length && !h0.route.length) { backToSeat = false; seat(); } }
    else if (backToSeat && (G.heroBusy || topLayer() || Input.stickActive())) backToSeat = false;
    // 人とすれ違って足が止まったら、席へ歩き直す（自分で動かしたらやめる）
    else if (backToSeat) { const h0 = s.actors.hero; if (!h0.step && !h0.path.length && !h0.route.length && (reseat -= dt) <= 0) { reseat = 400; backToSeat = again-- > 0 && walk(HALL, stand('hero')!); } }
  };

  // ---------- 主人公 ----------
  let backToSeat = false, reseat = 400, again = 0;
  const heroAt = () => atStand('hero') && inHall('hero');
  const walk = (room: string, spot: { x: number; y: number }) => { if (setRouteTo(s, s.actors.hero, room, spot)) return true; Sound.se('error'); return false; };
  const seat = () => { if (!st().ready.hero && send({ t: 'ready' })) Sound.se('confirm'); };
  const back = () => { const sp = stand('hero'); if (!sp) return; if (heroAt()) seat(); else { again = 8; reseat = 400; backToSeat = walk(HALL, sp); } };

  // ---------- 会話 ----------
  const left = () => parkTalksLeft(st());
  /** 嘘をつく時の顔。本当の事を話していても、たまに同じ顔をする（顔だけでは決められない） */
  const look = (id: number) => { const r = new Rng({ s: (id * 7919 + st().pub.salt) >>> 0 }), lie = !!st().truth.lies[id] && st().truth.lies[id] !== 'second'; return r.next() < (lie ? 0.42 : 0.2) ? r.pick(lie ? ['smirk', 'think', 'wary'] : ['smirk', 'think']) : 'normal'; };
  const line = (npc: NpcId, a: ParkSay): string => {
    if (a.kind === 'combo') return tn(a.pair![2] > 0 ? 'park.say.cup' : 'park.say.cdn', npc, { a: itemShort(a.pair![0]), b: itemShort(a.pair![1]) });
    if (a.g) return tn('park.say.grp', npc, { k: t(`park.g.${a.g}`), z: zoneText(a.z!) });
    const i = itemShort(a.it!);
    if (a.kind === 'no' || a.kind === 'unk') return tn(`park.say.${a.kind}`, npc, { i });
    if (a.kind === 'zone') return tn(a.good === false ? 'park.say.zoneb' : 'park.say.zone', npc, { i, z: zoneText(a.z!) });
    if (a.src === 'hear') return tn('park.say.hear', npc, { i, c: a.c! });
    return a.gain === undefined ? tn('park.say.num', npc, { i, c: a.c! }) : tn(a.wet ? 'park.say.numr' : a.gain / PARK_ITEM[a.it!].m < 0.45 ? 'park.say.numbad' : 'park.say.numg', npc, { i, c: a.c!, g: a.gain });
  };
  const saidOf = (id: number) => st().said.find((x) => x.id === id)!;
  const answer = async (npc: NpcId, a: ParkSay, api: HallTalkApi) => {
    if (a.alt) { api.say(tn('park.say.alt', npc, { q: itemShort(a.alt) }), 'think'); await api.next?.(); }
    api.say(line(npc, a), a.kind === 'no' ? 'wary' : a.kind === 'unk' ? 'think' : look(a.id));
    if (a.kind !== 'no' && a.kind !== 'unk') toast(t('park.memoDone'), 'good', 1800);
  };
  const askOne = async (npc: NpcId, api: HallTalkApi, m: Extract<ParkMove, { t: 'ask' }>) => {
    if (!send(m)) return;
    const r = st().reply!;
    if (m.q !== 'all') { await answer(npc, saidOf(r.says![0]), api); return; }
    const says = r.says!.map(saidOf);
    api.say(tn(`park.say.${r.mode === 'no' ? 'allno' : r.mode === 'none' ? 'all0' : r.mode}`, npc), r.mode === 'no' ? 'wary' : r.mode === 'all' ? 'normal' : 'think');
    if (!says.length) return;
    await api.next?.();
    if (live()) await parkTold(view(), nm, npc, says, r.mode === 'all');
  };

  /** 主人公が話す中身を選ぶ。asked は相手から聞かれた時 */
  const tell = async (npc: NpcId, it: ParkItemId, api: HallTalkApi, asked: boolean): Promise<void> => {
    type Pick_ = { k: 'say'; m: Extract<ParkMove, { t: 'tell' }> } | { k: 'cell' } | { k: 'no' } | { k: 'unknown' } | { k: 'cancel' };
    const me = view().seat!, i = itemName(it), to = npc, opts: { label: string; value: Pick_; hint?: string; kind?: 'primary' }[] = [];
    const o = me.results[it], know = parkKnow(me, it);
    const truth = parkTellSay(me, { t: 'tell', to, it, how: 'true' }, st().pub.r), heard = parkTellSay(me, { t: 'tell', to, it, how: 'heard' }, st().pub.r);
    const v = (how: 'true' | 'zone' | 'low' | 'heard'): Pick_ => ({ k: 'say', m: { t: 'tell', to, it, how } });
    if (truth) opts.push({ label: sayText({ ...truth.say, id: 0 }), value: v('true'), hint: t(o ? 'park.tell.true' : 'park.tell.hint'), kind: 'primary' });
    if (o) opts.push({ label: sayText({ ...parkTellSay(me, { t: 'tell', to, it, how: 'zone' }, st().pub.r)!.say, id: 0 }), value: v('zone'), hint: t('park.tell.vague') });
    else if (heard) opts.push({ label: sayText({ ...heard.say, id: 0 }), value: v('heard'), hint: t('park.tell.heard') });
    if (parkTellSay(me, { t: 'tell', to, it, how: 'low' }, st().pub.r)) opts.push({ label: t('park.tell.low'), value: v('low'), hint: t('park.tell.lowNote') });
    opts.push({ label: t('park.tell.cell'), value: { k: 'cell' }, hint: t('park.tell.cellNote') });
    if (asked && !o && know?.t !== 'hint') opts.push({ label: t('park.tell.unknown'), value: { k: 'unknown' } });
    if (asked) opts.push({ label: t('park.tell.refuse'), value: { k: 'no' } });
    const cancel: Pick_ = { k: 'cancel' };
    if (!asked) opts.push({ label: t('common.cancel'), value: cancel });
    const x = await choose<Pick_>(t('park.tell.title', { i: itemShort(it) }), t('park.tell.note', { name: nm(npc) }), opts, { pauses: false, cancel: asked ? opts[opts.length - 1].value : cancel });
    if (!live() || x.k === 'cancel') return;
    if (x.k === 'no' || x.k === 'unknown') { send({ t: 'refuse', to, soft: x.k === 'unknown' }); api.say(tn('park.say.ref', npc), 'think'); return; }
    let m: ParkMove;
    if (x.k === 'cell') {
      const c = await pickCell(t('park.tell.cellAsk', { i }), view(), it);
      if (!live()) return;
      if (!c) { if (asked) await tell(npc, it, api, true); return; }
      m = { t: 'tell', to, it, how: 'cell', c };
    } else m = x.m;
    if (!send(m)) return;
    const ok = st().reply?.how === 'ok';
    api.say(tn(ok ? 'park.say.ok' : 'park.say.doubt', npc), ok ? 'normal' : 'wary');
    if (ok) toast(t('park.closer', { name: nm(npc) }), 'good', 2000);
  };
  const doubted = (npc: NpcId) => view().seat!.heard.filter((a) => a.by === npc && !a.conf && !a.g).sort((a, b) => Number(b.felt === 'bad') - Number(a.felt === 'bad') || b.r - a.r).slice(0, 4);
  const confirm = async (npc: NpcId, api: HallTalkApi) => {
    const list = doubted(npc);
    if (!list.length) return;
    const id = await choose<number>(t('park.conf.title'), t('park.conf.note', { name: nm(npc) }), [
      ...list.map((a) => ({ label: sayText(a), value: a.id, hint: t(a.felt === 'bad' ? 'park.felt.bad' : 'park.heardAt', { n: a.r }) })), { label: t('common.cancel'), value: 0 },
    ], { pauses: false, cancel: 0 });
    if (!id || !send({ t: 'conf', to: npc, id })) return;
    const r = st().reply!;
    if (r.how === 'admit') { api.say(tn('park.say.cv', npc), 'surprise'); await api.next?.(); if (live()) await answer(npc, saidOf(r.says![0]), api); return; }
    api.say(tn(r.how === 'wrong' ? 'park.say.ct' : r.how === 'few' ? 'park.say.ctl' : r.how === 'heard' ? 'park.say.cz' : 'park.say.cl', npc, { i: itemShort(list.find((a) => a.id === id)!.it!) }), r.how === 'slip' ? look(id) : 'wary');
  };

  const talk = (npc: NpcId): HallCommand[] => {
    if (!talking()) return [];
    // 相手から用がある時は、先にそれを聞く
    if (st().want?.who === npc) return opened ? [] : [{ label: t('park.cmd.listen'), icon: 'cmd_chat', run: (api) => opening(npc, api) }];
    const none = left() <= 0, why = none ? t('park.whyN', { n: A.asks }) : undefined, seatOf = st().seats[npc]!;
    const cmd = (label: string, ok: boolean, no: string | undefined, run: (api: HallTalkApi) => void | Promise<void>): HallCommand => ({ label, icon: 'cmd_chat', disabled: none || !ok, hint: why ?? (ok ? undefined : no), run });
    const out = [
      cmd(t('park.cmd.all'), view().seat!.askedAll[npc] !== st().pub.r, t('park.why.all'), (api) => askOne(npc, api, { t: 'ask', to: npc, q: 'all' })),
      cmd(t('park.cmd.item'), true, undefined, async (api) => { const it = await pickItem(t('park.cmd.itemAsk', { name: nm(npc) }), view()); if (it && live()) await askOne(npc, api, { t: 'ask', to: npc, q: 'item', it }); }),
      cmd(t('park.cmd.hint'), !!parkUntold(seatOf, 'hero'), t('park.why.hint'), (api) => askOne(npc, api, { t: 'ask', to: npc, q: 'hint' })),
      cmd(t('park.cmd.tell'), true, undefined, async (api) => { const it = await pickItem(t('park.cmd.tellAsk'), view()); if (it && live()) await tell(npc, it, api, false); }),
    ];
    if (doubted(npc).length) out.push(cmd(t('park.cmd.conf'), true, undefined, (api) => confirm(npc, api)));
    return out;
  };
  /** 相手から来た時：聞いた話が外れた、という文句か、置き場所の相談 */
  let opened = false;
  // 自分から話しかけるのは1つの用件に1回だけ（×で閉じた後にすぐ開き直さない。話しかければ「話を聞く」で聞ける）
  let called: ParkWant | null = null;
  const opening = async (npc: NpcId, api: HallTalkApi) => {
    const w = st().want;
    if (w?.who !== npc || !talking() || opened) return;
    opened = true;
    called = w;
    try { await hear(npc, w, api); } finally { opened = false; }
  };
  const hear = async (npc: NpcId, w: ParkWant, api: HallTalkApi) => {
    if (w.gripe) {
      const a = saidOf(w.gripe);
      api.say(tn('park.say.gripe', npc, { i: itemShort(a.it!) }), 'wary');
      await api.next?.();
      if (!talking()) return;
      const k = await choose<1 | 2 | 3 | null>(t('park.gripe.title', { name: nm(npc) }), '', [1, 2, 3].map((n) => ({ label: t(n === 2 && !view().seat!.results[a.it!] ? 'park.gripe.2n' : `park.gripe.${n}`), value: n as 1 | 2 | 3 })), { pauses: false, expire: null });
      if (k === null) return; // 返さないうちに会場の時間が終わった
      if (send({ t: 'gripe', k })) api.say(tn(`park.say.g${k}`, npc), k === 3 ? 'smirk' : 'think');
      return;
    }
    api.say(tn('park.say.ask', npc, { i: itemShort(w.it!) }), 'think');
    await api.next?.();
    if (talking()) await tell(npc, w.it!, api, true);
  };
  const fancy = (npc: NpcId) => parkFancy({ pub: st().pub, me: st().seats[npc]! }, new Rng({ s: st().pub.salt + npcs.indexOf(npc) }));
  const fanned = new Set<NpcId>();
  const greet = (npc: NpcId) => {
    const next = st().pub.lots[st().pub.r + 1];
    if (talking() && next && !fanned.has(npc)) { fanned.add(npc); return { text: tn('park.say.fan', npc, { i: itemName(fancy(npc) ?? next[0]) }), expr: 'think' }; }
    return { text: tn(parkMood(st(), npc) >= 30 ? 'park.say.hi' : 'park.say.lo', npc) };
  };

  // ---------- 受付の窓口 ----------
  const desk = {
    items: () => {
      const have = st().bank.hero ?? 0;
      return [{ id: 'gold', label: t('park.desk.gold', { n: A.medalGold }), detail: t('park.desk.goldNote', { g: view().seat!.gold }), cost: A.medalCost, disabled: !live() || st().ready.hero ? t('park.desk.closed') : have < A.medalCost ? t('desk.short', { n: have }) : undefined }];
    },
    buy: (id: string) => (id === 'gold' && send({ t: 'desk' }) ? t('park.desk.ok', { n: A.medalGold, g: view().seat!.gold }) : null),
  };

  setScreenProvider(HALL, () => { const v = view(); return { key: `park:${v.stage}:${v.pub.board.length}`, build: () => parkWall(v, nm) }; });

  return {
    title: () => t(prep ? 'park.hall.prep' : 'park.hall.talk', { n: st().pub.r, max: A.rounds }),
    ...(prep ? {} : { noClock: true, talkLeft: () => t('park.hall.talkLeft', { n: left() }), timeText: () => t('park.hall.left', { n: left() }) }),
    noReady: true,
    screenHidden: () => true,
    sideStack: {
      card: () => {
        const v = view(), me = v.seat!;
        return { key: `${me.gold}:${me.total}:${v.pub.r}:${left()}`, build: () => h('div', { class: 'park-side' }, h('b', null, t('park.card.gold', { g: me.gold })), prep ? null : h('div', null, t('park.card.total', { n: me.total })), h('div', { class: 'small dim' }, t(prep ? 'park.card.prep' : left() ? 'park.card.talk' : 'park.card.talk0', { n: left() }))) };
      },
      actions: [
        { label: t('park.ex.desk', { n: A.medalGold }), run: () => { walk(RECEPTION, SERVICE_TILE); }, show: () => live() && !st().ready.hero && inHall('hero') && (st().bank.hero ?? 0) >= A.medalCost },
        { label: t(prep ? 'park.ex.start' : 'park.ex.seat'), run: back, show: () => live() && !st().ready.hero, cls: 'park-seat' },
      ],
    },
    extras: [
      { label: t('park.ex.memo'), run: async () => parkRecords(view(), nm) },
      { label: t('park.ex.lots'), run: async () => parkLots(view()), show: () => P.auctionAt.some((r) => r > st().pub.r) },
    ],
    fieldAct: () => (live() && !st().ready.hero && heroAt() ? { act: t(prep ? 'park.act.start' : 'park.act.seat'), prompt: t(prep ? 'park.act.startPrompt' : 'park.act.seatPrompt'), run: seat } : null),
    notes: () => [t(prep ? 'park.note.prep' : left() ? 'park.note.talk' : 'park.note.talk0'), ...news].slice(-4),
    move,
    approach: (ex = []) => { const w = st().want; return w && w !== called && talking() && w.who !== 'hero' && !ex.includes(w.who as NpcId) && nearHero(w.who, 3) ? (w.who as NpcId) : null; },
    wants: (npc) => talking() && st().want?.who === npc,
    autoTalk: true,
    greet,
    murmur: (id) => (talking() && modeOf(id).k === 'stay' ? tn('park.mur.think', id) : null),
    talk,
    opening,
    desk,
    reception: async () => { if (!live()) return; await openDesk(desk, () => st().bank.hero ?? 0); G.ui.hudUpdate(); },
    ready: () => {},
    finish: () => { for (const id of npcs) { const a = s.actors[id]; if (a) { a.bubble = undefined; if (a.goal?.note === 'parkDesk') a.goal = undefined; } } },
    dispose: () => setScreenProvider(HALL, null),
  };
}
