/**
 * ラスト・サバイバル「～極寒の生存～」の寝室（2026-12-14 段階①）。
 * - 食事の後、チームの3人が寝室へ。布団は 1〜3 枚（厚い・薄い）。空いた布団の前で「横になる」、1人寝ている布団には「一緒に寝たい」と頼める（断られたら1回だけ食い下がれる）。
 *   床の畳でも寝られる。2人で寝ると体温がよく戻り、1人なら隠した物を口にしても見られない。
 * - 寝顔は顔の絵を枕に重ねる（人ごとの寝姿は描かない）。布団・暖房は依頼ZIP「建物② B・B2」の正式な絵（futon・pillow・cover_*_0/1/2・tatami_cloth・blanket・heater_on/glow、assets/ui/ls/field/bedroom/）。
 * - 先に横になると、まだ起きている2人の話し声が聞こえる（寝たふり。前の仮眠室の「壁ごしの声」をここへ移した）。
 * - 横になる時に1人1言つぶやく（寒い・喉・お腹・眠い・2人で温かい・畳・明日のこと。弱っていることが仲間に漏れる）。
 * - 2人が1枚に寝ると、外された1人がいったん横になってから起き、2人の足元まで来て頭の上で一言（気づかう・皮肉・疑いをまく）。
 *   主人公が外された時は3択と「行かない」。言われた2人の気持ちが動く（ls.ts の visit）。
 * - 暖房は部屋の左下・右下の置き場に置く。温かさは部屋の全員に同じ（12-14 本人）。
 * - 主人公が横になった後の一言は、1つずつ・押すまで消えない（openRead）。外された人は、一言が読み終わってから起きて来て、着いたらすぐ話す（2026-12-25 本人）。
 * - 残り2人で1枚に寝た夜は、2人で話す（pillow。2026-12-25 本人）。
 * - 全員が横になって、最後の一言を読み終わったら暗転（night）。
 * 背景は依頼ZIP「建物 A3」の bedroom v4（12×8、布団ごとの低い囲いと背の高い仕切り2本・区画の中は藁むしろ・暖房の鉄板・板の床。
 * 入口の扉は描かない＝本人と担当で確認済み）。布団の区画は左・真ん中・右の x=1/5/9（12-14 本人のスケッチ）。
 */
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import type { CharId } from '../../data/characters';
import { requestRender } from '../../display/renderGate';
import { getLang, t } from '../../i18n/i18n';
import { LS_STAGES, lsCanBed, lsCanVisit, lsSleepGain, lsTeamOf, lsValid, type LsEvent, type LsMove, type LsState } from '../../matches/ls';
import { setFieldRules } from '../../world/fieldrules';
import { ROOMS } from '../../world/maps';
import { placeIn, setPathTo } from '../../world/sim';
import { faceSource, sleepFaceUrl } from '../art';
import { splitSentences } from '../../core/sentences';
import { button, choose, clearToasts, closeLayer, fade, h, openLayer, type Layer } from '../dom';
import { canvasImage, setWorldCanvas } from '../worldcanvas';
import { lsArt, put } from './lsart';
import { lsFresh, lsKeys, lsPillowTopic, lsStale, lsTold } from './lssay';
import { gaugeBars } from './ls';

export const LS_BED = 'ls_bed';
const W = 12;
const H = 8;
const T = 64;
/** 出入口（下の壁の真ん中） */
const EXIT = { x: 6, y: 6 };
/** 寝室の出口（前で「外へ出る」を押すと共用部屋へ。夜中の徘徊、12-14 本人） */
export const LS_BED_EXIT = EXIT;
/** 布団の区画（2×3 マス）の左上 x。y は 2〜4。立つ所は y=5（布団の足元） */
/** 一言の吹き出しの左はし（寝室の絵の上の px）。これより左は、自分のゲージの板が重なる */
const BUBBLE_LEFT = 92;
const SLOT_X = [1, 5, 9];
const SLOT_Y = 2;
/** 布団の無い寝床に敷く薄い布（区画の左上からの位置と大きさ。枕が上） */
const CLOTH = { x: 18, y: 14, w: 92, h: 152 };
/** 暖房の置き場（左下・右下。12-14 本人のスケッチの丸）。絵の左上（論理 px） */
const HEATER_AT = [{ x: 28, y: 370 }, { x: 700, y: 370 }];
/** 寝室に入って明るくなってから、行動ボタンがきくまで（ミリ秒） */
const ENTER_GUARD = 500;
/** 足元での一言の言い方 */
const VISIT_KEYS = ['worry', 'tease', 'doubt'] as const;
/** 掛け布団は顔の下から（絵の上端の盛り上がりを少し下げて縮める） */
const COVER_DY = 22;
const COVER_SY = 0.9;
/** 寝室の絵（建物 A の bedroom・建物② B の布団） */
const art = (name: string) => lsArt('bedroom', name);

export interface LsBedHost {
  s: LsState;
  /** 主人公の手を出す（出せたら true） */
  submit: (m: LsMove) => boolean;
  name: (id: CharId) => string;
  /** 頭の上の吹き出し */
  say: (id: CharId, text: string) => void;
  /** 人ごとの口調の台詞（ls.say.<key>。弱っていると途切れる） */
  tl: (key: string, id: CharId, vars?: Record<string, string | number>) => string;
  /** 同じ台詞を途切れさせずに（足元の一言は中身が肝なので） */
  line: (key: string, id: CharId, vars?: Record<string, string | number>) => string;
  /** 寝たふりで聞こえる2人の話（3行ほど） */
  whisper: (a: CharId, b: CharId) => string[];
  /** 持ち時間の残り（ミリ秒） */
  left: () => number;
  /** 話し手から相手への間柄の札（lssay.ts） */
  rel: (id: CharId, o: CharId) => string[];
  /** セーブ（2人の話で使った話題を残す） */
  save: () => void;
}

export function lsBedroom(host: LsBedHost) {
  const s = host.s;
  const game = G.state!;
  let on = false;
  let disposed = false;
  let hud: { layer: Layer; el: HTMLElement; key: string } | null = null;
  /** 横になって布団（畳）に描かれている人 */
  const lying = new Set<CharId>();
  /** 寝床が決まった人の、寝床の前の立つ所（朝に切り替わった後も、そこまで歩いて横になる） */
  const lastSpot = new Map<CharId, { x: number; y: number }>();
  /** NPC が寝る所を決めてよい時刻（部屋に入って見回す間・寝たふりの話の間） */
  const readyAt = new Map<CharId, number>();
  /** 布団の無い寝床で寝る人の区画（12-30 本人：右の寝床が空いているのに、手前の床で寝ていた） */
  const bare = new Map<CharId, number>();
  let holdUntil = 0;
  let whispered = false;
  let feign: { layer: Layer } | null = null;
  const prompted = new Set<string>();
  /** 寝室の中の一言（頭の上の吹き出し。横になっている人は顔の上、ほかは指定の所） */
  type Note = { id?: CharId; at?: { x: number; y: number }; text: string; from: number; until: number; keep?: boolean };
  let notes: Note[] = [];
  let noteKey = '';
  /** 読む時間（主人公が横になってから朝まで）：一言は1つずつ、押すまで消えない（2026-12-24 本人：読む前に朝へ進んでいた） */
  let hold = false;
  let veil: { layer: Layer; tip: HTMLElement } | null = null;
  let readN = 0;
  /** 読む物も動く人も無く、仲間の番だけが残っている時間の始まり（stuck） */
  let idleAt = 0;
  /** この夜に寝室へ入った人（朝へ切り替わると、夜に倒れた人は alive から外れる） */
  let crew: CharId[] = [];
  /** 入ってすぐは行動ボタンをきかせない（「入る」の連打で、寝る所を選ぶ前に横になったり外へ出たりしない） */
  let actFrom = 0;
  let heldAt = 0;
  /** 横になる時のつぶやきを済ませた人 */
  const murmured = new Set<CharId>();
  /** この夜にもう誰かが言った事（2人続けて「喉からから」と言わない） */
  const nightSaid = new Set<string>();
  /** 外された人が足元へ行って戻るまで（wait→go→there→said→back） */
  const away = new Map<CharId, { st: 'wait' | 'go' | 'there' | 'said' | 'back'; at: number; tone?: number; note?: Note }>();
  let visitAsked = false;
  /** 横になっている人の顔の中心（draw で更新） */
  const heads = new Map<CharId, { x: number; y: number }>();
  const team = () => lsTeamOf(s, 'hero');
  /** 寝室にいる仲間。朝へ切り替わった後（読み終わるまで）は、その夜に入った人のまま */
  const alive = () => (on && s.phase !== 'sleep' && crew.length ? crew : (team()?.ids ?? []).filter((id) => s.p[id].alive));
  const mates = () => alive().filter((id) => id !== 'hero');

  ROOMS[LS_BED] = {
    id: LS_BED, name: t('ls.room.bedroom'), floor: '1F', area: 'ground', theme: 'arena', w: W, h: H, belowHud: true, fillH: true,
    image: 'ui/cc/prototype', ghost: true, walk: [[1, 5, W - 2, H - 2]], block: [], doors: [], props: [], inspects: [], ambient: 1, spots: [{ x: EXIT.x, y: EXIT.y }],
  } as unknown as (typeof ROOMS)[string];
  setWorldCanvas('ls-bed', {
    room: LS_BED,
    rect: { x: 0, y: 0, w: W * T, h: H * T },
    base: { w: W * T, h: H * T },
    depth: 0.1,
    get: () => ({ key: drawKey(), draw: (c, w, hh) => draw(c, w, hh) }),
  });

  // ---- 絵 ----
  /** 朝へ切り替わった後（最後のつぶやきを聞く間）は、前の夜の布団と暖房のまま見せる（ls.ts の lastNight） */
  const night0 = () => (s.phase !== 'sleep' ? team()?.lastNight : undefined);
  const bedsNow = () => night0()?.beds ?? team()?.beds ?? [];
  /** 寝ている所（布団の番号、-1＝布団の無い寝床、undefined＝まだ）。次のステージに切り替わると p.bed は消えるので、前の夜の布団から出す */
  function bedOf(id: CharId): number | undefined {
    const ln = night0();
    if (!ln) return s.p[id].bed;
    return ln.beds.findIndex((b) => b.people.includes(id));
  }
  /** 布団の無い寝床の番号（寝床は3つ、布団は左から） */
  const bareSlots = () => SLOT_X.map((_, i) => i).filter((i) => i >= bedsNow().length);
  /** その人が寝る、布団の無い寝床。まだ誰もいない所から（足りなければ最後の所に2人で） */
  function bareOf(id: CharId): number {
    const has = bare.get(id);
    if (has !== undefined) return has;
    const all = bareSlots();
    const used = [...bare.values()];
    const i = all.find((x) => !used.includes(x)) ?? all[all.length - 1] ?? SLOT_X.length - 1;
    bare.set(id, i);
    return i;
  }
  /** 同じ寝床の、寝ている順 */
  const bareMates = (i: number) => [...bare].filter(([, x]) => x === i).map(([id]) => id);
  const bareSpot = (id: CharId) => { const i = bareOf(id); return { x: SLOT_X[i] + Math.max(0, bareMates(i).indexOf(id)), y: 5 }; };
  const heatNow = () => night0()?.heat ?? alive().filter((id) => s.p[id].bag.heater > 0).length;
  function drawKey(): string {
    if (!on) return 'off';
    return `${s.stage}:${bedsNow().map((b) => `${b.good ? 1 : 0}${b.people.join('+')}`).join('/')}:${[...lying].join(',')}:${alive().map((id) => `${s.p[id].bag.blanket}${s.p[id].bag.heater}`).join('')}:${noteKey}`;
  }
  function draw(c: CanvasRenderingContext2D, w: number, hh: number) {
    if (!put(c, art('background'), 0, 0, w, hh)) { c.fillStyle = '#8c8668'; c.fillRect(0, 0, w, hh); }
    heads.clear();
    const beds = bedsNow();
    const owners = (i: number) => beds[i]?.people ?? [];
    for (let i = 0; i < SLOT_X.length; i++) {
      const b = beds[i];
      const x = SLOT_X[i] * T;
      const y = SLOT_Y * T;
      if (!b) {
        // 布団の無い寝床：薄い布1枚で寝る
        const ids = alive().filter((id) => lying.has(id) && bedOf(id) === -1 && bareOf(id) === i).slice(0, 2);
        const m = ids.length;
        if (m) {
          put(c, art(`tatami_cloth_${m}`), x + CLOTH.x, y + CLOTH.y, CLOTH.w, CLOTH.h);
          const spots = m >= 2 ? [x + 44, x + 84] : [x + 64];
          ids.forEach((id, k) => { if (!drawSleepFace(c, id, spots[k], y + 46, m >= 2 ? 17 : 20)) drawFace(c, id, spots[k], y + 46, m >= 2 ? 17 : 20); heads.set(id, { x: spots[k], y: y + 46 }); });
        }
        tag(c, t('ls.sleep.tagNone'), x + 64, y + 180);
        continue;
      }
      const q = b.good ? 'good' : 'poor';
      put(c, art(`futon_${q}`), x, y, 128, 192);
      const inBed = owners(i).filter((id) => lying.has(id));
      const n = Math.min(2, inBed.length);
      // 枕（2人の時は小さく2つ）→ 掛け布団 → 毛布 → 寝顔（あごが布団の縁にかかる）
      if (n >= 2) { put(c, art(`pillow_${q}`), x - 4, y + 13, 92, 138); put(c, art(`pillow_${q}`), x + 40, y + 13, 92, 138); }
      else put(c, art(`pillow_${q}`), x, y, 128, 192);
      if (n === 0) { put(c, art(`cover_${q}_0`), x, y, 128, 192); }
      else {
        // 寝顔の絵がある人は掛け布団の下から（あごが布団に隠れる。12-15 本人「真ん中がいい」）、無い人は丸い顔を布団の上に
        const spots = n >= 2 ? [x + 42, x + 86] : [x + 64];
        const r = n >= 2 ? 19 : 22;
        const two = inBed.slice(0, 2);
        const slept = two.map((id, k) => drawSleepFace(c, id, spots[k], y + 50, r));
        put(c, art(`cover_${q}_${n}`), x, y + COVER_DY, 128, 192 * COVER_SY);
        if (inBed.some((id) => s.p[id].bag.blanket > 0)) put(c, art(`blanket_${n}`), x, y + COVER_DY, 128, 192 * COVER_SY);
        two.forEach((id, k) => { if (!slept[k]) drawFace(c, id, spots[k], y + 54, r); heads.set(id, { x: spots[k], y: y + 54 }); });
      }
      // 札（厚い・薄い）
      tag(c, t(b.good ? 'ls.sleep.tagGood' : 'ls.sleep.tagPoor'), x + 64, y + 180);
    }
    // 暖房：チームの誰かが持っていれば置き場に（2つ目は右の置き場。温かさは全員に同じで1つ分）
    const nHeat = Math.min(2, heatNow());
    for (let k = 0; k < nHeat; k++) drawHeater(c, HEATER_AT[k].x, HEATER_AT[k].y);
    drawNotes(c, w);
  }
  /** 一言の吹き出し（顔の上・足元の人は2人の頭の上） */
  function drawNotes(c: CanvasRenderingContext2D, w: number) {
    for (const n of notesNow()) {
      let at = n.at;
      if (!at && n.id) {
        const hd = heads.get(n.id);
        if (hd && lying.has(n.id)) at = { x: hd.x, y: hd.y - 28 };
        else { const a = game.actors[n.id]; if (a?.pos.room === LS_BED) at = { x: a.pos.x * T + 32, y: a.pos.y * T + T - 184 }; }
      }
      if (!at) continue;
      bubble(c, n.text, at.x, at.y, w);
    }
  }
  function bubble(c: CanvasRenderingContext2D, text: string, cx: number, bottom: number, w: number) {
    c.save();
    // 寝室は画面で半分ほどに縮むので、絵の上では大きめに（画面で 14px ほど）
    c.font = '27px sans-serif';
    const maxW = 430;
    const lines: string[] = [];
    let cur = '';
    // 英語は語の切れ目で折り返す
    for (const ch of getLang() === 'ja' ? text : text.match(/\s*\S+\s*/g) ?? []) {
      // 行の頭に「……」や句読点を置かない
      if (c.measureText(cur + ch.trimEnd()).width > maxW && cur && !'…、。，．！？」』）ー'.includes(ch)) { lines.push(cur); cur = ch; } else cur += ch;
    }
    if (cur) lines.push(cur);
    const bw = Math.max(...lines.map((l) => c.measureText(l).width)) + 20;
    const bh = lines.length * 34 + 16;
    // 左はしは、寝室の左に重なる自分のゲージの板をよける（いちばん左の布団の一言の頭が隠れていた。12-25 通し）
    const x = Math.max(BUBBLE_LEFT, Math.min(w - bw - 4, cx - bw / 2));
    const y = Math.max(4, bottom - bh - 13);
    c.fillStyle = 'rgba(14,20,28,0.86)';
    c.beginPath(); c.roundRect(x, y, bw, bh, 14); c.fill();
    c.beginPath(); c.moveTo(cx - 11, y + bh); c.lineTo(cx + 11, y + bh); c.lineTo(cx, y + bh + 13); c.closePath(); c.fill();
    c.fillStyle = '#eef3f6'; c.textAlign = 'left'; c.textBaseline = 'top';
    lines.forEach((l, i) => c.fillText(l, x + 10, y + 9 + i * 34));
    c.restore();
  }
  /** 寝室の中で一言（横になっていれば顔の上、立っていれば頭の上） */
  function speak(id: CharId, text: string, ms = 3400, at?: { x: number; y: number }, keep = false) {
    if (!on || !text) return;
    // 足元へ行っている人は、言いに行った一言のほかはしゃべらない（吹き出しが重なる）
    const w = away.get(id);
    if (!at && w && w.st !== 'wait' && w.st !== 'back') return;
    const now = game.simTime;
    if (hold) { pushHeld({ id, at, text, from: now, until: Infinity }); return; }
    // 同じ人の前の一言は新しい一言に替える。ただし返事など読んでほしい一言（keep）は残して、消えてから次を出す
    notes = notes.filter((n) => n.until > now && (n.keep || !(n.id === id && !at)));
    // 吹き出しは1つずつ（布団で並んだ2人の一言が重なって読めなかった）。前の一言が消えてから出す
    const from = Math.max(now, ...notes.map((n) => n.until + 150));
    if (from - now > 6000 && !keep) return; // 待ちが長い時は流す（古い一言を後から出さない）
    notes.push({ id, at, text, from, until: from + ms, keep });
    refreshNotes(true);
  }
  function pushHeld(n: Note) {
    if (!notes.length) heldAt = performance.now();
    notes.push(n);
    refreshNotes(true);
  }
  /** 読む時間に入る：いま出ている一言と待っている一言は、ここから押して1つずつ読む */
  function openRead() {
    if (veil || !on) return;
    const now = game.simTime;
    notes = notes.filter((n) => n.until > now).sort((a, b) => a.from - b.from);
    hold = true;
    clearToasts();
    heldAt = performance.now();
    readN = 0;
    const tip = h('div', { class: 'ls-night-tip' }, t('ls.sleep.tapNext'));
    // この間は話しかけ・調べるを止める（透明な幕）。押すと次の一言へ
    veil = { tip, layer: openLayer(h('div', { class: 'ls-night-veil', onclick: nextNote }, tip), { name: 'lsNight', pausesClock: false, onCancel: nextNote, onKey: (k) => (k === 'a' ? (nextNote(), true) : false) }) };
    refreshNotes(true);
  }
  function nextNote() {
    // 出たばかりの一言を、前の一言への連打で飛ばさない
    if (!notes.length || performance.now() - heldAt < 350) return;
    notes.shift();
    readN++;
    heldAt = performance.now();
    Sound.se('select');
    refreshNotes(true);
  }
  function closeRead() {
    hold = false;
    notes = [];
    if (veil) closeLayer(veil.layer);
    veil = null;
  }
  /** いま出ている一言（押して読む間は、いちばん古い1つだけ） */
  function notesNow() {
    if (hold) return notes.slice(0, 1);
    const now = game.simTime;
    return notes.filter((n) => n.until > now && n.from <= now);
  }
  function refreshNotes(force = false) {
    const k = notesNow().map((n) => `${n.id}:${n.text}`).join('|');
    veil?.tip.classList.toggle('on', notes.length > 0);
    if (force || k !== noteKey) { noteKey = k; requestRender(); }
  }
  /** 横になる時のつぶやき：いちばん弱っているゲージ（30未満）→ 寝た所 → 明日のこと */
  function nightKey(id: CharId): string {
    const g = s.p[id].g;
    const low = Math.min(g.t, g.w, g.f);
    if (low < 30) return g.t === low ? 'cold' : g.w === low ? 'thirsty' : 'hungry';
    const b = bedOf(id);
    if (b === -1) return 'tatami';
    if (b !== undefined && (bedsNow()[b]?.people.length ?? 0) >= 2) return 'two';
    // 原案500（暖房器具・毛布）：暖房が点いている・毛布をかけた夜は、それに触れる
    if (heatNow() > 0 && (id.length + s.stage) % 2 === 0) return 'heater';
    if (s.p[id].bag.blanket > 0) return 'blanket';
    return 'calm';
  }
  function lieDown(id: CharId) {
    lying.add(id);
    Sound.se(s.p[id]?.bag.blanket > 0 ? 'lsBlanket' : 'lsFuton');
    requestRender();
    if (!murmured.has(id)) {
      murmured.add(id);
      const k = nightKey(id);
      const key = nightSaid.has(k) ? 'calm' : k;
      nightSaid.add(k);
      // 最後の夜に「明日はもっと寒いのか」とは言わない（この夜を越えれば終わり）
      // 毎晩同じつぶやきにしない：この前と同じなら明日のこと、それも言っていれば黙って眠る
      const say = lsFresh(s, id, [...(key !== 'calm' ? [`night.${key}`] : []), ...(s.stage < LS_STAGES ? ['night.calm'] : [])]);
      if (say) { lsTold(s, id, say); speak(id, host.tl(say, id)); }
    }
  }
  /** 寝床の前の立つ所（どの寝床も区画の足元） */
  function spotOf(id: CharId): { x: number; y: number } | null {
    const p = s.p[id];
    const asking = (team()?.bedAsks ?? []).find((x) => x.from === id);
    const bi = p.bed !== undefined ? p.bed : asking ? asking.bed : null;
    if (bi === null) return null;
    if (bi >= 0) return { x: SLOT_X[bi] + Math.max(0, (bedsNow()[bi]?.people ?? []).indexOf(id)), y: 5 };
    return bareSpot(id);
  }
  /** 2人で寝ている布団（外された人から見て） */
  function pairBed(id: CharId): number {
    return bedsNow().findIndex((b) => b.people.length >= 2 && !b.people.includes(id));
  }
  const footOf = (id: CharId) => { const i = pairBed(id); return i < 0 ? null : { x: SLOT_X[i], y: 5 }; };
  /** ゲームの「足元で一言」の出来事（lshall から）：2人の頭の上に吹き出し、少ししてから戻る */
  function onVisit(e: LsEvent) {
    if (!on || !e.who || !e.to || !e.about || e.n === undefined || e.n < 0) return;
    const i = bedsNow().findIndex((b) => b.people.includes(e.to!));
    // 毎晩見に来るので、この前と同じ一言になる夜は、外された時の言い方から選ぶ
    const tone = VISIT_KEYS[e.n] ?? 'tease';
    const keys = [`visit.${tone}`, ...(tone === 'doubt' ? ['bed.left.doubt', 'bed.left.cold'] : ['bed.left.calm', 'bed.left.cold'])];
    const key = lsFresh(s, e.who, keys) ?? lsStale(s, e.who, keys);
    lsTold(s, e.who, key);
    const text = host.line(key, e.who, { a: host.name(e.to), b: host.name(e.about) });
    speak(e.who, text, 3800, i >= 0 ? { x: SLOT_X[i] * T + 64, y: SLOT_Y * T + 26 } : undefined);
    const w = away.get(e.who);
    // 読む時間の間は、押して読み終わるまで足元にいる
    if (w) { w.st = 'said'; w.at = s.t + 3000; w.note = hold ? notes[notes.length - 1] : undefined; }
    Sound.se('chip');
  }
  /** 足元で言った一言がもう読まれたか（読む時間でなければ、決まった長さで） */
  const visitRead = (w: { at: number; note?: Note }) => (w.note ? !notes.includes(w.note) : s.t >= w.at);
  /** 暖房（建物② B2 の古い丸い石油ストーブ・にじみは加算）。x,y は左上、大きさは 40×60 に縮めて置き場へ */
  function drawHeater(c: CanvasRenderingContext2D, x: number, y: number) {
    const glow = art('heater_glow');
    if (glow) { c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.8; c.drawImage(glow, x + 20 - 60, y + 36 - 60, 120, 120); c.restore(); }
    if (!put(c, art('heater_on'), x, y - 4, 40, 60)) { c.fillStyle = '#3c3f44'; c.fillRect(x, y, 36, 46); }
  }
  /** 寝顔の絵（頭と髪だけ）を描く。絵が無い・まだ読めていなければ false（丸い顔で代わりに） */
  function drawSleepFace(c: CanvasRenderingContext2D, id: CharId, cx: number, cy: number, r: number): boolean {
    const url = sleepFaceUrl(id);
    const im = url ? canvasImage(url) : null;
    if (!im) return false;
    const S = r * (r >= 22 ? 3.2 : 2.9); // 1人の布団は少し大きく（2人の時は顔が並ぶので詰める）
    c.save();
    c.translate(cx, cy);
    c.drawImage(im, -S / 2, -S / 2, S, S);
    c.restore();
    return true;
  }
  function drawFace(c: CanvasRenderingContext2D, id: CharId, cx: number, cy: number, r: number) {
    const src = faceSource(id);
    const im = canvasImage(src.url);
    c.save();
    c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.closePath();
    c.fillStyle = '#d8c7b0'; c.fill();
    if (im) {
      c.clip();
      const b = src.box(im.naturalWidth, im.naturalHeight);
      c.drawImage(im, b.x, b.y, b.size, b.size, cx - r, cy - r, r * 2, r * 2);
    }
    c.restore();
    c.strokeStyle = 'rgba(40,30,20,0.5)'; c.lineWidth = 2; c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.stroke();
  }
  function tag(c: CanvasRenderingContext2D, text: string, x: number, y: number) {
    c.font = '14px sans-serif';
    const tw = c.measureText(text).width + 14;
    c.fillStyle = 'rgba(10,14,18,0.78)'; c.fillRect(x - tw / 2, y - 11, tw, 22);
    c.fillStyle = '#e6ecf0'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, x, y); c.textBaseline = 'alphabetic';
  }

  // ---- 入る・出る ----
  async function enter() {
    if (on || disposed) return;
    await fade(true, 300);
    // 暗転の間に競技が終わった・寝る場面が終わった時は入らない
    if (disposed || s.phase !== 'sleep') { await fade(false, 200); return; }
    crew = alive();
    on = true;
    idleAt = s.t;
    actFrom = performance.now() + 60_000; // 明るくなってから（下の fade の後）
    lying.clear();
    lastSpot.clear();
    bare.clear();
    prompted.clear();
    whispered = false;
    holdUntil = 0;
    notes = [];
    murmured.clear();
    nightSaid.clear();
    away.clear();
    visitAsked = false;
    placeIn(game, 'hero', LS_BED, { x: EXIT.x, y: EXIT.y - 1 });
    game.actors.hero.pos.dir = 'up';
    mates().forEach((id, k) => {
      placeIn(game, id, LS_BED, { x: EXIT.x + (k === 0 ? -1 : 1), y: EXIT.y });
      const a = game.actors[id];
      a.pos.dir = 'up'; a.path = []; a.step = undefined; a.goal = undefined;
      a.bubble = undefined; // 共用部屋で出ていた一言・つぶやきは持ち込まない（寝室の吹き出しと重なる）
      // 見回してから決める（主人公が先に横になれば、寝たふりの話が聞こえる）
      readyAt.set(id, s.t + 3500 + k * 2200);
    });
    // 戻ってきた時にもう寝ている人（保存から）
    for (const id of alive()) if (s.p[id].bed !== undefined) { lying.add(id); murmured.add(id); }
    rules();
    const el = h('div', { class: 'ls-rhud' });
    hud = { layer: openLayer(el, { name: 'lsBedHud', modal: false, pausesClock: false }), el, key: '' };
    Sound.se('doorOpen');
    // 暖房を持っている人がいれば、入ってすぐ点ける音
    if (heatNow() > 0) window.setTimeout(() => !disposed && Sound.se('lsHeaterOn'), 1200);
    // 原案500（寝具を見た反応）：仲間の1人が布団の数と質に触れる
    const look = mates()[0];
    if (look) {
      const beds = bedsNow();
      const k = !beds.length ? 'none' : beds.length < alive().length ? 'few' : beds.some((b) => b.good) ? 'good' : 'enough';
      const seen = lsFresh(s, look, [`bedroom.${k}`]);
      if (seen) lsTold(s, look, seen);
      if (seen) window.setTimeout(() => !disposed && on && speak(look, host.tl(seen, look, { n: alive().length - beds.length })), 1600);
    }
    paint(true);
    requestRender();
    await fade(false, 300);
    actFrom = performance.now() + ENTER_GUARD;
  }
  function rules() {
    setFieldRules({ room: LS_BED, canStep: (id) => !(id === 'hero' && (lying.has('hero') || !!feign)), visible: (id) => alive().includes(id) && !lying.has(id) });
  }
  /** 夜中に共用部屋から戻る（12-14 本人：寝ないと朝にならない。抜け出してつまみ食い） */
  async function back() {
    if (!on || disposed) return;
    await fade(true, 260);
    if (!on || disposed || s.phase !== 'sleep') { await fade(false, 200); return; }
    placeIn(game, 'hero', LS_BED, { x: EXIT.x, y: EXIT.y - 1 });
    game.actors.hero.pos.dir = 'up';
    rules();
    actFrom = performance.now() + 60_000;
    clearToasts(); // 共用部屋へ出た時の案内（「みんな寝静まっている」）が、寝室の一言の上に残っていた（12-25 通し）
    Sound.se('doorOpen');
    paint(true);
    requestRender();
    await fade(false, 260);
    actFrom = performance.now() + ENTER_GUARD;
  }
  /** 主人公が寝室の中にいる（夜中に抜け出していない） */
  const heroHere = () => game.actors.hero?.pos.room === LS_BED;
  function leave() {
    if (!on) return;
    on = false;
    endFeign();
    closeRead();
    if (hud) closeLayer(hud.layer);
    hud = null;
    lying.clear();
    lastSpot.clear();
    bare.clear();
    readyAt.clear();
    away.clear();
    notes = [];
  }
  /** 夜に倒れた主人公に、まだ読んでいない一言が残っているか */
  const unread = () => on && notes.some((n) => n.until > game.simTime);
  /** 朝へ：残っている一言を読み終わってから（押すまで進まない） */
  async function night() {
    if (!on) return;
    openRead();
    // 主人公が最後に決めた夜は、決めた瞬間に朝へ切り替わる：ここで横にする（立ったままになり、つぶやきも出なかった。2026-12-25）
    if (s.p.hero.alive && heroHere() && !lying.has('hero')) lieDown('hero');
    // 12-15 本人：主人公が寝ても、まだ立っている人がいるのに朝にしない。全員が寝床まで歩いて横になるのを見せてから（読み終わってから長くても5秒。12-16 本人：倒れる前に長く止まっていた）
    let t0 = performance.now();
    // 最後に決めた人は、決めた瞬間に朝になっていることがある：前の夜の寝床（lastNight）から立つ所を出す
    const ln = team()?.lastNight;
    for (const id of alive()) {
      if (id === 'hero' || lastSpot.has(id) || lying.has(id) || !ln) continue;
      const bi = bedOf(id)!;
      lastSpot.set(id, bi >= 0 ? { x: SLOT_X[bi] + Math.max(0, ln.beds[bi].people.indexOf(id)), y: 5 } : bareSpot(id));
    }
    for (;;) {
      const rest = alive().filter((id) => id !== 'hero' && game.actors[id]?.pos.room === LS_BED && !lying.has(id) && lastSpot.has(id));
      if (!on || disposed || (!notes.length && (!rest.length || !s.p.hero.alive))) break;
      if (notes.length) t0 = performance.now();
      if (performance.now() - t0 > 5000) for (const id of rest) lieDown(id);
      for (const id of rest) {
        const a = game.actors[id];
        const w = away.get(id);
        // 足元の一言を読んでいる間は、2人の方を向いたまま待つ
        if (w?.st === 'said' && !visitRead(w)) { if (!a.step) a.pos.dir = 'up'; continue; }
        const to = lastSpot.get(id)!;
        if (a.pos.x === to.x && a.pos.y === to.y && !a.step) lieDown(id);
        else if (!a.path.length && !a.step) setPathTo(game, a, to.x, to.y);
      }
      await wait(120);
    }
    // 12-16 本人：主人公が夜に倒れた時は待たせない（出ていた一言だけ読んだら、すぐ「倒れた」へ）
    if (!s.p.hero.alive) { closeRead(); return; }
    // 12-16 本人：全員が横になった後、おのおの一人で寝た夜だけ、まだ起きている2人のひそひそ話が聞こえる（寝たふり）
    const m = alive().filter((id) => id !== 'hero');
    const paired = (ln?.beds ?? []).some((b) => b.people.length >= 2);
    if (!whispered && on && heroHere() && m.length === 2 && !paired && m.every((id) => s.p[id].alive)) {
      whispered = true;
      await new Promise<void>((res) => { if (!startFeign(m[0], m[1], res)) res(); });
    }
    // 12-25 本人：残り2人で1枚に寝た夜は、2人で話す（ほかの人が見に来る場面が無い代わり）
    if (on && heroHere() && m.length === 1 && paired) await pillow(m[0]);
    await wait(readN ? 250 : 700);
    closeRead();
  }
  const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));
  /** 押して読み終わるまで待つ */
  async function readOut() { while (on && !disposed && notes.length) await wait(60); }
  /** 残り2人の夜の話：相手が話し出す → 主人公が2つから返す → 相手の返事。話題は同じ試合で繰り返さない（lssay.ts の lsPillowTopic） */
  async function pillow(id: CharId) {
    const g = team();
    if (!g) return;
    const last = (s.phase === 'done' ? s.stage : s.stage - 1) >= LS_STAGES;
    const gone = g.ids.filter((x) => x !== 'hero' && x !== id).map((x) => host.name(x))[0] ?? '';
    const said = (s.pillow ??= []);
    const weak = (x: CharId) => Math.min(s.p[x].g.t, s.p[x].g.w, s.p[x].g.f) < 30;
    const topic = lsPillowTopic({ last, mateWeak: weak(id), heroWeak: weak('hero'), said, seed: `${id}:${s.stage}` });
    if (!topic) return;
    said.push(topic);
    host.save();
    const lines = (part: 'q' | 'a' | 'b') => splitSentences(host.line(`pillow.${topic}.${part}`, id, { name: host.name('hero'), x: gone }));
    const tell = async (part: 'q' | 'a' | 'b') => {
      for (const text of lines(part)) pushHeld({ id, text, from: 0, until: Infinity });
      await readOut();
    };
    await wait(500);
    await tell('q');
    if (!on || disposed) return;
    const pick = await choose<'a' | 'b'>(t('ls.sleep.pillowHead', { name: host.name(id) }), h('p', null, `「${lines('q').join('')}」`), [
      { label: t(`ls.pillow.${topic}.a`, { x: gone }), value: 'a' },
      { label: t(`ls.pillow.${topic}.b`, { x: gone }), value: 'b' },
    ], { pauses: false, expire: 'a' });
    if (!on || disposed) return;
    await tell(pick === 'b' ? 'b' : 'a');
  }

  // ---- 毎フレーム ----
  /** NPC が寝る所を決めてよいか（stepNpcs から） */
  const npcReady = (id: CharId) => on && s.t >= holdUntil && (lsCanVisit(s, id) ? away.get(id)?.st === 'there' : s.t >= (readyAt.get(id) ?? 0));
  /** 主人公が横になって読み終わっているのに、仲間の番が20秒動かない（止まったままにしない。lshall の時間切れ） */
  const stuck = () => on && s.t - idleAt > 20_000;
  function tick() {
    if (!on) return;
    if (!lying.has('hero') || notes.length || feign || document.querySelector('.choose-dlg')) idleAt = s.t;
    // 朝へ切り替わった後（最後のつぶやきを聞く間）は、頼み・寝たふりを始めない
    if (s.phase !== 'sleep') { refreshNotes(); return; }
    const p = s.p.hero;
    if (p.alive && p.bed !== undefined && !lying.has('hero') && !away.has('hero')) { lieDown('hero'); openRead(); }
    heroVisit();
    refreshNotes();
    // 12-16 本人：ひそひそ話は全員が横になってから（night()）。2人で寝た夜は聞こえない
    // 足元まで来た人は2人の方を向く（12-16 本人：横を向いていた）
    for (const [id, w] of away) if ((w.st === 'there' || w.st === 'said') && game.actors[id] && !game.actors[id].step) game.actors[id].pos.dir = 'up';
    // 頼まれた（主人公が寝ている布団へ）
    const g = team();
    const ask = (g?.bedAsks ?? []).find((x) => x.to === 'hero');
    if (ask && !feign && heroHere()) {
      const key = `${s.stage}:${ask.from}:${s.p[ask.from].bedTries ?? 0}`;
      if (!prompted.has(key)) { prompted.add(key); void askHero(ask.from); }
    }
    paint();
  }
  /** 仲間（NPC）：決めた布団の前へ歩いて横になる。頼んでいる間はその布団の前で待つ */
  function npcMove(id: CharId) {
    if (!on) return;
    const a = game.actors[id];
    if (a.pos.room !== LS_BED) return;
    const p = s.p[id];
    // 外された夜：横になってひと息おいてから起き、2人の足元へ（言うのはゲームの手 visit、lshall → onVisit）
    // 出ている一言を読み終わってから起きる。先に来て黙って立ったままにしない（2026-12-25 本人「見に来てからかなり長い間があった」）
    if (lsCanVisit(s, id) && lying.has(id) && !away.has(id)) away.set(id, { st: 'wait', at: s.t + 900 });
    const w = away.get(id);
    if (w && w.st !== 'back') {
      if (w.st === 'wait' && s.t >= w.at && !notes.length) { lying.delete(id); w.st = 'go'; requestRender(); }
      if (w.st === 'go') {
        const f = footOf(id);
        if (!f) w.st = 'back';
        else if (a.pos.x === f.x && a.pos.y === f.y && !a.step) { a.pos.dir = 'up'; w.st = 'there'; }
        else if (!a.path.length && !a.step) setPathTo(game, a, f.x, f.y);
      }
      if (w.st === 'there' && !lsCanVisit(s, id)) w.st = 'back'; // 言わずに終わった（時間切れ）
      if (w.st === 'said' && visitRead(w)) w.st = 'back';
      if (w.st !== 'back') return;
    }
    if (lying.has(id)) return;
    const to = spotOf(id);
    if (!to) return;
    if (p.bed !== undefined) lastSpot.set(id, to);
    if (a.pos.x === to.x && a.pos.y === to.y && !a.step) {
      if (p.bed !== undefined) { away.delete(id); lieDown(id); }
      else a.pos.dir = 'up';
    } else if (!a.path.length && !a.step) setPathTo(game, a, to.x, to.y);
  }
  /** 主人公が外された：少ししてから「足元まで行く？」（3択と行かない）。行くと歩いて行って一言、戻って寝る */
  function heroVisit() {
    const a = game.actors.hero;
    if (lsCanVisit(s, 'hero') && lying.has('hero') && !away.has('hero') && !visitAsked && !feign && !notes.length) {
      visitAsked = true;
      window.setTimeout(() => void askVisit(), 500);
    }
    const w = away.get('hero');
    if (!w) return;
    if (w.st === 'go') {
      const f = footOf('hero');
      if (!f) w.st = 'back';
      else if (a.pos.x === f.x && a.pos.y === f.y && !a.step) {
        a.pos.dir = 'up';
        w.st = 'there';
        if (!host.submit({ t: 'visit', tone: w.tone ?? 1 })) w.st = 'back';
      } else if (!a.path.length && !a.step) setPathTo(game, a, f.x, f.y);
    }
    if (w.st === 'said' && visitRead(w)) w.st = 'back';
    if (w.st === 'there' && !lsCanVisit(s, 'hero') && s.p.hero.visited === undefined) w.st = 'back';
    if (w.st === 'back') {
      const to = spotOf('hero');
      if (!to) { away.delete('hero'); return; }
      if (a.pos.x === to.x && a.pos.y === to.y && !a.step) { away.delete('hero'); lieDown('hero'); }
      else if (!a.path.length && !a.step) setPathTo(game, a, to.x, to.y);
    }
  }
  async function askVisit() {
    if (!on || !lsCanVisit(s, 'hero')) return;
    const b = bedsNow()[pairBed('hero')];
    if (!b) return;
    const [a0, b0] = b.people;
    const tone = await choose<number>(t('ls.sleep.visitHead'), h('div', { class: 'dim small' }, t(s.p.hero.leftOut ? 'ls.sleep.visitNote' : 'ls.sleep.visitNote1', { a: host.name(a0), b: host.name(b0) })), [
      { label: t('ls.sleep.visitWorry'), value: 0, hint: t('ls.sleep.visitWorrySub') },
      { label: t('ls.sleep.visitTease'), value: 1, hint: t('ls.sleep.visitTeaseSub') },
      { label: t('ls.sleep.visitDoubt'), value: 2, hint: t('ls.sleep.visitDoubtSub') },
      { label: t('ls.sleep.visitSkip'), value: -1, kind: 'primary', hint: t('ls.sleep.visitSkipSub') },
    ], { pauses: false, cancel: -1 });
    if (!on || !lsCanVisit(s, 'hero')) return;
    if (tone < 0) { host.submit({ t: 'visit', tone: -1 }); return; }
    // 起きて足元へ
    lying.delete('hero');
    away.set('hero', { st: 'go', at: 0, tone });
    requestRender();
  }

  // ---- 主人公の手 ----
  function pick(bed: number) {
    const g = team();
    if (!g || !lsCanBed(s, 'hero', bed)) { Sound.se('error'); return; }
    const owner = bed >= 0 ? g.beds?.[bed]?.people[0] : undefined;
    if (!host.submit({ t: 'bed', bed })) return;
    if (owner) { host.say('hero', host.tl('bed.ask', 'hero', { name: host.name(owner) })); Sound.se('select'); }
    else if (bed === -1) host.say('hero', t('ls.sleep.tatamiSay'));
    paint(true);
    requestRender();
  }
  async function askHero(from: CharId) {
    // 原案500（一緒に寝る誘い）：恋人・親しい・布団が足りない・凍えている・損得で、誘い方を変える
    const few = bedsNow().length < alive().length;
    // 毎晩同じ誘い方をしない（その夜に当てはまる言い方の中から、まだ言っていない物）
    const keys = lsKeys('bed.ask', ...host.rel(from, 'hero').filter((x) => x === 'lover' || x === 'close' || x === 'grown'), s.p[from].g.t < 35 && 'freeze', few && 'few', s.told?.[`${from}|bed.with`] !== undefined && 'again', 'reason');
    const key = lsFresh(s, from, keys) ?? lsStale(s, from, keys);
    lsTold(s, from, key);
    const line = host.tl(key, from, { name: host.name('hero') });
    // 頼みの台詞は問いかけの窓の中に出す（吹き出しは窓の後ろに隠れて読めなかった。2026-12-24）
    const yes = await choose<boolean>(t('ls.sleep.asked', { name: host.name(from) }), h('div', null, h('p', null, `「${line}」`), h('div', { class: 'dim small' }, t('ls.sleep.askedNote'))), [
      { label: t('ls.sleep.yes'), value: true, kind: 'primary', hint: t('ls.sleep.yesSub') },
      { label: t('ls.sleep.no'), value: false, hint: t('ls.sleep.noSub') },
    ], { pauses: false, cancel: false });
    if (!on || !lsValid(s, 'hero', { t: 'bedReply', from, yes })) return;
    if (yes) lsTold(s, from, 'bed.with');
    host.submit({ t: 'bedReply', from, yes });
    Sound.se(yes ? 'confirm' : 'chip');
    paint(true);
  }
  /** 右下の丸い行動ボタン：布団の前で「横になる」「一緒に寝たい」 */
  function fieldAct(): { act: string; prompt: string; run: () => void } | null {
    if (on && performance.now() < actFrom) return { act: '', prompt: '', run: () => {} };
    // 布団に入った後は、横になったまま誰かと「話す」を出さない
    if (on && lying.has('hero')) return { act: '', prompt: '', run: () => {} };
    if (!on || feign || s.phase !== 'sleep') return null;
    const p = s.p.hero;
    const g = team();
    if (!p.alive || p.bed !== undefined || !g || (g.bedAsks ?? []).some((x) => x.from === 'hero')) return null;
    const a = game.actors.hero.pos;
    const i = bedsNow().findIndex((_, k) => Math.abs(a.x - (SLOT_X[k] + 0.5)) <= 1.1 && a.y >= 4.5);
    if (i < 0) {
      const k = bareSlots().find((x) => Math.abs(a.x - (SLOT_X[x] + 0.5)) <= 1.1 && a.y >= 4.5 && !bareMates(x).length);
      return k === undefined ? null : { act: t('ls.sleep.lie'), prompt: t('ls.sleep.promptNone'), run: () => { if (!lsCanBed(s, 'hero', -1)) return; bare.set('hero', k); pick(-1); } };
    }
    const b = bedsNow()[i];
    // 布団の効き目は数で（12-14 本人：説明の文はいらないが、必要な数は出す）
    const t1 = lsSleepGain(b.good, false);
    const t2 = lsSleepGain(b.good, true);
    if (!b.people.length) return { act: t('ls.sleep.lie'), prompt: t(b.good ? 'ls.sleep.promptGood' : 'ls.sleep.promptPoor', { t: t1, t2 }), run: () => pick(i) };
    if (b.people.length === 1 && lsCanBed(s, 'hero', i)) return { act: t('ls.sleep.withBtn'), prompt: t('ls.sleep.promptWith', { name: host.name(b.people[0]), t: t2 }), run: () => pick(i) };
    return null;
  }
  const canTatami = () => on && lsCanBed(s, 'hero', -1) && heroHere() && s.phase === 'sleep' && !feign && s.p.hero.alive && s.p.hero.bed === undefined && !(team()?.bedAsks ?? []).some((x) => x.from === 'hero');

  // ---- 寝たふり（まだ起きている2人の話） ----
  function startFeign(a: CharId, b: CharId, done?: () => void): boolean {
    const lines = host.whisper(a, b);
    if (!lines.length) return false;
    feignDone = done ?? null;
    holdUntil = s.t + 2400 + lines.length * 3200;
    const text = h('div', { class: 'ls-wall-line' }, '……');
    const el = h('div', { class: 'ls-overlay ls-wall' }, h('div', { class: 'ls-wall-box' },
      h('div', { class: 'ls-wall-head' }, t('ls.sleep.feignHead')),
      h('div', { class: 'ls-wall-note' }, t('ls.sleep.feignNote', { a: host.name(a), b: host.name(b) })),
      text,
      button(t('ls.sleep.feignEnd'), () => endFeign(), { kind: 'primary' })));
    feign = { layer: openLayer(el, { name: 'lsWall', pausesClock: false, onCancel: () => endFeign() }) };
    const shown: string[] = [];
    lines.forEach((line, k) => window.setTimeout(() => {
      if (!feign) return;
      shown.push(line);
      text.replaceChildren(...shown.slice(-3).map((x, i, arr) => h('div', { class: i === arr.length - 1 ? 'now' : 'old' }, x)));
    }, 1400 + k * 3200));
    // 自動では閉じない：「目を閉じる」を押すまで読める（2026-12-24 本人）
    return true;
  }
  let feignDone: (() => void) | null = null;
  function endFeign() {
    if (!feign) return;
    closeLayer(feign.layer);
    feign = null;
    holdUntil = 0;
    const d = feignDone;
    feignDone = null;
    d?.();
  }

  // ---- 左上の札 ----
  function paint(force = false) {
    if (!hud || s.phase !== 'sleep') return;
    const p = s.p.hero;
    const g = team();
    const sec = Math.max(0, Math.ceil(host.left() / 1000));
    const asking = (g?.bedAsks ?? []).find((x) => x.from === 'hero');
    const key = `${sec}:${p.bed}:${asking?.bed ?? ''}:${drawKey()}`;
    if (!force && key === hud.key) return;
    hud.key = key;
    // 12-14 本人の試遊：左上の説明の札は頭の上の吹き出しを隠すので出さない。黒い余白に自分のゲージだけ（残り秒も出さない）
    hud.el.replaceChildren(p.alive ? h('div', { class: 'ls-bed-me' }, gaugeBars(p.g, true), p.bed === undefined && !asking ? h('small', null, t('ls.sleep.floorGain')) : null, asking ? h('small', null, t('ls.sleep.asking', { name: host.name(asking.to) })) : null) : h('span'));
  }

  function dispose() {
    disposed = true;
    leave();
    setWorldCanvas('ls-bed', null);
    delete ROOMS[LS_BED];
  }
  /** 開発版の自動確認用：布団の前へ飛んで決める（-1 は布団の無い寝床） */
  function devPick(bed: number) {
    if (!on) return;
    const a = game.actors.hero;
    if (bed >= 0) { a.pos.x = SLOT_X[bed]; a.pos.y = 5; a.path = []; a.step = undefined; }
    pick(bed);
  }
  /** 足元に着いて、これから一言言う人（考える間をあけずに話す） */
  const arrived = (id: CharId) => away.get(id)?.st === 'there';
  return { enter, back, unread, arrived, stuck, settling: () => on && performance.now() < actFrom, heroHere, feigning: () => !!feign, leave, night, tick, npcMove, npcReady, fieldAct, canTatami, tatami: () => pick(-1), dispose, devPick, onVisit, speak, active: () => on, lying: (id: CharId) => lying.has(id),
    /** 開発版の自動確認用：いま出ている一言と、待っている数 */
    devNotes: () => { const n = notesNow()[0]; return { now: n?.text ?? '', who: n?.id ?? '', wait: notes.length }; } };
}
