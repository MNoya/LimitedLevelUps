import { botFetch } from "./adminApi";

export type JoinState = "new" | "needs_link" | "relink" | "left" | "joined";

export type JoinResult =
  | "linked"
  | "relinked"
  | "rejoined"
  | "joined"
  | "needs_link"
  | "invalid_format"
  | "rejected_by_17lands"
  | "token_in_use"
  | "too_many_tries"
  | "busy"
  | "unreachable";

export interface HistoryFetch {
  status: "fetching" | "done" | "failed";
  events: number;
}

export interface JoinStatus {
  state: JoinState;
  fetch: HistoryFetch | null;
}

export const fetchJoinStatus = async (): Promise<JoinStatus> => {
  const resp = await botFetch("/join", { method: "GET" });
  if (!resp.ok) {
    throw new Error(`Join status failed (${resp.status})`);
  }
  return resp.json();
};

export const submitJoin = async (link: string | null): Promise<JoinResult> => {
  try {
    const resp = await botFetch("/join", { method: "POST", body: JSON.stringify(link ? { link } : {}) });
    const body = (await resp.json().catch(() => null)) as { result?: JoinResult } | null;
    return body?.result ?? "unreachable";
  } catch {
    return "unreachable";
  }
};

export const ensurePlayer = async (): Promise<void> => {
  const resp = await botFetch("/player", { method: "POST" });
  if (!resp.ok) {
    throw new Error(`Player setup failed (${resp.status})`);
  }
};

export const seventeenLandsToken = (text: string): string | null => {
  const match = text.toLowerCase().match(/[a-f0-9]{32}/);
  return match ? match[0] : null;
};
