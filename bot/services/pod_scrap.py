from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone

import discord
from sqlalchemy import select, update

from bot.database import SessionLocal
from bot.discord_helpers import run_detached
from bot.models import PodDraftEvent, PodDraftMatch
from bot.services import pod_swiss
from bot.services.ping_roles import post_replay_link_prompt
from bot.services.pod_active import ACTIVE_POD_MANAGERS, notify_card_phase, notify_pod_complete, notify_podium_posted
from bot.services.pod_card_extract import reingest_pod_card_facts
from bot.services.pod_draft_manager import PodDraftManager, cancel_manager_tasks
from bot.services.pod_drafts import finalize_champion
from bot.services.pod_replays import capture_event_replays
from bot.services.pod_team_board import load_team_board_data, refresh_board_messages, sync_round_reveals
from bot.services.pod_team_flow import team_final_standings
from bot.services.pod_tournament import (
    SKIPPED_SENTINEL,
    TOURNAMENT_REHYDRATE_WINDOW,
    RoundResultsView,
    find_pinned_round_messages,
    load_event_pairing_mode_sync,
    load_event_thread_id_sync,
    load_matches,
    load_tournament_players_sync,
    lock_round_dms,
    mark_championship_posted_sync,
    render_round_states,
    rewrite_final_records,
    round_embed,
    save_final_decks_and_card_stats,
)
from bot.services.seventeenlands import SeventeenLandsClient

log = logging.getLogger(__name__)

MSG_NOT_SCRAPPABLE = "This pod already finished or has no rounds"


def can_scrap_sync(event_id: str) -> bool:
    with SessionLocal() as session:
        event = session.get(PodDraftEvent, event_id)
        if event is None or event.kind == "mock" or event.finalized_at is not None:
            return False
        first_match = session.execute(
            select(PodDraftMatch.id).where(PodDraftMatch.event_id == event_id).limit(1)
        ).scalar_one_or_none()
    return first_match is not None


async def scrap_pod_event(bot, event_id: str, *, actor: str) -> str | None:
    if not await asyncio.to_thread(can_scrap_sync, event_id):
        return MSG_NOT_SCRAPPABLE
    log.warning(f"pod-scrap: {actor} ending event {event_id} with the results reported so far")
    manager = ACTIVE_POD_MANAGERS.get(event_id)
    if manager is None:
        await asyncio.to_thread(settle_scrapped_pod_sync, event_id)
        await asyncio.to_thread(reingest_pod_card_facts, event_id)
    else:
        await _settle_live_pod(manager)
    thread = await _fetch_thread(bot, event_id)
    await _close_result_surfaces(bot, event_id, manager, thread)
    if manager is not None:
        await manager.share_draft_log()
        await manager.disconnect_safely()
    run_detached(capture_event_replays(SeventeenLandsClient(), event_id), f"the replay capture of {event_id}")
    if await asyncio.to_thread(_played_recently_sync, event_id):
        notify_card_phase(bot, event_id)
        notify_pod_complete(bot, event_id)
        notify_podium_posted(bot, event_id, None)
        run_detached(post_replay_link_prompt(thread, event_id), f"the replay prompt of {event_id}")
    return None


def settle_scrapped_pod_sync(event_id: str) -> None:
    _mark_open_matches_not_played(event_id)
    if load_event_pairing_mode_sync(event_id) == "team":
        _write_team_records(event_id)
    else:
        rewrite_final_records(event_id)
    mark_championship_posted_sync(event_id)


async def _settle_live_pod(manager: PodDraftManager) -> None:
    async with manager._advance_lock:
        cancel_manager_tasks(manager)
        await asyncio.to_thread(settle_scrapped_pod_sync, manager.event_id)
        manager.finalized = True
        manager.champion_announced = True
        manager.trophy_hype_posted = True
    await save_final_decks_and_card_stats(manager)


def _mark_open_matches_not_played(event_id: str) -> None:
    with SessionLocal() as session:
        session.execute(
            update(PodDraftMatch)
            .where(PodDraftMatch.event_id == event_id, PodDraftMatch.winner_name.is_(None))
            .values(winner_name=SKIPPED_SENTINEL, score="0-0", reported_at=datetime.now(timezone.utc))
        )
        session.commit()


def _write_team_records(event_id: str) -> None:
    standings = pod_swiss.compute_standings(load_tournament_players_sync(event_id), load_matches(event_id))
    with SessionLocal() as session:
        finalize_champion(session, event_id, team_final_standings(standings))
        session.commit()


async def _fetch_thread(bot, event_id: str) -> discord.Thread | None:
    thread_id = await asyncio.to_thread(load_event_thread_id_sync, event_id)
    try:
        return await bot.fetch_channel(int(thread_id))
    except (TypeError, ValueError, discord.HTTPException):
        log.warning(f"could not open the thread of scrapped pod {event_id}", exc_info=True)
        return None


async def _close_result_surfaces(
    bot, event_id: str, manager: PodDraftManager | None, thread: discord.Thread | None,
) -> None:
    if await asyncio.to_thread(load_event_pairing_mode_sync, event_id) == "team":
        board = await asyncio.to_thread(load_team_board_data, event_id)
        await refresh_board_messages(event_id, board, None)
        await sync_round_reveals(event_id, board, None, bot)
        return
    if manager is not None and manager.round_messages:
        round_messages = manager.round_messages
    elif thread is not None:
        round_messages = await find_pinned_round_messages(thread, bot.user)
    else:
        round_messages = {}
    for round_num, message in round_messages.items():
        states = await asyncio.to_thread(render_round_states, event_id, round_num, bracket=False)
        for state in states:
            state["locked"] = True
        try:
            await message.edit(
                embed=round_embed(round_num, states, guild=message.guild),
                view=RoundResultsView(states, round_num=round_num),
            )
        except discord.HTTPException:
            log.warning(f"could not close round {round_num} of scrapped pod {event_id}", exc_info=True)
        await lock_round_dms(bot, event_id, round_num)


def _played_recently_sync(event_id: str) -> bool:
    with SessionLocal() as session:
        event_time = session.execute(
            select(PodDraftEvent.event_time).where(PodDraftEvent.id == event_id)
        ).scalar_one()
    return event_time >= datetime.now(timezone.utc) - TOURNAMENT_REHYDRATE_WINDOW
