/**
 * 奈落棟の出来事（団結）と、翌日の対抗心の一言。決まりは core/wing.ts、台詞は data/wing.json。
 * - 奈落棟にいる主人公が共同牢にいると、その時間帯（午後・夜・翌朝）の出来事が始まる。選んだ一言で団結と対抗心が動く。
 * - 主人公が生活棟にいる時は、同じ時間帯に裏で起きる（友好度は動かない）。
 * - 翌日の集合で、対抗心の強い奈落棟の人が生活棟の人（主人公）を見かけると、頭の上に一言。
 */
import { noteSceneEnd, sceneBreath } from '../core/sceneHold';
import { G } from './game';
import { assemble, castReady, release } from './stage';
import type { NpcId } from '../data/characters';
import { assetUrl } from '../assets/registry';
import { fillLine, toStory } from './life';
import { t } from '../i18n/i18n';
import { Sound } from '../audio/audio';
import { choose, toast } from '../ui/dom';
import { distance } from '../world/sim';
import { cellAtTile } from '../world/cells';
import { aliveNpcs } from '../core/state';
import { rivalBubble, wingOf } from '../core/wing';
import { resolveWing, wingLines, wingPending } from '../core/wingEvents';
import { pairing } from '../ui/pairtalk';

/** 共同牢に入ってから出来事が始まるまで（ms、ゲーム内の時間） */
const DELAY = 2500;
/** 一言を出す近さ（マス） */
const NEAR = 5;
let busy = false;
let armed: { key: string; at: number } | null = null;

export function wingTick(): void {
  const s = G.state;
  if (!s || busy) return;
  bubbleTick();
  const st = wingPending(s);
  if (!st) { armed = null; return; }
  const hero = s.actors.hero;
  if (hero.house !== 'prison') {
    // 生活棟にいる：裏で起きる
    resolveWing(s, st, null);
    return;
  }
  // 房（自分の個室・ほかの房）の中では始めない。共同の床（食卓・通路）に出てから（12-06 本人「個室にいるのにこのイベントが」）
  if (hero.pos.room !== 'prison_cells' || G.heroBusy || sceneBreath(s) || pairing() || cellAtTile(hero.pos.room, hero.pos.x, hero.pos.y)) { armed = null; return; }
  if (!armed || armed.key !== st.key) { armed = { key: st.key, at: s.simTime }; return; }
  if (s.simTime - armed.at < DELAY) return;
  // 出る 3 人が共同牢にいるか、見えない所から呼べるまで待つ（水回りの個室にこもっている人を話させない。2026-12-18）
  if (!castReady(s, [st.a, st.b, st.c], 'prison_cells', s.simTime - armed.at - DELAY)) return;
  armed = null;
  void play();
}

async function play(): Promise<void> {
  const s = G.state!;
  const st = wingPending(s);
  if (!st || busy) return;
  busy = true;
  G.heroBusy = true;
  let hideCg: (() => void) | null = null;
  let cast: NpcId[] = [];
  try {
    cast = await assemble(s, [st.a, st.b, st.c], 'prison_cells');
    Sound.se('notice', { volume: 0.5 });
    const sc = st.scene;
    // 出来事の場面絵（人物担当の納品 2026-12-02、public/assets/cg/wing/<出来事の id>）。会話の窓・立ち絵・選択肢の後ろに出す。
    // 参加者の顔は描いていない絵なので、立ち絵はふだんどおり重ねる
    const cg = assetUrl(`cg/wing/${sc.id}`);
    hideCg = cg ? G.ui.showCg(cg) : null;
    await G.ui.playStory(toStory(wingLines(sc.pre, st, s)));
    const pick = await choose(t('wing.title'), fillLine(wingLines([{ s: 'narrator', t: sc.q }], st)[0].t),
      sc.options.map((o, i) => ({
        label: fillLine(wingLines([{ s: 'narrator', t: o.label }], st)[0].t), value: i, kind: 'secondary' as const,
        hint: o.min ? t('life.pairMin', { min: o.min }) : undefined,
      })), {});
    const o = sc.options[pick];
    await G.ui.playStory(toStory(wingLines(o.lines, st, s)));
    resolveWing(s, st, pick);
    if (o.min) {
      s.phaseLeft = Math.max(5000, s.phaseLeft - o.min * 1000);
      toast(t('life.troubleTime', { min: o.min }), 'info', 2400);
    }
    G.save();
  } finally {
    hideCg?.();
    release(s, cast);
    busy = false;
    G.heroBusy = false;
    noteSceneEnd(s);
  }
}

/** 翌日、奈落棟の人が生活棟の主人公を見かけた時の一言 */
function bubbleTick(): void {
  const s = G.state!;
  const w = wingOf(s);
  if (!w || s.day !== w.day + 1 || G.heroBusy) return;
  if (!['morning', 'gather'].includes(s.phase)) return;
  const hero = s.actors.hero;
  if (hero.house === 'prison') return;
  for (const n of aliveNpcs(s)) {
    const a = s.actors[n];
    if (a.house !== 'prison' || a.pos.room !== hero.pos.room || distance(hero, a) > NEAR) continue;
    if (a.bubble && a.bubble.until > s.simTime) continue;
    const line = rivalBubble(s, n, 'hero');
    if (line) { a.bubble = { text: fillLine(line), until: s.simTime + 5200 }; return; }
  }
}
