from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone

from discord.ext import commands

from bot.services.pod_log_colors import fill_missing_deck_colors_sync
from bot.services.pod_schedule import SCHEDULE_TZ

log = logging.getLogger(__name__)


def init_deck_color_fill(bot: commands.Bot) -> None:
    bot.pod_scheduler.add_job(
        fill_missing_deck_colors, "cron", hour=2, minute=10,
        timezone=SCHEDULE_TZ, id="pod-deck-colors", replace_existing=True,
    )


async def fill_missing_deck_colors() -> None:
    now = datetime.now(timezone.utc)
    time_to_answer = timedelta(hours=3)
    lookback = timedelta(days=7)
    filled = await asyncio.to_thread(fill_missing_deck_colors_sync, now - lookback, now - time_to_answer)
    log.info(f"pod deck colors: filled {filled} seats from their draft logs")
