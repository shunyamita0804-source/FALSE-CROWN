/**
 * パンデミック・アーク：ゲームの終わりの演出（2026-12-23 本人「場面の切り替わりは、1つ1つ大事に。迫力と臨場感を」）。
 * 決着の全画面 → 黒と医師を 1 人ずつ溜めて開示（言っていた事・していた事との食い違い、周りの反応、自分の印の当たり外れ）
 * → 第 1 ゲームの後は、点のまとめ・次の役職の希望（メダル 1 枚）・新しい役職の札。
 * どの場面もタップで早送りできる。点の最終の順位は、このあとの共通の順位発表が受け持つ。
 */
import { G } from "../../app/game";
import type { CharId } from "../../data/characters";
import {
  ARKC, ARKC_ROLE, arkcBlack, arkcGames, arkcNextGame, arkcP, arkcRoomName,
  type ArkcGameResult, type ArkcRole, type ArkcState,
} from "../../matches/ark_chase";
import { personaLine } from "../../npc/lineCtx";
import base from "../../locales/ja/arkc.json";
import { Sound } from "../../audio/audio";
import { button, closeLayer, h, openLayer, type Layer } from "../dom";
import { face, portraitUrl } from "../art";
import { ark2Asset } from "./arkdeduction";
import { arkcRoleCard, arkcRoleTips } from "./arkchase";
import { ARKC_MARK_NAME, arkcMarkIcon } from "./arkchasetell";
import "./arkchasereveal.css";

const GAME_NAME = (n: number) => `第${n}ゲーム`;
/** 全画面の舞台。中身を差し替えながら使い、押すと今の場面を早送りする */
function openStage(cls: string) {
  const box = h("div", { class: "arkc-rv-box" });
  let skip: (() => void) | null = null, dead = false, shownAt = 0;
  const layer: Layer = openLayer(
    h("div", { class: `arkc-rv ${cls}`, "data-testid": "arkc-reveal", onpointerdown: (e: PointerEvent) => { if ((e.target as HTMLElement).closest("button")) return; skip?.(); } }, box),
    { name: "arkcReveal", pausesClock: true, sticky: true },
  );
  // 続けて 2 回押した時、2 回目が次の画面のボタン（役職の希望＝メダル 1 枚など）に当たらないようにする
  (layer.el as HTMLElement).addEventListener("click", (e) => { if (performance.now() - shownAt < 300) { e.stopPropagation(); e.preventDefault(); } }, true);
  return {
    el: layer.el as HTMLElement,
    show(...els: (HTMLElement | null)[]) { shownAt = performance.now(); box.replaceChildren(...els.filter((x): x is HTMLElement => !!x)); },
    wait: (ms: number) => new Promise<void>((r) => {
      if (dead) return r();
      const t = window.setTimeout(end, ms);
      function end() { window.clearTimeout(t); skip = null; r(); }
      // 押し始めの勢いで次の場面まで飛ばないように、少しだけ間を置いてから早送りを受け付ける
      window.setTimeout(() => { skip = end; }, 180);
    }),
    close() { dead = true; closeLayer(layer); },
  };
}
type Stage = ReturnType<typeof openStage>;

type Fact = { text: string; tag?: string; tone?: "lie" | "good" };
/** その人が言っていた事・していた事（本人の役職との食い違いを先に） */
export function arkcFacts(r: ArkcGameResult, id: CharId, name: (id: CharId) => string): Fact[] {
  const role = r.roles[id]!.role, black = arkcBlack(role), out: Fact[] = [];
  const uniq = (a: (CharId | undefined)[]) => [...new Set(a.filter((x): x is CharId => !!x))];
  const names = (a: CharId[]) => (a.length > 3 ? `${a.slice(0, 3).map(name).join("・")}ほか${a.length - 3}人` : a.map(name).join("・"));
  const by = r.log.filter((e) => e.by === id);
  const told = uniq(by.filter((e) => e.kind === "tell").map((e) => e.target));
  if (black) {
    const lies = told.filter((x) => !arkcBlack(r.roles[x]!.role));
    if (lies.length) out.push({ text: `「${name(lies[0])}、怪しいかも」と言っていた`, tag: "嘘", tone: "lie" });
    if (by.some((e) => e.gadget === "disinfect" && e.trick)) out.push({ text: "消毒を手伝うふりをして、細工していた", tag: "味方のふり", tone: "lie" });
    const helped = r.log.find((e) => e.kind === "unlock" && (e.by === id || e.target === id));
    if (helped) out.push({ text: `${name(helped.by === id ? helped.target! : helped.by)}とロックの解除を手伝っていた`, tag: "味方のふり", tone: "lie" });
    if (by.some((e) => e.gadget === "cast" && e.trick)) out.push({ text: "あの悲鳴は、放送で流したにせ物だった", tag: "にせ物", tone: "lie" });
    if (by.some((e) => e.gadget === "blackout")) out.push({ text: "館を停電させた" });
    const infected = uniq(by.filter((e) => e.kind === "infect").map((e) => e.target)), hit = infected.filter((x) => !arkcBlack(r.roles[x]!.role)), miss = infected.filter((x) => arkcBlack(r.roles[x]!.role));
    if (miss.length) out.unshift({ text: `味方の協力者${name(miss[0])}を感染させてしまった`, tag: "誤爆", tone: "lie" });
    if (role === "killer") out.unshift({ text: hit.length ? `${names(hit)}を感染させた` : "誰も感染させられなかった" });
    const locks = by.filter((e) => e.kind === "lock");
    const helpedBy = r.log.find((e) => e.kind === "infect" && e.target === id), sup = by.filter((e) => e.kind === "support"), good = sup.filter((e) => r.roles[e.target!]!.role === "killer"), bad = sup.find((e) => r.roles[e.target!]!.role !== "killer");
    if (bad) out.unshift({ text: `白の${name(bad.target!)}を支援して、正体を知られた`, tag: "人違い" });
    if (good.length) out.unshift({ text: `${names(uniq(good.map((e) => e.target)))}を支援した（${good.length}回）`, tag: "黒の連携", tone: "good" });
    if (role === "accomplice" && helpedBy) out.unshift({ text: `味方の${name(helpedBy.by)}に感染させられた`, tag: "誤爆", tone: "lie" });
    if (role === "accomplice") out.unshift({ text: locks.length ? `${[...new Set(locks.map((e) => arkcRoomName(e.area!)))].slice(0, 3).join("・")}をロックした（${locks.length}回）` : "一度もロックできなかった" });
  } else {
    const saved = uniq(by.filter((e) => e.kind === "save" && e.target !== id).map((e) => e.target));
    if (role === "knight") out.push(saved.length ? { text: `ワクチンで${names(saved)}を守った`, tag: "お手柄", tone: "good" } : { text: "ワクチンが感染を防ぐ場面は無かった" });
    const right = told.filter((x) => arkcBlack(r.roles[x]!.role)), wrong = told.filter((x) => !arkcBlack(r.roles[x]!.role));
    if (right.length) out.push({ text: `「${name(right[0])}、怪しいかも」と言っていた`, tag: "当たり", tone: "good" });
    else if (wrong.length) out.push({ text: `「${name(wrong[0])}、怪しいかも」と言っていた`, tag: "外れ" });
  }
  return out.slice(0, 3);
}
const reacted = new WeakMap<ArkcState, { game: number; who: Set<CharId> }>();
/** 周りの反応：その人を信じていた人の驚き、疑っていた人の納得（本体の疑いの値から選ぶ。生き死には問わない） */
function reaction(s: ArkcState, id: CharId): { who: CharId; text: string } | null {
  // 同じ人が 2 回続けて話さないよう、1 ゲームの開示で話すのは 1 人 1 回（2026-12-24）
  let r = reacted.get(s);
  if (!r || r.game !== (s.game ?? 1)) reacted.set(s, (r = { game: s.game ?? 1, who: new Set() }));
  const list = s.players.filter((x) => x !== id && x !== "hero" && !r.who.has(x) && !arkcBlack(arkcP(s, x).role)).map((x) => ({ x, v: arkcP(s, x).susp[id] ?? 0 }));
  const trust = list.filter((q) => q.v <= -30).sort((a, b) => a.v - b.v)[0], doubt = list.filter((q) => q.v >= 60).sort((a, b) => b.v - a.v)[0];
  const pick = trust ?? doubt;
  if (!pick) return null;
  r.who.add(pick.x);
  const key = trust ? "arkc.shock" : "arkc.knew";
  return { who: pick.x, text: personaLine(key, pick.x, { _seed: `${s.game ?? 1}:${id}` }) ?? base[key] };
}

const pic = (id: CharId, cls = "") => h("i", { class: `arkc-rv-pic ${cls}`, style: `background-image:url("${portraitUrl(id)}")` });

/** 決着 → 1 人ずつの開示。r は終わったゲームの記録（s はまだそのゲームのまま） */
async function truth(st: Stage, s: ArkcState, r: ArkcGameResult, name: (id: CharId) => string): Promise<void> {
  const white = r.winner === "white", games = arkcGames(s);
  st.el.classList.toggle("win-white", white);
  st.el.classList.toggle("win-black", !white);
  Sound.se(white ? "arkcWinWhite" : "arkcWinBlack");
  st.show(
    h("div", { class: "arkc-rv-win" },
      h("small", null, games > 1 ? `${GAME_NAME(r.game)} 決着` : "決着"),
      h("h1", null, white ? "白の陣営 WIN" : "黒の陣営 WIN"),
      h("p", null, r.reason),
      h("em", null, "タップで早送り"),
    ),
  );
  await st.wait(3200);
  const order: CharId[] = (["knight", "accomplice", "killer"] as ArkcRole[]).flatMap((role) => s.players.filter((id) => r.roles[id]?.role === role));
  const done: HTMLElement[] = [];
  for (const [i, id] of order.entries()) {
    const role = r.roles[id]!.role, black = arkcBlack(role), last = i === order.length - 1;
    const head = h("div", { class: "arkc-rv-head" }, h("b", null, "真相"), h("div", { class: "arkc-rv-done" }, ...done, ...order.slice(i).map(() => h("span", { class: "q" }, "?"))));
    Sound.se("arkgRoll", { volume: 0.8 });
    st.show(head, h("div", { class: "arkc-rv-one hush" }, pic(id, "shade"), h("div", { class: "tx" }, h("small", null, role === "knight" ? "医師は——" : role === "accomplice" ? "協力者は——" : last ? "最後の感染者は——" : "感染者は——"))));
    await st.wait(last ? 1700 : 1300);
    Sound.se(black ? "arkgBlack" : "arkgFlip");
    const facts = arkcFacts(r, id, name), mark = s.marks?.[id], hit = mark && (mark === "b" || mark === "B") === black, re = black ? reaction(s, id) : null;
    st.show(
      head.cloneNode(true) as HTMLElement,
      h("div", { class: `arkc-rv-one ${black ? "black" : "white"}`, style: `--role:${ARKC_ROLE[role].color}` },
        pic(id),
        h("div", { class: "tx" },
          h("small", null, id === "hero" ? `${name(id)}（あなた）` : name(id)),
          h("h2", null, ARKC_ROLE[role].name),
          ...facts.map((f, k) => h("p", { class: f.tone ?? "", style: `animation-delay:${0.35 + k * 0.3}s` }, f.text, f.tag ? h("b", null, f.tag) : null)),
          mark ? h("p", { class: `mark ${hit ? "good" : "miss"}`, style: `animation-delay:${0.45 + facts.length * 0.3}s` }, arkcMarkIcon(mark), `あなたの印「${ARKC_MARK_NAME[mark]}」`, h("b", null, hit ? "当たり" : "外れ")) : null,
          re ? h("div", { class: "re", style: `animation-delay:${0.75 + facts.length * 0.3}s` }, face(re.who), h("span", null, `${name(re.who)}「${re.text}」`)) : null,
        ),
      ),
    );
    done.push(h("span", { style: `--role:${ARKC_ROLE[role].color}` }, face(id)));
    await st.wait(2600 + facts.length * 500 + (re ? 900 : 0));
  }
}

/** 最後のゲームの決着（このあと結果の画面へ） */
export async function arkcFinale(s: ArkcState, name: (id: CharId) => string): Promise<void> {
  const r = s.past?.at(-1);
  if (!r) return;
  const st = openStage("final");
  try { await truth(st, s, r, name); } finally { st.close(); }
}

/** 役職の希望（受付と、ゲームの間で同じ形）。希望した時点でメダル 1 枚 */
export function arkcWishBody(have: number, select: (role?: ArkcRole) => void): HTMLElement {
  return h("div", { class: "panel arkc-wish" },
    h("h2", null, "非公開の役職希望"),
    h("p", null, "メダル1枚。希望を出した時点で払います（外れても戻りません）。定員を超えたら抽選、外れたら残りの役職へランダム。"),
    h("div", { class: "ark2-choice-options" },
      (["killer", "accomplice", "knight"] as ArkcRole[]).map((role) =>
        h("div", { class: "arkc-wish-one" },
          arkcRoleCard(role, true),
          h("div", null,
            h("small", null, ARKC_ROLE[role].goal),
            button(`${ARKC_ROLE[role].name}を希望`, () => select(role), { disabled: have < 1 }),
          ),
        ),
      ),
    ),
    h("p", { class: "dim small" }, `所持メダル：${have}。希望・当落・支払いはほかの参加者に公開しません。希望はこのゲームだけに効きます。`),
    button("希望せずランダムで参加", () => select(), { kind: "primary" }),
  );
}

/** 第 1 ゲームの後：開示 → 点のまとめ → 次の役職の希望 → 新しい役職の札。終わると s は次のゲームの入場待ちになる */
export async function arkcBetweenGames(s: ArkcState, name: (id: CharId) => string, skipTruth = false): Promise<void> {
  const r = s.past?.at(-1);
  if (!r || s.phase !== "interval") return;
  const game = G.state!, st = openStage("between");
  const press = <T,>(f: (done: (v: T) => void) => void) => new Promise<T>((res) => f(res));
  try {
    if (!skipTruth) await truth(st, s, r, name);
    // 点のまとめ
    const order = [...s.players].sort((a, b) => r.points[b]!.points - r.points[a]!.points || s.priority.indexOf(a) - s.priority.indexOf(b));
    Sound.se("result");
    await press<void>((done) =>
      st.show(
        h("div", { class: "arkc-rv-sum" },
          h("small", null, `${GAME_NAME(r.game)}の点`),
          h("div", { class: "rows" }, order.map((id, i) => {
            const q = r.points[id]!, role = r.roles[id]!;
            return h("div", { class: `row${id === "hero" ? " you" : ""}${role.alive ? "" : " down"}`, style: `--role:${ARKC_ROLE[role.role].color};animation-delay:${i * 0.05}s` },
              face(id), h("span", null, h("b", null, name(id)), h("small", null, `${ARKC_ROLE[role.role].name}・${role.alive ? "生存" : "感染"}`)), h("strong", null, `${q.points}`));
          })),
          h("p", null, "第2ゲームの点と合計して、最後の順位が決まります。", r.marks ? h("b", null, `推理の印：${r.marks.total}人中${r.marks.hit}人が当たり`) : null),
          button("第2ゲームへ", () => done(), { kind: "primary" }),
        ),
      ));
    // 役職の希望
    ARKC.settle?.(game, s);
    for (const id of s.players) s.balances[id] = game.actors[id]?.pieces ?? 0;
    const have = s.balances.hero ?? 0;
    const wish = await press<ArkcRole | undefined>((done) =>
      st.show(h("div", { class: "arkc-rv-wish ark2-choice" }, h("p", { class: "lead" }, h("b", null, "第2ゲーム"), "倒れた人も全員復活。役職を引き直します。"), arkcWishBody(have, done))));
    arkcNextGame(s, wish);
    ARKC.settle?.(game, s);
    G.save();
    // 新しい役職の札
    const role = arkcP(s, "hero").role;
    Sound.se("arkgRoll", { volume: 0.7 });
    st.show(h("div", { class: "arkc-rv-role" }, h("img", { class: "back", src: ark2Asset("ark_role_back"), alt: "" }), h("small", null, "第2ゲームのあなたの役職は——")));
    await st.wait(1500);
    Sound.se(arkcBlack(role) ? "arkgBlack" : "arkgFlip");
    await press<void>((done) =>
      st.show(
        h("div", { class: "arkc-rv-role open", style: `--role:${ARKC_ROLE[role].color}` },
          arkcRoleCard(role),
          h("div", null,
            h("small", null, "第2ゲーム · あなただけの役職"),
            h("h1", null, ARKC_ROLE[role].name),
            h("p", null, ARKC_ROLE[role].goal),
            arkcRoleTips(role, arkcP(s, "hero").knows.map(name)) ?? h("p", null, ARKC_ROLE[role].ability),
            button("第2ゲームを始める", () => done(), { kind: "primary" }),
          ),
        ),
      ));
  } finally { st.close(); }
}
