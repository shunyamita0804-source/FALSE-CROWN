/**
 * 生活イベント「アロー・ナイト」（仮の名前。docs/arrow_night.md、台詞は data/arrow_night.json）。
 *
 * 2026-12-03 本人の提案：世界の中のバラエティ番組で流行っている「選び合い」の遊び道具を、エミリーが家から持ってくる。
 * 夜の食卓に男女が向かい合って座り、お題 2 問それぞれで、男性のターン → 女性のターンの順に、向かいの誰か 1 人のボタンを押す。
 * せーので卓の真ん中の装置から点が 1 つずつ「ピッ」と進み、選ばれた人へ届く（12-03 本人の作り直し指示）。
 * 誰が何本もらったかは全員に見えるが、誰が送ったかは伏せる。明かされるのは両思いの組だけ。
 *
 * 起きる条件（本人了承 12-03「特殊イベントいい感じ」＝叩きのおすすめ 3 点）
 * - 夜（19:00〜22:00 のうち ARROW.from〜ARROW.to）、主人公のいる棟の人が男女とも 2 人以上、人数の差が 2 人以内。
 * - 生活棟：エミリーが生活棟にいて、主人公がリビングにいる（ボード版）。
 * - 監獄棟：エミリーが監獄棟にいればボード版、いなければココかダニーが言い出す「手作り版」（紙のお題と指さし）。主人公は共同牢にいる。
 * - 生活棟・監獄棟それぞれ大会で 1 回まで。断ったら、別の夜にもう一度誘われる。
 * - 片側 5 人の時は 1 人が端に立つ（司会か見物）。エミリーがその側にいればエミリーが司会。主人公は必ず座る。
 *
 * NPC の選び方（主人公を特別扱いしない。結果は固定しない）：
 *   点 = 好意・信頼（お題ごとの重み）＋色恋の強さ × お題の色恋の重み × 好意 ＋ 少しのゆらぎ
 *   ヘレナは男性を「一番ましな人」（好意 − 警戒）で選ぶ。ロザリーは最後のお題（恋人）で腹黒さに応じて場をかき回すことがある。
 *
 * 送り主は伏せるので、両思いにならなかった矢印は、その場では誰の関係も動かさない（送った本人だけが知っている）。
 * 送った記録は s.flags['arrowLog:<key>'] に残す（翌日の噂・探り合いにつなげる時に使う）。
 */
import data from '../data/arrow_night.json';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { addFriend } from './friendship';
import { clockMinutes } from './clock';
import { addInfo, adjustRel, aliveIds, learn, rel, shortName } from './state';
import { Rng } from './rng';
import type { GameState, House } from './types';

export type ArrowLine = { t: string; v: string };
export interface ArrowPrompt { id: string; r: 1 | 2 | 3; text: string; read: string; w: { trust: number; like: number; romance: number } }
interface ArrowStyle { romance: number; lines: Partial<Record<'join' | 'pick1' | 'pick3' | 'fromHero' | 'mutual' | 'none', ArrowLine>> }
export const ARROW_DATA = data as unknown as {
  prompts: ArrowPrompt[];
  host: Record<'invite' | 'explain' | 'hostSelf' | 'round1' | 'round2' | 'turnM' | 'turnF' | 'press' | 'seeno' | 'mutual' | 'end', ArrowLine>;
  hand: Partial<Record<NpcId, ArrowLine>>;
  standby: Partial<Record<NpcId, ArrowLine>>;
  handRead: ArrowLine;
  handSeeno: ArrowLine;
  styles: Partial<Record<NpcId, ArrowStyle>>;
};

export const EMILY = 'npc_09_asahina' as NpcId;
const HELENA = 'npc_15_helena' as NpcId;
const ROSALIE = 'npc_11_kisaragi' as NpcId;
/** 手作り版を言い出す人（この順で、監獄棟にいる人） */
const HAND_LEADERS = ['npc_03_kurose', 'npc_07_tachibana'] as NpcId[];

/** 調整値（仮。遊んでから直す） */
export const ARROW = {
  /** 誘われる時刻（分）。夕食の後から消灯の少し前まで */
  from: 20 * 60 + 30,
  to: 21 * 60 + 45,
  /** 起きる日の上限（人数が減った終盤は起こさない） */
  lastDay: 8,
  /** 片側の席の数 */
  seats: 4,
  /** 主人公がボタンを押せる時間（ms） */
  pressMs: 10_000,
  /** 主人公と両思いになった相手との友好度（1 問目・最後のお題）。送り主は伏せるので、片思いの矢印では動かない */
  friendMutual: [4, 6],
  /** NPC どうしの両思い */
  npcMutual: 4,
  /** やきもち（最後のお題で、好きな相手と主人公が両思いになった人から主人公へ） */
  jealous: -3,
  /** やきもちを焼く好意の下限 */
  jealousLike: 40,
  /** 監獄棟で遊んだ時の団結 */
  unity: 6,
  /** ゆらぎの大きさ */
  noise: 0.18,
} as const;

export interface ArrowSetup {
  wing: House;
  mode: 'board' | 'hand';
  /** 進行役（お題を読む人）。ボード版はエミリー、手作り版はココかダニー */
  leader: NpcId;
  /** 上の列（主人公の向かい）と下の列（主人公の側）。左から席 1〜4 */
  top: CharId[];
  bottom: CharId[];
  /** 端に立つ人（司会か見物） */
  standing: NpcId | null;
  /** お題 2 問（1 問目は軽いお題、2 問目は「恋人にするなら」） */
  prompts: ArrowPrompt[];
  key: string;
}

const genderOf = (s: GameState, id: CharId): 'm' | 'f' => (id === 'hero' ? s.hero.gender : NPC_BY_ID[id as NpcId].gender);
const doneKey = (wing: House) => `arrow:${wing}`;
const declineKey = (s: GameState) => `arrowNo:${s.day}`;

/** 棟の今の顔ぶれ（主人公を含む） */
function wingMembers(s: GameState, wing: House): CharId[] {
  return aliveIds(s).filter((id) => s.actors[id].house === wing);
}

/** いま誘われる条件がそろっているか（時刻と部屋は見ない）。そろっていれば席の割り当て */
export function arrowSetup(s: GameState, opts: { ignoreDone?: boolean } = {}): ArrowSetup | null {
  const wing = s.actors.hero.house;
  if (!wing || !s.actors.hero.alive || s.day > ARROW.lastDay) return null;
  if (!opts.ignoreDone && (s.flags[doneKey(wing)] || s.flags[declineKey(s)])) return null;
  const members = wingMembers(s, wing);
  const emilyHere = members.includes(EMILY);
  let mode: 'board' | 'hand';
  let leader: NpcId;
  if (emilyHere) { mode = 'board'; leader = EMILY; }
  else if (wing === 'prison') {
    const l = HAND_LEADERS.find((n) => members.includes(n));
    if (!l) return null;
    mode = 'hand'; leader = l;
  } else return null;
  const men = members.filter((id) => genderOf(s, id) === 'm');
  const women = members.filter((id) => genderOf(s, id) === 'f');
  if (men.length < 2 || women.length < 2 || Math.abs(men.length - women.length) > 2) return null;
  const rng = Rng.derive(s.seed, `arrow:${s.day}:${wing}`);
  // 片側 5 人：1 人が端に立つ。エミリーがその側にいれば司会、いなければ乗り気の薄い人（追従性の低い人）
  let standing: NpcId | null = null;
  const trim = (side: CharId[]): CharId[] => {
    if (side.length <= ARROW.seats) return side;
    const npcs = side.filter((id): id is NpcId => id !== 'hero');
    standing = npcs.includes(EMILY) && mode === 'board' ? EMILY
      : [...npcs].sort((a, b) => (NPC_BY_ID[a].personality.followership ?? 50) - (NPC_BY_ID[b].personality.followership ?? 50) || a.localeCompare(b))[0];
    return side.filter((id) => id !== standing);
  };
  const mSeat = trim(men);
  const wSeat = trim(women);
  if (mSeat.length > ARROW.seats || wSeat.length > ARROW.seats) return null;
  const mine = s.hero.gender === 'm' ? mSeat : wSeat;
  const other = s.hero.gender === 'm' ? wSeat : mSeat;
  // 席順はその夜で決まる（主人公の席もばらばら）
  const pick = (r: number) => ARROW_DATA.prompts.filter((p) => p.r === r);
  return {
    wing, mode, leader, standing,
    top: rng.shuffle([...other]),
    bottom: rng.shuffle([...mine]),
    prompts: [rng.pick([...pick(1), ...pick(2)]), rng.pick(pick(3))],
    key: `${s.day}:${wing}`,
  };
}

/** 時刻の窓の中か */
export const arrowTime = (s: GameState): boolean => s.phase === 'night' && clockMinutes(s) >= ARROW.from && clockMinutes(s) < ARROW.to;

/** 主人公がいるべき部屋（生活棟はリビング、監獄棟は共同牢） */
export const arrowRoom = (wing: House): string => (wing === 'living' ? 'dining' : 'prison_cells');

/** 1 人が向かいの誰を選ぶか（null＝押さない） */
export function npcChoice(s: GameState, chooser: NpcId, targets: CharId[], p: ArrowPrompt, rng: Rng): CharId | null {
  if (!targets.length) return null;
  const st = ARROW_DATA.styles[chooser];
  const romance = st?.romance ?? 0.4;
  const pers = NPC_BY_ID[chooser].personality;
  // ロザリー：最後のお題（恋人）で、腹黒さに応じて「場をかき回す」（いちばん意外な人へ）
  if (chooser === ROSALIE && p.r === 3 && rng.chance((pers.scheming ?? 50) / 250)) {
    return [...targets].sort((a, b) => rel(s, chooser, a).like - rel(s, chooser, b).like)[0];
  }
  let best: CharId | null = null;
  let bestV = -Infinity;
  for (const t of targets) {
    const r = rel(s, chooser, t);
    const like = r.like / 100;
    const trust = r.trust / 100;
    let v: number;
    if (chooser === HELENA && genderOf(s, t) === 'm') v = like - r.wary / 100 - r.hostility / 100; // 消去法
    else v = p.w.like * like + p.w.trust * trust + p.w.romance * romance * Math.max(0, like);
    v += rng.gauss(0, ARROW.noise);
    if (v > bestV) { bestV = v; best = t; }
  }
  return best;
}

export interface ArrowRound {
  prompt: ArrowPrompt;
  /** 席の人 → 選んだ人（null＝押さなかった） */
  picks: Partial<Record<CharId, CharId | null>>;
  /** 両思いの組 */
  mutual: [CharId, CharId][];
}

/** 男性の席・女性の席（男性のターンが先） */
export function arrowSides(s: GameState, st: ArrowSetup): { men: CharId[]; women: CharId[] } {
  const topMen = st.top.length ? genderOf(s, st.top[0]) === 'm' : s.hero.gender !== 'm';
  return topMen ? { men: st.top, women: st.bottom } : { men: st.bottom, women: st.top };
}

/** 1 問の NPC の選択（主人公の選択には左右されない。主人公の分は null のまま） */
export function npcPicks(s: GameState, st: ArrowSetup, round: number): Partial<Record<CharId, CharId | null>> {
  const p = st.prompts[round];
  const rng = Rng.derive(s.seed, `arrow:${st.key}:r${round}`);
  const picks: Partial<Record<CharId, CharId | null>> = {};
  for (const id of [...st.top, ...st.bottom]) {
    const across = st.top.includes(id) ? st.bottom : st.top;
    picks[id] = id === 'hero' ? null : npcChoice(s, id as NpcId, across, p, rng);
  }
  return picks;
}

/** 選択がそろった 1 問を、両思いの組と合わせて返す */
export function finishRound(st: ArrowSetup, round: number, picks: Partial<Record<CharId, CharId | null>>): ArrowRound {
  const mutual: [CharId, CharId][] = [];
  for (const a of st.top) {
    const b = picks[a];
    if (b && picks[b] === a) mutual.push([a, b]);
  }
  return { prompt: st.prompts[round], picks, mutual };
}

/** 1 問の NPC の選択を決め、主人公の選択と合わせて両思いを出す */
export function playRound(s: GameState, st: ArrowSetup, round: number, heroPick: CharId | null): ArrowRound {
  return finishRound(st, round, { ...npcPicks(s, st, round), hero: heroPick });
}

/** 1 問で、それぞれが受け取った矢印の本数（送り主は伏せる） */
export function arrowCounts(rd: ArrowRound): Map<CharId, number> {
  const got = new Map<CharId, number>();
  for (const v of Object.values(rd.picks)) if (v) got.set(v, (got.get(v) ?? 0) + 1);
  return got;
}

/** 2 問の結果をまとめて当てる（両思いの友好度・好意、やきもち、記録、団結）。片思いの矢印は送り主が伏せられているので関係を動かさない */
export function resolveArrow(s: GameState, st: ArrowSetup, rounds: ArrowRound[]): void {
  s.flags[doneKey(st.wing)] = s.day;
  const seated = [...st.top, ...st.bottom];
  const watchers = [...seated, ...(st.standing ? [st.standing] : [])];
  rounds.forEach((rd, i) => {
    const tag = `arrow:${st.key}:r${i}`;
    for (const [a, b] of rd.mutual) {
      if (a === 'hero' || b === 'hero') addFriend(s, 'hero', a === 'hero' ? b : a, ARROW.friendMutual[i] ?? 4, `${tag}:m`);
      else { adjustRel(s, a, b, { like: ARROW.npcMutual }); adjustRel(s, b, a, { like: ARROW.npcMutual }); }
    }
    // やきもち（最後のお題）：主人公と両思いになった相手に、自分も矢印を出していて（本人は自分の矢印を知っている）、好意の強い人
    if (rd.prompt.r === 3) {
      const m = rd.mutual.find(([a, b]) => a === 'hero' || b === 'hero');
      if (m) {
        const partner = m[0] === 'hero' ? m[1] : m[0];
        for (const y of seated) {
          if (y === 'hero' || y === partner || rd.picks[y] !== partner) continue;
          if (rel(s, y, partner).like >= ARROW.jealousLike) adjustRel(s, y, 'hero', { like: ARROW.jealous });
        }
      }
    }
  });
  // 記録：その場の全員が見た事実（両思いの組と、もらった本数。誰が送ったかは書かない）
  const lines: string[] = [];
  for (const rd of rounds) for (const [a, b] of rd.mutual) lines.push(`「${rd.prompt.text}」で${shortName(s, a)}と${shortName(s, b)}が両思い`);
  const counts = rounds.map((rd) => {
    const got = [...arrowCounts(rd)].sort((x, y) => y[1] - x[1]).map(([id, n]) => `${shortName(s, id)}${n}本`);
    return `「${rd.prompt.text}」は${got.join('・') || 'なし'}`;
  });
  const text = `アロー・ナイト（DAY${s.day}）：${lines.length ? lines.join('、') : '両思いはなし'}。もらった矢印は、${counts.join('、')}。誰が送ったかは分からない。`;
  const about = [...new Set(rounds.flatMap((rd) => rd.mutual.flat()))];
  const info = addInfo(s, { kind: 'fact', text, truth: true, about: about.length ? about : seated.slice(0, 2), source: 'public', value: 1, tags: ['arrow', 'sighting'], data: { rounds: rounds.map((rd) => ({ prompt: rd.prompt.id, mutual: rd.mutual })) } });
  for (const w of watchers) learn(s, w, info.id, w === 'hero' ? 'self' : 'public', 1);
  // 伏せた送り主の記録（送った本人だけが知っている。翌日の噂・探り合いで使う）
  s.flags[`arrowLog:${st.key}`] = JSON.stringify(rounds.map((rd) => rd.picks));
  // 監獄棟：団結が上がる
  if (st.wing === 'prison' && s.wing) s.wing.unity = Math.min(100, s.wing.unity + ARROW.unity);
}

/** 断った：その夜はもう誘われない（別の夜にもう一度） */
export function declineArrow(s: GameState): void { s.flags[declineKey(s)] = true; }

/** 席の人の台詞（その人の台詞が無ければ null） */
export function styleLine(id: CharId, k: keyof ArrowStyle['lines']): ArrowLine | null {
  if (id === 'hero') return null;
  return ARROW_DATA.styles[id as NpcId]?.lines[k] ?? null;
}
