import { it, expect } from "vitest";
import { arkSpeech, arkAddress } from "../src/ui/arkdialogue";
import { withEmoji } from "../src/npc/emoji";
it("preserves speaker pronouns, public honorifics and private distance", () => {
  expect(arkAddress("npc_02_kanzaki", "npc_03_kurose", "ココ", false)).toBe(
    "ココさん",
  );
  expect(arkAddress("npc_03_kurose", "npc_05_shiraishi", "クロエ", false)).toBe(
    "クロエさん",
  );
  expect(arkAddress("npc_03_kurose", "npc_05_shiraishi", "クロエ", true)).toBe(
    "クロエ",
  );
  expect(arkAddress("npc_06_kiryu", "hero", "プレイヤー", true)).toBe("お前");
  expect(
    arkSpeech("npc_07_tachibana", "report", "私が見ました。"),
  ).not.toContain("私");
  expect(
    arkSpeech("npc_02_kanzaki", "accept", "根拠を確認します。", true, 1),
  ).toContain("ます。");
  expect(arkSpeech("npc_08_dojima", "report", "確認した。")).toMatch(/^……/);
  expect(
    arkSpeech("npc_02_kanzaki", "accept", "確認します。", true, 0),
  ).not.toBe(arkSpeech("npc_02_kanzaki", "accept", "確認します。", true, 1));
});
it("reuses the existing emoji policy with no spoken emoji or unearned Rosalie hearts", () => {
  for (let i = 0; i < 30; i++) {
    const text = arkSpeech("npc_11_kisaragi", "accept", "いいわ。", true, i);
    expect(text).not.toContain("♡");
    expect(
      withEmoji(text, "npc_11_kisaragi", `Warm${i}`, "ja", 49),
    ).not.toContain("♡");
    expect(
      withEmoji(text, "npc_11_kisaragi", `refuse${i}`, "ja", 100),
    ).not.toContain("♡");
    expect(
      withEmoji(text, "npc_11_kisaragi", `Warm${i}`, "en", 100),
    ).not.toContain("♡");
  }
  let coco = 0;
  for (let i = 0; i < 40; i++) {
    const raw = arkSpeech(
      "npc_03_kurose",
      "accept",
      "一緒に考えよう。",
      true,
      i,
    );
    if (withEmoji(raw, "npc_03_kurose", `Yes${i}`, "ja", 0) !== raw) coco++;
  }
  expect(coco).toBeGreaterThan(0);
});
