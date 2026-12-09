/**
 * クラウン・アウトブレイク（試作）の「会場の時間」（ui/hall.ts の競技ごとの部品）。各ラウンドの相談の 90 秒は、ホールを歩いて話す。
 *
 * - 会話のコマンドは 4 つの見出し（本人の選んだ簡略版）：状態／行き先／協力／約束。NPC から持ちかけられた話は「答える」。
 * - 端末（帯の主なボタン）で行動を登録する。確認の後に決定、決定したら変えられない。未登録のまま締切は休み（0 点）。
 * - 管理人の窓口（受付室）：感染警報 1 メダル（前のラウンドのその施設に開始時の感染者がいたか）、防護具 2 メダル（正常の時だけ、競技中 1 回）。
 *   NPC も同じ値段・同じ条件で歩いて買いに行く。
 * - NPC は方針（誰に何を持ちかけるか）を決めた後、相手の所へ歩いて話す。NPC 同士の話の中身は聞こえない。
 * - 承諾しても行動は強制しない（真同盟は守る）。救済の約束は rescue.ts の約束として残り、結果発表で守ったか決まる。
 * - ホールのスクリーンには、前のラウンドの行き先と登録した人数だけを映す（登録の中身・感染は映さない）。
 */
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import { isTrueAlly } from '../../core/friendship';
import { buildCtx, stepNpcs } from '../../core/runner';
import { rngOf, shortName } from '../../core/state';
import type { MatchSlot } from '../../core/types';
import type { CharId, NpcId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { AREAS, OB, OB_CONF, OB_ROUNDS, alarmBought, canOffer, deskBlock, type Area, type ObMove, type ObOffer, type ObReq, type ObState, type ObView, type ReqKind, type Role, type Status } from '../../matches/ob';
import { RECEPTION, recState, reserveQueue } from '../../world/reception';
import { dirTo, moveActor, setPathTo, setRouteTo, speedOf } from '../../world/sim';
import { face } from '../art';
import { choose, h } from '../dom';
import { nearHero, type HallCommand, type HallHooks, type HallTalkApi } from '../hall';
import type { MatchUi } from '../matchui';
import { composeCard, type TalkHead } from '../talkcard';
import { setScreenProvider } from '../worldscreen';
import { actLabel, destName, OB_DEVICE_FLAG, openObInfo, receiveDevice, roleCard, roleName, screenBoard, statusName } from './ob';

const MAX_APPROACH = 3;
const URGE_MS = 15_000;
const NO_TALK_BEFORE_END = 15_000;
/** NPC が窓口へ行くのをやめる、締切までの残り（秒） */
const NPC_MIN_LEFT = 25;

/** 返事の台詞（言い方の種類ごとの共通の文。人ごとの口調は未対応） */
export const obLine = (tone: string, vars: Record<string, string | number> = {}) => t(`ob.line.${tone}`, vars);

export function obHall(slot: MatchSlot, ui: MatchUi): HallHooks {
  const s = G.state!;
  const st = () => slot.state as ObState;
  const view = (p: CharId = 'hero') => OB.view(st(), p) as ObView;
  const round = st().round;
  const npcs = slot.players.filter((p): p is NpcId => p !== 'hero' && !!s.actors[p]?.alive);
  const live = () => st().phase === 'talk' && st().round === round;
  const nm = (id: CharId) => (id === 'hero' ? t('ob.me') : shortName(s, id));
  let urged = false;
  let came = 0;
  const offersNow = () => st().offers.filter((o) => o.round === round);
  const toHero = (npc: CharId) => offersNow().filter((o) => o.from === npc && o.to === 'hero' && !o.delivered);
  const toNpc = (npc: CharId) => offersNow().filter((o) => o.from === npc && o.to !== 'hero' && !o.delivered);
  const hashOf = (id: string) => { let x = round + 23; for (const c of id) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x; };
  const chat = new Map<NpcId, NpcId | null>();
  const trips = new Map<NpcId, { item: 'alarm' | 'guard'; area?: Area }>();
  const goals = new Map<NpcId, { x: number; y: number }>();
  const total = () => OB.stage(st()).time ?? 90_000;
  const leftMs = () => Math.max(0, total() - ui.elapsed());
  const inHall = (id: CharId) => s.actors[id]?.pos.room === 'main_arena';
  setScreenProvider('main_arena', () => (G.hall?.slot === slot ? { key: `ob:${st().round}:${st().phase}:${st().log.length}:${Object.values(st().reg).filter(Boolean).length}`, build: () => screenBoard(st(), (id) => shortName(s, id)) } : null));

  const npcMove = (p: NpcId, mv: ObMove) => {
    if (!live() || !OB.validate(st(), p, mv)) return false;
    OB.submit(st(), p, mv);
    OB.settle?.(s, st());
    return true;
  };
  const think = (p: NpcId): ObMove => OB.ai(view(p), buildCtx(s, p, 'ob', rngOf(s)));
  const settle = () => { stepNpcs(s, slot); };
  const deliver = (o: ObOffer) => { if (npcMove(o.from as NpcId, { t: 'deliver', offer: o.id })) settle(); };

  const startTrip = (id: NpcId, want: { item: 'alarm' | 'guard'; area?: Area }) => {
    const a = s.actors[id];
    if (leftMs() < NPC_MIN_LEFT * 1000 || !inHall(id) || typeof reserveQueue(s, id) !== 'number') { npcMove(id, { t: 'desk', item: want.item, skip: true }); return; }
    a.goal = { kind: 'goto', room: RECEPTION, note: 'reception', until: s.simTime + total() };
    if (!setRouteTo(s, a, RECEPTION)) { a.goal = undefined; recState(s).queue = recState(s).queue.map((x) => (x === id ? null : x)); npcMove(id, { t: 'desk', item: want.item, skip: true }); return; }
    trips.set(id, want);
  };

  /** 考え終えた NPC から登録する（締切までに、人ごとの時刻で） */
  const releaseDone = () => {
    if (!live()) return;
    const el = ui.elapsed();
    const k = Math.max(1, total() / 60_000);
    const wait = new Set(OB.waiting?.(st()) ?? []);
    for (const id of npcs) {
      if (!wait.has(id) || (s.actors[id].busyUntil ?? 0) > s.simTime || trips.has(id)) continue;
      const min = (10_000 + (hashOf(id) % 13) * 1000) * k;
      if (el < min) continue;
      if (el < min + 12_000 * k && (toNpc(id).length || toHero(id).length)) continue;
      const mv = think(id);
      if (mv.t === 'desk') { startTrip(id, { item: mv.item, area: mv.area }); continue; }
      if (mv.t === 'final') npcMove(id, mv);
      else if (mv.t === 'reply' || mv.t === 'cond') npcMove(id, mv);
      else ui.release?.(id);
      if (!live()) return;
    }
  };

  const move = (dt: number) => {
    if (!live()) return;
    const hero = s.actors.hero.pos;
    releaseDone();
    for (const id of npcs) {
      const a = s.actors[id];
      const note = a.goal?.note;
      if (trips.has(id) || note === 'reception' || note === 'reception_done') {
        if (trips.has(id) && (recState(s).leaving[id] !== undefined || note === 'reception_done')) {
          const want = trips.get(id)!;
          trips.delete(id);
          delete s.flags[`rcp:${s.day}:${id}`];
          // 受付が済んだ：その時点で買えるなら買う（登録した後・感染した後は買えない）
          if (!npcMove(id, { t: 'desk', ...want })) npcMove(id, { t: 'desk', item: want.item, skip: true });
        }
        if (note === 'reception_done' && inHall(id) && !a.step && !a.path.length && !a.route.length) { a.goal = undefined; continue; }
        if (a.pos.room !== RECEPTION || note === 'reception_done') moveActor(s, a, dt, speedOf(id));
        continue;
      }
      if (a.pos.room !== 'main_arena') continue;
      if ((a.busyUntil ?? 0) > s.simTime) { if (a.step) moveActor(s, a, dt, speedOf(id)); continue; }
      let goal: { x: number; y: number } | null = null;
      let faceTo: { x: number; y: number } | null = null;
      if (toHero(id).length && came < MAX_APPROACH && inHall('hero')) {
        faceTo = hero;
        const hh = s.actors.hero;
        const d = Math.abs(a.pos.x - hero.x) + Math.abs(a.pos.y - hero.y);
        if (((hh.step || hh.moving) && d <= 4) || d <= 2) { if (!a.step) { a.path = []; a.pos.dir = dirTo(a.pos.x, a.pos.y, hero.x, hero.y); } moveActor(s, a, dt, speedOf(id)); continue; }
        goal = { x: hero.x + (a.pos.x <= hero.x ? -1 : 1), y: hero.y };
      } else {
        const o = toNpc(id).find((x) => inHall(x.to));
        if (o) {
          const b = s.actors[o.to].pos;
          goal = { x: b.x + (a.pos.x <= b.x ? -1 : 1), y: b.y };
          faceTo = b;
          if (Math.abs(a.pos.x - b.x) + Math.abs(a.pos.y - b.y) <= 1) {
            deliver(o);
            chat.set(id, null);
            a.busyUntil = s.simTime + 2500;
            s.actors[o.to].busyUntil = Math.max(s.actors[o.to].busyUntil ?? 0, s.simTime + 2500);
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
            if (Math.abs(a.pos.x - b.x) + Math.abs(a.pos.y - b.y) <= 1) { chat.set(id, null); a.busyUntil = s.simTime + 2000; a.pos.dir = dirTo(a.pos.x, a.pos.y, b.x, b.y); continue; }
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
    if (!live() || came >= MAX_APPROACH) return null;
    if (!view().myReg && ui.elapsed() > total() - NO_TALK_BEFORE_END) return null;
    for (const id of npcs) if (!exclude.includes(id) && toHero(id).length && (s.actors[id].busyUntil ?? 0) <= s.simTime && nearHero(id, 2)) { came++; return id; }
    return null;
  };

  const submit = (m: ObMove) => ui.submit(m);
  const sworn = (npc: CharId) => isTrueAlly(s, npc);

  /** 主人公から話を出し、相手の返事を見せる（NPC はその場で答える） */
  const ask = async (npc: NpcId, req: ObReq, api: HallTalkApi): Promise<ObOffer | null> => {
    if (!live()) return null;
    if (!canOffer(st(), 'hero', req)) { api.say(obLine('again')); return null; }
    const before = st().offers.length;
    submit({ t: 'offer', ...req });
    const o0 = st().offers[before];
    if (!o0) return null;
    const o = st().offers.find((x) => x.id === o0.id)!;
    api.say(replyText(o, npc));
    // 「あなたも見せるなら」：その場で答える
    if (o.reply === 'cond' && o.condReply === 'pending') {
      const yes = await choose(t('ob.condTitle', { name: nm(npc) }), t('ob.condText'), [{ label: t('ob.condYes'), value: true, kind: 'primary' }, { label: t('ob.condNo'), value: false }], { pauses: false, cancel: false });
      if (!live()) return o;
      submit({ t: 'cond', offer: o.id, yes });
      const x = st().offers.find((y) => y.id === o.id)!;
      api.say(yes ? `${obLine('show_yes')}\n${t('ob.seen', { name: nm(npc), st: statusName(findLast(st().notes, (n) => n.owner === 'hero' && n.about === npc && n.src === 'seen')?.value as Status) })}` : obLine('heard'));
      void x;
    }
    Sound.se(o.reply === 'yes' ? 'confirm' : 'chip');
    return o;
  };

  /** 返事の見せ方（発言は本当とは限らない。端末の実物は偽れない） */
  const replyText = (o: ObOffer, npc: CharId): string => {
    const a = o.answer;
    const tone = o.tone ?? (o.reply === 'yes' ? 'yes' : 'no');
    if (o.kind === 'askStatus' && (a === 'clean' || a === 'infected')) return obLine('st_say', { st: statusName(a) });
    if (o.kind === 'askRole' && (a === 'normal' || a === 'carrier' || a === 'healer')) return obLine('role_say', { role: roleName(a) });
    if (o.kind === 'askDest' && a && (AREAS.includes(a as Area) || a === 'safe')) return obLine('dest_say', { dest: destName(a as Area) });
    if (o.kind === 'askHealer' && a && a !== 'unknown') return a === npc ? obLine('heal_me') : obLine('heal_name', { name: nm(a as CharId) });
    if (o.kind === 'showMe' && o.reply === 'yes') {
      const seen = findLast(st().notes, (n) => n.owner === 'hero' && n.about === npc && n.src === 'seen' && n.round === round);
      return `${obLine('show_yes')}\n${t('ob.seen', { name: nm(npc), st: statusName((seen?.value ?? 'clean') as Status) })}`;
    }
    if (o.kind === 'showMe' && o.reply === 'no' && a === 'clean') return obLine('show_noSay');
    return obLine(tone, { name: o.about ? nm(o.about) : '' });
  };

  /** 自分の状態・役職を口で伝える（真同盟の相手には嘘を言えない） */
  const tell = async (npc: NpcId, api: HallTalkApi, field: 'status' | 'role') => {
    const v = view();
    const truth = field === 'status' ? v.myStatus! : v.myRole!;
    const opts = field === 'status' ? (['clean', 'infected'] as Status[]) : (['normal', 'carrier', 'healer'] as Role[]);
    const lock = sworn(npc);
    const pick = await choose<string | null>(t(`ob.cmd.tell_${field}`), lock ? `${t('ob.tellNote')}\n${t('ta.noLie')}` : t('ob.tellNote'), [
      ...opts.map((x) => ({ label: `${field === 'status' ? statusName(x as Status) : roleName(x as Role)}${x === truth ? t('ob.isTrue') : ''}`, value: x as string | null, kind: x === truth ? ('primary' as const) : undefined, disabled: lock && x !== truth })),
      { label: t('common.cancel'), value: null },
    ], { pauses: false, cancel: null });
    if (!pick) return;
    await ask(npc, { kind: 'tell', to: npc, claim: field === 'status' ? { status: pick as Status } : { role: pick as Role } }, api);
  };


  /** NPC から主人公への話に答える */
  const answerOffers = async (npc: NpcId, api: HallTalkApi) => {
    for (const o of toHero(npc)) deliver(o);
    for (const o of view().inbox.filter((x) => x.from === npc)) {
      if (!live()) return;
      const v = view();
      api.say(t(`ob.ask.${o.kind}`, { dest: o.area ? destName(o.area) : '', name: o.about ? nm(o.about) : '' }));
      const lock = sworn(npc);
      if (o.kind === 'askStatus' || o.kind === 'askRole') {
        const truth = o.kind === 'askStatus' ? v.myStatus! : v.myRole!;
        const opts = o.kind === 'askStatus' ? ['clean', 'infected'] : ['normal', 'carrier', 'healer'];
        const ans = await choose<string>(t('ob.answerTitle', { name: nm(npc) }), lock ? `${t('ob.answerNote')}\n${t('ta.noLie')}` : t('ob.answerNote'), [
          ...opts.map((x) => ({ label: `${o.kind === 'askStatus' ? statusName(x as Status) : roleName(x as Role)}${x === truth ? t('ob.isTrue') : ''}`, value: x, kind: x === truth ? ('primary' as const) : undefined, disabled: lock && x !== truth })),
          { label: t('ob.saySecret'), value: 'secret' },
        ], { pauses: false, cancel: 'secret' });
        if (!live()) return;
        submit({ t: 'reply', offer: o.id, reply: ans === 'secret' ? 'no' : 'yes', answer: ans as Status });
        api.say(obLine('heard'));
      } else if (o.kind === 'askDest') {
        const ans = await choose<string>(t('ob.answerTitle', { name: nm(npc) }), t('ob.answerNote'), [...AREAS.map((x) => ({ label: destName(x), value: x as string, kind: v.myReg?.k === 'area' && v.myReg.area === x ? ('primary' as const) : undefined })), { label: destName('safe'), value: 'safe' }, { label: t('ob.saySecret'), value: 'secret' }], { pauses: false, cancel: 'secret' });
        if (!live()) return;
        submit({ t: 'reply', offer: o.id, reply: ans === 'secret' ? 'no' : 'yes', answer: ans as Area });
        api.say(obLine('heard'));
      } else if (o.kind === 'showMe') {
        const r = await choose<'yes' | 'cond' | 'no'>(t('ob.showMeIn', { name: nm(npc) }), t('ob.showMeNote', { st: statusName(v.myStatus!) }), [
          { label: t('ob.showYes'), value: 'yes', kind: 'primary' }, { label: t('ob.showCond'), value: 'cond' }, { label: t('ob.showNo'), value: 'no' },
        ], { pauses: false, cancel: 'no' });
        if (!live()) return;
        submit({ t: 'reply', offer: o.id, reply: r });
        // 条件つき：NPC がその場で見せるか決める
        if (r === 'cond') settle();
        const x = st().offers.find((y) => y.id === o.id)!;
        api.say(r === 'cond' ? (x.condReply === 'yes' ? `${obLine('show_yes')}\n${t('ob.seen', { name: nm(npc), st: statusName(findLast(st().notes, (n) => n.owner === 'hero' && n.about === npc && n.src === 'seen')?.value as Status) })}` : obLine('cond_ng')) : obLine('heard'));
      } else if (o.kind === 'askThink') {
        // ［誰］をどう思う？：自分の見立てを言う（本当でも嘘でも、言わなくてもいい）
        const ans = await choose<string>(t('ob.answerTitle', { name: nm(npc) }), t('ob.thinkNote', { name: nm(o.about!) }), [
          { label: t('ob.think.infected'), value: 'infected' }, { label: t('ob.think.clean'), value: 'clean' }, { label: t('ob.think.unknown'), value: 'unknown' }, { label: t('ob.saySecret'), value: 'secret' },
        ], { pauses: false, cancel: 'secret' });
        if (!live()) return;
        submit({ t: 'reply', offer: o.id, reply: ans === 'secret' ? 'no' : 'yes', answer: ans === 'secret' ? 'secret' : (ans as Status | 'unknown') });
        api.say(obLine('heard'));
      } else if (o.kind === 'accuse') {
        // 届いた時点で記録済み（伝聞）
        api.say(t('ob.heardAccuse', { name: nm(npc), who: nm(o.about!) }));
      } else if (o.kind === 'show' || o.kind === 'tell') {
        // 届いた時点で記録済み
        api.say(o.kind === 'show' ? t('ob.seen', { name: nm(npc), st: statusName(findLast(st().notes, (n) => n.owner === 'hero' && n.about === npc && n.src === 'seen')?.value as Status) }) : t('ob.toldYou', { name: nm(npc) }));
      } else {
        const label = o.kind === 'askTreat' && v.myRole !== 'healer' ? t('ob.notHealerSay') : t('ob.accept');
        const yes = await choose(t('ob.answerTitle', { name: nm(npc) }), t('ob.notForced'), [{ label, value: o.kind === 'askTreat' && v.myRole !== 'healer' ? false : true, kind: 'primary' }, ...(o.kind === 'askTreat' && v.myRole !== 'healer' ? [] : [{ label: t('ob.decline'), value: false }])], { pauses: false, cancel: false });
        if (!live()) return;
        submit({ t: 'reply', offer: o.id, reply: yes ? 'yes' : 'no', answer: o.kind === 'askTreat' && !yes && v.myRole !== 'healer' ? 'notHealer' : undefined });
        api.say(obLine(yes ? 'thanks' : 'heard'));
      }
    }
  };

  /** 第三者の札（［誰］をどう思う？／［誰］は感染していると思う／［誰］を支援しないで）：穴あきの文で「誰」を選ぶ */
  const aboutCard = async (npc: NpcId, kind: 'askThink' | 'accuse' | 'isolate', api: HallTalkApi) => {
    const v = view();
    // 自分の記録（端末で見た・言われた・聞いた）が多い人、疑いのある人から先に
    const known = (q: CharId) => v.notes.filter((n) => n.about === q && n.field === 'status').length;
    const who = v.players.filter((q) => q !== 'hero' && q !== npc).sort((a, b) => known(b) - known(a));
    const r = await composeCard<'x'>({
      title: t(`ob.card.${kind}`), who, name: nm, manner: kind === 'isolate', send: t(kind === 'askThink' ? 'tc.sendAsk' : kind === 'accuse' ? 'tc.sendTell' : 'tc.sendDeal'),
      sentence: (x) => t(`ob.s.${kind}`, { name: x ? nm(x) : t('tc.someone') }),
      note: (x) => {
        if (!x) return null;
        const last = [...v.notes].reverse().find((n) => n.about === x && n.field === 'status');
        const mine = last ? t('ob.cardMine', { st: statusName(last.value as Status), src: t(`ob.src.${last.src}`) }) : t('ob.cardNone');
        return `${t(`ob.cardNote.${kind}`, { name: nm(x) })} ${mine}`;
      },
    });
    if (r?.who) await ask(npc, { kind, to: npc, about: r.who, ...(r.manner && r.manner !== 'equal' ? { manner: r.manner } : {}) }, api);
  };

  /** 頼む・組む の札（口調の 3 択つき。一緒に回収は施設も選ぶ） */
  const dealCard = async (npc: NpcId, kind: 'together' | 'askSupport' | 'askTreat' | 'rescueAsk', api: HallTalkApi) => {
    const r = await composeCard<Area>({
      title: t(`ob.cmd.${kind}`), name: nm, manner: true, send: t('tc.sendDeal'),
      ...(kind === 'together' ? { where: AREAS.map((a) => ({ value: a, label: destName(a), cls: 'tc-zone' })), whereLabel: t('ob.pickArea') } : {}),
      sentence: (_w, a) => t(`ob.ask.${kind}`, { dest: a ? destName(a) : t('tc.somewhere') }).replace(/^「|」$|^“|”$/g, ''),
    });
    if (!r) return;
    await ask(npc, { kind, to: npc, ...(r.where ? { area: r.where } : {}), ...(r.manner && r.manner !== 'equal' ? { manner: r.manner } : {}) }, api);
  };

  const talk = (npc: NpcId): HallCommand[] => {
    if (!live()) return [];
    const out: HallCommand[] = [];
    if (toHero(npc).length || view().inbox.some((o) => o.from === npc)) out.push({ label: t('ob.cmdAnswer'), icon: 'contract', run: (api) => answerOffers(npc, api) });
    // 全競技共通の 4 つの見出し（聞く／伝える／頼む・組む／約束。設計メモ 2026-12-01）
    const used = (k: ReqKind) => offersNow().some((o) => o.from === 'hero' && o.to === npc && o.kind === k && !o.about);
    const card = (head: TalkHead, kind: ReqKind | 'tell_status' | 'tell_role' | 'promises', run: (api: HallTalkApi) => Promise<unknown> | void): HallCommand =>
      ({ head, label: t(`ob.cmd.${kind}`), disabled: REQ_KINDS_SET.has(kind) && used(kind as ReqKind), run: async (api) => { await run(api); } });
    out.push(
      card('ask', 'askStatus', (api) => ask(npc, { kind: 'askStatus', to: npc }, api)),
      card('ask', 'askRole', (api) => ask(npc, { kind: 'askRole', to: npc }, api)),
      card('ask', 'askDest', (api) => ask(npc, { kind: 'askDest', to: npc }, api)),
      card('ask', 'askHealer', (api) => ask(npc, { kind: 'askHealer', to: npc }, api)),
      card('ask', 'askThink', (api) => aboutCard(npc, 'askThink', api)),
      card('tell', 'showMe', (api) => ask(npc, { kind: 'showMe', to: npc }, api)),
      card('tell', 'show', (api) => ask(npc, { kind: 'show', to: npc }, api).then((o) => { if (o) api.say(obLine('seen_ok')); })),
      card('tell', 'tell_status', (api) => tell(npc, api, 'status')),
      card('tell', 'tell_role', (api) => tell(npc, api, 'role')),
      card('tell', 'accuse', (api) => aboutCard(npc, 'accuse', api)),
      card('deal', 'together', (api) => dealCard(npc, 'together', api)),
      card('deal', 'askSupport', (api) => dealCard(npc, 'askSupport', api)),
      card('deal', 'offerSupport', (api) => ask(npc, { kind: 'offerSupport', to: npc }, api)),
      card('deal', 'askTreat', (api) => dealCard(npc, 'askTreat', api)),
      card('deal', 'isolate', (api) => aboutCard(npc, 'isolate', api)),
      card('promise', 'rescueAsk', (api) => dealCard(npc, 'rescueAsk', api)),
      card('promise', 'rescueOffer', (api) => ask(npc, { kind: 'rescueOffer', to: npc }, api)),
      card('promise', 'promises', () => openObInfo(() => view(), nm)),
    );
    return out;
  };

  /** 主人公が端末を受け取ったか（大会の日ごと。受付室の管理人から受け取る） */
  const hasDevice = () => !!s.flags[OB_DEVICE_FLAG(s.day)];
  const giveDevice = () => { s.flags[OB_DEVICE_FLAG(s.day)] = true; };
  /** 締切が近いのに受け取りに来なかった時は、管理人が端末を届けに来る（登録できないまま休みにならないように） */
  const DELIVER_LEFT_MS = 30_000;
  let delivering = false;

  const deskItems = () => {
    const v = view();
    if (!hasDevice()) return [{ id: 'device', label: t('ob.desk.device'), detail: t('ob.desk.deviceDetail'), cost: 0, free: true }];
    const have = s.actors.hero.pieces;
    const why = (b: string | null, cost: number) => (!live() ? t('ob.desk.closed') : b ? t(`ob.desk.no.${b}`) : have < cost ? t('desk.short', { n: have }) : undefined);
    const items = AREAS.map((a) => {
      const bought = !!alarmBought(st(), 'hero', round, a);
      const cost = bought ? 0 : OB_CONF.desk.alarm;
      return { id: `alarm:${a}`, label: t('ob.desk.alarm', { dest: destName(a) }) + (bought ? t('ob.desk.again') : ''), detail: t('ob.desk.alarmDetail', { n: round }), cost, disabled: bought ? undefined : why(deskBlock(st(), 'hero', 'alarm', a), cost) };
    });
    items.push({ id: 'guard', label: t('ob.desk.guard'), detail: t('ob.desk.guardDetail'), cost: OB_CONF.desk.guard, disabled: why(deskBlock(st(), 'hero', 'guard'), OB_CONF.desk.guard) });
    void v;
    return items;
  };

  return {
    title: () => `${t('ob.roundN', { n: st().round + 1, max: OB_ROUNDS })}　${t('ob.titlePts', { b: view().banked, p: view().pending })}`,
    timeText: (left) => { const sec = Math.max(0, Math.ceil(left / 1000)); return t('ob.untilClose', { m: Math.floor(sec / 60), s: String(sec % 60).padStart(2, '0') }); },
    screenLabel: t('ob.deviceBtn'),
    screenPrimary: true,
    quietStart: 15_000,
    quietGap: 12_000,
    pick: () => { const a = view().myReg; return { label: a ? t('ob.regChip', { act: actLabel(a, nm) }) : t('ob.regNone'), cls: a ? 'set' : 'none' }; },
    urge: (left) => {
      if (view().myReg || left > URGE_MS || left <= 0) return null;
      if (!urged) { urged = true; Sound.se('error'); }
      return t('ob.urge', { n: Math.ceil(left / 1000) });
    },
    readyText: t('ob.readyText'),
    readyGuard: async () => {
      if (view().myReg) return 'ok';
      const r = await choose<'screen' | 'rest' | 'cancel'>(t('ob.noRegTitle'), t('ob.noRegText'), [
        { label: t('ob.deviceBtn'), value: 'screen', kind: 'primary' },
        { label: t('ob.restReady'), value: 'rest' },
        { label: t('common.cancel'), value: 'cancel' },
      ], { pauses: false, cancel: 'cancel' });
      return r === 'rest' ? 'ok' : r;
    },
    notes: (queued = []) => {
      const lines: string[] = [];
      if (!hasDevice()) lines.push(t('ob.hall.getDevice'));
      if (came < MAX_APPROACH) for (const id of npcs) if (toHero(id).length && !queued.includes(id)) lines.push(t('ob.coming', { name: shortName(s, id) }));
      return lines;
    },
    move: (dt) => {
      if (!hasDevice() && !delivering && live() && leftMs() < DELIVER_LEFT_MS) {
        delivering = true;
        giveDevice();
        void receiveDevice(view(), t('ob.deviceBrought'));
      }
      move(dt);
    },
    approach,
    desk: {
      items: deskItems,
      buy: (id) => {
        if (id === 'device') { giveDevice(); return roleCard(view()); }
        if (!live()) return null;
        const [item, area] = id.split(':') as ['alarm' | 'guard', Area | undefined];
        const free = item === 'alarm' && area && alarmBought(st(), 'hero', round, area);
        if (!free) {
          const mv: ObMove = { t: 'desk', item, ...(area ? { area } : {}) };
          if (!OB.validate(st(), 'hero', mv)) return null;
          submit(mv);
        }
        const d = findLast(st().desk, (x) => x.who === 'hero' && x.item === item && x.round === round && (!area || x.area === area));
        if (!d || d.void) return null;
        if (item === 'guard') return h('div', null, h('b', null, t('ob.desk.guardOn')), h('div', { class: 'dim small' }, t('ob.desk.guardNote')));
        return h('div', null, h('b', null, t(d.answer ? 'ob.note.alarmYes' : 'ob.note.alarmNo', { n: round, dest: destName(area!) })), h('div', { class: 'dim small' }, t('ob.desk.alarmNote')));
      },
    },
    wants: (npc) => live() && (toHero(npc).length > 0 || view().inbox.some((o) => o.from === npc)),
    info: () => openObInfo(() => view(), nm),
    talk,
    opening: (npc, api) => answerOffers(npc, api),
    ready: () => submit({ t: 'ready' }),
    isReady: () => !!st().ready.hero,
    waitingFor: () => st().players.filter((p) => p !== 'hero' && !st().ready[p]).length,
  };
}

/** 条件に合う最後の要素 */
function findLast<T>(xs: T[], f: (x: T) => boolean): T | undefined { for (let i = xs.length - 1; i >= 0; i--) if (f(xs[i])) return xs[i]; return undefined; }

const REQ_KINDS_SET = new Set<string>(['askStatus', 'askRole', 'showMe', 'show', 'tell', 'askDest', 'together', 'askSupport', 'offerSupport', 'askTreat', 'askHealer', 'rescueAsk', 'rescueOffer']);
void face;
