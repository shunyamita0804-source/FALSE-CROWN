// 競技の途中の1対1の時間（ui/games/duoroom.ts）を1手だけ進める。check-pk.cjs と check-fort.cjs が使う。
// 返り値：出ていなければ null、出ていれば { bad: はみ出した物・小さい字の説明 }。同じ形の画面は1度だけ撮る
const { offscreen } = require('./iphone.cjs');
const ORDER = ['say_strong', 'say_weak', 'fort_2', 'deal_yes', 'pact_yes', 'aim', 'deal', 'offer', 'pact', 'skip', 'done', 'say_hide'];
module.exports.duoStep = async (page, shot, seen, bad) => {
  const s = await page.evaluate(() => {
    const d = document.querySelector('.duo'); if (!d) return null;
    const card = d.querySelector('.duo-card.on');
    return { card: card ? `${card.className.replace(/duo-card|on| /g, '')}${card.dataset.no ?? ''}` : '', nx: !!d.querySelector('.duo-nx'), out: d.classList.contains('outside'), lines: d.querySelectorAll('.duo-line').length,
      keys: [...d.querySelectorAll('[data-k]:not(:disabled)')].map((e) => e.dataset.k), prompt: d.querySelector('.duo-prompt')?.textContent ?? '', on: !!d.querySelector('.duo-row .on'), no: d.querySelector('.duo-title i')?.textContent ?? '' };
  });
  if (!s) return null;
  const once = async (name, all) => {
    // 上へ流れた古い台詞は、見えなくてよい
    const sel = all.replace('.duo-line p', '.duo-line:last-child p');
    if (seen.has(`duo_${name}`)) return; seen.add(`duo_${name}`); await page.waitForTimeout(280); await shot(`duo_${name}`);
    for (const x of await offscreen(page, sel)) bad.push(`${name}: ${x}`);
    for (const x of await page.evaluate(() => [...document.querySelectorAll('.duo-opt b, .duo-opt small, .duo-row small, .duo-prompt, .duo-line p, .duo-card p, .duo-card h2')].filter((e) => e.offsetParent).flatMap((e) => { const box = e.closest('button') ?? e, k = e.getBoundingClientRect().height / (e.offsetHeight || 1), f = parseFloat(getComputedStyle(e).fontSize) * k; return [...((e.tagName !== "P" && e.scrollWidth > box.clientWidth + 2) || (e.tagName === "P" && !e.closest(".duo-line") && e.scrollWidth > e.clientWidth + 2) ? [`文字がはみ出す「${e.textContent}」`] : []), ...(f < 11.5 ? [`字が小さい ${f.toFixed(1)}「${e.textContent}」`] : [])]; }))) bad.push(`${name}: ${x}`);
  };
  if (s.card) { await once(`札_${s.card}`, '.duo-card.on p, .duo-card.on h2, .duo-card.on .ci'); await page.touchscreen.tap(422, 40).catch(() => {}); await page.waitForTimeout(120); return s; }
  if (!s.keys.length) { if (s.lines) await once('待つ', '.duo-line p, .duo-prompt'); await page.waitForTimeout(150); return s; }
  const kind = s.keys.map((k) => k.replace(/_\d+$/, '')).filter((k, i, a) => a.indexOf(k) === i).join('+') + (s.on ? '_選択中' : '');
  await once(`${s.out ? '外_' : ''}${kind}`, '.duo-opt, .duo-row button, .duo-line p, .duo-prompt, .duo-title b, .duo-cards .pks-card');
  // 話の記録がたまった形も1枚
  if (s.lines >= 6) await once('記録', '.duo-line p');
  const asks = s.keys.filter((k) => k.startsWith('ask_'));
  let k = asks[0] ?? ORDER.find((x) => s.keys.includes(x));
  // ゆずり合い：ゆずる砦と、空けてもらう砦を選んでから持ちかける
  if (s.keys.includes('back')) { if (s.keys.includes('offer')) k = 'offer'; else { await page.locator('.duo-row').nth(0).locator('[data-k="fort_1"]').tap({ timeout: 1500 }).catch(() => {}); await page.waitForTimeout(200); await page.locator('.duo-row').nth(1).locator('[data-k="fort_5"]').tap({ timeout: 1500 }).catch(() => {}); await page.waitForTimeout(200); return s; } }
  if (k) await page.locator(`.duo [data-k="${k}"]`).first().tap({ timeout: 1500 }).catch(() => {});
  await page.waitForTimeout(120);
  return s;
};
