/**
 * データ（src/data/*.json）やプログラムの中に書かれた文章の翻訳。日本語の原文は元の場所に置いたまま、
 * 訳を src/locales/<言語>/lines/*.json に「日本語の原文 → 訳」で置く（どのファイルに入れてもよい。同じ原文は 1 つの訳になる）。
 * {player} や {short:…} を埋める前の文で引く。訳の無い文は日本語の原文をそのまま返す。
 * 原文を直すと鍵が合わなくなるので、訳し直しが要る文は scripts/locale/en.mjs の数に出る。
 */
import { getLang, lineKeys, lineOf, noteShown } from './i18n';
import { jaAlt } from '../npc/heroAlt';

const JP = /[\u3040-\u30ff\u4e00-\u9fff]/;
/** 訳が無い時は undefined。人ごとの台詞に訳がまだ無い時、共通の文へ回す所で使う（日本語の時は原文） */
export function lineIf(ja: string): string | undefined {
  // 主人公の性別で言い方を変える台詞（男の主人公にランスの「かわいいじゃん」など。npc/heroAlt.ts）
  const alt = jaAlt(ja);
  if (getLang() === 'ja' || !JP.test(alt)) return alt;
  const out = lineOf(alt) ?? lineOf(ja) ?? filledLine(ja) ?? otherDay(ja);
  if (out !== undefined) noteShown(out, alt);
  return out;
}

/**
 * 話す時刻に合わせて「明日」を「今日」「後で」に、「昨日」を「さっき」に直した台詞（core/talkEvents.ts の dayWord・fillTalk、
 * core/state.ts の matchDayWord）は原文と合わなくなる。元の言い方に戻して引き、訳の方も同じように直す
 */
const DAY_BACK: [RegExp, string, (en: string) => string][] = [
  [/今日/g, '明日', (en) => en.replace(/\b([Tt])omorrow\b/g, (_, c: string) => (c === 'T' ? 'Today' : 'today'))],
  [/後で/g, '明日の朝', (en) => en.replace(/\b([Tt])omorrow morning\b/g, (_, c: string) => (c === 'T' ? 'Later' : 'later'))],
  [/さっき/g, '昨日', (en) => en.replace(/\b([Yy])esterday\b/g, (_, c: string) => (c === 'Y' ? 'Earlier' : 'earlier'))],
];
function otherDay(ja: string): string | undefined {
  for (const [now, back, fix] of DAY_BACK) {
    const n = ja.match(now)?.length ?? 0;
    // どの語を直したかは分からないので、組み合わせを順に試す（1 つの台詞に出るのは多くて 2、3 回）
    for (let mask = 1; n && n <= 3 && mask < 1 << n; mask++) {
      let i = 0;
      const src = ja.replace(now, (w) => ((mask >> i++) & 1 ? back : w)), en = lineOf(src) ?? filledLine(src);
      if (en !== undefined) return fix(en);
    }
  }
  return undefined;
}

/**
 * 名前や数を先に埋めてしまった文の訳。原文の差し込み口（{a} など）を「どんな文字でもよい所」とみなして合う原文を探し、
 * 埋めてあった文字を訳の同じ差し込み口へ移す。埋める前に lineText を通すのが本筋で、これは取りこぼしを拾う網
 */
interface Shape { ja: string; re: RegExp | null; names: string[] }
let shapes: { lang: string; head: Map<string, Shape[]>; tail: Map<string, Shape[]>; rest: Shape[]; memo: Map<string, string | undefined> } | null = null;
const HOLE = /\{[^{}]+\}/;
/** プログラムの中の `…${式}…` から作った原文の差し込み口（{1}・{2}…。scripts/locale/code.mjs）。式が空のこともある */
const NUM = /^\d+$/;
function filledLine(ja: string): string | undefined {
  if (shapes?.lang !== getLang()) {
    shapes = { lang: getLang(), head: new Map(), tail: new Map(), rest: [], memo: new Map() };
    for (const key of lineKeys()) {
      if (!HOLE.test(key) || key.replace(/\{[^{}]+\}/g, '').length < 2) continue;
      const lit = key.split(/\{[^{}]+\}/), shape: Shape = { ja: key, re: null, names: [...key.matchAll(/\{([^{}]+)\}/g)].map((m) => m[1]) };
      const a = lit[0].slice(0, 2), z = lit[lit.length - 1].slice(-2);
      const [map, k] = a.length === 2 ? [shapes.head, a] : z.length === 2 ? [shapes.tail, z] : [null, ''];
      if (!map) shapes.rest.push(shape);
      else if (map.has(k)) map.get(k)!.push(shape);
      else map.set(k, [shape]);
    }
  }
  const { head, tail, rest, memo } = shapes;
  if (memo.has(ja)) return memo.get(ja);
  let best: { shape: Shape; m: RegExpExecArray } | null = null;
  for (const shape of [...(head.get(ja.slice(0, 2)) ?? []), ...(tail.get(ja.slice(-2)) ?? []), ...rest]) {
    shape.re ??= new RegExp(`^${shape.ja.split(HOLE).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).reduce((a, x, i) => `${a}${NUM.test(shape.names[i - 1]) ? '(.*?)' : '(.+?)'}${x}`)}$`, 's');
    const m = shape.re.exec(ja);
    // 決まった文字がいちばん多い（埋めた所がいちばん短い）原文を選ぶ
    if (m && fits(shape, m) && (!best || m.slice(1).join('').length < best.m.slice(1).join('').length)) best = { shape, m };
  }
  let out: string | undefined;
  if (best) {
    out = lineOf(best.shape.ja);
    best.shape.names.forEach((n, i) => { out = out?.split(`{${n}}`).join(filledValue(best!.m[i + 1])); });
  }
  if (memo.size > 3000) memo.clear();
  memo.set(ja, out);
  return out;
}
// 「{a}と{b}」のように決まった文字が少ない原文は、ただ「と」が入っているだけの文にも合ってしまう。
// 埋めた所が文の途中で切れている時（。や！を含む）と、訳せない日本語の時は合ったことにしない
function fits(shape: Shape, m: RegExpExecArray): boolean {
  const lit = shape.ja.replace(/\{[^{}]+\}/g, '').length, vals = m.slice(1);
  if (lit < 8 && vals.some((v) => /[。！？…、]/.test(v))) return false;
  return lit >= 4 || vals.every((v) => !JP.test(v) || lineOf(v) !== undefined);
}
const filledValue = (x: string): string => {
  if (!JP.test(x)) return x;
  const body = x.trim(), en = lineIf(body) ?? listed(body);
  return en === undefined ? x : x.replace(body, () => en);
};
/** 人の名前だけの並びは「A and B」「A, B and C」、ほかは join のまま */
const series = (xs: string[], join: string): string => (xs.every((x) => /^[A-Z][a-z]+$/.test(x)) ? `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}` : xs.join(join));
/** 「A・B」「AとB」「A、B」と、名前や言葉をつないだだけの文。ひとつずつ引いて、英語のつなぎ方にする（どれかに訳が無ければ undefined） */
function listed(x: string): string | undefined {
  if (!/[・、と→]/.test(x) || /[。！？]/.test(x)) return undefined;
  const one = (v: string): string | undefined => (JP.test(v) ? lineIf(v) : v);
  const list = (v: string, cut: RegExp, join: string): string | undefined => {
    const parts = v.split(cut).map((p) => p.trim());
    if (parts.length < 2 || parts.some((p) => !p)) return undefined;
    const done = parts.map((p) => one(p) ?? (cut.source === 'と' ? undefined : listed(p)));
    return done.some((p) => p === undefined) ? undefined : cut.source === '→' ? done.join(join) : series(done as string[], join);
  };
  return list(x, /[・、]/, ', ') ?? list(x, /→/, ' → ') ?? list(x, /と/, ' and ');
}
export function lineText(ja: string): string {
  const out = lineIf(ja);
  const miss = (globalThis as { __fcMiss?: Set<string> }).__fcMiss;
  if (miss && out === undefined) miss.add(`line:${ja}`);
  return out ?? ja;
}
/** 数を入れた文の「1 medals」を「1 medal」にする。「Round 1 points」のように、1 が番号の時はそのまま */
const ONE = /(^|[^\d.,/])1 (medals|points|seconds|players|people|votes|hands|days|cells|squares|minutes)\b/g, NAMED = /(Game|Round|DAY|Day|No\.|Hand|Set|Turn|Lap|lap|round|game|Group|Safe) $/;
/**
 * プログラムの中で `「${名前}」` のように足している全角の印を、英語の時だけ半角へ直す（画面へ文字を入れる dom.ts が通す）。
 * まだ訳していない日本語が残る文は触らない
 */
export function plainMarks(raw: string): string {
  const text = getLang() === 'ja' ? raw : raw.replace(ONE, (m, before: string, unit: string, at: number) =>
    (NAMED.test(raw.slice(0, at + before.length)) ? m : `${before}1 ${unit === 'people' ? 'person' : unit.slice(0, -1)}`));
  if (getLang() === 'ja' || !/[「」『』（）、。：！？　…]/.test(text) || JP.test(text)) return text;
  return text.replace(/[「」]/g, '"').replace(/[『』]/g, "'").replace(/ ?（/g, ' (').replace(/）/g, ')').replace(/、 ?/g, ', ').replace(/。 ?/g, '. ')
    .replace(/…+/g, '...').replace(/： ?/g, ': ').replace(/！/g, '!').replace(/？(?=.)/g, '?').replace(/　/g, ' ');
}
/**
 * 画面へ出す直前の文を今の言語にする網（dom.ts・FieldScene と、下の watchText が通す）。
 * プログラムの中に書いた日本語（lineText を通していない物）は、ここで訳を引く。訳が無ければそのまま出る。
 * 「 · 」や全角の空白でつないだ文は、つなぎ目で分けて引く
 */
const JOINT = /(\s*[·／|]\s*|\s*[▲▼◀▶]\s*|　+|\s\/\s|:\s|\n+|\u2028)/;
export function shownText(text: string): string {
  if (getLang() === 'ja') return text;
  // 英語の文に「A・B」「AとB」の並びだけが入った物
  if (!JP.test(text.replace(/[・と]/g, ''))) return plainMarks(text.replace(/[A-Z][a-z]+(?:[・と][A-Z][a-z]+)+/g, (m) => series(m.split(/[・と]/), ', ')).replace(/\s*[・、]\s*/g, ', ').replace(/と/g, ' and '));
  const lead = /^\s*/.exec(text)![0], tail = /\s*$/.exec(text.slice(lead.length))![0], body = text.slice(lead.length, text.length - tail.length);
  // 「約束: …」のように、見出しと文を「: 」でつないだお知らせ
  const label = /^([^:]{1,12}): (?=.)/s.exec(body), named = label && lineOf(label[1]);
  let out = named ? `${named}: ${shownText(body.slice(label[0].length))}` : lineIf(body);
  // 「…」でくくっただけの文は、中を引く
  if (out === undefined && /^「.*」$/s.test(body)) { const inner = lineIf(body.slice(1, -1)); if (inner !== undefined) out = `"${inner}"`; }
  // 「。」の後でも分ける（字幕は一文ずつ出る）
  const cut = body.replace(/。(?=[^」』）\s])/g, '。\u2028');
  if (out === undefined && JOINT.test(cut)) out = cut.split(JOINT).map((x, i) => (i % 2 ? (x === '\u2028' ? ' ' : x) : lineIf(x) ?? (JP.test(x) ? listed(x) : undefined) ?? x)).join('');
  out ??= listed(body);
  if (out === undefined) (globalThis as { __fcMiss?: Set<string> }).__fcMiss?.add(`line:${body}`);
  return plainMarks(`${lead}${out ?? body}${tail}`);
}
/** textContent などで直に入れた文も拾う見張り。日本語の間は何もしない */
export function watchText(root: Node): void {
  const fix = (n: Node): void => {
    if (n.nodeType === Node.TEXT_NODE) {
      const now = n.nodeValue ?? '';
      if (!JP.test(now)) return;
      const en = shownText(now);
      if (en !== now) n.nodeValue = en;
    } else if (n.nodeType === Node.ELEMENT_NODE && !/^(SCRIPT|STYLE|TEXTAREA)$/.test((n as Element).tagName)) n.childNodes.forEach(fix);
  };
  new MutationObserver((list) => {
    if (getLang() === 'ja') return;
    for (const m of list) if (m.type === 'characterData') fix(m.target); else m.addedNodes.forEach(fix);
  }).observe(root, { childList: true, subtree: true, characterData: true });
}
/** 順位の言い方（英語の文の中の {rank}）。1st・2nd・3rd・4th・11th */
export const rankWord = (n: number): string => (getLang() === 'ja' ? String(n) : `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`);

/** 今の言語に、この文の訳があるか */
export const hasLine = (ja: string): boolean => lineOf(ja) !== undefined;

/** 表とキーつきで引く書き方（訳は lineText と同じ所にある。どの表の文かを呼ぶ所に残すため） */
export const dataText = (_table: string, _key: string, ja: string): string => lineText(ja);

/** ストーリーの 1 行（出来事の id と行の番号で引く） */
export const storyText = (eventId: string, i: number, ja: string): string => dataText('story', `${eventId}.${i}`, ja);

/** 人物の職業（自己紹介・会話の名札・人物メモ） */
export const jobText = (id: string, ja: string): string => dataText('intro', `job.${id}`, ja);

/**
 * 競技の途中経過の文（「ラウンド 2 / 3」「休憩（次はラウンド 2）」など。昔からの競技は stage() が日本語で返す）を、
 * 日本語以外の時だけ置き換える。知らない言い回しは原文のまま。競技の画面とリビングのスクリーンの両方で使う。
 */
export function stageText(label: string): string {
  if (getLang() === 'ja') return label;
  return label
    .replace(/^(休憩|相談)（次は(.+)）$/, (_, k: string, x: string) => `${k === '相談' ? 'Talk' : 'Break'} (next: ${x.trim()})`)
    .replace(/出題セットの選択/g, 'Choosing the question set').replace(/目標の選択/g, 'Choosing the target').replace(/出題$/, 'Setting').replace(/手掛かり/g, 'Clue')
    .replace(/第 ?(\d+) ?回の答え合わせ/g, 'Round $1 reveal').replace(/第 ?(\d+) ?回/g, 'Round $1')
    .replace(/第 ?(\d+) ?巡/g, 'Turn $1')
    .replace(/(\d+) 巡目/g, 'Turn $1')
    .replace(/(\d+) 手目/g, 'Move $1')
    .replace(/(\d) 枚目をめくる/g, 'Flip card $1')
    .replace(/第 ?(\d+) ?問/g, 'Q$1')
    .replace(/入力 (\d+)/g, 'Try $1').replace(/秘密の数を決める/g, 'Set your secret number').replace(/推理/g, 'Guess').replace(/腕立て/g, 'Push-ups').replace(/^結果$/, 'Result')
    .replace(/ラウンド/g, 'Round').replace(/セット/g, 'Set').replace(/ステージ/g, 'Stage').replace(/ゲーム/g, 'Game')
    .replace(/記憶と回答/g, 'Memorize & answer').replace(/準備/g, 'Get ready').replace(/^終了$/, 'Finished')
    .replace(/　/g, ' · ');
}

/** 共通決定戦の問題文と解説（数字と仮の名前を入れて作る文）を今の言語へ直す。日本語の時は元の文のまま */
const QUIZ_NAMES: Record<string, string> = { アルト: 'Alto', ベル: 'Bell', シオン: 'Sion', デイル: 'Dale', エマ: 'Emma' };
export function quizText(text: string): string {
  if (getLang() === 'ja') return text;
  return text
    .replace(/(アルト|ベル|シオン|デイル|エマ)/g, (m) => QUIZ_NAMES[m] ?? m)
    .replace(/次の数列の □ に入る数は？/, 'Which number goes in the □?')
    .replace(/、/g, ', ')
    .replace(/4人の得点はすべて異なります。/, 'The 4 players all have different scores.')
    .replace(/(\S+?)は(\S+?)より得点が高い。/g, '$1 scored higher than $2.')
    .replace(/(\S+?)は(\S+?)より得点が低い。/g, '$1 scored lower than $2.')
    .replace(/得点が(\d)番目に高いのは誰？/, (_, n: string) => `Who has the ${['', 'highest', '2nd highest', '3rd highest', '4th highest'][+n]} score?`)
    .replace(/(\d+) 以上 (\d+) 以下の整数で, (\d+) で割ると (\d+) 余り, (\d+) で割ると (\d+) 余る数は？/, 'Which whole number from $1 to $2 leaves remainder $4 when divided by $3 and remainder $6 when divided by $5?')
    .replace(/公差(\d+)の等差数列/, 'adds $1 each time')
    .replace(/公比(\d+)の等比数列/, 'multiplies by $1 each time')
    .replace(/差が(\d+)ずつ増える階差数列/, 'the gap grows by $1 each time')
    .replace(/前の2項の和/, 'each number is the sum of the previous two')
    .replace(/順位は /, 'Order: ')
    .replace(/(\d+) ÷ (\d+) の余りは (\d+), (\d+) ÷ (\d+) の余りは (\d+)。範囲内で唯一/, '$1 ÷ $2 leaves $3, $4 ÷ $5 leaves $6; the only one in range');
}

/**
 * 昔からの競技・国旗の表のように、名前や説明を日本語のまま持っている物を、読む時に今の言語へ直す。
 * 日本語の時は元の文をそのまま返すので、競技の中身・セーブ・テストには影響しない。
 */
export function localizeProps<T extends object>(obj: T, keys: (keyof T)[]): T {
  for (const k of keys) {
    const d = Object.getOwnPropertyDescriptor(obj, k);
    if (!d || !('value' in d) || !d.configurable) continue;
    const v = d.value as unknown;
    if (typeof v === 'string') Object.defineProperty(obj, k, { get: () => lineText(v), enumerable: true, configurable: true });
    else if (Array.isArray(v) && v.every((x) => typeof x === 'string')) Object.defineProperty(obj, k, { get: () => (getLang() === 'ja' ? v : (v as string[]).map(lineText)), enumerable: true, configurable: true });
  }
  return obj;
}

/** 一覧の 1 行に、日本語で n 文字まで。訳してから切る（切った文では訳が引けない）。英語は語の切れ目で、字の幅の分だけ長く */
export function clipLine(ja: string, n: number): string {
  const x = lineText(ja), max = getLang() === 'ja' ? n : Math.round(n * 1.8);
  if (x.length <= max) return x;
  return `${getLang() === 'ja' ? x.slice(0, max) : x.slice(0, max).replace(/\s+\S*$/, '')}${getLang() === 'ja' ? '…' : '...'}`;
}
