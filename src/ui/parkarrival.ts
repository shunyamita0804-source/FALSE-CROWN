/**
 * クラウン・パーク（DAY8、docs/park.md）の始まり：ホールのスクリーンの拡大 → 説明のスライド → 暗転して演台を 5 台置く →
 * 全員が自分の演台へ歩く（主人公も歩いて、演台の後ろで「演台に立つ」）。瞬間移動はしない。演台はワード・ファントムと同じ物を使う（仮）。
 */
import { G, save } from '../app/game';
import type { MatchSlot } from '../core/types';
import type { NpcId } from '../data/characters';
import { t } from '../i18n/i18n';
import { sayHost } from '../audio/hostVoice';
import { tn } from '../npc/speech';
import { requestRender } from '../display/renderGate';
import { setMatchFurniture } from '../world/furniture';
import { standAll } from '../world/seats';
import { moveActor, setPathTo, speedOf } from '../world/sim';
import type { ParkState } from '../matches/park';
import { wpAtStand, wpStandOf } from '../matches/wp_podium';
import { mainScreenPreview, mainZoomLabels, releaseZoom, screenZoom } from './asmbrief';
import { clearToasts, fade, toast } from './dom';
import { runHall, type HallHooks } from './hall';
import { setScreenProvider } from './worldscreen';

const frames = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function parkBriefing(slot: MatchSlot): Promise<void> {
  const g = G.state!, key = `parkStood:${g.day}`;
  if (g.flags[key]) { setMatchFurniture('park'); return; }
  const order = (slot.state as ParkState).players;
  G.fieldVisible = true; G.camFocus = { x: 8, y: 4 }; setMatchFurniture(null); standAll(g, 'main_arena');
  const labels = mainZoomLabels(g.day, 'park'), name = t('eng.park.name');
  setScreenProvider('main_arena', () => ({ key: 'park-brief', build: () => mainScreenPreview(name, labels, t('park.arr.tag')) }));
  try { await wait(700); await screenZoom(name, 'in', labels); releaseZoom(); await G.ui.rulesScreen('park', { prison: false }); await screenZoom(name, 'out', labels); }
  finally { G.camFocus = null; setScreenProvider('main_arena', null); }
  standAll(g, 'main_arena');
  for (const p of slot.players) { const a = g.actors[p]; a.goal = undefined; a.route = []; a.path = []; a.step = undefined; }
  G.gather = null; G.heroBusy = false;
  await fade(true, 200); G.fieldVisible = false; requestRender(3); await frames();
  setMatchFurniture('park'); G.fieldVisible = true; requestRender(3); await frames(); await fade(false, 200);
  sayHost(t('park.arr.host')); toast(t('park.arr.host'), 'info', 4200);
  const parked = new Set<NpcId>();
  const retry = new Map<NpcId, number>();
  const npcs = slot.players.filter((p): p is NpcId => p !== 'hero');
  const heroAt = () => wpAtStand(order, 'hero', g.actors.hero.pos);
  const allAt = () => npcs.every((p) => { const sp = wpStandOf(order, p), a = g.actors[p]; return !sp || (a.pos.x === sp.x && a.pos.y === sp.y && !a.step); });
  const begin = () => {
    if (!heroAt()) return;
    if (!allAt()) { toast(t('park.arr.wait'), 'info', 2000); return; }
    const sp = wpStandOf(order, 'hero');
    if (sp) { const h = g.actors.hero; if (h.pos.x === sp.x && h.pos.y === sp.y) h.pos.dir = sp.dir; }
    clearToasts(); g.flags[key] = true; save();
  };
  const hooks: HallHooks = {
    title: () => t('park.arr.title'), timeText: () => '', noReady: true, ready: () => {}, screenHidden: () => true, approach: () => null, talk: () => [],
    greet: (npc) => ({ text: tn('park.say.hi', npc) }),
    notes: () => [t('park.arr.prompt')], door: () => false,
    fieldAct: () => heroAt() ? { act: t('park.arr.stand'), prompt: t('park.arr.prompt'), run: begin } : null,
    move(dt) {
      for (const id of npcs) {
        const a = g.actors[id], sp = wpStandOf(order, id);
        if (!sp) continue;
        if (!parked.has(id)) { a.goal = undefined; a.route = []; a.path = []; a.step = undefined; if (setPathTo(g, a, sp.x, sp.y)) parked.add(id); }
        moveActor(g, a, dt, speedOf(id));
        const idle = !a.step && !a.path.length;
        if (idle && a.pos.x === sp.x && a.pos.y === sp.y) a.pos.dir = sp.dir;
        // 人とぶつかって道が切れた：少し待って、もう一度演台へ（立ち止まったままにしない）
        else if (idle) { const w = (retry.get(id) ?? 0) + dt; if (w >= 600) { retry.set(id, 0); setPathTo(g, a, sp.x, sp.y); } else retry.set(id, w); }
      }
    },
  };
  await runHall(slot, hooks, { left: () => 1, total: 1, over: () => !!g.flags[key], screen: async () => {} });
}
