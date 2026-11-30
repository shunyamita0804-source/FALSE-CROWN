/**
 * 合流の時間（本人の決定 2026-11-30）。メインマッチの集合で全員がゲームホールにそろった後、ルール説明の前に、
 * 生活棟と監獄棟の人が顔を合わせて話せる時間。新しい部屋は作らず、会場（ゲームホール）で行う。
 * - 時計は止まったまま。制限は時間ではなく「話せるのは MERGE_TALKS 人まで」（誰と話すかに重みが出る）。
 *   2 人と話し終えるか「準備できた」を押すと、進行役が呼びかけてルール説明へ。
 * - 主人公は会場の中を歩き、普段の会話ができる（情報・約束・差し入れ。会場からは出られない）。
 * - 別の棟の人が 1 人、主人公に一言かけに来る（頼みごとのある人、なければ仲のいい人。後半は人数が減ったことに触れる）。
 * - NPC はその場に立ったまま（集合の立ち位置）。
 * 決まりは core/lifeScenes.ts（mergeOthers・mergeGreeter）、台詞は data/life_scenes.json の merge。
 */
import { G } from './game';
import { fillLine } from './life';
import { t } from '../i18n/i18n';
import { Sound } from '../audio/audio';
import { button, clockPaused, closeLayer, h, openLayer, toast, type Layer } from '../ui/dom';
import { moveActor, speedOf } from '../world/sim';
import { friendOf } from '../core/friendship';
import { lifeOf } from '../core/life';
import { mergeGreeter, mergeOthers } from '../core/lifeScenes';
import type { NpcId } from '../data/characters';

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
    let panel: Layer | null = null;
    const finish = async () => {
      if (done) return;
      done = true;
      finishMerge = null;
      G.cutscene = null;
      if (panel) closeLayer(panel);
      panel = null;
      // 進行役の呼びかけ
      Sound.se('gong', { volume: 0.4 });
      await G.ui.playStory([{ speaker: 'narrator', text: t('merge.call') }]);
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
      // 別の棟の人が一言かけに来る（話した人数には数えない）
      const g = mergeGreeter(s, (n) => friendOf(s, n), (n) => !!lifeOf(s).requests?.[n]);
      if (g) await G.ui.playStory([{ speaker: g.npc, text: fillLine(g.text), expr: 'smile' }]);
      // 時計は止まったまま、主人公だけが会場を歩ける
      G.cutscene = (dt: number) => {
        if (done || clockPaused()) return;
        moveActor(s, s.actors.hero, dt, speedOf('hero'));
        G.ui.hudUpdate();
      };
    })();
  });
}
