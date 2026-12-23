/**
 * 手帳に出す「出来事の記録」の読みやすい形（描画から独立）。
 * 記録の文は残した場所ごとに頭が違う（「手帳に記録：DAY2：…」「DAY2：…」など）ので、日は左の札に任せて頭を外し、同じ日の同じ文は 1 行にまとめる。
 */
import { t } from '../i18n/i18n';

export interface LogRow { day: number; text: string }

/** 1 行の文から「手帳に記録：」と「DAY2：」「DAY4 クラウン・マッチ…」の日付を外す（「DAY4 の朝を迎えた。」のような文の一部は残す） */
export function logText(text: string): string {
  const noted = t('tr.noted', { text: '' }).trim();
  let out = text.trim();
  if (noted && out.startsWith(noted)) out = out.slice(noted.length).trim();
  return out.replace(/^DAY\s?\d+\s*[：:]\s*/, '').replace(/^DAY\s?\d+\s+(?=クラウン・マッチ|奈落マッチ|アセンブルパズル|脱落|Crown Match|Abyss Match|Assemble Puzzle|Eliminated)/, '');
}

/** 順位の並びだけの行か（大会の記録では、上の順位の札と同じ中身なので出さない） */
export function isRankingLine(text: string): boolean {
  const body = logText(text);
  return ['tr.mainRanking', 'tr.asmRanking'].some((k) => { const head = logText(t(k, { day: 1, list: '' })).trim(); return !!head && body.startsWith(head); });
}

/** 新しい順に並べ、同じ日の同じ文を 1 つにまとめて、limit 行まで返す */
export function logRows(log: readonly LogRow[], limit = Infinity): LogRow[] {
  const seen = new Set<string>();
  const out: LogRow[] = [];
  for (let i = log.length - 1; i >= 0 && out.length < limit; i--) {
    const text = logText(log[i].text);
    const key = `${log[i].day}:${text}`;
    if (!text || seen.has(key)) continue;
    seen.add(key);
    out.push({ day: log[i].day, text });
  }
  return out;
}

/** 日ごとに分ける（新しい日が先） */
export function logByDay(rows: readonly LogRow[]): { day: number; lines: string[] }[] {
  const out: { day: number; lines: string[] }[] = [];
  for (const r of rows) {
    const last = out[out.length - 1];
    if (last?.day === r.day) last.lines.push(r.text);
    else out.push({ day: r.day, lines: [r.text] });
  }
  return out;
}
