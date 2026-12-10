/**
 * PANDEMIC ARK 新しい会議の画面（試作、docs/ark_council.md）。
 * 常に出す操作は「主張する」「反応する」「根回しする」の3つまで。細かい選択は一段下（下から出る札）。
 * 画面は今の議題だけ。終わった議題は1行に畳む。
 */
import { h, button } from '../dom';
import { face, portraitUrl } from '../art';
import {
  C_RULES,
  C_SLOT_WORD,
  cAlive,
  cCoverCandidates,
  cDeflectCandidates,
  cHeroBindings,
  cRel,
  cHeroClaimOptions,
  cHeroCoverOptions,
  cHeroFact,
  cName,
  cPhaseLeft,
  cPublicSusp,
  cSituation,
  cTopic,
  cVirus,
  heroClaim,
  heroCover,
  heroDeal,
  heroDealReply,
  heroDefend,
  heroReact,
  heroRedPick,
  heroVote,
  type CDealKind,
  type CLine,
  type CouncilState,
} from '../../matches/ark_council';
import type { CharId } from '../../data/characters';
import './arkcouncil.css';

export interface CouncilUi {
  /** 一段下の札：どの操作の、どこまで選んだか */
  sheet?: 'claim' | 'react' | 'nema' | 'deflect' | 'cover' | 'coverGround';
  nemaKind?: CDealKind;
  nemaTo?: CharId;
  react?: number;
  vote?: CharId | 'skip';
  /** 立ち絵に出す発言（最後の発言） */
  focus?: number;
  /** 試作の確認用：裏で起きたことを見せる */
  debug?: boolean;
}

const GROUNDS_LABEL: Record<string, string> = { record: '施設の記録', scan: '検査', near: 'すぐ近くで目撃', saw: '目撃', none: '根拠なし' };
const ROLE_NAME: Record<string, string> = { citizen: '市民', inspector: '検査官', spreader: '感染者', insider: '内通者' };
const fmt = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.ceil(ms / 1000) % 60).padStart(2, '0')}`;

function exprOf(l: CLine): string {
  const who = l.from as string;
  const sp = (m: Record<string, string>) => m[who];
  switch (l.kind) {
    case 'raise':
      return sp({ npc_16_yulia: 'sp_sharp' }) ?? (l.grounds === 'scan' ? 'resolve' : 'wary');
    case 'defend':
      return l.grounds === 'record' ? 'smile' : l.dir > 0 ? 'sad' : 'normal';
    case 'dodge':
      return 'think';
    case 'deflect':
      return sp({ npc_19_celine: 'sp_devil' }) ?? 'smirk';
    case 'askCover':
      return 'sad';
    case 'cover':
      return sp({ npc_18_lance: 'sp_serious', npc_10_kujo: 'sp_honest' }) ?? (l.grounds === 'none' ? 'smile' : 'resolve');
    case 'refuse':
      return 'sad';
    case 'claim':
      return l.dir > 0 ? 'wary' : 'normal';
    case 'contradict':
      return sp({ npc_16_yulia: 'sp_sharp' }) ?? 'surprise';
    default:
      return 'normal';
  }
}

function meter(s: CouncilState, id: CharId) {
  const n = Math.max(-40, Math.min(60, cPublicSusp(s, id)));
  const pct = ((n + 40) / 100) * 100;
  return h('div', { class: 'akc-meter', title: '場の疑い' }, h('span', { class: 'akc-meter-lo' }, '晴れ'), h('i', null, h('b', { style: `--x:calc(${pct}% - 2px)` })), h('span', { class: 'akc-meter-hi' }, '濃い'));
}

function people(s: CouncilState): HTMLElement {
  const topic = cTopic(s);
  const binds = cHeroBindings(s);
  return h(
    'aside',
    { class: 'akc-people' },
    s.players.map((id) =>
      h(
        'div',
        {
          class: `akc-person${s.p[id]?.alive ? '' : ' dead'}${topic?.target === id ? ' topic' : ''}${s.p.hero?.mates.includes(id) ? ' mate' : ''}`,
        },
        face(id, 'sm'),
        h('small', null, id === 'hero' ? 'あなた' : cName(s, id)),
        id !== 'hero' && binds.some((b) => b.from === id || b.to === id) ? h('em', { class: 'akc-pin', title: '約束' }, '約') : null,
      ),
    ),
  );
}

function lineView(s: CouncilState, l: CLine, ui: CouncilUi, rerender: () => void): HTMLElement {
  const mine = l.from === 'hero';
  const reactable = !mine && l.from !== 'system' && l.dir !== 0 && !s.heroReact[l.id] && s.phase === 'agenda';
  const el = h(
    'div',
    {
      class: `akc-line k-${l.kind}${mine ? ' mine' : ''}${l.contradicted ? ' contradicted' : ''}${ui.react === l.id ? ' selected' : ''}`,
      onclick: () => {
        if (!reactable) return;
        ui.react = l.id;
        ui.sheet = 'react';
        rerender();
      },
    },
    face(l.from as string, 'sm'),
    h(
      'div',
      { class: 'akc-bubble' },
      h('div', { class: 'akc-line-head' }, h('b', null, mine ? 'あなた' : cName(s, l.from)), l.kind === 'cover' ? h('span', { class: 'akc-tag cover' }, '庇う') : null, l.kind === 'askCover' ? h('span', { class: 'akc-tag ask' }, `${cName(s, l.other)}に頼む`) : null, l.kind === 'refuse' ? h('span', { class: 'akc-tag refuse' }, '断る') : null, l.dir !== 0 || l.kind === 'cover' ? h('span', { class: `akc-tag g-${l.grounds}` }, GROUNDS_LABEL[l.grounds]) : null, l.contradicted ? h('span', { class: 'akc-tag bad' }, '記録と食い違い') : null),
      h('p', null, l.text),
      l.dir !== 0 ? h('div', { class: 'akc-react' }, h('span', { class: `agree${s.heroReact[l.id] === 'agree' ? ' me' : ''}` }, `同意 ${l.agree.length}`), h('span', { class: `doubt${s.heroReact[l.id] === 'doubt' ? ' me' : ''}` }, `疑問 ${l.doubt.length}`)) : null,
    ),
  );
  return el;
}

function closedChips(s: CouncilState): HTMLElement | null {
  const done = s.topics.filter((t) => t.step === 'done');
  if (!done.length) return null;
  return h(
    'div',
    { class: 'akc-closed' },
    done.map((t, i) =>
      h('span', { class: `akc-chip v-${t.verdict}` }, face(t.target, 'xs'), `議題${i + 1} ${t.target === 'hero' ? 'あなた' : cName(s, t.target)}：${t.verdict === 'up' ? '疑いが強まった' : t.verdict === 'down' ? '疑いが晴れてきた' : '決め手なし'}`),
    ),
  );
}

// ---------- 下から出る札（一段下の選択） ----------
function sheet(s: CouncilState, ui: CouncilUi, rerender: () => void): HTMLElement | null {
  const close = () => {
    ui.sheet = undefined;
    ui.react = undefined;
    ui.nemaKind = undefined;
    ui.nemaTo = undefined;
    rerender();
  };
  const wrap = (title: string, sub: string | null, body: HTMLElement[], cls = '') => h('div', { class: `akc-sheet ${cls}` }, h('header', null, h('b', null, title), sub ? h('small', null, sub) : null, button('やめる', close, { small: true, kind: 'ghost' })), h('div', { class: 'akc-sheet-body' }, body));
  const topic = cTopic(s);

  // 主人公への問いかけ（弁明・庇いの頼み・持ちかけ）が最優先
  if (s.prompt?.kind === 'defense' && topic) {
    const f = cHeroFact(s)!;
    if (ui.sheet === 'deflect')
      return wrap(
        'ほかの人を指す',
        '自分で見た人なら強い。根拠なしで指すと、あなたの信用が下がる',
        cDeflectCandidates(s, 'hero').map((c) => button(h('span', { class: 'akc-pick' }, face(c.id, 'sm'), cName(s, c.id), h('small', null, c.seen ? `${C_SLOT_WORD[topic.slot]}・${topic.area}で見た` : '根拠なし')), () => (heroDefend(s, 'deflect', c.id), close()))),
      );
    if (ui.sheet === 'cover')
      return wrap(
        '誰に庇ってもらう？',
        '受けるかは相手しだい。根拠のない庇いは、その人の信用も下げる',
        cCoverCandidates(s, 'hero').map((id) => button(h('span', { class: 'akc-pick' }, face(id, 'sm'), cName(s, id), s.p.hero!.mates.includes(id) ? h('small', { class: 'red' }, '相方') : h('small', null, `友好度 ${Math.round(cRel(s, id, 'hero').f)}`)), () => (heroDefend(s, 'cover', id), close()))),
      );
    const left = Math.max(0, s.prompt.until - s.t);
    return h(
      'div',
      { class: 'akc-sheet akc-ask' },
      h('header', null, h('b', null, 'あなたが議題になった。どう答える？'), h('small', null, `${fmt(left)} で「ごまかす」`)),
      h(
        'div',
        { class: 'akc-choices' },
        button(h('span', null, h('b', null, '事実を話す'), h('small', null, f.same ? `${C_SLOT_WORD[topic.slot]}は${f.area}にいた（認める）` : `${C_SLOT_WORD[topic.slot]}は${f.area}にいた${f.record ? '（記録あり）' : ''}`)), () => heroDefend(s, 'fact') && rerender(), { kind: 'primary' }),
        button(h('span', null, h('b', null, 'ごまかす'), h('small', null, 'はっきり言わない。崩されにくいが疑いは残る')), () => heroDefend(s, 'dodge') && rerender()),
        button(h('span', null, h('b', null, 'ほかの人を指す'), h('small', null, '疑いをそらす')), () => ((ui.sheet = 'deflect'), rerender())),
        button(h('span', null, h('b', null, '庇ってもらう'), h('small', null, '仲のいい人に頼む')), () => ((ui.sheet = 'cover'), rerender())),
      ),
    );
  }
  if (s.prompt?.kind === 'coverAsk') {
    const asker = s.prompt.asker;
    if (ui.sheet === 'coverGround')
      return wrap(
        `${cName(s, asker)}を何で庇う？`,
        '根拠が強いほど効く。根拠なしなら、あなたの信用も下がる。作り話は記録とぶつかると2人とも疑われる',
        cHeroCoverOptions(s).map((o) => button(h('span', null, h('b', null, o.label), h('small', null, o.fake ? '嘘' : GROUNDS_LABEL[o.grounds])), () => (heroCover(s, true, o.id), close()), { cls: o.fake ? 'lie' : '' })),
      );
    return h(
      'div',
      { class: 'akc-sheet akc-ask' },
      h('header', null, face(asker, 'sm'), h('b', null, `${cName(s, asker)}が、あなたに庇ってほしいと頼んでいる`), h('small', null, `${fmt(Math.max(0, s.prompt.until - s.t))} で断ったことになる`)),
      h('div', { class: 'akc-choices two' }, button(h('b', null, '庇う'), () => ((ui.sheet = 'coverGround'), rerender()), { kind: 'primary' }), button(h('b', null, '断る'), () => heroCover(s, false) && rerender())),
    );
  }
  if (s.prompt?.kind === 'deal') {
    const d = s.deals.find((x) => x.id === (s.prompt as { deal: number }).deal)!;
    return h(
      'div',
      { class: 'akc-sheet akc-ask' },
      h('header', null, face(d.from, 'sm'), h('b', null, `${cName(s, d.from)}から${d.kind === 'alliance' ? '同盟' : 'お願い'}`), h('small', null, '札は減らない')),
      h('p', { class: 'akc-quote' }, `「${d.text}」`),
      h('div', { class: 'akc-choices two' }, button(h('b', null, '受ける'), () => heroDealReply(s, d.id, true) && rerender(), { kind: 'primary' }), button(h('b', null, '断る'), () => heroDealReply(s, d.id, false) && rerender())),
    );
  }
  if (ui.sheet === 'claim' && topic) {
    return wrap(
      `${cName(s, topic.target)}について主張する`,
      '嘘もつける。ただし記録や誰かの目撃とぶつかると、あなたが疑われる',
      cHeroClaimOptions(s).map((o) => button(h('span', null, h('b', null, o.label), h('small', null, o.lie ? '嘘' : '本当')), () => (heroClaim(s, o.id), close()), { cls: o.lie ? 'lie' : '' })),
    );
  }
  if (ui.sheet === 'react' && topic) {
    const l = topic.lines.find((x) => x.id === ui.react) ?? [...topic.lines].reverse().find((x) => x.from !== 'hero' && x.dir !== 0 && !s.heroReact[x.id]);
    if (!l) return wrap('反応する', '反応できる発言がない', []);
    ui.react = l.id;
    return wrap(`${cName(s, l.from)}の発言に`, `「${l.text.slice(0, 34)}${l.text.length > 34 ? '…' : ''}」`, [
      button(h('b', null, '同意'), () => (heroReact(s, l.id, 'agree'), close()), { kind: 'primary' }),
      button(h('b', null, '疑問'), () => (heroReact(s, l.id, 'doubt'), close())),
    ]);
  }
  if (ui.sheet === 'nema' && s.phase === 'nemawashi') {
    if (!ui.nemaKind)
      return wrap('根回し', `持ち札 ${s.cards} 枚`, [
        button(h('span', null, h('b', null, '約束する'), h('small', null, '相手の入れたい人に、自分も入れる。信用が上がる')), () => ((ui.nemaKind = 'promise'), rerender())),
        button(h('span', null, h('b', null, 'お願いする'), h('small', null, '「〇〇に入れて」と頼む')), () => ((ui.nemaKind = 'request'), rerender())),
        button(h('span', null, h('b', null, '同盟を組む'), h('small', null, '票をそろえ、次の会議でかばい合う。受ける条件は厳しめ')), () => ((ui.nemaKind = 'alliance'), rerender())),
      ]);
    const used = new Set(s.deals.filter((d) => d.from === 'hero').map((d) => d.to));
    const others = cAlive(s).filter((x) => x !== 'hero');
    if (!ui.nemaTo)
      return wrap(
        { promise: '誰と約束する？', request: '誰にお願いする？', alliance: '誰と組む？' }[ui.nemaKind],
        null,
        others.map((id) => button(h('span', { class: 'akc-pick' }, face(id, 'sm'), cName(s, id)), () => {
          if (ui.nemaKind === 'promise') {
            heroDeal(s, 'promise', id);
            close();
          } else {
            ui.nemaTo = id;
            rerender();
          }
        }, { disabled: used.has(id) })),
        'grid',
      );
    return wrap(
      `${cName(s, ui.nemaTo)}に、誰へ入れてもらう？`,
      null,
      others.filter((x) => x !== ui.nemaTo).concat(s.p.hero!.alive ? [] : []).map((id) => button(h('span', { class: 'akc-pick' }, face(id, 'sm'), cName(s, id)), () => (heroDeal(s, ui.nemaKind!, ui.nemaTo!, id), close()))),
      'grid',
    );
  }
  return null;
}

// ---------- 段ごとの中央 ----------
function situation(s: CouncilState): HTMLElement {
  const lines = cSituation(s);
  return h('div', { class: 'akc-situation' }, h('b', null, `ROUND ${s.round}　会議を始めます`), h('ol', null, lines.map((t) => h('li', null, t))), h('small', null, '疑いの集まる人から、1人ずつ議題にします'));
}
function agenda(s: CouncilState, ui: CouncilUi, rerender: () => void): HTMLElement {
  const topic = s.topics.at(-1);
  if (!topic) return h('div', { class: 'akc-empty' }, '議題を決めています…');
  const last = [...topic.lines].reverse().find((l) => l.from !== 'system');
  const port = last ? h('div', { class: 'akc-portrait' }, h('img', { src: portraitUrl(last.from as string, exprOf(last)), alt: '' }), h('b', null, last.from === 'hero' ? 'あなた' : cName(s, last.from))) : null;
  const feed = h(
    'div',
    { class: 'akc-feed' },
    topic.lines.map((l) => lineView(s, l, ui, rerender)),
    topic.step === 'done' ? h('div', { class: `akc-verdict v-${topic.verdict}` }, `${topic.target === 'hero' ? 'あなた' : cName(s, topic.target)}への疑い：${topic.verdict === 'up' ? '強まった' : topic.verdict === 'down' ? '晴れてきた' : '決め手なし'}`) : null,
  );
  queueMicrotask(() => (feed.scrollTop = feed.scrollHeight));
  return h(
    'div',
    { class: 'akc-agenda' },
    port,
    h(
      'section',
      { class: 'akc-topic' },
      closedChips(s),
      h('header', null, face(topic.target, ''), h('div', null, h('small', null, `議題 ${s.topics.length} / ${s.maxTopics}　${C_SLOT_WORD[topic.slot]}・${topic.area}`), h('b', null, topic.target === 'hero' ? 'あなた' : cName(s, topic.target))), meter(s, topic.target)),
      feed,
    ),
  );
}
function nemawashi(s: CouncilState): HTMLElement {
  const mine = s.deals.filter((d) => d.from === 'hero' || (d.to === 'hero' && d.accepted !== null)).sort((a, b) => b.id - a.id);
  return h(
    'div',
    { class: 'akc-nema' },
    closedChips(s),
    h('div', { class: 'akc-cards' }, [0, 1, 2].map((i) => h('i', { class: i < s.cards ? 'on' : '' })), h('span', null, `持ち札 ${s.cards}`)),
    s.red
      ? h(
          'div',
          { class: 'akc-red' },
          h('header', null, face(s.red.mate, 'xs'), h('b', null, '相方通信'), h('small', null, 'あなたと相方だけ')),
          h('p', null, `「${s.red.line}」`),
          h('div', { class: 'akc-red-picks' }, s.red.options.map((id) => button(h('span', { class: 'akc-pick' }, face(id, 'xs'), cName(s, id)), () => heroRedPick(s, id), { kind: s.red!.pick === id ? 'primary' : 'secondary', small: true }))),
        )
      : null,
    h(
      'ul',
      { class: 'akc-deals' },
      mine.length
        ? mine.map((d) =>
            h(
              'li',
              { class: d.accepted ? 'ok' : 'ng' },
              face(d.from === 'hero' ? d.to : d.from, 'sm'),
              h('div', null, h('small', null, d.from === 'hero' ? { promise: 'あなたが約束', request: 'あなたがお願い', alliance: 'あなたが同盟を提案' }[d.kind] : `${cName(s, d.from)}からの${d.kind === 'alliance' ? '同盟' : 'お願い'}`), h('p', null, d.from === 'hero' ? `「${d.reply}」` : `「${d.text}」→ ${d.accepted ? '受けた' : '断った'}`), h('em', null, d.accepted ? `${cName(s, d.vote)}に入れる約束` : '成立せず')),
            ),
          )
        : h('li', { class: 'akc-hint' }, '右の「根回しする」から、約束・お願い・同盟を持ちかけられます'),
    ),
  );
}
function vote(s: CouncilState, ui: CouncilUi, rerender: () => void): HTMLElement {
  const binds = cHeroBindings(s);
  const pick = (v: CharId | 'skip') => {
    ui.vote = v;
    heroVote(s, v);
    rerender();
  };
  const cur = s.ballots.hero;
  return h(
    'div',
    { class: 'akc-vote' },
    closedChips(s),
    binds.length
      ? h(
          'div',
          { class: 'akc-binds' },
          binds.map((bind) => {
            const who = bind.from === 'hero' ? bind.to : bind.from;
            const broken = !!cur && cur !== bind.vote;
            return h('div', { class: `akc-bind${broken ? ' broken' : cur ? ' kept' : ''}` }, face(who, 'xs'), `${cName(s, who)}と約束：${cName(s, bind.vote)}に入れる`, broken ? h('b', null, '破る') : cur ? h('b', null, '守る') : null);
          }),
        )
      : null,
    h('div', { class: 'akc-ballot' }, cAlive(s).filter((x) => x !== 'hero').map((id) => button(h('span', { class: 'akc-vote-pick' }, face(id, ''), h('b', null, cName(s, id)), binds.some((b) => b.vote === id) ? h('em', null, '約束') : null), () => pick(id), { kind: cur === id ? 'primary' : 'secondary' })), button(h('b', null, '棄権'), () => pick('skip'), { kind: cur === 'skip' ? 'primary' : 'ghost' })),
    h('small', { class: 'akc-hint' }, '匿名。結果は候補ごとの票数だけ公開されます。締め切りまで変えられます'),
  );
}
function result(s: CouncilState, ui: CouncilUi, rerender: () => void): HTMLElement {
  const counts = Object.entries(s.counts ?? {}).sort((a, b) => b[1]! - a[1]!);
  const max = Math.max(1, ...counts.map((c) => c[1] ?? 0));
  const mine = s.notices.filter((n) => n.to === 'hero');
  return h(
    'div',
    { class: 'akc-result' },
    h('b', { class: 'akc-exile' }, s.exiled ? `${s.exiled === 'hero' ? 'あなた' : cName(s, s.exiled)}が追放された` : '同票または棄権多数。追放なし'),
    h('div', { class: 'akc-bars' }, counts.map(([id, n]) => h('div', { class: `akc-bar${id === s.exiled ? ' out' : ''}` }, id === 'skip' ? h('span', { class: 'akc-skip' }, '棄') : face(id, 'xs'), h('span', null, id === 'skip' ? '棄権' : cName(s, id as CharId)), h('i', null, h('b', { style: `width:${((n ?? 0) / max) * 100}%` })), h('em', null, `${n}票`)))),
    mine.length
      ? h(
          'div',
          { class: 'akc-notice' },
          mine.map((n) => h('p', null, n.kind === 'betrayed' ? `${n.who.map((w) => cName(s, w)).join('・')}は、${cName(s, n.vote)}に入れる約束を守らなかった（票が${n.missing}つ足りない）` : `${cName(s, n.vote)}に入れると約束した ${n.who.map((w) => cName(s, w)).join('・')} のうち、誰かが破った`)),
        )
      : null,
    button(ui.debug ? '裏で起きたことを隠す' : '裏で起きたこと（試作の確認用）', () => ((ui.debug = !ui.debug), rerender()), { small: true, kind: 'ghost' }),
    ui.debug
      ? h(
          'div',
          { class: 'akc-debug' },
          h('p', null, '役職：' + s.players.map((id) => `${id === 'hero' ? 'あなた' : cName(s, id)}=${ROLE_NAME[s.p[id]!.role]}`).join('　')),
          h('p', null, '約束破り：' + (s.breaks.length ? s.breaks.map((b) => `${b.who === 'hero' ? 'あなた' : cName(s, b.who)}→${b.to === 'hero' ? 'あなた' : cName(s, b.to)}（${cName(s, b.vote)}の約束、${b.voted === 'skip' ? '棄権' : cName(s, b.voted)}に投票${b.noticed ? '・気づかれた' : '・気づかれず'}）`).join('　') : 'なし')),
          h('p', null, '投票：' + Object.entries(s.ballots).map(([a, b]) => `${a === 'hero' ? 'あなた' : cName(s, a as CharId)}→${b === 'skip' ? '棄権' : cName(s, b as CharId)}`).join('　')),
        )
      : null,
  );
}

const PHASE_NAME = { situation: '状況', agenda: '議題', nemawashi: '根回し', vote: '投票', result: '結果' } as const;

/** 画面全体。rerender は状態が変わった時に呼ぶ（時計だけの更新は updateClock） */
export function renderCouncil(s: CouncilState, ui: CouncilUi, rerender: () => void, extra?: HTMLElement | null): HTMLElement {
  const topic = cTopic(s);
  const canClaim = s.phase === 'agenda' && !!topic && topic.target !== 'hero' && !s.prompt && !topic.lines.some((l) => l.from === 'hero' && l.kind === 'claim');
  const canReact = s.phase === 'agenda' && !!topic && topic.lines.some((l) => l.from !== 'hero' && l.dir !== 0 && !s.heroReact[l.id]);
  const canNema = s.phase === 'nemawashi' && s.cards > 0;
  const center = s.phase === 'situation' ? situation(s) : s.phase === 'agenda' ? agenda(s, ui, rerender) : s.phase === 'nemawashi' ? nemawashi(s) : s.phase === 'vote' ? vote(s, ui, rerender) : result(s, ui, rerender);
  const role = s.p.hero!.role;
  return h(
    'div',
    { class: `akc-screen phase-${s.phase}`, 'data-testid': 'ark-council' },
    h(
      'header',
      { class: 'akc-head' },
      h('b', null, 'PANDEMIC ARK　会議'),
      h('span', { class: 'akc-phase' }, (['situation', 'agenda', 'nemawashi', 'vote'] as const).map((p) => h('i', { class: p === s.phase ? 'on' : '' }, PHASE_NAME[p]))),
      h('span', { class: 'akc-clock', 'data-clock': '' }, s.phase === 'result' ? '' : fmt(cPhaseLeft(s))),
      h('span', { class: `akc-role r-${role}` }, `あなた：${ROLE_NAME[role]}`),
      extra ?? null,
    ),
    h('div', { class: 'akc-body' }, people(s), h('main', { class: 'akc-center' }, center), h('nav', { class: 'akc-actions' }, button(h('span', null, h('b', null, '主張する'), h('small', null, '目撃・検査')), () => ((ui.sheet = 'claim'), rerender()), { disabled: !canClaim, cls: 'akc-act' }), button(h('span', null, h('b', null, '反応する'), h('small', null, '同意・疑問')), () => ((ui.sheet = 'react'), (ui.react = undefined), rerender()), { disabled: !canReact, cls: 'akc-act' }), button(h('span', null, h('b', null, '根回しする'), h('small', null, s.phase === 'nemawashi' ? `持ち札 ${s.cards}` : '議題のあと')), () => ((ui.sheet = 'nema'), rerender()), { disabled: !canNema, cls: 'akc-act' }))),
    sheet(s, ui, rerender),
    cVirus(role) && s.phase === 'agenda' && s.p.hero!.mates.length ? h('div', { class: 'akc-mates' }, '相方：', s.p.hero!.mates.map((m) => cName(s, m)).join('・')) : null,
  );
}
/** 時計だけの書き換え（毎秒の全部の描き直しを避ける） */
export function updateCouncilClock(root: HTMLElement, s: CouncilState) {
  const el = root.querySelector<HTMLElement>('[data-clock]');
  if (el) el.textContent = s.phase === 'result' ? '' : fmt(cPhaseLeft(s));
  const pr = root.querySelector<HTMLElement>('.akc-sheet.akc-ask header small');
  if (pr && s.prompt && s.prompt.kind !== 'deal') pr.textContent = `${fmt(Math.max(0, s.prompt.until - s.t))} で${s.prompt.kind === 'defense' ? '「ごまかす」' : '断ったことになる'}`;
}
/** 描き直しが要るかどうかの目印 */
export function councilSig(s: CouncilState, ui: CouncilUi): string {
  const t = s.topics.at(-1);
  return [s.phase, s.topics.length, t?.lines.length, t?.step, t?.lines.reduce((n, l) => n + l.agree.length + l.doubt.length, 0), s.prompt?.kind, s.deals.length, s.deals.filter((d) => d.accepted !== null).length, s.cards, s.red?.pick, s.ballots.hero, JSON.stringify(ui), C_RULES.step].join('|');
}
