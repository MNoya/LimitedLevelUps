import type { ReactNode } from "react";
import { Link, type To } from "react-router-dom";
import { SET_TIERS_ENTRY_PATH } from "../../data/setTiersMeta";
import { withPlacedNonArena } from "../../data/setHistory";
import { SET_TIERS_TITLE } from "../../data/pageTitles";
import type { SetTiers, SetTiersEdit } from "../../data/setTiers";
import { PLAYER_PAGE_MOBILE_BREAKPOINT, useIsMobile } from "../../lib/use-is-mobile";
import { useVisibleHeight } from "../../lib/use-visible-height";
import type { PlayerIdentity, SetSummary } from "../../types/leaderboard";
import { AAvatar } from "../Brand";
import { PageShell } from "../PageShell";
import { CommunityGaps } from "./CommunityGaps";
import { ReleaseSortButton } from "./ReleaseSortButton";
import { SetTiersBoard } from "./SetTiersBoard";
import { SetTiersPhoneHeader } from "./SetTiersPhoneHeader";
import { SetTiersShare } from "./SetTiersShare";
import { SetTiersHeading } from "./SetTiersHeading";

export const SetTiersShell = ({ backTo, children }: { backTo: To; children: ReactNode }) => {
  const isMobile = useIsMobile(PLAYER_PAGE_MOBILE_BREAKPOINT);
  const visibleHeight = useVisibleHeight();
  const content = (
    <section className="relative flex flex-col gap-3 px-[clamp(12px,2.2vw,32px)] pt-1.5 max-lg:min-h-0 max-lg:flex-1 max-lg:pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:h-full lg:pb-6 lg:pt-6">
      {children}
    </section>
  );

  if (isMobile) {
    return (
      <div
        className="page-fade flex h-dvh flex-col overflow-hidden bg-bg text-text"
        style={visibleHeight ? { height: visibleHeight } : undefined}
      >
        <SetTiersPhoneHeader backTo={backTo} />
        {content}
      </div>
    );
  }
  return (
    <PageShell {...SET_TIERS_TITLE} fill footer={false}>
      {content}
    </PageShell>
  );
};

export const PlayerSetTiersBoard = ({
  identity,
  sets,
  tiers,
  edit,
  onSignIn = null,
}: {
  identity: PlayerIdentity | null;
  sets: SetSummary[];
  tiers: SetTiers;
  edit: SetTiersEdit | null;
  onSignIn?: (() => void) | null;
}) => {
  return (
    <SetTiersBoard
      sets={sets}
      tiers={tiers}
      edit={edit}
      footer={edit ? <CommunityGaps sets={sets} tiers={tiers} /> : null}
      header={
        edit || !identity ? (
          <SetTiersHeading
            active="own"
            title={identity ? `${identity.displayName}'s Set Tier List` : "Set Tier List"}
            action={
              <>
                <SetTiersShare identity={identity} sets={withPlacedNonArena(sets, tiers)} tiers={tiers} />
                {edit ? <ReleaseSortButton sets={sets} tiers={tiers} edit={edit} /> : null}
              </>
            }
            signIn={onSignIn ? { label: "LOG IN TO SAVE YOUR LIST", onSignIn } : null}
          />
        ) : (
          <>
            <AAvatar displayName={identity.displayName} avatarUrl={identity.avatarUrl} size={40} green />
            <h1 className="min-w-0 flex-1 font-display text-[19px] leading-none tracking-[0.06em] text-text lg:flex lg:gap-2 lg:text-[34px]">
              <span className="block truncate">{`${identity.displayName.toUpperCase()}'S`}</span>
              <span className="block shrink-0 text-green">SET TIER LIST</span>
            </h1>
            <Link
              to={SET_TIERS_ENTRY_PATH}
              className="flex h-10 shrink-0 items-center border border-green px-3 font-display text-[15px] tracking-[0.12em] text-green no-underline transition-colors hover:bg-green/10"
            >
              RANK YOUR SETS
            </Link>
          </>
        )
      }
    />
  );
};
