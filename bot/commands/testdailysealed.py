"""Owner-only `!test dailysealed`: the morning Daily Sealed post, render-only"""
from __future__ import annotations

import asyncio
from datetime import datetime, timedelta, timezone

import discord
from discord.ext import commands
from sqlalchemy import text
from sqlalchemy.exc import ProgrammingError

from bot.commands.test_group import HALL_OF_FAME, test_group
from bot.services.daily_sealed import serving_day
from bot.database import SessionLocal
from bot.services.daily_sealed_post import (
    DAILY_POST_SCHEDULE,
    DAILY_SEALED_ROLE_NAME,
    ORIGINAL_BUILD_KEY,
    BestBuild,
    PoolSummary,
)
from bot.services.pod_roles import role_mention
from bot.sets import active_set_code
from bot.tasks.daily_sealed_post import (
    best_build_image_or_none,
    daily_sealed_view,
    load_post_summaries,
    send_best_build_post,
    send_vote_callout,
)


async def setup(bot: commands.Bot) -> None:
    @test_group.command(name="dailysealed")
    @commands.is_owner()
    async def test_dailysealed(ctx: commands.Context) -> None:
        """Owner-only. Post today's Daily Sealed posts from stored pools, or from sample pools when none exist"""
        today = serving_day(datetime.now(timezone.utc))
        stored_today, stored_yesterday, stored_best = await asyncio.to_thread(load_post_summaries, today)
        sample_today, sample_yesterday = _sample_summaries(today)
        best = stored_best or await asyncio.to_thread(_sample_best, sample_yesterday)
        mention = role_mention(ctx.guild, DAILY_SEALED_ROLE_NAME)
        view = daily_sealed_view(stored_today or sample_today, stored_yesterday or sample_yesterday, mention)
        await ctx.send(view=view, allowed_mentions=discord.AllowedMentions.none())
        await send_best_build_post(ctx, best, await best_build_image_or_none(ctx.bot, ctx.guild, best))
        if DAILY_POST_SCHEDULE == "split":
            await send_vote_callout(ctx, stored_today or sample_today)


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
