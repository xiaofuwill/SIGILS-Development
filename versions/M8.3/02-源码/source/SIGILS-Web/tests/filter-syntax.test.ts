import { describe, expect, it } from "vitest";
import { FILTER_EXAMPLES, FILTER_SYNTAX, FILTER_GUIDE } from "../packages/filter-syntax/src/index";

describe("v4.3 filter documentation contract", () => {
  it("documents Create Glob question mark as one character", () => expect(FILTER_SYNTAX.glob.question).toContain("exactly one"));
  it("keeps legacy addr syntax distinct from Glob", () => expect(FILTER_SYNTAX.legacyAddress).toContain("substring"));
  it("includes examples for whitelist, blacklist, and legacy address filters", () => {
    const examples = FILTER_EXAMPLES.map(x => x.expression);
    expect(examples).toContain("#warehouse");
    expect(examples).toContain("!#warehouse");
    expect(examples).toContain("addr:warehouse");
  });
  it("uses OR for alternatives and AND for multiple exclusions", () => {
    const byName = Object.fromEntries(FILTER_EXAMPLES.map(x => [x.name, x.expression]));
    expect(byName["并列白名单"]).toBe("&iron_ingot|&gold_ingot");
    expect(byName["并列黑名单"]).toBe("!&iron_ingot !&gold_ingot");
    expect(byName["只放行其他包裹"]).toBe("#* !#warehouse !#factory");
  });
  it("starts with plain ID lists and keeps anchors in advanced matching", () => {
    expect(FILTER_GUIDE[0]!.examples.map(item => item.expression)).toEqual([
      "&iron_ingot", "!&iron_ingot", "&iron_ingot|&gold_ingot", "!&iron_ingot !&gold_ingot",
    ]);
    expect(FILTER_GUIDE.slice(0,3).flatMap(g=>g.examples).every(item => !item.expression.includes("^") && !item.expression.endsWith("$"))).toBe(true);
    expect(FILTER_GUIDE[3]!.examples.map(item=>item.expression)).toContain("&^stone$");
  });
  it("provides unique, nonempty samples for all guide sections", () => {
    expect(FILTER_GUIDE.map(group => group.title)).toEqual(["基础名单", "组合过滤", "特殊过滤", "高级匹配"]);
    expect(new Set(FILTER_EXAMPLES.map(item => item.expression)).size).toBe(FILTER_EXAMPLES.length);
    expect(FILTER_EXAMPLES.every(item => item.name && item.expression && item.meaning)).toBe(true);
  });
});
