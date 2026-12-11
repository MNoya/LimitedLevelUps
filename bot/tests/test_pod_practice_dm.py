from bot.services import pod_tournament


def test_opponent_deck_url_opens_the_opponent_decklist_on_the_pod_page():
    url = pod_tournament.opponent_deck_url("https://llu.gg/pods/fra-dec-10-early-alc-practice", "Magister Ludi")

    assert url == (
        "https://llu.gg/pods/fra-dec-10-early-alc-practice?player=Magister+Ludi&deck=Magister+Ludi&view=pool"
    )


def test_opponent_deck_url_is_absent_outside_practice_pods():
    assert pod_tournament.opponent_deck_url(None, "Magister Ludi") is None
