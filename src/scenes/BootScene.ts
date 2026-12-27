import Phaser from 'phaser';
import { assetFile, availableAssets, CHAR_H, CHAR_W } from '../assets/registry';
import { REVIEW_SETS, reviewSet, showReviewBadge } from '../dev/review';

/**
 * 起動シーン。public/assets/ に置かれた正式素材（フィールド用）を読み込む。
 * - マップ背景 `asset:<拡張子なしのパス>` は容量が大きいので、FieldScene が部屋に入る時に読み込む
 * - キャラクター歩行: `char:<フォルダ>`（96×128 の 4×4。行は 下・上・左・右）
 * - キャラクター静止: `stand:<フォルダ>`（96×128 の 4 コマ。下・上・左・右）
 * - 着席（届いた人だけ）: `sit:<フォルダ>`（96×128 の 4 コマ。正面・後ろ・左・右。腰はマスの (48, 90)）、
 *   斜め `sitd:<フォルダ>`（右下・左下・右上・左上）。無い人は FieldScene が立ち絵で仮に描く
 * - 斜めの歩き（届いた人だけ）: `chard:<フォルダ>`（4×4、行は 右下・左下・右上・左上）、斜めの待機 `standd:<フォルダ>`（4 コマ、同じ順）
 * どれも 2 倍の解像度（`<名前>@2x.png`、1 コマ 192×256、基準点も 2 倍）を置けば、そちらを使う。
 * UI 用の画像（立ち絵・顔）は DOM 側が URL で直接参照する。
 */
/** 歩き・待機・着席の絵の種類 → テクスチャの名前の頭（FieldScene が職業別の主人公を後から読む時も使う） */
export const SHEET_KEY: Record<string, string> = { walk: 'char', stand: 'stand', sit: 'sit', sit_diag: 'sitd', walk_diag: 'chard', stand_diag: 'standd' };

export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  preload(): void {
    // Phaser はキャンバスから作った絵ごとに、全部の画素の写し（色を 1 点ずつ読む時の物）を持つ。このゲームでは使わないので、作った直後に手放す
    // （アークの扉・壁・灯りだけで、描いた絵と同じ量の 120MB ほどを余計に使っていた）
    this.textures.on(Phaser.Textures.Events.ADD, (_key: string, tex: Phaser.Textures.Texture) => {
      if (tex instanceof Phaser.Textures.CanvasTexture) Object.assign(tex, { imageData: null, data: null, pixels: null, buffer: null });
    });
    this.load.setBaseURL(import.meta.env.BASE_URL);
    // 2 倍の解像度の絵（<名前>@2x.png、1 コマ 192×256）があれば、そちらを優先して読む。
    // 表示の大きさと基準点（足元・腰）は比率で決めているので、コマの画素数が違っても同じ位置・同じ大きさに出る
    const files = availableAssets();
    // DAY1〜2 UI 納品：同行の印（同行している相手の名札の横に出す）
    // 絵の拡張子は決め打ちしない（PNG を無劣化の WebP に置き換えた物があるため。assetFile が png → webp → jpg の順に探す）
    const companion = assetFile('ui/v11/day12/companion');
    if (companion) this.load.image('d12:companion', `assets/${companion}`);
    // UI 第4便：名札の上の同盟の色の丸（ALLY_COLORS と同じ並び）
    for (let i = 1; i <= 6; i++) {
      const dot = assetFile(`ui/v11/day12/alliance_dot_${i}`);
      if (dot) this.load.image(`d12:alliance_dot_${i}`, `assets/${dot}`);
    }
    // UI 第5便（フィールドの札・印、2026-12-01）：名前の札・扉の名札・出口の札と矢印・調べる印。表示の 2 倍の絵
    for (const f of files) {
      const m = /^ui\/v11\/field\/((?:person_name|door_name|exit_|inspect_marker|conversation_bubble_light|bubble_cream)[a-z_]*)\.(?:png|webp|jpg)$/.exec(f);
      if (m) this.load.image(`fld:${m[1]}`, `assets/${f}`);
    }
    const has2x = new Set(files.map((f) => f.replace(/\.(png|webp|jpg)$/i, '')).filter((p) => p.endsWith('@2x')));
    // 確認用の切り替え（dev/review.ts）：対象の人物は、確認用の素材だけを読む
    const review = reviewSet();
    const swapped = new Set<string>();
    if (review) {
      for (const file of files) {
        const m = new RegExp(`^review/${review}/([^/]+)/(walk|stand|sit|sit_diag|walk_diag|stand_diag)@2x\\.(png|webp|jpg)$`).exec(file);
        if (!m || !REVIEW_SETS[review].ids.includes(m[1])) continue;
        swapped.add(`${m[1]}/${m[2]}`);
        this.load.spritesheet(`${SHEET_KEY[m[2]]}:${m[1]}`, `assets/${file}`, { frameWidth: CHAR_W * 2, frameHeight: CHAR_H * 2 });
      }
      showReviewBadge();
    }
    for (const file of files) {
      const path = file.replace(/\.(png|webp|jpg)$/i, '');
      const m = /^characters\/([^/]+)\/(walk|stand|sit|sit_diag|walk_diag|stand_diag)(@2x)?$/.exec(path);
      if (!m) continue;
      // 参加者と主人公は、大会に出る人の分だけ FieldScene が後から読む（起動を重くせず、出ない人の分のメモリも使わない）
      if (/^(npc|hero)_/.test(m[1])) continue;
      if (swapped.has(`${m[1]}/${m[2]}`)) continue;
      const k = m[3] ? 2 : 1;
      if (k === 1 && has2x.has(`${path}@2x`)) continue;
      this.load.spritesheet(`${SHEET_KEY[m[2]]}:${m[1]}`, `assets/${file}`, { frameWidth: CHAR_W * k, frameHeight: CHAR_H * k });
    }
  }

  create(): void {
    this.scene.start('Field');
  }
}
