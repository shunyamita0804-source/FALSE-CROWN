/** 決勝の競技「ヒット&ブロー」の画面（docs/fin.md）。左が自分の金庫、右が相手の金庫。結果は、扉の太写しで 1 人ずつ見せる */
import { Sound, type SeName } from '../../audio/audio';
import { t } from '../../i18n/i18n';
import { HB_DIGITS, HB_SETS, type HbMove, type HbRow, type HbView } from '../../matches/fin_hb';
import { foe, type Side } from '../../matches/fin_util';
import { clear, h } from '../dom';
import { at, btn, burst, flash, img, pic, setPic, shake, type Host, type Part, type Seq } from './fin_kit';

export const HB_BG = { src: 'bg_vault', x: -120, y: -100, w: 1720 };
const GATE: [number, number][] = [[235, 229], [1245, 229]], SIZE = 324;
/** 隅の 4 本のかんぬき：出ている絵を 4 つに切って、1 本ずつ引っこませる */
const QUAD = ['0 0, 50% 0, 50% 50%, 0 50%', '50% 0, 100% 0, 100% 50%, 50% 50%', '50% 50%, 100% 50%, 100% 100%, 50% 100%', '0 50%, 50% 50%, 50% 100%, 0 100%'];
const PULL = [[1, 1], [-1, 1], [-1, -1], [1, -1]];

interface Gate { el: HTMLElement; bolts: HTMLElement[]; open: HTMLElement; reset(): void }
function gate(cx: number, cy: number, size: number): Gate {
  const bolts = QUAD.map((c) => img('gate_bolts', 'hb-bolt', `clip-path:polygon(${c})`)), open = img('gate_open', 'hb-open');
  const el = h('div', { class: 'hb-gate', style: at(cx - size / 2, cy - size / 2, size, size) }, img('gate', 'hb-body'), ...bolts, open);
  const reset = () => { bolts.forEach((b) => { b.style.opacity = '1'; b.style.transform = ''; }); open.style.opacity = '0'; };
  reset();
  return { el, bolts, open, reset };
}
const slots = (w: number, x: number, y: number) => {
  const e = Array.from({ length: HB_DIGITS }, (_, i) => h('b', { class: 'hb-d', style: `left:${[25.16, 41.88, 58.44, 75][i]}%` }));
  return { el: h('div', { class: 'hb-board', style: `${at(x, y, w)}--fs:${w * 0.105}px` }, img('hb_board'), ...e), e };
};
const marks = (r: { h: number; b: number }) => h('span', { class: 'hb-marks' }, img(r.h ? 'hb_hit' : 'hb_hit_off'), h('b', null, String(r.h)), h('small', null, t('fin.hb.hit')), img(r.b ? 'hb_blow' : 'hb_blow_off'), h('b', null, String(r.b)), h('small', null, t('fin.hb.blow')));
/** 数字ごとの当たり方：h＝数字も場所も合う、b＝数字は入っているが場所が違う。答えの手がかりになるので、自分の番号（自分には答えが見えている）への予想だけに使う */
const kindOf = (d: number[], secret: number[] | null | undefined, i: number) => (!secret ? '' : secret[i] === d[i] ? 'h' : secret.includes(d[i]) ? 'b' : 'o');
const row = (n: number, d: number[], r: { h: number; b: number }, secret?: number[] | null) => h('div', { class: `hb-row${r.h === HB_DIGITS ? ' full' : ''}` }, h('i', null, String(n)), h('span', { class: 'hb-ds' }, d.map((x, i) => h('b', { class: kindOf(d, secret, i) }, String(x)))), marks(r));
/** 印の意味。金のかんぬき＝ヒット、青い歯車＝ブロー */
const legend = (cls: string) => h('div', { class: `hb-legend ${cls}` }, img('hb_hit'), h('span', { class: 'h' }, t('fin.hb.isHit')), img('hb_blow'), h('span', { class: 'b' }, t('fin.hb.isBlow')));

export function hbPart(host: Host): Part<HbView> {
  const G = GATE.map(([x, y]) => gate(x, y, SIZE)) as [Gate, Gate];
  const mine = slots(330, 70, 396), theirs = slots(330, 1080, 396), input = slots(420, 460, 376);
  const setMarks = ([0, 1] as Side[]).map((p) => h('div', { class: 'hb-sets', style: at(GATE[p][0] - 130, 482, 260) }));
  const log = h('div', { class: 'hb-log' }), foeLog = h('div', { class: 'hb-foelog' }), guide = h('div', { class: 'hb-guide' });
  const npc = pic(host.who(1), 'think', 'hb-npc'), mood = h('div', { class: 'hb-mood' });
  const keys = h('div', { class: 'hb-keys' }), side = h('div', { class: 'hb-side' });
  const desk = h('div', { class: 'hb-desk' }, log, guide, input.el, keys, side);
  const show = h('div', { class: 'hb-show' });
  const el = h('div', { class: 'fn-part hb' }, G[0].el, G[1].el, mine.el, theirs.el, ...setMarks, foeLog, npc, mood, desk, show);

  const se = (n: SeName) => Sound.se(n);
  let v!: HbView, d: (number | null)[] = Array(HB_DIGITS).fill(null), memoOn = false, memo: number[] = Array(10).fill(0), seen = '', npcWait = 0, npcDone = 999, npcMove: HbMove | null = null;

  const keyEls = Array.from({ length: 10 }, (_, n) => {
    const k = h('button', { type: 'button', class: 'hb-key', 'data-key': String(n), 'aria-label': String(n) }, img('hb_key'), h('b', null, String(n)), h('i')) as HTMLButtonElement;
    k.addEventListener('pointerdown', () => press(n));
    return k;
  });
  keys.append(...keyEls);
  const okBtn = btn('', () => send(), { cls: 'hb-ok' });
  const delBtn = btn(t('fin.hb.del'), () => { let i = HB_DIGITS - 1; while (i >= 0 && d[i] === null) i--; if (i < 0) return; d[i] = null; se('cardSlide'); paint(); }, { kind: 'navy' });
  const memoBtn = btn(t('fin.hb.memo'), () => { memoOn = !memoOn; se('toggle'); paint(); }, { kind: 'navy', cls: 'hb-memo' });
  side.append(delBtn, memoBtn, okBtn);

  /** 入力は 4 つの枠ごとに持つ（ヒットは場所が大事なので、1 つ消しても残りの場所は動かさない） */
  const full = () => d.every((x) => x !== null), nextSlot = () => d.indexOf(null);
  const active = () => v && (v.phase === 'set' || v.phase === 'guess') && !v.sent[0];
  function press(n: number): void {
    if (!active()) return;
    if (memoOn) { memo[n] = (memo[n] + 1) % 3; se('tick'); paint(); return; }
    const at = d.indexOf(n), free = nextSlot();
    if (at >= 0) d[at] = null; else if (free >= 0) d[free] = n; else return;
    se('latch');
    paint();
  }
  // 枠を押すと、その数字だけ消える。空いた枠に、次に押した数字が入る
  input.e.forEach((e, i) => e.addEventListener('pointerdown', () => { if (!active() || d[i] === null) return; d[i] = null; se('cardSlide'); paint(); }));
  /** 前の予想を押すと、その 4 つを枠に写す */
  function copy(g: number[]): void { if (!active()) return; d = [...g]; se('latch'); paint(); }
  /** 予想には、出すまでの時間も付ける（2 人とも当てた回は、短い方の勝ち） */
  const move = (): HbMove => (v.phase === 'set' ? { t: 'secret', d: [...d] as number[] } : { t: 'guess', d: [...d] as number[], ms: host.ui.elapsed() });
  function send(): void {
    if (!active() || !full()) return;
    se('finBolt');
    host.ui.submit(move());
  }
  /** 入力の様子だけ描き直す */
  function paint(): void {
    const cur: (number | null)[] = active() ? d : v.sent[0] && v.guess && v.phase === 'guess' ? v.guess : v.phase === 'set' && v.secret ? v.secret : [];
    input.e.forEach((e, i) => { e.textContent = cur[i] === undefined || cur[i] === null ? '' : String(cur[i]); e.classList.toggle('next', active() && i === nextSlot()); });
    input.el.classList.toggle('locked', !active());
    keyEls.forEach((k, n) => {
      const on = active() && d.includes(n);
      const i = k.querySelector('img')!, src = img(memo[n] === 1 && !on ? 'hb_key_off' : on ? 'hb_key_on' : 'hb_key').getAttribute('src')!;
      if (i.getAttribute('src') !== src) i.setAttribute('src', src);
      k.classList.toggle('out', memo[n] === 1); k.classList.toggle('sure', memo[n] === 2); k.classList.toggle('on', on);
    });
    memoBtn.classList.toggle('on', memoOn);
    okBtn.disabled = !active() || !full();
    delBtn.disabled = !active() || d.every((x) => x === null);
    (okBtn.firstElementChild as HTMLElement).textContent = !v.sent[0] ? t(v.phase === 'set' ? 'fin.hb.okSet' : 'fin.hb.ok') : t('fin.hb.sent');
    desk.classList.toggle('wait', !active());
  }
  function logs(rows: HbRow[]): void {
    clear(log); clear(foeLog);
    log.append(h('h4', null, t('fin.hb.mylog', { name: host.name(1) }), h('small', null, t('fin.hb.copy'))), legend('in'), h('div', { class: `hb-rows${rows.length < 8 ? ' few' : ''}` }, rows.map((x, i) => { const e = row(i + 1, x.g[0], x.r[0]); e.classList.add('copy'); e.addEventListener('click', () => copy(x.g[0])); return e; }).slice(-14)));
    foeLog.append(h('h4', null, t('fin.hb.foelog', { name: host.name(1) })), h('div', { class: 'hb-rows' }, rows.map((x, i) => row(i + 1, x.g[1], x.r[1], v.secret ?? v.open?.[0])).slice(-5)));
    log.classList.toggle('empty', !rows.length); foeLog.classList.toggle('empty', !rows.length);
  }
  function static_(): void {
    const own = v.secret ?? v.open?.[0];
    mine.e.forEach((e, i) => { e.textContent = own?.[i] === undefined ? '' : String(own[i]); });
    if (v.phase !== 'setend' && v.phase !== 'over') theirs.e.forEach((e) => { e.textContent = v.phase === 'set' && !v.sent[1] ? '' : '？'; });
    setMarks.forEach((m, p) => { clear(m); m.append(...Array.from({ length: HB_SETS }, (_, k) => h('i', { class: k < v.sets[p as Side] ? 'on' : '' })), h('small', null, t('fin.hb.need', { n: HB_SETS }))); });
    const who = host.name(1);
    mood.textContent = v.phase === 'set' ? t(v.sent[1] ? 'fin.hb.foeSet' : 'fin.hb.foeSetting', { name: who }) : v.phase === 'guess' ? t(v.sent[1] ? 'fin.hb.foeSent' : 'fin.hb.foeThink', { name: who }) : '';
    mood.classList.toggle('done', v.sent[1] && (v.phase === 'set' || v.phase === 'guess'));
    guide.textContent = v.phase === 'set' ? t('fin.hb.guideSet') : v.phase === 'guess' && !v.log.length ? t('fin.hb.guide1') : '';
  }

  /** 扉の太写し：p の予想を、相手の扉で確かめる */
  async function attack(q: Seq, p: Side, r: HbRow, i: number): Promise<void> {
    const o = foe(p), res = r.r[p], g = gate(740, 268, 500), b = slots(560, 460, 514);
    const head = h('div', { class: `hb-head ${p ? 'r' : 'l'}` }, t(p ? 'fin.hb.foeTry' : 'fin.hb.myTry', { name: host.name(1), n: i + 1 }));
    const gears = Array.from({ length: res.b }, (_, k) => img('hb_blow', 'hb-gear', at(k % 2 ? 1066 : 294, 150 + (k >> 1) * 150, 120, 120)));
    const word = h('div', { class: 'hb-word' });
    // 1 回目と、3 本以上抜ける回はたっぷり見せる。ほかの回は、くり返しなので短くする
    const z = i === 0 || res.h >= 3 ? 1 : 0.55;
    clear(show);
    show.append(h('div', { class: 'hb-shade' }), g.el, b.el, head, ...gears, word);
    gears.forEach((x) => { x.style.opacity = '0'; }); word.style.opacity = '0';
    q.se('fhxOpen', 0.7);
    void q.play(show, [{ opacity: 0 }, { opacity: 1 }], 180);
    await q.play(g.el, [{ transform: 'scale(.72)' }, { transform: 'scale(1)' }], 380 * z);
    for (let k = 0; k < HB_DIGITS; k++) { b.e[k].textContent = String(r.g[p][k]); q.se('latch'); await q.play(b.e[k], [{ transform: 'translate(-50%,-50%) scale(2.4)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 }], 150 * z); await q.wait(60 * z); }
    await q.wait(260 * z);
    q.se('finDial');
    await q.play(g.el, [{ transform: 'rotate(0deg)' }, { transform: 'rotate(1.2deg)', offset: 0.3 }, { transform: 'rotate(-1deg)', offset: 0.7 }, { transform: 'rotate(0deg)' }], 620 * z);
    for (let k = 0; k < res.h; k++) {
      // 3 本目からは、次が動くまでの間を長く取る
      await q.wait([80, 160, 420, 900][k]);
      q.se('finBolt'); shake(q, g.el.parentElement!, 5 + k * 3, 260);
      const [dx, dy] = PULL[k];
      burst(q, show, 740 - dx * 190, 268 - dy * 190, { n: 10, r: 90, size: 7, ms: 460 });
      await q.play(g.bolts[k], [{ transform: 'none', opacity: 1 }, { transform: `translate(${dx * 9}%,${dy * 9}%)`, opacity: 1, offset: 0.7 }, { transform: `translate(${dx * 9}%,${dy * 9}%)`, opacity: 0 }], 240);
    }
    if (res.h === HB_DIGITS) {
      await q.wait(420);
      q.se('finVault');
      void q.play(g.open, [{ opacity: 0, transform: 'scale(1.02)' }, { opacity: 1, transform: 'scale(1.3)' }], 620);
      flash(q, host.box, '#ffe9b0', 900, 1); shake(q, host.root, 14, 620);
      burst(q, show, 740, 268, { n: 34, r: 420, ms: 1200, size: 13 });
      word.classList.add('big'); word.textContent = t('fin.hb.open');
      await q.play(word, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(2.6)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)' }], 420);
      G[o].open.style.opacity = '1';
      setPic(npc, host.who(1), p ? 'smile' : 'surprise');
      await q.wait(1500);
    } else {
      if (res.h) await q.wait(180);
      for (const x of gears) { q.se('finGear'); await q.play(x, [{ opacity: 0, transform: 'scale(.4) rotate(-160deg)' }, { opacity: 1, transform: 'scale(1) rotate(0deg)' }], 260 * z); }
      if (!res.h && !res.b) q.se('locked');
      word.textContent = res.h || res.b ? t('fin.hb.result', { h: res.h, b: res.b }) : t('fin.hb.none');
      // 1回目だけ、ヒットとブローの意味をその場で添える。自分の番号への予想は、どの数字がどちらかも枠の色で見せる
      if (i === 0 && (res.h || res.b)) word.append(legend('big'));
      const own = v.secret ?? v.open?.[0];
      if (p === 1) b.e.forEach((x, k) => { const c = kindOf(r.g[1], own, k); if (c !== 'h' && c !== 'b') return; x.classList.add(`is-${c}`); b.el.append(h('em', { class: `hb-tag ${c}`, style: `left:${x.style.left}` }, t(c === 'h' ? 'fin.hb.hit' : 'fin.hb.blow'))); });
      await q.play(word, [{ opacity: 0, transform: 'translate(-50%,-50%) scale(1.6)' }, { opacity: 1, transform: 'translate(-50%,-50%) scale(1)' }], 240);
      if (p === 0 && res.h === 3) { setPic(npc, host.who(1), 'wary'); host.say(1, 'hb.close'); } else if (p === 1 && res.h === 3) { setPic(npc, host.who(1), 'smirk'); host.say(1, 'hb.almost'); }
      await q.wait(z < 1 ? 750 : i === 0 && (res.h || res.b) ? 2400 : 1050);
    }
  }
  async function reveal(q: Seq): Promise<void> {
    const i = v.log.length - 1, r = v.log[i];
    logs(v.log.slice(0, -1));
    await q.wait(250);
    await attack(q, 0, r, i);
    if (r.r[0].h === HB_DIGITS) {
      const n = h('div', { class: 'fn-line', style: 'top:640px' }, t('fin.hb.both', { name: host.name(1) }));
      show.append(n);
      await q.wait(1500);
    }
    await attack(q, 1, r, i);
    await q.play(show, [{ opacity: 1 }, { opacity: 0 }], 200);
    clear(show);
    logs(v.log);
    const done = r.r[0].h === HB_DIGITS || r.r[1].h === HB_DIGITS;
    if (!done) await q.wait(120);
    await host.ready();
    if (!q.dead) host.next();
  }
  async function setEnd(q: Seq): Promise<void> {
    const p = v.past[v.past.length - 1], w = p.winner, last = v.log[v.log.length - 1], both = !!last?.ms && last.r.every((r) => r.h === HB_DIGITS);
    logs(v.log);
    clear(show);
    const boards = ([0, 1] as Side[]).map((k) => slots(520, k ? 800 : 160, 300));
    const names = ([0, 1] as Side[]).map((k) => h('div', { class: `hb-opname ${k ? 'r' : 'l'}`, style: at(k ? 800 : 160, 250, 520) }, t('fin.hb.secretOf', { name: host.name(k) })));
    const big = h('div', { class: 'hb-setwin', style: 'opacity:0' }, both ? h('small', null, t('fin.hb.fast')) : null, w === null ? t('fin.hb.draw') : t(host.who(w) === 'hero' ? 'fin.hb.setMine' : 'fin.hb.setFoe', { name: host.name(1), n: v.no }));
    // 2 人とも当てた回だけ、回答時間を並べて見せる
    const times = both ? ([0, 1] as Side[]).map((k) => h('div', { class: `hb-time${w === k ? ' win' : ''}`, style: `${at(k ? 800 : 160, 446, 520)}opacity:0` }, t('fin.hb.time', { s: (last.ms![k] / 1000).toFixed(1) }))) : [];
    show.append(h('div', { class: 'hb-shade' }), ...names, ...boards.map((b) => b.el), ...times, big);
    await q.play(show, [{ opacity: 0 }, { opacity: 1 }], 260);
    for (const k of [0, 1] as Side[]) {
      for (let i = 0; i < HB_DIGITS; i++) { boards[k].e[i].textContent = String(p.secret[k][i]); q.se('latch'); await q.play(boards[k].e[i], [{ transform: 'translate(-50%,-50%) rotateX(90deg)' }, { transform: 'translate(-50%,-50%) rotateX(0deg)' }], 150); }
      await q.wait(200);
    }
    theirs.e.forEach((e, i) => { e.textContent = String(p.secret[1][i]); });
    for (const x of times) { q.se('chip'); await q.play(x, [{ opacity: 0, transform: 'scale(1.6)' }, { opacity: 1, transform: 'scale(1)' }], 260); await q.wait(350); }
    await q.wait(250);
    q.se(w === 0 ? 'fhxWin' : w === 1 ? 'fhxLose' : 'fhxSame');
    static_();
    await q.play(big, [{ opacity: 0, transform: 'translateX(-50%) scale(1.8)' }, { opacity: 1, transform: 'translateX(-50%) scale(1)' }], 360);
    if (w !== null) burst(q, show, 740, 520, { n: 22, r: 320 });
    if (w === 0) host.say(1, 'hb.lost'); else if (w === 1) host.say(1, 'hb.won');
    await q.wait(2300);
    await q.play(show, [{ opacity: 1 }, { opacity: 0 }], 240);
    clear(show);
    await host.ready();
    if (!q.dead) host.next();
  }

  return {
    bg: HB_BG, el,
    update(nv) {
      const old = v as HbView | undefined;
      v = nv;
      const key = `${v.phase}:${v.serial}`;
      if (key !== seen) {
        seen = key;
        if (v.phase === 'set' || v.phase === 'guess') {
          d = Array(HB_DIGITS).fill(null); npcWait = 0;
          if (v.phase === 'set') { memo = Array(10).fill(0); memoOn = false; }
          G.forEach((g) => { if (v.phase === 'set' || g.open.style.opacity !== '1') g.reset(); });
          // 予想は始めに決めておき、その回答時間が来たら出す
          npcMove = v.phase === 'guess' && !v.sent[1] ? host.think(1) as HbMove : null;
          npcDone = npcMove?.t === 'guess' && npcMove.ms !== undefined ? npcMove.ms / 1000 : 5 + Math.random() * 7;
          logs(v.log);
          setPic(npc, host.who(1), 'think');
        } else if (v.phase === 'reveal') host.run(reveal);
        else if (v.phase === 'setend') host.run(setEnd);
      }
      if (v.phase === 'set' && v.sent[1] && !old?.sent[1]) { se('finBolt'); setPic(npc, host.who(1), 'normal'); }
      if (v.phase === 'guess' && v.sent[1] && old && !old.sent[1] && old.phase === 'guess') { se('latch'); setPic(npc, host.who(1), 'smirk'); }
      if (v.phase !== 'reveal' && v.phase !== 'setend') static_();
      paint();
      host.ui.timeoutMove = () => (active() && full() ? move() : undefined);
    },
    tick() {
      if (!v || (v.phase !== 'set' && v.phase !== 'guess') || v.sent[1]) return;
      npcWait += 0.2;
      // 主人公が先に出したら、待たせすぎない
      if (v.sent[0]) npcDone = Math.min(npcDone, npcWait + 1.4);
      if (npcWait >= npcDone) { npcDone = 999; host.npc(1, npcMove ?? host.think(1)); }
    },
  };
}
