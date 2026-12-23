/**
 * 結末の画面（2026-12-23。台本は 12-22 本人 OK）。
 * 流れ：授賞（優勝）／帰りの車とニュース（負け）→ 館を出る朝（優勝だけ）→「五年後」→ 主人公の未来（職業ごと）→ 相方の場面 → 題字。
 * - 絵は先に 1 枚だけ見せてから台詞を出す（手に持つ物が台詞の枠に隠れるため）。絵は上寄せ（スマホの横長では上下が切れる）。
 * - 押すと次へ。「スキップ」は今の場面だけを飛ばし、題字は必ず出す。
 * - 種類と相方の決め方は core/ending.ts、台詞は data/ending_hero.json・data/ending_mates.json。
 */
import { G, type StoryLine } from '../app/game';
import { assetUrl } from '../assets/registry';
import { BGM, Sound, type BgmId } from '../audio/audio';
import { daysLeft, END_HERO, END_MATES, endingFacts, jobScenes, lineOk, mateScene, planFromId, type EndLine, type EndingPlan, type HeroScene } from '../core/ending';
import { shortName } from '../core/state';
import { fillNames } from '../data/characters';
import { lineText } from '../i18n/data';
import { bgUrl, face, portraitUrl } from './art';
import { button, clear, closeLayer, fade, h, openLayer, preloadScene } from './dom';
import './ending.css';

/** 画面の決まり文句（台本の外の言葉） */
const T = {
  years: '五年後', happy: 'ハッピーエンド', bitter: 'ビターエンド', bad: 'バッドエンド', label: 'ENDING',
  live: '速報', news: 'FALSE CROWN　優勝は {name}', toTitle: 'タイトルへ',
} as const;

/** 曲が登録されていない間（曲の PR が入る前）は、前からある曲で流す */
const bgm = (id: string, fallback: 'ending' | 'elimination', ms = 1600): void => Sound.bgm((id in BGM ? id : fallback) as BgmId, ms);
const ui = (name: string): string => assetUrl(`ui/end/${name}`) ?? '';

/** 押すか、時間が来るまで待つ（最初の少しの間は押しても進めない） */
type Waiter = (ms: number, min?: number) => Promise<void>;

export async function storyEnding(id: string): Promise<void> {
  const s = G.state!;
  const plan = planFromId(s, id);
  const facts = endingFacts(s, plan);
  const job = jobScenes(s);
  const g = s.hero.gender;
  const fill = (ja: string): string => fillNames(lineText(ja))
    .replace(/\{player\}/g, s.hero.name).replace(/\{feat\}/g, lineText(job.feat))
    .replace(/\{W\}/g, plan.winner === 'hero' ? s.hero.name : shortName(s, plan.winner)).replace(/\{rest\}/g, String(daysLeft(s)));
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
  const setPic = (name: string, still = false) => {
    const url = bgUrl(name);
    clear(pic);
    pic.classList.remove('dim');
    if (url) pic.append(h('div', { class: `end-img${still ? '' : ' slow'}`, style: `background-image:url("${url}")` }));
  };
  const cut = async (name: string, ms = 500) => { await fade(true, ms, ''); clear(front); setPic(name); await fade(false, ms); };

  // ---- 部品 ----
  /** 今の場面を飛ばしたか */
  let skipped = false;
  const say = (lines: StoryLine[], bust: boolean) => G.ui.playStory(lines, { over: true, cg: !bust, plainHk: true, onSkip: () => { skipped = true; } });
  const speaker = (l: EndLine): string => (l.s === 'mate' ? plan.mate!.npc : l.s!);

  /** スマホのやり取り：押すたびに 1 つずつ増える。最後まで見たら下へしまう */
  const phone = async (items: EndLine[], who = plan.mate!.npc) => {
    const list = h('div', { class: 'end-chat' });
    const box = h('div', { class: 'end-phone', style: `--frame:url("${ui('phone')}")` },
      h('div', { class: 'end-phone-head' }, face(who), h('b', null, shortName(s, who))), list, h('div', { class: 'end-tap' }, '▼'));
    const skip = h('div', { class: 'dlg-skip' }, button('スキップ', () => { skipped = true; tap?.(); }, { small: true, kind: 'ghost' }));
    clear(front);
    front.append(box, skip);
    shade.classList.add('on');
    await wait(450, 0);
    for (const l of items) {
      if (skipped) break;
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
    for (let i = 0; i < ok.length && !skipped;) {
      const l = ok[i];
      if (l.fx === 'dim') { pic.classList.add('dim'); await wait(1500, 300); i++; continue; }
      if (l.fx === 'news') { await news(); i++; continue; }
      if (l.fx === 'home') { await cut(picOf(job.mate)); i++; continue; }
      const kind = !!l.ph;
      const part: EndLine[] = [];
      while (i < ok.length && !ok[i].fx && !!ok[i].ph === kind) part.push(ok[i++]);
      if (kind) await phone(part);
      else await say(part.map((x) => ({ speaker: speaker(x), text: textOf(x), expr: x.e })), bust);
    }
  };
  /** 1 つの場面：暗転して絵を替え、絵だけを見せてから台詞 */
  const scene = async (sc: HeroScene, hold = 1300) => {
    skipped = false;
    await cut(picOf(sc));
    await wait(hold);
    await play(sc.lines, !sc.cg);
  };

  // ---- 本編 ----
  const won = plan.winner === 'hero';
  const B = END_HERO.base;
  const lost = plan.kind === 'mateWon' ? job.mate : job.lost;
  const future = won ? job.win : lost;
  const last = mateScene(plan);
  await preloadScene([...new Set([won ? picOf(B.award) : '', picOf(won ? B.leave : B.car), picOf(future), picOf(job.mate), last?.cg ?? '', plan.kind === 'bothLost' ? picOf(B.leave) : ''])].filter(Boolean).map((n) => bgUrl(n))
    .concat(['phone', 'news', 'notice', 'bubble_you', 'bubble_me', 'years', titleArt(plan)].map(ui)));
  const layer = openLayer(stage, { pausesClock: true, name: 'ending', onCancel: () => tap?.(), onKey: (k) => (k === 'a' ? (tap?.(), true) : false) });
  try {
    if (won) {
      bgm('end_award', 'ending');
      setPic(picOf(B.award));
      await fade(false, 700);
      front.append(confetti());
      await wait(1800);
      await play([...B.award.lines, job.award], false);
      bgm('end_leave', 'ending');
      await scene(B.leave);
    } else {
      bgm('end_loss', 'elimination');
      setPic(picOf(B.car));
      await fade(false, 700);
      await wait(1200);
      await play(B.car.lines, false);
      skipped = false;
      // 途中で脱落した時は、ニュースまでに何日か過ぎている
      if (!facts.has('final')) { pic.classList.add('dim'); await wait(1300, 300); }
      await play(B.news.lines, false);
    }
    await fade(true, 900, '');
    clear(front);
    clear(pic);
    front.append(h('div', { class: 'end-years' }, h('b', null, T.years), h('img', { src: ui('years'), alt: '' })));
    if (won) bgm('end_future', 'ending', 2200);
    else bgm(plan.kind === 'bad' ? 'end_bad' : 'end_bitter', 'elimination', 2200);
    await fade(false, 700);
    await wait(2200, 500);
    await scene(future);
    if (plan.kind === 'happyMate') {
      skipped = false;
      // 主人公の未来の最後に届く連絡。相方が真同盟の人で、ほかに恋人がいる時は、恋人からも一通
      const m = END_MATES[plan.mate!.npc]![plan.mate!.as]!;
      const buzz = async (sc: HeroScene) => { if (!skipped) await say(sc.lines.map((l) => ({ speaker: 'narrator', text: textOf(l) })), false); };
      Sound.se('notice');
      await buzz(B.buzz);
      if (!skipped) await phone([{ s: 'mate', t: m.msg, ph: 1 }]);
      if (plan.lover) {
        await buzz(B.buzz2);
        if (!skipped) await phone([{ s: 'mate', t: END_MATES[plan.lover]!.lover!.msg, ph: 1 }], plan.lover);
      }
    }
    if (last) {
      if (plan.kind === 'happyMate' && plan.mate!.as === 'lover') bgm('end_lover', 'ending', 2200);
      await scene({ cg: last.cg, bg: last.cg ? undefined : plan.kind === 'bothLost' ? picOf(B.leave) : picOf(job.mate), lines: last.lines }, last.cg ? 1900 : 900);
    }
    await titleCard(plan, front, shade, wait, fill);
  } finally { closeLayer(layer); }
}

/** 題字の飾り（恋人と真同盟で違う。飾りの真ん中に文字を重ねる） */
function titleArt(p: EndingPlan): string {
  const ally = p.mate?.as === 'ally' ? 'b' : '';
  return p.kind === 'happy' ? 'title_1' : p.kind === 'happyMate' ? `title_2${ally}` : p.kind === 'bad' ? 'title_4' : `title_3${ally}`;
}
/** 飾りの空きの中心（納品時に測った値。絵の高さに対する割合） */
const TITLE_MID: Record<string, number> = { title_1: 0.661, title_2: 0.642, title_3: 0.592, title_4: 0.606, title_2b: 0.59, title_3b: 0.589 };

async function titleCard(p: EndingPlan, front: HTMLElement, shade: HTMLElement, wait: Waiter, fill: (t: string) => string): Promise<void> {
  const art = titleArt(p);
  const kind = p.kind === 'happy' || p.kind === 'happyMate' ? T.happy : p.kind === 'bad' ? T.bad : T.bitter;
  const sub = fill(mateScene(p)?.title ?? END_HERO.base.titles[p.kind === 'happy' ? 'happy' : 'bad']);
  clear(front);
  shade.classList.add('on', 'deep');
  Sound.se('result');
  let close: () => void = () => undefined;
  const closed = new Promise<void>((r) => { close = r; });
  const btn = button(T.toTitle, () => close(), { kind: 'primary', autofocus: true });
  btn.classList.add('end-title-btn');
  front.append(h('div', { class: 'end-title' },
    h('div', { class: 'end-title-art' }, h('img', { src: ui(art), alt: '' }),
      h('div', { class: 'end-title-text', style: `top:${TITLE_MID[art] * 100}%` }, h('small', null, T.label), h('b', null, kind), h('span', null, `～${sub}～`)))));
  await wait(2400, 700);
  front.append(h('div', { class: 'end-title-foot' }, btn));
  btn.focus({ preventScroll: true });
  await closed;
  await fade(true, 600, '');
}

function confetti(): HTMLElement {
  const box = h('div', { class: 'end-confetti' });
  for (let i = 0; i < 28; i++) box.append(h('i', { style: `left:${(i * 37) % 100}%;--d:${(i * 0.37) % 4}s;--t:${4.5 + (i % 5) * 0.7}s;--c:${['#e8c465', '#b3202c', '#f3ead2', '#2d4b8e'][i % 4]};--r:${(i * 53) % 360}deg` }));
  return box;
}
