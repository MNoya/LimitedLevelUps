import { createDevPresetStore } from "../lib/dev-preset-store";

export type CommunityVotes = "real" | "few" | "all";

export const COMMUNITY_VOTES: { value: CommunityVotes; group: string; label: string }[] = [
  { value: "real", group: "Votes", label: "Real" },
  { value: "few", group: "Votes", label: "Some sets below 5" },
  { value: "all", group: "Votes", label: "Fake votes for all sets" },
];

const communityVotesStore = createDevPresetStore<CommunityVotes>("setTiersVotes", ["real", "few", "all"], "real");

export const useCommunityVotes = communityVotesStore.useValue;
export const setCommunityVotes = communityVotesStore.set;
