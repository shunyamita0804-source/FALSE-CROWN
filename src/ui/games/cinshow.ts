/**
 * 新クラウン・インサイトの「画面の時間」と、会議室・ホールでの短いやり取り（2026-12-03 本人の試遊の指摘）。
 *
 * - お題の発表：問題が変わるたびに、ゲームホールの大型スクリーンへカメラを向け、スクリーンから画面いっぱいへ飛び出す板で一斉に見せる。
 *   その間は操作とコマンドを隠し、NPC はスクリーンを向いて止まる。最後に何人かが頭の上で反応する（「むずすぎだろ」など）。
 * - 段階の結果：会議室の大画面から飛び出す板で 3 チームの○×と自分のチームの答えを見せる（同じく操作を隠す）。
 * - 会議室に入った時の短いイベント：前の問題の振り返り（ほめる・責める・怪しむ）を、仲間の頭の上で 2〜3 言。
 * - 部屋を出入りする時の「どこ行くの？」（NPC どうし、主人公が聞かれる）。
 *
 * iPhone では会議室の壁の画面・ホールのスクリーンは小さいので、読ませる中身は飛び出す板に出す（アセンブルパズルの導入と同じ考え）。
 * 世界の中のスクリーンにも同じ物を映したままにする（あとで見返せる）。
 */
import { Sound } from '../../audio/audio';
import { shortName } from '../../core/state';
import type { GameState } from '../../core/types';
import type { CharId, NpcId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { tn } from '../../npc/speech';
import { cinView, lanePoints, LANES, STAGES, topicCount, type CinPicView, type CinState, type TeamId } from '../../matches/cin';
import { h } from '../dom';
import { screenRect } from '../worldscreen';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** ホールの大型スクリーン（マス。asmbrief.ts と同じ） */
export { HALL_SCREEN, GATHER_HERO, GATHER_ROWS } from '../../world/hallspots';

let showing = 0;
/** 画面の時間（操作を隠す）。入れ子にしても最後に外れる */
export function showMode(on: boolean): void {
  showing = Math.max(0, showing + (on ? 1 : -1));
  document.body.classList.toggle('cin-show', showing > 0);
}
export const inShow = () => showing > 0;

/** 頭の上の吹き出し */
export function say(s: GameState, id: CharId, text: string, ms = 3600): void {
  const a = s.actors[id];
  if (a?.alive) a.bubble = { text, until: s.simTime + ms };
}

/**
 * スクリーンから画面いっぱいへ飛び出す板。hold の間見せて、スクリーンへ戻る。
 * 押すと少し早く閉じる（読み終えた人を待たせない）
 */
export async function popOut(body: HTMLElement, hold: number, cls = ''): Promise<void> {
  const vw = window.innerWidth, vh = window.innerHeight;
  const r = screenRect() ?? { left: vw * 0.4, top: vh * 0.12, width: vw * 0.2, height: vh * 0.1 };
  const wide = cls.split(' ').includes('wide');
  const w = Math.min(vw * (wide ? 0.96 : 0.92), wide ? 980 : 760), hh = Math.min(vh * (wide ? 0.88 : 0.8), wide ? 470 : 420);
  const big = { left: (vw - w) / 2, top: Math.max(12, (vh - hh) / 2 - vh * 0.04), width: w, height: hh };
  const place = (el: HTMLElement, q: { left: number; top: number; width: number; height: number }) => Object.assign(el.style, { left: `${q.left}px`, top: `${q.top}px`, width: `${q.width}px`, height: `${q.height}px` });
  const frame = h('div', { class: `cin-pop ${cls}` }, h('div', { class: 'cin-pop-body' }, body));
  const shade = h('div', { class: 'cin-pop-shade' });
  place(frame, r);
  document.body.append(shade, frame);
  Sound.se('phase');
  await wait(30);
  frame.classList.add('go');
  shade.classList.add('go');
  place(frame, big);
  let skip: () => void = () => {};
  const early = new Promise<void>((res) => { skip = res; });
  frame.addEventListener('click', () => skip());
  await Promise.race([wait(hold + 450), early.then(() => wait(0))]);
  frame.classList.remove('go');
  shade.classList.remove('go');
  place(frame, screenRect() ?? r);
  await wait(420);
  frame.remove();
  shade.remove();
}

/** 伏せ字の大きなマス */
/** 答えの番号の印（①②③。言語によらない） */
const LANE_MARK = ['①', '②', '③', '④'];
export const laneMark = (l: number) => LANE_MARK[l] ?? `${l + 1}`;
/** 答えの呼び名（①4文字） */
export const laneName = (l: number, len: number) => `${laneMark(l)}${t('cin.lenN', { n: len })}`;

/**
 * 3 チーム × 3 つの答えの表（会議室の壁・段階の結果の板）。○＝正解（点）、×＝外れ、…＝保留して次の段へ、空＝まだ相談中
 */
export function laneBoard(st: CinState, mine: TeamId | undefined, cls = '', short = false): HTMLElement {
  const lanes = cinView(st, 'spectator').lanes;
  const rows = (['A', 'B', 'C'] as TeamId[]).map((tm) => {
    const team = st.teams.find((x) => x.id === tm);
    const cells = Array.from({ length: LANES }, (_, l) => {
      const x = team?.lanes?.[l];
      const k = !x ? '' : x.status === 'solved' ? 'ok' : x.status === 'out' ? 'ng' : st.stage > 1 || st.phase === 'verdict' ? 'hold' : '';
      return h('span', { class: `cin-vd ${k}` }, k ? h('i', { class: 'm' }, k === 'ok' ? '○' : k === 'ng' ? '×' : '…') : null, k === 'ok' ? t('cin.board.pts', { n: x!.pts }) : '');
    });
    return h('div', { class: `cin-vrow cin-${tm.toLowerCase()}${tm === mine ? ' mine' : ''}` }, h('b', null, tm), ...cells);
  });
  return h('div', { class: `cin-board cin-lboard ${cls}` }, h('div', { class: 'cin-vrow head' }, h('b', null, ''), ...lanes.map((l) => h('span', { class: 'cin-vd head' }, short ? laneMark(l.lane) : laneName(l.lane, l.len)))), ...rows);
}

/**
 * お題の発表の板：お題の名前と、3 つの答え（ジャンル・文字数・伏せ字・いちばん新しいヒント）。
 * hide：チームごとにヒントが違う問題を、全員が見るホールに映す時（伏せ字だけ）
 */
export function topicCard(st: CinState, team: TeamId | undefined, hide = false): HTMLElement {
  const vs = Array.from({ length: LANES }, (_, l) => cinView(st, 'hero', l));
  return h('div', { class: 'cin-pop-q cin-pop-topic' },
    // 見出しとお題名は一組（iPhone 横では 1 行に並べて、答え 3 つと「会議室へ」の行を板に収める）
    h('div', { class: 'cin-pop-title' },
      h('div', { class: 'cin-pop-head' }, t('cin.show.qHead', { n: Math.min(st.qi + 1, topicCount(st)), max: topicCount(st) })),
      vs[0].topic ? h('div', { class: 'cin-pop-tname' }, vs[0].topic) : null),
    h('div', { class: 'cin-pop-lanes' }, vs.map((v, l) => h('div', { class: 'cin-pop-lane' },
      h('b', { class: 'cin-pop-lmark' }, laneMark(l)),
      h('div', { class: 'cin-pop-lbody' },
        h('small', null, `${t('cin.show.letters', { n: [...v.mask].length })}${v.pic ? `・${t('cin.kind.sil')}` : ''}・${t('cin.show.lanePts', { n: lanePoints(l, 1) })}`),
        bigMask(hide ? v.mask.replace(/[^○ ]/g, '○') : v.mask)),
      h('div', { class: 'cin-pop-hint' }, h('small', null, t('cin.show.hint1')), h('b', null, hide && v.clueMode ? t('cin.x.hintNote') : v.hints[v.hints.length - 1] ?? ''))))),
    team ? h('div', { class: 'cin-pop-foot' }, t('cin.show.goRoom', { team })) : null);
}

function bigMask(mask: string): HTMLElement {
  return h('div', { class: 'cin-mask cin-pop-mask' }, [...mask].map((c) => h('span', { class: c === '○' ? 'tile' : 'tile open' }, c === '○' ? '' : c)));
}

/**
 * シルエット当ての絵（2026-12-04 本人「文字当てとシルエット当て」）。黒一色の絵を明るく反転し、今の段階の所だけを拡大して見せる。
 * 1・2 段階目は一部の拡大（当てにくい）、3 段階目は全体
 */
export function picEl(pic: CinPicView, cls = ''): HTMLElement {
  const pos = (c: number) => (pic.z <= 1 ? 50 : Math.max(0, Math.min(100, ((c * pic.z - 0.5) / (pic.z - 1)) * 100)));
  const img = h('i', { class: 'cin-pic-img' });
  img.style.backgroundImage = `url("${import.meta.env.BASE_URL}assets/cin/sil/${pic.src}")`;
  img.style.backgroundSize = `${Math.round(pic.z * 100)}%`;
  img.style.backgroundPosition = `${pos(pic.x).toFixed(1)}% ${pos(pic.y).toFixed(1)}%`;
  // 拡大して一部だけ見せる段階：縁をぼかして、虫めがねの印で「一部を大きく見ている」と分かるように
  // （2026-12-04 本人の実機「ちょん切れている」：枠の内側で絵がまっすぐ切れて、表示の不具合に見えた）
  const zoom = pic.z > 1.05;
  return h('div', { class: `cin-pic ${cls}${zoom ? ' zoom' : ''}` }, img, zoom ? h('span', { class: 'cin-pic-zoom' }, t('cin.picZoom')) : null);
}

/** お題の板（ホールの大型スクリーン） */
export function questionCard(st: CinState, mask: string, hint: string, team: TeamId | undefined, pic: CinPicView | null = null): HTMLElement {
  // シルエットの問題は、絵を左・答えのマスとヒントを右に並べる（縦に積むと、横画面の板からヒントがはみ出した。2026-12-04 本人の実機）
  const text = [
    bigMask(mask),
    h('div', { class: 'cin-pop-sub' }, t('cin.show.letters', { n: [...mask].length })),
    h('div', { class: 'cin-pop-hint' }, h('small', null, t('cin.show.hint1')), h('b', null, hint)),
  ];
  return h('div', { class: `cin-pop-q${pic ? ' has-pic' : ''}` },
    h('div', { class: 'cin-pop-head' }, t('cin.show.qHead', { n: st.qi + 1, max: topicCount(st) })),
    ...(pic ? [h('div', { class: 'cin-pop-qrow' }, picEl(pic, 'big'), h('div', { class: 'cin-pop-qtext' }, ...text))] : text),
    team ? h('div', { class: 'cin-pop-foot' }, t('cin.show.goRoom', { team })) : null);
}

/**
 * 全体の順位（個人の点）。問題の合間はホールの大型スクリーンに映し、お題の発表ではお題の横に並べる
 * （2026-12-03 本人：順位はスクリーンを見に行かないと見られず、「スクリーン（順位）」のコマンドも分かりにくい）
 */
export function standingsCard(s: GameState, st: CinState, compact = false): HTMLElement {
  const ids = [...st.players].sort((a, b) => (st.pts[b] ?? 0) - (st.pts[a] ?? 0) || (a === 'hero' ? -1 : b === 'hero' ? 1 : 0));
  let rank = 0, prev = Number.NaN;
  const rows = ids.map((id, i) => {
    const p = st.pts[id] ?? 0;
    if (p !== prev) { rank = i + 1; prev = p; }
    const tm = st.team[id] as TeamId | undefined;
    return h('div', { class: `cin-rank-row${id === 'hero' ? ' me' : ''}` },
      h('span', { class: 'n' }, String(rank)),
      tm ? h('span', { class: `cin-rank-tm cin-${tm.toLowerCase()}` }, tm) : h('span', { class: 'cin-rank-tm' }, ''),
      h('span', { class: 'nm' }, shortName(s, id)),
      h('b', { class: 'pt' }, t('cin.show.pts', { n: p })));
  });
  return h('div', { class: `cin-rank${compact ? ' compact' : ''}` },
    h('div', { class: 'cin-pop-head' }, st.qi > 0 ? t('cin.show.rankHead', { n: Math.min(st.qi, topicCount(st)) }) : t('cin.show.rankHead0')),
    h('div', { class: 'cin-rank-list' }, rows));
}

/** 段階の結果の板（会議室の大画面） */
export function verdictCard(st: CinState, mine: TeamId | undefined): HTMLElement {
  if (LANES > 1) return laneVerdictCard(st, mine);
  const rows = (['A', 'B', 'C'] as TeamId[]).map((tm) => {
    const team = st.teams.find((x) => x.id === tm);
    const cells = Array.from({ length: STAGES }, (_, i) => {
      const x = team?.adopted.find((y) => y.stage === i + 1);
      return h('span', { class: `cin-vd ${x ? (x.ok ? 'ok' : 'ng') : ''}` }, x ? (x.ok ? '○' : '×') : '');
    });
    return h('div', { class: `cin-vrow cin-${tm.toLowerCase()}${tm === mine ? ' mine' : ''}` }, h('b', null, tm), ...cells);
  });
  const my = st.teams.find((x) => x.id === mine);
  const last = my?.adopted.find((y) => y.stage === st.stage);
  const head = t('cin.show.vHead', { n: st.qi + 1, st: st.stage });
  const res = !my ? '' : last ? t(last.ok ? 'cin.show.vOk' : 'cin.show.vNg', { text: last.text ?? t('cin.noAnswer') }) : my.status === 'solving' ? t('cin.show.vNone') : t('cin.show.vDone');
  const next = last && !last.ok && st.stage < STAGES ? t('cin.show.vNext') : '';
  return h('div', { class: 'cin-pop-v' },
    h('div', { class: 'cin-pop-head' }, head),
    h('div', { class: 'cin-board cin-pop-board' }, h('div', { class: 'cin-vrow head' }, h('b', null, ''), ...Array.from({ length: STAGES }, (_, i) => h('span', { class: 'cin-vd head' }, String(i + 1)))), ...rows),
    res ? h('div', { class: `cin-pop-res ${last?.ok ? 'ok' : 'ng'}` }, res) : null,
    next ? h('div', { class: 'cin-pop-sub' }, next) : null);
}

/** 段階の結果の板（答えが 3 つの形）：3 チーム × 3 つの表と、自分のチームがこの段で決めた答え・保留した答え */
function laneVerdictCard(st: CinState, mine: TeamId | undefined): HTMLElement {
  const my = st.teams.find((x) => x.id === mine);
  const now = my ? my.adopted.filter((a) => a.stage === st.stage) : [];
  const held = my && my.status === 'solving' ? my.lanes.map((l, i) => (l.status === 'solving' ? i : -1)).filter((i) => i >= 0) : [];
  const lv = cinView(st, 'spectator').lanes;
  const genre = (l: number) => laneName(l, lv[l]?.len ?? 0).slice(laneMark(l).length);
  const lines = now.map((a) => h('div', { class: `cin-pop-res ${a.ok ? 'ok' : 'ng'}` }, `${laneMark(a.lane)}${genre(a.lane)}　`, a.ok ? t('cin.show.vOkPts', { text: a.text ?? '', n: my!.lanes[a.lane].pts }) : t('cin.show.vNg', { text: a.text ?? t('cin.noAnswer') })));
  return h('div', { class: 'cin-pop-v' },
    h('div', { class: 'cin-pop-head' }, t('cin.show.vHead', { n: st.qi + 1, st: st.stage })),
    laneBoard(st, mine, 'cin-pop-board'),
    ...lines,
    held.length ? h('div', { class: 'cin-pop-sub' }, t('cin.show.vHeld', { marks: held.map((l) => `${laneMark(l)}${genre(l)}`).join('・') })) : null,
    !now.length && !held.length && my ? h('div', { class: 'cin-pop-sub' }, t('cin.show.vDone')) : null);
}

/** お題を見た反応（頭の上）。1 問目は多め、2 問目からは 2 人だけ（試合を長くしない） */
export function reactToQuestion(s: GameState, st: CinState, ids: NpcId[]): void {
  const n = st.qi === 0 ? 4 : 2;
  const pick = [...ids].sort((a, b) => hash(`${a}:${st.qi}`) - hash(`${b}:${st.qi}`)).slice(0, n);
  pick.forEach((id, i) => window.setTimeout(() => say(s, id, tn(`cin.react.${hash(`${id}>${st.qi}`) % 8}`, id), 3000), i * 650));
}

/**
 * 会議室に入った時の短いイベント：前の問題の振り返り（ほめる・責める・怪しむ）。
 * 材料は前の問題の推理信用度の動き（正解の採用・誤答の採用・嘘の報告）と、チームの正誤。主人公も話題になる
 */
export function roomOpener(s: GameState, st: CinState, myTeam: TeamId, mates: NpcId[], fast: boolean): { a: NpcId; textA: string; b: CharId; textB: string; c?: { id: NpcId; text: string } } | null {
  if (mates.length < 1) return null;
  const nm = (id: CharId) => shortName(s, id);
  const sorted = [...mates].sort((x, y) => hash(`${x}#${st.qi}`) - hash(`${y}#${st.qi}`));
  const speaker = sorted[0];
  const other = sorted[1] ?? speaker;
  if (st.qi === 0) return { a: speaker, textA: tn('cin.room.first.a', speaker), b: other, textB: tn('cin.room.first.b', other), c: sorted[2] ? { id: sorted[2], text: tn('cin.room.first.c', sorted[2]) } : undefined };
  const prevQ = st.qi - 1;
  const team = st.teams.find((x) => x.id === myTeam)!;
  const members = team.members;
  const log = st.creditLog.filter((x) => x.q === prevQ && members.includes(x.who));
  const liar = log.find((x) => x.kind === 'falseHint');
  const star = log.find((x) => x.kind === 'acceptedCorrect');
  const wrong = log.find((x) => x.kind === 'acceptedWrong');
  const pick = (exclude: CharId) => (sorted.find((x) => x !== exclude) ?? speaker);
  // 怪しむ（嘘の報告）が一番強い話題
  if (liar) {
    const a = pick(liar.who);
    const b: CharId = liar.who === 'hero' ? 'hero' : liar.who;
    return { a, textA: tn('cin.room.sus.a', a, { name: nm(liar.who) }), b, textB: b === 'hero' ? '' : tn('cin.room.sus.b', b as NpcId), c: (() => { const c = sorted.find((x) => x !== a && x !== liar.who); return c ? { id: c, text: tn('cin.room.sus.c', c) } : undefined; })() };
  }
  if (star) {
    const a = pick(star.who);
    return { a, textA: tn(fast ? 'cin.room.fast.a' : 'cin.room.star.a', a, { name: nm(star.who) }), b: star.who, textB: star.who === 'hero' ? '' : tn('cin.room.star.b', star.who as NpcId) };
  }
  if (wrong) {
    const a = pick(wrong.who);
    return { a, textA: tn('cin.room.wrong.a', a, { name: nm(wrong.who) }), b: wrong.who, textB: wrong.who === 'hero' ? '' : tn('cin.room.wrong.b', wrong.who as NpcId) };
  }
  return { a: speaker, textA: tn('cin.room.miss.a', speaker), b: other, textB: tn('cin.room.miss.b', other) };
}

/**
 * お題の後の振り返り（2 問目から、会議室に入った時）。立ち絵を出して 3〜4 言、その間は時計が止まる
 * （2026-12-03 本人：頭の上の吹き出しで流れるだけだったのを、会議室で話し合う場面に。チームの仲が深まる時間）。
 * 材料は roomOpener と同じ（前の問題の信用度の動きとチームの正誤）。主人公は話さず聞く
 */
export function recapLines(s: GameState, st: CinState, myTeam: TeamId, mates: NpcId[], fast: boolean): { speaker: CharId; text: string; expr: string }[] {
  if (!mates.length || st.qi < 1) return [];
  const nm = (id: CharId) => shortName(s, id);
  const sorted = [...mates].sort((x, y) => hash(`${x}#${st.qi}`) - hash(`${y}#${st.qi}`));
  const prevQ = st.qi - 1;
  const team = st.teams.find((x) => x.id === myTeam)!;
  const log = st.creditLog.filter((x) => x.q === prevQ && team.members.includes(x.who));
  const liar = log.find((x) => x.kind === 'falseHint');
  const star = log.find((x) => x.kind === 'acceptedCorrect');
  const wrong = log.find((x) => x.kind === 'acceptedWrong');
  const pick = (...not: CharId[]) => sorted.find((x) => !not.includes(x)) ?? sorted[0];
  const out: { speaker: CharId; text: string; expr: string }[] = [];
  const line = (who: NpcId, key: string, expr: string, vars?: Record<string, string | number>) => out.push({ speaker: who, text: tn(`cin.recap.${key}`, who, vars), expr });
  let a: NpcId;
  if (liar) {
    a = pick(liar.who);
    line(a, 'sus', 'wary', { name: nm(liar.who) });
    if (liar.who !== 'hero' && liar.who !== a) line(liar.who as NpcId, 'sorry', 'sad');
  } else if (star) {
    a = pick(star.who);
    line(a, fast ? 'fast' : 'good', 'smile', { name: nm(star.who) });
    if (star.who !== 'hero' && star.who !== a) line(star.who as NpcId, 'thanks', 'smile');
  } else if (wrong) {
    a = pick(wrong.who);
    line(a, 'blame', 'think', { name: nm(wrong.who) });
    if (wrong.who !== 'hero' && wrong.who !== a) line(wrong.who as NpcId, 'sorry', 'sad');
  } else {
    a = sorted[0];
    line(a, 'miss', 'sad');
  }
  const last = out[out.length - 1].speaker;
  const closer = sorted.find((x) => x !== last && x !== a) ?? sorted.find((x) => x !== last) ?? a;
  line(closer, 'next', 'normal', { n: Math.max(1, st.qs.length - st.qi) });
  return out;
}

/** 部屋を出る NPC と、仲間の「どこ行くの？」 */
export type Errand = 'buy' | 'gift' | 'tip' | 'step';
export function errandLines(s: GameState, who: NpcId, asker: NpcId | null, kind: Errand, lie: boolean): void {
  if (asker) say(s, asker, tn('cin.where.ask', asker), 2600);
  window.setTimeout(() => say(s, who, tn(lie ? `cin.where.lie.${hash(who) % 3}` : `cin.where.${kind}`, who), 3000), asker ? 1300 : 0);
}

export function hash(x: string): number { let v = 7; for (const c of x) v = (v * 31 + c.charCodeAt(0)) >>> 0; return v; }

export { wait };
