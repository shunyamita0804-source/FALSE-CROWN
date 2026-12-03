/**
 * 新クラウン・インサイト（DAY1 のメインマッチ）のスライド式の説明（2026-12-03 本人「アセンブル・ゲートのように」）。
 * 1 枚に 1 つのことだけ。台詞（オブザーバー）は locales の sl.cin.*.v。声が届くまでは字幕だけで進む（voicetut.ts）。
 * 段階：題 → くじで 3 チーム → 同じ問題を段階ごとに → 会議室で 1 つに決める → 早いほど高得点 → 点はチームで分ける
 *       → ヒントを先に買う（報告は嘘でもいい・信用度）→ ほかのチームと → 練習（投票）。
 * 例の問題は説明だけの物（本番の問題集 cin_questions.json には無い言葉）。数値は data/cin.json が正。
 */
import { Sound } from '../audio/audio';
import CONF from '../data/cin.json';
import { ALL_IDS } from '../data/characters';
import { getLang, t } from '../i18n/i18n';
import { face } from './art';
import { button, h } from './dom';
import { arrow, big, card, col, row, slIcon, titleCard } from './slidekit';
import { focus, type TutCtx, type VoicedGuide } from './voicetut';

const AP = CONF.approved;
const TEAMS = ['A', 'B', 'C'] as const;
const teamCls = (k: string) => `cin-${k.toLowerCase()}`;
const hl = (root: ParentNode, sel: string | null) => focus(root, sel, 'cgv-hl');

/** 説明の例（日本語・英語で別の言葉）。stages：段階ごとの伏せ字と、その段階で増えるヒント */
function example() {
  return getLang() === 'en'
    ? { stages: [{ mask: '○○○○○', hint: 'Fruit' }, { mask: '○○○ON', hint: 'Yellow' }, { mask: 'L○○ON', hint: 'Sour' }], answer: 'LEMON', cands: ['LEMON', 'MELON', 'MANGO', 'PEACH'] }
    : { stages: [{ mask: '○○○', hint: '食べ物' }, { mask: '○○か', hint: '夏' }, { mask: 'す○か', hint: 'しま模様' }], answer: 'すいか', cands: ['すいか', 'みかん', 'すもも', 'いるか'] };
}

const maskEl = (mask: string) => h('div', { class: 'cin-mask sl-mask' }, [...mask].map((c) => h('span', { class: `tile${c === '○' ? '' : ' open'}` }, c === '○' ? '' : c)));
const hintEl = (n: number, text: string) => h('span', { class: 'cin-hint' }, h('b', null, String(n)), text);
const teamTag = (k: string) => h('span', { class: `cin-team ${teamCls(k)}` }, t('cin.teamTag', { team: k }));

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
  const pts = AP.teamPoints;
  const contrib = (CONF.options.contribution as Record<string, number[]>)[String(pts[0])] ?? [];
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
          return { el, cues: [{ at: 0.02, run: () => hl(el, '[data-f="lot"]') }, { at: 0.18, run: () => { deal(); hl(el, '.sl-team'); } }, { at: 0.7, run: () => hl(el, '[data-f="keep"], [data-f="size"]') }] };
        },
      },
      {
        // 同じ問題。段階ごとに伏せ字が開き、ヒントが増える
        id: 'puzzle', title: t('sl.cin.puzzle.t'), text: t('sl.cin.puzzle.v'),
        build: () => {
          const cols = ex.stages.map((s, i) => card('sl-stage', `s${i}`,
            h('b', { class: 'sl-stage-n' }, t('sl.cin.stage', { n: i + 1 })),
            maskEl(s.mask),
            h('div', { class: 'cin-hints sl-hints' }, ex.stages.slice(0, i + 1).map((x, j) => hintEl(j + 1, x.hint)))));
          const el = col('sl-puzzle',
            row('', ...cols.flatMap((c, i) => (i ? [arrow(), c] : [c]))),
            row('sl-notes', big(String(AP.questions), t('sl.cin.puzzle.q'), 'gold', 'q'), card('', 'same', slIcon('teams', 'participant_list'), h('b', null, t('sl.cin.puzzle.same')))));
          return { el, cues: [{ at: 0.02, run: () => hl(el, '[data-f="same"]') }, { at: 0.35, run: () => hl(el, '[data-f="s0"]') }, { at: 0.55, run: () => hl(el, '[data-f="s1"]') }, { at: 0.75, run: () => hl(el, '[data-f="s2"]') }] };
        },
      },
      {
        // 会議室で：候補 → 賛成・反論 → 秘密投票（全員 1 票）→ チームの答え 1 つ
        id: 'decide', title: t('sl.cin.decide.t'), text: t('sl.cin.decide.v'),
        build: () => {
          const team = ids.slice(0, AP.teamSize);
          const cand = (w: string, s: number, o: number) => h('div', { class: 'sl-cand' }, h('b', null, w), h('small', { class: 'ok' }, t('sl.cin.decide.support', { n: s })), o ? h('small', { class: 'ng' }, t('sl.cin.decide.object', { n: o })) : null);
          const el = row('sl-flow',
            card('', 'propose', slIcon('debate', 'rumor'), h('b', null, t('sl.cin.decide.propose')), h('div', { class: 'col', style: 'gap:6px' }, cand(ex.cands[0], 2, 0), cand(ex.cands[2], 1, 1))),
            arrow(),
            card('', 'debate', slIcon('truth_lie', 'trust'), h('b', null, t('sl.cin.decide.debate')), h('div', { class: 'sl-facesrow' }, team.map((id) => face(id, 'sl-face sm')))),
            arrow(),
            card('', 'vote', slIcon('vote_box', 'secret'), h('b', null, t('sl.cin.decide.vote')), h('small', null, t('sl.cin.decide.voteNote'))),
            arrow(),
            card('gold', 'answer', h('b', null, t('sl.cin.decide.answer')), h('span', { class: 'sl-answer' }, ex.answer)));
          return { el, cues: [{ at: 0.02, run: () => hl(el, '[data-f="propose"]') }, { at: 0.38, run: () => hl(el, '[data-f="debate"]') }, { at: 0.62, run: () => hl(el, '[data-f="vote"]') }, { at: 0.85, run: () => hl(el, '[data-f="answer"]') }] };
        },
      },
      {
        // 3 チーム同時に正誤。正解した段階で点（20／12／8）、外れは 0 点・減点なし
        id: 'points', title: t('sl.cin.points.t'), text: t('sl.cin.points.v'),
        build: () => {
          const verdict = card('', 'same', h('b', null, t('sl.cin.points.same')), h('div', { class: 'sl-verdict' },
            TEAMS.map((k, i) => h('div', { class: `sl-vd ${teamCls(k)}` }, teamTag(k), h('i', { class: i === 1 ? 'ng' : 'ok' }, i === 1 ? '×' : '○')))));
          const ladder = row('sl-ladder', ...pts.map((p, i) => big(String(p), t('sl.cin.stage', { n: i + 1 }), i === 0 ? 'gold' : '', `p${i}`)),
            big('0', [t('sl.cin.points.miss'), h('br'), t('sl.cin.points.noMinus')], 'out', 'miss'));
          const el = col('', row('', verdict, arrow(), ladder), h('div', { class: 'cer-note sl-cap', 'data-f': 'once' }, t('sl.cin.points.once')));
          return { el, cues: [{ at: 0.02, run: () => hl(el, '[data-f="same"]') }, { at: 0.35, run: () => hl(el, '.sl-ladder .cer-big:not(.out)') }, { at: 0.75, run: () => hl(el, '[data-f="miss"]') }] };
        },
      },
      {
        // 点はチームで分ける：全員の賛成で決まる。時間切れは答えを出した人に多め。順位は個人の合計
        id: 'split', title: t('sl.cin.split.t'), text: t('sl.cin.split.v'),
        build: () => {
          const team = ids.slice(0, AP.teamSize);
          const even = Array.from({ length: team.length }, (_, i) => Math.floor(pts[0] / team.length) + (i < pts[0] % team.length ? 1 : 0));
          const share = (vals: number[], mark?: number) => h('div', { class: 'sl-share' }, team.map((id, i) => h('div', { class: `sl-sh${mark === i ? ' lead' : ''}` }, face(id, 'sl-face sm'), h('b', null, String(vals[i] ?? 0)))));
          const el = col('',
            row('',
              big(String(pts[0]), t('sl.cin.stage', { n: 1 }), 'gold', 'total'), arrow(),
              col('sl-splits',
                card('ok', 'agree', h('b', null, t('sl.cin.split.agree')), share(even)),
                contrib.length ? card('', 'timeout', h('b', null, t('sl.cin.split.timeout')), share(contrib, 0)) : null)),
            row('sl-notes', card('gold', 'rank', slIcon('split', 'rank'), h('b', null, t('sl.cin.split.rank'))), card('', 'tie', h('small', null, t('sl.cin.split.tie')))));
          return { el, cues: [{ at: 0.02, run: () => hl(el, '[data-f="total"]') }, { at: 0.3, run: () => hl(el, '[data-f="agree"]') }, { at: 0.55, run: () => hl(el, '[data-f="timeout"]') }, { at: 0.78, run: () => hl(el, '[data-f="rank"]') }] };
        },
      },
      {
        // 受付で 1 ピース → 次のヒントを自分だけ先に読む → 仲間に報告（本当でも嘘でも）→ 公開されたら照合・信用度
        id: 'hint', title: t('sl.cin.hint.t'), text: t('sl.cin.hint.v'),
        build: () => {
          const credit = AP.credit.initial;
          const el = col('',
            row('sl-flow',
              card('gold', 'buy', slIcon('hint', 'piece_gold'), h('b', null, t('sl.cin.hint.buy', { n: AP.hintCost }))),
              arrow(),
              card('sl-secret', 'secret', slIcon('hint', 'secret'), h('b', null, t('sl.cin.hint.secret')), hintEl(3, ex.stages[2].hint)),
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
        // ほかのチーム：話せるのは休憩と受付室。密約（答えを教え合う）、別チームへ伏せ字を 1 文字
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
        // 練習：第 3 段階の伏せ字とヒントから、候補を 1 つ選んで投票（成績に関係しない）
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
              msg.textContent = t('sl.cin.practice.ok', { n: pts[2] });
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
            row('', h('b', { class: 'sl-stage-n' }, t('sl.cin.stage', { n: 3 })), maskEl(last.mask)),
            h('div', { class: 'cin-hints sl-hints' }, ex.stages.map((x, j) => hintEl(j + 1, x.hint))),
            cands, vote, msg);
          return { el: fig, task, final: true, prompt: t('sl.cin.practice.do'), cues: [{ at: 0, run: () => { if (!pick) hl(fig, '.sl-candbtn'); } }] };
        },
      },
    ],
  };
}

