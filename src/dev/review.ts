/**
 * 確認用の切り替え（公開版の見た目は変えない）。
 * URL に ?review=npc-v2 を付けて開くと、この端末に覚え、以後もその素材で表示する。?review=off で元に戻す。
 * 確認用の素材は public/assets/review/<名前>/<人物>/ に置き、ふだんは読まない（BootScene の正規表現に合わない場所）。
 * 2026-11-30：NPC 4 人（リチャード・マイク・エミリー・フェリックス）の歩行・待機・着席 v2 を、採用前に確かめる。
 */
export const REVIEW_SETS: Record<string, { ids: string[]; label: string }> = {
  'npc-v2': { ids: ['npc_04_mido', 'npc_06_kiryu', 'npc_09_asahina', 'npc_10_kujo'], label: '確認用：4人の新しい歩行・待機・着席（v2）' },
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
