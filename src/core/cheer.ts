/**
 * 監獄マッチ速報の「応援」（2026-12-05 本人の指示）。
 * - 主人公：リビングのスクリーンの速報中、右の列の「〇〇を応援する」を押すと、頭の上に「〇〇、がんばれ！」。
 *   近くで一緒に見ている人は、それを見て覚えている（同じ人を推している人は喜び、気のある異性は少し妬く）。
 * - NPC：見ている人は、それぞれ誰かを応援している（出場者との仲・同盟・敵意から決まる。その日の間は変わらない）。
 *   観戦中の吹き出しに「〇〇、いけ！」のような一言が混ざる。
 * - 会話：見ている人に話しかけると、一度だけ「誰を応援してる？」のやり取り。答えで共感（いいね）・反感・嫉妬・
 *   友好度が動く。相手に先に聞き返してから合わせると、疑い深い人には見抜かれる。
 * 試合の結果は変わらない（試合は 18:00 に最後まで進めてある。生活棟から参加者へ届く物はない）。
 * 台詞は人ごとの言い回し（locales/ja/cheer_lines.json）→ 無ければ共通の文（locales/{ja,en}/cheer.json）。
 */
import type { CharId, NpcId } from '../data/characters';
import { NPC_BY_ID } from '../data/characters';
import { broadcastAt } from './broadcast';
import { clockMinutes } from './clock';
import { addFriend, friendOf } from './friendship';
import { adjustRel, allied, rel, shortName } from './state';
import { tn } from '../npc/speech';
import { sameAlliance } from './bonds';
import type { Actor, GameState } from './types';

/**
 * 色恋の度合い。女性は 2026-12-02、男性は 2026-12-05 の本人の決め。
 * strong＝ロザリー・リチャード、high＝ダニー、some＝ココ・フェリックス・マイク・ヴィクター。
 * エミリー・ヘレナ・クロエ・レオン・アルバートは無し（友情の妬きだけ）。値は data/arrow_night.json の styles.romance と同じ並び。
 */
const ROMANCE: Partial<Record<NpcId, 'some' | 'high' | 'strong'>> = {
  npc_11_kisaragi: 'strong', npc_04_mido: 'strong', npc_07_tachibana: 'high',
  npc_03_kurose: 'some', npc_10_kujo: 'some', npc_06_kiryu: 'some', npc_08_dojima: 'some',
};
/** 妬くようになる友好度（気が強いほど早い） */
const JEALOUS_AT = { strong: 35, high: 40, some: 45 } as const;

/** 主人公の応援を見て覚えていられる距離（マス） */
export const SEE_RANGE = 7;
/** 応援のボタンを続けて押せる間隔（ミリ秒、ゲーム内の経過） */
export const CHEER_GAP = 2600;

const genderOf = (s: GameState, id: CharId): 'm' | 'f' => (id === 'hero' ? s.hero.gender : NPC_BY_ID[id as NpcId]?.gender ?? 'm');

const hash = (x: string): number => {
  let k = 2166136261;
  for (let i = 0; i < x.length; i++) k = Math.imul(k ^ x.charCodeAt(i), 16777619) >>> 0;
  return k >>> 0;
};

/** 速報が映っていて、応援できる時（18:00〜18:50。最終結果が出たら終わり） */
export function cheerOpen(s: GameState): boolean {
  const b = s.broadcast;
  if (s.phase !== 'watch' || !b || b.day !== s.day) return false;
  return !broadcastAt(b, clockMinutes(s)).final;
}

/** 出場者（応援できる人） */
export const cheerPlayers = (s: GameState): CharId[] => (s.broadcast?.players ?? []).filter((p) => p !== 'hero');

/** 速報を見ている人か（スクリーンの前にいる・向かっている） */
export const isWatcher = (a: Actor | undefined): boolean => !!a && (a.goal?.note === 'watching' || a.goal?.note === 'watch') && a.pos.room === 'dining';

/** 主人公がいま応援している人 */
export function heroCheer(s: GameState): CharId | null {
  const v = s.flags[`cheer:${s.day}:hero`];
  return typeof v === 'string' ? (v as CharId) : null;
}

/** NPC がその日応援する人（出場者との仲・同盟・敵意。少しの気まぐれ）。誰にも思い入れが無ければ null */
export function npcFavorite(s: GameState, npc: CharId): CharId | null {
  if (npc === 'hero') return heroCheer(s);
  const k = `cheerNpc:${s.day}:${npc}`;
  const saved = s.flags[k];
  if (typeof saved === 'string') return saved === '-' ? null : (saved as CharId);
  const players = cheerPlayers(s).filter((p) => p !== npc);
  if (!players.length) return null;
  const def = NPC_BY_ID[npc as NpcId];
  let best: CharId | null = null;
  let bestV = -Infinity;
  for (const p of players) {
    const r = rel(s, npc, p);
    let v = r.like + r.trust * 0.2 - r.hostility * 0.9 - r.threat * 0.15 + (hash(`${s.day}:${npc}:${p}`) % 14);
    if (allied(s, npc, p) || sameAlliance(s, npc, p)) v += 25;
    // ヘレナは男性に壁がある（同じ点なら女性を推す）
    if (npc === 'npc_15_helena' && genderOf(s, p) === 'm') v -= 12;
    if (v > bestV) { bestV = v; best = p; }
  }
  // 情の薄い人は、思い入れが無ければ誰も推さない
  const aloof = (def?.personality.warmth ?? 50) < 35 && bestV < 8;
  const fav = aloof ? null : best;
  s.flags[k] = fav ?? '-';
  return fav;
}

/** その人にとって、出場者 p は気に入らない相手か */
export const dislikes = (s: GameState, npc: CharId, p: CharId): boolean => { const r = rel(s, npc, p); return r.hostility >= 40 || r.like <= -30; };

/** 主人公の応援を見た人（いままでに見た応援の並び。最後が最新） */
export function seenCheers(s: GameState, npc: CharId): CharId[] {
  const v = s.flags[`cheerSeen:${s.day}:${npc}`];
  return typeof v === 'string' && v ? (v.split(',') as CharId[]) : [];
}

export type CheerTone = 'lead' | 'behind' | 'mid';
/** 出場者のいまの位置（公開されている途中経過から） */
export function standingOf(s: GameState, p: CharId): CheerTone {
  const b = s.broadcast;
  if (!b) return 'mid';
  const st = broadcastAt(b, clockMinutes(s)).snap?.standings;
  if (!st || st.length < 2) return 'mid';
  if (st[0].id === p && st[0].v > st[1].v) return 'lead';
  if (st[st.length - 1].id === p && st[st.length - 1].v < st[st.length - 2].v) return 'behind';
  return 'mid';
}

/** 主人公が応援した時に、まわりで見ていた人がどう受け取ったか（吹き出しを出す人） */
export interface CheerWitness { npc: CharId; kind: 'same' | 'pout' | null }

/**
 * 主人公が p を応援した。応援を記録し、近くで見ていた人に覚えさせる。
 * 同じ人を推している人は少し打ち解け（1 日 1 度）、気のある人は少し妬く。
 */
export function heroCheers(s: GameState, p: CharId, watchers: Actor[]): CheerWitness[] {
  s.flags[`cheer:${s.day}:hero`] = p;
  const hero = s.actors.hero;
  const out: CheerWitness[] = [];
  for (const a of watchers) {
    if (a.id === 'hero' || Math.abs(a.pos.x - hero.pos.x) + Math.abs(a.pos.y - hero.pos.y) > SEE_RANGE) continue;
    const seen = seenCheers(s, a.id);
    if (seen[seen.length - 1] !== p) s.flags[`cheerSeen:${s.day}:${a.id}`] = [...seen, p].slice(-3).join(',');
    const fav = npcFavorite(s, a.id);
    const once = `cheerFx:${s.day}:${a.id}`;
    if (s.flags[once]) { out.push({ npc: a.id, kind: null }); continue; }
    if (fav === p) {
      s.flags[once] = true;
      adjustRel(s, a.id, 'hero', { like: 1 });
      out.push({ npc: a.id, kind: 'same' });
    } else if (jealousOf(s, a.id, p)) {
      s.flags[once] = true;
      out.push({ npc: a.id, kind: 'pout' });
    } else out.push({ npc: a.id, kind: null });
  }
  return out;
}

/** 色恋で妬く場面か（気のある人が、主人公が自分と同じ性別の出場者を推すのを見た） */
export function jealousOf(s: GameState, npc: CharId, p: CharId): boolean {
  const lv = ROMANCE[npc as NpcId];
  if (!lv) return false;
  if (genderOf(s, npc) === s.hero.gender || genderOf(s, p) !== genderOf(s, npc)) return false;
  return friendOf(s, npc) >= JEALOUS_AT[lv] && npcFavorite(s, npc) !== p;
}

/** 「誰を応援してる？」の答えへの反応の種類 */
export type CheerReaction = 'same' | 'pander' | 'rival' | 'jealous' | 'liked' | 'envy' | 'other';

/**
 * 主人公が p を推すと答えた（asked＝先に相手の推しを聞いてから答えた）。反応を決め、関係を動かす。
 * 値は仮（本人と調整する）。友好度の鍵は cheer:bc…（話で深まる出来事として扱う：40 から半分、70 からは動かない）
 */
export function reactToCheer(s: GameState, npc: CharId, p: CharId, asked: boolean): CheerReaction {
  s.flags[`cheer:${s.day}:hero`] = p;
  s.flags[`cheerKnow:${s.day}:${npc}`] = p;
  const fav = npcFavorite(s, npc);
  const def = NPC_BY_ID[npc as NpcId];
  const key = `cheer:bc${s.day}`;
  let r: CheerReaction;
  if (p === fav) r = asked && (def?.personality.suspicion ?? 50) >= 60 ? 'pander' : 'same';
  else if (dislikes(s, npc, p)) r = 'rival';
  else if (jealousOf(s, npc, p)) r = 'jealous';
  else if (rel(s, npc, p).like >= 40) r = 'liked';
  else if (friendOf(s, npc) >= 60) r = 'envy';
  else r = 'other';
  switch (r) {
    case 'same': addFriend(s, 'hero', npc, 3, key); adjustRel(s, npc, 'hero', { like: 2 }); break;
    case 'pander': addFriend(s, 'hero', npc, 1, key); adjustRel(s, npc, 'hero', { trust: -1 }); break;
    case 'liked': addFriend(s, 'hero', npc, 2, key); adjustRel(s, npc, 'hero', { like: 1 }); break;
    case 'jealous': addFriend(s, 'hero', npc, 1, key); adjustRel(s, npc, 'hero', { like: 1 }); break;
    case 'rival': addFriend(s, 'hero', npc, -2, `cheer:bcNg${s.day}`); adjustRel(s, npc, 'hero', { like: -2 }); break;
    default: break;
  }
  return r;
}

/** 決めていない主人公が、相手の推しに乗った */
export function joinCheer(s: GameState, npc: CharId, p: CharId): void {
  s.flags[`cheer:${s.day}:hero`] = p;
  s.flags[`cheerKnow:${s.day}:${npc}`] = p;
  addFriend(s, 'hero', npc, 2, `cheer:bc${s.day}`);
  adjustRel(s, npc, 'hero', { like: 1 });
}

/** 応援の話をしたか（1 日に 1 人 1 度） */
export const cheerTalked = (s: GameState, npc: CharId): boolean => !!s.flags[`cheerTalk:${s.day}:${npc}`];
export const markCheerTalked = (s: GameState, npc: CharId): void => { s.flags[`cheerTalk:${s.day}:${npc}`] = true; };

/** 速報の結果が出た後：主人公が応援していた人に、その応援が誰かの口から伝わる（見ていた人がいれば。合流タイムの前に少しだけ） */
export function spreadCheer(s: GameState, npcs: CharId[]): void {
  const p = heroCheer(s);
  if (!p || p === 'hero' || s.flags[`cheerSpread:${s.day}`]) return;
  s.flags[`cheerSpread:${s.day}`] = true;
  if (!npcs.some((n) => seenCheers(s, n).includes(p) || cheerTalked(s, n))) return;
  adjustRel(s, p, 'hero', { like: 2 });
  addFriend(s, 'hero', p, 1, `cheer:bcHeard${s.day}`);
}

/** 観戦中の NPC の応援の一言（推しがいれば。最終結果が出たら言わない）。吹き出し用の短い文 */
export function watchCheerLine(s: GameState, npc: CharId): string {
  if (!cheerOpen(s)) return '';
  const fav = npcFavorite(s, npc);
  if (!fav) return '';
  const tone = standingOf(s, fav);
  const key = tone === 'lead' ? 'bcc.cheerLead' : tone === 'behind' ? 'bcc.cheerBehind' : 'bcc.cheer';
  // 同じ人の同じ一言が続かないよう、何度目かで選び直す（人ごとの束の選び方は値で決まるので、塩に回数を入れる）
  const n = Number(s.flags[`cheerSaid:${s.day}:${npc}`] ?? 0);
  s.flags[`cheerSaid:${s.day}:${npc}`] = n + 1;
  return tn(key, npc, { x: shortName(s, fav), _seed: n });
}
