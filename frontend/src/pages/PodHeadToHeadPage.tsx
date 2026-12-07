import { useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import { PageShell } from "../components/PageShell";
import { BackButton } from "../components/PageNav";
import { Container } from "../components/Container";
import { SectionHeading } from "../components/SectionHeading";
import { AAvatar, SetGlyph, podEventGlyphCode } from "../components/Brand";
import { Record } from "../components/Record";
import { useOwnPlayerSlug } from "../auth/useOwnPlayerSlug";
import { RowSkeletons } from "../components/RowSkeletons";
import { POD_HEAD_TO_HEAD_PATH } from "../data/podPageMeta";
import { usePlayerIdentity, usePlayerPodMatches, usePodEventsByIds } from "../data/hooks";
import { headToHead } from "../data/podHeadToHead";
import { fmtShortDate, lifetimePlayerPath } from "../data/utils";
import { cn } from "../lib/utils";
import { useIsMobile } from "../lib/use-is-mobile";

export function PodHeadToHeadPage() {
  const { opponent = "" } = useParams<{ opponent: string }>();
  const isMobile = useIsMobile();
  const { slug: mySlug, resolving } = useOwnPlayerSlug();
  const slug = mySlug ?? "";
  const ownView = !!mySlug;
  const { data: matches, error } = usePlayerPodMatches(ownView ? slug : undefined);
  const { data: player } = usePlayerIdentity(slug, true);
  const { data: rival } = usePlayerIdentity(opponent, true);

  const record = useMemo(() => (matches ? headToHead(matches, slug, opponent) : undefined), [matches, slug, opponent]);
  const eventIds = useMemo(() => [...new Set(record?.matches.map((m) => m.eventId) ?? [])], [record]);
  const { data: events } = usePodEventsByIds(eventIds);
  const eventsById = useMemo(() => new Map((events ?? []).map((e) => [e.eventId, e])), [events]);

  const playerName = player?.displayName ?? slug;
  const rivalName = rival?.displayName ?? opponent;

  const score = record ? (
    <span className="flex items-center gap-3 font-display leading-none text-[clamp(44px,9vw,64px)] text-text">
      <span>{record.wins}</span>
      <span className="block w-[14px] h-[3px] bg-white/50" />
      <span>{record.losses}</span>
    </span>
  ) : (
    <span className="h-12 w-24 bg-surface2 animate-pulse" />
  );

  if (!ownView && !resolving) {
    return (
      <PageShell subtitle="POD DRAFTS">
        <Container className="py-10 max-w-[1100px]">
          <p className="text-subtle text-[15px] text-center">Log in to see your own Head to Head</p>
        </Container>
      </PageShell>
    );
  }

  return (
    <PageShell subtitle="POD DRAFTS">
      <Container className="py-5 md:py-7 max-w-[1100px]">
        <BackButton to={POD_HEAD_TO_HEAD_PATH} label="HEAD TO HEAD" />
        <section className="relative overflow-hidden border border-border bg-surface">
          <span
            className="absolute inset-0 [clip-path:polygon(0_0,56%_0,44%_100%,0_100%)]"
            style={{ background: `linear-gradient(90deg, ${YOU_TONE}55 0%, ${YOU_TONE}00 60%)` }}
          />
          <span
            className="absolute inset-0 [clip-path:polygon(56%_0,100%_0,100%_100%,44%_100%)]"
            style={{ background: `linear-gradient(270deg, ${RIVAL_TONE}55 0%, ${RIVAL_TONE}00 60%)` }}
          />
          <svg className="absolute inset-0 w-full h-full" preserveAspectRatio="none" viewBox="0 0 100 100">
            <line x1={56} y1={0} x2={44} y2={100} stroke="rgba(255,255,255,0.3)" strokeWidth={0.4} />
          </svg>
          <div className="relative grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 px-4 py-6 md:py-8">
            <Fighter slug={slug} name={playerName} avatarUrl={player?.avatarUrl ?? null} tone={YOU_TONE} />
            <span className="[text-shadow:0_2px_12px_rgba(0,0,0,0.9)]">{score}</span>
            <Fighter slug={opponent} name={rivalName} avatarUrl={rival?.avatarUrl ?? null} tone={RIVAL_TONE} />
          </div>
        </section>

        <div className="mt-6">
          <SectionHeading label="MATCHES" count={record?.matches.length} unit="PLAYED" compact={isMobile} />
          {error ? (
            <p className="text-subtle text-[14px] p-4">Could not load pod matches</p>
          ) : record && record.matches.length === 0 ? (
            <p className="text-subtle text-[14px] p-4">No pod matches between these two players yet</p>
          ) : !record ? (
            <RowSkeletons
              count={5}
              cells={isMobile ? ["short", "text", "short"] : ["short", "text", "short", "short"]}
              gridTemplateColumns={isMobile ? "62px minmax(0,1fr) 44px" : "90px minmax(0,1fr) 60px 80px"}
              rowClassName="grid items-center gap-x-3 min-h-[48px] px-2 border-b border-border"
            />
          ) : (
            record.matches.map((match) => {
              const event = eventsById.get(match.eventId);
              const won = match.winnerSlug === slug;
              return (
                <div
                  key={`${match.eventId}-${match.round}`}
                  className="grid items-center gap-x-3 min-h-[48px] px-2 border-b border-border"
                  style={{
                    gridTemplateColumns: isMobile ? "62px minmax(0,1fr) 44px" : "90px minmax(0,1fr) 60px 80px",
                  }}
                >
                  <span className="font-display text-[14px] tracking-[0.08em] text-subtle tabular-nums">
                    {fmtShortDate(match.eventTime)}
                  </span>
                  {event ? (
                    <Link
                      to={`/pods/${event.slug}`}
                      className="flex items-center gap-2.5 min-w-0 no-underline text-text hover:text-green transition-colors"
                    >
                      <SetGlyph code={podEventGlyphCode(event)} size={20} className="text-white shrink-0" />
                      <span className="font-display text-[16px] tracking-[0.04em] truncate">
                        {event.name.toUpperCase()}
                      </span>
                    </Link>
                  ) : (
                    <span className="h-3.5 w-40 bg-surface2 animate-pulse" />
                  )}
                  {!isMobile && (
                    <span className="font-display text-[14px] tracking-[0.1em] text-muted text-right">
                      R{match.round}
                    </span>
                  )}
                  <span
                    className={cn(
                      "font-display text-[15px] tracking-[0.1em] text-right",
                      won ? "text-green" : "text-red",
                    )}
                  >
                    {won ? "WIN" : "LOSS"}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </Container>
    </PageShell>
  );
}

const YOU_TONE = "#5fae62";
const RIVAL_TONE = "#e0614f";

function Fighter({
  slug,
  name,
  avatarUrl,
  tone,
}: {
  slug: string;
  name: string;
  avatarUrl: string | null;
  tone: string;
}) {
  return (
    <Link
      to={lifetimePlayerPath(slug)}
      className="group flex flex-col items-center gap-3 min-w-0 no-underline text-inherit"
    >
      <span className="shrink-0 rounded-full overflow-hidden" style={{ boxShadow: `0 0 0 2px ${tone}` }}>
        <AAvatar displayName={name} avatarUrl={avatarUrl} size={72} />
      </span>
      <span className="font-display text-[clamp(17px,2.4vw,24px)] leading-none tracking-[0.04em] text-center break-words max-w-full transition-colors group-hover:text-green">
        {name.toUpperCase()}
      </span>
    </Link>
  );
}
