/** アークの真相の開示：その人がしていた事の文（画面に頼らない。tests/truth_ark.test.ts で記録と照らす） */
import type { CharId } from "../../data/characters";
import { arkcBlack, arkcRoomName, type ArkcGameResult } from "../../matches/ark_chase";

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
    if (by.some((e) => e.gadget === "cast" && e.trick && e.played !== false)) out.push({ text: "あの悲鳴は、放送で流したにせ物だった", tag: "にせ物", tone: "lie" });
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
