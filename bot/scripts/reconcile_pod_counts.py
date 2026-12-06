"""Compare the pod counts behind the leaderboard's pod points with the counts the Pods page reads.

    DATABASE_URL=postgresql://... python -m bot.scripts.reconcile_pod_counts [--set CODE] [--limit N]

Read-only. Per (set, player) it compares the bot's ``pod_scoring_counts``, the ``public_pod_scoring`` view the site adds
pod points from, and the participant rows the leaderboard's Pod Draft color filter and Top colors read, then compares
trophies per main-color combo. Exits 1 on any gap. The Pods page boards count pods played before a set's release, which
score nothing, so their gaps against ``public_player_pod_stats`` are listed apart and do not fail the run.
"""
from __future__ import annotations

import argparse
import logging
import sys
from collections import Counter, defaultdict

from sqlalchemy import text

from bot.database import SessionLocal
from bot.services.pod_drafts import POD_TROPHY_WINS, parse_record, pod_points_start, pod_scoring_counts

logging.basicConfig(level=logging.INFO, format="%(message)s")
log = logging.getLogger("reconcile_pod_counts")

COUNTS = ("trophies", "two_win_finishes", "one_win_finishes")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--set", dest="set_code")
    parser.add_argument("--limit", type=int, default=25)
    args = parser.parse_args()

    with SessionLocal() as session:
        set_codes = [args.set_code] if args.set_code else pod_set_codes(session)
        player_gaps = []
        color_gaps = []
        pods_page_gaps = []
        for set_code in set_codes:
            sources = player_counts_by_source(session, set_code)
            player_gaps.extend(diff_sources(set_code, sources))
            color_gaps.extend(diff_color_trophies(session, set_code))
            pods_page_gaps.extend(diff_pods_page(set_code, sources["pod_scoring_counts"], session))

    report("leaderboard player", player_gaps, args.limit)
    report("leaderboard color", color_gaps, args.limit)
    report("Pods page board (pre-release pods included by design)", pods_page_gaps, args.limit)
    return 1 if player_gaps or color_gaps else 0


def pod_set_codes(session) -> list[str]:
    return list(session.execute(text("SELECT DISTINCT set_code FROM pod_draft_events ORDER BY set_code")).scalars())


def player_counts_by_source(session, set_code: str) -> dict[str, dict[str, Counter]]:
    slugs = dict(session.execute(text("SELECT id, slug FROM players")).all())
    bot = {
        slugs[pid]: Counter(dict(zip(COUNTS, counts)))
        for pid, counts in pod_scoring_counts(session, set_code).items()
    }
    scoring_view = {
        r.slug: Counter({c: getattr(r, c) for c in COUNTS})
        for r in session.execute(text(
            "SELECT slug, trophies, two_win_finishes, one_win_finishes FROM public_pod_scoring WHERE set_code = :s"
        ), {"s": set_code})
    }
    return {
        "pod_scoring_counts": bot,
        "public_pod_scoring": scoring_view,
        "color_filter": counts_by_slug(participant_rows(session, set_code, scoring_only=True)),
    }


def participant_rows(session, set_code: str, *, scoring_only: bool):
    scoring_filter = "AND e.scores_points" if scoring_only else ""
    return session.execute(text(f"""
        SELECT p.player_slug, p.record, p.deck_colors
        FROM public_pod_draft_events e
        JOIN public_pod_draft_event_participants p ON p.event_id = e.event_id
        WHERE e.set_code = :s AND e.kind IS DISTINCT FROM 'mock' AND e.is_finalized
          AND p.record IS NOT NULL AND p.player_slug IS NOT NULL {scoring_filter}
    """), {"s": set_code}).all()


def leaderboard_rows(session, set_code: str):
    scored = set(pod_scoring_counts(session, set_code))
    rows = session.execute(text("""
        SELECT pl.id, pl.slug AS player_slug, pdp.record, pdp.deck_colors, pde.event_time
        FROM pod_draft_participants pdp
        JOIN pod_draft_events pde ON pde.id = pdp.event_id
        JOIN players pl ON pl.id = pdp.player_id
        WHERE pde.set_code = :s AND pl.active AND pdp.record IS NOT NULL
    """), {"s": set_code}).all()
    scored_from = pod_points_start(set_code)
    return [r for r in rows if r.id in scored and (scored_from is None or r.event_time >= scored_from)]


def counts_by_slug(rows) -> dict[str, Counter]:
    counts: dict[str, Counter] = defaultdict(Counter)
    for row in rows:
        counts[row.player_slug].update(finish_counts(row.record))
    return dict(counts)


def finish_counts(record: str | None) -> Counter:
    wins, _ = parse_record(record)
    if wins >= POD_TROPHY_WINS:
        return Counter({"trophies": 1})
    if wins == 2:
        return Counter({"two_win_finishes": 1})
    if wins == 1:
        return Counter({"one_win_finishes": 1})
    return Counter()


def diff_sources(set_code: str, sources: dict[str, dict[str, Counter]]) -> list[str]:
    gaps = []
    slugs = sorted(set().union(*sources.values()))
    for slug in slugs:
        for count in COUNTS:
            values = {}
            for name, by_slug in sources.items():
                values[name] = by_slug.get(slug, Counter())[count]
            if len(set(values.values())) > 1:
                gaps.append(f"{set_code} {slug} {count}: {values}")
    return gaps


def diff_color_trophies(session, set_code: str) -> list[str]:
    leaderboard = color_trophies(leaderboard_rows(session, set_code))
    color_filter = color_trophies(participant_rows(session, set_code, scoring_only=True))
    gaps = []
    for key in sorted(set(leaderboard) | set(color_filter)):
        if leaderboard[key] != color_filter[key]:
            slug, colors = key
            counts = f"pod points={leaderboard[key]} color filter={color_filter[key]}"
            gaps.append(f"{set_code} {slug} {colors or '-'}: {counts}")
    return gaps


def diff_pods_page(set_code: str, bot: dict[str, Counter], session) -> list[str]:
    board = counts_by_slug(participant_rows(session, set_code, scoring_only=False))
    standings = dict(session.execute(text(
        "SELECT slug, trophies FROM public_player_pod_stats WHERE set_code = :s"
    ), {"s": set_code}).all())
    gaps = []
    for slug in sorted(set(board) | set(standings) | set(bot)):
        values = {
            "pod_scoring_counts": bot.get(slug, Counter())["trophies"],
            "pods_board": board.get(slug, Counter())["trophies"],
            "public_player_pod_stats": standings.get(slug, 0),
        }
        if len(set(values.values())) > 1:
            gaps.append(f"{set_code} {slug} trophies: {values}")
    return gaps


def color_trophies(rows) -> Counter:
    trophies: Counter = Counter()
    for row in rows:
        if parse_record(row.record)[0] >= POD_TROPHY_WINS:
            trophies[(row.player_slug, main_colors(row.deck_colors))] += 1
    return trophies


def main_colors(deck_colors: str | None) -> str:
    mains = [c for c in deck_colors or "" if c in "WUBRG"]
    return "".join(sorted(mains, key="WUBRG".index))


def report(kind: str, gaps: list[str], limit: int) -> None:
    log.info(f"{len(gaps)} {kind} gaps")
    for gap in gaps[:limit]:
        log.info(f"  {gap}")


if __name__ == "__main__":
    sys.exit(main())
