from datetime import datetime, timedelta, timezone

import pytest

from bot.commands.test_group import HALL_OF_FAME
from bot.models import Player, PodDraftEvent, PodDraftParticipant, PodSignal, PodSignalMember
from bot.services import pod_contested_seats, pod_signals, pod_staging
from bot.services.pod_contested_seats import contested_seats_sync
from bot.services.pod_schedule import SCHEDULE_TZ


EVENT_ID = "contested-event"
QUALIFIED = frozenset({"5", "6"})


def test_only_the_tier_the_cap_cuts_is_listed_in_signup_order_with_last_week_pods(session, pod):
    _played(session, "2", days_ago=3)
    _played(session, "2", days_ago=5)
    _played(session, "3", days_ago=10)

    contested = contested_seats_sync(EVENT_ID, capacity=4)

    listed = [(player.display_name, player.pods_last_week) for player in contested.players]
    assert contested.seats == 2
    assert listed == [(HALL_OF_FAME[0], 0), (HALL_OF_FAME[1], 2), (HALL_OF_FAME[2], 0), (HALL_OF_FAME[3], 0)]


def test_a_table_filled_by_priority_players_lists_its_last_four_seats_and_the_waitlist(session, pod, monkeypatch):
    qualified = frozenset({"2", "3", "4", "5", "6"})
    monkeypatch.setattr(pod_contested_seats, "qualified_ids_for_event", lambda *_: qualified)
    monkeypatch.setattr(pod_staging, "qualified_ids_for_event", lambda *_: qualified)

    contested = contested_seats_sync(EVENT_ID, capacity=5)

    assert (contested.seats, contested.first_position, contested.last_position) == (5, 2, 6)
    assert [player.display_name for player in contested.players] == [*HALL_OF_FAME[2:6], HALL_OF_FAME[0]]


def test_nothing_is_contested_when_every_confirmed_player_fits(session, pod):
    assert contested_seats_sync(EVENT_ID, capacity=6) is None


@pytest.fixture
def pod(session, monkeypatch):
    factory = _session_factory(session)
    monkeypatch.setattr(pod_contested_seats, "SessionLocal", factory)
    monkeypatch.setattr(pod_staging, "SessionLocal", factory)
    monkeypatch.setattr(pod_contested_seats, "qualified_ids_for_event", lambda *_: QUALIFIED)
    monkeypatch.setattr(pod_staging, "qualified_ids_for_event", lambda *_: QUALIFIED)
    starts_at = datetime.now(timezone.utc) + timedelta(hours=1)
    session.add(PodDraftEvent(
        id=EVENT_ID, set_code="MSH", name="Contested Pod", event_time=starts_at, event_date=starts_at.date(),
        discord_thread_id="42", socket_status="pending", draftmancer_session="LLU-CONTESTED",
    ))
    signal = PodSignal(
        kind=pod_signals.KIND_SCHEDULED, bucket=pod_signals.SCHEDULED_BUCKET, guild_id="1", channel_id="2",
        message_id="m1", signal_date=datetime.now(SCHEDULE_TZ).date(), status=pod_signals.STATUS_FIRED,
        event_id=EVENT_ID,
    )
    session.add(signal)
    session.flush()
    signed_up_at = datetime.now(timezone.utc) - timedelta(days=1)
    for index in range(6):
        discord_id = str(index + 1)
        session.add(Player(slug=f"p{discord_id}", discord_id=discord_id, display_name=HALL_OF_FAME[index]))
        session.add(PodSignalMember(
            signal_id=signal.id, discord_user_id=discord_id, display_name=HALL_OF_FAME[index],
            rsvp=pod_signals.RSVP_YES, created_at=signed_up_at + timedelta(minutes=index),
            confirmed_at=signed_up_at + timedelta(hours=1),
        ))
    session.commit()


def _played(session, discord_id: str, days_ago: int) -> None:
    event_time = datetime.now(timezone.utc) - timedelta(days=days_ago)
    event = PodDraftEvent(
        set_code="MSH", name=f"Past Pod {discord_id} {days_ago}", event_time=event_time, event_date=event_time.date(),
        discord_thread_id="43", socket_status="done", draftmancer_session=f"LLU-PAST-{discord_id}-{days_ago}",
    )
    session.add(event)
    session.flush()
    player = session.query(Player).filter_by(discord_id=discord_id).one()
    session.add(PodDraftParticipant(event_id=event.id, player_id=player.id, display_name=player.display_name))
    session.commit()


def _session_factory(session):
    class _Ctx:
        def __enter__(self):
            return session

        def __exit__(self, *exc):
            return False

    return lambda: _Ctx()
