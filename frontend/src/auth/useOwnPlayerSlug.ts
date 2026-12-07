import { useAuth } from "./useAuth";
import { usePlayerSlugByDiscordId } from "../data/hooks";

export const useOwnPlayerSlug = () => {
  const { user, loading } = useAuth();
  const { data: slug, isLoading } = usePlayerSlugByDiscordId(user?.discordId);
  return { slug: slug ?? undefined, resolving: loading || (!!user && isLoading) };
};
