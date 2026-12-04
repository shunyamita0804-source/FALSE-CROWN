/**
 * 個別チャットの「広がる会話」（2026-12-04 本人「指摘されたらそうなるよな、くらいから、まだそこまで会話が広がるの、という作り込み。ほかのイベントも。
 * 複雑な仕組みは要らない。チャットのやり取りで派生する内容」）。
 *
 * 会話の形は src/data/pm_tree.json（scripts/locale/pm_tree.py が文と一緒に作る）：
 * - nodes：NPC の問いかけ（act 'n.t.<node>'）への選択肢。選んだ物ごとに、条件つきの返事の枝（上から最初に合う物）。返事がまた問いかけになることもある
 * - follow：今までの 1 往復の返事（'r.cheer' など）の後に続ける、NPC のもう一言と問いかけ
 * - talk：人ごとの雑談の話題（「話せてうれしい」の後に、その人らしい話を振ってくる）
 * - cbs：次のお題になったら、その人から「さっきの件」を持ち出す
 * 描画から独立（tests/cin_pm_tree.test.ts）。
 */
import type { CharId } from '../data/characters';
import type { Relation } from './types';
import TREE from '../data/pm_tree.json';

export interface TreeCond { like?: number; likeMax?: number; trust?: number; romance?: number; honest?: number; scheme?: number; dom?: number; opp?: boolean; mate?: boolean; pair?: number; roll?: number }
export interface TreeBr { say: string[]; ask?: string; rel?: Partial<Relation>; relName?: Partial<Relation>; cb?: string; talk?: boolean; if?: TreeCond; /** 起きること（dinner：今夜の夕食が決まる） */ fx?: 'dinner' }
export interface TreeOpt { id: string; tag: string; to: TreeBr[]; if?: TreeCond }
interface TreeData { nodes: Record<string, TreeOpt[]>; follow: Record<string, TreeBr[]>; talk: Record<string, string[]>; cbs: Record<string, TreeBr[]> }
const T = TREE as unknown as TreeData;

/** 枝の条件に使う値（NPC から見た主人公・話に出た人） */
export interface TreeCtx {
  npc: CharId;
  like: number;
  trust: number;
  romance: number;
  honesty: number;
  scheming: number;
  dominance: number;
  opp: boolean;
  mate: boolean;
  /** 話に出た人（vars.name）→ この NPC への好意 */
  pair: (id: CharId) => number;
  /** この NPC がもう主人公に振った問いかけ（act） */
  asked: Set<string>;
}
export interface TreeOut {
  lines: { key: string; vars?: Record<string, string | number>; act?: string }[];
  rel: { a: CharId; b: CharId; d: Partial<Relation> }[];
  cbs: string[];
  fx: string[];
}

const hashN = (x: string) => { let k = 7; for (const c of x) k = (k * 31 + c.charCodeAt(0)) >>> 0; return k; };
const roll = (x: string) => (hashN(x) % 10000) / 10000;

export function treeOk(c: TreeCond | undefined, x: TreeCtx, vars: Record<string, string | number> | undefined, seed: string): boolean {
  if (!c) return true;
  if (c.like !== undefined && x.like < c.like) return false;
  if (c.likeMax !== undefined && x.like > c.likeMax) return false;
  if (c.trust !== undefined && x.trust < c.trust) return false;
  if (c.romance !== undefined && x.romance < c.romance) return false;
  if (c.honest !== undefined && x.honesty < c.honest) return false;
  if (c.scheme !== undefined && x.scheming < c.scheme) return false;
  if (c.dom !== undefined && x.dominance < c.dom) return false;
  if (c.opp !== undefined && x.opp !== c.opp) return false;
  if (c.mate !== undefined && x.mate !== c.mate) return false;
  if (c.pair !== undefined) { const n = vars?.name; if (typeof n !== 'string' || !n || x.pair(n as CharId) < c.pair) return false; }
  if (c.roll !== undefined && roll(`${seed}:roll`) >= c.roll) return false;
  return true;
}

/** 枝を 1 つ選んで、文・関係・蒸し返しにする */
function runBranch(brs: TreeBr[] | undefined, x: TreeCtx, vars: Record<string, string | number> | undefined, seed: string): TreeOut {
  const out: TreeOut = { lines: [], rel: [], cbs: [], fx: [] };
  const b = (brs ?? []).find((br, i) => treeOk(br.if, x, vars, `${seed}:${i}`));
  if (!b) return out;
  const v = vars && Object.keys(vars).length ? vars : undefined;
  b.say.forEach((k, i) => out.lines.push({ key: `cin.pm.n.t.${k}`, ...(v ? { vars: v } : {}), ...(i === b.say.length - 1 && b.ask ? { act: `n.t.${b.ask}` } : {}) }));
  if (b.talk) {
    const topic = (T.talk[x.npc] ?? []).find((n) => !x.asked.has(`n.t.${n}`));
    if (topic) out.lines.push({ key: `cin.pm.n.t.${topic}Q`, act: `n.t.${topic}` });
  }
  if (b.rel) out.rel.push({ a: x.npc, b: 'hero', d: b.rel });
  if (b.relName && typeof vars?.name === 'string' && vars.name) out.rel.push({ a: x.npc, b: vars.name as CharId, d: b.relName });
  if (b.cb) out.cbs.push(b.cb);
  if (b.fx) out.fx.push(b.fx);
  return out;
}

export const isTreeAsk = (act: string | undefined) => !!act && act.startsWith('n.t.') && act.slice(4) in T.nodes;

/** 問いかけへの選択肢（act は 'r.t.<node>.<番号>'） */
export function treeOptions(act: string, opp: boolean): { id: string; tag: string; act: string }[] {
  const node = act.slice(4);
  return (T.nodes[node] ?? []).flatMap((o, i) => (o.if?.opp !== undefined && o.if.opp !== opp ? [] : [{ id: `t.${o.id}`, tag: o.tag, act: `r.t.${node}.${i}` }]));
}

/** 選んだ物への返事 */
export function treeReply(act: string, x: TreeCtx, vars: Record<string, string | number> | undefined, seed: string): TreeOut {
  const m = /^r\.t\.(\w+)\.(\d+)$/.exec(act);
  const o = m ? T.nodes[m[1]]?.[Number(m[2])] : undefined;
  return runBranch(o?.to, x, vars, seed);
}

/** 今までの返事の後に続ける一言（無ければ空） */
export function treeFollow(act: string, x: TreeCtx, vars: Record<string, string | number> | undefined, seed: string): TreeOut {
  return runBranch(T.follow[act], x, vars, seed);
}

/** 蒸し返し（次のお題で、その人から） */
export function treeCallback(name: string, x: TreeCtx, vars: Record<string, string | number> | undefined, seed: string): TreeOut {
  return runBranch(T.cbs[name], x, vars, seed);
}

export const TREE_DATA = T;
