import { buildBank, derive, type SeatClause } from './cq_bank';
/** All solutions are derived from public evidence, never an NPC-only answer key. */
export type Category = 'logic' | 'memory' | 'observation' | 'number';
export const CATEGORIES: Category[] = ['logic', 'memory', 'observation', 'number'];
export const CATEGORY_NAMES: Record<Category, string> = {
  logic: '論理',
  memory: '記憶',
  observation: '観察',
  number: '数理'
};
export type Task = {
  kind: 'seating';
  people: string[];
  clauses: SeatClause[];
  position: number;
} | {
  kind: 'route';
  grid: number[][];
  blocked: number[];
} | {
  kind: 'linear';
  coefficients: number[][];
  totals: number[];
  target: number[];
} | {
  kind: 'mosaic';
  cells: number[];
  right: number[];
  cols: number;
  mode: 'color' | 'shape' | 'both';
} | {
  kind: 'memoryGrid';
  cells: number[];
  cols: number;
  axis: 'row' | 'column';
  anchorColor: number;
  anchorShape: number;
  targetColor: number;
  targetShape: number;
} | {
  kind: 'order';
  people: string[];
  before: [string, string][];
  position: number;
} | {
  kind: 'truth';
  candidates: string[];
  claims: {
    subject: string;
    not: boolean;
  }[];
  trueCount: number;
} | {
  kind: 'lookup';
  rows: string[][];
  match: string;
  matchColumn: number;
  resultColumn: number;
  offset: number;
} | {
  kind: 'missing';
  left: string[];
  right: string[];
} | {
  kind: 'unchanged';
  left: string[];
  right: string[];
  labels: string[];
} | {
  kind: 'emblem';
  reference: number[];
  variants: number[][];
} | {
  kind: 'equation';
  a: number;
  b: number;
  total: number;
  c: number;
  d: number;
  total2: number;
} | {
  kind: 'toggle';
  count: number;
  first: number;
  second: number;
} | {
  kind: 'digits';
  multiplier: number;
  add: number;
  sum: number;
};
export interface Question {
  id: string;
  category: Category;
  title: string;
  prompt: string;
  facts: string[];
  options: string[];
  task: Task;
  previewMs: number;
  explanation: string;
}
export const LEGACY_QUESTIONS: Question[] = [{
  id: 'logic1',
  category: 'logic',
  title: '到着した順番',
  prompt: '2番目に来たのは誰？',
  facts: ['AはBより先に来た。', 'CはAより先に来た。'],
  options: ['A', 'B', 'C', '特定できない'],
  task: {
    kind: 'order',
    people: ['A', 'B', 'C'],
    before: [['A', 'B'], ['C', 'A']],
    position: 1
  },
  previewMs: 0,
  explanation: '順番はC→A→B。2番目はAです。'
}, {
  id: 'logic2',
  category: 'logic',
  title: '金貨の箱',
  prompt: '金貨がある箱は？ 本当の文章は1つだけ。',
  facts: ['赤の箱：金貨は青の箱にある。', '青の箱：金貨はこの箱にはない。', '白の箱：金貨は赤の箱にはない。'],
  options: ['赤', '青', '白', '特定できない'],
  task: {
    kind: 'truth',
    candidates: ['赤', '青', '白'],
    claims: [{
      subject: '青',
      not: false
    }, {
      subject: '青',
      not: true
    }, {
      subject: '赤',
      not: true
    }],
    trueCount: 1
  },
  previewMs: 0,
  explanation: '赤にある場合だけ、青の箱の文章1つだけが本当になります。'
}, {
  id: 'logic3',
  category: 'logic',
  title: '鍵を持ち出した人',
  prompt: '3人のうち鍵を持ち出したのは1人。嘘つきも1人。持ち出したのは？',
  facts: ['A「Bが持ち出した」', 'B「Cが持ち出した」', 'C「Bの発言は嘘だ」'],
  options: ['A', 'B', 'C', '特定できない'],
  task: {
    kind: 'truth',
    candidates: ['A', 'B', 'C'],
    claims: [{
      subject: 'B',
      not: false
    }, {
      subject: 'C',
      not: false
    }, {
      subject: 'C',
      not: true
    }],
    trueCount: 2
  },
  previewMs: 0,
  explanation: 'Bが持ち出した場合、AとCが本当、Bだけが嘘になります。'
}, {
  id: 'memory1',
  category: 'memory',
  title: '食卓の忘れ物',
  prompt: '鍵と同じ席にあったカップの色は？',
  facts: [],
  options: ['青', '白', '赤', '緑'],
  task: {
    kind: 'lookup',
    rows: [['左奥', '赤', '鍵'], ['右奥', '青', '本'], ['左手前', '白', '時計'], ['右手前', '緑', '封筒']],
    match: '鍵',
    matchColumn: 2,
    resultColumn: 1,
    offset: 0
  },
  previewMs: 10000,
  explanation: '鍵は左奥。そこにあったのは赤いカップです。'
}, {
  id: 'memory2',
  category: 'memory',
  title: '廊下の肖像画',
  prompt: '白い鳥のすぐ左にあった絵は？',
  facts: [],
  options: ['時計', '帆船', '王冠', '赤い花'],
  task: {
    kind: 'lookup',
    rows: [['王冠'], ['帆船'], ['白い鳥'], ['時計'], ['赤い花']],
    match: '白い鳥',
    matchColumn: 0,
    resultColumn: 0,
    offset: -1
  },
  previewMs: 10000,
  explanation: '左から王冠・帆船・白い鳥・時計・赤い花。すぐ左は帆船です。'
}, {
  id: 'memory3',
  category: 'memory',
  title: '受付の来訪記録',
  prompt: '鍵を持った人の次に来た人の持ち物は？',
  facts: [],
  options: ['封筒', '鍵', '時計', '本'],
  task: {
    kind: 'lookup',
    rows: [['1', 'A', '封筒'], ['2', 'B', '鍵'], ['3', 'C', '本'], ['4', 'D', '時計']],
    match: '鍵',
    matchColumn: 2,
    resultColumn: 2,
    offset: 1
  },
  previewMs: 12000,
  explanation: '鍵を持ったBの次はC。持ち物は本でした。'
}, {
  id: 'observation1',
  category: 'observation',
  title: '鏡の中の机',
  prompt: '机にはあるのに、鏡に映っていないものは？',
  facts: [],
  options: ['カップ', '鍵', '本', '時計'],
  task: {
    kind: 'missing',
    left: ['カップ', '鍵', '本', '時計'],
    right: ['時計', '本', 'カップ']
  },
  previewMs: 0,
  explanation: '机の鍵だけが鏡の中にありません。'
}, {
  id: 'observation2',
  category: 'observation',
  title: '変化した部屋',
  prompt: '左右の部屋で変わっていないものは？',
  facts: [],
  options: ['カーテンの色', '本の冊数', '時計の針', '椅子の向き'],
  task: {
    kind: 'unchanged',
    left: ['青', '5', '10:10', '右'],
    right: ['赤', '4', '11:10', '右'],
    labels: ['カーテンの色', '本の冊数', '時計の針', '椅子の向き']
  },
  previewMs: 0,
  explanation: 'カーテン、本、時計が変化。椅子は両方とも右向きです。'
}, {
  id: 'observation3',
  category: 'observation',
  title: '同じ紋章',
  prompt: '見本と完全に同じ紋章は？',
  facts: [],
  options: ['紋章①', '紋章②', '紋章③', '紋章④'],
  task: {
    kind: 'emblem',
    reference: [3, 0, 1],
    variants: [[4, 0, 1], [3, 1, 1], [3, 0, 1], [3, 0, 0]]
  },
  previewMs: 0,
  explanation: '頂点3つ、青い石、交差する鍵。すべて一致するのは③です。'
}, {
  id: 'number1',
  category: 'number',
  title: '展示品の値段',
  prompt: '鍵1本の値は？',
  facts: ['王冠2個＋鍵1本＝14', '王冠1個＋鍵1本＝9'],
  options: ['3', '4', '5', '6'],
  task: {
    kind: 'equation',
    a: 2,
    b: 1,
    total: 14,
    c: 1,
    d: 1,
    total2: 9
  },
  previewMs: 0,
  explanation: '2つの式の差から王冠は5。鍵は9−5＝4です。'
}, {
  id: 'number2',
  category: 'number',
  title: '光る床',
  prompt: '最後に点灯しているタイルは何枚？',
  facts: ['1〜12のタイルは最初すべて消灯。', 'まず2の倍数を点灯する。', '次に3の倍数だけ、点灯と消灯を切り替える。'],
  options: ['4', '5', '6', '8'],
  task: {
    kind: 'toggle',
    count: 12,
    first: 2,
    second: 3
  },
  previewMs: 0,
  explanation: '点灯は2・3・4・8・9・10の6枚です。'
}, {
  id: 'number3',
  category: 'number',
  title: '金庫の暗証番号',
  prompt: '条件をすべて満たす3桁の暗証番号は？',
  facts: ['各桁は1〜9。同じ数字は使わない。', '百の位は十の位の2倍。', '一の位は十の位より3大きい。', '3つの数字の合計は19。'],
  options: ['426', '624', '638', '847'],
  task: {
    kind: 'digits',
    multiplier: 2,
    add: 3,
    sum: 19
  },
  previewMs: 0,
  explanation: '十の位をxとすると2x＋x＋(x＋3)＝19。x＝4なので847です。'
}];
export function solve(q: Pick<Question, 'task' | 'options'>): number {
  const derived = derive(q);
  if (derived !== undefined) return q.options.indexOf(derived);
  const t = q.task;
  let value: string | undefined;
  if (t.kind === 'order') {
    const perm = (a: string[]): string[][] => a.length ? a.flatMap((x, i) => perm(a.filter((_, j) => i !== j)).map(p => [x, ...p])) : [[]];
    const found = perm(t.people).filter(p => t.before.every(([a, b]) => p.indexOf(a) < p.indexOf(b)));
    const values = new Set(found.map(p => p[t.position]));
    value = values.size === 1 ? [...values][0] : '特定できない';
  } else if (t.kind === 'truth') {
    const found = t.candidates.filter(c => t.claims.filter(x => c === x.subject !== x.not).length === t.trueCount);
    value = found.length === 1 ? found[0] : '特定できない';
  } else if (t.kind === 'lookup') value = t.rows[t.rows.findIndex(r => r[t.matchColumn] === t.match) + t.offset]?.[t.resultColumn];else if (t.kind === 'missing') value = t.left.find(x => !t.right.includes(x));else if (t.kind === 'unchanged') return t.left.findIndex((x, i) => x === t.right[i]);else if (t.kind === 'emblem') return t.variants.findIndex(v => v.every((x, i) => x === t.reference[i]));else if (t.kind === 'equation') value = String((t.a * t.total2 - t.c * t.total) / (t.a * t.d - t.b * t.c));else if (t.kind === 'toggle') value = String(Array.from({
    length: t.count
  }, (_, i) => i + 1).filter(i => i % t.first === 0 !== (i % t.second === 0)).length);else if (t.kind === 'digits') {
    const found = [];
    for (let x = 1; x <= 9; x++) {
      const a = x * t.multiplier,
        c = x + t.add;
      if (a <= 9 && c <= 9 && new Set([a, x, c]).size === 3 && a + x + c === t.sum) found.push(`${a}${x}${c}`);
    }
    value = found[0];
  }
  return q.options.indexOf(value ?? '');
}
export const QUESTIONS: Question[] = buildBank();
export const ALL_QUESTIONS = [...QUESTIONS, ...LEGACY_QUESTIONS];
