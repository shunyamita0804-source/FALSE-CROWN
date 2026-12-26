/**
 * 開会式の広間に並ぶ、今回の参加者 12 人の後ろ姿（2026-12-25 本人）。
 *
 * 前は背景の一枚絵に、名もない 12 人が描き込まれていた。参加者は毎回の抽選で変わるので、人のいない広間（backgrounds/opening_ceremony_empty）に
 * 1 人ずつの後ろ姿（characters/<人>/back_hall）を並べる。絵が 1 枚でも足りない時は、12 人がちぐはぐにならないよう、前の一枚絵のまま出す。
 * 並ぶ場所は前の一枚絵と同じ弧。座標は背景の絵（2560×1440）の中の位置で、背景（cover・中央）と同じ切れ方をする枠に % で置く。
 */
import { assetUrl, charFolder } from '../assets/registry';
import { HALL_BG, HALL_SPOTS, hallOrder } from '../core/hallorder';
import { NPC_IDS } from '../data/characters';
import { heroGenderOf } from './art';
import { h } from './dom';
import './cerhall.css';

/** back_hall の絵の大きさと、その中での人の背の高さ（180cm の人）・靴の底の位置。scripts/cut-back-hall.py と合わせる */
const CELL = { w: 360, h: 470, body: 330, foot: 340 };

/** 背の高さ（cm）。並んだ時に全員が同じ高さにならないための見た目だけの値（仮の決め 2026-12-25）。無い人は男 178・女 165 */
const TALL: Record<string, number> = {
  npc_02_kanzaki: 180, npc_04_mido: 182, npc_06_kiryu: 175, npc_07_tachibana: 178, npc_10_kujo: 184, npc_17_allen: 179, npc_18_lance: 181, npc_24_watt: 169, npc_25_rex: 188,
  npc_03_kurose: 157, npc_05_shiraishi: 163, npc_09_asahina: 162, npc_11_kisaragi: 173, npc_15_helena: 167, npc_16_yulia: 168, npc_19_celine: 166, npc_20_marlene: 165, npc_26_monica: 158,
  npc_02_julius: 185, npc_21_noir: 159, npc_22_niveal: 159, npc_23_sebastian: 190,
  hero_m: 178, hero_f: 165,
};

/** 広間の背景と、並ぶ人たち。絵がそろっていない時は null（前の一枚絵を出す） */
export function ceremonyHall(): { bg: string; people: HTMLElement } | null {
  const bg = assetUrl('backgrounds/opening_ceremony_empty');
  if (!bg) return null;
  const order = hallOrder(NPC_IDS);
  if (order.length > HALL_SPOTS.length) return null;
  // 人数が少ない時（人を除いた古いセーブ）は、両端から空ける
  const from = Math.floor((HALL_SPOTS.length - order.length) / 2);
  const imgs: HTMLElement[] = [];
  for (const [i, id] of order.entries()) {
    const folder = charFolder(id, heroGenderOf());
    const url = assetUrl(`characters/${folder}/back_hall`);
    if (!url) return null;
    const p = HALL_SPOTS[from + i];
    const k = (p.tall / CELL.body) * ((TALL[folder] ?? TALL[folder.slice(0, 6)] ?? 172) / 180);
    const pct = (v: number, of: number) => `${((v / of) * 100).toFixed(3)}%`;
    imgs.push(h('img', { src: url, alt: '', draggable: 'false', style: `left:${pct(p.x - (CELL.w * k) / 2, HALL_BG.w)};top:${pct(p.y - CELL.foot * k, HALL_BG.h)};width:${pct(CELL.w * k, HALL_BG.w)}` }));
  }
  return { bg, people: h('div', { class: 'cer-hall' }, h('div', { class: 'cer-hall-in' }, imgs)) };
}
