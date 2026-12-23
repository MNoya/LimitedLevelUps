import { lifetimePlayerPath } from "./utils";

export const SET_TIERS_SEGMENT = "set-tier-list";
export const SET_TIERS_ENTRY_PATH = `/${SET_TIERS_SEGMENT}`;
export const SET_RANKING_PATH = `${SET_TIERS_ENTRY_PATH}/community`;
export const PLAYER_SET_TIERS_QUERY = "player-set-tiers";
export const SET_TIER_RANKING_QUERY = "set-tier-ranking";

export const setTiersPath = (slug: string) => `${lifetimePlayerPath(slug)}/${SET_TIERS_SEGMENT}`;
