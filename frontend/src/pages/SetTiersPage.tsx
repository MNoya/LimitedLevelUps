import { useParams } from "react-router-dom";
import { identityFromAuthUser } from "../auth/identityFromAuthUser";
import { useAuth } from "../auth/useAuth";
import { useOwnPlayerSlug } from "../auth/useOwnPlayerSlug";
import { ErrorState } from "../components/ErrorState";
import { PlayerSetTiersBoard, SetTiersShell } from "../components/setTiers/SetTiersScreen";
import { usePlayerIdentity, useSets } from "../data/hooks";
import { rankableSets, useOwnSetTiers, usePlayerSetTiers } from "../data/setTiers";
import { lifetimePlayerPath } from "../data/utils";
import { NotFoundPage } from "./NotFoundPage";

export function SetTiersPage() {
  const { slug = "" } = useParams<{ slug: string }>();
  const { user } = useAuth();
  const ownSlug = useOwnPlayerSlug();
  const own = ownSlug.slug === slug;
  const { data: publicIdentity, isFetched: identityChecked } = usePlayerIdentity(slug, true);
  const { data: sets, error: setsError } = useSets();
  const { data: publicTiers, error: tiersError } = usePlayerSetTiers(slug, !own);
  const { tiers: ownTiers, error: ownError, edit } = useOwnSetTiers(slug, own);
  const ownIdentity = own && user ? identityFromAuthUser(user, slug) : null;
  const identity = publicIdentity ?? ownIdentity;
  const tiers = own ? ownTiers : publicTiers;
  const error = setsError ?? tiersError ?? ownError;
  const rankable = sets ? rankableSets(sets) : null;
  const ready = !ownSlug.resolving && identity && rankable && tiers;

  if (identityChecked && !ownSlug.resolving && !identity) {
    return <NotFoundPage />;
  }
  return (
    <SetTiersShell backTo={lifetimePlayerPath(slug)}>
      {error ? <ErrorState error={error} compact /> : null}
      {ready ? <PlayerSetTiersBoard identity={identity} sets={rankable} tiers={tiers} edit={own ? edit : null} /> : null}
    </SetTiersShell>
  );
}
