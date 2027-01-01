from datetime import datetime, timedelta, timezone

import pytest

from bot.models import PodDraftMatch
from bot.services.pod_drafts import add_pairing, record_ondemand_event, set_match_result
from bot.services.pod_tournament import SKIPPED_SENTINEL, mark_open_matches_not_played
from bot.tasks.pod_stalled import StalledPod, stalled_pods_sync

NOW = datetime(2027, 1, 2, 18, tzinfo=timezone.utc)


@pytest.mark.parametrize("hours_silent,stalled", [(11, False), (13, True)])
def test_a_pod_is_stalled_after_twelve_hours_without_a_result(session, hours_silent, stalled):
    _pod(session, open_round=3, last_result=NOW - timedelta(hours=hours_silent))

    pods = stalled_pods_sync(NOW)

    assert bool(pods) is stalled


@pytest.mark.parametrize("open_round,finishes_normally", [(1, False), (2, False), (3, True)])
def test_only_a_pod_waiting_on_the_final_round_finishes_normally(session, open_round, finishes_normally):
    event_id = _pod(session, open_round=open_round, last_result=NOW - timedelta(hours=13))

    pods = stalled_pods_sync(NOW)

    assert pods == [StalledPod(event_id, "1234", finishes_normally)]


def test_closing_open_matches_leaves_reported_results_alone(session):
    event_id = _pod(session, open_round=3, last_result=NOW - timedelta(hours=13))

    closed = mark_open_matches_not_played(event_id)

    session.expire_all()
    winners = [m.winner_name for m in session.query(PodDraftMatch).order_by(PodDraftMatch.round).all()]
    assert len(closed) == 1
    assert winners == ["Finkel", "Finkel", SKIPPED_SENTINEL]


def _pod(session, *, open_round: int, last_result: datetime) -> str:
    event = record_ondemand_event(
        session, set_code="SOS", event_time=NOW - timedelta(hours=20), name="SOS Pod Draft", discord_thread_id="1234",
    )
    for round_num in (1, 2, 3):
        match = add_pairing(session, event.id, round_num, "Finkel", "LSV", pairing_index=0)
        if round_num != open_round:
            set_match_result(session, match.id, "Finkel", "2-0")
            match.reported_at = last_result
    session.commit()
    return event.id
