/**
 * DAY10 クラウン・フォートの始まり（docs/fort.md）：ホールのスクリーンの拡大 → 説明のスライド → 暗転して盤の卓を置く →
 * 3 人が自分の操作盤へ歩く（主人公も歩いて、手前の操作盤の前で「位置につく」）→ 卓へ寄って競技へ。瞬間移動はしない。
 * 途中で閉じて読み直した時は、立った後なら卓だけ置いてすぐ競技へ進む。
 */
import { G, save } from '../app/game';
import { Sound } from '../audio/audio';
import type { Dir, MatchSlot } from '../core/types';
import type { CharId, NpcId } from '../data/characters';
import { requestRender } from '../display/renderGate';
import { t } from '../i18n/i18n';
import { sayHost } from '../audio/hostVoice';
import { setMatchFurniture } from '../world/furniture';
import { standAll } from '../world/seats';
import { moveActor, setPathTo, speedOf } from '../world/sim';
import { mainScreenPreview, mainZoomLabels, releaseZoom, screenZoom } from './asmbrief';
import { fade, toast } from './dom';
import { runHall, type HallHooks } from './hall';
import { setScreenProvider } from './worldscreen';

const frames = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

interface Spot { x: number; y: number; dir: Dir }
/** 操作盤の前：主人公＝手前、残りの 2 人＝左・右（競技の画面の色と同じ：左が緑・右が紫） */
const DESK: Record<'you' | 'leo' | 'ros', Spot> = { you: { x: 13, y: 14, dir: 'up' }, leo: { x: 5, y: 12, dir: 'right' }, ros: { x: 21, y: 12, dir: 'left' } };
/** 卓を置いた時に立っている所（卓のまわりの空いた床） */
const START: Record<'you' | 'leo' | 'ros', Spot> = { you: { x: 18, y: 14, dir: 'left' }, leo: { x: 3, y: 8, dir: 'right' }, ros: { x: 24, y: 9, dir: 'left' } };

export async function fortBriefing(slot: MatchSlot): Promise<void> {
  const g = G.state!, key = `fortStood:${g.day}`;
  if (g.flags[key]) { setMatchFurniture('fort'); return; }
  G.fieldVisible = true; G.camFocus = { x: 8, y: 4 }; setMatchFurniture(null); standAll(g, 'main_arena');
  const labels = mainZoomLabels(g.day, 'fort'), name = t('eng.fort.name');
  setScreenProvider('main_arena', () => ({ key: 'fort-brief', build: () => mainScreenPreview(name, labels, t('fort.arr.tag')) }));
  try { await wait(700); await screenZoom(name, 'in', labels); releaseZoom(); await G.ui.rulesScreen('fort', { prison: false }); await screenZoom(name, 'out', labels); }
  finally { G.camFocus = null; setScreenProvider('main_arena', null); }
  standAll(g, 'main_arena');
  const npcs = slot.players.filter((p): p is NpcId => p !== 'hero');
  const seatOf = (p: CharId) => (p === 'hero' ? 'you' : npcs.indexOf(p as NpcId) === 0 ? 'leo' : 'ros');
  G.gather = null; G.heroBusy = false;
  await fade(true, 200); G.fieldVisible = false; requestRender(3); await frames();
  setMatchFurniture('fort');
  for (const p of slot.players) {
    const a = g.actors[p], at = START[seatOf(p)];
    a.goal = undefined; a.route = []; a.path = []; a.step = undefined;
    a.pos = { ...a.pos, room: 'main_arena', x: at.x, y: at.y, dir: at.dir };
  }
  G.fieldVisible = true; requestRender(3); await frames(); await fade(false, 260);
  Sound.se('gong'); sayHost(t('fort.arr.host')); toast(t('fort.arr.host'), 'info', 4200);
  const parked = new Set<NpcId>(), landed = new Set<NpcId>(), retry = new Map<NpcId, number>();
  const at = (p: CharId, sp: Spot) => { const a = g.actors[p]; return a.pos.x === sp.x && a.pos.y === sp.y && !a.step; };
  // 操作盤の台の横まで入り込んでも、「位置につく」が消えないようにする
  const heroAt = () => { const h = g.actors.hero.pos, d = DESK.you; return h.room === 'main_arena' && Math.abs(h.x - d.x) <= 1 && h.y >= d.y - 3 && h.y <= d.y + 1; };
  const begin = () => {
    if (!heroAt()) return;
    if (!npcs.every((p) => at(p, DESK[seatOf(p)]))) { toast(t('fort.arr.wait'), 'info', 2000); return; }
    g.actors.hero.pos.dir = 'up'; Sound.se('confirm');
    g.flags[key] = true; save();
  };
  const hooks: HallHooks = {
    title: () => t('fort.arr.title'), timeText: () => '', noReady: true, ready: () => {}, screenHidden: () => true, approach: () => null, talk: () => [],
    notes: () => [t('fort.arr.prompt')], door: () => false,
    fieldAct: () => heroAt() ? { act: t('fort.arr.stand'), prompt: t('fort.arr.ready'), run: begin } : null,
    move(dt) {
      for (const id of npcs) {
        const a = g.actors[id], sp = DESK[seatOf(id)];
        if (!parked.has(id)) { a.goal = undefined; a.route = []; a.path = []; a.step = undefined; if (setPathTo(g, a, sp.x, sp.y)) parked.add(id); }
        moveActor(g, a, dt, speedOf(id));
        if (a.step || a.path.length) continue;
        if (at(id, sp)) { a.pos.dir = sp.dir; if (!landed.has(id)) { landed.add(id); Sound.se('select', { volume: 0.5 }); } }
        // 人とぶつかって道が切れた：少し待って、もう一度操作盤へ
        else { const w = (retry.get(id) ?? 0) + dt; if (w >= 600) { retry.set(id, 0); setPathTo(g, a, sp.x, sp.y); } else retry.set(id, w); }
      }
    },
  };
  await runHall(slot, hooks, { left: () => 1, total: 1, over: () => !!g.flags[key], screen: async () => {} });
  // 盤へ目を移してから競技の画面へ
  G.camFocus = { x: 13, y: 9 }; Sound.se('arkcUnlockStart'); await wait(1100); await fade(true, 260); G.camFocus = null; void fade(false, 420);
}
