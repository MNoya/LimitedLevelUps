from __future__ import annotations

import logging
import time
from dataclasses import dataclass
from datetime import UTC, date, datetime

from sqlalchemy import text
from sqlalchemy.orm import Session

from bot.scoring import pod_points, round_cents_like_js, score_from_group_rows
from bot.services.card_stats import CardStatsKv

log = logging.getLogger(__name__)

FIRST_WRAPPED_YEAR = 2026


@dataclass
class BoardRow:
    slug: str
    display_name: str
    score: float
    trophies: int
    events: int
    wins: int
    losses: int

    def compact(self, rank: int) -> list:
        return [self.slug, rank, self.score, self.trophies, self.events, self.wins, self.losses]


@dataclass
class YearTotal:
    trophies: int
    events: int
    wins: int
    losses: int

    def compact(self) -> list[int]:
        return [self.trophies, self.events, self.wins, self.losses]


def publish_wrapped_boards(session: Session, kv: CardStatsKv, today: date) -> None:
    for year in range(FIRST_WRAPPED_YEAR, today.year + 1):
        kv.write(wrapped_boards_key(year), build_year_boards(session, year))
        log.info(f"Wrapped boards for {year} written to KV")


def wrapped_boards_key(year: int) -> str:
    return f"wrapped-boards:{year}"


def build_year_boards(session: Session, year: int) -> dict:
    boards = {code: ranked_board(session, code) for code in season_set_codes(session, year)}
    totals = {slug: total.compact() for slug, total in year_totals(session, year).items()}
    return {"builtAt": int(time.time() * 1000), "boards": boards, "totals": totals}


def year_totals(session: Session, year: int) -> dict[str, YearTotal]:
    window = {
        "start": datetime(year, 1, 1, tzinfo=UTC),
        "end": datetime(year + 1, 1, 1, tzinfo=UTC),
    }
    totals: dict[str, YearTotal] = {}
    tracked = session.execute(
        text(
            "SELECT slug, COUNT(*) AS events, COUNT(*) FILTER (WHERE is_trophy) AS trophies, "
            "COALESCE(SUM(wins), 0) AS wins, COALESCE(SUM(losses), 0) AS losses "
            "FROM public_player_draft_events "
            "WHERE (format <> 'PodDraft' OR wins > 0 OR losses > 0) "
            "AND finished_at >= :start AND finished_at < :end "
            "GROUP BY slug"
        ),
        window,
    ).all()
    for r in tracked:
        totals[r.slug] = YearTotal(int(r.trophies), int(r.events), int(r.wins), int(r.losses))
    self_reported = session.execute(
        text(
            "SELECT slug, record, is_trophy FROM public_self_reported_events "
            "WHERE reported_at >= :start AND reported_at < :end"
        ),
        window,
    ).all()
    for r in self_reported:
        total = totals.setdefault(r.slug, YearTotal(0, 0, 0, 0))
        wins, losses = record_wins_losses(r.record)
        total.events += 1
        total.trophies += 1 if r.is_trophy else 0
        total.wins += wins
        total.losses += losses
    return totals


def record_wins_losses(record: str) -> tuple[int, int]:
    parts = [int(part) if part.strip().isdigit() else 0 for part in (record or "").split("-")]
    parts += [0, 0]
    return parts[0], parts[1]


def season_set_codes(session: Session, year: int) -> list[str]:
    rows = session.execute(
        text("SELECT code, start_date FROM public_sets WHERE end_date IS NOT NULL ORDER BY start_date")
    ).all()
    codes = []
    for code, start_date in rows:
        is_board = code != "CUBE" and "-" not in code
        if is_board and start_date is not None and start_date.year == year:
            codes.append(code)
    return codes


def ranked_board(session: Session, set_code: str) -> list[list]:
    rows = _board_rows(session, set_code)
    rows.sort(key=lambda row: (-row.score, row.display_name.casefold()))
    ranked = []
    rank = 0
    for row in rows:
        if row.score == 0:
            ranked.append(row.compact(0))
            continue
        rank += 1
        ranked.append(row.compact(rank))
    return ranked


def _board_rows(session: Session, set_code: str) -> list[BoardRow]:
    params = {"set_code": set_code}
    groups_by_slug: dict[str, list[dict]] = {}
    breakdown = session.execute(
        text(
            "SELECT slug, format_label, events, wins, losses, trophies, weighted_trophies "
            "FROM public_player_format_breakdown WHERE set_code = :set_code"
        ),
        params,
    ).all()
    for r in breakdown:
        groups_by_slug.setdefault(r.slug, []).append(
            {
                "label": r.format_label,
                "events": int(r.events or 0),
                "wins": int(r.wins or 0),
                "losses": int(r.losses or 0),
                "trophies": int(r.trophies or 0),
                "weighted_trophies": float(r.weighted_trophies or 0),
            }
        )

    by_slug: dict[str, BoardRow] = {}
    leaderboard = session.execute(
        text(
            "SELECT slug, display_name, trophies, events, wins, losses "
            "FROM public_leaderboard WHERE set_code = :set_code"
        ),
        params,
    ).all()
    for r in leaderboard:
        by_slug[r.slug] = BoardRow(
            slug=r.slug,
            display_name=r.display_name or r.slug,
            score=score_from_group_rows(groups_by_slug.get(r.slug, [])),
            trophies=int(r.trophies or 0),
            events=int(r.events or 0),
            wins=int(r.wins or 0),
            losses=int(r.losses or 0),
        )

    pods = session.execute(text("SELECT * FROM public_pod_scoring WHERE set_code = :set_code"), params).mappings().all()
    for r in pods:
        if r.get("leaderboard_opt_in") is False:
            continue
        trophies = int(r.get("trophies") or 0)
        bonus = pod_points(trophies, int(r.get("two_win_finishes") or 0), int(r.get("one_win_finishes") or 0))
        existing = by_slug.get(r["slug"])
        if existing:
            existing.score = round_cents_like_js(existing.score + bonus)
            existing.trophies += trophies
            existing.events += int(r.get("events") or 0)
            existing.wins += int(r.get("wins") or 0)
            existing.losses += int(r.get("losses") or 0)
        elif bonus > 0:
            by_slug[r["slug"]] = BoardRow(
                slug=r["slug"],
                display_name=r.get("display_name") or r["slug"],
                score=bonus,
                trophies=trophies,
                events=int(r.get("events") or 0),
                wins=int(r.get("wins") or 0),
                losses=int(r.get("losses") or 0),
            )

    self_reported = session.execute(
        text("SELECT slug, display_name FROM public_self_reported_events WHERE set_code = :set_code AND is_trophy"),
        params,
    ).all()
    for r in self_reported:
        existing = by_slug.get(r.slug)
        if existing:
            existing.trophies += 1
        else:
            by_slug[r.slug] = BoardRow(r.slug, r.display_name or r.slug, 0, 1, 0, 0, 0)
    return list(by_slug.values())
