/**
 * 終盤（残り4人以下）に、同じ棟に残った人と話す場面（2026-12-28）。いつ・何を話すかは core/lateTalks.ts、台詞は data/late_talks.json、選ぶ文は locales の late_nights.json（lt.*）。
 * - playLateTalk：話しかけた時（ui/talk.ts。話し終えたら、いつもの会話の画面が続く）と、相手から来た時（called＝呼びかけから始め、話し終えたら終わる）
 */
import { G, type StoryLine } from './game';
import { callout, closeApproach } from './approachChat';
import { observeAttitude } from '../npc/social';
import { lifeFriend } from '../core/life';
import { LATE_ASKS, LATE_TALK, fillLate, lateTalkDue, lateTopic, noteLateTalk, type AskKey, type LateBox, type LateTalk } from '../core/lateTalks';
import { shortName } from '../core/state';
import type { NpcId } from '../data/characters';
import type { GameState } from '../core/types';
import { t } from '../i18n/i18n';
import { choose } from '../ui/dom';

const story = (s: GameState, p: LateTalk, [boxes, expr]: LateBox): StoryLine[] =>
  boxes.map((b) => ({ speaker: b.startsWith('（') ? 'narrator' : p.npc, text: fillLate(s, p.npc, b, p.vars), expr }));

/** 話す事があれば話して true */
export async function playLateTalk(npc: NpcId, called: boolean): Promise<boolean> {
  const s = G.state;
  const p = s && lateTalkDue(s, npc);
  const topic = p && lateTopic(npc, p.key);
  if (!s || !p || !topic) return false;
  const was = G.heroBusy;
  G.heroBusy = true;
  try {
    const open = story(s, p, topic.lines);
    await G.ui.playStory([...(called ? [callout(s, npc)] : []), ...open]);
    if (G.state !== s) return true;
    if (topic.replies) {
      const n = LATE_ASKS[p.key as AskKey];
      const a = await choose<number>(shortName(s, npc), open.filter((l) => l.speaker === npc).at(-1)?.text ?? '',
        Array.from({ length: n }, (_, i) => ({ label: t(`lt.${p.key}.${i + 1}`), value: i, kind: i === 0 ? 'primary' as const : 'secondary' as const })), { cancel: n - 1 });
      if (G.state !== s) return true;
      await G.ui.playStory(story(s, p, topic.replies[a]));
      if (G.state !== s) return true;
    }
    noteLateTalk(s, p);
    if (p.key !== 'cold') {
      lifeFriend(s, npc, LATE_TALK.friend, `lateTalk:${npc}:${p.key}`);
      observeAttitude(s, npc, 2);
    }
    if (called) closeApproach(s, npc);
    G.save();
    return true;
  } finally { G.heroBusy = was; }
}
