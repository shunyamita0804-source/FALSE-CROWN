/**
 * 遊べる日の上限（2026-12-10 本人「3日目以降は現在は遊べませんにしてほしい。エンディングは保留」）。
 * 2026-12-11 本人「Day3で就寝したら、現在はここまでですってして」で DAY2 → DAY3 に。
 * 2026-12-13 本人「上限をDAY5の夜寝るまでに上げていいです」で DAY3 → DAY5 に（DAY4 ラスト・サバイバル・DAY5 フォールス・ハンドの本編入り）。
 * 2026-12-15 本人「本編に入れて遊べるようにして」で DAY5 → DAY6 に（DAY6 クラウン・テリトリー v2 の本編入り）。
 * 2026-12-15 本人「本編に組み込み、公開まで」：DAY7 トラップ・ボックスを追加し、DAY7の夜まで解放。
 * 2026-12-21 本人「すべて本編に組み込んで公開」：DAY8 ワード・ファントムを追加し、DAY8の夜まで解放。2026-12-23 本人の決定で、DAY8 の中身はクラウン・パークへ入れ替え（上限は同じ）。
 * 2026-12-24：DAY9 ポーカー・DAY10 砦・DAY11 決勝とエンディングがそろったので、上限を外した（null）。12-23 本人「すべて仕上げて、完成まで」。
 *   また止めたい時は日の数字を入れるだけで、下の仕組みがそのまま働く。
 *
 * - DAY{PLAY_LIMIT_LAST_DAY} の消灯の後、眠って翌朝へ移るところで「続きは制作中」の画面を出し、タイトルへ戻す（app/game.ts の curfew）。
 * - セーブは DAY{PLAY_LIMIT_LAST_DAY} の消灯の時点で残る。上限を外せば（null にする）、同じセーブで眠ったところから翌朝へ進める。
 * - 開発版・製品版のどちらにも効く。タイトルの「現在メンテナンス中」（ui/screens.ts）とは別の仕組み。
 * - 開発者メニューの「DAY5」「DAY6」などの入口は、最初からその日の大会を作るので、この上限に関係なく入れる。
 *   本編の流れのまま先へ進めたい時は、開発者メニュー「DAY{上限+1}以降の制限」を「外す」にする（開発版だけ、端末に覚える）。
 */
import { CHANNEL } from '../app/entitlement';

/** 遊べる最後の日。null で制限なし */
export const PLAY_LIMIT_LAST_DAY: number | null = null;

/** 開発版で、上限を外して確かめる（開発者メニューの切り替え。端末に覚える） */
export function devDayLimitOff(): boolean {
  if (CHANNEL !== 'dev') return false;
  try { return localStorage.getItem('fc.devDayLimitOff') === '1'; } catch { return false; }
}
export function setDevDayLimitOff(off: boolean): void {
  try { localStorage.setItem('fc.devDayLimitOff', off ? '1' : '0'); } catch { /* 保存できない端末 */ }
}

/**
 * この日の夜で止めるか（この日を終えて翌朝へ進むのを止める）。
 * ちょうど上限の日だけで止める：開発者メニューから DAY4 以降の大会を作った時は、その先へも進める（確認用）
 */
export function stopsAfter(day: number): boolean {
  return PLAY_LIMIT_LAST_DAY !== null && day === PLAY_LIMIT_LAST_DAY && !devDayLimitOff();
}
