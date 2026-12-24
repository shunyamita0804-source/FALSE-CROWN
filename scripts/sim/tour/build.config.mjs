// 大会の自動対戦を node で動かす形にまとめる。ゲームのコードは変えず、まとめる時だけ2か所を差し替える
const swap = (file, from, to) => ({ file, from, to });
const SWAPS = [
  // 主人公の手だけ、測定用の席（heroes.ts）に聞く
  swap('src/core/runner.ts', 'let move = engine.ai(engine.view(slot.state, p), ctx);', "const seat = p === 'hero' ? (globalThis as any).__heroSeat : undefined;\n  let move = seat ? seat.play(state, slot, engine, ctx, rng) : engine.ai(engine.view(slot.state, p), ctx);\n  if (seat && move === null) return;"),
  // 決勝の盤上戦：NPC の読みを、画面で遊ぶ時と同じ量にする
  swap('src/matches/fin_mon_ai.ts', 'v.live ?', 'true ?'),
];
const used = new Set();
export default {
  root: new URL('../../..', import.meta.url).pathname, logLevel: 'error', publicDir: false,
  define: { __APP_VERSION__: '"sim"', __BUILD_ID__: '"0"', 'import.meta.env.VITE_NATIVE': '""' },
  plugins: [
    { name: 'asset-list', resolveId: (s) => (s === 'virtual:asset-list' ? '\0assets' : null), load: (s) => (s === '\0assets' ? 'export default []' : null) },
    {
      name: 'swap', enforce: 'pre',
      transform(code, id) {
        const hit = SWAPS.filter((x) => id.endsWith(x.file));
        for (const x of hit) { if (!code.includes(x.from)) throw Error(`${x.file} の形が変わったので、差し替えを直してください：${x.from}`); code = code.replaceAll(x.from, x.to); used.add(x.file); }
        return hit.length ? code : null;
      },
      buildEnd(e) { if (!e && used.size !== SWAPS.length) throw Error('差し替える所が見つかりません'); },
    },
  ],
  build: { ssr: new URL('./tour.ts', import.meta.url).pathname, outDir: process.env.TOUR_DIST, emptyOutDir: true, target: 'node20', minify: false, rollupOptions: { output: { codeSplitting: false } } },
  ssr: { noExternal: true },
};
