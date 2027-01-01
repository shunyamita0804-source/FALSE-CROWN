/**
 * 会話イベントの流れ（決まりは core/talkEvents.ts、台詞は data/talk_events.json）。
 * - 話しかけた時（ui/talk.ts の talkTo の始め）に、頼まれごとの場面か、その日の会話イベントを一度だけ流す
 * - その日の会話イベントがある人は、自分から主人公に近づいてくる（npc/brain.ts の近づく決まり）
 * 場面の間は画面の層が時計を止める（playStory・choose）。
 */
import { zukanSee } from './zukan';
import { G } from './game';
import { fillLine, toStory } from './life';
import { choose, toast } from '../ui/dom';
import { notify } from '../core/bonds';
import { log, shortName } from '../core/state';
import { t } from '../i18n/i18n';
import { TALK_EVENTS, applyTalk, dayWord, choicesOf, currentTalk, doErrand, errandFor, evLines, fillTalk, prisonBackHit, rumorHit, type TalkResult } from '../core/talkEvents';
import type { NpcId } from '../data/characters';
import { playBirthdayAsk } from './birthday';

let busy = false;
/** 切り出しの表情 */
const OPEN_FACE: Record<string, string> = { spec_beg: 'ev_medal', rumor_reached: 'anger', spec_prisonBack: 'sad', spec_lowest: 'sad', spec_triangle: 'wary', spec_alone: 'think', job_neet2: 'wary', job_host: 'smirk', job_actor: 'smirk', job_exec: 'think', job_elite: 'think' };
export const talkEventBusy = (): boolean => busy;

/** その人との会話の始めに、頼まれごとか会話イベントを流す（流したら true） */
export async function playTalkEvent(npc: NpcId): Promise<boolean> {
  const s = G.state;
  if (!s || busy) return false;
  busy = true;
  try {
    const e = errandFor(s, npc);
    if (e) {
      const r = doErrand(s, e);
      await G.ui.playStory(toStory(r.lines));
      tell(r, npc);
      G.save();
      return true;
    }
    // 二人きりの夜（部屋に二人だけの時）が先。無ければその日の出来事
    const p = currentTalk(s, npc);
    if (!p) return false;
    if (p.id === 'birthday') { await playBirthdayAsk(npc, p); return true; }
    const ev = TALK_EVENTS[p.id];
    if (p.id === 'rumor_reached') rumorHit(s, p);
    if (p.id === 'spec_prisonBack') prisonBackHit(s, p);
    const open = evLines(p.id, npc, 'open').map((t) => ({ s: npc, t: fillTalk(s, t, p), e: OPEN_FACE[p.id] ?? 'normal' }));
    await G.ui.playStory(toStory(open));
    zukanSee(`talk:${p.id}:${npc}`);
    const cs = choicesOf(s, p);
    const pick = await choose<string>(shortName(s, npc), fillLine(fillTalk(s, ev.q, p)), cs.map((c, i) => ({ label: fillLine(fillTalk(s, c.label, p)), value: c.id, kind: i === 0 ? 'primary' as const : 'secondary' as const })), { cancel: ([...cs].reverse().find((c) => !c.cond) ?? cs[cs.length - 1]).id });
    const r = applyTalk(s, p, pick);
    if (r.lines.length) await G.ui.playStory(toStory(r.lines));
    tell(r, npc);
    G.save();
    return true;
  } finally {
    busy = false;
  }
}

/** 残ったものを知らせる（約束・敵視・探った結果） */
function tell(r: TalkResult, npc: NpcId): void {
  const s = G.state!;
  for (const n of r.notes) {
    if (n.startsWith('pledge:')) {
      const who = n.slice(7) as NpcId;
      const text = dayWord(s, `${shortName(s, who)}と、明日の競技で組む約束をした（手帳に記録）`);
      toast(text, 'good', 3000);
      notify(s, { kind: 'report', title: '約束', text, from: who, people: [who] });
    } else if (n.startsWith('unlover:')) {
      const text = t('lv.broke', { name: shortName(s, n.slice(8) as NpcId) });
      toast(text, 'info', 3000);
      log(s, text, 'deal');
    } else if (n === 'foes') {
      toast('あなたを敵視している人を、手帳に記録した', 'info', 3000);
    } else if (n.startsWith('lend:')) {
      const who = n.slice(5) as NpcId;
      const text = `${shortName(s, who)}にメダルを1枚貸した（手帳に記録）`;
      toast(text, 'info', 3000);
      notify(s, { kind: 'report', title: '貸し', text, from: who, people: [who] });
    } else if (n.startsWith('repaid:')) {
      toast(`${shortName(s, n.slice(7) as NpcId)}が、貸したメダルを返した`, 'good', 2800);
    } else if (n === 'probeOk') {
      toast(`${shortName(s, npc)}の話を、手帳に記録した`, 'info', 2600);
    }
  }
}
