import { mkdirSync, writeFileSync } from "node:fs";
import { fetchSetCardPool, type SavedSetCards, type SetCardPool } from "../src/data/setCardPool";

const OUTPUT_DIR = new URL("../src/data/savedSetCards/", import.meta.url);
const USAGE = "Usage: npm run save-set-cards -- TRK NAU";

const main = async () => {
  const setCodes = process.argv.slice(2).filter((arg) => /^[A-Z0-9]{2,5}$/.test(arg));
  if (setCodes.length === 0) {
    throw new Error(USAGE);
  }
  const releaseDates = await fetchReleaseDates();
  mkdirSync(OUTPUT_DIR, { recursive: true });
  for (const setCode of setCodes) {
    const pool = await fetchSetCardPool(setCode);
    if (pool.cards.length === 0) {
      console.log(`${setCode}: no Arena cards, skipped`);
      continue;
    }
    const saved: SavedSetCards = { settled: isSettled(pool, releaseDates.get(setCode)), pool };
    writeFileSync(new URL(`${setCode}.json`, OUTPUT_DIR), JSON.stringify(saved));
    console.log(`${setCode}: ${pool.cards.length} cards, ${saved.settled ? "settled" : "still refreshed"}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
};

const isSettled = (pool: SetCardPool, releasedAt: string | undefined): boolean => {
  const alchemyWindowDays = 120;
  const daysSinceRelease = releasedAt ? (Date.now() - Date.parse(releasedAt)) / 86_400_000 : 0;
  return pool.alchemy.length > 0 || daysSinceRelease > alchemyWindowDays;
};

const fetchReleaseDates = async (): Promise<Map<string, string>> => {
  const response = await fetch("https://api.scryfall.com/sets", {
    headers: { accept: "application/json", "user-agent": "LimitedLevelUps/1.0" },
  });
  const { data }: { data: Array<{ code: string; released_at?: string }> } = await response.json();
  return new Map(data.map((set) => [set.code.toUpperCase(), set.released_at ?? ""]));
};

await main();
