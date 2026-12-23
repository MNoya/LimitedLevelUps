import { writeFileSync } from "node:fs";
import type { HistoricSet } from "../src/data/setHistory";

const OUTPUT = new URL("../src/data/setHistory.json", import.meta.url);
const MAIN_TYPES = ["core", "expansion"];
const NEVER_DRAFTED_ALONE = ["BIG", "MAT", "TSB", "4BB", "FBB", "SUM"];
const DRAFTED_SUPPLEMENTAL =
  "MMA MM2 MM3 EMA IMA A25 UMA 2XM 2X2 CMM MB2 TSR DMR RVR INR MH1 MH2 MH3 LTR CNS CN2 BBD CMR CLB AKR KLR SIR PIO HBG".split(
    " ",
  );
const RENAMED: Record<string, string> = { "6ED": "Sixth Edition" };
const LISTED_UNDER: Record<string, string> = { RIX: "2017-12-31" };

interface ScryfallSet {
  code: string;
  name: string;
  set_type: string;
  released_at: string;
  digital: boolean;
}

const main = async () => {
  const response = await fetch("https://api.scryfall.com/sets", {
    headers: { "user-agent": "set-history-script/1.0", accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`Scryfall answered ${response.status}`);
  }
  const today = new Date().toISOString().slice(0, 10);
  const { data } = (await response.json()) as { data: ScryfallSet[] };
  const history: HistoricSet[] = [];
  for (const set of data) {
    const code = set.code.toUpperCase();
    const supplemental = DRAFTED_SUPPLEMENTAL.includes(code);
    const main = MAIN_TYPES.includes(set.set_type) && !set.digital && !NEVER_DRAFTED_ALONE.includes(code);
    if (!(main || supplemental) || set.released_at > today) {
      continue;
    }
    const entry: HistoricSet = {
      code,
      name: RENAMED[code] ?? set.name,
      released: LISTED_UNDER[code] ?? set.released_at,
    };
    history.push(supplemental ? { ...entry, supplemental } : entry);
  }
  history.sort((a, b) => b.released.localeCompare(a.released) || a.code.localeCompare(b.code));
  const lines = history.map((set) => `  ${JSON.stringify(set)}`);
  writeFileSync(OUTPUT, `[\n${lines.join(",\n")}\n]\n`);
  console.log(`${history.length} sets saved`);
};

await main();
