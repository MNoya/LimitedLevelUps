import { useMemo } from "react";
import { Link } from "react-router-dom";
import { PageShell } from "../components/PageShell";
import { Container } from "../components/Container";
import { AAvatar } from "../components/Brand";
import { Record } from "../components/Record";
import { useOwnPlayerSlug } from "../auth/useOwnPlayerSlug";
import { RowSkeletons } from "../components/RowSkeletons";
import { usePlayerIdentity, usePlayerPodMatches } from "../data/hooks";
import { mostPlayedOpponents } from "../data/podHeadToHead";
import { podHeadToHeadPath } from "../data/podPageMeta";
import { lifetimePlayerPath, winPct } from "../data/utils";
import { cn } from "../lib/utils";
import { useIsMobile } from "../lib/use-is-mobile";

export function PodHeadToHeadListPage() {
  const isMobile = useIsMobile();
  const { slug: mySlug, resolving } = useOwnPlayerSlug();
  const slug = mySlug ?? "";
  const ownView = !!mySlug;
  const { data: matches, error } = usePlayerPodMatches(ownView ? slug : undefined);
  const { data: player } = usePlayerIdentity(slug, ownView);
  const opponents = useMemo(() => (matches ? mostPlayedOpponents(matches, slug) : undefined), [matches, slug]);

  if (!ownView && !resolving) {
    return (
      <PageShell subtitle="POD DRAFTS">
        <Container className="py-10 max-w-[900px]">
          <p className="text-subtle text-[15px] text-center">Log in to see your own Head to Head</p>
        </Container>
      </PageShell>
    );
  }

  const name = player?.displayName ?? slug;
  let wins = 0;
  let losses = 0;
  for (const opponent of opponents ?? []) {
    wins += opponent.wins;
    losses += opponent.losses;
  }
  const grid = isMobile ? "minmax(0,1fr) 64px 52px" : "minmax(0,1fr) 90px 90px 80px";

  return (
    <PageShell subtitle="POD DRAFTS">
      <Container className="py-5 md:py-7 max-w-[900px]">
        <section className="border border-border bg-surface flex items-center gap-4 p-4 md:p-6">
          {player ? (
            <Link to={lifetimePlayerPath(slug)} className="shrink-0">
              <AAvatar displayName={name} avatarUrl={player.avatarUrl ?? null} size={56} />
            </Link>
          ) : (
            <span className="h-14 w-14 shrink-0 bg-surface2 animate-pulse" />
          )}
          <div className="min-w-0 flex-1">
            <div className="font-display text-[13px] tracking-[0.2em] text-muted">HEAD TO HEAD</div>
            {player ? (
              <div className="font-display text-[clamp(22px,4vw,34px)] leading-none tracking-[0.04em] mt-1 truncate">
                {name.toUpperCase()}
              </div>
            ) : (
              <div className="mt-1 h-[30px] w-48 max-w-full bg-surface2 animate-pulse" />
            )}
          </div>
          <div className="flex flex-col items-end gap-1">
            <span className="font-display text-[12px] tracking-[0.2em] text-muted">POD RECORD</span>
            {opponents ? (
              <Record mono wins={wins} losses={losses} separatorMargin={4} className="font-display text-[28px] leading-none" />
            ) : (
              <span className="h-[28px] w-[62px] bg-surface2 animate-pulse" />
            )}
          </div>
        </section>

        <div className="mt-6">
          {error ? (
            <p className="text-subtle text-[14px] p-4">Could not load pod matches</p>
          ) : opponents && opponents.length === 0 ? (
            <p className="text-subtle text-[14px] p-4">You have no pod matches yet</p>
          ) : (
            <>
              <div
                className="grid items-center gap-x-3 h-[38px] px-2 border-b border-border font-display text-[13px] leading-[13px] tracking-[0.14em] text-muted"
                style={{ gridTemplateColumns: grid }}
              >
                <span>OPPONENT</span>
                {!isMobile && <span className="text-center">MATCHES</span>}
                <span className="text-center">RECORD</span>
                <span className="text-center">WIN %</span>
              </div>
              {!opponents && (
                <RowSkeletons
                  count={8}
                  cells={isMobile ? ["avatarName", "short", "short"] : ["avatarName", "short", "short", "short"]}
                  gridTemplateColumns={grid}
                  rowClassName="grid items-center gap-x-3 min-h-[52px] px-2 border-b border-border"
                />
              )}
              {(opponents ?? []).map((opponent) => {
                const body = (
                  <>
                    <span className="flex items-center gap-3 min-w-0">
                      <AAvatar displayName={opponent.displayName} avatarUrl={opponent.avatarUrl} size={30} />
                      <span
                        className={cn(
                          "font-display text-[17px] leading-none tracking-[0.04em] truncate",
                          opponent.slug ? "text-text group-hover:text-green transition-colors" : "text-subtle",
                        )}
                      >
                        {opponent.displayName.toUpperCase()}
                      </span>
                    </span>
                    {!isMobile && (
                      <span className="font-num text-[14px] text-subtle text-center">
                        {opponent.wins + opponent.losses}
                      </span>
                    )}
                    <Record centered className="font-num text-[15px] w-full" wins={opponent.wins} losses={opponent.losses} />
                    <span className="font-num text-[14px] text-subtle text-center">
                      {winPct(opponent.wins, opponent.losses)}%
                    </span>
                  </>
                );
                const rowClass = "grid items-center gap-x-3 min-h-[52px] px-2 border-b border-border";
                return opponent.slug ? (
                  <Link
                    key={opponent.key}
                    to={podHeadToHeadPath(opponent.slug)}
                    className={cn(rowClass, "group no-underline text-inherit hover:bg-surface2 transition-colors")}
                    style={{ gridTemplateColumns: grid }}
                  >
                    {body}
                  </Link>
                ) : (
                  <div key={opponent.key} className={rowClass} style={{ gridTemplateColumns: grid }}>
                    {body}
                  </div>
                );
              })}
            </>
          )}
        </div>
      </Container>
    </PageShell>
  );
}
