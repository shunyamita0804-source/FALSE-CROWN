/** DAY4 introduction precedes team formation; there is no tablet reception. */
import { G } from "../app/game";
import type { MatchSlot } from "../core/types";
import { h } from "./dom";
import { releaseZoom, screenZoom } from "./asmbrief";
import { setScreenProvider } from "./worldscreen";
export async function ccBriefing(_slot: MatchSlot): Promise<void> {
  G.fieldVisible = true;
  G.camFocus = { x: 8, y: 4 };
  const labels = { order: "DAY4 クラウン・マッチ", sub: "9人 · 3チーム" };
  setScreenProvider("main_arena", () => ({
    key: "cc-brief",
    build: () =>
      h(
        "div",
        { class: "ark-screen-preview" },
        h("small", null, labels.order),
        h("h1", null, "CROWN CHASE"),
        h("b", null, "クラウンチェイス"),
        h("p", null, "戦闘・協力・分配交渉"),
      ),
  }));
  await screenZoom("CROWN CHASE", "in", labels);
  releaseZoom();
  try {
    await G.ui.rulesScreen("cc", { prison: false });
    await screenZoom("CROWN CHASE", "out", labels);
  } finally {
    G.camFocus = null;
    setScreenProvider("main_arena", null);
  }
}
