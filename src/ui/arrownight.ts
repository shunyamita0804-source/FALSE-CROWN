/**
 * アロー・ナイト（仮）の専用画面。真上から見た卓に、上下に向かい合った顔と手元のボタン箱。
 * お題 → 押す（主人公は 10 秒）→ せーの → 席の順に「ピ」と鳴って光る矢印が伸びる → 両思いの光 → 一言。3 回戦。
 * 絵は UI 担当の納品 FALSE_CROWN_UI_1203_5（public/assets/ui/arrow/、12-03 受領）。素材が無い時は CSS の仮の見た目で動く。
 */
import { h, openLayer, closeLayer, uiScale, type Layer } from './dom';
import { face } from './art';
import { assetUrl } from '../assets/registry';
import { Sound } from '../audio/audio';
import { fillNames } from '../data/characters';
import { lineText } from '../i18n/data';
import { shortName } from '../core/state';
import { ARROW, ARROW_DATA, playRound, styleLine, type ArrowLine, type ArrowRound, type ArrowSetup } from '../core/arrowNight';
import type { CharId } from '../data/characters';
import type { GameState } from '../core/types';
import { Rng } from '../core/rng';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const fillText = (s: GameState, str: string) => fillNames(lineText(str)).replace(/\{player\}/g, s.hero.name);

/** 矢印の色：主人公の矢印は金、主人公へ来る矢印は紅、ほかは青 */
const COLOR = { hero: '#f0d890', toHero: '#ff7a8a', other: '#7cc4ff' };

export async function arrowScreen(s: GameState, st: ArrowSetup): Promise<ArrowRound[]> {
  const seated = [...st.top, ...st.bottom];
  // 監獄棟（4 人掛け）は 2 列、生活棟は椅子の数（4 列）にそろえる
  const nCols = st.wing === 'prison' ? Math.max(st.top.length, st.bottom.length) : ARROW.seats;
  const cols = (n: number) => Math.floor((nCols - n) / 2);
  const seatEl = new Map<CharId, HTMLElement>();
  const lampEl = new Map<CharId, HTMLElement>();
  const heroBtns: HTMLButtonElement[] = [];
  const hand = st.mode === 'hand';

  const theme = h('div', { class: 'an-theme' }, '');
  const roundTag = h('div', { class: 'an-round' }, '');
  const timer = h('div', { class: 'an-timer' }, '');
  const arrows = h('div', { class: 'an-arrows' });
  const A = (n: string) => assetUrl(`ui/arrow/${n}`);
  const art = !!A('ar_console');
  const capFace = h('div', { class: 'an-cap-face' });
  const capName = h('div', { class: 'an-cap-name' });
  const capText = h('div', { class: 'an-cap-text' });
  const caption = h('div', { class: 'an-cap' }, capFace, h('div', { class: 'an-cap-body' }, capName, capText), h('div', { class: 'an-cap-next' }, '▼'));

  const seatCell = (id: CharId, i: number, row: 'top' | 'bottom', n: number) => {
    const el = h('div', { class: `an-seat${id === 'hero' ? ' me' : ''}`, style: `grid-column:${cols(n) + i + 1}` },
      h('div', { class: 'an-ring' }, face(id, 'an-face'), h('div', { class: 'an-num' }, String(i + 1))), h('div', { class: 'an-name' }, id === 'hero' ? s.hero.name : shortName(s, id)));
    if (row === 'top') el.classList.add('top');
    seatEl.set(id, el);
    return el;
  };
  const consoleCell = (id: CharId, i: number, n: number, across: CharId[]) => {
    const btns: HTMLElement[] = [];
    for (let k = 0; k < ARROW.seats; k++) {
      const usable = k < across.length;
      if (id === 'hero') {
        const b = h('button', { class: `an-btn${usable ? '' : ' dark'}`, type: 'button', disabled: true }, usable ? String(k + 1) : '') as HTMLButtonElement;
        b.dataset.k = String(k);
        heroBtns.push(b);
        btns.push(b);
      } else btns.push(h('span', { class: `an-btn${usable ? '' : ' dark'}` }, ''));
    }
    const lamp = h('i', { class: 'an-lamp' });
    lampEl.set(id, lamp);
    return h('div', { class: `an-console${id === 'hero' ? ' me' : ''}${hand ? ' hand' : ''}`, style: `grid-column:${cols(n) + i + 1}` }, lamp, ...(hand ? [] : btns));
  };
  const topRow = h('div', { class: 'an-row' }, ...st.top.map((id, i) => seatCell(id, i, 'top', st.top.length)));
  const botRow = h('div', { class: 'an-row' }, ...st.bottom.map((id, i) => seatCell(id, i, 'bottom', st.bottom.length)));
  const plate = h('div', { class: `an-plate${st.wing === 'prison' ? ' wood' : ''}` },
    h('div', { class: 'an-row' }, ...st.top.map((id, i) => consoleCell(id, i, st.top.length, st.bottom))),
    hand ? h('div', { class: 'an-paper' }, '') : h('div', { class: 'an-receiver' }),
    h('div', { class: 'an-row' }, ...st.bottom.map((id, i) => consoleCell(id, i, st.bottom.length, st.top))));
  // 主人公の手元：押すボタンは自分の席の真下に大きく
  const heroPad = h('div', { class: 'an-pad' }, ...st.top.map((id, k) => {
    const b = h('button', { class: 'an-padbtn', type: 'button', disabled: true }, h('b', null, String(k + 1)), face(id, 'sm'), h('span', null, shortName(s, id))) as HTMLButtonElement;
    b.dataset.k = String(k);
    heroBtns.push(b);
    return b;
  }));
  const receiver = plate.querySelector('.an-receiver');
  const board = h('div', { class: 'an-board' }, topRow, plate, botRow, arrows);
  const standing = st.standing ? h('div', { class: 'an-standing' }, face(st.standing, 'sm'), h('span', null, `${shortName(s, st.standing)}（${st.standing === st.leader ? '司会' : '見物'}）`)) : null;
  const emblem = A('ar_emblem');
  const root = h('div', { class: `overlay solid an-ov${st.wing === 'prison' ? ' prison' : ''}${art ? ' an-art' : ''}` },
    h('div', { class: 'an-head' }, h('div', { class: 'an-logo' }, emblem ? h('img', { src: emblem, alt: '' }) : null, h('span', null, hand ? 'アロー・ナイト（手作り版）' : 'ARROW NIGHT')), roundTag, theme, timer),
    board, standing, heroPad, caption);
  if (art) {
    const vars: Record<string, string> = {
      '--an-table': st.wing === 'prison' ? 'ar_table_prison' : 'ar_table_living', '--an-theme': hand ? 'ar_paper_theme' : 'ar_theme_board',
      '--an-console': 'ar_console', '--an-btn-off': 'ar_btn_off', '--an-btn-on': 'ar_btn_on', '--an-btn-dark': 'ar_btn_dark',
      '--an-receiver': 'ar_receiver', '--an-receiver-glow': 'ar_receiver_glow', '--an-ring': 'ar_seat_ring', '--an-ring-lit': 'ar_seat_ring_lit', '--an-arrow-body': 'ar_arrow_body',
    };
    for (const [k, n] of Object.entries(vars)) { const u = A(n); if (u) root.style.setProperty(k, `url("${u}")`); }
  }
  root.style.setProperty('--an-cols', String(nCols));
  const layer: Layer = openLayer(root, { pausesClock: true, name: 'arrow' });

  // ---- 一言の窓（押すと次へ） ----
  let advance: (() => void) | null = null;
  caption.addEventListener('click', () => advance?.());
  const say = async (who: CharId | 'narrator', text: string, wait = true) => {
    caption.classList.add('on');
    capFace.replaceChildren(...(who === 'narrator' ? [] : [face(who, 'sm')]));
    capName.textContent = who === 'narrator' ? '' : who === 'hero' ? s.hero.name : shortName(s, who);
    capText.textContent = fillText(s, text);
    if (!wait) return;
    caption.classList.add('wait');
    await new Promise<void>((r) => { advance = r; setTimeout(r, 4200); });
    advance = null;
    caption.classList.remove('wait');
  };
  const sayLine = (who: CharId, l: ArrowLine | null) => (l ? say(who, l.t) : Promise.resolve());

  // ---- 矢印 ----
  const center = (id: CharId) => {
    // 画面全体が拡大・縮小されている（ui/dom.ts の stage）ので、見た目の座標を論理座標に戻す
    const k = uiScale() || 1;
    const b = board.getBoundingClientRect();
    const r = (seatEl.get(id)!.querySelector('.an-face') as HTMLElement).getBoundingClientRect();
    return { x: (r.left - b.left + r.width / 2) / k, y: (r.top - b.top + r.height / 2) / k, rad: r.width / 2 / k };
  };
  const drawArrow = async (from: CharId, to: CharId) => {
    const a = center(from), b = center(to);
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    const x0 = a.x + ux * (a.rad + 4), y0 = a.y + uy * (a.rad + 4);
    const x1 = b.x - ux * (b.rad + 14), y1 = b.y - uy * (b.rad + 14);
    const L = Math.hypot(x1 - x0, y1 - y0);
    const ang = Math.atan2(uy, ux);
    const col = from === 'hero' ? COLOR.hero : to === 'hero' ? COLOR.toHero : COLOR.other;
    const glow = `drop-shadow(0 0 3px ${col}) drop-shadow(0 0 7px ${col})`;
    const shaft = h('div', { class: 'an-shaft', style: `left:${x0}px;top:${y0}px;transform:rotate(${ang}rad);filter:${glow}` });
    const headUrl = A('ar_arrow_head');
    const head = headUrl
      ? h('img', { class: 'an-head-img', src: headUrl, alt: '', style: `left:${x1}px;top:${y1}px;transform:rotate(${ang}rad);filter:${glow}` })
      : h('div', { class: 'an-head-img', style: `left:${x1}px;top:${y1}px;transform:rotate(${ang}rad) scale(0.5);background:${col};clip-path:polygon(100% 50%,0 0,0 100%)` });
    arrows.append(shaft, head);
    await sleep(16);
    shaft.style.width = `${L}px`;
    await sleep(340);
    head.style.opacity = '1';
    Sound.beep(1760, { dur: 0.05, volume: 0.5, type: 'sine' });
  };
  const burst = (p: CharId, q: CharId) => {
    const a = center(p), b = center(q);
    const u = A('ar_match_burst');
    const el = u ? h('img', { class: 'an-burst', src: u, alt: '' }) : h('div', { class: 'an-burst', style: 'border-radius:50%;background:radial-gradient(circle,rgba(255,230,200,0.9),transparent 65%)' });
    el.style.left = `${(a.x + b.x) / 2}px`;
    el.style.top = `${(a.y + b.y) / 2}px`;
    arrows.append(el);
  };

  // ---- 主人公の選択 ----
  const heroChoose = (): Promise<CharId | null> => new Promise((resolve) => {
    let left = ARROW.pressMs;
    let done = false;
    const finish = (v: CharId | null) => {
      if (done) return;
      done = true;
      clearInterval(iv);
      heroBtns.forEach((b) => { b.disabled = true; });
      timer.textContent = '';
      resolve(v);
    };
    heroBtns.forEach((b) => {
      const k = Number(b.dataset.k);
      if (k >= st.top.length) return;
      b.disabled = false;
      b.onclick = () => {
        heroBtns.filter((x) => x.dataset.k === b.dataset.k).forEach((x) => x.classList.add('on'));
        lampEl.get('hero')?.classList.add('on');
        Sound.beep(660, { dur: 0.06, volume: 0.6 });
        finish(st.top[k]);
      };
    });
    timer.textContent = `${Math.ceil(left / 1000)}`;
    const iv = setInterval(() => {
      left -= 250;
      timer.textContent = `${Math.max(0, Math.ceil(left / 1000))}`;
      if (left <= 0) finish(null);
    }, 250);
  });

  const rounds: ArrowRound[] = [];
  const leader = st.leader;
  const roundKeys = ['round1', 'round2', 'round3'] as const;
  try {
    for (let r = 0; r < 3; r++) {
      arrows.replaceChildren();
      seatEl.forEach((el) => el.classList.remove('hit', 'mutual', 'zero'));
      lampEl.forEach((el) => el.classList.remove('on'));
      receiver?.classList.remove('glow');
      heroBtns.forEach((b) => b.classList.remove('on'));
      const p = st.prompts[r];
      roundTag.textContent = `${r + 1}回戦`;
      theme.textContent = '';
      if (hand) await say(leader, `${r + 1}回戦！`);
      else await sayLine(leader, ARROW_DATA.host[roundKeys[r]]);
      theme.textContent = p.text;
      theme.classList.remove('pop'); void theme.offsetWidth; theme.classList.add('pop');
      Sound.beep(988, { dur: 0.1, volume: 0.5, type: 'triangle' });
      await say(leader, hand ? ARROW_DATA.handRead.t.replace('{prompt}', p.text) : p.read);
      // NPC の一言（押す前）
      const rng = Rng.derive(s.seed, `arrowUi:${st.key}:${r}`);
      const talkers = seated.filter((id) => id !== 'hero' && styleLine(id, r === 2 ? 'pick3' : 'pick1'));
      // 押す：NPC はばらばらに押す（ランプだけ点く）
      void say(leader, hand ? 'せーので指をさすよ。向かいの誰か一人！' : ARROW_DATA.host.press.t, false);
      const npcPress = seated.filter((id) => id !== 'hero').map((id) => sleep(800 + rng.next() * 6000).then(() => { lampEl.get(id)?.classList.add('on'); Sound.beep(520 + rng.next() * 80, { dur: 0.03, volume: 0.25 }); }));
      heroPad.classList.add('on');
      root.classList.add('pressing');
      const heroPick = await heroChoose();
      heroPad.classList.remove('on');
      root.classList.remove('pressing');
      await Promise.race([Promise.all(npcPress), sleep(2500)]);
      seated.forEach((id) => lampEl.get(id)?.classList.add('on'));
      if (talkers.length) { const tk = rng.pick(talkers); await sayLine(tk, styleLine(tk, r === 2 ? 'pick3' : 'pick1')); }
      const rd = playRound(s, st, r, heroPick);
      rounds.push(rd);
      // せーの → 席の順に「ピ」と矢印
      await say(leader, hand ? ARROW_DATA.handSeeno.t : ARROW_DATA.host.seeno.t, false);
      receiver?.classList.add('glow');
      await sleep(900);
      const order = [...st.top, ...st.bottom];
      for (let i = 0; i < order.length; i++) {
        const from = order[i];
        const to = rd.picks[from];
        Sound.beep(hand ? 440 : 880 + i * 70, { dur: hand ? 0.08 : 0.11, volume: 0.7, type: hand ? 'triangle' : 'square' });
        seatEl.get(from)?.classList.add('fire');
        if (to) { void drawArrow(from, to); seatEl.get(to)?.classList.add('hit'); }
        await sleep(520);
        seatEl.get(from)?.classList.remove('fire');
      }
      await sleep(500);
      const got = new Map<CharId, number>();
      for (const v of Object.values(rd.picks)) if (v) got.set(v, (got.get(v) ?? 0) + 1);
      // 両思い
      if (rd.mutual.length) {
        for (const [a, b] of rd.mutual) { seatEl.get(a)?.classList.add('mutual'); seatEl.get(b)?.classList.add('mutual'); burst(a, b); }
        [0, 0.12, 0.24, 0.4].forEach((at, i) => Sound.beep([1319, 1568, 2093, 2637][i], { dur: 0.16, volume: 0.6, type: 'sine', at }));
        if (!hand) await sayLine(leader, ARROW_DATA.host.mutual);
      }
      const zero = seated.filter((id) => !got.get(id));
      zero.forEach((id) => seatEl.get(id)?.classList.add('zero'));
      // 一言：両思いの人 → 主人公に矢印をもらった人 → 0 本の人（最大 3 人）
      const said = new Set<CharId>();
      const react = async (id: CharId, k: Parameters<typeof styleLine>[1]) => {
        if (id === 'hero' || said.has(id) || said.size >= 3) return;
        const l = styleLine(id, k);
        if (!l) return;
        said.add(id);
        await sayLine(id, l);
      };
      for (const [a, b] of rd.mutual) { await react(a, 'mutual'); await react(b, 'mutual'); }
      if (heroPick) await react(heroPick, 'fromHero');
      const z = zero.filter((id) => id !== 'hero');
      if (z.length) await react(rng.pick(z), 'none');
      if (zero.includes('hero')) await say('narrator', '……自分には、矢印が1本も来なかった。');
    }
    arrows.replaceChildren();
    if (!hand) await sayLine(leader, ARROW_DATA.host.end);
    else await say(leader, '楽しかった！ 監獄棟でも、案外やれるもんだね。');
  } finally {
    closeLayer(layer);
  }
  return rounds;
}
