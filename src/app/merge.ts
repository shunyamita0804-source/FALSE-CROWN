/**
 * 合流の時間（本人の決定 2026-11-30）。クラウン・マッチの集合で全員がゲームホールにそろった後、ルール説明の前に、
 * 生活棟と奈落棟の人が顔を合わせて話せる時間。新しい部屋は作らず、会場（ゲームホール）で行う。
 * - 時計は止まったまま。制限は時間ではなく「話せるのは MERGE_TALKS 人まで」（誰と話すかに重みが出る）。
 *   2 人と話し終えるか「準備できた」を押すと、進行役が呼びかけてルール説明へ。
 * - 主人公は会場の中を歩き、普段の会話ができる（情報・約束・差し入れ。会場からは出られない）。
 * - 別の棟の人が 1 人、主人公に一言かけに来る（頼みごとのある人、なければ仲のいい人。後半は人数が減ったことに触れる）。
 * - NPC はその場に立ったまま（集合の立ち位置）。
 * - 奈落組の様子（2026-12-04 本人の依頼、core/wingMorning.ts wingMood）：団結が強ければ言い出し役のそばに集まって円陣になり、
 *   朝の「そろい札」で合図がそろっていれば見せ合う。ばらばらなら一人が離れる。主人公が奈落棟なら輪に誘われる。
 *   生活棟の主人公には、仲のいい奈落組の人が「いちばん警戒されている人」をこっそり知らせに来ることがある（その時は一言かけに来る人の代わり）。
 * 決まりは core/lifeScenes.ts（mergeOthers・mergeGreeter）、台詞は data/life_scenes.json の merge。
 */
import { G } from './game';
import { fillLine } from './life';
import { t } from '../i18n/i18n';
import { Sound } from '../audio/audio';
import { button, choose, clockPaused, closeLayer, h, openLayer, toast, type Layer } from '../ui/dom';
import { endPair } from '../ui/pairtalk';
import { faceForTalk, moveActor, speedOf } from '../world/sim';
import { friendOf } from '../core/friendship';
import { lifeOf } from '../core/life';
import { mergeGreeter, mergeOthers, mergeSaidKey } from '../core/lifeScenes';
import { joinHuddle, SOROE_DATA, soroeLine, wingMood, wingWarner } from '../core/wingMorning';
import { collisionOf, occupiedSet, setPathTo } from '../world/sim';
import { ensureSoroe } from './wingMorning';
import { noteGreeter } from '../core/lateNights';
import type { CharId, NpcId } from '../data/characters';
import type { GameState } from '../core/types';

/** 合流の時間に話せる人数 */
export const MERGE_TALKS = 2;
const talked: NpcId[] = [];
let finishMerge: (() => void) | null = null;
let countEl: HTMLElement | null = null;
const renderCount = () => { if (countEl) countEl.textContent = t('merge.count', { n: talked.length, max: MERGE_TALKS }); };

/** 合流の時間を始めるか（別の棟に人がいて、決勝の日でない時） */
export const mergeWanted = (final: boolean): boolean => !!G.state && !final && mergeOthers(G.state).length > 0;

/** 合流の時間に人へ話しかけた。話せるのは MERGE_TALKS 人まで（同じ人とはもう一度話せる）。数に届いたら、話し終えた所で終わる */
export async function mergeTalk(npc: NpcId): Promise<void> {
  if (!talked.includes(npc) && talked.length >= MERGE_TALKS) { toast(t('merge.full', { n: MERGE_TALKS }), 'info', 2600); return; }
  if (!talked.includes(npc)) talked.push(npc);
  renderCount();
  await G.ui.talkTo(npc);
  if (talked.length >= MERGE_TALKS) finishMerge?.();
}

export function runMerge(): Promise<void> {
  const s = G.state!;
  talked.length = 0;
  return new Promise((resolve) => {
    let done = false;
    /**
     * 始まりの場面（奈落組の様子・一言かけに来る人）の途中か。ここで「準備できた」や話しかけができると、
     * 場面の続きがルール説明の上に重なって出ていた（2026-12-24）
     */
    let opening = true;
    let panel: Layer | null = null;
    const finish = async () => {
      if (done || opening) return;
      done = true;
      finishMerge = null;
      G.cutscene = null;
      // 2 人で話すための同行と自動の歩きが残っていたら、ここで必ず切る（残ったまま競技に入ると、会場の外へ歩いて行ってしまう）
      endPair('match');
      s.actors.hero.path = [];
      s.actors.hero.route = [];
      if (panel) closeLayer(panel);
      panel = null;
      // 進行役の呼びかけ
      Sound.se('gong', { volume: 0.4 });
      // 話し手はオブザーバー（地の文に「進行役「…」」と書いていた。次の開始の挨拶もオブザーバー。2026-12-21）
      await G.ui.playStory([{ speaker: 'host_observer', text: t('merge.call') }]);
      G.merge = false;
      G.fieldActive = false;
      G.ui.hudShow(false);
      G.save();
      resolve();
    };
    finishMerge = () => void finish();
    countEl = h('div', { class: 'gather-count dim' });
    const ready = button(t('merge.ready'), () => void finish(), { small: true, kind: 'ghost' });
    const el = h('div', { class: 'strat-panel gather-panel hud-box' },
      h('div', { class: 'strat-head' }, h('span', null, t('merge.title')), ready),
      h('div', { class: 'gather-dest' }, t(s.actors.hero.house === 'prison' ? 'merge.notePrison' : 'merge.note', { n: MERGE_TALKS })), countEl);
    void (async () => {
      Sound.se('gong', { volume: 0.5 });
      G.merge = true;
      G.fieldVisible = true;
      G.fieldActive = true;
      G.ui.hudShow(true);
      panel = openLayer(h('div', null, el), { modal: false, name: 'mergePanel' });
      renderCount();
      // 時計は止まったまま、主人公だけが会場を歩ける（奈落組が集まる時は、その人たちも歩く）
      const walkers: CharId[] = [];
      G.cutscene = (dt: number) => {
        if (done || clockPaused()) return;
        moveActor(s, s.actors.hero, dt, speedOf('hero'));
        for (const id of walkers) moveActor(s, s.actors[id], dt, speedOf(id));
        G.ui.hudUpdate();
      };
      // 奈落組の様子（朝のそろい札がまだなら、ここで主人公抜きで済ませる）
      ensureSoroe(s);
      ready.disabled = true;
      G.heroBusy = true;
      G.heroHoldUntil = performance.now() + 8000;
      // 初めの場面の間は案内の板を隠す（「ひとかたまりになって」の人たちに板が重なっていた。2026-12-25 通し）
      el.style.visibility = 'hidden';
      try {
        await wingScene(s, walkers);
        // 奈落組の様子をこっそり知らせに来る人（生活棟の主人公）。いなければ、別の棟の人が一言かけに来る（話した人数には数えない）
        const warn = wingWarner(s, (n) => friendOf(s, n));
        if (warn) {
          const line = soroeLine(warn.npc, warn.target === 'hero' ? 'warnHero' : 'warn', { target: `{short:${warn.target}}` });
          faceForTalk(s, warn.npc, 'hero', 9);
          await G.ui.playStory([{ speaker: warn.npc, text: fillLine(line), expr: 'wary' }]);
        } else {
          const note = noteGreeter(s);
          const g = note ?? mergeGreeter(s, (n) => friendOf(s, n), (n) => !!lifeOf(s).requests?.[n]);
          // 声をかける人は、主人公の方を向いて話す（正面の画面を向いたまま話していた。12-25 通し）
          if (g && !note) s.flags[mergeSaidKey(g.npc, g.text)] = true;
          if (g) { faceForTalk(s, g.npc, 'hero', 9); await G.ui.playStory([{ speaker: g.npc, text: fillLine(g.text), expr: 'smile' }]); }
        }
      } finally {
        opening = false;
        ready.disabled = false;
        el.style.visibility = '';
        G.heroBusy = false;
        G.heroHoldUntil = 0;
      }
    })();
  });
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** 言い出し役のそばの空いたマス（近い順） */
function huddleTiles(s: GameState, cx: number, cy: number, n: number, except: CharId[]): { x: number; y: number }[] {
  const grid = collisionOf(s, 'main_arena');
  const occ = occupiedSet(s, 'main_arena');
  for (const id of except) { const a = s.actors[id]; occ.delete(`${a.pos.x},${a.pos.y}`); }
  const out: { x: number; y: number; d: number }[] = [];
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const x = cx + dx, y = cy + dy;
    if ((dx === 0 && dy === 0) || grid[y]?.[x] !== false || occ.has(`${x},${y}`)) continue;
    out.push({ x, y, d: Math.abs(dx) + Math.abs(dy) + (dy === 0 ? -0.2 : 0) });
  }
  return out.sort((a, b) => a.d - b.d).slice(0, n);
}

/** 奈落組の様子（まとまって円陣・ばらばら）。生活棟の主人公は見るだけ、奈落棟の主人公は輪に誘われる */
async function wingScene(s: GameState, walkers: CharId[]): Promise<void> {
  const m = wingMood(s);
  if (!m || m.mood === 'loose') return;
  const M = SOROE_DATA.merge;
  const heroPrison = s.actors.hero.house === 'prison';
  const L = m.leader;
  const sub = (t: string, x?: CharId) => t.replace(/\{short:L\}/g, `{short:${L}}`).replace(/\{short:x\}/g, x ? `{short:${x}}` : '');
  if (m.mood === 'tight') {
    // 言い出し役のそばへ集まる（歩いて見せる。2.5 秒で打ち切り）
    const lead = s.actors[L];
    const others = m.npcs.filter((n) => n !== L);
    const tiles = huddleTiles(s, lead.pos.x, lead.pos.y, others.length, others);
    others.forEach((n, i) => { const t = tiles[i]; if (t && setPathTo(s, s.actors[n], t.x, t.y)) walkers.push(n); });
    for (let k = 0; k < 25 && walkers.some((id) => s.actors[id].path.length || s.actors[id].step); k++) await sleep(100);
    // 向かい合う
    for (const n of m.npcs) { const a = s.actors[n]; if (n !== L) a.pos.dir = Math.abs(a.pos.x - lead.pos.x) >= Math.abs(a.pos.y - lead.pos.y) ? (a.pos.x < lead.pos.x ? 'right' : 'left') : (a.pos.y < lead.pos.y ? 'down' : 'up'); }
    const so = s.wing?.soroe?.day === s.day ? s.wing.soroe : undefined;
    const sign = so?.sign ? SOROE_DATA.prompts.sign.opts.find((o) => o.id === so.sign) : undefined;
    const names = m.npcs.map((n) => `{short:${n}}`).join('・');
    if (!heroPrison) {
      const lines = [{ speaker: 'narrator', text: fillLine(M.tightLife.replace('{names}', names)) }, { speaker: L, text: fillLine(soroeLine(L, 'huddle')), expr: 'smirk' }];
      if (sign?.act) lines.push({ speaker: 'narrator', text: fillLine(sub(M.signLife).replace('{act}', sign.act)) });
      // 生活棟の主人公は離れた所から見る：輪を画面の真ん中に映す（映さないと、誰もいない所を見ながら「肩を寄せ合っている」と出ていた。12-21 通し）
      G.camFocus = { x: lead.pos.x, y: lead.pos.y + 1 };
      try { await G.ui.playStory(lines); } finally { G.camFocus = null; }
      return;
    }
    await G.ui.playStory([{ speaker: 'narrator', text: fillLine(M.tightPrison) }, { speaker: L, text: fillLine(soroeLine(L, 'huddle')), expr: 'smile' }, { speaker: 'narrator', text: fillLine(sub(M.invite)) }]);
    const join = await choose(t('merge.title'), '', [{ label: M.join, value: true, kind: 'primary' as const }, { label: M.later, value: false, kind: 'secondary' as const }], {});
    if (join) {
      joinHuddle(s, m.npcs);
      await G.ui.playStory([{ speaker: 'narrator', text: fillLine(M.joined) }]);
    }
    return;
  }
  // ばらばら：一人が離れる
  if (m.odd) {
    const a = s.actors[m.odd];
    const grid = collisionOf(s, 'main_arena');
    const away = [{ x: a.pos.x + 4, y: a.pos.y }, { x: a.pos.x - 4, y: a.pos.y }, { x: a.pos.x, y: a.pos.y + 3 }].find((p) => grid[p.y]?.[p.x] === false);
    if (away && setPathTo(s, a, away.x, away.y)) walkers.push(m.odd);
    await sleep(600);
    if (!heroPrison) G.camFocus = { x: a.pos.x, y: a.pos.y + 1 };
    try { await G.ui.playStory([{ speaker: 'narrator', text: fillLine(sub(heroPrison ? M.splitPrison : M.splitLife, m.odd)) }]); } finally { G.camFocus = null; }
  }
}
