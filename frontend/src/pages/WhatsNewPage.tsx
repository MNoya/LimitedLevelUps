import { useEffect, useState } from "react";
import { PageShell } from "../components/PageShell";
import { Container } from "../components/Container";
import { WhatsNewItemRow } from "../components/WhatsNewItemRow";
import { cn } from "../lib/utils";
import { WHATS_NEW_DESCRIPTION } from "../data/whatsNewMeta";
import { WHATS_NEW_ENTRIES, markWhatsNewSeen, readSeenDate, type WhatsNewEntry } from "../data/whatsNew";

export const WhatsNewPage = () => {
  const [seenBeforeVisit] = useState(readSeenDate);
  useEffect(() => {
    markWhatsNewSeen();
  }, []);

  return (
    <PageShell subtitle="WHAT'S NEW">
      <Container className="pt-4 sm:pt-6 lg:pt-8 pb-10">
        <div className="mx-auto flex max-w-[820px] flex-col gap-4">
          <div className="sr-only md:not-sr-only md:flex md:flex-col md:gap-1">
            <h1 className="font-display text-[30px] md:text-[36px] leading-none tracking-[0.04em] text-text">
              WHAT'S NEW
            </h1>
            <p className="text-[14px] leading-snug text-subtle">{WHATS_NEW_DESCRIPTION}</p>
          </div>
          {WHATS_NEW_ENTRIES.map((entry) => (
            <EntryCard
              key={entry.date}
              entry={entry}
              isNew={seenBeforeVisit !== null && entry.date > seenBeforeVisit}
            />
          ))}
        </div>
      </Container>
    </PageShell>
  );
};

const EntryCard = ({ entry, isNew }: { entry: WhatsNewEntry; isNew: boolean }) => {
  return (
    <section className={cn("border bg-surface", isNew ? "border-green/60" : "border-border")}>
      <header className="flex items-center gap-3 border-b border-border px-4 py-3">
        <h2 className="font-display text-[20px] leading-none tracking-[0.08em] text-text">
          {entry.label.toUpperCase()}
        </h2>
        {isNew && (
          <span className="rounded-full bg-green px-2 py-0.5 font-sans text-[12px] font-bold leading-none tracking-wide text-bg">
            NEW
          </span>
        )}
      </header>
      <ul className="flex flex-col gap-2.5 px-4 py-3.5">
        {entry.items.map((item) => (
          <WhatsNewItemRow key={item.text} item={item} />
        ))}
      </ul>
    </section>
  );
};
