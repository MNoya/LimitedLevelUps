import { describe, expect, it } from "vitest";
import WHATS_NEW_SOURCE from "./whats-new.md?raw";

import { isUnseen, parseWhatsNew } from "./whatsNew";

describe("parseWhatsNew", () => {
  it("reads changelog-skill sections newest first with the emoji split from the text", () => {
    const source =
      "## Nov 1, 2026\n🎃 Added a championship\n\n## Dec 6, 2026\n🎁 Wrapped is live\n  Your year in drafts\n" +
      "  ![Wrapped intro](/whats-new-images/wrapped.webp)\n🔗 Link 17lands\n";

    const entries = parseWhatsNew(source);

    expect(entries.map((entry) => entry.date)).toEqual(["2026-12-06", "2026-11-01"]);
    expect(entries[0].items[0]).toEqual({
      emoji: "🎁",
      text: "Wrapped is live",
      detail: "Your year in drafts",
      image: { alt: "Wrapped intro", src: "/whats-new-images/wrapped.webp" },
    });
    expect(entries[0].items[1]).toEqual({ emoji: "🔗", text: "Link 17lands" });
  });
});

describe("whats-new.md", () => {
  it("uses only straight quotes and plain hyphens", () => {
    const typographic = /[\u2018\u2019\u201C\u201D\u2013\u2014\u2026]/;

    const offending = WHATS_NEW_SOURCE.split("\n").filter((line) => typographic.test(line));

    expect(offending).toEqual([]);
  });

  it("has at most one screenshot per day", () => {
    const entries = parseWhatsNew(WHATS_NEW_SOURCE);

    const crowdedDays = entries.filter((entry) => entry.items.filter((item) => item.image).length > 1);

    expect(crowdedDays.map((entry) => entry.date)).toEqual([]);
  });
});

describe("isUnseen", () => {
  it("flags the latest entry until the visitor has seen it", () => {
    const today = new Date("2026-12-07T12:00:00Z");

    const neverVisited = isUnseen("2026-12-06", null, today);
    const sawOlder = isUnseen("2026-12-06", "2026-12-01", today);
    const sawLatest = isUnseen("2026-12-06", "2026-12-06", today);

    expect(neverVisited).toBe(true);
    expect(sawOlder).toBe(true);
    expect(sawLatest).toBe(false);
  });
});
