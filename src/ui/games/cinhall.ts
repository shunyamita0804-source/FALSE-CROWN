/**
 * 新クラウン・インサイトの「会場の時間」（ui/hall.ts の競技ごとの部品。docs/cin.md）。
 *
 * - 準備（180 秒）：全員が実際に受付室へ歩いて、管理人のくじを引く（A/B/C）。NPC もそれぞれの時刻に受付へ歩いて引き、ホールへ戻る。
 *   ホールのコマンドは「話す」「組む」だけ。まだ引いていない時は帯に案内を出す。時間切れの未抽選者は、その場で受付の扱いで引く（エンジンの準備完了）。
 * - 問題間の休憩（90 秒）：ホールで話す・組む。順位はホールの大型スクリーンに映す（スクリーンのボタンは出さない）。
 * - 各問の始まり：お題は各チームの会議室のスクリーンに出る（2026-12-04 本人：ホールに集めるのはやめた）。全員が自分の会議室へ歩き、主人公は部屋に入るとお題の板を見る。
 * - 個別チャット（ui/games/cinpm.ts）：くじで端末を受け取る。会場の手で主人公に渡ったヒント・答えは 1 通として届く。チャットで約束すると受付で会える（会えば組める）。
 * - 組む：別チームの人と「答えが分かったら受付室で教え合う」約束。見返り（メダル・救いの鍵）は競技の後に払う（払わないこともできる。本人の決定 2026-12-03）。
 *   約束は行動を縛らない（守るかは本人しだい）。
 */
import { slotMem } from '../../core/slotMem';
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import { adjustRel, rel, rngOf, shortName } from '../../core/state';
import type { MatchSlot } from '../../core/types';
import type { CharId, NpcId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { NPC_BY_ID } from '../../data/characters';
import { agreeNeed, allSent, CIN_LETTER_COST, sureCount, clueFits, cinLaneQuestion, cinView, CIN, cinAi, isRight, owedLanes, cinPrivateChat, cinFastForward, cinOpinion, cinTeamOf, bondOf, dealsOf, grillTopics, lieTags, STAGES, stepOutNow, topicCount, type CinAt, type CinMove, type CinSight, type CinState, type CinView, type TeamId } from '../../matches/cin';
import { applyGrill, grillAnswer, heroAnswer, type GrillOutcome, type GrillTone } from '../../core/cin_grill';
import { npcOut, planDebate, resolveOut, sparks, type Debate, type DebateLine, type DebateOut } from '../../core/cin_debate';
import { buildCtx } from '../../core/runner';
import { brainstorm, nestQ } from '../../core/cin_brain';
import { murmur } from '../../core/cin_murmur';
import { errandKey, errandOutcome, type Errand } from '../../core/cin_errand';
import { principled } from '../../core/allianceArc';
import { askOdds, knockNo, knockNoKey, knockOdds } from '../../core/cin_call';
import { applyCinHelp, topHelp, type CinHelp } from '../../core/cin_help';
import { applyRest, heroLieOutcome, REST_KEYS, restPick, restPlan, replyOutcome, theyLieOutcome, type HeroLieReply, type RestPlan, type RestReply, type RestTopic, type TheyLieReply } from '../../core/cin_rest';
import { matchSkill } from '../../data/abilities';
import { levelStats } from '../../data/difficulty';
import { errandLines, HALL_SCREEN, hash, laneBoard, laneName, picEl, popOut, questionCard, reactToQuestion, recapLines, say, hallTopicCard, standingsCard, teamsCard, wait } from './cinshow';
import { tn } from '../../npc/speech';
import { isTrueAlly, teamAccepts, teamWeight } from '../../core/friendship';
import { HALL, hallDoorOf, isMeetingRoom, MEETING_MAPS, releaseStanding, walkOutOfMeeting, walkToMeeting } from '../../world/meeting';
import { EXIT_TILES, RECEPTION, SERVICE_TILE } from '../../world/reception';
import { collisionOf, dirTo, moveActor, placeIn, setPathTo, setRouteTo, speedOf } from '../../world/sim';
import { LINEUP } from '../../world/lineup';
import { ROOMS } from '../../world/maps';
import { nearestFree } from '../../world/path';
import { hallMingle } from '../../npc/hallmingle';
import { newChatMemo } from '../../npc/chatter';
import { releaseSeat, seatActor } from '../../world/seats';
import { choose, clockPaused, closeLayer, fade, fmtTime, h, openLayer, toast, topLayer, typeText } from '../dom';
import { setScreenProvider } from '../worldscreen';
import type { DeskHooks } from '../desk';
import { closeTalkLayers, nearHero, type HallCommand, type HallHooks, type HallTalkApi } from '../hall';
import type { MatchUi } from '../matchui';
import { boughtText, cinRankDialog, cinTeamDialog, type Local } from './cin';
import { flowOpen, revealShow, roundCard, splitShow, type FlowCtx } from './cinflow';
import { cinPm } from './cinpm';
import { face } from '../art';
import { useCinLines } from './cinlines';

type Plan = 'idle' | 'going' | 'drawing' | 'back' | 'done';

/** チームの色（くじ・帯の印） */
export const TEAM_CLS: Record<TeamId, string> = { A: 'cin-a', B: 'cin-b', C: 'cin-c' };

/**
 * 会議室の壁の大画面（471×95）：問題・段階と、3 チームの段階ごとの正誤（2026-12-03 本人の決定②：段階の判定は会議室の大画面）。
 * 答えの文は、その部屋のチームのものだけ
 */
function wallBoard(st: CinState, letter: TeamId, v: CinView): HTMLElement {
  const mine = st.teams.find((x) => x.id === letter);
  const lanes = v.lanes.length > 1;
  const rows = (['A', 'B', 'C'] as TeamId[]).map((tm) => {
    const team = st.teams.find((x) => x.id === tm);
    const cells = Array.from({ length: STAGES }, (_, i) => {
      const x = team?.adopted.find((y) => y.stage === i + 1);
      return h('span', { class: `cin-vd ${x ? (x.ok ? 'ok' : 'ng') : ''}` }, x ? (x.ok ? '○' : '×') : '');
    });
    return h('div', { class: `cin-vrow ${TEAM_CLS[tm]}${tm === letter ? ' mine' : ''}` }, h('b', null, tm), ...cells);
  });
  const last = mine?.adopted[mine.adopted.length - 1];
  if (lanes) {
    // 答えが 3 つ：3 つの伏せ字を横に並べ、表は答えごと。ヒントは主人公が見ている答えの物
    const now = mine?.adopted.filter((a) => a.stage === st.stage) ?? [];
    const lnote = st.phase === 'verdict' && now.length ? now.map((a) => `${laneName(a.lane, v.lanes[a.lane]?.len ?? 0)}${a.ok ? '○' : '×'}`).join(' ')
      : st.phase === 'split' ? t(mine?.status === 'split' ? 'cin.wall.split' : 'cin.wall.waitSplit')
        : mine?.status === 'solving' ? t('cin.wall.talk', { n: mine.cands.length }) : mine?.status === 'out' ? t('cin.wall.out') : t('cin.wall.done');
    const mini = (m: string) => h('div', { class: 'cin-wall-mask' }, [...m].map((c) => (c === ' ' ? h('i', { class: 'gap' }) : h('i', { class: c === '○' ? '' : 'open' }, c === '○' ? '' : c))));
    return h('div', { class: 'cin-wall cin-wall-lanes' },
      h('div', { class: 'cin-wall-title' }, h('b', null, t('cin.wall.head', { team: letter })), h('span', null, v.topic ? t('cin.topicIs', { name: v.topic }) : t('cin.wall.q', { n: st.qi + 1, max: topicCount(st), st: st.stage, stages: STAGES })), h('span', null, t('cin.stageSep', { st: st.stage }).replace(/^[\s—-]+|[\s—-]+$/g, '')), h('small', { class: 'cin-wall-note' }, lnote)),
      h('div', { class: 'cin-wall-q' }, ...v.lanes.map((l) => h('div', { class: `cin-wall-lane lc${l.lane}${l.lane === v.lane ? ' sel' : ''}` }, h('b', null, laneName(l.lane, l.len)), mini(l.mask)))),
      laneBoard(st, letter, ''));
  }
  const note = st.phase === 'verdict' && last?.stage === st.stage
    ? t(last.ok ? 'cin.wall.ok' : 'cin.wall.ng', { text: last.text ?? t('cin.noAnswer') })
    : st.phase === 'split' ? t(mine?.status === 'split' ? 'cin.wall.split' : 'cin.wall.waitSplit')
      : mine?.status === 'solving' ? t('cin.wall.talk', { n: mine.cands.length }) : mine?.status === 'out' ? t('cin.wall.out') : t('cin.wall.done');
  // お題（答えのマスと公開ヒント）・第何問・各チームの進み具合を、相談の間ずっと映す（2026-12-04 本人：相談の画面から正誤表を外し、壁のスクリーンへ）
  const mask = h('div', { class: 'cin-wall-mask' }, [...v.mask].map((c) => (c === ' ' ? h('i', { class: 'gap' }) : h('i', { class: c === '○' ? '' : 'open' }, c === '○' ? '' : c))));
  return h('div', { class: 'cin-wall' },
    h('div', { class: 'cin-wall-title' }, h('b', null, t('cin.wall.head', { team: letter })), h('span', null, t('cin.wall.q', { n: st.qi + 1, max: topicCount(st), st: st.stage, stages: STAGES })), h('small', { class: 'cin-wall-note' }, note)),
    v.pic ? picEl(v.pic, 'wall') : null,
    h('div', { class: 'cin-wall-q' }, mask, h('div', { class: 'cin-wall-hints' }, v.hints.map((x, i) => h('span', null, h('b', null, `${i + 1}`), x)))),
    h('div', { class: 'cin-board' }, h('div', { class: 'cin-vrow head' }, h('b', null, ''), ...Array.from({ length: STAGES }, (_, i) => h('span', { class: 'cin-vd head' }, String(i + 1)))), ...rows));
}

/** くじの札（UI 第16便の cn_lot_*。素材が無ければ文字だけ） */
export function lotCard(team: TeamId): HTMLElement {
  return h('div', { class: `cin-lot ${TEAM_CLS[team]}` }, h('small', null, t('cin.lotHead')), h('b', null, team));
}

/** 会議室の前で主人公を呼んでいる人（相談の画面に出す） */
export const callingNow = new Set<CharId>();
let goMeet: ((id: CharId) => void) | null = null;
const setGoMeet = (f: ((id: CharId) => void) | null) => { goMeet = f; };
/** 相談の画面から：少し席を外して、呼んでいる人に会いに行く */
export const meetCaller = (id: CharId) => goMeet?.(id);
let leaveFn: (() => void) | null = null;
/** 相談の画面から：少し席を外す（画面を閉じて立ち上がる。相談は続く） */
export const leaveSeat = () => leaveFn?.();

export function cinHall(slot: MatchSlot, ui: MatchUi): HallHooks {
  callingNow.clear();
  const s = G.state!;
  const st = () => slot.state as CinState;
  // 開示・分け合い・次の案内を、会場の画面が順に見せる（matches/cin.ts の staged。2026-12-23）
  st().staged = true;
  /** 個別チャット（端末）を使うか（2026-12-16 本人「個別チャットは無くしましょう」で既定は使わない。cin.json options.privateChat） */
  const pmOn = cinPrivateChat();
  /** 主人公が相談の画面で見ている答え（会場のやり取りはこの答えについて） */
  const heroLane = () => st().focus?.hero ?? 0;
  const eng = ui.engine;
  const phase = () => st().phase;
  const prep = () => phase() === 'prep';
  /** チーム発表の後の作戦の時間（2026-12-06 本人） */
  const planning = () => phase() === 'plan';
  const npcs = slot.players.filter((p): p is NpcId => p !== 'hero' && !!s.actors[p]?.alive);
  const hashOf = (id: string) => { let x = 11 + st().qi; for (const c of id) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x; };
  /** 相談の画面のチャットに一言を差し込む（いまの問題の、いまの記録の位置に） */
  /** 会って話す場面：今の台詞を読んで、押したら次へ（2026-12-16 本人「タップしてセリフが次に行くように」） */
  const beat = (api: HallTalkApi) => (api.next ? api.next() : wait(900));
  /** 読むのを待つ間に会話が閉じていた（段が替わった）。続きの選ぶ窓は開かない（次のお題の間、画面を塞ぐ。2026-12-25 通し） */
  const gone = (api: HallTalkApi) => !!api.closed?.();
  const chatSay = (who: CharId, text: string, lane?: number) => {
    const v = eng.view(slot.state, 'hero') as CinView;
    // 頭の上の吹き出しの「」を外す（両端がそろっている時だけ。「「かさ」って線も……」の頭の「だけを外して崩していた）
    ((ui.local as Local).said ??= []).push({ who, text: text.replace(/^「([^「」]*)」$/, '$1'), at: v.log.length, q: v.qIndex, ...(lane !== undefined ? { lane } : {}) });
    ui.rerender();
  };
  /** 見た（問い詰めの種。matches/cin.ts の CinSight）。見た人の手として記録する */
  const saw = (by: CharId, who: CharId, withId: CharId | null, kind: 'door' | 'desk' | 'deal' | 'device') => {
    if (by === who || (by !== 'hero' && !s.actors[by]?.alive)) return;
    ui.npc?.(by, { t: 'saw', who, with: withId, kind } satisfies CinMove);
  };
  const near = (a: CharId, b: CharId, d: number) => {
    const x = s.actors[a]?.pos;
    const y = s.actors[b]?.pos;
    return !!x && !!y && x.room === y.room && Math.abs(x.x - y.x) + Math.abs(x.y - y.y) <= d;
  };
  const plan = new Map<NpcId, Plan>();
  const at = new Map<NpcId, number>();
  /** くじを引きに行く時刻（ミリ秒、準備の始まりから）。早い人・遅い人がばらける */
  const drawAt = (id: NpcId) => 1200 + (hashOf(id) % 17) * 1200;
  const nm = (id: CharId) => shortName(s, id);
  // 人ごとの台詞に場面の札（何問目・点差・約束など）を渡す（ui/games/cinlines.ts）。競技が終わったら外す
  const offLines = useCinLines(s, st, nm);
  const team = (id: CharId) => st().team[id] as TeamId | undefined;
  const deskSpot = (id: NpcId) => ({ x: SERVICE_TILE.x + ((hashOf(id) % 3) - 1), y: SERVICE_TILE.y });
  /**
   * 問題の合間に、別チームの NPC が自分から主人公へ持ちかける（2026-12-03 本人「積極的に、でも積極すぎない、いい塩梅で」）。
   * 1 問の合間に 1〜2 人。選ぶのは主導性・支配欲・欲・主人公への信用と、チームの点の差（負けている側ほど組みたがる）。
   * deal＝組もう、info＝軽い誘い（先に分かった方が教える。仕組みは deal と同じ約束）、rival＝組む気はなく牽制だけ
   */
  type Pitch = 'deal' | 'info' | 'rival';
  const pitched = new Set<string>();
  const pitchPlan = new Map<number, Map<NpcId, Pitch>>();
  const teamPts = (x: TeamId) => st().teams.find((y) => y.id === x)?.members.reduce((a, m) => a + (st().pts[m] ?? 0), 0) ?? 0;
  const pitchesNow = (): Map<NpcId, Pitch> => {
    const qi = st().qi;
    const mine = team('hero');
    if (!mine) return new Map();
    let pl = pitchPlan.get(qi);
    if (pl) return pl;
    pl = new Map();
    const scored = npcs.filter((id) => s.actors[id]?.alive && !!team(id) && team(id) !== mine).map((id) => {
      const ps = NPC_BY_ID[id]?.personality;
      const r = rel(s, id, 'hero');
      const behind = teamPts(mine) - teamPts(team(id)!);
      const sc = ((ps?.initiative ?? 50) / 100) * 0.5 + ((ps?.dominance ?? 50) / 100) * 0.2 + ((ps?.greed ?? 50) / 100) * 0.15 + (r.trust - 50) / 100 + (isTrueAlly(s, id) ? 0.5 : 0) + (behind > 0 ? 0.15 : 0) + ((hash(`pitch:${id}:${qi}`) % 100) / 100) * 0.35;
      return { id, sc, r, ps, behind };
    }).sort((a, b) => b.sc - a.sc);
    const k = 1 + (hash(`pitch:${qi}:${s.day}`) % 2);
    for (const x of scored) {
      if (pl.size >= k || x.sc < 0.5) break;
      const dealt = dealsOf(st(), x.id).includes('hero');
      const rival = x.r.trust < 40 || (x.behind < -2 && (x.ps?.dominance ?? 50) >= 60);
      if (dealt && !rival) continue;
      pl.set(x.id, rival || dealt ? 'rival' : (x.ps?.greed ?? 50) >= 60 || x.r.trust < 55 ? 'info' : 'deal');
    }
    pitchPlan.set(qi, pl);
    return pl;
  };
  const wantsDeal = (id: NpcId) => !pitched.has(`${st().qi}:${id}`) && !!team('hero') && !!team(id) && team(id) !== team('hero') && pitchesNow().has(id);

  // ---------- NPC の動き ----------
  // ホールでの立ち位置と立ち話（npc/hallmingle.ts。本人の試遊の指摘 2026-12-03：団子にしない・チームの仲間や別のチームに話しかける・密約は「…」だけ）
  /** いま主人公へ話しに来ている人（同時に 1 人まで。ほかの人は自分の立ち位置で待つ） */
  let coming: NpcId | null = null;
  const mingle = hallMingle(s, {
    ids: () => npcs.filter((id) => s.actors[id]?.alive),
    key: () => `cin:${st().qi}:${prep() ? 'prep' : planning() ? 'plan' : 'break'}`,
    // 準備の間はまだくじを引いていない人がいるので、チームでは分けない（引くたびに全員の位置が変わらないように）
    teamOf: (id) => (prep() ? undefined : team(id)),
    start: () => planning(),
    memo: slotMem(slot, 'cinChat', newChatMemo),
    speed: (id) => npcSpeed(id),
    free: (id) => !inQuestion() && id !== coming && (plan.get(id) ?? (team(id) ? 'done' : 'idle')) !== 'going' && plan.get(id) !== 'drawing' && plan.get(id) !== 'back' && (s.actors[id].busyUntil ?? 0) <= s.simTime,
  });
  /** 成立した密約（NPC どうし）は、2 人が顔を寄せて「…」 */
  let dealsSeen = st().deals.length;
  const watchDeals = () => {
    const ds = st().deals;
    for (let i = dealsSeen; i < ds.length; i++) {
      if (ds[i].a === 'hero' || ds[i].b === 'hero') continue;
      mingle.secret(ds[i].a as NpcId, ds[i].b as NpcId);
      // 顔を寄せる 2 人を、近くにいた人が見ている（噂の元。問い詰めの種）
      const a = ds[i].a, b = ds[i].b;
      for (const o of [...npcs, 'hero' as CharId]) if (o !== a && o !== b && (near(o, a, 8) || near(o, b, 8))) { saw(o, a, b, 'deal'); saw(o, b, a, 'deal'); }
    }
    dealsSeen = ds.length;
  };
  /** インサイトの間の NPC の歩く速さ（ふだんの 8 割。12-04 本人の実機「NPC の動きも早い」。会場の中を行き来する回数が多く、せかせかして見えた） */
  const npcSpeed = (id: CharId) => speedOf(id) * 0.8;
  const move = (dt: number) => {
    watchPhase();
    watchDevice();
    if (inQuestion()) { moveQuestion(dt); return; }
    // チーム発表の間は、スクリーンの前に並んだまま
    if (performance.now() < lineupUntil) return;
    watchDeals();
    if (coming && (!wantsCome(coming) || !s.actors[coming]?.alive || s.actors[coming].pos.room !== s.actors.hero.pos.room)) coming = null;
    // 休憩の小さな出来事の人は、組む話の持ちかけより先に来る
    const rn = restNow()?.npc;
    if (rn && coming !== rn && restPending(rn) && s.actors[rn].pos.room === s.actors.hero.pos.room && (s.actors[rn].busyUntil ?? 0) <= s.simTime && !mingle.busy(rn)) coming = rn;
    if (!coming) {
      const hero = s.actors.hero.pos;
      coming = npcs.filter((id) => (plan.get(id) === 'done' || phase() === 'break' || planning()) && wantsCome(id) && s.actors[id].pos.room === hero.room && (s.actors[id].busyUntil ?? 0) <= s.simTime && !mingle.busy(id))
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
      // 個別チャットの約束で受付へ（休憩中も）
      if (errands.get(id)?.pm && runErrand(id, dt)) continue;
      // 休憩：会議室に残っている人はホールへ
      if (isMeetingRoom(a.pos.room)) { const sp = mingle.spotOf(id); walkOutOfMeeting(s, a, dt, sp ? { x: sp.x, y: sp.y } : undefined); continue; }
      // 主人公に話がある人は近づいてくる（同時に 1 人まで）
      if (id === coming && (a.busyUntil ?? 0) <= s.simTime) {
        const hero = s.actors.hero.pos;
        if (a.seat) releaseSeat(s, id);
        if (!a.path.length && !a.step && Math.abs(a.pos.x - hero.x) + Math.abs(a.pos.y - hero.y) > 1) setPathTo(s, a, hero.x + (a.pos.x <= hero.x ? -1 : 1), hero.y);
        if (!a.step && !a.path.length) a.pos.dir = dirTo(a.pos.x, a.pos.y, hero.x, hero.y);
        moveActor(s, a, dt, npcSpeed(id));
      } else if (p === 'going' || p === 'drawing' || p === 'back' || a.pos.room !== HALL) moveActor(s, a, dt, npcSpeed(id));
      else mingle.step(id, dt);
      // くじを引いてホールへ戻った人は、しばらく話してから準備完了（全員そろえば締切の前に次へ）
      // 休憩に話しかけに来る人は、話し終えるまで準備完了にしない（休憩の締切が来れば、話さずに次へ）
      if (p === 'done' && ui.release && !restPending(id) && el > (prep() ? 45_000 : planning() ? 55_000 : 30_000) + (hashOf(id) % 10) * 800 && (eng.waiting?.(slot.state) ?? []).includes(id)) ui.release(id);
    }
  };
  const approach = (exclude: NpcId[] = []): NpcId | null => {
    // 個別チャットで約束して受付で待っている人は、主人公が来たら声をかける（問題の間も休憩中も）
    if (pmFace && !exclude.includes(pmFace) && errands.get(pmFace)?.pm && errands.get(pmFace)!.arrived && s.actors.hero.pos.room === RECEPTION && nearHero(pmFace, 2)) return pmFace;
    // 約束した相手が別の用事（ヒントを買うなど）で受付にいる：そのまま会う
    if (faceQueued && !exclude.includes(faceQueued) && s.actors.hero.pos.room === RECEPTION && s.actors[faceQueued]?.pos.room === RECEPTION && nearHero(faceQueued, 2)) { pmFace = faceQueued; faceQueued = null; return pmFace; }
    if (inQuestion()) {
      // 受付で偶然：用事で来ていた別チームの人と鉢合わせる（声をかけるかは仲と人しだい。段階ごとに 1 人 1 回）
      if (s.actors.hero.pos.room === RECEPTION && team('hero')) {
        for (const [id, r] of errands) {
          const key = `${st().qi}:${st().stage}:${id}`;
          if (exclude.includes(id) || chanceSeen.has(key) || !r.arrived || r.pm || s.actors[id]?.pos.room !== RECEPTION || !team(id) || team(id) === team('hero') || !nearHero(id, 3)) continue;
          chanceSeen.add(key);
          const rr = rel(s, id, 'hero');
          if ((hash(`chance:${key}`) % 100) / 100 < 0.45 + rr.like / 150 + rr.trust / 400) { chancePend = id; return id; }
        }
      }
      // 会議室の前で待っている人は、主人公が出てきたら声をかける
      for (const id of callingNow) if (!exclude.includes(id as NpcId) && holding(id as NpcId) && s.actors.hero.pos.room === s.actors[id as NpcId].pos.room && nearHero(id as NpcId, 4)) return id as NpcId;
      return null;
    }
    // 休憩の小さな出来事の人が先（組む話の持ちかけより前に）
    const rn = restNow()?.npc;
    if (rn && !exclude.includes(rn) && restPending(rn) && nearHero(rn, 2)) return rn;
    for (const id of npcs) if (!exclude.includes(id) && wantsCome(id) && nearHero(id, 2)) return id;
    return null;
  };

  // ---------- 会話 ----------
  /**
   * この競技の中で 2 人の間にあったこと（密約・答えを伝えた・1 文字）を踏まえた一言。無ければ null
   * （2026-12-03 本人：約束どおり答えを教えてもらった後なのに「違うチームだね」と初対面のように言われた）
   */
  const ctxLine = (npc: NpcId, fresh = false): string | null => {
    const S = st();
    const shown = (q: number) => q < S.qi || S.phase === 'reveal' || S.phase === 'break' || S.phase === 'done';
    // 終わった問題の約束の結果（いちばん新しい物）
    const out = [...(S.dealOut ?? [])].reverse().find((o) => shown(o.q) && ((o.from === npc && o.to === 'hero') || (o.from === 'hero' && o.to === npc)));
    // この問題で、まだ答えが出ていないうちのやり取り
    const tipIn = S.tips.find((x) => x.q === S.qi && x.from === npc && x.to === 'hero' && !x.held);
    const tipOut = S.tips.find((x) => x.q === S.qi && x.from === 'hero' && x.to === npc);
    const giftIn = (S.gifts ?? []).find((x) => x.q === S.qi && x.from === npc && x.to === 'hero' && !x.held);
    const giftOut = (S.gifts ?? []).find((x) => x.q === S.qi && x.from === 'hero' && x.to === npc);
    // このお題でヒントをやり取りした相手：もらった側はお礼、渡した側は「使えた？」（2026-12-10 本人：教えてくれたのに「交換しない？」は不自然）
    const xIn = (S.xhints ?? []).some((x) => x.q === S.qi && x.from === npc && x.to === 'hero');
    const xOut = (S.xhints ?? []).some((x) => x.q === S.qi && x.from === 'hero' && x.to === npc);
    if (!tipIn && !tipOut && !giftIn && !giftOut && (xIn || xOut)) return tn(`cin.talk.t.${xOut ? 'hintGot' : 'hintGiven'}`, npc);
    const key = tipIn && !shown(tipIn.q) ? 'tipGiven' : tipOut && !shown(tipOut.q) ? 'tipGot' : giftIn ? 'giftGiven' : giftOut ? 'giftGot'
      : out ? (out.from === npc ? ({ kept: 'keptPast', lied: 'liedPast', missed: 'missedPast' } as const)[out.kind] : ({ kept: 'heroKeptPast', lied: 'heroLiedPast', missed: 'heroMissedPast' } as const)[out.kind])
        : dealsOf(S, 'hero').includes(npc) && !fresh ? 'dealOpen' : null;
    return key ? tn(`cin.talk.ctx.${key}`, npc) : null;
  };
  /**
   * お題の進み具合（何問目か・前の問題の正誤・チームの点差）に合わせた一言。第 2 問から（2026-12-03 本人：第 3 問でも最初と同じあいさつ）。
   * 合う物がいくつかある時は、人と問題ごとに決まった乱数で 1 つ選ぶ（同じ人に何度話しても同じ）
   */
  const progLine = (npc: NpcId): string | null => {
    const S = st();
    const me = team('hero');
    const them = team(npc);
    if (!me || !them) return null;
    const done = S.phase === 'break' ? S.qi : S.phase === 'reveal' || S.phase === 'done' ? S.qi + 1 : S.qi;
    if (done < 1) return null;
    const last = done - 1;
    const got = (x: TeamId) => (S.teams.find((y) => y.id === x)?.gained[last] ?? 0) > 0;
    const total = (x: TeamId) => S.teams.find((y) => y.id === x)?.members.reduce((a, m) => a + (S.pts[m] ?? 0), 0) ?? 0;
    const left = topicCount(S) - done;
    const opts: [string, Record<string, number>?][] = [];
    if (me === them) opts.push([got(me) ? 'sameGot' : 'sameMiss']);
    else {
      if (got(them) && !got(me)) opts.push(['theyGot']);
      else if (got(me) && !got(them)) opts.push(['heroGot']);
      else if (!got(me) && !got(them)) opts.push(['allMiss']);
      const d = total(them) - total(me);
      opts.push([Math.abs(d) <= 2 ? 'even' : d > 0 ? 'theyLead' : 'heroLead']);
    }
    if (left === 1) opts.push(['last']);
    else if (left > 1) opts.push(['mid', { n: left }]);
    const [k, vars] = opts[hash(`${npc}:${done}:prog`) % opts.length];
    return tn(`cin.talk.p.${k}`, npc, vars);
  };
  /**
   * チームの話（2026-12-10 本人「受付で会う小イベントがつまらない。チームの誰かの不満とか、誰かが強いとか。インサイトの進み具合で話が変わるように」）。
   * 点の並び・推理信用度・外れた報告・主人公とのやり取りから、言えることを集めて 1 つ選ぶ（人・お題・ラウンドごとに決まる）
   */
  const teamLine = (npc: NpcId): string | null => {
    const S = st();
    const me = team('hero');
    const them = team(npc);
    if (!me || !them) return null;
    const tot = (id: TeamId) => S.teams.find((y) => y.id === id)?.members.reduce((a, m) => a + (S.pts[m] ?? 0), 0) ?? 0;
    const order = S.teams.map((x) => x.id).sort((a, b) => tot(b) - tot(a));
    const scored = S.teams.some((x) => tot(x.id) > 0);
    const rank = (id: TeamId) => order.indexOf(id);
    const gave = (a: CharId, b: CharId, past = false) => [...(S.xhints ?? []), ...S.tips, ...(S.gifts ?? [])].some((x) => x.from === a && x.to === b && (!past || x.q < S.qi));
    const cred = (m: CharId) => S.credit[m] ?? 50;
    const membersOf = (id: TeamId, not: CharId[]) => S.teams.find((x) => x.id === id)?.members.filter((m) => !not.includes(m)) ?? [];
    // 外れたヒントを報告した人（答え合わせの済んだ物だけ）
    const misled = (m: CharId) => S.reports.some((r) => r.who === m && r.truth === false);
    const opts: [string, Record<string, string>?][] = [];
    const starOf = (ms: CharId[], min: number) => [...ms].sort((a, b) => cred(b) - cred(a)).find((m) => cred(m) >= min);
    const gripeOf = (ms: CharId[]) => ms.find(misled) ?? [...ms].sort((a, b) => cred(a) - cred(b)).find((m) => cred(m) <= 42);
    if (me !== them) {
      const close = gave('hero', npc) || gave(npc, 'hero') || dealsOf(S, 'hero').includes(npc);
      if (close && scored && rank(me) <= 1 && rank(them) <= 1) opts.push(['goodPair'], ['goodPair']);
      if (gave('hero', npc, true)) opts.push(['thanks']);
      const ms = membersOf(them, [npc]);
      const star = starOf(ms, 58);
      if (star) opts.push(['mateStar', { name: nm(star) }]);
      const grip = gripeOf(ms);
      if (grip && grip !== star) opts.push(['mateGripe', { name: nm(grip) }]);
      if (scored && rank(them) === 0 && tot(them) > tot(order[1])) opts.push(['teamTop']);
      if (scored && rank(them) === order.length - 1 && tot(them) < tot(order[order.length - 2])) opts.push(['teamLow']);
      const hs = starOf(membersOf(me, ['hero']), 60);
      if (hs) opts.push(['heroMateStar', { name: nm(hs) }]);
    } else {
      const ms = membersOf(me, [npc, 'hero']);
      const star = starOf(ms, 56);
      if (star) opts.push(['sameStar', { name: nm(star) }]);
      const grip = gripeOf(ms);
      if (grip && grip !== star) opts.push(['sameGripe', { name: nm(grip) }]);
    }
    if (!opts.length) return null;
    const [k, vars] = opts[hash(`${npc}:${S.qi}:${S.stage}:tt`) % opts.length];
    return tn(`cin.talk.t.${k}`, npc, vars);
  };
  const baseChat = (npc: NpcId): string => {
    const me = team('hero');
    const them = team(npc);
    if (!them) return tn('cin.talk.notDrawn', npc);
    if (!me) return tn('cin.talk.theyDrew', npc, { team: them });
    if (me === them) return tn(rel(s, npc, 'hero').trust >= 55 ? 'cin.talk.sameGood' : 'cin.talk.sameSolo', npc);
    return tn(rel(s, npc, 'hero').trust >= 50 ? 'cin.talk.otherFriendly' : 'cin.talk.otherCold', npc);
  };
  /** この手の競技が得意か（その人の強さのとおり。誰と組むかを決める材料になる）：0 好き・1 人並み・2 苦手 */
  const skillIdx = (npc: NpcId) => { const x = matchSkill('cin', NPC_BY_ID[npc]?.stats ?? NPC_BY_ID.npc_02_kanzaki.stats); return x >= 0.62 ? 0 : x < 0.45 ? 2 : 1; };
  /** 準備・作戦の時間だけ：得意かどうかの話（2 回目に聞いても「それ以上の話は出てこなかった」になっていた） */
  const skillLine = (npc: NpcId): string | null => (prep() || planning() ? tn(`cin.warm.self.${skillIdx(npc)}`, npc) : null);
  /** 休憩の「聞く」で最後に返した一言（同じ一言を返すと、押しても何も起きないように見える。12-21 代理通しの指摘） */
  const lastChat = new Map<NpcId, string>();
  const chatLine = (npc: NpcId): string => {
    const prev = lastChat.get(npc);
    const cands = [ctxLine(npc) ?? progLine(npc), teamLine(npc), baseChat(npc), skillLine(npc)].filter((x): x is string => !!x);
    const line = cands.find((x) => x !== prev) ?? t('cin.talk.noMore', { name: nm(npc) });
    lastChat.set(npc, line);
    return line;
  };
  /** 組む：別チームの人と約束（見返りは競技の後） */
  const offerDeal = async (npc: NpcId, api: HallTalkApi, fromNpc: boolean) => {
    if (gone(api)) return;
    if (!team('hero') || !team(npc)) { api.say(tn('cin.deal.afterDraw', npc)); return; }
    if (team('hero') === team(npc)) { api.say(tn('cin.deal.sameTeam', npc)); return; }
    const pay = await choose<string | null>(t('cin.deal.title', { name: nm(npc) }), h('div', null, h('div', null, t('cin.deal.what')), h('div', { class: 'dim small' }, t('cin.deal.note'))), [
      { label: t('cin.deal.payNone'), value: 'none', kind: 'primary' },
      { label: t('cin.deal.payPieces', { n: 2 }), value: 'p2' },
      { label: t('cin.deal.payMedal'), value: 'medal' },
      { label: fromNpc ? t('cin.deal.decline') : t('common.cancel'), value: null },
    ], { pauses: false, cancel: null });
    if (!pay) { if (fromNpc) api.say(tn('cin.deal.declined', npc)); return; }
    const r = rel(s, npc, 'hero');
    // その日に要る尊敬か、その人に要る友好度を超えていれば、基本は受ける（2026-12-06 本人：パズル 1 位なら DAY1 は 1 周目の全員と組める。2026-12-24 本人：友好度でも）
    const ready = r.hostility < 40 && teamAccepts(s, npc, 'cinDeal');
    const score = (isTrueAlly(s, npc) || ready ? 100 : r.trust + r.like / 4 + Math.min(0, teamWeight(s, npc)) * 15) + (pay === 'p2' ? 12 : pay === 'medal' ? 16 : 0) + (fromNpc ? 30 : 0) + ((hash(`${npc}:${st().qi}:${phase()}:deal`) % 100) / 100 - 0.5) * 16;
    // 揺れは、同じ場面では同じ（断られた直後に同じ条件で押し直すと、何度目かで通っていた。2026-12-24 通しの点検）。見返りを上げれば変わる
    // 断られた理由と、どうすれば組めるかを添える（初めての人は、何人に頼んでも断られる訳が分からなかった。2026-12-25 通しの確認）
    if (score < 55) { api.say(tn('cin.deal.no', npc)); toast(t(pay === 'none' ? 'cin.deal.noPay' : 'cin.deal.noWhy')); return; }
    if (eng.validate(slot.state, 'hero', { t: 'deal', to: npc })) {
      ui.submit({ t: 'deal', to: npc, pay: pay === 'p2' ? { by: 'hero', pieces: 2 } : pay === 'medal' ? { by: 'hero', medal: true } : undefined });
      Sound.se('confirm');
      api.say(tn('cin.deal.yes', npc));
      for (const o of npcs) if (o !== npc && near(o, 'hero', 8)) saw(o, 'hero', npc, 'deal');
    }
  };
  // 用事で出ている人には「どこ行くの？」だけ（本当のことを言うとは限らない）
  /** 問題の間の会話：1 文字を頼む・教える（どちらも 1 問に 1 回。受けるかは相手しだい） */
  const questionTalk = (npc: NpcId): HallCommand[] => {
    const out: HallCommand[] = [];
    if (holding(npc)) out.push({ label: t('cin.call.cmd'), head: 'ask', run: async (api) => { await hearCaller(npc, api); } });
    const r = errands.get(npc);
    if (r) out.push({ label: t('cin.where.cmd'), head: 'ask', run: (api) => api.say(tn(errandKey(npc, r.kind, r.lie, `${st().qi}:${st().stage}`), npc)) });
    else out.push({ label: t('cin.cmd.chat'), head: 'ask', run: (api) => api.say(qChatLine(npc)) });
    // 教えてもらう（2026-12-19 本人「呼び出した相手にヒントを聞けるように」）：答え・1 文字・ヒント・考えている案のどれを、本当か嘘か、教えるかは相手しだい
    if (askable(npc)) out.push({ label: t('cin.askInfo.cmd'), head: 'ask', hint: askedInfo.has(`${st().qi}:${st().stage}:${npc}`) ? t('cin.askInfo.asked') : t('cin.askInfo.cmdHint'), disabled: askedInfo.has(`${st().qi}:${st().stage}:${npc}`), run: (api) => askInfo(npc, api) });
    // 会って話している別チームの人に教える：答え（当てた答え・「これだと思う」答え）・1 文字・ヒント（2026-12-16 本人「呼び出して教える」）。
    // 答えの色ごとに選ぶ（前は今見ている答えだけを見ていて、赤を教えると青・緑が出なくなることがあった）
    if ([0, 1, 2].some((l) => giveOpts(npc, l).length)) out.push({ label: t('cin.give.cmd'), head: 'tell', hint: t('cin.give.hint'), run: (api) => giveFlow(npc, api) });
    // 組む（お題の最中も。2026-12-04 本人）
    if (eng.validate(slot.state, 'hero', { t: 'deal', to: npc })) out.push({ label: t('cin.cmd.deal'), head: 'deal', hint: t('cin.deal.hintQ'), run: (api) => offerDeal(npc, api, false) });
    return out;
  };
  const qChatLine = (npc: NpcId): string => {
    // このお題のやり取り・前の約束の結果が先。「組んでいる」だけの一言は、チームの話の後
    const c = ctxLine(npc, true);
    if (c) return c;
    // チームの話（強い人・不満・順位・主人公とのやり取り）を多めに
    if (hash(`${npc}:${st().qi}:${st().stage}:tq`) % 3 !== 0) { const tl = teamLine(npc); if (tl) return tl; }
    // 第 2 問からは、進み具合・点差の話も混ぜる（同じ人には段階ごとに決まった方）
    if (hash(`${npc}:${st().qi}:${st().stage}:qc`) % 2 === 0) { const p = progLine(npc); if (p) return p; }
    const dl = ctxLine(npc);
    if (dl) return dl;
    const tm = cinTeamOf(st(), npc);
    return tn(tm?.status === 'solved' ? 'cin.talk.q.solved' : tm?.status === 'split' ? 'cin.talk.q.split' : 'cin.talk.q.solving', npc);
  };
  /** 教えてもらえる相手か（お題の最中・別のチーム・主人公のチームにまだ解いている答えがある） */
  const askable = (npc: NpcId) => phase() === 'answer' && !!team('hero') && !!team(npc) && team(npc) !== team('hero') && (cinTeamOf(st(), 'hero')?.lanes ?? []).some((l) => l.status === 'solving');
  /** 聞いた（お題:ラウンド:人。同じラウンドに同じ人へは 1 回） */
  const askedInfo = { has: (k: string) => !!st().askedInfo?.includes(k), add: (k: string) => { (st().askedInfo ??= []).push(k); } };
  /**
   * 教えてもらう（仮の決め、2026-12-19）。教えるかは友好度・信用・道徳心・欲・組んでいるか・このお題で主人公から何かもらったかで決まる。
   * 何を教えるか：相手のチームが当てた答えなら答え（渡したくない人は 1 文字だけ）、まだなら自分のチームのヒント、無ければ考えている案。
   * 嘘（違う答え・違うヒント・外れの案）もある：道徳心が低い・欲が強い・主人公を信用していない人ほど。1 文字は本物だけ。
   * 嘘かどうかは答え合わせで分かり、主人公から相手への信頼に残る（core/cin_help.ts。主人公への補正は無い）
   */
  const askInfo = async (npc: NpcId, api: HallTalkApi) => {
    const S = st();
    const mine = cinTeamOf(S, 'hero');
    if (!mine || !askable(npc)) return;
    const open = [0, 1, 2].filter((l) => mine.lanes[l]?.status === 'solving');
    const lane = open.length === 1 || mine.lanes.length === 1 ? open[0] : await choose<number | null>(t('cin.askInfo.title', { name: nm(npc) }), h('div', { class: 'small dim' }, t('cin.askInfo.laneNote')), [
      ...[0, 1, 2].map((l) => ({ label: t('cin.give.laneLabel', { lane: laneName(l) }), value: l as number | null, disabled: !open.includes(l), kind: l === (open.includes(heroLane()) ? heroLane() : open[0]) ? ('primary' as const) : undefined })),
      { label: t('common.cancel'), value: null },
    ], { pauses: false, cancel: null });
    if (lane === null || lane === undefined || !askable(npc)) return;
    const key = `${st().qi}:${st().stage}:${npc}`;
    if (askedInfo.has(key)) return;
    askedInfo.add(key);
    const r = rel(s, npc, 'hero');
    const ps = NPC_BY_ID[npc]?.personality;
    const dealt = dealsOf(st(), npc).includes('hero');
    const their = cinTeamOf(st(), npc);
    const solvedL = their?.lanes[lane]?.status === 'solved';
    // このお題で主人公から何かもらっていれば、返したくなる
    const gotFromHero = [...st().tips, ...(st().gifts ?? []), ...(st().xhints ?? [])].some((x) => x.q === st().qi && x.from === 'hero' && x.to === npc);
    const { p, lie, never } = askOdds(r, { morality: ps?.morality ?? 50, greed: ps?.greed ?? 50, ally: isTrueAlly(s, npc), deal: dealt, bond: bondOf(st(), npc, 'hero'), gotFromHero, solved: solvedL, scheming: ps?.scheming, honesty: ps?.honesty, principled: principled(npc) });
    const roll = (hash(`${npc}:askInfo:${key}`) % 1000) / 1000;
    if (never || roll >= p) { api.say(tn('cin.ask1.no', npc)); adjustRel(s, 'hero', npc, { like: -1 }); return; }
    const lies = (hash(`${npc}:askLie:${key}`) % 1000) / 1000 < lie;
    const qq = cinLaneQuestion(st(), lane);
    const nv = cinView(st(), npc, lane);
    const send = (mv: CinMove): boolean => {
      if (!eng.validate(slot.state, npc, mv)) return false;
      if (ui.npc) ui.npc(npc, mv); else eng.submit(slot.state, npc, mv);
      Sound.se('notice');
      return true;
    };
    // 合わない言葉（嘘に使う）：伏せ字に合う候補のうち、正解でない物
    const wrongWord = () => nv.cands0.map((c) => c.t).filter((x) => !isRight(qq, x)).sort((a, b) => hash(`${a}:${key}`) - hash(`${b}:${key}`))[0];
    if (solvedL) {
      const ans = their?.adopted.find((x) => x.ok && x.lane === lane)?.text ?? qq.answer;
      // 答えそのものを渡すのは重い：渡したくない人は 1 文字だけ（組んでいる相手・とても仲がいい相手には答え）
      const whole = dealt || r.like >= 40 || roll < p * 0.5;
      if (!whole && eng.validate(slot.state, npc, { t: 'gift', to: 'hero', lane })) {
        send({ t: 'gift', to: 'hero', lane });
        // 目の前で言われたので、その場で届く（会議室の前まで持って来させない）
        if (eng.validate(slot.state, 'hero', { t: 'meet', from: npc })) ui.submit({ t: 'meet', from: npc });
        const g = (st().gifts ?? []).filter((x) => x.to === 'hero' && x.from === npc).pop();
        api.say(tn('cin.ask1.yes', npc, { n: (g?.idx ?? 0) + 1, ch: g?.ch ?? '' }));
        return;
      }
      const text = lies ? wrongWord() ?? ans : ans;
      if (send({ t: 'xtell', to: 'hero', text, face: true, lane, at: atNow(npc) })) { api.say(tn('cin.askInfo.sure', npc, { text })); return; }
    } else {
      const real = nv.clueMode ? nv.hints[nv.stage - 1] ?? null : nv.bought;
      if (real) {
        const fake = nv.clueMode ? lieTags(nv.cands0, nv.hints.filter((x): x is string => !!x))[hash(`${npc}:askFake:${key}`) % 3] : nv.reportChoices.find((x) => x !== real);
        const text = lies && fake ? fake : real;
        if (send({ t: 'xhint', to: 'hero', text, face: true, lane, at: atNow(npc) })) { api.say(tn('cin.askInfo.hint', npc, { text })); return; }
      }
      // ヒントを渡せない時は、今考えている案（チームの暫定か、一番支持の多い候補）
      const lead = their?.lanes[lane]?.pick ? their.cands.find((c) => c.id === their.lanes[lane].pick!.cid)?.text : [...(their?.cands ?? [])].filter((c) => c.lane === lane && !c.out).sort((a, b) => Object.keys(b.support).length - Object.keys(a.support).length)[0]?.text;
      const text = lies ? [...(their?.cands ?? [])].filter((c) => c.lane === lane && c.text !== lead && !isRight(qq, c.text)).map((c) => c.text)[0] ?? wrongWord() ?? lead : lead;
      // わざと別の案を言った時だけ嘘の印（考えていた案が外れただけなら嘘ではない）
      if (text && send({ t: 'xtell', to: 'hero', text, face: true, lane, at: atNow(npc), ...(lies && text !== lead ? { lie: true } : {}) })) { api.say(tn('cin.askInfo.think', npc, { text })); return; }
    }
    api.say(tn('cin.askInfo.none', npc));
  };
  const talk = (npc: NpcId): HallCommand[] => inQuestion() ? questionTalk(npc) : [
    { label: t('cin.cmd.chat'), head: 'ask', run: (api) => api.say(chatLine(npc)) },
    {
      label: dealsOf(st(), 'hero').includes(npc) ? t('cin.cmd.dealDone') : t('cin.cmd.deal'), head: 'deal',
      disabled: dealsOf(st(), 'hero').includes(npc),
      hint: t('cin.deal.hint'),
      run: (api) => offerDeal(npc, api, false),
    },
  ];
  const opening = async (npc: NpcId, api: HallTalkApi) => {
    if (npc === pmFace) {
      faceMet(npc);
      const p = provePend?.npc === npc ? provePend : null;
      if (p?.mode === 'rival' && p.rival) {
        // ほかの人も呼ばれていた：気まずい鉢合わせ。どちらを選ぶかは、その人の気持ちしだい
        api.say(tn('cin.pm.face.proveRival', npc, { name: nm(p.rival) }));
        if (s.actors[p.rival]?.pos.room === s.actors.hero.pos.room) say(s, p.rival, '…', 3600);
        const score = (x: CharId) => rel(s, npc, x).like + rel(s, npc, x).trust / 4;
        endProve(p, score('hero') + (hash(`${npc}:${p.rival}:${st().qi}`) % 15) >= score(p.rival) + 7 ? 'rivalWin' : 'rivalLose');
      } else if (p) { api.say(tn('cin.pm.face.proveOk', npc)); endProve(p, 'ok'); }
      else {
        // 受付で会うのは大きな賭け（2026-12-06 本人「かなり大きなリスクを背負う大イベント」）：人ごとの緊張の一言 → 人が来る／相手が迷う／腹をくくる
        api.say(tn('cin.pm.face.tense', npc));
        await beat(api);
        const go = await faceRisk(npc, api);
        // 約束どおり会えたら、会った時だけの取り引き（ヒントそのものを見せ合う）を向こうから持ちかける（2026-12-05 本人：会えたのに何も起きない）
        if (go) {
          await faceTrade(npc, api);
          await beat(api);
          api.say(tn('cin.pm.face.bye', npc));
        }
      }
      return;
    }
    if (inQuestion() && holding(npc)) { await hearCaller(npc, api); return; }
    // 休憩の小さな出来事（2026-12-18 本人）：呼び出しのやり取りの話 → 人となりの話
    if (restPending(npc)) {
      await restEvent(npc, api);
      if (gone(api) || !wantsDeal(npc)) return;
      await beat(api);
    } else if (!inQuestion() && thanksDue.has(npc)) {
      // 休憩：さっき助けてもらった（嘘をつかれた）人から、ひとこと
      const tl = thanksLine(npc);
      if (tl) { api.say(tl); if (!wantsDeal(npc)) return; await beat(api); }
    }
    if (chancePend === npc) {
      // 受付で偶然：一言の後は、会って話す時の札（ヒントや答えのやり取り）がそのまま使える。居合わせた人には見られる
      chancePend = null;
      const r = rel(s, npc, 'hero');
      api.say(tn(`cin.meet.chance.${r.like <= -10 || r.wary >= 45 ? 2 : hash(`${npc}:${st().qi}`) % 2}`, npc));
      // 偶然会った時は、そのままチームの話をひとこと（嫌っている相手にはしない）
      if (r.like > -10) { const tl = inQuestion() ? teamLine(npc) ?? ctxLine(npc) : null; if (tl) { await beat(api); api.say(tl); } }
      const room = s.actors.hero.pos.room;
      for (const m of npcs) if (m !== npc && s.actors[m]?.pos.room === room) { if (team(m) === team('hero')) saw(m, 'hero', npc, 'desk'); else if (team(m) === team(npc)) saw(m, npc, 'hero', 'desk'); }
      return;
    }
    if (inQuestion() && knockWith === npc) { api.say(tn(knockFrom === 'hero' ? 'cin.knock.come' : 'cin.knock.call', npc)); await oweAsk(npc, api); return; }
    if (gone(api) || !wantsDeal(npc)) return;
    const kind = pitchesNow().get(npc) ?? 'deal';
    pitched.add(`${st().qi}:${npc}`);
    api.say(tn(`cin.pitch.${kind}`, npc));
    if (kind !== 'rival') await offerDeal(npc, api, true);
  };

  // ---------- 受付（くじ） ----------
  const desk: DeskHooks = {
    items: () => {
      // 相談の間は、次の段階のヒントを受付で買える（自分だけが先に読める。チームへの報告は会議室で）
      if (phase() === 'answer' && team('hero')) {
        const v = eng.view(slot.state, 'hero') as CinView;
        const why = v.bought ? t('cin.bought') : v.teamStatus !== 'solving' ? t('cin.desk.solved') : !v.clueMode && v.stage >= STAGES ? t('cin.noBuyLast') : !v.canBuy ? t('cin.noBuy') : s.actors.hero.pieces < CIN.approved.hintCost ? t('cin.noPieces') : undefined;
        // 伏せ字を 1 文字開ける（2 メダル・1 お題に 1 回。2026-12-15 メダルの使い道）。開けられる答えごとに並べる
        const solving = v.lanes.filter((l) => l.status === 'solving');
        const letterWhy = (lane: number) => !v.letterLanes.includes(lane) ? t((st().letters ?? []).some((x) => x.q === st().qi && x.from === 'hero' && !x.void) ? 'cin.letter.once' : 'cin.letter.few') : s.actors.hero.pieces < CIN_LETTER_COST ? t('cin.noPieces') : undefined;
        const letters = solving.map((l) => ({ id: `letter:${l.lane}`, label: t('cin.letter.item', { lane: laneName(l.lane, l.len) }), detail: t('cin.letter.detail'), cost: CIN_LETTER_COST, disabled: letterWhy(l.lane) }));
        return [{ id: 'hint', label: t('cin.desk.hint'), detail: t(v.clueMode ? 'cin.x.deskDetail' : 'cin.desk.hintDetail'), cost: CIN.approved.hintCost, disabled: why }, ...letters];
      }
      if (!prep()) return [{ id: 'none', label: t('cin.desk.notNow'), detail: '', cost: 0, free: true, disabled: t('cin.desk.notNow') }];
      const drawn = team('hero');
      return [{ id: 'draw', label: t('cin.desk.draw'), detail: t('cin.desk.drawDetail'), cost: 0, free: true, disabled: drawn ? t('cin.desk.drawn', { team: drawn }) : undefined }];
    },
    buy: (id) => {
      if (id.startsWith('letter:')) {
        const lane = Number(id.slice(7));
        if (!eng.validate(slot.state, 'hero', { t: 'letter', lane })) return null;
        ui.submit({ t: 'letter', lane });
        const got = (st().letters ?? []).find((x) => x.q === st().qi && x.from === 'hero' && !x.void);
        if (!got) return null;
        const v = cinView(st(), 'hero', lane);
        return h('div', { class: 'col', style: 'gap:8px;align-items:center' }, h('div', { class: 'small dim' }, t('cin.letter.after', { lane: laneName(lane, v.lanes[lane]?.len ?? 0), n: got.idx + 1 })), h('div', { class: 'cin-secret' }, v.lanes[lane]?.mask ?? ''));
      }
      if (id === 'hint') {
        if (!eng.validate(slot.state, 'hero', { t: 'buy', desk: true })) return null;
        ui.submit({ t: 'buy', desk: true });
        const v = eng.view(slot.state, 'hero') as CinView;
        return v.bought ? h('div', { class: 'col', style: 'gap:8px;align-items:center' }, h('div', { class: 'small dim' }, t('cin.boughtTitle')), h('div', { class: 'cin-secret' }, boughtText(v)), h('div', { class: 'small dim' }, t('cin.desk.hintAfter'))) : null;
      }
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
      // チームごとのヒントの問題：その部屋のチームの人の見え方で映す（主人公の部屋以外にほかのチームのヒントを出さない）
      const hv = eng.view(slot.state, 'hero') as CinView;
      const who = hv.clueMode && x !== team('hero') ? tm?.members[0] : undefined;
      const v = who ? (eng.view(slot.state, who) as CinView) : hv;
      const prog = st().teams.map((y) => `${y.id}${y.sent ?? ''}${y.adopted.map((z) => (z.ok ? 1 : 0)).join('')}${y.lanes.map((z) => `${z.pick ? 'p' : '-'}${z.status[0]}${z.miss?.length ?? 0}`).join('')}`).join('/');
      return { key: `cin:${st().qi}:${st().stage}:${phase()}:${tm?.status}:${tm?.cands.length}:${prog}:${v.mask}:${v.hints.length}`, build: () => wallBoard(st(), x, v) };
    });
  }
  // ホールの大型スクリーン：1 問の間は、いまのお題（伏せ字と最新の公開ヒント）を映したまま
  setScreenProvider(HALL, () => {
    if (G.hall?.slot !== slot) return null;
    // 作戦の時間はチームの顔ぶれ（A・B・C の列）
    if (planning()) return { key: `cinteams:${st().players.map((p) => st().team[p] ?? '').join('')}`, build: () => h('div', { class: 'cin-hallq' }, teamsCard(s, st(), true)) };
    // 問題の合間は全体の順位
    if (!inQuestion()) return { key: `cinrank:${st().qi}:${st().players.map((p) => `${st().team[p] ?? ''}${st().pts[p] ?? 0}`).join(',')}`, build: () => h('div', { class: 'cin-hallq' }, standingsCard(s, st(), true)) };
    const v = eng.view(slot.state, 'hero') as CinView;
    // チームごとのヒントの問題は、ホール（全員が見る）には伏せ字だけ。絵も見せない（チームごとに見える部分が違う）
    if (v.lanes.length > 1) return { key: `cinq:${st().qi}:${st().stage}:${v.lanes.map((l) => l.mask).join('|')}`, build: () => h('div', { class: 'cin-hallq' }, hallTopicCard(st())) };
    return { key: `cinq:${st().qi}:${st().stage}:${v.mask}`, build: () => h('div', { class: 'cin-hallq' }, v.clueMode ? questionCard(st(), v.mask.replace(/[^○ ]/g, '○'), t('cin.x.hintNote'), undefined, null) : questionCard(st(), v.mask, v.hints[v.hints.length - 1] ?? '', undefined, v.pic)) };
  });
  let lastPhase = phase();
  /** 判定が出たら、開いている画面を閉じて会議室の大画面を見せる */
  /** お題の発表を済ませた問題（会場の時間が途中で作り直されても、同じ問題で二度集めない） */
  const gathered = slotMem(slot, 'cinGathered', () => new Set<number>());
  /** お題の後、NPC がスクリーンの前を離れて会議室へ向かう時刻（clk）。見て・反応してから、チームごとに少しずつ（2026-12-04 本人「会議室に入るのが早い」） */
  const leaveAt = new Map<NpcId, number>();
  /** お題の板をまだ見ていない問題（主人公が自分の会議室に入った時に見せる） */
  // 会場（ホール）が作り直されても続くように、枠に持たせる（作り直しで矢印とお題の板が消えていた）
  const keep = slot as unknown as { _cinIntroFor?: number; _cinBanner?: string };
  let introFor = keep._cinIntroFor ?? -1;
  const setIntro = (n: number) => { introFor = n; keep._cinIntroFor = n; };
  /** チーム発表の間、NPC を並んだまま止めておく時刻（performance.now） */
  let lineupUntil = 0;
  /**
   * 全員がくじを引いた：暗転でスクリーンの前へ、チームごとに 1 列（前から A・B・C）に並べ、チームの板を全画面へ（2026-12-06 本人）。
   * そのあと作戦の時間（誰と組むか）。準備完了がそろうか時間が来たら、お題が出て各会議室へ
   */
  const announceTeams = async () => {
    closeTalkLayers();
    coming = null;
    errands.clear();
    lineupUntil = performance.now() + 60_000;
    await fade(true, 400);
    const line = LINEUP[HALL] ?? [];
    (['A', 'B', 'C'] as TeamId[]).forEach((x, row) => {
      const ms = st().teams.find((y) => y.id === x)?.members ?? [];
      ms.forEach((id, k) => {
        const a = s.actors[id];
        if (!a?.alive) return;
        if (a.seat) releaseSeat(s, id);
        a.path.length = 0; a.route.length = 0; a.step = undefined;
        placeIn(s, id, HALL, line[row * 4 + k] ?? undefined);
        a.pos.dir = 'up';
        if (id !== 'hero') plan.set(id as NpcId, 'done');
      });
    });
    await fade(false, 500);
    await wait(300);
    Sound.se('notice');
    await popOut(teamsCard(s, st()), 6500, 'v wide');
    lineupUntil = performance.now() + 2500;
    // 仲間どうしの一言（チームごとに 1〜2 人）
    for (const x of ['A', 'B', 'C'] as TeamId[]) {
      const ms = npcs.filter((m) => team(m) === x);
      ms.sort((a, b) => hash(`${a}:plan`) - hash(`${b}:plan`)).slice(0, x === team('hero') ? 2 : 1).forEach((m, i) => window.setTimeout(() => say(s, m, tn(`cin.plan.react.${hash(`${m}>plan`) % 4}`, m, { team: x }), 3200), 300 + i * 900));
    }
    toast(t('cin.plan.toast', { m: Math.round(((CIN.approved as { planSeconds?: number }).planSeconds ?? 120) / 60) }), 'info', 4200);
  };
  const startQuestion = () => {
    gathered.add(st().qi);
    closeTalkLayers();
    mingle.stop();
    coming = null;
    pmFace = null;
    provePend = null;
    errands.clear();
    callingNow.clear();
    // お題は会議室のスクリーンに出る（2026-12-04 本人）。NPC は少しずつ自分の会議室へ。主人公には部屋への矢印
    const order = ['A', 'B', 'C'] as TeamId[];
    for (const id of npcs) { plan.set(id, 'done'); leaveAt.set(id, clk + 600 + Math.max(0, order.indexOf(team(id) ?? 'A')) * 700 + (hash(`${id}:leave:${st().qi}`) % 4) * 400); }
    setIntro(st().qi);
    const mine = team('hero');
    if (mine && !inMyRoom()) {
      Sound.se('notice');
      toast(t('cin.qgo.toast', { room: roomName(mine) }), 'info', 3600);
      G.guide = { to: MEETING_MAPS[mine], label: t('cin.qgo.arrow', { room: roomName(mine) }) };
    }
  };
  let firstWatch = true;
  const watchPhase = () => {
    const p = phase();
    if (G.guide && p !== 'answer') G.guide = null;
    // 会場の時間が問題の始まりの直後に作り直された時も、まだ発表していなければ集める
    if (firstWatch) {
      firstWatch = false;
      if (p === 'answer' && st().stage === 1 && !gathered.has(st().qi) && !st().log.some((e) => e.q === st().qi)) { lastPhase = p; startQuestion(); return; }
      // 発表は済んだが、まだ自分の会議室に入っていない：作り直しで消えた矢印を戻す
      const mine = team('hero');
      if (p === 'answer' && gathered.has(st().qi) && introFor === st().qi && mine && !inMyRoom() && !G.guide) G.guide = { to: MEETING_MAPS[mine], label: t('cin.qgo.arrow', { room: roomName(mine) }) };
    }
    if (p === lastPhase) return;
    const lastWas = lastPhase;
    lastPhase = p;
    // 前の段階の確認・会話は閉じる（準備の「準備完了にしますか？」が問題の始まりに残らないように）
    if (p === 'answer' && (lastWas === 'prep' || lastWas === 'plan' || lastWas === 'break') && !gathered.has(st().qi)) startQuestion();
    if (p === 'plan' && lastWas === 'prep') void announceTeams();
    // 組んだ相手との信用の動きは、正解の発表の全画面（ui/games/cinflow.ts の answerShow）に出す
  };

  // ---------- 開示 → 点の分け合い → 次の案内（2026-12-23 本人。画面は ui/games/cinflow.ts） ----------
  const flowCtx: FlowCtx = { s, st, ui };
  /** 開示・分け合い・案内のどれかを進めている（重ねて始めない） */
  let flowBusy = false;
  const heroTeam = () => cinTeamOf(st(), 'hero');
  /** 会話の相手（開示で話を切り上げる時の一言に使う） */
  let talkingTo: NpcId | null = null;
  /** 全員（主人公も）を、自分のチームの会議室の席へ。暗転の間だけ呼ぶ。約束の話を持っている人は、あとでもう一度呼びに来る */
  const gatherAll = () => {
    for (const id of [...callingNow]) if (id !== 'hero') endCall(id);
    errands.clear();
    trips.clear();
    talkQ.length = 0;
    knockWith = null;
    talkingKnock = false;
    meetGoal = null;
    pmFace = null;
    coming = null;
    G.guide = null;
    for (const id of ['hero' as CharId, ...npcs]) {
      const a = s.actors[id];
      const x = team(id);
      if (!a?.alive || !x) continue;
      const room = MEETING_MAPS[x];
      a.bubble = undefined;
      if (a.seat?.room === room) continue;
      if (a.seat) releaseSeat(s, id);
      releaseStanding(id);
      a.path.length = 0; a.route.length = 0; a.step = undefined; a.goal = undefined;
      if (!seatActor(s, id, room)) placeIn(s, id, room);
    }
    heroRoomWas = s.actors.hero.pos.room;
    if (stepOutNow(st(), 'hero')) ui.submit({ t: 'stepin' });
    for (const id of npcs) if (stepOutNow(st(), id)) ui.npc?.(id, { t: 'stepin' });
  };
  /** 主人公あての話をまだ持っている人は、もう一度呼びに来る（開示で途中の用事を止めたため） */
  const recall = () => { if (phase() === 'answer') for (const id of npcs) if (holding(id) && !errands.has(id)) startErrand(id, 'tip', 'hero'); };
  /** 話の途中なら、相手が短く切り上げてから画面を閉じる */
  const cutTalk = async () => {
    const top = topLayer()?.name;
    const who = top === 'talk' || top === 'choose' || top === 'confirm' ? talkingTo : null;
    closeTalkLayers();
    if (who && s.actors[who]?.alive && s.actors[who].pos.room === s.actors.hero.pos.room) {
      const line = tn(`cin.cut.${hash(`${who}:${st().qi}:${st().stage}`) % 2}`, who);
      say(s, who, line, 2200);
      await wait(1500);
    }
    talkingTo = null;
    closeTalkLayers();
  };
  /** 分け合いが残っていれば、全画面で分ける */
  const splitIfNeeded = async () => { if (heroTeam()?.status === 'split') await splitShow(flowCtx); };
  /**
   * ラウンドの開示。どこにいても、短い暗転で全員が自分の会議室に集まる → 3 チームの結果 → 点の分け合い → 次の案内。
   * お題の最後のラウンドは、分け合いまで（そのまま正解の発表へ）
   */
  const roundShow = async () => {
    const show = st().show;
    if (!show || flowBusy) return;
    flowBusy = true;
    try {
      document.querySelectorAll('.cin-pop, .cin-pop-shade, .cin-banner').forEach((e) => e.remove());
      await cutTalk();
      Sound.se('notice');
      await fade(true, 380, t('cin.open.gather'));
      closeTalkLayers();
      gatherAll();
      await wait(350);
      const layer = openLayer(h('div', { class: 'overlay clear cin-show-layer' }), { pausesClock: true, name: 'cinShow' });
      await fade(false, 420);
      closeLayer(layer);
      const split = heroTeam()?.status === 'split';
      const seen = seenRound.has(`${show.q}:${show.stage}`);
      seenRound.add(`${show.q}:${show.stage}`);
      await revealShow(flowCtx, { stage: show.stage, toSplit: split, seen });
      ui.submit({ t: 'shown' });
      await splitIfNeeded();
      if (phase() === 'answer') { await roundCard(flowCtx); recall(); if (needsRoom() && seated()) void G.hall?.screen(); }
    } finally { flowBusy = false; }
  };
  /** 開示を見たラウンド（お題:ラウンド）。自分のチームの分を先に見た時も入れる */
  const seenRound = slotMem(slot, 'cinSeenRound', () => new Set<string>());
  /**
   * 締切の前に、自分のチームが答えを出し終えた：会議室にいればすぐ、外にいれば戻った時に結果を見せる（戻らなければ、締切の開示でまとめて）。
   * 全部決まったチームは、続けて点を分ける
   */
  let mineNote = '';
  const watchMine = () => {
    const S = st();
    const tm = heroTeam();
    if (phase() !== 'answer' || !tm?.sent || tm.sent !== S.stage || S.show) return;
    const k = `${S.qi}:${tm.sent}`;
    if (seenRound.has(k)) {
      // 結果は見たのに分け合いが残っている（途中から再開した時など）
      if (tm.status === 'split' && inMyRoom() && !flowBusy && !flowOpen()) void (async () => { flowBusy = true; try { closeTalkLayers(); await splitIfNeeded(); } finally { flowBusy = false; } })();
      return;
    }
    if (!inMyRoom()) {
      if (mineNote !== k) {
        mineNote = k;
        const room = roomName(tm.id);
        Sound.se('notice');
        toast(t('cin.open.mineIn', { room }), 'info', 5200);
        if (!G.guide) G.guide = { to: MEETING_MAPS[tm.id], label: t('cin.open.mineArrow', { room }) };
      }
      return;
    }
    if (flowBusy || flowOpen()) return;
    const top = topLayer()?.name;
    if (top && top !== 'hallScreen') return;
    flowBusy = true;
    seenRound.add(k);
    void (async () => {
      try {
        closeTalkLayers();
        if (G.guide && !G.guide.who) G.guide = null;
        await wait(250);
        await revealShow(flowCtx, { stage: tm.sent!, only: true, toSplit: tm.status === 'split' });
        await splitIfNeeded();
        if (needsRoom() && seated() && phase() === 'answer' && !st().show) void G.hall?.screen();
      } finally { flowBusy = false; }
    })();
  };
  /** 開示までの知らせ（30 秒前・10 秒前）と、全チームがそろった時の早め */
  const noticed = new Set<string>();
  const ALL_SENT_MS = 10_000;
  const watchDeadline = () => {
    const S = st();
    if (phase() !== 'answer' || S.show) return;
    const k = `${S.qi}:${S.stage}`;
    if (allSent(S) && slot.stageLeft > ALL_SENT_MS && !flowOpen()) {
      slot.stageLeft = ALL_SENT_MS;
      noticed.add(`${k}:10`); noticed.add(`${k}:30`);
      Sound.se('phase');
      toast(t('cin.open.allSent'), 'info', 4200);
      return;
    }
    for (const [sec, key] of [[30, 'soon30'], [10, 'soon10']] as const) {
      if (slot.stageLeft > sec * 1000 || slot.stageLeft < sec * 1000 - 3000 || noticed.has(`${k}:${sec}`)) continue;
      noticed.add(`${k}:${sec}`);
      Sound.se(sec === 10 ? 'phase' : 'notice');
      toast(t(`cin.open.${key}`), sec === 10 ? 'bad' : 'info', sec === 10 ? 4200 : 5600);
    }
  };
  /** 段が変わった（ヒントが増えた）・チームの答えが暫定で決まった・最終回答で確定した：知らせる */
  let stageSeen = '';
  let fixSeen = 0;
  let waitKey = '';
  let waitAt = 0;
  const nudged = new Set<string>();
  let cardFor: { key: string; at: number } | null = null;
  const watchFlow = () => {
    const S = st();
    if (phase() !== 'answer' && phase() !== 'split') return;
    const tm = cinTeamOf(S, 'hero');
    if (!tm) return;
    const key = `${S.qi}:${S.stage}`;
    if (key !== stageSeen) {
      stageSeen = key;
      fixSeen = S.log.length;
      // 新しいお題の案内（ラウンドの案内は、開示の後に roundShow が出す）。会場の画面が作り直されても、同じお題では 2 回出さない
      if (S.stage === 1 && keep._cinBanner !== key) { keep._cinBanner = key; cardFor = { key, at: clk }; }
    }
    if (cardFor && cardFor.key === key && !flowBusy && !flowOpen() && !S.show && !topLayer() && !document.querySelector('.cin-pop')) {
      cardFor = null;
      flowBusy = true;
      void roundCard(flowCtx).finally(() => { flowBusy = false; });
    } else if (cardFor && (cardFor.key !== key || clk - cardFor.at > 20_000)) cardFor = null;
    // 仲間の賛成で暫定に決まった（自分が見ていない時に気づけるように）
    for (let i = fixSeen; i < S.log.length; i++) {
      const e = S.log[i];
      if (e.kind !== 'fix' || e.team !== tm.id || e.q !== S.qi) continue;
      const v = eng.view(slot.state, 'hero') as CinView;
      const next = v.allPicked ? t('cin.fixToastAll') : t('cin.fixToastNext', { lane: laneName(v.cur, v.lanes[v.cur]?.len ?? 0) });
      Sound.se('rank');
      toast(`${t('cin.fixToast', { lane: laneName(e.lane ?? 0, v.lanes[e.lane ?? 0]?.len ?? 0), text: e.text ?? '' })}${next}`, 'info', 3600);
    }
    fixSeen = S.log.length;
    // あと 1 人（主人公）の賛成で決まる案が続いたら、仲間が声をかける（主人公の賛成待ちで相談が止まって見えないように）
    if (tm.status === 'solving' && S.live && phase() === 'answer') {
      const cur = tm.cur ?? 0;
      const need = agreeNeed(tm.members.length);
      const c = tm.cands.filter((x) => x.lane === cur && !tm.lanes[cur]?.pick).find((x) => sureCount(x) === need - 1 && (x.support.hero ?? 0) < 2);
      const k = c ? `${S.qi}:${c.id}` : '';
      if (k !== waitKey) { waitKey = k; waitAt = clk; }
      else if (c && !nudged.has(k) && clk - waitAt > 7000) {
        nudged.add(k);
        const ws = tm.members.filter((m): m is NpcId => m !== 'hero' && (c.support[m] ?? 0) >= 2 && !!s.actors[m]?.alive);
        const by = ws.length ? ws[hashOf(k) % ws.length] : null;
        if (by) chatSay(by, tn(`cin.nudge.${hashOf(k) % 3}`, by, { text: c.text }), cur);
      }
    }
    // 1 ラウンド目で当てた（会議室のイベントの「早かったね」）
    if (tm.lanes.some((l) => l.status === 'solved' && l.stage === 1)) solvedAt.set(S.qi, 1);
  };
  /** その問題を当てた段階（会議室のイベントの「早かったね」） */
  const solvedAt = new Map<number, number>();

  // ---------- 会議室に入った時の短いイベント（前の問題の振り返り） ----------
  const openerDone = new Set<number>();
  const roomEvent = async () => {
    if (introFor === st().qi || !inMyRoom() || phase() !== 'answer' || openerDone.has(st().qi)) return;
    // 開示で会議室に集められた時（休憩からずっと外にいた時）に始めると、振り返りの台詞が開示と相談の画面の下に残り、時計が止まったままになる。
    // 前のお題の話なので、1 ラウンド目を過ぎたら出さない（2026-12-25 英語の通し）
    if (flowBusy || flowOpen() || st().show) return;
    if (st().stage > 1) { openerDone.add(st().qi); return; }
    const all = (cinTeamOf(st(), 'hero')?.members ?? []).filter((m): m is NpcId => m !== 'hero' && !!s.actors[m]?.alive);
    const here = all.filter((m) => s.actors[m].pos.room === s.actors.hero.pos.room && !s.actors[m].route.length);
    // 仲間が部屋に来た時か、主人公が先に座った時（相談の画面の中のチャットにも流す）
    if (!here.length && !seated()) return;
    // 2 問目からの振り返りは、その場にいる仲間だけで話す（2026-12-21 通しの確認：部屋にダニーしかいないのに、
    // まだ来ていないエミリーが立ち絵で話していた）。2 人そろうまで待つ。仲間が 1 人しかいない部屋に主人公が座った時はその 1 人で
    if (st().qi >= 1 && here.length < Math.min(2, all.length) && !(seated() && here.length)) return;
    openerDone.add(st().qi);
    const fast = solvedAt.get(st().qi - 1) === 1;
    // 2 問目から：立ち絵を出して振り返る場面（時計は止まる。2026-12-03 本人）
    if (st().qi >= 1) {
      const lines = recapLines(s, st(), team('hero')!, here, fast);
      if (!lines.length) return;
      await G.ui.playStory(lines);
      for (const l of lines) chatSay(l.speaker, l.text);
      // 一緒に振り返った仲間とは、少しだけ仲が深まる
      for (const m of all) adjustRel(s, m, 'hero', { like: 1 });
      return;
    }
    // 1 問目は、相談の速さ（pace）の雑談から入る（2026-12-04 本人：着席してすぐ候補を出し合わない）
  };

  // ---------- 部屋を出入りする用事（受付でヒント・別チームへ 1 文字・密約の相手へ答え） ----------
  /** call：主人公あての話を持って会議室の前まで来た（主人公が会いに来るまで待つ。2026-12-03 本人「部屋に来て呼び出す」） */
  /** knock：主人公に呼び出されて扉の外へ出てきた。meet：席を外した NPC が別チームの扉を叩いて呼び出した相手（with）と会う */
  // call：主人公あての話を持って、主人公のチームの会議室の前まで来た（扉の向こうから声をかける。2026-12-19 から組んだ相手も同じ）
  interface Run { kind: Errand; room: string; spot: { x: number; y: number }; arrived: number; lie: boolean; to?: CharId; call?: boolean; told?: boolean; knock?: boolean; with?: NpcId; host?: boolean; met?: boolean; pm?: boolean; prove?: 'main' | 'extra' }
  const errands = new Map<NpcId, Run>();
  /** 受付で偶然会った（段階ごとに 1 人 1 回）と、これから声をかける人 */
  const chanceSeen = new Set<string>();
  let chancePend: NpcId | null = null;
  let seenLog = st().log.length;
  let seenTips = st().tips.length;
  let seenXh = (st().xhints ?? []).length;
  /**
   * 受付へヒントを買いに行って、まだ戻った記録の無い人（出かけた時刻）。頼まれた人も、自分で行った人も。
   * 会議室に戻ったら、伝える・黙る・違うヒントを言う・「買えなかった」と言うなどを決める（core/cin_errand.ts。
   * 2026-12-10 本人「戻ってきても誰も共有したことがない。戻ったら勝手に共有するか、何も言わない場合は問い詰めるを」）
   */
  const trips = new Map<NpcId, number>();
  const buyNow = (id: NpcId) => {
    const S = st();
    return S.buys.some((b) => b.who === id && b.q === S.qi && b.stage === S.stage && !b.void) && !(S.errands ?? []).some((x) => x.q === S.qi && x.stage === S.stage && x.who === id);
  };
  const comeBack = (id: NpcId, late: boolean) => {
    trips.delete(id);
    const S = st();
    const asker = (S.asks ?? []).find((x) => x.q === S.qi && x.stage === S.stage && x.to === id)?.from ?? null;
    const pick = errandOutcome(s, S, id, asker, late);
    const mv = { t: 'back', how: pick.kind, ...(pick.with ? { with: pick.with } : {}) } satisfies CinMove;
    if (!eng.validate(slot.state, id, mv)) return;
    ui.npc?.(id, mv);
    // 会議室にいれば、頭の上にも一言（相談の画面ではチャットに出る）
    if (s.actors[id].pos.room === s.actors.hero.pos.room) say(s, id, tn('cin.fl.back', id), 2600);
    // 伝える型（本当・嘘・つかまされた偽物）は、戻ってすぐチームに報告する
    const rec = (st().errands ?? []).find((x) => x.q === S.qi && x.stage === S.stage && x.who === id);
    if (!rec || !(rec.kind === 'share' || rec.kind === 'lie' || rec.kind === 'duped')) return;
    const text = rec.kind === 'share' ? cinView(st(), id, rec.lane).bought : rec.text;
    const rep = { t: 'report', text: text ?? '', lane: rec.lane, aside: true } satisfies CinMove;
    if (text && eng.validate(slot.state, id, rep)) ui.npc?.(id, rep);
  };
  const watchAway = () => {
    if (phase() !== 'answer') { trips.clear(); return; }
    for (const id of npcs) if (buyNow(id) && !trips.has(id)) trips.set(id, s.simTime);
    for (const [id, since] of trips) {
      if (!buyNow(id)) { trips.delete(id); continue; }
      const tm = team(id);
      const home = tm ? MEETING_MAPS[tm] : null;
      // 締切が近い・長くかかりすぎ：急いで戻った（本当に買えていないことが多い）
      const late = s.simTime - since > 40_000 || slot.stageLeft < 3000;
      // 用事を終えて会議室に戻った（受付へ歩き出せなかった人も、その場で戻ったことにする）
      if ((!errands.has(id) && s.actors[id].pos.room === home && !s.actors[id].route.length) || late) comeBack(id, late);
    }
  };
  const startErrand = (id: NpcId, kind: Errand, to?: CharId) => {
    if (errands.has(id) || !s.actors[id]?.alive) return;
    let room: string = RECEPTION;
    let spot = deskSpot(id);
    // 主人公への話は、組んだ相手も含めて全員、主人公のチームの会議室の前まで来て、扉の向こうから声をかける
    // （2026-12-19 本人「受付で待っているの通知はテレパシーみたい。全部、会議室の外から呼び出す人が声をかける形に」。
    // 前は組んだ相手だけ、まず受付で待ち、来なければ会議室の前まで来ていた）
    if ((kind === 'gift' || kind === 'tip') && to && (kind === 'gift' || to === 'hero')) {
      const d = hallDoorOf(team(to) ?? 'A');
      if (d?.tiles[0]) { room = HALL; spot = { x: d.tiles[0].x, y: d.tiles[0].y + (d.dir === 'up' ? 1 : d.dir === 'down' ? -1 : 0) }; }
    }
    if (kind === 'step') {
      // 少し席を外す：ほかのチームの会議室の前か、ホールのスクリーンの前（何をしていたかは本人しだい）
      const others = (['A', 'B', 'C'] as TeamId[]).filter((x) => x !== team(id));
      const d = hallDoorOf(others[hash(`${id}:${st().qi}:${st().stage}`) % others.length]);
      room = HALL;
      spot = d?.tiles[0] ? { x: d.tiles[0].x + 1, y: d.tiles[0].y + (d.dir === 'up' ? 1 : d.dir === 'down' ? -1 : 0) } : { x: Math.round(HALL_SCREEN.x), y: HALL_SCREEN.y + 2 };
    }
    const a = s.actors[id];
    if (a.seat) releaseSeat(s, id);
    a.path.length = 0;
    a.route.length = 0;
    const lie = kind !== 'buy' && hash(`${id}:${st().qi}:${st().stage}`) % 3 !== 0;
    errands.set(id, { kind, room, spot, arrived: 0, lie, ...(to ? { to } : {}), call: to === 'hero' && (kind === 'gift' || kind === 'tip') });
    // 同じ部屋の仲間が「どこ行くの？」（主人公が同じ部屋にいる時だけ吹き出しが見える）
    const asker = (cinTeamOf(st(), id)?.members ?? []).find((m): m is NpcId => m !== id && m !== 'hero' && s.actors[m]?.pos.room === a.pos.room) ?? null;
    if (a.pos.room === s.actors.hero.pos.room) errandLines(s, id, asker, kind, lie, `${st().qi}:${st().stage}`);
  };
  const watchErrands = () => {
    const log = st().log;
    for (let i = seenLog; i < log.length; i++) {
      const e = log[i];
      if (e.who === 'hero' || !npcs.includes(e.who as NpcId)) continue;
      if (e.kind === 'buy') startErrand(e.who as NpcId, 'buy');
      // 主人公あての 1 文字で、もう会って受け取った物（教えてもらった時）は、呼びに来ない
      else if (e.kind === 'gift' && !(e.text === 'hero' && !holding(e.who as NpcId))) startErrand(e.who as NpcId, 'gift', e.text as CharId);
    }
    seenLog = log.length;
    const tips = st().tips;
    for (let i = seenTips; i < tips.length; i++) {
      if (tips[i].from === 'hero' || !npcs.includes(tips[i].from as NpcId)) continue;
      // 主人公あての答えは、端末の 1 通で届く（歩いて来ない）。個別チャットを使わない時は、会って伝えた物（held 無し）はもう届いている
      if (tips[i].to === 'hero' && !tips[i].held) { if (pmOn) pm.relay(tips[i].from, 'tip', tips[i].text); }
      else startErrand(tips[i].from as NpcId, 'tip', tips[i].to);
    }
    seenTips = tips.length;
    const xs = st().xhints ?? [];
    for (let i = seenXh; i < xs.length; i++) {
      if (xs[i].from === 'hero' || xs[i].to !== 'hero' || !npcs.includes(xs[i].from as NpcId)) continue;
      if (xs[i].held) startErrand(xs[i].from as NpcId, 'tip', 'hero');
      else if (pmOn) pm.relay(xs[i].from, 'clue', xs[i].text);
    }
    seenXh = xs.length;
  };
  /** 扉の向こうからの呼びかけが済んだ（会えた・あきらめた） */
  const endCall = (id: NpcId) => {
    callingNow.delete(id);
    if (G.guide?.who === id) G.guide = null;
  };
  /**
   * 呼び出す人が、主人公のチームの会議室の扉の向こうから声をかける（2026-12-19 本人）。名前が出て、主人公の呼び方と言い方は人ごと・友好度しだい
   * （cin.door.call.0＝まだ遠い・1＝ふつう・2＝仲良し。呼び捨て・さん付けなどは人ごとの決まりが先）。
   * 会議室にいる仲間にも聞こえるので、誰かが「〇〇が呼んでますよ」と言う（主人公が 1 人でも、呼んだ本人の声で分かる）
   */
  const callAtDoor = (id: NpcId) => {
    callingNow.add(id);
    Sound.se('latch');
    const like = rel(s, id, 'hero').like;
    const line = tn(`cin.door.call.${like >= 40 ? 2 : like >= 15 ? 1 : 0}`, id, { name: s.hero.name });
    const hr = s.actors.hero.pos.room;
    if (hr === HALL) { say(s, id, line, 4200); toast(`${nm(id)}${t('cin.q.open')}${line}${t('cin.q.close')}`, 'info', 4600); }
    else toast(t('cin.door.through', { name: nm(id), text: line }), 'info', 5200);
    const mine = team('hero');
    if (!mine) return;
    const room = MEETING_MAPS[mine];
    const mates = (cinTeamOf(st(), 'hero')?.members ?? []).filter((x): x is NpcId => x !== 'hero' && npcs.includes(x as NpcId) && s.actors[x]?.pos.room === room && !errands.has(x as NpcId));
    const m = mates[hash(`${id}:${st().qi}:${st().stage}:door`) % Math.max(1, mates.length)];
    if (!m) return;
    const said = tn('cin.call.seenAtDoor', m, { name: nm(id), team: team(id) ?? '' });
    chatSay(m, said);
    if (hr === room) say(s, m, said, 3400);
  };
  /** 用事の途中なら歩かせて true（着いたら少し待ってから会議室へ戻る） */
  const runErrand = (id: NpcId, dt: number): boolean => {
    const r = errands.get(id);
    if (!r) return false;
    const a = s.actors[id];
    if (phase() === 'split' || (!inQuestion() && !r.pm)) { errands.delete(id); return false; }
    if (!r.arrived) {
      if (a.pos.room === r.room && !a.route.length && !a.path.length && !a.step) {
        if (Math.abs(a.pos.x - r.spot.x) + Math.abs(a.pos.y - r.spot.y) > 1 && setPathTo(s, a, r.spot.x, r.spot.y)) { /* 目的の前へ */ }
        else { r.arrived = s.simTime || 1; a.pos.dir = 'up'; }
      } else if (!a.route.length && !a.path.length && !a.step) {
        if (isMeetingRoom(a.pos.room)) { if (walkOutOfMeeting(s, a, dt)) setRouteTo(s, a, r.room, r.spot); return true; }
        setRouteTo(s, a, r.room, r.spot);
      }
      moveActor(s, a, dt, npcSpeed(id));
      return true;
    }
    if (r.pm) {
      // 個別チャットの約束で受付に来た：知らせと受付への矢印。40 秒来なければ戻る。会えば、話し終えるまで待つ
      const open = phase() === 'answer' || phase() === 'break' || planning();
      if (r.prove === 'extra') {
        // 鉢合わせ役：呼んだ人が受付にいる間だけ、そこにいる
        if (open && provePend?.rival === id && s.simTime - r.arrived < 45_000) { a.pos.dir = 'down'; return true; }
        errands.delete(id);
        return false;
      }
      if (!r.told) {
        r.told = true;
        if (!r.prove) {
          Sound.se('notice');
          toast(t('cin.pm.meetWait', { name: nm(id) }), 'info', 4600);
          G.guide = { to: RECEPTION, label: t('cin.call.deskArrow'), who: id };
        }
      }
      if (open && ((pmFace === id && s.simTime - r.arrived < 40_000) || (r.met && !!topLayer()))) { if (!r.met) a.pos.dir = 'down'; return true; }
      if (G.guide?.who === id) G.guide = null;
      if (pmFace === id) { pmFace = null; if (!r.met) toast(t('cin.pm.meetLeft', { name: nm(id) }), 'info', 3200); }
      if (pm.mem.meeting === id) pm.mem.meeting = null;
      errands.delete(id);
      return false;
    }
    if (r.call) {
      // 主人公のチームの会議室の前に着いた：主人公に聞こえる所（会議室の中・ホール）にいれば、扉の向こうから名前を呼ぶ。
      // 受付など聞こえない所にいる間は、そのまま待つ（知らせは出さない）。呼んでから 30 秒、来なければ戻る（その話は届かない）
      const held = holding(id);
      if (!held || phase() !== 'answer') { endCall(id); errands.delete(id); return false; }
      const hr = s.actors.hero.pos.room;
      const hears = hr === HALL || (!!team('hero') && hr === MEETING_MAPS[team('hero')!]);
      if (!r.told) {
        if (hears) { r.told = true; r.arrived = s.simTime || 1; callAtDoor(id); }
        else if (s.simTime - r.arrived > 30_000) { errands.delete(id); return false; }
        a.pos.dir = 'up';
        return true;
      }
      if (s.simTime - r.arrived < 30_000) { a.pos.dir = 'up'; return true; }
      endCall(id);
      if (hr === HALL) say(s, id, tn('cin.call.gaveUp', id), 2600);
      else if (hears) toast(t('cin.door.left', { name: nm(id) }), 'info', 3200);
      errands.delete(id);
      return false;
    }
    if (r.knock) {
      // 主人公と話し終えるまで扉の外で待つ（来なければ 25 秒で戻る）
      if (knockWith === id && (talkingKnock || s.simTime - r.arrived < 25_000) && phase() === 'answer') { if (!talkingKnock) a.pos.dir = dirTo(a.pos.x, a.pos.y, s.actors.hero.pos.x, s.actors.hero.pos.y); return true; }
      if (knockWith === id) knockWith = null;
      errands.delete(id);
      return false;
    }
    // 席を外した NPC が別チームの扉を叩いて、中の人を呼び出す（顔を寄せて「…」。主人公に見られることもある）
    if (r.kind === 'step' && !r.with && !r.host && !r.told) {
      r.told = true;
      const host = doorHost(id);
      if (host) {
        r.with = host;
        if (eng.validate(slot.state, host, { t: 'stepout' })) ui.npc?.(host, { t: 'stepout' });
        const hp = s.actors[host];
        if (hp.seat) releaseSeat(s, host);
        hp.path.length = 0; hp.route.length = 0;
        errands.set(host, { kind: 'step', room: HALL, spot: { x: r.spot.x + 1, y: r.spot.y }, arrived: 0, lie: true, with: id, host: true, told: true });
      }
    }
    if (r.with) {
      const o = errands.get(r.with);
      if (!r.host && o?.arrived && r.arrived && !r.met) {
        r.met = true;
        const b = s.actors[r.with];
        a.pos.dir = dirTo(a.pos.x, a.pos.y, b.pos.x, b.pos.y);
        b.pos.dir = dirTo(b.pos.x, b.pos.y, a.pos.x, a.pos.y);
        say(s, id, '…', 5200);
        say(s, r.with, '…', 5200);
        sawMeeting(id, r.with);
      }
      const since = Math.max(r.arrived, o?.arrived ?? 0);
      if (o && (!o.arrived || s.simTime - since < 6500) && s.simTime - r.arrived < 20_000 && phase() === 'answer') return true;
    } else if (s.simTime - r.arrived < (r.kind === 'step' ? 5200 : 2600)) return true;
    errands.delete(id);
    return false;
  };
  /** 扉を叩かれて出てくる人（密約の相手か、信用している相手。半分くらい） */
  const doorHost = (id: NpcId): NpcId | null => {
    const r = errands.get(id);
    if (!r) return null;
    const d = (['A', 'B', 'C'] as TeamId[]).find((x) => x !== team(id) && hallDoorOf(x)?.tiles[0] && Math.abs(hallDoorOf(x)!.tiles[0].x - r.spot.x) <= 2 && Math.abs(hallDoorOf(x)!.tiles[0].y - r.spot.y) <= 2);
    if (!d || hash(`${id}:${st().qi}:${st().stage}:knock`) % 2) return null;
    const room = MEETING_MAPS[d];
    return npcs.find((m) => team(m) === d && s.actors[m]?.alive && s.actors[m].pos.room === room && !errands.has(m) && (dealsOf(st(), id).includes(m) || rel(s, id, m).trust >= 55)) ?? null;
  };
  /** 会議室の前の立ち話を主人公が見た（ホールにいて近い時）。誰と誰が会っていたかは、探り合いの材料 */
  const sawMeeting = (a: NpcId, b: NpcId) => {
    // 呼び出された人（b）の仲間で、その会議室に残っていた人は、誰に呼ばれて出て行ったかを見ている（問い詰めの種）
    const bt = team(b);
    if (bt) for (const m of [...npcs, 'hero' as CharId]) if (m !== b && team(m) === bt && s.actors[m]?.pos.room === MEETING_MAPS[bt]) saw(m, b, a, 'door');
    if (s.actors.hero.pos.room !== HALL || !nearHero(a, 12)) return;
    saw('hero', a, b, 'door');
    saw('hero', b, a, 'door');
    const mine = team(a) === team('hero') || team(b) === team('hero');
    toast(`${t('cin.knock.saw', { a: nm(a), ta: team(a) ?? '', b: nm(b), tb: team(b) ?? '' })}${mine ? `　${t('cin.grill.seen')}` : ''}`, 'info', mine ? 4600 : 3600);
  };

  // ---------- 他チームの会議室をノックして呼び出す（2026-12-03 本人了承：見られると内通を疑われる） ----------
  let knockWith: NpcId | null = null;
  let knockFrom: 'hero' | 'npc' = 'hero';
  let talkingKnock = false;
  /** 同じお題で同じ人を呼んだ回数（お題:人） */
  const knockCount = new Map<string, number>();
  /** 主人公のチームの人が見ていた（席に戻った時にチャットで言われる） */
  const seenBy: { by: NpcId; who: NpcId }[] = [];
  const knockFlow = async (letter: TeamId) => {
    if (phase() !== 'answer' || knockWith || topLayer()) return;
    const room = MEETING_MAPS[letter];
    const inside = npcs.filter((id) => team(id) === letter && s.actors[id]?.alive && s.actors[id].pos.room === room && !errands.has(id));
    if (!inside.length) { toast(t('cin.knock.empty', { room: roomName(letter) }), 'info', 2600); return; }
    const who = await choose<NpcId | null>(t('cin.knock.title', { room: roomName(letter) }), h('div', null, h('div', null, t('cin.knock.what')), h('div', { class: 'dim small' }, t('cin.knock.note'))),
      [...inside.map((id) => ({ label: nm(id), value: id as NpcId | null })), { label: t('common.cancel'), value: null }], { pauses: false, cancel: null });
    if (!who || phase() !== 'answer') return;
    Sound.se('latch');
    // 同じ人を同じお題で何度も呼ぶほど出にくい（前はお題ごとに全員まとめて数えていた）
    const kk = `${st().qi}:${who}`;
    const n = (knockCount.get(kk) ?? 0) + 1;
    knockCount.set(kk, n);
    const r = rel(s, who, 'hero');
    // 出てくるか・断る理由（core/cin_call.ts、仮の決め）
    const kc = { risk: NPC_BY_ID[who]?.personality.risk ?? 50, ally: isTrueAlly(s, who), deal: dealsOf(st(), who).includes('hero'), solving: cinTeamOf(st(), who)?.status === 'solving', n, late: slot.stageLeft < 15_000 };
    const { p, cold } = knockOdds(r, kc);
    const roll = (hash(`${who}:knock:${st().qi}:${st().stage}:${n}`) % 1000) / 1000;
    if (cold || roll >= p) {
      // 断る理由ごとの一言（扉ごし。人ごとの口調、src/data/persona の lines）
      toast(`${nm(who)}${t('cin.q.open')}${tn(knockNoKey(knockNo(r, cold, kc)), who, { name: s.hero.name })}${t('cin.q.close')}`, 'info', 3800);
      return;
    }
    // 出てくる：扉の外（ホール側）で向き合う
    const d = hallDoorOf(letter);
    const spot = d?.tiles[0] ? { x: d.tiles[0].x + 1, y: d.tiles[0].y + (d.dir === 'up' ? 1 : d.dir === 'down' ? -1 : 0) } : { x: s.actors.hero.pos.x + 1, y: s.actors.hero.pos.y };
    if (eng.validate(slot.state, who, { t: 'stepout' })) ui.npc?.(who, { t: 'stepout' });
    const a = s.actors[who];
    if (a.seat) releaseSeat(s, who);
    a.path.length = 0; a.route.length = 0;
    errands.set(who, { kind: 'step', room: HALL, spot, arrived: 0, lie: false, knock: true });
    knockWith = who;
    knockFrom = 'hero';
    toast(t('cin.knock.coming', { name: nm(who) }), 'info', 2600);
  };
  // 開発版のみ：画面の自動確認から、扉のノックを始める（扉まで歩かせにくいので）
  if (import.meta.env.VITE_CHANNEL !== 'product') (window as unknown as { __fcCinKnock?: (x: TeamId) => Promise<void> }).__fcCinKnock = (x) => knockFlow(x);
  /** 呼び出した相手と会う（相手が扉の外に着いて、主人公が近くにいる時）。近くにいた人には見られる */
  const meetKnock = (id: NpcId) => {
    talkingKnock = true;
    const watchers = npcs.filter((m) => m !== id && s.actors[m]?.alive && s.actors[m].pos.room === HALL && nearHero(m, 9));
    const mine = watchers.filter((m) => team(m) === team('hero'));
    for (const m of watchers) {
      if (team(m) === team('hero')) { adjustRel(s, m, 'hero', { wary: 3 }); seenBy.push({ by: m, who: id }); saw(m, 'hero', id, 'door'); }
      else if (team(m) === team(id)) adjustRel(s, m, id, { wary: 3 });
    }
    if (watchers.length) toast(t('cin.knock.watched', { names: watchers.map(nm).join(t('eng.listSep')) }), mine.length ? 'bad' : 'info', 3600);
    void G.ui.talkTo(id, { match: slot, hallOpening: true } as never).then(() => {
      talkingKnock = false;
      const r = errands.get(id);
      if (r) r.arrived = s.simTime - 30_000;
      if (knockWith === id) knockWith = null;
    });
  };
  /** 会って答え（と思う物）を伝える。自分のチームの答え・候補から選ぶか、自分で書く（嘘も言える） */
  /** 組んだ相手に、買ったヒントを教える（本物・別の言葉。嘘は正解の発表で分かり、この試合の信用が大きく下がる） */
  /** 渡した場所（後の「受付で教えてくれた答え」「呼び出しの時に…」の言い分け） */
  const atNow = (npc: NpcId): CinAt => (s.actors.hero.pos.room === RECEPTION ? 'desk' : knockWith === npc || callingNow.has(npc) || errands.has(npc) ? 'call' : 'hall');
  const tellHintFace = async (npc: NpcId, api: HallTalkApi, quiet = false): Promise<boolean> => {
    const v = eng.view(slot.state, 'hero') as CinView;
    // チームごとのヒントの問題：教えるのは自分のチームの今のヒント（嘘の候補は、ほかの候補に当てはまる言葉）
    const real = v.clueMode ? v.hints[v.stage - 1] ?? null : v.bought;
    const fakes = v.clueMode
      ? [...new Set(v.cands0.flatMap((c) => c.tags))].filter((x) => x !== real && !v.hints.includes(x)).sort((a, b) => hash(`${a}:${v.qid}`) - hash(`${b}:${v.qid}`)).slice(0, 3)
      : v.reportChoices.filter((x) => x !== real).slice(0, real ? 3 : 4);
    const text = await choose<string | null>(t(v.clueMode ? 'cin.x.tellHint.title' : 'cin.tellHint.title', { name: nm(npc) }), h('div', { class: 'col', style: 'gap:6px' },
      real ? h('div', { class: 'cin-secret' }, v.clueMode ? t('cin.x.tellHint.mine', { st: v.stage, text: real }) : t('cin.boughtIs', { text: real })) : h('div', { class: 'small dim' }, t('cin.tellHint.noBuy')),
      h('div', { class: 'small dim' }, t(v.clueMode ? 'cin.x.tellHint.note' : 'cin.tellHint.note'))), [
      ...(real ? [{ label: `${real}　${t('cin.trueMark')}`, value: real as string | null, kind: 'primary' as const }] : []),
      ...fakes.map((x) => ({ label: x, value: x as string | null })),
      { label: t('common.cancel'), value: null },
    ], { pauses: false, cancel: null });
    const mv = { t: 'xhint', to: npc, text: text ?? '', face: true, lane: heroLane(), at: atNow(npc) } satisfies CinMove;
    if (!text || !eng.validate(slot.state, 'hero', mv)) return false;
    ui.submit(mv);
    Sound.se('confirm');
    if (!quiet) api.say(tn('cin.tellHint.thanks', npc));
    return true;
  };
  /**
   * 個別チャットで約束して受付で会えた：向こうから「ヒントを見せ合わない？」。端末と違って履歴が残らない、会った時だけの取り引き。
   * 見せ合う（先に主人公が見せる。本物でも別の言葉でも）・聞くだけ（仲と人しだいで断られる）・やめておく。
   * 相手が見せるのは本物とは限らない（道徳心・欲・主人公への信頼しだい。嘘は正解に当てはまらない言葉）
   */
  const faceTrade = async (npc: NpcId, api: HallTalkApi) => {
    if (gone(api) || phase() !== 'answer' || !team(npc) || !team('hero') || team(npc) === team('hero')) return;
    const nv = eng.view(slot.state, npc) as CinView;
    const real = nv.clueMode ? nv.hints[nv.stage - 1] ?? null : nv.bought;
    if (!real || !eng.validate(slot.state, npc, { t: 'xhint', to: 'hero', text: real, face: true })) return;
    const canShow = eng.validate(slot.state, 'hero', { t: 'xhint', to: npc, text: '?', face: true });
    api.say(tn('cin.pm.face.offer', npc));
    const pick = await choose<'swap' | 'listen' | 'no'>(t('cin.pm.face.title', { name: nm(npc) }), h('div', { class: 'small dim' }, t('cin.pm.face.note')), [
      ...(canShow ? [{ label: t('cin.pm.face.swap'), value: 'swap' as const, kind: 'primary' as const, hint: t('cin.pm.face.swapHint') }] : []),
      { label: t('cin.pm.face.listen'), value: 'listen', hint: t('cin.pm.face.listenHint') },
      { label: t('cin.pm.face.no'), value: 'no' },
    ], { pauses: false, cancel: 'no' });
    const r = rel(s, npc, 'hero');
    if (pick === 'no') { api.say(tn('cin.pm.face.declined', npc)); return; }
    if (pick === 'swap') {
      if (!(await tellHintFace(npc, api, true))) { api.say(tn('cin.pm.face.declined', npc)); return; }
    } else if (r.like + r.trust / 2 + (hash(`${npc}:face:${st().qi}:${st().stage}`) % 30) < 55) {
      api.say(tn('cin.pm.face.noFree', npc));
      adjustRel(s, npc, 'hero', { like: -1 });
      return;
    }
    const ps = NPC_BY_ID[npc]?.personality;
    const lieP = Math.max(0.03, Math.min(0.7, 0.2 + (50 - (ps?.morality ?? 50)) / 120 + ((ps?.greed ?? 50) - 50) / 200 - (r.trust - 50) / 80 - (pick === 'swap' ? 0.1 : 0)));
    const lies = lieTags(nv.cands0, nv.hints.filter((x): x is string => !!x));
    const roll = (hash(`${npc}:faceLie:${st().qi}:${st().stage}`) % 1000) / 1000;
    const text = roll < lieP && lies.length ? lies[hash(`${npc}:faceLieW:${st().qi}`) % lies.length] : real;
    if (!eng.validate(slot.state, npc, { t: 'xhint', to: 'hero', text, face: true })) return;
    const mv = { t: 'xhint', to: 'hero', text, face: true, at: atNow(npc) } satisfies CinMove;
    if (ui.npc) ui.npc(npc, mv); else eng.submit(slot.state, npc, mv);
    Sound.se('notice');
    api.say(tn(pick === 'swap' ? 'cin.pm.face.show' : 'cin.pm.face.freeOk', npc, { text }));
    adjustRel(s, npc, 'hero', { like: pick === 'swap' ? 2 : 0, trust: pick === 'swap' ? 2 : 0 });
  };
  /**
   * 受付で会えた時の出来事（2026-12-06 本人）。続けて見せ合うなら true。
   * 人が来る（主人公の仲間か相手の仲間。偶然を装う・構わず続ける・いったん別れる）／相手が迷う（慎重な人）／腹をくくる（大胆な人）
   */
  const faceRisk = async (npc: NpcId, api: HallTalkApi): Promise<boolean> => {
    const ps = NPC_BY_ID[npc]?.personality;
    const seed = `${npc}:faceEv:${st().qi}:${st().stage}`;
    const walkers = phase() === 'answer' ? npcs.filter((m) => m !== npc && s.actors[m]?.alive && s.actors[m].pos.room !== RECEPTION && !errands.has(m) && (team(m) === team('hero') || team(m) === team(npc))) : [];
    if (walkers.length && hash(seed) % 100 < 50) {
      const m = walkers[hash(`${seed}:who`) % walkers.length];
      const mineSide = team(m) === team('hero');
      // 本当に受付へ歩いて来る（席を立つ）
      const a = s.actors[m];
      if (eng.validate(slot.state, m, { t: 'stepout' })) ui.npc?.(m, { t: 'stepout' });
      if (a.seat) releaseSeat(s, m);
      a.path.length = 0; a.route.length = 0;
      errands.set(m, { kind: 'step', room: RECEPTION, spot: deskSpot(m), arrived: 0, lie: true });
      Sound.se('latch');
      api.say(tn('cin.pm.face.step', npc, { name: nm(m) }));
      await beat(api);
      if (gone(api)) return false;
      const pick = await choose<'casual' | 'keep' | 'split'>(t('cin.pm.face.risk.title', { name: nm(m) }), h('div', { class: 'small dim' }, t('cin.pm.face.risk.note')), [
        { label: t('cin.pm.face.casual'), value: 'casual', kind: 'primary', hint: t('cin.pm.face.casualHint') },
        { label: t('cin.pm.face.keep'), value: 'keep', hint: t('cin.pm.face.keepHint') },
        { label: t('cin.pm.face.split'), value: 'split', hint: t('cin.pm.face.splitHint') },
      ], { pauses: false, cancel: 'split' });
      const mp = NPC_BY_ID[m]?.personality;
      const seen = pick === 'keep' || (pick === 'casual' && (hash(`${seed}:seen`) % 1000) / 1000 < Math.max(0.15, Math.min(0.8, 0.4 + ((mp?.scheming ?? 50) - 50) / 150 + (50 - rel(s, m, 'hero').trust) / 200)));
      if (seen) {
        if (mineSide) { saw(m, 'hero', npc, 'desk'); adjustRel(s, m, 'hero', { wary: 4, trust: -2 }); seenBy.push({ by: m, who: npc }); }
        else { saw(m, npc, 'hero', 'desk'); adjustRel(s, m, npc, { wary: 4, trust: -2 }); }
        toast(mineSide ? t('cin.pm.face.seen', { name: nm(m) }) : t('cin.pm.face.seenOther', { name: nm(m), partner: nm(npc) }), mineSide ? 'bad' : 'info', 3800);
      } else if (pick !== 'split') toast(t('cin.pm.face.safe', { name: nm(m) }), 'info', 2600);
      if (pick === 'split') { api.say(tn('cin.pm.face.split', npc)); adjustRel(s, npc, 'hero', { like: -1 }); return false; }
      if (pick === 'keep') { api.say(tn('cin.pm.face.keep', npc)); adjustRel(s, npc, 'hero', { trust: 3, like: 1 }); }
      else api.say(tn(seen ? 'cin.pm.face.casualSeen' : 'cin.pm.face.casualOk', npc));
      await beat(api);
      return true;
    }
    if ((ps?.risk ?? 50) < 45) {
      api.say(tn('cin.pm.face.nervous', npc));
      await beat(api);
      if (gone(api)) return false;
      const pick = await choose<'calm' | 'release'>(t('cin.pm.face.nervous.title', { name: nm(npc) }), h('div', { class: 'small dim' }, t('cin.pm.face.risk.note')), [
        { label: t('cin.pm.face.calm'), value: 'calm', kind: 'primary' },
        { label: t('cin.pm.face.release'), value: 'release', hint: t('cin.pm.face.releaseHint') },
      ], { pauses: false, cancel: 'calm' });
      if (pick === 'release') { api.say(tn('cin.pm.face.released', npc)); adjustRel(s, npc, 'hero', { like: 3, trust: 3 }); return false; }
      api.say(tn('cin.pm.face.calmOk', npc));
      await beat(api);
      return true;
    }
    api.say(tn('cin.pm.face.bold', npc));
    await beat(api);
    return true;
  };
  /**
   * 別チームの人に渡せる物（答えの色ごと。2026-12-16 本人）。
   * sure＝自分のチームが当てた答え（「答えは〇〇だ」）、think＝自分が確信 3 で出した案（「〇〇だと思う」）、type＝自分で書く（嘘も言える）、
   * letter＝伏せ字の 1 文字（本物）、hint＝自分のチームのヒント（本物）、fake＝別のヒント（嘘）。相手のチームがその答えをもう当てていれば何も無い
   */
  type GiveKind = 'sure' | 'think' | 'type' | 'letter' | 'hint' | 'fake';
  const giveOpts = (npc: NpcId, lane: number): { kind: GiveKind; text?: string }[] => {
    const S = st();
    if (phase() !== 'answer' || !team('hero') || !team(npc) || team(npc) === team('hero')) return [];
    if (cinTeamOf(S, npc)?.lanes[lane]?.status !== 'solving') return [];
    const mine = cinTeamOf(S, 'hero');
    const out: { kind: GiveKind; text?: string }[] = [];
    const canTell = (text: string) => eng.validate(slot.state, 'hero', { t: 'xtell', to: npc, text, face: true, lane });
    const sure = mine?.lanes[lane]?.status === 'solved' ? mine.adopted.find((a) => a.ok && a.lane === lane)?.text ?? null : null;
    if (sure && canTell(sure)) out.push({ kind: 'sure', text: sure });
    if (!sure && canTell('?')) {
      const missed = mine?.lanes[lane]?.miss ?? [];
      const mineProps = [...new Set(S.log.filter((x) => x.q === S.qi && x.who === 'hero' && x.kind === 'propose' && (x.lane ?? 0) === lane && (x.conf ?? 0) >= 3 && !!x.text).map((x) => x.text!))]
        .filter((x) => !missed.some((m) => m === x));
      for (const x of mineProps.slice(-2)) out.push({ kind: 'think', text: x });
    }
    if (canTell('?')) out.push({ kind: 'type' });
    if (eng.validate(slot.state, 'hero', { t: 'gift', to: npc, lane })) out.push({ kind: 'letter' });
    if (eng.validate(slot.state, 'hero', { t: 'xhint', to: npc, text: '?', face: true, lane })) {
      const v = cinView(S, 'hero', lane);
      const real = v.clueMode ? v.hints[v.stage - 1] ?? null : v.bought;
      if (real) out.push({ kind: 'hint', text: real });
      const known = v.hints.filter((x): x is string => !!x);
      const fakes = v.clueMode ? lieTags(v.cands0, real ? [...known, real] : known) : v.reportChoices.filter((x) => x !== real);
      const f = [...fakes].sort((a, b) => hash(`${a}:${v.qid}`) - hash(`${b}:${v.qid}`))[0];
      if (f) out.push({ kind: 'fake', text: f });
    }
    return out;
  };
  /** 教える：答えの色を選ぶ → 何を渡すかを選ぶ → 相手の返事（嘘かどうかは答え合わせで分かり、信頼に残る。core/cin_help.ts） */
  const giveFlow = async (npc: NpcId, api: HallTalkApi) => {
    const S = st();
    const mine = cinTeamOf(S, 'hero');
    const laneHint = (l: number) => {
      const os = giveOpts(npc, l);
      if (!os.length) return cinTeamOf(S, npc)?.lanes[l]?.status !== 'solving' ? t('cin.give.lane.theirs') : t('cin.give.lane.none');
      if (os.some((o) => o.kind === 'sure')) return t('cin.give.lane.sure');
      if (os.some((o) => o.kind === 'think')) return t('cin.give.lane.think');
      if (os.some((o) => o.kind === 'letter')) return t('cin.give.lane.letter');
      return t('cin.give.lane.other');
    };
    const avail = [0, 1, 2].filter((l) => giveOpts(npc, l).length);
    if (!avail.length) return;
    const lane = avail.length === 1 && mine?.lanes.length === 1 ? avail[0] : await choose<number | null>(t('cin.give.title', { name: nm(npc) }), h('div', { class: 'small dim' }, t('cin.give.laneNote')), [
      ...[0, 1, 2].map((l) => ({ label: t('cin.give.laneLabel', { lane: laneName(l) }), value: l as number | null, disabled: !avail.includes(l), hint: laneHint(l), kind: avail.includes(l) && l === avail[0] ? ('primary' as const) : undefined })),
      { label: t('common.cancel'), value: null },
    ], { pauses: false, cancel: null });
    if (lane === null || phase() !== 'answer') return;
    const os = giveOpts(npc, lane);
    if (!os.length) return;
    const label = (o: { kind: GiveKind; text?: string }) => t(`cin.give.opt.${o.kind}`, { text: o.text ?? '' });
    const hintOf = (o: { kind: GiveKind }) => (o.kind === 'type' ? t('cin.give.optHint.type') : o.kind === 'fake' ? t('cin.give.optHint.fake') : o.kind === 'think' ? t('cin.give.optHint.think') : undefined);
    const pick = await choose<number | null>(t('cin.give.title2', { name: nm(npc), lane: laneName(lane) }), h('div', { class: 'small dim' }, t('cin.give.note')), [
      ...os.map((o, i) => ({ label: label(o), value: i as number | null, hint: hintOf(o), kind: i === 0 ? ('primary' as const) : undefined })),
      { label: t('common.cancel'), value: null },
    ], { pauses: false, cancel: null });
    if (pick === null || phase() !== 'answer') return;
    const o = os[pick];
    if (o.kind === 'letter') {
      if (!eng.validate(slot.state, 'hero', { t: 'gift', to: npc, lane })) return;
      ui.submit({ t: 'gift', to: npc, lane });
      Sound.se('confirm');
      const g = (st().gifts ?? []).filter((x) => x.from === 'hero' && x.to === npc).pop();
      if (g) toast(t('cin.give.letterDone', { name: nm(npc), n: g.idx + 1, ch: g.ch }), 'info', 3200);
      api.say(tn('cin.give.re.letter', npc));
      return;
    }
    if (o.kind === 'hint' || o.kind === 'fake') {
      if (!o.text || !eng.validate(slot.state, 'hero', { t: 'xhint', to: npc, text: o.text, face: true, lane })) return;
      ui.submit({ t: 'xhint', to: npc, text: o.text, face: true, lane, at: atNow(npc) });
      Sound.se('confirm');
      api.say(tn('cin.tellHint.thanks', npc));
      return;
    }
    let text = o.text ?? null;
    if (o.kind === 'type') text = await typeText({ title: t('cin.give.typeTitle', { lane: laneName(lane) }), placeholder: t('cin.proposePh'), maxLength: 30, ok: t('cin.next'), cancel: t('common.cancel') });
    text = text?.trim() ?? null;
    if (!text || !eng.validate(slot.state, 'hero', { t: 'xtell', to: npc, text, face: true, lane })) return;
    ui.submit({ t: 'xtell', to: npc, text, face: true, lane, at: atNow(npc) });
    Sound.se('confirm');
    api.say(tn(o.kind === 'sure' ? 'cin.give.re.sure' : 'cin.give.re.think', npc, { text }));
  };
  /** id が主人公あてに預かっている話があるか */
  const holding = (id: NpcId) => st().qi >= 0 && ((st().gifts ?? []).some((x) => x.q === st().qi && x.to === 'hero' && x.from === id && x.held) || st().tips.some((x) => x.q === st().qi && x.to === 'hero' && x.from === id && x.held) || (st().xhints ?? []).some((x) => x.q === st().qi && x.to === 'hero' && x.from === id && x.held));
  /** 会って話を聞く（会話の始めに出す。1 文字・答えを、その人の口調で） */
  const hearCaller = async (id: NpcId, api: HallTalkApi) => {
    const g = (st().gifts ?? []).find((x) => x.q === st().qi && x.to === 'hero' && x.from === id && x.held);
    const tp = st().tips.find((x) => x.q === st().qi && x.to === 'hero' && x.from === id && x.held);
    const xh = (st().xhints ?? []).find((x) => x.q === st().qi && x.to === 'hero' && x.from === id && x.held);
    ui.submit({ t: 'meet', from: id });
    // 受付（密会の場所）で会ったところを、居合わせた仲間に見られる
    if (s.actors.hero.pos.room === RECEPTION) for (const m of npcs) if (team(m) === team('hero') && s.actors[m]?.pos.room === RECEPTION) saw(m, 'hero', id, 'desk');
    // 扉の向こうからの呼びかけに出て行った：会議室に残った仲間は、誰に呼ばれて出たかを知っている（少し疑われる。問い詰めの種）
    const mine = team('hero');
    if (mine && s.actors.hero.pos.room === HALL) for (const m of npcs) if (team(m) === mine && s.actors[m]?.pos.room === MEETING_MAPS[mine]) { saw(m, 'hero', id, 'door'); adjustRel(s, m, 'hero', { wary: 2 }); }
    endCall(id);
    if (meetGoal === id) meetGoal = null;
    Sound.se('notice');
    // 自分から主人公の会議室の前まで来た人の切り出し（call か talk。talk は「こっそり来た」側の言い方）
    // 1 つずつ、押して次へ（前は続けて差し替えていたので、最後の 1 行しか読めなかった）
    api.say(tn(hash(`${id}:${st().qi}:call`) % 2 ? 'cin.knock.call' : 'cin.knock.talk', id));
    for (const line of [tp ? tn(dealsOf(st(), id).includes('hero') ? 'cin.call.tip' : tp.sure ? 'cin.call.tipSure' : 'cin.call.tipThink', id, { text: tp.text }) : null, g ? tn('cin.call.gift', id, { n: g.idx + 1, ch: g.ch }) : null, xh ? tn('cin.call.hint', id, { text: xh.text, st: xh.stage + 1 }) : null]) {
      if (!line) continue;
      await beat(api);
      api.say(line);
    }
    await oweAsk(id, api);
  };
  /**
   * 組んだ相手から「約束でしょ、そっちが当てた答えも教えて」（2026-12-19 本人の通し：呼び出しに 2 回応じたのに約束破りになった。
   * 約束は「答えが分かったら教え合う」なので、会いに行くだけでは守ったことにならない。その場で言われれば分かる）。
   * 主人公のチームが先に当て、相手のチームがまだ解いている答えを、まだ伝えていない時だけ
   */
  const oweAsk = async (id: NpcId, api: HallTalkApi) => {
    const owed = owedLanes(st(), 'hero', id);
    if (!owed.length || phase() !== 'answer') return;
    await beat(api);
    api.say(tn('cin.call.owe', id, { lane: laneName(owed[0]) }));
  };
  /** 呼び出しに応じて、会議室の前の相手のところへ歩く（相談の画面のボタンから） */
  let meetGoal: NpcId | null = null;
  setGoMeet((id) => {
    const npc = id as NpcId;
    const r = errands.get(npc);
    if (!r) return;
    if (eng.validate(slot.state, 'hero', { t: 'stepout' })) ui.submit({ t: 'stepout' });
    ui.hallBack?.();
    const hero = s.actors.hero;
    if (hero.seat) releaseSeat(s, 'hero');
    meetGoal = npc;
    const at = s.actors[npc].pos;
    setRouteTo(s, hero, HALL, { x: at.x, y: at.y + 1 });
  });

  leaveFn = () => {
    if (eng.validate(slot.state, 'hero', { t: 'stepout' })) ui.submit({ t: 'stepout' });
    ui.hallBack?.();
    if (s.actors.hero.seat) releaseSeat(s, 'hero');
  };
  // ---------- 少し席を外す（主人公・NPC。2026-12-03 本人：NPC もよく使い、外で何をしていたかが探り合いの種になる） ----------
  /** 段階ごとに、チームから 1 人まで席を外す人を決める（いつ外すか） */
  const stepPlan = new Map<string, { id: NpcId; at: number } | null>();
  let stageStart = 0;
  let stageKey = '';
  let heroPendSince = 0;
  const watchStepOut = () => {
    const key = `${st().qi}:${st().stage}:${phase()}`;
    if (key !== stageKey) { stageKey = key; stageStart = s.simTime; stepPlan.clear(); }
    if (phase() !== 'answer') return;
    const el = s.simTime - stageStart;
    for (const tm of st().teams) {
      if (tm.status !== 'solving') continue;
      if (!stepPlan.has(tm.id)) {
        const cands = tm.members.filter((m): m is NpcId => m !== 'hero' && npcs.includes(m as NpcId));
        const k = hash(`${tm.id}:${st().qi}:${st().stage}:step`);
        stepPlan.set(tm.id, cands.length && k % 100 < 45 ? { id: cands[k % cands.length], at: 5000 + (k % 13) * 1400 } : null);
      }
      const pl = stepPlan.get(tm.id);
      if (!pl || el < pl.at || st().sub !== 'talk' || errands.has(pl.id)) continue;
      stepPlan.set(tm.id, null);
      if (!eng.validate(slot.state, pl.id, { t: 'stepout' })) continue;
      ui.npc?.(pl.id, { t: 'stepout' });
      startErrand(pl.id, 'step');
    }
    // 外していた NPC が会議室に戻った（または投票が始まった）ら、戻った印
    for (const id of npcs) {
      if (!stepOutNow(st(), id) || errands.has(id)) continue;
      const tm = team(id);
      if (tm && s.actors[id].pos.room === MEETING_MAPS[tm]) {
        ui.npc?.(id, { t: 'stepin' });
        if (s.actors[id].pos.room === s.actors.hero.pos.room) say(s, id, tn('cin.fl.back', id), 2400);
      }
    }
    // 主人公：席に戻ったら戻った印。外している間の自分の番は、少し待ってから見送り・投票は支持している候補
    if (stepOutNow(st(), 'hero') && seated()) {
      ui.submit({ t: 'stepin' });
      if (buyExcuse && buyExcuse.qi === st().qi && phase() === 'answer') { const a = buyExcuse.asker; buyExcuse = null; void reportOnReturn(a); }
      // 別チームの人と会っていたのを見ていた仲間が、すぐに問いただす（チームのチャットで。答えは主人公が選ぶ。2026-12-04 本人）
      if (seenBy.splice(0).length) grillSoon();
      return;
    }
    const pend = eng.pending(slot.state).includes('hero');
    if (!stepOutNow(st(), 'hero') || !pend) { heroPendSince = 0; return; }
    if (!heroPendSince) heroPendSince = s.simTime || 1;
    const v = eng.view(slot.state, 'hero') as CinView;
    if (v.teamStatus !== 'solving') return;
    if (s.simTime - heroPendSince < 7000) return;
    heroPendSince = 0;
    const mv = cinAi(v, buildCtx(s, 'hero', 'cin', rngOf(s)));
    if (eng.validate(slot.state, 'hero', mv)) ui.submit(mv);
  };

  // ---------- 主人公が会議室を出る時の「どこ行くの？」 ----------
  /**
   * 聞く人と言い方は、その問題で何回目の外出か・聞く人の主人公への信用・残り時間・他チームとの点差で変わる
   * （2026-12-03 本人：毎回「すぐ戻ってきてね」で一辺倒。出入り多くない？など、いろんな人がいろんな言い方で）。
   * 1 回目はたいてい聞かれ、2 回目は半分ほど、3 回目からは必ず（出入りが多いと目立つ）
   */
  let heroRoomWas = s.actors.hero.pos.room;
  const heroExits = new Map<number, number>();
  let buyExcuse: { qi: number; stage: number; asker: NpcId } | null = null;
  /**
   * 「ヒントを買ってくる」と言って出た主人公が席に戻った：仲間に聞かれ、報告する。
   * 本当に買っていれば本物、組んだ相手から聞いた物、それ以外は今の候補に合いそうな言葉から（偶然当たることもある）。「やめた」も言えるが少し怪しまれる
   */
  const reportOnReturn = async (asker: NpcId) => {
    const v = eng.view(slot.state, 'hero') as CinView;
    if ((!v.clueMode && v.stage >= STAGES) || v.reports.some((r) => r.who === 'hero' && r.stage === v.stage) || !s.actors[asker]?.alive) return;
    const ask = tn('cin.repBack.ask', asker);
    chatSay(asker, ask);
    const heard = v.xhintsIn.filter((x) => x.stage === v.stage).map((x) => x.text);
    const fakes = v.reportChoices.filter((x) => x !== v.bought && !heard.includes(x)).slice(0, 3);
    const pick = await choose<string | null>(nm(asker), h('div', { class: 'col', style: 'gap:6px' }, h('div', null, `${t('cin.q.open')}${ask}${t('cin.q.close')}`),
      v.bought ? h('div', { class: 'cin-secret' }, boughtText(v)) : h('div', { class: 'small dim' }, t('cin.repBack.note'))), [
      ...(v.bought ? [{ label: `${v.bought}　${t('cin.trueMark')}`, value: v.bought as string | null, kind: 'primary' as const }] : []),
      ...heard.map((x) => ({ label: `${x}　${t('cin.repBack.heard')}`, value: x as string | null })),
      ...fakes.map((x) => ({ label: x, value: x as string | null })),
      { label: t('cin.repBack.quit'), value: '' },
    ], { pauses: false, cancel: '' });
    if (pick && eng.validate(slot.state, 'hero', { t: 'report', text: pick, aside: true, lane: heroLane() })) {
      ui.submit({ t: 'report', text: pick, aside: true, lane: heroLane() });
      return;
    }
    // やめた：少し怪しまれる
    const mates = (cinTeamOf(st(), 'hero')?.members ?? []).filter((m): m is NpcId => m !== 'hero' && npcs.includes(m as NpcId));
    for (const m of mates) adjustRel(s, m, 'hero', { wary: 1 });
    chatSay('hero', t('cin.repBack.quitSay'));
    const re = tn('cin.repBack.quitRe', asker);
    chatSay(asker, re);
    say(s, asker, re, 3200);
  };
  const watchHeroExit = () => {
    const now = s.actors.hero.pos.room;
    const was = heroRoomWas;
    heroRoomWas = now;
    if (now === was || !team('hero') || was !== MEETING_MAPS[team('hero')!] || phase() !== 'answer' || !needsRoom()) return;
    // 会議室を出たら、少し席を外した扱い（相談は止めずに続く。席に戻ると戻った印）
    if (eng.validate(slot.state, 'hero', { t: 'stepout' })) ui.submit({ t: 'stepout' });
    const qi = st().qi;
    const n = (heroExits.get(qi) ?? 0) + 1;
    heroExits.set(qi, n);
    const mates = (cinTeamOf(st(), 'hero')?.members ?? []).filter((m): m is NpcId => m !== 'hero' && s.actors[m]?.pos.room === was && !errands.has(m as NpcId));
    if (!mates.length) return;
    const roll = hash(`exit:${qi}:${n}:${s.day}`) % 100;
    if ((n === 1 && roll >= 85) || (n === 2 && roll >= 50)) return;
    // 聞く人：出入りが多い時は、信用の低い人・主導性の高い人が先に口を出す。ふだんは毎回違う人
    const asker = [...mates].sort((x, y) => {
      const w = (id: NpcId) => (n >= 3 ? (100 - rel(s, id, 'hero').trust) + (NPC_BY_ID[id]?.personality.initiative ?? 50) / 2 : 0) + (hash(`${id}:ask:${qi}:${n}`) % 60);
      return w(y) - w(x);
    })[0];
    const trust = rel(s, asker, 'hero').trust;
    const mine = team('hero')!;
    const gap = Math.min(...(['A', 'B', 'C'] as TeamId[]).filter((x) => x !== mine).map((x) => Math.abs(teamPts(x) - teamPts(mine))));
    const late = slot.stageLeft < 15_000;
    const close = st().qi > 0 && gap <= 2;
    const mood = trust < 40 ? 'cold' : n >= 3 ? 'many' : late ? 'late' : close ? 'close' : n === 2 ? 'again' : 'first';
    void (async () => {
      const r = await choose<'buy' | 'look' | 'secret'>(nm(asker), `${t('cin.q.open')}${tn(`cin.where.ask.${mood}`, asker)}${t('cin.q.close')}`, [
        { label: t('cin.where.heroBuy'), value: 'buy', kind: 'primary' },
        { label: t('cin.where.heroLook'), value: 'look' },
        { label: t('cin.where.heroSecret'), value: 'secret' },
      ], { pauses: false, cancel: 'look' });
      // 返し：怪しむ（信用が低い・出入りが多いのに内緒）／心配する（時間・点差）／快く送り出す
      const re = mood === 'cold' || (r === 'secret' && (n >= 2 || trust < 55)) ? 'doubt' : mood === 'late' || mood === 'close' || mood === 'many' ? 'worry' : 'ok';
      // 「内緒」と、出入りが多いのは少し怪しまれる（チームの全員から）
      if (r === 'secret' || n >= 3) for (const m of cinTeamOf(st(), 'hero')?.members ?? []) if (m !== 'hero') adjustRel(s, m, 'hero', { wary: r === 'secret' ? 2 : 1 });
      // 「ヒントを買ってくる」と言って出た：戻ったら報告を求められる（2026-12-04 本人）
      if (r === 'buy') buyExcuse = { qi, stage: st().stage, asker };
      if (re === 'doubt') adjustRel(s, asker, 'hero', { wary: 1 });
      const line = tn(`cin.where.re.${r}.${re}`, asker);
      toast(`${nm(asker)}${t('cin.q.open')}${line}${t('cin.q.close')}`, 'info', 3000);
      chatSay(asker, line);
    })();
  };
  /**
   * 投票の合図（2026-12-03 本人の実機：ほかの会議室や受付へ行くと、段が進んだのを見落とす）。
   * 席にいない間に投票が始まったら知らせる。投票の残りが少なくなったら一度だけ急かす
   */
  // ---------- 問い詰め（2026-12-04 本人「チーム内の人が他の人と話してたとか、チャットでそういう会話もするように」） ----------
  // 主人公のチームの会議室で、仲間が見た事・噂・違ったヒントをチームのチャットで問いただす。チャットが埋まらないよう 1 段階に 1 回まで。
  // 主人公が聞かれた時は、答え（本当のこと・否定・はぐらかす）を選ぶ
  /** 1 問目の第 1 ラウンドで、最初の問い詰めまで待つ時間（ms） */
  const FIRST_GRILL_MS = 75_000;
  const grillDone = new Set<string>();
  let grillKey = '';
  let grillAt = 0;
  let grillBusy = false;
  /** 件の種類（問いの台詞の鍵）。聞く人が噂で知っただけなら rumor */
  const grillKind = (x: CinSight & { rumor?: boolean }) => (x.kind === 'desk' && !x.with ? 'deskNone' : x.kind === 'deal' && x.rumor ? 'rumor' : x.kind);
  /** すぐ聞く（主人公が別チームの人と会って戻った時など。その段階でまだ誰も聞いていなければ） */
  const grillSoon = () => { if (!grillDone.has(`${st().qi}:${st().stage}`)) grillAt = Math.min(grillAt || Infinity, clk + 2500); };
  const grillMove = (sid: number, tone: GrillTone, o: GrillOutcome) => ({ t: 'grill', sid, tone, reply: o.reply, react: o.react, ...(o.info ? { info: o.info } : {}), ...(o.text ? { text: o.text } : {}), ...(o.other ? { other: o.other } : {}) }) satisfies CinMove;
  const grillTick = () => {
    const S = st();
    const mine = team('hero');
    const tm = mine ? S.teams.find((x) => x.id === mine) : undefined;
    if (!tm || tm.status !== 'solving' || S.sub !== 'talk' || phase() !== 'answer' || grillBusy) return;
    const key = `${S.qi}:${S.stage}`;
    // 1 問目の第 1 ラウンドは、答えの相談が始まってしばらくしてから（座って数秒で仲間どうしの責め合いが始まり、初めての人には何の話か分からなかった。2026-12-25 通しの確認）
    if (grillKey !== key) { grillKey = key; grillAt = clk + (S.qi === 0 && S.stage === 1 ? FIRST_GRILL_MS : 9000) + (hash(`grill:${key}:${s.day}`) % 9000); }
    if (grillDone.has(key) || clk < grillAt || slot.stageLeft < 25_000) return;
    const room = MEETING_MAPS[mine!];
    const here = (m: CharId) => m !== 'hero' && npcs.includes(m as NpcId) && s.actors[m]?.pos.room === room && !errands.has(m as NpcId) && !stepOutNow(S, m);
    const tl = topLayer();
    const heroFree = seated() && (!tl || tl.name === 'hallScreen');
    const ps = (id: CharId) => NPC_BY_ID[id as NpcId]?.personality;
    const opts: { asker: NpcId; x: CinSight & { rumor: boolean }; sc: number }[] = [];
    for (const m of tm.members) {
      if (!here(m)) continue;
      for (const x of grillTopics(S, m)) {
        if (x.who === 'hero' && !heroFree) continue;
        if (x.who !== 'hero' && !here(x.who)) continue;
        const sc = (x.who === 'hero' ? 60 : 0) + (x.kind === 'hint' ? 20 : 0) + (100 - rel(s, m, x.who).trust) / 2 + (ps(m)?.dominance ?? 50) / 4 + (ps(m)?.initiative ?? 50) / 4 + (hash(`${m}:${x.id}`) % 20);
        opts.push({ asker: m as NpcId, x, sc });
      }
    }
    const pick = opts.sort((a, b) => b.sc - a.sc)[0];
    if (!pick) return;
    grillDone.add(key);
    // 見ても黙っていることもある（主人公のことは聞きやすい）
    if (hash(`grill:${key}:${pick.x.id}:${pick.asker}`) % 100 >= (pick.x.who === 'hero' ? 85 : 70)) return;
    const { asker, x } = pick;
    const tone: GrillTone = (ps(asker)?.dominance ?? 50) >= 60 || rel(s, asker, x.who).trust < 40 ? 'hard' : 'soft';
    const k = grillKind(x);
    const line = tn(`cin.grill.ask.${k}.${tone}`, asker, { name: nm(x.who), with: x.with ? nm(x.with) : '', team: x.with ? team(x.with) ?? '' : '', text: x.text ?? '' });
    if (s.actors.hero.pos.room === room) say(s, asker, line, 3400);
    const members = tm.members;
    if (x.who !== 'hero') {
      const o = grillAnswer(s, S, asker, x, tone);
      if (ui.npc?.(asker, grillMove(x.id, tone, o))) { applyGrill(s, members, asker, x.who, tone, o); void debate(asker, x.who, o, k); }
      return;
    }
    grillBusy = true;
    Sound.se('notice');
    void choose<'truth' | 'deny' | 'deflect'>(t('cin.grill.heroTitle', { name: nm(asker) }), h('div', { class: 'col', style: 'gap:6px' }, h('div', null, `${t('cin.q.open')}${line}${t('cin.q.close')}`), h('div', { class: 'small dim' }, t('cin.grill.heroNote'))), [
      { label: t('cin.grill.heroTruth'), value: 'truth', kind: 'primary', hint: t('cin.grill.heroTruthHint') },
      { label: t('cin.grill.heroDeny'), value: 'deny', hint: t('cin.grill.heroDenyHint') },
      { label: t('cin.grill.heroDeflect'), value: 'deflect', hint: t('cin.grill.heroDeflectHint') },
    ], { pauses: false, cancel: 'deflect' }).then((ans) => {
      grillBusy = false;
      const o = heroAnswer(s, st(), asker, x, ans);
      if (ui.npc?.(asker, grillMove(x.id, tone, o))) { applyGrill(s, members, asker, 'hero', tone, o); void debate(asker, 'hero', o, k); }
    });
  };
  // ---------- チームの議論（core/cin_debate.ts。2026-12-04 本人「指摘で終わらず、チームが議論を始める。打開策もある」） ----------
  /** 端末を使うのを仲間に見られた回数（問題ごと） */
  const devSeen = new Map<string, number>();
  const devCount = (id: CharId) => devSeen.get(`${st().qi}:${id}`) ?? 0;
  /** 取り決め（端末で聞いた事は全部出す）に乗った時の、見られた回数（それより増えたら破った） */
  const ruleAt = new Map<CharId, string>();
  let debating = false;
  const debVars = (vars?: Record<string, string | number>) => {
    const out: Record<string, string | number> = {};
    for (const [k, x] of Object.entries(vars ?? {})) out[k] = typeof x === 'string' && st().players.includes(x as CharId) ? nm(x as CharId) : x;
    if (typeof out.name === 'string' && out.nameS === undefined) out.nameS = t('cin.deb.nameS', { name: out.name });
    return out;
  };
  const playLines = async (ls: DebateLine[]) => {
    for (const l of ls) {
      if (l.who !== 'hero' && !s.actors[l.who]?.alive) continue;
      const text = l.who === 'hero' ? t(l.key, debVars(l.vars)) : tn(l.key, l.who as NpcId, debVars(l.vars));
      chatSay(l.who, text);
      if (l.who !== 'hero' && s.actors[l.who].pos.room === s.actors.hero.pos.room) say(s, l.who as NpcId, text, 3200);
      await wait(2600);
    }
  };
  const debate = async (asker: CharId, target: CharId, o: GrillOutcome, kind: string) => {
    const S = st();
    const tm = cinTeamOf(S, 'hero');
    if (debating || !tm || phase() !== 'answer') return;
    const qk = `${S.qi}`;
    const broke = ruleAt.has(target) && ruleAt.get(target)!.startsWith(`${qk}:`) && devCount(target) > Number(ruleAt.get(target)!.split(':')[1]);
    const behind = (['A', 'B', 'C'] as TeamId[]).some((x) => x !== tm.id && teamPts(x) > teamPts(tm.id));
    const c = { deviceSeen: devCount(target), broke, left: slot.stageLeft, behind, kind };
    if (!sparks(o, c)) return;
    debating = true;
    try {
      const seed = `deb:${S.qi}:${S.stage}:${target}:${asker}`;
      await wait(2200);
      const d: Debate = planDebate(s, S, tm.members, asker, target, o, c, seed);
      await playLines(d.lines);
      let side: 'press' | 'cover' | 'watch' = 'watch';
      let out: DebateOut;
      const heatLabel = t(d.heat >= 65 ? 'cin.deb.heat.hi' : d.heat >= 40 ? 'cin.deb.heat.mid' : 'cin.deb.heat.lo');
      // エミリーとしりとりをしていたなら、白状もできる（10 億かかっているのに、と怒られるか、笑われるか）
      if (target === 'hero' && pm.shiriNow()) d.outs.splice(Math.max(0, d.outs.length - 2), 0, 'silly');
      if (target === 'hero') {
        Sound.se('notice');
        out = await choose<DebateOut>(t('cin.deb.heroTitle'), h('div', { class: 'small dim' }, t('cin.deb.heroNote', { heat: heatLabel })),
          d.outs.map((x) => ({ label: t(`cin.deb.opt.${x}`, { emily: nm('npc_09_asahina' as CharId) }), value: x, hint: t(`cin.deb.optHint.${x}`), ...(x === 'share' ? { kind: 'primary' as const } : {}) })), { pauses: false, cancel: 'justify' });
      } else {
        if (seated()) {
          side = await choose<'press' | 'cover' | 'watch'>(t('cin.deb.joinTitle', { name: nm(target) }), h('div', { class: 'small dim' }, heatLabel), [
            { label: t('cin.deb.join.press'), value: 'press', hint: t('cin.deb.joinHint.press', { name: nm(target) }) },
            { label: t('cin.deb.join.cover'), value: 'cover', hint: t('cin.deb.joinHint.cover', { name: nm(target) }) },
            { label: t('cin.deb.join.watch'), value: 'watch' },
          ], { pauses: false, cancel: 'watch' });
          if (side !== 'watch') { chatSay('hero', t(`cin.deb.hero.${side}`, { name: nm(target) })); await wait(1800); }
        }
        out = npcOut(d, target, seed);
      }
      const end = resolveOut(s, st(), tm.members, d, out, seed, side);
      await playLines(end.lines);
      if (end.rule) ruleAt.set(target, `${qk}:${devCount(target)}`);
    } finally { debating = false; }
  };
  /** 受付でこそこそ（別チームの人への伝言を預けに来た人）を、居合わせた人が見る */
  let deskLook = 0;
  const watchDesk = () => {
    if (clk < deskLook) return;
    deskLook = clk + 1000;
    for (const [id, r] of errands) {
      if (!r.arrived || (r.kind !== 'tip' && r.kind !== 'gift') || s.actors[id]?.pos.room !== RECEPTION) continue;
      for (const o of [...npcs, 'hero' as CharId]) if (o !== id && s.actors[o]?.pos.room === RECEPTION) saw(o, id, r.to && team(r.to) !== team(id) && s.actors[r.to]?.pos.room === RECEPTION ? r.to : null, 'desk');
    }
  };

  // ---------- 相談の速さ（2026-12-04 本人「チャットが速い」「着席してすぐ候補をバンバン出す」） ----------
  // NPC の相談の手は stepNpcs では出さず（engine.held）、ここでチームごとに 1 人ずつ、数秒あけて出す。
  // 1 問目の最初は、仲間がそろってから雑談（得意？・強そう）→ お題を探る → 候補、の順。2 問目からは振り返りの後に短く探ってから。
  // 締切が近い（残り 25 秒）時は詰めて出す（時間切れの手は matchui が unhold して一度に）
  let clk = 0;
  const paceAt = new Map<TeamId, number>();
  const paceKey = new Map<TeamId, string>();
  const talkQ: { at: number; who: NpcId; text: string; room: string; lane?: number; /** 連想の一言（その段）。案が出たら続きは言わない */ brain?: number }[] = [];
  const queueTalk = (room: string, lines: [NpcId, string][], gap = 4400) => {
    lines.forEach(([who, text], i) => talkQ.push({ at: clk + 600 + i * gap, who, text, room }));
    return 600 + lines.length * gap;
  };
  /** 1 問目：仲間どうしの雑談から入る。2 問目から・2 段階目から：新しいヒントを見て探る一言 */
  const warmLines = (tm: TeamId, mates: NpcId[]): [NpcId, string][] => {
    const S = st();
    const v = eng.view(slot.state, 'hero') as CinView;
    const hint = nestQ(S.stage >= 1 ? (v.hints[S.stage - 1] ?? v.hints[v.hints.length - 1] ?? '') : '');
    const n = [...v.mask].filter((c) => c !== ' ').length;
    const order = [...mates].sort((a, b) => hash(`${a}#w${S.qi}`) - hash(`${b}#w${S.qi}`));
    const a = order[0];
    if (!a) return [];
    // 2 問目から・2 段階目から：ヒントの話は相談の始まり（brainTalk）がする（2026-12-06 本人の案）
    if (S.stage > 1 || S.qi > 0) return [];
    void hint; void n;
    const b = order[1] ?? a;
    const c = order[2] ?? b;
    // 強そうと言われる人：論理の高い仲間（ときどき主人公）
    const members = st().teams.find((x) => x.id === tm)?.members ?? [];
    const others = members.filter((m) => m !== c);
    const strong = hash(`${tm}:strong`) % 3 === 0 && others.includes('hero') ? 'hero'
      : [...others].filter((m) => m !== 'hero').sort((x, y) => (NPC_BY_ID[y as NpcId]?.stats.logic ?? 5) - (NPC_BY_ID[x as NpcId]?.stats.logic ?? 5))[0] ?? 'hero';
    return [
      [a, tn('cin.warm.ask', a)],
      [b, tn(`cin.warm.self.${skillIdx(b)}`, b)],
      [c, tn('cin.warm.praise', c, { name: nm(strong) })],
    ];
  };
  // 相談の画面を開いている間もフィールドの毎コマとは別に進める（200ms ごと。時計が止まっている間は止める）
  const paceIv = window.setInterval(() => { if (!clockPaused() && !eng.done(slot.state)) pace(200); }, 200);
  if (import.meta.env.VITE_CHANNEL !== 'product') (window as unknown as { __fcCinPace?: () => unknown }).__fcCinPace = () => ({ clk, q: talkQ.map((x) => x.at), at: Object.fromEntries(paceAt), key: Object.fromEntries(paceKey), paced: st().paced, paused: clockPaused() });
  /**
   * NPC どうしの裏の約束（端末の個別チャットで、仲間の案に乗ると約束する）。打っているところは同じ部屋の人に見られる
   * （主人公も見れば問い詰めの種。2026-12-04 本人「NPC どうしの密約」）
   */
  let pactLook = 0;
  const npcPacts = () => {
    if (clk < pactLook || phase() !== 'answer' || st().sub !== 'talk') return;
    pactLook = clk + 4000;
    const S = st();
    const pool = npcs.filter((id) => s.actors[id]?.alive && !trips.has(id) && !stepOutNow(S, id));
    if (!pool.length) return;
    const a = pool[hash(`pact:${S.qi}:${S.stage}:${Math.floor(clk / 4000)}`) % pool.length];
    const mates = pool.filter((b) => b !== a && team(b) === team(a) && !!S.teams.find((x) => x.members.includes(b))?.cands.some((c) => c.by === b));
    const b = mates.sort((x, y) => rel(s, a, y).like + rel(s, a, y).trust / 3 - (rel(s, a, x).like + rel(s, a, x).trust / 3))[0];
    if (!b) return;
    const r = rel(s, a, b);
    const chance = 0.06 + Math.max(0, r.like) / 600 + Math.max(0, r.trust - 50) / 500 + (NPC_BY_ID[a].personality.scheming ?? 50) / 1500;
    if ((hash(`pactgo:${a}:${S.qi}:${S.stage}:${Math.floor(clk / 4000)}`) % 1000) / 1000 >= chance) return;
    if (!eng.validate(slot.state, a, { t: 'pact', back: b })) return;
    ui.npc?.(a, { t: 'pact', back: b });
    const room = s.actors[a]?.pos.room;
    for (const m of [...npcs, 'hero' as CharId]) if (m !== a && team(m) === team(a) && s.actors[m]?.pos.room === room) saw(m, a, null, 'device');
    if (s.actors.hero.pos.room === room) say(s, a, t('cin.pm.deviceBubble'), 2400);
  };
  // ---------- 相談の始まり：ヒントから連想を話す（2026-12-06 本人の案。core/cin_brain.ts） ----------
  /** チームごとの「いま話している答え」の鍵（お題:段:答え）と、連想の時間が終わる時刻 */
  const brainKey = new Map<TeamId, string>();
  const brainEnd = new Map<TeamId, number>();
  /** 今の考える時間が、答えに取りかかった時（lane）か新しいヒントの時（hint）か */
  const thinkFresh = new Map<TeamId, 'lane' | 'hint'>();
  /** 推理の強い人が「それっぽい」と言った答え（後で「さっき〇〇が言ってた」と拾う。お題:チーム:答え → 言った人と言葉） */
  /** 連想で言った一言（同じ人が同じ文をくり返さないように） */
  const brUsed = new Set<string>();
  const nearSaid = new Map<string, { who: NpcId; text: string; stage: number }>();
  /** 相談中のちょっとした出来事を出した段（お題:段:チーム） */
  const evDone = new Set<string>();
  /** 推理の強さ（インサイトの能力。同じ人でも段ごとに少し揺れる：ふつうの人がたまに的外れ、たまに冴える） */
  const sharpOf = (m: NpcId, salt: string) => Math.max(0, Math.min(1, matchSkill('cin', levelStats(NPC_BY_ID[m]?.stats ?? NPC_BY_ID.npc_02_kanzaki.stats, 'cin', s.difficulty)) + ((hash(`${m}:${salt}:sh`) % 31) - 15) / 100));
  /**
   * 答えに取りかかった時・新しいヒントが出た時：いきなり候補ではなく、ヒントから考えられることを話し始める。
   * 主人公のチームは台詞を相談のチャットに流し、その間は NPC の手（提案・賛成）を止める。ほかのチームも同じだけ間を取る（不公平にしない）
   */
  const brainTalk = (tm: CinState['teams'][number], room: string, mates: NpcId[], mine: boolean) => {
    const S = st();
    if (tm.lanes.every((l) => !!l.pick)) return;
    // 取りかかる答えがまだ決まっていない時は、解けていない最初の答え（当てた答えの連想を話し始めない）
    const cur = tm.cur ?? Math.max(0, tm.lanes.findIndex((l) => l.status === 'solving' && !l.pick));
    if (tm.lanes[cur]?.status !== 'solving') return;
    const bk = `${S.qi}:${S.stage}:${cur}`;
    const prev = brainKey.get(tm.id);
    if (prev === bk) return;
    brainKey.set(tm.id, bk);
    const fresh: 'lane' | 'hint' = prev && prev.startsWith(`${S.qi}:`) && !prev.startsWith(`${S.qi}:${S.stage}:`) ? 'hint' : 'lane';
    thinkFresh.set(tm.id, fresh);
    const start = Math.max(clk, paceAt.get(tm.id) ?? 0);
    if (!mine) {
      const end = start + (fresh === 'hint' ? 13_000 : 21_000);
      paceAt.set(tm.id, end);
      brainEnd.set(tm.id, end);
      return;
    }
    const here = mates.filter((m) => s.actors[m]?.alive && s.actors[m].pos.room === room);
    const who = here[0] ?? mates[0];
    if (!who) return;
    const v = cinView(S, who, cur);
    const n = [...v.mask].filter((c) => c !== ' ').length;
    const hints = v.hints.filter((x): x is string => !!x);
    const out = brainstorm({ n, hints, cands: v.cands0, stage: S.stage, topic: v.topic, fresh }, (here.length ? here : mates).map((m) => ({ id: m, sharp: sharpOf(m, bk) })), `${S.qi}:${tm.id}:${bk}`);
    let at = start + 600;
    // 始まりの一言（「まず〇〇から浮かぶものを」）は、同じ試合でまだ言っていない人へ回す。絞り込みの一言は、同じお題で同じ人が 2 回言わない
    // （答えとラウンドの数だけ、同じ人が同じ文を言っていた。2026-12-24 通しの点検）
    // 的外れを言って指摘される一幕（off → offNo → offRe）は、同じ人どうしでは 1 お題に 1 回だけ
    const offAgain = out.lines.some((l) => l.key === 'cin.br.off' && brUsed.has(`${S.qi}:${l.who}:${l.key}`));
    const lines = out.lines.filter((l) => !(offAgain && l.kind.startsWith('off'))).flatMap((l) => {
      const open = l.kind === 'open';
      const key = (w: string) => `${open ? '' : S.qi}:${w}:${l.key}`;
      const who2 = open ? [l.who as NpcId, ...(here.length ? here : mates)].find((m) => !brUsed.has(key(m))) : brUsed.has(key(l.who)) && (l.kind === 'lean' || l.kind === 'lost' || l.kind === 'len') ? undefined : (l.who as NpcId);
      if (!who2) return [];
      brUsed.add(key(who2));
      return [{ ...l, who: who2 }];
    });
    for (const l of lines) {
      const id = l.who as NpcId;
      const text = tn(l.key, id, l.vars);
      talkQ.push({ at, who: id, text, room, lane: cur, brain: S.stage });
      // 長い文ほど読む時間を取る（5〜8 秒。2026-12-06 本人：個別チャットをしていると会議室の話に追いつけない）
      at += 4600 + Math.min(3000, [...text].length * 60);
    }
    if (out.near) nearSaid.set(`${S.qi}:${tm.id}:${cur}`, { who: out.near.who as NpcId, text: out.near.text, stage: S.stage });
    const end = at + 1200;
    paceAt.set(tm.id, end);
    brainEnd.set(tm.id, end);
  };
  /**
   * 相談の途中のちょっとした出来事（主人公のチーム、段ごとに 1 回まで）：整理する人・さっきの読みを拾う人・黙り込む・10 億の重み。
   * 人の性格で起きる物が変わる
   */
  const talkEvent = (tm: CinState['teams'][number], room: string, mates: NpcId[]) => {
    const S = st();
    const ek = `${S.qi}:${S.stage}:${tm.id}`;
    if (evDone.has(ek)) return;
    const here = mates.filter((m) => s.actors[m]?.alive && s.actors[m].pos.room === room);
    if (here.length < 2) return;
    const cur = tm.cur ?? 0;
    const pick2 = (xs: NpcId[], salt: string) => xs[hash(`${ek}:${salt}`) % xs.length];
    const say2 = (a: NpcId, ka: string, b: NpcId, kb: string, vars: Record<string, string | number> = {}) => {
      evDone.add(ek);
      talkQ.push({ at: clk + 1500, who: a, text: tn(ka, a, vars), room, lane: cur });
      talkQ.push({ at: clk + 6500, who: b, text: tn(kb, b, vars), room, lane: cur });
    };
    // さっき強い人が言った答えが、新しいヒントでも合っている → 別の仲間が拾う
    const ns = nearSaid.get(`${S.qi}:${tm.id}:${cur}`);
    if (ns && ns.stage < S.stage && here.includes(ns.who)) {
      const v = cinView(S, ns.who, cur);
      const fits = v.cands0.find((c) => c.t === ns.text);
      if (fits && v.hints.every((x) => !x || clueFits(fits.t, fits.tags, x))) {
        const by = here.filter((m) => m !== ns.who);
        if (by.length) { say2(pick2(by, 'rc'), 'cin.ev.recall', ns.who, 'cin.ev.recallRe', { name: nm(ns.who), x: `「${ns.text}」` }); return; }
      }
    }
    const roll = hash(`${ek}:ev`) % 100;
    const cands = tm.cands.filter((c) => c.lane === cur);
    const lead = [...here].sort((a, b) => (NPC_BY_ID[b]?.personality.dominance ?? 50) - (NPC_BY_ID[a]?.personality.dominance ?? 50))[0];
    const greedy = here.filter((m) => (NPC_BY_ID[m]?.personality.greed ?? 50) >= 60);
    const other = (not: NpcId) => pick2(here.filter((m) => m !== not), `o:${not}`);
    if (cands.length >= 2 && roll < 45) say2(lead, 'cin.ev.sum', other(lead), 'cin.ev.sumRe', { list: cands.slice(-4).map((c) => `「${c.text}」`).join(t('eng.listSep')) });
    else if (greedy.length && roll < 70) { const g = pick2(greedy, 'g'); say2(g, 'cin.ev.stakes', other(g), 'cin.ev.stakesRe'); }
    else { const a = pick2(here, 'q'); say2(a, 'cin.ev.quiet', other(a), 'cin.ev.quietRe'); }
  };
  /**
   * 最初の案が出るまでのつぶやき（2026-12-16 本人。core/cin_murmur.ts）：連想の話の後、その答えで最初の案が出るまで、
   * 「範囲広いよね」「ん〜〇〇かなあ」をぽつぽつ言う。主人公のチームだけ・NPC の手には関わらない
   */
  const mm = { key: '', idx: 0, next: 0, used: [] as string[], kinds: [] as string[], moves: -1, quiet: 0 };
  const murmurTick = (tm: CinState['teams'][number], room: string, mates: NpcId[]) => {
    const S = st();
    const cur = tm.cur ?? 0;
    if (tm.lanes[cur]?.pick || tm.lanes[cur]?.status !== 'solving') return;
    // 案が出た後も、相談が 12 秒止まったら、案とは別の言葉をぽつぽつ言う（黙ったまま時間が過ぎないように）
    const has = tm.cands.filter((c) => c.lane === cur);
    const lull = has.some((c) => c.stage === S.stage);
    const moves = S.log.filter((e) => e.team === tm.id && e.kind !== 'pass').length;
    if (moves !== mm.moves) { mm.moves = moves; mm.quiet = clk; }
    if (lull && clk - mm.quiet < 12_000) return;
    const end = brainEnd.get(tm.id) ?? 0;
    if (clk < end + 2500 || talkQ.some((x) => x.room === room)) return;
    const key = `${S.qi}:${S.stage}:${cur}`;
    if (mm.key !== key) Object.assign(mm, { key, idx: 0, next: 0, used: [], kinds: [] });
    if (clk < mm.next) return;
    const here = mates.filter((m) => s.actors[m]?.alive && s.actors[m].pos.room === room && !stepOutNow(S, m));
    if (!here.length) return;
    if (lull) {
      for (const c of has) if (!mm.used.includes(c.text)) mm.used.push(c.text);
      // もう案は出ているので「そろそろ誰か案を」は言わない・始まりの一言もやり直さない
      if (!mm.kinds.includes('soon')) mm.kinds.push('soon');
      mm.idx = Math.max(1, mm.idx);
    }
    const v = cinView(S, here[0], cur);
    const n = [...v.mask].filter((c) => c !== ' ').length;
    const hints = v.hints.filter((x): x is string => !!x);
    const bk = brainKey.get(tm.id) ?? key;
    const lines = murmur({ n, hints, cands: v.cands0, stage: S.stage, topic: v.topic, fresh: thinkFresh.get(tm.id) ?? 'lane', used: mm.used, kinds: mm.kinds, heroHere: s.actors.hero.pos.room === room },
      here.map((m) => ({ id: m, sharp: sharpOf(m, bk) })), mm.idx, `${S.qi}:${tm.id}:${key}:mm`);
    mm.idx++;
    let at = clk + 300;
    for (const l of lines) {
      mm.kinds.push(l.kind);
      const text = tn(l.key, l.who as NpcId, l.vars);
      talkQ.push({ at, who: l.who as NpcId, text, room, lane: cur });
      at += 3800 + Math.min(2400, [...text].length * 50);
    }
    // 次まで 7〜10 秒（読む時間を取る。2026-12-06 本人「チャットが早すぎて追いつかない」）
    mm.next = at + (lull ? 7000 : 3500) + (hash(`${key}:${mm.idx}:gap`) % 4) * 1000;
  };
  /** 考える時間の長さ：答えに取りかかった時は長め、新しいヒントの時は短め（cin.json npc.thinkSeconds） */
  const thinkMs = (id: TeamId) => {
    const fresh = thinkFresh.get(id) ?? 'lane';
    const ts = (CIN.npc as { thinkSeconds?: { lane: number; hint: number } }).thinkSeconds ?? { lane: 30, hint: 15 };
    return (fresh === 'hint' ? ts.hint : ts.lane) * 1000;
  };
  const thinkSaid = new Set<string>();
  /** 考える時間の一言（主人公のチーム、1 回）：組んでいる相手がいれば「向こうのヒントも聞いてみて」 */
  const thinkLine = (tm: CinState['teams'][number], room: string, mates: NpcId[]) => {
    const S = st();
    const k = `${S.qi}:${S.stage}:${tm.cur ?? 0}`;
    // 最終ラウンドは、もう次のヒントが無い（「ヒントをもう少し見たい」と言わない）
    if (S.stage >= STAGES || thinkSaid.has(k) || clk - (brainEnd.get(tm.id) ?? 0) < 6000) return;
    thinkSaid.add(k);
    const here = mates.filter((m) => s.actors[m]?.alive && s.actors[m].pos.room === room);
    if (!here.length) return;
    const who = here[hash(`${k}:think`) % here.length];
    const dealt = dealsOf(S, 'hero').length > 0;
    talkQ.push({ at: clk + 400, who, text: tn(dealt ? 'cin.think.0' : 'cin.think.1', who), room, lane: tm.cur ?? 0 });
  };
  /**
   * お題の答え合わせが済んだら、別チームの人を助けた結果を関係に残す（core/cin_help.ts）。
   * 主人公に助けられた人は、休憩の間に「さっきはありがとう」「答え合ってた」（嘘なら「違ったよね」）を言いに来る（2026-12-16 本人）
   */
  const thanksDue = ((slot as unknown as { _cinThanks?: Map<NpcId, CinHelp> })._cinThanks ??= new Map<NpcId, CinHelp>());
  const watchHelp = () => {
    const fresh = applyCinHelp(s, st());
    if (!fresh.length) return;
    const byTo = new Map<NpcId, CinHelp[]>();
    for (const x of fresh) if (x.from === 'hero' && x.to !== 'hero' && s.actors[x.to]?.alive) byTo.set(x.to as NpcId, [...(byTo.get(x.to as NpcId) ?? []), x]);
    thanksDue.clear();
    // 最後のお題の後は休憩が無い（試合の後の話題は core/cin_social.ts）
    if (phase() === 'done' || st().qi >= topicCount(st()) - 1 && phase() !== 'break') return;
    for (const [to, list] of byTo) { const top = topHelp(list); if (top) thanksDue.set(to, top); }
  };
  /** 休憩のお礼（一度だけ）。lie は文句 */
  const thanksLine = (npc: NpcId): string | null => {
    const x = thanksDue.get(npc);
    if (!x) return null;
    thanksDue.delete(npc);
    return tn(`cin.thx.${x.kind}`, npc, { text: x.text ?? '', lane: laneName(x.lane) });
  };
  /**
   * 休憩の小さな出来事（2026-12-18 本人。core/cin_rest.ts）：休憩ごとに NPC 1 人が話しかけに来る。
   * 終わったお題で主人公と呼び出しのやり取りがあった人はまずその話（お礼・「役に立った？」・嘘の問い詰めや気まずさ）、
   * 続けて人となりの話（さっき考えていた言葉・仲間を信じていいか・順位の不安・疲れた・自分のこと）に主人公が返す（乗る・流す・探る）。
   * 会場が作り直されても同じ休憩で二度来ないように、枠に覚える（保存はしない）
   */
  const rest = slotMem(slot, 'cinRest', () => ({ plans: new Map<number, RestPlan | null>(), done: new Set<number>(), came: [] as NpcId[], used: new Map<NpcId, RestTopic[]>(), last: null as RestTopic | null }));
  const restNow = (): RestPlan | null => (phase() === 'break' && !rest.done.has(st().qi) ? rest.plans.get(st().qi) ?? null : null);
  const restPending = (id: NpcId) => restNow()?.npc === id && !!s.actors[id]?.alive;
  const wantsCome = (id: NpcId) => wantsDeal(id) || restPending(id);
  /**
   * 休憩中、ホールのスクリーン（全体の順位）を見てのつぶやき（2026-12-18 本人の通し「今の順位についてもつぶやくように」）。
   * 立ち話の吹き出しはそのままに、空いている人が 1 人ずつ頭の上に一言。1 回の休憩で 1 人 1 回・合わせて 5 回まで。
   * 中身は今の点から決まる：自分が 1 位／ほかの人（主人公を含む）が 1 位／自分の順位（上・中・下）／チームの合計の 1 番・最下位
   */
  const rankTalk = { q: -1, said: new Set<NpcId>(), next: 0 };
  const watchRankTalk = () => {
    const S = st();
    if (phase() !== 'break') return;
    if (rankTalk.q !== S.qi) { rankTalk.q = S.qi; rankTalk.said.clear(); rankTalk.next = clk + 2500; }
    if (clk < rankTalk.next || rankTalk.said.size >= 5) return;
    const room = s.actors.hero.pos.room;
    const free = npcs.filter((id) => {
      const a = s.actors[id];
      return !!a?.alive && !rankTalk.said.has(id) && a.pos.room === room && id !== coming && !mingle.busy(id) && !restPending(id) && !(a.bubble && a.bubble.until > s.simTime);
    });
    if (!free.length) { rankTalk.next = clk + 1500; return; }
    const id = free[hash(`${S.qi}:rk:${rankTalk.said.size}`) % free.length];
    const line = rankLine(S, id);
    rankTalk.said.add(id);
    rankTalk.next = clk + 4200 + (hash(`${S.qi}:${id}:rkgap`) % 2500);
    if (line) say(s, id, line, 3600);
  };
  /** 今の点から、その人の順位のつぶやきを 1 つ選ぶ（人と問題ごとに決まる） */
  const rankLine = (S: CinState, id: NpcId): string | null => {
    const pts = (p: CharId) => S.pts[p] ?? 0;
    const players = S.players.filter((p) => p === 'hero' || !!s.actors[p]?.alive);
    if (!players.some((p) => pts(p) > 0)) return null;
    const rankOf = (p: CharId) => 1 + players.filter((x) => pts(x) > pts(p)).length;
    const r = rankOf(id);
    const tops = players.filter((p) => rankOf(p) === 1);
    const opts: [string, Record<string, string | number>?][] = [];
    if (r === 1) opts.push(['top']);
    else {
      if (tops.length === 1) opts.push([tops[0] === 'hero' ? 'heroTop' : 'leader', { name: nm(tops[0]), n: pts(tops[0]) }]);
      opts.push([r <= 4 ? 'high' : r <= 8 ? 'mid' : 'low', { r }]);
    }
    const mine = team(id);
    if (mine) {
      const sums = S.teams.map((x) => ({ id: x.id, n: x.members.reduce((a, m) => a + pts(m), 0) }));
      const me = sums.find((x) => x.id === mine)!.n;
      if (sums.every((x) => x.id === mine || x.n < me)) opts.push(['teamTop', { team: mine }]);
      else if (sums.every((x) => x.id === mine || x.n > me)) opts.push(['teamLast', { team: mine }]);
    }
    const [k, vars] = opts[hash(`${id}:${S.qi}:rank`) % opts.length];
    return tn(`cin.rk.${k}`, id, vars);
  };
  const watchRest = () => {
    if (phase() !== 'break' || !team('hero')) return;
    const qi = st().qi;
    if (rest.plans.has(qi)) return;
    const who = restPick(s, st(), qi, npcs, rest.came);
    const p = who ? restPlan(s, st(), qi, who, rest.used.get(who) ?? [], rest.last) : null;
    rest.plans.set(qi, p);
    // 来る人のお礼はこの出来事の中で言う（話しかけた時のひとことと重ねない）
    if (p) thanksDue.delete(p.npc);
  };
  /** 返しの選択（相手の台詞を上に出し、返す言葉の下に「乗る・流す・探る」などの小さな札）。選ばないうちに休憩が終わったら null（返事をしないまま別れる。関係は動かない） */
  const restChoose = <T extends string>(npc: NpcId, line: string, opts: { v: T; key: string; kind: string }[]): Promise<T | null> =>
    // 一言を言う間に休憩が終わっていたら開かない（段の替わり目の後に開いた窓は、次の休憩まで残っていた。12-25 通し）
    phase() !== 'break' ? Promise.resolve(null) : choose<T | null>(t('cin.rest.c.title', { name: nm(npc) }), h('div', { class: 'small' }, t('cin.rest.c.quote', { text: line })),
      opts.map((o, i) => ({ label: t(o.key), value: o.v, hint: t(`cin.rest.c.kind.${o.kind}`), kind: i === 0 ? ('primary' as const) : undefined })), { pauses: false, expire: null });
  const restEvent = async (npc: NpcId, api: HallTalkApi) => {
    const p = restNow();
    if (!p || p.npc !== npc) return;
    rest.done.add(p.qi);
    rest.came.push(npc);
    thanksDue.delete(npc);
    const ex = p.ex;
    if (ex) {
      const text = 'help' in ex ? ex.help.text ?? '' : '';
      if (ex.kind === 'heroLied') {
        // 主人公が嘘を渡していた：問い詰め → 謝る・とぼける・開き直る（この話だけで終わる）
        const line = tn('cin.thx.lie', npc, { text, lane: laneName(ex.help.lane) });
        api.say(line, 'wary');
        const r = await restChoose<HeroLieReply>(npc, line, [{ v: 'sorry', key: 'cin.rest.c.hlie.sorry', kind: 'sorry' }, { v: 'deny', key: 'cin.rest.c.hlie.deny', kind: 'deny' }, { v: 'bold', key: 'cin.rest.c.hlie.bold', kind: 'bold' }]);
        if (r === null) return;
        const o = heroLieOutcome(npc, r);
        applyRest(s, npc, o);
        api.say(tn(REST_KEYS.heroLie(r), npc, { text }), o.good ? 'normal' : 'wary');
        return;
      }
      if (ex.kind === 'theyLied') {
        // 相手が嘘を渡していた：気まずさ・開き直り → 責める・水に流す・探る
        const line = tn(REST_KEYS.ex.theyLied, npc, { text });
        api.say(line, 'normal');
        const r = await restChoose<TheyLieReply>(npc, line, [{ v: 'blame', key: 'cin.rest.c.lied.blame', kind: 'blame' }, { v: 'forgive', key: 'cin.rest.c.lied.forgive', kind: 'forgive' }, { v: 'probe', key: 'cin.rest.c.lied.probe', kind: 'probe' }]);
        if (r === null) return;
        const o = theyLieOutcome(npc, r);
        applyRest(s, npc, o);
        api.say(tn(REST_KEYS.theyLie(r), npc, { text }), o.good ? 'normal' : 'wary');
        return;
      }
      api.say(ex.kind === 'thx' ? tn(`cin.thx.${ex.help.kind}`, npc, { text, lane: laneName(ex.help.lane) }) : tn(REST_KEYS.ex[ex.kind], npc, { text }), ex.kind === 'gaveMiss' ? 'normal' : 'smile');
      await beat(api);
    }
    const tp = p.topic;
    if (!tp) return;
    const line = tn(REST_KEYS.open(tp), npc, { text: p.text ?? '', name: p.who ? nm(p.who) : '' });
    api.say(line, tp === 'worry' || tp === 'trust' ? 'think' : 'normal');
    const r = await restChoose<RestReply>(npc, line, (['join', 'pass', 'probe'] as RestReply[]).map((v) => ({ v, key: `cin.rest.c.${tp}.${v}`, kind: v })));
    if (r === null) return;
    const o = replyOutcome(s, p, r);
    applyRest(s, npc, o);
    rest.used.set(npc, [...(rest.used.get(npc) ?? []), tp]);
    rest.last = tp;
    const key = r === 'probe' ? REST_KEYS.probe(tp, o.good) : REST_KEYS.reply(r);
    api.say(tn(key, npc, { text: p.text ?? '', name: p.who ? nm(p.who) : '' }), o.good ? 'smile' : 'normal');
  };
  const pace = (dt: number) => {
    clk += dt;
    // 個別チャット（端末）は 2026-12-16 本人の決定で使わない（cin.json options.privateChat）。仕組みは残し、true で戻る
    if (pmOn) {
      pmT.v += dt;
      pm.tick();
      proveTick();
      if (faceQueued) {
        if (phase() !== 'answer' && phase() !== 'break' && !planning()) { if (pm.mem.meeting === faceQueued) pm.mem.meeting = null; faceQueued = null; }
        else if (!errands.has(faceQueued) && !pmFace) pmMeet(faceQueued);
      }
      pmBadge();
      npcPacts();
    }
    // 雑談の行（いる部屋の人には頭の上にも出す）
    for (let i = talkQ.length - 1; i >= 0; i--) {
      const x = talkQ[i];
      if (clk < x.at) continue;
      talkQ.splice(i, 1);
      if (!s.actors[x.who]?.alive) continue;
      // 会議室の話：席を外した人は続きを話さない。もう決まった答え・終わったラウンドの話も出さない
      if (isMeetingRoom(x.room)) {
        if (s.actors[x.who].pos.room !== x.room || st().show || phase() !== 'answer') continue;
        const tm = cinTeamOf(st(), x.who);
        if (x.lane !== undefined && tm && (tm.status !== 'solving' || (tm.cur ?? x.lane) !== x.lane)) continue;
        // 連想の途中で誰かが案を出したら、残りの「まず浮かぶものを」は言わない（案の話に移る）
        if (x.brain !== undefined && tm?.cands.some((c) => c.lane === x.lane && c.stage === x.brain && !c.out)) continue;
      }
      if (s.actors.hero.pos.room === x.room) say(s, x.who, x.text, 3200);
      chatSay(x.who, x.text, x.lane);
    }
    const S = st();
    if (!S.live) return;
    watchHelp();
    watchRest();
    watchRankTalk();
    const talking = phase() === 'answer' && S.sub === 'talk';
    S.paced = talking;
    S.staged = true;
    if (S.show) { void roundShow(); return; }
    watchDeadline();
    watchMine();
    // 分け合いの時間なのに画面が出ていない（途中から再開した時など）
    if (phase() === 'split' && !flowBusy && !flowOpen() && heroTeam()?.status === 'split') { flowBusy = true; void splitIfNeeded().finally(() => { flowBusy = false; }); return; }
    S.endsSoon = talking && S.stage >= STAGES && slot.stageLeft > 0 && slot.stageLeft <= 45_000;
    watchFlow();
    if (!talking) { talkQ.length = 0; return; }
    // 開発版のみ：画面の自動確認で問題を早送りする時は間を詰める
    const devFast = import.meta.env.VITE_CHANNEL !== 'product' && !!(window as unknown as { __fcCinFast?: boolean }).__fcCinFast;
    const fast = devFast;
    // 話す速さの山（2026-12-05 本人の進行案 v2）：ヒントが出た直後の 30 秒は速く（2〜3 秒ごと）、その後はゆっくり（6〜10 秒ごと）
    for (const tm of S.teams) {
      // 解き終えたチーム（点の分配中など）：1 巡目は受付で他チームと話せるので手番に入る。待たせずに短い間で出す
      // （ここで止めると、解いているチームの巡も進まず段階が締切まで止まる）
      if (tm.status !== 'solving') {
        // 主人公のチームの分け合いは、全画面（cinflow.ts の splitShow）が 1 人ずつ進める
        if (tm.status === 'split' && tm.id === team('hero')) continue;
        if (clk < (paceAt.get(tm.id) ?? 0)) continue;
        const q = eng.pending(slot.state).find((x) => x !== 'hero' && S.team[x] === tm.id && eng.held?.(slot.state, x)) as NpcId | undefined;
        if (!q) continue;
        let mq = eng.ai(eng.view(slot.state, q), buildCtx(s, q, slot.id, rngOf(s)));
        if (!eng.validate(slot.state, q, mq)) mq = eng.defaultMove(slot.state, q);
        ui.npc?.(q, mq);
        paceAt.set(tm.id, clk + (fast ? 300 : 1500));
        continue;
      }
      const key = `${S.qi}:${S.stage}`;
      const room = MEETING_MAPS[tm.id];
      const mates = tm.members.filter((m): m is NpcId => m !== 'hero');
      if (paceKey.get(tm.id) !== key) {
        // 仲間が会議室にそろってから始める（2 段階目からはもう部屋にいる）
        const seatedN = mates.filter((m) => s.actors[m]?.pos.room === room && !s.actors[m].route.length && !s.actors[m].path.length).length;
        if (S.stage === 1 && seatedN < Math.min(2, mates.length) && !fast) continue;
        paceKey.set(tm.id, key);
        const mine = tm.id === team('hero');
        const warm = mine ? queueTalk(room, warmLines(tm.id, mates.filter((m) => s.actors[m]?.pos.room === room))) : S.stage === 1 && S.qi === 0 ? 9000 : 4000;
        paceAt.set(tm.id, clk + warm + 1800);
      }
      // 答えに取りかかった時・新しいヒントの時は、まずヒントから連想を話す（その間は候補を出さない）
      if (!fast) brainTalk(tm, room, mates, tm.id === team('hero'));
      if (!fast && tm.id === team('hero')) murmurTick(tm, room, mates);
      if (clk < (paceAt.get(tm.id) ?? 0) && !fast) continue;
      // 連想の後の 25 秒は話がやや速い（3.5〜4.5 秒ごと）、その後はゆっくり（8〜12 秒ごと）
      const early = clk - (brainEnd.get(tm.id) ?? 0) < 25_000;
      // 考える時間（2026-12-06 本人の流れ：みんなのヒントを見る→個別チャットで組んだ人に聞き出す→自分の提案→その頃に仲間も候補を出す→暫定）。
      // 連想の後しばらくは、仲間は新しい案を出さない（出た案への賛否はする）。主人公が案を出したら、そこで考える時間は終わり。全チーム同じ長さ
      const sinceBrain = clk - (brainEnd.get(tm.id) ?? 0);
      const heroIn = tm.cands.some((c) => c.by === 'hero' && c.lane === (tm.cur ?? 0) && c.stage === S.stage);
      const thinking = !fast && !heroIn && sinceBrain < thinkMs(tm.id);
      if (thinking && tm.id === team('hero')) thinkLine(tm, room, mates);
      if (tm.id === team('hero') && !early && !fast && hash(`${S.qi}:${S.stage}:${S.round}:${tm.id}:ev`) % 100 < 18) talkEvent(tm, room, mates);
      // 受付などへ出ている人は、戻るまで案も賛否も出さない（「ヒントを買ってくる」と出た人が、会議室で案を出していた。2026-12-24 通しの点検）
      const turn = eng.pending(slot.state).filter((x) => x !== 'hero' && S.team[x] === tm.id && eng.held?.(slot.state, x)) as NpcId[];
      const p = turn.find((x) => !errands.has(x)) ?? turn[0];
      if (!p) continue;
      let mv = errands.has(p) ? eng.defaultMove(slot.state, p) : eng.ai(eng.view(slot.state, p), buildCtx(s, p, slot.id, rngOf(s)));
      if (!eng.validate(slot.state, p, mv)) mv = eng.defaultMove(slot.state, p);
      // 考える時間は、新しい案・答えの移動は待つ（同じ人がまた考える）
      if (thinking && (mv.t === 'propose' || mv.t === 'focus')) { paceAt.set(tm.id, clk + 2500); continue; }
      // 連想で自分が口にした答え（まだ案に無く、今のヒントにも合う）を、そのまま案に出す（言ったことと出す案がずれない）
      if (mv.t === 'propose' && (mv.lane ?? tm.cur) === tm.cur) {
        const ns = nearSaid.get(`${S.qi}:${tm.id}:${tm.cur}`);
        if (ns?.who === p && ns.text !== mv.text && !tm.cands.some((c) => c.text === ns.text)) {
          const v = cinView(S, p, tm.cur);
          const c = v.cands0.find((x) => x.t === ns.text);
          const alt = { ...mv, text: ns.text };
          if (c && [...c.t].length === [...v.mask].filter((x) => x !== ' ').length && v.hints.every((x) => !x || clueFits(c.t, c.tags, x)) && eng.validate(slot.state, p, alt)) mv = alt;
        }
      }
      ui.npc?.(p, mv);
      const quick = mv.t === 'propose';
      // 自分のチームでは、手の合間に別の仲間が考えを口にする（相談の量を増やす。2026-12-04 本人「チーム内の会話も濃く多く」）
      if (tm.id === team('hero') && !fast && !quick && mv.t !== 'pass' && hash(`${p}:${S.qi}:${S.stage}:${S.round}:muse`) % 100 < (early ? 30 : 55)) {
        const m2 = mates.filter((m) => m !== p && !errands.has(m) && s.actors[m]?.pos.room === room)[hash(`${p}:${S.round}:m2`) % Math.max(1, mates.length - 1)];
        if (m2) {
          const v2 = eng.view(slot.state, m2) as CinView;
          const op = cinOpinion(v2, buildCtx(s, m2, slot.id, rngOf(s)));
          const n = [...v2.mask].filter((c) => c !== ' ').length;
          const hint = nestQ(v2.hints[v2.hints.length - 1] ?? '');
          const k = op ? hash(`${m2}:${S.qi}:${S.stage}:${S.round}:k`) % 4 : 3 + (hash(`${m2}:${S.round}`) % 3);
          // 同じ人が、同じお題で同じ言い方をくり返さない（「わざと広く言ってる気がする」が 2 回出ていた）
          const mk = `${S.qi}:${m2}:cin.muse.${k}`;
          if (brUsed.has(mk)) { paceAt.set(tm.id, clk + 3000); continue; }
          brUsed.add(mk);
          talkQ.push({ at: clk + 3600, who: m2, text: tn(`cin.muse.${k}`, m2, { text: op?.text ?? '', hint, n }), room, ...(v2.lanes.length > 1 ? { lane: v2.lane } : {}) });
        }
      }
      // 次の人まで：案が出た直後は賛否が 1〜2 秒で続く。ヒント直後は 2〜3 秒、その後は 6〜10 秒
      const hk = hash(`${p}:${S.qi}:${S.stage}:${S.round}`);
      // 見送り（チャットに何も出ない手）は間を空けない。次の人がすぐ考える
      // 2026-12-06 本人「NPC のチャットが早すぎて追いつかない」で全体に遅く：案の直後 2.4〜3.3 秒、連想の直後 3.5〜4.4 秒、その後 8〜12 秒
      paceAt.set(tm.id, clk + (fast ? 900 : mv.t === 'pass' ? 900 : quick ? 2400 + (hk % 4) * 300 : early ? 3500 + (hk % 4) * 300 : 8000 + (hk % 5) * 1000));
    }
    grillTick();
  };

  /** 会議室の扉のすぐ内側にいたら、2 マス奥へ歩かせる（扉から離して、操作し始めてすぐ出てしまわないように） */
  const stepInside = () => {
    const hero = s.actors.hero;
    const room = ROOMS[hero.pos.room];
    if (!room || !isMeetingRoom(room.id) || hero.seat) return;
    const d = room.doors.find((x) => x.tiles.some((tl) => Math.abs(tl.x - hero.pos.x) + Math.abs(tl.y - hero.pos.y) <= 1));
    if (!d) return;
    const dx = d.dir === 'left' ? 2 : d.dir === 'right' ? -2 : 0;
    const dy = d.dir === 'down' ? -2 : d.dir === 'up' ? 2 : 0;
    const to = nearestFree(collisionOf(s, room.id), { x: hero.pos.x + dx, y: hero.pos.y + dy });
    if (to.x !== hero.pos.x || to.y !== hero.pos.y) setPathTo(s, hero, to.x, to.y);
  };
  /** 約束で教える答えができた時に、一度だけ思い出す（主人公の頭の中なので、知らせてよい） */
  const oweSeen = new Set<string>();
  const watchOwe = () => {
    if (phase() !== 'answer' || !team('hero')) return;
    // 結果をまだ見ていないうちは、当てたことを先に知らせない
    if (heroTeam()?.sent === st().stage && !seenRound.has(`${st().qi}:${st().stage}`)) return;
    for (const p of dealsOf(st(), 'hero')) {
      if (!npcs.includes(p as NpcId)) continue;
      for (const l of owedLanes(st(), 'hero', p)) {
        const k = `${st().qi}:${l}:${p}`;
        if (oweSeen.has(k)) continue;
        oweSeen.add(k);
        toast(t('cin.deal.owe', { name: nm(p), lane: laneName(l), room: roomName(team(p) as TeamId) }), 'info', 5200);
      }
    }
  };
  const moveQuestion = (dt: number) => {
    watchOwe();
    watchErrands();
    watchAway();
    watchStepOut();
    watchDesk();
    // 呼び出しに応じて歩いて行き、相手の前に着いたら話を聞く
    if (meetGoal && nearHero(meetGoal, 2) && !s.actors.hero.route.length && !s.actors.hero.path.length && !topLayer() && holding(meetGoal)) {
      const id = meetGoal;
      meetGoal = null;
      void G.ui.talkTo(id, { match: slot, hallOpening: true } as never);
    }
    if (knockWith && !talkingKnock && errands.get(knockWith)?.arrived && nearHero(knockWith, 2) && !topLayer() && s.actors.hero.pos.room === HALL) meetKnock(knockWith);
    watchHeroExit();
    if (introFor === st().qi && inMyRoom() && !topLayer()) {
      setIntro(-1);
      if (G.guide && !G.guide.who) G.guide = null;
      // お題は壁のスクリーンに出たまま。止めずに、部屋にいる仲間が頭の上で反応するだけ
      // （2026-12-05 本人の実機「入った時にお題が出て止まる。スクリーンにずっと出しておいて、入ったら普通に動けるように」）
      reactToQuestion(s, st(), npcs.filter((id) => s.actors[id]?.pos.room === s.actors.hero.pos.room));
    }
    void roomEvent();
    for (const id of npcs) {
      const a = s.actors[id];
      if (runErrand(id, dt)) continue;
      const tm = team(id);
      // 解き終えて点も分けたチームは、会議室を出てホールで待つ（他チームの人と話せる。2026-12-03 本人了承）
      if (tm && phase() === 'answer' && cinTeamOf(st(), id)?.status === 'solved') {
        if (isMeetingRoom(a.pos.room)) { const sp = mingle.spotOf(id); walkOutOfMeeting(s, a, dt, sp ? { x: sp.x, y: sp.y } : undefined); }
        else moveActor(s, a, dt, npcSpeed(id));
        continue;
      }
      // お題を見た後、少し間を置いてから会議室へ（それまではスクリーンの前で向き合う）
      if ((leaveAt.get(id) ?? 0) > clk && a.pos.room === HALL) { if (a.step) moveActor(s, a, dt, npcSpeed(id)); else if (!a.seat) a.pos.dir = 'up'; continue; }
      if (tm) walkToMeeting(s, a, tm, dt);
      else moveActor(s, a, dt, npcSpeed(id));
    }
  };

  // ---------- 個別チャット（2026-12-04 本人。ui/games/cinpm.ts） ----------
  /** 個別チャットの時計（会場の時間。会場が作り直されても試合の間は続く） */
  const pmT = ((slot as unknown as { _cinPmT?: { v: number } })._cinPmT ??= { v: 0 });
  /** チャットで会う約束をした相手（問題の間は受付で、休憩中はホールで会う） */
  let pmFace: NpcId | null = null;
  /** 約束はしたが、相手が別の用事の途中（終わったら受付へ向かう。受付で会えばその場で会う） */
  let faceQueued: NpcId | null = null;
  const pmMeet = (npc: NpcId) => {
    if (!s.actors[npc]?.alive) return;
    if (phase() !== 'answer' && phase() !== 'break' && !planning()) return;
    // 用事の途中だと約束が消えていた（2026-12-05 本人：約束どおり受付に行ったのに何も起きない）
    if (errands.has(npc)) { if (!errands.get(npc)!.pm) faceQueued = npc; return; }
    if (faceQueued === npc) faceQueued = null;
    pmFace = npc;
    const a = s.actors[npc];
    if (phase() === 'answer' && eng.validate(slot.state, npc, { t: 'stepout' })) ui.npc?.(npc, { t: 'stepout' });
    if (a.seat) releaseSeat(s, npc);
    a.path.length = 0;
    a.route.length = 0;
    errands.set(npc, { kind: 'step', room: RECEPTION, spot: EXIT_TILES[0] ?? { x: SERVICE_TILE.x + 2, y: SERVICE_TILE.y }, arrived: 0, lie: true, pm: true, ...(provePend?.npc === npc ? { prove: 'main' as const } : {}) });
  };
  // ---------- 誠意を見せに受付へ（2026-12-04 本人「人気だから、それなりの誠意が必要と言われ、受付に来るように言われる」） ----------
  // 人目のある受付まで行く（仲間に見られる危険を負う）。相手は来ることも、来ない（来るかを試していた）ことも、ほかの人も呼んでいることもある
  let provePend: { npc: NpcId; mode: 'show' | 'noshow' | 'rival'; rival?: NpcId; since: number; came: number } | null = null;
  const prove = (npc: NpcId, mode: 'show' | 'noshow' | 'rival', rival?: NpcId) => {
    if (provePend || (phase() !== 'answer' && phase() !== 'break' && !planning())) return;
    provePend = { npc, mode, ...(rival ? { rival } : {}), since: pmT.v, came: 0 };
    Sound.se('notice');
    toast(t('cin.pm.proveGo', { name: nm(npc) }), 'info', 4600);
    if (mode !== 'noshow') pmMeet(npc);
    // 相手が別の用事で動けない時は、来ない（試す）形にする
    if (mode !== 'noshow' && pmFace !== npc) provePend.mode = 'noshow';
    G.guide = { to: RECEPTION, label: t('cin.call.deskArrow'), who: npc };
    if (mode === 'rival' && rival && s.actors[rival]?.alive && !errands.has(rival)) {
      const b = s.actors[rival];
      if (b.seat) releaseSeat(s, rival);
      b.path.length = 0;
      b.route.length = 0;
      const sp = EXIT_TILES[0] ?? { x: SERVICE_TILE.x + 2, y: SERVICE_TILE.y };
      errands.set(rival, { kind: 'step', room: RECEPTION, spot: { x: sp.x + 1, y: sp.y }, arrived: 0, lie: true, pm: true, prove: 'extra' });
    }
  };
  const endProve = (p: NonNullable<typeof provePend>, kind: 'ok' | 'tested' | 'noshow' | 'rivalWin' | 'rivalLose') => {
    if (provePend === p) provePend = null;
    if (G.guide?.who === p.npc) G.guide = null;
    pm.proveResult(p.npc, kind, p.rival);
  };
  const proveTick = () => {
    const p = provePend;
    if (!p) return;
    const now = pmT.v;
    if (!p.came && s.actors.hero.pos.room === RECEPTION) {
      p.came = now || 1;
      // 受付に居合わせた仲間に見られる
      for (const m of npcs) if (m !== p.npc && team(m) === team('hero') && s.actors[m]?.pos.room === RECEPTION) saw(m, 'hero', p.mode === 'noshow' ? null : p.npc, 'desk');
    }
    // 来ない（試していた）：主人公が受付に来たのを見届けてから、端末で種明かし
    if (p.mode === 'noshow' && p.came && now - p.came > 4000) { endProve(p, 'tested'); return; }
    // 主人公が来なかった（相手が待ちくたびれた・時間が過ぎた）
    if (!p.came && (now - p.since > 50_000 || (p.mode !== 'noshow' && now - p.since > 3000 && !errands.has(p.npc)))) endProve(p, 'noshow');
  };
  /** 約束の相手と顔を合わせた：受付にいた主人公の仲間に見られる（問い詰めの種） */
  const faceMet = (npc: NpcId) => {
    pmFace = null;
    if (faceQueued === npc) faceQueued = null;
    if (pm.mem.meeting === npc) pm.mem.meeting = null;
    const r = errands.get(npc);
    if (r?.pm) r.met = true;
    if (G.guide?.who === npc) G.guide = null;
    const room = s.actors.hero.pos.room;
    for (const m of npcs) if (m !== npc && team(m) === team('hero') && s.actors[m]?.pos.room === room) saw(m, 'hero', npc, room === RECEPTION ? 'desk' : 'deal');
  };
  /**
   * 最終回答の後、端末でのやり取りを長く続けていた：仲間が「答えは出たのに誰と？」と聞く（2026-12-04 本人）。
   * 正直に言う・ごまかす・画面を見せる。相手が同じチームなら軽くからかわれる程度、別のチームなら疑われる。
   * ごまかしは見抜かれると信頼を大きく失う。見せると、ヒントのやり取りがあればそれも見られる
   */
  const whoFlow = async (asker: NpcId, partner: CharId) => {
    debating = true;
    try {
      const same = team(partner) === team('hero');
      const v = { with: nm(partner), team: team(partner) ?? '' };
      const ask = tn('cin.who.ask', asker);
      chatSay(asker, ask);
      say(s, asker, ask, 3200);
      await wait(900);
      const pick = await choose<'honest' | 'dodge' | 'show'>(t('cin.who.title', { name: nm(asker) }), h('div', { class: 'small dim' }, t('cin.who.note')), [
        { label: t('cin.who.honest', v), value: 'honest', kind: 'primary', ...(same ? {} : { hint: t('cin.who.honestHint') }) },
        { label: t('cin.who.dodge'), value: 'dodge', hint: t('cin.who.dodgeHint') },
        { label: t('cin.who.show'), value: 'show', hint: t('cin.who.showHint') },
      ], { pauses: false, cancel: 'dodge' });
      chatSay('hero', t(pick === 'honest' ? (same ? 'cin.who.hero.honestMate' : 'cin.who.hero.honest') : `cin.who.hero.${pick}`, v));
      await wait(1600);
      const S = st();
      const traded = [...S.tips, ...(S.gifts ?? []), ...(S.xhints ?? [])].some((x) => x.q === S.qi && ((x.from === 'hero' && x.to === partner) || (x.from === partner && x.to === 'hero')));
      const r = rel(s, asker, 'hero');
      const ps = NPC_BY_ID[asker]?.personality;
      let key: string;
      let d: { like?: number; trust?: number; wary?: number } = {};
      if (pick === 'dodge') {
        // 見抜く：疑り深い・腹黒い人ほど、信用していない相手ほど。別のチームとのやり取りは隠し通しにくい
        const caught = rngOf(s).next() < Math.min(0.85, Math.max(0.15, 0.3 + (50 - r.trust) / 120 + ((ps?.scheming ?? 50) - 50) / 200 + (same ? -0.1 : 0.15)));
        key = caught ? 'dodgeCaught' : 'dodgeBelieve';
        d = caught ? { trust: -8, wary: 6 } : { trust: -1 };
      } else if (same) { key = 'mateTease'; d = { like: 1 }; }
      else if (pick === 'show') { key = traded ? 'showMatch' : 'showPrivate'; d = traded ? { trust: -6, wary: 3 } : { trust: 2, like: 1 }; }
      else { key = 'otherOk'; d = { trust: -3 }; }
      const re = tn(`cin.who.re.${key}`, asker, v);
      chatSay(asker, re);
      say(s, asker, re, 3200);
      adjustRel(s, asker, 'hero', d);
    } finally { debating = false; }
  };
  const pm = cinPm({
    slot, ui, npcs,
    now: () => pmT.v,
    team,
    saw: (by, who, w, kind) => {
      if (kind === 'device' && by !== 'hero') {
        const key = `${st().qi}:${who}`;
        devSeen.set(key, (devSeen.get(key) ?? 0) + 1);
        // 取り決めの後にまた使った：すぐに荒れる（問い詰めを待たずに）
        if (ruleAt.get(who)?.startsWith(`${st().qi}:`) && !debating) void debate(by, who, { reply: 'deny', react: 'doubt', guilt: { guilty: false, what: 'none' } }, 'device');
      }
      saw(by, who, w, kind);
    },
    roomMates: () => (team('hero') && inMyRoom() ? npcs.filter((m) => team(m) === team('hero') && s.actors[m]?.pos.room === s.actors.hero.pos.room) : []),
    meet: pmMeet,
    prove,
    askWho: (partner) => {
      if (debating || !inMyRoom()) return false;
      const mates = npcs.filter((m) => team(m) === team('hero') && s.actors[m]?.alive && s.actors[m].pos.room === s.actors.hero.pos.room);
      if (!mates.length) return false;
      // 聞くのは、主人公を一番信用していない仲間
      const asker = [...mates].sort((a, b) => rel(s, a, 'hero').trust - rel(s, b, 'hero').trust)[0];
      void whoFlow(asker, partner);
      return true;
    },
  });
  // 確認用：個別チャットにヒントを 1 通届ける（通知の出方・×の効き方を確かめる）
  if (import.meta.env.VITE_CHANNEL !== 'product') (window as unknown as { __fcCinRelay?: (from: CharId, text: string) => void }).__fcCinRelay = (from, text) => pm.relay(from, 'tip', text);
  /** 点検用：個別チャットで受付で会う約束をしたことにする（busy＝相手が別の用事の途中） */
  if (import.meta.env.VITE_CHANNEL !== 'product') (window as unknown as { __fcCinMeet?: (npc: NpcId) => void }).__fcCinMeet = (npc) => { pm.mem.meeting = npc; pmMeet(npc); };
  if (import.meta.env.VITE_CHANNEL !== 'product') (window as unknown as { __fcCinFace?: () => unknown }).__fcCinFace = () => ({ pmFace, faceQueued, er: pmFace ? errands.get(pmFace) ?? null : null, busy: !!G.heroBusy, ap: approach([]) });
  /** 会場のボタンに未読の数 */
  const pmBadge = () => {
    const b = document.querySelector('.cin-pm-hall');
    if (!b) return;
    const n = pm.unread();
    if (n) b.setAttribute('data-n', String(n)); else b.removeAttribute('data-n');
  };
  /** くじを引いたら、端末を受け取る（一度だけ） */
  const deviceGiven = () => (slot as unknown as { _cinDevice?: boolean })._cinDevice;
  const watchDevice = () => {
    // くじの結果（チーム）を見てから写真（2026-12-04 本人「くじの結果の方が気になる」）：受付の画面が閉じるまで待つ
    if (!pmOn || deviceGiven() || !team('hero') || topLayer()) return;
    (slot as unknown as { _cinDevice?: boolean })._cinDevice = true;
    profileShot();
  };
  /**
   * 端末を受け取ったその場で、プロフィール写真を撮る一幕（2026-12-04 本人「初日は顔を覚えていない。受け取った後にプロフィールアイコンをその場で設定、
   * 写メを撮る流れ。時間はかけずパパッと勝手に。みんなプロフィールはアイコンが出てる」）。
   * 操作は要らない：カメラ → シャッター → 登録 → ほかの 11 人の写真と名前が並ぶ（ここで顔と名前を一度見せる）。4 秒ほどで閉じ、押せばすぐ閉じる。時計は止める
   */
  const profileShot = () => {
    const others = slot.players.filter((p) => p !== 'hero') as CharId[];
    const cap = h('p', { class: 'cin-shot-cap' }, t('cin.pm.shot.ready'));
    const lens = h('div', { class: 'cin-shot-lens' }, face('hero', 'cin-shot-me'));
    const grid = h('div', { class: 'cin-shot-grid' });
    const card = h('div', { class: 'cin-shot' }, h('b', { class: 'cin-shot-t' }, t('cin.pm.shot.title')), lens, cap, grid);
    const el = h('div', { class: 'overlay cin-shot-layer' }, card);
    let closed = false;
    const timers: number[] = [];
    const done = () => {
      if (closed) return;
      closed = true;
      timers.forEach((x) => clearTimeout(x));
      closeLayer(layer);
      Sound.se('notice');
      toast(t('cin.pm.device'), 'info', 5200);
    };
    el.addEventListener('pointerup', done);
    const layer = openLayer(el, { pausesClock: true, onCancel: done, name: 'cinShot' });
    const at = (ms: number, f: () => void) => timers.push(window.setTimeout(f, ms));
    at(650, () => { Sound.se('shutter'); lens.classList.add('flash'); cap.textContent = t('cin.pm.shot.done'); });
    at(1350, () => {
      card.classList.add('wide');
      cap.textContent = t('cin.pm.shot.others', { n: others.length });
      others.forEach((id, i) => at(i * 55, () => grid.appendChild(h('span', { class: 'cin-shot-p' }, face(id, 'cin-shot-av'), h('small', null, nm(id))))));
    });
    at(1350 + others.length * 55 + 2600, done);
  };

  // ---------- 待つだけの時間の早送り（2026-12-11 本人「答えきったら、自然に 10 秒からカウントダウンして次へ」。数えは ui/hall.ts の idleSkip） ----------
  /** 主人公のチームがこのお題を答え終えて、ほかのチームの相談が続いている（話す・個別チャットはできるが、自分の手番はもう無い） */
  const answerIdle = () => {
    const S = st();
    const mine = cinTeamOf(S, 'hero');
    return !!S.live && phase() === 'answer' && !!mine && (mine.status === 'solved' || mine.status === 'out') && S.teams.some((x) => x.status === 'solving')
      // 結果を見る前・全チームの回答がそろって開示を待つだけの時は、早送りを出さない
      && !allSent(S) && !flowBusy && (mine.sent !== S.stage || seenRound.has(`${S.qi}:${S.stage}`));
  };
  /** 休憩で主人公は準備完了にして、ほかの人を待っている */
  // 話しかけに来ている人が同じ部屋にいる間は数えない（話す前に次のお題へ進まないように）
  const breakIdle = () => !!st().live && phase() === 'break' && !!st().ready.hero && slot.players.some((p) => p !== 'hero' && !st().ready[p]) && !npcs.some((id) => restPending(id) && s.actors[id]?.pos.room === s.actors.hero.pos.room);
  /** 残りのチームの相談を早送りして、答え合わせへ（受付へ行っている人はその場で戻ったことにする） */
  const skipAnswer = () => {
    if (!answerIdle()) return;
    const S = st();
    closeTalkLayers();
    for (const id of [...trips.keys()]) comeBack(id, false);
    errands.clear();
    talkQ.length = 0;
    pmFace = null;
    faceQueued = null;
    if (phase() !== 'answer') return;
    const total = eng.stage(slot.state).time ?? 0;
    const frac = total > 0 ? 1 - Math.max(0, slot.stageLeft) / total : 1;
    cinFastForward(S, frac, (p) => {
      let mv = p === 'hero' ? eng.defaultMove(slot.state, p) : eng.ai(eng.view(slot.state, p), buildCtx(s, p, slot.id, rngOf(s)));
      if (!eng.validate(slot.state, p, mv)) mv = eng.defaultMove(slot.state, p);
      eng.submit(slot.state, p, mv);
    });
    G.save();
    ui.rerender();
  };
  /** 休憩：まだのほかの人も準備完了にして、次のお題へ */
  const skipBreak = () => {
    if (!breakIdle()) return;
    for (const p of slot.players) if (p !== 'hero' && phase() === 'break' && !st().ready[p]) ui.release?.(p);
  };

  const counts = () => (['A', 'B', 'C'] as TeamId[]).map((x) => `${x} ${st().teams.find((y) => y.id === x)?.members.length ?? 0}`).join('　');
  return {
    // 自分のチームの答えが決まった後も時計は続く（ほかのチームの次の段階・点の分け方）。何の時間かを帯に出す（2026-12-04 本人「答えが決まってまたカウントダウン」）
    // いまの「第○お題・第○ラウンド」と、その次をいつも出す（2026-12-23 本人「いま何問目の何ラウンドで次何問目の何ラウンドなのかしっかり」）
    title: () => {
      const S = st();
      const n = S.qi + 1, more = n < topicCount(S);
      const pair = (now: string, next: string) => t('cin.title.pair', { now, next });
      // 開示を見せ終えるまでは、段が進んでいても「開示中のラウンド」を出す
      if (S.show) return pair(t(S.show.stage >= STAGES ? 'cin.title.last' : 'cin.title.now', { n, st: S.show.stage }), t('cin.title.nextShow'));
      if (phase() === 'answer') {
        const now = t(S.stage >= STAGES ? 'cin.title.last' : 'cin.title.now', { n, st: S.stage });
        const done = !!heroTeam() && heroTeam()!.status !== 'solving';
        // 解き終えたチームは、待っていることも添える
        return pair(done ? t('cin.title.doneNow', { now }) : now, S.stage < STAGES ? t(S.stage + 1 >= STAGES ? 'cin.title.nextLast' : 'cin.title.nextR', { n, st: S.stage + 1 }) : more ? t('cin.title.nextT', { n: n + 1 }) : t('cin.title.nextEnd'));
      }
      // 休憩は、お題の番号を進めた後（S.qi が次のお題）
      if (phase() === 'break') return pair(t('cin.title.break'), t('cin.title.nextT', { n }));
      // 自分がくじを引いた後も「受付でくじを引く」のままだと、まだ引いていないように見える
      if (prep() && team('hero')) return t('cin.title.drawn');
      return eng.stage(slot.state).label;
    },
    // 残り時間が何までの時間かを添える（ゲートの「開始まで」と同じ形）
    timeText: (left) => {
      const x = fmtTime(left);
      return !st().show && phase() === 'answer' ? t('cin.untilShow', { t: x }) : phase() === 'break' ? t('cin.untilNext', { t: x }) : x;
    },
    idleSkip: () => answerIdle() ? { key: `ans:${st().qi}`, what: t('cin.skip.reveal'), how: t('cin.skip.revealHow'), go: skipAnswer }
      : breakIdle() ? { key: `brk:${st().qi}`, what: t('cin.skip.next'), go: skipBreak } : null,
    get screenLabel() { return t(inQuestion() ? 'cin.screenRoom' : 'cin.screen'); },
    get readyText() { return t(prep() ? 'cin.readyTextPrep' : planning() ? 'cin.readyTextPlan' : phase() === 'verdict' ? 'cin.readyTextVerdict' : 'cin.readyTextBreak'); },
    quietStart: 6000,
    quietGap: 7000,
    urge: (left) => (prep() && !team('hero') && left < 60_000 ? t('cin.urgeDraw') : needsRoom() && !inMyRoom() ? t('cin.urgeRoom', { room: roomName(team('hero')!) }) : needsRoom() && !seated() ? t('cin.urgeSit') : null),
    screenGuard: () => {
      if (!needsRoom() || seated()) return true;
      toast(inMyRoom() ? t('cin.goSit') : t('cin.goRoom', { room: roomName(team('hero')!) }), 'info', 2600);
      return false;
    },
    // 扉から入った時・席に座った時に呼ばれる。座っている時だけ相談の画面を開く。
    // 扉から入った時は 2 マス奥へ歩いて入る（2026-12-05 本人の実機：入口に立ったままで、少し動かすと勝手に外へ出てしまった）
    room: async (letter) => {
      if (inQuestion() && letter === team('hero') && seated()) { await G.hall?.screen(); return; }
      stepInside();
    },
    canEnterRoom: (letter) => {
      if (!inQuestion()) { toast(t('cin.roomClosed'), 'info', 2400); return false; }
      // ほかのチームの会議室：中には入れない。扉をノックして、誰かを呼び出せる
      if (letter !== team('hero')) { if (phase() === 'answer') void knockFlow(letter as TeamId); else toast(t('cin.roomOther', { room: roomName(team('hero')!) }), 'info', 2400); return false; }
      return true;
    },
    leaveRoom: () => {},
    dispose: () => { window.clearInterval(paceIv); pm.destroy(); G.guide = null; st().paced = false; if (eng.done(slot.state)) offLines(); },
    // 問題の合間は、順位をホールの大型スクリーンに映すだけ（「スクリーン（順位）」は出さない）
    // 会議室で相談する間は、右の大きな「相談の画面を開く」は出さない（2026-12-21 通しの確認）：座っている時は右下の行動ボタン（相談）と
    // 足元の札が同じ物を出して 2 つ並び、座る前は押しても「席に座って」の案内が出るだけで、席の横に立つ主人公の上に重なっていた
    screenHidden: () => !inQuestion() || needsRoom(),
    // 「相談メニュー」は出さない：インサイトの相談はスクリーン（相談の画面）だけで行う（2026-12-03 本人「相談メニューとスクリーン（相談）の違いが分からない」）
    hideReady: () => phase() === 'answer' || phase() === 'split',
    get tableAct() { return { act: t('cin.tableAct'), prompt: t('cin.screenRoom') }; },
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
      else if (planning()) lines.push(t('cin.note.plan', { team: team('hero') ?? '' }));
      else lines.push(t('cin.note.break'));
      const ds = dealsOf(st(), 'hero');
      if (ds.length) lines.push(t('cin.note.deals', { names: ds.map(nm).join(t('eng.listSep')) }));
      for (const id of npcs) if (wantsCome(id) && !queued.includes(id) && nearHero(id, 6)) { lines.push(t('cin.note.coming', { name: nm(id) })); break; }
      return lines.slice(0, 3);
    },
    move,
    approach,
    // 話したそうにしている人。お題の間も、約束して受付で待っている人・受付で鉢合わせた人・預かった話がある人は外さない
    // （2026-12-05 本人：約束どおり受付で会えたのに何も起きない。お題の間は「話したそう」の列から毎回外されていた）
    wants: (npc) => npc === pmFace || (inQuestion() ? npc === chancePend || (callingNow.has(npc) && holding(npc)) : wantsDeal(npc) || restPending(npc) || (phase() === 'break' && thanksDue.has(npc))),
    autoTalk: true,
    // 全体順位とチームは、相談の画面ではなく歩いている時のボタンに（2026-12-04 本人）
    extras: [
      { label: t('cin.pm.btn'), cls: 'cin-pm-hall', icon: 'sl_private_chat', run: async () => pm.open(), show: () => pmOn && !!team('hero') },
      { label: t('cin.rankBtn'), cls: 'cin-rank-btn', icon: 'rank', run: () => cinRankDialog(eng.view(slot.state, 'hero') as CinView, ui) },
      { label: t('cin.cmd.team'), cls: 'cin-team-btn', icon: 'sl_teams', run: () => cinTeamDialog(eng.view(slot.state, 'hero') as CinView, ui), show: () => !!team('hero') },
    ],
    talk: (npc) => { talkingTo = npc; return talk(npc); },
    opening: (npc, api) => { talkingTo = npc; return opening(npc, api); },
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
