import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { readdirSync, rmSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import pkg from './package.json' with { type: 'json' };
import { unshipped } from './scripts/ship/unshipped';

/** 公開データに入れない素材（鳴らない声・使っていない絵）。元のファイルは public/assets/ に残る（scripts/ship/unshipped.ts） */
const SKIP = unshipped();

/**
 * public/assets/ にある画像の一覧を `virtual:asset-list` として公開する。
 * 素材レジストリはこれを見て、正式素材があれば使い、無ければ仮素材で描画する。
 */
function assetList() {
  const root = join(process.cwd(), 'public', 'assets');
  const walk = (dir: string): string[] => {
    let out: string[] = [];
    let names: string[] = [];
    try {
      names = readdirSync(dir);
    } catch {
      return out;
    }
    for (const n of names) {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) out = out.concat(walk(p));
      else if (/\.(png|webp|jpg)$/i.test(n) || /audio[\\/]voice[\\/].*\.mp3$/i.test(p)) {
        const rel = relative(root, p).split('\\').join('/');
        if (!SKIP.has(rel)) out.push(rel);
      }
    }
    return out;
  };
  const id = 'virtual:asset-list';
  return {
    name: 'fc-asset-list',
    resolveId(source: string) {
      return source === id ? '\0' + id : null;
    },
    load(source: string) {
      return source === '\0' + id ? `export default ${JSON.stringify(walk(root))};` : null;
    },
  };
}

// GitHub Pages ではリポジトリ名配下（/FALSE-CROWN/）で配信される。
// iOS のアプリ（FC_TARGET=ios、scripts/ios-build.mjs が付ける）では根元（capacitor://localhost/）から配られる。
// 相対パス './' にすると、CSS の変数に入れた絵（枠・ボタン）の場所が CSS ファイルからの相対になり、全部読めなくなる
const ios = process.env.FC_TARGET === 'ios';
const base = process.env.BASE_PATH ?? (ios ? '/' : '/FALSE-CROWN/');

// ビルドごとの識別子。起動時に version.json と照らし合わせ、端末に古い版が残っていれば入れ替える
const buildId = String(Date.now());
const builtAt = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 16).replace('T', ' ');

function versionFile() {
  return {
    name: 'fc-version-file',
    generateBundle(this: { emitFile: (f: { type: 'asset'; fileName: string; source: string }) => void }) {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: pkg.version, build: buildId, builtAt }) });
    },
  };
}

/**
 * CSS に直に書いた画面の部品の絵にも、版の印を付ける（registry.ts の applyUiAssets と同じ印）。
 * 公開の直後の1回目は Service Worker がまだ無く、端末の読み込みの控え（10分）から前の絵が出ることがある
 * （12-27 本人の実機：窓だけ前の灰色のまま、の疑い）。Service Worker の中では印を無視して、保存した絵を使う
 */
function uiImageVersion() {
  return {
    name: 'fc-ui-image-version',
    enforce: 'pre' as const,
    apply: 'build' as const,
    transform(code: string, id: string) {
      if (!/\.css$/.test(id)) return null;
      return { code: code.replace(/url\((['"]?)(\/assets\/ui\/[^'")?]+\.webp)\1\)/g, `url($1$2?v=${buildId}$1)`), map: null };
    },
  };
}

/** ビルドの最後に、公開データに入れない素材を出力先（dist）から外す。public/assets/ の元のファイルには触らない */
function dropUnshipped() {
  let out = '';
  return {
    name: 'fc-drop-unshipped',
    apply: 'build' as const,
    configResolved(c: { root: string; build: { outDir: string } }) { out = resolve(c.root, c.build.outDir, 'assets'); },
    closeBundle() {
      if (out === resolve('public', 'assets')) throw new Error('出力先が public になっています');
      for (const p of SKIP) rmSync(join(out, p), { force: true });
    },
  };
}

/** iOS のアプリでは、端末の保存先を用意してからゲームを読み込む入口に差し替える */
function iosEntry() {
  return {
    name: 'fc-ios-entry',
    transformIndexHtml: { order: 'pre' as const, handler: (html: string) => html.replace('/src/main.ts', '/src/native/entry.ts') },
  };
}

export default defineConfig({
  base,
  define: {
    __APP_VERSION__: JSON.stringify(`${pkg.version} (${builtAt})`),
    __BUILD_ID__: JSON.stringify(buildId),
    'import.meta.env.VITE_NATIVE': JSON.stringify(ios ? '1' : ''),
  },
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 2000,
    rolldownOptions: { output: { strictExecutionOrder: true } },
  },
  plugins: [
    assetList(),
    versionFile(),
    uiImageVersion(),
    dropUnshipped(),
    ...(ios ? [iosEntry()] : []),
    VitePWA({
      // アプリは素材を全部中に持つので、オフライン用の保存（Service Worker）は作らない
      disable: ios,
      registerType: 'autoUpdate',
      injectRegister: false,
      includeAssets: [],
      manifest: {
        name: 'FALSE CROWN',
        short_name: 'FALSE CROWN',
        description: 'FALSE CROWN（仮タイトル）',
        lang: 'ja',
        display: 'fullscreen',
        orientation: 'landscape',
        background_color: '#050a18',
        theme_color: '#050a18',
        start_url: '.',
        scope: '.',
        // 正式アイコンは加工せず、原寸の 1 枚をそのまま指定する（縮小は端末側の表示に任せる）
        icons: [
          { src: 'assets/ui/logo/app_icon.png', sizes: '1024x1024', type: 'image/png', purpose: 'any' },
          { src: 'assets/ui/logo/app_icon.png', sizes: '1024x1024', type: 'image/png', purpose: 'maskable' },
        ],
      },
      // アイコンは起動した後に要らない。足すと下の一覧と二重になり、Service Worker の用意が失敗する（2026-12-25 まで、これでオフライン用の保存が動いていなかった）
      includeManifestIcons: false,
      workbox: {
        // 開いた時にまとめて保存するのは、最初の画面（タイトル）に要る物だけ（約 23MB、ほとんどはプログラム。scripts/check-offline.cjs で量を見る）。
        // ほかの絵と効果音は、遊んで表示した時に貯める（下の runtimeCaching）。声と BGM は貯めない（オフラインでは鳴らない）
        globPatterns: [
          'index.html', 'assets/*.{js,css}', 'assets/fonts/*.woff2',
          'assets/ui/logo/title_logo.webp', 'assets/ui/background/title.webp', 'assets/ui/panel/{window,dialogue,hud,nameplate}.webp',
          'assets/ui/{button,control,talk}/**/*.webp', 'assets/ui/icons/{map,nb_bell,notebook,piece_gold,settings,timer}.webp',
          'assets/ui/v11/{common,field}/*.webp', 'assets/ui/v11/day12/{alliance_dot_*,companion}.webp',
          'assets/characters/{guard,host_observer,reception_clerk}/*@2x.webp',
        ],
        // 英語の文章（約 7MB）は、英語を選んだ人だけが使う
        globIgnores: ['**/assets/en-*.js'],
        maximumFileSizeToCacheInBytes: 24 * 1024 * 1024,
        // 名前に中身の印が入っているのは、プログラムと CSS だけ。絵は同じ名前で差し替わるので、中身の印を別に持たせる
        dontCacheBustURLsMatching: /^assets\/[^/]+-[\w-]{8}\.(js|css)$/,
        // 版の印（?v=）が付いた絵も、保存した同じ絵で返す
        ignoreURLParametersMatching: [/^v$/, /^utm_/, /^fbclid$/],
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
        // 画面を開く時は、いつもサーバーの新しい版を読む。つながらない時だけ、保存してある版で開く
        navigateFallback: null,
        directoryIndex: null,
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.mode === 'navigate',
            handler: 'NetworkOnly',
            options: { precacheFallback: { fallbackURL: 'index.html' } },
          },
          {
            urlPattern: /\/assets\/en(-[\w-]+\.js|\/.*\.(png|webp))$/,
            handler: 'CacheFirst',
            options: { cacheName: `fc-en-${buildId}`, expiration: { maxEntries: 60 }, fetchOptions: { cache: 'no-cache' } },
          },
          {
            // マップ背景とストーリー背景は容量が大きいので、表示した時にキャッシュする
            urlPattern: /\/assets\/(maps|backgrounds|ui\/background|ui\/games)\/.*\.(png|webp)(\?v=\d+)?$/,
            handler: 'CacheFirst',
            // 保存先の名前に版を含める：同じファイル名で絵が差し替わっても、新しい版では必ず取り直す（古い版の保存は起動時に消す。src/app/update.ts）
            options: { cacheName: `fc-maps-${buildId}`, expiration: { maxEntries: 60 }, fetchOptions: { cache: 'no-cache' } },
          },
          {
            urlPattern: /\/assets\/characters\/.*\.(png|webp)$/,
            handler: 'CacheFirst',
            options: { cacheName: `fc-characters-${buildId}`, expiration: { maxEntries: 200 }, fetchOptions: { cache: 'no-cache' } },
          },
          {
            // 残りの絵・効果音・文字の形。声と BGM は量が多いので貯めない
            urlPattern: /\/assets\/(?!audio\/(voice|bgm)\/).*\.(png|webp|jpg|svg|woff2|m4a|ogg|mp3)(\?v=\d+)?$/,
            handler: 'CacheFirst',
            options: { cacheName: `fc-files-${buildId}`, expiration: { maxEntries: 1500, purgeOnQuotaError: true }, fetchOptions: { cache: 'no-cache' } },
          },
        ],
      },
    }),
  ],
});
