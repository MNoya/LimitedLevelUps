import { describe, expect, it } from "vitest";

const SOURCES = import.meta.glob<string>(["../**/*.tsx", "../**/*.md"], {
  query: "?raw",
  import: "default",
  eager: true,
});

const TRAILING_ARROW = /(→|->)\s*($|["'`<{])/;

describe("link arrows", () => {
  it("use the ArrowRight icon instead of a typed arrow", () => {
    const offenders = Object.entries(SOURCES).flatMap(([path, source]) =>
      findTrailingArrows(source).map((line) => `${path}: ${line}`),
    );

    expect(offenders).toEqual([]);
  });
});

const findTrailingArrows = (source: string) => {
  const offenders: string[] = [];
  for (const line of source.split("\n")) {
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) {
      continue;
    }
    if (TRAILING_ARROW.test(trimmed)) {
      offenders.push(trimmed);
    }
  }
  return offenders;
};
