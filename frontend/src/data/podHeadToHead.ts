import type { PodPlayerMatchRow } from "../types/leaderboard";

export interface OpponentRecord {
  key: string;
  slug: string | null;
  displayName: string;
  avatarUrl: string | null;
  wins: number;
  losses: number;
}

export interface HeadToHeadRecord {
  wins: number;
  losses: number;
  matches: PodPlayerMatchRow[];
}

export function mostPlayedOpponents(rows: readonly PodPlayerMatchRow[], slug: string): OpponentRecord[] {
  const byOpponent = new Map<string, OpponentRecord>();
  for (const row of rows) {
    const won = row.winnerSlug === slug;
    if (!won && row.loserSlug !== slug) {
      continue;
    }
    const opponentSlug = won ? row.loserSlug : row.winnerSlug;
    const opponentName = won ? row.loserName : row.winnerName;
    const opponentDisplay = won ? row.loserDisplayName : row.winnerDisplayName;
    const opponentAvatar = won ? row.loserAvatarUrl : row.winnerAvatarUrl;
    const key = opponentSlug ?? `guest:${opponentName}`;
    let record = byOpponent.get(key);
    if (!record) {
      record = {
        key,
        slug: opponentSlug,
        displayName: opponentDisplay ?? opponentName,
        avatarUrl: opponentAvatar,
        wins: 0,
        losses: 0,
      };
      byOpponent.set(key, record);
    }
    if (won) {
      record.wins += 1;
    } else {
      record.losses += 1;
    }
  }
  return [...byOpponent.values()].sort(
    (a, b) => b.wins + b.losses - (a.wins + a.losses) || b.wins - a.wins || a.displayName.localeCompare(b.displayName),
  );
}

export function headToHead(rows: readonly PodPlayerMatchRow[], slug: string, opponentSlug: string): HeadToHeadRecord {
  const matches = rows.filter(
    (row) =>
      (row.winnerSlug === slug && row.loserSlug === opponentSlug) ||
      (row.winnerSlug === opponentSlug && row.loserSlug === slug),
  );
  matches.sort((a, b) => Date.parse(b.eventTime) - Date.parse(a.eventTime) || b.round - a.round);
  let wins = 0;
  for (const match of matches) {
    if (match.winnerSlug === slug) {
      wins += 1;
    }
  }
  return { wins, losses: matches.length - wins, matches };
}
