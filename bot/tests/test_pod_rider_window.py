import asyncio
from datetime import datetime, timedelta, timezone

import pytest

from bot.commands.test_group import HALL_OF_FAME
from bot.services.pod_draft_manager import (
    PodDraftManager,
    ready_check_holds_for_absent,
    ready_check_strands_nobody,
    table_seats_missing,
)


class _Thread:
    def __init__(self) -> None:
        self.sent: list[str] = []

    async def send(self, content: str, **_kwargs) -> None:
        self.sent.append(content)


def _rider_manager(seated: int, planned: int) -> tuple[PodDraftManager, list[int], _Thread]:
    mgr = PodDraftManager(object(), "evt", "sid", 123, "SOS", planned)
    mgr.session_users = [{"userID": str(i), "userName": str(i)} for i in range(seated)]
    mgr.rider_seats_held = planned
    mgr.rider_mentions = ["<@1>"]
    capped: list[int] = []

    async def _apply_max_players(n: int) -> None:
        capped.append(n)
        return None

    thread = _Thread()

    async def _fetch_thread() -> _Thread:
        return thread

    mgr.apply_max_players = _apply_max_players
    mgr._fetch_thread = _fetch_thread
    return mgr, capped, thread


@pytest.mark.parametrize("seated, planned, still_open, capped_to, riders_asked", [
    (7, 8, True, [], False),
    (8, 8, False, [8], False),
    (9, 8, False, [], False),
    (6, 6, False, [], True),
    (7, 7, False, [], True),
])
def test_the_window_closes_once_the_table_holds_everyone_it_planned_for(
    seated, planned, still_open, capped_to, riders_asked,
):
    mgr, capped, thread = _rider_manager(seated, planned)

    asyncio.run(mgr._maybe_lock_planned_table())

    assert bool(mgr.rider_seats_held) is still_open
    assert capped == capped_to
    assert bool(thread.sent) is riders_asked


@pytest.mark.parametrize("seated, still_open, capped_to", [
    (9, True, []),
    (10, False, [10]),
])
def test_a_table_planned_at_nine_locks_at_ten(seated, still_open, capped_to):
    mgr, capped, _ = _rider_manager(seated, planned=0)

    async def _open_then_lock() -> bool:
        mgr.open_rider_window(9, ["<@1>"])
        await mgr._maybe_lock_planned_table()
        window_open = bool(mgr.rider_seats_held)
        mgr._close_rider_window()
        return window_open

    window_open = asyncio.run(_open_then_lock())

    assert window_open is still_open
    assert capped == capped_to


@pytest.mark.parametrize("present, room_size, waiting, safe", [
    (8, 10, 1, False),
    (9, 10, 0, True),
    (10, 10, 1, True),
    (8, 8, 3, True),
])
def test_ready_check_only_offered_when_it_strands_nobody(present, room_size, waiting, safe):
    assert ready_check_strands_nobody(present, room_size, waiting) is safe


_START = datetime(2026, 11, 4, 19, 0, tzinfo=timezone.utc)


@pytest.mark.parametrize("present, waiting, now, holds", [
    (8, 2, _START - timedelta(minutes=5), True),
    (8, 2, _START, False),
    (8, 2, _START + timedelta(minutes=3), False),
    (8, 0, _START - timedelta(minutes=5), False),
    (10, 2, _START - timedelta(minutes=5), False),
])
def test_ready_check_holds_for_missing_confirmed_players_until_the_start(present, waiting, now, holds):
    assert ready_check_holds_for_absent(present, 10, waiting, now, _START) is holds


@pytest.mark.parametrize("in_lobby, now, missing", [
    (HALL_OF_FAME[:4], _START + timedelta(minutes=3), list(HALL_OF_FAME[4:6])),
    (HALL_OF_FAME[:6], _START + timedelta(minutes=3), []),
    (HALL_OF_FAME[:4] + HALL_OF_FAME[8:10], _START + timedelta(minutes=3), list(HALL_OF_FAME[4:6])),
    (HALL_OF_FAME[:4], _START + timedelta(minutes=5), []),
])
def test_practice_table_waits_for_its_qualified_seat_holders_only(in_lobby, now, missing):
    confirmed = list(HALL_OF_FAME[:10])
    qualified = set(HALL_OF_FAME[:6]) | set(HALL_OF_FAME[8:10])
    in_session = [(name, name) for name in in_lobby]

    waiting = table_seats_missing(confirmed, 8, qualified, in_session, {}, now, _START + timedelta(minutes=5))

    assert waiting == missing
