/**
 * ロックダウン・アーク：顔のアイコン → 2 段の顔 → その人の札（推理の印・近くの人に知らせる・狙う）と、頭の上の一言（2026-12-23 本人が決めた見本の形）。
 * - ふだんはアイコン 1 つだけ。押すと顔が 2 段で開き、顔を押すと札に替わる。開いている間も歩き続けられる（全部 pointerdown、時計は止めない）
 * - 顔と名札に付くのは自分で決めた印だけ。誰から聞いたかは残さない（吹き出しとアイコンの横の 3 秒の知らせで終わり）
 * - 一言は白も黒も「〇〇、怪しいかも」で同じ。変わるのは口調だけ（locales/ja/arkc_lines.json）
 * 本体の決まり（聞こえる範囲・待ち時間・信じるか）は matches/ark_chase.ts。
 */
import { t } from "../../i18n/i18n";
import { G } from "../../app/game";
import { NPC_BY_ID, type CharId, type NpcId } from "../../data/characters";
import {
  ARKC_ROLE, ARKC_RULES, arkcAimReply, arkcBlack, arkcHearers, arkcP, arkcValid, arkcVisible,
  type ArkcMark, type ArkcMove, type ArkcSay, type ArkcState,
} from "../../matches/ark_chase";
import { ARK2_ROOM } from "../../matches/ark_deduction_layout";
import { personaLine } from "../../npc/lineCtx";
import { Sound } from "../../audio/audio";
import { h, openLayer, closeLayer, setHidden, uiScale } from "../dom";
import { face, portraitUrl } from "../art";
import { worldToClient } from "../worldscreen";
import "./arkchasetell.css";

export const ARKC_MARK_NAME: Record<ArkcMark, string> = { W: "白確定", w: "たぶん白", b: "たぶん黒", B: "黒確定" };
const MARKS: ArkcMark[] = ["W", "w", "b", "B"];
/** 印の絵：白＝丸・黒＝ひし形。確定＝塗りとチェック、たぶん＝中が抜けて「?」（色が分からなくても形で読める） */
export function arkcMarkIcon(m: ArkcMark | null): HTMLElement {
  const el = h("i", { class: "arkc-mark-ic", "aria-hidden": "true" });
  if (!m) {
    el.innerHTML = '<svg viewBox="0 0 20 20"><path d="M5 5l10 10M15 5 5 15" stroke="#b9c1da" stroke-width="2.4" stroke-linecap="round"/></svg>';
    return el;
  }
  const black = m === "b" || m === "B", sure = m === "W" || m === "B", c = black ? "#e0525c" : "#f6f0dc";
  const shape = black ? '<path d="M10 1.5 18.5 10 10 18.5 1.5 10z"' : '<circle cx="10" cy="10" r="8"';
  el.innerHTML = `<svg viewBox="0 0 20 20">${shape} fill="${sure ? c : "#10162a"}" stroke="${sure ? "#10162a" : c}" stroke-width="${sure ? 1 : 2.2}"/>${
    sure ? `<path d="M6.3 10.2 9 12.8 13.8 7.4" fill="none" stroke="${black ? "#fff" : "#10162a"}" stroke-width="2.2"/>` : `<text x="10" y="14" text-anchor="middle" font-size="11" font-weight="900" fill="${c}">?</text>`}</svg>`;
  return el;
}
const PEOPLE = '<svg viewBox="0 0 38 28" fill="#f3d48a" stroke="#1a1408" stroke-width="1.2"><g opacity=".8"><circle cx="9" cy="10" r="4.5"/><path d="M1 25c0-6 3.5-9 8-9s8 3 8 9z"/><circle cx="29" cy="10" r="4.5"/><path d="M21 25c0-6 3.5-9 8-9s8 3 8 9z"/></g><circle cx="19" cy="8.5" r="6"/><path d="M8.5 27c0-8 4.5-11.5 10.5-11.5S29.5 19 29.5 27z"/></svg>';

export interface ArkcTellCtx {
  s: ArkcState;
  name(id: CharId): string;
  ghost(): boolean;
  /** スタンプの扇が開いている間は、アイコンを隠す */
  fanOpen(): boolean;
  act(m: ArkcMove): boolean;
}
export interface ArkcTell {
  update(): void;
  dispose(): void;
  close(): void;
  /** 2 段の顔を「選ぶ」ために開く（水晶で見る人など） */
  pick(title: string, can: (id: CharId) => boolean, done: (id: CharId) => void): void;
}
/** 倒れたと皆が知っている人（自分・死体が見つかった人）。まだ見つかっていない感染は伏せる */
export const arkcKnownDown = (s: ArkcState, id: CharId) => !arkcP(s, id).alive && (id === "hero" || !!s.bodies.find((b) => b.id === id)?.found);
/** 主人公が正体を知っている黒の仲間（感染者どうしはいつも互いを知っている） */
export const arkcMates = (s: ArkcState): CharId[] => {
  const p = arkcP(s, "hero");
  return arkcBlack(p.role) ? s.players.filter((x) => x !== "hero" && (p.knows.includes(x) || (p.role === "killer" && arkcP(s, x).role === "killer"))) : [];
};

export function installArkcTell(ctx: ArkcTellCtx): ArkcTell {
  const { s } = ctx;
  const hero = () => arkcP(s, "hero");
  const down = (id: CharId) => arkcKnownDown(s, id);
  const live = () => s.phase === "explore" && !ctx.ghost();
  const heroAims = (id: CharId) => (s.aims ?? []).some((a) => a.by === "hero" && a.target === id && a.until > s.t);
  const aimed = (id: CharId) => arkcBlack(hero().role) && (s.aims ?? []).some((a) => a.target === id && a.until > s.t && (a.by === "hero" || hero().knows.includes(a.by)));

  const icon = h("button", { class: "arkc-ppl", type: "button", "aria-label": "顔の一覧を開く", "data-testid": "arkc-people" });
  icon.innerHTML = PEOPLE;
  const iconN = h("b", null, "");
  icon.append(iconN);
  const popEl = h("button", { class: "arkc-pop", type: "button", hidden: true, "data-testid": "arkc-pop" });
  const listEl = h("div", { class: "arkc-faces", hidden: true, "data-testid": "arkc-faces" });
  const cardEl = h("div", { class: "arkc-card", hidden: true, "data-testid": "arkc-card" });
  // 黒だけ：「狙う」の入口（札の中にもあるが、見つけにくかった。2026-12-24 本人「相方に◯◯狙うみたいなのができない」）
  const aimWho = h("span", { class: "who", hidden: true }), aimTx = h("b", null, "狙う");
  const aimBtn = h("button", { class: "arkc-aimbtn", type: "button", hidden: true, "aria-label": "狙う相手を仲間に合図する", "data-testid": "arkc-aim" }, h("img", { src: `${import.meta.env.BASE_URL}assets/ui/ark/chase/act_target_idle.webp`, alt: "" }), aimTx, aimWho);
  const root = h("div", { class: "arkc-tell" }, icon, aimBtn, popEl, listEl, cardEl);
  // 頭の上の物（吹き出し・反応・印・聞こえる範囲の輪）は、操作の部品より下に重ねる
  const world = h("div", { class: "arkc-heads" });
  const ring = h("i", { class: "arkc-ear-ring", hidden: true });
  world.append(ring);
  const worldLayer = openLayer(world, { name: "arkcHeads", modal: false, pausesClock: false });
  const layer = openLayer(root, { name: "arkcTell", modal: false, pausesClock: false });

  // ---------------------------------------------------------------- 開く・閉じる
  let open = false, sel: CharId | null = null, openAt = 0, idleAt = 0;
  let picking: { title: string; can: (id: CharId) => boolean; done: (id: CharId) => void } | null = null;
  let popUntil = 0, popOf: CharId | null = null;
  let listKey = "", cardKey = "", iconKey = "";
  const view = () => {
    setHidden(listEl, !open);
    setHidden(cardEl, !sel);
    icon.classList.toggle("open", open || !!sel);
    if (open || sel) { popEl.hidden = true; popUntil = 0; }
    openAt = performance.now();
    idleAt = openAt + (sel || picking ? 8000 : 4000);
    listKey = cardKey = "";
  };
  const close = () => { if (!open && !sel) return; open = false; sel = null; picking = null; view(); };
  const openList = () => { open = true; sel = null; view(); draw(); };
  const openCard = (id: CharId) => {
    if (id === "hero") return;
    sel = id;
    open = false;
    picking = null;
    Sound.se("select");
    view();
    draw();
  };
  const press = (el: HTMLElement, f: (e: PointerEvent) => void) => {
    el.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); f(e); });
    el.addEventListener("click", (e) => e.stopPropagation());
  };
  press(icon, () => {
    if (open || sel) { Sound.se("back"); close(); return; }
    Sound.se("select");
    openList();
  });
  const matesUp = () => arkcMates(s).filter((x) => arkcP(s, x).alive);
  const myAim = () => (s.aims ?? []).find((a) => a.by === "hero" && a.until > s.t)?.target;
  const aimLeft = () => Math.max(0, Math.ceil(((hero().aimReadyAt ?? 0) - s.t) / 1000));
  /** 仲間に合図して、動けるかどうかの返事をアイコンの横に出す */
  const aimAt = (id: CharId): boolean => {
    const off = heroAims(id);
    if (!arkcValid(s, "hero", { t: "aim", target: id, off }) || !ctx.act({ t: "aim", target: id, off })) return false;
    Sound.se(off ? "back" : "arkgAim");
    if (!off) window.setTimeout(() => {
      if (!live() || !heroAims(id)) return;
      const say = { go: "が向かう", wait: "は待ち時間中", far: "は遠い" };
      pop(id, matesUp().map((x) => `${ctx.name(x)}${say[arkcAimReply(s, x, id)]}`).join("・"));
    }, 700);
    return true;
  };
  press(aimBtn, () => {
    if (open || sel) { Sound.se("back"); close(); return; }
    const now = myAim();
    if (!now && aimLeft() > 0) { Sound.se("error"); return; }
    Sound.se("select");
    picking = { title: "だれを狙う？ 仲間だけに伝わる", can: (id) => heroAims(id) || (!down(id) && arkcValid(s, "hero", { t: "aim", target: id })), done: (id) => void aimAt(id) };
    openList();
  });
  let aimKey = "";
  const drawAim = () => {
    setHidden(aimBtn, !matesUp().length || ctx.fanOpen() || open || !!sel);
    const now = myAim(), left = now ? 0 : aimLeft(), key = `${now ?? ""}|${left}`;
    if (key === aimKey) return;
    aimKey = key;
    aimBtn.classList.toggle("on", !!now);
    aimBtn.classList.toggle("cool", left > 0);
    aimTx.textContent = now ? "合図中" : left ? `${left}秒` : "狙う";
    setHidden(aimWho, !now);
    if (now) aimWho.replaceChildren(face(now));
  };
  press(popEl, () => { if (popOf) openCard(popOf); });
  press(listEl, (e) => {
    if (performance.now() - openAt < 180) return;
    const id = (e.target as HTMLElement).closest<HTMLElement>("[data-face]")?.dataset.face as CharId | undefined;
    if (!id || id === "hero") return;
    if (picking) {
      if (!picking.can(id)) { Sound.se("error"); return; }
      const done = picking.done;
      close();
      done(id);
      return;
    }
    openCard(id);
  });
  press(cardEl, (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-do]");
    if (!b || !sel || performance.now() - openAt < 180) return;
    const id = sel, what = b.dataset.do!;
    b.classList.add("hit");
    if (what === "x") { Sound.se("back"); close(); return; }
    if (what === "tell") {
      if (!arkcValid(s, "hero", { t: "tell", target: id })) { Sound.se("error"); idleAt = performance.now() + 8000; return; }
      if (ctx.act({ t: "tell", target: id })) close();
      return;
    }
    if (what === "aim") {
      if (aimAt(id)) close();
      else Sound.se("error");
      return;
    }
    // 印：同じ印をもう一度押すと消える
    const m = what === "none" ? undefined : (what as ArkcMark);
    const marks = (s.marks ??= {});
    if (m && marks[id] !== m) marks[id] = m;
    else delete marks[id];
    Sound.se("arkgMark");
    draw();
    // 付いたのが見えてから閉じる
    openAt = performance.now() + 400;
    window.setTimeout(() => { if (sel === id) close(); }, 380);
  });
  // 外を押したら閉じる（移動のスティックは歩き続けるための物なので数えない）
  const outside = (e: Event) => {
    if (!open && !sel) return;
    const el = e.target as HTMLElement | null;
    if (!el || root.contains(el) || el.closest?.(".touch-stick")) return;
    if (performance.now() - openAt < 180) return;
    close();
  };
  window.addEventListener("pointerdown", outside, true);

  // ---------------------------------------------------------------- 描く
  const cell = (id: CharId, tag: "button" | "span" = "button") => {
    const m = s.marks?.[id];
    return h(tag, {
      class: `arkc-fcell${down(id) ? " down" : ""}${id === "hero" ? " you" : ""}${m ? ` m-${m === "W" || m === "w" ? "white" : "black"}` : ""}${aimed(id) ? " aim" : ""}${arkcMates(s).includes(id) ? " mate" : ""}${picking && !picking.can(id) ? " off" : ""}`,
      ...(tag === "button" ? { type: "button", "data-face": id, "aria-label": ctx.name(id) } : {}),
    }, h("span", { class: "fc" }, face(id)), m ? h("i", { class: "bdg" }, arkcMarkIcon(m)) : null);
  };
  const people = () => (s.players.length + 1 <= 12 ? s.players : s.players.filter((x) => x !== "hero"));
  const drawIcon = () => {
    const left = s.players.filter((id) => !down(id)).length, key = `${left}/${s.players.length}`;
    if (key !== iconKey) { iconKey = key; iconN.textContent = `残り${left}`; }
  };
  const drawList = () => {
    if (!open) return;
    const key = people().map((id) => `${id}${down(id) ? 1 : 0}${s.marks?.[id] ?? ""}${aimed(id) ? "a" : ""}`).join(",") + arkcMates(s).join() + (picking?.title ?? "");
    if (key === listKey) return;
    listKey = key;
    const left = s.players.filter((id) => !down(id)).length;
    listEl.replaceChildren(
      ...(picking ? [h("b", { class: "arkc-faces-title" }, picking.title)] : []),
      ...people().map((id) => cell(id)),
      h("span", { class: "arkc-faces-left" }, h("b", null, `${left}`), h("small", null, "残り")),
    );
  };
  const drawCard = () => {
    const id = sel;
    if (!id) return;
    const p = hero(), m = s.marks?.[id], ears = arkcHearers(s, "hero").filter((x) => x !== id);
    const cd = Math.max(0, Math.ceil(((p.tellReadyAt ?? 0) - s.t) / 1000)), dead = down(id), mate = arkcMates(s).includes(id);
    const read = p.reads?.[id], canAim = arkcBlack(p.role) && !mate && arkcMates(s).some((x) => arkcP(s, x).alive);
    const aimCd = Math.max(0, Math.ceil(((p.aimReadyAt ?? 0) - s.t) / 1000)), on = heroAims(id);
    const key = [id, m, ears, cd, dead, mate, read?.side, read?.role, canAim, on, on ? 0 : aimCd].join("|");
    if (key === cardKey) return;
    cardKey = key;
    const can = arkcValid(s, "hero", { t: "tell", target: id });
    cardEl.replaceChildren(
      h("div", { class: "hd" },
        h("i", { class: "pic", style: `background-image:url("${portraitUrl(id)}")` }),
        h("div", null,
          h("b", null, ctx.name(id)),
          h("small", null, mate ? `黒の仲間（${ARKC_ROLE[arkcP(s, id).role].name}）` : dead ? "倒れています" : m ? [arkcMarkIcon(m), ARKC_MARK_NAME[m]] : h("span", { class: "none" }, "印なし")),
          read ? h("small", { class: `read ${read.side}` }, `水晶：${read.role ? ARKC_ROLE[read.role].name : read.side === "black" ? "黒" : "白"}`) : null,
        ),
        h("button", { class: "x", type: "button", "data-do": "x", "aria-label": "閉じる" }, "×"),
      ),
      h("div", { class: "mk" },
        MARKS.map((k) => h("button", { type: "button", "data-do": k, "aria-pressed": String(m === k) }, arkcMarkIcon(k), h("span", null, ARKC_MARK_NAME[k]))),
        h("button", { type: "button", "data-do": "none" }, arkcMarkIcon(null), h("span", null, "消す")),
      ),
      h("div", { class: "go" },
        h("button", { class: `tell${can ? "" : " off"}`, type: "button", "data-do": "tell", "aria-disabled": String(!can) }, h("b", null, "近くの人に知らせる"),
          h("span", null, dead ? "倒れています" : cd > 0 ? `あと${cd}秒` : ears.length ? [...ears.slice(0, 5).map((x) => face(x)), "に聞こえる"] : "近くに誰もいない")),
        canAim ? h("button", { class: `aim${!on && (aimCd > 0 || dead) ? " off" : ""}`, type: "button", "data-do": "aim" }, h("img", { src: `${import.meta.env.BASE_URL}assets/ui/ark/chase/act_target_idle.webp`, alt: "" }), on ? "やめる" : aimCd > 0 ? `${aimCd}秒` : "狙う") : null,
      ),
    );
  };
  const draw = () => { drawIcon(); drawAim(); drawList(); drawCard(); };
  const pop = (id: CharId, text: string) => {
    popOf = id;
    popEl.replaceChildren(cell(id, "span"), h("span", { class: "tx" }, text));
    popEl.hidden = true;
    void popEl.offsetWidth;
    setHidden(popEl, open || !!sel);
    popUntil = performance.now() + 3000;
  };

  // ---------------------------------------------------------------- 頭の上：一言・信じた「！」・疑う「？」・自分の印・狙う輪
  type Head = { id: CharId; el: HTMLElement; from: number; until: number; kind: "say" | "react"; se?: () => void };
  let heads: Head[] = [];
  /** 頭の上に、いま何か出ているか。吹き出しは時間が切れても記録が残る（ホールの一言など）ので、時刻まで見る。残った記録で札や印が消えたままになった */
  const talking = (id: CharId, now: number) => {
    const b = G.state!.actors[id].bubble, t = G.state!.simTime;
    return heads.some((x) => x.id === id && now >= x.from) || (!!b && b.until > t && (b.from ?? 0) <= t);
  };
  const badges = new Map<CharId, { el: HTMLElement; key: string }>();
  const aims = new Map<CharId, HTMLElement>(), mateTags = new Map<CharId, HTMLElement>();
  const addHead = (id: CharId, kind: Head["kind"], el: HTMLElement, delay: number, ms: number, se?: () => void) => {
    const now = performance.now();
    heads = heads.filter((x) => { const drop = x.id === id && x.kind === kind && x.from <= now + delay; if (drop) x.el.remove(); return !drop; });
    el.hidden = true;
    world.append(el);
    heads.push({ id, el, from: now + delay, until: now + delay + ms, kind, se });
  };
  const line = (key: "arkc.tell" | "arkc.back", from: CharId, target: CharId, n: number) => {
    const name = target === "hero" ? s.heroName ?? G.state!.hero.name : NPC_BY_ID[target as NpcId]?.short ?? ctx.name(target);
    return (from !== "hero" ? personaLine(key, from, { name, _seed: n }, "\u0000") : null) ?? t(key, { name });
  };
  const sayAloud = (x: ArkcSay) => {
    const seen = x.from === "hero" || arkcVisible(s, "hero", x.from);
    const heard = x.from === "hero" || ctx.ghost() || arkcHearers(s, x.from).includes("hero");
    if (!seen && !heard) return;
    const text = heard ? line(x.back ? "arkc.back" : "arkc.tell", x.from, x.target, x.id) : "……";
    const el = h("div", { class: `arkc-say${x.back || !heard ? " plain" : ""}` }, x.back || !heard ? null : face(x.target), h("span", null, text));
    addHead(x.from, "say", el, 0, x.from === "hero" ? 2800 : 3400, () => Sound.se("arkgTell", { volume: heard ? 0.9 : 0.4 }));
    x.hear.filter((q) => q.id !== "hero").forEach((q, i) => {
      if (!arkcVisible(s, "hero", q.id) && !ctx.ghost()) return;
      addHead(q.id, "react", h("div", { class: `arkc-react${q.ok ? "" : " doubt"}` }, q.ok ? "！" : "？"), 700 + i * 350, 2400, () => Sound.se(q.ok ? "arkgYes" : "arkgNo", { volume: 0.6 }));
    });
    if (heard && !x.back && x.from !== "hero" && !ctx.ghost()) window.setTimeout(() => { if (live()) (x.target === "hero" ? pop(x.from, "あなたを怪しんでいる") : pop(x.target, `${ctx.name(x.from)}から聞いた`)); }, 700);
  };
  let sayDone = Math.max(0, ...(s.says ?? []).map((x) => x.id)), eventDone = Math.max(0, ...s.events.map((e) => e.id)), cueDone = Math.max(0, ...s.cues.map((c) => c.id)), game = s.game ?? 1;
  const news = () => {
    if ((s.game ?? 1) !== game) { game = s.game ?? 1; for (const x of heads) x.el.remove(); heads = []; close(); popEl.hidden = true; }
    for (const x of s.says ?? []) {
      if (x.id <= sayDone) continue;
      if (x.at > s.t) break;
      sayDone = x.id;
      sayAloud(x);
    }
    // 黒の仲間からの「狙う」の合図
    for (const c of s.cues) {
      if (c.id <= cueDone) continue;
      cueDone = c.id;
      if (c.kind === "aim" && c.to === "hero" && c.who && live()) { Sound.se("arkgAim"); pop(c.who, c.by ? `${ctx.name(c.by)}がこの人を狙っている` : "仲間が狙っている"); }
    }
    for (const e of s.events) {
      if (e.id <= eventDone) continue;
      eventDone = e.id;
      if (e.kind === "body" && e.victim && e.victim !== "hero" && live()) pop(e.victim, `${ctx.name(e.victim)}が倒れていた`);
    }
  };

  const place = () => {
    const stage = worldLayer.el.parentElement, sc = uiScale() || 1, rect = stage?.getBoundingClientRect();
    const show = !!rect && s.phase === "explore";
    setHidden(world, !show);
    if (!show) return;
    const W = rect!.width / sc, now = performance.now();
    /** ワールドの点 → 画面の部品の座標 */
    const at = (x: number, y: number): [number, number] | null => {
      const c = worldToClient(ARK2_ROOM, x, y);
      return c && [(c[0] - rect!.left) / sc, (c[1] - rect!.top) / sc];
    };
    const spot = (id: CharId): { x: number; y: number } | null => {
      const a = G.state!.actors[id];
      if (!a || a.pos.room !== ARK2_ROOM) return null;
      return { x: (a.pos.x + (a.step ? (a.step.x - a.pos.x) * a.step.p : 0) + 0.5) * 64, y: (a.pos.y + (a.step ? (a.step.y - a.pos.y) * a.step.p : 0) + 1) * 64 - 10 };
    };
    const seen = (id: CharId) => id === "hero" || (arkcP(s, id).alive && arkcVisible(s, "hero", id));
    heads = heads.filter((x) => { if (now < x.until) return true; x.el.remove(); return false; });
    const boxes: { l: number; r: number; t: number; b: number }[] = [];
    // 新しい一言から順に置き、前の一言と重なる時は前の方を上へ押し上げる
    for (const x of [...heads].reverse()) {
      const q = now >= x.from && seen(x.id) ? spot(x.id) : null, c = q && at(q.x, q.y - 152);
      if (now >= x.from && x.se) { if (c) x.se(); x.se = undefined; }
      setHidden(x.el, !c);
      if (!c) continue;
      const saying = x.kind === "react" && heads.some((y) => y !== x && y.id === x.id && y.kind === "say" && now >= y.from);
      const w = x.el.offsetWidth / 2, hgt = x.el.offsetHeight, cx = Math.min(Math.max(c[0], w + 150), W - w - 12);
      let top = Math.max(c[1] - (x.id === "hero" ? 6 : 44) - (saying ? 66 : 0), 220);
      for (const o of boxes) if (cx - w < o.r && cx + w > o.l && top - hgt < o.b && top > o.t) top = o.t - 14;
      top = Math.max(top, 84 + hgt);
      boxes.push({ l: cx - w, r: cx + w, t: top - hgt, b: top });
      x.el.style.transform = `translate(${cx}px,${top}px) translate(-50%,-100%)`;
    }
    // 黒の仲間：頭の上に役割を出して、白と見分ける
    const mateSet = new Set(arkcMates(s));
    for (const [id, el] of mateTags) if (!mateSet.has(id)) { el.remove(); mateTags.delete(id); }
    for (const id of mateSet) {
      const q = seen(id) ? spot(id) : null, c = q && at(q.x, q.y - 152);
      let el = mateTags.get(id);
      if (!el) { const r = ARKC_ROLE[arkcP(s, id).role]; el = h("i", { class: "arkc-matetag", style: `--role:${r.color}` }, r.name); mateTags.set(id, el); world.prepend(el); }
      setHidden(el, !c || talking(id, now));
      if (c) el.style.transform = `translate(${Math.round(c[0])}px,${Math.round(c[1] - 38)}px) translate(-50%,-50%)`;
    }
    // 自分の付けた印：名札のすぐ上
    for (const id of s.players) {
      const m = s.marks?.[id], q = m && id !== "hero" && !mateSet.has(id) && seen(id) ? spot(id) : null, c = q && at(q.x, q.y - 152);
      let b = badges.get(id);
      if (!c) { if (b) b.el.hidden = true; continue; }
      if (!b || b.key !== m) { b?.el.remove(); b = { el: h("i", { class: "arkc-tagmark" }, arkcMarkIcon(m!)), key: m! }; badges.set(id, b); world.prepend(b.el); }
      const busy = talking(id, now);
      setHidden(b.el, busy);
      b.el.style.transform = `translate(${c[0]}px,${c[1] - 36}px) translate(-50%,-50%)`;
    }
    // 狙う相手（黒の仲間にだけ見える紫の点線の輪）。見えない時は、最後に仲間が見た位置
    const want = new Set((s.aims ?? []).filter((a) => a.until > s.t && aimed(a.target)).map((a) => a.target));
    for (const [id, el] of aims) if (!want.has(id)) { el.remove(); aims.delete(id); }
    for (const id of want) {
      const a = s.aims!.find((x) => x.target === id)!, q = seen(id) ? spot(id) : { x: (a.pos.x + 0.5) * 64, y: (a.pos.y + 1) * 64 - 10 }, c = q && at(q.x, q.y);
      let el = aims.get(id);
      if (!el) { el = h("i", { class: "arkc-aimring" }); aims.set(id, el); world.prepend(el); }
      setHidden(el, !c);
      if (c) el.style.transform = `translate(${c[0]}px,${c[1]}px) translate(-50%,-50%)`;
    }
    // 札を開いている間、聞こえる範囲の輪を床に出す
    const me = sel && !down(sel) ? spot("hero") : null, c0 = me && at(me.x, me.y), c1 = me && at(me.x + ARKC_RULES.tellRange * 64, me.y);
    setHidden(ring, !c0 || !c1);
    if (c0 && c1) {
      const d = (c1[0] - c0[0]) * 2;
      ring.style.width = ring.style.height = `${d}px`;
      ring.style.transform = `translate(${c0[0] - d / 2}px,${c0[1] - d / 2}px)`;
    }
  };

  const update = () => {
    const on = live(), now = performance.now();
    if (!on && (open || sel)) close();
    setHidden(root, !on);
    setHidden(icon, ctx.fanOpen());
    if ((open || sel) && now > idleAt) close();
    if (popUntil && now > popUntil) { popUntil = 0; popEl.hidden = true; }
    news();
    draw();
    place();
  };
  return {
    update,
    close,
    pick(title, can, done) { picking = { title, can, done }; openList(); },
    dispose() {
      window.removeEventListener("pointerdown", outside, true);
      closeLayer(layer);
      closeLayer(worldLayer);
    },
  };
}
