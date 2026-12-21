/**
 * ワード・ファントム（docs/wp.md）の会場の時間。1 問ごとに「出題」と「回答」の 2 段を、同じ会場の時間で続けて行う。
 *
 * - 出題：出題者は受付室の受付係に話し、裏向きの 20 枚から 1 枚を引いてお題を見る → 18 枚から 2 枚を選ぶ → 自分の演台へ歩いて戻り「公開する」。
 *   NPC の出題者も受付へ歩き、受付台の前で選んで、演台へ戻ってから公開する（中身は誰にも見えない）。
 * - 回答：回答者は自分の演台で「回答する」（自由入力。確定したら直せない）。「席を外す」で離れれば、誰とでも相談できる。
 *   出題者にも聞けるが、出題者は答えを言わない（嘘・誘導は可。主人公が出題者の時、答えそのものは言えない）。
 * - 2 つ目の回答枠：受付でメダル 1 枚（仮の決め 12-21：受付へ歩く。窓口だけでメダルを使う決まりに合わせた）。
 * - NPC は自分の view だけで考える（matches/wp.ts の wpCandidates・wpAdvice・wpIssuerReply）。主人公だけを狙う・助ける分岐は無い。
 */
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import { buildCtx } from '../../core/runner';
import { rngOf, shortName } from '../../core/state';
import type { MatchSlot } from '../../core/types';
import type { CharId, NpcId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { tn } from '../../npc/speech';
import { WP, WP_CONF, wpAdvice, wpCanAskIssuer, wpCur, wpIssuerReply, wpLeaks, wpLockMs, wpMarkAskedIssuer, wpNpcAnswer, wpSameAnswer, wpSolverPoints, wpIssuerPoints, wpTell, wpWantsTicket, type WpMove, type WpState, type WpView } from '../../matches/wp';
import { wpAtStand, wpStandOf } from '../../matches/wp_podium';
import { RECEPTION, SERVICE_TILE } from '../../world/reception';
import { dirTo, moveActor, setPathTo, setRouteTo, speedOf } from '../../world/sim';
import { openDesk } from '../desk';
import { choose, confirmDialog, h, toast, topLayer, typeText } from '../dom';
import { nearHero, type HallCommand, type HallHooks, type HallTalkApi } from '../hall';
import type { MatchUi } from '../matchui';
import { setScreenProvider } from '../worldscreen';
import { wpBoard, wpIssuerScreen, wpWall } from './wp';

const A = WP_CONF.approved, P = WP_CONF.provisional;
const HALL = 'main_arena';
/** NPC が主人公へ相談しに来るのは、1 問にこの人数まで */
const MAX_APPROACH = 2;
/** 受付台の前で選ぶ・買う時間（NPC） */
const DESK_MS = 2200;

type Mode =
  | { k: 'stay' }
  | { k: 'consult'; to: CharId; since: number }
  | { k: 'desk'; why: 'issue' | 'ticket'; ph: 'go' | 'at' | 'back' };

export function wpHall(slot: MatchSlot, ui: MatchUi): HallHooks {
  const s = G.state!;
  const st = () => slot.state as WpState;
  const q0 = st().q;
  const view = (p: CharId = 'hero') => WP.view(st(), p) as WpView;
  const live = () => st().q === q0 && (st().phase === 'issue' || st().phase === 'answer');
  const answering = () => st().q === q0 && st().phase === 'answer';
  const npcs = slot.players.filter((p): p is NpcId => p !== 'hero' && !!s.actors[p]?.alive);
  const ctxOf = (p: CharId) => buildCtx(s, p, 'wp', rngOf(s));
  const issuer = () => wpCur(st())?.issuer;
  const heroIssuer = () => issuer() === 'hero';
  const nm = (p: CharId) => shortName(s, p);
  const inHall = (p: CharId) => s.actors[p]?.pos.room === HALL;
  const hashOf = (id: string) => { let x = q0 * 131 + 7; for (const c of id) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x; };
  const elapsed = () => ui.elapsed();
  const total = () => WP.stage(st()).time ?? 60_000;
  const leftMs = () => Math.max(0, total() - elapsed());
  const npcMove = (p: NpcId, m: WpMove) => !!ui.npc?.(p, m);
  const stand = (p: CharId) => wpStandOf(st().order, p);
  const atStand = (p: CharId) => !!s.actors[p] && wpAtStand(st().order, p, s.actors[p].pos);
  const locked = (p: CharId) => !!wpCur(st())?.answers[p];

  const mode = new Map<NpcId, Mode>();
  const modeOf = (id: NpcId): Mode => mode.get(id) ?? { k: 'stay' };
  /** 回答の段の予定（確定する時刻・相談に行く時刻と相手・枠を買うか考える時刻） */
  const plan = new Map<NpcId, { lockAt: number; consultAt: number; to: CharId | null; ticketAt: number; ticketDone: boolean; consulted: boolean }>();
  /** 主人公へ相談に来て、話したそうにしている人 */
  const wantHero = new Set<NpcId>();
  let came = 0;
  /** 主人公が相談した相手（1 問に 1 回ずつ） */
  const heroAsked = new Set<CharId>();
  const heroTold = new Set<CharId>();
  const news: string[] = [];
  let stageSeen = '';
  /** 主人公が受付へ向かっている（着いたら出題の画面を開く） */
  let heroToDesk = false;

  const bubble = (id: CharId, text: string, ms = 2400) => { const a = s.actors[id]; if (a) a.bubble = { text, until: s.simTime + ms }; };

  // ---------- 歩く ----------
  const goals = new Map<NpcId, { x: number; y: number }>();
  const walkNear = (id: NpcId, b: { x: number; y: number }) => {
    const a = s.actors[id];
    const goal = { x: b.x + (a.pos.x <= b.x ? -1 : 1), y: b.y };
    const prev = goals.get(id);
    if (a.step || (a.path.length && prev && Math.abs(prev.x - goal.x) + Math.abs(prev.y - goal.y) <= 1)) return;
    if (setPathTo(s, a, goal.x, goal.y)) goals.set(id, goal);
    else if (setPathTo(s, a, b.x, b.y + (a.pos.y <= b.y ? -1 : 1))) goals.set(id, { x: b.x, y: b.y });
  };
  /** 自分の演台へ戻る（着いたら輪の内を向く） */
  const toStand = (id: NpcId) => {
    const a = s.actors[id];
    const sp = stand(id);
    if (!sp || a.step || a.path.length || a.route.length) return;
    if (a.pos.room !== HALL) { setRouteTo(s, a, HALL, sp); return; }
    if (a.pos.x === sp.x && a.pos.y === sp.y) { a.pos.dir = sp.dir; return; }
    setPathTo(s, a, sp.x, sp.y);
  };
  const deskSpot = (id: NpcId) => ({ x: SERVICE_TILE.x + (hashOf(id) % 2 ? 1 : -1), y: SERVICE_TILE.y + 1 });

  // ---------- 受付への行き帰り（出題・2 つ目の枠） ----------
  const deskTrip = (id: NpcId, why: 'issue' | 'ticket') => {
    const a = s.actors[id];
    a.path = [];
    a.goal = { kind: 'goto', room: RECEPTION, note: 'wpDesk', until: s.simTime + 180_000 };
    if (!setRouteTo(s, a, RECEPTION, deskSpot(id))) { a.goal = undefined; return false; }
    mode.set(id, { k: 'desk', why, ph: 'go' });
    if (why === 'ticket' && inHall('hero')) news.push(t('wp.note.ticket', { name: nm(id) }));
    return true;
  };
  const deskMove = (id: NpcId, m: Extract<Mode, { k: 'desk' }>) => {
    const a = s.actors[id];
    const idle = !a.step && !a.path.length && !a.route.length;
    if (m.ph === 'go') {
      if (a.pos.room === RECEPTION && idle) {
        const sp = deskSpot(id);
        if (a.pos.x !== sp.x || a.pos.y !== sp.y) { if (!setPathTo(s, a, sp.x, sp.y)) m.ph = 'at'; }
        else m.ph = 'at';
        if (m.ph === 'at') { a.pos.dir = 'up'; a.busyUntil = s.simTime + DESK_MS; }
      } else if (idle && a.pos.room !== RECEPTION && !setRouteTo(s, a, RECEPTION, deskSpot(id))) m.ph = 'at';
    } else if (m.ph === 'at') {
      if ((a.busyUntil ?? 0) > s.simTime) return;
      // 受付台の前で選ぶ・買う（何を選んだかは見えない）
      if (m.why === 'issue') {
        for (let k = 0; k < 2; k++) {
          const v = view(id);
          if (v.phase !== 'issue' || v.secret?.hints) break;
          const mv = WP.ai(v, ctxOf(id));
          if (mv.t !== 'card' && mv.t !== 'hints') break;
          if (!npcMove(id, mv)) npcMove(id, WP.defaultMove(st(), id));
        }
        if (inHall('hero')) news.push(t('wp.note.npcBack', { name: nm(id) }));
      } else if (answering() && !locked(id)) npcMove(id, { t: 'ticket' });
      m.ph = 'back';
      a.goal = undefined;
      const sp = stand(id);
      if (sp) setRouteTo(s, a, HALL, sp);
    } else if (idle) {
      if (a.pos.room !== HALL) { const sp = stand(id); if (!sp || !setRouteTo(s, a, HALL, sp)) mode.set(id, { k: 'stay' }); }
      else {
        const sp = stand(id);
        if (sp && (a.pos.x !== sp.x || a.pos.y !== sp.y)) { if (!setPathTo(s, a, sp.x, sp.y)) mode.set(id, { k: 'stay' }); }
        else {
          mode.set(id, { k: 'stay' });
          if (sp) a.pos.dir = sp.dir;
          // 出題者は演台へ戻ってから公開する
          if (m.why === 'issue' && st().phase === 'issue' && view(id).secret?.hints) { npcMove(id, { t: 'present' }); bubble(id, tn('wp.say.present', id)); }
        }
      }
    }
  };

  // ---------- 回答の段の予定 ----------
  const planAnswers = () => {
    plan.clear();
    wantHero.clear();
    came = 0;
    const iss = issuer();
    for (const id of npcs) {
      if (id === iss) continue;
      const v = view(id);
      const c = ctxOf(id);
      const hx = hashOf(id);
      let lockAt = wpLockMs(v, c);
      let consultAt = Number.POSITIVE_INFINITY;
      let to: CharId | null = null;
      // 相談に行く人（人ごとに決まる。人づきあいの良い人ほど行く）
      const p = c.personality;
      const go = (hx % 100) < 45 + ((p.initiative ?? 50) - 50) * 0.4 + ((p.warmth ?? 50) - 50) * 0.2;
      if (go) {
        consultAt = 5000 + (hx % 17) * 1000;
        const pool = st().players.filter((x) => x !== id);
        const w = pool.map((x) => {
          const f = c.friendship?.(x) ?? 40;
          const base = Math.max(5, f + 20 + (c.relation(x).like ?? 0) * 2 - (c.relation(x).hostility ?? 0) * 2);
          return x === iss ? base * 0.45 : base;
        });
        const sum = w.reduce((a, b) => a + b, 0);
        let r = ((hx >>> 8) % 1000) / 1000 * sum;
        for (let i = 0; i < pool.length; i++) { r -= w[i]; if (r <= 0) { to = pool[i]; break; } }
        to ??= pool[0] ?? null;
        lockAt = Math.max(lockAt, consultAt + 14_000);
      }
      plan.set(id, { lockAt: Math.min(lockAt, A.answerSec * 1000 - 6000), consultAt, to, ticketAt: (go ? consultAt + 9000 : 12_000) + (hx % 5) * 1000, ticketDone: false, consulted: false });
    }
  };

  /** NPC どうしの相談（話の中身は主人公には聞こえない） */
  const consult = (id: NpcId, to: NpcId) => {
    const iss = issuer();
    bubble(id, tn('wp.say.ask', id));
    if (to === iss) {
      if (wpCanAskIssuer(st(), id)) {
        wpMarkAskedIssuer(st(), id);
        const r = wpIssuerReply(view(to), ctxOf(to), id);
        if (r.kind === 'lie' && r.word) wpTell(st(), to, id, r.word, 'issuer');
        bubble(to, r.kind === 'lie' ? t('wp.say.whisper') : tn('wp.say.issuerDodge', to));
      } else bubble(to, tn('wp.say.issuerDodge', to));
    } else {
      // 答えを教え合う（どちらも、相手を見て本命・ぼかし・はぐらかし・別の言葉を選ぶ）
      for (const [x, y] of [[to, id], [id, to]] as [NpcId, NpcId][]) {
        const r = wpAdvice(view(x), ctxOf(x), y);
        if ((r.kind === 'full' || r.kind === 'lie' || r.kind === 'hedge') && r.word) wpTell(st(), x, y, r.word, r.kind === 'lie' ? 'other' : 'mine');
      }
      bubble(to, t('wp.say.whisper'));
    }
    s.actors[id].busyUntil = s.simTime + 2600;
    s.actors[to].busyUntil = s.simTime + 2600;
  };

  const lockNpc = (id: NpcId) => {
    if (!answering() || locked(id)) return;
    const a = wpNpcAnswer(view(id), ctxOf(id));
    if (!npcMove(id, { t: 'answer', ...a }) && !npcMove(id, { t: 'answer', texts: a.texts.slice(0, 1), medal: false })) npcMove(id, { t: 'answer', texts: [], medal: false });
    if (locked(id)) news.push(t('wp.note.locked', { name: nm(id) }));
  };

  const npcAnswerMove = (id: NpcId, dt: number) => {
    const a = s.actors[id];
    const pl = plan.get(id);
    const el = elapsed();
    const m = modeOf(id);
    if (!pl || locked(id)) {
      if (m.k === 'consult') mode.set(id, { k: 'stay' });
      if (!wantHero.has(id)) toStand(id);
      moveActor(s, a, dt, speedOf(id));
      return;
    }
    if (m.k === 'consult') {
      const to = m.to;
      const b = s.actors[to]?.pos;
      const give = () => { pl.consulted = true; wantHero.delete(id); mode.set(id, { k: 'stay' }); };
      if (!b || !inHall(to) || !inHall(id) || el - m.since > 25_000 || (to !== 'hero' && modeOf(to as NpcId).k === 'desk')) give();
      else {
        const d = Math.abs(a.pos.x - b.x) + Math.abs(a.pos.y - b.y);
        if (to === 'hero') {
          // 主人公には、2 マスまで来て「話したそう」で待つ（話はその会話で）
          if (d <= 2) { if (!a.step) { a.path = []; a.pos.dir = dirTo(a.pos.x, a.pos.y, b.x, b.y); } if (!wantHero.has(id) && !pl.consulted) { wantHero.add(id); came++; } }
          else if (!wantHero.has(id)) walkNear(id, b);
          if (pl.consulted) give();
        } else if (d <= 1 && !a.step) {
          a.path = [];
          a.pos.dir = dirTo(a.pos.x, a.pos.y, b.x, b.y);
          consult(id, to as NpcId);
          give();
        } else walkNear(id, b);
      }
    } else {
      if (!pl.consulted && pl.to && el >= pl.consultAt) {
        const heroOk = pl.to !== 'hero' || (came < MAX_APPROACH && inHall('hero'));
        if (heroOk) mode.set(id, { k: 'consult', to: pl.to, since: el });
        else pl.consulted = true;
      } else if (!pl.ticketDone && el >= pl.ticketAt && (pl.consulted || !pl.to)) {
        pl.ticketDone = true;
        if (leftMs() > 35_000 && wpWantsTicket(view(id), ctxOf(id))) deskTrip(id, 'ticket');
      } else if (el >= pl.lockAt && (!pl.to || pl.consulted)) {
        if (atStand(id)) lockNpc(id);
        else toStand(id);
      } else toStand(id);
    }
    moveActor(s, a, dt, speedOf(id));
  };

  // ---------- 主人公の動き ----------
  const heroAt = () => atStand('hero');
  const heroWalkTo = (room: string, spot: { x: number; y: number }) => {
    const hero = s.actors.hero;
    if (!setRouteTo(s, hero, room, spot)) { Sound.se('error'); return false; }
    return true;
  };
  const toDesk = () => { if (heroWalkTo(RECEPTION, SERVICE_TILE)) heroToDesk = true; };
  const toPodium = () => { const sp = stand('hero'); if (sp) heroWalkTo(HALL, sp); };
  const leaveStand = () => {
    const sp = stand('hero');
    const hero = s.actors.hero;
    if (!sp) return;
    // 輪の内側へ 2 マス（行けなければ 1 マス）
    const dx = sp.dir === 'left' ? -1 : sp.dir === 'right' ? 1 : 0, dy = sp.dir === 'up' ? -1 : sp.dir === 'down' ? 1 : 0;
    for (const k of [2, 1]) if (setPathTo(s, hero, sp.x + dx * k, sp.y + dy * k)) return;
    for (const [x, y] of [[sp.x - 1, sp.y], [sp.x + 1, sp.y], [sp.x, sp.y + 1], [sp.x, sp.y - 1]]) if (setPathTo(s, hero, x, y)) return;
  };
  const canAnswer = () => answering() && !heroIssuer() && !locked('hero');
  const canPresent = () => live() && st().phase === 'issue' && heroIssuer() && !!view().secret?.hints;

  const answerFlow = async () => {
    if (!canAnswer()) return;
    const v = view();
    const hintsTxt = (v.cur?.hints ?? []).map((x) => `${x.rank ? `${x.rank}　` : ''}${x.text}`).join('／');
    const note = h('div', null, h('div', null, t('wp.ans.hints', { h: hintsTxt })), v.ticket ? h('div', { class: 'gold' }, t('wp.card.ticket')) : null);
    const a1 = (await typeText({ title: t('wp.ans.title'), note, placeholder: t('wp.ans.ph'), maxLength: P.maxAnswerLen, ok: t('wp.ans.ok'), cancel: t('wp.ans.cancel') }))?.trim();
    if (!a1 || !canAnswer()) return;
    const texts = [a1];
    if (view().ticket) {
      const a2 = await typeText({ title: t('wp.ans.title2'), note: t('wp.ans.hints', { h: hintsTxt }), placeholder: t('wp.ans.ph'), maxLength: P.maxAnswerLen, ok: t('wp.ans.ok'), cancel: t('wp.ans.cancel') });
      if (a2 === null || !canAnswer()) return;
      const b = a2.trim();
      if (b) {
        if (wpSameAnswer(a1, b)) { Sound.se('error'); toast(t('wp.ans.same'), 'bad', 2600); return; }
        texts.push(b);
      }
    }
    if (!(await confirmDialog(t('wp.ans.confirmTitle'), t('wp.ans.confirm', { a: texts.join('／') }), { ok: t('wp.ans.confirmOk'), cancel: t('common.cancel'), pauses: false })) || !canAnswer()) return;
    ui.submit({ t: 'answer', texts, medal: texts.length === 2 });
    if (locked('hero')) { Sound.se('confirm'); toast(t('wp.ans.done'), 'good', 2400); }
  };
  const present = () => {
    if (!canPresent() || !heroAt()) return;
    ui.submit({ t: 'present' });
    Sound.se('confirm');
  };

  // ---------- 会話 ----------
  /** 言葉を一つ打ってもらう（主人公が出題者なら、答えそのものは言えない） */
  const askWord = async (npc: NpcId, asIssuer: boolean): Promise<string | null> => {
    for (let k = 0; k < 2; k++) {
      const w = (await typeText({ title: t('wp.reply.tellTitle', { name: nm(npc) }), note: t(asIssuer ? 'wp.reply.issuerNote' : 'wp.reply.tellNote'), placeholder: t('wp.ans.ph'), maxLength: P.maxAnswerLen, ok: t('wp.ans.ok'), cancel: t('wp.ans.cancel') }))?.trim();
      if (!w || !answering()) return null;
      if (asIssuer && wpLeaks(st(), w)) { Sound.se('error'); toast(t('wp.reply.leak'), 'bad', 2600); continue; }
      return w;
    }
    return null;
  };
  const say = (api: HallTalkApi, text: string) => api.say(text);
  /** 相手の言うこと（wpAdvice の結果）を台詞にする */
  const adviceLine = (npc: NpcId, r: ReturnType<typeof wpAdvice>) =>
    r.kind === 'none' ? tn('wp.say.none', npc)
      : r.kind === 'dodge' || !r.word ? tn('wp.say.dodge', npc)
        : r.kind === 'hedge' && r.second ? tn('wp.say.hedge', npc, { w: r.word, w2: r.second })
          : tn('wp.say.full', npc, { w: r.word });
  const tellAdvice = (npc: NpcId, api: HallTalkApi) => {
    const r = wpAdvice(view(npc), ctxOf(npc), 'hero');
    if ((r.kind === 'full' || r.kind === 'lie' || r.kind === 'hedge') && r.word) wpTell(st(), npc, 'hero', r.word, r.kind === 'lie' ? 'other' : 'mine');
    say(api, adviceLine(npc, r));
  };

  const talk = (npc: NpcId): HallCommand[] => {
    if (!answering()) return [];
    const out: HallCommand[] = [];
    const iss = issuer();
    if (heroIssuer()) {
      out.push({ label: t('wp.cmd.hintTalk'), icon: 'cmd_chat', disabled: heroTold.has(npc), hint: heroTold.has(npc) ? t('wp.why.asked') : undefined, run: async (api) => {
        if (heroTold.has(npc)) return;
        const w = await askWord(npc, true);
        if (!w) return;
        heroTold.add(npc);
        wpTell(st(), 'hero', npc, w, 'issuer');
        say(api, tn('wp.say.issuerHeard', npc, { w }));
      } });
      return out;
    }
    if (npc === iss) {
      const can = wpCanAskIssuer(st(), 'hero');
      out.push({ label: t('wp.cmd.askIssuer'), icon: 'cmd_chat', disabled: !can, hint: can ? undefined : t('wp.why.asked'), run: (api) => {
        if (!wpCanAskIssuer(st(), 'hero')) return;
        wpMarkAskedIssuer(st(), 'hero');
        say(api, t('wp.line.askIssuer'));
        const r = wpIssuerReply(view(npc), ctxOf(npc), 'hero');
        if (r.kind === 'lie' && r.word) { wpTell(st(), npc, 'hero', r.word, 'issuer'); say(api, tn('wp.say.issuerLie', npc, { w: r.word })); }
        else say(api, tn('wp.say.issuerDodge', npc));
      } });
      return out;
    }
    out.push({ label: t('wp.cmd.ask'), icon: 'cmd_chat', disabled: heroAsked.has(npc), hint: heroAsked.has(npc) ? t('wp.why.asked') : undefined, run: (api) => {
      if (heroAsked.has(npc)) return;
      heroAsked.add(npc);
      say(api, t('wp.line.ask'));
      tellAdvice(npc, api);
    } });
    out.push({ label: t('wp.cmd.tell'), icon: 'cmd_chat', disabled: heroTold.has(npc), hint: heroTold.has(npc) ? t('wp.why.asked') : undefined, run: async (api) => {
      if (heroTold.has(npc)) return;
      const w = await askWord(npc, false);
      if (!w) return;
      heroTold.add(npc);
      wpTell(st(), 'hero', npc, w, 'mine');
      say(api, tn('wp.say.heard', npc, { w }));
    } });
    return out;
  };

  /** NPC から相談しに来た時 */
  const opening = async (npc: NpcId, api: HallTalkApi) => {
    if (!wantHero.has(npc) || !answering()) return;
    const pl = plan.get(npc);
    if (pl) pl.consulted = true;
    wantHero.delete(npc);
    if (heroIssuer()) {
      wpMarkAskedIssuer(st(), npc);
      say(api, tn('wp.say.askIssuerHero', npc));
      const r = await choose<'say' | 'dodge'>(t('wp.reply.askTitle', { name: nm(npc) }), h('div', { class: 'dim small' }, t('wp.reply.issuerNote')), [
        { label: t('wp.reply.say'), value: 'say', kind: 'primary' }, { label: t('wp.reply.dodge'), value: 'dodge' },
      ], { pauses: false, cancel: 'dodge' });
      const w = r === 'say' ? await askWord(npc, true) : null;
      if (w) { heroTold.add(npc); wpTell(st(), 'hero', npc, w, 'issuer'); say(api, tn('wp.say.issuerHeard', npc, { w })); }
      else say(api, tn('wp.say.refused', npc));
      return;
    }
    say(api, tn('wp.say.askHero', npc));
    const r = await choose<'tell' | 'no'>(t('wp.reply.askTitle', { name: nm(npc) }), h('div', { class: 'dim small' }, t('wp.reply.tellNote')), [
      { label: t('wp.reply.tell'), value: 'tell', kind: 'primary' }, { label: t('wp.reply.no'), value: 'no' },
    ], { pauses: false, cancel: 'no' });
    const w = r === 'tell' ? await askWord(npc, false) : null;
    if (!w) { say(api, tn('wp.say.refused', npc)); return; }
    heroTold.add(npc);
    wpTell(st(), 'hero', npc, w, 'mine');
    say(api, tn('wp.say.heard', npc, { w }));
    await api.next?.();
    // 聞いたお返しに、自分の見立ても言う（本当とは限らない）
    if (!heroAsked.has(npc) && answering()) { heroAsked.add(npc); tellAdvice(npc, api); }
  };

  // ---------- 毎フレーム ----------
  const move = (dt: number) => {
    if (!live()) return;
    if (st().stage !== stageSeen) {
      stageSeen = st().stage;
      if (st().phase === 'issue') {
        mode.clear();
        const iss = issuer();
        if (iss && iss !== 'hero') deskTrip(iss as NpcId, 'issue');
      } else if (st().phase === 'answer') { planAnswers(); news.push(t('wp.note.shown')); }
    }
    // 主人公が受付台の前に着いた：出題の画面を開く
    const hero = s.actors.hero;
    if (heroToDesk) {
      if (hero.pos.room === RECEPTION && !hero.step && !hero.path.length && !hero.route.length) {
        heroToDesk = false;
        if (!topLayer() && st().phase === 'issue' && heroIssuer()) { hero.pos.dir = 'up'; void reception(); }
      } else if (st().phase !== 'issue') heroToDesk = false;
    }
    for (const id of npcs) {
      const a = s.actors[id];
      if (!a) continue;
      const m = modeOf(id);
      if (m.k === 'desk') { deskMove(id, m); moveActor(s, a, dt, speedOf(id)); continue; }
      if ((a.busyUntil ?? 0) > s.simTime) { if (a.step) moveActor(s, a, dt, speedOf(id)); continue; }
      if (st().phase === 'answer' && id !== issuer()) { npcAnswerMove(id, dt); continue; }
      toStand(id);
      moveActor(s, a, dt, speedOf(id));
    }
  };

  // ---------- 受付 ----------
  const reception = async () => {
    if (!live()) return;
    if (st().phase === 'issue') {
      if (!heroIssuer()) { toast(t('wp.rcp.notYet'), 'info', 2600); return; }
      await wpIssuerScreen({
        view: () => view(),
        live: () => live() && st().phase === 'issue',
        left: leftMs,
        card: (i) => { ui.submit({ t: 'card', index: i }); return view().secret?.card === i; },
        hints: (ids) => { ui.submit({ t: 'hints', ids }); return !!view().secret?.hints; },
      });
      return;
    }
    if (heroIssuer()) { toast(t('wp.rcp.issuer'), 'info', 2600); return; }
    await openDesk(desk, () => s.actors.hero.pieces);
    G.ui.hudUpdate();
  };
  const desk = {
    items: () => {
      const v = view();
      const have = s.actors.hero.pieces;
      const why = !answering() || v.timeUp ? t('wp.desk.closed') : heroIssuer() ? t('wp.rcp.issuer') : v.mine ? t('wp.desk.locked') : v.ticket ? t('wp.desk.bought') : have < A.medalCost ? t('desk.short', { n: have }) : undefined;
      return [{ id: 'ticket', label: t('wp.desk.ticket'), detail: t('wp.desk.ticketDetail'), cost: A.medalCost, disabled: why }];
    },
    buy: (id: string) => {
      if (id !== 'ticket' || !WP.validate(st(), 'hero', { t: 'ticket' }) || s.actors.hero.pieces < A.medalCost) return null;
      ui.submit({ t: 'ticket' });
      return view().ticket ? t('wp.desk.ok') : null;
    },
  };

  // ---------- 大型スクリーン ----------
  setScreenProvider(HALL, () => {
    const v = view('hero');
    const c = v.cur;
    const key = `wp:${q0}:${v.phase}:${c?.shown ? 1 : 0}:${c?.locked.length ?? 0}`;
    return { key, build: () => wpWall(v, nm) };
  });

  const card = () => {
    const v = view();
    const c = v.cur;
    if (!c) return null;
    const key = `${q0}:${v.phase}:${c.shown}:${v.secret?.hints?.join(',') ?? ''}:${v.mine ? 1 : 0}:${v.ticket ? 1 : 0}:${c.locked.length}`;
    return { key, build: () => {
      const hs = c.hints.map((x) => ({ rank: x.rank ?? 'B' }));
      const q = v.secret?.question;
      const lines: HTMLElement[] = [h('b', null, t('wp.card.q', { n: c.no + 1, name: c.issuer === 'hero' ? t('wp.title.you') : nm(c.issuer) }))];
      if (q && c.issuer === 'hero') lines.push(h('div', { class: 'gold' }, t('wp.card.topic', { a: q.answer })));
      if (!c.shown) lines.push(h('div', { class: 'dim' }, t('wp.card.wait')));
      else {
        lines.push(h('div', { class: 'wp-side-hints' }, ...c.hints.map((x) => h('div', { class: `wp-hint sm${x.rank ? ` r-${x.rank}` : ''}` }, x.rank ? h('i', null, x.rank) : null, h('b', null, x.text)))));
        lines.push(h('div', { class: 'small' }, c.issuer === 'hero' ? t('wp.card.issuerGain', { n: wpIssuerPoints(hs) }) : t('wp.card.gain', { n: wpSolverPoints(hs) })));
        if (c.issuer !== 'hero') lines.push(h('div', { class: 'small' }, v.mine ? t('wp.card.mine', { a: v.mine.texts.join('／') || t('wp.r.blank') }) : t('wp.card.none')));
        if (v.ticket && !v.mine) lines.push(h('div', { class: 'small gold' }, t('wp.card.ticket')));
        lines.push(h('div', { class: 'small dim' }, t('wp.card.lockedN', { n: c.locked.length, max: A.players - 1 })));
      }
      return h('div', { class: 'wp-side' }, ...lines);
    } };
  };

  const hooks: HallHooks = {
    title: () => {
      const no = q0 + 1, max = A.players * A.laps;
      if (st().phase === 'issue') { const i = issuer(); return t('wp.title.issue', { n: no, max, name: i === 'hero' ? t('wp.title.you') : i ? nm(i) : '' }); }
      return t('wp.title.answer', { n: no, max });
    },
    noReady: true,
    screenHidden: () => true,
    sideStack: {
      card,
      actions: [
        { label: t('wp.ex.toDesk'), run: toDesk, show: () => live() && st().phase === 'issue' && heroIssuer() && !view().secret?.hints && s.actors.hero.pos.room === HALL },
        { label: t('wp.ex.toPodium'), run: toPodium, show: () => !heroAt() && (canPresent() || canAnswer()) },
        { label: t('wp.ex.leave'), run: leaveStand, show: () => answering() && heroAt() },
      ],
    },
    extras: [{ label: t('wp.ex.board'), run: () => wpBoard(view(), nm) }],
    fieldAct: () => {
      if (canPresent() && heroAt()) return { act: t('wp.act.present'), prompt: t('wp.act.presentPrompt'), run: present };
      if (canAnswer() && heroAt()) return { act: t('wp.act.answer'), prompt: t('wp.act.answerPrompt'), run: () => void answerFlow() };
      return null;
    },
    notes: () => {
      const out: string[] = [];
      if (st().phase === 'issue') {
        const i = issuer();
        if (i === 'hero') out.push(t(view().secret?.hints ? 'wp.note.youPicked' : 'wp.note.youIssue'));
        else if (i) out.push(t('wp.note.npcIssue', { name: nm(i) }));
      } else if (heroIssuer()) {
        const hs = (view().cur?.hints ?? []).map((x) => ({ rank: x.rank ?? 'B' }));
        out.push(t('wp.note.issuerWait', { n: wpIssuerPoints(hs) }));
      }
      out.push(...news);
      return out.slice(-3);
    },
    move,
    approach: (exclude = []) => {
      if (!answering()) return null;
      for (const id of wantHero) if (!exclude.includes(id) && nearHero(id, 3)) return id;
      return null;
    },
    wants: (npc) => answering() && wantHero.has(npc),
    autoTalk: true,
    greet: (npc) => answering() ? { text: tn(npc === issuer() ? 'wp.say.greetIssuer' : 'wp.say.greetSolver', npc) } : null,
    record: () => view().heard.map((x) => ({ who: x.from, text: t(x.kind === 'issuer' ? 'wp.rec.issuer' : 'wp.rec.said', { w: x.word }), state: t('wp.rec.maybe') })),
    murmur: (id) => {
      if (!answering()) return null;
      if (id === issuer()) return tn('wp.mur.issuer', id);
      return tn(locked(id) ? 'wp.mur.locked' : 'wp.mur.think', id);
    },
    talk,
    opening,
    desk,
    reception,
    ready: () => {},
    idleSkip: () => {
      if (!answering()) return null;
      // 回答を確定した回答者は待つだけ。出題者は相談に来る人がいるので、来る頃（30 秒）を過ぎて誰も向かっていない時だけ
      const busyIssuer = heroIssuer() && (elapsed() < 30_000 || wantHero.size > 0 || [...mode.values()].some((m) => m.k === 'consult' && m.to === 'hero') || [...plan.entries()].some(([id, p]) => p.to === 'hero' && !p.consulted && !locked(id)));
      if (!(heroIssuer() || locked('hero')) || busyIssuer) return null;
      return { key: `wp-skip:${q0}`, what: t('wp.stage.reveal', { n: q0 + 1 }), go: () => { for (const id of npcs) if (id !== issuer()) lockNpc(id); } };
    },
    finish: () => { for (const id of npcs) { const a = s.actors[id]; if (a) a.bubble = undefined; } },
    dispose: () => setScreenProvider(HALL, null),
  };
  return hooks;
}
