// 小さな出来事の台詞の頭に、文に合う一言だけが鳴るかの点検（2026-12-24 本人「ボイスの一言とセリフの感じが合わない箇所を適切なものに」）。
// 実際の会話の画面（G.ui.playStory）で短い場面を流し、鳴った声の文と台詞を並べて書き出す。選び方そのものは tests/hk_fit.test.ts で見る。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-hk-fit.cjs
const { chromium, devices } = require('playwright');
const HK = require('../src/data/hitokoto.json').characters, VL = require('../src/data/voice_lines.json').characters;
// [台詞, 表情, 鳴ってはいけない声, 主人公の台詞の後か]
const LINES = [
  ['おなか、空いてきたな。朝から何も食べてないんだ。', 'normal', /ここだけ|実は|内緒|だけに|知ってる|見ちゃった/, false],
  ['やめておくよ。今は組めない。', 'normal', /^(うん|いいよ|任せ|乗った|よし|おう|はい|ええ|ああ)/, true],
  ['……いなくなると、静かだな。', 'cry', /^(うん|はい|おう|ええ)|[！!♡]|ふふ|へへ/, true],
  ['その話、昨日も聞いたよ。', 'blush', /^うん/, true],
  ['ありがとう、助かったよ。', 'smile', /断|ごめん|無理|やめ|はぁ/, true],
];
// 鳴るはずの台詞（断る・お礼）。ここが無音なら、選び方か鳴らし方が壊れている（セリーヌの断りの声は強い言い方だけなので、ふつうの断りには鳴らさない）
const MUST = /^(やめておくよ|ありがとう)/;
const ids = Object.keys(HK).filter((x) => Object.keys(VL[x]?.hitokoto ?? {}).length);
const FILL = Object.keys(HK).filter((x) => /_(0[2-9]|1[0-9])_/.test(x));
async function run(browser, mine, out) {
  const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] }); const page = await ctx.newPage();
  // 最後の1人は顔ぶれに入れない（大会に出ていない人が話しても止まらないこと）
  const cast = mine.slice(0, -1); for (const x of FILL) if (cast.length < 11 && !mine.includes(x)) cast.push(x);
  await page.addInitScript((c) => localStorage.setItem('fc_dev_cast', c), cast.join(','));
  page.on('pageerror', (e) => out.errs.push(String(e)));
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(900);
  for (const n of ['断る', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
  await page.waitForFunction(() => window.__fc.G.fieldActive, null, { timeout: 30000 });
  out.outside.push(await page.evaluate((x) => !window.__fc.G.state.actors[x], mine.at(-1)));
  await page.evaluate(() => { const S = window.__fc.Sound, o = S.voice.bind(S); window.__v = []; S.voice = (u, ...a) => { window.__v.push(u); return o(u, ...a); }; window.__fc.G.state.phaseLeft = 1e12; });
  for (const id of mine) for (const [text, expr, no, reply] of LINES) {
    await page.waitForTimeout(750); // 声と声の間は 0.7 秒あける決まり（MIN_GAP）
    await page.evaluate(([id, text, expr, reply]) => { window.__v = []; window.__d = false; void window.__fc.G.ui.playStory([...(reply ? [{ speaker: 'hero', text: '……。' }] : []), { speaker: id, text, expr }]).then(() => { window.__d = true; }); }, [id, text, expr, reply]);
    if (reply) { await page.waitForTimeout(180); await page.keyboard.press('Enter'); }
    const shown = await page.waitForFunction((t) => [...document.querySelectorAll('.dlg-text')].some((e) => e.textContent.includes(t)), text.slice(0, 5), { timeout: 5000 }).then(() => true, () => false);
    await page.waitForTimeout(150);
    const url = await page.evaluate(() => window.__v.at(-1) ?? '');
    const file = /hitokoto\/([^/?]+)\.mp3/.exec(url)?.[1];
    const key = Object.entries(VL[id].hitokoto).find(([, e]) => file && e.file.includes(`/${file}.`))?.[0];
    const said = key ? HK[id][key].t : url ? `（${url.split('/').pop()}）` : '';
    const ng = !shown || (said ? no.test(said) : MUST.test(text) && !(id === 'npc_19_celine' && /^やめて/.test(text)));
    out.all++; if (said) out.heard++; if (ng) out.bad++;
    console.log(`${ng ? 'NG  ' : 'OK  '}${id}【${said || '鳴らさない'}】${text}${shown ? '' : '（台詞が画面に出ない）'}`);
    for (let i = 0; i < 12 && !(await page.evaluate(() => window.__d)); i++) { await page.keyboard.press('Enter'); await page.waitForTimeout(90); }
  }
}
(async () => {
  const browser = await chromium.launch(); const out = { all: 0, heard: 0, bad: 0, errs: [], outside: [] };
  const n = Math.ceil(ids.length / 3);
  await Promise.all([0, 1, 2].map((k) => run(browser, ids.slice(k * n, (k + 1) * n), out)));
  console.log(`${out.all} 件のうち声が鳴った ${out.heard}・合わない／鳴るはずが無音 ${out.bad}・ページのエラー ${out.errs.length}・大会に出ていない人も話した ${out.outside.every(Boolean)}`, out.errs.slice(0, 2));
  await browser.close(); process.exit(out.bad || out.errs.length ? 1 : 0);
})();
