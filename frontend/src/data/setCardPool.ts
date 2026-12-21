const SCRYFALL_SEARCH = "https://api.scryfall.com/cards/search";
const NO_MATCHES_STATUS = 404;
const PAGE_DELAY_MS = 500;
const SEARCH_QUERY_MAX_LENGTH = 200;

export interface SetCard {
  name: string;
  layout: string;
  collectorNumber: string;
  rarity: string;
  colorIdentity: string[];
  colors: string[];
  manaCost: string | null;
  land: boolean;
  image: string | null;
}

export interface SetCardPool {
  cards: SetCard[];
  specialGuests: SetCard[];
  specialGuestsLabel: string;
  specialGuestsSetCode: string;
  alchemy: SetCard[];
  bonusSheets: BonusSheet[];
}

export interface SavedSetCards {
  settled: boolean;
  pool: SetCardPool;
}

export interface BonusSheet {
  setCode: string;
  label: string;
  craftByDefault: boolean;
  cards: SetCard[];
}

interface ScryfallPrinting {
  name: string;
  set: string;
  collector_number: string;
  rarity: string;
  layout: string;
  type_line?: string;
  color_identity?: string[];
  colors?: string[];
  mana_cost?: string;
  image_uris?: { grid?: string };
  card_faces?: Array<{ mana_cost?: string; colors?: string[]; image_uris?: { grid?: string } }>;
}

const BONUS_SHEETS: Record<string, { setCode: string; label: string; craftByDefault: boolean }[]> = {
  FRA: [{ setCode: "FRC", label: "Commander Sheet", craftByDefault: true }],
  SOS: [{ setCode: "SOA", label: "Mystical Archive", craftByDefault: false }],
  EOE: [{ setCode: "EOS", label: "Stellar Sights", craftByDefault: false }],
  FIN: [{ setCode: "FCA", label: "Through the Ages", craftByDefault: false }],
  SPM: [{ setCode: "MAR", label: "Marvel Universe", craftByDefault: false }],
  TMT: [{ setCode: "PZA", label: "Source Material", craftByDefault: false }],
  OM1: [{ setCode: "OMB", label: "Bonus Sheet", craftByDefault: false }],
  OTJ: [
    { setCode: "OTP", label: "Breaking News", craftByDefault: false },
    { setCode: "BIG", label: "The Big Score", craftByDefault: false },
  ],
  WOE: [{ setCode: "WOT", label: "Enchanting Tales", craftByDefault: false }],
  MOM: [{ setCode: "MUL", label: "Multiverse Legends", craftByDefault: false }],
  BRO: [{ setCode: "BRR", label: "Retro Artifacts", craftByDefault: false }],
  STX: [{ setCode: "STA", label: "Mystical Archive", craftByDefault: false }],
};

const GUEST_SHEETS: Record<string, { setCode: string; label: string }> = {
  TRK: { setCode: "SDS", label: "Stardates" },
};

export function isSetCode(setCode: string): boolean {
  return /^[A-Z0-9]{2,5}$/.test(setCode);
}

export async function fetchSetCardPool(setCode: string): Promise<SetCardPool> {
  const code = setCode.toLowerCase();
  const bonuses = BONUS_SHEETS[setCode] ?? [];
  const bonusClause = bonuses.map((bonus) => ` or set:${bonus.setCode.toLowerCase()}`).join("");
  const guestSheet = GUEST_SHEETS[setCode];
  const guestCode = guestSheet?.setCode.toLowerCase() ?? "spg";
  const guestClause = guestSheet ? `set:${guestCode}` : `(set:${guestCode} date=${code})`;
  const specialGuestsLabel = guestSheet?.label ?? "Special Guests";
  const alchemyCode = `y${code}`;
  const sets = `set:${code} or ${guestClause} or set:${alchemyCode}${bonusClause}`;
  const printings = await scryfallSearch(`game:arena (${sets})`);
  const setPrintings = printings.filter((printing) => printing.set === code);
  if (setPrintings.length === 0) {
    return {
      cards: [],
      specialGuests: [],
      specialGuestsLabel,
      specialGuestsSetCode: guestCode.toUpperCase(),
      alchemy: [],
      bonusSheets: [],
    };
  }
  const guestPrintings = printings.filter((printing) => printing.set === guestCode);
  const bonusSheets = bonuses.map((bonus) => ({
    ...bonus,
    cards: firstPrintingPerName(printings.filter((printing) => printing.set === bonus.setCode.toLowerCase())),
  }));
  return {
    cards: firstPrintingPerName(draftable(setPrintings)),
    specialGuests: firstPrintingPerName(guestPrintings),
    specialGuestsLabel,
    specialGuestsSetCode: guestCode.toUpperCase(),
    alchemy: firstPrintingPerName(printings.filter((printing) => printing.set === alchemyCode)),
    bonusSheets,
  };
}

function draftable(printings: ScryfallPrinting[]): ScryfallPrinting[] {
  let firstBasic = Infinity;
  for (const printing of printings) {
    if (isBasicLand(printing)) {
      firstBasic = Math.min(firstBasic, collectorNumber(printing.collector_number));
    }
  }
  return printings.filter(
    (printing) => !isBasicLand(printing) && collectorNumber(printing.collector_number) < firstBasic,
  );
}

function isBasicLand(printing: ScryfallPrinting): boolean {
  const supertypes = frontTypes(printing);
  return supertypes.includes("Basic") && supertypes.includes("Land");
}

function frontTypes(printing: ScryfallPrinting): string {
  return (printing.type_line ?? "").split(" // ")[0].split("—")[0];
}

function firstPrintingPerName(printings: ScryfallPrinting[]): SetCard[] {
  const first = new Map<string, SetCard>();
  for (const printing of printings) {
    const card = toSetCard(printing);
    const current = first.get(card.name);
    if (!current || compareCollectorNumbers(card, current) < 0) {
      first.set(card.name, card);
    }
  }
  return [...first.values()];
}

export function compareCollectorNumbers(a: SetCard, b: SetCard): number {
  const byNumber = collectorNumber(a.collectorNumber) - collectorNumber(b.collectorNumber);
  if (byNumber !== 0) {
    return byNumber;
  }
  return a.collectorNumber.localeCompare(b.collectorNumber);
}

function toSetCard(printing: ScryfallPrinting): SetCard {
  const frontFace = printing.card_faces?.[0];
  return {
    name: printing.name,
    layout: printing.layout,
    collectorNumber: printing.collector_number,
    rarity: printing.rarity,
    colorIdentity: printing.color_identity ?? [],
    colors: printing.colors ?? frontFace?.colors ?? [],
    manaCost: printing.mana_cost || frontFace?.mana_cost || null,
    land: frontTypes(printing).includes("Land"),
    image: printing.image_uris?.grid ?? frontFace?.image_uris?.grid ?? null,
  };
}

function collectorNumber(value: string): number {
  const digits = value.match(/^\d+/);
  return digits ? Number(digits[0]) : Infinity;
}

export function isScryfallSyntax(text: string): boolean {
  return /(^|\s)-?[a-z]+(:|=|<|>|!=)/i.test(text.trim());
}

export function normalizeScryfallQuery(text: string): string {
  return text.trim().replace(/\s+/g, " ").slice(0, SEARCH_QUERY_MAX_LENGTH);
}

export async function searchSetCardNames(setCode: string, query: string): Promise<string[]> {
  const printings = await scryfallSearch(`set:${setCode.toLowerCase()} (${query})`);
  return [...new Set(printings.map((printing) => printing.name))].sort();
}

async function scryfallSearch(query: string): Promise<ScryfallPrinting[]> {
  const params = new URLSearchParams({ q: query, unique: "prints", order: "review" });
  let url: string | null = `${SCRYFALL_SEARCH}?${params}`;
  const printings: ScryfallPrinting[] = [];
  while (url) {
    const response = await fetch(url, { headers: { accept: "application/json", "user-agent": "LimitedLevelUps/1.0" } });
    if (response.status === NO_MATCHES_STATUS) {
      return printings;
    }
    if (!response.ok) {
      throw new Error(`Scryfall search failed with ${response.status}`);
    }
    const page: { data: ScryfallPrinting[]; next_page?: string } = await response.json();
    printings.push(...page.data);
    url = page.next_page ?? null;
    if (url) {
      await new Promise((resolve) => setTimeout(resolve, PAGE_DELAY_MS));
    }
  }
  return printings;
}
