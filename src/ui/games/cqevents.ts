import type { CharId, NpcId } from '../../data/characters';
import { NPC_BY_ID } from '../../data/characters';
import type { QuizView } from '../../matches/cq';
import { tn } from '../../npc/speech';
export function cqEventLine(v: QuizView, name: (id: CharId) => string): {
  speaker: CharId;
  text: string;
  expr: string;
  title: string;
} {
  const g = v.team!,
    i = Math.min(2, g.eventIndex),
    speaker = g.ids[i],
    def = NPC_BY_ID[speaker as NpcId];
  const captain = g.leader ? name(g.leader) : '代表';
  let text = '',
    title = '',
    expr = 'normal';
  const line = (family: string, vars: Record<string, string | number> = {}) => speaker === 'hero' ? null : tn(`cq.npc.${speaker}.${family}`, speaker, vars);
  if (g.step === 'rally') {
    title = '3人のチーム、最初の相談';
    text = line(def && def.personality.dominance >= 55 ? 'captainWant' : 'captainTrust') ?? 'まず代表を決めよう。順位だけでなく、お互いの得意なことも聞いておきたい。';
  } else if (g.step === 'pledge') {
    title = '代表決定 · 3人で出発';
    text = speaker === g.leader ? line('captainPledge') ?? '代表は私が引き受ける。分からない時は二人の意見を頼りにするよ。' : line('teamPledge', {
      leader: captain
    }) ?? `${captain}に代表を任せよう。三人で相談して、一問ずつ進んでいこう。`;
    expr = 'smile';
  } else if (g.step === 'arrival') {
    title = '第1室 · 扉が閉じる';
    text = [`ここが最初の部屋だ。後ろの扉が閉まった。三人で先へ進もう。`, `スクリーンの抽選でカテゴリが決まる。指定したい時はメダルを使える。`, `挑戦は90秒、その後に60秒の相談。見落としたところは互いに補おう。`][i];
  } else if (g.step === 'midway') {
    title = '長い廊下 · 前半を振り返る';
    text = i === 0 ? `前半は4問中${g.history.slice(0, 4).filter(x => x.correct).length}問正解。今の三人でここまで進めた。` : i === 1 ? line('midway', {
      leader: captain
    }) ?? `${captain}の判断も、二人の意見があってこそだね。後半も分かったことを話そう。` : '廊下の先が第5室。まず中間発表を見て、後半の作戦を考えよう。';
  } else {
    const h = g.history.at(-1)!,
      answer = h.answers[i];
    title = `第${g.history.length}問の結果 · ${h.correct ? '正解' : '不正解'}`;
    expr = h.correct ? 'smile' : 'think';
    const own = answer === null ? '未回答' : `私の回答は${['①', '②', '③', '④'][answer]}`;
    text = (line(h.correct ? 'roomCorrect' : 'roomWrong') ?? (h.correct ? '三人で正解を選べた。この調子で進もう。' : 'ここで終わりではない。次は条件を分けて確かめよう。')) + ` ${own}。チームは${['①', '②', '③', '④'][h.choice]}、正解は${['①', '②', '③', '④'][h.solution]}だった。`;
  }
  return {
    speaker,
    text,
    expr,
    title
  };
}
