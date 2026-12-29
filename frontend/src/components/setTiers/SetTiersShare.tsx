import { useState } from "react";
import { ALL_TIERS, SKIP_TIER } from "../../data/setPoll";
import { isPlaced, tierMembers, type SetTiers } from "../../data/setTiers";
import { rowWithUsedMarkers, type RowEntry } from "../../data/tierSteps";
import type { PlayerIdentity, SetSummary } from "../../types/leaderboard";
import { ShareButton, ShareTierListModal, useTierListImage, type ShareCardSpec } from "../setPoll/ShareTierList";
import { DIDNT_PLAY_CAPTION } from "./parts";
import { renderShareEntry, shareEntryWidth } from "./shareTile";

export function SetTiersShare({
  identity,
  sets,
  tiers,
}: {
  identity: PlayerIdentity | null;
  sets: SetSummary[];
  tiers: SetTiers;
}) {
  const [sharing, setSharing] = useState(false);
  const [includeDidntPlay, setIncludeDidntPlay] = useState(true);
  const members = tierMembers(sets, tiers);
  const hasDidntPlay = members.get(SKIP_TIER)!.length > 0;
  const rows = ALL_TIERS.filter((tier) => tier !== SKIP_TIER || (hasDidntPlay && includeDidntPlay)).map((tier) => ({
    tier,
    sets: rowWithUsedMarkers(tier, members.get(tier)!, tiers.steps),
  }));
  const spec: ShareCardSpec<RowEntry> = {
    owner: identity ? { username: identity.displayName, avatarUrl: identity.avatarUrl } : null,
    title: <span className="text-green">SET TIER LIST</span>,
    anonymousTitle: (
      <>
        MY <span className="text-green">SET TIER LIST</span>
      </>
    ),
    url: "LimitedLevelUps.com",
    fileName: `${identity?.slug ?? "my"}-set-tier-list.png`,
    tileAspect: 1,
    skipCaption: DIDNT_PLAY_CAPTION,
    oneLinePerTier: true,
    ready: true,
    tileWidth: shareEntryWidth,
    renderTile: renderShareEntry,
  };
  const image = useTierListImage(rows, spec, sharing);

  if (tiers.order.every((code) => !isPlaced(tiers, code))) {
    return null;
  }
  return (
    <>
      <ShareButton iconOnly onClick={() => setSharing(true)} className="ml-auto shrink-0 lg:hidden" />
      <ShareButton onClick={() => setSharing(true)} className="max-lg:hidden" />
      {image.stage}
      {sharing ? (
        <ShareTierListModal
          image={image}
          onClose={() => setSharing(false)}
          options={
            hasDidntPlay ? (
              <label className="flex cursor-pointer select-none items-center gap-2 text-[13px] text-text">
                <input
                  type="checkbox"
                  checked={includeDidntPlay}
                  onChange={(event) => setIncludeDidntPlay(event.target.checked)}
                  className="h-4 w-4 cursor-pointer accent-green"
                />
                Include Didn't Play
              </label>
            ) : null
          }
        />
      ) : null}
    </>
  );
}
