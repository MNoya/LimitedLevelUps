import { useParams } from "react-router-dom";
import { useOwnPlayerSlug } from "../auth/useOwnPlayerSlug";
import { useOwnTrackerProfile } from "../auth/useOwnTrackerProfile";
import { BackButton } from "../components/PageNav";
import { PageShell } from "../components/PageShell";
import { Collection } from "../components/tracker/Collection";
import { CollectionOverview } from "../components/tracker/CollectionOverview";
import { COLLECTION_TITLE } from "../data/pageTitles";
import { collectionPath, lifetimePlayerPath } from "../data/utils";
import { NotFoundPage } from "./NotFoundPage";

export function CollectionPage() {
  const { slug = "", setCode } = useParams<{ slug: string; setCode?: string }>();
  const { resolving } = useOwnPlayerSlug();
  const ownTracker = useOwnTrackerProfile(slug);

  if (!ownTracker && !resolving) {
    return <NotFoundPage />;
  }
  return (
    <PageShell {...COLLECTION_TITLE}>
      <div className="px-[clamp(16px,2.2vw,32px)] py-5">
        <BackButton
          to={setCode ? collectionPath(slug) : lifetimePlayerPath(slug)}
          label={setCode ? "ALL SETS" : "BACK TO PROFILE"}
        />
        {ownTracker && !setCode && <CollectionOverview slug={slug} />}
        {ownTracker && setCode && <Collection slug={slug} setCode={setCode} accountId={null} />}
      </div>
    </PageShell>
  );
}
