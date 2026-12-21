import { describe, expect, it } from "vitest";
import { titleHint, descriptionHint, h1Hint } from "../src/hints";

describe("SEO length hints", () => {
  it("flags missing, short, good and long titles", () => {
    expect(titleHint(null).tone).toBe("bad");
    expect(titleHint("a".repeat(29)).tone).toBe("warn");
    expect(titleHint("a".repeat(30)).tone).toBe("good");
    expect(titleHint("a".repeat(60)).tone).toBe("good");
    expect(titleHint("a".repeat(61)).tone).toBe("warn");
  });

  it("flags missing, short, good and long descriptions", () => {
    expect(descriptionHint(null).tone).toBe("bad");
    expect(descriptionHint("a".repeat(119)).tone).toBe("warn");
    expect(descriptionHint("a".repeat(120)).tone).toBe("good");
    expect(descriptionHint("a".repeat(160)).tone).toBe("good");
    expect(descriptionHint("a".repeat(161)).tone).toBe("warn");
  });

  it("flags zero, one and several H1s", () => {
    expect(h1Hint(0).tone).toBe("bad");
    expect(h1Hint(1).tone).toBe("good");
    expect(h1Hint(2).tone).toBe("warn");
  });
});
