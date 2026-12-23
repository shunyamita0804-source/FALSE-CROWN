/**
 * シミュレーターでの確認（.github/workflows/ios-check.yml が、組み立てる前に index.html へ足す。アプリには入らない）。
 * 画面を少し進めながら、音・保存を調べ、結果を SaveStore の「probe」に書く。
 */
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const store = window.Capacitor.registerPlugin ? window.Capacitor.registerPlugin('SaveStore') : window.Capacitor.Plugins.SaveStore;
  const out = { errors: [], clicks: [], ua: navigator.userAgent };
  window.addEventListener('error', (e) => out.errors.push(String(e.message || (e.target && (e.target.src || e.target.href)) || e.type)), true);
  window.addEventListener('unhandledrejection', (e) => out.errors.push(`promise: ${e.reason}`));
  // 画面の更新が1秒に何回か・各手順が起動から何秒か（重い時に、どこで遅れたかを見る）
  let frames = 0, since = performance.now();
  out.time = {};
  (function tick() { frames++; requestAnimationFrame(tick); })();
  const step = async (name, f) => {
    const now = performance.now();
    out.time[name] = [Math.round(now / 1000), Math.round(frames * 1000 / Math.max(1, now - since))];
    frames = 0; since = now;
    try { out[name] = await f(); } catch (e) { out[name] = `ERR ${e}`; } await store.set({ key: 'probe', value: JSON.stringify(out) }); };

  // 前に起動した時の分がファイルに残っているか（2 回目の起動で runs が増える）
  await step('runs', async () => {
    const { entries } = await store.load();
    const runs = Number(entries['probe.runs'] || 0) + 1;
    await store.set({ key: 'probe.runs', value: String(runs) });
    return { runs, keys: Object.keys(entries) };
  });
  await wait(9000);
  await step('fetch', async () => {
    const res = {};
    for (const p of ['assets/audio/se/click_001.ogg', 'assets/audio/se/click_001.m4a', 'assets/ui/logo/emblem.webp']) {
      const raw = await new Promise((r) => { const x = new XMLHttpRequest(); x.open('GET', p); x.responseType = 'arraybuffer'; x.onloadend = () => r([x.status, x.response && x.response.byteLength]); x.send(); });
      const f = await fetch(p);
      res[p] = { xhr: raw, ok: f.ok, status: f.status, bytes: (await f.arrayBuffer()).byteLength };
    }
    return res;
  });
  // 効果音と声は、読んだ物をその場で音にする（decodeAudioData）。どの形式ならできるか
  await step('decode', async () => {
    const res = {};
    const dec = new OfflineAudioContext(1, 1, 48000);
    const probe = document.createElement('audio');
    for (const [p, type] of [['assets/audio/se/click_001.ogg', 'audio/ogg; codecs="vorbis"'], ['assets/audio/se/click_001.m4a', 'audio/mp4; codecs="mp4a.40.2"'], [window.__probeVoice, 'audio/mpeg']]) {
      const buf = await (await fetch(p)).arrayBuffer();
      res[p] = [probe.canPlayType(type), await dec.decodeAudioData(buf).then((b) => b.duration, (e) => `ERR ${e}`)];
    }
    return res;
  });
  // 曲（audio 要素を Web Audio に通す）が無音にならないか。audio/audio.ts の bgm と同じつなぎ方
  await step('bgm', async () => {
    const file = window.__probeBgm;
    const ctx = new AudioContext();
    await Promise.race([ctx.resume(), wait(3000)]);
    const el = new Audio(`./assets/audio/bgm/${file}`);
    const an = ctx.createAnalyser();
    ctx.createMediaElementSource(el).connect(an).connect(ctx.destination);
    await Promise.race([el.play(), wait(4000)]);
    let peak = 0;
    const buf = new Float32Array(an.fftSize);
    for (let i = 0; i < 40; i++) { await wait(100); an.getFloatTimeDomainData(buf); for (const v of buf) peak = Math.max(peak, Math.abs(v)); }
    const r = { file, ctx: ctx.state, ctxTime: ctx.currentTime, elTime: el.currentTime, duration: el.duration, error: el.error && el.error.code, peak };
    el.pause(); await ctx.close();
    return r;
  });
  await step('screen', async () => {
    const cs = getComputedStyle(document.getElementById('safe-probe'));
    return { w: innerWidth, h: innerHeight, dpr: devicePixelRatio, scroll: [scrollX, scrollY], safe: ['top', 'right', 'bottom', 'left'].map((s) => cs.getPropertyValue(`padding-${s}`)), channel: document.body.dataset.channel, native: window.Capacitor.isNativePlatform(), sw: !!(navigator.serviceWorker && navigator.serviceWorker.controller), title: document.querySelector('#ui') && document.querySelector('#ui').innerText.slice(0, 300) };
  });
  // はじめから進める：いちばん手前の、進むボタンを押していく
  const NEXT = /^(つづきから|はじめから|次へ|大会に参加する|決定|この内容で|参加|進む|始める|はい|スキップ|登録)/;
  for (let i = 0; i < 40; i++) {
    await wait(1500);
    const next = [...document.querySelectorAll('#ui button')].filter((x) => !x.disabled && x.offsetParent && NEXT.test(x.textContent.trim()));
    // 2 回目の起動では、前の大会の「つづきから」を押す
    const b = next.find((x) => x.textContent.trim().startsWith('つづきから')) || next.pop();
    if (b) { out.clicks.push(b.textContent.trim().slice(0, 20)); b.click(); } else { out.clicks.push('·'); document.elementFromPoint(innerWidth / 2, innerHeight * 0.85)?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); document.elementFromPoint(innerWidth / 2, innerHeight * 0.85)?.click?.(); }
    await step('last', async () => document.querySelector('#ui').innerText.replace(/\s+/g, ' ').slice(0, 160));
  }
  await step('done', async () => true);
})();
