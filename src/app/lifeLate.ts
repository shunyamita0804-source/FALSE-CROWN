/**
 * 生活パートの第3弾（後半）の流れ。決まりは core/lifeLate.ts、台詞は data/life_late.json。
 * - 置き土産：脱落の発表の後（app/game.ts の elimination から farewellScene）
 * - 空いた部屋：脱落の翌朝（morning から missScene）
 * - 決勝前夜：最後の 2 人の夜（night の始まりに eveScene）
 * - 夜の抜け出し：消灯後、廊下の先の扉に触れた時（app/game.ts の interact から sneakScene）
 * イベントの間は画面の層が時計を止める。
 */
import { G, type StoryLine } from './game';
import { fillLine } from './life';
import { t } from '../i18n/i18n';
import { Sound } from '../audio/audio';
import { choose, confirmDialog, fade, toast } from '../ui/dom';
import { shortName } from '../core/state';
import { notify } from '../core/bonds';
import { itemName } from '../core/life';
import { FINAL_DAY } from '../data/config';
import { LATE, buddyOk, eveRival, finishEve, latePerson, leaveFarewell, missOf, sneakAllowed, sneakBuddyLines, sneakCandidates, sneakFine, sneakReward, sneakWith, type SneakPlace } from '../core/lifeLate';
import { SNEAK, endSneak, sneakOf, sneakStep, startSneak } from '../core/sneak';
import { NIGHT_HALL } from '../world/access';
import { collisionOf } from '../world/sim';
import { anyModal } from '../ui/dom';
import { friendOf } from '../core/friendship';
import { placeIn } from '../world/sim';
import { homeOf } from '../world/rooms';
import type { CharId, NpcId } from '../data/characters';

/** 置き土産：脱落した人が、仲のよかった主人公に手紙を残す */
export async function farewellScene(out: CharId): Promise<void> {
  const s = G.state!;
  const f = leaveFarewell(s, out);
  if (!f) return;
  const name = shortName(s, f.npc);
  const lines: StoryLine[] = [
    { speaker: 'narrator', text: t('late.letterFound', { name }) },
    { speaker: 'narrator', text: fillLine(f.text) },
  ];
  if (f.item) lines.push({ speaker: 'narrator', text: t('late.letterItem', { name, item: itemName(f.item) }) });
  if (f.allianceInfo) lines.push({ speaker: 'narrator', text: t('late.letterAlly', { info: f.allianceInfo }) });
  Sound.se('page');
  await G.ui.playStory(lines);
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
    { speaker: 'narrator', text: t('late.missNarr', { name: shortName(s, m.who), gone }) },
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
 * 夜の抜け出し（歩く版。core/sneak.ts）：消灯後、廊下からリビングへの扉に触れた時。
 * 決まりを伝えて、誰かを誘うか選んだら、あとは自分で歩く。true を返したら、そのまま扉を通る。
 */
export async function sneakScene(): Promise<boolean> {
  const s = G.state!;
  if (!sneakAllowed(s)) return false;
  const go = await confirmDialog(t('late.sneakTitle'), t('late.sneakText', { n: LATE.sneakFine }), { ok: t('late.sneakGo'), cancel: t('late.sneakNo') });
  if (!go || G.state !== s) return false;
  // 誘う人（生活棟に残っている人だけ）
  let buddy: NpcId | null = null;
  const cands = sneakCandidates(s);
  if (cands.length) {
    const who = await choose<NpcId | null>(t('late.sneakTitle'), t('late.sneakWho'), [
      ...cands.map((n) => ({ label: t('late.sneakInvite', { name: shortName(s, n) }), value: n as NpcId | null })),
      { label: t('late.sneakAlone'), value: null, kind: 'primary' as const },
    ], { cancel: null });
    if (who) {
      const l = sneakBuddyLines(who)!;
      if (buddyOk(s, who)) {
        buddy = who;
        const lines: StoryLine[] = [{ speaker: who, text: fillLine(l.invite), expr: 'smirk' }];
        // クロエは巡回の道筋を読む、ヘレナは周期を計る
        if (l.safe) lines.push({ speaker: who, text: fillLine(l.safe), expr: 'think' });
        if (l.slow) lines.push({ speaker: who, text: fillLine(l.slow), expr: 'think' });
        await G.ui.playStory(lines);
      } else {
        await G.ui.playStory([{ speaker: who, text: fillLine(l.refuse), expr: 'normal' }]);
      }
    }
  }
  if (G.state !== s) return false;
  startSneak(s, buddy);
  if (buddy) sneakWith(s, buddy);
  toast(t('late.sneakHow'), 'info', 4200);
  G.save();
  return true;
}

/** 部屋へ戻して、抜け出しを終える */
async function sneakHome(s: NonNullable<typeof G.state>): Promise<void> {
  endSneak(s);
  G.save();
  await fade(true, 300, '');
  placeIn(s, 'hero', homeOf(s, 'hero'));
  await fade(false, 200);
}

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
      endSneak(s);
      G.save();
      sneakBusy = true;
      void G.ui.playStory([
        ...(buddy && bl?.end ? [{ speaker: buddy, text: fillLine(bl.end), expr: 'smile' } as StoryLine] : []),
        { speaker: 'narrator', text: t(n ? 'late.backGot' : 'late.backNone') },
      ]).finally(() => { sneakBusy = false; });
    }
    return;
  }
  if (hero.pos.room !== SNEAK.room) return;
  const p = hero.step ? { x: hero.pos.x + (hero.step.x - hero.pos.x) * hero.step.p, y: hero.pos.y + (hero.step.y - hero.pos.y) * hero.step.p } : { x: hero.pos.x, y: hero.pos.y };
  const ev = sneakStep(s, dt, collisionOf(s, SNEAK.room), p, !hero.step);
  if (!ev) return;
  sneakBusy = true;
  hero.intent = undefined; hero.intentV = undefined; hero.path = [];
  void (async () => {
    try {
      if (ev.kind === 'found') await sneakFound(s, ev.place);
      else if (ev.kind === 'saved') {
        Sound.se('notice');
        const bl = sneakBuddyLines(st.buddy!)!;
        await G.ui.playStory([{ speaker: 'narrator', text: t('late.robotSpot') }, { speaker: 'narrator', text: fillLine(bl.act!) }]);
      } else {
        Sound.se('notice');
        const fine = sneakFine(s);
        await G.ui.playStory([
          { speaker: 'narrator', text: t('late.robotSpot') },
          { speaker: 'narrator', text: t('late.robotVoice') },
          { speaker: 'narrator', text: fine ? t('late.caughtFine', { n: fine }) : t('late.caughtNone') },
        ]);
        if (fine) toast(t('late.finedToast', { n: fine }), 'bad', 2600);
        await sneakHome(s);
      }
    } finally { sneakBusy = false; }
  })();
}

async function sneakFound(s: NonNullable<typeof G.state>, place: SneakPlace): Promise<void> {
  const r = sneakReward(s, place);
  Sound.se('bookOpen');
  const text = place === 'living' ? (r.item ? t('late.found.item', { item: itemName(r.item) }) : t('late.found.full'))
    : place === 'study' ? (r.allianceInfo ? t('late.found.ally', { info: r.allianceInfo }) : t('late.found.study'))
    : r.taste ? t('late.found.taste', { name: shortName(s, r.taste.npc), item: itemName(r.taste.item) }) : t('late.found.stairs');
  const left = 3 - (sneakOf(s)?.found.length ?? 3);
  await G.ui.playStory([{ speaker: 'narrator', text }, { speaker: 'narrator', text: t(left ? 'late.faster' : 'late.fasterLast') }]);
  G.save();
}
