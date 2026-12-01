/**
 * 確認用の切り替え（公開版の見た目は変えない）。
 * URL に ?review=npc-v2 を付けて開くと、この端末に覚え、以後もその素材で表示する。?review=off で元に戻す。
 * 確認用の素材は public/assets/review/<名前>/<人物>/ に置き、ふだんは読まない（BootScene の正規表現に合わない場所）。
 * 2026-11-30：NPC 4 人の歩行・待機・着席 v2 をここで確かめ、本人の採用（v0.48.1）で characters/<人物>/ の正式素材にした。
 * 端末に npc-v2 が残っていても、無い組なので使わない。
 * 2026-12-01：主人公の斜めの歩き・待機（walk_diag@2x・stand_diag@2x）の仮素材を ?review=hero-diag で確かめる。
 * 担当が「仮」とした版（1・3 コマ目と 2・4 コマ目の脚の交代が足りない）。正式版が届いたら characters/hero_m・hero_f に置き、この組を外す。
 */
export const REVIEW_SETS: Record<string, { ids: string[]; label: string }> = {
  'hero-diag': { ids: ['hero_m', 'hero_f'], label: '確認用：主人公の斜め歩き（仮）' },
};
const KEY = 'fc.review';

export function reviewSet(): string | null {
  try {
    const q = new URLSearchParams(location.search).get('review');
    if (q === 'off') localStorage.removeItem(KEY);
    else if (q && REVIEW_SETS[q]) localStorage.setItem(KEY, q);
    const v = localStorage.getItem(KEY);
    return v && REVIEW_SETS[v] ? v : null;
  } catch {
    return null;
  }
}

/** 確認用の素材を使っている時、画面の隅に小さく出す */
export function showReviewBadge(): void {
  const set = reviewSet();
  if (!set || typeof document === 'undefined' || document.getElementById('review-badge')) return;
  const b = document.createElement('div');
  b.id = 'review-badge';
  b.textContent = REVIEW_SETS[set].label;
  b.style.cssText = 'position:fixed;left:50%;bottom:2px;transform:translateX(-50%);z-index:99999;font:11px/1.4 sans-serif;color:#fff;background:rgba(150,20,20,.75);padding:1px 8px;border-radius:4px;pointer-events:none';
  document.body.appendChild(b);
}

/** 確認用の素材に替えている人物（替えていなければ空） */
export function reviewIds(): Set<string> {
  const set = reviewSet();
  return new Set(set ? REVIEW_SETS[set].ids : []);
}
