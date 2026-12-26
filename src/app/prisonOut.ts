/**
 * 奈落マッチの敗退者をめぐる当夜の出来事の流れ（決まりは core/prisonOut.ts、台詞は locales/ja/cheer_lines.json の bco.*）。
 * - nightOutScenes：夜の始まり（app/game.ts の night）。生活棟は 2・4、奈落棟は 5・6
 * - 1（最終結果の瞬間の一言）と 3（落ち込む人の「…」）は毎コマの見張り（ui/cheer.ts の cheerUpdate から outTick）
 * - 3 の話しかけは ui/talk.ts から mournTalk
 */
import { G, type StoryLine } from './game';
import { broadcastAt } from '../core/broadcast';
import { clockMinutes } from '../core/clock';
import { aliveNpcs, shortName } from '../core/state';
import { spreadCheer } from '../core/cheer';
import { answerConsole, answerMourn, boobyOf, cellReaction, closeAbove, consoler, heroWasClose, joinMemory, lastReaction, memoryCircle, mournerTonight, outToday } from '../core/prisonOut';
import type { CharId, NpcId } from '../data/characters';
import { t } from '../i18n/i18n';
import { tn } from '../npc/speech';
import { observeAttitude } from '../npc/social';
import { choose } from '../ui/dom';
import { actorsIn } from '../world/sim';
import { inCubicle } from '../world/presence';
import { assemble, release } from './stage';

const say = (npc: CharId, key: string, x: CharId, expr: string): StoryLine => ({ speaker: npc, text: tn(key, npc, { x: shortName(G.state!, x) }), expr });

/** 夜の始まり：敗退者の出来事（その日に敗退者がいれば。救いの鍵で救われた日は何も起きない） */
export async function nightOutScenes(): Promise<void> {
  const s = G.state;
  if (!s) return;
  const out = outToday(s);
  // 主人公の応援は、見ていた人の口から勝ち残った本人へ伝わる（応援した人が残った時）
  spreadCheer(s, aliveNpcs(s).filter((id) => s.actors[id].house !== 'prison'));
  if (!out || s.flags[`outNight:${s.day}`]) return;
  s.flags[`outNight:${s.day}`] = true;
  const x = shortName(s, out);
  if (s.actors.hero.house === 'prison') {
    // 5. 敗退者のすぐ上で助かった人
    const b = boobyOf(s, out);
    if (b && b.npc !== 'hero') {
      // 差が開いていた夜は「ほんの少しの差だった」と言わない（組んでいた時の一言は、差に関わらない）
      if (b.pact || closeAbove(s, out)) await G.ui.playStory([{ speaker: 'narrator', text: t('bco.narr.booby', { name: shortName(s, b.npc) }) }, say(b.npc, b.pact ? 'bco.boobyPact' : 'bco.booby', out, 'sad')]);
    } else if (b && b.npc === 'hero') {
      // 6. 主人公が敗退者のすぐ上だった
      const c = cellReaction(s);
      if (c) await G.ui.playStory([{ speaker: 'narrator', text: t('bco.narr.cell', { name: shortName(s, c.npc) }) }, say(c.npc, c.kind === 'saved' ? 'bco.saved' : 'bco.next', out, c.kind === 'saved' ? 'smile' : 'smirk')]);
    }
    G.save();
    return;
  }
  // 2. 応援していた人が負けた
  const c = consoler(s, out);
  // 「そっと隣に来た」：言う人を主人公の隣へ（夜の始まりは全員リビングに置かれ、主人公は廊下。2026-12-18）
  let held: NpcId[] = c ? await assemble(s, [c.npc], s.actors.hero.pos.room) : [];
  if (c) {
    const open = tn(`bco.console${c.band}`, c.npc, { x });
    await G.ui.playStory([{ speaker: 'narrator', text: t('bco.narr.console', { name: shortName(s, c.npc) }) }, { speaker: c.npc, text: open, expr: c.band === 'Lo' ? 'normal' : 'sad' }]);
    if (c.band !== 'Lo') {
      const pick = await choose<'open' | 'tough'>(t('bco.title', { x }), `「${open}」`, [
        { label: t('bco.ans.open'), value: 'open' },
        { label: t('bco.ans.tough'), value: 'tough' },
      ], { cancel: 'tough' });
      answerConsole(s, c.npc, pick);
      observeAttitude(s, c.npc, pick === 'open' ? 3 : 0);
      await G.ui.playStory([say(c.npc, pick === 'open' ? 'bco.thanks' : 'bco.tough', out, pick === 'open' ? 'smile' : 'think')]);
    }
  }
  release(s, held);
  held = [];
  // 4. 思い出話（「リビングの食卓で」なので、主人公もリビングへ。話す人はその場に留める）
  const circle = memoryCircle(s, out);
  if (circle.length) {
    if (s.actors.hero.pos.room !== 'dining') await G.warpHero('dining');
    held = await assemble(s, circle, 'dining');
    const lines: StoryLine[] = [{ speaker: 'narrator', text: t('bco.narr.memory', { x }) }, ...circle.slice(0, 2).map((id) => say(id, 'bco.memory', out, 'sad'))];
    if (heroWasClose(s, out)) {
      const asker = circle[circle.length - 1];
      lines.push(say(asker, 'bco.memoryAsk', out, 'normal'));
      await G.ui.playStory(lines);
      const pick = await choose<'share' | 'listen'>(t('bco.title', { x }), `「${tn('bco.memoryAsk', asker, { x })}」`, [
        { label: t('bco.ans.share', { x }), value: 'share' },
        { label: t('bco.ans.listen'), value: 'listen' },
      ], { cancel: 'listen' });
      if (pick === 'share') joinMemory(s, circle);
      await G.ui.playStory([...(pick === 'share' ? [{ speaker: 'narrator', text: t('bco.share', { x }) }] : []), say(circle[0], 'bco.memoryEnd', out, 'normal')]);
    } else {
      lines.push(say(circle[0], 'bco.memoryEnd', out, 'normal'));
      await G.ui.playStory(lines);
    }
  }
  release(s, held);
  // 3. 落ち込む人（このあと夜のリビングで頭の上に「…」。話しかけると mournTalk）
  const m = mournerTonight(s, out, c?.npc ?? null);
  if (m) s.flags[`mournOut:${s.day}`] = m;
  G.save();
}

/** 最終結果の瞬間の一言を出しておく時間 */
const LAST_SAY = 2400;

/** 毎コマ：1（最終結果の瞬間の一言）と 3（落ち込む人の「…」） */
export function outTick(): void {
  const s = G.state;
  if (!s) return;
  const hero = s.actors.hero;
  // 1. 最終結果（18:50）が映った時、リビングで見ていた人の一言（主人公がリビングにいる時、1 日 1 度）
  const b = s.broadcast;
  if (s.phase === 'watch' && b && hero.pos.room === 'dining' && !s.flags[`lastReact:${s.day}`] && broadcastAt(b, clockMinutes(s)).final) {
    s.flags[`lastReact:${s.day}`] = true;
    const last = b.ranking[b.ranking.length - 1];
    let delay = 1200;
    for (const a of actorsIn(s, 'dining')) {
      if (a.id === 'hero' || (a.goal?.note !== 'watching' && a.goal?.note !== 'watch')) continue;
      const k = lastReaction(s, a.id, last);
      if (!k) continue;
      a.bubble = { text: tn(`bco.${k}`, a.id, { x: shortName(s, last) }), from: s.simTime + delay, until: s.simTime + delay + LAST_SAY };
      // 1 人ずつ順に（重ねて出すと、誰の台詞か分からない。2026-12-26 本人）
      delay += LAST_SAY + 200;
    }
  }
  // 3. 落ち込む人：話しかけられるまで、頭の上に「…」
  const m = mournerOpen(s);
  if (m) {
    const a = s.actors[m];
    if (a && !inCubicle(s, m) && (!a.bubble || a.bubble.until <= s.simTime)) a.bubble = { text: '…', until: s.simTime + 4000 };
  }
}

function mournerOpen(s: NonNullable<typeof G.state>): NpcId | null {
  if (s.phase !== 'night') return null;
  const m = s.flags[`mournOut:${s.day}`];
  if (typeof m !== 'string' || s.flags[`mournDone:${s.day}`]) return null;
  return s.actors[m as NpcId]?.alive ? (m as NpcId) : null;
}

/** 3 の話しかけ：落ち込んでいる人と話した時 */
export function wantsMournTalk(npc: NpcId): boolean {
  const s = G.state;
  return !!s && mournerOpen(s) === npc;
}

export async function mournTalk(npc: NpcId, api: { raw: (text: string, expr?: string) => void; refresh: () => void; closed: () => boolean }): Promise<void> {
  const s = G.state;
  const out = s ? outToday(s) : null;
  if (!s || !out) return;
  s.flags[`mournDone:${s.day}`] = true;
  s.actors[npc].bubble = undefined;
  const x = shortName(s, out);
  const open = tn('bco.mourn', npc, { x });
  api.raw(open, 'sad');
  const pick = await choose<'comfort' | 'leave'>(t('bco.title', { x }), `「${open}」`, [
    { label: t('bco.ans.comfort'), value: 'comfort' },
    { label: t('bco.ans.leave'), value: 'leave' },
  ], { cancel: 'leave', pauses: false });
  if (api.closed()) return;
  const r = answerMourn(s, npc, pick);
  observeAttitude(s, npc, r === 'comforted' ? 4 : r === 'leaveMe' ? -1 : 1);
  api.raw(tn(`bco.${r}`, npc, { x }), r === 'comforted' ? 'smile' : r === 'leaveMe' ? 'wary' : 'sad');
  api.refresh();
}

// 確認用（scripts/check-cheer.cjs）：夜の始まりの出来事を直接呼べるように。製品版には入れない
if (import.meta.env.VITE_CHANNEL !== 'product' && typeof window !== 'undefined') (window as unknown as { __fcCheer?: unknown }).__fcCheer = { nightOutScenes };
