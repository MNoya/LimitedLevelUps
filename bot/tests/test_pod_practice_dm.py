from bot.services import pod_tournament


def test_opponent_deck_url_opens_the_opponent_decklist_on_the_pod_page():
    url = pod_tournament.opponent_deck_url("https://llu.gg/pods/fra-dec-10-early-alc-practice", "Magister Ludi")

    assert url == (
        "https://llu.gg/pods/fra-dec-10-early-alc-practice?player=Magister+Ludi&deck=Magister+Ludi&view=pool"
    )


def test_opponent_deck_url_is_absent_outside_practice_pods():
    assert pod_tournament.opponent_deck_url(None, "Magister Ludi") is None


def test_pairing_dm_lists_the_opponent_deck_above_the_pairings():
    embed = pod_tournament.build_pairing_dm_embed(
        round_num=1, opponent_name="Magister Ludi", opponent_arena="Ludi#12345",
        pairings_url="https://discord.com/pairings", opponent_deck_url="https://llu.gg/deck",
    )

    links = embed.fields[0].value.splitlines()

    assert "(https://llu.gg/deck)" in links[0]
    assert "(https://discord.com/pairings)" in links[1]


def test_bye_dm_has_no_opponent_deck_link():
    bye = {"a_name": "LSV", "b_name": pod_tournament.BYE_NAME, "winner_name": None}

    embed = pod_tournament.build_pairing_dm_embed(
        round_num=2, opponent_name="x", opponent_arena=None, pairings_url=None,
        match_state=bye, opponent_deck_url="https://llu.gg/deck",
    )

    assert embed.fields == []
