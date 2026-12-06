import { describe, expect, it } from "vitest";

import { castableWithOneColor, classifyDeckColors, isMonocolorCastableHybrid, type ColorCard } from "./deckColors";

describe("classifyDeckColors", () => {
  it("returns no colors for an empty deck", () => {
    const result = classifyDeckColors([]);

    expect(result.main + result.splash).toBe("");
  });

  it("reads a two-color deck", () => {
    const deck = [...copies(4, spell("{W}")), ...copies(4, spell("{U}")), land("W"), land("U")];

    expect(colorsOf(deck)).toBe("WU");
  });

  it("splashes a color with one card and a land source", () => {
    const deck = [
      ...copies(4, spell("{W}")),
      ...copies(4, spell("{U}")),
      spell("{B}"),
      land("W"),
      land("U"),
      land("B"),
    ];

    expect(colorsOf(deck)).toBe("WUb");
  });

  it("skips a color with no source", () => {
    const deck = [...copies(5, spell("{W}")), spell("{U}"), land("W")];

    expect(colorsOf(deck)).toBe("W");
  });

  it("counts a twobrid only for a color the lands produce", () => {
    const deck = [...copies(4, spell("{2/G}{2/G}")), ...copies(4, spell("{2/R}{2/R}")), land("G")];

    expect(colorsOf(deck)).toBe("G");
    expect(colorsOf([...deck, land("R")])).toBe("RG");
  });

  it("puts a hybrid on the deck color with more land sources and never splashes the other half", () => {
    const deck = [
      ...copies(4, spell("{W}")),
      ...copies(4, spell("{B}")),
      spell("{R/W}"),
      ...copies(9, land("W")),
      ...copies(8, land("B")),
    ];

    expect(colorsOf(deck)).toBe("WB");
  });

  it("drops a hybrid with no land source for either half", () => {
    const deck = [...copies(4, spell("{W}")), spell("{U/R}"), land("W")];

    expect(colorsOf(deck)).toBe("W");
  });

  it("counts a hybrid card that needs both colors toward both", () => {
    const deck = [...copies(3, spell("{G}")), ...copies(3, spell("{W}")), spell("{G}{W}{G/W}"), land("G"), land("W")];

    expect(colorsOf(deck)).toBe("WG");
  });

  it("counts a three-way hybrid with no one-color payment toward every color", () => {
    const deck = [...copies(4, spell("{G/U}{U/R}{R/G}")), land("G"), land("U"), land("R")];

    expect(colorsOf(deck)).toBe("URG");
  });

  it("splashes the colors of an off-color ability when every one has a land source", () => {
    const deck = [
      ...copies(3, spell("{W}")),
      spell("{W}", "WUBRG"),
      land("W"),
      land("U"),
      land("B"),
      land("R"),
      land("G"),
    ];

    expect(colorsOf(deck)).toBe("Wubrg");
  });

  it("keeps an off-color ability all or nothing without a source for each color", () => {
    const deck = [...copies(3, spell("{W}")), spell("{W}", "WUBRG"), land("W"), land("U"), land("B"), land("R")];

    expect(colorsOf(deck)).toBe("W");
  });

  it("skips a card whose colored pips outnumber its land sources", () => {
    const deck = [...copies(4, spell("{W}")), spell("{B}{B}"), land("W"), land("B")];

    expect(colorsOf(deck)).toBe("W");
  });
});

describe("hybrid costs", () => {
  it("knows which single colors pay a cost", () => {
    expect(castableWithOneColor("{W/B}{B}", "B")).toBe(true);
    expect(castableWithOneColor("{W/B}{B}", "W")).toBe(false);
    expect(castableWithOneColor("{2/W}{2/W}", "W")).toBe(true);
    expect(castableWithOneColor("{R}{W/B}", "W")).toBe(false);
  });

  it("treats a hybrid as one-color castable only when some single color pays it", () => {
    expect(isMonocolorCastableHybrid("{1}{G/U}")).toBe(true);
    expect(isMonocolorCastableHybrid("{G/U}{W/B}")).toBe(false);
    expect(isMonocolorCastableHybrid("{1}{G}")).toBe(false);
  });
});

const colorsOf = (cards: ColorCard[]) => {
  const result = classifyDeckColors(cards);
  return result.main + result.splash;
};

const spell = (cost: string, identity?: string): ColorCard => ({
  cost,
  identity: identity ?? [...new Set(cost.match(/[WUBRG]/g) ?? [])].join(""),
  isLand: false,
});

const land = (produces: string): ColorCard => ({ cost: "", identity: produces, isLand: true });

const copies = (count: number, card: ColorCard) => Array.from({ length: count }, () => card);
