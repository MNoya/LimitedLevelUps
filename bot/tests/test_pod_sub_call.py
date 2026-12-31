import pytest

from bot.services.pod_staging import Signup
from bot.services.pod_sub_call import OtherTable, players_to_ask


@pytest.mark.parametrize("open_seats, waitlist, in_lobby, qualified, asked", [
    pytest.param(1, "w", 0, "", "w", id="9 ALC"),
    pytest.param(1, "wx", 0, "", "w", id="10 ALC"),
    pytest.param(1, "", 7, "a", "a", id="9 ALC + 6"),
    pytest.param(1, "", 9, "a", "a", id="9 ALC + 8"),
    pytest.param(2, "", 10, "ab", "ab", id="10 ALC + 8, two empty seats"),
    pytest.param(1, "", 10, "ab", "m", id="10 ALC + 8, a move leaves nine"),
    pytest.param(1, "", 6, "ab", "a", id="10 ALC + 4, table 2 under eight"),
    pytest.param(1, "", 8, "ab", "m", id="10 ALC + 6, table 2 full"),
    pytest.param(2, "w", 7, "a", "wa", id="the waitlist fills one of two seats"),
])
def test_who_is_asked_to_take_the_empty_seats(open_seats, waitlist, in_lobby, qualified, asked):
    table_2 = OtherTable(in_lobby, _signups(qualified))

    players = players_to_ask(open_seats, _signups(waitlist), [table_2], _signups("m"))

    assert "".join(player.discord_id for player in players) == asked


def _signups(discord_ids: str) -> tuple[Signup, ...]:
    return tuple(Signup(discord_id, discord_id, True) for discord_id in discord_ids)
