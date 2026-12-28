/**
 * 結末の画面（2026-12-23。台本は 12-22 本人 OK）。
 * 流れ：授賞（優勝）／帰りの車とニュース（負け）→ 館を出る朝（優勝だけ）→「五年後」→ 主人公の未来（職業ごと）→ 相方の場面 → 題字。
 * - 絵は先に 1 枚だけ見せてから台詞を出す（手に持つ物が台詞の枠に隠れるため）。絵は上寄せ（スマホの横長では上下が切れる）。
 * - 押すと次へ。「スキップ」は今の場面だけを飛ばし、題字は必ず出す。
 * - 種類と相方の決め方は core/ending.ts、台詞は data/ending_hero.json・data/ending_mates.json。
 */
import { G, type StoryLine } from '../app/game';
import { assetUrl } from '../assets/registry';
import { announceClip } from '../audio/announce';
import { Sound, type BgmId } from '../audio/audio';
import { daysLeft, END_HERO, END_MATES, endingFacts, jobScenes, lineOk, mateScene, planFromId, TRUE_IDS, type EndLine, type EndingPlan, type HeroScene } from '../core/ending';
import { shortName } from '../core/state';
import { countJa, gatePeople, loverPromised, promiseCount, TRUE_END, trueFacts, trueStep, type TrueText } from '../core/trueEnding';
import type { GameState } from '../core/types';
import { fillNames, type NpcId } from '../data/characters';
import { lineText } from '../i18n/data';
import { bgUrl, face, portraitUrl } from './art';
import { button, clear, closeLayer, fade, h, openLayer, preloadScene } from './dom';
import './ending.css';

/** 画面の決まり文句（台本の外の言葉） */
const T = {
  years: '五年後', happy: 'ハッピーエンド', bitter: 'ビターエンド', bad: 'バッドエンド', label: 'ENDING',
  live: '速報', news: 'FALSE CROWN　優勝は {name}', toTitle: 'タイトルへ',
} as const;

const ui = (name: string): string => assetUrl(`ui/end/${name}`) ?? '';

/** 押すか、時間が来るまで待つ（最初の少しの間は押しても進めない） */
type Waiter = (ms: number, min?: number) => Promise<void>;

/** 結末の舞台。storyEnding と、優勝の夜（オブザーバーの部屋）が使う */
function openStage(s: GameState, plan: EndingPlan, extraFacts: Iterable<string> = [], vars: Record<string, string> = {}) {
  const facts = new Set([...endingFacts(s, plan), ...extraFacts]);
  const job = jobScenes(s);
  const g = s.hero.gender;
  const fill = (ja: string): string => Object.entries({ player: s.hero.name, feat: lineText(job.feat), W: plan.winner === 'hero' ? s.hero.name : shortName(s, plan.winner), rest: String(daysLeft(s)), ...vars })
    .reduce((x, [k, v]) => x.split(`{${k}}`).join(v), fillNames(lineText(ja)));
  const textOf = (l: EndLine): string => fill(g === 'f' && l.f ? l.f : l.t ?? '');
  const picOf = (sc: { cg?: string; bg?: string }): string => (sc.cg ?? sc.bg ?? '').replace('{g}', g);

  // ---- 舞台（一番下に置いたままの画面。台詞の窓はこの上に重なる） ----
  const pic = h('div', { class: 'end-pic' });
  const shade = h('div', { class: 'end-shade' });
  const front = h('div', { class: 'end-front' });
  let tap: (() => void) | null = null;
  const stage = h('div', { class: 'overlay solid end-stage', onclick: () => tap?.() }, pic, shade, front);
  const wait: Waiter = (ms, min = 350) => new Promise((resolve) => {
    const t0 = performance.now();
    const end = () => { clearTimeout(timer); tap = null; resolve(); };
    const timer = window.setTimeout(end, ms);
    tap = () => { if (performance.now() - t0 >= min) end(); };
  });
  const setPic = (name: string) => {
    const url = bgUrl(name);
    clear(pic);
    pic.classList.remove('dim');
    // 真ちゅうの板の絵（end_k4）は、板に 2 人の名前を彫って見せる
    const plate = name === 'end_k4' && plan.mate ? h('div', { class: 'end-plate' }, h('p', null, h('b', null, s.hero.name), h('b', null, shortName(s, plan.mate.npc)))) : null;
    if (url) pic.append(h('div', { class: 'end-img slow', style: `background-image:url("${url}")` }, plate));
  };
  const cut = async (name: string, ms = 500) => { await fade(true, ms, ''); clear(front); setPic(name); await fade(false, ms); };

  // ---- 部品 ----
  const st = { skipped: false };
  const say = (lines: StoryLine[], bust: boolean) => G.ui.playStory(lines, { over: true, cg: !bust, plainHk: true, onSkip: () => { st.skipped = true; } });
  const speaker = (l: EndLine): string => (l.s === 'mate' ? plan.mate!.npc : l.s!);
  const toStory = (l: EndLine & { v?: string }): StoryLine => ({ speaker: speaker(l), text: textOf(l), expr: l.e, voice: l.v ? announceClip(l.v) ?? undefined : undefined });

  /** スマホのやり取り：押すたびに 1 つずつ増える。最後まで見たら下へしまう */
  const phone = async (items: EndLine[], who = plan.mate!.npc) => {
    const list = h('div', { class: 'end-chat' });
    const box = h('div', { class: 'end-phone', style: `--frame:url("${ui('phone')}")` },
      h('div', { class: 'end-phone-head' }, face(who), h('b', null, shortName(s, who))), list, h('div', { class: 'end-tap' }, '▼'));
    const skip = h('div', { class: 'dlg-skip' }, button('スキップ', () => { st.skipped = true; tap?.(); }, { small: true, kind: 'ghost' }));
    clear(front);
    front.append(box, skip);
    shade.classList.add('on');
    await wait(450, 0);
    for (const l of items) {
      if (st.skipped) break;
      const note = l.s === 'notice';
      const cls = note ? 'note' : l.s === 'hero' ? 'me' : 'you';
      const frame = ui(note ? 'notice' : cls === 'me' ? 'bubble_me' : 'bubble_you');
      const el = h('div', { class: `end-bub ${cls}`, style: `${note ? 'background-image' : 'border-image-source'}:url("${frame}")` }, note ? h('i', null, '¥') : null, h('span', null, textOf(l)));
      list.append(el);
      Sound.se(cls === 'me' ? 'tick' : 'notice');
      requestAnimationFrame(() => el.classList.add('in'));
      list.scrollTo({ top: list.scrollHeight, behavior: 'smooth' });
      await wait(60_000, 250);
    }
    box.classList.add('out');
    shade.classList.remove('on');
    await wait(260, 0);
    clear(front);
  };

  const news = async () => {
    const w = plan.winner;
    Sound.se('phase');
    clear(front);
    front.append(h('div', { class: 'end-news' },
      h('div', { class: 'end-news-in' }, w === 'hero' ? null : h('img', { src: portraitUrl(w, 'smile'), alt: '' })),
      h('img', { class: 'end-news-frame', src: ui('news'), alt: '' }),
      h('div', { class: 'end-news-live' }, T.live),
      h('div', { class: 'end-news-text' }, T.news.replace('{name}', w === 'hero' ? s.hero.name : shortName(s, w)))));
    await wait(2600, 500);
  };

  /** 行を順に流す（台詞・スマホ・演出をまとまりごとに） */
  const play = async (lines: EndLine[], bust: boolean) => {
    const ok = lines.filter((l) => lineOk(l, facts));
    for (let i = 0; i < ok.length && !st.skipped;) {
      const l = ok[i];
      if (l.fx) { await fx(l.fx); i++; continue; }
      const kind = !!l.ph;
      const part: EndLine[] = [];
      while (i < ok.length && !ok[i].fx && !!ok[i].ph === kind) part.push(ok[i++]);
      if (kind) await phone(part);
      else await say(part.map(toStory), bust);
    }
  };
  const fx = async (id: NonNullable<EndLine['fx']>) => {
    if (id === 'dim') { pic.classList.add('dim'); await wait(1500, 300); }
    else if (id === 'news') await news();
    else if (id === 'home') await cut(picOf(job.mate));
    // 仮面を外す：同じ構図の絵へ、ゆっくり溶かして替える
    else if (id === 'unmask') {
      const before = pic.firstElementChild as HTMLElement | null;
      const url = bgUrl('end_t1');
      if (url) pic.prepend(h('div', { class: 'end-img', style: `background-image:url("${url}")` }));
      before?.classList.add('melt');
      Sound.se('cardSlide', { volume: 0.7 });
      await wait(1700, 900);
      before?.remove();
    } else if (id === 'silence') { Sound.bgm(null, 1400); Sound.se('latch', { volume: 0.5 }); await wait(700, 300); }
    else if (id === 'dark') { await fade(true, 700, ''); await wait(700, 0); await fade(false, 700); }
  };
  /** 1 つの場面：暗転して絵を替え、絵だけを見せてから台詞 */
  const scene = async (sc: HeroScene, hold = 1300) => {
    st.skipped = false;
    await cut(picOf(sc));
    await wait(hold);
    await play(sc.lines, !sc.cg);
  };
  /** 「五年後」「一年後」の札 */
  const years = async (text: string, music: BgmId) => {
    await fade(true, 900, '');
    clear(front);
    clear(pic);
    front.append(h('div', { class: 'end-years' }, h('b', null, text), h('img', { src: ui('years'), alt: '' })));
    Sound.bgm(music, 2200);
    await fade(false, 700);
    await wait(2200, 500);
  };
  const layer = openLayer(stage, { pausesClock: true, name: 'ending', onCancel: () => tap?.(), onKey: (k) => (k === 'a' ? (tap?.(), true) : false) });
  return { s, plan, facts, job, fill, textOf, picOf, pic, shade, front, wait, setPic, cut, st, say, phone, play, scene, years, close: () => closeLayer(layer) };
}
type Stage = ReturnType<typeof openStage>;

const load = (pics: string[], parts: string[]) => preloadScene([...new Set(pics)].filter(Boolean).map((n) => bgUrl(n)).concat(parts.map(ui)));

/** 授賞（優勝した時だけ） */
async function awardPart(x: Stage): Promise<void> {
  const B = END_HERO.base;
  Sound.bgm('end_award', 1600);
  x.setPic(x.picOf(B.award));
  await fade(false, 700);
  x.front.append(confetti());
  await x.wait(1800);
  x.st.skipped = false;
  await x.play([...B.award.lines, x.job.award], false);
}

/** 五年後の主人公と、相方の場面（優勝した時） */
async function futurePart(x: Stage): Promise<void> {
  const { plan, st } = x;
  const B = END_HERO.base;
  await x.years(T.years, 'end_future');
  await x.scene(x.job.win);
  const last = mateScene(plan);
  if (!last) return;
  // 主人公の未来の最後に届く連絡。相方が真同盟の人で、ほかに恋人がいる時は、恋人からも一通
  st.skipped = false;
  const m = END_MATES[plan.mate!.npc]![plan.mate!.as]!;
  Sound.se('notice');
  await x.play(B.buzz.lines, false);
  if (!st.skipped) await x.phone([{ s: 'mate', t: m.msg, ph: 1 }]);
  if (plan.lover) {
    if (!st.skipped) await x.play(B.buzz2.lines, false);
    if (!st.skipped) await x.phone([{ s: 'mate', t: END_MATES[plan.lover]!.lover!.msg, ph: 1 }], plan.lover);
  }
  if (plan.mate!.as === 'lover') Sound.bgm('end_lover', 2200);
  await x.scene(last, 1900);
}

/** 結末を流す。'again' は「選ぶ前に戻る」（トゥルー・アナザーと、優勝の夜に館を出た時） */
export async function storyEnding(id: string): Promise<'title' | 'again'> {
  const s = G.state!;
  const plan = planFromId(s, id);
  if (TRUE_IDS.includes(id)) return trueFuture(s, plan, id);
  const x = openStage(s, plan);
  const { facts, job, picOf, pic, wait, play, scene, st } = x;
  try {
    const won = plan.winner === 'hero';
    const B = END_HERO.base;
    const lost = plan.kind === 'mateWon' ? job.mate : job.lost;
    const last = mateScene(plan);
    await load([picOf(won ? B.award : B.car), picOf(B.leave), picOf(won ? job.win : lost), picOf(job.mate), last ? picOf(last) : ''], ['phone', 'news', 'notice', 'bubble_you', 'bubble_me', 'years', titleArt(plan)]);
    // 優勝の夜（app/trueNight.ts）から館を出た時は、授賞をもう見ている。封筒の誘いを選ぶ所へ戻れる
    const night = won && trueStep(s) !== null;
    if (won) {
      if (!night) await awardPart(x);
      Sound.bgm('end_leave', 1600);
      await scene(B.leave);
      await futurePart(x);
    } else {
      Sound.bgm('end_loss', 1600);
      x.setPic(picOf(B.car));
      await fade(false, 700);
      await wait(1200);
      await play(B.car.lines, false);
      st.skipped = false;
      // 途中で脱落した時は、ニュースまでに何日か過ぎている
      if (!facts.has('final')) { pic.classList.add('dim'); await wait(1300, 300); }
      await play(B.news.lines, false);
      await x.years(T.years, plan.kind === 'bad' ? 'end_bad' : 'end_bitter');
      await scene(lost);
      if (last) await scene({ bg: picOf(plan.kind === 'bothLost' ? B.leave : job.mate), lines: last.lines }, 900);
    }
    const kind = won ? T.happy : plan.kind === 'bad' ? T.bad : T.bitter;
    return await titleCard(x, titleArt(plan), kind, x.fill(last?.title ?? B.titles[plan.kind === 'happy' ? 'happy' : 'bad']), night);
  } finally { x.close(); }
}

// ---------------- 優勝の夜（core/trueEnding.ts） ----------------

const trueStage = (s: GameState): Stage => {
  const { kept, broken } = promiseCount(s);
  return openStage(s, planFromId(s, 'E_TRUE'), trueFacts(s), { kept: countJa(kept), broken: countJa(broken) });
};

/** 優勝の夜の前の授賞だけ */
export async function trueAward(): Promise<void> {
  const x = openStage(G.state!, planFromId(G.state!, 'E_TRUE'));
  try { await load([x.picOf(END_HERO.base.award)], []); await awardPart(x); await fade(true, 1200, ''); } finally { x.close(); }
}

/** オブザーバーの部屋。選んだ結末の id を返す（選ぶところまで戻って来た時は、話を飛ばす） */
export async function observerRoom(fromChoice = false): Promise<'E_TRUE' | 'E_ANOTHER'> {
  const x = trueStage(G.state!);
  try {
    await load(['end_t1', 'end_t1b'], []);
    Sound.bgm('end_bitter', 2600);
    x.setPic(fromChoice ? 'end_t1' : 'end_t1b');
    await fade(false, 1100);
    if (!fromChoice) { await x.wait(1900); await x.play(TRUE_END.room, false); if (x.st.skipped) x.setPic('end_t1'); }
    const decline = await trueChoice(x);
    x.st.skipped = false;
    await x.play(decline ? TRUE_END.decline : TRUE_END.accept, false);
    Sound.bgm(null, 1200);
    await fade(true, 900, '');
    return decline ? 'E_TRUE' : 'E_ANOTHER';
  } finally { x.close(); }
}

/** 2 つから選ぶ。時間の制限は無い */
function choiceOf(box: HTMLElement, text: string, yes: string, no: string): Promise<boolean> {
  return new Promise((resolve) => {
    const pick = (v: boolean) => { Sound.se('confirm'); clear(box); resolve(v); };
    clear(box);
    box.append(h('div', { class: 'end-choice' }, h('p', null, text),
      h('div', null, button(lineText(yes), () => pick(true)), button(lineText(no), () => pick(false)))));
  });
}
/** 断る・引き受ける */
const trueChoice = (x: Stage): Promise<boolean> => choiceOf(x.front, x.fill(TRUE_END.choice), TRUE_END.ui.decline, TRUE_END.ui.accept);

/** 黒い封筒を読んだ後、夜の自分の部屋の上で選ぶ。書斎へ行くなら true */
export async function letterChoice(): Promise<boolean> {
  const box = h('div', { class: 'overlay clear end-letter-choice' });
  const done = choiceOf(box, lineText(TRUE_END.night.choice), TRUE_END.ui.visit, TRUE_END.ui.leave);
  const layer = openLayer(box, { pausesClock: true, name: 'ending' });
  try { return await done; } finally { closeLayer(layer); }
}

/** 断る＝館を出る朝・門で待つ人・五年後・絵はがき。引き受ける＝一年後 */
async function trueFuture(s: GameState, plan: EndingPlan, id: string): Promise<'title' | 'again'> {
  const x = trueStage(s);
  x.facts.add('crown');
  const U = TRUE_END.ui;
  try {
    if (id === 'E_ANOTHER') {
      await load(['end_t2'], ['years', 'title_4']);
      await x.years(lineText(U.year), 'introduction');
      await x.scene({ cg: 'end_t2', lines: TRUE_END.year }, 1900);
      return await titleCard(x, 'title_4', lineText(U.another), lineText(U.anotherSub), true);
    }
    const B = END_HERO.base;
    const gate = gatePeople(s);
    await load(['end_t3', 'end_t4', x.picOf(B.leave), x.picOf(x.job.win), x.picOf(mateScene(plan) ?? {})], ['phone', 'bubble_you', 'years', 'title_1']);
    Sound.bgm('end_leave', 1600);
    x.setPic('end_t3');
    await fade(false, 900);
    await x.wait(1500);
    await x.play(TRUE_END.morning, false);
    await x.scene(B.leave);
    if (gate && !x.st.skipped) await gatePart(x, gate);
    await futurePart(x);
    // 最後の絵はがき：届いた事を読んでから、絵を見せる
    x.st.skipped = false;
    const home = x.picOf(x.job.mate);
    await x.cut(home.startsWith('op_hero_room') ? home : `op_hero_room_${s.hero.gender}`);
    await x.wait(900, 200);
    await x.play(TRUE_END.card, false);
    await x.cut('end_t4', 900);
    await x.wait(2400, 700);
    await x.play([TRUE_END.cardText], false);
    return await titleCard(x, 'title_1', lineText(U.true), lineText(U.trueSub), true);
  } finally { x.close(); }
}

/** 門で待つ人（1〜3 人が並んで立つ。話すのは先頭の人） */
async function gatePart(x: Stage, gate: NonNullable<ReturnType<typeof gatePeople>>): Promise<void> {
  const { s } = x;
  const who = gate.who[0];
  const L = (gate.as === 'rival' ? TRUE_END.rival : TRUE_END.gate)[who]!;
  const text = (v: TrueText): string => x.fill(typeof v === 'string' ? v : s.hero.gender === 'f' ? v.f : v.t);
  await x.say([TRUE_END.gateLine, ...(gate.as === 'rival' ? [TRUE_END.gateRival] : [])].map((v) => ({ speaker: 'narrator', text: x.fill(v) })), false);
  // 話す人が真ん中。2 人目は左、3 人目は右の少し後ろ
  const img = (n: NpcId, cls: string) => h('img', { class: cls, src: portraitUrl(n, 'normal'), alt: '' });
  const main = img(who, 'main') as HTMLImageElement;
  await preloadScene([portraitUrl(who, 'smile'), ...gate.who.map((n) => portraitUrl(n, 'normal'))]);
  clear(x.front);
  x.front.append(h('div', { class: 'end-gate' }, gate.who[1] ? img(gate.who[1], 'left') : null, gate.who[2] ? img(gate.who[2], 'right') : null, main));
  await x.wait(900, 200);
  await x.say([{ speaker: who, text: text(L.hi) }, { speaker: 'hero', text: x.fill(TRUE_END.gateSay) }], false);
  if (gate.as !== 'rival') main.src = portraitUrl(who, 'smile');
  await x.say([{ speaker: who, text: text(L.left) }, ...(gate.as === 'mate' && L.lover && loverPromised(s, who) ? [{ speaker: who, text: text(L.lover) }] : [])], false);
}

/** 題字の飾り（恋人と真同盟で違う。飾りの真ん中に文字を重ねる） */
function titleArt(p: EndingPlan): string {
  const ally = p.mate?.as === 'ally' ? 'b' : '';
  return p.kind === 'happy' ? 'title_1' : p.kind === 'happyMate' ? `title_2${ally}` : p.kind === 'bad' ? 'title_4' : `title_3${ally}`;
}
/** 飾りの空きの中心（納品時に測った値。絵の高さに対する割合） */
const TITLE_MID: Record<string, number> = { title_1: 0.661, title_2: 0.642, title_3: 0.592, title_4: 0.606, title_2b: 0.59, title_3b: 0.589 };

async function titleCard(x: Stage, art: string, kind: string, sub: string, canBack = false): Promise<'title' | 'again'> {
  const { front, shade, wait } = x;
  clear(front);
  shade.classList.add('on', 'deep');
  Sound.se('result');
  let close: (v: 'title' | 'again') => void = () => undefined;
  const closed = new Promise<'title' | 'again'>((r) => { close = r; });
  const btn = button(T.toTitle, () => close('title'), { kind: 'primary', autofocus: true });
  btn.classList.add('end-title-btn');
  front.append(h('div', { class: 'end-title' },
    h('div', { class: 'end-title-art' }, h('img', { src: ui(art), alt: '' }),
      h('div', { class: 'end-title-text', style: `top:${TITLE_MID[art] * 100}%` }, h('small', null, T.label), h('b', null, kind), h('span', null, `～${sub}～`)))));
  await wait(2400, 700);
  front.append(h('div', { class: 'end-title-foot' }, canBack ? button(lineText(TRUE_END.ui.back), () => close('again'), { kind: 'ghost', cls: 'end-back-btn' }) : null, btn));
  btn.focus({ preventScroll: true });
  const v = await closed;
  await fade(true, 600, '');
  return v;
}

function confetti(): HTMLElement {
  const box = h('div', { class: 'end-confetti' });
  for (let i = 0; i < 28; i++) box.append(h('i', { style: `left:${(i * 37) % 100}%;--d:${(i * 0.37) % 4}s;--t:${4.5 + (i % 5) * 0.7}s;--c:${['#e8c465', '#b3202c', '#f3ead2', '#2d4b8e'][i % 4]};--r:${(i * 53) % 360}deg` }));
  return box;
}
