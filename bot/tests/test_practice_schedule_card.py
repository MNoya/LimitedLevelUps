from datetime import datetime, timedelta

import pytest

from bot.models import PodDraftEvent, PodSignal
from bot.services.pod_practice import PRACTICE_RUNS, current_practice_run
from bot.services.pod_schedule import SCHEDULE_TZ
from bot.services.pod_signals import KIND_SCHEDULED, SCHEDULED_BUCKET
from bot.services.practice_schedule_card import upcoming_practice_pods

RUN = PRACTICE_RUNS[0]
FRIDAY_NOON = datetime(2027, 1, 8, 12, tzinfo=SCHEDULE_TZ)
SATURDAY_FRA = datetime(2027, 1, 9, 11, tzinfo=SCHEDULE_TZ)
SATURDAY_EARLY = datetime(2027, 1, 9, 14, tzinfo=SCHEDULE_TZ)
SATURDAY_LATE = datetime(2027, 1, 9, 21, tzinfo=SCHEDULE_TZ)


def test_fixed_pods_cover_both_slots_and_the_weekend_pod(session):
    pods = upcoming_practice_pods(session, RUN, FRIDAY_NOON)

    saturday = [(pod.format_code, pod.start) for pod in pods if pod.start.date() == SATURDAY_FRA.date()]
    assert saturday == [("FRA", SATURDAY_FRA), ("TRK", SATURDAY_EARLY), ("TRK", SATURDAY_LATE)]


def test_only_practice_pods_players_scheduled_are_listed(session):
    start = FRIDAY_NOON + timedelta(hours=4)
    _seed_scheduled_pod(session, "TRK Jan 8 ALC Practice", "TRK", start)
    _seed_scheduled_pod(session, "TRK Jan 8 Bonus Pod", "TRK", start)
    _seed_scheduled_pod(session, "DSK Jan 8 Bonus Pod", "DSK", start)

    pods = upcoming_practice_pods(session, RUN, FRIDAY_NOON)

    linked = [(pod.format_code, pod.start) for pod in pods if pod.signup_url]
    assert linked == [("TRK", start)]


@pytest.mark.parametrize("moved_by", [timedelta(0), timedelta(hours=1)])
def test_a_posted_pod_replaces_the_fixed_pod_it_was_posted_for(session, moved_by):
    _seed_scheduled_pod(session, "FRA Jan 9 ALC Practice", "FRA", SATURDAY_FRA + moved_by, slot_time=SATURDAY_FRA)

    pods = upcoming_practice_pods(session, RUN, FRIDAY_NOON)

    morning = [pod for pod in pods if SATURDAY_FRA <= pod.start < SATURDAY_EARLY]
    assert [pod.start for pod in morning] == [SATURDAY_FRA + moved_by]
    assert morning[0].signup_url is not None


@pytest.mark.parametrize("hour, is_running", [(20, True), (22, False)])
def test_the_run_is_over_once_its_last_pod_starts(hour, is_running):
    now = datetime(2027, 1, 15, hour, tzinfo=SCHEDULE_TZ)

    run = current_practice_run(now)

    assert (run is not None) is is_running


def _seed_scheduled_pod(session, name, set_code, event_time, slot_time=None):
    event = PodDraftEvent(
        event_date=event_time.date(), event_time=event_time, set_code=set_code, name=name,
        draftmancer_session=name, discord_thread_id=name, socket_status="pending",
    )
    session.add(event)
    session.flush()
    session.add(PodSignal(
        kind=KIND_SCHEDULED, bucket=SCHEDULED_BUCKET, guild_id="1", channel_id="2", message_id=name,
        signal_date=event_time.date(), slot_time=slot_time or event_time, event_id=event.id,
    ))
    session.commit()
