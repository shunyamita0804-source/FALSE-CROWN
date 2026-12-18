/**
 * 奈落棟の朝の「そろい札」の起き方（core/wingMorning.ts。2026-12-04 本人の依頼）。
 * - 棟分けの翌朝 8:30 から。主人公が奈落棟で共同牢にいると、言い出し役に誘われる（参加・断る）。
 * - 主人公が生活棟にいる時は、8:30 に裏で済む。奈落棟でも 11:00 までに共同牢へ来なければ裏で済む（主人公抜き）。
 * - 合流タイムの前にまだなら、そこで裏で済ませる（ensureSoroe）。
 */
import { G } from './game';
import { fillLine, toStory } from './life';
import { Sound } from '../audio/audio';
import { choose, toast } from '../ui/dom';
import { clockMinutes } from '../core/clock';
import { autoRounds, autoSoroe, resolveSoroe, SOROE, SOROE_DATA, soroeDue, soroeLine, soroeSetup } from '../core/wingMorning';
import type { GameState } from '../core/types';
import { prisonNpcs } from '../core/wing';
import type { NpcId } from '../data/characters';
import { assemble, castReady, release } from './stage';

/** 共同牢に入ってから誘われるまで（ms、ゲーム内の時間） */
const DELAY = 2500;
let busy = false;
let armed: { key: string; at: number } | null = null;

export function soroeTick(): void {
  const s = G.state;
  if (!s || busy || G.heroBusy) return;
  if (!soroeDue(s)) { armed = null; return; }
  const hero = s.actors.hero;
  if (hero.house !== 'prison') { autoSoroe(s); return; }
  if (clockMinutes(s) >= SOROE.autoAt) { autoSoroe(s); return; }
  if (hero.pos.room !== 'prison_cells') { armed = null; return; }
  const key = `${s.day}`;
  if (!armed || armed.key !== key) { armed = { key, at: s.simTime }; return; }
  if (s.simTime - armed.at < DELAY) return;
  // 奈落組が共同牢にいるか、見えない所から呼べるまで待つ（個室の中の人を引き出さない。2026-12-18）
  if (!castReady(s, prisonNpcs(s), 'prison_cells', s.simTime - armed.at - DELAY)) return;
  armed = null;
  void play();
}

/** 合流タイムの前：今朝のそろい札がまだなら、主人公抜きで済ませる */
export function ensureSoroe(s: GameState): void {
  const w = s.wing;
  if (!w || s.day !== w.day + 1 || w.soroe?.day === s.day) return;
  if ((Object.keys(s.actors) as (keyof typeof s.actors)[]).filter((id) => id !== 'hero' && s.actors[id].alive && s.actors[id].house === 'prison').length < 2) return;
  autoSoroe(s);
}

async function play(): Promise<void> {
  const s = G.state!;
  busy = true;
  G.heroBusy = true;
  let cast: NpcId[] = [];
  try {
    cast = await assemble(s, prisonNpcs(s), 'prison_cells');
    const setup = soroeSetup(s, true);
    const L = setup.leader;
    const D = SOROE_DATA.game;
    Sound.se('notice', { volume: 0.5 });
    const sub = (t: string) => t.replace(/\{short:L\}/g, `{short:${L}}`);
    await G.ui.playStory(toStory([
      ...D.intro.map((l) => ({ s: l.s, t: sub(l.t) })),
      { s: L, t: soroeLine(L, 'host'), e: 'smile' },
      { s: 'narrator', t: D.rules },
    ]));
    const join = await choose(D.title, fillLine(D.join), [
      { label: '参加する', value: true, kind: 'primary' },
      { label: '今朝はやめておく', value: false, kind: 'secondary', hint: '奈落組は、こちら抜きで始める' },
    ], {});
    if (!join) {
      await G.ui.playStory(toStory(D.decline.map((l) => ({ s: l.s, t: sub(l.t) }))));
      const solo = soroeSetup(s, false);
      resolveSoroe(s, solo, autoRounds(s, solo), { heroPlayed: false, declined: true });
      G.save();
      return;
    }
    const { soroeScreen } = await import('../ui/soroe');
    const rounds = await soroeScreen(s, setup);
    const res = resolveSoroe(s, setup, rounds, { heroPlayed: true });
    toast(fillLine(res.matched >= 2 ? D.toast.good : D.toast.bad), 'info', 3000);
    G.save();
  } finally {
    release(s, cast);
    busy = false;
    G.heroBusy = false;
  }
}
