/**
 * 恋人の場面（2026-12-06 本人案「メダルを優勝の鍵に」の 5 本目。決まりは core/lover.ts、台詞は data/lover.json）。
 * - 恋人になってほしいと切り出す：悩みの打ち明け → 答えを 3 つから → （今の恋人がいる人は電話で別れる／ヴィクターは写真立て）→ 返事。
 * - 恋人のトイレ・シャワー・個室の場面（各 1 パターン）、恋人の噂を聞いた人の冷やかし・嫉妬。
 */
import { zukanSee } from './zukan';
import { unlockCastBy } from './castUnlock';
import { G, type StoryLine } from './game';
import { fillNames, type NpcId } from '../data/characters';
import { lineText } from '../i18n/data';
import { t } from '../i18n/i18n';
import { log, shortName } from '../core/state';
import { CLOCK } from '../core/clock';
import {
  LOVER, answerOrder, answerWorry, canAskLover, formLover, loverPerson, loverReaction, markLoverEvent, markLoverReaction, acceptRivals, knownRival, worryHeard, worryReady, worrySolved,
  type LoverLine, type LoverPlace,
  loverOpen, loverRefusal, loverTold, notePromise, tellLove,
} from '../core/lover';
import { choose } from '../ui/dom';
import { peopleFx } from '../ui/peoplecard';
import { Sound } from '../audio/audio';

/** lover＝台詞に出す主人公の恋人（冷やかし・嫉妬・「ほかに恋人がいるのに」） */
function fill(npc: NpcId, text: string, lover?: NpcId): string {
  const s = G.state!;
  return fillNames(lineText(text)).replace(/\{short\}/g, shortName(s, npc)).replace(/\{you\}/g, shortName(s, 'hero')).replace(/\{lover\}/g, lover ? shortName(s, lover) : '');
}
/** 台詞を流す形に。s が voice（電話の相手の声）と narrator は地の文 */
function lines(npc: NpcId, ls: LoverLine[], lover?: NpcId): StoryLine[] {
  return ls.map((l) => ({ speaker: !l.s ? npc : l.s === 'voice' ? 'narrator' : l.s, text: fill(npc, l.t, lover), expr: l.e }));
}
const play = (npc: NpcId, ls: (LoverLine | undefined)[], lover?: NpcId) => G.ui.playStory(lines(npc, ls.filter(Boolean) as LoverLine[], lover));

/** 気持ちを伝える・返事を聞く。戻った会話の画面に残す最後の一言を返す（無ければ null）。解放のお知らせは、場面の邪魔をしないように終わってから出す */
export async function askLover(npc: NpcId): Promise<{ text: string; e: string } | null> {
  if (!G.state || !canAskLover(G.state, npc)) return null;
  // 誰かに告白した（返事や結果は問わない）：初回ロックの参加者の解放（core/castUnlock.ts、2026-12-16）
  try {
    const l = await askLoverScene(npc);
    return l && G.state ? { text: fill(npc, l.t), e: l.e ?? 'normal' } : null;
  } finally { unlockCastBy('confess'); }
}

async function askLoverScene(npc: NpcId): Promise<LoverLine | null> {
  const s = G.state;
  const P = loverPerson(npc);
  if (!s || !P) return null;
  const name = shortName(s, npc);
  // 初めて切り出す時は、主人公から気持ちを伝える
  if (!loverTold(s, npc)) await G.ui.playStory([{ speaker: 'hero', text: t(s.hero.gender === 'f' ? 'lv.say.f' : 'lv.say.m') }]);
  // ほかに恋人がいると知っている人は、先にそれをたずねる（1 回だけ。2027-01-01 本人「何人でも付き合える」）
  const rival = knownRival(s, npc);
  if (rival) {
    await play(npc, [P.taken], rival);
    const go = await choose<boolean>(name, t('lv.takenQ', { name, lover: shortName(s, rival) }), [
      { label: t(s.hero.gender === 'f' ? 'lv.takenYes.f' : 'lv.takenYes.m'), value: true, kind: 'primary' },
      { label: t('lv.takenNo'), value: false },
    ], { cancel: false, pauses: false });
    if (G.state !== s) return null;
    const said = go ? (s.hero.gender === 'f' ? 'lv.takenYes.f' : 'lv.takenYes.m') : 'lv.takenNo';
    await G.ui.playStory([{ speaker: 'hero', text: t(said) }]);
    if (!go) {
      await G.ui.playStory([{ speaker: 'narrator', text: t('lv.takenNarr', { name }) }]);
      return null;
    }
    acceptRivals(s, npc);
  }
  if (!loverOpen(s, npc)) {
    // 友好度 80 までは「まだ待って」（2026-12-24 本人）。その日はもう聞けない
    const ls = tellLove(s, npc) ? P.wait : [P.wait2];
    await play(npc, ls);
    await G.ui.playStory([{ speaker: 'narrator', text: t('lv.waitNarr', { name }) }]);
    G.save();
    return ls[ls.length - 1];
  }
  if (!worrySolved(s, npc)) {
    if (!worryReady(s, npc)) {
      await G.ui.playStory([{ speaker: 'narrator', text: t('lv.later', { name }) }]);
      return null;
    }
    // 二度目からは、同じ打ち明け話を繰り返さない
    await play(npc, P.again && worryHeard(s, npc) ? [P.again] : P.worry);
    const order = answerOrder(s, npc);
    const idx = await choose<number>(name, t('lv.q', { name }), order.map((i) => ({ label: fill(npc, P.answers[i]), value: i })), { cancel: order.find((i) => i !== 0) ?? 1, pauses: false });
    if (G.state !== s) return null;
    await G.ui.playStory([{ speaker: 'hero', text: fill(npc, P.answers[idx]) }]);
    if (!answerWorry(s, npc, idx)) {
      const w = idx === 2 ? P.wrong2 ?? P.wrong : P.wrong;
      await play(npc, [w]);
      G.save();
      return w;
    }
    await play(npc, [P.right]);
    // 外の恋人と先に別れていれば（例：レックスと付き合う時に電話で別れたココ、印 exPartner_<id>）、電話の場面はない
    if (P.partner && P.call && s.flags[`exPartner_${npc}`] === undefined) {
      // 今の恋人と電話で別れる。主人公は廊下で待つ（扉を少し開けると、電話の様子が見える）
      await play(npc, [P.phoneAsk]);
      await G.ui.playStory([{ speaker: 'narrator', text: t('lv.hall', { name }) }]);
      const peek = await choose<boolean>(t('lv.hallTitle'), t('lv.hallQ', { name }), [
        { label: t('lv.wait'), value: false, kind: 'primary' },
        { label: t('lv.peekBtn'), value: true },
      ], { cancel: false, pauses: false });
      if (G.state !== s) return null;
      if (peek) await G.ui.playStory([{ speaker: 'narrator', text: t('lv.peek') }, ...lines(npc, P.call)]);
      await G.ui.playStory([{ speaker: 'narrator', text: t('lv.waitDone') }]);
      s.phaseLeft = Math.max(5000, s.phaseLeft - LOVER.phoneMin * 1000 / CLOCK.minutesPerSecond);
      await play(npc, [peek ? P.afterPeek : P.after]);
    } else if (P.photo) await play(npc, P.photo);
    G.save();
  }
  await play(npc, [P.warn, P.ask]);
  const yes = await choose<boolean>(name, t('lv.askQ', { name }), [
    { label: t('lv.yesBtn'), value: true, kind: 'primary' },
    { label: t('lv.notYet'), value: false },
  ], { cancel: false, pauses: false });
  if (G.state !== s) return null;
  if (!yes || !formLover(s, npc)) {
    await G.ui.playStory([{ speaker: 'narrator', text: t('lv.notYetNarr', { name }) }]);
    G.save();
    return null;
  }
  Sound.se('confirm');
  zukanSee(`lover:${npc}`);
  await play(npc, [P.yes]);
  peopleFx(t('lv.formed'), [{ id: 'hero', state: 'self' }, { id: npc, state: 'success' }], 'companion');
  log(s, t('lv.log', { name: shortName(s, npc) }), 'deal');
  G.save();
  return P.yes;
}

/** 恋人の場面（トイレ・シャワー・個室。各 1 パターン） */
export async function playLoverEvent(place: LoverPlace, npc: NpcId): Promise<void> {
  const s = G.state;
  const E = loverPerson(npc)?.events[place];
  if (!s || !E) return;
  markLoverEvent(s, place, npc);
  zukanSee(`lover:${npc}:${place}`);
  await G.ui.playStory([{ speaker: 'narrator', text: fill(npc, E.intro) }, ...lines(npc, E.lines)]);
  if (G.state !== s) return;
  const rf = loverRefusal(npc, place);
  const pick = await choose<'a' | 'b' | 'c'>(shortName(s, npc), fill(npc, E.intro), [
    { label: fill(npc, E.a), value: 'a', kind: 'primary' },
    { label: fill(npc, E.b), value: 'b' },
    { label: fill(npc, rf.ask), value: 'c' },
  ], { cancel: 'b', pauses: false });
  if (G.state !== s) return;
  if (pick === 'c') {
    // 一線を越えようとすると断られる（見られてるかも・まだ早い・終わったらね。2026-12-09 本人）
    await G.ui.playStory([{ speaker: 'hero', text: fill(npc, rf.ask) }, ...lines(npc, [rf.re])]);
    if (rf.re.after) notePromise(s, npc);
    G.save();
    return;
  }
  await G.ui.playStory([{ speaker: 'hero', text: fill(npc, pick === 'a' ? E.a : E.b) }, ...lines(npc, [pick === 'a' ? E.aRe : E.bRe])]);
  G.save();
}

/** 恋人の噂を聞いた人の冷やかし・嫉妬（話しかけた時に 1 回）。流したら true */
export async function playLoverReaction(npc: NpcId): Promise<boolean> {
  const s = G.state;
  if (!s) return false;
  const r = loverReaction(s, npc);
  if (!r) return false;
  markLoverReaction(s, npc, r.lover);
  await play(npc, [r.line], r.lover);
  G.save();
  return true;
}
