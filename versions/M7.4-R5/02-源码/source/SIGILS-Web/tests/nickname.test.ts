import { describe, expect, it } from "vitest";
import { codepointCount, nicknameError, normalizeNickname, trimNickname } from "../apps/web/src/nickname";

describe("nicknameError", () => {
  it("accepts ASCII nicknames", () => {
    expect(nicknameError("A_B-01")).toBeNull();
    expect(nicknameError("Main Inventory")).toBeNull();
  });

  it("accepts an empty nickname, which clears the field", () => {
    expect(nicknameError("")).toBeNull();
  });

  it("accepts Simplified, Traditional and mixed nicknames", () => {
    expect(nicknameError("主仓库")).toBeNull();
    expect(nicknameError("主倉庫")).toBeNull();
    expect(nicknameError("一号仓库 Warehouse 1")).toBeNull();
    expect(nicknameError("仓库 A-01")).toBeNull();
    expect(nicknameError("仓库「东区」")).toBeNull();
  });

  it("counts codepoints, not UTF-16 units", () => {
    expect(codepointCount("主仓库")).toBe(3);
    expect(codepointCount("一号仓库 Warehouse 1")).toBe(16);
    expect(nicknameError("仓".repeat(24))).toBeNull();
    expect(nicknameError("仓".repeat(25))).toContain("24");
  });

  it("rejects nicknames longer than 24 characters", () => {
    expect(nicknameError("a".repeat(25))).toContain("24");
  });

  it("rejects emoji and other characters above U+FFFF", () => {
    expect(nicknameError("仓库📦")).toContain("Emoji");
    expect(nicknameError("\u{1D54F}")).toContain("Emoji");
  });

  it("rejects lone surrogates that cannot be encoded as UTF-8", () => {
    expect(nicknameError("仓库\uD83D")).toContain("Unicode");
    expect(nicknameError("\uDE00ab")).toContain("Unicode");
  });

  it("keeps the byte limit as defence in depth", () => {
    // 24 codepoints of 3 bytes each is exactly 72 bytes, the controller limit.
    expect(new TextEncoder().encode("仓".repeat(24)).length).toBe(72);
    expect(nicknameError("仓".repeat(24))).toBeNull();
  });
});

describe("normalizeNickname", () => {
  it("trims ASCII whitespace from both ends", () => {
    expect(normalizeNickname("  Main Inventory  ")).toBe("Main Inventory");
    expect(normalizeNickname("\t主仓库\n")).toBe("主仓库");
  });

  it("trims the full-width space users type with a CJK IME", () => {
    expect(normalizeNickname("\u3000主仓库\u3000")).toBe("主仓库");
  });

  it("keeps inner spaces untouched", () => {
    expect(normalizeNickname(" 一号仓库 Warehouse 1 ")).toBe("一号仓库 Warehouse 1");
  });

  it("turns a whitespace-only draft into the clear-nickname value", () => {
    expect(normalizeNickname("   ")).toBe("");
    expect(normalizeNickname("\u3000\u3000")).toBe("");
  });

  it("is what validation and submission both see", () => {
    const draft = " " + "仓".repeat(25) + " ";
    const normalized = normalizeNickname(draft);
    expect(codepointCount(normalized)).toBe(25);
    expect(nicknameError(normalized)).toContain("24");
  });

  it("keeps 24 codepoints accepted after trimming", () => {
    expect(nicknameError(normalizeNickname("  " + "仓".repeat(24) + "  "))).toBeNull();
  });
});


describe("trimNickname", () => {
  it("trims only the six ASCII whitespace bytes", () => {
    expect(trimNickname("  Main Inventory  ")).toBe("Main Inventory");
    expect(trimNickname("\t主仓库\n")).toBe("主仓库");
    expect(trimNickname(" \t\n\v\f\r ")).toBe("");
  });

  it("keeps U+00A0 and U+3000, unlike String.trim()", () => {
    expect(trimNickname("\u00A0Inventory")).toBe("\u00A0Inventory");
    expect(trimNickname("\u3000Inventory\u3000")).toBe("\u3000Inventory\u3000");
    expect(trimNickname(" \u00A0Inventory ")).toBe("\u00A0Inventory");
    expect(trimNickname(" \u3000Inventory\t")).toBe("\u3000Inventory");
  });

  it("keeps inner whitespace untouched", () => {
    expect(trimNickname("Main Inventory")).toBe("Main Inventory");
    expect(trimNickname("  A  B  ")).toBe("A  B");
  });
});

