import { describe, expect, it } from "vitest";

import {
  basicCount,
  deckColors,
  EMPTY_BASICS,
  fillLands,
  filterEntries,
  NO_FILTERS,
  type PoolCard,
} from "./dailySealed";

describe("fillLands", () => {
  it("fills basics up to 17 lands counting nonbasic lands, leaning toward the heavier color", () => {
    const deck = [spell("{W}{W}"), spell("{1}{U}"), land("Ruins"), land("Spaceport")];

    const basics = fillLands(deck, EMPTY_BASICS);

    expect(basicCount(basics)).toBe(15);
    expect(basics.W).toBeGreaterThan(basics.U);
  });

  it("keeps the lighter main color playable in a two-color deck", () => {
    const deck = [
      ...copies(10, spell("{1}{G}")),
      ...copies(2, spell("{G}{G}")),
      ...copies(4, spell("{1}{B}")),
      ...copies(2, spell("{B/G}{B/G}")),
    ];

    const basics = fillLands(deck, EMPTY_BASICS);

    expect(basics.G + basics.B).toBe(17);
    expect(basics.G).toBeGreaterThan(basics.B);
    expect(basics.B).toBeGreaterThanOrEqual(6);
  });

  it("gives a one-card splash three basics", () => {
    const deck = [...copies(8, spell("{1}{W}")), ...copies(8, spell("{1}{U}")), spell("{2}{B}")];

    const basics = fillLands(deck, EMPTY_BASICS);

    expect(basics.B).toBe(3);
    expect(basics.W + basics.U).toBe(14);
  });

  it("replaces the current basics instead of adding to them", () => {
    const deck = [spell("{B}"), spell("{R}")];

    const basics = fillLands(deck, { W: 3, U: 0, B: 9, R: 0, G: 0 });

    expect(basics).toEqual({ W: 0, U: 0, B: 9, R: 8, G: 0 });
  });
});

describe("hybrid mana", () => {
  it("counts a hybrid card toward the deck color it shares instead of as a splash", () => {
    const deck = [spell("{B}"), spell("{1}{B}"), spell("{B}{B}"), spell("{G}"), spell("{2}{G}"), spell("{G}{G}")];
    const hybrids = [spell("{B/R}"), spell("{1}{G/U}")];

    const colors = deckColors([...deck, ...hybrids], { ...EMPTY_BASICS, B: 8, G: 8 });

    expect(colors).toBe("BG");
  });

  it("fills no basics of the hybrid color the deck does not play", () => {
    const deck = [spell("{B}{B}"), spell("{G}{G}"), spell("{B/R}{B/R}")];

    const basics = fillLands(deck, EMPTY_BASICS);

    expect(basics.R).toBe(0);
    expect(basics.B + basics.G).toBe(17);
  });
});

describe("filterEntries by color", () => {
  it("hides colorless cards when a color is selected", () => {
    const entries = [
      { index: 0, card: { ...spell("{W}"), identity: "W" } },
      { index: 1, card: { ...spell("{3}"), identity: "" } },
    ];

    const shown = filterEntries(entries, { ...NO_FILTERS, colors: ["W"] });

    expect(shown.map((entry) => entry.index)).toEqual([0]);
  });

  it("shows colorless cards when Colorless is selected, alongside the chosen colors", () => {
    const entries = [
      { index: 0, card: { ...spell("{W}"), identity: "W" } },
      { index: 1, card: { ...spell("{3}"), identity: "" } },
      { index: 2, card: { ...spell("{U}"), identity: "U" } },
    ];

    const shown = filterEntries(entries, { ...NO_FILTERS, colors: ["W"], colorless: true });

    expect(shown.map((entry) => entry.index)).toEqual([0, 1]);
  });

  it("shows multicolor cards when Multicolor is selected, alongside the chosen colors", () => {
    const entries = [
      { index: 0, card: { ...spell("{W}{U}"), identity: "WU" } },
      { index: 1, card: { ...spell("{B}"), identity: "B" } },
      { index: 2, card: { ...spell("{R}"), identity: "R" } },
    ];

    const shown = filterEntries(entries, { ...NO_FILTERS, colors: ["R"], multicolor: true });

    expect(shown.map((entry) => entry.index)).toEqual([0, 2]);
  });
});

const spell = (cost: string): PoolCard => ({
  name: cost,
  cmc: 1,
  identity: "",
  cost,
  image: "",
  back: null,
  rarity: "common",
  types: ["Instant"],
});

const land = (name: string): PoolCard => ({ ...spell(""), name, cmc: 0, types: ["Land"] });

const copies = (count: number, card: PoolCard) => Array.from({ length: count }, () => card);
