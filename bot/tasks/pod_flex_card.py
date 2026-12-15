"""A FLEX pod's vote card at the bottom of its thread, held there until the Confirm card takes over its vote row"""
from __future__ import annotations

import asyncio
import contextlib
import logging
from dataclasses import dataclass
from datetime import datetime, timezone

import discord
from discord.ext import commands
from sqlalchemy import select, text

from bot.database import SessionLocal
from bot.discord_helpers import BuriedCardCounter
from bot.models import PodDraftEvent, PodSignal
from bot.services import pod_format
from bot.services.lobby_embed import flex_vote_items
from bot.services.pod_flex import FlexRace, flex_race_for_event_sync, standings_block

log = logging.getLogger(__name__)

FLEX_CARD_KEY = "flex_card_message_id"
VOTE_ROW_SETS = 3

flex_card_counter = BuriedCardCounter()


async def sync_flex_card(bot: commands.Bot, event_id: str) -> None:
    """Keep the vote card at the bottom of a FLEX pod's thread while it gathers, and take it down once the
    Confirm card is up, the pod leaves FLEX or the gathering ends"""
    pod = await asyncio.to_thread(_load_pod_sync, event_id)
    if pod is None:
        return
    thread = await _fetch_thread(bot, pod.thread_id)
    if thread is None:
        return
    if not pod.gathering_on_its_own_card:
        await _retire(thread, event_id, pod.card_id)
        return
    race = await asyncio.to_thread(flex_race_for_event_sync, event_id)
    embed = build_flex_card_embed(race)
    view = build_flex_card_view(event_id, race)
    if pod.card_id is not None and not flex_card_counter.is_buried(thread.id):
        with contextlib.suppress(discord.HTTPException):
            await thread.get_partial_message(int(pod.card_id)).edit(embed=embed, view=view)
            return
    try:
        posted = await thread.send(embed=embed, view=view)
    except discord.HTTPException:
        log.warning(f"could not post the FLEX card in thread {thread.id}", exc_info=True)
        return
    flex_card_counter.posted(thread.id)
    await asyncio.to_thread(_remember_card_sync, event_id, str(posted.id))
    await _delete_card(thread, pod.card_id)


def build_flex_card_embed(race: FlexRace) -> discord.Embed:
    return discord.Embed(description=standings_block(race.shown), color=discord.Color.green())


def build_flex_card_view(event_id: str, race: FlexRace) -> discord.ui.View:
    view = discord.ui.View(timeout=None)
    for item in flex_vote_items(event_id, leading_codes(race)):
        view.add_item(item)
    return view


def leading_codes(race: FlexRace) -> tuple[str, ...]:
    return tuple(standing.code for standing in race.ranked[:VOTE_ROW_SETS])


@dataclass(frozen=True)
class _FlexCardPod:
    thread_id: int
    gathering_on_its_own_card: bool
    card_id: str | None


def _load_pod_sync(event_id: str) -> _FlexCardPod | None:
    with SessionLocal() as session:
        event = session.get(PodDraftEvent, event_id)
        if event is None or event.discord_thread_id is None:
            return None
        confirm_card_id = session.execute(
            select(PodSignal.confirm_card_message_id).where(PodSignal.event_id == event_id)
        ).scalar_one_or_none()
        gathering = event.socket_status == "pending" and event.event_time > datetime.now(timezone.utc)
        on_its_own_card = pod_format.is_flex(event.set_code) and gathering and confirm_card_id is None
        card_id = (event.settings or {}).get(FLEX_CARD_KEY)
        return _FlexCardPod(int(event.discord_thread_id), on_its_own_card, card_id)


async def _retire(thread: discord.Thread, event_id: str, card_id: str | None) -> None:
    if card_id is None:
        return
    await _delete_card(thread, card_id)
    await asyncio.to_thread(_remember_card_sync, event_id, None)


async def _delete_card(thread: discord.Thread, card_id: str | None) -> None:
    if card_id is None:
        return
    with contextlib.suppress(discord.HTTPException):
        await thread.get_partial_message(int(card_id)).delete()


async def _fetch_thread(bot: commands.Bot, thread_id: int) -> discord.Thread | None:
    channel = bot.get_channel(thread_id)
    if channel is None:
        try:
            channel = await bot.fetch_channel(thread_id)
        except discord.HTTPException:
            log.warning(f"could not fetch thread {thread_id} for the FLEX card", exc_info=True)
            return None
    return channel if isinstance(channel, discord.Thread) else None


REMEMBER_CARD_SQL = text("""
    update pod_draft_events
    set settings = case
        when cast(:message_id as text) is null then settings - 'flex_card_message_id'
        else settings || jsonb_build_object('flex_card_message_id', cast(:message_id as text))
    end
    where id = :event_id
""")


def _remember_card_sync(event_id: str, message_id: str | None) -> None:
    with SessionLocal() as session:
        session.execute(REMEMBER_CARD_SQL, {"event_id": event_id, "message_id": message_id})
        session.commit()
