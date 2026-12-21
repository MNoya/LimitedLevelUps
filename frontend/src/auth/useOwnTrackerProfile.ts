import { usePlayerSlugByDiscordId } from "../data/hooks";
import { isTrackerUser } from "../data/trackerUsers";
import { useAuth } from "./useAuth";

export function useOwnTrackerProfile(slug: string): boolean {
  const { user } = useAuth();
  const { data: ownSlug } = usePlayerSlugByDiscordId(user?.discordId);
  return isTrackerUser(user?.discordId) && ownSlug === slug;
}
