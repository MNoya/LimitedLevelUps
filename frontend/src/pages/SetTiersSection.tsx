import { Navigate, useMatch } from "react-router-dom";
import { identityFromAuthUser } from "../auth/identityFromAuthUser";
import { useAuth } from "../auth/useAuth";
import { useOwnPlayerSlug } from "../auth/useOwnPlayerSlug";
import { ErrorState } from "../components/ErrorState";
import { CommunityRanking } from "../components/setTiers/CommunityRanking";
import { OwnSetTiers } from "../components/setTiers/OwnSetTiers";
import { SaveFailedNotice } from "../components/setTiers/SaveFailedNotice";
import { PlayerSetTiersBoard, SetTiersShell } from "../components/setTiers/SetTiersScreen";
import { usePlayerIdentity, useSets } from "../data/hooks";
import { rankableSets, usePlayerSetTiers } from "../data/setTiers";
import { SET_RANKING_PATH, setTiersPath } from "../data/setTiersMeta";
import { useSetTiersBallot } from "../data/useSetTiersBallot";
import { lifetimePlayerPath } from "../data/utils";
import type { PlayerIdentity } from "../types/leaderboard";
import { NotFoundPage } from "./NotFoundPage";

export const SetTiersSection = () => {
  const community = useMatch(SET_RANKING_PATH) !== null;
  const slug = useMatch(setTiersPath(":slug"))?.params.slug;
  const { user } = useAuth();
  const { slug: ownSlug, resolving } = useOwnPlayerSlug();
  const ballot = useSetTiersBallot();
  const { data: publicIdentity, isFetched: identityChecked } = usePlayerIdentity(slug ?? "", slug !== undefined);
  const own = slug === ownSlug;
  const identity = publicIdentity ?? (slug && own && user ? identityFromAuthUser(user, slug) : null);

  if (!community && !slug && ownSlug) {
    return <Navigate to={setTiersPath(ownSlug)} replace />;
  }
  if (slug && identityChecked && !resolving && !identity) {
    return <NotFoundPage />;
  }
  return (
    <SetTiersShell backTo={slug ? lifetimePlayerPath(slug) : "/"}>
      {community ? <CommunityRanking ballot={ballot} /> : null}
      {!community && !resolving && own ? <OwnSetTiers ballot={ballot} identity={identity} /> : null}
      {slug && !resolving && !own && identity ? <OtherPlayerSetTiers slug={slug} identity={identity} /> : null}
      {ballot.saveFailed ? <SaveFailedNotice onRetry={ballot.save} /> : null}
    </SetTiersShell>
  );
};

const OtherPlayerSetTiers = ({ slug, identity }: { slug: string; identity: PlayerIdentity }) => {
  const { data: sets, error: setsError } = useSets();
  const { data: tiers, error: tiersError } = usePlayerSetTiers(slug);
  const error = setsError ?? tiersError;
  return (
    <>
      {error ? <ErrorState error={error} compact /> : null}
      {sets && tiers ? (
        <PlayerSetTiersBoard identity={identity} sets={rankableSets(sets)} tiers={tiers} edit={null} />
      ) : null}
    </>
  );
};
