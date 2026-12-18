/**
 * 奈落マッチ速報の「応援」の列（2026-12-05 本人「右の方に奈落マッチに参加している人をコマンドで出して、
 * ◯◯を応援するを押したら、◯◯頑張れってプレイヤーの頭に吹き出す」）。
 * - リビング（dining）にいて、速報が映っている間（最終結果の 18:50 まで）だけ、画面の右に出場者の札を縦に並べる。
 *   会話・選択の窓が開いている時は隠す（会話のコマンドと重ねない。2026-11-30 の決まり）。
 * - 押すと、主人公がスクリーンの方を向き、頭の上に「〇〇、がんばれ！」。いま応援している人の札は金の縁。
 * - 近くで見ている人は、それを見て覚える（同じ人を推す人は「〇〇仲間！」、気のある人は少し妬く）。core/cheer.ts
 */
import { G } from '../app/game';
import { Sound } from '../audio/audio';
import { CHEER_GAP, cheerOpen, cheerPlayers, cheerTalked, heroCheer, heroCheers, isWatcher, joinCheer, markCheerTalked, npcFavorite, reactToCheer, seenCheers, standingOf, type CheerReaction } from '../core/cheer';
import type { GameState } from '../core/types';
import { observeAttitude } from '../npc/social';
import { shortName } from '../core/state';
import type { CharId, NpcId } from '../data/characters';
import { getLang, t } from '../i18n/i18n';
import { tn } from '../npc/speech';
import { actorsIn } from '../world/sim';
import { face } from './art';
import { choose, clear, h } from './dom';
import { outTick } from '../app/prisonOut';
import './cheer.css';

let lastKey = '';
let lastAt = -Infinity;
let count = 0;

/** 応援の列を入れる箱（hud の中。screens.ts の hudShow が作る） */
export function cheerColumn(): HTMLElement {
  lastKey = '';
  return h('div', { class: 'cheer-col', style: 'display:none' });
}

/** 主人公の一言（相手のいまの位置で言い方を変える。押すたびに次の言い方） */
function heroLine(x: CharId): string {
  const s = G.state!;
  const tone = standingOf(s, x);
  const base = tone === 'lead' ? 'cheer.heroLead' : tone === 'behind' ? 'cheer.heroBehind' : 'cheer.hero';
  const n = tone === 'mid' ? 3 : 2;
  return t(`${base}.${count++ % n}`, { x: shortName(s, x) });
}

function press(x: CharId): void {
  const s = G.state;
  if (!s || !cheerOpen(s)) return;
  const hero = s.actors.hero;
  if (s.simTime - lastAt < CHEER_GAP && heroCheer(s) === x) return;
  lastAt = s.simTime;
  Sound.se('select');
  hero.pos.dir = 'up';
  hero.bubble = { text: heroLine(x), until: s.simTime + 2600 };
  // 声はリビングにいる人に届く（スクリーンの前で見ている人に限らない。出場者はここにいない）
  const watchers = actorsIn(s, 'dining').filter((a) => a.id !== 'hero' && !cheerPlayers(s).includes(a.id));
  const seen = heroCheers(s, x, watchers);
  // 見ていた人の反応：少し間をおいて頭の上に（同じ推しは「〇〇仲間！」、気のある人は「……〇〇、ね」）
  let delay = 900;
  for (const w of seen) {
    if (!w.kind) continue;
    const a = s.actors[w.npc];
    // 「…」（話し込み）の吹き出しより、応援への反応を先に出す
    if (!a || (a.bubble && a.bubble.text !== '…' && a.bubble.until > s.simTime + delay)) continue;
    a.bubble = { text: tn(w.kind === 'same' ? 'bcc.react' : 'bcc.pout', w.npc, { x: shortName(s, x) }), from: s.simTime + delay, until: s.simTime + delay + 2600 };
    delay += 700;
  }
  lastKey = '';
}

/** 毎コマ呼ばれる（screens.ts の hudUpdate）。中身が変わった時だけ作り直す */
export function cheerUpdate(col: HTMLElement): void {
  // 敗退者の出来事の見張り（最終結果の瞬間の一言・落ち込む人の「…」。app/prisonOut.ts）
  outTick();
  const s = G.state;
  const show = !!s && G.fieldActive && !G.hall && !G.strategy && s.actors.hero.pos.room === 'dining' && cheerOpen(s) && cheerPlayers(s).length > 0;
  if (!show) {
    if (col.style.display !== 'none') { col.style.display = 'none'; lastKey = ''; }
    return;
  }
  const players = cheerPlayers(s!);
  const cur = heroCheer(s!);
  const key = JSON.stringify([players, cur, getLang()]);
  if (col.style.display === 'none') col.style.display = '';
  if (key === lastKey) return;
  lastKey = key;
  clear(col);
  col.append(h('div', { class: 'cheer-head' }, t('cheer.head')));
  for (const p of players) {
    const b = h('button', { type: 'button', class: `cheer-btn${p === cur ? ' on' : ''}`, 'aria-label': t('cheer.btnAria', { name: shortName(s!, p) }) },
      face(p, 'cheer-face'),
      // 応援中の札は名前だけにして「応援中」の印を付ける（「〇〇を応援」と並べると名前が切れる）
      h('span', { class: 'cheer-nm' }, p === cur ? shortName(s!, p) : t('cheer.btn', { name: shortName(s!, p) })),
      p === cur ? h('em', null, t('cheer.now')) : null);
    b.addEventListener('click', (e) => { e.stopPropagation(); press(p); });
    col.append(b);
  }
}

/** 点検用：見ていた人が覚えている応援（scripts/check-cheer.cjs） */
export const cheerDebug = () => {
  const s = G.state;
  if (!s) return null;
  return { hero: heroCheer(s), seen: Object.fromEntries(actorsIn(s, 'dining').filter((a) => a.id !== 'hero').map((a) => [a.id, seenCheers(s, a.id)])) };
};

// ---------------- 会話：「誰を応援してる？」 ----------------

/** 速報を見ている人と話した時に、一度だけ応援の話をするか */
export function wantsCheerTalk(npc: NpcId): boolean {
  const s = G.state;
  if (!s || !cheerOpen(s) || s.actors.hero.pos.room !== 'dining' || cheerTalked(s, npc)) return false;
  // スクリーンの前の人のほか、速報中のリビングにいる人（立ち話に移った人も、さっきまで見ていた）
  const a = s.actors[npc];
  return (isWatcher(a) || a?.pos.room === 'dining') && !cheerPlayers(s).includes(npc);
}

/** 会話の札に「奈落マッチの話」を出すか（速報が映っていて、リビングにいる出場者でない人） */
export function cheerTopicOpen(npc: NpcId): boolean {
  const s = G.state;
  return !!s && cheerOpen(s) && s.actors.hero.pos.room === 'dining' && s.actors[npc]?.pos.room === 'dining' && !cheerPlayers(s).includes(npc);
}

const EXPR: Record<CheerReaction, string> = { same: 'smile', pander: 'smirk', rival: 'wary', jealous: 'think', liked: 'smile', envy: 'smirk', other: 'normal' };
const SEEN_FX: Record<CheerReaction, number> = { same: 3, pander: 1, rival: -2, jealous: 1, liked: 2, envy: 0, other: 0 };

/** 反応の台詞（推しのいない人の「分かれたね」は、決めていないの文に） */
function reactionText(s: GameState, npc: NpcId, r: CheerReaction, x: CharId): string {
  const fav = npcFavorite(s, npc);
  if (r === 'other' && !fav) return tn('bcc.mineNone', npc);
  return tn(`bcc.${r}`, npc, { x: shortName(s, x), fav: fav ? shortName(s, fav) : '' });
}

export interface CheerTalkApi { raw: (text: string, expr?: string) => void | Promise<void>; refresh: () => void; closed: () => boolean }

/**
 * 「誰を応援してる？」のやり取り（1 日に 1 人 1 度）。
 * 主人公の応援を見ていた人は、聞かずにそのことに触れて反応する。見ていない人は聞いてくる：出場者の名前・まだ決めてない・聞き返す。
 * 聞き返して相手の推しに合わせると、疑い深い人には見抜かれる（core/cheer.ts の reactToCheer）。
 */
export async function cheerTalk(npc: NpcId, api: CheerTalkApi): Promise<void> {
  const s = G.state;
  if (!s) return;
  markCheerTalked(s, npc);
  const name = (id: CharId) => shortName(s, id);
  const seen = seenCheers(s, npc);
  const last = seen[seen.length - 1];
  if (last) {
    const open = seen.length >= 2 ? tn('bcc.flip', npc, { a: name(seen[seen.length - 2]), x: name(last) }) : tn('bcc.qSeen', npc, { x: name(last) });
    const r = reactToCheer(s, npc, last, false);
    observeAttitude(s, npc, SEEN_FX[r]);
    api.raw(`${open}\n${reactionText(s, npc, r, last)}`, EXPR[r]);
    api.refresh();
    return;
  }
  const q = tn('bcc.q', npc);
  // あいさつの後、押してから問いかけの台詞。読んでから答えを選ぶ
  await api.raw(q, 'normal');
  if (api.closed()) return;
  const players = cheerPlayers(s).filter((p) => p !== npc);
  let asked = false;
  let body = q;
  for (;;) {
    const pick = await choose<CharId | 'none' | 'ask'>(t('bcc.title'), `「${body}」`, [
      ...players.map((p) => ({ label: name(p), value: p as CharId | 'none' | 'ask', icon: face(p, 'ch-face') })),
      { label: t('bcc.ans.none'), value: 'none' },
      ...(asked ? [] : [{ label: t('bcc.ans.ask'), value: 'ask' as const }]),
    ], { cancel: 'none', pauses: false });
    if (api.closed()) return;
    if (pick === 'ask') {
      asked = true;
      const fav = npcFavorite(s, npc);
      body = fav ? tn('bcc.mine', npc, { fav: name(fav) }) : tn('bcc.mineNone', npc);
      api.raw(body, fav ? 'smile' : 'normal');
      continue;
    }
    if (pick === 'none') {
      const fav = npcFavorite(s, npc);
      if (!fav) return api.raw(tn('bcc.mineNone', npc), 'normal');
      const ask = tn('bcc.undecided', npc, { fav: name(fav) });
      api.raw(ask, 'smile');
      const join = await choose(t('bcc.title'), `「${ask}」`, [{ label: t('bcc.ans.join'), value: true }, { label: t('bcc.ans.pass'), value: false }], { cancel: false, pauses: false });
      if (api.closed()) return;
      if (join) {
        joinCheer(s, npc, fav);
        observeAttitude(s, npc, 2);
        api.raw(tn('bcc.join', npc, { fav: name(fav) }), 'smile');
      } else api.raw(tn('bcc.decline', npc), 'normal');
      api.refresh();
      return;
    }
    const r = reactToCheer(s, npc, pick, asked);
    observeAttitude(s, npc, SEEN_FX[r]);
    api.raw(reactionText(s, npc, r, pick), EXPR[r]);
    api.refresh();
    lastKey = '';
    return;
  }
}

/** 話題の「奈落マッチの話」：まだなら上のやり取り、済んでいれば相手の推しを聞く */
export async function cheerTopic(npc: NpcId, api: CheerTalkApi): Promise<void> {
  const s = G.state;
  if (!s) return;
  if (!cheerTalked(s, npc)) return cheerTalk(npc, api);
  const fav = npcFavorite(s, npc);
  api.raw(fav ? tn('bcc.mine', npc, { fav: shortName(s, fav) }) : tn('bcc.mineNone', npc), fav ? 'smile' : 'normal');
}
