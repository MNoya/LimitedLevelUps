from bot.commands.test_group import HALL_OF_FAME
from bot.services.pod_flex import rank_flex_sets, with_pod_picks

FIRST, SECOND, THIRD = HALL_OF_FAME[:3]


def test_the_set_with_the_highest_average_leads():
    scores_by_player = {
        FIRST: {"STX": 10, "KHM": 8},
        SECOND: {"STX": 6, "KHM": 8},
        THIRD: {"STX": 8, "KHM": 10},
    }

    standings = rank_flex_sets(scores_by_player)

    assert [standing.code for standing in standings] == ["KHM", "STX"]
    assert standings[0].average == 26 / 3


def test_didnt_play_leaves_a_set_out_of_the_average():
    scores_by_player = {
        FIRST: {"STX": 10, "KHM": 0},
        SECOND: {"STX": 4, "KHM": 8},
    }

    standings = rank_flex_sets(scores_by_player)

    assert [(standing.code, standing.average) for standing in standings] == [("KHM", 8.0), ("STX", 7.0)]


def test_a_lobby_pick_counts_as_an_s_on_top_of_the_list():
    scores_by_player = {
        FIRST: {"STX": 10, "KHM": 6},
        SECOND: {"STX": 8, "KHM": 8},
    }

    standings = rank_flex_sets(with_pod_picks(scores_by_player, {FIRST: "KHM", THIRD: "KHM"}))

    assert [(standing.code, standing.average) for standing in standings] == [("KHM", 28 / 3), ("STX", 9.0)]
