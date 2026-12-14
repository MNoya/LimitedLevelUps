import type { ReactNode } from "react";
import type { To } from "react-router-dom";
import { SET_TIERS_TITLE } from "../../data/pageTitles";
import type { SetTiers, SetTiersEdit } from "../../data/setTiers";
import { PLAYER_PAGE_MOBILE_BREAKPOINT, useIsMobile } from "../../lib/use-is-mobile";
import type { PlayerIdentity, SetSummary } from "../../types/leaderboard";
import { AAvatar } from "../Brand";
import { PageShell } from "../PageShell";
import { SetTiersBoard } from "./SetTiersBoard";
import { SetTiersPhoneHeader } from "./SetTiersPhoneHeader";
import { SetTiersShare } from "./SetTiersShare";

export const SetTiersShell = ({ backTo, children }: { backTo: To; children: ReactNode }) => {
  const isMobile = useIsMobile(PLAYER_PAGE_MOBILE_BREAKPOINT);
  const content = (
    <section className="relative flex flex-col gap-3 px-[clamp(16px,2.2vw,32px)] pb-6 pt-4 lg:h-full lg:pt-7">
      {children}
    </section>
  );

  if (isMobile) {
    return (
      <div className="page-fade min-h-screen bg-bg text-text">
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
}: {
  identity: PlayerIdentity;
  sets: SetSummary[];
  tiers: SetTiers;
  edit: SetTiersEdit | null;
}) => {
  return (
    <SetTiersBoard
      sets={sets}
      tiers={tiers}
      edit={edit}
      header={
        <>
          <AAvatar displayName={identity.displayName} avatarUrl={identity.avatarUrl} size={40} green />
          <h1 className="font-display text-[26px] leading-none tracking-[0.06em] text-text lg:text-[34px]">
            {`${identity.displayName.toUpperCase()}'S `}
            <span className="text-green">SET TIER LIST</span>
          </h1>
          <span className="flex flex-1 justify-end lg:justify-center">
            {edit ? <SetTiersShare identity={identity} sets={sets} tiers={tiers} /> : null}
          </span>
        </>
      }
    />
  );
};
