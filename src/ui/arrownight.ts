/**
 * アロー・ナイト（仮）の専用画面（12-03 本人の作り直し指示）。
 * 真上から見た長い卓に、男女が上下に向かい合って座る。卓の上には点の矢印だけを出す（ボタンの丸や装置は出さない）。
 * お題 4 問。奇数問は男性、偶数問は女性が選ぶ。せーので、選んだ人の前から相手の前へ点が 1 つずつ「ピッ」と進む（片側 4 本を一斉に）。
 * 誰が誰を選んだかは見える。2・4 問目の後に、続く 2 問で選び合った組（両思い）を金の光の帯で知らせる。
 * 台詞の時は、話す人の立ち絵（胸から上）を出す。
 * 絵は UI 担当の納品 FALSE_CROWN_UI_1203_5（public/assets/ui/arrow/、12-03 受領）。素材が無い時は CSS の仮の見た目で動く。
 */
import { h, openLayer, closeLayer, uiScale, type Layer } from './dom';
import { bgUrl, bust, face, setBust } from './art';
import { assetUrl } from '../assets/registry';
import { Sound } from '../audio/audio';
import { lineClip } from '../audio/voice';
import { fillNames } from '../data/characters';
import { lineText } from '../i18n/data';
import { shortName } from '../core/state';
import { ARROW, ARROW_DATA, arrowAboutText, arrowChoosers, arrowCounts, arrowTurn, endPlan, finishRound, markSaid, mutualPlan, newVoices, npcPicks, hostLine, quietFirst, reactPlan, styleLine, type ArrowLine, type ArrowReact, type ArrowRound, type ArrowSetup } from '../core/arrowNight';
import type { CharId } from '../data/characters';
import type { GameState } from '../core/types';
import { Rng } from '../core/rng';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const fillText = (s: GameState, str: string) => fillNames(lineText(str)).replace(/\{player\}/g, s.hero.name);

/** 点の色：男性のターンは青、女性のターンは金、主人公の送った点は白（主人公だけが自分の点を知っている） */
const COLOR = { m: '#8fd0ff', f: '#f3c98b', hero: '#ffffff', hand: '#f2ecdc', handHero: '#ffe9a8' };
/** 点の間隔（px）と、1 歩の時間（ms）。画面を押すと早送り */
const DOT_GAP = 24;
const STEP_MS = 75;
const STEP_FAST = 28;

/** リアクションの時の顔 */
const REACT_FACE: Partial<Record<ArrowReact['key'], string>> = { picked: 'smile', pickedL: 'smile', popular: 'smile', fromHero: 'smile', tease: 'smile', missed: 'wary', none: 'wary' };
/** 台詞が照れ隠し・突き放しの人は、笑顔にしない（ヘレナ） */
const reactFace = (r: ArrowReact): string => (r.id === 'npc_15_helena' ? 'normal' : REACT_FACE[r.key] ?? 'normal');

export async function arrowScreen(s: GameState, st: ArrowSetup): Promise<ArrowRound[]> {
  const seated = [...st.top, ...st.bottom];
  const hand = st.mode === 'hand';
  const nCols = st.wing === 'prison' ? Math.max(st.top.length, st.bottom.length) : ARROW.seats;
  const seatEl = new Map<CharId, HTMLElement>();
  const cntEl = new Map<CharId, HTMLElement>();
  const heroBtns: HTMLButtonElement[] = [];

  const A = (n: string) => assetUrl(`ui/arrow/${n}`);
  const art = !!A('ar_table_living');
  const theme = h('div', { class: 'an-theme' }, '');
  const roundTag = h('div', { class: 'an-round' }, '');
  const timer = h('div', { class: 'an-timer' }, '');
  const fx = h('div', { class: 'an-arrows' });
  const turnBanner = h('div', { class: 'an-turn' }, '');
  const capName = h('span');
  const capAbout = h('span', { class: 'an-cap-about' });
  const capText = h('div', { class: 'an-cap-text' });
  const caption = h('div', { class: 'an-cap' }, h('div', { class: 'an-cap-body' }, h('div', { class: 'an-cap-name' }, capName, capAbout), capText), h('div', { class: 'an-cap-next' }, '▼'));
  const portrait = bust('npc_09_asahina', 'normal', 'an-bust');

  const seatCell = (id: CharId, i: number, row: 'top' | 'bottom', n: number) => {
    const cnt = h('span', { class: 'an-cnt' }, '');
    cntEl.set(id, cnt);
    const el = h('div', { class: `an-seat ${row}${id === 'hero' ? ' me' : ''}` },
      h('div', { class: 'an-ring' }, face(id, 'an-face'), h('div', { class: 'an-num' }, String(i + 1)), cnt, h('i', { class: 'an-mark' })),
      h('div', { class: 'an-name' }, id === 'hero' ? s.hero.name : shortName(s, id)));
    el.dataset.col = String((nCols - n) / 2 + i);
    seatEl.set(id, el);
    return el;
  };
  const topRow = h('div', { class: 'an-row top' }, ...st.top.map((id, i) => seatCell(id, i, 'top', st.top.length)));
  const botRow = h('div', { class: 'an-row bottom' }, ...st.bottom.map((id, i) => seatCell(id, i, 'bottom', st.bottom.length)));
  // 卓の上は点の矢印だけにする（本人 12-03「矢印が飛ぶ時は矢印だけの演出に」）。せーのでは卓の縁が光る
  const plate = h('div', { class: `an-plate${st.wing === 'prison' ? ' wood' : ''}` });
  // 主人公の手元：向かいの人の番号ボタン（席の顔を押しても選べる）
  const heroPad = h('div', { class: 'an-pad' }, ...st.top.map((id, k) => {
    const b = h('button', { class: 'an-padbtn', type: 'button', disabled: true }, h('b', null, String(k + 1)), face(id, 'sm'), h('span', null, shortName(s, id))) as HTMLButtonElement;
    b.dataset.k = String(k);
    heroBtns.push(b);
    return b;
  }));
  const board = h('div', { class: 'an-board' }, topRow, plate, botRow, fx, turnBanner);
  const standing = st.standing ? h('div', { class: 'an-standing' }, face(st.standing, 'sm'), h('span', null, `${shortName(s, st.standing)}（${st.standing === st.leader ? '司会' : '見物'}）`)) : null;
  const emblem = A('ar_emblem');
  const root = h('div', { class: `overlay solid an-ov${st.wing === 'prison' ? ' prison' : ''}${hand ? ' hand' : ''}${art ? ' an-art' : ''}` },
    h('div', { class: 'an-head' }, h('div', { class: 'an-logo' }, emblem ? h('img', { src: emblem, alt: '' }) : null, h('span', null, hand ? 'アロー・ナイト（手作り版）' : 'ARROW NIGHT')), roundTag, theme, timer),
    board, standing, portrait, heroPad, caption);
  if (art) {
    const vars: Record<string, string> = {
      '--an-table': st.wing === 'prison' ? 'ar_table_prison' : 'ar_table_living', '--an-theme': hand ? 'ar_paper_theme' : 'ar_theme_board',
      '--an-ring': 'ar_seat_ring', '--an-ring-lit': 'ar_seat_ring_lit', '--an-beam': 'ar_arrow_body',
    };
    for (const [k, n] of Object.entries(vars)) { const u = A(n); if (u) root.style.setProperty(k, `url("${u}")`); }
  }
  // 生活棟のリビングの夜の背景（建物②_1204_1）。真ん中に卓が重なるので、少し暗くして卓と席を浮かせる
  // 奈落棟は夜の独房の廊下（12-25。前は開会式の舞台が出ていた）
  const livingBg = bgUrl(st.wing !== 'prison' ? 'arrow_bg_living' : 'prison_night');
  if (livingBg) root.style.background = `linear-gradient(rgba(4,5,11,0.28), rgba(4,5,11,0.5)), url("${livingBg}") center / cover no-repeat #0b0806`;
  root.style.setProperty('--an-cols', String(nCols));
  const layer: Layer = openLayer(root, { pausesClock: true, name: 'arrow' });

  // ---- 一言の窓（押すと次へ）と立ち絵 ----
  let advance: (() => void) | null = null;
  caption.addEventListener('click', () => advance?.());
  const say = async (who: CharId | 'narrator', text: string, opts: { wait?: boolean; expr?: string; about?: string } = {}) => {
    // 前の人の声を止めてから次へ（押して進めた時に、声だけ前の台詞が続かないように）
    Sound.stopVoice();
    caption.classList.add('on');
    capName.textContent = who === 'narrator' ? '' : who === 'hero' ? s.hero.name : shortName(s, who);
    capAbout.textContent = opts.about ?? '';
    capText.textContent = fillText(s, text);
    seatEl.forEach((el, id) => el.classList.toggle('talk', id === who));
    if (who === 'narrator') portrait.classList.remove('on');
    else {
      setBust(portrait, who, opts.expr ?? 'normal');
      // 話す人の席を隠さないように、席が左半分なら右に、右半分なら左に出す
      const col = Number(seatEl.get(who)?.dataset.col ?? -1);
      const right = col >= 0 && col < nCols / 2;
      portrait.classList.toggle('right', right);
      portrait.classList.toggle('left', !right);
      portrait.classList.add('on');
    }
    // 録音済みの台詞は声も鳴らし、声が長い時は読み終えるまで待つ
    const clip = who !== 'narrator' && who !== 'hero' ? lineClip(who, text) : null;
    let stretch: ((sec: number) => void) | null = null;
    if (clip) Sound.voice(clip.url, clip.gain, { duck: true, onStart: (sec) => stretch?.(sec) });
    if (opts.wait === false) return;
    caption.classList.add('wait');
    await new Promise<void>((r) => {
      advance = r;
      let t = setTimeout(r, 4200);
      stretch = (sec) => { if (sec * 1000 + 700 > 4200) { clearTimeout(t); t = setTimeout(r, sec * 1000 + 700); } };
    });
    stretch = null;
    advance = null;
    // 押して次へ進めたら、前の人の声は止める（2026-12-22 本人）
    if (clip) Sound.stopVoice();
    caption.classList.remove('wait');
  };
  const quiet = () => { caption.classList.remove('on'); portrait.classList.remove('on'); seatEl.forEach((el) => el.classList.remove('talk')); };
  const sayLine = (who: CharId, l: ArrowLine | null, expr?: string) => (l ? say(who, l.t, { expr }) : Promise.resolve());
  const banner = async (text: string) => {
    turnBanner.textContent = text;
    turnBanner.classList.remove('pop'); void turnBanner.offsetWidth; turnBanner.classList.add('pop');
    await sleep(900);
  };

  // ---- 座標（画面全体が拡大・縮小されているので、見た目の座標を論理座標に戻す） ----
  const rel = (el: Element) => {
    const k = uiScale() || 1;
    const b = board.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return { x: (r.left - b.left + r.width / 2) / k, y: (r.top - b.top + r.height / 2) / k, rad: r.width / 2 / k };
  };
  const ringOf = (id: CharId) => rel(seatEl.get(id)!.querySelector('.an-ring')!);
  /** 席の前の卓の縁（点と光の帯はここで止め、名前や顔に重ねない） */
  const edgeOf = (id: CharId) => {
    const k = uiScale() || 1;
    const b = board.getBoundingClientRect();
    const r = plate.getBoundingClientRect();
    const top = st.top.includes(id);
    const inset = plate.clientTop + 16;
    return { x: ringOf(id).x, y: top ? (r.top - b.top) / k + inset : (r.bottom - b.top) / k - inset, rad: 0 };
  };

  // ---- 点の矢印：真ん中の装置から、同じターンの全員の分が同時に 1 歩ずつ進む ----
  let fast = false;
  board.addEventListener('click', () => { if (root.classList.contains('flying')) fast = true; });
  const counts = new Map<CharId, number>();
  const bump = (id: CharId) => {
    const n = (counts.get(id) ?? 0) + 1;
    counts.set(id, n);
    const c = cntEl.get(id)!;
    c.textContent = String(n);
    c.classList.remove('pop'); void c.offsetWidth; c.classList.add('on', 'pop');
    seatEl.get(id)?.classList.add('hit');
  };
  const fly = async (from: CharId[], picks: Partial<Record<CharId, CharId | null>>, sideColor: string, rng: Rng) => {
    const list = from.filter((id) => picks[id]).map((id) => ({ from: id, to: picks[id]! }));
    void rng;
    // 同じ人へ向かう点は、少しずつ弧をずらして本数が分かるようにする
    const byTo = new Map<CharId, number>();
    const trails = list.map((a) => {
      const k = byTo.get(a.to) ?? 0;
      byTo.set(a.to, k + 1);
      return { ...a, k };
    }).map((a) => {
      const n = byTo.get(a.to)!;
      const o = edgeOf(a.from);
      const t = edgeOf(a.to);
      const dx = t.x - o.x, dy = t.y - o.y, len = Math.hypot(dx, dy) || 1;
      const off = (a.k - (n - 1) / 2) * 60;
      const cx = (o.x + t.x) / 2 - (dy / len) * off, cy = (o.y + t.y) / 2 + (dx / len) * off;
      const at = (u: number) => ({ x: (1 - u) ** 2 * o.x + 2 * (1 - u) * u * cx + u * u * t.x, y: (1 - u) ** 2 * o.y + 2 * (1 - u) * u * cy + u * u * t.y });
      // 曲線を細かく刻んで、等間隔の点にする（選んだ人の前の卓の縁から、相手の前の卓の縁まで）
      const pts: { x: number; y: number }[] = [];
      let prev = at(0), acc = 0;
      for (let i = 1; i <= 200; i++) {
        const p = at(i / 200);
        acc += Math.hypot(p.x - prev.x, p.y - prev.y);
        prev = p;
        const dTo = Math.hypot(p.x - t.x, p.y - t.y), dFrom = Math.hypot(p.x - o.x, p.y - o.y);
        if (dTo < 4) break;
        if (dFrom > o.rad + 6 && acc >= DOT_GAP) { pts.push(p); acc = 0; }
      }
      const color = a.from === 'hero' ? (hand ? COLOR.handHero : COLOR.hero) : sideColor;
      return { ...a, pts, i: 0, color, end: at(1) };
    });
    // 前の問の点は薄くして残す（この問の点だけをはっきり見せる）
    fx.querySelectorAll('.an-dot').forEach((d) => d.classList.add('old'));
    root.classList.add('flying');
    list.forEach((a) => seatEl.get(a.from)?.classList.add('fire'));
    fast = false;
    let step = 0;
    while (trails.some((tr) => tr.i < tr.pts.length)) {
      for (const tr of trails) {
        if (tr.i >= tr.pts.length) continue;
        const p = tr.pts[tr.i++];
        const last = tr.i >= tr.pts.length;
        const dot = h('i', { class: `an-dot${last ? ' tip' : ''}${tr.from === 'hero' ? ' mine' : ''}`, style: `left:${p.x}px;top:${p.y}px;--c:${tr.color}` });
        if (last) dot.style.transform = `translate(-50%,-50%) rotate(${Math.atan2(tr.end.y - p.y, tr.end.x - p.x)}rad)`;
        fx.append(dot);
        if (last) bump(tr.to);
      }
      if (hand) { if (step % 2 === 0) Sound.beep(620, { dur: 0.05, volume: 0.35, type: 'triangle' }); }
      else Sound.beep(1568 + (step % 2) * 90, { dur: 0.035, volume: 0.32, type: 'square' });
      step++;
      await sleep(fast ? STEP_FAST : STEP_MS);
    }
    seatEl.forEach((el) => el.classList.remove('fire'));
    root.classList.remove('flying');
    if (trails.length) Sound.beep(hand ? 440 : 1047, { dur: 0.14, volume: 0.45, type: 'triangle' });
    await sleep(450);
  };
  // 両思いの組だけ、2 人の間に光の帯を渡す
  const beam = async (a: CharId, b: CharId) => {
    const p = edgeOf(a), q = edgeOf(b);
    const dx = q.x - p.x, dy = q.y - p.y, len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    const x0 = p.x, y0 = p.y;
    const L = len;
    const el = h('div', { class: 'an-beam', style: `left:${x0}px;top:${y0}px;transform:rotate(${Math.atan2(uy, ux)}rad)` });
    fx.append(el);
    await sleep(16);
    el.style.width = `${L}px`;
    const u = A('ar_match_burst');
    const bu = u ? h('img', { class: 'an-burst', src: u, alt: '' }) : h('div', { class: 'an-burst', style: 'border-radius:50%;background:radial-gradient(circle,rgba(255,230,200,0.9),transparent 65%)' });
    bu.style.left = `${(p.x + q.x) / 2}px`;
    bu.style.top = `${(p.y + q.y) / 2}px`;
    await sleep(380);
    fx.append(bu);
    seatEl.get(a)?.classList.add('mutual');
    seatEl.get(b)?.classList.add('mutual');
    [0, 0.12, 0.24, 0.4].forEach((at, i) => Sound.beep([1319, 1568, 2093, 2637][i], { dur: 0.16, volume: 0.55, type: 'sine', at }));
    await sleep(700);
  };

  // ---- 押す ----
  const heroChoose = (): Promise<CharId | null> => new Promise((resolve) => {
    let left = ARROW.pressMs;
    let done = false;
    const topSeats = st.top.map((id) => seatEl.get(id)!);
    const finish = (v: CharId | null) => {
      if (done) return;
      done = true;
      clearInterval(iv);
      heroBtns.forEach((b) => { b.disabled = true; });
      topSeats.forEach((el) => { el.classList.remove('pickable'); el.onclick = null; });
      timer.textContent = '';
      resolve(v);
    };
    const pick = (k: number) => {
      heroBtns[k]?.classList.add('on');
      seatEl.get('hero')?.classList.add('pressed');
      Sound.beep(660, { dur: 0.06, volume: 0.6 });
      finish(st.top[k]);
    };
    heroBtns.forEach((b) => { b.disabled = false; b.onclick = () => pick(Number(b.dataset.k)); });
    topSeats.forEach((el, k) => { el.classList.add('pickable'); el.onclick = (e) => { e.stopPropagation(); pick(k); }; });
    timer.textContent = `${Math.ceil(left / 1000)}`;
    const iv = setInterval(() => {
      left -= 250;
      timer.textContent = `${Math.max(0, Math.ceil(left / 1000))}`;
      if (left <= 0) finish(null);
    }, 250);
  });
  /** NPC がばらばらに押す（押した印だけが点く） */
  const npcPress = (ids: CharId[], rng: Rng, spread: number) => Promise.all(ids.filter((id) => id !== 'hero').map((id) =>
    sleep(400 + rng.next() * spread).then(() => { seatEl.get(id)?.classList.add('pressed'); Sound.beep(520 + rng.next() * 80, { dur: 0.03, volume: 0.25 }); })));

  const rounds: ArrowRound[] = [];
  const leader = st.leader;
  /** エミリーが装置を持っている絵（人物_1204_1）。ボタンの箱で遊ぶ時（生活棟）だけ。ほかの人・手作り版はふだんの表情 */
  const box = (expr: string, other?: string) => (!hand && leader === 'npc_09_asahina' ? expr : other);
  const roundKeys = ['round1', 'round2', 'round3', 'round4'] as const;
  const pairCounts = new Map<CharId, number>();
  const voices = newVoices(st);
  try {
    for (let q = 0; q < st.prompts.length; q++) {
      const g = arrowTurn(q);
      const choosers = arrowChoosers(s, st, q);
      const pairStart = q % 2 === 0;
      if (pairStart) {
        // 組の始まり（1・3 問目）：前の組の点と数を消す
        fx.replaceChildren();
        counts.clear();
        pairCounts.clear();
        seatEl.forEach((el) => el.classList.remove('hit', 'mutual', 'zero', 'pressed'));
        cntEl.forEach((el) => { el.textContent = ''; el.classList.remove('on', 'pop'); });
      }
      heroBtns.forEach((b) => b.classList.remove('on'));
      seatEl.forEach((el) => el.classList.remove('pressed'));
      const p = st.prompts[q];
      const last = p.r === 3;
      const who = g === 'm' ? '男性' : '女性';
      roundTag.textContent = `${q + 1}問目　${who}が選ぶ`;
      theme.textContent = '';
      if (hand) await say(leader, q === st.prompts.length - 1 ? '最後の問題！' : `${q + 1}問目！`);
      else await sayLine(leader, hostLine(leader, roundKeys[q]), box('arrow_present', 'smile'));
      theme.textContent = p.text;
      theme.classList.remove('pop'); void theme.offsetWidth; theme.classList.add('pop');
      Sound.beep(988, { dur: 0.1, volume: 0.5, type: 'triangle' });
      await say(leader, hand ? ARROW_DATA.handRead.t.replace('{prompt}', p.text) : p.read, { expr: box('arrow_explain') });
      if (hand) await say(leader, g === 'm' ? '男子、指さしてね！' : '女子、指さしてね！');
      else await sayLine(leader, g === 'm' ? hostLine(leader, 'turnM') : hostLine(leader, 'turnF'), box('arrow_explain'));
      quiet();
      await banner(`${who}が選ぶ`);
      const rng = Rng.derive(s.seed, `arrowUi:${st.key}:${q}`);
      const k = last ? 'pick3' : 'pick1';
      const talkers = choosers.filter((id) => id !== 'hero' && styleLine(id, k));
      // 選ぶ前の一言（まだ話していない人から）
      const tk = quietFirst(voices, talkers, rng)[0];
      if (tk) { markSaid(voices, tk, k); await sayLine(tk, styleLine(tk, k, hand)); }
      const picks = npcPicks(s, st, q);
      if (choosers.includes('hero')) {
        void say(leader, hand ? '向かいの誰か一人、決めた？' : hostLine(leader, 'press').t, { wait: false, expr: box('arrow_excited') });
        const npcs = npcPress(choosers, rng, 6000);
        heroPad.classList.add('on');
        root.classList.add('pressing');
        picks.hero = await heroChoose();
        heroPad.classList.remove('on');
        root.classList.remove('pressing');
        await Promise.race([npcs, sleep(2500)]);
      } else {
        await say('narrator', `（${who}たちが、向かいの席を選んでいる）`, { wait: false });
        await npcPress(choosers, rng, 2200);
        await sleep(300);
      }
      choosers.forEach((id) => seatEl.get(id)?.classList.add('pressed'));
      await say(leader, hand ? ARROW_DATA.handSeeno.t : hostLine(leader, 'seeno').t, { wait: false, expr: box('arrow_excited') });
      plate.classList.add('glow');
      await sleep(700);
      quiet();
      await fly(choosers, picks, hand ? COLOR.hand : COLOR[g], rng);
      plate.classList.remove('glow');
      choosers.forEach((id) => seatEl.get(id)?.classList.remove('pressed'));
      const rd = finishRound(st, q, picks, rounds[q - 1]);
      rounds.push(rd);
      for (const [id, n] of arrowCounts(rd)) pairCounts.set(id, (pairCounts.get(id) ?? 0) + n);
      const react = async (r: ArrowReact, expr?: string) => {
        const l = styleLine(r.id, r.key, hand);
        if (!l) return;
        markSaid(voices, r.id, r.key);
        await say(r.id, l.t, { expr, about: arrowAboutText(s, r) });
      };
      let teased: ArrowReact[] = [];
      // 組の終わり（2・4 問目）：互いに選び合った組を光で知らせる
      if (!pairStart) {
        await sleep(300);
        if (rd.mutual.length) {
          for (const [a, b] of rd.mutual) await beam(a, b);
          const plan = mutualPlan(st, rd, voices, rng);
          if (plan.host) await sayLine(leader, hand ? { t: '両思い、出た！', v: '' } : hostLine(leader, 'mutual'), box('arrow_excited', 'smile'));
          for (const r of plan.own) await react(r, r.id === 'npc_15_helena' ? 'surprise' : 'smile');
          teased = plan.tease;
          for (const r of teased) await react(r, reactFace(r));
        } else await say('narrator', '……両思いは、出なかった。');
        const zero = seated.filter((id) => !pairCounts.get(id));
        zero.forEach((id) => seatEl.get(id)?.classList.add('zero'));
      }
      // 周りのリアクション：男性 1 人・女性 1 人（core/arrowNight.ts の reactPlan）
      for (const r of reactPlan(s, st, rounds, q, voices, rng, teased)) await react(r, reactFace(r));
      if (!pairStart && !pairCounts.get('hero')) await say('narrator', '……自分には、矢印が1本も来なかった。');
      quiet();
    }
    fx.replaceChildren();
    // 終わった後の感想（男女 1 人ずつ）→ 進行役の締め
    for (const r of endPlan(s, st, voices, Rng.derive(s.seed, `arrowEnd:${st.key}`))) { const l = styleLine(r.id, 'end', hand); if (l) { markSaid(voices, r.id, 'end'); await sayLine(r.id, l, reactFace({ ...r, key: 'picked' })); } }
    if (!hand) await sayLine(leader, hostLine(leader, 'end'), box('arrow_present', 'smile'));
    else await say(leader, '楽しかった！ 奈落棟でも、案外やれるもんだね。');
  } finally {
    closeLayer(layer);
  }
  return rounds;
}
