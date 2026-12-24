import { expect, test } from "vitest";
import { discordClickPage } from "./discordClickPages";

test.each([
  ["/", "home"],
  ["/pods", "pods"],
  ["/pods/trk-dec-23-early-pod", "pods"],
  ["/pods/guide", "pods-guide"],
  ["/tier-list/TRK", "tier-list"],
  ["/player/noya", "other"],
])("a Discord click on %s counts for %s", (pathname, expectedPage) => {
  const page = discordClickPage(pathname);

  expect(page).toBe(expectedPage);
});
