export type ManaColor = "W" | "U" | "B" | "R" | "G";

export const MANA_COLORS: ManaColor[] = ["W", "U", "B", "R", "G"];
export const SPLASH_THRESHOLD = 3;

export interface ColorCard {
  cost: string;
  identity: string;
  isLand: boolean;
  produces?: string;
}

export interface DeckColorResult {
  main: string;
  splash: string;
  sinks: Record<ManaColor, number>;
  hybridColor: Map<number, ManaColor>;
}

export const classifyDeckColors = (cards: ColorCard[]): DeckColorResult => new DeckColorClassifier(cards).classify();

export const costColorOptions = (cost: string): Set<string> => {
  const options = new Set<string>();
  for (const face of cost.split(" // ")) {
    let combinations: string[][] = [[]];
    for (const part of costParts(face)) {
      const partColors = part.split("/").filter(isManaColor);
      if (partColors.length === 0) {
        continue;
      }
      combinations = combinations.flatMap((combination) => partColors.map((color) => [...combination, color]));
    }
    for (const combination of combinations) {
      options.add(sortColors(new Set(combination)));
    }
  }
  return options;
};

export const hasHybridCost = (cost: string) => /\w\/\w/.test(cost);

export const isMonocolorCastableHybrid = (cost: string) =>
  hasHybridCost(cost) && [...costColorOptions(cost)].some((option) => option.length === 1);

export const castableWith = (cost: string, colors: string) =>
  [...costColorOptions(cost)].some((option) => [...option].every((color) => colors.includes(color)));

export const castableWithOneColor = (cost: string, color: string) => costColorOptions(cost).has(color);

export const manaCostColors = (cost: string): Set<ManaColor> => {
  const colors = new Set<ManaColor>();
  for (const option of costColorOptions(cost)) {
    for (const color of option) {
      colors.add(color as ManaColor);
    }
  }
  return colors;
};

export const colorPips = (cost: string): Set<ManaColor>[] =>
  costParts(cost.toUpperCase())
    .map((part) => part.split("/"))
    .filter((options) => options.every(isManaColor))
    .map((options) => new Set(options as ManaColor[]));

export const sortColors = (colors: Iterable<string>): string => {
  const present = new Set(colors);
  return MANA_COLORS.filter((color) => present.has(color)).join("");
};

class DeckColorClassifier {
  private sources = new Map<ManaColor, number[]>();
  private landIndexes = new Set<number>();
  private landSources = new Set<ManaColor>();
  private manaSources: Set<ManaColor>[] = [];
  private sinks = new Map<ManaColor, number[]>();
  private abilitySinks = new Map<ManaColor, number[]>();
  private hybridSinks: { index: number; colors: Set<ManaColor> }[] = [];
  private hybridColor = new Map<number, ManaColor>();

  constructor(private readonly cards: ColorCard[]) {}

  classify(): DeckColorResult {
    this.collectSources();
    this.assignSinks();
    this.resolveHybrids();
    let main = "";
    let splash = "";
    const sinks = { W: 0, U: 0, B: 0, R: 0, G: 0 };
    for (const color of MANA_COLORS) {
      sinks[color] = this.read(this.sinks, color).length;
      if (this.isMain(color)) {
        main += color;
      } else if (this.isSplash(color)) {
        splash += color.toLowerCase();
      }
    }
    return { main, splash, sinks, hybridColor: this.hybridColor };
  }

  private collectSources() {
    this.cards.forEach((card, index) => {
      const produced = producedColors(card);
      if (produced.size > 0) {
        this.manaSources.push(produced);
      }
      for (const color of produced) {
        this.listOf(this.sources, color).push(index);
        if (card.isLand) {
          this.landSources.add(color);
        }
      }
      if (card.isLand) {
        this.landIndexes.add(index);
      }
    });
  }

  private assignSinks() {
    this.cards.forEach((card, index) => {
      if (card.isLand) {
        return;
      }
      const costColors = manaCostColors(card.cost);
      const produced = producedColors(card);
      const unproduced = [...identityColors(card)].filter((color) => !produced.has(color));
      const actualColors = new Set<ManaColor>([...costColors, ...unproduced]);
      if (isMonocolorCastableHybrid(card.cost)) {
        this.hybridSinks.push({ index, colors: actualColors });
        return;
      }
      const otherColors = new Set([...identityColors(card)].filter((c) => !costColors.has(c) && !produced.has(c)));
      if (!this.isCastable(card, index)) {
        return;
      }
      if (otherColors.size > 0 && !card.cost.includes("//")) {
        costColors.forEach((color) => this.listOf(this.sinks, color).push(index));
        if (this.qualifiesForAbilitySinks(costColors, otherColors, produced)) {
          otherColors.forEach((color) => this.listOf(this.abilitySinks, color).push(index));
        }
        return;
      }
      actualColors.forEach((color) => this.listOf(this.sinks, color).push(index));
    });
  }

  private resolveHybrids() {
    for (const { index, colors } of this.hybridSinks) {
      const best = this.mostSourcedLandColor(colors);
      if (best !== null) {
        this.listOf(this.sinks, best).push(index);
        this.hybridColor.set(index, best);
      }
    }
  }

  private mostSourcedLandColor(colors: Set<ManaColor>): ManaColor | null {
    let best: ManaColor | null = null;
    let bestCount = 0;
    for (const color of MANA_COLORS) {
      if (!colors.has(color) || !this.landSources.has(color)) {
        continue;
      }
      const count = this.read(this.sources, color).length;
      if (best === null || count > bestCount) {
        best = color;
        bestCount = count;
      }
    }
    return best;
  }

  private isCastable(card: ColorCard, index: number): boolean {
    for (const color of MANA_COLORS) {
      const pipCount = card.cost.split(`{${color}}`).length - 1;
      if (pipCount === 0) {
        continue;
      }
      const sources = this.read(this.sources, color);
      const landCount = sources.filter((source) => this.landIndexes.has(source)).length;
      let nonLandCount = sources.length - landCount;
      if (sources.includes(index)) {
        nonLandCount -= 1;
      }
      if (landCount + Math.floor(nonLandCount / 2) < pipCount) {
        return false;
      }
    }
    return true;
  }

  private qualifiesForAbilitySinks(costColors: Set<ManaColor>, otherColors: Set<ManaColor>, produced: Set<ManaColor>) {
    if (costColors.size === 0 && [...otherColors].every((color) => produced.has(color))) {
      return false;
    }
    if (![...otherColors].every((color) => this.read(this.sources, color).length > 0)) {
      return false;
    }
    const pips = [...otherColors].map((color) => new Set([color]));
    return canAssignDistinctSources(pips, this.manaSources);
  }

  private isMain(color: ManaColor) {
    return this.read(this.sinks, color).length > SPLASH_THRESHOLD && this.sources.has(color);
  }

  private isSplash(color: ManaColor) {
    const abilitySink = this.read(this.abilitySinks, color).length > 0 && this.landSources.has(color);
    const hasSink = this.read(this.sinks, color).length > 0 || abilitySink;
    return hasSink && this.sources.has(color);
  }

  private read(map: Map<ManaColor, number[]>, color: ManaColor): number[] {
    return map.get(color) ?? [];
  }

  private listOf(map: Map<ManaColor, number[]>, color: ManaColor): number[] {
    let list = map.get(color);
    if (!list) {
      list = [];
      map.set(color, list);
    }
    return list;
  }
}

const canAssignDistinctSources = (pips: Set<ManaColor>[], sources: Set<ManaColor>[]): boolean => {
  const pipBySource = new Map<number, number>();
  const matchPip = (pipIndex: number, tried: Set<number>): boolean => {
    for (const [sourceIndex, produced] of sources.entries()) {
      if (tried.has(sourceIndex) || ![...pips[pipIndex]].some((color) => produced.has(color))) {
        continue;
      }
      tried.add(sourceIndex);
      const holder = pipBySource.get(sourceIndex);
      if (holder === undefined || matchPip(holder, tried)) {
        pipBySource.set(sourceIndex, pipIndex);
        return true;
      }
    }
    return false;
  };
  return pips.every((_, pipIndex) => matchPip(pipIndex, new Set()));
};

const costParts = (cost: string): string[] =>
  [...cost.toUpperCase().matchAll(/\{([0-9XWUBRGCP/]+)\}/g)].map((m) => m[1]);

const isManaColor = (value: string): value is ManaColor => (MANA_COLORS as string[]).includes(value);

const identityColors = (card: ColorCard): Set<ManaColor> => new Set([...card.identity].filter(isManaColor));

const producedColors = (card: ColorCard): Set<ManaColor> =>
  new Set([...(card.produces ?? (card.isLand ? card.identity : ""))].filter(isManaColor));
