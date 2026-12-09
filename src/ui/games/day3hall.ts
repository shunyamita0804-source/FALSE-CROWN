/**
 * DAY3 クラウン・マッチ試作 2 本の「会場の時間」（ui/hall.ts の競技ごとの部品。docs/day3_proto.md の相談事項 1〜5、2026-12-02 本人採用）。
 *
 * - 作戦会議（インサイトは 3 問ごと、シグナルは毎ラウンドの出題の前）：ホールを歩いて話し、「正解したら教え合う」約束を結ぶ。
 *   会議室へ誘うと、着いた人たちとまとめて約束できる。
 * - インサイトの回答の段階：ホールを歩ける。回答はスクリーン（端末）、補助ヒントは受付室の窓口で買う。
 * - シグナルの相談と回答：ホールで予想を聞く・伝える。回答は受付室の窓口で行う（ほかの人には見えない）。
 * - NPC は会場を歩き、仲間と話し、主人公に伝える予想や約束の申し出があれば歩いてきて話しかける。
 * 会話の中の答え・予想は、聞いた時に分かる（届くのが次の段階なのは、端末から送る「伝える」だけ）。
 */
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import { buildCtx } from '../../core/runner';
import { rel, rngOf, shortName } from '../../core/state';
import type { MatchSlot } from '../../core/types';
import { NPC_BY_ID, type CharId, type NpcId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { CI_CONF, ciQuestion, pactsOf, type CiMove, type CiState } from '../../matches/insight';
import { catOf, csGuess, csPactsOf, type CsMove, type CsState } from '../../matches/signal';
import { isTrueAlly } from '../../core/friendship';
import { isMeetingRoom, MEETING_MAPS, walkOutOfMeeting, walkToMeeting } from '../../world/meeting';
import { dirTo, moveActor, setPathTo, speedOf } from '../../world/sim';
import { choose, h, toast } from '../dom';
import type { DeskHooks } from '../desk';
import { nearHero, type HallCommand, type HallHooks, type HallTalkApi } from '../hall';
import type { MatchUi } from '../matchui';

type Kind = 'ci' | 'cs';
interface Msg { from: NpcId; key: string; text: string; kind: 'tip' | 'pact' }

/** NPC が主人公の頼みに本当のことを言うか（真同盟は必ず。約束の相手・信頼の高い相手ほど） */
function honest(s: ReturnType<typeof gs>, npc: NpcId, pact: boolean): 'true' | 'lie' | 'refuse' {
  if (isTrueAlly(s, npc)) return 'true';
  const r = rel(s, npc, 'hero');
  const ps = NPC_BY_ID[npc].personality;
  const trust = r.trust + (pact ? 25 : 0);
  const x = rngOf(s).next();
  if (trust >= 60 && x < 0.55 + ps.loyalty / 250) return 'true';
  if (ps.morality < 45 && x < 0.5) return 'lie';
  return trust >= 45 ? 'true' : 'refuse';
}
const gs = () => G.state!;

/** 約束の申し出を受けるか（主人公への信頼・好意しだい。真同盟は必ず） */
function acceptsPact(npc: NpcId): boolean {
  const s = gs();
  if (isTrueAlly(s, npc)) return true;
  const r = rel(s, npc, 'hero');
  return r.trust + r.like / 4 + (rngOf(s).next() - 0.5) * 20 >= 45;
}

function day3Hall(kind: Kind, slot: MatchSlot, ui: MatchUi): HallHooks {
  const s = gs();
  const eng = ui.engine;
  const ci = () => slot.state as CiState;
  const cs = () => slot.state as CsState;
  const phase = () => (slot.state as { phase: string }).phase;
  const meet = () => phase() === 'meet';
  const npcs = slot.players.filter((p): p is NpcId => p !== 'hero' && !!s.actors[p]?.alive);
  const submit = (m: CiMove | CsMove) => ui.submit(m);
  const pacts = (p: CharId) => (kind === 'ci' ? pactsOf(ci(), p) : csPactsOf(cs(), p));
  const setter = () => (kind === 'cs' ? cs().setters[cs().round - 1] : null);
  const stageKey = () => (kind === 'ci' ? `${ci().qi}:${ci().stage}:${phase()}` : `${cs().round}:${phase()}`);

  /** 主人公に話したこと（同じ話を二度しない） */
  const spoken = new Set<string>();
  /** 主人公に持ちかける話：前の段階までに主人公あてに送った予想（インサイト）／今回の予想（シグナル）、作戦会議での約束の申し出 */
  const msgs = (): Msg[] => {
    const out: Msg[] = [];
    if (kind === 'ci') {
      const st = ci();
      for (const x of st.tips) if (x.to === 'hero' && x.q === st.qi && x.stage < st.stage && phase() === 'answer' && x.from !== 'hero') out.push({ from: x.from as NpcId, key: `tip:${x.q}:${x.stage}:${x.from}`, text: t('d3.tipSay', { text: x.text }), kind: 'tip' });
    } else {
      const st = cs();
      const opt = (id: string) => catOf(st.lang, st.topics[st.round - 1]).topics.find((o) => o.id === id)?.name ?? id;
      for (const x of st.tips) if (x.to === 'hero' && x.round === st.round && phase() === 'talk') out.push({ from: x.from as NpcId, key: `tip:${x.round}:${x.from}`, text: t('d3.csTipSay', { topic: opt(x.topic) }), kind: 'tip' });
    }
    if (meet()) for (const id of npcs) if (!pacts('hero').includes(id) && (isTrueAlly(s, id) || rel(s, id, 'hero').trust >= 60)) out.push({ from: id, key: `pact:${stageKey()}:${id}`, text: t('d3.pactAsk'), kind: 'pact' });
    return out.filter((m) => !spoken.has(m.key));
  };
  const toHero = (id: NpcId) => msgs().filter((m) => m.from === id);

  // ---------- 会議室 ----------
  let room: { id: string; members: NpcId[] } | null = null;

  // ---------- NPC の動き ----------
  const hashOf = (id: string) => { let x = 7; for (const c of `${id}|${stageKey()}`) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x; };
  const chat = new Map<string, NpcId | null>();
  const goals = new Map<NpcId, { x: number; y: number }>();
  const releaseDone = () => {
    if (!ui.release) return;
    const el = ui.elapsed();
    const wait = new Set(eng.waiting?.(slot.state) ?? []);
    for (const id of npcs) {
      if (!wait.has(id) || (s.actors[id].busyUntil ?? 0) > s.simTime) continue;
      const min = (meet() ? 10_000 : 6_000) + (hashOf(id) % 11) * 1000;
      if (el < min) continue;
      if (el < min + 10_000 && toHero(id).length) continue;
      if (room?.members.includes(id) && el < min + 10_000) continue;
      ui.release(id);
      if (!eng.stage(slot.state).hall) return;
    }
  };
  const walkTo = (id: NpcId, goal: { x: number; y: number }, faceAt: { x: number; y: number }, dt: number) => {
    const a = s.actors[id];
    const prev = goals.get(id);
    const at = a.pos.x === goal.x && a.pos.y === goal.y;
    if (!at && !a.step && (!a.path.length || !prev || Math.abs(prev.x - goal.x) + Math.abs(prev.y - goal.y) > 1)) {
      if (setPathTo(s, a, goal.x, goal.y)) goals.set(id, goal);
      else setPathTo(s, a, faceAt.x, faceAt.y + (a.pos.y <= faceAt.y ? -1 : 1));
    }
    if (at && !a.step) a.pos.dir = dirTo(a.pos.x, a.pos.y, faceAt.x, faceAt.y);
    moveActor(s, a, dt, speedOf(id));
  };
  const move = (dt: number) => {
    releaseDone();
    if (room && !meet()) room = null;
    const hero = s.actors.hero.pos;
    for (const id of npcs) {
      const a = s.actors[id];
      if (room?.members.includes(id)) { if ((a.busyUntil ?? 0) <= s.simTime) walkToMeeting(s, a, room.id, dt); continue; }
      if (isMeetingRoom(a.pos.room)) { walkOutOfMeeting(s, a, dt); continue; }
      if (a.pos.room !== 'main_arena') { moveActor(s, a, dt, speedOf(id)); continue; }
      if ((a.busyUntil ?? 0) > s.simTime) { if (a.step) moveActor(s, a, dt, speedOf(id)); continue; }
      if (toHero(id).length && hero.room === 'main_arena') { walkTo(id, { x: hero.x + (a.pos.x <= hero.x ? -1 : 1), y: hero.y }, hero, dt); continue; }
      // 用の無い人は、約束の相手や誰かの所へ話しに行く（段階ごとに 1 回。誰と話すかは見える）
      const key = `${stageKey()}:${id}`;
      if (!chat.has(key)) {
        const pal = pacts(id).filter((x): x is NpcId => x !== 'hero' && npcs.includes(x as NpcId));
        const others = npcs.filter((x) => x !== id);
        chat.set(key, pal.length ? pal[hashOf(id) % pal.length] : others.length && hashOf(id) % 3 !== 0 ? others[hashOf(id) % others.length] : null);
      }
      const to = chat.get(key);
      if (to && s.actors[to].pos.room === a.pos.room) {
        const b = s.actors[to].pos;
        if (Math.abs(a.pos.x - b.x) + Math.abs(a.pos.y - b.y) <= 1) {
          chat.set(key, null);
          a.busyUntil = s.simTime + 2500;
          a.pos.dir = dirTo(a.pos.x, a.pos.y, b.x, b.y);
          continue;
        }
        walkTo(id, { x: b.x + (a.pos.x <= b.x ? -1 : 1), y: b.y }, b, dt);
        continue;
      }
      moveActor(s, a, dt, speedOf(id));
    }
  };
  const approach = (exclude: NpcId[] = []): NpcId | null => {
    for (const id of npcs) if (!exclude.includes(id) && toHero(id).length && (s.actors[id].busyUntil ?? 0) <= s.simTime && nearHero(id, 2)) return id;
    return null;
  };

  // ---------- 会話 ----------
  const offerPact = async (npc: NpcId, api: HallTalkApi, fromNpc: boolean) => {
    if (fromNpc) {
      const yes = await choose(t('d3.pactTitle', { name: shortName(s, npc) }), t('d3.pactAskText'), [{ label: t('d3.pactYes'), value: true, kind: 'primary' }, { label: t('d3.pactNo'), value: false }], { pauses: false, cancel: false });
      if (!meet()) return;
      if (yes) { submit({ t: 'pact', with: [npc] }); Sound.se('confirm'); api.say(t('d3.pactDone')); } else api.say(t('d3.pactRefused'));
      return;
    }
    if (acceptsPact(npc)) { submit({ t: 'pact', with: [npc] }); Sound.se('confirm'); api.say(t('d3.pactYesLine')); } else api.say(t('d3.pactNoLine'));
  };
  const opening = async (npc: NpcId, api: HallTalkApi) => {
    for (const m of toHero(npc)) {
      spoken.add(m.key);
      if (m.kind === 'tip') { api.say(m.text); continue; }
      api.say(m.text);
      await offerPact(npc, api, true);
    }
  };
  /** インサイト：その人が今いちばんの答え（本人の回答の記録から。正解していれば正解） */
  const ciBelief = (npc: NpcId): { text: string | null; solved: boolean } => {
    const st = ci();
    const tries = st.tries.filter((x) => x.who === npc && x.q === st.qi);
    const ok = tries.find((x) => x.ok);
    return ok ? { text: ok.text, solved: true } : { text: tries[tries.length - 1]?.text ?? null, solved: false };
  };
  const talk = (npc: NpcId): HallCommand[] => {
    const out: HallCommand[] = [];
    const pal = pacts('hero').includes(npc);
    if (meet()) {
      out.push({ label: pal ? t('d3.pactAlready') : t('d3.pactCmd'), head: 'promise', disabled: pal, hint: pal ? t('d3.pactAlreadyHint') : t('d3.pactHint'), run: (api) => offerPact(npc, api, false) });
      const letter = Object.keys(MEETING_MAPS)[0];
      out.push({
        label: t('d3.roomCmd'), head: 'deal', hint: t('d3.roomHint'), disabled: !!room?.members.includes(npc),
        run: (api) => {
          if (!acceptsPact(npc)) { api.say(t('d3.roomNo')); return; }
          room ??= { id: letter, members: [] };
          room.members.push(npc);
          api.say(t('d3.roomYes'));
        },
      });
      return out;
    }
    if (kind === 'ci' && phase() === 'answer') {
      out.push({
        label: t('d3.askCmd'), head: 'ask', run: (api) => {
          const b = ciBelief(npc);
          const how = honest(s, npc, pal);
          const q = ciQuestion(ci().lang, ci().qs[ci().qi]);
          if (how === 'refuse') { api.say(t('d3.refuse')); return; }
          if (how === 'lie') { api.say(t('d3.ciSaysSure', { text: q.decoys[(ci().qi + npc.length) % q.decoys.length] })); return; }
          if (b.solved) api.say(t('d3.ciSaysSure', { text: b.text ?? '' }));
          else if (b.text) api.say(t('d3.ciSaysMaybe', { text: b.text }));
          else api.say(t('d3.ciSaysNone'));
        },
      });
      const told = ci().tips.some((x) => x.from === 'hero' && x.q === ci().qi && x.stage === ci().stage);
      out.push({
        label: t('d3.tellCmd'), head: 'tell', disabled: told, hint: told ? t('d3.toldHint') : t('d3.tellHint'), run: async (api) => {
          const st = ci();
          const q = ciQuestion(st.lang, st.qs[st.qi]);
          const mine = st.tries.filter((x) => x.who === 'hero' && x.q === st.qi).map((x) => x.text);
          const cand = [...new Set([...mine.reverse(), ...q.decoys])].slice(0, 5);
          const pick = await choose<string | null>(t('d3.tellTitle', { name: shortName(s, npc) }), t('d3.tellText'), [...cand.map((x) => ({ label: x, value: x as string | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
          if (!pick || phase() !== 'answer') return;
          submit({ t: 'tell', to: npc, text: pick });
          api.say(t('d3.tellThanks'));
        },
      });
    }
    if (kind === 'cs' && phase() === 'talk') {
      const st = cs();
      const amSetter = setter() === 'hero';
      const isSetter = setter() === npc;
      const opts = catOf(st.lang, st.topics[st.round - 1]).topics;
      out.push({
        label: t('d3.csAskCmd'), head: 'ask', disabled: amSetter || isSetter, hint: amSetter ? t('d3.setterQuiet') : isSetter ? t('d3.setterNpc') : undefined, run: (api) => {
          const how = honest(s, npc, pal);
          if (how === 'refuse') { api.say(t('d3.refuse')); return; }
          const g = csGuess(st, npc, buildCtx(s, npc, 'crown_signal', rngOf(s)));
          const pick = how === 'lie' ? opts.find((o) => o.id !== g)! : opts.find((o) => o.id === g)!;
          api.say(t('d3.csSays', { topic: pick.name }));
        },
      });
      out.push({
        label: t('d3.csTellCmd'), head: 'tell', disabled: amSetter || isSetter || !!st.talked.hero, hint: st.talked.hero ? t('d3.csToldHint') : undefined, run: async (api) => {
          const pick = await choose<string | null>(t('d3.tellTitle', { name: shortName(s, npc) }), t('d3.csTellText'), [...opts.map((o) => ({ label: o.name, value: o.id as string | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
          if (!pick || phase() !== 'talk') return;
          submit({ t: 'tell', to: npc, topic: pick });
          api.say(t('d3.tellThanks'));
        },
      });
    }
    return out;
  };

  /** 会議室：着いた人たちと、まとめて「教え合う」約束をする */
  const openRoom = async (roomId: string) => {
    if (!room || room.id !== roomId || !meet()) { toast(t('d3.roomEmpty'), 'info', 2400); return; }
    const here = room.members.filter((m) => s.actors[m].pos.room === MEETING_MAPS[roomId]);
    const coming = room.members.filter((m) => !here.includes(m));
    const text = h('div', null, here.length ? t('d3.roomHere', { names: here.map((x) => shortName(s, x)).join(t('eng.listSep')) }) : t('d3.roomWait'), coming.length ? h('div', { class: 'dim small' }, t('strat.coming', { names: coming.map((x) => shortName(s, x)).join(t('eng.listSep')) })) : null);
    const ok = await choose(t('d3.roomTitle'), text, [{ label: t('d3.roomPact'), value: true, kind: 'primary', disabled: !here.length }, { label: t('common.close'), value: false }], { pauses: false, cancel: false });
    if (!ok || !meet()) return;
    const yes = here.filter((m) => pacts('hero').includes(m) || acceptsPact(m));
    const fresh = yes.filter((m) => !pacts('hero').includes(m));
    if (fresh.length) submit({ t: 'pact', with: fresh });
    // 部屋にいる NPC どうしも約束する（同じ部屋で決めた）
    for (const a of here) { const others = here.filter((b) => b !== a && !pacts(a).includes(b)); if (others.length && eng.validate(slot.state, a, { t: 'pact', with: others })) eng.submit(slot.state, a, { t: 'pact', with: others }); }
    Sound.se('confirm');
    toast(yes.length ? t('d3.roomPacted', { names: yes.map((x) => shortName(s, x)).join(t('eng.listSep')) }) : t('d3.roomNobody'), 'info', 3200);
  };

  // ---------- 受付室の窓口 ----------
  const desk: DeskHooks = kind === 'ci' ? {
    items: () => {
      const st = ci();
      const used = st.buys.filter((b) => b.who === 'hero' && !b.void).length;
      const why = phase() !== 'answer' ? t('d3.deskNotNow') : st.solved[st.qi]?.hero !== undefined ? t('d3.deskSolved') : st.buys.some((b) => b.who === 'hero' && b.q === st.qi) ? t('d3.deskBought') : used >= CI_CONF.purchase.matchLimit ? t('d3.deskLimit') : undefined;
      return [{ id: 'hint', label: t('d3.deskHint'), detail: t('d3.deskHintDetail', { left: CI_CONF.purchase.matchLimit - used }), cost: CI_CONF.purchase.cost, disabled: why }];
    },
    buy: () => {
      if (!eng.validate(slot.state, 'hero', { t: 'buy' })) return null;
      submit({ t: 'buy' });
      const st = ci();
      const b = st.buys.find((x) => x.who === 'hero' && x.q === st.qi);
      return b && !b.void ? h('div', null, ciQuestion(st.lang, st.qs[st.qi]).extra) : null;
    },
  } : {
    items: () => {
      const st = cs();
      const why = phase() !== 'talk' ? t('d3.deskNotNow') : setter() === 'hero' ? t('d3.setterQuiet') : st.answers.hero !== undefined ? t('d3.deskAnswered') : undefined;
      return catOf(st.lang, st.topics[st.round - 1]).topics.map((o) => ({ id: o.id, label: t('d3.deskAnswer', { topic: o.name }), detail: t('d3.deskAnswerDetail'), cost: 0, free: true, disabled: why }));
    },
    buy: (id) => {
      if (!eng.validate(slot.state, 'hero', { t: 'answer', topic: id })) return null;
      submit({ t: 'answer', topic: id });
      return t('d3.deskAnswered2', { topic: catOf(cs().lang, cs().topics[cs().round - 1]).topics.find((o) => o.id === id)?.name ?? '' });
    },
  };

  return {
    title: () => eng.stage(slot.state).label,
    screenLabel: t(kind === 'ci' ? 'd3.screenCi' : 'd3.screenCs'),
    quietStart: 4000,
    quietGap: 6000,
    notes: (queued = []) => {
      const lines: string[] = [];
      for (const id of npcs) if (toHero(id).length && !queued.includes(id)) lines.push(t('d3.coming', { name: shortName(s, id) }));
      if (room && meet()) lines.push(t('d3.noteRoom', { names: room.members.map((m) => shortName(s, m)).join(t('eng.listSep')) }));
      const pal = pacts('hero');
      if (pal.length) lines.push(t('d3.notePacts', { names: pal.map((m) => shortName(s, m)).join(t('eng.listSep')) }));
      lines.push(t(meet() ? 'd3.leadMeet' : kind === 'ci' ? 'd3.leadCi' : setter() === 'hero' ? 'd3.leadCsSetter' : 'd3.leadCs'));
      return lines.slice(0, 3);
    },
    move,
    approach,
    wants: (npc) => toHero(npc).length > 0,
    talk,
    opening,
    room: openRoom,
    canEnterRoom: () => meet(),
    leaveRoom: () => {},
    desk,
    ready: () => submit({ t: 'ready' }),
    isReady: () => !!(slot.state as { ready: Record<string, boolean> }).ready.hero,
    unready: () => submit({ t: 'unready' }),
    waitingFor: () => slot.players.filter((p) => p !== 'hero' && !(slot.state as { ready: Record<string, boolean> }).ready[p]).length,
  };
}

export const ciHall = (slot: MatchSlot, ui: MatchUi) => day3Hall('ci', slot, ui);
export const csHall = (slot: MatchSlot, ui: MatchUi) => day3Hall('cs', slot, ui);
