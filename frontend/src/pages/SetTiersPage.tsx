import { useParams } from "react-router-dom";
import { AAvatar } from "../components/Brand";
import { ErrorState } from "../components/ErrorState";
import { PhoneMenuButton } from "../components/AppHeader";
import { MobilePageHeader } from "../components/PageNav";
import { NotFoundPage } from "./NotFoundPage";
import { PageShell } from "../components/PageShell";
import { SetTiersBoard } from "../components/setTiers/SetTiersBoard";
import { SetTiersShare } from "../components/setTiers/SetTiersShare";
import { usePlayerIdentity, useSets } from "../data/hooks";
import { SET_TIERS_TITLE } from "../data/pageTitles";
import { rankableSets, useOwnSetTiers, usePlayerSetTiers } from "../data/setTiers";
import { lifetimePlayerPath } from "../data/utils";
import { useOwnPlayerSlug } from "../auth/useOwnPlayerSlug";
import { PLAYER_PAGE_MOBILE_BREAKPOINT, useIsMobile } from "../lib/use-is-mobile";

export function SetTiersPage() {
  const { slug = "" } = useParams<{ slug: string }>();
  const own = useOwnPlayerSlug().slug === slug;
  const isMobile = useIsMobile(PLAYER_PAGE_MOBILE_BREAKPOINT);
  const { data: identity, isFetched: identityChecked } = usePlayerIdentity(slug, true);
  const { data: sets, error: setsError } = useSets();
  const { data: publicTiers, error: tiersError } = usePlayerSetTiers(slug, !own);
  const { tiers: ownTiers, error: ownError, edit } = useOwnSetTiers(slug, own);
  const tiers = own ? ownTiers : publicTiers;
  const error = setsError ?? tiersError ?? ownError;
  const rankable = sets ? rankableSets(sets) : null;

  if (identityChecked && !identity) {
    return <NotFoundPage />;
  }

  const profileTo = lifetimePlayerPath(slug);
  const content = (
    <section className="flex flex-col gap-3 px-[clamp(16px,2.2vw,32px)] pb-6 pt-4 lg:h-full lg:pt-7">
      {error ? <ErrorState error={error} compact /> : null}
      {rankable && tiers ? (
        <SetTiersBoard
          sets={rankable}
          tiers={tiers}
          edit={own ? edit : null}
          header={
            <>
              {identity ? (
                <AAvatar displayName={identity.displayName} avatarUrl={identity.avatarUrl} size={40} green />
              ) : null}
              <h1 className="font-display text-[26px] leading-none tracking-[0.06em] text-text lg:text-[34px]">
                {identity ? `${identity.displayName.toUpperCase()}'S ` : ""}
                <span className="text-green">SET TIER LIST</span>
              </h1>
              <span className="flex flex-1 justify-end lg:justify-center">
                {own && identity ? <SetTiersShare identity={identity} sets={rankable} tiers={tiers} /> : null}
              </span>
            </>
          }
        />
      ) : null}
    </section>
  );

  if (isMobile) {
    return (
      <div className="page-fade min-h-screen bg-bg text-text">
        <MobilePageHeader backTo={profileTo} trailing={<PhoneMenuButton />} />
        {content}
      </div>
    );
  }
  return (
    <PageShell {...SET_TIERS_TITLE} fill footer={false}>
      {content}
    </PageShell>
  );
}
