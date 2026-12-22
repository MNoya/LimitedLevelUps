"""Owner-only `!test dailysealed`: the day's Daily Sealed posts in order, each under a note saying when it goes out"""
from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone

import discord
from discord.ext import commands
from sqlalchemy import text
from sqlalchemy.exc import ProgrammingError

from bot.commands.test_group import HALL_OF_FAME, test_group
from bot.models import DailySealedPool
from bot.services.daily_sealed import (
    MIN_BUILDS_TO_OPEN_VOTE,
    default_gih_loader,
    serving_day,
    turnover_instant,
    vote_opens_at,
)
from bot.database import SessionLocal
from bot.services.daily_sealed_post import (
    DAILY_SEALED_ROLE_NAME,
    ORIGINAL_BUILD_KEY,
    BestBuild,
    PoolSummary,
    top_gih_build,
)
from bot.services.pod_roles import role_mention
from bot.sets import active_set_code
from bot.tasks.daily_sealed_post import (
    best_build_image_or_none,
    daily_sealed_view,
    load_callout_summaries,
    load_post_summaries,
    send_vote_callout,
)


async def setup(bot: commands.Bot) -> None:
    @test_group.command(name="dailysealed")
    @commands.is_owner()
    async def test_dailysealed(ctx: commands.Context) -> None:
        """Owner-only. Post today's Daily Sealed posts from stored pools, or from sample pools when none exist"""
        today = serving_day(datetime.now(timezone.utc))
        stored_today, stored_yesterday = await asyncio.to_thread(load_post_summaries, today)
        _, stored_best = await asyncio.to_thread(load_callout_summaries, today)
        sample_today, sample_yesterday = _sample_summaries(today)
        best = stored_best or await asyncio.to_thread(_sample_best, sample_yesterday)
        mention = role_mention(ctx.guild, DAILY_SEALED_ROLE_NAME)
        current = stored_today or sample_today
        view = daily_sealed_view(current, stored_yesterday or sample_yesterday, mention)
        await ctx.send(MSG_NOTE_POOL.format(at=_stamp(turnover_instant(today))))
        await ctx.send(view=view, allowed_mentions=discord.AllowedMentions.none())
        await ctx.send(MSG_NOTE_VOTE.format(at=_stamp(vote_opens_at(today)), builds=MIN_BUILDS_TO_OPEN_VOTE))
        image = await best_build_image_or_none(ctx.bot, ctx.guild, best)
        await send_vote_callout(ctx, current, best, image)
        await ctx.send(MSG_NOTE_NO_WINNER)
        top = await asyncio.to_thread(_top_gih_yesterday, today)
        await send_vote_callout(ctx, current, top, await best_build_image_or_none(ctx.bot, ctx.guild, top))


MSG_NOTE_POOL = "**1. Pool post** at {at} every day, pings the Daily Sealed role"
MSG_NOTE_VOTE = (
    "**2. Vote post**, no ping, at the first half-hour check after {at} once today's pool has {builds} saved builds"
)
MSG_NOTE_NO_WINNER = (
    "**2b. Same vote post** when yesterday's pool got no votes: its Top Build by GIH WR"
)


def _top_gih_yesterday(today) -> BestBuild | None:
    yesterday = today - timedelta(days=1)
    with SessionLocal() as session:
        pool = session.get(DailySealedPool, yesterday)
        return top_gih_build(session, yesterday, default_gih_loader(pool.set_code) if pool else None)


def _stamp(instant: datetime) -> str:
    return f"<t:{int(instant.timestamp())}:t>"


def _sample_best(sample_yesterday: PoolSummary) -> BestBuild:
    with SessionLocal() as session:
        try:
            row = session.execute(SAMPLE_WINNER_SQL).first()
        except ProgrammingError:
            session.rollback()
            row = None
    return BestBuild(
        day=row.day if row else sample_yesterday.day - timedelta(days=1),
        set_code=row.set_code if row else sample_yesterday.set_code,
        number=sample_yesterday.number - 1,
        build_key=row.build_key if row else ORIGINAL_BUILD_KEY,
        votes=7,
        total_votes=12,
        colors=row.colors if row else "WUb",
        name=HALL_OF_FAME[0],
    )


SAMPLE_WINNER_SQL = text("""
    SELECT b.day, p.set_code, b.colors, daily_sealed_build_key(b.user_id) AS build_key
    FROM daily_sealed_builds b
    JOIN daily_sealed_pools p ON p.day = b.day
    JOIN auth.identities i ON i.user_id = b.user_id AND i.provider = 'discord'
    ORDER BY b.day DESC
    LIMIT 1
""")


def _sample_summaries(today) -> tuple[PoolSummary, PoolSummary]:
    set_code = active_set_code()
    yesterday = PoolSummary(
        day=today - timedelta(days=1), set_code=set_code, number=23, build_count=14,
        pair_counts=[("UB", 5), ("WU", 3), ("BR", 2)], colors="UBr", event_format="ArenaDirect_Sealed",
        wins=5, losses=3,
    )
    current = PoolSummary(
        day=today, set_code=set_code, number=24, build_count=9, pair_counts=[], colors="WG", event_format="Sealed",
        wins=2, losses=3,
    )
    return current, yesterday
