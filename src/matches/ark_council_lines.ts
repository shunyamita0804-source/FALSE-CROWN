/**
 * ARK 会議の台詞（人ごとの本文、2026-12-10 本人「個性を出して、淡々とさせない」）。
 * 本文は src/locales/ja/ark_council.json。人 → 鍵 → 2〜3通り。共通文に前置きを足す形はやめた。
 * 差し込み：{t} 議題の人／{tc} 〇〇ちゃん・くん／{w}{wc} もう1人／{v}{vc} 投票先／{d} 亡くなった人／{a} 部屋／{s} 時間帯。
 */
import type { Rng } from '../core/rng';
import bank from '../locales/ja/ark_council.json';

export const COUNCIL_KEYS = [
  'raise_scan',
  'raise_near',
  'raise_saw',
  'raise_none',
  // 秘密通路を使うところを見た（本番 ARK の探索から、2026-12-11）
  'raise_passage',
  'claim_passage',
  'def_record',
  'def_fact',
  'def_admit',
  'dodge',
  'deflect_saw',
  'deflect_none',
  'ask_cover',
  'cover_scan',
  'cover_saw',
  'cover_none',
  // 根拠のない庇いの言い方（2026-12-11 本人：庇った人の能力の色で話す）と、受けたふりの生ぬるい庇い
  'cover_logic',
  'cover_nego',
  'cover_obs',
  'cover_weak',
  'refuse_cover',
  'claim_against',
  'claim_alibi',
  'claim_scan_pos',
  'claim_scan_neg',
  'contradict',
  // 検査官の騙りに、本物（または名乗り出た人）が「検査官は私」と対抗する（2026-12-11 本人）
  'counter_scan',
  'self_claim_scan',
  'deal_request',
  'deal_alliance',
  'deal_accept',
  'deal_decline',
  'promise_reply',
  'red_suggest',
] as const;
export type CouncilKey = (typeof COUNCIL_KEYS)[number];
type Bank = Record<string, Partial<Record<CouncilKey, string[]>>>;
export const COUNCIL_BANK = bank as unknown as Bank;

export function councilText(who: string, key: CouncilKey, vars: Record<string, string>, rng: Rng): string {
  const list = COUNCIL_BANK[who]?.[key] ?? COUNCIL_BANK._default?.[key] ?? [''];
  const raw = list.length > 1 ? rng.pick(list) : list[0];
  return raw.replace(/\{(\w+)\}/g, (m, k: string) => vars[k] ?? m);
}
