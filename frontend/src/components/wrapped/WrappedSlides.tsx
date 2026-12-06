import type { ReactNode } from "react";
import type { WrappedContext } from "./context";
import { hasStanding } from "./gameSlides";
import { ShareSlide } from "./ShareCard";
import { FinishesSlide, topFinishesOf } from "./finishesSlide";
import { ChampionshipSlide } from "./championshipSlide";
import { MostPlayedSlide } from "./formatsSlide";
import { PodsSlide } from "./podsSlide";
import { RanksSlide } from "./ranksSlide";
import { firstDraftOf } from "./firstsSlides";
import { YearSlide } from "./yearSlide";
import { TrophyCabinetSlide } from "./trophySlide";
import { DirectSlide, hasDirectBoxes } from "./directSlide";
import { CompetitiveSlide, hasCompetitive } from "./competitiveSlide";
import { FirstsSlide } from "./revisedStorySlides";
import { ColorWheelSlide, hasPairLines } from "./revisedSlides";
import { BellCurveSlide } from "./standingSlide";
import { SetsPlayedSlide } from "./setsSlide";

export interface SlideControls {
  restart: () => void;
  variant: number;
}

export const REVISED = "Revised";

export interface WrappedSlide {
  id: string;
  variants: string[];
  hint?: string;
  revisedHint?: string;
  plainBackdrop?: (variant: number) => boolean;
  render: (controls: SlideControls) => ReactNode;
}

export function revisedIndexOf(slide: WrappedSlide): number {
  return Math.max(0, slide.variants.indexOf(REVISED));
}

export function wrappedSlides(context: WrappedContext): WrappedSlide[] {
  const { stats } = context;
  const slides: WrappedSlide[] = [];
  const add = (slide: WrappedSlide, when = true) => {
    if (when) {
      slides.push(slide);
    }
  };
  add({
    id: "year",
    variants: [REVISED],
    hint: "Tap the chart or the stats for details",
    render: () => <YearSlide context={context} />,
  });
  add({
    id: "sets",
    variants: [REVISED],
    hint: "Tap a set for details",
    plainBackdrop: () => true,
    render: () => <SetsPlayedSlide context={context} />,
  });
  add({
    id: "formats",
    variants: [REVISED],
    hint: "Tap a section for details",
    render: () => <MostPlayedSlide context={context} />,
  });
  add(
    {
      id: "colors",
      variants: [REVISED],
      hint: "Tap a line for details",
      render: () => <ColorWheelSlide context={context} />,
    },
    hasPairLines(context),
  );
  add(
    {
      id: "first",
      variants: [REVISED],
      hint: "Tap an event for details",
      render: () => <FirstsSlide context={context} />,
    },
    firstDraftOf(context) !== null,
  );
  add({
    id: "trophies",
    variants: [REVISED],
    hint: "Tap a shelf or the stats for details",
    render: () => <TrophyCabinetSlide context={context} />,
  });
  add(
    {
      id: "ranks",
      variants: [REVISED],
      hint: "Tap a month for details",
      render: () => <RanksSlide context={context} />,
    },
    stats.peakRank !== null,
  );
  add(
    {
      id: "finishes",
      variants: [REVISED],
      hint: "Tap a set for details",
      render: () => <FinishesSlide context={context} />,
    },
    topFinishesOf(context).length > 0,
  );
  add(
    {
      id: "standing",
      variants: [REVISED],
      render: () => <BellCurveSlide context={context} />,
    },
    hasStanding(context),
  );
  add(
    {
      id: "pods",
      variants: [REVISED],
      hint: "Tap a Pod for details",
      render: () => <PodsSlide context={context} />,
    },
    (context.pod?.pods ?? 0) > 0,
  );
  add(
    {
      id: "championship",
      variants: [REVISED],
      hint: "Tap a banner for details",
      render: () => <ChampionshipSlide context={context} />,
    },
    (context.pod?.championships.length ?? 0) > 0,
  );
  add(
    {
      id: "competitive",
      variants: [REVISED],
      hint: "Tap a stage for details",
      render: () => <CompetitiveSlide context={context} />,
    },
    hasCompetitive(context),
  );
  add(
    {
      id: "direct",
      variants: [REVISED],
      hint: "Tap a box for details",
      render: () => <DirectSlide context={context} />,
    },
    hasDirectBoxes(context),
  );
  add({
    id: "share",
    variants: [REVISED],
    render: ({ restart }) => <ShareSlide context={context} restart={restart} />,
  });
  return slides;
}
