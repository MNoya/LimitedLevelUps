"""Registries of live pod state that exists only in memory, keyed by event_id.

Lives in its own module so pod_draft_manager and pod_tournament can both import it without a circular
dependency. The card-phase hook sits here for the same reason: draft start, draft done, and the champion
post all re-render the scheduled card, and those call sites span both modules.

ACTIVE_TABLE_VIEWS holds the live second-table claim card per source event, keyed the same way. It sits
next to the managers because a forming table has no event row yet, so a reader outside the command layer
has nowhere else to find one.

TABLE_ONE_PINS holds the players an organizer pinned to Table 1 for a pod still gathering, keyed the same
way. It is a plan hint that lives for the few minutes before the tables open, so it stays in memory and
never touches the roster's stored names: a restart drops it, the confirmations it stamped persist.

SEAT_SHUFFLES holds the seat order an organizer's Shuffle press drew, for the same few minutes and for the
same reason. A restart drops it and the tables fall back to signup order.

ATTENDANCE_HOLDS is pod_launch's hold registry, kept here so the roster card can tell a pod an Organizer is
still holding past its start time from one that started.
"""
from __future__ import annotations

import asyncio
from datetime import datetime, timezone

from bot.discord_helpers import run_detached

ACTIVE_POD_MANAGERS = {}
ACTIVE_TABLE_VIEWS = {}
TABLE_ONE_PINS: dict[str, set[str]] = {}
SEAT_SHUFFLES: dict[str, list[str]] = {}
ATTENDANCE_HOLDS: dict[str, bool] = {}


def is_holding(event_id: str) -> bool:
    return ATTENDANCE_HOLDS.get(event_id, False)


def set_pins(event_id: str, discord_ids) -> None:
    TABLE_ONE_PINS[event_id] = set(discord_ids)


def pins(event_id: str) -> set[str]:
    return TABLE_ONE_PINS.get(event_id, set())


def is_pinned(event_id: str, discord_id: str) -> bool:
    return discord_id in TABLE_ONE_PINS.get(event_id, set())


def clear_pins(event_id: str) -> None:
    TABLE_ONE_PINS.pop(event_id, None)


def set_seat_shuffle(event_id: str, discord_ids) -> None:
    SEAT_SHUFFLES[event_id] = list(discord_ids)


def is_seat_shuffled(event_id: str) -> bool:
    return bool(SEAT_SHUFFLES.get(event_id))


def in_seat_order(event_id: str, rows: list, discord_id_of) -> list:
    """Rows in the organizer's shuffled order, with anyone who signed up after the shuffle last in signup order"""
    shuffle = SEAT_SHUFFLES.get(event_id)
    if not shuffle:
        return rows
    rank = {discord_id: position for position, discord_id in enumerate(shuffle)}
    return sorted(rows, key=lambda row: rank.get(discord_id_of(row), len(rank)))


def clear_seat_shuffle(event_id: str) -> None:
    SEAT_SHUFFLES.pop(event_id, None)

_CARD_PHASE_HOOK = None
_POD_DRAFTING_HOOKS = []
_POD_COMPLETE_HOOK = None
_PODIUM_POSTED_HOOK = None
_DECKS_CHANGED_HOOK = None
_CHAMPIONSHIP_CROWNED_HOOK = None
_RSVP_ROSTER_HOOK = None
_ROOM_ARRIVALS_HOOK = None
_ROLE_HOLDERS_HOOK = None


def set_card_phase_hook(callback) -> None:
    """pod_draft registers the scheduled-card re-render here so lifecycle transitions can refresh the
    card's status line without the service layer importing the command module."""
    global _CARD_PHASE_HOOK
    _CARD_PHASE_HOOK = callback


def add_pod_drafting_hook(callback) -> None:
    """The daily launcher registers the draft-start column roll here and the draft queues take the drafting
    players off, since the modules that start a draft may not import either."""
    _POD_DRAFTING_HOOKS.append(callback)


def set_pod_complete_hook(callback) -> None:
    """The daily launcher registers the column roll here: solo, team, and mock pods all finalize in
    different modules, and none of them may import the launcher task."""
    global _POD_COMPLETE_HOOK
    _POD_COMPLETE_HOOK = callback


def set_podium_posted_hook(callback) -> None:
    """The daily launcher registers the podium follow-ups here. The podium post carries the jump link they
    show, and it is posted from both the solo and the team flow, so the link reaches them in
    memory and nothing about it is stored."""
    global _PODIUM_POSTED_HOOK
    _PODIUM_POSTED_HOOK = callback


def set_decks_changed_hook(callback) -> None:
    global _DECKS_CHANGED_HOOK
    _DECKS_CHANGED_HOOK = callback


def set_championship_crowned_hook(callback) -> None:
    global _CHAMPIONSHIP_CROWNED_HOOK
    _CHAMPIONSHIP_CROWNED_HOOK = callback


def set_rsvp_roster_hook(callback) -> None:
    """pod_launch registers the live signal re-derivation here so a manager can refresh the roster it
    waits on without importing pod_launch, which imports the manager back."""
    global _RSVP_ROSTER_HOOK
    _RSVP_ROSTER_HOOK = callback


def set_room_arrivals_hook(callback) -> None:
    """The second-table flow registers here to count players who walk straight into Table 2's room"""
    global _ROOM_ARRIVALS_HOOK
    _ROOM_ARRIVALS_HOOK = callback


def set_role_holders_hook(callback) -> None:
    """pod_draft registers the guild's role lookup here so the sync seating code can read role holders"""
    global _ROLE_HOLDERS_HOOK
    _ROLE_HOLDERS_HOOK = callback


def role_holder_ids(role_name: str) -> frozenset[str]:
    if _ROLE_HOLDERS_HOOK is None:
        return frozenset()
    return _ROLE_HOLDERS_HOOK(role_name)


async def notify_room_arrivals(event_id: str, discord_ids: list[str]) -> None:
    if _ROOM_ARRIVALS_HOOK is not None:
        await _ROOM_ARRIVALS_HOOK(event_id, discord_ids)


async def lobby_rosters_for(event_id: str):
    """The pod's seated / unconfirmed / Maybe rosters re-derived from the live signal, or None when the
    hook is unset or no signal backs the event."""
    if _RSVP_ROSTER_HOOK is None:
        return None
    return await _RSVP_ROSTER_HOOK(event_id)


def notify_card_phase(bot, event_id: str) -> None:
    """Re-render the pod's scheduled card for a lifecycle change (no-op if unset). Fired at draft
    start, a draft restart, draft done, and the champion post; the render itself derives the status
    line from the live manager."""
    if _CARD_PHASE_HOOK is not None:
        asyncio.create_task(_CARD_PHASE_HOOK(bot, event_id))


def notify_pod_drafting(bot, event_id: str) -> None:
    """Run everything that follows a draft start. Fired once the first pack is passed, the point the board stops
    offering the pod, so its launcher column never sits empty while it drafts."""
    for hook in _POD_DRAFTING_HOOKS:
        run_detached(hook(bot, event_id), f"{hook.__name__} for pod {event_id}")


def notify_pod_complete(bot, event_id: str) -> None:
    """Roll the launcher column this pod played in to the next day (no-op if unset). Fired once the pod is
    finalized, never at draft done: a pod mid-rounds still owns its slot."""
    if _POD_COMPLETE_HOOK is not None:
        asyncio.create_task(_POD_COMPLETE_HOOK(bot, event_id))


def notify_podium_posted(bot, event_id: str, jump_url: str | None) -> None:
    """Run what follows a podium post: the Play Again prompt and a practice pod's review post"""
    if _PODIUM_POSTED_HOOK is not None:
        asyncio.create_task(_PODIUM_POSTED_HOOK(bot, event_id, jump_url))


def notify_decks_changed(bot, event_id: str) -> None:
    """A player's deck screenshot, colors or note was saved, during the pod or after it"""
    if _DECKS_CHANGED_HOOK is not None:
        asyncio.create_task(_DECKS_CHANGED_HOOK(bot, event_id))


def notify_championship_crowned(bot, set_code: str, champion_discord_ids: set[str]) -> None:
    if _CHAMPIONSHIP_CROWNED_HOOK is not None:
        asyncio.create_task(_CHAMPIONSHIP_CROWNED_HOOK(bot, set_code, champion_discord_ids))


def open_lobby_is_past_its_start(event_id: str) -> bool:
    manager = ACTIVE_POD_MANAGERS.get(event_id)
    if manager is None or manager.scheduled_start is None:
        return False
    return manager.scheduled_start <= datetime.now(timezone.utc)


def practice_seats_can_change(event_id: str) -> bool:
    manager = ACTIVE_POD_MANAGERS.get(event_id)
    hold = manager.practice_table_hold() if manager is not None else None
    return hold is not None and not manager.drafting and datetime.now(timezone.utc) < hold.ends_at


async def waitlist_position(event_id: str | None, discord_id: str) -> int | None:
    """The player's place on an open practice table's waitlist, None when they have a seat or there is no waitlist"""
    manager = ACTIVE_POD_MANAGERS.get(event_id)
    if manager is None:
        return None
    return await manager.seat_list.waitlist_position(discord_id)


def active_manager_for_channel(channel_id: int | None):
    """The live manager whose pod thread is this channel, or None."""
    for manager in ACTIVE_POD_MANAGERS.values():
        if manager.thread_id == channel_id:
            return manager
    return None
