/**
 * 情報の波紋が主人公に戻ってくる場面（2026-12-06 本人案「メダルを優勝の鍵に」の 4 本目。決まりは core/ripple.ts）。
 * 生活の時間に話した時（主人公から話しかけた時も、相手が話しに来た時も）、いつもの会話の前に 1 つだけ流す。
 * 競技中・作戦時間・2 人で話す時は呼ばない（ui/talk.ts の talkTo）。友好度は動かさない（見えない好感・信頼だけ）。
 */
import { G, type StoryLine } from './game';
import { fillNames, type NpcId } from '../data/characters';
import { lineText } from '../i18n/data';
import { t } from '../i18n/i18n';
import { shortName } from '../core/state';
import { answerRipple, applyOwner, finishRipple, ownerMood, RIPPLE, rippleDue, rippleLines } from '../core/ripple';
import type { RippleDue } from '../core/types';
import { choose, toast } from '../ui/dom';
import { Sound } from '../audio/audio';

/** 場面があれば流して true。無ければ false */
export async function playRipple(npc: NpcId): Promise<boolean> {
  const s = G.state;
  if (!s) return false;
  const due = rippleDue(s, npc);
  if (!due) return false;
  const L = rippleLines(npc);
  const other = due.other ? shortName(s, due.other) : '';
  const fill = (x: string) => fillNames(lineText(x)).replace(/\{other\}/g, other).replace(/\{you\}/g, shortName(s, 'hero')).replace(/\{n\}/g, String(RIPPLE.ownerPrice));
  const say = (l: [string, string] | undefined): StoryLine[] => (l ? [{ speaker: npc, text: fill(l[0]), expr: l[1] }] : []);
  const name = shortName(s, npc);
  // 流し始めたら、途中で閉じても同じ場面は 2 度流さない
  const first = finishRipple(s, due);
  const back = async (d: RippleDue) => {
    const pick = await choose<'sorry' | 'defy'>(name, t(`rp.q.${d.k}`, { name, other }), [
      { label: t('rp.sorry'), value: 'sorry', kind: 'primary' },
      { label: t('rp.defy'), value: 'defy' },
    ], { cancel: 'sorry', pauses: false });
    if (G.state !== s) return;
    answerRipple(s, d, pick);
    await G.ui.playStory(say(L[pick]));
  };
  switch (due.k) {
    case 'resale':
      await G.ui.playStory([...say(L.resale), ...(first ? [{ speaker: 'narrator', text: t('rp.resaleThink', { name: other }) } as StoryLine] : [])]);
      if (first && due.other && s.actors[due.other]?.alive) toast(t('rp.resaleToast', { name: other }), 'info', 2800);
      break;
    case 'blab':
      await G.ui.playStory(say(due.only ? L.blabOnly : L.blab));
      await back(due);
      break;
    case 'leak':
      await G.ui.playStory(say(L.leak));
      await back(due);
      break;
    case 'owner': {
      applyOwner(s, due);
      await G.ui.playStory(say(L.owner));
      if (G.state !== s) return true;
      if (ownerMood(npc) === 'deal') {
        const n = RIPPLE.ownerPrice;
        const pay = await choose<'pay' | 'refuse'>(name, t('rp.q.deal', { name, n }), [
          { label: t('rp.pay', { n }), value: 'pay', kind: 'primary', disabled: s.actors.hero.pieces < n, hint: s.actors.hero.pieces < n ? t('talk.notEnough') : undefined },
          { label: t('rp.refuse'), value: 'refuse' },
        ], { cancel: 'refuse', pauses: false });
        if (G.state !== s) return true;
        answerRipple(s, due, pay);
        if (pay === 'pay') Sound.se('coins');
        await G.ui.playStory(say(pay === 'pay' ? L.ownerPay : L.ownerRefuse));
      } else await back(due);
      break;
    }
    case 'switch':
      // 日が替わってから言う時は「昨日」の話になる
      await G.ui.playStory(say(due.drift ? L.drift : L.switch).map((x) => (due.d < s.day ? { ...x, text: x.text.replace(/今日/g, '昨日') } : x)));
      break;
  }
  G.save();
  return true;
}
