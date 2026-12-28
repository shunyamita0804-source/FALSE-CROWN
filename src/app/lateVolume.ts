/**
 * 終盤を濃くする場面の流れ（2026-12-28、docs/late_volume.md）。決まりは core/lateVolume.ts、台詞は data/reunion.json、地の文は locales の late_volume.json。
 * 始まる時刻と場所は、ほかの終盤の場面と同じ仕組み（core/lateNights.ts の LATE_WINDOW と app/lateNights.ts の play）から呼ばれる。
 */
import { G, type StoryLine } from './game';
import { withCg } from './sceneCg';
import { Sound } from '../audio/audio';
import { notify } from '../core/bonds';
import { itemName } from '../core/life';
import { finishEve, latePerson } from '../core/lifeLate';
import { fillLine } from './life';
import {
  LATE_VOL, answerCrown, answerRecall, askCrown, dealMind, dealMorning, donePraise, duoGuess, duoHide, duoPraise, duoScore, finalRival, finishDuo, finishReunion,
  isClosePal, recallList, reunionPlan, sealDeal, settleDeal, trustedGone, volSay,
  type CrownAsk, type CrownTrust, type DealOpen, type DuoTurn, type RecallReply,
} from '../core/lateVolume';
import { MATCH_CALL } from '../core/matchCall';
import { placeAt, sideOf, tell, type Moment } from '../core/moments';
import { engineOf } from '../core/runner';
import { shortName } from '../core/state';
import type { GameState } from '../core/types';
import type { CharId, NpcId } from '../data/characters';
import { t } from '../i18n/i18n';
import { bgUrl } from '../ui/art';
import { choose } from '../ui/dom';
import { dealPapers, pickPaper, playDuo, playReunion, recallBack, reunionBack } from '../ui/latevolume';

const nar = (key: string, v: Record<string, string | number> = {}): StoryLine => ({ speaker: 'narrator', text: t(`lvl.${key}`, v) });
const says = (who: CharId, lines: string[], expr = 'normal'): StoryLine[] => lines.map((text) => ({ speaker: who, text, expr }));
const me = (text: string, expr = 'normal'): StoryLine => ({ speaker: 'hero', text, expr });
/** 思い出の一言の顔：味方＝笑顔、敵＝にやり、一位＝考える */
const FACE: Record<Moment['kind'], string> = { '+': 'smile', '-': 'smirk', '1': 'think' };

// ---------------- 振り返り ----------------

export async function recallScene(s: GameState, npc: NpcId): Promise<void> {
  const x = shortName(s, npc), list = recallList(s, npc);
  if (!list.length) return;
  const back = recallBack();
  try {
    await G.ui.playStory([nar('recall.open', { x }), ...says(npc, volSay(s, npc, isClosePal(s, npc) ? 'openC' : 'open'), 'normal')]);
    const used: Record<RecallReply, number> = { th: 0, re: 0, jo: 0 };
    for (const m of list) {
      const side = sideOf(s, m.day, 'hero', npc);
      back.show({
        game: m.m, name: engineOf(m.m).name, day: m.day, side: side?.ally ? (side.foe ? 'both' : 'ally') : 'foe',
        rows: [{ id: 'hero', name: shortName(s, 'hero'), place: placeAt(s, m.day, 'hero') }, { id: npc, name: x, place: placeAt(s, m.day, npc) }],
      });
      Sound.se('page', { volume: 0.6 });
      await G.ui.playStory(says(npc, volSay(s, npc, m.m + m.kind), FACE[m.kind]));
      const base = m.kind === '1' ? 'r.1' : `r.${m.m}${m.kind}`;
      const a = await choose<RecallReply>(t('lvl.recall.title', { m: MATCH_CALL[m.m] ?? engineOf(m.m).name }), t('lvl.recall.text', { x }), (['th', 're', 'jo'] as const).map((v) => ({ label: t(`lvl.${base}.${v}`, { x }), value: v })), { cls: 'lvl-pick' });
      const again = used[a]++;
      // 同じ返し方の2回目からは、台詞をくり返さず、様子で受ける
      await G.ui.playStory([me(t(`lvl.${base}.${a}`, { x }), a === 'jo' ? 'smile' : 'normal'), ...(again ? [nar(`recall.again.${a}${again}`, { x })] : says(npc, volSay(s, npc, a), 'smile'))]);
      answerRecall(s, npc, m, a);
    }
    back.show(null);
    await G.ui.playStory([...says(npc, volSay(s, npc, 'end'), 'smile'), nar('recall.end')]);
  } finally { back.close(); }
}

// ---------------- 二人の勝負 ----------------

export async function duoScene(s: GameState, npc: NpcId): Promise<void> {
  const x = shortName(s, npc);
  await withCg('recall_table', async () => {
    await G.ui.playStory([nar('duo.open', { x }), ...says(npc, volSay(s, npc, 'dIn'), 'smirk'), nar('duo.rule'), nar('duo.rule2')]);
    const turns: DuoTurn[] = [];
    // 回の合間に、まだ話していない競技の思い出を1つずつ（2回に1回）
    const talk = recallList(s, npc, 2);
    await playDuo({
      rival: { id: npc, name: x }, turns: LATE_VOL.duoRounds,
      heroHides: (no) => no % 2 === 1,
      hide: () => { const h = duoHide(s, npc, turns); return { ...h, // 同じ言い回しをくり返さない：2回目からは、場所だけを短く言う
          line: turns.length < 2 ? volSay(s, npc, 'card', { p: t(`lvl.duo.p${h.claim}`) }).join('') : t(turns.length < 4 ? 'lvl.duo.short1' : 'lvl.duo.short2', { p: t(`lvl.duo.p${h.claim}`) }) }; },
      guess: (claim) => duoGuess(s, npc, claim, turns),
      done: (_no, r) => { turns.push(r); return { hero: duoScore(turns, 'hero'), rival: duoScore(turns, npc) }; },
      between: async (no) => {
        const m = no % 2 === 0 ? talk.shift() : undefined;
        if (!m) return;
        tell(s, npc, m.m);
        await G.ui.playStory([nar('duo.between', { x }), ...says(npc, volSay(s, npc, m.m + m.kind), FACE[m.kind])]);
      },
    });
    const r = finishDuo(s, npc, turns);
    await G.ui.playStory([...(r === 'draw' ? [nar('duo.draw')] : says(npc, volSay(s, npc, r === 'npc' ? 'dWin' : 'dLose'), r === 'npc' ? 'smile' : 'surprise')), nar('duo.end')]);
  });
}

/** 翌朝、番組のあと：負けた方が、カメラの前で相手をほめる */
export async function praiseScene(s: GameState): Promise<void> {
  const p = duoPraise(s);
  donePraise(s);
  if (!p) return;
  const x = shortName(s, p.npc);
  await withCg('final_seats', () => G.ui.playStory([
    ...(p.r !== 'hero' ? [nar('praise.hero'), me(t('lvl.praise.heroSay', { x }), 'think')] : []),
    ...(p.r !== 'npc' ? [nar('praise.x', { x }), ...says(p.npc, volSay(s, p.npc, 'prz'), 'smile')] : []),
    nar('praise.end'),
  ]));
}

// ---------------- 決勝前夜：明日の会場に2人で立つ ----------------

export async function crownScene(s: GameState, npc: NpcId): Promise<void> {
  const x = shortName(s, npc), eve = latePerson(npc)?.eve;
  await withCg('crown_hall', () => G.ui.playStory([nar('crown.walk1'), nar('crown.walk2'), nar('crown.walk3', { x })]));
  if (G.state !== s) return;
  const url = bgUrl('tut_bg_fin');
  const hide = url ? G.ui.showCg(url) : null;
  try {
    Sound.se('doorOpen', { volume: 0.5 });
    const close = isClosePal(s, npc);
    await G.ui.playStory([nar('crown.arena1'), nar('crown.arena2'), ...(eve ? says(npc, [fillLine(close ? eve.hi : eve.lo)], close ? 'smile' : 'normal') : []), nar('crown.rule', { x })]);
    const q = await choose<CrownAsk>(t('lvl.crown.askTitle'), t('lvl.crown.askText', { x }), (['fear', 'lie', 'me'] as const).map((v) => ({ label: t(`lvl.crown.ask.${v}`), value: v })));
    const key = askCrown(s, npc, q);
    await G.ui.playStory([me(t(`lvl.crown.ask.${q}`)), ...says(npc, volSay(s, npc, key), key === 'meH' ? 'smile' : 'sad'), ...says(npc, volSay(s, npc, 'ask'), 'normal')]);
    const g = trustedGone(s), gName = g ? shortName(s, g) : '';
    const a = await choose<CrownTrust>(t('lvl.crown.ansTitle'), t('lvl.crown.ansText'), [
      { label: t('lvl.crown.ans.you', { x }), value: 'you' as const },
      ...(g ? [{ label: t('lvl.crown.ans.gone', { g: gName }), value: 'gone' as const }] : []),
      { label: t('lvl.crown.ans.none'), value: 'none' as const },
    ]);
    await G.ui.playStory([me(t(`lvl.crown.say.${a}`, { x, g: gName }), 'resolve'), ...says(npc, volSay(s, npc, answerCrown(s, npc, a)), a === 'you' ? 'surprise' : a === 'none' ? 'sad' : 'smile')]);
    // まだ話していない勝負が残っていれば、いちばん最近の1つだけ
    const m = recallList(s, npc, 9).pop();
    if (m) { tell(s, npc, m.m); await G.ui.playStory([nar('crown.moment', { x }), ...says(npc, volSay(s, npc, m.m + m.kind), FACE[m.kind])]); }
    const pick = await choose<'shake' | 'rival'>(t('late.eveTitle'), t('late.eveText', { name: x }), [
      { label: t('late.eveShake'), value: 'shake', kind: 'primary' },
      { label: t('late.eveRival'), value: 'rival' },
    ], { cancel: 'shake' });
    finishEve(s, npc, pick);
    await G.ui.playStory([...(eve ? says(npc, [fillLine(pick === 'shake' ? eve.shake : eve.rival)], pick === 'shake' ? 'smile' : 'smirk') : []), nar('crown.end')]);
  } finally { hide?.(); }
}

// ---------------- 決勝の朝の再会 ----------------

export async function reunionScene(s: GameState): Promise<void> {
  const p = reunionPlan(s);
  if (!p || !p.talks.length) return;
  const r = shortName(s, p.rival);
  await G.ui.playStory([nar('re.open')]);
  const all = p.talks.map((x) => ({ id: x.npc, name: shortName(s, x.npc) }));
  await playReunion(all);
  if (G.state !== s) return;
  const back = reunionBack(all);
  try {
    await G.ui.playStory([nar('re.count', { n: p.talks.length, x: r }), { speaker: 'host_observer', text: t('lvl.re.obs') }]);
    for (const x of p.talks) {
      const forHero = x.side === 'hero';
      back.cheer({ who: x.npc, id: x.side, text: forHero ? t('lvl.re.forHero') : t('lvl.re.forRival', { x: r }) });
      await G.ui.playStory(says(x.npc, x.lines, 'smile').map((l, i) => (x.moment && i < 2 ? { ...l, expr: FACE[x.moment.kind] } : l)));
    }
    back.cheer(null);
    await G.ui.playStory([nar('re.toRival', { x: r }), ...p.toRival.flatMap((x) => says(x.npc, x.lines, 'smile')), me(t('lvl.re.hero'), 'resolve'), nar('re.end')]);
    finishReunion(s, p);
  } finally { back.close(); }
}
/** 決勝の朝の再会を見ないまま集合になる時（別の部屋で過ごした・時間を進めた）：集合の前に必ず流す */
export async function reunionClose(): Promise<void> {
  const s = G.state!;
  if (s.flags.reunion || !finalRival(s)) return;
  G.heroBusy = true;
  try { await reunionScene(s); G.save(); } finally { G.heroBusy = false; }
}

// ---------------- 看守の取引 ----------------

type Sheet = Parameters<typeof dealPapers>[0][number]['paper'];
/** 卓の上に2人の紙（封筒）を出したまま、地の文を流す */
async function withPapers(x: string, mine: Sheet, his: Sheet, lines: StoryLine[]): Promise<void> {
  const off = dealPapers([{ name: t('lvl.deal.mySide'), paper: mine }, { name: x, paper: his }]);
  try { await G.ui.playStory(lines); } finally { off(); }
}
export async function dealScene(s: GameState, npc: NpcId): Promise<void> {
  const x = shortName(s, npc);
  await withCg('guard_deal', async () => {
    Sound.se('locked', { volume: 0.4 });
    await G.ui.playStory([nar('deal.open'), nar('deal.rule'), nar('deal.rule2')]);
    const open = await choose<DealOpen>(t('lvl.deal.talkTitle'), t('lvl.deal.talkText', { x }), (['promise', 'ask', 'quiet'] as const).map((v) => ({ label: t(`lvl.deal.${v}`), value: v })));
    const mind = dealMind(s, npc, open);
    await G.ui.playStory([open === 'quiet' ? nar('deal.quietSay', { x }) : me(t(`lvl.deal.${open}Say`)), ...(mind.says ? says(npc, volSay(s, npc, mind.says), mind.says === 'say' ? 'normal' : 'think') : [])]);
    const write = await pickPaper({
      title: t('lvl.deal.pickTitle'), text: t('lvl.deal.pickText', { x }),
      blank: { label: t('lvl.deal.blank'), hint: t('lvl.deal.blankHint') }, write: { label: t('lvl.deal.write'), hint: t('lvl.deal.writeHint') },
    });
    sealDeal(s, npc, open, write, mind);
    Sound.se('page');
    await withPapers(x, 'env_sealed', 'env_sealed', [nar('deal.sealed')]);
  });
}
export async function dealMorningScene(): Promise<void> {
  const s = G.state!, d = dealMorning(s);
  if (!d) return;
  const x = shortName(s, d.npc);
  await withCg('guard_deal', async () => {
    const item = settleDeal(s, d);
    Sound.se('page');
    await withPapers(x, 'env_open', 'env_open', [nar('deal.morning')]);
    Sound.se('page');
    const sheet = (wrote: boolean) => (wrote ? 'paper_written' as const : 'paper_blank' as const);
    await withPapers(x, sheet(d.end === 'mine' || d.end === 'all'), sheet(d.end === 'his' || d.end === 'all'), [nar(`deal.${d.end}`, { x }), ...(item ? [nar('deal.item', { item: itemName(item) })] : [])]);
    await G.ui.playStory([...says(d.npc, volSay(s, d.npc, d.end), d.end === 'both' ? 'smile' : 'sad'), ...(d.end === 'both' ? [] : [nar('deal.rumor')])]);
    if (item) notify(s, { kind: 'gift', title: itemName(item), text: t('lvl.deal.item', { item: itemName(item) }), people: [] });
  });
  G.save();
}

/** 日ごとの山場の一言（DAY8〜10 の朝） */
export async function flowMorning(): Promise<void> {
  const s = G.state!;
  if (s.day < 8 || s.day > 10 || !s.actors.hero.alive) return;
  await G.ui.playStory([nar(`flow.${s.day}`)]);
}
