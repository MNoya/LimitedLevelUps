import type { PlayerIdentity } from "../types/leaderboard";
import type { AuthUser } from "./AuthContext";

export const identityFromAuthUser = (user: AuthUser, slug?: string): PlayerIdentity => ({
  slug: slug ?? user.username.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
  displayName: user.username,
  avatarUrl: user.avatarUrl,
});
