from datetime import date, datetime, timedelta, timezone

import pytest

from bot.commands.test_group import HALL_OF_FAME
from bot.models import Player, PodDraftEvent, PodDraftMatch, PodDraftParticipant
from bot.services.pod_elo import (
    ESTABLISHED_K,
    GUEST_PREFIX,
    PROVISIONAL_K,
    PROVISIONAL_MATCHES,
    START_RATING,
    RatedMatch,
    expected_score,
    head_to_head,
    load_rated_matches,
    lobby_ratings,
    opponent_records,
    replay,
)
from bot.services.pod_swiss import BYE_NAME, SKIPPED_SENTINEL

FINKEL, LSV, HUMP, PAOLO = HALL_OF_FAME[:4]
START = datetime(2026, 6, 1, tzinfo=timezone.utc)


def test_even_match_moves_both_players_half_the_provisional_k():
    matches = [_match(FINKEL, LSV)]

    ratings = replay(matches)

    assert ratings[FINKEL].rating == START_RATING + PROVISIONAL_K / 2
    assert ratings[LSV].rating == START_RATING - PROVISIONAL_K / 2


def test_upset_pays_more_than_the_expected_win():
    favorite, underdog = 1700, 1500

    favorite_expected = expected_score(favorite, underdog)

    assert favorite_expected == pytest.approx(0.76, abs=0.01)
    assert expected_score(underdog, favorite) == pytest.approx(1 - favorite_expected)


def test_k_drops_once_a_player_finishes_the_provisional_matches():
    warmup = [_match(FINKEL, LSV, round_num=n) for n in range(PROVISIONAL_MATCHES)]
    decider = _match(HUMP, FINKEL, round_num=PROVISIONAL_MATCHES)

    before = replay(warmup)[FINKEL].rating
    after = replay([*warmup, decider])

    finkel_expected = expected_score(before, START_RATING)
    assert before - after[FINKEL].rating == pytest.approx(ESTABLISHED_K * finkel_expected)
    assert after[HUMP].rating - START_RATING == pytest.approx(PROVISIONAL_K * finkel_expected)


def test_replay_follows_play_order_whatever_order_rows_arrive_in():
    chronological = [
        _match(FINKEL, LSV, days=0, round_num=1),
        _match(LSV, HUMP, days=0, round_num=2),
        _match(HUMP, FINKEL, days=1, round_num=1),
        _match(PAOLO, HUMP, days=1, round_num=2),
    ]

    shuffled = replay([chronological[3], chronological[1], chronological[2], chronological[0]])

    in_order = replay(chronological)
    assert {key: r.rating for key, r in shuffled.items()} == {key: r.rating for key, r in in_order.items()}


def test_match_order_changes_the_outcome():
    first_finkel_win = _match(FINKEL, LSV, round_num=1)
    then_hump_beats_finkel = _match(HUMP, FINKEL, round_num=2)

    hump_beats_fresh_finkel = replay(
        [
            then_hump_beats_finkel._replace(round=1),
            first_finkel_win._replace(round=2),
        ]
    )
    hump_beats_winning_finkel = replay([first_finkel_win, then_hump_beats_finkel])

    assert hump_beats_winning_finkel[HUMP].rating > hump_beats_fresh_finkel[HUMP].rating


def test_head_to_head_counts_only_matches_between_the_two_players():
    matches = [
        _match(FINKEL, LSV, round_num=1),
        _match(LSV, FINKEL, round_num=2),
        _match(FINKEL, LSV, round_num=3),
        _match(FINKEL, HUMP, round_num=4),
    ]

    record = head_to_head(matches, FINKEL, LSV)

    assert record == (2, 1)


def test_load_rated_matches_keys_linked_players_and_drops_byes_skips_and_mocks(session):
    finkel = _player(session, FINKEL, "1")
    pod = _event(session, "pod", pairing_mode="team")
    mock = _event(session, "mock", kind="mock")
    _participant(session, pod, finkel, draftmancer_name=f"{FINKEL}#12345")
    _participant(session, pod, None, draftmancer_name=LSV)
    session.add_all(
        [
            PodDraftMatch(
                event_id=pod.id,
                round=1,
                player_a_name=f"{FINKEL}#12345",
                player_b_name=LSV,
                winner_name=LSV,
                score="2-1",
            ),
            PodDraftMatch(
                event_id=pod.id,
                round=2,
                player_a_name=f"{FINKEL}#12345",
                player_b_name=BYE_NAME,
                winner_name=f"{FINKEL}#12345",
                score="bye",
            ),
            PodDraftMatch(
                event_id=pod.id,
                round=3,
                player_a_name=f"{FINKEL}#12345",
                player_b_name=LSV,
                winner_name=SKIPPED_SENTINEL,
                score="0-0",
            ),
            PodDraftMatch(event_id=pod.id, round=3, pairing_index=1, player_a_name=HUMP, player_b_name=PAOLO),
            PodDraftMatch(
                event_id=mock.id, round=1, player_a_name=HUMP, player_b_name=PAOLO, winner_name=HUMP, score="2-0"
            ),
        ]
    )
    session.flush()

    matches = load_rated_matches(session)

    assert [(m.winner, m.loser) for m in matches] == [(f"{GUEST_PREFIX}{LSV.lower()}", finkel.id)]


def test_lobby_ratings_use_the_replay_rating_and_start_newcomers_at_the_base(session):
    finkel = _player(session, FINKEL, "1")
    pod = _event(session, "pod")
    _participant(session, pod, finkel, draftmancer_name=FINKEL)
    _participant(session, pod, None, draftmancer_name=LSV)
    session.add(PodDraftMatch(event_id=pod.id, round=1, player_a_name=FINKEL, player_b_name=LSV,
                              winner_name=FINKEL, score="2-0"))
    session.flush()

    ratings = lobby_ratings(session, [FINKEL, LSV, HUMP])

    assert ratings == {
        FINKEL: START_RATING + PROVISIONAL_K / 2,
        LSV: START_RATING - PROVISIONAL_K / 2,
        HUMP: START_RATING,
    }


def test_opponent_records_tally_each_opponent_from_the_player_side_most_played_first(session):
    finkel = _player(session, FINKEL, "1")
    hump = _player(session, HUMP, "2")
    pod = _event(session, "pod")
    _participant(session, pod, finkel, draftmancer_name=FINKEL)
    _participant(session, pod, hump, draftmancer_name=HUMP)
    _participant(session, pod, None, draftmancer_name=LSV)
    session.add_all([
        PodDraftMatch(event_id=pod.id, round=1, player_a_name=FINKEL, player_b_name=LSV, winner_name=FINKEL),
        PodDraftMatch(event_id=pod.id, round=2, player_a_name=FINKEL, player_b_name=LSV, winner_name=LSV),
        PodDraftMatch(event_id=pod.id, round=3, player_a_name=FINKEL, player_b_name=LSV, winner_name=FINKEL),
        PodDraftMatch(event_id=pod.id, round=3, pairing_index=1, player_a_name=HUMP, player_b_name=FINKEL,
                      winner_name=HUMP),
        PodDraftMatch(event_id=pod.id, round=4, player_a_name=HUMP, player_b_name=LSV, winner_name=HUMP),
    ])
    session.flush()

    records = opponent_records(session, finkel.id)

    assert [(r.name, r.slug, r.wins, r.losses) for r in records] == [
        (LSV.lower(), None, 2, 1),
        (HUMP, hump.slug, 0, 1),
    ]


def _match(winner, loser, *, days=0, round_num=1):
    return RatedMatch(
        played_at=START + timedelta(days=days),
        event_id=f"pod-{days}",
        round=round_num,
        pairing_index=0,
        winner=winner,
        loser=loser,
    )


def _player(session, name, discord_id):
    player = Player(
        slug=f"{name}-{discord_id}",
        discord_id=discord_id,
        discord_username=name,
        display_name=name,
        seventeenlands_token="t" * 32,
        active=True,
    )
    session.add(player)
    session.flush()
    return player


def _event(session, name, *, kind="tournament", pairing_mode="bracket"):
    event = PodDraftEvent(
        event_date=date(2026, 6, 1),
        event_time=START,
        set_code="SOS",
        name=name,
        draftmancer_session=f"{name}-sess",
        discord_thread_id=f"{name}-thread",
        socket_status="complete",
        kind=kind,
        pairing_mode=pairing_mode,
    )
    session.add(event)
    session.flush()
    return event


def _participant(session, event, player, *, draftmancer_name):
    session.add(
        PodDraftParticipant(
            event_id=event.id,
            player_id=player.id if player else None,
            display_name=draftmancer_name,
            draftmancer_name=draftmancer_name,
        )
    )
    session.flush()
