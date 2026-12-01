/**
 * 端末に古い版が残り続けないようにする仕組み。
 * ホーム画面に追加したアプリは、再開してもページを読み込み直さないことがあり、その間は新しい版の確認が行われない。
 * そこで、起動時・画面へ戻った時・表示中は 1 分ごとに、サーバーの version.json（キャッシュしない）を見て、
 * いま動いているビルドと違えば、保存済みの古いファイルを捨てて読み込み直す。セーブデータ（localStorage）は消えない。
 *
 * 2026-12-01 の直し：
 * - 表示した時に保存する画像（マップ・背景・表情の立ち絵など）は、同じファイル名のまま絵が差し替わることがある。
 *   以前はこの保存が版をまたいで残り、新しい版でも古い絵が出続けることがあった（Service Worker の自動更新で
 *   先に読み込み直された時は、古い保存を消す処理が走らなかった）。いまは保存先の名前に版を含め、起動時に
 *   ほかの版の保存を消す（vite.config.ts の runtimeCaching と purgeOldCaches）。
 * - 入れ替えに失敗した時、同じ版への再挑戦を 2 分あけて許す（以前は閉じるまで二度と試さなかった）。
 */
const KEY = 'fc_update_tried';
const RETRY_MS = 120_000;

async function latestBuild(): Promise<string | null> {
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    const j = (await r.json()) as { build?: string };
    return typeof j.build === 'string' ? j.build : null;
  } catch {
    return null; // オフラインなど。いまの版のまま遊べる
  }
}

/** 新しい版が公開されているか（確認できなかった時は null） */
export async function checkLatest(): Promise<'latest' | 'newer' | null> {
  const b = await latestBuild();
  if (!b) return null;
  return b === __BUILD_ID__ ? 'latest' : 'newer';
}

/** 新しい版が公開されているか */
export async function updateAvailable(): Promise<boolean> {
  return (await checkLatest()) === 'newer';
}

/** いまの版以外の「表示した時に保存した画像」を消す（fc- で始まり、版の識別子で終わらない保存先） */
export async function purgeOldCaches(): Promise<void> {
  if (!('caches' in window)) return;
  try {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('fc-') && !k.endsWith(`-${__BUILD_ID__}`)).map((k) => caches.delete(k)));
  } catch { /* 消せなくても遊べる */ }
}

/** 古い Service Worker と表示時に保存した画像を捨てて、新しい版を読み込み直す（セーブデータは消えない） */
export async function reloadToLatest(build: string = String(Date.now())): Promise<void> {
  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }
    // 表示した時に保存した画像（fc-…）だけ捨てる。最初にまとめて保存する分（workbox-precache）はファイルごとに中身の印を持つので、
    // 残しておけば新しい Service Worker が変わったファイルだけ取り直す（全部捨てると毎回 100MB 超を落とし直すことになる）
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith('fc-')).map((k) => caches.delete(k)));
    }
  } catch { /* 消せなくても読み込み直しは試す */ }
  location.replace(`${location.pathname}?v=${build}`);
}

/** 新しい版があれば入れ替えて読み込み直す。同じ版への入れ替えは 2 分あけて試す（失敗しても連続で繰り返さない） */
export async function applyUpdateIfAny(): Promise<boolean> {
  const b = await latestBuild();
  if (!b || b === __BUILD_ID__) return false;
  try {
    const [prev, at] = (sessionStorage.getItem(KEY) ?? '').split('|');
    if (prev === b && Date.now() - Number(at) < RETRY_MS) return false;
    sessionStorage.setItem(KEY, `${b}|${Date.now()}`);
  } catch { /* 記録できなくても続ける */ }
  await reloadToLatest(b);
  return true;
}

/** 確認だけ行う（Service Worker にも更新を確認させる） */
export function pokeServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;
  void navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => undefined);
}
