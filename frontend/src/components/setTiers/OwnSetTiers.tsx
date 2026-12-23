import { useEffect, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { identityFromAuthUser } from "../../auth/identityFromAuthUser";
import { useAuth } from "../../auth/useAuth";
import { useOwnPlayerSlug } from "../../auth/useOwnPlayerSlug";
import { playerSlugByDiscordIdKey, useSets } from "../../data/hooks";
import { ensurePlayer } from "../../data/joinApi";
import { rankableSets } from "../../data/setTiers";
import type { SetTiersBallot } from "../../data/useSetTiersBallot";
import type { PlayerIdentity } from "../../types/leaderboard";
import { ErrorState } from "../ErrorState";
import { HeadingRow, SetTiersHeading } from "./SetTiersHeading";
import { PlayerSetTiersBoard } from "./SetTiersScreen";

export const OwnSetTiers = ({ ballot, identity }: { ballot: SetTiersBallot; identity: PlayerIdentity | null }) => {
  const { user } = useAuth();
  const { data: sets, error: setsError } = useSets();
  const { tiers, error: ownError, edit, save, signIn } = ballot;
  const rankable = useMemo(() => (sets ? rankableSets(sets) : null), [sets]);
  const error = setsError ?? ownError;
  useNewPlayer(save);

  return (
    <>
      {error ? <ErrorState error={error} compact /> : null}
      {rankable && tiers ? (
        <PlayerSetTiersBoard
          identity={identity ?? (user ? identityFromAuthUser(user) : null)}
          sets={rankable}
          tiers={tiers}
          edit={edit}
          onSignIn={signIn}
        />
      ) : (
        <HeadingRow>
          <SetTiersHeading active="own" title="Set Tier List" />
        </HeadingRow>
      )}
    </>
  );
};

const useNewPlayer = (save: () => Promise<void>) => {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { slug, resolving } = useOwnPlayerSlug();
  const newDiscordId = resolving || slug ? undefined : user?.discordId;

  useEffect(() => {
    if (!newDiscordId) {
      return;
    }
    ensurePlayer()
      .then(save)
      .then(
        () => queryClient.invalidateQueries({ queryKey: playerSlugByDiscordIdKey(newDiscordId) }),
        (failure: Error) => console.warn(failure.message),
      );
  }, [newDiscordId, queryClient]);
};
