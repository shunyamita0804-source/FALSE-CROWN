/**
 * アロー・ナイト（仮）の専用画面（12-03 本人の作り直し指示）。
 * 真上から見た長い卓に、男女が上下に向かい合って座る。卓の上には真ん中の装置だけを置き、ボタンの丸は出さない。
 * お題 2 問。それぞれ男性のターン → 女性のターン。せーので、真ん中の装置から点が 1 つずつ「ピッ」と進み、選ばれた人へ届く。
 * 点は同じターンの全員の分が同時に進むので、誰が送ったかは分からない。見えるのは、誰が何本もらったかと、最後に明かす両思いの組だけ。
 * 台詞の時は、話す人の立ち絵（胸から上）を下に出す。
 * 絵は UI 担当の納品 FALSE_CROWN_UI_1203_5（public/assets/ui/arrow/、12-03 受領）。素材が無い時は CSS の仮の見た目で動く。
 */
import { h, openLayer, closeLayer, uiScale, type Layer } from './dom';
import { bust, face, setBust } from './art';
import { assetUrl } from '../assets/registry';
import { Sound } from '../audio/audio';
import { fillNames } from '../data/characters';
import { lineText } from '../i18n/data';
import { shortName } from '../core/state';
import { ARROW, ARROW_DATA, arrowCounts, arrowSides, finishRound, npcPicks, styleLine, type ArrowLine, type ArrowRound, type ArrowSetup } from '../core/arrowNight';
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

export async function arrowScreen(s: GameState, st: ArrowSetup): Promise<ArrowRound[]> {
  const seated = [...st.top, ...st.bottom];
  const hand = st.mode === 'hand';
  const sides = arrowSides(s, st);
  const heroSide: 'm' | 'f' = s.hero.gender;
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
  const capName = h('div', { class: 'an-cap-name' });
  const capText = h('div', { class: 'an-cap-text' });
  const caption = h('div', { class: 'an-cap' }, h('div', { class: 'an-cap-body' }, capName, capText), h('div', { class: 'an-cap-next' }, '▼'));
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
  const device = hand ? h('div', { class: 'an-box' }, h('span', null, 'BOX')) : h('div', { class: 'an-receiver' });
  const plate = h('div', { class: `an-plate${st.wing === 'prison' ? ' wood' : ''}` }, device);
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
      '--an-receiver': 'ar_receiver', '--an-receiver-glow': 'ar_receiver_glow', '--an-ring': 'ar_seat_ring', '--an-ring-lit': 'ar_seat_ring_lit', '--an-beam': 'ar_arrow_body',
    };
    for (const [k, n] of Object.entries(vars)) { const u = A(n); if (u) root.style.setProperty(k, `url("${u}")`); }
  }
  root.style.setProperty('--an-cols', String(nCols));
  const layer: Layer = openLayer(root, { pausesClock: true, name: 'arrow' });

  // ---- 一言の窓（押すと次へ）と立ち絵 ----
  let advance: (() => void) | null = null;
  caption.addEventListener('click', () => advance?.());
  const say = async (who: CharId | 'narrator', text: string, opts: { wait?: boolean; expr?: string } = {}) => {
    caption.classList.add('on');
    capName.textContent = who === 'narrator' ? '' : who === 'hero' ? s.hero.name : shortName(s, who);
    capText.textContent = fillText(s, text);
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
    if (opts.wait === false) return;
    caption.classList.add('wait');
    await new Promise<void>((r) => { advance = r; setTimeout(r, 4200); });
    advance = null;
    caption.classList.remove('wait');
  };
  const quiet = () => { caption.classList.remove('on'); portrait.classList.remove('on'); };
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
    const o = rel(device);
    const list = rng.shuffle(from.filter((id) => picks[id]).map((id) => ({ from: id, to: picks[id]! })));
    // 同じ人へ向かう点は、少しずつ弧をずらして本数が分かるようにする
    const byTo = new Map<CharId, number>();
    const trails = list.map((a) => {
      const k = byTo.get(a.to) ?? 0;
      byTo.set(a.to, k + 1);
      return { ...a, k };
    }).map((a) => {
      const n = byTo.get(a.to)!;
      const t = edgeOf(a.to);
      const dx = t.x - o.x, dy = t.y - o.y, len = Math.hypot(dx, dy) || 1;
      const off = (a.k - (n - 1) / 2) * 60;
      const cx = (o.x + t.x) / 2 - (dy / len) * off, cy = (o.y + t.y) / 2 + (dx / len) * off;
      const at = (u: number) => ({ x: (1 - u) ** 2 * o.x + 2 * (1 - u) * u * cx + u * u * t.x, y: (1 - u) ** 2 * o.y + 2 * (1 - u) * u * cy + u * u * t.y });
      // 曲線を細かく刻んで、等間隔の点にする（装置の縁から、相手の丸の手前まで）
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
    root.classList.add('flying');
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
    root.classList.remove('flying');
    if (trails.length) Sound.beep(hand ? 440 : 1047, { dur: 0.14, volume: 0.45, type: 'triangle' });
    await sleep(450);
    fx.querySelectorAll('.an-dot').forEach((d) => d.classList.add('old'));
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
  const roundKeys = ['round1', 'round2'] as const;
  try {
    for (let r = 0; r < st.prompts.length; r++) {
      fx.replaceChildren();
      counts.clear();
      seatEl.forEach((el) => el.classList.remove('hit', 'mutual', 'zero', 'pressed'));
      cntEl.forEach((el) => { el.textContent = ''; el.classList.remove('on', 'pop'); });
      heroBtns.forEach((b) => b.classList.remove('on'));
      const p = st.prompts[r];
      const last = r === st.prompts.length - 1;
      roundTag.textContent = `${r + 1}回戦`;
      theme.textContent = '';
      if (hand) await say(leader, last ? '最後のお題！' : `${r + 1}回戦！`);
      else await sayLine(leader, ARROW_DATA.host[roundKeys[r]] ?? null, 'smile');
      theme.textContent = p.text;
      theme.classList.remove('pop'); void theme.offsetWidth; theme.classList.add('pop');
      Sound.beep(988, { dur: 0.1, volume: 0.5, type: 'triangle' });
      await say(leader, hand ? ARROW_DATA.handRead.t.replace('{prompt}', p.text) : p.read);
      const rng = Rng.derive(s.seed, `arrowUi:${st.key}:${r}`);
      const talkers = seated.filter((id) => id !== 'hero' && styleLine(id, last ? 'pick3' : 'pick1'));
      if (talkers.length) { const tk = rng.pick(talkers); await sayLine(tk, styleLine(tk, last ? 'pick3' : 'pick1')); }
      const picks = npcPicks(s, st, r);
      // 男性のターン → 女性のターン
      for (const g of ['m', 'f'] as const) {
        const side = g === 'm' ? sides.men : sides.women;
        roundTag.textContent = `${r + 1}回戦　${g === 'm' ? '男性' : '女性'}のターン`;
        if (hand) await say(leader, g === 'm' ? 'まずは男子から！ 紙に書いて、箱に入れてね。' : '次は女子！');
        else await sayLine(leader, g === 'm' ? ARROW_DATA.host.turnM : ARROW_DATA.host.turnF);
        quiet();
        await banner(`${g === 'm' ? '男性' : '女性'}のターン`);
        if (g === heroSide) {
          void say(leader, hand ? '向かいの誰か一人の名前を書いてね！' : ARROW_DATA.host.press.t, { wait: false });
          const npcs = npcPress(side, rng, 6000);
          heroPad.classList.add('on');
          root.classList.add('pressing');
          picks.hero = await heroChoose();
          heroPad.classList.remove('on');
          root.classList.remove('pressing');
          await Promise.race([npcs, sleep(2500)]);
        } else {
          await say('narrator', `（${g === 'm' ? '男性' : '女性'}たちが、向かいの席を選んでいる）`, { wait: false });
          await npcPress(side, rng, 2200);
          await sleep(300);
        }
        side.forEach((id) => seatEl.get(id)?.classList.add('pressed'));
        await say(leader, hand ? ARROW_DATA.handSeeno.t : ARROW_DATA.host.seeno.t, { wait: false });
        device.classList.add('glow');
        await sleep(700);
        quiet();
        await fly(side, picks, hand ? COLOR.hand : COLOR[g], rng);
        device.classList.remove('glow');
        side.forEach((id) => seatEl.get(id)?.classList.remove('pressed'));
      }
      const rd = finishRound(st, r, picks);
      rounds.push(rd);
      // 両思い：ここで初めて、組だけが明かされる
      await sleep(400);
      if (rd.mutual.length) {
        for (const [a, b] of rd.mutual) await beam(a, b);
        await sayLine(leader, hand ? { t: '両思い、出た！', v: '' } : ARROW_DATA.host.mutual, 'smile');
      } else await say('narrator', '……両思いは、出なかった。');
      const got = arrowCounts(rd);
      const zero = seated.filter((id) => !got.get(id));
      zero.forEach((id) => seatEl.get(id)?.classList.add('zero'));
      // 一言：両思いの人 → 主人公の矢印が届いた人（送り主は分からない）→ 0 本の人（最大 3 人）
      const said = new Set<CharId>();
      const react = async (id: CharId, k: Parameters<typeof styleLine>[1], expr?: string) => {
        if (id === 'hero' || said.has(id) || said.size >= 3) return;
        const l = styleLine(id, k);
        if (!l) return;
        said.add(id);
        await sayLine(id, l, expr);
      };
      for (const [a, b] of rd.mutual) { await react(a, 'mutual', 'smile'); await react(b, 'mutual', 'smile'); }
      if (picks.hero) await react(picks.hero, 'fromHero');
      const z = zero.filter((id) => id !== 'hero');
      if (z.length) await react(rng.pick(z), 'none');
      const mine = got.get('hero') ?? 0;
      await say('narrator', mine ? `……自分には、矢印が${mine}本来た。誰からかは分からない。` : '……自分には、矢印が1本も来なかった。');
    }
    fx.replaceChildren();
    if (!hand) await sayLine(leader, ARROW_DATA.host.end, 'smile');
    else await say(leader, '楽しかった！ 監獄棟でも、案外やれるもんだね。');
  } finally {
    closeLayer(layer);
  }
  return rounds;
}
