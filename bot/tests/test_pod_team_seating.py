import asyncio

import pytest

from bot.commands.test_group import HALL_OF_FAME
from bot.services import pod_draft_manager
from bot.services.pod_draft_manager import PodDraftManager

TEAM_ONE = HALL_OF_FAME[0], HALL_OF_FAME[3], HALL_OF_FAME[4]
TEAM_TWO = HALL_OF_FAME[1], HALL_OF_FAME[2], HALL_OF_FAME[5]
RATINGS = dict(zip(HALL_OF_FAME[:6], (1800, 1700, 1600, 1400, 1300, 1200)))


@pytest.mark.parametrize("seating_mode", ["random", "leaderboard", "manual"])
def test_team_draft_start_pushes_the_balanced_split_with_draftmancer_shuffle_off(monkeypatch, seating_mode):
    monkeypatch.setattr(pod_draft_manager, "lobby_ratings_sync", lambda names: {n: RATINGS[n] for n in names})
    manager = _team_manager(seating_mode)

    asyncio.run(manager._reapply_seating_if_set())

    seating_calls = [(event, args) for event, args in manager.sio.calls if event.startswith("set")]
    assert ("setRandomizeSeatingOrder", (True,)) not in seating_calls
    assert seating_calls[-2] == ("setRandomizeSeatingOrder", (False,))
    event, (pushed_ids,) = seating_calls[-1]
    assert event == "setSeating"
    pushed_names = [user_id.removeprefix("id-") for user_id in pushed_ids]
    assert manager.desired_seating == pushed_names
    sides = {frozenset(pushed_names[0::2]), frozenset(pushed_names[1::2])}
    assert sides == {frozenset(TEAM_ONE), frozenset(TEAM_TWO)}


class _FakeSio:
    def __init__(self):
        self.connected = True
        self.calls: list[tuple[str, tuple]] = []

    async def emit(self, event, *args, callback=None):
        self.calls.append((event, args))
        if callback is not None:
            callback({})


def _team_manager(seating_mode: str) -> PodDraftManager:
    manager = PodDraftManager(object(), "evt", "sid", 123, "SOS", 6)
    manager.sio = _FakeSio()
    manager.pairing_mode = "team"
    manager.seating_mode = seating_mode
    manager.session_users = [{"userName": name, "userID": f"id-{name}"} for name in HALL_OF_FAME[:6]]
    return manager
