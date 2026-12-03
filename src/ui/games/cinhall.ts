/**
 * 新クラウン・インサイトの「会場の時間」（ui/hall.ts の競技ごとの部品。docs/cin.md）。
 *
 * - 準備（180 秒）：全員が実際に受付室へ歩いて、管理人のくじを引く（A/B/C）。NPC もそれぞれの時刻に受付へ歩いて引き、ホールへ戻る。
 *   ホールのコマンドは「話す」「組む」だけ。まだ引いていない時は帯に案内を出す。時間切れの未抽選者は、その場で受付の扱いで引く（エンジンの準備完了）。
 * - 問題間の休憩（90 秒）：ホールで話す・組む。順位はスクリーンで見られる。
 * - 組む：別チームの人と「答えが分かったら受付室で教え合う」約束。見返り（ピース・救いのメダル）は競技の後に払う（払わないこともできる。本人の決定 2026-12-03）。
 *   約束は行動を縛らない（守るかは本人しだい）。
 */
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import { adjustRel, rel, rngOf, shortName } from '../../core/state';
import type { MatchSlot } from '../../core/types';
import type { CharId, NpcId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { NPC_BY_ID } from '../../data/characters';
import { CIN, cinTeamOf, dealsOf, STAGES, type CinState, type CinView, type TeamId } from '../../matches/cin';
import { errandLines, HALL_SCREEN, hash, inShow, popOut, questionCard, reactToQuestion, roomOpener, say, showMode, verdictCard, wait, type Errand } from './cinshow';
import { tn } from '../../npc/speech';
import { isTrueAlly } from '../../core/friendship';
import { HALL, hallDoorOf, isMeetingRoom, MEETING_MAPS, walkOutOfMeeting, walkToMeeting } from '../../world/meeting';
import { RECEPTION, SERVICE_TILE } from '../../world/reception';
import { dirTo, moveActor, setPathTo, setRouteTo, speedOf } from '../../world/sim';
import { hallMingle } from '../../npc/hallmingle';
import { releaseSeat } from '../../world/seats';
import { choose, closeLayer, h, openLayer, toast } from '../dom';
import { setScreenProvider } from '../worldscreen';
import type { DeskHooks } from '../desk';
import { closeTalkLayers, nearHero, type HallCommand, type HallHooks, type HallTalkApi } from '../hall';
import type { MatchUi } from '../matchui';

type Plan = 'idle' | 'going' | 'drawing' | 'back' | 'done';

/** チームの色（くじ・帯の印） */
export const TEAM_CLS: Record<TeamId, string> = { A: 'cin-a', B: 'cin-b', C: 'cin-c' };

/**
 * 会議室の壁の大画面（471×95）：問題・段階と、3 チームの段階ごとの正誤（2026-12-03 本人の決定②：段階の判定は会議室の大画面）。
 * 答えの文は、その部屋のチームのものだけ
 */
function wallBoard(st: CinState, letter: TeamId): HTMLElement {
  const mine = st.teams.find((x) => x.id === letter);
  const rows = (['A', 'B', 'C'] as TeamId[]).map((tm) => {
    const team = st.teams.find((x) => x.id === tm);
    const cells = Array.from({ length: STAGES }, (_, i) => {
      const x = team?.adopted.find((y) => y.stage === i + 1);
      return h('span', { class: `cin-vd ${x ? (x.ok ? 'ok' : 'ng') : ''}` }, x ? (x.ok ? '○' : '×') : '');
    });
    return h('div', { class: `cin-vrow ${TEAM_CLS[tm]}${tm === letter ? ' mine' : ''}` }, h('b', null, tm), ...cells);
  });
  const last = mine?.adopted[mine.adopted.length - 1];
  const note = st.phase === 'verdict' && last?.stage === st.stage
    ? t(last.ok ? 'cin.wall.ok' : 'cin.wall.ng', { text: last.text ?? t('cin.noAnswer') })
    : st.phase === 'split' ? t(mine?.status === 'split' ? 'cin.wall.split' : 'cin.wall.waitSplit')
      : mine?.status === 'solving' ? t('cin.wall.talk', { n: mine.cands.length }) : mine?.status === 'out' ? t('cin.wall.out') : t('cin.wall.done');
  return h('div', { class: 'cin-wall' },
    h('div', { class: 'cin-wall-title' }, h('b', null, t('cin.wall.head', { team: letter })), h('span', null, t('cin.wall.q', { n: st.qi + 1, max: st.qs.length, st: st.stage, stages: STAGES }))),
    h('div', { class: 'cin-board' }, h('div', { class: 'cin-vrow head' }, h('b', null, ''), ...Array.from({ length: STAGES }, (_, i) => h('span', { class: 'cin-vd head' }, String(i + 1)))), ...rows),
    h('div', { class: 'cin-wall-note' }, note));
}

/** くじの札（UI 第16便の cn_lot_*。素材が無ければ文字だけ） */
export function lotCard(team: TeamId): HTMLElement {
  return h('div', { class: `cin-lot ${TEAM_CLS[team]}` }, h('small', null, t('cin.lotHead')), h('b', null, team));
}

export function cinHall(slot: MatchSlot, ui: MatchUi): HallHooks {
  const s = G.state!;
  const st = () => slot.state as CinState;
  const eng = ui.engine;
  const phase = () => st().phase;
  const prep = () => phase() === 'prep';
  const npcs = slot.players.filter((p): p is NpcId => p !== 'hero' && !!s.actors[p]?.alive);
  const hashOf = (id: string) => { let x = 11 + st().qi; for (const c of id) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x; };
  const plan = new Map<NpcId, Plan>();
  const at = new Map<NpcId, number>();
  /** くじを引きに行く時刻（ミリ秒、準備の始まりから）。早い人・遅い人がばらける */
  const drawAt = (id: NpcId) => 1200 + (hashOf(id) % 17) * 1200;
  const nm = (id: CharId) => shortName(s, id);
  const team = (id: CharId) => st().team[id] as TeamId | undefined;
  const deskSpot = (id: NpcId) => ({ x: SERVICE_TILE.x + ((hashOf(id) % 3) - 1), y: SERVICE_TILE.y });
  /** 主人公に持ちかける約束（別チームで、主人公を信頼している人。一度だけ） */
  const asked = new Set<NpcId>();
  const wantsDeal = (id: NpcId) => !asked.has(id) && !!team('hero') && !!team(id) && team(id) !== team('hero') && !dealsOf(st(), id).includes('hero') && (isTrueAlly(s, id) || rel(s, id, 'hero').trust >= CIN.npc.dealTrust + 8);

  // ---------- NPC の動き ----------
  // ホールでの立ち位置と立ち話（npc/hallmingle.ts。本人の試遊の指摘 2026-12-03：団子にしない・チームの仲間や別のチームに話しかける・密約は「…」だけ）
  /** いま主人公へ話しに来ている人（同時に 1 人まで。ほかの人は自分の立ち位置で待つ） */
  let coming: NpcId | null = null;
  const mingle = hallMingle(s, {
    ids: () => npcs.filter((id) => s.actors[id]?.alive),
    key: () => `cin:${st().qi}:${prep() ? 'prep' : 'break'}`,
    // 準備の間はまだくじを引いていない人がいるので、チームでは分けない（引くたびに全員の位置が変わらないように）
    teamOf: (id) => (prep() ? undefined : team(id)),
    speed: (id) => speedOf(id),
    free: (id) => !inQuestion() && id !== coming && (plan.get(id) ?? (team(id) ? 'done' : 'idle')) !== 'going' && plan.get(id) !== 'drawing' && plan.get(id) !== 'back' && (s.actors[id].busyUntil ?? 0) <= s.simTime,
  });
  /** 成立した密約（NPC どうし）は、2 人が顔を寄せて「…」 */
  let dealsSeen = st().deals.length;
  const watchDeals = () => {
    const ds = st().deals;
    for (let i = dealsSeen; i < ds.length; i++) if (ds[i].a !== 'hero' && ds[i].b !== 'hero') mingle.secret(ds[i].a as NpcId, ds[i].b as NpcId);
    dealsSeen = ds.length;
  };
  const move = (dt: number) => {
    watchPhase();
    if (inQuestion()) { moveQuestion(dt); return; }
    watchDeals();
    if (coming && (!wantsDeal(coming) || !s.actors[coming]?.alive || s.actors[coming].pos.room !== s.actors.hero.pos.room)) coming = null;
    if (!coming) {
      const hero = s.actors.hero.pos;
      coming = npcs.filter((id) => (plan.get(id) === 'done' || phase() === 'break') && wantsDeal(id) && s.actors[id].pos.room === hero.room && (s.actors[id].busyUntil ?? 0) <= s.simTime && !mingle.busy(id))
        .sort((x, y) => Math.abs(s.actors[x].pos.x - hero.x) + Math.abs(s.actors[x].pos.y - hero.y) - (Math.abs(s.actors[y].pos.x - hero.x) + Math.abs(s.actors[y].pos.y - hero.y)))[0] ?? null;
    }
    mingle.tick(dt);
    const el = ui.elapsed();
    for (const id of npcs) {
      const a = s.actors[id];
      let p = plan.get(id) ?? (team(id) ? 'done' : 'idle');
      if (prep()) {
        if (p === 'idle' && el >= drawAt(id) && !team(id)) {
          p = 'going';
          setRouteTo(s, a, RECEPTION, deskSpot(id));
        }
        if (p === 'going') {
          if (a.pos.room === RECEPTION && !a.path.length && !a.step) {
            const g = deskSpot(id);
            if (Math.abs(a.pos.x - g.x) + Math.abs(a.pos.y - g.y) > 1 && setPathTo(s, a, g.x, g.y)) { /* 受付台の前へ */ }
            else { p = 'drawing'; at.set(id, s.simTime); a.pos.dir = 'up'; }
          } else if (a.pos.room !== RECEPTION && !a.route.length && !a.step) setRouteTo(s, a, RECEPTION, deskSpot(id));
        }
        if (p === 'drawing' && s.simTime - (at.get(id) ?? 0) > 1200) {
          if (eng.validate(slot.state, id, { t: 'draw' })) eng.submit(slot.state, id, { t: 'draw' });
          p = 'back';
          const sp = mingle.spotOf(id);
          setRouteTo(s, a, HALL, sp ? { x: sp.x, y: sp.y } : undefined);
        }
        if (p === 'back' && a.pos.room === HALL && !a.route.length && !a.path.length && !a.step) p = 'done';
      }
      plan.set(id, p);
      // 休憩：会議室に残っている人はホールへ
      if (isMeetingRoom(a.pos.room)) { const sp = mingle.spotOf(id); walkOutOfMeeting(s, a, dt, sp ? { x: sp.x, y: sp.y } : undefined); continue; }
      // 主人公に話がある人は近づいてくる（同時に 1 人まで）
      if (id === coming && (a.busyUntil ?? 0) <= s.simTime) {
        const hero = s.actors.hero.pos;
        if (a.seat) releaseSeat(s, id);
        if (!a.path.length && !a.step && Math.abs(a.pos.x - hero.x) + Math.abs(a.pos.y - hero.y) > 1) setPathTo(s, a, hero.x + (a.pos.x <= hero.x ? -1 : 1), hero.y);
        if (!a.step && !a.path.length) a.pos.dir = dirTo(a.pos.x, a.pos.y, hero.x, hero.y);
        moveActor(s, a, dt, speedOf(id));
      } else if (p === 'going' || p === 'drawing' || p === 'back' || a.pos.room !== HALL) moveActor(s, a, dt, speedOf(id));
      else mingle.step(id, dt);
      // くじを引いてホールへ戻った人は、しばらく話してから準備完了（全員そろえば締切の前に次へ）
      if (p === 'done' && ui.release && el > (prep() ? 45_000 : 30_000) + (hashOf(id) % 10) * 800 && (eng.waiting?.(slot.state) ?? []).includes(id)) ui.release(id);
    }
  };
  const approach = (exclude: NpcId[] = []): NpcId | null => {
    if (inQuestion()) return null;
    for (const id of npcs) if (!exclude.includes(id) && wantsDeal(id) && nearHero(id, 2)) return id;
    return null;
  };

  // ---------- 会話 ----------
  const chatLine = (npc: NpcId): string => {
    const me = team('hero');
    const them = team(npc);
    if (!them) return t('cin.talk.notDrawn');
    if (!me) return t('cin.talk.theyDrew', { team: them });
    if (me === them) return t(rel(s, npc, 'hero').trust >= 55 ? 'cin.talk.sameGood' : 'cin.talk.sameSolo');
    return t(rel(s, npc, 'hero').trust >= 50 ? 'cin.talk.otherFriendly' : 'cin.talk.otherCold');
  };
  /** 組む：別チームの人と約束（見返りは競技の後） */
  const offerDeal = async (npc: NpcId, api: HallTalkApi, fromNpc: boolean) => {
    if (!team('hero') || !team(npc)) { api.say(t('cin.deal.afterDraw')); return; }
    if (team('hero') === team(npc)) { api.say(t('cin.deal.sameTeam')); return; }
    const pay = await choose<string | null>(t('cin.deal.title', { name: nm(npc) }), h('div', null, h('div', null, t('cin.deal.what')), h('div', { class: 'dim small' }, t('cin.deal.note'))), [
      { label: t('cin.deal.payNone'), value: 'none', kind: 'primary' },
      { label: t('cin.deal.payPieces', { n: 2 }), value: 'p2' },
      { label: t('cin.deal.payMedal'), value: 'medal' },
      { label: fromNpc ? t('cin.deal.decline') : t('common.cancel'), value: null },
    ], { pauses: false, cancel: null });
    if (!pay) { if (fromNpc) api.say(t('cin.deal.declined')); return; }
    const r = rel(s, npc, 'hero');
    const score = (isTrueAlly(s, npc) ? 100 : r.trust + r.like / 4) + (pay === 'p2' ? 12 : pay === 'medal' ? 16 : 0) + (fromNpc ? 30 : 0) + (rngOf(s).next() - 0.5) * 16;
    if (score < 55) { api.say(t('cin.deal.no')); return; }
    if (eng.validate(slot.state, 'hero', { t: 'deal', to: npc })) {
      ui.submit({ t: 'deal', to: npc, pay: pay === 'p2' ? { by: 'hero', pieces: 2 } : pay === 'medal' ? { by: 'hero', medal: true } : undefined });
      Sound.se('confirm');
      api.say(t('cin.deal.yes'));
    }
  };
  // 用事で出ている人には「どこ行くの？」だけ（本当のことを言うとは限らない）
  /** 問題の間の会話：1 文字を頼む・教える（どちらも 1 問に 1 回。受けるかは相手しだい） */
  const questionTalk = (npc: NpcId): HallCommand[] => {
    const out: HallCommand[] = [];
    const r = errands.get(npc);
    if (r) out.push({ label: t('cin.where.cmd'), head: 'ask', run: (api) => api.say(tn(r.lie ? `cin.where.lie.${hash(npc) % 3}` : `cin.where.${r.kind}`, npc)) });
    else out.push({ label: t('cin.cmd.chat'), head: 'ask', run: (api) => api.say(qChatLine(npc)) });
    if (eng.validate(slot.state, npc, { t: 'gift', to: 'hero' })) out.push({ label: t('cin.ask1.cmd'), head: 'ask', run: (api) => askLetter(npc, api) });
    if (eng.validate(slot.state, 'hero', { t: 'gift', to: npc })) out.push({ label: t('cin.cmd.gift'), head: 'deal', run: (api) => { ui.submit({ t: 'gift', to: npc }); Sound.se('confirm'); api.say(tn('cin.ask1.thanks', npc)); } });
    return out;
  };
  const qChatLine = (npc: NpcId): string => {
    const tm = cinTeamOf(st(), npc);
    return tn(tm?.status === 'solved' ? 'cin.talk.q.solved' : tm?.status === 'split' ? 'cin.talk.q.split' : 'cin.talk.q.solving', npc);
  };
  /** 1 文字教えてと頼む：相手の道徳心・欲・主人公への好意と信頼で決まる（NPC どうしの判断と同じ式の考え方） */
  const askLetter = (npc: NpcId, api: HallTalkApi) => {
    const def = NPC_BY_ID[npc];
    const r = rel(s, npc, 'hero');
    const p = (CIN.npc.giftBase ?? 0.35) + 0.15 + ((def?.personality.morality ?? 50) - 50) / 150 + (50 - (def?.personality.greed ?? 50)) / 200 + (r.like - 50) / 200 + (r.trust - 50) / 200;
    const yes = (hash(`${npc}:ask1:${st().qi}`) % 1000) / 1000 < Math.max(0.1, Math.min(0.85, p));
    if (!yes) { api.say(tn('cin.ask1.no', npc)); adjustRel(s, 'hero', npc, { like: -1 }); return; }
    eng.submit(slot.state, npc, { t: 'gift', to: 'hero' });
    Sound.se('notice');
    const g = (st().gifts ?? []).filter((x) => x.to === 'hero' && x.from === npc).pop();
    api.say(tn('cin.ask1.yes', npc, { n: (g?.idx ?? 0) + 1, ch: g?.ch ?? '' }));
  };
  const talk = (npc: NpcId): HallCommand[] => inQuestion() ? questionTalk(npc) : [
    { label: t('cin.cmd.chat'), head: 'ask', run: (api) => api.say(chatLine(npc)) },
    {
      label: dealsOf(st(), 'hero').includes(npc) ? t('cin.cmd.dealDone') : t('cin.cmd.deal'), head: 'deal',
      disabled: dealsOf(st(), 'hero').includes(npc),
      hint: !team('hero') ? t('cin.deal.afterDraw') : team(npc) === team('hero') ? t('cin.deal.sameTeam') : t('cin.deal.hint'),
      run: (api) => offerDeal(npc, api, false),
    },
  ];
  const opening = async (npc: NpcId, api: HallTalkApi) => {
    if (!wantsDeal(npc)) return;
    asked.add(npc);
    api.say(t('cin.deal.npcAsk'));
    await offerDeal(npc, api, true);
  };

  // ---------- 受付（くじ） ----------
  const desk: DeskHooks = {
    items: () => {
      if (!prep()) return [{ id: 'none', label: t('cin.desk.notNow'), detail: '', cost: 0, free: true, disabled: t('cin.desk.notNow') }];
      const drawn = team('hero');
      return [{ id: 'draw', label: t('cin.desk.draw'), detail: t('cin.desk.drawDetail'), cost: 0, free: true, disabled: drawn ? t('cin.desk.drawn', { team: drawn }) : undefined }];
    },
    buy: (id) => {
      if (id !== 'draw' || !eng.validate(slot.state, 'hero', { t: 'draw' })) return null;
      ui.submit({ t: 'draw' });
      const tm = team('hero')!;
      const mates = (cinTeamOf(st(), 'hero')?.members ?? []).filter((m) => m !== 'hero');
      return h('div', { class: 'col', style: 'gap:8px;align-items:center' }, lotCard(tm), h('div', { class: 'small' }, mates.length ? t('cin.desk.mates', { names: mates.map(nm).join(t('eng.listSep')) }) : t('cin.desk.firstOfTeam', { team: tm })));
    },
  };

  // ---------- 1 問の間：チームの会議室 ----------
  const inQuestion = () => phase() === 'answer' || phase() === 'verdict' || phase() === 'split';
  const roomName = (x: TeamId) => t('cin.roomName', { team: x });
  const inMyRoom = () => !!team('hero') && s.actors.hero.pos.room === MEETING_MAPS[team('hero')!];
  /** 自分の会議室の席に座っている（2026-12-03 本人：部屋に入るだけでは画面を開かず、席で「座る」を押して相談を始める） */
  const seated = () => inMyRoom() && !!s.actors.hero.seat && s.actors.hero.seat.room === s.actors.hero.pos.room;
  /** 相談の操作がいる時（答えているチーム、点を分けているチーム）は、自分の会議室の中で画面を開く */
  const needsRoom = () => {
    const mine = cinTeamOf(st(), 'hero');
    return !!mine && ((phase() === 'answer' && mine.status === 'solving') || ((phase() === 'answer' || phase() === 'split') && mine.status === 'split'));
  };
  for (const x of ['A', 'B', 'C'] as TeamId[]) {
    setScreenProvider(MEETING_MAPS[x], () => {
      if (G.hall?.slot !== slot || !inQuestion()) return null;
      const tm = st().teams.find((y) => y.id === x);
      return { key: `cin:${st().qi}:${st().stage}:${phase()}:${tm?.status}:${tm?.adopted.length}:${tm?.cands.length}`, build: () => wallBoard(st(), x) };
    });
  }
  // ホールの大型スクリーン：1 問の間は、いまのお題（伏せ字と最新の公開ヒント）を映したまま
  setScreenProvider(HALL, () => {
    if (G.hall?.slot !== slot || !inQuestion()) return null;
    const v = eng.view(slot.state, 'hero') as CinView;
    return { key: `cinq:${st().qi}:${st().stage}:${v.mask}`, build: () => h('div', { class: 'cin-hallq' }, questionCard(st(), v.mask, v.hints[v.hints.length - 1] ?? '', undefined)) };
  });
  let lastPhase = phase();
  /** 判定が出たら、開いている画面を閉じて会議室の大画面を見せる */
  const watchPhase = () => {
    const p = phase();
    if (p === lastPhase) return;
    const lastWas = lastPhase;
    lastPhase = p;
    // 前の段階の確認・会話は閉じる（準備の「準備完了にしますか？」が問題の始まりに残らないように）
    if (p === 'answer' && (lastWas === 'prep' || lastWas === 'break')) { closeTalkLayers(); mingle.stop(); coming = null; void runIntro(); }
    if (p === 'verdict') {
      const mine = cinTeamOf(st(), 'hero');
      if (mine?.adopted.some((a) => a.ok && a.stage === st().stage)) solvedAt.set(st().qi, st().stage);
      if (inMyRoom()) { ui.hallBack?.(); void runVerdict(); }
      else if (team('hero')) { Sound.se('notice'); toast(t('cin.show.vToast', { room: roomName(team('hero')!) }), 'info', 2600); }
    }
  };

  // ---------- 画面の時間（cinshow.ts）：操作を隠し、NPC はスクリーンを向く ----------
  /** スクリーンを見ている部屋（ホール＝お題、会議室＝段階の結果） */
  let showRoom: string | null = null;
  const showLayer = async (room: string, body: () => Promise<void>) => {
    showRoom = room;
    showMode(true);
    const layer = openLayer(h('div', { class: 'overlay clear cin-show-layer' }), { pausesClock: false, name: 'cinShow' });
    try { await body(); } finally { closeLayer(layer); showMode(false); showRoom = null; G.camFocus = null; }
  };
  /** お題の発表：ホールの大型スクリーン → 飛び出す板 → 何人かが反応 → 会議室へ（1 問目は長め、2 問目からは短く） */
  const runIntro = () => showLayer(HALL, async () => {
    const first = st().qi === 0;
    if (s.actors.hero.pos.room === HALL) G.camFocus = HALL_SCREEN;
    await wait(first ? 900 : 500);
    const v = eng.view(slot.state, 'hero') as CinView;
    await popOut(questionCard(st(), v.mask, v.hints[0] ?? '', team('hero')), first ? 4200 : 2800, 'q');
    reactToQuestion(s, st(), npcs.filter((id) => s.actors[id]?.pos.room === HALL));
    await wait(first ? 2600 : 1500);
  });
  /** 段階の結果：会議室の大画面 → 飛び出す板。仲間がひとこと */
  const runVerdict = () => showLayer(s.actors.hero.pos.room, async () => {
    await wait(500);
    await popOut(verdictCard(st(), team('hero')), 3200, 'v');
    const mine = cinTeamOf(st(), 'hero');
    const last = mine?.adopted.find((a) => a.stage === st().stage);
    const mates = (mine?.members ?? []).filter((m): m is NpcId => m !== 'hero' && s.actors[m]?.pos.room === s.actors.hero.pos.room);
    const who = mates.sort((a, b) => hash(`${a}~${st().stage}`) - hash(`${b}~${st().stage}`))[0];
    if (who) say(s, who, tn(last ? (last.ok ? 'cin.vr.ok' : 'cin.vr.ng') : 'cin.vr.none', who), 3200);
  });
  /** その問題を当てた段階（会議室のイベントの「早かったね」） */
  const solvedAt = new Map<number, number>();

  // ---------- 会議室に入った時の短いイベント（前の問題の振り返り） ----------
  const openerDone = new Set<number>();
  const roomEvent = () => {
    if (inShow() || !inMyRoom() || phase() !== 'answer' || openerDone.has(st().qi)) return;
    const all = (cinTeamOf(st(), 'hero')?.members ?? []).filter((m): m is NpcId => m !== 'hero' && !!s.actors[m]?.alive);
    const here = all.filter((m) => s.actors[m].pos.room === s.actors.hero.pos.room && !s.actors[m].route.length);
    // 仲間が部屋に来た時か、主人公が先に座った時（相談の画面の中のチャットにも流す）
    if (!here.length && !seated()) return;
    openerDone.add(st().qi);
    const o = roomOpener(s, st(), team('hero')!, here.length >= 2 ? here : all, solvedAt.get(st().qi - 1) === 1);
    if (!o) return;
    const said = ((ui.local as { said?: { who: CharId; text: string }[] }).said ??= []);
    const line = (id: CharId, text: string, ms: number) => {
      if (!text) return;
      say(s, id, text, ms);
      said.push({ who: id, text: text.replace(/^「|」$/g, '') });
    };
    line(o.a, o.textA, 3600);
    if (o.textB) window.setTimeout(() => line(o.b, o.textB, 3400), 1900);
    if (o.c) { const c = o.c; window.setTimeout(() => line(c.id, c.text, 3200), o.textB ? 3800 : 1900); }
  };

  // ---------- 部屋を出入りする用事（受付でヒント・別チームへ 1 文字・密約の相手へ答え） ----------
  interface Run { kind: Errand; room: string; spot: { x: number; y: number }; arrived: number; lie: boolean }
  const errands = new Map<NpcId, Run>();
  let seenLog = st().log.length;
  let seenTips = st().tips.length;
  const startErrand = (id: NpcId, kind: Errand, to?: CharId) => {
    if (errands.has(id) || !s.actors[id]?.alive) return;
    let room: string = RECEPTION;
    let spot = deskSpot(id);
    if (kind === 'gift' && to) {
      const d = hallDoorOf(team(to) ?? 'A');
      if (d?.tiles[0]) { room = HALL; spot = { x: d.tiles[0].x, y: d.tiles[0].y + (d.dir === 'up' ? 1 : d.dir === 'down' ? -1 : 0) }; }
    }
    const a = s.actors[id];
    if (a.seat) releaseSeat(s, id);
    a.path.length = 0;
    a.route.length = 0;
    const lie = kind !== 'buy' && hash(`${id}:${st().qi}:${st().stage}`) % 3 !== 0;
    errands.set(id, { kind, room, spot, arrived: 0, lie });
    // 同じ部屋の仲間が「どこ行くの？」（主人公が同じ部屋にいる時だけ吹き出しが見える）
    const asker = (cinTeamOf(st(), id)?.members ?? []).find((m): m is NpcId => m !== id && m !== 'hero' && s.actors[m]?.pos.room === a.pos.room) ?? null;
    if (a.pos.room === s.actors.hero.pos.room) errandLines(s, id, asker, kind, lie);
  };
  const watchErrands = () => {
    const log = st().log;
    for (let i = seenLog; i < log.length; i++) {
      const e = log[i];
      if (e.who === 'hero' || !npcs.includes(e.who as NpcId)) continue;
      if (e.kind === 'buy') startErrand(e.who as NpcId, 'buy');
      else if (e.kind === 'gift') startErrand(e.who as NpcId, 'gift', e.text as CharId);
    }
    seenLog = log.length;
    const tips = st().tips;
    for (let i = seenTips; i < tips.length; i++) if (tips[i].from !== 'hero' && npcs.includes(tips[i].from as NpcId)) startErrand(tips[i].from as NpcId, 'tip');
    seenTips = tips.length;
  };
  /** 用事の途中なら歩かせて true（着いたら少し待ってから会議室へ戻る） */
  const runErrand = (id: NpcId, dt: number): boolean => {
    const r = errands.get(id);
    if (!r) return false;
    const a = s.actors[id];
    if (phase() === 'split' || !inQuestion()) { errands.delete(id); return false; }
    if (!r.arrived) {
      if (a.pos.room === r.room && !a.route.length && !a.path.length && !a.step) {
        if (Math.abs(a.pos.x - r.spot.x) + Math.abs(a.pos.y - r.spot.y) > 1 && setPathTo(s, a, r.spot.x, r.spot.y)) { /* 目的の前へ */ }
        else { r.arrived = s.simTime || 1; a.pos.dir = 'up'; }
      } else if (!a.route.length && !a.path.length && !a.step) {
        if (isMeetingRoom(a.pos.room)) { if (walkOutOfMeeting(s, a, dt)) setRouteTo(s, a, r.room, r.spot); return true; }
        setRouteTo(s, a, r.room, r.spot);
      }
      moveActor(s, a, dt, speedOf(id));
      return true;
    }
    if (s.simTime - r.arrived < 2600) return true;
    errands.delete(id);
    return false;
  };

  // ---------- 主人公が会議室を出る時の「どこ行くの？」（1 問に 1 回） ----------
  let heroRoomWas = s.actors.hero.pos.room;
  const askedHero = new Set<number>();
  const watchHeroExit = () => {
    const now = s.actors.hero.pos.room;
    const was = heroRoomWas;
    heroRoomWas = now;
    if (now === was || !team('hero') || was !== MEETING_MAPS[team('hero')!] || phase() !== 'answer' || !needsRoom() || askedHero.has(st().qi)) return;
    const asker = (cinTeamOf(st(), 'hero')?.members ?? []).find((m): m is NpcId => m !== 'hero' && s.actors[m]?.pos.room === was && !errands.has(m as NpcId));
    if (!asker) return;
    askedHero.add(st().qi);
    void (async () => {
      const r = await choose<'buy' | 'look' | 'secret'>(nm(asker), tn('cin.where.askHero', asker), [
        { label: t('cin.where.heroBuy'), value: 'buy', kind: 'primary' },
        { label: t('cin.where.heroLook'), value: 'look' },
        { label: t('cin.where.heroSecret'), value: 'secret' },
      ], { pauses: false, cancel: 'look' });
      // 「ないしょ」は少し怪しまれる（チームの全員から）
      if (r === 'secret') for (const m of cinTeamOf(st(), 'hero')?.members ?? []) if (m !== 'hero') adjustRel(s, m, 'hero', { wary: 2 });
      toast(tn(`cin.where.re.${r}`, asker), 'info', 2600);
    })();
  };
  const moveQuestion = (dt: number) => {
    watchErrands();
    watchHeroExit();
    roomEvent();
    for (const id of npcs) {
      const a = s.actors[id];
      // 画面の時間：同じ部屋の人は止まってスクリーンを向く
      if (inShow() && a.pos.room === showRoom) {
        a.path.length = 0;
        if (a.step) moveActor(s, a, dt, speedOf(id));
        else if (!a.seat) a.pos.dir = 'up';
        continue;
      }
      if (runErrand(id, dt)) continue;
      const tm = team(id);
      // 解き終えて点も分けたチームは、会議室を出てホールで待つ（他チームの人と話せる。2026-12-03 本人了承）
      if (tm && phase() === 'answer' && cinTeamOf(st(), id)?.status === 'solved') {
        if (isMeetingRoom(a.pos.room)) { const sp = mingle.spotOf(id); walkOutOfMeeting(s, a, dt, sp ? { x: sp.x, y: sp.y } : undefined); }
        else moveActor(s, a, dt, speedOf(id));
        continue;
      }
      if (tm) walkToMeeting(s, a, tm, dt);
      else moveActor(s, a, dt, speedOf(id));
    }
  };

  const counts = () => (['A', 'B', 'C'] as TeamId[]).map((x) => `${x} ${st().teams.find((y) => y.id === x)?.members.length ?? 0}`).join('　');
  return {
    title: () => eng.stage(slot.state).label,
    get screenLabel() { return t(inQuestion() ? 'cin.screenRoom' : 'cin.screen'); },
    get readyText() { return t(prep() ? 'cin.readyTextPrep' : phase() === 'verdict' ? 'cin.readyTextVerdict' : 'cin.readyTextBreak'); },
    quietStart: 6000,
    quietGap: 7000,
    urge: (left) => (prep() && !team('hero') && left < 60_000 ? t('cin.urgeDraw') : needsRoom() && !inMyRoom() ? t('cin.urgeRoom', { room: roomName(team('hero')!) }) : needsRoom() && !seated() ? t('cin.urgeSit') : null),
    screenGuard: () => {
      if (!needsRoom() || seated()) return true;
      toast(inMyRoom() ? t('cin.goSit') : t('cin.goRoom', { room: roomName(team('hero')!) }), 'info', 2600);
      return false;
    },
    // 扉から入った時・席に座った時に呼ばれる。座っている時だけ相談の画面を開く
    room: async (letter) => {
      if (inQuestion() && letter === team('hero') && seated()) await G.hall?.screen();
    },
    canEnterRoom: (letter) => {
      if (!inQuestion()) { toast(t('cin.roomClosed'), 'info', 2400); return false; }
      if (letter !== team('hero')) { toast(t('cin.roomOther', { room: roomName(team('hero')!) }), 'info', 2400); return false; }
      return true;
    },
    leaveRoom: () => {},
    reopenRoom: () => { if (inQuestion() && seated()) void G.hall?.screen(); },
    notes: (queued = []) => {
      const lines: string[] = [];
      if (inQuestion()) {
        if (needsRoom() && !inMyRoom()) lines.push(t('cin.note.goRoom', { room: roomName(team('hero')!) }));
        else if (needsRoom() && !seated()) lines.push(t('cin.goSit'));
        else if (phase() === 'verdict') lines.push(t('cin.note.verdict'));
        else if (!needsRoom()) lines.push(t('cin.note.waitOthers'));
        return lines;
      }
      if (prep()) lines.push(team('hero') ? t('cin.note.myTeam', { team: team('hero')!, counts: counts() }) : t('cin.note.goDraw'));
      else lines.push(t('cin.note.break'));
      const ds = dealsOf(st(), 'hero');
      if (ds.length) lines.push(t('cin.note.deals', { names: ds.map(nm).join(t('eng.listSep')) }));
      for (const id of npcs) if (wantsDeal(id) && !queued.includes(id) && nearHero(id, 6)) { lines.push(t('cin.note.coming', { name: nm(id) })); break; }
      return lines.slice(0, 3);
    },
    move,
    approach,
    wants: (npc) => !inQuestion() && wantsDeal(npc),
    talk,
    opening,
    desk,
    readyGuard: async () => {
      // 相談・分配は画面の中で行う（帯の準備完了は、判定を見終えた時と、準備・休憩の時）
      if (phase() === 'answer' || phase() === 'split') {
        if (needsRoom()) return 'screen';
        toast(t('cin.note.waitOthers'), 'info', 2400);
        return 'cancel';
      }
      if (!prep() || team('hero')) return 'ok';
      toast(t('cin.note.goDraw'), 'bad', 2600);
      return 'cancel';
    },
    ready: () => ui.submit({ t: 'ready' }),
    isReady: () => (phase() === 'answer' || phase() === 'split' ? false : !!st().ready.hero),
    unready: () => ui.submit({ t: 'unready' }),
    waitingFor: () => slot.players.filter((p) => p !== 'hero' && !st().ready[p]).length,
  };
}
