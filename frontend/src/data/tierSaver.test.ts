import { expect, it, vi } from "vitest";
import type { SetTiers } from "./setTiers";
import { TierSaver } from "./tierSaver";

it("sends the votes of a failed save again with the next one", async () => {
  const start = tiers();
  const signedIn = tiers("FIN", "NEO");
  const afterMove = tiers("FIN", "NEO", "DSK");
  const write = vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
  const outcomes: boolean[] = [];
  const saver = new TierSaver(start, write, (failed) => outcomes.push(failed));
  vi.spyOn(console, "warn").mockImplementation(() => undefined);

  saver.latest = signedIn;
  const first = saver.flush();
  await Promise.resolve();
  saver.latest = afterMove;
  await Promise.all([first, saver.flush()]);

  expect(write).toHaveBeenLastCalledWith(afterMove, start);
  expect(outcomes).toEqual([true, false]);
});

const tiers = (...codes: string[]): SetTiers => ({
  scores: Object.fromEntries(codes.map((code) => [code, 8])),
  order: codes,
});
