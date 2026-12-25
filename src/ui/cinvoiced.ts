/**
 * 新クラウン・インサイト（DAY1 のクラウン・マッチ）のスライド式の説明（2026-12-03 本人「アセンブル・ゲートのように」）。
 * 1 枚に 1 つのことだけ。台詞（オブザーバー）は locales の sl.cin.*.v。声が届くまでは字幕だけで進む（voicetut.ts）。
 * 12-04 作り直し（お題 1 つに答え 3 つ・保留・最終回答・端末の個別チャット。本人「端末を受け取るとかになったから、説明とボイスの変更が必要では」）：
 *   題 → くじで 3 チームと端末 → お題に答え 3 つ（ヒントはチームごと）→ 答えごとに投票で確定 → 保留 → 最終回答
 *   → 長い答え・早い段ほど高得点 → 点はチームで分ける → ヒントを先に買う → 端末の個別チャット → ほかのチームと会う → 練習。
 * 声：題・分ける・ヒント・練習は 12-03 の収録のまま（文が変わらない）。ほかは録り直し待ち（tutorial_voice.json から外し、字幕だけ）。
 * 12-18 作り直し（本人の通し「個別チャットはもう無いのに説明に残っている」）：端末の個別チャットの段を消し、今の進め方に合わせた：
 *   題 → くじで 3 チーム → お題に答え 3 つ → 3 人の賛成で答えが決まる → 後回し → ラウンドごとに回答 → 長い答え・早いラウンドほど高得点
 *   → 点はチームで分ける（そろわなければ賛成の多い案）→ ヒントを先に買う → ほかのチームの人を呼び出す → 練習。
 *   声：題・くじ（端末の文を切った）・お題・点（「同時に発表」の文を切った）・分ける・ヒントは収録のまま。決める・後回し・回答・呼び出す・練習は録り直しまで字幕だけ（docs/voice/cin_slides_1218.md）。
 * 例の問題は説明だけの物（本番の問題集には無い組み合わせ）。数値は data/cin.json が正。
 * 12-25：受付で買えるのは「ほかのチームのヒント」（正解の発表で照合）。前の「次のヒントを先に買う」の文と声を外した（録り直しまで字幕だけ）。
 */
import { Sound } from '../audio/audio';
import CONF from '../data/cin.json';
import { ALL_IDS } from '../data/characters';
import { getLang, t } from '../i18n/i18n';
import { face } from './art';
import { button, h } from './dom';
import { laneName } from './games/cinshow';
import { arrow, big, card, col, row, slIcon, titleCard } from './slidekit';
import { focus, type TutCtx, type VoicedGuide } from './voicetut';

const AP = CONF.approved;
const TEAMS = ['A', 'B', 'C'] as const;
const teamCls = (k: string) => `cin-${k.toLowerCase()}`;
const hl = (root: ParentNode, sel: string | null) => focus(root, sel, 'cgv-hl');

/** 説明の例（日本語・英語で別の言葉）。lanes：答え 3 つの長さ。stages：①の答えの段階ごとの伏せ字と、その段階で増えるヒント。other：受付で買う、ほかのチームのヒント */
function example() {
  return getLang() === 'en'
    ? { topic: 'Summer', lanes: [4, 6, 8], stages: [{ mask: '○○○○', hint: 'Fruit' }, { mask: '○○○○', hint: 'Green' }, { mask: '○○○○', hint: 'Citrus' }], other: 'Drinks', answer: 'LIME', cands: ['LIME', 'PLUM', 'PEAR', 'KIWI'], leads: ['LIME', 'MELONS', null] }
    : { topic: '夏', lanes: [4, 6, 8], stages: [{ mask: '○○○○', hint: '花' }, { mask: '○○○○', hint: '黄色' }, { mask: '○○○○', hint: '背が高い' }], other: '種', answer: 'ひまわり', cands: ['ひまわり', 'あさがお', 'たんぽぽ', 'コスモス'], leads: ['ひまわり', 'とうもろこし', null] };
}

const maskEl = (mask: string) => h('div', { class: 'cin-mask sl-mask' }, [...mask].map((c) => h('span', { class: `tile${c === '○' ? '' : ' open'}` }, c === '○' ? '' : c)));
const hintEl = (n: number, text: string) => h('span', { class: 'cin-hint' }, h('b', null, String(n)), text);
const teamTag = (k: string) => h('span', { class: `cin-team ${teamCls(k)}` }, t('cin.teamTag', { team: k }));
const LP = AP.lanePoints as number[][];
/** 答えの札の見出し（①4文字 など。相談の画面のタブと同じ言い方） */
const laneHead = (l: number, len: number) => h('b', { class: 'sl-lane-n' }, laneName(l, len));
/** 例の 12 人（大会の参加者。足りなければ全員から。主人公が先頭） */
function cast(ctx: TutCtx): string[] {
  const base = (ctx.players?.length ? ctx.players : ALL_IDS) as string[];
  const list = base.includes('hero') ? ['hero', ...base.filter((x) => x !== 'hero')] : [...base];
  for (const id of ALL_IDS) if (list.length < AP.players && !list.includes(id)) list.push(id);
  return list.slice(0, AP.players);
}

export function cinVoiced(ctx: TutCtx = {}): VoicedGuide {
  const ids = cast(ctx);
  const ex = example();
  const team = ids.slice(0, AP.teamSize);
  return {
    get name() { return t('eng.cin.name'); },
    bg: 'cin',
    plainHead: true,
    steps: [
      {
        id: 'title', title: t('sl.cin.title.t'), text: t('sl.cin.title.v'),
        build: () => ({ el: titleCard(t('eng.cin.name'), 'CROWN INSIGHT', undefined, 'cin') }),
      },
      {
        // くじで 3 チーム。顔がくじの順にチームの札へ移る（主人公は A）
        id: 'teams', title: t('sl.cin.teams.t'), text: t('sl.cin.teams.v'),
        build: () => {
          const pool = h('div', { class: 'sl-pool' }, ids.map((id) => face(id, `sl-face${id === 'hero' ? ' me' : ''}`)));
          const boxes = TEAMS.map((k) => card(`sl-team ${teamCls(k)}`, k, teamTag(k), h('div', { class: 'sl-team-faces' })));
          const el = col('sl-teams',
            row('', card('gold sl-lot', 'lot', slIcon('lottery', 'participant_list'), h('b', null, t('sl.cin.teams.lot'))), arrow(), pool),
            row('', ...boxes),
            row('sl-notes', big(String(AP.teamSize), t('sl.cin.teams.size'), 'gold', 'size'), card('', 'keep', h('b', null, t('sl.cin.teams.keep')))));
          const deal = () => {
            const faces = [...pool.children] as HTMLElement[];
            faces.forEach((f, i) => setTimeout(() => { if (!el.isConnected) return; boxes[i % TEAMS.length].querySelector('.sl-team-faces')!.append(f); f.classList.add('pop'); }, i * 140));
          };
          return { el, cues: [{ at: 0.02, run: () => hl(el, '[data-f="lot"]') }, { at: 0.16, run: () => { deal(); hl(el, '.sl-team'); } }, { at: 0.64, run: () => hl(el, '[data-f="keep"], [data-f="size"]') }] };
        },
      },
      {
        // お題 1 つに答え 3 つ（短い・中くらい・長い）。ラウンドごとにヒントが増える（伏せ字は開かない。例も開けない）。ヒントはチームごとに違う
        id: 'puzzle', title: t('sl.cin.puzzle.t'), text: t('sl.cin.puzzle.v'),
        build: () => {
          const lanes = ex.lanes.map((len, l) => card('sl-lane', `l${l}`, laneHead(l, len), maskEl('○'.repeat(len))));
          const stages = ex.stages.map((x, i) => card('sl-stage sm', `s${i}`, h('b', { class: 'sl-stage-n' }, t('sl.cin.stage', { n: i + 1 })), maskEl(x.mask), h('div', { class: 'cin-hints sl-hints' }, hintEl(i + 1, x.hint))));
          const el = col('sl-puzzle',
            row('', card('gold sl-topic', 'topic', slIcon('three_answers', 'participant_list'), h('b', null, t('sl.cin.puzzle.topic', { name: ex.topic }))), col('sl-lanes', ...lanes), card('', 'own', slIcon('teams', 'participant_list'), h('b', null, t('sl.cin.puzzle.own')), h('small', null, t('sl.cin.puzzle.ownNote')))),
            row('', ...stages.flatMap((c, i) => (i ? [arrow(), c] : [c]))));
          return { el, cues: [{ at: 0.02, run: () => hl(el, '[data-f="topic"]') }, { at: 0.28, run: () => hl(el, '.sl-lane') }, { at: 0.72, run: () => hl(el, '.sl-stage') }, { at: 0.86, run: () => hl(el, '[data-f="own"]') }] };
        },
      },
      {
        // 答えごとに：候補 → 賛成・反論 → 4 人のうち 3 人がはっきり賛成で答えが決まる（回答の前なら差し替えられる）
        id: 'decide', title: t('sl.cin.decide.t'), text: t('sl.cin.decide.v'),
        build: () => {
          const cand = (w: string, s: number, o: number) => h('div', { class: 'sl-cand' }, h('b', null, w), h('small', { class: 'ok' }, t('sl.cin.decide.support', { n: s })), o ? h('small', { class: 'ng' }, t('sl.cin.decide.object', { n: o })) : null);
          const el = col('',
            row('sl-flow',
              card('', 'propose', slIcon('debate', 'rumor'), laneHead(0, ex.lanes[0]), h('b', null, t('sl.cin.decide.propose')), h('div', { class: 'col', style: 'gap:6px' }, cand(ex.cands[0], 2, 0), cand(ex.cands[2], 1, 1))),
              arrow(),
              card('', 'debate', slIcon('truth_lie', 'trust'), h('b', null, t('sl.cin.decide.debate')), h('div', { class: 'sl-facesrow' }, team.map((id) => face(id, 'sl-face sm')))),
              arrow(),
              card('', 'vote', h('b', null, t('sl.cin.decide.vote')), h('small', null, t('sl.cin.decide.voteNote')), h('div', { class: 'sl-pips' }, team.map((id, i) => h('div', { class: `sl-pip${i < team.length - 1 ? ' on' : ''}` }, face(id, 'sl-face sm'))))),
              arrow(),
              card('gold', 'answer', h('b', null, t('sl.cin.decide.answer')), h('span', { class: 'sl-answer' }, ex.answer))),
            h('div', { class: 'cer-note sl-cap', 'data-f': 'once' }, t('sl.cin.decide.once')));
          return { el, cues: [{ at: 0.02, run: () => hl(el, '[data-f="propose"]') }, { at: 0.3, run: () => hl(el, '[data-f="debate"]') }, { at: 0.45, run: () => hl(el, '[data-f="vote"]') }, { at: 0.62, run: () => hl(el, '[data-f="answer"]') }, { at: 0.8, run: () => hl(el, '[data-f="once"]') }] };
        },
      },
      {
        // 後回し：決めきれない答えは置いて、ほかの答えから相談する。ヒントはラウンドごとに増えるが、遅いラウンドで当てるほど点は下がる
        id: 'hold', title: t('sl.cin.hold.t'), text: t('sl.cin.hold.v'),
        build: () => {
          const el = col('',
            row('sl-flow',
              card('', 'now', laneHead(0, ex.lanes[0]), h('b', { class: 'sl-stage-n' }, t('sl.cin.stage', { n: 1 })), maskEl(ex.stages[0].mask), h('div', { class: 'cin-hints sl-hints' }, hintEl(1, ex.stages[0].hint))),
              arrow(),
              card('sl-holdcard', 'hold', h('b', null, t('sl.cin.hold.pick'))),
              arrow(),
              card('', 'next', laneHead(1, ex.lanes[1]), maskEl('○'.repeat(ex.lanes[1])))),
            row('sl-notes sl-ladder', big(String(LP[0][0]), t('sl.cin.stage', { n: 1 }), 'gold', 'p0'), arrow(), big(String(LP[0][1]), t('sl.cin.stage', { n: 2 }), '', 'p1'),
              card('ng', 'last', h('b', null, t('sl.cin.hold.last')))));
          return { el, cues: [{ at: 0.02, run: () => hl(el, '[data-f="now"]') }, { at: 0.18, run: () => hl(el, '[data-f="hold"]') }, { at: 0.42, run: () => hl(el, '[data-f="next"]') }, { at: 0.58, run: () => hl(el, '[data-f="p0"], [data-f="p1"]') }, { at: 0.8, run: () => hl(el, '[data-f="last"]') }] };
        },
      },
      {
        // ラウンドごとに回答：チームの 3 人が押せば回答。○はその場で確定、×は次のラウンドでもう一度（最後のラウンドの×は 0 点）
        id: 'final', title: t('sl.cin.final.t'), text: t('sl.cin.final.v'),
        build: () => {
          // 赤は○（確定）、青は×（次のラウンドでもう一度）、緑はまだ決まっていない
          const mark = (l: number) => (l === 0 ? h('i', { class: 'sl-fin-m ok' }, '○') : l === 1 ? h('i', { class: 'sl-fin-m ng' }, '×') : null);
          const rows = ex.lanes.map((len, l) => h('div', { class: 'sl-fin-row' }, laneHead(l, len), ex.leads[l] ? h('span', { class: 'sl-answer' }, ex.leads[l]!) : h('span', { class: 'sl-blank' }, t('sl.cin.final.blank')), mark(l)));
          const pips = h('div', { class: 'sl-pips' }, team.map((id, i) => h('div', { class: `sl-pip${i < team.length - 1 ? ' on' : ''}` }, face(id, 'sl-face sm'))));
          const el = col('',
            row('sl-flow',
              card('gold sl-finbtn', 'btn', slIcon('final', 'crown'), h('b', null, t('sl.cin.final.btn'))),
              arrow(),
              card('', 'major', h('b', null, t('sl.cin.final.major')), pips),
              arrow(),
              card('', 'all', h('b', null, t('sl.cin.final.all')), h('div', { class: 'sl-fin' }, rows), h('small', { class: 'sl-fin-next' }, t('sl.cin.final.retry')))),
            h('div', { class: 'cer-note sl-cap', 'data-f': 'rest' }, t('sl.cin.final.rest')));
          return { el, cues: [{ at: 0.02, run: () => hl(el, '[data-f="btn"]') }, { at: 0.22, run: () => hl(el, '[data-f="major"]') }, { at: 0.45, run: () => hl(el, '[data-f="all"]') }, { at: 0.8, run: () => hl(el, '[data-f="rest"]') }] };
        },
      },
      {
        // 回答するとすぐ○×（ほかのチームの○×も壁に）。長い答えほど・早いラウンドほど高い点。外れは 0 点・減点なし
        id: 'points', title: t('sl.cin.points.t'), text: t('sl.cin.points.v'),
        build: () => {
          const verdict = card('', 'same', h('b', null, t('sl.cin.points.same')), h('div', { class: 'sl-verdict' },
            TEAMS.map((k, i) => h('div', { class: `sl-vd ${teamCls(k)}` }, teamTag(k), h('i', { class: i === 1 ? 'ng' : 'ok' }, i === 1 ? '×' : '○')))));
          const table = h('div', { class: 'sl-ptable', 'data-f': 'table' },
            h('div', { class: 'sl-pt-row head' }, h('span', null, ''), ...LP[0].map((_, j) => h('span', null, t('sl.cin.stage', { n: j + 1 })))),
            ...LP.map((r, l) => h('div', { class: `sl-pt-row l${l}` }, h('span', { class: 'sl-pt-l' }, laneHead(l, ex.lanes[l] ?? 0), ex.lanes[l] ? h('small', null, t('sl.cin.len', { n: ex.lanes[l] })) : null), ...r.map((v, j) => h('b', { class: `p${j}` }, String(v))))));
          const el = col('', row('', verdict, arrow(), card('', undefined, slIcon('points_down', 'rank'), table), big('0', [t('sl.cin.points.miss'), h('br'), t('sl.cin.points.noMinus')], 'out', 'miss')));
          return { el, cues: [{ at: 0.04, run: () => hl(el, '.sl-pt-row.l2') }, { at: 0.36, run: () => hl(el, '.sl-pt-row .p0') }, { at: 0.7, run: () => hl(el, '[data-f="miss"]') }] };
        },
      },
      {
        // 点はチームで分ける：全員の賛成で決まる。そろわなければ 3 人以上が賛成した案、無ければ答えを当てた人に少し多め。順位は個人の合計
        id: 'split', title: t('sl.cin.split.t'), text: t('sl.cin.split.v'),
        build: () => {
          const pool = LP[0][0] + LP[1][1];
          const even = team.map((_, i) => Math.floor(pool / team.length) + (i < pool % team.length ? 1 : 0));
          const bonus = Math.round(pool / 4);
          const rest = pool - bonus;
          const lead = team.map((_, i) => Math.floor(rest / team.length) + (i < rest % team.length ? 1 : 0) + (i === 0 ? bonus : 0));
          const share = (vals: number[], mark?: number) => h('div', { class: 'sl-share' }, team.map((id, i) => h('div', { class: `sl-sh${mark === i ? ' lead' : ''}` }, face(id, 'sl-face sm'), h('b', null, String(vals[i] ?? 0)))));
          const el = col('',
            row('',
              big(String(pool), t('sl.cin.split.pool'), 'gold', 'total'), arrow(),
              col('sl-splits',
                card('ok', 'agree', h('b', null, t('sl.cin.split.agree')), share(even)),
                card('', 'timeout', h('b', null, t('sl.cin.split.timeout')), share(lead, 0)))),
            row('sl-notes', card('gold', 'rank', slIcon('split', 'rank'), h('b', null, t('sl.cin.split.rank'))), card('', 'tie', h('small', null, t('sl.cin.split.tie')))));
          return { el, cues: [{ at: 0.02, run: () => hl(el, '[data-f="total"]') }, { at: 0.3, run: () => hl(el, '[data-f="agree"]') }, { at: 0.55, run: () => hl(el, '[data-f="timeout"]') }, { at: 0.78, run: () => hl(el, '[data-f="rank"]') }] };
        },
      },
      {
        // 受付で 1 メダル → ほかのチームのヒントを 1 つ、自分だけ読む → 仲間に報告（本当でも嘘でも）→ 正解の発表で照合・信用度
        id: 'hint', title: t('sl.cin.hint.t'), text: t('sl.cin.hint.v'),
        build: () => {
          const credit = AP.credit.initial;
          const el = col('',
            row('sl-flow',
              card('gold', 'buy', slIcon('hint', 'piece_gold'), h('b', null, t('sl.cin.hint.buy', { n: AP.hintCost }))),
              arrow(),
              card('sl-secret', 'secret', slIcon('hint', 'secret'), h('b', null, t('sl.cin.hint.secret')), hintEl(1, ex.other)),
              arrow(),
              card('', 'report', slIcon('truth_lie', 'rumor'), h('b', null, t('sl.cin.hint.report')), h('span', { class: 'sl-bubble' }, t('sl.cin.hint.reportLine')), h('small', null, t('sl.cin.hint.trueLie')))),
            row('', card('', 'check', h('b', null, t('sl.cin.hint.check'))), arrow(),
              card('sl-creditbox', 'credit', slIcon('credit', 'trust'), h('b', null, t('sl.cin.hint.credit')),
                h('div', { class: 'cin-credit sl-credit' }, h('i', { style: `width:${credit}%` }), h('small', null, String(credit))),
                h('div', { class: 'sl-updown' }, h('span', { class: 'ok' }, `▲ ${t('sl.cin.hint.up')}`), h('span', { class: 'ng' }, `▼ ${t('sl.cin.hint.down')}`)))));
          return { el, cues: [{ at: 0.02, run: () => hl(el, '[data-f="buy"], [data-f="secret"]') }, { at: 0.4, run: () => hl(el, '[data-f="report"]') }, { at: 0.72, run: () => hl(el, '[data-f="check"], [data-f="credit"]') }] };
        },
      },
      {
        // ほかのチームの人を呼び出す：会議室を出て扉を叩く・休憩にも会える。組む（答えを教え合う約束）、呼び出して教える（答え・案・1 文字・ヒント。嘘もあり）
        id: 'others', title: t('sl.cin.others.t'), text: t('sl.cin.others.v'),
        build: () => {
          const el = col('',
            card('gold', 'where', h('b', null, t('sl.cin.others.where'))),
            row('',
              card('', 'deal', slIcon('lottery', 'contract'), h('b', null, t('sl.cin.others.deal')), h('small', null, t('sl.cin.others.dealNote'))),
              card('', 'letter', slIcon('one_letter', 'letter'), h('b', null, t('sl.cin.others.letter')), h('small', null, t('sl.cin.others.letterNote')))));
          return { el, cues: [{ at: 0.02, run: () => hl(el, '[data-f="where"]') }, { at: 0.5, run: () => hl(el, '[data-f="deal"]') }, { at: 0.85, run: () => hl(el, '[data-f="letter"]') }] };
        },
      },
      {
        // 練習：第 3 段階の伏せ字とヒントから、候補を 1 つ選んで回答（成績に関係しない）
        id: 'practice', title: t('sl.cin.practice.t'), text: t('sl.cin.practice.v'),
        build: () => {
          let done: () => void = () => undefined;
          const task = new Promise<void>((res) => { done = res; });
          const last = ex.stages[2];
          let pick: string | null = null;
          let solved = false;
          const msg = h('div', { class: 'sl-msg' });
          const cands = h('div', { class: 'cin-cands sl-cands' });
          const vote = button(t('sl.cin.practice.vote'), () => submit(), { kind: 'primary', disabled: true, cls: 'sl-vote' });
          const draw = () => cands.replaceChildren(...ex.cands.map((w) => {
            const b = h('button', { class: `cin-cand sl-candbtn${pick === w ? ' sel' : ''}`, type: 'button', disabled: solved }, h('b', null, w));
            b.addEventListener('click', () => { pick = w; Sound.se('chip'); vote.disabled = false; draw(); hl(fig, '.sl-vote'); });
            return b;
          }));
          const submit = () => {
            if (!pick || solved) return;
            if (pick === ex.answer) {
              solved = true;
              Sound.se('confirm');
              msg.className = 'sl-msg ok';
              msg.textContent = t('sl.cin.practice.ok', { n: LP[0][2] });
              vote.disabled = true;
              hl(fig, null);
              draw();
              setTimeout(done, 900);
            } else {
              Sound.se('error');
              msg.className = 'sl-msg ng';
              msg.textContent = t('sl.cin.practice.ng');
              pick = null;
              vote.disabled = true;
              draw();
              hl(fig, '.sl-candbtn');
            }
          };
          draw();
          const fig = col('sl-practice',
            row('', laneHead(0, ex.lanes[0]), h('b', { class: 'sl-stage-n' }, t('sl.cin.stage', { n: 3 })), maskEl(last.mask)),
            h('div', { class: 'cin-hints sl-hints' }, ex.stages.map((x, j) => hintEl(j + 1, x.hint))),
            cands, vote, msg);
          return { el: fig, task, final: true, prompt: t('sl.cin.practice.do'), cues: [{ at: 0, run: () => { if (!pick) hl(fig, '.sl-candbtn'); } }] };
        },
      },
    ],
  };
}

