import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import pkg from './package.json' with { type: 'json' };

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
      else if (/\.(png|webp|jpg)$/i.test(n) || /audio[\\/]voice[\\/].*\.mp3$/i.test(p)) out.push(relative(root, p).split('\\').join('/'));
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
  },
  plugins: [
    assetList(),
    versionFile(),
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
      workbox: {
        // ゲーム素材（画像・音声・マップ・フォント）もすべてプリキャッシュしてオフライン動作させる
        globPatterns: ['**/*.{js,css,html,png,jpg,webp,svg,json,tmj,tsj,xml,ttf,otf,woff,woff2,mp3,ogg,m4a,wav}'],
        maximumFileSizeToCacheInBytes: 20 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        // 初回読み込みを軽くするため、BGM と表情差分の立ち絵はプリキャッシュせず、使った時にキャッシュする。
        // 職業別の主人公の絵（characters/hero_m_student など 22 人分）も、選んだ職業の分だけを使った時にキャッシュする
        // （BGM はオフライン時は鳴らない。効果音・顔アイコン・歩行素材・通常立ち絵はオフラインでも使える）
        // 英語の文章（約 7MB）と英語の絵も、英語を選んだ人だけが使うので、読み込んだ時に貯める（2026-12-25）
        globIgnores: ['**/version.json', '**/assets/en-*.js', '**/assets/en/**', '**/assets/audio/bgm/**', '**/assets/characters/*/portrait_!(normal).{png,webp}', '**/assets/characters/hero_[mf]_*/**', '**/assets/maps/**', '**/assets/backgrounds/**', '**/assets/props/**', '**/assets/tilesets/**', '**/assets/ui/background/**', '**/assets/ui/games/**'],
        runtimeCaching: [
          {
            urlPattern: /\/assets\/en(-[\w-]+\.js|\/.*\.(png|webp))$/,
            handler: 'CacheFirst',
            options: { cacheName: `fc-en-${buildId}`, expiration: { maxEntries: 60 }, fetchOptions: { cache: 'no-cache' } },
          },
          {
            // マップ背景とストーリー背景は容量が大きいので、表示した時にキャッシュする
            urlPattern: /\/assets\/(maps|backgrounds|ui\/background|ui\/games)\/.*\.(png|webp)$/,
            handler: 'CacheFirst',
            // 保存先の名前に版を含める：同じファイル名で絵が差し替わっても、新しい版では必ず取り直す（古い版の保存は起動時に消す。src/app/update.ts）
            options: { cacheName: `fc-maps-${buildId}`, expiration: { maxEntries: 60 }, fetchOptions: { cache: 'no-cache' } },
          },
          {
            urlPattern: /\/assets\/characters\/.*\.(png|webp)$/,
            handler: 'CacheFirst',
            options: { cacheName: `fc-characters-${buildId}`, expiration: { maxEntries: 200 }, fetchOptions: { cache: 'no-cache' } },
          },
        ],
      },
    }),
  ],
});
