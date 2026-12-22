"""The morning Daily Sealed post: today's pool link plus yesterday's community breakdown"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date

import discord
from sqlalchemy import func, select, text
from sqlalchemy.exc import ProgrammingError
from sqlalchemy.orm import Session

from bot import emojis
from bot.config import settings
from bot.models import DailySealedBuild, DailySealedPool
from bot.services.daily_sealed import MIN_BUILDS_TO_OPEN_VOTE, vote_opens_at
from bot.services.pod_deck_color import format_deck_color_emojis

DAILY_SEALED_ROLE_NAME = "Daily Sealed"
COLOR_ORDER = "WUBRG"
TOP_PAIRS = 3

MSG_HEADER = "### {set_code} #{number} {role}"
MSG_BUILD_LINK = "[**Build today's pool**]({url}) {llu}"
MSG_YESTERDAY = "[**Yesterday's original build**]({url}) {event} {record} {colors}"
MSG_BUILDS = "👷 [**Yesterday's builds**]({url}): {pairs}"
MSG_VOTE_NOW = "🗳️ [**Vote for today's Best Build**]({url})"
MSG_BEST_BUILD = "🏆 [**Best Build (#{number})**]({url}) {colors} {votes}"
MSG_TOP_GIH_BUILD = "📊 [**Top Build by GIH WR (#{number})**]({url}) {name} {colors}"
MSG_BEST_BUILD_BY = "🏆 [**Best Build (#{number})**]({url}) {name} {colors} {votes}"
BREAKDOWN_ANCHOR = "on-color"
ORIGINAL_BUILD_ANCHOR = "original"
VOTE_ANCHOR = "vote"
BEST_BUILD_ANCHOR = "best"
MIN_BUILDS_TO_VOTE = 2
BEST_BUILD_SQL = text(
    "SELECT build_key, votes, colors, name FROM public_daily_sealed_best_builds WHERE day = :day"
)
BUILD_DECK_SQL = text(
    "SELECT main, basics FROM daily_sealed_builds WHERE day = :day AND daily_sealed_build_key(user_id) = :build_key"
)
BUILDER_DISCORD_ID_SQL = text("""
    SELECT i.provider_id
    FROM daily_sealed_builds b
    JOIN auth.identities i ON i.user_id = b.user_id AND i.provider = 'discord'
    WHERE b.day = :day AND daily_sealed_build_key(b.user_id) = :build_key
""")
DAY_BUILDS_SQL = text("""
    SELECT daily_sealed_build_key(b.user_id) AS build_key, b.main, b.colors, w.name
    FROM daily_sealed_builds b
    LEFT JOIN daily_sealed_builders w ON w.user_id = b.user_id
    WHERE b.day = :day
""")
TOTAL_VOTES_SQL = text("SELECT count(*) FROM daily_sealed_votes WHERE day = :day")
ORIGINAL_BUILD_KEY = "original"
MIN_VOTES_FOR_IMAGE = 2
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
    set_code: str
    number: int
    build_key: str
    votes: int
    colors: str
    name: str | None = None
    total_votes: int = 0
    by_gih: bool = False

    @property
    def earns_image(self) -> bool:
        return self.by_gih or self.votes >= MIN_VOTES_FOR_IMAGE


@dataclass(frozen=True)
class BuildDeck:
    cards: list[dict]
    basics: dict[str, int]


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
    return BestBuild(
        day=day,
        set_code=pool.set_code,
        number=pool_number(session, pool),
        build_key=row.build_key,
        votes=row.votes,
        colors=row.colors,
        name=row.name,
        total_votes=session.execute(TOTAL_VOTES_SQL, {"day": day}).scalar_one(),
    )


def top_gih_build(session: Session, day: date, gih_rates: dict[str, float] | None) -> BestBuild | None:
    pool = session.get(DailySealedPool, day)
    if pool is None or not gih_rates:
        return None
    top = None
    top_score = 0.0
    for row in session.execute(DAY_BUILDS_SQL, {"day": day}):
        score = average_gih(pool.cards, row.main, gih_rates)
        if score is not None and (top is None or score > top_score):
            top, top_score = row, score
    if top is None:
        return None
    return BestBuild(
        day=day,
        set_code=pool.set_code,
        number=pool_number(session, pool),
        build_key=top.build_key,
        votes=0,
        colors=top.colors,
        name=top.name,
        by_gih=True,
    )


def average_gih(cards: list[dict], main: list[int], gih_rates: dict[str, float]) -> float | None:
    rated = []
    for index in main:
        card = cards[index]
        if "Land" not in " ".join(card.get("types", [])) and card.get("name") in gih_rates:
            rated.append(gih_rates[card["name"]])
    return sum(rated) / len(rated) if rated else None


def build_deck(session: Session, day: date, build_key: str) -> BuildDeck | None:
    pool = session.get(DailySealedPool, day)
    if pool is None:
        return None
    if build_key == ORIGINAL_BUILD_KEY:
        main, basics = pool.original_main, pool.original_basics
    else:
        row = session.execute(BUILD_DECK_SQL, {"day": day, "build_key": build_key}).first()
        if row is None:
            return None
        main, basics = row.main, row.basics
    return BuildDeck(cards=[pool.cards[index] for index in main], basics=basics or {})


def builder_discord_id(session: Session, day: date, build_key: str) -> int | None:
    if build_key == ORIGINAL_BUILD_KEY:
        return None
    try:
        provider_id = session.execute(BUILDER_DISCORD_ID_SQL, {"day": day, "build_key": build_key}).scalar()
    except ProgrammingError:
        session.rollback()
        return None
    return int(provider_id) if provider_id else None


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


def build_daily_sealed_post(today: PoolSummary, yesterday: PoolSummary | None, role_mention: str) -> str:
    lines = [
        MSG_HEADER.format(role=role_mention, set_code=today.set_code, number=today.number),
        MSG_BUILD_LINK.format(url=pool_url(today.day), llu=emojis.get("llu")).rstrip(),
    ]
    results = yesterday_lines(yesterday) if yesterday is not None else []
    if results:
        lines.append("")
        lines.extend(results)
    return "\n".join(lines)


def best_build_url(best: BestBuild) -> str:
    if best.by_gih:
        return f"{pool_url(best.day)}#{VOTE_ANCHOR}-{best.build_key}"
    return f"{pool_url(best.day)}#{BEST_BUILD_ANCHOR}"


def best_build_line(best: BestBuild, with_votes: bool) -> str:
    votes = vote_share(best.votes, best.total_votes) if with_votes else ""
    url = best_build_url(best)
    if best.by_gih:
        name = discord.utils.escape_markdown(best.name) if best.name else ""
        line = MSG_TOP_GIH_BUILD.format(number=best.number, url=url, name=name, colors=color_glyph(best.colors))
        return " ".join(line.split())
    if best.name:
        line = MSG_BEST_BUILD_BY.format(
            number=best.number,
            url=url,
            name=discord.utils.escape_markdown(best.name),
            colors=color_glyph(best.colors),
            votes=votes,
        )
    else:
        line = MSG_BEST_BUILD.format(number=best.number, url=url, colors=color_glyph(best.colors), votes=votes)
    return line.rstrip()


def vote_share(votes: int, total: int) -> str:
    if total > votes:
        return f"{votes} of {total} votes"
    return "1 vote" if votes == 1 else f"{votes} votes"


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


def vote_url(day: date) -> str:
    return f"{pool_url(day)}#{VOTE_ANCHOR}"


def vote_is_open(today: PoolSummary, now) -> bool:
    return now >= vote_opens_at(today.day) and today.build_count >= MIN_BUILDS_TO_OPEN_VOTE


def build_vote_callout(today: PoolSummary) -> str:
    return MSG_VOTE_NOW.format(url=vote_url(today.day))


def color_glyph(colors: str) -> str:
    return format_deck_color_emojis(colors) or colors
