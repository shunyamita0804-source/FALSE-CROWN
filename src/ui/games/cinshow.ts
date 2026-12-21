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
import { CIN, cinView, lanePoints, LANES, othersMarks, STAGES, topicCount, type CinPicView, type CinState, type TeamId } from '../../matches/cin';
import { h } from '../dom';
import { face } from '../art';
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
export async function popOut(body: HTMLElement, hold: number, cls = '', until?: () => boolean): Promise<void> {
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
  // until：場面が変わったら閉じる（段階の結果の板は、判定の時間が終わるまで出しておく）
  let iv = 0;
  const gone = until ? new Promise<void>((res) => { iv = window.setInterval(() => { if (until()) res(); }, 200); }) : null;
  await Promise.race([wait(hold + 450), early.then(() => wait(0)), ...(gone ? [gone] : [])]);
  window.clearInterval(iv);
  frame.classList.remove('go');
  shade.classList.remove('go');
  place(frame, screenRect() ?? r);
  await wait(420);
  frame.remove();
  shade.remove();
}

/**
 * 「第◯お題・第◯ラウンド」の大きな帯（2026-12-10 本人「お題とラウンド毎に大きい表示でパッと出てきてスッとなくなって、
 * いまいくつ目のお題の何ラウンド目かがしっかりわかるように」）。画面の真ん中の少し上に横長の帯で出し、約 2 秒で消える。
 * 押せない（pointer-events: none）ので操作の邪魔をしない。sub は下の小さな 1 行（新しいヒント・残りの答え）
 */
export function roundBanner(st: CinState, sub = ''): void {
  document.querySelector('.cin-banner')?.remove();
  const last = st.stage >= STAGES;
  const el = h('div', { class: `cin-banner${last ? ' last' : ''}`, role: 'status', 'aria-live': 'polite' },
    h('div', { class: 'cin-banner-in' },
      h('div', { class: 'cin-banner-q' }, t('cin.banner.topic', { n: Math.min(st.qi + 1, topicCount(st)) }), h('small', null, t('cin.qOf', { max: topicCount(st) }))),
      h('div', { class: 'cin-banner-r' }, t('cin.banner.round', { st: st.stage }), last ? h('span', { class: 'cin-banner-tag' }, t('cin.banner.last')) : h('small', null, t('cin.banner.of', { max: STAGES }))),
      sub ? h('div', { class: 'cin-banner-sub' }, sub) : null));
  document.body.append(el);
  Sound.se('phase');
  window.setTimeout(() => el.remove(), 2600);
}

/** 伏せ字の大きなマス */
/**
 * 答えの呼び名は文字数そのもの（4文字・6文字・8文字。2026-12-05 本人：①②③は段階の番号・チーム ABC・会議室 ABC と紛れて分かりにくい）。
 * お題の答えは必ず 4・6・8 文字なので、伏せ字のマスの数がそのまま名前になる。文字数が分からない時だけ番号
 */
/**
 * 答えの呼び名は色だけ（1 つ目＝赤・2 つ目＝青・3 つ目＝緑。2026-12-06 本人「赤の答えはたなばただと思う」の方が分かりやすい、
 * 「文字数はもういいから色に。5 文字とかも対応が簡単」）。文字数は伏せ字のマスで見える。len は呼び出し側の都合で残す
 */
export const laneName = (l: number, _len?: number) => t(`cin.lc.${l}`);
/** 答えの色のクラス（style.css の .lc0〜.lc2） */
export const laneCls = (l: number) => `lc${l}`;

/**
 * 3 チーム × 3 つの答えの表（会議室の壁・答え合わせの板）。2026-12-05 本人の進行案 v2：
 * 自分のチーム＝回答の後は○×と点、それまでは暫定の答え。ほかのチーム＝○×と点（言葉は伏せる。options.othersMarks が false なら答え合わせまで「回答済み」だけ）。
 * text：マスに文字も入れる（板。自分のチームは出した答え、ほかのチームは「正解 8点」「外れ」）
 */
export function laneBoard(st: CinState, mine: TeamId | undefined, cls = '', text = false): HTMLElement {
  const lanes = cinView(st, 'spectator').lanes;
  const over = st.phase === 'reveal' || st.phase === 'break' || st.phase === 'done';
  const rows = (['A', 'B', 'C'] as TeamId[]).map((tm) => {
    const team = st.teams.find((x) => x.id === tm);
    const own = tm === mine;
    // 回答済み：解き終えたか、このラウンドの回答を済ませた（ほかのチームの○×は答え合わせまで伏せる）
    const sent = !!team && (team.status !== 'solving' || team.sent === st.stage);
    const cells = Array.from({ length: LANES }, (_, l) => {
      const x = team?.lanes?.[l];
      const done = x && x.status !== 'solving';
      // ほかのチームも○×は回答のたびに見せる（othersMarks。答えの言葉は出さない。2026-12-11 本人「他のチームの○×がつかない」）
      const marks = own || over || othersMarks();
      const k = !x ? '' : done && marks ? (x.status === 'solved' ? 'ok' : 'ng') : own && x.pick ? 'pick' : own && x.miss?.length ? 'retry' : !own && marks && x.miss?.length ? 'oretry' : sent ? 'sent' : '';
      const ans = own ? [...(team?.adopted ?? [])].reverse().find((a) => a.lane === l)?.text ?? null : null;
      const label = k === 'ok' ? (text ? (own ? t('cin.board.mineOk', { text: ans ?? '', n: x!.pts }) : t('cin.board.ok', { n: x!.pts })) : t('cin.board.pts', { n: x!.pts }))
        : k === 'ng' ? (text ? (own ? t('cin.board.mineNg', { text: ans ?? t('cin.noAnswer') }) : t('cin.board.ng')) : '')
          : k === 'sent' ? t('cin.board.sent')
            : k === 'pick' ? t('cin.board.pick', { text: x!.pick!.text })
              : k === 'retry' ? t('cin.board.retry', { text: x!.miss![x!.miss!.length - 1] })
                : k === 'oretry' ? (text ? t('cin.board.oretry') : '') : '';
      return h('span', { class: `cin-vd ${k === 'oretry' ? 'ng retry' : k}${text ? ' txt' : ''}` }, k === 'ok' || k === 'ng' || k === 'oretry' ? h('i', { class: 'm' }, k === 'ok' ? '○' : '×') : null, label ? h('span', { class: 'cin-vd-t' }, label) : null);
    });
    return h('div', { class: `cin-vrow cin-${tm.toLowerCase()}${own ? ' mine' : ''}` }, h('b', null, tm), ...cells);
  });
  return h('div', { class: `cin-board cin-lboard ${cls}` }, h('div', { class: 'cin-vrow head' }, h('b', null, ''), ...lanes.map((l) => h('span', { class: `cin-vd head ${laneCls(l.lane)}` }, laneName(l.lane, l.len)))), ...rows);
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
    h('div', { class: 'cin-pop-lanes' }, vs.map((v, l) => h('div', { class: `cin-pop-lane ${laneCls(l)}` },
      h('b', { class: `cin-pop-lmark ${laneCls(l)}` }, laneName(l, [...v.mask].length)),
      h('div', { class: 'cin-pop-lbody' },
        h('small', null, `${v.pic ? `${t('cin.kind.sil')}・` : ''}${t('cin.show.lanePts', { n: lanePoints(l, 1) })}`),
        bigMask(hide ? v.mask.replace(/[^○ ]/g, '○') : v.mask)),
      h('div', { class: 'cin-pop-hint' }, h('small', null, t('cin.show.hint1')), h('b', null, hide && v.clueMode ? t('cin.x.hintNote') : v.hints[v.hints.length - 1] ?? ''))))),
    team ? h('div', { class: 'cin-pop-foot' }, t('cin.show.goRoom', { team })) : null);
}

/**
 * ホールの大型スクリーンに映すお題（2026-12-06 本人の実機：答え 3 つの板がスクリーンに収まらず見切れていた）。
 * お題名を 1 行、答え 3 つを横に並べて伏せ字だけ（ヒントはチームごとに違うので会議室で）
 */
export function hallTopicCard(st: CinState): HTMLElement {
  const vs = Array.from({ length: LANES }, (_, l) => cinView(st, 'hero', l));
  return h('div', { class: 'cin-hallt' },
    h('div', { class: 'cin-hallt-head' }, h('span', null, t('cin.show.qHead', { n: Math.min(st.qi + 1, topicCount(st)), max: topicCount(st) })), vs[0].topic ? h('b', null, vs[0].topic) : null),
    h('div', { class: 'cin-hallt-lanes' }, vs.map((v, l) => h('div', { class: `cin-hallt-lane ${laneCls(l)}` },
      h('b', null, laneName(l, [...v.mask].length)),
      bigMask(v.mask.replace(/[^○ ]/g, '○'))))),
    h('div', { class: 'cin-hallt-note' }, t('cin.x.hintNote')));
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
 * 順位の一覧は縦に読む（2026-12-18 本人の通し：左の列が上から 1〜4 位、真ん中 5〜8 位、右 9〜12 位）。
 * 列の数は CSS が決める（2 列／3 列）ので、どちらの行数も渡しておく
 */
export const colRows = (n: number) => `--r2:${Math.max(1, Math.ceil(n / 2))};--r3:${Math.max(1, Math.ceil(n / 3))}`;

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
    h('div', { class: 'cin-rank-list', style: colRows(rows.length) }, rows));
}

/**
 * チーム発表（2026-12-06 本人「チームがバラバラで分かりにくい。A・B・C で並べて全画面でバンと出す」）。
 * くじを全員が引いた時にスクリーンから全画面へ飛び出し、作戦の時間の間はホールのスクリーンに映す
 */
export function teamsCard(s: GameState, st: CinState, compact = false): HTMLElement {
  const mine = st.team.hero as TeamId | undefined;
  const cols = (['A', 'B', 'C'] as TeamId[]).map((x) => {
    const ms = [...(st.teams.find((y) => y.id === x)?.members ?? [])].sort((a, b) => (a === 'hero' ? -1 : b === 'hero' ? 1 : 0));
    return h('div', { class: `cin-teams-col cin-${x.toLowerCase()}${x === mine ? ' mine' : ''}` },
      h('div', { class: 'cin-teams-tag' }, t('cin.teamTag', { team: x })),
      ...ms.map((id) => h('div', { class: `cin-teams-who${id === 'hero' ? ' me' : ''}` }, face(id, 'cin-teams-face'), h('span', null, id === 'hero' ? t('cin.plan.you', { name: shortName(s, id) }) : shortName(s, id)))));
  });
  return h('div', { class: `cin-teams${compact ? ' compact' : ''}` },
    // ホールのスクリーン（660×190）では見出しを出さない（2026-12-06 本人の実機：見出しと 4 人目が見切れた）
    compact ? null : h('div', { class: 'cin-pop-head' }, t('cin.plan.head')),
    h('div', { class: 'cin-teams-cols' }, ...cols),
    compact ? null : h('div', { class: 'cin-pop-sub' }, t('cin.plan.sub', { m: Math.round(((CIN.approved as { planSeconds?: number }).planSeconds ?? 120) / 60) })));
}

/**
 * ラウンドの回答の結果の板（会議室の大画面。2026-12-10 本人：ラウンドごとに回答、○は確定・×だけ次のラウンドで探る）。
 * このラウンドで出した答えの○×、前のラウンドまでに確定した答え、出さなかった答え。お題が終わったチームは合計と待ち
 */
export function teamResultCard(st: CinState, mine: TeamId): HTMLElement {
  const my = st.teams.find((x) => x.id === mine);
  const lv = cinView(st, 'spectator').lanes;
  const round = my?.sent ?? st.stage;
  const rows = (my?.lanes ?? []).map((l, i) => {
    const a = [...(my?.adopted ?? [])].reverse().find((x) => x.lane === i);
    const now = !!a && a.stage === round;
    const ok = l.status === 'solved';
    const k = ok ? (now ? 'ok' : 'prev') : l.status === 'out' ? 'ng' : now ? 'retry' : 'skip';
    return h('div', { class: `cin-res-row ${k === 'prev' ? 'ok prev' : k === 'retry' ? 'ng retry' : k === 'skip' ? 'skip' : k}` },
      h('b', { class: laneCls(i) }, laneName(i, lv[i]?.len ?? 0)),
      h('span', { class: 'cin-res-text' }, k === 'skip' ? '―' : a?.text ?? t('cin.noAnswer')),
      h('i', { class: 'm' }, ok ? '○' : k === 'skip' ? '' : '×'),
      h('small', null, ok ? (now ? t('cin.show.rPts', { n: l.pts, st: l.stage ?? 1 }) : `${t('cin.show.rPrev')} ${t('cin.show.rPts', { n: l.pts, st: l.stage ?? 1 })}`)
        : k === 'retry' ? t('cin.show.rRetry') : k === 'skip' ? t('cin.show.rSkip') : t('cin.show.rNg')));
  });
  const sum = (my?.lanes ?? []).reduce((n, l) => n + l.pts, 0);
  const waiting = st.teams.filter((x) => x.status === 'solving').length;
  const going = my?.status === 'solving';
  return h('div', { class: 'cin-pop-v cin-pop-res-card' },
    h('div', { class: 'cin-pop-head' }, t('cin.show.rHead', { n: st.qi + 1, st: round, team: mine })),
    h('div', { class: 'cin-res-rows' }, ...rows),
    going ? h('div', { class: 'cin-pop-res retry' }, t('cin.show.rNext', { st: Math.min(STAGES, round + 1) }))
      : h('div', { class: `cin-pop-res ${sum > 0 ? 'ok' : 'ng'}` }, t(sum > 0 ? 'cin.show.rSum' : 'cin.show.rZero', { n: sum })),
    going ? null : h('div', { class: 'cin-pop-sub' }, waiting ? t('cin.show.rWait', { n: waiting }) : t('cin.show.rAll')));
}

/**
 * 点の分け方の結果（2026-12-18 本人の通し「結局みんな何点もらって、自分が何点もらったのか分からない」）。
 * チームの 4 人の顔・名前・もらった点。自分は光で囲む。多い順（同じなら自分が先）
 * 箱は cin-allocres（相談の画面の分ける箱 cin-alloc と同じ名前だと、2 列の並びが分ける箱にも効いて 4 人が 2 段に折り返し、
 * 下の段を操作できなかった。2026-12-19 本人の実機）
 */
export function splitAllocEl(members: CharId[], alloc: Record<string, number>, name: (id: CharId) => string, self: CharId | 'spectator'): HTMLElement {
  const ids = [...members].sort((a, b) => (alloc[b] ?? 0) - (alloc[a] ?? 0) || (a === self ? -1 : b === self ? 1 : 0));
  return h('div', { class: 'cin-allocres' }, ids.map((id) => h('div', { class: `cin-alloc-row${id === self ? ' me' : ''}` },
    face(id, 'xs'), h('span', { class: 'nm' }, id === self ? t('cin.me') : name(id)), h('b', null, t('cin.split.gotPts', { n: alloc[id] ?? 0 })))));
}
/** 分け方の決まり方の 1 行（全員賛成／賛成の多い案／決まりの分け方・時間切れ） */
export function splitHowText(how: string, byName: string, yes: number, late: boolean): string {
  return how === 'agreed' ? t('cin.split.settledOk') : how === 'majority' ? t('cin.split.settledMaj', { name: byName, n: yes }) : t(late ? 'cin.split.settledLate' : 'cin.split.settledFb');
}
/** 分け方が決まった時の板（会議室の相談の画面を見ていない時に飛び出す） */
export function splitResultCard(s: GameState, st: CinState, mine: TeamId): HTMLElement | null {
  const tm = st.teams.find((x) => x.id === mine);
  const sp = tm?.split;
  if (!tm || !sp?.final) return null;
  // 休憩に出す時はお題の番号が先に進んでいるので、そのチームの最後の分け方を見る（2026-12-21 通しの確認：「賛成の多かったの案」と名前が抜けていた）
  const by = [...(st.splits ?? [])].reverse().find((x) => x.team === mine)?.by ?? null;
  return h('div', { class: 'cin-pop-v cin-pop-split-card' },
    h('div', { class: 'cin-pop-head' }, t('cin.split.resultHead', { team: mine, n: sp.pool })),
    h('div', { class: 'cin-pop-sub' }, splitHowText(sp.how ?? 'fallback', by ? (by === 'hero' ? t('cin.me') : shortName(s, by)) : '', sp.yes ?? 0, !!sp.late)),
    splitAllocEl(tm.members, sp.final, (id) => shortName(s, id), 'hero'));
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
    if (liar.who !== 'hero' && liar.who !== a && mates.includes(liar.who as NpcId)) line(liar.who as NpcId, 'sorry', 'sad');
  } else if (star) {
    a = pick(star.who);
    line(a, fast ? 'fast' : 'good', 'smile', { name: nm(star.who) });
    if (star.who !== 'hero' && star.who !== a && mates.includes(star.who as NpcId)) line(star.who as NpcId, 'thanks', 'smile');
  } else if (wrong) {
    a = pick(wrong.who);
    line(a, 'blame', 'think', { name: nm(wrong.who) });
    if (wrong.who !== 'hero' && wrong.who !== a && mates.includes(wrong.who as NpcId)) line(wrong.who as NpcId, 'sorry', 'sad');
  } else {
    a = sorted[0];
    line(a, 'miss', 'sad');
  }
  const last = out[out.length - 1].speaker;
  const closer = sorted.find((x) => x !== last && x !== a) ?? sorted.find((x) => x !== last) ?? a;
  // 残りのお題の数（qs は答えの数で、お題 3 つなら 9。2026-12-21 通しの確認：最後のお題で「あと7問！」と言っていた）
  line(closer, 'next', 'normal', { n: Math.max(1, topicCount(st) - st.qi) });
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
