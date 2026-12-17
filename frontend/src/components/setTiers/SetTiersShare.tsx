import { useState } from "react";
import { SKIP_TIER, TIERS } from "../../data/setPoll";
import { isPlaced, tierMembers, type SetTiers } from "../../data/setTiers";
import type { PlayerIdentity, SetSummary } from "../../types/leaderboard";
import { ShareButton, ShareTierListModal, useTierListImage, type ShareCardSpec } from "../setPoll/ShareTierList";
import { DIDNT_PLAY_CAPTION, GlyphFace } from "./parts";

export function SetTiersShare({
  identity,
  sets,
  tiers,
}: {
  identity: PlayerIdentity;
  sets: SetSummary[];
  tiers: SetTiers;
}) {
  const [sharing, setSharing] = useState(false);
  const [includeDidntPlay, setIncludeDidntPlay] = useState(true);
  const members = tierMembers(sets, tiers);
  const hasDidntPlay = members.get(SKIP_TIER)!.length > 0;
  const rows = [...TIERS, SKIP_TIER]
    .map((tier) => ({ tier, sets: members.get(tier)! }))
    .filter((row) => row.tier !== SKIP_TIER || (hasDidntPlay && includeDidntPlay));
  const spec: ShareCardSpec<SetSummary> = {
    owner: { username: identity.displayName, avatarUrl: identity.avatarUrl },
    title: <span className="text-green">SET TIER LIST</span>,
    url: "LimitedLevelUps.com",
    fileName: `${identity.slug}-set-tier-list.png`,
    tileAspect: 1,
    skipCaption: DIDNT_PLAY_CAPTION,
    oneLinePerTier: true,
    ready: true,
    renderTile: (set, height) => (
      <span key={set.code} className="relative shrink-0 border border-black/40" style={{ height, width: height }}>
        <GlyphFace
          set={set}
          glyphSize={Math.round(height * 0.46)}
          codeStyle={{ fontSize: Math.max(10, Math.round(height * 0.22)) }}
          className="absolute inset-0"
        />
      </span>
    ),
  };
  const image = useTierListImage(rows, spec, sharing);

  if (tiers.order.every((code) => !isPlaced(tiers, code))) {
    return null;
  }
  return (
    <>
      <ShareButton iconOnly onClick={() => setSharing(true)} className="lg:hidden" />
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
