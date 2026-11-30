// 画面の点検の巡回：DAY2 までに出る画面を、日本語と英語の両方で順に開き、写真を撮る。
// 文字のはみ出し・切れ・重なり、ボタンの重なり・隠れは scripts/ui-audit-hook.cjs が拾う（下の使い方を参照）。
// iPhone 横画面相当（844×390。IPHONE=1 で 932×430・ノッチ余白）。実機ではない。
// npm run build の後に：
//   AUDIT_OUT=/tmp/tour sh scripts/with-preview.sh node -r ./scripts/ui-audit-hook.cjs scripts/check-ui-tour.cjs /tmp/tour [ja|en] [区間名…]
// 区間：title intro ceremony asm cg medal day2 talk heist（省略で全部）
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext } = require('./iphone.cjs');

const URL = 'http://localhost:4173/FALSE-CROWN/';
const out = process.argv[2] || '/tmp/tour';
const langs = process.argv[3] && /^(ja|en)$/.test(process.argv[3]) ? [process.argv[3]] : ['ja', 'en'];
const only = process.argv.slice(process.argv[3] && /^(ja|en)$/.test(process.argv[3]) ? 4 : 3);
fs.mkdirSync(out, { recursive: true });
const K = 'npc_02_kanzaki';

// 進めるボタン（両言語）。上から順に探す
const ADVANCE = /^(次へ|Next|OK|閉じる|Close|はじめる|始める|Start|本番へ|説明を飛ばす|Skip( the)? (explanation|rules)?|練習を飛ばして本番へ|Skip practice|第 ?\d+ ?ラウンドへ|To round \d+|Round \d+|最終結果へ|To (the )?final.*|結果へ|To results|進む|Continue|確認した|Got it|わかった|Understood|ルールを確認した|Got the rules|受ける|Accept|使わない|Don't use)$/i;

(async () => {
  const browser = await chromium.launch();
  const errs = [];
  for (const lang of langs) {
    let n = 0;
    const open = async (dev) => {
      const ctx = await newPhoneContext(browser);
      await ctx.addInitScript((l) => { try { const m = JSON.parse(localStorage.getItem('fc.meta') || '{}'); m.settings = { ...(m.settings || {}), lang: l }; localStorage.setItem('fc.meta', JSON.stringify(m)); } catch {} }, lang);
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errs.push(`${lang} ${String(e)}`));
      await page.goto(URL); await page.waitForTimeout(1400);
      if (dev) {
        await page.getByRole('button', { name: /開発者|Developer/ }).tap(); await page.waitForTimeout(400);
        await page.getByRole('button', { name: dev, exact: true }).first().tap(); await page.waitForTimeout(2200);
      }
      return { ctx, page };
    };
    const shot = async (page, name) => { await page.screenshot({ path: `${out}/${lang}_${String(++n).padStart(3, '0')}_${name}.png` }).catch(() => {}); };
    const tapBtn = async (page, re) => {
      const b = page.getByRole('button', { name: re });
      const c = await b.count();
      for (let i = c - 1; i >= 0; i--) { const v = b.nth(i); if (await v.isVisible().catch(() => false) && await v.isEnabled().catch(() => false)) { await v.tap({ timeout: 2000 }).catch(() => {}); return true; } }
      return false;
    };
    // 進める：進めるボタンが無ければ画面の中央下を押す（字幕・説明の送り）
    const walk = async (page, name, steps, opts = {}) => {
      for (let i = 0; i < steps; i++) {
        await page.waitForTimeout(opts.wait ?? 1300);
        if (i % (opts.every ?? 1) === 0) await shot(page, `${name}${String(i).padStart(2, '0')}`);
        if (opts.stop && await opts.stop(page)) return;
        if (!(await tapBtn(page, ADVANCE))) await page.mouse.click(422, 300).catch(() => {});
      }
    };
    // 開いている画面だけを閉じる（何も開いていない時の Esc は手帳を開いてしまう）
    const esc = async (page) => { if (await page.evaluate(() => !!window.__fc?.layer?.().modal).catch(() => false)) { await page.keyboard.press('Escape'); await page.waitForTimeout(350); } };
    const fieldReady = (page) => page.evaluate(() => !!window.__fc?.G?.fieldActive && !window.__fc.layer().modal).catch(() => false);
    const want = (k) => !only.length || only.includes(k);

    // ---- タイトル・登録・設定・遊び方・クレジット ----
    if (want('title')) {
      const { ctx, page } = await open(null);
      await shot(page, 'title');
      for (const re of [/設定|Settings/, /遊び方|How to play/, /クレジット|Credits/]) {
        if (await tapBtn(page, re)) { await page.waitForTimeout(700); await shot(page, 'title_sub'); await page.keyboard.press('Escape'); await page.waitForTimeout(300); await tapBtn(page, /^(閉じる|Close|戻る|Back)$/); await page.waitForTimeout(400); }
      }
      if (await tapBtn(page, /はじめから|New game|Start/i)) { await page.waitForTimeout(700); await shot(page, 'newgame'); }
      // 文字の大きさ「最大」で設定と登録
      await page.evaluate(() => { const m = JSON.parse(localStorage.getItem('fc.meta')); m.settings.textScale = 1.3; localStorage.setItem('fc.meta', JSON.stringify(m)); });
      await page.reload(); await page.waitForTimeout(1400);
      await shot(page, 'title_big');
      if (await tapBtn(page, /設定|Settings/)) { await page.waitForTimeout(700); await shot(page, 'settings_big'); }
      await ctx.close();
    }

    // ---- 開会式 ----
    if (want('ceremony')) {
      const { ctx, page } = await open('開会式から（本編の始まり）');
      await walk(page, 'ceremony', 26, { every: 2, stop: fieldReady });
      await ctx.close();
    }
    // ---- 自己紹介 ----
    if (want('intro')) {
      const { ctx, page } = await open('DAY1 自己紹介から');
      await walk(page, 'intro', 40, { every: 3, wait: 900, stop: fieldReady });
      await ctx.close();
    }
    // ---- アセンブルパズル（説明 → 本番は CPU の結果まで） ----
    if (want('asm')) {
      const { ctx, page } = await open('DAY1 アセンブルパズルから');
      await walk(page, 'asm', 34, { every: 2, wait: 1500, stop: fieldReady });
      await ctx.close();
    }
    // ---- クラウン・ゲート：説明 → ホールの帯 → 門を選ぶ → 情報・約束 → 門を頼む → 公開 ----
    if (want('cg')) {
      const { ctx, page } = await open('DAY1 クラウン・ゲートのルール説明から（パズルは CPU で済ませる）');
      await walk(page, 'cgrules', 30, { every: 2, wait: 1200, stop: async (p) => (await p.locator('.hall-bar').count()) > 0 });
      await page.waitForTimeout(2500); await shot(page, 'cg_hall');
      if (await tapBtn(page, /^(門を選ぶ|Choose a gate|Pick a gate)$/)) { await page.waitForTimeout(900); await shot(page, 'cg_pickscreen'); const g = page.locator('button.cg-gate').first(); if (await g.count()) { await g.tap().catch(() => {}); await page.waitForTimeout(700); await shot(page, 'cg_picked'); } await esc(page); await page.waitForTimeout(500); await tapBtn(page, /^(閉じる|Close|戻る|Back|ホールへ.*|To the hall.*)$/); await page.waitForTimeout(600); }
      if (await tapBtn(page, /^(情報・約束|Info & Promises)$/)) { await page.waitForTimeout(900); await shot(page, 'cg_info'); await esc(page); await page.waitForTimeout(500); }
      // 近くの人に話しかけて、競技用の会話（門を頼む など）
      const npc = await page.evaluate(() => { const s = window.__fc.G.state; const h = s.actors.hero.pos; let best = null, bd = 1e9; for (const [id, a] of Object.entries(s.actors)) { if (id === 'hero' || a.pos.room !== h.room) continue; const d = Math.abs(a.pos.x - h.x) + Math.abs(a.pos.y - h.y); if (d < bd) { bd = d; best = id; } } return best; });
      if (npc) {
        await page.evaluate((id) => window.__fc.G.interact({ kind: 'npc', id }), npc); await page.waitForTimeout(1500); await shot(page, 'cg_talk');
        const btns = (await page.locator('.layer:last-child button').allInnerTexts()).map((s) => s.trim()).filter(Boolean);
        for (const b of btns.slice(0, 6)) {
          if (/終える|End|閉じる|Close/.test(b)) continue;
          if (await tapBtn(page, new RegExp(`^${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`))) { await page.waitForTimeout(1200); await shot(page, 'cg_talk_sub'); await esc(page); await page.waitForTimeout(500); await tapBtn(page, /^(キャンセル|Cancel|戻る|Back)$/); await page.waitForTimeout(500); }
        }
        for (let i = 0; i < 4; i++) { await esc(page); await page.waitForTimeout(250); }
        await tapBtn(page, /^(会話を終える|End talk|End the conversation)$/);
      }
      // 準備完了 → 公開 → 次のラウンド …… 2 ラウンドまで
      for (let r = 0; r < 2; r++) {
        await tapBtn(page, /^(準備完了|Ready|この門で準備完了|.*準備完了.*)$/); await page.waitForTimeout(800);
        await tapBtn(page, /^(白を選んで準備完了|Pick white and get ready.*)$/);
        for (let i = 0; i < 30; i++) { await page.waitForTimeout(1000); if (await page.locator('.cg-reveal').count()) break; await page.evaluate(() => { const s = window.__fc.G.state; if (s) s.phaseLeft = Math.min(s.phaseLeft ?? 0, 1000); }).catch(() => {}); }
        for (let i = 0; i < 8; i++) { await page.waitForTimeout(1200); if (i % 2 === 0) await shot(page, `cg_reveal${r}_${i}`); }
        await tapBtn(page, /^(第 ?\d+ ?ラウンドへ|To round \d+|Round \d+.*|最終結果へ|To (the )?final.*)$/); await page.waitForTimeout(2500);
        await shot(page, `cg_next${r}`);
      }
      await ctx.close();
    }
    // ---- 棟分けと救いのメダル ----
    if (want('medal')) {
      for (const c of ['主人公が 1 位（選んで使う）', 'NPC が主人公を救おうとする', '主人公が入れ替えで監獄棟へ']) {
        const { ctx, page } = await open(c);
        await walk(page, `medal${c.slice(0, 3)}`, 18, { wait: 1300, stop: fieldReady });
        await shot(page, 'medal_end');
        await ctx.close();
      }
    }
    // ---- DAY2 朝：HUD・お知らせ・手帳の全タブ ----
    if (want('day2')) {
      const { ctx, page } = await open('同盟・借り（今日が期限）・依頼・噂がある DAY2 朝');
      for (let i = 0; i < 30; i++) { await page.waitForTimeout(600); if (await fieldReady(page)) break; await tapBtn(page, /^(スキップ|Skip|OK|閉じる|Close)$/); }
      await page.waitForTimeout(800); await shot(page, 'd2_field');
      await page.evaluate(() => window.__fc.ui.openNotices()); await page.waitForTimeout(800); await shot(page, 'd2_notices');
      const rows = page.locator('.ntc-row'); if (await rows.count()) { await rows.first().tap().catch(() => {}); await page.waitForTimeout(700); await shot(page, 'd2_notice_open'); await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
      for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(250); }
      for (const tab of ['status', 'record', 'history', 'rules', 'relations', 'allies', 'relmap', 'others', 'people', 'info', 'deals', 'items', 'odd', 'map', 'system']) {
        await page.evaluate((tab) => { window.__fc.ui.openMenu(tab); }, tab); await page.waitForTimeout(800);
        await shot(page, `nb_${tab}`);
        // 中を下までスクロールしてもう 1 枚
        const more = await page.evaluate(() => { const sc = [...document.querySelectorAll('.layer:last-child .scroll')].find((e) => e.scrollHeight > e.clientHeight + 20); if (!sc) return false; sc.scrollTop = sc.scrollHeight; return true; });
        if (more) { await page.waitForTimeout(700); await shot(page, `nb_${tab}_end`); }
        // 関係一覧などは人を押すと詳細
        if (tab === 'relations' || tab === 'people') { const r = page.locator('.layer:last-child .scroll button').first(); if (await r.count()) { await r.tap().catch(() => {}); await page.waitForTimeout(800); await shot(page, `nb_${tab}_detail`); await page.keyboard.press('Escape'); await page.waitForTimeout(300); } }
        for (let i = 0; i < 2; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(250); }
      }
      // 大会の記録：DAY1 の詳細
      await page.evaluate(() => window.__fc.ui.openMenu('history')); await page.waitForTimeout(700);
      for (const b of await page.locator('.layer:last-child .scroll button').all()) { await b.tap().catch(() => {}); await page.waitForTimeout(600); await shot(page, 'nb_history_x'); }
      for (let i = 0; i < 3; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(250); }
      await page.evaluate(() => window.__fc.ui.dayCard(2)); await page.waitForTimeout(900); await shot(page, 'daycard');
      await ctx.close();
    }
    // ---- 生活の会話：話をする・2人で話す・ピース・同盟・計略 ----
    if (want('talk')) {
      const { ctx, page } = await open('同盟・借り（今日が期限）・依頼・噂がある DAY2 朝');
      for (let i = 0; i < 30; i++) { await page.waitForTimeout(600); if (await fieldReady(page)) break; await tapBtn(page, /^(スキップ|Skip|OK|閉じる|Close)$/); }
      await page.evaluate((K) => { const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 250000; for (const [id, a] of Object.entries(s.actors)) { if (id === 'hero') continue; a.talkCd = { hero: 1e15 }; a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.nextThink = 1e15; if (id !== K) { sim.placeIn(s, id, 'dining'); a.busyUntil = 1e15; } } const h = s.actors.hero; h.path = []; h.step = undefined; sim.placeIn(s, 'hero', 'living_hallway', { x: 14, y: 5 }); h.pos.dir = 'right'; sim.placeIn(s, K, 'living_hallway', { x: 15, y: 5 }); s.actors[K].busyUntil = 0; const r = s.actors[K].rel.hero; r.trust = 80; r.like = 40; }, K);
      await page.waitForTimeout(800);
      const talk = async () => { await page.evaluate((K) => window.__fc.G.interact({ kind: 'npc', id: K }), K); await page.waitForTimeout(1200); };
      await talk(); await shot(page, 'talk_menu');
      // 1 段目のボタンを順に開いて、その中の 1 段目も撮る
      const top = (await page.locator('.talk-menu button').allInnerTexts()).map((s) => s.trim()).filter(Boolean);
      for (const b of top) {
        if (/終える|End/.test(b)) continue;
        const rx = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (!(await tapBtn(page, new RegExp(`^${rx(b)}$`)))) continue;
        await page.waitForTimeout(1600); await shot(page, 'talk_sub');
        const subs = (await page.locator('.layer:last-child button').allInnerTexts()).map((s) => s.trim()).filter((s) => s && !/終える|End|戻る|Back|キャンセル|Cancel|閉じる|Close/.test(s));
        for (const s2 of subs.slice(0, 8)) {
          if (!(await tapBtn(page, new RegExp(`^${rx(s2)}$`)))) continue;
          await page.waitForTimeout(1400); await shot(page, 'talk_sub2');
          for (let i = 0; i < 2; i++) { await tapBtn(page, /^(戻る|Back|キャンセル|Cancel|やめる|閉じる|Close|次へ|Next|OK)$/); await page.waitForTimeout(500); }
        }
        for (let i = 0; i < 4; i++) { await esc(page); await page.waitForTimeout(300); }
        await tapBtn(page, /^(会話を終える|End talk|2人の会話を終える|End the private talk)$/); await page.waitForTimeout(600);
        if (!(await page.locator('.talk-menu').count())) await talk();
      }
      await ctx.close();
    }
    // ---- クラウン・ハイスト（DAY2 試作） ----
    if (want('heist')) {
      const { ctx, page } = await open('練習卓：侵入（会場なし・記録なし）');
      await walk(page, 'heist', 8, { wait: 1200 });
      for (let i = 0; i < 4; i++) {
        const z = page.locator('.hs-zone.target').first(); if (await z.count()) { await z.tap().catch(() => {}); await page.waitForTimeout(500); }
        await shot(page, `heist_t${i}`);
        await tapBtn(page, /^(この行動で確定|Confirm( this action)?)$/); await page.waitForTimeout(2200); await shot(page, `heist_r${i}`);
        await tapBtn(page, /^(第\d+手へ|To (move|turn) \d+.*|Turn \d+.*)$/); await page.waitForTimeout(1200);
      }
      await ctx.close();
    }
  }
  console.log(errs.length ? `ERRORS ${errs.length}\n${errs.slice(0, 5).join('\n')}` : 'no page errors');
  await browser.close();
})();
