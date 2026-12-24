/**
 * 情報の波紋（2026-12-06 本人案「メダルを優勝の鍵に」、設計案の「情報と会話：友好度の代わりに『波紋』を作る」）。
 *
 * 情報の売買と会話は友好度を動かさない。その代わり、誰が誰に話したかを記録し（core/state.ts の learn → recordTell）、
 * あとで他の人の口から戻ってくるようにする。主人公がやっても NPC がやっても同じ決まり（主人公補正なし）。
 * どの展開も実際に起きたこと（記録した受け渡し）からだけ作る。根拠のない告発が自動で通ることはしない。
 *
 * - え、あの人が？（resale）：主人公が話した相手が、それを別の人に回した。回された人と話すと「その話、○○から聞いたよ」。
 *   腹黒さか欲が高い人だけが、買った話を売り回す（passOnOk）。
 * - 誰にでも言うんだ（blab）：同じ話を 2 人以上に話し、その 2 人が話すと気づく。「あなたにだけ」と約束していれば
 *   「私にだけって言ってたよね」。噂「○○は誰にでも話す」が広まり、その噂を知る人は話を安くしか買わない。
 * - 言わないって言ったよね（leak）：内緒で打ち明けられた話を主人公が他へ話し、打ち明けた本人がそれを知る。
 * - 秘密が本人に届く（owner）：誰かの話を回した先から、本人の耳に入る。本人は話した相手を責める（怒る・取引・落ち込む）。
 * - さっき組もうって言ってたのに／ちょっと仲良かったのに（switch）：「次は協力しよう」の約束をした人が、クラウン・マッチの集合の時に
 *   もっと強い相手に乗り換える。約束を守る値が低い人（気まぐれ）と、合理性が高く情の薄い人（drift）。
 *   集合の時に見えるので手帳に残り、結果発表の後に本人が言い訳をしに来る。
 *
 * 動くのは見えない好感・信頼（adjustRel）と、返事・噂・相手の態度。友好度は動かさない（本人案）。
 * 台詞は data/ripple.json。場面は app/ripple.ts。
 */
import rippleJson from '../data/ripple.json';
import { HIDDEN, type CharId, type Hidden, type NpcId } from '../data/characters';
import { t } from '../i18n/i18n';
import { perceivedStrength } from '../npc/negotiation';
import { makePledge } from './aftermath';
import { isTrueAlly } from './friendship';
import { Rng } from './rng';
import { addInfo, adjustRel, aliveIds, allied, learn, pledged, rel, rippleOf, shortName } from './state';
import type { GameState, Info, RippleDue, RippleTell } from './types';

/** 調整値（仮の値） */
export const RIPPLE = {
  /** 「誰にでも話す」という噂を知っている人が、その人の話に払う値段の倍率 */
  blabPrice: 0.6,
  /** 「あなたにだけ」と約束した時の値段の倍率 */
  onlyPrice: 1.3,
  /** 2 人が話した時に、気づく・伝える見込み（同じ 2 人・同じ日に 1 回だけ判定） */
  meetChance: 0.45,
  /** 本人に伝えるのは、本人への好感がこの値より上の人か、腹黒さが 6 以上の人（波風を立てたい） */
  tellOwnerLike: 25,
  /** 見えない関係の動き */
  blab: { trust: -5, like: -1 },
  blabOnly: { trust: -12, like: -4 },
  leak: { trust: -10, like: -3 },
  owner: { angry: { trust: -12, hostility: 8 }, sad: { trust: -8, like: -5 }, refuse: { trust: -10, hostility: 6 }, pay: { trust: -2 } },
  /** 取引を持ちかける人が求める口止めのメダル */
  ownerPrice: 2,
  /** 謝った時に戻る信頼・言い返した時の敵意 */
  sorry: { trust: 3 },
  defy: { hostility: 4, like: -2 },
  /** NPC どうし：売り回し・誰にでも話す・秘密を回した相手への動き */
  npcResale: { trust: -4 },
  npcBlab: { trust: -5 },
  npcOwner: { trust: -12, hostility: 8 },
  /** 乗り換え：上回る強さの差（気まぐれ／合理的）と見込み */
  switchGap: { fickle: 0.15, drift: 0.3 },
  driftChance: 0.35,
  /** 乗り換えられた NPC の側 */
  npcSwitched: { trust: -6, like: -2 },
  /** 戻ってくる場面は、起きてからこの日数まで */
  keepDays: 2,
} as const;

type LineT = [string, string];
export type OwnerMood = 'angry' | 'deal' | 'sad';
export interface RipplePerson {
  resale: LineT; blab: LineT; blabOnly: LineT; leak: LineT;
  ownerMood: OwnerMood; owner: LineT; ownerPay?: LineT; ownerRefuse?: LineT;
  sorry: LineT; defy: LineT; switch: LineT; drift: LineT;
}
const DATA = rippleJson as unknown as { people: Partial<Record<NpcId, RipplePerson>>; generic: RipplePerson };

export const rippleLines = (npc: CharId): RipplePerson => DATA.people[npc as NpcId] ?? DATA.generic;

const hid = (id: CharId): Hidden => (HIDDEN[id] ?? {}) as Hidden;
const v = (id: CharId, k: keyof Hidden): number => Number(hid(id)[k] ?? 5);
const isNpc = (s: GameState, id: CharId): boolean => id !== 'hero' && !!s.actors[id];

/** from→to の最後の受け渡し */
export function tellOf(s: GameState, infoId: string, to: CharId, from?: CharId): RippleTell | undefined {
  const r = s.ripple;
  if (!r) return undefined;
  for (let k = r.tells.length - 1; k >= 0; k--) {
    const x = r.tells[k];
    if (x.i === infoId && x.to === to && (!from || x.f === from)) return x;
  }
  return undefined;
}

/** 誰が話を回してよいと思うか：買った話は腹黒さか欲が高い人だけが売り回す。「あなたにだけ」と言われた話は、約束を守る人は回さない */
export function passOnOk(s: GameState, holder: CharId, infoId: string): boolean {
  if (holder === 'hero') return true;
  const got = tellOf(s, infoId, holder);
  if (!got) return true;
  if (got.only && v(holder, 'promise') >= 7) return false;
  if (got.secret && v(holder, 'promise') >= 6) return false;
  if (got.paid && v(holder, 'scheming') < 5 && v(holder, 'greed') < 7) return false;
  return true;
}

/** viewer が「who は誰にでも話す」という噂を知っているか */
export function blabberKnown(s: GameState, viewer: CharId, who: CharId): boolean {
  const id = `rp_blab_${who}`;
  return !!s.infos[id] && !!s.actors[viewer]?.knows[id];
}

const done = (s: GameState, key: string): boolean => rippleOf(s).done.includes(key);
const mark = (s: GameState, key: string): void => {
  const r = rippleOf(s);
  r.done.push(key);
  if (r.done.length > 800) r.done.splice(0, r.done.length - 800);
};

function addDue(s: GameState, key: string, due: Omit<RippleDue, 'd'>): void {
  if (done(s, `due:${key}`)) return;
  mark(s, `due:${key}`);
  rippleOf(s).due.push({ ...due, d: s.day });
}

/** 「○○は誰にでも話す」という噂（1 人に 1 つ）を、聞いた人に覚えさせる */
function blabRumor(s: GameState, who: CharId, hearers: CharId[]): void {
  const id = `rp_blab_${who}`;
  if (!s.infos[id]) addInfo(s, { id, kind: 'rumor', text: t('rp.blabRumor', { name: shortName(s, who) }), truth: true, about: [who], source: hearers[0] ?? 'world', value: 1, tags: ['ripple', 'blab'] });
  for (const h of hearers) if (h !== who) learn(s, h, id, 'self', 1);
}

/** その 2 人・その日に、気づく・伝える判定をするか（同じ組み合わせで何度も起こさない） */
function roll(s: GameState, key: string, p: number = RIPPLE.meetChance): boolean {
  return Rng.derive(s.seed, `rp:${s.day}:${key}`).chance(p);
}

/** 情報が「その人のこと」か（本人に届くと困る話）。公表・結果・人物紹介は数えない */
function aboutOwner(i: Info | undefined, owner: CharId): boolean {
  return !!i && i.about.includes(owner) && i.source !== 'public' && !['result', 'profile'].includes(i.kind) && i.value >= 1 && !i.tags.includes('ripple');
}

/**
 * NPC どうしが話した時（npc/brain.ts の interact）。2 人の受け渡しの記録を突き合わせて、波紋を起こす。
 * 主人公が関わる分は、主人公に戻ってくる場面として積む（場面は app/ripple.ts）。
 */
export function rippleMeet(s: GameState, a: CharId, b: CharId): void {
  const r = s.ripple;
  if (!r || !r.tells.length) return;
  const pair = [a, b].sort().join('|');
  const toA = r.tells.filter((x) => x.to === a);
  const toB = r.tells.filter((x) => x.to === b);
  // 誰にでも言うんだ：同じ人から同じ話を聞いていた
  for (const ta of toA) {
    const tb = toB.find((x) => x.i === ta.i && x.f === ta.f);
    if (!tb || ta.f === a || ta.f === b) continue;
    const key = `blab:${ta.i}:${ta.f}:${pair}`;
    if (done(s, key) || !roll(s, key)) continue;
    mark(s, key);
    const only = !!(ta.only || tb.only);
    if (ta.f === 'hero') {
      for (const [w, tw] of [[a, ta], [b, tb]] as const) {
        const d = tw.only ? RIPPLE.blabOnly : RIPPLE.blab;
        adjustRel(s, w, 'hero', { trust: d.trust, like: d.like });
        addDue(s, `blab:${ta.i}:${w}`, { k: 'blab', npc: w, info: ta.i, other: w === a ? b : a, ...(tw.only ? { only: true as const } : {}) });
      }
    } else {
      const d = only ? RIPPLE.blabOnly : RIPPLE.npcBlab;
      adjustRel(s, a, ta.f, { trust: d.trust });
      adjustRel(s, b, ta.f, { trust: d.trust });
    }
    blabRumor(s, ta.f, [a, b]);
  }
  for (const [x, y, toX] of [[a, b, toA], [b, a, toB]] as const) {
    for (const tx of toX) {
      // え、あの人が？（NPC どうし）：y が x に売った話を、x が誰かに回していて、その誰かが y と話す…は、y 側で見る
      // ここでは「x が聞いた相手 f が、y から聞いていた」＝ y の話が f を通って x に回ってきた
      if (tx.f !== y && tx.f !== 'hero' && isNpc(s, tx.f)) {
        const up = tellOf(s, tx.i, tx.f, y);
        const key = `resale:${tx.i}:${tx.f}:${x}`;
        if (up?.paid && !done(s, key) && roll(s, key)) {
          mark(s, key);
          adjustRel(s, y, tx.f, RIPPLE.npcResale);
        }
      }
      // 言わないって言ったよね：y が主人公に内緒で話した話が、主人公から x に回っていた
      if (tx.f === 'hero' && isNpc(s, y)) {
        const src = tellOf(s, tx.i, 'hero', y);
        const key = `leak:${tx.i}:${y}`;
        if (src?.secret && !src.paid && !done(s, key) && roll(s, `${key}:${x}`)) {
          mark(s, key);
          adjustRel(s, y, 'hero', RIPPLE.leak);
          addDue(s, key, { k: 'leak', npc: y, info: tx.i, other: x });
        }
      }
      // 秘密が本人に届く：x が知っている y の話を、x が y に伝える。責められるのは x に話した人
      const info = s.infos[tx.i];
      if (isNpc(s, y) && aboutOwner(info, y) && tx.f !== y && !s.actors[y].knows[tx.i]) {
        const willing = rel(s, x, y).like > RIPPLE.tellOwnerLike || v(x, 'scheming') >= 6;
        const key = `owner:${tx.i}:${y}`;
        if (willing && !done(s, key) && roll(s, `${key}:${x}`)) {
          mark(s, key);
          learn(s, y, tx.i, x, 0.8);
          if (tx.f === 'hero') addDue(s, key, { k: 'owner', npc: y, info: tx.i, other: x });
          else adjustRel(s, y, tx.f, RIPPLE.npcOwner);
        }
      }
    }
  }
}

/** 主人公が話した相手（holder）が、それを別の人（npc）に回していたか。npc と話した時に「その話、○○から聞いたよ」 */
function resaleFor(s: GameState, npc: CharId): { info: string; by: CharId } | null {
  const r = s.ripple;
  // 言い返されて「覚えておきます」と言った日は、にこやかに「もう知ってました？」と話しかけない
  if (!r || hardToday(s, npc)) return null;
  for (let k = r.tells.length - 1; k >= 0; k--) {
    const x = r.tells[k];
    if (x.to !== npc || x.f === 'hero' || s.day - x.d > RIPPLE.keepDays) continue;
    const up = tellOf(s, x.i, x.f, 'hero');
    // 同じ人から同じ人の話は1回だけ（別の話が回るたびに「もう知ってました？」をくり返さない）
    if (!up || up.d > x.d || done(s, `resale:${x.i}:${npc}`) || done(s, `resale:by:${x.f}:${npc}`)) continue;
    // その人が話を回すことを、主人公がもう知っていれば出さない（何人もが続けて同じ人の名前を挙げた。12-25 通し）
    if (s.actors.hero.knows[`rp_resale_${x.f}`]) continue;
    return { info: x.i, by: x.f };
  }
  return null;
}

/** その人と話した時に流す、戻ってくる場面（無ければ null）。起きてから keepDays を過ぎた分は捨てる */
export function rippleDue(s: GameState, npc: CharId): RippleDue | null {
  const r = s.ripple;
  if (!r) return null;
  r.due = r.due.filter((x) => s.day - x.d <= RIPPLE.keepDays && s.actors[x.npc]?.alive);
  // 同じ人を通して知った「私のことを話したの、あなたですよね」は1回だけ（別の話が回るたびに、同じ責め方と同じ謝り方をくり返していた。12-25 の通し）
  r.due = r.due.filter((x) => !(x.k === 'owner' && x.other && done(s, `owner:by:${x.other}:${x.npc}`)));
  const mine = r.due.filter((x) => x.npc === npc && (x.k !== 'switch' || s.day > x.d || !!s.today.mainRanking));
  const order: RippleDue['k'][] = ['owner', 'leak', 'blab', 'switch'];
  mine.sort((x, y) => order.indexOf(x.k) - order.indexOf(y.k));
  if (mine[0]) return mine[0];
  // 「その話なら、もう聞いた」は、同じ人から1日1回まで（14:41 と 17:35 に、違う人の名前で同じ台詞を言った。12-25 通し）
  if (done(s, `resale:day:${s.day}:${npc}`)) return null;
  // 館の全員を合わせて1日2回まで（DAY3 の午後に5人が続けて言った。12-25 通し）
  if (done(s, `resale:day:${s.day}:#2`)) return null;
  const rs = resaleFor(s, npc);
  return rs ? { k: 'resale', npc, d: s.day, info: rs.info, other: rs.by } : null;
}

/** 自分から主人公の所へ話しに来るか（責めに来る・言い訳をしに来る。売り回しの話は、主人公から話しかけた時だけ） */
export function rippleWantsApproach(s: GameState, npc: CharId): boolean {
  const d = rippleDue(s, npc);
  return !!d && d.k !== 'resale';
}

/** 場面を流し終えた（同じ場面は 2 度流さない）。売り回しは、主人公の手帳に「○○は話を回していた」を残す。
 *  返すのは、主人公がその人の売り回しに今はじめて気づいたか（2人目からは、気づきの一言と知らせを出さない） */
export function finishRipple(s: GameState, due: RippleDue): boolean {
  const r = rippleOf(s);
  r.due = r.due.filter((x) => x !== due && !(x.k === due.k && x.npc === due.npc && x.info === due.info));
  if (due.k === 'owner' && due.other) mark(s, `owner:by:${due.other}:${due.npc}`);
  if (due.k === 'resale' && due.info && due.other) {
    mark(s, `resale:${due.info}:${due.npc}`);
    mark(s, `resale:day:${s.day}:${due.npc}`);
    mark(s, `resale:day:${s.day}:${done(s, `resale:day:${s.day}:#1`) ? '#2' : '#1'}`);
    mark(s, `resale:by:${due.other}:${due.npc}`);
    const id = `rp_resale_${due.other}`;
    const first = !s.actors.hero.knows[id];
    if (!s.infos[id]) addInfo(s, { id, kind: 'fact', text: t('rp.resaleNote', { a: shortName(s, due.other), b: shortName(s, due.npc) }), truth: true, about: [due.other], source: due.npc, value: 1, tags: ['ripple', 'resale'] });
    learn(s, 'hero', id, due.npc, 1);
    return first;
  }
  return false;
}

/** 本人の怒り方（取引を持ちかける人は、口止めのメダルを求める） */
export const ownerMood = (npc: CharId): OwnerMood => rippleLines(npc).ownerMood;

/** 話を回したと責められ、言い返した（払わなかった）相手か。その日は、相手から組む話・頼みごと・おしゃべりを持ちかけてこない（「何も話さない」の直後に「組もう」と言っていた。12-25） */
export const hardToday = (s: GameState, npc: CharId): boolean => !!s.flags[`rpHard:${s.day}:${npc}`];

/** 場面の後の主人公の返し：謝る・言い返す・払う・払わない */
export function answerRipple(s: GameState, due: RippleDue, pick: 'sorry' | 'defy' | 'pay' | 'refuse'): boolean {
  const n = due.npc;
  if (pick === 'pay') {
    const ok = s.actors.hero.pieces >= RIPPLE.ownerPrice;
    if (!ok) return false;
    s.actors.hero.pieces -= RIPPLE.ownerPrice;
    s.actors[n].pieces += RIPPLE.ownerPrice;
    adjustRel(s, n, 'hero', RIPPLE.owner.pay);
    return true;
  }
  if (pick === 'sorry') { adjustRel(s, n, 'hero', RIPPLE.sorry); return true; }
  s.flags[`rpHard:${s.day}:${n}`] = true;
  if (pick === 'refuse') { adjustRel(s, n, 'hero', RIPPLE.owner.refuse); return true; }
  adjustRel(s, n, 'hero', RIPPLE.defy);
  return true;
}

/** 本人に届いた時の、本人の気持ちの動き（場面を流す時に 1 回） */
export function applyOwner(s: GameState, due: RippleDue): void {
  const m = ownerMood(due.npc);
  if (m === 'angry') adjustRel(s, due.npc, 'hero', RIPPLE.owner.angry);
  else if (m === 'sad') adjustRel(s, due.npc, 'hero', RIPPLE.owner.sad);
}

/** 乗り換えの型：約束を守る値が低い（気まぐれ）／合理性が高く情が薄い（drift）／しない */
export function switchType(id: CharId): 'fickle' | 'drift' | null {
  if (id === 'hero') return null;
  if (v(id, 'promise') <= 5) return 'fickle';
  if (v(id, 'rational') >= 7 && v(id, 'promise') <= 7 && v(id, 'warmth') <= 5) return 'drift';
  return null;
}

/** 乗り換え先を選ぶ時の、相手の見え方（強さ＋手持ち） */
function appeal(s: GameState, of: CharId, maxPieces: number): number {
  return perceivedStrength(s, of) + (s.actors[of]?.pieces ?? 0) / Math.max(1, maxPieces) * 0.3;
}

/**
 * クラウン・マッチの集合の時（1 日 1 回）：「次は協力しよう」の約束をした人が、もっと強い相手に乗り換える。
 * 主人公が乗り換えられた時は、集合の時に見えるので手帳に残し、結果発表の後に言い訳をしに来る。戻り値は主人公が乗り換えられた人
 */
export function switchPledges(s: GameState): CharId[] {
  const key = `rpSwitch:${s.day}`;
  if (s.flags[key] || !s.history.length) return [];
  s.flags[key] = true;
  const alive = aliveIds(s);
  const maxP = Math.max(1, ...alive.map((x) => s.actors[x].pieces));
  const out: CharId[] = [];
  for (const d of [...s.deals]) {
    if (d.kind !== 'pledge' || d.status !== 'active' || (d.startsDay ?? 0) > s.day || d.untilDay < s.day) continue;
    for (const [n, p] of [[d.from, d.to], [d.to, d.from]] as const) {
      if (d.status !== 'active') break;
      const kind = switchType(n);
      if (!kind || !s.actors[n]?.alive || !s.actors[p]?.alive || isTrueAlly(s, n, p) || allied(s, n, p)) continue;
      const mine = appeal(s, p, maxP);
      const better = alive
        .filter((x) => x !== n && x !== p && x !== 'hero' && !pledged(s, n, x) && rel(s, x, n).hostility < 40)
        .map((x) => ({ x, a: appeal(s, x, maxP) }))
        .filter((o) => o.a - mine >= RIPPLE.switchGap[kind])
        .sort((o1, o2) => o2.a - o1.a)[0];
      if (!better) continue;
      const chance = kind === 'fickle' ? (6 - v(n, 'promise')) * 0.15 : RIPPLE.driftChance;
      if (!Rng.derive(s.seed, `rpSwitch:${s.day}:${d.id}:${n}`).chance(chance)) continue;
      d.status = 'broken';
      d.note = t('rp.switchNote', { name: shortName(s, better.x) });
      const nd = makePledge(s, n, better.x, t('rp.switchNote', { name: shortName(s, better.x) }));
      nd.startsDay = s.day;
      const info = addInfo(s, { kind: 'betrayal', text: t(p === 'hero' ? 'rp.switchSeenHero' : 'rp.switchSeen', { a: shortName(s, n), b: shortName(s, better.x), c: shortName(s, p) }), truth: true, about: [n, p, better.x], source: 'world', value: 1, tags: ['ripple', 'switch'] });
      if (p === 'hero') {
        learn(s, 'hero', info.id, 'self', 1);
        addDue(s, `switch:${d.id}`, { k: 'switch', npc: n, other: better.x, ...(kind === 'drift' ? { drift: true as const } : {}) });
        out.push(n);
      } else {
        learn(s, p, info.id, 'self', 1);
        adjustRel(s, p, n, RIPPLE.npcSwitched);
      }
    }
  }
  return out;
}
