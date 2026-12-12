"""Post a practice run's weekly pods a day ahead, so the launcher carries them in their own column"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta

import discord
from discord.ext import commands

from bot.commands.pod_rsvp import post_scheduled_card
from bot.config import settings
from bot.services import pod_launch
from bot.services.pod_practice import weekly_pods_on
from bot.services.pod_schedule import SCHEDULE_TZ

log = logging.getLogger(__name__)


async def post_due_practice_pods(bot: commands.Bot) -> None:
    if not settings.is_production:
        return
    channel = bot.get_channel(settings.pod_draft_channel_id)
    if not isinstance(channel, discord.TextChannel):
        log.warning("practice pods: coordination channel unresolved")
        return
    now = datetime.now(SCHEDULE_TZ)
    for day in (now.date(), now.date() + timedelta(days=1)):
        for run, pod, start in weekly_pods_on(day):
            if start <= now:
                continue
            if await asyncio.to_thread(pod_launch.pod_exists_at_sync, start, pod.format_code):
                continue
            name = await asyncio.to_thread(pod_launch.ondemand_event_name_sync, pod.format_code, start)
            event_id = await post_scheduled_card(
                bot, channel, set_code=pod.format_code, event_time=start, name=name,
                ping_role=False, notify_role_name=run.role_name,
            )
            log.info(f"practice pods: posted {name} for {start.isoformat()} (event {event_id})")
