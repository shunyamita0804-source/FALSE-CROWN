/**
 * 奈落棟の朝の「そろい札」の画面（core/wingMorning.ts。2026-12-04 本人の依頼）。
 *
 * 共同牢の卓に、遊ぶ人の顔と伏せた紙きれが横一列に並ぶ。お題ごとに：
 *   言い出し役の案 → 話したい人の一言 → 主人公の一言（乗る・自分の案・黙る）→ 返事 → 紙に書く → 「せーの」で一斉にめくる。
 * 誰が何と言ったかは顔の下の吹き出しに残る（話の流れが読めるように）。数値（団結）は出さない。
 * 背景は点呼の場面絵（cg/wing/wing_rollcall）を暗くして敷く。専用の絵は無くても CSS で動く。
 */
import './soroe.css';
import { h, openLayer, closeLayer, type Layer } from './dom';
import { bust, face, setBust } from './art';
import { assetUrl } from '../assets/registry';
import { Sound } from '../audio/audio';
import { fillNames, type CharId } from '../data/characters';
import { lineText } from '../i18n/data';
import { shortName } from '../core/state';
import {
  heroSays, newRound, openTalk, reactTalk, revealRound, soroeLine, SOROE_DATA, talkLine, type SoroeRound, type SoroeSetup,
} from '../core/wingMorning';
import type { GameState } from '../core/types';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const MARK = ['A', 'B', 'C', 'D'];

export async function soroeScreen(s: GameState, setup: SoroeSetup): Promise<SoroeRound[]> {
  const fill = (str: string) => fillNames(lineText(str)).replace(/\{player\}/g, s.hero.name);
  const D = SOROE_DATA.game;
  const seats: CharId[] = [setup.leader, ...setup.npcs.filter((n) => n !== setup.leader), ...(setup.heroIn ? ['hero' as CharId] : [])];
  const seatEl = new Map<CharId, { root: HTMLElement; said: HTMLElement; card: HTMLElement }>();

  const roundTag = h('div', { class: 'sr-round' });
  const qEl = h('div', { class: 'sr-q' });
  const optsEl = h('div', { class: 'sr-opts' });
  const table = h('div', { class: 'sr-table' }, ...seats.map((id) => {
    const said = h('div', { class: 'sr-said' });
    const card = h('div', { class: 'sr-card' }, h('div', { class: 'sr-card-in' }, h('span', { class: 'sr-back' }, '？'), h('span', { class: 'sr-front' })));
    const root = h('div', { class: `sr-seat${id === 'hero' ? ' me' : ''}${id === setup.leader ? ' lead' : ''}` },
      said, h('div', { class: 'sr-ring' }, face(id, 'sr-face')), h('div', { class: 'sr-name' }, id === 'hero' ? s.hero.name : shortName(s, id)), card);
    seatEl.set(id, { root, said, card });
    return root;
  }));
  const capName = h('div', { class: 'sr-cap-name' });
  const capText = h('div', { class: 'sr-cap-text' });
  const caption = h('div', { class: 'sr-cap' }, h('div', { class: 'sr-cap-body' }, capName, capText), h('div', { class: 'sr-cap-next' }, '▼'));
  const padTitle = h('div', { class: 'sr-pad-title' });
  const padBtns = h('div', { class: 'sr-pad-btns' });
  const pad = h('div', { class: 'sr-pad' }, padTitle, padBtns);
  const portrait = bust(setup.leader, 'normal', 'sr-bust');
  const root = h('div', { class: 'overlay solid sr-ov' },
    h('div', { class: 'sr-head' }, h('div', { class: 'sr-logo' }, D.title), roundTag),
    qEl, optsEl, table, portrait, caption, pad);
  const cg = assetUrl('cg/wing/wing_rollcall');
  if (cg) root.style.background = `linear-gradient(rgba(6,5,8,0.84), rgba(6,5,8,0.92)), url("${cg}") center / cover no-repeat #0b0806`;
  const layer: Layer = openLayer(root, { pausesClock: true, name: 'soroe' });

  // ---- 一言の窓（押すと次へ）と立ち絵 ----
  let advance: (() => void) | null = null;
  caption.addEventListener('click', () => advance?.());
  const say = async (who: CharId | 'narrator', text: string, expr = 'normal', wait = true) => {
    pad.classList.remove('on');
    caption.classList.add('on');
    capName.textContent = who === 'narrator' ? '' : who === 'hero' ? s.hero.name : shortName(s, who);
    capText.textContent = fill(text);
    if (who === 'narrator' || who === 'hero') portrait.classList.remove('on');
    else {
      setBust(portrait, who, expr);
      // 話す人の席を隠さないよう、席が左寄りなら右に、右寄りなら左に出す
      const i = seats.indexOf(who);
      const right = i < seats.length / 2;
      portrait.classList.toggle('right', right);
      portrait.classList.toggle('left', !right);
      portrait.classList.add('on');
    }
    for (const [id, e] of seatEl) e.root.classList.toggle('talk', id === who);
    if (!wait) return;
    caption.classList.add('wait');
    await new Promise<void>((r) => { advance = r; setTimeout(r, 5200); });
    advance = null;
    caption.classList.remove('wait');
  };
  const choosePad = <T,>(title: string, opts: { label: string; value: T; kind?: string }[]): Promise<T> => new Promise((resolve) => {
    caption.classList.remove('on');
    portrait.classList.remove('on');
    for (const e of seatEl.values()) e.root.classList.remove('talk');
    padTitle.textContent = fill(title);
    padBtns.replaceChildren(...opts.map((o) => {
      const b = h('button', { class: `btn btn-${o.kind ?? 'secondary'} sr-btn`, type: 'button' }, h('span', null, fill(o.label))) as HTMLButtonElement;
      b.addEventListener('click', (e) => { e.stopPropagation(); Sound.se('select'); pad.classList.remove('on'); resolve(o.value); });
      return b;
    }));
    pad.classList.add('on');
  });

  const rounds: SoroeRound[] = [];
  try {
    for (let i = 0; i < setup.prompts.length; i++) {
      const round = newRound(setup, i);
      const pr = round.prompt;
      const label = (k: number) => pr.opts[k]?.label ?? '';
      // 盤を新しいお題に
      roundTag.textContent = `第 ${i + 1} 問 / ${setup.prompts.length}`;
      qEl.textContent = fill(pr.q);
      qEl.classList.remove('pop'); void qEl.offsetWidth; qEl.classList.add('pop');
      optsEl.replaceChildren(...pr.opts.map((o, k) => h('div', { class: 'sr-opt' }, h('b', null, MARK[k]), h('span', null, fill(o.label)))));
      for (const e of seatEl.values()) {
        e.said.textContent = ''; e.said.classList.remove('on');
        e.card.classList.remove('flip', 'match', 'off');
        e.root.classList.remove('match', 'off');
      }
      Sound.se('page', { volume: 0.6 });
      const showSaid = (who: CharId, k: number) => {
        const e = seatEl.get(who);
        if (!e) return;
        e.said.textContent = `${MARK[k]}  ${fill(label(k))}`;
        e.said.classList.add('on');
      };
      // 言い出し役の案と、話したい人の一言
      for (const t of openTalk(s, setup, round)) {
        showSaid(t.who, t.opt);
        await say(t.who, talkLine(t, pr), t.kind === 'stick' ? 'think' : 'normal');
      }
      // 主人公の一言
      if (setup.heroIn) {
        const said = new Set(round.talk.map((t) => t.opt));
        const v = await choosePad<number>('みんなの前で、何と言う？', [
          ...pr.opts.map((_, k) => ({ label: said.has(k) ? `${MARK[k]}「${label(k)}」に乗る` : `${MARK[k]}「${label(k)}」を推す`, value: k, kind: said.has(k) ? 'primary' : 'secondary' })),
          { label: '黙っておく', value: -1, kind: 'ghost' },
        ]);
        if (v >= 0) {
          heroSays(round, v);
          showSaid('hero', v);
          await say('hero', said.has(v) ? `「${label(v)}」でいこう。` : `「${label(v)}」にしよう。`);
          const r = reactTalk(s, setup, round);
          if (r) { showSaid(r.who, r.opt); await say(r.who, talkLine(r, pr), r.kind === 'stick' ? 'think' : 'smile'); }
        }
      }
      // 紙に書く（ほかの人には見えない）
      const heroPick = setup.heroIn
        ? await choosePad<number>('紙に書く答え（ほかの人には見えない）', pr.opts.map((_, k) => ({ label: `${MARK[k]}「${label(k)}」と書く`, value: k })))
        : null;
      revealRound(s, setup, round, heroPick);
      rounds.push(round);
      // せーの：一斉にめくる
      await say('narrator', D.seeno, 'normal', false);
      await sleep(700);
      Sound.se('card');
      seats.forEach((id, k) => {
        const e = seatEl.get(id)!;
        const p = round.picks[id];
        (e.card.querySelector('.sr-front') as HTMLElement).textContent = p === undefined ? '' : `${MARK[p]}  ${fill(label(p))}`;
        setTimeout(() => e.card.classList.add('flip'), k * 90);
      });
      await sleep(600 + seats.length * 90);
      if (round.matched) {
        Sound.se('result');
        for (const e of seatEl.values()) { e.root.classList.add('match'); e.card.classList.add('match'); }
        const who = setup.npcs[(i + 1) % setup.npcs.length] ?? setup.leader;
        await sleep(300);
        await say(who, soroeLine(who, 'match'), 'smile');
      } else {
        Sound.se('error', { volume: 0.5 });
        for (const id of round.offs) { const e = seatEl.get(id)!; e.root.classList.add('off'); e.card.classList.add('off'); }
        await sleep(300);
        const x = round.offs[0];
        await say('narrator', round.offs.length === 1 ? D.miss1.replace(/\{short:x\}/g, x === 'hero' ? s.hero.name : `{short:${x}}`) : D.missMany);
      }
    }
    const matched = rounds.filter((r) => r.matched).length;
    await say('narrator', D.end[String(matched)] ?? '');
  } finally {
    closeLayer(layer);
  }
  return rounds;
}
