// App Store のスクリーンショットを作る（docs/app_store.md）。ゲームの実際の画面を撮り、上に短い見出しを付ける。
// 大きさは Apple の 2 つの枠：max＝2868×1320（大きい iPhone）、pro＝2622×1206（ダイナミックアイランドのある中くらいの iPhone。最低 1 枚必須）。
//   npm run build の後（開発メニューから場面へ入るので、製品版ではなくふつうのビルド）
//   sh scripts/with-preview.sh node scripts/store-shots.cjs <保存先> [max|pro] [見出しだけ付け直す時は compose]
// 場面の多くは確認用の台本（check-*.cjs）が撮る写真を使う。使う写真が出たら、その台本は途中で止める。
// ポーカー・恋愛・DAY5 は使わない（年齢区分 4+ でも見せられる絵だけにする、審査の指針 2.3.8）。
const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { newPhoneContext, STORE } = require('./iphone.cjs');

const [out, size = 'max', mode = 'all'] = process.argv.slice(2);
if (!out || !STORE[size]) { console.log('使い方：node scripts/store-shots.cjs <保存先> [max|pro] [compose|場面の名前]'); process.exit(1); }
process.env.STORE = size;
const RAW = path.join(out, `raw_${size}`);
fs.mkdirSync(RAW, { recursive: true });
const URL = 'http://localhost:4173/FALSE-CROWN/';
/** 顔ぶれ。ココ・リチャード・レオン・クロエ・ユリアなど、最初から出る人で組む */
const CAST = 'npc_02_kanzaki,npc_06_kiryu,npc_08_dojima,npc_10_kujo,npc_17_allen,npc_24_watt,npc_16_yulia,npc_04_mido,npc_07_tachibana,npc_05_shiraishi,npc_09_asahina';
/** クラウン・パークは 02 のレオンと顔が重ならないように、レオンを外す */
const PARK_CAST = CAST.replace('npc_02_kanzaki', 'npc_03_kurose');

const enter = async (page, name) => {
  await page.goto(URL); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー', { exact: true }).tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name, exact: true }).tap();
};
const freeze = (page) => page.evaluate(() => {
  const { G, sim } = window.__fc, s = G.state; s.phaseLeft = 4e5;
  for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
  sim.standAll(s);
});

/** 自分で撮る場面 */
const OWN = {
  // リビング（部屋の id は dining）。食卓とソファに人がいる所
  living: async (page, file) => {
    await enter(page, '生活棟 廊下'); await page.waitForTimeout(1200);
    for (const n of ['断る', '会話を終える', 'OK', '閉じる']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
    await freeze(page);
    await page.evaluate(() => {
      const { G, sim } = window.__fc, s = G.state, ids = Object.keys(s.actors).filter((i) => i !== 'hero');
      // 食卓の席から順に座らせる（主人公は食卓の右に立つ）
      const seats = sim.furnitureOf('dining').seats.map((q) => q.id).sort((x, y) => Number(/sofa|reading/.test(x)) - Number(/sofa|reading/.test(y)));
      ids.forEach((id, i) => { sim.placeIn(s, id, 'dining'); sim.seatActor(s, id, 'dining', seats[i]); });
      sim.placeIn(s, 'hero', 'dining', { x: 19, y: 11 });
    });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: file });
  },
  // 手帳の関係図
  relmap: async (page, file) => {
    await enter(page, 'DAY4 の夜（生活棟）');
    await page.waitForFunction(() => window.__fc.G.state?.day === 4 && window.__fc.G.fieldVisible, null, { timeout: 60000 }); await page.waitForTimeout(1500);
    await freeze(page);
    await page.evaluate(() => {
      const { G, bonds, learn } = window.__fc, s = G.state, npc = Object.keys(s.actors).filter((x) => x !== 'hero' && s.actors[x].alive);
      npc.forEach((id, i) => { s.flags[`heroMet_${id}`] = true; s.friend[id] = [62, 35, -12, 8, 90, 20][i % 6]; });
      bonds.joinAlliance(s, 'hero', npc[0]);
      for (const [x, y] of [[1, 5], [5, 3], [2, 4]]) if (npc[x] && npc[y]) learn(s, 'hero', bonds.joinAlliance(s, npc[x], npc[y]).infoId, 'self', 1);
    });
    await page.waitForFunction(() => !document.querySelector('#toasts')?.children.length, null, { timeout: 20000 }).catch(() => {});
    await page.evaluate(() => window.__fc.ui.openMenu('relmap')); await page.waitForTimeout(900);
    await page.screenshot({ path: file });
  },
};

/** 並び順・見出し。from は確認用の台本と、使う写真の名前 */
const SHOTS = [
  { id: '01_talk', head: 'その話は、本当か。', sub: '嘘も本当も、相手しだい。', from: ['check-park.cjs', [], /_talk_all\.png$/, { CAST: PARK_CAST }] },
  { id: '02_gate', head: '仲間と組んで、裏をかく。', sub: '集めた話から、相手の動きを読む。', from: ['check-gate-meet-1223.cjs', [], /full_2plan\.png$/, { ONLY: 'full' }] },
  { id: '03_fort', head: '開くまで、誰にも見えない。', sub: '兵の数を読み合う、六つの砦。', from: ['check-fort.cjs', [], /開示1_count_npc.*\.jpg$/] },
  { id: '04_living', head: '競技の外でも、心理戦は続く。', sub: '同じ館で暮らす、12人の参加者。', own: 'living' },
  { id: '05_ark', head: '疑わしいのは、誰だ。', sub: '広めた疑いが、館を動かす。', from: ['check-ark-gadgets.cjs', ['ui'], /u5-tell\.png$/] },
  { id: '06_insight', head: '点の分け方まで、駆け引き。', sub: '協力した相手と、取り分を争う。', from: ['check-cin-flow-1223.cjs', [], /_12_split_offer\.png$/, { IPHONE: '1', PART: 'split' }] },
  { id: '07_park', head: '毎日変わる、頭脳の競技。', sub: '限られた軍資金で、客を集めろ。', from: ['check-park.cjs', [], /_crowd_r1\.png$/] },
  { id: '08_relations', head: '人間関係が、勝敗を動かす。', sub: '同盟、約束、裏切り。', own: 'relmap' },
];

/** 書き終わった写真だけを拾う（大きさが変わらなくなるまで待つ） */
const ready = async (f) => { const a = fs.statSync(f).size; await new Promise((r) => setTimeout(r, 500)); return a > 0 && fs.statSync(f).size === a; };

/** 確認用の台本を動かし、欲しい写真がそろったら止める */
const fromCheck = (script, args, env, wants) => new Promise((done) => {
  const dir = path.join(RAW, `tmp_${script}`); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const p = spawn('node', [path.join(__dirname, script), dir, ...args], { env: { ...process.env, CAST, ...env }, stdio: ['ignore', fs.openSync(path.join(dir, 'log.txt'), 'w'), 'ignore'] });
  const left = new Map(wants), t0 = Date.now(); let ended = false;
  p.on('exit', () => { ended = true; });
  const timer = setInterval(async () => {
    for (const [id, re] of [...left]) {
      const f = fs.readdirSync(dir).find((x) => re.test(x));
      if (f && left.has(id) && await ready(path.join(dir, f)) && left.delete(id)) { fs.copyFileSync(path.join(dir, f), path.join(RAW, id + path.extname(f))); console.log('撮れた', id); }
    }
    if (left.size && !ended && Date.now() - t0 < 200_000) return;
    clearInterval(timer); if (!ended) p.kill();
    if (left.size) console.log('撮れなかった', [...left.keys()].join('・'), `（${script}）`);
    done();
  }, 700);
});

const capture = async (only) => {
  const jobs = new Map();
  for (const s of SHOTS) {
    if (only && s.id !== only) continue;
    if (s.own) { jobs.set(s.id, async () => {
      const b = await chromium.launch(); const page = await (await newPhoneContext(b)).newPage();
      await page.addInitScript((c) => { try { localStorage.setItem('fc_dev_cast', c); } catch { /* 読み込み前 */ } }, CAST);
      await OWN[s.own](page, path.join(RAW, `${s.id}.png`)).then(() => console.log('撮れた', s.id), (e) => console.log('撮れなかった', s.id, String(e).slice(0, 200)));
      await b.close();
    }); continue; }
    const [script, args, re, env] = s.from, key = script; // 同じ台本から 2 枚使う時は 1 回で撮る
    const j = jobs.get(key) ?? { script, args, env, wants: [] };
    j.wants.push([s.id, re]); jobs.set(key, j);
  }
  const queue = [...jobs.values()];
  const worker = async () => { for (let j = queue.shift(); j; j = queue.shift()) await (typeof j === 'function' ? j() : fromCheck(j.script, j.args, j.env, j.wants)); };
  await Promise.all([worker(), worker(), worker()]);
};

const compose = async (only) => {
  const { width, height } = STORE[size], W = width * 3, H = height * 3, k = W / 2868;
  const b = await chromium.launch();
  const page = await (await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 })).newPage();
  for (const s of SHOTS) {
    if (only && s.id !== only) continue;
    const raw = ['.png', '.jpg'].map((e) => path.join(RAW, s.id + e)).find((f) => fs.existsSync(f));
    if (!raw) { console.log('元の写真が無い', s.id); continue; }
    const src = `data:image/${raw.endsWith('.png') ? 'png' : 'jpeg'};base64,${fs.readFileSync(raw).toString('base64')}`;
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>
      *{margin:0;box-sizing:border-box} body{width:${W}px;height:${H}px;overflow:hidden;background:#070b18;position:relative;font-family:"Hiragino Mincho ProN","Yu Mincho","Noto Serif JP",IPAPGothic,sans-serif}
      .bg{position:absolute;inset:-6%;background:url(${src}) center/cover;filter:blur(${46 * k}px) brightness(.32) saturate(.8)}
      .sh{position:absolute;inset:0;background:linear-gradient(#070b18f2,#070b1866 45%,#070b18cc)}
      h1{position:absolute;left:0;right:0;top:${46 * k}px;text-align:center;font-weight:600;font-size:${104 * k}px;line-height:1.2;letter-spacing:.08em;color:#f3dfa6;text-shadow:0 ${4 * k}px ${18 * k}px #000}
      p{position:absolute;left:0;right:0;top:${182 * k}px;text-align:center;font-size:${46 * k}px;letter-spacing:.08em;color:#dfe5f2}
      img{position:absolute;left:50%;bottom:${40 * k}px;height:${1020 * k}px;transform:translateX(-50%);border-radius:${34 * k}px;border:${4 * k}px solid #c9a45a;box-shadow:0 ${12 * k}px ${60 * k}px #000}
    </style><div class="bg"></div><div class="sh"></div><h1>${s.head}</h1><p>${s.sub}</p><img src="${src}">`);
    await page.waitForFunction(() => document.querySelector('img').complete); await page.waitForTimeout(150);
    // jpg で書き出す（Apple は透明のある png を受け付けない）
    await page.screenshot({ path: path.join(out, `${size}_${s.id}.jpg`), type: 'jpeg', quality: 93 });
  }
  await b.close();
};

(async () => {
  const only = SHOTS.some((s) => s.id === mode) ? mode : null;
  if (mode !== 'compose') await capture(only);
  await compose(only);
})();
