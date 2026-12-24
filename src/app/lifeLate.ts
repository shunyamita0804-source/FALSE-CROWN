/**
 * 生活パートの第3弾（後半）の流れ。決まりは core/lifeLate.ts、台詞は data/life_late.json。
 * - 置き土産：脱落の発表の後（app/game.ts の elimination から farewellScene）
 * - 空いた部屋：脱落の翌朝（morning から missScene）
 * - 決勝前夜：最後の 2 人の夜（night の始まりに eveScene）
 * - 夜の抜け出し：消灯後、廊下の先の扉に触れた時（app/game.ts の interact から sneakScene）。夜に起きている人と会う（nightMeetScene、core/nightOut.ts）
 * イベントの間は画面の層が時計を止める。
 */
import { zukanSee } from './zukan';
import { G, setFieldBgm, type StoryLine } from './game';
import { fillLine, nightKnock } from './life';
import { nightVerdict } from '../core/life';
import { t } from '../i18n/i18n';
import { Sound } from '../audio/audio';
import { choose, confirmDialog, fade, toast } from '../ui/dom';
import { shortName } from '../core/state';
import { notify } from '../core/bonds';
import { itemName } from '../core/life';
import { FINAL_DAY } from '../data/config';
import { LATE, buddyOk, eveRival, finishEve, fridgeSnack, latePerson, leaveFarewell, missOf, sneakAllowed, sneakBuddyLines, sneakCaller, sneakFine, sneakWith } from '../core/lifeLate';
import { ROOMS } from '../world/maps';
import { SNEAK, SNEAK_CAMS, endSneak, goalsOf, sneakAway, sneakOf, sneakStep, startSneak, type SneakPlace, type SneakState } from '../core/sneak';
import { TV, recordCam } from '../core/tvshow';
import { camCloseup } from '../ui/tvshow';
import { NIGHT_ROOMS, NIGHT_SPOT, meetAtNight, nightPeople, placeOf, studyOutcome, type NightGift, type NightRoom } from '../core/nightOut';
import { NIGHT_HALL, SNEAK_SIDE } from '../world/access';
import { enterDoor, placeHome } from '../world/sim';
import { seatActor, standUp } from '../world/seats';
import { collisionOf } from '../world/sim';
import { anyModal } from '../ui/dom';
import { friendOf } from '../core/friendship';
import { placeIn } from '../world/sim';
import { homeOf, roomTitle } from '../world/rooms';
import type { CharId, NpcId } from '../data/characters';

/** 置き土産：脱落した人が、仲のよかった主人公に手紙を残す */
export async function farewellScene(out: CharId): Promise<void> {
  const s = G.state!;
  const f = leaveFarewell(s, out);
  if (!f) return;
  const name = shortName(s, f.npc);
  const lines: StoryLine[] = [
    { speaker: 'narrator', text: t(s.actors.hero.house === 'prison' ? 'late.letterFoundPrison' : 'late.letterFound', { name }) },
    { speaker: 'narrator', text: fillLine(f.text) },
  ];
  if (f.item) lines.push({ speaker: 'narrator', text: t('late.letterItem', { name, item: itemName(f.item) }) });
  if (f.allianceInfo) lines.push({ speaker: 'narrator', text: t('late.letterAlly', { info: f.allianceInfo }) });
  Sound.se('page');
  await G.ui.playStory(lines);
  zukanSee(`letter:${f.npc}`);
  notify(s, { kind: 'gift', title: t('late.letterTitle', { name }), text: fillLine(f.text), from: f.npc, people: [f.npc] });
  G.save();
}

/** 空いた部屋：脱落の翌朝、仲のよかった人のつぶやき */
export async function missScene(): Promise<void> {
  const s = G.state!;
  const m = missOf(s);
  if (!m) return;
  const gone = shortName(s, m.gone);
  await G.ui.playStory([
    { speaker: 'narrator', text: t(s.actors.hero.house === 'prison' ? 'late.missNarrPrison' : 'late.missNarr', { name: shortName(s, m.who), gone }) },
    { speaker: m.who, text: fillLine(m.text.replace(/\{gone\}/g, gone)), expr: 'sad' },
  ]);
  G.save();
}

/** 決勝前夜：最後の 2 人で話す */
export async function eveScene(): Promise<void> {
  const s = G.state!;
  const npc = eveRival(s, FINAL_DAY);
  if (!npc) return;
  const p = latePerson(npc);
  if (!p) return;
  const hi = friendOf(s, npc) >= LATE.eveHi;
  const name = shortName(s, npc);
  await G.ui.playStory([
    { speaker: 'narrator', text: t('late.eveNarr', { name }) },
    { speaker: npc, text: fillLine(hi ? p.eve.hi : p.eve.lo), expr: hi ? 'smile' : 'normal' },
  ]);
  const pick = await choose<'shake' | 'rival'>(t('late.eveTitle'), t('late.eveText', { name }), [
    { label: t('late.eveShake'), value: 'shake', kind: 'primary' },
    { label: t('late.eveRival'), value: 'rival' },
  ], { cancel: 'shake' });
  finishEve(s, npc, pick);
  await G.ui.playStory([{ speaker: npc, text: fillLine(pick === 'shake' ? p.eve.shake : p.eve.rival), expr: pick === 'shake' ? 'smile' : 'smirk' }]);
  G.save();
}

/**
 * 夜の抜け出し（歩く版。core/sneak.ts）：消灯後、廊下からリビングへの扉に触れた時（一人で行く）。
 * 誰かと行くのは、その人の個室で誘った時（inviteSneak）か、向こうから誘いに来た時（sneakCallScene）。
 * 決まりを伝えたら、あとは自分で歩く。true を返したら、そのまま扉を通る。
 */
export async function sneakScene(): Promise<boolean> {
  const s = G.state!;
  if (!sneakAllowed(s)) return false;
  const go = await confirmDialog(t('late.sneakTitle'), t('late.sneakText', { n: LATE.sneakFine }), { ok: t('late.sneakGo'), cancel: t('late.sneakNo') });
  if (!go || G.state !== s) return false;
  beginSneak(s, null);
  return true;
}

/** 抜け出しを始める（その夜に起きている人を置き、一緒に来た人との友好度を数える） */
function beginSneak(s: NonNullable<typeof G.state>, buddy: NpcId | null): void {
  const st = startSneak(s, buddy);
  placeNightPeople(s, st);
  if (buddy) sneakWith(s, buddy);
  hintPending = true;
  G.save();
}

/** 誘った人と 2 人で廊下へ出て、そのままリビングへ入る（廊下を通って、リビングの左の扉の前に出る） */
async function walkOutTogether(s: NonNullable<typeof G.state>, buddy: NpcId): Promise<void> {
  beginSneak(s, buddy);
  const d = ROOMS[NIGHT_HALL].doors.find((x) => x.to === SNEAK.room)!;
  await G.ui.playStory([{ speaker: 'narrator', text: t('late.outTogether', { name: shortName(s, buddy) }) }]);
  if (G.state !== s) return;
  await fade(true, 300, ROOMS[SNEAK.room] ? roomTitle(s, SNEAK.room) : '');
  placeIn(s, 'hero', NIGHT_HALL, d.tiles[0]);
  enterDoor(s, s.actors.hero, d);
  setFieldBgm();
  await fade(false, 240);
}

/**
 * 夜の訪問で入れてもらった個室の中で、抜け出しに誘う（app/life.ts の nightKnock から）。
 * 決まりを確かめてから誘う。来てくれたら true（その夜の訪問の話はせずに、2 人で廊下へ出る）。断られたら false で、そのまま夜の話を続ける
 */
export async function inviteSneak(owner: NpcId): Promise<boolean> {
  const s = G.state!;
  const l = sneakBuddyLines(owner);
  if (!l || !sneakAllowed(s)) return false;
  const go = await confirmDialog(t('late.inviteTitle', { name: shortName(s, owner) }), t('late.sneakText', { n: LATE.sneakFine }), { ok: t('late.inviteGo'), cancel: t('late.sneakNo') });
  if (!go || G.state !== s) return false;
  if (!buddyOk(s, owner)) {
    await G.ui.playStory([{ speaker: owner, text: fillLine(l.refuse), expr: 'normal' }], { plainHk: true });
    return false;
  }
  await G.ui.playStory(buddyLines(owner), { plainHk: true });
  await walkOutTogether(s, owner);
  return true;
}

/** 来てくれた人の、誘いに乗る台詞（クロエは道筋を読み、ヘレナは周期を計る） */
function buddyLines(who: NpcId): StoryLine[] {
  const l = sneakBuddyLines(who)!;
  const lines: StoryLine[] = [{ speaker: who, text: fillLine(l.invite), expr: 'smirk' }];
  if (l.safe) lines.push({ speaker: who, text: fillLine(l.safe), expr: 'think' });
  if (l.slow) lines.push({ speaker: who, text: fillLine(l.slow), expr: 'think' });
  return lines;
}

/**
 * 消灯の後、向こうから主人公の個室へ誘いに来る（いたずら好きな人だけ。core/lifeLate.ts の sneakCaller）。
 * 行くなら 2 人で廊下へ出てリビングへ。断っても何も下がらない。
 */
export async function sneakCallScene(): Promise<void> {
  const s = G.state;
  if (!s || s.actors.hero.pos.room !== homeOf(s, 'hero')) return;
  const who = sneakCaller(s);
  if (!who) return;
  s.flags[`sneakCall:${s.day}`] = true;
  const l = sneakBuddyLines(who)!;
  Sound.knock();
  await new Promise((r) => setTimeout(r, 900));
  if (G.state !== s) return;
  await G.ui.playStory([{ speaker: 'narrator', text: t('late.callKnock', { name: shortName(s, who) }) }, { speaker: who, text: fillLine(l.call!), expr: 'smirk' }]);
  const go = await confirmDialog(t('late.sneakTitle'), t('late.sneakText', { n: LATE.sneakFine }), { ok: t('late.callGo'), cancel: t('late.callNo') });
  if (G.state !== s) return;
  if (!go) {
    await G.ui.playStory([{ speaker: 'narrator', text: t('late.callDeclined', { name: shortName(s, who) }) }]);
    G.save();
    return;
  }
  await walkOutTogether(s, who);
}

/** その夜に起きている人を、それぞれの場所へ置く（席のある部屋は座らせる） */
function placeNightPeople(s: NonNullable<typeof G.state>, st: SneakState): void {
  const plan = st.plan;
  if (!plan) return;
  const put = (npc: NpcId, where: keyof typeof NIGHT_SPOT, room: string) => {
    const a = s.actors[npc];
    a.goal = undefined; a.path = []; a.route = []; a.step = undefined;
    const spot = NIGHT_SPOT[where];
    if (spot.seats?.some((id) => seatActor(s, npc, room, id))) return;
    placeIn(s, npc, room, spot.tile);
    if (spot.dir) a.pos.dir = spot.dir;
  };
  for (const r of NIGHT_ROOMS) if (plan.rooms[r]) put(plan.rooms[r]!, r, r);
  if (plan.fridge) put(plan.fridge, 'fridge', SNEAK.room);
  for (const n of plan.study?.pair ?? []) put(n, 'study', 'study');
}

/** 起きていた人を部屋へ戻す（抜け出しが終わった時） */
function sendNightHome(s: NonNullable<typeof G.state>, plan: SneakState['plan']): void {
  for (const n of nightPeople(plan)) { if (!s.actors[n]?.alive) continue; standUp(s, n); placeHome(s, n); }
}

/** 抜け出しを終える（起きていた人も部屋へ戻る。caught は見つかった時） */
function finishSneak(s: NonNullable<typeof G.state>, caught = false): void {
  const plan = sneakOf(s)?.plan;
  endSneak(s, caught);
  sendNightHome(s, plan);
}

/** 部屋へ戻して、抜け出しを終える */
async function sneakHome(s: NonNullable<typeof G.state>): Promise<void> {
  await fade(true, 300, '');
  // 部屋へ戻してから保存する（先に保存すると、暗転の間に閉じた時、抜け出しは終わったのにリビングに立ったまま朝まで過ごすことになる。2026-12-24）
  placeIn(s, 'hero', homeOf(s, 'hero'));
  finishSneak(s, true);
  G.save();
  await fade(false, 200);
}

/** リビングへ初めて入った時に、その夜の気配（明かりのついた部屋・話し声）を知らせる */
let hintPending = false;
function nightHints(st: SneakState): StoryLine[] {
  const plan = st.plan;
  const out: StoryLine[] = [{ speaker: 'narrator', text: t('night.hint.intro') }];
  const lit = NIGHT_ROOMS.filter((r) => plan?.rooms[r]);
  for (const r of lit) out.push({ speaker: 'narrator', text: t(`night.hint.${r}`) });
  if (plan?.study) out.push({ speaker: 'narrator', text: t('night.hint.study') });
  if (plan?.fridge) out.push({ speaker: 'narrator', text: t('night.hint.fridge') });
  if (!lit.length && !plan?.study) out.push({ speaker: 'narrator', text: t('night.hint.none') });
  out.push({ speaker: 'narrator', text: t('late.sneakHow') });
  return out;
}

/** その夜のゴールを全部済ませたか（冷蔵庫・密談・明かりの部屋の人） */
function allDone(st: SneakState): boolean {
  const rooms = NIGHT_ROOMS.filter((r) => st.plan?.rooms[r]);
  return goalsOf(st).every((p) => st.found.includes(p)) && rooms.every((r) => st.found.includes(r));
}

const fasterLine = (st: SneakState): StoryLine => ({ speaker: 'narrator', text: t(allDone(st) ? 'late.fasterLast' : 'late.faster') });

let sneakBusy = false;
/** 抜け出しの途中の毎コマ（app/game.ts の tick から。会話の画面が出ている間は進めない） */
export function sneakTick(dt: number): void {
  const s = G.state;
  const st = s && sneakOf(s);
  if (!s || !st || sneakBusy || anyModal() || G.heroBusy) return;
  const hero = s.actors.hero;
  if (hero.pos.room === NIGHT_HALL) {
    // リビングから廊下へ戻った：おしまい（自分の部屋へ歩いて戻って眠る）
    if (st.t > 0) {
      const bl = st.buddy ? sneakBuddyLines(st.buddy) : undefined;
      const buddy = st.buddy;
      const n = st.found.length;
      // 見つかりはしなかったが、カメラに半分以上映りかけた夜は「怪しい影」として翌朝の番組で流れる（顔は映っていない）
      if ((st.peak ?? 0) >= TV.shadowPeak) recordCam(s, { kind: 'shadow', a: 'hero', cam: SNEAK_CAMS[st.by ?? 0].id });
      finishSneak(s);
      G.save();
      sneakBusy = true;
      void (async () => {
        await G.ui.playStory([
          ...(buddy && bl?.end ? [{ speaker: buddy, text: fillLine(bl.end), expr: 'smile' } as StoryLine] : []),
          ...(buddy ? [] : [{ speaker: 'narrator', text: t(n ? 'late.backGot' : 'late.backNone') } as StoryLine]),
        ]);
        // 一緒に来た人とは、そのまま相手の部屋で話せる（夜の訪問の話。入れてくれる仲の時だけ）
        if (buddy && G.state === s && nightVerdict(s, buddy).ok) {
          const go = await choose(t('late.sneakTitle'), t('late.talkAfter', { name: shortName(s, buddy) }), [
            { label: t('late.talkAfterGo'), value: true, kind: 'primary' }, { label: t('late.talkAfterNo'), value: false },
          ], { cancel: false });
          const room = homeOf(s, buddy);
          if (go && room && G.state === s) { G.heroBusy = true; try { await nightKnock(buddy, room, true); } finally { G.heroBusy = false; } }
        }
      })().finally(() => { sneakBusy = false; });
    }
    return;
  }
  const grid = collisionOf(s, SNEAK.room);
  if (SNEAK_SIDE.includes(hero.pos.room)) {
    // リビングの下の部屋：カメラは無い。リビングのカメラは首を振り続けている
    sneakAway(s, dt);
    // 密談の夜に書斎の中へ入った：2 人は話をやめる（どちらかと仲がよければ、教えてくれる）
    if (hero.pos.room === 'study' && st.plan?.study && !st.found.includes('study')) {
      st.found.push('study');
      sneakBusy = true;
      void studyScene(s, st, false).finally(() => { sneakBusy = false; });
    }
    return;
  }
  if (hero.pos.room !== SNEAK.room) return;
  if (hintPending) {
    hintPending = false;
    sneakBusy = true;
    void G.ui.playStory(nightHints(st)).finally(() => { sneakBusy = false; });
    return;
  }
  const p = hero.step ? { x: hero.pos.x + (hero.step.x - hero.pos.x) * hero.step.p, y: hero.pos.y + (hero.step.y - hero.pos.y) * hero.step.p } : { x: hero.pos.x, y: hero.pos.y };
  const listening = st.plan?.listen ?? 0;
  const ev = sneakStep(s, dt, grid, p, !hero.step);
  if (!listening && (st.plan?.listen ?? 0) > 0) toast(t('night.listenHow'), 'info', 1800);
  if (!ev) return;
  if (ev.kind === 'alert') { Sound.se('toggle', { volume: 0.9 }); return; }
  sneakBusy = true;
  hero.intent = undefined; hero.intentV = undefined; hero.path = [];
  void (async () => {
    try {
      if (ev.kind === 'found') await sneakFound(s, st, ev.place);
      else if (ev.kind === 'saved') {
        Sound.se('notice');
        await camCloseup();
        const bl = sneakBuddyLines(st.buddy!)!;
        await G.ui.playStory([{ speaker: 'narrator', text: t('late.camSpot', { cam: SNEAK_CAMS[ev.cam].id }) }, { speaker: 'narrator', text: fillLine(bl.act!) }]);
      } else {
        Sound.se('notice');
        G.field?.sneakCaught?.();
        await camCloseup();
        const fine = sneakFine(s);
        // 映った映像は翌朝の番組で流れる（2026-12-10 本人）
        recordCam(s, { kind: 'caught', a: 'hero', b: st.buddy ?? undefined, cam: SNEAK_CAMS[ev.cam].id, place: st.found[st.found.length - 1] });
        await G.ui.playStory([
          { speaker: 'narrator', text: t('late.camSpot', { cam: SNEAK_CAMS[ev.cam].id }) },
          { speaker: 'narrator', text: t('late.camVoice') },
          { speaker: 'narrator', text: fine ? t('late.caughtFine', { n: fine }) : t('late.caughtNone') },
        ]);
        if (fine) toast(t('late.finedToast', { n: fine }), 'bad', 2600);
        await sneakHome(s);
      }
    } finally { sneakBusy = false; }
  })();
}

/** リビングの中のゴールに着いた（冷蔵庫の夜食・書斎の入口で聞き取った） */
async function sneakFound(s: NonNullable<typeof G.state>, st: SneakState, place: SneakPlace): Promise<void> {
  if (place === 'study') { await studyScene(s, st, true); return; }
  const item = fridgeSnack(s);
  Sound.se('bookOpen');
  const lines: StoryLine[] = [{ speaker: 'narrator', text: item ? t('late.found.item', { item: itemName(item) }) : t('late.found.full') }];
  await G.ui.playStory(lines);
  // 冷蔵庫の先客：まだ話していなければ、そのまま話す
  const who = st.plan?.fridge;
  if (who && !st.plan!.met.includes(who)) await meetLines(s, st, who);
  await G.ui.playStory([fasterLine(st)]);
  G.save();
}

/** 書斎の密談の結末（heard：入口で聞き取った／false：中へ入った） */
async function studyScene(s: NonNullable<typeof G.state>, st: SneakState, heard: boolean): Promise<void> {
  const plan = st.plan;
  if (!plan?.study) return;
  const [a, b] = plan.study.pair;
  const r = studyOutcome(s, plan, heard);
  const lines: StoryLine[] = [];
  if (heard) lines.push({ speaker: 'narrator', text: t('night.listened', { info: r.info ?? '' }) });
  else lines.push({ speaker: 'narrator', text: t('night.studyEnter', { a: shortName(s, a), b: shortName(s, b) }) });
  if (r.trusted && r.line) {
    if (heard) lines.push({ speaker: 'narrator', text: t('night.spyOut', { name: shortName(s, r.trusted) }) });
    lines.push({ speaker: r.trusted, text: fillLine(r.line[0]), expr: r.line[1] });
    if (!heard && r.info) lines.push({ speaker: 'narrator', text: t('night.gift.ally', { name: shortName(s, r.trusted), info: r.info }) });
  } else if (!heard) lines.push({ speaker: 'narrator', text: t('night.studyEnterNone') });
  Sound.se('bookOpen');
  await G.ui.playStory(lines);
  if (r.info) toast(t('night.noted'), 'good', 2200);
  if (heard) await G.ui.playStory([fasterLine(st)]);
  G.save();
}

/** 夜に起きている人と話す（会話の画面の代わり。app/game.ts の interact から） */
export async function nightMeetScene(npc: NpcId): Promise<void> {
  const s = G.state;
  const st = s && sneakOf(s);
  if (!s || !st?.plan || sneakBusy || G.heroBusy) return;
  const place = placeOf(st.plan, npc);
  if (!place) return;
  if (place === 'study') {
    // 書斎の 2 人：話はもう終わっている
    await G.ui.playStory([{ speaker: 'narrator', text: t('night.studyQuiet', { name: shortName(s, npc) }) }]);
    return;
  }
  if (st.plan.met.includes(npc)) {
    await G.ui.playStory([{ speaker: 'narrator', text: t('night.again', { name: shortName(s, npc) }) }]);
    return;
  }
  sneakBusy = true;
  G.heroBusy = true;
  try {
    await meetLines(s, st, npc);
    if (place !== 'fridge' && !st.found.includes(place)) st.found.push(place);
    if (place !== 'fridge') await G.ui.playStory([fasterLine(st)]);
    G.save();
  } finally { sneakBusy = false; G.heroBusy = false; }
}

/** 会った人の台詞と、もらえた物（友好度の段で変わる） */
async function meetLines(s: NonNullable<typeof G.state>, st: SneakState, npc: NpcId): Promise<void> {
  zukanSee(`night:${npc}`);
  const place = placeOf(st.plan, npc) as NightRoom | 'fridge';
  const m = meetAtNight(s, st.plan!, npc);
  if (!m) return;
  // 相手の方を向く
  const a = s.actors[npc], h = s.actors.hero;
  if (!a.seat && a.pos.room === h.pos.room) { const dx = h.pos.x - a.pos.x, dy = h.pos.y - a.pos.y; a.pos.dir = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up'; }
  const name = shortName(s, npc);
  const lines: StoryLine[] = [{ speaker: 'narrator', text: t(`night.scene.${place}`, { name }) }];
  for (const [text, expr] of m.lines) lines.push({ speaker: npc, text: fillLine(text), expr });
  const g = giftLine(s, npc, m.gift);
  if (g) lines.push({ speaker: 'narrator', text: g });
  await G.ui.playStory(lines);
  if (m.gift.kind === 'ally' || m.gift.kind === 'wary') toast(t('night.noted'), 'good', 2200);
  if (m.moved > 0) toast(t('night.friendUp', { name }), 'good', 1800);
}

function giftLine(s: NonNullable<typeof G.state>, npc: NpcId, g: NightGift): string {
  const name = shortName(s, npc);
  switch (g.kind) {
    case 'ally': return t('night.gift.ally', { name, info: g.info });
    case 'wary': return t('night.gift.wary', { name, other: shortName(s, g.other) });
    case 'taste': return t('night.gift.taste', { name, item: itemName(g.item) });
    case 'item': return t('night.gift.item', { name, item: itemName(g.item) });
    case 'full': return t('night.gift.full', { name });
    case 'toll': return g.item ? t('night.gift.toll', { name, item: itemName(g.item) }) : t('night.gift.tollNone', { name });
    default: return '';
  }
}
