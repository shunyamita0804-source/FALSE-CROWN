/**
 * UI で使う人物画像（顔・立ち絵）。正式素材があればそれを、無ければ仮素材を返す。
 */
import { assetUrl, charFolder, CONDITION_EXPRESSIONS, isHeroJobFolder, emblemOf, EXPRESSIONS, FX_ASSETS, iconUrl, type FxName, type GameArt } from '../assets/registry';
import { drawEmblem, drawFace, drawPortrait } from '../assets/placeholders';
import { HERO_PALETTES, NPC_BY_ID, type NpcId } from '../data/characters';
import { hashString } from '../core/rng';
import portraitsJson from '../data/portraits.json';
import { faceIconBox, FACE_ICON_SIZE as ICON, headCropBox, PORTRAIT_H as PH, PORTRAIT_W as PW } from '../data/headfit';
import { button, h } from './dom';
import { isLoaded, loadImage } from './loading';
import { setBedroomHero } from '../world/furniture';

const cache = new Map<string, string>();
/** イベント用の表情と夜の部屋着（届いた人だけ絵がある。無い人は portraitUrl が通常絵にする） */
export const EVENT_EXPRESSIONS = ['cry', 'pale', 'laugh', 'blush', 'resolve', 'tired', 'night', 'night_smile'] as const;
/**
 * 人ごとの特殊な表情（2026-12-09 本人：使い回せて、専用の場面で出す顔。portrait_sp_<名前>、昼の服の絵）。
 * ココ shy（真っ赤な照れ）・crysmile（泣き笑い）／ロザリー sweet（甘い微笑み）・flustered（余裕が崩れる動揺）／
 * セリーヌ devil（小悪魔のドS顔）・dreamy（本気のうっとり）／ランス smitten（デレデレ）・serious（茶化さない真顔）。
 * 部屋着の時間は昼の服の絵を出さず、部屋着の近い顔（nightExprFor）にする
 */
export const SPECIAL_EXPRESSIONS = [
  'sp_shy', 'sp_crysmile', 'sp_sweet', 'sp_flustered', 'sp_devil', 'sp_dreamy', 'sp_smitten', 'sp_serious',
  // 2026-12-10 納品：ユリア softsmile（心を許した笑顔）・sharp（見抜く目）／アレン sparkle（憧れの番組の中にいる興奮）・hurt（信じた相手に裏切られた顔）／
  // セリーヌ beckon（手招き、手玉に取る時）／リチャード gentle（威圧を解いた顔）・flustered／クロエ shy（見抜かれて真っ赤）・tender（素の微笑み）／フェリックス charm（色気のある流し目）・honest（ブラフを捨てた顔）／マイク shy（女性に近づかれて固まる）・puppy（うれしさが隠せない）
  'sp_softsmile', 'sp_sharp', 'sp_sparkle', 'sp_hurt', 'sp_beckon', 'sp_gentle', 'sp_tender', 'sp_charm', 'sp_honest', 'sp_puppy',
  // 2026-12-17 納品：ワットの裏の顔 fawn（男へのへこへこ愛想笑い）・rage（部屋で暴れて叫ぶ）・sneer（見下した笑い）・dere（ココにうっとり）・fear（いじめを思い出して怯える）。
  // 裏のニヤつき（眼鏡が白く光る）は smirk、目をつぶってぬぐう泣きは cry をそのまま差し替えた
  'sp_fawn', 'sp_rage', 'sp_sneer', 'sp_dere', 'sp_fear',
  // 2026-12-18 納品：モニカの裏の顔 dark（目が据わる）・cling（泣いてすがる）。ぶちぎれはワットと同じ名前の sp_rage
  'sp_dark', 'sp_cling',
] as const;
/**
 * 出来事専用の立ち絵（portrait_ev_<名前>、昼の服で持ち物つき。2026-12-10 納品）。ユリア coffee（缶コーヒーで壁にもたれる）／
 * セリーヌ medal（メダルをねだる、可愛こぶる）・medal_trap（メダルを手に、罠にはめた顔）／アレン notebook（作戦ノート）／
 * ランス scissors（はさみとくし）／マレーネ plate（取り分けた皿）。無い人は通常絵
 */
export const EVENT_PORTRAITS = ['ev_coffee', 'ev_medal', 'ev_medal_trap', 'ev_notebook', 'ev_scissors', 'ev_plate'] as const;
/**
 * その人に絵の無い表情の代わり（左から順に探す。どれも無ければ通常絵）。イベント用の表情・特殊な表情は届いた人にだけあるので、
 * 泣きの場面で通常の顔が出ないよう、近い顔に落とす（2026-12-02 の決め：cry→sad、laugh→smile、pale→surprise、tired→wary、resolve→normal、blush→smile）
 */
export const EXPR_FALLBACK: Readonly<Record<string, readonly string[]>> = {
  cry: ['sad'], pale: ['surprise'], laugh: ['smile'], blush: ['smile'], resolve: ['normal'], tired: ['wary', 'sad'],
  // 夜の笑顔が無い時は昼の服に戻さず、夜の部屋着の絵のまま（12-17）
  night_smile: ['night'],
  sp_shy: ['blush', 'smile'], sp_crysmile: ['cry', 'smile'], sp_sweet: ['smile'], sp_flustered: ['blush', 'surprise'],
  sp_devil: ['smirk'], sp_dreamy: ['smile'], sp_smitten: ['smile'], sp_serious: ['resolve', 'normal'],
  sp_softsmile: ['smile'], sp_sharp: ['wary', 'think'], sp_sparkle: ['laugh', 'smile'], sp_hurt: ['sad'], sp_beckon: ['sp_devil', 'smirk'],
  sp_gentle: ['smile'], sp_tender: ['smile'], sp_charm: ['smirk', 'smile'], sp_honest: ['resolve', 'normal'], sp_puppy: ['laugh', 'smile'],
  sp_fawn: ['smile'], sp_rage: ['anger'], sp_sneer: ['smirk'], sp_dere: ['blush', 'smile'],
  // 怯え（ワットだけの絵）が無い人は驚き。青ざめは本当に危ない時だけ（2026-12-18 本人）なので、ここからは落とさない
  sp_fear: ['surprise'],
  // モニカの裏の顔（2026-12-18 納品）：sp_dark＝笑顔が消えた真顔で目のハイライトが消える、sp_cling＝泣いて縋る。絵の無い人の代わり
  sp_dark: ['wary', 'smirk'], sp_cling: ['cry', 'sad'],
  ev_medal_trap: ['sp_devil', 'smirk'], ev_medal: ['smile'],
  // スタジオの出演者（番組の外の人）の表情
  swoon: ['laugh', 'smile'], cringe: ['tired', 'wary'],
};

/** DAY1〜2 UI 納品（2026-11-30）の部品。public/assets/ui/v11/day12/<名前>.png。文字は入っていない（文言はゲーム側で重ねる） */
export function day12Url(name: string): string | null {
  return assetUrl(`ui/v11/day12/${name}`);
}
/** UI 第7便（2026-12-01）クラウン・ハイストの盤面と演出の部品。public/assets/ui/v11/heist/<名前>.png */
export function heistUrl(name: string): string | null {
  return assetUrl(`ui/v11/heist/${name}`);
}
/** 部品の画像（無ければ null：仮表示のまま進める） */
export function day12(name: string, cls = '', alt = ''): HTMLElement | null {
  const src = day12Url(name);
  return src ? h('img', { class: cls, src, alt, draggable: 'false' }) : null;
}

/** UI 第5便（フィールドと会話コマンド、2026-12-01）の部品。public/assets/ui/v11/field/<名前>.png。文字は入っていない */
export function fieldArt(name: string, cls = ''): HTMLElement | null {
  const src = assetUrl(`ui/v11/field/${name}`);
  if (!src) return null;
  return h('img', { src, class: cls, alt: '', draggable: 'false' });
}

/**
 * 数を増やす・減らすボタン（UI 第4便 stepper_minus / stepper_plus。押した・使えない絵は CSS の :active / :disabled で替える）。
 * 素材が無ければ文字の「−」「＋」のボタン。
 */
export function stepButton(dir: 'minus' | 'plus', onclick: () => void, opts: { disabled?: boolean; cls?: string } = {}): HTMLButtonElement {
  const has = !!day12Url(`stepper_${dir}_normal`);
  const b = button(dir === 'minus' ? '−' : '＋', onclick, { small: true, disabled: opts.disabled, cls: `${has ? `stp stp-${dir}` : ''}${opts.cls ? ' ' + opts.cls : ''}`.trim() || undefined });
  b.setAttribute('aria-label', dir === 'minus' ? '−' : '＋');
  return b;
}

/** 立ち絵の描き方（data/portraits.json）。bust は胸から上の新しい絵 */
interface FaceBox { x: number; y: number; size: number; w: number; h: number }
interface PortraitStyle { style?: 'bust'; normal?: string; exprs?: string[]; face?: FaceBox }
const STYLES = (portraitsJson as unknown as { characters: Record<string, PortraitStyle> }).characters;
/** 職業別の主人公（hero_m_student など）は、portraits.json に無ければ今の主人公（hero_m・hero_f）と同じ描き方 */
const styleOf = (id: string): PortraitStyle | undefined => {
  const f = charFolder(id === 'host' ? 'host_observer' : id, heroGender);
  return STYLES[f] ?? (isHeroJobFolder(f) ? STYLES[f.slice(0, 6)] : undefined);
};
/** 胸から上の新しい絵の人か */
export const isBustArt = (id: string): boolean => styleOf(id)?.style === 'bust';
let heroGender: 'm' | 'f' = 'm';
export const heroGenderOf = (): 'm' | 'f' => heroGender;

export function setHeroGender(g: 'm' | 'f'): void {
  heroGender = g;
  // 主人公の個室の私物（男女で別）も合わせる
  setBedroomHero(g);
}

function palette(id: string) {
  if (id === 'hero' || id === 'hero_m' || id === 'hero_f') return { pal: HERO_PALETTES[id === 'hero_f' ? 'f' : id === 'hero_m' ? 'm' : heroGender], gender: id === 'hero_f' ? 'f' as const : id === 'hero_m' ? 'm' as const : heroGender };
  if (id === 'host_observer' || id === 'host') return { pal: { hair: '#0a0a10', skin: '#f4f4f4', coat: '#0c0c12', accent: '#f4f4f4', pants: '#0a0a10' }, gender: 'm' as const };
  const def = NPC_BY_ID[id as NpcId];
  if (!def) return { pal: { hair: '#444', skin: '#ddd', coat: '#333', accent: '#888', pants: '#222' }, gender: 'm' as const };
  return { pal: def.palette, gender: def.gender };
}

export function faceUrl(id: string): string {
  const folder = charFolder(id === 'host' ? 'host_observer' : id, heroGender);
  const key = `face:${folder}`;
  let url = cache.get(key);
  if (!url) {
    // 新しい絵の人は、旧デザインの face.png を使わず、立ち絵を表示に使い、portraits.json の face の箱で顔だけを丸く拡大して見せる（faceCropCss）
    if (isBustArt(id)) url = portraitUrl(id, 'normal');
    url ??= assetUrl(`characters/${folder}/face`) ?? (() => {
      const { pal, gender } = palette(id);
      return drawFace(pal, gender, 128, hashString(id)).toDataURL();
    })();
    cache.set(key, url);
  }
  return url;
}


// ---------------- 個室の夜の部屋着（夜のギャップ、2026-12-05 本人） ----------------
// 消灯後の生活棟の人は、昼とのギャップを見せる部屋着の立ち絵で出す（女性はすっぴん、男性は髪のセットなし）。
// 絵は characters/<人>/portrait_night_<a-d>[_smile|_sad]。1 人 2〜4 パターンあり、日ごとに替わる。
// 届いていない人（絵が無い人）は昼の立ち絵のまま。
export const NIGHT_PATTERNS = ['a', 'b', 'c', 'd'] as const;
/** 今その人を部屋着で出すなら何日目の夜か（出さないなら null）。app/game.ts が状態を見て決める */
let nightWearDay: (id: string) => number | null = () => null;
export function setNightWearResolver(f: (id: string) => number | null): void {
  nightWearDay = f;
}
/**
 * 困りごとの間の顔（眼鏡が無い・寝不足・腰を痛めている。CONDITION_EXPRESSIONS）。app/game.ts が状態を見て決める（2026-12-21）。
 * 「眼鏡が無くてね」と言いながら眼鏡の絵で出ていたので、その人に絵がある時は、ふだんの表情をこの顔に替える
 */
let conditionFace: (id: string) => string | null = () => null;
export function setConditionFaceResolver(f: (id: string) => string | null): void {
  conditionFace = f;
}
/** 困りごとの顔に替える、ふだんの表情（驚き・泣きなどの出来事の顔はそのまま）。眼鏡が無いのは見た目の事実なので笑顔も替える。あくび・腰はふだんの顔だけ */
const COND_BASE: Record<string, ReadonlySet<string>> = {
  noglasses: new Set(['normal', 'smile', 'sad', 'think', 'wary', 'smirk', 'anger']),
  sleepy: new Set(['normal', 'sad', 'think']),
  back: new Set(['normal', 'sad', 'think']),
};
/**
 * 日替わりには入れず、専用のイベントの時だけ出すパターン（2026-12-05 本人：ココとロザリーは A〜D の 4 パターンを場面ごとに出し、
 * 少し露出多めの 1 枚はそういう系のイベント用にとっておく）。ロザリーの d（肩の出たバスタオル）とココの d（サテンのキャミソールのワンピース）
 */
export const NIGHT_RESERVED: Readonly<Record<string, readonly string[]>> = { npc_03_kurose: ['d'], npc_11_kisaragi: ['c', 'd'], npc_16_yulia: ['d'], npc_19_celine: ['d'] };
/**
 * 自分の個室にいる時だけ着る服（2026-12-09 本人：ロザリーの部屋着は A バスローブ・B シャンパンのパジャマ・C 白いシルクのナイトドレス・
 * D バスタオルの順。C と D は個室だけで歩く絵は使わない。D は恋人になった後の場面だけ）。主人公がその人の個室にいて、本人も個室にいる夜は
 * アップの絵をこの服にする
 */
export const NIGHT_ROOM_ONLY: Readonly<Record<string, string>> = { npc_11_kisaragi: 'c' };
/**
 * 恋人の特別な一着（d、2026-12-21 本人「恋人になったときの服装」）。恋人になれる 13 人にある。日替わりには入れず（NIGHT_RESERVED と同じ扱い）、
 * 恋人の部屋の場面（主人公が恋人の個室を夜に訪ねた時。app/nightCircle.ts の nightVisitScene が場面の始めと終わりで付け外す）の間だけ着る。
 * アップの絵（portrait_night_d[_smile|_sad]）と、フィールドの立つ・座る小さい絵（night_d/、歩く絵は無い）。絵の無い人は今夜の服（a〜c）のまま
 */
export const SPECIAL_WEAR = 'd';
const specialWear = new Set<string>();
export function setSpecialWear(id: string, on: boolean): void {
  if (on) specialWear.add(id);
  else specialWear.delete(id);
}
/** 今その人に特別な一着を着せるなら 'd'（場面の外・アップの絵が無い人は null） */
export function specialWearOf(id: string): string | null {
  if (!specialWear.has(id)) return null;
  return assetUrl(`characters/${charFolder(id, heroGender)}/portrait_night_${SPECIAL_WEAR}`) ? SPECIAL_WEAR : null;
}
/** 日替わりに入れない服か（特別な一着と、NIGHT_RESERVED の人ごとの物） */
export const nightReserved = (folder: string, p: string): boolean => p === SPECIAL_WEAR || (NIGHT_RESERVED[folder] ?? []).includes(p);
let inOwnRoom: (id: string) => boolean = () => false;
export function setInOwnRoomResolver(f: (id: string) => boolean): void {
  inOwnRoom = f;
}
/** その人に届いている部屋着のパターン（通常の絵があるもの。イベント用にとっておくものは除く） */
export function nightPatterns(id: string): string[] {
  const folder = charFolder(id, heroGender);
  return NIGHT_PATTERNS.filter((p) => !nightReserved(folder, p) && !!assetUrl(`characters/${folder}/portrait_night_${p}`));
}
/** その日の夜のパターン。日ごとにランダムで、前の夜と同じ服は続けない（2026-12-05 本人「日によってランダムに」）。
 *  日と人で決まるので、セーブし直しても同じ夜は同じ服 */
export function nightPatternOf(id: string, day: number): string | null {
  const ps = nightPatterns(id);
  if (!ps.length) return null;
  let prev: string | null = null;
  for (let d = 1; d <= Math.max(1, day); d++) {
    const cand: string[] = ps.length > 1 && prev ? ps.filter((p) => p !== prev) : ps;
    prev = cand[hashString(`${id}:night:${d}`) % cand.length];
  }
  return prev;
}
/** 今その人が部屋着なら、その夜の服のパターン（a〜c）。部屋着でない時・絵が無い時は null。
 *  フィールドの歩く小さい絵（characters/<人>/night_<p>/）も、立ち絵と同じこのパターンを使う */
export function nightWearPattern(id: string): string | null {
  const nd = nightWearDay(id);
  if (nd === null) return null;
  // 恋人の特別な一着：小さい絵（night_d/）がある人だけ。無い人の小さい絵は今夜の服のまま（アップの絵だけ d）
  const sp = specialWearOf(id);
  if (sp && assetUrl(`characters/${charFolder(id, heroGender)}/night_${sp}/stand@2x`)) return sp;
  // 個室だけの服（ロザリーの C）：主人公と二人で本人の個室にいる時は、歩く絵もその服に（アップの絵とそろえる）
  const folder = charFolder(id, heroGender);
  const room = NIGHT_ROOM_ONLY[folder];
  if (room && inOwnRoom(id) && assetUrl(`characters/${folder}/portrait_night_${room}`)) return room;
  return nightPatternOf(id, nd);
}
/**
 * 部屋着のふだんの絵が笑っている人。怒る・驚く・警戒などの台詞が笑顔で出ないよう、この人たちは悲しい顔へ寄せる（2026-12-27）
 */
const NIGHT_SMILY: ReadonlySet<string> = new Set(['npc_03_kurose', 'npc_07_tachibana', 'npc_24_watt', 'npc_26_monica']);
const NOT_SMILING: ReadonlySet<string> = new Set(['anger', 'surprise', 'wary', 'resolve', 'sp_dark', 'sp_rage', 'sp_flustered']);
/**
 * 通常・笑顔・悲しい顔のほかに描いた、部屋着の表情（2026-12-27 納品。portrait_night_<服>_<表情>）。絵がある服だけで使う。
 * ココ cry（a〜c）・sp_crysmile（d）／ワット・モニカ cry・sp_rage（a・b）／レックス anger（a・b）
 */
export const NIGHT_EXTRA = ['cry', 'anger', 'sp_rage', 'sp_crysmile'] as const;
/** 描いた表情がそのまま使えない時に、代わりに見る描いた表情（すがって泣く→泣く） */
const NIGHT_EXTRA_ALT: Readonly<Record<string, string>> = { sp_cling: 'cry' };
/** 昼の表情を部屋着の絵の表情に寄せる（描いた表情が無い時。通常・笑顔・悲しい顔のうち近い顔） */
export function nightExprFor(expr: string, folder = ''): '' | '_smile' | '_sad' {
  if (NIGHT_SMILY.has(folder) && NOT_SMILING.has(expr)) return '_sad';
  if (['smile', 'smirk', 'laugh', 'blush', 'night_smile', 'sp_shy', 'sp_crysmile', 'sp_sweet', 'sp_devil', 'sp_dreamy', 'sp_smitten',
    'sp_softsmile', 'sp_sparkle', 'sp_beckon', 'sp_gentle', 'sp_tender', 'sp_charm', 'sp_puppy', 'sp_fawn', 'sp_sneer', 'sp_dere', 'ev_coffee', 'ev_medal', 'ev_medal_trap', 'ev_notebook', 'ev_scissors', 'ev_plate'].includes(expr)) return '_smile';
  if (['sad', 'cry', 'pale', 'tired', 'sp_hurt', 'sp_fear', 'sp_cling'].includes(expr)) return '_sad';
  return '';
}
/** その服に、この表情の絵が描いてあるか（NIGHT_EXTRA）。あればその表情名 */
function nightExtra(folder: string, p: string, expr: string): string | null {
  return [expr, NIGHT_EXTRA_ALT[expr]].find((e) => !!e && (NIGHT_EXTRA as readonly string[]).includes(e) && !!assetUrl(`characters/${folder}/portrait_night_${p}_${e}`)) ?? null;
}
/** 今の部屋着に、この表情の絵がそのままあるか（app/washReact.ts が、困った顔へ寄せる前に見る） */
export function nightHasExpr(id: string, expr: string): boolean {
  const p = nightWearPattern(id);
  return !!p && nightExtra(charFolder(id, heroGender), p, expr) !== null;
}
/** 部屋着で出す時の表情名（portrait_<これ>）。部屋着で出さない時・絵が無い時は null */
export function nightWearExpr(id: string, expr: string, day: number): string | null {
  const folder = charFolder(id, heroGender);
  const room = NIGHT_ROOM_ONLY[folder];
  const p = specialWearOf(id) ?? (room && inOwnRoom(id) && assetUrl(`characters/${folder}/portrait_night_${room}`) ? room : nightPatternOf(id, day));
  if (!p) return null;
  const own = nightExtra(folder, p, expr);
  if (own) return `night_${p}_${own}`;
  const want = `night_${p}${nightExprFor(expr, folder)}`;
  return assetUrl(`characters/${folder}/portrait_${want}`) ? want : `night_${p}`;
}

/** 部屋着を見た印（図鑑の wear:<人>:<服>）。art.ts は app/ を読まないので、app/game.ts がつなぐ（2026-12-06 本人「部屋着も見た後でないと見られないように」） */
let wearSeen: (id: string, p: string) => void = () => {};
export function bindWearSeen(f: (id: string, p: string) => void): void {
  wearSeen = f;
}
export const markWearSeen = (id: string, p: string): void => wearSeen(id, p);

export function portraitUrl(id: string, expr = 'normal'): string {
  // 消灯後の生活棟の NPC は部屋着の絵（主人公は台詞ごとに night を指定しているので対象外）
  if (id.startsWith('npc_')) {
    const day = nightWearDay(id);
    const nw = day === null ? null : nightWearExpr(id, expr, day);
    if (nw) { expr = nw; wearSeen(id, nw.slice(6, 7)); }
    // 困りごとの間の顔（その人に絵がある時だけ）
    const cf = nw ? null : conditionFace(id);
    if (cf && COND_BASE[cf]?.has(expr) && assetUrl(`characters/${charFolder(id, heroGender)}/portrait_${cf}`)) expr = cf;
  }
  // 通常絵の代用（透過の通常絵が届くまで、決めた表情を通常として使う）
  if (expr === 'normal' && styleOf(id)?.normal) expr = styleOf(id)!.normal!;
  // 新しい絵の表情がまだ揃っていない人は、届いていない表情を通常絵で出す（旧デザインの表情と混ざらないように）
  const ex = styleOf(id)?.exprs;
  if (ex && !ex.includes(expr)) expr = styleOf(id)?.normal ?? 'normal';
  const folder = charFolder(id === 'host' ? 'host_observer' : id, heroGender);
  // 絵の無い表情は近い顔へ（EXPR_FALLBACK）
  if (!assetUrl(`characters/${folder}/portrait_${expr}`)) {
    const alt = (EXPR_FALLBACK[expr] ?? []).flatMap((e) => [e, ...(EXPR_FALLBACK[e] ?? [])]).find((e) => !!assetUrl(`characters/${folder}/portrait_${e}`));
    if (alt) expr = alt;
  }
  const key = `portrait:${folder}:${expr}`;
  let url = cache.get(key);
  if (!url) {
    url = assetUrl(`characters/${folder}/portrait_${expr}`) ?? assetUrl(`characters/${folder}/portrait_normal`) ?? (() => {
      const { pal, gender } = palette(id);
      return drawPortrait(pal, gender, expr, 420, hashString(id)).toDataURL();
    })();
    cache.set(key, url);
  }
  return url;
}

/** 図鑑で見せる服と表情（2026-12-06 本人「表情のコマンドと、部屋着 A〜D のコマンド」）。
 *  day はいつもの服（届いている表情だけ、同じ絵になる表情は 1 つにまとめる）、a〜d は部屋着（通常・笑顔・悲しい顔と、描き足した表情のうち届いている物）。
 *  部屋着は夜のフィールドの決まり（今が夜か）に関係なく、その服の絵を直接出す。reserved は日替わりに入れない専用イベントの服 */
export interface ZukanLook { wear: 'day' | (typeof NIGHT_PATTERNS)[number]; reserved: boolean; exprs: { expr: string; url: string }[] }
export function zukanLooks(id: string): ZukanLook[] {
  const folder = charFolder(id, heroGender);
  const st = styleOf(id);
  const day: { expr: string; url: string }[] = [];
  for (const e of ['normal', 'smile', 'smirk', 'think', 'surprise', 'wary', 'sad', 'anger']) {
    if (st?.exprs && e !== 'normal' && !st.exprs.includes(e)) continue;
    const name = e === 'normal' && st?.normal ? st.normal : e;
    const url = assetUrl(`characters/${folder}/portrait_${name}`);
    if (url && !day.some((x) => x.url === url)) day.push({ expr: e, url });
  }
  if (!day.length) day.push({ expr: 'normal', url: portraitUrl(id, 'normal') });
  const out: ZukanLook[] = [{ wear: 'day', reserved: false, exprs: day }];
  for (const p of NIGHT_PATTERNS) {
    const exprs = ([['normal', ''], ['smile', '_smile'], ['sad', '_sad'], ...NIGHT_EXTRA.map((e) => [e, `_${e}`] as const)] as const)
      .map(([expr, suf]) => ({ expr, url: assetUrl(`characters/${folder}/portrait_night_${p}${suf}`) }))
      .filter((x): x is { expr: typeof x.expr; url: string } => !!x.url);
    if (exprs.length) out.push({ wear: p, reserved: nightReserved(folder, p), exprs });
  }
  return out;
}

/** 元の絵の中の正方形（中心 x, y、一辺 size）を、枠いっぱいに出す背景の指定 */
export function faceCropCss(b: FaceBox): string {
  const pct = (c: number, full: number) => (full === b.size ? 50 : ((c - b.size / 2) / (full - b.size)) * 100);
  const r = (n: number) => Math.round(n * 100) / 100;
  return `background-size:${r((b.w / b.size) * 100)}% auto;background-position:${r(pct(b.x, b.w))}% ${r(pct(b.y, b.h))}%`;
}

/** 丸い顔アイコン専用の絵（characters/<人>/face_icon、512 角・背景つき。納品 v1 2026-11-30）。届いている人はこれを丸く出す。
 *  絵ごとに頭の大きさと位置が違うので、faceIconBox の範囲だけを見せて全員そろえる */
function faceIconUrl(id: string): string | null {
  return assetUrl(`characters/${charFolder(id === 'host' ? 'host_observer' : id, heroGender)}/face_icon`);
}

/** 寝顔（ラスト・サバイバルの布団。頭と髪だけ・目を閉じた絵、512 四方であごが下から 0.12）。無い人（主人公など）は null */
export function sleepFaceUrl(id: string): string | null {
  return assetUrl(`characters/${charFolder(id === 'host' ? 'host_observer' : id, heroGender)}/face_sleep`);
}

// ---------------- 顔の大きさと位置をそろえる（D-3298） ----------------
// 頭の大きさは人で違うので、枠に出す範囲を data/headfit.ts の表（頭の倍率・目の高さ・頭の中心）から決める。
const pct2 = (n: number) => Math.round(n * 100) / 100;
function faceIconCss(id: string, url: string): string {
  const { x, y, size } = faceIconBox(charFolder(id === 'host' ? 'host_observer' : id, heroGender));
  const at = (v: number) => (ICON - size < 1 ? 50 : pct2((v / (ICON - size)) * 100));
  return `background-image:url("${url}");background-repeat:no-repeat;background-size:${pct2((ICON / size) * 100)}% auto;background-position:${at(x)}% ${at(y)}%`;
}
/** アップ絵から、頭の大きさをそろえて切り抜いて見せる背景の指定。aspect は枠の 縦÷横。
 *  背景の指定なので、枠の大きさを CSS で変えても（縦横の比が同じなら）同じ切り抜きになる */
export function headCropCss(id: string, expr = 'normal', aspect = 1): string {
  const { x, y, w, h: hh } = headCropBox(charFolder(id, heroGender), aspect);
  return `background-image:url("${portraitUrl(id, expr)}");background-repeat:no-repeat;background-size:${pct2((PW / w) * 100)}% auto;background-position:${PW - w < 1 ? 50 : pct2((x / (PW - w)) * 100)}% ${pct2((y / (PH - hh)) * 100)}%`;
}
/** 透明な 1px の絵。<img> の大きさ・枠・丸みの CSS をそのまま使い、中身は背景で切り抜いて見せる */
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
/** 小さい枠に出す、頭の大きさをそろえたアップ絵（表情つき）。<img src=portraitUrl()> を枠で切ると、人によって顔の大きさが変わる */
export const headCrop = (id: string, expr = 'normal', aspect = 1, cls = ''): HTMLImageElement =>
  h('img', { class: cls, src: BLANK, alt: '', draggable: false, style: headCropCss(id, expr, aspect) }) as HTMLImageElement;
/** headCrop の表情を替える。絵が読めてから替えるので、替わる時に消えない */
export function setHeadCrop(el: HTMLImageElement, id: string, expr: string, aspect = 1): void {
  const url = portraitUrl(id, expr), css = headCropCss(id, expr, aspect);
  el.dataset.want = url;
  void loadImage(url).then(() => { if (el.dataset.want === url) el.style.cssText = css; });
}
/** face() と同じ顔を <img> で出す（枠の CSS が img に書いてある画面用） */
export function faceImg(id: string, cls = '', alt = ''): HTMLImageElement {
  const icon = faceIconUrl(id), box = styleOf(id)?.face;
  const css = icon ? faceIconCss(id, icon) : box ? `background-image:url("${faceUrl(id)}");background-repeat:no-repeat;${faceCropCss(box)}` : '';
  return h('img', { class: cls, src: css ? BLANK : faceUrl(id), alt, draggable: false, ...(css ? { style: css } : {}) }) as HTMLImageElement;
}

/** キャンバスに丸い顔を描く元の絵と、その中の正方形（左上・一辺、元の画素）。顔アイコンの絵は顔だけを大きく（小さい丸で背景や肩が目立たないように） */
export function faceSource(id: string): { url: string; box: ((w: number, h: number) => { x: number; y: number; size: number }) } {
  const icon = faceIconUrl(id);
  if (icon) return { url: icon, box: (w) => { const k = w / ICON, b = faceIconBox(charFolder(id === 'host' ? 'host_observer' : id, heroGender)), size = b.size * 0.62; return { x: (b.x + (b.size - size) / 2) * k, y: (b.y + (b.size - size) * 0.45) * k, size: size * k }; } };
  const b = styleOf(id)?.face;
  if (b) return { url: faceUrl(id), box: () => ({ x: b.x - b.size / 2, y: b.y - b.size / 2, size: b.size }) };
  return { url: faceUrl(id), box: (w, h) => { const size = Math.min(w, h); return { x: (w - size) / 2, y: 0, size }; } };
}

export function face(id: string, cls = ''): HTMLElement {
  const icon = faceIconUrl(id);
  if (icon) return h('span', { class: `face face-icon ${cls}`, style: faceIconCss(id, icon), role: 'img' });
  // 専用の絵が無い人で、切り抜きの決まっている人は、顔の部分を丸い枠いっぱいに拡大して見せる（画像は加工しない。枠の大きさに関係なく同じ切り抜き）
  const box = styleOf(id)?.face;
  if (box) return h('span', { class: `face face-crop ${cls}`, style: `background-image:url("${faceUrl(id)}");${faceCropCss(box)}`, role: 'img' });
  return h('img', { class: `face ${cls}`, src: faceUrl(id), alt: '', draggable: false });
}

export function emblemUrl(): string {
  let url = cache.get('emblem');
  if (!url) {
    url = assetUrl('ui/logo/emblem') ?? assetUrl('ui/logo/app_icon') ?? drawEmblem(512).toDataURL();
    cache.set('emblem', url);
  }
  return url;
}

export function bgUrl(name: string): string | null {
  return assetUrl(`backgrounds/${name}`) ?? assetUrl(`ui/background/${name}`);
}

/** タイトルロゴ（正式素材が無ければ null を返し、呼び出し側で文字のロゴを出す） */
export function logoUrl(): string | null {
  return assetUrl('ui/logo/title_logo');
}

/** 正式アイコン。素材が無い名前は null（呼び出し側は文字だけで表示する） */
export function icon(name: string, cls = ''): HTMLImageElement | null {
  const url = iconUrl(name);
  return url ? h('img', { class: `ic ${cls}`, src: url, alt: '', draggable: false }) : null;
}

/** 競技の紋章（素材が無い競技は null） */
export function emblem(matchId: string, cls = ''): HTMLImageElement | null {
  const url = emblemOf(matchId);
  return url ? h('img', { class: `emblem ${cls}`, src: url, alt: '', draggable: false }) : null;
}

/** 順位の印。1〜3 位は正式の救いの鍵（数字はプログラムで重ねる）、4 位以下は数字だけ */
export function rankMark(i: number): HTMLElement {
  const url = i < 3 ? assetUrl(`ui/v11/common/rank_${i + 1}`) : null;
  return url
    ? h('span', { class: `rank-medal r${i + 1}`, style: `background-image:url("${url}")` }, String(i + 1))
    : h('span', { class: 'rank-plain' }, String(i + 1));
}

/** v11 の競技素材の URL（無ければ null）。path は ui/v11/ からの相対 */
export function v11Url(path: string): string | null {
  return assetUrl(`ui/v11/${path}`);
}

/**
 * 競技専用素材を、幅 w（px）で表示する。1 枚に複数の図柄が並ぶ素材は、画像を切り出さずに表示範囲だけを合わせる。
 * 縦横比は元の図柄のまま。
 */
export function gameArt(a: GameArt, w: number, cls = ''): HTMLElement | null {
  const url = assetUrl(a.path);
  if (!url) return null;
  const [x0, y0, x1, y1] = a.box ?? [0, 0, a.size, a.size];
  const k = w / (x1 - x0);
  const r = (n: number) => Math.round(n * 100) / 100;
  return h('span', { class: `gart ${cls}`, style: `width:${r(w)}px;height:${r((y1 - y0) * k)}px;background-image:url("${url}");background-size:${r(a.size * k)}px ${r(a.size * k)}px;background-position:${r(-x0 * k)}px ${r(-y0 * k)}px` });
}

/** 演出用の帯に、プログラム側の文字を載せる（真ん中に絵がある帯は「手掛かり|発見」のように分けて左右へ）。帯の無い素材は画像の下に文字を出す */
export function fxBanner(name: FxName, text: string, cls = ''): HTMLElement {
  const def = FX_ASSETS[name];
  const url = assetUrl(def.path);
  if (!url) return h('div', { class: `banner ${name === 'defeat' || name === 'elimination' ? 'red' : ''} ${cls}` }, text);
  const band = def.band;
  return h('div', { class: `fx fx-${name}${band ? ' fx-inband' : ''} ${cls}` },
    h('div', { class: 'fx-art' }, h('img', { src: url, alt: '', draggable: false }),
      band ? h('div', { class: 'fx-text', style: `top:${(band.y - band.h / 2) * 100}%;height:${band.h * 100}%` }, ...text.split('|').map((x) => h('span', null, x))) : null),
    band ? null : h('div', { class: 'fx-text below' }, h('span', null, text)));
}

/** ゲージ。ratio は 0〜1。枠と光沢は正式素材、長さはプログラムで制御する */
export function gauge(ratio: number, cls = ''): HTMLElement {
  const pct = Math.max(0, Math.min(1, ratio)) * 100;
  return h('div', { class: `gauge ${cls}` }, h('div', { class: 'gauge-clip', style: `width:${pct}%` }, h('div', { class: 'gauge-fill' })));
}

const fxShown = new Set<string>();
/** 同じ出来事（key）では 1 回だけ演出の帯を出す（画面の描き直しで何度も出さない） */
export function fxOnce(key: string, name: FxName, text: string, ms = 2200): void {
  if (fxShown.has(key)) return;
  fxShown.add(key);
  fxPop(name, text, ms);
}

/** 画面上部に演出の帯を短時間だけ出す（操作は妨げない） */
export function fxPop(name: FxName, text: string, ms = 2600): void {
  const stage = typeof document === 'undefined' ? null : document.getElementById('ui');
  if (!stage) return;
  // 帯は同じ場所に出るので、前の帯が残っていたら消す（文字が重なって読めなくなる）
  stage.querySelectorAll('.fx-pop').forEach((e) => e.remove());
  const el = fxBanner(name, text, 'sm fx-pop');
  stage.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 300);
  }, ms);
}

/**
 * 人物の胸から上の表示。立ち絵の画像は加工せず、表示する範囲だけを絞る（上から約 45%、左右は中央寄り）。
 * 胸から上の新しい絵（portraits.json の bust）は絞らず、絵全体を枠の下端に合わせる（.bust-art）。どの表情も同じ寸法・同じ位置で出す。
 * 表情を替える時は setBust を使う。
 */
const preloaded = new Set<string>();
/** 表情を切り替えた瞬間に絵が抜けたり前の顔が残って見えたりしないよう、その人の全表情を先に読み込んでおく */
function preloadExpressions(id: string): void {
  const folder = charFolder(id === 'host' ? 'host_observer' : id, heroGender);
  // 部屋着で出す夜は、その日のパターンの絵（3 枚と描き足した表情）も先に読む
  const nd = id.startsWith('npc_') ? nightWearDay(id) : null;
  const np = nd === null ? null : nightPatternOf(id, nd);
  if (np && !preloaded.has(`${folder}:night_${np}`)) {
    preloaded.add(`${folder}:night_${np}`);
    for (const e of ['', '_smile', '_sad', ...NIGHT_EXTRA.map((x) => `_${x}`)]) {
      const u = assetUrl(`characters/${folder}/portrait_night_${np}${e}`);
      if (u) { const img = new Image(); img.src = u; }
    }
  }
  if (preloaded.has(folder)) return;
  preloaded.add(folder);
  for (const e of EXPRESSIONS) {
    const img = new Image();
    img.src = portraitUrl(id, e);
  }
  // 困りごとの表情・イベント用の表情・夜の部屋着は、その人に絵がある時だけ（イベント用は 2026-12-02 人物担当、主人公から届いた）
  for (const e of [...CONDITION_EXPRESSIONS, ...EVENT_EXPRESSIONS, ...SPECIAL_EXPRESSIONS, ...EVENT_PORTRAITS]) {
    if (!assetUrl(`characters/${folder}/portrait_${e}`)) continue;
    const img = new Image();
    img.src = portraitUrl(id, e);
  }
}

export function bust(id: string, expr = 'normal', cls = ''): HTMLElement {
  preloadExpressions(id);
  const el = document.createElement('div');
  el.className = `bust${isBustArt(id) ? ' bust-art' : ''} ${cls}`;
  setBust(el, id, expr);
  return el;
}

export function setBust(el: HTMLElement, id: string, expr = 'normal'): void {
  // 同じ枠で話し手が替わる場面もあるので、描き方はその都度合わせる
  el.classList.toggle('bust-art', isBustArt(id));
  preloadExpressions(id);
  // 絵を読み終えてから差し替える（2026-12-10 本人：アップ絵が後からポンと出るのをなくす）。
  // 読み終わるまでは前の絵のまま。前の絵が無い時は、読み終わるまで枠ごと隠しておき、そろってから出す。
  const url = portraitUrl(id, expr);
  el.dataset.want = url;
  const sameWho = el.dataset.who === id;
  el.dataset.who = id;
  if (isLoaded(url)) { el.style.backgroundImage = `url("${url}")`; el.classList.remove('bust-wait'); return; }
  // 同じ人の表情替えは前の表情のまま待つ。別の人に替わる時は、前の人の絵を残さず隠して待つ
  if (!el.style.backgroundImage || !sameWho) el.classList.add('bust-wait');
  void loadImage(url).then(() => {
    if (el.dataset.want !== url) return;
    el.style.backgroundImage = `url("${url}")`;
    el.classList.remove('bust-wait');
  });
}
