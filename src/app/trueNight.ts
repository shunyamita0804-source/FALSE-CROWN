/**
 * 優勝の夜（トゥルーエンドの道。決まりは core/trueEnding.ts、台詞は data/ending_true.json、2026-12-22 本人 OK の台本）。
 * 授賞 → 自分の個室に届いた黒い封筒 → 誘いに乗るか選ぶ → 誰もいない生活棟を自分で歩いて書斎の奥へ → オブザーバーの部屋（ui/ending.ts）→ 結末。
 * - 誘いに乗らず「このまま館を出る」なら、ふだんの優勝の結末（E_WIN・E_WIN_MATE）。授賞はもう見たので、館を出る朝から（2026-12-28 本人）
 * - 時計は動かない。上の帯・手帳は出さない（オープニングの到着 app/arrival.ts と同じ仕組み）。迷わないように行き先の矢印を出す
 * - どの段で閉じても、つづきからその段の始めに戻る（s.flags.trueNight）
 */
import { G, type StoryLine } from './game';
import { Sound } from '../audio/audio';
import { endingMark, planEnding, TRUE_IDS } from '../core/ending';
import { markEnding, recordEnding, recordWin } from '../core/records';
import { shortName } from '../core/state';
import { finalRival, TRUE_END, trueFacts, trueStep, type TrueLine, type TrueStep } from '../core/trueEnding';
import type { GameState } from '../core/types';
import { ALL_IDS } from '../data/characters';
import { lineText } from '../i18n/data';
import { saveMeta } from '../save/save';
import type { Target } from '../scenes/FieldScene';
import { fade, h, toast } from '../ui/dom';
import { letterChoice, observerRoom, trueAward } from '../ui/ending';
import { setScreenOverride } from '../ui/worldscreen';
import { livingRoomOf } from '../world/rooms';
import { moveActor, placeIn, speedOf } from '../world/sim';
import { SHELF_ROOM, VAULT_ROOM } from '../world/studyshelf';

const HALLWAY = 'living_hallway';
const LOUNGE = 'dining';
/** 歩ける部屋（この間の扉だけ通れる） */
const ROUTE = [HALLWAY, LOUNGE, SHELF_ROOM, VAULT_ROOM];
/** 館を出た決勝の相手を置いておく部屋（主人公は行けない） */
const AWAY = 'black_door';

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

function go(s: GameState, step: TrueStep): void {
  s.flags.trueNight = step;
  // 歩いている間だけ、部屋の見え方を夜にする
  s.phase = step === 'walk' ? 'night' : 'ending';
  G.save();
}

/** 優勝した直後：優勝だけを先に数えて、授賞へ */
export async function startTrueNight(s: GameState): Promise<void> {
  recordWin(G.meta, s);
  saveMeta(G.meta);
  go(s, 'award');
  await runTrueNight(s);
}

/** 結末の題字で「選ぶ前に戻る」を押した（前の版で終えたセーブを開いた時もここへ来る） */
export async function backToChoice(s: GameState): Promise<void> {
  go(s, 'choice');
  await runTrueNight(s);
}

/** 今の段から、題名画面へ戻るまで */
export async function runTrueNight(s: GameState): Promise<void> {
  for (;;) {
    if (G.state !== s) return;
    const step = trueStep(s);
    if (step === 'walk') {
      const to = await walk(s);
      if (G.state !== s) return;
      if (to === 'leave') leaveHouse(s);
      else go(s, 'room');
      continue;
    }
    G.fieldVisible = false;
    G.fieldActive = false;
    G.ui.hudShow(false);
    if (step === 'award') {
      await trueAward();
      go(s, 'walk');
    } else if (step === 'room' || step === 'choice') {
      s.ending = await observerRoom(step === 'choice');
      recordEnding(G.meta, s, s.ending);
      saveMeta(G.meta);
      go(s, 'done');
    } else {
      if (await G.ui.endingScreen(s.ending ?? 'E_TRUE') !== 'again') return;
      if (TRUE_IDS.includes(s.ending ?? 'E_TRUE')) go(s, 'choice');
      else { delete s.flags.trueGo; go(s, 'walk'); }
    }
  }
}

/** 誘いに乗らずに館を出た：ふだんの優勝の結末として記録する（優勝の回数は優勝の夜の始まりで数えてある） */
function leaveHouse(s: GameState): void {
  const plan = planEnding(s, true);
  s.ending = plan.id;
  markEnding(G.meta, endingMark(plan));
  recordEnding(G.meta, s, plan.id);
  saveMeta(G.meta);
  go(s, 'done');
}

/** 封筒を読んで、書斎へ行くか選び、行くなら奥の部屋まで歩く */
async function walk(s: GameState): Promise<'room' | 'leave'> {
  const N = TRUE_END.night;
  const hero = s.actors.hero;
  const home = livingRoomOf('hero');
  const rooms = [home, ...ROUTE];
  const facts = trueFacts(s);
  const rival = finalRival(s);
  const fill = (x: string): string => lineText(x).replace('{opponent}', rival ? shortName(s, rival) : '');
  const story = (lines: TrueLine[]): StoryLine[] => lines
    .filter((l) => !l.if || l.if.split(',').every((c) => (c.startsWith('!') ? !facts.has(c.slice(1)) : facts.has(c))))
    .map((l) => ({ speaker: l.s!, text: fill(l.t!), expr: l.e }));

  // 館に残っているのは主人公だけ
  for (const id of ALL_IDS) if (id !== 'hero' && s.actors[id]?.alive) { placeIn(s, id, AWAY); s.actors[id].goal = undefined; }
  hero.house = 'living';
  hero.goal = undefined;
  placeIn(s, 'hero', home);

  G.arrival = true;
  G.heroBusy = true;
  document.body.classList.add('fc-arrival');
  G.fieldVisible = true;
  G.fieldActive = false;
  G.ui.hudShow(false);
  // 明かりを落とした夜の館（館の絵に夜の版は無いので、上に薄い紺をかける。主人公のまわりは少し明るい）
  const veil = h('div', { class: 'end-night-veil', 'aria-hidden': 'true' });
  document.body.append(veil);
  setScreenOverride(LOUNGE, () => ({ key: 'off', build: () => h('div', { class: 'end-screen-off' }) }));

  let arrived = false;
  G.cutscene = (dt: number) => {
    // 本棚は開けたまま（world/studyshelf.ts は、書斎を出ると閉める）
    if (hero.pos.room === SHELF_ROOM || hero.pos.room === VAULT_ROOM) s.studyShelf = { mode: 'open', t: s.simTime, want: true };
    moveActor(s, hero, dt, speedOf('hero'));
    if (hero.pos.room === VAULT_ROOM) arrived = true;
    G.guide = arrived || !G.fieldActive ? null : hero.pos.room === SHELF_ROOM ? { to: VAULT_ROOM, label: lineText(TRUE_END.ui.guideIn) } : { to: SHELF_ROOM, label: lineText(TRUE_END.ui.guide) };
    if (G.fieldActive) G.ui.hudUpdate();
  };
  const look = (text: string) => {
    G.heroBusy = true;
    void G.ui.showInspect(text).finally(() => { G.heroBusy = false; });
  };
  let notedAt = -9999;
  G.walkGuard = (target: NonNullable<Target>, quiet: boolean): boolean => {
    if (arrived) return true;
    const here = hero.pos.room;
    if (target.kind === 'door') {
      if (rooms.includes(target.door.to)) return false;
      const owner = here === HALLWAY ? ALL_IDS.find((id) => s.actors[id] && livingRoomOf(id) === target.door.to) : undefined;
      if (!quiet && owner) { look(fill(N.look.door).replace('{who}', shortName(s, owner))); return true; }
    } else if (here === LOUNGE && !quiet) {
      look(fill(target.kind === 'inspect' && target.ins.id === 'living_monitor' ? N.look.screen : N.look.table));
      return true;
    }
    if (!quiet && performance.now() - notedAt > 2400) { notedAt = performance.now(); toast(lineText(TRUE_END.ui.notNow), 'info', 2000); }
    return true;
  };

  try {
    Sound.bgm('night', 1800);
    await pause(200);
    await fade(false, 900);
    await pause(700);
    // 封筒は 1 度だけ読む（歩いている途中で閉じた時は、部屋からもう一度歩く）
    if (!s.flags.trueLetter) {
      await G.ui.playStory(story(N.lines));
      Sound.se('page');
      await G.ui.playStory([{ speaker: 'narrator', text: fill(N.letter), letter: { to: `${s.hero.name} 様`, from: { name: '', rest: '' } } }]);
      await G.ui.playStory(story(N.after));
      s.flags.trueLetter = true;
      G.save();
    }
    // 選ぶ途中で閉じた時は、もう一度ここで選ぶ。書斎へ行くと決めた後は聞き直さない
    if (!s.flags.trueGo) {
      const visit = await letterChoice();
      if (G.state !== s) return 'leave';
      if (!visit) {
        await G.ui.playStory(story(N.leave));
        await fade(true, 1200, '');
        return 'leave';
      }
      s.flags.trueGo = true;
      G.save();
    }
    G.heroBusy = false;
    G.fieldActive = true;
    G.ui.hudShow(true);
    while (!arrived && G.state === s) await pause(80);
    if (G.state !== s) return 'leave';
    G.fieldActive = false;
    G.ui.hudShow(false);
    // 扉を抜けた後の明転を待ってから、奥の部屋へ
    while (G.heroBusy && G.state === s) await pause(60);
    await pause(500);
    Sound.se('doorOpen', { volume: 0.6 });
    await fade(true, 900, '');
    return 'room';
  } finally {
    G.cutscene = null;
    G.walkGuard = null;
    G.arrival = false;
    G.guide = null;
    G.heroBusy = false;
    G.fieldActive = false;
    G.fieldVisible = false;
    G.ui.hudShow(false);
    veil.remove();
    setScreenOverride(LOUNGE, null);
    document.body.classList.remove('fc-arrival');
  }
}
