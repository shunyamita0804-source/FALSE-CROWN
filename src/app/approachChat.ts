/**
 * NPC から話しかけてくる「ちょっといい？」の雑談の場面（決まりと話題選びは core/approachChat.ts、台詞は data/approach_talk.json）。
 * - 相手から来た時：呼びかけ → 話題 → 返事を選ぶ → ひとこと返ってきて終わる（会話の画面は開かない。続けたければこちらから話しかける）
 * - こちらから「雑談」を選んだ時（ui/talk.ts）も、同じ話題の中から 1 つを話す（今ある会話のボリュームを増やす。2026-12-05 本人）
 * 返事は友好度を少し動かす（話題ごとに 1 回だけ）。主人公が当事者の噂（「何してたの？」）は、答え方で相手の見方も少し動く。
 */
import { G, type StoryLine } from './game';
import { choose } from '../ui/dom';
import { CHAT_DATA, fillChat, noteTalkClosed, pickTopic, reactOf, replyLabel, type ChatPick, type LineT, type Reply } from '../core/approachChat';
import { addFriend } from '../core/friendship';
import { adjustRel, shortName, allied, pledged } from '../core/state';
import { makePledge } from '../core/aftermath';
import { observeAttitude } from '../npc/social';
import { closeLine } from '../npc/closegreet';
import { say } from '../npc/lines';
import { voiceClip } from '../audio/voice';
import { getLang } from '../i18n/i18n';
import { CONFIG } from '../data/config';
import type { NpcId } from '../data/characters';
import type { GameState } from '../core/types';

const toLines = (npc: NpcId, ls: LineT[], vars: Record<string, string>): StoryLine[] =>
  ls.map(([text, expr]) => ({ speaker: text.startsWith('（') ? 'narrator' : npc, text: fillChat(text, vars), expr: expr || 'normal' }));

/** 呼びかけの一言（仲良し段の言い方 → 録音済みの呼びかけ → 台詞の表） */
function callout(s: GameState, npc: NpcId): StoryLine {
  const cc = closeLine(s, npc, 'callout');
  if (cc) return { speaker: npc, text: cc.text, expr: 'smile' };
  const clip = getLang() === 'ja' ? voiceClip(npc, 'callout') : null;
  if (clip) return { speaker: npc, text: clip.text, voice: { url: clip.url, gain: clip.gain }, expr: 'normal' };
  return { speaker: npc, text: say(s, npc, 'callout'), expr: 'normal' };
}

/** 返事を選んだ結果を当てる（友好度は話題ごとに 1 回。噂の問いは相手の見方も動く） */
function applyReply(s: GameState, pick: ChatPick, r: Reply): void {
  const npc = pick.npc;
  if (r.f) addFriend(s, 'hero', npc, r.f, `achat:${pick.key.startsWith('d:') ? `${pick.key}:${s.day}` : pick.key}`);
  observeAttitude(s, npc, r.f > 0 ? 2 : r.f < 0 ? -2 : 0);
  // 初対面の声かけで最初の返事（「組もう」）を選ぶと、次の競技で組む約束になる（アレン・ユリア）
  if (pick.topic.kind === 'meet' && pick.topic.replies.indexOf(r) === 0 && !pledged(s, 'hero', npc)) makePledge(s, 'hero', npc, '相棒として組む（初対面の約束）');
  const other = pick.data?.other;
  if (pick.topic.kind === 'probe' && other) {
    // 作戦の話と言えば、相手と組んでいると見る（本当に組んでいなくても、そう受け取る）。内緒は疑り深い人ほど気にする
    if (r.id === 'q_plan') adjustRel(s, npc, other, { wary: allied(s, npc, other) ? 0 : 2 });
    if (r.id === 'q_secret') adjustRel(s, npc, 'hero', { wary: 2 });
  }
}

/** 話題を 1 つ話す。called＝相手から話しかけてきた（呼びかけから始める）。話せる話題が無ければ false */
export async function playChatTopic(npc: NpcId, called: boolean, pick?: ChatPick | null): Promise<boolean> {
  const s = G.state;
  if (!s) return false;
  const p = pick ?? pickTopic(s, npc);
  if (!p) return false;
  const open = toLines(npc, p.topic.lines, p.vars);
  if (p.extra) open.push(...toLines(npc, [p.extra], p.vars));
  await G.ui.playStory([...(called ? [callout(s, npc)] : []), ...open]);
  if (G.state !== s) return true;
  const rs = p.topic.replies;
  if (rs.length) {
    const r = await choose<Reply>(shortName(s, npc), fillChat(p.topic.lines[p.topic.lines.length - 1][0], p.vars), rs.map((x, i) => ({ label: fillChat(replyLabel(x), p.vars), value: x, kind: i === 0 ? 'primary' as const : 'secondary' as const })), { cancel: rs[rs.length - 1] });
    applyReply(s, p, r);
    const react = reactOf(s, r);
    if (react.length) await G.ui.playStory(toLines(npc, react, p.vars));
  }
  G.save();
  return true;
}

/** 相手から話しかけてきた雑談（会話の画面は開かない）。済んだら少し間をおいて次の人が来る */
export async function playApproachChat(npc: NpcId): Promise<boolean> {
  const s = G.state;
  if (!s) return false;
  const a = s.actors[npc];
  const was = G.heroBusy;
  G.heroBusy = true;
  try {
    const ok = await playChatTopic(npc, true);
    if (G.state === s) {
      a.busyUntil = s.simTime + 3000;
      a.talkCd.hero = s.simTime + CONFIG.npc.approachHeroCooldown;
      s.flags[`heroTalk:${s.day}:${npc}`] = true;
      s.flags[`heroMet_${npc}`] = true;
      noteTalkClosed(s);
    }
    return ok;
  } finally { G.heroBusy = was; }
}

/** 点検用：その人の話題の数 */
export const chatTopicCount = (npc: NpcId): number => CHAT_DATA.npcs[npc]?.topics.length ?? 0;
