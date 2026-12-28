/**
 * 終盤の場面の画面（2026-12-28、docs/late_volume.md）。見せ方だけで、決まりは core/lateVolume.ts、流れは app/lateVolume.ts。
 * - recallBack：振り返りの間、競技の背景をぼかして後ろに出し、上に「どの競技・どちらの側・2人の順位」の札を出す
 * - playReunion：決勝の朝、帰ってきた人が1人ずつ並ぶ
 * - playCheer：決勝の競技の合間に映る、リビングの大画面と応援する人たち
 * - playDuo：二人の勝負（3枚のうち1枚が王冠）
 */
import { Sound } from '../audio/audio';
import type { CharId } from '../data/characters';
import { t } from '../i18n/i18n';
import { assetUrl } from '../assets/registry';
import { bgUrl, face, portraitUrl } from './art';
import { closeLayer, h, openLayer } from './dom';
import { headImg } from './headfit';
import { playScene, sceneHint } from './games/bigscene';
import './latevolume.css';
import './duel.css';

const back = (name: string) => assetUrl(`cg/night/${name}`) ?? bgUrl('living_night') ?? '';
const cover = (url: string) => (url ? `background-image:url("${url}")` : '');

// ---------------- 振り返り ----------------

export interface RecallTag { game: string; name: string; day: number; side: 'ally' | 'foe' | 'both'; rows: { id: CharId; name: string; place: number }[] }
export interface RecallBack { show(tag: RecallTag | null): void; close(): void }
export function recallBack(): RecallBack {
  const base = h('div', { class: 'lvl-base', style: cover(back('recall_table')) });
  const memory = h('div', { class: 'lvl-memory' }), tag = h('div', { class: 'lvl-tag' });
  const el = h('div', { class: 'overlay solid story-bg lvl-recall' }, base, memory, tag);
  const layer = openLayer(el, { modal: false, name: 'cg' });
  return {
    show(x) {
      el.classList.toggle('on', !!x);
      if (!x) return;
      // カンパニーの説明の背景は真ん中が真っ暗なので、会議室の絵にする
      memory.setAttribute('style', cover((x.game === 'comp' ? assetUrl('comp/r_meet') : bgUrl(`tut_bg_${x.game}`)) ?? ''));
      tag.replaceChildren(
        h('div', { class: 'lvl-tag-h' }, h('small', null, t('lvl.recall.day', { d: x.day })), h('b', null, x.name), h('i', { class: x.side }, t(`lvl.recall.${x.side}`))),
        h('div', { class: 'lvl-tag-r' }, ...x.rows.map((r) => h('span', { class: r.place === 1 ? 'top' : '' }, face(r.id), h('b', null, r.name), h('em', null, t('lvl.recall.place', { n: r.place }))))),
      );
      tag.classList.remove('in'); void tag.offsetWidth; tag.classList.add('in');
    },
    close: () => closeLayer(layer),
  };
}

// ---------------- 決勝の朝の再会 ----------------

export interface Returner { id: CharId; name: string }
export function playReunion(list: Returner[]): Promise<void> {
  const row = (xs: Returner[], cls: string) => h('div', { class: `lvl-row ${cls}` }, ...xs.map((x) => h('div', { class: 'lvl-man' }, headImg(x.id, 'smile'), h('b', null, x.name))));
  // 奥に半分、手前に半分。手前は間を通して奥の顔が見えるよう、半人分ずらす
  const half = Math.floor(list.length / 2);
  const rows = [row(list.slice(0, half), 'far'), row(list.slice(half), 'near')];
  const title = h('h2', null, h('small', null, t('lvl.re.sub')), t('lvl.re.title'));
  const root = h('div', { class: 'lvl-reunion' }, h('div', { class: 'lvl-bg', style: cover(back('reunion_morning')) }), ...rows, title, sceneHint(t('scene.tap')));
  const men = rows.flatMap((r) => [...r.children] as HTMLElement[]);
  return playScene(root, [{
    enter: () => Sound.se('doorOpen', { volume: 0.6 }),
    beats: [
      ...men.map((el, i): [number, (fast: boolean) => void] => [i ? 260 : 900, (fast) => { el.classList.add('in'); if (!fast && i % 2 === 0) Sound.se('select', { gap: 0, volume: 0.6 }); }]),
      [500, (fast) => { title.classList.add('in'); if (!fast) Sound.se('rankTop', { gap: 0, volume: 0.7 }); }],
    ],
    hold: 'tap',
  }], { name: 'reunion' });
}
/**
 * 再会の間、帰ってきた人たちのいる朝のリビングを後ろに出す。いま話している人は前へ出て（立ち絵）、どちらを応援しているかを上に出す
 */
export function reunionBack(list: Returner[]): { cheer(side: { who: CharId; id: CharId; text: string } | null): void; close(): void } {
  const chip = h('div', { class: 'lvl-side' });
  const man = (x: Returner) => headImg(x.id, 'smile', { 'data-id': x.id }), half = Math.floor(list.length / 2);
  const crowd = h('div', { class: 'lvl-crowd' }, h('p', { class: 'far' }, ...list.slice(0, half).map(man)), h('p', null, ...list.slice(half).map(man)));
  const el = h('div', { class: 'overlay solid story-bg lvl-morning', style: cover(back('reunion_morning')) }, crowd, chip);
  const layer = openLayer(el, { modal: false, name: 'cg' });
  return {
    cheer(side) {
      chip.classList.toggle('in', !!side);
      crowd.querySelectorAll('img').forEach((i) => i.classList.toggle('talk', i.dataset.id === side?.who));
      if (side) chip.replaceChildren(face(side.id), h('b', null, side.text));
    },
    close: () => closeLayer(layer),
  };
}

// ---------------- 決勝の合間の応援 ----------------

export interface CheerCut { screen: { id: CharId; name: string; wins: number; expr: string }[]; title: string; rows: { id: CharId; text: string; expr: string; sideId: CharId; side: string }[] }
export function playCheer(c: CheerCut): Promise<void> {
  // 大画面の中：決勝の2人と、いまの勝ち数。絵の中の画面の四角（1536×1024 の 339〜1200・136〜616）に合わせる
  const screen = h('div', { class: 'lvl-screen' }, h('div', { class: 'lvl-live' }, h('i'), t('lvl.cheer.live')),
    ...c.screen.map((p, i) => h('div', { class: `lvl-on ${i ? 'r' : 'l'}` }, headImg(p.id, p.expr), h('b', null, p.name))),
    h('div', { class: 'lvl-score' }, h('b', null, String(c.screen[0].wins)), h('i', null, '−'), h('b', null, String(c.screen[1].wins))));
  const wide = h('div', { class: 'lvl-wide' }, h('div', { class: 'lvl-room', style: cover(back('final_screen')) }, screen), h('div', { class: 'lvl-where' }, t('lvl.cheer.place')), h('div', { class: `lvl-head${c.screen.some((p) => p.wins) ? ' win' : ''}` }, c.title));
  const seats = h('div', { class: 'lvl-seats', style: cover(back('final_seats')) });
  const root = h('div', { class: 'lvl-cheer' }, wide, seats, sceneHint(t('lvl.cheer.tap')));
  const cut = (r: CheerCut['rows'][number], i: number) => () => {
    root.classList.add('seats');
    const el = h('div', { class: `lvl-shout ${i % 2 ? 'r' : 'l'}` }, headImg(r.id, r.expr), h('div', { class: 'lvl-words' }, h('small', null, face(r.sideId), r.side), h('p', null, r.text)));
    seats.replaceChildren(el);
    void el.offsetWidth;
    el.classList.add('in');
    Sound.se(i ? 'select' : 'notice', { gap: 0, volume: 0.7 });
  };
  return playScene(root, [{ hold: 1900 }, ...c.rows.map((r, i) => ({ enter: cut(r, i), hold: 1500 + r.text.length * 90 }))], { name: 'finalCheer', pause: true });
}

// ---------------- 二人の勝負 ----------------

export interface DuoView {
  rival: { id: CharId; name: string };
  turns: number;
  /** その回に置く人が主人公か */
  heroHides(no: number): boolean;
  /** 相手が置いて、場所を言う */
  hide(no: number): { crown: number; claim: number; line: string };
  /** 相手が主人公の言葉を聞いて、1枚選ぶ */
  guess(claim: number): number;
  /** 1回が終わった（点と、次の回の前の一言） */
  done(no: number, x: { hider: CharId; crown: number; claim: number; guess: number }): { hero: number; rival: number };
  /** 回と回の間の会話（その間、卓は後ろに残す） */
  between(no: number): Promise<void>;
}
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const place = (i: number) => t(`lvl.duo.p${i}`);

export async function playDuo(v: DuoView): Promise<void> {
  const cards = [0, 1, 2].map((i) => h('button', { type: 'button', class: 'lvl-card', 'aria-label': place(i) }, h('span', { class: 'lvl-card-in' }, h('i', { class: 'b' }), h('i', { class: 'f' })), h('small', null, place(i))));
  const head = h('div', { class: 'lvl-duo-h' }), say = h('div', { class: 'lvl-duo-say' }), opts = h('div', { class: 'lvl-duo-o' });
  const score = (id: CharId, name: string, cls: string) => { const n = h('b', { class: 'n' }, '0'); return { n, el: h('div', { class: `lvl-duo-p ${cls}` }, face(id), h('span', null, name), n) }; };
  const me = score('hero', t('lvl.duo.you'), 'l'), it = score(v.rival.id, v.rival.name, 'r');
  const man = headImg(v.rival.id, 'think', { class: 'lvl-duo-man' });
  const count = h('div', { class: 'lvl-duo-c' });
  const root = h('div', { class: 'lvl-duo' }, h('div', { class: 'lvl-bg', style: cover(back('recall_table')) }), man, me.el, it.el, count, head, say, h('div', { class: 'lvl-cards' }, ...cards), opts);
  const layer = openLayer(root, { modal: true, pausesClock: true, name: 'duo' });
  const mood = (e: string) => { man.src = portraitUrl(v.rival.id, e); };
  const tapCard = (): Promise<number> => new Promise((ok) => {
    root.classList.add('pick');
    cards.forEach((c, i) => { c.onclick = () => { cards.forEach((x) => { x.onclick = null; }); root.classList.remove('pick'); Sound.se('cardSlide'); ok(i); }; });
  });
  const tapNext = (label: string): Promise<void> => new Promise((ok) => { opts.replaceChildren(h('button', { type: 'button', class: 'btn btn-primary', onclick: () => { opts.replaceChildren(); ok(); } }, label)); });
  const clear = () => cards.forEach((c) => c.classList.remove('open', 'crown', 'mine', 'claim', 'dim'));
  for (let no = 0; no < v.turns; no++) {
    if (no) { root.classList.add('talk'); await v.between(no); root.classList.remove('talk'); }
    clear();
    count.textContent = t('lvl.duo.no', { n: no + 1, max: v.turns });
    const heroHides = v.heroHides(no);
    let crown: number, claim: number, guess: number;
    if (heroHides) {
      mood('normal'); say.textContent = '';
      head.textContent = t('lvl.duo.hide');
      crown = await tapCard();
      cards[crown].classList.add('mine');
      head.textContent = t('lvl.duo.claim', { x: v.rival.name });
      // 言う場所を選ぶ。本当か嘘かの印を添える（自分にだけ見える）
      claim = await new Promise<number>((ok) => opts.replaceChildren(...[0, 1, 2].map((i) => h('button', { type: 'button', class: `btn ${i === crown ? 'truth' : 'lie'}`, onclick: () => { opts.replaceChildren(); ok(i); } }, h('b', null, place(i)), h('small', null, t(i === crown ? 'lvl.duo.truth' : 'lvl.duo.lie'))))));
      cards[crown].classList.remove('mine');
      head.textContent = '';
      say.textContent = t('lvl.duo.told', { t: t('lvl.duo.say', { p: place(claim) }) });
      cards[claim].classList.add('claim');
      mood('think');
      await wait(1700);
      guess = v.guess(claim);
      head.textContent = t('lvl.duo.xPick', { x: v.rival.name, p: place(guess) });
    } else {
      mood('think'); say.textContent = '';
      head.textContent = t('lvl.duo.xLook', { x: v.rival.name });
      Sound.se('cardSlide');
      root.classList.add('mix'); await wait(1300); root.classList.remove('mix');
      const q = v.hide(no); crown = q.crown; claim = q.claim;
      mood('normal');
      say.textContent = t('lvl.duo.told', { t: q.line });
      cards[claim].classList.add('claim');
      head.textContent = t('lvl.duo.guess');
      guess = await tapCard();
      head.textContent = '';
    }
    cards.forEach((c, i) => c.classList.toggle('dim', i !== guess));
    cards[crown].classList.add('crown');
    cards[guess].classList.add('open');
    Sound.se('fhxFlip');
    await wait(900);
    if (guess !== crown) { cards[crown].classList.remove('dim'); cards[crown].classList.add('open'); await wait(700); }
    const hit = guess === crown, heroPoint = heroHides !== hit;
    const r = v.done(no, { hider: heroHides ? 'hero' : v.rival.id, crown, claim, guess });
    me.n.textContent = String(r.hero); it.n.textContent = String(r.rival);
    (heroPoint ? me : it).el.classList.add('up'); setTimeout(() => (heroPoint ? me : it).el.classList.remove('up'), 900);
    Sound.se(heroPoint ? 'fhxWin' : 'fhxLose', { volume: 0.6 });
    mood(heroPoint ? 'surprise' : 'smirk');
    head.textContent = `${t(hit ? 'lvl.duo.hit' : 'lvl.duo.miss')}　${t('lvl.duo.pt', { x: heroPoint ? t('lvl.duo.you') : v.rival.name })}`;
    await tapNext(t('lvl.duo.next'));
  }
  closeLayer(layer);
}

// ---------------- 看守の取引 ----------------

const paper = (name: string) => h('img', { src: assetUrl(`ui/duel/${name}`) ?? '', alt: '', draggable: false });
/** 白紙で出すか、弱みを書くかを、2枚の紙から選ぶ（true＝書く） */
export function pickPaper(x: { title: string; text: string; blank: { label: string; hint: string }; write: { label: string; hint: string } }): Promise<boolean> {
  return new Promise((ok) => {
    const one = (o: { label: string; hint: string }, img: string, v: boolean) => h('button', { type: 'button', class: 'lvl-paper', onclick: () => { Sound.se('page'); closeLayer(layer); ok(v); } }, paper(img), h('b', null, o.label), h('small', null, o.hint));
    const root = h('div', { class: 'lvl-pickp' }, h('h2', null, x.title), h('p', null, x.text), h('div', null, one(x.blank, 'paper_blank', false), one(x.write, 'paper_written', true)));
    const layer = openLayer(root, { modal: true, pausesClock: true, name: 'dealPick' });
  });
}
/** 会話の間、卓の上に出しておく紙と封筒。左が主人公、右が相手 */
export function dealPapers(sides: { name: string; paper: 'env_sealed' | 'env_open' | 'paper_blank' | 'paper_written' }[]): () => void {
  const el = h('div', { class: 'lvl-papers' }, ...sides.map((s) => h('figure', { class: 'in' }, paper(s.paper), h('figcaption', null, s.name))));
  const layer = openLayer(el, { modal: false, name: 'cg' });
  return () => closeLayer(layer);
}
