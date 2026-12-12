import { Rng } from '../core/rng';
import type { Question, Task } from './cq_questions';
const COLORS = ['青', '赤', '緑', '金'];
const SHAPES = ['丸', '三角', '四角', '星'];
export function permutations(a: string[]): string[][] {
  return a.length ? a.flatMap((x, i) => permutations(a.filter((_, j) => i !== j)).map(p => [x, ...p])) : [[]];
}
export function matchesSeat(p: string[], c: SeatClause) {
  const a = p.indexOf(c.a),
    b = c.b ? p.indexOf(c.b) : 0;
  return c.op === 'before' ? a < b : c.op === 'adjacent' ? Math.abs(a - b) === 1 : c.op === 'distance' ? Math.abs(a - b) === c.n : a !== 0 && a !== p.length - 1;
}
export interface SeatClause {
  op: 'before' | 'adjacent' | 'distance' | 'notedge';
  a: string;
  b?: string;
  n?: number;
}
export function memoryCount(t: Extract<Task, {
  kind: 'memoryGrid';
}>) {
  const rows = t.cells.length / t.cols;
  const anchored = new Set<number>();
  t.cells.forEach((c, i) => {
    if (Math.floor(c / 4) === t.anchorColor && c % 4 === t.anchorShape) anchored.add(t.axis === 'row' ? Math.floor(i / t.cols) : i % t.cols);
  });
  return t.cells.filter((c, i) => Number.isFinite(c) && anchored.has(t.axis === 'row' ? Math.floor(i / t.cols) : i % t.cols) && (t.targetColor < 0 || Math.floor(c / 4) === t.targetColor) && (t.targetShape < 0 || c % 4 === t.targetShape)).length + (rows < 1 ? 0 : 0);
}
export function derive(q: Pick<Question, 'task' | 'options'>): string | undefined {
  const t = q.task;
  if (t.kind === 'seating') {
    const answers = permutations(t.people).filter(p => t.clauses.every(c => matchesSeat(p, c))).map(p => p[t.position]);
    const set = new Set(answers);
    return set.size === 1 ? [...set][0] : '特定できない';
  }
  if (t.kind === 'route') {
    const d = t.grid.map(row => row.map(() => Infinity));
    for (let y = 0; y < t.grid.length; y++) for (let x = 0; x < t.grid[y].length; x++) {
      if (t.blocked.includes(y * t.grid[0].length + x)) continue;
      d[y][x] = t.grid[y][x] + (x === 0 && y === 0 ? 0 : Math.min(y ? d[y - 1][x] : Infinity, x ? d[y][x - 1] : Infinity));
    }
    return String(d.at(-1)!.at(-1));
  }
  if (t.kind === 'linear') {
    const m = t.coefficients.map((row, i) => [...row, t.totals[i]]);
    for (let i = 0; i < 3; i++) {
      const f = m[i][i];
      for (let k = i; k <= 3; k++) m[i][k] /= f;
      for (let j = 0; j < 3; j++) if (j !== i) {
        const f = m[j][i];
        for (let k = i; k <= 3; k++) m[j][k] -= m[i][k] * f;
      }
    }
    return String(Math.round(t.target.reduce((n, v, i) => n + v * m[i][3], 0)));
  }
  if (t.kind === 'mosaic') {
    let n = 0;
    for (let i = 0; i < t.cells.length; i++) {
      const color = Math.floor(t.cells[i] / 4) !== Math.floor(t.right[i] / 4),
        shape = t.cells[i] % 4 !== t.right[i] % 4;
      if (t.mode === 'color' ? color && !shape : t.mode === 'shape' ? shape && !color : color && shape) n++;
    }
    return String(n);
  }
  if (t.kind === 'memoryGrid') return String(memoryCount(t));
  return undefined;
}
export function buildBank(): Question[] {
  const all: Question[] = [];
  for (let i = 0; i < 10; i++) {
    const r = Rng.from(`cq-adventure-${i}`),
      people = ['A', 'B', 'C', 'D', 'E', 'F'],
      order = r.shuffle([...people]);
    let remaining = permutations(people);
    const candidates: SeatClause[] = [];
    for (const a of people) for (const b of people) if (a !== b) {
      if (order.indexOf(a) < order.indexOf(b)) candidates.push({
        op: 'before',
        a,
        b
      });
      const d = Math.abs(order.indexOf(a) - order.indexOf(b));
      if (d === 1) candidates.push({
        op: 'adjacent',
        a,
        b
      });
      if (d > 1 && d < 5) candidates.push({
        op: 'distance',
        a,
        b,
        n: d
      });
    }
    for (const a of people) if (order.indexOf(a) !== 0 && order.indexOf(a) !== 5) candidates.push({
      op: 'notedge',
      a
    });
    r.shuffle(candidates);
    const clauses: SeatClause[] = [];
    while (remaining.length > 1 && clauses.length < 9) {
      const next = [...candidates].filter(c => !clauses.includes(c)).sort((a, b) => remaining.filter(p => matchesSeat(p, a)).length - remaining.filter(p => matchesSeat(p, b)).length)[0];
      if (!next) break;
      clauses.push(next);
      remaining = remaining.filter(p => matchesSeat(p, next));
    }
    const position = (i * 2 + 1) % 6;
    const opts = r.shuffle([order[position], ...r.shuffle(people.filter(x => x !== order[position])).slice(0, 3)]);
    all.push({
      id: `logic_a${i}`,
      category: 'logic',
      title: '六人の配置',
      prompt: `A〜Fが左から1〜6番の席に座る。左から${position + 1}番目は誰？`,
      facts: clauses.map(c => c.op === 'before' ? `${c.a}は${c.b}より左。` : c.op === 'adjacent' ? `${c.a}と${c.b}は隣同士。` : c.op === 'notedge' ? `${c.a}は両端の席ではない。` : `${c.a}と${c.b}の間は${c.n! - 1}人。`),
      options: opts,
      task: {
        kind: 'seating',
        people,
        clauses,
        position
      },
      previewMs: 90000,
      explanation: `条件をすべて満たす配置は左から${remaining[0].join('・')}。${position + 1}番目は${order[position]}です。`
    });
    const cells = Array.from({
      length: 30
    }, () => r.int(0, 15));
    let task: Extract<Task, {
      kind: 'memoryGrid';
    }> = {
      kind: 'memoryGrid',
      cells,
      cols: 6,
      axis: i % 2 ? 'row' : 'column',
      anchorColor: 0,
      anchorShape: 0,
      targetColor: 1,
      targetShape: -1
    };
    for (let n = 0; n < 80; n++) {
      const anchor = r.pick(cells);
      task = {
        ...task,
        anchorColor: Math.floor(anchor / 4),
        anchorShape: anchor % 4,
        targetColor: n % 2 ? r.int(0, 3) : -1,
        targetShape: n % 2 ? -1 : r.int(0, 3)
      };
      const count = memoryCount(task);
      if (count >= 3 && count <= 9) break;
    }
    const label = `${COLORS[task.anchorColor]}の${SHAPES[task.anchorShape]}`,
      target = task.targetColor < 0 ? SHAPES[task.targetShape] : `${COLORS[task.targetColor]}い図形`;
    const mem: Question = {
      id: `memory_a${i}`,
      category: 'memory',
      title: '封印された紋章盤',
      prompt: `${label}がある${task.axis === 'row' ? '行' : '列'}に置かれていた${target}は全部でいくつ？ 同じ図形は重複して数えない。`,
      facts: [],
      options: [],
      task,
      previewMs: 90000,
      explanation: `${label}のある${task.axis === 'row' ? '行' : '列'}に絞って数えると、${memoryCount(task)}個です。`
    };
    const m = memoryCount(task);
    mem.options = r.shuffle([m, Math.max(0, m - 2), m + 1, m + 3].map(String));
    all.push(mem);
    const left = Array.from({
        length: 36
      }, () => r.int(0, 15)),
      right = [...left],
      indices = r.shuffle(Array.from({
        length: 36
      }, (_, x) => x));
    for (let j = 0; j < 9 + i % 8; j++) {
      const n = indices[j],
        c = Math.floor(left[n] / 4),
        s = left[n] % 4;
      right[n] = (c + (j % 3 !== 1 ? 1 : 0)) % 4 * 4 + (s + (j % 3 !== 0 ? 1 : 0)) % 4;
    }
    // Vary the distribution of color-only/shape-only/both differences across questions.
    const mode = (['color', 'shape', 'both'] as const)[i % 3];
    const obs: Question = {
      id: `observation_a${i}`,
      category: 'observation',
      title: '二重の紋章盤',
      prompt: `左右で${mode === 'color' ? '色だけが違い、形が同じ' : mode === 'shape' ? '形だけが違い、色が同じ' : '色と形の両方が違う'}マスは何個？`,
      facts: ['同じ位置どうしを比較する。盤面は回答中も確認できる。'],
      options: [],
      task: {
        kind: 'mosaic',
        cells: left,
        right,
        cols: 6,
        mode
      },
      previewMs: 90000,
      explanation: ''
    };
    const o = Number(derive(obs));
    obs.options = r.shuffle([o - 1, o, o + 1, o + 2].map(String));
    obs.explanation = `対応する36マスを分類すると、条件に合うのは${o}個です。`;
    all.push(obs);
    let num: Question;
    if (i % 2 === 0) {
      const grid = Array.from({
        length: 5
      }, () => Array.from({
        length: 5
      }, () => r.int(2, 9)));
      num = {
        id: `number_a${i}`,
        category: 'number',
        title: '最小コストの通路',
        prompt: '左上から右下へ、右か下だけに進む。通ったマスの合計が最小になる値は？ 開始・終了マスも含む。',
        facts: ['斜め移動・左移動・上移動は禁止。赤い×のマスには入れない。'],
        options: [],
        task: {
          kind: 'route',
          grid,
          blocked: [7, 16]
        },
        previewMs: 90000,
        explanation: ''
      };
    } else {
      const values = [i + 3, i * 2 + 4, i + 7],
        coefficients = [[2, 1, 1], [1, 3, 1], [1, 1, 2]],
        totals = coefficients.map(row => row.reduce((n, v, k) => n + v * values[k], 0));
      num = {
        id: `number_a${i}`,
        category: 'number',
        title: '三つの封印の値',
        prompt: '三つの条件をすべて満たすとき、3A＋2B＋Cの値は？',
        facts: [`2A＋B＋C＝${totals[0]}`, `A＋3B＋C＝${totals[1]}`, `A＋B＋2C＝${totals[2]}`],
        options: [],
        task: {
          kind: 'linear',
          coefficients,
          totals,
          target: [3, 2, 1]
        },
        previewMs: 90000,
        explanation: `A=${values[0]}、B=${values[1]}、C=${values[2]}を代入して計算します。`
      };
    }
    const n = Number(derive(num));
    num.options = r.shuffle([n - 3, n, n + 2, n + 5].map(String));
    num.explanation += `最終的な答えは${n}です。`;
    all.push(num);
  }
  return all;
}
