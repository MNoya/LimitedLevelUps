"""Nightly pod cleanup at 02:00 ET: archive finished pod threads, delete canceled drafts and closed queues.

Discord threads have no auto-archive below 24h, so old draft rooms linger in the sidebar. Archiving is
reversible, so a stray reply just reopens the thread. A canceled draft or a closed queue has nothing to
come back to, so its thread and channel card are deleted. A short lookback keeps each run to a handful;
any thread with activity inside the grace window is left for a later run so a live conversation is never
cut off.
"""
from __future__ import annotations

import asyncio
import logging
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import discord
from discord.ext import commands
from sqlalchemy import and_, or_, select

from bot.database import SessionLocal
from bot.models import PodDraftEvent, PodSignal
from bot.services.pod_schedule import SCHEDULE_TZ
from bot.services.pod_signals import KIND_QUEUE, KIND_SCHEDULED, STATUS_EXPIRED, STATUS_FIRED


CLEANUP_HOUR_ET = 2
LOOKBACK_DAYS = 2
ACTIVITY_GRACE = timedelta(hours=2)

log = logging.getLogger(__name__)

def init_thread_cleanup(bot: commands.Bot) -> None:
    bot.pod_scheduler.add_job(
        clean_up_pod_threads, "cron", args=[bot], hour=CLEANUP_HOUR_ET, minute=0,
        timezone=SCHEDULE_TZ, id="pod-thread-cleanup", replace_existing=True,
    )
    log.info(f"scheduled nightly pod thread cleanup at {CLEANUP_HOUR_ET:02d}:00 ET")


async def clean_up_pod_threads(bot: commands.Bot) -> None:
    now = datetime.now(timezone.utc)
    await _archive_past_threads(bot, now)
    await _delete_canceled_pods(bot, now)


async def delete_bot_threads_in(channel: discord.TextChannel, bot_user_id: int) -> int:
    """Delete every thread in this channel the bot owns, archived ones included, and say how many went.

    `!test reset` clears threads it can name from the rows it is deleting, which misses any thread those
    rows stopped pointing at. A pod that splits is the case: its first table moves onto a thread of its
    own and the thread everybody gathered in belongs to nothing afterwards, so run after run they stack
    up in the sidebar. Ownership is the filter, so a thread somebody else opened in the channel is left
    alone."""
    threads = list(channel.threads)
    async for archived in channel.archived_threads(limit=None):
        threads.append(archived)
    owned = [thread for thread in threads if thread.owner_id == bot_user_id]
    return await _delete_all(owned)


async def delete_threads(bot: commands.Bot, thread_ids: Iterable[int]) -> int:
    """Delete the given threads outright. Backs `!test reset`, where the rows that owned them are gone
    and an archived draft room would only linger as a dead end."""
    threads = []
    for thread_id in thread_ids:
        try:
            channel = await bot.fetch_channel(thread_id)
        except discord.NotFound:
            continue
        except discord.HTTPException as e:
            log.warning(f"test reset: fetch_channel({thread_id}) failed: {e}")
            continue
        if isinstance(channel, discord.Thread):
            threads.append(channel)
    return await _delete_all(threads)


async def _delete_all(threads: list[discord.Thread]) -> int:
    """Delete every thread at once and count the ones that went.

    One at a time, a `!test reset` clearing a day of pods spent most of a minute waiting on round trips
    that have nothing to do with each other."""
    async def delete(thread: discord.Thread) -> bool:
        try:
            await thread.delete(reason="!test reset cleanup")
        except discord.HTTPException as e:
            log.warning(f"test reset: delete({thread.id}) failed: {e}")
            return False
        return True

    results = await asyncio.gather(*(delete(thread) for thread in threads))
    return sum(results)


async def _archive_past_threads(bot: commands.Bot, now: datetime) -> None:
    thread_ids = await asyncio.to_thread(_past_event_thread_ids, now)
    archived = 0
    for thread_id in thread_ids:
        if await _archive_thread(bot, thread_id, now):
            archived += 1
    log.info(f"pod thread cleanup: archived {archived} of {len(thread_ids)} past threads")


async def _delete_canceled_pods(bot: commands.Bot, now: datetime) -> None:
    canceled_pods = await asyncio.to_thread(canceled_pod_refs_sync, now)
    deleted = 0
    for canceled_pod in canceled_pods:
        if await _delete_canceled_pod(bot, canceled_pod, now):
            deleted += 1
    log.info(f"pod thread cleanup: deleted {deleted} of {len(canceled_pods)} canceled pods")


def _past_event_thread_ids(now: datetime) -> list[int]:
    window_start = now - timedelta(days=LOOKBACK_DAYS)
    with SessionLocal() as session:
        rows = session.execute(
            select(
                PodDraftEvent.discord_thread_id,
                PodDraftEvent.team_a_thread_id,
                PodDraftEvent.team_b_thread_id,
            ).where(PodDraftEvent.event_time < now, PodDraftEvent.event_time >= window_start)
        ).all()
    ids: list[int] = []
    seen: set[int] = set()
    for row in rows:
        for raw in row:
            if raw is None:
                continue
            thread_id = int(raw)
            if thread_id not in seen:
                seen.add(thread_id)
                ids.append(thread_id)
    return ids


@dataclass(frozen=True)
class CanceledPodRef:
    channel_id: int
    message_id: int
    thread_id: int


def canceled_pod_refs_sync(now: datetime) -> list[CanceledPodRef]:
    """Canceling a pod deletes its event row, so a fired signal left with no event is a canceled draft.

    Launcher slots are excluded: they share one message, and a fired slot never links its pod."""
    window_start = now - timedelta(days=LOOKBACK_DAYS)
    closed_queue = and_(PodSignal.kind == KIND_QUEUE, PodSignal.status == STATUS_EXPIRED)
    canceled_draft = and_(
        PodSignal.kind.in_((KIND_QUEUE, KIND_SCHEDULED)),
        PodSignal.status == STATUS_FIRED,
        PodSignal.event_id.is_(None),
    )
    with SessionLocal() as session:
        rows = session.execute(
            select(PodSignal.channel_id, PodSignal.message_id, PodSignal.discussion_thread_id)
            .where(
                or_(closed_queue, canceled_draft),
                or_(PodSignal.last_activity_at >= window_start, PodSignal.slot_time >= window_start),
            )
        ).all()
    refs = []
    for channel_id, message_id, discussion_thread_id in rows:
        card_thread_id = message_id
        refs.append(CanceledPodRef(int(channel_id), int(message_id), int(discussion_thread_id or card_thread_id)))
    return refs


async def _delete_canceled_pod(bot: commands.Bot, canceled_pod: CanceledPodRef, now: datetime) -> bool:
    """The thread goes first, so a failure leaves the card in place and the next run finds both again"""
    try:
        thread = await bot.fetch_channel(canceled_pod.thread_id)
    except discord.NotFound:
        thread = None
    except discord.HTTPException as e:
        log.warning(f"pod thread cleanup: fetch_channel({canceled_pod.thread_id}) failed: {e}")
        return False
    try:
        if isinstance(thread, discord.Thread):
            if _last_activity(thread) > now - ACTIVITY_GRACE:
                return False
            await thread.delete(reason="Nightly canceled pod cleanup")
        channel = bot.get_channel(canceled_pod.channel_id) or await bot.fetch_channel(canceled_pod.channel_id)
        await channel.get_partial_message(canceled_pod.message_id).delete()
    except discord.NotFound:
        return False
    except discord.HTTPException as e:
        log.warning(f"pod thread cleanup: delete({canceled_pod.message_id}) failed: {e}")
        return False
    return True


async def _archive_thread(bot: commands.Bot, thread_id: int, now: datetime) -> bool:
    try:
        channel = await bot.fetch_channel(thread_id)
    except discord.NotFound:
        return False
    except discord.HTTPException as e:
        log.warning(f"pod thread cleanup: fetch_channel({thread_id}) failed: {e}")
        return False
    if not isinstance(channel, discord.Thread) or channel.archived:
        return False
    if _last_activity(channel) > now - ACTIVITY_GRACE:
        return False
    try:
        await channel.edit(archived=True, reason="Nightly pod thread cleanup")
    except discord.HTTPException as e:
        log.warning(f"pod thread cleanup: archive({thread_id}) failed: {e}")
        return False
    return True


def _last_activity(thread: discord.Thread) -> datetime:
    if thread.last_message_id is not None:
        return discord.utils.snowflake_time(thread.last_message_id)
    return thread.created_at or thread.archive_timestamp
