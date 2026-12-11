"""The morning Daily Sealed post: today's pool link plus yesterday's community breakdown"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date

import discord
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from bot import emojis
from bot.config import settings
from bot.models import DailySealedBuild, DailySealedPool
from bot.services.pod_deck_color import format_deck_color_emojis

DAILY_SEALED_ROLE_NAME = "Daily Sealed"
COLOR_ORDER = "WUBRG"
TOP_PAIRS = 3

MSG_HEADER = "### {set_code} #{number} {role}"
MSG_BUILD_LINK = "[**Build today's pool**]({url}) {llu}"
MSG_YESTERDAY = "[**Yesterday's original build**]({url}) {event} {record} {colors}"
MSG_BUILDS = "👷 [**Yesterday's builds**]({url}): {pairs}"
MSG_BEST_BUILD = "🏆 [**Best Build (#{number})**]({url}) {colors} {votes}"
MSG_BEST_BUILD_BY = "🏆 [**Best Build (#{number})**]({url}) {name} {colors} {votes}"
BREAKDOWN_ANCHOR = "on-color"
ORIGINAL_BUILD_ANCHOR = "original"
VOTE_ANCHOR = "vote"
BEST_BUILD_ANCHOR = "best"
MIN_BUILDS_TO_VOTE = 2
BEST_BUILD_SQL = text("SELECT votes, colors, name FROM public_daily_sealed_best_builds WHERE day = :day")
PAIR_SEPARATOR = "    "
SEALED_EVENT_NAMES = {
    "Sealed": "Sealed",
    "TradSealed": "Traditional Sealed",
    "ArenaDirect_Sealed": "Arena Direct",
    "QualifierPlayInSealed": "Qualifier Play-In",
    "QualifierPlayInTradSealed": "Qualifier Play-In Bo3",
    "Qualifier_D1_Sealed": "Qualifier Weekend Day 1",
    "Qualifier_D2_Sealed": "Qualifier Weekend Day 2",
    "OpenSealed_D1_Bo1": "Day 1 Sealed Bo1",
    "OpenSealed_D1_Bo3": "Day 1 Sealed Bo3",
    "OpenSealed_D2_Bo3": "Day 2 Sealed Bo3",
    "OpenSealed_D2_Sealed1_Bo3": "Day 2 Sealed 1 Bo3",
}


@dataclass(frozen=True)
class PoolSummary:
    day: date
    set_code: str
    number: int
    build_count: int
    pair_counts: list[tuple[str, int]]
    colors: str | None
    event_format: str
    wins: int
    losses: int


@dataclass(frozen=True)
class BestBuild:
    day: date
    number: int
    votes: int
    colors: str
    name: str | None = None


def pool_url(day: date) -> str:
    return f"{settings.public_site_url.rstrip('/')}/daily-sealed/{day.isoformat()}"


def pool_summary(session: Session, day: date) -> PoolSummary | None:
    pool = session.get(DailySealedPool, day)
    if pool is None:
        return None
    number = pool_number(session, pool)
    build_colors = session.execute(select(DailySealedBuild.colors).where(DailySealedBuild.day == day)).scalars().all()
    return PoolSummary(
        day=day,
        set_code=pool.set_code,
        number=number,
        build_count=len(build_colors),
        pair_counts=pair_counts(build_colors),
        colors=pool.colors,
        event_format=pool.format,
        wins=pool.wins,
        losses=pool.losses,
    )


def pool_number(session: Session, pool: DailySealedPool) -> int:
    return session.execute(
        select(func.count()).where(DailySealedPool.set_code == pool.set_code, DailySealedPool.day <= pool.day)
    ).scalar_one()


def best_build(session: Session, day: date) -> BestBuild | None:
    row = session.execute(BEST_BUILD_SQL, {"day": day}).first()
    pool = session.get(DailySealedPool, day) if row is not None else None
    if pool is None:
        return None
    return BestBuild(day=day, number=pool_number(session, pool), votes=row.votes, colors=row.colors, name=row.name)


def pair_counts(build_colors: list[str]) -> list[tuple[str, int]]:
    counts: dict[str, int] = {}
    for colors in build_colors:
        pair = main_colors(colors)
        counts[pair] = counts.get(pair, 0) + 1
    ranked = sorted(counts.items(), key=lambda item: -item[1])
    return ranked[:TOP_PAIRS]


def main_colors(colors: str) -> str:
    present = {letter for letter in colors if letter.isupper()}
    ordered = "".join(letter for letter in COLOR_ORDER if letter in present)
    return ordered or "C"


def build_daily_sealed_post(
    today: PoolSummary, yesterday: PoolSummary | None, role_mention: str, best: BestBuild | None = None,
) -> str:
    lines = [
        MSG_HEADER.format(role=role_mention, set_code=today.set_code, number=today.number),
        MSG_BUILD_LINK.format(url=pool_url(today.day), llu=emojis.get("llu")).rstrip(),
    ]
    results = yesterday_lines(yesterday) if yesterday is not None else []
    if best is not None:
        results.extend(["", best_build_line(best)] if results else [best_build_line(best)])
    if results:
        lines.append("")
        lines.extend(results)
    return "\n".join(lines)


def best_build_line(best: BestBuild) -> str:
    votes = "1 vote" if best.votes == 1 else f"{best.votes} votes"
    url = f"{pool_url(best.day)}#{BEST_BUILD_ANCHOR}"
    if best.name:
        return MSG_BEST_BUILD_BY.format(
            number=best.number,
            url=url,
            name=discord.utils.escape_markdown(best.name),
            colors=color_glyph(best.colors),
            votes=votes,
        )
    return MSG_BEST_BUILD.format(number=best.number, url=url, colors=color_glyph(best.colors), votes=votes)


def yesterday_lines(summary: PoolSummary) -> list[str]:
    url = pool_url(summary.day)
    lines = []
    if summary.colors:
        event = SEALED_EVENT_NAMES.get(summary.event_format, summary.event_format)
        record = f"{summary.wins}-{summary.losses}"
        original_url = f"{url}#{ORIGINAL_BUILD_ANCHOR}"
        colors = color_glyph(summary.colors)
        lines.append(MSG_YESTERDAY.format(url=original_url, event=event, record=record, colors=colors))
    if summary.pair_counts:
        pairs = PAIR_SEPARATOR.join(f"{color_glyph(pair)} {count}" for pair, count in summary.pair_counts)
        lines.append(MSG_BUILDS.format(url=f"{url}#{BREAKDOWN_ANCHOR}", pairs=pairs))
    return lines


def vote_url(yesterday: PoolSummary | None) -> str | None:
    if yesterday is None or yesterday.build_count < MIN_BUILDS_TO_VOTE:
        return None
    return f"{pool_url(yesterday.day)}#{VOTE_ANCHOR}"


def color_glyph(colors: str) -> str:
    return format_deck_color_emojis(colors) or colors
