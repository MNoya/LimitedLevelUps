import asyncio
from types import SimpleNamespace

import pytest

from bot.commands.test_group import HALL_OF_FAME
from bot.services import pod_leave
from bot.services.pod_draft_manager import PodDraftManager
from bot.services.pod_leave import remove_from_lobby


def test_leaving_the_pod_removes_only_the_players_own_draftmancer_seat():
    manager, kicked = _lobby_of(HALL_OF_FAME[:3])
    user = SimpleNamespace(id=1, display_name=HALL_OF_FAME[1])

    removed = asyncio.run(remove_from_lobby(manager, user))

    assert removed
    assert kicked == [f"seat-{HALL_OF_FAME[1]}"]


def test_leaving_from_outside_the_lobby_removes_nobody():
    manager, kicked = _lobby_of(HALL_OF_FAME[:3])
    user = SimpleNamespace(id=9, display_name=HALL_OF_FAME[9])

    removed = asyncio.run(remove_from_lobby(manager, user))

    assert not removed
    assert kicked == []


@pytest.mark.parametrize("open_table, answer", [
    (None, pod_leave.MSG_LEFT_LOBBY),
    (SimpleNamespace(index=2), pod_leave.MSG_LEFT_LOBBY_SEAT_ELSEWHERE.format(index=2)),
])
def test_a_player_who_made_room_hears_about_a_seat_at_another_table(monkeypatch, open_table, answer):
    monkeypatch.setattr(pod_leave, "normal_table_with_a_seat_sync", lambda _event_id: open_table)

    assert asyncio.run(pod_leave.left_lobby_answer("evt")) == answer


def _lobby_of(names: tuple[str, ...]) -> tuple[PodDraftManager, list[str]]:
    manager = PodDraftManager(object(), "evt", "sid", 123, "TRK", 8)
    kicked: list[str] = []

    async def _classified() -> list[tuple[str, str | None]]:
        return [(name, name) for name in names]

    async def _seats() -> list[SimpleNamespace]:
        return [SimpleNamespace(user_id=f"seat-{name}", arena_name=name, discord_id=None) for name in names]

    async def _kick(user_id: str) -> None:
        kicked.append(user_id)

    manager.classified_session_users = _classified
    manager.room_seats = _seats
    manager.kick_player = _kick
    return manager, kicked
