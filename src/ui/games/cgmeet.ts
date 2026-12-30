/**
 * クラウン・ゲートの会議の画面（2026-12-23 本人 OK の見本 /mnt/project-files/meeting_mock_1223/ の形）。
 *
 * - 相方が卓の向こう、手前に奥行きのある卓。卓の上は赤・青・白の 3 面で、丸い席の数が定員。
 * - 話に合わせて顔が卓の上を動く。台詞はふだんの大きい枠で 1 箱 1 文、押して次へ。
 * - 段階は「情報 → 読み → 作戦 → 決定」。最後に作戦の紙へ「決定」の印。
 * - 相方が言う事は matches/cgmeet.ts（卓に出た話だけから読む）。会議中も時間は進む。
 * 画面は 844×390 で組み、丸ごと拡大縮小する。
 */
import { Sound } from '../../audio/audio';
import { assetUrl } from '../../assets/registry';
import { gateLine, gateName } from '../../core/day1proto';
import type { CharId, NpcId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { capOf, GATES, ptsOf, type BoardVerdict, type CgView, type Gate } from '../../matches/cg';
import { deskLine, depthOf, easygoing, planFor, readingOf, tableOf, targetOf, type Claim, type Levels, type Table, type Terms } from '../../matches/cgmeet';
import type { AiCtx } from '../../matches/types';
import { faceUrl, portraitUrl } from '../art';
import { closeLayer, closeX, h, openLayer, type Child, type Layer } from '../dom';
import './cgmeet.css';

/** 仲間に頼んだ誘導 */
export interface MeetHelp { m: NpcId; x: CharId; to: Gate; offer: number }
/** ラウンドの間だけ覚えておく事（会議を開き直しても続きから話す） */
export interface MeetMemory {
  /** 卓に出した話 */
  shown: Claim[];
  /** 食い違っている人への、相方の読み */
  read: Partial<Record<CharId, Gate>>;
  /** 食い違いにもう触れた人 */
  split: Set<CharId>;
  /** 卓に出した受付の情報 */
  levels?: Levels;
  helps: MeetHelp[];
  /** 自分が引き受けた誘導 */
  guides: { x: CharId; to: Gate }[];
  /** 受付の話を持ちかけた */
  deskAsked: boolean;
  /** 最後に別れた理由（戻った時の一言に使う） */
  away: 'gather' | 'desk' | null;
  visits: number;
  /** もう話を出した仲間 */
  spoke: Set<CharId>;
}
export const newMemory = (): MeetMemory => ({ shown: [], read: {}, split: new Set(), helps: [], guides: [], deskAsked: false, away: null, visits: 0, spoke: new Set() });

export interface GateMeetCtx {
  view: () => CgView;
  round: number;
  live: () => boolean;
  /** 締切までのミリ秒 */
  left: () => number;
  nm: (id: CharId) => string;
  ctxOf: (m: CharId) => AiCtx;
  arrived: () => NpcId[];
  coming: () => NpcId[];
  mem: MeetMemory;
  heroClaims: () => Claim[];
  mateClaims: (m: NpcId) => Claim[];
  /** 仲間に、聞いた話を出してもらう */
  pool: (m: NpcId) => void;
  /** 主人公の聞いた話を、仲間に伝える */
  tell: (m: NpcId, c: Claim) => void;
  /** 受付で聞いた混み具合（本人が聞いた物だけ） */
  deskOf: (p: CharId) => Levels | undefined;
  shareDesk: (from: CharId, to: CharId) => void;
  verdict: (m: NpcId, terms: Terms) => BoardVerdict;
  propose: (terms: Terms) => boolean;
  /** 話がまとまらない仲間とは、このラウンドは別々に動く（席を立って戻る） */
  part: (m: NpcId) => void;
  decided: () => Terms | null;
  free: (m: NpcId, x: CharId) => boolean;
  askHelp: (m: NpcId, x: CharId, to: Gate) => boolean;
  helpReport: (hp: MeetHelp) => 'wait' | 'ok' | 'mid' | 'ng';
  /** 仲間に受付へ行ってもらう（断ることもある） */
  sendDesk: (m: NpcId) => boolean;
  canSendDesk: (m: NpcId) => boolean;
  heroCanDesk: () => boolean;
  /** 主人公が受付へ行く（仲間は会議室で待つ） */
  heroDesk: () => void;
  /** 手分けして聞きに行く。返り値は仲間が聞く相手 */
  gather: (mates: NpcId[]) => Record<string, CharId[]>;
  verdictLine: (m: CharId, v: BoardVerdict) => string;
  onOpen: (close: () => void) => void;
}
export type MeetResult = 'done' | 'cancel' | 'gather' | 'desk' | 'sent';

/* ---------- 卓の座標（844×390 の画面。CSS の perspective と同じ計算で、立っている物の位置を出す） ---------- */
const W = 844, H = 390;
const TB = { l: 22, t: -40, w: 800, h: 356, d: 900, px: 422, py: 195, r: 69 };
const MX: Record<Gate, number> = { red: 35, blue: 288, white: 541 };
const proj = (u: number, v: number): [number, number] => {
  const a = (TB.r * Math.PI) / 180, y0 = v - TB.h, y = y0 * Math.cos(a), f = TB.d / (TB.d - y0 * Math.sin(a));
  return [TB.px + (TB.l + u - TB.px) * f, TB.py + (TB.t + TB.h + y - TB.py) * f];
};
/** 面の中の i 番目の席（定員ぶんが先、あふれた人は席の外） */
const SEATS: Record<number, [number, number][]> = {
  1: [[1, 0]], 2: [[0.3, 0], [1.65, 0]], 3: [[0, 0], [1, 0], [2, 0]], 4: [[0.3, 0], [1.65, 0], [0.3, 1], [1.65, 1]], 5: [[0, 0], [1, 0], [2, 0], [0.5, 1], [1.5, 1]],
};
const EXTRA: Record<number, [number, number][]> = {
  1: [[0, 1], [1, 1], [2, 1]], 2: [[0, 1], [1, 1], [2, 1]], 3: [[0, 1], [1, 1], [2, 1]], 4: [[0.98, 0.5], [2.3, 0.5], [-0.35, 0.5]], 5: [[2.4, 1], [-0.4, 1]],
};
const GRID: [number, number][] = [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]];
function seatUV(g: Gate, cap: number, i: number): [number, number] {
  const list = cap === Infinity ? GRID : [...(SEATS[cap] ?? GRID), ...(EXTRA[cap] ?? [])];
  const [a, b] = i < list.length ? list[i] : [((i - list.length) % 3) + 0.5, 0.5 + 0.3 * Math.floor((i - list.length) / 3)];
  return [MX[g] + 46 + a * 74, 113 + b * 112];
}

const meetImg = (id: CharId, mood: string) => assetUrl(`characters/${id}/meet_${mood}`) ?? assetUrl(`characters/${id}/meet_normal`) ?? portraitUrl(id, mood);
/** 1 箱に 1 文（続きは押してから）。文の後ろの記号だけの切れ端は前の文に付ける */
export function sentences(s: string): string[] {
  const out: string[] = [];
  for (const p of s.match(/[^。！？!?]+[。！？!?]*/gu) ?? [s]) {
    const x = p.trim();
    if (!x) continue;
    if (out.length && !/[\p{L}\p{N}]/u.test(x)) out[out.length - 1] += ` ${x}`; else out.push(x);
  }
  return out;
}

class Closed extends Error {}

export function openGateMeeting(c: GateMeetCtx): Promise<MeetResult> {
  return new Promise((resolve) => {
    const conf = c.view().conf[c.round];
    const mem = c.mem;
    let closed = false;
    let team: CharId[] = ['hero'];
    let terms: Partial<Record<CharId, Gate>> = {};
    let who: NpcId | null = null;
    let lit: CharId[] = [];
    let litGate: Gate | undefined;
    let next: (() => void) | null = null;
    const pend = new Set<() => void>();

    // ---- 画面の骨 ----
    const img = h('img', { alt: '' });
    const pt = h('div', { class: 'gm-pt' }, img);
    const tb = h('div', { class: 'gm-tb' }, h('div', { class: 'gm-face', style: `background-image:url(${assetUrl('ui/v11/meeting/gm_table')})` }));
    const cam = h('div', { class: 'gm-cam' }, tb);
    const ov = h('div', { class: 'gm-ov' });
    const ttl = h('div', { class: 'gm-ttl' });
    const tm = h('div', { class: 'gm-tm' });
    const fo = h('div', { class: 'gm-fo' });
    const tray = h('div', { class: 'gm-tray' });
    const hb = h('div', { class: 'gm-hb' });
    const cmd = h('div', { class: 'gm-cmd' });
    const txt = h('div', { class: 'gm-txt' });
    const box = h('div', { class: 'gm-box' }, txt);
    const name = h('div', { class: 'gm-name' });
    const nx = h('div', { class: 'gm-nx' }, '▼');
    const low = h('div', { class: 'gm-low' });
    const room = assetUrl('ui/v11/meeting/gm_room');
    const st = h('div', { class: 'gm-st' }, h('div', { class: 'gm-wall', style: `background-image:url(${room})` }), pt, cam, ov, fo, tray, hb, cmd, box, name, nx, low, ttl, tm);
    const root = h('div', { class: 'gm' }, h('div', { class: 'gm-back', style: `background-image:url(${room})` }), st);
    const x = closeX(t('strat.closeMenu'), () => finish('cancel'), 'gm-x');
    st.append(x);
    const fit = () => {
      const w = root.clientWidth || 1558, hh = root.clientHeight || 720;
      const k = Math.min(w / W, hh / H);
      st.style.transform = `translate(${(w - W * k) / 2}px,${(hh - H * k) / 2}px) scale(${k})`;
    };

    function finish(r: MeetResult): void {
      if (closed) return;
      closed = true;
      clearInterval(iv);
      window.removeEventListener('resize', fit);
      closeLayer(layer);
      for (const f of [...pend]) f();
      resolve(r);
    }
    const alive = () => { if (closed) throw new Closed(); };
    /** 会議を閉じたら、待っている所も全部ほどける */
    const hold = <T,>(run: (done: (v: T) => void) => void) => new Promise<T | undefined>((res) => {
      const end = () => { pend.delete(end); res(undefined); };
      pend.add(end);
      run((v) => { pend.delete(end); res(v); });
    }).then((v) => { alive(); return v as T; });
    const nap = (ms: number) => hold<void>((done) => window.setTimeout(() => done(), ms));

    // ---- 台詞 ----
    const face = (id: CharId, cls = '') => h('img', { class: cls, src: faceUrl(id), alt: c.nm(id) });
    const talkOn = (on: boolean) => { for (const e of [box, name, nx]) e.hidden = !on; };
    const show = (id: NpcId, mood: string) => {
      const src = meetImg(id, mood);
      if (img.getAttribute('src') !== src) { img.setAttribute('src', src); pt.classList.remove('hop'); void pt.offsetWidth; pt.classList.add('hop'); }
      pt.classList.remove('off');
      pt.classList.toggle('in', mood === 'think' || mood === 'wary');
      who = id;
    };
    const tap = () => hold<void>((done) => { nx.hidden = false; next = () => { next = null; nx.hidden = true; Sound.se('page'); done(); }; });
    const clearAsk = () => { cmd.replaceChildren(); low.replaceChildren(); hb.replaceChildren(); };
    const sayText = async (id: NpcId, text: string, mood = 'normal') => {
      for (const s of sentences(text)) {
        clearAsk();
        talkOn(true);
        show(id, mood);
        name.className = 'gm-name';
        name.replaceChildren(c.nm(id));
        txt.textContent = s;
        await tap();
      }
    };
    const say = (id: NpcId, key: string, vars: Record<string, string | number> = {}, mood = 'normal') => sayText(id, gateLine(id, key, vars, c.round), mood);
    const me = async (key: string, vars: Record<string, string | number> = {}) => {
      clearAsk();
      talkOn(true);
      pt.classList.add('off');
      name.className = 'gm-name me';
      name.replaceChildren(face('hero'), c.nm('hero'));
      txt.textContent = t(key, vars);
      await tap();
    };
    interface Opt<T> { v: T; text: string; sub?: string; gold?: boolean; off?: boolean }
    const optBtn = <T,>(o: Opt<T>, done: (v: T) => void) => {
      const b = h('button', { class: `gm-c${o.gold ? ' g' : ''}`, type: 'button' }, h('span', null, o.text), o.sub ? h('small', null, o.sub) : null);
      b.disabled = !!o.off;
      b.addEventListener('click', (e) => { e.stopPropagation(); if (closed) return; Sound.se('select'); done(o.v); });
      return b;
    };
    /** 選ぶ間も、台詞の枠は消さない */
    const menu = async <T,>(opts: Opt<T>[], left?: Opt<T> | null): Promise<T> => {
      pt.classList.remove('off');
      if (who) { name.className = 'gm-name'; name.replaceChildren(c.nm(who)); if (last) txt.textContent = last; }
      nx.hidden = true;
      const v = await hold<T>((done) => {
        cmd.replaceChildren(...opts.map((o) => optBtn(o, done)));
        hb.replaceChildren(...(left ? [optBtn(left, done)] : []));
      });
      clearAsk();
      return v;
    };
    let last = '';
    let recap = '';
    const keep = () => { last = txt.textContent ?? ''; };

    // ---- 卓 ----
    const others = c.view().players.filter((p) => p !== 'hero');
    let tbl: Table = tableOf([], []);
    const toks = new Map<CharId, HTMLElement>();
    const signs = new Map<Gate, HTMLElement>();
    const order = new Map<CharId, number>();
    let seq = 0;
    for (const g of GATES) {
      const cap = capOf(conf, g);
      const mat = h('div', { class: `gm-mat g-${g}`, 'data-g': g, style: `left:${MX[g] - 7}px` });
      if (cap !== Infinity) for (let i = 0; i < cap; i++) { const [sx, sy] = seatUV(g, cap, i); mat.append(h('div', { class: 'gm-seat', style: `left:${sx - MX[g] + 3}px;top:${sy - 30}px` })); }
      tb.append(mat);
      const [px, py] = proj(MX[g] + 119, 56);
      const sg = h('div', { class: `gm-sign g-${g}`, style: `left:${px}px;top:${py}px` });
      signs.set(g, sg);
      ov.append(sg);
    }
    const spotOf = (p: CharId): { g: Gate | null; st: string } => {
      if (team.includes(p)) return { g: terms[p] ?? null, st: 'us' };
      const r = tbl.rows.find((y) => y.x === p);
      if (!r || !r.by.length) return { g: null, st: '' };
      if (r.guess) return { g: r.guess, st: r.read ? 'guess' : '' };
      return { g: r.by[r.by.length - 1].gate, st: 'gap' };
    };
    const place = () => {
      tbl = tableOf(mem.shown, others.filter((p) => !team.includes(p)), mem.read);
      const all: CharId[] = [...others, 'hero'];
      const at = new Map(all.map((p) => [p, spotOf(p)]));
      for (const p of all) if (at.get(p)!.g && !order.has(p)) order.set(p, ++seq); else if (!at.get(p)!.g) order.delete(p);
      const inGate = (g: Gate) => all.filter((p) => at.get(p)!.g === g).sort((a, b) => order.get(a)! - order.get(b)!);
      const loose = all.filter((p) => !at.get(p)!.g && !team.includes(p));
      const step = Math.min(31, 250 / Math.max(1, loose.length));
      for (const p of all) {
        let e = toks.get(p);
        if (!e) {
          e = h('button', { class: 'gm-tk', type: 'button', 'data-p': p }, face(p), h('span', null, c.nm(p)));
          e.addEventListener('click', (ev) => { if (!mem.shown.some((q) => q.about === p) || !cmd.childElementCount) return; ev.stopPropagation(); slips(p); });
          toks.set(p, e);
          ov.append(e);
        }
        const s = at.get(p)!;
        let px: number, py: number;
        if (s.g) {
          const i = inGate(s.g).indexOf(p);
          [px, py] = proj(...seatUV(s.g, capOf(conf, s.g), i));
          e.style.zIndex = String(Math.round(py));
          e.classList.toggle('out', i >= capOf(conf, s.g));
        } else {
          const i = loose.indexOf(p);
          [px, py] = i < 0 ? [p === 'hero' ? 450 : 394, 300] : [78 + i * step, 144];
          e.classList.remove('out');
        }
        e.style.left = `${px}px`;
        e.style.top = `${py}px`;
        e.classList.toggle('hid', !s.g && team.includes(p));
        for (const k of ['us', 'guess', 'gap']) e.classList.toggle(k, s.st === k);
        e.classList.toggle('tr', !s.g);
        e.classList.toggle('lit', lit.includes(p));
      }
      tray.textContent = loose.length ? t('cgm.tray', { n: loose.length }) : '';
      for (const g of GATES) {
        const n = inGate(g).length, cap = capOf(conf, g), sg = signs.get(g)!;
        const lv = mem.levels?.[g as 'red' | 'blue'];
        sg.classList.toggle('over', n > cap);
        const kids: Child[] = [h('b', null, gateName(g)), h('i', null, `${ptsOf(conf, g)}${t('cg.ptsUnit')}`), h('i', null, cap === Infinity ? t('cgm.free', { n }) : t(n > cap ? 'cgm.over' : 'cgm.cap', { n, cap })), lv && !(lv === 'room' && n >= cap) ? h('em', { class: lv }, t(`cgm.lv.${lv}`)) : null];
        sg.replaceChildren(...(kids.filter(Boolean) as Node[]));
        tb.querySelector(`.gm-mat[data-g=${g}]`)!.classList.toggle('lit', litGate === g);
      }
    };
    const light = (ps: CharId[] = [], g?: Gate) => { lit = ps; litGate = g; place(); };
    const slips = (p: CharId) => {
      const r = tbl.rows.find((y) => y.x === p);
      if (!r?.by.length) return;
      const seen = new Set<Gate>();
      const pick = r.by.filter((b) => (seen.has(b.gate) ? false : (seen.add(b.gate), true))).slice(0, 2);
      const kids: Node[] = [h('div', { class: 'nm' }, t('cgm.dest', { name: c.nm(p) }))];
      pick.forEach((b, i) => {
        if (i) kids.push(h('div', { class: 'gm-ne' }, '≠'));
        kids.push(h('div', { class: 'gm-sl' }, b.teller === p ? t('cgm.heardBy', { src: c.nm(b.src) }) : t('cgm.heardFrom', { src: c.nm(b.src), who: c.nm(b.teller) }), h('b', { class: `g-${b.gate}` }, t('cgm.goes', { gate: gateName(b.gate) }))));
      });
      fo.replaceChildren(...kids);
    };
    const jump = (p: CharId) => { const e = toks.get(p); if (!e) return; e.classList.remove('jump'); void e.offsetWidth; e.classList.add('jump'); };
    const put = async (cl: Claim, ms = 230) => {
      mem.shown = [...mem.shown.filter((q) => !(q.about === cl.about && q.src === cl.src && q.teller === cl.teller)), cl];
      place();
      jump(cl.about);
      Sound.se('chip');
      await nap(ms);
    };
    const score = () => {
      const v = c.view();
      const rows = v.rows;
      const mine = rows.find((r) => r.id === 'hero')!;
      const pr = who ? rows.find((r) => r.id === who) : undefined;
      const line = (r: typeof mine, cls = '') => [h('span', { class: cls }, t('cgm.rank', { n: r.rank })), h('span', { class: cls }, c.nm(r.id)), h('b', { class: cls }, `${r.total}${t('cg.ptsUnit')}`)];
      const list = [rows[0], ...(pr && pr !== rows[0] ? [pr] : []), ...(mine !== rows[0] ? [mine] : [])].sort((a, b) => a.rank - b.rank);
      fo.replaceChildren(h('div', { class: 'gm-sl pt' }, h('div', { class: 'gm-sc' }, list.flatMap((r) => line(r, r === mine || r === pr ? 'me' : '')))));
    };

    const STEPS = ['info', 'read', 'plan', 'done'] as const;
    const step = (n: number) => { ttl.replaceChildren(h('span', null, t('cgm.title', { n: c.round + 1 })), ...STEPS.map((k, i) => h('i', { class: i === n ? 'now' : '' }, t(`cgm.step.${k}`)))); };
    const tick = () => {
      if (!c.live()) { finish('cancel'); return; }
      const s = Math.max(0, Math.ceil(c.left() / 1000));
      tm.replaceChildren(t('cgm.left'), h('b', null, `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`));
      tm.classList.toggle('low', s <= 60);
    };

    // ---- 会話の流れ ----
    const mates = () => team.filter((m): m is NpcId => m !== 'hero');
    /** まだ卓に出していない、主人公の聞いた話（同じ人の同じ行き先は 1 つに。本人から聞いた方を残す） */
    const handLeft = () => {
      const out: Claim[] = [];
      for (const q of c.heroClaims()) {
        if (team.includes(q.about) || team.includes(q.teller) || mem.shown.some((o) => o.src === 'hero' && o.about === q.about && o.gate === q.gate)) continue;
        const k = out.findIndex((o) => o.about === q.about && o.gate === q.gate);
        if (k < 0) out.push(q); else if (q.teller === q.about) out[k] = q;
      }
      return out;
    };
    const heroDeskLeft = () => !!c.deskOf('hero') && !mem.levels;
    const handN = () => handLeft().length + (heroDeskLeft() ? 1 : 0);
    const sayDesk = async (m: NpcId) => {
      if (!mem.levels) return;
      const d = deskLine(mem.levels);
      light([], d.gate);
      await say(m, d.key, { gate: gateName(d.gate) }, d.key === 'mt_crowd' ? 'wary' : 'smile');
      light();
    };
    /** 席に着いた仲間が、聞いた話を出す */
    const seat = async (m: NpcId): Promise<boolean> => {
      if (!team.includes(m)) { team = [...team, m]; mem.shown = mem.shown.filter((q) => q.about !== m); }
      c.pool(m);
      const news = c.mateClaims(m).filter((q) => !team.includes(q.about) && !mem.shown.some((o) => o.src === m && o.about === q.about && o.gate === q.gate));
      const lv = !mem.levels ? c.deskOf(m) : undefined;
      if (!news.length && !lv) return false;
      const back = mem.away !== null || mem.spoke.has(m);
      await say(m, back ? 'mt_back' : 'mt_start', {}, back ? 'smile' : 'normal');
      mem.spoke.add(m);
      for (const q of news) await put(q);
      if (lv) { mem.levels = lv; c.shareDesk(m, 'hero'); for (const o of mates()) if (o !== m) c.shareDesk(m, o); place(); await sayDesk(m); }
      return true;
    };
    /** 食い違い・混み具合・点数を、相方が読む。short の時は食い違いだけ */
    const reading = async (m: NpcId, short = false) => {
      const v = c.view();
      let beats = readingOf(m, conf, tbl, { round: v.round, rounds: v.rounds, rows: v.rows }, mem.levels, mem.split);
      if (short) beats = beats.filter((b) => b.key === 'mt_split' || b.key === 'mt_dk' || b.key.startsWith('mt_read'));
      for (const b of beats) {
        fo.replaceChildren();
        light(b.lit, b.litGate);
        if (b.key === 'mt_split' && b.name) { mem.split.add(b.name); slips(b.name); } else if (b.read) slips(b.read.x);
        if (b.score) score();
        await say(m, b.key, { ...b.vars, ...(b.name ? { name: c.nm(b.name) } : {}), ...(b.gate ? { gate: gateName(b.gate) } : {}) }, b.mood);
        if (b.read) { mem.read[b.read.x] = b.read.gate; light([b.read.x]); jump(b.read.x); Sound.se('chip'); await nap(420); }
      }
      fo.replaceChildren();
      light();
    };
    /** 手元の情報を、1 つずつ（または全部）卓へ出す */
    const hand = async (m: NpcId) => {
      let first = true;
      while (handN()) {
        const list = handLeft();
        const desk = heroDeskLeft();
        talkOn(false);
        type V = 'all' | 'end' | 'desk' | Claim;
        const v = await hold<V>((done) => {
          const nt = (val: V, kids: Child[]) => { const b = h('button', { class: 'gm-nt', type: 'button' }, kids); b.addEventListener('click', (e) => { e.stopPropagation(); done(val); }); return b; };
          low.replaceChildren(h('div', { class: 'q' }, t('cgm.hand')),
            h('div', { class: 'gm-nts' },
              desk ? nt('desk', [h('img', { class: 'sq', src: assetUrl('ui/icons/piece_gold') ?? '', alt: '' }), t('cgm.atDesk'), h('b', null, t('cgm.crowd'))]) : null,
              list.map((q) => nt(q, [face(q.about), c.nm(q.about), h('b', { class: `g-${q.gate}` }, t('cgm.goes', { gate: gateName(q.gate) }))]))),
            h('div', { class: 'gm-lowbtn' }, optBtn<V>({ v: 'all', text: t('cgm.all'), gold: true }, done), optBtn<V>({ v: 'end', text: t('cgm.end') }, done)));
        });
        low.replaceChildren();
        if (v === 'end') break;
        first = false;
        const give = async (q: Claim, ms?: number) => { for (const o of mates()) c.tell(o, q); await put(q, ms); };
        const openDesk = async () => { mem.levels = c.deskOf('hero'); for (const o of mates()) c.shareDesk('hero', o); place(); Sound.se('chip'); await sayDesk(m); };
        if (v === 'desk') { await openDesk(); if (tbl.rows.some((r) => r.conflict && !r.read)) { mem.split.clear(); await reading(m, true); } continue; }
        if (v === 'all') { for (const q of list) await give(q, 170); if (desk) await openDesk(); } else { slips(v.about); await give(v); slips(v.about); }
        await reading(m, true);
      }
      fo.replaceChildren();
      talkOn(true);
      return !first;
    };

    /** 情報集めの相談。返り値は、会議を続けるか */
    const collect = async (m: NpcId, start: boolean): Promise<void> => {
      for (;;) {
        type V = 'split' | 'send' | 'go' | 'back';
        const desk = !mem.levels;
        const v = await menu<V>([
          { v: 'split', text: t('cgm.opt.gather'), gold: true },
          ...(desk && c.canSendDesk(m) ? [{ v: 'send' as const, text: t('cgm.opt.send', { name: c.nm(m) }) }] : []),
          ...(desk && c.heroCanDesk() ? [{ v: 'go' as const, text: t('cgm.opt.go'), sub: t('cgm.opt.goSub') }] : []),
          { v: 'back', text: t(start ? 'cgm.opt.asis' : 'cgm.opt.back') },
        ]);
        if (v === 'back') return;
        if (v === 'split') {
          await me('cgm.me.gather');
          await say(m, 'mt_gather', {}, 'smile');
          mem.away = 'gather';
          const jobs = c.gather(mates());
          await sheet(t('cgm.sheet.gather'), [
            ...Object.entries(jobs).map(([k, xs]) => row(k as CharId, xs.length ? t('cgm.sheet.ask', { names: xs.map(c.nm).join(t('eng.listSep')) }) : t('cgm.sheet.around'))),
            row('hero', t('cgm.sheet.heroAsk')),
            h('div', { class: 'rw' }, h('span', { class: 'k' }, t('cgm.sheet.meet')), h('span', null, t('cgm.sheet.meetAt'))),
          ], false);
          finish('gather');
          throw new Closed();
        }
        if (v === 'send') {
          await me('cgm.me.send');
          if (!c.sendDesk(m)) { mem.deskAsked = true; await say(m, 'mt_nodesk', {}, 'wary'); keep(); continue; }
          await say(m, 'mt_godesk', {}, 'smile');
          mem.away = 'desk';
          finish('sent');
          throw new Closed();
        }
        await me('cgm.me.go');
        mem.away = 'desk';
        c.heroDesk();
        finish('desk');
        throw new Closed();
      }
    };

    const row = (id: CharId, text: string, sub?: string) => h('div', { class: 'rw' }, h('span', { class: 'k' }, c.nm(id)), face(id), h('span', null, text, sub ? h('small', null, sub) : null));
    const sheet = async (title: string, rows: Node[], stamp: boolean) => {
      clearAsk();
      talkOn(false);
      fo.replaceChildren();
      step(3);
      const ft = h('div', { class: 'ft' });
      const el = h('div', { class: 'gm-sh', style: `background-image:url(${assetUrl('ui/panel/window')})` }, h('h4', null, title), stamp ? h('div', { class: 'gm-stamp' }, h('s', null, t('cgm.stamp'))) : null, ...rows, ft);
      st.append(el);
      Sound.se(stamp ? 'cgxPress' : 'page');
      await hold<number>((done) => ft.append(optBtn({ v: 1, text: t(stamp ? 'cgm.leave' : 'cgm.gatherGo'), gold: true }, done)));
      el.remove();
    };
    const pill = (g: Gate) => h('span', { class: `pill g-${g}` }, gateName(g));
    const full = (): Terms => Object.fromEntries(team.map((m) => [m, terms[m] ?? 'white'])) as Terms;
    const setTerms = (n: Terms) => { terms = { ...n }; for (const m of team) order.delete(m); place(); for (const m of team) jump(m); Sound.se('chip'); };

    /** 案への返事。会議の間、同じ話の上なら同じ案には同じ返事（相方の考えと、聞いた時の返事が食い違わないように） */
    const said = new Map<string, BoardVerdict>();
    const answer = (q: NpcId, T: Terms): BoardVerdict => {
      const k = `${q}|${team.map((p) => `${p}:${T[p]}`).join(',')}|${mem.shown.length}|${mem.levels ? 1 : 0}`;
      let v = said.get(k);
      if (!v) said.set(k, (v = c.verdict(q, T)));
      return v;
    };
    /** 仲間の全員が乗れる案の中で、m がいちばん良いと思う案。1 つも無ければ null */
    const common = (m: NpcId) => {
      const pl = planFor(c.ctxOf(m), m, team, conf, tbl, c.view().totals, mem.levels, (T) => mates().every((q) => answer(q, T).verdict === 'yes'));
      return pl?.agreed ? pl : null;
    };
    /** 仲間が案に乗らなかった後か。乗らなかった後の相方は、全員が乗れる案を探す（前は同じ案を何度でも出し、話が進まなかった。12-30 本人の指摘） */
    let balked = false;
    const part = async (q: NpcId) => {
      await me('cgm.me.part', { name: c.nm(q) });
      c.part(q);
      team = team.filter((p) => p !== q);
      delete terms[q];
      order.delete(q);
      mem.spoke.delete(q);
      place();
    };

    /** 決まった：約束として残し、作戦の紙に「決定」の印 */
    const decide = async (m: NpcId, quiet = false) => {
      const T = full();
      step(3);
      if (!quiet) {
        // 決められないのは、相談の時間が終わった時だけ。会議を閉じる（同じ所を回り続けない）
        if (!c.propose(T)) { finish('cancel'); throw new Closed(); }
        Sound.se('confirm');
        await say(m, 'mt_ok', {}, 'smile');
      }
      const gs = mem.guides, hs = mem.helps;
      await sheet(t('cgm.sheet.title', { n: c.round + 1 }), [
        h('div', { class: 'rw' }, h('span', { class: 'k' }, t('cgm.sheet.dest')), team.flatMap((p) => [face(p), h('b', null, pill(T[p]))])),
        ...gs.map((g) => row('hero', t('cgm.sheet.guide', { name: c.nm(g.x), gate: gateName(g.to) }), t('cgm.sheet.guideSub'))),
        ...hs.map((g) => row(g.m, t('cgm.sheet.guide', { name: c.nm(g.x), gate: gateName(g.to) }))),
        h('div', { class: 'rw' }, h('span', { class: 'k' }, t('cgm.sheet.next')), h('span', null, t('cgm.sheet.press', { gate: gateName(T.hero) }))),
      ], true);
      finish('done');
      throw new Closed();
    };

    /** 案を仲間に諮る。by は案を出した仲間（自分の案には乗る） */
    const consult = async (m: NpcId, by: NpcId | null): Promise<'again' | 'edit'> => {
      for (;;) {
        const T = full();
        let no: { q: NpcId; v: BoardVerdict } | null = null;
        for (const q of mates()) {
          if (q === by) continue;
          const v = answer(q, T);
          light([q], T[q]);
          await sayText(q, c.verdictLine(q, v).replace(/^「|」$/g, '').replace(/([^。！？!?…♪.])$/u, '$1。'), v.verdict === 'yes' ? 'smile' : v.verdict === 'alt' ? 'think' : 'wary');
          light();
          if (v.verdict !== 'yes') { no = { q, v }; break; }
        }
        if (!no) { await decide(mates().includes(m) ? m : mates()[0]); return 'again'; }
        balked = true;
        keep();
        const alt = no.v.alt;
        const drop = alt ? mates().find((p) => !(p in alt)) : undefined;
        // 全員が乗れる案があるか。無ければ、まとまらない人を外して決められるようにする（どの案にも乗らない人がいれば、その人）
        const lead = mates()[0];
        const fits = !!common(lead);
        const many = mates().length > 1;
        const odd = many && !fits ? mates().find((q) => !planFor(c.ctxOf(q), q, team, conf, tbl, c.view().totals, mem.levels, (x) => answer(q, x).verdict === 'yes')?.agreed) ?? no.q : undefined;
        const out = many ? drop ?? odd : undefined;
        const chg = alt && !drop ? team.find((p) => alt[p] !== T[p]) : undefined;
        type V = 'take' | 'part' | 'edit' | 'back';
        const v = await menu<V>([
          ...(alt && chg ? [{ v: 'take' as const, text: t('cgm.opt.take', { name: c.nm(chg), gate: gateName(alt[chg]) }), gold: true }] : []),
          ...(out ? [{ v: 'part' as const, text: t('cgm.opt.part', { name: c.nm(out) }), gold: !fits }] : []),
          { v: 'edit', text: t('cgm.opt.fix') },
          ...(fits || !many ? [{ v: 'back' as const, text: t('cgm.opt.plan', { name: c.nm(lead) }), gold: fits && !(alt && chg) }] : []),
        ]);
        if (v === 'part' && out) {
          await part(out);
          // 「あの人を外すなら乗る」と言った人の案は、そのまま決める。それ以外は、残った人で考え直す
          if (out !== drop) return 'again';
          setTerms(alt as Terms);
          by = no.q;
          continue;
        }
        if (v === 'take') { setTerms(alt as Terms); by = no.q; continue; }
        return v === 'edit' ? 'edit' : 'again';
      }
    };

    /** 自分の案：全員の行き先を選んで見せる */
    const own = async (m: NpcId): Promise<void> => {
      for (;;) {
        talkOn(false);
        fo.replaceChildren();
        await hold<void>((done) => {
          const draw = () => {
            low.classList.toggle('n3', team.length > 2);
            low.replaceChildren(h('div', { class: 'q' }, t('cgm.own')),
              ...team.map((p) => h('div', { class: 'gm-ed' }, face(p), h('b', null, c.nm(p)), GATES.map((g) => {
                const b = h('button', { class: `gm-gb g-${g}${terms[p] === g ? ' on' : ''}`, type: 'button' }, gateName(g));
                b.addEventListener('click', (e) => { e.stopPropagation(); terms[p] = g; order.delete(p); Sound.se('chip'); place(); jump(p); draw(); });
                return b;
              }))),
              optBtn({ v: 0, text: t('cgm.ownGo'), gold: true }, () => done()));
          };
          for (const p of team) terms[p] ??= 'white';
          place();
          draw();
        });
        low.replaceChildren();
        low.classList.remove('n3');
        await me('cgm.me.own', { list: team.map((p) => t('cgm.me.ownOne', { name: c.nm(p), gate: gateName(terms[p]!) })).join(t('eng.listSep')) });
        if ((await consult(m, null)) === 'again') return;
      }
    };

    /** 作戦：相方の案 → 選ぶ。情報が増えたら考え直す */
    const plan = async (): Promise<void> => {
      let again = false;
      let before: Partial<Terms> = {};
      for (;;) {
        step(2);
        const v = c.view();
        const m = mates()[0];
        const pl = (balked ? common(m) : null) ?? planFor(c.ctxOf(m), m, team, conf, tbl, v.totals, mem.levels, (q) => answer(m, q).verdict === 'yes');
        if (!pl) return;
        if (balked && team.some((p) => before[p] && before[p] !== pl.terms[p])) again = true;
        before = pl.terms;
        if (again) await say(m, 'mt_change', {}, 'think');
        // 危ないと見ていて、混み具合がまだ分からない：受付の話を持ちかける（1 ラウンド 1 回）
        if (!again && pl.risky && !mem.levels && !mem.deskAsked && depthOf(m) !== 'shallow' && !easygoing(m) && c.left() > 110_000) {
          mem.deskAsked = true;
          const send = c.canSendDesk(m);
          if (send || c.heroCanDesk()) {
            await say(m, send ? 'mt_godesk' : 'mt_askdesk', {}, 'think');
            keep();
            const go = await menu<boolean>([{ v: true, text: t(send ? 'cgm.opt.please' : 'cgm.opt.go'), sub: send ? undefined : t('cgm.opt.goSub'), gold: true }, { v: false, text: t('cgm.opt.asis') }]);
            if (go) {
              mem.away = 'desk';
              if (send) { if (c.sendDesk(m)) { finish('sent'); throw new Closed(); } } else { await me('cgm.me.go'); c.heroDesk(); finish('desk'); throw new Closed(); }
            }
          }
        }
        setTerms(pl.terms);
        await nap(380);
        const mine = pl.terms[m];
        const rank = v.rows.find((r) => r.id === m)?.rank ?? 1;
        if (pl.risky && mine !== 'white' && v.round > 0 && rank > v.rows.length * 0.5) {
          light([m], mine);
          score();
          await say(m, 'mt_must', { gate: gateName(mine) }, 'think');
          fo.replaceChildren();
        }
        light(['hero', m]);
        const line = gateLine(m, `plan_${pl.reason}`, { mine: gateName(mine), yours: gateName(pl.terms.hero) }, c.round);
        await sayText(m, line, pl.reason === 'give' ? 'smile' : 'normal');
        // 選んでいる間は、案そのもの（門の出てくる文）を台詞の枠に残す
        recap = sentences(line).filter((q) => GATES.some((g) => q.includes(gateName(g)))).join('');
        light();
        const tg = targetOf(conf, pl.terms, tbl, (q) => c.free(m, q) && !mem.helps.some((d) => d.x === q) && !mem.guides.some((d) => d.x === q), mem.levels);
        if (tg) {
          light([tg.x], tg.from);
          await say(m, 'help_offer', { name: c.nm(tg.x), gate: gateName(tg.from), to: gateName(tg.to) }, 'smirk');
          light();
        }
        const know = mem.shown.length + (mem.levels ? 100 : 0);
        const r = await choose(m, tg);
        if (r === 'news') { again = mem.shown.length + (mem.levels ? 100 : 0) !== know; if (again) await reading(m, true); }
        else again = false;
      }
    };
    const choose = async (m: NpcId, tg: ReturnType<typeof targetOf>): Promise<'news' | 'again'> => {
      for (;;) {
        // 遅れて着いた仲間
        const late = c.arrived().filter((q) => !team.includes(q));
        if (late.length) { for (const q of late) await seat(q); return 'news'; }
        last = recap;
        type V = 'ok' | 'mine' | 'help' | 'own' | 'more' | 'hand';
        const name = tg ? c.nm(tg.x) : '';
        const n = handN();
        const v = await menu<V>([
          { v: 'ok', text: t('cgm.opt.ok'), gold: true },
          ...(tg ? [{ v: 'mine' as const, text: t('cgm.opt.mine', { name }) }, { v: 'help' as const, text: t('cgm.opt.help', { name }) }] : []),
          { v: 'own', text: t('cgm.opt.own') },
          ...(c.left() > 60_000 ? [{ v: 'more' as const, text: t('cgm.opt.more') }] : []),
        ], n ? { v: 'hand', text: t('cgm.opt.hand', { n }) } : null);
        if (v === 'hand') { if (await hand(m)) return 'news'; talkOn(true); continue; }
        if (v === 'more') { await collect(m, false); continue; }
        if (v === 'own') { await own(m); return 'again'; }
        if (v === 'mine' && tg) { await me('cgm.me.mine', { name }); mem.guides.push({ x: tg.x, to: tg.to }); light([tg.x]); await say(m, 'mt_guide', { name }, 'think'); light(); }
        else if (v === 'help' && tg) { await me('cgm.me.help', { name }); if (c.askHelp(m, tg.x, tg.to)) { light([tg.x]); await say(m, 'help_go', { name, to: gateName(tg.to) }, 'smirk'); light(); } }
        else await me('cgm.me.ok');
        return consult(m, m).then((x) => (x === 'edit' ? own(m).then(() => 'again' as const) : 'again' as const));
      }
    };
    /** 頼んだ誘導の報告（まだ・乗った・迷っていた・断られた。仲間の自己申告） */
    const reports = async () => {
      for (const d of mem.helps) {
        if (!team.includes(d.m)) continue;
        const r = c.helpReport(d);
        light([d.x]);
        await say(d.m, r === 'wait' ? 'help_go' : `help_${r}`, { name: c.nm(d.x), to: gateName(d.to) }, r === 'ok' ? 'smile' : r === 'mid' ? 'think' : 'normal');
      }
      light();
    };

    const run = async () => {
      step(0);
      talkOn(false);
      place();
      while (!c.arrived().length) {
        pt.hidden = true;
        box.hidden = false;
        txt.textContent = t('strat.coming', { names: c.coming().map(c.nm).join(t('eng.listSep')) });
        await nap(250);
      }
      pt.hidden = false;
      const m = c.arrived()[0];
      team = ['hero', ...c.arrived()];
      show(m, 'normal');
      const first = mem.visits++ === 0;
      // もう決めてある：紙を見せて、決め直すか聞く
      const cur = c.decided();
      if (cur && team.every((p) => p in cur)) {
        setTerms(cur);
        await reports();
        talkOn(true);
        txt.textContent = last = t('cgm.already');
        if (await menu<boolean>([{ v: true, text: t('cgm.opt.keep'), gold: true }, { v: false, text: t('cgm.opt.redo') }])) await decide(m, true);
      }
      place();
      let news = false;
      for (const q of c.arrived()) news = (await seat(q)) || news;
      mem.away = null;
      if (handN()) { await say(m, 'mt_yours', {}, 'smile'); keep(); news = (await hand(m)) || news; }
      if (!mem.shown.length && !mem.levels && first) {
        if (easygoing(m)) await say(m, 'mt_lazy', {}, 'smirk');
        else { await say(m, 'mt_none', {}, 'think'); keep(); await collect(m, true); }
      } else if (first || news) { step(1); await reading(m); }
      await plan();
    };

    st.addEventListener('click', () => next?.());
    const layer: Layer = openLayer(root, { pausesClock: false, name: 'hallRoom', onCancel: () => finish('cancel'), onKey: (k) => { if (k === 'a' && next) { next(); return true; } return false; } });
    fit();
    window.addEventListener('resize', fit);
    const iv = window.setInterval(tick, 250);
    tick();
    c.onOpen(() => finish('cancel'));
    run().catch((e) => { if (!(e instanceof Closed)) { console.error('[cgmeet]', e); finish('cancel'); } });
  });
}
