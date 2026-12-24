/**
 * iOS のアプリの中身を作る（docs/ios.md）。
 *   npm run ios       製品版（App Store・TestFlight に出す物。開発メニューなどは入らない）
 *   npm run ios:dev   開発版（自分の iPhone で試す用。開発メニューあり）
 * ビルド → ios/App/App/public へ写す → 版の番号を ios/App/Version.xcconfig に書く。この後は Xcode で開く。
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const channel = process.argv.includes('--dev') ? 'dev' : 'product';
const run = (cmd) => {
  const r = spawnSync(cmd, { shell: true, stdio: 'inherit', env: { ...process.env, FC_TARGET: 'ios', VITE_CHANNEL: channel } });
  if (r.status !== 0) process.exit(r.status ?? 1);
};

run('npm run build');
run('npx cap sync ios');

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
// 同じ版を何度送っても App Store Connect が受け取れるよう、ビルド番号は日時にする（世界標準時）
const build = new Date().toISOString().replace(/\D/g, '').slice(0, 12);
writeFileSync('ios/App/Version.xcconfig', `MARKETING_VERSION = ${version}\nCURRENT_PROJECT_VERSION = ${build}\n`);
// 提出の前に埋める物が残っていれば知らせる（手順は docs/app_store.md）。組み立ては止めない
if (channel === 'product' && /privacy: ''|support: ''/.test(readFileSync('src/config/storeRelease.ts', 'utf8'))) {
  console.warn('\n注意：src/config/storeRelease.ts の privacy と support が空です。提出の前に URL を入れてください。');
}
console.log(`\n${channel === 'dev' ? '開発版' : '製品版'} v${version}（${build}）を入れました。次：npx cap open ios`);
