"""The top of a practice pod's roster once its lobby opens: who has the seats, who waits and when the wait ends"""
from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass
from datetime import datetime, timezone

import discord
from sqlalchemy import select

from bot.database import SessionLocal
from bot.discord_helpers import RenderQueue, run_detached, seat_mention
from bot.models import PodDraftEvent, PodSignal
from bot.services.lobby_embed import (
    MSG_PRACTICE_LOBBY_FULL,
    MSG_PRACTICE_NEXT_UP,
    MSG_PRACTICE_WAIT_OVER,
    retire_hold_notice,
    table_free_view,
    waiting_roster,
)
from bot.services.pod_confirm import (
    MIN_TABLE,
    Attendance,
    Table,
    TablePlan,
    attendance_for_event_sync,
)
from bot.services.pod_join_button import JoinDraftButton, lobby_leave_button
from bot.services.pod_practice import qualified_ids_for_event
from bot.services.pod_reminder_copy import MSG_MAKE_ROOM, ROSTER_REMINDER_MARK
from bot.services.pod_roster_fields import add_table_plan_fields
from bot.services.pod_signals import KIND_QUEUE
from bot.services.pod_staging import Signup, confirmed_first_roster_sync, pod_is_numbered
from bot.services.pod_sub_call import call_for_a_sub
from bot.services.pod_table_organizer import name_list
from bot.services.pod_table_trim import Seat
from bot.tasks.pod_draft_reminder import show_lobby_roster


log = logging.getLogger(__name__)

_RENDERS = RenderQueue(delay_s=2.0)


@dataclass(frozen=True)
class SeatPlan:
    seated: tuple[Signup, ...]
    waitlist: tuple[Signup, ...]
    qualified_ids: frozenset[str] = frozenset()
    new_drafters: frozenset[str] = frozenset()
    pinned: frozenset[str] = frozenset()
    pending: tuple[Signup, ...] = ()
    from_queue: bool = False


def seat_plan_sync(
    event_id: str, capacity: int, in_lobby: dict[str, str] | None = None, settled_ids: frozenset[str] = frozenset(),
    lobby_is_full: bool = False, no_show_ids: frozenset[str] = frozenset(),
) -> SeatPlan:
    """The seats of one table and its waitlist, from the players who confirmed or are in the Draftmancer lobby.

    In a full lobby the players inside keep their seats, and only a qualified player takes one from someone who is
    not. `settled_ids` are the players who kept or took a seat when the wait ended, ahead of everyone since."""
    roster = confirmed_first_roster_sync(event_id, in_lobby)
    players = [signup for signup in roster if signup.confirmed]
    with SessionLocal() as session:
        event = session.get(PodDraftEvent, event_id)
        qualified = qualified_ids_for_event(event.name, event.set_code, event.event_time) if event else frozenset()
        kind = session.execute(select(PodSignal.kind).where(PodSignal.event_id == event_id)).scalar_one_or_none()
    attendance = attendance_for_event_sync(event_id)
    present_ids = frozenset(in_lobby or ())
    held_ids = present_ids if lobby_is_full else frozenset()
    given_up_ids = no_show_ids - present_ids
    players.sort(key=lambda player: (
        player.discord_id in given_up_ids, player.discord_id not in settled_ids,
        player.discord_id not in qualified, player.discord_id not in held_ids,
    ))
    return SeatPlan(
        tuple(players[:capacity]), tuple(players[capacity:]), qualified, attendance.new_drafters, attendance.pinned,
        tuple(signup for signup in roster if not signup.confirmed), kind == KIND_QUEUE,
    )


@dataclass(frozen=True)
class SeatedLobby:
    """A seat plan read against who is in the Draftmancer lobby"""

    plan: SeatPlan
    present_ids: frozenset[str]
    capacity: int
    seats_taken: int

    @property
    def open_seats(self) -> int:
        return max(0, self.capacity - self.seats_taken)

    @property
    def missing(self) -> list[Signup]:
        return [player for player in self.plan.seated if player.discord_id not in self.present_ids]

    @property
    def leaving(self) -> list[Signup]:
        """The waitlist players, last in line first out, whose seats in a full lobby the missing players need"""
        if self.open_seats > 0:
            return []
        in_the_way = [player for player in self.plan.waitlist if player.discord_id in self.present_ids]
        return in_the_way[max(0, len(in_the_way) - len(self.missing)):]

    @property
    def next_up(self) -> list[Signup]:
        """The waitlist players who take the open seats once the missing players lose them"""
        absent = [player for player in self.plan.waitlist if player.discord_id not in self.present_ids]
        return absent[:self.open_seats]


class PracticeSeatList:
    """Keeps one practice pod's roster card live from the lobby opening to the Ready Check.

    The card moves to the bottom of the thread when a seat changes hands and is edited in place otherwise. A player
    who must leave or can join the lobby is asked in a message of their own."""

    def __init__(self, manager) -> None:
        self.manager = manager
        self.called_sub_ids: frozenset[str] = frozenset()
        self._shown: dict | None = None
        self._ask: discord.Message | None = None
        self._ask_text: str | None = None
        self._seated_ids: frozenset[str] = frozenset()
        self._waitlist_ids: frozenset[str] = frozenset()
        self._called_ids: frozenset[str] = frozenset()
        self._asked_ids: frozenset[str] = frozenset()
        self._settled_ids: frozenset[str] = frozenset()
        self._no_show_ids: frozenset[str] = frozenset()
        self._wait_has_no_end = False
        self._wait_task: asyncio.Task | None = None
        self._refresh_lock = asyncio.Lock()

    def request(self) -> None:
        """Queue a refresh after a signup or lobby change"""
        if not self._is_live():
            if self._wait_ended_before_restart():
                self._wait_task = run_detached(
                    self._settle_after_restart(), f"the seats of {self.manager.event_name} after a restart",
                )
            elif self._ask is not None:
                run_detached(self._retire_ask(), f"the old lobby ask of {self.manager.event_name}")
            return
        if self._wait_task is None:
            self._wait_task = run_detached(
                self._end_wait_at(self.manager.practice_table_hold().ends_at),
                f"the end of the wait of {self.manager.event_name}",
            )
        _RENDERS.request(self.manager.event_id, self._refresh)

    def _is_live(self) -> bool:
        hold = self.manager.practice_table_hold()
        if hold is None or not self._lobby_is_open():
            return False
        return bool(self._settled_ids) or self._wait_has_no_end or datetime.now(timezone.utc) < hold.ends_at

    def _wait_ended_before_restart(self) -> bool:
        never_waited = self.manager.reconnect and self._wait_task is None
        return never_waited and self.manager.practice_table_hold() is not None and self._lobby_is_open()

    def _lobby_is_open(self) -> bool:
        manager = self.manager
        if manager.abandoned or manager.has_left_the_lobby or manager.ready_check_active:
            return False
        return manager.lobby_link_message is not None or manager.reconnect

    async def asked_to_leave_ids(self) -> frozenset[str]:
        if not self._is_live() or self._settled_ids:
            return frozenset()
        lobby = await self._read_lobby()
        return frozenset(player.discord_id for player in lobby.leaving)

    async def waitlist_position(self, discord_id: str) -> int | None:
        """The player's place in line, counted from one. None while they hold a seat or the lobby is not open"""
        for position, player in enumerate(await self.waitlist(), start=1):
            if player.discord_id == discord_id:
                return position
        return None

    async def waitlist(self) -> tuple[Signup, ...]:
        if self.manager.practice_table_hold() is None or not self._lobby_is_open():
            return ()
        lobby = await self._read_lobby()
        return lobby.plan.waitlist

    def expects_sub(self, discord_id: str) -> bool:
        return discord_id in self.called_sub_ids and self._has_room()

    async def players_waiting(self) -> tuple[Signup, ...]:
        return tuple(player for player in await self.waitlist() if player.discord_id not in self._no_show_ids)

    async def _refresh(self) -> None:
        async with self._refresh_lock:
            await self._show_lobby()

    async def _show_lobby(self) -> None:
        lobby = await self._read_lobby()
        if not self._is_live():
            return
        leaving = [] if self._settled_ids else lobby.leaving
        seated_ids = frozenset(player.discord_id for player in lobby.plan.seated)
        moved_up_ids = self._waitlist_ids & seated_ids
        self._called_ids = (self._called_ids | moved_up_ids) - lobby.present_ids
        called = [player for player in lobby.missing if player.discord_id in self._called_ids]
        picks_up_after_restart = self.manager.reconnect and self._shown is None
        embed = seat_list_embed(self.manager.event_name, self.manager.set_code, lobby)
        if self._needs_card(lobby.plan) and self._shown != embed.to_dict():
            seats_moved = seated_ids != self._seated_ids and bool(lobby.plan.waitlist)
            await show_lobby_roster(
                self.manager.event_id, embed, repost=seats_moved and not picks_up_after_restart,
                from_queue=lobby.plan.from_queue,
            )
            self._shown = embed.to_dict()
        if not picks_up_after_restart:
            await self._show_ask(leaving, lobby.missing, called)
        self._seated_ids = seated_ids
        self._waitlist_ids = frozenset(player.discord_id for player in lobby.plan.waitlist)

    def _needs_card(self, plan: SeatPlan) -> bool:
        if self._shown is not None or not pod_is_numbered(self.manager.event_name):
            return True
        return any(player.discord_id not in self._no_show_ids for player in plan.waitlist)

    async def _show_ask(self, leaving: list[Signup], arriving: list[Signup], called: list[Signup]) -> None:
        """Who has to leave the lobby or can join it, as a message of its own that goes away once it is done"""
        text = lobby_ask_text(leaving, arriving, called)
        if text == self._ask_text:
            return
        asked_ids = frozenset(player.discord_id for player in leaving or called)
        if text is not None and self._ask is not None and asked_ids <= self._asked_ids:
            try:
                await self._ask.edit(content=text)
                self._ask_text = text
                return
            except discord.NotFound:
                self._ask = None
        await self._retire_ask()
        if text is None:
            return
        view = discord.ui.View(timeout=None)
        if leaving:
            view.add_item(lobby_leave_button(self.manager.event_id))
        else:
            view.add_item(JoinDraftButton(self.manager.session_id))
        thread = await self.manager._fetch_thread()
        if thread is None:
            return
        self._ask = await thread.send(text, view=view, allowed_mentions=discord.AllowedMentions(users=True))
        self._ask_text = text
        self._asked_ids = asked_ids

    async def _retire_ask(self) -> None:
        ask, self._ask, self._ask_text = self._ask, None, None
        if ask is None:
            return
        try:
            await ask.delete()
        except discord.HTTPException:
            log.info(f"lobby ask {ask.id} was already gone")

    async def _settle_after_restart(self) -> None:
        lobby = await self._read_lobby()
        if lobby.plan.from_queue:
            self._wait_has_no_end = True
        elif lobby.present_ids:
            self._settled_ids = lobby.present_ids
            self._no_show_ids = frozenset(player.discord_id for player in lobby.missing)
        else:
            self._wait_task = None
            return
        await self._refresh()

    async def _end_wait_at(self, ends_at: datetime) -> None:
        """Give the seats of missing players away. A queue starts the moment it fills, so its players get no deadline"""
        await asyncio.sleep(max(0.0, (ends_at - datetime.now(timezone.utc)).total_seconds()))
        if not self._lobby_is_open():
            return
        lobby = await self._read_lobby()
        if lobby.plan.from_queue:
            self._waitlist_ids = frozenset()
            self._wait_has_no_end = True
            return
        self._settled_ids = lobby.present_ids | {player.discord_id for player in lobby.next_up}
        self._no_show_ids = frozenset(player.discord_id for player in lobby.missing)
        text = wait_over_text(lobby)
        thread = await self.manager._fetch_thread()
        if text is None or thread is None or not self._lobby_is_open():
            return
        self._waitlist_ids = frozenset()
        retire_hold_notice(self.manager)
        await self._refresh()
        log.info(f"[LOBBY] practice_wait_over event={self.manager.event_id} missing={len(lobby.missing)}")
        view = table_free_view()
        if lobby.open_seats > 0:
            if not self._lobby_is_open() or not self._has_room():
                return
            call = await call_for_a_sub(self.manager, lobby.open_seats, lobby.next_up, lobby.plan.qualified_ids)
            text = f"{text}\n{call}"
            view = None
        await thread.send(text, view=view, allowed_mentions=discord.AllowedMentions(users=True))

    def _has_room(self) -> bool:
        return len(self.manager.player_session_users()) < self.manager.max_players

    async def _read_lobby(self) -> SeatedLobby:
        manager = self.manager
        classified = await manager.classified_session_users()
        seats, signups = await asyncio.gather(
            manager.room_seats(), asyncio.to_thread(confirmed_first_roster_sync, manager.event_id),
        )
        in_lobby = players_in_lobby(seats, signups, dict(classified))
        plan = await asyncio.to_thread(
            seat_plan_sync, manager.event_id, manager.max_players, in_lobby, self._settled_ids,
            lobby_is_full=len(seats) >= manager.max_players, no_show_ids=self._no_show_ids,
        )
        return SeatedLobby(plan, frozenset(in_lobby), manager.max_players, len(seats))


def players_in_lobby(
    seats: list[Seat], signups: list[Signup], display_names: dict[str, str | None],
) -> dict[str, str]:
    """One player per Draftmancer seat, by Discord id: the signup it is linked to, then the signup with its name,
    then the linked player who never signed up. A seat matching nobody is left out."""
    signed_up = {signup.discord_id: signup.display_name for signup in signups}
    in_lobby: dict[str, str] = {}
    for seat in seats:
        name = display_names.get(seat.arena_name)
        if seat.discord_id in signed_up:
            in_lobby[seat.discord_id] = signed_up[seat.discord_id]
            continue
        absent = waiting_roster(list(signed_up.values()), [(seat.arena_name, name)])
        named = [signup for signup in signups if signup.display_name not in absent]
        if named:
            in_lobby[named[0].discord_id] = named[0].display_name
        elif seat.discord_id:
            in_lobby[seat.discord_id] = name or seat.arena_name
    return in_lobby


def seat_list_embed(event_name: str, set_code: str, lobby: SeatedLobby) -> discord.Embed:
    plan = lobby.plan
    everyone = [*plan.seated, *plan.waitlist, *plan.pending]
    embed = discord.Embed(description=f"{ROSTER_REMINDER_MARK} **{event_name}**", color=discord.Color.green())
    attendance = Attendance(
        confirmed=tuple(player.display_name for player in [*plan.seated, *plan.waitlist]),
        yes=tuple(player.display_name for player in plan.pending),
        new_drafters=plan.new_drafters, pinned=plan.pinned,
        qualified=frozenset(player.display_name for player in everyone if player.discord_id in plan.qualified_ids),
        practice=True,
    )
    table = Table(seated=len(plan.seated), capacity=lobby.capacity, practice=True)
    add_table_plan_fields(
        embed, attendance, TablePlan((table,), waiting=len(plan.waitlist)), set_code=set_code,
    )
    return embed


def lobby_ask_text(leaving: list[Signup], arriving: list[Signup], called: list[Signup]) -> str | None:
    """Who makes room, or who was called up from the waitlist and can join already"""
    if leaving:
        return MSG_MAKE_ROOM.format(leaving=_mentions(leaving), arriving=_mentions(arriving))
    if called:
        return MSG_PRACTICE_NEXT_UP.format(next_up=_mentions(called))
    return None


def wait_over_text(lobby: SeatedLobby) -> str | None:
    """None when every seated player is in the lobby, or when the players left are too few for a table"""
    if not lobby.missing or lobby.seats_taken + len(lobby.next_up) < MIN_TABLE:
        return None
    if lobby.open_seats == 0:
        return MSG_PRACTICE_LOBBY_FULL
    return MSG_PRACTICE_WAIT_OVER.format(missing=name_list([f"**{player.display_name}**" for player in lobby.missing]))


def _mentions(players: list[Signup]) -> str:
    return name_list([seat_mention(player.display_name, player.discord_id) for player in players])
