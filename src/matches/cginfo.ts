/**
 * クラウン・ゲートの「情報・約束」一覧の中身（本人の依頼 2026-11-30 §3・§4）。
 *
 * - 主人公の view（CG.view(s,'hero')）だけから作る。別のログは持たない（約束・依頼・聞いた話は競技の状態がそのまま元）。
 *   だから、ほかの人の未公開の選択・嘘かどうか・裏切るつもりか・主人公が知らない相談は、ここには入りようがない。
 * - 種類：承諾された約束（協力の提案）／門の依頼（ピース）／本人が話した予定／伝聞・噂／勧め。
 * - 状態：提案中（あなたの返事待ち）・返事待ち・承諾済み・断られた・不成立・履行・違反。履行と違反は公開の後だけ。
 * - 同じ人がそのラウンドに違う門を言っていたら「変更あり」（詳しくは両方）。
 */
import type { CharId } from '../data/characters';
import { dealOn, payerOf, type CgOffer, type CgView, type Gate } from './cg';

/** warn＝「［誰］の言うことは当てにならない」と聞いた、plot＝第三者を狙う相談（2 人で誘導・組まないで） */
export type InfoKind = 'promise' | 'request' | 'plan' | 'rumor' | 'advice' | 'warn' | 'plot';
export type InfoStatus = 'proposed' | 'waiting' | 'agreed' | 'declined' | 'void' | 'kept' | 'broken' | 'said' | 'matched' | 'mismatched' | 'unconfirmed';

export interface InfoDetail {
  /** 時刻の順（話の番号）。聞いた話は 0 */
  order: number;
  round: number;
  kind: InfoKind;
  /** 話した人（情報源） */
  from: CharId;
  /** その話の中で、この人が入ると言った門 */
  gate: Gate | null | 'secret';
  /** 台詞の種類（返事の言い方）。無ければ種類の既定 */
  tone?: string;
  offer?: number;
}

export interface InfoCard {
  key: string;
  round: number;
  /** 顔を出す人（その門へ入る・入ると言った人） */
  who: CharId;
  kind: InfoKind;
  gate: Gate | null | 'secret';
  status: InfoStatus;
  /** 情報源（伝聞では話した人。ほかは本人） */
  source: CharId;
  /** 約束：あなたの門 */
  myGate?: Gate;
  /** 門の依頼：あなたが入る側か */
  meDoer?: boolean;
  /** 門の依頼のピース。paid は払い終えた（paid でない時は申し出の額） */
  pieces?: { n: number; dir: 'paid' | 'got'; settled: boolean };
  /** 3 人以上の約束の、ほかの顔ぶれ。plot では相談の相手 */
  with?: CharId[];
  /** plot：どちらの札か（steer＝2 人で誘導、shun＝組まないで） */
  plot?: 'steer' | 'shun';
  changed: boolean;
  details: InfoDetail[];
  /**
   * 1 人 1 枚にまとめた時の中身（その人が自分の行き先として言った話：約束・門の依頼・本人の予定。古い順）。
   * まとめた時だけある。gates はその人が言った門の移り変わり（同じ門が続く所は 1 つ）。
   */
  parts?: InfoCard[];
  gates?: { gate: Gate | null | 'secret'; kind: InfoKind }[];
}

const RANK: Record<InfoKind, number> = { request: 0, promise: 1, plot: 1.5, plan: 2, rumor: 3, advice: 4, warn: 4.5 };

/** そのラウンドの一覧（新しい順ではなく、大事な順：依頼 → 約束 → 本人の予定 → 伝聞 → 勧め） */
export function cgInfoCards(v: CgView, round: number): InfoCard[] {
  if (v.self === 'spectator') return [];
  const me = v.self;
  const shown = round < v.history.length;
  const picks = shown ? v.history[round].picks : null;
  const out: InfoCard[] = [];
  const result = (who: CharId, gate: Gate | null | 'secret' | undefined, agreed: boolean, before: InfoStatus): InfoStatus => {
    if (!agreed) return before;
    if (!picks || !gate || gate === 'secret') return before;
    return picks[who] === gate ? 'kept' : 'broken';
  };

  // 協力の提案（約束）：あなたが加わっているものだけ。相手ごとに 1 枚
  for (const p of v.promises) {
    if (p.round !== round) continue;
    const members = Object.keys(p.terms) as CharId[];
    for (const m of members) {
      if (m === me) continue;
      const mineAgreed = p.from === me || p.replies[me] === 'yes';
      const theirAgreed = m === p.from || p.replies[m] === 'yes';
      let st: InfoStatus;
      if (p.from === me) st = p.replies[m] === 'yes' ? 'agreed' : p.replies[m] === 'no' ? 'declined' : 'waiting';
      else if (m === p.from) st = p.replies[me] === 'yes' ? 'agreed' : p.replies[me] === 'no' ? 'declined' : 'proposed';
      else st = p.replies[m] === 'yes' && mineAgreed ? 'agreed' : p.replies[m] === 'no' || p.replies[me] === 'no' ? 'declined' : 'waiting';
      if (st === 'agreed') st = result(m, p.terms[m], mineAgreed && theirAgreed, 'agreed');
      out.push({
        key: `p${p.offer}:${m}`, round, who: m, kind: 'promise', gate: p.terms[m], status: st, source: p.from,
        myGate: p.terms[me], with: members.filter((x) => x !== me && x !== m), changed: false,
        details: [{ order: p.offer, round, kind: 'promise', from: p.from, gate: p.terms[m], offer: p.offer }],
      });
    }
  }

  // 門の依頼：条件を言い直した（別の値段の）話が続いている時は、最後の話だけを出す
  const req = v.requests.filter((o) => o.round === round);
  const replaced = new Set(req.filter((o) => o.counter !== undefined && req.some((x) => x.id === o.counter)).map((o) => o.id));
  for (const o of req) {
    if (replaced.has(o.id)) continue;
    const other = o.from === me ? o.to[0] : o.from;
    const reply = o.replies[o.to[0]];
    let st: InfoStatus = o.void ? 'void' : reply === 'yes' ? 'agreed' : reply === 'no' ? 'declined' : o.from === me ? 'waiting' : 'proposed';
    if (st === 'agreed') st = result(o.doer!, o.gate, dealOn(o), 'agreed');
    const n = o.pieces ?? 0;
    out.push({
      key: `r${o.id}`, round, who: o.doer === me ? other : o.doer!, kind: 'request', gate: o.gate!, status: st, source: o.from,
      meDoer: o.doer === me,
      pieces: n > 0 ? { n, dir: payerOf(o) === me ? 'paid' : 'got', settled: dealOn(o) } : undefined,
      changed: false,
      details: chainOf(req, o).map((x) => ({ order: x.id, round, kind: 'request' as const, from: x.from, gate: x.gate!, offer: x.id, tone: x.tone[x.to[0]] })),
    });
  }

  // 聞いた話：本人の予定（聞いて答えた門・提案の中で本人が言った門）、伝聞、勧め
  for (const hd of v.heard) {
    if (hd.round !== round) continue;
    if (hd.kind === 'terms') continue; // 提案・依頼の中の本人の門は、上の約束・依頼のカードに出ている
    if (hd.kind === 'said') {
      out.push({ key: `s${hd.from}`, round, who: hd.from, kind: 'plan', gate: hd.gate, status: hd.matched === undefined ? 'said' : hd.matched ? 'matched' : 'mismatched', source: hd.from, changed: false, details: [{ order: hd.offer ?? orderOfAsk(v, hd.from, round), round, kind: 'plan', from: hd.from, gate: hd.gate }] });
    } else if (hd.kind === 'rumor' && hd.about) {
      const st: InfoStatus = picks && hd.gate && hd.gate !== 'secret' ? (picks[hd.about] === hd.gate ? 'matched' : 'mismatched') : 'unconfirmed';
      out.push({ key: `u${hd.from}:${hd.about}`, round, who: hd.about, kind: 'rumor', gate: hd.gate, status: st, source: hd.from, changed: false, details: [{ order: hd.offer ?? orderOfAsk(v, hd.from, round), round, kind: 'rumor', from: hd.from, gate: hd.gate }] });
    } else if (hd.kind === 'warn' && hd.about) {
      out.push({ key: `w${hd.from}:${hd.about}`, round, who: hd.about, kind: 'warn', gate: null, status: 'said', source: hd.from, changed: false, details: [{ order: hd.offer ?? 0, round, kind: 'warn', from: hd.from, gate: null, offer: hd.offer }] });
    } else if (hd.kind === 'suggest') {
      out.push({ key: `a${hd.from}`, round, who: hd.from, kind: 'advice', gate: hd.gate, status: 'said', source: hd.from, changed: false, details: [{ order: 0, round, kind: 'advice', from: hd.from, gate: hd.gate }] });
    }
  }

  // 第三者を狙う相談（2 人で誘導する・組まないで）：あなたが当事者のものだけ。公開の後、誘導は狙った人が本当にその門へ行ったか
  for (const o of v.plots ?? []) {
    if (o.round !== round) continue;
    const other = o.from === me ? o.to[0] : o.from;
    const reply = o.replies[o.to[0]];
    let st: InfoStatus = reply === 'yes' ? 'agreed' : reply === 'no' ? 'declined' : o.from === me ? 'waiting' : 'proposed';
    if (st === 'agreed' && o.kind === 'steer' && picks) st = picks[o.about!] === o.gate ? 'matched' : 'mismatched';
    out.push({
      key: `x${o.id}`, round, who: o.about!, kind: 'plot', plot: o.kind as 'steer' | 'shun', gate: o.kind === 'steer' ? o.gate! : null, status: st, source: o.from, with: [other], changed: false,
      details: [{ order: o.id, round, kind: 'plot', from: o.from, gate: o.kind === 'steer' ? o.gate! : null, offer: o.id, tone: o.tone[o.to[0]] }],
    });
  }

  // 変更あり：同じ人が、このラウンドに自分の行き先として違う門を言った（本人の予定・約束・依頼。伝聞と勧めは数えない）
  const said = new Map<CharId, InfoDetail[]>();
  for (const c of out) {
    if (c.kind === 'rumor' || c.kind === 'advice' || c.kind === 'warn' || c.kind === 'plot') continue;
    if (c.kind === 'request' && c.meDoer) continue;
    if ((c.kind === 'promise' || c.kind === 'request') && (c.status === 'declined' || c.status === 'void' || c.status === 'waiting' || c.status === 'proposed')) {
      // 承諾していない話は「その人が言った」ことにならない（相手が言い出した提案の中の門だけは、本人の言葉）
      if (!(c.source === c.who)) continue;
    }
    const g = c.gate;
    if (!g || g === 'secret') continue;
    const list = said.get(c.who) ?? [];
    list.push(...c.details.map((d) => ({ ...d, gate: g })));
    said.set(c.who, list);
  }
  for (const [who, list] of said) {
    const gates = new Set(list.map((d) => d.gate));
    if (gates.size < 2) continue;
    const all = [...list].sort((a, b) => a.order - b.order);
    for (const c of out) if (c.who === who && (c.kind === 'plan' || c.kind === 'promise' || c.kind === 'request')) { c.changed = true; c.details = dedupe([...all, ...c.details]); }
  }
  return mergeByPerson(out).sort((a, b) => RANK[a.kind] - RANK[b.kind] || a.details[0].order - b.details[0].order);
}

/**
 * 同じ人の「自分の行き先」の話（約束・相手が入る門の依頼・本人の予定）を 1 枚にまとめる（本人の指摘 2026-11-30：同じ人が 2 枚あって分かりにくい）。
 * - 門は言った順に並べ、最後に言った門を大きく出す（白 → 赤）。それぞれの話がどこから来たか（約束・本人の予定）は小さく添える。
 * - 状態（承諾済み・公開前など）は話ごとに残す。伝聞・勧め・あなたが入る依頼はまとめない（ほかの人の話・あなたの門のため）。
 */
function mergeByPerson(cards: InfoCard[]): InfoCard[] {
  // 同じ人の話はすべて 1 枚に（伝聞・勧めは「ほかの人についての話」なので別）。あなたが入る依頼も相手の 1 枚に入れる（門の移り変わりには数えない）
  const own = (c: InfoCard) => c.kind === 'plan' || c.kind === 'promise' || c.kind === 'request';
  // その人が自分の行き先として言った話か（承諾した約束・依頼、自分から言い出した話、聞いて答えた予定）
  const stated = (c: InfoCard) => !c.meDoer && c.gate && c.gate !== 'secret' && (c.kind === 'plan' || c.source === c.who || !['waiting', 'proposed', 'declined', 'void'].includes(c.status));
  const groups = new Map<CharId, InfoCard[]>();
  for (const c of cards) if (own(c)) { const g = groups.get(c.who) ?? []; g.push(c); groups.set(c.who, g); }
  const out: InfoCard[] = cards.filter((c) => !own(c));
  for (const [who, list] of groups) {
    const firstOrder = (c: InfoCard) => Math.min(...c.details.filter((d) => d.kind === c.kind).map((d) => d.order));
    const parts = [...list].sort((a, b) => firstOrder(a) - firstOrder(b));
    if (parts.length === 1) { out.push(parts[0]); continue; }
    const gates: { gate: Gate | null | 'secret'; kind: InfoKind }[] = [];
    // 「未定」「言えない」は行き先を言ったことにならない（約束の門を打ち消して見せない）。門を言った話だけで移り変わりを作る
    const named = parts.filter(stated);
    const base = parts.filter((p) => !p.meDoer);
    for (const p of named.length ? named : base.length ? base.slice(-1) : []) if (!gates.length || gates[gates.length - 1].gate !== p.gate) gates.push({ gate: p.gate, kind: p.kind });
    const main = [...parts].sort((a, b) => RANK[a.kind] - RANK[b.kind])[0];
    const last = named.length ? named[named.length - 1] : base.length ? base[base.length - 1] : parts[parts.length - 1];
    out.push({
      ...main,
      key: `m${who}:${parts.map((p) => p.key).join('+')}`,
      gate: last.gate,
      pieces: parts.find((p) => p.pieces)?.pieces,
      myGate: parts.find((p) => p.myGate)?.myGate,
      changed: parts.some((p) => p.changed),
      details: dedupe(parts.flatMap((p) => p.details)).sort((a, b) => a.order - b.order),
      parts,
      gates,
    });
  }
  return out;
}

/** 情報があるラウンド（新しい順） */
export function cgInfoRounds(v: CgView): number[] {
  const out: number[] = [];
  for (let r = Math.min(v.round, v.rounds - 1); r >= 0; r--) if (r === v.round || cgInfoCards(v, r).length) out.push(r);
  return out;
}

function chainOf(list: CgOffer[], last: CgOffer): CgOffer[] {
  const out = [last];
  for (let guard = 0; guard < 10; guard++) {
    const prev = list.find((x) => x.counter === out[0].id);
    if (!prev) break;
    out.unshift(prev);
  }
  return out;
}

function orderOfAsk(v: CgView, q: CharId, round: number): number {
  // 聞いた順は view に番号が無いので、約束・依頼の後ろに並べるための仮の番号（ラウンド内の人の並び）
  return 10_000 + round * 100 + v.players.indexOf(q);
}

function dedupe(list: InfoDetail[]): InfoDetail[] {
  const seen = new Set<string>();
  return list.filter((d) => { const k = `${d.kind}|${d.offer ?? ''}|${d.from}|${d.gate}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
