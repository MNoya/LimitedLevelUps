from __future__ import annotations

import asyncio
import logging
from collections.abc import Sequence
from dataclasses import dataclass

import discord

from bot.commands.messages import MSG_SUB_CALLED
from bot.discord_helpers import seat_mention
from bot.services.lobby_embed import seats_open_text
from bot.services.pod_active import ACTIVE_POD_MANAGERS
from bot.services.pod_confirm import POD_AIM
from bot.services.pod_staging import (
    Signup,
    confirmed_first_roster_sync,
    parent_thread_sync,
    signup_tables_sync,
    uncommitted_signups_sync,
)


log = logging.getLogger(__name__)


@dataclass(frozen=True)
class OtherTable:
    in_lobby: int
    qualified: tuple[Signup, ...]

    def players_to_spare(self, seats: int) -> tuple[Signup, ...]:
        moving = self.qualified[:seats]
        breaks_the_pairings = self.in_lobby > POD_AIM and (self.in_lobby - len(moving)) % 2 == 1
        if self.in_lobby == POD_AIM or breaks_the_pairings:
            return ()
        return moving


def players_to_ask(
    open_seats: int, waitlist: Sequence[Signup], other_tables: Sequence[OtherTable], uncommitted: Sequence[Signup],
) -> list[Signup]:
    asked = list(waitlist[:open_seats])
    for table in other_tables:
        if len(asked) < open_seats:
            asked += table.players_to_spare(open_seats - len(asked))
    if len(asked) < open_seats:
        asked += uncommitted
    return asked


async def call_for_a_sub(
    manager, open_seats: int, waitlist: Sequence[Signup] = (), qualified_ids: frozenset[str] = frozenset(),
) -> str:
    manager.close_rider_window()
    try:
        asked = await find_players_to_ask(manager, open_seats, waitlist, qualified_ids)
        parent_id = None if asked else await asyncio.to_thread(parent_thread_sync, manager.event_id)
    except Exception:
        log.exception(f"[LOBBY] sub_call_lookup_failed event={manager.event_id}")
        asked, parent_id = list(waitlist), None
    log.info(f"[LOBBY] sub_call event={manager.event_id} asked={[player.display_name for player in asked]}")
    manager.seat_list.called_sub_ids |= frozenset(player.discord_id for player in asked)
    if parent_id is not None and await _call_in_parent_thread(manager, int(parent_id), open_seats):
        return MSG_SUB_CALLED.format(thread=f"<#{parent_id}>")
    mentions = " ".join(seat_mention(player.display_name, player.discord_id) for player in asked)
    return seats_open_text(open_seats, mentions, manager.draftmancer_url)


async def replace_moved_players(manager, moved_ids: frozenset[str]) -> None:
    staying = [seat for seat in await manager.room_seats() if seat.discord_id not in moved_ids]
    open_seats = min(POD_AIM, manager.max_players) - len(staying)
    thread = await manager._fetch_thread()
    if thread is None or open_seats <= 0 or manager.has_left_the_lobby:
        return
    text = await call_for_a_sub(manager, open_seats)
    await thread.send(text, allowed_mentions=discord.AllowedMentions(users=True))


async def find_players_to_ask(
    manager, open_seats: int, waitlist: Sequence[Signup], qualified_ids: frozenset[str],
) -> list[Signup]:
    waiting = list(waitlist)
    later_tables = []
    is_later = False
    for pod in await asyncio.to_thread(signup_tables_sync, manager.event_id):
        if pod.event_id == manager.event_id:
            is_later = True
            continue
        other = ACTIVE_POD_MANAGERS.get(pod.event_id)
        if other is None:
            continue
        waiting += await other.seat_list.players_waiting()
        if is_later and not (other.ready_check_active or other.has_left_the_lobby):
            later_tables.append(await _read_table(other, qualified_ids))
    uncommitted = await asyncio.to_thread(uncommitted_signups_sync, manager.event_id)
    busy_ids = await _players_in_a_lobby()
    return players_to_ask(
        open_seats,
        [player for player in waiting if player.discord_id not in busy_ids],
        later_tables,
        [player for player in uncommitted if player.discord_id not in busy_ids],
    )


async def _read_table(manager, qualified_ids: frozenset[str]) -> OtherTable:
    seats = await manager.room_seats()
    present_ids = {seat.discord_id for seat in seats}
    roster = await asyncio.to_thread(confirmed_first_roster_sync, manager.event_id)
    qualified = tuple(player for player in roster if player.discord_id in present_ids & qualified_ids)
    return OtherTable(len(seats), qualified)


async def _call_in_parent_thread(manager, parent_id: int, open_seats: int) -> bool:
    try:
        parent = await manager.bot.fetch_channel(parent_id)
        await parent.send(seats_open_text(open_seats, f"<#{manager.thread_id}>", manager.draftmancer_url))
    except Exception:
        log.warning(f"[LOBBY] sub_call_parent_failed event={manager.event_id}", exc_info=True)
        return False
    return True


async def _players_in_a_lobby() -> set[str]:
    rooms = await asyncio.gather(*(manager.room_seats() for manager in list(ACTIVE_POD_MANAGERS.values())))
    return {seat.discord_id for room in rooms for seat in room if seat.discord_id}
