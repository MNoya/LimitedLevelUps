from __future__ import annotations

from datetime import datetime, timedelta, timezone

from discord.ext import commands

from bot.commands.punt import (
    MSG_PUNT_INCIDENT_NOUNS,
    MSG_PUNT_LAST,
    MSG_PUNT_REACTIONS,
    MSG_PUNT_STREAKS,
    last_punt_message,
    recorded_message,
)
from bot.commands.test_group import HALL_OF_FAME, test_group
from bot.services.punts import LastPunt, RecordedPunt

PREVIEW_GAPS = (timedelta(seconds=30), timedelta(minutes=25), timedelta(hours=29), timedelta(days=6))
PREVIEW_LAST_GAPS = (timedelta(seconds=30), timedelta(hours=5, minutes=12), timedelta(days=3, minutes=7))


async def setup(bot: commands.Bot) -> None:
    @test_group.command(name="punt")
    @commands.is_owner()
    async def test_punt(ctx: commands.Context) -> None:
        now = datetime.now(timezone.utc)
        first = RecordedPunt(number=1, since_previous=None)
        await ctx.send(recorded_message(first, MSG_PUNT_REACTIONS[0], MSG_PUNT_INCIDENT_NOUNS[0], MSG_PUNT_STREAKS[0]))
        for index, streak in enumerate(MSG_PUNT_STREAKS):
            recorded = RecordedPunt(number=index + 2, since_previous=PREVIEW_GAPS[index])
            noun = MSG_PUNT_INCIDENT_NOUNS[index + 1]
            await ctx.send(recorded_message(recorded, MSG_PUNT_REACTIONS[index + 1], noun, streak))
        await ctx.send("\n".join(MSG_PUNT_REACTIONS))
        for line, gap in zip(MSG_PUNT_LAST, PREVIEW_LAST_GAPS):
            last = LastPunt(number=12, created_at=now - gap, punter=HALL_OF_FAME[0])
            await ctx.send(last_punt_message(last, now, line))
        await ctx.send(last_punt_message(None, now, MSG_PUNT_LAST[0]))
