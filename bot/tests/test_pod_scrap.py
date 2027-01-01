from datetime import datetime, timezone

from bot.models import PodDraftEvent, PodDraftMatch, PodDraftParticipant
from bot.services.pod_drafts import add_pairing, record_ondemand_event, set_match_result
from bot.services.pod_scrap import can_scrap_sync, settle_scrapped_pod_sync
from bot.services.pod_tournament import BYE_SCORE, SKIPPED_SENTINEL


def test_a_scrapped_pod_keeps_reported_results_and_closes_the_open_match(session):
    event_id = _pod_stopped_in_round_two(session)

    settle_scrapped_pod_sync(event_id)

    session.expire_all()
    event = session.get(PodDraftEvent, event_id)
    records = {p.draftmancer_name: p.record for p in session.query(PodDraftParticipant).all()}
    open_match = session.query(PodDraftMatch).filter_by(player_a_name="Chapin").one()
    assert records == {
        "Finkel": "2-0", "LSV": "0-0", "Reid": "1-1", "Nassif": "0-1", "Chapin": "0-0", "Budde": "0-0",
    }
    assert open_match.winner_name == SKIPPED_SENTINEL
    assert event.finalized_at is not None
    assert event.championship_posted_at is not None


def test_a_pod_can_be_scrapped_once(session):
    event_id = _pod_stopped_in_round_two(session)

    before = can_scrap_sync(event_id)
    settle_scrapped_pod_sync(event_id)

    assert before is True
    assert can_scrap_sync(event_id) is False


def _pod_stopped_in_round_two(session) -> str:
    event = record_ondemand_event(
        session, set_code="SOS",
        event_time=datetime(2026, 5, 13, tzinfo=timezone.utc),
        name="SOS Pod Draft", discord_thread_id="thread-scrap",
    )
    for seat, name in enumerate(["Finkel", "LSV", "Reid", "Nassif", "Chapin", "Budde"]):
        session.add(PodDraftParticipant(
            event_id=event.id, display_name=name, draftmancer_name=name, seat_index=seat,
        ))
    session.flush()
    opponent_dropped = add_pairing(session, event.id, 1, "Finkel", "LSV", pairing_index=0)
    played = add_pairing(session, event.id, 1, "Reid", "Nassif", pairing_index=1)
    add_pairing(session, event.id, 1, "Chapin", "Budde", pairing_index=2)
    second_round = add_pairing(session, event.id, 2, "Finkel", "Reid", pairing_index=0)
    set_match_result(session, opponent_dropped.id, "Finkel", BYE_SCORE)
    set_match_result(session, played.id, "Reid", "2-1")
    set_match_result(session, second_round.id, "Finkel", "2-0")
    session.commit()
    return event.id
