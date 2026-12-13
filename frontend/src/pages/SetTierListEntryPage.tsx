import { Navigate } from "react-router-dom";
import { useAuth } from "../auth/useAuth";
import { useOwnPlayerSlug } from "../auth/useOwnPlayerSlug";
import { DiscordSignInButton } from "../components/DiscordSignInButton";
import { PhoneMenuButton } from "../components/AppHeader";
import { MobilePageHeader } from "../components/PageNav";
import { PageShell } from "../components/PageShell";
import { SetTiersBoard } from "../components/setTiers/SetTiersBoard";
import { useSets } from "../data/hooks";
import { SET_TIERS_TITLE } from "../data/pageTitles";
import { rankableSets, type SetTiersEdit } from "../data/setTiers";
import { setTiersPath } from "../data/setTiersMeta";
import { PLAYER_PAGE_MOBILE_BREAKPOINT, useIsMobile } from "../lib/use-is-mobile";

export function SetTierListEntryPage() {
  const { user, loading, signIn } = useAuth();
  const { slug, resolving } = useOwnPlayerSlug();
  const { data: sets } = useSets();
  const isMobile = useIsMobile(PLAYER_PAGE_MOBILE_BREAKPOINT);

  if (slug) {
    return <Navigate to={setTiersPath(slug)} replace />;
  }
  if (user && !resolving) {
    return <Navigate to={MY_PROFILE_PATH} replace />;
  }
  const content = (
    <section className="relative flex flex-col gap-3 px-[clamp(16px,2.2vw,32px)] pb-6 pt-4 lg:h-full lg:pt-7">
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
    </section>
  );

  if (isMobile) {
    return (
      <div className="page-fade min-h-screen bg-bg text-text">
        <MobilePageHeader backTo="/" trailing={<PhoneMenuButton />} />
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

const MY_PROFILE_PATH = "/player/profile";
const EMPTY_PREVIEW = { scores: {}, order: [] };
const PREVIEW_EDIT: SetTiersEdit = { place: () => undefined, clear: () => undefined };
