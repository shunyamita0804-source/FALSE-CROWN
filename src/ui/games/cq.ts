import type { CharId } from '../../data/characters';
import { CQ, CQ_CONF, CQ_NAME, type QuizState, type QuizView, type QuizMove } from '../../matches/cq';
import { CATEGORIES, CATEGORY_NAMES, QUESTIONS, type Question } from '../../matches/cq_questions';
import { tn } from '../../npc/speech';
import { face } from '../art';
import { button, closeX, h, type Child } from '../dom';
import type { MatchUi } from '../matchui';
import './cq.css';
export const CQ_COLORS = ['#e88288', '#8ab9f4', '#89d6aa'];
export const CQ_TEAMS = ['赤', '青', '緑'];
export const digits = ['①', '②', '③', '④'];
const num = (n: number) => Number.isInteger(n) ? String(n) : n.toLocaleString('ja-JP', {
  maximumFractionDigits: 2
});
function icon(name: string, x: number, y: number): string {
  const pre = `<g transform="translate(${x} ${y})" stroke="#ecd8ab" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">`;
  const shapes: Record<string, string> = {
    '鍵': '<circle cx="-9" cy="-6" r="9" fill="none"/><path d="M-2 1L18 20M9 11L15 5M14 16L20 10"/>',
    '本': '<path d="M-20-19H13L21-12V22H-20Z" fill="#516d88"/><path d="M-13-19V22M-8-10H9M-8-2H12"/>',
    '時計': '<circle r="23" fill="#1c3045"/><path d="M0-15V0L12 8"/><circle r="2" fill="#ecd8ab"/>',
    '封筒': '<rect x="-25" y="-16" width="50" height="32" rx="2" fill="#5c5267"/><path d="M-25-16L0 3L25-16"/>',
    'カップ': '<path d="M-17-18H13V18Q-2 28-17 18Z" fill="#789db8"/><path d="M13-12Q34-12 29 3Q27 12 13 10" fill="none"/>',
    '王冠': '<path d="M-24-16L-14-3L0-24L14-3L24-16L18 19H-18Z" fill="#a98443"/>',
    '帆船': '<path d="M-27 10H26L16 23H-15ZM0-25V9M-3-23L-21 5H-3M4-19L22 5H4" fill="#7e9dad"/>',
    '白い鳥': '<path d="M-27 0Q-15-25 0-5Q17-24 28-8Q12-7 5 10Q-6 22-12 5Z" fill="#f7f2e6"/>',
    '赤い花': '<circle cy="-14" r="12" fill="#c45767"/><circle cx="-12" cy="-1" r="12" fill="#c45767"/><circle cx="12" cy="-1" r="12" fill="#c45767"/><path d="M0 7V28M0 21L15 14" stroke="#80b896"/>'
  };
  return pre + (shapes[name] ?? '<circle r="18" fill="#7c91a6"/>') + '</g>';
}
function emblem(v: number[], x: number, y: number): string {
  const peaks = v[0],
    points = Array.from({
      length: peaks * 2 - 1
    }, (_, i) => `${-32 + i * 64 / (peaks * 2 - 2)},${i % 2 ? 0 : -23}`).join(' ');
  return `<g transform="translate(${x} ${y})" stroke="#d8bc7d" stroke-width="3"><polygon points="-27,23 ${points} 27,23" fill="#a07b39"/><circle cy="10" r="7" fill="${v[1] ? '#d65a66' : '#6bb5f4'}"/><path d="M-22 38L22 ${v[2] ? 66 : 38}M-22 66L22 ${v[2] ? 38 : 66}"/><circle cx="-22" cy="38" r="5" fill="none"/><circle cx="-22" cy="66" r="5" fill="none"/></g>`;
}
function roomScene(values: string[], x: number): string {
  const time = values[2].split(':').map(Number),
    a = (time[0] % 12 + time[1] / 60) * Math.PI / 6 - Math.PI / 2,
    b = time[1] * Math.PI / 30 - Math.PI / 2;
  return `<g transform="translate(${x} 15)"><rect width="245" height="175" rx="8" fill="#26394c"/><path d="M15 18H80V105H15Z" fill="#111e31"/><path d="M15 18H43V105L20 92Z M80 18H52V105L75 92Z" fill="${values[0] === '青' ? '#587fa7' : '#a25d6d'}"/><path d="M100 110H225" stroke="#c3a878" stroke-width="6"/>${Array.from({
    length: Number(values[1])
  }, (_, i) => `<rect x="${108 + i * 20}" y="65" width="14" height="42" fill="${['#b57474', '#7a9db0', '#bfad79'][i % 3]}"/>`).join('')}<circle cx="170" cy="33" r="23" fill="#eee2c7"/><path d="M170 33L${170 + Math.cos(a) * 12} ${33 + Math.sin(a) * 12}M170 33L${170 + Math.cos(b) * 18} ${33 + Math.sin(b) * 18}" stroke="#1a293b" stroke-width="3"/><path d="M140 129H188V148H140ZM188 112V163M145 148V163" stroke="#cbb585" stroke-width="7" fill="none"/></g>`;
}
export function quizScene(q: Pick<Question, 'id' | 'task'>): HTMLElement {
  const t = q.task,
    wrap = h('div', {
      class: 'cq-scene'
    });
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 560 220');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', '問題の図');
  let content = '';
  if (t.kind === 'lookup') {
    if (q.id === 'memory1') content = t.rows.map((r, i) => {
      const x = 145 + i % 2 * 270,
        y = 62 + Math.floor(i / 2) * 110;
      const color: Record<string, string> = {
        '赤': '#c86070',
        '青': '#6b9ed2',
        '白': '#e7e3d9',
        '緑': '#6eae8c'
      };
      return `<rect x="${x - 115}" y="${y - 44}" width="230" height="97" rx="10" fill="#293e51"/><text x="${x - 95}" y="${y - 23}" fill="#e8dbbc" font-size="14">${r[0]}</text><path d="M${x - 65} ${y - 12}h38v35q-19 12-38 0z" fill="${color[r[1]]}"/>` + icon(r[2], x + 45, y + 5);
    }).join('');else content = t.rows.map((r, i) => {
      const n = t.rows.length,
        x = 280 + (i - (n - 1) / 2) * (520 / n);
      return `<rect x="${x - 43}" y="20" width="86" height="175" rx="8" fill="#293e51" stroke="#bda56d"/>${q.id === 'memory3' ? `<text x="${x}" y="52" text-anchor="middle" fill="#eee2c7" font-size="21">${r[0]}番目 · ${r[1]}</text>` : ''}${icon(r[r.length - 1], x, 112)}`;
    }).join('');
  } else if (t.kind === 'missing') content = `<text x="140" y="25" fill="#eee2c7" text-anchor="middle">実物の机</text><text x="420" y="25" fill="#eee2c7" text-anchor="middle">鏡の中</text><rect x="15" y="40" width="250" height="155" rx="8" fill="#384353"/><rect x="295" y="40" width="250" height="155" rx="8" fill="#31465c" stroke="#c8b17f" stroke-width="6"/>${t.left.map((x, i) => icon(x, 67 + i % 2 * 140, 88 + Math.floor(i / 2) * 75)).join('')}${t.right.map((x, i) => icon(x, 347 + i % 2 * 140, 88 + Math.floor(i / 2) * 75)).join('')}`;else if (t.kind === 'unchanged') content = roomScene(t.left, 20) + roomScene(t.right, 295);else if (t.kind === 'emblem') content = `<text x="65" y="30" fill="#eee2c7" text-anchor="middle">見本</text>${emblem(t.reference, 65, 83)}${t.variants.map((v, i) => `<text x="${190 + i * 103}" y="30" fill="#eee2c7" text-anchor="middle">${digits[i]}</text>${emblem(v, 190 + i * 103, 83)}`).join('')}`;
  svg.innerHTML = content;
  wrap.append(svg);
  return wrap;
}
export type CqWindow = 'answer' | 'talk' | 'hint' | null;
export function renderCq(v: QuizView, ui: MatchUi): {
  main: Child;
  side?: Child;
} {
  const s = ui.slot.state as QuizState,
    g = v.team,
    me = v.me,
    p = me ? v.p[me] : null;
  const submit = (m: QuizMove) => ui.submit(m);
  const command = (which: CqWindow) => {
    ui.local.cqWindow = which;
    ui.rerender();
  };
  const fastForward = () => {
    const fn = ui.local.cqFastForward;
    if (typeof fn === 'function') fn();
  };
  const person = (id: CharId) => h('div', {
    class: 'cq-person'
  }, face(id), h('b', null, ui.name(id)));
  const opinion = (id: CharId) => v.p[id].choice === null ? '考え中' : `${tn(`cq.npc.${id}.opinion`, id, {
    choice: digits[v.p[id].choice!]
  })} ${v.p[id].confidence > .75 ? '［自信あり］' : '［迷いあり］'}`;
  let content: Child;
  if (v.phase === 'forming') content = h('div', {
    class: 'cq-formation'
  }, h('h2', null, '3人のチームを作る'), h('p', null, 'ホールで仲間に近づいて誘うか、届いた誘いに返答してください。'), ...v.formation!.groups.map(ids => h('div', {
    class: 'cq-party'
  }, ids.map(person), h('b', null, `${ids.length}/3`))));else if (v.phase === 'entry') content = h('div', null, h('h2', null, '受付の奥から、第1室へ'), ...s.teams.map((t, i) => h('div', {
    class: 'cq-party'
  }, h('b', {
    style: `color:${CQ_COLORS[i]}`
  }, CQ_TEAMS[i] + 'チーム'), t.ids.map(person))));else if (v.phase === 'done') content = h('div', null, h('h2', null, '個人順位'), h('div', {
    class: 'cq-result-grid'
  }, ...CQ.ranking(s).map((ids, i) => h('div', {
    class: 'cq-result-card'
  }, h('b', null, `${i + 1}位`), person(ids[0]), h('span', null, `${s.p[ids[0]].correct}/10問`), h('strong', null, `${num(v.scores[ids[0]])}点`)))), h('small', null, '同じ正解数は同額。個人得点の同点はアセンブル優先順位。'));else if (!g || !p) content = h('p', null, '競技進行中');else if (g.step === 'waiting') content = h('div', null, h('h2', null, 'スクリーンで問題を選びましょう'), h('p', null, '画面を閉じて部屋のスクリーンを操作してください。'));else if (g.step === 'bulletin') content = h('div', {
    class: 'cq-bulletin'
  }, h('h2', null, '第5室 · チーム進捗速報'), h('p', null, '全チームの第4問終了時点'), h('div', {
    class: 'cq-score-grid'
  }, ...(v.bulletin ? v.bulletin.map((n, i) => h('div', {
    style: `--team:${CQ_COLORS[i]}`
  }, h('b', null, `${CQ_TEAMS[i]}チーム`), h('strong', null, `${n} / 4問`))) : [h('p', null, 'ほかのチームは第4問に挑戦中です。')])), h('div', {
    class: 'cq-actions'
  }, !v.bulletin ? button('ほかのチームを早送り', fastForward) : null, button('第5問へ', () => submit({
    t: 'next'
  }), {
    kind: 'primary',
    disabled: !v.bulletin
  })));else if (g.step === 'category') content = h('div', {
    class: 'cq-category'
  }, h('h2', null, '挑戦するカテゴリを選びましょう'), h('div', {
    class: 'cq-options'
  }, CATEGORIES.map(c => button(`${CATEGORY_NAMES[c]}　残り${3 - g.used[c]}問`, () => submit({
    t: 'category',
    category: c
  }), {
    disabled: g.used[c] >= 3,
    cls: p.categories === c ? 'selected' : ''
  }))), h('div', {
    class: 'cq-mates'
  }, ...g.ids.filter(id => id !== me).map(id => h('div', {
    class: 'cq-opinion'
  }, person(id), h('span', null, v.p[id].categories ? `${CATEGORY_NAMES[v.p[id].categories!]}に挑戦したい` : '考え中')))), h('small', null, `多数決。同票は今回の代表 ${ui.name(g.ids[g.room % 3])} が優先。`));else if (g.step === 'memorize') content = h('div', {
    class: 'cq-memory'
  }, h('h2', null, '画像を覚えてください'), h('p', null, `あと${Math.max(0, Math.ceil((v.question!.previewMs - (v.t - g.at)) / 1000))}秒。質問は画像が消えた後に表示します。`), quizScene(v.question!));else if (g.step === 'answer') {
    const q = v.question!;
    content = h('div', {
      class: 'cq-problem'
    }, h('h2', null, q.title), h('p', {
      class: 'cq-question'
    }, q.prompt), h('div', {
      class: 'cq-evidence'
    }, q.category === 'observation' ? quizScene(q) : null, ...q.facts.map(x => h('p', null, x))), h('div', {
      class: 'cq-choice-strip'
    }, ...q.options.map((x, i) => h('span', {
      class: `${g.eliminated.includes(i) ? 'eliminated' : ''} ${p.choice === i ? 'selected' : ''}`
    }, `${digits[i]} ${g.eliminated.includes(i) ? '除外' : x}`))), h('footer', {
      class: 'cq-command-bar'
    }, h('span', null, p.choice === null ? 'あなたの回答：未選択' : `あなたの回答：${digits[p.choice]}${p.locked ? '（確定）' : ''}`), button('回答する', () => command('answer'), {
      kind: 'primary'
    }), button('相談する', () => command('talk')), button(g.request?.to === me ? 'メダル（依頼あり）' : 'メダル', () => command('hint'))));
  } else if (g.step === 'doors') content = h('div', null, h('h2', null, `チーム回答：${digits[g.selected!]}`), h('p', null, '開いた扉まで歩いて入ってください。'));else if (g.step === 'feedback') {
    const r = g.history.at(-1)!,
      q = QUESTIONS.find(q => q.id === r.question)!;
    content = h('div', {
      class: `cq-feedback ${r.correct ? 'correct' : ''}`
    }, h('h2', null, r.correct ? '正解' : '不正解'), h('p', null, `チーム回答 ${digits[r.choice]} ／ 正解 ${digits[r.solution]} ${q.options[r.solution]}`), h('p', null, q.explanation), h('div', {
      class: 'cq-personal-results'
    }, ...g.ids.map((id, i) => h('div', null, person(id), h('span', null, `${r.answers[i] === null ? '未回答' : digits[r.answers[i]!]} ${r.answers[i] === r.solution ? '正解' : '不正解'} · 累計${v.p[id].correct}問`)))), button(g.room === 9 ? '競技を終了' : '次の部屋へ', () => submit({
      t: 'next'
    }), {
      kind: 'primary'
    }));
  } else content = h('div', null, h('h2', null, '全10問終了'), h('p', null, 'ほかのチームの回答を集計しています。'), h('div', {
    class: 'cq-score-grid'
  }, ...v.progress.map((x, i) => h('div', null, `${CQ_TEAMS[i]}チーム：${Math.min(10, x.room)}問終了`))), button('ほかのチームを早送り', fastForward));
  let modal: Child = null;
  const which = ui.local.cqWindow as CqWindow;
  if (which && g?.step === 'answer' && p) {
    let detail: Child;
    let title: string;
    if (which === 'answer') {
      title = '回答を選ぶ';
      detail = h('div', null, h('div', {
        class: 'cq-options'
      }, v.question!.options.map((x, i) => button(`${digits[i]} ${g.eliminated.includes(i) ? '除外' : x}`, () => submit({
        t: 'answer',
        choice: i
      }), {
        disabled: p.locked || g.eliminated.includes(i),
        cls: p.choice === i ? 'selected' : ''
      }))), h('div', {
        class: 'cq-votes'
      }, ...g.ids.map(id => h('span', null, `${ui.name(id)}：${v.p[id].choice === null ? '考え中' : digits[v.p[id].choice!]}${v.p[id].locked ? ' ✓' : ''}`))), h('div', {
        class: 'cq-actions'
      }, button(p.locked ? '個人回答は確定済み' : '個人回答を確定', () => submit({
        t: 'lock'
      }), {
        disabled: p.locked || p.choice === null
      }), button('チーム回答を確定して扉へ', () => submit({
        t: 'confirm'
      }), {
        kind: 'primary',
        disabled: !g.ids.every(id => v.p[id].locked)
      })));
    } else if (which === 'talk') {
      title = '仲間と相談';
      detail = h('div', null, h('div', {
        class: 'cq-consult'
      }, ...g.ids.filter(id => id !== me).map(id => h('div', {
        class: 'cq-opinion'
      }, person(id), h('p', null, opinion(id))))), h('p', null, `今回の代表は${ui.name(g.ids[g.room % 3])}。意見が分かれたら、条件と図をもう一度確認しましょう。`), button('回答を選ぶ', () => command('answer'), {
        kind: 'primary'
      }));
    } else {
      title = 'メダルでヒント';
      const request = g.request;
      detail = h('div', null, h('p', null, `メダル1個で不正解を1つ消します。所持：${ui.state.actors[me!].pieces}個`), request?.to === me ? h('div', {
        class: 'cq-request'
      }, h('p', null, `${ui.name(request.from)}「${request.from === 'hero' ? 'メダルを使ってもらえますか？' : tn(`cq.npc.${request.from}.request`, request.from)}」`), h('div', {
        class: 'cq-actions'
      }, button('1個使う', () => submit({
        t: 'replyHint',
        yes: true
      }), {
        disabled: ui.state.actors[me!].pieces < 1
      }), button('断る', () => submit({
        t: 'replyHint',
        yes: false
      })))) : h('div', {
        class: 'cq-hint-options'
      }, button('自分のメダルを1個使う', () => submit({
        t: 'hint'
      }), {
        disabled: p.locked || g.hintUsed || v.paymentPending || ui.state.actors[me!].pieces < 1
      }), ...g.ids.filter(id => id !== me).map(id => button(`${ui.name(id)}に使用を頼む`, () => submit({
        t: 'ask',
        to: id
      }), {
        disabled: p.locked || g.hintUsed || !!request || v.paymentPending || v.p[id].locked || g.rejected.includes(id)
      }))), h('small', null, g.hintUsed ? 'この問題のヒントは使用済みです。' : request ? `${ui.name(request.to)}に依頼中です。` : '仲間は依頼を断ることもあります。'));
    }
    modal = h('div', {
      class: 'cq-modal-shade'
    }, h('section', {
      class: 'cq-command-window',
      'data-command': which
    }, h('header', null, h('b', null, title), closeX('問題に戻る', () => command(null))), h('div', {
      class: 'cq-command-content'
    }, detail)));
  }
  return {
    main: h('section', {
      class: 'cq-panel'
    }, h('header', null, h('b', null, CQ_NAME), h('span', null, g ? `第${Math.min(10, g.room + 1)}室 / 10` : '9人・3チーム'), ui.hallBack ? closeX('閉じる', () => ui.hallBack?.()) : null), h('main', {
      class: 'cq-content'
    }, content), modal)
  };
}
export function quizLeft(v: QuizView) {
  const g = v.team;
  if (!g) return 0;
  return Math.max(0, (g.step === 'category' ? CQ_CONF.provisional.categoryMs : g.step === 'memorize' ? v.question!.previewMs : g.step === 'answer' ? CQ_CONF.provisional.answerMs : 0) - (v.t - g.at));
}
