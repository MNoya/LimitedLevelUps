import { useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Navigate } from "react-router-dom";
import type { AuthUser } from "../auth/AuthContext";
import { identityFromAuthUser } from "../auth/identityFromAuthUser";
import { useAuth } from "../auth/useAuth";
import { useOwnPlayerSlug } from "../auth/useOwnPlayerSlug";
import { DiscordSignInButton } from "../components/DiscordSignInButton";
import { ErrorState } from "../components/ErrorState";
import { SetTiersBoard } from "../components/setTiers/SetTiersBoard";
import { PlayerSetTiersBoard, SetTiersShell } from "../components/setTiers/SetTiersScreen";
import { playerSlugByDiscordIdKey, useSets } from "../data/hooks";
import { ensurePlayer } from "../data/joinApi";
import { rankableSets, useOwnSetTiers, type SetTiersEdit } from "../data/setTiers";
import { setTiersPath } from "../data/setTiersMeta";

export function SetTierListEntryPage() {
  const { user, loading, signIn } = useAuth();
  const { slug, resolving } = useOwnPlayerSlug();
  const { data: sets } = useSets();

  if (slug) {
    return <Navigate to={setTiersPath(slug)} replace />;
  }
  if (user && !resolving) {
    return <UnlinkedSetTiers user={user} />;
  }
  return (
    <SetTiersShell backTo="/">
      {sets ? (
        <div aria-hidden className="pointer-events-none flex flex-col opacity-40 lg:min-h-0 lg:flex-1">
          <SetTiersBoard
            sets={rankableSets(sets)}
            tiers={EMPTY_PREVIEW}
            edit={PREVIEW_EDIT}
            header={
              <h1 className="font-display text-[26px] leading-none tracking-[0.06em] text-text lg:text-[34px]">
                PLAYER'S <span className="text-green">SET TIER LIST</span>
              </h1>
            }
          />
        </div>
      ) : null}
      {loading || resolving ? null : (
        <div className="absolute inset-x-0 top-28 flex justify-center px-4 lg:top-1/3">
          <DiscordSignInButton label="SIGN IN WITH DISCORD TO RANK YOUR SETS" onSignIn={signIn} />
        </div>
      )}
    </SetTiersShell>
  );
}

const UnlinkedSetTiers = ({ user }: { user: AuthUser }) => {
  const queryClient = useQueryClient();
  const { data: sets, error: setsError } = useSets();
  const { tiers, error: ownError, edit, save } = useOwnSetTiers(undefined, true);
  const error = setsError ?? ownError;
  const rankable = sets ? rankableSets(sets) : null;

  useEffect(() => {
    ensurePlayer()
      .then(save)
      .then(
        () => queryClient.invalidateQueries({ queryKey: playerSlugByDiscordIdKey(user.discordId) }),
        (failure: Error) => console.warn(failure.message),
      );
  }, [user.discordId, queryClient]);

  return (
    <SetTiersShell backTo="/">
      {error ? <ErrorState error={error} compact /> : null}
      {rankable && tiers ? (
        <PlayerSetTiersBoard identity={identityFromAuthUser(user)} sets={rankable} tiers={tiers} edit={edit} />
      ) : null}
    </SetTiersShell>
  );
};

const EMPTY_PREVIEW = { scores: {}, order: [] };
const PREVIEW_EDIT: SetTiersEdit = { place: () => undefined, clear: () => undefined };
