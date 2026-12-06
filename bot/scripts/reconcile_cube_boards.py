"""Compare each cube board as the bot ranks it with the same board as the site ranks it, read-only.

    DATABASE_URL=postgresql://... python -m bot.scripts.reconcile_cube_boards [--player SLUG] [--limit N]

The bot side is `rank_cube_board`, behind `/leaderboard set:CUBE-*`. The site side scores the
`public_cube_season_breakdown` rows the way the site's cube boards do, skipping opted-out players when the view
exposes `leaderboard_opt_in`. Only scoring players get a rank on either side. Exits 1 on any gap.
"""
from __future__ import annotations

import argparse
import logging
import sys
from collections import defaultdict

from sqlalchemy import text

from bot.database import SessionLocal
from bot.scoring import score_from_group_rows
from bot.services.player_stats import rank_cube_board
from bot.sets import CUBE_SEASONS, CUBE_VARIANTS, cube_board_code

logging.basicConfig(level=logging.INFO, format="%(message)s")
log = logging.getLogger("reconcile_cube_boards")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--player")
    parser.add_argument("--limit", type=int, default=25)
    args = parser.parse_args()

    with SessionLocal() as session:
        bot = bot_ranks(session)
        site = site_ranks(session)

    gaps = []
    for board in sorted(set(bot) | set(site)):
        for slug in sorted(set(bot.get(board, {})) | set(site.get(board, {}))):
            bot_rank, site_rank = bot.get(board, {}).get(slug), site.get(board, {}).get(slug)
            if bot_rank != site_rank:
                gaps.append(f"{board} {slug}: bot={bot_rank} site={site_rank}")
    if args.player:
        for board in sorted(set(bot) | set(site)):
            bot_rank, site_rank = bot.get(board, {}).get(args.player), site.get(board, {}).get(args.player)
            if bot_rank or site_rank:
                log.info(f"{args.player} {board}: bot=#{bot_rank} site=#{site_rank}")
    log.info(f"{len(gaps)} cube board gaps")
    for gap in gaps[:args.limit]:
        log.info(f"  {gap}")
    return 1 if gaps else 0


def bot_ranks(session) -> dict[str, dict[str, int]]:
    boards = [(cube_board_code(variant.slug), variant, None) for variant in CUBE_VARIANTS]
    boards += [(cube_board_code(season.code), variant, season.code) for variant, season in CUBE_SEASONS]
    ranks = {}
    for code, variant, season in boards:
        scored = [player for player in rank_cube_board(session, variant, season) or [] if player.score > 0]
        ranks[code] = {player.slug: rank for rank, player in enumerate(scored, start=1)}
    return ranks


def site_ranks(session) -> dict[str, dict[str, int]]:
    rows = session.execute(text("SELECT * FROM public_cube_season_breakdown")).mappings().all()
    groups: dict[str, dict[str, list[dict]]] = defaultdict(lambda: defaultdict(list))
    names = {}
    for row in rows:
        if row.get("leaderboard_opt_in") is False:
            continue
        groups[row["set_code"]][row["slug"]].append({**row, "label": row["format_label"]})
        names[row["slug"]] = row["display_name"]
    ranks = {}
    for board, by_slug in groups.items():
        scores = {slug: score_from_group_rows(rows) for slug, rows in by_slug.items()}
        ordered = sorted((slug for slug in scores if scores[slug] > 0), key=lambda s: (-scores[s], names[s].lower()))
        ranks[board] = {slug: rank for rank, slug in enumerate(ordered, start=1)}
    return ranks


if __name__ == "__main__":
    sys.exit(main())
