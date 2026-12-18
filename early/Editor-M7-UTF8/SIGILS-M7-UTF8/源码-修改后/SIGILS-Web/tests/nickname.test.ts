import { describe, expect, it } from "vitest";
import { codepointCount, nicknameError } from "../apps/web/src/nickname";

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
