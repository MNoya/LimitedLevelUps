"""Ends pods nobody has reported a result in for 12 hours, so one missing match never holds back a pod's points.

A pod waiting only on Round 3 finishes normally, podium included, with the open matches not played. A pod stuck in an
earlier round is scrapped."""
from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

import discord
from discord.ext import commands
from sqlalchemy import and_, func, select

from bot.database import SessionLocal
from bot.models import PodDraftEvent, PodDraftMatch
from bot.services.pod_active import ACTIVE_POD_MANAGERS
from bot.services.pod_launch import fetch_pod_thread
from bot.services.pod_scrap import scrap_pod_event
from bot.services.pod_tournament import TOTAL_ROUNDS, finish_without_open_matches

STALLED_AFTER = timedelta(hours=12)
LOOKBACK = timedelta(days=3)

MSG_SCRAPPED_IDLE = "Pod scrapped after {hours} hours of inactivity. All reported results will be counted"

log = logging.getLogger(__name__)


async def end_stalled_pods(bot: commands.Bot) -> None:
    for pod in await asyncio.to_thread(stalled_pods_sync, datetime.now(timezone.utc)):
        try:
            await _end_stalled_pod(bot, pod)
        except Exception:
            log.exception(f"could not end stalled pod {pod.event_id}")


@dataclass(frozen=True)
class StalledPod:
    event_id: str
    thread_id: str
    only_final_round_open: bool


def stalled_pods_sync(now: datetime) -> list[StalledPod]:
    last_result = func.max(PodDraftMatch.reported_at)
    open_early_matches = func.count(PodDraftMatch.id).filter(
        and_(PodDraftMatch.winner_name.is_(None), PodDraftMatch.round < TOTAL_ROUNDS))
    with SessionLocal() as session:
        rows = session.execute(
            select(
                PodDraftEvent.id, PodDraftEvent.discord_thread_id, func.max(PodDraftMatch.round), open_early_matches,
            )
            .join(PodDraftMatch, PodDraftMatch.event_id == PodDraftEvent.id)
            .where(
                PodDraftEvent.kind == "tournament",
                PodDraftEvent.finalized_at.is_(None),
                PodDraftEvent.event_time >= now - LOOKBACK,
            )
            .group_by(PodDraftEvent.id)
            .having(func.greatest(last_result, PodDraftEvent.event_time) <= now - STALLED_AFTER)
        ).all()
    return [
        StalledPod(event_id, thread_id, last_round >= TOTAL_ROUNDS and open_early == 0)
        for event_id, thread_id, last_round, open_early in rows
    ]


async def _end_stalled_pod(bot: commands.Bot, pod: StalledPod) -> None:
    thread = await _reopened_thread(bot, pod.thread_id)
    if pod.only_final_round_open and pod.event_id in ACTIVE_POD_MANAGERS:
        log.info(f"finishing stalled pod {pod.event_id} without its open Round {TOTAL_ROUNDS} matches")
        await finish_without_open_matches(bot, pod.event_id)
        return
    error = await scrap_pod_event(bot, pod.event_id, actor="inactivity")
    if error is None and thread is not None:
        await thread.send(MSG_SCRAPPED_IDLE.format(hours=STALLED_AFTER // timedelta(hours=1)))


async def _reopened_thread(bot: commands.Bot, thread_id: str) -> discord.Thread | None:
    """Discord refuses edits to messages in an archived thread, and the nightly cleanup archives these"""
    if not thread_id.isdigit():
        return None
    thread = await fetch_pod_thread(bot, int(thread_id))
    if thread is None or not thread.archived:
        return thread
    try:
        await thread.edit(archived=False)
    except discord.HTTPException:
        log.warning(f"could not reopen thread {thread_id} of a stalled pod", exc_info=True)
    return thread
