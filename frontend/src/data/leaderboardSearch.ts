export interface NameMatch {
  start: number;
  end: number;
}

export function normalizePlayerQuery(text: string): string {
  return text.trim().replace(/\s+/g, " ");
}

export function playerNameMatch(displayName: string, query: string): NameMatch | null {
  const needle = normalizePlayerQuery(query).toLowerCase();
  if (needle === "") {
    return null;
  }
  const start = displayName.toLowerCase().indexOf(needle);
  return start === -1 ? null : { start, end: start + needle.length };
}

export function filterRowsByPlayer<Row extends { displayName: string }>(
  rows: Row[] | undefined,
  query: string,
): Row[] | undefined {
  if (!rows || normalizePlayerQuery(query) === "") {
    return rows;
  }
  return rows.filter((row) => playerNameMatch(row.displayName, query) !== null);
}
